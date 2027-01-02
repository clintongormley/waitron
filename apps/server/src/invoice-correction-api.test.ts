// First, so that it loads with the replaced module below.
import "./partial-corrective.js";
import { randomUUID } from "node:crypto";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  deviceProfiles,
  devices,
  floorZones,
  invoiceCorrections,
  products,
  readLiveSeriesIdTx,
  sales,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import { receiptLabelsFor } from "@waitron/country-packs";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { loginWithPin } from "@waitron/identity";
import { recordReplacement } from "@waitron/core";
import { refusedByAeat } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { saleId as brandSaleId, seriesId as brandSeriesId, type SaleId } from "@waitron/shared";
import {
  createDepartment,
  createServiceZone,
  setProfileServiceAccess,
} from "@waitron/venue-service";
import { DEVICE_COOKIE } from "./device-session.js";
import { printedLines } from "./testing/decode-ticket.js";
import { SESSION_COOKIE } from "./till-session.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { BASIC_ACTIONS } from "./testing/session-device.js";
import { readBillEditState } from "./bill-editing.js";
import { creditWholeInvoice } from "./cancel-credit.js";
import { listOpenInvoiceCorrections } from "./invoice-corrections.js";
import { readRefundableTenders } from "./tender-refund-balance.js";
import { correctionCashPermission } from "./invoice-correction-cash.js";
import { clockAt } from "./testing/deferred-close-fixture.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { personHolding } from "./testing/session-holding.js";
import { parkOrder } from "./working-order-open.js";
import { readInvoiceNumber } from "./stored-order-lines.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { billlessSale, credit } from "./testing/order-venue.js";
import {
  inTx,
  provisionBillVenue,
  refundsSeenOn,
  send,
  type BillVenue,
  withoutDrawerRight,
} from "./testing/bill-venue.js";
import { takeOver } from "./testing/taken-over.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import {
  openCorrection,
  openedCorrection,
  previewCorrection,
  previewedSplit,
} from "./testing/invoice-correction.js";
import { invoiceDeliveryAlertSource } from "./alert-sources.js";
import { MAX_DELIVERY_ATTEMPTS } from "@waitron/printing";
import { offerProducts } from "./testing/zone-offers.js";
import { markDelivered, setReceiptContact } from "./testing/full-invoice-give-back.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import { filedDescriptions } from "./testing/department-description.js";
import {
  watchDerivationsAndLock,
  watchedDerivationCount,
  watchedOrder,
} from "./testing/watched-scrypt.js";

vi.mock("node:crypto", async (importOriginal) =>
  (await import("./testing/watched-scrypt.js")).watchedCrypto(await importOriginal()),
);
vi.mock("./invoice-correction-cash.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./invoice-correction-cash.js")>();
  return { ...actual, correctionCashPermission: vi.fn(actual.correctionCashPermission) };
});
/** While `on`, every read of how a sale's original receipt printed throws. */
const printReadFault = vi.hoisted(() => ({ on: false }));
vi.mock("./receipt-print.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./receipt-print.js")>();
  return {
    ...real,
    readOriginalReceiptPrints: (...args: Parameters<typeof real.readOriginalReceiptPrints>) =>
      printReadFault.on
        ? Promise.reject(new Error("injected receipt-print fault"))
        : real.readOriginalReceiptPrints(...args),
  };
});

let venue: BillVenue;
let reasonId: string;
/** A till of its own, signed in, whose profile `serveOnly` limits to one zone. */
let zonedTill: { cookie: string; profileId: string };
/** A zone in a department of its own, where no test sells. */
let otherZone: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    reasonId = (await inTx(venue, (tx) => listAdjustmentReasons(tx)))[0]!.id;
    const profileId = await inTx(venue, async (tx) => {
      const department = await createDepartment(tx, { name: "Interior" });
      otherZone = (await createServiceZone(tx, { name: "Interior", departmentId: department.id }))
        .id;
      const [profile] = await seedDeviceProfiles(tx, {
        name: "Zoned till",
        formFactor: "pos",
        capabilities: [...BASIC_ACTIONS, "open-cash-drawer", "take-cash"],
      });
      return profile!.id;
    });
    const device = await enrolDeviceForTest(db, venue.cfg, { name: "Zoned till", profileId });
    const session = await withTransaction(db, (tx) =>
      loginWithPin(tx, { deviceId: device.deviceId, personId: venue.operatorId, pin: "5555" }),
    );
    zonedTill = {
      cookie: `${SESSION_COOKIE}=${session.token}; ${DEVICE_COOKIE}=${device.deviceId}.${device.token}`,
      profileId,
    };
  },
});

async function serveOnly(zoneId: string) {
  await inTx(venue, async (tx) => {
    const [policy] = await tx
      .select({ departmentId: floorZones.departmentId })
      .from(floorZones)
      .where(eq(floorZones.id, zoneId));
    await setProfileServiceAccess(tx, zonedTill.profileId, {
      departmentId: policy!.departmentId,
      allowedZoneIds: [zoneId],
      startingZoneId: zoneId,
    });
  });
}

/** A €10.00 croquettes order paid through the till in `parts`, each card with `tip`; issued unpaid
 * when `parts` is empty. `where` names another zone and its croquettes offer. */
async function sold(
  parts: readonly (string | { card: string } | { reader: string })[],
  where?: { zoneId: string; croquettes: string },
  { tip = "0.00" }: { tip?: string } = {},
) {
  const id = randomUUID();
  const deps = {
    db: venue.db,
    backend: venue.backend,
    clock: venue.clock,
    admission: testTradingAdmission(),
  };
  await parkOrder(deps, venue.cfg, {
    id,
    lines: [{ menuItemId: where?.croquettes ?? venue.offerFor("Croquettes"), quantity: "1" }],
    zoneId: where?.zoneId ?? venue.zoneId,
    operatorId: venue.operatorId,
  });
  if (parts.length === 0) await issueOrderInvoice(deps, venue.cfg, id, venue.operatorId);
  for (const part of parts) {
    const amount = typeof part === "string" ? part : "card" in part ? part.card : part.reader;
    const partTip = typeof part === "string" ? "0.00" : tip;
    const paid = await send(venue.app, venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
      submissionId: randomUUID(),
      kind: "contribution",
      amount,
      ...(typeof part === "string"
        ? { method: "cash", tendered: amount }
        : { method: "card", entry: "card" in part ? "manual" : "reader" }),
      applied: amount,
      tip: partTip,
      ...(partTip === "0.00" ? {} : { addedTip: partTip }),
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, id)),
    });
    expect(paid.status).toBe(200);
  }
  const [sale] = await venue.db.select().from(sales).where(eq(sales.workingOrderId, id));
  return brandSaleId(sale!.id);
}

const supervisor = () => ({ personId: venue.adminId, pin: "1234" });
const SPLIT = [{ rate: "10.00", base: "4.55", tax: "0.45" }];
const body = (patch: Partial<Parameters<typeof openCorrection>[2]> = {}) => ({
  submissionId: randomUUID(),
  gross: "5.00",
  reasonId,
  note: "Cold",
  expectedSplit: SPLIT,
  override: supervisor(),
  ...patch,
});
const preview = (saleId: string, payload: { gross: string; lineIds?: string[] }) =>
  previewCorrection(venue, saleId, payload);
const open = (saleId: string, payload: ReturnType<typeof body>) =>
  openCorrection(venue, saleId, payload, venue.cookie);
const read = (correctionId: string, cookie = venue.cookie) =>
  send(venue.app, cookie, "GET", `/api/invoice-corrections/${correctionId}`);

function counts() {
  return venue.db.all<{
    invoices: number;
    refunds: number;
    drawers: number;
    corrections: number;
  }>(sql`
    select (select count(*) from sales) as invoices,
           (select count(*) from refunds) as refunds,
           (select count(*) from print_jobs where kind = 'drawer') as drawers,
           (select count(*) from invoice_corrections) as corrections`)[0]!;
}

/** The id of a correction of €5.00 opened on `saleId` by the main till's person. */
const opened = (saleId: string) => openedCorrection(venue, saleId, body(), venue.cookie);

/** Replaces the bill as the administrator would once AEAT has refused it, filing the replacement
 * with `operationDescription`. */
function replace(saleId: SaleId, operationDescription = "Restaurante"): Promise<SaleId> {
  return inTx(venue, async (tx) => {
    await refusedByAeat(tx, saleId);
    const session = await loginWithPin(tx, {
      deviceId: venue.deviceId,
      personId: venue.adminId,
      pin: "1234",
    });
    const replaced = await recordReplacement(tx, venue.backend, {
      operationDescription,
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, venue.cfg.nodeId, "corrective")),
      correctsSaleId: saleId,
      authz: { sessionId: session.id },
      clock: venue.clock,
    });
    return replaced.saleId;
  });
}

const correctedBy = async (creditId: string) =>
  (
    await venue.db
      .select({ correctsSaleId: sales.correctsSaleId })
      .from(sales)
      .where(eq(sales.id, creditId))
  )[0]!.correctsSaleId;

const ZONE_REFUSED = () => ({
  status: 403,
  json: { code: "service_zone.not_allowed", params: { zoneId: venue.zoneId } },
});

describe("previewInvoiceCorrection", () => {
  it("answers the split and the money still refundable, and refuses a malformed gross", async () => {
    const saleId = await sold(["10.00"]);
    expect(await preview(saleId, { gross: "5.00" })).toMatchObject({
      json: { gross: "5.00", vatBreakdown: SPLIT, moneyRefundable: "10.00" },
    });
    for (const gross of [5, "06.05", "00.50"])
      expect(await preview(saleId, { gross: gross as string })).toEqual({
        json: { code: "management.request_invalid", params: { field: "gross" } },
      });
    expect(await preview(saleId, { gross: "0.50" })).toMatchObject({ json: { gross: "0.50" } });
  });
});

it("still gives money back through Refund a payment while the invoice records need checking", async () => {
  const saleId = await sold(["10.00"]);
  const [cash] = await inTx(venue, (tx) => readRefundableTenders(tx, saleId));
  const unsound = vi.spyOn(venue.backend, "checkIntegrity").mockResolvedValue({
    ok: false,
    checked: 1,
    issues: [{ code: "predecessor-hash-mismatch", params: {} }],
  } as Awaited<ReturnType<typeof venue.backend.checkIntegrity>>);
  onTestFinished(() => unsound.mockRestore());

  expect(await preview(saleId, { gross: "2.00" })).toMatchObject({
    json: { code: "invoice_correction.chain_unsound" },
  });
  expect(
    await send(venue.app, venue.cookie, "POST", `/api/transactions/${saleId}/refunds`, {
      submissionId: randomUUID(),
      tenderId: cash!.tenderId,
      appliedAmount: "2.00",
      tipAmount: "0.00",
      reason: "Goodwill",
      override: supervisor(),
    }),
  ).toMatchObject({ status: 200, json: { state: "completed", appliedAmount: "2.00" } });
});

