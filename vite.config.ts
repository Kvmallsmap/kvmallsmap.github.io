import { defineConfig } from "vite";
import type { Plugin } from "vite";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

function computeDataVersion(baseDir: string): string {
  const hash = crypto.createHash("sha256");
  for (const rel of [
    "data/klang_valley_malls_transit.json",
    "data/transit_lines.geojson",
  ]) {
    const p = path.join(baseDir, rel);
    if (fs.existsSync(p)) {
      hash.update(fs.readFileSync(p));
    }
  }
  return hash.digest("hex").slice(0, 10);
}

const PUBLIC_DATA_VERSION = computeDataVersion(
  path.resolve(import.meta.dirname, "public")
);

/**
 * Zero-dependency Vite plugin that stamps dist/sw.js with the core app shell,
 * official RapidKL HD map, and versioned transit datasets for instant offline boot,
 * while keeping heavy lazy-loaded chunks (MapLibre GL for Peta GPS) cached
 * on-demand in runtime cache so initial PWA install stays fast and lightweight.
 */
function pwaOfflinePlugin(dataVersion: string): Plugin {
  return {
    name: "kv-malls-pwa-offline",
    apply: "build",
    closeBundle() {
      const distDir = path.resolve(import.meta.dirname, "dist");
      const swPath = path.join(distDir, "sw.js");
      const indexPath = path.join(distDir, "index.html");
      if (!fs.existsSync(swPath) || !fs.existsSync(indexPath)) return;

      const urls = new Set<string>([
        "./",
        "./index.html",
        "./manifest.webmanifest",
        "./favicon.svg",
        "./maps/rapidkl-v2.webp",
        `./data/klang_valley_malls_transit.json?v=${dataVersion}`,
        `./data/transit_lines.geojson?v=${dataVersion}`,
        "./icons/icon-192.png",
        "./icons/icon-512.png",
        "./icons/apple-touch-icon.png",
      ]);

      // Precache only the entry JS/CSS referenced directly by index.html (not lazy MapLibre chunks)
      const indexHtml = fs.readFileSync(indexPath, "utf8");
      const assetRefs = indexHtml.match(/(?:href|src)="(\.\/assets\/[^"]+)"/g) ?? [];
      for (const ref of assetRefs) {
        const match = ref.match(/"(\.\/assets\/[^"]+)"/);
        if (match?.[1]) urls.add(match[1]);
      }

      const sortedUrls = Array.from(urls).sort();
      const hash = crypto
        .createHash("sha256")
        .update(sortedUrls.join("|"))
        .update(indexHtml)
        .update(dataVersion)
        .digest("hex")
        .slice(0, 10);

      const template = fs.readFileSync(swPath, "utf8");
      const stamped = template
        .replace('"__PWA_CACHE_NAME__"', JSON.stringify(`kv-malls-precache-${hash}`))
        .replace("[/* __PWA_PRECACHE_URLS__ */]", JSON.stringify(sortedUrls, null, 2));

      fs.writeFileSync(swPath, stamped, "utf8");
    },
  };
}

export default defineConfig({
  base: "./",
  define: {
    __DATA_VERSION__: JSON.stringify(PUBLIC_DATA_VERSION),
  },
  plugins: [pwaOfflinePlugin(PUBLIC_DATA_VERSION)],
});
