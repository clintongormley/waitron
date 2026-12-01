import { expect, it } from "vitest";
import { setMenuCopyOf, type ServedSetMenu } from "@waitron/shared";
import type { TillZoneMenu } from "../api/menu-api.js";
import { ZoneOfferIndex } from "./zone-offer-index.js";

function copy(menuId: string, versionIds: string[]): ServedSetMenu {
  return {
    key: `${menuId}-copy`,
    menuId,
    versionIds,
    orderable: true,
    newestOnSale: true,
    name: menuId,
    terms: {
      price: "14.00",
      names: {},
      lines: [{ id: "main-place", count: 1, courseIds: ["mains"] }],
    },
    structure: { members: [] },
    offers: [],
    changedAt: "2026-11-19T10:00:00Z",
  };
}

function load(index: ZoneOfferIndex, setMenus: ServedSetMenu[], versionId: string): void {
  const menu = { id: "menu", orderable: true, versionId, endedPeriodName: null } as TillZoneMenu;
  index.load({ offers: [], menus: [menu], setMenus });
}

const daily = copy("Daily", ["lunch", "dinner"]);
const recorded = copy("Evening", ["dinner"]);

function billFor(versionId: string) {
  return {
    setMenus: {
      recorded: { Evening: versionId },
      exact: true,
      copies: [setMenuCopyOf(recorded, versionId)],
      setMenus: [],
      dishes: [],
    },
    setMenuCopies: [recorded],
  };
}

it("answers the same set-menu list while the bill and the zone's set menus are unchanged", () => {
  const index = new ZoneOfferIndex();
  load(index, [daily], "lunch");
  const bill = billFor("dinner");
  const first = index.ordering(bill);
  expect(first).toEqual([
    { copy: recorded, versionId: "dinner" },
    { copy: daily, versionId: "lunch" },
  ]);
  expect(index.ordering(bill)).toBe(first);
  expect(index.ordering({ ...bill })).toBe(first);
  expect(index.ordering(undefined)).toBe(index.ordering(undefined));
});

it("answers a new list when the bill, its copies, the zone's set menus or the selling versions change", () => {
  const index = new ZoneOfferIndex();
  const setMenus = [daily];
  load(index, setMenus, "lunch");
  const bill = billFor("dinner");
  let last = index.ordering(bill);
  const changed = (next: readonly unknown[]) => {
    expect(next).not.toBe(last);
    last = next as typeof last;
  };

  changed(index.ordering({ ...bill, setMenus: { ...bill.setMenus, recorded: {} } }));
  expect(last).toEqual([{ copy: daily, versionId: "lunch" }]);

  changed(index.ordering({ ...bill, setMenuCopies: [] }));
  expect(last).toEqual([{ copy: daily, versionId: "lunch" }]);

  changed(index.ordering(bill));
  load(index, setMenus, "dinner");
  changed(index.ordering(bill));
  expect(last).toContainEqual({ copy: daily, versionId: "dinner" });

  index.setUnavailable({ products: ["sold-out"], optionLabels: [] });
  changed(index.ordering(bill));
  expect(last.at(-1)!.copy).not.toBe(daily);
});
