import { connection } from "next/server";
import { Suspense } from "react";
import { CashierView } from "@/components/cashier-view";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { loadCashier } from "@/lib/supabase/cashier";
import { todayInJakarta } from "@/lib/supabase/workspace";

type Filters = Promise<{ salesPage?: string | string[] }>;

export default function CashierPage({ searchParams }: { searchParams: Filters }) {
  return <Suspense fallback={<p role="status">Memuat Kasir…</p>}><Content searchParams={searchParams} /></Suspense>;
}

async function Content({ searchParams }: { searchParams: Filters }) {
  await connection();
  if (!isSupabaseConfigured())
    return <p role="status" className="rounded-xl border border-border bg-card p-6 text-sm">Kasir tersedia setelah masuk ke usaha yang terhubung.</p>;
  const filters = await searchParams;
  const salesPage = filters.salesPage === undefined ? 1 : Number(filters.salesPage);
  const result = await loadCashier(salesPage);
  if (!result.ok) return <p role="alert" className="rounded-xl border border-border bg-card p-6 text-sm">{result.message}</p>;
  return <CashierView {...result} today={todayInJakarta()} />;
}
