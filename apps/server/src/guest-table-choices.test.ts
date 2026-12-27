import { attachedPrinter } from "./testing/working-order.test-support.js";
import { setStationPrinting } from "./testing/station-printing.js";
import { setStationsWaitForPass } from "./testing/pass-waiting.js";
import { printedLines } from "./testing/decode-ticket.js";
import { workingOrders, orderEvents, orderGroups, printJobs } from "@waitron/db";
import { fireHeldLine } from "./order-group-release.js";
import { currentRevision } from "./order-group-records.js";
import { parties } from "@waitron/db";
import { placeGuestGroups } from "./order-group-submission.js";
import { kitchenNotices } from "@waitron/venue-service";
import { randomUUID } from "node:crypto";
import { changeGuestDish } from "./guest-dish.js";
import { openVisit, tableCodes } from "./guest-visit.js";

import { kitchenScreenDevice } from "./testing/kitchen-screen-device.js";
import { seedDeviceProfiles, seedVenueSettings } from "@waitron/db/testing/seed.js";
import { VENUE_SERVICE } from "./modules.js";
import { optionLabels, updateProduct } from "@waitron/menu";
import { eq, sql } from "drizzle-orm";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { passScopeOf, readScopedPassBoard } from "./pass-board.js";
import { releasePassItems } from "./pass-release.js";
import { republishMenus } from "./testing/publish-menu.js";
import { routeProductTo } from "./testing/zone-offers.js";
import { createStation } from "./kitchen.js";
import { expect, it } from "vitest";
import {
  incidents,
  kitchenCourses,
  kitchenStations,
  ticketItems,
  workingOrderLines,
  floorZones,
  products,
  withTransaction,
} from "@waitron/db";
import { guestBillBalance } from "./guest-table.js";
import { advanceTicketItem } from "./working-order-kitchen-service.js";
import { openPartyTab, serveLine } from "./testing/serve-line.js";
import {
  OPERATOR,
  addExtraList,
  addGroupedRound,
  addOptionList,
  db,
  makeTable,
  setupVenue,
  tableOffers,
  ticketItemRows,
} from "./testing/working-order.test-support.js";

it("returns the chosen label and extra count per dish with customer wording and the whole row price", async () => {
  const { cfg, coffeeId } = await setupVenue();
  const { bill, options, extras, zoneId } = await withTransaction(db, async (tx) => {
    await createStation(tx, { name: "Kitchen", isDefault: true });
    const milk = await addOptionList(tx, coffeeId, "Milk", ["Oat", "Soy"]);
    const syrup = await addExtraList(tx, coffeeId, "Syrup", { maxQuantity: 2 });
    await seedVenueSettings(tx, {
      invoiceLocales: ["es-ES"],
      contentLanguages: ["es", "en"],
      defaultContentLanguage: "es",
    });
    await tx
      .update(optionLabels)
      .set({ customerName: { es: "Soy customer", en: "Soy milk" } })
      .where(eq(optionLabels.id, milk.labelIds[1]!));
    await tx
      .update(products)
      .set({ customerName: { es: "Syrup customer", en: "Maple syrup" } })
      .where(eq(products.id, syrup.productId));
    await republishMenus(tx);
    const options = [{ listId: milk.listId, labelId: milk.labelIds[1]! }];
    const extras = [{ listId: syrup.listId, picks: [{ productId: syrup.productId, quantity: 2 }] }];
    const { tabId } = await openPartyTab(tx, cfg, { tableId: await makeTable(tx) });
    await addGroupedRound(tx, cfg, tabId, [
      { productId: coffeeId, quantity: "2", options, extras },
    ]);
    await tx
      .update(optionLabels)
      .set({ name: "Soy staff", available: false })
      .where(eq(optionLabels.id, milk.labelIds[0]!));
    await republishMenus(tx);
    return {
      bill: { billId: tabId, name: null, number: 1 },
      options,
      extras,
      zoneId: (await tableOffers(tx)).zoneId,
    };
  });
  const english = await db.withReadTransaction((tx) =>
    guestBillBalance(tx, bill, new Date(), zoneId, "en"),
  );
  expect(english.courses[0]!.dishes[0]!.options).toEqual(options);
  expect(english.courses[0]!.dishes[0]!.choices).toEqual(["Soy milk", "Maple syrup\u00a0×\u00a02"]);
  const result = await db.withReadTransaction((tx) =>
    guestBillBalance(tx, bill, new Date(), zoneId),
  );
  expect(result.courses[0]!.dishes).toMatchObject([
    {
      choices: ["Soy customer", "Syrup customer\u00a0×\u00a02"],
      quantity: 2,
      price: "5.00",
      breakdown: {
        dish: "3.00",
        extras: [{ name: "Syrup customer", quantity: 4, price: "2.00" }],
      },
      options,
      extras,
    },
  ]);
  await db
    .update(workingOrderLines)
    .set({
      soldInEach: false,
      unitName: { "es-ES": "kg" },
      hardwareUnit: "kg",
      quantity: 120,
      priceQuantity: 30,
    })
    .where(eq(workingOrderLines.parentLineId, result.courses[0]!.dishes[0]!.lineId));
  const measured = await db.withReadTransaction((tx) =>
    guestBillBalance(tx, bill, new Date(), zoneId),
  );
  expect(measured.courses[0]!.dishes[0]!.breakdown?.extras).toMatchObject([
    { quantity: 0.12, unit: "kg", hardwareUnit: "kg", price: "2.00" },
  ]);
});

