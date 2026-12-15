import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { lastCheckedLine, metaDescription, metaTitle, needLine, phoneLine, phonePeriod, updatedLine, yesExplainer } from "../src/lib/copy";
import { loadSite, type GdpVerdict, type JobsWarning, type SahmVerdict, type SiteData, type TrackRecord } from "../src/lib/data";
import { sahmChart, sahmKey } from "../src/lib/charts/lines";
import { forecastLine, whyParts, RBA_STAFF_NOTE } from "../src/lib/panels";
import { datasetJsonLd, sitemapXml } from "../src/lib/seo";
import { isNewer } from "../src/lib/timing";

const live = loadSite(join(resolve(__dirname, "../fixtures"), "live"));
const edit = (s: SiteData, f: (s: SiteData) => void): SiteData => {
  const c = structuredClone(s);
  f(c);
  return c;
};
const [tech, perCap, sahm] = live.verdicts.verdicts;
const jobs = live.verdicts.warnings[0];

describe("item 1: updated is dataUpdatedAt", () => {
  const later = edit(live, (s) => (s.verdicts.generatedAt = "2026-12-23T06:00:00Z"));
  it("adds Checked only when generatedAt is on a later Canberra day", () => {
    expect(updatedLine(live)).toBe("Updated 15 Dec 2026");
    expect(updatedLine(later)).toBe("Updated 15 Dec 2026 · Checked 23 Dec 2026");
    const night = edit(live, (s) => (s.verdicts.generatedAt = "2026-12-15T14:30:00Z")); // 1:30am on the 16th in Canberra
    expect(updatedLine(night)).toBe("Updated 15 Dec 2026 · Checked 16 Dec 2026");
    expect(updatedLine(later, false)).toBe("Updated 15 Dec 2026");
  });
  it("keeps title and description on dataUpdatedAt", () => {
    expect(metaTitle(later)).toBe(metaTitle(live));
    expect(metaDescription(later)).toBe(metaDescription(live));
    expect(metaTitle(live)).toContain("15 Dec 2026");
    expect(metaDescription(live)).toContain("as of 15 Dec 2026");
  });
  it("the footer uses generatedAt; JSON-LD and sitemap use dataUpdatedAt", () => {
    expect(lastCheckedLine(live)).toBe("Last checked 15 Dec 2026, 5:00pm AEDT");
    expect(lastCheckedLine(later)).toBe("Last checked 23 Dec 2026, 5:00pm AEDT");
    expect(datasetJsonLd(later).dateModified).toBe(live.verdicts.dataUpdatedAt);
    expect(sitemapXml(later)).toContain(`<lastmod>${live.verdicts.dataUpdatedAt}</lastmod>`);
    expect(sitemapXml(later)).not.toContain("2026-12-23");
  });
});

describe("item 2: the period a phone row covers", () => {
  it("names the quarter, month or last day", () => {
    expect(`${phoneLine(tech)} · ${phonePeriod(tech)}`).toBe("0 of 2 falls needed · Sep quarter");
    expect(`${phoneLine(sahm)} · ${phonePeriod(sahm)}`).toBe("0.60 of the 0.75 needed · Oct");
    expect(`${phoneLine(jobs)} · ${phonePeriod(jobs)}`).toBe("0.01 of 0.35 · to 4 Dec");
  });
});

describe("item 3: the forecast sentence", () => {
  it("says locked only when logged", () => {
    expect(forecastLine(sahm, live.charts.sahm.forecast)).toContain("Our forecast, locked before release: 4.9% (4.7–5.1%).");
    const unlogged = { ...live.charts.sahm.forecast, loggedAt: null };
    const text = forecastLine(sahm, unlogged)!;
    expect(text).toContain("Our forecast: 4.9% (4.7–5.1%).");
    expect(text).not.toContain("locked");
    expect(forecastLine({ ...sahm, period: "2026-11" }, unlogged)).toBeNull();
  });
});

