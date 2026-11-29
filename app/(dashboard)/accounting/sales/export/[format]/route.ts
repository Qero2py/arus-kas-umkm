import { createPdf } from "@/lib/report-pdf";
import { createXlsx } from "@/lib/report-xlsx";
import { createSalesAnalyticsExport } from "@/lib/sales-analytics-export";
import { loadSalesAnalytics } from "@/lib/supabase/sales-analytics";
import { todayInJakarta } from "@/lib/supabase/workspace";

export async function GET(request: Request, context: { params: Promise<{ format: string }> }) {
  const { format } = await context.params;
  if (format !== "pdf" && format !== "xlsx") return new Response("Format tidak tersedia.", { status: 404 });
  const params = new URL(request.url).searchParams;
  const today = todayInJakarta();
  const start = params.get("start") ?? `${today.slice(0, 7)}-01`;
  const end = params.get("end") ?? today;
  const result = await loadSalesAnalytics(start, end);
  if (!result.ok) return new Response(result.message, { status: 400,
    headers: { "Cache-Control": "private, no-store" } });
  try {
    const report = createSalesAnalyticsExport(result, new Date());
    const bytes = format === "pdf" ? await createPdf(report) : createXlsx(report);
    return new Response(new Uint8Array(bytes), { headers: {
      "Content-Type": format === "pdf" ? "application/pdf"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="arus-analisis-penjualan-${start}-${end}.${format}"`,
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    } });
  } catch { return new Response("Berkas analisis belum dapat dibuat.", { status: 500,
    headers: { "Cache-Control": "private, no-store" } }); }
}
