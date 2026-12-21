import assert from "node:assert/strict";
import test from "node:test";
import { accountPeriod, accountQuestion } from "../lib/assistant-intent.ts";

test("natural questions about the signed-in business use account data", () => {
  assert.equal(accountQuestion("Kedai ini untung atau tidak?"), "profit");
  assert.equal(accountQuestion("Usaha ini untung atau tidak bulan ini?"), "profit");
  assert.equal(accountQuestion("Berapa omzet bulan lalu?"), "revenue");
  assert.equal(accountQuestion("Ada piutang yang terlambat?"), "dueReceivables");
  assert.equal(accountQuestion("Produk apa yang terlaris?"), "topProduct");
  assert.equal(accountQuestion("Apakah stok sudah menipis?"), "lowStock");
  assert.equal(accountQuestion("beritahu aku stok yang perlu dibeli"), "lowStock");
  assert.equal(accountQuestion("cek stok"), "inventory");
  assert.equal(accountQuestion("Bagaimana kondisi keuangan usaha saya?"), "overview");
  assert.equal(accountQuestion("Apa saran untuk usaha saya?"), "overview");
  assert.equal(accountQuestion("Bagaimana proyeksi kas 14 hari?"), "projection");
  assert.equal(accountQuestion("Berapa uang masuk bulan ini?"), "cashIn");
  assert.equal(accountQuestion("Bagaimana arus kas bulan lalu?"), "netCashFlow");
  assert.equal(accountQuestion("Apa transaksi terakhir?"), "lastTransaction");
  assert.equal(accountQuestion("Biaya terbesar bulan ini apa?"), "topExpense");
});

test("conceptual questions remain general questions", () => {
  assert.equal(accountQuestion("Apa itu laba bersih?"), null);
  assert.equal(accountQuestion("Bagaimana cara menghitung HPP?"), null);
  assert.equal(accountQuestion("Jelaskan perbedaan laba dan kas"), null);
});

test("account periods use the requested dates", () => {
  const today = "2026-12-21";
  assert.deepEqual(accountPeriod("laba bulan ini", today), { start: "2026-12-01", end: today, label: "bulan ini" });
  assert.deepEqual(accountPeriod("omzet bulan lalu", today), { start: "2026-11-01", end: "2026-11-30", label: "bulan lalu" });
  assert.deepEqual(accountPeriod("laba minggu ini", today), { start: today, end: today, label: "minggu ini" });
  assert.deepEqual(accountPeriod("laba November 2026", today), { start: "2026-11-01", end: "2026-11-30", label: "november 2026" });
  assert.deepEqual(accountPeriod("kas pada 5 Desember 2026", today), { start: "2026-12-05", end: "2026-12-05", label: "tanggal 2026-12-05" });
  assert.deepEqual(accountPeriod("kalau 2025?", today), { start: "2025-01-01", end: "2025-12-31", label: "tahun 2025" });
  assert.equal(accountPeriod("kas Januari 2027", today), null);
  assert.equal(accountPeriod("kas pada 31 Februari 2026", today), null);
});
