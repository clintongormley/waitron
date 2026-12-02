import { expect, it } from "vitest";
import { splitSquid } from "../../test/set-menu-widgets.js";
import type { MenuFilters } from "../menu-filter.js";
import { memoAllowedSetMenus, setMenuAllowed } from "./set-menu-filter.js";

const noMilk: MenuFilters = { diets: [], exclude: { milk: "all" } };
const noCelery: MenuFilters = { diets: [], exclude: { celery: "all" } };

it("rules out a set menu when the filter leaves a split dish's sizes counting only to another course", () => {
  const starterHasMilk = splitSquid({ small: { milk: {} }, large: {} });
  expect(setMenuAllowed({ copy: starterHasMilk, versionId: "lunch" }, noMilk)).toBe(false);
  expect(setMenuAllowed({ copy: starterHasMilk, versionId: "lunch" }, noCelery)).toBe(true);
});

it("keeps a set menu when the filter leaves a size counting to every course", () => {
  const mainHasMilk = splitSquid({ small: {}, large: { milk: {} } });
  expect(setMenuAllowed({ copy: mainHasMilk, versionId: "lunch" }, noMilk)).toBe(true);
});

const copies = [
  { copy: splitSquid({ small: {}, large: {} }), versionId: "lunch" },
  { copy: splitSquid({ small: { milk: {} }, large: { milk: {} } }), versionId: "lunch" },
];

it("answers the same array while asked with the same copies and filters", () => {
  const allowed = memoAllowedSetMenus();
  const first = allowed(copies, noMilk);
  expect(first).toEqual([copies[0]]);
  expect(allowed(copies, noMilk)).toBe(first);
});

it("answers the copies themselves when the filter rules none out", () => {
  const allowed = memoAllowedSetMenus();
  expect(allowed(copies, noCelery)).toBe(copies);
});

it("answers a new array when the filters or the copies change", () => {
  const allowed = memoAllowedSetMenus();
  const first = allowed(copies, noCelery);
  const refiltered = allowed(copies, noMilk);
  expect(refiltered).not.toBe(first);
  expect(refiltered).toEqual([copies[0]]);
  const recopied = [...copies];
  const again = allowed(recopied, noMilk);
  expect(again).not.toBe(refiltered);
  expect(again).toEqual([copies[0]]);
});
