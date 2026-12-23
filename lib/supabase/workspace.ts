import "server-only";
import { createClient } from "@/lib/supabase/server";
import { daysBetweenDates, formatDemoDate } from "@/lib/demo-calculations";
import type { CashEntry, Obligation } from "@/lib/demo-data";

export type LiveSettings = { openingBalance: number; threshold: number; horizon: 7 | 14 | 30 };
export type LiveLedger = { entries: CashEntry[]; obligations: Obligation[] };
export type LiveWorkspace = {
  businessId: string;
  businessName: string;
  ownerEmail: string;
  role: "owner" | "manager";
  accountingActive: boolean;
  asOf: string;
  settings: LiveSettings;
  ledger: LiveLedger;
};

type BusinessRow = { id: string; owner_id: string; name: string; opening_balance: number; cash_threshold: number; projection_horizon: 7 | 14 | 30 };
type TransactionRow = { id: string; business_id: string; obligation_id: string | null; entry_date: string; title: string; category: string; type: "in" | "out"; amount: number; method: string };
type ObligationRow = { id: string; business_id: string; kind: "utang" | "piutang"; party: string; description: string; obligation_date: string; due_date: string; amount: number };

type AccountingCashRow = {
  id: string; journalId: string; date: string; title: string; category: string; type: "in" | "out";
  amount: string; method: string; nonRoutine: boolean;
};
type AccountingObligationRow = {
  id: string; kind: "utang" | "piutang"; party: string; description: string;
  date: string; dueDate: string; amount: string; settled: string;
};

function safeRupiah(value: unknown) {
  if (typeof value !== "string" || !/^(0|[1-9]\d*)$/.test(value)) throw new Error("Nominal akuntansi tidak valid.");
  const amount = Number(value);
  if (!Number.isSafeInteger(amount)) throw new Error("Nominal akuntansi melebihi batas aman.");
  return amount;
}

