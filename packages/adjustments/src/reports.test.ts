import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  adjustmentLines,
  CORE_MIGRATIONS,
  persons,
  settings,
  withTransaction,
  workingOrderLines,
  workingOrders,
  type AdjustmentStage,
  type Database,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedPerson, seedVenue, seedWorkingOrder } from "@waitron/db/testing/seed.js";

import {
  addDecimal,
  centsToDecimal,
  decimal,
  decimalToCents,
  grossOf,
  stringToThousandths,
  subtractDecimal,
} from "@waitron/shared";
import { policySnapshotOf, type AdjustmentReason } from "./policy.js";
import type { AdjustmentAction } from "@waitron/shared";
import { endAdjustment } from "./endings.js";
import { recordAdjustment } from "./record.js";
import { linkRefundToCancels } from "./refund-links.js";
import {
  computeAdjustmentReport,
  listAdjustmentEntries,
  type AdjustmentEntry,
  type AdjustmentReport,
  type EntryCursor,
} from "./reports.js";
import { seedVenueWithSeries } from "@waitron/reporting/test/fixtures.js";
import {
  seedRefundableSale,
  seedTenderRefund,
} from "@waitron/reporting/test/tender-refund-fixtures.js";
import { seedReason } from "../test/seed.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
});
let db: Database;
beforeAll(() => {
  db = suite.db;
});

// Business day 2026-09-15 in Madrid, cut over at 05:00 local (03:00 UTC in summer), runs from
// 2026-09-15T03:00:00.000Z up to, not including, 2026-09-16T03:00:00.000Z.
const CLOCK = { cutoverChanges: [], timeZone: "Europe/Madrid", dayCutover: "05:00" };
const DAY = "2026-09-15";
const EVENING = "2026-09-15T18:00:00.000Z";
const range = (from = DAY, to = from) => ({ fromBusinessDay: from, toBusinessDay: to, ...CLOCK });

async function person(name: string, status?: "suspended"): Promise<string> {
  const [row] = await seedPersons(db, {
    displayName: name,
    ...(status === undefined ? {} : { status }),
  });
  return row!.id;
}

/** Simulate a damaged directory while keeping the adjustment rows for these reader tests. */
async function removePersonFromDirectory(personId: string): Promise<void> {
  db.run(sql`pragma foreign_keys = off`);
  try {
    await db.delete(persons).where(eq(persons.id, personId));
  } finally {
    db.run(sql`pragma foreign_keys = on`);
  }
}

let orderNumber = 0;

async function bill(
  opts: { openedAt?: string } = {},
): Promise<{ id: string; orderNumber: number }> {
  const [venueDoc] = await db
    .select({ module: settings.module })
    .from(settings)
    .where(eq(settings.module, "venue"));
  if (venueDoc === undefined)
    await seedVenue(db, {
      name: "Sala",
      invoiceLocales: ["es"],
    });
  orderNumber += 1;
  const order = await seedWorkingOrder(db, {
    source: "dashboard",
    deviceId: null,
    orderNumber,
    openedAt: opts.openedAt ?? EVENING,
  });
  return { id: order.id, orderNumber };
}

/** A line still on `billId`: `quantity` at `unit`, first priced at `list` when an adjustment
 * touched it. */
async function line(
  billId: string,
  opts: {
    name: string;
    quantity?: string;
    priceQuantity?: string;
    unit: string;
    list?: string;
    creditedTo: string | null;
  },
): Promise<void> {
  const [{ n }] = (await db.all(
    sql`select count(*) as n from working_order_lines where working_order_id = ${billId}`,
  )) as [{ n: number }];
  const quantity = opts.quantity ?? "1";
  await db.insert(workingOrderLines).values({
    workingOrderId: billId,
    lineNo: n + 1,
    name: opts.name,
    descriptions: { es: opts.name },
    quantity: stringToThousandths(quantity),
    priceQuantity: stringToThousandths(opts.priceQuantity ?? "1"),
    unitPriceGross: decimalToCents(decimal(opts.unit)),
    listUnitPriceGross: opts.list === undefined ? null : decimalToCents(decimal(opts.list)),
    lineTotal: 0,
    creditedTo: opts.creditedTo,
  });
}

interface Ask {
  bill: string;
  reason: AdjustmentReason;
  /** The reason's name as the row snapshots it. */
  reasonName: string;
  action: AdjustmentAction;
  /** Absent for a discount on the whole bill. */
  line?: {
    /** The bill line's id; a fresh one when absent. */
    id?: string;
    name: string;
    quantity?: string;
    list: string;
    creditedTo: string | null;
    stage: AdjustmentStage;
  };
  percentBp?: number;
  before: string;
  after: string;
  nominal: string;
  by: string;
  approvedBy?: string;
  note?: string;
  byGuest?: boolean;
  chargeKept?: boolean;
  preparationStarted?: boolean | null;
  /** The record this one gives again. */
  reapplies?: string;
  /** When the row is written, which is its `created_at`. */
  at: string;
}

async function adjust(ask: Ask): Promise<string> {
  const lineQuantity = ask.line?.quantity ?? "1";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(ask.at));
  try {
    return await withTransaction(db, (tx) =>
      recordAdjustment(tx, {
        workingOrderId: ask.bill,
        line:
          ask.line === undefined
            ? null
            : {
                id: ask.line.id ?? randomUUID(),
                name: ask.line.name,
                quantity: lineQuantity,
                listUnitPriceGross: decimal(ask.line.list),
                creditedTo: ask.line.creditedTo,
                stage: ask.line.stage,
              },
        quantity: ask.line === undefined ? null : lineQuantity,
        reason: {
          id: ask.reason.id,
          name: ask.reasonName,
          policy: policySnapshotOf(ask.reason, { maxBillComp: null }),
        },
        action: ask.action,
        percentBp: ask.percentBp ?? null,
        beforeAmount: decimal(ask.before),
        afterAmount: decimal(ask.after),
        reduction: subtractDecimal(decimal(ask.before), decimal(ask.after)),
        nominalValue: decimal(ask.nominal),
        requestedBy: ask.by,
        approvedBy: ask.approvedBy ?? null,
        note: ask.note ?? null,
        byGuest: ask.byGuest ?? false,
        chargeKept: ask.chargeKept ?? false,
        preparationStarted: ask.preparationStarted ?? null,
        reappliesAdjustmentId: ask.reapplies ?? null,
      }),
    );
  } finally {
    vi.useRealTimers();
  }
}

function report(input = range()): Promise<AdjustmentReport> {
  return withTransaction(db, (tx) => computeAdjustmentReport(tx, input));
}

function page(
  opts: {
    requester?: { personId: string } | "guests";
    limit?: number;
    after?: EntryCursor;
    reasonId?: string;
  } = {},
  input = range(),
): ReturnType<typeof listAdjustmentEntries> {
  return withTransaction(db, (tx) => listAdjustmentEntries(tx, { ...input, ...opts }));
}

/** The first page, which holds every row a test makes. */
async function entries(
  requester?: { personId: string } | "guests",
  input = range(),
): Promise<AdjustmentEntry[]> {
  return (await page({ requester }, input)).entries;
}

const NONE = { count: 0, reduction: "0.00", cancelledNominalValue: "0.00" };

function tally(count: number, reduction: string, cancelledNominalValue: string) {
  return { count, reduction, cancelledNominalValue };
}

const EMPTY_TOTALS = {
  ...NONE,
  byAction: { cancel: NONE, comp: NONE, discount_percent: NONE, discount_amount: NONE },
  byStage: { beforeFiring: NONE, afterFiring: NONE, afterServing: NONE, billDiscount: NONE },
  byReason: [],
};

function personRow(report: AdjustmentReport, personId: string) {
  const row = report.people.find((candidate) => candidate.personId === personId);
  if (row === undefined) throw new Error(`no row for ${personId}`);
  return row;
}

