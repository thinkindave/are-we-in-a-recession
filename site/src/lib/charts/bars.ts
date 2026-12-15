import { linear, ticks, type Domain } from "./scale";
import { esc, FONT, n2, PHONE, svgOpen, type ChartSize } from "./frame";

export { esc };

export interface BarPoint {
  period: string; // "2026-09"
  value: number; // quarterly growth, percent
}

const MINUS = "−";
const LEFT = 44;
const RIGHT = 8;
const ROW = 13;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * One decimal with a true minus. A non-zero value that rounds to zero says which way it went:
 * "down less than 0.1%" or "up less than 0.1%" (never a bare "less than -0.1%", which reads as a big fall).
 */
export function formatLabel(value: number, withPercent = false): string {
  if (value === 0) return withPercent ? "0.0%" : "0.0";
  const text = Math.abs(value).toFixed(1);
  if (Number(text) === 0) return value < 0 ? "down less than 0.1%" : "up less than 0.1%";
  return (value < 0 ? MINUS : "") + text + (withPercent ? "%" : "");
}

function formatTick(value: number): string {
  if (value === 0) return "0%";
  const text = String(Math.abs(value));
  return (value < 0 ? MINUS : "") + text + "%";
}

function quarterName(period: string): string {
  const [year, month] = period.split("-");
  return `${MONTHS[Number(month) - 1] ?? month} quarter ${year}`;
}

function describeLatest(p: BarPoint): string {
  const when = quarterName(p.period);
  if (p.value === 0) return `Latest: ${when}, no change.`;
  const amount = formatLabel(p.value, true).replace(MINUS, ""); // the direction words come from here or below
  const said = /^(down|up) /.test(amount);
  return `Latest: ${when}, ${said ? "" : (p.value < 0 ? "down " : "up ")}${amount}.`;
}

interface Label {
  src: number;
  latest: boolean;
  below: boolean;
  lines: string[];
  w: number;
  x: number;
  y: number; // first-line baseline, plot-relative (0 is the top of the plot)
  leader: Box | null; // thin line from the bar to the label, plot-relative
}

type Box = [number, number, number, number]; // x0, y0, x1, y1
const hit = (a: Box, b: Box) => a[0] < b[2] + 2 && a[2] > b[0] - 2 && a[1] < b[3] + 1 && a[3] > b[1] - 1;
const LINE = 13;
const boxOf = (l: Label, y: number): Box => [l.x - l.w / 2, y - FONT + 2, l.x + l.w / 2, y + (l.lines.length - 1) * LINE + 3];

/** How far past the plot a label may go before it counts as having no room. */
const REACH = 90;

/**
 * Finds spots so that no label touches a bar, another label or another label's leader line, and no leader
 * line crosses a label. A label starts beside its own bar, clear of any taller neighbour, and steps further
 * out a row at a time until it is free; if it ends up away from its bar it gets a leader line, which has to
 * be free too. The latest quarter goes last: it is the one with a leader if anything has to give way.
 *
 * If that leaves a label with no room, it starts again with the latest quarter first and the widest labels
 * last, and leaves out whatever doesn't fit. The latest is always labelled, and every bar still has its
 * tooltip. Returns the labels to draw.
 */
function place(labels: Label[], bars: { top: number; bottom: number }[], xs: (i: number) => number, barW: number, plotH: number): Label[] {
  const barBoxes: Box[] = bars.map((b, i) => [xs(i) - barW / 2, b.top, xs(i) + barW / 2, b.bottom]);
  const latest = labels.filter((l) => l.latest);
  const others = labels.filter((l) => !l.latest);
  const all = fit([...others, ...latest], bars, barBoxes, xs, plotH);
  if (all.length === labels.length) return all;
  return fit([...latest, ...others.sort((a, b) => a.w - b.w || a.src - b.src)], bars, barBoxes, xs, plotH);
}

