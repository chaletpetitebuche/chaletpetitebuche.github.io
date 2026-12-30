import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mockCacheMatch = vi.fn();
const mockCachePut = vi.fn();

vi.stubGlobal("caches", {
  default: { match: mockCacheMatch, put: mockCachePut },
});

import worker from "./index";

const env = {
  AIRBNB_FEED_URL: "https://example.com/airbnb.ics",
  GOOGLE_CAL_FEED_URL: "https://example.com/google.ics",
};
const ctx = { waitUntil: vi.fn() } as unknown as ExecutionContext;

function makeRequest(path = "/", origin = "https://chaletpetitebuche.com") {
  return new Request(`https://chalet-availability${path}`, {
    headers: { Origin: origin },
  });
}

// Use far-future dates so the filter never drops them.
const airbnbIcal = [
  "BEGIN:VCALENDAR",
  "BEGIN:VEVENT",
  "UID:airbnb-1",
  "DTSTART;VALUE=DATE:20990101",
  "DTEND;VALUE=DATE:20990105",
  "SUMMARY:Reserved",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

const googleIcal = [
  "BEGIN:VCALENDAR",
  "BEGIN:VEVENT",
  "UID:google-1",
  "DTSTART;VALUE=DATE:20990110",
  "DTEND;VALUE=DATE:20990115",
  "SUMMARY:Direct booking",
  "DESCRIPTION:Note (deposit paid)",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

// Return a fresh Response each call — a Response body can only be read once.
function stubBothFeeds() {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation((url: string) => {
      if (url === env.AIRBNB_FEED_URL) return Promise.resolve(new Response(airbnbIcal, { status: 200 }));
      if (url === env.GOOGLE_CAL_FEED_URL) return Promise.resolve(new Response(googleIcal, { status: 200 }));
      return Promise.reject(new Error("Unexpected URL"));
    })
  );
}

function stubSameIcalBothFeeds(ical: string) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation(() => Promise.resolve(new Response(ical, { status: 200 })))
  );
}

beforeEach(() => {
  mockCacheMatch.mockResolvedValue(null);
  mockCachePut.mockResolvedValue(undefined);
  vi.clearAllMocks();
  mockCacheMatch.mockResolvedValue(null);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.stubGlobal("caches", {
    default: { match: mockCacheMatch, put: mockCachePut },
  });
});

// ── feed unavailable ──────────────────────────────────────────────────────────

describe("feed unavailable", () => {
  it("returns 503 when both feeds fail", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Network error")));

    const res = await worker.fetch(makeRequest(), env, ctx);
    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: string };
    expect(body).toHaveProperty("error");
  });

  it("returns 503 when Airbnb feed responds with non-2xx", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) => {
        if (url === env.AIRBNB_FEED_URL) return Promise.resolve(new Response("Not found", { status: 404 }));
        return Promise.resolve(new Response(googleIcal, { status: 200 }));
      })
    );

    const res = await worker.fetch(makeRequest(), env, ctx);
    expect(res.status).toBe(503);
  });

  it("returns 503 when Google feed responds with non-2xx", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) => {
        if (url === env.GOOGLE_CAL_FEED_URL) return Promise.resolve(new Response("Not found", { status: 404 }));
        return Promise.resolve(new Response(airbnbIcal, { status: 200 }));
      })
    );

    const res = await worker.fetch(makeRequest(), env, ctx);
    expect(res.status).toBe(503);
  });

  it("sets CORS header on error responses for allowed origins", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("fail")));

    const res = await worker.fetch(makeRequest(), env, ctx);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://chaletpetitebuche.com");
  });

  it("omits CORS header for disallowed origins", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("fail")));

    const res = await worker.fetch(makeRequest("/", "https://evil.com"), env, ctx);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});

// ── JSON / endpoint ───────────────────────────────────────────────────────────

describe("GET / — unavailable JSON", () => {
  it("returns merged unavailable ranges from both feeds", async () => {
    stubBothFeeds();

    const res = await worker.fetch(makeRequest(), env, ctx);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { unavailable: { start: string; end: string }[] };
    expect(body.unavailable).toHaveLength(2);
    expect(body.unavailable).toContainEqual({ start: "2099-01-01", end: "2099-01-05" });
    expect(body.unavailable).toContainEqual({ start: "2099-01-10", end: "2099-01-15" });
  });

  it("filters out past bookings", async () => {
    const pastIcal = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:past-1",
      "DTSTART;VALUE=DATE:20200101",
      "DTEND;VALUE=DATE:20200105",
      "SUMMARY:Reserved",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    stubSameIcalBothFeeds(pastIcal);

    const res = await worker.fetch(makeRequest(), env, ctx);
    const body = (await res.json()) as { unavailable: unknown[] };
    expect(body.unavailable).toHaveLength(0);
  });

  it("deduplicates ranges with the same start and end from both feeds", async () => {
    const dupIcal = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:dup-1",
      "DTSTART;VALUE=DATE:20990101",
      "DTEND;VALUE=DATE:20990105",
      "SUMMARY:Reserved",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    stubSameIcalBothFeeds(dupIcal);

    const res = await worker.fetch(makeRequest(), env, ctx);
    const body = (await res.json()) as { unavailable: unknown[] };
    expect(body.unavailable).toHaveLength(1);
  });

  it("returns 404 for unknown paths", async () => {
    const res = await worker.fetch(makeRequest("/unknown"), env, ctx);
    expect(res.status).toBe(404);
  });
});

