import { setImmediate as turn } from "node:timers/promises";
import {
  billReopenings,
  copiedBillAnswers,
  deferredClosures,
  unpaidDepartures,
  lineServiceCancellations,
  orderAmendments,
  orderDrafts,
  orderEvents,
  orderGroups,
  parties,
  sales,
  ticketItemMoves,
  withTransaction,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import {
  seedCashSale,
  seedKitchenStation,
  seedNode,
  seedPerson,
  seedVenue,
  seedWorkingOrder,
} from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { preparePersonalData } from "@waitron/module";
import { eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { BY_DAY_CLOSE, cancelledBy } from "./by-day-close.js";
import { personalDataServerParts } from "./personal-data-export-api.js";
import { reopenBills, setupReopenVenue } from "./testing/reopened-bill-venue.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const AT = "2026-11-21T19:00:00.000Z";
const LATER = "2026-11-21T19:10:00.000Z";
const empty = {
  orderEvents: [],
  groups: [],
  parties: [],
  dishMoves: [],
  amendments: [],
  cancellations: [],
  counterAllergyAnswers: [],
  parkedOrders: [],
  lateConfirmations: [],
  billReopenings: [],
  walkOuts: [],
  payLaterClosures: [],
  copiedBillAnswers: [],
};

async function buildFor(personId: string) {
  const parts = personalDataServerParts([], suite.db).filter(({ part }) =>
    part.files.includes("service-actions.json"),
  );
  return suite.db.withWriteLock(() =>
    preparePersonalData(suite.db, parts, {
      personId,
      language: "en",
      at: new Date(LATER),
      timeZone: "UTC",
    }),
  );
}

async function entries(personId: string) {
  const files = await (await buildFor(personId))();
  expect(files.map((file) => file.name)).toEqual(["service-actions.json"]);
  return JSON.parse(files[0]!.content as string);
}

it("exports the subject’s recorded service actions and only their roles", async () => {
  const { order, fromStation, toStation } = await withTransaction(suite.db, async (tx) => {
    await seedPerson(tx, { id: "ann", displayName: "Ann Canary" });
    await seedPerson(tx, { id: "bea", displayName: "Bea Canary" });
    await seedPerson(tx, { id: "clara", displayName: "Clara Canary" });
    await seedVenue(tx, { invoiceLocales: ["en"] });
    const nodeId = await seedNode(tx);
    const order = await seedWorkingOrder(tx, { orderNumber: 42, label: "Private bill name" });
    await tx
      .update(workingOrders)
      .set({ allergyAnswer: "none", allergyAnsweredAt: AT, allergyAnsweredBy: "ann" })
      .where(eq(workingOrders.id, order.id));
    const fromStation = await seedKitchenStation(tx, { name: "Private station A" });
    const toStation = await seedKitchenStation(tx, { name: "Private station B", isDefault: false });
    await tx.insert(parties).values({
      id: "automatic",
      openedByCustomer: true,
      state: "closed",
      openedAt: AT,
      closedAt: LATER,
      closedBy: "bea",
      closedAtDayClose: true,
    });
    await tx.insert(parties).values({
      id: "party",
      state: "closed",
      openedAt: AT,
      openedBy: "bea",
      closedAt: LATER,
      closedBy: "bea",
      name: "Private party",
      tableNames: ["Private table"],
      allergyAnswer: "allergies",
      allergyAnsweredBy: "ann",
      allergyAnsweredAt: LATER,
    });
    await tx.insert(orderGroups).values({
      id: "group",
      partyId: "party",
      position: 1,
      state: "fired",
      submittedBy: "ann",
      createdAt: AT,
      firedBy: "bea",
      firedAt: LATER,
    });
    await tx.insert(orderDrafts).values({ id: "draft", partyId: "party", ownerId: "clara" });
    await tx.insert(orderEvents).values([
      {
        id: "event-a",
        kind: "group.submitted",
        actorId: "ann",
        at: AT,
        partyId: "party",
        groupId: "group",
      },
      {
        kind: "draft.taken_over",
        actorId: "bea",
        fromPerson: "ann",
        toPerson: "bea",
        at: LATER,
        draftId: "draft",
        detail: { note: "Private draft note" },
      },
      {
        id: "event-b",
        kind: "dish.moved",
        actorId: "ann",
        at: AT,
        lineId: "prior-line",
        fromOrderId: "removed-bill",
        toOrderId: order.id,
      },
    ]);
    const line = {
      workingOrderId: order.id,
      name: "Private line name",
      descriptions: { en: "Private line name" },
      quantity: 1000,
      unitPriceGross: 600,
      lineTotal: 600,
    };
    await tx.insert(workingOrderLines).values([
      { ...line, id: "served-line", lineNo: 1, lateConfirmedBy: "bea", sentAt: AT },
      { ...line, id: "held-line", lineNo: 2, lateConfirmedBy: "ann" },
    ]);
    await tx.insert(ticketItemMoves).values({
      workingOrderLineId: "served-line",
      fromStationId: fromStation,
      toStationId: toStation,
      movedAt: LATER,
      movedByPersonId: "ann",
    });
    await tx.insert(orderAmendments).values({
      workingOrderId: order.id,
      sequenceNo: 1,
      kind: "order_placed",
      actorId: "ann",
      capturedBySource: "dashboard",
      capturedByNodeId: nodeId,
      eventAt: AT,
      eventOffsetMinutes: 0,
      entryHash: "A".repeat(64),
      isFirstEntry: true,
    });
    await tx.insert(lineServiceCancellations).values({
      lineId: "held-line",
      quantity: 1000,
      cancelledAt: AT,
      wasStarted: false,
      actorId: "ann",
    });
    await tx
      .update(lineServiceCancellations)
      .set({ cancelledAt: LATER, actorId: "bea" })
      .where(eq(lineServiceCancellations.lineId, "held-line"));
    return { order, fromStation, toStation };
  });

  const draft = {
    kind: "draft.taken_over",
    at: LATER,
    partyId: null,
    groupId: null,
    draftId: "draft",
    lineId: null,
    fromOrderId: null,
    toOrderId: null,
    fromOrderNumber: null,
    toOrderNumber: null,
  };
  expect(await entries("ann")).toEqual({
    ...empty,
    orderEvents: [
      {
        kind: "group.submitted",
        at: AT,
        partyId: "party",
        groupId: "group",
        draftId: null,
        lineId: null,
        fromOrderId: null,
        toOrderId: null,
        fromOrderNumber: null,
        toOrderNumber: null,
        yourPart: ["actor"],
      },
      {
        kind: "dish.moved",
        at: AT,
        partyId: null,
        groupId: null,
        draftId: null,
        lineId: "prior-line",
        fromOrderId: "removed-bill",
        toOrderId: order.id,
        fromOrderNumber: null,
        toOrderNumber: 42,
        yourPart: ["actor"],
      },
      { ...draft, yourPart: ["from"] },
    ],
    groups: [{ groupId: "group", action: "submitted", at: AT }],
    counterAllergyAnswers: [{ order: 42, at: AT }],
    parties: [{ partyId: "party", action: "answeredAllergyQuestion", at: LATER }],
    dishMoves: [
      {
        lineId: "served-line",
        order: 42,
        fromStationId: fromStation,
        toStationId: toStation,
        at: LATER,
      },
    ],
    amendments: [{ order: 42, kind: "order_placed", at: AT }],
    lateConfirmations: [{ lineId: "held-line", order: 42, sentAt: null }],
  });
  expect(await entries("bea")).toEqual({
    ...empty,
    orderEvents: [{ ...draft, yourPart: ["actor", "to"] }],
    groups: [{ groupId: "group", action: "fired", at: LATER }],
    parties: [
      { partyId: "party", action: "opened", at: AT },
      { partyId: "party", action: "closed", at: LATER },
    ],
    cancellations: [{ lineId: "held-line", order: 42, at: LATER }],
    lateConfirmations: [{ lineId: "served-line", order: 42, sentAt: AT }],
  });
  expect(await (await buildFor("clara"))()).toEqual([]);
});

it("reads later pages after a concurrent edit and leaves out rows above the captured boundary", async () => {
  await withTransaction(suite.db, async (tx) => {
    await seedPerson(tx, { id: "ann", displayName: "Ann" });
    await seedPerson(tx, { id: "bea", displayName: "Bea" });
    await tx.run(sql`
      with recursive history(n) as (select 1 union all select n + 1 from history where n < 302)
      insert into parties (id, opened_at, opened_by)
      select printf('party-%03d', n), ${AT}, case when n <= 100 then 'ann' else 'bea' end
      from history
    `);
  });

  const build = await buildFor("ann");
  const write = turn().then(() =>
    withTransaction(suite.db, async (tx) => {
      await tx
        .update(parties)
        .set({ state: "closed", closedBy: "ann", closedAt: LATER })
        .where(eq(parties.id, "party-302"));
      await tx.insert(parties).values({ id: "new-party", openedAt: LATER, openedBy: "ann" });
    }),
  );
  const [files] = await Promise.all([build(), write]);
  expect(files.map((file) => file.name)).toEqual(["service-actions.json"]);
  expect(JSON.parse(files[0]!.content as string)).toEqual({
    ...empty,
    parties: [
      ...Array.from({ length: 100 }, (_, index) => ({
        partyId: `party-${String(index + 1).padStart(3, "0")}`,
        action: "opened",
        at: AT,
      })),
      { partyId: "party-302", action: "closed", at: LATER },
    ],
  });
});

it("lists an order only for whoever parked it last", async () => {
  const db = suite.db;
  const ann = await seedPerson(db, { displayName: "Ann" });
  const bea = await seedPerson(db, { displayName: "Bea" });
  await seedVenue(db);
  const order = await seedWorkingOrder(db, { orderNumber: 41 });
  await db
    .update(workingOrders)
    .set({
      allergyAnsweredBy: ann,
      allergyAnswer: "none",
      allergyAnsweredAt: AT,
      parkedBy: ann,
      parkedAt: AT,
    })
    .where(eq(workingOrders.id, order.id));
  expect((await entries(ann)).parkedOrders).toEqual([{ order: 41, at: AT }]);
  await db
    .update(workingOrders)
    .set({ parkedBy: bea, parkedAt: LATER })
    .where(eq(workingOrders.id, order.id));
  expect(await entries(ann)).toEqual({ ...empty, counterAllergyAnswers: [{ order: 41, at: AT }] });
  expect(await entries(bea)).toEqual({ ...empty, parkedOrders: [{ order: 41, at: LATER }] });
});

it("keeps each reopening role separate, including a close by a different person", async () => {
  const venue = await setupReopenVenue(suite.db);
  const bills = reopenBills(() => venue);
  await bills.run((tx) => seedWorkingOrder(tx, { orderNumber: 40 }));
  const { billId } = await bills.taken("Toast");
  const sale = await bills.print(billId);
  const build = await buildFor("ann");
  const order = await bills.run(async (tx) => {
    for (const id of ["ann", "bea", "clara"]) await seedPerson(tx, { id, displayName: id });
    const [bill] = await tx.select().from(workingOrders).where(eq(workingOrders.id, billId));
    const [receipt] = await tx
      .select({ number: sales.invoiceNumber })
      .from(sales)
      .where(eq(sales.id, sale));
    expect(bill!.orderNumber).not.toBe(receipt!.number);
    const base = {
      workingOrderId: billId,
      reopenedVersionId: sale,
      statusBefore: "placed" as const,
      reopenedAt: AT,
    };
    await tx
      .insert(billReopenings)
      .values({ ...base, id: "first", reopenedBy: "ann", authorizedBy: "bea" });
    await tx
      .update(billReopenings)
      .set({ closedAt: LATER, closedBy: "clara", closedHow: "unchanged" })
      .where(eq(billReopenings.id, "first"));
    await tx
      .insert(billReopenings)
      .values({ ...base, id: "second", reopenedBy: "bea", authorizedBy: "bea", reopenedAt: LATER });
    await tx
      .update(billReopenings)
      .set({ closedAt: LATER, closedHow: "day_close" })
      .where(eq(billReopenings.id, "second"));
    await tx
      .insert(billReopenings)
      .values({ ...base, id: "third", reopenedBy: "clara", reopenedAt: LATER });
    return bill!.orderNumber;
  });
  const files = await build();
  expect(files.map((file) => file.name)).toEqual(["service-actions.json"]);
  expect(JSON.parse(files[0]!.content as string)).toEqual({
    ...empty,
    billReopenings: [{ order, action: "reopened", at: AT }],
  });
  expect((await entries("bea")).billReopenings).toEqual([
    { order, action: "authorized", at: AT },
    { order, action: "reopened", at: LATER },
    { order, action: "authorized", at: LATER },
  ]);
  expect((await entries("clara")).billReopenings).toEqual([
    { order, action: "closed", at: LATER },
    { order, action: "reopened", at: LATER },
  ]);
});

it("lists only the person's walk-out roles and copied answers", async () => {
  const build = await buildFor("ann");
  await withTransaction(suite.db, async (tx) => {
    for (const id of ["ann", "bea"]) await seedPerson(tx, { id, displayName: id });
    const { saleId } = await seedCashSale(tx);
    const { id: workingOrderId } = await seedWorkingOrder(tx, { orderNumber: 42 });
    await tx.insert(unpaidDepartures).values({
      workingOrderId,
      saleId,
      amount: 1000,
      reopenings: 0,
      reason: "private",
      recordedBy: "ann",
      authorizedBy: "bea",
      source: "dashboard",
      recordedAt: AT,
    });
    const copy = await seedWorkingOrder(tx, { orderNumber: 43 });
    await tx.insert(copiedBillAnswers).values([
      {
        workingOrderId: copy.id,
        billRevision: 1,
        answer: "paid_on_old_box",
        personId: "ann",
        oldInvoiceNumber: "Private-123",
        answeredAt: LATER,
      },
      ...Array.from({ length: 99 }, (_, i) => ({
        workingOrderId,
        billRevision: i + 3,
        answer: "sold_on_old_box" as const,
        saleId,
        answeredAt: AT,
      })),
      {
        workingOrderId: copy.id,
        billRevision: 2,
        answer: "normal",
        personId: "ann",
        answeredAt: AT,
      },
      { workingOrderId, billRevision: 2, answer: "sold_on_old_box", saleId, answeredAt: AT },
    ]);
  });
  const files = await build();
  expect(files.map((file) => file.name)).toEqual(["service-actions.json"]);
  expect(JSON.parse(files[0]!.content as string)).toEqual({
    ...empty,
    walkOuts: [{ order: 42, action: "recorded", at: AT }],
    copiedBillAnswers: [
      { order: 43, action: "answered", at: AT },
      { order: 43, action: "answered", at: LATER },
    ],
  });
  expect(await entries("bea")).toEqual({
    ...empty,
    walkOuts: [{ order: 42, action: "authorized", at: AT }],
  });
  expect(await (await buildFor("clara"))()).toEqual([]);
});

it("exports a person's own acts beside the day close's, which name nobody", async () => {
  const venue = await setupReopenVenue(suite.db);
  const bills = reopenBills(() => venue);
  const { billId } = await bills.taken("Toast");
  const saleId = await bills.print(billId);
  const order = await bills.run(async (tx) => {
    await seedPerson(tx, { id: "ana", displayName: "ana" });
    const reopening = {
      workingOrderId: billId,
      reopenedVersionId: saleId,
      statusBefore: "placed" as const,
      reopenedAt: AT,
    };
    const closed = { closedAt: LATER, closedHow: "day_close" as const };
    await tx.insert(billReopenings).values({ ...reopening, id: "first", reopenedBy: "ana" });
    await tx.update(billReopenings).set(closed).where(eq(billReopenings.id, "first"));
    await tx
      .insert(billReopenings)
      .values({ ...reopening, id: "second", reopenedBy: null, reopenedByClose: true });
    await tx.update(billReopenings).set(closed).where(eq(billReopenings.id, "second"));
    const [line] = await tx
      .select({ id: workingOrderLines.id })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId));
    await tx.insert(lineServiceCancellations).values({
      lineId: line!.id,
      quantity: 1000,
      cancelledAt: AT,
      wasStarted: false,
      ...cancelledBy(BY_DAY_CLOSE),
    });
    await tx.insert(unpaidDepartures).values({
      workingOrderId: billId,
      saleId,
      amount: 550,
      reopenings: 1,
      reason: "Closed at the end of the day",
      ...BY_DAY_CLOSE,
      recordedAt: AT,
    });
    const [bill] = await tx.select().from(workingOrders).where(eq(workingOrders.id, billId));
    return bill!.orderNumber;
  });
  expect(await entries("ana")).toEqual({
    ...empty,
    billReopenings: [{ order, action: "reopened", at: AT }],
  });
});

it("reports a pay-later close without the saved answer", async () => {
  const build = await buildFor("ann");
  await withTransaction(suite.db, async (tx) => {
    await seedPerson(tx, { id: "ann" });
    const { saleId, nodeId } = await seedCashSale(tx);
    const { id: workingOrderId } = await seedWorkingOrder(tx, { orderNumber: 44 });
    const details = { workingOrderId, saleId, closedAt: LATER, businessDay: "2026-11-21" };
    await tx.insert(deferredClosures).values({
      ...details,
      id: "close",
      actorId: "ann",
      source: "dashboard",
      nodeId,
      fingerprint: "private",
      result: {
        ...details,
        submissionId: "close",
        invoiceNumber: "R-1",
        classification: "deferred_payment",
        total: "10.00",
        currency: "EUR",
        party: { state: "not_applicable", blockers: [] },
      },
    });
  });
  const files = await build();
  expect(files.map((file) => file.name)).toEqual(["service-actions.json"]);
  expect(JSON.parse(files[0]!.content as string)).toEqual({
    ...empty,
    payLaterClosures: [{ order: 44, action: "closed", at: LATER }],
  });
  expect(await (await buildFor("bea"))()).toEqual([]);
});