describe("GET /api/transactions/:saleId/give-back", () => {
  it("answers each line with what is left of it and the money still refundable", async () => {
    const saleId = await sold(["4.00", "6.00"]);
    const answer = await send(
      venue.app,
      venue.cookie,
      "GET",
      `/api/transactions/${saleId}/give-back`,
    );
    expect(answer).toMatchObject({
      status: 200,
      json: {
        lines: [{ id: expect.any(String), gross: "10.00", left: "10.00" }],
        ways: [{ way: "cash", moneyLeft: "10.00" }],
      },
    });
    const receipt = await send(
      venue.app,
      venue.cookie,
      "GET",
      `/api/transactions/${saleId}/receipt`,
    );
    expect((answer.json as { lines: [{ descriptions: object }] }).lines[0].descriptions).toEqual(
      (receipt.json as { lines: [{ descriptions: object }] }).lines[0].descriptions,
    );
  });
});

describe("openInvoiceCorrection", () => {
  it("opens a correction, refusing staff without sale.rectify, then opening with a supervisor's PIN", async () => {
    const saleId = await sold(["10.00"]);
    const before = counts();
    expect(await open(saleId, body({ override: undefined }))).toEqual({
      json: { code: "authorization.not_permitted", params: { permission: "sale.rectify" } },
    });
    expect(
      await open(saleId, body({ override: { personId: venue.adminId, pin: "0000" } })),
    ).toMatchObject({ json: { code: "pin.invalid" } });
    expect(counts()).toEqual(before);

    const ask = body();
    const first = await open(saleId, ask);
    expect(first).toMatchObject({
      json: {
        replayed: false,
        correction: {
          saleId,
          state: "open",
          gross: "5.00",
          moneyBack: "0.00",
          pending: "0.00",
          left: "5.00",
          legs: [],
          fileNow: null,
        },
      },
    });
    expect(
      await venue.db
        .select({
          requestedBy: invoiceCorrections.requestedBy,
          authorizedBy: invoiceCorrections.authorizedBy,
          viaOverride: invoiceCorrections.viaOverride,
        })
        .from(invoiceCorrections)
        .where(eq(invoiceCorrections.originalSaleId, saleId)),
    ).toEqual([{ requestedBy: venue.operatorId, authorizedBy: venue.adminId, viaOverride: true }]);
    const after = counts();
    expect(after).toEqual({ ...before, corrections: before.corrections + 1 });

    expect(await open(saleId, ask)).toEqual({ json: { ...first.json, replayed: true } });
    expect(counts()).toEqual(after);
  });

  it("refuses a reused submission id and an unknown sale", async () => {
    const saleId = await sold(["10.00"]);
    const ask = body();
    await openedCorrection(venue, saleId, ask, venue.cookie);
    expect(await open(saleId, { ...ask, note: "Burnt" })).toMatchObject({
      json: { code: "submission.id_reused" },
    });
    expect(await open(randomUUID(), body())).toMatchObject({
      json: { code: "sale.not_found" },
    });
  });
});

describe("POST /api/transactions/:saleId/give-back", () => {
  const press = (saleId: string, patch: object = {}) =>
    send(venue.app, venue.cookie, "POST", `/api/transactions/${saleId}/give-back`, {
      purpose: "goodwill",
      amount: "5.00",
      extra: "0.00",
      way: "cash",
      reasonId,
      note: "Cold",
      submissionIds: {
        refund: randomUUID(),
        extra: randomUUID(),
        correction: randomUUID(),
        leg: randomUUID(),
      },
      expected: [{ kind: "correction", amount: "5.00", way: "cash", lineIds: [] }],
      refundsSeen: [],
      override: supervisor(),
      ...patch,
    });

  it("checks the supervisor's PIN once, before the write lock, as a correction's cash does", async () => {
    const saleId = await sold(["10.00"]);
    const correctionId = await opened(await sold(["10.00"]));
    // Holds the rights a correction's cash usually asks, but not payment.take, which same-day cash
    // from a cash payment needs.
    const refunder = await personHolding(venue.db, ["sale.refund", "sale.rectify"], {
      pinHash: fixturePinHash("8642"),
    });
    const session = await inTx(venue, (tx) =>
      loginWithPin(tx, { deviceId: venue.deviceId, personId: refunder, pin: "8642" }),
    );
    const device = venue.cookie.split("; ").find((part) => part.startsWith(`${DEVICE_COOKIE}=`));
    const refunderCookie = `${SESSION_COOKIE}=${session.token}; ${device}`;
    const sameDayCash = await opened(await sold(["10.00"]));
    for (const act of [
      () => press(saleId),
      () => giveCash(correctionId, cashBody()),
      () => giveCash(sameDayCash, cashBody(), refunderCookie),
    ]) {
      watchDerivationsAndLock(venue.db, supervisor().pin, () =>
        withTransaction(venue.db, (tx) => tx.execute(sql`select 1`)),
      );
      const answer = await act();
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      expect(await watchedOrder()).toEqual(["writer", "derived"]);
      expect(watchedDerivationCount()).toBe(1);
    }
  });

  it("answers 401 for a supervisor's wrong PIN, writing nothing", async () => {
    const saleId = await sold(["10.00"]);
    const before = counts();
    expect(
      await press(saleId, { override: { personId: venue.adminId, pin: "0000" } }),
    ).toMatchObject({ status: 401, json: { code: "pin.invalid" } });
    expect(counts()).toEqual(before);
  });

  it("answers 404 for an unknown sale", async () => {
    const saleId = randomUUID();
    expect(await press(saleId)).toEqual({
      status: 404,
      json: { code: "sale.not_found", params: { saleId } },
    });
  });

  it("answers 400 for an unknown reason only the body names, writing nothing", async () => {
    const saleId = await sold(["10.00"]);
    const missing = randomUUID();
    const before = counts();
    expect(await press(saleId, { reasonId: missing })).toEqual({
      status: 400,
      json: { code: "adjustment_reason.not_found", params: { reasonId: missing } },
    });
    expect(counts()).toEqual(before);
  });

  it.each<[string, () => Promise<string>]>([
    [
      "invoice_correction.already_open",
      async () => {
        const saleId = await sold(["10.00"]);
        await opened(saleId);
        return saleId;
      },
    ],
    [
      "invoice_correction.refund_pending",
      async () => {
        const saleId = await sold([{ reader: "5.00" }, "5.00"], undefined, { tip: "1.00" });
        await pendingTipRefund(saleId);
        return saleId;
      },
    ],
  ])("answers %s with 409, writing nothing", async (code, arrange) => {
    const saleId = await arrange();
    const refundsSeen = await refundsSeenOn(venue.app, venue.cookie, saleId);
    const before = counts();
    expect(await press(saleId, { refundsSeen })).toMatchObject({ status: 409, json: { code } });
    expect(counts()).toEqual(before);
  });
});

describe("GET /api/invoice-corrections/:id", () => {
  it("refuses a till outside the invoice's zone, and answers it once the zone is its own", async () => {
    const readable = await opened(await sold(["10.00"]));
    await serveOnly(otherZone);
    expect(await read(readable, zonedTill.cookie)).toEqual(ZONE_REFUSED());
    await serveOnly(venue.zoneId);
    expect(await read(readable, zonedTill.cookie)).toMatchObject({
      status: 200,
      json: { id: readable, state: "open" },
    });
  });

  it("answers an open correction, and refuses an unknown or malformed id", async () => {
    const saleId = await sold(["10.00"]);
    const id = await opened(saleId);
    expect(await read(id)).toMatchObject({
      status: 200,
      json: { id, saleId, state: "open", gross: "5.00", left: "5.00", legs: [] },
    });
    const unknown = randomUUID();
    expect(await read(unknown)).toEqual({
      status: 404,
      json: { code: "invoice_correction.not_found", params: { correctionId: unknown } },
    });
    expect(await read("not-an-id")).toEqual({
      status: 404,
      json: { code: "invoice_correction.not_found", params: { correctionId: "not-an-id" } },
    });
  });
});

const giveCash = (correctionId: string, payload: unknown, cookie = venue.cookie) =>
  send(venue.app, cookie, "POST", `/api/invoice-corrections/${correctionId}/cash`, payload);
const cashBody = (patch: Record<string, unknown> = {}) => ({
  submissionId: randomUUID(),
  amount: "5.00",
  override: supervisor(),
  ...patch,
});