describe("the fixture day (service, ordering and billing plan Task 12)", () => {
  async function fixtureDay() {
    const alex = await person("Alex");
    const sam = await person("Sam");
    const mia = await person("Mia");
    const complaint = await seedReason(db);
    const mistake = await seedReason(db);
    const regular = await seedReason(db);

    // Alex's €800.00 of credited sales: €763.00 still on the bill, and the Burger and the Steak his
    // cancellations took off it.
    const alexBill = await bill();
    await line(alexBill.id, {
      name: "Tasting menu",
      quantity: "7",
      unit: "109.00",
      creditedTo: alex,
    });
    const burger = { name: "Burger", list: "12.00", creditedTo: alex, stage: "served" as const };
    const comp = await adjust({
      bill: alexBill.id,
      reason: complaint,
      reasonName: "Cold food",
      action: "comp",
      line: burger,
      before: "12.00",
      after: "0.00",
      nominal: "12.00",
      by: alex,
      approvedBy: mia,
      note: "Sent back cold",
      at: "2026-09-15T19:00:00.000Z",
    });
    const cancelComped = await adjust({
      bill: alexBill.id,
      reason: mistake,
      reasonName: "Mistake",
      action: "cancel",
      line: burger,
      before: "0.00",
      after: "0.00",
      nominal: "12.00",
      by: alex,
      note: "Guest left it",
      at: "2026-09-15T19:30:00.000Z",
    });
    const cancelSteak = await adjust({
      bill: alexBill.id,
      reason: mistake,
      reasonName: "Mistake",
      action: "cancel",
      line: { name: "Steak", list: "25.00", creditedTo: alex, stage: "fired" },
      before: "25.00",
      after: "0.00",
      nominal: "25.00",
      by: alex,
      note: "Wrong table",
      at: "2026-09-15T20:00:00.000Z",
    });

    // Sam's €200.00, with €3.00 off the whole bill.
    const samBill = await bill();
    await line(samBill.id, { name: "Paella", unit: "197.00", list: "200.00", creditedTo: sam });
    await adjust({
      bill: samBill.id,
      reason: regular,
      reasonName: "Regular",
      action: "discount_amount",
      before: "200.00",
      after: "197.00",
      nominal: "200.00",
      by: sam,
      at: "2026-09-15T21:00:00.000Z",
    });
    return {
      alex,
      sam,
      mia,
      complaint,
      mistake,
      regular,
      alexBill,
      comp,
      cancelComped,
      cancelSteak,
    };
  }

  it("gives Alex three actions, €37.00 off, a 4.6% rate and one approval by Mia, and Sam a 1.5% rate", async () => {
    const day = await fixtureDay();

    const read = await report();

    expect(personRow(read, day.alex)).toEqual({
      personId: day.alex,
      name: "Alex",
      ...tally(3, "37.00", "37.00"),
      sales: "800.00",
      ratePercent: "4.6",
      byAction: {
        cancel: tally(2, "25.00", "37.00"),
        comp: tally(1, "12.00", "0.00"),
        discount_percent: NONE,
        discount_amount: NONE,
      },
      byStage: {
        beforeFiring: NONE,
        afterFiring: tally(1, "25.00", "25.00"),
        afterServing: tally(2, "12.00", "12.00"),
        billDiscount: NONE,
      },
      byReason: [
        {
          reasonId: day.mistake.id,
          reasonName: "Mistake",
          ...tally(2, "25.00", "37.00"),
          requesters: [{ personId: day.alex, name: "Alex", count: 2 }],
          guestRequests: 0,
          approvers: [],
        },
        {
          reasonId: day.complaint.id,
          reasonName: "Cold food",
          ...tally(1, "12.00", "0.00"),
          requesters: [{ personId: day.alex, name: "Alex", count: 1 }],
          guestRequests: 0,
          approvers: [{ personId: day.mia, name: "Mia", count: 1 }],
        },
      ],
      approvers: [{ personId: day.mia, name: "Mia", count: 1 }],
      approvalsGiven: 0,
    });
    expect(personRow(read, day.sam)).toMatchObject({
      ...tally(1, "3.00", "0.00"),
      sales: "200.00",
      ratePercent: "1.5",
      byStage: { billDiscount: tally(1, "3.00", "0.00") },
    });
  });

  it("keeps the cancellations' €37.00 list value apart from their €25.00 reduction: the comped-then-cancelled Burger's €12.00 reduction is counted once, under the comp, and its list value under the cancel", async () => {
    const day = await fixtureDay();

    const alex = personRow(await report(), day.alex);

    expect(alex.byAction.cancel).toEqual(tally(2, "25.00", "37.00"));
    expect(alex.byAction.comp).toEqual(tally(1, "12.00", "0.00"));
    expect(alex.reduction).toBe("37.00");
  });

  it("keeps a comp's and a bill discount's list value out of every total's cancelled value", async () => {
    const alex = await person("Alex");
    const reason = await seedReason(db);
    const visit = await bill();
    const base = { bill: visit.id, reason, reasonName: "House", by: alex };
    await adjust({
      ...base,
      action: "comp",
      line: { name: "Burger", list: "12.00", creditedTo: alex, stage: "served" },
      before: "12.00",
      after: "0.00",
      nominal: "12.00",
      at: "2026-09-15T19:00:00.000Z",
    });
    await adjust({
      ...base,
      action: "discount_amount",
      before: "200.00",
      after: "197.00",
      nominal: "200.00",
      at: "2026-09-15T19:30:00.000Z",
    });
    await adjust({
      ...base,
      action: "cancel",
      line: { name: "Olives", list: "5.00", creditedTo: alex, stage: "fired" },
      before: "5.00",
      after: "0.00",
      nominal: "5.00",
      at: "2026-09-15T20:00:00.000Z",
    });

    const read = await report();

    for (const totals of [read.overall, personRow(read, alex)]) {
      expect(totals).toMatchObject({
        ...tally(3, "20.00", "5.00"),
        byAction: {
          cancel: tally(1, "5.00", "5.00"),
          comp: tally(1, "12.00", "0.00"),
          discount_amount: tally(1, "3.00", "0.00"),
        },
        byStage: {
          afterFiring: tally(1, "5.00", "5.00"),
          afterServing: tally(1, "12.00", "0.00"),
          billDiscount: tally(1, "3.00", "0.00"),
        },
        byReason: [{ reasonId: reason.id, reasonName: "House", ...tally(3, "20.00", "5.00") }],
      });
    }
    // The drill-down keeps each row's own list value.
    expect((await entries()).map((row) => [row.action, row.nominalValue])).toEqual([
      ["cancel", "5.00"],
      ["discount_amount", "200.00"],
      ["comp", "12.00"],
    ]);
  });

  it("lists the approver as a person of their own, who requested nothing and gave one approval", async () => {
    const day = await fixtureDay();

    const read = await report();

    expect(read.people.map((row) => row.name)).toEqual(["Alex", "Mia", "Sam"]);
    expect(personRow(read, day.mia)).toEqual({
      personId: day.mia,
      name: "Mia",
      ...EMPTY_TOTALS,
      sales: "0.00",
      ratePercent: null,
      approvers: [],
      approvalsGiven: 1,
    });
  });

  it("totals the whole day and leaves the guests' row empty", async () => {
    const day = await fixtureDay();

    const read = await report();

    expect(read.fromBusinessDay).toBe(DAY);
    expect(read.toBusinessDay).toBe(DAY);
    expect(read.overall).toEqual({
      ...tally(4, "40.00", "37.00"),
      sales: "1000.00",
      ratePercent: "4.0",
      byAction: {
        cancel: tally(2, "25.00", "37.00"),
        comp: tally(1, "12.00", "0.00"),
        discount_percent: NONE,
        discount_amount: tally(1, "3.00", "0.00"),
      },
      byStage: {
        beforeFiring: NONE,
        afterFiring: tally(1, "25.00", "25.00"),
        afterServing: tally(2, "12.00", "12.00"),
        billDiscount: tally(1, "3.00", "0.00"),
      },
      byReason: [
        {
          reasonId: day.mistake.id,
          reasonName: "Mistake",
          ...tally(2, "25.00", "37.00"),
          requesters: [{ personId: day.alex, name: "Alex", count: 2 }],
          guestRequests: 0,
          approvers: [],
        },
        {
          reasonId: day.complaint.id,
          reasonName: "Cold food",
          ...tally(1, "12.00", "0.00"),
          requesters: [{ personId: day.alex, name: "Alex", count: 1 }],
          guestRequests: 0,
          approvers: [{ personId: day.mia, name: "Mia", count: 1 }],
        },
        {
          reasonId: day.regular.id,
          reasonName: "Regular",
          ...tally(1, "3.00", "0.00"),
          requesters: [{ personId: day.sam, name: "Sam", count: 1 }],
          guestRequests: 0,
          approvers: [],
        },
      ],
    });
    expect(read.guests).toEqual(EMPTY_TOTALS);
  });

  it("drills down to Alex's three rows, newest first, each with its reason as snapshotted, its note and its time", async () => {
    const day = await fixtureDay();

    const rows = await entries({ personId: day.alex });

    expect(rows).toEqual([
      {
        id: day.cancelSteak,
        createdAt: "2026-09-15T20:00:00.000Z",
        action: "cancel",
        stage: "fired",
        stageGroup: "afterFiring",
        reasonId: day.mistake.id,
        reasonName: "Mistake",
        note: "Wrong table",
        lineName: "Steak",
        lineId: expect.any(String),
        quantity: "1.000",
        percentBp: null,
        beforeAmount: "25.00",
        afterAmount: "0.00",
        reduction: "25.00",
        nominalValue: "25.00",
        requestedBy: { personId: day.alex, name: "Alex" },
        approvedBy: null,
        creditedTo: { personId: day.alex, name: "Alex" },
        byGuest: false,
        chargeKept: false,
        preparationStarted: null,
        refunded: [],
        workingOrderId: day.alexBill.id,
        orderNumber: day.alexBill.orderNumber,
      },
      expect.objectContaining({
        id: day.cancelComped,
        createdAt: "2026-09-15T19:30:00.000Z",
        action: "cancel",
        stage: "served",
        reasonName: "Mistake",
        note: "Guest left it",
        reduction: "0.00",
        nominalValue: "12.00",
      }),
      expect.objectContaining({
        id: day.comp,
        createdAt: "2026-09-15T19:00:00.000Z",
        action: "comp",
        reasonName: "Cold food",
        note: "Sent back cold",
        approvedBy: { personId: day.mia, name: "Mia" },
      }),
    ]);
    expect((await entries()).map((row) => row.id)).toEqual([
      expect.any(String),
      day.cancelSteak,
      day.cancelComped,
      day.comp,
    ]);
  });
});

