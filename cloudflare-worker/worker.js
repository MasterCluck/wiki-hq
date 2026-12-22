/**
 * Cloudflare Worker CORS proxy & live status checker for Shell Shockers Wiki Staff Hub.
 * - ?url=...    Proxies .glb models, stamp images, and /sound/ assets with CORS headers.
 * - ?status=... Checks whether shellshock.io, dev/staging, or a mirror domain is Live or Offline.
 */

const ALLOWED_PREFIXES = [
  "https://shellshock.io/rust/assets/items/",
  "https://shellshock.io/rust/assets/models/",
  "https://shellshock.io/img/stamps/",
  "https://shellshock.io/sound/",
];

const TEST_HOSTS = new Set(["dev.shellshock.io", "staging.shellshock.io"]);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Check-Auth",
};

function isSafeHttpsTarget(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    if (!h || h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return false;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(":")) return false;
    return h.includes(".");
  } catch {
    return false;
  }
}

async function handleStatusCheck(request, target) {
  if (!isSafeHttpsTarget(target)) {
    return new Response(JSON.stringify({ error: "Invalid target URL" }), {
      status: 400,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  const u = new URL(target);
  const start = Date.now();
  const baseHeaders = { "User-Agent": "ShellShockWikiLookup-Worker/2.2" };
  const checkAuth = request.headers.get("X-Check-Auth");

  const doHead = async (extraHeaders = {}) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5500);
    try {
      return await fetch(u.origin + "/", {
        method: "HEAD",
        redirect: "manual",
        headers: { ...baseHeaders, ...extraHeaders },
        signal: ctrl.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    let res = await doHead();
    let status = res.status;

    // If dev/staging returns 401 and caller provided staff Basic Auth, test if login opens it
    if (status === 401 && TEST_HOSTS.has(u.hostname.toLowerCase()) && checkAuth) {
      const authRes = await doHead({ Authorization: checkAuth });
      if (authRes.status >= 200 && authRes.status < 400) {
        status = authRes.status;
      }
    }

    const latencyMs = Date.now() - start;
    const isLive = status >= 200 && status < 400;
    const state = isLive ? "live" : "offline";
    const detail = isLive
      ? `HTTP ${status} (${latencyMs}ms)`
      : status === 401
      ? "Closed / password-locked (HTTP 401)"
      : `HTTP ${status}`;

    return new Response(
      JSON.stringify({ url: u.origin, status, state, label: isLive ? "Live" : "Offline", detail, latencyMs }),
      {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({
        url: u.origin,
        status: 0,
        state: "offline",
        label: "Offline",
        detail: err?.name === "AbortError" ? "Timed out" : "Unreachable",
        latencyMs: Date.now() - start,
      }),
      {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        },
      }
    );
  }
}

export default {
  async fetch(request) {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS_HEADERS });
    }

    const reqUrl = new URL(request.url);
    const statusTarget = reqUrl.searchParams.get("status");
    if (statusTarget) {
      return handleStatusCheck(request, statusTarget);
    }

    const target = reqUrl.searchParams.get("url") || "";
    if (!ALLOWED_PREFIXES.some((p) => target.startsWith(p))) {
      return new Response("Forbidden target URL", { status: 403, headers: CORS_HEADERS });
    }

    const upstream = await fetch(target, {
      headers: { "User-Agent": "ShellShockWikiLookup-Worker/2.2" },
    });

    const headers = new Headers(upstream.headers);
    headers.set("Access-Control-Allow-Origin", "*");
    headers.set("Cache-Control", "public, max-age=86400");

    return new Response(upstream.body, {
      status: upstream.status,
      headers,
    });
  },
};