it("follows kitchen progress through service", async () => {
  const { cfg, coffeeId } = await setupVenue();
  const { billId, zoneId, item, station } = await withTransaction(db, async (tx) => {
    const station = await createStation(tx, { name: "Kitchen", isDefault: true });
    const { tabId } = await openPartyTab(tx, cfg, { tableId: await makeTable(tx) });
    await addGroupedRound(tx, cfg, tabId, [{ productId: coffeeId, quantity: "1" }]);
    return {
      station,
      billId: tabId,
      zoneId: (await tableOffers(tx)).zoneId,
      item: (await ticketItemRows(tx, tabId))[0]!,
    };
  });
  const bill = { billId, number: 1, name: null };
  const dish = (now = new Date()) =>
    db.withReadTransaction(
      async (tx) => (await guestBillBalance(tx, bill, now, zoneId)).courses[0]!.dishes[0]!,
    );
  const now = new Date();
  await screen(station.id, now);
  expect(await dish(now)).toMatchObject({ state: "not_started", canChange: true });
  expect(await dish(new Date(now.getTime() + 180001))).toMatchObject({
    state: "sent",
    canChange: false,
  });
  for (const step of ["preparing", "ready"] as const) {
    await withTransaction(db, (tx) => advanceTicketItem(tx, item.id, step));
    expect(await dish()).toMatchObject({ state: step, canChange: false });
  }
  await withTransaction(db, (tx) => serveLine(tx, cfg, billId, 1));
  expect(await dish()).toMatchObject({ state: "served", canChange: false });
});

async function screen(stationId: string, now: Date) {
  const [profile] = await seedDeviceProfiles(db, {
    name: stationId,
    formFactor: "kds",
    capabilities: ["prepare-orders"],
  });
  await kitchenScreenDevice(
    db,
    {
      deviceProfileId: profile!.id,
      label: stationId,
      tokenHash: stationId,
      lastSeenAt: now.toISOString(),
    },
    { kind: "station", stationIds: [stationId], zoneIds: null },
  );
}

it("cancels once at both stations only while both screens work", async () => {
  const { cfg, coffeeId } = await setupVenue();
  const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
  const { kitchen, bar, tabId, zoneId, code } = await withTransaction(db, async (tx) => {
    const bar = await createStation(tx, { name: "Bar", isDefault: true });
    const kitchen = await createStation(tx, { name: "Kitchen" });
    const { listId, productId } = await addExtraList(tx, coffeeId, "Biscuit");
    await routeProductTo(tx, productId, kitchen.id);
    await republishMenus(tx);
    const tableId = await makeTable(tx);
    await tx.update(floorZones).set({ tableOrdering: "once_seated" });
    const { tabId } = await openPartyTab(tx, cfg, { tableId });
    await addGroupedRound(tx, cfg, tabId, [
      {
        productId: coffeeId,
        quantity: "1",
        extras: [{ listId, picks: [{ productId, quantity: 1 }] }],
      },
    ]);
    return {
      code: (await tableCodes(tx, ring, false)).get(tableId)!,
      kitchen,
      bar,
      tabId,
      zoneId: (await tableOffers(tx)).zoneId,
    };
  });
  const now = new Date();
  const bill = { billId: tabId, name: null, number: 1 };
  const dish = () =>
    db.withReadTransaction(
      async (tx) => (await guestBillBalance(tx, bill, now, zoneId)).courses[0]!.dishes[0]!,
    );
  await screen(bar.id, now);
  expect(await dish()).toMatchObject({ state: "sent", canChange: false });
  const visit = await openVisit(db, ring, code, now.getTime());
  if ("error" in visit) throw new Error(visit.error);
  const { lineId, quantity, options, extras } = await dish();
  const body = {
    submissionId: randomUUID(),
    billId: tabId,
    change: { kind: "cancel", saved: { quantity, options, extras } },
  };
  const cancel = () =>
    changeGuestDish(
      { db, ring, cfg, now: () => now, serving: () => true },
      visit.pass,
      lineId,
      body,
    );
  expect(await cancel()).toMatchObject({ status: 409, error: { code: "dish.started" } });
  await screen(kitchen.id, now);
  expect(await dish()).toMatchObject({ state: "not_started", canChange: true });
  const result = await cancel();
  expect(result).toMatchObject({ table: { bill: { courses: [], total: "0.00" } } });
  expect(await cancel()).toEqual(result);
  const notices = await db
    .select()
    .from(kitchenNotices)
    .where(eq(kitchenNotices.workingOrderId, tabId));
  expect(notices.map((n) => [n.stationId, n.kind]).sort()).toEqual(
    [
      [bar.id, "void"],
      [kitchen.id, "void"],
    ].sort(),
  );
});

