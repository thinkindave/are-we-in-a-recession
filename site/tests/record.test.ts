import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { updatedLine } from "../src/lib/copy";
import { recordLine } from "../src/lib/record";
import { loadSite } from "../src/lib/data";

const live = loadSite(resolve(__dirname, "../fixtures/live"));
const rows = (list: [string, string][]) => list.map(([years, result]) => ({ years, event: "x", highest: null, result }));

describe("recordLine", () => {
  it("is built from the live track record", () => {
    expect(recordLine(live.trackRecord.jobs.rows)).toBe("Caught 1990 and 2020. Missed 1982. False alarm in 2024.");
  });
  it("leaves out Can't be tested, Quiet and Warning, and empty groups", () => {
    expect(recordLine(rows([["2008–09", "Can't be tested"], ["2020", "Caught"], ["2026", "Quiet"], ["2027", "Warning"]]))).toBe("Caught 2020.");
  });
  it("lists three years and pluralises false alarms", () => {
    expect(recordLine(rows([["1990", "Caught"], ["2001", "Caught"], ["2020", "Caught"], ["2024", "False alarm"], ["2026", "False alarm"]]))).toBe(
      "Caught 1990, 2001 and 2020. False alarms in 2024 and 2026.",
    );
  });
  it("is empty when nothing has been tested", () => {
    expect(recordLine([])).toBe("");
  });
});

describe("updatedLine", () => {
  it("says when the page was updated, in Sydney time", () => {
    expect(updatedLine(live)).toBe("Updated 15 Dec 2026");
  });
});
