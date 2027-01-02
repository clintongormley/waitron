import { pressClose } from "./testing/exactly-paid-fixture.js";
import * as invoice from "./testing/full-invoice-give-back.js";
import { listAdjustmentReasons } from "@waitron/adjustments";
import type { GiveBackView } from "./give-back-read.js";
import { republishMenus, publishWorkingMenu } from "./testing/publish-menu.js";
import { sections, requireMenuRoot } from "@waitron/menu";
import {
  cancelItemHttp,
  cancelReasonId,
  cancelLine,
  COMP_BILL_REASON,
  reasonIdOf,
} from "./testing/cancel-line.js";
import { billWith, lineIdOf, provisionAdjustmentVenue } from "./testing/adjustment-venue.js";
import { randomUUID } from "node:crypto";
import { currentRevision } from "./order-group-records.js";
import { fireHeldLine } from "./order-group-release.js";
import { splitBill } from "./testing/bill-action-fixture.js";
import { holdDiscount } from "./testing/bill-discounts.js";
import {
  billPayments,
  withTransaction,
  taxpayer,
  products,
  kitchenCourses,
  kitchenStations,
  lineServiceCancellations,
  printJobs,
  workingOrderLines,
} from "@waitron/db";
import { seedVenueSettings } from "@waitron/db/testing/seed.js";
import { and, eq, ne } from "drizzle-orm";
import { offerProducts } from "./testing/zone-offers.js";
import { setMenuOnFullMenu, saveSetMenuDraft } from "./testing/set-menu-bill-fixture.js";
import { setMenuBill, setupSetMenuReaders } from "./testing/set-menu-readers-fixture.js";
import { expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  cashPayment,
  refundAsManager,
  send,
  customerNameOf,
  provisionBillVenue,
  seatedHeldWith,
  seatedWith,
  takeCashContribution,
} from "./testing/bill-venue.js";
import { seedPendingCardPayment } from "./testing/bill-payment-fixture.js";
import { setTipsForTest } from "./testing/payment-settings.js";
import { readBillLines } from "./stored-order-lines.js";
import { guestBillBalance } from "./guest-table.js";
import { decodeTicket } from "./testing/decode-ticket.js";
import { letTheTillPrintReceipts } from "./testing/receipt-printing-till.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

function readBill(billId: string, zoneId: string, language?: string) {
  const bill = { billId, number: 1, name: null };
  return suite.db.withReadTransaction((tx) =>
    guestBillBalance(tx, bill, new Date(), zoneId, language),
  );
}

function cancelOne(lineId: string, actorId: string) {
  return suite.db.insert(lineServiceCancellations).values({
    lineId,
    quantity: 1000,
    cancelledAt: new Date().toISOString(),
    wasStarted: true,
    actorId,
  });
}

it("shows only the guest balance, separating money taken from money awaiting a card answer", async () => {
  const db = suite.db;
  const venue = await provisionBillVenue(db);
  const { tabId: billId } = await seatedWith(venue, "Octopus");
  await takeCashContribution(venue, billId, "3.50");
  await seedPendingCardPayment(db, billId);
  await setTipsForTest(db, true, true);
  const bill = { billId, number: 1, name: null };
  expect(await readBill(billId, venue.zoneId)).toEqual({
    ...bill,
    discount: "0.00",
    setMenus: [],
    courses: [
      {
        courseId: null,
        name: "",
        after: null,
        dishes: [
          {
            lineId: expect.any(String),
            name: customerNameOf("Octopus"),
            choices: [],
            quantity: 1,
            cancelledQuantity: 0,
            price: "20.00",
            state: "sent",
            mine: false,
            canChange: false,
            moveTo: [],
            money: "owed",
            setMenu: null,
            menuItemId: venue.offerFor("Octopus"),
            variantId: null,
            options: [],
            extras: [],
          },
        ],
      },
    ],
    total: "20.00",
    history: {
      timeZone: expect.any(String),
      tips: "0.00",
      payments: [
        {
          state: "received",
          method: "cash",
          applied: "3.50",
          tip: "0.00",
          createdAt: expect.any(String),
          receivedAt: expect.any(String),
          refunds: [],
        },
      ],
    },
    paid: "3.50",
    waiting: "0.01",
    readerPending: true,
    owed: "16.49",
    tips: { percents: [5, 10, 15], showTipsImmediately: true },
    printed: false,
    split: null,
    payments: [],
  });
});

