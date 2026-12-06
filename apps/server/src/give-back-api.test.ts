import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
  floorZones,
  invoiceCorrections,
  refunds,
  sales,
  tenders,
  workingOrderLines,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import { filedInvoiceOf, filedInvoicesOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { refusedByAeat } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { loginWithPin } from "@waitron/identity";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  createDepartment,
  createServiceZone,
  setProfileServiceAccess,
} from "@waitron/venue-service";
import { DEVICE_COOKIE } from "./device-session.js";
import type { GiveBackView } from "./give-back-read.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { openedCorrection, previewedSplit } from "./testing/invoice-correction.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { BASIC_ACTIONS } from "./testing/session-device.js";
import { SESSION_COOKIE } from "./till-session.js";

let advanceVenue: AdvanceVenue;
/** A till of its own, signed in, whose profile serves only a zone where no test sells. */
let zonedTill: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
    const profileId = await withTransaction(db, async (tx) => {
      const department = await createDepartment(tx, { name: "Interior", orderStart: "table" });
      const zone = await createServiceZone(tx, { name: "Interior", departmentId: department.id });
      const [profile] = await seedDeviceProfiles(tx, {
        name: "Zoned till",
        formFactor: "pos",
        capabilities: [...BASIC_ACTIONS, "open-cash-drawer", "take-cash"],
      });
      const [policy] = await tx
        .select({ departmentId: floorZones.departmentId })
        .from(floorZones)
        .where(eq(floorZones.id, zone.id));
      await setProfileServiceAccess(tx, profile!.id, {
        departmentId: policy!.departmentId,
        allowedZoneIds: [zone.id],
        startingZoneId: zone.id,
      });
      return profile!.id;
    });
    const device = await enrolDeviceForTest(db, advanceVenue.venue.cfg, {
      name: "Zoned till",
      profileId,
    });
    const session = await withTransaction(db, (tx) =>
      loginWithPin(tx, {
        deviceId: device.deviceId,
        personId: advanceVenue.venue.operatorId,
        pin: "5555",
      }),
    );
    zonedTill = `${SESSION_COOKIE}=${session.token}; ${DEVICE_COOKIE}=${device.deviceId}.${device.token}`;
  },
});

const venue = () => advanceVenue.venue;
const { seated, advance, payRest, restId, giveBack, refundsOf, exampleTable } = advanceBills(
  () => advanceVenue,
);

const read = (saleId: string, cookie = venue().cookie) =>
  send(venue().app, cookie, "GET", `/api/transactions/${saleId}/give-back`);
const preview = (saleId: string, body: Record<string, unknown>, cookie = venue().cookie) =>
  send(venue().app, cookie, "POST", `/api/transactions/${saleId}/give-back/preview`, {
    extra: "0.00",
    way: "cash",
    ...body,
  });

/** Rows a give-back could write: refunds, corrections and sales. */
async function rowCount(): Promise<number> {
  return inTx(venue(), async (tx) => {
    const refundRows = await tx.select({ id: refunds.id }).from(refunds);
    const correctionRows = await tx.select({ id: invoiceCorrections.id }).from(invoiceCorrections);
    const saleRows = await tx.select({ id: sales.id }).from(sales);
    return refundRows.length + correctionRows.length + saleRows.length;
  });
}

/** The sales correcting `saleId`, oldest first. */
async function correctivesOf(saleId: string): Promise<string[]> {
  const rows = await inTx(venue(), (tx) =>
    tx
      .select({ id: sales.id })
      .from(sales)
      .where(eq(sales.correctsSaleId, saleId))
      .orderBy(sql`${sales}.rowid`),
  );
  return rows.map((row) => row.id);
}

