import { formatDemoDate, getProjection } from "@/lib/demo-calculations";
import { formatRupiah } from "@/lib/format";
import { formatQuantity } from "@/lib/inventory";
import { externalCashMovements } from "@/lib/cash-flow";
import { prepareGeneralQuestion } from "@/lib/assistant-general-question";
import { accountPeriod, accountQuestion, type AccountQuestion } from "@/lib/assistant-intent";
import {
  DEFAULT_ASSISTANT_PREFERENCES,
  type AssistantPreferences,
} from "@/lib/assistant-preferences";
import { loadFinancialStatements } from "@/lib/supabase/financial-statements";
import { loadInventoryValuation } from "@/lib/supabase/inventory-valuation";
import { loadSalesAnalytics } from "@/lib/supabase/sales-analytics";
import { loadWorkspace, ownerContext, todayInJakarta } from "@/lib/supabase/workspace";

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
const accountQuestionIds = ["overview", "profit", "profitCash", "revenue", "grossProfit", "cogs",
  "expenses", "topExpense", "cash", "cashIn", "cashOut", "netCashFlow", "lastTransaction",
  "receivables", "payables", "inventory", "assets", "equity",
  "topProduct", "topCustomer", "dueReceivables", "duePayables", "lowStock", "projection"] as const;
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
  return /mencatat|catat|input|di mana|kemana|buka|cetak|simpan|menu|fitur arus|di aplikasi|struk|invoice|jurnal|buku besar/i.test(message);
}

