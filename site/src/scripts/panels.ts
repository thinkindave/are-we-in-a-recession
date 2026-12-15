/** Opens the panel a link or the address points at, and moves focus to its summary. The page works without it. */

function show(hash: string): void {
  const id = decodeURIComponent(hash.replace(/^#/, ""));
  if (!id) return;
  const target = document.getElementById(id);
  if (!(target instanceof HTMLDetailsElement)) return;
  target.open = true;
  target.querySelector("summary")?.focus({ preventScroll: true });
}

document.addEventListener("click", (event) => {
  const link = (event.target as Element | null)?.closest?.("a[href^='#']");
  if (link) show(link.getAttribute("href") ?? "");
});
window.addEventListener("hashchange", () => show(location.hash));
show(location.hash);
