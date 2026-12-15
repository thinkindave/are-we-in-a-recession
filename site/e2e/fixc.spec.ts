import { expect, test } from "./fixtures";

const REFRESH = "This page has been updated. Refresh to see the latest.";
const UPDATING = "November jobs data is out. Recalculating the Sahm verdict now; the numbers below are still October's.";
const banner = (page: import("@playwright/test").Page) => page.locator("[data-banner] .bar");
async function at(page: import("@playwright/test").Page, iso: string) {
  await page.clock.setFixedTime(new Date(iso));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
}

test.describe("phone rows", () => {
  for (const width of [390, 320]) {
    test(`each row names its period and nothing overflows at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/");
      const periods = page.locator(".phone-period");
      await expect(periods).toHaveCount(4);
      const texts = await periods.allInnerTexts();
      expect(texts.map((t) => t.replace(/\s+/g, " ").trim())).toEqual(["· Sep quarter", "· Sep quarter", "· Oct", "· to 4 Dec"]);
      for (let i = 0; i < 4; i++) await expect(periods.nth(i)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      const overflow = await page.locator(".phone-line").evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).length);
      expect(overflow).toBe(0);
    });
  }
  test("everything, early warning included, is above the fold at 390 x 844", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    const bottom = await page.locator("[data-testid=early-warning]").evaluate((el) => el.getBoundingClientRect().bottom);
    expect(bottom).toBeLessThanOrEqual(844);
  });
});

test.describe("a tab left open through a release", () => {
  const status = (page: import("@playwright/test").Page, body: string | null, count: { n: number }) =>
    page.route("**/status.json", async (route) => {
      count.n++;
      if (body === null) return route.abort();
      return route.fulfill({ contentType: "application/json", body });
    });

  test("a newer status.json swaps in the refresh banner with a button", async ({ page }) => {
    const count = { n: 0 };
    await status(page, JSON.stringify({ generatedAt: "2026-12-17T01:00:00Z" }), count);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await at(page, "2026-12-17T00:30:00Z");
    await expect(banner(page)).toContainText(REFRESH);
    await expect(page.getByRole("button", { name: "Refresh" })).toBeVisible();
    await at(page, "2026-12-17T03:30:00Z");
    await expect(banner(page)).toContainText(REFRESH);
    expect(count.n).toBe(1);
  });
  test("an unchanged status.json leaves the usual banner, and is asked at most once a minute", async ({ page }) => {
    const count = { n: 0 };
    await status(page, JSON.stringify({ generatedAt: "2026-12-15T06:00:00Z" }), count);
    await page.goto("/");
    await at(page, "2026-12-17T00:30:00Z");
    await expect(banner(page)).toHaveText(UPDATING, { useInnerText: true });
    await at(page, "2026-12-17T00:30:30Z");
    await at(page, "2026-12-17T00:30:45Z");
    expect(count.n).toBe(1);
    await at(page, "2026-12-17T00:32:00Z");
    await expect.poll(() => count.n).toBe(2);
  });
  test("a failed fetch behaves as before, and the stale check still runs", async ({ page }) => {
    const count = { n: 0 };
    await status(page, null, count);
    await page.goto("/");
    await at(page, "2026-12-17T00:30:00Z");
    await expect(banner(page)).toHaveText(UPDATING, { useInnerText: true });
    await at(page, "2027-03-11T00:00:00Z");
    await expect(page.locator("[data-verdict-card][data-stale]").first()).toBeVisible();
  });
  test("a status.json that never answers does not stop the stale check", async ({ page }) => {
    await page.route("**/status.json", () => new Promise(() => {}));
    await page.goto("/");
    await at(page, "2027-03-11T00:00:00Z");
    await expect(page.locator("[data-verdict-card][data-stale]").first()).toBeVisible();
  });
});
