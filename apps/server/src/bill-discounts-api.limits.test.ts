import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  deleteAdjustmentReason,
  readAdjustmentSettings,
  saveAdjustmentSettings,
} from "@waitron/adjustments";
import { activityLog, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { discountRowsHeldOn } from "./testing/bill-discounts.js";
import { send } from "./testing/bill-venue.js";
import {
  billWith,
  inTx,
  PINS,
  provisionAdjustmentVenue,
  type AdjustmentVenue,
} from "./testing/adjustment-venue.js";
import {
  watchDerivations,
  watchedDerivationCount,
  watchedOrder,
} from "./testing/watched-scrypt.js";
import "./errors.js";

vi.mock("node:crypto", async (importOriginal) =>
  (await import("./testing/watched-scrypt.js")).watchedCrypto(await importOriginal()),
);

// Remove judges the held discounts it leaves by their reasons' limits, as the comp window judges a
// discount given (the watcher's ruling, 2026-11-30, A1621 7a fix round 4).
let venue: AdjustmentVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
    db.run(sql`update devices set receipt_printer_id = ${venue.printerId}`);
  },
});

const revisionOf = async (billId: string) =>
  (
    await inTx(venue, (tx) =>
      tx
        .select({ revision: workingOrders.revision })
        .from(workingOrders)
        .where(eq(workingOrders.id, billId)),
    )
  )[0]!.revision;

async function observed(billId: string) {
  return {
    submissionId: randomUUID(),
    expectedRevision: await revisionOf(billId),
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
  };
}

async function give(billId: string, body: Record<string, unknown>, cookie = venue.cookie.staff) {
  const given = await send(venue.app, cookie, "POST", `/api/working-orders/${billId}/adjustments`, {
    lineId: null,
    note: null,
    ...(await observed(billId)),
    ...body,
  });
  expect(given.status, JSON.stringify(given.json)).toBe(200);
}

const remove = (billId: string, discountId: string, body: object, cookie = venue.cookie.staff) =>
  send(venue.app, cookie, "DELETE", `/api/working-orders/${billId}/discounts/${discountId}`, body);

const held = (billId: string) => inTx(venue, (tx) => discountRowsHeldOn(tx, billId));
const shown = (billId: string) => inTx(venue, (tx) => storedOrderTotal(tx, billId));

const removedEntries = (billId: string) =>
  inTx(venue, (tx) =>
    tx
      .select({ personId: activityLog.personId, data: activityLog.data })
      .from(activityLog)
      .where(and(eq(activityLog.kind, "discount.removed"), eq(activityLog.subjectId, billId))),
  );

/** The reviewer's bill: four Steaks, 100.00, holding House 90% and then Guest complaint 50%, which
 * takes 5.00 of the 10.00 House leaves. Answers the bill and both discounts. */
async function houseThenComplaint(complaint: Record<string, unknown> = { percentBp: 5000 }) {
  const { billId } = await billWith(venue, [
    { name: "Steak" },
    { name: "Steak" },
    { name: "Steak" },
    { name: "Steak" },
  ]);
  await give(billId, {
    reasonId: venue.reasonId.house,
    action: "discount_percent",
    percentBp: 9000,
  });
  await give(billId, {
    reasonId: venue.reasonId.complaint,
    action: "discount_percent",
    ...complaint,
  });
  const rows = await held(billId);
  return {
    billId,
    house: rows.find(({ reasonId }) => reasonId === venue.reasonId.house)!,
    complaint: rows.find(({ reasonId }) => reasonId === venue.reasonId.complaint)!,
  };
}

