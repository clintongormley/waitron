import { parseSetMenuWireLines } from "./set-menu-wire-lines.js";
import { priceSetMenuDish, setMenuOnFullMenu } from "./testing/set-menu-bill-fixture.js";
import { expectClosedByButton, pressClose } from "./testing/exactly-paid-fixture.js";
import { approverToCheck } from "./adjustments-api.js";
import { getBillBalance } from "./bill-balance.js";
import { createAdjustmentReason } from "@waitron/adjustments";
import { REASONS } from "./testing/adjustment-venue.js";
import { withSentOrderOpen } from "./sent-order-open.js";
import { gateSeatOnStartClock } from "./start-clock-gate.js";
import { randomUUID } from "node:crypto";
import {
  products,
  printJobs,
  sales,
  ticketItems,
  withTransaction,
  workingOrders,
  workingOrderLines,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { updateProduct } from "@waitron/menu";
import { insertCapturedPayment } from "@waitron/payments";
import { decimal, workingOrderId } from "@waitron/shared";
import { setRoutingCell } from "@waitron/venue-service";
import { asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { expect, it } from "vitest";
import { VENUE_SERVICE } from "./modules.js";
import { readBillEditState } from "./bill-editing.js";
import {
  takeCashContribution,
  provisionBillVenue,
  seedHandOverBeforePayment,
  send,
  statusOf,
  type BillVenue,
} from "./testing/bill-venue.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { mountTillApi } from "./till-api.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { attachedPrinter } from "./testing/working-order.test-support.js";
import { offerProducts } from "./testing/zone-offers.js";
import { sendCounterRound } from "./working-order-counter.js";
import { parkOrder } from "./working-order-open.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

const deps = ({ db, backend, clock }: BillVenue) => ({
  db,
  backend,
  clock,
  admission: testTradingAdmission(),
});

async function sentOrder(paidWhen: "prepay" | "ticket_then_pay" = "ticket_then_pay", milk = false) {
  const venue = await provisionBillVenue(suite.db);
  const { zoneId, printerId } = await withTransaction(venue.db, async (tx) => {
    if (milk) {
      const [dish] = await tx
        .select({ id: products.id })
        .from(products)
        .where(eq(products.name, "Croquettes"));
      await updateProduct(tx, dish!.id, { allergens: { milk: {} } });
    }
    const { zoneId } = await offerProducts(tx, { zone: "counter", paidWhen });
    const { station, printerId } = await attachedPrinter(
      tx,
      { name: "Kitchen" },
      "Kitchen printer",
    );
    await setRoutingCell(
      tx,
      { row: { kind: "all" }, zoneId },
      {
        kind: "station",
        stationId: station.id,
      },
    );
    return { zoneId, printerId };
  });
  const id = randomUUID();
  await parkOrder(deps(venue), venue.cfg, {
    id,
    zoneId,
    operatorId: venue.operatorId,
    lines: ["Croquettes", "House salad"].map((name) => ({
      menuItemId: venue.offerFor(name),
      quantity: "1",
    })),
  });
  await placeOrder(deps(venue), venue.cfg, id, venue.operatorId);
  return { venue, id, printerId };
}

const orderLines = (venue: BillVenue, id: string) =>
  venue.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, id))
    .orderBy(asc(workingOrderLines.lineNo));

async function roundRequest(venue: BillVenue, id: string) {
  const placed = await readPlaced(venue, id);
  expect(placed.status).toBe(200);
  return {
    expectedEdit: null,
    revision: placed.json.revision as number,
    submissionId: randomUUID(),
    lines: [{ menuItemId: venue.offerFor("Croquettes"), quantity: "1" }],
  };
}

const postRound = (venue: BillVenue, id: string, body: unknown) =>
  send(venue.app, venue.cookie, "POST", `/api/working-orders/${id}/rounds`, body);
const readPlaced = (venue: BillVenue, id: string) =>
  send(venue.app, venue.cookie, "GET", `/api/working-orders/${id}/placed`);

