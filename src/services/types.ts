export type VerificationStatus = "verified" | "review" | "high_risk";

/**
 * "live" = answered by the NIPOST registry. "dataset" = found (or not) in the bundled postcode
 * data for another country. "sample" = built-in demo postcode, clearly labelled in the UI.
 */
export type ResultSource = "live" | "dataset" | "sample";

export interface PostcodeRecord {
  postcode: string;
  area: string;
  city: string;
  state: string;
  /** Local government area, when the registry provides one. */
  lga?: string;
  /** Approximate centroid, used for the responder map placeholder. */
  lat: number;
  lng: number;
  nearestHospital: { name: string; distanceKm: number; phone: string };
  nearestPolice: { name: string; distanceKm: number; phone: string };
}

export interface AddressInput {
  street: string;
  area: string;
  city: string;
  state: string;
}

export interface ValidationReason {
  label: string;
  outcome: "pass" | "warn" | "fail";
}

export interface ValidationResult {
  postcode: string;
  status: VerificationStatus;
  score: number;
  reasons: ValidationReason[];
  matched?: Pick<PostcodeRecord, "area" | "city" | "state"> | undefined;
  source: ResultSource;
  checkedAt: string;
  /** Two-letter country code. Left out for Nigeria results. */
  country?: string;
  countryName?: string;
}

export interface DashboardKpis {
  addressesChecked: number;
  failedDeliveriesAvoided: number;
  fakeAddressesBlocked: number;
  nairaSaved: number;
}

export interface DailyChecks {
  date: string;
  label: string;
  checks: number;
  flagged: number;
}

export interface AreaFailureRate {
  area: string;
  failureRate: number;
}

export interface RecentCheck {
  id: string;
  merchant: string;
  postcode: string;
  area: string;
  score: number;
  status: VerificationStatus;
  minutesAgo: number;
}

export interface DashboardData {
  kpis: DashboardKpis;
  daily: DailyChecks[];
  areas: AreaFailureRate[];
  recent: RecentCheck[];
}
