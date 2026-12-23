"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { postStockPurchaseBatch, searchPurchaseProducts, type PurchaseCatalogProduct } from "@/app/actions/stock-purchase-batch";
import { ContactPicker } from "@/components/contact-picker";
import { TradeDocumentVoid } from "@/components/trade-document-void";
import type { Account } from "@/lib/accounting";
import { calculateSaleTotal } from "@/lib/cashier";
import { formatRupiah } from "@/lib/format";
import { formatQuantity, parseQuantity } from "@/lib/inventory";
import type { RecentStockPurchase } from "@/lib/supabase/inventory";

const field = "mt-1.5 h-11 w-full rounded-lg border border-border bg-background px-3 text-sm outline-none focus:border-primary";
type PurchaseLine = { product: PurchaseCatalogProduct; qty: string; unitPrice: string };

export function StockPurchaseBatchView({ bookDate, today, accounts, recentPurchases,
  purchasePage, hasMorePurchases, productPage, selectedProductId, role = "owner",
  initialProducts, catalogComplete }: {
  bookDate: string; today: string; accounts: Account[]; recentPurchases: RecentStockPurchase[];
  purchasePage: number; hasMorePurchases: boolean; productPage: number; selectedProductId: string;
  role?: "owner" | "manager"; initialProducts: PurchaseCatalogProduct[]; catalogComplete: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [resultsQuery, setResultsQuery] = useState("");
  const [products, setProducts] = useState<PurchaseCatalogProduct[]>(initialProducts);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [draftProduct, setDraftProduct] = useState<PurchaseCatalogProduct | null>(null);
  const [draftQty, setDraftQty] = useState("1");
  const [draftPrice, setDraftPrice] = useState("");
  const [cart, setCart] = useState<PurchaseLine[]>([]);
  const [date, setDate] = useState(today);
  const [payment, setPayment] = useState<"cash" | "credit">("cash");
  const [cashCode, setCashCode] = useState("");
  const [controlCode, setControlCode] = useState("");
  const [contactId, setContactId] = useState("");
  const [documentNo, setDocumentNo] = useState("");
  const [dueDate, setDueDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const requestId = useRef<string | null>(null);
  const total = cart.reduce((sum, line) => sum + (calculateSaleTotal(line.qty, Number(line.unitPrice)) ?? 0), 0);
  const search = query.trim();
  const localProducts = initialProducts.filter((item) => `${item.name} ${item.sku}`.toLocaleLowerCase("id-ID")
    .includes(search.toLocaleLowerCase("id-ID")));
  const visibleProducts = !catalogComplete && search && resultsQuery === search ? products : localProducts;

  useEffect(() => {
    if (draftProduct) return;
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
      } catch {
        if (active) { setProducts([]); setSearchError("Barang belum dapat dicari. Coba lagi."); }
      } finally {
        if (active) { setResultsQuery(search); setSearching(false); }
      }
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [query, draftProduct, initialProducts, catalogComplete]);

  function addLine() {
    const qty = parseQuantity(draftQty);
    const price = Number(draftPrice);
    if (!draftProduct || qty === null || qty <= 0 || calculateSaleTotal(draftQty, price) === null) {
      setError("Periksa jumlah dan harga beli barang."); return;
    }
    if (cart.some((item) => item.product.id === draftProduct.id) || cart.length >= 30) {
      setError("Barang sudah ada di daftar atau batas 30 baris tercapai."); return;
    }
    setCart((current) => [...current, { product: draftProduct, qty: draftQty, unitPrice: draftPrice }]);
    setDraftProduct(null); setDraftQty("1"); setDraftPrice("");
    setQuery(""); setResultsQuery(""); setProducts([]); setError(""); requestId.current = null;
  }

  function updateLine(id: string, change: Partial<Pick<PurchaseLine, "qty" | "unitPrice">>) {
    setCart((current) => current.map((line) => line.product.id === id ? { ...line, ...change } : line));
    requestId.current = null;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return;
    if (!cart.length || !Number.isSafeInteger(total) || total <= 0 || date < bookDate || date > today
      || cart.some((line) => {
        const qty = parseQuantity(line.qty);
        return qty === null || qty <= 0
          || calculateSaleTotal(line.qty, Number(line.unitPrice)) === null;
      })) {
      setError("Periksa tanggal, jumlah, dan harga semua barang."); return;
    }
    if (payment === "cash" ? !cashCode
      : !contactId || !controlCode || !documentNo.trim() || dueDate < date) {
      setError("Pilih akun kas atau lengkapi pemasok, nomor dokumen, jatuh tempo, dan akun utang."); return;
    }
    const id = requestId.current ?? crypto.randomUUID();
    requestId.current = id;
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await postStockPurchaseBatch({ id, date, payment,
        cashAccountCode: cashCode, controlAccountCode: controlCode,
        contactId, documentNo, dueDate,
        items: cart.map((line) => ({ productId: line.product.id,
          qty: line.qty, unitPrice: Number(line.unitPrice) })) });
      if (!result.ok) { setError(result.message); return; }
      requestId.current = null; setCart([]); setDocumentNo(""); setContactId("");
      setMessage(`Pembelian ${cart.length} barang sudah dibukukan dalam satu jurnal${payment === "credit" ? " dan satu tagihan pemasok" : ""}.`);
      const fresh = await searchPurchaseProducts("").catch(() => null);
      if (fresh?.ok) setProducts(fresh.products);
      router.refresh();
    } catch { setError("Hasil pembelian belum diketahui. Periksa kartu stok atau tagihan sebelum mengulang."); }
    finally { setBusy(false); }
  }

  return <section className="mt-5 rounded-xl border border-border bg-card p-5 sm:p-6">
    <h2 className="text-base font-semibold">Pembelian stok</h2>
    <p className="mt-1 text-xs leading-5 text-muted-foreground">Tambahkan beberapa barang ke satu pembelian. Kuantitas, nilai persediaan, kas atau utang, dan jurnal dibukukan bersama. Periksa seluruh baris sebelum menyimpan karena koreksi pembelian berisi banyak barang belum tersedia.</p>
    <form onSubmit={submit} className="mt-5 space-y-5">
      <div><label htmlFor="purchase-product-search" className="block text-sm font-medium">Cari barang stok</label>
        <input id="purchase-product-search" type="search" value={query} onChange={(event) => {
          setQuery(event.target.value); setSearching(false); setSearchError(""); setDraftProduct(null);
        }} onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
          maxLength={80} placeholder="Ketik nama atau SKU" autoComplete="off" className={field} />
        {draftProduct ? <div className="mt-2 space-y-3 rounded-lg border border-primary/30 bg-secondary p-3">
          <div className="flex items-start justify-between gap-3"><div><strong className="text-sm">{draftProduct.name}</strong><p className="text-xs text-muted-foreground">{draftProduct.sku} · tersedia {formatQuantity(draftProduct.qty_milli)} {draftProduct.unit}</p></div>
            <button type="button" onClick={() => { setDraftProduct(null); setQuery(""); }} className="min-h-10 text-sm font-semibold text-primary underline">Ubah</button></div>
          <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-medium">Jumlah ({draftProduct.unit})<input value={draftQty} onChange={(event) => setDraftQty(event.target.value)} inputMode="decimal" className={field} /></label>
            <label className="text-xs font-medium">Harga beli per unit (Rp)<input type="number" min="1" step="1" value={draftPrice} onChange={(event) => setDraftPrice(event.target.value)} className={field} /></label></div>
          {draftQty && <p className="text-xs text-muted-foreground">{parseQuantity(draftQty) === null
            ? "Jumlah tidak jelas. Tulis 1500 untuk seribu lima ratus atau 1,5 untuk satu setengah."
            : `Terbaca: ${formatQuantity(parseQuantity(draftQty)!)} ${draftProduct.unit}`}</p>}
          <button type="button" onClick={addLine} className="min-h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground">Tambah ke pembelian</button>
        </div> : <div className="mt-2" aria-live="polite">{!catalogComplete && (searching || resultsQuery !== search) && !visibleProducts.length
          ? <p className="text-sm text-muted-foreground">Mencari barang…</p>
          : searchError ? <p role="alert" className="text-sm text-[#812e22]">{searchError}</p>
            : visibleProducts.length ? <ul className="max-h-64 overflow-y-auto rounded-lg border border-border">
              {visibleProducts.map((item) => <li key={item.id} className="border-b border-border last:border-b-0"><button type="button" disabled={cart.some((line) => line.product.id === item.id)} onClick={() => {
                setDraftProduct(item); setQuery(item.name); setDraftQty("1"); setDraftPrice(String(item.purchase_price));
              }} className="flex min-h-12 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-secondary disabled:opacity-40">
                <span><strong>{item.name}</strong><span className="block text-xs text-muted-foreground">{item.sku} · {formatQuantity(item.qty_milli)} {item.unit}</span></span>
                <span className="shrink-0 font-semibold tabular-nums">{formatRupiah(item.purchase_price)}</span></button></li>)}</ul>
              : <p className="text-sm text-muted-foreground">{query.trim() ? "Tidak ada barang yang cocok." : "Belum ada barang stok."}</p>}</div>}
      </div>
      <div className="space-y-3"><h3 className="text-sm font-semibold">Daftar pembelian · {cart.length} barang</h3>
        {cart.length ? cart.map((line) => <div key={line.product.id} className="rounded-lg border border-border p-3">
          <div className="flex items-start justify-between gap-3"><div><strong className="text-sm">{line.product.name}</strong><p className="text-xs text-muted-foreground">{line.product.sku}</p></div>
            <button type="button" onClick={() => { setCart((current) => current.filter((item) => item.product.id !== line.product.id)); requestId.current = null; }} className="min-h-10 text-xs font-semibold text-[#812e22] underline">Hapus</button></div>
          <div className="mt-2 grid gap-3 sm:grid-cols-[1fr_1fr_auto]"><label className="text-xs font-medium">Jumlah ({line.product.unit})<input value={line.qty} onChange={(event) => updateLine(line.product.id, { qty: event.target.value })} inputMode="decimal" required className={field} /></label>
            <label className="text-xs font-medium">Harga/unit (Rp)<input type="number" min="1" step="1" value={line.unitPrice} onChange={(event) => updateLine(line.product.id, { unitPrice: event.target.value })} required className={field} /></label>
            <p className="self-end pb-3 text-sm font-semibold tabular-nums">{formatRupiah(calculateSaleTotal(line.qty, Number(line.unitPrice)) ?? 0)}</p></div></div>)
          : <p className="text-sm text-muted-foreground">Pilih barang stok di atas untuk memulai pembelian.</p>}</div>
      <div className="grid gap-4 sm:grid-cols-2"><label className="block text-sm font-medium">Tanggal pembelian<input type="date" min={bookDate} max={today} value={date} onChange={(event) => { setDate(event.target.value); requestId.current = null; }} required className={field} /></label>
        <label className="block text-sm font-medium">Cara bayar<select value={payment} onChange={(event) => { setPayment(event.target.value as "cash" | "credit"); setContactId(""); requestId.current = null; }} className={field}>
          <option value="cash">Lunas sekarang</option>{role === "owner" && <option value="credit">Tempo · utang pemasok</option>}</select></label></div>
      <div className="rounded-xl bg-[#edf3e9] p-4"><p className="text-xs font-medium text-muted-foreground">Total pembelian</p><p className="mt-1 text-2xl font-bold tabular-nums text-primary">{formatRupiah(total)}</p></div>
      {payment === "cash" ? <label className="block text-sm font-medium">Dibayar dari kas/bank<select value={cashCode} onChange={(event) => { setCashCode(event.target.value); requestId.current = null; }} required className={field}>
        {!cashCode && <option value="" disabled hidden>Pilih kas/bank</option>}{accounts.filter((item) => item.active && item.role === "cash").map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}</select></label>
        : <div className="space-y-4 rounded-xl border border-border p-4"><ContactPicker kind="purchase" value={contactId} onChange={(id) => { setContactId(id); requestId.current = null; }} />
          <div className="grid gap-4 sm:grid-cols-2"><label className="block text-sm font-medium">Nomor dokumen pemasok<input value={documentNo} onChange={(event) => { setDocumentNo(event.target.value.toUpperCase()); requestId.current = null; }} required maxLength={40} pattern="[A-Z0-9][A-Z0-9._/-]{0,39}" placeholder="FAKTUR-001" className={field} /></label>
            <label className="block text-sm font-medium">Jatuh tempo<input type="date" min={date} value={dueDate} onChange={(event) => { setDueDate(event.target.value); requestId.current = null; }} required className={field} /></label></div>
          <label className="block text-sm font-medium">Akun utang<select value={controlCode} onChange={(event) => { setControlCode(event.target.value); requestId.current = null; }} required className={field}>
            {!controlCode && <option value="" disabled hidden>Pilih akun utang</option>}{accounts.filter((item) => item.active && item.role === "payable").map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}</select></label></div>}
      <button type="submit" disabled={busy || cart.length === 0} className="min-h-11 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-60">{busy ? "Membukukan…" : "Bukukan pembelian"}</button>
      {message && <p role="status" className="rounded-lg border border-[#a8c7ae] bg-[#edf5ee] p-3 text-sm text-[#28513a]">{message}</p>}
      {error && <p role="alert" className="rounded-lg border border-[#dba99f] bg-[#fff3f0] p-3 text-sm text-[#812e22]">{error}</p>}
    </form>
    {role === "owner" && <div className="mt-7 border-t border-border pt-5"><h3 className="text-sm font-semibold">Riwayat pembelian stok</h3>
      {recentPurchases.length ? <ul className="mt-2 divide-y divide-border">{recentPurchases.map((purchase) =>
        <li key={purchase.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
          <div><strong>{purchase.purchase_date} · {purchase.payment === "cash" ? "Lunas" : "Tempo"}</strong>
            <p className="mt-1 font-semibold tabular-nums">{formatRupiah(Number(purchase.amount))}</p></div>
          <TradeDocumentVoid documentId={purchase.id} kind="purchase" payment={purchase.payment}
            sourceDate={purchase.purchase_date} today={today} voided={Boolean(purchase.voided_at)} />
        </li>)}</ul> : <p className="mt-2 text-xs text-muted-foreground">Belum ada pembelian stok pada halaman ini.</p>}
      {(purchasePage > 1 || hasMorePurchases) && <nav aria-label="Halaman riwayat pembelian" className="mt-3 flex justify-between gap-3 text-xs font-semibold text-primary">
        {purchasePage > 1 ? <Link href={`/accounting/inventory?page=${productPage}&product=${selectedProductId}&purchases=${purchasePage - 1}`} className="underline">Sebelumnya</Link> : <span />}
        {hasMorePurchases && <Link href={`/accounting/inventory?page=${productPage}&product=${selectedProductId}&purchases=${purchasePage + 1}`} className="underline">Berikutnya</Link>}
      </nav>}
    </div>}
  </section>;
}
