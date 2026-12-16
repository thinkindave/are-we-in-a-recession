import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  closestLine,
  countLine,
  dataLine,
  disagreeLine,
  meaningLine,
  metaDescription,
  metaTitle,
  needLine,
  phoneLine,
  yesExplainer,
} from "../src/lib/copy";
import { loadSite, type GdpVerdict, type SahmVerdict, type SiteData } from "../src/lib/data";

const FIXTURES = resolve(__dirname, "../fixtures");
const load = (name: string) => loadSite(join(FIXTURES, name));
const live = load("live");
const yes = load("yes");
const disagree = load("disagree");
const warning = load("warning");

const [tech, perCap, sahm] = live.verdicts.verdicts;
const jobs = live.verdicts.warnings[0];

function edit(site: SiteData, change: (s: SiteData) => void): SiteData {
  const copy = structuredClone(site);
  change(copy);
  return copy;
}
const gdp = (site: SiteData, i: 0 | 1) => site.verdicts.verdicts[i] as GdpVerdict;
const sah = (site: SiteData) => site.verdicts.verdicts[2] as SahmVerdict;

describe("countLine", () => {
  it("reads for 0, 1 and 3", () => {
    expect(countLine(live)).toBe("0 of 3 indicators say yes.");
    expect(countLine(disagree)).toBe("1 of 3 indicators says yes.");
    expect(countLine(yes)).toBe("3 of 3 indicators say yes.");
  });
});

describe("closestLine", () => {
  it("names the Sahm indicator on live", () => {
    expect(closestLine(live)).toBe("The closest to tipping is the Sahm indicator: 0.60 of the 0.75 that signals a recession.");
  });
  it("names a GDP measure when it is closest", () => {
    const site = edit(live, (s) => {
      s.verdicts.verdicts[2].progress = 0.1;
    });
    expect(closestLine(site)).toBe("The closest to tipping is the per-capita indicator: 1 of the 2 falling quarters needed.");
    const t = edit(site, (s) => {
      gdp(s, 0).falls = 1;
      gdp(s, 0).progress = 0.5;
    });
    expect(closestLine(t)).toBe("The closest to tipping is the technical indicator: 1 of the 2 falling quarters needed.");
  });
  it("is empty when all three are YES", () => {
    expect(closestLine(yes)).toBe("");
  });
  it("is empty when every NO measure has no progress", () => {
    const site = edit(live, (s) => s.verdicts.verdicts.forEach((v) => (v.progress = 0)));
    expect(closestLine(site)).toBe("");
  });
  it("ignores YES measures", () => {
    expect(closestLine(disagree)).toBe("The closest to tipping is the per-capita indicator: 1 of the 2 falling quarters needed.");
  });
});

describe("disagreeLine", () => {
  it("is null unless the measures split", () => {
    expect(disagreeLine(live)).toBeNull();
    expect(disagreeLine(yes)).toBeNull();
    expect(disagreeLine(disagree)).toBe("The indicators disagree, and this page doesn't pick between them.");
  });
});

describe("needLine and phoneLine", () => {
  it("reads for live", () => {
    expect(needLine(tech)).toBe("0 of the 2 falling quarters needed");
    expect(needLine(perCap)).toBe("1 of the 2 falling quarters needed");
    expect(needLine(sahm)).toBe("0.60 of the 0.75 needed");
    expect(needLine(jobs)).toBe("0.01 of the 0.35 needed");
    expect(phoneLine(tech)).toBe("0 of 2 falls needed");
    expect(phoneLine(perCap)).toBe("1 of 2 falls needed");
    expect(phoneLine(sahm)).toBe("0.60 of the 0.75 needed");
    expect(phoneLine(jobs)).toBe("0.01 of 0.35");
  });
  it("reads once past the trigger", () => {
    const [t, p, s] = yes.verdicts.verdicts;
    expect(needLine(t)).toBe("Two falling quarters in a row");
    expect(needLine(p)).toBe("Two falling quarters in a row");
    expect(needLine(s)).toBe("0.81, past the 0.75 trigger");
    expect(phoneLine(t)).toBe("Two falling quarters in a row");
    expect(phoneLine(s)).toBe("0.81, past the 0.75 trigger");
    expect(needLine(warning.verdicts.warnings[0])).toBe("0.41, past the 0.35 trigger");
    expect(phoneLine(warning.verdicts.warnings[0])).toBe("0.41, past the 0.35 trigger");
  });
  it("counts the real falls once past two, never 3 of 3", () => {
    const site = edit(live, (s) => {
      Object.assign(gdp(s, 0), { falls: 3, progress: 1, verdict: "YES" });
    });
    expect(needLine(gdp(site, 0))).toBe("Three falling quarters in a row");
    expect(phoneLine(gdp(site, 0))).toBe("Three falling quarters in a row");
    const many = edit(site, (s) => (gdp(s, 0).falls = 11));
    expect(needLine(gdp(many, 0))).toBe("11 falling quarters in a row");
  });
  it("measures a NO verdict against two falls whatever the data's progress", () => {
    const site = edit(live, (s) => {
      gdp(s, 1).falls = 1;
      gdp(s, 1).progress = 1;
    });
    expect(needLine(gdp(site, 1))).toBe("1 of the 2 falling quarters needed");
    expect(phoneLine(gdp(site, 1))).toBe("1 of 2 falls needed");
  });
  it("says 0 of 2 for a GDP measure when no falls have happened at all", () => {
    const site = edit(live, (s) => {
      gdp(s, 1).falls = 0;
      gdp(s, 1).progress = 0;
    });
    expect(needLine(gdp(site, 0))).toBe("0 of the 2 falling quarters needed");
  });
});

