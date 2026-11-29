import { describe, expect, it } from "vitest";
import {
  chunkName,
  cleanPostcode,
  finishCheck,
  getCountryRule,
  prepareCheck,
} from "@/lib/postcodes";

describe("cleanPostcode", () => {
  it("uppercases and removes spaces and hyphens", () => {
    expect(cleanPostcode("PT", "1000-001")).toBe("1000001");
    expect(cleanPostcode("NL", "1011 ab")).toBe("1011AB");
    expect(cleanPostcode("US", " 02134 ")).toBe("02134");
  });

  it("cuts a US ZIP+4 to the first five digits", () => {
    expect(cleanPostcode("us", "02134-1234")).toBe("02134");
  });

  it("keeps leading zeros", () => {
    expect(cleanPostcode("MX", "01000")).toBe("01000");
  });
});

describe("prepareCheck", () => {
  it("points a US postcode at the file for its first two digits", () => {
    expect(prepareCheck("US", "02134")).toEqual({
      kind: "fetch",
      country: "US",
      postcode: "02134",
      path: "/data/postcodes/US/02.json",
    });
  });

  it("uses the single file for small countries", () => {
    expect(prepareCheck("it", "00184")).toEqual({
      kind: "fetch",
      country: "IT",
      postcode: "00184",
      path: "/data/postcodes/IT/all.json",
    });
  });

  it("cleans a Dutch postcode before choosing the file", () => {
    expect(prepareCheck("NL", "1011 ab")).toEqual({
      kind: "fetch",
      country: "NL",
      postcode: "1011AB",
      path: "/data/postcodes/NL/10.json",
    });
  });

  it("accepts a hyphenated Portuguese postcode", () => {
    expect(prepareCheck("PT", "1000-001").kind).toBe("fetch");
  });

  it("rejects the wrong shape with an example", () => {
    expect(prepareCheck("US", "1234")).toEqual({
      kind: "done",
      result: { status: "invalid_format", country: "US", postcode: "1234", example: "02134" },
    });
    expect(prepareCheck("NL", "0123AB").kind).toBe("done");
    expect(prepareCheck("IN", "012345").kind).toBe("done");
  });

  it("does not handle unsupported countries or Nigeria", () => {
    expect(prepareCheck("GB", "SW1A1AA")).toEqual({
      kind: "done",
      result: { status: "unsupported_country", country: "GB" },
    });
    expect(prepareCheck("NG", "FC02A09DB09").kind).toBe("done");
  });
});

describe("finishCheck", () => {
  const chunk = { "02134": ["Allston", "Massachusetts"] as [string, string] };

  it("returns valid with the place when the postcode is in the file", () => {
    expect(finishCheck("US", "02134", chunk)).toEqual({
      status: "valid",
      country: "US",
      postcode: "02134",
      place: "Allston",
      region: "Massachusetts",
    });
  });

  it("returns unverified, never invalid, when it is not found", () => {
    expect(finishCheck("US", "02135", chunk).status).toBe("unverified");
    expect(finishCheck("US", "02134", null).status).toBe("unverified");
    expect(finishCheck("US", "constructor", {}).status).toBe("unverified");
  });
});

describe("chunkName", () => {
  it("matches the country rule", () => {
    const us = getCountryRule("US");
    const be = getCountryRule("BE");
    if (!us || !be) throw new Error("missing rule");
    expect(chunkName(us, "02134")).toBe("02");
    expect(chunkName(be, "1000")).toBe("all");
  });
});
