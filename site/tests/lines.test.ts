import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loadSite, type Charts } from "../src/lib/data";
import { DESKTOP, PHONE, TABLET } from "../src/lib/charts/frame";
import { jobsChart, jobsKey, sahmChart, unemploymentChart } from "../src/lib/charts/lines";
import { recent } from "../src/lib/charts/recent";

const full = loadSite(resolve(__dirname, "..", "fixtures", "live")).charts;
const charts = recent(full); // what phones show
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
  it("has one solid data line and nothing about the future", () => {
    const lines = dataPaths(sahm);
    expect(lines).toHaveLength(1);
    expect(attr(lines[0]!, "stroke-dasharray")).toBeUndefined();
    expect(style(lines[0]!)).toContain("var(--ink)");
    expect(ptsOf(lines[0]!)).toHaveLength(charts.sahm.points.length);
    expect(sahm).not.toMatch(/forecast|could go|line path/i);
  });

  it("draws the trigger solid in the verdict colour and the US line dashed", () => {
    const trigger = tag(sahm, "line", "threshold trigger")[0]!;
    expect(style(trigger)).toContain("var(--verdict-yes)");
    expect(attr(trigger, "stroke-dasharray")).toBeUndefined();
    const us = tag(sahm, "line", "threshold us")[0]!;
    expect(attr(us, "stroke-dasharray")).toBeTruthy();
    expect(style(us)).toContain("var(--muted)");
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
  });

  it("puts a title, a desc and role img on it, and gives the latest reading", () => {
    expect(sahm).toContain('role="img"');
    expect(sahm).toMatch(/<svg [^>]*aria-label="Sahm reading since 2023"/);
    expect(sahm).toMatch(/<desc id="[^"]+">Latest: October 2026, 0\.60\. The trigger is 0\.75\.<\/desc>/);
  });

  it("carries data-period and data-value on every monthly point, and uses no script", () => {
    const pts = [...sahm.matchAll(/ data-period="([^"]*)" data-value="([^"]*)"/g)];
    expect(pts).toHaveLength(charts.sahm.points.length);
    expect(pts.at(-1)!.slice(1)).toEqual(["2026-10", "0.6"]);
    expect(sahm).not.toMatch(/<script|onclick/i);
  });

  it("puts a year label at each January, and escapes and uniquifies ids", () => {
    expect([...sahm.matchAll(/<text class="year"[^>]*>(\d{4})</g)].map((m) => m[1])).toEqual(["2023", "2024", "2025", "2026"]);
    const both = sahm + jobs;
    expect(new Set(ids(both)).size).toBe(ids(both).length);
  });

  it("includes zero, both thresholds, and the data in the y-domain", () => {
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

describe("unemploymentChart", () => {
  for (const size of [undefined, TABLET, DESKTOP]) {
    const svg = unemploymentChart(full.sahm, size);
    const yOf = (el: string, name = "y1") => Number(attr(el, name));
    const trigger = tag(svg, "line", "threshold trigger")[0]!;
    const low = tag(svg, "line", "threshold low")[0]!;
    const actual = ptsOf(dataPaths(svg)[0]!);
    describe(size?.name ?? "phone", () => {
      it("draws the rate, its low and the line that says yes, in the right order", () => {
        expect(actual).toHaveLength(13);
        expect(Math.max(...actual.map((p) => p.y))).toBeCloseTo(yOf(low), 0); // the rate touches its low and never goes under it
        expect(actual.at(-1)!.y).toBeLessThan(yOf(low));
        expect(actual.at(-1)!.y).toBeGreaterThan(yOf(trigger));
        // 0.60 of the 0.75, by eye as well as in words
        expect((yOf(low) - actual.at(-1)!.y) / (yOf(low) - yOf(trigger))).toBeCloseTo(0.8, 2);
        expect(style(trigger)).toContain("var(--verdict-yes)");
        expect(attr(low, "stroke-dasharray")).toBeTruthy();
      });
      it("labels all three in per cent, and has no zero line", () => {
        expect(labelsOf(svg).sort()).toEqual(["Low of the 12 months before: 4.17%", "Oct 4.77%", "Says yes at 4.92% (low + 0.75)"].sort());
        expect(tag(svg, "line", "zero")).toHaveLength(0);
        expect([...svg.matchAll(/<text class="tick"[^>]*>([^<]*)</g)].every((m) => /^\d\.\d%$/.test(m[1]!))).toBe(true);
      });
      it("names the months, with the year where it changes", () => {
        const months = [...svg.matchAll(/<text class="year"[^>]*>([^<]*)</g)].map((m) => m[1]!);
        expect(months[0]).toBe("Oct 2025");
        expect(months.at(-1)).toBe("Oct");
        expect(months.filter((m) => m.endsWith(" 2026"))).toHaveLength(1);
      });
      it("has a name, a description and a point for each month", () => {
        expect(svg).toMatch(/<svg [^>]*aria-label="Unemployment rate, three-month average"/);
        expect(svg).toContain("Latest: 4.77% in the three months to October 2026. Low of the 12 months before: 4.17%. The rule says yes at 4.92%.");
        expect([...svg.matchAll(/ data-period="[^"]*" data-value="[^"]*" data-unit="%"/g)]).toHaveLength(13);
      });
    });
  }
  it.each(Array.from({ length: 12 }, (_, i) => i))("keeps its month labels apart and on the chart, ending %i months after October", (shift) => {
    const move = (period: string) => {
      const n = Number(period.slice(0, 4)) * 12 + Number(period.slice(5)) - 1 + shift;
      return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
    };
    const averages = full.sahm.averages.map((a) => ({ ...a, period: move(a.period) }));
    for (const size of [PHONE, TABLET, DESKTOP]) {
      const svg = unemploymentChart({ ...full.sahm, averages }, size);
      const boxes = [...svg.matchAll(/<text class="year" x="([\d.]+)"[^>]*>([^<]*)</g)].map((m) => {
        const half = (m[2]!.length * 12.5 * 0.56) / 2;
        return { text: m[2]!, x0: Number(m[1]) - half, x1: Number(m[1]) + half };
      });
      expect(boxes.length).toBeGreaterThanOrEqual(4);
      expect(boxes.filter((b) => / \d{4}$/.test(b.text))).toHaveLength(2);
      expect(boxes.at(-1)!.x1).toBeLessThanOrEqual(size.w + 2);
      for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.x0 - boxes[i - 1]!.x1, `${size.name}: ${boxes[i - 1]!.text} | ${boxes[i]!.text}`).toBeGreaterThanOrEqual(6);
    }
  });
  it("holds the trigger in view when the rate is past it, and when it sets a new low", () => {
    const last = (value: number) => ({ ...full.sahm, averages: full.sahm.averages.map((a, i, all) => (i === all.length - 1 ? { ...a, value } : a)) });
    for (const v of [5.6, 3.8]) {
      const svg = unemploymentChart(last(v));
      const ys = ptsOf(dataPaths(svg)[0]!).map((p) => p.y).concat(Number(attr(tag(svg, "line", "threshold trigger")[0]!, "y1")));
      for (const y of ys) expect(y).toBeGreaterThan(0);
      expect(labelsOf(svg)).toContain("Low of the 12 months before: 4.17%"); // the latest month never counts as its own low
    }
  });
});

describe("sahmChart with no points", () => {
  it("says so", () => expect(sahmChart({ ...charts.sahm, points: [] })).toContain("No data."));
});

describe("the keys", () => {
  const items = (html: string) => [...html.matchAll(/<li>(.*?)<\/li>/g)].map((m) => m[1]!);
  const text = (li: string) => li.replace(/<svg.*?<\/svg>/, "").replace(/<[^>]+>/g, "").replace(/&#39;/g, "'");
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
    expect(jobs).toMatch(/<svg [^>]*aria-label="Combined jobs and hiring indicator, daily, since January 2025"/);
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
    const width = Number(svg.match(/viewBox="0 0 (\d+) /)![1]);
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
      expect(a.box.x1, `"${a.text}" runs off the right`).toBeLessThanOrEqual(width + 0.5);
    });
  }

  it("keeps labels clear on the live Sahm and jobs charts", () => {
    expectClear(sahm);
    expectClear(jobs);
  });

  it("keeps the newest January label inside the chart when the year has just turned", () => {
    for (const [data, size] of [[charts.jobs, undefined], [full.jobs, TABLET], [full.jobs, DESKTOP]] as const) {
      const last = data.points.at(-1)!;
      const points = [...data.points, { ...last, date: "2027-01-02" }];
      const svg = jobsChart({ ...data, points }, ...(size ? [size] : []));
      const x = Number(svg.match(/<text class="year" x="([\d.]+)"[^>]*>Jan 2027</)![1]);
      const width = Number(svg.match(/viewBox="0 0 (\d+) /)![1]);
      expect(x + ("Jan 2027".length * 12.5 * 0.56) / 2).toBeLessThanOrEqual(width);
    }
  });

  it("keeps them clear on the wider charts, with year labels that never run together", () => {
    for (const size of [TABLET, DESKTOP]) {
      const wide = [sahmChart(full.sahm, size), jobsChart(full.jobs, size)];
      for (const svg of wide) {
        expect(svg).toContain(`viewBox="0 0 ${size.w} `);
        expectClear(svg);
        const xs = [...svg.matchAll(/<text class="year" x="([\d.]+)"/g)].map((m) => Number(m[1]));
        expect(xs.length).toBeGreaterThan(4);
        xs.slice(1).forEach((x, i) => expect(x - xs[i]!).toBeGreaterThanOrEqual(36));
      }
      expect(wide[0]).toContain("Sahm reading since 2000");
      expect(wide[1]).toContain("since January 2022");
      expect(kb(wide[0]!)).toBeLessThan(50);
      expect(kb(wide[1]!)).toBeLessThan(50);
      const every = [...wide, sahm, jobs].join("");
      expect(new Set(ids(every)).size).toBe(ids(every).length);
    }
  });

  it("keeps them clear when Sahm reaches 3.0", () => {
    const n = charts.sahm.points.length;
    const points = charts.sahm.points.map((p, i) => (i >= n - 8 ? { ...p, value: Math.round((p.value + ((i - (n - 8)) / 7) * (3 - p.value)) * 10000) / 10000 } : p));
    const svg = sahmChart({ ...charts.sahm, points });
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
