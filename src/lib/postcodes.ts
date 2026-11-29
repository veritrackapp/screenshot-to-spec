/**
 * Postcode rules for the countries Adrex checks from the bundled GeoNames files
 * (public/data/postcodes). Pure functions only: no network, no environment access,
 * so they are easy to test.
 *
 * Nigeria (NG) is not handled here. It is checked live through NIPOST (see nipost.ts).
 */

export interface CountryRule {
  code: string;
  name: string;
  /** Shape of a cleaned postcode (uppercase, no spaces or hyphens). */
  pattern: RegExp;
  /** true = one file ("all.json"). false = split by the first PREFIX_LENGTH characters. */
  singleFile: boolean;
  /** How people normally write it. Used in error messages. */
  example: string;
}

/** Must match PREFIX_LEN in the slimming script (~/adrex-data/slim-postcodes.js). */
export const PREFIX_LENGTH = 2;

const rule = (
  code: string,
  name: string,
  pattern: RegExp,
  singleFile: boolean,
  example: string,
): [string, CountryRule] => [code, { code, name, pattern, singleFile, example }];

export const COUNTRY_RULES: Record<string, CountryRule> = Object.fromEntries([
  rule("US", "United States", /^\d{5}$/, false, "02134"),
  rule("ES", "Spain", /^\d{5}$/, false, "28013"),
  rule("MX", "Mexico", /^\d{5}$/, false, "06600"),
  rule("FR", "France", /^\d{5}$/, false, "75001"),
  rule("DE", "Germany", /^\d{5}$/, false, "10115"),
  rule("IT", "Italy", /^\d{5}$/, true, "00184"),
  rule("PT", "Portugal", /^\d{7}$/, false, "1000-001"),
  rule("NL", "Netherlands", /^[1-9]\d{3}[A-Z]{2}$/, false, "1011 AB"),
  rule("BE", "Belgium", /^\d{4}$/, true, "1000"),
  rule("CH", "Switzerland", /^\d{4}$/, true, "8001"),
  rule("AU", "Australia", /^\d{4}$/, true, "2000"),
  rule("SG", "Singapore", /^\d{6}$/, false, "018956"),
  rule("ZA", "South Africa", /^\d{4}$/, true, "2001"),
  rule("IN", "India", /^[1-9]\d{5}$/, false, "110001"),
  rule("MA", "Morocco", /^\d{5}$/, true, "20000"),
]);

export type ChunkData = Record<string, [string, string]>;

export type CountryCheckResult =
  | { status: "valid"; country: string; postcode: string; place: string; region: string }
  | { status: "unverified"; country: string; postcode: string }
  | { status: "invalid_format"; country: string; postcode: string; example: string }
  | { status: "unsupported_country"; country: string };

export type PreparedCheck =
  | { kind: "done"; result: CountryCheckResult }
  | { kind: "fetch"; country: string; postcode: string; path: string };

export function getCountryRule(country: string): CountryRule | undefined {
  return COUNTRY_RULES[country.trim().toUpperCase()];
}

/**
 * Uppercases and removes spaces and hyphens. This is the same rule the slimming script used
 * when it wrote the files, so a cleaned postcode matches the keys in them.
 * US ZIP+4 ("02134-1234") is cut to its first five digits.
 */
export function cleanPostcode(country: string, input: string): string {
  const cleaned = input.toUpperCase().replace(/[\s-]/g, "");
  if (country.trim().toUpperCase() === "US" && /^\d{9}$/.test(cleaned)) {
    return cleaned.slice(0, 5);
  }
  return cleaned;
}

export function isValidShape(country: string, cleaned: string): boolean {
  const found = getCountryRule(country);
  return found ? found.pattern.test(cleaned) : false;
}

/** Which file holds this postcode: "all", or the first two characters. */
export function chunkName(found: CountryRule, cleaned: string): string {
  return found.singleFile ? "all" : cleaned.slice(0, PREFIX_LENGTH);
}

/** Step 1: decide what we can answer without looking at any file. */
export function prepareCheck(country: string, input: string): PreparedCheck {
  const found = getCountryRule(country);
  const label = country.trim().toUpperCase();
  if (!found) {
    return { kind: "done", result: { status: "unsupported_country", country: label } };
  }
  const postcode = cleanPostcode(found.code, input);
  if (!found.pattern.test(postcode)) {
    return {
      kind: "done",
      result: { status: "invalid_format", country: found.code, postcode, example: found.example },
    };
  }
  return {
    kind: "fetch",
    country: found.code,
    postcode,
    path: `/data/postcodes/${found.code}/${chunkName(found, postcode)}.json`,
  };
}

/**
 * Step 2: look the postcode up in the file that was fetched.
 * Pass null when the file does not exist (the prefix is not in the data).
 * Not found is "unverified", never "invalid": the data can be years old.
 */
export function finishCheck(
  country: string,
  postcode: string,
  chunk: ChunkData | null,
): CountryCheckResult {
  if (chunk && Object.prototype.hasOwnProperty.call(chunk, postcode)) {
    const entry = chunk[postcode];
    if (Array.isArray(entry)) {
      return { status: "valid", country, postcode, place: entry[0], region: entry[1] };
    }
  }
  return { status: "unverified", country, postcode };
}