it("warns the kitchen once for outstanding Croquettes when the second round first declares milk", async () => {
  const { venue, id } = await sentOrder("ticket_then_pay", true);
  const [dish] = await orderLines(venue, id);
  const [ticket] = await venue.db
    .select()
    .from(ticketItems)
    .where(eq(ticketItems.workingOrderLineId, dish!.id));
  const body = {
    ...(await roundRequest(venue, id)),
    allergy: {
      party: { answer: "allergies", guests: [{ who: "May", allergens: { milk: {} }, note: null }] },
      ticks: [],
    },
  };
  const response = await postRound(venue, id, body);
  expect(response.status).toBe(200);
  expect(await postRound(venue, id, body)).toEqual(response);
  const notices = await withTransaction(venue.db, (tx) =>
    VENUE_SERVICE.listStationNotices(tx, ticket!.stationId),
  );
  expect(notices.filter((n) => n.kind === "allergy_changed")).toMatchObject([
    {
      lineName: "CROQ",
      quantity: "1.000",
      allergyBlock: { forTable: false, guests: [{ who: "May", clashes: { milk: {} } }] },
    },
  ]);
});
it("assigns the first allergy answer before firing a later round and matches it on retry", async () => {
  const { venue, id } = await sentOrder();
  const guest = { who: "Window guest", allergens: { milk: {} }, note: "Separate pan" };
  const ticks = [{ line: { kind: "submitted", groupIndex: 0, lineIndex: 0 }, guestIndex: 0 }];
  const request = {
    ...(await roundRequest(venue, id)),
    allergy: { party: { answer: "allergies", guests: [guest] }, ticks },
  };
  const first = await postRound(venue, id, request);
  expect(first.status).toBe(200);
  expect(await postRound(venue, id, request)).toEqual(first);
  const added = (await orderLines(venue, id))[2]!;
  const [ticket] = await venue.db
    .select()
    .from(ticketItems)
    .where(eq(ticketItems.workingOrderLineId, added.id));
  const copies = await withTransaction(venue.db, (tx) =>
    VENUE_SERVICE.readTicketAllergies(tx, [ticket!.id]),
  );
  expect(copies.get(ticket!.id)?.originalBlock).toMatchObject(guest);
  expect(await postRound(venue, id, { ...request, allergy: { ticks: [] } })).toMatchObject({
    status: 409,
    json: { code: "submission.id_reused" },
  });
  const next = await roundRequest(venue, id);
  next.lines.push({ menuItemId: venue.offerFor("House salad"), quantity: "2" });
  expect(
    await postRound(venue, id, {
      ...next,
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
    }),
  ).toMatchObject({
    json: { code: "allergy.invalid" },
  });
  const secondDish = [{ line: { kind: "submitted", groupIndex: 0, lineIndex: 1 }, guestIndex: 0 }];
  expect((await postRound(venue, id, { ...next, allergy: { ticks: secondDish } })).status).toBe(
    200,
  );
  const snapshot = await withTransaction(venue.db, (tx) =>
    VENUE_SERVICE.readPartyAllergy(tx, { orderId: id }),
  );
  expect(snapshot.ticks).toHaveLength(3);
  expect(snapshot.ticks.map((tick) => tick.workingLineId).sort()).toEqual(
    (await orderLines(venue, id))
      .filter((_, index) => index === 2 || index >= 4)
      .map((line) => line.id)
      .sort(),
  );
});

it("names an unnamed order with the added round and replays only the same name", async () => {
  const { venue, id } = await sentOrder();
  const request = { ...(await roundRequest(venue, id)), label: "  Alex  " };
  const first = await postRound(venue, id, request);
  expect(first.status).toBe(200);
  expect(await postRound(venue, id, request)).toEqual(first);
  expect(
    await venue.db
      .select({ label: workingOrders.label, billName: workingOrders.billName })
      .from(workingOrders)
      .where(eq(workingOrders.id, id)),
  ).toEqual([{ label: "Alex", billName: "Alex" }]);
  expect(await postRound(venue, id, { ...request, label: "Sam" })).toMatchObject({
    status: 409,
    json: { code: "submission.id_reused" },
  });
  expect(await orderLines(venue, id)).toHaveLength(3);
});

