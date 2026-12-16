import { type Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const IDS = ["technical", "per-capita", "sahm", "jobs-hiring"];
const HEADERS: Record<string, string> = {
  technical: "quarter,real_gdp_millions,growth_percent,recession",
  "per-capita": "quarter,gdp_per_person_dollars,growth_percent,recession",
  sahm: "month,unemployment_rate,sahm_reading,recession",
  "jobs-hiring": "date,unemployment_leg,job_ads_leg,combined,state",
};

const panel = (page: Page, id: string) => page.locator(`details#${id}`);
async function openAll(page: Page) {
  await page.evaluate(() => document.querySelectorAll("details.panel").forEach((d) => ((d as HTMLDetailsElement).open = true)));
}

test("there are four panels in order, all closed", async ({ page }) => {
  await page.goto("/");
  const ids = await page.locator("details.panel").evaluateAll((els) => els.map((e) => e.id));
  expect(ids).toEqual(IDS);
  for (const id of IDS) await expect(panel(page, id)).not.toHaveAttribute("open", /.*/);
});

test("summaries name the measure and how we got its answer", async ({ page }) => {
  await page.goto("/");
  const text = await page.locator("details.panel > summary").allInnerTexts();
  expect(text[0]).toMatch(/^Technical recession: how we got (NO|YES)$/);
  expect(text[1]).toMatch(/^Per-capita recession: how we got (NO|YES)$/);
  expect(text[2]).toMatch(/^Sahm indicator: how we got (NO|YES)$/);
  expect(text[3]).toMatch(/^Jobs and hiring: how we got (Quiet|Warning)$/);
});

test("clicking a card's link opens its panel and moves focus to the summary", async ({ page }) => {
  await page.goto("/");
  await page.locator('article a[href="#sahm"]').click();
  await expect(panel(page, "sahm")).toHaveAttribute("open", "");
  await expect(panel(page, "technical")).not.toHaveAttribute("open", /.*/);
  await expect(panel(page, "sahm").locator("summary")).toBeFocused();
});

test("/#sahm opens the Sahm panel on load, and a later hash change opens another", async ({ page }) => {
  await page.goto("/#sahm");
  await expect(panel(page, "sahm")).toHaveAttribute("open", "");
  await page.evaluate(() => (location.hash = "#technical"));
  await expect(panel(page, "technical")).toHaveAttribute("open", "");
  await expect(panel(page, "technical").locator("summary")).toBeFocused();
});

test("each panel has a chart, rule, formula, record and sources", async ({ page }) => {
  await page.goto("/");
  await openAll(page);
  for (const id of IDS) {
    const p = panel(page, id);
    await expect(p.locator('[data-part="chart"] svg[role="img"]:visible')).toHaveCount(id === "sahm" ? 2 : 1);
    for (const part of ["rule", "formula", "record", "sources", "csv"]) await expect(p.locator(`[data-part="${part}"]`)).toBeVisible();
  }
  await expect(panel(page, "sahm").locator('[data-part="rule"]')).toContainText("0.75 points above");
  await expect(panel(page, "jobs-hiring").getByRole("link", { name: "Michez rule" })).toHaveAttribute("href", "https://doi.org/10.1111/obes.12685");
  await expect(panel(page, "jobs-hiring").locator('[data-part="rule"]')).toContainText("This is an early warning. It isn't counted in the answer.");
  await expect(panel(page, "technical").locator('[data-part="record"]')).toContainText("Two falls in a row since 1990");
  await expect(panel(page, "technical").locator('[data-part="record"]')).toContainText("June quarter 2020");
  await expect(panel(page, "jobs-hiring").locator('[data-part="record"]')).toContainText("Scores here use quarterly job vacancies");
  for (const id of IDS) await expect(panel(page, id).locator('[data-part="record"]')).toContainText("On today's revised data. Figures can change when the ABS revises them.");
});

test("each CSV link downloads a file with the expected header", async ({ page }) => {
  await page.goto("/");
  await openAll(page);
  for (const id of IDS) {
    const link = panel(page, id).getByRole("link", { name: "Download the data (CSV)" });
    await expect(link).toHaveAttribute("download", `${id}.csv`);
    const [download] = await Promise.all([page.waitForEvent("download"), link.click()]);
    expect(download.suggestedFilename()).toBe(`${id}.csv`);
    const body = await (await page.request.get((await link.getAttribute("href"))!)).text();
    expect(body.split("\n")[0]!.trim()).toBe(HEADERS[id]);
  }
});

test("the jobs panel shows 2008–09 as Can't be tested, and false alarms plainly", async ({ page }) => {
  await page.goto("/");
  await openAll(page);
  const row = panel(page, "jobs-hiring").locator("tr", { hasText: "2008–09" });
  await expect(row).toContainText("Can't be tested");
  await expect(row).toContainText("No data");
  const alarm = panel(page, "jobs-hiring").locator("tr", { hasText: "False alarm" }).first();
  await expect(alarm.locator("td").last()).toHaveCSS("color", "rgb(22, 25, 29)");
});

test("the Indeed credit links to the licence", async ({ page }) => {
  await page.goto("/");
  await openAll(page);
  const sources = panel(page, "jobs-hiring").locator('[data-part="sources"]');
  await expect(sources.getByRole("link", { name: "Indeed Hiring Lab" })).toHaveAttribute("href", "https://github.com/hiring-lab/job_postings_tracker");
  await expect(sources.getByRole("link", { name: "CC BY 4.0" })).toHaveAttribute("href", "https://creativecommons.org/licenses/by/4.0/");
  await expect(sources).toContainText("rescaled by us");
});

test("the page never says what it must not", async ({ page }) => {
  await page.goto("/");
  await openAll(page);
  const text = (await page.locator("body").innerText()).toLowerCase();
  expect(text).not.toContain("grown every quarter since");
  expect(text).not.toContain("aussielayoffs");
  expect(await page.content()).not.toMatch(/aussielayoffs|melbourne institute/i);
  expect(text).not.toMatch(/\b-?0\.0%/);
});

test("with every panel open there is no horizontal scrolling at 320, and tables scroll in their own box", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/");
  await openAll(page);
  const w = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(w.scroll).toBeLessThanOrEqual(w.client);
  const boxes = page.locator("details.panel .scroll");
  expect(await boxes.count()).toBe(2);
  for (let i = 0; i < 2; i++) await expect(boxes.nth(i)).toHaveAttribute("tabindex", "0");
});

