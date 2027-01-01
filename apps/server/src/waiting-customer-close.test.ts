import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { readWaitingCustomers, type WaitingCustomer } from "@waitron/core";
import {
  billPayments,
  invoiceDeliveries,
  invoiceSeries,
  printAgents,
  printJobs,
  sales,
} from "@waitron/db";
import { insertA4Printer, setPrinterListsForTest } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  filedInvoiceOf,
  filedRecipientsOf,
  markAccepted,
  openRefusalsOf,
} from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { MAX_DELIVERY_ATTEMPTS } from "@waitron/printing";
import { saleId as brandSaleId } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { refuseSourcesNotClosing } from "./bill-reopen-close.js";
import { readBillsToCorrect } from "./bill-reopen-state.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { reprintJobOn } from "./print-job-reprint.js";
import { readClosingCorrection } from "./refund-receipt-way.js";
import { paidUncorrected } from "./day-close-reopened.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import {
  capturedPendingPayment,
  inTx,
  partyRevisionOf,
  seatedWith,
  send,
  statusOf,
  type Answer,
} from "./testing/bill-venue.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import {
  adminTillCookie,
  chooseFullInvoice,
  CUSTOMER_TAX_ID,
  pressChange,
} from "./testing/full-invoice-give-back.js";
import { LIGHTHOUSE } from "./testing/moved-deferred-invoice.js";
import { serveSent } from "./testing/serve-line.js";
import {
  billRevisionOf,
  dishesOf,
  lastSaleRowid,
  printBill,
} from "./testing/split-after-print-fixture.js";
import {
  answerNotPaid,
  provisionOldBox,
  standInAgency,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { undeliveredSaleIds } from "./testing/undelivered-alerts.js";
import { receiptPrinter, useDepartmentPrinters } from "./testing/venue-printing.js";
import { storeWaitingCustomer } from "./waiting-customer.js";
import "./errors.js";

let main: AdvanceVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
  setup: async (db) => {
    main = await provisionOldBox(db);
  },
});

