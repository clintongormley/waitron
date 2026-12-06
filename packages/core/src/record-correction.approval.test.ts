import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import {
  CORE_MIGRATIONS,
  invoiceCorrections,
  invoiceSeries,
  dashboardSessions,
  saleLines,
  sales,
  tillSessions,
  withTransaction,
  withFoldedPersonChanges,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, persons } from "@waitron/identity";
import { FakeFiscalBackend } from "@waitron/fiscal/src/testing/fake-backend.js";
import { decimal, deviceOrigin, type SaleId } from "@waitron/shared";
import { seedBareSale, seedCorrectiveSeries, seedTaxpayer } from "../test/fixtures.js";
import { recordCorrection, type RecordCorrectionInput } from "./record-correction.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  setup: (db) => FakeFiscalBackend.install(db),
});
let approverId: string;
let requesterId: string;
let otherSaleId: SaleId;
let nodeId: string;
let deviceId: string;
let input: Omit<RecordCorrectionInput, "authz">;
let seed: Awaited<ReturnType<typeof seedTaxpayer>>;
let backend: FakeFiscalBackend;
beforeEach(async () => {
  backend = new FakeFiscalBackend(suite.db);
  seed = await seedTaxpayer(suite.db);
  nodeId = seed.nodeId;
  deviceId = seed.deviceId;
  // 65.00 at 21%, so a restatement of it adds up.
  const originalId = await seedBareSale(suite.db, seed, {
    vatBreakdown: [{ rate: "21.00", base: "53.72", tax: "11.28" }],
  });
  otherSaleId = await seedBareSale(suite.db, seed, { invoiceNumber: 2 });
  const seriesId = await seedCorrectiveSeries(suite.db, seed.nodeId);
  await withTransaction(suite.db, async (tx) => {
    await backend.registerNode(tx, seed.nodeId);
    await backend.recordSale(tx, {
      origin: deviceOrigin(seed.deviceId),
      nodeId: seed.nodeId,
      saleId: originalId,
      seriesId: seed.seriesId,
      seriesCode: "A",
      invoiceNumber: 1,
      issuedAt: new Date("2026-03-01T12:00:00Z"),
      offsetMinutes: 0,
      descriptionOfOperation: "Food and drink",
      total: decimal("65.00"),
      vatBreakdown: [],
      counterparty: null,
    });
    const [person] = await seedPersons(tx, {
      displayName: "Approving manager",
      role: "manager",
      pinHash: hashPin("2468"),
    });
    approverId = person!.id;
    const [requester] = await seedPersons(tx, {
      displayName: "Requesting staff member",
      role: "staff",
      pinHash: hashPin("1357"),
    });
    requesterId = requester!.id;
  });
  input = {
    origin: deviceOrigin(seed.deviceId),
    operationDescription: "Correct an invoice item",
    nodeId: seed.nodeId,
    seriesId,
    correctsSaleId: originalId,
    total: "-6.05",
    lines: [
      {
        lineNo: 1,
        name: "Coffee",
        descriptions: { "es-ES": "Coffee" },
        quantity: "-1",
        unitPrice: "5.00",
        vatRate: "21.00",
        lineTotal: "-5.00",
      },
    ],
    clock: {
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
    },
  };
});
async function openCorrection(values: { originalSaleId?: SaleId; gross?: number } = {}) {
  const [row] = await suite.db
    .insert(invoiceCorrections)
    .values({
      originalSaleId: values.originalSaleId ?? input.correctsSaleId,
      submissionId: crypto.randomUUID(),
      fingerprint: "fingerprint",
      gross: values.gross ?? 605,
      reason: "Wrong item",
      requestedBy: requesterId,
      authorizedBy: approverId,
      viaOverride: false,
      source: "device",
      deviceId,
      nodeId,
      state: "open",
    })
    .returning({ id: invoiceCorrections.id });
  return row!.id;
}
function apply(invoiceCorrectionId: string) {
  return withTransaction(suite.db, (tx) =>
    recordCorrection(tx, backend, { ...input, authz: { invoiceCorrectionId } }),
  );
}
async function snapshot() {
  return {
    sales: await suite.db.select().from(sales),
    series: await suite.db.select().from(invoiceSeries),
  };
}
async function expectRefused(invoiceCorrectionId: string, refusal: object) {
  const before = await snapshot();
  await expect(apply(invoiceCorrectionId)).rejects.toMatchObject(refusal);
  expect(await snapshot()).toEqual(before);
}
function approvalInvalid(invoiceCorrectionId: string, reason: string) {
  return {
    code: "sale.correction_approval_invalid",
    params: { invoiceCorrectionId, reason },
  };
}

