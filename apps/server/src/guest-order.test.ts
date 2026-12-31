import { eq } from "drizzle-orm";
import { expect, it, onTestFinished, vi } from "vitest";
import { quoteTableOrder } from "./guest-send.js";
import { openVisit, tableCodes } from "./guest-visit.js";
import { createTable } from "./testing/live-table.js";
import { floorZones, sectionMembers, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  addProductToMenu,
  createMenu,
  menuItems,
  requireMenuRoot,
  updateMenuDetails,
  updateProduct,
} from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  replaceMenuWeek,
  replaceZoneClosedWeek,
  resolveZoneContext,
  saveMenuPeriod,
  setRoutingCell,
} from "@waitron/venue-service";
import { createStation } from "./kitchen.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import { inTx } from "./testing/party-venue.js";
import {
  addSpecDishesToFullMenu,
  setupSetMenuSpecVenue,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { seedVariantOffer } from "./testing/working-order.test-support.js";
import { decimal } from "@waitron/shared";
import { VENUE_SERVICE } from "./modules.js";
import { routingOnce } from "./working-order-kitchen-fire.js";
import { guestBasket, quoteGuestBasket } from "./guest-order.js";

const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
let code: string;
let coffee: Awaited<ReturnType<typeof seedVariantOffer>>;
let otherItem: string;
let spec: SpecVenue;
let items: Awaited<ReturnType<typeof addSpecDishesToFullMenu>>;
const at = new Date("2026-11-19T13:00:00+01:00");
const database = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    const { venue, daily, special } = spec;
    await inTx(venue, async (tx) => {
      const zoneId = venue.tables.zoneId;
      await tx.update(floorZones).set({ tableOrdering: "on" }).where(eq(floorZones.id, zoneId));
      const table = await createTable(tx, { zoneId, label: "Garden" });
      code = (await tableCodes(tx, ring, false)).get(table.id)!;
      await updateProduct(tx, spec.productIds.Soup, { allergens: { milk: {}, eggs: {} } });
      await updateProduct(tx, spec.bread.picks[0]!.productId, { allergens: { sesame: {} } });
      coffee = await seedVariantOffer(tx, venue.tables.menuId);
      await updateProduct(tx, spec.productIds["Sea bass"], { ordering: "staff_only" });
      await tx
        .update(menuItems)
        .set({ grossPrice: 400 })
        .where(eq(menuItems.id, daily.items.Sirloin!));
      await updateMenuDetails(tx, special.menuId, { setPrice: "14.00" });
      await tx
        .update(menuItems)
        .set({ grossPrice: 150 })
        .where(eq(menuItems.id, special.items.Soup!));
      await tx
        .update(menuItems)
        .set({ grossPrice: 400 })
        .where(eq(menuItems.id, special.items.Sirloin!));
      const other = await createMenu(tx, { name: "Other menu" });
      otherItem = (
        await addProductToMenu(tx, {
          menuId: other.id,
          productId: spec.productIds.Soup,
          grossPrice: "1.00",
        })
      ).id;
      await publishWorkingMenu(tx, other.id);
      const { departmentId } = await resolveZoneContext(tx, venue.tables.zoneId);
      const station = await createStation(tx, { name: "Early close" });
      const target = { kind: "station" as const, stationId: station.id };
      await setRoutingCell(
        tx,
        { zoneId: venue.tables.zoneId, row: { kind: "product", productId: spec.productIds.Soup } },
        target,
        [],
      );
      const lunch = await saveMenuPeriod(tx, departmentId, {
        name: "Lunch",
        menuId: venue.tables.menuId,
        staffMenuIds: [other.id],
        lastOrders: [{ ...target, minutes: -15 }],
      });
      await replaceZoneClosedWeek(
        tx,
        venue.tables.zoneId,
        Array.from({ length: 7 }, (_, weekday) => ({
          weekday,
          ranges: [{ startsAt: "13:30", endsAt: "14:00" }],
        })),
        1,
        at,
      );
      await replaceMenuWeek(
        tx,
        departmentId,
        Array.from({ length: 7 }, (_, weekday) => ({
          weekday,
          slots: [{ periodId: lunch.id, startsAt: "12:00", endsAt: "15:00" }],
        })),
        at,
        1,
      );
    });
    items = await addSpecDishesToFullMenu(spec);
  },
});
async function withoutSets(...sets: SpecVenue["daily"][]) {
  const { venue } = spec;
  const publish = async (tx: Parameters<typeof publishWorkingMenu>[0]) => {
    spec.daily.versionId = spec.special.versionId = await publishWorkingMenu(
      tx,
      venue.tables.menuId,
    );
  };
  const removed = await inTx(venue, async (tx) => {
    const rows = [];
    for (const set of sets) {
      const root = await requireMenuRoot(tx, set.menuId);
      rows.push(
        ...(await tx
          .delete(sectionMembers)
          .where(eq(sectionMembers.childSectionId, root))
          .returning()),
      );
    }
    await publish(tx);
    return rows;
  });
  onTestFinished(async () => {
    await inTx(venue, async (tx) => {
      await tx.insert(sectionMembers).values(removed);
      await publish(tx);
    });
  });
}
function pick(menuItemId: string) {
  return { menuItemId, variantId: null, options: [], extras: [] };
}
function dish() {
  return { key: "a", kind: "dish", quantity: 2, ...pick(items.Soup) };
}
function lunch(main: "Hake" | "Sirloin" = "Hake") {
  const { daily } = spec;
  return {
    key: "b",
    kind: "set_menu",
    setMenuId: daily.menuId,
    picks: [pick(daily.items.Soup!), pick(daily.items[main]!)],
  };
}
function check(
  dishes: unknown[],
  expectedTotal = "14.00",
  time = at,
  menuVersionId = spec.daily.versionId,
) {
  const { venue } = spec;
  const db = database.db;
  return db.withReadTransaction(async (tx) => {
    const visit = await openVisit(tx, ring, code, time.getTime());
    if ("error" in visit) throw new Error(visit.error);
    const table = { bill: { newBill: { knownSeated: false, name: null } }, party: null };
    const result = await quoteTableOrder(
      tx,
      { db, cfg: venue.cfg, ring, now: () => time },
      visit.pass,
      { menuVersionId, dishes, expectedTotal, table },
      false,
    );
    return result.quote;
  });
}
it("prices a repeated check from the menu without taking the write lock or creating an order", async () => {
  const db = database.db;
  const write = vi.spyOn(db, "withWriteLock");
  try {
    const quote = {
      lines: [{ key: "a", price: "12.00" }],
      total: "12.00",
      differences: [{ key: null, what: "price", now: "12.00" }],
      warnings: [],
    };
    const repeat = () => check([dish()], "0.01");
    await expect(repeat()).resolves.toEqual(quote);
    expect(await db.select().from(workingOrders)).toEqual([]);
    await expect(repeat()).resolves.toEqual(quote);
    expect(await db.select().from(workingOrders)).toEqual([]);
    expect(write).not.toHaveBeenCalled();
  } finally {
    write.mockRestore();
  }
});
it("counts each set, supplement and extra once", async () => {
  const third = lunch("Sirloin");
  await expect(
    check(
      [
        lunch(),
        lunch("Sirloin"),
        {
          ...third,
          picks: [{ ...third.picks[0], extras: [spec.bread] }, third.picks[1]],
        },
      ].map((line, i) => ({ ...line, key: String(i) })),
      "51.50",
    ),
  ).resolves.toEqual({
    lines: [
      { key: "0", price: "14.00" },
      { key: "1", price: "18.00" },
      { key: "2", price: "19.50" },
    ],
    total: "51.50",
    differences: [],
    warnings: [],
  });
});
it("matches the phone for a set with two supplements", async () => {
  await withoutSets(spec.daily);
  const { special } = spec;
  const set = {
    ...lunch(),
    setMenuId: special.menuId,
    picks: [pick(special.items.Soup!), pick(special.items.Sirloin!)],
  };
  await expect(check([set], "19.50")).resolves.toMatchObject({ total: "19.50", differences: [] });
});
it("marks just the sold-out size and still prices the other size", async () => {
  const size = (variantId: string) => ({ ...dish(), menuItemId: coffee.offerId, variantId });
  await inTx(spec.venue, (tx) => updateProduct(tx, coffee.variantId, { available: false }));
  await expect(check([size(coffee.smallVariantId)], "4.40")).resolves.toMatchObject({
    total: "4.40",
    differences: [],
  });
  await expect(check([size(coffee.variantId)])).resolves.toMatchObject({
    lines: [],
    differences: [{ key: "a", what: "sold_out" }],
  });
});
it("checks live availability again after a lost reply", async () => {
  const { venue, productIds } = spec;
  const available = (available: boolean) =>
    inTx(venue, (tx) => updateProduct(tx, productIds.Soup, { available }));
  await check([lunch()]);
  try {
    await available(false);
    await expect(check([lunch()])).resolves.toMatchObject({
      lines: [],
      differences: [{ what: "sold_out", key: "b" }],
    });
    expect(await database.db.select().from(workingOrders)).toEqual([]);
  } finally {
    await available(true);
  }
});
it("refuses a zone closed during lunch even before last orders", async () => {
  await expect(
    check([dish()], "12.00", new Date("2026-11-19T13:40:00+01:00")),
  ).rejects.toMatchObject({
    reply: { status: 409, error: { code: "table.not_open", params: { state: "area_closed" } } },
  });
});
it("refuses a finished service and an open kitchen past last orders", async () => {
  await expect(
    check([dish()], "12.00", new Date("2026-11-19T16:00:00+01:00")),
  ).rejects.toMatchObject({
    reply: { status: 409, error: { code: "table.not_open", params: { state: "outside_hours" } } },
  });
  const time = new Date("2026-11-19T14:50:00+01:00");
  await expect(check([dish()], "12.00", time)).resolves.toMatchObject({
    differences: [{ what: "time_closed", key: "a" }],
  });
  const hake = { ...dish(), menuItemId: items.Hake, key: "c", quantity: 1 };
  await expect(check([dish(), lunch(), hake], "42.00", time)).resolves.toMatchObject({
    differences: [
      { what: "time_closed", key: "a" },
      { what: "time_closed", key: "b" },
    ],
  });
  await withoutSets(spec.daily, spec.special);
  await expect(check([hake], "16.00", time)).resolves.toMatchObject({ total: "16.00" });
});
it("rejects stale menus, staff dishes, stale picks and incomplete sets", async () => {
  await expect(check([dish()], "12.00", at, crypto.randomUUID())).resolves.toMatchObject({
    differences: [{ what: "not_on_menu" }],
  });
  for (const line of [
    { ...dish(), menuItemId: otherItem },
    { ...dish(), menuItemId: items["Sea bass"] },
    { ...dish(), menuItemId: spec.daily.items.Soup },
  ]) {
    await expect(check([line])).resolves.toMatchObject({
      lines: [],
      differences: [{ key: "a", what: "not_on_menu" }],
    });
  }
  for (const picks of [
    [lunch().picks[0]],
    [lunch().picks[0], pick(spec.special.items.Hake!)],
    [lunch().picks[0], lunch().picks[0]],
  ]) {
    await expect(check([{ ...lunch(), picks }])).resolves.toMatchObject({
      lines: [],
      differences: [{ key: "b", what: "choice" }],
    });
  }
});
it("reports an invalid choice when an extra names a product requiring a size", async () => {
  const extras = [
    { listId: spec.bread.listId, picks: [{ productId: coffee.productId, quantity: 1 }] },
  ];
  await expect(check([{ ...dish(), extras }])).resolves.toMatchObject({
    lines: [],
    differences: [{ what: "choice", key: "a" }],
  });
});
it("bounds lines, set picks and quantities and accepts only guest fields", async () => {
  for (const extra of [
    { price: "0.01" },
    { courseId: null },
    { note: "fast" },
    { makeAt: null },
    { quantity: 51 },
    { quantity: 0 },
    { quantity: 1.5 },
  ]) {
    await expect(check([{ ...dish(), ...extra }])).rejects.toMatchObject({
      code: "management.request_invalid",
    });
  }
  for (const lines of [
    [],
    Array.from({ length: 51 }, (_, i) => ({ ...dish(), key: String(i) })),
    [{ ...lunch(), picks: Array(201).fill(lunch().picks[0]) }],
    [{ ...lunch(), picks: Array(200).fill(lunch().picks[0]) }, dish()],
  ]) {
    await expect(check(lines)).rejects.toMatchObject({ code: "management.request_invalid" });
  }
});
it("marks only the line with a sold-out extra", async () => {
  const available = (available: boolean) =>
    inTx(spec.venue, (tx) => updateProduct(tx, spec.bread.picks[0]!.productId, { available }));
  try {
    await available(false);
    await expect(check([dish()], "12.00")).resolves.toMatchObject({
      total: "12.00",
      differences: [],
    });
    await expect(
      check([dish(), { ...dish(), key: "c", extras: [spec.bread] }]),
    ).resolves.toMatchObject({
      lines: [{ key: "a", price: "12.00" }],
      differences: [{ key: "c", what: "sold_out" }],
    });
  } finally {
    await available(true);
  }
});
it("keeps extras with both individual portions beside a supplemented set", async () => {
  await expect(
    check([lunch("Sirloin"), { ...dish(), extras: [spec.bread] }], "33.00"),
  ).resolves.toEqual({
    lines: [
      { key: "b", price: "18.00" },
      { key: "a", price: "15.00" },
    ],
    total: "33.00",
    differences: [],
    warnings: [],
  });
});

