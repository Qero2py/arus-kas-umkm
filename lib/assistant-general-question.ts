const privateDetails = [
  /\d|@|https?:\/\/|www\./i,
  /\b(?:saya|aku|kami|milikku|usahaku|bisnisku|tokoku|rekening|nomor|alamat|telepon|whatsapp|email|password|rahasia|pribadi)\b/i,
  /\b(?:my|mine|our|ours|account|bank account|phone|address|customer|supplier|invoice|confidential|private|secret)\b/i,
  /\b(?:nama|data|laporan|transaksi|pelanggan|pemasok|supplier|restoran|rumah makan|toko)\s+(?:usaha|saya|kami|milik|bernama)\b/i,
  /\b(?:kedai|warung|restoran|toko|pt|cv|ud)\s+(?!makan\b|kopi\b|kelontong\b|online\b|ritel\b|jasa\b)[a-z]+/i,
  /\b(?:rp|idr)\s*\d/i,
];

/** Free Tier receives only questions without obvious identifiers or business records. */
export function isGeneralQuestionSafe(text: string) {
  const question = text.trim();
  return question.length > 0 && question.length <= 240
    && !/[\x00-\x1f\x7f]/.test(question)
    && privateDetails.every((pattern) => !pattern.test(question));
}
