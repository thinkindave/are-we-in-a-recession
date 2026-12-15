import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loadSite } from "../src/lib/data";
import { staleInfo } from "../src/lib/measures";

const live = loadSite(join(resolve(__dirname, "../fixtures"), "live"));

describe("staleInfo", () => {
  it("reads the per-capita verdict's own source, not GDP's", () => {
    const behind = structuredClone(live);
    behind.verdicts.sources.gdp_per_person = { ...behind.verdicts.sources.gdp, latest: "2026-06", staleAfter: "2026-12-01T00:00:00Z" };
    const [technical, perCapita] = behind.verdicts.verdicts;
    const own = staleInfo(behind, perCapita.source);
    expect(own.attrs["data-source"]).toBe("gdp_per_person");
    expect(own.attrs["data-latest"]).toBe("2026-06");
    expect("data-stale" in own.attrs).toBe(true); // generatedAt is 15 December, after its staleAfter
    expect(own.line).toContain("June quarter");
    const gdp = staleInfo(behind, technical.source);
    expect(gdp.attrs["data-latest"]).toBe("2026-09");
    expect("data-stale" in gdp.attrs).toBe(false);
  });
});
