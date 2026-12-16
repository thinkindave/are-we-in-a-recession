import { expect, test } from "./fixtures";

const UPDATING = "November jobs data is out. Recalculating the Sahm verdict now; the numbers below are still October's.";
const DELAYED = "We couldn't process the latest jobs data yet. The verdict below is from October and will update once fixed.";

/** Moves the page's clock and makes the page look again, as it does when the tab comes back. */
async function at(page: import("@playwright/test").Page, iso: string) {
  await page.clock.setFixedTime(new Date(iso));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
}
const banner = (page: import("@playwright/test").Page) => page.locator("[data-banner] .bar");

test("a slow check for a newer page can't put an older notice back", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route("**/status.json", async (route) => {
    await held;
    await route.fulfill({ status: 503 });
  });
  await page.goto("/");
  await at(page, "2026-12-17T03:29:59.999Z"); // asks the server, which is slow
  await at(page, "2026-12-17T03:30:00Z"); // too soon to ask again, so this one shows straight away
  await expect(banner(page)).toHaveText(DELAYED, { useInnerText: true });
  const answered = page.waitForResponse("**/status.json");
  release();
  await answered;
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  expect(await banner(page).innerText()).toBe(DELAYED);
});

for (const timezoneId of ["Australia/Perth", "Europe/London", "Australia/Sydney"]) {
  test.describe(`browser set to ${timezoneId}`, () => {
    test.use({ timezoneId });

    test("the notice appears at the release and not before, and the list drops the release and always says AEDT", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto("/");
      const list = page.locator("#upcoming li");
      await expect(banner(page)).toBeHidden();
      await expect(list.first()).toContainText("Thursday 17 December 2026, 11:30am AEDT");
      await expect(list.first()).toContainText("November jobs figures. Updates the Sahm indicator and the jobs and hiring early warning.");
      await at(page, "2026-12-17T00:29:59.999Z");
      await expect(banner(page)).toBeHidden();
      await expect(list.first()).toBeVisible();
      await at(page, "2026-12-17T00:30:00Z");
      await expect(banner(page)).toHaveText(UPDATING, { useInnerText: true });
      await expect(list.first()).toBeHidden();
      await expect(list.nth(1)).toContainText("December quarter GDP figures");
      await at(page, "2026-12-17T03:29:59.999Z");
      await expect(banner(page)).toHaveText(UPDATING, { useInnerText: true });
      await at(page, "2026-12-17T03:30:00Z");
      await expect(banner(page)).toHaveText(DELAYED, { useInnerText: true });
      await at(page, "2027-03-03T00:30:00Z"); // every listed release is out: no empty heading left behind
      await expect(page.locator("#upcoming")).toBeHidden();
    });
  });
}

test("the notice corrects itself every 60 seconds", async ({ page }) => {
  await page.goto("/");
  await expect(banner(page)).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(new Date("2026-12-17T00:30:00Z"));
  await page.clock.fastForward(60_000);
  await expect(banner(page)).toHaveText(UPDATING, { useInnerText: true });
});

test("the notice text is only touched when it really changes", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await at(page, "2026-12-17T03:30:00Z");
  await expect(banner(page)).toHaveText(DELAYED, { useInnerText: true });
  await page.evaluate(() => {
    (window as any).__changes = 0;
    new MutationObserver((records) => ((window as any).__changes += records.length)).observe(document.querySelector("[data-banner]")!, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
  });
  await page.clock.fastForward(60_000);
  await at(page, "2026-12-17T03:34:00Z");
  expect(await page.evaluate(() => (window as any).__changes)).toBe(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test("the short form fits on one line and is the only one read out", async ({ page }) => {
    await page.goto("/");
    const bar = banner(page);
    await at(page, "2026-12-17T00:30:00Z");
    await expect(bar).toBeVisible();
    const fit = await page.locator("[data-banner] .inner").evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth, height: el.getBoundingClientRect().height }));
    expect(fit.scroll).toBeLessThanOrEqual(fit.client);
    expect(fit.height).toBeLessThan(44);
    await expect(page.locator("[data-banner-long]")).toBeHidden();
    for (const [iso, text] of [
      ["2026-12-17T00:30:00Z", "Jobs data is out. Updating the Sahm verdict."],
      ["2026-12-17T03:30:00Z", "Latest jobs data delayed. Showing October."],
    ] as const) {
      await at(page, iso);
      await expect.poll(() => bar.evaluate((el) => (el as HTMLElement).innerText)).toBe(text); // the page updates a moment after the clock moves
      const one = await page.locator("[data-banner] .inner").evaluate((el) => el.scrollWidth <= el.clientWidth);
      expect(one).toBe(true);
    }
  });
});

