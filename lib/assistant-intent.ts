export type AccountQuestion =
  | "overview" | "profit" | "profitCash" | "revenue" | "grossProfit" | "cogs"
  | "expenses" | "topExpense" | "cash" | "cashIn" | "cashOut" | "netCashFlow" | "lastTransaction"
  | "receivables" | "payables" | "inventory"
  | "assets" | "equity" | "topProduct" | "topCustomer" | "dueReceivables" | "duePayables" | "lowStock" | "projection";

const owned = /\b(?:usaha|bisnis|kedai|toko|warung|restoran|perusahaan|laporan|akun|pembukuan)\s+(?:saya|kami|ini|ku)\b|\b(?:usahaku|bisnisku|tokoku|kedai kami|punya saya|milik saya|di akun saya)\b/i;
const quantitative = /\b(?:berapa|apakah|ada|sudah|sedang|sekarang|saat ini|hari ini|kemarin|minggu ini|minggu lalu|bulan ini|bulan lalu|tahun ini|tahun lalu|periode ini|7 hari terakhir|30 hari terakhir|total|jumlah|tercatat|terlaris|terbesar|terbanyak|terakhir|terbaru|jatuh tempo|terlambat|belum lunas|menipis|proyeksi|perkiraan|januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember)\b|\b20\d{2}\b/i;
const conceptual = /^(?:apa itu|apa arti|apa yang dimaksud|jelaskan|bagaimana cara|cara menghitung|perbedaan|apa bedanya)\b/i;

/** Classify questions that can be answered from the signed-in business's own records. */
export function accountQuestion(message: string): AccountQuestion | null {
  const text = message.trim().toLowerCase().normalize("NFKC");
  const own = owned.test(text);
  if (conceptual.test(text) && !own && !/\bberapa\b/.test(text)) return null;
  if (/\b(?:stok|persediaan|barang)\b.*\b(?:perlu|harus|wajib)\s+dibeli\b|\b(?:stok|persediaan|barang)\b.*\b(?:restok|beli lagi|menipis|habis|minimum|rendah)\b|\b(?:restok|beli lagi)\b.*\b(?:stok|persediaan|barang)\b/.test(text)) return "lowStock";
  if (/^(?:tolong\s+)?(?:cek|periksa|lihat|tampilkan)\s+(?:stok|persediaan)\b|\bberitahu\s+(?:aku|saya|kami)?\s*(?:jumlah\s+)?(?:stok|persediaan)\b/.test(text)) return "inventory";
  if (!own && !quantitative.test(text) && !/\b(?:untung|rugi|laba|omzet|piutang|utang|kas|stok)\b.*\b(?:ku|kami)\b/.test(text)) return null;

  if (/\b(?:proyeksi|perkiraan)\b.*\b(?:kas|saldo|uang|usaha)\b|\b(?:kas|saldo)\b.*\b(?:proyeksi|perkiraan|ke depan|aman)\b/.test(text)) return "projection";
  if (/\b(?:transaksi|catatan|pencatatan)\b.*\b(?:terakhir|terbaru|paling baru)\b/.test(text)) return "lastTransaction";
  if (/\b(?:arus kas|selisih kas|cash flow|aliran kas)\b/.test(text)) return "netCashFlow";
  if (/\b(?:uang|kas|dana)\s+masuk|pemasukan kas|penerimaan kas/.test(text)) return "cashIn";
  if (/\b(?:uang|kas|dana)\s+keluar|pengeluaran kas|pembayaran kas/.test(text)) return "cashOut";
  if (/\b(?:biaya|beban|pengeluaran)\b.*\b(?:terbesar|tertinggi|paling besar)\b/.test(text)) return "topExpense";
  if (/\b(?:produk|barang|menu|jasa)\b.*\b(?:terlaris|terbanyak|tertinggi|paling laku)\b|\b(?:terlaris|terbanyak)\b.*\b(?:produk|barang|menu|jasa)\b/.test(text)) return "topProduct";
  if (/\bpelanggan\b.*\b(?:terbesar|terbanyak|teratas|paling sering|terloyal)\b|\b(?:terbesar|terbanyak|teratas)\b.*\bpelanggan\b/.test(text)) return "topCustomer";
  if (/\b(?:stok|persediaan|barang)\b/.test(text) && /\b(?:menipis|habis|minimum|restok|rendah)\b/.test(text)) return "lowStock";
  if (/\b(?:piutang|tagihan pelanggan)\b/.test(text) && /\b(?:jatuh tempo|terlambat|belum lunas|menunggak)\b/.test(text)) return "dueReceivables";
  if (/\b(?:utang|tagihan pemasok|supplier)\b/.test(text) && /\b(?:jatuh tempo|terlambat|belum lunas|menunggak)\b/.test(text)) return "duePayables";
  if (/\b(?:laba|rugi|untung|profit)\b/.test(text) && /\b(?:kas|bank)\b/.test(text)) return "profitCash";
  if (/\b(?:kondisi|kinerja|sehat|evaluasi|ringkasan|gambaran|analisis|saran|rekomendasi|prioritas|perbaiki|harus dilakukan|harus lakukan)\b/.test(text) && /\b(?:usaha|bisnis|keuangan|pembukuan|akun)\b/.test(text)) return "overview";
  if (/\b(?:laba kotor|untung kotor|margin kotor)\b/.test(text)) return "grossProfit";
  if (/\b(?:laba|rugi|untung|profit)\b/.test(text)) return "profit";
  if (/\b(?:omzet|penjualan|pendapatan)\b/.test(text)) return "revenue";
  if (/\b(?:hpp|harga pokok)\b/.test(text)) return "cogs";
  if (/\b(?:beban|biaya|pengeluaran operasional)\b/.test(text)) return "expenses";
  if (/\b(?:piutang|tagihan pelanggan)\b/.test(text)) return "receivables";
  if (/\b(?:utang|liabilitas|tagihan pemasok)\b/.test(text)) return "payables";
  if (/\b(?:kas|bank|saldo uang)\b/.test(text)) return "cash";
  if (/\b(?:persediaan|stok)\b/.test(text)) return "inventory";
  if (/\b(?:aset|kekayaan)\b/.test(text)) return "assets";
  if (/\b(?:modal|ekuitas)\b/.test(text)) return "equity";
  return null;
}