describe("GET /api/invoice-corrections", () => {
  const list = (cookie = venue.cookie) =>
    send(venue.app, cookie, "GET", "/api/invoice-corrections") as Promise<{
      status: number;
      json: { corrections: { id: string }[] };
    }>;

  it("lists open corrections in the till's zones only", async () => {
    const terrace = await inTx(venue, async (tx) => {
      const department = await createDepartment(tx, { name: "Terrace" });
      const zoneId = (await createServiceZone(tx, { name: "Terrace", departmentId: department.id }))
        .id;
      const [croquettes] = await tx
        .select({ id: products.id })
        .from(products)
        .where(eq(products.name, "Croquettes"));
      const offers = await offerProducts(tx, { zone: { zoneId } });
      return { zoneId, croquettes: offers.offerFor(croquettes!.id) };
    });
    const here = await opened(await sold(["10.00"]));
    const there = await opened(await sold(["10.00"], terrace));
    const filed = await opened(await sold(["10.00"], terrace));
    expect(await giveCash(filed, cashBody())).toMatchObject({
      status: 200,
      json: { correction: { state: "filed" } },
    });
    await serveOnly(terrace.zoneId);
    const zoned = await list(zonedTill.cookie);
    expect(zoned).toMatchObject({
      status: 200,
      json: {
        corrections: [{ id: there, state: "open", gross: "5.00", moneyBack: "0.00", left: "5.00" }],
      },
    });
    expect(zoned.json.corrections[0]).not.toHaveProperty("fileNow");
    const ids = (await list()).json.corrections.map((correction) => correction.id);
    expect(ids).toEqual(expect.arrayContaining([here, there]));
    expect(ids).not.toContain(filed);
    await serveOnly(venue.zoneId);
  });

  it("lists each open correction as reading it alone shows it, money back and refunds included", async () => {
    const ids = [
      await opened(await sold(["10.00"])),
      await opened(await sold(["10.00"])),
      await opened(await sold(["10.00"])),
    ];
    expect((await giveCash(ids[0]!, cashBody({ amount: "2.00" }))).status).toBe(200);
    expect((await giveCash(ids[1]!, cashBody({ amount: "1.00" }))).status).toBe(200);

    const listed = (await list()).json.corrections as Record<string, unknown>[];
    for (const id of ids) {
      const { fileNow, ...alone } = (await read(id)).json as Record<string, unknown>;
      void fileNow;
      expect(listed.find((correction) => correction.id === id)).toEqual({
        ...alone,
        invoiceNumber: expect.any(String),
        tableName: null,
        orderNumber: expect.any(Number),
        zoneName: expect.any(String),
        customerName: null,
      });
    }
    expect(
      ids.map((id) => {
        const found = listed.find((correction) => correction.id === id)!;
        return [found.moneyBack, found.left, (found.legs as unknown[]).length];
      }),
    ).toEqual([
      ["2.00", "3.00", 1],
      ["1.00", "4.00", 1],
      ["0.00", "5.00", 0],
    ]);
  });

  it("reads the list of one open correction and of several in the same number of statements", async () => {
    const statementsFor = () =>
      inTx(venue, async (tx) => {
        let statements = 0;
        const counted = new Proxy(tx, {
          get(target, prop) {
            const value: unknown = Reflect.get(target, prop, target);
            if (typeof value !== "function") return value;
            if (["execute", "select", "all", "get", "run", "values"].includes(String(prop)))
              return (...args: unknown[]) => {
                statements += 1;
                return (value as (...a: unknown[]) => unknown).apply(target, args);
              };
            return value.bind(target);
          },
        });
        const corrections = await listOpenInvoiceCorrections(counted);
        return { statements, rows: corrections.length };
      });
    await opened(await sold(["10.00"]));
    const before = await statementsFor();
    const id = await opened(await sold(["10.00"]));
    expect((await giveCash(id, cashBody({ amount: "1.00" }))).status).toBe(200);
    await opened(await sold(["10.00"]));
    await opened(await sold(["10.00"]));
    const after = await statementsFor();

    expect(after.rows).toBe(before.rows + 3);
    expect(after.statements).toBe(before.statements);
  });

  it("answers the card refunds still waiting beside the open corrections, in the till's zones only", async () => {
    const corrected = await opened(await sold(["10.00"]));
    const saleId = await sold([{ reader: "10.00" }], undefined, { tip: "1.00" });
    await pendingTipRefund(saleId);
    const invoiceNumber = await inTx(venue, (tx) => readInvoiceNumber(tx, saleId));

    const answer = (await list()) as unknown as {
      json: { corrections: { id: string }[]; waitingRefunds: { saleId: string }[] };
    };

    expect(answer.json.corrections.map((correction) => correction.id)).toContain(corrected);
    expect(answer.json.waitingRefunds.filter((refund) => refund.saleId === saleId)).toEqual([
      expect.objectContaining({
        state: "pending",
        appliedAmount: "0.00",
        tipAmount: "1.00",
        invoiceNumber,
      }),
    ]);
    await serveOnly(otherZone);
    const zoned = (await list(zonedTill.cookie)) as unknown as typeof answer;
    expect(zoned.json.waitingRefunds.map((refund) => refund.saleId)).not.toContain(saleId);
    await serveOnly(venue.zoneId);
    const allowed = (await list(zonedTill.cookie)) as unknown as typeof answer;
    expect(allowed.json.waitingRefunds.map((refund) => refund.saleId)).toContain(saleId);
  });

  it("names each correction's invoice by its number", async () => {
    const first = await sold(["10.00"]);
    const second = await sold(["10.00"]);
    const numbers = await inTx(venue, async (tx) => [
      await readInvoiceNumber(tx, first),
      await readInvoiceNumber(tx, second),
    ]);
    expect(numbers[0]).not.toBe(numbers[1]);
    const ids = [await opened(first), await opened(second)];

    const listed = (await list()).json.corrections as { id: string; invoiceNumber: string }[];
    expect(
      ids.map((id) => listed.find((correction) => correction.id === id)?.invoiceNumber),
    ).toEqual(numbers);
  });
});

describe("a replaced bill is corrected through its replacement", () => {
  it("files the corrective of a correction opened on the bill against the replacement, with the replacement's description", async () => {
    const saleId = await sold(["10.00"]);
    const replacementId = await replace(saleId, "Replacement wording");
    expect(filedDescriptions(venue, replacementId)).toEqual(["Replacement wording"]);
    expect(filedDescriptions(venue, saleId)).not.toContain("Replacement wording");

    const filed = await giveCash(await opened(saleId), cashBody());

    expect(filed).toMatchObject({ status: 200, json: { correction: { state: "filed" } } });
    const { correctiveSaleId } = (filed.json as { correction: { correctiveSaleId: string } })
      .correction;
    expect(await correctedBy(correctiveSaleId)).toBe(replacementId);
    expect(filedDescriptions(venue, correctiveSaleId)).toEqual(["Replacement wording"]);
  });

  it("cancels and credits the bill by crediting the replacement whole, with the replacement's description", async () => {
    // Unpaid: only an unpaid bill is cancelled and credited.
    const saleId = await sold([]);
    const replacementId = await replace(saleId, "Replacement wording");
    expect(filedDescriptions(venue, saleId)).not.toContain("Replacement wording");

    const correctiveSaleId = await inTx(venue, async (tx) => {
      const session = await loginWithPin(tx, {
        deviceId: venue.deviceId,
        personId: venue.adminId,
        pin: "1234",
      });
      const [bill] = await tx
        .select({ total: sales.total })
        .from(sales)
        .where(eq(sales.id, saleId));
      return creditWholeInvoice(
        tx,
        {
          backend: venue.backend,
          clock: venue.clock,
          admission: testTradingAdmission(),
        },
        venue.cfg,
        { id: saleId, total: bill!.total },
        { sessionId: session.id },
        { reason: "article_80", personId: venue.adminId },
      );
    });

    expect(
      await venue.db
        .select({ total: sales.total })
        .from(sales)
        .where(eq(sales.correctsSaleId, replacementId)),
    ).toEqual([{ total: -1000 }]);
    expect(filedDescriptions(venue, correctiveSaleId)).toEqual(["Replacement wording"]);
  });
});

describe("POST /api/invoice-corrections/:id/cash: who may give it (one refund rule)", () => {
  const authorizersOf = (tenderId: string) =>
    venue.db.all(
      sql`select authorized_by, requested_by from refunds where tender_id = ${tenderId}`,
    );
  async function cardCorrection() {
    const saleId = await sold([{ reader: "10.00" }]);
    const id = await opened(saleId);
    const tenders = await inTx(venue, (tx) => readRefundableTenders(tx, saleId));
    return { id, card: tenders.find((tender) => tender.method === "card")!.tenderId };
  }
  async function cookieFor(login: { personId: string; pin: string }) {
    const session = await inTx(venue, (tx) =>
      loginWithPin(tx, { deviceId: venue.deviceId, ...login }),
    );
    const deviceProof = venue.cookie
      .split("; ")
      .find((part) => part.startsWith(`${DEVICE_COOKIE}=`));
    return `${SESSION_COOKIE}=${session.token}; ${deviceProof}`;
  }
  const adminCookie = () => cookieFor(supervisor());

  // Filing the corrective the last cash completes asks sale.rectify, so the person holds it.
  it("gives cash from a cash payment received today for a person who takes payments but lacks sale.refund, with no PIN", async () => {
    const corrector = await personHolding(venue.db, ["payment.take", "sale.rectify"], {
      pinHash: fixturePinHash("3579"),
    });
    const saleId = await sold(["10.00"]);
    const id = await opened(saleId);
    const [cash] = await inTx(venue, (tx) => readRefundableTenders(tx, saleId));
    const answer = await giveCash(
      id,
      cashBody({ override: undefined }),
      await cookieFor({ personId: corrector, pin: "3579" }),
    );
    expect(answer).toMatchObject({
      status: 200,
      json: { refunds: [{ state: "completed", appliedAmount: "5.00" }] },
    });
    expect(authorizersOf(cash!.tenderId)).toEqual([
      { authorized_by: corrector, requested_by: corrector },
    ]);
  });

  it("works out the permission a correction's cash needs ahead of the write only when an approver's PIN is sent", async () => {
    const corrector = await personHolding(venue.db, ["payment.take", "sale.rectify"], {
      pinHash: fixturePinHash("3579"),
    });
    const id = await opened(await sold(["10.00"]));
    vi.mocked(correctionCashPermission).mockClear();

    const answer = await giveCash(
      id,
      cashBody({ override: undefined }),
      await cookieFor({ personId: corrector, pin: "3579" }),
    );

    expect(answer).toMatchObject({ status: 200 });
    expect(correctionCashPermission).not.toHaveBeenCalled();
    const onPin = await opened(await sold(["10.00"]));
    expect(await giveCash(onPin, cashBody())).toMatchObject({ status: 200 });
    expect(correctionCashPermission).toHaveBeenCalledOnce();
  });

  it("refuses cash from a cash payment received two days earlier, with no PIN, to a person who takes payments and corrects but lacks sale.refund, writing nothing", async () => {
    const corrector = await personHolding(venue.db, ["payment.take", "sale.rectify"], {
      pinHash: fixturePinHash("3579"),
    });
    const saleId = await sold(["10.00"]);
    const id = await opened(saleId);
    const twoDaysLater = venue.appWith({ clock: clockAt(Date.now() + 2 * 86_400_000) });
    const before = counts();
    expect(
      await send(
        twoDaysLater,
        await cookieFor({ personId: corrector, pin: "3579" }),
        "POST",
        `/api/invoice-corrections/${id}/cash`,
        cashBody({ override: undefined }),
      ),
    ).toEqual({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
    });
    expect(counts()).toEqual(before);
  });

  it("answers a repeat of a same-day cash payout after the trading day changes, as of the first request, and refuses it to a person holding neither right", async () => {
    const corrector = await personHolding(venue.db, ["payment.take", "sale.rectify"], {
      pinHash: fixturePinHash("3579"),
    });
    const id = await opened(await sold(["10.00"]));
    const ask = cashBody({ override: undefined });
    const first = await giveCash(id, ask, await cookieFor({ personId: corrector, pin: "3579" }));
    expect(first).toMatchObject({ status: 200, json: { replayed: false } });
    const after = counts();

    const twoDaysLater = venue.appWith({ clock: clockAt(Date.now() + 2 * 86_400_000) });
    const again = (cookie: string) =>
      send(twoDaysLater, cookie, "POST", `/api/invoice-corrections/${id}/cash`, ask);
    expect(await again(await cookieFor({ personId: corrector, pin: "3579" }))).toEqual({
      status: 200,
      json: { ...first.json, replayed: true },
    });
    const neither = await personHolding(venue.db, ["sale.rectify"], {
      pinHash: fixturePinHash("9753"),
    });
    expect(await again(await cookieFor({ personId: neither, pin: "9753" }))).toEqual({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "payment.take" } },
    });
    expect(counts()).toEqual(after);
  });

  it("refuses cash for a card payment to a person who only takes payments, naming sale.refund, writing nothing", async () => {
    const { id, card } = await cardCorrection();
    const before = counts();
    expect(await giveCash(id, cashBody({ tenderId: card, override: undefined }))).toEqual({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
    });
    expect(counts()).toEqual(before);
  });

  it("gives cash for a card payment on a holder's PIN, recording the holder", async () => {
    const { id, card } = await cardCorrection();
    expect(await giveCash(id, cashBody({ tenderId: card }))).toMatchObject({ status: 200 });
    expect(authorizersOf(card)).toEqual([
      { authorized_by: venue.adminId, requested_by: venue.operatorId },
    ]);
  });

  it("answers the person's own repeat of cash for a card given on a holder's PIN without the PIN, and refuses it to another person lacking sale.refund", async () => {
    const { id, card } = await cardCorrection();
    const ask = cashBody({ tenderId: card });
    const first = await giveCash(id, ask);
    expect(first).toMatchObject({ status: 200, json: { replayed: false } });
    const after = counts();

    const resend = { ...ask, override: undefined };
    expect(await giveCash(id, resend)).toEqual({
      status: 200,
      json: { ...first.json, replayed: true },
    });
    const other = await personHolding(venue.db, ["payment.take", "sale.rectify"], {
      pinHash: fixturePinHash("9753"),
    });
    expect(await giveCash(id, resend, await cookieFor({ personId: other, pin: "9753" }))).toEqual({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
    });
    expect(counts()).toEqual(after);
  });

  it("asks a person who holds neither right for a holder's PIN again when they repeat cash given on one", async () => {
    const { id, card } = await cardCorrection();
    const nobody = await personHolding(venue.db, [], { pinHash: fixturePinHash("9753") });
    const cookie = await cookieFor({ personId: nobody, pin: "9753" });
    const ask = cashBody({ tenderId: card });
    const first = await giveCash(id, ask, cookie);
    expect(first).toMatchObject({ status: 200, json: { replayed: false } });
    const after = counts();

    expect(await giveCash(id, { ...ask, override: undefined }, cookie)).toEqual({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
    });
    expect(await giveCash(id, ask, cookie)).toEqual({
      status: 200,
      json: { ...first.json, replayed: true },
    });
    expect(counts()).toEqual(after);
  });

  it("gives cash for a card payment to a holder of sale.refund with no PIN, recording them", async () => {
    const { id, card } = await cardCorrection();
    const answer = await giveCash(
      id,
      cashBody({ tenderId: card, override: undefined }),
      await adminCookie(),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(authorizersOf(card)).toEqual([
      { authorized_by: venue.adminId, requested_by: venue.adminId },
    ]);
  });
});