it("keeps a held dish separate from dishes sent without a kitchen screen", async () => {
  const venue = await provisionBillVenue(suite.db);
  const { tabId: billId } = await seatedHeldWith(venue, "Small beer");
  expect(await readBill(billId, venue.zoneId)).toMatchObject({
    courses: [{ dishes: [{ state: "held", canChange: true, name: customerNameOf("Small beer") }] }],
  });
  await suite.db.update(kitchenStations).set({ changesAfterSending: "never" });
  expect((await readBill(billId, venue.zoneId)).courses[0]!.dishes[0]!.canChange).toBe(false);
});

it("names the waiting course and its predecessor for the guest", async () => {
  const db = suite.db;
  const venue = await provisionBillVenue(db);
  const { tabId, partyId, revision } = await seatedHeldWith(venue, "Small beer", "Octopus");
  await seedVenueSettings(db, {
    invoiceLocales: ["es-ES"],
    contentLanguages: ["es", "en"],
    defaultContentLanguage: "es",
  });
  await db.insert(kitchenCourses).values([
    { id: "z-drink", name: "Bar", customerNames: { en: "Drinks" }, displayOrder: 1 },
    { id: "a-main", name: "Mains", displayOrder: 2 },
  ]);
  for (const [index, courseId] of ["z-drink", "a-main"].entries()) {
    const id = await lineIdOf(venue, tabId, index + 1);
    await db.update(workingOrderLines).set({ courseId }).where(eq(workingOrderLines.id, id));
  }
  expect((await readBill(tabId, venue.zoneId, "en")).courses).toMatchObject([
    { name: "Drinks" },
    { name: "Mains", displayOrder: 2, after: "Drinks" },
  ]);
  const staff = await db.withReadTransaction((tx) => readBillLines(tx, tabId, "en-GB"));
  expect(staff.find((line) => line.courseId === "z-drink")?.course?.name).toBe("Bar");
  const { billId } = await withTransaction(db, (tx) =>
    splitBill(tx, venue.cfg, tabId, [{ lineNo: 1 }], {
      partyId,
      expectedPartyRevision: revision,
      operatorId: venue.operatorId,
    }),
  );
  const main = async () => (await readBill(tabId, venue.zoneId, "en")).courses[0]!.dishes[0]!;
  expect((await main()).moveTo).toEqual([
    { courseId: "z-drink", name: "Drinks" },
    { courseId: "a-main", name: "Mains" },
  ]);

  const drink = (await readBill(billId, venue.zoneId)).courses[0]!.dishes[0]!;
  await cancelOne(drink.lineId, venue.operatorId);
  const moveTo = [{ courseId: "a-main", name: "Mains" }];
  expect((await main()).moveTo).toEqual(moveTo);
  await db
    .delete(lineServiceCancellations)
    .where(eq(lineServiceCancellations.lineId, drink.lineId));
  await withTransaction(db, async (tx) =>
    fireHeldLine(tx, venue.cfg, partyId, drink.lineId, {
      submissionId: randomUUID(),
      expectedPartyRevision: await currentRevision(tx, partyId),
      operatorId: venue.operatorId,
    }),
  );
  expect(await main()).toMatchObject({ canChange: true, moveTo });
  const sent = (await readBill(billId, venue.zoneId)).courses[0]!.dishes[0]!;
  expect(sent).toMatchObject({ canChange: false, moveTo: [] });
});