test.describe("when no release is near", () => {
  test.use({ now: "2026-11-01T00:00:00Z" });
  test("the banner takes no space", async ({ page }) => {
    await page.goto("/");
    await expect(banner(page)).toBeHidden();
    const height = await page.locator("[data-banner]").evaluate((el) => el.getBoundingClientRect().height);
    expect(height).toBe(0);
  });
});

test.describe("60 days on (labour and job ads stale, GDP not yet)", () => {
  test.use({ now: "2027-02-13T07:00:00Z" });
  test("only the data past its stale time greys out", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("[data-verdict-card][data-stale]")).toHaveCount(1);
    await expect(page.locator("[data-verdict-card][data-source='labour']")).toHaveAttribute("data-stale", "");
    await expect(page.locator("[data-verdict-card][data-source='gdp'][data-stale]")).toHaveCount(0);
  });
});

test.describe("when the daily update has died", () => {
  test.use({ now: "2027-03-11T00:00:00Z" });

  test("every card is stale with no rebuild, and the verdict words stay", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const cards = page.locator("[data-verdict-card]");
    await expect(page.locator("[data-verdict-card][data-stale]")).toHaveCount(3);
    await expect(page.locator("[data-testid='early-warning'][data-stale]")).toHaveCount(1);
    const lines = page.locator("[data-stale-line]");
    await expect(lines).toHaveText([
      "Data is 7 days late. Last good: September quarter.",
      "Data is 7 days late. Last good: September quarter.",
      "Data is 83 days late. Last good: October.",
      "Data is 83 days late. Last good: 4 Dec.",
    ]);
    const words = await page.locator("[data-verdict]").allInnerTexts();
    expect(words).toHaveLength(3);
    for (const w of words) expect(["YES", "NO"]).toContain(w);
    await expect(cards.first().locator("h2")).toHaveCSS("background-color", "rgb(107, 115, 126)");
    await expect(banner(page)).toHaveText(DELAYED, { useInnerText: true });
  });

  test("a YES stays red", async ({ page }) => {
    test.skip(test.info().project.name !== "yes", "yes fixture only");
    await page.goto("/");
    const verdicts = page.locator("[data-verdict]");
    await expect(page.locator("[data-verdict-card][data-stale]")).toHaveCount(3);
    for (let i = 0; i < 3; i++) await expect(verdicts.nth(i)).toHaveCSS("color", "rgb(180, 54, 31)");
  });

  test("phone rows carry a short stale note", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    const notes = page.locator("[data-stale-short]");
    await expect(notes).toHaveText(["7 days late", "7 days late", "83 days late", "83 days late"]);
    for (let i = 0; i < 4; i++) await expect(notes.nth(i)).toBeVisible();
    await expect(page.locator("[data-stale-line]").first()).toBeHidden();
  });
});

