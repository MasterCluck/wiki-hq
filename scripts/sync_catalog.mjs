#!/usr/bin/env node
/**
 * Syncs the Shell Shockers item catalog, live maps, mirror domains,
 * asset manifest hashes, custom item sound timestamps, and pre-matched
 * inventory angle/lighting presets, then encrypts into data/catalog.enc.json.
 *
 * Zero external dependencies — requires Node.js 18+.
 * Usage: CATALOG_PASSWORD="your-password" node scripts/sync_catalog.mjs
 */

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { encryptString, decryptString } from "./crypto_util.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT_DIR, "data");

const SHELLSHOCK_JS_URL = "https://shellshock.io/js/shellshock.js";
const MANIFEST_URL = "https://shellshock.io/rust/assets/manifest.json";
const SOUNDS_JSON_URL = "https://shellshock.io/sound/sounds.json";
const PROXY_LIST_URL = "https://shellshock.io/unblocked/json/proxy-list.json";
const PRESETS_URL = "https://raw.githubusercontent.com/Buckdude/user-ids/refs/heads/main/skin";
const USER_AGENT =
  process.env.SYNC_USER_AGENT ||
  "Mozilla/5.0 (compatible; Google-Agent; +https://developers.google.com/crawling/docs/crawlers-fetchers/google-agent)";

const PRESET_FIELDS = [
  "alpha",
  "beta",
  "roll",
  "zoom",
  "panX",
  "panY",
  "brightness",
  "sunYaw",
  "sunElevation",
  "sunPower",
  "fillPower",
  "rimPower",
];

const CLASS_NAMES = {
  0: "Soldier",
  1: "Scrambler",
  2: "Free Ranger",
  3: "Eggsploder",
  4: "Whipper",
  5: "Crackshot",
  6: "Tri-Hard",
};

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return res.text();
}

function sanitizePresets(rawText) {
  const data = JSON.parse(rawText);
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  const result = {};
  for (const [mesh, view] of Object.entries(data)) {
    if (!/^[A-Za-z0-9_]+$/.test(mesh) || !view || typeof view !== "object" || Array.isArray(view)) {
      continue;
    }
    if (![view.alpha, view.beta, view.roll].every(Number.isFinite) || view.beta <= 0 || view.beta >= Math.PI) {
      continue;
    }
    const clean = {};
    for (const field of PRESET_FIELDS) {
      if (Object.hasOwn(view, field) && Number.isFinite(view[field])) {
        clean[field] = view[field];
      }
    }
    result[mesh] = clean;
  }
  return result;
}

function extractBalancedArray(js, startIndex) {
  let depth = 0;
  let inStr = null;
  let esc = false;
  for (let i = startIndex; i < js.length; i++) {
    const ch = js[i];
    if (inStr) {
      if (esc) {
        esc = false;
      } else if (ch === "\\") {
        esc = true;
      } else if (ch === inStr) {
        inStr = null;
      }
    } else {
      if (ch === '"' || ch === "'" || ch === "`") {
        inStr = ch;
      } else if (ch === "[") {
        depth++;
      } else if (ch === "]") {
        depth--;
        if (depth === 0) {
          return js.slice(startIndex, i + 1);
        }
      }
    }
  }
  return null;
}

