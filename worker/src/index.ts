import { parseICalRanges } from "./ical";

interface Env {
  AIRBNB_FEED_URL: string;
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

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const origin = request.headers.get("Origin") ?? "";

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (request.method !== "GET") {
      return errorResponse("Method not allowed", 405, origin);
    }

    // Serve from cache if available
    const cache = caches.default;
    const cacheKey = new Request("https://chalet-availability-cache/unavailable");
    const cached = await cache.match(cacheKey);
    if (cached) {
      const headers = new Headers(cached.headers);
      Object.entries(corsHeaders(origin)).forEach(([k, v]) => headers.set(k, v));
      return new Response(cached.body, { headers });
    }

    // Fetch the iCal feed
    let ical: string;
    try {
      const res = await fetch(env.AIRBNB_FEED_URL, {
        headers: { "User-Agent": "ChaletAvailability/1.0" },
      });
      if (!res.ok) throw new Error(`Feed returned HTTP ${res.status}`);
      ical = await res.text();
    } catch (err) {
      return errorResponse("Unable to fetch availability", 503, origin);
    }

    const unavailable = parseICalRanges(ical);
    const body = JSON.stringify({ unavailable });

    const response = new Response(body, {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": `public, max-age=${CACHE_TTL_SECONDS}`,
        ...corsHeaders(origin),
      },
    });

    ctx.waitUntil(cache.put(cacheKey, response.clone()));
    return response;
  },
};
