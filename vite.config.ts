import { defineConfig } from "vite";
import type { Plugin } from "vite";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

/**
 * Zero-dependency Vite plugin that stamps dist/sw.js with the exact list of
 * built hashed assets, official RapidKL HD map, and transit JSON datasets so
 * the PWA boots and works 100% offline (even underground in MRT tunnels).
 */
function pwaOfflinePlugin(): Plugin {
  return {
    name: "kv-malls-pwa-offline",
    apply: "build",
    closeBundle() {
      const distDir = path.resolve(import.meta.dirname, "dist");
      const swPath = path.join(distDir, "sw.js");
      if (!fs.existsSync(swPath)) return;

      const urls = new Set<string>([
        "./",
        "./index.html",
        "./manifest.webmanifest",
        "./maps/rapidkl-v2.webp",
        "./data/klang_valley_malls_transit.json",
        "./data/transit_lines.geojson",
        "./icons/icon-192.png",
        "./icons/icon-512.png",
        "./icons/apple-touch-icon.png",
      ]);

      const assetsDir = path.join(distDir, "assets");
      if (fs.existsSync(assetsDir)) {
        for (const f of fs.readdirSync(assetsDir)) {
          if (f.endsWith(".js") || f.endsWith(".mjs") || f.endsWith(".css")) {
            urls.add(`./assets/${f}`);
          }
        }
      }

      const sortedUrls = Array.from(urls).sort();
      const dataJsonPath = path.join(distDir, "data", "klang_valley_malls_transit.json");
      const dataBytes = fs.existsSync(dataJsonPath) ? fs.readFileSync(dataJsonPath) : Buffer.alloc(0);
      const hash = crypto
        .createHash("sha256")
        .update(sortedUrls.join("|"))
        .update(dataBytes)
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
  plugins: [pwaOfflinePlugin()],
});
