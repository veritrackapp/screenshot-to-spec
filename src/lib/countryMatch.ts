/**
 * Small text helpers for checking an address against postcode data from other countries.
 * Pure functions only, so they are easy to test.
 */

/** Lowercase, remove accents, turn punctuation into single spaces: "Île-de-France" -> "ile de france". */
export function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * True when two names refer to the same place: they are equal, or one contains the other as
 * whole words ("New Delhi" and "New Delhi G.P.O."). Empty values never match.
 */
export function looseMatch(a: string, b: string): boolean {
  const x = normalizeText(a);
  const y = normalizeText(b);
  if (!x || !y) return false;
  if (x === y) return true;
  return ` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `);
}

/**
 * A state or region we can fairly compare: at least 4 letters or digits.
 * Shorter values are usually abbreviations (CA, NSW) that the postcode data spells out in full.
 */
export function isComparable(value: string): boolean {
  return normalizeText(value).replace(/ /g, "").length >= 4;
}

/** How people normally write a cleaned postcode: "1000001" -> "1000-001", "1011AB" -> "1011 AB". */
export function formatCountryPostcode(country: string, cleaned: string): string {
  const code = country.trim().toUpperCase();
  if (code === "PT") return cleaned.replace(/^(\d{4})(\d{3})$/, "$1-$2");
  if (code === "NL") return cleaned.replace(/^(\d{4})([A-Z]{2})$/, "$1 $2");
  return cleaned;
}