describe("Remove reports each reason once, and which limit it passes", () => {
  const setLimit = (maxBillComp: string | null) =>
    inTx(venue, async (tx) =>
      saveAdjustmentSettings(
        tx,
        { maxBillComp: maxBillComp === null ? null : decimal(maxBillComp) },
        { expectedRevision: (await readAdjustmentSettings(tx)).revision, personId: null },
      ),
    );

  it("names Guest complaint once with its two discounts' 44.00 total, 14.00 over its 30.00 limit", async () => {
    const { billId, house, complaint } = await houseThenComplaint({ percentBp: 2000 });
    await give(billId, {
      reasonId: venue.reasonId.complaint,
      action: "discount_percent",
      percentBp: 3000,
    });
    expect(await shown(billId)).toBe("5.60");

    const refused = await remove(billId, house.id, await observed(billId));

    expect(refused.status, JSON.stringify(refused.json)).toBe(403);
    expect((refused.json as { params: unknown }).params).toEqual({
      approval: "limit",
      discounts: [
        {
          discountId: complaint.id,
          reasonId: venue.reasonId.complaint,
          takes: "44.00",
          over: "14.00",
        },
      ],
    });
  });

  it("says the bill's 40.00 limit is passed beside Guest complaint's own", async () => {
    await setLimit("100.00");
    try {
      const { billId, house, complaint } = await houseThenComplaint();
      await setLimit("40.00");

      const refused = await remove(billId, house.id, await observed(billId));

      expect((refused.json as { params: unknown }).params).toEqual({
        approval: "limit",
        discounts: [
          {
            discountId: complaint.id,
            reasonId: venue.reasonId.complaint,
            takes: "50.00",
            over: "20.00",
          },
        ],
        billLimit: "40.00",
      });
    } finally {
      await setLimit(null);
    }
  });

  it("says only the bill's 40.00 limit is passed when the discount that grows is under House, which has none", async () => {
    await setLimit("100.00");
    try {
      const { billId } = await houseThenComplaint({
        reasonId: venue.reasonId.house,
        percentBp: 5000,
      });
      const house = (await held(billId)).find(({ percentBp }) => percentBp === 9000)!;
      await setLimit("40.00");

      const refused = await remove(billId, house.id, await observed(billId));

      expect(refused.status, JSON.stringify(refused.json)).toBe(403);
      expect((refused.json as { params: unknown }).params).toEqual({
        approval: "limit",
        billLimit: "40.00",
      });
    } finally {
      await setLimit(null);
    }
  });
});

describe("Give a different discount asks for approval when it takes another held discount past its limit", () => {
  const replace = async (
    billId: string,
    replaced: string,
    body: Record<string, unknown> = {},
    cookie = venue.cookie.staff,
  ) =>
    send(venue.app, cookie, "POST", `/api/working-orders/${billId}/adjustments`, {
      lineId: null,
      note: null,
      reasonId: venue.reasonId.house,
      action: "discount_percent",
      percentBp: 100,
      replacesDiscountId: replaced,
      ...(await observed(billId)),
      ...body,
    });

  const COMPLAINT_PAST = () => ({
    approval: "limit",
    discounts: [
      {
        discountId: expect.any(String),
        reasonId: venue.reasonId.complaint,
        takes: "49.50",
        over: "19.50",
      },
    ],
  });

  it("refuses staff's House 1% in place of House 90%, which would leave Guest complaint's 50% taking 49.50, 19.50 over its 30.00 limit, changing nothing", async () => {
    const { billId, house, complaint } = await houseThenComplaint();
    const revision = await revisionOf(billId);

    const refused = await replace(billId, house.id);

    expect(refused.status, JSON.stringify(refused.json)).toBe(403);
    expect((refused.json as { params: unknown }).params).toEqual({
      ...COMPLAINT_PAST(),
      discounts: [{ ...COMPLAINT_PAST().discounts[0], discountId: complaint.id }],
    });
    expect((await held(billId)).map(({ id }) => id).sort()).toEqual(
      [house.id, complaint.id].sort(),
    );
    expect(await shown(billId)).toBe("5.00");
    expect(await revisionOf(billId)).toBe(revision);
  });

  it("previews it as needing an approver's PIN, naming Guest complaint", async () => {
    const { billId, house, complaint } = await houseThenComplaint();
    const { expectedRevision, expectedEdit } = await observed(billId);

    const preview = await send(
      venue.app,
      venue.cookie.staff,
      "POST",
      `/api/working-orders/${billId}/adjustments/preview`,
      {
        lineId: null,
        note: null,
        reasonId: venue.reasonId.house,
        action: "discount_percent",
        percentBp: 100,
        replacesDiscountId: house.id,
        expectedRevision,
        expectedEdit,
      },
    );

    expect(preview.status, JSON.stringify(preview.json)).toBe(200);
    expect(preview.json).toMatchObject({
      needsApproval: { by: "limit", permission: "adjustment.approve" },
      pastLimits: {
        discounts: [{ ...COMPLAINT_PAST().discounts[0], discountId: complaint.id }],
      },
    });
  });

  it("gives House 1% in its place with a manager's PIN, recording the manager as approver", async () => {
    const { billId, house, complaint } = await houseThenComplaint();

    const given = await replace(billId, house.id, {
      approver: { personId: venue.managerId, pin: PINS.manager },
    });

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    const rows = await held(billId);
    expect(rows.map(({ id }) => id)).toContain(complaint.id);
    expect(rows.map(({ id }) => id)).not.toContain(house.id);
    const added = rows.find(({ id }) => id !== complaint.id)!;
    expect(added).toMatchObject({ percentBp: 100, approvedBy: venue.managerId });
    expect(await shown(billId)).toBe("49.50");
  });

  it("lets a manager, who can approve discounts, give it with no PIN, recording no approver", async () => {
    const { billId, house, complaint } = await houseThenComplaint();

    const given = await replace(billId, house.id, {}, venue.cookie.manager);

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    const added = (await held(billId)).find(({ id }) => id !== complaint.id)!;
    expect(added).toMatchObject({ percentBp: 100, approvedBy: null });
    expect(await shown(billId)).toBe("49.50");
  });

  it("gives it with no PIN when Guest complaint holds 2.00 off, which stays within its limit", async () => {
    const { billId, house } = await houseThenComplaint({
      action: "discount_amount",
      amount: "2.00",
    });

    const given = await replace(billId, house.id);

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect(await shown(billId)).toBe("97.00");
  });
});

