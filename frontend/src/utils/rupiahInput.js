// Helpers for formatting/parsing nominal rupiah input.
// Example: "200000" -> "200.000" -> 200000.

export function formatRupiahInput(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (!digits) return "";
  // Remove leading zeros, but keep a single "0" when the value is only zeros.
  const normalized = digits.replace(/^0+(?=\d)/, "");
  return normalized.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function parseRupiahInput(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (!digits) return NaN;
  return Number(digits);
}
