import "server-only";

import { ownerContext, todayInJakarta } from "@/lib/supabase/workspace";

export type ValuationItem = {
  id: string; sku: string; name: string; unit: string;
  qtyMilli: number; minimumMilli: number; value: number;
};

function safeInteger(value: unknown) {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isSafeInteger(number) || number < 0) throw new Error("Nilai persediaan tidak valid.");
  return number;
}

export async function loadInventoryValuation() {
  const context = await ownerContext();
  if (context.status !== "ok" || context.role !== "owner")
    return { ok: false as const, message: "Hanya pemilik yang dapat membuka valuasi persediaan." };
  const asOf = todayInJakarta();
  const [book, trial] = await Promise.all([
    context.supabase.from("inventory_books").select("started_on")
      .eq("business_id", context.business.id).maybeSingle(),
    context.supabase.rpc("get_accounting_trial_balance", {
      p_business_id: context.business.id, p_as_of_date: asOf,
    }),
  ]);
  if (book.error || !book.data || trial.error || !Array.isArray(trial.data))
    return { ok: false as const, message: "Aktifkan stok dan pastikan neraca saldo dapat dibaca." };
  try {
    const items: ValuationItem[] = [];
    for (let offset = 0; offset < 10000; offset += 500) {
      const page = await context.supabase.from("inventory_products")
        .select("id,sku,name,unit,qty_milli,min_qty_milli,stock_value")
        .eq("business_id", context.business.id).eq("kind", "stock")
        .order("sku").range(offset, offset + 499);
      if (page.error) throw new Error("Produk persediaan belum dapat dimuat.");
      for (const row of page.data ?? []) items.push({
        id: row.id, sku: row.sku, name: row.name, unit: row.unit,
        qtyMilli: safeInteger(row.qty_milli), minimumMilli: safeInteger(row.min_qty_milli),
        value: safeInteger(row.stock_value),
      });
      if ((page.data ?? []).length < 500) break;
      if (offset === 9500) throw new Error("Laporan persediaan melebihi batas 10.000 barang.");
    }
    const total = items.reduce((sum, item) => sum + item.value, 0);
    if (!Number.isSafeInteger(total)) throw new Error("Jumlah persediaan melebihi batas aman.");
    const ledger = trial.data.filter((row: Record<string, unknown>) => row.role === "inventory")
      .reduce((sum: number, row: Record<string, unknown>) =>
        sum + safeInteger(row.ending_debit) - safeInteger(row.ending_credit), 0);
    if (!Number.isSafeInteger(ledger) || ledger !== total)
      throw new Error("Nilai kartu stok tidak cocok dengan akun persediaan di buku besar. Periksa transaksi sebelum mengunduh laporan.");
    return { ok: true as const, businessName: context.business.name, asOf,
      items, total, ledger, lowStockCount: items.filter((item) => item.qtyMilli <= item.minimumMilli).length };
  } catch (error) {
    return { ok: false as const,
      message: error instanceof Error ? error.message : "Valuasi persediaan belum dapat disusun." };
  }
}
