import { formatDemoDate } from "@/lib/demo-calculations";
import { formatRupiah } from "@/lib/format";
import { isGeneralQuestionSafe } from "@/lib/assistant-general-question";
import {
  DEFAULT_ASSISTANT_PREFERENCES,
  type AssistantPreferences,
} from "@/lib/assistant-preferences";
import { loadFinancialStatements } from "@/lib/supabase/financial-statements";
import { ownerContext, todayInJakarta } from "@/lib/supabase/workspace";

const topics = {
  profitCash: {
    label: "Laba dan kas", pattern: /(?:laba.*kas|kas.*laba)/,
    question: "Mengapa laba usaha dapat berbeda dari saldo kas?",
    fallback: "Laba mencatat hasil usaha, sedangkan kas menunjukkan uang yang tersedia. Penjualan tempo dapat menambah laba sebelum kas diterima; pembelian stok dapat mengurangi kas sebelum seluruh barang terjual.",
    href: "/accounting/statements",
  },
  cashier: {
    label: "Kasir dan struk", pattern: /kasir|struk|bon|penjualan tunai|jual barang/,
    question: "Bagaimana alur penjualan tunai dengan kasir, produk katalog, stok, dan struk?",
    fallback: "Buka Kasir, pilih barang atau jasa dari katalog, tentukan jumlah, lalu pilih pembayaran tunai. Setelah transaksi tersimpan, buka struknya. Stok barang dan jurnal diperbarui oleh Arus.",
    href: "/cashier",
  },
  sales: {
    label: "Analisis penjualan", pattern: /omzet|penjualan|barang terlaris|pelanggan terlaris/,
    question: "Jelaskan kegunaan analisis penjualan per produk dan pelanggan bagi UMKM.",
    fallback: "Analisis penjualan membantu melihat barang atau jasa yang paling banyak terjual dan pelanggan yang paling sering bertransaksi. Buka Analisis penjualan untuk melihat angka yang dibukukan Arus.",
    href: "/accounting/sales",
  },
  credit: {
    label: "Tagihan tempo", pattern: /tempo|invoice|piutang|utang|tagihan|cicilan/,
    question: "Apa perbedaan piutang pelanggan dan utang kepada pemasok, serta bagaimana mencatat pelunasannya?",
    fallback: "Piutang adalah tagihan yang akan diterima dari pelanggan; utang adalah kewajiban kepada pemasok. Catat transaksi tempo dan pembayarannya lewat Tagihan tempo agar sisa tagihan serta jurnal tetap selaras.",
    href: "/accounting/credit",
  },
  inventory: {
    label: "Produk dan stok", pattern: /stok|persediaan|barang|produk|hpp|kulakan/,
    question: "Jelaskan hubungan pembelian persediaan, stok, harga pokok penjualan, dan laba kotor.",
    fallback: "Barang yang dibeli menambah persediaan. Saat barang terjual, stok berkurang dan nilai pokoknya menjadi HPP. Laba kotor adalah pendapatan penjualan dikurangi HPP.",
    href: "/accounting/inventory",
  },
  assets: {
    label: "Aset tetap", pattern: /aset tetap|penyusutan|depresiasi|etalase|mesin/,
    question: "Jelaskan aset tetap dan penyusutan bulanan dengan bahasa sederhana.",
    fallback: "Aset tetap dipakai usaha dalam jangka panjang, seperti peralatan atau kendaraan. Penyusutan membagi biaya perolehan selama masa manfaatnya agar nilai buku dan beban tiap periode lebih masuk akal.",
    href: "/accounting/assets",
  },
  opening: {
    label: "Saldo pembuka", pattern: /saldo awal|saldo pembuka|mulai pembukuan/,
    question: "Mengapa saldo pembuka kas, persediaan, piutang, utang, dan modal perlu cocok sebelum pembukuan dimulai?",
    fallback: "Saldo pembuka menjadi titik awal laporan. Rinci kas, persediaan, piutang, utang, dan modal sesuai kondisi saat mulai pembukuan, lalu periksa agar aset sama dengan liabilitas ditambah ekuitas.",
    href: "/accounting/opening",
  },
  closing: {
    label: "Tutup buku", pattern: /tutup buku|closing|periode terkunci/,
    question: "Apa fungsi tutup buku bulanan dalam pembukuan usaha?",
    fallback: "Tutup buku mengunci periode yang telah diperiksa agar angka laporan tidak berubah tanpa jejak. Periksa jurnal, stok, tagihan, dan penyusutan sebelum menutup bulan.",
    href: "/accounting/controls",
  },
  journal: {
    label: "Jurnal dan buku besar", pattern: /jurnal|buku besar|neraca saldo|debit|kredit/,
    question: "Jelaskan jurnal umum, buku besar, serta neraca saldo dan hubungan ketiganya.",
    fallback: "Jurnal mencatat pasangan debit dan kredit setiap transaksi. Buku besar mengelompokkannya per akun. Neraca saldo memeriksa jumlah debit dan kredit seluruh akun.",
    href: "/accounting/reports",
  },
  cash: {
    label: "Arus kas", pattern: /arus kas|cash flow|kas dan bank|kas & bank/,
    question: "Jelaskan laporan arus kas dan mengapa berbeda dari laba rugi.",
    fallback: "Arus kas menunjukkan uang yang benar-benar masuk dan keluar. Laba rugi menunjukkan hasil usaha menurut pendapatan dan beban yang dibukukan, sehingga keduanya bisa berbeda.",
    href: "/accounting/cash-flow",
  },
  income: {
    label: "Laba rugi", pattern: /laba|rugi|pendapatan|beban|keuntungan|profit/,
    question: "Jelaskan laporan laba rugi, pendapatan, HPP, beban, dan laba bersih untuk pemilik UMKM.",
    fallback: "Laporan laba rugi menunjukkan pendapatan dikurangi HPP dan beban usaha. Selisih akhirnya adalah laba atau rugi pada suatu periode.",
    href: "/accounting/statements",
  },
  position: {
    label: "Neraca", pattern: /neraca|posisi keuangan|ekuitas|aset|modal/,
    question: "Jelaskan neraca dan hubungan aset, liabilitas, dan ekuitas.",
    fallback: "Neraca menunjukkan apa yang dimiliki usaha dan dari mana dananya berasal. Hubungannya adalah aset sama dengan liabilitas ditambah ekuitas.",
    href: "/accounting/statements",
  },
  settings: {
    label: "Pengaturan", pattern: /pengaturan|hak akses|pengelola|peran akun/,
    question: "Jelaskan perbedaan peran pemilik dan pengelola dalam aplikasi pembukuan UMKM.",
    fallback: "Pemilik mengelola laporan dan pengaturan usaha. Pengelola membantu pekerjaan operasional sesuai hak akses yang diberikan pemilik.",
    href: "/settings",
  },
} as const;

