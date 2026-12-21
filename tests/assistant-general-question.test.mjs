import assert from "node:assert/strict";
import test from "node:test";
import { isGeneralQuestionSafe, prepareGeneralQuestion } from "../lib/assistant-general-question.ts";

test("allows general UMKM questions outside the original topic list", () => {
  for (const question of [
    "Bagaimana menentukan harga jual makanan?",
    "Bagaimana mengurangi pemborosan bahan baku?",
    "Apa bedanya laba dan arus kas?",
    "Bagaimana jasa menentukan tarif?",
  ]) assert.equal(isGeneralQuestionSafe(question), true, question);
});

test("first-person business ideas become general questions", () => {
  assert.equal(prepareGeneralQuestion("Aku mau berjualan kucing"), "seseorang mau berjualan kucing");
  assert.equal(prepareGeneralQuestion("Apakah kucing bisa dijadikan usaha?"), "Apakah kucing bisa dijadikan usaha?");
  assert.equal(prepareGeneralQuestion("Saya ingin memulai usaha kucing"), "seseorang ingin memulai usaha kucing");
});

test("keeps obvious personal and business details away from the free API", () => {
  for (const question of [
    "Berapa laba usaha saya?",
    "Pelanggan mengirim email a@example.org",
    "Bagaimana mencatat Rp 500000?",
    "Bagaimana Kedai Mawar menentukan harga?",
    "Lihat https://contoh.id untuk dataku",
    "Apa arti rekening 123456?",
  ]) assert.equal(isGeneralQuestionSafe(question), false, question);
});