function extractCatalogArraySource(js) {
  const anchorRegex = /\[\{id:\d+,name:"[^"]+",price:/g;
  let match;
  while ((match = anchorRegex.exec(js)) !== null) {
    const start = match.index;
    const sample = js.slice(start, start + 500);
    if (!sample.includes("item_type_id") || !sample.includes("item_data")) {
      continue;
    }
    const extracted = extractBalancedArray(js, start);
    if (extracted) return extracted;
  }
  throw new Error("Could not locate the item catalog array in shellshock.js");
}

function extractMapsFromJs(js) {
  const anchorRegex = /\[\{filename:"[A-Za-z0-9_-]+",hash:"[^"]+",name:"[^"]+",modes:\{/g;
  let match;
  while ((match = anchorRegex.exec(js)) !== null) {
    const extracted = extractBalancedArray(js, match.index);
    if (!extracted) continue;
    try {
      const rawMaps = vm.runInNewContext(`(${extracted})`, Object.create(null), {
        timeout: 3000,
      });
      if (Array.isArray(rawMaps) && rawMaps.length > 10) {
        return rawMaps
          .map((m) => ({
            filename: String(m.filename || ""),
            name: String(m.name || m.filename || ""),
            hash: m.hash ? String(m.hash) : null,
            availability: String(m.availability || "private"),
            numPlayers: m.numPlayers ? String(m.numPlayers) : null,
            modes: m.modes && typeof m.modes === "object"
              ? Object.entries(m.modes)
                  .filter(([, enabled]) => Boolean(enabled))
                  .map(([mode]) => mode)
              : [],
          }))
          .filter((m) => m.filename)
          .sort((a, b) => a.name.localeCompare(b.name));
      }
    } catch {
      // keep searching
    }
  }
  return [];
}

function resolveItemSounds(meshName, extraData, spritemap, lowerSpriteMap) {
  if (!spritemap || !lowerSpriteMap) return null;

  const lookup = (k) => {
    if (!k) return null;
    if (Object.hasOwn(spritemap, k)) return { key: k, ...spritemap[k] };
    const hit = lowerSpriteMap.get(String(k).toLowerCase());
    if (hit && Object.hasOwn(spritemap, hit)) return { key: hit, ...spritemap[hit] };
    return null;
  };

  const results = [];
  const seenKeys = new Set();
  const add = (entry, label, filename) => {
    if (!entry || seenKeys.has(entry.key)) return;
    if (!Number.isFinite(entry.start) || !Number.isFinite(entry.end) || entry.end <= entry.start) return;
    seenKeys.add(entry.key);
    results.push({
      key: entry.key,
      label,
      filename,
      start: entry.start,
      end: entry.end,
    });
  };

  const baseName = meshName || extraData?.sound || "sound";

  // 1. Explicit item_data.sound (used by many custom grenades & melees)
  if (typeof extraData?.sound === "string" && extraData.sound.trim()) {
    const s = extraData.sound.trim();
    const direct = lookup(s);
    if (direct) {
      add(direct, "Custom Sound", `${baseName}.mp3`);
    } else {
      const a = lookup(`${s}_a`);
      const b = lookup(`${s}_b`);
      if (a) add(a, "Sound A", `${baseName}_a.mp3`);
      if (b) add(b, "Sound B", `${baseName}_b.mp3`);
    }
  }

  // 2. Match by meshName in spritemap
  if (results.length === 0 && meshName) {
    const fire = lookup(`${meshName}_fire`);
    if (fire) {
      add(fire, "Fire Sound", `${meshName}.mp3`);
    } else {
      const direct = lookup(meshName);
      if (direct) {
        add(direct, "Custom Sound", `${meshName}.mp3`);
      } else {
        const a = lookup(`${meshName}_a`);
        const b = lookup(`${meshName}_b`);
        if (a) add(a, "Sound A", `${meshName}_a.mp3`);
        if (b) add(b, "Sound B", `${meshName}_b.mp3`);
      }
    }
  }

  return results.length > 0 ? results : null;
}

function normalizeItem(raw, manifestFiles, spritemap, lowerSpriteMap) {
  const data = raw.item_data && typeof raw.item_data === "object" ? raw.item_data : {};
  const meshName = typeof data.meshName === "string" ? data.meshName : null;
  const tags = Array.isArray(data.tags) ? data.tags.map(String) : [];
  const isStamp = raw.item_type_id === 2;

  let assetPath = null;
  let assetHash = null;
  let assetUrl = null;
  let imageUrl = null;

  if (isStamp) {
    assetPath = `img/stamps/stamp-${raw.id}.webp`;
    imageUrl = `https://shellshock.io/${assetPath}`;
    assetUrl = imageUrl;
  } else if (meshName) {
    const itemKey = `items/${meshName}.glb`;
    const modelKey = `models/${meshName}.glb`;
    if (manifestFiles[itemKey]) {
      assetPath = `rust/assets/${itemKey}`;
      assetHash = manifestFiles[itemKey];
    } else if (manifestFiles[modelKey]) {
      assetPath = `rust/assets/${modelKey}`;
      assetHash = manifestFiles[modelKey];
    } else {
      assetPath = `rust/assets/${itemKey}`;
    }
    assetUrl = `https://shellshock.io/${assetPath}${assetHash ? `?h=${assetHash}` : ""}`;
  }

  const classId =
    raw.exclusive_for_class !== null && raw.exclusive_for_class !== undefined
      ? Number(raw.exclusive_for_class)
      : null;

  const extraData = {};
  for (const [k, v] of Object.entries(data)) {
    if (k !== "meshName" && k !== "tags") {
      extraData[k] = v;
    }
  }

  const sounds = isStamp
    ? null
    : resolveItemSounds(meshName, extraData, spritemap, lowerSpriteMap);

  return {
    id: Number(raw.id),
    name: String(raw.name ?? ""),
    meshName,
    itemTypeId: Number(raw.item_type_id),
    itemTypeName: String(raw.item_type_name ?? ""),
    category: String(raw.category_name ?? ""),
    classId,
    className: classId !== null ? CLASS_NAMES[classId] ?? `Class ${classId}` : null,
    tags,
    price: typeof raw.price === "number" ? raw.price : null,
    unlock: raw.unlock ?? data.unlock ?? null,
    isAvailable: Boolean(raw.is_available),
    activeProduct: raw.activeProduct !== undefined ? Boolean(raw.activeProduct) : null,
    sku: Array.isArray(raw.sku) ? raw.sku : null,
    align: raw.align ?? null,
    extraData: Object.keys(extraData).length > 0 ? extraData : null,
    assetType: isStamp ? "stamp" : meshName ? "glb" : "none",
    assetPath,
    assetHash,
    assetUrl,
    imageUrl,
    sounds,
  };
}

async function main() {
  const password = process.env.CATALOG_PASSWORD;
  if (!password) {
    console.error("Error: CATALOG_PASSWORD environment variable is required to encrypt data/catalog.enc.json.");
    process.exit(1);
  }

  console.log(`Fetching ${SHELLSHOCK_JS_URL}...`);
  const jsSource = await fetchText(SHELLSHOCK_JS_URL);
  console.log(`Downloaded shellshock.js (${jsSource.length.toLocaleString()} bytes)`);

  let manifestFiles = {};
  let manifestVersion = null;
  try {
    console.log(`Fetching ${MANIFEST_URL}...`);
    const manifest = JSON.parse(await fetchText(MANIFEST_URL));
    manifestVersion = manifest.version ?? null;
    manifestFiles = manifest.files ?? {};
    console.log(`Loaded manifest v${manifestVersion} (${Object.keys(manifestFiles).length} assets)`);
  } catch (err) {
    console.warn(`Warning: could not fetch manifest.json (${err.message}); continuing without hashes.`);
  }

  let spritemap = null;
  let lowerSpriteMap = null;
  try {
    console.log(`Fetching ${SOUNDS_JSON_URL}...`);
    const soundsData = JSON.parse(await fetchText(SOUNDS_JSON_URL));
    spritemap = soundsData.spritemap || null;
    if (spritemap) {
      lowerSpriteMap = new Map(Object.keys(spritemap).map((k) => [k.toLowerCase(), k]));
      console.log(`Loaded sounds.json (${Object.keys(spritemap).length} audio sprites)`);
    }
  } catch (err) {
    console.warn(`Warning: could not fetch sounds.json (${err.message}); continuing without sound map.`);
  }

  let proxies = [];
  try {
    console.log(`Fetching ${PROXY_LIST_URL}...`);
    const rawProxies = JSON.parse(await fetchText(PROXY_LIST_URL));
    if (Array.isArray(rawProxies)) {
      proxies = [...new Set(rawProxies.map((d) => String(d).trim().toLowerCase()).filter((d) => d && d !== "shellshock.io"))].sort();
      console.log(`Loaded ${proxies.length} alternate mirror domains`);
    }
  } catch (err) {
    console.warn(`Warning: could not fetch proxy-list.json (${err.message}); continuing without live mirror list.`);
  }

  let presets = {};
  try {
    console.log(`Fetching matched angle presets from ${PRESETS_URL}...`);
    presets = sanitizePresets(await fetchText(PRESETS_URL));
    console.log(`Loaded ${Object.keys(presets).length} pre-matched mesh presets`);
  } catch (err) {
    console.warn(`Warning: could not fetch remote presets (${err.message}); continuing with defaults.`);
  }

  const arraySource = extractCatalogArraySource(jsSource);
  const rawItems = vm.runInNewContext(`(${arraySource})`, Object.create(null), {
    timeout: 5000,
  });

  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new Error("Extracted catalog is empty or not an array");
  }

  const items = rawItems
    .map((raw) => normalizeItem(raw, manifestFiles, spritemap, lowerSpriteMap))
    .sort((a, b) => a.id - b.id);

  const maps = extractMapsFromJs(jsSource);
  console.log(`Extracted ${maps.length} maps from shellshock.js.`);

  const itemsWithSounds = items.filter((it) => Array.isArray(it.sounds) && it.sounds.length > 0).length;
  console.log(`Matched custom sounds for ${itemsWithSounds} items.`);

  const byType = {};
  const byCategory = {};
  const byUnlock = {};
  for (const item of items) {
    byType[item.itemTypeName] = (byType[item.itemTypeName] || 0) + 1;
    byCategory[item.category] = (byCategory[item.category] || 0) + 1;
    const u = item.unlock || "unknown";
    byUnlock[u] = (byUnlock[u] || 0) + 1;
  }

  const outPath = path.join(DATA_DIR, "catalog.enc.json");

  if (fs.existsSync(outPath)) {
    try {
      const existingEnv = JSON.parse(fs.readFileSync(outPath, "utf8"));
      const existingPayload = JSON.parse(decryptString(existingEnv, password));
      const sameItems = JSON.stringify(existingPayload.items) === JSON.stringify(items);
      const samePresets = JSON.stringify(existingPayload.presets || {}) === JSON.stringify(presets);
      const sameMaps = JSON.stringify(existingPayload.maps || []) === JSON.stringify(maps);
      const sameProxies = JSON.stringify(existingPayload.proxies || []) === JSON.stringify(proxies);
      const botPath = path.join(DATA_DIR, "items-bot.json");
      if (sameItems && samePresets && sameMaps && sameProxies && fs.existsSync(botPath)) {
        console.log(`Catalog, maps & mirrors unchanged (${items.length} items, ${maps.length} maps, ${proxies.length} mirrors). Skipping.`);
        return;
      }
    } catch {
      // Different password or format — proceed
    }
  }

  const payload = {
    meta: {
      syncedAt: new Date().toISOString(),
      sourceUrl: SHELLSHOCK_JS_URL,
      manifestUrl: MANIFEST_URL,
      manifestVersion,
      totalItems: items.length,
      totalMaps: maps.length,
      totalProxies: proxies.length,
      presetCount: Object.keys(presets).length,
      itemsWithSounds,
      countsByType: byType,
      countsByCategory: byCategory,
      countsByUnlock: byUnlock,
    },
    presets,
    maps,
    proxies,
    items,
  };

  const encrypted = encryptString(JSON.stringify(payload), password);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(encrypted, null, 2) + "\n", "utf8");

  // Also write lightweight public item-only JSON for the Shell Wiki Discord Bot (/item command)
  const botPayload = {
    syncedAt: payload.meta.syncedAt,
    items: items.map((it) => ({
      id: it.id,
      name: it.name,
      category: it.category,
      itemTypeName: it.itemTypeName,
      price: it.price,
      unlock: it.unlock,
      isAvailable: it.isAvailable,
      meshName: it.meshName,
      imageUrl: it.imageUrl,
    })),
  };
  fs.writeFileSync(path.join(DATA_DIR, "items-bot.json"), JSON.stringify(botPayload) + "\n", "utf8");
  console.log(`Encrypted ${items.length} items, ${maps.length} maps, ${proxies.length} mirrors -> data/catalog.enc.json + data/items-bot.json`);
}

main().catch((err) => {
  console.error("Sync failed:", err);
  process.exit(1);
});
