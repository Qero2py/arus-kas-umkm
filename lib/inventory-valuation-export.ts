import type { loadInventoryValuation } from "@/lib/supabase/inventory-valuation";
import type { ExportSheet } from "@/lib/report-export";
import { formatQuantity } from "@/lib/inventory";

type Report = Extract<Awaited<ReturnType<typeof loadInventoryValuation>>, { ok: true }>;

export function createInventoryValuationExport(input: Report, generatedAt: Date) {
  const sheets: ExportSheet[] = [{
    name: "Valuasi Stok", title: "Valuasi persediaan saat ini",
    currentLabel: "Nilai stok", priorLabel: "—",
    rows: [
      { kind: "text", label: `Posisi stok saat laporan dibuat pada ${input.asOf}. Nilai telah dicocokkan dengan buku besar.` },
      { kind: "section", label: "Barang persediaan" },
      ...input.items.map((item) => ({ kind: "money" as const,
        label: `${item.sku} · ${item.name} · ${formatQuantity(item.qtyMilli)} ${item.unit}${item.qtyMilli <= item.minimumMilli ? " · stok minimum" : ""}`,
        current: item.value, prior: 0 })),
      { kind: "money", label: "Jumlah nilai persediaan", current: input.total, prior: 0, strong: true },
      { kind: "text", label: `${input.lowStockCount} barang berada pada atau di bawah batas stok minimum.` },
    ],
  }];
  return { businessName: input.businessName, asOf: input.asOf,
    generatedAt: new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(generatedAt),
    status: "DRAF" as const, currency: "Rupiah" as const, sheets };
}