describe("GET /api/transactions/:saleId/give-back and its preview", () => {
  it("answers the read and a preview, writing nothing", async () => {
    const billId = await seated("Salad bowl");
    await payRest(billId, "20.00");
    const saleId = await restId(billId);
    const before = await rowCount();
    const view = await read(saleId);
    expect(view.status, JSON.stringify(view.json)).toBe(200);
    expect(view.json).toMatchObject({
      ways: [{ way: "cash", moneyLeft: "20.00" }],
      choices: { goodwill: { available: true, reason: null } },
      underWay: null,
    });
    expect(await preview(saleId, { purpose: "goodwill", amount: "5.00" })).toEqual({
      status: 200,
      json: {
        parts: [{ kind: "correction", amount: "5.00", way: "cash", lineIds: [] }],
        leftUnderWay: "0.00",
        needs: ["sale.refund", "sale.rectify"],
        manual: false,
      },
    });
    expect(await rowCount()).toBe(before);
  });

  it("shows each sold dish's saved staff option labels on its own refund row", async () => {
    const billId = await seated("Salad bowl", "Salad bowl");
    await inTx(venue(), async (tx) => {
      for (const [lineNo, label] of [
        [1, "No onion"],
        [2, "Extra onion"],
      ] as const) {
        await tx
          .update(workingOrderLines)
          .set({
            optionSnapshots: [
              {
                listName: { en: "Toppings" },
                listCustomerName: null,
                listKitchenName: null,
                labelName: { en: label },
                labelCustomerName: { en: "Guest wording" },
                labelKitchenName: "Kitchen wording",
              },
            ],
          })
          .where(
            and(eq(workingOrderLines.workingOrderId, billId), eq(workingOrderLines.lineNo, lineNo)),
          );
      }
    });
    await payRest(billId, "40.00");
    const view = await read(await restId(billId));
    expect(view.status, JSON.stringify(view.json)).toBe(200);
    expect((view.json as unknown as GiveBackView).lines).toMatchObject([
      { optionLabels: ["No onion"] },
      { optionLabels: ["Extra onion"] },
    ]);
  });

  it("offers goodwill on a receipt AEAT refused, and answers a wait with 409 and its code, as the read shows it", async () => {
    const billId = await seated("Salad bowl");
    await payRest(billId, "20.00");
    const saleId = await restId(billId);
    await inTx(venue(), (tx) => refusedByAeat(tx, saleId));
    expect((await read(saleId)).json).toMatchObject({
      choices: { goodwill: { available: true, reason: null } },
    });
    expect(await preview(saleId, { purpose: "goodwill", amount: "5.00" })).toMatchObject({
      status: 200,
      json: { parts: [{ kind: "correction", amount: "5.00", way: "cash", lineIds: [] }] },
    });
    const [adjustment] = await inTx(venue(), (tx) => listAdjustmentReasons(tx));
    const correctionId = await openedCorrection(
      venue(),
      saleId,
      {
        submissionId: randomUUID(),
        gross: "5.00",
        reasonId: adjustment!.id,
        note: "Cold",
        expectedSplit: await previewedSplit(venue(), saleId, { gross: "5.00" }),
        override: { personId: venue().adminId, pin: "1234" },
      },
      venue().cookie,
    );
    const reason = {
      code: "invoice_correction.already_open",
      params: { saleId, correctionId },
    };
    expect((await read(saleId)).json).toMatchObject({
      choices: { goodwill: { available: false, reason } },
    });
    expect(await preview(saleId, { purpose: "goodwill", amount: "5.00" })).toEqual({
      status: 409,
      json: reason,
    });
  });

  it("refuses a till whose profile does not serve the receipt's zone", async () => {
    const billId = await seated("Salad bowl");
    await payRest(billId, "20.00");
    const saleId = await restId(billId);
    const refusal = {
      status: 403,
      json: { code: "service_zone.not_allowed", params: { zoneId: venue().zoneId } },
    };
    expect(await read(saleId, zonedTill)).toEqual(refusal);
    expect(await preview(saleId, { purpose: "goodwill", amount: "5.00" }, zonedTill)).toEqual(
      refusal,
    );
  });

  it("refuses a till outside the table's zone a refund at the deposit's address naming the table ticket's correction: the deposit's scope holds the bill it was paid on", async () => {
    const { saleId, advanceId } = await exampleTable("card", "cash");
    await giveBack(saleId, "55.00");
    const [card] = await inTx(venue(), (tx) =>
      tx.select({ id: tenders.id }).from(tenders).where(eq(tenders.saleId, advanceId)),
    );
    const [correction] = await inTx(venue(), (tx) =>
      tx
        .select({ id: invoiceCorrections.id })
        .from(invoiceCorrections)
        .where(eq(invoiceCorrections.originalSaleId, saleId)),
    );

    const refused = await send(
      venue().app,
      zonedTill,
      "POST",
      `/api/transactions/${advanceId}/refunds`,
      {
        submissionId: randomUUID(),
        tenderId: card!.id,
        appliedAmount: "5.50",
        tipAmount: "0.00",
        reason: "Sent back",
        manualConfirmed: true,
        invoiceCorrectionId: correction!.id,
        override: { personId: venue().adminId, pin: "1234" },
      },
    );

    expect(refused).toEqual({
      status: 403,
      json: { code: "service_zone.not_allowed", params: { zoneId: venue().zoneId } },
    });
    expect(await refundsOf(advanceId)).toEqual([]);
  });

  it("refuses a malformed request naming its field", async () => {
    const billId = await seated("Salad bowl");
    await payRest(billId, "20.00");
    const saleId = await restId(billId);
    const receipt = (await read(saleId)).json as unknown as GiveBackView;
    const lineId = receipt.lines[0]!.id;
    const dishes = { purpose: "dishes", amount: "5.00", lineIds: [lineId] };
    const counted = { ...dishes, portionCounts: { [lineId]: 1 } };
    for (const [body, field] of [
      [{ purpose: "tip", amount: "5.00" }, "purpose"],
      [{ purpose: "goodwill", amount: "0.00" }, "amount"],
      [{ purpose: "goodwill", amount: "5.00", way: "card" }, "way"],
      [{ purpose: "goodwill", amount: "5.00", way: undefined }, "way"],
      [{ purpose: "goodwill", amount: "5.00", fromCancel: ["not an id"] }, "fromCancel"],
      [{ purpose: "dishes", amount: "5.00", lineIds: [lineId, lineId] }, "lineIds"],
      [{ purpose: "dishes", amount: "5.00" }, "lineIds"],
      [{ purpose: "extra", amount: "1.00", extra: "1.00" }, "extra"],
      [{ ...dishes, portionCounts: null }, "portionCounts"],
      [{ ...dishes, portionCounts: { [lineId]: 1.5 } }, "portionCounts"],
      [{ ...dishes, portionCounts: {} }, "portionCounts"],
      [{ ...dishes, allocation: { [lineId]: { count: 1, cents: 500 } } }, "allocation"],
      [{ ...counted, allocation: [] }, "allocation"],
      [{ ...counted, allocation: { [lineId]: null } }, "allocation"],
      [{ ...counted, allocation: { [lineId]: { count: 1, cents: 0 } } }, "allocation"],
      [{ ...counted, allocation: {} }, "allocation"],
    ] as const)
      expect(await preview(saleId, body), JSON.stringify(body)).toEqual({
        status: 400,
        json: { code: "management.request_invalid", params: { field } },
      });
  });
});

