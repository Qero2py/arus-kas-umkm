import "server-only";

import { formatQuantity } from "@/lib/inventory";
import { ownerContext } from "@/lib/supabase/workspace";
import { parseSaleLines } from "@/lib/sale-line";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function safeAmount(value: unknown) {
  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error("Nominal invoice tidak valid.");
  return amount;
}

export async function loadInvoice(id: string) {
  if (!uuid.test(id)) return { ok: false as const, message: "Nomor invoice tidak valid." };
  const context = await ownerContext();
  if (context.status !== "ok" || context.role !== "owner")
    return { ok: false as const, message: "Hanya pemilik yang dapat membuka invoice." };
  const document = await context.supabase.from("accounting_credit_documents")
    .select("id,kind,contact_id,contact_name,document_no,issue_date,due_date,description,amount,recognition_account_id,voided_at")
    .eq("id", id).eq("business_id", context.business.id).maybeSingle();
  if (document.error || !document.data || document.data.kind !== "sale" || !document.data.recognition_account_id)
    return { ok: false as const, message: "Invoice penjualan tidak ditemukan." };
  const [contact, payments, retail] = await Promise.all([
    context.supabase.from("accounting_contacts").select("phone,address")
      .eq("id", document.data.contact_id).eq("business_id", context.business.id).maybeSingle(),
    context.supabase.from("accounting_credit_payments").select("amount")
      .eq("document_id", id).eq("business_id", context.business.id),
    context.supabase.from("retail_sales").select("id")
      .eq("credit_document_id", id).eq("business_id", context.business.id).maybeSingle(),
  ]);
  if (contact.error || payments.error || retail.error) return { ok: false as const, message: "Rincian invoice belum dapat dimuat." };
  const linesResult = retail.data ? await context.supabase.from("retail_sale_lines")
    .select("product_name,sku,unit,qty_milli,unit_price,amount")
    .eq("business_id", context.business.id).eq("sale_id", retail.data.id).order("line_no") : null;
  const movement = retail.data ? null : await context.supabase.from("inventory_movements")
    .select("product_id,qty_delta_milli")
    .eq("credit_document_id", id).eq("business_id", context.business.id)
    .eq("event_kind", "sale").maybeSingle();
  if (linesResult?.error || movement?.error) return { ok: false as const, message: "Rincian invoice belum dapat dimuat." };
  const product = movement?.data ? await context.supabase.from("inventory_products")
    .select("name,unit").eq("business_id", context.business.id)
    .eq("id", movement.data.product_id).maybeSingle() : null;
  if (product?.error || (movement?.data && !product?.data))
    return { ok: false as const, message: "Barang pada invoice belum dapat dimuat." };
  try {
    const amount = safeAmount(document.data.amount);
    const paid = (payments.data ?? []).reduce((sum, row) => sum + safeAmount(row.amount), 0);
    if (!Number.isSafeInteger(paid) || paid > amount) throw new Error("Pembayaran invoice belum cocok dengan tagihan.");
    const items = linesResult ? parseSaleLines((linesResult.data ?? []).map((line) => ({
      name: line.product_name, sku: line.sku, unit: line.unit,
      qtyMilli: line.qty_milli, unitPrice: line.unit_price, amount: line.amount,
    }))) : null;
    if (linesResult && (!items || items.reduce((sum, item) => sum + item.amount, 0) !== amount))
      throw new Error("Rincian invoice tidak cocok dengan total.");
    return { ok: true as const, invoice: {
      id, businessName: context.business.name,
      documentNo: document.data.document_no, issueDate: document.data.issue_date,
      dueDate: document.data.due_date,
      description: movement?.data && product?.data
        ? `${formatQuantity(Math.abs(Number(movement.data.qty_delta_milli)))} ${product.data.unit} × ${product.data.name}`
        : document.data.description,
      items,
      customerName: document.data.contact_name, phone: contact.data?.phone ?? "",
      address: contact.data?.address ?? "", amount, paid,
      outstanding: document.data.voided_at ? 0 : amount - paid,
      voided: Boolean(document.data.voided_at),
    } };
  } catch (error) {
    return { ok: false as const, message: error instanceof Error ? error.message : "Invoice tidak valid." };
  }
}

export type Invoice = Extract<Awaited<ReturnType<typeof loadInvoice>>, { ok: true }>["invoice"];
