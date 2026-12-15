import type { Charts } from "../data";
import { esc, FONT, n2, svgOpen, W } from "./frame";
import { linear, niceStep, type Domain } from "./scale";

const MINUS = "−";
const RIGHT = 10; // room right of the plot: the end dot, and a little air
const GUTTER = 0; // extra room for what-if path labels in the Sahm chart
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

const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
/** Do segments a-b and c-d cross? */
function segsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  return cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
}

const boxesHit = (a: Box, b: Box, pad: number) => a[0] < b[2] + pad && a[2] > b[0] - pad && a[1] < b[3] + pad && a[3] > b[1] - pad;

interface Obstacles {
  lines: Pt[][]; // polylines: data lines and threshold lines
  boxes: Box[]; // dots, the range bar, labels already placed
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
}

const textWidth = (text: string, bold: boolean) => text.length * FONT * (CHAR_W + (bold ? 0.05 : 0));
const LINE = 13; // gap between the two lines of a wrapped label
const boxAt = (x: number, y: number, anchor: "start" | "end", w: number, rows = 1): Box => [anchor === "end" ? x - w : x, y - FONT, anchor === "end" ? x : x + w, y + (rows - 1) * LINE + 4];

/** Candidate spots round a data point, nearest first. Nothing is placed here; the caller takes the first that is clear. */
function spotsNear(p: Pt, w: number, maxY: number, minY: number): Spot[] {
  const out: Spot[] = [];
  const consider = (x: number, y: number, anchor: "start" | "end") => {
    const box = boxAt(x, y, anchor, w);
    if (box[0] < 2 || box[2] > W - 2 || box[1] < minY || box[3] > maxY) return;
    const dx = Math.max(box[0] - p.x, 0, p.x - box[2]);
    const dy = Math.max(box[1] - p.y, 0, p.y - box[3]);
    out.push({ x, y, anchor, box, cost: Math.hypot(dx, dy) + 0.02 * Math.abs(y - p.y) });
  };
  for (let y = p.y - 64; y <= p.y + 64; y += 3) {
    for (let r = -170; r <= 4; r += 5) consider(p.x + r + 5, y, "end"); // label ends at or before the point
    for (let r = 7; r <= 120; r += 5) consider(p.x + r, y, "start"); // or starts just after it
  }
  return out.sort((a, b) => a.cost - b.cost);
}

/** Spots for a threshold label: along the line from the left, above it, then below. */
function spotsBeside(lineY: number, w: number, rows: number, left: number, right: number, minY: number, maxY: number, others: number[] = []): Spot[] {
  const out: Spot[] = [];
  const sides: [number, number][] = [[-6, 0], [FONT + 5, 6]]; // [baseline offset, extra cost]
  for (let step = 0; step <= 30; step++) {
    const lift = step * 3; // if the line itself is crowded, go a little further off it
    for (const [off, extra] of sides) {
      const y = off < 0 ? lineY + off - (rows - 1) * LINE - lift : lineY + off + lift;
      const xs: number[] = [];
      for (let x = left; x + w <= right + 0.5; x += 4) xs.push(x);
      for (let x = left - 4; x >= 2; x -= 4) xs.push(x);
      for (const x of xs) {
        const box = boxAt(x, y, "start", w, rows);
        if (box[1] < minY || box[3] > maxY) continue;
        if (others.some((y2) => y2 > Math.min(lineY, off < 0 ? box[1] : box[3]) && y2 < Math.max(lineY, off < 0 ? box[1] : box[3]))) continue; // would jump over another threshold
        out.push({ x, y, anchor: "start", box, cost: lift * 4 + extra + Math.abs(x - left) * (x >= left ? 0.4 : 0.5) });
      }
    }
  }
  return out.sort((a, b) => a.cost - b.cost);
}

function firstClear(spots: Spot[], o: Obstacles, ignoreLine = -1): Spot | undefined {
  return spots.find((s) => !clashes(s.box, o, ignoreLine));
}