describe("POST /api/invoice-corrections/:id/cash", () => {
  it("refunds and corrects a returned receipt with dishes but no bill", async () => {
    const saleId = await billlessSale(venue, { lineGross: "12.10" });
    await takeOver(venue);
    await venue.db.execute(sql`insert into returned_invoice_records (record_id, received_at)
      select id, ${new Date().toISOString()} from verifactu_records where sale_id = ${saleId}`);
    const expectedSplit = [{ rate: "21.00", base: "4.13", tax: "0.87" }];
    const id = await openedCorrection(venue, saleId, body({ expectedSplit }), venue.cookie);
    const url = `/api/invoice-corrections/${id}/cash`;
    const answer = await send(venue.appWith({}), venue.cookie, "POST", url, cashBody());
    expect(answer).toMatchObject({
      status: 200,
      json: {
        refunds: [{ state: "completed", appliedAmount: "5.00" }],
        correction: { id, state: "filed", moneyBack: "5.00", left: "0.00" },
      },
    });
    const { correction } = answer.json as { correction: { correctiveSaleId: string } };
    expect(await correctedBy(correction.correctiveSaleId)).toBe(saleId);
  });

  it("refuses staff without sale.rectify the filing its last cash makes, then gives the cash with a supervisor's PIN and files the corrective", async () => {
    const saleId = await sold(["10.00"]);
    const id = await opened(saleId);
    const before = counts();
    expect(await giveCash(id, cashBody({ override: undefined }))).toEqual({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.rectify" } },
    });
    expect(counts()).toEqual(before);

    const ask = cashBody();
    const first = await giveCash(id, ask);
    expect(first).toMatchObject({
      status: 200,
      json: {
        replayed: false,
        refunds: [{ state: "completed", appliedAmount: "5.00" }],
        correction: { id, state: "filed", moneyBack: "5.00", left: "0.00" },
      },
    });
    expect(counts()).toEqual({
      ...before,
      invoices: before.invoices + 1,
      refunds: before.refunds + 1,
      drawers: before.drawers + 1,
    });
    const after = counts();
    expect(await giveCash(id, ask)).toEqual({
      status: 200,
      json: { ...first.json, replayed: true },
    });
    expect(counts()).toEqual(after);
  });

  it("resumes with cash first, asks for card refund rights only past it and opens once on retry", async () => {
    const saleId = await sold([{ reader: "7.00" }, "3.00"]);
    const id = await opened(saleId);
    const payments = await inTx(venue, (tx) => readRefundableTenders(tx, saleId));
    const cash = payments.find((row) => row.method === "cash")!.tenderId;
    const card = payments.find((row) => row.method === "card")!.tenderId;
    expect(
      await giveCash(id, cashBody({ amount: "1.00", cashInstead: true, override: undefined })),
    ).toMatchObject({
      status: 200,
      json: { refunds: [{ tenderId: cash, appliedAmount: "1.00" }] },
    });
    const ask = cashBody({ amount: "4.00", cashInstead: true });
    const before = counts();
    expect(await giveCash(id, { ...ask, override: undefined })).toMatchObject({
      status: 403,
      json: { params: { permission: "sale.refund" } },
    });
    expect(counts()).toEqual(before);
    const paid = await giveCash(id, ask);
    expect(paid).toMatchObject({
      status: 200,
      json: {
        correction: { id, state: "filed", moneyBack: "5.00" },
        refunds: [
          { tenderId: cash, appliedAmount: "2.00", state: "completed" },
          { tenderId: card, appliedAmount: "2.00", state: "completed" },
        ],
      },
    });
    expect(venue.db.all(sql`select method from refunds where tender_id = ${card}`)).toEqual([
      { method: "cash" },
    ]);
    expect(await giveCash(id, ask)).toEqual({
      status: 200,
      json: { ...paid.json, replayed: true },
    });
    expect(await giveCash(id, { ...ask, cashInstead: false })).toMatchObject({
      status: 409,
      json: { code: "submission.id_reused" },
    });
    expect(counts()).toEqual({
      ...before,
      invoices: before.invoices + 1,
      refunds: before.refunds + 2,
      drawers: before.drawers + 1,
    });
  });

  it("asks staff for a sale.refund holder's PIN for cash against a selected card and finishes the same correction", async () => {
    const saleId = await sold(["3.00", { reader: "7.00" }]);
    const id = await opened(saleId);
    const tenders = await inTx(venue, (tx) => readRefundableTenders(tx, saleId));
    const card = tenders.find((tender) => tender.method === "card")!.tenderId;
    expect(await giveCash(id, cashBody({ amount: "2.00" }))).toMatchObject({
      status: 200,
      json: { correction: { id, moneyBack: "2.00", left: "3.00" } },
    });
    const ask = cashBody({ amount: "3.00", tenderId: card });
    const before = counts();
    expect(await giveCash(id, { ...ask, override: undefined })).toMatchObject({
      status: 403,
      json: {
        code: "authorization.not_permitted",
        params: { permission: "sale.refund" },
      },
    });
    expect(counts()).toEqual(before);
    const paid = await giveCash(id, ask);
    expect(paid).toMatchObject({
      status: 200,
      json: {
        replayed: false,
        correction: { id, state: "filed", moneyBack: "5.00" },
        refunds: [{ tenderId: card, appliedAmount: "3.00", state: "completed" }],
      },
    });
    expect(
      venue.db.all(sql`select tender_id, method, manual from refunds where tender_id = ${card}`),
    ).toEqual([{ tender_id: card, method: "cash", manual: 0 }]);
    const after = {
      ...before,
      invoices: before.invoices + 1,
      refunds: before.refunds + 1,
      drawers: before.drawers + 1,
    };
    expect(counts()).toEqual(after);
    expect(await giveCash(id, ask)).toEqual({
      status: 200,
      json: { ...paid.json, replayed: true },
    });
    expect(await giveCash(id, { ...ask, tenderId: undefined })).toMatchObject({
      status: 409,
      json: { code: "submission.id_reused" },
    });
    expect(counts()).toEqual(after);
  });

  it.each(["named", "none"])("resumes a mixed cash correction once from %s", async (choice) => {
    const saleId = await sold([{ reader: "7.00" }, "3.00"]);
    const id = await opened(saleId);
    const device = eq(devices.id, venue.deviceId);
    const [row] = await venue.db.select().from(devices).where(device);
    const printer = row!.cashDrawerPrinterId!;
    const drawer = choice === "none" ? choice : printer;
    const ask = cashBody({ cashInstead: true, drawer });
    const before = counts();
    expect(await giveCash(id, ask)).toMatchObject({ json: { code: "drawer.assignment_changed" } });
    await venue.db.update(devices).set({ cashDrawerPrinterId: null }).where(device);
    try {
      expect(
        await giveCash(id, cashBody({ amount: "1.00", cashInstead: choice === "none" })),
      ).toMatchObject({
        json: { code: "drawer.assignment_changed" },
      });
      expect(await giveCash(id, { ...ask, drawer: randomUUID() })).toMatchObject({
        json: { code: "drawer.assignment_changed" },
      });
      expect(counts()).toEqual(before);
      expect(await giveCash(id, ask)).toMatchObject({
        status: 200,
        json: { correction: { state: "filed", moneyBack: "5.00" } },
      });
    } finally {
      await venue.db.update(devices).set({ cashDrawerPrinterId: printer }).where(device);
    }
    expect(await giveCash(id, ask)).toMatchObject({ status: 200, json: { replayed: true } });
    await withoutDrawerRight(venue, row!.deviceProfileId!, async () => {
      expect(await giveCash(id, ask)).toMatchObject({ status: 200, json: { replayed: true } });
    });
    expect(
      await giveCash(id, { ...ask, drawer: choice === "none" ? printer : "none" }),
    ).toMatchObject({ json: { code: "submission.id_reused" } });
    expect(counts()).toMatchObject({
      refunds: before.refunds + 2,
      drawers: before.drawers + Number(choice === "named"),
    });
    expect(
      venue.db.all(sql`select d.printer_id, d.amount from drawer_entries d
      join refunds r on d.refund_id=r.id where r.sale_id=${saleId} order by d.amount`),
    ).toEqual(
      choice === "none"
        ? []
        : [
            { printer_id: printer, amount: -300 },
            { printer_id: printer, amount: -200 },
          ],
    );
  });

  it("leaves the correction open when cash for the selected card has no assigned drawer", async () => {
    const saleId = await sold([{ reader: "10.00" }]);
    const id = await opened(saleId);
    const [card] = await inTx(venue, (tx) => readRefundableTenders(tx, saleId));
    const device = eq(devices.id, venue.deviceId);
    const [row] = await venue.db.select().from(devices).where(device);
    const list = async () =>
      (
        await send(
          venue.app,
          venue.cookie,
          "GET",
          `/api/transactions/${saleId}/refundable-tenders?invoiceCorrectionId=${id}`,
        )
      ).json;
    const assigned = await list();
    expect(assigned).toMatchObject([{ tenderId: card!.tenderId }]);
    expect(assigned).not.toMatchObject([{ cashInsteadBlocked: true }]);
    await venue.db.update(devices).set({ cashDrawerPrinterId: null }).where(device);
    onTestFinished(async () => {
      await venue.db
        .update(devices)
        .set({ cashDrawerPrinterId: row!.cashDrawerPrinterId })
        .where(device);
    });
    expect(await list()).toEqual(assigned);
    const before = counts();
    expect(await giveCash(id, cashBody({ tenderId: card!.tenderId }))).toEqual({
      status: 400,
      json: { code: "drawer.no_printer", params: { deviceId: venue.deviceId } },
    });
    expect(counts()).toEqual(before);
    expect(await read(id)).toMatchObject({
      status: 200,
      json: { state: "open", moneyBack: "0.00" },
    });
  });

  it("undoes the cash payout against a card if filing the correction is refused", async () => {
    const saleId = await sold([{ reader: "10.00" }]);
    const id = await opened(saleId);
    const [card] = await inTx(venue, (tx) => readRefundableTenders(tx, saleId));
    const before = counts();
    admittingNot("voided");
    expect(await giveCash(id, cashBody({ tenderId: card!.tenderId }))).toEqual({
      status: 409,
      json: { code: "sale.correction_not_admitted", params: { reason: "voided" } },
    });
    expect(counts()).toEqual(before);
    expect(await read(id)).toMatchObject({
      status: 200,
      json: { state: "open", moneyBack: "0.00" },
    });
  });

  it("answers a repeat of the last cash leg after every cash payment has been given back", async () => {
    const saleId = await sold(["10.00"]);
    const expectedSplit = await previewedSplit(venue, saleId, { gross: "10.00" });
    const id = await openedCorrection(
      venue,
      saleId,
      body({ gross: "10.00", expectedSplit }),
      venue.cookie,
    );
    const ask = cashBody({ amount: "10.00" });
    const first = await giveCash(id, ask);
    expect(first).toMatchObject({ status: 200, json: { correction: { state: "filed" } } });
    const after = counts();

    expect(await giveCash(id, ask)).toEqual({
      status: 200,
      json: { ...first.json, replayed: true },
    });
    const tenderId = (first.json as { refunds: { tenderId: string }[] }).refunds[0]!.tenderId;
    expect(await giveCash(id, { ...ask, tenderId })).toMatchObject({
      status: 409,
      json: { code: "submission.id_reused" },
    });
    expect(counts()).toEqual(after);
  });

  it("refuses a till whose profile cannot take cash, writing nothing, and gives cash once it can", async () => {
    const id = await opened(await sold(["10.00"]));
    const [till] = await venue.db
      .select({ profileId: deviceProfiles.id, capabilities: deviceProfiles.capabilities })
      .from(devices)
      .innerJoin(deviceProfiles, eq(deviceProfiles.id, devices.deviceProfileId))
      .where(eq(devices.id, venue.deviceId));
    const capabilities = till!.capabilities as string[];
    const setCapabilities = (to: string[]) =>
      venue.db
        .update(deviceProfiles)
        .set({ capabilities: to })
        .where(eq(deviceProfiles.id, till!.profileId));
    const before = counts();
    await setCapabilities(capabilities.filter((entry) => entry !== "take-cash"));
    try {
      expect(await giveCash(id, cashBody())).toEqual({
        status: 403,
        json: { code: "device.cash_not_allowed", params: {} },
      });
      expect(counts()).toEqual(before);
    } finally {
      await setCapabilities(capabilities);
    }
    expect(await giveCash(id, cashBody())).toMatchObject({
      status: 200,
      json: { replayed: false, refunds: [{ appliedAmount: "5.00" }] },
    });
  });

  it("refuses a till outside the invoice's zone, writing nothing, and gives cash once the zone is its own", async () => {
    const id = await opened(await sold(["10.00"]));
    await serveOnly(otherZone);
    const before = counts();
    expect(await giveCash(id, cashBody({ drawer: "none" }), zonedTill.cookie)).toEqual(
      ZONE_REFUSED(),
    );
    expect(counts()).toEqual(before);
    await serveOnly(venue.zoneId);
    expect(await giveCash(id, cashBody({ drawer: "none" }), zonedTill.cookie)).toMatchObject({
      status: 200,
      json: { refunds: [{ appliedAmount: "5.00" }], correction: { state: "filed" } },
    });
  });

  it.each([
    ["submissionId", { submissionId: 1 }],
    ["amount", { amount: 5 }],
    ["amount", { amount: "05.00" }],
    ["override", { override: null }],
  ])("refuses a malformed %s, naming it and writing nothing", async (field, patch) => {
    const id = await opened(await sold(["10.00"]));
    const before = counts();
    expect(await giveCash(id, cashBody(patch))).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field } },
    });
    expect(counts()).toEqual(before);
  });

  it("refuses an unknown or malformed correction id", async () => {
    const unknown = randomUUID();
    expect(await giveCash(unknown, cashBody())).toEqual({
      status: 404,
      json: { code: "invoice_correction.not_found", params: { correctionId: unknown } },
    });
    expect(await giveCash("not-an-id", cashBody())).toEqual({
      status: 404,
      json: { code: "invoice_correction.not_found", params: { correctionId: "not-an-id" } },
    });
  });

  const cashRefusals: [string, () => Promise<{ id: string; patch?: Record<string, unknown> }>][] = [
    [
      "invoice_correction.not_open",
      async () => {
        const id = await opened(await sold(["10.00"]));
        expect((await giveCash(id, cashBody())).status).toBe(200);
        return { id, patch: { amount: "1.00" } };
      },
    ],
    [
      "invoice_correction.leg_too_large",
      async () => ({ id: await opened(await sold(["10.00"])), patch: { amount: "5.01" } }),
    ],
    [
      "invoice_correction.cash_short",
      async () => ({ id: await opened(await sold(["10.00"])), patch: { amount: "10.01" } }),
    ],
    [
      "invoice_correction.chain_unsound",
      async () => {
        const id = await opened(await sold(["10.00"]));
        vi.spyOn(venue.backend, "checkIntegrity").mockResolvedValueOnce({
          ok: false,
          checked: 1,
          issues: [{ code: "predecessor-hash-mismatch", params: {} }],
        } as Awaited<ReturnType<typeof venue.backend.checkIntegrity>>);
        return { id };
      },
    ],
  ];
  it.each(cashRefusals)("answers %s with 409, writing nothing", async (code, arrange) => {
    const { id, patch } = await arrange();
    const before = counts();
    expect(await giveCash(id, cashBody(patch))).toMatchObject({ status: 409, json: { code } });
    expect(counts()).toEqual(before);
  });

  it("refuses with 409 and undoes the last cash leg once admission answers voided, and Close then ends the correction keeping the first leg's money", async () => {
    const saleId = await sold(["10.00"]);
    const id = await opened(saleId);
    expect(await giveCash(id, cashBody({ amount: "3.00" }))).toMatchObject({
      status: 200,
      json: { correction: { state: "open", moneyBack: "3.00", left: "2.00" } },
    });
    admittingNot("voided");
    const moneyRows = () => ({
      refunds: venue.db.all(sql`select * from refunds where sale_id = ${saleId}`),
      drawers: venue.db.all(sql`select * from print_jobs where kind = 'drawer'`),
    });
    const before = counts();
    const rowsBefore = moneyRows();

    expect(await giveCash(id, cashBody({ amount: "2.00" }))).toEqual({
      status: 409,
      json: { code: "sale.correction_not_admitted", params: { reason: "voided" } },
    });
    expect(counts()).toEqual(before);
    expect(moneyRows()).toEqual(rowsBefore);
    expect(await read(id)).toMatchObject({
      status: 200,
      json: { state: "open", moneyBack: "3.00", left: "2.00" },
    });

    expect(await closeIt(id, { override: supervisor() })).toMatchObject({
      status: 200,
      json: { id, state: "closed", moneyBack: "3.00", correctiveSaleId: null },
    });
    expect(counts()).toEqual(before);
  });
});

