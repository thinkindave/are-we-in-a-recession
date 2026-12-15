/** Keeps the banner and the stale marks honest after the page was built. The page works without it. */
import { bannerState, daysLate, isStale, staleLine, staleShort, type Releases, type SourceKind } from "../lib/timing";

function setText(el: Element | null, text: string): void {
  if (el && el.textContent !== text) el.textContent = text;
}

function updateBanner(now: Date): void {
  const banner = document.querySelector<HTMLElement>("[data-banner]");
  if (!banner?.dataset.releases) return;
  const state = bannerState(now, JSON.parse(banner.dataset.releases) as Releases);
  const bar = banner.querySelector<HTMLElement>(".bar");
  if (!state) {
    if (bar && !bar.hidden) bar.hidden = true;
    if (banner.dataset.kind) delete banner.dataset.kind;
    return;
  }
  setText(banner.querySelector("[data-banner-long]"), state.text);
  setText(banner.querySelector("[data-banner-short]"), state.short);
  if (banner.dataset.kind !== state.kind) banner.dataset.kind = state.kind;
  if (bar?.hidden) bar.hidden = false;
}

function staleText(el: HTMLElement, days: number | null): { line: string; short: string } {
  try {
    return { line: staleLine(el.dataset.source as SourceKind, el.dataset.latest ?? "", days), short: staleShort(days) };
  } catch {
    return { line: staleLine("labour", "", null), short: staleShort(null) };
  }
}

/** Every card is judged on its own: one that lost its attributes counts as stale, and one failing can't stop the rest. */
function updateStale(now: Date): void {
  document.querySelectorAll<HTMLElement>("[data-source]").forEach((el) => {
    try {
      const source = { staleAfter: el.dataset.staleAfter };
      if (isStale(now, source)) {
        if (el.dataset.stale === undefined) el.dataset.stale = "";
        const text = staleText(el, daysLate(now, source));
        setText(el.querySelector("[data-stale-line]"), text.line);
        setText(el.querySelector("[data-stale-short]"), text.short);
      } else {
        if (el.dataset.stale !== undefined) delete el.dataset.stale;
        setText(el.querySelector("[data-stale-line]"), "");
        setText(el.querySelector("[data-stale-short]"), "");
      }
    } catch {
      el.dataset.stale = "";
    }
  });
}

function tick(): void {
  const now = new Date();
  // The stale check comes first: it matters most. Each part is contained, and the banner keeps its built text if it fails.
  try {
    updateStale(now);
  } catch {}
  try {
    updateBanner(now);
  } catch {}
}

// Registered before the first tick, so nothing that goes wrong in it can stop the page from updating later.
setInterval(tick, 60_000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") tick();
});
tick();
