import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://areweinarecession.au",
  output: "static",
  // Playwright builds one site per fixture and sets OUT_DIR to keep them apart.
  outDir: process.env.OUT_DIR ?? "dist",
  telemetry: false,
});