test.describe("chart tooltips", () => {
  test.use({ hasTouch: true });

  test("tapping a point shows its period and value", async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.goto("/");
    await page.evaluate(() => ((document.querySelector("#sahm") as HTMLDetailsElement).open = true));
    const svg = page.locator("#sahm .chart .svg.desktop svg").last();
    const last = svg.locator("circle[data-period]").last();
    await last.tap();
    await expect(page.locator(".chart-tip")).toHaveText(/^October 2026: \d\.\d\d$/);
    await expect(svg.locator("text.latest")).toHaveCount(1); // the printed label is still there
    await page.touchscreen.tap(5, 5);
    await expect(page.locator(".chart-tip")).toBeHidden();
    await page.locator("#sahm .chart .svg.desktop svg").first().locator("circle[data-period]").last().tap();
    await expect(page.locator(".chart-tip")).toHaveText(/^October 2026: \d\.\d\d%$/);
  });

  test("a chart takes one tab stop, arrow keys move between bars and Escape closes", async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.goto("/");
    await page.evaluate(() => ((document.querySelector("#technical") as HTMLDetailsElement).open = true));
    const svg = page.locator("#technical .chart .svg.desktop svg");
    expect(await page.locator("#technical [tabindex='0']:visible").count()).toBe(1);
    await svg.focus();
    const tip = page.locator(".chart-tip");
    await expect(tip).toHaveText(/^September quarter 2026: (up|down|no change)/);
    await page.keyboard.press("ArrowLeft");
    await expect(tip).toHaveText(/^June quarter 2026: (up|down|no change)/);
    await page.keyboard.press("Home");
    await expect(tip).toContainText("quarter");
    await page.keyboard.press("Escape");
    await expect(tip).toBeHidden();
  });

  test("turning the phone or resizing past a change of drawing closes the tooltip", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.locator("#technical > summary").click();
    // hovered, not focused: a focused chart also gets a blur when it is hidden, but not in every browser
    await page.locator("#technical .chart svg:visible").dispatchEvent("pointermove", { pointerType: "mouse", clientX: 200, clientY: 200 });
    await expect(page.locator(".chart-tip")).toBeVisible();
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator(".chart-tip")).toBeHidden();
    await page.mouse.wheel(0, 50);
    await expect(page.locator(".chart-tip")).toBeHidden();
  });

  test("the tooltip stays inside a 320 px screen at both ends of every chart", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto("/");
    await page.evaluate(() => document.querySelectorAll("details.panel").forEach((d) => ((d as HTMLDetailsElement).open = true)));
    const svgs = page.locator(".chart svg[data-tip-chart]:visible");
    expect(await svgs.count()).toBe(5);
    for (let i = 0; i < 5; i++) {
      await svgs.nth(i).focus();
      for (const key of ["Home", "End"]) {
        await page.keyboard.press(key);
        const box = (await page.locator(".chart-tip").boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(320);
      }
    }
  });
});

test("the page's JavaScript, inline included, is under 100 KB", async ({ page }) => {
  let total = 0;
  page.on("response", async (response) => {
    if (response.request().resourceType() === "script") total += (await response.body()).length;
  });
  await page.goto("/", { waitUntil: "networkidle" });
  total += await page.evaluate(() =>
    [...document.scripts].filter((s) => !s.src).reduce((n, s) => n + new TextEncoder().encode(s.textContent ?? "").length, 0),
  );
  console.log(`total page JavaScript: ${total} bytes`);
  expect(total).toBeGreaterThan(0);
  expect(total).toBeLessThan(100 * 1024);
});

// ---------- a bad date or missing attribute must not switch the warning off ----------

type Pg = import("@playwright/test").Page;
async function mutateHtml(page: Pg, edit: (html: string) => string) {
  await page.route("**/", async (route) => {
    const response = await route.fetch();
    const { "content-length": _drop, ...headers } = response.headers();
    await route.fulfill({ status: response.status(), headers, body: edit(await response.text()) });
  });
}
const LABOUR = 'data-stale-after="2026-12-24T00:30:00Z"';

const BROKEN: [string, (html: string) => string][] = [
  ["an invalid data-stale-after on one card", (h) => h.replace(LABOUR, 'data-stale-after="not a date"')],
  ["a missing data-stale-after on one card", (h) => h.replace(LABOUR, "")],
];

