import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  recordCorrection,
  recordReissue,
  recordReplacement,
  recordSale,
  recordVoid,
  type RecordCorrectionInput,
  type RecordSaleInput,
} from "@waitron/core";
import {
  billAdvances,
  billPayments,
  returnedSaleBills,
  taxpayer,
  withTransaction,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, loginWithPin } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { deviceOrigin, seriesId, workingOrderId, type SaleId } from "@waitron/shared";
import { createFakeAeat } from "@waitron/verifactu/testing";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import {
  coffeesOff,
  refusedByAeat,
  saleInput,
  seedOtherSeries,
  staticResolver,
  steadyClock,
  twoCoffees,
} from "../test/write-path-fixtures.js";
import { VerifactuBackend } from "./backend.js";
import { recordIn, referenceOf } from "./bill-reference.js";
import { drain } from "./drain.js";
import { seedNode, type SeededNode } from "./testing/seed.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });

const BILL = "0199c2a4-11aa-7b1c-9d2e-3f4a5b6c7d8e";
const ON_BILL = "/b1c-9d2e-3f4a5b6c7d8e";
const OTHER_BILL = "0199c2a4-22bb-7a0f-8c3d-0a1b2c3d4e5f";
const ON_OTHER_BILL = "/a0f-8c3d-0a1b2c3d4e5f";
const AEAT_NOW = new Date("2026-03-01T18:00:00Z");
const SOLD_AT = steadyClock.now().instant;

let aeat: ReturnType<typeof createFakeAeat>;
let backend: VerifactuBackend;
let node: SeededNode;
let personId: string;
let sessionId: string;
let passes: number;
let series: Awaited<ReturnType<typeof seedOtherSeries>>;

const write = <T>(work: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, work);

beforeEach(async () => {
  aeat = createFakeAeat({ serverNow: AEAT_NOW });
  passes = 0;
  node = await seedNode(suite.db);
  backend = new VerifactuBackend({
    db: suite.db,
    clock: steadyClock,
    deploymentEnvironment: "production",
  });
  series = await seedOtherSeries(suite.db, node.nodeId);
  await suite.db.update(taxpayer).set({ taxpayerDomicile: "8 Tax Street, 28001 Madrid" });
  const [person] = await seedPersons(suite.db, {
    displayName: "Administrator",
    role: "admin",
    pinHash: hashPin("2468"),
  });
  personId = person!.id;
  const { deviceId } = node;
  sessionId = (await write((tx) => loginWithPin(tx, { deviceId, personId, pin: "2468" }))).id;
  await seedWorkingOrder(suite.db, { id: BILL, nodeId: node.nodeId, status: "placed" });
  await seedWorkingOrder(suite.db, { id: OTHER_BILL, nodeId: node.nodeId, status: "open" });
});

const issuer = () => ({
  origin: deviceOrigin(node.deviceId),
  nodeId: node.nodeId,
  operationDescription: "Food and drink",
  clock: steadyClock,
});

async function sell(overrides: Partial<RecordSaleInput> = {}): Promise<SaleId> {
  const input = saleInput({
    ...issuer(),
    seriesId: seriesId(node.seriesId),
    ...twoCoffees(SOLD_AT),
    ...overrides,
  });
  return (await write((tx) => recordSale(tx, backend, input))).saleId;
}

const sellOnBill = () => sell({ workingOrderId: workingOrderId(BILL) });

async function correct(
  correctsSaleId: SaleId,
  overrides: Partial<RecordCorrectionInput> = {},
): Promise<SaleId> {
  const input: RecordCorrectionInput = {
    ...issuer(),
    seriesId: series.R,
    ...(await coffeesOff(suite.db, correctsSaleId, 1)),
    authz: { sessionId },
    ...overrides,
  };
  return (await write((tx) => recordCorrection(tx, backend, input))).saleId;
}

const replace = async (correctsSaleId: SaleId): Promise<SaleId> => {
  const input = { ...issuer(), seriesId: series.R, correctsSaleId, authz: { sessionId } };
  return (await write((tx) => recordReplacement(tx, backend, input))).saleId;
};

/** A payment on BILL that `receipt` was issued for, as a guest's own receipt. */
async function payOnBill(receipt: SaleId): Promise<void> {
  const [payment] = await suite.db
    .insert(billPayments)
    .values({
      workingOrderId: BILL,
      submissionId: "own-receipt",
      fingerprint: "own-receipt",
      kind: "contribution",
      method: "cash",
      applied: 1210,
      tendered: 1210,
      state: "received",
      receivedAt: SOLD_AT.toISOString(),
      requestedBy: personId,
      source: "device",
      deviceId: node.deviceId,
    })
    .returning({ id: billPayments.id });
  await suite.db
    .insert(billAdvances)
    .values({ workingOrderId: BILL, advanceSaleId: receipt, billPaymentId: payment!.id });
}

/** Sends everything waiting, and answers each of the sale's records with what the reference AEAT
 * stores for it adds to the record's id, and the state it ended in here. */
