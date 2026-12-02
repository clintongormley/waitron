import type { ServedSetMenuCopy, ServedSetMenuOffer } from "@waitron/shared";
import { expect, it } from "vitest";
import { daily, splitSquid } from "../../test/set-menu-widgets.js";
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

function withOffer(
  copy: ServedSetMenuCopy,
  id: string,
  change: (offer: ServedSetMenuOffer) => ServedSetMenuOffer,
): ServedSetMenuCopy {
  return { ...copy, offers: copy.offers.map((offer) => (offer.id === id ? change(offer) : offer)) };
}

it("rules out a set menu when the only size left counting to a course is sold out", () => {
  const largeOnSale = withOffer(splitSquid({ small: {}, large: {} }), "sirloin", (sirloin) => ({
    ...sirloin,
    allergens: { milk: {} },
  }));
  const largeSoldOut = withOffer(largeOnSale, "squid", (squid) => ({
    ...squid,
    variants: squid.variants.map((size) =>
      size.id === "squid-large" ? { ...size, available: false } : size,
    ),
  }));
  expect(setMenuAllowed({ copy: largeSoldOut, versionId: "lunch" }, noMilk)).toBe(false);
  expect(setMenuAllowed({ copy: largeOnSale, versionId: "lunch" }, noMilk)).toBe(true);
});

it("ignores a split dish's own course when its sizes left count only to another course", () => {
  const squidCountsAsStarter = withOffer(
    splitSquid({ small: { milk: {} }, large: {} }),
    "squid",
    (squid) => ({ ...squid, countsAsCourseId: "starter" }),
  );
  expect(setMenuAllowed({ copy: squidCountsAsStarter, versionId: "lunch" }, noMilk)).toBe(false);
});

it("keeps a set menu when a dish left counts to any of a line's courses", () => {
  const sirloinHasMilk = withOffer(
    withOffer(daily, "soup", (soup) => ({ ...soup, allergens: {} })),
    "sirloin",
    (sirloin) => ({ ...sirloin, allergens: { milk: {} } }),
  );
  expect(daily.terms.lines.find(({ id }) => id === "mains")?.courseIds).toEqual([
    "main",
    "starter",
  ]);
  expect(setMenuAllowed({ copy: sirloinHasMilk, versionId: "lunch" }, noMilk)).toBe(true);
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