const fileNow = (correctionId: string, payload: unknown, cookie = venue.cookie) =>
  send(venue.app, cookie, "POST", `/api/invoice-corrections/${correctionId}/file`, payload);
const closeIt = (correctionId: string, payload: unknown, cookie = venue.cookie) =>
  send(venue.app, cookie, "POST", `/api/invoice-corrections/${correctionId}/close`, payload);
const THREE_BACK = [{ rate: "10.00", base: "2.73", tax: "0.27" }];
const fileBody = (patch: Record<string, unknown> = {}) => ({
  expectedSplit: THREE_BACK,
  override: supervisor(),
  ...patch,
});

/** A €5.00 correction of a fresh €10.00 cash ticket with €3.00 of it given back in cash. */
async function threeBack(): Promise<string> {
  const id = await opened(await sold(["10.00"]));
  expect((await giveCash(id, cashBody({ amount: "3.00" }))).status).toBe(200);
  return id;
}

describe("POST /api/invoice-corrections/:id/file and /close", () => {
  it("files and closes only with sale.rectify, or a supervisor's PIN", async () => {
    const id = await threeBack();
    const before = counts();
    expect(await fileNow(id, fileBody({ override: undefined }))).toEqual({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.rectify" } },
    });
    expect(
      await fileNow(id, fileBody({ override: { personId: venue.adminId, pin: "0000" } })),
    ).toMatchObject({ status: 401, json: { code: "pin.invalid" } });
    expect(counts()).toEqual(before);
    expect(await fileNow(id, fileBody())).toMatchObject({
      status: 200,
      json: { id, state: "filed", moneyBack: "3.00", left: "2.00" },
    });
    expect(counts()).toEqual({ ...before, invoices: before.invoices + 1 });

    const empty = await opened(await sold(["10.00"]));
    const was = counts();
    expect(await closeIt(empty, { override: undefined })).toEqual({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.rectify" } },
    });
    expect(await read(empty)).toMatchObject({ status: 200, json: { state: "open" } });
    expect(await closeIt(empty, { override: supervisor() })).toMatchObject({
      status: 200,
      json: { id: empty, state: "discarded" },
    });
    expect(counts()).toEqual(was);
  });

  it.each(["filed", "closed"])(
    "answers cash sent again on a correction since %s, paying nothing, and refuses an id it never saw",
    async (state) => {
      const id = await opened(await sold(["10.00"]));
      const ask = cashBody({ amount: "3.00" });
      const first = await giveCash(id, ask);
      expect(first).toMatchObject({ status: 200, json: { correction: { state: "open" } } });
      if (state === "filed") expect((await fileNow(id, fileBody())).status).toBe(200);
      else {
        admittingNot("voided");
        expect((await closeIt(id, { override: supervisor() })).status).toBe(200);
      }
      const drawer = () =>
        venue.db.all(sql`select count(*) as entries, sum(amount) as cents from drawer_entries`);
      const before = [counts(), drawer()];

      expect(await giveCash(id, { ...ask, override: undefined })).toMatchObject({
        status: 200,
        json: {
          replayed: true,
          correction: { id, state, moneyBack: "3.00" },
          refunds: (first.json as { refunds: unknown[] }).refunds,
        },
      });
      expect(await giveCash(id, cashBody({ amount: "2.00" }))).toEqual({
        status: 409,
        json: { code: "invoice_correction.not_open", params: { correctionId: id, state } },
      });
      expect([counts(), drawer()]).toEqual(before);
    },
  );

  it("answers no corrective full invoice when File now or the last cash files a receipt's corrective", async () => {
    const filed = await fileNow(await threeBack(), fileBody());
    expect(filed).toMatchObject({ status: 200, json: { state: "filed" } });
    expect((filed.json as { correctiveSaleId: unknown }).correctiveSaleId).toEqual(
      expect.any(String),
    );
    expect(filed.json).not.toHaveProperty("corrective");
    const cashed = await giveCash(await opened(await sold(["10.00"])), cashBody());
    expect(cashed).toMatchObject({ status: 200, json: { correction: { state: "filed" } } });
    expect((cashed.json as { correction: object }).correction).not.toHaveProperty("corrective");
  });

  it("refuses a till outside the invoice's zone, writing nothing, and files and closes once the zone is its own", async () => {
    const id = await threeBack();
    const empty = await opened(await sold(["10.00"]));
    await serveOnly(otherZone);
    const before = counts();
    expect(await fileNow(id, fileBody(), zonedTill.cookie)).toEqual(ZONE_REFUSED());
    expect(await closeIt(empty, { override: supervisor() }, zonedTill.cookie)).toEqual(
      ZONE_REFUSED(),
    );
    expect(counts()).toEqual(before);
    expect(await read(empty)).toMatchObject({ json: { state: "open" } });
    await serveOnly(venue.zoneId);
    expect(await fileNow(id, fileBody(), zonedTill.cookie)).toMatchObject({
      status: 200,
      json: { state: "filed" },
    });
    expect(await closeIt(empty, { override: supervisor() }, zonedTill.cookie)).toMatchObject({
      status: 200,
      json: { state: "discarded" },
    });
  });

  it.each([
    ["expectedSplit", { expectedSplit: [{ rate: "10.00", base: 2.73, tax: "0.27" }] }],
    ["expectedSplit", { expectedSplit: [{ rate: "010.00", base: "2.73", tax: "0.27" }] }],
    ["expectedSplit", { expectedSplit: null }],
    ["override", { override: null }],
  ])("File now refuses a malformed %s, naming it and writing nothing", async (field, patch) => {
    const id = await threeBack();
    const before = counts();
    expect(await fileNow(id, fileBody(patch))).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field } },
    });
    expect(counts()).toEqual(before);
  });

  it("refuses an unknown or malformed correction id", async () => {
    const unknown = randomUUID();
    for (const call of [fileNow, closeIt]) {
      expect(await call(unknown, fileBody())).toEqual({
        status: 404,
        json: { code: "invoice_correction.not_found", params: { correctionId: unknown } },
      });
      expect(await call("not-an-id", fileBody())).toEqual({
        status: 404,
        json: { code: "invoice_correction.not_found", params: { correctionId: "not-an-id" } },
      });
    }
  });

  const refusals: [string, () => Promise<{ call: typeof fileNow; id: string; patch?: object }>][] =
    [
      [
        "invoice_correction.nothing_back",
        async () => ({ call: fileNow, id: await opened(await sold(["10.00"])) }),
      ],
      [
        "invoice_correction.split_changed",
        async () => ({ call: fileNow, id: await threeBack(), patch: { expectedSplit: SPLIT } }),
      ],
      [
        "invoice_correction.still_correctable",
        async () => ({ call: closeIt, id: await threeBack() }),
      ],
      [
        "invoice_correction.not_open",
        async () => {
          const id = await opened(await sold(["10.00"]));
          expect((await closeIt(id, { override: supervisor() })).status).toBe(200);
          return { call: fileNow, id };
        },
      ],
    ];
  it.each(refusals)("answers %s with 409, writing nothing", async (code, arrange) => {
    const { call, id, patch } = await arrange();
    const before = counts();
    expect(await call(id, fileBody(patch as Record<string, unknown>))).toMatchObject({
      status: 409,
      json: { code },
    });
    expect(counts()).toEqual(before);
  });
});

