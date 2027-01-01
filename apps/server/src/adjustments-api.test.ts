import { seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import { removeBuiltInPermissionForTest, seedPersons } from "@waitron/identity/test/person-rows.js";
import { cancelItemHttp, cancelItemRequest } from "./testing/cancel-line.js";
import type { CancelItemAsk } from "./line-cancel.js";
import { kitchenTicketWords } from "./i18n/kitchen-ticket.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { readBillEditState } from "./bill-editing.js";
import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  activityLog,
  printJobs,
  products,
  roles,
  withTransaction,
  workingOrders,
  workingOrderLines,
  withFoldedPersonChanges,
} from "@waitron/db";
import { createPrinter } from "@waitron/printing";
import { clearRoutingCell, setRoutingCell } from "@waitron/venue-service";
import { createStation } from "./kitchen.js";
import { attachPrinterToStation } from "./station-printers.js";
import { detachPrinterFromStation } from "./testing/station-printers.js";
import { printedLines } from "./testing/decode-ticket.js";
import {
  adjustments,
  createAdjustmentReason,
  deleteAdjustmentReason,
  readAdjustmentSettings,
  saveAdjustmentSettings,
} from "@waitron/adjustments";
import { createPinThrottle, loginWithPin, persons } from "@waitron/identity";
import { decimal } from "@waitron/shared";
import { send, type Answer } from "./testing/bill-venue.js";
import { expectClosedByButton } from "./testing/exactly-paid-fixture.js";
import {
  billWith,
  inTx,
  lineIdOf,
  PINS,
  provisionAdjustmentVenue,
  REASONS,
  rowsOf,
  todayLine,
  type AdjustmentVenue,
} from "./testing/adjustment-venue.js";
import { DEVICE_COOKIE } from "./device-session.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { mountTillApi } from "./till-api.js";
import { SESSION_COOKIE } from "./till-session.js";
import { updateHeldOrder } from "./working-order-held-write.js";
import { parkOrder } from "./working-order-open.js";
import { crystallised, discountRowsHeldOn } from "./testing/bill-discounts.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import "./errors.js";
import { watchDerivations, watchedOrder, watchingDerivations } from "./testing/watched-scrypt.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { personHolding } from "./testing/session-holding.js";
import { BASIC_ACTIONS } from "./testing/session-device.js";
import { setStationPrinting } from "./testing/station-printing.js";

vi.mock("node:crypto", async (importOriginal) =>
  (await import("./testing/watched-scrypt.js")).watchedCrypto(await importOriginal()),
);

// The till's adjustment routes: apply, preview, and the reasons and
// approvers the till offers, over HTTP against a provisioned venue.
let venue: AdjustmentVenue;
let approvalReasonId: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
    await inTx(venue, (tx) => removeBuiltInPermissionForTest(tx, "staff", "cash.drawer"));
    approvalReasonId = (
      await inTx(venue, (tx) =>
        createAdjustmentReason(tx, {
          ...REASONS.complaint,
          name: "Approval required",
          names: {},
          maxAmount: decimal("0"),
        }),
      )
    ).id;
  },
});

async function revisionOf(billId: string): Promise<number> {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId)),
  );
  return row!.revision;
}

async function post(
  billId: string,
  body: Record<string, unknown>,
  opts: { cookie?: string; path?: "" | "/preview" } = {},
) {
  return send(
    venue.app,
    opts.cookie ?? (body.action === "cancel" ? venue.cookie.supervisor : venue.cookie.staff),
    "POST",
    `/api/working-orders/${billId}/adjustments${opts.path ?? ""}`,
    {
      submissionId: randomUUID(),
      expectedRevision: await revisionOf(billId),
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      lineId: null,
      reasonId: body.action === "cancel" ? venue.reasonId.houseVoid : venue.reasonId.house,
      note: null,
      ...body,
    },
  );
}

async function postCancel(
  billId: string,
  body: Record<string, unknown>,
  opts: { cookie?: string; path?: "" | "/preview" } = {},
) {
  if (opts.path === "/preview") return post(billId, body, opts);
  const [line] = await venue.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.id, body.lineId as string));
  return cancelItemHttp(
    venue.db,
    venue.app,
    opts.cookie ?? (body.action === "cancel" ? venue.cookie.supervisor : venue.cookie.staff),
    billId,
    line!.lineNo,
    body.quantity as string | undefined,
    {
      reasonId: (body.reasonId as string | undefined) ?? venue.reasonId.houseVoid,
      ...(body.lineIds === undefined ? {} : { lineIds: body.lineIds as string[] }),
      ...(body.approver === undefined
        ? {}
        : { approver: body.approver as { personId: string; pin: string } }),
      ...(body.preparationStarted === undefined
        ? {}
        : { preparationStarted: body.preparationStarted as boolean }),
    },
  );
}

function givenEntries(billId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({ id: activityLog.id })
      .from(activityLog)
      .where(and(eq(activityLog.kind, "discount.given"), eq(activityLog.subjectId, billId))),
  );
}

/** The change left the bill open; the button closes it, which writes the adjustment's record. */
const closed = (billId: string, change: Answer) =>
  expectClosedByButton(venue, venue.cookie.manager, billId, change);

function recordedOn(billId: string) {
  return inTx(venue, (tx) =>
    tx
      .select()
      .from(adjustments)
      .where(eq(adjustments.workingOrderId, billId))
      .orderBy(asc(adjustments.createdAt)),
  );
}

it("keeps Cancel item preview but refuses a public dish adjustment cancel save", async () => {
  const { billId } = await billWith(venue, [{ name: "Pizza", olives: 1 }]);
  const [dish, extra] = await rowsOf(venue, billId);
  const ask = { action: "cancel", lineId: dish!.id, quantity: "1" };
  expect((await post(billId, ask, { path: "/preview" })).status).toBe(200);
  for (const target of [
    { lineId: dish!.id },
    { lineId: null },
    { lineId: extra!.id, lineIds: [extra!.id, dish!.id] },
  ]) {
    const save = await post(billId, { action: "cancel", ...target });
    expect(save.status).toBe(400);
    expect(save.json).toMatchObject({
      code: "management.request_invalid",
      params: { field: "action" },
    });
  }
  expect(await recordedOn(billId)).toEqual([]);
});

it("keeps the public cancel preview and save for a sent extra", async () => {
  const { billId } = await billWith(venue, [{ name: "Pizza", olives: 1 }]);
  const [dish, extra] = await rowsOf(venue, billId);
  const ask = { action: "cancel", lineId: extra!.id };
  const preview = await post(billId, ask, { path: "/preview" });
  expect(preview.status).toBe(200);
  expect(preview.json).toMatchObject({ reduction: "1.50" });
  const saved = await post(billId, ask);
  expect(saved.status).toBe(200);
  expect(await recordedOn(billId)).toMatchObject([{ action: "cancel", reduction: 150 }]);
  expect((await rowsOf(venue, billId)).find((line) => line.id === dish!.id)).toEqual(dish);
});