it("shows the set price once and links its dish to that set", async () => {
  const fixture = await setupSetMenuReaders(suite.db);
  await seedVenueSettings(suite.db, {
    invoiceLocales: ["es-ES"],
    contentLanguages: ["es", "en"],
    defaultContentLanguage: "es",
  });
  await withTransaction(suite.db, async (tx) => {
    await tx
      .update(products)
      .set({ customerName: { es: "Flan", en: "Caramel pudding" } })
      .where(eq(products.id, fixture.copy.productId));
    const root = await requireMenuRoot(tx, fixture.copy.menuId);
    await tx
      .update(sections)
      .set({ names: { es: "Daily menu", en: "Lunch special" } })
      .where(eq(sections.id, root));
    fixture.copy.versionId = await publishWorkingMenu(tx, fixture.copy.fullMenuId);
  });
  const { billId, menuLineId, dishId, partyId } = await setMenuBill(fixture);
  const english = await readBill(billId, fixture.venue.tables.zoneId, "en");
  expect(english.courses[0]!.dishes[0]).toMatchObject({
    name: "Caramel pudding",
    setMenu: menuLineId,
  });
  expect(english.setMenus).toMatchObject([{ name: "Lunch special" }]);
  const another = await setMenuBill(fixture);
  await withTransaction(suite.db, (tx) => cancelLine(tx, fixture.venue.cfg, another.billId, 2));
  expect(await readBill(another.billId, fixture.venue.tables.zoneId, "en")).toMatchObject({
    courses: [],
    cancelledDishes: [{ name: "Caramel pudding", quantity: 1, price: "0.00" }],
  });
  await saveSetMenuDraft(
    fixture.venue,
    { partyId, tabId: billId },
    {
      menuItemId: fixture.venue.item("Burger"),
      quantity: "1",
    },
  );
  expect(await readBill(billId, fixture.venue.tables.zoneId)).toMatchObject({
    total: "14.00",
    setMenus: [{ id: menuLineId, name: "Daily menu", price: "14.00" }],
    courses: [{ dishes: [{ lineId: dishId, setMenu: menuLineId, price: "0.00" }] }],
  });
});

it.each(["paid", "being_paid"])("shows a fully covered dish as %s", async (money) => {
  const venue = await provisionBillVenue(suite.db);
  const { tabId: billId } = await seatedWith(venue, "Octopus");
  await takeCashContribution(venue, billId, money === "paid" ? "20.00" : "19.99");
  if (money === "being_paid") await seedPendingCardPayment(suite.db, billId);
  expect(await readBill(billId, venue.zoneId)).toMatchObject({
    owed: "0.00",
    courses: [{ dishes: [{ money }] }],
  });
});

it("shows the guest menu language on a cancelled but charged dish", async () => {
  const db = suite.db;
  const venue = await provisionBillVenue(db);
  await seedVenueSettings(db, {
    invoiceLocales: ["es-ES"],
    contentLanguages: ["es", "en"],
    defaultContentLanguage: "es",
  });
  await db
    .update(products)
    .set({ customerName: { es: customerNameOf("Octopus"), en: "Grilled octopus" } })
    .where(eq(products.name, "Octopus"));
  await withTransaction(db, republishMenus);
  const { tabId: billId } = await seatedWith(venue, "Octopus");
  const lineId = await lineIdOf(venue, billId, 1);

  await db
    .update(workingOrderLines)
    .set({
      soldInEach: false,
      countAsPortions: false,
      unitName: { "es-ES": "kg" },
      hardwareUnit: "kg",
    })
    .where(eq(workingOrderLines.id, lineId));
  await cancelOne(lineId, venue.operatorId);
  const read = (language: string) => readBill(billId, venue.zoneId, language);
  expect(await read("en")).toMatchObject({
    courses: [
      {
        dishes: [
          {
            name: "Grilled octopus",
            unit: "kg",
            hardwareUnit: "kg",
            cancelledQuantity: 1,
            price: "20.00",
          },
        ],
      },
    ],
  });
  expect(await read("fr")).toMatchObject({
    courses: [{ dishes: [{ name: customerNameOf("Octopus") }] }],
  });
});

it("takes dish discounts off each row and shows the bill discount once", async () => {
  const db = suite.db;
  const venue = await provisionAdjustmentVenue(db);
  const { billId } = await billWith(venue, [{ name: "Burger" }, { name: "Salad" }]);
  const burger = await lineIdOf(venue, billId, 1);
  await db
    .update(workingOrderLines)
    .set({ quantity: 2000, lineTotal: 2400 })
    .where(eq(workingOrderLines.id, burger));
  await cancelOne(burger, venue.staffId);
  await holdDiscount(db, venue, { lineId: burger, action: "comp", percentBp: null });
  const { courses } = await readBill(billId, venue.tables.zoneId);
  expect(courses[0]!.dishes.map((dish) => dish.discounted)).toEqual([true, undefined]);
  await holdDiscount(db, venue, {
    lineId: await lineIdOf(venue, billId, 2),
    percentBp: 5000,
    position: 2,
  });
  await holdDiscount(db, venue, { workingOrderId: billId, position: 3 });
  expect(await readBill(billId, venue.tables.zoneId)).toMatchObject({
    courses: [
      {
        dishes: [
          { price: "0.00", money: "paid", quantity: 1, cancelledQuantity: 0 },
          { price: "5.00" },
        ],
      },
    ],
    discount: "0.50",
    total: "4.50",
  });
});