test("chart text is at least 12 px and links are touch-sized when open", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await openAll(page);
  const heights = await page.locator("details.panel a").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  for (const h of heights) expect(h).toBeGreaterThanOrEqual(44);
  const key = await page.locator(".chart-key li").evaluateAll((els) => els.map((e) => parseFloat(getComputedStyle(e).fontSize)));
  expect(key.length).toBeGreaterThan(0);
  for (const s of key) expect(s).toBeGreaterThanOrEqual(12);
});

test.describe("with JavaScript off", () => {
  test.use({ javaScriptEnabled: false });
  test("the link jumps to a closed panel, which opens with a click", async ({ page }) => {
    await page.goto("/");
    await page.locator('article a[href="#sahm"]').click();
    await expect(page).toHaveURL(/#sahm$/);
    await expect(panel(page, "sahm")).not.toHaveAttribute("open", /.*/);
    await panel(page, "sahm").locator("summary").click();
    await expect(panel(page, "sahm")).toHaveAttribute("open", "");
    await expect(panel(page, "sahm").locator('[data-part="chart"] svg[role="img"]:visible')).toHaveCount(2);
  });
});

for (const width of [360, 390]) {
  test(`at ${width} both history tables show every column without scrolling`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await openAll(page);
    const boxes = page.locator("details.panel .scroll");
    expect(await boxes.count()).toBe(2);
    for (let i = 0; i < 2; i++) {
      const box = boxes.nth(i);
      const sizes = await box.evaluate((e) => ({ scroll: e.scrollWidth, client: e.clientWidth }));
      expect(sizes.scroll).toBeLessThanOrEqual(sizes.client);
      const cells = await box.locator("tr").evaluateAll((rows) =>
        rows.map((r) => {
          const last = r.lastElementChild!.getBoundingClientRect();
          return { right: last.right, left: last.left };
        }),
      );
      for (const c of cells) {
        expect(c.left).toBeGreaterThanOrEqual(0);
        expect(c.right).toBeLessThanOrEqual(width);
      }
      const fonts = await box.locator("th, td").evaluateAll((els) => els.map((e) => parseFloat(getComputedStyle(e).fontSize)));
      for (const f of fonts) expect(f).toBeGreaterThanOrEqual(12);
    }
  });
}

