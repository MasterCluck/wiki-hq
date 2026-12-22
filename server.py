#!/usr/bin/env python3
"""
Optional local dev server (zero external dependencies, Python 3.8+).
Serves the encrypted static site plus:
  - GET  /api/health          -> confirms local proxy is active
  - GET  /api/asset?path=...  -> proxies shellshock.io .glb & stamp .webp without CORS issues
  - POST /api/refresh         -> runs scripts/sync_catalog.mjs (requires CATALOG_PASSWORD env var)

Usage: CATALOG_PASSWORD="your-password" python3 server.py [port]
"""

import http.server
import json
import os
import re
import subprocess
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
ALLOWED_ASSET_RE = re.compile(r"^(rust/assets/(items|models)/[A-Za-z0-9_]+\.glb|img/stamps/stamp-\d+\.webp)$")
USER_AGENT = "Mozilla/5.0 (compatible; ShellShockWikiLookup/2.0)"


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def send_json(self, code, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/health":
            return self.send_json(200, {"ok": True})

        if parsed.path == "/api/asset":
            qs = urllib.parse.parse_qs(parsed.query)
            asset_path = (qs.get("path") or [""])[0]
            asset_hash = (qs.get("h") or [""])[0]
            if not ALLOWED_ASSET_RE.match(asset_path):
                return self.send_json(400, {"error": "Invalid asset path"})

            target = f"https://shellshock.io/{asset_path}"
            if asset_hash and re.match(r"^[0-9a-f]{6,16}$", asset_hash):
                target += f"?h={asset_hash}"

            try:
                req = urllib.request.Request(target, headers={"User-Agent": USER_AGENT})
                with urllib.request.urlopen(req, timeout=20) as resp:
                    data = resp.read()
                    ct = resp.headers.get("Content-Type") or "application/octet-stream"
                self.send_response(200)
                self.send_header("Content-Type", ct)
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "public, max-age=86400")
                self.end_headers()
                self.wfile.write(data)
            except Exception as exc:
                self.send_json(502, {"error": str(exc)})
            return

        return super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/refresh":
            if not os.environ.get("CATALOG_PASSWORD"):
                return self.send_json(400, {"error": "Start server.py with CATALOG_PASSWORD set to enable live sync."})
            try:
                proc = subprocess.run(
                    ["node", str(ROOT / "scripts" / "sync_catalog.mjs")],
                    cwd=str(ROOT),
                    capture_output=True,
                    text=True,
                    timeout=60,
                )
                if proc.returncode != 0:
                    return self.send_json(500, {"error": proc.stderr.strip() or proc.stdout.strip()})
                return self.send_json(200, {"ok": True})
            except Exception as exc:
                return self.send_json(500, {"error": str(exc)})

        return self.send_json(404, {"error": "Not found"})


if __name__ == "__main__":
    os.chdir(ROOT)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"Shell Shockers Wiki Item Lookup running at http://localhost:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