describe("meaningLine", () => {
  it("reads for live", () => {
    expect(meaningLine(tech)).toBe("GDP grew 0.3% in the September quarter.");
    expect(meaningLine(perCap)).toBe("Output per person slipped by less than 0.1% in the September quarter.");
    expect(meaningLine(sahm)).toBe("Unemployment is 4.9%, up from 4.1% in January.");
    expect(meaningLine(jobs)).toBe("Job ads are up 6.1% on a year ago, so hiring isn't falling.");
  });
  it("covers every GDP size and direction", () => {
    const withReading = (id: 0 | 1, reading: number) => {
      const site = edit(live, (s) => (gdp(s, id).reading = reading));
      return meaningLine(gdp(site, id)).replace(" in the September quarter.", "");
    };
    expect(withReading(0, 0)).toBe("GDP was flat");
    expect(withReading(0, -0.4)).toBe("GDP fell 0.4%");
    expect(withReading(0, 0.04)).toBe("GDP grew by less than 0.1%");
    expect(withReading(0, -0.04)).toBe("GDP slipped by less than 0.1%");
    expect(withReading(1, 0)).toBe("Output per person was flat");
    expect(withReading(1, -0.5)).toBe("Output per person fell 0.5%");
    expect(withReading(1, 0.2)).toBe("Output per person grew 0.2%");
    expect(withReading(1, 0.04)).toBe("Output per person grew by less than 0.1%");
  });
  it("covers the Sahm rate against its low", () => {
    const withRate = (rate: number, lowMonth = "2026-01") => {
      const site = edit(live, (s) => {
        sah(s).rate = rate;
        sah(s).lowMonth = lowMonth;
      });
      return meaningLine(sah(site));
    };
    expect(withRate(4.1)).toBe("Unemployment is 4.1%, level with its low of the past year.");
    expect(withRate(4.0)).toBe("Unemployment is 4.0%, its lowest in a year.");
    expect(withRate(4.9, "2025-03")).toBe("Unemployment is 4.9%, up from 4.1% in March 2025.");
    expect(withRate(4.9, "2025-11")).toBe("Unemployment is 4.9%, up from 4.1% in November.");
    expect(withRate(4.9, "2025-10")).toBe("Unemployment is 4.9%, up from 4.1% in October 2025.");
  });
  it("covers job ads", () => {
    const withAds = (change: number | null, state: "Quiet" | "Warning" = "Quiet") => {
      const site = edit(live, (s) => {
        s.verdicts.warnings[0].adsYearChange = change;
        s.verdicts.warnings[0].state = state;
      });
      return meaningLine(site.verdicts.warnings[0]);
    };
    expect(withAds(-3.2, "Warning")).toBe("Job ads are down 3.2% on a year ago.");
    expect(withAds(-3.2)).toBe("Job ads are down 3.2% on a year ago.");
    expect(withAds(6.1, "Warning")).toBe("Job ads are up 6.1% on a year ago.");
    expect(withAds(null)).toBe("Job ads data runs to 4 Dec.");
    expect(withAds(0.02)).toBe("Job ads are about level with a year ago.");
    expect(withAds(-0.04)).toBe("Job ads are about level with a year ago.");
  });
});

