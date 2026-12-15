import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { metaDescription } from "../src/lib/copy";
import { datasetJsonLd, scriptJson } from "../src/lib/seo";
import { answerLine, changelogItems, lastCheckedLine } from "../src/lib/copy";
import { loadSite, type ChangelogEntry, type SiteData } from "../src/lib/data";

const fixture = (name: string): SiteData => loadSite(resolve(__dirname, "..", "fixtures", name));
const withLog = (site: SiteData, changelog: ChangelogEntry[]): SiteData => ({ ...site, changelog });
const live = fixture("live");

const FORECAST: ChangelogEntry = { at: "2026-12-15T06:00:00Z", kind: "forecast", measure: "sahm", month: "2026-11", mean: 4.9, low: 4.7, high: 5.1 };

describe("answerLine", () => {
  it("says no, yes, or the split, in numbers from the data", () => {
    expect(answerLine(fixture("live"))).toBe("No, not on any of the three measures we track.");
    expect(answerLine(fixture("yes"))).toBe("Yes, on all three measures we track.");
    expect(answerLine(fixture("disagree"))).toBe("Yes on 1 of the 3 measures we track, no on the other 2.");
  });
  it("never says it depends", () => {
    for (const f of ["live", "yes", "warning", "disagree"]) expect(answerLine(fixture(f)).toLowerCase()).not.toContain("it depends");
  });
});

describe("lastCheckedLine", () => {
  it("is in Canberra time with the zone name", () => {
    expect(lastCheckedLine(live)).toBe("Last checked 15 Dec 2026, 5:00pm AEDT");
    const winter = { ...live, verdicts: { ...live.verdicts, generatedAt: "2026-07-01T12:21:00Z" } };
    expect(lastCheckedLine(winter)).toBe("Last checked 1 Jul 2026, 10:21pm AEST");
  });
});

describe("changelogItems", () => {
  it("writes a waiting forecast", () => {
    expect(changelogItems(withLog(live, [FORECAST]))).toEqual([
      { at: "2026-12-15T06:00:00Z", date: "15 Dec 2026", text: "Forecast for November unemployment: 4.9% (4.7–5.1%).", status: "Waiting for the figures" },
    ]);
  });
  it("joins a forecast and its result into one entry, right or missed", () => {
    const right: ChangelogEntry = { at: "2026-12-17T01:00:00Z", kind: "forecast-result", measure: "sahm", month: "2026-11", actual: 4.8, hit: true };
    const missed: ChangelogEntry = { ...right, actual: 5.3, hit: false };
    const a = changelogItems(withLog(live, [FORECAST, right]));
    expect(a).toHaveLength(1);
    expect(a[0]!.status).toBe("Right on 17 Dec: it came in at 4.8%.");
    expect(a[0]!.at).toBe(FORECAST.at);
    expect(a[0]!.date).toBe("15 Dec 2026");
    expect(changelogItems(withLog(live, [FORECAST, missed]))[0]!.status).toBe("Missed on 17 Dec: it came in at 5.3%.");
  });
  it("keeps a resolved forecast in the place it was made, and adds a year only when it differs", () => {
    const verdict: ChangelogEntry = { at: "2026-12-16T00:00:00Z", kind: "warning", measure: "jobs-hiring", from: "Quiet", to: "Warning", reading: 1, period: "2026-12-04" };
    const result: ChangelogEntry = { at: "2026-12-17T01:00:00Z", kind: "forecast-result", measure: "sahm", month: "2026-11", actual: 4.8, hit: true };
    expect(changelogItems(withLog(live, [FORECAST, verdict, result])).map((i) => i.date)).toEqual(["16 Dec 2026", "15 Dec 2026"]);
    const jan: ChangelogEntry = { ...FORECAST, month: "2027-01" };
    const janResult: ChangelogEntry = { ...result, month: "2027-01", at: "2027-02-18T01:00:00Z" };
    const [item] = changelogItems(withLog(live, [jan, janResult]));
    expect(item!.text).toBe("Forecast for January 2027 unemployment: 4.9% (4.7–5.1%).");
    expect(item!.status).toBe("Right on 18 Feb 2027: it came in at 4.8%.");
  });
  it("pairs two forecasts for different months with their own results", () => {
    const dec: ChangelogEntry = { at: "2027-01-10T06:00:00Z", kind: "forecast", measure: "sahm", month: "2026-12", mean: 5.0, low: 4.8, high: 5.2 };
    const novResult: ChangelogEntry = { at: "2026-12-17T01:00:00Z", kind: "forecast-result", measure: "sahm", month: "2026-11", actual: 4.8, hit: true };
    const decResult: ChangelogEntry = { at: "2027-01-21T01:00:00Z", kind: "forecast-result", measure: "sahm", month: "2026-12", actual: 5.5, hit: false };
    const items = changelogItems(withLog(live, [FORECAST, novResult, dec, decResult]));
    expect(items.map((i) => [i.text, i.status])).toEqual([
      ["Forecast for December 2026 unemployment: 5.0% (4.8–5.2%).", "Missed on 21 Jan: it came in at 5.5%."],
      ["Forecast for November unemployment: 4.9% (4.7–5.1%).", "Right on 17 Dec: it came in at 4.8%."],
    ]);
  });
  it("writes verdict, revision and warning sentences, newest first", () => {
    const log: ChangelogEntry[] = [
      { at: "2026-11-01T00:00:00Z", kind: "verdict", measure: "sahm", from: "NO", to: "YES", reading: 0.8, period: "2026-10" },
      { at: "2026-12-01T00:00:00Z", kind: "revision", measure: "per-capita", period: "2023-06", from: "NO", to: "YES" },
      { at: "2026-12-10T00:00:00Z", kind: "warning", measure: "jobs-hiring", from: "Quiet", to: "Warning", reading: 1, period: "2026-12-04" },
    ];
    const items = changelogItems(withLog(live, log));
    expect(items.map((i) => i.text)).toEqual([
      "Jobs and hiring changed from Quiet to Warning.",
      "The ABS revised its figures, which changes the June quarter 2023 answer for per-capita recession from NO to YES.",
      "Sahm indicator changed from NO to YES on October data.",
    ]);
    expect(items.every((i) => i.status === undefined)).toBe(true);
  });
  it("is empty when there are no changes", () => {
    expect(changelogItems(withLog(live, []))).toEqual([]);
  });
});

describe("search metadata", () => {
  it("has the exact meta description for live", () => {
    expect(metaDescription(live)).toBe("No on all three measures as of 15 Dec 2026: GDP up 0.3%, GDP per person down less than 0.1%, Sahm indicator 0.60 (trigger 0.75).");
  });
  it("escapes </ so a string can't end the JSON-LD script", () => {
    const out = scriptJson({ name: "</script><script>alert(1)</script>" });
    expect(out).not.toContain("</");
    expect(JSON.parse(out).name).toBe("</script><script>alert(1)</script>");
  });
  it("lists the ABS, RBA and Indeed pages the panels link to", () => {
    expect(datasetJsonLd(live).isBasedOn).toHaveLength(4);
    expect((datasetJsonLd(live).isBasedOn as string[]).some((u) => u === "https://www.rba.gov.au/statistics/tables/")).toBe(true);
  });
});
