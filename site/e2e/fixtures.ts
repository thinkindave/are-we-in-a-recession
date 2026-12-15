import { test as base, expect } from "@playwright/test";

/**
 * Every spec runs at a fixed instant, so cards don't go stale as the real date moves on.
 * The fixtures' labour release is 2026-12-17T00:30:00Z; this default is two days before it.
 * A spec or describe block can change the instant with test.use({ now: "..." }).
 */
export const test = base.extend<{ now: string }>({
  now: ["2026-12-15T07:00:00Z", { option: true }],
  page: async ({ page, now }, use) => {
    await page.clock.install({ time: new Date(now) });
    await use(page);
  },
});
export { expect };
