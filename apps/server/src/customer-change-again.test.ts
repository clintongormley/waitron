import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { readWaitingCustomers } from "@waitron/core";
import { invoiceDeliveries, printJobs, taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { FISCAL_PERMISSIONS } from "@waitron/fiscal-verifactu/src/permissions.js";
import { filedRecipientsOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { registerModulePermissions } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { saleId as brandSaleId } from "@waitron/shared";
import {
  answeredBill,
  customer,
  pressOnPage,
  saladOff,
  settlesAt,
  type Document,
} from "./testing/answered-bill.js";
import { inTx, send, statusOf } from "./testing/bill-venue.js";
import { cancelReasonId } from "./testing/cancel-line.js";
import { replaceRefused } from "./testing/customer-fix.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import * as gb from "./testing/full-invoice-give-back.js";
import { adminSessionOf, fileCorrectiveOf } from "./testing/invoice-correction.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import * as fixture from "./testing/split-after-print-fixture.js";
import { readTransactionReceipt } from "./transaction-receipt.js";

let venue: OrderVenue;
let sessionId: string;
let admin: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    registerModulePermissions(FISCAL_PERMISSIONS);
    venue = await provisionOrderVenue(db, { printReceipts: true });
    sessionId = await adminSessionOf(venue);
    await inTx(venue, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
      await setFreshManagementSignIn(tx, venue.adminDashboard);
      await gb.setReceiptContact(tx, "dining@example.test");
      admin = await gb.adminTillCookie(tx, venue);
    });
  },
});

const HARBOUR = customer(gb.CUSTOMER_TAX_ID);
const LIGHTHOUSE = customer("A58818501", "Lighthouse Supplies SA");
const BAKERY = customer("B65410011", "Corner Bakery SL");
const UNKNOWN = customer("B99999997", "Unknown SL");
const refusesUnknown = ({ taxId }: Document) => (taxId === UNKNOWN.taxId ? 1239 : undefined);

const invoiced = (fromReceipt: boolean, refuses: (sale: Document) => number | undefined) =>
  answeredBill({ venue, admin }, fromReceipt, refuses);
type Bill = Awaited<ReturnType<typeof invoiced>>;

const linksOf = (bill: Bill) =>
  venue.db.all<{ root: string; cancelled: string; invoice: string }>(sql`
    select r.original_sale_id as root, r.invoice_sale_id as invoice,
      coalesce(c.credits_sale_id, c.corrects_sale_id) as cancelled
    from sale_reissues r join sales c on c.id = r.credit_sale_id
    where r.original_sale_id = ${bill.documents()[0]!.id} order by r.rowid`);

/** Moves the bill to each of `customers` in turn, answered or not. */
async function movedTo(bill: Bill, ...customers: (typeof HARBOUR)[]) {
  for (const each of customers) expect(await bill.change(each)).toBe("reissued");
}

/** Gives each of `backs` back in cash on the wine of the bill's last invoice, moving the bill after each. */
async function givenBackAndMoved(bill: Bill, backs: readonly string[]) {
  const reasonId = await inTx(venue, cancelReasonId);
  for (const [index, back] of backs.entries()) {
    if (back !== "0.00") {
      const invoice = linksOf(bill).at(-1)?.invoice ?? bill.saleId;
      const path = `/api/transactions/${invoice}/give-back`;
      const read = await send(venue.app, admin, "GET", path);
      const [wine] = read.json.lines as { id: string }[];
      const ask = gb.ask("dishes", back, { lineIds: [wine!.id] });
      const body = await gb.giveBackBody(venue, admin, invoice, ask, reasonId);
      const given = await send(venue.app, admin, "POST", path, body);
      expect(given.status, JSON.stringify(given.json)).toBe(200);
    }
    await movedTo(bill, [LIGHTHOUSE, BAKERY, HARBOUR][index]!);
  }
}

async function everythingDelivered() {
  await venue.db.update(printJobs).set({ status: "done", deliveredAt: new Date().toISOString() });
  await venue.db.update(invoiceDeliveries).set({ status: "sent" });
}