export function todayInJakarta() {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const part = (name: string) => parts.find((item) => item.type === name)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export async function ownerContext() {
  const supabase = await createClient();
  const { data: authData, error: authError } = await supabase.auth.getClaims();
  const claims = authData?.claims;
  if (authError || !claims?.sub) return { status: "unauthorized" as const };
  const { data: businessData, error } = await supabase.from("businesses")
    .select("id, owner_id, name, opening_balance, cash_threshold, projection_horizon")
    .eq("owner_id", claims.sub).maybeSingle();
  if (error) return { status: "error" as const };
  if (businessData) return { status: "ok" as const, role: "owner" as const, supabase, ownerId: claims.sub, email: String(claims.email ?? ""), business: businessData as BusinessRow };

  const { data: membership, error: membershipError } = await supabase.from("business_members")
    .select("business_id").eq("user_id", claims.sub).maybeSingle();
  if (membershipError) return { status: "error" as const };
  if (!membership) return { status: "onboarding" as const, supabase, ownerId: claims.sub, email: String(claims.email ?? "") };
  const { data: joinedBusiness, error: businessError } = await supabase.from("businesses")
    .select("id, owner_id, name, opening_balance, cash_threshold, projection_horizon")
    .eq("id", membership.business_id).maybeSingle();
  if (businessError || !joinedBusiness) return { status: "error" as const };
  return { status: "ok" as const, role: "manager" as const, supabase, ownerId: claims.sub, email: String(claims.email ?? ""), business: joinedBusiness as BusinessRow };
}

export async function loadWorkspace(): Promise<{ status: "ok"; workspace: LiveWorkspace } | { status: "unauthorized" | "onboarding" | "error" }> {
  const context = await ownerContext();
  if (context.status !== "ok") return { status: context.status };
  const { supabase, business, email, role } = context;
  const asOf = todayInJakarta();
  const accounting = await supabase.rpc("get_accounting_cash_workspace", { p_business_id: business.id });
  if (accounting.error) return { status: "error" };
  if (accounting.data) {
    try {
      const payload = accounting.data as {
        openingBalance: string; entries: AccountingCashRow[]; obligations: AccountingObligationRow[];
      };
      if (!Array.isArray(payload.entries) || !Array.isArray(payload.obligations)) throw new Error("Data akuntansi tidak lengkap.");
      const entries: CashEntry[] = payload.entries.map((row) => ({
        id: row.id, journalId: row.journalId, date: row.date, dateLabel: formatDemoDate(row.date), title: row.title,
        category: row.category.replaceAll("_", " "), type: row.type,
        amount: safeRupiah(row.amount), method: row.method,
        linkedObligationId: row.nonRoutine ? row.id : undefined,
      }));
      const obligations: Obligation[] = payload.obligations.map((row) => ({
        id: row.id, kind: row.kind, party: row.party, description: row.description,
        date: row.date, dueDate: row.dueDate, dueLabel: formatDemoDate(row.dueDate),
        dueInDays: daysBetweenDates(asOf, row.dueDate), amount: safeRupiah(row.amount),
        settled: safeRupiah(row.settled),
      }));
      return { status: "ok", workspace: {
        businessId: business.id, businessName: business.name, ownerEmail: email, role,
        accountingActive: true, asOf,
        settings: { openingBalance: safeRupiah(payload.openingBalance), threshold: Number(business.cash_threshold), horizon: business.projection_horizon },
        ledger: { entries, obligations },
      } };
    } catch {
      return { status: "error" };
    }
  }
  // PostgREST caps each response (1000 rows in this project). Fetch every page
  // with a stable second sort key so older cash and settlements stay in totals.
  const transactionRows: TransactionRow[] = [];
  const obligationRows: ObligationRow[] = [];
  for (let offset = 0; ; offset += 500) {
    const result = await supabase.from("transactions")
      .select("id, business_id, obligation_id, entry_date, title, category, type, amount, method")
      .eq("business_id", business.id).order("entry_date", { ascending: false })
      .order("id").range(offset, offset + 499);
    if (result.error) return { status: "error" };
    const batch = (result.data ?? []) as TransactionRow[];
    transactionRows.push(...batch);
    if (batch.length < 500) break;
  }
  for (let offset = 0; ; offset += 500) {
    const result = await supabase.from("obligations")
      .select("id, business_id, kind, party, description, obligation_date, due_date, amount")
      .eq("business_id", business.id).order("due_date", { ascending: true })
      .order("id").range(offset, offset + 499);
    if (result.error) return { status: "error" };
    const batch = (result.data ?? []) as ObligationRow[];
    obligationRows.push(...batch);
    if (batch.length < 500) break;
  }
  const settled = new Map<string, number>();
  for (const row of transactionRows) {
    if (row.obligation_id) settled.set(row.obligation_id, (settled.get(row.obligation_id) ?? 0) + Number(row.amount));
  }
  const entries: CashEntry[] = transactionRows.map((row) => ({
    id: row.id, date: row.entry_date, dateLabel: formatDemoDate(row.entry_date), title: row.title,
    category: row.category, type: row.type, amount: Number(row.amount), method: row.method,
    linkedObligationId: row.obligation_id ?? undefined,
  }));
  const obligations: Obligation[] = obligationRows.map((row) => ({
    id: row.id, kind: row.kind, party: row.party, description: row.description, date: row.obligation_date,
    dueDate: row.due_date, dueLabel: formatDemoDate(row.due_date), dueInDays: daysBetweenDates(asOf, row.due_date),
    amount: Number(row.amount), settled: settled.get(row.id) ?? 0,
  }));
  return { status: "ok", workspace: {
    businessId: business.id, businessName: business.name, ownerEmail: email, role, accountingActive: false, asOf,
    settings: { openingBalance: Number(business.opening_balance), threshold: Number(business.cash_threshold), horizon: business.projection_horizon },
    ledger: { entries, obligations },
  } };
}
