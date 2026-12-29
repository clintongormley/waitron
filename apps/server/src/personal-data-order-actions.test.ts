import { ALL_MODULES } from "@waitron/composition";
import { adjustments, CORE_MIGRATIONS } from "@waitron/db";
import { seedDevice, seedPerson, seedVenue, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { preparePersonalData } from "@waitron/module";
import { payments, PAYMENTS_MIGRATIONS } from "@waitron/payments";
import { paymentRefunds } from "@waitron/payments/src/schema/payment-refunds.js";
import { expect, it } from "vitest";
import { personalDataServerParts } from "./personal-data-export-api.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, PAYMENTS_MIGRATIONS] });
const AT = "2026-11-02T10:00:00.000Z";
const LATER = "2026-11-02T10:10:00.000Z";

async function prepare(personId: string, off?: string) {
  const parts = personalDataServerParts(
    ALL_MODULES.filter((m) => m.name !== off),
    suite.db,
  ).filter(({ part }) =>
    part.files.some((name) => ["payment-actions.json", "adjustment-credits.json"].includes(name)),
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

async function setup() {
  const db = suite.db;
  const ann = await seedPerson(db, { displayName: "Ann" });
  const bea = await seedPerson(db, { displayName: "Bea" });
  await seedVenue(db);
  const { id: workingOrderId } = await seedWorkingOrder(db, { orderNumber: 42 });
  return { db, ann, bea, workingOrderId };
}

it("keeps each person's payment roles separate", async () => {
  const { db, ann, bea, workingOrderId } = await setup();
  const { deviceId } = await seedDevice(db);
  const build = await prepare(ann, "adjustments");
  const base = {
    workingOrderId,
    deviceId,
    source: "device",
    provider: "stripe",
    state: "captured",
    amount: 1234,
    createdAt: AT,
  } as const;
  const between = "2026-11-02T10:05:00.000Z";
  const bookingId = crypto.randomUUID();
  const resolved = {
    ...base,
    resolvedBy: ann,
    resolvedAt: LATER,
    resolutionCancelledAtProvider: false,
  };
  await db.insert(payments).values([
    {
      ...resolved,
      id: "first",
      paymentRef: "private",
      requestedBy: ann,
      requestedAmount: 1500,
      resolutionOutcome: "captured",
      state: "partially_refunded",
    },
    {
      ...resolved,
      paymentRef: "failed",
      requestedBy: bea,
      resolutionOutcome: "failed",
      state: "failed",
      amount: 700,
      resolvedAt: AT,
    },
    { ...base, paymentRef: "other", requestedBy: ann, amount: 900, createdAt: LATER },
    { ...base, paymentRef: "automatic" },
    {
      ...resolved,
      id: "advance",
      workingOrderId: null,
      bookingId,
      bookingSubmissionId: crypto.randomUUID(),
      bookingDocument: {
        bookingDate: "2026-11-03",
        partySize: 2,
        tableId: null,
        invoice: { kind: "ticket" },
        delivery: { medium: "email", recipient: "guest@example.com" },
      },
      paymentRef: "private-advance",
      requestedBy: ann,
      createdAt: between,
      resolvedAt: between,
      resolutionOutcome: "captured",
      state: "partially_refunded",
    },
    {
      ...base,
      id: "colleague",
      paymentRef: "colleague",
      requestedBy: bea,
      state: "partially_refunded",
    },
  ]);
  await db.insert(paymentRefunds).values([
    {
      paymentId: "advance",
      authorizedBy: ann,
      state: "succeeded",
      amount: 400,
      createdAt: between,
    },
    {
      paymentId: "colleague",
      authorizedBy: ann,
      state: "succeeded",
      amount: 300,
      createdAt: LATER,
    },
    { paymentId: "first", authorizedBy: ann, state: "failed", amount: 200, createdAt: AT },
    { paymentId: "first", authorizedBy: bea, state: "failed", amount: 100, createdAt: AT },
  ]);
  const files = await build();
  expect(files.map((f) => f.name)).toEqual(["payment-actions.json"]);
  expect(JSON.parse(files[0]!.content as string)).toEqual({
    requests: [
      { order: 42, amount: "15.00", at: AT },
      { bookingId, amount: "12.34", at: between },
      { order: 42, amount: "9.00", at: LATER },
    ],
    resolutions: [
      { order: 42, amount: "7.00", at: AT, outcome: "failed" },
      { bookingId, amount: "12.34", at: between, outcome: "captured" },
      { order: 42, amount: "12.34", at: LATER, outcome: "captured" },
    ],
    refunds: [
      { order: 42, amount: "2.00", at: AT, state: "failed" },
      { bookingId, amount: "4.00", at: between, state: "succeeded" },
      { order: 42, amount: "3.00", at: LATER, state: "succeeded" },
    ],
  });
  expect(await (await prepare(ann, "payments"))()).toEqual([]);
  expect(await (await prepare("nobody"))()).toEqual([]);
});

it("keeps credit when the dish is gone", async () => {
  const { db, ann, bea, workingOrderId } = await setup();
  const build = await prepare(ann, "payments");
  await db.insert(adjustments).values({
    workingOrderId,
    createdAt: AT,
    lineId: "gone",
    lineName: "Private dish",
    lineQuantity: 1000,
    lineListUnitPrice: 1200,
    reasonId: "reason",
    reasonName: "Private",
    policySnapshot: {
      kind: "comp",
      actions: ["cancel"],
      maxPercentBp: null,
      maxAmount: null,
      maxBillComp: null,
      noteRequired: false,
    },
    splits: [],
    creditedTo: ann,
    requestedBy: bea,
    action: "cancel",
    quantity: 1000,
    stage: "fired",
    byGuest: true,
    beforeAmount: 900,
    afterAmount: 0,
    reduction: 900,
    nominalValue: 1200,
    chargeKept: false,
    preparationStarted: true,
  });
  const files = await build();
  expect(files.map((f) => f.name)).toEqual(["adjustment-credits.json"]);
  expect(JSON.parse(files[0]!.content as string)).toEqual({
    entries: [{ order: 42, listValue: "12.00", takenOff: "9.00", at: AT }],
  });
  expect(await (await prepare(bea))()).toEqual([]);
  expect(await (await prepare(ann, "adjustments"))()).toEqual([]);
});
