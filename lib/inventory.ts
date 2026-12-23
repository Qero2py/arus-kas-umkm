export function parseQuantity(value: string): number | null {
  if (typeof value !== "string") return null;
  const input = value.trim();
  // A dot followed by three digits can be a decimal or an Indonesian thousands
  // separator. Never silently turn "1.500" units into 1.5 units.
  if (/^[1-9]\d{0,2}\.\d{3}$/.test(input)) return null;
  if (!/^(0|[1-9]\d{0,11})([.,]\d{1,3})?$/.test(input)) return null;
  const [whole, fraction = ""] = input.replace(",", ".").split(".");
  const milli = Number(whole) * 1000 + Number(fraction.padEnd(3, "0"));
  return Number.isSafeInteger(milli) && milli <= 1_000_000_000_000 ? milli : null;
}

export function formatQuantity(milli: number): string {
  if (!Number.isSafeInteger(milli)) return "—";
  return (milli / 1000).toLocaleString("id-ID", { maximumFractionDigits: 3 });
}
