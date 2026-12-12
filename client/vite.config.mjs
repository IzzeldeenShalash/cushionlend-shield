import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { contractsIndex } from "./build/contracts-index.mjs";
import { docsIndex } from "./build/docs-index.mjs";

const api = process.env.SHIELD_API_ORIGIN ?? "http://127.0.0.1:4000";
// Same-origin development: the browser only ever talks to the Vite origin.
const proxy = {
  "/api": { target: api, changeOrigin: false },
  "/health": { target: api, changeOrigin: false },
};

/**
 * Link previews need absolute addresses: SHIELD_SITE_URL (for example the
 * hosted demo's https://….pages.dev) fills %SITE% in index.html. Without it
 * the tags keep same-origin paths.
 */
function sitePreview() {
  const raw = (process.env.SHIELD_SITE_URL ?? "").trim().replace(/\/+$/, "");
  if (raw && !/^https:\/\/[\w.-]+(:\d+)?$/.test(raw))
    throw new Error(
      "SHIELD_SITE_URL must be an https origin, such as https://example.pages.dev",
    );
  return {
    name: "shield-site-preview",
    transformIndexHtml: {
      order: "pre",
      handler: (html) => html.replaceAll("%SITE%", raw),
    },
  };
}

/**
 * Installable shell (MCP F25). The service worker precaches the static app
 * shell only. API and health requests have no worker route at all, so they
 * always go to the network (live updates included) and are never cached.
 * The lazy 3D chunks are cached on first use instead of at install.
 */
const pwa = VitePWA({
  registerType: "autoUpdate",
  injectRegister: false,
  manifest: {
    id: "/app",
    name: "CushionLend Shield (Preprod testnet)",
    short_name: "Shield",
    description:
      "Protected peer-to-peer lending on the Cardano Preprod testnet. Test assets only.",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    background_color: "#fbfaf8",
    theme_color: "#a3112e",
    lang: "en",
    icons: [
      { src: "/icons/shield-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/shield-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/icons/shield-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  },
  workbox: {
    globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
    // push-sw.js is imported by the worker itself (stored with it, not in
    // the precache): phone notification and click handlers only.
    globIgnores: ["**/three-vendor-*.js", "**/scene3d-*.js", "**/push-sw.js"],
    importScripts: ["/push-sw.js"],
    navigateFallback: "/index.html",
    navigateFallbackDenylist: [/^\/api\//, /^\/health/],
    cleanupOutdatedCaches: true,
    clientsClaim: true,
    skipWaiting: true,
    runtimeCaching: [
      {
        // Hashed, immutable build files only (the lazy 3D chunks).
        urlPattern: ({ url, sameOrigin }) =>
          sameOrigin && /^\/assets\/[\w.-]+-[\w-]{8,}\.js$/.test(url.pathname),
        handler: "CacheFirst",
        options: {
          cacheName: "shield-static-chunks",
          expiration: { maxEntries: 20 },
        },
      },
    ],
  },
});

export default defineConfig({
  root: import.meta.dirname,
  envDir: "..",
  // Only VITE_-prefixed public settings may reach the bundle.
  envPrefix: "VITE_",
  plugins: [
    react(),
    tailwindcss(),
    sitePreview(),
    docsIndex(fileURLToPath(new URL("..", import.meta.url))),
    contractsIndex(fileURLToPath(new URL("..", import.meta.url))),
    pwa,
  ],
  server: { host: "127.0.0.1", port: 5173, strictPort: true, proxy },
  preview: { host: "127.0.0.1", port: 4173, strictPort: true, proxy },
  build: {
    outDir: "dist/app",
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        // three and R3F change far less often than the app: one cacheable
        // vendor chunk, fetched only by the lazy 3D scene. Shared modules
        // (React) stay where they are, so the entry never imports it.
        codeSplitting: {
          groups: [
            {
              name: "three-vendor",
              test: /node_modules[\\/](three|@react-three)[\\/]/,
              includeDependenciesRecursively: false,
            },
          ],
        },
      },
    },
  },
});