it("sends the added dish once after Pay for items, keeping the paid and sent dishes", async () => {
  const { venue, id, printerId } = await sentOrder();
  const [original, salad] = await orderLines(venue, id);
  const paid = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${id}/item-payments`,
    {
      submissionId: randomUUID(),
      picks: [{ lineId: salad!.id }],
      method: "cash",
      expectedEdits: [await withTransaction(venue.db, (tx) => readBillEditState(tx, id))],
      tendered: "12.00",
      applied: "12.00",
      tip: "0.00",
    },
  );
  expect(paid).toMatchObject({ status: 200, json: { payment: { outcome: "received" } } });
  const paidId = paid.json.billId as string;
  const paidLines = await orderLines(venue, paidId);
  const invoices = () => venue.db.select().from(sales).where(eq(sales.workingOrderId, paidId));
  const paidInvoices = await invoices();
  expect(paidLines.map(({ name }) => name)).toEqual(["House salad"]);
  expect(paidInvoices).toHaveLength(1);
  const tickets = () => venue.db.select().from(ticketItems);
  const before = await tickets();
  expect(before).toHaveLength(2);
  const printQueue = () =>
    venue.db.select({ id: printJobs.id }).from(printJobs).where(eq(printJobs.printerId, printerId));
  const queued = await printQueue();
  expect(queued).toHaveLength(1);

  const request = await roundRequest(venue, id);
  const first = await postRound(venue, id, request);
  expect(first).toMatchObject({
    status: 200,
    json: { id, status: "placed", revision: request.revision + 1 },
  });
  expect(await postRound(venue, id, request)).toEqual(first);
  expect(
    await postRound(venue, id, { ...request, lines: [{ ...request.lines[0]!, quantity: "2" }] }),
  ).toMatchObject({ status: 409, json: { code: "submission.id_reused" } });
  expect(await postRound(venue, id, { ...request, submissionId: randomUUID() })).toMatchObject({
    status: 409,
    json: { code: "working_order.out_of_date" },
  });
  const [kept, added] = await orderLines(venue, id);
  expect(kept).toEqual(original);
  expect(added).toMatchObject({ name: "Croquettes", quantity: 1000, sentAt: expect.any(String) });
  expect((await tickets()).filter((item) => item.workingOrderLineId !== added!.id)).toEqual(before);
  expect((await tickets()).filter((item) => item.workingOrderLineId === added!.id)).toEqual([
    expect.objectContaining({ firedAt: expect.any(String), quantity: 1000 }),
  ]);
  expect(
    (await printQueue()).filter(({ id }) => !queued.some((job) => job.id === id)),
  ).toHaveLength(1);
  expect(await readPlaced(venue, id)).toMatchObject({ status: 200, json: { canAddRound: true } });
  const waiting = await send(venue.app, venue.cookie, "GET", "/api/orders/counter-waiting");
  expect(waiting.status).toBe(200);
  expect(waiting.json).toContainEqual(
    expect.objectContaining({ id, status: "placed", total: "20.00" }),
  );
  expect(await orderLines(venue, paidId)).toEqual(paidLines);
  expect(await invoices()).toEqual(paidInvoices);
});

it.each([
  [
    "an issued receipt",
    "meal_end.already_issued",
    (venue, id) => issueOrderInvoice(deps(venue), venue.cfg, id, venue.operatorId),
  ],
  [
    "dishes handed over",
    "working_order.already_collected",
    async (venue, id) => {
      await seedHandOverBeforePayment(venue, id);
    },
  ],
  [
    "an unanswered copy",
    "copied_bill.unanswered",
    async (venue, id) => {
      await venue.db
        .update(workingOrders)
        .set({ beforeRestore: true })
        .where(eq(workingOrders.id, id));
    },
  ],
] satisfies [string, string, (venue: BillVenue, id: string) => Promise<void>][])(
  "does not add a round or cancel a dish on an order with %s",
  async (_, code, prepare) => {
    const { venue, id } = await sentOrder();
    const { cancel, lineId } = await sentCancellation(venue, id);
    await prepare(venue, id);
    const refused = { status: 409, json: { code: "working_order.not_open" } };
    expect(
      await send(
        venue.app,
        venue.cookie,
        "GET",
        `/api/working-orders/${id}/lines/${lineId}/cancellation`,
      ),
    ).toMatchObject(refused);
    expect(await cancel()).toMatchObject(refused);
    const placed = await readPlaced(venue, id);
    expect(placed.status).toBe(200);
    expect(placed.json).not.toHaveProperty("canAddRound");
    const before = await orderLines(venue, id);
    expect(await postRound(venue, id, await roundRequest(venue, id))).toMatchObject({
      status: 409,
      json: { code, params: { workingOrderId: id } },
    });
    expect(await orderLines(venue, id)).toEqual(before);
  },
);

it("accepts another round after sending unpaid at a pay-first counter", async () => {
  const { venue, id } = await sentOrder("prepay");
  expect((await readPlaced(venue, id)).json.canAddRound).toBe(true);
  const added = await postRound(venue, id, await roundRequest(venue, id));
  expect(added.status).toBe(200);
  expect(await orderLines(venue, id)).toHaveLength(3);
});

it.each([
  ["prepay", "bill.pay_before_send"],
  [null, "bill.pay_before_send"],
  ["issued receipt", "meal_end.already_issued"],
])("keeps a placed pay-first Counter order (%s) out of the round flow", async (mode, code) => {
  const { venue, id } = await sentOrder("prepay");
  if (mode === "prepay") {
    await venue.db
      .update(workingOrders)
      .set({ serviceMode: "prepay" })
      .where(eq(workingOrders.id, id));
  }
  if (mode === null) {
    await venue.db
      .update(workingOrders)
      .set({ zoneId: null, departmentId: null, serviceMode: null })
      .where(eq(workingOrders.id, id));
  }
  if (mode === "issued receipt")
    await issueOrderInvoice(deps(venue), venue.cfg, id, venue.operatorId);
  const placed = await readPlaced(venue, id);
  expect(placed.status).toBe(200);
  expect(placed.json).not.toHaveProperty("canAddRound");
  expect(await postRound(venue, id, await roundRequest(venue, id))).toMatchObject({
    status: 409,
    json: { code },
  });
});

it("refuses a round when the box must restart before trading", async () => {
  const { venue, id } = await sentOrder();
  const admission = testTradingAdmission();
  admission.requireRestart();
  const app = new Hono();
  mountTillApi(
    app,
    {
      ...deps(venue),
      admission,
      cfg: venue.cfg,
      venueLocale: venue.cfg.locale,
      secureCookies: false,
    },
    () => {},
  );
  expect(
    await send(
      app,
      venue.cookie,
      "POST",
      `/api/working-orders/${id}/rounds`,
      await roundRequest(venue, id),
    ),
  ).toMatchObject({
    status: 409,
    json: { code: "venue.time_zone_not_ready", params: { reason: "restart_required" } },
  });
});

it.each(["source", "split"] as const)(
  "refuses an unfinished card payment on the %s bill",
  async (on) => {
    const { venue, id } = await sentOrder();
    let pendingId: string = id;
    if (on === "split") {
      const [, salad] = await orderLines(venue, id);
      venue.card.stallNextCollect();
      const paid = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${id}/item-payments`,
        {
          submissionId: randomUUID(),
          picks: [{ lineId: salad!.id }],
          method: "card",
          entry: "reader",
          expectedEdits: [await withTransaction(venue.db, (tx) => readBillEditState(tx, id))],
          applied: "12.00",
          tip: "0.00",
        },
      );
      expect(paid).toMatchObject({ status: 200, json: { payment: { outcome: "timeout" } } });
      pendingId = paid.json.billId as string;
      expect(pendingId).not.toBe(id);
    } else {
      await withTransaction(venue.db, (tx) =>
        insertCapturedPayment(tx, {
          origin: venue.cfg.origin,
          nodeId: venue.cfg.nodeId,
          workingOrderId: workingOrderId(id),
          provider: "fake",
          paymentRef: randomUUID(),
          amount: decimal("22.00"),
          settledAt: venue.clock.now().instant,
        }),
      );
    }
    expect(await postRound(venue, id, await roundRequest(venue, id))).toMatchObject({
      status: 409,
      json: { code: "order.payment_in_flight", params: { workingOrderId: pendingId } },
    });
    const { cancel } = await sentCancellation(venue, id);
    expect(await cancel()).toMatchObject({
      status: 409,
      json: { code: "order.payment_in_flight", params: { workingOrderId: pendingId } },
    });
  },
);

