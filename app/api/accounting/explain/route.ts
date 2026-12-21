import { ownerContext } from "@/lib/supabase/workspace";

const topics = {
  income: "Jelaskan laporan laba rugi, pendapatan, HPP, beban, dan laba bersih.",
  position: "Jelaskan laporan posisi keuangan atau neraca serta hubungan aset, liabilitas, dan ekuitas.",
  cash: "Jelaskan laporan arus kas dan perbedaan arus kas operasi, investasi, dan pendanaan.",
  profitCash: "Jelaskan mengapa laba bisa berbeda dari saldo kas, misalnya karena penjualan tempo dan pembelian persediaan.",
} as const;

type GeminiResponse = {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
};

function reply(message: string, status: number) {
  return Response.json({ message }, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const context = await ownerContext();
  if (context.status !== "ok" || context.role !== "owner")
    return reply("Hanya pemilik yang dapat menggunakan penjelas akuntansi.", 403);

  const key = process.env.GEMINI_API_KEY;
  if (!key) return reply("Penjelas akuntansi belum diaktifkan.", 503);

  let topic: unknown;
  try {
    const body = await request.json();
    topic = body?.topic;
  } catch {
    return reply("Pilihan penjelasan tidak valid.", 400);
  }
  if (typeof topic !== "string" || !Object.hasOwn(topics, topic))
    return reply("Pilihan penjelasan tidak tersedia.", 400);

  // Only fixed, generic topics leave the server. No business data or user text is sent.
  const question = topics[topic as keyof typeof topics];
  try {
    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: `Jelaskan konsep akuntansi berikut untuk pemilik UMKM di Indonesia: ${question} Gunakan bahasa Indonesia sederhana, maksimal 100 kata, dengan contoh umum tanpa angka atau nama usaha. Jangan mengaku telah membaca laporan pengguna. Jangan memberikan nasihat pajak atau keputusan keuangan personal.` }] }],
          generationConfig: { maxOutputTokens: 300, temperature: 0.3 },
        }),
        signal: AbortSignal.timeout(12000),
        cache: "no-store",
      },
    );
    if (response.status === 429) return reply("Kuota penjelasan sedang habis. Coba lagi nanti.", 429);
    if (!response.ok) return reply("Gemini belum dapat memberikan penjelasan.", 502);
    const data = await response.json() as GeminiResponse;
    const answer = data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join(" ").trim();
    if (!answer) return reply("Gemini belum menghasilkan penjelasan. Coba lagi nanti.", 502);
    return Response.json({ answer: answer.slice(0, 1800) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return reply("Gemini belum dapat dihubungi. Coba lagi nanti.", 502);
  }
}
