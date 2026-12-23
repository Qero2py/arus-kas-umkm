"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { postInventoryEvent } from "@/app/actions/inventory";
import { searchPurchaseProducts, type PurchaseCatalogProduct } from "@/app/actions/stock-purchase-batch";
import type { Account } from "@/lib/accounting";
import { formatQuantity, parseQuantity } from "@/lib/inventory";

const field = "mt-1.5 h-11 w-full rounded-lg border border-border bg-background px-3 text-sm";

export function StaffStockCountView({ bookDate, today, accounts, initialProducts, catalogComplete }: {
  bookDate: string; today: string; accounts: Account[];
  initialProducts: PurchaseCatalogProduct[]; catalogComplete: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [resultsQuery, setResultsQuery] = useState("");
  const [products, setProducts] = useState<PurchaseCatalogProduct[]>(initialProducts);
  const [selected, setSelected] = useState<PurchaseCatalogProduct | null>(null);
  const [searchError, setSearchError] = useState("");
  const [searching, setSearching] = useState(false);
  const [date, setDate] = useState(today);
  const [physicalQty, setPhysicalQty] = useState("");
  const [newStockValue, setNewStockValue] = useState("");
  const [expenseCode, setExpenseCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const requestId = useRef<string | null>(null);
  const search = query.trim();
  const parsedPhysicalQty = parseQuantity(physicalQty);
  const localProducts = initialProducts.filter((item) => `${item.name} ${item.sku}`.toLocaleLowerCase("id-ID")
    .includes(search.toLocaleLowerCase("id-ID")));
  const visibleProducts = !catalogComplete && search && resultsQuery === search ? products : localProducts;

  useEffect(() => {
    if (selected) return;
    let active = true;
    const search = query.trim();
    if (!search || catalogComplete) return;
    const timer = setTimeout(async () => {
      setSearching(true); setSearchError("");
      try {
        const result = await searchPurchaseProducts(search);
        if (!active) return;
        if (result.ok) setProducts(result.products);
        else { setProducts([]); setSearchError(result.message); }
      } catch { if (active) { setProducts([]); setSearchError("Barang belum dapat dicari."); } }
      finally { if (active) { setResultsQuery(search); setSearching(false); } }
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [query, selected, initialProducts, catalogComplete]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy || !selected) return;
    const qty = parseQuantity(physicalQty);
    const value = Number(newStockValue || 0);
    if (qty === null || qty === selected.qty_milli || !Number.isSafeInteger(value)
      || value < 0 || (selected.qty_milli === 0 && qty > 0 && value === 0)
      || !expenseCode) {
      setError("Isi stok fisik yang berbeda. Jika stok sebelumnya nol, isi nilai tambahan barang."); return;
    }
    if (qty < selected.qty_milli && !window.confirm(
      `Stok ${selected.name} akan berkurang ${formatQuantity(selected.qty_milli - qty)} ${selected.unit}. Lanjutkan pembukuan selisih?`
    )) return;
    requestId.current ??= crypto.randomUUID();
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await postInventoryEvent({
        id: requestId.current, kind: "opname", productId: selected.id,
        date, qty: physicalQty, amount: value, payment: "cash",
        cashAccountCode: "", controlAccountCode: "", expenseAccountCode: expenseCode,
        contactId: "", documentNo: "", dueDate: date,
      });
      if (!result.ok) { setError(result.message); return; }
      requestId.current = null; setSelected(null); setQuery(""); setProducts([]);
      setPhysicalQty(""); setNewStockValue("");
      setMessage("Hasil hitung stok dan jurnal selisih sudah dibukukan.");
      router.refresh();
    } catch { setError("Hasil opname belum diketahui. Periksa stok sebelum mencoba lagi."); }
    finally { setBusy(false); }
  }

  return <section className="h-fit rounded-xl border border-border bg-card p-5 sm:p-6">
    <h2 className="text-base font-semibold">Hitung stok fisik</h2>
    <p className="mt-1 text-xs leading-5 text-muted-foreground">Masukkan jumlah yang benar-benar ada. Selisih dengan sistem dibukukan sebagai penyesuaian stok.</p>
    <form onSubmit={submit} className="mt-5 space-y-4">
      <div><label htmlFor="staff-stock-search" className="text-sm font-medium">Cari barang</label>
        <input id="staff-stock-search" type="search" value={query}
          onChange={(event) => { setQuery(event.target.value); setSearching(false); setSearchError(""); setSelected(null); requestId.current = null; }}
          onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
          maxLength={80} placeholder="Ketik nama atau SKU" autoComplete="off" className={field} />
        {selected ? <p className="mt-2 rounded-lg bg-secondary p-3 text-sm">{selected.name} · sistem: {formatQuantity(selected.qty_milli)} {selected.unit}
          <button type="button" onClick={() => { setSelected(null); setQuery(""); }} className="ml-2 font-semibold text-primary underline">Ubah</button></p>
          : <div className="mt-2" aria-live="polite">{!catalogComplete && (searching || resultsQuery !== search) && !visibleProducts.length
            ? <p className="text-xs text-muted-foreground">Mencari barang…</p>
            : searchError ? <p role="alert" className="text-xs text-[#812e22]">{searchError}</p>
            : visibleProducts.length ? <ul className="max-h-44 overflow-y-auto rounded-lg border border-border">{visibleProducts.map((item) => <li key={item.id}><button type="button"
              onClick={() => { setSelected(item); setQuery(item.name); setPhysicalQty(String(item.qty_milli / 1000).replace(".", ",")); requestId.current = null; }}
              className="min-h-10 w-full border-b border-border px-3 text-left text-sm hover:bg-secondary">{item.name} · {item.sku} · {formatQuantity(item.qty_milli)} {item.unit}</button></li>)}</ul>
              : <p className="text-xs text-muted-foreground">Barang tidak ditemukan.</p>}</div>}</div>
      <label className="block text-sm font-medium">Tanggal hitung<input type="date" min={bookDate} max={today} value={date}
        onChange={(event) => { setDate(event.target.value); requestId.current = null; }} required className={field} /></label>
      <label className="block text-sm font-medium">Jumlah fisik ({selected?.unit ?? "unit"})<input value={physicalQty}
        onChange={(event) => { setPhysicalQty(event.target.value); requestId.current = null; }}
        inputMode="decimal" required placeholder="0" className={field} /></label>
      {physicalQty && <p className="text-xs text-muted-foreground">{parsedPhysicalQty === null
        ? "Jumlah tidak jelas. Gunakan 1500 untuk seribu lima ratus atau 1,5 untuk satu setengah."
        : `Terbaca: ${formatQuantity(parsedPhysicalQty)} ${selected?.unit ?? "unit"}${selected && parsedPhysicalQty !== selected.qty_milli
          ? ` · stok ${parsedPhysicalQty < selected.qty_milli ? "berkurang" : "bertambah"} ${formatQuantity(Math.abs(parsedPhysicalQty - selected.qty_milli))} ${selected.unit}` : ""}`}</p>}
      {selected?.qty_milli === 0 && <label className="block text-sm font-medium">Nilai barang yang ditemukan (Rp)<input
        type="number" min="1" step="1" value={newStockValue}
        onChange={(event) => { setNewStockValue(event.target.value); requestId.current = null; }}
        required className={field} /></label>}
      <label className="block text-sm font-medium">Akun selisih stok<select value={expenseCode}
        onChange={(event) => { setExpenseCode(event.target.value); requestId.current = null; }}
        required className={field}><option value="" disabled hidden>Pilih akun</option>
        {accounts.filter((item) => item.active && item.role === "expense").map((item) =>
          <option key={item.code} value={item.code}>{item.code} · {item.name}</option>)}</select></label>
      <button type="submit" disabled={busy || !selected}
        className="min-h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60">{busy ? "Membukukan…" : "Bukukan selisih stok"}</button>
      {message && <p role="status" className="text-xs text-[#28513a]">{message}</p>}
      {error && <p role="alert" className="text-xs text-[#812e22]">{error}</p>}
    </form>
  </section>;
}
