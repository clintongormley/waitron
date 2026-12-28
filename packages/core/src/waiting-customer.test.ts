import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { deviceOrigin, jobOrigin, workingOrderId } from "@waitron/shared";
import type { DeviceId, NodeId, SaleId, SeriesId } from "@waitron/shared";
import { FakeFiscalBackend } from "@waitron/fiscal/src/testing/fake-backend.js";
import {
  CORE_MIGRATIONS,
  persons,
  sales,
  serviceCommands,
  taxpayer,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDevice, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { hashPin, loginWithPin } from "@waitron/identity";
import {
  readWaitingCustomers,
  recordCorrection,
  recordCustomerCorrection,
  recordCustomerReissue,
  recordSale,
  standingCredit,
  WAITING_CUSTOMER_KEY,
  WAITING_CUSTOMER_KIND,
  type RecordCustomerCorrectionInput,
  type RecordSaleLine,
  type WaitingCustomer,
} from "./index.js";
import { clockAt, seedSeries, seedTaxpayer } from "../test/fixtures.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  setup: (db) => FakeFiscalBackend.install(db),
  timeoutMs: 60_000,
});

type Customer = WaitingCustomer["customer"];

const ANA: Customer = {
  taxId: "12345678Z",
  legalName: "Ana Garcia",
  countryCode: "ES",
  address: "2 Main Street, 28013 Madrid, Spain",
};
const ANA_RENAMED: Customer = { ...ANA, legalName: "Ana Garcia Lopez" };
const BOB: Customer = {
  taxId: "B12345674",
  legalName: "Bob Foods SL",
  countryCode: "ES",
  address: "9 Quay Street, 08001 Barcelona, Spain",
};
const SOLD = "2026-03-01T13:05:00+01:00";

let deviceId: DeviceId;
let nodeId: NodeId;
let fullSeriesId: SeriesId;
let correctiveSeriesId: SeriesId;
let staffId: string;
let approverId: string;
let staffSessionId: string;
let backend: FakeFiscalBackend;

beforeEach(async () => {
  ({ deviceId, nodeId } = await seedTaxpayer(suite.db));
  fullSeriesId = await seedSeries(suite.db, nodeId, "F", "full");
  correctiveSeriesId = await seedSeries(suite.db, nodeId, "FR", "full_corrective");
  await suite.db.update(taxpayer).set({ taxpayerDomicile: "8 Tax Street, 28001 Madrid" });
  const [staff, approver] = await seedPersons(suite.db, [
    { displayName: "Staff", pinHash: hashPin("1357"), role: "staff" },
    { displayName: "Supervisor", pinHash: hashPin("2468"), role: "supervisor" },
  ]);
  staffId = staff!.id;
  approverId = approver!.id;
  const till = (await seedDevice(suite.db, {})).deviceId;
  staffSessionId = (
    await withTransaction(suite.db, (tx) =>
      loginWithPin(tx, { deviceId: till, personId: staffId, pin: "1357" }),
    )
  ).id;
  backend = new FakeFiscalBackend(suite.db);
  backend.setCorrectionAdmission({
    eligible: true,
    original: { number: "F-1", issuedAt: new Date(SOLD).toISOString() },
    fullInvoice: true,
  });
  await withTransaction(suite.db, (tx) => backend.registerNode(tx, nodeId));
});

const dinner = (quantity: string, lineTotal: string, lineGross: string): RecordSaleLine => ({
  lineNo: 1,
  name: "Dinner",
  descriptions: { "es-ES": "Dinner" },
  quantity,
  unitPrice: "10.00",
  vatRate: "21.00",
  lineTotal,
  lineGross,
});

