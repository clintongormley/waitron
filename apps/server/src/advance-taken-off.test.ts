import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { FISCAL_PERMISSIONS } from "@waitron/fiscal-verifactu/src/permissions.js";
import { mountRecordRemedies } from "@waitron/fiscal-verifactu/src/record-remedy-routes.js";
import { remedyRequestBody } from "@waitron/fiscal-verifactu/test/remedy-request.js";
import { refusedWithCaseOpen } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { registerModulePermissions, startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { cancelBillOnTill } from "./testing/cancel-bill.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import {
  adminTillCookie,
  CUSTOMER_TAX_ID,
  makeFullInvoice,
  pressChange,
} from "./testing/full-invoice-give-back.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { parkOrder } from "./working-order-open.js";
import { listAdjustmentReasons } from "@waitron/adjustments";
import {
  advancesTakenOff,
  refusePlainRefundOfAdvance,
  refuseTakenOffAdvance,
} from "./advance-taken-off.js";
import { correctionPaymentSales } from "./correction-payments.js";
import "./errors.js";

let advanceVenue: AdvanceVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    registerModulePermissions(FISCAL_PERMISSIONS);
    advanceVenue = await provisionAdvanceVenue(db);
  },
});

const venue = () => advanceVenue.venue;
const {
  seated,
  payRest,
  advance,
  restId,
  correctivesAgainst,
  exampleTable,
  giveBack,
  previewGiveBack,
  press,
  pressBody,
  filedAs,
  backOutFiled,
  integrityIssues,
  numberOf,
  refundsOf,
} = advanceBills(() => advanceVenue);

/** §1's table, S/90's €22.00 and S/101's €49.50 both in cash, with S/101's own €49.50 then given
 * back: S/101 is settled and holds nothing, and still takes S/90 off. */
async function emptiedTable() {
  const table = await exampleTable("cash");
  await giveBack(table.saleId, "49.50");
  return table;
}

/** `advance.taken_off_final_invoice` on the deposit `advanceId`, naming the ticket `saleId`. */
const takenOff = (advanceId: string, saleId: string) => ({
  code: "advance.taken_off_final_invoice",
  params: expect.objectContaining({
    saleId: advanceId,
    finalSaleId: saleId,
    finalMoneyLeft: "0.00",
  }),
});

/** A Counter order for the Grill for two, a €22.00 deposit taken on it, its ticket issued taking
 * the deposit off and the order placed; the order's, the ticket's and the deposit's ids. */
async function placedWithDeposit() {
  const id = randomUUID();
  const v = venue();
  const deps = { db: v.db, backend: v.backend, clock: v.clock, admission: testTradingAdmission() };
  await parkOrder(deps, v.cfg, {
    id,
    lines: [{ menuItemId: advanceVenue.offerFor("Grill for two"), quantity: "1" }],
    zoneId: v.zoneId,
    operatorId: v.operatorId,
  });
  await placeOrder(deps, v.cfg, id, v.operatorId);
  const advanceId = await advance(id, "22.00");
  await issueOrderInvoice(deps, v.cfg, id, v.operatorId);
  return { id, saleId: await restId(id), advanceId };
}

describe("a placed order whose ticket took a deposit off", () => {
  it("cannot be cancelled: no credit is filed and the ticket still takes the deposit off", async () => {
    const { id, saleId, advanceId } = await placedWithDeposit();

    const cancelled = await cancelBillOnTill(venue(), id, {
      override: { personId: venue().adminId, pin: "1234" },
    });

    expect(cancelled.view?.ending).toBe("cancel");
    expect({ status: cancelled.status, json: cancelled.json }).toEqual({
      status: 409,
      json: expect.objectContaining({
        code: "bill.payments_received",
        params: { workingOrderId: id },
      }),
    });
    expect(await correctivesAgainst(saleId)).toEqual([]);
    expect(
      (await inTx(venue(), (tx) => advancesTakenOff(tx, [advanceId]))).get(advanceId),
    ).toMatchObject({ saleId });
  });
});

