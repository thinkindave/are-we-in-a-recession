import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { yesExplainer } from "../src/lib/copy";
import { loadSite, type GdpVerdict, type SiteData, type TrackRecord } from "../src/lib/data";
import { bannerState } from "../src/lib/timing";

const live = loadSite(join(resolve(__dirname, "../fixtures"), "live"));
const edit = (s: SiteData, f: (s: SiteData) => void): SiteData => {
  const c = structuredClone(s);
  f(c);
  return c;
};
const tech = live.verdicts.verdicts[0] as GdpVerdict;
const perCap = live.verdicts.verdicts[1] as GdpVerdict;
const rec = (f: (r: TrackRecord) => void): TrackRecord => edit(live, (s) => f(s.trackRecord)).trackRecord;

/** The pipeline caps falls at 2, so a long run still says falls: 2. `fired` are the confirming quarters, one fewer than the falls. */
const run = (m: GdpVerdict, period: string): GdpVerdict => ({ ...m, verdict: "YES", falls: 2, period }) as GdpVerdict;
const RUNS = {
  three: { period: "2027-06", fired: ["2027-03", "2027-06"] },
  four: { period: "2027-09", fired: ["2027-03", "2027-06", "2027-09"] },
  five: { period: "2027-12", fired: ["2027-03", "2027-06", "2027-09", "2027-12"] },
};

describe("item 2: a long current run is not history", () => {
  for (const [name, { period, fired }] of Object.entries(RUNS)) {
    it(`technical, ${name} falling quarters, earlier recession`, () => {
      const r = rec((t) => t.technical.periods.push(...fired));
      const text = yesExplainer(run(tech, period), r);
      expect(text).toContain("It last happened in the March and June quarters of 2020.");
      expect(text).not.toContain("2027");
    });
    it(`technical, ${name} falling quarters, no earlier recession`, () => {
      const r = rec((t) => (t.technical.periods = [...fired]));
      expect(yesExplainer(run(tech, period), r)).toContain("It has not happened since 1990, the start of our data.");
    });
    it(`per-capita, ${name} falling quarters, earlier run`, () => {
      const r = rec((t) => t.perCapita.periods.push(...fired));
      const text = yesExplainer(run(perCap, period), r);
      expect(text).toContain("This last happened in 2023 and 2024, when");
      expect(text).not.toContain("2027");
    });
    it(`per-capita, ${name} falling quarters, no earlier run`, () => {
      const r = rec((t) => (t.perCapita.periods = [...fired]));
      expect(yesExplainer(run(perCap, period), r)).toContain("has not happened since 1990");
    });
  }
});

describe("item 3: population growth is only said when it is true", () => {
  const said = "when population growth kept total GDP rising";
  it("is said on today's fixtures", () => {
    expect(yesExplainer(perCap, live.trackRecord)).toContain(said);
  });
  it("is left out when a technical recession quarter sits inside the per-capita run", () => {
    // the per-capita run is the 2023 June quarter (first fall) to the 2024 September quarter
    for (const p of ["2023-09", "2024-03", "2024-09"]) {
      const text = yesExplainer(perCap, rec((t) => t.technical.periods.push(p)));
      expect(text).toContain("This last happened in 2023 and 2024.");
      expect(text).not.toContain("population growth");
    }
    // a recession's first falling quarter counts too: 2023-06 is the fall before a 2023-09 confirmation
    expect(yesExplainer(perCap, rec((t) => t.technical.periods.push("2023-09")))).not.toContain("population");
  });
  it("is said when the nearest technical recession just misses the run", () => {
    expect(yesExplainer(perCap, rec((t) => t.technical.periods.push("2023-03")))).toContain(said); // falls in 2022-12 and 2023-03
    expect(yesExplainer(perCap, rec((t) => t.technical.periods.push("2025-03")))).toContain(said); // falls in 2024-12 and 2025-03
  });
});

describe("item 4: GDP per person behind on its own", () => {
  const gdp = { latest: "2026-12", nextRelease: "2027-06-02T00:30:00Z", nextPeriod: "2027-03" };
  const pc = { latest: "2026-09", nextRelease: "2027-03-03T00:30:00Z", nextPeriod: "2026-12" };
  const labour = { latest: "2027-01", nextRelease: "2027-03-18T00:30:00Z", nextPeriod: "2027-02" };
  const GDP_BEHIND = { latest: "2026-09", nextRelease: "2027-03-03T00:30:00Z", nextPeriod: "2026-12" };
  const RELEASE = Date.parse("2027-03-03T00:30:00Z");
  const at = (delta: number) => new Date(RELEASE + delta);
  const HOUR = 3_600_000;

  it("is silent before the release", () => {
    expect(bannerState(at(-8 * 24 * HOUR), { labour, gdp, gdp_per_person: pc })).toBeNull();
  });
  it("says updating from the release, as GDP does", () => {
    const s = bannerState(at(0), { labour, gdp, gdp_per_person: pc })!;
    expect(s.kind).toBe("updating");
    expect(s.source).toBe("gdp_per_person");
    expect(s.text).toBe("December quarter GDP per person data is out. Recalculating the per-capita verdict now; the number below is still the September quarter's.");
    expect(s.short).toBe("GDP per person data is out. Updating.");
  });
  it("says delayed three hours after, in the amber state", () => {
    expect(bannerState(at(3 * HOUR - 1), { labour, gdp, gdp_per_person: pc })?.kind).toBe("updating");
    const s = bannerState(at(3 * HOUR), { labour, gdp, gdp_per_person: pc })!;
    expect(s.kind).toBe("delayed");
    expect(s.text).toBe("GDP per person is delayed. The per-capita verdict uses September quarter figures until it arrives.");
    expect(s.short).toBe("GDP per person delayed. Showing September quarter.");
  });
  it("shows only the GDP message when both are behind", () => {
    const s = bannerState(at(4 * HOUR), { labour, gdp: GDP_BEHIND, gdp_per_person: pc })!;
    expect(s.source).toBe("gdp");
    expect(s.text).toContain("We couldn't process the latest GDP data yet.");
    expect(bannerState(at(0), { labour, gdp: GDP_BEHIND, gdp_per_person: pc })?.source).toBe("gdp");
  });
  it("is silent once GDP per person has caught up, and when the source is absent", () => {
    expect(bannerState(at(4 * HOUR), { labour, gdp, gdp_per_person: { ...pc, latest: "2026-12" } })).toBeNull();
    expect(bannerState(at(4 * HOUR), { labour, gdp })).toBeNull();
  });
  it("a jobs release due tomorrow does not hide the delay", () => {
    const soon = { latest: "2027-01", nextRelease: "2027-03-04T00:30:00Z", nextPeriod: "2027-02" };
    expect(bannerState(at(4 * HOUR), { labour: soon, gdp, gdp_per_person: pc })?.source).toBe("gdp_per_person");
  });
});
