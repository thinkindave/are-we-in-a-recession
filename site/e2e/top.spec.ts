import { expect, test } from "./fixtures";

type Fixture = "live" | "yes" | "warning" | "disagree";
const fixture = (): Fixture => test.info().project.name as Fixture;

const COUNT: Record<Fixture, string> = {
  live: "0 of 3 indicators say yes.",
  yes: "3 of 3 indicators say yes.",
  warning: "0 of 3 indicators say yes.",
  disagree: "1 of 3 indicators says yes.",
};
const VERDICTS: Record<Fixture, string[]> = {
  live: ["NO", "NO", "NO"],
  yes: ["YES", "YES", "YES"],
  warning: ["NO", "NO", "NO"],
  disagree: ["NO", "NO", "YES"],
};
const DISAGREE = "The indicators disagree, and this page doesn't pick between them.";
const NAMES = ["Technical recession", "Per-capita recession", "Sahm indicator"];

test.describe("with JavaScript off", () => {
  test.use({ javaScriptEnabled: false });

  test("headline, count, verdicts, early warning and data dates are in the page", async ({ page }) => {
    await page.goto("/");
    const name = fixture();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Is Australia in a recession?");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByText(COUNT[name], { exact: true })).toBeVisible();

    const cards = page.getByRole("article").filter({ has: page.getByRole("heading", { level: 2 }) });
    await expect(cards.getByRole("heading", { level: 2 })).toHaveText(NAMES);
    await expect(page.locator("[data-verdict]")).toHaveText(VERDICTS[name]);

    const warning = page.getByTestId("early-warning");
    await expect(warning).toHaveCount(1);
    await expect(warning.getByTestId("warning-state")).toHaveText(name === "warning" ? "Warning" : "Quiet");

    await expect(page.getByText("Updated 15 Dec 2026", { exact: true })).toBeVisible();
    await expect(page.getByText("Sep quarter data · next 3 Mar 2027")).toHaveCount(2);
    await expect(page.getByText("October data · next 17 Dec")).toBeVisible();
    await expect(page.getByText("Data to 4 Dec · usually updated weekly")).toBeVisible();
  });
});

test("the early warning record line is built from the track record", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("early-warning")).toContainText("Caught 1990 and 2020. Missed 1982. False alarm in 2024.");
});

test("the card links point at the right places", async ({ page }) => {
  await page.goto("/");
  const hrefs = await page.locator("article a[href^='#']").evaluateAll((els) => els.map((e) => e.getAttribute("href")));
  expect(hrefs).toEqual(["#technical", "#per-capita", "#sahm", "#jobs-hiring"]);
});

test("each verdict is read out once", async ({ page }) => {
  await page.goto("/");
  const words = await page.locator("[data-verdict]").evaluateAll((els) =>
    els.filter((e) => getComputedStyle(e).display !== "none" && !e.closest("[aria-hidden='true']")).length,
  );
  expect(words).toBe(3);
});

test("yes cards are red with explainers", async ({ page }) => {
  test.skip(fixture() !== "yes", "yes fixture only");
  await page.goto("/");
  const verdicts = page.locator("[data-verdict]");
  await expect(verdicts).toHaveText(["YES", "YES", "YES"]);
  for (let i = 0; i < 3; i++) {
    await expect(verdicts.nth(i)).toHaveCSS("color", "rgb(180, 54, 31)");
  }
  await expect(page.locator("[data-explainer]")).toHaveCount(3);
  await expect(page.locator("[data-explainer]").first()).toContainText("textbook definition of a recession");
});

test("a warning shows Warning and leaves the count at 0 of 3", async ({ page }) => {
  test.skip(fixture() !== "warning", "warning fixture only");
  await page.goto("/");
  await expect(page.getByTestId("warning-state")).toHaveText("Warning");
  await expect(page.getByTestId("warning-state")).toHaveCSS("color", "rgb(161, 92, 0)");
  await expect(page.getByText("0 of 3 indicators say yes.", { exact: true })).toBeVisible();
  await expect(page.locator("[data-verdict]")).toHaveText(["NO", "NO", "NO"]);
});

test("the early warning meter is never YES red", async ({ page }) => {
  await page.goto("/");
  const fill = page.getByTestId("early-warning").locator(".meter .fill");
  await expect(fill).toHaveCSS("background-color", fixture() === "warning" ? "rgb(161, 92, 0)" : "rgb(58, 65, 74)");
});

test("the cards come straight after the question, then the count, the closest line and the dates", async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    const box = async (l: import("@playwright/test").Locator) => (await l.boundingBox())!;
    const order = [
      await box(page.getByRole("heading", { level: 1 })),
      await box(page.locator("section.cards")),
      await box(page.getByText(COUNT[fixture()], { exact: true })),
      ...(fixture() === "yes" ? [] : [await box(page.locator(".why"))]),
      await box(page.getByText(/^Updated 15 Dec 2026/)),
      await box(page.getByRole("heading", { level: 2, name: "Early warnings", exact: true })),
    ];
    for (let i = 1; i < order.length; i++) expect(order[i]!.y).toBeGreaterThanOrEqual(order[i - 1]!.y + order[i - 1]!.height);
  }
});

test("disagreeing indicators say so, and only then", async ({ page }) => {
  await page.goto("/");
  const sentence = page.getByText(DISAGREE, { exact: true });
  if (fixture() === "disagree") await expect(sentence).toBeVisible();
  else await expect(sentence).toHaveCount(0);
});

test("three cards share a row at 1440", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const tops = await page.locator("main article[data-verdict-card]").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(tops).toHaveLength(3);
  expect(new Set(tops).size).toBe(1);
});

test("cards stack in one column at 700", async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 900 });
  await page.goto("/");
  const lefts = await page.locator("main article[data-verdict-card]").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
  expect(new Set(lefts).size).toBe(1);
});

test("at 390 x 844 the early warning row is above the fold", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const box = await page.getByTestId("early-warning").boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y + box!.height).toBeLessThanOrEqual(844);
  if (fixture() === "disagree") await expect(page.getByText(DISAGREE, { exact: true })).toBeVisible();
});

test("phone rows are touch-sized and whole-row links", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const boxes = await page.locator("main article a[href^='#']").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  expect(boxes).toHaveLength(4);
  for (const h of boxes) expect(h).toBeGreaterThanOrEqual(44);
});

test("touch targets are at least 44 px high on desktop", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const heights = await page.locator("main a").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  for (const h of heights) expect(h).toBeGreaterThanOrEqual(44);
});

test("there is no horizontal scrolling at 320", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/");
  const widths = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(widths.scroll).toBeLessThanOrEqual(widths.client);
});

test("links show a visible focus ring", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.keyboard.press("Tab");
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle);
  expect(outline).not.toBe("none");
});

test("early warnings are their own section, headed more strongly than the verdict cards", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const heading = page.getByRole("heading", { level: 2, name: "Early warnings", exact: true });
  await expect(heading).toBeVisible();
  const size = (l: import("@playwright/test").Locator) => l.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  expect(await size(heading)).toBeGreaterThan(2 * (await size(page.locator("[data-verdict-card] h2").first())));
  expect(await page.locator(".band [data-testid='early-warning']").count()).toBe(0); // not on the verdicts' background
  await expect(page.getByTestId("early-warning")).toContainText("Our Australian version of the US Michez rule. The 0.35 line is our best guess.");
  await expect(page.getByTestId("early-warning").locator("h3")).toHaveCSS("background-color", "rgb(106, 90, 140)");
});
