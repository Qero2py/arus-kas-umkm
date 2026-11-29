"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { voidTradeDocument } from "@/app/actions/trade-document-void";

export function TradeDocumentVoid({ documentId, kind, payment, sourceDate, today, voided }: {
  documentId: string; kind: "sale" | "purchase"; payment: "cash" | "credit";
  sourceDate: string; today: string; voided: boolean;
}) {
  const router = useRouter();
  const requestId = useRef<string | null>(null);
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(
    today.slice(0, 7) === sourceDate.slice(0, 7) ? today : sourceDate);
  const [reason, setReason] = useState("");
  const [cashReturned, setCashReturned] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy || voided) return;
    if (date < sourceDate || date > today || date.slice(0, 7) !== sourceDate.slice(0, 7)
      || reason.trim().length < 10 || (payment === "cash" && !cashReturned)) {
      setError("Pilih tanggal pada bulan transaksi, tulis alasan, dan konfirmasi pengembalian uang."); return;
    }
    requestId.current ??= crypto.randomUUID();
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await voidTradeDocument({ documentId, kind, voidId: requestId.current,
        date, reason, cashReturnConfirmed: payment === "credit" || cashReturned });
      if (!result.ok) { setError(result.message); return; }
      requestId.current = null; setOpen(false);
      setNotice("Seluruh dokumen telah dibatalkan. Jurnal pembalik dan pemulihan stok tersimpan.");
      router.refresh();
    } catch { setError("Hasil pembatalan belum diketahui. Muat ulang daftar sebelum mengulang."); }
    finally { setBusy(false); }
  }

  if (voided) return <span className="inline-block rounded-md bg-[#fff0ed] px-2 py-1 text-xs font-semibold text-[#812e22]">Dibatalkan</span>;
  return <div className="space-y-2">
    <button type="button" onClick={() => setOpen((current) => !current)}
      className="min-h-10 text-xs font-semibold text-[#812e22] underline">{open ? "Tutup pembatalan" : "Batalkan seluruh dokumen"}</button>
    {open && <form onSubmit={submit} className="space-y-3 rounded-lg border border-[#dba99f] bg-[#fff8f6] p-3 text-sm">
      <p className="text-xs leading-5">Pembatalan membuat jurnal pembalik dan mengembalikan semua stok. Berlaku pada bulan yang sama, sebelum ada mutasi stok berikutnya{payment === "credit" ? " dan sebelum bon dibayar" : ""}.</p>
      <label className="block text-xs font-medium">Tanggal pembatalan<input type="date" min={sourceDate} max={today} value={date}
        onChange={(event) => { setDate(event.target.value); requestId.current = null; }} required
        className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 text-sm" /></label>
      <label className="block text-xs font-medium">Alasan pembatalan<textarea value={reason}
        onChange={(event) => { setReason(event.target.value); requestId.current = null; }}
        required minLength={10} maxLength={500} rows={2} className="mt-1 w-full rounded-lg border border-border bg-background p-3 text-sm" /></label>
      {payment === "cash" && <label className="flex items-start gap-2 text-xs leading-5"><input type="checkbox" checked={cashReturned}
        onChange={(event) => { setCashReturned(event.target.checked); requestId.current = null; }} required className="mt-1" />
        <span>{kind === "sale" ? "Uang pelanggan sudah dikembalikan." : "Uang pembelian sudah dikembalikan oleh pemasok."}</span></label>}
      <button disabled={busy} type="submit" className="min-h-10 rounded-lg bg-[#812e22] px-4 text-xs font-semibold text-white disabled:opacity-50">{busy ? "Membatalkan…" : "Konfirmasi pembatalan"}</button>
    </form>}
    {notice && <p role="status" className="text-xs text-[#28513a]">{notice}</p>}
    {error && <p role="alert" className="text-xs text-[#812e22]">{error}</p>}
  </div>;
}
