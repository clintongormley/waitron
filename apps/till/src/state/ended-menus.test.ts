import { describe, expect, it } from "vitest";
import { DEFAULT_HOME_ORDER, type LastOrdersState } from "@waitron/shared";
import type { TillProduct, TillZoneMenu } from "../api/menu-api.js";
import { beer, flan } from "../screens/till-table-order-screen.test-helpers.js";
import { EndedMenuOffers, endedChoice, menusOffered, type OfferedMenu } from "./ended-menus.js";
import { LastOrders } from "./last-orders.js";

const zoneMenu = (id: string, name: string, orderable: boolean): TillZoneMenu => ({
  id,
  name,
  isDefault: orderable,
  orderable,
  endedPeriodName: orderable ? null : "Lunch",
  audience: "customer",
  versionId: `${id}-v1`,
  structure: { members: [] },
  home: { shortcuts: [], order: DEFAULT_HOME_ORDER },
});

const menus = [zoneMenu("m-afternoon", "Afternoon", true), zoneMenu("m-lunch", "Lunch", false)];
const steak = { ...beer, id: "steak", menuItemId: "mi-steak", menuId: "m-lunch", name: "Steak" };
const dessert = { ...flan, menuItemId: "mi-flan", menuId: "m-lunch" };
const tea = { ...beer, id: "tea", menuItemId: "mi-tea", menuId: "m-afternoon", name: "Tea" };
const products = [steak, dessert, tea];

/** Read at `now`: Lunch ended at 15:00 and the table ordered during it; Kitchen stopped the steak
 * at 14:45 and Bar takes the flan until 16:00. */
function read(ended: LastOrdersState["menus"], now = "15:20"): LastOrders {
  const dish = (menuItemId: string, stopsAt: string, stationId: string) => ({
    menuId: "m-lunch",
    menuItemId,
    stopsAt: `2026-12-06T${stopsAt}:00.000Z`,
    stationId,
    ownStop: true,
    noPreparation: false,
  });
  return LastOrders.read({
    stations: [
      { id: "st-kitchen", name: "Kitchen" },
      { id: "st-bar", name: "Bar" },
    ],
    menus: ended,
    dishes: [dish("mi-steak", "14:45", "st-kitchen"), dish("mi-flan", "16:00", "st-bar")],
    now: `2026-12-06T${now}:00.000Z`,
    timeZone: "Europe/Madrid",
  });
}

const lunchEnded = [
  { menuId: "m-lunch", periodName: "Lunch", ended: true, until: "2026-12-06T16:00:00.000Z" },
];

/** The menus and grid shown for the loaded `menus` and `products` once `lastOrders` is followed. */
function shown(lastOrders: LastOrders | undefined) {
  const seen: { menus?: OfferedMenu[]; products?: TillProduct[] } = {};
  const offers = new EndedMenuOffers(
    (menus) => (seen.menus = menus),
    (shown) => (seen.products = shown),
  );
  offers.setMenus(menus);
  offers.setProducts(products);
  offers.follow(lastOrders);
  return { ...seen, offers };
}