// The day close passes over a bill a restore marked, so no test's bill reaches the next test's.
afterEach(() => inTx(main.venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore")));

const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);
const venue = () => main.venue;
const { settled, advances, onAdvance, receipts, ok, reopeningOf, moveToNewBill, moveDish } =
  dayCloseReopenedSteps(() => main);

const HARBOUR = {
  taxId: CUSTOMER_TAX_ID,
  legalName: "Harbour Foods",
  address: "2 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
};
const HARBOUR_FIXED = { ...HARBOUR, legalName: "Harbour Foods International" };

type Customer = WaitingCustomer["customer"];
interface Bill {
  partyId: string;
  tabId: string;
  paymentId: string;
}

/** What the bill was issued as, and the customer waiting on it. */
const CHANGES = {
  "receipt to full": { fullInvoice: false, customer: LIGHTHOUSE },
  "customer A to B": { fullInvoice: true, customer: LIGHTHOUSE },
  "A's name fixed": { fullInvoice: true, customer: HARBOUR_FIXED },
} as const;
type Change = keyof typeof CHANGES;

const printer = (box: AdvanceVenue) =>
  box.venue.db.get<{ id: string }>(
    sql`select receipt_printer_id as id from devices where id = ${box.venue.deviceId}`,
  )!.id;

async function wait(
  billId: string,
  customer: Customer,
  box = main,
  delivery: WaitingCustomer["delivery"] = {
    by: "customer_change",
    way: { medium: "print", printerId: printer(box) },
  },
) {
  const invoiceSaleId = brandSaleId(await on(box).receipts.ownSale(billId));
  await inTx(box.venue, (tx) =>
    storeWaitingCustomer(tx, billId, {
      invoiceSaleId,
      customer,
      askedBy: box.venue.operatorId,
      approvedBy: box.venue.adminId,
      delivery,
      files: customer === HARBOUR_FIXED ? "corrected" : "new",
    }),
  );
}

/** A table's bill of `names`, paid in cash and reopened. */
async function reopened(
  fullInvoice: boolean,
  names = ["Octopus", "Croquettes"],
  total = "30.00",
  box = main,
): Promise<Bill> {
  const party = await seatedWith(box.venue, ...names);
  if (fullInvoice) await chooseFullInvoice(box.venue, party.tabId);
  const paymentId = await on(box).settled.pay(party.tabId, "cash", total);
  await on(box).reopen(party.tabId);
  return { ...party, paymentId };
}

/** A €30.00 bill of Octopus and Croquettes, paid and reopened, `change`'s customer waiting on it. */
async function waitingOn(change: Change, box = main): Promise<Bill> {
  const { fullInvoice, customer } = CHANGES[change];
  const bill = await reopened(fullInvoice, undefined, undefined, box);
  await wait(
    bill.tabId,
    customer,
    box,
    fullInvoice ? undefined : { by: "full_invoice", way: { medium: "receipt" } },
  );
  return bill;
}

/** An address chosen at the change. */
const byEmail = (change: Change, recipient: string): WaitingCustomer["delivery"] => {
  const way = { medium: "email", recipient } as const;
  return CHANGES[change].fullInvoice
    ? { by: "customer_change", way }
    : { by: "full_invoice", way: { ...way, personId: venue().operatorId } };
};

const waitingFor = async (billId: string, box = main) =>
  (await inTx(box.venue, (tx) => readWaitingCustomers(tx, [billId]))).get(billId)?.customer ?? null;

const press = (billId: string, fields: object = {}, box = main) =>
  pressClose(box.venue, box.venue.cookie, billId, { ...fields });

async function thenClose(tabId: string, action: Promise<Answer>) {
  await okd(action);
  await okd(press(tabId));
}

const closeBy = async (billId: string, how: string, more: object = {}, app = venue().app) =>
  send(app, venue().cookie, "POST", `/api/working-orders/${billId}/close-reopened`, {
    how,
    expectedRevision: await billRevisionOf(venue(), billId),
    ...more,
  });

const keepAsTip = (billId: string, overpaid: string) =>
  send(venue().app, venue().cookie, "POST", `/api/working-orders/${billId}/overpaid/keep-as-tip`, {
    submissionId: randomUUID(),
    overpaid,
  });

/** One look of the next business day's close, which must fail on nothing. */
async function dayClose(billId: string, box = main) {
  serveSent(box.venue, billId);
  const job = newDayCloseJob(box.venue, { at: (await on(box).nextDayClose()).at });
  expect(await job.pass()).toBeNull();
}

type Filed = [type: string, cents: number, leaves: number | null, customer: Customer | null];

/** Every sale filed since `rowid`, oldest first: its record's invoice type, its total, the total a
 * restated invoice is left at, and the customer it names, whom its record names too. */
async function filedSince(rowid: number, { venue } = main): Promise<Filed[]> {
  const rows = await venue.db
    .select()
    .from(sales)
    .where(sql`${sales}.rowid > ${rowid}`)
    .orderBy(sql`${sales}.rowid`);
  return rows.map((sale) => {
    const customer =
      sale.counterpartyTaxId === null
        ? null
        : {
            taxId: sale.counterpartyTaxId,
            legalName: sale.counterpartyLegalName!,
            address: sale.counterpartyAddress!,
            countryCode: sale.counterpartyCountryCode!,
          };
    expect(filedRecipientsOf(venue.db, sale.id)).toEqual(
      customer === null ? [] : [{ name: customer.legalName, taxId: customer.taxId }],
    );
    const record = filedInvoiceOf(venue.db, sale.id);
    expect(record.total).toBe(((sale.restatedTotal ?? sale.total) / 100).toFixed(2));
    return [record.kind, sale.total, sale.restatedTotal, customer];
  });
}

/** What `work` files. */
async function filedBy(work: () => Promise<unknown>, box = main): Promise<Filed[]> {
  const before = lastSaleRowid(box.venue);
  await work();
  return filedSince(before, box);
}

const lastSaleId = () =>
  venue().db.get<{ id: string }>(sql`select id from sales order by rowid desc limit 1`)!.id;

const okd = async (answer: Promise<Answer>) => ok(await answer);

/** The documents `change` files for its customer at `cents`, after the dishes' own correction. */
function customerDocuments(change: Change, cents: number): Filed[] {
  if (change === "A's name fixed") return [["R4", 0, cents, HARBOUR_FIXED]];
  const credit: Filed =
    change === "receipt to full" ? ["F2", -cents, null, null] : ["R4", -cents, null, HARBOUR];
  return [credit, ["F1", cents, null, LIGHTHOUSE]];
}

/** The dishes' own correction, of the receipt or the full invoice. */
const dishes = (change: Change, cents: number, leaves: number | null): Filed =>
  CHANGES[change].fullInvoice ? ["R1", cents, leaves, HARBOUR] : ["R5", cents, leaves, null];

const discounted = ({ tabId }: Bill) => okd(settled.discountDish(tabId, "Octopus", "9.50"));

/** Each way a waiting bill ends: what staff do first, which files nothing, and what then closes it. */
const ENDS: {
  then: string;
  first?: (bill: Bill) => Promise<unknown>;
  close: (bill: Bill) => Promise<unknown>;
  dishes?: [cents: number, leaves: number | null];
  leaves: number;
}[] = [
  { then: "the button is pressed", close: ({ tabId }) => okd(press(tabId)), leaves: 3000 },
  { then: "the day closes", close: ({ tabId }) => dayClose(tabId), leaves: 3000 },
  {
    then: "9.50 comes off and is refunded",
    first: discounted,
    close: ({ tabId, paymentId }) => thenClose(tabId, settled.refund(tabId, paymentId, "9.50")),
    dishes: [-950, 2050],
    leaves: 2050,
  },
  {
    then: "9.50 comes off and is kept as a tip",
    first: discounted,
    close: ({ tabId }) => thenClose(tabId, keepAsTip(tabId, "9.50")),
    dishes: [-950, 2050],
    leaves: 2050,
  },
  {
    then: "a 5.00 dish is added and paid",
    first: ({ partyId, tabId }) => receipts.sendDish(partyId, tabId),
    close: ({ tabId }) => settled.pay(tabId, "cash", "5.00"),
    dishes: [500, 3500],
    leaves: 3500,
  },
  {
    then: "Croquettes are cancelled before preparation and 10.00 refunded",
    first: async ({ tabId }) => {
      await onAdvance.cancel(tabId, "Croquettes");
      expect(
        venue().db
          .all(sql`select requested_by, reduction, preparation_started, reason_id from adjustments
          where working_order_id = ${tabId} and action = 'cancel'`),
      ).toEqual([
        {
          requested_by: venue().operatorId,
          reduction: 1000,
          preparation_started: 0,
          reason_id: expect.any(String),
        },
      ]);
    },
    close: ({ tabId, paymentId }) => thenClose(tabId, settled.refund(tabId, paymentId, "10.00")),
    dishes: [-1000, 2000],
    leaves: 2000,
  },
  {
    then: "every dish is cancelled and 30.00 refunded",
    first: async ({ tabId }) => {
      for (const dish of ["Octopus", "Croquettes"]) await onAdvance.cancel(tabId, dish);
    },
    close: ({ tabId, paymentId }) => thenClose(tabId, settled.refund(tabId, paymentId, "30.00")),
    dishes: [-3000, null],
    leaves: 0,
  },
];
const GRID = ENDS.flatMap((end) =>
  (Object.keys(CHANGES) as Change[]).map((change) => ({ ...end, change })),
);

/** Refunds the 54.95 cut from a 55.00 full invoice whose name is fixed, typing an address: every
 * document names the same customer, so each goes there. */
async function emailsAllOnceCut(tabId: string, paymentId: string) {
  const app = venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
  const receipt = { medium: "email", recipient: "a@example.test" };
  const refund = async () => {
    await okd(settled.refund(tabId, paymentId, "54.95", { overpaid: true, app }));
    await okd(pressClose({ db: venue().db, app }, venue().cookie, tabId, { receipt }));
  };
  expect(await filedBy(refund)).toEqual([
    ["R1", -5495, null, HARBOUR],
    ["R4", -5, null, HARBOUR],
    ["F1", 5, null, HARBOUR_FIXED],
  ]);
  const last = venue().db.all<{ id: string }>(
    sql`select id from sales order by rowid desc limit 3`,
  );
  for (const { id } of last)
    expect(await receipts.emailedTo(id)).toEqual([{ recipient: "a@example.test" }]);
}

describe("a customer waiting on a reopened bill", () => {
  it.each(GRID)("$change, then $then: files each document once, in order", async (cell) => {
    const { change, first, close, leaves } = cell;
    const bill = await waitingOn(change);
    expect(await filedBy(async () => first?.(bill))).toEqual([]);
    expect(await waitingFor(bill.tabId)).toEqual(CHANGES[change].customer);

    expect(await filedBy(() => close(bill))).toEqual([
      ...(cell.dishes === undefined ? [] : [dishes(change, ...cell.dishes)]),
      ...(leaves === 0 ? [] : customerDocuments(change, leaves)),
    ]);

    expect(await waitingFor(bill.tabId)).toBeNull();
    expect(await statusOf(venue(), bill.tabId)).toBe("settled");
  });

  it("files nothing at a second press, nor at the same press sent again after a lost answer", async () => {
    const { tabId } = await waitingOn("customer A to B");
    const sent = {
      submissionId: randomUUID(),
      revision: await billRevisionOf(venue(), tabId),
      shownInvoice: { taxId: LIGHTHOUSE.taxId },
    };
    expect(await filedBy(() => okd(press(tabId, sent)))).toHaveLength(2);

    expect(
      await filedBy(async () => {
        ok(await press(tabId, sent));
        ok(await press(tabId, { ...sent, submissionId: randomUUID() }));
      }),
    ).toEqual([]);
  });

  it("allows No reason before preparation on a reopened invoice", async () => {
    const { tabId } = await waitingOn("customer A to B");
    const { db, app, cookie } = venue();
    const dish = (await dishesOf(venue(), tabId)).find((line) => line.name === "Croquettes")!;
    ok(await cancelItemHttp(db, app, cookie, tabId, dish.lineNo));
    expect(await waitingFor(tabId)).toEqual(LIGHTHOUSE);
    expect((await onAdvance.balance(tabId)).overpaid).toBe("10.00");
    expect(
      db.all(sql`select requested_by, reason_id, reason_name, policy_snapshot, reduction,
      preparation_started from adjustments where working_order_id = ${tabId} and action = 'cancel'`),
    ).toEqual([
      {
        requested_by: venue().operatorId,
        reason_id: null,
        reason_name: null,
        policy_snapshot: null,
        reduction: 1000,
        preparation_started: 0,
      },
    ]);
  });

  it("takes a 10.00 dish moved to a new bill off first, then invoices that bill to the new customer", async () => {
    const { tabId } = await waitingOn("customer A to B");
    let newBill!: string;
    expect(await filedBy(async () => (newBill = await moveToNewBill(tabId)))).toEqual([]);

    expect(await filedBy(() => settled.pay(newBill, "cash", "10.00"))).toEqual([
      ["R4", -1000, 2000, HARBOUR],
      ...customerDocuments("customer A to B", 2000),
      ["F1", 1000, null, LIGHTHOUSE],
    ]);
    expect(await waitingFor(tabId)).toBeNull();
  });

  it("cancels the invoice and issues another for a name fix once 55.00 is cut to 0.05, all sent to the address typed", async () => {
    const names = ["Octopus", "Croquettes"];
    const party = await seatedWith(venue(), ...names, "Octopus");
    await receipts.sendDish(party.partyId, party.tabId);
    await chooseFullInvoice(venue(), party.tabId);
    const paymentId = await settled.pay(party.tabId, "cash", "55.00");
    await onAdvance.reopen(party.tabId);
    await wait(party.tabId, HARBOUR_FIXED);
    ok(await settled.billDiscount(party.tabId, "54.95"));

    await emailsAllOnceCut(party.tabId, paymentId);
  });
});

const agency = standInAgency();

describe.each<Change>(["customer A to B", "A's name fixed"])("a refused invoice: %s", (change) => {
  const asAccepted = [dishes(change, -950, 2050), ...customerDocuments(change, 2050)];
  const asRefused: Filed[] = [["R4", -950, 2050, CHANGES[change].customer]];
  const unanswered = change === "A's name fixed" ? ["0.00", 2] : ["20.50", 3];

  // Before the answer nobody can tell: the papers are an accepted invoice's, and the cases stay open.
  it.each([
    ["refused", "Refund", asRefused, ["20.50", 0]],
    ["refused", "the day close", asRefused, ["20.50", 0]],
    ["accepted", "Refund", asAccepted, ["20.50", 0]],
    ["unanswered", "Refund", asAccepted, unanswered],
    ["unanswered", "the day close", asAccepted, unanswered],
  ])("%s, 9.50 taken off, %s then closed", async (answer, how, papers, [holds, cases]) => {
    await agency.file(main);
    const [others, before] = [Number(agency.holds(main)), lastSaleRowid(venue())];
    const bill = await waitingOn(change);
    if (answer !== "accepted") agency.refuse(main, await receipts.ownSale(bill.tabId));
    if (answer !== "unanswered") await agency.file(main);
    await discounted(bill);
    const refund = () => settled.refund(bill.tabId, bill.paymentId, "9.50");
    if (how === "Refund") expect(await filedBy(() => okd(refund()))).toEqual([]);
    const close = () => (how === "Refund" ? okd(press(bill.tabId)) : dayClose(bill.tabId));
    expect(await filedBy(close)).toEqual(papers);
    expect(await filedBy(close)).toEqual([]);
    if (how === "Refund") expect(await filedBy(refund)).toEqual([]);
    const ids = sql`select id, counterparty_legal_name as name from sales where rowid > ${before}`;
    const filed = venue().db.all<{ id: string; name: string }>(ids);
    for (const { id, name } of filed)
      if (answer === "unanswered" && name === HARBOUR.legalName) agency.refuse(main, id);
    await agency.file(main);
    expect((Number(agency.holds(main)) - others).toFixed(2)).toBe(holds);
    expect(openRefusalsOf(venue().db, filed)).toEqual({ cases, alerts: 0 });
  });
});

it.each<[Change, string, Filed]>([
  ["receipt to full", "9.50", ["R5", -950, 2050, null]],
  ["customer A to B", "29.95", ["R1", -2995, null, HARBOUR]],
])(
  "refused, %s, %s off: the dishes' correction names no new customer",
  async (change, off, first) => {
    const { tabId, paymentId } = await waitingOn(change);
    agency.refuse(main, await receipts.ownSale(tabId));
    await agency.file(main);
    ok(await settled.billDiscount(tabId, off));
    const refund = () => thenClose(tabId, settled.refund(tabId, paymentId, off));
    expect(await filedBy(refund)).toEqual([first, ...customerDocuments(change, 3000 + first[1])]);
  },
);

describe("closing a bill whose only change is its waiting customer", () => {
  const EMAIL = "guest@example.test";
  const emailing = () => venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });

  /** The bill cut by 9.50 at an earlier close, so it is overpaid with no dish changed since. */
  async function overpaid(): Promise<Bill> {
    const bill = await reopened(true);
    await discounted(bill);
    ok(await onAdvance.close(bill.tabId));
    await onAdvance.reopen(bill.tabId);
    await wait(bill.tabId, LIGHTHOUSE);
    return bill;
  }

  /** The bill printed, still to be paid. */
  async function unpaid(): Promise<Bill> {
    const party = await seatedWith(venue(), "Octopus", "Croquettes");
    await chooseFullInvoice(venue(), party.tabId);
    serveSent(venue(), party.tabId);
    ok(await printBill(venue(), party, party.tabId));
    await onAdvance.reopen(party.tabId);
    await wait(party.tabId, LIGHTHOUSE);
    return { ...party, paymentId: "" };
  }

  const paid = () => waitingOn("customer A to B");

  it.each<[string, () => Promise<Bill>, (bill: Bill) => Promise<unknown>, number, string]>([
    ["Print", paid, ({ tabId }) => okd(closeBy(tabId, "print")), 3000, "printed"],
    [
      "Email",
      paid,
      ({ tabId }) =>
        okd(closeBy(tabId, "email", { recipient: EMAIL, requestKey: randomUUID() }, emailing())),
      3000,
      "emailed",
    ],
    ["a payment", unpaid, ({ tabId }) => settled.pay(tabId, "cash", "30.00"), 3000, "printed"],
    [
      "Refund",
      overpaid,
      ({ tabId, paymentId }) => thenClose(tabId, settled.refund(tabId, paymentId, "9.50")),
      2050,
      "printed",
    ],
    [
      "Keep as tip",
      overpaid,
      ({ tabId }) => thenClose(tabId, keepAsTip(tabId, "9.50")),
      2050,
      "printed",
    ],
  ])(
    "%s followed by closing files the customer's documents and sends the new invoice the way asked at the change, or to the address typed",
    async (...row) => {
      const [, setUp, close, cents, how] = row;
      const bill = await setUp();

      expect(await filedBy(() => close(bill))).toEqual(customerDocuments("customer A to B", cents));

      expect(await waitingFor(bill.tabId)).toBeNull();
      expect(await statusOf(venue(), bill.tabId)).toBe("settled");
      expect(reopeningOf(bill.tabId)).toMatchObject({ how, filed: null });
      const newInvoice = lastSaleId();
      expect({
        printers: receipts.printersOf(newInvoice),
        emails: await receipts.emailedTo(newInvoice),
      }).toEqual(
        how === "emailed"
          ? { printers: [], emails: [{ recipient: EMAIL }] }
          : { printers: [{ printerId: printer(main) }], emails: [] },
      );
    },
  );

  it("refuses Close, no changes from a till that missed a fix of the same customer", async () => {
    const { tabId } = await waitingOn("A's name fixed");

    expect(
      await filedBy(async () =>
        expect(await closeBy(tabId, "unchanged")).toMatchObject({
          status: 409,
          json: { code: "bill.changed_since_last_close" },
        }),
      ),
    ).toEqual([]);
    expect(await waitingFor(tabId)).toEqual(HARBOUR_FIXED);
    expect(await statusOf(venue(), tabId)).toBe("open");
  });
});