describe("corrections through order actions on a station's printers", () => {
  it("sends HOLD CHANGED and HOLD LIFTED through the order edit routes", async () => {
    const printerId = await inTx(venue, async (tx) => {
      await setStationPrinting(tx, { printHeldWork: true });
      const printer = await createPrinter(tx, {
        name: `Held ${randomUUID()}`,
        transport: "cloud_poll",
        pollId: randomUUID(),
      });
      await attachPrinterToStation(tx, {
        stationId: venue.stationId,
        printerId: printer.id,
      });
      return printer.id;
    });
    try {
      const { billId } = await billWith(venue, [{ name: "Steak" }, { name: "Burger" }], {
        release: "hold",
      });
      const papers = () =>
        inTx(venue, async (tx) =>
          (
            await tx
              .select({ payload: printJobs.payload })
              .from(printJobs)
              .where(eq(printJobs.printerId, printerId))
          ).map((job) => printedLines(job.payload).join(" ")),
        );
      expect((await papers())[0]).toContain(kitchenTicketWords("es").hold);
      const changed = await send(
        venue.app,
        venue.cookie.staff,
        "PUT",
        `/api/working-orders/${billId}/lines/1`,
        {
          portionLineNos: [],
          revision: await revisionOf(billId),
          expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
          quantity: "2",
        },
      );
      expect(changed.status).toBe(200);
      expect((await papers()).slice(1)).toEqual([
        expect.stringContaining(kitchenTicketWords("es").holdChanged),
      ]);
      expect((await papers())[1]).toContain("RIBEYE");
      const steaks = (await rowsOf(venue, billId)).filter((row) => row.name === "Steak");
      const removed = await postCancel(billId, {
        lineId: steaks[0]!.id,
        lineIds: steaks.map((row) => row.id),
        quantity: "2",
      });
      expect(removed.status, JSON.stringify(removed.json)).toBe(200);
      expect((await papers()).slice(2)).toEqual([
        expect.stringContaining(kitchenTicketWords("es").holdCancelled),
      ]);
      expect((await papers())[2]).toContain("RIBEYE");
    } finally {
      await inTx(venue, async (tx) => {
        await detachPrinterFromStation(tx, { stationId: venue.stationId, printerId });
        await setStationPrinting(tx, { printHeldWork: false });
      });
    }
  });
  it("routes beer VOID only to a printer on its station, and steak VOID to a Grill-only printer too", async () => {
    const { beerId, printerIds, listed } = await inTx(venue, async (tx) => {
      const bar = await createStation(tx, { name: `Bar ${randomUUID()}` });
      const [beer] = await tx
        .select({ id: products.id })
        .from(products)
        .where(eq(products.name, "Draught beer"));
      await setRoutingCell(
        tx,
        { row: { kind: "product", productId: beer!.id }, zoneId: null },
        { kind: "station", stationId: bar.id },
      );
      const ids: string[] = [];
      const listed: [string, readonly string[]][] = [];
      for (const [label, stationIds] of [
        ["Both", [venue.stationId, bar.id]],
        ["Grill only", [venue.stationId]],
      ] as const) {
        const printer = await createPrinter(tx, {
          name: `${label} ${randomUUID()}`,
          transport: "cloud_poll",
          pollId: randomUUID(),
        });
        for (const stationId of stationIds)
          await attachPrinterToStation(tx, {
            stationId,
            printerId: printer.id,
          });
        ids.push(printer.id);
        listed.push([printer.id, stationIds]);
      }
      return { beerId: beer!.id, printerIds: ids, listed };
    });
    try {
      const { billId } = await billWith(venue, [{ name: "Steak" }, { name: "Draught beer" }]);
      const on = (printerId: string) =>
        inTx(venue, (tx) =>
          tx
            .select({ id: printJobs.id, payload: printJobs.payload })
            .from(printJobs)
            .where(eq(printJobs.printerId, printerId)),
        );
      const before = await Promise.all(printerIds.map(on));
      expect(before[0]).toHaveLength(1);
      expect(printedLines(before[0]![0]!.payload).join(" ")).toContain("RIBEYE");
      expect(printedLines(before[0]![0]!.payload).join(" ")).toContain("BEER");
      expect(before[1]).toHaveLength(1);
      expect(printedLines(before[1]![0]!.payload).join(" ")).toContain("RIBEYE");
      expect(printedLines(before[1]![0]!.payload).join(" ")).not.toContain("BEER");
      const beerVoid = await postCancel(billId, {
        action: "cancel",
        ...(await todayLine(venue, billId, 2)),
      });
      expect(beerVoid.status).toBe(200);
      const afterBeer = await Promise.all(printerIds.map(on));
      const beerSlips = afterBeer.map((jobs, i) =>
        jobs.filter((job) => !before[i]!.some((old) => old.id === job.id)),
      );
      expect(beerSlips[0]).toHaveLength(1);
      expect(printedLines(beerSlips[0]![0]!.payload).join(" ")).toContain("BEER");
      expect(printedLines(beerSlips[0]![0]!.payload).join(" ")).toContain(
        kitchenTicketWords("es").void,
      );
      expect(beerSlips[1]).toHaveLength(0);
      const steakVoid = await postCancel(billId, {
        action: "cancel",
        ...(await todayLine(venue, billId, 1)),
      });
      expect(steakVoid.status).toBe(200);
      const afterSteak = await Promise.all(printerIds.map(on));
      for (const i of [0, 1]) {
        const slips = afterSteak[i]!.filter(
          (job) => !afterBeer[i]!.some((old) => old.id === job.id),
        );
        expect(slips).toHaveLength(1);
        expect(printedLines(slips[0]!.payload).join(" ")).toContain("RIBEYE");
        expect(printedLines(slips[0]!.payload).join(" ")).toContain(kitchenTicketWords("es").void);
      }
    } finally {
      await inTx(venue, async (tx) => {
        for (const [printerId, stationIds] of listed)
          for (const stationId of stationIds)
            await detachPrinterFromStation(tx, { stationId, printerId });
        await clearRoutingCell(tx, {
          row: { kind: "product", productId: beerId },
          zoneId: null,
        });
      });
    }
  });
});

describe("weighed lines through the route (plan D4)", () => {
  it.each([
    [
      "10% off 0.333 kg of ham at €24.00/kg",
      "Ham",
      "0.333",
      { action: "discount_percent", percentBp: 1000 },
      "21.60",
      "0.80",
      "7.19",
    ],
    [
      "10% off 2.5 kg of fish at €12.99/kg",
      "Fish",
      "2.5",
      { action: "discount_percent", percentBp: 1000 },
      "11.69",
      "3.25",
      "29.23",
    ],
    [
      "€3.27 off the fish, nearest €29.20",
      "Fish",
      "2.5",
      { action: "discount_amount", amount: "3.27" },
      "11.68",
      "3.28",
      "29.20",
    ],
  ] as const)("%s", async (_what, name, quantity, ask, unit, achieved, lineTotal) => {
    const { billId, partyId } = await billWith(venue, [{ name, quantity }]);
    const lineId = await lineIdOf(venue, billId, 1);

    const preview = await post(billId, { lineId, ...ask }, { path: "/preview" });
    const applied = await post(billId, { lineId, ...ask });

    expect(preview.status).toBe(200);
    expect(preview.json).toMatchObject({
      reduction: achieved,
      needsApproval: null,
      lines: [
        { lineId, reduction: achieved, rows: [{ quantity: expect.any(String), unitGross: unit }] },
      ],
    });
    expect(applied.status).toBe(200);
    // Held on the line until the invoice (plan A1621 PR 7c), which writes its price and record.
    expect(applied.json).toEqual({
      adjustmentIds: [],
      revision: expect.any(Number),
      party: { id: partyId, revision: expect.any(Number) },
    });
    await crystallised(venue, billId);
    const [row] = await rowsOf(venue, billId);
    expect(row).toMatchObject({
      unitPriceGross: unit,
      lineTotal,
      listUnitPriceGross: expect.any(String),
    });
    const [recorded] = await recordedOn(billId);
    expect((recorded!.reduction / 100).toFixed(2)).toBe(achieved);
  });

  it("refuses €3.24 off the fish, which the line's whole-cent prices could take only as €3.23, in preview and apply alike, writing nothing", async () => {
    const { billId } = await billWith(venue, [{ name: "Fish", quantity: "2.5" }]);
    const lineId = await lineIdOf(venue, billId, 1);
    const ask = { lineId, action: "discount_amount", amount: "3.24" };
    const before = await rowsOf(venue, billId);

    const preview = await post(billId, ask, { path: "/preview" });
    const applied = await post(billId, ask);

    for (const refused of [preview, applied]) {
      expect(refused.status).toBe(409);
      expect(refused.json).toMatchObject({
        code: "adjustment.exceeds_amount",
        params: { requested: "3.24", available: "3.23" },
      });
    }
    expect(await inTx(venue, (tx) => discountRowsHeldOn(tx, billId))).toEqual([]);
    expect(await recordedOn(billId)).toEqual([]);
    expect(await rowsOf(venue, billId)).toEqual(before);
  });
});