/** One line, then (if that finds no clear room) the label cut in two at its dot or its middle space. */
function wraps(text: string): string[][] {
  const dot = text.indexOf(" · ");
  const mid = text.indexOf(" ", Math.floor(text.length / 2) - 3);
  const cut = dot > 0 ? dot + 2 : mid;
  return cut > 0 && cut < text.length - 1 ? [[text], [text.slice(0, cut + 1), text.slice(cut + 1)]] : [[text]];
}

/** How many lines (other than its own) and boxes a leader from `p` to its label crosses. */
function leaderCrossings(leader: [Pt, Pt] | null, o: Obstacles, own: number): number {
  if (!leader) return 0;
  const [a, b] = leader;
  let n = 0;
  o.lines.forEach((l, k) => {
    if (k !== own && l.some((q, i) => i > 0 && segsCross(a, b, l[i - 1]!, q))) n++;
  });
  for (const bx of o.boxes) if (!(a.x >= bx[0] && a.x <= bx[2] && a.y >= bx[1] && a.y <= bx[3]) && segHitsBox(a, b, bx, 0)) n++;
  return n;
}

interface Label {
  text: string;
  cls: string;
  bold: boolean;
  spot: Spot;
  rows: string[]; // one line, or two when a long label had to be cut
  leader: [Pt, Pt] | null;
}

/** A line from a point to the nearest edge of its label, when the label could not stay beside it. */
function leaderFor(p: Pt, box: Box): [Pt, Pt] | null {
  const q = { x: Math.min(Math.max(p.x, box[0]), box[2]), y: p.y < box[1] ? box[1] + 1 : p.y > box[3] ? box[3] - 4 : p.y };
  return Math.hypot(q.x - p.x, q.y - p.y) > 12 ? [p, q] : null;
}

/* ---------- shared drawing ---------- */

const formatTick = (v: number) => (v < 0 ? MINUS : "") + Math.abs(v).toFixed(2);
const n1 = (x: number) => String(Math.round(x * 10) / 10);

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
}