describe("credit versus actor (plan D21)", () => {
  it("keeps Alex's cancelled Steak in his sales through the adjustment's snapshot, and counts its €25.00 against Mia, who cancelled it", async () => {
    const alex = await person("Alex");
    const mia = await person("Mia");
    const reason = await seedReason(db);
    const visit = await bill();
    // The Steak is gone from the bill: a whole-line cancel deletes the line.
    await line(visit.id, { name: "Burger", unit: "12.00", creditedTo: alex });
    await line(visit.id, { name: "Wine", unit: "30.00", creditedTo: mia });
    await adjust({
      bill: visit.id,
      reason,
      reasonName: "Mistake",
      action: "cancel",
      line: { name: "Steak", list: "25.00", creditedTo: alex, stage: "fired" },
      before: "25.00",
      after: "0.00",
      nominal: "25.00",
      by: mia,
      at: "2026-09-15T19:00:00.000Z",
    });

    const read = await report();

    expect(personRow(read, alex)).toMatchObject({
      ...tally(0, "0.00", "0.00"),
      sales: "37.00",
      ratePercent: "0.0",
    });
    expect(personRow(read, mia)).toMatchObject({
      ...tally(1, "25.00", "25.00"),
      sales: "30.00",
      ratePercent: "83.3",
    });
    expect(read.overall).toMatchObject({ sales: "67.00", ratePercent: "37.3" });
  });
});

describe("a cancel that still charges the guest (plan Decision 8)", () => {
  /** Ana's €12.00 dish, cancelled; a still-charged cancel leaves its line on the bill. */
  async function cancelled(opts: { chargeKept: boolean; comped?: boolean }) {
    const ana = await person("Ana");
    const reason = await seedReason(db);
    const visit = await bill();
    const unit = opts.comped === true ? "0.00" : "12.00";
    if (opts.chargeKept) {
      await line(visit.id, { name: "Burger", unit, list: "12.00", creditedTo: ana });
    }
    const dish = { name: "Burger", list: "12.00", creditedTo: ana, stage: "fired" as const };
    if (opts.comped === true) {
      await adjust({
        bill: visit.id,
        reason,
        reasonName: "Cold food",
        action: "comp",
        line: dish,
        before: "12.00",
        after: "0.00",
        nominal: "12.00",
        by: ana,
        at: "2026-09-15T18:30:00.000Z",
      });
    }
    const cancelId = await adjust({
      bill: visit.id,
      reason,
      reasonName: "Mistake",
      action: "cancel",
      line: dish,
      before: unit,
      after: opts.chargeKept ? unit : "0.00",
      nominal: "12.00",
      by: ana,
      chargeKept: opts.chargeKept,
      preparationStarted: false,
      at: "2026-09-15T19:00:00.000Z",
    });
    return { ana, cancelId };
  }

  it("credits a still-charged cancel's dish once to the person's sales", async () => {
    const { ana, cancelId } = await cancelled({ chargeKept: true });

    const read = await report();

    expect(personRow(read, ana).sales).toBe("12.00");
    expect(read.overall.sales).toBe("12.00");
    expect((await entries()).find((row) => row.id === cancelId)).toMatchObject({
      chargeKept: true,
    });
  });

  it("still credits a cancel that does not charge, whose line has left the bill, at the dish's value", async () => {
    const { ana, cancelId } = await cancelled({ chargeKept: false });

    const read = await report();

    expect(personRow(read, ana).sales).toBe("12.00");
    expect((await entries()).find((row) => row.id === cancelId)).toMatchObject({
      chargeKept: false,
    });
  });

  it("marks a still-charged cancel of a dish comped to €0.00 as charged, and credits nothing more", async () => {
    const { ana, cancelId } = await cancelled({ chargeKept: true, comped: true });

    const read = await report();

    expect(personRow(read, ana).sales).toBe("12.00");
    expect((await entries()).find((row) => row.id === cancelId)).toMatchObject({
      chargeKept: true,
      reduction: "0.00",
    });
  });

  it("marks a cancel that does not charge, of a dish comped to €0.00, as not charged", async () => {
    const { ana, cancelId } = await cancelled({ chargeKept: false, comped: true });

    const read = await report();

    expect(personRow(read, ana).sales).toBe("12.00");
    expect((await entries()).find((row) => row.id === cancelId)).toMatchObject({
      chargeKept: false,
    });
  });
});

