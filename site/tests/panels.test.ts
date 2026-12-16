import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loadSite } from "../src/lib/data";
import { HISTORY_LINE, basisParts, fallRuns, lastTimeLine, quarterName, ruleLine, MICHEZ_PAPER, nowLine, sourceList, stateWord } from "../src/lib/panels";

const site = loadSite(resolve(__dirname, "..", "fixtures", "live"));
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

describe("the lines under the two Sahm charts", () => {
  const at = (average: number, lowAverage: number) => nowLine({ ...sahm, average, lowAverage, reading: average - lowAverage });
  const RULE = (n: string) => ` The rule says yes at 0.75 points above, which is ${n}%.`;
  it("works the latest month through", () => {
    expect(nowLine(sahm)).toBe("Over the three months to October 2026, unemployment averaged 4.77%. That's 0.60 points above its low of the 12 months before (4.17%)." + RULE("4.92"));
  });
  it("says so when rounding makes the figures look out by 0.01", () => {
    expect(at(4.7667, 4.1333)).toBe("Over the three months to October 2026, unemployment averaged 4.77%. That's 0.63 points above its low of the 12 months before (4.13%)." + RULE("4.88") + " Figures are rounded.");
  });
  it("says when the line has been reached, exactly or past it", () => {
    const yes = (average: number) => nowLine({ ...sahm, verdict: "YES", average, lowAverage: 4.1, reading: average - 4.1 });
    expect(yes(4.85)).toBe("Over the three months to October 2026, unemployment averaged 4.85%. That's 0.75 points above its low of the 12 months before (4.10%). The rule says yes at 0.75 points above, which is 4.85%, so this is a yes.");
    expect(yes(5.1)).toContain("That's 1.00 points above");
    expect(yes(5.1)).toContain("which is 4.85%, so this is a yes.");
  });
  it("handles a level month and a new low", () => {
    expect(at(4.1, 4.1)).toContain("That's level with its low of the 12 months before (4.10%).");
    expect(at(4.0, 4.1)).toContain("That's 0.10 points below its low of the 12 months before (4.10%).");
  });
  it("explains the history", () => {
    expect(HISTORY_LINE).toBe("Each month is measured against the low at that time, not today's. Zero means unemployment was level with its low of the 12 months before.");
  });
});

describe("panel wording", () => {
  it("takes the numbers from the data", () => {
    expect(ruleLine(sahm)).toBe("YES when the three-month average unemployment rate is at least 0.75 points above its lowest three-month average of the past 12 months.");
    expect(ruleLine(jobs)).toBe("Warning when both readings reach 0.35 at once: unemployment up, and job ads down from their high of the past year.");
    expect(ruleLine(tech)).toBe("YES when real GDP has fallen for two quarters in a row.");
    expect(ruleLine(perCap)).toBe("YES when real GDP per person has fallen for two quarters in a row.");
  });
  it("says how we got each state", () => {
    expect(stateWord(tech)).toBe("NO");
    expect(stateWord(jobs)).toBe("Quiet");
  });
  it("credits the Michez rule, and says plainly which parts are our own guess", () => {
    const parts = basisParts(0.35, 0.29);
    const text = parts.map((p) => (typeof p === "string" ? p : p.text)).join("");
    expect(parts).toContainEqual({ text: "Michez rule", href: MICHEZ_PAPER });
    expect(text).toContain("Pascal Michaillat and Emmanuel Saez to detect US recessions");
    expect(text).toContain("a line of 0.29");
    expect(text).toContain("a line of 0.35. That line is our best guess for Australia, not an established rule.");
  });
  it("credits sources with the latest period each uses", () => {
    const s = sourceList(tech, site);
    expect(s[0]!.text).toContain("September quarter 2026");
    const j = sourceList(jobs, site).map((x) => x.text).join(" ");
    expect(j).toContain("4 December 2026");
    expect(j).toContain("rescaled by us");
  });
});

describe("last time line", () => {
  it("names the confirming quarter and the one before it, from the data", () => {
    expect(lastTimeLine(tech, site.trackRecord.technical.periods)).toBe("Last time: March and June quarters 2020.");
  });
  it("crosses a year end", () => {
    expect(lastTimeLine(tech, ["2026-12", "2027-03"])).toBe("Last time: December quarter 2026 and March quarter 2027.");
  });
  it("is left out when the verdict is YES, or there is no history", () => {
    expect(lastTimeLine({ ...tech, verdict: "YES" }, ["2020-06"])).toBeNull();
    expect(lastTimeLine(tech, [])).toBeNull();
  });
});

describe("more sources", () => {
  it("cites no forecasts", () => {
    for (const m of [tech, perCap, sahm, jobs]) expect(sourceList(m, site).map((s) => s.text).join(" ")).not.toMatch(/forecast/i);
  });
  it("gives the jobs unemployment line the H5 fallback sentence", () => {
    const list = sourceList(jobs, site);
    const u = list.find((x) => x.text.startsWith("ABS Labour Force"))!;
    expect(u.text).toContain("If the ABS can't be reached we use the same series from the RBA statistical tables (H5).");
  });
});
