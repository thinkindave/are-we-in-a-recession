import type { GdpVerdict, JobsWarning, SahmVerdict, SiteData, TrackRecord } from "./data";

/** Every sentence the page says about a verdict. Pure: no clock, no I/O. */

export type Measure = GdpVerdict | SahmVerdict | JobsWarning;

const TZ = "Australia/Sydney";
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/** Two falling quarters in a row is the definition of a recession, not a tunable threshold. */
const FALLS_NEEDED = 2;

// ---------- dates ----------

interface Ymd {
  y: number;
  m: number; // 1-12
  d: number;
}

/** "2026-12-04" is read as written; a full timestamp is read as a Sydney calendar date. */
function ymd(iso: string): Ymd {
  const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (plain) return { y: Number(plain[1]), m: Number(plain[2]), d: Number(plain[3]) };
  const parts = new Intl.DateTimeFormat("en-AU", { timeZone: TZ, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(new Date(iso));
  const pick = (type: string) => +parts.find((p) => p.type === type)!.value;
  return { y: pick("year"), m: pick("month"), d: pick("day") };
}

function day(iso: string, withYear: boolean): string {
  const { y, m, d } = ymd(iso);
  return `${d} ${SHORT[m - 1]}${withYear ? ` ${y}` : ""}`;
}

/** "2026-10" -> year and month. */
function month(key: string): { y: number; m: number } {
  const [y, m] = key.split("-");
  return { y: Number(y), m: Number(m) };
}

// ---------- numbers ----------

const word = (n: number): string => WORDS[n] ?? String(n);
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const two = (n: number): string => n.toFixed(2);
const one = (n: number): string => n.toFixed(1);

/** The size of a percentage change, judged to one decimal. */
function size(change: number): { kind: "flat" | "tiny" | "full"; text: string } {
  if (change === 0) return { kind: "flat", text: "" };
  const text = one(Math.abs(change));
  if (Number(text) === 0) return { kind: "tiny", text: "less than 0.1%" };
  return { kind: "full", text: `${text}%` };
}

function gdpSubject(m: GdpVerdict): string {
  return m.id === "technical" ? "GDP" : "Output per person";
}

function gdpSentence(m: GdpVerdict): string {
  const s = size(m.reading);
  const subject = gdpSubject(m);
  if (s.kind === "flat") return `${subject} was flat`;
  if (m.reading > 0) return s.kind === "tiny" ? `${subject} grew by ${s.text}` : `${subject} grew ${s.text}`;
  return s.kind === "tiny" ? `${subject} slipped by ${s.text}` : `${subject} fell ${s.text}`;
}

// ---------- lines ----------

export function countLine(site: SiteData): string {
  const { yesCount, totalCount } = site.verdicts;
  return `${yesCount} of ${totalCount} measures ${yesCount === 1 ? "says" : "say"} yes.`;
}

/** The date the verdicts' data last changed. This is what "updated" means everywhere the page describes the verdicts. */
export function updatedDate(site: SiteData): string {
  return day(site.verdicts.dataUpdatedAt, true);
}

/** "Updated 15 Dec 2026", plus " · Checked 23 Dec 2026" when the last check fell on a later Canberra day. */
export function updatedLine(site: SiteData, withChecked = true): string {
  const { dataUpdatedAt, generatedAt } = site.verdicts;
  const a = ymd(dataUpdatedAt);
  const b = ymd(generatedAt);
  const later = b.y * 10000 + b.m * 100 + b.d > a.y * 10000 + a.m * 100 + a.d;
  return `Updated ${day(dataUpdatedAt, true)}${withChecked && later ? ` · Checked ${day(generatedAt, true)}` : ""}`;
}

export function closestLine(site: SiteData): string {
  let best: GdpVerdict | SahmVerdict | null = null;
  for (const v of site.verdicts.verdicts) {
    if (v.verdict === "NO" && v.progress > 0 && (best === null || v.progress > best.progress)) best = v;
  }
  if (!best) return "";
  if (best.id === "sahm") {
    return `The closest to tipping is the Sahm indicator: ${two(best.reading)} of the ${two(best.threshold)} that signals a recession.`;
  }
  return `The closest to tipping is the ${best.id} measure: ${best.falls} of the ${FALLS_NEEDED} falling quarters needed.`;
}

export function disagreeLine(site: SiteData): string | null {
  const { yesCount, totalCount } = site.verdicts;
  return yesCount > 0 && yesCount < totalCount ? "The measures disagree, and this page doesn't pick between them." : null;
}

function pastTrigger(m: Measure): boolean {
  if (m.id === "jobs-hiring") return m.state === "Warning";
  return m.verdict === "YES";
}

/** A reading that rounds up to its trigger without reaching it shows three decimals (truncated), so it never reads as already there. */
function shown(reading: number, threshold: number): string {
  if (reading < threshold && two(reading) === two(threshold)) return (Math.floor(reading * 1000 + 1e-9) / 1000).toFixed(3);
  return two(reading);
}

function triggerLine(m: { reading: number; threshold: number }): string {
  return m.reading === m.threshold
    ? `${two(m.reading)}, at the ${two(m.threshold)} trigger`
    : `${two(m.reading)}, past the ${two(m.threshold)} trigger`;
}

export function needLine(m: Measure): string {
  if (m.id === "jobs-hiring" || m.id === "sahm") {
    return pastTrigger(m) ? triggerLine(m) : `${shown(m.reading, m.threshold)} of the ${two(m.threshold)} needed`;
  }
  if (pastTrigger(m)) return cap(`${word(m.falls)} falling quarters in a row`);
  return `${m.falls} of the ${FALLS_NEEDED} falling quarters needed`;
}

/** Compact rows for phones. */
export function phoneLine(m: Measure): string {
  if (pastTrigger(m)) return needLine(m);
  if (m.id === "jobs-hiring") return `${shown(m.reading, m.threshold)} of ${two(m.threshold)}`;
  if (m.id === "sahm") return needLine(m);
  return `${m.falls} of ${FALLS_NEEDED} falls needed`;
}

/** The period a phone row's figure covers: "Sep quarter", "Oct", "to 4 Dec". */
export function phonePeriod(m: Measure): string {
  if (m.id === "jobs-hiring") return `to ${day(m.asOf, false)}`;
  const { m: mo } = month(m.period);
  return m.id === "sahm" ? SHORT[mo - 1]! : `${SHORT[mo - 1]} quarter`;
}

export function meaningLine(m: Measure): string {
  if (m.id !== "sahm" && m.id !== "jobs-hiring") {
    const { m: mo } = month(m.period);
    return `${gdpSentence(m)} in the ${LONG[mo - 1]} quarter.`;
  }
  if (m.id === "sahm") {
    const rate = Number(one(m.rate));
    const low = Number(one(m.lowRate));
    if (rate < low) return `Unemployment is ${one(m.rate)}%, its lowest in a year.`;
    if (rate === low) return `Unemployment is ${one(m.rate)}%, level with its low of the past year.`;
    const now = month(m.period);
    const lowAt = month(m.lowMonth);
    const mistakable = lowAt.y !== now.y && lowAt.m <= now.m;
    return `Unemployment is ${one(m.rate)}%, up from ${one(m.lowRate)}% in ${LONG[lowAt.m - 1]}${mistakable ? ` ${lowAt.y}` : ""}.`;
  }
  const change = m.adsYearChange;
  if (change === null) return `Job ads data runs to ${day(m.asOf, false)}.`;
  const s = size(change);
  if (s.kind !== "full") return "Job ads are about level with a year ago.";
  if (change < 0) return `Job ads are down ${s.text} on a year ago.`;
  const quiet = m.state === "Quiet" ? ", so hiring isn't falling" : "";
  return `Job ads are up ${s.text} on a year ago${quiet}.`;
}

export function dataLine(m: Measure, site: SiteData): string {
  if (m.id === "jobs-hiring") return `Data to ${day(m.asOf, false)} · usually updated weekly`;
  const source = site.verdicts.sources[m.source];
  const { y, m: mo } = month(m.period);
  const head = m.id === "sahm" ? `${LONG[mo - 1]} data` : `${SHORT[mo - 1]} quarter data`;
  if (!source.nextRelease) return head;
  return `${head} · next ${day(source.nextRelease, ymd(source.nextRelease).y !== y)}`;
}

// ---------- page meta ----------

export function metaTitle(site: SiteData): string {
  return `Is Australia in a recession? ${site.verdicts.totalCount} measures, updated ${updatedDate(site)}`;
}

function readingPhrase(subject: string, m: GdpVerdict): string {
  const s = size(m.reading);
  if (s.kind === "flat") return `${subject} flat`;
  return `${subject} ${m.reading > 0 ? "up" : "down"} ${s.text}`;
}

export function metaDescription(site: SiteData): string {
  const { yesCount, totalCount, verdicts } = site.verdicts;
  const [tech, perCap, sahm] = verdicts;
  const date = updatedDate(site);
  let lead: string;
  if (yesCount === 0) lead = `No on all ${word(totalCount)} measures as of ${date}`;
  else if (yesCount === totalCount) lead = `Yes on all ${word(totalCount)} measures as of ${date}`;
  else lead = `Yes on ${yesCount} of ${totalCount} measures as of ${date}`;
  const list = [readingPhrase("GDP", tech), readingPhrase("GDP per person", perCap), `Sahm indicator ${two(sahm.reading)} (trigger ${two(sahm.threshold)})`];
  return `${lead}: ${list.join(", ")}.`;
}

// ---------- explainers ----------

const quarterNumber = (period: string): number => {
  const { y, m } = month(period);
  return y * 4 + Math.floor((m - 1) / 3);
};
const periodOf = (q: number): string => `${Math.floor(q / 4)}-${String((q % 4) * 3 + 3).padStart(2, "0")}`;
const lastWord = (n: number): string => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);

/** The confirming quarters of past runs: the current run of YES quarters is not history. The pipeline caps falls
 * at 2, so the start of the current run is found by walking back through consecutive confirming quarters. */
function pastQuarters(m: GdpVerdict, record: TrackRecord): string[] {
  const periods = m.id === "technical" ? record.technical.periods : record.perCapita.periods;
  if (m.verdict !== "YES") return periods;
  const have = new Set(periods.map(quarterNumber));
  let first = quarterNumber(m.period);
  while (have.has(first - 1)) first--;
  return periods.filter((p) => quarterNumber(p) < first);
}

/** True when a technical recession quarter (a confirming quarter or the fall before it) lies inside the per-capita run ending at `past`'s last quarter. */
function overlapsTechnical(past: string[], record: TrackRecord): boolean {
  if (!past.length) return false;
  let start = past.length - 1;
  while (start > 0 && quarterNumber(past[start]!) - quarterNumber(past[start - 1]!) === 1) start--;
  const from = quarterNumber(past[start]!) - 1;
  const to = quarterNumber(past[past.length - 1]!);
  return record.technical.periods.some((p) => {
    const q = quarterNumber(p);
    return q >= from && q - 1 <= to;
  });
}

/** "March and June quarters of 2020" or "the December quarter of 2019 and the March quarter of 2020" for the last run's two quarters. */
function lastRunQuarters(last: string): string {
  const q = quarterNumber(last);
  const before = month(periodOf(q - 1));
  const now = month(last);
  if (before.y === now.y) return `the ${LONG[before.m - 1]} and ${LONG[now.m - 1]} quarters of ${now.y}`;
  return `the ${LONG[before.m - 1]} quarter of ${before.y} and the ${LONG[now.m - 1]} quarter of ${now.y}`;
}

/** The years a run of falling quarters touched: "2020", "2023 and 2024", "2022 to 2025". */
function lastRunYears(past: string[]): string {
  let start = past.length - 1;
  while (start > 0 && quarterNumber(past[start]!) - quarterNumber(past[start - 1]!) === 1) start--;
  const from = month(periodOf(quarterNumber(past[start]!) - 1)).y;
  const to = month(past[past.length - 1]!).y;
  if (from === to) return String(to);
  return to - from === 1 ? `${from} and ${to}` : `${from} to ${to}`;
}

const sentenceList = (items: string[]): string => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** The Sahm series the page's data starts from (ABS unemployment from 1978); it is a coverage fact, not a past event. */
const SAHM_SINCE = 1978;

function sahmHistory(record: TrackRecord): string {
  const rows = record.sahm.rows.filter((r) => r.event !== "Now" && r.event !== "Not yet classified");
  const fired = rows.filter((r) => r.ours === "Fired");
  const recessions = fired.filter((r) => /^recession/i.test(r.event)).map((r) => r.years);
  const slowdowns = fired.filter((r) => !/^recession/i.test(r.event)).map((r) => r.years);
  const alarmRows = rows.filter((r) => r.ours.startsWith("False alarm"));
  const alarms = alarmRows.reduce((n, r) => n + Number(/×(\d+)/.exec(r.ours)?.[1] ?? 1), 0);
  const firedParts: string[] = [];
  if (recessions.length) firedParts.push(`the ${sentenceList(recessions)} ${recessions.length === 1 ? "recession" : "recessions"}`);
  if (slowdowns.length) firedParts.push(`the ${sentenceList(slowdowns)} ${slowdowns.length === 1 ? "slowdown" : "slowdowns"}`);
  const parts: string[] = [];
  if (firedParts.length) parts.push(`fired in ${firedParts.join(" and ")}`);
  if (alarms) parts.push(`${firedParts.length ? "" : "fired "}${lastWord(alarms)} with no downturn, in ${sentenceList(alarmRows.map((r) => r.years))}`);
  if (!parts.length) return `Since ${SAHM_SINCE} this has not fired before.`;
  return `Since ${SAHM_SINCE} this has ${parts.join(", and ")}.`;
}

export function yesExplainer(m: Measure, record: TrackRecord): string {
  switch (m.id) {
    case "technical": {
      const past = pastQuarters(m, record);
      const when = past.length ? `It last happened in ${lastRunQuarters(past[past.length - 1]!)}.` : `It has not happened since ${record.technical.since}, the start of our data.`;
      return `This is the textbook definition of a recession. ${when} It looks backwards: the quarters it describes are already over.`;
    }
    case "per-capita": {
      const past = pastQuarters(m, record);
      const why = overlapsTechnical(past, record) ? "" : ", when population growth kept total GDP rising";
      const when = past.length ? `This last happened in ${lastRunYears(past)}${why}.` : `This has not happened since ${record.perCapita.since}, the start of our data.`;
      return `Output per person is shrinking even if the whole economy isn't. ${when}`;
    }
    case "sahm":
      return sahmHistory(record);
    default:
      return "";
  }
}

// ---------- chart tooltips ----------

/** A GDP bar: "September quarter 2026: down less than 0.1%". */
export function barTip(period: string, value: number): string {
  const { y, m } = month(period);
  const when = `${LONG[m - 1]} quarter ${y}`;
  const s = size(value);
  if (s.kind === "flat") return `${when}: no change`;
  return `${when}: ${value < 0 ? "down" : "up"} ${s.text}`;
}

/** A point on the Sahm chart: "October 2026: 0.60". */
export function monthTip(period: string, value: number): string {
  const { y, m } = month(period);
  return `${LONG[m - 1]} ${y}: ${two(value)}`;
}

/** A point on the jobs chart: "4 Dec 2026: 0.01". */
export function dayTip(date: string, value: number): string {
  return `${day(date, true)}: ${two(value)}`;
}

// ---------- opening answer ----------

/** The one-sentence answer under the headline. Never "it depends": a split is reported as a split. */
export function answerLine(site: SiteData): string {
  const { yesCount, totalCount } = site.verdicts;
  if (yesCount === 0) return `No, not on any of the ${word(totalCount)} measures we track.`;
  if (yesCount === totalCount) return `Yes, on all ${word(totalCount)} measures we track.`;
  return `Yes on ${yesCount} of the ${totalCount} measures we track, no on the other ${totalCount - yesCount}.`;
}

// ---------- footer ----------

/** "Last checked 15 Dec 2026, 5:00pm AEDT", in Canberra time, from the last time the pipeline ran. */
export function lastCheckedLine(site: SiteData): string {
  const at = site.verdicts.generatedAt;
  const parts = new Intl.DateTimeFormat("en-AU", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true, timeZoneName: "short" }).formatToParts(new Date(at));
  const pick = (type: string) => parts.find((p) => p.type === type)!.value;
  return `Last checked ${day(at, true)}, ${pick("hour")}:${pick("minute")}${pick("dayPeriod").toLowerCase().replace(/\./g, "")} ${pick("timeZoneName")}`;
}

