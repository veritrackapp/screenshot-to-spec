import { afterEach, describe, expect, it, vi } from "vitest";
import { formatCountryPostcode, isComparable, looseMatch, normalizeText } from "@/lib/countryMatch";
import {
  PostcodeServiceError,
  scoreCountryAddress,
  validateAddress,
} from "@/services/postcodeService";

const US_ADDRESS = { street: "9500 Wilshire Blvd", area: "", city: "Beverly Hills", state: "CA" };
const BEVERLY_HILLS = { place: "Beverly Hills", region: "California" };

describe("text matching", () => {
  it("ignores accents, case and punctuation", () => {
    expect(normalizeText("Île-de-France")).toBe("ile de france");
    expect(looseMatch("ILE DE FRANCE", "Île-de-France")).toBe(true);
  });

  it("matches a name inside a longer one, whole words only", () => {
    expect(looseMatch("New Delhi", "New Delhi G.P.O.")).toBe(true);
    expect(looseMatch("Paris", "Parish")).toBe(false);
  });

  it("never matches empty values", () => {
    expect(looseMatch("", "Paris")).toBe(false);
    expect(looseMatch("Paris", "")).toBe(false);
  });

  it("treats short values as abbreviations that can't be compared", () => {
    expect(isComparable("CA")).toBe(false);
    expect(isComparable("NSW")).toBe(false);
    expect(isComparable("")).toBe(false);
    expect(isComparable("California")).toBe(true);
  });

  it("formats Portuguese and Dutch postcodes the way people write them", () => {
    expect(formatCountryPostcode("PT", "1000001")).toBe("1000-001");
    expect(formatCountryPostcode("NL", "1011AB")).toBe("1011 AB");
    expect(formatCountryPostcode("US", "90210")).toBe("90210");
  });
});

describe("scoreCountryAddress", () => {
  it("does not mark a good US address down for writing CA instead of California", () => {
    const r = scoreCountryAddress("US", "90210", US_ADDRESS, BEVERLY_HILLS);
    expect(r.score).toBe(100);
    expect(r.status).toBe("verified");
    expect(r.source).toBe("dataset");
    expect(r.country).toBe("US");
    expect(r.countryName).toBe("United States");
  });

  it("flags a region that clearly doesn't match", () => {
    const r = scoreCountryAddress("US", "90210", { ...US_ADDRESS, state: "Texas" }, BEVERLY_HILLS);
    expect(r.reasons.some((x) => x.outcome === "fail")).toBe(true);
    expect(r.score).toBeLessThan(100);
  });

  it("warns when the city belongs to a different place", () => {
    const r = scoreCountryAddress("US", "90210", { ...US_ADDRESS, city: "Houston" }, BEVERLY_HILLS);
    expect(r.reasons.some((x) => x.outcome === "warn" && x.label.includes("Houston"))).toBe(true);
  });

  it("scores low, and says why, when the postcode isn't in the data", () => {
    const r = scoreCountryAddress("FR", "99999", { ...US_ADDRESS, city: "Paris" });
    expect(r.status).toBe("high_risk");
    expect(r.matched).toBeUndefined();
    expect(r.reasons[0]?.label).toContain("France");
  });

  it("skips a blank city instead of failing it", () => {
    const r = scoreCountryAddress(
      "DE",
      "10115",
      { ...US_ADDRESS, city: "", state: "" },
      {
        place: "Berlin",
        region: "Berlin",
      },
    );
    expect(r.score).toBe(100);
  });
});

describe("validateAddress for other countries", () => {
  afterEach(() => vi.unstubAllGlobals());

  const reply = (status: number, body: unknown) =>
    vi
      .fn()
      .mockResolvedValue({ ok: status >= 200 && status < 300, status, json: async () => body });

  it("asks /api/lookup with the country and scores the answer", async () => {
    const fetchMock = reply(200, { valid: true, status: "valid", ...BEVERLY_HILLS });
    vi.stubGlobal("fetch", fetchMock);
    const r = await validateAddress("90210", US_ADDRESS, { country: "US" });
    expect(fetchMock).toHaveBeenCalledWith("/api/lookup?postcode=90210&country=US");
    expect(r.status).toBe("verified");
    expect(r.matched?.state).toBe("California");
  });

  it("cleans spaces and hyphens before asking", async () => {
    const fetchMock = reply(200, {
      valid: true,
      status: "valid",
      place: "Lisboa",
      region: "Lisboa",
    });
    vi.stubGlobal("fetch", fetchMock);
    const r = await validateAddress(
      "1000-001",
      { ...US_ADDRESS, city: "Lisboa" },
      { country: "PT" },
    );
    expect(fetchMock).toHaveBeenCalledWith("/api/lookup?postcode=1000001&country=PT");
    expect(r.postcode).toBe("1000-001");
  });

  it("treats an unverified postcode as a low score, not an error", async () => {
    vi.stubGlobal("fetch", reply(200, { valid: false, status: "unverified" }));
    const r = await validateAddress("75999", { ...US_ADDRESS, city: "Paris" }, { country: "FR" });
    expect(r.status).toBe("high_risk");
  });

  it("rejects a wrong format without calling the server", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(validateAddress("01001CEDEX", US_ADDRESS, { country: "FR" })).rejects.toThrow(
      /France/,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a country we don't check", async () => {
    await expect(validateAddress("12345", US_ADDRESS, { country: "XX" })).rejects.toBeInstanceOf(
      PostcodeServiceError,
    );
  });

  it("explains the free-check limit", async () => {
    vi.stubGlobal("fetch", reply(429, { error: "limit_reached" }));
    await expect(validateAddress("90210", US_ADDRESS, { country: "US" })).rejects.toThrow(
      /3 free checks/,
    );
  });

  it("fails loudly, never guesses, when the service is down", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await expect(validateAddress("90210", US_ADDRESS, { country: "US" })).rejects.toThrow(
      /couldn't reach/i,
    );
  });
});
