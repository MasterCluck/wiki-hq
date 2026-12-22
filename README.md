# Shell Shockers Wiki Staff — Item Lookup

A password-protected item lookup and high-quality asset downloader built for the **Shell Shockers Wiki**, automatically synced from `https://shellshock.io/js/shellshock.js`.

## Features

- **Instant Search & Filtering**: Search by item name, ID, `meshName`, category, SKU, or tag across all 2,041+ items.
- **Automatic Grid Previews**: Stamps and 3D items automatically render thumbnails as you scroll.
- **Ultra-HQ Clicked Viewer & Downloads**:
  - **3D Items (Guns, Hats, Grenades, Melee)**: Interactive studio 3D viewer, **Ultra-HQ PNG (2048×2048 transparent)** export, and original **`.GLB`** download.
  - **Stamps (2D)**: **HQ PNG (512×512)** multi-step upscaled transparent PNG, **Wiki PNG (250×250)** matching the in-game canvas framing, and **Original `.WebP`**.
- **Auto-Updates**: GitHub Actions checks `shellshock.js` every 6 hours and updates the catalog automatically.

## Setup on GitHub Pages

1. Upload all files in this folder to your GitHub repository (including `.github/workflows/sync-catalog.yml`).
2. **Enable GitHub Pages**: Go to **Settings → Pages**, set **Source** to **Deploy from a branch** (`main`, `/ (root)`), and save.
3. **Enable 6-Hour Auto-Updates**:
   - Go to **Settings → Secrets and variables → Actions → New repository secret**.
   - Name: `CATALOG_PASSWORD` — Value: your staff password.
   - Go to **Settings → Actions → General → Workflow permissions** and select **Read and write permissions**.

## Cloudflare Worker Setup (Enables 3D Previews & HQ Downloads on GitHub Pages)

1. Go to [dash.cloudflare.com](https://dash.cloudflare.com/) (free account) → **Workers & Pages** → **Create** → **Create Worker**.
2. Name it (e.g. `shellshock-wiki-proxy`) and click **Deploy**.
3. Click **Edit code**, replace everything with the contents of `cloudflare-worker/worker.js`, and click **Deploy**.
4. Copy your Worker URL (e.g. `https://shellshock-wiki-proxy.yourname.workers.dev`).
5. Open `config.js` in your GitHub repo, paste the URL into `WORKER_PROXY_URL`, and commit:
   ```js
   export const WORKER_PROXY_URL = "https://shellshock-wiki-proxy.yourname.workers.dev";
   ```
   Once committed, automatic 3D previews and one-click `.GLB` / PNG downloads work for all Wiki Staff automatically.

## Changing the Password

```bash
OLD_PASSWORD="old" NEW_PASSWORD="new" node scripts/rotate_password.mjs
```

Then update the `CATALOG_PASSWORD` secret in GitHub Actions and push the updated `data/*.enc.json` files.