/** A bill and its full invoice to Ana: two Dinners, 24.20 at 21%. */
async function invoicedBill(): Promise<{ billId: string; saleId: SaleId }> {
  const { id: billId } = await seedWorkingOrder(suite.db, {
    deviceId: null,
    nodeId,
    status: "placed",
    openedAt: SOLD,
  });
  const { address, ...counterparty } = ANA;
  const { saleId } = await withTransaction(suite.db, (tx) =>
    recordSale(tx, backend, {
      operationDescription: "Food and drink",
      origin: deviceOrigin(deviceId),
      nodeId,
      seriesId: fullSeriesId,
      workingOrderId: workingOrderId(billId),
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      counterparty,
      recipientAddress: address,
      total: "24.20",
      lines: [dinner("2", "20.00", "24.20")],
      settlement: { kind: "deferred" },
      clock: clockAt(SOLD, 60),
    }),
  );
  return { billId, saleId };
}

const waitingFor = (invoiceSaleId: SaleId, customer: Customer): WaitingCustomer => ({
  invoiceSaleId,
  customer,
  askedBy: staffId,
  approvedBy: approverId,
  delivery: null,
  files: "new",
});

async function store(billId: string, value: WaitingCustomer): Promise<void> {
  await suite.db.insert(serviceCommands).values({
    scopeKind: "bill",
    scopeId: billId,
    submissionId: WAITING_CUSTOMER_KEY,
    kind: WAITING_CUSTOMER_KIND,
    fingerprint: "",
    result: { value },
  });
}

type Authz = RecordCustomerCorrectionInput["authz"];
type File = (
  tx: Transaction,
  saleId: SaleId,
  customer: Customer,
  authz: Exclude<Authz, { managementSessionId: string }>,
) => Promise<{ saleId: SaleId }>;

/** What every filing here shares: asked for by nobody, as the day close asks. */
const common = () => ({
  origin: jobOrigin("business_day_close"),
  operationDescription: "Food and drink",
  nodeId,
  clock: clockAt(SOLD, 60),
});

const fixDetails: File = (tx, correctsSaleId, { address, ...counterparty }, authz) =>
  recordCustomerCorrection(tx, backend, {
    ...common(),
    seriesId: correctiveSeriesId,
    correctsSaleId,
    counterparty,
    recipientAddress: address,
    authz,
  });

const move: File = async (tx, originalSaleId, { address, ...counterparty }, authz) => {
  const { creditSaleId } = await recordCustomerReissue(tx, backend, {
    ...common(),
    originalSaleId,
    counterparty,
    recipientAddress: address,
    fullSeriesId,
    correctiveSeriesId,
    authz,
    operatorId: staffId,
    locale: "es-ES",
    invoiceLocales: ["es-ES"],
  });
  return { saleId: creditSaleId };
};

/** The code `file` is refused with, having checked inside its transaction that it wrote no sale. */
async function refusalOf(
  file: File,
  saleId: SaleId,
  customer: Customer,
  authz: Parameters<File>[3],
): Promise<unknown> {
  return withTransaction(suite.db, async (tx) => {
    const before = await tx.select().from(sales);
    const error = await file(tx, saleId, customer, authz).then(
      () => undefined,
      (caught: unknown) => caught,
    );
    expect(await tx.select().from(sales)).toEqual(before);
    const { code, params } = error as { code: string; params: unknown };
    return [code, params];
  });
}

const invalid = (workingOrderId: string) => ["sale.waiting_customer_invalid", { workingOrderId }];
const NOT_PERMITTED = ["authorization.not_permitted", { permission: "sale.rectify" }];