// ── /feed.ics endpoint ────────────────────────────────────────────────────────

describe("GET /feed.ics — anonymised ICS", () => {
  it("returns text/calendar content type", async () => {
    stubBothFeeds();

    const res = await worker.fetch(makeRequest("/feed.ics"), env, ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/calendar");
  });

  it("contains both events with SUMMARY:Réservé", async () => {
    stubBothFeeds();

    const res = await worker.fetch(makeRequest("/feed.ics"), env, ctx);
    const body = await res.text();
    expect(body).toContain("BEGIN:VEVENT");
    expect(body).toContain("SUMMARY:Réservé");
    expect(body).not.toContain("SUMMARY:Reserved");
    expect(body).not.toContain("SUMMARY:Direct booking");
    expect(body).toContain("DTSTART;VALUE=DATE:20990101");
    expect(body).toContain("DTSTART;VALUE=DATE:20990110");
  });

  it("preserves DESCRIPTION including parentheses", async () => {
    stubBothFeeds();

    const res = await worker.fetch(makeRequest("/feed.ics"), env, ctx);
    const body = await res.text();
    expect(body).toContain("DESCRIPTION:Note (deposit paid)");
  });

  it("deduplicates by start date, Airbnb wins over Google Cal", async () => {
    const dupAirbnb = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:airbnb-dup",
      "DTSTART;VALUE=DATE:20990201",
      "DTEND;VALUE=DATE:20990205",
      "SUMMARY:Reserved (airbnb note)",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const dupGoogle = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:google-dup",
      "DTSTART;VALUE=DATE:20990201",
      "DTEND;VALUE=DATE:20990205",
      "SUMMARY:Direct booking (google note)",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) => {
        if (url === env.AIRBNB_FEED_URL) return Promise.resolve(new Response(dupAirbnb, { status: 200 }));
        return Promise.resolve(new Response(dupGoogle, { status: 200 }));
      })
    );

    const res = await worker.fetch(makeRequest("/feed.ics"), env, ctx);
    const body = await res.text();
    const eventCount = (body.match(/BEGIN:VEVENT/g) ?? []).length;
    expect(eventCount).toBe(1);
    expect(body).toContain("SUMMARY:Réservé (airbnb note)");
    expect(body).not.toContain("google note");
  });

  it("excludes events that ended more than 30 days ago", async () => {
    const oldIcal = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:old-1",
      "DTSTART;VALUE=DATE:20200101",
      "DTEND;VALUE=DATE:20200110",
      "SUMMARY:Old booking",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    stubSameIcalBothFeeds(oldIcal);

    const res = await worker.fetch(makeRequest("/feed.ics"), env, ctx);
    const body = await res.text();
    expect(body).not.toContain("BEGIN:VEVENT");
  });

  it("includes events that ended within the last 30 days", async () => {
    const recentEnd = new Date();
    recentEnd.setDate(recentEnd.getDate() - 10);
    const recentStart = new Date(recentEnd);
    recentStart.setDate(recentStart.getDate() - 3);
    const fmt = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");

    const recentIcal = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:recent-1",
      `DTSTART;VALUE=DATE:${fmt(recentStart)}`,
      `DTEND;VALUE=DATE:${fmt(recentEnd)}`,
      "SUMMARY:Recent booking",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    stubSameIcalBothFeeds(recentIcal);

    const res = await worker.fetch(makeRequest("/feed.ics"), env, ctx);
    const body = await res.text();
    expect(body).toContain("BEGIN:VEVENT");
  });

  it("deduplicates when start matches but end differs (start-only key)", async () => {
    const airbnbSameStart = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:airbnb-s",
      "DTSTART;VALUE=DATE:20990301",
      "DTEND;VALUE=DATE:20990305",
      "SUMMARY:Reserved",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const googleSameStart = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:google-s",
      "DTSTART;VALUE=DATE:20990301",
      "DTEND;VALUE=DATE:20990306",
      "SUMMARY:Direct booking (google wins)",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) => {
        if (url === env.AIRBNB_FEED_URL) return Promise.resolve(new Response(airbnbSameStart, { status: 200 }));
        return Promise.resolve(new Response(googleSameStart, { status: 200 }));
      })
    );

    const res = await worker.fetch(makeRequest("/feed.ics"), env, ctx);
    const body = await res.text();
    const eventCount = (body.match(/BEGIN:VEVENT/g) ?? []).length;
    expect(eventCount).toBe(1);
    expect(body).not.toContain("google wins");
    expect(body).toContain("UID:airbnb-s");
  });

  it("returns 503 when feeds fail", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("fail")));

    const res = await worker.fetch(makeRequest("/feed.ics"), env, ctx);
    expect(res.status).toBe(503);
  });
});