it("saves only additions, protecting sent lines and matching the action on retry", async () => {
  const { venue, id } = await sentOrder();
  const original = await orderLines(venue, id);
  const tickets = () => venue.db.select().from(ticketItems);
  const before = await tickets();
  const save = { ...(await roundRequest(venue, id)), saveOnly: true };
  const saved = await postRound(venue, id, save);
  expect(saved).toMatchObject({
    status: 200,
    json: { status: "placed", revision: save.revision + 1 },
  });
  expect(await tickets()).toEqual(before);
  expect(await postRound(venue, id, save)).toEqual(saved);
  expect(await postRound(venue, id, { ...save, saveOnly: false })).toMatchObject({
    json: { code: "submission.id_reused" },
  });
  expect((await postRound(venue, id, { ...save, submissionId: randomUUID() })).status).toBe(409);
  const next = await roundRequest(venue, id);
  const added = (await orderLines(venue, id))[2]!;
  expect(added.sentAt).toBeNull();
  const stored = (workingOrderLineId: string) => ({ ...next.lines[0], workingOrderLineId });
  for (const lines of [
    [stored(original[0]!.id)],
    [stored(randomUUID())],
    [stored(added.id), stored(added.id)],
  ]) {
    expect(await postRound(venue, id, { ...next, lines, saveOnly: true })).toMatchObject({
      json: { code: "management.request_invalid" },
    });
  }
  expect((await postRound(venue, id, { ...next, saveOnly: "true" })).status).toBe(400);
  expect((await postRound(venue, id, { ...next, lines: [], saveOnly: true })).status).toBe(200);
  expect(await orderLines(venue, id)).toEqual(original);
  expect(await tickets()).toEqual(before);
});

