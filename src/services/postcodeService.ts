/**
 * Adrex data access layer.
 *
 * Every read the UI makes goes through this module. Postcode lookups call the
 * live National Digital Alphanumeric Postcode API through /api/lookup. If the
 * live service can't answer, the check fails with an error: we never guess.
 * The only non-live result is a clearly labelled sample postcode (see ResultSource).
 */
import { formatCountryPostcode, isComparable, looseMatch, normalizeText } from "@/lib/countryMatch";
import { cleanPostcode, getCountryRule, isValidShape } from "@/lib/postcodes";
import {
  AREA_FAILURE_RATES,
  AVG_FAILED_DELIVERY_COST_NGN,
  AVG_FRAUD_LOSS_NGN,
  POSTCODE_REGISTRY,
  RECENT_CHECKS,
  SAMPLE_POSTCODES,
} from "./mockData";
import type {
  AddressInput,
  DailyChecks,
  DashboardData,
  PostcodeRecord,
  ResultSource,
  ValidationReason,
  ValidationResult,
  VerificationStatus,
} from "./types";

export type * from "./types";
export { SAMPLE_POSTCODES };

export class PostcodeServiceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PostcodeServiceError";
  }
}

/** Score at or above which an address is Verified. */
export const VERIFIED_MIN_SCORE = 85;
/** Score at or above which an address Needs review (below is High risk). */
export const REVIEW_MIN_SCORE = 60;

/** NIPOST codes are 11 characters: State, LGA, District, Area, Building. */
const POSTCODE_PATTERN = /^[A-Z0-9]{11}$/;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Uppercases and strips spaces / punctuation: "fc-02 a09 db09" -> "FC02A09DB09". */
export function normalizePostcode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** "FC02A09DB09" -> "FC 02 A09 DB 09". Returns the input unchanged if it is not 11 chars. */
export function formatPostcode(input: string): string {
  const n = normalizePostcode(input);
  return n.length === 11
    ? `${n.slice(0, 2)} ${n.slice(2, 4)} ${n.slice(4, 7)} ${n.slice(7, 9)} ${n.slice(9)}`
    : n;
}

export interface PostcodeParts {
  state: string;
  lga: string;
  district: string;
  area: string;
  building: string;
}

/** "FC02A09DB09" -> { state: "FC", lga: "02", district: "A09", area: "DB", building: "09" } */
export function parsePostcode(input: string): PostcodeParts | undefined {
  const n = normalizePostcode(input);
  if (n.length !== 11) return undefined;
  return {
    state: n.slice(0, 2),
    lga: n.slice(2, 4),
    district: n.slice(4, 7),
    area: n.slice(7, 9),
    building: n.slice(9),
  };
}

export function isValidPostcodeFormat(input: string): boolean {
  return POSTCODE_PATTERN.test(normalizePostcode(input));
}

export function findPostcode(input: string): PostcodeRecord | undefined {
  const n = normalizePostcode(input);
  return POSTCODE_REGISTRY.find((r) => normalizePostcode(r.postcode) === n);
}