describe("where a reopened bill's documents go when it closes with a customer waiting", () => {
  const KNOWN = "known@example.test";
  const TYPED = "typed@example.test";
  const EMAIL = { medium: "email", recipient: TYPED };
  const PRINT = { medium: "print" };
  type Close = "email" | "print" | "no choice" | "day close";

  let office: string;
  beforeAll(async () => {
    office = await inTx(venue(), async (tx) => {
      const [agent] = await tx
        .insert(printAgents)
        .values({ name: "Office agent", tokenHash: randomUUID() })
        .returning({ id: printAgents.id });
      return insertA4Printer(tx, { agentId: agent!.id });
    });
  });

  /** Where each sale filed since `rowid` went, oldest first: the address, the printer, or only listed
   * under Alerts. */
  async function wentSince(rowid: number, department?: string): Promise<string[]> {
    const named = new Map([
      [printer(main), "till"],
      [office, "office"],
      [department, "department"],
    ]);
    const filed = venue().db.all<{ id: string }>(
      sql`select id from sales where rowid > ${rowid} order by rowid`,
    );
    const went = [];
    for (const { id } of filed) {
      const attempts = await venue()
        .db.select()
        .from(invoiceDeliveries)
        .where(eq(invoiceDeliveries.saleId, id));
      const sent = attempts.filter(({ status }) => status !== "failed");
      const jobs = receipts.printersOf(id).map(({ printerId }) => named.get(printerId)!);
      const ways = [...sent.flatMap(({ recipient }) => recipient ?? []), ...jobs];
      went.push(...(ways.length > 0 || attempts.length === 0 ? ways : ["listed"]));
    }
    return went;
  }

  const noPrinter = () => {
    const [id, device] = [printer(main), venue().deviceId];
    venue().db.run(sql`update devices set receipt_printer_id = null where id = ${device}`);
    onTestFinished(() => {
      venue().db.run(sql`update devices set receipt_printer_id = ${id} where id = ${device}`);
    });
  };

  function mayNotPrint() {
    const { db, deviceId } = venue();
    const { id, capabilities } = db.get<{ id: string; capabilities: string }>(
      sql`select p.id, p.capabilities from devices d
        join device_profiles p on p.id = d.device_profile_id where d.id = ${deviceId}`,
    )!;
    const set = (value: string) =>
      void db.run(sql`update device_profiles set capabilities = ${value} where id = ${id}`);
    const allowed = JSON.parse(capabilities) as string[];
    expect(allowed).toContain("print-receipt");
    set(JSON.stringify(allowed.filter((action) => action !== "print-receipt")));
    onTestFinished(() => set(capabilities));
  }

  /** Closes the bill with Print, filing `went.length` documents: where each went, those that went
   * nowhere listed under Alerts, and what the till is told of the last one. */
  async function printsTo(tabId: string, went: string[]) {
    const before = lastSaleRowid(venue());
    const answer = await closeBy(tabId, "print");
    ok(answer);
    expect(await wentSince(before)).toEqual(went);
    const filed = venue().db.all<{ id: string }>(
      sql`select id from sales where rowid > ${before} order by rowid`,
    );
    const alerted = await undeliveredSaleIds(venue());
    expect(filed.map(({ id }) => alerted.includes(id))).toEqual(went.map((to) => to === "listed"));
    expect(answer.json).toMatchObject({
      invoice: { invoiceNumber: expect.any(String) },
      correction: {
        saleId: filed.at(-1)!.id,
        fullInvoice: true,
        way: went.at(-1) === "listed" ? "listed" : "printed",
      },
    });
    expect(await waitingFor(tabId)).toBeNull();
    expect(await statusOf(venue(), tabId)).not.toBe("open");
  }

  /** Sends €9.50 back on a bill cut by it, or lets the day close; where its documents went. */
  async function closing(bill: Bill, close: Close, canEmail = true): Promise<string[]> {
    const app = venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(canEmail) });
    const receipt = { email: EMAIL, print: PRINT }[close as string];
    const before = lastSaleRowid(venue());
    if (close !== "day close") {
      const { tabId, paymentId } = bill;
      await okd(settled.refund(tabId, paymentId, "9.50", { overpaid: true, app }));
      await okd(pressClose({ db: venue().db, app }, venue().cookie, tabId, { receipt }));
      return wentSince(before);
    }
    const { printsOn } = await useDepartmentPrinters(venue());
    await dayClose(bill.tabId);
    return wentSince(before, printsOn);
  }

  /** `change`'s bill, its receipt emailed to the known address when `known`, cut by 9.50. */
  async function cut(change: Change, known: boolean, delivery: WaitingCustomer["delivery"]) {
    const { fullInvoice, customer } = CHANGES[change];
    const bill = await reopened(fullInvoice);
    if (known) await receipts.email(await receipts.ownSale(bill.tabId), KNOWN);
    await wait(bill.tabId, customer, main, delivery);
    await discounted(bill);
    return bill;
  }

  // The dishes' correction, then the customer's documents, the new invoice last.
  it.each<[Change, Close, boolean, string[]]>([
    ["receipt to full", "email", true, [KNOWN, "till", TYPED]],
    ["customer A to B", "email", true, [KNOWN, KNOWN, TYPED]],
    ["A's name fixed", "email", true, [TYPED, TYPED]],
    ["receipt to full", "print", true, ["till", "till", "till"]],
    ["customer A to B", "print", true, ["till", "till", "till"]],
    ["A's name fixed", "print", true, ["till", "till"]],
    ["receipt to full", "no choice", true, [KNOWN, "till", "till"]],
    ["customer A to B", "no choice", true, [KNOWN, KNOWN, "till"]],
    ["receipt to full", "day close", false, ["department", "department", "department"]],
    ["customer A to B", "day close", false, ["department", "department", "department"]],
    ["A's name fixed", "day close", false, ["department", "department"]],
    ["customer A to B", "day close", true, ["department", "department", "department"]],
  ])("%s, %s (the first document emailed: %s): %j", async (change, close, known, went) => {
    expect(await closing(await cut(change, known, null), close)).toEqual(went);
  });

  it.each(Object.keys(CHANGES) as Change[])(
    "lists every document on a till with no printer: %s",
    async (change) => {
      const bill = await cut(change, false, null);
      noPrinter();
      const before = lastSaleRowid(venue());
      const went = await closing(bill, "print");
      expect(went).toEqual(
        change === "A's name fixed" ? ["listed", "listed"] : ["listed", "listed", "listed"],
      );
      const filed = venue().db.all<{ id: string }>(
        sql`select id from sales where rowid > ${before} order by rowid`,
      );
      const alerted = await undeliveredSaleIds(venue());
      expect(filed.filter(({ id }) => !alerted.includes(id))).toEqual([]);
    },
  );

  it.each(Object.keys(CHANGES) as Change[])(
    "closes with Print on a till with no printer, listing every document: %s",
    async (change) => {
      const { tabId } = await cut(change, false, null);
      noPrinter();
      await printsTo(
        tabId,
        change === "A's name fixed" ? ["listed", "listed"] : ["listed", "listed", "listed"],
      );
    },
  );

  it.each([
    ["a changed customer", true],
    ["a receipt becoming a full invoice", false],
  ])("prints on the office printer chosen for %s, on a till with none", async (_, fullInvoice) => {
    const { tabId } = await reopened(fullInvoice);
    const personId = venue().operatorId;
    const chosen = fullInvoice
      ? { by: "customer_change" as const, way: { medium: "print" as const, printerId: office } }
      : {
          by: "full_invoice" as const,
          way: { medium: "a4" as const, pagePrinterId: office, personId },
        };
    await wait(tabId, LIGHTHOUSE, main, chosen);
    noPrinter();
    const before = lastSaleRowid(venue());
    await okd(closeBy(tabId, "print"));
    expect((await wentSince(before)).at(-1)).toBe("office");
  });

  /** Makes the office printer the till's own for full invoices. */
  async function invoicesOnOffice() {
    const { db, deviceId } = venue();
    const { profileId, own } = db.get<{ profileId: string; own: string | null }>(
      sql`select device_profile_id as "profileId", invoice_printer_id as own
        from devices where id = ${deviceId}`,
    )!;
    const invoicesOn = async (printerId: string | null, ids: string[]) => {
      db.run(sql`update devices set invoice_printer_id = ${printerId} where id = ${deviceId}`);
      const lists = { invoice: { ids, defaultId: null } };
      await inTx(venue(), (tx) => setPrinterListsForTest(tx, profileId, lists));
    };
    await invoicesOn(office, [office, printer(main)]);
    onTestFinished(() => invoicesOn(own, []));
  }

  /** `change`'s bill, no printer chosen, on a till that has lost its receipt printer since the bill
   * was printed. It prints full invoices on the office printer, and may on the receipt printer it lost. */
  async function onOfficeTill(change: Change, dishCut: boolean) {
    await invoicesOnOffice();
    const { fullInvoice, customer } = CHANGES[change];
    const bill = await seatedWith(venue(), "Octopus", "Croquettes");
    if (fullInvoice)
      await chooseFullInvoice(venue(), bill.tabId, { medium: "a4", pagePrinterId: office });
    await okd(printBill(venue(), bill, bill.tabId, true));
    await onAdvance.reopen(bill.tabId);
    noPrinter();
    await wait(bill.tabId, customer, main, null);
    if (dishCut) await okd(settled.discountDish(bill.tabId, "Octopus", "9.50"));
    return bill;
  }

  it.each<[Change, string[]]>([
    ["customer A to B", ["office", "office"]],
    ["A's name fixed", ["office"]],
  ])(
    "prints where the first invoice printed when staff chose no printer: %s",
    async (change, went) => {
      const { tabId } = await onOfficeTill(change, false);
      const before = lastSaleRowid(venue());
      await okd(closeBy(tabId, "print"));
      expect(await wentSince(before)).toEqual(went);
    },
  );

  it.each<[Change, boolean, string[]]>([
    ["receipt to full", false, ["listed", "listed"]],
    ["customer A to B", true, ["listed", "office", "office"]],
    ["A's name fixed", true, ["listed", "office"]],
  ])(
    "lists only the papers that need the receipt printer the till lacks: %s (a dish cut: %s)",
    async (change, dishCut, went) => {
      await printsTo((await onOfficeTill(change, dishCut)).tabId, went);
    },
  );

  function officeSwitchedOff() {
    const { db } = venue();
    db.run(sql`update printers set active = 0 where id = ${office}`);
    onTestFinished(() => void db.run(sql`update printers set active = 1 where id = ${office}`));
  }

  it.each([
    ["has none", false, ["listed", "listed", "listed"]],
    ["has a receipt printer", true, ["till", "till", "listed"]],
  ])(
    "lists the invoice whose office printer is switched off, on a till that %s",
    async (_, hasReceiptPrinter, went) => {
      const way = { medium: "print", printerId: office } as const;
      const { tabId } = await cut("customer A to B", false, { by: "customer_change", way });
      if (!hasReceiptPrinter) noPrinter();
      officeSwitchedOff();
      await printsTo(tabId, went);
    },
  );

  it.each<[Change, string]>([
    ["receipt to full", "nothing"],
    ["customer A to B", "nothing"],
    ["A's name fixed", "nothing"],
    ["customer A to B", "till"],
    ["A's name fixed", "till"],
    ["customer A to B", "office"],
    ["receipt to full", "office"],
  ])(
    "queues no print job on a till that may not print, listing every document: %s, %s chosen",
    async (change, chosen) => {
      const personId = venue().operatorId;
      const printerId = chosen === "till" ? printer(main) : office;
      const { tabId } = await cut(
        change,
        false,
        chosen === "nothing"
          ? null
          : change === "receipt to full"
            ? { by: "full_invoice", way: { medium: "a4", pagePrinterId: office, personId } }
            : { by: "customer_change", way: { medium: "print", printerId } },
      );
      mayNotPrint();
      const jobs = () => venue().db.select().from(printJobs);
      const before = (await jobs()).length;
      await printsTo(
        tabId,
        change === "A's name fixed" ? ["listed", "listed"] : ["listed", "listed", "listed"],
      );
      expect(await jobs()).toHaveLength(before);
    },
  );

  it("queues nothing on the till's own office printer when the till may not print", async () => {
    const { tabId } = await onOfficeTill("customer A to B", false);
    mayNotPrint();
    await printsTo(tabId, ["listed", "listed"]);
  });

  it.each<[Change, boolean, string[]]>([
    ["customer A to B", false, ["listed", TYPED]],
    ["customer A to B", true, ["listed", "listed", TYPED]],
    ["receipt to full", true, ["listed", "listed", TYPED]],
    ["A's name fixed", true, [TYPED, TYPED]],
  ])(
    "emails the new invoice from a till that may not print, queueing no print job and listing the rest: %s (a dish cut: %s)",
    async (change, dishCut, went) => {
      const { tabId } = await onOfficeTill(change, dishCut);
      mayNotPrint();
      const app = venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
      const jobs = () => venue().db.select().from(printJobs);
      const [before, queued] = [lastSaleRowid(venue()), (await jobs()).length];
      const sent = { recipient: TYPED, requestKey: randomUUID() };
      await okd(closeBy(tabId, "email", sent, app));
      expect(await wentSince(before)).toEqual(went);
      expect(await jobs()).toHaveLength(queued);
      const filed = venue().db.all<{ id: string }>(
        sql`select id from sales where rowid > ${before} order by rowid`,
      );
      const alerted = await undeliveredSaleIds(venue());
      expect(filed.map(({ id }) => alerted.includes(id))).toEqual(
        went.map((to) => to === "listed"),
      );
    },
  );

  it.each([
    ["may print", ["office"]],
    ["may not print", ["listed"]],
  ])(
    "sends the correction of the full invoice whose dish the emailed bill took: a till that %s",
    async (may, went) => {
      await invoicesOnOffice();
      const party = await seatedWith(venue(), "Octopus", "Croquettes", "Small beer");
      const to = await moveToNewBill(party.tabId, 3);
      await chooseFullInvoice(venue(), party.tabId, { medium: "a4", pagePrinterId: office });
      await okd(printBill(venue(), party, party.tabId, true));
      await okd(printBill(venue(), party, to, true));
      for (const id of [to, party.tabId]) await onAdvance.reopen(id);
      await moveDish(party.tabId, to, 2);
      if (may === "may not print") mayNotPrint();
      const app = venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
      const before = lastSaleRowid(venue());
      await okd(closeBy(to, "email", { recipient: TYPED, requestKey: randomUUID() }, app));
      expect(await wentSince(before)).toEqual([...went, TYPED]);
    },
  );

  it("still prints the old customer's credit on the office printer when a till that may print emails", async () => {
    const { tabId } = await onOfficeTill("customer A to B", false);
    const app = venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
    const before = lastSaleRowid(venue());
    await okd(closeBy(tabId, "email", { recipient: TYPED, requestKey: randomUUID() }, app));
    expect(await wentSince(before)).toEqual(["office", TYPED]);
  });

  it("refuses Email once this box cannot send email, filing nothing", async () => {
    const way = { medium: "print", printerId: office } as const;
    const { tabId } = await cut("customer A to B", false, { by: "customer_change", way });
    noPrinter();
    officeSwitchedOff();
    const before = lastSaleRowid(venue());
    const sent = { recipient: TYPED, requestKey: randomUUID() };
    expect(await closeBy(tabId, "email", sent)).toMatchObject({
      status: 409,
      json: { code: "invoice_delivery.email_unavailable" },
    });
    expect(await filedSince(before)).toEqual([]);
    expect(await statusOf(venue(), tabId)).toBe("open");
  });

  it.each<[Change, Close, string[]]>([
    ["receipt to full", "print", ["till", "till", "office"]],
    ["customer A to B", "print", ["till", "till", "office"]],
    ["receipt to full", "day close", ["department", "department", "office"]],
    ["customer A to B", "day close", ["department", "department", "office"]],
  ])(
    "prints only the new invoice on the office printer chosen: %s, %s",
    async (change, close, went) => {
      const personId = venue().operatorId;
      const bill = await cut(
        change,
        false,
        change === "receipt to full"
          ? { by: "full_invoice", way: { medium: "a4", pagePrinterId: office, personId } }
          : { by: "customer_change", way: { medium: "print", printerId: office } },
      );
      expect(await closing(bill, close)).toEqual(went);
    },
  );

  it("prints the new invoice's failed original again on an unchanged reopened bill, never the cancelled invoice's", async () => {
    const { db } = venue();
    const { receiptCopy: copy, status } = printJobs;
    const jobs = (saleId: string) =>
      db.select({ copy, status }).from(printJobs).where(eq(printJobs.saleId, saleId));
    const exhaust = async () => {
      await db.update(printJobs).set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS });
      const reportedAt = new Date().toISOString();
      await db.update(invoiceDeliveries).set({ status: "failed", reportedAt });
    };
    const { tabId } = await reopened(true);
    const old = await receipts.ownSale(tabId);
    await exhaust();
    const before = await jobs(old);
    await wait(tabId, LIGHTHOUSE);
    await okd(closeBy(tabId, "print"));
    const newInvoice = lastSaleId();
    await exhaust();
    await onAdvance.reopen(tabId);
    expect(await filedBy(() => okd(closeBy(tabId, "print")))).toEqual([]);

    expect(await jobs(old)).toEqual(before);
    expect(await jobs(newInvoice)).toEqual([
      { copy: false, status: "failed" },
      { copy: false, status: "queued" },
    ]);
  });

  /** Closes `tabId` with Print on a till with no printer, filing nothing, then assigns it one. */
  async function closedWithNoPrinter(tabId: string, assigned: string) {
    const { db, deviceId } = venue();
    const on = (id: string | null) =>
      void db.run(sql`update devices set receipt_printer_id = ${id} where id = ${deviceId}`);
    onTestFinished(() => on(assigned));
    on(null);
    expect(await filedBy(() => okd(closeBy(tabId, "print")))).toEqual([]);
    on(assigned);
  }
  const jobsOf = (saleId: string) =>
    venue()
      .db.select({ copy: printJobs.receiptCopy, status: printJobs.status })
      .from(printJobs)
      .where(eq(printJobs.saleId, saleId))
      .orderBy(sql`rowid`);

  it("prints a full invoice's original, never printed, by the delivery its closed bill offers", async () => {
    const { db, cookie, app, deviceId } = venue();
    const assigned = printer(main);
    const bill = await seatedWith(venue(), "Octopus", "Croquettes");
    const { tabId } = bill;
    await chooseFullInvoice(venue(), tabId);
    await okd(printBill(venue(), bill, tabId, true));
    await onAdvance.reopen(tabId);
    const saleId = await receipts.ownSale(tabId);
    await db.update(printJobs).set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS });
    const reportedAt = new Date().toISOString();
    await db.update(invoiceDeliveries).set({ status: "failed", reportedAt });
    await closedWithNoPrinter(tabId, assigned);
    const invoicesOn = (id: string | null) =>
      void db.run(sql`update devices set invoice_printer_id = ${id} where id = ${deviceId}`);
    onTestFinished(() => invoicesOn(null));
    invoicesOn(assigned);

    const path = `/api/sales/${tabId}`;
    const offered = await send(app, cookie, "GET", `${path}/deliveries`);
    expect(offered.json).toMatchObject({
      originalCompleted: false,
      actions: { print: { printers: [{ id: assigned }], designation: "original" } },
    });
    expect((await send(app, cookie, "POST", `${path}/reprint`, {})).json).toMatchObject({
      code: "invoice_delivery.receipt_invalid",
    });
    const request = { medium: "print", printerId: assigned, requestKey: randomUUID() };
    ok(await send(app, cookie, "POST", `${path}/deliveries`, request));
    expect(await jobsOf(saleId)).toEqual([
      { copy: false, status: "failed" },
      { copy: false, status: "queued" },
    ]);
  });

  it.each([
    ["a receipt whose print failed, on a bill still owing", "failed", "reprint"],
    ["a receipt no printer was sent, on a paid bill", "unsent", "receipt"],
    ["a corrected receipt no printer was sent, on a bill still owing", "corrected", "reprint"],
  ])("prints the original, not a copy, from its closed bill: %s", async (_, of, route) => {
    const { db, cookie, app } = venue();
    const assigned = printer(main);
    let saleId: string;
    let tabId: string;
    if (of === "unsent") {
      ({ tabId } = await reopened(false));
      saleId = await receipts.ownSale(tabId);
    } else {
      const bill = await seatedWith(venue(), "Octopus", "Croquettes");
      ({ tabId } = bill);
      await okd(printBill(venue(), bill, tabId, true));
      await onAdvance.reopen(tabId);
      saleId = await receipts.ownSale(tabId);
      await db
        .update(printJobs)
        .set({ status: of === "failed" ? "failed" : "done", attempts: MAX_DELIVERY_ATTEMPTS });
    }
    if (of === "corrected") {
      await okd(settled.discountDish(tabId, "Octopus", "9.50"));
      noPrinter();
      await okd(closeBy(tabId, "print"));
      saleId = lastSaleId();
      await onAdvance.reopen(tabId);
    }
    const before = await jobsOf(saleId);
    expect(before).toEqual(of === "failed" ? [{ copy: false, status: "failed" }] : []);
    await closedWithNoPrinter(tabId, assigned);

    if (of === "unsent")
      expect((await send(app, cookie, "GET", `/api/sales/${tabId}/receipt`)).json).toMatchObject({
        status: "not_queued",
      });
    const { status } = await app.request(`/api/sales/${tabId}/${route}`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: "{}",
    });
    expect(status).toBe(200);
    expect(await jobsOf(saleId)).toEqual([...before, { copy: false, status: "queued" }]);
  });

  it.each<[string, object, string]>([
    ["prints", PRINT, "till"],
    ["emails to the address typed", EMAIL, TYPED],
  ])("%s in place of the address chosen at the change", async (_, receipt, went) => {
    for (const change of ["receipt to full", "A's name fixed"] as const) {
      const { tabId } = await reopened(CHANGES[change].fullInvoice);
      await wait(tabId, CHANGES[change].customer, main, byEmail(change, KNOWN));
      const app = venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
      const before = lastSaleRowid(venue());
      await okd(pressClose({ db: venue().db, app }, venue().cookie, tabId, { receipt }));
      expect(await wentSince(before)).toEqual(
        change === "receipt to full" ? ["till", went] : [went],
      );
    }
  });

  it.each<[string, Close, boolean, string[]]>([
    ["typed at the press", "email", false, ["till", "till", "listed"]],
    ["saved at the change", "no choice", true, ["till", "till", "listed"]],
    ["saved at the change", "day close", true, ["department", "department", "department"]],
  ])(
    "queues no email of a receipt's new invoice once email is off: address %s, %s",
    async (_, close, saved, went) => {
      const change = "receipt to full";
      const bill = await cut(change, false, saved ? byEmail(change, TYPED) : null);
      expect(await closing(bill, close, false)).toEqual(went);
      if (close === "day close") return;
      const saleId = lastSaleId();
      expect(
        venue().db.all(sql`select medium, recipient, failure_code as code
          from invoice_deliveries where sale_id = ${saleId}`),
      ).toEqual([{ ...EMAIL, code: "transport_failed" }]);
      expect(await undeliveredSaleIds(venue())).toContain(saleId);
      expect(await inTx(venue(), (tx) => readClosingCorrection(tx, bill.tabId))).toEqual({
        saleId,
        fullInvoice: true,
        files: "new",
        way: "listed",
      });
    },
  );

  it.each(Object.keys(CHANGES) as Change[])(
    "prints each document once when Check again finds the added dish's card charged, and none at the till's own ask: %s",
    async (change) => {
      const { tabId, partyId } = await waitingOn(change);
      const post = (path: string, body: object) =>
        okd(send(venue().app, venue().cookie, "POST", path, body));
      const ask = () => post(`/api/sales/${tabId}/receipt`, { ifOwed: true });
      await ask();
      await receipts.sendDish(partyId, tabId);
      const id = await capturedPendingPayment(venue(), tabId, 500);
      const [payment] = await venue()
        .db.select({ submissionId: billPayments.submissionId })
        .from(billPayments)
        .where(eq(billPayments.id, id));
      const before = lastSaleRowid(venue());
      const { jobs } = venue().db.get<{ jobs: number }>(
        sql`select max(rowid) as jobs from print_jobs`,
      )!;
      const check = `/api/working-orders/${tabId}/payments/${payment!.submissionId}/check`;
      await post(check, {});
      const filed = [dishes(change, 500, 3500), ...customerDocuments(change, 3500)];
      expect(await filedSince(before)).toEqual(filed);
      expect(await wentSince(before)).toEqual(filed.map(() => "till"));

      await ask();
      expect(
        venue().db.all(sql`select sale_id as id from print_jobs where rowid > ${jobs} order by id`),
      ).toEqual(venue().db.all(sql`select id from sales where rowid > ${before} order by id`));
    },
  );

  it.each([EMAIL, PRINT])(
    "lists a refused invoice's one updated invoice when it did not go out: $medium",
    async (receipt) => {
      const { tabId, paymentId } = await cut("customer A to B", false, null);
      agency.refuse(main, await receipts.ownSale(tabId));
      await agency.file(main);
      if (receipt === PRINT) noPrinter();
      const app = venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(false) });
      const refund = await settled.refund(tabId, paymentId, "9.50", { overpaid: true, app });
      ok(refund);
      expect(refund.json.receipt).toBeUndefined();
      const pressed = await pressClose({ db: venue().db, app }, venue().cookie, tabId, { receipt });
      ok(pressed);
      const listed = { saleId: lastSaleId(), way: "listed" };
      expect(pressed.json.correction).toEqual({ ...listed, fullInvoice: true });
      const closed = await inTx(venue(), (tx) => readClosingCorrection(tx, tabId));
      expect(closed).toEqual({ ...listed, fullInvoice: true });
    },
  );

  it.each(Object.keys(CHANGES) as Change[])(
    "reads back as the closing document's way what replaced its stuck print: %s",
    async (change) => {
      const { tabId, paymentId } = await cut(change, false, null);
      const { db, adminId } = venue();
      const app = venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
      const switchOff = (id: string) => {
        db.run(sql`update printers set active = 0 where id = ${id}`);
        onTestFinished(() => void db.run(sql`update printers set active = 1 where id = ${id}`));
      };
      await thenClose(
        tabId,
        settled.refund(tabId, paymentId, "9.50", { overpaid: true, app, receipt: PRINT }),
      );
      const saleId = lastSaleId();
      const reads = async (way: object) =>
        expect(await inTx(venue(), (tx) => readClosingCorrection(tx, tabId))).toEqual({
          saleId,
          fullInvoice: true,
          ...(change !== "A's name fixed" && { files: "new" }),
          ...way,
        });
      await reads({ way: "printed" });
      const { id: other } = await receiptPrinter(venue());
      switchOff(printer(main));
      const [job] = await db.select().from(printJobs).where(eq(printJobs.saleId, saleId));
      const layOut = () => Promise.resolve(Buffer.from("receipt"));
      await inTx(venue(), (tx) =>
        reprintJobOn(tx, layOut, job!.id, other, adminId, new Date(), { seen: () => true }),
      );
      await reads({ way: "printed" });

      switchOff(other);
      const admin = await inTx(venue(), (tx) => adminTillCookie(tx, venue()));
      const emailTo = (recipient: string) => {
        const body = { ...EMAIL, recipient, requestKey: randomUUID() };
        return okd(send(app, admin, "POST", `/api/transactions/${saleId}/deliveries`, body));
      };
      const end = (status: string) =>
        db.run(sql`update invoice_deliveries set status = ${status}, reported_at = created_at
          where sale_id = ${saleId} and status = 'queued'`);
      await emailTo(TYPED);
      await reads({ way: "emailed", recipient: TYPED });
      end("unknown");
      await emailTo("second@example.test");
      await reads({ way: "emailed", recipient: "second@example.test" });
      end("sent");
      await emailTo("copy@example.test");
      await reads({ way: "emailed", recipient: "second@example.test" });

      db.run(sql`update invoice_deliveries set status = 'failed', reported_at = created_at
        where sale_id = ${saleId}`);
      await reads({ way: "listed" });
    },
  );

  it.each(Object.keys(CHANGES) as Change[])(
    "answers the press with the customer's document, and how it went: %s",
    async (change) => {
      const { tabId } = await reopened(CHANGES[change].fullInvoice);
      await wait(tabId, CHANGES[change].customer, main, null);
      noPrinter();
      const pressed = await press(tabId, { receipt: PRINT });
      ok(pressed);
      const last = lastSaleId();
      const files = change !== "A's name fixed" && { files: "new" };
      const answered = { saleId: last, fullInvoice: true, ...files, way: "listed" };
      expect(pressed.json.correction).toEqual(answered);
    },
  );
});

