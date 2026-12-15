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

function updateStale(now: Date): void {
  document.querySelectorAll<HTMLElement>("[data-stale-after]").forEach((el) => {
    const source = { staleAfter: el.dataset.staleAfter! };
    const stale = isStale(now, source);
    const days = daysLate(now, source);
    if (stale) {
      if (el.dataset.stale === undefined) el.dataset.stale = "";
      setText(el.querySelector("[data-stale-line]"), staleLine(el.dataset.source as SourceKind, el.dataset.latest!, days));
      setText(el.querySelector("[data-stale-short]"), staleShort(days));
    } else {
      if (el.dataset.stale !== undefined) delete el.dataset.stale;
      setText(el.querySelector("[data-stale-line]"), "");
      setText(el.querySelector("[data-stale-short]"), "");
    }
  });
}

function tick(): void {
  const now = new Date();
  updateBanner(now);
  updateStale(now);
}

tick();
setInterval(tick, 60_000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") tick();
});
