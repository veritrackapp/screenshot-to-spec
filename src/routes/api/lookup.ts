import { createFileRoute } from "@tanstack/react-router";
import { errorCode, lookupUrl, parseLookup } from "@/lib/nipost";
import { finishCheck, getCountryRule, prepareCheck } from "@/lib/postcodes";
import type { ChunkData, CountryCheckResult } from "@/lib/postcodes";

declare const process: { env: Record<string, string | undefined> };

const FREE_LIMIT = 3;
const WINDOW_MS = 24 * 60 * 60 * 1000; // counts reset after 24 hours
const UPSTREAM_TIMEOUT_MS = 9000;
const DATA_TIMEOUT_MS = 5000;

// Demo-grade counter: it lives in server memory and resets if the server restarts.
// Phase 2 moves this into the database.
const usage = new Map<string, { count: number; since: number }>();

function visitorId(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || "local";
}

function currentUsage(id: string) {
  const now = Date.now();
  const entry = usage.get(id);
  return !entry || now - entry.since > WINDOW_MS ? { count: 0, since: now } : entry;
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

const unavailable = () =>
  json(
    {
      error: "service_unavailable",
      message: "The postcode service is not available right now. Please try again shortly.",
    },
    503,
  );

/** Answers that need no file lookup: unsupported country, wrong shape. */
function earlyAnswer(result: CountryCheckResult) {
  if (result.status === "unsupported_country") {
    return json(
      {
        error: "unsupported_country",
        message: `Postcode checks for ${result.country} are not available yet.`,
        country: result.country,
      },
      400,
    );
  }
  if (result.status === "invalid_format") {
    const name = getCountryRule(result.country)?.name ?? result.country;
    return json(
      {
        error: "invalid_format",
        message: `That doesn't look like a ${name} postcode. Example: ${result.example}.`,
        country: result.country,
      },
      400,
    );
  }
  return json({ valid: result.status === "valid", ...result, source: "geonames" });
}

/**
 * Checks a postcode against the bundled country files (public/data/postcodes).
 * Nigeria does not come through here: it is checked live with NIPOST in the handler below.
 */
async function lookupCountry(request: Request, url: URL, country: string, raw: string) {
  // 1. Clean up and check the shape. Bad input never uses up a free check.
  const prepared = prepareCheck(country, raw);
  if (prepared.kind === "done") return earlyAnswer(prepared.result);

  // 2. The free-check limit (same counter as the Nigeria check)
  const limited = process.env["DEMO_UNLIMITED"] !== "true";
  const id = visitorId(request);
  const current = currentUsage(id);
  if (limited && current.count >= FREE_LIMIT) {
    return json(
      { error: "limit_reached", message: "Free checks used up. Sign up to continue." },
      429,
    );
  }

  // 3. Fetch the one small file for this postcode from our own site
  const base = (process.env["POSTCODE_DATA_BASE"] ?? url.origin).replace(/\/+$/, "");
  let chunk: ChunkData | null = null;
  try {
    const res = await fetch(`${base}${prepared.path}`, {
      signal: AbortSignal.timeout(DATA_TIMEOUT_MS),
    });
    if (res.status === 404) {
      chunk = null; // no file for this prefix: the postcode is simply not in our data
    } else if (!res.ok) {
      console.error("[Adrex] postcode data returned HTTP", res.status, prepared.path);
      return unavailable();
    } else {
      const body: unknown = await res.json();
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        console.error("[Adrex] postcode data file has an unexpected shape:", prepared.path);
        return unavailable();
      }
      chunk = body as ChunkData;
    }
  } catch (err) {
    console.error("[Adrex] postcode data request failed:", err);
    return unavailable();
  }

  // 4. Only a real answer uses up a free check.
  if (limited) usage.set(id, { count: current.count + 1, since: current.since });

  const result = finishCheck(prepared.country, prepared.postcode, chunk);
  return json({ valid: result.status === "valid", ...result, source: "geonames" });
}

