import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";

// WCAG 2.1 A and AA rules, zero violations, on the live, yes and warning builds,
// at phone and desktop width, with every panel closed and then every panel open.
const RULES = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const SIZES = [{ name: "390", width: 390, height: 844 }, { name: "1440", width: 1440, height: 900 }];

for (const size of SIZES) {
  for (const panels of ["closed", "open"] as const) {
    test(`no accessibility violations at ${size.name} with panels ${panels}`, async ({ page }, info) => {
      test.skip(!["live", "yes", "warning"].includes(info.project.name), "checked on live, yes and warning only");
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto("/");
      if (panels === "open") {
        await page.evaluate(() => document.querySelectorAll("details.panel").forEach((d) => ((d as HTMLDetailsElement).open = true)));
      }
      const results = await new AxeBuilder({ page }).withTags(RULES).analyze();
      const summary = results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(" | ")})`);
      expect(summary).toEqual([]);
    });
  }
}