/** Places each label in turn, leaving out any with no free spot. */
function fit(order: Label[], bars: { top: number; bottom: number }[], barBoxes: Box[], xs: (i: number) => number, plotH: number): Label[] {
  const placed: Box[] = [];
  const kept: Label[] = [];
  for (const l of order) {
    const bar = bars[l.src]!;
    const lx = xs(l.src);
    const near = barBoxes.filter((bb) => bb[0] < l.x + l.w / 2 + 2 && bb[2] > l.x - l.w / 2 - 2);
    const tall = (l.lines.length - 1) * LINE;
    let y = l.below ? Math.max(...near.map((bb) => bb[3])) + FONT + 1 : Math.min(...near.map((bb) => bb[1])) - 4 - tall;
    for (;;) {
      const box = boxOf(l, y);
      if (box[1] < -REACH || box[3] > plotH + REACH) break;
      const gapFrom = l.below ? bar.bottom + 1 : bar.top - 1;
      const gapTo = l.below ? box[1] - 3 : box[3] + 2; // stop short of the glyphs, whose box is taller than ours
      const leader: Box | null = Math.abs(gapTo - gapFrom) > 5 ? [lx - 0.5, Math.min(gapFrom, gapTo), lx + 0.5, Math.max(gapFrom, gapTo)] : null;
      const clash = placed.some((p) => hit(p, box) || (leader !== null && hit(p, leader))) || barBoxes.some((bb) => hit(bb, box));
      if (!clash) {
        placed.push(box);
        if (leader) placed.push(leader);
        kept.push({ ...l, y, leader });
        break;
      }
      y += l.below ? ROW : -ROW;
    }
  }
  return kept;
}

