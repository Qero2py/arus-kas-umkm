import "server-only";

import type { Account } from "@/lib/accounting";
import { ownerContext } from "@/lib/supabase/workspace";

export type CashierAccount = Account & { id: string };
export type CashierProduct = {
  id: string; kind: "stock" | "service"; sku: string; name: string; unit: string;
  sale_price: number; qty_milli: number; revenue_account_id: string;
};
export type RecentRetailSale = {
  id: string; sale_date: string; payment: "cash" | "credit"; amount: number;
  journal_id: string; credit_document_id: string | null; voided_at: string | null;
};

export async function loadCashier(salesPage = 1) {
  if (!Number.isSafeInteger(salesPage) || salesPage < 1 || salesPage > 10000)
    return { ok: false as const, message: "Halaman riwayat penjualan tidak valid." };
  const context = await ownerContext();
  if (context.status !== "ok")
    return { ok: false as const, message: "Masuk ke usaha untuk membuka Kasir." };
  const accountsRequest = context.supabase.from("accounting_accounts")
    .select("id,code,name,class,role,normal,active")
    .eq("business_id", context.business.id).order("code");
  const salesRequest = context.role === "owner"
    ? context.supabase.from("retail_sales")
      .select("id,sale_date,payment,amount,journal_id,credit_document_id,voided_at")
      .eq("business_id", context.business.id).order("created_at", { ascending: false })
      .range((salesPage - 1) * 20, salesPage * 20)
    : Promise.resolve({ data: [] as RecentRetailSale[], error: null });
  const [accounts, catalog, sales] = await Promise.all([accountsRequest,
    context.supabase.rpc("get_cashier_catalog", { p_business_id: context.business.id, p_query: "" }),
    salesRequest]);
  if (accounts.error || catalog.error || sales.error || !catalog.data)
    return { ok: false as const, message: "Data Kasir belum dapat dimuat." };
  const payload = catalog.data as { bookDate?: string | null; products?: CashierProduct[] };
  if (!Array.isArray(payload.products))
    return { ok: false as const, message: "Daftar produk Kasir tidak valid." };
  return { ok: true as const, role: context.role, businessName: context.business.name,
    accounts: (accounts.data ?? []) as CashierAccount[],
    products: payload.products, bookDate: payload.bookDate ?? null,
    recentSales: (sales.data ?? []).slice(0, 20) as RecentRetailSale[],
    salesPage, hasMoreSales: (sales.data ?? []).length > 20 };
}
