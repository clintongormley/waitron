import { page, userEvent } from "vitest/browser";
export async function excludeFish() {
  await page.getByRole("button", { name: "Allergies and diets", exact: true }).click();
  await page.getByRole("combobox", { name: "Exclude allergens" }).click();
  await page.getByRole("option", { name: "Fish", exact: true }).click();
  await userEvent.keyboard("{Escape}");
  await page.getByRole("button", { name: "Close", exact: true }).click();
}
