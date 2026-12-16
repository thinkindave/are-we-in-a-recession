import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loadSite } from "../src/lib/data";
import { barChart, formatLabel, type BarPoint } from "../src/lib/charts/bars";
import { DESKTOP, TABLET } from "../src/lib/charts/frame";
import { recent, tablet } from "../src/lib/charts/recent";
import { linear, sharedDomain, ticks } from "../src/lib/charts/scale";

const full = loadSite(resolve(__dirname, "..", "fixtures", "live")).charts;
const charts = recent(full); // what phones show
const domain = sharedDomain(charts.technical.points, charts.perCapita.points);
const tech = barChart({ points: charts.technical.points, domain, title: "Real GDP, change on previous quarter" });
const pc = barChart({ points: charts.perCapita.points, domain, title: "Real GDP per person, change on previous quarter" });

const MINUS = "−";
const labels = (svg: string) => [...svg.matchAll(/<text class="bar-label[^"]*"[^>]*>(.*?)<\/text>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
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

  it("draws September 2026 per person below zero, labelled down less than 0.1%", () => {
    const last = pc.match(/<g class="bar-group" data-period="2026-09"[^>]*>(.*?)<\/g>/)![1]!;
    expect(last).toContain('class="bar fall"');
    const zeroY = Number(pc.match(/class="zero"[^>]*y1="([\d.]+)"/)![1]);
    expect(Number(last.match(/ y="([\d.]+)"/)![1]!)).toBeCloseTo(zeroY, 1);
    expect(labels(pc)).toContain("down less than 0.1%");
  });

  it("has role img, a title and a desc stating the latest value", () => {
    expect(pc).toContain('role="img"');
    expect(pc).toMatch(/<svg [^>]*aria-label="Real GDP per person, change on previous quarter"/);
    expect(pc).toContain("Latest: September quarter 2026, down less than 0.1%.");
    expect(tech).toContain("Latest: September quarter 2026, up 0.3%.");
  });

  it("labels every fall and the latest quarter, with true minus signs", () => {
    const falls = charts.perCapita.points.filter((p) => p.value < 0).length;
    expect(falls).toBe(8);
    expect(labels(pc).filter((l) => l.startsWith(MINUS) || l.startsWith("down less than"))).toHaveLength(falls);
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
    expect(labels(barChart({ points: [pt("2026-06", 0.0004), pt("2026-09", 0.0004)], domain: d, title: "Up" }))).toContain("up less than 0.1%");
  });

  it("formats labels", () => {
    expect(formatLabel(0.3374)).toBe("0.3");
    expect(formatLabel(-0.2452)).toBe(`${MINUS}0.2`);
    expect(formatLabel(0.04)).toBe("up less than 0.1%");
    expect(formatLabel(-0.0078)).toBe("down less than 0.1%");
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
    expect(svg).toMatch(/aria-describedby="a-b-x-b-y-desc"/);
    expect(svg).toMatch(/id="a-b-x-b-y-desc"/);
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

describe("label geometry", () => {
  const ASCENT = 12; // roughly what Chromium reports for 12.5 px Inter
  const DESCENT = 3;
  const LINE = 13;
  type Box = { x0: number; y0: number; x1: number; y1: number };
  const num = (m: RegExpMatchArray, k: number) => Number(m[k]);
  const overlap = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

  function geometry(svg: string) {
    const texts = [...svg.matchAll(/<text class="bar-label[^"]*" x="([\d.]+)" y="([\d.]+)"[^>]*>(.*?)<\/text>/g)].map((m) => {
      const lines = [...m[3]!.matchAll(/<tspan[^>]*>([^<]*)<\/tspan>/g)].map((t) => t[1]!);
      const parts = lines.length ? lines : [m[3]!];
      const w = Math.max(...parts.map((t) => t.length)) * 12.5 * 0.62; // wider than the drawing code assumes
      const x = num(m, 1);
      const y = num(m, 2);
      return { text: parts.join(" "), box: { x0: x - w / 2, x1: x + w / 2, y0: y - ASCENT, y1: y + (parts.length - 1) * LINE + DESCENT } as Box };
    });
    const leaders = [...svg.matchAll(/<line class="leader" x1="([\d.]+)" x2="[\d.]+" y1="([\d.]+)" y2="([\d.]+)"/g)].map((m) => {
      const x = num(m, 1);
      const a = num(m, 2);
      const b = num(m, 3);
      return { x, box: { x0: x - 0.5, x1: x + 0.5, y0: Math.min(a, b), y1: Math.max(a, b) } as Box };
    });
    const bars = [...svg.matchAll(/<rect class="bar [^"]*" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map((m) => ({ x0: num(m, 1), y0: num(m, 2), x1: num(m, 1) + num(m, 3), y1: num(m, 2) + num(m, 4) }) as Box);
    return { texts, leaders, bars };
  }

  function expectClear(svg: string) {
    const { texts, leaders, bars } = geometry(svg);
    texts.forEach((a, i) => {
      for (const b of bars) expect(overlap(a.box, b), `label "${a.text}" overlaps a bar`).toBe(false);
      texts.slice(i + 1).forEach((b) => expect(overlap(a.box, b.box), `labels "${a.text}" and "${b.text}" overlap`).toBe(false));
      for (const l of leaders) expect(overlap(a.box, l.box), `a leader line crosses label "${a.text}"`).toBe(false);
    });
  }

  const quarter = (i: number) => `${2023 + Math.floor(i / 4)}-${["03", "06", "09", "12"][i % 4]}`;

  it("keeps labels clear of bars, labels and leader lines on the live per-person chart", () => {
    expectClear(pc);
    expectClear(tech);
  });

  it("keeps them clear with one fall of -7.0", () => {
    const deep = charts.perCapita.points.map((p, i) => (i === 9 ? { ...p, value: -7.0 } : p));
    expectClear(barChart({ points: deep, domain: sharedDomain(charts.technical.points, deep), title: "Deep" }));
  });

  it("keeps them clear with 16 falls in a row, of different depths", () => {
    const pts = Array.from({ length: 16 }, (_, i) => pt(quarter(i), -0.3 - ((i * 7) % 5) * 0.1));
    const svg = barChart({ points: pts, domain: [-1, 1], title: "Sixteen falls" });
    expect(labels(svg)).toHaveLength(16);
    expectClear(svg);
    const tiny = pts.map((p, i) => (i === 15 ? { ...p, value: -0.004 } : p));
    expectClear(barChart({ points: tiny, domain: [-1, 1], title: "Sixteen falls, tiny latest" }));
  });

  it("keeps a tiny latest rise clear too", () => {
    const pts = charts.technical.points.map((p, i) => (i === 15 ? { ...p, value: 0.004 } : p));
    const svg = barChart({ points: pts, domain, title: "Tiny rise" });
    expect(labels(svg)).toContain("up less than 0.1%");
    expectClear(svg);
  });

  const height = (svg: string) => Number(svg.match(/viewBox="0 0 \d+ (\d+)"/)![1]);

  it("draws ten years on desktop and six on tablets, with labels clear and the chart no taller than it should be", () => {
    for (const [data, size, bars] of [[full, DESKTOP, 40], [tablet(full), TABLET, 24]] as const) {
      const domain = sharedDomain(data.technical.points, data.perCapita.points);
      for (const points of [data.technical.points, data.perCapita.points]) {
        const svg = barChart({ points, domain, title: "Wide", size });
        expect(groups(svg)).toHaveLength(bars);
        expectClear(svg);
        expect(height(svg)).toBeLessThan(450);
        expect(labels(svg)).toHaveLength(points.filter((p, i) => p.value < 0 || i === points.length - 1).length);
      }
    }
  });

  it("stays in shape when the next quarter falls too, on every size", () => {
    // September 2026 was a fall of less than 0.1%, whose label is wide; a fall right after it used to have nowhere to go.
    for (const next of [-0.3, -0.004, -2.4]) {
      for (const [data, size] of [[charts, undefined], [tablet(full), TABLET], [full, DESKTOP]] as const) {
        const points = [...data.perCapita.points.slice(1), pt("2026-12", next)];
        const svg = barChart({ points, domain: sharedDomain(data.technical.points, points), title: "Next", ...(size ? { size } : {}) });
        expectClear(svg);
        expect(height(svg)).toBeLessThan(450);
        expect(svg).toContain('class="bar-label latest"');
      }
    }
  });

  it("never grows without end, even with every quarter a tiny fall", () => {
    const pts = Array.from({ length: 40 }, (_, i) => pt(quarter(i), -0.004));
    const svg = barChart({ points: pts, domain: [-1, 1], title: "All tiny", size: DESKTOP });
    expectClear(svg);
    expect(height(svg)).toBeLessThan(520);
    expect(svg).toContain('class="bar-label latest"');
  });
});
