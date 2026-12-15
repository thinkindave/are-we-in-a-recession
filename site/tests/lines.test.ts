import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loadSite, type Charts } from "../src/lib/data";
import { jobsChart, jobsKey, sahmChart, sahmKey } from "../src/lib/charts/lines";

const charts = loadSite(resolve(__dirname, "..", "fixtures", "live")).charts;
const sahm = sahmChart(charts.sahm);
const jobs = jobsChart(charts.jobs);

const MINUS = "−";
type Box = { x0: number; y0: number; x1: number; y1: number };

/* ---------- reading the SVG back ---------- */
const labelsOf = (svg: string) => [...svg.matchAll(/<text class="line-label[^"]*"[^>]*>(.*?)<\/text>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
const tag = (svg: string, name: string, cls: string) => [...svg.matchAll(new RegExp(`<${name} class="${cls}[^"]*"[^>]*?/?>`, "g"))].map((m) => m[0]);
const attr = (el: string, name: string) => el.match(new RegExp(`[ "]${name}="([^"]*)"`))?.[1];
const style = (el: string) => attr(el, "style") ?? "";
const pathsOf = (svg: string, cls: string) => tag(svg, "path", cls);
const dataPaths = (svg: string) => pathsOf(svg, "line ");
const ptsOf = (el: string) => [...attr(el, "d")!.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
const ids = (svg: string) => [...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]!);
const kb = (svg: string) => Buffer.byteLength(svg) / 1024;

describe("sahmChart on the live data", () => {
  it("has one solid data line and three dashed what-if paths", () => {
    const actual = dataPaths(sahm).filter((p) => /class="line actual"/.test(p));
    expect(actual).toHaveLength(1);
    expect(attr(actual[0]!, "stroke-dasharray")).toBeUndefined();
    const paths = dataPaths(sahm).filter((p) => /class="line path /.test(p));
    expect(paths).toHaveLength(3);
    const dashes = paths.map((p) => attr(p, "stroke-dasharray"));
    dashes.forEach((d) => expect(d).toBeTruthy());
    expect(new Set(dashes).size).toBe(3);
    expect(new Set(paths.map((p) => style(p))).size).toBe(3);
  });

  it("draws the what-if paths from the last actual point, never red", () => {
    const last = ptsOf(dataPaths(sahm).find((p) => /line actual/.test(p))!).at(-1)!;
    for (const cls of ["rba", "flat", "rising"]) {
      const p = dataPaths(sahm).find((el) => el.includes(`line path ${cls}`))!;
      expect(ptsOf(p)[0]).toEqual(last);
      expect(ptsOf(p)).toHaveLength(charts.sahm.paths[cls as "rba"].length + 1);
      expect(style(p)).not.toMatch(/verdict-yes|B4361F/i);
    }
    const colour = (cls: string) => style(dataPaths(sahm).find((el) => el.includes(cls))!);
    expect(colour("line actual")).toContain("var(--ink)");
    expect(colour("path rba")).toContain("var(--data)");
    expect(colour("path flat")).toContain("var(--muted)");
    expect(colour("path rising")).toContain("var(--text-secondary)");
  });

  it("draws the trigger solid in the verdict colour and the US line dashed", () => {
    const trigger = tag(sahm, "line", "threshold trigger")[0]!;
    expect(style(trigger)).toContain("var(--verdict-yes)");
    expect(attr(trigger, "stroke-dasharray")).toBeUndefined();
    const us = tag(sahm, "line", "threshold us")[0]!;
    expect(attr(us, "stroke-dasharray")).toBeTruthy();
    expect(style(us)).toContain("var(--muted)");
  });

  it("draws the forecast dot with its range and labels it", () => {
    expect(tag(sahm, "circle", "dot forecast")).toHaveLength(1);
    const range = tag(sahm, "line", "range")[0]!;
    expect(style(range)).toContain("var(--forecast)");
    const f = charts.sahm.forecast;
    const y = (el: string, k: string) => Number(attr(el, k));
    // the bar is taller than zero and is centred on the dot's x
    expect(Math.abs(y(range, "y2") - y(range, "y1"))).toBeGreaterThan(5);
    expect(y(range, "x1")).toBeCloseTo(y(tag(sahm, "circle", "dot forecast")[0]!, "cx"), 1);
    expect(f.valueHigh).toBeGreaterThan(f.value);
    // both ends sit where valueLow and valueHigh belong on the y scale (read from the zero and trigger lines)
    const zeroY = y(tag(sahm, "line", "zero")[0]!, "y1");
    const perUnit = (zeroY - y(tag(sahm, "line", "threshold trigger")[0]!, "y1")) / charts.sahm.threshold;
    expect(Math.abs(Math.min(y(range, "y1"), y(range, "y2")) - (zeroY - f.valueHigh * perUnit))).toBeLessThan(0.5);
    expect(Math.abs(Math.max(y(range, "y1"), y(range, "y2")) - (zeroY - f.valueLow * perUnit))).toBeLessThan(0.5);
    expect(labelsOf(sahm)).not.toContain("Nov forecast"); // named in the key, not on the chart
  });

  it("prints the latest point as Oct 0.60 and the labels exactly", () => {
    const labels = labelsOf(sahm);
    expect(labels).toContain("Oct 0.60");
    expect([...labels].sort()).toEqual(["Oct 0.60", "RBA staff trigger 0.75 · used for verdict", "US rule 0.50 · reference"].sort());
    expect(sahm).not.toContain('class="leader"');
    expect(tag(sahm, "circle", "dot latest")).toHaveLength(1);
  });

  it("reads the threshold numbers from the data, to two decimals", () => {
    const other: Charts["sahm"] = { ...charts.sahm, threshold: 0.8, usReference: 0.45 };
    const labels = labelsOf(sahmChart(other));
    expect(labels).toContain("RBA staff trigger 0.80 · used for verdict");
    expect(labels).toContain("US rule 0.45 · reference");
    const flat = { ...charts.sahm, paths: { ...charts.sahm.paths, flat: charts.sahm.paths.flat.map((p) => ({ ...p, rate: 5.2 })) } };
    expect(sahmKey(flat)).toContain("If unemployment stays at 5.2%");
  });

  it("puts a title, a desc and role img on it, and says what the RBA path peaks at", () => {
    expect(sahm).toContain('role="img"');
    expect(sahm).toMatch(/<title id="[^"]+">Sahm reading since 2023, and where it could go<\/title>/);
    expect(sahm).toContain("Latest: October 2026, 0.60. The trigger is 0.75. ");
    const peak = charts.sahm.paths.rba.reduce((a, b) => (b.value > a.value ? b : a));
    expect(peak.value.toFixed(2)).toBe("0.57");
    expect(sahm).toContain("If the RBA forecast holds, the highest it reaches from here is 0.57, in November 2026.");
    expect(sahm).not.toMatch(/peaks at/);
  });

  it("carries data-period and data-value on every monthly point, and uses no script", () => {
    const pts = [...sahm.matchAll(/ data-period="([^"]*)" data-value="([^"]*)"/g)];
    expect(pts).toHaveLength(charts.sahm.points.length);
    expect(pts.at(-1)!.slice(1)).toEqual(["2026-10", "0.6"]);
    expect(sahm).not.toMatch(/<script|onclick/i);
  });

  it("puts a year label at each January, and escapes and uniquifies ids", () => {
    expect([...sahm.matchAll(/<text class="year"[^>]*>(\d{4})</g)].map((m) => m[1])).toEqual(["2023", "2024", "2025", "2026", "2027"]);
    const both = sahm + jobs;
    expect(new Set(ids(both)).size).toBe(ids(both).length);
  });

  it("includes zero, both thresholds, the data, the range and every path in the y-domain", () => {
    const ys = (svg: string) => dataPaths(svg).flatMap((p) => ptsOf(p).map((q) => q.y));
    const y0 = Number(attr(tag(sahm, "line", "zero")[0]!, "y1"));
    const trig = Number(attr(tag(sahm, "line", "threshold trigger")[0]!, "y1"));
    const us = Number(attr(tag(sahm, "line", "threshold us")[0]!, "y1"));
    expect(trig).toBeLessThan(y0);
    expect(us).toBeLessThan(y0);
    expect(Math.max(...ys(sahm))).toBeLessThanOrEqual(y0 + 0.01);
  });

  it("stays small", () => {
    expect(kb(sahm)).toBeLessThan(20);
    expect(kb(jobs)).toBeLessThan(30);
  });
});

describe("sahmChart without a forecast or paths", () => {
  it("draws the rest", () => {
    const bare = sahmChart({ ...charts.sahm, forecast: undefined, paths: undefined } as unknown as Charts["sahm"]);
    expect(labelsOf(bare)).toContain("Oct 0.60");
    expect(bare).not.toContain("dot forecast");
    expect(bare).not.toContain("line path");
    expect(bare).not.toMatch(/RBA forecast holds, the highest/);
    const empty = sahmChart({ ...charts.sahm, paths: { rba: [], flat: [], rising: [] } });
    expect(empty).not.toContain("line path");
    expect(sahmKey({ ...charts.sahm, paths: { rba: [], flat: [], rising: [] } })).not.toContain("RBA forecast");
    expect(empty).toContain("dot forecast");
  });
  it("copes with no points", () => {
    expect(sahmChart({ ...charts.sahm, points: [], forecast: undefined, paths: undefined } as unknown as Charts["sahm"])).toContain("No data.");
  });
});

describe("the keys", () => {
  const items = (html: string) => [...html.matchAll(/<li>(.*?)<\/li>/g)].map((m) => m[1]!);
  const text = (li: string) => li.replace(/<svg.*?<\/svg>/, "").replace(/<[^>]+>/g, "").replace(/&#39;/g, "'");
  const key = sahmKey(charts.sahm);

  it("lists the Sahm items with the rate and month from the data", () => {
    expect(key.startsWith('<ul class="chart-key">')).toBe(true);
    expect(items(key).map(text)).toEqual(["Actual", "If the RBA's November 2026 forecast holds", "If unemployment stays at 4.9%", "If it rises 0.1 a month", "Our November forecast, 80% range"]);
  });
  it("draws each sample with the chart's own colour, dash and width, hidden from readers, no inline styles", () => {
    const li = items(key);
    expect(li[0]).toMatch(/stroke="var\(--ink\)" stroke-width="2.5"/);
    expect(li[1]).toContain('stroke="var(--data)"');
    expect(li[2]).toContain('stroke="var(--muted)"');
    expect(li[3]).toContain('stroke="var(--text-secondary)"');
    expect(li[4]).toContain("<circle");
    expect(li[4]).toContain("var(--forecast)");
    const dashes = li.slice(1, 4).map((x) => x.match(/stroke-dasharray="([^"]*)"/)![1]);
    expect(new Set(dashes).size).toBe(3);
    expect(li[0]).not.toContain("stroke-dasharray");
    for (const x of li) expect(x).toContain('aria-hidden="true"');
    expect(key).not.toMatch(/ style=|<script/);
  });
  it("matches the dash patterns drawn in the chart", () => {
    for (const cls of ["rba", "flat", "rising"]) {
      const d = attr(dataPaths(sahm).find((p) => p.includes(`path ${cls}`))!, "stroke-dasharray");
      expect(key).toContain(`stroke-dasharray="${d}"`);
    }
  });
  it("leaves out items whose data is missing, and escapes text", () => {
    const bare = sahmKey({ ...charts.sahm, forecast: undefined, paths: { rba: charts.sahm.paths.rba } } as unknown as Charts["sahm"]);
    expect(items(bare).map(text)).toEqual(["Actual", "If the RBA's November 2026 forecast holds"]);
  });
  it("lists the jobs items", () => {
    const k = jobsKey(charts.jobs);
    expect(items(k).map(text)).toEqual(["Combined (the lower of the two)", "Unemployment", "Job ads"]);
    expect(items(k)[0]).toContain('stroke-width="4"');
    expect(k).not.toMatch(/ style=/);
  });
});

describe("jobsChart on the live data", () => {
  it("has three solid lines, thickest combined", () => {
    const lines = dataPaths(jobs);
    expect(lines).toHaveLength(3);
    lines.forEach((l) => expect(attr(l, "stroke-dasharray")).toBeUndefined());
    const width = (c: string) => Number(attr(lines.find((l) => l.includes(`line ${c}`))!, "stroke-width"));
    expect(width("combined")).toBeGreaterThan(width("unemployment"));
    expect(width("combined")).toBeGreaterThan(width("ads"));
    const colour = (c: string) => style(lines.find((l) => l.includes(`line ${c}`))!);
    expect(colour("combined")).toContain("var(--ink)");
    expect(colour("unemployment")).toContain("var(--muted)");
    expect(colour("ads")).toContain("var(--data)");
  });

  it("draws the warning line solid, never red, and the US line dashed", () => {
    const warning = tag(jobs, "line", "threshold warning")[0]!;
    expect(style(warning)).toContain("var(--forecast)");
    expect(attr(warning, "stroke-dasharray")).toBeUndefined();
    expect(jobs).not.toContain("verdict-yes");
    expect(jobs).not.toContain("B4361F");
    expect(attr(tag(jobs, "line", "threshold us")[0]!, "stroke-dasharray")).toBeTruthy();
  });

  it("labels both thresholds, the three lines and the latest value", () => {
    expect([...labelsOf(jobs)].sort()).toEqual(["4 Dec 0.01", "US 0.29 · reference", "Warning at 0.35"]);
    expect(jobs).not.toContain('class="leader"');
    expect(jobs).not.toMatch(/layoff|cuts/i);
    const other = { ...charts.jobs, threshold: 0.4, usReference: 0.31 };
    expect(labelsOf(jobsChart(other))).toEqual(expect.arrayContaining(["Warning at 0.40", "US 0.31 · reference"]));
  });

  it("draws combined thick underneath and job ads thin on top", () => {
    const order = dataPaths(jobs).map((l) => attr(l, "class")!.replace("line ", ""));
    expect(order.indexOf("combined")).toBeLessThan(order.indexOf("ads"));
  });

  it("has a title, a desc with the latest value, its date and the warning line", () => {
    expect(jobs).toMatch(/<title id="[^"]+">Combined jobs and hiring indicator, daily, since January 2025<\/title>/);
    expect(jobs).toContain("Latest combined value: 0.01 on 4 December 2026. The warning line is 0.35.");
    expect(jobs).toContain('role="img"');
  });

  it("thins the lines but keeps each line's highest point and its latest", () => {
    const pts = charts.jobs.points;
    expect(pts.length).toBeGreaterThan(300);
    const zeroY = Number(attr(tag(jobs, "line", "zero")[0]!, "y1"));
    const perUnit = (zeroY - Number(attr(tag(jobs, "line", "threshold warning")[0]!, "y1"))) / charts.jobs.threshold;
    for (const key of ["combined", "unemployment", "ads"] as const) {
      const drawn = ptsOf(dataPaths(jobs).find((l) => l.includes(`line ${key}"`))!);
      expect(drawn.length, key).toBeLessThan(pts.length * 0.6);
      const peak = Math.max(...pts.map((p) => p[key]));
      expect(Math.min(...drawn.map((p) => Math.abs(zeroY - p.y - peak * perUnit))), `${key} peak`).toBeLessThan(0.3);
      expect(Math.abs(zeroY - drawn.at(-1)!.y - pts.at(-1)![key] * perUnit), `${key} latest`).toBeLessThan(0.3);
      expect(drawn.at(-1)!.x).toBeGreaterThan(drawn[0]!.x);
    }
  });

  it("keeps short spikes over the warning and US lines, even on days the thinning skips", () => {
    const spikes: Record<number, number> = { 100: 0.5, 200: 0.45, 250: 0.31 }; // 100, 200 and 250 are not multiples of 3
    const points = charts.jobs.points.map((p, i) => {
      const v = spikes[i] ?? 0.05;
      return { ...p, combined: v, ads: v, unemployment: v };
    });
    const svg = jobsChart({ ...charts.jobs, points });
    const warnY = Number(attr(tag(svg, "line", "threshold warning")[0]!, "y1"));
    const usY = Number(attr(tag(svg, "line", "threshold us")[0]!, "y1"));
    const runsAbove = (pts: { y: number }[], lineY: number) => {
      let n = 0;
      let inRun = false;
      for (const p of pts) {
        const up = p.y < lineY;
        if (up && !inRun) n++;
        inRun = up;
      }
      return n;
    };
    for (const key of ["combined", "unemployment", "ads"]) {
      const drawn = ptsOf(dataPaths(svg).find((l) => l.includes(`line ${key}"`))!);
      expect(runsAbove(drawn, warnY), `${key} spikes over the warning line`).toBe(2);
      expect(runsAbove(drawn, usY), `${key} spikes over the US line`).toBe(3);
    }
  });

  it("puts one invisible point per week plus the latest, with data-date and data-value", () => {
    const pts = [...jobs.matchAll(/ data-date="([^"]*)" data-value="([^"]*)"/g)];
    expect(pts).toHaveLength(Math.ceil(charts.jobs.points.length / 7) + (( charts.jobs.points.length - 1) % 7 === 0 ? 0 : 1));
    expect(pts.at(-1)!.slice(1)).toEqual(["2026-12-04", "0.0068"]);
    expect(jobs).not.toMatch(/<script|onclick/i);
  });

  it("labels the x-axis Jan 2025, Jul, Jan 2026, Jul", () => {
    expect([...jobs.matchAll(/<text class="year"[^>]*>([^<]+)</g)].map((m) => m[1])).toEqual(["Jan 2025", "Jul", "Jan 2026", "Jul"]);
  });

  it("includes the warning line and a negative ads leg in the domain", () => {
    const low = { ...charts.jobs, threshold: 0.9, points: charts.jobs.points.map((p, i) => (i === 99 ? { ...p, ads: -0.4, combined: -0.4 } : p)) };
    const svg = jobsChart(low);
    const warn = Number(attr(tag(svg, "line", "threshold warning")[0]!, "y1"));
    const zero = Number(attr(tag(svg, "line", "zero")[0]!, "y1"));
    expect(warn).toBeLessThan(zero);
    const ys = dataPaths(svg).flatMap((p) => ptsOf(p).map((q) => q.y));
    expect(Math.max(...ys)).toBeGreaterThan(zero + 20);
    expect(svg).toContain(`${MINUS}0.50`); // the axis runs below the lowest value
    expect(svg).not.toMatch(/>-\d/);
  });
});

describe("thresholds far above the data stay on the plot", () => {
  const between = (svg: string, plotH: number, cls: string, label: string) => {
    const zero = Number(attr(tag(svg, "line", "zero")[0]!, "y1"));
    const top = zero - plotH;
    const line = Number(attr(tag(svg, "line", `threshold ${cls}`)[0]!, "y1"));
    expect(line, `${cls} line below the top edge`).toBeGreaterThanOrEqual(top - 0.01);
    expect(line, `${cls} line above zero`).toBeLessThan(zero);
    const m = [...svg.matchAll(/<text class="line-label threshold-label[^"]*" x="[\d.\-]+" y="([\d.\-]+)"[^>]*>([^<]*)</g)].find((t) => t[2]!.startsWith(label))!;
    expect(m, `${label} label exists`).toBeTruthy();
    expect(Number(m[1]), `${label} label below the top edge`).toBeGreaterThanOrEqual(top);
    expect(Number(m[1]), `${label} label above zero`).toBeLessThan(zero);
  };
  it("Sahm trigger at 3.0", () => {
    between(sahmChart({ ...charts.sahm, threshold: 3.0 }), 250, "trigger", "RBA staff trigger 3.00");
  });
  it("jobs warning at 2.0", () => {
    between(jobsChart({ ...charts.jobs, threshold: 2.0 }), 300, "warning", "Warning at 2.00");
  });
});

/* ---------- geometry: no label touches a data line, a dot, a bar or another label ---------- */
describe("label geometry", () => {
  const ASCENT = 12;
  const DESCENT = 3;
  const overlap = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

  function labelBoxes(svg: string) {
    return [...svg.matchAll(/<text class="line-label[^"]*" x="([\d.\-]+)" y="([\d.\-]+)" text-anchor="(\w+)"[^>]*>(.*?)<\/text>/g)].map((m) => {
      const text = m[4]!;
      const w = text.length * 12.5 * 0.5;
      const x = Number(m[1]);
      const y = Number(m[2]);
      const x0 = m[3] === "end" ? x - w : m[3] === "middle" ? x - w / 2 : x;
      return { text, box: { x0, x1: x0 + w, y0: y - ASCENT, y1: y + DESCENT } as Box };
    });
  }
  function obstacles(svg: string) {
    const segs: { a: { x: number; y: number }; b: { x: number; y: number }; name: string }[] = [];
    for (const p of dataPaths(svg)) {
      const pts = ptsOf(p);
      for (let i = 1; i < pts.length; i++) segs.push({ a: pts[i - 1]!, b: pts[i]!, name: attr(p, "class")! });
    }
    const boxes: { box: Box; name: string }[] = [];
    for (const c of [...tag(svg, "circle", "dot")]) {
      const [cx, cy, r] = [Number(attr(c, "cx")), Number(attr(c, "cy")), Number(attr(c, "r"))];
      boxes.push({ box: { x0: cx - r, x1: cx + r, y0: cy - r, y1: cy + r }, name: "a dot" });
    }
    for (const r of tag(svg, "line", "range")) {
      const x = Number(attr(r, "x1"));
      boxes.push({ box: { x0: x - 2, x1: x + 2, y0: Math.min(Number(attr(r, "y1")), Number(attr(r, "y2"))), y1: Math.max(Number(attr(r, "y1")), Number(attr(r, "y2"))) }, name: "the forecast range" });
    }
    return { segs, boxes };
  }
  function segHits(a: { x: number; y: number }, b: { x: number; y: number }, box: Box) {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.5));
    for (let i = 0; i <= n; i++) {
      const x = a.x + ((b.x - a.x) * i) / n;
      const y = a.y + ((b.y - a.y) * i) / n;
      if (x > box.x0 && x < box.x1 && y > box.y0 && y < box.y1) return true;
    }
    return false;
  }
  function thresholdLines(svg: string) {
    return tag(svg, "line", "threshold").map((l) => ({ y: Number(attr(l, "y1")), x0: Number(attr(l, "x1")), x1: Number(attr(l, "x2")), cls: attr(l, "class")! }));
  }

  function expectClear(svg: string, strict = true) {
    const labels = labelBoxes(svg);
    const { segs, boxes } = obstacles(svg);
    expect(labels.length).toBeGreaterThan(2);
    labels.forEach((a, i) => {
      if (strict) for (const s of segs) expect(segHits(s.a, s.b, a.box), `a data line (${s.name}) runs through "${a.text}"`).toBe(false);
      for (const b of boxes) expect(overlap(a.box, b.box), `"${a.text}" overlaps ${b.name}`).toBe(false);
      labels.slice(i + 1).forEach((b) => expect(overlap(a.box, b.box), `labels "${a.text}" and "${b.text}" overlap`).toBe(false));
      // no label sits on a threshold line (its own is just above or below it)
      if (strict) for (const t of thresholdLines(svg)) expect(t.y > a.box.y0 && t.y < a.box.y1 && a.box.x1 > t.x0 && a.box.x0 < t.x1, `a threshold line runs through "${a.text}"`).toBe(false);
      // and stays inside the picture
      expect(a.box.x0, `"${a.text}" runs off the left`).toBeGreaterThanOrEqual(0);
      expect(a.box.x1, `"${a.text}" runs off the right`).toBeLessThanOrEqual(380 + 0.5);
    });
  }

  it("keeps labels clear on the live Sahm and jobs charts", () => {
    expectClear(sahm);
    expectClear(jobs);
  });

  it("keeps them clear when Sahm reaches 3.0", () => {
    const n = charts.sahm.points.length;
    const points = charts.sahm.points.map((p, i) => (i >= n - 8 ? { ...p, value: Math.round((p.value + ((i - (n - 8)) / 7) * (3 - p.value)) * 10000) / 10000 } : p));
    const ramp = (from: number, to: number) => charts.sahm.paths.rba.map((p, i, a) => ({ ...p, value: from + ((to - from) * (i + 1)) / a.length }));
    const paths = { rba: ramp(3, 2.2), flat: ramp(3, 2.6), rising: ramp(3, 3.0) };
    const forecast = { ...charts.sahm.forecast, value: 3, valueLow: 2.8, valueHigh: 3.2 };
    const svg = sahmChart({ ...charts.sahm, points, paths, forecast });
    expect(labelsOf(svg)).toContain("Oct 3.00");
    expectClear(svg, false); // data must pass near a label here; the white outline carries it
    // the trigger line is still on the plot
    expect(Number(attr(tag(svg, "line", "threshold trigger")[0]!, "y1"))).toBeGreaterThan(0);
  });

  it("keeps them clear when the jobs indicator is steep", () => {
    const pts = charts.jobs.points.map((p, i, a) => {
      const t = i / (a.length - 1);
      const combined = Math.round((0.05 + 0.9 * t * t) * 10000) / 10000;
      return { ...p, combined, ads: combined, unemployment: Math.min(1, combined + 0.2) };
    });
    expectClear(jobsChart({ ...charts.jobs, points: pts }), false);
  });
});
