/**
 * Optional free Cloudflare Worker CORS proxy for GitHub Pages.
 * Allows instant 3D .glb previews/downloads and lossless stamp PNG exports.
 *
 * Deploy at https://workers.cloudflare.com, then paste:
 *   https://<your-worker>.<your-subdomain>.workers.dev/?url=
 * into "⚙ Proxy Settings" inside the unlocked app.
 */

const ALLOWED_PREFIXES = [
  "https://shellshock.io/rust/assets/items/",
  "https://shellshock.io/rust/assets/models/",
  "https://shellshock.io/img/stamps/",
];

export default {
  async fetch(request) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, OPTIONS",
          "Access-Control-Allow-Headers": "*",
        },
      });
    }

    const reqUrl = new URL(request.url);
    const target = reqUrl.searchParams.get("url") || "";
    if (!ALLOWED_PREFIXES.some((p) => target.startsWith(p))) {
      return new Response("Forbidden target URL", { status: 403 });
    }

    const upstream = await fetch(target, {
      headers: { "User-Agent": "ShellShockWikiLookup-Worker/2.0" },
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