it("shares a set discount with its surcharge and omits the cancelled free dish", async () => {
  const db = suite.db;
  const fixture = await setupSetMenuReaders(db);
  const { billId, menuLineId, dishId } = await setMenuBill(fixture);
  const staffId = fixture.venue.operator.personId;
  const read = () => readBill(billId, fixture.venue.tables.zoneId);
  await db
    .update(workingOrderLines)
    .set({ unitPriceGross: 200, lineTotal: 200 })
    .where(eq(workingOrderLines.id, dishId));
  const complaint = await reasonIdOf(db, COMP_BILL_REASON);
  await holdDiscount(
    db,
    { reasonId: { complaint }, staffId },
    {
      workingOrderId: billId,
      setMenuId: fixture.copy.menuId,
      setMenuName: fixture.copy.name,
      setMenuLineId: menuLineId,
      action: "comp",
      percentBp: null,
    },
  );
  expect((await read()).courses[0]!.dishes[0]!.discounted).toBe(true);
  expect.soft(await read()).toMatchObject({
    setMenus: [{ price: "0.00" }],
    courses: [{ dishes: [{ price: "0.00", money: "paid" }] }],
    total: "0.00",
  });
  await cancelOne(dishId, staffId);
  expect(await read()).toMatchObject({ courses: [], setMenus: [{ price: "0.00" }] });
});

it("keeps the removed weight and the choices of just the pizza taken off before firing", async () => {
  const venue = await provisionAdjustmentVenue(suite.db);
  const { billId } = await billWith(
    venue,
    [
      { name: "Ham", quantity: "0.333" },
      { name: "Pizza", quantity: "2", olives: 2 },
    ],
    { release: "hold" },
  );
  await withTransaction(suite.db, async (tx) => {
    await cancelLine(tx, venue.cfg, billId, 1, "0.1", venue.supervisorId);
    await cancelLine(tx, venue.cfg, billId, 2, "1", venue.supervisorId);
  });
  const bill = await readBill(billId, venue.tables.zoneId);
  expect(bill.courses[0]!.dishes.map((d) => d.quantity)).toEqual([0.233, 1]);
  expect(bill.cancelledDishes?.map((d) => d.lineId)).toEqual(
    bill.courses[0]!.dishes.map((d) => d.lineId),
  );
  expect(bill).toMatchObject({
    cancelledDishes: [
      { name: "Iberian ham", quantity: 0.1, price: "0.00" },
      {
        name: "Margherita pizza",
        quantity: 1,
        choices: ["Marinated olives\u00a0×\u00a02"],
        price: "0.00",
      },
    ],
  });
});

it("shows only the extra as cancelled when the dish stays on the bill", async () => {
  const venue = await provisionAdjustmentVenue(suite.db);
  const { billId } = await billWith(venue, [{ name: "Pizza", olives: 2 }]);
  await withTransaction(suite.db, (tx) =>
    cancelLine(tx, venue.cfg, billId, 2, undefined, venue.supervisorId),
  );
  expect(await readBill(billId, venue.tables.zoneId)).toMatchObject({
    courses: [{ dishes: [{ name: "Margherita pizza", choices: [] }] }],
    cancelledDishes: [{ name: "Marinated olives", quantity: 2, price: "0.00" }],
  });
});

async function octopusInvoice() {
  const db = suite.db;
  const venue = await provisionBillVenue(db);
  const { tabId } = await seatedWith(venue, "Octopus", "Croquettes");
  const lineId = await lineIdOf(venue, tabId, 1);
  await db.insert(kitchenCourses).values({ id: "main", name: "Mains", displayOrder: 2 });
  await db
    .update(workingOrderLines)
    .set({ courseId: "main" })
    .where(eq(workingOrderLines.id, lineId));
  await db.update(taxpayer).set({ taxpayerDomicile: "2 Main Street, Madrid" });
  await invoice.chooseFullInvoice(venue, tabId);
  return { db, venue, tabId, lineId };
}