it.each([
  [true, true],
  [false, true],
  [false, false],
] as const)(
  "requires agreement on price and new allergens (hold=%s, allergy=%s)",
  async (hold, allergy) => {
    const { cfg, coffeeId } = await setupVenue();
    const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
    const { billId, partyId, code, original, options, extras, lineId, station } =
      await withTransaction(db, async (tx) => {
        const station = await createStation(tx, { name: "Kitchen", isDefault: true });
        const milk = await addOptionList(tx, coffeeId, "Milk", ["Oat", "Soy"]);
        const syrup = await addExtraList(tx, coffeeId, "Syrup");
        await updateProduct(tx, syrup.productId, { allergens: { eggs: {}, fish: {} } });
        await republishMenus(tx);
        const tableId = await makeTable(tx);
        await tx.update(floorZones).set({ tableOrdering: "once_seated" });
        const { tabId: billId, partyId } = await openPartyTab(tx, cfg, { tableId });
        const choice = (i: number) => [{ listId: milk.listId, labelId: milk.labelIds[i]! }];
        await addGroupedRound(tx, cfg, billId, [
          { productId: coffeeId, quantity: "2", hold, options: choice(0) },
        ]);
        const bill = await guestBillBalance(
          tx,
          { billId, name: null, number: 1 },
          new Date(),
          (await tableOffers(tx)).zoneId,
        );
        return {
          billId,
          partyId,
          station,
          code: (await tableCodes(tx, ring, false)).get(tableId)!,
          original: choice(0),
          options: choice(1),
          extras: [{ listId: syrup.listId, picks: [{ productId: syrup.productId, quantity: 1 }] }],
          lineId: bill.courses[0]!.dishes[0]!.lineId,
        };
      });
    const now = () => new Date();
    if (!hold) await screen(station.id, now());
    const notices = () =>
      db.select().from(kitchenNotices).where(eq(kitchenNotices.workingOrderId, billId));
    const visit = await openVisit(db, ring, code, now().getTime());
    if ("error" in visit) throw new Error(visit.error);
    const current = { quantity: 2, options, extras };
    let warnings: { key: string; allergens: string[] }[] | undefined;
    const edit = (
      quantity: number,
      expectedPrice: string,
      selected = options,
      saved = { ...current, options: original, extras: [] as typeof extras },
    ) =>
      changeGuestDish({ db, ring, now, cfg, serving: () => true }, visit.pass, lineId, {
        submissionId: randomUUID(),
        billId,
        change: {
          kind: "edit",
          ...(warnings && { warnings }),
          saved,
          options: selected,
          extras,
          quantity,
          expectedPrice,
          courseId: null,
        },
      });
    expect(await edit(3, "6.00")).toMatchObject({
      status: 400,
      error: { params: { field: "quantity" } },
    });
    expect(await edit(1, "2.00", [{ ...options[0]!, labelId: randomUUID() }])).toMatchObject({
      status: 409,
      error: { code: "order.changed", params: { differences: [{ key: lineId, what: "choice" }] } },
    });
    expect(await edit(1, "1.50")).toMatchObject({
      status: 409,
      error: { code: "order.changed", params: { total: "2.00" } },
    });
    if (allergy) {
      await withTransaction(db, (tx) =>
        VENUE_SERVICE.writePartyAllergy(
          tx,
          partyId,
          { answer: "allergies", guests: [{ who: "Seat four", allergens: { eggs: {} } }] },
          OPERATOR,
        ),
      );
      const required = [{ key: lineId, allergens: ["eggs"] }];
      expect(await edit(2, "4.00")).toMatchObject({
        status: 409,
        error: { code: "order.changed", params: { warnings: required } },
      });
      warnings = [{ key: lineId, allergens: ["fish"] }];
      expect(await edit(2, "4.00")).toMatchObject({
        status: 409,
        error: { code: "order.changed", params: { warnings: required } },
      });
      warnings = required;
    }
    expect(await notices()).toEqual([]);
    expect(await edit(2, "4.00")).toMatchObject({
      table: { bill: { total: "4.00", courses: [{ dishes: [{ options, extras, quantity: 2 }] }] } },
    });
    warnings = undefined;
    if (!hold)
      expect(await notices()).toMatchObject([
        { kind: "recalled", stationId: station.id, wasStarted: false },
        ...(allergy ? [{ kind: "allergy_changed", stationId: station.id, wasStarted: false }] : []),
      ]);
    for (const saved of [
      { ...current, options: original },
      { ...current, extras: [] },
      { ...current, quantity: 3 },
    ]) {
      const cancelled = await changeGuestDish(
        { db, ring, now, cfg, serving: () => true },
        visit.pass,
        lineId,
        {
          submissionId: randomUUID(),
          billId,
          change: { kind: "cancel", saved },
        },
      );
      expect(cancelled).toMatchObject({
        status: 409,
        error: { code: "order.changed", params: { stale: true } },
      });
      expect(await edit(1, "2.00", original, saved)).toMatchObject({
        status: 409,
        error: { code: "order.changed", params: { stale: true } },
      });
    }
    await withTransaction(db, async (tx) => {
      await tx
        .update(optionLabels)
        .set({ available: false })
        .where(eq(optionLabels.id, options[0]!.labelId));
      await republishMenus(tx);
    });
    expect(await edit(1, "2.00", options, current)).toMatchObject({
      table: { bill: { total: "2.00", courses: [{ dishes: [{ options, extras, quantity: 1 }] }] } },
    });
    expect(
      await changeGuestDish({ db, ring, now, cfg, serving: () => true }, visit.pass, lineId, {
        submissionId: randomUUID(),
        billId,
        change: { kind: "cancel", saved: { ...current, quantity: 1 } },
      }),
    ).toMatchObject({ table: { bill: { total: "0.00" } } });
  },
);

