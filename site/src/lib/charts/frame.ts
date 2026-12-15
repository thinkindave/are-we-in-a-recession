/** Pieces every chart shares: the viewBox width, font size, escaping, and the opening of the svg. */

export const W = 380; // viewBox width; fonts are 12.5 so they stay at least 11 px when drawn 340 px wide
export const FONT = 12.5;

export function esc(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export const n2 = (x: number) => String(Math.round(x * 100) / 100);

export function slug(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "chart";
}

/** The opening <svg>, <title> and <desc>. Ids come from the title, so give each chart its own. */
export function svgOpen(title: string, desc: string, height: number): string[] {
  const id = slug(title);
  const titleId = `${id}-title`;
  const descId = `${id}-desc`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${height}" width="100%" role="img" aria-labelledby="${titleId} ${descId}" style="display:block;overflow:visible;font-family:var(--font-body)">`,
    `<title id="${titleId}">${esc(title)}</title>`,
    `<desc id="${descId}">${esc(desc)}</desc>`,
  ];
}