describe("approval through the route (plan D6)", () => {
  const comp = async (billId: string) => ({
    ...(await todayLine(venue, billId, 1)),
    action: "comp",
    reasonId: approvalReasonId,
  });

  it("refuses a staff member's comp with no approver, then applies it with a manager's PIN, leaving the waiter signed in", async () => {
    const { billId } = await billWith(venue, [{ name: "Burger" }, { name: "Bottle" }]);

    const refused = await post(billId, await comp(billId), { cookie: venue.cookie.staff });
    expect(refused.status).toBe(403);
    expect(refused.json).toEqual({
      code: "adjustment.approval_required",
      params: { approval: "limit" },
    });

    const applied = await post(
      billId,
      { ...(await comp(billId)), approver: { personId: venue.managerId, pin: PINS.manager } },
      { cookie: venue.cookie.staff },
    );
    expect(applied.status).toBe(200);
    await crystallised(venue, billId);
    expect((await recordedOn(billId))[0]).toMatchObject({
      requestedBy: venue.staffId,
      approvedBy: venue.managerId,
    });
    // The waiter's session is untouched by the manager's PIN.
    const lines = await send(
      venue.app,
      venue.cookie.staff,
      "GET",
      `/api/working-orders/${billId}/lines`,
    );
    expect(lines.status).toBe(200);
  });

  it("refuses a PIN without adjustment.approve", async () => {
    const { billId } = await billWith(venue, [{ name: "Burger" }]);
    const refused = await post(
      billId,
      { ...(await comp(billId)), approver: { personId: venue.staffId, pin: PINS.staff } },
      { cookie: venue.cookie.staff },
    );
    expect(refused.status).toBe(403);
    expect(refused.json).toEqual({
      code: "adjustment.approval_required",
      params: { approval: "limit" },
    });
    expect(await recordedOn(billId)).toEqual([]);
  });

  it("applies a supervisor's zero-limit comp with no PIN", async () => {
    const { billId } = await billWith(venue, [{ name: "Burger" }]);
    const applied = await post(billId, await comp(billId), { cookie: venue.cookie.supervisor });
    expect(applied.status).toBe(200);
    await closed(billId, applied);
    expect((await recordedOn(billId))[0]).toMatchObject({
      requestedBy: venue.supervisorId,
      approvedBy: null,
    });
  });

  it("answers a damaged comp settings document as a server failure", async () => {
    const { billId } = await billWith(venue, [{ name: "Burger" }]);
    const previous = venue.db.execute<{ doc: string }>(
      sql`select doc from settings where module = 'adjustments'`,
    ).rows[0];
    venue.db.execute(
      sql`insert into settings (module, version, revision, doc, updated_at) values ('adjustments', 1, 1, '{"maxBillComp":-1}', '2026-11-09T12:00:00.000Z') on conflict(module) do update set doc = excluded.doc`,
    );
    try {
      const response = await post(billId, await comp(billId), { path: "/preview" });
      expect(response.status).toBe(500);
      expect(response.json).toEqual({
        code: "settings.invalid",
        params: { module: "adjustments", field: "maxBillComp" },
      });
      expect(await recordedOn(billId)).toEqual([]);
    } finally {
      if (previous)
        venue.db.execute(
          sql`update settings set doc = ${previous.doc} where module = 'adjustments'`,
        );
      else venue.db.execute(sql`delete from settings where module = 'adjustments'`);
    }
  });

  it("past the bill limit, refuses Staff and applies a Supervisor's PIN", async () => {
    const save = (maxBillComp: string | null) =>
      inTx(venue, async (tx) =>
        saveAdjustmentSettings(
          tx,
          {
            maxBillComp: maxBillComp === null ? null : decimal(maxBillComp),
          },
          { expectedRevision: (await readAdjustmentSettings(tx)).revision, personId: null },
        ),
      );
    await save("10.00");
    try {
      const { billId } = await billWith(venue, [{ name: "Burger" }]);
      const preview = await post(billId, await comp(billId), {
        cookie: venue.cookie.staff,
        path: "/preview",
      });
      expect(preview.json).toMatchObject({
        needsApproval: {
          by: "limit",
          permission: "adjustment.approve",
          limit: { kind: "bill", amount: "10.00", percentBp: null },
        },
      });
      expect(await recordedOn(billId)).toEqual([]);
      const refused = await post(
        billId,
        { ...(await comp(billId)), approver: { personId: venue.staffId, pin: PINS.staff } },
        { cookie: venue.cookie.staff },
      );
      expect([refused.status, refused.json]).toEqual([
        403,
        { code: "adjustment.approval_required", params: { approval: "limit" } },
      ]);
      expect(await recordedOn(billId)).toEqual([]);
      const applied = await post(
        billId,
        {
          ...(await comp(billId)),
          approver: { personId: venue.supervisorId, pin: PINS.supervisor },
        },
        { cookie: venue.cookie.staff },
      );
      expect(applied.status).toBe(200);
      await closed(billId, applied);
      expect((await recordedOn(billId))[0]).toMatchObject({
        reduction: 1200,
        approvedBy: venue.supervisorId,
      });
    } finally {
      await save(null);
    }
  });

  it("answers everything off under a reason without Free as 409 free_not_allowed", async () => {
    const { billId } = await billWith(venue, [{ name: "Salad" }]);
    const off = {
      action: "discount_percent",
      percentBp: 10000,
      reasonId: venue.reasonId.staffMeal,
    };
    for (const path of ["/preview", ""] as const) {
      const refused = await post(billId, off, { cookie: venue.cookie.manager, path });
      expect([refused.status, refused.json]).toEqual([
        409,
        { code: "adjustment.free_not_allowed", params: {} },
      ]);
    }
    expect(await recordedOn(billId)).toEqual([]);
  });

  it("gives unknown, suspended and wrong-PIN approvers one answer and one derivation", async () => {
    const [suspended, active] = await inTx(venue, (tx) =>
      seedPersons(tx, [
        {
          displayName: "Suspended adjustment manager",
          role: "manager",
          status: "suspended",
          pinHash: fixturePinHash(PINS.manager),
        },
        {
          displayName: "Active adjustment manager",
          role: "manager",
          pinHash: fixturePinHash(PINS.manager),
        },
      ]),
    );
    const causes = {
      unknown: { personId: randomUUID(), pin: PINS.manager },
      suspended: { personId: suspended!.id, pin: PINS.manager },
      wrongPin: { personId: active!.id, pin: "0000" },
    };
    try {
      for (const [cause, approver] of Object.entries(causes)) {
        const { billId } = await billWith(venue, [{ name: "Burger" }]);
        const body = {
          submissionId: randomUUID(),
          expectedRevision: await revisionOf(billId),
          expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
          note: null,
          ...(await comp(billId)),
          approver,
        };
        const { result, outside, order } = await watchingDerivations(async () =>
          venue.app.request(`/api/working-orders/${billId}/adjustments`, {
            method: "POST",
            headers: { "content-type": "application/json", cookie: venue.cookie.staff },
            body: JSON.stringify(body),
          }),
        );
        expect({ status: result.status, body: await result.json() }, cause).toEqual({
          status: 401,
          body: { error: { code: "pin.invalid", params: {} } },
        });
        expect(outside + order.length, cause).toBe(1);
        expect(await recordedOn(billId), cause).toEqual([]);
      }
    } finally {
      await inTx(venue, (tx) =>
        tx
          .update(persons)
          .set(withFoldedPersonChanges({ status: "suspended" }))
          .where(eq(persons.id, active!.id)),
      );
    }
  });

  it("answers a wrong PIN as pin.invalid, 401", async () => {
    const { billId } = await billWith(venue, [{ name: "Burger" }]);
    const refused = await post(
      billId,
      { ...(await comp(billId)), approver: { personId: venue.managerId, pin: "0000" } },
      { cookie: venue.cookie.staff },
    );
    expect(refused.status).toBe(401);
    expect(refused.json).toMatchObject({ code: "pin.invalid" });
    expect(await recordedOn(billId)).toEqual([]);
  });

  describe("the limit on wrong approver PINs", () => {
    /** The till routes on this venue with a wrong-PIN limit on a clock the case moves. */
    function throttledApp() {
      const clockAt = { now: 1_000_000 };
      const app = new Hono();
      mountTillApi(
        app,
        {
          admission: testTradingAdmission(),
          db: venue.db,
          backend: venue.backend,
          clock: venue.clock,
          cfg: venue.cfg,
          secureCookies: false,
          venueLocale: venue.venueLocale,
          pinThrottle: createPinThrottle({ now: () => clockAt.now }),
        },
        () => {},
      );
      return { app, clockAt };
    }

    async function postOn(app: Hono, billId: string, body: Record<string, unknown>) {
      return send(app, venue.cookie.staff, "POST", `/api/working-orders/${billId}/adjustments`, {
        submissionId: randomUUID(),
        expectedRevision: await revisionOf(billId),
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
        note: null,
        ...body,
      });
    }

    const approvedBy = (pin: string) => ({ approver: { personId: venue.managerId, pin } });

    it("after four wrong PINs even the right one is 429 pin.throttled and applies nothing, until the wait is over", async () => {
      const { app, clockAt } = throttledApp();
      const { billId } = await billWith(venue, [{ name: "Burger" }]);

      for (let i = 0; i < 4; i += 1) {
        const wrong = await postOn(app, billId, { ...(await comp(billId)), ...approvedBy("0000") });
        expect(wrong.status).toBe(401);
        expect(wrong.json).toMatchObject({ code: "pin.invalid" });
      }
      const throttled = await postOn(app, billId, {
        ...(await comp(billId)),
        ...approvedBy(PINS.manager),
      });

      expect(throttled.status).toBe(429);
      expect(throttled.json).toEqual({ code: "pin.throttled", params: { retryAfterSeconds: 2 } });
      expect(await recordedOn(billId)).toEqual([]);

      clockAt.now += 2_001;
      const applied = await postOn(app, billId, {
        ...(await comp(billId)),
        ...approvedBy(PINS.manager),
      });
      expect(applied.status).toBe(200);
      await closed(billId, applied);
      expect(await recordedOn(billId)).toMatchObject([{ approvedBy: venue.managerId }]);
    });

    it("counts wrong PINs sent to the cash drawer from the same device toward the same approver", async () => {
      const { app } = throttledApp();
      const { billId } = await billWith(venue, [{ name: "Burger" }]);
      // The staff session on a second till device of the venue, whose profile may open a drawer.
      const [drawerProfile] = await inTx(venue, (tx) =>
        seedDeviceProfiles(tx, {
          name: "Drawer till",
          formFactor: "pos",
          capabilities: [...BASIC_ACTIONS, "open-cash-drawer"],
        }),
      );
      const drawerDevice = await enrolDeviceForTest(venue.db, venue.cfg, {
        name: "Drawer till device",
        profileId: drawerProfile!.id,
      });
      const onDrawerDevice = await inTx(venue, (tx) =>
        loginWithPin(tx, {
          deviceId: drawerDevice.deviceId,
          personId: venue.staffId,
          pin: PINS.staff,
        }),
      );
      const staffSession = `${SESSION_COOKIE}=${onDrawerDevice.token}; ${DEVICE_COOKIE}=${drawerDevice.deviceId}.${drawerDevice.token}`;

      for (let i = 0; i < 4; i += 1) {
        const drawer = await send(app, staffSession, "POST", "/api/drawer/open", {
          override: { personId: venue.managerId, pin: "0000" },
        });
        expect(drawer.status).toBe(401);
      }
      const throttled = await send(
        app,
        staffSession,
        "POST",
        `/api/working-orders/${billId}/adjustments`,
        {
          submissionId: randomUUID(),
          expectedRevision: await revisionOf(billId),
          expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
          note: null,
          ...(await comp(billId)),
          ...approvedBy(PINS.manager),
        },
      );

      expect(throttled.status).toBe(429);
      expect(throttled.json).toMatchObject({ code: "pin.throttled" });
      expect(await recordedOn(billId)).toEqual([]);
    });

    it("counts wrong PINs per device: a session on another device of the same till starts its own count", async () => {
      const { app } = throttledApp();
      const { billId } = await billWith(venue, [{ name: "Burger" }]);
      const [tillProfile, handheldProfile] = await inTx(venue, (tx) =>
        seedDeviceProfiles(tx, [
          { name: "Bucket till", formFactor: "pos", capabilities: [...BASIC_ACTIONS] },
          {
            name: "Bucket phone",
            formFactor: "pos",
            capabilities: [...BASIC_ACTIONS],
          },
        ]),
      );
      const till = await enrolDeviceForTest(venue.db, venue.cfg, {
        name: "Bucket till device",
        profileId: tillProfile!.id,
      });

      const handheld = await enrolDeviceForTest(venue.db, venue.cfg, {
        name: "Bucket phone device",
        profileId: handheldProfile!.id,
      });
      const sessionOn = async (deviceId: string) => {
        const session = await inTx(venue, (tx) =>
          loginWithPin(tx, { deviceId, personId: venue.staffId, pin: PINS.staff }),
        );
        const device = deviceId === till.deviceId ? till : handheld;
        return `${SESSION_COOKIE}=${session.token}; ${DEVICE_COOKIE}=${device.deviceId}.${device.token}`;
      };
      const adjustAs = async (cookie: string, pin: string) =>
        send(app, cookie, "POST", `/api/working-orders/${billId}/adjustments`, {
          submissionId: randomUUID(),
          expectedRevision: await revisionOf(billId),
          expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
          note: null,
          ...(await comp(billId)),
          ...approvedBy(pin),
        });

      const first = await sessionOn(till.deviceId);
      for (let i = 0; i < 4; i += 1) {
        expect((await adjustAs(first, "0000")).status).toBe(401);
      }
      const sameDevice = await adjustAs(await sessionOn(till.deviceId), PINS.manager);
      expect(sameDevice.status).toBe(429);
      expect(sameDevice.json).toMatchObject({ code: "pin.throttled" });

      const otherDevice = await adjustAs(await sessionOn(handheld.deviceId), PINS.manager);
      expect(otherDevice.status).toBe(200);
      await closed(billId, otherDevice);
      expect(await recordedOn(billId)).toMatchObject([{ approvedBy: venue.managerId }]);
    });

    it("an approver sent with an adjustment that needs none is never checked, so a wrong PIN there does not count", async () => {
      const { app } = throttledApp();
      const { billId } = await billWith(venue, [{ name: "Burger" }, { name: "Water" }]);

      for (let i = 0; i < 5; i += 1) {
        const noApprovalNeeded = await postOn(app, billId, {
          ...(await todayLine(venue, billId, 2)),
          action: "discount_percent",
          percentBp: 100,
          reasonId: venue.reasonId.house,
          ...approvedBy("0000"),
        });
        expect(noApprovalNeeded.status).toBe(200);
      }
      const applied = await postOn(app, billId, {
        ...(await comp(billId)),
        ...approvedBy(PINS.manager),
      });
      expect(applied.status).toBe(200);
    });
  });

  it("says in the preview who must approve, before anyone is asked", async () => {
    const { billId } = await billWith(venue, [{ name: "Burger" }]);
    const preview = await post(billId, await comp(billId), {
      cookie: venue.cookie.staff,
      path: "/preview",
    });
    expect(preview.json).toMatchObject({
      reduction: "12.00",
      nominalValue: "12.00",
      needsApproval: { by: "limit", permission: "adjustment.approve", limit: { kind: "reason" } },
    });
    expect(await recordedOn(billId)).toEqual([]);
  });
});