function frameFor(values: number[], plotH: number): Frame {
  const { domain, step } = niceDomain(values);
  const longest = Math.max(...tickValues(domain, step).map((t) => formatTick(t).length));
  return { plotH, left: Math.ceil(longest * FONT * 0.6) + 12, domain, step };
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
  cls: string; // "trigger" | "warning" | "us"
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
  own: number; // index of the line it names, whose crossing a leader may ignore; -1 for none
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
  range?: { x: number; y0: number; y1: number } | undefined;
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
      ...(s.range ? [[s.range.x - 3, s.range.y0, s.range.x + 3, s.range.y1] as Box] : []),
    ],
  };
  const minY = -34;
  const labels: Label[] = [];

  s.thresholds.forEach((t, k) => {
    const options = wraps(t.text);
    const others = s.thresholds.filter((_, j) => j !== k).map((u) => sy(u.value));
    let rows = options[0]!;
    let spot: Spot | undefined;
    for (const jump of [false, true]) {
      for (const opt of options) {
        rows = opt;
        const w = Math.max(...opt.map((r) => textWidth(r.trim(), false)));
        spot = firstClear(spotsBeside(sy(t.value), w, opt.length, frame.left + 6, x1, minY, plotH, jump ? [] : others), o, lineObstacles.length + k);
        if (spot) break;
      }
      if (spot) break;
    }
    if (!spot) {
      rows = options.at(-1)!; // nowhere is clear: take the shortest form beside its line
      spot = spotsBeside(sy(t.value), Math.max(...rows.map((r) => textWidth(r.trim(), false))), rows.length, frame.left + 6, x1, minY, plotH)[0]!;
    }
    // A label that had to stand off its line gets a thin leader down to it, at the x where that crosses fewest lines.
    const lineY = sy(t.value);
    const above = spot.box[3] < lineY;
    const dist = above ? lineY - spot.box[3] : spot.box[1] - lineY;
    let leader: [Pt, Pt] | null = null;
    if (dist > 8) {
      let best = Infinity;
      let pick: [Pt, Pt] | null = null;
      for (let x = spot.box[0] + 6; x <= spot.box[2] - 6; x += 6) {
        const cand: [Pt, Pt] = [{ x, y: lineY }, { x, y: above ? spot.box[3] : spot.box[1] }];
        const n = leaderCrossings(cand, o, lineObstacles.length + k);
        if (n < best) {
          best = n;
          pick = cand;
        }
      }
      // Across another label is worse than no leader at all: the label carries its own number.
      const crossesLabel = pick !== null && o.boxes.some((bx) => segHitsBox(pick![0], pick![1], bx, 0) && !(bx[0] === spot.box[0] && bx[1] === spot.box[1]));
      leader = crossesLabel ? null : pick;
    }
    o.boxes.push(spot.box);
    if (leader) o.lines.push(leader);
    labels.push({ text: t.text, cls: "threshold-label", bold: false, spot, rows, leader });
  });
  for (const want of s.wanted) {
    const bold = want.cls === "latest";
    const spots = spotsNear(want.at, textWidth(want.text, bold), plotH, minY);
    const free = spots.filter((c) => !clashes(c.box, o));
    // Of the free spots, the one that is nearest once each line its leader would cross counts as 30 px; if none is free, the nearest at all, rather than drop the label.
    let best = Infinity;
    let spot = spots[0]!;
    for (const c of free) {
      const lead = leaderFor(want.at, c.box);
      const cost = c.cost + 30 * leaderCrossings(lead, o, want.own);
      if (cost < best) {
        best = cost;
        spot = c;
      }
    }
    const leader = leaderFor(want.at, spot.box);
    o.boxes.push(spot.box);
    if (leader) o.lines.push(leader);
    labels.push({ text: want.text, cls: want.cls, bold, spot, rows: [want.text], leader });
  }

  const reachUp = Math.max(0, ...labels.map((l) => -l.spot.box[1]));
  const top0 = Math.max(8, Math.ceil(reachUp) + 4);
  const axisY = top0 + plotH + 4 + FONT + 4;
  const height = Math.ceil(axisY + 6);
  const Y = (v: number) => n2(top0 + v);
  const out: string[] = [...svgOpen(s.title, s.desc, height)];

  const labelBoxes = labels.map((l) => l.spot.box);
  for (const t of tickValues(frame.domain, frame.step)) {
    const ty = sy(t);
    const tb: Box = [frame.left - 6 - FONT * 0.6 * formatTick(t).length, ty - FONT / 2 - 2, frame.left - 6, ty + FONT / 2 + 2];
    out.push(`<line class="${t === 0 ? "zero" : "grid"}" x1="${frame.left}" x2="${x1}" y1="${Y(ty)}" y2="${Y(ty)}" style="stroke:${t === 0 ? "var(--ink)" : "var(--rule)"}" stroke-width="${t === 0 ? 1.5 : 1}"/>`);
    if (!labelBoxes.some((b) => boxesHit(tb, b, 1))) out.push(`<text class="tick" x="${frame.left - 6}" y="${Y(ty + FONT / 3)}" text-anchor="end" font-size="${FONT}" style="fill:var(--muted)">${formatTick(t)}</text>`);
  }
  for (const xl of s.xLabels) out.push(`<text class="year" x="${n2(xl.x)}" y="${n2(axisY)}" text-anchor="middle" font-size="${FONT}" style="fill:var(--muted)">${esc(xl.text)}</text>`);

  for (const t of s.thresholds) {
    out.push(`<line class="threshold ${t.cls}" x1="${frame.left}" x2="${x1}" y1="${Y(sy(t.value))}" y2="${Y(sy(t.value))}" stroke-width="${t.width}"${t.dash ? ` stroke-dasharray="${t.dash}"` : ""} style="stroke:${t.colour}"/>`);
  }
  if (s.range) out.push(`<line class="range" x1="${n2(s.range.x)}" x2="${n2(s.range.x)}" y1="${Y(s.range.y0)}" y2="${Y(s.range.y1)}" stroke-width="4" style="stroke:var(--forecast)"/>`);
  for (const l of s.lines) out.push(lineSvg(l, top0));
  for (const d of s.dots) out.push(`<circle class="dot ${d.cls}" cx="${n2(d.at.x)}" cy="${Y(d.at.y)}" r="${d.r}" stroke-width="2" style="fill:${d.fill};stroke:var(--ground)"/>`);
  if (s.points) out.push(s.points.replace(/__DY__(-?[\d.]+)/g, (_m, v) => Y(Number(v))));

  for (const l of labels) {
    if (l.leader) out.push(`<line class="leader" x1="${n2(l.leader[0].x)}" y1="${Y(l.leader[0].y)}" x2="${n2(l.leader[1].x)}" y2="${Y(l.leader[1].y)}" stroke-width="1" style="stroke:var(--muted)"/>`);
    out.push(
      `<text class="line-label ${l.cls}" x="${n2(l.spot.x)}" y="${Y(l.spot.y)}" text-anchor="${l.spot.anchor}" font-size="${FONT}" stroke-width="3" stroke-linejoin="round" paint-order="stroke" style="fill:${l.bold ? "var(--ink)" : "var(--text-secondary)"};stroke:var(--ground)"${l.bold ? ' font-weight="600"' : ""}>${l.rows.length === 1 ? esc(l.text) : l.rows.map((r, k) => `<tspan x="${n2(l.spot.x)}" dy="${k === 0 ? 0 : LINE}">${esc(r)}</tspan>`).join("")}</text>`,
    );
  }
  out.push("</svg>");
  return out.join("");
}