it("sends saved and fresh additions together once, keeping the saved dish id", async () => {
  const { venue, id } = await sentOrder();
  const save = { ...(await roundRequest(venue, id)), saveOnly: true };
  expect((await postRound(venue, id, save)).status).toBe(200);
  const saved = await orderLines(venue, id);
  const added = saved[2]!;
  const next = await roundRequest(venue, id);
  expect(await postRound(venue, id, next)).toMatchObject({
    status: 400,
    json: { code: "management.request_invalid" },
  });
  expect(await orderLines(venue, id)).toEqual(saved);
  const body = {
    saveOnly: false,
    ...next,
    lines: [
      { ...next.lines[0], workingOrderLineId: added.id, note: "No salt" },
      { menuItemId: venue.offerFor("House salad"), quantity: "1" },
    ],
  };
  const holds = () => true;
  const waiting = venue.appWith({
    backend: gateSeatOnStartClock(venue.backend, holds),
    clockUnconfirmed: holds,
  });
  const sent = await send(waiting, venue.cookie, "POST", `/api/working-orders/${id}/rounds`, body);
  expect(sent).toMatchObject({ status: 200, json: { revision: next.revision + 1 } });
  expect(await postRound(venue, id, body)).toEqual(sent);
  const rows = await orderLines(venue, id);
  expect(rows.slice(2)).toMatchObject([
    { id: added.id, sentAt: expect.any(String), note: "No salt" },
    { name: "House salad", sentAt: expect.any(String) },
  ]);
  expect(await venue.db.select().from(ticketItems)).toHaveLength(4);
});

it("sends only the new order to the kitchen and keeps parked portions at their saved prices", async () => {
  const { venue, id } = await sentOrder();
  const save = await roundRequest(venue, id);
  expect(
    (
      await postRound(venue, id, {
        ...save,
        saveOnly: true,
        lines: [{ ...save.lines[0], quantity: "2" }],
      })
    ).status,
  ).toBe(200);
  const saved = await orderLines(venue, id);
  expect(saved.slice(2).map((row) => row.sentAt)).toEqual([null, null]);
  const next = await roundRequest(venue, id);
  const lines = [{ menuItemId: venue.offerFor("House salad"), quantity: "1" }];
  const add = () =>
    withTransaction(venue.db, (tx) =>
      sendCounterRound(
        tx,
        deps(venue),
        venue.cfg,
        id,
        {
          ...next,
          lines,
          operatorId: venue.operatorId,
          saveOnly: false,
          appendOnly: true,
          customItemConfirmation: { confirm: async () => null },
        },
        { lines, lateSend: undefined, customItemApprover: undefined },
      ),
    );
  const result = await add();
  expect(await add()).toEqual(result);
  const rows = await orderLines(venue, id);
  expect(rows.slice(0, saved.length)).toEqual(saved);
  expect(rows.slice(saved.length)).toMatchObject([
    { name: "House salad", sentAt: expect.any(String) },
  ]);
  const tickets = await venue.db.select().from(ticketItems);
  expect(tickets.map((item) => item.workingOrderLineId).sort()).toEqual(
    [saved[0]!.id, saved[1]!.id, rows.at(-1)!.id].sort(),
  );
});

