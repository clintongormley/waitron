import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { and, eq, sql } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import {
  CORE_MIGRATIONS,
  saleLines,
  sales,
  tillSessions,
  withTransaction,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDevice, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { hashPin, loginWithPin } from "@waitron/identity";
import { FakeFiscalBackend } from "@waitron/fiscal/src/testing/fake-backend.js";
import { deviceOrigin, workingOrderId, type SaleId } from "@waitron/shared";
import type { RecordSaleLine } from "./record-sale.js";
import { recordSale } from "./record-sale.js";
import { seedCorrectiveSeries, seedTaxpayer } from "../test/fixtures.js";
import { recordCorrection, type RecordCorrectionInput } from "./record-correction.js";
import { recordReplacement } from "./record-replacement.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  setup: (db) => FakeFiscalBackend.install(db),
});

const AT = "2026-03-01T11:00:00.000Z";
const clock: RecordCorrectionInput["clock"] = {
  now: () => ({
    instant: new Date("2026-03-01T13:00:00Z"),
    offsetMinutes: 60,
    confident: true,
    confidence: "anchored",
    anchorAgeSeconds: 0,
  }),
  anchor: () => {
    throw new Error("Unused clock anchor");
  },
  currentAnchor: () => null,
};
const LINES: RecordSaleLine[] = [
  {
    lineNo: 1,
    name: "Coffee",
    descriptions: { "es-ES": "Coffee" },
    quantity: "2",
    unitPrice: "5.00",
    vatRate: "21.00",
    lineTotal: "10.00",
  },
];

let backend: FakeFiscalBackend;
let seed: Awaited<ReturnType<typeof seedTaxpayer>>;
let correctiveSeriesId: Awaited<ReturnType<typeof seedCorrectiveSeries>>;
let printedBillId: string;
let ticketId: SaleId;
let staffId: string;
let staffSessionId: string;
let managerId: string;
let managerSessionId: string;

beforeEach(async () => {
  backend = new FakeFiscalBackend(suite.db);
  seed = await seedTaxpayer(suite.db);
  correctiveSeriesId = await seedCorrectiveSeries(suite.db, seed.nodeId);
  await withTransaction(suite.db, (tx) => backend.registerNode(tx, seed.nodeId));
  printedBillId = await bill("open");
  await suite.db.insert(workingOrderLines).values(
    ["Coffee", "Tea"].map((name, index) => ({
      workingOrderId: printedBillId,
      lineNo: index + 1,
      name,
      descriptions: { "es-ES": name, "ca-ES": name },
      quantity: 1000,
      unitPriceGross: 605,
      lineTotal: 605,
    })),
  );
  await suite.db
    .update(workingOrders)
    .set({ status: "placed" })
    .where(eq(workingOrders.id, printedBillId));
  ticketId = await issueTicket(printedBillId);
  const [staff] = await seedPersons(suite.db, {
    displayName: "Staff without sale.rectify",
    role: "staff",
    pinHash: hashPin("1357"),
  });
  staffId = staff!.id;
  staffSessionId = await openSession(staffId, "1357");
  const [manager] = await seedPersons(suite.db, {
    displayName: "Manager holding sale.rectify",
    role: "manager",
    pinHash: hashPin("2468"),
  });
  managerId = manager!.id;
  managerSessionId = await openSession(managerId, "2468");
});

async function openSession(personId: string, pin: string): Promise<string> {
  const { deviceId } = await seedDevice(suite.db, {});
  const session = await withTransaction(suite.db, (tx) =>
    loginWithPin(tx, { deviceId, personId, pin }),
  );
  return session.id;
}

async function bill(status: "open" | "placed"): Promise<string> {
  const row = await seedWorkingOrder(suite.db, {
    deviceId: null,
    nodeId: seed.nodeId,
    status,
    openedAt: AT,
  });
  return row.id;
}

async function issueTicket(billId: string): Promise<SaleId> {
  const { saleId } = await withTransaction(suite.db, (tx) =>
    recordSale(tx, backend, {
      operationDescription: "Food and drink",
      origin: deviceOrigin(seed.deviceId),
      nodeId: seed.nodeId,
      seriesId: seed.seriesId,
      workingOrderId: workingOrderId(billId),
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      total: "12.10",
      lines: LINES,
      settlement: { kind: "deferred" },
      clock,
    }),
  );
  return saleId;
}

/** Opens a bill reopened from `from` holding a copy of each of its dishes but the first `leaveOut`. */
async function reopen(from: string, leaveOut = 0): Promise<string> {
  const reopened = await bill("open");
  await suite.db.run(sql`update working_orders set reopened_from = ${from} where id = ${reopened}`);
  const dishes = await suite.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, from))
    .orderBy(workingOrderLines.lineNo);
  const copies = dishes
    .slice(leaveOut)
    .map((dish) => ({ ...dish, id: crypto.randomUUID(), workingOrderId: reopened }));
  if (copies.length > 0) await suite.db.insert(workingOrderLines).values(copies);
  return reopened;
}