describe("a refund's last part sent again once its correction is filed", () => {
  /** Refunds a €10.00 receipt paid €5.00 in cash and €5.00 on a hand-keyed card, first through the
   * till's Refund window and then by `last`, and sends both requests again. */
  async function sentAgain(last: "cash" | "card") {
    const saleId = await sold(["5.00", { card: "5.00" }]);
    const rows = await inTx(venue, (tx) => readRefundableTenders(tx, saleId));
    const card = rows.find((row) => row.method === "card")!.tenderId;
    const post = (path: string, payload: object) =>
      send(venue.app, venue.cookie, "POST", path, payload);
    const window = `/api/transactions/${saleId}/give-back`;
    const request = {
      purpose: "goodwill",
      amount: "10.00",
      extra: "0.00",
      way: last === "card" ? "cash" : card,
    };
    const { parts } = (await post(`${window}/preview`, request)).json as { parts: object[] };
    const press = {
      ...request,
      reasonId,
      note: "Cold",
      submissionIds: {
        refund: randomUUID(),
        extra: randomUUID(),
        correction: randomUUID(),
        leg: randomUUID(),
      },
      leftUnderWay: "5.00",
      expected: parts,
      refundsSeen: await refundsSeenOn(venue.app, venue.cookie, saleId),
      ...(last === "cash" && { manualConfirmed: true }),
      override: supervisor(),
    };
    const begun = await post(window, press);
    expect(begun).toMatchObject({ status: 200, json: { underWay: { left: "5.00" } } });
    const { id } = (begun.json as { underWay: { id: string } }).underWay;
    const [route, part] =
      last === "cash"
        ? [`/api/invoice-corrections/${id}/cash`, cashBody()]
        : [
            `/api/transactions/${saleId}/refunds`,
            {
              submissionId: randomUUID(),
              tenderId: card,
              appliedAmount: "5.00",
              tipAmount: "0.00",
              reason: "Cold",
              manualConfirmed: true,
              invoiceCorrectionId: id,
              override: supervisor(),
            },
          ];
    const first = await post(route, part);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(await read(id)).toMatchObject({ json: { state: "filed", moneyBack: "10.00" } });
    const drawer = () =>
      venue.db.all(sql`select count(*) as entries, sum(amount) as cents from drawer_entries`);
    const before = [counts(), drawer()];

    const again = await post(route, part);
    // The receipt now has two refunds that this press, sent with none seen, does not name.
    expect(press.refundsSeen).toEqual([]);
    expect(await refundsSeenOn(venue.app, venue.cookie, saleId)).toHaveLength(2);
    expect((await post(window, press)).status).toBe(200);
    expect(await post(route, { ...part, submissionId: randomUUID() })).toEqual({
      status: 409,
      json:
        last === "cash"
          ? { code: "invoice_correction.not_open", params: { correctionId: id, state: "filed" } }
          : { code: "tender.refund_unavailable", params: { tenderId: card } },
    });
    expect([counts(), drawer()]).toEqual(before);
    return { first, again };
  }

  it("answers a card part sent again once its correction is filed, writing nothing", async () => {
    const { first, again } = await sentAgain("card");
    const { filedCorrection, ...refund } = first.json as { filedCorrection: unknown };
    expect(filedCorrection).toBe(true);
    expect(refund).toMatchObject({ state: "completed", appliedAmount: "5.00" });
    expect(again).toEqual({ status: 200, json: refund });
  });

  it("answers a cash part sent again once its correction is filed, writing nothing", async () => {
    const { first, again } = await sentAgain("cash");
    const { refunds } = first.json as { refunds: unknown[] };
    expect(refunds).toHaveLength(1);
    expect(again).toMatchObject({
      status: 200,
      json: { replayed: true, refunds, correction: { state: "filed", moneyBack: "10.00" } },
    });
  });
});

