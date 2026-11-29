import Link from "next/link";
import { connection } from "next/server";
import { PageHeading } from "@/components/page-heading";
import { formatRupiah } from "@/lib/format";
import { formatQuantity } from "@/lib/inventory";
import { loadInventoryValuation } from "@/lib/supabase/inventory-valuation";

export default async function InventoryValuationPage() {
  await connection();
  const result = await loadInventoryValuation();
  if (!result.ok) return <p role="alert" className="rounded-xl border border-border bg-card p-6 text-sm">{result.message}</p>;
  return <>
    <PageHeading eyebrow="Laporan · Persediaan" title="Valuasi stok saat ini"
      description="Kuantitas dan nilai setiap barang berasal dari kartu stok terbaru. Jumlah nilai sudah dicocokkan dengan buku besar." />
    <div className="mb-5 flex flex-wrap gap-3 text-sm font-semibold text-primary">
      <Link href="/accounting/inventory" className="underline">Kembali ke Produk & stok</Link>
      <Link href="/accounting/inventory/report/export/pdf" prefetch={false} className="underline">Unduh PDF</Link>
      <Link href="/accounting/inventory/report/export/xlsx" prefetch={false} className="underline">Unduh Excel</Link>
    </div>
    <div className="mb-5 grid gap-3 sm:grid-cols-3">
      <div className="rounded-xl bg-card p-4"><p className="text-xs text-muted-foreground">Nilai persediaan</p><strong className="mt-2 block text-xl tabular-nums">{formatRupiah(result.total)}</strong></div>
      <div className="rounded-xl bg-card p-4"><p className="text-xs text-muted-foreground">Jumlah barang</p><strong className="mt-2 block text-xl tabular-nums">{result.items.length}</strong></div>
      <div className="rounded-xl bg-card p-4"><p className="text-xs text-muted-foreground">Pada batas minimum</p><strong className="mt-2 block text-xl tabular-nums">{result.lowStockCount}</strong></div>
    </div>
    <section className="overflow-x-auto rounded-xl border border-border bg-card"><table className="w-full min-w-[680px] text-sm">
      <thead className="bg-secondary/70 text-left text-xs text-muted-foreground"><tr><th className="px-4 py-3">Barang</th><th className="px-4 py-3 text-right">Jumlah</th><th className="px-4 py-3 text-right">Batas minimum</th><th className="px-4 py-3 text-right">Nilai stok</th></tr></thead>
      <tbody className="divide-y divide-border/70">{result.items.map((item) => <tr key={item.id}>
        <td className="px-4 py-3"><strong>{item.name}</strong><span className="block font-mono text-xs text-muted-foreground">{item.sku}</span></td>
        <td className="px-4 py-3 text-right tabular-nums">{formatQuantity(item.qtyMilli)} {item.unit}</td>
        <td className="px-4 py-3 text-right tabular-nums">{formatQuantity(item.minimumMilli)} {item.unit}</td>
        <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatRupiah(item.value)}</td>
      </tr>)}</tbody></table></section>
    <p className="mt-4 text-xs text-muted-foreground">Posisi per {result.asOf} saat halaman dibuka. Muat ulang untuk melihat transaksi terbaru.</p>
  </>;
}