async function filed(saleId: SaleId) {
  passes += 1;
  const now = new Date(AEAT_NOW.getTime() + passes * 300_000);
  const deps = {
    db: suite.db,
    resolveClient: staticResolver(aeat.client()),
    environment: "production" as const,
    skipRetryMs: 300_000,
  };
  await drain(deps, now);
  const references = aeat.stored().map(({ refExterna }) => refExterna);
  const records = suite.db.all<{ id: string; kind: string; state: string }>(sql`
    select r.id, r.tipo_registro as kind, e.estado as state from verifactu_records r
      join verifactu_submissions e on e.registro_id = r.id
      where r.sale_id = ${saleId} order by r.secuencia`);
  return records.map(({ id, kind, state }) => ({
    kind,
    state,
    added: references.find((reference) => reference?.startsWith(id))?.slice(id.length),
  }));
}

const accepted = (added: string) => [{ kind: "alta", state: "aceptado", added }];

describe("the reference a record is sent with", () => {
  it("is the record's id and the random rest of the bill's, in the 60 characters AEAT takes", () => {
    const record = "0199c2a4-33cc-7d4e-a5f6-112233445566";
    expect(referenceOf(record, BILL)).toBe(
      "0199c2a4-33cc-7d4e-a5f6-112233445566/b1c-9d2e-3f4a5b6c7d8e",
    );
    expect(referenceOf(record, BILL).length).toBeLessThanOrEqual(60);
    expect(referenceOf(record, null)).toBe(record);
    expect(recordIn(referenceOf(record, BILL))).toBe(record);
    expect(recordIn(record)).toBe(record);
    expect(recordIn(undefined)).toBeUndefined();
  });

  it("names the bill of a receipt, and of its correction", async () => {
    const receipt = await sellOnBill();
    const correction = await correct(receipt);
    expect(await filed(receipt)).toEqual(accepted(ON_BILL));
    expect(await filed(correction)).toEqual(accepted(ON_BILL));
  });

  it("names the receipt's bill for its replacement and a correction of that", async () => {
    const receipt = await sellOnBill();
    await refusedByAeat(suite.db, receipt);
    const replacement = await replace(receipt);
    const correction = await correct(replacement);
    expect(
      suite.db.all(sql`select corrects_sale_id as corrects from sales where id = ${correction}`),
    ).toEqual([{ corrects: replacement }]);
    expect(await filed(replacement)).toEqual(accepted(ON_BILL));
    expect(await filed(correction)).toEqual(accepted(ON_BILL));
  });

  it("names the receipt's bill for a correction issued again", async () => {
    const receipt = await sellOnBill();
    const first = await correct(receipt);
    await filed(receipt);
    await refusedByAeat(suite.db, first);
    const again = await correct(receipt, { repeats: first, total: "0.00", lines: [] });
    expect(await filed(again)).toEqual(accepted(ON_BILL));
  });

  it("names the receipt's bill for the credit and the full invoice made from it", async () => {
    const receipt = await sellOnBill();
    const { creditSaleId, invoiceSaleId } = await write((tx) =>
      recordReissue(tx, backend, {
        ...issuer(),
        receiptSaleId: receipt,
        receiptSeriesId: seriesId(node.seriesId),
        fullSeriesId: series.F,
        counterparty: { taxId: "B12345674", legalName: "Customer SL", countryCode: "ES" },
        recipientAddress: "2 Main Street, 28013 Madrid, Spain",
        operatorId: personId,
        locale: "en",
        invoiceLocales: ["en"],
      }),
    );
    expect(await filed(creditSaleId)).toEqual(accepted(ON_BILL));
    expect(await filed(invoiceSaleId)).toEqual(accepted(ON_BILL));
  });

  it("names the receipt's bill for its cancellation", async () => {
    const receipt = await sellOnBill();
    await filed(receipt);
    await write((tx) =>
      recordVoid(tx, backend, receipt, "Nothing was served", { sessionId }, node.nodeId),
    );
    expect((await filed(receipt))[1]).toEqual({
      kind: "anulacion",
      state: "aceptado",
      added: ON_BILL,
    });
  });

  it("names the bill of a receipt another box sent back for its correction", async () => {
    const receipt = await sell();
    await suite.db.insert(returnedSaleBills).values({ saleId: receipt, workingOrderId: BILL });
    expect(await filed(await correct(receipt))).toEqual(accepted(ON_BILL));
  });

  it("names the bill a guest's own payment is on as each record is sent", async () => {
    const receipt = await sell();
    await payOnBill(receipt);
    expect(await filed(receipt)).toEqual(accepted(ON_BILL));
    // A split after printing: the payment moves to the bill opened in place of its own.
    await suite.db
      .update(workingOrders)
      .set({ reopenedFrom: BILL })
      .where(eq(workingOrders.id, OTHER_BILL));
    await suite.db
      .update(workingOrders)
      .set({ status: "abandoned" })
      .where(eq(workingOrders.id, BILL));
    await suite.db.update(billPayments).set({ workingOrderId: OTHER_BILL });
    expect(await filed(await correct(receipt))).toEqual(accepted(ON_OTHER_BILL));
  });

  it("is the record's id alone for a sale with no bill", async () => {
    expect(await filed(await sell())).toEqual(accepted(""));
  });
});
