export type SaleLine = {
  name: string; sku: string; unit: string;
  qtyMilli: number; unitPrice: number; amount: number;
};

export function parseSaleLines(value: unknown): SaleLine[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 30) return null;
  const lines: SaleLine[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") return null;
    const row = raw as Record<string, unknown>;
    const qtyMilli = Number(row.qtyMilli);
    const unitPrice = Number(row.unitPrice);
    const amount = Number(row.amount);
    if (typeof row.name !== "string" || typeof row.sku !== "string"
      || typeof row.unit !== "string" || !Number.isSafeInteger(qtyMilli) || qtyMilli <= 0
      || !Number.isSafeInteger(unitPrice) || unitPrice <= 0
      || !Number.isSafeInteger(amount) || amount <= 0) return null;
    lines.push({ name: row.name, sku: row.sku, unit: row.unit,
      qtyMilli, unitPrice, amount });
  }
  return lines;
}