describe("EndedMenuOffers", () => {
  it("offers an ended menu until its last dish stops, with only the dishes still on sale", () => {
    const { menus: offered, products: grid, offers } = shown(read(lunchEnded));
    expect(offered!.map(({ id, orderable, until }) => [id, orderable, until])).toEqual([
      ["m-afternoon", true, undefined],
      ["m-lunch", true, "2026-12-06T16:00:00.000Z"],
    ]);
    expect(grid!.map(({ name }) => name)).toEqual(["Flan", "Tea"]);
    expect([offers.offersEnded(dessert), offers.offersEnded(tea)]).toEqual([true, false]);
  });

  it("stops offering it once that moment passes, keeping its stopped dishes for search alone", () => {
    const { menus: offered, products: grid, offers } = shown(read(lunchEnded, "16:00"));
    expect(
      offered!.map(({ id, orderable, until, periodName, stopped }) => [
        id,
        orderable,
        until,
        periodName,
        stopped?.map(({ name }) => name),
      ]),
    ).toEqual([
      ["m-afternoon", true, undefined, undefined, undefined],
      ["m-lunch", false, undefined, "Lunch", ["Steak", "Flan"]],
    ]);
    expect(grid).toBe(products);
    expect([offers.offersEnded(steak), offers.offersEnded(tea)]).toEqual([true, false]);
  });

  it("offers nothing more to an order whose last orders name no ended menu", () => {
    expect(shown(read([])).menus).toBe(menus);
    expect(shown(undefined).menus).toBe(menus);
  });

  it("gives the ended menu its period's name and its stopped dishes, also when the grid loads last", () => {
    let latest: OfferedMenu[] = [];
    const offers = new EndedMenuOffers(
      (shown) => (latest = shown),
      () => {},
    );
    offers.setMenus(menus);
    offers.follow(read(lunchEnded));
    offers.setProducts(products);
    const lunch = latest.find(({ id }) => id === "m-lunch")!;
    expect([lunch.periodName, lunch.stopped!.map(({ name }) => name)]).toEqual([
      "Lunch",
      ["Steak"],
    ]);
  });

  it("keeps a held menu's period name once every dish of its period has stopped", () => {
    const lunchRunning = { ...zoneMenu("m-lunch", "Lunch dishes", true), endedPeriodName: null };
    const wineRunning = { ...lunchRunning, id: "m-wine", name: "Wine", isDefault: false };
    const rioja = { ...beer, id: "rioja", menuItemId: "mi-rioja", menuId: "m-wine", name: "Rioja" };
    const answer = (ended: boolean, now: string) =>
      LastOrders.read({
        stations: [{ id: "st-bar", name: "Bar" }],
        menus: ["m-lunch", "m-wine"].map((menuId) => ({
          menuId,
          periodName: "Lunch",
          ended,
          until: ended ? "2026-12-06T16:00:00.000Z" : null,
        })),
        dishes: [
          {
            menuId: "m-wine",
            menuItemId: "mi-rioja",
            stopsAt: "2026-12-06T16:00:00.000Z",
            stationId: "st-bar",
            ownStop: true,
            noPreparation: false,
          },
        ],
        now: `2026-12-06T${now}:00.000Z`,
        timeZone: "Europe/Madrid",
      });
    const service = {
      open: true,
      zoneOpen: true,
      periodName: "Lunch",
      periodOccurrenceKey: "lunch",
      keepOpen: null,
      closedZoneName: null,
    };
    let latest: OfferedMenu[] = [];
    const offers = new EndedMenuOffers(
      (shown) => (latest = shown),
      () => {},
    );
    offers.setMenus([lunchRunning, wineRunning]);
    offers.setProducts([steak, rioja]);
    const running = answer(false, "14:00");
    offers.follow(running);
    offers.holdAtEnd(
      service,
      { ...service, open: false, periodName: null, periodOccurrenceKey: null },
      "m-lunch",
      running,
    );
    expect(latest[0]!.periodName).toBe("Lunch");
    offers.setMenus([
      { ...lunchRunning, orderable: false, endedPeriodName: "Lunch" },
      { ...wineRunning, orderable: false, endedPeriodName: "Lunch" },
    ]);
    offers.follow(answer(true, "16:30"));

    expect(
      latest.map(({ id, orderable, periodName, held, stopped }) => [
        id,
        orderable,
        periodName,
        held,
        stopped?.map(({ name }) => name),
      ]),
    ).toEqual([
      ["m-lunch", true, "Lunch", "Lunch", undefined],
      ["m-wine", false, "Lunch", undefined, ["Rioja"]],
    ]);
  });
});

describe("endedChoice", () => {
  const breakfast = { ...zoneMenu("m-breakfast", "Breakfast", true), isDefault: false };
  const offeredBreakfast = { ...breakfast, until: "2026-12-06T12:30:00.000Z" };
  const lunch = zoneMenu("m-lunch", "Lunch", true);

  it("keeps a chosen menu still orderable", () => {
    expect(endedChoice("m-breakfast", [offeredBreakfast, lunch])).toBe("m-breakfast");
  });

  it("falls back to the running default once a chosen ended menu stops being offered", () => {
    const searched = { ...breakfast, orderable: false, periodName: "Breakfast" };
    expect(endedChoice("m-breakfast", [searched, lunch])).toBe("m-lunch");
    expect(endedChoice("m-breakfast", [searched, { ...lunch, isDefault: false }])).toBe("");
  });

  it("keeps a chosen menu whose period gave way, which its order keeps until it is empty", () => {
    expect(endedChoice("m-breakfast", [{ ...breakfast, orderable: false }, lunch])).toBe(
      "m-breakfast",
    );
  });

  it("takes the first ended menu offered when no running menu is orderable", () => {
    expect(endedChoice("m-lunch", [offeredBreakfast, { ...lunch, orderable: false }])).toBe(
      "m-breakfast",
    );
  });
});

it("offers the grid only for the closed service this order chose", () => {
  const menu = { ...menus[0]!, closedOrderKey: "today" };
  const service = {
    open: false,
    zoneOpen: true,
    periodName: null,
    periodOccurrenceKey: null,
    closedZoneName: null,
    keepOpen: null,
    closedOrder: { occurrenceKey: "today", mainMenuId: menu.id, menuIds: [menu.id] },
  };
  expect(menusOffered(service, menus)).toBe(false);
  expect(menusOffered(service, [menu])).toBe(true);
  expect(menusOffered(service, [{ ...menu, closedOrderKey: "yesterday" }])).toBe(false);
  expect(menusOffered({ ...service, zoneOpen: false }, [menu])).toBe(false);
  expect(
    menusOffered({ ...service, closedOrder: { ...service.closedOrder, menuIds: [] } }, [menu]),
  ).toBe(false);
});