async function financialAnswer(metric: AccountQuestion, message: string) {
  const period = accountPeriod(message, todayInJakarta());
  if (!period) return { answer: "Periode yang diminta belum terjadi atau tidak valid. Sebutkan bulan dan tahun yang sudah lewat, misalnya ‘laba November 2026’.", href: "/accounting/statements" };
  if (["cashIn", "cashOut", "netCashFlow", "lastTransaction"].includes(metric)) {
    const workspace = await loadWorkspace();
    if (workspace.status !== "ok") return { answer: "Catatan kas belum dapat dimuat.", href: "/transactions" };
    const entries = workspace.workspace.ledger.entries.filter((item) => item.date >= period.start && item.date <= period.end);
    if (metric === "lastTransaction") {
      const newestDate = entries.reduce((latest, item) => item.date > latest ? item.date : latest, "");
      const latest = entries.filter((item) => item.date === newestDate);
      return { answer: latest.length
        ? `Pada tanggal transaksi paling baru dalam ${period.label} (${formatDemoDate(newestDate)}), tercatat ${latest.length} transaksi kas. Contoh: ${latest.slice(0, 3).map((item) => `${item.title} (${item.type === "in" ? "masuk" : "keluar"} ${formatRupiah(item.amount)})`).join(", ")}. Buka buku kas untuk seluruh rinciannya.`
        : `Belum ada transaksi kas yang tercatat pada ${period.label}.`, href: "/transactions" };
    }
    const external = externalCashMovements(workspace.workspace.ledger.entries)
      .filter((item) => item.date >= period.start && item.date <= period.end);
    const incoming = external.filter((item) => item.type === "in").reduce((sum, item) => sum + item.amount, 0);
    const outgoing = external.filter((item) => item.type === "out").reduce((sum, item) => sum + item.amount, 0);
    if (!Number.isSafeInteger(incoming) || !Number.isSafeInteger(outgoing) || !Number.isSafeInteger(incoming - outgoing))
      return { answer: "Total arus kas melebihi batas angka yang aman untuk ditampilkan.", href: "/accounting/cash-flow" };
    const answer = metric === "cashIn" ? `Uang masuk pada ${period.label}: ${formatRupiah(incoming)} dari ${external.filter((item) => item.type === "in").length} transaksi kas.`
      : metric === "cashOut" ? `Uang keluar pada ${period.label}: ${formatRupiah(outgoing)} dari ${external.filter((item) => item.type === "out").length} transaksi kas.`
        : `Pada ${period.label}, uang masuk ${formatRupiah(incoming)}, uang keluar ${formatRupiah(outgoing)}, sehingga arus kas bersih ${formatRupiah(incoming - outgoing)}. Ini mutasi kas, bukan laba bersih.`;
    return { answer: `${answer} Transaksi yang belum dicatat belum termasuk.`, href: "/accounting/cash-flow" };
  }
  if (metric === "projection") {
    const workspace = await loadWorkspace();
    if (workspace.status !== "ok") return { answer: "Data proyeksi kas belum dapat dimuat.", href: "/projection" };
    const horizonMatch = message.match(/\b(7|14|30)\s*hari\b/);
    const horizon = horizonMatch ? Number(horizonMatch[1]) as 7 | 14 | 30 : workspace.workspace.settings.horizon;
    const forecast = getProjection(workspace.workspace.ledger.entries, workspace.workspace.ledger.obligations,
      workspace.workspace.settings.openingBalance, horizon, workspace.workspace.asOf);
    if (!forecast.sufficient) return { answer: `Riwayat arus rutin baru ${forecast.historyDays} hari, sedangkan proyeksi membutuhkan sekurangnya 14 hari. Saldo kas tercatat saat ini ${formatRupiah(forecast.opening)}; saya belum akan menebak saldo mendatang.`, href: "/projection" };
    const cautious = /hati.hati|konservatif|pesimis/i.test(message);
    const scenario = cautious ? "cautious" : "scheduled";
    const end = forecast.points.at(-1)!;
    const low = Math.min(...forecast.points.map((point) => point[scenario]));
    const crossing = forecast.points.find((point) => point[scenario] < workspace.workspace.settings.threshold);
    return { answer: `Proyeksi ${horizon} hari dari ${formatDemoDate(workspace.workspace.asOf)} dengan skenario ${cautious ? "hati-hati" : "terjadwal"}: saldo awal ${formatRupiah(forecast.opening)}, perkiraan saldo akhir ${formatRupiah(end[scenario])}, dan titik terendah ${formatRupiah(low)}. ${crossing ? `Saldo diperkirakan melewati batas aman ${formatRupiah(workspace.workspace.settings.threshold)} pada ${crossing.label}.` : `Tidak ada titik di bawah batas aman ${formatRupiah(workspace.workspace.settings.threshold)} dalam proyeksi ini.`} Ini perkiraan dari catatan yang tersedia, bukan kepastian.`, href: "/projection" };
  }
  if (metric === "topProduct" || metric === "topCustomer") {
    const sales = await loadSalesAnalytics(period.start, period.end);
    if (!sales.ok) return { answer: sales.message, href: "/accounting/sales" };
    if (metric === "topProduct") {
      const top = sales.products[0];
      return { answer: top
        ? `Pada ${period.label}, produk atau jasa dengan omzet tertinggi adalah ${top.name}: ${formatRupiah(top.revenue)} dari ${top.quantityMilli / 1000} ${top.unit}. Ini peringkat berdasarkan omzet, bukan jumlah unit. Laba kotor item ini ${formatRupiah(top.revenue - top.cogs)}.`
        : `Belum ada penjualan produk atau jasa pada ${period.label}.`, href: "/accounting/sales" };
    }
    const top = sales.customers[0];
    return { answer: top
      ? `Pada ${period.label}, pelanggan dengan omzet tertinggi adalah ${top.name}: ${formatRupiah(top.revenue)} dari ${top.documentCount} dokumen penjualan.`
      : `Belum ada penjualan yang terhubung ke pelanggan pada ${period.label}.`, href: "/accounting/sales" };
  }
  if (metric === "dueReceivables" || metric === "duePayables") {
    const workspace = await loadWorkspace();
    if (workspace.status !== "ok") return { answer: "Daftar tagihan belum dapat dimuat.", href: "/accounting/credit" };
    const kind = metric === "dueReceivables" ? "piutang" : "utang";
    const unpaid = workspace.workspace.ledger.obligations.filter((item) => item.kind === kind && item.amount > item.settled);
    const overdue = unpaid.filter((item) => item.dueDate < todayInJakarta());
    const dueSoon = unpaid.filter((item) => item.dueDate >= todayInJakarta() && item.dueInDays <= 7);
    const outstanding = unpaid.reduce((sum, item) => sum + item.amount - item.settled, 0);
    return { answer: `Per ${formatDemoDate(todayInJakarta())}, ada ${unpaid.length} ${kind} belum lunas dengan sisa ${formatRupiah(outstanding)}. ${overdue.length} sudah lewat jatuh tempo dan ${dueSoon.length} jatuh tempo dalam 7 hari. ${overdue.length ? `Yang terlambat: ${overdue.slice(0, 3).map((item) => `${item.party} (${formatRupiah(item.amount - item.settled)})`).join(", ")}.` : ""} Buka Tagihan tempo untuk rincian lengkap.`, href: "/accounting/credit" };
  }
  if (metric === "lowStock" || (metric === "inventory" && period.end === todayInJakarta())) {
    const inventory = await loadInventoryValuation();
    if (!inventory.ok) return { answer: inventory.message, href: "/accounting/inventory/report" };
    const low = inventory.items.filter((item) => item.qtyMilli <= item.minimumMilli);
    if (metric === "lowStock") return { answer: low.length
      ? `Per ${formatDemoDate(inventory.asOf)}, ${low.length} barang perlu ditinjau untuk pembelian karena stoknya pada atau di bawah batas minimum: ${low.slice(0, 5).map((item) => {
        const shortfall = item.minimumMilli - item.qtyMilli;
        return `${item.name}: sisa ${formatQuantity(item.qtyMilli)} ${item.unit}, minimum ${formatQuantity(item.minimumMilli)} ${item.unit}${shortfall > 0 ? `, kekurangan minimal ${formatQuantity(shortfall)} ${item.unit}` : ", tepat di batas minimum"}`;
      }).join("; ")}${low.length > 5 ? "; dan barang lainnya" : ""}. Jumlah pembelian di atas batas minimum bergantung target stok dan perkiraan penjualan. Periksa stok fisik sebelum memesan.`
      : `Per ${formatDemoDate(inventory.asOf)}, tidak ada barang pada atau di bawah batas stok minimum yang tercatat.`, href: "/accounting/inventory/report" };
    const named = inventory.items.filter((item) => item.name.length >= 3
      && message.toLowerCase().includes(item.name.toLowerCase())).sort((a, b) => b.name.length - a.name.length)[0];
    if (named) return { answer: `Per ${formatDemoDate(inventory.asOf)}, stok ${named.name} tercatat ${formatQuantity(named.qtyMilli)} ${named.unit}, dengan nilai ${formatRupiah(named.value)}. Batas minimum ${formatQuantity(named.minimumMilli)} ${named.unit}.`, href: "/accounting/inventory/report" };
    return { answer: `Per ${formatDemoDate(inventory.asOf)}, ada ${inventory.items.length} barang persediaan dengan nilai total ${formatRupiah(inventory.total)}; ${inventory.lowStockCount} berada pada atau di bawah batas minimum${low.length ? `, termasuk ${low.slice(0, 3).map((item) => item.name).join(", ")}` : ""}. Sebutkan nama produk jika ingin jumlah stok barang tertentu.`, href: "/accounting/inventory/report" };
  }
  const report = await loadFinancialStatements(period.end);
  if (!report.ok) return { answer: report.message, href: "/accounting/statements" };
  const needsPeriod = ["profit", "profitCash", "overview", "revenue", "grossProfit", "expenses", "topExpense", "cogs"].includes(metric);
  const priorDay = new Date(`${period.start}T00:00:00Z`);
  priorDay.setUTCDate(priorDay.getUTCDate() - 1);
  const before = !needsPeriod || period.start.endsWith("-01-01") ? null
    : await loadFinancialStatements(priorDay.toISOString().slice(0, 10));
  if (before && !before.ok) return { answer: before.message, href: "/accounting/statements" };
  const date = formatDemoDate(period.end);
  const income = report.statements.income;
  const position = report.statements.position;
  if (metric === "topExpense") {
    const previous = new Map(before?.statements.income.expenses.map((row) => [row.code, row.current]) ?? []);
    const expense = income.expenses.map((row) => ({ name: row.name,
      amount: row.current - (previous.get(row.code) ?? 0) })).sort((a, b) => b.amount - a.amount)[0];
    return { answer: expense && expense.amount > 0
      ? `Beban usaha terbesar pada ${period.label} adalah ${expense.name}: ${formatRupiah(expense.amount)}. Lihat laporan laba rugi untuk akun beban lainnya.`
      : `Belum ada beban usaha yang tercatat pada ${period.label}.`, href: "/accounting/statements" };
  }
  const delta = (current: number, previous: number | undefined) => current - (previous ?? 0);
  const amounts: Record<string, number> = {
    profit: delta(income.netProfit.current, before?.statements.income.netProfit.current),
    revenue: delta(income.totalRevenue.current, before?.statements.income.totalRevenue.current),
    grossProfit: delta(income.grossProfit.current, before?.statements.income.grossProfit.current),
    expenses: delta(income.totalExpenses.current, before?.statements.income.totalExpenses.current),
    cogs: delta(income.totalCogs.current, before?.statements.income.totalCogs.current),
    cash: report.notes.cashTotal.current,
    receivables: report.notes.receivablesTotal.current,
    payables: report.notes.payablesTotal.current,
    inventory: report.notes.inventoryTotal.current,
    assets: position.totalAssets.current,
    equity: position.totalEquity.current,
  };
  if (metric === "profitCash") return {
    answer: `Pada ${period.label} sampai ${date}, laba bersih ${formatRupiah(amounts.profit)}, sedangkan saldo kas dan bank per ${date} ${formatRupiah(amounts.cash)}. Laba adalah hasil pendapatan dikurangi HPP dan beban; kas adalah saldo uang. Transaksi tempo, persediaan, dan transaksi nonkas dapat membuat keduanya berbeda.`,
    href: "/accounting/statements",
  };
  if (metric === "profit" || metric === "overview") {
    const verdict = amounts.revenue === 0 && amounts.cogs === 0 && amounts.expenses === 0
      ? "Belum ada pendapatan atau biaya yang dibukukan pada periode ini, jadi hasil usaha belum dapat dinilai."
      : amounts.profit > 0 ? "Usaha mencatat laba."
        : amounts.profit < 0 ? "Usaha mencatat rugi."
          : "Hasil usaha impas.";
    const wantsExplanation = /\b(?:kenapa|mengapa|sebab|penyebab|saran|apa yang harus|bagaimana memperbaiki)\b/i.test(message);
    const explanation = wantsExplanation && amounts.profit < 0
      ? `Secara hitungan, HPP dan beban berjumlah ${formatRupiah(amounts.cogs + amounts.expenses)}, lebih besar dari pendapatan. Periksa rincian penjualan, HPP, dan beban pada laporan sebelum mengambil keputusan.`
      : "";
    const advice = /\b(?:saran|rekomendasi|prioritas|harus dilakukan|harus lakukan|perbaiki)\b/i.test(message)
      ? amounts.revenue === 0 && amounts.cogs === 0 && amounts.expenses === 0
        ? "Mulai dengan melengkapi transaksi agar evaluasi usaha punya dasar."
        : amounts.profit < 0 ? "Mulai dari rincian HPP dan beban terbesar, lalu cocokkan dengan harga jual dan volume penjualan."
          : amounts.payables > amounts.cash ? "Periksa jadwal utang karena saldo kas sekarang lebih kecil daripada total utang tercatat."
            : amounts.receivables > amounts.cash ? "Tinjau penagihan piutang agar laba yang tercatat berubah menjadi kas."
              : "Pertahankan pencatatan rutin dan pantau margin serta arus kas tiap periode."
      : "";
    return { answer: `Pada ${period.label} sampai ${date}, ${verdict} Pendapatan ${formatRupiah(amounts.revenue)}, HPP ${formatRupiah(amounts.cogs)}, dan beban usaha ${formatRupiah(amounts.expenses)}; hasil bersih ${formatRupiah(amounts.profit)}. ${metric === "overview" ? `Saldo kas dan bank ${formatRupiah(amounts.cash)}, piutang ${formatRupiah(amounts.receivables)}, dan utang ${formatRupiah(amounts.payables)} per ${date}.` : ""} ${explanation} ${advice} Angka berasal dari jurnal Arus; transaksi yang belum dicatat belum termasuk.`, href: "/accounting/statements" };
  }
  const labels: Record<string, string> = {
    revenue: "pendapatan", grossProfit: "laba kotor",
    expenses: "beban usaha", cogs: "HPP",
    cash: "kas dan bank", receivables: "piutang usaha",
    payables: "utang usaha", inventory: "persediaan", assets: "aset", equity: "ekuitas",
  };
  const periodMetric = ["revenue", "grossProfit", "expenses", "cogs"].includes(metric);
  return { answer: `${periodMetric ? `Pada ${period.label} sampai ${date}` : `Per ${date}`}, ${labels[metric]} tercatat ${formatRupiah(amounts[metric])}. Angka ini berasal dari jurnal yang dibukukan di Arus. Buka laporan untuk melihat rinciannya.`,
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
        contents: [{ role: "user", parts: [{ text: `Anda adalah asisten Tanya Arus. Jawab pertanyaan umum pengguna secara langsung dalam bahasa Indonesia yang ${tone}, maksimal 140 kata. Jika pertanyaan terkait usaha, berikan contoh yang relevan dengan ${kind} bila membantu. ${previousQuestion ? `Pertanyaan umum sebelumnya: ${previousQuestion}.` : ""} Pertanyaan saat ini: ${question}. Anda tidak menerima data akun pengguna. Jangan mengaku membaca transaksi atau laporan, jangan mengarang angka atau fitur aplikasi. Untuk nasihat hukum, pajak, kesehatan, atau investasi, berikan informasi umum dan jelaskan bila perlu pemeriksaan ahli.` }] }],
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
  let body: { message?: unknown; previousTopic?: unknown; previousGeneralQuestion?: unknown; previousAccountQuestion?: unknown };
  try { body = await request.json(); } catch { return reply({ message: "Pesan tidak valid." }, 400); }
  if (typeof body.message !== "string" || !body.message.trim() || body.message.length > 240)
    return reply({ message: "Tulis pertanyaan hingga 240 karakter." }, 400);
  const message = body.message.trim();
  const followup = /^(?:kalau|bagaimana dengan|dan|untuk|bulan|tahun|minggu|hari|kemarin|sekarang|lebih detail|rinci|bandingkan)\b/i.test(message);
  const previousAccountQuestion = typeof body.previousAccountQuestion === "string"
    && accountQuestionIds.some((id) => id === body.previousAccountQuestion)
    ? body.previousAccountQuestion as AccountQuestion : null;
  const metric = accountQuestion(message)
    ?? (followup && previousAccountQuestion ? accountQuestion(`berapa ${message}`) ?? previousAccountQuestion : null);
  if (metric) {
    if (context.role !== "owner") return reply({ answer: "Angka laporan keuangan hanya dapat dibuka oleh pemilik usaha. Saya bisa membantu menjelaskan cara menggunakan Kasir atau Input stok.", source: "arus" });
    const result = await financialAnswer(metric, message);
    return reply({ ...result, accountQuestion: metric, source: "arus" });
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
  const generalQuestion = prepareGeneralQuestion(message);
  if (!generalQuestion && !topic) return reply({
    answer: "Saya belum dapat memastikan jawaban untuk pertanyaan ini dari data akun. Pertanyaan umum dapat ditulis ulang tanpa nama, nominal, nomor, atau rincian pribadi agar bisa saya bantu lewat Gemini. Untuk angka usaha, coba tanyakan laba, omzet, biaya, kas, stok, utang, piutang, produk terlaris, atau tagihan jatuh tempo beserta periodenya.",
    source: "arus",
  });
  const prefs = await loadPreferences(context);
  const previousQuestion = typeof body.previousGeneralQuestion === "string"
    ? prepareGeneralQuestion(body.previousGeneralQuestion) : null;
  const question = generalQuestion ?? topic!.question;
  const answer = await askGemini(question, prefs, generalQuestion ? previousQuestion : null);
  if (!answer && !topic) return reply({
    answer: "Gemini sedang belum dapat menjawab pertanyaan umum. Coba lagi nanti atau tanyakan fitur Arus yang ingin digunakan.",
    source: "arus",
  });
  return reply({
    answer: answer ?? topic!.fallback,
    href,
    topic: topicId,
    generalQuestion: answer && generalQuestion ? generalQuestion : undefined,
    source: answer ? "gemini" : "arus",
  });
}
