import type { Charts } from "../data";

/** Phones have room for the recent part of each series; desktops draw everything published. */
const QUARTERS = 16;
const TABLET_QUARTERS = 24;
const SAHM_YEARS = 4;
const JOBS_YEARS = 2;

/** "2026-12-04" or "2026-12" moved back so that `years` whole calendar years end in its month: "2025-01". */
function opening(last: string, years: number): string {
  const [y, m] = last.split("-").map(Number);
  const index = y! * 12 + m! - years * 12; // the month after the same month `years` earlier
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

export function recent(charts: Charts): Charts {
  const { technical, perCapita, sahm, jobs } = charts;
  const sahmLast = sahm.points.at(-1)?.period;
  const sahmFrom = sahmLast ? `${Number(sahmLast.slice(0, 4)) - SAHM_YEARS + 1}-01` : "";
  const jobsLast = jobs.points.at(-1)?.date;
  const jobsFrom = jobsLast ? opening(jobsLast, JOBS_YEARS) : "";
  return {
    technical: { points: technical.points.slice(-QUARTERS) },
    perCapita: { points: perCapita.points.slice(-QUARTERS) },
    sahm: { ...sahm, points: sahm.points.filter((p) => p.period >= sahmFrom) },
    jobs: { ...jobs, points: jobs.points.filter((p) => p.date >= jobsFrom) },
  };
}

/** Tablets have room for everything but ten years of quarterly bars. */
export function tablet(charts: Charts): Charts {
  return {
    ...charts,
    technical: { points: charts.technical.points.slice(-TABLET_QUARTERS) },
    perCapita: { points: charts.perCapita.points.slice(-TABLET_QUARTERS) },
  };
}