describe("dataLine", () => {
  it("reads for live", () => {
    expect(dataLine(sahm, live)).toBe("October data · next 17 Dec");
    expect(dataLine(jobs, live)).toBe("Data to 4 Dec · usually updated weekly");
    expect(dataLine(tech, live)).toBe("Sep quarter data · next 3 Mar 2027");
    expect(dataLine(perCap, live)).toBe("Sep quarter data · next 3 Mar 2027");
  });
  it("leaves out the next release when there is none", () => {
    const site = edit(live, (s) => {
      s.verdicts.sources.gdp.nextRelease = null;
      s.verdicts.sources.labour.nextRelease = null;
    });
    expect(dataLine(tech, site)).toBe("Sep quarter data");
    expect(dataLine(sahm, site)).toBe("October data");
  });
  it("uses Sydney time for the release date", () => {
    const site = edit(live, (s) => (s.verdicts.sources.labour.nextRelease = "2026-12-16T14:30:00Z"));
    expect(dataLine(sahm, site)).toBe("October data · next 17 Dec");
  });
});

describe("metaTitle and metaDescription", () => {
  it("read for live", () => {
    expect(metaTitle(live)).toBe("Is Australia in a recession? 3 indicators, updated 15 Dec 2026");
    expect(metaDescription(live)).toBe(
      "No on all three indicators as of 15 Dec 2026: GDP up 0.3%, GDP per person down less than 0.1%, Sahm indicator 0.60 (trigger 0.75).",
    );
  });
  it("read for yes and mixed", () => {
    expect(metaDescription(yes)).toBe(
      "Yes on all three indicators as of 15 Dec 2026: GDP down 0.4%, GDP per person down 0.5%, Sahm indicator 0.81 (trigger 0.75).",
    );
    expect(metaDescription(disagree)).toBe(
      "Yes on 1 of 3 indicators as of 15 Dec 2026: GDP up 0.3%, GDP per person down less than 0.1%, Sahm indicator 0.81 (trigger 0.75).",
    );
  });
  it("words a tiny rise and an exactly flat quarter", () => {
    const tiny = edit(live, (s) => (gdp(s, 0).reading = 0.04));
    expect(metaDescription(tiny)).toBe(
      "No on all three indicators as of 15 Dec 2026: GDP up less than 0.1%, GDP per person down less than 0.1%, Sahm indicator 0.60 (trigger 0.75).",
    );
    const flat = edit(live, (s) => (gdp(s, 0).reading = 0));
    expect(metaDescription(flat)).toBe(
      "No on all three indicators as of 15 Dec 2026: GDP flat, GDP per person down less than 0.1%, Sahm indicator 0.60 (trigger 0.75).",
    );
  });
  it("uses the Sydney date, not the UTC one", () => {
    const site = edit(live, (s) => (s.verdicts.generatedAt = s.verdicts.dataUpdatedAt = "2026-12-31T20:00:00Z"));
    expect(metaTitle(site)).toBe("Is Australia in a recession? 3 indicators, updated 1 Jan 2027");
  });
  it("uses short month names, never Sept, June or July", () => {
    const months = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"];
    const out = months.map((m) => metaTitle(edit(live, (s) => (s.verdicts.generatedAt = s.verdicts.dataUpdatedAt = `2026-${m}-15T02:00:00Z`))).split("updated ")[1]);
    expect(out).toEqual(["15 Jan 2026", "15 Feb 2026", "15 Mar 2026", "15 Apr 2026", "15 May 2026", "15 Jun 2026", "15 Jul 2026", "15 Aug 2026", "15 Sep 2026", "15 Oct 2026", "15 Nov 2026", "15 Dec 2026"]);
  });
});

describe("early warnings stay out of the headline copy", () => {
  it("gives the warning fixture the same strings as live", () => {
    for (const fn of [countLine, closestLine, disagreeLine, metaTitle, metaDescription]) {
      expect(fn(warning)).toEqual(fn(live));
    }
  });
});

describe("yesExplainer", () => {
  it("has the three explainers", () => {
    expect(yesExplainer(tech, live.trackRecord)).toBe(
      "This is the textbook definition of a recession. It last happened in the March and June quarters of 2020. It looks backwards: the quarters it describes are already over.",
    );
    expect(yesExplainer(perCap, live.trackRecord)).toBe(
      "Output per person is shrinking even if the whole economy isn't. This last happened in 2023 and 2024, when population growth kept total GDP rising.",
    );
    expect(yesExplainer(sahm, live.trackRecord)).toBe(
      "Since 1978 this has fired in the 1982, 1990 and 2020 recessions and the 2009 slowdown, and once with no downturn, in 2001.",
    );
  });
});
