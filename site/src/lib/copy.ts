import type { GdpVerdict, JobsWarning, SahmVerdict, SiteData } from "./data";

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

export function updatedLine(site: SiteData): string {
  return `Updated ${day(site.verdicts.generatedAt, true)}`;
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
  if (m.id === "sahm") return m.verdict === "YES";
  if (m.id === "jobs-hiring") return m.state === "Warning";
  return m.verdict === "YES";
}

export function needLine(m: Measure): string {
  if (m.id === "jobs-hiring") {
    return pastTrigger(m) ? `${two(m.reading)}, past the ${two(m.threshold)} trigger` : `${two(m.reading)} of the ${two(m.threshold)} needed`;
  }
  if (m.id === "sahm") {
    return pastTrigger(m) ? `${two(m.reading)}, past the ${two(m.threshold)} trigger` : `${two(m.reading)} of the ${two(m.threshold)} needed`;
  }
  if (pastTrigger(m)) return cap(`${word(m.falls)} falling quarters in a row`);
  return `${m.falls} of the ${FALLS_NEEDED} falling quarters needed`;
}

/** Compact rows for phones. */
export function phoneLine(m: Measure): string {
  if (pastTrigger(m)) return needLine(m);
  if (m.id === "jobs-hiring") return `${two(m.reading)} of ${two(m.threshold)}`;
  if (m.id === "sahm") return needLine(m);
  return `${m.falls} of ${FALLS_NEEDED} falls needed`;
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
  const source = m.id === "sahm" ? site.verdicts.sources.labour : site.verdicts.sources.gdp;
  const { y, m: mo } = month(m.period);
  const head = m.id === "sahm" ? `${LONG[mo - 1]} data` : `${SHORT[mo - 1]} quarter data`;
  if (!source.nextRelease) return head;
  return `${head} · next ${day(source.nextRelease, ymd(source.nextRelease).y !== y)}`;
}

// ---------- page meta ----------

export function metaTitle(site: SiteData): string {
  return `Is Australia in a recession? ${site.verdicts.totalCount} measures, updated ${day(site.verdicts.generatedAt, true)}`;
}

function readingPhrase(subject: string, m: GdpVerdict): string {
  const s = size(m.reading);
  if (s.kind === "flat") return `${subject} flat`;
  return `${subject} ${m.reading > 0 ? "up" : "down"} ${s.text}`;
}

export function metaDescription(site: SiteData): string {
  const { yesCount, totalCount, generatedAt, verdicts } = site.verdicts;
  const [tech, perCap, sahm] = verdicts;
  const date = day(generatedAt, true);
  let lead: string;
  if (yesCount === 0) lead = `No on all ${word(totalCount)} measures as of ${date}`;
  else if (yesCount === totalCount) lead = `Yes on all ${word(totalCount)} measures as of ${date}`;
  else lead = `Yes on ${yesCount} of ${totalCount} measures as of ${date}`;
  const list = [readingPhrase("GDP", tech), readingPhrase("GDP per person", perCap), `Sahm indicator ${two(sahm.reading)} (trigger ${two(sahm.threshold)})`];
  return `${lead}: ${list.join(", ")}.`;
}

// ---------- explainers ----------

export function yesExplainer(m: Measure): string {
  switch (m.id) {
    case "technical":
      return "This is the textbook definition of a recession. It last happened in the March and June quarters of 2020. It looks backwards: the quarters it describes are already over.";
    case "per-capita":
      return "Output per person is shrinking even if the whole economy isn't. This last happened in 2023 and 2024, when population growth kept total GDP rising.";
    case "sahm":
      return "Since 1978 this has fired in the 1982, 1990 and 2020 recessions and the 2009 slowdown, and once with no downturn, in 2001.";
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

/** "Last updated 15 Dec 2026, 11:21pm AEDT", in Canberra time. */
export function lastUpdatedLine(site: SiteData): string {
  const at = site.verdicts.generatedAt;
  const parts = new Intl.DateTimeFormat("en-AU", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true, timeZoneName: "short" }).formatToParts(new Date(at));
  const pick = (type: string) => parts.find((p) => p.type === type)!.value;
  return `Last updated ${day(at, true)}, ${pick("hour")}:${pick("minute")}${pick("dayPeriod").toLowerCase().replace(/\./g, "")} ${pick("timeZoneName")}`;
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