// ---------- changelog ----------

export interface ChangelogItem {
  /** The instant the entry last changed, for sorting and the <time> element. */
  at: string;
  date: string;
  text: string;
  status?: string;
}

const MEASURE_NAME: Record<string, string> = {
  technical: "technical recession",
  "per-capita": "per-capita recession",
  sahm: "Sahm indicator",
  "jobs-hiring": "jobs and hiring",
};
const label = (id: string): string => cap(MEASURE_NAME[id] ?? id);

/** "2026-06" -> "June quarter 2026" for GDP measures, "June 2026" for the Sahm indicator. */
function periodName(measure: string, period: string): string {
  const { y, m } = month(period);
  return measure === "technical" || measure === "per-capita" ? `${LONG[m - 1]} quarter ${y}` : `${LONG[m - 1]} ${y}`;
}

/** Newest first. A forecast and its result are one entry. */
export function changelogItems(site: SiteData): ChangelogItem[] {
  const results = new Map<string, Extract<SiteData["changelog"][number], { kind: "forecast-result" }>>();
  for (const e of site.changelog) if (e.kind === "forecast-result") results.set(e.month, e);
  const items: ChangelogItem[] = [];
  for (const e of site.changelog) {
    if (e.kind === "forecast") {
      const result = results.get(e.month);
      const { y, m } = month(e.month);
      const madeIn = ymd(e.at).y;
      const named = y !== madeIn ? `${LONG[m - 1]} ${y}` : LONG[m - 1];
      let status = "Waiting for the figures";
      if (result) {
        const when = day(result.at, ymd(result.at).y !== madeIn);
        status = `${result.hit ? "Right" : "Missed"} on ${when}: it came in at ${one(result.actual)}%.`;
      }
      // The entry keeps the date the forecast was made, so readers see it was locked in first.
      items.push({ at: e.at, date: day(e.at, true), text: `Forecast for ${named} unemployment: ${one(e.mean)}% (${one(e.low)}–${one(e.high)}%).`, status });
    } else if (e.kind === "verdict") {
      const when = e.measure === "sahm" ? `${LONG[month(e.period).m - 1]} data` : `${periodName(e.measure, e.period).replace(/ \d{4}$/, "")} data`;
      items.push({ at: e.at, date: day(e.at, true), text: `${label(e.measure)} changed from ${e.from} to ${e.to} on ${when}.` });
    } else if (e.kind === "revision") {
      items.push({
        at: e.at,
        date: day(e.at, true),
        text: `The ABS revised its figures, which changes the ${periodName(e.measure, e.period)} answer for ${MEASURE_NAME[e.measure] ?? e.measure} from ${e.from} to ${e.to}.`,
      });
    } else if (e.kind === "warning") {
      items.push({ at: e.at, date: day(e.at, true), text: `${label(e.measure)} changed from ${e.from} to ${e.to}.` });
    }
  }
  // Stable sort on a reversed copy: among equal instants, the later-written entry comes first.
  return items.reverse().sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