/**
 * GET /api/lookup?postcode=FC02A09DB09                (Nigeria, live NIPOST check)
 * GET /api/lookup?country=NG&postcode=FC02A09DB09     (same)
 * GET /api/lookup?country=US&postcode=02134           (other countries, bundled GeoNames files)
 *
 * Nigeria:
 * 200 { valid: true,  postcode, state, lga, locality, zone }
 * 200 { valid: false, postcode }
 * 400 { error: "invalid_format", message }
 * 429 { error: "limit_reached", message }
 * 503 { error: "service_unavailable", message }
 *
 * Other countries:
 * 200 { valid: true,  status: "valid",      country, postcode, place, region, source }
 * 200 { valid: false, status: "unverified", country, postcode, source }
 * 400 { error: "invalid_format" | "unsupported_country", message, country }
 * 429, 503 as above
 * "unverified" means the postcode has the right shape but is not in our data, which can be
 * years old. It is not the same as "invalid".
 *
 * Only the administrative place is passed on. The recent house address and building use that
 * NIPOST can return are personal data, so they never leave this route.
 */
export const Route = createFileRoute("/api/lookup")({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        // 1. Clean up the postcode. Bad input never uses up a free check.
        const url = new URL(request.url);
        const raw = url.searchParams.get("postcode") ?? url.searchParams.get("code") ?? "";

        // Any country except Nigeria is answered from the bundled files.
        const requested = url.searchParams.get("country")?.trim().toUpperCase();
        const country = requested ? requested : "NG";
        if (country !== "NG") return lookupCountry(request, url, country, raw);

        const code = raw
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, "");
        if (code.length !== 11) {
          return json(
            { error: "invalid_format", message: "Expected an 11-character postcode." },
            400,
          );
        }

        // 2. The free-check limit
        const limited = process.env["DEMO_UNLIMITED"] !== "true";
        const id = visitorId(request);
        const current = currentUsage(id);
        if (limited && current.count >= FREE_LIMIT) {
          return json(
            { error: "limit_reached", message: "Free checks used up. Sign up to continue." },
            429,
          );
        }

        // 3. The API expects hyphens, e.g. EK-01-A03-FK-01
        const hyphenated = [
          code.slice(0, 2),
          code.slice(2, 4),
          code.slice(4, 7),
          code.slice(7, 9),
          code.slice(9),
        ].join("-");

        const base = process.env["POSTCODE_API_BASE"];
        const key = process.env["POSTCODE_API_KEY"];
        if (!base || !key) {
          console.error("[Adrex] POSTCODE_API_BASE or POSTCODE_API_KEY is not set");
          return unavailable();
        }

        // 4. Ask the real postcode API (GET {base}/v1/lookup, key in the X-API-Key header)
        let upstream: Response;
        try {
          upstream = await fetch(lookupUrl(base, hyphenated), {
            headers: { "X-API-Key": key },
            signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
          });
        } catch (err) {
          console.error("[Adrex] postcode API request failed:", err);
          return unavailable();
        }

        // 5. Read the answer
        const body = await upstream.json().catch(() => null);
        let lookup = upstream.ok ? parseLookup(body) : null;

        if (!upstream.ok) {
          const reason = errorCode(body);
          const unknownCode = upstream.status === 404 && /not_?found/i.test(reason ?? "");
          if (!unknownCode) {
            // 401 bad key, 402 no credits, 403 missing scope, 429 rate limit, 5xx ...
            console.error("[Adrex] postcode API returned HTTP", upstream.status, reason ?? "");
            return unavailable();
          }
          lookup = { valid: false };
        }
        if (!lookup) {
          console.error("[Adrex] postcode API sent an unexpected response");
          return unavailable();
        }

        // 6. Only a real answer uses up a free check.
        if (limited) usage.set(id, { count: current.count + 1, since: current.since });

        if (!lookup.valid || !lookup.place) return json({ valid: false, postcode: code });
        return json({ valid: true, postcode: code, ...lookup.place });
      },
    },
  },
});
