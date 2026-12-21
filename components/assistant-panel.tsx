"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUp, ChevronRight, Settings2, Sparkles, X } from "lucide-react";
import {
  DEFAULT_ASSISTANT_PREFERENCES,
  type AssistantPreferences,
} from "@/lib/assistant-preferences";

type ChatMessage = {
  id: number;
  role: "assistant" | "user";
  text: string;
  href?: string;
  source?: "arus" | "gemini";
};
type ChatResult = { answer?: string; message?: string; href?: string; topic?: string;
  generalQuestion?: string; accountQuestion?: string; source?: "arus" | "gemini" };

export function AssistantPanel({ role }: { role: "owner" | "manager" }) {
  const [open, setOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [prefs, setPrefs] = useState<AssistantPreferences>(DEFAULT_ASSISTANT_PREFERENCES);
  const [draftPrefs, setDraftPrefs] = useState<AssistantPreferences>(DEFAULT_ASSISTANT_PREFERENCES);
  const [settingsError, setSettingsError] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([{
    id: 0, role: "assistant", text: "Halo! Saya bisa membantu mencari fitur, menjelaskan pembukuan, dan membacakan ringkasan laporan sesuai akses akunmu.",
  }]);
  const [lastTopic, setLastTopic] = useState<string | null>(null);
  const [lastGeneralQuestion, setLastGeneralQuestion] = useState<string | null>(null);
  const [lastAccountQuestion, setLastAccountQuestion] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const idRef = useRef(1);

  useEffect(() => {
    let active = true;
    void fetch("/api/assistant/preferences", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return;
        const result = await response.json() as { preferences?: AssistantPreferences };
        if (active && result.preferences) {
          setPrefs(result.preferences);
          setDraftPrefs(result.preferences);
        }
      }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => { if (open && !settingsOpen) inputRef.current?.focus(); }, [open, settingsOpen]);
  useEffect(() => { if (open && !settingsOpen) endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [messages, open, settingsOpen]);
  useEffect(() => {
    if (!open) return;
    const onEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [open]);

  async function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy || trimmed.length > 240) return;
    setMessage("");
    setBusy(true);
    setMessages((old) => [...old, { id: idRef.current++, role: "user", text: trimmed }]);
    try {
      const response = await fetch("/api/assistant/chat", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: trimmed, previousTopic: lastTopic,
          previousGeneralQuestion: lastGeneralQuestion, previousAccountQuestion: lastAccountQuestion }),
      });
      const result = await response.json() as ChatResult;
      if (!response.ok || !result.answer) throw new Error(result.message ?? "Asisten belum dapat menjawab.");
      setMessages((old) => [...old, {
        id: idRef.current++, role: "assistant", text: result.answer!,
        href: result.href, source: result.source,
      }]);
      if (result.topic) setLastTopic(result.topic);
      else if (result.generalQuestion) setLastTopic(null);
      setLastGeneralQuestion(result.generalQuestion ?? null);
      setLastAccountQuestion(result.accountQuestion ?? null);
    } catch (error) {
      setMessages((old) => [...old, {
        id: idRef.current++, role: "assistant",
        text: error instanceof Error ? error.message : "Asisten belum dapat menjawab. Coba lagi nanti.",
      }]);
    } finally { setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(message);
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setSettingsError("");
    try {
      const response = await fetch("/api/assistant/preferences", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draftPrefs),
      });
      const result = await response.json() as { preferences?: AssistantPreferences; message?: string };
      if (!response.ok || !result.preferences) throw new Error(result.message ?? "Pengaturan belum tersimpan.");
      setPrefs(result.preferences);
      setDraftPrefs(result.preferences);
      setSettingsOpen(false);
    } catch (error) {
      setSettingsError(error instanceof Error ? error.message : "Pengaturan belum tersimpan.");
    } finally { setSaving(false); }
  }

  const suggestions = role === "owner"
    ? ["Usaha ini untung atau tidak bulan ini?", "Produk apa yang terlaris?", "Ada piutang yang terlambat?"]
    : ["Bagaimana memakai kasir?", "Bagaimana input stok?", "Apa arti HPP?"];

  return <>
    {!open && <button type="button" onClick={() => setOpen(true)}
      className="fixed bottom-5 right-5 z-40 flex min-h-12 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-xl shadow-primary/25 transition-transform hover:-translate-y-1 print:hidden"
      aria-label="Buka asisten Tanya Arus"><Sparkles size={18} aria-hidden="true" />Tanya {prefs.display_name}</button>}
    {open && <section role="dialog" aria-label={`Tanya ${prefs.display_name}`} aria-modal="false"
      className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-card shadow-2xl sm:inset-auto sm:bottom-5 sm:right-5 sm:h-[min(680px,calc(100dvh-2.5rem))] sm:w-[min(430px,calc(100vw-2.5rem))] sm:rounded-2xl sm:border sm:border-border print:hidden">
      <header className="flex items-center gap-3 bg-gradient-to-r from-[#173c2f] to-[#2d664b] px-4 py-4 text-white">
        <span className="grid size-10 place-items-center rounded-xl bg-white/15"><Sparkles size={20} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1"><h2 className="truncate text-base font-semibold">{prefs.display_name} <span className="text-xs font-normal text-white/75">· Asisten Arus</span></h2><p className="text-xs text-white/75">Panduan dan ringkasan sesuai akunmu</p></div>
        <button type="button" onClick={() => { setSettingsOpen((value) => !value); setSettingsError(""); }}
          className="grid size-10 place-items-center rounded-lg hover:bg-white/10" aria-label="Atur asisten" aria-pressed={settingsOpen}><Settings2 size={18} /></button>
        <button type="button" onClick={() => setOpen(false)} className="grid size-10 place-items-center rounded-lg hover:bg-white/10" aria-label="Tutup asisten"><X size={20} /></button>
      </header>
      {settingsOpen ? <form onSubmit={(event) => void saveSettings(event)} className="flex-1 space-y-5 overflow-y-auto p-5">
        <div><h3 className="font-semibold">Atur untuk akun ini</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">Preferensi tersimpan untuk login ini saja. Hak akses dan data usaha tidak berubah.</p></div>
        <label className="block text-sm font-medium">Nama asisten
          <input type="text" required minLength={2} maxLength={24} value={draftPrefs.display_name}
            onChange={(event) => setDraftPrefs((old) => ({ ...old, display_name: event.target.value }))}
            className="mt-1.5 h-11 w-full rounded-xl border border-border bg-background px-3" /></label>
        <label className="block text-sm font-medium">Gaya penjelasan AI
          <select value={draftPrefs.tone} onChange={(event) => setDraftPrefs((old) => ({ ...old, tone: event.target.value as AssistantPreferences["tone"] }))}
            className="mt-1.5 h-11 w-full rounded-xl border border-border bg-background px-3">
            <option value="friendly">Ramah dan mudah dipahami</option><option value="concise">Singkat dan langsung</option><option value="formal">Formal</option>
          </select></label>
        <label className="block text-sm font-medium">Contoh jenis usaha
          <select value={draftPrefs.business_kind} onChange={(event) => setDraftPrefs((old) => ({ ...old, business_kind: event.target.value as AssistantPreferences["business_kind"] }))}
            className="mt-1.5 h-11 w-full rounded-xl border border-border bg-background px-3">
            <option value="general">UMKM umum</option><option value="retail">Toko atau ritel</option><option value="food">Kuliner</option><option value="service">Jasa</option>
          </select></label>
        <p className="text-xs leading-5 text-muted-foreground">Nama tampil pada asisten. Gaya dan jenis usaha dipakai untuk contoh umum dari Gemini; angka laporan tetap dijawab langsung dari Arus.</p>
        {settingsError && <p role="alert" className="text-sm text-destructive">{settingsError}</p>}
        <button type="submit" disabled={saving} className="min-h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-60">{saving ? "Menyimpan…" : "Simpan pengaturan"}</button>
      </form> : <>
        <div className="flex-1 space-y-4 overflow-y-auto bg-[#f8faf7] px-4 py-5" aria-live="polite">
          {messages.map((entry) => <div key={entry.id} className={`flex ${entry.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-6 ${entry.role === "user" ? "rounded-br-sm bg-primary text-primary-foreground" : "rounded-bl-sm border border-border bg-card text-foreground shadow-sm"}`}>
              <p className="whitespace-pre-wrap">{entry.text}</p>
              {entry.href && <Link href={entry.href} onClick={() => setOpen(false)} className="mt-2 inline-flex items-center gap-1 font-semibold text-primary underline">Buka halaman terkait <ChevronRight size={15} /></Link>}
              {entry.source === "gemini" && <p className="mt-2 text-[11px] text-muted-foreground">Penjelasan umum dari Gemini</p>}
              {entry.source === "arus" && <p className="mt-2 text-[11px] text-muted-foreground">Panduan atau perhitungan Arus</p>}
            </div>
          </div>)}
          {busy && <p role="status" className="text-xs text-muted-foreground">{prefs.display_name} sedang menyiapkan jawaban…</p>}
          <div ref={endRef} />
        </div>
        <div className="border-t border-border bg-card px-4 pb-4 pt-3">
          {messages.length === 1 && <div className="mb-3 flex gap-2 overflow-x-auto pb-1">{suggestions.map((text) => <button key={text} type="button" onClick={() => void send(text)} disabled={busy}
            className="shrink-0 rounded-full border border-border px-3 py-2 text-xs text-primary hover:border-primary disabled:opacity-60">{text}</button>)}</div>}
          <form onSubmit={submit} className="flex items-center gap-2">
            <input ref={inputRef} value={message} onChange={(event) => setMessage(event.target.value)} maxLength={240}
              placeholder="Tanya tentang fitur atau laporan…" aria-label="Pertanyaan untuk asisten"
              className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-background px-3 text-sm outline-none focus:border-primary" />
            <button type="submit" disabled={busy || !message.trim()} className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground disabled:opacity-50" aria-label="Kirim pertanyaan"><ArrowUp size={18} /></button>
          </form>
          <p className="mt-2 text-[11px] leading-4 text-muted-foreground">Pertanyaan tentang laporan dijawab dari data akun di Arus. Pertanyaan umum dapat dikirim ke Gemini Free Tier; jangan sertakan data pribadi atau rahasia untuk pertanyaan umum. <a href="https://aistudio.google.com/docs/terms#data-use-unpaid" target="_blank" rel="noreferrer" className="underline">Ketentuan data</a>.</p>
        </div>
      </>}
    </section>}
  </>;
}
