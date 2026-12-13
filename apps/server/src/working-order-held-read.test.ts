import {
  withTransaction,
  products,
  ticketItems,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { createProduct, updateProduct } from "@waitron/menu";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import { createStation } from "./kitchen.js";
import { openPartyTab } from "./testing/serve-line.js";
import { getHeldOrder, listHeldOrders } from "./working-order-held-read.js";
import { advanceTicketItem } from "./working-order-kitchen-service.js";
import { parkOrder } from "./working-order-open.js";
import { listStationQueue } from "./working-order-station-queue.js";
import {
  setupVenue,
  db,
  parkProducts,
  grossBasketTotal,
  readOrder,
  makeProduct,
  makeTable,
  addRound,
  line,
  courseItemsFor,
  byLine,
  setStatus,
  secondArea,
  seedForeignNodeOrder,
  addOptionList,
  placeOrderWith,
  CONTENT_LANGUAGE,
  passItems,
  seedWine,
} from "./testing/working-order.test-support.js";

describe("listHeldOrders", () => {
  it("retrieves the typed name beside the receipt label the basket sends back", async () => {
    const { cfg, coffeeId } = await setupVenue();
    const id = randomUUID();
    await parkProducts(cfg, {
      id,
      label: "Riley",
      lines: [{ productId: coffeeId, quantity: "1" }],
    });
    await db.update(workingOrders).set({ label: "Former table" }).where(eq(workingOrders.id, id));
    expect(await getHeldOrder({ db }, id)).toMatchObject({
      label: "Former table",
      billName: "Riley",
    });
  });

  it("lists the venue's open orders with item counts, GROSS total and label, ordered by number", async () => {
    const { cfg, coffeeId, waterId, zoneId } = await setupVenue();
    await withTransaction(db, async (tx) => {
      await tx.update(products).set({ name: "Coffee" }).where(eq(products.id, coffeeId));
    });
    const idA = randomUUID();
    const idB = randomUUID();

    // A: one Coffee × 2. B: Coffee × 1 and Water × 3, and NO label (the null branch). A is
    // parked first, so its order number is 1 and B's is 2 — the order the list must come back in.
    const linesA = [{ productId: coffeeId, quantity: "2" }];
    const linesB = [
      { productId: coffeeId, quantity: "1" },
      { productId: waterId, quantity: "3" },
    ];
    await parkProducts(cfg, { id: idA, lines: linesA, label: "Table 4" });
    await parkProducts(cfg, { id: idB, lines: linesB });

    // The held `total` is the GROSS (VAT-inclusive) basket total the operator saw —
    // `priceBasket(sameItems, "2026-09-27").total`, computed independently of the persisted column — NOT the
    // summed net base. A: 1.50 × 2 = 3.00 gross; B: 1.50 + 6.00 = 7.50. Both asserted as literals AND against the pricer, so the test fails if the held
    // total ever reverts to net (2.48 ≠ 3.00) or if the pricer itself drifts.
    const grossA = await grossBasketTotal(linesA);
    const grossB = await grossBasketTotal(linesB);
    expect(grossA).toBe("3.00");
    expect(grossB).toBe("7.50");

    const a = await readOrder(idA);
    const b = await readOrder(idB);

    const held = await listHeldOrders({ db });
    // One item per stored dish, each of quantity 1.
    const item = (name: string) => ({
      lineId: expect.any(String),
      name,
      quantity: "1.000",
      note: null,
      extras: [],
    });
    const coffee = item("Coffee");
    const water = item("Water");
    expect(held).toEqual([
      {
        id: idA,
        items: [coffee, coffee],
        orderNumber: 1,
        label: "Table 4",
        counter: true,
        counts: { ordered: 2, unsent: 2, held: 0, waiting: 0, ready: 0 },
        total: grossA,
        outstanding: grossA,
        hasPayments: false,
        partyId: null,
        billNumber: null,
        billName: null,
        openedAt: a.openedAt,
        sentAt: null,
        readyAt: null,
        signals: [],
        zoneId,
      },
      {
        id: idB,
        items: [coffee, water, water, water],
        orderNumber: 2,
        label: null,
        counter: true,
        counts: { ordered: 4, unsent: 4, held: 0, waiting: 0, ready: 0 },
        total: grossB,
        outstanding: grossB,
        hasPayments: false,
        partyId: null,
        billNumber: null,
        billName: null,
        openedAt: b.openedAt,
        sentAt: null,
        readyAt: null,
        signals: [],
        zoneId,
      },
    ]);
  });

  it("lists a party bill's counts of two held, one waiting and one ready dish", async () => {
    const { cfg } = await setupVenue();
    const tabId = await withTransaction(db, async (tx) => {
      await createStation(tx, { name: "Kitchen", isDefault: true });
      const held = await makeProduct(tx, {});
      const cooking = await makeProduct(tx, {});
      const done = await makeProduct(tx, {});
      const tableId = await makeTable(tx);
      const { tabId } = await openPartyTab(tx, cfg, { tableId });
      await addRound(tx, cfg, tabId, [
        { productId: held, quantity: "2", hold: true },
        line(cooking),
        line(done),
      ]);
      const items = await courseItemsFor(tx, tabId);
      await advanceTicketItem(tx, byLine(items, done).id, "preparing");
      await advanceTicketItem(tx, byLine(items, done).id, "ready");
      return tabId;
    });

    const row = (await listHeldOrders({ db })).find((order) => order.id === tabId)!;
    expect(row.counts).toEqual({ ordered: 4, unsent: 0, held: 2, waiting: 1, ready: 1 });
    expect(row).not.toHaveProperty("itemCount");
  });

  it("reports when the last dish became ready on an open bill with sent dishes", async () => {
    const { cfg } = await setupVenue();
    const readyAt = "2026-12-09T12:08:00.000Z";
    const sentAt = "2026-12-09T12:00:00.000Z";
    const tabId = await withTransaction(db, async (tx) => {
      await createStation(tx, { name: "Kitchen", isDefault: true });
      const first = await makeProduct(tx, {});
      const second = await makeProduct(tx, {});
      const { tabId } = await openPartyTab(tx, cfg, { tableId: await makeTable(tx) });
      await addRound(tx, cfg, tabId, [line(first), line(second)]);
      await tx
        .update(workingOrderLines)
        .set({ sentAt })
        .where(eq(workingOrderLines.workingOrderId, tabId));
      const items = await courseItemsFor(tx, tabId);
      for (const [product, at] of [
        [first, readyAt],
        [second, "2026-12-09T12:04:00.000Z"],
      ] as const) {
        const { id } = byLine(items, product);
        await advanceTicketItem(tx, id, "preparing");
        await advanceTicketItem(tx, id, "ready");
        await tx.update(ticketItems).set({ readyAt: at }).where(eq(ticketItems.id, id));
      }
      return tabId;
    });

    expect((await listHeldOrders({ db })).find(({ id }) => id === tabId)).toMatchObject({
      sentAt,
      readyAt,
    });
  });

  it("reads every order's counts in the same statements for three orders as for one", async () => {
    const { cfg, coffeeId } = await setupVenue();
    const statements = async () => {
      const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
      try {
        const held = await listHeldOrders({ db });
        return { rows: held.length, statements: prepare.mock.calls.length };
      } finally {
        prepare.mockRestore();
      }
    };
    await parkProducts(cfg, { id: randomUUID(), lines: [{ productId: coffeeId, quantity: "1" }] });
    const one = await statements();
    for (let i = 0; i < 2; i++) {
      await parkProducts(cfg, {
        id: randomUUID(),
        lines: [{ productId: coffeeId, quantity: "2" }],
      });
    }
    const three = await statements();

    expect(one.rows).toBe(1);
    expect(three.rows).toBe(3);
    expect(three.statements).toBe(one.statements);
  });

  it("omits settled and abandoned orders — the status filter is the only reason they are gone", async () => {
    const { cfg, coffeeId } = await setupVenue();
    const openId = randomUUID();
    const abandonedId = randomUUID();
    const settledId = randomUUID();

    // All three are parked identically (same node, real lines), so the ONLY thing separating the
    // listed one from the other two is status — not a missing node_id or an empty basket.
    for (const id of [openId, abandonedId, settledId]) {
      await parkProducts(cfg, { id, lines: [{ productId: coffeeId, quantity: "1" }] });
    }
    await setStatus(abandonedId, "abandoned");
    await setStatus(settledId, "settled");

    const held = await listHeldOrders({ db });
    expect(held.map((o) => o.id)).toEqual([openId]);
  });

  it("names the area each order was parked in, and null for an order with none", async () => {
    const { cfg, menuId, coffeeOfferId } = await setupVenue();
    const terrace = await secondArea(menuId);
    const parked = randomUUID();
    await parkOrder({ db }, cfg, {
      id: parked,
      zoneId: terrace,
      lines: [{ menuItemId: coffeeOfferId, quantity: "1" }],
    });
    const zoneless = await seedForeignNodeOrder(cfg);

    const held = await listHeldOrders({ db });

    expect(new Map(held.map((order) => [order.id, order.zoneId]))).toEqual(
      new Map([
        [parked, terrace],
        [zoneless, null],
      ]),
    );
  });

  it("lists an open order from ANOTHER node of the same taxpayer — reads are venue-wide under warm standby", async () => {
    const { cfg, coffeeId } = await setupVenue();
    const mine = randomUUID();
    await parkProducts(cfg, { id: mine, lines: [{ productId: coffeeId, quantity: "1" }] });
    const foreign = await seedForeignNodeOrder(cfg);
    const listed = (await listHeldOrders({ db })).map((o) => o.id);
    expect(listed).toContain(mine);
    expect(listed).toContain(foreign);
  });
});
it("returns the saved menu version for matching another tap on a parked dish", async () => {
  const { cfg, zoneId, coffeeOfferId, menuId, coffeeId } = await setupVenue();
  const id = randomUUID();
  await parkOrder({ db }, cfg, {
    id,
    zoneId,
    lines: [{ menuItemId: coffeeOfferId, quantity: "1" }],
  });
  const [saved] = await db
    .select({ version: workingOrderLines.menuVersionId })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, id));
  expect(saved!.version).toEqual(expect.any(String));
  const live = await withTransaction(db, async (tx) => {
    await updateProduct(tx, coffeeId, { name: "House coffee" });
    return publishWorkingMenu(tx, menuId);
  });
  expect(live).not.toBe(saved!.version);
  expect((await getHeldOrder({ db }, id)).lines[0]!.menuVersionId).toBe(saved!.version);
  await db
    .update(workingOrderLines)
    .set({ sentAt: "2026-12-09T12:00:00.000Z" })
    .where(eq(workingOrderLines.workingOrderId, id));
  expect((await getHeldOrder({ db }, id)).lines[0]).not.toHaveProperty("menuVersionId");
});

