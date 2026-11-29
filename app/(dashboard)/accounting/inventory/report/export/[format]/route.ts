import { createInventoryValuationExport } from "@/lib/inventory-valuation-export";
import { createPdf } from "@/lib/report-pdf";
import { createXlsx } from "@/lib/report-xlsx";
import { loadInventoryValuation } from "@/lib/supabase/inventory-valuation";

export async function GET(_request: Request, context: { params: Promise<{ format: string }> }) {
  const { format } = await context.params;
  if (format !== "pdf" && format !== "xlsx") return new Response("Format tidak tersedia.", { status: 404 });
  const result = await loadInventoryValuation();
  if (!result.ok) return new Response(result.message, { status: 400,
    headers: { "Cache-Control": "private, no-store" } });
  try {
    const report = createInventoryValuationExport(result, new Date());
    const bytes = format === "pdf" ? await createPdf(report) : createXlsx(report);
    return new Response(new Uint8Array(bytes), { headers: {
      "Content-Type": format === "pdf" ? "application/pdf"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="arus-valuasi-persediaan-${result.asOf}.${format}"`,
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    } });
  } catch { return new Response("Berkas persediaan belum dapat dibuat.", { status: 500,
    headers: { "Cache-Control": "private, no-store" } }); }
}
