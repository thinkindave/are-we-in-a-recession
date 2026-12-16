import type { Measure } from "./copy";
import type { GdpVerdict, SiteData, SahmVerdict } from "./data";

/** Wording for the measure panels. Pure: every number comes from the data passed in. */

const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const two = (n: number): string => n.toFixed(2);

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

/** Whole quarters since year 0: March is 0, June 1, September 2, December 3. */
const quarterNumber = (period: string): number => {
  const [y, m] = period.split("-").map(Number);
  return y! * 4 + Math.floor((m! - 1) / 3);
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

/** "Last time: March and June quarters 2020." from the last confirming quarter; null while the verdict is YES or there is no history. */
export function lastTimeLine(m: GdpVerdict, periods: string[]): string | null {
  const last = periods[periods.length - 1];
  if (m.verdict === "YES" || !last) return null;
  const [y, mo] = last.split("-").map(Number);
  const prevYear = mo! <= 3 ? y! - 1 : y!;
  const prevMonth = mo! <= 3 ? mo! + 9 : mo! - 3;
  const first = LONG[prevMonth - 1]!;
  if (prevYear === y) return `Last time: ${first} and ${LONG[mo! - 1]} quarters ${y}.`;
  return `Last time: ${quarterName(`${prevYear}-${String(prevMonth).padStart(2, "0")}`)} and ${quarterName(last)}.`;
}

/** The state word in "how we got NO": the verdict, or Quiet/Warning for the early warning. */
export function stateWord(m: Measure): string {
  return m.id === "jobs-hiring" ? m.state : m.verdict;
}

export function ruleLine(m: Measure): string {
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

/** Under the unemployment chart: the latest reading worked through. */
export function nowLine(m: SahmVerdict): string {
  const [now, low, gap] = [two(m.average), two(m.lowAverage), two(Math.abs(m.reading))];
  const level = gap === "0.00";
  const LOW = `its low of the 12 months before (${low}%)`;
  const compare = level ? `level with ${LOW}` : `${gap} points ${m.reading > 0 ? "above" : "below"} ${LOW}`;
  const adds = Math.round(Math.abs(Number(now) - Number(low)) * 100) === Math.round(Number(gap) * 100);
  return (
    `Over the three months to ${monthName(m.period)}, unemployment averaged ${now}%. That's ${compare}. ` +
    `The rule says yes at ${two(m.threshold)} points above, which is ${two(m.lowAverage + m.threshold)}%${m.verdict === "YES" ? ", so this is a yes" : ""}.${adds ? "" : " Figures are rounded."}`
  );
}

/** Under the Sahm history: why its past points don't line up with today's low. */
export const HISTORY_LINE =
  "Each month is measured against the low at that time, not today's. Zero means unemployment was level with its low of the 12 months before.";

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

export type Part = string | { text: string; href: string };
export interface Source {
  parts: Part[];
  text: string;
}

/** The RBA staff note on the Sahm rule for Australia (FOI release). Its Graph 3 shows the US 0.50 threshold giving false positives in Australia. */
export const RBA_STAFF_NOTE = "https://www.rba.gov.au/information/foi/disclosure-log/pdf/rba-ar-262742.pdf";
export const ABS_ANA = "https://www.abs.gov.au/statistics/economy/national-accounts/australian-national-accounts-national-income-expenditure-and-product/latest-release";
export const ABS_LF = "https://www.abs.gov.au/statistics/labour/employment-and-unemployment/labour-force-australia/latest-release";
export const RBA = "https://www.rba.gov.au/statistics/tables/";
export const INDEED = "https://github.com/hiring-lab/job_postings_tracker";
const CC = "https://creativecommons.org/licenses/by/4.0/";

const source = (...parts: Part[]): Source => ({ parts, text: parts.map((p) => (typeof p === "string" ? p : p.text)).join("") });

/** Name, link and latest period for each series a panel uses. Fallbacks are named, since the data does not record which provider was used. */
export function sourceList(m: Measure, site: SiteData): Source[] {
  const { gdp, gdp_per_person, labour, job_ads } = site.verdicts.sources;
  switch (m.id) {
    case "technical":
      return [
        source({ text: "ABS Australian National Accounts", href: ABS_ANA }, `, latest data ${quarterName(gdp.latest)}.`),
        source("If the ABS can't be reached we use the same series from the ", { text: "RBA statistical tables (H1)", href: RBA }, "."),
      ];
    case "per-capita":
      return [source({ text: "ABS Australian National Accounts", href: ABS_ANA }, `, latest data ${quarterName(gdp_per_person.latest)}.`)];
    case "sahm":
      return [
        source({ text: "ABS Labour Force", href: ABS_LF }, `, latest data ${monthName(labour.latest)}.`),
        source("If the ABS can't be reached we use the same series from the ", { text: "RBA statistical tables (H5)", href: RBA }, "."),
      ];
    default:
      return [
        source({ text: "Indeed Hiring Lab", href: INDEED }, ", ", { text: "CC BY 4.0", href: CC }, `, rescaled by us. Latest data ${dayName(job_ads.latest)}.`),
        source(
          { text: "ABS Labour Force", href: ABS_LF },
          `, for unemployment, latest data ${monthName(labour.latest)}. If the ABS can't be reached we use the same series from the `,
          { text: "RBA statistical tables (H5)", href: RBA },
          ".",
        ),
        source({ text: "RBA statistical tables (H5)", href: RBA }, ", for the vacancy rate used to rescale job ads."),
      ];
  }
}

/** "Why <threshold> and not the US <reference>: ..." with the staff note linked. */
export function whyParts(threshold: number, usReference: number): Part[] {
  return [`Why ${two(threshold)} and not the US ${two(usReference)}: `, { text: "RBA staff analysis", href: RBA_STAFF_NOTE }, ` found ${two(usReference)} gives too many false alarms in Australia. Both lines are shown.`];
}

/** The published, open-access paper that sets out the Michez rule. */
export const MICHEZ_PAPER = "https://doi.org/10.1111/obes.12685";

/** Where the jobs and hiring warning comes from, and which parts of it are ours. */
export function basisParts(threshold: number, usReference: number): Part[] {
  return [
    "This is our Australian version of the ",
    { text: "Michez rule", href: MICHEZ_PAPER },
    `, created by economists Pascal Michaillat and Emmanuel Saez to detect US recessions. Theirs uses job vacancies and a line of ${two(usReference)}. Ours uses job ads, which are more up to date, and a line of ${two(threshold)}. That line is our best guess for Australia, not an established rule.`,
  ];
}
