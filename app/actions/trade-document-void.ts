"use server";

import { revalidatePath } from "next/cache";
import { ownerContext, todayInJakarta } from "@/lib/supabase/workspace";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function voidTradeDocument(input: {
  documentId: string; kind: "sale" | "purchase"; voidId: string;
  date: string; reason: string; cashReturnConfirmed: boolean;
}) {
  const reason = typeof input?.reason === "string" ? input.reason.trim() : "";
  if (!uuid.test(input?.documentId ?? "") || !uuid.test(input?.voidId ?? "")
    || !["sale", "purchase"].includes(input?.kind)
    || !validDate(input?.date ?? "") || input.date > todayInJakarta()
    || reason.length < 10 || reason.length > 500
    || typeof input.cashReturnConfirmed !== "boolean")
    return { ok: false as const, message: "Periksa tanggal dan alasan pembatalan (minimal 10 karakter)." };
  const context = await ownerContext();
  if (context.status !== "ok" || context.role !== "owner")
    return { ok: false as const, message: "Hanya pemilik yang dapat membatalkan dokumen." };
  const { data, error } = await context.supabase.rpc("void_trade_document", {
    p_business_id: context.business.id, p_document_id: input.documentId,
    p_kind: input.kind, p_void_id: input.voidId, p_void_date: input.date,
    p_reason: reason, p_cash_return_confirmed: input.cashReturnConfirmed,
  });
  if (error) return { ok: false as const, message: error.code === "23505"
    ? "Dokumen ini sudah dibatalkan. Muat ulang daftar."
    : error.code === "23514"
      ? "Pembatalan ditolak. Pastikan bulan masih terbuka, belum ada mutasi stok berikutnya, dan bon tempo belum dibayar atau dikoreksi."
      : "Dokumen belum dapat dibatalkan. Periksa koneksi dan status dokumen." };
  if (typeof data !== "string" || !uuid.test(data))
    return { ok: false as const, message: "Hasil pembatalan belum diketahui. Muat ulang laporan sebelum mengulang." };
  for (const path of ["/cashier", "/accounting/inventory", "/accounting/credit",
    "/accounting/reports", "/accounting/sales", "/accounting/statements",
    "/accounting/cash-flow", "/transactions"])
    revalidatePath(path);
  return { ok: true as const, reversalJournalId: data };
}
