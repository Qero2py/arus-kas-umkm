import type { loadSalesAnalytics } from "@/lib/supabase/sales-analytics";
import type { ExportSheet } from "@/lib/report-export";
import { formatQuantity } from "@/lib/inventory";

type Report = Extract<Awaited<ReturnType<typeof loadSalesAnalytics>>, { ok: true }>;

export function createSalesAnalyticsExport(input: Report, generatedAt: Date) {
  const sheets: ExportSheet[] = [{
    name: "Barang dan Jasa", title: "Analisis penjualan per barang dan jasa",
    currentLabel: "Penjualan", priorLabel: "HPP",
    rows: [
      { kind: "text", label: `Periode ${input.start} sampai ${input.end}. Hanya penjualan dengan rincian katalog yang dapat diatribusikan.` },
      { kind: "section", label: "Barang dan jasa" },
      ...input.products.map((item) => ({ kind: "money" as const,
        label: `${item.sku} · ${item.name} · ${formatQuantity(item.quantityMilli)} ${item.unit}`,
        current: item.revenue, prior: item.cogs })),
    ],
  }, {
    name: "Pelanggan", title: "Analisis penjualan per pelanggan",
    currentLabel: "Penjualan", priorLabel: "—",
    rows: [
      { kind: "text", label: `Periode ${input.start} sampai ${input.end}. Hanya dokumen dengan kontak pelanggan yang dapat diatribusikan.` },
      { kind: "section", label: "Pelanggan" },
      ...input.customers.map((item) => ({ kind: "money" as const,
        label: `${item.name} · ${item.documentCount} dokumen`,
        current: item.revenue, prior: 0 })),
    ],
  }];
  return { businessName: input.businessName, asOf: input.end,
    generatedAt: new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(generatedAt),
    status: "DRAF" as const, currency: "Rupiah" as const, sheets };
}
