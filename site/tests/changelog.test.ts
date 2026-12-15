import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { answerLine, changelogItems, lastUpdatedLine } from "../src/lib/copy";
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

describe("lastUpdatedLine", () => {
  it("is in Canberra time with the zone name", () => {
    expect(lastUpdatedLine(live)).toBe("Last updated 15 Dec 2026, 5:00pm AEDT");
    const winter = { ...live, verdicts: { ...live.verdicts, generatedAt: "2026-07-01T12:21:00Z" } };
    expect(lastUpdatedLine(winter)).toBe("Last updated 1 Jul 2026, 10:21pm AEST");
  });
});

describe("changelogItems", () => {
  it("writes a waiting forecast", () => {
    expect(changelogItems(withLog(live, [FORECAST]))).toEqual([
      { at: "2026-12-15T06:00:00Z", date: "15 Dec 2026", text: "Forecast for November unemployment: 4.9% (4.7–5.1%).", status: "Waiting for the figures" },
    ]);
  });
  it("joins a forecast and its result into one entry, right or missed", () => {
    const right: ChangelogEntry = { at: "2027-01-15T01:00:00Z", kind: "forecast-result", measure: "sahm", month: "2026-11", actual: 4.8, hit: true };
    const missed: ChangelogEntry = { ...right, actual: 5.3, hit: false };
    const a = changelogItems(withLog(live, [FORECAST, right]));
    expect(a).toHaveLength(1);
    expect(a[0]!.status).toBe("Right: it came in at 4.8%.");
    expect(changelogItems(withLog(live, [FORECAST, missed]))[0]!.status).toBe("Missed: it came in at 5.3%.");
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
