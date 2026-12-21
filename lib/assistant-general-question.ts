const privateDetails = [
  /\d|@|https?:\/\/|www\./i,
  /\b(?:milikku|usahaku|bisnisku|tokoku|rekening|nomor|alamat|telepon|whatsapp|email|password|rahasia|pribadi|bernama)\b/i,
  /\b(?:my|mine|our|ours|account|bank account|phone|address|customer|supplier|invoice|confidential|private|secret)\b/i,
  /\b(?:usaha|bisnis|kedai|toko|warung|restoran|laporan|rekening|akun|saldo|transaksi)\s+(?:saya|aku|kami)\b/i,
  /\b(?:nama|data|laporan|transaksi|pelanggan|pemasok|supplier|restoran|rumah makan|toko)\s+(?:usaha|saya|kami|milik|bernama)\b/i,
  /\b(?:kedai|warung|restoran|toko|pt|cv|ud)\s+(?!makan\b|kopi\b|kelontong\b|online\b|ritel\b|jasa\b)[a-z]+/i,
  /\b(?:rp|idr)\s*\d/i,
];

/** Remove standalone first-person phrasing before a general question reaches Free Tier. */
export function prepareGeneralQuestion(text: string) {
  const question = text.trim();
  if (!question || question.length > 240 || /[\x00-\x1f\x7f]/.test(question)
    || privateDetails.some((pattern) => pattern.test(question))) return null;
  return question.replace(/\b(?:aku|saya|kami)\b/gi, "seseorang");
}

/** Free Tier receives only generalized questions without obvious private details. */
export function isGeneralQuestionSafe(text: string) {
  return prepareGeneralQuestion(text) !== null;
}