it.each([
  [true, false, false],
  [false, false, true],
  [false, false, false],
  [false, true, false],
])(
  "brings a dish and its extra with a waiting course (hold=%s, released=%s, pass=%s)",
  async (hold, released, pass) => {
    const { cfg, coffeeId } = await setupVenue();
    const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
    const courseId = randomUUID();
    const { billId, partyId, station, bar, code, zoneId, options, extra } = await withTransaction(
      db,
      async (tx) => {
        const { station } = await attachedPrinter(
          tx,
          { name: "Kitchen", isDefault: true },
          "Paper",
        );
        await setStationPrinting(tx, { printHeldWork: true });
        if (pass) await setStationsWaitForPass(tx, true, [station.id]);
        const { listId, productId } = await addExtraList(tx, coffeeId, "Syrup");
        const extra = await addExtraList(tx, coffeeId, "Sugar", { price: "0.00" });
        const milk = await addOptionList(tx, coffeeId, "Milk", ["Oat", "Soy"]);
        const choice = (i: number) => [{ listId: milk.listId, labelId: milk.labelIds[i]! }];
        const bar = await createStation(tx, { name: "Bar" });
        await routeProductTo(tx, productId, bar.id);
        await routeProductTo(tx, extra.productId, bar.id);
        await republishMenus(tx);
        const tableId = await makeTable(tx);
        await tx.update(floorZones).set({ tableOrdering: "once_seated" });
        const { tabId: billId, partyId } = await openPartyTab(tx, cfg, { tableId });
        await tx.insert(kitchenCourses).values({ id: courseId, name: "Dessert", displayOrder: 1 });
        const offers = await tableOffers(tx);
        const coffee = { productId: coffeeId, quantity: "1", options: choice(0) };
        await placeGuestGroups(tx, cfg, partyId, billId, randomUUID(), [
          {
            release: hold ? "hold" : "fire",
            lines: offers.toOfferLines([
              {
                ...coffee,
                extras: [{ listId, picks: [{ productId, quantity: 1 }] }],
              },
            ]),
          },
          {
            release: "hold",
            lines: offers.toOfferLines([{ ...coffee, courseId }]),
          },
        ]);
        return {
          billId,
          extra,
          options: choice(hold ? 1 : 0),
          partyId,
          station,
          bar,
          code: (await tableCodes(tx, ring, false)).get(tableId)!,
          zoneId: (await tableOffers(tx)).zoneId,
        };
      },
    );
    const now = () => new Date();
    await screen(station.id, now());
    await screen(bar.id, now());
    const visit = await openVisit(db, ring, code, now().getTime());
    if ("error" in visit) throw new Error(visit.error);
    const bill = await db.withReadTransaction((tx) =>
      guestBillBalance(tx, { billId, name: null, number: 1 }, now(), zoneId),
    );
    const dish = bill.courses.flatMap((c) => c.dishes).find((d) => d.extras.length)!;
    expect(dish.moveTo).toEqual([{ courseId, name: "Dessert" }]);
    const send = (
      target: string,
      expectedPrice: string = dish.price,
      submissionId = randomUUID(),
    ) =>
      changeGuestDish({ db, ring, now, cfg, serving: () => true }, visit.pass, dish.lineId, {
        submissionId,
        billId,
        change: {
          kind: "edit",
          quantity: 1,
          options,
          extras: hold
            ? [
                ...dish.extras,
                { listId: extra.listId, picks: [{ productId: extra.productId, quantity: 1 }] },
              ]
            : dish.extras,
          expectedPrice,
          courseId: target,
          saved: { quantity: 1, options: dish.options, extras: dish.extras },
        },
      });
    expect(await send(randomUUID())).toMatchObject({ status: 409, error: { code: "course.sent" } });
    expect(await send(courseId, "0.01")).toMatchObject({
      status: 409,
      error: { code: "order.changed" },
    });
    if (released) {
      const dessert = bill.courses.find((c) => c.courseId === courseId)!.dishes[0]!;
      await withTransaction(db, async (tx) => {
        const [party] = await tx.select().from(parties).where(eq(parties.id, partyId));
        await fireHeldLine(tx, cfg, partyId, dessert.lineId, {
          submissionId: randomUUID(),
          expectedPartyRevision: await currentRevision(tx, partyId),
          operatorId: party!.openedBy!,
        });
      });
      const previous = await db.select().from(printJobs);
      expect(await send(courseId)).toMatchObject({ status: 409, error: { code: "course.sent" } });
      expect(await db.select().from(printJobs)).toEqual(previous);
      return;
    }
    const revision = async () =>
      (await db.select().from(workingOrders).where(eq(workingOrders.id, billId)))[0]!.revision;
    const before = await revision();
    const events = await db.select().from(orderEvents);
    const jobs = await db.select().from(printJobs);
    if (pass)
      expect(
        await db.select().from(ticketItems).where(eq(ticketItems.workingOrderLineId, dish.lineId)),
      ).toMatchObject([{ passControlled: true, requestedAt: expect.any(String), firedAt: null }]);
    const id = randomUUID();
    const result = await send(courseId, dish.price, id);
    expect(result).toMatchObject({
      table: {
        bill: {
          total: bill.total,
          courses: [{ courseId, dishes: [{ state: "held" }, { state: "held" }] }],
        },
      },
    });
    expect(await send(courseId, dish.price, id)).toEqual(result);
    expect(await revision()).toBe(before + 1);
    if (!hold)
      expect(await send(courseId)).toMatchObject({ table: { bill: { total: bill.total } } });
    expect(
      (await db.select().from(orderEvents)).filter((e) => !events.some((prev) => prev.id === e.id)),
    ).toMatchObject(
      hold ? [{ kind: "group.removed", actorId: null, detail: { source: "customer" } }] : [],
    );
    const slips = (await db.select().from(printJobs))
      .filter((j) => !jobs.some((prev) => prev.id === j.id))
      .map((j) => printedLines(j.payload));
    const changed = "*** HOLD CHANGED ***";
    if (hold) expect(slips.flat().join(" ")).toMatch(/Soy/i);
    expect(slips.map((s) => s[0]).sort()).toEqual(
      pass ? [changed] : [changed, hold ? changed : "*** RECALLED ***"],
    );
    const rows = await db.select().from(workingOrderLines);
    expect(rows).toHaveLength(hold ? 4 : 3);
    expect(new Set(rows.map((r) => r.groupId)).size).toBe(1);
    for (const row of rows) {
      expect(row).toMatchObject({
        workingOrderId: billId,
        sentAt: null,
        sentNutrition: null,
        courseId,
      });
      expect(
        await db.select().from(ticketItems).where(eq(ticketItems.workingOrderLineId, row.id)),
      ).toMatchObject([{ courseId, firedAt: null, requestedAt: null, passControlled: false }]);
    }
    const notices = await db.select().from(kitchenNotices);
    expect(notices.filter((n) => n.kind === "recalled")).toHaveLength(hold ? 0 : pass ? 1 : 2);
  },
);