describe("each cancel's charge, preparation and refunds (plan Decision 7)", () => {
  it("lists each cancel's charge, preparation and refunds", async () => {
    const ana = await person("Ana");
    const reason = await seedReason(db);
    const visit = await bill();
    const venue = await seedVenueWithSeries(db);
    const cancelOf = (name: string, preparationStarted: boolean | null, at: string) =>
      adjust({
        bill: visit.id,
        reason,
        reasonName: "Mistake",
        action: "cancel",
        line: { name, list: "10.00", creditedTo: ana, stage: "fired" },
        before: "10.00",
        after: "10.00",
        nominal: "10.00",
        by: ana,
        chargeKept: true,
        preparationStarted,
        at,
      });
    const completed = await cancelOf("Steak", true, "2026-09-15T19:00:00.000Z");
    const pending = await cancelOf("Paella", false, "2026-09-15T19:10:00.000Z");
    const failed = await cancelOf("Soup", null, "2026-09-15T19:20:00.000Z");
    const unlinked = await cancelOf("Bread", true, "2026-09-15T19:30:00.000Z");
    let invoiceNumber = 0;
    const refundIn = async (state: "pending" | "completed" | "failed") => {
      invoiceNumber += 1;
      const sale = await seedRefundableSale(db, venue, {
        method: "cash",
        applied: "20.00",
        tip: "0.00",
        at: EVENING,
        invoiceNumber,
      });
      return seedTenderRefund(db, sale, {
        applied: "5.50",
        tip: "0.00",
        state,
        createdAt: EVENING,
        at: state === "pending" ? null : EVENING,
      });
    };
    const link = (tenderRefundId: string, adjustmentId: string, amount: string) =>
      withTransaction(db, (tx) =>
        linkRefundToCancels(tx, {
          tenderRefundId,
          links: [{ adjustmentId, amount: decimal(amount) }],
        }),
      );
    await link(await refundIn("completed"), completed, "5.50");
    await link(await refundIn("pending"), pending, "2.00");
    await link(await refundIn("failed"), failed, "3.00");

    const byId = new Map((await entries()).map((row) => [row.id, row]));

    expect(byId.get(completed)).toMatchObject({
      chargeKept: true,
      preparationStarted: true,
      refunded: [{ amount: "5.50", state: "completed" }],
    });
    expect(byId.get(pending)).toMatchObject({
      preparationStarted: false,
      refunded: [{ amount: "2.00", state: "pending" }],
    });
    expect(byId.get(failed)).toMatchObject({ preparationStarted: null, refunded: [] });
    expect(byId.get(unlinked)).toMatchObject({ refunded: [] });
  });

  /** A still-charged €10.00 cancel of `name` on `visit`, by `by`, at `at`. */
  const chargedCancel = (
    visit: string,
    reason: AdjustmentReason,
    by: string,
    name: string,
    at: string,
  ) =>
    adjust({
      bill: visit,
      reason,
      reasonName: "Mistake",
      action: "cancel",
      line: { name, list: "10.00", creditedTo: by, stage: "fired" },
      before: "10.00",
      after: "10.00",
      nominal: "10.00",
      by,
      chargeKept: true,
      at,
    });

  /** A refund in `state` on its own cash sale, linked to `adjustmentId` for `amount` at `at`. */
  async function linkedRefund(
    venue: Awaited<ReturnType<typeof seedVenueWithSeries>>,
    invoiceNumber: number,
    state: "pending" | "completed",
    adjustmentId: string,
    amount: string,
    at: string,
  ): Promise<void> {
    const sale = await seedRefundableSale(db, venue, {
      method: "cash",
      applied: "20.00",
      tip: "0.00",
      at: EVENING,
      invoiceNumber,
    });
    const tenderRefundId = await seedTenderRefund(db, sale, {
      applied: "5.50",
      tip: "0.00",
      state,
      createdAt: EVENING,
      at: state === "pending" ? null : EVENING,
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(at));
    try {
      await withTransaction(db, (tx) =>
        linkRefundToCancels(tx, {
          tenderRefundId,
          links: [{ adjustmentId, amount: decimal(amount) }],
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  }

  it("lists a cancel's two refunds oldest first", async () => {
    const ana = await person("Ana");
    const reason = await seedReason(db);
    const visit = await bill();
    const venue = await seedVenueWithSeries(db);
    const cancel = await chargedCancel(visit.id, reason, ana, "Steak", "2026-09-15T19:00:00.000Z");
    await linkedRefund(venue, 1, "completed", cancel, "2.00", "2026-09-15T19:40:00.000Z");
    await linkedRefund(venue, 2, "pending", cancel, "3.00", "2026-09-15T19:50:00.000Z");

    const [entry] = await entries();

    expect(entry).toMatchObject({
      id: cancel,
      refunded: [
        { amount: "2.00", state: "completed" },
        { amount: "3.00", state: "pending" },
      ],
    });
  });

  it("reads the refund links of the page's own rows alone", async () => {
    const ana = await person("Ana");
    const reason = await seedReason(db);
    const visit = await bill();
    const venue = await seedVenueWithSeries(db);
    const older = await chargedCancel(visit.id, reason, ana, "Steak", "2026-09-15T19:00:00.000Z");
    const newer = await chargedCancel(visit.id, reason, ana, "Soup", "2026-09-15T19:10:00.000Z");
    await linkedRefund(venue, 1, "completed", older, "2.00", "2026-09-15T19:40:00.000Z");
    await linkedRefund(venue, 2, "completed", newer, "3.00", "2026-09-15T19:50:00.000Z");

    const readLinks = await withTransaction(db, async (tx) => {
      const execute = vi.spyOn(tx, "execute");
      const found = await listAdjustmentEntries(tx, { ...range(), limit: 1 });
      expect(found.entries.map((row) => row.id)).toEqual([newer]);
      const rows: unknown[] = [];
      for (const result of execute.mock.results) {
        const { rows: read } = (await result.value) as { rows: Record<string, unknown>[] };
        rows.push(...read.filter((row) => "adjustmentId" in row));
      }
      execute.mockRestore();
      return rows;
    });

    expect(readLinks).toEqual([{ adjustmentId: newer, amount: "300", state: "completed" }]);
  });
});

describe("which bills and lines a range holds", () => {
  it("takes a bill by the business day it was opened on, its adjustments with it, whenever they were made", async () => {
    const alex = await person("Alex");
    const reason = await seedReason(db);
    const lastMinute = await bill({ openedAt: "2026-09-16T02:59:59.999Z" });
    const nextDay = await bill({ openedAt: "2026-09-16T03:00:00.000Z" });
    const dayBefore = await bill({ openedAt: "2026-09-15T02:59:59.999Z" });
    for (const [visit, unit] of [
      [lastMinute, "10.00"],
      [nextDay, "20.00"],
      [dayBefore, "40.00"],
    ] as const) {
      await line(visit.id, { name: "Menu", unit, creditedTo: alex });
      await adjust({
        bill: visit.id,
        reason,
        reasonName: "House",
        action: "discount_amount",
        before: unit,
        after: "5.00",
        nominal: unit,
        by: alex,
        // Every adjustment is made inside business day 2026-09-15.
        at: "2026-09-15T12:00:00.000Z",
      });
    }

    const day15 = await report();
    const day16 = await report(range("2026-09-16"));
    const both = await report(range("2026-09-14", "2026-09-16"));

    expect(personRow(day15, alex)).toMatchObject({ ...tally(1, "5.00", "0.00"), sales: "10.00" });
    expect(personRow(day16, alex)).toMatchObject({ ...tally(1, "15.00", "0.00"), sales: "20.00" });
    expect(personRow(both, alex)).toMatchObject({ ...tally(3, "55.00", "0.00"), sales: "70.00" });
    expect(
      (await entries(undefined, range("2026-09-16"))).map((row) => row.workingOrderId),
    ).toEqual([nextDay.id]);
  });

  it("leaves an abandoned bill's lines out of the sales, and keeps its cancellations' nominal value and its adjustments in", async () => {
    const alex = await person("Alex");
    const reason = await seedReason(db);
    const abandoned = await bill();
    await line(abandoned.id, { name: "Menu", unit: "50.00", creditedTo: alex });
    await db
      .update(workingOrders)
      .set({ status: "abandoned" })
      .where(eq(workingOrders.id, abandoned.id));
    await adjust({
      bill: abandoned.id,
      reason,
      reasonName: "Mistake",
      action: "cancel",
      line: { name: "Steak", list: "10.00", creditedTo: alex, stage: "unsent" },
      before: "10.00",
      after: "0.00",
      nominal: "10.00",
      by: alex,
      at: "2026-09-15T19:00:00.000Z",
    });

    const alexRow = personRow(await report(), alex);

    expect(alexRow).toMatchObject({ ...tally(1, "10.00", "10.00"), sales: "10.00" });
  });

  it("counts a line at its first price times its quantity, rounded as a line total is, and a line no adjustment touched at its price", async () => {
    const alex = await person("Alex");
    const visit = await bill();
    // 2.5 kg at €12.99 is €32.475, which a line total rounds half away from zero to €32.48.
    await line(visit.id, {
      name: "Fish",
      quantity: "2.5",
      unit: "11.00",
      list: "12.99",
      creditedTo: alex,
    });
    await line(visit.id, { name: "Bread", quantity: "3", unit: "2.50", creditedTo: alex });
    // Nobody's: counted in the day's total only.
    await line(visit.id, { name: "Water", unit: "2.00", creditedTo: null });

    const read = await report();

    expect(personRow(read, alex)).toMatchObject({ sales: "39.98", ratePercent: "0.0" });
    expect(read.overall).toMatchObject({ sales: "41.98", ratePercent: "0.0" });
    expect(read.people).toHaveLength(1);
  });

  it("rounds each line half away from zero, as grossOf does, before summing", async () => {
    const [ana, bea] = [await person("Ana"), await person("Bea")];
    const visit = await bill();
    // Ana: €32.475 and €0.005 each round up, to €32.49; rounding half to even gives €32.48.
    await line(visit.id, { name: "Fish", quantity: "2.5", unit: "12.99", creditedTo: ana });
    await line(visit.id, { name: "Mint", quantity: "0.5", unit: "0.01", creditedTo: ana });
    // Bea: -€0.045 rounds away from zero to -€0.05; half to even, or half up, gives -€0.04.
    await line(visit.id, { name: "Refund", quantity: "-1.5", unit: "0.03", creditedTo: bea });

    const read = await report();

    expect(personRow(read, ana).sales).toBe("32.49");
    expect(personRow(read, bea)).toMatchObject({ sales: "-0.05", ratePercent: null });
    expect(personRow(read, ana).sales).toBe(
      addDecimal(grossOf("12.99", "2.5"), grossOf("0.01", "0.5")),
    );
    expect(personRow(read, bea).sales).toBe(grossOf("0.03", "-1.5"));
  });

  it("credits three measured extra portions at their frozen price basis", async () => {
    const ana = await person("Ana");
    const visit = await bill();
    await line(visit.id, { name: "Dish", unit: "1.00", creditedTo: ana });
    await line(visit.id, {
      name: "Ham",
      quantity: "0.150",
      priceQuantity: "0.050",
      unit: "0.01",
      creditedTo: ana,
    });

    const read = await report();

    expect(personRow(read, ana).sales).toBe("1.03");
    expect(read.overall.sales).toBe("1.03");
  });

  it("answers an empty range with no people, zero sales and no rate", async () => {
    const read = await report();

    expect(read).toEqual({
      fromBusinessDay: DAY,
      toBusinessDay: DAY,
      overall: { ...EMPTY_TOTALS, sales: "0.00", ratePercent: null },
      people: [],
      guests: EMPTY_TOTALS,
    });
    expect(await entries()).toEqual([]);
  });
});

describe("stages, reasons and guests", () => {
  it("puts unsent and held together before firing, and keeps percentage discounts apart from amounts", async () => {
    const alex = await person("Alex");
    const reason = await seedReason(db);
    const visit = await bill();
    const base = {
      bill: visit.id,
      reason,
      reasonName: "House",
      by: alex,
      at: "2026-09-15T19:00:00.000Z",
    };
    await adjust({
      ...base,
      action: "cancel",
      line: { name: "Olives", list: "4.00", creditedTo: alex, stage: "unsent" },
      before: "4.00",
      after: "0.00",
      nominal: "4.00",
    });
    await adjust({
      ...base,
      action: "discount_percent",
      percentBp: 1000,
      line: { name: "Salad", list: "10.00", creditedTo: alex, stage: "held" },
      before: "10.00",
      after: "9.00",
      nominal: "10.00",
      at: "2026-09-15T19:30:00.000Z",
    });

    const alexRow = personRow(await report(), alex);

    expect(alexRow.byStage).toEqual({
      beforeFiring: tally(2, "5.00", "4.00"),
      afterFiring: NONE,
      afterServing: NONE,
      billDiscount: NONE,
    });
    expect(alexRow.byAction).toMatchObject({
      discount_percent: tally(1, "1.00", "0.00"),
      discount_amount: NONE,
    });
    const [discount] = await entries({ personId: alex });
    expect(discount).toMatchObject({ action: "discount_percent", percentBp: 1000 });
  });

  it("gives a comp's row the id of the line it adjusted, and a bill discount's none", async () => {
    const alex = await person("Alex");
    const reason = await seedReason(db);
    const visit = await bill();
    const burgerLine = randomUUID();
    const base = { bill: visit.id, reason, reasonName: "House", by: alex };
    await adjust({
      ...base,
      action: "comp",
      line: { id: burgerLine, name: "Burger", list: "12.00", creditedTo: alex, stage: "served" },
      before: "12.00",
      after: "0.00",
      nominal: "12.00",
      at: "2026-09-15T19:00:00.000Z",
    });
    await adjust({
      ...base,
      action: "discount_amount",
      before: "20.00",
      after: "18.00",
      nominal: "20.00",
      at: "2026-09-15T19:30:00.000Z",
    });

    expect((await entries()).map((row) => [row.action, row.lineId])).toEqual([
      ["discount_amount", null],
      ["comp", burgerLine],
    ]);
  });

  it("gives each drill-down row the stage group the totals count it under", async () => {
    const alex = await person("Alex");
    const reason = await seedReason(db);
    const visit = await bill();
    let minute = 0;
    const comp = (stage?: AdjustmentStage) =>
      adjust({
        bill: visit.id,
        reason,
        reasonName: "House",
        action: stage === undefined ? "discount_amount" : "comp",
        ...(stage === undefined
          ? {}
          : { line: { name: "Coffee", list: "1.50", creditedTo: alex, stage } }),
        before: "1.50",
        after: "0.00",
        nominal: "1.50",
        by: alex,
        at: `2026-09-15T19:0${(minute += 1)}:00.000Z`,
      });
    for (const stage of ["unsent", "held", "fired", "served", undefined] as const) {
      await comp(stage);
    }

    const rows = await entries();

    expect(rows.map((row) => [row.stage, row.stageGroup])).toEqual([
      [null, "billDiscount"],
      ["served", "afterServing"],
      ["fired", "afterFiring"],
      ["held", "beforeFiring"],
      ["unsent", "beforeFiring"],
    ]);
  });

  it("names a reason by its most recent row, and the drill-down shows each row's own name", async () => {
    const alex = await person("Alex");
    const reason = await seedReason(db);
    const visit = await bill();
    const comp = (reasonName: string, at: string) =>
      adjust({
        bill: visit.id,
        reason,
        reasonName,
        action: "comp",
        line: { name: "Coffee", list: "1.50", creditedTo: alex, stage: "served" },
        before: "1.50",
        after: "0.00",
        nominal: "1.50",
        by: alex,
        at,
      });
    await comp("Complaint (es)", "2026-09-15T20:00:00.000Z");
    await comp("Complaint", "2026-09-15T19:00:00.000Z");

    const read = await report();

    expect(read.overall.byReason).toEqual([
      {
        reasonId: reason.id,
        reasonName: "Complaint (es)",
        ...tally(2, "3.00", "0.00"),
        requesters: [{ personId: alex, name: "Alex", count: 2 }],
        guestRequests: 0,
        approvers: [],
      },
    ]);
    expect((await entries()).map((row) => row.reasonName)).toEqual(["Complaint (es)", "Complaint"]);
  });

  it("names a reason by the row with the larger id when its two newest rows share a time", async () => {
    const alex = await person("Alex");
    const reason = await seedReason(db);
    const visit = await bill();
    const comp = (reasonName: string) =>
      adjust({
        bill: visit.id,
        reason,
        reasonName,
        action: "comp",
        line: { name: "Coffee", list: "1.50", creditedTo: alex, stage: "served" },
        before: "1.50",
        after: "0.00",
        nominal: "1.50",
        by: alex,
        at: "2026-09-15T20:00:00.000Z",
      });
    const named = [
      { id: await comp("Complaint (es)"), name: "Complaint (es)" },
      { id: await comp("Complaint"), name: "Complaint" },
    ].sort((a, b) => b.id.localeCompare(a.id));

    const read = await report();

    expect(read.overall.byReason.map((row) => row.reasonName)).toEqual([named[0]!.name]);
    expect((await entries()).map((row) => row.reasonName)).toEqual(named.map((row) => row.name));
  });

  it("gives guests' actions their own row, never the requester's, and counts the approval they needed", async () => {
    const alex = await person("Alex");
    const mia = await person("Mia");
    const reason = await seedReason(db);
    const visit = await bill();
    const guestCancel = await adjust({
      bill: visit.id,
      reason,
      reasonName: "Changed their mind",
      action: "cancel",
      line: { name: "Dessert", list: "6.00", creditedTo: alex, stage: "unsent" },
      before: "6.00",
      after: "0.00",
      nominal: "6.00",
      by: alex,
      approvedBy: mia,
      byGuest: true,
      at: "2026-09-15T19:00:00.000Z",
    });
    await adjust({
      bill: visit.id,
      reason,
      reasonName: "Changed their mind",
      action: "comp",
      line: { name: "Coffee", list: "1.50", creditedTo: alex, stage: "served" },
      before: "1.50",
      after: "0.00",
      nominal: "1.50",
      by: alex,
      approvedBy: alex,
      at: "2026-09-15T19:30:00.000Z",
    });

    const read = await report();

    expect(read.guests).toMatchObject({
      ...tally(1, "6.00", "6.00"),
      byAction: { cancel: tally(1, "6.00", "6.00") },
      byStage: { beforeFiring: tally(1, "6.00", "6.00") },
    });
    // Alex approved his own comp: an approval given to nobody else.
    expect(personRow(read, alex)).toMatchObject({
      ...tally(1, "1.50", "0.00"),
      sales: "6.00",
      approvers: [{ personId: alex, name: "Alex", count: 1 }],
      approvalsGiven: 0,
    });
    expect(personRow(read, mia)).toMatchObject({ ...tally(0, "0.00", "0.00"), approvalsGiven: 1 });
    expect(read.overall.count).toBe(2);
    expect((await entries("guests")).map((row) => [row.id, row.byGuest])).toEqual([
      [guestCancel, true],
    ]);
    expect((await entries({ personId: alex })).map((row) => row.action)).toEqual(["comp"]);
  });

  it("Staff meal shows who gave each one and who approved it", async () => {
    const alex = await person("Alex");
    const sam = await person("Sam");
    const mia = await person("Mia");
    const staffMeal = await seedReason(db);
    const coldFood = await seedReason(db);
    const visit = await bill();
    let minute = 0;
    const comp = (
      reason: AdjustmentReason,
      reasonName: string,
      by: string,
      approvedBy?: string,
      byGuest?: boolean,
    ) =>
      adjust({
        bill: visit.id,
        reason,
        reasonName,
        action: "comp",
        line: { name: "Coffee", list: "1.50", creditedTo: by, stage: "served" },
        before: "1.50",
        after: "0.00",
        nominal: "1.50",
        by,
        approvedBy,
        byGuest,
        at: `2026-09-15T19:${String((minute += 1)).padStart(2, "0")}:00.000Z`,
      });
    await comp(staffMeal, "Staff meal", alex);
    await comp(staffMeal, "Staff meal", alex, mia);
    await comp(staffMeal, "Staff meal", sam, sam);
    // A guest's request: Sam is recorded as asking, but it is not his.
    await comp(staffMeal, "Staff meal", sam, mia, true);
    await comp(coldFood, "Cold food", alex);

    const read = await report();

    const overall = (reasonId: string) =>
      read.overall.byReason.find((row) => row.reasonId === reasonId);
    expect(overall(staffMeal.id)).toMatchObject({
      requesters: [
        { personId: alex, name: "Alex", count: 2 },
        { personId: sam, name: "Sam", count: 1 },
      ],
      guestRequests: 1,
      approvers: [
        { personId: mia, name: "Mia", count: 2 },
        { personId: sam, name: "Sam", count: 1 },
      ],
    });
    expect(overall(coldFood.id)).toMatchObject({
      requesters: [{ personId: alex, name: "Alex", count: 1 }],
      guestRequests: 0,
      approvers: [],
    });
    expect(read.guests.byReason).toMatchObject([
      {
        reasonId: staffMeal.id,
        requesters: [],
        guestRequests: 1,
        approvers: [{ personId: mia, name: "Mia", count: 1 }],
      },
    ]);
    expect(
      personRow(read, alex).byReason.map((row) => [
        row.reasonId,
        row.requesters,
        row.guestRequests,
      ]),
    ).toEqual([
      [staffMeal.id, [{ personId: alex, name: "Alex", count: 2 }], 0],
      [coldFood.id, [{ personId: alex, name: "Alex", count: 1 }], 0],
    ]);
    expect(personRow(read, sam).byReason).toMatchObject([
      {
        reasonId: staffMeal.id,
        requesters: [{ personId: sam, name: "Sam", count: 1 }],
        guestRequests: 0,
      },
    ]);
  });

  it("orders a reason's requesters and approvers by count, then by name", async () => {
    const [ana, bea, carl] = [await person("Ana"), await person("Bea"), await person("Carl")];
    const reason = await seedReason(db);
    const visit = await bill();
    let minute = 0;
    const comp = (by: string, approvedBy: string) =>
      adjust({
        bill: visit.id,
        reason,
        reasonName: "House",
        action: "comp",
        line: { name: "Coffee", list: "1.50", creditedTo: by, stage: "served" },
        before: "1.50",
        after: "0.00",
        nominal: "1.50",
        by,
        approvedBy,
        at: `2026-09-15T19:${String((minute += 1)).padStart(2, "0")}:00.000Z`,
      });
    await comp(carl, bea);
    await comp(bea, ana);
    await comp(carl, carl);
    await comp(ana, bea);

    const [house] = (await report()).overall.byReason;

    expect(house!.requesters).toEqual([
      { personId: carl, name: "Carl", count: 2 },
      { personId: ana, name: "Ana", count: 1 },
      { personId: bea, name: "Bea", count: 1 },
    ]);
    expect(house!.approvers).toEqual([
      { personId: bea, name: "Bea", count: 2 },
      { personId: ana, name: "Ana", count: 1 },
      { personId: carl, name: "Carl", count: 1 },
    ]);
  });

  it("names a person the directory no longer holds as nobody", async () => {
    const reason = await seedReason(db);
    const visit = await bill();
    const gone = await seedPerson(db, { displayName: "Former server" });
    await adjust({
      bill: visit.id,
      reason,
      reasonName: "House",
      action: "discount_amount",
      before: "10.00",
      after: "9.00",
      nominal: "10.00",
      by: gone,
      at: "2026-09-15T19:00:00.000Z",
    });
    await removePersonFromDirectory(gone);

    const read = await report();

    expect(read.people).toMatchObject([{ personId: gone, name: null }]);
    expect(await entries()).toMatchObject([{ requestedBy: { personId: gone, name: null } }]);
  });
});

describe("the order of the rows", () => {
  it("orders people by name, a namesake by id and the unknown last; approvers by count, then name; reasons by reduction, then name, then id", async () => {
    // A suspended person's name is free for someone else.
    const [firstAna, secondAna] = [await person("Ana"), await person("Ana", "suspended")].sort();
    const bea = await person("Bea");
    const carl = await person("Carl");
    const [gone, alsoGone] = [
      await seedPerson(db, { displayName: "Former waiter" }),
      await seedPerson(db, { displayName: "Former manager" }),
    ].sort();
    const house = await seedReason(db);
    const late = await seedReason(db);
    const large = await seedReason(db);
    const [twinA, twinB] = [await seedReason(db), await seedReason(db)].sort((a, b) =>
      a.id.localeCompare(b.id),
    );
    const visit = await bill();
    let minute = 0;
    const comp = (
      by: string,
      approvedBy: string | undefined,
      reason: AdjustmentReason,
      name: string,
      price = "1.50",
    ) =>
      adjust({
        bill: visit.id,
        reason,
        reasonName: name,
        action: "comp",
        line: { name: "Coffee", list: price, creditedTo: by, stage: "served" },
        before: price,
        after: "0.00",
        nominal: price,
        by,
        approvedBy,
        at: `2026-09-15T19:${String((minute += 1)).padStart(2, "0")}:00.000Z`,
      });
    // Bea's four requests: two approved by Carl, one by each Ana. Every reason but "Zulu" takes
    // €3.00 off.
    await comp(bea, carl, house, "House");
    await comp(bea, carl, house, "House");
    await comp(bea, secondAna, late, "Late");
    await comp(bea, firstAna, late, "Late");
    await comp(alsoGone, undefined, twinB, "Twin");
    await comp(gone, undefined, twinA, "Twin");
    await comp(carl, undefined, twinA, "Twin");
    await comp(secondAna, undefined, twinB, "Twin");
    await comp(carl, undefined, large, "Zulu", "9.00");
    await removePersonFromDirectory(gone!);
    await removePersonFromDirectory(alsoGone!);

    const read = await report();

    expect(read.people.map((row) => row.personId)).toEqual([
      firstAna,
      secondAna,
      bea,
      carl,
      gone,
      alsoGone,
    ]);
    expect(personRow(read, bea).approvers).toEqual([
      { personId: carl, name: "Carl", count: 2 },
      { personId: firstAna, name: "Ana", count: 1 },
      { personId: secondAna, name: "Ana", count: 1 },
    ]);
    expect(read.overall.byReason.map((row) => [row.reasonId, row.reasonName])).toEqual([
      [large.id, "Zulu"],
      [house.id, "House"],
      [late.id, "Late"],
      [twinA.id, "Twin"],
      [twinB.id, "Twin"],
    ]);
  });
});

describe("the drill-down, a page at a time", () => {
  /** Five comps: the middle three made at one instant, so only their ids order them. */
  async function fiveComps(): Promise<{ alex: string; newestFirst: string[] }> {
    const alex = await person("Alex");
    const reason = await seedReason(db);
    const visit = await bill();
    const comp = (at: string) =>
      adjust({
        bill: visit.id,
        reason,
        reasonName: "House",
        action: "comp",
        line: { name: "Coffee", list: "1.50", creditedTo: alex, stage: "served" },
        before: "1.50",
        after: "0.00",
        nominal: "1.50",
        by: alex,
        at,
      });
    const oldest = await comp("2026-09-15T19:00:00.000Z");
    const tied = [
      await comp("2026-09-15T19:30:00.000Z"),
      await comp("2026-09-15T19:30:00.000Z"),
      await comp("2026-09-15T19:30:00.000Z"),
    ].sort((a, b) => b.localeCompare(a));
    const newest = await comp("2026-09-15T20:00:00.000Z");
    return { alex, newestFirst: [newest, ...tied, oldest] };
  }

  it("walks every row once, newest first, the id breaking a tie in time, and says when there is no more", async () => {
    const { newestFirst } = await fiveComps();

    const first = await page({ limit: 2 });
    const second = await page({ limit: 2, after: first.next! });
    const third = await page({ limit: 2, after: second.next! });

    expect(first.entries.map((row) => row.id)).toEqual(newestFirst.slice(0, 2));
    expect(first.next).toEqual({ createdAt: "2026-09-15T19:30:00.000Z", id: newestFirst[1] });
    expect(second.entries.map((row) => row.id)).toEqual(newestFirst.slice(2, 4));
    expect(third.entries.map((row) => row.id)).toEqual(newestFirst.slice(4));
    expect(third.next).toBeNull();
  });

  it("answers no further page when the last page is exactly full", async () => {
    const { newestFirst } = await fiveComps();

    const all = await page({ limit: 5 });

    expect(all.entries.map((row) => row.id)).toEqual(newestFirst);
    expect(all.next).toBeNull();
  });

  it("pages one person's rows alone, and leaves the report's totals whole", async () => {
    const { alex, newestFirst } = await fiveComps();
    const sam = await person("Sam");
    const reason = await seedReason(db);
    const visit = await bill();
    await adjust({
      bill: visit.id,
      reason,
      reasonName: "House",
      action: "discount_amount",
      before: "10.00",
      after: "9.00",
      nominal: "10.00",
      by: sam,
      at: "2026-09-15T19:45:00.000Z",
    });

    const first = await page({ requester: { personId: alex }, limit: 3 });
    const rest = await page({ requester: { personId: alex }, limit: 3, after: first.next! });

    expect([...first.entries, ...rest.entries].map((row) => row.id)).toEqual(newestFirst);
    expect(rest.next).toBeNull();
    expect((await report()).overall).toMatchObject({ count: 6, reduction: "8.50" });
  });

  it("lists up to 200 rows when no page size is given", async () => {
    const alex = await person("Alex");
    const reason = await seedReason(db);
    const visit = await bill();
    const snapshot = policySnapshotOf(reason, { maxBillComp: null });
    await withTransaction(db, async (tx) => {
      for (let i = 0; i < 201; i += 1) {
        await recordAdjustment(tx, {
          workingOrderId: visit.id,
          line: null,
          quantity: null,
          reason: { id: reason.id, name: "House", policy: snapshot },
          action: "discount_amount",
          percentBp: null,
          beforeAmount: decimal("1.00"),
          afterAmount: decimal("0.99"),
          reduction: decimal("0.01"),
          nominalValue: decimal("1.00"),
          requestedBy: alex,
          approvedBy: null,
          note: null,
          byGuest: false,
        });
      }
    });

    const first = await page();

    expect(first.entries).toHaveLength(200);
    expect(first.next).not.toBeNull();
    expect((await page({ after: first.next! })).entries).toHaveLength(1);
  });

  it("Staff meal lists every staff meal with who gave it and who approved it", async () => {
    const alex = await person("Alex");
    const sam = await person("Sam");
    const mia = await person("Mia");
    const staffMeal = await seedReason(db);
    const coldFood = await seedReason(db);
    const visit = await bill();
    const meal = (by: string, approvedBy: string, at: string) =>
      adjust({
        bill: visit.id,
        reason: staffMeal,
        reasonName: "Staff meal",
        action: "comp",
        line: { name: "Burger", list: "12.00", creditedTo: by, stage: "served" },
        before: "12.00",
        after: "0.00",
        nominal: "12.00",
        by,
        approvedBy,
        at,
      });
    const alexFirst = await meal(alex, mia, "2026-09-15T19:00:00.000Z");
    const samMeal = await meal(sam, mia, "2026-09-15T19:30:00.000Z");
    const alexSecond = await meal(alex, sam, "2026-09-15T20:00:00.000Z");
    await adjust({
      bill: visit.id,
      reason: coldFood,
      reasonName: "Cold food",
      action: "comp",
      line: { name: "Soup", list: "6.00", creditedTo: alex, stage: "served" },
      before: "6.00",
      after: "0.00",
      nominal: "6.00",
      by: alex,
      approvedBy: mia,
      at: "2026-09-15T19:45:00.000Z",
    });

    const all = await page({ reasonId: staffMeal.id });
    expect(
      all.entries.map((row) => ({
        id: row.id,
        requestedBy: row.requestedBy.name,
        approvedBy: row.approvedBy?.name,
      })),
    ).toEqual([
      { id: alexSecond, requestedBy: "Alex", approvedBy: "Sam" },
      { id: samMeal, requestedBy: "Sam", approvedBy: "Mia" },
      { id: alexFirst, requestedBy: "Alex", approvedBy: "Mia" },
    ]);
    expect(all.next).toBeNull();

    const alexs = await page({ reasonId: staffMeal.id, requester: { personId: alex } });
    expect(alexs.entries.map((row) => row.id)).toEqual([alexSecond, alexFirst]);

    const first = await page({ reasonId: staffMeal.id, limit: 1 });
    const second = await page({ reasonId: staffMeal.id, limit: 1, after: first.next! });
    const third = await page({ reasonId: staffMeal.id, limit: 1, after: second.next! });
    expect([first, second, third].flatMap((p) => p.entries.map((row) => row.id))).toEqual([
      alexSecond,
      samMeal,
      alexFirst,
    ]);
    expect(third.next).toBeNull();

    expect(await page({ reasonId: randomUUID() })).toEqual({ entries: [], next: null });
  });

  it.each([0, -1, 1.5, 501])("refuses a page size of %s", async (limit) => {
    await expect(page({ limit })).rejects.toThrow(/page size/);
  });
});

describe("a comp or discount that came off (plan D55)", () => {
  /** A Daily's dish row on `billId` at `unit`, first priced at `list` (its share of 14.00). */
  async function dailyRow(billId: string, name: string, unit: number, list: number) {
    const [{ n }] = (await db.all(
      sql`select count(*) as n from working_order_lines where working_order_id = ${billId}`,
    )) as [{ n: number }];
    const [row] = await db
      .insert(workingOrderLines)
      .values({
        workingOrderId: billId,
        lineNo: n + 1,
        name,
        descriptions: { es: name },
        quantity: stringToThousandths("1"),
        priceQuantity: stringToThousandths("1"),
        unitPriceGross: unit,
        listUnitPriceGross: list,
        lineTotal: unit,
      })
      .returning({ id: workingOrderLines.id });
    return row!.id;
  }

  /** Records `percentBp` off a Daily (14.00) whose Soup and Hake rows take `soup` and `hake`
   * cents of it, the amounts the comp window records, and sets the rows' prices to match. */
  async function dailyDiscount(
    billId: string,
    rows: { soup: string; hake: string },
    opts: { reason: AdjustmentReason; by: string; percentBp: number; at: string },
    taken: { soup: number; hake: number },
  ): Promise<string> {
    const reduction = taken.soup + taken.hake;
    const id = await adjust({
      bill: billId,
      reason: opts.reason,
      reasonName: "Regular",
      action: "discount_percent",
      line: { name: "Daily", list: "14.00", creditedTo: opts.by, stage: "served" },
      percentBp: opts.percentBp,
      before: "14.00",
      after: centsToDecimal(1400 - reduction),
      nominal: "14.00",
      by: opts.by,
      at: opts.at,
    });
    await withTransaction(db, async (tx) => {
      await tx.insert(adjustmentLines).values([
        { adjustmentId: id, lineId: rows.soup, reduction: taken.soup, quantity: 1000 },
        { adjustmentId: id, lineId: rows.hake, reduction: taken.hake, quantity: 1000 },
      ]);
      await tx
        .update(workingOrderLines)
        .set({ unitPriceGross: 382 - taken.soup, lineTotal: 382 - taken.soup })
        .where(eq(workingOrderLines.id, rows.soup));
      await tx
        .update(workingOrderLines)
        .set({ unitPriceGross: 1018 - taken.hake, lineTotal: 1018 - taken.hake })
        .where(eq(workingOrderLines.id, rows.hake));
    });
    return id;
  }

  async function ended(
    adjustmentId: string,
    workingOrderId: string,
    why: "replaced" | "dish_cancelled",
    dishName: string,
  ) {
    await withTransaction(db, (tx) =>
      endAdjustment(tx, { adjustmentId, workingOrderId, why, dishName }),
    );
  }

  async function twoBills() {
    const alex = await person("Alex");
    const regular = await seedReason(db);
    const mistake = await seedReason(db);

    // 10% then 20% on one Daily: the 20% replaces the 10% (D52).
    const first = await bill();
    const firstRows = {
      soup: await dailyRow(first.id, "Soup", 382, 382),
      hake: await dailyRow(first.id, "Hake", 1018, 1018),
    };
    const tenPercent = await dailyDiscount(
      first.id,
      firstRows,
      { reason: regular, by: alex, percentBp: 1000, at: "2026-09-15T18:01:00.000Z" },
      { soup: 38, hake: 102 },
    );
    await ended(tenPercent, first.id, "replaced", "Daily");
    const twentyPercent = await dailyDiscount(
      first.id,
      firstRows,
      { reason: regular, by: alex, percentBp: 2000, at: "2026-09-15T18:02:00.000Z" },
      { soup: 76, hake: 204 },
    );

    // 50% on a Daily whose Hake is then cancelled: the 50% ends first, and the cancel records 8.00
    // (D48).
    const second = await bill();
    const secondRows = {
      soup: await dailyRow(second.id, "Soup", 382, 382),
      hake: await dailyRow(second.id, "Hake", 1018, 1018),
    };
    const half = await dailyDiscount(
      second.id,
      secondRows,
      { reason: regular, by: alex, percentBp: 5000, at: "2026-09-15T18:03:00.000Z" },
      { soup: 191, hake: 509 },
    );
    await ended(half, second.id, "dish_cancelled", "Hake");
    const cancel = await adjust({
      bill: second.id,
      reason: mistake,
      reasonName: "Mistake",
      action: "cancel",
      line: { id: secondRows.hake, name: "Hake", list: "10.18", creditedTo: alex, stage: "fired" },
      before: "14.00",
      after: "6.00",
      nominal: "10.18",
      by: alex,
      at: "2026-09-15T18:04:00.000Z",
    });
    return { alex, first, second, tenPercent, twentyPercent, half, cancel };
  }

  it("counts the 20% that replaced a 10% on one Daily as 2.80, and a 50% Daily's cancelled Hake as the cancel's 8.00, not the 7.00", async () => {
    await twoBills();

    const read = await report();

    expect(read.overall.byAction).toEqual({
      cancel: tally(1, "8.00", "10.18"),
      comp: NONE,
      discount_percent: tally(1, "2.80", "0.00"),
      discount_amount: NONE,
    });
    expect(read.overall).toMatchObject(tally(2, "10.80", "10.18"));
  });

  it("counts a 50% Daily whose Soup's 1.91 alone came off as the Hake's 5.09 that still stands, listing its 7.00", async () => {
    const alex = await person("Alex");
    const regular = await seedReason(db);
    const one = await bill();
    const rows = {
      soup: await dailyRow(one.id, "Soup", 382, 382),
      hake: await dailyRow(one.id, "Hake", 1018, 1018),
    };
    const half = await dailyDiscount(
      one.id,
      rows,
      { reason: regular, by: alex, percentBp: 5000, at: "2026-09-15T18:03:00.000Z" },
      { soup: 191, hake: 509 },
    );
    await withTransaction(db, (tx) =>
      endAdjustment(tx, {
        adjustmentId: half,
        workingOrderId: one.id,
        why: "extras_changed",
        dishName: "Soup",
        lineId: rows.soup,
        lineIds: [rows.soup],
      }),
    );

    const read = await report();

    expect(read.overall.byAction.discount_percent).toEqual(tally(1, "5.09", "0.00"));
    expect(read.overall).toMatchObject(tally(1, "5.09", "0.00"));
    expect((await entries()).map(({ id, reduction }) => ({ id, reduction }))).toEqual([
      { id: half, reduction: "7.00" },
    ]);

    await withTransaction(db, (tx) =>
      endAdjustment(tx, {
        adjustmentId: half,
        workingOrderId: one.id,
        why: "extras_changed",
        dishName: "Hake",
        lineId: rows.hake,
        lineIds: [rows.hake],
      }),
    );

    expect((await report()).overall).toMatchObject(NONE);
  });

  it("still counts what stands of a Daily's 50% given again through its notice, beside the record that gives it again", async () => {
    const alex = await person("Alex");
    const regular = await seedReason(db);
    const one = await bill();
    const rows = {
      soup: await dailyRow(one.id, "Soup", 382, 382),
      hake: await dailyRow(one.id, "Hake", 1018, 1018),
    };
    const half = await dailyDiscount(
      one.id,
      rows,
      { reason: regular, by: alex, percentBp: 5000, at: "2026-09-15T18:03:00.000Z" },
      { soup: 191, hake: 509 },
    );
    await withTransaction(db, (tx) =>
      endAdjustment(tx, {
        adjustmentId: half,
        workingOrderId: one.id,
        why: "extras_changed",
        dishName: "Soup",
        lineId: rows.soup,
        lineIds: [rows.soup],
      }),
    );
    const again = await adjust({
      bill: one.id,
      reason: regular,
      reasonName: "Regular",
      action: "discount_percent",
      line: { name: "Daily", list: "3.82", creditedTo: alex, stage: "served" },
      percentBp: 5000,
      before: "3.82",
      after: "1.91",
      nominal: "3.82",
      by: alex,
      reapplies: half,
      at: "2026-09-15T18:05:00.000Z",
    });

    const read = await report();

    expect(read.overall.byAction.discount_percent).toEqual(tally(2, "7.00", "0.00"));
    expect((await entries()).map(({ id, reduction }) => ({ id, reduction }))).toEqual([
      { id: again, reduction: "1.91" },
      { id: half, reduction: "7.00" },
    ]);
  });

  it("still lists all four entries in the drill-down", async () => {
    const day = await twoBills();

    const listed = await entries();

    expect(
      listed.map(({ id, action, reduction, workingOrderId }) => ({
        id,
        action,
        reduction,
        workingOrderId,
      })),
    ).toEqual([
      { id: day.cancel, action: "cancel", reduction: "8.00", workingOrderId: day.second.id },
      {
        id: day.half,
        action: "discount_percent",
        reduction: "7.00",
        workingOrderId: day.second.id,
      },
      {
        id: day.twentyPercent,
        action: "discount_percent",
        reduction: "2.80",
        workingOrderId: day.first.id,
      },
      {
        id: day.tenPercent,
        action: "discount_percent",
        reduction: "1.40",
        workingOrderId: day.first.id,
      },
    ]);
  });
});

describe("a discount given again on a reopened bill (plan D17)", () => {
  /** A 10% off a 40.00 bill, the record each invoice of the reopened bill writes naming the one
   * before it; answers the records, oldest first. */
  async function reopened(times: number, by: string, reason: AdjustmentReason) {
    const ids: string[] = [];
    for (let i = 0; i <= times; i += 1) {
      const visit = await bill();
      ids.push(
        await adjust({
          bill: visit.id,
          reason,
          reasonName: "Regular",
          action: "discount_percent",
          percentBp: 1000,
          before: "40.00",
          after: "36.00",
          nominal: "40.00",
          by,
          ...(i === 0 ? {} : { reapplies: ids[i - 1]! }),
          at: `2026-09-15T18:0${i}:00.000Z`,
        }),
      );
    }
    return ids;
  }

  it("counts a 10% given again once, as the reopened bill's record, beside a comp on a bill never reopened", async () => {
    const alex = await person("Alex");
    const regular = await seedReason(db);
    const [, again] = await reopened(1, alex, regular);
    const other = await bill();
    const comp = await adjust({
      bill: other.id,
      reason: regular,
      reasonName: "Regular",
      action: "comp",
      line: { name: "Steak", list: "25.00", creditedTo: alex, stage: "served" },
      before: "25.00",
      after: "0.00",
      nominal: "25.00",
      by: alex,
      at: "2026-09-15T19:00:00.000Z",
    });

    const read = await report();

    expect(read.overall).toMatchObject(tally(2, "29.00", "0.00"));
    expect(read.overall.byAction.discount_percent).toEqual(tally(1, "4.00", "0.00"));
    expect(read.overall.byStage).toEqual({
      beforeFiring: NONE,
      afterFiring: NONE,
      afterServing: tally(1, "25.00", "0.00"),
      billDiscount: tally(1, "4.00", "0.00"),
    });
    expect((await entries()).map(({ id }) => id)).toEqual([comp, again]);
  });

  it("counts a 10% given again on a bill reopened twice once, as the last record", async () => {
    const alex = await person("Alex");
    const regular = await seedReason(db);
    const [, , last] = await reopened(2, alex, regular);

    const read = await report();

    expect(read.overall).toMatchObject(tally(1, "4.00", "0.00"));
    expect(personRow(read, alex).byAction.discount_percent).toEqual(tally(1, "4.00", "0.00"));
    expect((await entries()).map(({ id }) => id)).toEqual([last]);
  });
});
