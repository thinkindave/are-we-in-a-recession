import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { recent, tablet } from "../src/lib/charts/recent";
import { loadSite } from "../src/lib/data";

const full = loadSite(resolve(__dirname, "..", "fixtures", "live")).charts;

describe("what each screen size draws", () => {
  it("desktops get ten years of GDP, Sahm since 2000 and five years of jobs and hiring", () => {
    expect(full.technical.points).toHaveLength(40);
    expect(full.perCapita.points[0]!.period).toBe("2016-12");
    expect(full.sahm.points[0]!.period).toBe("2000-01");
    expect(full.jobs.points[0]!.date).toBe("2022-01-01");
  });
  it("phones get the recent part, ending at the same latest figures", () => {
    const phone = recent(full);
    expect(phone.technical.points).toHaveLength(16);
    expect(phone.sahm.points[0]!.period).toBe("2023-01");
    expect(phone.jobs.points[0]!.date).toBe("2025-01-01");
    for (const k of ["technical", "perCapita", "sahm", "jobs"] as const) expect(phone[k].points.at(-1)).toEqual(full[k].points.at(-1));
  });
  it("moves the jobs window with the latest month", () => {
    const row = (date: string) => ({ date, combined: 0, unemployment: 0, ads: 0 });
    const points = [row("2025-01-31"), row("2025-02-01"), row("2027-01-31")];
    expect(recent({ ...full, jobs: { ...full.jobs, points } }).jobs.points.map((p) => p.date)).toEqual(["2025-02-01", "2027-01-31"]);
  });
  it("tablets get six years of GDP and everything else", () => {
    expect(tablet(full).perCapita.points).toHaveLength(24);
    expect(tablet(full).sahm).toEqual(full.sahm);
  });
  it("copes with no points", () => {
    const none = { technical: { points: [] }, perCapita: { points: [] }, sahm: { ...full.sahm, points: [] }, jobs: { ...full.jobs, points: [] } };
    expect(recent(none).jobs.points).toEqual([]);
    expect(recent(none).sahm.points).toEqual([]);
  });
});