async function cancelledOctopus() {
  const { db, venue, tabId, lineId } = await octopusInvoice();
  const payment = await takeCashContribution(venue, tabId, "30.00");
  const cookie = await withTransaction(db, (tx) => invoice.adminTillCookie(tx, venue));
  const reasonId = await withTransaction(db, cancelReasonId);
  const answer = await cancelItemHttp(db, venue.app, cookie, tabId, 1, undefined, { reasonId });
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return { db, venue, tabId, lineId, cookie, payment };
}

it("shows a paid cancellation once before and after the ordinary overpayment refund", async () => {
  const { venue, tabId, lineId, payment } = await cancelledOctopus();
  const dishes = {
    courses: [{ dishes: [{ name: customerNameOf("Croquettes"), price: "10.00" }] }],
    cancelledDishes: [
      {
        courseId: "main",
        courseName: "Mains",
        displayOrder: 2,
        lineId,
        name: customerNameOf("Octopus"),
        quantity: 1,
        price: "0.00",
      },
    ],
  };
  const guestBill = async () => {
    const bill = await readBill(tabId, venue.zoneId);
    expect(bill.history?.total ?? bill.total).toBe("10.00");
    expect(bill).toMatchObject(dishes);
    return bill.history?.payments;
  };
  expect(await guestBill()).toMatchObject([{ applied: "30.00", refunds: [] }]);
  const refund = await refundAsManager(venue, tabId, payment, "20.00", { overpaid: true });
  expect(refund.status, JSON.stringify(refund.json)).toBe(200);
  expect(await guestBill()).toMatchObject([
    { applied: "30.00", refunds: [{ state: "completed", appliedAmount: "20.00" }] },
  ]);
});

it("leaves a closed bill that owes again to the till, showing the guest the sum", async () => {
  const venue = await provisionBillVenue(suite.db);
  const { tabId } = await seatedWith(venue, "Octopus", "Croquettes");
  const payment = await takeCashContribution(venue, tabId, "30.00");
  const closed = await readBill(tabId, venue.zoneId);
  expect(closed.owed).toBe("0.00");
  expect(closed).not.toHaveProperty("tillOnly");

  const refund = await refundAsManager(venue, tabId, payment, "10.00");
  expect(refund.status, JSON.stringify(refund.json)).toBe(200);

  expect(await readBill(tabId, venue.zoneId)).toMatchObject({ owed: "10.00", tillOnly: true });
});

it("shows a later goodwill refund separately from the cancelled dish", async () => {
  const { db, venue, tabId, lineId, cookie, payment } = await cancelledOctopus();
  const refund = await refundAsManager(venue, tabId, payment, "20.00", { overpaid: true });
  expect(refund.status, JSON.stringify(refund.json)).toBe(200);

  expect((await pressClose(venue, cookie, tabId)).status).toBe(200);
  const saleId = await invoice.saleOf(venue, tabId);
  const reason = await withTransaction(db, async (tx) => (await listAdjustmentReasons(tx))[0]!.id);
  const body = await invoice.giveBackBody(
    venue,
    cookie,
    saleId,
    invoice.ask("goodwill", "3.00"),
    reason,
  );
  expect(
    await send(venue.app, cookie, "POST", `/api/transactions/${saleId}/give-back`, body),
  ).toMatchObject({ status: 200 });
  expect(await readBill(tabId, venue.zoneId)).toMatchObject({
    history: {
      total: "7.00",
      reduction: "3.00",
      payments: [
        {
          refunds: [
            { state: "completed", appliedAmount: "20.00" },
            { state: "completed", appliedAmount: "3.00" },
          ],
        },
      ],
    },
    courses: [{ dishes: [{ name: customerNameOf("Croquettes"), price: "10.00" }] }],
    cancelledDishes: [{ lineId, name: customerNameOf("Octopus"), quantity: 1, price: "0.00" }],
  });
});

