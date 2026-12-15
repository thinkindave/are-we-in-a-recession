/** Pure scale helpers for charts: no DOM, clock or file access. */

export type Domain = [number, number];

/** Maps a value in `domain` to a position in `range` (the range may run backwards). */
export function linear(domain: Domain, range: [number, number]): (value: number) => number {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const span = d1 - d0;
  return (value: number) => (span === 0 ? r0 : r0 + ((value - d0) / span) * (r1 - r0));
}

/** A 1, 2 or 5 times a power of ten that fits `span` into about `n` steps. */
export function niceStep(span: number, n: number): number {
  if (!(span > 0) || n < 1) return 1;
  const raw = span / n;
  const power = Math.pow(10, Math.floor(Math.log10(raw)));
  const unit = raw / power;
  const mult = unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10;
  return mult * power;
}

function clean(value: number, step: number): number {
  const places = Math.max(0, Math.ceil(-Math.log10(step)) + 1);
  const rounded = Number(value.toFixed(places));
  return rounded === 0 ? 0 : rounded;
}

/** Round tick values inside `domain`, about `n` of them, always including 0 when the domain spans it. */
export function ticks(domain: Domain, n: number): number[] {
  const [lo, hi] = domain;
  if (!(hi > lo)) return [lo];
  const step = niceStep(hi - lo, n);
  const first = Math.ceil(lo / step - 1e-9);
  const last = Math.floor(hi / step + 1e-9);
  const out: number[] = [];
  for (let i = first; i <= last; i++) out.push(clean(i * step, step));
  return out;
}

/**
 * One value domain for two point lists, so two charts share a scale.
 * Always includes 0, leaves about a tenth of the range spare at each end for labels,
 * and ends on tick values so the outer gridlines sit at the edges.
 */
export function sharedDomain(a: { value: number }[], b: { value: number }[]): Domain {
  const values = [...a, ...b].map((p) => p.value).filter((v) => Number.isFinite(v));
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  if (hi === lo) return [-1, 1];
  const pad = (hi - lo) * 0.1;
  const step = niceStep(hi - lo + 2 * pad, 4);
  const low = lo < 0 ? Math.floor((lo - pad) / step) * step : 0;
  const high = hi > 0 ? Math.ceil((hi + pad) / step) * step : 0;
  return [clean(low, step), clean(high, step)];
}
