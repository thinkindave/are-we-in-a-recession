import { expect, test } from "./fixtures";

type Fixture = "live" | "yes" | "warning" | "disagree";
const fixture = (): Fixture => test.info().project.name as Fixture;
const ANSWER: Record<Fixture, string> = {
  live: "0 of 3 measures say yes.",
  yes: "3 of 3 measures say yes.",
  warning: "0 of 3 measures say yes.",
  disagree: "1 of 3 measures says yes.",
};
const VERDICTS: Record<Fixture, string[]> = {
  live: ["NO", "NO", "NO"],
  yes: ["YES", "YES", "YES"],
  warning: ["NO", "NO", "NO"],
  disagree: ["NO", "NO", "YES"],
};

test("title, description and canonical are exact, and the canonical is the same in every fixture", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Is Australia in a recession? 3 measures, updated 15 Dec 2026");
  await expect(page.locator("html")).toHaveAttribute("lang", "en-AU");
  const desc = await page.locator('meta[name="description"]').getAttribute("content");
  expect(desc).toMatch(/^(No on all three|Yes on all three|Yes on 1 of 3) measures as of 15 Dec 2026: GDP /);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://areweinarecession.au/");
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", "/favicon.svg");
});

test("Open Graph and Twitter tags use absolute URLs and alt text that states the verdicts", async ({ page }) => {
  await page.goto("/");
  const meta = (sel: string) => page.locator(sel).getAttribute("content");
  expect(await meta('meta[property="og:image"]')).toBe("https://areweinarecession.au/og.png");
  expect(await meta('meta[name="twitter:image"]')).toBe("https://areweinarecession.au/og.png");
  expect(await meta('meta[name="twitter:card"]')).toBe("summary_large_image");
  expect(await meta('meta[property="og:url"]')).toBe("https://areweinarecession.au/");
  const names = ["Technical recession", "Per-capita recession", "Sahm indicator"];
  const expected = `Is Australia in a recession? ${names.map((n, i) => `${n}: ${VERDICTS[fixture()][i]}`).join(". ")}.`;
  expect(await meta('meta[property="og:image:alt"]')).toBe(expected);
  expect(await meta('meta[name="twitter:image:alt"]')).toBe(expected);
});

test("JSON-LD is one Dataset with the right dates, credits and downloads, and no rating or licence", async ({ page }) => {
  await page.goto("/");
  const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(blocks).toHaveLength(1);
  const ld = JSON.parse(blocks[0]!);
  expect(ld["@type"]).toBe("Dataset");
  expect(ld.dateModified).toBe("2026-12-15T06:00:00Z");
  expect(ld.creator).toEqual({ "@type": "Organization", name: "Flat Out Futures" });
  expect(ld.isBasedOn).toHaveLength(4);
  expect(ld.isBasedOn).toContain("https://www.rba.gov.au/statistics/tables/");
  expect(ld.distribution.map((d: { contentUrl: string }) => d.contentUrl)).toEqual(
    ["technical", "per-capita", "sahm", "jobs-hiring"].map((n) => `https://areweinarecession.au/data/${n}.csv`),
  );
  expect(ld.license).toBeUndefined();
  expect(blocks[0]).not.toMatch(/FAQPage|Rating/);
});

test("the first 30 words hold the question and a full answer sentence, and the page never says it depends", async ({ page }) => {
  await page.goto("/");
  const words = (await page.locator("body").innerText()).split(/\s+/).filter(Boolean).slice(0, 30).join(" ");
  expect(words).toContain("Is Australia in a recession?");
  expect(words).toContain(ANSWER[fixture()]);
  expect((await page.content()).toLowerCase()).not.toContain("it depends");
});

test("the share image is a 1200 x 630 PNG", async ({ request }) => {
  const res = await request.get("/og.png");
  expect(res.headers()["content-type"]).toBe("image/png");
  const body = await res.body();
  expect(body.subarray(1, 4).toString()).toBe("PNG");
  expect(body.readUInt32BE(16)).toBe(1200);
  expect(body.readUInt32BE(20)).toBe(630);
});

test("sitemap, robots and status resolve", async ({ request }) => {
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).toContain("<loc>https://areweinarecession.au/</loc>");
  expect(sitemap).toContain("<lastmod>2026-12-15T06:00:00Z</lastmod>");
  expect((sitemap.match(/<url>/g) ?? []).length).toBe(1);
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("Allow: /");
  expect(robots).toContain("Sitemap: https://areweinarecession.au/sitemap.xml");
  expect(await (await request.get("/status.json")).json()).toEqual({ generatedAt: "2026-12-15T06:00:00Z" });
});

test("the method section answers the four questions, and there is no header bar", async ({ page }) => {
  await page.goto("/");
  const method = page.locator("section#method");
  await expect(method.getByRole("heading", { level: 2 })).toHaveText(["Why yes or no", "When it updates", "What this can't tell you", "Why early warnings aren't counted"]);
  await expect(method).toContainText("Soon after each ABS jobs and GDP release. Job ads are checked daily and usually change weekly. If a source is more than a week overdue, its card says so.");
  await expect(method).toContainText("GDP figures arrive about two months after the quarter ends");
  await expect(page.locator("header")).toHaveCount(0);
});

test("with no changes yet the changelog says so, and the page makes no forecasts", async ({ page }) => {
  await page.goto("/");
  const log = page.locator("section#changelog");
  await expect(log.getByRole("heading", { level: 2 })).toHaveText("What changed");
  await expect(log).toContainText("No changes yet.");
  expect(await page.content()).not.toMatch(/our (\w+ )?forecast|forecast holds|if unemployment/i);
});

test("what's next sits just above what changed", async ({ page }) => {
  await page.goto("/");
  const ids = await page.locator(".more > section").evaluateAll((els) => els.map((e) => e.id));
  expect(ids).toEqual(["method", "upcoming", "changelog"]);
});

test("the footer says when it was updated in Canberra time, and who made it", async ({ page }) => {
  await page.goto("/");
  const footer = page.locator("footer");
  await expect(footer).toContainText("Last checked 15 Dec 2026, 5:00pm AEDT");
  await expect(footer).toContainText("A Flat Out Futures tool");
  await expect(footer).toContainText("Not financial advice");
  await expect(footer).toContainText("Data: ABS, RBA, Indeed Hiring Lab");
});

test("no sideways scrolling at 320 with the new sections", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/");
  const w = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(w.scroll).toBeLessThanOrEqual(w.client);
});

test("the share image differs between the live and yes fixtures", async ({ request }) => {
  test.skip(fixture() !== "live", "compares two fixtures once");
  const [a, b] = await Promise.all([request.get("http://localhost:4301/og.png"), request.get("http://localhost:4302/og.png")]);
  expect((await a.body()).equals(await b.body())).toBe(false);
});

test("a long changelog shows five entries and the rest inside a details", async ({ page }) => {
  test.skip(fixture() !== "live", "uses its own test-only build");
  await page.goto("http://localhost:4305/");
  const log = page.locator("section#changelog");
  await expect(log.locator("> ol > li")).toHaveCount(5);
  const more = log.locator("details");
  await expect(more).toHaveCount(1);
  await expect(more).not.toHaveAttribute("open", /.*/);
  await expect(more.locator("summary")).toHaveText("Show 2 earlier changes");
  await expect(more.locator("li")).toHaveCount(2);
  await more.locator("summary").click();
  await expect(more.locator("li").first()).toBeVisible();
  const dates = await log.locator("time").evaluateAll((els) => els.map((e) => e.getAttribute("datetime")!));
  expect(dates).toEqual([...dates].sort().reverse());
});