type TopicId = keyof typeof topics;
type GeminiResponse = { candidates?: { content?: { parts?: { text?: string }[] } }[] };

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function pickTopic(message: string, previousTopic: unknown): TopicId | null {
  const normalized = message.toLowerCase().normalize("NFKC");
  for (const [id, topic] of Object.entries(topics)) {
    if (topic.pattern.test(normalized)) return id as TopicId;
  }
  if (typeof previousTopic === "string" && Object.hasOwn(topics, previousTopic)
      && /contoh|jelaskan lagi|lebih sederhana|lebih singkat|maksudnya|lanjut/.test(normalized))
    return previousTopic as TopicId;
  return null;
}

function isProcedure(message: string) {
  return /mencatat|catat|input|membuat|buat|di mana|kemana|buka|cetak|simpan|bayar|menggunakan|pakai|menu|fitur arus|di aplikasi/i.test(message);
}

function financialMetric(message: string) {
  const normalized = message.toLowerCase().normalize("NFKC");
  if (/apa (?:itu|arti|yang dimaksud)|jelaskan|perbedaan|beda apa/.test(normalized)
      && !/berapa|usaha saya|bisnis saya|saat ini|periode ini/.test(normalized)) return null;
  if (!/berapa|jumlah|total|kondisi usaha|usaha saya|bisnis saya|periode ini|saat ini|saldo .*sekarang/.test(normalized)) return null;
  if (/omzet|penjualan/.test(normalized)) return "sales";
  if (/laba|rugi|untung/.test(normalized) && /kas|bank/.test(normalized)) return "profitCash";
  if (/laba|rugi|untung/.test(normalized)) return "profit";
  if (/pendapatan/.test(normalized)) return "revenue";
  if (/beban|biaya/.test(normalized)) return "expenses";
  if (/hpp|harga pokok/.test(normalized)) return "cogs";
  if (/piutang/.test(normalized)) return "receivables";
  if (/utang|liabilitas/.test(normalized)) return "payables";
  if (/kas|bank/.test(normalized)) return "cash";
  if (/persediaan|stok/.test(normalized)) return "inventory";
  if (/aset/.test(normalized)) return "assets";
  if (/modal|ekuitas/.test(normalized)) return "equity";
  return null;
}

