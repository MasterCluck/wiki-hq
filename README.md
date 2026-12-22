# Shell Shockers Wiki — Encrypted Item Lookup

A password-locked, **AES-256-GCM** encrypted item lookup and high-quality asset downloader built for the **Shell Shockers Wiki**.

## Security Architecture

- **Zero plaintext in the repo**: Neither the password nor a password hash is stored anywhere in this repository.
- **Full payload encryption**: Both the entire web app (`data/app.enc.json`) and the 2,041-item database (`data/catalog.enc.json`) are encrypted with **AES-256-GCM** using a 256-bit key derived via **PBKDF2-HMAC-SHA256 (600,000 iterations)** and random 128-bit salts / 96-bit IVs.
- **In-memory decryption only**: Without the staff password, the browser cannot decrypt the UI or the catalog. Clicking **🔒 Lock** clears session state and reloads to the lock screen.

## Wiki Download Features

- **3D Items (Guns, Hats, Grenades, Melee)**:
  - **⬇ Download `.GLB`**: Downloads the exact unmodified original `.glb` file from `shellshock.io/rust/assets/items/<meshName>.glb`.
  - **⬇ HQ PNG (1024px)**: Renders the interactive 3D view at **1024×1024** with a transparent background for Wiki infoboxes.
- **Stamps (2D)**:
  - **⬇ Original `.WebP`**: Downloads the unmodified original `stamp-<id>.webp` directly from `shellshock.io/img/stamps/`.
  - **⬇ Lossless `.PNG`**: Exports the stamp at full native resolution as a lossless PNG ready for Wiki upload.

## Quick Setup on GitHub Pages

1. Create a GitHub repository and upload all files in this folder (including `.github/workflows/sync-catalog.yml`).
2. **Enable GitHub Pages**: Go to **Settings → Pages**, set **Source** to **Deploy from a branch** (`main`, `/ (root)`), and save.
3. **Enable Auto-Updating from `shellshock.js` (every 6 hours)**:
   - Go to **Settings → Secrets and variables → Actions → New repository secret**.
   - Name: `CATALOG_PASSWORD`
   - Value: your staff vault password
   - Go to **Settings → Actions → General → Workflow permissions** and select **Read and write permissions**.
   - The workflow `.github/workflows/sync-catalog.yml` will automatically check `https://shellshock.io/js/shellshock.js` every 6 hours (or anytime you click **Actions → Run workflow**) and re-encrypt `data/catalog.enc.json` when items change.

## Optional: Local Mode or Private Cloudflare Worker Proxy

- **Local mode**: Run `CATALOG_PASSWORD="your-password" python3 server.py` and open `http://localhost:8080` for zero-CORS `.glb`/stamp downloads and one-click live syncing.
- **GitHub Pages private proxy**: If public CORS relays are ever rate-limited, deploy `cloudflare-worker/worker.js` to Cloudflare Workers (free tier) and paste its URL into **⚙ Proxy Settings** inside the unlocked app.

## Rotating the Password Later

```bash
OLD_PASSWORD="old" NEW_PASSWORD="new" node scripts/rotate_password.mjs
```

Then update the `CATALOG_PASSWORD` secret in GitHub Actions and push the updated `data/*.enc.json` files.