async function wholeCredit(of: SaleId = ticketId): Promise<Omit<RecordCorrectionInput, "authz">> {
  const [line] = await suite.db
    .select({ id: saleLines.id })
    .from(saleLines)
    .where(eq(saleLines.saleId, of));
  return {
    origin: deviceOrigin(seed.deviceId),
    operationDescription: "Reopen bill",
    nodeId: seed.nodeId,
    seriesId: correctiveSeriesId,
    correctsSaleId: of,
    total: "-12.10",
    wholeInvoice: true,
    lines: [{ ...LINES[0]!, quantity: "-2", lineTotal: "-10.00", correctsLineId: line!.id }],
    clock,
  };
}

function apply(input: Omit<RecordCorrectionInput, "authz">, authz: RecordCorrectionInput["authz"]) {
  return withTransaction(suite.db, (tx) => recordCorrection(tx, backend, { ...input, authz }));
}

/** Reads `sales` inside the refused call's own transaction, before it rolls back, so a refusal
 * that came after a number was taken shows the corrective row it wrote. */
async function expectRefused(
  input: Omit<RecordCorrectionInput, "authz">,
  authz: RecordCorrectionInput["authz"],
  refusal: object,
) {
  const { error, before, after } = await withTransaction(suite.db, async (tx) => {
    const before = await tx.select().from(sales);
    const error = await recordCorrection(tx, backend, { ...input, authz }).then(
      () => undefined,
      (caught: unknown) => caught,
    );
    return { error, before, after: await tx.select().from(sales) };
  });
  expect(error).toMatchObject(refusal);
  expect(after).toEqual(before);
}

function reopenInvalid(reopenedBillId: string, reason: string, saleId: SaleId = ticketId) {
  return {
    code: "sale.correction_reopen_invalid",
    params: { saleId, reopenedBillId, reason },
  };
}

it("credits a bill's ticket whole for a person without sale.rectify when its reopened bill is open", async () => {
  const reopenedBillId = await reopen(printedBillId);
  await suite.db
    .update(workingOrders)
    .set({ status: "abandoned" })
    .where(eq(workingOrders.id, printedBillId));
  const result = await apply(await wholeCredit(), {
    reopenedBillId,
    tillSessionId: staffSessionId,
  });
  const [row] = await suite.db.select().from(sales).where(eq(sales.id, result.saleId));
  expect(row).toMatchObject({ authorizedBy: staffId, correctsSaleId: ticketId, total: -1210 });
});

/** A printed bill of a Coffee lowered to 5.00 from its 6.05 list price, and a Tea, reopened with
 * its Coffee's copy priced at `copyUnit` cents and unstamped. Answers the reopened bill and the
 * printed bill's ticket. */
async function reopenDiscountedCoffee(
  copyUnit: number,
): Promise<{ reopenedBillId: string; saleId: SaleId }> {
  const printed = await bill("open");
  await suite.db.insert(workingOrderLines).values(
    [
      { name: "Coffee", unitPriceGross: 500, lineTotal: 500, listUnitPriceGross: 605 },
      { name: "Tea", unitPriceGross: 605, lineTotal: 605 },
    ].map((line, index) => ({
      ...line,
      workingOrderId: printed,
      lineNo: index + 1,
      descriptions: { "es-ES": line.name, "ca-ES": line.name },
      quantity: 1000,
    })),
  );
  await suite.db
    .update(workingOrders)
    .set({ status: "placed" })
    .where(eq(workingOrders.id, printed));
  const saleId = await issueTicket(printed);
  const reopenedBillId = await reopen(printed);
  await suite.db
    .update(workingOrderLines)
    .set({ unitPriceGross: copyUnit, lineTotal: copyUnit, listUnitPriceGross: null })
    .where(
      and(
        eq(workingOrderLines.workingOrderId, reopenedBillId),
        eq(workingOrderLines.name, "Coffee"),
      ),
    );
  return { reopenedBillId, saleId };
}

it("credits a ticket whose discounted dish the reopened bill copies at its list price", async () => {
  const { reopenedBillId, saleId } = await reopenDiscountedCoffee(605);
  const result = await apply(await wholeCredit(saleId), {
    reopenedBillId,
    tillSessionId: staffSessionId,
  });
  const [row] = await suite.db.select().from(sales).where(eq(sales.id, result.saleId));
  expect(row).toMatchObject({ authorizedBy: staffId, correctsSaleId: saleId });
});

