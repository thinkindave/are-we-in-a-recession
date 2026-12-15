import { expect, test } from "@playwright/test";

test("placeholder page loads", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Is Australia in a recession?");
});
