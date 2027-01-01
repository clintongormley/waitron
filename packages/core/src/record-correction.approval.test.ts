import { authorizeAdvanceRefund } from "./correction-reopen.js";
import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  CORE_MIGRATIONS,
  collectionSchedule,
  billAdvances,
  billKeptTips,
  billPayments,
  invoiceCorrectionRefunds,
  invoiceCorrections,
  invoiceSeries,
  dashboardSessions,
  refunds,
  saleLines,
  sales,
  tenders,
  tillSessions,
  withTransaction,
  withFoldedPersonChanges,
} from "@waitron/db";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, persons } from "@waitron/identity";
import { FakeFiscalBackend } from "@waitron/fiscal/src/testing/fake-backend.js";
import { saleId as brandSaleId, decimal, deviceOrigin, type SaleId } from "@waitron/shared";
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
async function openCorrection(
  values: { originalSaleId?: SaleId; gross?: number; approver?: string; guest?: boolean } = {},
) {
  const [row] = await suite.db
    .insert(invoiceCorrections)
    .values({
      originalSaleId: values.originalSaleId ?? input.correctsSaleId,
      submissionId: crypto.randomUUID(),
      fingerprint: "fingerprint",
      gross: values.gross ?? 605,
      reason: "Wrong item",
      requestedBy: values.guest ? null : requesterId,
      authorizedBy: values.guest ? null : (values.approver ?? approverId),
      viaOverride: false,
      source: values.guest ? "customer" : "device",
      deviceId: values.guest ? null : deviceId,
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

it("cannot use a customer request as staff approval", async () => {
  await expectRefused(await openCorrection({ guest: true }), {
    code: "authorization.not_permitted",
  });
});

it("files only the matching refunded customer request without a staff approver", async () => {
  const db = suite.db;
  const origin = { source: "customer", deviceId: null } as const;
  const at = "2026-03-01T12:30:00.000Z";
  const { id: orderId } = await seedWorkingOrder(db);
  await db.insert(collectionSchedule).values({
    orderId,
    wantedAt: at,
    countedAt: at,
    prepareAt: at,
    cancelledAt: at,
    name: "Sam",
    email: "sam@example.org",
    language: "en",
  });
  const [base] = await db.select().from(sales).where(eq(sales.id, input.correctsSaleId));
  const saleId = brandSaleId(crypto.randomUUID());
  await db.insert(sales).values({
    ...base!,
    ...origin,
    id: saleId,
    invoiceNumber: 3,
    workingOrderId: orderId,
    total: 605,
    vatBreakdown: [{ rate: "21.00", base: "5.00", tax: "1.05" }],
  });
  await withTransaction(db, (tx) =>
    backend.recordSale(tx, {
      origin,
      nodeId: seed.nodeId,
      saleId,
      seriesId: seed.seriesId,
      seriesCode: "A",
      invoiceNumber: 3,
      issuedAt: new Date(base!.issuedAt),
      offsetMinutes: 0,
      descriptionOfOperation: "Food",
      total: decimal("6.05"),
      vatBreakdown: [],
      counterparty: null,
    }),
  );
  const [payment] = await db
    .insert(billPayments)
    .values({
      ...origin,
      workingOrderId: orderId,
      submissionId: crypto.randomUUID(),
      fingerprint: "online",
      kind: "contribution",
      method: "card",
      applied: 605,
      state: "received",
      receivedAt: at,
      receiptEmail: "sam@example.org",
    })
    .returning();
  const [card] = await db
    .insert(tenders)
    .values({
      saleId,
      method: "card",
      amount: 605,
      settledAt: at,
      billPaymentId: payment!.id,
    })
    .returning();
  const id = await openCorrection({ guest: true, originalSaleId: saleId });
  const file = (invoiceCorrectionId: string) =>
    withTransaction(db, (tx) =>
      recordCorrection(tx, backend, {
        ...input,
        origin,
        correctsSaleId: saleId,
        authz: { invoiceCorrectionId },
      }),
    );
  await expect(file(id)).rejects.toMatchObject({ code: "authorization.not_permitted" });
  const [refund] = await db
    .insert(refunds)
    .values({
      ...origin,
      nodeId,
      saleId,
      tenderId: card!.id,
      submissionId: crypto.randomUUID(),
      fingerprint: "full",
      appliedAmount: 605,
      reason: "Cancelled",
      method: "card",
      provider: "sumup",
      providerPaymentRef: "payment",
      state: "completed",
      createdAt: at,
      completedAt: at,
    })
    .returning();
  await db.insert(invoiceCorrectionRefunds).values({
    invoiceCorrectionId: id,
    tenderRefundId: refund!.id,
    requestId: crypto.randomUUID(),
  });
  const unrelated = await openCorrection({ guest: true });
  await expect(file(unrelated)).rejects.toMatchObject(approvalInvalid(unrelated, "other_sale"));
  const result = await file(id);
  const [row] = await db.select().from(sales).where(eq(sales.id, result.saleId));
  expect(row).toMatchObject({ ...origin, authorizedBy: null, correctsSaleId: saleId, total: -605 });
});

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
/**
 * The other sale takes `deducts` (the corrected sale unless given) off as an advance, by a deduction
 * line of `gross` cents (the advance's whole €65.00 unless given), and a correction is opened on it.
 * The correction's completed refunds take money from the ticket's own payment and, unless
 * `fromAdvance` is false, from `deducts`'s. Answers the correction's id and the deduction line's.
 */
async function backOutOnOtherSale({
  gross = 6500,
  fromAdvance = true,
  deducts = input.correctsSaleId,
}: { gross?: number; fromAdvance?: boolean; deducts?: SaleId } = {}) {
  const [line] = await suite.db
    .insert(saleLines)
    .values({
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
      deductsSaleId: deducts,
    })
    .returning({ id: saleLines.id });
  const correctionId = await openCorrection({ originalSaleId: otherSaleId, gross: 7000 });
  const paidFrom = fromAdvance ? [otherSaleId, deducts] : [otherSaleId];
  for (const saleId of paidFrom) {
    const [tender] = await suite.db
      .insert(tenders)
      .values({ saleId, method: "cash", amount: 6500, settledAt: "2026-03-01T12:00:00.000Z" })
      .returning({ id: tenders.id });
    const [refund] = await suite.db
      .insert(refunds)
      .values({
        saleId,
        tenderId: tender!.id,
        submissionId: crypto.randomUUID(),
        fingerprint: "refund",
        appliedAmount: 3500,
        reason: "Goodwill",
        authorizedBy: approverId,
        requestedBy: approverId,
        source: "operator_script",
        nodeId,
        method: "cash",
        state: "completed",
        completedAt: "2026-03-01T12:30:00.000Z",
      })
      .returning({ id: refunds.id });
    await suite.db.insert(invoiceCorrectionRefunds).values({
      invoiceCorrectionId: correctionId,
      tenderRefundId: refund!.id,
      requestId: crypto.randomUUID(),
    });
  }
  return { correctionId, deductionLineId: line!.id };
}
/** {@link apply}, crediting the corrected sale's whole €65.00 at 21%. */
function applyToZero(invoiceCorrectionId: string, excess = false) {
  const price = excess ? "53.73" : "53.72";
  return withTransaction(suite.db, (tx) =>
    recordCorrection(tx, backend, {
      ...input,
      total: excess ? "-65.01" : "-65.00",
      lines: [{ ...input.lines[0]!, unitPrice: price, lineTotal: `-${price}` }],
      authz: { invoiceCorrectionId },
    }),
  );
}
async function expectRefusedToZero(invoiceCorrectionId: string, reason: string) {
  const before = await snapshot();
  await expect(applyToZero(invoiceCorrectionId)).rejects.toMatchObject(
    approvalInvalid(invoiceCorrectionId, reason),
  );
  expect(await snapshot()).toEqual(before);
}
it("approves crediting to zero an advance the correction's invoice takes off and whose payment the correction gave money back from", async () => {
  const { correctionId } = await backOutOnOtherSale();

  const result = await applyToZero(correctionId);

  expect((await suite.db.select().from(sales).where(eq(sales.id, result.saleId)))[0]).toMatchObject(
    { authorizedBy: approverId, correctsSaleId: input.correctsSaleId, total: -6500 },
  );
});
it("accepts only the exact advance credit after a provider return", async () => {
  const { correctionId } = await backOutOnOtherSale({ fromAdvance: false });
  const saleId = input.correctsSaleId;
  const [paid] = await suite.db
    .insert(tenders)
    .values({ saleId, method: "card", amount: 6500, settledAt: AT })
    .returning();
  await refundToward(null, { saleId, tenderId: paid!.id }, 500, "completed", null);
  await expect(applyToZero(correctionId, true)).rejects.toMatchObject(
    approvalInvalid(correctionId, "not_to_zero"),
  );
  await expect(applyToZero(correctionId)).resolves.toHaveProperty("saleId");
});
it("refuses crediting an advance when the correction gave no money back from the advance's payment", async () => {
  const { correctionId } = await backOutOnOtherSale({ fromAdvance: false });
  await expectRefusedToZero(correctionId, "no_advance_refund");
});
it("refuses crediting an advance for less than it stands at", async () => {
  const { correctionId } = await backOutOnOtherSale();
  await expectRefused(correctionId, approvalInvalid(correctionId, "not_to_zero"));
});
it("refuses crediting an advance to zero when it no longer stands at its deduction line", async () => {
  const { correctionId } = await backOutOnOtherSale({ gross: 6000 });
  await expectRefusedToZero(correctionId, "not_to_zero");
});
it("refuses crediting an advance whose deduction line a corrective of the correction's invoice already reversed", async () => {
  const { correctionId, deductionLineId } = await backOutOnOtherSale();
  const corrective = await seedBareSale(suite.db, seed, {
    invoiceNumber: 4,
    correctsSaleId: otherSaleId,
    total: "65.00",
  });
  const reversal = {
    saleId: corrective,
    lineNo: 1,
    name: "Payment on account",
    descriptions: { "es-ES": "Payment on account" },
    quantity: -1000,
    unitPrice: -5372,
    vatRate: 2100,
    lineTotal: 5372,
    lineGross: 6500,
    advanceRole: "deduction",
    deductsSaleId: input.correctsSaleId,
    correctsLineId: deductionLineId,
  } as const;
  await suite.db.insert(saleLines).values(reversal);
  await expectRefusedToZero(correctionId, "backed_out");

  const [replacement] = await suite.db
    .insert(saleLines)
    .values({
      ...reversal,
      lineNo: 2,
      quantity: 1000,
      lineTotal: -5372,
      lineGross: -6500,
      correctsLineId: null,
    })
    .returning({ id: saleLines.id });
  await expectRefused(correctionId, approvalInvalid(correctionId, "not_to_zero"));
  const next = await seedBareSale(suite.db, seed, {
    invoiceNumber: 5,
    correctsSaleId: otherSaleId,
    total: "65.00",
  });
  await suite.db.insert(saleLines).values({
    ...reversal,
    saleId: next,
    correctsLineId: replacement!.id,
  });
  await expectRefusedToZero(correctionId, "backed_out");
});
it("refuses crediting to zero an advance the correction's invoice does not take off, though it takes off another whose payment the correction gave money back from", async () => {
  const takenOff = await seedBareSale(suite.db, seed, { invoiceNumber: 3 });
  const { correctionId } = await backOutOnOtherSale({ deducts: takenOff });
  const before = await snapshot();

  await expect(applyToZero(correctionId)).rejects.toMatchObject(
    approvalInvalid(correctionId, "other_sale"),
  );

  expect(await snapshot()).toEqual(before);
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

const AT = "2026-03-01T12:30:00.000Z";

/** A EUR 65.00 payment on the bill `workingOrderId`, or a new one, with its own receipt `saleId`:
 * cash, or a booking's, whose tender was stored before the bill payment existed and names none. */
async function payAdvance(saleId: SaleId, bill?: string, booking = false) {
  const origin = { source: "device" as const, deviceId };
  const workingOrderId =
    bill ??
    (await seedWorkingOrder(suite.db, { ...origin, nodeId, orderNumber: 1, status: "open" })).id;
  const [payment] = await suite.db
    .insert(billPayments)
    .values({
      ...origin,
      workingOrderId,
      submissionId: crypto.randomUUID(),
      fingerprint: "payment",
      kind: "contribution",
      method: booking ? "booking_advance" : "cash",
      applied: 6500,
      tendered: booking ? null : 6500,
      state: "received",
      receivedAt: AT,
      requestedBy: requesterId,
    })
    .returning();
  const billPaymentId = payment!.id;
  await suite.db
    .insert(billAdvances)
    .values({ workingOrderId, advanceSaleId: saleId, billPaymentId });
  const [tender] = await suite.db
    .insert(tenders)
    .values({
      saleId,
      method: booking ? "other" : "cash",
      amount: 6500,
      settledAt: AT,
      billPaymentId: booking ? null : billPaymentId,
    })
    .returning();
  return { saleId, workingOrderId, billPaymentId, tenderId: tender!.id };
}

/** A refund of `appliedAmount` cents on `paid`'s payment toward the correction `correctionId`. With
 * `late`, a card refund that arrived after it was counted as failed: it opened the correction, whose
 * submission id it takes, unless `late` is "joined", where the correction also holds the failed one. */
async function refundToward(
  correctionId: string | null,
  paid: { saleId: SaleId; tenderId: string },
  appliedAmount: number,
  state: "completed" | "pending" | "failed" = "completed",
  authorizedBy: string | null = requesterId,
  late?: string,
) {
  const card = { method: "card", provider: "sumup", providerPaymentRef: "payment" } as const;
  const original = crypto.randomUUID();
  const [opened] =
    late && late !== "joined"
      ? await suite.db
          .select()
          .from(invoiceCorrections)
          .where(eq(invoiceCorrections.id, correctionId!))
      : [];
  if (late)
    await suite.db.insert(refunds).values({
      id: original,
      ...card,
      saleId: paid.saleId,
      tenderId: paid.tenderId,
      submissionId: crypto.randomUUID(),
      fingerprint: "first",
      reason: "Overpaid",
      appliedAmount: late === "amount" ? appliedAmount - 1 : appliedAmount,
      authorizedBy: late === "approver" ? approverId : requesterId,
      requestedBy: requesterId,
      source: "device",
      deviceId,
      nodeId,
      state: late === "twice" ? "completed" : "failed",
      completedAt: late === "twice" ? AT : null,
      failedAt: late === "twice" ? null : AT,
    });
  const [refund] = await suite.db
    .insert(refunds)
    .values({
      saleId: paid.saleId,
      tenderId: paid.tenderId,
      submissionId: opened?.submissionId ?? crypto.randomUUID(),
      fingerprint: "refund",
      appliedAmount,
      reason: "Overpaid",
      authorizedBy,
      requestedBy: authorizedBy === null ? null : requesterId,
      source:
        correctionId === null ? "payment_check" : authorizedBy === null ? "customer" : "device",
      providerRefundRef: correctionId === null ? "found" : null,
      deviceId: authorizedBy === null ? null : deviceId,
      nodeId,
      method: authorizedBy === null ? "card" : "cash",
      provider: authorizedBy === null ? "sumup" : null,
      providerPaymentRef: authorizedBy === null ? "payment" : null,
      state,
      completedAt: state === "completed" ? AT : null,
      failedAt: state === "failed" ? AT : null,
      ...(late && {
        ...card,
        lateRefundOf: original,
        ...(late === "sale" && { saleId: otherSaleId }),
        providerRefundRef: late === "reference" ? null : original,
        providerStatus: late === "unconfirmed" ? null : ("completed" as const),
      }),
      ...(late === "cash" && { method: "cash" as const, provider: null, providerPaymentRef: null }),
    })
    .returning();
  if (correctionId === null) return;
  const both = late === "joined" || late === "twice";
  await suite.db.insert(invoiceCorrectionRefunds).values(
    [...(both ? [original] : []), refund!.id].map((tenderRefundId) => ({
      invoiceCorrectionId: correctionId,
      tenderRefundId,
      requestId: crypto.randomUUID(),
    })),
  );
}

const keepTip = (invoiceCorrectionId: string, billPaymentId: string, amount: number) =>
  suite.db
    .insert(billKeptTips)
    .values({ billPaymentId, amount, keptBy: requesterId, keptAt: AT, invoiceCorrectionId });

/** Asks to file `total` off the EUR 65.00 receipt on the approval of its refunds. */
const authorize = (advanceCorrectionId: string, billPaymentId: string, total: string) =>
  withTransaction(suite.db, (tx) =>
    authorizeAdvanceRefund(tx, { advanceCorrectionId, billPaymentId }, input.correctsSaleId, total),
  );

it.each([
  ["completed", 605, "staff"],
  ["completed", 605, "customer request"],
  ["completed", 605, "customer refund"],
  ["pending", 605, "staff"],
  ["completed", 604, "staff"],
] as const)(
  "checks the waiter’s €6.05 advance correction against the refund (%s, %i cents, %s)",
  async (state, appliedAmount, actor) => {
    const saleId = input.correctsSaleId;
    const paid = await payAdvance(saleId);
    const { billPaymentId } = paid;
    const id = await openCorrection({ approver: requesterId, guest: actor === "customer request" });
    await refundToward(
      id,
      paid,
      appliedAmount,
      state,
      actor === "customer refund" ? null : requesterId,
    );
    const file = (
      paymentId = billPaymentId,
      total = "-6.05",
      base = "5.00",
      correctsSaleId = saleId,
    ) =>
      withTransaction(suite.db, (tx) =>
        recordCorrection(tx, backend, {
          ...input,
          total,
          correctsSaleId,
          lines: [{ ...input.lines[0]!, unitPrice: base, lineTotal: "-" + base }],
          authz: { advanceCorrectionId: id, billPaymentId: paymentId },
        }),
      );
    if (actor !== "staff" || state === "pending" || appliedAmount !== 605) {
      await expect(file()).rejects.toMatchObject(approvalInvalid(id, "no_advance_refund"));
      return;
    }
    await expect(file(billPaymentId, "-6.05", "5.00", otherSaleId)).rejects.toMatchObject(
      approvalInvalid(id, "no_advance_refund"),
    );
    await expect(apply(id)).rejects.toMatchObject({ code: "authorization.not_permitted" });
    await expect(file(crypto.randomUUID())).rejects.toMatchObject(
      approvalInvalid(id, "no_advance_refund"),
    );
    await expect(file(billPaymentId, "-4.84", "4.00")).rejects.toMatchObject(
      approvalInvalid(id, "no_advance_refund"),
    );
    const corrective = await file();
    expect(
      await suite.db.select().from(sales).where(eq(sales.id, corrective.saleId)),
    ).toMatchObject([{ authorizedBy: requesterId, total: -605, correctsSaleId: saleId }]);
    await suite.db
      .update(invoiceCorrections)
      .set({ state: "filed", correctiveSaleId: corrective.saleId, endedAt: AT })
      .where(eq(invoiceCorrections.id, id));
    await expect(file()).rejects.toMatchObject(approvalInvalid(id, "not_open"));
  },
);

describe("an advance's correction whose money came back in parts", () => {
  /** Files EUR 6.05 off the advance on the approval of its refunds. */
  const fileFor = (advanceCorrectionId: string, billPaymentId: string) =>
    withTransaction(suite.db, (tx) =>
      recordCorrection(tx, backend, { ...input, authz: { advanceCorrectionId, billPaymentId } }),
    );

  it.each([
    ["all of it", 605],
    ["more than it first asked for", 300],
  ])("files their sum, %s, on the last refund's approval, a failed one aside", async (_, gross) => {
    const paid = await payAdvance(input.correctsSaleId);
    const id = await openCorrection({ approver: requesterId, gross });
    await refundToward(id, paid, 300);
    await refundToward(id, paid, 305, "completed", approverId);
    await refundToward(id, paid, 305, "failed");

    const { saleId } = await fileFor(id, paid.billPaymentId);

    expect(await suite.db.select().from(sales).where(eq(sales.id, saleId))).toMatchObject([
      { authorizedBy: approverId, total: -605, correctsSaleId: input.correctsSaleId },
    ]);
  });

  it("files a late card refund and the cash given after it as one sum", async () => {
    const paid = await payAdvance(input.correctsSaleId);
    const id = await openCorrection({ approver: requesterId, gross: 500 });
    await refundToward(id, paid, 500, "completed", requesterId, "late");
    await refundToward(id, paid, 105);

    const { saleId } = await fileFor(id, paid.billPaymentId);

    expect(await suite.db.select().from(sales).where(eq(sales.id, saleId))).toMatchObject([
      { authorizedBy: requesterId, total: -605, correctsSaleId: input.correctsSaleId },
    ]);
  });

  it.each([
    ["one still pending", [300, 305], "pending"],
    ["one still pending beside the whole sum completed", [605, 300], "pending"],
    ["a sum a cent short of the corrective", [300, 304], "completed"],
    ["the amount of one alone", [605, 100], "completed"],
    ["none completed", [], "completed"],
  ] as const)("refuses %s", async (_, amounts, last) => {
    const paid = await payAdvance(input.correctsSaleId);
    const id = await openCorrection({ approver: requesterId });
    for (const [index, amount] of amounts.entries())
      await refundToward(id, paid, amount, index === 1 ? last : "completed");

    await expect(fileFor(id, paid.billPaymentId)).rejects.toMatchObject(
      approvalInvalid(id, "no_advance_refund"),
    );
  });

  it("refuses a refund of the bill's other advance among them", async () => {
    const paid = await payAdvance(input.correctsSaleId);
    const other = await payAdvance(otherSaleId, paid.workingOrderId);
    const id = await openCorrection({ approver: requesterId, gross: 1000 });
    await refundToward(id, paid, 505);
    await refundToward(id, other, 100);

    for (const { billPaymentId } of [paid, other])
      await expect(fileFor(id, billPaymentId)).rejects.toMatchObject(
        approvalInvalid(id, "no_advance_refund"),
      );
  });

  it("files on the refund of a booking's payment, which only the bill's advance joins to it", async () => {
    const paid = await payAdvance(input.correctsSaleId, undefined, true);
    const id = await openCorrection({ approver: requesterId });
    await refundToward(id, paid, 605);

    const { saleId } = await fileFor(id, paid.billPaymentId);

    expect(await suite.db.select().from(sales).where(eq(sales.id, saleId))).toMatchObject([
      { authorizedBy: requesterId, total: -605, correctsSaleId: input.correctsSaleId },
    ]);
  });

  it("refuses the refund of the bill's other booking payment", async () => {
    const paid = await payAdvance(input.correctsSaleId, undefined, true);
    const other = await payAdvance(otherSaleId, paid.workingOrderId, true);
    const id = await openCorrection({ approver: requesterId });
    await refundToward(id, other, 605);

    for (const { billPaymentId } of [paid, other])
      await expect(fileFor(id, billPaymentId)).rejects.toMatchObject(
        approvalInvalid(id, "no_advance_refund"),
      );
  });
});

it.each([
  ["confirmed", false],
  ["confirmed", true],
  ["unconfirmed", false],
] as const)(
  "limits the %s late refund to the remaining receipt, other bill %s",
  async (late, otherBill) => {
    const sale = input.correctsSaleId;
    const paid = await payAdvance(sale);
    const order = { source: "device", deviceId, nodeId, orderNumber: 2, status: "open" } as const;
    const another = otherBill ? await seedWorkingOrder(suite.db, order) : undefined;
    const other = await payAdvance(otherSaleId, another?.id ?? paid.workingOrderId);
    const filed = (id: string, correctiveSaleId: string) =>
      suite.db
        .update(invoiceCorrections)
        .set({ state: "filed", correctiveSaleId, endedAt: AT })
        .where(eq(invoiceCorrections.id, id));
    const prior = await openCorrection();
    await filed(prior, (await apply(prior)).saleId);
    const id = await openCorrection({ approver: requesterId, gross: 5895 });
    await refundToward(id, paid, 6000, "completed", requesterId, late);
    const check = (total: string, billPaymentId = paid.billPaymentId, target = sale) =>
      withTransaction(suite.db, (tx) =>
        authorizeAdvanceRefund(tx, { advanceCorrectionId: id, billPaymentId }, target, total),
      );
    const refused = approvalInvalid(id, "no_advance_refund");
    await expect(check("-60.00")).rejects.toMatchObject(refused);
    await expect(check("-58.94")).rejects.toMatchObject(refused);
    await expect(check("-58.96")).rejects.toMatchObject(refused);
    await expect(check("-58.95", other.billPaymentId)).rejects.toMatchObject(refused);
    await expect(check("-58.95", paid.billPaymentId, otherSaleId)).rejects.toMatchObject(refused);
    if (late === "unconfirmed") {
      await expect(check("-58.95")).rejects.toMatchObject(refused);
      return;
    }
    await expect(check("-58.95")).resolves.toEqual({ authorizedBy: requesterId });
    await filed(id, otherSaleId);
    await expect(check("-58.95")).rejects.toMatchObject(approvalInvalid(id, "not_open"));
  },
);

it.each(["second", "tip", "cash", "reference", "sale", "gross", "authority", "amount", "approver"])(
  "refuses late refund approval with a mismatched %s",
  async (fault) => {
    const sale = input.correctsSaleId;
    const paid = await payAdvance(sale);
    const id = await openCorrection({
      approver: fault === "authority" ? approverId : requesterId,
      gross: fault === "gross" ? 6400 : 6500,
    });
    await refundToward(id, paid, 6600, "completed", requesterId, fault);
    if (fault === "second") await refundToward(id, paid, 100);
    if (fault === "tip") await keepTip(id, paid.billPaymentId, 100);
    await expect(authorize(id, paid.billPaymentId, "-65.00")).rejects.toMatchObject(
      approvalInvalid(id, "no_advance_refund"),
    );
  },
);

describe("a late card refund beside other money given back on a EUR 65.00 receipt", () => {
  /** Cents given back, in order: in cash, or as the kind named. Any kind `seed` does not name is a
   * late card refund, passed to `refundToward`. */
  type Part = readonly [cents: number, kind?: string];
  const seed = async (gross: number, parts: readonly Part[], approver = requesterId) => {
    const paid = await payAdvance(input.correctsSaleId);
    const other = await payAdvance(otherSaleId, paid.workingOrderId);
    const id = await openCorrection({ approver, gross });
    for (const [cents, kind] of parts)
      if (kind === "tip") await keepTip(id, paid.billPaymentId, cents);
      else if (kind === "pending") await refundToward(id, paid, cents, "pending");
      else if (kind === "other deposit") await refundToward(id, other, cents);
      else await refundToward(id, paid, cents, "completed", requesterId, kind);
    return { id, billPaymentId: paid.billPaymentId };
  };

  it.each<[string, number, Part[], number]>([
    ["cash after it", 5000, [[5000, "late"], [1000]], 6000],
    [
      "a tip kept after it",
      5000,
      [
        [5000, "late"],
        [1000, "tip"],
      ],
      6000,
    ],
    ["cash before it", 1000, [[1000], [5000, "joined"]], 6000],
    ["another late one and cash", 2000, [[2000, "late"], [3000, "joined"], [1000]], 6000],
    ["cash, up to all the receipt holds", 5000, [[5000, "late"], [1500]], 6500],
  ])("accepts %s, to the cent", async (_, gross, parts, cents) => {
    const { id, billPaymentId } = await seed(gross, parts);
    const total = (sum: number) => `-${(sum / 100).toFixed(2)}`;
    for (const wrong of [cents + 1, cents - 1, ...parts.map(([part]) => part)])
      await expect(authorize(id, billPaymentId, total(wrong))).rejects.toMatchObject(
        approvalInvalid(id, "no_advance_refund"),
      );
    await expect(authorize(id, billPaymentId, total(cents))).resolves.toEqual({
      authorizedBy: requesterId,
    });
  });

  it("accepts one that joined a correction somebody else approved", async () => {
    const { id, billPaymentId } = await seed(1000, [[1000], [5000, "joined"]], approverId);
    await expect(authorize(id, billPaymentId, "-60.00")).resolves.toEqual({
      authorizedBy: requesterId,
    });
  });

  it.each<[string, number, Part[], string[]]>([
    ["more than the receipt holds", 6000, [[6000, "late"], [1000]], ["70.00", "65.00"]],
    [
      "less asked than arrived, all of it still on the receipt",
      4000,
      [[5000, "late"]],
      ["40.00", "50.00"],
    ],
    ["less asked than arrived, and cash", 4000, [[5000, "late"], [1000]], ["50.00", "60.00"]],
    ["more asked than arrived", 6000, [[5000, "late"]], ["60.00", "50.00"]],
    ["more asked than arrived, and cash", 6000, [[5000, "late"], [1000]], ["60.00", "70.00"]],
    ["one refund counted twice", 2000, [[2000, "twice"]], ["40.00", "20.00"]],
    ["one not confirmed", 5000, [[5000, "unconfirmed"], [1000]], ["60.00"]],
    [
      "a second one not confirmed",
      5000,
      [
        [1000, "joined"],
        [5000, "unconfirmed"],
      ],
      ["60.00"],
    ],
    ["one with no card company reference", 5000, [[5000, "reference"], [1000]], ["60.00"]],
    ["one of another receipt", 5000, [[5000, "sale"], [1000]], ["60.00"]],
    ["one of another amount than its original", 5000, [[5000, "amount"], [1000]], ["60.00"]],
    ["one of another approver than its original", 5000, [[5000, "approver"], [1000]], ["60.00"]],
    ["a cash row posing as one", 5000, [[5000, "cash"], [1000]], ["60.00"]],
    [
      "another refund still waiting",
      5000,
      [
        [5000, "late"],
        [1000, "pending"],
      ],
      ["60.00", "50.00"],
    ],
    [
      "a refund of another deposit",
      5000,
      [
        [5000, "late"],
        [1000, "other deposit"],
      ],
      ["60.00", "50.00"],
    ],
  ])("refuses %s", async (_, gross, parts, totals) => {
    const { id, billPaymentId } = await seed(gross, parts);
    for (const total of totals)
      await expect(authorize(id, billPaymentId, `-${total}`)).rejects.toMatchObject(
        approvalInvalid(id, "no_advance_refund"),
      );
  });
});

describe("a refund made in the card company's app, which names nobody, on a EUR 65.00 receipt", () => {
  type Found = Partial<typeof refunds.$inferInsert>;
  /** An app refund of `cents` toward the correction `correctionId`, which it opened unless `joined`. */
  const findRefund = async (
    correctionId: string,
    paid: { saleId: SaleId; tenderId: string },
    cents: number,
    { joined = false, fault }: { joined?: boolean; fault?: Found } = {},
  ) => {
    const [correction] = await suite.db
      .select()
      .from(invoiceCorrections)
      .where(eq(invoiceCorrections.id, correctionId));
    const [refund] = await suite.db
      .insert(refunds)
      .values({
        saleId: paid.saleId,
        tenderId: paid.tenderId,
        submissionId: joined ? crypto.randomUUID() : correction!.submissionId,
        fingerprint: "found",
        reason: "Refund made at the card provider",
        appliedAmount: cents,
        source: "payment_check",
        nodeId,
        method: "card",
        provider: "sumup",
        providerPaymentRef: "payment",
        providerRefundRef: "found",
        providerStatus: "completed",
        state: "completed",
        completedAt: AT,
        ...fault,
      })
      .returning();
    await suite.db.insert(invoiceCorrectionRefunds).values({
      invoiceCorrectionId: correctionId,
      tenderRefundId: refund!.id,
      requestId: crypto.randomUUID(),
    });
  };
  const refuses = (id: string, billPaymentId: string, total: string) =>
    expect(authorize(id, billPaymentId, total)).rejects.toMatchObject(
      approvalInvalid(id, "no_advance_refund"),
    );

  it.each([
    ["the manager who approved it", () => approverId],
    ["the staff member who asked for it", () => requesterId],
  ])("is accepted to the cent in the correction's name, %s", async (_, name) => {
    const paid = await payAdvance(input.correctsSaleId);
    const id = await openCorrection({ approver: name(), gross: 5000 });
    await findRefund(id, paid, 5000);
    await refuses(id, paid.billPaymentId, "-50.01");
    await refuses(id, paid.billPaymentId, "-49.99");
    await expect(authorize(id, paid.billPaymentId, "-50.00")).resolves.toEqual({
      authorizedBy: name(),
    });
  });

  it("counts for what the receipt holds when more than that came back", async () => {
    const paid = await payAdvance(input.correctsSaleId);
    const id = await openCorrection({ gross: 6500 });
    await findRefund(id, paid, 6600);
    await refuses(id, paid.billPaymentId, "-66.00");
    await expect(authorize(id, paid.billPaymentId, "-65.00")).resolves.toEqual({
      authorizedBy: approverId,
    });
  });

  it("is added to the cash given back before it", async () => {
    const paid = await payAdvance(input.correctsSaleId);
    const id = await openCorrection({ gross: 2000 });
    await refundToward(id, paid, 2000);
    await findRefund(id, paid, 3000, { joined: true });
    await refuses(id, paid.billPaymentId, "-30.00");
    await expect(authorize(id, paid.billPaymentId, "-50.00")).resolves.toEqual({
      authorizedBy: approverId,
    });
  });

  it.each<[string, () => Found]>([
    ["the card company has not completed", () => ({ providerStatus: null })],
    ["of another sale", () => ({ saleId: otherSaleId })],
  ])("is refused when it is one %s", async (_, fault) => {
    const paid = await payAdvance(input.correctsSaleId);
    const id = await openCorrection({ gross: 5000 });
    await findRefund(id, paid, 5000, { fault: fault() });
    await refuses(id, paid.billPaymentId, "-50.00");
  });

  it("is refused toward the correction of the bill's other deposit", async () => {
    const paid = await payAdvance(input.correctsSaleId);
    const other = await payAdvance(otherSaleId, paid.workingOrderId);
    const id = await openCorrection({ gross: 5000 });
    await findRefund(id, { ...other, saleId: paid.saleId }, 5000);
    await refuses(id, paid.billPaymentId, "-50.00");
    await refuses(id, other.billPaymentId, "-50.00");
  });

  it("is refused when the correction asks for another amount", async () => {
    const paid = await payAdvance(input.correctsSaleId);
    const id = await openCorrection({ gross: 4000 });
    await findRefund(id, paid, 5000);
    await refuses(id, paid.billPaymentId, "-40.00");
    await refuses(id, paid.billPaymentId, "-50.00");
  });

  it.each([
    ["matches its original", "late", true],
    ["is of another amount than its original", "amount", false],
    ["has another approver than its original", "approver", false],
  ])("leaves a late refund beside it checked, one that %s", async (_, late, accepted) => {
    const paid = await payAdvance(input.correctsSaleId);
    const id = await openCorrection({ approver: requesterId, gross: 2000 });
    await refundToward(id, paid, 2000, "completed", requesterId, late);
    await findRefund(id, paid, 3000, { joined: true });
    if (accepted)
      await expect(authorize(id, paid.billPaymentId, "-50.00")).resolves.toEqual({
        authorizedBy: requesterId,
      });
    else await refuses(id, paid.billPaymentId, "-50.00");
  });
});