function iso(date: Date) { return date.toISOString().slice(0, 10); }
function utc(year: number, month: number, day: number) { return new Date(Date.UTC(year, month, day)); }

export function accountPeriod(message: string, today: string) {
  const text = message.toLowerCase().normalize("NFKC");
  const now = new Date(`${today}T00:00:00Z`);
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  let start = utc(year, 0, 1);
  let end = now;
  let label = "tahun berjalan";
  const names = ["januari", "februari", "maret", "april", "mei", "juni", "juli", "agustus", "september", "oktober", "november", "desember"];
  const dated = text.match(/\b(?:tanggal|tgl|pada)\s+(\d{1,2})\s+(januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember)\s+(20\d{2})\b/);
  const isoDate = text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (dated || isoDate) {
    const selectedYear = Number(dated ? dated[3] : isoDate![1]);
    const selectedMonth = dated ? names.indexOf(dated[2]) : Number(isoDate![2]) - 1;
    const selectedDay = Number(dated ? dated[1] : isoDate![3]);
    start = utc(selectedYear, selectedMonth, selectedDay);
    if (start.getUTCFullYear() !== selectedYear || start.getUTCMonth() !== selectedMonth
      || start.getUTCDate() !== selectedDay) return null;
    end = start; label = `tanggal ${iso(start)}`;
  } else if (/\b(?:hari ini|today)\b/.test(text)) {
    start = now; label = "hari ini";
  } else if (/\bkemarin\b/.test(text)) {
    start = utc(year, month, now.getUTCDate() - 1); end = start; label = "kemarin";
  } else if (/\b(?:minggu ini|pekan ini)\b/.test(text)) {
    const weekday = (now.getUTCDay() + 6) % 7;
    start = utc(year, month, now.getUTCDate() - weekday); label = "minggu ini";
  } else if (/\b(?:minggu lalu|pekan lalu)\b/.test(text)) {
    const weekday = (now.getUTCDay() + 6) % 7;
    start = utc(year, month, now.getUTCDate() - weekday - 7);
    end = utc(year, month, now.getUTCDate() - weekday - 1); label = "minggu lalu";
  } else if (/\b(?:7 hari terakhir|tujuh hari terakhir)\b/.test(text)) {
    start = utc(year, month, now.getUTCDate() - 6); label = "7 hari terakhir";
  } else if (/\b(?:30 hari terakhir|tiga puluh hari terakhir)\b/.test(text)) {
    start = utc(year, month, now.getUTCDate() - 29); label = "30 hari terakhir";
  } else if (/\b(?:bulan lalu|bulan kemarin)\b/.test(text)) {
    start = utc(year, month - 1, 1); end = utc(year, month, 0); label = "bulan lalu";
  } else if (/\b(?:bulan ini|bulan berjalan)\b/.test(text)) {
    start = utc(year, month, 1); label = "bulan ini";
  } else if (/\b(?:tahun lalu|tahun kemarin)\b/.test(text)) {
    start = utc(year - 1, 0, 1); end = utc(year - 1, 11, 31); label = "tahun lalu";
  } else {
    const match = text.match(/\b(januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember)(?:\s+(20\d{2}))?\b/);
    const explicitYear = text.match(/\b(?:tahun|periode)\s+(20\d{2})\b/) ?? text.match(/\b(20\d{2})\b/);
    if (match) {
      const selectedYear = match[2] ? Number(match[2]) : year;
      const selectedMonth = names.indexOf(match[1]);
      start = utc(selectedYear, selectedMonth, 1);
      end = utc(selectedYear, selectedMonth + 1, 0);
      if (end > now) end = now;
      label = `${match[1]} ${selectedYear}`;
    } else if (explicitYear) {
      const selectedYear = Number(explicitYear[1]);
      start = utc(selectedYear, 0, 1);
      end = selectedYear === year ? now : utc(selectedYear, 11, 31);
      label = `tahun ${selectedYear}`;
    }
  }
  if (start > end || end > now) return null;
  return { start: iso(start), end: iso(end), label };
}
