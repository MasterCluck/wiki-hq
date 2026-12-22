# Shell Shockers Wiki Staff — Item Lookup

A password-protected item lookup and high-quality asset downloader built for the **Shell Shockers Wiki**, automatically synced from `https://shellshock.io/js/shellshock.js`.

## Features

- **Instant Search & Filtering**: Search by item name, ID, `meshName`, category, SKU, or tag across all 2,041+ items.
- **In-Game Inventory Lighting & Pre-Matched Angles**: Renders 3D items with **Babylon.js** using the exact orthographic framing, category lighting, and pre-saved skin presets so grid thumbnails and clicked views match the in-game inventory immediately at high resolution.
- **High-Quality Wiki Downloads**:
  - **3D Items (Guns, Hats, Grenades, Melee)**: **Ultra-HQ PNG (2048×2048 transparent)** at the exact inventory angle & lighting, plus original **`.GLB`** download.
  - **Stamps (2D)**: **Wiki PNG (250×250)** matching the in-game inventory canvas framing, **Native PNG (128×128)** lossless 1:1 copy, and **Original `.WebP`**.
- **Auto-Updates**: GitHub Actions checks `shellshock.js`, `manifest.json`, and skin angle presets every 6 hours and updates the catalog automatically.

## Setup on GitHub Pages

1. Upload all files in this folder to your GitHub repository (including `.github/workflows/sync-catalog.yml`).
2. **Enable GitHub Pages**: Go to **Settings → Pages**, set **Source** to **Deploy from a branch** (`main`, `/ (root)`), and save.
3. **Enable 6-Hour Auto-Updates**:
   - Go to **Settings → Secrets and variables → Actions → New repository secret**.
   - Name: `CATALOG_PASSWORD` — Value: your staff password.
   - Go to **Settings → Actions → General → Workflow permissions** and select **Read and write permissions**.

## Changing the Password

```bash
OLD_PASSWORD="old" NEW_PASSWORD="new" node scripts/rotate_password.mjs
```

Then update the `CATALOG_PASSWORD` secret in GitHub Actions and push the updated `data/*.enc.json` files.
