import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { testTradingAdmission } from "./trading-admission.js";
import { placeOrder } from "./order-writer-fixture.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { and, eq } from "drizzle-orm";
import { devices, floorZones, invoiceSeries, saleLines, sales } from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import { recordCorrection, recordSale, recordVoid } from "@waitron/core";
import { loginWithPin, startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import {
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  type HardwareUnit,
  type SaleOrigin,
} from "@waitron/shared";
import { setProfileServiceAccess } from "@waitron/venue-service";
import type { Logger } from "../logger.js";
import { ALL_MODULES, enabledCustomerBookings } from "../modules.js";
import { mountOrdersApi } from "../orders-api.js";
import { SESSION_COOKIE } from "../till-session.js";
import { parkOrder } from "../working-order-open.js";
import {
  cashPayment,
  inTx,
  provisionBillVenue,
  seatedWith,
  send,
  type Answer,
  type BillVenue,
} from "./bill-venue.js";
import { offerProducts } from "./zone-offers.js";
import { issueOrderInvoice } from "./issue-order.js";
import { fixturePinHash } from "./known-secret-hashes.js";
import { openAnotherBill, revisionOf } from "./split-after-print-fixture.js";

/** {@link provisionBillVenue} with a supervisor, the Orders routes, and a ticket-then-pay counter. */
export interface OrderVenue extends BillVenue {
  printerId: string;
  counterZone: string;
  supervisorId: string;
  /** The supervisor's till session on the first till's device. */
  supervisorTill: string;
  /** The supervisor's dashboard session: holds `report.view`. */
  supervisorDashboard: string;
  /** The staff operator Anna's dashboard session: sees unfinished bills and today's finished bills. */
  staffDashboard: string;
  /** The administrator's dashboard session. */
  adminDashboard: string;
  orders: Hono;
}

const quiet: Logger = () => {};

/** Lets the first till's profile, which the second till shares, work in the counter's zone only. */
export const onlyCounter = (venue: OrderVenue) =>
  inTx(venue, async (tx) => {
    const [device] = await tx
      .select({ profile: devices.deviceProfileId })
      .from(devices)
      .where(eq(devices.id, venue.deviceId));
    const [zone] = await tx.select().from(floorZones).where(eq(floorZones.id, venue.counterZone));
    await setProfileServiceAccess(tx, device!.profile, {
      departmentId: zone!.departmentId,
      allowedZoneIds: [venue.counterZone],
      startingZoneId: venue.counterZone,
    });
  });

export async function provisionOrderVenue(
  db: Database,
  options: Parameters<typeof provisionBillVenue>[1] = {},
): Promise<OrderVenue> {
  const venue = await provisionBillVenue(db, options);
  const [assigned] = await db
    .select({ id: devices.receiptPrinterId })
    .from(devices)
    .where(eq(devices.id, venue.deviceId));
  const counterZone = (
    await inTx(venue, (tx) =>
      offerProducts(tx, {
        zone: "counter",
        orderStart: "counter",
        paidWhen: "ticket_then_pay",
      }),
    )
  ).zoneId;
  const made = await inTx(venue, async (tx) => {
    const [person] = await seedPersons(tx, {
      displayName: "Sophia",
      pinHash: fixturePinHash("7777"),
      role: "supervisor",
    });
    const till = await loginWithPin(tx, {
      deviceId: venue.deviceId,
      personId: person!.id,
      pin: "7777",
    });
    const dashboard = await startManagementSession(tx, {
      method: "password",
      personId: person!.id,
    });
    const staff = await startManagementSession(tx, {
      method: "password",
      personId: venue.operatorId,
    });
    const admin = await startManagementSession(tx, { method: "password", personId: venue.adminId });
    return {
      supervisorId: person!.id,
      till: till.token,
      dashboard: dashboard.token,
      staff: staff.token,
      admin: admin.token,
    };
  });
  const device = venue.cookie.split("; ").slice(1);
  return {
    ...venue,
    printerId: assigned!.id!,
    counterZone,
    supervisorId: made.supervisorId,
    supervisorTill: [`${SESSION_COOKIE}=${made.till}`, ...device].join("; "),
    supervisorDashboard: `${MANAGEMENT_COOKIE}=${made.dashboard}`,
    staffDashboard: `${MANAGEMENT_COOKIE}=${made.staff}`,
    adminDashboard: `${MANAGEMENT_COOKIE}=${made.admin}`,
    orders: ordersFor(venue),
  };
}

export function ordersFor(venue: BillVenue) {
  const orders = new Hono();
  mountOrdersApi(
    orders,
    {
      db: venue.db,
      backend: venue.backend,
      cfg: { nodeId: venue.cfg.nodeId },
      tradingContext: venue.cfg,
      money: {
        admission: testTradingAdmission(),
        clock: venue.clock,
        refundProviderFor: (name) => venue.pool.get(name),
        invoiceEmailAvailable: () => Promise.resolve(false),
      },
      invoiceEmailAvailable: () => Promise.resolve(false),
      customerBookings: enabledCustomerBookings(ALL_MODULES),
    },
    quiet,
  );
  return orders;
}

/** A sent counter bill with a real unpaid invoice. */
export async function placedIssuedBill(venue: OrderVenue, ...names: string[]): Promise<string> {
  const id = randomUUID();
  const deps = { db: venue.db, backend: venue.backend, clock: venue.clock };
  await parkOrder(deps, venue.cfg, {
    id,
    lines: names.map((name) => ({ menuItemId: venue.offerFor(name), quantity: "1" })),
    zoneId: venue.counterZone,
    operatorId: venue.operatorId,
  });
  await placeOrder({ ...deps, admission: testTradingAdmission() }, venue.cfg, id, venue.operatorId);
  await issueOrderInvoice(
    { ...deps, admission: testTradingAdmission() },
    venue.cfg,
    id,
    venue.operatorId,
  );
  return id;
}

/** An open counter bill of the named dishes, never sent, its lines credited to Anna. */
export function parked(venue: OrderVenue, ...names: string[]): Promise<string> {
  return parkedBy(venue, venue.operatorId, ...names);
}

/** {@link parked}, its lines credited to `operatorId`. */
export async function parkedBy(
  venue: OrderVenue,
  operatorId: string,
  ...names: string[]
): Promise<string> {
  const id = randomUUID();
  await parkOrder({ db: venue.db }, venue.cfg, {
    id,
    lines: names.map((name) => ({ menuItemId: venue.offerFor(name), quantity: "1" })),
    zoneId: venue.counterZone,
    operatorId,
  });
  return id;
}

/** A party seated with the named dishes that then left without paying. */
export async function departed(venue: OrderVenue, ...names: string[]) {
  const party = await seatedWith(venue, ...names);
  return leaveUnpaid(venue, party);
}

/** {@link departed}, its table still open with another bill. */
export async function departedTableOpen(venue: OrderVenue, ...names: string[]) {
  const party = await seatedWith(venue, ...names);
  await openAnotherBill(venue, party.partyId);
  return leaveUnpaid(venue, { ...party, revision: revisionOf(venue, party.partyId) });
}

async function leaveUnpaid<P extends { partyId: string; tabId: string; revision: number }>(
  venue: OrderVenue,
  party: P,
): Promise<P> {
  const answer = await send(
    venue.app,
    venue.supervisorTill,
    "POST",
    `/api/parties/${party.partyId}/unpaid-departure`,
    {
      billId: party.tabId,
      expectedPartyRevision: party.revision,
      reason: "Se marcharon sin pagar",
    },
  );
  if (answer.status !== 200) throw new Error(`departed: answered ${answer.status}`);
  return party;
}

export function collect(venue: OrderVenue, billId: string, tendered: string): Promise<Answer> {
  return cashPayment(venue, venue.cookie, billId, tendered);
}

async function invoiceOf(venue: BillVenue, billId: string): Promise<string> {
  const [sale] = await inTx(venue, (tx) =>
    tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, billId)),
  );
  return sale!.id;
}