async function financialAnswer(metric: string, message: string) {
  if (metric === "sales") return {
    answer: "Analisis penjualan Arus tersedia per barang, jasa, dan pelanggan dengan filter periode. Buka laporannya untuk melihat angka sesuai tanggal yang kamu pilih.",
    href: "/accounting/sales",
  };
  if (/bulan ini|bulan lalu|minggu ini|hari ini/i.test(message) && metric !== "cash") return {
    answer: "Untuk periode khusus itu, buka laporan Arus dan pilih rentang tanggalnya. Ringkasan cepat saya saat ini memakai angka tahun berjalan sampai hari ini agar tidak memberi periode yang keliru.",
    href: "/accounting/statements",
  };
  const report = await loadFinancialStatements(todayInJakarta());
  if (!report.ok) return { answer: report.message, href: "/accounting/statements" };
  const date = formatDemoDate(report.dates.asOf);
  const income = report.statements.income;
  const position = report.statements.position;
  const amounts: Record<string, number> = {
    profit: income.netProfit.current,
    revenue: income.totalRevenue.current,
    expenses: income.totalExpenses.current,
    cogs: income.totalCogs.current,
    cash: report.notes.cashTotal.current,
    receivables: report.notes.receivablesTotal.current,
    payables: report.notes.payablesTotal.current,
    inventory: report.notes.inventoryTotal.current,
    assets: position.totalAssets.current,
    equity: position.totalEquity.current,
  };
  if (metric === "profitCash") return {
    answer: `Sampai ${date}, laba atau rugi tahun berjalan ${formatRupiah(amounts.profit)}, sedangkan saldo kas dan bank ${formatRupiah(amounts.cash)}. Keduanya berbeda karena transaksi tempo, persediaan, dan transaksi nonkas memengaruhi laporan dengan cara berbeda. Angka ini dihitung dari jurnal Arus.`,
    href: "/accounting/statements",
  };
  const labels: Record<string, string> = {
    profit: "laba atau rugi tahun berjalan", revenue: "pendapatan tahun berjalan",
    expenses: "beban usaha tahun berjalan", cogs: "HPP tahun berjalan",
    cash: "kas dan bank", receivables: "piutang usaha",
    payables: "utang usaha", inventory: "persediaan", assets: "aset", equity: "ekuitas",
  };
  return { answer: `Per ${date}, ${labels[metric]} tercatat ${formatRupiah(amounts[metric])}. Angka ini berasal dari jurnal yang dibukukan di Arus. Buka laporan untuk melihat rinciannya.`,
    href: "/accounting/statements" };
}

async function loadPreferences(context: Extract<Awaited<ReturnType<typeof ownerContext>>, { status: "ok" }>) {
  const result = await context.supabase.from("assistant_preferences")
    .select("display_name,tone,business_kind")
    .eq("business_id", context.business.id).eq("user_id", context.ownerId).maybeSingle();
  return (result.error ? null : result.data) as AssistantPreferences | null ?? DEFAULT_ASSISTANT_PREFERENCES;
}

