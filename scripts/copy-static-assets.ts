/**
 * Copy static assets to public/ directory for Vite build
 */

import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const PUBLIC_DIR = join(ROOT, "public");
/** Favicon, iOS home-screen icon and link preview image. */
const ASSETS = ["icon.svg", "icon-512.png", "social-card.png"];

function copyStaticAssets() {
  try {
    // Ensure public directory exists
    if (!existsSync(PUBLIC_DIR)) {
      mkdirSync(PUBLIC_DIR, { recursive: true });
    }

    // index.html names each of these, so a missing one is an error, not a warning.
    for (const name of ASSETS) {
      copyFileSync(join(ROOT, "images", name), join(PUBLIC_DIR, name));
      console.log(`✅ Copied ${name} to public/`);
    }
  } catch (error) {
    console.error("❌ Failed to copy static assets:", error);
    process.exit(1);
  }
}

copyStaticAssets();
