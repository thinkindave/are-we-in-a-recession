import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { metaDescription } from "../src/lib/copy";
import { datasetJsonLd, scriptJson } from "../src/lib/seo";
import { changelogItems, lastCheckedLine } from "../src/lib/copy";
import { loadSite, type ChangelogEntry, type SiteData } from "../src/lib/data";

const fixture = (name: string): SiteData => loadSite(resolve(__dirname, "..", "fixtures", name));
const withLog = (site: SiteData, changelog: ChangelogEntry[]): SiteData => ({ ...site, changelog });
const live = fixture("live");

describe("lastCheckedLine", () => {
  it("is in Canberra time with the zone name", () => {
    expect(lastCheckedLine(live)).toBe("Last checked 15 Dec 2026, 5:00pm AEDT");
    const winter = { ...live, verdicts: { ...live.verdicts, generatedAt: "2026-07-01T12:21:00Z" } };
    expect(lastCheckedLine(winter)).toBe("Last checked 1 Jul 2026, 10:21pm AEST");
  });
});

describe("changelogItems", () => {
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
  });
  it("is empty when there are no changes", () => {
    expect(changelogItems(withLog(live, []))).toEqual([]);
  });
});

describe("search metadata", () => {
  it("has the exact meta description for live", () => {
    expect(metaDescription(live)).toBe("No on all three indicators as of 15 Dec 2026: GDP up 0.3%, GDP per person down less than 0.1%, Sahm indicator 0.60 (trigger 0.75).");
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