/* ---------- Sahm ---------- */

type SahmData = Omit<Charts["sahm"], "forecast" | "paths"> & {
  forecast?: Charts["sahm"]["forecast"] | null;
  paths?: Partial<Charts["sahm"]["paths"]> | null;
};

const monthOf = (period: string) => MONTHS[Number(period.split("-")[1]) - 1] ?? period;
const longMonth = (period: string) => `${MONTH_NAMES[Number(period.split("-")[1]) - 1] ?? period} ${period.split("-")[0]}`;

/** The Sahm reading, its trigger and where it could go. Draws every point it is given, oldest first. */
export function sahmChart(data: SahmData): string {
  const points = data.points;
  const forecast = data.forecast ?? null;
  const paths = { rba: data.paths?.rba ?? [], flat: data.paths?.flat ?? [], rising: data.paths?.rising ?? [] };
  const since = points[0]?.period.slice(0, 4) ?? "";
  const title = since ? `Sahm reading since ${since}, and where it could go` : "Sahm reading, and where it could go";
  if (!points.length) return [...svgOpen(title, "No data.", 40), "</svg>"].join("");

  const values = [
    ...points.map((p) => p.value),
    data.threshold,
    data.usReference,
    ...(forecast ? [forecast.value, forecast.valueLow, forecast.valueHigh] : []),
    ...Object.values(paths).flatMap((p) => p.map((q) => q.value)),
  ];
  const frame = frameFor(values, 250);
  const m0 = monthIndex(points[0]!.period);
  const ends = [monthIndex(points.at(-1)!.period), ...Object.values(paths).flatMap((p) => p.map((q) => monthIndex(q.period))), ...(forecast ? [monthIndex(forecast.month)] : [])];
  const m1 = Math.max(...ends, m0 + 1);
  const x1 = W - RIGHT - (paths.rba.length + paths.flat.length + paths.rising.length ? GUTTER : 0);
  const sx = linear([m0, m1], [frame.left + 6, x1]);
  const sy = linear(frame.domain, [frame.plotH, 0]);
  const at = (period: string, v: number): Pt => ({ x: sx(monthIndex(period)), y: sy(v) });

  const last = points.at(-1)!;
  const lastPt = at(last.period, last.value);
  const actual = points.map((p) => at(p.period, p.value));
  const look = {
    rba: { colour: "var(--data)", dash: "7 3" },
    flat: { colour: "var(--muted)", dash: "1.5 3.5" },
    rising: { colour: "var(--text-secondary)", dash: "10 3 2 3" },
  } as const;
  const lines: LineSpec[] = [{ cls: "actual", pts: actual, colour: "var(--ink)", width: 2.5 }];
  for (const k of ["rba", "flat", "rising"] as const) {
    if (paths[k].length) lines.push({ cls: `path ${k}`, pts: [lastPt, ...paths[k].map((p) => at(p.period, p.value))], colour: look[k].colour, width: 2, dash: look[k].dash });
  }

  const wanted: Wanted[] = [{ text: `${monthOf(last.period)} ${last.value.toFixed(2)}`, cls: "latest", at: lastPt, own: 0 }];
  const dots: Scene["dots"] = [{ cls: "latest", at: lastPt, r: 4.5, fill: "var(--ink)" }];
  let range: Scene["range"];
  if (forecast) {
    const f = at(forecast.month, forecast.value);
    dots.push({ cls: "forecast", at: f, r: 4.5, fill: "var(--forecast)" });
    range = { x: f.x, y0: sy(forecast.valueHigh), y1: sy(forecast.valueLow) };
    wanted.push({ text: `${monthOf(forecast.month)} forecast`, cls: "forecast", at: f, own: -1 });
  }
  const endOf = (k: "rba" | "flat" | "rising") => at(paths[k].at(-1)!.period, paths[k].at(-1)!.value);
  const own = (k: string) => lines.findIndex((l) => l.cls === `path ${k}`);
  if (paths.rba.length) wanted.push({ text: "RBA forecast", cls: "path-label", at: endOf("rba"), own: own("rba") });
  if (paths.flat.length) wanted.push({ text: `Stays at ${paths.flat[0]!.rate.toFixed(1)}%`, cls: "path-label", at: endOf("flat"), own: own("flat") });
  if (paths.rising.length) wanted.push({ text: "Rises 0.1 a month", cls: "path-label", at: endOf("rising"), own: own("rising") });

  const xLabels: Scene["xLabels"] = [];
  for (let m = m0; m <= m1; m++) if (m % 12 === 0) xLabels.push({ x: sx(m), text: String(m / 12) });
  if (!xLabels.length) xLabels.push({ x: sx(m0), text: points[0]!.period.slice(0, 4) });

  const hit = points.map((p, i) => `<circle cx="${n1(actual[i]!.x)}" cy="__DY__${n1(actual[i]!.y)}" r="3" data-period="${esc(p.period)}" data-value="${esc(String(p.value))}"/>`).join("");

  let desc = `Latest: ${longMonth(last.period)}, ${last.value.toFixed(2)}. The trigger is ${data.threshold.toFixed(2)}.`;
  if (paths.rba.length) {
    const peak = paths.rba.reduce((a, b) => (b.value > a.value ? b : a));
    desc += ` If the RBA forecast holds, it peaks at ${peak.value.toFixed(2)} in ${longMonth(peak.period)}, ${peak.value >= data.threshold ? "reaching" : "below"} the trigger.`;
  }

  return render({
    title,
    desc,
    frame,
    x1,
    sy,
    lines,
    thresholds: [
      { cls: "trigger", value: data.threshold, text: `RBA staff trigger ${data.threshold.toFixed(2)} · used for verdict`, colour: "var(--verdict-yes)", width: 1.5 },
      { cls: "us", value: data.usReference, text: `US rule ${data.usReference.toFixed(2)} · reference`, colour: "var(--muted)", dash: "4 4", width: 1.25 },
    ],
    dots,
    range,
    wanted,
    xLabels,
    points: `<g class="points" fill="transparent">${hit}</g>`,
  });
}