describe("Remove asks for approval when another held discount would pass its reason's limit", () => {
  it("refuses staff's Remove of House 90% that would leave Guest complaint's 50% taking 50.00, 20.00 over its 30.00 limit, changing nothing", async () => {
    const { billId, house, complaint } = await houseThenComplaint();
    expect(await shown(billId)).toBe("5.00");
    const revision = await revisionOf(billId);

    const refused = await remove(billId, house.id, await observed(billId));

    expect(refused.status, JSON.stringify(refused.json)).toBe(403);
    expect(refused.json).toMatchObject({
      code: "adjustment.approval_required",
      params: {
        approval: "limit",
        discounts: [
          {
            discountId: complaint.id,
            reasonId: venue.reasonId.complaint,
            takes: "50.00",
            over: "20.00",
          },
        ],
      },
    });
    expect((await held(billId)).map(({ id }) => id).sort()).toEqual(
      [house.id, complaint.id].sort(),
    );
    expect(await shown(billId)).toBe("5.00");
    expect(await revisionOf(billId)).toBe(revision);
    expect(await removedEntries(billId)).toEqual([]);
  });

  it("removes House 90% with a manager's PIN, leaving Guest complaint's 50% and 50.00, recording the manager as approver; the same request sent again is answered as before", async () => {
    const { billId, house, complaint } = await houseThenComplaint();
    const body = {
      ...(await observed(billId)),
      approver: { personId: venue.managerId, pin: PINS.manager },
    };

    const removed = await remove(billId, house.id, body);
    const again = await remove(billId, house.id, body);

    expect(removed.status, JSON.stringify(removed.json)).toBe(200);
    expect(again.status, JSON.stringify(again.json)).toBe(200);
    expect(again.json).toEqual(removed.json);
    expect((await held(billId)).map(({ id }) => id)).toEqual([complaint.id]);
    expect(await shown(billId)).toBe("50.00");
    expect(await revisionOf(billId)).toBe(body.expectedRevision + 1);
    expect(await removedEntries(billId)).toEqual([
      {
        personId: venue.staffId,
        data: {
          discountId: house.id,
          on: { kind: "bill", targetName: null },
          action: "discount_percent",
          percentBp: 9000,
          amount: null,
          left: null,
          approvedBy: venue.managerId,
        },
      },
    ]);
  });

  it("refuses the Remove with a PIN from staff who cannot approve, and with the manager's wrong PIN", async () => {
    const { billId, house } = await houseThenComplaint();

    const byStaff = await remove(billId, house.id, {
      ...(await observed(billId)),
      approver: { personId: venue.staffId, pin: PINS.staff },
    });
    const wrongPin = await remove(billId, house.id, {
      ...(await observed(billId)),
      approver: { personId: venue.managerId, pin: "0000" },
    });

    expect(byStaff.json).toMatchObject({ code: "adjustment.approval_required" });
    expect(wrongPin.json).toMatchObject({ code: "pin.invalid" });
    expect(await held(billId)).toHaveLength(2);
    expect(await removedEntries(billId)).toEqual([]);
  });

  it("lets a manager, who can approve discounts, remove House 90% with no PIN, recording no approver", async () => {
    const { billId, house, complaint } = await houseThenComplaint();

    const removed = await remove(billId, house.id, await observed(billId), venue.cookie.manager);

    expect(removed.status, JSON.stringify(removed.json)).toBe(200);
    expect((await held(billId)).map(({ id }) => id)).toEqual([complaint.id]);
    const [entry] = await removedEntries(billId);
    expect(entry!.personId).toBe(venue.managerId);
    expect(entry!.data).toMatchObject({ approvedBy: null });
  });

  describe("a PIN sent with a Remove that needs none", () => {
    afterEach(async () => {
      await watchedOrder();
    });

    it("is never checked, deriving no key, and the same Remove sent again derives none either", async () => {
      const { billId, house, complaint } = await houseThenComplaint({
        action: "discount_amount",
        amount: "2.00",
      });
      const body = {
        ...(await observed(billId)),
        approver: { personId: venue.managerId, pin: PINS.manager },
      };
      watchDerivations(PINS.manager);

      const removed = await remove(billId, house.id, body);
      const again = await remove(billId, house.id, body);

      expect(removed.status, JSON.stringify(removed.json)).toBe(200);
      expect(again.json).toEqual(removed.json);
      expect(watchedDerivationCount()).toBe(0);
      expect((await held(billId)).map(({ id }) => id)).toEqual([complaint.id]);
      expect(await revisionOf(billId)).toBe(body.expectedRevision + 1);
    });

    it("is checked when the Remove needs it", async () => {
      const { billId, house } = await houseThenComplaint();
      watchDerivations(PINS.manager);

      const removed = await remove(billId, house.id, {
        ...(await observed(billId)),
        approver: { personId: venue.managerId, pin: PINS.manager },
      });

      expect(removed.status, JSON.stringify(removed.json)).toBe(200);
      expect(watchedDerivationCount()).toBe(1);
    });
  });

  it("removes House 90% with no PIN when Guest complaint holds 2.00 off, which stays 2.00 within its limit", async () => {
    const { billId, house, complaint } = await houseThenComplaint({
      action: "discount_amount",
      amount: "2.00",
    });

    const removed = await remove(billId, house.id, await observed(billId));

    expect(removed.status, JSON.stringify(removed.json)).toBe(200);
    expect((await held(billId)).map(({ id }) => id)).toEqual([complaint.id]);
    expect(await shown(billId)).toBe("98.00");
  });

  it("removes House 90% with no PIN when a manager's approved Guest complaint 40.00 off, past its limit, takes the same 40.00 after", async () => {
    const { billId } = await billWith(venue, [
      { name: "Steak" },
      { name: "Steak" },
      { name: "Steak" },
      { name: "Steak" },
    ]);
    await give(
      billId,
      { reasonId: venue.reasonId.complaint, action: "discount_amount", amount: "40.00" },
      venue.cookie.manager,
    );
    await give(billId, {
      reasonId: venue.reasonId.house,
      action: "discount_percent",
      percentBp: 1000,
    });
    const house = (await held(billId)).find(({ reasonId }) => reasonId === venue.reasonId.house)!;

    const removed = await remove(billId, house.id, await observed(billId));

    expect(removed.status, JSON.stringify(removed.json)).toBe(200);
    expect(await shown(billId)).toBe("60.00");
  });

  it("judges Guest complaint by the limit it was given under once its reason is deleted", async () => {
    const { billId, house, complaint } = await houseThenComplaint();
    await inTx(venue, (tx) => deleteAdjustmentReason(tx, venue.reasonId.complaint));

    const refused = await remove(billId, house.id, await observed(billId));

    expect(refused.json).toMatchObject({
      code: "adjustment.approval_required",
      params: {
        discounts: [
          {
            discountId: complaint.id,
            reasonId: venue.reasonId.complaint,
            takes: "50.00",
            over: "20.00",
          },
        ],
      },
    });
  });
});
