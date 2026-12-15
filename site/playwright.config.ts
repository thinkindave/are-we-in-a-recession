import { defineConfig, devices } from "@playwright/test";

// One built site per fixture, each served on its own port, one Playwright project per fixture.
// Specs read the fixture they run against from the project's baseURL; later tasks only add specs to e2e/.
const FIXTURES = { live: 4301, yes: 4302, warning: 4303, disagree: 4304 } as const;

// A test-only build (live data with seven changelog entries) that no project runs against; one spec visits it by URL.
const LONG_LOG = { dir: "changelog-long", port: 4305 };

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: [["list"]],
  projects: Object.entries(FIXTURES).map(([name, port]) => ({
    name,
    use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${port}` },
  })),
  webServer: Object.entries(FIXTURES).map(([name, port]) => ({
    command: `DATA_DIR=fixtures/${name} OUT_DIR=dist-${name} npm run build && node scripts/serve.mjs dist-${name} ${port}`,
    url: `http://localhost:${port}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  })).concat([
    {
      command: `DATA_DIR=fixtures/${LONG_LOG.dir} OUT_DIR=dist-${LONG_LOG.dir} npm run build && node scripts/serve.mjs dist-${LONG_LOG.dir} ${LONG_LOG.port}`,
      url: `http://localhost:${LONG_LOG.port}/`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ]),
});
