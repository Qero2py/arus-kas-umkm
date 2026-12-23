"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { searchAccountingContacts } from "@/app/actions/accounting-credit";
import { searchCashierProducts } from "@/app/actions/cashier";
import { postRetailSale } from "@/app/actions/retail-sale";
import { PageHeading } from "@/components/page-heading";
import { TradeDocumentVoid } from "@/components/trade-document-void";
import { calculateSaleTotal } from "@/lib/cashier";
import { formatRupiah } from "@/lib/format";
import { formatQuantity, parseQuantity } from "@/lib/inventory";
import type { CashierAccount, CashierProduct, RecentRetailSale } from "@/lib/supabase/cashier";

const field = "mt-1.5 h-11 w-full rounded-lg border border-border bg-background px-3 text-sm outline-none focus:border-primary";
type CartLine = { product: CashierProduct; qty: string; unitPrice: string };

export function CashierView({ businessName, role, accounts, products: initialProducts, bookDate,
  recentSales, salesPage, hasMoreSales, today }: {
  businessName: string; role: "owner" | "manager"; accounts: CashierAccount[];
  products: CashierProduct[]; bookDate: string | null; recentSales: RecentRetailSale[];
  salesPage: number; hasMoreSales: boolean; today: string;
}) {
  const router = useRouter();
  const [freshCatalog, setFreshCatalog] = useState<{ base: CashierProduct[]; products: CashierProduct[] } | null>(null);
  const catalog = freshCatalog?.base === initialProducts ? freshCatalog.products : initialProducts;
  const [products, setProducts] = useState(initialProducts);
  const [query, setQuery] = useState("");
  const [resultsQuery, setResultsQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [draftProduct, setDraftProduct] = useState<CashierProduct | null>(null);
  const [draftQty, setDraftQty] = useState("1");
  const [draftPrice, setDraftPrice] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [payment, setPayment] = useState<"cash" | "credit">("cash");
  const [date, setDate] = useState(today);
  const [cashCode, setCashCode] = useState(accounts.find((item) => item.role === "cash" && item.active)?.code ?? "");
  const [controlCode, setControlCode] = useState(accounts.find((item) => item.role === "receivable" && item.active)?.code ?? "");
  const [contactQuery, setContactQuery] = useState("");
  const [contacts, setContacts] = useState<{ id: string; name: string }[]>([]);
  const [contactId, setContactId] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactResultsQuery, setContactResultsQuery] = useState("");
  const [searchingContacts, setSearchingContacts] = useState(false);
  const [contactSearchError, setContactSearchError] = useState("");
  const [documentNo, setDocumentNo] = useState("");
  const [dueDate, setDueDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ label: string; href: string } | null>(null);
  const requestId = useRef<string | null>(null);
  const total = cart.reduce((sum, line) => sum + (calculateSaleTotal(line.qty, Number(line.unitPrice)) ?? 0), 0);
  const search = query.trim();
  const localProducts = search ? catalog.filter((item) => `${item.name} ${item.sku}`.toLocaleLowerCase("id-ID")
    .includes(search.toLocaleLowerCase("id-ID"))) : catalog;
  const catalogComplete = catalog.length < 30;
  const visibleProducts = !catalogComplete && search && resultsQuery === search ? products : localProducts;
  const visibleContacts = contactResultsQuery === contactQuery.trim() ? contacts : contacts.filter((item) =>
    item.name.toLocaleLowerCase("id-ID").includes(contactQuery.trim().toLocaleLowerCase("id-ID")));

  useEffect(() => {
    if (draftProduct) return;
    let active = true;
    const search = query.trim();
    if (!search || catalog.length < 30) return;
    const timer = setTimeout(async () => {
      setSearching(true); setSearchError("");
      try {
        const response = await searchCashierProducts(search);
        if (!active) return;
        if (response.ok) setProducts(response.products as CashierProduct[]);
        else { setProducts([]); setSearchError(response.message); }
      } catch {
        if (active) { setProducts([]); setSearchError("Produk belum dapat dicari. Coba lagi."); }
      } finally {
        if (active) { setResultsQuery(search); setSearching(false); }
      }
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [query, draftProduct, catalog]);

  useEffect(() => {
    if (role !== "owner" || contactId || contactQuery.trim().length < 2) return;
    let active = true;
    const search = contactQuery.trim();
    const timer = setTimeout(async () => {
      setSearchingContacts(true); setContactSearchError("");
      try {
        const response = await searchAccountingContacts(search, "sale");
        if (!active) return;
        if (response.ok) setContacts(response.contacts);
        else { setContacts([]); setContactSearchError(response.message); }
      } catch {
        if (active) { setContacts([]); setContactSearchError("Pelanggan belum dapat dicari. Coba lagi."); }
      } finally {
        if (active) { setContactResultsQuery(search); setSearchingContacts(false); }
      }
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [contactQuery, contactId, role]);

  function addLine() {
    const quantity = parseQuantity(draftQty);
    const price = Number(draftPrice);
    if (!draftProduct || quantity === null || quantity <= 0 || calculateSaleTotal(draftQty, price) === null) {
      setError("Periksa jumlah dan harga barang yang akan ditambahkan."); return;
    }
    if (draftProduct.kind === "stock" && (!bookDate || date < bookDate || quantity > draftProduct.qty_milli)) {
      setError("Stok barang belum aktif atau jumlah melebihi stok tersedia."); return;
    }
    if (cart.some((line) => line.product.id === draftProduct.id) || cart.length >= 30) {
      setError("Barang sudah ada di keranjang atau batas 30 baris tercapai."); return;
    }
    setCart((current) => [...current, { product: draftProduct, qty: draftQty, unitPrice: draftPrice }]);
    setDraftProduct(null); setDraftQty("1"); setDraftPrice("");
    setQuery(""); setResultsQuery(""); setProducts([]); setError(""); requestId.current = null;
  }

  function updateLine(id: string, change: Partial<Pick<CartLine, "qty" | "unitPrice">>) {
    setCart((current) => current.map((line) => line.product.id === id ? { ...line, ...change } : line));
    requestId.current = null;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return;
    if (!cart.length || !Number.isSafeInteger(total) || total <= 0 || date > today ||
      cart.some((line) => {
        const quantity = parseQuantity(line.qty);
        return quantity === null || quantity <= 0
          || calculateSaleTotal(line.qty, Number(line.unitPrice)) === null
          || (line.product.kind === "stock" && (!bookDate || date < bookDate || quantity > line.product.qty_milli));
      })) {
      setError("Periksa setiap baris, tanggal, harga, dan stok tersedia."); return;
    }
    if (payment === "credit" && (role !== "owner" || !contactId || !controlCode
      || !documentNo.trim() || dueDate < date)) {
      setError("Bon tempo memerlukan pelanggan, nomor bon, akun piutang, dan jatuh tempo."); return;
    }
    if (payment === "cash" && !cashCode) { setError("Pilih akun kas atau bank."); return; }
    if (payment === "cash" && role === "owner" && contactQuery.trim() && !contactId) {
      setError("Pilih pelanggan dari hasil pencarian, atau kosongkan kolom pelanggan."); return;
    }
    const id = requestId.current ?? crypto.randomUUID();
    requestId.current = id;
    setBusy(true); setError(""); setResult(null);
    try {
      const response = await postRetailSale({ id, date, payment, cashAccountCode: cashCode,
        controlAccountCode: controlCode, contactId, documentNo, dueDate,
        items: cart.map((line) => ({ productId: line.product.id,
          qty: line.qty, unitPrice: Number(line.unitPrice) })) });
      if (!response.ok) { setError(response.message); return; }
      setResult(payment === "cash"
        ? { label: "Lihat dan cetak struk", href: `/accounting/entries/${response.journalId}/receipt` }
        : { label: "Lihat dan cetak bon", href: `/accounting/credit/${response.documentId}/invoice` });
      requestId.current = null; setCart([]); setDocumentNo("");
      setContactId(""); setContactName(""); setContactQuery("");
      const fresh = await searchCashierProducts("").catch(() => null);
      if (fresh?.ok) { setFreshCatalog({ base: initialProducts, products: fresh.products as CashierProduct[] }); setProducts(fresh.products as CashierProduct[]); }
      router.refresh();
    } catch { setError("Hasil penjualan belum diketahui. Periksa transaksi atau tagihan sebelum mengulang."); }
    finally { setBusy(false); }
  }

  return <>
    <PageHeading eyebrow={`Kegiatan usaha · ${businessName}`} title="Kasir pelanggan"
      description="Tambahkan barang atau jasa ke keranjang. Satu penjualan menghasilkan satu struk atau bon; stok dan jurnal diperbarui bersama. Periksa keranjang sebelum membukukan karena koreksi transaksi keranjang belum tersedia." />
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(280px,.8fr)]">
      <form onSubmit={submit} className="space-y-5 rounded-xl border border-border bg-card p-5 sm:p-6">
        <div><label htmlFor="cashier-product-search" className="block text-sm font-medium">Cari barang atau jasa</label>
          <input id="cashier-product-search" type="search" value={query} onChange={(event) => {
            setQuery(event.target.value); setSearching(false); setSearchError(""); setDraftProduct(null);
          }} onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
            maxLength={80} placeholder="Ketik nama atau SKU" autoComplete="off" className={field} />
          {draftProduct ? <div className="mt-2 space-y-3 rounded-lg border border-primary/30 bg-secondary p-3 text-sm">
            <div className="flex items-start justify-between gap-3"><div><strong>{draftProduct.name}</strong><p className="text-xs text-muted-foreground">{draftProduct.sku} · {draftProduct.kind === "stock" ? `Stok ${formatQuantity(draftProduct.qty_milli)} ${draftProduct.unit}` : "Jasa"}</p></div>
              <button type="button" onClick={() => { setDraftProduct(null); setQuery(""); }} className="min-h-10 text-primary underline">Ubah</button></div>
            <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-medium">Jumlah ({draftProduct.unit})<input value={draftQty} onChange={(event) => setDraftQty(event.target.value)} inputMode="decimal" className={field} /></label>
              <label className="text-xs font-medium">Harga per unit (Rp)<input type="number" min="1" step="1" value={draftPrice} onChange={(event) => setDraftPrice(event.target.value)} className={field} /></label></div>
            {draftQty && <p className="text-xs text-muted-foreground">{parseQuantity(draftQty) === null
              ? "Jumlah tidak jelas. Tulis 1500 untuk seribu lima ratus atau 1,5 untuk satu setengah."
              : `Terbaca: ${formatQuantity(parseQuantity(draftQty)!)} ${draftProduct.unit}`}</p>}
            <button type="button" onClick={addLine} className="min-h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground">Tambah ke keranjang</button>
          </div> : <div className="mt-2" aria-live="polite">{!search && catalog.length
            ? <p className="text-sm text-muted-foreground">Ketik nama atau SKU untuk mencari barang atau jasa.</p>
            : !catalogComplete && (searching || resultsQuery !== search) && !visibleProducts.length
            ? <p className="text-sm text-muted-foreground">Mencari produk…</p>
            : searchError ? <p role="alert" className="text-sm text-[#812e22]">{searchError}</p>
              : visibleProducts.length ? <ul className="max-h-64 overflow-y-auto rounded-lg border border-border">
                {visibleProducts.map((item) => <li key={item.id} className="border-b border-border last:border-b-0"><button type="button" disabled={cart.some((line) => line.product.id === item.id)} onClick={() => {
                  setDraftProduct(item); setQuery(item.name); setDraftQty("1"); setDraftPrice(String(item.sale_price));
                }} className="flex min-h-12 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-secondary disabled:opacity-40">
                  <span><strong>{item.name}</strong><span className="block text-xs text-muted-foreground">{item.sku} · {item.kind === "stock" ? `Stok ${formatQuantity(item.qty_milli)} ${item.unit}` : "Jasa"}</span></span>
                  <span className="shrink-0 font-semibold tabular-nums">{formatRupiah(item.sale_price)}</span></button></li>)}</ul>
                : <p className="text-sm text-muted-foreground">{query.trim() ? "Tidak ada produk yang cocok." : <>Belum ada produk. Tambahkan di <Link href="/accounting/inventory" className="font-semibold text-primary underline">Produk & stok</Link>.</>}</p>}</div>}
        </div>
        <section aria-label="Keranjang penjualan" className="space-y-3"><h2 className="text-base font-semibold">Keranjang · {cart.length} item</h2>
          {cart.length ? cart.map((line) => <div key={line.product.id} className="rounded-lg border border-border p-3">
            <div className="flex items-start justify-between gap-3"><div><strong className="text-sm">{line.product.name}</strong><p className="text-xs text-muted-foreground">{line.product.sku} · {line.product.kind === "stock" ? `Stok ${formatQuantity(line.product.qty_milli)} ${line.product.unit}` : "Jasa"}</p></div>
              <button type="button" onClick={() => { setCart((current) => current.filter((item) => item.product.id !== line.product.id)); requestId.current = null; }} className="min-h-10 text-xs font-semibold text-[#812e22] underline">Hapus</button></div>
            <div className="mt-2 grid gap-3 sm:grid-cols-[1fr_1fr_auto]"><label className="text-xs font-medium">Jumlah ({line.product.unit})<input value={line.qty} onChange={(event) => updateLine(line.product.id, { qty: event.target.value })} inputMode="decimal" required className={field} /></label>
              <label className="text-xs font-medium">Harga/unit (Rp)<input type="number" min="1" step="1" value={line.unitPrice} onChange={(event) => updateLine(line.product.id, { unitPrice: event.target.value })} required className={field} /></label>
              <p className="self-end pb-3 text-sm font-semibold tabular-nums">{formatRupiah(calculateSaleTotal(line.qty, Number(line.unitPrice)) ?? 0)}</p></div>
          </div>) : <p className="text-sm text-muted-foreground">Pilih barang atau jasa di atas untuk memulai penjualan.</p>}
        </section>
        <div className="grid gap-4 sm:grid-cols-2"><label className="block text-sm font-medium">Tanggal<input type="date" value={date} max={today} onChange={(event) => { setDate(event.target.value); requestId.current = null; }} required className={field} /></label>
          <label className="block text-sm font-medium">Cara bayar<select value={payment} onChange={(event) => { setPayment(event.target.value as "cash" | "credit"); requestId.current = null; }} className={field}>
            <option value="cash">Lunas sekarang · struk</option>{role === "owner" && <option value="credit">Tempo · bon / invoice</option>}</select></label></div>
        <div className="rounded-xl bg-[#edf3e9] p-4"><p className="text-xs font-medium text-muted-foreground">Total transaksi</p><p className="mt-1 text-2xl font-bold tabular-nums text-primary">{formatRupiah(total)}</p></div>
        {payment === "cash" ? <label className="block text-sm font-medium">Masuk ke kas/bank<select value={cashCode} onChange={(event) => { setCashCode(event.target.value); requestId.current = null; }} required className={field}>
          {!cashCode && <option value="" disabled hidden>Pilih kas/bank</option>}{accounts.filter((item) => item.active && item.role === "cash").map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}</select></label>
          : <div className="space-y-4 rounded-xl border border-border p-4"><div><label htmlFor="cashier-contact-search" className="block text-sm font-medium">Cari pelanggan</label>
            <input id="cashier-contact-search" type="search" value={contactQuery} onChange={(event) => { setContactQuery(event.target.value); setSearchingContacts(false); setContactSearchError(""); setContactId(""); setContactName(""); requestId.current = null; }}
              onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} maxLength={80} placeholder="Ketik sedikitnya dua huruf" autoComplete="off" className={field} />
            {contactId ? <div className="mt-2 flex items-center justify-between rounded-lg border border-primary/30 bg-secondary p-3 text-sm"><strong>{contactName}</strong><button type="button" onClick={() => { setContactId(""); setContactName(""); setContactQuery(""); }} className="min-h-10 font-semibold text-primary underline">Ubah</button></div>
              : <div className="mt-2" aria-live="polite">{contactQuery.trim().length < 2 ? <p className="text-xs text-muted-foreground">Ketik sedikitnya dua huruf nama pelanggan.</p> : (searchingContacts || contactResultsQuery !== contactQuery.trim()) && !visibleContacts.length ? <p className="text-sm text-muted-foreground">Mencari pelanggan…</p> : contactSearchError ? <p role="alert" className="text-sm text-[#812e22]">{contactSearchError}</p> : visibleContacts.length ? <ul className="max-h-48 overflow-y-auto rounded-lg border border-border">{visibleContacts.map((item) => <li key={item.id}><button type="button" onClick={() => { setContactId(item.id); setContactName(item.name); setContactQuery(item.name); requestId.current = null; }} className="min-h-11 w-full border-b border-border px-3 text-left text-sm hover:bg-secondary">{item.name}</button></li>)}</ul> : <p className="text-sm text-muted-foreground">Pelanggan tidak ditemukan.</p>}</div>}</div>
            <div className="grid gap-4 sm:grid-cols-2"><label className="block text-sm font-medium">Nomor bon<input value={documentNo} onChange={(event) => { setDocumentNo(event.target.value.toUpperCase()); requestId.current = null; }} required maxLength={40} pattern="[A-Z0-9][A-Z0-9._/-]{0,39}" placeholder="BON-001" className={field} /></label>
              <label className="block text-sm font-medium">Jatuh tempo<input type="date" min={date} value={dueDate} onChange={(event) => { setDueDate(event.target.value); requestId.current = null; }} required className={field} /></label></div>
            <label className="block text-sm font-medium">Akun piutang<select value={controlCode} onChange={(event) => { setControlCode(event.target.value); requestId.current = null; }} required className={field}>
              {!controlCode && <option value="" disabled hidden>Pilih piutang</option>}{accounts.filter((item) => item.active && item.role === "receivable").map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}</select></label>
            <p className="text-xs text-muted-foreground">Belum ada pelanggan? <Link href="/accounting/contacts" className="font-semibold text-primary underline">Tambah di kontak</Link>.</p></div>}
        {payment === "cash" && role === "owner" && <div className="rounded-xl border border-border p-4"><label htmlFor="cashier-cash-customer-search" className="block text-sm font-medium">Pelanggan (opsional)</label>
          <p className="mt-1 text-xs text-muted-foreground">Pilih kontak agar penjualan tunai masuk analisis pelanggan.</p>
          <input id="cashier-cash-customer-search" type="search" value={contactQuery} onChange={(event) => { setContactQuery(event.target.value); setSearchingContacts(false); setContactSearchError(""); setContactId(""); setContactName(""); requestId.current = null; }}
            onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} maxLength={80} placeholder="Ketik nama pelanggan" autoComplete="off" className={field} />
          {contactId ? <div className="mt-2 flex items-center justify-between rounded-lg border border-primary/30 bg-secondary p-3 text-sm"><strong>{contactName}</strong><button type="button" onClick={() => { setContactId(""); setContactName(""); setContactQuery(""); requestId.current = null; }} className="min-h-10 font-semibold text-primary underline">Hapus</button></div>
            : contactQuery.trim().length >= 2 && <div className="mt-2" aria-live="polite">{(searchingContacts || contactResultsQuery !== contactQuery.trim()) && !visibleContacts.length ? <p className="text-sm text-muted-foreground">Mencari pelanggan…</p> : contactSearchError ? <p role="alert" className="text-sm text-[#812e22]">{contactSearchError}</p> : visibleContacts.length ? <ul className="max-h-48 overflow-y-auto rounded-lg border border-border">{visibleContacts.map((item) => <li key={item.id}><button type="button" onClick={() => { setContactId(item.id); setContactName(item.name); setContactQuery(item.name); requestId.current = null; }} className="min-h-11 w-full border-b border-border px-3 text-left text-sm hover:bg-secondary">{item.name}</button></li>)}</ul> : <p className="text-sm text-muted-foreground">Pelanggan tidak ditemukan.</p>}</div>}
        </div>}
        <button type="submit" disabled={busy || cart.length === 0} className="min-h-11 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-60">{busy ? "Membukukan…" : "Selesaikan penjualan"}</button>
        {result && <p role="status" className="rounded-lg border border-[#a8c7ae] bg-[#edf5ee] p-3 text-sm text-[#28513a]">Penjualan sudah dibukukan. <Link href={result.href} className="font-semibold underline">{result.label}</Link>.</p>}
        {error && <p role="alert" className="rounded-lg border border-[#dba99f] bg-[#fff3f0] p-3 text-sm text-[#812e22]">{error}</p>}
      </form>
      <aside className="h-fit space-y-4"><section className="rounded-xl border border-border bg-card p-5"><h2 className="text-sm font-semibold">Satu alur untuk pelanggan</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">Setiap barang stok memakai jumlah dan nilai dari kartu stok. Jasa tidak mengubah stok. {role === "owner" ? "Pilih tempo bila pelanggan dan tanggal jatuh tempo sudah diketahui." : "Pengelola hanya dapat menyelesaikan penjualan yang langsung dibayar."}</p></section>
        <section className="rounded-xl border border-border bg-card p-5"><h2 className="text-sm font-semibold">Setelah penjualan</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">Lihat penerimaan di <Link href="/transactions" className="font-semibold text-primary underline">Kas & bank</Link>{role === "owner" && <>, tagihan di <Link href="/accounting/credit" className="font-semibold text-primary underline">Tagihan tempo</Link>, dan mutasi barang di <Link href="/accounting/inventory" className="font-semibold text-primary underline">Produk & stok</Link></>}.</p></section>
        {role === "owner" && <section className="rounded-xl border border-border bg-card p-5"><h2 className="text-sm font-semibold">Riwayat penjualan kasir</h2>
          {recentSales.length ? <ul className="mt-3 divide-y divide-border">{recentSales.map((sale) => <li key={sale.id} className="space-y-2 py-3 text-xs">
            <div className="flex justify-between gap-2"><span>{sale.sale_date} · {sale.payment === "cash" ? "Lunas" : "Tempo"}</span><strong className="tabular-nums">{formatRupiah(Number(sale.amount))}</strong></div>
            <Link href={sale.payment === "cash" ? `/accounting/entries/${sale.journal_id}/receipt` : `/accounting/credit/${sale.credit_document_id}/invoice`}
              className="inline-block font-semibold text-primary underline">Lihat {sale.payment === "cash" ? "struk" : "bon"}</Link>
            <TradeDocumentVoid documentId={sale.id} kind="sale" payment={sale.payment} sourceDate={sale.sale_date}
              today={today} voided={Boolean(sale.voided_at)} />
          </li>)}</ul> : <p className="mt-2 text-xs text-muted-foreground">Belum ada penjualan kasir pada halaman ini.</p>}
          {(salesPage > 1 || hasMoreSales) && <nav aria-label="Halaman riwayat penjualan" className="mt-3 flex justify-between gap-3 text-xs font-semibold text-primary">
            {salesPage > 1 ? <Link href={`/cashier?salesPage=${salesPage - 1}`} className="underline">Sebelumnya</Link> : <span />}
            {hasMoreSales && <Link href={`/cashier?salesPage=${salesPage + 1}`} className="underline">Berikutnya</Link>}
          </nav>}
        </section>}</aside>
    </div>
  </>;
}