it("reduces the set price once when a guest gets part of the set price back", async () => {
  const db = suite.db;
  const venue = await provisionBillVenue(db);
  await withTransaction(db, async (tx) => {
    const { menuId } = await offerProducts(tx, { zone: "tables" });
    const dish = await tx.select().from(products).where(eq(products.name, "Octopus")).get();
    await setMenuOnFullMenu(tx, menuId, dish!.id);
  });
  const { tabId } = await seatedWith(venue, "Octopus");
  expect(await readBill(tabId, venue.zoneId)).toMatchObject({ setMenus: [{ price: "14.00" }] });
  expect(await cashPayment(venue, venue.cookie, tabId, "14.00")).toMatchObject({ status: 200 });
  const saleId = await invoice.saleOf(venue, tabId);
  const cookie = await withTransaction(db, (tx) => invoice.adminTillCookie(tx, venue));
  const url = `/api/transactions/${saleId}/give-back`;
  const view = (await send(venue.app, cookie, "GET", url)).json as unknown as GiveBackView;
  const line = view.lines.find((row) => row.gross === "14.00")!;
  const reason = await withTransaction(db, async (tx) => (await listAdjustmentReasons(tx))[0]!.id);
  const body = await invoice.giveBackBody(
    venue,
    cookie,
    saleId,
    invoice.ask("dishes", "5.00", { lineIds: [line.id] }),
    reason,
  );
  expect(await send(venue.app, cookie, "POST", url, body)).toMatchObject({ status: 200 });
  expect(await readBill(tabId, venue.zoneId)).toMatchObject({
    history: { total: "9.00" },
    setMenus: [{ price: "9.00" }],
    courses: [{ dishes: [{ price: "0.00" }] }],
  });
});

it("shows staff the note of a refund outside Waitron, and no guest on their page or on paper", async () => {
  const note = "Transfer 28 Dec";
  const venue = await provisionBillVenue(suite.db);
  await letTheTillPrintReceipts(venue);
  const { tabId } = await seatedWith(venue, "Octopus");
  const refundOutside = async (paymentId: string, amount: string) => {
    const more = { outside: true, outsideNote: note } as const;
    const given = await refundAsManager(venue, tabId, paymentId, amount, more);
    expect(given, JSON.stringify(given.json)).toMatchObject({ status: 200 });
    return (given.json.refund as { id: string }).id;
  };
  const staffBill = async () => {
    const answer = await send(
      venue.app,
      venue.cookie,
      "GET",
      `/api/working-orders/${tabId}/payments`,
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    return JSON.stringify(answer.json);
  };
  const beforeSale = await takeCashContribution(venue, tabId, "5.00");
  const refundIds = [await refundOutside(beforeSale, "5.00")];
  expect((await cashPayment(venue, venue.cookie, tabId, "20.00")).status).toBe(200);
  const [paid] = await suite.db
    .select()
    .from(billPayments)
    .where(and(eq(billPayments.workingOrderId, tabId), ne(billPayments.id, beforeSale)));
  refundIds.push(await refundOutside(paid!.id, "3.00"));
  expect((await staffBill()).split(note)).toHaveLength(3);

  const page = await readBill(tabId, venue.zoneId);
  expect(page.history.payments).toMatchObject([
    { refunds: [{ method: "outside_waitron", appliedAmount: "5.00" }] },
    { refunds: [{ method: "outside_waitron", appliedAmount: "3.00" }] },
  ]);
  expect(JSON.stringify(page)).not.toContain(note);

  const printed = await suite.db.$count(printJobs);
  const saleId = await invoice.saleOf(venue, tabId);
  for (const id of refundIds) {
    const url = `/api/tender-refunds/${id}`;
    const read = await send(venue.app, venue.cookie, "GET", `${url}/receipt`);
    expect(read).toMatchObject({ status: 200, json: { refund: { id } } });
    expect(JSON.stringify(read.json)).not.toContain(note);
    expect((await send(venue.app, venue.cookie, "POST", `${url}/reprint`, {})).status).toBe(200);
  }
  const reprint = `/api/transactions/${saleId}/reprint`;
  expect((await send(venue.app, venue.cookie, "POST", reprint, {})).status).toBe(200);
  const jobs = (await suite.db.select().from(printJobs)).slice(printed);
  expect(jobs).toHaveLength(3);
  for (const job of jobs) {
    expect(decodeTicket(job.payload)).toMatch(/[35][.,]00/);
    expect(decodeTicket(job.payload) + JSON.stringify(job.reprintDocument)).not.toContain(note);
  }
});