describe.each([
  ["recordCustomerCorrection", fixDetails, ANA_RENAMED],
  ["recordCustomerReissue", move, BOB],
])("%s for a bill's waiting customer", (_name, file, customer) => {
  it("files with nobody signed in, naming the approver, also once they are suspended", async () => {
    const { billId, saleId } = await invoicedBill();
    await store(billId, waitingFor(saleId, customer));
    await suite.db.update(persons).set({ status: "suspended" }).where(eq(persons.id, approverId));

    const filed = await withTransaction(suite.db, (tx) =>
      file(tx, saleId, customer, { waitingCustomerOf: billId }),
    );

    const [row] = await suite.db.select().from(sales).where(eq(sales.id, filed.saleId));
    expect(row).toMatchObject({ correctsSaleId: saleId, authorizedBy: approverId });
  });

  type Row = (saleId: SaleId, otherSaleId: SaleId) => WaitingCustomer | undefined;
  it.each<[string, Row, refused?: unknown[]]>([
    ["nobody waits", () => undefined],
    ["who waits is for another invoice", (_, other) => waitingFor(other, customer)],
    [
      "who waits has another tax number",
      (saleId) => waitingFor(saleId, { ...customer, taxId: "87654321X" }),
    ],
    [
      "who waits has another address",
      (saleId) => waitingFor(saleId, { ...customer, address: "2 Side Street, 28013 Madrid" }),
    ],
    [
      "nobody approved the change",
      (saleId) => ({ ...waitingFor(saleId, customer), approvedBy: null }),
      NOT_PERMITTED,
    ],
  ])("refuses a bill where %s", async (_, row, refused) => {
    const { billId, saleId } = await invoicedBill();
    const waiting = row(saleId, (await invoicedBill()).saleId);
    if (waiting !== undefined) await store(billId, waiting);
    expect(await refusalOf(file, saleId, customer, { waitingCustomerOf: billId })).toEqual(
      refused ?? invalid(billId),
    );
  });

  it("refuses a bill the invoice was not issued for, whatever its row says", async () => {
    const { saleId } = await invoicedBill();
    const { billId } = await invoicedBill();
    await store(billId, waitingFor(saleId, customer));
    expect(await refusalOf(file, saleId, customer, { waitingCustomerOf: billId })).toEqual(
      invalid(billId),
    );
  });

  it("still asks a session for the permission while a customer waits", async () => {
    const { billId, saleId } = await invoicedBill();
    await store(billId, waitingFor(saleId, customer));
    expect(await refusalOf(file, saleId, customer, { sessionId: staffSessionId })).toEqual(
      NOT_PERMITTED,
    );
  });
});

it("moves the invoice once, though the row is still there", async () => {
  const { billId, saleId } = await invoicedBill();
  await store(billId, waitingFor(saleId, BOB));
  await withTransaction(suite.db, (tx) => move(tx, saleId, BOB, { waitingCustomerOf: billId }));
  expect(await refusalOf(move, saleId, BOB, { waitingCustomerOf: billId })).toEqual(
    invalid(billId),
  );
});

it("gives recordCorrection no way to file on a waiting customer's approval", async () => {
  const { billId, saleId } = await invoicedBill();
  await store(billId, waitingFor(saleId, BOB));
  const credit: File = async (tx, correctsSaleId, _customer, authz) =>
    recordCorrection(tx, backend, {
      ...common(),
      seriesId: correctiveSeriesId,
      correctsSaleId,
      ...(await standingCredit(tx, correctsSaleId)),
      wholeInvoice: true,
      fullInvoice: true,
      reason: "other",
      // @ts-expect-error not an approval `recordCorrection` takes
      authz,
    });
  expect(await refusalOf(credit, saleId, BOB, { waitingCustomerOf: billId })).toEqual([
    "session.not_open",
    { sessionId: undefined },
  ]);
});

it("reads each bill's waiting customer as stored, leaving out bills with none", async () => {
  const [first, second, third] = [await invoicedBill(), await invoicedBill(), await invoicedBill()];
  const emailed: WaitingCustomer = {
    ...waitingFor(first.saleId, ANA),
    delivery: { by: "customer_change", way: { medium: "email", recipient: "ana@example.com" } },
    files: "corrected",
  };
  const receipt: WaitingCustomer = { ...waitingFor(second.saleId, BOB), approvedBy: null };
  await store(first.billId, emailed);
  await store(second.billId, receipt);
  const read = (billIds: string[]) =>
    withTransaction(suite.db, (tx) => readWaitingCustomers(tx, billIds));

  expect(await read([first.billId, second.billId, third.billId])).toEqual(
    new Map([
      [first.billId, emailed],
      [second.billId, receipt],
    ]),
  );
  expect(await read([])).toEqual(new Map());
});
