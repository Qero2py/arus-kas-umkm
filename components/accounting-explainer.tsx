"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";

const choices = [
  { topic: "income", label: "Laba rugi" },
  { topic: "position", label: "Neraca" },
  { topic: "cash", label: "Arus kas" },
  { topic: "profitCash", label: "Laba vs kas" },
] as const;

export function AccountingExplainer() {
  const [active, setActive] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function explain(topic: string) {
    setActive(topic);
    setAnswer("");
    setError("");
    setLoading(true);
    try {
      const response = await fetch("/api/accounting/explain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic }),
      });
      const result = await response.json() as { answer?: string; message?: string };
      if (!response.ok || !result.answer) throw new Error(result.message ?? "Penjelasan belum tersedia.");
      setAnswer(result.answer);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Penjelasan belum tersedia.");
    } finally {
      setLoading(false);
    }
  }

  return <section className="mb-6 rounded-2xl border border-[#cbded1] bg-gradient-to-br from-[#f3f9f4] to-[#f8f5e9] p-5 sm:p-6" aria-labelledby="accounting-explainer-title">
    <div className="flex items-start gap-3">
      <span className="rounded-xl bg-primary/10 p-2.5 text-primary"><Sparkles size={20} aria-hidden="true" /></span>
      <div>
        <h2 id="accounting-explainer-title" className="text-lg font-semibold">Bantu pahami istilah akuntansi</h2>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">Pilih topik untuk mendapat penjelasan sederhana dari Gemini. Fitur ini tidak membaca atau mengirim data laporan usahamu.</p>
      </div>
    </div>
    <div className="mt-4 flex flex-wrap gap-2">
      {choices.map((choice) => <button key={choice.topic} type="button" disabled={loading}
        onClick={() => void explain(choice.topic)}
        className={`min-h-11 rounded-full border px-4 text-sm font-semibold transition-colors disabled:cursor-wait disabled:opacity-60 ${active === choice.topic ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-primary hover:border-primary"}`}>
        {choice.label}
      </button>)}
    </div>
    <div className="mt-4 min-h-12 rounded-xl border border-border/70 bg-card/80 p-4 text-sm leading-6" role="status" aria-live="polite">
      {loading ? "Gemini sedang menyiapkan penjelasan…" : error ? <span className="text-destructive">{error}</span> : answer || "Pilih salah satu topik di atas."}
    </div>
    <p className="mt-3 text-xs leading-5 text-muted-foreground">Penjelasan AI bersifat umum. Angka dan laporan resmi tetap berasal dari jurnal Arus.</p>
  </section>;
}