it("quotes a table's automatic set above the collection limit and warns only on matching dishes and extras", async () => {
  const { venue, daily, bread } = spec;
  const { zoneId, menuId } = venue.tables;
  const basket = guestBasket({
    menuVersionId: daily.versionId,
    expectedTotal: "15.50",
    dishes: [
      { ...dish(), quantity: 1, extras: [bread] },
      { ...dish(), key: "b", quantity: 1, menuItemId: items.Hake },
    ],
  });
  const { quote } = await database.db.withReadTransaction(async (tx) =>
    quoteGuestBasket(
      tx,
      { ...venue.cfg, simplifiedInvoiceLimit: decimal("10.00") },
      zoneId,
      basket,
      menuId,
      await VENUE_SERVICE.listZoneOffers(tx, zoneId, { at }),
      routingOnce(tx, at),
      { milk: {}, sesame: {}, celery: {} },
    ),
  );
  expect(quote).toMatchObject({
    total: "15.50",
    differences: [],
    warnings: [{ key: "a", allergens: ["milk", "sesame"] }],
  });
});

it("prices separate cuts in selling units and reports a changed price", async () => {
  const { venue, daily } = spec;
  const { zoneId, menuId } = venue.tables;
  await database.db.withReadTransaction(async (tx) => {
    const offers = await VENUE_SERVICE.listZoneOffers(tx, zoneId, { at });
    const offer = { ...offers.offers.find((o) => o.id === items.Hake)! };
    offer.unit = { ...offer.unit, hardwareUnit: "kg", precision: 3, measure: true };
    const quote = (...amounts: number[]) =>
      quoteGuestBasket(
        tx,
        venue.cfg,
        zoneId,
        guestBasket({
          menuVersionId: daily.versionId,
          expectedTotal: "36.00",
          dishes: amounts.map((quantity, i) => ({
            ...dish(),
            menuItemId: items.Hake,
            key: String(i),
            quantity,
          })),
        }),
        menuId,
        { ...offers, offers: [offer] },
        routingOnce(tx, at),
        {},
      );
    offer.unitPrice = decimal("90.00");
    await expect(quote(0.2, 0.2)).resolves.toMatchObject({
      requested: [{ quantity: "0.2" }, { quantity: "0.2" }],
      quote: {
        lines: [
          { key: "0", price: "18.00" },
          { key: "1", price: "18.00" },
        ],
        differences: [],
      },
    });
    offer.unitPrice = decimal("9.99");
    await expect(quote(0.5)).resolves.toMatchObject({
      quote: { total: "5.00", differences: [{ what: "price", now: "5.00" }] },
    });
    for (const amount of [5.001, 0.0001, 1e-7])
      await expect(quote(0.2, amount)).resolves.toMatchObject({
        quote: {
          lines: [{ key: "0", price: "2.00" }],
          differences: [{ key: "1", what: "choice" }],
        },
      });
    for (const [hardwareUnit, max] of [
      ["l", 5],
      ["ml", 5000],
      [null, 50],
    ] as const) {
      offer.unit = { ...offer.unit, hardwareUnit };
      await expect(quote(max + 1)).resolves.toMatchObject({
        quote: { differences: [{ key: "0", what: "choice" }] },
      });
    }
    offer.unit = { ...offer.unit, hardwareUnit: "g", precision: 0 };
    await expect(quote(200)).resolves.toMatchObject({ quote: { total: "1998.00" } });
  });
});

it.each([
  ["expectedTotal", { expectedTotal: "8" }],
  ["key", { dishes: [{ key: "" }] }],
  ["kind", { dishes: [{ key: "0", kind: "voucher" }] }],
])("names %s when a phone sends its order with it wrong", (field, change) => {
  const basket = { menuVersionId: crypto.randomUUID(), expectedTotal: "8.00", ...change };
  expect(() => guestBasket(basket)).toThrow(
    expect.objectContaining({ code: "management.request_invalid", params: { field } }),
  );
});
