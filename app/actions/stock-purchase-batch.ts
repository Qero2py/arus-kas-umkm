"use server";

import { revalidatePath } from "next/cache";
import { calculateSaleTotal } from "@/lib/cashier";
import { parseQuantity } from "@/lib/inventory";
import { ownerContext, todayInJakarta } from "@/lib/supabase/workspace";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const code = /^[0-9A-Z._-]{2,20}$/;
const documentNo = /^[A-Z0-9][A-Z0-9._/-]{0,39}$/;

export type PurchaseCatalogProduct = {
  id: string; sku: string; name: string; unit: string;
  purchase_price: number; qty_milli: number;
};

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function searchPurchaseProducts(query: string) {
  if (typeof query !== "string" || query.length > 80)
    return { ok: false as const, message: "Kata pencarian terlalu panjang." };
  const context = await ownerContext();
  if (context.status !== "ok" || !["owner", "manager"].includes(context.role))
    return { ok: false as const, message: "Akun ini tidak dapat mencari barang pembelian." };
  const { data, error } = await context.supabase.rpc("get_purchase_catalog", {
    p_business_id: context.business.id, p_query: query.trim(),
  });
  const products = (data as { products?: PurchaseCatalogProduct[] } | null)?.products;
  if (error || !Array.isArray(products))
    return { ok: false as const, message: "Barang pembelian belum dapat dicari." };
  return { ok: true as const, products };
}

export async function postStockPurchaseBatch(input: {
  id: string; date: string; payment: "cash" | "credit";
  cashAccountCode: string; controlAccountCode: string;
  contactId: string; documentNo: string; dueDate: string;
  items: { productId: string; qty: string; unitPrice: number }[];
}) {
  if (!uuid.test(input?.id ?? "") || !validDate(input?.date ?? "")
    || input.date > todayInJakarta() || !["cash", "credit"].includes(input?.payment)
    || !Array.isArray(input?.items) || input.items.length < 1 || input.items.length > 30)
    return { ok: false as const, message: "Periksa tanggal dan daftar barang pembelian." };
  const productIds = new Set<string>();
  let total = 0;
  const items: { productId: string; qtyMilli: string; unitPrice: string }[] = [];
  for (const item of input.items) {
    const qty = parseQuantity(item?.qty ?? "");
    const amount = calculateSaleTotal(item?.qty ?? "", item?.unitPrice);
    if (!uuid.test(item?.productId ?? "") || productIds.has(item.productId)
      || qty === null || qty <= 0 || amount === null || amount <= 0)
      return { ok: false as const, message: "Periksa jumlah, harga, dan barang yang berulang." };
    productIds.add(item.productId); total += amount;
    if (!Number.isSafeInteger(total))
      return { ok: false as const, message: "Total pembelian terlalu besar." };
    items.push({ productId: item.productId, qtyMilli: String(qty), unitPrice: String(item.unitPrice) });
  }
  const number = typeof input.documentNo === "string" ? input.documentNo.trim().toUpperCase() : "";
  if (input.payment === "cash" ? !code.test(input.cashAccountCode ?? "")
    : !uuid.test(input.contactId ?? "") || !code.test(input.controlAccountCode ?? "")
      || !documentNo.test(number) || !validDate(input.dueDate ?? "") || input.dueDate < input.date)
    return { ok: false as const, message: "Periksa kas atau rincian utang pemasok." };
  const context = await ownerContext();
  if (context.status !== "ok" || !["owner", "manager"].includes(context.role)
    || (context.role === "manager" && input.payment !== "cash"))
    return { ok: false as const, message: "Pengelola hanya dapat mencatat pembelian stok yang langsung dibayar." };
  const { data, error } = await context.supabase.rpc("post_stock_purchase_batch", {
    p_business_id: context.business.id, p_purchase_id: input.id,
    p_payload: { date: input.date, payment: input.payment, items,
      cashAccountCode: input.cashAccountCode, controlAccountCode: input.controlAccountCode,
      contactId: input.contactId, documentNo: number, dueDate: input.dueDate },
  });
  if (error) return { ok: false as const, message: error.code === "23505"
    ? "Nomor dokumen atau transaksi sudah digunakan. Periksa daftar sebelum mengulang."
    : error.code === "23514" ? "Pembelian ditolak. Periksa tanggal, akun, dan keseimbangan persediaan."
      : "Pembelian belum dapat dibukukan. Periksa data dan koneksi." };
  const result = data as { journalId?: string; documentId?: string | null } | null;
  if (!result?.journalId || !uuid.test(result.journalId))
    return { ok: false as const, message: "Hasil pembelian belum diketahui. Periksa kartu stok sebelum mengulang." };
  for (const path of ["/staff-stock", "/accounting/inventory", "/accounting/reports", "/accounting/credit",
    "/accounting/statements", "/accounting/cash-flow", "/cashier", "/transactions"])
    revalidatePath(path);
  return { ok: true as const, journalId: result.journalId,
    documentId: result.documentId ?? "" };
}