describe.each([
  ["paid as a full invoice", false],
  ["made from an accepted receipt", true],
])("Change customer again on an invoice of 42.00, %s", (_, fromReceipt) => {
  it.each(["first", "middle", "last"])(
    "files a second and a third move, back to the first customer, from the %s invoice's page",
    async (page) => {
      const bill = await invoiced(fromReceipt, () => undefined);
      const pages = [bill.saleId];
      const from = () => ({ first: pages[0], last: pages.at(-1) })[page] ?? pages[1] ?? pages[0];
      for (const [leaving, to] of [
        [HARBOUR, LIGHTHOUSE],
        [LIGHTHOUSE, BAKERY],
        [BAKERY, HARBOUR],
      ] as const) {
        expect(await bill.change(to, undefined, from())).toBe("reissued");
        const [credit, invoice] = bill.documents().slice(-2);
        const [{ number }, filed] = [bill.filed(pages.at(-1)!), bill.filed(credit!.id)];
        expect(filed).toMatchObject({ kind: "R4", total: "-42.00", corrects: [{ number }] });
        expect(filedRecipientsOf(venue.db, credit!.id)).toMatchObject([{ taxId: leaving.taxId }]);
        expect(bill.filed(invoice!.id)).toMatchObject({ kind: "F1", total: "42.00" });
        expect(filedRecipientsOf(venue.db, invoice!.id)).toMatchObject([{ taxId: to.taxId }]);
        pages.push(invoice!.id);
      }
      const root = bill.documents()[0]!.id;
      const chain = fromReceipt ? [root, ...pages] : pages;
      expect(linksOf(bill)).toEqual(
        chain.slice(1).map((invoice, i) => ({ root, cancelled: chain[i], invoice })),
      );
      await settlesAt(bill, "42.00");
    },
  );

  it("moves an invoice AEAT refused, once corrected in place and accepted, and moves it back", async () => {
    const bill = await invoiced(fromReceipt, ({ taxId, name }) =>
      taxId === HARBOUR.taxId && name === HARBOUR.legalName ? 1239 : undefined,
    );
    await bill.answer();
    expect(await bill.change(BAKERY)).toBe("details");
    await settlesAt(bill, "42.00");

    await movedTo(bill, LIGHTHOUSE);
    const credit = bill.documents().at(-2)!;
    expect(filedRecipientsOf(venue.db, credit.id)).toMatchObject([{ taxId: BAKERY.taxId }]);
    await settlesAt(bill, "42.00");
    await movedTo(bill, BAKERY);
    await settlesAt(bill, "42.00");
  });

  it("files one updated invoice when AEAT refused the last of two moves", async () => {
    const bill = await invoiced(fromReceipt, refusesUnknown);
    await movedTo(bill, LIGHTHOUSE, UNKNOWN);
    await bill.answer();
    expect(await bill.holds()).toBe("0.00");

    expect(await bill.change(BAKERY)).toBe("details");

    await settlesAt(bill, "42.00");
  });

  it.each([
    ["refused", UNKNOWN, "corrected", 1],
    ["accepted", BAKERY, "new", 3],
  ])(
    "files 30.00 for a customer who waits, a dish off, when the last of two moves was %s",
    async (_, last, files, filed) => {
      const bill = await invoiced(fromReceipt, refusesUnknown);
      await movedTo(bill, LIGHTHOUSE, last);
      await bill.answer();
      await saladOff({ venue, admin }, bill.tabId);
      const { length } = bill.documents();

      expect(await bill.change(HARBOUR)).toBe("waiting");
      const waiting = await inTx(venue, (tx) => readWaitingCustomers(tx, [bill.tabId]));
      expect(waiting.get(bill.tabId)).toMatchObject({ files });
      expect(bill.documents()).toHaveLength(length);
      expect((await fixture.printReopened(venue, bill.tabId)).status).toBe(200);

      expect(bill.documents()).toHaveLength(length + filed);
      expect(bill.documents().at(-1)).toMatchObject({ taxId: HARBOUR.taxId });
      await settlesAt(bill, "30.00");
    },
  );

  it("still moves an invoice moved back to its first customer when AEAT refused a later refund", async () => {
    const bill = await invoiced(fromReceipt, () => undefined);
    await movedTo(bill, LIGHTHOUSE, HARBOUR);
    await fileCorrectiveOf(venue, brandSaleId(bill.newest()), "2.00", sessionId);
    await bill.answer({ [bill.newest()]: 1243 });
    expect(await bill.holds()).toBe("42.00");

    expect(await bill.form()).not.toHaveProperty("neverMoves");
    await movedTo(bill, BAKERY);
  });

  it("files the later move though AEAT refused the credit before it, and holds 42.00 once staff send that credit again", async () => {
    const bill = await invoiced(fromReceipt, () => undefined);
    await movedTo(bill, LIGHTHOUSE);
    const credit = bill.documents().at(-2)!.id;
    await bill.answer({ [credit]: 1243 });
    expect(await bill.holds()).toBe("84.00");
    const { length } = bill.documents();

    await movedTo(bill, BAKERY);

    expect(bill.documents()).toHaveLength(length + 2);
    await bill.answer();
    expect(await bill.holds()).toBe("84.00");
    await pressOnPage(venue, credit, "record-correction");
    await settlesAt(bill, "42.00");
  });

  describe.each([
    ["4.00 back, then a move", ["4.00"], 38, false],
    ["4.00 back between two moves", ["0.00", "4.00"], 38, false],
    ["4.00 back between two moves, the last invoice replaced", ["0.00", "4.00"], 38, true],
    ["money back on each of three invoices", ["3.00", "4.00", "5.00"], 30, false],
    ["the wine of 30.00 given back whole between two moves", ["0.00", "30.00"], 12, false],
    ["no money back and no move, the invoice replaced", [], 42, true],
  ])("%s", (_, backs, left, replaced) => {
    it.each([
      ["nothing changed, printed", false, "print"],
      ["nothing changed, at the day close", false, "day close"],
      ["a dish of 12.00 off, printed", true, "print"],
      ["a dish of 12.00 off, at the day close", true, "day close"],
    ])("closes for what the guest paid: %s", async (_, dishOff, how) => {
      const bill = await invoiced(fromReceipt, () => undefined);
      await givenBackAndMoved(bill, backs);
      if (replaced) await replaceRefused(venue, bill.newest());
      await everythingDelivered();
      if (dishOff) await saladOff({ venue, admin }, bill.tabId);
      else await fixture.reopenInPlace(venue, bill.tabId, { cookie: admin });
      const { length } = bill.documents();

      const at = new Date(Date.now() + 86_400_000);
      if (how === "print")
        expect(await fixture.printReopened(venue, bill.tabId)).toMatchObject({ status: 200 });
      else expect(await newDayCloseJob(venue, { at }).pass()).toBeNull();

      expect(await statusOf(venue, bill.tabId)).toBe("settled");
      expect(bill.documents()).toHaveLength(length + (dishOff ? 1 : 0));
      await settlesAt(bill, (left - (dishOff ? 12 : 0)).toFixed(2));
    });

    it("lists on each invoice's paper only the money given back before it", async () => {
      const bill = await invoiced(fromReceipt, () => undefined);
      await givenBackAndMoved(bill, backs);

      const invoices = linksOf(bill).map(({ invoice }) => invoice);
      const papers = await inTx(venue, async (tx) => {
        const read = [];
        for (const id of invoices.slice(invoices.length - backs.length))
          read.push(await readTransactionReceipt(venue.backend, tx, venue.cfg, id));
        return read;
      });
      const given = backs.map((_, index) =>
        backs.slice(0, index + 1).filter((back) => back !== "0.00"),
      );
      expect(
        papers.map(({ total, payments }) => ({
          total,
          paid: payments!.map(({ amount }) => amount),
          back: payments!.flatMap(({ refunds }) => refunds.map(({ amount }) => amount)),
        })),
      ).toEqual(
        given.map((back) => {
          const total = (42 - back.reduce((sum, each) => sum + Number(each), 0)).toFixed(2);
          return { total, paid: [total], back };
        }),
      );
    });
  });

  it("holds 42.00, sending no refused credit again, when AEAT refused both papers for a future date and the bill moves on", async () => {
    const bill = await invoiced(fromReceipt, () => undefined);
    await movedTo(bill, LIGHTHOUSE);
    const [credit, invoice] = bill.documents().slice(-2);
    await bill.answer({ [credit!.id]: 1112, [invoice!.id]: 1112 });
    expect(await bill.holds()).toBe("42.00");
    const { length } = bill.documents();

    await movedTo(bill, BAKERY);

    await bill.answer();
    expect(await bill.holds()).toBe("42.00");
    expect(bill.documents()).toHaveLength(length + 2);
    expect(await bill.open()).toMatchObject({ cases: 2 });
    const records = sql`select count(*) as n from verifactu_records where sale_id = ${credit!.id}`;
    expect(venue.db.get(records)).toEqual({ n: 1 });
  });
});

