/**
 * AES-256-GCM + PBKDF2-HMAC-SHA256 (600,000 iterations) encryption utilities.
 * Compatible with browser Web Crypto API (crypto.subtle).
 * Zero external dependencies — Node.js 18+.
 */

import crypto from "node:crypto";

export const PBKDF2_ITERATIONS = 600_000;
export const KEY_LEN = 32; // 256 bits
export const SALT_LEN = 16;
export const IV_LEN = 12;

/**
 * Encrypts a UTF-8 string into a JSON-serializable envelope using AES-256-GCM.
 */
export function encryptString(plaintext, password) {
  if (!password || typeof password !== "string") {
    throw new Error("A non-empty encryption password is required.");
  }
  const salt = crypto.randomBytes(SALT_LEN);
  const iv = crypto.randomBytes(IV_LEN);
  const key = crypto.pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, KEY_LEN, "sha256");

  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  // Web Crypto API expects ciphertext || authTag concatenated
  const combined = Buffer.concat([ciphertext, authTag]);

  return {
    v: 1,
    alg: "AES-256-GCM",
    kdf: "PBKDF2-HMAC-SHA256",
    iter: PBKDF2_ITERATIONS,
    salt: salt.toString("base64"),
    iv: iv.toString("base64"),
    data: combined.toString("base64"),
  };
}

/**
 * Decrypts an envelope produced by encryptString back to a UTF-8 string.
 */
export function decryptString(envelope, password) {
  const salt = Buffer.from(envelope.salt, "base64");
  const iv = Buffer.from(envelope.iv, "base64");
  const combined = Buffer.from(envelope.data, "base64");
  const iter = Number(envelope.iter) || PBKDF2_ITERATIONS;

  const authTag = combined.subarray(combined.length - 16);
  const ciphertext = combined.subarray(0, combined.length - 16);

  const key = crypto.pbkdf2Sync(password, salt, iter, KEY_LEN, "sha256");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);

  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plain.toString("utf8");
}
