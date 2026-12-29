import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mockCacheMatch = vi.fn();
const mockCachePut = vi.fn();

vi.stubGlobal("caches", {
  default: { match: mockCacheMatch, put: mockCachePut },
});

import worker from "./index";

const env = { AIRBNB_FEED_URL: "https://example.com/feed.ics" };
const ctx = { waitUntil: vi.fn() } as unknown as ExecutionContext;

function makeRequest(origin = "https://chaletpetitebuche.com") {
  return new Request("https://chalet-availability/", {
    headers: { Origin: origin },
  });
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

describe("feed unavailable", () => {
  it("returns 503 when the network request fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Network error")));

    const res = await worker.fetch(makeRequest(), env, ctx);

    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: string };
    expect(body).toHaveProperty("error");
  });

  it("returns 503 when the feed responds with a non-2xx status", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("Not found", { status: 404 }))
    );

    const res = await worker.fetch(makeRequest(), env, ctx);

    expect(res.status).toBe(503);
  });

  it("sets CORS header on error responses for allowed origins", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("fail")));

    const res = await worker.fetch(makeRequest(), env, ctx);

    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://chaletpetitebuche.com"
    );
  });

  it("omits CORS header for disallowed origins", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("fail")));

    const res = await worker.fetch(makeRequest("https://evil.com"), env, ctx);

    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});

describe("successful response", () => {
  const feedIcal = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "DTSTART;VALUE=DATE:20250101",
    "DTEND;VALUE=DATE:20250105",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  it("returns unavailable ranges parsed from the feed", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(feedIcal, { status: 200 }))
    );

    const res = await worker.fetch(makeRequest(), env, ctx);

    expect(res.status).toBe(200);
    const body = (await res.json()) as { unavailable: { start: string; end: string }[] };
    expect(body.unavailable).toEqual([{ start: "2025-01-01", end: "2025-01-05" }]);
  });
});