test("links inside sentences don't stretch the lines, and chart text stays near body size", async ({ page }) => {
  // both sides of every change of drawing, where the text is at its largest and smallest
  for (const width of [390, 559, 560, 768, 819, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await openAll(page);
    const stretched = await page.locator(".how .aside, .sources li").evaluateAll((els, width) =>
      els.filter((e) => {
        const cs = getComputedStyle(e);
        const inner = e.getBoundingClientRect().height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
        const lines = inner / parseFloat(cs.lineHeight);
        return Math.abs(lines - Math.round(lines)) > 0.1 || (width === 1440 && e.matches(".sources li") && lines > 1.1);
      }).map((e) => e.textContent), width,
    );
    expect(stretched).toEqual([]);
    const sizes = await page.locator("details.panel .svg svg text:visible").evaluateAll((els) =>
      els.map((e) => parseFloat(getComputedStyle(e).fontSize) * (e as SVGGraphicsElement).getScreenCTM()!.a),
    );
    expect(sizes.length).toBeGreaterThan(0);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(11);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(17.5);
  }
});

test("each chart fills the column at every width, with the rule beneath it", async ({ page }) => {
  for (const width of [390, 559, 560, 819, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await openAll(page);
    for (const id of IDS) {
      const charts = panel(page, id).locator('[data-part="chart"] svg[role="img"]:visible');
      await expect(charts).toHaveCount(id === "sahm" ? 2 : 1);
      for (const c of await charts.all()) expect(Math.abs((await c.boundingBox())!.width - (await panel(page, id).boundingBox())!.width)).toBeLessThanOrEqual(1);
      const chart = (await charts.last().boundingBox())!;
      const column = (await panel(page, id).boundingBox())!;
      const rule = (await panel(page, id).locator('[data-part="rule"]').boundingBox())!;
      expect(Math.abs(chart.width - column.width)).toBeLessThanOrEqual(1);
      expect(chart.height).toBeLessThan(800);
      expect(rule.y).toBeGreaterThanOrEqual(chart.y + chart.height);
    }
  }
});

// A <title> inside an svg makes the browser show its own pop-up over ours.
test("charts are named for screen readers without a browser pop-up", async ({ page }) => {
  await page.goto("/#sahm");
  await expect(page.locator("svg title")).toHaveCount(0);
  const panel = page.locator("#sahm");
  if (!(await panel.evaluate((e) => (e as HTMLDetailsElement).open))) await panel.locator("summary").click();
  const charts = panel.locator("svg[role='img']:visible");
  await expect(charts).toHaveCount(2);
  await expect(charts.first()).toHaveAccessibleName("Unemployment rate, three-month average");
  await expect(charts.last()).toHaveAccessibleName(/^Sahm reading since /);
  for (const c of await charts.all()) await expect(c).toHaveAccessibleDescription(/\S/);
});

test("the Sahm panel shows where unemployment is now, then the history, each with a line of explanation", async ({ page }) => {
  await page.goto("/");
  await openAll(page);
  await expect(panel(page, "sahm").locator("[data-part='chart'] h3")).toHaveText(["Unemployment rate, three-month average", "The Sahm reading over time: how far unemployment was above its low"]);
  const notes = page.locator("[data-part='chart-note']");
  await expect(notes).toHaveCount(2);
  await expect(notes.first()).toContainText("Over the three months to October 2026, unemployment averaged");
  await expect(notes.last()).toContainText("not today's");
});