describe("a waiting customer the close could not file, or only tried to", () => {
  it.each<Change>(["receipt to full", "customer A to B"])(
    "keeps waiting, nothing filed, when the new invoice fails after the credit: %s",
    async (change) => {
      const { tabId } = await waitingOn(change);
      venue().db.run(sql`create trigger no_new_invoice before insert on sales
        when new.counterparty_tax_id = 'A58818501'
        begin select raise(abort, 'injected fault'); end`);
      try {
        expect(await filedBy(async () => expect((await press(tabId)).status).toBe(500))).toEqual(
          [],
        );
      } finally {
        venue().db.run(sql`drop trigger no_new_invoice`);
      }
      expect(await waitingFor(tabId)).toEqual(LIGHTHOUSE);
      expect(await statusOf(venue(), tabId)).toBe("open");
      expect(await filedBy(() => okd(press(tabId)))).toEqual(customerDocuments(change, 3000));
    },
  );

  it.each<Change>(["receipt to full", "customer A to B"])(
    "keeps waiting after a payment's check of its bill, which asks nothing about email: %s",
    async (change) => {
      const { tabId } = await waitingOn(change);
      await wait(tabId, LIGHTHOUSE, main, byEmail(change, "guest@example.test"));
      const newBill = await moveToNewBill(tabId);
      const invoiceEmailAvailable = vi.fn(() => Promise.resolve(true));
      const deps = { ...venue(), admission: testTradingAdmission(), invoiceEmailAvailable };

      expect(
        await filedBy(() =>
          inTx(venue(), (tx) => refuseSourcesNotClosing(tx, deps, deps.cfg, newBill)),
        ),
      ).toEqual([]);

      expect(invoiceEmailAvailable).not.toHaveBeenCalled();
      expect(await waitingFor(tabId)).toEqual(LIGHTHOUSE);
      expect(await statusOf(venue(), tabId)).toBe("open");
    },
  );
});

