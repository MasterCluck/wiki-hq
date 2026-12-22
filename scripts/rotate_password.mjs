#!/usr/bin/env node
/**
 * Rotates the vault password for both data/app.enc.json and data/catalog.enc.json.
 * Usage: OLD_PASSWORD="..." NEW_PASSWORD="..." node scripts/rotate_password.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { encryptString, decryptString } from "./crypto_util.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, "..", "data");

const oldPwd = process.env.OLD_PASSWORD;
const newPwd = process.env.NEW_PASSWORD;

if (!oldPwd || !newPwd) {
  console.error("Usage: OLD_PASSWORD='...' NEW_PASSWORD='...' node scripts/rotate_password.mjs");
  process.exit(1);
}

for (const filename of ["app.enc.json", "catalog.enc.json"]) {
  const full = path.join(DATA_DIR, filename);
  const env = JSON.parse(fs.readFileSync(full, "utf8"));
  const plain = decryptString(env, oldPwd);
  const reEnc = encryptString(plain, newPwd);
  fs.writeFileSync(full, JSON.stringify(reEnc, null, 2) + "\n", "utf8");
  console.log(`Re-encrypted data/${filename}`);
}

console.log("Done. Remember to update the CATALOG_PASSWORD secret in GitHub Actions.");
