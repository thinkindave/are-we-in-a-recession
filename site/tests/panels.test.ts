import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loadSite } from "../src/lib/data";
import { fallRuns, forecastLine, quarterName, ruleLine, sourceList, stateWord } from "../src/lib/panels";

const site = loadSite(resolve(__dirname, "..", "..", "data", "published"));
const [tech, perCap, sahm] = site.verdicts.verdicts;
const jobs = site.verdicts.warnings[0];

describe("fall runs", () => {
  it("names quarters as months and years", () => {
    expect(quarterName("1991-06")).toBe("June quarter 1991");
    expect(quarterName("2023-12")).toBe("December quarter 2023");
  });
  it("lists isolated quarters on their own", () => {
    expect(fallRuns(["1991-06", "2020-06"])).toEqual(["June quarter 1991", "June quarter 2020"]);
  });
  it("groups consecutive quarters, across a year end", () => {
    expect(fallRuns(["1990-09", "1991-06", "2023-09", "2023-12", "2024-03", "2024-06", "2024-09"])).toEqual([
      "September quarter 1990",
      "June quarter 1991",
      "September quarter 2023 to September quarter 2024",
    ]);
    expect(fallRuns(["2023-12", "2024-03"])).toEqual(["December quarter 2023 to March quarter 2024"]);
  });
  it("handles none", () => expect(fallRuns([])).toEqual([]));
});

describe("panel wording", () => {
  it("takes the numbers from the data", () => {
    expect(ruleLine(sahm, site)).toBe("YES when the three-month average unemployment rate is at least 0.75 points above its lowest three-month average of the past 12 months.");
    expect(ruleLine(jobs, site)).toBe("Warning when both readings reach 0.35 at once: unemployment up, and job ads down from their high of the past year.");
    expect(ruleLine(tech, site)).toBe("YES when real GDP has fallen for two quarters in a row.");
    expect(ruleLine(perCap, site)).toBe("YES when real GDP per person has fallen for two quarters in a row.");
  });
  it("says how we got each state", () => {
    expect(stateWord(tech)).toBe("NO");
    expect(stateWord(jobs)).toBe("Quiet");
  });
  it("gives the forecast line only while the forecast month is still to come", () => {
    expect(forecastLine(sahm, site.charts.sahm.forecast)).toBe(
      "November needs unemployment of 5.2% to reach 0.75. Our forecast, locked before release: 4.9% (4.7–5.1%).",
    );
    expect(forecastLine(sahm, null)).toBeNull();
    expect(forecastLine({ ...sahm, period: "2026-11" }, site.charts.sahm.forecast)).toBeNull();
  });
  it("credits sources with the latest period each uses", () => {
    const s = sourceList(tech, site);
    expect(s[0]!.text).toContain("September quarter 2026");
    const j = sourceList(jobs, site).map((x) => x.text).join(" ");
    expect(j).toContain("4 December 2026");
    expect(j).toContain("rescaled by us");
  });
});