it("drops the waiting customer at the day close of a bill worth less than its payment on account", async () => {
  const tabId = await advances.seated("Salad bowl", "Small plate");
  await chooseFullInvoice(venue(), tabId);
  await advances.advance(tabId, "20.00");
  await settled.pay(tabId, "cash", "5.00");
  await onAdvance.reopen(tabId);
  await wait(tabId, LIGHTHOUSE);
  await onAdvance.discount(tabId, "Salad bowl", "9.00");

  expect(await filedBy(() => dayClose(tabId))).toEqual([["R1", -500, null, HARBOUR]]);

  expect(await waitingFor(tabId)).toBeNull();
  expect(await statusOf(venue(), tabId)).toBe("settled");
});

it("is left by the day close of a box that took over, whose button files it once", async () => {
  const { tabId } = await waitingOn("customer A to B");
  const box = await takeOverOnCopy(main);
  await answerNotPaid(box, tabId);
  const { nodeId } = box.venue.cfg;
  await box.venue.db.insert(invoiceSeries).values({ nodeId, code: "NI", purpose: "full" });

  expect(await filedBy(() => dayClose(tabId, box), box)).toEqual([]);
  expect(await waitingFor(tabId, box)).toEqual(LIGHTHOUSE);

  expect(await filedBy(() => okd(press(tabId, {}, box)), box)).toEqual(
    customerDocuments("customer A to B", 3000),
  );
  expect(await filedBy(() => okd(press(tabId, {}, box)), box)).toEqual([]);
  expect(await waitingFor(tabId, box)).toBeNull();
});

