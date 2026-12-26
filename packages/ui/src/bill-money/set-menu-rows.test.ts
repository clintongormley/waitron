import { expect, it } from "vitest";
import { supplementAmount, underSetMenus } from "./set-menu-rows.js";

it("gathers each set menu's dishes where its first dish is, leaving other dishes in place", () => {
  const rows = ["soup:a", "water", "fish:b", "steak:a", "tea", "cake:b"];
  const menuOf = (row: string) => (row.includes(":") ? { key: row.split(":")[1]! } : undefined);
  expect(underSetMenus(rows, menuOf, (menu) => menu.key)).toEqual([
    { kind: "menu", menu: { key: "a" }, dishes: ["soup:a", "steak:a"] },
    { kind: "line", group: "water" },
    { kind: "menu", menu: { key: "b" }, dishes: ["fish:b", "cake:b"] },
    { kind: "line", group: "tea" },
  ]);
});

it("shows a supplement only when the dish costs extra", () => {
  expect(supplementAmount("0.00", "en")).toBe("");
  expect(supplementAmount("3.00", "en")).toBe("+€3.00");
});
