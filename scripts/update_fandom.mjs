#!/usr/bin/env node
/**
 * Automatically updates https://shellshockers.fandom.com/wiki/Data:ItemData.json
 * from the encrypted catalog (data/catalog.enc.json) using a Fandom BotPassword.
 *
 * Zero external dependencies — requires Node.js 18+ (Node 20 in GitHub Actions).
 *
 * Environment variables:
 *   CATALOG_PASSWORD      Required to decrypt data/catalog.enc.json
 *   FANDOM_BOT_USER       Your Fandom BotPassword username (e.g. "Account@BotName")
 *   FANDOM_BOT_PASSWORD   Your Fandom BotPassword secret
 *
 * Optional flags:
 *   --dry-run             Compare against live Data:ItemData.json without editing
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decryptString } from "./crypto_util.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const CATALOG_PATH = path.join(ROOT_DIR, "data", "catalog.enc.json");

const FANDOM_API = "https://shellshockers.fandom.com/api.php";
const FANDOM_RAW_URL = "https://shellshockers.fandom.com/wiki/Data:ItemData.json?action=raw";
const PAGE_TITLE = "Data:ItemData.json";
const USER_AGENT =
  "Mozilla/5.0 (compatible; Google-Agent; +https://developers.google.com/crawling/docs/crawlers-fetchers/google-agent)";

const isDryRun = process.argv.includes("--dry-run");

class CookieJar {
  constructor() {
    this.cookies = new Map();
  }
  storeFromResponse(res) {
    const setCookies =
      typeof res.headers.getSetCookie === "function"
        ? res.headers.getSetCookie()
        : (res.headers.get("set-cookie") || "")
            .split(/,(?=\s*[^;=,\s]+=)/)
            .filter(Boolean);
    for (const raw of setCookies) {
      const pair = raw.split(";")[0]?.trim();
      if (!pair) continue;
      const eq = pair.indexOf("=");
      if (eq === -1) continue;
      const name = pair.slice(0, eq).trim();
      const val = pair.slice(eq + 1).trim();
      if (!val || val === "deleted") {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, val);
      }
    }
  }
  header() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }
}

function buildItemDataJson(items) {
  const sorted = [...items].sort((a, b) => Number(a.id) - Number(b.id));
  const map = {};
  for (const item of sorted) {
    const key = String(item.name || "")
      .toLowerCase()
      .replace(/\s+/g, "");
    if (!key) continue;
    map[key] = String(item.id);
  }
  return { map, text: JSON.stringify(map, null, 2) };
}

function diffItemMaps(oldMap, newMap) {
  const added = [];
  const changed = [];
  for (const [k, v] of Object.entries(newMap)) {
    if (!Object.hasOwn(oldMap, k)) {
      added.push(`${k} (#${v})`);
    } else if (String(oldMap[k]) !== String(v)) {
      changed.push(`${k} (#${oldMap[k]} → #${v})`);
    }
  }
  const removed = [];
  for (const k of Object.keys(oldMap)) {
    if (!Object.hasOwn(newMap, k)) {
      removed.push(`${k} (#${oldMap[k]})`);
    }
  }
  return { added, changed, removed };
}

async function apiGet(jar, params) {
  const url = `${FANDOM_API}?${new URLSearchParams({ ...params, format: "json" })}`;
  const res = await fetch(url, {
    headers: {
      "User-Agent": USER_AGENT,
      ...(jar.cookies.size ? { Cookie: jar.header() } : {}),
    },
  });
  jar.storeFromResponse(res);
  if (!res.ok) throw new Error(`GET ${url} failed: HTTP ${res.status}`);
  return res.json();
}

async function apiPost(jar, params) {
  const body = new URLSearchParams({ ...params, format: "json" });
  const res = await fetch(FANDOM_API, {
    method: "POST",
    headers: {
      "User-Agent": USER_AGENT,
      "Content-Type": "application/x-www-form-urlencoded",
      ...(jar.cookies.size ? { Cookie: jar.header() } : {}),
    },
    body,
  });
  jar.storeFromResponse(res);
  if (!res.ok) throw new Error(`POST ${FANDOM_API} failed: HTTP ${res.status}`);
  return res.json();
}

async function main() {
  const catalogPassword = process.env.CATALOG_PASSWORD;
  if (!catalogPassword) {
    console.error("Error: CATALOG_PASSWORD environment variable is required.");
    process.exit(1);
  }

  const botUser = process.env.FANDOM_BOT_USER?.trim();
  const botPass = process.env.FANDOM_BOT_PASSWORD;

  if (!isDryRun && (!botUser || !botPass)) {
    console.log("Skipping Fandom update: FANDOM_BOT_USER or FANDOM_BOT_PASSWORD secret not configured.");
    return;
  }

  // 1. Decrypt local synced catalog
  const env = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));
  const catalog = JSON.parse(decryptString(env, catalogPassword));
  const { map: newMap, text: newText } = buildItemDataJson(catalog.items);
  console.log(`Built ItemData.json with ${Object.keys(newMap).length} entries from catalog.`);

  // 2. Fetch current live Data:ItemData.json
  const rawRes = await fetch(FANDOM_RAW_URL, {
    headers: { "User-Agent": USER_AGENT },
    cache: "no-store",
  });
  if (!rawRes.ok) {
    throw new Error(`Failed to fetch current ${PAGE_TITLE}: HTTP ${rawRes.status}`);
  }
  const oldText = await rawRes.text();
  const oldMap = JSON.parse(oldText);

  const { added, changed, removed } = diffItemMaps(oldMap, newMap);
  if (added.length === 0 && changed.length === 0 && removed.length === 0) {
    console.log(`${PAGE_TITLE} is already up to date (${Object.keys(oldMap).length} entries).`);
    return;
  }

  const parts = [];
  if (added.length) parts.push(`+${added.length} added`);
  if (changed.length) parts.push(`~${changed.length} updated`);
  if (removed.length) parts.push(`-${removed.length} removed`);
  const summary = `Auto-sync from shellshock.js (${parts.join(", ")})`;

  console.log(`Changes detected: ${summary}`);
  if (added.length) console.log("  Added:", added.slice(0, 10).join(", "));
  if (changed.length) console.log("  Changed:", changed.slice(0, 10).join(", "));
  if (removed.length) console.log("  Removed:", removed.slice(0, 10).join(", "));

  if (isDryRun) {
    console.log("Dry run complete — no edit submitted.");
    return;
  }

  // 3. Log in to Fandom via MediaWiki BotPassword API
  const jar = new CookieJar();
  const loginTokenRes = await apiGet(jar, {
    action: "query",
    meta: "tokens",
    type: "login",
  });
  const loginToken = loginTokenRes?.query?.tokens?.logintoken;
  if (!loginToken) {
    throw new Error("Could not obtain Fandom login token.");
  }

  const loginRes = await apiPost(jar, {
    action: "login",
    lgname: botUser,
    lgpassword: botPass,
    lgtoken: loginToken,
  });
  if (loginRes?.login?.result !== "Success") {
    throw new Error(`Fandom login failed: ${loginRes?.login?.result || JSON.stringify(loginRes)}`);
  }
  console.log(`Logged in to Fandom as ${loginRes.login.lgusername}.`);

  // 4. Get CSRF edit token
  const csrfRes = await apiGet(jar, {
    action: "query",
    meta: "tokens",
  });
  const csrfToken = csrfRes?.query?.tokens?.csrftoken;
  if (!csrfToken || csrfToken === "+\\") {
    throw new Error("Could not obtain valid Fandom CSRF token.");
  }

  // 5. Submit edit to Data:ItemData.json
  const editRes = await apiPost(jar, {
    action: "edit",
    title: PAGE_TITLE,
    text: newText,
    summary,
    bot: "1",
    contentmodel: "json",
    token: csrfToken,
  });

  if (editRes?.edit?.result !== "Success") {
    throw new Error(`Fandom edit failed: ${JSON.stringify(editRes)}`);
  }
  console.log(`Successfully updated ${PAGE_TITLE} (revid: ${editRes.edit.newrevid ?? "unchanged"}).`);
}

main().catch((err) => {
  console.error("Fandom auto-update failed:", err);
  process.exit(1);
});