it("refuses when the reopened bill copies a discounted dish at neither its price nor its list price", async () => {
  const { reopenedBillId, saleId } = await reopenDiscountedCoffee(600);
  await expectRefused(
    await wholeCredit(saleId),
    { reopenedBillId, tillSessionId: staffSessionId },
    reopenInvalid(reopenedBillId, "dishes_missing", saleId),
  );
});

/** A printed bill of a Coffee given free from its 6.05 list price, and a Tea, the Coffee wholly
 * cancelled after its ticket listed it: taken off the bill when `removal` writes its cancel event,
 * or cancelled with its charge kept when none is written. Reopened with the Coffee's copy at 0.00
 * and unstamped. Answers the reopened bill and the printed bill's ticket. */
async function reopenCancelledCoffee(
  removal: boolean,
): Promise<{ reopenedBillId: string; saleId: SaleId }> {
  const printed = await bill("open");
  const [coffee] = await suite.db
    .insert(workingOrderLines)
    .values(
      [
        { name: "Coffee", unitPriceGross: 0, lineTotal: 0, listUnitPriceGross: 605 },
        { name: "Tea", unitPriceGross: 605, lineTotal: 605 },
      ].map((line, index) => ({
        ...line,
        workingOrderId: printed,
        lineNo: index + 1,
        descriptions: { "es-ES": line.name, "ca-ES": line.name },
        quantity: 1000,
      })),
    )
    .returning({ id: workingOrderLines.id });
  await suite.db.run(sql`insert into line_service_cancellations
    (line_id, quantity, cancelled_at, was_started, actor_id)
    values (${coffee!.id}, 1000, ${AT}, 0, ${staffId})`);
  if (removal)
    await suite.db.run(sql`insert into order_events (id, kind, at, line_id, from_order_id, detail)
      values (${crypto.randomUUID()}, 'dish.cancelled', ${AT}, ${coffee!.id}, ${printed},
        '{"voidedQuantity":1}')`);
  await suite.db
    .update(workingOrders)
    .set({ status: "placed" })
    .where(eq(workingOrders.id, printed));
  const saleId = await issueTicket(printed);
  await suite.db.run(sql`insert into sale_line_dishes (id, sale_line_id, dish_line_id)
    select ${crypto.randomUUID()}, id, ${coffee!.id} from sale_lines where sale_id = ${saleId}`);
  const reopenedBillId = await reopen(printed);
  await suite.db
    .update(workingOrderLines)
    .set({ listUnitPriceGross: null })
    .where(
      and(
        eq(workingOrderLines.workingOrderId, reopenedBillId),
        eq(workingOrderLines.name, "Coffee"),
      ),
    );
  return { reopenedBillId, saleId };
}

it("credits a ticket whose dish was taken off its bill, the reopened bill's copy charging nothing", async () => {
  const { reopenedBillId, saleId } = await reopenCancelledCoffee(true);
  const result = await apply(await wholeCredit(saleId), {
    reopenedBillId,
    tillSessionId: staffSessionId,
  });
  const [row] = await suite.db.select().from(sales).where(eq(sales.id, result.saleId));
  expect(row).toMatchObject({ authorizedBy: staffId, correctsSaleId: saleId });
});

it("refuses when the reopened bill copies at 0.00 a dish cancelled with its charge kept", async () => {
  const { reopenedBillId, saleId } = await reopenCancelledCoffee(false);
  await expectRefused(
    await wholeCredit(saleId),
    { reopenedBillId, tillSessionId: staffSessionId },
    reopenInvalid(reopenedBillId, "dishes_missing", saleId),
  );
});

it("refuses a partial correction", async () => {
  const reopenedBillId = await reopen(printedBillId);
  const whole = await wholeCredit();
  await expectRefused(
    {
      ...whole,
      wholeInvoice: false,
      total: "-6.05",
      lines: [{ ...whole.lines[0]!, quantity: "-1", lineTotal: "-5.00" }],
    },
    { reopenedBillId, tillSessionId: staffSessionId },
    reopenInvalid(reopenedBillId, "not_whole"),
  );
});

it("refuses when no open bill was reopened from the ticket's bill", async () => {
  const unlinked = await bill("open");
  await expectRefused(
    await wholeCredit(),
    { reopenedBillId: unlinked, tillSessionId: staffSessionId },
    reopenInvalid(unlinked, "no_reopened_bill"),
  );
  const unknown = crypto.randomUUID();
  await expectRefused(
    await wholeCredit(),
    { reopenedBillId: unknown, tillSessionId: staffSessionId },
    reopenInvalid(unknown, "no_reopened_bill"),
  );
});

