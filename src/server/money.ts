/**
 * INR amounts are held as integer paise everywhere. Conversion is strict:
 * anything that is not an unambiguous, finite, non-negative amount with at
 * most two decimals is rejected rather than rounded.
 */

export type Paise = number;

export class MoneyError extends Error {}

/** Converts a spreadsheet number (rupees) to paise, rejecting fractional paise and non-finite values. */
export function rupeesNumberToPaise(n: number): Paise {
  if (typeof n !== "number" || !Number.isFinite(n)) throw new MoneyError("is not a finite number");
  if (n < 0) throw new MoneyError("is negative");
  const scaled = n * 100;
  const rounded = Math.round(scaled);
  if (Math.abs(scaled - rounded) > 1e-6) throw new MoneyError("has more than two decimal places");
  if (!Number.isSafeInteger(rounded)) throw new MoneyError("is too large");
  return rounded;
}

/**
 * Parses an amount typed as text in the roster, e.g. "10000", "10,000", "1,00,000",
 * "₹14,000", "Rs. 14000", "INR 14000.50". Shorthand such as "14k" is rejected in the
 * roster because fee cells must be exact.
 */
export function parseRosterAmountText(raw: string): Paise {
  const s = raw.trim().replace(/ /g, " ");
  const m = /^(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*)(?:\.([0-9]{1,2}))?\s*(?:\/-)?$/i.exec(s);
  if (!m) throw new MoneyError(`"${raw}" is not a plain rupee amount`);
  const intPart = m[1];
  if (intPart.includes(",") && !isValidGrouping(intPart)) {
    throw new MoneyError(`"${raw}" has ambiguous digit grouping`);
  }
  const digits = intPart.replace(/,/g, "");
  const frac = (m[2] ?? "").padEnd(2, "0");
  const paise = Number(digits) * 100 + Number(frac || "0");
  if (!Number.isSafeInteger(paise)) throw new MoneyError(`"${raw}" is too large`);
  return paise;
}

/** Accepts western (1,234,567) or Indian (12,34,567) grouping only. */
export function isValidGrouping(intPart: string): boolean {
  return /^\d{1,3}(,\d{3})+$/.test(intPart) || /^\d{1,2}(,\d{2})*,\d{3}$/.test(intPart);
}

/** "₹10,000" / "₹1,00,000" / "₹10,000.50" with Indian digit grouping. */
export function formatInr(paise: Paise): string {
  const rupees = Math.floor(paise / 100);
  const rem = paise % 100;
  const s = String(rupees);
  let grouped: string;
  if (s.length <= 3) grouped = s;
  else {
    const last3 = s.slice(-3);
    const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
    grouped = `${rest},${last3}`;
  }
  return `₹${grouped}${rem ? "." + String(rem).padStart(2, "0") : ""}`;
}

/** Ungrouped number for the machine-checked summary: 12000 or 12000.50. */
export function formatPlain(paise: Paise): string {
  const rupees = Math.floor(paise / 100);
  const rem = paise % 100;
  return rem ? `${rupees}.${String(rem).padStart(2, "0")}` : String(rupees);
}
