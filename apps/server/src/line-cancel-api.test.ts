import { settleCancelledCash } from "./testing/cancel-line.js";
import {
  expectClosedByButton,
  expectStillOpen,
  pressClose,
} from "./testing/exactly-paid-fixture.js";
import { setMadeHere } from "./testing/made-here-fixture.js";
import { ensureFixtureJobRole, seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { observedPaymentSender } from "./testing/bill-payment-fixture.js";
import { readBillEditState } from "./bill-editing.js";
import { clockDayAfter } from "./testing/later-sale-date-fixture.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { adjustments, createAdjustmentReason } from "@waitron/adjustments";
import {
  billPayments,
  deviceProfiles,
  devices,
  lineServiceCancellations,
  orderEvents,
  parties,
  printJobs,
  products,
  roles,
  saleLines,
  sales,
  serviceCommands,
  tenders,
  ticketItems,
  workingOrderLines,
  workingOrders,
  withTransaction,
  withFoldedPersonChanges,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createProduct, createUnit } from "@waitron/menu";
import { createPinThrottle, tillSessions, persons, setProfileAdmission } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { listDepartments, setProfileServiceAccess, setRoutingCell } from "@waitron/venue-service";
import { readCancellationContext } from "./line-cancel-context.js";
import { readBillFiling, refundValueIn } from "./cancellation-refund-value.js";
import { AppError } from "@waitron/shared";

import { recordAttendanceFact } from "./attendance-capture.js";
import { mountTillApi } from "./till-api.js";
import { createStation } from "./kitchen.js";
import { storePrepayMadeHere } from "./made-here.js";
import { offerProducts } from "./testing/zone-offers.js";
import { advanceTicketItem } from "./working-order-kitchen-service.js";
import { parkOrder } from "./working-order-open.js";
import { fireLines, unsentDishLines } from "./working-order-kitchen-fire.js";
import { markServed } from "./working-order-serving.js";
import { splitLinesWithinOrder } from "./working-order-transfer.js";
import {
  billWith,
  inTx,
  PINS,
  provisionAdjustmentVenue,
  rowsOf,
  type AdjustmentVenue,
} from "./testing/adjustment-venue.js";
import { cashPayment, fiscalRecordCount, send as rawPaymentSend } from "./testing/bill-venue.js";
import { createZone } from "./testing/service-zone.js";
import {
  watchDerivationsAndLock,
  watchedDerivationCount,
  watchedOrder,
} from "./testing/watched-scrypt.js";

vi.mock("node:crypto", async (importOriginal) =>
  (await import("./testing/watched-scrypt.js")).watchedCrypto(await importOriginal()),
);

let venue: AdjustmentVenue;

async function payCash(billId: string, amount: string) {
  const paid = await cashPayment(venue, venue.cookie.staff, billId, amount);
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
}
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
    await inTx(venue, async (tx) => {
      const station = await createStation(tx, { name: "Extra preparation" });
      await setRoutingCell(
        tx,
        { row: { kind: "product", productId: venue.olivesId }, zoneId: null },
        { kind: "station", stationId: station.id },
      );
    });
  },
});
afterEach(async () => {
  await watchedOrder();
  vi.restoreAllMocks();
});

async function fixture(release: "hold" | "fire" = "hold", madeHere = false) {
  const p = await billWith(
    madeHere ? { ...venue, cfg: { ...venue.cfg, sendingDeviceId: venue.deviceId } } : venue,
    [{ name: "Pizza", quantity: "2", olives: 2 }, { name: "Water" }],
    { release, shape: "grouped" },
  );
  const [parent, extra, water] = await rowsOf(venue, p.billId);
  return { ...p, parent: parent!, extra: extra!, water: water! };
}
async function startedFixture() {
  const p = await fixture("fire");
  const [extra] = await venue.db
    .select()
    .from(ticketItems)
    .where(eq(ticketItems.workingOrderLineId, p.extra.id));
  await inTx(venue, (tx) => advanceTicketItem(tx, extra!.id, "preparing"));
  return p;
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
const path = (p: Fixture, read = false) =>
  `/api/parties/${p.partyId}/lines/${p.parent.id}/${read ? "cancellation" : "cancel-item"}`;
async function bodyFor(p: Fixture, overrides: Record<string, unknown> = {}) {
  const [party] = await venue.db.select().from(parties).where(eq(parties.id, p.partyId));
  const [bill] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, p.billId));
  return {
    quantity: "2",
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, p.billId)),
    outcome: "remove_charge",
    expectedPartyRevision: party!.revision,
    expectedBillRevision: bill!.revision,
    expectedContext: await readCancellationContext(venue.db, p.partyId, p.parent.id),
    submissionId: randomUUID(),
    reasonId: venue.reasonId.houseVoid,
    ...overrides,
  };
}
function post(p: Fixture, body: unknown, cookie = venue.cookie.staff, app = venue.app) {
  return send(app, cookie, "POST", path(p), body);
}
async function frozen() {
  return {
    bills: await venue.db.select().from(workingOrders).orderBy(workingOrders.id),
    lines: await venue.db.select().from(workingOrderLines).orderBy(workingOrderLines.id),
    parties: await venue.db.select().from(parties).orderBy(parties.id),
    tickets: await venue.db.select().from(ticketItems).orderBy(ticketItems.id),
    cancellations: await venue.db
      .select()
      .from(lineServiceCancellations)
      .orderBy(lineServiceCancellations.lineId),
    adjustments: await venue.db.select().from(adjustments).orderBy(adjustments.id),
    commands: await venue.db.select().from(serviceCommands).orderBy(serviceCommands.id),
    jobs: await venue.db.select().from(printJobs).orderBy(printJobs.id),
    sales: await venue.db.select().from(sales).orderBy(sales.id),
    saleLines: await venue.db.select().from(saleLines).orderBy(saleLines.id),
    tenders: await venue.db.select().from(tenders).orderBy(tenders.id),
    payments: await venue.db.select().from(billPayments).orderBy(billPayments.id),
  };
}
async function notedVoidReason() {
  return inTx(venue, (tx) =>
    createAdjustmentReason(tx, {
      name: `Cancel-key-${randomUUID()}`,
      names: { en: "Noted void", es: "ES noted void" },
      kind: "void",
      actions: ["cancel"],
      maxPercentBp: null,
      maxAmount: null,

      noteRequired: true,
    }),
  );
}

async function counterFixture() {
  const offers = await inTx(venue, (tx) => offerProducts(tx));
  const id = randomUUID();
  const table = await fixture("fire");
  const [dish] = await venue.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.id, table.parent.id));
  await parkOrder({ db: venue.db }, venue.cfg, {
    id,
    zoneId: offers.zoneId,
    lines: [{ menuItemId: offers.offerFor(dish!.productId!), quantity: "1" }],
  });
  const [line] = await venue.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, id));
  await inTx(venue, async (tx) => fireLines(tx, venue.cfg, id, await unsentDishLines(tx, id)));
  return { id, line: line!, table, zoneId: offers.zoneId };
}

