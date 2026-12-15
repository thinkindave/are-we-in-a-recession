import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loadSite } from "../src/lib/data";
import { barChart, formatLabel, type BarPoint } from "../src/lib/charts/bars";
import { linear, sharedDomain, ticks } from "../src/lib/charts/scale";

const charts = loadSite(resolve(__dirname, "..", "..", "data", "published")).charts;
const domain = sharedDomain(charts.technical.points, charts.perCapita.points);
const tech = barChart({ points: charts.technical.points, domain, title: "Real GDP, change on previous quarter" });
const pc = barChart({ points: charts.perCapita.points, domain, title: "Real GDP per person, change on previous quarter" });

const MINUS = "−";
const labels = (svg: string) => [...svg.matchAll(/<text class="bar-label[^"]*"[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]!);
const groups = (svg: string) => [...svg.matchAll(/<g class="bar-group" data-period="([^"]*)" data-value="([^"]*)">/g)];
const pt = (period: string, value: number): BarPoint => ({ period, value });

describe("bar charts on the live data", () => {
  it("draws 16 bars in each chart", () => {
    expect(groups(tech)).toHaveLength(16);
    expect(groups(pc)).toHaveLength(16);
  });

  it("gives both GDP charts one domain that includes zero", () => {
    expect(domain[0]).toBeLessThan(0);
    expect(domain[1]).toBeGreaterThan(0);
    const zero = (svg: string) => svg.match(/class="zero"[^>]*y1="([\d.]+)"/)![1];
    expect(zero(tech)).toBe(zero(pc));
    expect(tech).toContain("viewBox=\"0 0 380 ");
  });

  it("draws September 2026 per person below zero, labelled less than −0.1%", () => {
    const last = pc.match(/<g class="bar-group" data-period="2026-09"[^>]*>(.*?)<\/g>/)![1]!;
    expect(last).toContain('class="bar fall"');
    const zeroY = Number(pc.match(/class="zero"[^>]*y1="([\d.]+)"/)![1]);
    expect(Number(last.match(/ y="([\d.]+)"/)![1]!)).toBeCloseTo(zeroY, 1);
    expect(labels(pc)).toContain(`less than ${MINUS}0.1%`);
  });

  it("has role img, a title and a desc stating the latest value", () => {
    expect(pc).toContain('role="img"');
    expect(pc).toMatch(/<title id="[^"]+">Real GDP per person, change on previous quarter<\/title>/);
    expect(pc).toContain("Latest: September quarter 2026, down less than 0.1%.");
    expect(tech).toContain("Latest: September quarter 2026, up 0.3%.");
  });

  it("labels every fall and the latest quarter, with true minus signs", () => {
    const falls = charts.perCapita.points.filter((p) => p.value < 0).length;
    expect(falls).toBe(8);
    expect(labels(pc).filter((l) => l.startsWith(MINUS) || l.startsWith("less than " + MINUS))).toHaveLength(falls);
    expect(labels(pc)).toHaveLength(falls); // the latest is itself a fall
    expect(labels(tech)).toEqual(["0.3%"]); // no falls; latest only
    expect(pc).not.toMatch(/>-\d/);
  });

  it("never prints 0.0 for a real value and uses no red", () => {
    expect(pc).not.toMatch(/>-?0\.0%?</);
    expect(pc + tech).not.toContain("verdict-yes");
    expect(pc + tech).not.toContain("B4361F");
  });

  it("gives each chart unique title and desc ids", () => {
    const ids = [...(tech + pc).matchAll(/ id="([^"]+)"/g)].map((m) => m[1]!);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("carries data-period and data-value on each group, and no script", () => {
    expect(groups(pc)[15]!.slice(1)).toEqual(["2026-09", "-0.0078"]);
    expect(pc).not.toMatch(/<script|onclick/i);
  });
});

describe("sharedDomain", () => {
  const a = (...v: number[]) => v.map((value, i) => ({ period: `2026-0${i + 1}`, value }));
  it("always includes zero and leaves room", () => {
    const [lo, hi] = sharedDomain(a(0.3, 0.5), a(0.1));
    expect(lo).toBe(0);
    expect(hi).toBeGreaterThan(0.5);
    const [lo2, hi2] = sharedDomain(a(-0.3, -0.5), a(-0.1));
    expect(hi2).toBe(0);
    expect(lo2).toBeLessThan(-0.5);
  });
  it("covers a fall deeper than today's", () => {
    const [lo, hi] = sharedDomain(a(0.4, 0.8), a(-7.0, 0.2));
    expect(lo).toBeLessThan(-7.0);
    expect(hi).toBeGreaterThan(0.8);
    const svg = barChart({ points: a(0.4, -7.0), domain: [lo, hi], title: "Deep" });
    expect(labels(svg)).toContain(`${MINUS}7.0%`);
    expect(svg).toContain("down 7.0%");
  });
  it("copes with no data", () => {
    expect(sharedDomain([], [])).toEqual([-1, 1]);
    expect(barChart({ points: [], domain: [-1, 1], title: "Empty" })).toContain("No data.");
  });
});

describe("bar drawing rules", () => {
  const d: [number, number] = [-1, 1];
  const rects = (svg: string) => [...svg.matchAll(/<rect class="bar (\w+)" x="[\d.]+" y="([\d.]+)" width="[\d.]+" height="([\d.]+)"/g)].map((m) => ({ kind: m[1], y: Number(m[2]), h: Number(m[3]) }));

  it("gives non-zero values at least 2 px on the right side of zero, and zero no bar", () => {
    const svg = barChart({ points: [pt("2026-03", 0.0004), pt("2026-06", -0.0004), pt("2026-09", 0)], domain: d, title: "Tiny" });
    const zeroY = Number(svg.match(/class="zero"[^>]*y1="([\d.]+)"/)![1]);
    const [rise, fall] = rects(svg) as [ReturnType<typeof rects>[number], ReturnType<typeof rects>[number]];
    expect(rise.h).toBeGreaterThanOrEqual(2);
    expect(rise.y + rise.h).toBeCloseTo(zeroY, 1);
    expect(fall.h).toBeGreaterThanOrEqual(2);
    expect(fall.y).toBeCloseTo(zeroY, 1);
    expect(rects(svg)).toHaveLength(2);
    expect(groups(svg)).toHaveLength(3);
    expect(labels(svg)).toContain("0.0%"); // exactly zero, latest
  });

  it("formats labels", () => {
    expect(formatLabel(0.3374)).toBe("0.3");
    expect(formatLabel(-0.2452)).toBe(`${MINUS}0.2`);
    expect(formatLabel(0.04)).toBe("less than 0.1%");
    expect(formatLabel(-0.0078)).toBe(`less than ${MINUS}0.1%`);
    expect(formatLabel(-0.0897)).toBe(`${MINUS}0.1`);
    expect(formatLabel(0)).toBe("0.0");
  });

  it("keeps every label when falls crowd together", () => {
    const pts = Array.from({ length: 16 }, (_, i) => pt(`${2023 + Math.floor(i / 4)}-${["03", "06", "09", "12"][i % 4]}`, -0.3 - (i % 3) * 0.01));
    const svg = barChart({ points: pts, domain: [-1, 1], title: "Crowded" });
    expect(labels(svg)).toHaveLength(16);
  });

  it("puts year labels under each year's first quarter, dropping a lone early one that would collide", () => {
    const years = (svg: string) => [...svg.matchAll(/<text class="year"[^>]*>(\d{4})</g)].map((m) => m[1]!);
    expect(years(tech)).toEqual(["2023", "2024", "2025", "2026"]);
    const full = barChart({ points: [pt("2025-03", 1), pt("2025-06", 1), pt("2025-09", 1), pt("2025-12", 1), pt("2026-03", 1)], domain: d, title: "Years" });
    expect(years(full)).toEqual(["2025", "2026"]);
  });

  it("escapes the title and builds safe ids", () => {
    const svg = barChart({ points: [pt("2026-09", 0.1)], domain: d, title: 'A <b>"x"</b> & y' });
    expect(svg).not.toContain("<b>");
    expect(svg).toContain("&lt;b&gt;&quot;x&quot;&lt;/b&gt; &amp; y");
    expect(svg).toMatch(/id="a-b-x-b-y-title"/);
  });
});

describe("scale", () => {
  it("maps linearly, including backwards ranges", () => {
    expect(linear([0, 10], [100, 0])(2.5)).toBe(75);
  });
  it("makes round ticks including zero", () => {
    expect(ticks([-0.8, 1], 4)).toEqual([-0.5, 0, 0.5, 1]);
    expect(ticks([-8, 2], 4)).toContain(0);
  });
});