async function askGemini(question: string, prefs: AssistantPreferences, previousQuestion: string | null) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  const tone = { friendly: "hangat dan mudah dipahami", concise: "ringkas dan langsung", formal: "sopan dan formal" }[prefs.tone];
  const kind = { general: "UMKM umum", retail: "toko atau ritel", food: "usaha kuliner", service: "usaha jasa" }[prefs.business_kind];
  try {
    // General free-form questions pass a conservative private-data check first.
    // The server never adds account records or business figures to this prompt.
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: `Anda adalah asisten umum untuk pembukuan dan pengelolaan UMKM. Jawab pertanyaan pengguna secara langsung dalam bahasa Indonesia yang ${tone}, maksimal 140 kata. Berikan contoh yang relevan dengan jenis usaha ${kind} secara umum bila membantu. ${previousQuestion ? `Pertanyaan umum sebelumnya: ${previousQuestion}.` : ""} Pertanyaan saat ini: ${question}. Jika topik di luar UMKM, pembukuan, atau penggunaan aplikasi bisnis, arahkan secara singkat ke cakupan tersebut. Jangan mengaku membaca data pengguna, jangan mengarang angka atau fitur aplikasi, dan jangan memberi nasihat pajak atau keputusan keuangan pribadi.` }] }],
        generationConfig: { maxOutputTokens: 450, temperature: 0.4 },
      }),
      signal: AbortSignal.timeout(12000), cache: "no-store",
    });
    if (!response.ok) return null;
    const data = await response.json() as GeminiResponse;
    return data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join(" ").trim().slice(0, 1800) || null;
  } catch { return null; }
}

export async function POST(request: Request) {
  const context = await ownerContext();
  if (context.status !== "ok") return reply({ message: "Masuk untuk menggunakan asisten." }, 403);
  let body: { message?: unknown; previousTopic?: unknown; previousGeneralQuestion?: unknown };
  try { body = await request.json(); } catch { return reply({ message: "Pesan tidak valid." }, 400); }
  if (typeof body.message !== "string" || !body.message.trim() || body.message.length > 240)
    return reply({ message: "Tulis pertanyaan hingga 240 karakter." }, 400);
  const message = body.message.trim();
  const metric = financialMetric(message);
  if (metric) {
    if (context.role !== "owner") return reply({ answer: "Angka laporan keuangan hanya dapat dibuka oleh pemilik usaha. Saya bisa membantu menjelaskan cara menggunakan Kasir atau Input stok.", source: "arus" });
    const result = await financialAnswer(metric, message);
    return reply({ ...result, source: "arus" });
  }
  const topicId = pickTopic(message, body.previousTopic);
  const topic = topicId ? topics[topicId] : null;
  const href = context.role === "owner" ? topic?.href
    : topicId === "cashier" ? "/cashier"
      : topicId === "inventory" ? "/staff-stock" : undefined;
  if (topic && isProcedure(message)) return reply({
    answer: href ? topic.fallback
      : `Menu ${topic.label} hanya dapat dibuka oleh pemilik usaha. Saya tetap bisa menjelaskan konsepnya secara umum.`,
    href, topic: topicId, source: "arus",
  });
  const safeQuestion = isGeneralQuestionSafe(message);
  if (!safeQuestion && !topic) return reply({
    answer: "Agar data pribadi dan usaha tetap aman, tulis pertanyaan secara umum tanpa nama, nominal, nomor, atau rincian transaksi. Contoh: ‘Bagaimana menentukan harga jual makanan?’",
    source: "arus",
  });
  const prefs = await loadPreferences(context);
  const previousQuestion = typeof body.previousGeneralQuestion === "string"
    && isGeneralQuestionSafe(body.previousGeneralQuestion) ? body.previousGeneralQuestion : null;
  const question = safeQuestion ? message : topic!.question;
  const answer = await askGemini(question, prefs, safeQuestion ? previousQuestion : null);
  if (!answer && !topic) return reply({
    answer: "Gemini sedang belum dapat menjawab pertanyaan umum. Coba lagi nanti atau tanyakan fitur Arus yang ingin digunakan.",
    source: "arus",
  });
  return reply({
    answer: answer ?? topic!.fallback,
    href,
    topic: topicId,
    generalQuestion: answer && safeQuestion ? message : undefined,
    source: answer ? "gemini" : "arus",
  });
}