it.each(["answered", "unanswered", "invoice", "dining", "editor", "paid"])(
  "checks the named order before moving a parked allergy (%s)",
  async (choice) => {
    const answered = choice === "answered";
    const { venue, id } = await sentOrder();
    if (answered) {
      const first = await postRound(venue, id, {
        ...(await roundRequest(venue, id)),
        allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      });
      expect(first.status).toBe(200);
    }
    if (choice === "paid") {
      await takeCashContribution(venue, id, "21.00");
      const salad = (await orderLines(venue, id))[1]!;
      await withTransaction(venue.db, (tx) =>
        withSentOrderOpen(tx, id, async () =>
          tx
            .update(workingOrderLines)
            .set({ unitPriceGross: 100 })
            .where(eq(workingOrderLines.id, salad.id)),
        ),
      );
    }
    const next = await roundRequest(venue, id);
    const park = randomUUID();
    const allergy = {
      party: {
        answer: "allergies" as const,
        guests: [{ who: "May", allergens: { milk: {} }, note: null }],
      },
      ticks: [{ line: { kind: "submitted" as const, groupIndex: 0, lineIndex: 0 }, guestIndex: 0 }],
    };
    const [target] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, id));
    await parkOrder(deps(venue), venue.cfg, {
      id: park,
      operatorId: venue.operatorId,
      zoneId: target!.zoneId!,
      unplaced: true,
      lines: next.lines,
      allergy,
    });
    const read = (orderId: string) =>
      withTransaction(venue.db, (tx) => VENUE_SERVICE.readPartyAllergy(tx, { orderId }));
    expect(await read(park)).toMatchObject({
      answer: "allergies",
      ticks: [{ guestId: expect.any(String) }],
    });
    expect(await read(id)).toMatchObject({ answer: answered ? "none" : null });
    if (choice === "invoice" || choice === "dining")
      await venue.db
        .update(workingOrders)
        .set(
          choice === "invoice"
            ? {
                invoiceType: "F1",
                recipientTaxId: "B12345674",
                recipientLegalName: "Lunch Ltd",
                recipientAddress: "2 Main Street",
                recipientCountryCode: "ES",
              }
            : { dining: "takeaway" },
        )
        .where(eq(workingOrders.id, park));
    if (choice !== "unanswered" && choice !== "paid" && choice !== "dining")
      await venue.db
        .update(workingOrders)
        .set({ editorId: venue.adminId })
        .where(eq(workingOrders.id, id));
    const snapshot = async (orderId: string) => ({
      order: (await venue.db.select().from(workingOrders).where(eq(workingOrders.id, orderId)))[0]!,
      lines: await orderLines(venue, orderId),
      allergy: await read(orderId),
      edit: await withTransaction(venue.db, (tx) => readBillEditState(tx, orderId)),
    });
    if (choice === "unanswered")
      await venue.db
        .update(workingOrders)
        .set({ receiptLocale: "en-GB" })
        .where(eq(workingOrders.id, park));
    const source = await snapshot(park);
    const destination = await snapshot(id);
    if (answered) expect(destination.edit.editorId).not.toBe(venue.operatorId);
    const dish = source.lines[0]!;
    let menuVersionId = dish.menuVersionId;
    const move = (targetRevision: number) =>
      send(venue.app, venue.cookie, "POST", `/api/bills/${park}/move`, {
        partyId: null,
        to: { counter: { zoneId: target!.zoneId } },
        expectedEdits: [source.edit, destination.edit].sort((a, b) =>
          a.billId.localeCompare(b.billId),
        ),
        placement: {
          revision: source.order.revision,
          targetBillId: id,
          targetRevision,
          guestCount: null,
          lines: next.lines.map((line) => ({ ...line, menuVersionId })),
        },
      });
    expect(await move(next.revision + 1)).toMatchObject({
      status: 409,
      json: { code: "working_order.out_of_date" },
    });
    expect(await snapshot(park)).toEqual(source);
    expect(await snapshot(id)).toEqual(destination);
    if (choice === "unanswered") {
      expect(dish.unitPriceGross).toBe(1000);
      const current = await withTransaction(venue.db, async (tx) => {
        const { menus } = await VENUE_SERVICE.listZoneOffers(tx, target!.zoneId!);
        const menu = menus.find((entry) => entry.versionId === menuVersionId)!;
        await updateProduct(tx, dish.productId!, { unitPrice: "17.00" });
        return publishWorkingMenu(tx, menu.id);
      });
      expect(await move(next.revision)).toMatchObject({
        status: 409,
        json: { code: "menu.version_changed" },
      });
      expect(await snapshot(park)).toEqual(source);
      expect(await snapshot(id)).toEqual(destination);
      menuVersionId = current;
    }
    const result = await move(next.revision);
    if (choice === "dining") {
      expect(result).toMatchObject({ status: 200, json: { billId: id } });
      expect((await snapshot(id)).order.dining).toBe(destination.order.dining);
      expect((await snapshot(park)).order.status).toBe("abandoned");
      return;
    }
    if (choice === "paid") {
      const button = await expectClosedByButton(venue, venue.cookie, id, result, "placed");
      expect(result.json).toMatchObject({ billId: id });
      expect((await snapshot(park)).order.status).toBe("abandoned");
      const [, , added] = await orderLines(venue, id);
      expect(await read(id)).toMatchObject({
        answer: "allergies",
        guests: [{ who: "May", allergens: { milk: {} } }],
        ticks: [{ workingLineId: added!.id }],
      });
      const issued = await venue.db.select().from(sales).where(eq(sales.workingOrderId, id));
      expect(issued).toHaveLength(1);
      expect(button.json).toMatchObject({
        invoice: {
          issuedAt: issued[0]!.issuedAt,
          invoiceNumber: `A/${issued[0]!.invoiceNumber}`,
          total: "21.00",
        },
      });
      return;
    }
    if (choice === "unanswered") {
      expect(result).toMatchObject({ status: 200, json: { billId: id, partyId: null } });
      expect((await snapshot(park)).order.status).toBe("abandoned");
      expect((await snapshot(id)).order.receiptLocale).toBe("en-GB");
      const added = (await orderLines(venue, id)).slice(2);
      expect(added).toMatchObject([
        { name: "Croquettes", sentAt: expect.any(String), unitPriceGross: 1700, menuVersionId },
      ]);
      expect(await read(id)).toMatchObject({
        answer: "allergies",
        guests: [{ who: "May", allergens: { milk: {} } }],
        ticks: [{ workingLineId: added[0]!.id }],
      });
      return;
    }
    expect(result).toMatchObject({
      status: 409,
      json: {
        code:
          choice === "invoice"
            ? "bill.merge_invoice_choice_required"
            : answered
              ? "bill.allergy_answered"
              : "draft.taken_over",
      },
    });
    expect(await snapshot(park)).toEqual(source);
    expect(await snapshot(id)).toEqual(destination);
  },
);

