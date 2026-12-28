import { randomUUID } from "node:crypto";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  recordCorrection,
  recordCustomerCorrection,
  recordReissue,
  recordSale,
  type RecordCorrectionInput,
} from "@waitron/core";
import {
  billReopenings,
  invoiceSeries,
  saleLines,
  sales,
  taxpayer,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, registerModulePermissions, startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { deviceOrigin, jobOrigin, seriesId, workingOrderId, type SaleId } from "@waitron/shared";
import { appendCancellation, appendCorrection } from "../test/drain-fixtures.js";
import { setFreshManagementSignIn } from "../test/fresh-management-sign-in.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { seedFixtureSif } from "../test/sif-fixture.js";
import { acceptedByAeat, saleInput, steadyClock } from "../test/write-path-fixtures.js";
import { VerifactuBackend } from "./backend.js";
import { needsAttention } from "./submission-alerts.js";
import { openFilingCase, recordCaseEvent } from "./filing-cases.js";
import { readFilingOverview } from "./filing-overview.js";
import { FISCAL_PERMISSIONS } from "./permissions.js";
import { putRightFor } from "./put-right.js";
import type { RemedyPolicy } from "./record-remedy.js";
import { mountRecordRemedies } from "./record-remedy-routes.js";
import { refuseReopenedBillOf } from "./reopened-bill-refusal.js";
import { verifactuIdentities } from "./schema/verifactu-identities.js";
import { verifactuRecords } from "./schema/verifactu-records.js";
import { verifactuSubmissions } from "./schema/verifactu-submissions.js";
import { placedBill, reopenBill } from "./testing/reopened-bill-fixture.js";
import { seedNode, TEST_NIF, type SeededNode } from "./testing/seed.js";
import { verifyChain } from "./verify.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
const TODAY = new Date("2026-03-01T12:07:00Z");
const TOMORROW = new Date("2026-03-02T12:07:00Z");
const ANA = { taxId: "12345678Z", legalName: "Ana Garcia", countryCode: "ES" };
const ADDRESS = "2 Main Street, 28013 Madrid, Spain";
const clockAt = (instant: Date) => ({
  ...steadyClock,
  now: () => ({ ...steadyClock.now(), instant }),
});

let backend: VerifactuBackend;
let node: SeededNode;
let personId: string;
let token: string;
let series: Record<"F" | "R" | "RF", ReturnType<typeof seriesId>>;
const sendReplacement = vi.fn();

beforeEach(async () => {
  registerModulePermissions(FISCAL_PERMISSIONS);
  sendReplacement.mockReset();
  backend = new VerifactuBackend({
    db: suite.db,
    clock: steadyClock,
    environment: "preproduction",
    deploymentEnvironment: "preproduction",
  });
  node = await seedNode(suite.db);
  const [person] = await seedPersons(suite.db, {
    displayName: "Administrator",
    role: "admin",
    pinHash: hashPin("2468"),
  });
  personId = person!.id;
  token = await withTransaction(suite.db, async (tx) => {
    const session = await startManagementSession(tx, { method: "password", personId });
    await setFreshManagementSignIn(tx, session.token);
    return session.token;
  });
  const rows = await suite.db
    .insert(invoiceSeries)
    .values([
      { nodeId: node.nodeId, code: "F", purpose: "full" },
      { nodeId: node.nodeId, code: "R", purpose: "corrective" },
      { nodeId: node.nodeId, code: "RF", purpose: "full_corrective" },
    ])
    .returning({ id: invoiceSeries.id, code: invoiceSeries.code });
  series = Object.fromEntries(rows.map(({ id, code }) => [code, seriesId(id)])) as typeof series;
  await suite.db.update(taxpayer).set({ taxpayerDomicile: "8 Tax Street, 28001 Madrid" });
});

/** Two coffees, 12.10: a receipt, or a full invoice naming Ana, which AEAT accepted. */
async function invoice({ full = false, billId = undefined as string | undefined } = {}) {
  const { saleId } = await withTransaction(suite.db, (tx) =>
    recordSale(
      tx,
      backend,
      saleInput({
        nodeId: node.nodeId,
        seriesId: full ? series.F : seriesId(node.seriesId),
        origin: deviceOrigin(node.deviceId),
        ...(full && { counterparty: ANA, recipientAddress: ADDRESS }),
        ...(billId !== undefined && { workingOrderId: workingOrderId(billId) }),
        total: "12.10",
        lines: [
          {
            lineNo: 1,
            name: "Coffee",
            descriptions: { "es-ES": "Coffee" },
            quantity: "2",
            unitPrice: "5.00",
            vatRate: "21.00",
            lineTotal: "10.00",
            lineGross: "12.10",
          },
        ],
        settlement: {
          kind: "immediate",
          tenders: [{ method: "cash", amount: "12.10", tipAmount: "0.00", settledAt: TODAY }],
        },
        clock: clockAt(TODAY),
      }),
    ),
  );
  await acceptedByAeat(suite.db, saleId);
  return saleId;
}

/** `count` coffees taken off, 6.05 each. */
async function takeOff(
  invoiceId: SaleId,
  count: 1 | 2,
  at: Date,
  options: Partial<RecordCorrectionInput> = {},
) {
  const [coffee] = await suite.db.select().from(saleLines).where(eq(saleLines.saleId, invoiceId));
  const total = count === 1 ? "-6.05" : "-12.10";
  const { saleId } = await withTransaction(suite.db, (tx) =>
    recordCorrection(tx, backend, {
      origin: deviceOrigin(node.deviceId),
      operationDescription: "Food and drink",
      nodeId: node.nodeId,
      seriesId: options.fullInvoice ? series.RF : series.R,
      correctsSaleId: invoiceId,
      total,
      lines: [
        {
          lineNo: 1,
          name: "Coffee",
          descriptions: { "es-ES": "Coffee" },
          quantity: `-${count}`,
          unitPrice: "5.00",
          vatRate: "21.00",
          lineTotal: count === 1 ? "-5.00" : "-10.00",
          lineGross: total,
          correctsLineId: coffee!.id,
        },
      ],
      authz: { managementSessionId: token },
      clock: clockAt(at),
      ...options,
    }),
  );
  return saleId;
}

/** Leaves the record `registroId` refused with `codigo`, by default a future date, its case open. */
async function openRefusal(registroId: string, codigo = 1112) {
  await withTransaction(suite.db, async (tx) => {
    await tx
      .update(verifactuSubmissions)
      .set({ estado: "rechazado", codigoError: String(codigo) })
      .where(eq(verifactuSubmissions.registroId, registroId));
    await openFilingCase(tx, {
      registroId,
      cause: "fiscal.registro_rechazado",
      evidence: { codigo, mensaje: null, csv: null },
      now: TODAY,
    });
  });
  return registroId;
}

const refused = async (saleId: SaleId, codigo?: number) =>
  openRefusal((await recordOf(saleId)).id, codigo);

function send(registroId: string, extra: Record<string, unknown> = {}, enabled?: RemedyPolicy) {
  const app = new Hono();
  mountRecordRemedies(
    app,
    {
      db: suite.db,
      recordGeneration: {
        nodeId: node.nodeId,
        environment: "preproduction",
        clock: clockAt(TODAY),
        requireWritable() {},
        requireClockConfirmed() {},
      },
      replacementDelivery: { sendReplacement, replacementSent: async () => null },
    },
    () => {},
    enabled,
  );
  return app.request("/management-api/fiscal-records/remedy", {
    method: "POST",
    headers: { cookie: `${MANAGEMENT_COOKIE}=${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      kind: "repeat-correction",
      caseRegistroId: registroId,
      registroId,
      actionKey: `repeat-${registroId}`,
      reason: "AEAT refused the correction for a future date",
      ...extra,
    }),
  });
}

async function recordOf(saleId: string) {
  const [record] = await suite.db
    .select()
    .from(verifactuRecords)
    .where(eq(verifactuRecords.saleId, saleId));
  return record!;
}

/** The fix the Fiscal filing page offers for the refused `saleId`, its case open. */
async function offered(saleId: SaleId) {
  const registroId = await refused(saleId);
  const { cases } = await withTransaction(suite.db, (tx) =>
    readFilingOverview(tx, { nodeId: null, limit: null }),
  );
  return putRightFor(cases.find((each) => each.registroId === registroId)!).kind;
}

/** Changes only the name of the full invoice `billed`'s customer. */
async function rename(billed: SaleId, at: Date) {
  const { saleId } = await withTransaction(suite.db, (tx) =>
    recordCustomerCorrection(tx, backend, {
      origin: deviceOrigin(node.deviceId),
      operationDescription: "Food and drink",
      nodeId: node.nodeId,
      seriesId: series.RF,
      correctsSaleId: billed,
      counterparty: { ...ANA, legalName: "Ana Garcia Lopez" },
      recipientAddress: ADDRESS,
      authz: { managementSessionId: token },
      clock: clockAt(at),
    }),
  );
  return saleId;
}

/** Puts right the refused invoice `saleId` with a replacement AEAT accepts. */
async function replaceBill(saleId: SaleId) {
  const res = await send(await refused(saleId), {
    kind: "replacement-invoice",
    operationDate: "2026-02-28",
  });
  const { saleId: replacement } = (await res.json()) as { saleId: SaleId };
  await acceptedByAeat(suite.db, replacement);
  return replacement;
}

/** Presses Send for the refused `saleId`: the new sale and the record filed for it. */
async function repeat(saleId: SaleId) {
  const res = await send(await refused(saleId));
  const result = (await res.json()) as { saleId: string };
  expect({ status: res.status, result }).toMatchObject({ status: 200 });
  const [sale] = await suite.db.select().from(sales).where(eq(sales.id, result.saleId));
  return { sale: sale!, record: await recordOf(result.saleId), result };
}

const authorityHolds = (saleId: SaleId) =>
  withTransaction(suite.db, (tx) => backend.authorityHolds(tx, saleId, node.nodeId));

/** What a restore opens: records filed before it are an earlier installation's. */
const openInstallation = () =>
  withTransaction(suite.db, (tx) =>
    seedFixtureSif(tx, { nodeId: node.nodeId, nif: TEST_NIF, idSistemaInformatico: "WT" }),
  );

const names = async (saleId: SaleId) => {
  const { idEmisorFactura, numSerieFactura, fechaExpedicionFactura } = await recordOf(saleId);
  return {
    IDFacturaRectificada: [
      {
        IDEmisorFactura: idEmisorFactura,
        NumSerieFactura: numSerieFactura,
        FechaExpedicionFactura: fechaExpedicionFactura.split("-").reverse().join("-"),
      },
    ],
  };
};

async function refuses(
  registroId: string,
  code: string,
  status: number,
  extra = {},
  enabled?: RemedyPolicy,
) {
  const filed = () =>
    Promise.all([suite.db.select().from(verifactuRecords), suite.db.select().from(sales)]);
  const before = await filed();
  const res = await send(registroId, extra, enabled);
  expect({ status: res.status, body: await res.json() }).toMatchObject({
    status,
    body: { error: { code } },
  });
  expect(await filed()).toEqual(before);
}

describe("sending a refused correction again", () => {
  it("files the receipt as it stands, dated today, naming the refused correction, once", async () => {
    const first = await takeOff(await invoice(), 1, TOMORROW);
    const { sale, record, result } = await repeat(first);
    expect(sale).toMatchObject({
      repeatsSaleId: first,
      total: 0,
      restatedTotal: 605,
      authorizedBy: personId,
    });
    expect(record).toMatchObject({
      tipoFactura: "R5",
      tipoRectificativa: "S",
      numSerieFactura: "R/2",
      fechaExpedicionFactura: "2026-03-01",
      importeTotal: "6.05",
      cuotaTotal: "1.05",
      importeRectificacion: { BaseRectificada: "10.00", CuotaRectificada: "2.10" },
      descripcionOperacion: "Food and drink",
      facturasRectificadas: await names(first),
    });
    expect(sendReplacement.mock.calls.map(([, facts]) => facts)).toEqual([
      { saleId: sale.id, replacedSaleId: first, personId },
    ]);
    const again = await send((await recordOf(first)).id);
    expect(await again.json()).toEqual(result);
    expect(await suite.db.select().from(sales)).toHaveLength(3);
    const other = await refused(await takeOff(await invoice(), 1, TOMORROW));
    const atOnce = await Promise.all(
      ["a", "b", "c"].map((actionKey) => send(other, { actionKey })),
    );
    expect(atOnce.map(({ status }) => status).sort()).toEqual([200, 400, 400]);
    expect(await suite.db.select().from(sales)).toHaveLength(6);
    const chain = await withTransaction(suite.db, (tx) => verifyChain(tx, node.nodeId));
    expect(chain.issues).toEqual([]);
  });

  it.each([
    ["AEAT holds the bill", null],
    ["the bill was refused too and put right first", "before"],
    ["the bill was refused too and put right last", "after"],
  ])("is offered again when AEAT refuses the new one too, and %s", async (_, billPutRight) => {
    const billed = await invoice();
    const first = await takeOff(billed, 1, TOMORROW);
    if (billPutRight === "before") await replaceBill(billed);
    expect(await offered(first)).toBe("repeat-correction");
    // Issued again without the remedy that would resolve the first one's case.
    const second = await takeOff(billed, 1, TODAY, { repeats: first, total: "0.00", lines: [] });
    if (billPutRight === "after") await replaceBill(billed);
    expect(await offered(first)).toBe("none");
    expect(await offered(second)).toBe("repeat-correction");
    expect((await repeat(second)).sale.repeatsSaleId).toBe(second);
  });

  it("is offered for a change of VAT alone after the bill was put right", async () => {
    const billed = await invoice();
    const line = {
      name: "Coffee",
      descriptions: { "es-ES": "Coffee" },
      quantity: "1",
      vatRate: "10.00",
      unitPrice: "5.50",
      lineTotal: "5.50",
      lineGross: "6.05",
    };
    const [coffee] = await suite.db.select().from(saleLines).where(eq(saleLines.saleId, billed));
    const moved = await takeOff(billed, 1, TOMORROW, {
      total: "0.00",
      lines: [
        {
          ...line,
          lineNo: 1,
          quantity: "-1",
          vatRate: "21.00",
          unitPrice: "5.00",
          lineTotal: "-5.00",
          lineGross: "-6.05",
          correctsLineId: coffee!.id,
        },
        { ...line, lineNo: 2 },
      ],
    });
    await replaceBill(billed);
    expect(await offered(moved)).toBe("repeat-correction");
  });

  it("offers a change of customer until the bill's own replacement names that customer", async () => {
    const billed = await invoice({ full: true });
    const renamed = await rename(billed, TOMORROW);
    expect(await offered(renamed)).toBe("repeat-correction");
    expect(await offered(billed)).toBe("replacement-invoice");
    const replacement = await replaceBill(billed);
    expect(await offered(renamed)).toBe("none");
    expect(await offered(replacement)).toBe("none");
  });

  it("files the full invoice as it stands after a later correction, for the customer it names now", async () => {
    const billed = await invoice({ full: true });
    const first = await takeOff(billed, 1, TOMORROW, { fullInvoice: true, reason: "other" });
    await acceptedByAeat(suite.db, await rename(billed, TODAY));
    expect((await repeat(first)).record).toMatchObject({
      tipoFactura: "R4",
      tipoRectificativa: "S",
      importeTotal: "6.05",
      destinatarios: { IDDestinatario: [{ NombreRazon: "Ana Garcia Lopez", NIF: "12345678Z" }] },
      facturasRectificadas: await names(first),
    });
  });

  it("refuses an original, its replacement, another refusal code and a day of its own", async () => {
    const original = await refused(await invoice());
    await refuses(original, "fiscal.remedy_invalid", 400);
    const replaced = await send(original, {
      kind: "replacement-invoice",
      operationDate: "2026-02-28",
    });
    const { saleId } = (await replaced.json()) as { saleId: SaleId };
    await refuses(await refused(saleId), "fiscal.remedy_invalid", 400);
    const first = await takeOff(await invoice(), 1, TOMORROW);
    await refuses(await refused(first, 1100), "fiscal.remedy_invalid", 400);
    await refuses((await recordOf(first)).id, "fiscal.remedy_request_invalid", 400, {
      operationDate: "2026-03-01",
    });
  });

  it("refuses a correction AEAT holds an earlier record of", async () => {
    const first = await takeOff(await invoice(), 1, TOMORROW);
    await acceptedByAeat(suite.db, first);
    const id = await appendCorrection(suite.db, (await recordOf(first)).id, 3);
    await openRefusal(id);
    await refuses(id, "fiscal.correction_unsupported", 409);
  });

  it("waits while the bill is reopened, files nothing, and leaves the bill able to close", async () => {
    const billId = await placedBill(suite.db, node);
    const receipt = await invoice({ billId });
    const first = await takeOff(receipt, 1, TOMORROW);
    await reopenBill(suite.db, { billId, versionId: first, staffId: personId });
    const registroId = await refused(first);
    await refuses(registroId, "bill.reopened", 409);

    const [reopening] = await suite.db.select().from(billReopenings);
    const closed = await takeOff(receipt, 1, TODAY, { authz: { reopeningId: reopening!.id } });
    expect((await recordOf(closed)).tipoRectificativa).toBe("I");
  });
});

describe("a bill whose refused document was replaced", () => {
  /** A receipt of the bill, refused and replaced, and the replacement; another bill stays reopened. */
  async function replacedReceipt() {
    const otherBill = await placedBill(suite.db, node);
    const otherReceipt = await invoice({ billId: otherBill });
    await reopenBill(suite.db, { billId: otherBill, versionId: otherReceipt, staffId: personId });
    const billId = await placedBill(suite.db, node);
    const replacement = await replaceBill(await invoice({ billId }));
    return { billId, replacement };
  }

  /** The replacement of the full invoice made from `receipt`, AEAT having refused that invoice. */
  async function replacedFullInvoice(receipt: SaleId) {
    const { invoiceSaleId } = await withTransaction(suite.db, (tx) =>
      recordReissue(tx, backend, {
        origin: deviceOrigin(node.deviceId),
        nodeId: node.nodeId,
        receiptSaleId: receipt,
        receiptSeriesId: seriesId(node.seriesId),
        fullSeriesId: series.F,
        counterparty: ANA,
        recipientAddress: ADDRESS,
        operatorId: personId,
        clock: clockAt(TODAY),
        locale: "es-ES",
        invoiceLocales: ["es-ES"],
        operationDescription: "Food and drink",
      }),
    );
    return replaceBill(invoiceSaleId);
  }

  it("no longer counts the refusal while the full invoice made from it waits", async () => {
    const { replacement } = await replacedReceipt();
    expect(await authorityHolds(await replacedFullInvoice(replacement))).toBe("unanswered");
  });

  const closeBill = (billId: string) =>
    suite.db
      .update(billReopenings)
      .set({ closedAt: TODAY.toISOString(), closedHow: "unchanged" })
      .where(eq(billReopenings.workingOrderId, billId));

  it.each([
    ["the replacement", false],
    ["the replacement of the full invoice made from the replacement", true],
  ])("holds Send for a correction of %s while the bill is open, and no longer", async (_, full) => {
    const { billId, replacement } = await replacedReceipt();
    const corrected = full ? await replacedFullInvoice(replacement) : replacement;
    const first = await takeOff(
      corrected,
      1,
      TOMORROW,
      full ? { fullInvoice: true, reason: "other" } : {},
    );
    const registroId = await refused(first);
    await reopenBill(suite.db, { billId, versionId: first, staffId: personId });
    await refuses(registroId, "bill.reopened", 409);

    await closeBill(billId);
    expect((await send(registroId)).status).toBe(200);
    const issued = await suite.db.select().from(sales).where(eq(sales.repeatsSaleId, first));
    expect(issued).toHaveLength(1);
  });

  it("holds a corrective invoice for the replacement while the bill is open, and no longer", async () => {
    const enabled: RemedyPolicy = new Set(["corrective-invoice"]);
    const { billId, replacement } = await replacedReceipt();
    const registroId = await refused(replacement);
    await reopenBill(suite.db, { billId, versionId: replacement, staffId: personId });
    const request = {
      kind: "corrective-invoice",
      correction: {
        seriesId: series.R,
        total: "-6.05",
        operationDescription: "Food and drink",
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
      },
    };
    await refuses(registroId, "bill.reopened", 409, request, enabled);

    await closeBill(billId);
    expect((await send(registroId, request, enabled)).status).toBe(200);
  });

  // `recordReplacement` never replaces a replacement, but the database accepts the row.
  it("finds the open bill from a replacement of a replacement", async () => {
    const { billId, replacement } = await replacedReceipt();
    const [row] = await suite.db.select().from(sales).where(eq(sales.id, replacement));
    const second = randomUUID();
    await suite.db
      .insert(sales)
      .values({ ...row!, id: second, invoiceNumber: 99, correctsSaleId: replacement });
    await reopenBill(suite.db, { billId, versionId: replacement, staffId: personId });
    const check = () => withTransaction(suite.db, (tx) => refuseReopenedBillOf(tx, second));
    await expect(check()).rejects.toMatchObject({
      code: "bill.reopened",
      params: { workingOrderId: billId },
    });

    await closeBill(billId);
    await expect(check()).resolves.toBeUndefined();
  });
});

describe("issuing a refused correction again by itself", () => {
  const EVERY = Number.MAX_SAFE_INTEGER;
  const due = (upToPosition = EVERY) =>
    withTransaction(suite.db, (tx) => backend.refusedCorrectionsDue(tx, node.nodeId, upToPosition));
  const byItself = (recordId: string, upToPosition = EVERY, requireWritable = () => {}) =>
    withTransaction(suite.db, (tx) =>
      backend.reissueRefusedCorrection(tx, {
        nodeId: node.nodeId,
        recordId,
        upToPosition,
        clock: clockAt(TODAY),
        requireWritable,
      }),
    );
  const filed = () =>
    Promise.all([suite.db.select().from(verifactuRecords), suite.db.select().from(sales)]);

  async function isHeldBack(recordId: string, upToPosition?: number) {
    const before = await filed();
    expect(await due(upToPosition)).toEqual([]);
    expect(await byItself(recordId, upToPosition)).toBeNull();
    expect(await filed()).toEqual(before);
  }

  const answered = async (saleId: SaleId, set: Partial<typeof verifactuSubmissions.$inferInsert>) =>
    suite.db
      .update(verifactuSubmissions)
      .set(set)
      .where(eq(verifactuSubmissions.registroId, (await recordOf(saleId)).id));

  /** One coffee off a receipt AEAT holds, dated tomorrow and refused. */
  async function refusedChange() {
    const billId = await placedBill(suite.db, node);
    const billed = await invoice({ billId });
    const first = await takeOff(billed, 1, TOMORROW);
    return { billId, billed, first, recordId: await refused(first) };
  }
  type Refused = Awaited<ReturnType<typeof refusedChange>>;

  it("files one as a person's Send would, in the name on the refused one, and says what it issued", async () => {
    const { first, recordId } = await refusedChange();
    expect(await due()).toEqual([recordId]);

    const issued = await byItself(recordId);

    const [sale] = await suite.db.select().from(sales).where(eq(sales.repeatsSaleId, first));
    expect(issued).toEqual({ saleId: sale!.id, replacedSaleId: first, personId });
    expect(sale).toMatchObject({ authorizedBy: personId, total: 0, restatedTotal: 605 });
    const record = await recordOf(sale!.id);
    expect(record).toMatchObject({
      tipoRectificativa: "S",
      fechaExpedicionFactura: "2026-03-01",
      importeTotal: "6.05",
      facturasRectificadas: await names(first),
    });
    const [filingCase] = await suite.db
      .select()
      .from(verifactuSubmissions)
      .where(eq(verifactuSubmissions.registroId, recordId));
    expect(filingCase).toMatchObject({ caseResolvedBy: personId, caseRemedyRegistroId: record.id });
    await isHeldBack(recordId);
  });

  it("files, naming nobody, one the day close filed naming nobody, once", async () => {
    const billId = await placedBill(suite.db, node);
    const billed = await invoice({ billId });
    await reopenBill(suite.db, { billId, versionId: billed, staffId: null });
    const [reopening] = await suite.db.select().from(billReopenings);
    const first = await takeOff(billed, 1, TOMORROW, {
      origin: jobOrigin("business_day_close"),
      authz: { reopeningId: reopening!.id },
    });
    await suite.db
      .update(billReopenings)
      .set({ closedAt: TOMORROW.toISOString(), closedHow: "day_close", correctiveSaleId: first });
    const recordId = await refused(first);
    expect(await due()).toEqual([recordId]);

    const issued = await byItself(recordId);

    const [sale] = await suite.db.select().from(sales).where(eq(sales.repeatsSaleId, first));
    expect(issued).toEqual({ saleId: sale!.id, replacedSaleId: first, personId: null });
    expect(sale).toMatchObject({ authorizedBy: null, total: 0, restatedTotal: 605 });
    const record = await recordOf(sale!.id);
    expect(record).toMatchObject({
      tipoRectificativa: "S",
      fechaExpedicionFactura: "2026-03-01",
      importeTotal: "6.05",
      facturasRectificadas: await names(first),
    });
    const [filingCase] = await suite.db
      .select()
      .from(verifactuSubmissions)
      .where(eq(verifactuSubmissions.registroId, recordId));
    expect(filingCase).toMatchObject({ caseResolvedBy: null, caseRemedyRegistroId: record.id });
    await isHeldBack(recordId);
  });

  it.each<[string, (facts: Refused) => Promise<unknown>]>([
    ["AEAT refused it with another code", ({ first }) => answered(first, { codigoError: "1100" })],
    [
      "its case is closed",
      ({ recordId }) =>
        withTransaction(suite.db, (tx) =>
          recordCaseEvent(tx, {
            caseRegistroId: recordId,
            actionKey: "closed",
            kind: "resolved",
            personId,
            action: "{}",
            now: TODAY,
          }),
        ),
    ],
    ["the box has opened a new installation since", openInstallation],
    [
      "the box has no installation open",
      () => suite.db.update(verifactuIdentities).set({ revocadoEn: TODAY }),
    ],
    ["nobody's name is on it", ({ first }) => withoutName(first)],
    [
      "the bill is cancelled",
      async ({ billed }) => appendCancellation(suite.db, (await recordOf(billed)).id, 3),
    ],
    [
      "the bill has been reopened",
      ({ billId, first }) => reopenBill(suite.db, { billId, versionId: first, staffId: personId }),
    ],
    [
      "it was issued again already",
      ({ billed, first }) =>
        takeOff(billed, 1, TODAY, { repeats: first, total: "0.00", lines: [] }),
    ],
    [
      "AEAT may hold another record of it",
      ({ recordId }) => appendCorrection(suite.db, recordId, 3),
    ],
    [
      "AEAT holds an earlier record of it",
      async ({ first, recordId }) => {
        await openRefusal(await appendCorrection(suite.db, recordId, 3));
        await answered(first, { estado: "aceptado" });
      },
    ],
    [
      "AEAT refused a newer record of it with another code",
      async ({ recordId }) => openRefusal(await appendCorrection(suite.db, recordId, 3), 1100),
    ],
    [
      "AEAT refused its cancellation too",
      async ({ recordId }) => openRefusal(await appendCancellation(suite.db, recordId, 3)),
    ],
  ])("is held back when %s", async (_, change) => {
    const facts = await refusedChange();
    expect(await due()).toEqual([facts.recordId]);
    await change(facts);
    await isHeldBack(facts.recordId);
  });

  /** Takes the name off a stored sale, which the append-only trigger otherwise refuses. */
  async function withoutName(saleId: SaleId) {
    const triggers = suite.db.all<{ name: string; sql: string }>(
      sql`select name, sql from sqlite_master where type = 'trigger' and tbl_name = 'sales'`,
    );
    for (const { name } of triggers) suite.db.run(sql.raw(`drop trigger "${name}"`));
    try {
      await suite.db.update(sales).set({ authorizedBy: null }).where(eq(sales.id, saleId));
    } finally {
      for (const trigger of triggers) suite.db.run(sql.raw(trigger.sql));
    }
  }

  it("is held back when its case was opened for something else before AEAT refused it", async () => {
    const first = await takeOff(await invoice(), 1, TOMORROW);
    const { id } = await recordOf(first);
    await withTransaction(suite.db, (tx) =>
      openFilingCase(tx, {
        registroId: id,
        cause: "fiscal.huella_divergente",
        evidence: { codigo: 1112, mensaje: null, csv: null },
        now: TODAY,
      }),
    );
    await refused(first);
    await isHeldBack(id);
  });

  it("reaches only refusals up to the position asked for, oldest first", async () => {
    const one = await refusedChange();
    const two = await refusedChange();
    const position = (await recordOf(one.first)).secuencia;
    await isHeldBack(one.recordId, position - 1);
    expect(await due(position)).toEqual([one.recordId]);
    expect(await due()).toEqual([one.recordId, two.recordId]);
    expect(await byItself(two.recordId, position)).toBeNull();
  });

  const warning = () => withTransaction(suite.db, (tx) => needsAttention(tx, node.nodeId));

  it("stays quiet while a reopened bill holds back an automatic correction", async () => {
    const { billId, first } = await refusedChange();
    await reopenBill(suite.db, { billId, versionId: first, staffId: personId });
    expect(await due()).toEqual([]);
    expect(await warning()).toBe(false);
    await answered(first, { codigoError: "1100" });
    expect(await warning()).toBe(true);
  });

  it("waits for the original answer but warns if the original is cancelled", async () => {
    const { billed } = await refusedChange();
    await answered(billed, { estado: "pendiente" });
    expect(await due()).toEqual([]);
    expect(await warning()).toBe(false);
    await appendCancellation(suite.db, (await recordOf(billed)).id, 3);
    expect(await warning()).toBe(true);
  });

  it("keeps an automatic correction quiet but warns when its repeat is refused", async () => {
    const { recordId } = await refusedChange();
    expect(await warning()).toBe(false);
    const again = (await byItself(recordId))!.saleId as SaleId;
    expect(await warning()).toBe(false);
    await refused(again);
    expect(await warning()).toBe(true);
  });

  it("warns for a refused original until its case is resolved", async () => {
    const record = await refused(await invoice());
    expect(await warning()).toBe(true);
    await send(record, { kind: "replacement-invoice", operationDate: "2026-02-28" });
    expect(await warning()).toBe(false);
  });

  it("never issues one a third time when AEAT refuses the new one too", async () => {
    const { recordId } = await refusedChange();
    const again = (await byItself(recordId))!.saleId as SaleId;
    const secondRecord = await refused(again);
    await isHeldBack(secondRecord);
    await isHeldBack(recordId);
  });

  it("issues again only the newest of two refused records of it", async () => {
    const { first, recordId } = await refusedChange();
    const newest = await openRefusal(await appendCorrection(suite.db, recordId, 3));
    expect(await due()).toEqual([newest]);
    expect(await byItself(recordId)).toBeNull();
    expect(await byItself(newest)).toMatchObject({ replacedSaleId: first });
    await isHeldBack(newest);
  });

  it("waits for a refused bill to be put right and accepted, then follows once", async () => {
    const { billed, first, recordId } = await refusedChange();
    const billRecord = await refused(billed);
    await isHeldBack(recordId);
    const res = await send(billRecord, {
      kind: "replacement-invoice",
      operationDate: "2026-02-28",
    });
    const { saleId: replacement } = (await res.json()) as { saleId: SaleId };
    await isHeldBack(recordId);
    await acceptedByAeat(suite.db, replacement);

    expect(await due()).toEqual([recordId]);
    const issued = await byItself(recordId);
    expect(await recordOf(issued!.saleId)).toMatchObject({
      tipoRectificativa: "I",
      importeTotal: "-6.05",
      facturasRectificadas: await names(first),
    });
    await isHeldBack(recordId);
  });

  it("has nothing left to say of a customer's fix once the bill's replacement names that customer", async () => {
    const billed = await invoice({ full: true });
    const recordId = await refused(await rename(billed, TOMORROW));
    expect(await due()).toEqual([recordId]);
    await replaceBill(billed);
    await isHeldBack(recordId);
  });

  it("files nothing on a box that may not write, and leaves it due", async () => {
    const { recordId } = await refusedChange();
    const before = await filed();
    const refuse = () => {
      throw new Error("not the primary");
    };
    await expect(byItself(recordId, EVERY, refuse)).rejects.toThrow("not the primary");
    expect(await filed()).toEqual(before);
    expect(await due()).toEqual([recordId]);
  });
});

const unanswered = () => suite.db.update(verifactuSubmissions).set({ estado: "pendiente" });
const oneOff = (billed: SaleId) =>
  takeOff(billed, 1, TOMORROW, { fullInvoice: true, reason: "other" });

it.each<[string, number | null, (billed: SaleId) => Promise<unknown>, string, string]>([
  ["refused for its customer", 1239, async () => {}, "nothing", "0.00"],
  ["accepted", null, async () => {}, "other", "10.00"],
  ["unanswered", null, unanswered, "unanswered", "10.00"],
  ["refused, with a correction unanswered", 1239, oneOff, "waiting", "5.00"],
  ["refused for a future date", 1112, async () => {}, "other", "10.00"],
  ["refused as one AEAT may hold", 3000, async () => {}, "other", "10.00"],
  ["refused, and of an earlier installation", 1239, openInstallation, "other", "10.00"],
])("a fix of the customer's name on an invoice %s", async (_, codigo, and, holds, replaces) => {
  const billed = await invoice({ full: true });
  await and(billed);
  if (codigo !== null) await refused(billed, codigo);
  expect(await authorityHolds(billed)).toBe(holds);
  const { importeRectificacion } = await recordOf(await rename(billed, TOMORROW));
  expect(importeRectificacion).toMatchObject({ BaseRectificada: replaces });
  const cases = await suite.db.select().from(verifactuSubmissions);
  const open = cases.filter((each) => each.caseCause !== null && each.caseResolvedAt === null);
  expect(open).toHaveLength(codigo !== null && holds !== "nothing" ? 1 : 0);
});

it("does not take 0.00 held for a refusal when an accepted receipt was refunded in full", async () => {
  const billed = await invoice();
  await takeOff(billed, 2, TOMORROW);
  await suite.db.update(verifactuSubmissions).set({ estado: "aceptado" });
  expect(await authorityHolds(billed)).toBe("other");
});

it("issues a receipt's correction again as replacing 0.00 when AEAT refused the receipt too", async () => {
  const billed = await invoice();
  await refused(billed, 1243);
  const { record } = await repeat(await takeOff(billed, 1, TOMORROW));
  expect(record.importeRectificacion).toMatchObject({ BaseRectificada: "0.00" });
});