describe("a cancel's approval through the route (A758 D12, D13)", () => {
  const cancel = async (billId: string, preparationStarted = true) => ({
    preparationStarted,
    ...(await todayLine(venue, billId, 1)),
    action: "cancel",
  });

  it("says in the preview that a fired dish's cancel needs someone who can approve discounts", async () => {
    const { billId } = await billWith(venue, [{ name: "Burger" }]);
    const preview = await postCancel(billId, await cancel(billId), {
      cookie: venue.cookie.staff,
      path: "/preview",
    });
    expect(preview.status).toBe(200);
    expect(preview.json).toMatchObject({
      needsApproval: { by: "served", permission: "adjustment.approve" },
    });
    expect(await recordedOn(billId)).toEqual([]);
  });

  it("refuses a staff member's cancel of a fired dish, then applies it with a manager's PIN", async () => {
    const { billId } = await billWith(venue, [{ name: "Burger" }]);

    const refused = await postCancel(billId, await cancel(billId), { cookie: venue.cookie.staff });
    expect(refused.status).toBe(403);
    expect(refused.json).toEqual({
      code: "adjustment.approval_required",
      params: { approval: "served" },
    });
    expect(await recordedOn(billId)).toEqual([]);

    const applied = await postCancel(
      billId,
      { ...(await cancel(billId)), approver: { personId: venue.managerId, pin: PINS.manager } },
      { cookie: venue.cookie.staff },
    );
    expect(applied.status).toBe(200);
    expect(await recordedOn(billId)).toMatchObject([
      { action: "cancel", requestedBy: venue.staffId, approvedBy: venue.managerId },
    ]);
    expect(await rowsOf(venue, billId)).toEqual([]);
  });

  it("applies a staff member's cancel of a held dish with no PIN", async () => {
    const { billId } = await billWith(venue, [{ name: "Burger" }], { release: "hold" });
    const preview = await postCancel(billId, await cancel(billId, false), {
      cookie: venue.cookie.staff,
      path: "/preview",
    });
    expect(preview.json).toMatchObject({ needsApproval: null });

    const applied = await postCancel(billId, await cancel(billId, false), {
      cookie: venue.cookie.staff,
    });
    expect(applied.status).toBe(200);
    expect(await recordedOn(billId)).toMatchObject([
      {
        action: "cancel",
        requestedBy: venue.staffId,
        approvedBy: null,
        reasonId: venue.reasonId.houseVoid,
        preparationStarted: false,
      },
    ]);
    expect(await rowsOf(venue, billId)).toEqual([]);
  });

  it("applies a staff member's cancel of an unsent dish with no PIN", async () => {
    const { billId, revision } = await billWith(venue, []);
    await updateHeldOrder({ admission: testTradingAdmission(), db: venue.db }, venue.cfg, billId, {
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      revision,
      lines: [{ menuItemId: venue.item("Burger"), quantity: "1" }],
      operatorId: venue.staffId,
    });

    const applied = await postCancel(billId, await cancel(billId, false), {
      cookie: venue.cookie.staff,
    });

    expect(applied.status).toBe(200);
    expect(await recordedOn(billId)).toMatchObject([
      {
        action: "cancel",
        requestedBy: venue.staffId,
        approvedBy: null,
        reasonId: venue.reasonId.houseVoid,
        preparationStarted: false,
      },
    ]);
    expect(await rowsOf(venue, billId)).toEqual([]);
  });

  it("refuses another staff member's PIN as the approver of a fired dish's cancel", async () => {
    const { billId } = await billWith(venue, [{ name: "Burger" }]);
    const pin = "5151";
    const [colleague] = await inTx(venue, (tx) =>
      seedPersons(tx, { displayName: "Paul", pinHash: fixturePinHash(pin), role: "staff" }),
    );

    const refused = await postCancel(
      billId,
      { ...(await cancel(billId)), approver: { personId: colleague!.id, pin } },
      { cookie: venue.cookie.staff },
    );

    expect(refused.status).toBe(403);
    expect(refused.json).toEqual({
      code: "adjustment.approval_required",
      params: { approval: "served" },
    });
    expect(await recordedOn(billId)).toEqual([]);
    expect(await rowsOf(venue, billId)).toHaveLength(1);
  });

  it("applies a staff member's cancel of a fired dish with a supervisor's PIN", async () => {
    const { billId } = await billWith(venue, [{ name: "Burger" }]);

    const applied = await postCancel(
      billId,
      {
        ...(await cancel(billId)),
        approver: { personId: venue.supervisorId, pin: PINS.supervisor },
      },
      { cookie: venue.cookie.staff },
    );

    expect(applied.status).toBe(200);
    expect(await recordedOn(billId)).toMatchObject([
      { action: "cancel", requestedBy: venue.staffId, approvedBy: venue.supervisorId },
    ]);
    expect(await rowsOf(venue, billId)).toEqual([]);
  });
});