describe("a deposit the table's ticket took off, once that ticket is settled and holds nothing", () => {
  it("is refused by refuseTakenOffAdvance, naming the table's ticket", async () => {
    const { saleId, advanceId } = await emptiedTable();
    await expect(inTx(venue(), (tx) => refuseTakenOffAdvance(tx, advanceId))).rejects.toMatchObject(
      takenOff(advanceId, saleId),
    );
  });

  it("has a plain refund of its money refused by refusePlainRefundOfAdvance, naming the table's ticket", async () => {
    const { saleId, advanceId } = await emptiedTable();
    await expect(
      inTx(venue(), (tx) => refusePlainRefundOfAdvance(tx, advanceId, { tenderId: "any" })),
    ).rejects.toMatchObject(takenOff(advanceId, saleId));
  });

  it("is refused by Give money back on its own ticket, its view, preview and press alike, giving nothing back", async () => {
    const { saleId, advanceId } = await emptiedTable();
    const ask = { purpose: "goodwill", amount: "5.50", extra: "0.00", way: "cash" };

    const view = await send(
      venue().app,
      venue().cookie,
      "GET",
      `/api/transactions/${advanceId}/give-back`,
    );
    expect(view.json).toMatchObject({
      choices: { goodwill: { available: false, reason: takenOff(advanceId, saleId) } },
    });
    expect(await previewGiveBack(advanceId, ask)).toMatchObject({
      status: 409,
      json: takenOff(advanceId, saleId),
    });
    const [reason] = await inTx(venue(), (tx) => listAdjustmentReasons(tx));
    const pressed = await press(advanceId, {
      ...ask,
      reasonId: reason!.id,
      note: "Money given back",
      expected: [{ kind: "correction", amount: "5.50", way: "cash", lineIds: [] }],
      refundsSeen: view.json.refundIds,
      submissionIds: {
        refund: randomUUID(),
        extra: randomUUID(),
        correction: randomUUID(),
        leg: randomUUID(),
      },
      override: { personId: venue().adminId, pin: "1234" },
    });

    expect(pressed).toMatchObject({ status: 409, json: takenOff(advanceId, saleId) });
    expect(await refundsOf(advanceId)).toEqual([]);
    expect(await correctivesAgainst(advanceId)).toEqual([]);
  });
});

describe("a deposit made a full invoice after the table's ticket took it off", () => {
  it("is refused advance_taken_off by Full invoice, its preview and its write, writing nothing", async () => {
    const adminCookie = await inTx(venue(), (tx) => adminTillCookie(tx, venue()));
    const { advanceId } = await exampleTable("cash");
    const refusal = {
      code: "sale.reissue_not_admitted",
      params: { saleId: advanceId, reason: "advance_taken_off" },
    };
    const recipient = {
      taxId: CUSTOMER_TAX_ID,
      legalName: "Acme SL",
      address: "Calle Mayor 2, 28013 Madrid, Madrid",
      countryCode: "ES",
    };

    for (const path of ["full-invoice/preview", "full-invoice"]) {
      const answer = await send(
        venue().app,
        adminCookie,
        "POST",
        `/api/transactions/${advanceId}/${path}`,
        { recipient },
      );
      expect(answer.status, JSON.stringify(answer.json)).toBe(409);
      expect(answer.json).toEqual(refusal);
    }
    expect(await correctivesAgainst(advanceId)).toEqual([]);
  });
});

/** S/101's €55.00 give-back pressed in cash, then what it filed: S/101 restated at €16.50 and the
 * deposit's invoice `standingId` credited to zero by its last corrective, `credit`. */