describe("item 4: the RBA edition and short paths", () => {
  const li = (k: string) => [...k.matchAll(/<li>(.*?)<\/li>/g)].map((m) => m[1]!.replace(/<svg.*?<\/svg>/, "").replace(/<[^>]+>/g, "").replace(/&#39;/g, "'"));
  it("names the edition", () => {
    expect(li(sahmKey(live.charts.sahm))[1]).toBe("If the RBA's November 2026 forecast holds");
    expect(li(sahmKey({ ...live.charts.sahm, rbaPublished: "2027-02" }))[1]).toBe("If the RBA's February 2027 forecast holds");
  });
  it("copes with a one-point and an empty RBA path", () => {
    const one = { ...live.charts.sahm, paths: { ...live.charts.sahm.paths, rba: live.charts.sahm.paths.rba.slice(0, 1) } };
    expect(() => sahmChart(one)).not.toThrow();
    expect(li(sahmKey(one))).toContain("If the RBA's November 2026 forecast holds");
    const none = { ...live.charts.sahm, paths: { ...live.charts.sahm.paths, rba: [] } };
    expect(li(sahmKey(none)).join("|")).not.toContain("RBA");
    expect(sahmChart(none)).not.toContain("RBA forecast holds");
  });
});

describe("item 5: yesExplainer from the track record", () => {
  const rec = (f: (r: TrackRecord) => void): TrackRecord => edit(live, (s) => f(s.trackRecord)).trackRecord;
  const yesTech = { ...tech, verdict: "YES", falls: 2, period: "2027-03" } as GdpVerdict;
  const yesPc = { ...perCap, verdict: "YES", falls: 2, period: "2027-03" } as GdpVerdict;
  const yesSahm = { ...sahm, verdict: "YES" } as SahmVerdict;
  it("reads as before on the fixtures", () => {
    expect(yesExplainer(tech, live.trackRecord)).toContain("It last happened in the March and June quarters of 2020. It looks backwards");
    expect(yesExplainer(perCap, live.trackRecord)).toContain("This last happened in 2023 and 2024, when population growth");
    expect(yesExplainer(yesSahm, live.trackRecord)).toBe("Since 1978 this has fired in the 1982, 1990 and 2020 recessions and the 2009 slowdown, and once with no downturn, in 2001.");
  });
  it("technical after a 2027 recession leaves out the current run", () => {
    const r = rec((t) => t.technical.periods.push("2027-03"));
    expect(yesExplainer(yesTech, r)).toContain("It last happened in the March and June quarters of 2020.");
    const three = { ...yesTech, period: "2027-06" } as GdpVerdict; // three falling quarters: falls stays at the pipeline's cap of 2
    expect(yesExplainer(three, rec((t) => t.technical.periods.push("2027-03", "2027-06")))).toContain("quarters of 2020.");
    const crossYear = rec((t) => t.technical.periods.push("2019-03"));
    expect(yesExplainer(tech, crossYear)).toContain("It last happened in the December quarter of 2018 and the March quarter of 2019. ");
  });
  it("technical with no past case", () => {
    const r = rec((t) => (t.technical.periods = []));
    expect(yesExplainer(yesTech, r)).toContain("It has not happened since 1990, the start of our data.");
  });
  it("per-capita twice", () => {
    const r = rec((t) => t.perCapita.periods.push("2027-03"));
    expect(yesExplainer(yesPc, r)).toContain("This last happened in 2023 and 2024, when");
    const second = rec((t) => t.perCapita.periods.push("2025-06", "2025-09"));
    expect(yesExplainer(perCap, second)).toContain("This last happened in 2025, when");
    expect(yesExplainer(perCap, rec((t) => (t.perCapita.periods = [])))).toContain("has not happened since 1990");
  });
  it("sahm after another false alarm, none, and one", () => {
    const two = rec((t) => t.sahm.rows.splice(8, 0, { years: "2025", event: "No recession", ours: "False alarm", us: "False alarm" }));
    expect(yesExplainer(yesSahm, two)).toBe("Since 1978 this has fired in the 1982, 1990 and 2020 recessions and the 2009 slowdown, and twice with no downturn, in 2001 and 2025.");
    const many = rec((t) => t.sahm.rows.splice(8, 0, { years: "2025", event: "No recession", ours: "False alarm (×2)", us: "x" }));
    expect(yesExplainer(yesSahm, many)).toContain("3 times with no downturn, in 2001 and 2025.");
    const none = rec((t) => (t.sahm.rows = [{ years: "2026", event: "Now", ours: "Not yet (0.60)", us: "Crossed in October" }]));
    expect(yesExplainer(yesSahm, none)).toBe("Since 1978 this has not fired before.");
    const one = rec((t) => (t.sahm.rows = [{ years: "1982", event: "Recession", ours: "Fired", us: "Fired" }]));
    expect(yesExplainer(yesSahm, one)).toBe("Since 1978 this has fired in the 1982 recession.");
    const alarmOnly = rec((t) => (t.sahm.rows = [{ years: "2001", event: "Slowdown, no recession", ours: "False alarm", us: "False alarm" }]));
    expect(yesExplainer(yesSahm, alarmOnly)).toBe("Since 1978 this has fired once with no downturn, in 2001.");
  });
});

describe("item 6: readings on and near the trigger", () => {
  const s = (reading: number, verdict: "YES" | "NO") => ({ ...sahm, reading, verdict }) as SahmVerdict;
  const j = (reading: number, state: "Warning" | "Quiet") => ({ ...jobs, reading, state }) as JobsWarning;
  it("at, past, and rounding up", () => {
    expect(needLine(s(0.75, "YES"))).toBe("0.75, at the 0.75 trigger");
    expect(phoneLine(s(0.75, "YES"))).toBe("0.75, at the 0.75 trigger");
    expect(needLine(s(0.81, "YES"))).toBe("0.81, past the 0.75 trigger");
    expect(needLine(j(0.35, "Warning"))).toBe("0.35, at the 0.35 trigger");
    expect(needLine(j(0.348, "Quiet"))).toBe("0.348 of the 0.35 needed");
    expect(phoneLine(j(0.348, "Quiet"))).toBe("0.348 of 0.35");
    expect(needLine(j(0.3499, "Quiet"))).toBe("0.349 of the 0.35 needed");
    expect(needLine(s(0.7461, "NO"))).toBe("0.746 of the 0.75 needed");
    expect(needLine(s(0.74, "NO"))).toBe("0.74 of the 0.75 needed");
  });
});

describe("item 7: isNewer", () => {
  it("is true only for a later parsable generatedAt", () => {
    expect(isNewer({ generatedAt: "2026-12-17T06:00:00Z" }, "2026-12-15T06:00:00Z")).toBe(true);
    expect(isNewer({ generatedAt: "2026-12-15T06:00:00Z" }, "2026-12-15T06:00:00Z")).toBe(false);
    expect(isNewer({ generatedAt: "2026-12-14T06:00:00Z" }, "2026-12-15T06:00:00Z")).toBe(false);
    for (const bad of [null, {}, { generatedAt: "soon" }, "x", { generatedAt: 5 }]) expect(isNewer(bad, "2026-12-15T06:00:00Z")).toBe(false);
    expect(isNewer({ generatedAt: "2026-12-17T06:00:00Z" }, undefined)).toBe(false);
  });
});

describe("item 8: the staff note is linked", () => {
  it("links the RBA note", () => {
    const parts = whyParts(0.75, 0.5);
    expect(parts.filter((p) => typeof p !== "string")).toEqual([{ text: "RBA staff analysis", href: RBA_STAFF_NOTE }]);
    expect(parts.map((p) => (typeof p === "string" ? p : p.text)).join("")).toBe("Why 0.75 and not the US 0.50: RBA staff analysis found 0.50 gives too many false alarms in Australia. Both lines are shown.");
  });
});