describe("an approver's PIN derives its key outside the write lock", () => {
  const anotherWriter = () => withTransaction(venue.db, (tx) => tx.execute(sql`select 1`));

  afterEach(async () => {
    await watchedOrder();
  });

  it("applies a comp on a manager's PIN while another writer commits during the PIN check", async () => {
    const { billId } = await billWith(venue, [{ name: "Burger" }]);
    watchDerivations(PINS.manager, anotherWriter, anotherWriter, anotherWriter);

    const applied = await post(
      billId,
      {
        ...(await todayLine(venue, billId, 1)),
        action: "comp",
        reasonId: approvalReasonId,
        approver: { personId: venue.managerId, pin: PINS.manager },
      },
      { cookie: venue.cookie.staff },
    );

    expect(applied.status).toBe(200);
    expect(await watchedOrder()).toEqual(["writer", "derived"]);
    await closed(billId, applied);
    expect((await recordedOn(billId))[0]).toMatchObject({ approvedBy: venue.managerId });
  });

  it("derives no key for an approver sent with an adjustment the bill refuses", async () => {
    const { billId } = await billWith(venue, [{ name: "Burger" }]);
    watchDerivations(PINS.manager, anotherWriter);

    const refused = await post(
      billId,
      {
        ...(await todayLine(venue, billId, 1)),
        action: "comp",
        reasonId: approvalReasonId,
        expectedRevision: (await revisionOf(billId)) + 1,
        approver: { personId: venue.managerId, pin: PINS.manager },
      },
      { cookie: venue.cookie.staff },
    );

    expect(refused.status).toBe(409);
    expect(refused.json).toMatchObject({ code: "working_order.out_of_date" });
    expect(await watchedOrder()).toEqual([]);
  });

  it("derives no key for an approver sent with an adjustment that needs none", async () => {
    const { billId } = await billWith(venue, [{ name: "Burger" }, { name: "Water" }]);
    watchDerivations(PINS.manager, anotherWriter);

    const applied = await post(
      billId,
      {
        ...(await todayLine(venue, billId, 2)),
        action: "discount_percent",
        percentBp: 100,
        reasonId: venue.reasonId.house,
        approver: { personId: venue.managerId, pin: PINS.manager },
      },
      { cookie: venue.cookie.staff },
    );

    expect(applied.status).toBe(200);
    expect(await watchedOrder()).toEqual([]);
  });
});

describe("a preview that tries the change on the bill", () => {
  it("tells no one watching for commits, where the save it previews does", async () => {
    const { billId } = await billWith(venue, [{ name: "Steak" }, { name: "Burger" }]);
    const comped = await post(billId, { lineId: await lineIdOf(venue, billId, 2), action: "comp" });
    expect(comped.status, JSON.stringify(comped.json)).toBe(200);
    // A cancel on a bill holding a discount works its total out by making the cancel and undoing it.
    const cancel = { ...(await todayLine(venue, billId, 1)), action: "cancel", quantity: "1" };
    const commitsOf = async (path: "" | "/preview") => {
      let heard = 0;
      const stop = venue.db.onCommit(() => (heard += 1));
      try {
        const answer = await postCancel(billId, cancel, { path });
        expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      } finally {
        stop();
      }
      return heard;
    };
    // The device's first request of the test also notes when it was last seen.
    expect((await postCancel(billId, cancel, { path: "/preview" })).status).toBe(200);
    expect([await commitsOf("/preview"), await commitsOf("")]).toEqual([0, 1]);
  });
});

describe("a cancel's preview", () => {
  it("names the line it removes and what the bill loses, writing nothing", async () => {
    const { billId } = await billWith(venue, [{ name: "Steak", quantity: "2" }]);
    const steak = await todayLine(venue, billId, 1);
    const { lineId } = steak;
    const before = await rowsOf(venue, billId);

    const preview = await post(
      billId,
      { ...steak, action: "cancel", quantity: "1" },
      { path: "/preview" },
    );

    expect(preview.json).toEqual({
      reduction: "25.00",
      nominalValue: "25.00",
      needsApproval: null,
      billTotal: { before: "50.00", after: "25.00" },
      lines: [{ lineId, lineNo: 1, reduction: "25.00", rows: [] }],
    });
    expect(await recordedOn(billId)).toEqual([]);
    // Steak ×2 is two portions, each its own row (A803); neither is touched.
    expect((await rowsOf(venue, billId))[0]).toMatchObject({ quantity: "1.000" });
    expect(await rowsOf(venue, billId)).toEqual(before);
  });

  it("previews a cancel of 1 of Pizza ×2 with olives as exactly what the applied cancel takes off the bill", async () => {
    const { billId } = await billWith(venue, [{ name: "Pizza", quantity: "2", olives: 1 }]);
    const pizza = await todayLine(venue, billId, 1);
    const totalOf = async () =>
      (await rowsOf(venue, billId)).reduce(
        (sum, row) => sum + Math.round(Number(row.lineTotal) * 100),
        0,
      );
    const before = await totalOf();

    const preview = await post(
      billId,
      { ...pizza, action: "cancel", quantity: "1" },
      { path: "/preview" },
    );
    const applied = await postCancel(billId, {
      ...pizza,
      action: "cancel",
      quantity: "1",
      preparationStarted: true,
    });

    expect(applied.status).toBe(200);
    expect(
      (await rowsOf(venue, billId)).map((row) => [row.name, row.quantity, row.lineTotal]),
    ).toEqual([
      ["Pizza", "1.000", "9.00"],
      ["Olives", "1.000", "1.50"],
    ]);
    expect(before - (await totalOf())).toBe(1050);
    expect(preview.json).toMatchObject({ reduction: "10.50", nominalValue: "10.50" });
    expect((await recordedOn(billId))[0]).toMatchObject({
      action: "cancel",
      quantity: 1000,
      reduction: 1050,
      nominalValue: 1050,
    });
  });
});

