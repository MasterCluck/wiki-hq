import { WORKER_PROXY_URL } from "./config.js";

const SESSION_KEY = "ss_wiki_staff_session_v1";

const lockScreen = document.getElementById("lockScreen");
const appRoot = document.getElementById("appRoot");
const unlockForm = document.getElementById("unlockForm");
const passwordInput = document.getElementById("passwordInput");
const togglePwdBtn = document.getElementById("togglePwdBtn");
const rememberTabCheck = document.getElementById("rememberTabCheck");
const unlockBtn = document.getElementById("unlockBtn");
const lockError = document.getElementById("lockError");

let failedAttempts = 0;

function b64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

async function decryptEnvelope(envelope, password) {
  const enc = new TextEncoder();
  const salt = b64ToBytes(envelope.salt);
  const iv = b64ToBytes(envelope.iv);
  const combined = b64ToBytes(envelope.data);
  const iterations = Number(envelope.iter) || 600_000;

  const baseKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"]
  );

  const aesKey = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"]
  );

  const plainBuf = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    aesKey,
    combined
  );

  return new TextDecoder().decode(plainBuf);
}

async function fetchJson(url) {
  const res = await fetch(`${url}?t=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to load ${url} (HTTP ${res.status})`);
  return res.json();
}

function showError(msg) {
  lockError.textContent = msg;
  lockError.classList.remove("hidden");
}

function clearError() {
  lockError.textContent = "";
  lockError.classList.add("hidden");
}

async function attemptUnlock(password, saveToSession) {
  clearError();
  unlockBtn.disabled = true;
  unlockBtn.textContent = "Unlocking…";

  try {
    const [appEnv, catalogEnv] = await Promise.all([
      fetchJson("data/app.enc.json"),
      fetchJson("data/catalog.enc.json"),
    ]);

    const appBundle = JSON.parse(await decryptEnvelope(appEnv, password));
    const catalogBundle = JSON.parse(await decryptEnvelope(catalogEnv, password));

    if (saveToSession) {
      sessionStorage.setItem(SESSION_KEY, password);
    } else {
      sessionStorage.removeItem(SESSION_KEY);
    }

    appRoot.innerHTML = appBundle.html;
    lockScreen.classList.add("hidden");
    appRoot.classList.remove("hidden");

    window.__SS_VAULT__ = {
      catalog: catalogBundle,
      defaultWorkerProxy: (WORKER_PROXY_URL || "").trim(),
      reloadCatalog: async () => {
        const freshEnv = await fetchJson("data/catalog.enc.json");
        return JSON.parse(await decryptEnvelope(freshEnv, password));
      },
      lock: () => {
        sessionStorage.removeItem(SESSION_KEY);
        delete window.__SS_VAULT__;
        window.location.reload();
      },
    };

    const blob = new Blob([appBundle.js], { type: "text/javascript" });
    const blobUrl = URL.createObjectURL(blob);
    try {
      await import(blobUrl);
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
  } catch (err) {
    sessionStorage.removeItem(SESSION_KEY);
    failedAttempts++;
    const delayMs = Math.min(1000 * 2 ** (failedAttempts - 1), 15000);
    const isAuthErr = err?.name === "OperationError";
    showError(
      isAuthErr
        ? `Incorrect password. Try again in ${Math.round(delayMs / 1000)}s.`
        : `Could not open: ${err?.message || err}`
    );
    await new Promise((r) => setTimeout(r, delayMs));
    unlockBtn.disabled = false;
    unlockBtn.textContent = "Unlock";
    passwordInput.focus();
    passwordInput.select();
  }
}

togglePwdBtn.addEventListener("click", () => {
  const isPwd = passwordInput.type === "password";
  passwordInput.type = isPwd ? "text" : "password";
  togglePwdBtn.textContent = isPwd ? "🙈" : "👁";
});

unlockForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const pwd = passwordInput.value;
  if (!pwd) return;
  attemptUnlock(pwd, rememberTabCheck.checked);
});

const saved = sessionStorage.getItem(SESSION_KEY);
if (saved) {
  passwordInput.value = saved;
  attemptUnlock(saved, true);
}