it("files on an open correction's approval with no session, recording its approver", async () => {
  const correctionId = await openCorrection();
  expect(await suite.db.select().from(tillSessions)).toEqual([]);
  expect(await suite.db.select().from(dashboardSessions)).toEqual([]);
  const result = await apply(correctionId);
  const [row] = await suite.db.select().from(sales).where(eq(sales.id, result.saleId));
  expect(approverId).not.toBe(requesterId);
  expect(row).toMatchObject({
    authorizedBy: approverId,
    correctsSaleId: input.correctsSaleId,
    total: -605,
    invoiceNumber: 1,
  });
});
it("files an approval opened on a replaced invoice's bill against its replacement", async () => {
  const replacementId = await seedBareSale(suite.db, seed, {
    invoiceNumber: 3,
    correctsSaleId: input.correctsSaleId,
    replacesOriginal: true,
    vatBreakdown: [{ rate: "21.00", base: "53.72", tax: "11.28" }],
  });
  await withTransaction(suite.db, (tx) =>
    backend.recordCorrection(
      tx,
      {
        origin: deviceOrigin(seed.deviceId),
        nodeId: seed.nodeId,
        saleId: replacementId,
        seriesId: seed.seriesId,
        seriesCode: "A",
        invoiceNumber: 3,
        issuedAt: new Date("2026-03-01T12:30:00Z"),
        offsetMinutes: 0,
        descriptionOfOperation: "Food and drink",
        total: decimal("65.00"),
        vatBreakdown: [],
        counterparty: null,
      },
      { correctsSaleId: input.correctsSaleId, reason: "other", replaces: true },
    ),
  );
  const result = await apply(await openCorrection());
  const [row] = await suite.db.select().from(sales).where(eq(sales.id, result.saleId));
  expect(row).toMatchObject({ authorizedBy: approverId, correctsSaleId: replacementId });
});
it("refuses a correction row of another sale", async () => {
  const correctionId = await openCorrection({ originalSaleId: otherSaleId });
  await expectRefused(correctionId, approvalInvalid(correctionId, "other_sale"));
});
/** Gives the other sale a line taking the corrected sale off as an advance, of `gross` cents. */
async function takeOffOnOtherSale(gross: number) {
  await suite.db.insert(saleLines).values({
    saleId: otherSaleId,
    lineNo: 1,
    name: "Payment on account",
    descriptions: { "es-ES": "Payment on account" },
    quantity: 1000,
    unitPrice: -Math.round(gross / 1.21),
    vatRate: 2100,
    lineTotal: -Math.round(gross / 1.21),
    lineGross: -gross,
    advanceRole: "deduction",
    deductsSaleId: input.correctsSaleId,
  });
}
it("approves crediting an advance the correction's invoice takes off, up to its deduction line", async () => {
  await takeOffOnOtherSale(605);
  const correctionId = await openCorrection({ originalSaleId: otherSaleId, gross: 100 });

  const result = await apply(correctionId);

  expect((await suite.db.select().from(sales).where(eq(sales.id, result.saleId)))[0]).toMatchObject(
    { authorizedBy: approverId, correctsSaleId: input.correctsSaleId, total: -605 },
  );
});
it("refuses crediting an advance the correction's invoice takes off for more than its deduction line", async () => {
  await takeOffOnOtherSale(604);
  const correctionId = await openCorrection({ originalSaleId: otherSaleId });
  await expectRefused(correctionId, approvalInvalid(correctionId, "over_amount"));
});
it("refuses an amount over the correction's gross", async () => {
  const correctionId = await openCorrection({ gross: 604 });
  await expectRefused(correctionId, approvalInvalid(correctionId, "over_amount"));
  await suite.db
    .update(invoiceCorrections)
    .set({
      state: "discarded",
      endedAt: new Date("2026-03-01T12:30:00Z").toISOString(),
      endedBy: approverId,
    })
    .where(eq(invoiceCorrections.id, correctionId));
  const exact = await openCorrection({ gross: 605 });
  const result = await apply(exact);
  expect((await suite.db.select().from(sales).where(eq(sales.id, result.saleId)))[0]).toMatchObject(
    { authorizedBy: approverId, total: -605 },
  );
});
it("refuses a correction that is not open", async () => {
  const correctionId = await openCorrection();
  await suite.db
    .update(invoiceCorrections)
    .set({
      state: "filed",
      correctiveSaleId: otherSaleId,
      endedAt: new Date("2026-03-01T12:30:00Z").toISOString(),
    })
    .where(eq(invoiceCorrections.id, correctionId));
  await expectRefused(correctionId, approvalInvalid(correctionId, "not_open"));
});
it("refuses an unknown id", async () => {
  const unknown = crypto.randomUUID();
  await expectRefused(unknown, approvalInvalid(unknown, "not_found"));
});
it("refuses an approver who no longer holds sale.rectify", async () => {
  const correctionId = await openCorrection();
  await setBuiltInRoleForTest(suite.db, approverId, "staff");
  await expectRefused(correctionId, { code: "authorization.not_permitted" });
});
it("refuses a suspended approver", async () => {
  const correctionId = await openCorrection();
  await suite.db
    .update(persons)
    .set(withFoldedPersonChanges({ status: "suspended" }))
    .where(eq(persons.id, approverId));
  await expectRefused(correctionId, { code: "authorization.not_permitted" });
});