function adminSession(venue: BillVenue, tx: Transaction) {
  return loginWithPin(tx, { deviceId: venue.deviceId, personId: venue.adminId, pin: "1234" });
}

/** A corrective of `base` at 10% totalling `total` against the bill's invoice, through `recordCorrection`. */
export function credit(venue: BillVenue, billId: string, base: string, total: string) {
  return correctInvoice(venue, billId, "-1", base, total);
}

/** A corrective raising the bill's invoice by `base` at 10%, totalling `total`, through
 * `recordCorrection`. With `onDish` it raises the bill's one dish above its price, which is filed
 * by differences and not as a restatement. */
export function charge(
  venue: BillVenue,
  billId: string,
  base: string,
  total: string,
  { onDish = false } = {},
) {
  return correctInvoice(venue, billId, "1", base, total, onDish);
}

async function correctInvoice(
  venue: BillVenue,
  billId: string,
  quantity: "1" | "-1",
  base: string,
  total: string,
  onDish = false,
): Promise<void> {
  const name = quantity === "-1" ? "Descuento" : "Surcharge";
  const saleId = await invoiceOf(venue, billId);
  await inTx(venue, async (tx) => {
    const [series] = await tx
      .select({ id: invoiceSeries.id })
      .from(invoiceSeries)
      .where(
        and(eq(invoiceSeries.nodeId, venue.cfg.nodeId), eq(invoiceSeries.purpose, "corrective")),
      );
    const [dish] = onDish
      ? await tx.select({ id: saleLines.id }).from(saleLines).where(eq(saleLines.saleId, saleId))
      : [];
    const session = await adminSession(venue, tx);
    await recordCorrection(tx, venue.backend, {
      operationDescription: "Restaurante",
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      seriesId: brandSeriesId(series!.id),
      correctsSaleId: brandSaleId(saleId),
      total,
      lines: [
        {
          lineNo: 1,
          name,
          descriptions: { [venue.cfg.locale]: name },
          quantity,
          unitPrice: base,
          vatRate: "10.00",
          lineTotal: quantity === "-1" ? `-${base}` : base,
          ...(dish && { correctsLineId: dish.id }),
        },
      ],
      clock: venue.clock,
      authz: { sessionId: session.id },
    });
  });
}

