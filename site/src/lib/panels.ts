import type { Measure } from "./copy";
import type { Charts, SiteData, SahmVerdict } from "./data";

/** Wording for the measure panels. Pure: every number comes from the data passed in. */

const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const two = (n: number): string => n.toFixed(2);
const one = (n: number): string => n.toFixed(1);

const monthIndex = (period: string): number => Number(period.split("-")[1]) - 1;

/** "1991-06" -> "June quarter 1991". */
export function quarterName(period: string): string {
  return `${LONG[monthIndex(period)]} quarter ${period.split("-")[0]}`;
}

/** "2026-10" -> "October 2026". */
export function monthName(period: string): string {
  return `${LONG[monthIndex(period)]} ${period.split("-")[0]}`;
}

/** "2026-12-04" -> "4 December 2026". */
export function dayName(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${LONG[m! - 1]} ${y}`;
}

const quarterNumber = (period: string): number => {
  const [y, m] = period.split("-").map(Number);
  return y! * 4 + (m! - 1) / 3;
};

/** Quarters that confirmed a second fall, as "June quarter 1991", with runs of consecutive quarters joined by "to". */
export function fallRuns(periods: string[]): string[] {
  const runs: string[][] = [];
  for (const period of periods) {
    const last = runs[runs.length - 1];
    if (last && quarterNumber(period) - quarterNumber(last[last.length - 1]!) === 1) last.push(period);
    else runs.push([period]);
  }
  return runs.map((run) => (run.length === 1 ? quarterName(run[0]!) : `${quarterName(run[0]!)} to ${quarterName(run[run.length - 1]!)}`));
}

/** The state word in "how we got NO": the verdict, or Quiet/Warning for the early warning. */
export function stateWord(m: Measure): string {
  return m.id === "jobs-hiring" ? m.state : m.verdict;
}

export function ruleLine(m: Measure, _site?: SiteData): string {
  switch (m.id) {
    case "technical":
      return "YES when real GDP has fallen for two quarters in a row.";
    case "per-capita":
      return "YES when real GDP per person has fallen for two quarters in a row.";
    case "sahm":
      return `YES when the three-month average unemployment rate is at least ${two(m.threshold)} points above its lowest three-month average of the past 12 months.`;
    default:
      return `Warning when both readings reach ${two(m.threshold)} at once: unemployment up, and job ads down from their high of the past year.`;
  }
}

export function formula(m: Measure): string[] {
  switch (m.id) {
    case "technical":
      return ["Fall = this quarter's GDP < last quarter's GDP", "YES if this quarter and last quarter both fall"];
    case "per-capita":
      return ["Fall = this quarter's GDP per person < last quarter's GDP per person", "YES if this quarter and last quarter both fall"];
    case "sahm":
      return ["S = A(t) − min A(t−1 … t−12)", "A(t) = average of the last 3 months"];
    default:
      return ["combined = min(unemployment leg, job-ads leg)", `Warning if combined ≥ ${two(m.threshold)}`];
  }
}

/** The forecast sentence, or null when there is no forecast or its month has already been published. */
export function forecastLine(sahm: SahmVerdict, forecast: Charts["sahm"]["forecast"] | null | undefined): string | null {
  if (!forecast || forecast.month <= sahm.period) return null;
  const month = LONG[monthIndex(forecast.month)];
  return `${month} needs unemployment of ${one(sahm.rateNeeded)}% to reach ${two(sahm.threshold)}. Our forecast, locked before release: ${one(forecast.rate)}% (${one(forecast.rateLow)}–${one(forecast.rateHigh)}%).`;
}

export type Part = string | { text: string; href: string };
export interface Source {
  parts: Part[];
  text: string;
}

const ABS_ANA = "https://www.abs.gov.au/statistics/economy/national-accounts/australian-national-accounts-national-income-expenditure-and-product/latest-release";
const ABS_LF = "https://www.abs.gov.au/statistics/labour/employment-and-unemployment/labour-force-australia/latest-release";
const RBA = "https://www.rba.gov.au/statistics/tables/";
const INDEED = "https://github.com/hiring-lab/job_postings_tracker";
const CC = "https://creativecommons.org/licenses/by/4.0/";

const source = (...parts: Part[]): Source => ({ parts, text: parts.map((p) => (typeof p === "string" ? p : p.text)).join("") });

/** Name, link and latest period for each series a panel uses. Fallbacks are named, since the data does not record which provider was used. */
export function sourceList(m: Measure, site: SiteData): Source[] {
  const { gdp, labour, job_ads } = site.verdicts.sources;
  switch (m.id) {
    case "technical":
      return [
        source({ text: "ABS Australian National Accounts", href: ABS_ANA }, `, latest data ${quarterName(gdp.latest)}.`),
        source("If the ABS can't be reached we use the same series from the ", { text: "RBA statistical tables (H1)", href: RBA }, "."),
      ];
    case "per-capita":
      return [source({ text: "ABS Australian National Accounts", href: ABS_ANA }, `, latest data ${quarterName(gdp.latest)}.`)];
    case "sahm":
      return [
        source({ text: "ABS Labour Force", href: ABS_LF }, `, latest data ${monthName(labour.latest)}.`),
        source("If the ABS can't be reached we use the same series from the ", { text: "RBA statistical tables (H5)", href: RBA }, "."),
      ];
    default:
      return [
        source({ text: "Indeed Hiring Lab", href: INDEED }, ", ", { text: "CC BY 4.0", href: CC }, `, rescaled by us. Latest data ${dayName(job_ads.latest)}.`),
        source({ text: "ABS Labour Force", href: ABS_LF }, `, for unemployment, latest data ${monthName(labour.latest)}.`),
        source({ text: "RBA statistical tables (H5)", href: RBA }, ", for the vacancy rate used to rescale job ads."),
      ];
  }
}