async function expectBackedOut(
  saleId: string,
  standingId: string,
  credit: { kind: string; names: string[] },
) {
  expect(
    (await inTx(venue(), (tx) => correctionPaymentSales(tx, saleId))).map((sale) => sale.advance),
  ).toEqual([undefined, { standing: true }]);
  const given = await press(saleId, await pressBody(saleId, "55.00"));
  expect(given.status, JSON.stringify(given.json)).toBe(200);
  const filed = await backOutFiled(saleId, [standingId]);
  expect(filed.table).toEqual([{ kind: "R5 S", total: "16.50", names: [await numberOf(saleId)] }]);
  expect(filed.advances[0]!.at(-1)).toEqual({
    kind: credit.kind,
    total: "-22.00",
    names: credit.names,
  });
  expect(await integrityIssues()).toEqual([]);
}

describe("correctives a deposit still gets after the table's ticket took it off, none moving what it stands at", () => {
  it("Change customer on its full invoice files an R4 restating €22.00, and the table's ticket still backs it out", async () => {
    const adminCookie = await inTx(venue(), (tx) => adminTillCookie(tx, venue()));
    const billId = await seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
    const advanceId = await advance(billId, "22.00");
    const { invoiceSaleId } = await makeFullInvoice(venue().app, adminCookie, advanceId);
    await payRest(billId, "49.50");
    const saleId = await restId(billId);
    expect(
      (await inTx(venue(), (tx) => advancesTakenOff(tx, [advanceId]))).get(advanceId),
    ).toMatchObject({ saleId });

    const changed = await pressChange(
      venue().app,
      adminCookie,
      `/api/transactions/${invoiceSaleId}/customer-change`,
      {
        submissionId: randomUUID(),
        recipient: {
          taxId: CUSTOMER_TAX_ID,
          legalName: "Acme Foods SL",
          address: "Calle Mayor 2, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      },
    );

    expect(changed.status, JSON.stringify(changed.json)).toBe(200);
    const [r4, ...more] = await correctivesAgainst(invoiceSaleId);
    expect(more).toEqual([]);
    expect(await filedAs(r4!.id)).toEqual({
      kind: "R4 S",
      total: "22.00",
      names: [await numberOf(invoiceSaleId)],
    });
    await expectBackedOut(saleId, invoiceSaleId, {
      kind: "R4 I",
      names: [await numberOf(r4!.id)],
    });
  });

  it("the Fiscal filing page's replacement for AEAT's future-date refusal files an R5 at €22.00, and the table's ticket still backs it out", async () => {
    const { saleId, advanceId } = await exampleTable("cash");
    const managementCookie = await inTx(venue(), async (tx) => {
      const { token } = await startManagementSession(tx, {
        method: "password",
        personId: venue().adminId,
      });
      await setFreshManagementSignIn(tx, token);
      return `${MANAGEMENT_COOKIE}=${token}`;
    });
    const record = await inTx(venue(), (tx) => refusedWithCaseOpen(tx, advanceId, new Date()));
    // The default policy, as production mounts it.
    const app = new Hono();
    mountRecordRemedies(
      app,
      {
        db: venue().db,
        recordGeneration: {
          nodeId: venue().cfg.nodeId,
          environment: "preproduction",
          clock: venue().clock,
          requireClockConfirmed: () => {},
          requireWritable: () => {},
        },
      },
      () => {},
    );

    const answer = await send(
      app,
      managementCookie,
      "POST",
      "/management-api/fiscal-records/remedy",
      {
        ...remedyRequestBody({
          kind: "replacement-invoice",
          caseRecordId: record.recordId,
          recordId: record.recordId,
          actionKey: randomUUID(),
          reason: "AEAT refused the invoice for a future date",
        }),
        operationDate: record.issuedOn,
      },
    );

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [replacement, ...more] = await correctivesAgainst(advanceId);
    expect(more).toEqual([]);
    expect(await filedAs(replacement!.id)).toEqual({
      kind: "R5 S",
      total: "22.00",
      names: [await numberOf(advanceId)],
    });
    await expectBackedOut(saleId, replacement!.id, {
      kind: "R5 I",
      names: [await numberOf(replacement!.id)],
    });
  });
});