/** Two held mains, one with syrup made at the bar; with `alone`, the other waits as dessert. */
async function heldMains(opts: { alone?: boolean; pass?: boolean } = {}) {
  const { cfg, coffeeId } = await setupVenue();
  const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
  const [courseId, dessertId] = [randomUUID(), randomUUID()];
  const seeded = await withTransaction(db, async (tx) => {
    const kitchen = await attachedPrinter(tx, { name: "Kitchen", isDefault: true }, "Kitchen");
    const bar = await attachedPrinter(tx, { name: "Bar" }, "Bar");
    await setStationPrinting(tx, { printHeldWork: true });
    if (opts.pass) await setStationsWaitForPass(tx, true, [kitchen.station.id]);
    const syrup = await addExtraList(tx, coffeeId, "Syrup", { price: "0.50" });
    const sugar = await addExtraList(tx, coffeeId, "Sugar", { price: "0.00" });
    const milk = await addOptionList(tx, coffeeId, "Milk", ["Oat", "Soy"]);
    for (const { productId } of [syrup, sugar]) await routeProductTo(tx, productId, bar.station.id);
    await republishMenus(tx);
    const tableId = await makeTable(tx);
    await tx.update(floorZones).set({ tableOrdering: "once_seated" });
    const { tabId: billId, partyId } = await openPartyTab(tx, cfg, { tableId });
    await tx.insert(kitchenCourses).values([
      { id: courseId, name: "Mains", displayOrder: 1 },
      { id: dessertId, name: "Dessert", displayOrder: 2 },
    ]);
    const offers = await tableOffers(tx);
    const choice = (i: number) => [{ listId: milk.listId, labelId: milk.labelIds[i]! }];
    const pick = ({ listId, productId }: typeof syrup) => ({
      listId,
      picks: [{ productId, quantity: 1 }],
    });
    const coffee = { productId: coffeeId, quantity: "1", options: choice(0), courseId };
    const syruped = { ...coffee, extras: [pick(syrup)] };
    await placeGuestGroups(
      tx,
      cfg,
      partyId,
      billId,
      randomUUID(),
      (opts.alone ? [[syruped], [{ ...coffee, courseId: dessertId }]] : [[syruped, coffee]]).map(
        (lines) => ({ release: "hold", lines: offers.toOfferLines(lines) }),
      ),
    );
    return {
      cfg,
      billId,
      partyId,
      kitchen,
      bar,
      soy: choice(1),
      syrup,
      coffeeId,
      withSugar: [pick(syrup), pick(sugar)],
      code: (await tableCodes(tx, ring, false)).get(tableId)!,
      zoneId: offers.zoneId,
    };
  });
  const { billId, kitchen, bar } = seeded;
  const now = () => new Date();
  for (const { station } of [kitchen, bar]) await screen(station.id, now());
  const visit = await openVisit(db, ring, seeded.code, now().getTime());
  if ("error" in visit) throw new Error(visit.error);
  const readDishes = async () => {
    const bill = await db.withReadTransaction((tx) =>
      guestBillBalance(tx, { billId, name: null, number: 1 }, now(), seeded.zoneId),
    );
    return bill.courses.flatMap((c) => c.dishes);
  };
  const { lineId } = (await readDishes()).find((d) => d.extras.length)!;
  const dish = async () => (await readDishes()).find((d) => d.lineId === lineId)!;
  const send = async (change: Record<string, unknown> = {}, submissionId = randomUUID()) => {
    const { quantity, options, extras, price } = await dish();
    return changeGuestDish({ db, ring, now, cfg, serving: () => true }, visit.pass, lineId, {
      submissionId,
      billId,
      change: {
        kind: "edit",
        quantity,
        options,
        extras,
        expectedPrice: price,
        courseId: "now",
        saved: { quantity, options, extras },
        ...change,
      },
    });
  };
  const lines = () => db.select().from(workingOrderLines);
  const seen = new Set<string>();
  const unseen = <T extends { id: string }>(rows: T[]) =>
    rows.filter(({ id }) => !seen.has(id) && seen.add(id));
  /** The events recorded since the last call. */
  const events = async () => unseen(await db.select().from(orderEvents));
  /** The slips queued since the last call: station, heading, then the dishes and choices named. */
  const paper = async () =>
    unseen(await db.select().from(printJobs)).map((job) => {
      const [heading, ...text] = printedLines(job.payload);
      const items = text.filter((line) => / × |Milk/.test(line)).map((line) => line.trim());
      return [job.printerId === bar.printerId ? "Bar" : "Kitchen", heading!, ...items];
    });
  const revisions = async () => ({
    bill: (await db.select().from(workingOrders).where(eq(workingOrders.id, billId)))[0]!.revision,
    party: (await db.select().from(parties).where(eq(parties.id, seeded.partyId)))[0]!.revision,
  });
  await paper();
  await events();
  return { ...seeded, courseId, dessertId, lineId, dish, send, lines, events, paper, revisions };
}