it("refuses when the reopened bill holds no copy of the ticket's dishes", async () => {
  const empty = await reopen(printedBillId, 2);
  await expectRefused(
    await wholeCredit(),
    { reopenedBillId: empty, tillSessionId: staffSessionId },
    reopenInvalid(empty, "dishes_missing"),
  );
});

it("refuses when the reopened bill is missing one of the ticket's dishes", async () => {
  const reopenedBillId = await reopen(printedBillId, 1);
  await suite.db.insert(workingOrderLines).values({
    workingOrderId: reopenedBillId,
    lineNo: 3,
    name: "Tea",
    descriptions: { "es-ES": "Tea", "ca-ES": "Tea" },
    quantity: 1000,
    unitPriceGross: 605,
    lineTotal: 605,
  });
  await expectRefused(
    await wholeCredit(),
    { reopenedBillId, tillSessionId: staffSessionId },
    reopenInvalid(reopenedBillId, "dishes_missing"),
  );
});

it("refuses when the reopened bill names another bill", async () => {
  const otherPrinted = await bill("placed");
  await issueTicket(otherPrinted);
  const reopenedBillId = await reopen(otherPrinted);
  await expectRefused(
    await wholeCredit(),
    { reopenedBillId, tillSessionId: staffSessionId },
    reopenInvalid(reopenedBillId, "no_reopened_bill"),
  );
});

it("refuses when the reopened bill is no longer open", async () => {
  const reopenedBillId = await reopen(printedBillId);
  await suite.db
    .update(workingOrders)
    .set({ status: "placed" })
    .where(eq(workingOrders.id, reopenedBillId));
  await expectRefused(
    await wholeCredit(),
    { reopenedBillId, tillSessionId: staffSessionId },
    reopenInvalid(reopenedBillId, "no_reopened_bill"),
  );
});

it("refuses an ended session", async () => {
  const reopenedBillId = await reopen(printedBillId);
  await suite.db
    .update(tillSessions)
    .set({ endedAt: "2026-03-01T12:30:00.000Z" })
    .where(eq(tillSessions.id, staffSessionId));
  await expectRefused(
    await wholeCredit(),
    { reopenedBillId, tillSessionId: staffSessionId },
    { code: "session.not_open", params: { sessionId: staffSessionId } },
  );
});

it("the other kinds still need sale.rectify", async () => {
  await reopen(printedBillId);
  await expectRefused(
    await wholeCredit(),
    { sessionId: staffSessionId },
    { code: "authorization.not_permitted", params: { permission: "sale.rectify" } },
  );
});

it("credits a replaced ticket's replacement whole on the reopened bill's authority", async () => {
  const reopenedBillId = await reopen(printedBillId);
  const { saleId: replacementId } = await withTransaction(suite.db, (tx) =>
    recordReplacement(tx, backend, {
      origin: deviceOrigin(seed.deviceId),
      operationDescription: "Replacement",
      nodeId: seed.nodeId,
      seriesId: correctiveSeriesId,
      correctsSaleId: ticketId,
      authz: { sessionId: managerSessionId },
      clock,
    }),
  );
  const result = await apply(await wholeCredit(replacementId), {
    reopenedBillId,
    tillSessionId: staffSessionId,
  });
  const [row] = await suite.db.select().from(sales).where(eq(sales.id, result.saleId));
  expect(row).toMatchObject({ authorizedBy: staffId, correctsSaleId: replacementId });
});

it("refuses a credit of an earlier correction of the reopened bill's ticket", async () => {
  const reopenedBillId = await reopen(printedBillId);
  const whole = await wholeCredit();
  const { saleId: earlierId } = await withTransaction(suite.db, (tx) =>
    recordCorrection(tx, backend, {
      ...whole,
      wholeInvoice: false,
      total: "-6.05",
      lines: [{ ...whole.lines[0]!, quantity: "-1", lineTotal: "-5.00" }],
      authz: { sessionId: managerSessionId },
    }),
  );
  await expectRefused(
    { ...whole, correctsSaleId: earlierId },
    { reopenedBillId, tillSessionId: staffSessionId },
    reopenInvalid(reopenedBillId, "no_reopened_bill", earlierId),
  );
});

it("records the session's person even when the reopen kind also names a manager", async () => {
  const reopenedBillId = await reopen(printedBillId);
  const authz = {
    reopenedBillId,
    tillSessionId: staffSessionId,
    sessionId: managerSessionId,
    override: { personId: managerId, pin: "2468" },
    managementSessionId: crypto.randomUUID(),
  };
  const result = await apply(await wholeCredit(), authz);
  const [row] = await suite.db.select().from(sales).where(eq(sales.id, result.saleId));
  expect(row).toMatchObject({ authorizedBy: staffId, correctsSaleId: ticketId });
});