describe("POST …/give-back/preview on a part payment's ticket", () => {
  it("corrects goodwill before the table's receipt exists, waits while the records need checking, and refuses it once that receipt took the payment off with money left there", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advance(billId, "30.00");
    expect(await preview(advanceId, { purpose: "goodwill", amount: "10.00" })).toMatchObject({
      status: 200,
      json: { parts: [{ kind: "correction", amount: "10.00", way: "cash", lineIds: [] }] },
    });
    const unsound = vi.spyOn(venue().backend, "checkIntegrity").mockResolvedValue({
      ok: false,
      checked: 1,
      issues: [{ code: "predecessor-hash-mismatch", params: {} }],
    } as Awaited<ReturnType<ReturnType<typeof venue>["backend"]["checkIntegrity"]>>);
    onTestFinished(() => unsound.mockRestore());
    const unchecked = ((await read(advanceId)).json as unknown as GiveBackView).choices.goodwill
      .reason!;
    expect(unchecked).toMatchObject({
      code: "tender.refund_of_advance",
      params: { saleId: advanceId },
    });
    expect(await preview(advanceId, { purpose: "goodwill", amount: "10.00" })).toEqual({
      status: 409,
      json: unchecked,
    });
    unsound.mockRestore();
    await payRest(billId, "90.00");
    const finalSaleId = await restId(billId);
    const view = (await read(advanceId)).json as unknown as GiveBackView;
    const reason = view.choices.goodwill.reason!;
    expect(reason).toMatchObject({
      code: "advance.taken_off_final_invoice",
      params: { saleId: advanceId, finalSaleId, finalMoneyLeft: "90.00" },
    });
    expect(view.choices.dishes).toEqual({ available: false, reason });
    expect(view.choices.goodwill.available).toBe(false);
    expect(view.lines.map((line) => line.reason)).toEqual(view.lines.map(() => reason));
    expect(await preview(advanceId, { purpose: "goodwill", amount: "10.00" })).toEqual({
      status: 409,
      json: reason,
    });
  });
  it("once the table's ticket is given back to zero, gives the rest back on the advance's own ticket, filing it restated by substitution, and refuses a plain refund of its money", async () => {
    const billId = await seated("Grill for two");
    const advanceId = await advance(billId, "22.00");
    await payRest(billId, "50.00");
    const finalId = await restId(billId);

    const tableGiven = await giveBack(finalId, "50.00");
    expect(tableGiven.json).toMatchObject({
      parts: [{ kind: "correction", amount: "50.00", state: "completed" }],
    });
    const [toZero] = await correctivesOf(finalId);
    expect(filedInvoiceOf(venue().db, toZero!)).toMatchObject({
      kind: "R5",
      correctionKind: "I",
      total: "-50.00",
    });
    const [tender] = await inTx(venue(), (tx) =>
      tx.select({ id: tenders.id }).from(tenders).where(eq(tenders.saleId, advanceId)),
    );
    const plain = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/transactions/${advanceId}/refunds`,
      {
        submissionId: randomUUID(),
        tenderId: tender!.id,
        appliedAmount: "5.50",
        tipAmount: "0.00",
        reason: "Paid too much",
        override: { personId: venue().adminId, pin: "1234" },
      },
    );
    expect(plain.status, JSON.stringify(plain.json)).toBe(409);
    expect(plain.json).toMatchObject({
      code: "tender.refund_of_advance",
      params: { tenderId: tender!.id, saleId: advanceId },
    });

    const advanceGiven = await giveBack(advanceId, "5.50");

    expect(advanceGiven.json).toMatchObject({
      parts: [{ kind: "correction", amount: "5.50", state: "completed" }],
    });
    const [restated, ...more] = await correctivesOf(advanceId);
    expect(more).toEqual([]);
    const filed = filedInvoiceOf(venue().db, restated!);
    expect(filed).toMatchObject({ kind: "R5", correctionKind: "S", total: "16.50" });
    expect(filed.corrects.map((invoice) => invoice.number)).toEqual([
      filedInvoiceOf(venue().db, advanceId).number,
    ]);
    const [record] = filedInvoicesOf(venue().db, restated!, new Date());
    expect(record!.errors).toEqual([]);
    expect(record!.breakdown).toEqual([["10.00", "15.00", "1.50"]]);
    const [replaced] = venue().db.all<{ amounts: string }>(
      sql`select importe_rectificacion as amounts from verifactu_records where sale_id = ${restated!}`,
    );
    expect(JSON.parse(replaced!.amounts)).toEqual({
      BaseRectificada: "20.00",
      CuotaRectificada: "2.00",
    });
    const bill = await send(
      venue().app,
      venue().cookie,
      "GET",
      `/api/working-orders/${billId}/payments`,
    );
    expect(bill.status, JSON.stringify(bill.json)).toBe(200);
    expect(bill.json).toMatchObject({ received: "16.50" });
    expect(await refundsOf(advanceId)).toEqual([{ appliedAmount: 550, state: "completed" }]);
  });
});

describe("POST …/give-back/preview checks the records once", () => {
  it("on a part payment's ticket whose goodwill reaches the correction", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advance(billId, "30.00");
    const checks = vi.spyOn(venue().backend, "checkIntegrity");
    onTestFinished(() => checks.mockRestore());
    expect(await preview(advanceId, { purpose: "goodwill", amount: "10.00" })).toMatchObject({
      status: 200,
      json: { parts: [{ kind: "correction", amount: "10.00" }] },
    });
    expect(checks).toHaveBeenCalledTimes(1);
  });
});