async function sentCancellation(venue: BillVenue, id: string) {
  const [dish] = await orderLines(venue, id);
  const base = `/api/working-orders/${id}/lines/${dish!.id}`;
  const read = await send(venue.app, venue.cookie, "GET", base + "/cancellation");
  expect(read).toMatchObject({ status: 200, json: { context: { billStatus: "placed" } } });
  const body = {
    submissionId: randomUUID(),
    expectedEdit: null,
    quantity: "1",
    outcome: "remove_charge",
    expectedBillRevision: read.json.billRevision as number,
    expectedContext: read.json.context,
  };
  return {
    body,
    lineId: dish!.id,
    cancel: (more: Record<string, unknown> = {}) =>
      send(venue.app, venue.cookie, "POST", base + "/cancel-item", { ...body, ...more }),
  };
}

it("cancels each sent dish once and closes the empty unpaid order without a receipt", async () => {
  const { venue, id, printerId } = await sentOrder();
  const { cancel } = await sentCancellation(venue, id);
  const jobs = () => venue.db.select().from(printJobs).where(eq(printJobs.printerId, printerId));
  const before = await jobs();
  const first = await cancel();
  expect(first).toMatchObject({ status: 200 });
  expect(await cancel()).toEqual(first);
  expect(await jobs()).toHaveLength(before.length + 1);
  expect((await orderLines(venue, id)).map((row) => row.name)).toEqual(["House salad"]);
  expect(await (await sentCancellation(venue, id)).cancel()).toMatchObject({ status: 200 });
  expect(await orderLines(venue, id)).toEqual([]);
  expect(await statusOf(venue, id)).toBe("abandoned");
  expect(await readPlaced(venue, id)).toMatchObject({
    status: 404,
    json: { code: "working_order.not_found" },
  });
  expect(await venue.db.select().from(sales)).toEqual([]);
});

