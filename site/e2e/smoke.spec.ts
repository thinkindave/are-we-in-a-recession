import { expect, test } from "./fixtures";

test("placeholder page loads", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Is Australia in a recession?");
});
