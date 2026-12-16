import type { Charts } from "../data";
import { esc, FONT, n2, PHONE, svgOpen, type ChartSize } from "./frame";
import { linear, niceStep, type Domain } from "./scale";

const MINUS = "−";
const RIGHT = 10; // room right of the plot: the end dot, and a little air
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const CHAR_W = 0.54; // average glyph width in ems: Inter measures about 0.45 here, so this leaves a fifth to spare
const PAD = 2; // clear space kept between a label and any line or dot

type Pt = { x: number; y: number };
type Box = [number, number, number, number]; // x0, y0, x1, y1, plot-relative (0 is the top of the plot)

/* ---------- geometry ---------- */

/** Does the segment a-b pass within `pad` of the box? (Liang-Barsky clip against the grown box.) */
function segHitsBox(a: Pt, b: Pt, box: Box, pad: number): boolean {
  const [x0, y0, x1, y1] = [box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  for (const [p, q] of [[-dx, a.x - x0], [dx, x1 - a.x], [-dy, a.y - y0], [dy, y1 - a.y]] as const) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return true;
}

const boxesHit = (a: Box, b: Box, pad: number) => a[0] < b[2] + pad && a[2] > b[0] - pad && a[1] < b[3] + pad && a[3] > b[1] - pad;

interface Obstacles {
  lines: Pt[][]; // polylines: data lines and threshold lines
  boxes: Box[]; // dots, labels already placed
}

const clashes = (box: Box, o: Obstacles, ignoreLine = -1) =>
  o.boxes.some((b) => boxesHit(box, b, 1)) ||
  o.lines.some((l, k) => k !== ignoreLine && l.some((p, i) => i > 0 && segHitsBox(l[i - 1]!, p, box, PAD)));

/* ---------- labels ---------- */

interface Spot {
  x: number; // x of the anchor
  y: number; // baseline, plot-relative
  anchor: "start" | "end";
  box: Box;
  cost: number;
  lift: number; // how far a threshold label stands off its line, 0 when it sits directly beside it
}

const textWidth = (text: string, bold: boolean) => text.length * FONT * (CHAR_W + (bold ? 0.05 : 0));
const boxAt = (x: number, y: number, anchor: "start" | "end", w: number): Box => [anchor === "end" ? x - w : x, y - FONT, anchor === "end" ? x : x + w, y + 4];

/** Candidate spots round a data point, nearest first. Nothing is placed here; the caller takes the first that is clear. */
function spotsNear(p: Pt, w: number, maxY: number, minY: number, width: number): Spot[] {
  const out: Spot[] = [];
  const consider = (x: number, y: number, anchor: "start" | "end") => {
    const box = boxAt(x, y, anchor, w);
    if (box[0] < 2 || box[2] > width - 2 || box[1] < minY || box[3] > maxY) return;
    const dx = Math.max(box[0] - p.x, 0, p.x - box[2]);
    const dy = Math.max(box[1] - p.y, 0, p.y - box[3]);
    out.push({ x, y, anchor, box, cost: Math.hypot(dx, dy) + 0.02 * Math.abs(y - p.y), lift: 0 });
  };
  for (let y = p.y - 64; y <= p.y + 64; y += 3) {
    for (let r = -170; r <= 4; r += 5) consider(p.x + r + 5, y, "end"); // label ends at or before the point
    for (let r = 7; r <= 120; r += 5) consider(p.x + r, y, "start"); // or starts just after it
  }
  return out.sort((a, b) => a.cost - b.cost);
}

/** Spots for a threshold label: along the line from the left, above it, then below. */
function spotsBeside(lineY: number, w: number, left: number, right: number, minY: number, maxY: number): Spot[] {
  const out: Spot[] = [];
  const sides: [number, number][] = [[-6, 0], [FONT + 5, 6]]; // [baseline offset, extra cost]
  for (let step = 0; step <= 30; step++) {
    const lift = step * 3; // if the line itself is crowded, go a little further off it
    for (const [off, extra] of sides) {
      const y = off < 0 ? lineY + off - lift : lineY + off + lift;
      const xs: number[] = [];
      for (let x = left; x + w <= right + 0.5; x += 4) xs.push(x);
      for (let x = left - 4; x >= 2; x -= 4) xs.push(x);
      for (const x of xs) {
        const box = boxAt(x, y, "start", w);
        if (box[1] < minY || box[3] > maxY) continue;
        out.push({ x, y, anchor: "start", box, cost: lift * 4 + extra + Math.abs(x - left) * (x >= left ? 0.4 : 0.5), lift });
      }
    }
  }
  return out.sort((a, b) => a.cost - b.cost);
}

interface Label {
  text: string;
  cls: string;
  bold: boolean;
  spot: Spot;
}

/* ---------- shared drawing ---------- */

const formatTick = (v: number) => (v < 0 ? MINUS : "") + Math.abs(v).toFixed(2);
const n1 = (x: number) => String(Math.round(x * 10) / 10);

/** A value domain that fits the values closely, ending on tick values. For a line whose zero is far away. */
function closeDomain(values: number[]): { domain: Domain; step: number } {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = Math.max((hi - lo) * 0.06, 0.01);
  const step = niceStep(hi - lo + 2 * pad, 5);
  return { domain: [Number((Math.floor((lo - pad) / step) * step).toFixed(6)), Number((Math.ceil((hi + pad) / step) * step).toFixed(6))], step };
}

/** A value domain that holds zero and every value given, with a little air, ending on tick values. */
function niceDomain(values: number[]): { domain: Domain; step: number } {
  const finite = values.filter((v) => Number.isFinite(v));
  const lo = Math.min(0, ...finite);
  const hi = Math.max(0, ...finite);
  if (hi === lo) return { domain: [-1, 1], step: 1 };
  const pad = (hi - lo) * 0.06;
  const step = niceStep(hi - lo + 2 * pad, 6);
  const low = lo < 0 ? Math.floor((lo - pad) / step) * step : 0;
  const high = hi > 0 ? Math.ceil((hi + pad) / step) * step : 0;
  return { domain: [Number(low.toFixed(6)), Number(high.toFixed(6))], step };
}

function tickValues(domain: Domain, step: number): number[] {
  const out: number[] = [];
  for (let i = Math.ceil(domain[0] / step - 1e-9); i <= Math.floor(domain[1] / step + 1e-9); i++) out.push(Number((i * step).toFixed(6)));
  return out;
}

const pathD = (pts: Pt[], dy: number) => pts.map((p, i) => `${i ? "L" : "M"}${n1(p.x)},${n1(p.y + dy)}`).join("");

interface LineSpec {
  cls: string;
  pts: Pt[];
  colour: string;
  width: number;
  dash?: string;
}

const lineSvg = (l: LineSpec, dy: number) =>
  `<path class="line ${l.cls}" d="${pathD(l.pts, dy)}" fill="none" stroke-width="${l.width}" stroke-linejoin="round"${l.dash ? ` stroke-dasharray="${l.dash}"` : ""} style="stroke:${l.colour}"/>`;

interface Frame {
  plotH: number;
  left: number;
  domain: Domain;
  step: number;
  tick: (v: number) => string;
}

function frameFor(values: number[], plotH: number): Frame {
  const { domain, step } = niceDomain(values);
  const longest = Math.max(...tickValues(domain, step).map((t) => formatTick(t).length));
  return { plotH, left: Math.ceil(longest * FONT * 0.6) + 12, domain, step, tick: formatTick };
}

function monthIndex(period: string): number {
  const [y, m] = period.split("-");
  return Number(y) * 12 + Number(m) - 1;
}
function dayIndex(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Math.round(Date.UTC(y!, m! - 1, d!) / 86400000);
}

interface Threshold {
  cls: string; // "trigger" | "warning" | "us" | "low"
  value: number;
  text: string;
  colour: string;
  dash?: string;
  width: number;
}

interface Wanted {
  text: string;
  cls: string;
  at: Pt; // the point the label belongs to
}

interface Scene {
  title: string;
  desc: string;
  frame: Frame;
  x1: number;
  sy: (v: number) => number;
  lines: LineSpec[]; // drawn in order
  thresholds: Threshold[];
  dots: { cls: string; at: Pt; r: number; fill: string }[];
  size: ChartSize;
  wanted: Wanted[]; // placed in this order, after the thresholds
  xLabels: { x: number; text: string }[];
  points: string; // invisible hit points; "__DY__" marks a plot-relative y
}

function render(s: Scene): string {
  const { frame, sy, x1 } = s;
  const plotH = frame.plotH;
  const lineObstacles: Pt[][] = s.lines.map((l) => l.pts);
  const thresholdPolys = s.thresholds.map((t) => [{ x: frame.left, y: sy(t.value) }, { x: x1, y: sy(t.value) }]);
  const o: Obstacles = {
    lines: [...lineObstacles, ...thresholdPolys, [{ x: frame.left, y: sy(0) }, { x: x1, y: sy(0) }]],
    boxes: [
      ...s.dots.map((d): Box => [d.at.x - d.r - 1, d.at.y - d.r - 1, d.at.x + d.r + 1, d.at.y + d.r + 1]),
    ],
  };
  const minY = -34;
  const labels: Label[] = [];

  // Threshold labels: directly above their own line, else directly below it. Only if neither is clear do they stand off
  // the line, and failing that they sit near it with the white outline behind the text (steep data only).
  s.thresholds.forEach((t, k) => {
    const spots = spotsBeside(sy(t.value), textWidth(t.text, false), frame.left + 6, x1, minY, plotH);
    const own = lineObstacles.length + k;
    const spot =
      spots.find((c) => c.lift === 0 && !clashes(c.box, o, own)) ??
      spots.find((c) => !clashes(c.box, o, own)) ??
      spots.find((c) => !o.boxes.some((b) => boxesHit(c.box, b, 1))) ??
      spots[0]!;
    o.boxes.push(spot.box);
    labels.push({ text: t.text, cls: "threshold-label", bold: false, spot });
  });
  for (const want of s.wanted) {
    const spots = spotsNear(want.at, textWidth(want.text, true), plotH, minY, s.size.w);
    const spot = spots.find((c) => !clashes(c.box, o)) ?? spots[0]!; // nowhere is clear: keep the nearest rather than drop the label
    o.boxes.push(spot.box);
    labels.push({ text: want.text, cls: want.cls, bold: true, spot });
  }

  const reachUp = Math.max(0, ...labels.map((l) => -l.spot.box[1]));
  const top0 = Math.max(8, Math.ceil(reachUp) + 4);
  const axisY = top0 + plotH + 4 + FONT + 4;
  const height = Math.ceil(axisY + 6);
  const Y = (v: number) => n2(top0 + v);
  const out: string[] = [...svgOpen(s.title, s.desc, height, s.size)];

  const labelBoxes = labels.map((l) => l.spot.box);
  for (const t of tickValues(frame.domain, frame.step)) {
    const ty = sy(t);
    const tb: Box = [frame.left - 6 - FONT * 0.6 * frame.tick(t).length, ty - FONT / 2 - 2, frame.left - 6, ty + FONT / 2 + 2];
    out.push(`<line class="${t === 0 ? "zero" : "grid"}" x1="${frame.left}" x2="${x1}" y1="${Y(ty)}" y2="${Y(ty)}" style="stroke:${t === 0 ? "var(--ink)" : "var(--rule)"}" stroke-width="${t === 0 ? 1.5 : 1}"/>`);
    if (!labelBoxes.some((b) => boxesHit(tb, b, 1))) out.push(`<text class="tick" x="${frame.left - 6}" y="${Y(ty + FONT / 3)}" text-anchor="end" font-size="${FONT}" style="fill:var(--muted)">${frame.tick(t)}</text>`);
  }
  for (const xl of s.xLabels) out.push(`<text class="year" x="${n2(xl.x)}" y="${n2(axisY)}" text-anchor="middle" font-size="${FONT}" style="fill:var(--muted)">${esc(xl.text)}</text>`);

  for (const t of s.thresholds) {
    out.push(`<line class="threshold ${t.cls}" x1="${frame.left}" x2="${x1}" y1="${Y(sy(t.value))}" y2="${Y(sy(t.value))}" stroke-width="${t.width}"${t.dash ? ` stroke-dasharray="${t.dash}"` : ""} style="stroke:${t.colour}"/>`);
  }
  for (const l of s.lines) out.push(lineSvg(l, top0));
  for (const d of s.dots) out.push(`<circle class="dot ${d.cls}" cx="${n2(d.at.x)}" cy="${Y(d.at.y)}" r="${d.r}" stroke-width="2" style="fill:${d.fill};stroke:var(--ground)"/>`);
  if (s.points) out.push(s.points.replace(/__DY__(-?[\d.]+)/g, (_m, v) => Y(Number(v))));

  for (const l of labels) {
    out.push(
      `<text class="line-label ${l.cls}" x="${n2(l.spot.x)}" y="${Y(l.spot.y)}" text-anchor="${l.spot.anchor}" font-size="${FONT}" stroke-width="3" stroke-linejoin="round" paint-order="stroke" style="fill:${l.bold ? "var(--ink)" : "var(--text-secondary)"};stroke:var(--ground)"${l.bold ? ' font-weight="600"' : ""}>${esc(l.text)}</text>`,
    );
  }
  out.push("</svg>");
  return out.join("");
}

/* ---------- Sahm ---------- */

const monthOf = (period: string) => MONTHS[Number(period.split("-")[1]) - 1] ?? period;
const longMonth = (period: string) => `${MONTH_NAMES[Number(period.split("-")[1]) - 1] ?? period} ${period.split("-")[0]}`;

/** The Sahm reading and its trigger. Draws every point it is given, oldest first. */
export function sahmChart(data: Charts["sahm"], size: ChartSize = PHONE): string {
  const points = data.points;
  const since = points[0]?.period.slice(0, 4) ?? "";
  const title = since ? `Sahm reading since ${since}` : "Sahm reading";
  if (!points.length) return [...svgOpen(title, "No data.", 40, size), "</svg>"].join("");

  const values = [...points.map((p) => p.value), data.threshold, data.usReference];
  const frame = frameFor(values, size.name === "phone" ? 250 : 320);
  const m0 = monthIndex(points[0]!.period);
  const m1 = Math.max(monthIndex(points.at(-1)!.period), m0 + 1);
  const x1 = size.w - RIGHT;
  const sx = linear([m0, m1], [frame.left + 6, x1]);
  const sy = linear(frame.domain, [frame.plotH, 0]);
  const at = (period: string, v: number): Pt => ({ x: sx(monthIndex(period)), y: sy(v) });

  const last = points.at(-1)!;
  const lastPt = at(last.period, last.value);
  const actual = points.map((p) => at(p.period, p.value));
  const lines: LineSpec[] = [{ cls: "actual", pts: actual, colour: "var(--ink)", width: size.name === "phone" ? 2.5 : 2 }];

  const wanted: Wanted[] = [{ text: `${monthOf(last.period)} ${last.value.toFixed(2)}`, cls: "latest", at: lastPt }];
  const dots: Scene["dots"] = [{ cls: "latest", at: lastPt, r: 4.5, fill: "var(--ink)" }];
  const xLabels: Scene["xLabels"] = [];
  const yearW = sx(m0 + 12) - sx(m0);
  const every = [1, 2, 5, 10].find((n) => n * yearW >= 40) ?? 20; // years between labels, so they never run together
  for (let m = m0; m <= m1; m++) if (m % (12 * every) === 0) xLabels.push({ x: Math.min(sx(m), size.w - 18), text: String(m / 12) });
  if (!xLabels.length) xLabels.push({ x: sx(m0), text: points[0]!.period.slice(0, 4) });

  const hit = points.map((p, i) => `<circle cx="${n1(actual[i]!.x)}" cy="__DY__${n1(actual[i]!.y)}" r="3" data-period="${esc(p.period)}" data-value="${esc(String(p.value))}"/>`).join("");

  // on tablets the long label doesn't fit between the 2009 and 2020 peaks
  const trigger = `RBA staff trigger ${data.threshold.toFixed(2)}`;
  const desc = `Latest: ${longMonth(last.period)}, ${last.value.toFixed(2)}. The trigger is ${data.threshold.toFixed(2)}.`;
  return render({
    size,
    title,
    desc,
    frame,
    x1,
    sy,
    lines,
    thresholds: [
      { cls: "trigger", value: data.threshold, text: `${trigger}${size.name === "tablet" ? "" : " · used for verdict"}`, colour: "var(--verdict-yes)", width: 1.5 },
      { cls: "us", value: data.usReference, text: `US rule ${data.usReference.toFixed(2)} · reference`, colour: "var(--muted)", dash: "4 4", width: 1.25 },
    ],
    dots,
    wanted,
    xLabels,
    points: `<g class="points" fill="transparent">${hit}</g>`,
  });
}

/**
 * Where unemployment is now: the three-month average over the 13 months the latest reading looks at, with its low and
 * the line where the rule says yes. The low leaves out the latest month, as the rule does.
 */
export function unemploymentChart(data: Charts["sahm"], size: ChartSize = PHONE): string {
  const points = data.averages;
  const last = points.at(-1)!;
  const before = points.slice(0, -1);
  const low = Math.min(...before.map((p) => p.value));
  const yes = low + data.threshold;
  const pct = (v: number) => `${v.toFixed(2)}%`;

  const { domain, step } = closeDomain([...points.map((p) => p.value), yes]);
  const frame: Frame = { plotH: size.name === "phone" ? 220 : 260, left: Math.ceil(4 * FONT * 0.6) + 12, domain, step, tick: (v) => `${v.toFixed(1)}%` };
  const m0 = monthIndex(points[0]!.period);
  const m1 = monthIndex(last.period);
  const x1 = size.w - RIGHT;
  const sx = linear([m0, m1], [frame.left + 6, x1]);
  const sy = linear(domain, [frame.plotH, 0]);
  const pts = points.map((p): Pt => ({ x: sx(monthIndex(p.period)), y: sy(p.value) }));
  const lastPt = pts.at(-1)!;

  const xLabels: Scene["xLabels"] = [];
  const every = [1, 2, 3].find((n) => n * (sx(m0 + 1) - sx(m0)) >= 60) ?? 4; // months between labels, counted back from the latest: room for "Nov 2025" beside "Jan 2026"
  let year = "";
  for (const p of points) {
    if ((m1 - monthIndex(p.period)) % every !== 0) continue;
    const y = p.period.slice(0, 4);
    const text = y === year ? monthOf(p.period) : `${monthOf(p.period)} ${y}`;
    xLabels.push({ x: Math.min(sx(monthIndex(p.period)), size.w - (text.length * FONT * 0.56) / 2), text }); // the newest sits right at the edge
    year = y;
  }

  const hit = points.map((p, i) => `<circle cx="${n1(pts[i]!.x)}" cy="__DY__${n1(pts[i]!.y)}" r="3" data-period="${esc(p.period)}" data-value="${esc(String(p.value))}" data-unit="%"/>`).join("");
  return render({
    size,
    title: "Unemployment rate, three-month average",
    desc: `Latest: ${pct(last.value)} in the three months to ${longMonth(last.period)}. Low of the 12 months before: ${pct(low)}. The rule says yes at ${pct(yes)}.`,
    frame,
    x1,
    sy,
    lines: [{ cls: "actual", pts, colour: "var(--ink)", width: 2.5 }],
    thresholds: [
      { cls: "trigger", value: yes, text: `Says yes at ${pct(yes)} (low + ${data.threshold.toFixed(2)})`, colour: "var(--verdict-yes)", width: 1.5 },
      { cls: "low", value: low, text: `Low of the 12 months before: ${pct(low)}`, colour: "var(--muted)", dash: "4 4", width: 1.25 },
    ],
    dots: [{ cls: "latest", at: lastPt, r: 4.5, fill: "var(--ink)" }],
    wanted: [{ text: `${monthOf(last.period)} ${pct(last.value)}`, cls: "latest", at: lastPt }],
    xLabels,
    points: `<g class="points" fill="transparent">${hit}</g>`,
  });
}

/* ---------- Jobs and hiring ---------- */

const dateParts = (date: string) => date.split("-").map(Number) as [number, number, number];

/**
 * Keeps every `every`th point, the first and last, and the highest and lowest. It also always keeps both points either
 * side of any crossing of a reference line (`lineYs`), and every local peak above the first of them (the warning line),
 * so a short spike over a line is never thinned away.
 */
function thin(pts: Pt[], every: number, lineYs: number[], warnY: number): Pt[] {
  let top = 0;
  let bottom = 0;
  pts.forEach((p, i) => {
    if (p.y < pts[top]!.y) top = i;
    if (p.y > pts[bottom]!.y) bottom = i;
  });
  const keep = new Set<number>([top, bottom, pts.length - 1]);
  pts.forEach((p, i) => {
    if (i % every === 0) keep.add(i);
    const next = pts[i + 1];
    if (next) for (const ly of lineYs) if (p.y < ly !== next.y < ly) keep.add(i).add(i + 1);
    if (p.y < warnY && p.y <= (pts[i - 1]?.y ?? Infinity) && p.y <= (next?.y ?? Infinity)) keep.add(i); // y runs downward: smaller is higher
  });
  return pts.filter((_, i) => keep.has(i));
}

/** The jobs-and-hiring indicator with its warning line. */
export function jobsChart(data: Charts["jobs"], size: ChartSize = PHONE): string {
  const rows = data.points;
  if (!rows.length) return [...svgOpen("Combined jobs and hiring indicator, daily", "No data.", 40, size), "</svg>"].join("");
  const [fy, fm] = dateParts(rows[0]!.date);
  const title = `Combined jobs and hiring indicator, daily, since ${MONTH_NAMES[fm - 1]} ${fy}`;

  const values = rows.flatMap((r) => [r.combined, r.unemployment, r.ads]).concat(data.threshold, data.usReference);
  const frame = frameFor(values, size.name === "phone" ? 300 : 320);
  const d0 = dayIndex(rows[0]!.date);
  const d1 = Math.max(dayIndex(rows.at(-1)!.date), d0 + 1);
  const x1 = size.w - RIGHT;
  const sx = linear([d0, d1], [frame.left + 6, x1]);
  const sy = linear(frame.domain, [frame.plotH, 0]);
  const series = (k: "combined" | "unemployment" | "ads"): Pt[] => rows.map((r) => ({ x: sx(dayIndex(r.date)), y: sy(r[k]) }));
  const all = { combined: series("combined"), unemployment: series("unemployment"), ads: series("ads") };

  const lineYs = [sy(data.threshold), sy(data.usReference)];
  const thinned = (k: keyof typeof all) => thin(all[k], 3, lineYs, lineYs[0]!);
  const lines: LineSpec[] = [
    // combined is the lower of the two, so it is drawn thick underneath and job ads thin on top: both show where they overlap
    { cls: "combined", pts: thinned("combined"), colour: "var(--ink)", width: 4 },
    { cls: "unemployment", pts: thinned("unemployment"), colour: "var(--muted)", width: 1.5 },
    { cls: "ads", pts: thinned("ads"), colour: "var(--data)", width: 1.5 },
  ];
  const end = (k: keyof typeof all) => all[k].at(-1)!;
  const lastRow = rows.at(-1)!;
  const [ly, lm, ld] = dateParts(lastRow.date);
  const wanted: Wanted[] = [
    { text: `${ld} ${MONTHS[lm - 1]} ${lastRow.combined.toFixed(2)}`, cls: "latest", at: end("combined") },
  ];

  const xLabels: Scene["xLabels"] = [];
  for (let y = fy; y <= ly; y++) {
    for (const m of [1, 7]) {
      const d = dayIndex(`${y}-${String(m).padStart(2, "0")}-01`);
      if (d < d0 || d > d1) continue;
      const text = MONTHS[m - 1]! + (m === 1 || !xLabels.length ? ` ${y}` : "");
      xLabels.push({ x: Math.min(sx(d), size.w - (text.length * FONT * 0.56) / 2), text }); // the newest can sit right at the edge
    }
  }

  const hit: string[] = [];
  rows.forEach((r, i) => {
    if (i % 7 !== 0 && i !== rows.length - 1) return;
    hit.push(`<circle cx="${n1(all.combined[i]!.x)}" cy="__DY__${n1(all.combined[i]!.y)}" r="3" data-date="${esc(r.date)}" data-value="${esc(String(r.combined))}"/>`);
  });

  const desc = `Latest combined value: ${lastRow.combined.toFixed(2)} on ${ld} ${MONTH_NAMES[lm - 1]} ${ly}. The warning line is ${data.threshold.toFixed(2)}.`;
  return render({
    size,
    title,
    desc,
    frame,
    x1,
    sy,
    lines,
    thresholds: [
      { cls: "warning", value: data.threshold, text: `Warning at ${data.threshold.toFixed(2)}`, colour: "var(--forecast)", width: 1.5 },
      { cls: "us", value: data.usReference, text: `US ${data.usReference.toFixed(2)} · reference`, colour: "var(--muted)", dash: "4 4", width: 1.25 },
    ],
    dots: [{ cls: "latest", at: end("combined"), r: 4.5, fill: "var(--ink)" }],
    wanted,
    xLabels,
    points: `<g class="points" fill="transparent">${hit.join("")}</g>`,
  });
}

/* ---------- Keys: HTML lists to sit above the charts; the panel task adds the CSS ---------- */

const SAMPLE_W = 36;
const SAMPLE_H = 14;

function sample(inner: string): string {
  return `<svg class="key-sample" width="${SAMPLE_W}" height="${SAMPLE_H}" viewBox="0 0 ${SAMPLE_W} ${SAMPLE_H}" aria-hidden="true" focusable="false">${inner}</svg>`;
}
const keyLine = (colour: string, width: number, dash?: string) =>
  sample(`<line x1="1" y1="${SAMPLE_H / 2}" x2="${SAMPLE_W - 1}" y2="${SAMPLE_H / 2}" stroke="${colour}" stroke-width="${width}"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`);
const keyItem = (svg: string, text: string) => `<li>${svg}<span>${esc(text)}</span></li>`;

/** The key for the jobs-and-hiring chart. */
export function jobsKey(_data?: Charts["jobs"]): string {
  return `<ul class="chart-key">${[
    keyItem(keyLine("var(--ink)", 4), "Combined (the lower of the two)"),
    keyItem(keyLine("var(--muted)", 1.5), "Unemployment"),
    keyItem(keyLine("var(--data)", 1.5), "Job ads"),
  ].join("")}</ul>`;
}