for (const [name, edit] of BROKEN) {
  test.describe(name, () => {
    test("that card is stale, the others go stale on time, and a tab left open still updates", async ({ page }) => {
      await mutateHtml(page, edit);
      await page.goto("/");
      const sahm = page.locator("[data-verdict-card][data-source='labour']");
      const gdp = page.locator("[data-verdict-card][data-source='gdp']").first();
      const ads = page.locator("[data-testid='early-warning']");
      // 15 Dec: only the broken card is stale, and it says so without NaN or undefined.
      await expect(sahm).toHaveAttribute("data-stale", "");
      await expect(sahm.locator("[data-stale-line]")).toHaveText("This data may be out of date.");
      await expect(sahm.locator("[data-stale-short]")).toHaveText("may be out of date");
      await expect(gdp).not.toHaveAttribute("data-stale", "");
      await expect(ads).not.toHaveAttribute("data-stale", "");
      // The tab stays open; time passes to 13 Feb. Job ads go stale, GDP does not.
      await page.clock.setFixedTime(new Date("2027-02-13T07:00:00Z"));
      await page.clock.fastForward(60_000);
      await expect(ads).toHaveAttribute("data-stale", "");
      await expect(ads.locator("[data-stale-line]")).toHaveText(/^Data is \d+ days late\. Last good: 4 Dec\.$/);
      await expect(gdp).not.toHaveAttribute("data-stale", "");
      // And on to March: GDP goes stale at the right time.
      await page.clock.setFixedTime(new Date("2027-03-10T00:30:00Z"));
      await page.clock.fastForward(60_000);
      await expect(gdp).toHaveAttribute("data-stale", "");
      await expect(gdp.locator("[data-stale-line]")).toHaveText("Data is 7 days late. Last good: September quarter.");
      const all = await page.locator("main").innerText();
      expect(all).not.toMatch(/NaN|undefined/);
    });
  });
}

test.describe("malformed data-releases", () => {
  test("the stale warning still works", async ({ page }) => {
    await mutateHtml(page, (h) => h.replace(/data-releases="[^"]*"/, 'data-releases="{oops"'));
    await page.goto("/");
    await page.clock.setFixedTime(new Date("2027-03-11T00:00:00Z"));
    await page.clock.fastForward(60_000);
    await expect(page.locator("[data-verdict-card][data-stale]")).toHaveCount(3);
    await expect(page.locator("[data-testid='early-warning'][data-stale]")).toHaveCount(1);
  });
});

test("the delayed banner is amber, never YES red", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await at(page, "2026-12-17T03:30:00Z");
  await expect(banner(page)).toHaveText(DELAYED, { useInnerText: true });
  await expect(banner(page)).toHaveCSS("background-color", "rgb(255, 244, 229)");
  await expect(banner(page)).toHaveCSS("color", "rgb(92, 58, 0)");
  await expect(banner(page)).toHaveCSS("font-weight", "600");
});

test.describe("phone stale notes", () => {
  test.use({ now: "2027-03-11T00:00:00Z", viewport: { width: 390, height: 844 } });
  test("each note is a single line, whole", async ({ page }) => {
    await page.goto("/");
    const notes = page.locator("[data-stale-short]");
    await expect(notes).toHaveCount(4);
    for (let i = 0; i < 4; i++) {
      const note = notes.nth(i);
      await expect(note).toBeVisible();
      const lines = await note.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
      });
      expect(lines).toBe(1);
    }
  });
});

test("GDP per person alone behind: updating, then delayed, with a phone version; both behind shows only GDP", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const set = (gdpLatest: string) =>
    page.evaluate((latest) => {
      const el = document.querySelector<HTMLElement>("[data-banner]")!;
      const r = JSON.parse(el.dataset.releases!);
      r.labour = { latest: "2027-01", nextRelease: "2027-03-18T00:30:00Z", nextPeriod: "2027-02" };
      r.gdp.latest = latest;
      el.dataset.releases = JSON.stringify(r);
    }, gdpLatest);
  await set("2026-12"); // GDP has moved; GDP per person has not
  await at(page, "2027-03-03T00:30:00Z");
  await expect(banner(page)).toHaveText("December quarter GDP per person data is out. Recalculating the per-capita verdict now; the number below is still the September quarter's.", { useInnerText: true });
  await at(page, "2027-03-03T03:30:00Z");
  await expect(banner(page)).toHaveText("GDP per person is delayed. The per-capita verdict uses September quarter figures until it arrives.", { useInnerText: true });
  await expect(page.locator("[data-banner]")).toHaveAttribute("data-kind", "delayed");
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(banner(page)).toHaveText("GDP per person delayed. Showing September quarter.", { useInnerText: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await set("2026-09"); // both behind
  await at(page, "2027-03-03T03:31:00Z");
  await expect(banner(page)).toHaveText("We couldn't process the latest GDP data yet. The verdicts below are from the September quarter and will update once fixed.", { useInnerText: true });
});