it("records a walk-out from a till showing the waiting customer, and refuses one showing the old", async () => {
  const { partyId, tabId } = await waitingOn("customer A to B");
  await receipts.sendDish(partyId, tabId);
  const leave = ({ taxId }: Customer) =>
    settled.leaveUnpaid(partyId, tabId, undefined, { shownInvoice: { taxId } });

  expect(
    await filedBy(async () =>
      expect(await leave(HARBOUR)).toMatchObject({
        status: 409,
        json: { code: "invoice.choice_changed" },
      }),
    ),
  ).toEqual([]);
  expect(await waitingFor(tabId)).toEqual(LIGHTHOUSE);

  expect(await filedBy(() => okd(leave(LIGHTHOUSE)))).toEqual([
    ["R1", 500, 3500, HARBOUR],
    ...customerDocuments("customer A to B", 3500),
  ]);
  expect(await settled.departuresOf(tabId)).toMatchObject([{ amount: 500 }]);
});

describe("changing the customer of a reopened bill", () => {
  const BAKERY = {
    taxId: "B87654323",
    legalName: "Corner Bakery",
    address: "4 Mill Lane, 28013 Madrid, Madrid",
    countryCode: "ES",
  };

  let adminCookie: string;
  beforeAll(async () => {
    adminCookie = await inTx(venue(), (tx) => adminTillCookie(tx, venue()));
  });

  /** Presses Change customer as the administrator, or Make it a full invoice as the waiter. */
  async function change(
    tabId: string,
    fullInvoice: boolean,
    recipient: Customer,
    more: object = {},
  ) {
    const saleId = await receipts.ownSale(tabId);
    const [route, cookie] = fullInvoice
      ? ["customer-change", adminCookie]
      : ["full-invoice", venue().cookie];
    const path = `/api/transactions/${saleId}/${route}`;
    const body = { recipient, ...more };
    return fullInvoice
      ? pressChange(venue().app, cookie, path, { submissionId: randomUUID(), ...body })
      : send(venue().app, cookie, "POST", path, body);
  }

  /** What a till reads before it offers the change. */
  async function offered(tabId: string, fullInvoice: boolean) {
    const path = `/api/transactions/${await receipts.ownSale(tabId)}`;
    return fullInvoice
      ? send(venue().app, adminCookie, "GET", `${path}/customer-change`)
      : send(venue().app, venue().cookie, "POST", `${path}/full-invoice/preview`, {});
  }

  it.each([true, false])(
    "refuses a change shown as on a reopened bill once another till closed it, a full invoice: %s",
    async (fullInvoice) => {
      const { tabId } = await reopened(fullInvoice);
      const shown = (await offered(tabId, fullInvoice)).json.reopened;
      expect(shown).toBe(true);
      await okd(closeBy(tabId, "unchanged"));

      const late = () => change(tabId, fullInvoice, LIGHTHOUSE, { reopened: shown });
      let answer!: Answer;
      expect(await tablesChangedBy(async () => (answer = await late()))).toEqual([]);
      expect(answer).toMatchObject({
        status: 409,
        json: { code: "bill.changed", params: { workingOrderId: tabId } },
      });
      expect((await offered(tabId, fullInvoice)).json).not.toHaveProperty("reopened");
      await okd(change(tabId, fullInvoice, LIGHTHOUSE));
    },
  );

  it.each([true, false])(
    "answers the same change sent again after the close, filing nothing more, a full invoice: %s",
    async (fullInvoice) => {
      const { tabId } = await reopened(fullInvoice);
      const saleId = await receipts.ownSale(tabId);
      const more = { reopened: true, ...(fullInvoice && { submissionId: randomUUID() }) };
      const ask = () => change(tabId, fullInvoice, LIGHTHOUSE, more);
      const first = await ask();
      expect(first.json).toEqual({ kind: "waiting" });
      await okd(press(tabId));

      let again!: Answer;
      expect(await filedBy(async () => (again = await ask()))).toEqual([]);
      const made = { reason: "already_reissued", invoiceSaleId: lastSaleId() };
      expect(again.json).toEqual(
        fullInvoice
          ? first.json
          : { code: "sale.reissue_not_admitted", params: { saleId, ...made } },
      );
    },
  );

  const row = async (billId: string) =>
    (await inTx(venue(), (tx) => readWaitingCustomers(tx, [billId]))).get(billId);

  /** The tables whose rows `work` changes, but `devices`: any request may note one as just seen. */
  async function tablesChangedBy(work: () => Promise<unknown>): Promise<string[]> {
    const tables = venue()
      .db.all<{ name: string }>(
        sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name <> 'devices'`,
      )
      .map(({ name }) => name);
    const read = () =>
      tables.map((name) =>
        JSON.stringify(venue().db.all(sql`select * from ${sql.identifier(name)}`)),
      );
    const before = read();
    await work();
    const after = read();
    return tables.filter((_, index) => before[index] !== after[index]).sort();
  }

  /** A 55.00 full invoice to Harbour Foods, paid. */
  async function paid55(): Promise<Bill> {
    const party = await seatedWith(venue(), "Octopus", "Croquettes", "Octopus");
    await receipts.sendDish(party.partyId, party.tabId);
    await chooseFullInvoice(venue(), party.tabId);
    return { ...party, paymentId: await settled.pay(party.tabId, "cash", "55.00") };
  }

  /** {@link paid55}, already moved to Lighthouse once, then reopened. */
  async function movedOnce(): Promise<Bill> {
    const bill = await paid55();
    await okd(change(bill.tabId, true, LIGHTHOUSE));
    await onAdvance.reopen(bill.tabId);
    return bill;
  }
  const LIGHTHOUSE_FIXED = { ...LIGHTHOUSE, legalName: "Lighthouse Supplies International" };
  const refusedAs = (reason: string) => ({
    status: 409,
    json: { code: "sale.reissue_not_admitted", params: { reason } },
  });

  it.each(Object.keys(CHANGES) as Change[])(
    "%s: leaves the bill open, writing only who waits and the revisions, then files once",
    async (kind) => {
      const { fullInvoice, customer } = CHANGES[kind];
      const bill = await reopened(fullInvoice);
      const { tabId } = bill;
      const ownSale = await receipts.ownSale(tabId);
      await discounted(bill);
      const revisions = () =>
        venue().db.get<{ bill: number; party: number }>(sql`
          select w.revision as bill, p.revision as party
          from working_orders w join parties p on p.id = w.party_id where w.id = ${tabId}`)!;
      const shown = revisions();
      let answer!: Answer;

      expect(
        await tablesChangedBy(async () => (answer = await change(tabId, fullInvoice, customer))),
      ).toEqual(["parties", "service_commands", "working_orders"]);

      expect({ status: answer.status, json: answer.json }).toEqual({
        status: 200,
        json: { kind: "waiting" },
      });
      expect(await statusOf(venue(), tabId)).toBe("open");
      expect(revisions()).toEqual({ bill: shown.bill + 1, party: shown.party + 1 });
      expect(await row(tabId)).toEqual({
        invoiceSaleId: ownSale,
        customer,
        askedBy: fullInvoice ? venue().adminId : venue().operatorId,
        approvedBy: fullInvoice ? venue().adminId : null,
        delivery: null,
        files: kind === "A's name fixed" ? "corrected" : "new",
      });

      expect(
        await filedBy(() => thenClose(tabId, settled.refund(tabId, bill.paymentId, "9.50"))),
      ).toEqual([dishes(kind, -950, 2050), ...customerDocuments(kind, 2050)]);
      const kept = venue().db.all<{ result: string }>(
        sql`select result from service_commands where scope_id in (${tabId}, ${ownSale})`,
      );
      for (const detail of [customer.legalName, customer.address, customer.taxId])
        expect(JSON.stringify(kept)).not.toContain(detail);
    },
  );

  /** What the till and the table's mark are told closing the bill files, and whether the day close
   * lists it. */
  async function due(tabId: string) {
    const app = venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
    const path = `/api/invoice-delivery-options?orderId=${tabId}`;
    const { correctionDue, nothingToCorrect } = (await send(app, adminCookie, "GET", path)).json;
    const [mark] = await inTx(venue(), (tx) => readBillsToCorrect(tx, [tabId]));
    const { db, backend, clock, cfg } = venue();
    const deps = { db, backend, clock, admission: testTradingAdmission() };
    const listed = await paidUncorrected(deps, cfg, tabId);
    return {
      correctionDue,
      nothingToCorrect,
      document: mark!.document,
      files: mark!.files,
      listed,
    };
  }

  it.each<[string, () => Promise<Bill>, boolean, Customer, "new" | "corrected"]>([
    ["a receipt made a full invoice", () => reopened(false), false, LIGHTHOUSE, "new"],
    ["another customer", () => reopened(true), true, LIGHTHOUSE, "new"],
    ["the same customer's details", () => reopened(true), true, HARBOUR_FIXED, "corrected"],
  ])("says what closing files, and never that nothing is due: %s", async (...row) => {
    const [, setUp, fullInvoice, customer, files] = row;
    const { tabId } = await setUp();
    const document = fullInvoice ? "invoice" : "receipt";
    expect(await due(tabId)).toEqual({ nothingToCorrect: true, document, listed: false });

    await okd(change(tabId, fullInvoice, customer));

    const correctionDue = { fullInvoice, files };
    expect(await due(tabId)).toEqual({ correctionDue, document, files, listed: true });
  });

  it.each<[string, (tabId: string) => Promise<unknown>]>([
    [
      "every dish is cancelled",
      async (tabId) => {
        for (const dish of ["Octopus", "Croquettes"]) await onAdvance.cancel(tabId, dish);
      },
    ],
    ["it is given away", async (tabId) => ok(await settled.billDiscount(tabId, "30.00"))],
  ])("says closing files only the old customer's correction once %s", async (_, emptied) => {
    const emailedTo = "known@example.test";
    const { tabId, paymentId } = await reopened(true);
    await receipts.email(await receipts.ownSale(tabId), emailedTo);
    await okd(change(tabId, true, LIGHTHOUSE));

    await emptied(tabId);

    expect(await due(tabId)).toMatchObject({
      correctionDue: { fullInvoice: true, emailedTo },
      nothingToCorrect: undefined,
    });
    expect((await due(tabId)).correctionDue).not.toHaveProperty("files");
    expect(
      await filedBy(() => thenClose(tabId, settled.refund(tabId, paymentId, "30.00"))),
    ).toEqual([["R1", -3000, null, HARBOUR]]);
  });

  it("offers the old customer's address for the same customer's corrections only", async () => {
    const known = "known@example.test";
    const chosen = "chosen@example.test";
    const { tabId } = await reopened(true);
    await receipts.email(await receipts.ownSale(tabId), known);
    const offered = async () =>
      ((await due(tabId)).correctionDue as { emailedTo?: string }).emailedTo;

    await wait(tabId, HARBOUR_FIXED, main, null);
    expect(await offered()).toBe(known);
    await wait(tabId, LIGHTHOUSE, main, null);
    expect(await offered()).toBeUndefined();
    const way = { medium: "email", recipient: chosen } as const;
    await wait(tabId, LIGHTHOUSE, main, { by: "customer_change", way });
    expect(await offered()).toBe(chosen);
  });

  it.each<[Exclude<Change, "receipt to full">, string]>([
    ["customer A to B", "the day close"],
    ["customer A to B", "a payment"],
    ["A's name fixed", "a refund"],
  ])("a refused invoice, %s, %s then closed, offering no old address", async (kind, how) => {
    await agency.file(main);
    const others = Number(agency.holds(main));
    const bill = await reopened(true);
    const { partyId, tabId, paymentId } = bill;
    await receipts.email(await receipts.ownSale(tabId), "known@example.test");
    agency.refuse(main, await receipts.ownSale(tabId));
    await agency.file(main);
    if (how === "a payment") await receipts.sendDish(partyId, tabId);
    else await discounted(bill);

    await okd(change(tabId, true, CHANGES[kind].customer));
    expect((await due(tabId)).correctionDue).toEqual({ fullInvoice: true, files: "corrected" });

    const [cents, leaves] = how === "a payment" ? [500, 3500] : [-950, 2050];
    const close = () =>
      how === "a payment"
        ? settled.pay(tabId, "cash", "5.00")
        : how === "a refund"
          ? thenClose(tabId, settled.refund(tabId, paymentId, "9.50"))
          : dayClose(tabId);
    expect(await filedBy(close)).toEqual([["R4", cents, leaves, CHANGES[kind].customer]]);
    await agency.file(main);
    expect(Math.round(100 * (Number(agency.holds(main)) - others))).toBe(leaves);
  });

  it.each([false, true])(
    "sends no old customer's paper to the new one's address, once a refused invoice is accepted after the change (a dish off: %s)",
    async (cut) => {
      await agency.file(main);
      const bill = await reopened(true);
      const { tabId } = bill;
      const ownSale = await receipts.ownSale(tabId);
      agency.refuse(main, ownSale);
      await agency.file(main);
      await okd(change(tabId, true, LIGHTHOUSE));
      expect(await row(tabId)).toMatchObject({ files: "corrected" });
      markAccepted(venue().db, ownSale);
      if (cut) await discounted(bill);

      const rowid = lastSaleRowid(venue());
      const app = venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
      const recipient = "new@example.test";
      const receipt = { medium: "email" as const, recipient };
      if (cut) await okd(settled.refund(tabId, bill.paymentId, "9.50", { overpaid: true, app }));
      await okd(pressClose({ ...venue(), app }, venue().cookie, tabId, { receipt }));

      expect(await filedSince(rowid)).toEqual([
        ...(cut ? [dishes("customer A to B", -950, 2050)] : []),
        ...customerDocuments("customer A to B", cut ? 2050 : 3000),
      ]);
      const sent = sql`select counterparty_legal_name as name, d.recipient from sales s
      join invoice_deliveries d on d.sale_id = s.id where s.rowid > ${rowid} order by s.rowid`;
      expect(venue().db.all(sent)).toEqual([
        ...(cut ? [{ name: HARBOUR.legalName, recipient: null }] : []),
        { name: HARBOUR.legalName, recipient: null },
        { name: LIGHTHOUSE.legalName, recipient },
      ]);
    },
  );

  it("names the approver whose PIN allowed it, and waits for nobody without one", async () => {
    const { tabId } = await reopened(true);
    const path = `/api/transactions/${await receipts.ownSale(tabId)}/customer-change`;
    const ask = (more: object) =>
      pressChange(venue().app, venue().cookie, path, {
        submissionId: randomUUID(),
        recipient: LIGHTHOUSE,
        ...more,
      });

    expect((await ask({})).json.code).toBe("authorization.not_permitted");
    expect(await row(tabId)).toBeUndefined();
    await okd(ask({ override: { personId: venue().adminId, pin: "1234" } }));

    expect(await row(tabId)).toMatchObject({
      askedBy: venue().operatorId,
      approvedBy: venue().adminId,
    });
  });

  it("keeps how staff chose to send a receipt's full invoice, and sends it that way: email, or receipt paper", async () => {
    const mailing = venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
    const email = { medium: "email", recipient: "guest@example.test" };
    const paper = { medium: "receipt" };
    for (const [delivery, way] of [
      [email, { ...email, personId: venue().operatorId }],
      [paper, paper],
    ]) {
      const { tabId } = await reopened(false);
      const path = `/api/transactions/${await receipts.ownSale(tabId)}/full-invoice`;
      await okd(send(mailing, venue().cookie, "POST", path, { recipient: LIGHTHOUSE, delivery }));
      expect((await row(tabId))?.delivery).toEqual({ by: "full_invoice", way });

      await okd(pressClose({ ...venue(), app: mailing }, venue().cookie, tabId));

      const [sent] = await venue()
        .db.select()
        .from(invoiceDeliveries)
        .innerJoin(sales, eq(sales.id, invoiceDeliveries.saleId))
        .where(eq(sales.counterpartyTaxId, LIGHTHOUSE.taxId))
        .orderBy(sql`${invoiceDeliveries}.rowid desc`)
        .limit(1);
      expect(sent!.invoice_deliveries).toMatchObject({ ...delivery, failureCode: null });
      expect(receipts.printersOf(sent!.sales.id)).toEqual(
        delivery === paper ? [{ printerId: printer(main) }] : [],
      );
    }
  });

  it("keeps no printer the till only offered, so the till that closes the bill works out its own", async () => {
    const { tabId } = await reopened(true);
    const path = `/api/transactions/${await receipts.ownSale(tabId)}/customer-change`;
    const correctiveDelivery = { medium: "print", printerId: printer(main), byDefault: true };
    const body = { submissionId: randomUUID(), recipient: LIGHTHOUSE, correctiveDelivery };

    await okd(pressChange(venue().app, adminCookie, path, body));

    expect((await row(tabId))?.delivery).toBeNull();
  });

  it.each([false, true])(
    "files only the last customer chosen (a full invoice before: %s)",
    async (fullInvoice) => {
      const { tabId } = await reopened(fullInvoice);
      await okd(change(tabId, fullInvoice, LIGHTHOUSE));
      await okd(change(tabId, fullInvoice, BAKERY));
      expect(JSON.stringify(await row(tabId))).not.toContain(LIGHTHOUSE.legalName);

      expect(await filedBy(() => okd(press(tabId)))).toEqual([
        fullInvoice ? ["R4", -3000, null, HARBOUR] : ["F2", -3000, null, null],
        ["F1", 3000, null, BAKERY],
      ]);
    },
  );

  it.each([true, false])(
    "offers the change again with who waits, until changed back (a full invoice before: %s)",
    async (fullInvoice) => {
      const { tabId } = await reopened(fullInvoice);
      expect((await offered(tabId, fullInvoice)).json).not.toHaveProperty("waiting");
      const delivery = { medium: "receipt" };
      await okd(change(tabId, fullInvoice, LIGHTHOUSE, fullInvoice ? {} : { delivery }));

      expect((await offered(tabId, fullInvoice)).json).toMatchObject(
        fullInvoice
          ? { customer: HARBOUR, waiting: { customer: LIGHTHOUSE } }
          : { waiting: { customer: LIGHTHOUSE, delivery } },
      );

      await okd(fullInvoice ? change(tabId, true, HARBOUR) : takeBack(tabId));
      expect((await offered(tabId, fullInvoice)).json).not.toHaveProperty("waiting");
    },
  );

  it("files nothing once changed twice, then back", async () => {
    const { tabId } = await reopened(true);
    await okd(change(tabId, true, LIGHTHOUSE));
    await okd(change(tabId, true, HARBOUR_FIXED));
    const revision = await billRevisionOf(venue(), tabId);

    expect((await change(tabId, true, HARBOUR)).json).toEqual({ kind: "changed_back" });

    expect(await row(tabId)).toBeUndefined();
    expect(await billRevisionOf(venue(), tabId)).toBe(revision + 1);
    expect(await filedBy(() => okd(press(tabId)))).toEqual([]);
    expect(reopeningOf(tabId)).toMatchObject({ how: "unchanged", filed: null });
  });

  /** Presses Make it a full invoice for nobody, on the bill's own invoice. */
  const takeBack = async (billId: string) =>
    send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/transactions/${await receipts.ownSale(billId)}/full-invoice`,
      { recipient: null },
    );

  it("takes back a receipt's full invoice before it is filed, however often it is pressed", async () => {
    const { tabId } = await reopened(false);
    await okd(change(tabId, false, LIGHTHOUSE));
    const revision = await billRevisionOf(venue(), tabId);

    expect(await takeBack(tabId)).toEqual({ status: 200, json: { kind: "changed_back" } });
    expect(await row(tabId)).toBeUndefined();
    expect(await billRevisionOf(venue(), tabId)).toBe(revision + 1);

    expect(await takeBack(tabId)).toEqual({ status: 200, json: { kind: "changed_back" } });
    expect(await filedBy(() => okd(press(tabId)))).toEqual([]);
    expect(await statusOf(venue(), tabId)).toBe("settled");
  });

  it("refuses to make a full invoice for nobody on a full invoice's waiting customer", async () => {
    const { tabId } = await waitingOn("customer A to B");

    expect(
      await tablesChangedBy(async () =>
        expect(await takeBack(tabId)).toMatchObject({
          status: 400,
          json: { code: "invoice.recipient_invalid" },
        }),
      ),
    ).toEqual([]);
    expect(await waitingFor(tabId)).toEqual(LIGHTHOUSE);
  });

  it("waits on a bill that owes, whose payment files it", async () => {
    const { partyId, tabId } = await reopened(true);
    await receipts.sendDish(partyId, tabId);

    expect(await filedBy(() => okd(change(tabId, true, LIGHTHOUSE)))).toEqual([]);

    expect(await filedBy(() => settled.pay(tabId, "cash", "5.00"))).toEqual([
      dishes("customer A to B", 500, 3500),
      ...customerDocuments("customer A to B", 3500),
    ]);
  });

  it.each<[Change, string, (tabId: string) => Promise<unknown>]>([
    ["customer A to B", "by hand", (tabId) => okd(press(tabId))],
    ["customer A to B", "at the day close", (tabId) => dayClose(tabId)],
    ["receipt to full", "by hand", (tabId) => okd(press(tabId))],
    ["receipt to full", "at the day close", (tabId) => dayClose(tabId)],
  ])(
    "a second move after %s waits, and is filed when the bill closes %s",
    async (kind, _, close) => {
      const { tabId } = await waitingOn(kind);
      await okd(press(tabId));
      await agency.file(main);
      await onAdvance.reopen(tabId);
      const db = venue().db;
      const { id } = db.get<{ id: string }>(sql`select id from sales order by rowid desc limit 1`)!;
      const shown = { latestNumber: filedInvoiceOf(db, id).number };

      for (const customer of [BAKERY, HARBOUR]) {
        expect(
          await filedBy(async () =>
            expect(await change(tabId, true, customer, shown)).toMatchObject({
              json: { kind: "waiting" },
            }),
          ),
        ).toEqual([]);
        expect(await waitingFor(tabId)).toEqual(customer);
      }

      expect(await filedBy(() => close(tabId))).toEqual([
        ["R4", -3000, null, LIGHTHOUSE],
        ["F1", 3000, null, HARBOUR],
      ]);
      expect(await statusOf(venue(), tabId)).toBe("settled");
    },
  );

  it.each<Change>(["receipt to full", "customer A to B"])(
    "lets a till change the customer of a bill reopened again after %s, starting from the sale Find a bill names",
    async (kind) => {
      const { tabId } = await waitingOn(kind);
      await okd(press(tabId));
      await onAdvance.reopen(tabId);
      const read = (path: string, body?: object) =>
        send(venue().app, venue().cookie, body ? "POST" : "GET", path, body);
      const { saleId } = (await read(`/api/bills/${tabId}`)).json as { saleId: string };
      const first = (await read(`/api/transactions/${saleId}/customer-change`)).json;
      let invoiceId = saleId;
      if (kind === "receipt to full") {
        expect(first).toMatchObject({ customer: null, offered: false });
        const preview = await read(`/api/transactions/${saleId}/full-invoice/preview`, {});
        expect(preview.json).toMatchObject({
          code: "sale.reissue_not_admitted",
          params: { reason: "already_reissued" },
        });
        invoiceId = (preview.json as { params: { invoiceSaleId: string } }).params.invoiceSaleId;
      }
      const path = `/api/transactions/${invoiceId}/customer-change`;
      expect((await read(path)).json).toMatchObject({
        customer: LIGHTHOUSE,
        offered: true,
        reopened: true,
      });
      const body = { submissionId: randomUUID(), recipient: LIGHTHOUSE_FIXED, reopened: true };
      await okd(pressChange(venue().app, adminCookie, path, body));

      expect(await waitingFor(tabId)).toEqual(LIGHTHOUSE_FIXED);
    },
  );

  it("marks as new a details fix that must cancel the invoice and issue another, all sent to the address typed", async () => {
    const { tabId, paymentId } = await paid55();
    await onAdvance.reopen(tabId);
    ok(await settled.billDiscount(tabId, "54.95"));

    await okd(change(tabId, true, HARBOUR_FIXED));

    expect(await row(tabId)).toMatchObject({ customer: HARBOUR_FIXED, files: "new" });
    await emailsAllOnceCut(tabId, paymentId);
  });

  it.each(["before", "after"])(
    "files a name fix as a credit and a new invoice when a cut %s it leaves 0.05",
    async (cut) => {
      const { tabId, paymentId } = await movedOnce();
      const cutTo5c = async () => ok(await settled.billDiscount(tabId, "54.95"));
      if (cut === "before") await cutTo5c();
      expect(
        await filedBy(async () =>
          expect(await change(tabId, true, LIGHTHOUSE_FIXED)).toMatchObject({
            json: { kind: "waiting" },
          }),
        ),
      ).toEqual([]);
      if (cut === "after") await cutTo5c();

      const giveBack = () => thenClose(tabId, settled.refund(tabId, paymentId, "54.95"));
      expect(await filedBy(giveBack)).toEqual([
        ["R1", -5495, null, LIGHTHOUSE],
        ["R4", -5, null, LIGHTHOUSE],
        ["F1", 5, null, LIGHTHOUSE_FIXED],
      ]);
      expect(await statusOf(venue(), tabId)).toBe("settled");
    },
  );

  it.each([false, true])(
    "refuses once every dish is cancelled, keeping whoever waited (a full invoice before: %s)",
    async (fullInvoice) => {
      const { tabId } = await reopened(fullInvoice);
      await okd(change(tabId, fullInvoice, LIGHTHOUSE));
      for (const dish of ["Octopus", "Croquettes"]) await onAdvance.cancel(tabId, dish);

      expect(
        await filedBy(async () =>
          expect(await change(tabId, fullInvoice, BAKERY)).toMatchObject(refusedAs("nothing_left")),
        ),
      ).toEqual([]);
      expect(await waitingFor(tabId)).toEqual(LIGHTHOUSE);
    },
  );

  const harbourCut: Filed = ["R4", -1000, 2000, HARBOUR];
  const nameFix = [harbourCut, ...customerDocuments("A's name fixed", 2000)];
  const receipt: Filed = ["F2", 1000, null, null];
  it.each<[string, boolean, Customer | null, boolean, Filed[], Filed, receiptInstead?: true]>([
    [
      "a receipt with a company waiting",
      false,
      LIGHTHOUSE,
      false,
      [dishes("receipt to full", -1000, 2000), ...customerDocuments("receipt to full", 2000)],
      receipt,
    ],
    [
      "a full invoice with another company waiting",
      true,
      LIGHTHOUSE,
      false,
      [harbourCut, ...customerDocuments("customer A to B", 2000)],
      receipt,
    ],
    ["a full invoice nobody waits on", true, null, true, [harbourCut], ["F1", 1000, null, HARBOUR]],
    [
      "a full invoice whose customer's name was fixed",
      true,
      HARBOUR_FIXED,
      true,
      nameFix,
      ["F1", 1000, null, HARBOUR_FIXED],
    ],
    ["the same, Receipt instead chosen", true, HARBOUR_FIXED, true, nameFix, receipt, true],
  ])(
    "files a guest's own dish as the bill list marks it, or as chosen: %s",
    async (_, fullInvoice, waiting, marked, corrected, guests, receiptInstead) => {
      await agency.file(main);
      const others = Number(agency.holds(main));
      const { partyId, tabId } = await reopened(fullInvoice);
      if (waiting) await okd(change(tabId, fullInvoice, waiting));
      const { json: bills } = await send(
        venue().app,
        venue().cookie,
        "GET",
        `/api/parties/${partyId}/bills`,
      );
      expect(bills).toMatchObject([{ workingOrderId: tabId, invoiceType: "F1" }]);
      const [bill] = bills as unknown as { itemsStartAsFullInvoice?: boolean }[];
      expect(bill!.itemsStartAsFullInvoice).toBe(marked ? true : undefined);
      const croquettes = (await dishesOf(venue(), tabId)).find(
        ({ name }) => name === "Croquettes",
      )!;

      expect(
        await filedBy(async () =>
          okd(
            send(
              venue().app,
              venue().cookie,
              "POST",
              `/api/working-orders/${tabId}/item-payments`,
              {
                submissionId: randomUUID(),
                picks: [{ lineId: croquettes.id }],
                method: "cash",
                partyId,
                expectedPartyRevision: await partyRevisionOf(venue(), tabId),
                expectedEdits: [await inTx(venue(), (tx) => readBillEditState(tx, tabId))],
                tendered: "10.00",
                applied: "10.00",
                tip: "0.00",
                ...(receiptInstead && { invoice: { invoiceType: "F2" } }),
              },
            ),
          ),
        ),
      ).toEqual([...corrected, guests]);
      expect(await waitingFor(tabId)).toBeNull();
      expect(await statusOf(venue(), tabId)).toBe("settled");
      await agency.file(main);
      expect((Number(agency.holds(main)) - others).toFixed(2)).toBe("30.00");
    },
  );

  /** A 25.00 full invoice that took a 20.00 payment on account off, reopened. */
  async function paidOnAccount(): Promise<string> {
    const tabId = await advances.seated("Salad bowl", "Small plate");
    await chooseFullInvoice(venue(), tabId);
    await advances.advance(tabId, "20.00");
    await settled.pay(tabId, "cash", "5.00");
    await onAdvance.reopen(tabId);
    return tabId;
  }

  it("offers no old address for the new invoice while a payment on account is still to be refunded", async () => {
    const tabId = await advances.seated("Salad bowl", "Small plate");
    const advanceId = await advances.advance(tabId, "20.00");
    await settled.pay(tabId, "cash", "5.00");
    await receipts.email(await receipts.ownSale(tabId), "known@example.test");
    await onAdvance.reopen(tabId);
    await okd(change(tabId, false, LIGHTHOUSE));

    await onAdvance.cancel(tabId, "Salad bowl");

    expect((await due(tabId)).correctionDue).toEqual({ fullInvoice: false, files: "new" });
    const filed = await filedBy(() =>
      thenClose(tabId, onAdvance.refundAdvance(tabId, advanceId, "20.00")),
    );
    expect(filed.at(-1)).toEqual(["F1", 500, null, LIGHTHOUSE]);
  });

  it("refuses while the dishes come to less than a payment on account, writing nothing", async () => {
    const tabId = await paidOnAccount();
    await onAdvance.discount(tabId, "Salad bowl", "9.00");

    expect(
      await tablesChangedBy(async () =>
        expect(await change(tabId, true, LIGHTHOUSE)).toMatchObject({
          status: 409,
          json: { code: "bill.overpaid" },
        }),
      ),
    ).toEqual([]);
  });

  it("files another customer on a payment on account's refused invoice at once, and nothing more at the close", async () => {
    await agency.file(main);
    const others = Number(agency.holds(main));
    const held = async () => {
      await agency.file(main);
      return (Number(agency.holds(main)) - others).toFixed(2);
    };
    const tabId = await paidOnAccount();
    const [advanceId] = await advances.advancesOf(tabId);
    agency.refuse(main, advanceId!);
    expect(await held()).toBe("5.00");
    const path = `/api/transactions/${advanceId!}/customer-change`;
    const body = { submissionId: randomUUID(), recipient: LIGHTHOUSE };

    expect(await filedBy(() => okd(pressChange(venue().app, adminCookie, path, body)))).toEqual([
      ["R4", 0, 2000, LIGHTHOUSE],
    ]);
    expect(await statusOf(venue(), tabId)).toBe("open");
    expect(await waitingFor(tabId)).toBeNull();
    expect(await held()).toBe("25.00");

    expect(await filedBy(() => okd(press(tabId)))).toEqual([]);
    expect(await statusOf(venue(), tabId)).toBe("settled");
    expect(await held()).toBe("25.00");
  });

  it("files a fix of a payment on account's own invoice at once, leaving the bill's customer waiting", async () => {
    const tabId = await paidOnAccount();
    const [advanceId] = await advances.advancesOf(tabId);
    await okd(change(tabId, true, HARBOUR_FIXED));
    const path = `/api/transactions/${advanceId!}/customer-change`;
    const body = { submissionId: randomUUID(), recipient: HARBOUR_FIXED };

    expect(await filedBy(() => okd(pressChange(venue().app, adminCookie, path, body)))).toEqual([
      ["R4", 0, 2000, HARBOUR_FIXED],
    ]);
    expect(await statusOf(venue(), tabId)).toBe("open");
    expect(await waitingFor(tabId)).toEqual(HARBOUR_FIXED);

    expect(await filedBy(() => okd(press(tabId)))).toEqual([["R4", 0, 500, HARBOUR_FIXED]]);
    expect(await waitingFor(tabId)).toBeNull();
  });
});
