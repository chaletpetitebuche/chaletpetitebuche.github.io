import { parseICalRanges, parseICalEvents, buildAnonymousFeed } from "./ical";

interface Env {
  AIRBNB_FEED_URL: string;
  GOOGLE_CAL_FEED_URL: string;
}

const ALLOWED_ORIGINS = [
  "https://chaletpetitebuche.com",
  "http://localhost:8000",
  "http://localhost:9000",
  "http://localhost:8787",
];

const CACHE_TTL_SECONDS = 900; // 15 minutes

function corsHeaders(origin: string): Record<string, string> {
  if (!ALLOWED_ORIGINS.includes(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function errorResponse(message: string, status: number, origin: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...corsHeaders(origin),
    },
  });
}

async function fetchBothFeeds(env: Env): Promise<[string, string]> {
  const [airbnbRes, googleRes] = await Promise.all([
    fetch(env.AIRBNB_FEED_URL, { headers: { "User-Agent": "ChaletAvailability/1.0" } }),
    fetch(env.GOOGLE_CAL_FEED_URL, { headers: { "User-Agent": "ChaletAvailability/1.0" } }),
  ]);
  if (!airbnbRes.ok) throw new Error(`Airbnb feed returned HTTP ${airbnbRes.status}`);
  if (!googleRes.ok) throw new Error(`Google Calendar feed returned HTTP ${googleRes.status}`);
  return Promise.all([airbnbRes.text(), googleRes.text()]);
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const origin = request.headers.get("Origin") ?? "";
    const { pathname } = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (request.method !== "GET") {
      return errorResponse("Method not allowed", 405, origin);
    }

    // ── /feed.ics — merged anonymised ICS ────────────────────────────────────
    if (pathname === "/feed.ics") {
      let icals: [string, string];
      try {
        icals = await fetchBothFeeds(env);
      } catch {
        return new Response("Unable to fetch availability feeds", { status: 503 });
      }

      // Airbnb wins on duplicates. Dedup by start date only: a single cabin
      // can't have two check-ins on the same day.
      const airbnbEvents = parseICalEvents(icals[0]);
      const airbnbStartKeys = new Set(airbnbEvents.map(e => e.start));
      const googleEvents = parseICalEvents(icals[1]).filter(e => !airbnbStartKeys.has(e.start));

      const monthAgo = new Date();
      monthAgo.setDate(monthAgo.getDate() - 30);
      const cutoff = monthAgo.toISOString().slice(0, 10);
      const events = [...airbnbEvents, ...googleEvents].filter(e => e.end > cutoff);
      const body = buildAnonymousFeed(events);

      return new Response(body, {
        status: 200,
        headers: {
          "Content-Type": "text/calendar; charset=utf-8",
          "Cache-Control": "no-store",
          "Content-Disposition": "attachment; filename=availability.ics",
        },
      });
    }

    // ── / — merged unavailable ranges as JSON ────────────────────────────────
    if (pathname !== "/" && pathname !== "") {
      return errorResponse("Not found", 404, origin);
    }

    const cache = caches.default;
    const cacheKey = new Request("https://chalet-availability-cache/unavailable");
    const cached = await cache.match(cacheKey);
    if (cached) {
      const headers = new Headers(cached.headers);
      Object.entries(corsHeaders(origin)).forEach(([k, v]) => headers.set(k, v));
      return new Response(cached.body, { headers });
    }

    let icals: [string, string];
    try {
      icals = await fetchBothFeeds(env);
    } catch {
      return errorResponse("Unable to fetch availability", 503, origin);
    }

    const today = new Date().toISOString().slice(0, 10);
    const seen = new Set<string>();
    const unavailable = [
      ...parseICalRanges(icals[0]),
      ...parseICalRanges(icals[1]),
    ].filter(r => {
      if (r.end <= today) return false;
      const key = `${r.start}/${r.end}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const body = JSON.stringify({ unavailable });

    // Store in caches.default without Cache-Control: public so the CDN edge
    // never intercepts subsequent requests before the Worker runs.
    ctx.waitUntil(cache.put(cacheKey, new Response(body, {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": `max-age=${CACHE_TTL_SECONDS}`,
      },
    })));

    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        ...corsHeaders(origin),
      },
    });
  },
};