const HOLD_CHANGED = "*** HOLD CHANGED ***";
const FIRE = "*** FIRE ***";
const oat = "+ Milk list kitchen: Oat kitchen";
const soy = "+ Milk list kitchen: Soy kitchen";

it("sends one waiting dish with its final choices and leaves the rest of its course waiting", async () => {
  const table = await heldMains();
  const [held] = await db.select().from(orderGroups);
  const { options, extras } = await table.dish();
  const id = randomUUID();
  const send = () =>
    table.send(
      { options: table.soy, extras: table.withSugar, saved: { quantity: 1, options, extras } },
      id,
    );
  const result = await send();
  expect(result).toHaveProperty("table");
  expect(await table.dish()).toMatchObject({ state: "not_started" });
  const groups = await db.select().from(orderGroups);
  expect(groups.find((group) => group.id === held!.id)).toEqual(held);
  const sent = groups.find((group) => group.id !== held!.id)!;
  const nobody = { submittedBy: null, firedBy: null };
  expect(sent).toMatchObject({ state: "fired", submittedByCustomer: true, ...nobody });
  const lines = await table.lines();
  const goes = (line: (typeof lines)[number]) =>
    line.id === table.lineId || line.parentLineId === table.lineId;
  expect(lines).toHaveLength(4);
  expect(lines.filter((line) => !goes(line))).toMatchObject([{ sentAt: null, groupId: held!.id }]);
  for (const line of lines.filter(goes))
    expect(line).toMatchObject({ sentAt: expect.any(String), groupId: sent.id });
  const detail = { release: "fire", source: "customer", lineId: table.lineId, from: held!.id };
  expect(await table.events()).toMatchObject([
    { kind: "group.submitted", groupId: sent.id, actorId: null, detail },
  ]);
  const paper = await table.paper();
  expect(paper.map(([, heading]) => heading)).toEqual([HOLD_CHANGED, HOLD_CHANGED, FIRE, FIRE]);
  expect(paper.sort()).toEqual([
    ["Bar", FIRE, "Syrup kitchen × 1", "Sugar kitchen × 1"],
    ["Bar", HOLD_CHANGED, "CANCEL: Syrup kitchen × 1"],
    ["Kitchen", FIRE, "Espresso × 1", soy],
    ["Kitchen", HOLD_CHANGED, "CANCEL: Espresso × 1", oat],
  ]);
  const revisions = await table.revisions();
  expect(await send()).toEqual(result);
  expect(await table.paper()).toEqual([]);
  expect(await table.events()).toEqual([]);
  expect(await table.revisions()).toEqual(revisions);
});