/** Quarterly growth bars as an SVG string. Draws every point given, oldest first. */
export function barChart({ points, domain, title, size = PHONE }: { points: BarPoint[]; domain: Domain; title: string; size?: ChartSize }): string {
  const W = size.w;
  const PLOT_H = size.name === "phone" ? 130 : 300;
  const count = points.length;
  const plotW = W - LEFT - RIGHT;
  const slot = count ? plotW / count : plotW;
  const barW = Math.max(4, Math.min(slot * 0.62, 40));
  const y = linear(domain, [PLOT_H, 0]); // plot-relative: 0 is the top of the plot
  const zeroY = y(0);
  const cx = (i: number) => LEFT + (i + 0.5) * slot;
  const wide = slot >= 40; // few bars: room to label each; otherwise every fall and the latest

  const bars = points.map((p, i) => {
    const v = p.value;
    if (v === 0) return { top: zeroY, bottom: zeroY, rect: "" };
    let top = Math.max(0, Math.min(zeroY, y(v)));
    let bottom = Math.min(PLOT_H, Math.max(zeroY, y(v)));
    if (bottom - top < 2) {
      if (v > 0) top = bottom - 2;
      else bottom = top + 2;
    }
    const fill = v < 0 ? "var(--data)" : "var(--text-secondary)";
    const rect = `<rect class="${v < 0 ? "bar fall" : "bar rise"}" x="${n2(cx(i) - barW / 2)}" y="__DY__${n2(top)}" width="${n2(barW)}" height="${n2(bottom - top)}" rx="1" style="fill:${fill}"/>`;
    return { top, bottom, rect };
  });

  const wanted: Label[] = [];
  points.forEach((p, i) => {
    const latest = i === count - 1;
    if (!(p.value < 0 || latest || wide)) return;
    const text = formatLabel(p.value, latest);
    const lines = /^(down|up) less than/.test(text) ? [text.slice(0, text.indexOf(" than")), text.slice(text.indexOf("than"))] : [text];
    const w = Math.max(...lines.map((t) => t.length)) * FONT * (latest ? 0.66 : 0.64);
    const x = Math.min(Math.max(cx(i), 2 + w / 2), W - 2 - w / 2);
    wanted.push({ src: i, latest, below: p.value < 0, lines, w, x, y: 0, leader: null });
  });
  const labels = place(wanted, bars, cx, barW, PLOT_H);
  const reachUp = Math.max(0, ...labels.map((l) => -boxOf(l, l.y)[1])); // how far labels poke above the plot
  const reachDown = Math.max(0, ...labels.map((l) => boxOf(l, l.y)[3] - PLOT_H)); // and below it
  const top0 = Math.max(8, Math.ceil(reachUp) + 4); // plot top, in svg coordinates
  const plotBottom = top0 + PLOT_H;
  const axisY = plotBottom + Math.max(Math.ceil(reachDown), 0) + 4 + FONT + 4;
  const height = Math.ceil(axisY + 6);

  const out: string[] = [];
  out.push(...svgOpen(title, count ? `${describeLatest(points[count - 1]!)} Falls in ${points.filter((p) => p.value < 0).length} of the ${count} quarters shown.` : "No data.", height, size));

  // Gridlines and % labels, then the stronger zero line.
  for (const t of ticks(domain, 4)) {
    const ty = top0 + y(t);
    if (t !== 0) out.push(`<line class="grid" x1="${LEFT}" x2="${W - RIGHT}" y1="${n2(ty)}" y2="${n2(ty)}" style="stroke:var(--rule)" stroke-width="1"/>`);
    out.push(`<text class="tick" x="${LEFT - 6}" y="${n2(ty + FONT / 3)}" text-anchor="end" font-size="${FONT}" style="fill:var(--muted)">${formatTick(t)}</text>`);
  }
  out.push(`<line class="zero" x1="${LEFT}" x2="${W - RIGHT}" y1="${n2(top0 + zeroY)}" y2="${n2(top0 + zeroY)}" style="stroke:var(--ink)" stroke-width="1.5"/>`);

  // Bars, each in a group that a later task can attach a tooltip to.
  points.forEach((p, i) => {
    const rect = bars[i]!.rect.replace(/y="__DY__([0-9.\-]+)"/, (_m, v) => `y="${n2(top0 + Number(v))}"`);
    out.push(`<g class="bar-group" data-period="${esc(p.period)}" data-value="${esc(String(p.value))}">${rect}</g>`);
  });

  // Value labels, each with its leader line when it sits away from its bar.
  for (const l of labels) {
    if (l.leader) {
      const [x0, y0, , y1] = l.leader;
      out.push(`<line class="leader" x1="${n2(x0 + 0.5)}" x2="${n2(x0 + 0.5)}" y1="${n2(top0 + y0)}" y2="${n2(top0 + y1)}" style="stroke:var(--muted)" stroke-width="1"/>`);
    }
    const body = l.lines.length === 1 ? esc(l.lines[0]!) : l.lines.map((t, k) => `<tspan x="${n2(l.x)}" dy="${k === 0 ? 0 : LINE}">${esc(t)}</tspan>`).join("");
    out.push(`<text class="bar-label${l.latest ? " latest" : ""}" x="${n2(l.x)}" y="${n2(top0 + l.y)}" text-anchor="middle" font-size="${FONT}" style="fill:var(--ink)"${l.latest ? ' font-weight="600"' : ""}>${body}</text>`);
  }

  // Year labels under each year's first quarter shown; an earlier one that would collide is dropped.
  const years: { x: number; text: string }[] = [];
  points.forEach((p, i) => {
    const year = p.period.slice(0, 4);
    if (i === 0 || year !== points[i - 1]!.period.slice(0, 4)) {
      const w = year.length * FONT * 0.6;
      const prev = years[years.length - 1];
      if (prev && cx(i) - prev.x < w + 6) years.pop();
      years.push({ x: Math.min(cx(i), W - 2 - w / 2), text: year });
    }
  });
  for (const yr of years) {
    out.push(`<text class="year" x="${n2(yr.x)}" y="${n2(axisY)}" text-anchor="middle" font-size="${FONT}" style="fill:var(--muted)">${esc(yr.text)}</text>`);
  }

  out.push("</svg>");
  return out.join("");
}