describe("the public cancellation read and command", () => {
  it.each(["GET", "POST"])(
    "checks Counter take-orders, admission and zone for %s before acting",
    async (method) => {
      const { id, line } = await counterFixture();
      const path = `/api/working-orders/${id}/lines/${line.id}/${method === "GET" ? "cancellation" : "cancel-item"}`;
      const context = await readCancellationContext(venue.db, { billId: id }, line.id);
      const body =
        method === "GET"
          ? undefined
          : {
              expectedEdit: null,
              expectedBillRevision: 0,
              expectedContext: context,
              quantity: "1",
              outcome: "remove_charge",
              submissionId: randomUUID(),
            };
      const [device] = await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId));
      const [profile] = await venue.db
        .select()
        .from(deviceProfiles)
        .where(eq(deviceProfiles.id, device!.deviceProfileId));
      const elsewhere = await inTx(venue, (tx) =>
        createZone(tx, { name: `Elsewhere-${randomUUID()}` }),
      );
      const [department] = await listDepartments(venue.db);
      const call = () => send(venue.app, venue.cookie.staff, method, path, body);
      const before = await frozen();
      try {
        await inTx(venue, (tx) =>
          tx
            .update(deviceProfiles)
            .set({ capabilities: [] })
            .where(eq(deviceProfiles.id, profile!.id)),
        );
        expect((await call()).json).toMatchObject({ code: "device.forbidden_action" });
        await inTx(venue, (tx) =>
          tx
            .update(deviceProfiles)
            .set({ capabilities: profile!.capabilities })
            .where(eq(deviceProfiles.id, profile!.id)),
        );
        await inTx(venue, (tx) =>
          setProfileAdmission(tx, profile!.id, {
            admittedStaffRoleIds: [],
          }),
        );
        expect((await call()).json).toMatchObject({ code: "device_profile.not_admitted" });
        await inTx(venue, async (tx) =>
          setProfileAdmission(tx, profile!.id, {
            admittedStaffRoleIds: [await ensureFixtureJobRole(tx)],
          }),
        );
        await inTx(venue, (tx) =>
          setProfileServiceAccess(tx, profile!.id, {
            departmentId: department!.id,
            allowedZoneIds: [elsewhere.id],
            startingZoneId: elsewhere.id,
          }),
        );
        expect((await call()).json).toMatchObject({ code: "service_zone.not_allowed" });
        expect(await frozen()).toEqual(before);
      } finally {
        await inTx(venue, (tx) =>
          tx
            .update(deviceProfiles)
            .set({ capabilities: profile!.capabilities })
            .where(eq(deviceProfiles.id, profile!.id)),
        );
        await inTx(venue, async (tx) =>
          setProfileAdmission(tx, profile!.id, {
            admittedStaffRoleIds: [await ensureFixtureJobRole(tx)],
          }),
        );
        await inTx(venue, (tx) =>
          setProfileServiceAccess(tx, profile!.id, {
            departmentId: null,
            allowedZoneIds: null,
            startingZoneId: null,
          }),
        );
      }
      expect((await call()).status).toBe(200);
    },
  );

  it.each(["GET", "POST"])("keeps placed Counter bills frozen on %s", async (method) => {
    const { id, line } = await counterFixture();
    const context = await readCancellationContext(venue.db, { billId: id }, line.id);
    await inTx(venue, (tx) =>
      tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, id)),
    );
    const before = await frozen();
    const answer = await send(
      venue.app,
      venue.cookie.staff,
      method,
      `/api/working-orders/${id}/lines/${line.id}/${method === "GET" ? "cancellation" : "cancel-item"}`,
      method === "GET"
        ? undefined
        : {
            expectedEdit: null,
            expectedBillRevision: 0,
            expectedContext: context,
            quantity: "1",
            outcome: "remove_charge",
            submissionId: randomUUID(),
          },
    );
    expect(answer.status).toBe(409);
    expect(answer.json).toMatchObject({ code: "working_order.not_open" });
    expect(await frozen()).toEqual(before);
  });

  it("cancels a sent Counter dish through its bill without a party observation, and replays it", async () => {
    const { id, line, table } = await counterFixture();
    const base = `/api/working-orders/${id}/lines/${line!.id}`;
    const read = await send(venue.app, venue.cookie.staff, "GET", `${base}/cancellation`);
    expect(read.status).toBe(200);
    const observation = read.json as unknown as {
      billRevision: number;
      context: Awaited<ReturnType<typeof readCancellationContext>>;
    };
    expect(observation).toMatchObject({
      billId: id,
      billRevision: 0,
      context: { billStatus: "open", stage: "not_started" },
    });
    const command = {
      expectedEdit: null,
      quantity: "1",
      outcome: "remove_charge",
      expectedBillRevision: observation.billRevision,
      expectedContext: observation.context,
      submissionId: randomUUID(),
    };
    const first = await send(venue.app, venue.cookie.staff, "POST", `${base}/cancel-item`, command);
    expect(first.status).toBe(200);
    expect(
      (await send(venue.app, venue.cookie.staff, "POST", `${base}/cancel-item`, command)).json,
    ).toEqual(first.json);
    expect(
      await venue.db.select().from(workingOrderLines).where(eq(workingOrderLines.id, line!.id)),
    ).toEqual([]);
    const after = await frozen();
    expect(after.bills.find((bill) => bill.id === id)?.status).toBe("abandoned");
    expect(after.sales.filter((sale) => sale.workingOrderId === id)).toEqual([]);
    const wrong = await send(
      venue.app,
      venue.cookie.staff,
      "GET",
      `/api/working-orders/${id}/lines/${table.parent.id}/cancellation`,
    );
    expect(wrong.status).toBe(404);
    expect(wrong.json).toEqual({
      code: "tab.line_not_found",
      params: { tabId: id, lineId: table.parent.id },
    });
  });

  it.each([
    ["1", false],
    ["2", false],
    ["1", true],
    ["2", true],
  ] as const)(
    "refuses HTTP cancellation beyond the unserved paid remainder (served %s, refund %s)",
    async (quantity, refundHandoff) => {
      const p = await fixture("fire");
      await payCash(p.billId, "26.00");
      await inTx(venue, async (tx) => {
        const [party] = await tx.select().from(parties).where(eq(parties.id, p.partyId));
        await markServed(tx, venue.cfg, p.partyId, [{ lineId: p.parent.id, quantity }], {
          expectedPartyRevision: party!.revision,
          submissionId: randomUUID(),
          operatorId: venue.staffId,
        });
      });
      const body = await bodyFor(p, { outcome: "keep_charge", refundHandoff });
      const before = await frozen();
      const refused = await post(p, body, venue.cookie.manager);
      expect(refused.status).toBe(400);
      expect(refused.json).toEqual({
        code: "adjustment.quantity_invalid",
        params: { workingOrderId: p.billId, lineNo: p.parent.lineNo, quantity: "2" },
      });
      expect(await frozen()).toEqual(before);
    },
  );

  it("refuses the paid refund handoff without refund permission before cancelling food", async () => {
    const p = await fixture();
    await payCash(p.billId, "26.00");
    const body = await bodyFor(p, { outcome: "keep_charge", refundHandoff: true });
    const before = await frozen();
    const answer = await post(p, body);
    expect(answer.status).toBe(403);
    expect(answer.json).toMatchObject({ code: "authorization.not_permitted" });
    expect(await frozen()).toEqual(before);
  });

  async function paidFixture() {
    const p = await fixture();
    await payCash(p.billId, "26.00");
    return p;
  }
  it("reopens a paid bill once for one portion and corrects once at refund", async () => {
    const p = await paidFixture();
    const body = await bodyFor(p, { quantity: "1" });
    const before = await frozen();
    const answer = await post(p, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const after = await frozen();
    expect(after.bills.find((bill) => bill.id === p.billId)?.status).toBe("open");
    expect(after.adjustments.filter((row) => row.workingOrderId === p.billId)).toMatchObject([
      { action: "cancel", lineId: p.parent.id, quantity: 1000, reduction: 1200, chargeKept: false },
    ]);
    for (const key of ["sales", "saleLines", "tenders", "payments"] as const)
      expect(after[key]).toEqual(before[key]);
    expect((await post(p, body)).json).toEqual(answer.json);
    expect(await frozen()).toEqual(after);
    expect(await settleCancelledCash(venue, p.billId, "12.00")).toEqual([{ total: -1200 }]);
  });

  it("checks the manager PIN before locking yesterday's paid bill for one unstarted dish", async () => {
    const p = await paidFixture();
    const clock = await clockDayAfter(venue, p.billId);
    vi.spyOn(venue.clock, "now").mockImplementation(() => clock.now());
    const body = await bodyFor(p, { quantity: "1" });
    expect(await post(p, body)).toMatchObject({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.rectify" } },
    });
    watchDerivationsAndLock(venue.db, PINS.manager, () =>
      withTransaction(venue.db, (tx) => tx.execute(sql`select 1`)),
    );
    const answer = await post(p, {
      ...body,
      approver: { personId: venue.managerId, pin: PINS.manager },
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await watchedOrder()).toEqual(["writer", "derived"]);
    expect(watchedDerivationCount()).toBe(1);
    expect(await cancelRows(p)).toMatchObject([{ approvedBy: venue.managerId }]);
  });

  async function cancelRows(p: Fixture) {
    return (await venue.db.select().from(adjustments).where(eq(adjustments.lineId, p.parent.id)))
      .filter((row) => row.action === "cancel")
      .map((row) => ({ id: row.id, approvedBy: row.approvedBy, refundHandoff: row.refundHandoff }));
  }

  it("answers the cancel's id for a refund handoff and replays it", async () => {
    const p = await paidFixture();
    const body = await bodyFor(p, { outcome: "keep_charge", refundHandoff: true });
    const answer = await post(p, body, venue.cookie.manager);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [row] = await cancelRows(p);
    const [party] = await venue.db.select().from(parties).where(eq(parties.id, p.partyId));
    expect(answer.json).toEqual({
      revision: party!.revision,
      refundLinks: [{ lineId: p.parent.id, adjustmentId: row!.id }],
    });
    expect(row!.approvedBy).toBeNull();
    expect((await post(p, body, venue.cookie.manager)).json).toEqual(answer.json);
    expect(await cancelRows(p)).toHaveLength(1);
  });

  it("answers a paid refund handoff with no reason with the same refund value as with one", async () => {
    const handoff = async (reasonId: string | undefined) => {
      const p = await paidFixture();
      const answer = await post(
        p,
        await bodyFor(p, { outcome: "keep_charge", refundHandoff: true, reasonId }),
        venue.cookie.manager,
      );
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      const [row] = (
        await venue.db.select().from(adjustments).where(eq(adjustments.lineId, p.parent.id))
      ).filter((adjustment) => adjustment.action === "cancel");
      expect(answer.json.refundLinks).toEqual([{ lineId: p.parent.id, adjustmentId: row!.id }]);
      return row!;
    };
    const given = await handoff(venue.reasonId.houseVoid);
    const none = await handoff(undefined);
    expect(none).toMatchObject({ reasonId: null, reasonName: null, policySnapshot: null });
    expect(given.refundValue).not.toBeNull();
    expect(none.refundValue).toBe(given.refundValue);
  });

  it("records no approver whose PIN was never checked on a handed-off cancel", async () => {
    const p = await paidFixture();
    const answer = await post(
      p,
      await bodyFor(p, {
        outcome: "keep_charge",
        refundHandoff: true,
        approver: { personId: venue.staffId, pin: "9999" },
      }),
      venue.cookie.manager,
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await cancelRows(p)).toEqual([
      { id: expect.any(String), approvedBy: null, refundHandoff: true },
    ]);
  });

  it("records the refund approver on a handed-off cancel", async () => {
    const p = await paidFixture();
    const answer = await post(
      p,
      await bodyFor(p, {
        outcome: "keep_charge",
        refundHandoff: true,
        approver: { personId: venue.managerId, pin: PINS.manager },
      }),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await cancelRows(p)).toEqual([
      { id: expect.any(String), approvedBy: venue.managerId, refundHandoff: true },
    ]);
  });

  it("records no approver and answers no refund link on a paid-bill cancel with nothing ticked", async () => {
    const p = await paidFixture();
    const answer = await post(
      p,
      await bodyFor(p, {
        outcome: "keep_charge",
        approver: { personId: venue.managerId, pin: PINS.manager },
      }),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [party] = await venue.db.select().from(parties).where(eq(parties.id, p.partyId));
    expect(answer.json).toEqual({ revision: party!.revision });
    expect(await cancelRows(p)).toEqual([
      { id: expect.any(String), approvedBy: null, refundHandoff: false },
    ]);
  });

  it.each(["own-permission", "approved", "wrong-pin"] as const)(
    "checks paid refund handoff permission (%s) without changing filed money",
    async (who) => {
      const p = await fixture();
      await payCash(p.billId, "26.00");
      const body = await bodyFor(p, {
        outcome: "keep_charge",
        refundHandoff: true,
        ...(who === "own-permission"
          ? {}
          : {
              approver: {
                personId: venue.managerId,
                pin: who === "approved" ? PINS.manager : "9999",
              },
            }),
      });
      const before = await frozen();
      watchDerivationsAndLock(
        venue.db,
        who === "approved" ? PINS.manager : "9999",
        () => withTransaction(venue.db, (tx) => tx.execute(sql`select 1`)),
        () => withTransaction(venue.db, (tx) => tx.execute(sql`select 1`)),
      );
      const answer = await post(
        p,
        body,
        who === "own-permission" ? venue.cookie.manager : venue.cookie.staff,
      );
      if (who === "wrong-pin") {
        expect(answer.status).toBe(401);
        expect(answer.json).toMatchObject({ code: "pin.invalid" });
        expect(await frozen()).toEqual(before);
      } else {
        expect(answer.status, JSON.stringify(answer.json)).toBe(200);
        const after = await frozen();
        expect(after.cancellations.find((row) => row.lineId === p.parent.id)?.quantity).toBe(2000);
        for (const key of ["sales", "saleLines", "payments", "tenders"] as const)
          expect(after[key]).toEqual(before[key]);
        expect(
          (
            await post(
              p,
              body,
              who === "own-permission" ? venue.cookie.manager : venue.cookie.staff,
            )
          ).json,
        ).toEqual(answer.json);
        expect(await frozen()).toEqual(after);
        const changed = await post(p, { ...body, refundHandoff: false }, venue.cookie.manager);
        expect(changed.status).toBe(409);
        expect(changed.json).toMatchObject({ code: "submission.id_reused" });
        expect(await frozen()).toEqual(after);
        expect(JSON.stringify(after.commands)).not.toContain(`"${PINS.manager}"`);
      }
      if (who === "approved") {
        expect(await watchedOrder()).toEqual(["writer", "derived", "writer", "derived"]);
        expect(watchedDerivationCount()).toBe(2);
      }
    },
  );

  it.each(["remove_charge", "unpaid"] as const)(
    "refuses a refund handoff for %s without writes",
    async (kind) => {
      const p = await startedFixture();
      const body = await bodyFor(p, {
        outcome: kind === "remove_charge" ? "remove_charge" : "keep_charge",
        refundHandoff: true,
      });
      const before = await frozen();
      const answer = await post(p, body, venue.cookie.manager);
      expect(answer.status).toBe(400);
      expect(answer.json).toEqual({
        code: "management.request_invalid",
        params: { field: "refundHandoff" },
      });
      expect(await frozen()).toEqual(before);
    },
  );

  it.each([[null], ["true"], [1], [[]], [{}]])(
    "refuses a malformed refund handoff %j without writes",
    async (refundHandoff) => {
      const p = await startedFixture();
      const before = await frozen();
      const answer = await post(p, await bodyFor(p, { outcome: "keep_charge", refundHandoff }));
      expect(answer.status).toBe(400);
      expect(answer.json).toEqual({
        code: "management.request_invalid",
        params: { field: "refundHandoff" },
      });
      expect(await frozen()).toEqual(before);
    },
  );

  it.each([
    { reasonId: "", code: "management.request_invalid", status: 400 },
    { reasonId: "wrong-action", code: "adjustment.action_not_allowed", status: 409 },
    { reasonId: "note-required", code: "adjustment.note_required", status: 400 },
    { reasonId: "unknown", code: "adjustment_reason.not_found", status: 400 },
  ])(
    "refuses charged cancellation with invalid reason $reasonId before any write",
    async ({ reasonId, code, status }) => {
      const p = await startedFixture();
      const body = await bodyFor(p, {
        outcome: "keep_charge",
        reasonId:
          reasonId === "wrong-action"
            ? venue.reasonId.complaint
            : reasonId === "note-required"
              ? venue.reasonId.mistake
              : reasonId === "unknown"
                ? randomUUID()
                : reasonId,
      });
      const before = await frozen();
      const result = await post(p, body);
      expect(result.status).toBe(status);
      expect(result.json).toMatchObject({ code });
      expect(await frozen()).toEqual(before);
    },
  );

  it("carries preparation Yes through HTTP and records started service cancellation", async () => {
    const p = await fixture("fire");
    const body = await bodyFor(p, { outcome: "keep_charge", preparationStarted: true });
    const before = await frozen();
    const answer = await post(p, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const after = await frozen();
    expect(await rowsOf(venue, p.billId)).toEqual([p.parent, p.extra, p.water]);
    expect(after.cancellations.find((row) => row.lineId === p.parent.id)).toMatchObject({
      quantity: 2000,
      wasStarted: true,
    });
    for (const key of ["sales", "saleLines", "payments", "tenders"] as const)
      expect(after[key]).toEqual(before[key]);
    expect((await post(p, body)).json).toEqual(answer.json);
    expect(await frozen()).toEqual(after);
    const conflict = await post(p, { ...body, preparationStarted: false });
    expect(conflict.status).toBe(409);
    expect(conflict.json).toMatchObject({ code: "submission.id_reused" });
    expect(await frozen()).toEqual(after);
  });

  it("checks the refund approver's PIN before the write lock after preparation Yes", async () => {
    const p = await fixture("fire");
    const reason = await notedVoidReason();
    const body = await bodyFor(p, {
      preparationStarted: true,
      reasonId: reason.id,
      note: "guest changed their mind",
      approver: { personId: venue.managerId, pin: PINS.manager },
    });
    watchDerivationsAndLock(venue.db, PINS.manager, () =>
      withTransaction(venue.db, (tx) => tx.execute(sql`select 1`)),
    );
    const answer = await post(p, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await watchedOrder()).toEqual(["writer", "derived"]);
    expect(watchedDerivationCount()).toBe(1);
    expect(
      (await frozen()).adjustments.filter((row) => row.workingOrderId === p.billId),
    ).toMatchObject([{ approvedBy: venue.managerId, note: "guest changed their mind" }]);
    expect(await rowsOf(venue, p.billId)).toEqual([p.water]);
    expect(JSON.stringify((await frozen()).commands)).not.toContain(`"${PINS.manager}"`);
  });

  it("refuses a staff member's don't-charge cancel of a started dish without a PIN", async () => {
    const p = await fixture("fire");
    const body = await bodyFor(p, { preparationStarted: true });
    const before = await frozen();
    const refused = await post(p, body);
    expect(refused.status).toBe(403);
    expect(refused.json).toEqual({
      code: "adjustment.approval_required",
      params: { approval: "served" },
    });
    expect(await frozen()).toEqual(before);
  });

  async function servedFixture() {
    const p = await fixture("fire");
    await inTx(venue, async (tx) => {
      const [party] = await tx.select().from(parties).where(eq(parties.id, p.partyId));
      await markServed(tx, venue.cfg, p.partyId, [{ lineId: p.parent.id, quantity: "2" }], {
        expectedPartyRevision: party!.revision,
        submissionId: randomUUID(),
        operatorId: venue.staffId,
      });
    });
    return p;
  }

  async function withoutSupervisor<T>(dropped: string, run: () => Promise<T>): Promise<T> {
    const [supervisor] = await venue.db
      .select({ permissions: roles.permissions })
      .from(roles)
      .where(eq(roles.builtInKey, "supervisor"));
    const held = supervisor!.permissions;
    expect(held).toEqual(expect.arrayContaining(["sale.refund", "adjustment.approve"]));
    await venue.db
      .update(roles)
      .set({ permissions: held.filter((permission) => permission !== dropped) })
      .where(eq(roles.builtInKey, "supervisor"));
    try {
      return await run();
    } finally {
      await venue.db
        .update(roles)
        .set({ permissions: held })
        .where(eq(roles.builtInKey, "supervisor"));
    }
  }

  it("refuses removing a served dish's charge on the PIN of a supervisor who can refund but not approve discounts", async () => {
    const p = await servedFixture();
    const body = await bodyFor(p, {
      approver: { personId: venue.supervisorId, pin: PINS.supervisor },
    });
    const before = await frozen();
    const refused = await withoutSupervisor("adjustment.approve", () => post(p, body));
    expect(refused.status).toBe(403);
    expect(refused.json).toEqual({
      code: "adjustment.approval_required",
      params: { approval: "served" },
    });
    expect(await frozen()).toEqual(before);
  });

  it("removes a served dish's charge on the PIN of a supervisor who approves discounts but cannot refund", async () => {
    const p = await servedFixture();
    const body = await bodyFor(p, {
      approver: { personId: venue.supervisorId, pin: PINS.supervisor },
    });
    const answer = await withoutSupervisor("sale.refund", () => post(p, body));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(
      (await frozen()).adjustments.filter((row) => row.workingOrderId === p.billId),
    ).toMatchObject([{ action: "cancel", approvedBy: venue.supervisorId }]);
    expect(await rowsOf(venue, p.billId)).toEqual([p.water]);
  });

  it("lets a supervisor who approves discounts but cannot refund remove a served dish's charge with no PIN", async () => {
    const p = await servedFixture();
    const body = await bodyFor(p);
    const answer = await withoutSupervisor("sale.refund", () =>
      post(p, body, venue.cookie.supervisor),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(
      (await frozen()).adjustments.filter((row) => row.workingOrderId === p.billId),
    ).toMatchObject([{ action: "cancel", requestedBy: venue.supervisorId, approvedBy: null }]);
    expect(await rowsOf(venue, p.billId)).toEqual([p.water]);
  });

  it("removes a served dish's charge on a manager's PIN, recorded as their approved cancel", async () => {
    const p = await servedFixture();
    const answer = await post(
      p,
      await bodyFor(p, { approver: { personId: venue.managerId, pin: PINS.manager } }),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(
      (await frozen()).adjustments.filter((row) => row.workingOrderId === p.billId),
    ).toMatchObject([{ action: "cancel", approvedBy: venue.managerId }]);
    expect(await rowsOf(venue, p.billId)).toEqual([p.water]);
  });

  it("removes fired food without a reason after preparation No", async () => {
    const p = await fixture("fire");
    const answer = await post(
      p,
      await bodyFor(p, { preparationStarted: false, reasonId: undefined }),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await rowsOf(venue, p.billId)).toEqual([p.water]);
    expect((await frozen()).adjustments.filter((row) => row.workingOrderId === p.billId)).toEqual(
      [],
    );
  });

  it.each([[null], ["yes"], [1], [[]], [{}]])(
    "refuses malformed preparation answer %j without writes",
    async (preparationStarted) => {
      const p = await fixture("fire");
      const body = await bodyFor(p, { preparationStarted });
      const before = await frozen();
      const refused = await post(p, body);
      expect(refused.status).toBe(400);
      expect(refused.json).toEqual({
        code: "management.request_invalid",
        params: { field: "preparationStarted" },
      });
      expect(await frozen()).toEqual(before);
    },
  );

  it("refuses preparation Yes on held food through HTTP without writes", async () => {
    const p = await fixture("hold");
    const body = await bodyFor(p, { preparationStarted: true });
    const before = await frozen();
    const refused = await post(p, body);
    expect(refused.status).toBe(400);
    expect(refused.json).toEqual({
      code: "management.request_invalid",
      params: { field: "preparationStarted" },
    });
    expect(await frozen()).toEqual(before);
  });

  it.each(["hold", "fire"] as const)(
    "removes unpaid unstarted %s food through HTTP with no reason and no adjustment",
    async (release) => {
      const p = await fixture(release);
      const body = await bodyFor(p, { reasonId: undefined });
      const result = await post(p, body);
      expect(result.status, JSON.stringify(result.json)).toBe(200);
      expect(await rowsOf(venue, p.billId)).toEqual([p.water]);
      const after = await frozen();
      expect(after.adjustments.filter((a) => a.workingOrderId === p.billId)).toEqual([]);
      expect((await post(p, body)).json).toEqual(result.json);
      expect(await frozen()).toEqual(after);
    },
  );

  it("records the chosen reason for unstarted food without checking a PIN", async () => {
    const p = await fixture();
    const reason = await notedVoidReason();
    watchDerivationsAndLock(venue.db, "9999", async () => {});
    const answer = await post(
      p,
      await bodyFor(p, {
        reasonId: reason.id,
        note: "Ordered twice",
        approver: { personId: venue.managerId, pin: "9999" },
      }),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(watchedDerivationCount()).toBe(0);
    expect(await rowsOf(venue, p.billId)).toEqual([p.water]);
    expect((await frozen()).adjustments.filter((a) => a.workingOrderId === p.billId)).toMatchObject(
      [
        {
          action: "cancel",
          requestedBy: venue.staffId,
          approvedBy: null,
          preparationStarted: false,
          reasonId: reason.id,
          note: "Ordered twice",
          reduction: 2400,
        },
      ],
    );
  });

  it("identifies the cancelled dish's own filed sale among paid party bills without writing", async () => {
    const first = await fixture();
    const second = await fixture("fire");
    for (const p of [first, second]) await payCash(p.billId, "26.00");
    const before = await frozen();
    const firstSale = before.sales.find((sale) => sale.workingOrderId === first.billId)!;
    const secondSale = before.sales.find((sale) => sale.workingOrderId === second.billId)!;
    expect(firstSale.id).not.toBe(secondSale.id);
    for (const [p, sale] of [
      [first, firstSale],
      [second, secondSale],
    ] as const) {
      const read = await send(venue.app, venue.cookie.staff, "GET", path(p, true));
      expect(read.status).toBe(200);
      expect(read.json).toMatchObject({ billId: p.billId, saleId: sale.id });
    }
    expect(await frozen()).toEqual(before);
  });

  it("reads the filed family value through stored-number gaps, excluding another dish and without writes", async () => {
    const p = await fixture();
    await inTx(venue, (tx) =>
      tx
        .update(workingOrderLines)
        .set({ lineNo: sql`${workingOrderLines.lineNo} + 10` })
        .where(eq(workingOrderLines.workingOrderId, p.billId)),
    );
    await payCash(p.billId, "26.00");
    const before = await frozen();
    const result = await send(venue.app, venue.cookie.staff, "GET", path(p, true));
    expect(result.status).toBe(200);
    expect(result.json.refundValue).toEqual({ quantity: "2.000", gross: "24.00" });
    expect(await frozen()).toEqual(before);
  });

  it.each(["quantity", "length"] as const)(
    "does not value mismatched %s compositions",
    async (shape) => {
      const p = await fixture();
      const other = await billWith(
        venue,
        shape === "length"
          ? [{ name: "Water" }]
          : [{ name: "Pizza", olives: 2 }, { name: "Water" }],
      );
      await payCash(other.billId, "26.00");
      const [sale] = await venue.db
        .select()
        .from(sales)
        .where(eq(sales.workingOrderId, other.billId));
      const before = await frozen();
      expect(
        await inTx(venue, async (tx) =>
          refundValueIn(await readBillFiling(tx, p.billId, sale!.id), p.parent.id),
        ),
      ).toBeUndefined();
      expect(await frozen()).toEqual(before);
    },
  );

  it("reads every component and both revisions without updating device activity", async () => {
    const p = await fixture();
    const body = await bodyFor(p);
    await inTx(venue, (tx) =>
      tx
        .update(devices)
        .set({ lastSeenAt: "2026-01-01T00:00:00.000Z" })
        .where(eq(devices.id, venue.deviceId)),
    );
    const before = await frozen();
    const result = await send(venue.app, venue.cookie.staff, "GET", path(p, true));
    expect(result.status).toBe(200);
    expect(result.json).toEqual({
      context: body.expectedContext,
      revision: body.expectedPartyRevision,
      billRevision: body.expectedBillRevision,
      billId: p.billId,
    });
    expect(
      (await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId)))[0]!.lastSeenAt,
    ).toBe("2026-01-01T00:00:00.000Z");
    expect(await frozen()).toEqual(before);
  });

  it.each(["groups", "finish"])(
    "lets staff replace the wrong first dish or finish the seated table: %s",
    async (action) => {
      const p = await fixture("fire");
      expect((await post(p, await bodyFor(p))).status).toBe(200);
      const last = { ...p, parent: p.water };
      const body = await bodyFor(last, { quantity: "1" });
      const answer = await post(last, body);
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      const after = await frozen();
      expect(after.sales.filter((sale) => sale.workingOrderId === p.billId)).toEqual([]);
      expect(await post(last, body)).toEqual(answer);
      const party = after.parties.find((row) => row.id === p.partyId)!;
      const edit = await readBillEditState(venue.db, p.billId);
      const result = await send(
        venue.app,
        venue.cookie.staff,
        "POST",
        `/api/parties/${p.partyId}/${action}`,
        {
          expectedPartyRevision: party.revision,
          ...(action === "finish"
            ? { expectedEdits: [edit] }
            : {
                expectedEdit: edit,
                submissionId: randomUUID(),
                groups: [
                  { lines: [{ menuItemId: venue.item("Water"), quantity: "1" }], release: "fire" },
                ],
              }),
        },
      );
      expect(result.status, JSON.stringify(result.json)).toBe(200);
      expect(party.state).toBe("open");
      if (action === "groups") expect(await rowsOf(venue, p.billId)).toHaveLength(1);
      else
        expect((await frozen()).parties.find((row) => row.id === p.partyId)?.state).toBe("closed");
    },
  );

  it("cancels an unpaid dish once and replays after its bill row has gone", async () => {
    const p = await fixture();
    const body = await bodyFor(p);
    const first = await post(p, body);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(first.json).toEqual({ revision: body.expectedPartyRevision + 1 });
    expect(await rowsOf(venue, p.billId)).toEqual([p.water]);
    const after = await frozen();
    expect(after.adjustments.filter((a) => a.workingOrderId === p.billId)).toHaveLength(1);
    expect((await post(p, body)).json).toEqual(first.json);
    expect(await frozen()).toEqual(after);
  });

  it.each(["hold", "fire"] as const)(
    "reads and keeps the payment of a genuinely paid %s dish",
    async (release) => {
      const p = await fixture(release);
      await payCash(p.billId, "26.00");
      const before = await frozen();
      const ordinary = await send(
        venue.app,
        venue.cookie.staff,
        "GET",
        `/api/working-orders/${p.billId}/lines`,
      );
      expect(ordinary.status).toBe(200);
      const listed = ordinary.json.lines as { id: string }[];
      const storedIds = (await rowsOf(venue, p.billId)).map(({ id }) => id);
      expect(storedIds).toEqual([p.parent.id, p.extra.id, p.water.id]);
      expect(listed).toHaveLength(3);
      expect(listed.map(({ id }) => id)).toEqual(storedIds);
      const read = await send(venue.app, venue.cookie.staff, "GET", path(p, true));
      expect(read.status).toBe(200);
      expect(read.json).toMatchObject({ context: { billStatus: "settled" }, billId: p.billId });
      const body = await bodyFor(p, { outcome: "keep_charge" });
      const kept = await post(p, body);
      expect(kept.status, JSON.stringify(kept.json)).toBe(200);
      const after = await frozen();
      for (const key of ["bills", "lines", "sales", "saleLines", "tenders", "payments"] as const)
        expect(after[key]).toEqual(before[key]);
      expect(after.adjustments.filter((row) => row.workingOrderId === p.billId)).toMatchObject([
        {
          lineId: p.parent.id,
          reasonId: venue.reasonId.houseVoid,
          action: "cancel",
          reduction: 0,
          beforeAmount: 2400,
          afterAmount: 2400,
          nominalValue: 2400,
          quantity: 2000,
          approvedBy: null,
        },
      ]);
      expect(after.adjustments).toHaveLength(before.adjustments.length + 1);
      expect(after.cancellations.find((c) => c.lineId === p.parent.id)?.quantity).toBe(2000);
      expect((await post(p, body)).json).toEqual(kept.json);
      expect(await frozen()).toEqual(after);
    },
  );

  it("returns fresh context when an extra starts without either revision changing", async () => {
    const p = await fixture("fire");
    const body = await bodyFor(p);
    const [item] = await venue.db
      .select()
      .from(ticketItems)
      .where(eq(ticketItems.workingOrderLineId, p.extra.id));
    await inTx(venue, (tx) => advanceTicketItem(tx, item!.id, "preparing"));
    const before = await frozen();
    const refused = await post(p, body);
    expect(refused.status).toBe(409);
    expect(refused.json).toEqual({
      code: "tab.cancel_context_changed",
      params: { context: await readCancellationContext(venue.db, p.partyId, p.parent.id) },
    });
    expect(await frozen()).toEqual(before);
    expect((await post(p, await bodyFor(p), venue.cookie.supervisor)).status).toBe(200);
  });

  it.each(["GET", "POST"])("requires a session for %s", async (method) => {
    const p = await fixture();
    const before = await frozen();
    const result = await send(
      venue.app,
      "",
      method,
      path(p, method === "GET"),
      method === "GET" ? undefined : await bodyFor(p),
    );
    expect(result.status).toBe(401);
    expect(result.json).toEqual({ code: "session.required", params: {} });
    expect(await frozen()).toEqual(before);
  });

  it.each(["GET", "POST"])(
    "requires take-orders for %s and permits it once restored",
    async (method) => {
      const p = await fixture();
      const [device] = await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId));
      const [profile] = await venue.db
        .select()
        .from(deviceProfiles)
        .where(eq(deviceProfiles.id, device!.deviceProfileId));
      const capabilities = profile!.capabilities;
      const body = await bodyFor(p);
      const call = () =>
        send(
          venue.app,
          venue.cookie.staff,
          method,
          path(p, method === "GET"),
          method === "GET" ? undefined : body,
        );
      try {
        await inTx(venue, (tx) =>
          tx
            .update(deviceProfiles)
            .set({ capabilities: [] })
            .where(eq(deviceProfiles.id, profile!.id)),
        );
        const before = await frozen();
        const result = await call();
        expect(result.status).toBe(403);
        expect(result.json).toMatchObject({
          code: "device.forbidden_action",
          params: { action: "take-orders" },
        });
        expect(await frozen()).toEqual(before);
      } finally {
        await inTx(venue, (tx) =>
          tx.update(deviceProfiles).set({ capabilities }).where(eq(deviceProfiles.id, profile!.id)),
        );
      }
      expect((await call()).status).toBe(200);
    },
  );

  it.each(["GET", "POST"])(
    "checks the party zone for %s and admits it once allowed",
    async (method) => {
      const p = await fixture();
      const [device] = await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId));
      const profileId = device!.deviceProfileId;
      const elsewhere = await inTx(venue, (tx) =>
        createZone(tx, { name: `Elsewhere-${randomUUID()}` }),
      );
      const [department] = await listDepartments(venue.db);
      const body = await bodyFor(p);
      const call = () =>
        send(
          venue.app,
          venue.cookie.staff,
          method,
          path(p, method === "GET"),
          method === "GET" ? undefined : body,
        );
      try {
        await inTx(venue, (tx) =>
          setProfileServiceAccess(tx, profileId, {
            departmentId: department!.id,
            allowedZoneIds: [elsewhere.id],
            startingZoneId: elsewhere.id,
          }),
        );
        const before = await frozen();
        const result = await call();
        expect(result.status).toBe(403);
        expect(result.json).toMatchObject({ code: "service_zone.not_allowed" });
        expect(await frozen()).toEqual(before);
      } finally {
        await inTx(venue, (tx) =>
          setProfileServiceAccess(tx, profileId, {
            departmentId: null,
            allowedZoneIds: null,
            startingZoneId: null,
          }),
        );
      }
      expect((await call()).status).toBe(200);
    },
  );

  it("derives a required refund approver's PIN once outside the write lock", async () => {
    const p = await startedFixture();
    const reason = await notedVoidReason();
    const body = await bodyFor(p, {
      reasonId: reason.id,
      note: "guest changed their mind",
      approver: { personId: venue.managerId, pin: PINS.manager },
    });
    watchDerivationsAndLock(venue.db, PINS.manager, () =>
      withTransaction(venue.db, (tx) => tx.execute(sql`select 1`)),
    );
    const answer = await post(p, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await watchedOrder()).toEqual(["writer", "derived"]);
    expect(watchedDerivationCount()).toBe(1);
    const rows = (await frozen()).adjustments.filter((a) => a.workingOrderId === p.billId);
    expect(rows).toMatchObject([{ approvedBy: venue.managerId, note: "guest changed their mind" }]);
    expect(JSON.stringify((await frozen()).commands)).not.toContain(`"${PINS.manager}"`);
  });

  it("counts wrong manager PINs on the existing device throttle", async () => {
    const p = await startedFixture();
    const reason = await notedVoidReason();
    const throttle = createPinThrottle({ now: () => 1_000_000 });
    const app = new Hono();
    mountTillApi(
      app,
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
        cfg: venue.cfg,
        venueLocale: venue.venueLocale,
        secureCookies: false,
        pinThrottle: throttle,
      },
      () => {},
    );
    const body = await bodyFor(p, {
      reasonId: reason.id,
      note: "test",
      approver: { personId: venue.managerId, pin: "9999" },
    });
    const before = await frozen();
    for (let i = 0; i < 4; i++) {
      const answer = await post(p, body, venue.cookie.staff, app);
      expect(answer.status).toBe(401);
      expect(answer.json).toMatchObject({ code: "pin.invalid" });
    }
    const refused = await post(
      p,
      { ...body, approver: { personId: venue.managerId, pin: PINS.manager } },
      venue.cookie.staff,
      app,
    );
    expect(refused.status).toBe(429);
    expect(refused.json).toMatchObject({ code: "pin.throttled" });
    expect(await frozen()).toEqual(before);
  });

  it.each([false, true])(
    "leaves a bill open that a cancellation pays off, for the button to file, and replays (started=%s)",
    async (started) => {
      const p = started ? await startedFixture() : await fixture();
      const paid = await send(
        venue.app,
        venue.cookie.staff,
        "POST",
        `/api/working-orders/${p.billId}/payments`,
        {
          submissionId: randomUUID(),
          kind: "contribution",
          amount: "2.00",
          method: "cash",
          tendered: "2.00",
          applied: "2.00",
          tip: "0.00",
        },
      );
      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
      const body = await bodyFor(p, {
        ...(started ? { approver: { personId: venue.managerId, pin: PINS.manager } } : {}),
      });
      const before = await frozen();
      const answer = await post(p, body);
      const closed = await expectClosedByButton(venue, venue.cookie.staff, p.billId, answer);
      expect(closed.json).toHaveProperty("invoice.total", "2.00");
      const after = await frozen();
      const issued = after.sales.filter((s) => s.workingOrderId === p.billId);
      expect(issued).toHaveLength(1);
      expect(issued[0]).toMatchObject({ total: 200 });
      expect(after.saleLines.filter((l) => l.saleId === issued[0]!.id)).toMatchObject([
        { quantity: 1000, lineGross: 200 },
      ]);
      expect(after.tenders.filter((t) => t.saleId === issued[0]!.id)).toMatchObject([
        { amount: 200, method: "cash" },
      ]);
      expect(after.bills.find((b) => b.id === p.billId)?.status).toBe("settled");
      expect(after.payments).toEqual(before.payments);
      const records = fiscalRecordCount(venue);
      expect((await post(p, body)).json).toEqual(answer.json);
      expect(fiscalRecordCount(venue)).toEqual(records);
      expect(await frozen()).toEqual(after);
    },
  );

  it("replays the made-here answer after cancellation deletes its subject line", async () => {
    await inTx(venue, (tx) => setMadeHere(tx, venue.deviceId, [venue.stationId]));
    try {
      const p = await fixture("hold", true);
      await inTx(venue, (tx) => storePrepayMadeHere(tx, p.billId, [p.water.id]));
      const [waterTicket] = await venue.db
        .select()
        .from(ticketItems)
        .where(eq(ticketItems.workingOrderLineId, p.water.id));
      expect(waterTicket).toMatchObject({ madeHere: true, state: "ready" });
      const payment = await send(
        venue.app,
        venue.cookie.staff,
        "POST",
        `/api/working-orders/${p.billId}/payments`,
        {
          submissionId: randomUUID(),
          kind: "contribution",
          amount: "2.00",
          method: "cash",
          tendered: "2.00",
          applied: "2.00",
          tip: "0.00",
        },
      );
      expect(payment.status).toBe(200);
      const body = await bodyFor(p);
      const first = await post(p, body, venue.cookie.supervisor);
      expect(first.status).toBe(200);
      expect(first.json).toMatchObject({
        madeHere: [{ lineId: p.water.id, quantity: "1.000", name: "Water" }],
      });
      const beforeReplay = await frozen();
      const second = await post(p, body, venue.cookie.supervisor);
      expect(second.status).toBe(200);
      expect(second.json).toEqual(first.json);
      expect(await frozen()).toEqual(beforeReplay);
    } finally {
      await inTx(venue, (tx) => setMadeHere(tx, venue.deviceId, []));
    }
  });

  it("keeps a cancellation, and changes nothing more, when the button that closes the bill is refused", async () => {
    const p = await fixture();
    const paid = await send(
      venue.app,
      venue.cookie.staff,
      "POST",
      `/api/working-orders/${p.billId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "2.00",
        method: "cash",
        tendered: "2.00",
        applied: "2.00",
        tip: "0.00",
      },
    );
    expect(paid.status).toBe(200);
    await expectStillOpen(venue, p.billId, await post(p, await bodyFor(p)));
    const before = await frozen();
    vi.spyOn(venue.backend, "recordSale").mockRejectedValueOnce(
      new AppError("series.not_found", { seriesId: venue.seriesId }),
    );
    const answer = await pressClose(venue, venue.cookie.staff, p.billId);
    expect(answer.status).toBe(400);
    expect(answer.json).toEqual({ code: "series.not_found", params: { seriesId: venue.seriesId } });
    expect(await frozen()).toEqual(before);
    expect((await pressClose(venue, venue.cookie.staff, p.billId)).status).toBe(200);
  });

  it("with no request language, records the reason in the venue's display language, not the trading configuration's", async () => {
    const p = await startedFixture();
    const reason = await notedVoidReason();
    const app = new Hono();
    mountTillApi(
      app,
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
        cfg: venue.cfg,
        venueLocale: "en-GB",
        secureCookies: false,
      },
      () => {},
    );
    const answer = await post(
      p,
      await bodyFor(p, {
        reasonId: reason.id,
        note: "test",
        approver: { personId: venue.managerId, pin: PINS.manager },
      }),
      venue.cookie.staff,
      app,
    );
    expect(answer.status).toBe(200);
    expect(
      (await frozen()).adjustments.find((a) => a.workingOrderId === p.billId)?.reasonName,
    ).toBe("Noted void");
  });

  it("refuses a session ended while its manager PIN is being checked", async () => {
    const p = await startedFixture();
    const reason = await notedVoidReason();
    const body = await bodyFor(p, {
      reasonId: reason.id,
      note: "test",
      approver: { personId: venue.managerId, pin: PINS.manager },
    });
    const before = await frozen();
    const sessionRows = await venue.db
      .select()
      .from(tillSessions)
      .where(eq(tillSessions.personId, venue.staffId));
    const endedAt = "2026-10-17T00:00:00.000Z";
    watchDerivationsAndLock(venue.db, PINS.manager, () =>
      inTx(venue, (tx) =>
        tx.update(tillSessions).set({ endedAt }).where(eq(tillSessions.id, sessionRows[0]!.id)),
      ),
    );
    try {
      const answer = await post(p, body);
      expect(answer.status).toBe(401);
      expect(answer.json).toEqual({ code: "session.required", params: {} });
      expect(await watchedOrder()).toEqual(["writer", "derived"]);
      expect(await frozen()).toEqual(before);
    } finally {
      await inTx(venue, (tx) =>
        tx
          .update(tillSessions)
          .set({ endedAt: null })
          .where(eq(tillSessions.id, sessionRows[0]!.id)),
      );
    }
  });

  it("checks the new profile's zones when the device changes profile during its PIN check", async () => {
    const p = await startedFixture();
    const reason = await notedVoidReason();
    const body = await bodyFor(p, {
      reasonId: reason.id,
      note: "test",
      approver: { personId: venue.managerId, pin: PINS.manager },
    });
    const [device] = await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId));
    const elsewhere = await inTx(venue, (tx) => createZone(tx, { name: `Other-${randomUUID()}` }));
    const [department] = await listDepartments(venue.db);
    const profile = await inTx(venue, async (tx) => {
      const [created] = await seedDeviceProfiles(tx, {
        name: `Other-${randomUUID()}`,
        formFactor: "pos",
        capabilities: ["take-orders"],
      });
      await setProfileServiceAccess(tx, created!.id, {
        departmentId: department!.id,
        allowedZoneIds: [elsewhere.id],
        startingZoneId: elsewhere.id,
      });
      return created!;
    });
    const before = await frozen();
    watchDerivationsAndLock(venue.db, PINS.manager, () =>
      inTx(venue, (tx) =>
        tx
          .update(devices)
          .set({ deviceProfileId: profile.id })
          .where(eq(devices.id, venue.deviceId)),
      ),
    );
    try {
      const result = await post(p, body);
      expect(result.status).toBe(403);
      expect(result.json).toMatchObject({ code: "service_zone.not_allowed" });
      expect(await watchedOrder()).toEqual(["writer", "derived"]);
      expect(await frozen()).toEqual(before);
    } finally {
      await inTx(venue, (tx) =>
        tx
          .update(devices)
          .set({ deviceProfileId: device!.deviceProfileId })
          .where(eq(devices.id, venue.deviceId)),
      );
    }
  });

  it.each(["GET", "POST"])("checks current profile admission for %s", async (method) => {
    const p = await fixture();
    const body = await bodyFor(p);
    const [device] = await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId));
    const before = await frozen();
    try {
      await inTx(venue, async (tx) =>
        setProfileAdmission(tx, device!.deviceProfileId, {
          admittedStaffRoleIds: [],
        }),
      );
      const result = await send(
        venue.app,
        venue.cookie.staff,
        method,
        path(p, method === "GET"),
        method === "GET" ? undefined : body,
      );
      expect(result.status).toBe(403);
      expect(result.json).toEqual({ code: "device_profile.not_admitted", params: {} });
      expect(await frozen()).toEqual(before);
    } finally {
      await inTx(venue, async (tx) =>
        setProfileAdmission(tx, device!.deviceProfileId, {
          admittedStaffRoleIds: [await ensureFixtureJobRole(tx)],
        }),
      );
    }
  });

  it("keeps a started dish charged without deriving an irrelevant approver PIN", async () => {
    const p = await fixture("fire");
    const [item] = await venue.db
      .select()
      .from(ticketItems)
      .where(eq(ticketItems.workingOrderLineId, p.parent.id));
    await inTx(venue, (tx) => advanceTicketItem(tx, item!.id, "preparing"));
    const body = await bodyFor(p, {
      outcome: "keep_charge",
      approver: { personId: venue.managerId, pin: "9999" },
    });
    watchDerivationsAndLock(venue.db, "9999");
    const result = await post(p, body);
    expect(result.status).toBe(200);
    expect(await watchedOrder()).toEqual([]);
    expect(watchedDerivationCount()).toBe(0);
    expect((await frozen()).cancellations.find((c) => c.lineId === p.parent.id)?.quantity).toBe(
      2000,
    );
  });

  it("records the admitted actor's attendance once through the public command", async () => {
    const p = await fixture("fire");
    const [item] = await venue.db
      .select()
      .from(ticketItems)
      .where(eq(ticketItems.workingOrderLineId, p.parent.id));
    await inTx(venue, (tx) => advanceTicketItem(tx, item!.id, "preparing"));
    const body = await bodyFor(p, { outcome: "keep_charge" });
    const app = new Hono();
    mountTillApi(
      app,
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
        cfg: venue.cfg,
        venueLocale: venue.venueLocale,
        secureCookies: false,
        attendance: recordAttendanceFact,
      },
      () => {},
    );
    const first = await post(p, body, venue.cookie.staff, app);
    expect(first.status).toBe(200);

    expect((await post(p, body, venue.cookie.staff, app)).json).toEqual(first.json);
  });

  it("refuses take-orders revoked during a manager PIN check", async () => {
    const p = await startedFixture();
    const reason = await notedVoidReason();
    const body = await bodyFor(p, {
      reasonId: reason.id,
      note: "test",
      approver: { personId: venue.managerId, pin: PINS.manager },
    });
    const [device] = await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId));
    const [profile] = await venue.db
      .select()
      .from(deviceProfiles)
      .where(eq(deviceProfiles.id, device!.deviceProfileId));
    const before = await frozen();
    watchDerivationsAndLock(venue.db, PINS.manager, () =>
      inTx(venue, (tx) =>
        tx
          .update(deviceProfiles)
          .set({ capabilities: [] })
          .where(eq(deviceProfiles.id, profile!.id)),
      ),
    );
    try {
      const result = await post(p, body);
      expect(result.status).toBe(403);
      expect(result.json).toEqual({
        code: "device.forbidden_action",
        params: { action: "take-orders" },
      });
      expect(await watchedOrder()).toEqual(["writer", "derived"]);
      expect(await frozen()).toEqual(before);
    } finally {
      await inTx(venue, (tx) =>
        tx
          .update(deviceProfiles)
          .set({ capabilities: profile!.capabilities })
          .where(eq(deviceProfiles.id, profile!.id)),
      );
    }
  });

  it.each(["GET", "POST"])("refuses a suspended operator on %s", async (method) => {
    const p = await fixture();
    const body = await bodyFor(p);
    const before = await frozen();
    try {
      await inTx(venue, (tx) =>
        tx
          .update(persons)
          .set(withFoldedPersonChanges({ status: "suspended" }))
          .where(eq(persons.id, venue.staffId)),
      );
      const answer = await send(
        venue.app,
        venue.cookie.staff,
        method,
        path(p, method === "GET"),
        method === "GET" ? undefined : body,
      );
      expect(answer.status).toBe(403);
      expect(answer.json).toEqual({ code: "device_profile.not_admitted", params: {} });
      expect(await frozen()).toEqual(before);
    } finally {
      await inTx(venue, (tx) =>
        tx
          .update(persons)
          .set(withFoldedPersonChanges({ status: "active" }))
          .where(eq(persons.id, venue.staffId)),
      );
    }
  });

  it.each([
    ["outcome", null],
    ["outcome", ["remove_charge"]],
    ["outcome", "refund"],
    ["quantity", null],
    ["quantity", 2],
    ["quantity", ["2"]],
    ["expectedPartyRevision", "1"],
    ["expectedPartyRevision", -1],
    ["expectedBillRevision", null],
    ["expectedBillRevision", 1.5],
    ["reasonId", null],
    ["note", null],
    ["note", 3],
    ["note", "x".repeat(501)],
    ["approver", null],
    ["approver", []],
    ["approver", "person"],
    ["expectedContext", null],
    ["expectedContext", []],
  ])("refuses malformed %s (%j) without a write", async (field, value) => {
    const p = await fixture();
    const body = await bodyFor(p, { [field as string]: value });
    const before = await frozen();
    const result = await post(p, body);
    expect(result.status).toBe(400);
    expect(result.json).toEqual({ code: "management.request_invalid", params: { field } });
    expect(await frozen()).toEqual(before);
  });

  it.each([
    ["billStatus", ["open"]],
    ["billStatus", "unknown"],
    ["stage", null],
    ["stage", ["not_started"]],
    ["components", null],
    ["components", []],
    ["components", [null]],
    ["components", [[]]],
  ])("refuses malformed context %s (%j) without a write", async (field, value) => {
    const p = await fixture();
    const body = await bodyFor(p);
    const before = await frozen();
    const result = await post(p, {
      ...body,
      expectedContext: { ...body.expectedContext, [field as string]: value },
    });
    expect(result.status).toBe(400);
    expect(result.json).toEqual({
      code: "management.request_invalid",
      params: { field: "expectedContext" },
    });
    expect(await frozen()).toEqual(before);
  });

  it.each([
    ["id", undefined],
    ["lineId", null],
    ["state", ["queued"]],
    ["firedAt", undefined],
    ["firedAt", "not-a-date"],
    ["requestedAt", undefined],
    ["requestedAt", "not-a-date"],
    ["stationId", undefined],
    ["stationId", "x"],
    ["stationId", 2],
    ["quantity", 2],
    ["quantity", "2"],
    ["kitchenQuantity", undefined],
    ["servedQuantity", "-1.000"],
    ["cancelledQuantity", null],
  ])("refuses malformed component %s (%j) without a write", async (field, value) => {
    const p = await fixture();
    const body = await bodyFor(p);
    const context = body.expectedContext;
    const before = await frozen();
    const result = await post(p, {
      ...body,
      expectedContext: {
        ...context,
        components: [
          { ...context.components[0], [field as string]: value },
          ...context.components.slice(1),
        ],
      },
    });
    expect(result.status).toBe(400);
    expect(result.json).toEqual({
      code: "management.request_invalid",
      params: { field: "expectedContext" },
    });
    expect(await frozen()).toEqual(before);
  });

  it.each(["GET", "POST"])(
    "refuses a different party or an extra as the %s subject",
    async (method) => {
      const p = await fixture();
      const other = await fixture();
      const before = await frozen();
      const wrongParty = await send(
        venue.app,
        venue.cookie.staff,
        method,
        path({ ...p, partyId: other.partyId }, method === "GET"),
        method === "GET" ? undefined : await bodyFor(p),
      );
      expect(wrongParty.status).toBe(409);
      expect(wrongParty.json).toMatchObject({ code: "bill.other_party" });
      const extra = await send(
        venue.app,
        venue.cookie.staff,
        method,
        path({ ...p, parent: p.extra }, method === "GET"),
        method === "GET" ? undefined : await bodyFor(p),
      );
      expect(extra.status).toBe(404);
      expect(extra.json).toEqual({
        code: "tab.line_not_found",
        params: { partyId: p.partyId, lineId: p.extra.id },
      });
      expect(await frozen()).toEqual(before);
    },
  );

  it.each(["GET", "POST"])(
    "answers 404 for a line in the %s address that no row holds, and 400 for a malformed one",
    async (method) => {
      const p = await fixture();
      const before = await frozen();
      const missing = randomUUID();
      const absent = await send(
        venue.app,
        venue.cookie.staff,
        method,
        path({ ...p, parent: { ...p.parent, id: missing } }, method === "GET"),
        method === "GET" ? undefined : await bodyFor(p),
      );
      expect(absent.status).toBe(404);
      expect(absent.json).toEqual({
        code: "tab.line_not_found",
        params: { partyId: p.partyId, lineId: missing },
      });
      const counterAbsent = await send(
        venue.app,
        venue.cookie.staff,
        method,
        `/api/working-orders/${p.billId}/lines/${missing}/${method === "GET" ? "cancellation" : "cancel-item"}`,
        method === "GET" ? undefined : await bodyFor(p),
      );
      expect(counterAbsent.status).toBe(404);
      expect(counterAbsent.json).toEqual({
        code: "tab.line_not_found",
        params: { tabId: p.billId, lineId: missing },
      });
      const malformed = await send(
        venue.app,
        venue.cookie.staff,
        method,
        path({ ...p, parent: { ...p.parent, id: "not-a-line" } }, method === "GET"),
        method === "GET" ? undefined : await bodyFor(p),
      );
      expect(malformed.status).toBe(400);
      expect(malformed.json).toEqual({
        code: "management.request_invalid",
        params: { field: "lineId" },
      });
      expect(await frozen()).toEqual(before);
    },
  );
});

describe("a cancel that leaves the bill paid in full", () => {
  async function contribute(billId: string, amount: string, ownReceipt = false) {
    const paid = await send(
      venue.app,
      venue.cookie.staff,
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        submissionId: randomUUID(),
        ownReceipt,
        kind: "contribution",
        amount,
        method: "cash",
        tendered: amount,
        applied: amount,
        tip: "0.00",
      },
    );
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  }
  async function everything() {
    return {
      ...(await frozen()),
      events: await venue.db.select().from(orderEvents).orderBy(orderEvents.id),
      records: fiscalRecordCount(venue),
    };
  }

  it("allows keeping only the quantity whose removal would undercut a guest receipt", async () => {
    const p = await fixture("fire");
    await contribute(p.billId, "10.00", true);
    const before = await frozen();
    const body = await bodyFor(p, { reasonId: undefined });
    expect(await post(p, body)).toMatchObject({
      status: 409,
      json: { code: "bill.below_advances", params: { advances: "10.00" } },
    });
    const keep = { ...body, outcome: "keep_charge" };
    expect(await post(p, { ...keep, quantity: "1" })).toMatchObject({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "outcome" } },
    });
    expect(await frozen()).toEqual(before);
    const answer = await post(p, keep);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await rowsOf(venue, p.billId)).toEqual([p.parent, p.extra, p.water]);
    expect(await post(p, keep)).toEqual(answer);
  });

  it("takes a not-started dish off without asking, leaves the bill open for the button, and replays", async () => {
    const p = await fixture("fire");
    await contribute(p.billId, "2.00");
    const body = await bodyFor(p);
    const before = await everything();
    const cancelled = await post(p, body);
    await expectStillOpen(venue, p.billId, cancelled);
    const closed = await expectClosedByButton(venue, venue.cookie.staff, p.billId, cancelled);
    expect(closed.json).toHaveProperty("invoice.total", "2.00");
    const after = await everything();
    expect(after.jobs.length).toBeGreaterThan(before.jobs.length);
    expect(after.sales.filter((s) => s.workingOrderId === p.billId)).toHaveLength(1);
    expect(after.bills.find((b) => b.id === p.billId)?.status).toBe("settled");
    const repeated = await post(p, body);
    expect(repeated.status, JSON.stringify(repeated.json)).toBe(200);
    expect(repeated.json).toEqual(cancelled.json);
    expect(await everything()).toEqual(after);
  });

  it("takes a dish off a Counter order without asking and leaves it open for the button", async () => {
    const offers = await inTx(venue, (tx) => offerProducts(tx));
    const table = await fixture("fire");
    const id = randomUUID();
    const productOf = async (lineId: string) =>
      (await venue.db.select().from(workingOrderLines).where(eq(workingOrderLines.id, lineId)))[0]!
        .productId!;
    const pizza = await productOf(table.parent.id);
    await parkOrder({ db: venue.db }, venue.cfg, {
      id,
      zoneId: offers.zoneId,
      lines: [
        { menuItemId: offers.offerFor(pizza), quantity: "1" },
        { menuItemId: offers.offerFor(await productOf(table.water.id)), quantity: "1" },
      ],
    });
    await inTx(venue, async (tx) => fireLines(tx, venue.cfg, id, await unsentDishLines(tx, id)));
    const lines = await venue.db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, id));
    const dish = lines.find((line) => line.productId === pizza)!;
    await contribute(id, "2.00");
    const base = `/api/working-orders/${id}/lines/${dish.id}`;
    const read = await send(venue.app, venue.cookie.staff, "GET", `${base}/cancellation`);
    const observation = read.json as unknown as {
      billRevision: number;
      context: Awaited<ReturnType<typeof readCancellationContext>>;
    };
    const command = {
      expectedEdit: null,
      quantity: "1",
      outcome: "remove_charge",
      expectedBillRevision: observation.billRevision,
      expectedContext: observation.context,
      submissionId: randomUUID(),
    };
    const cancelled = await send(
      venue.app,
      venue.cookie.staff,
      "POST",
      `${base}/cancel-item`,
      command,
    );
    const closed = await expectClosedByButton(venue, venue.cookie.staff, id, cancelled);
    expect(closed.json).toHaveProperty("invoice.total", "2.00");
  });

  it("applies a cancel that leaves the bill not fully paid", async () => {
    const p = await fixture("fire");
    await contribute(p.billId, "1.00");
    const answer = await post(p, await bodyFor(p));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).not.toHaveProperty("invoice");
    expect((await frozen()).bills.find((b) => b.id === p.billId)?.status).toBe("open");
  });

  it("applies an unpaid bill's cancel", async () => {
    const p = await fixture("fire");
    const answer = await post(p, await bodyFor(p));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).not.toHaveProperty("invoice");
  });

  it("takes a started dish's charge off with an approver without asking and leaves the bill open for the button", async () => {
    const p = await startedFixture();
    await contribute(p.billId, "2.00");
    const body = await bodyFor(p, { approver: { personId: venue.managerId, pin: PINS.manager } });
    const closed = await expectClosedByButton(
      venue,
      venue.cookie.staff,
      p.billId,
      await post(p, body),
    );
    expect(closed.json).toHaveProperty("invoice.total", "2.00");
    expect((await frozen()).adjustments.filter((a) => a.workingOrderId === p.billId)).toMatchObject(
      [{ approvedBy: venue.managerId }],
    );
  });

  it("never refuses a kept-charge cancel on a part-paid bill", async () => {
    const p = await startedFixture();
    await contribute(p.billId, "2.00");
    const answer = await post(p, await bodyFor(p, { outcome: "keep_charge" }));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).not.toHaveProperty("invoice");
  });
});

const send = observedPaymentSender(() => venue.db, rawPaymentSend);

describe("Make now cancellation evidence", () => {
  const readPath = "/api/make-now/cancellations";

  async function measuredDish(quantity: string, release: "fire" | "hold" = "fire") {
    const offers = await makeNowOffer("ml");
    const cfg = { ...venue.cfg, sendingDeviceId: venue.deviceId };
    const bill = await billWith(
      { ...venue, ...offers },
      release === "hold" ? [{ name: "Ham", quantity }] : [],
      { release },
    );
    const body = {
      submissionId: randomUUID(),
      expectedPartyRevision: (
        await venue.db.select().from(parties).where(eq(parties.id, bill.partyId))
      )[0]!.revision,
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, bill.billId)),
      billId: bill.billId,
      groups: [{ lines: [{ menuItemId: offers.item(), quantity }], release }],
    };
    const submit = () =>
      send(venue.app, venue.cookie.staff, "POST", `/api/parties/${bill.partyId}/groups`, body);
    if (release === "fire") expect((await submit()).status).toBe(200);
    const [line] = await rowsOf(venue, bill.billId);
    return { dish: { ...bill, parent: line!, extra: line!, water: line! }, cfg, submit };
  }

  async function voidOne(dish: Fixture, outcome = "remove_charge") {
    const result = await post(
      dish,
      await bodyFor(dish, { quantity: "1", outcome }),
      venue.cookie.supervisor,
    );
    expect(result.status, JSON.stringify(result.json)).toBe(200);
  }

  const readCard = (lineId: string, quantity: string) => {
    const path = `${readPath}?lineIds=${lineId}&quantities=${quantity}`;
    return send(venue.app, venue.cookie.staff, "GET", path);
  };
  const ticketFor = async (lineId: string) =>
    (
      await venue.db.select().from(ticketItems).where(eq(ticketItems.workingOrderLineId, lineId))
    )[0];

  it.each([
    ["remove_charge", undefined],
    ["keep_charge", "1.000"],
  ])(
    "clears a measured Make now card after two voids starting with %s",
    async (first, remaining) => {
      try {
        const { dish } = await measuredDish("2");
        const lineId = dish.parent.id;
        expect(await ticketFor(lineId)).toMatchObject({ quantity: 2000, madeHere: true });
        await voidOne(dish, first);
        expect(await readCard(lineId, "2.000")).toEqual({
          status: 200,
          json: { cancelledLineIds: [] },
        });
        await voidOne(dish);
        const stored = (await rowsOf(venue, dish.billId)).find(({ id }) => id === lineId);
        expect(stored?.quantity).toBe(remaining);
        expect(await readCard(lineId, "2.000")).toEqual({
          status: 200,
          json: { cancelledLineIds: [lineId] },
        });
      } finally {
        await inTx(venue, (tx) => setMadeHere(tx, venue.deviceId, []));
      }
    },
  );

  it.each(["before firing", "after firing"])(
    "keeps a measured Make now quantity when the first void was %s and a split portion still needs making",
    async (when) => {
      try {
        const held = when === "before firing";
        const { dish, cfg, submit } = await measuredDish("3", held ? "hold" : "fire");
        const lineId = dish.parent.id;
        expect(await ticketFor(lineId)).toMatchObject(
          held ? { firedAt: null, madeHere: false } : { quantity: 3000, madeHere: true },
        );
        await voidOne(dish);
        if (held) {
          const [party] = await venue.db.select().from(parties).where(eq(parties.id, dish.partyId));
          const fired = await send(
            venue.app,
            venue.cookie.staff,
            "POST",
            `/api/parties/${dish.partyId}/groups/${dish.parent.groupId}/fire`,
            { submissionId: randomUUID(), expectedPartyRevision: party!.revision },
          );
          expect(fired.status, JSON.stringify(fired.json)).toBe(200);
          expect(await ticketFor(lineId)).toMatchObject({
            quantity: 2000,
            madeHere: false,
            firedAt: expect.any(String),
          });
        } else {
          expect(await submit()).toMatchObject({
            status: 200,
            json: { madeHere: [expect.objectContaining({ lineId, quantity: "2.000" })] },
          });
        }
        const moved = await inTx(venue, (tx) =>
          splitLinesWithinOrder(tx, cfg, dish.billId, [
            { lineNo: dish.parent.lineNo, quantity: "1" },
          ]),
        );
        await voidOne(dish);
        expect((await rowsOf(venue, dish.billId)).map(({ id }) => id)).not.toContain(lineId);
        expect(await ticketFor(moved.get(lineId)!.id)).toMatchObject({
          quantity: 1000,
          madeHere: !held,
          state: held ? "queued" : "ready",
        });
        for (const quantity of held ? ["2.000"] : ["3.000", "2.000"]) {
          expect(await readCard(lineId, quantity)).toEqual({
            status: 200,
            json: { cancelledLineIds: [] },
          });
        }
      } finally {
        await inTx(venue, (tx) => setMadeHere(tx, venue.deviceId, []));
      }
    },
  );

  async function makeNowOffer(measure: "ml" | "weight") {
    return inTx(venue, async (tx) => {
      const [category] = await tx
        .select({ id: products.categoryId })
        .from(products)
        .where(eq(products.id, venue.olivesId));
      const offerId = randomUUID();
      const unit =
        measure === "ml"
          ? await createUnit(
              tx,
              {
                staffName: `Millilitre ${offerId}`,
                staffAbbreviation: "ml",
                name: {},
                abbreviation: {},
                precision: 0,
                measure: true,
              },
              "en-GB",
            )
          : undefined;
      const ham = await createProduct(tx, {
        categoryId: category!.id!,
        name: `Ham ${offerId}`,
        ...(unit === undefined ? { pricingUnit: "weight" } : { unitId: unit.id }),
        unitPrice: "20.00",
      });
      await setRoutingCell(
        tx,
        { row: { kind: "product", productId: ham.id }, zoneId: null },
        { kind: "station", stationId: venue.stationId },
      );
      const tables = await offerProducts(tx, { zone: "tables", productIds: [ham.id] });
      await setMadeHere(tx, venue.deviceId, [venue.stationId]);
      return { tables, item: () => tables.offerFor(ham.id) };
    });
  }

  it("keeps a weighed Make now card after only its split remainder is voided", async () => {
    try {
      const tables = await makeNowOffer("weight");
      const cfg = { ...venue.cfg, sendingDeviceId: venue.deviceId };
      for (const outcome of ["keep_charge", "remove_charge"]) {
        const bill = await billWith({ ...venue, cfg, ...tables }, [
          { name: "Ham", quantity: "0.050" },
        ]);
        const [line] = await rowsOf(venue, bill.billId);
        const [ticket] = await venue.db
          .select()
          .from(ticketItems)
          .where(eq(ticketItems.workingOrderLineId, line!.id));
        expect(ticket).toMatchObject({ quantity: 50, madeHere: true });
        const split = await inTx(venue, (tx) =>
          splitLinesWithinOrder(tx, cfg, bill.billId, [
            { lineNo: line!.lineNo, quantity: "0.020" },
          ]),
        );
        const dish = { ...bill, parent: line!, extra: line!, water: line! };
        const result = await post(
          dish,
          await bodyFor(dish, { quantity: "0.030", outcome }),
          venue.cookie.supervisor,
        );
        expect(result.status, JSON.stringify(result.json)).toBe(200);
        if (outcome === "remove_charge") {
          expect((await rowsOf(venue, bill.billId)).map(({ id }) => id)).not.toContain(line!.id);
          const [event] = await venue.db
            .select({ detail: orderEvents.detail })
            .from(orderEvents)
            .where(eq(orderEvents.lineId, line!.id));
          expect(event?.detail.voidedQuantity).toBe(30);
        }
        const [left] = await venue.db
          .select()
          .from(ticketItems)
          .where(eq(ticketItems.workingOrderLineId, split.get(line!.id)!.id));
        expect(left).toMatchObject({ quantity: 20, madeHere: true, state: "ready" });
        const answer = await send(
          venue.app,
          venue.cookie.staff,
          "GET",
          `${readPath}?lineIds=${line!.id}&quantities=0.050`,
        );
        expect(answer, outcome).toEqual({ status: 200, json: { cancelledLineIds: [] } });
      }
    } finally {
      await inTx(venue, (tx) => setMadeHere(tx, venue.deviceId, []));
    }
  });

  it("returns only visible full voids for Make now", async () => {
    await inTx(venue, (tx) => setMadeHere(tx, venue.deviceId, [venue.stationId]));
    const [device] = await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId));
    const profileId = device!.deviceProfileId;
    const [profile] = await venue.db
      .select()
      .from(deviceProfiles)
      .where(eq(deviceProfiles.id, profileId));
    try {
      const p = await billWith(
        { ...venue, cfg: { ...venue.cfg, sendingDeviceId: venue.deviceId } },
        [{ name: "Pizza" }, { name: "Water" }, { name: "Water" }],
        { release: "hold" },
      );
      const [pizza, removed, moved] = await rowsOf(venue, p.billId);
      const dish = { ...p, parent: removed!, extra: pizza!, water: moved! };
      const voided = await post(
        dish,
        await bodyFor(dish, { quantity: "1" }),
        venue.cookie.supervisor,
      );
      expect(voided.status, JSON.stringify(voided.json)).toBe(200);
      const [party] = await venue.db.select().from(parties).where(eq(parties.id, p.partyId));
      const move = await send(
        venue.app,
        venue.cookie.supervisor,
        "POST",
        `/api/bills/${p.billId}/move-dishes`,
        {
          lineIds: [moved!.id],
          toBillId: null,
          partyId: p.partyId,
          expectedPartyRevision: party!.revision,
          expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, p.billId))],
        },
      );
      expect(move.status, JSON.stringify(move.json)).toBe(200);
      expect(
        await venue.db
          .select({ kind: orderEvents.kind })
          .from(orderEvents)
          .where(eq(orderEvents.lineId, removed!.id)),
      ).toEqual([{ kind: "dish.cancelled" }]);

      const retained = await fixture("fire", true);
      const partial = await fixture("fire", true);
      for (const [bill, quantity] of [
        [retained, "2"],
        [partial, "1"],
      ] as const) {
        const result = await post(bill, await bodyFor(bill, { quantity, outcome: "keep_charge" }));
        expect(result.status, JSON.stringify(result.json)).toBe(200);
      }
      const query = new URLSearchParams();
      for (const [id, quantity] of [
        [removed!.id, "1.000"],
        [moved!.id, "1.000"],
        [retained.parent.id, "2.000"],
        [partial.parent.id, "2.000"],
        [randomUUID(), "1.000"],
        [removed!.id.toUpperCase(), "1.000"],
      ] as const) {
        query.append("lineIds", id);
        query.append("quantities", quantity);
      }
      const read = () => send(venue.app, venue.cookie.staff, "GET", `${readPath}?${query}`);
      const visible = await read();
      expect(visible.status, JSON.stringify(visible.json)).toBe(200);
      expect((visible.json.cancelledLineIds as string[]).sort()).toEqual(
        [removed!.id, retained.parent.id].sort(),
      );

      const [department] = await listDepartments(venue.db);
      const elsewhere = await inTx(venue, (tx) =>
        createZone(tx, { name: `Elsewhere-${randomUUID()}` }),
      );
      await inTx(venue, (tx) =>
        setProfileServiceAccess(tx, profileId, {
          departmentId: department!.id,
          allowedZoneIds: [elsewhere.id],
          startingZoneId: elsewhere.id,
        }),
      );
      expect(await read()).toEqual({ status: 200, json: { cancelledLineIds: [] } });
      await inTx(venue, (tx) =>
        tx.update(deviceProfiles).set({ capabilities: [] }).where(eq(deviceProfiles.id, profileId)),
      );
      expect(await read()).toMatchObject({
        status: 403,
        json: { code: "device.forbidden_action" },
      });
    } finally {
      await inTx(venue, async (tx) => {
        await setMadeHere(tx, venue.deviceId, []);
        await setProfileServiceAccess(tx, profileId, {
          departmentId: null,
          allowedZoneIds: null,
          startingZoneId: null,
        });
        await tx
          .update(deviceProfiles)
          .set({ capabilities: profile!.capabilities })
          .where(eq(deviceProfiles.id, profileId));
      });
    }
  });

  it.each([
    { ids: ["not-a-line"], quantities: [], field: "lineIds" },
    { ids: Array.from({ length: 51 }, () => randomUUID()), quantities: [], field: "lineIds" },
    { ids: [randomUUID()], quantities: [], field: "quantities" },
    { ids: [randomUUID()], quantities: ["0.000"], field: "quantities" },
    { ids: [randomUUID()], quantities: ["0.0001"], field: "quantities" },
    { ids: [randomUUID()], quantities: ["01.000"], field: "quantities" },
  ])("refuses a malformed or oversized Make now batch (%#)", async ({ ids, quantities, field }) => {
    const query = new URLSearchParams(ids.map((id) => ["lineIds", id]));
    quantities.forEach((quantity) => query.append("quantities", quantity));
    const result = await send(venue.app, venue.cookie.staff, "GET", `${readPath}?${query}`);
    expect(result).toMatchObject({
      status: 400,
      json: { code: "management.request_invalid", params: { field } },
    });
  });
});