it.each(["remove_charge", "keep_charge"])(
  "started Counter dish: %s advances the revision",
  async (outcome) => {
    const { venue, id } = await sentOrder();
    const { cancel, body, lineId } = await sentCancellation(venue, id);
    const reason = await withTransaction(venue.db, (tx) =>
      createAdjustmentReason(tx, REASONS.houseVoid),
    );
    if (outcome === "remove_charge") {
      const pin = { personId: venue.adminId, pin: "1234" };
      expect(
        await approverToCheck(
          venue.db,
          {
            orderId: id,
            expectedEdit: null,
            expectedRevision: body.expectedBillRevision,
            lineId,
            action: "cancel",
            quantity: "1",
            reasonId: reason.id,
            note: null,
            operatorId: venue.operatorId,
          },
          pin,
          "en-GB",
        ),
      ).toBe(pin);
      const preview = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${id}/adjustments/preview`,
        {
          expectedEdit: null,
          expectedRevision: body.expectedBillRevision,
          lineId,
          action: "cancel",
          quantity: "1",
          reasonId: reason.id,
        },
      );
      expect(preview).toMatchObject({
        status: 200,
        json: { billTotal: { before: "22.00", after: "12.00" } },
      });
    }
    const started = { outcome, preparationStarted: true, reasonId: reason.id };
    if (outcome === "remove_charge")
      expect(await cancel(started)).toMatchObject({
        status: 403,
        json: { code: "adjustment.approval_required" },
      });
    const result = await cancel({
      ...started,
      ...(outcome === "remove_charge"
        ? { approver: { personId: venue.adminId, pin: "1234" } }
        : {}),
    });
    expect(result).toMatchObject({
      status: 200,
      json: { revision: body.expectedBillRevision + 1 },
    });
    expect((await orderLines(venue, id)).map((row) => row.name)).toEqual(
      outcome === "keep_charge" ? ["Croquettes", "House salad"] : ["House salad"],
    );
  },
);

it.each(["12.00", "13.00"])(
  "part payment of %s leaves the order open once a cancel leaves it covered, and only exact cover closes",
  async (amount) => {
    const { venue, id } = await sentOrder();
    await takeCashContribution(venue, id, amount);
    const { cancel } = await sentCancellation(venue, id);
    const result = await cancel();
    const receipts = () => venue.db.select().from(sales).where(eq(sales.workingOrderId, id));
    expect(await receipts()).toHaveLength(0);
    if (amount === "12.00") {
      await expectClosedByButton(venue, venue.cookie, id, result, "placed");
      expect(await receipts()).toMatchObject([{ total: 1200 }]);
    } else {
      expect(result).toMatchObject({ status: 200 });
      expect(await getBillBalance(venue, id, { now: null })).toMatchObject({
        total: "12.00",
        overpaid: "1.00",
      });
      expect((await pressClose(venue, venue.cookie, id)).status).toBe(400);
      expect(await receipts()).toHaveLength(0);
    }
  },
);

it("adds lunch to Sam once and keeps the bill’s copy for another round", async () => {
  const { venue, id } = await sentOrder();
  const [target] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, id));
  const zoneId = target!.zoneId!;
  const copy = await withTransaction(venue.db, async (tx) => {
    const { offers } = await VENUE_SERVICE.listZoneOffers(tx, zoneId);
    const dish = offers.find((offer) => offer.id === venue.offerFor("Croquettes"))!;
    return setMenuOnFullMenu(tx, dish.menuId, dish.productId, "Lunch", "4.00");
  });
  const lines = [
    {
      menuItemId: copy.menuItemId,
      menuVersionId: copy.versionId,
      setMenuId: copy.menuId,
      quantity: "1",
    },
  ];
  const park = randomUUID();
  await parkOrder(deps(venue), venue.cfg, {
    id: park,
    operatorId: venue.operatorId,
    zoneId,
    unplaced: true,
    lines: parseSetMenuWireLines(lines),
  });
  const first = await postRound(venue, id, { ...(await roundRequest(venue, id)), lines });
  expect(first.status).toBe(200);
  const targetRevision = (await roundRequest(venue, id)).revision;
  const newer = await withTransaction(venue.db, (tx) =>
    priceSetMenuDish(tx, copy, { aLaCarte: 1100, supplementCents: 100 }),
  );
  expect(newer).not.toBe(copy.versionId);
  const [source] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, park));
  const edits = await withTransaction(venue.db, async (tx) => [
    await readBillEditState(tx, park),
    await readBillEditState(tx, id),
  ]);
  const move = (menuVersionId: string) =>
    send(venue.app, venue.cookie, "POST", `/api/bills/${park}/move`, {
      partyId: null,
      to: { counter: { zoneId } },
      expectedEdits: edits.sort((a, b) => a.billId.localeCompare(b.billId)),
      placement: {
        revision: source!.revision,
        targetBillId: id,
        targetRevision,
        guestCount: null,
        lines: [{ ...lines[0], menuVersionId }],
      },
    });
  const before = await orderLines(venue, id);
  const parked = await orderLines(venue, park);
  expect(await move(newer)).toMatchObject({ status: 409, json: { code: "menu.version_changed" } });
  expect(await orderLines(venue, id)).toEqual(before);
  expect(await orderLines(venue, park)).toEqual(parked);
  expect(await move(copy.versionId)).toMatchObject({ status: 200, json: { billId: id } });
  const added = await orderLines(venue, id);
  expect(added.filter((row) => row.setMenuRole === "set_menu")).toHaveLength(2);
  expect(
    added.filter((row) => row.setMenuId === copy.menuId && row.setMenuRole !== "set_menu"),
  ).toHaveLength(2);
  expect(await orderLines(venue, park)).toEqual([]);
  const tickets = await venue.db.select().from(ticketItems);
  expect(tickets).toHaveLength(4);
  await move(copy.versionId);
  expect(await orderLines(venue, id)).toEqual(added);
  expect(await venue.db.select().from(ticketItems)).toEqual(tickets);
});
