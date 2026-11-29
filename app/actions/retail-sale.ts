"use server";

import { revalidatePath } from "next/cache";
import { calculateSaleTotal } from "@/lib/cashier";
import { parseQuantity } from "@/lib/inventory";
import { ownerContext, todayInJakarta } from "@/lib/supabase/workspace";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const code = /^[0-9A-Z._-]{2,20}$/;
const documentNo = /^[A-Z0-9][A-Z0-9._/-]{0,39}$/;

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function postRetailSale(input: {
  id: string; date: string; payment: "cash" | "credit";
  cashAccountCode: string; controlAccountCode: string;
  contactId: string; documentNo: string; dueDate: string;
  items: { productId: string; qty: string; unitPrice: number }[];
}) {
  if (!uuid.test(input?.id ?? "") || !validDate(input?.date ?? "")
    || input.date > todayInJakarta() || !["cash", "credit"].includes(input?.payment)
    || !Array.isArray(input?.items) || input.items.length < 1 || input.items.length > 30)
    return { ok: false as const, message: "Periksa tanggal dan daftar barang." };
  const productIds = new Set<string>();
  let total = 0;
  const items: { productId: string; qtyMilli: string; unitPrice: string }[] = [];
  for (const item of input.items) {
    const qty = parseQuantity(item?.qty ?? "");
    const amount = calculateSaleTotal(item?.qty ?? "", item?.unitPrice);
    if (!uuid.test(item?.productId ?? "") || productIds.has(item.productId)
      || qty === null || qty <= 0 || amount === null || amount <= 0)
      return { ok: false as const, message: "Periksa jumlah, harga, dan barang yang berulang." };
    productIds.add(item.productId);
    total += amount;
    if (!Number.isSafeInteger(total))
      return { ok: false as const, message: "Total penjualan terlalu besar." };
    items.push({ productId: item.productId, qtyMilli: String(qty), unitPrice: String(item.unitPrice) });
  }
  const number = typeof input.documentNo === "string" ? input.documentNo.trim().toUpperCase() : "";
  if (input.payment === "cash" ? !code.test(input.cashAccountCode ?? "")
      || Boolean(input.contactId && !uuid.test(input.contactId))
    : !uuid.test(input.contactId ?? "") || !code.test(input.controlAccountCode ?? "")
      || !documentNo.test(number) || !validDate(input.dueDate ?? "") || input.dueDate < input.date)
    return { ok: false as const, message: "Periksa kas atau rincian bon tempo." };
  const context = await ownerContext();
  if (context.status !== "ok" || (context.role !== "owner" && context.role !== "manager")
    || (context.role !== "owner" && (input.payment === "credit" || Boolean(input.contactId))))
    return { ok: false as const, message: "Akun ini tidak dapat membukukan penjualan tersebut." };
  const { data, error } = await context.supabase.rpc("post_retail_sale_attributed", {
    p_business_id: context.business.id, p_sale_id: input.id,
    p_customer_id: input.payment === "cash" && input.contactId ? input.contactId : null,
    p_payload: { date: input.date, payment: input.payment, items,
      cashAccountCode: input.cashAccountCode, controlAccountCode: input.controlAccountCode,
      contactId: input.contactId, documentNo: number, dueDate: input.dueDate },
  });
  if (error) return { ok: false as const, message: error.code === "23505"
    ? "Nomor bon atau transaksi sudah digunakan. Periksa daftar transaksi sebelum mengulang."
    : error.code === "23514" ? "Penjualan ditolak. Periksa stok, tanggal, dan keseimbangan persediaan."
      : "Penjualan belum dapat dibukukan. Periksa data dan koneksi." };
  const result = data as { journalId?: string; documentId?: string | null } | null;
  if (!result?.journalId || !uuid.test(result.journalId))
    return { ok: false as const, message: "Hasil penjualan belum diketahui. Periksa transaksi sebelum mengulang." };
  for (const path of ["/cashier", "/transactions", "/accounting/inventory",
    "/accounting/reports", "/accounting/credit", "/accounting/sales",
    "/accounting/statements", "/accounting/cash-flow"])
    revalidatePath(path);
  return { ok: true as const, journalId: result.journalId,
    documentId: result.documentId ?? "" };
}