it("sends nothing again when the dish has gone, and puts it back with its waiting course", async () => {
  const table = await heldMains();
  await table.send();
  await table.paper();
  await table.events();
  expect((await table.dish()).moveTo).toEqual([{ courseId: table.courseId, name: "Mains" }]);
  expect(await table.send()).toHaveProperty("table");
  expect(await table.paper()).toEqual([]);
  expect(await table.send({ options: table.soy })).toHaveProperty("table");
  expect((await table.paper()).filter(([station]) => station === "Kitchen")).toEqual([
    ["Kitchen", "*** RECALLED ***", "Espresso × 1", oat],
    ["Kitchen", expect.stringContaining("Kitchen"), "Espresso × 1", soy],
  ]);
  expect(await table.events()).toEqual([]);
  expect(await table.send({ courseId: table.courseId })).toHaveProperty("table");
  expect(await table.dish()).toMatchObject({ state: "held" });
  const lines = await table.lines();
  expect(new Set(lines.map((line) => line.groupId)).size).toBe(1);
  expect(lines.every((line) => line.sentAt === null)).toBe(true);
});

it("removes the held group its last dish leaves, and moves the party on", async () => {
  const table = await heldMains({ alone: true });
  const [mains] = await db.select().from(orderGroups);
  const before = await table.revisions();
  expect(await table.send()).toHaveProperty("table");
  expect(await table.revisions()).toEqual({ bill: before.bill + 1, party: before.party + 1 });
  expect(await table.events()).toMatchObject([
    { kind: "group.submitted", actorId: null },
    { kind: "group.removed", groupId: mains!.id, actorId: null, detail: { source: "customer" } },
  ]);
  expect((await table.dish()).moveTo).toEqual([{ courseId: table.dessertId, name: "Dessert" }]);
  expect(await table.send({ courseId: table.courseId })).toMatchObject({
    status: 409,
    error: { code: "course.sent" },
  });
});