describe("the route's own rules", () => {
  it("answers a resent adjustment with the first answer, applying it once", async () => {
    const { billId } = await billWith(venue, [{ name: "Bottle" }]);
    const body = {
      submissionId: randomUUID(),
      expectedRevision: await revisionOf(billId),
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      lineId: null,
      reasonId: venue.reasonId.house,
      action: "discount_amount",
      amount: "5.00",
      note: null,
    };
    const path = `/api/working-orders/${billId}/adjustments`;

    const first = await send(venue.app, venue.cookie.supervisor, "POST", path, body);
    const again = await send(venue.app, venue.cookie.supervisor, "POST", path, body);

    expect(first.status).toBe(200);
    expect(again.json).toEqual(first.json);
    expect(await inTx(venue, (tx) => discountRowsHeldOn(tx, billId))).toMatchObject([
      { action: "discount_amount", amount: 500 },
    ]);
    expect(await givenEntries(billId)).toHaveLength(1);
    expect(await inTx(venue, (tx) => storedOrderTotal(tx, billId))).toBe("25.00");
  });

  it("comps a whole bill free as a 100% percentage", async () => {
    const { billId } = await billWith(venue, [{ name: "Steak" }, { name: "Burger" }]);

    const answer = await post(
      billId,
      { action: "discount_percent", percentBp: 10000 },
      { cookie: venue.cookie.staff },
    );

    expect(answer.status).toBe(200);
    await closed(billId, answer);
    const recorded = await recordedOn(billId);
    expect(recorded).toEqual([
      expect.objectContaining({
        lineId: null,
        action: "discount_percent",
        percentBp: 10000,
        afterAmount: 0,
      }),
    ]);
    expect(recorded[0]!.reduction).toBe(recorded[0]!.beforeAmount);
    expect(recorded[0]!.reduction).toBeGreaterThan(0);
  });

  it("maps each refusal to its status", async () => {
    const { billId } = await billWith(venue, [
      { name: "Bottle" },
      { name: "Pizza", quantity: "2", olives: 1 },
    ]);
    const bottle = await lineIdOf(venue, billId, 1);
    const cases: [Record<string, unknown>, number, string][] = [
      [
        { lineId: bottle, action: "discount_amount", amount: "40.00" },
        409,
        "adjustment.exceeds_amount",
      ],
      [
        { lineId: bottle, action: "cancel", reasonId: venue.reasonId.complaint },
        400,
        "management.request_invalid",
      ],
      [
        { lineId: bottle, action: "cancel", reasonId: venue.reasonId.mistake },
        400,
        "management.request_invalid",
      ],
      [{ lineId: bottle, action: "comp", quantity: "2" }, 400, "adjustment.quantity_invalid"],
      [
        { ...(await todayLine(venue, billId, 3)), action: "comp", quantity: "1" },
        400,
        "adjustment.quantity_invalid",
      ],
      [{ lineId: randomUUID(), action: "comp" }, 400, "tab.line_not_found"],
      [
        { lineId: bottle, action: "comp", reasonId: randomUUID() },
        400,
        "adjustment_reason.not_found",
      ],
      [{ lineId: bottle, action: "comp", expectedRevision: 0 }, 409, "working_order.out_of_date"],
    ];
    for (const [body, status, code] of cases) {
      const answer = await post(billId, body);
      expect([answer.status, answer.json.code]).toEqual([status, code]);
    }
    const previews: [Record<string, unknown>, string][] = [
      [{ lineId: randomUUID(), action: "comp" }, "tab.line_not_found"],
      [{ lineId: bottle, action: "comp", reasonId: randomUUID() }, "adjustment_reason.not_found"],
    ];
    for (const [body, code] of previews) {
      const answer = await post(billId, body, { path: "/preview" });
      expect([answer.status, answer.json.code]).toEqual([400, code]);
    }
    expect(await recordedOn(billId)).toEqual([]);
  });

  it("comps a dish on an open counter order, which has no party, recording it once", async () => {
    const orderId = randomUUID();
    await parkOrder({ db: venue.db }, venue.cfg, {
      id: orderId,
      lines: [{ menuItemId: venue.item("Burger"), quantity: "1" }],
      zoneId: venue.tables.zoneId,
      operatorId: venue.staffId,
    });
    const [order] = await inTx(venue, (tx) =>
      tx
        .select({ status: workingOrders.status, partyId: workingOrders.partyId })
        .from(workingOrders)
        .where(eq(workingOrders.id, orderId)),
    );
    expect(order).toEqual({ status: "open", partyId: null });
    const revision = await revisionOf(orderId);
    const rows = await rowsOf(venue, orderId);

    const answer = await post(orderId, { lineId: rows[0]!.id, action: "comp" });

    expect(answer.status).toBe(200);
    expect(answer.json).toEqual({
      adjustmentIds: [],
      revision: revision + 1,
      party: null,
    });
    expect(await revisionOf(orderId)).toBe(answer.json.revision);
    const { json } = await closed(orderId, answer);
    expect(json.invoice).toMatchObject({ total: "0.00", tender: { method: "unpaid" } });
    expect(await recordedOn(orderId)).toMatchObject([
      { action: "comp", lineId: rows[0]!.id, reduction: 1200 },
    ]);
    expect((await rowsOf(venue, orderId)).map((row) => [row.name, row.lineTotal])).toEqual([
      ["Burger", "0.00"],
    ]);
  });

  it("answers the saved revision when 100% off a dish leaves nothing to pay on a counter order holding Free on another", async () => {
    const orderId = randomUUID();
    await parkOrder({ db: venue.db }, venue.cfg, {
      id: orderId,
      lines: [
        { menuItemId: venue.item("Burger"), quantity: "1" },
        { menuItemId: venue.item("Bread"), quantity: "1" },
      ],
      zoneId: venue.tables.zoneId,
      operatorId: venue.staffId,
    });
    const rows = await rowsOf(venue, orderId);
    expect((await post(orderId, { lineId: rows[1]!.id, action: "comp" })).status).toBe(200);

    const answer = await post(orderId, {
      lineId: rows[0]!.id,
      action: "discount_percent",
      percentBp: 10000,
    });

    expect(answer.status).toBe(200);
    expect(await revisionOf(orderId)).toBe(answer.json.revision);
    expect((await closed(orderId, answer)).json.invoice).toMatchObject({ total: "0.00" });
  });

  it("answers the saved revision when cancelling an extra leaves a bill holding 10% off paid", async () => {
    const { billId } = await billWith(venue, [{ name: "Pizza", olives: 1 }]);
    const [, extra] = await rowsOf(venue, billId);
    expect((await post(billId, { action: "discount_percent", percentBp: 1000 })).status).toBe(200);
    // 10% off the €9.00 pizza once its €1.50 olives are cancelled.
    const paid = await send(
      venue.app,
      venue.cookie.staff,
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        method: "cash",
        amount: "8.10",
        applied: "8.10",
        tip: "0.00",
        tendered: "8.10",
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      },
    );
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(paid.json).not.toHaveProperty("invoice");

    const answer = await post(billId, { action: "cancel", lineId: extra!.id });

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await revisionOf(billId)).toBe(answer.json.revision);
    expect((await closed(billId, answer)).json.invoice).toMatchObject({ total: "8.10" });
  });

  it("maps weighed_partial to 409, a deleted reason to 400, and a comp past the reason's cap to 403", async () => {
    const { billId } = await billWith(venue, [
      { name: "Bottle" },
      { name: "Bottle" },
      { name: "Ham", quantity: "0.333" },
    ]);
    const deleted = await inTx(venue, async (tx) => {
      const reason = await createAdjustmentReason(tx, {
        ...REASONS.house,
        name: "Retired",
        names: {},
      });
      await deleteAdjustmentReason(tx, reason.id);
      return reason.id;
    });
    const comp = async (lineNo: number, extra: Record<string, unknown> = {}) => ({
      ...(await todayLine(venue, billId, lineNo)),
      action: "comp",
      reasonId: venue.reasonId.complaint,
      ...extra,
    });
    // The first €30.00 bottle reaches the reason's €30.00 cap; the second goes over it.
    expect((await post(billId, await comp(1))).status).toBe(200);
    const over = await post(billId, await comp(2));
    expect([over.status, over.json.code]).toEqual([403, "adjustment.approval_required"]);
    const partial = await post(
      billId,
      await comp(3, { reasonId: venue.reasonId.house, quantity: "0.100" }),
    );
    expect([partial.status, partial.json.code]).toEqual([409, "adjustment.weighed_partial"]);
    const retired = await post(billId, await comp(2, { reasonId: deleted }));
    expect([retired.status, retired.json.code]).toEqual([400, "adjustment_reason.not_found"]);
  });

  it("maps a give-away that takes nothing off to 409", async () => {
    const { billId } = await billWith(venue, [{ name: "Burger" }, { name: "Bottle" }]);
    const comp = async () => ({
      ...(await todayLine(venue, billId, 1)),
      action: "comp",
      reasonId: venue.reasonId.house,
    });
    expect((await post(billId, await comp())).status).toBe(200);

    const again = await post(billId, await comp());

    expect([again.status, again.json.code]).toEqual([409, "adjustment.no_reduction"]);
  });

  it("screens the body field by field", async () => {
    const { billId } = await billWith(venue, [{ name: "Bottle" }]);
    const lineId = await lineIdOf(venue, billId, 1);
    const cases: [Record<string, unknown>, string][] = [
      [{ expectedRevision: -1 }, "expectedRevision"],
      [{ expectedRevision: "3" }, "expectedRevision"],
      [{ action: "refund" }, "action"],
      [{ lineId: undefined, action: "comp" }, "lineId"],
      [{ lineId: "line-1", action: "comp" }, "lineId"],
      [{ lineId, action: "comp", reasonId: "house" }, "reasonId"],
      [{ lineId, action: "comp", quantity: 1 }, "quantity"],
      [{ lineId, action: "discount_percent", percentBp: "10" }, "percentBp"],
      [{ lineId, action: "discount_percent", percentBp: 0 }, "percentBp"],
      [{ lineId, action: "discount_amount", amount: "1.005" }, "amount"],
      [{ lineId, action: "comp", note: 5 }, "note"],
      [{ lineId, action: "comp", note: "x".repeat(501) }, "note"],
      [{ lineId, action: "comp", submissionId: "" }, "submissionId"],
    ];
    for (const [body, field] of cases) {
      const answer = await post(billId, { action: "comp", ...body });
      expect([answer.status, answer.json]).toEqual([
        400,
        { code: "management.request_invalid", params: { field } },
      ]);
    }
    const noBill = await send(
      venue.app,
      venue.cookie.supervisor,
      "POST",
      "/api/working-orders/not-a-bill/adjustments",
      { lineId, action: "comp" },
    );
    expect([noBill.status, noBill.json.code]).toEqual([409, "tab.not_open"]);
    const badApprover = await post(billId, {
      lineId,
      action: "comp",
      approver: { personId: "x", pin: "1" },
    });
    expect(badApprover.json.code).toBe("pin.invalid");
    expect(await recordedOn(billId)).toEqual([]);
  });

  it("asks for a session on every route", async () => {
    const { billId } = await billWith(venue, [{ name: "Bottle" }]);
    for (const [method, path] of [
      ["POST", `/api/working-orders/${billId}/adjustments`],
      ["POST", `/api/working-orders/${billId}/adjustments/preview`],
      ["GET", "/api/adjustment-reasons"],
      ["GET", "/api/adjustment-approvers?permission=adjustment.approve"],
    ] as const) {
      const answer = await send(venue.app, "", method, path, method === "POST" ? {} : undefined);
      expect([path, answer.status]).toEqual([path, 401]);
    }
  });
});

