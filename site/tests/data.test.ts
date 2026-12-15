import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadSite } from "../src/lib/data";

const FIXTURES = resolve(__dirname, "../fixtures");
const temps: string[] = [];

function copyOf(name: string, edit?: (verdicts: any) => void): string {
  const dir = mkdtempSync(join(tmpdir(), "site-data-"));
  temps.push(dir);
  cpSync(join(FIXTURES, name), dir, { recursive: true });
  if (edit) {
    const file = join(dir, "verdicts.json");
    const verdicts = JSON.parse(readFileSync(file, "utf-8"));
    edit(verdicts);
    writeFileSync(file, JSON.stringify(verdicts));
  }
  return dir;
}

afterEach(() => {
  while (temps.length) rmSync(temps.pop()!, { recursive: true, force: true });
});

describe("loadSite", () => {
  it("loads the live fixture with no YES verdicts", () => {
    const site = loadSite(join(FIXTURES, "live"));
    expect(site.verdicts.yesCount).toBe(0);
    expect(site.verdicts.totalCount).toBe(3);
    expect(site.verdicts.verdicts.map((v) => v.id)).toEqual(["technical", "per-capita", "sahm"]);
    expect(site.charts.sahm.points.length).toBeGreaterThan(0);
    expect(site.trackRecord.sahm.rows.length).toBeGreaterThan(0);
    expect(site.changelog.length).toBeGreaterThan(0);
  });

  it.each([
    ["yes", 3],
    ["disagree", 1],
    ["warning", 0],
  ])("loads the %s fixture with yesCount %i", (name, count) => {
    expect(loadSite(join(FIXTURES, name)).verdicts.yesCount).toBe(count);
  });

  it("reads DATA_DIR when no directory is given", () => {
    process.env.DATA_DIR = join(FIXTURES, "yes");
    try {
      expect(loadSite().verdicts.yesCount).toBe(3);
    } finally {
      delete process.env.DATA_DIR;
    }
  });

  it("names the file and field when sahm.threshold is missing", () => {
    const dir = copyOf("live", (v) => delete v.verdicts[2].threshold);
    expect(() => loadSite(dir)).toThrow("verdicts.json: verdicts[2].threshold is missing");
  });

  it("throws when yesCount does not match the YES verdicts", () => {
    const dir = copyOf("live", (v) => (v.yesCount = 2));
    expect(() => loadSite(dir)).toThrow(/verdicts\.json: yesCount is 2 but 0 verdicts are YES/);
  });

  it("throws when totalCount is not 3", () => {
    const dir = copyOf("live", (v) => (v.totalCount = 4));
    expect(() => loadSite(dir)).toThrow(/verdicts\.json: totalCount/);
  });

  it("throws when the ids are not the expected ones", () => {
    const dir = copyOf("live", (v) => (v.verdicts[1].id = "other"));
    expect(() => loadSite(dir)).toThrow(/verdicts\.json: verdicts\[1\]\.id/);
  });

  it("names the file when it is missing", () => {
    const dir = copyOf("live");
    rmSync(join(dir, "charts.json"));
    expect(() => loadSite(dir)).toThrow(/charts\.json/);
  });

  describe("changelog entries", () => {
    const base = { at: "2026-12-15T06:00:00Z" };
    const valid = [
      { ...base, kind: "verdict", measure: "sahm", from: "NO", to: "YES", reading: 0.81, period: "2026-11" },
      { ...base, kind: "warning", measure: "jobs-hiring", from: "Quiet", to: "Warning", reading: 0.41, period: "2026-12-04" },
      { ...base, kind: "revision", measure: "technical", period: "2026-06", from: "NO", to: "YES" },
      { ...base, kind: "forecast", measure: "sahm", month: "2026-11", mean: 4.9, low: 4.7, high: 5.1 },
      { ...base, kind: "forecast-result", measure: "sahm", month: "2026-11", actual: 4.9, hit: true },
    ];

    function withChangelog(entries: unknown[]): string {
      const dir = copyOf("live");
      writeFileSync(join(dir, "changelog.json"), JSON.stringify(entries));
      return dir;
    }

    it("loads one valid entry of each kind", () => {
      expect(loadSite(withChangelog(valid)).changelog).toHaveLength(5);
    });

    it("names the field when a forecast has no mean", () => {
      const { mean, ...rest } = valid[3] as any;
      expect(() => loadSite(withChangelog([rest]))).toThrow("changelog.json: [0].mean is missing");
    });

    it("throws on an unknown kind, naming it", () => {
      expect(() => loadSite(withChangelog([{ ...base, kind: "mystery", measure: "sahm" }]))).toThrow(
        /changelog\.json: \[0\]\.kind is "mystery"/,
      );
    });
  });

  it.each([
    ["generatedAt", (v: any) => (v.generatedAt = "yesterday"), "verdicts.json: generatedAt is not a date"],
    ["generatedAt (impossible day)", (v: any) => (v.generatedAt = "2026-02-31T00:00:00Z"), "verdicts.json: generatedAt is not a date"],
    ["labour staleAfter", (v: any) => (v.sources.labour.staleAfter = "soon"), "verdicts.json: sources.labour.staleAfter is not a date"],
    ["gdp staleAfter", (v: any) => (v.sources.gdp.staleAfter = ""), "verdicts.json: sources.gdp.staleAfter is not a date"],
    ["job_ads staleAfter", (v: any) => (v.sources.job_ads.staleAfter = "25/12/2026"), "verdicts.json: sources.job_ads.staleAfter is not a date"],
    ["nextRelease", (v: any) => (v.sources.labour.nextRelease = "Thursday"), "verdicts.json: sources.labour.nextRelease is not a date"],
    ["gdp_per_person staleAfter", (v: any) => (v.sources.gdp_per_person.staleAfter = "soon"), "verdicts.json: sources.gdp_per_person.staleAfter is not a date"],
    ["gdp_per_person nextRelease", (v: any) => (v.sources.gdp_per_person.nextRelease = "March"), "verdicts.json: sources.gdp_per_person.nextRelease is not a date"],
    ["dataUpdatedAt", (v: any) => (v.dataUpdatedAt = "recently"), "verdicts.json: dataUpdatedAt is not a date"],
    ["dataUpdatedAt after generatedAt", (v: any) => (v.dataUpdatedAt = "2026-12-16T00:00:00Z"), "verdicts.json: dataUpdatedAt is after generatedAt"],
  ])("rejects an unparseable %s", (_name, edit, message) => {
    expect(() => loadSite(copyOf("live", edit))).toThrow(message);
  });

  it("needs the new verdicts fields", () => {
    expect(() => loadSite(copyOf("live", (v) => delete v.dataUpdatedAt))).toThrow("verdicts.json: dataUpdatedAt is missing");
    expect(() => loadSite(copyOf("live", (v) => delete v.sources.gdp_per_person))).toThrow("verdicts.json: sources.gdp_per_person is missing");
  });

  it("gives the per-capita verdict its own source", () => {
    const site = loadSite(join(FIXTURES, "live"));
    expect(site.verdicts.verdicts.map((v) => v.source)).toEqual(["gdp", "gdp_per_person", "labour"]);
    expect(() => loadSite(copyOf("live", (v) => (v.verdicts[1].source = "gdp")))).toThrow('verdicts[1].source is "gdp" but must be "gdp_per_person"');
  });

  it("accepts a dataUpdatedAt equal to generatedAt", () => {
    expect(() => loadSite(copyOf("live", (v) => (v.dataUpdatedAt = v.generatedAt)))).not.toThrow();
  });

  describe("charts.json forecast fields", () => {
    function withCharts(edit: (charts: any) => void): string {
      const dir = copyOf("live");
      const file = join(dir, "charts.json");
      const charts = JSON.parse(readFileSync(file, "utf-8"));
      edit(charts);
      writeFileSync(file, JSON.stringify(charts));
      return dir;
    }
    it("reads rbaPublished and loggedAt", () => {
      const site = loadSite(join(FIXTURES, "live"));
      expect(site.charts.sahm.rbaPublished).toBe("2026-11");
      expect(site.charts.sahm.forecast.loggedAt).toBe("2026-12-15T06:00:00Z");
    });
    it("accepts a null loggedAt and an empty RBA path", () => {
      expect(() => loadSite(withCharts((c) => { c.sahm.forecast.loggedAt = null; c.sahm.paths.rba = []; }))).not.toThrow();
    });
    it.each([
      ["rbaPublished missing", (c: any) => delete c.sahm.rbaPublished, "charts.json: sahm.rbaPublished is missing"],
      ["rbaPublished not a month", (c: any) => (c.sahm.rbaPublished = "November"), "charts.json: sahm.rbaPublished is not a month"],
      ["rbaPublished impossible month", (c: any) => (c.sahm.rbaPublished = "2026-13"), "charts.json: sahm.rbaPublished is not a month"],
      ["loggedAt missing", (c: any) => delete c.sahm.forecast.loggedAt, "charts.json: sahm.forecast.loggedAt is missing"],
      ["loggedAt not a date", (c: any) => (c.sahm.forecast.loggedAt = "Tuesday"), "charts.json: sahm.forecast.loggedAt is not a date"],
    ])("rejects %s", (_name, edit, message) => {
      expect(() => loadSite(withCharts(edit))).toThrow(message);
    });
  });

  it("accepts a null nextRelease", () => {
    expect(() => loadSite(copyOf("live", (v) => (v.sources.job_ads.nextRelease = null)))).not.toThrow();
  });
});