/* ---------- Jobs and hiring ---------- */

const dateParts = (date: string) => date.split("-").map(Number) as [number, number, number];

/** Keeps every `every`th point, the first and last, and the highest and lowest. */
function thin(pts: Pt[], every: number): Pt[] {
  let top = 0;
  let bottom = 0;
  pts.forEach((p, i) => {
    if (p.y < pts[top]!.y) top = i;
    if (p.y > pts[bottom]!.y) bottom = i;
  });
  return pts.filter((_, i) => i % every === 0 || i === top || i === bottom || i === pts.length - 1);
}

/** The jobs-and-hiring indicator with its warning line. */
export function jobsChart(data: Charts["jobs"]): string {
  const rows = data.points;
  if (!rows.length) return [...svgOpen("Combined jobs and hiring indicator, daily", "No data.", 40), "</svg>"].join("");
  const [fy, fm] = dateParts(rows[0]!.date);
  const title = `Combined jobs and hiring indicator, daily, since ${MONTH_NAMES[fm - 1]} ${fy}`;

  const values = rows.flatMap((r) => [r.combined, r.unemployment, r.ads]).concat(data.threshold, data.usReference);
  const frame = frameFor(values, 240);
  const d0 = dayIndex(rows[0]!.date);
  const d1 = Math.max(dayIndex(rows.at(-1)!.date), d0 + 1);
  const x1 = W - RIGHT;
  const sx = linear([d0, d1], [frame.left + 6, x1]);
  const sy = linear(frame.domain, [frame.plotH, 0]);
  const series = (k: "combined" | "unemployment" | "ads"): Pt[] => rows.map((r) => ({ x: sx(dayIndex(r.date)), y: sy(r[k]) }));
  const all = { combined: series("combined"), unemployment: series("unemployment"), ads: series("ads") };

  const lines: LineSpec[] = [
    { cls: "ads", pts: thin(all.ads, 3), colour: "var(--data)", width: 1.5 },
    { cls: "unemployment", pts: thin(all.unemployment, 3), colour: "var(--muted)", width: 1.5 },
    { cls: "combined", pts: thin(all.combined, 3), colour: "var(--ink)", width: 2.75 },
  ];
  const end = (k: keyof typeof all) => all[k].at(-1)!;
  const lastRow = rows.at(-1)!;
  const [ly, lm, ld] = dateParts(lastRow.date);
  // Combined and job ads often share a stretch of line, so each is named where it can be told apart:
  // combined at its highest point in the last third or so, job ads where it lifts furthest above combined (its end if it never does).
  const late = all.combined.filter((p) => p.x >= frame.left + 0.55 * (x1 - frame.left));
  const high = late.reduce((a, b) => (b.y < a.y ? b : a), end("combined"));
  const apart = all.ads.reduce((a, b, i) => (all.combined[i]!.y - b.y > a.gap ? { gap: all.combined[i]!.y - b.y, p: b } : a), { gap: 3, p: end("ads") }).p;
  const wanted: Wanted[] = [
    { text: `${ld} ${MONTHS[lm - 1]} ${lastRow.combined.toFixed(2)}`, cls: "latest", at: end("combined"), own: 2 },
    { text: "Unemployment", cls: "path-label", at: end("unemployment"), own: 1 },
    { text: "Combined", cls: "path-label", at: high, own: 2 },
    { text: "Job ads", cls: "path-label", at: apart, own: 0 },
  ];

  const xLabels: Scene["xLabels"] = [];
  for (let y = fy; y <= ly; y++) {
    for (const m of [1, 7]) {
      const d = dayIndex(`${y}-${String(m).padStart(2, "0")}-01`);
      if (d < d0 || d > d1) continue;
      xLabels.push({ x: sx(d), text: MONTHS[m - 1]! + (m === 1 || !xLabels.length ? ` ${y}` : "") });
    }
  }

  const hit: string[] = [];
  rows.forEach((r, i) => {
    if (i % 7 !== 0 && i !== rows.length - 1) return;
    hit.push(`<circle cx="${n1(all.combined[i]!.x)}" cy="__DY__${n1(all.combined[i]!.y)}" r="3" data-date="${esc(r.date)}" data-value="${esc(String(r.combined))}"/>`);
  });

  const desc = `Latest combined value: ${lastRow.combined.toFixed(2)} on ${ld} ${MONTH_NAMES[lm - 1]} ${ly}. The warning line is ${data.threshold.toFixed(2)}.`;
  return render({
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