it("retrieves a held variant's published declarations, never an unpublished product edit", async () => {
  const { cfg, zoneId, menuId } = await setupVenue();
  const id = randomUUID();
  const wine = await withTransaction(db, (tx) => seedWine(tx, menuId));
  await parkOrder({ db }, cfg, {
    id,
    zoneId,
    lines: [
      { menuItemId: wine.offerId, variantId: wine.wine125, quantity: "1" },
      { menuItemId: wine.offerId, variantId: wine.wine175, quantity: "1" },
    ],
  });
  await withTransaction(db, async (tx) => {
    for (const productId of [wine.parentId, wine.wine125, wine.wine175])
      await updateProduct(tx, productId, {
        allergens: { fish: {} },
        dietaryDeclarations: ["kosher"],
        dietOverride: { vegan: "yes" },
      });
  });
  const declared = async () =>
    (await getHeldOrder({ db }, id)).lines.map(({ variantId, product }) => [
      variantId,
      product!.allergens,
      product!.dietaryDeclarations,
      product!.dietOverride,
    ]);
  expect(await declared()).toEqual([
    [wine.wine125, { sulphites: {} }, ["vegan"], null],
    [wine.wine175, { gluten: { kinds: ["wheat"] } }, ["halal"], null],
  ]);

  await db
    .update(workingOrderLines)
    .set({ menuVersionId: null })
    .where(eq(workingOrderLines.workingOrderId, id));
  expect(await declared()).toEqual([
    [wine.wine125, null, [], null],
    [wine.wine175, null, [], null],
  ]);
});
// An options answer is frozen onto a dish that declares milk + vegan. The dish's own allergens and its
// own vegan declaration are what the station and expo snapshots show; the answer rides beside them.
it("shows the dish's own allergens and diet beside a frozen options answer", async () => {
  const { cfg } = await setupVenue();
  await withTransaction(db, async (tx) => {
    const station = await createStation(tx, { name: "Kitchen", isDefault: true });
    const product = await createProduct(tx, {
      categoryId: null,
      name: "Coffee",
      pricingUnit: "each",
      unitPrice: "2.00",
      allergens: { milk: {} },
      dietaryDeclarations: ["vegan"],
    });
    const milk = await addOptionList(tx, product.id, "Milk", ["Oat"]);
    const { id: orderId } = await placeOrderWith(tx, cfg, [
      {
        productId: product.id,
        quantity: "1",
        options: [{ listId: milk.listId, labelId: milk.labelIds[0]! }],
      },
    ]);
    void orderId;
    const optionSnapshots = [
      {
        listId: milk.listId,
        listName: { [CONTENT_LANGUAGE]: "Milk list staff" },
        listCustomerName: { [CONTENT_LANGUAGE]: "Milk list customer" },
        listKitchenName: "Milk list kitchen",
        labelName: { [CONTENT_LANGUAGE]: "Oat staff" },
        labelCustomerName: { [CONTENT_LANGUAGE]: "Oat customer" },
        labelKitchenName: "Oat kitchen",
      },
    ];
    const own = { allergens: { milk: {} }, pending: false };
    const ownDiet = { vegan: "yes", vegetarian: "yes", contains: [] };
    const queue = await listStationQueue(tx, station.id);
    expect(queue[0]!.items[0]!.asServed).toEqual(own);
    expect(queue[0]!.items[0]!.optionSnapshots).toEqual(optionSnapshots);
    expect(queue[0]!.items[0]!.asServedDiet).toEqual(ownDiet);
    const [expoItem] = await passItems(tx);
    expect(expoItem!.asServed).toEqual(own);
    expect(expoItem!.optionSnapshots).toEqual(optionSnapshots);
    expect(expoItem!.asServedDiet).toEqual(ownDiet);
  });
});