/** Voids the bill's invoice through `recordVoid`, the only writer of `sale_voids`. */
export async function voidInvoice(venue: OrderVenue, billId: string): Promise<void> {
  const saleId = await invoiceOf(venue, billId);
  await inTx(venue, async (tx) => {
    const session = await adminSession(venue, tx);
    await recordVoid(
      tx,
      venue.backend,
      brandSaleId(saleId),
      "Payment error",
      { sessionId: session.id },
      venue.cfg.nodeId,
    );
  });
}

/** A cash contribution of `amount` taken on an open bill before its invoice, through the till's
 * bill-payment route (body as `contribute` in `apps/server/src/bill-payments-api.test.ts:377-387`). */
export async function contribute(venue: OrderVenue, billId: string, amount: string): Promise<void> {
  const answer = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/payments`,
    {
      submissionId: randomUUID(),
      kind: "contribution",
      amount,
      method: "cash",
      tendered: amount,
      applied: amount,
      tip: "0.00",
    },
  );
  if (answer.status !== 200) throw new Error(`contribute: answered ${answer.status}`);
}

/**
 * An invoice with no bill (`recordSale`, no `workingOrderId`):
 * `lineCount` lines of `quantity` at `unitPrice` and 21%, paid in cash, from the venue's own origin
 * unless `origin` names another. The VAT on `quantity` times `unitPrice` must be whole cents.
 */
export async function billlessSale(
  venue: BillVenue,
  {
    origin = venue.cfg.origin,
    operatorId = venue.operatorId,
    lineCount = 1,
    lineGross,
    unitPrice = "10.00",
    quantity = "1",
    unitName,
    hardwareUnit,
    receipt,
    paidBy = "cash",
  }: {
    origin?: SaleOrigin;
    operatorId?: string | null;
    lineCount?: number;
    lineGross?: string;
    unitPrice?: string;
    quantity?: string;
    unitName?: Record<string, string>;
    hardwareUnit?: HardwareUnit;
    receipt?: Parameters<typeof recordSale>[2]["receipt"];
    paidBy?: "cash" | "other";
  } = {},
): Promise<string> {
  // Identical lines merge on the ticket, so each of several lines is numbered.
  const name = (index: number) => (lineCount === 1 ? "Loose sale" : `Loose sale ${index + 1}`);
  const lineTotal = (Number(unitPrice) * Number(quantity)).toFixed(2);
  const total = ((lineCount * Math.round(Number(lineTotal) * 121)) / 100).toFixed(2);
  const { saleId } = await inTx(venue, (tx) =>
    recordSale(tx, venue.backend, {
      operationDescription: "Restaurante",
      origin,
      nodeId: venue.cfg.nodeId,
      seriesId: venue.seriesId,
      locale: venue.cfg.locale,
      invoiceLocales: [venue.cfg.locale],
      total,
      lines: Array.from({ length: lineCount }, (_, index) => ({
        lineNo: index + 1,
        name: name(index),
        descriptions: { [venue.cfg.locale]: name(index) },
        quantity,
        ...(unitName === undefined ? {} : { unitName }),
        ...(hardwareUnit === undefined ? {} : { hardwareUnit }),
        unitPrice,
        vatRate: "21.00",
        lineTotal,
        ...(lineGross === undefined ? {} : { lineGross }),
      })),
      clock: venue.clock,
      settlement: {
        kind: "immediate",
        tenders: [{ method: paidBy, amount: total, tipAmount: "0.00", settledAt: new Date() }],
      },
      ...(operatorId === null ? {} : { operatorId }),
      ...(receipt && { receipt }),
    }),
  );
  return saleId;
}