export function statusForScore(score: number): VerificationStatus {
  if (score >= VERIFIED_MIN_SCORE) return "verified";
  if (score >= REVIEW_MIN_SCORE) return "review";
  return "high_risk";
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** "Ebonyi State" and "ebonyi" match; so do FCT, Abuja and Federal Capital Territory. */
const stateKey = (value: string) => {
  const v = value
    .trim()
    .toLowerCase()
    .replace(/\s+state$/, "");
  return ["fct", "abuja", "fct abuja", "federal capital territory"].includes(v) ? "fct" : v;
};

const titleCase = (value: string) =>
  value
    .toLowerCase()
    .replace(/(^|[\s-])([a-z])/g, (_, gap: string, ch: string) => gap + ch.toUpperCase());

/** Pure scoring used by validateAddress. Exported for tests. */
export function scoreAddress(
  postcode: string,
  address: AddressInput,
  record?: PostcodeRecord,
  source: ResultSource = "live",
): ValidationResult {
  const reasons: ValidationReason[] = [];
  let score = 0;

  if (record) {
    score += 40;
    reasons.push({ label: "Postcode exists in the national registry", outcome: "pass" });

    if (stateKey(address.state) === stateKey(record.state)) {
      score += 20;
      reasons.push({ label: `State matches postcode (${record.state})`, outcome: "pass" });
    } else {
      reasons.push({
        label: `State doesn't match postcode (expected ${record.state})`,
        outcome: "fail",
      });
    }

    if ([record.city, record.lga].some((name) => name && same(address.city, name))) {
      score += 25;
      reasons.push({ label: "Area matches stated city", outcome: "pass" });
    } else {
      reasons.push({
        label: `Postcode belongs to ${record.city}, not ${address.city || "the stated city"}`,
        outcome: "warn",
      });
    }
  } else {
    reasons.push({ label: "Postcode not found in the national registry", outcome: "fail" });
    reasons.push({ label: "Couldn't confirm city or state", outcome: "fail" });
  }

  if (/\d/.test(address.street)) {
    score += 15;
    reasons.push({ label: "Street address includes a house number", outcome: "pass" });
  } else {
    reasons.push({ label: "Street address has no house number", outcome: "warn" });
  }

  score = Math.max(0, Math.min(100, score));

  return {
    postcode: formatPostcode(postcode),
    status: statusForScore(score),
    score,
    reasons,
    matched: record ? { area: record.area, city: record.city, state: record.state } : undefined,
    source,
    checkedAt: new Date().toISOString(),
  };
}

interface LookupOutcome {
  record: PostcodeRecord | undefined;
  source: ResultSource;
}

const SERVICE_DOWN_MESSAGE =
  "We couldn't reach the postcode service. Please try again in a moment.";
const NOT_AVAILABLE = { name: "Not available yet", distanceKm: 0, phone: "" };

/**
 * Asks the live postcode API (through our /api/lookup route) about a code.
 * If the live service can't answer, this throws. It never guesses.
 * The one non-live result is a sample postcode from the built-in demo registry,
 * used only when the live registry doesn't know the code; the UI labels it.
 */
async function fetchRecord(postcode: string): Promise<LookupOutcome> {
  const normalized = normalizePostcode(postcode);

  let res: Response;
  try {
    res = await fetch(`/api/lookup?postcode=${encodeURIComponent(normalized)}`);
  } catch {
    throw new PostcodeServiceError(SERVICE_DOWN_MESSAGE);
  }
  if (res.status === 429) {
    throw new PostcodeServiceError(
      "You've used your 3 free checks today. Sign up to keep checking addresses.",
    );
  }
  if (res.status === 400) {
    throw new PostcodeServiceError("That postcode isn't in a valid format (e.g. FC 02 A09 DB 09).");
  }
  if (!res.ok) throw new PostcodeServiceError(SERVICE_DOWN_MESSAGE);

  const data = await res.json().catch(() => null);
  if (!data || typeof data.valid !== "boolean")
    throw new PostcodeServiceError(SERVICE_DOWN_MESSAGE);

  if (!data.valid) {
    const sample = findPostcode(normalized);
    return sample ? { record: sample, source: "sample" } : { record: undefined, source: "live" };
  }

  const locality = titleCase(typeof data.locality === "string" ? data.locality : "");
  const lga = titleCase(typeof data.lga === "string" ? data.lga : "");
  return {
    record: {
      postcode: normalized,
      area: locality,
      city: locality || lga,
      lga,
      state: titleCase(typeof data.state === "string" ? data.state : ""),
      lat: 0,
      lng: 0,
      nearestHospital: NOT_AVAILABLE,
      nearestPolice: NOT_AVAILABLE,
    },
    source: "live",
  };
}

/**
 * Scores an address against postcode data for a country other than Nigeria.
 * Level 1 and 2 only: the postcode exists, and the city and region agree with it.
 * Street-level verification is not part of this.
 *
 * Only comparisons we can make fairly count. A blank city, or a region written as an
 * abbreviation ("CA"), is skipped, so a good address is not marked down for it.
 */
export function scoreCountryAddress(
  country: string,
  postcode: string,
  address: AddressInput,
  found?: { place: string; region: string },
): ValidationResult {
  const rule = getCountryRule(country);
  const countryName = rule?.name ?? country;
  const reasons: ValidationReason[] = [];
  let earned = 0;
  let possible = 40;

  if (found) {
    earned += 40;
    reasons.push({ label: `Postcode exists in the ${countryName} postcode data`, outcome: "pass" });

    if (found.region && isComparable(address.state)) {
      possible += 20;
      if (looseMatch(address.state, found.region)) {
        earned += 20;
        reasons.push({
          label: `State or region matches postcode (${found.region})`,
          outcome: "pass",
        });
      } else {
        reasons.push({
          label: `State or region doesn't match postcode (expected ${found.region})`,
          outcome: "fail",
        });
      }
    }

    if (normalizeText(address.city)) {
      possible += 25;
      if ([found.place, found.region].some((name) => looseMatch(address.city, name))) {
        earned += 25;
        reasons.push({ label: "Place matches stated city", outcome: "pass" });
      } else {
        reasons.push({
          label: `Postcode belongs to ${found.place}, not ${address.city}`,
          outcome: "warn",
        });
      }
    }
  } else {
    reasons.push({
      label: `Postcode not found in the ${countryName} postcode data (it may be out of date)`,
      outcome: "warn",
    });
    reasons.push({ label: "Couldn't confirm city or state", outcome: "warn" });
  }

  possible += 15;
  if (/\d/.test(address.street)) {
    earned += 15;
    reasons.push({ label: "Street address includes a house number", outcome: "pass" });
  } else {
    reasons.push({ label: "Street address has no house number", outcome: "warn" });
  }

  const score = Math.max(0, Math.min(100, Math.round((earned / possible) * 100)));

  return {
    postcode: formatCountryPostcode(country, postcode),
    status: statusForScore(score),
    score,
    reasons,
    matched: found ? { area: found.place, city: found.place, state: found.region } : undefined,
    source: "dataset",
    checkedAt: new Date().toISOString(),
    country: rule?.code ?? country,
    countryName,
  };
}

/**
 * Asks /api/lookup about a postcode in another country. Returns the place and region, or
 * undefined when the postcode isn't in our data. Throws if the service can't answer.
 */
async function fetchCountryRecord(
  country: string,
  postcode: string,
): Promise<{ place: string; region: string } | undefined> {
  let res: Response;
  try {
    res = await fetch(
      `/api/lookup?postcode=${encodeURIComponent(postcode)}&country=${encodeURIComponent(country)}`,
    );
  } catch {
    throw new PostcodeServiceError(SERVICE_DOWN_MESSAGE);
  }
  if (res.status === 429) {
    throw new PostcodeServiceError(
      "You've used your 3 free checks today. Sign up to keep checking addresses.",
    );
  }
  if (res.status === 400) {
    throw new PostcodeServiceError("That postcode isn't in a valid format for this country.");
  }
  if (!res.ok) throw new PostcodeServiceError(SERVICE_DOWN_MESSAGE);

  const data = await res.json().catch(() => null);
  if (data && data.status === "valid" && typeof data.place === "string") {
    return { place: data.place, region: typeof data.region === "string" ? data.region : "" };
  }
  if (data && data.status === "unverified") return undefined;
  throw new PostcodeServiceError(SERVICE_DOWN_MESSAGE);
}

export async function validateAddress(
  postcode: string,
  address: AddressInput,
  options: { simulateOutage?: boolean; country?: string } = {},
): Promise<ValidationResult> {
  if (options.simulateOutage) {
    throw new PostcodeServiceError("The postcode service didn't respond. Please try again.");
  }

  const country = (options.country ?? "NG").trim().toUpperCase();
  if (country !== "NG") {
    const rule = getCountryRule(country);
    if (!rule) {
      throw new PostcodeServiceError("We don't check postcodes for that country yet.");
    }
    const cleaned = cleanPostcode(rule.code, postcode);
    if (!isValidShape(rule.code, cleaned)) {
      throw new PostcodeServiceError(
        `That postcode isn't in a valid format for ${rule.name} (e.g. ${rule.example}).`,
      );
    }
    const found = await fetchCountryRecord(rule.code, cleaned);
    return scoreCountryAddress(rule.code, cleaned, address, found);
  }

  if (!isValidPostcodeFormat(postcode)) {
    throw new PostcodeServiceError("That postcode isn't in a valid format (e.g. FC 02 A09 DB 09).");
  }
  const { record, source } = await fetchRecord(postcode);
  return scoreAddress(postcode, address, record, source);
}

// ---------- Dashboard ----------

function seededRandom(seed: number) {
  let t = seed;
  return () => {
    t += 0x6d2b79f5;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function buildDaily(days = 30): DailyChecks[] {
  const rand = seededRandom(384);
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(today);
    d.setUTCDate(today.getUTCDate() - (days - 1 - i));
    const weekend = d.getUTCDay() === 0 || d.getUTCDay() === 6;
    const base = 1250 + i * 18;
    const checks = Math.round(base * (weekend ? 0.72 : 1) + (rand() - 0.5) * 220);
    const flagged = Math.round(checks * (0.085 + rand() * 0.04));
    return {
      date: d.toISOString().slice(0, 10),
      label: d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }),
      checks,
      flagged,
    };
  });
}

export async function getDashboardData(): Promise<DashboardData> {
  await sleep(150);
  const daily = buildDaily();
  const addressesChecked = daily.reduce((s, d) => s + d.checks, 0);
  const flagged = daily.reduce((s, d) => s + d.flagged, 0);
  const fakeAddressesBlocked = Math.round(flagged * 0.38);
  const failedDeliveriesAvoided = Math.round(flagged * 0.62);
  return {
    kpis: {
      addressesChecked,
      failedDeliveriesAvoided,
      fakeAddressesBlocked,
      nairaSaved:
        failedDeliveriesAvoided * AVG_FAILED_DELIVERY_COST_NGN +
        fakeAddressesBlocked * AVG_FRAUD_LOSS_NGN,
    },
    daily,
    areas: AREA_FAILURE_RATES,
    recent: RECENT_CHECKS,
  };
}

export const KPI_ASSUMPTIONS = {
  avgFailedDeliveryCost: AVG_FAILED_DELIVERY_COST_NGN,
  avgFraudLoss: AVG_FRAUD_LOSS_NGN,
};