describe("the corrective invoice's paper", () => {
  /** The print jobs of the sale `saleId`, oldest first. */
  const papers = (saleId: string) =>
    venue.db
      .all<{ kind: string; copy: number | null; payload: Uint8Array }>(
        sql`select kind, receipt_copy as copy, payload from print_jobs
            where sale_id = ${saleId} order by rowid`,
      )
      .map(({ kind, copy, payload }) => ({
        kind,
        copy: copy === 1,
        text: printedLines(payload).join("\n"),
      }));
  const numberOf = (saleId: string) =>
    venue.db.all<{ number: string }>(
      sql`select s.code || '/' || sales.invoice_number as number from sales
          join invoice_series s on s.id = sales.series_id where sales.id = ${saleId}`,
    )[0]!.number;

  /** Runs `body` while the main till's profile also allows `print-receipt`, which it lacks. */
  async function printingReceipts<T>(body: () => Promise<T>): Promise<T> {
    const [till] = await venue.db
      .select({ profileId: deviceProfiles.id, capabilities: deviceProfiles.capabilities })
      .from(devices)
      .innerJoin(deviceProfiles, eq(deviceProfiles.id, devices.deviceProfileId))
      .where(eq(devices.id, venue.deviceId));
    const capabilities = till!.capabilities as string[];
    expect(capabilities).not.toContain("print-receipt");
    const setCapabilities = (to: string[]) =>
      venue.db
        .update(deviceProfiles)
        .set({ capabilities: to })
        .where(eq(deviceProfiles.id, till!.profileId));
    await setCapabilities([...capabilities, "print-receipt"]);
    try {
      return await body();
    } finally {
      await setCapabilities(capabilities);
    }
  }

  it("prints the corrective once when the last cash leg files it, and nothing on a replay", () =>
    printingReceipts(async () => {
      const saleId = await sold(["10.00"]);
      const id = await opened(saleId);
      const ask = cashBody();
      const first = await giveCash(id, ask);
      const correctiveSaleId = (first.json as { correction: { correctiveSaleId: string } })
        .correction.correctiveSaleId;
      const [paper, ...more] = papers(correctiveSaleId);
      expect(more).toEqual([]);
      expect(paper).toMatchObject({ kind: "document", copy: false });
      const lines = paper!.text.split("\n").map((line) => line.trim().split(/\s{2,}/u)[0]);
      // The give-back leaves the receipt above zero, so its corrective restates it.
      const { correctiveInvoice, replacesInvoiceInFull } = receiptLabelsFor("es-ES");
      const title = lines.indexOf(correctiveInvoice);
      expect(lines.slice(title, title + 4), paper!.text).toEqual([
        correctiveInvoice,
        numberOf(correctiveSaleId),
        replacesInvoiceInFull,
        numberOf(saleId),
      ]);

      expect(await giveCash(id, ask)).toMatchObject({ status: 200, json: { replayed: true } });
      expect(papers(correctiveSaleId)).toHaveLength(1);
    }));

  it("prints the corrective File now files", () =>
    printingReceipts(async () => {
      const id = await threeBack();
      const filed = await fileNow(id, fileBody());
      const correctiveSaleId = (filed.json as { correctiveSaleId: string }).correctiveSaleId;
      expect(papers(correctiveSaleId)).toMatchObject([{ kind: "document", copy: false }]);
      expect(filed.json).toMatchObject({ receiptPrint: { status: "queued", thisDevice: true } });
    }));

  it("answers not_queued when the box cannot write the corrective's print job", () =>
    printingReceipts(async () => {
      const id = await threeBack();
      venue.db.run(
        sql.raw(`create trigger test_no_document before insert on print_jobs
                 when new.kind = 'document' begin select raise(abort, 'refused'); end`),
      );
      try {
        const filed = await fileNow(id, fileBody());
        expect(filed).toMatchObject({ status: 200, json: { state: "filed" } });
        const { correctiveSaleId, receiptPrint } = filed.json as {
          correctiveSaleId: string;
          receiptPrint: unknown;
        };
        expect(papers(correctiveSaleId)).toEqual([]);
        expect(receiptPrint).toEqual({ status: "not_queued", thisDevice: true });
      } finally {
        venue.db.run(sql`drop trigger test_no_document`);
      }
    }));

  it("leaves out how its receipts printed, and still answers the filing, when reading them fails", () =>
    printingReceipts(async () => {
      const id = await threeBack();
      printReadFault.on = true;
      onTestFinished(() => {
        printReadFault.on = false;
      });
      const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      onTestFinished(() => warned.mockRestore());
      const filed = await fileNow(id, fileBody());
      expect(filed).toMatchObject({ status: 200, json: { state: "filed" } });
      const { correctiveSaleId } = filed.json as { correctiveSaleId: string };
      expect(papers(correctiveSaleId)).toMatchObject([{ kind: "document", copy: false }]);
      expect(filed.json).not.toHaveProperty("receiptPrint");
      expect(warned).toHaveBeenCalledWith(
        "receipt.optional_document_failed",
        expect.objectContaining({ operation: "readFilingReceiptPrint" }),
      );
    }));

  it("a lost answer read again carries it, thisDevice false for another till", () =>
    printingReceipts(async () => {
      const id = await threeBack();
      expect(await fileNow(id, fileBody())).toMatchObject({ status: 200 });
      expect(await read(id)).toMatchObject({
        status: 200,
        json: { receiptPrint: { status: "queued", thisDevice: true } },
      });
      expect(await read(id, zonedTill.cookie)).toMatchObject({
        status: 200,
        json: { receiptPrint: { status: "queued", thisDevice: false } },
      });
    }));

  it("files the corrective on the last cash leg but prints nothing on a till that cannot print receipts", async () => {
    const id = await opened(await sold(["10.00"]));
    const before = counts();
    const first = await giveCash(id, cashBody());
    expect(first).toMatchObject({
      status: 200,
      json: {
        refunds: [{ state: "completed", appliedAmount: "5.00" }],
        correction: { state: "filed" },
      },
    });
    expect(counts()).toEqual({
      ...before,
      invoices: before.invoices + 1,
      refunds: before.refunds + 1,
      drawers: before.drawers + 1,
    });
    const correctiveSaleId = (first.json as { correction: { correctiveSaleId: string } }).correction
      .correctiveSaleId;
    expect(papers(correctiveSaleId)).toEqual([]);
    expect(
      (first.json as { correction: { receiptPrint: unknown } }).correction.receiptPrint,
    ).toEqual({ status: "not_queued", thisDevice: true });
    expect(await alertsOf(venue, correctiveSaleId)).toEqual(["failed"]);
  });

  it("File now files the corrective but prints nothing on a till that cannot print receipts", async () => {
    const id = await threeBack();
    const before = counts();
    const filed = await fileNow(id, fileBody());
    expect(filed).toMatchObject({ status: 200, json: { state: "filed" } });
    expect(counts()).toEqual({ ...before, invoices: before.invoices + 1 });
    expect(papers((filed.json as { correctiveSaleId: string }).correctiveSaleId)).toEqual([]);
    expect((filed.json as { receiptPrint: unknown }).receiptPrint).toEqual({
      status: "not_queued",
      thisDevice: true,
    });
    expect(
      await alertsOf(venue, (filed.json as { correctiveSaleId: string }).correctiveSaleId),
    ).toEqual(["failed"]);
  });

  it("a listed corrective leaves the list once a till that can print has reprinted it", async () => {
    const id = await threeBack();
    const filed = await fileNow(id, fileBody());
    const { correctiveSaleId } = filed.json as { correctiveSaleId: string };
    expect(await alertsOf(venue, correctiveSaleId)).toEqual(["failed"]);
    await printingReceipts(async () => {
      const reprint = `/api/transactions/${correctiveSaleId}/reprint`;
      const reprinted = await send(venue.app, venue.cookie, "POST", reprint, {});
      expect(reprinted.status, JSON.stringify(reprinted.json)).toBe(200);
    });
    expect(await alertsOf(venue, correctiveSaleId)).toEqual([]);
    venue.db.run(sql`update print_jobs set status = 'failed', attempts = ${MAX_DELIVERY_ATTEMPTS},
      last_error = 'refused', claimed_at = ${new Date().toISOString()}
      where sale_id = ${correctiveSaleId}`);
    expect(await alertsOf(venue, correctiveSaleId)).toEqual(["failed"]);
    venue.db.run(sql`update print_jobs set status = 'done' where sale_id = ${correctiveSaleId}`);
    expect(await alertsOf(venue, correctiveSaleId)).toEqual([]);
  });

  it("File now emails the corrective of an emailed receipt on a till that cannot print receipts, and lists it if that email fails", async () => {
    await inTx(venue, (tx) => setReceiptContact(tx, "venue@example.test"));
    onTestFinished(() => inTx(venue, (tx) => setReceiptContact(tx)));
    const mailApp = venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
    const saleId = await sold(["10.00"]);
    await markDelivered(venue, saleId, { medium: "email", recipient: "guest@example.test" });
    const id = await opened(saleId);
    expect((await giveCash(id, cashBody({ amount: "3.00" }))).status).toBe(200);

    const filed = await send(
      mailApp,
      venue.cookie,
      "POST",
      `/api/invoice-corrections/${id}/file`,
      fileBody(),
    );

    expect(filed).toMatchObject({ status: 200, json: { state: "filed" } });
    expect(filed.json).not.toHaveProperty("receiptPrint");
    const { correctiveSaleId } = filed.json as { correctiveSaleId: string };
    expect(papers(correctiveSaleId)).toEqual([]);
    expect(
      venue.db.all(
        sql`select medium, recipient from invoice_deliveries where sale_id = ${correctiveSaleId}`,
      ),
    ).toEqual([{ medium: "email", recipient: "guest@example.test" }]);
    expect(await alertsOf(venue, correctiveSaleId)).toEqual([]);

    venue.db.run(sql`update invoice_deliveries
      set status = 'failed', failure_code = 'transport_failed' where sale_id = ${correctiveSaleId}`);
    expect(await alertsOf(venue, correctiveSaleId)).toEqual(["failed"]);
    expect((await read(id)).json).toMatchObject({ receiptPrint: { status: "not_queued" } });
  });

  /** Gives the €5.00 of the correction `id` on `saleId` back on its hand-keyed card through
   * Refund a payment; the answer and the corrective sale the leg filed. */
  async function lastCardLeg(saleId: SaleId, id: string) {
    const answer = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/transactions/${saleId}/refunds`,
      {
        submissionId: randomUUID(),
        tenderId: await tenderOf(saleId),
        appliedAmount: "5.00",
        tipAmount: "0.00",
        reason: "Goodwill",
        manualConfirmed: true,
        invoiceCorrectionId: id,
        override: supervisor(),
      },
    );
    const correction = (await read(id)).json as { state: string; correctiveSaleId: string };
    return { answer, correction };
  }

  it("prints the corrective once when Refund a payment's card leg files it", () =>
    printingReceipts(async () => {
      const saleId = await sold([{ card: "10.00" }]);
      const { answer, correction } = await lastCardLeg(saleId, await opened(saleId));
      expect(answer).toMatchObject({ status: 200, json: { state: "completed" } });
      expect(correction.state).toBe("filed");
      expect(papers(correction.correctiveSaleId)).toMatchObject([
        { kind: "document", copy: false },
      ]);
    }));

  it("files the corrective when Refund a payment's card leg gives the last money back but prints nothing on a till that cannot print receipts", async () => {
    const saleId = await sold([{ card: "10.00" }]);
    const id = await opened(saleId);
    const before = counts();
    const { answer, correction } = await lastCardLeg(saleId, id);
    expect(answer).toMatchObject({ status: 200, json: { state: "completed" } });
    expect(correction.state).toBe("filed");
    expect(counts()).toEqual({
      ...before,
      invoices: before.invoices + 1,
      refunds: before.refunds + 1,
    });
    expect(papers(correction.correctiveSaleId)).toEqual([]);
    expect(await alertsOf(venue, correction.correctiveSaleId)).toEqual(["failed"]);
  });

  it("lists an exhausted till correction until the reprint succeeds", () =>
    printingReceipts(async () => {
      const id = await opened(await sold(["10.00"]));
      const { correctiveSaleId } = (
        (await giveCash(id, cashBody())).json as {
          correction: { correctiveSaleId: string };
        }
      ).correction;
      const source = invoiceDeliveryAlertSource();
      const readAlerts = async () =>
        (await inTx(venue, (tx) => source.read({ tx, now: new Date() }))).filter(
          (row) => row.key === `invoice_delivery.undelivered:${correctiveSaleId}`,
        );
      venue.db.run(sql`update print_jobs set status = 'failed', attempts = ${MAX_DELIVERY_ATTEMPTS},
        claimed_at = ${new Date().toISOString()} where sale_id = ${correctiveSaleId}`);
      const rows = await readAlerts();
      expect(rows).toMatchObject([
        {
          code: "invoice_delivery.failed",
          params: { invoice: numberOf(correctiveSaleId), receiptCorrection: true },
        },
      ]);
      expect(rows[0]).not.toHaveProperty("screen");
      expect(
        await send(
          venue.app,
          venue.cookie,
          "POST",
          `/api/transactions/${correctiveSaleId}/reprint`,
          {},
        ),
      ).toMatchObject({ status: 200 });
      venue.db.run(
        sql`update print_jobs set status = 'done' where sale_id = ${correctiveSaleId} and receipt_copy = 1`,
      );
      expect(await readAlerts()).toEqual([]);
    }));

  it("reprints the corrective as a copy that opens no drawer", () =>
    printingReceipts(async () => {
      const id = await opened(await sold(["10.00"]));
      const correctiveSaleId = (
        (await giveCash(id, cashBody())).json as { correction: { correctiveSaleId: string } }
      ).correction.correctiveSaleId;
      const before = counts();
      expect(
        await send(
          venue.app,
          venue.cookie,
          "POST",
          `/api/transactions/${correctiveSaleId}/reprint`,
          {},
        ),
      ).toMatchObject({ status: 200 });
      const [original, copy] = papers(correctiveSaleId);
      expect(copy).toMatchObject({ kind: "document", copy: true });
      const { duplicate } = receiptLabelsFor("es-ES");
      expect(original!.text).not.toContain(duplicate);
      expect(copy!.text).toContain(duplicate);
      expect(counts()).toEqual(before);
    }));
});

/** The tip alone of the sale's card payment, sent to a reader whose answer never comes. */
async function pendingTipRefund(saleId: string, app = venue.app) {
  const card = (await inTx(venue, (tx) => readRefundableTenders(tx, saleId))).find(
    (row) => row.method === "card",
  );
  venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
  expect(await plainRefund(saleId, card!.tenderId, "0.00", "1.00", app)).toMatchObject({
    status: 200,
    json: { state: "pending", appliedAmount: "0.00", tipAmount: "1.00" },
  });
}

/** Refund a payment, naming no correction and no cancelled dishes. */
function plainRefund(
  saleId: string,
  tenderId: string,
  appliedAmount: string,
  tipAmount = "0.00",
  app = venue.app,
) {
  return send(app, venue.cookie, "POST", `/api/transactions/${saleId}/refunds`, {
    submissionId: randomUUID(),
    tenderId,
    appliedAmount,
    tipAmount,
    reason: "Goodwill",
    override: supervisor(),
  });
}

async function tenderOf(saleId: string) {
  const [tender] = await inTx(venue, (tx) => readRefundableTenders(tx, saleId));
  return tender!.tenderId;
}

async function cashOf(saleId: string) {
  return (await inTx(venue, (tx) => readRefundableTenders(tx, saleId))).find(
    (row) => row.method === "cash",
  )!.tenderId;
}

/** Answers every admission check as `reason` for the rest of the test. */
function admittingNot(reason: string) {
  const spy = vi
    .spyOn(venue.backend, "correctionAdmissionFor")
    .mockResolvedValue({ eligible: false, reason } as never);
  onTestFinished(() => spy.mockRestore());
}

describe("Refund a payment gives back only what Correct invoice would not take now", () => {
  async function refusedWithNothingWritten(
    saleId: string,
    tenderId: string,
    appliedAmount: string,
    json: object,
    tipAmount = "0.00",
    app = venue.app,
  ) {
    const before = counts();
    expect(await plainRefund(saleId, tenderId, appliedAmount, tipAmount, app)).toEqual({
      status: 409,
      json,
    });
    expect(counts()).toEqual(before);
  }

  it("refuses with 409 a plain cash refund on a ticket Correct invoice can correct, writing nothing", async () => {
    const saleId = await sold(["10.00"]);
    const tenderId = await cashOf(saleId);
    await refusedWithNothingWritten(saleId, tenderId, "10.00", {
      code: "tender.refund_needs_correction",
      params: { tenderId },
    });
    await refusedWithNothingWritten(saleId, tenderId, "0.01", {
      code: "tender.refund_needs_correction",
      params: { tenderId },
    });
  });

  it.each(["missing", "voided"])(
    "takes it where Correct invoice refuses the ticket for good (%s)",
    async (reason) => {
      const saleId = await sold(["10.00"]);
      admittingNot(reason);
      expect(await plainRefund(saleId, await cashOf(saleId), "10.00")).toMatchObject({
        status: 200,
        json: { state: "completed", appliedAmount: "10.00" },
      });
    },
  );

  it("refuses it on a ticket replaced after the tax agency refused it: Correct invoice corrects the replacement", async () => {
    const saleId = await sold(["10.00"]);
    await replace(saleId);
    const tenderId = await cashOf(saleId);
    await refusedWithNothingWritten(saleId, tenderId, "4.00", {
      code: "tender.refund_needs_correction",
      params: { tenderId },
    });
  });

  it("refuses it on a ticket the tax agency refused: Correct invoice corrects it", async () => {
    const saleId = await sold(["10.00"]);
    await inTx(venue, (tx) => refusedByAeat(tx, saleId));
    const tenderId = await cashOf(saleId);
    await refusedWithNothingWritten(saleId, tenderId, "10.00", {
      code: "tender.refund_needs_correction",
      params: { tenderId },
    });
  });

  it("refuses it on a ticket another box filed that the tax agency has not answered: Correct invoice corrects it", async () => {
    const saleId = await sold(["10.00"]);
    await takeOver(venue);
    const tenderId = await cashOf(saleId);
    await refusedWithNothingWritten(
      saleId,
      tenderId,
      "10.00",
      { code: "tender.refund_needs_correction", params: { tenderId } },
      "0.00",
      venue.appWith({}),
    );
  });

  it("keeps a pending card visible after an emergency switch but offers only the cash", async () => {
    const saleId = await sold([{ reader: "5.00" }, "5.00"], undefined, { tip: "1.00" });
    const destination = venue.cfg.nodeId;
    const source = await takeOver(venue);
    await pendingTipRefund(saleId, venue.appWith({}));
    await venue.db.execute(sql`insert into handover_activations
      (operation_id, scenario, source_node_id, destination_node_id, evidence, person_id, activated_at)
      values (${randomUUID()}, 'emergency', ${source}, ${destination}, '{}', ${venue.adminId}, ${new Date().toISOString()})`);
    const app = venue.app;
    const answer = await send(
      app,
      venue.cookie,
      "GET",
      `/api/transactions/${saleId}/refundable-tenders`,
    );
    expect(answer.status).toBe(200);
    expect(answer.json).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          method: "card",
          appliedRemaining: "0.00",
          tipRemaining: "0.00",
          pendingRefundId: expect.any(String),
        }),
        expect.objectContaining({
          method: "cash",
          appliedRemaining: "5.00",
          pendingRefundId: null,
        }),
      ]),
    );
    const card = (await inTx(venue, (tx) => readRefundableTenders(tx, saleId))).find(
      (row) => row.method === "card",
    )!;
    await refusedWithNothingWritten(
      saleId,
      card.tenderId,
      "1.00",
      {
        code: "tender.refunded_on_another_box",
        params: { tenderId: card.tenderId },
      },
      "0.00",
      app,
    );
  });

  it("waits while another payment's refund is pending on a ticket Correct invoice can correct", async () => {
    const saleId = await sold([{ reader: "5.00" }, "5.00"], undefined, { tip: "1.00" });
    await pendingTipRefund(saleId);
    await refusedWithNothingWritten(saleId, await cashOf(saleId), "5.00", {
      code: "invoice_correction.refund_pending",
      params: { saleId, refundId: expect.any(String) },
    });
  });

  it("takes it beside another payment's pending refund on a ticket with no filing record", async () => {
    const saleId = await sold([{ reader: "5.00" }, "5.00"], undefined, { tip: "1.00" });
    await pendingTipRefund(saleId);
    admittingNot("missing");
    expect(await plainRefund(saleId, await cashOf(saleId), "5.00")).toMatchObject({
      status: 200,
      json: { state: "completed", appliedAmount: "5.00" },
    });
  });

  it("refuses it on a ticket whose earlier corrections cannot be read, writing nothing", async () => {
    const saleId = await sold(["10.00"]);
    const [sale] = await venue.db.select().from(sales).where(eq(sales.id, saleId));
    // A filed credit naming none of the ticket's lines leaves its history unreadable.
    await credit(venue, sale!.workingOrderId!, "1.00", "-1.10");
    await refusedWithNothingWritten(saleId, await cashOf(saleId), "5.00", {
      code: "sale.correction_history_unusable",
      params: {},
    });
  });

  /** Each refundable payment's method, as the read lists them. */
  async function limits(saleId: string) {
    const answer = await send(
      venue.app,
      venue.cookie,
      "GET",
      `/api/transactions/${saleId}/refundable-tenders`,
    );
    expect(answer.status).toBe(200);
    return (answer.json as unknown as { method: string }[]).map((row) => [row.method]);
  }

  it("lists a hand-keyed card payment on a ticket Correct invoice can correct", async () => {
    expect(await limits(await sold([{ card: "6.00" }, "4.00"]))).toEqual([["card"], ["cash"]]);
  });

  it("gives back a tip alone while payment money is left, and refuses all the money with its tip", async () => {
    const saleId = await sold([{ reader: "10.00" }], undefined, { tip: "2.00" });
    const tenderId = await tenderOf(saleId);
    await refusedWithNothingWritten(
      saleId,
      tenderId,
      "10.00",
      { code: "tender.refund_needs_correction", params: { tenderId } },
      "2.00",
    );
    expect(await plainRefund(saleId, tenderId, "0.00", "0.50")).toMatchObject({
      status: 200,
      json: { state: "completed", appliedAmount: "0.00", tipAmount: "0.50" },
    });
    expect(await plainRefund(saleId, tenderId, "0.00", "1.50")).toMatchObject({
      status: 200,
      json: { state: "completed", tipAmount: "1.50" },
    });
    await refusedWithNothingWritten(
      saleId,
      tenderId,
      "0.00",
      {
        code: "tender.refund_exceeds_payment",
        params: { tenderId, applied: "10.00", tip: "0.00" },
      },
      "0.01",
    );
  });
});