describe("what the till reads", () => {
  it("lists approvers by permission", async () => {
    const answer = await send(
      venue.app,
      venue.cookie.staff,
      "GET",
      "/api/adjustment-approvers?permission=adjustment.approve",
    );
    expect(answer.status).toBe(200);
    const ids = (answer.json as unknown as { personId: string }[]).map((person) => person.personId);
    expect(ids).toContain(venue.supervisorId);
    expect(ids).toContain(venue.managerId);
    expect(ids).not.toContain(venue.staffId);
    const refused = await send(
      venue.app,
      venue.cookie.staff,
      "GET",
      "/api/adjustment-approvers?permission=person.admin",
    );
    expect([refused.status, refused.json]).toEqual([
      400,
      { code: "management.request_invalid", params: { field: "permission" } },
    ]);
  });
  it("lists who may correct an invoice, for the till's PIN sign-in", async () => {
    const answer = await send(
      venue.app,
      venue.cookie.staff,
      "GET",
      "/api/adjustment-approvers?permission=sale.rectify",
    );
    expect(answer.status).toBe(200);
    const ids = (answer.json as unknown as { personId: string }[]).map((person) => person.personId);
    expect(ids).toContain(venue.managerId);
    expect(ids).not.toContain(venue.staffId);
  });
  it("lists who may approve a custom item: supervisors and managers", async () => {
    const answer = await send(
      venue.app,
      venue.cookie.staff,
      "GET",
      "/api/adjustment-approvers?permission=order.custom_item",
    );
    expect(answer.status).toBe(200);
    const ids = (answer.json as unknown as { personId: string }[]).map((person) => person.personId);
    expect(ids).toContain(venue.supervisorId);
    expect(ids).toContain(venue.managerId);
    expect(ids).not.toContain(venue.staffId);
  });
  it("lists the reasons in the operator's language", async () => {
    const answer = await send(venue.app, venue.cookie.staff, "GET", "/api/adjustment-reasons");
    expect(answer.status).toBe(200);
    const names = (answer.json as unknown as { name: string }[]).map((reason) => reason.name);
    expect(names).toEqual(expect.arrayContaining(["Queja", "Casa", "Error"]));
    expect(names).not.toContain("Retired");
    expect(
      (answer.json as unknown as { id: string }[]).find(
        (reason) => reason.id === venue.reasonId.complaint,
      ),
    ).toEqual({
      id: venue.reasonId.complaint,
      name: "Queja",
      kind: "comp",
      actions: ["comp", "discount_percent", "discount_amount"],
      noteRequired: false,
      maxPercentBp: null,
      maxAmount: "30.00",

      startsFinishTable: false,
    });

    await inTx(venue, (tx) =>
      tx
        .update(persons)
        .set(withFoldedPersonChanges({ locale: "en-GB" }))
        .where(eq(persons.id, venue.staffId)),
    );
    try {
      const english = await send(venue.app, venue.cookie.staff, "GET", "/api/adjustment-reasons");
      expect(
        (english.json as unknown as { id: string; name: string }[]).find(
          (reason) => reason.id === venue.reasonId.complaint,
        )!.name,
      ).toBe("Guest complaint");
    } finally {
      await inTx(venue, (tx) =>
        tx
          .update(persons)
          .set(withFoldedPersonChanges({ locale: null }))
          .where(eq(persons.id, venue.staffId)),
      );
    }
  });

  it("records an adjustment's reason in the language the reasons list showed it in", async () => {
    // A venue whose display language is English while its receipts are Spanish.
    const app = new Hono();
    mountTillApi(
      app,
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
        cfg: venue.cfg,
        secureCookies: false,
        venueLocale: "en-GB",
      },
      () => {},
    );
    expect(venue.cfg.locale).toBe("es-ES");
    const listed = await send(app, venue.cookie.manager, "GET", "/api/adjustment-reasons");
    expect(
      (listed.json as unknown as { id: string; name: string }[]).find(
        (reason) => reason.id === venue.reasonId.complaint,
      )!.name,
    ).toBe("Guest complaint");
    const { billId } = await billWith(venue, [{ name: "Burger" }]);

    const answer = await send(
      app,
      venue.cookie.manager,
      "POST",
      `/api/working-orders/${billId}/adjustments`,
      {
        submissionId: randomUUID(),
        expectedRevision: await revisionOf(billId),
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
        ...(await todayLine(venue, billId, 1)),
        reasonId: venue.reasonId.complaint,
        action: "comp",
        note: null,
      },
    );

    expect(answer.status).toBe(200);
    await closed(billId, answer);
    expect((await recordedOn(billId))[0]!.reasonName).toBe("Guest complaint");
  });

  describe("for an operator with no language of their own, at a Spanish venue", () => {
    const ENGLISH_BROWSER = { "accept-language": "en-GB,en;q=0.9" };
    const reasonNamed = async (cookie: string, id: string, headers: Record<string, string>) =>
      (
        (await send(venue.app, cookie, "GET", "/api/adjustment-reasons", undefined, headers))
          .json as unknown as { id: string; name: string }[]
      ).find((reason) => reason.id === id)!.name;
    const comp = async (billId: string, headers: Record<string, string>) =>
      send(
        venue.app,
        venue.cookie.staff,
        "POST",
        `/api/working-orders/${billId}/adjustments`,
        {
          submissionId: randomUUID(),
          expectedRevision: await revisionOf(billId),
          expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
          ...(await todayLine(venue, billId, 1)),
          reasonId: venue.reasonId.complaint,
          action: "comp",
          note: null,
        },
        headers,
      );
    const cancelDish = async (
      billId: string,
      overrides: Partial<CancelItemAsk>,
      headers: Record<string, string>,
    ) => {
      const { path, body } = await cancelItemRequest(venue.db, billId, 1, undefined, {
        reasonId: venue.reasonId.houseVoid,
        preparationStarted: true,
        ...overrides,
      });
      return send(venue.app, venue.cookie.supervisor, "POST", path, body, headers);
    };

    it("names a reason in the browser's language and records it in that language", async () => {
      expect(venue.venueLocale).toBe("es-ES");
      expect(await reasonNamed(venue.cookie.staff, venue.reasonId.complaint, ENGLISH_BROWSER)).toBe(
        "Guest complaint",
      );
      const listed = await venue.app.request("/api/adjustment-reasons", {
        headers: { cookie: venue.cookie.staff, ...ENGLISH_BROWSER },
      });
      expect(listed.status).toBe(200);
      expect(listed.headers.get("Vary")).toBe("Accept-Language");
      const { billId } = await billWith(venue, [{ name: "Burger" }]);
      await closed(billId, await comp(billId, ENGLISH_BROWSER));
      expect((await recordedOn(billId))[0]!.reasonName).toBe("Guest complaint");
    });

    it("records a dish cancel's reason in the browser's language, its charge removed or kept", async () => {
      expect(
        await reasonNamed(venue.cookie.supervisor, venue.reasonId.houseVoid, ENGLISH_BROWSER),
      ).toBe("House void");
      const removed = await billWith(venue, [{ name: "Burger" }]);
      const answer = await cancelDish(removed.billId, {}, ENGLISH_BROWSER);
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      expect((await recordedOn(removed.billId))[0]!.reasonName).toBe("House void");

      const kept = await billWith(venue, [{ name: "Burger" }]);
      const keptAnswer = await cancelDish(kept.billId, { outcome: "keep_charge" }, ENGLISH_BROWSER);
      expect(keptAnswer.status, JSON.stringify(keptAnswer.json)).toBe(200);
      expect((await recordedOn(kept.billId))[0]!.reasonName).toBe("House void");
    });

    it("names and records a reason in the venue's language with no header, or one matching no installed language", async () => {
      const noHeader: Record<string, string> = {};
      for (const headers of [noHeader, { "accept-language": "ja-JP,ja;q=0.9" }]) {
        expect(await reasonNamed(venue.cookie.staff, venue.reasonId.complaint, headers)).toBe(
          "Queja",
        );
        const { billId } = await billWith(venue, [{ name: "Burger" }]);
        await closed(billId, await comp(billId, headers));
        expect((await recordedOn(billId))[0]!.reasonName).toBe("Queja");
        const cancelled = await billWith(venue, [{ name: "Burger" }]);
        expect((await cancelDish(cancelled.billId, {}, headers)).status).toBe(200);
        expect((await recordedOn(cancelled.billId))[0]!.reasonName).toBe(
          REASONS.houseVoid.names.es,
        );
      }
    });
  });

  it("keeps an operator's own language whatever the browser asks for", async () => {
    await inTx(venue, (tx) =>
      tx
        .update(persons)
        .set(withFoldedPersonChanges({ locale: "es-ES" }))
        .where(eq(persons.id, venue.staffId)),
    );
    try {
      const listed = await send(
        venue.app,
        venue.cookie.staff,
        "GET",
        "/api/adjustment-reasons",
        undefined,
        { "accept-language": "en-GB,en;q=0.9" },
      );
      expect(
        (listed.json as unknown as { id: string; name: string }[]).find(
          (reason) => reason.id === venue.reasonId.complaint,
        )!.name,
      ).toBe("Queja");
      const { billId } = await billWith(venue, [{ name: "Burger" }]);
      const answer = await send(
        venue.app,
        venue.cookie.staff,
        "POST",
        `/api/working-orders/${billId}/adjustments`,
        {
          submissionId: randomUUID(),
          expectedRevision: await revisionOf(billId),
          expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
          ...(await todayLine(venue, billId, 1)),
          reasonId: venue.reasonId.complaint,
          action: "comp",
          note: null,
        },
        { "accept-language": "en-GB,en;q=0.9" },
      );
      expect(answer.status).toBe(200);
      await closed(billId, answer);
      expect((await recordedOn(billId))[0]!.reasonName).toBe("Queja");
    } finally {
      await inTx(venue, (tx) =>
        tx
          .update(persons)
          .set(withFoldedPersonChanges({ locale: null }))
          .where(eq(persons.id, venue.staffId)),
      );
    }
  });

  it("gives the price a comped or discounted line had before, and nothing on a line never adjusted", async () => {
    const { billId } = await billWith(venue, [
      { name: "Burger" },
      { name: "Steak", quantity: "2" },
      { name: "Bread" },
    ]);
    const [burger, steak] = [await todayLine(venue, billId, 1), await todayLine(venue, billId, 2)];
    expect((await post(billId, { ...burger, action: "comp" })).status).toBe(200);
    expect((await post(billId, { ...steak, action: "comp", quantity: "1" })).status).toBe(200);
    await crystallised(venue, billId);

    const answer = await send(
      venue.app,
      venue.cookie.staff,
      "GET",
      `/api/working-orders/${billId}/lines`,
    );

    const lines = (
      answer.json as unknown as {
        lines: { name: string; unitPriceGross: string; listUnitPriceGross?: string }[];
      }
    ).lines.map(({ name, unitPriceGross, listUnitPriceGross }) => ({
      name,
      unitPriceGross,
      ...(listUnitPriceGross === undefined ? {} : { listUnitPriceGross }),
    }));
    expect(lines).toEqual([
      { name: "Burger", unitPriceGross: "0.00", listUnitPriceGross: "12.00" },
      // The part of the Steak not comped was split off unadjusted, so it names no earlier price.
      { name: "Steak", unitPriceGross: "25.00" },
      // Each steak is its own portion line (A803), so the comped one stays before the Bread.
      { name: "Steak", unitPriceGross: "0.00", listUnitPriceGross: "25.00" },
      { name: "Bread", unitPriceGross: "2.50" },
    ]);
  });

  it("lists people holding the requested permission to Staff and refuses other permissions", async () => {
    const approvers = (query: string, cookie = venue.cookie.staff) =>
      send(venue.app, cookie, "GET", `/api/adjustment-approvers${query}`);
    const comps = await approvers("?permission=adjustment.approve");
    expect(comps.status).toBe(200);
    expect(comps.json).toEqual([
      { personId: expect.any(String), displayName: "Administrator" },
      { personId: venue.managerId, displayName: "Martha" },
      { personId: venue.supervisorId, displayName: "Sara" },
    ]);
    expect((await approvers("?permission=sale.refund")).json).toEqual(comps.json);
    expect((await approvers("?permission=node.manage")).json).toEqual([comps.json[0]]);
    await withTransaction(venue.db, (tx) =>
      tx.execute(
        sql`update roles set permissions = json_insert(permissions, '$[#]', 'node.manage') where built_in_key = 'manager'`,
      ),
    );
    try {
      expect((await approvers("?permission=node.manage")).json).toEqual([
        comps.json[0],
        comps.json[1],
      ]);
    } finally {
      await inTx(venue, (tx) => removeBuiltInPermissionForTest(tx, "manager", "node.manage"));
    }
    for (const query of [
      "?permission=",
      "?permission=person.admin",
      "?permission=system.box_admin",
      "?roles=manager,admin",
      "",
    ]) {
      const refused = await approvers(query);
      expect([query, refused.status, refused.json]).toEqual([
        query,
        400,
        { code: "management.request_invalid", params: { field: "permission" } },
      ]);
    }
    expect((await approvers("?permission=adjustment.approve", "")).status).toBe(401);
  });

  it("lists the holders of payment.take, a holder of nothing else among them, for a refund that needs it", async () => {
    const takerId = await personHolding(venue.db, ["payment.take"]);
    const approvers = (query: string) =>
      send(venue.app, venue.cookie.staff, "GET", `/api/adjustment-approvers${query}`);
    const takers = await approvers("?permission=payment.take");
    expect(takers.status).toBe(200);
    const ids = (answer: { json: unknown }) =>
      (answer.json as { personId: string }[]).map((person) => person.personId);
    expect(ids(takers)).toContain(takerId);
    expect(ids(await approvers("?permission=sale.refund"))).not.toContain(takerId);
  });

  it("lists only the people holding every permission asked for", async () => {
    const approvers = async (query: string) => {
      const answer = await send(
        venue.app,
        venue.cookie.staff,
        "GET",
        `/api/adjustment-approvers${query}`,
      );
      return [answer.status, answer.json] as const;
    };
    const [{ permissions: supervisorHeld }] = await inTx(venue, (tx) =>
      tx
        .select({ permissions: roles.permissions })
        .from(roles)
        .where(eq(roles.builtInKey, "supervisor")),
    );
    await inTx(venue, (tx) => removeBuiltInPermissionForTest(tx, "supervisor", "sale.rectify"));
    try {
      const refunds = await approvers("?permission=sale.refund");
      expect(refunds[0]).toBe(200);
      expect((refunds[1] as unknown as { personId: string }[]).map((p) => p.personId)).toContain(
        venue.supervisorId,
      );
      const both = await approvers("?permission=sale.refund&permission=sale.rectify");
      expect(both[0]).toBe(200);
      expect(both[1]).toEqual([
        { personId: expect.any(String), displayName: "Administrator" },
        { personId: venue.managerId, displayName: "Martha" },
      ]);
      expect(await approvers("?permission=sale.rectify&permission=sale.refund")).toEqual(both);
      expect(await approvers("?permission=sale.void&permission=sale.rectify")).toEqual(both);
      expect(await approvers("?permission=sale.refund&permission=sale.refund")).toEqual(refunds);
      expect(await approvers("?permission=sale.refund&permission=person.admin")).toEqual([
        400,
        { code: "management.request_invalid", params: { field: "permission" } },
      ]);
      expect(await approvers("?permission=sale.refund&permission=")).toEqual([
        400,
        { code: "management.request_invalid", params: { field: "permission" } },
      ]);
    } finally {
      await inTx(venue, (tx) =>
        tx
          .update(roles)
          .set({ permissions: supervisorHeld })
          .where(eq(roles.builtInKey, "supervisor")),
      );
    }
  });
});