it.each([
  ["guest's Now", soy],
  ["waiter's Fire now", oat],
])("prints a %s as FIRE at a station that waits only once the pass fires it", async (_by, milk) => {
  const table = await heldMains({ pass: true });
  const { cfg, partyId, lineId, kitchen } = table;
  if (milk === soy) await table.send({ options: table.soy });
  else {
    const { party: expectedPartyRevision } = await table.revisions();
    const args = { submissionId: randomUUID(), expectedPartyRevision, operatorId: OPERATOR };
    await withTransaction(db, (tx) => fireHeldLine(tx, cfg, partyId, lineId, args));
  }
  expect(
    await db.select().from(ticketItems).where(eq(ticketItems.workingOrderLineId, table.lineId)),
  ).toMatchObject([{ passControlled: true, requestedAt: expect.any(String), firedAt: null }]);
  expect((await table.paper()).sort()).toEqual([
    ["Bar", FIRE, "Syrup kitchen × 1"],
    ["Bar", HOLD_CHANGED, "CANCEL: Syrup kitchen × 1"],
    ["Kitchen", HOLD_CHANGED, "CANCEL: Espresso × 1", oat],
  ]);
  const capabilities = ["prepare-orders", "run-the-pass"];
  const profiles = await seedDeviceProfiles(db, { name: "Pass", formFactor: "kds", capabilities });
  const { deviceId } = await enrolDeviceForTest(db, cfg, {
    name: "Pass",
    profileId: profiles[0]!.id,
    kitchenScreen: { kind: "pass", stationIds: [kitchen.station.id], zoneIds: null },
  });
  await withTransaction(db, async (tx) => {
    const [screen] = await VENUE_SERVICE.readDeviceKitchenScreens(tx, deviceId);
    const card = (await readScopedPassBoard(tx, passScopeOf(screen!))).toFire[0]!;
    const { target, releaseTicketItemIds: ticketItemIds, releaseContext: expectedContext } = card;
    const ask = { submissionId: randomUUID(), target, ticketItemIds, expectedContext };
    await releasePassItems(tx, cfg, { deviceId, personId: null }, ask);
  });
  expect(await table.paper()).toEqual([["Kitchen", FIRE, "Espresso × 1", milk]]);
});

it("prints nothing more at the kitchen when a dish sent now changes before the pass fires it", async () => {
  const table = await heldMains({ pass: true });
  await table.send();
  await table.paper();
  expect(await table.send({ options: table.soy })).toHaveProperty("table");
  expect((await table.paper()).filter(([station]) => station === "Kitchen")).toEqual([]);
});

it("warns staff about an extra it sends to a closed station", async () => {
  const table = await heldMains();
  await db
    .update(kitchenStations)
    .set({ active: false })
    .where(eq(kitchenStations.id, table.bar.station.id));
  expect(await table.send()).toHaveProperty("table");
  expect(await db.select().from(incidents)).toMatchObject([
    { code: "route.released_at_closed_station", source: "customer", deviceId: null },
  ]);
});

it.each([
  ["price", 409, "order.changed"],
  ["dish", 409, "order.changed"],
  ["extra", 409, "order.changed"],
  ["allergy", 409, "dish.change_failed"],
  ["field", 400, "request.invalid"],
] as const)(
  "keeps the dish waiting and prints nothing on a refused %s",
  async (why, status, code) => {
    const table = await heldMains();
    await withTransaction(db, async (tx) => {
      const gone = { dish: table.coffeeId, extra: table.syrup.productId }[why as string];
      if (gone) await tx.update(products).set({ active: false }).where(eq(products.id, gone));
      if (why === "allergy")
        await tx.run(sql`update parties set allergy_answer = null, allergy_answered_by = null,
          allergy_answered_by_customer = 0, allergy_answered_at = null`);
    });
    const lines = await table.lines();
    const reply = await table.send(
      why === "price" ? { expectedPrice: "0.01" } : why === "field" ? { courseId: "soon" } : {},
    );
    expect(reply).toMatchObject({ status, error: { code } });
    const params = { differences: [{ key: table.lineId, what: "sold_out" }] };
    if (why === "dish" || why === "extra") expect(reply).toMatchObject({ error: { params } });
    expect(await table.lines()).toEqual(lines);
    expect(await table.paper()).toEqual([]);
    expect(await table.events()).toEqual([]);
  },
);