it.each([
  ["another customer", LIGHTHOUSE, 2],
  ["the same customer's name", { ...HARBOUR, legalName: "Harbour Foods SL" }, 1],
])(
  "files the first of two tills' changes sent at once, %s, and refuses the second",
  async (_, to, filed) => {
    const bill = await invoiced(false, () => undefined);
    const { latestNumber } = await bill.form();
    const { length } = bill.documents();
    const tillOf = (recipient: typeof HARBOUR, shown: unknown = latestNumber) => {
      const body = { submissionId: randomUUID(), recipient, latestNumber: shown };
      return () =>
        send(venue.app, admin, "POST", `/api/transactions/${bill.saleId}/customer-change`, body);
    };
    const first = tillOf(to);
    const pressed = await Promise.all([first(), tillOf(BAKERY)()]);

    expect(pressed).toEqual([
      { status: 200, json: expect.anything() },
      { status: 409, json: { code: "bill.changed", params: { workingOrderId: bill.tabId } } },
    ]);
    expect(await first()).toEqual(pressed[0]);
    expect(await tillOf(BAKERY, 7)()).toMatchObject({
      status: 400,
      json: { params: { field: "latestNumber" } },
    });
    expect(bill.documents()).toHaveLength(length + filed);
  },
);

it("files one updated invoice when AEAT refused the move of an invoice replaced and then refunded", async () => {
  const bill = await invoiced(false, refusesUnknown);
  const replacement = await replaceRefused(venue, bill.saleId);
  await fileCorrectiveOf(venue, brandSaleId(replacement), "2.00", sessionId);
  await movedTo(bill, UNKNOWN);
  await bill.answer();
  expect(await bill.holds()).toBe("0.00");

  expect(await bill.change(BAKERY)).toBe("details");

  await settlesAt(bill, "40.00");
});

it.each([
  ["by email", { medium: "email" as const, recipient: "middle@example.test" }],
  ["on paper", undefined],
])("sends a later move's credit where the middle invoice went: %s", async (_, way) => {
  const bill = await invoiced(true, () => undefined);
  await gb.markDelivered(venue, bill.saleId, { medium: "email", recipient: "first@example.test" });
  expect(await bill.change(LIGHTHOUSE, way)).toBe("reissued");
  const sent = (id: string) =>
    venue.db.all(sql`select medium, recipient from invoice_deliveries where sale_id = ${id}`);
  const middle = [way ?? { medium: "receipt", recipient: null }];
  expect(sent(bill.newest())).toEqual(middle);

  await movedTo(bill, BAKERY);

  const [credit, invoice] = bill.documents().slice(-2);
  expect(sent(credit!.id)).toEqual(middle);
  expect(sent(invoice!.id)).toEqual([{ medium: "receipt", recipient: null }]);
});
