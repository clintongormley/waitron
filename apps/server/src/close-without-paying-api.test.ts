import { asc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { LEFT_WITHOUT_PAYING_REASON } from "@waitron/adjustments";
import { recordCustomerCorrection } from "@waitron/core";
import {
  adjustments,
  kitchenStations,
  lineServiceCancellations,
  parties,
  printJobs,
  readLiveSeriesIdTx,
  saleSettlements,
  sales,
  taxpayer,
  unpaidDepartures,
  workingOrderLines,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { filedRecords } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { createPinThrottle, loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createPrinter } from "@waitron/printing";
import {
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  thousandthsToDecimal,
} from "@waitron/shared";
import { kitchenTicketWords } from "./i18n/kitchen-ticket.js";
import { attachPrinterToStation } from "./station-printers.js";
import { BAR_SOL, fullInvoice } from "./testing/bill-invoice-fixture.js";
import { takeBillPayment } from "./testing/bill-payment-fixture.js";
import { printedLines } from "./testing/decode-ticket.js";
import { deviceCookieForTest } from "./testing/enrol.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import {
  commandFor,
  counterOrder,
  inTx,
  revisionOf,
  seatWithNoAllergies,
  statusOf,
  type PartyVenue,
} from "./testing/party-venue.js";
import { closingEditsForTest } from "./testing/party-close-fixture.js";
import { personHolding } from "./testing/session-holding.js";
import { saveSetMenuDraft } from "./testing/set-menu-bill-fixture.js";
import {
  addSpecDishesToFullMenu,
  compSpecLine,
  printSpecBill,
  sendSpecDishes,
  sendSpecDraft,
  setupSetMenuSpecVenue,
  specDeps,
  specRows,
  type SpecExtra,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { sendAsTill } from "./testing/signed-in-till.js";
import { setStationPrinting } from "./testing/station-printing.js";
import { mountTillApi } from "./till-api.js";
import { SESSION_COOKIE } from "./till-session.js";
import { markServed } from "./working-order-serving.js";

type Bill = { partyId: string; tabId: string };
type Dish = { name: string; quantity?: string; extras?: SpecExtra[] };

let spec: SpecVenue;
let venue: PartyVenue;
let app: Hono;
let soupOffer: string;
let deviceCookie: string;
/** Holds both rights a close can need. */
let cookie: string;
const pinThrottle = createPinThrottle();
let kitchenPrinter: string;
useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    venue = spec.venue;
  },
});

beforeAll(async () => {
  soupOffer = (await addSpecDishesToFullMenu(spec)).Soup;
  await inTx(venue, (tx) =>
    tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" }),
  );
  kitchenPrinter = await inTx(venue, async (tx) => {
    const { id } = await createPrinter(tx, {
      name: "Kitchen",
      transport: "cloud_poll",
      pollId: crypto.randomUUID(),
    });
    for (const station of await tx.select().from(kitchenStations))
      await attachPrinterToStation(tx, { stationId: station.id, printerId: id });
    return id;
  });
  app = new Hono();
  mountTillApi(
    app,
    {
      ...specDeps(spec),
      cfg: venue.cfg,
      secureCookies: false,
      venueLocale: venue.cfg.locale,
      pinThrottle,
    },
    () => {},
  );
  deviceCookie = await deviceCookieForTest(venue.db, venue.cfg.origin.deviceId);
  cookie = await signedInHolding("sale.void", "sale.rectify");
});

async function signedInHolding(...permissions: string[]): Promise<string> {
  const personId = await personHolding(venue.db, permissions, { pinHash: fixturePinHash("5555") });
  const { token } = await inTx(venue, (tx) =>
    loginWithPin(tx, { deviceId: venue.cfg.origin.deviceId, personId, pin: "5555" }),
  );
  return `${SESSION_COOKIE}=${token}; ${deviceCookie}`;
}

const seated = async (): Promise<Bill> =>
  seatWithNoAllergies(venue, await venue.table(crypto.randomUUID()));

/** Sends full-menu dishes to the bill, fired unless told. */
async function sendDishes(bill: Bill, dishes: Dish[], release: "fire" | "hold" = "fire") {
  const draft = await saveSetMenuDraft(
    venue,
    bill,
    ...dishes.map(({ name, quantity = "1", extras }) => ({
      menuItemId: name === "Soup" ? soupOffer : venue.item(name),
      menuVersionId: spec.daily.versionId,
      quantity,
      ...(extras === undefined ? {} : { extras }),
    })),
  );
  await sendSpecDraft(spec, bill.partyId, draft.id, release);
}

const rowNamed = async (bill: Bill, name: string, nth = 0) =>
  (await specRows(spec, bill.tabId)).filter((row) => row.name === name)[nth]!;

async function serve(bill: Bill, name: string, nth = 0) {
  const { id, quantity } = await rowNamed(bill, name, nth);
  const command = await commandFor(venue, bill.partyId);
  await inTx(venue, (tx) =>
    markServed(
      tx,
      venue.cfg,
      bill.partyId,
      [{ lineId: id, quantity: thousandthsToDecimal(quantity) }],
      { ...command, submissionId: crypto.randomUUID() },
    ),
  );
}

/** A Daily menu, fired: its Soup not served, its Sirloin served; 14.00 + 5.00. */
async function sendDailySirloinServed(bill: Bill) {
  await sendSpecDishes(
    spec,
    bill,
    [
      { dish: "Soup", from: spec.daily },
      { dish: "Sirloin", from: spec.daily },
    ],
    "fire",
  );
  await serve(bill, "Sirloin");
}

const payCash = (bill: Bill, amount: string, ownReceipt = false) =>
  takeBillPayment(
    specDeps(spec),
    venue.cfg,
    bill.tabId,
    {
      submissionId: crypto.randomUUID(),
      kind: "contribution",
      amount,
      method: "cash",
      tendered: amount,
      applied: amount,
      tip: "0.00",
      ...(ownReceipt ? { ownReceipt } : {}),
    },
    venue.operator,
  );

const print = async (bill: Bill) =>
  brandSaleId((await printSpecBill(spec, bill.partyId, bill.tabId)).saleId!);

const ask = (billId: string, as = cookie) =>
  sendAsTill({ app, cookie: as }, "GET", `/api/bills/${billId}/close-without-paying`);

async function read(bill: Bill, as = cookie) {
  const { status, body } = await ask(bill.tabId, as);
  expect(status, JSON.stringify(body)).toBe(200);
  return body;
}

/** Every row of every table, by table. */
function everyRow() {
  const tables = venue.db.all<{ name: string }>(
    sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%'`,
  );
  return Object.fromEntries(
    tables.map(({ name }) => [name, venue.db.all(sql`select * from ${sql.identifier(name)}`)]),
  );
}

const group = (total: string, ...dishes: [string, string, "kept"?][]) => ({
  total,
  dishes: dishes.map(([name, amount, kept]) => ({
    lineId: expect.any(String),
    name,
    quantity: "1.000",
    amount,
    chargeKept: kept === "kept",
  })),
});

it("shows Served, Sent and Held and writes nothing", async () => {
  const bill = await seated();
  await sendDailySirloinServed(bill);
  await sendDishes(bill, [{ name: "Soup", quantity: "3", extras: [spec.bread] }]);
  await serve(bill, "Soup", 1);
  await sendDishes(bill, [{ name: "Burger" }], "hold");
  await payCash(bill, "5.00");
  await print(bill);

  const before = everyRow();
  const shown = await read(bill);
  expect(everyRow()).toEqual(before);
  expect(shown).toEqual({
    ending: "unpaid",
    receipt: { number: expect.stringMatching(/^A/), issuedAt: expect.any(String) },
    served: group("26.50", ["Daily menu", "19.00"], ["Sirloin", "0.00"], ["Soup", "7.50"]),
    sent: group("15.00", ["Soup", "0.00", "kept"], ["Soup", "7.50"], ["Soup", "7.50"]),
    held: group("12.00", ["Burger", "12.00"]),
    payments: [{ method: "cash", amount: "5.00" }],
    paid: "5.00",
    unpaid: "21.50",
    correctedReceiptPrints: true,
    needs: [],
    refusal: null,
    shown: expect.stringMatching(/^[0-9a-f]{64}$/),
  });
});

it("answers the cancel ending when nothing was served", async () => {
  const bill = await seated();
  await sendDishes(bill, [{ name: "Soup" }]);
  await sendDishes(bill, [{ name: "Burger" }], "hold");
  await print(bill);
  expect(await read(bill)).toMatchObject({
    ending: "cancel",
    served: group("0.00"),
    sent: group("6.00", ["Soup", "6.00"]),
    held: group("12.00", ["Burger", "12.00"]),
    unpaid: "0.00",
    refusal: null,
  });
});

describe("what was paid", () => {
  /** A Soup served (6.00) and a Burger (12.00) not, in the order given, then `pay`, then printed. */
  async function soupServed(names: string[], amount: string, ownReceipt: boolean) {
    const bill = await seated();
    await sendDishes(
      bill,
      names.map((name) => ({ name })),
    );
    await serve(bill, "Soup");
    await payCash(bill, amount, ownReceipt);
    await print(bill);
    return read(bill);
  }

  it.each([
    ["equal", "6.00", "0.00", false],
    ["over", "7.00", "-1.00", false],
    ["by a payment on account", "6.00", "0.00", true],
  ])("says the payments cover the served dishes: %s", async (_, amount, unpaid, ownReceipt) => {
    expect(await soupServed(["Soup", "Burger"], amount, ownReceipt)).toMatchObject({
      ending: "unpaid",
      served: group("6.00", ["Soup", "6.00"]),
      payments: [{ method: "cash", amount }],
      paid: amount,
      unpaid,
      correctedReceiptPrints: false,
      refusal: { code: "bill.served_dishes_paid" },
    });
  });

  it("refuses a payment on account only when the receipt's other dishes cannot carry it", async () => {
    const paid = { served: { total: "6.00" }, paid: "5.00", unpaid: "1.00" };
    expect(await soupServed(["Burger", "Soup"], "5.00", true)).toMatchObject({
      ...paid,
      correctedReceiptPrints: true,
      refusal: null,
    });
    expect(await soupServed(["Soup", "Burger"], "5.00", true)).toMatchObject({
      ...paid,
      correctedReceiptPrints: false,
      refusal: { code: "bill.advance_on_receipt" },
    });
  });

  it("refuses nothing when the served dishes are worth 0.00 and nothing was paid", async () => {
    const bill = await seated();
    await sendDishes(bill, [{ name: "Burger" }, { name: "Water" }]);
    await compSpecLine(spec, bill.tabId, (await rowNamed(bill, "Water")).id);
    await serve(bill, "Water");
    await print(bill);
    expect(await read(bill)).toMatchObject({
      ending: "unpaid",
      served: group("0.00", ["Water", "0.00"]),
      unpaid: "0.00",
      refusal: null,
    });
  });
});

it("refuses a bill with no table", async () => {
  const billId = await counterOrder(venue, "Burger");
  expect(await ask(billId)).toEqual({
    status: 409,
    body: { error: { code: "bill.not_at_table", params: { workingOrderId: billId } } },
  });
});

it("refuses a bill with no receipt", async () => {
  const bill = await seated();
  await sendDishes(bill, [{ name: "Burger" }]);
  expect(await ask(bill.tabId)).toEqual({
    status: 409,
    body: { error: { code: "bill.not_issued", params: { workingOrderId: bill.tabId } } },
  });
});

it("needs names only the rights this person lacks, and no sale.rectify when 0.00 comes off", async () => {
  const neither = await signedInHolding();
  const voids = await signedInHolding("sale.void");
  const rectifies = await signedInHolding("sale.rectify");
  const bill = await seated();
  await sendDishes(bill, [{ name: "Soup" }, { name: "Burger" }]);
  await serve(bill, "Soup");
  await print(bill);
  const needs = async (of: Bill, as: string) => (await read(of, as)).needs;
  expect(await needs(bill, neither)).toEqual(["sale.void", "sale.rectify"]);
  expect(await needs(bill, voids)).toEqual(["sale.rectify"]);
  expect(await needs(bill, rectifies)).toEqual(["sale.void"]);

  const kept = await seated();
  await sendDailySirloinServed(kept);
  await print(kept);
  expect(await read(kept, neither)).toMatchObject({
    sent: group("0.00", ["Soup", "0.00", "kept"]),
    needs: ["sale.void"],
    correctedReceiptPrints: false,
  });
});

it("shown stays the same until the bill or its invoice's customer changes", async () => {
  const bill = await seated();
  await sendDishes(bill, [{ name: "Soup" }, { name: "Burger" }, { name: "Flan" }]);
  await serve(bill, "Soup");
  await fullInvoice(venue, bill.tabId, BAR_SOL);
  const saleId = await print(bill);
  const first = (await read(bill)).shown;
  expect((await read(bill)).shown).toBe(first);

  await inTx(venue, async (tx) =>
    recordCustomerCorrection(tx, venue.backend, {
      origin: venue.cfg.origin,
      operationDescription: "Restaurante",
      nodeId: venue.cfg.nodeId,
      seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, venue.cfg.nodeId, "full_corrective")),
      correctsSaleId: saleId,
      counterparty: {
        taxId: BAR_SOL.taxId,
        legalName: BAR_SOL.legalName,
        countryCode: BAR_SOL.countryCode,
      },
      recipientAddress: "6 Sea Road, 28013 Madrid, Madrid",
      authz: { sessionId: venue.operator.sessionId },
      clock: venue.clock,
    }),
  );
  const corrected = (await read(bill)).shown;
  expect(corrected).not.toBe(first);

  await serve(bill, "Flan");
  expect((await read(bill)).shown).not.toBe(corrected);
});

describe("closing it", () => {
  type Send = {
    as?: string;
    shown?: string;
    override?: { personId: string; pin: string };
    [field: string]: unknown;
  };

  /** The request a till sends after reading the window. */
  async function requestFor(bill: Bill, { as = cookie, shown, ...more }: Send = {}) {
    return {
      submissionId: crypto.randomUUID(),
      ending: "unpaid",
      shown: shown ?? (await read(bill, as)).shown,
      expectedPartyRevision: await revisionOf(venue, bill.partyId),
      expectedEdits: await inTx(venue, (tx) => closingEditsForTest(tx, bill.partyId)),
      ...more,
    };
  }

  const post = (bill: Bill, body: object, as = cookie) =>
    sendAsTill({ app, cookie: as }, "POST", `/api/bills/${bill.tabId}/close-without-paying`, body);

  /** Closes the bill; answers what was filed and printed for it. */
  async function closed(bill: Bill, options: Send = {}) {
    const request = await requestFor(bill, options);
    const before = { records: (await filedRecords(venue.db)).length, jobs: (await jobs()).length };
    const { status, body } = await post(bill, request, options.as);
    expect(status, JSON.stringify(body)).toBe(200);
    const printed = (await jobs()).slice(before.jobs);
    return {
      request,
      body,
      filed: (await filedRecords(venue.db)).slice(before.records),
      slips: printed
        .filter((job) => job.printerId === kitchenPrinter)
        .map((job) => printedLines(job.payload).join("\n")),
      receipts: printed.filter((job) => job.printerId !== kitchenPrinter),
    };
  }

  const receiptNumber = async (bill: Bill) =>
    ((await read(bill)).receipt as { number: string }).number;

  const jobs = () =>
    venue.db
      .select()
      .from(printJobs)
      .orderBy(sql`${printJobs}.rowid`);

  const departureOf = (bill: Bill) =>
    venue.db.select().from(unpaidDepartures).where(eq(unpaidDepartures.workingOrderId, bill.tabId));

  const cancellationsOf = (bill: Bill) =>
    venue.db
      .select({
        name: adjustments.lineName,
        quantity: adjustments.quantity,
        reduction: adjustments.reduction,
        nominal: adjustments.nominalValue,
        stage: adjustments.stage,
        chargeKept: adjustments.chargeKept,
        approvedBy: adjustments.approvedBy,
        reasonId: adjustments.reasonId,
        action: adjustments.action,
      })
      .from(adjustments)
      .where(eq(adjustments.workingOrderId, bill.tabId))
      .orderBy(sql`${adjustments}.rowid`);

  const stoppedOn = (bill: Bill) =>
    venue.db
      .select({ name: workingOrderLines.name, quantity: lineServiceCancellations.quantity })
      .from(lineServiceCancellations)
      .innerJoin(workingOrderLines, eq(workingOrderLines.id, lineServiceCancellations.lineId))
      .where(eq(workingOrderLines.workingOrderId, bill.tabId))
      .orderBy(asc(workingOrderLines.lineNo));

  const partyState = async (bill: Bill) =>
    (await venue.db.select().from(parties).where(eq(parties.id, bill.partyId)))[0]!.state;

  const cancellation = (name: string, reduction: number, more: object = {}) => ({
    name,
    quantity: 1000,
    reduction,
    nominal: reduction,
    stage: "fired",
    chargeKept: false,
    approvedBy: null,
    reasonId: LEFT_WITHOUT_PAYING_REASON.id,
    action: "cancel",
    ...more,
  });

  /** Every row but the sign-in's own, which each request may stamp. */
  const bookRows = () => ({ ...everyRow(), till_sessions: [] });

  async function refuses(bill: Bill, body: object, refusal: object, as = cookie) {
    const before = bookRows();
    const answer = await post(bill, body, as);
    expect(bookRows()).toEqual(before);
    expect({ status: answer.status, ...(answer.body.error as object) }).toMatchObject(refusal);
  }

  /** A fired Soup, served, and a fired Burger not; printed. */
  async function soupServed(names = ["Soup", "Burger"]) {
    const bill = await seated();
    await sendDishes(
      bill,
      names.map((name) => ({ name })),
    );
    await serve(bill, "Soup");
    return bill;
  }

  it("nothing comes off: files nothing", async () => {
    const bill = await soupServed(["Soup"]);
    const saleId = await print(bill);
    const { body, filed, receipts, slips } = await closed(bill);
    expect(filed).toEqual([]);
    expect([receipts, slips]).toEqual([[], []]);
    expect(body).toEqual({
      state: "closed",
      departures: [
        {
          id: expect.any(String),
          workingOrderId: bill.tabId,
          saleId,
          invoiceNumber: expect.stringMatching(/^A/),
          amount: "6.00",
        },
      ],
    });
    expect(await departureOf(bill)).toMatchObject([
      { saleId, amount: 600, reason: LEFT_WITHOUT_PAYING_REASON.names.es },
    ]);
    expect(await cancellationsOf(bill)).toEqual([]);
    expect(await partyState(bill)).toBe("closed");
  });

  it("only kept dishes come off: files nothing, cancel slips sent", async () => {
    const bill = await seated();
    await sendDailySirloinServed(bill);
    await print(bill);
    const { filed, slips, receipts } = await closed(bill);
    expect(filed).toEqual([]);
    expect(receipts).toEqual([]);
    expect(slips).toEqual([expect.stringContaining("Soup")]);
    expect(slips[0]).toContain(kitchenTicketWords("es").void);
    expect(await cancellationsOf(bill)).toEqual([cancellation("Soup", 0, { chargeKept: true })]);
    expect(await stoppedOn(bill)).toEqual([{ name: "Soup", quantity: 1000 }]);
    expect(await departureOf(bill)).toMatchObject([{ amount: 1900 }]);
  });

  it("dishes come off: one R5 by substitution, printed once", async () => {
    const bill = await soupServed();
    await sendDishes(bill, [{ name: "Soup", extras: [spec.bread] }], "hold");
    await payCash(bill, "2.00");
    const original = await print(bill);
    const corrects = [await receiptNumber(bill)];
    const { filed, slips, receipts } = await closed(bill);
    expect(filed).toEqual([
      {
        cancellation: false,
        saleId: expect.any(String),
        kind: "R5",
        method: "S",
        total: "6.00",
        // The receipt's own 2.33 less 1.77 for what came off.
        vat: "0.56",
        replaced: { base: "23.17", vat: "2.33" },
        corrects,
      },
    ]);
    const [corrective] = await venue.db.select().from(sales).where(eq(sales.id, filed[0]!.saleId!));
    expect(corrective).toMatchObject({ correctsSaleId: original, total: -1950 });
    expect(receipts).toMatchObject([{ saleId: corrective!.id, receiptCopy: false }]);
    expect(slips).toEqual([expect.stringContaining("BURG"), expect.stringContaining("Soup")]);
    expect(await cancellationsOf(bill)).toEqual([
      cancellation("Burger", 1200),
      cancellation("Soup", 750, { stage: "held" }),
    ]);
    expect(await stoppedOn(bill)).toEqual([
      { name: "Burger", quantity: 1000 },
      { name: "Soup", quantity: 1000 },
    ]);
    expect(await departureOf(bill)).toMatchObject([{ saleId: original, amount: 400 }]);
    expect(await partyState(bill)).toBe("closed");
  });

  it("a set menu with nothing served comes off whole, its price on its first dish", async () => {
    const bill = await seated();
    await sendDishes(bill, [{ name: "Burger" }]);
    await serve(bill, "Burger");
    await sendSpecDishes(
      spec,
      bill,
      [
        { dish: "Soup", from: spec.daily },
        { dish: "Hake", from: spec.daily },
      ],
      "fire",
    );
    await print(bill);
    const { filed } = await closed(bill);
    expect(filed).toMatchObject([{ kind: "R5", method: "S", total: "12.00" }]);
    expect(await cancellationsOf(bill)).toEqual([
      cancellation("Soup", 1400),
      cancellation("Hake", 0),
    ]);
  });

  it("full invoice: one R1 by substitution", async () => {
    const bill = await soupServed();
    await fullInvoice(venue, bill.tabId, BAR_SOL, { medium: "receipt" });
    const original = await print(bill);
    const corrects = [await receiptNumber(bill)];
    const { filed, receipts } = await closed(bill);
    expect(filed).toEqual([
      {
        cancellation: false,
        saleId: expect.any(String),
        kind: "R1",
        method: "S",
        total: "6.00",
        vat: "0.55",
        replaced: { base: "16.36", vat: "1.64" },
        corrects,
      },
    ]);
    const [corrective] = await venue.db.select().from(sales).where(eq(sales.id, filed[0]!.saleId!));
    expect(corrective).toMatchObject({
      correctsSaleId: original,
      counterpartyTaxId: BAR_SOL.taxId,
    });
    expect(receipts).toMatchObject([{ saleId: corrective!.id }]);
    expect(await departureOf(bill)).toMatchObject([{ amount: 600 }]);
  });

  it("files nothing unless the same approver holds sale.rectify", async () => {
    const waiter = await signedInHolding();
    const voider = await signedInHolding("sale.void");
    const approver = async (...permissions: string[]) => ({
      personId: await personHolding(venue.db, permissions, { pinHash: fixturePinHash("5555") }),
      pin: "5555",
    });
    const both = await approver("sale.void", "sale.rectify");
    const bill = await soupServed();
    await print(bill);

    const lacking = (permission: string) => ({
      status: 403,
      code: "authorization.not_permitted",
      params: { permission },
    });
    const ask = (as: string, override?: object) =>
      requestFor(bill, { as, ...(override && { override }) } as Send);
    await refuses(bill, await ask(waiter), lacking("sale.void"), waiter);
    for (const [held, missing] of [
      ["sale.void", "sale.rectify"],
      ["sale.rectify", "sale.void"],
    ] as const)
      await refuses(bill, await ask(waiter, await approver(held)), lacking(missing), waiter);

    const failures = vi.spyOn(pinThrottle, "recordFailure");
    onTestFinished(() => failures.mockRestore());
    for (const as of [waiter, voider]) {
      failures.mockClear();
      await refuses(
        bill,
        await ask(as, { ...both, pin: "0000" }),
        { status: 401, code: "pin.invalid" },
        as,
      );
      expect(failures).toHaveBeenCalledTimes(1);
    }

    const { filed } = await closed(bill, { as: waiter, override: both });
    expect(filed).toMatchObject([{ kind: "R5", total: "6.00" }]);
    expect(await departureOf(bill)).toMatchObject([{ authorizedBy: both.personId }]);
    expect(await cancellationsOf(bill)).toEqual([
      cancellation("Burger", 1200, { approvedBy: both.personId }),
    ]);

    const rectifier = await approver("sale.rectify");
    const second = await soupServed();
    await print(second);
    await closed(second, { as: voider, override: rectifier });
    expect(await departureOf(second)).toMatchObject([{ authorizedBy: rectifier.personId }]);

    const kept = await seated();
    await sendDailySirloinServed(kept);
    await print(kept);
    const { filed: none } = await closed(kept, {
      as: waiter,
      override: await approver("sale.void"),
    });
    expect(none).toEqual([]);
  });

  it("an advance that fits files, one that does not is refused", async () => {
    const fits = await soupServed(["Burger", "Soup"]);
    await payCash(fits, "5.00", true);
    await print(fits);
    const { filed } = await closed(fits);
    expect(filed).toMatchObject([{ kind: "R5", method: "S", total: "1.00" }]);
    expect(await departureOf(fits)).toMatchObject([{ amount: 100 }]);

    const not = await soupServed(["Soup", "Burger"]);
    await payCash(not, "5.00", true);
    await print(not);
    await refuses(not, await requestFor(not), { status: 409, code: "bill.advance_on_receipt" });
  });

  /** A Water given free, served, and a Burger not. */
  async function freeWaterServed() {
    const bill = await seated();
    await sendDishes(bill, [{ name: "Burger" }, { name: "Water" }]);
    await compSpecLine(spec, bill.tabId, (await rowNamed(bill, "Water")).id);
    await serve(bill, "Water");
    return bill;
  }

  it("served dishes worth 0.00, nothing paid: by differences, never an annulment, then settled", async () => {
    const bill = await freeWaterServed();
    const original = await print(bill);
    const corrects = [await receiptNumber(bill)];
    const { body, filed } = await closed(bill);
    expect(filed).toMatchObject([
      {
        cancellation: false,
        kind: "R5",
        method: "I",
        total: "-12.00",
        vat: "-1.09",
        corrects,
      },
    ]);
    expect(body).toEqual({ state: "closed", departures: [] });
    expect(await departureOf(bill)).toEqual([]);
    expect(await statusOf(venue, bill.tabId)).toBe("settled");
    expect(
      await venue.db.select().from(saleSettlements).where(eq(saleSettlements.saleId, original)),
    ).toHaveLength(1);
  });

  it("the same is refused when something was paid", async () => {
    const bill = await freeWaterServed();
    await payCash(bill, "5.00");
    await print(bill);
    await refuses(bill, await requestFor(bill), { status: 409, code: "bill.served_dishes_paid" });
  });

  it("a second send files nothing", async () => {
    const bill = await soupServed();
    await print(bill);
    const { request, body } = await closed(bill);
    const before = bookRows();
    expect(await post(bill, request)).toEqual({ status: 200, body });
    expect(bookRows()).toEqual(before);
  });

  it("a held dish on printed paper gets its correction", async () => {
    await inTx(venue, (tx) => setStationPrinting(tx, { printHeldWork: true }));
    onTestFinished(() => inTx(venue, (tx) => setStationPrinting(tx, { printHeldWork: false })));
    const bill = await soupServed(["Soup"]);
    await sendDishes(bill, [{ name: "Burger" }], "hold");
    const paper = printedLines((await jobs()).at(-1)!.payload).join("\n");
    expect(paper).toContain(kitchenTicketWords("es").hold);
    expect(paper).toContain("BURG");
    await print(bill);
    const { slips } = await closed(bill);
    expect(slips).toHaveLength(1);
    expect(slips[0]).toContain(kitchenTicketWords("es").holdCancelled);
    expect(slips[0]).toContain("BURG");
    expect(await stoppedOn(bill)).toEqual([{ name: "Burger", quantity: 1000 }]);
  });

  it("refuses when the bill or its party changed since it was read", async () => {
    const bill = await soupServed();
    await print(bill);
    const shown = (await read(bill)).shown as string;
    await serve(bill, "Burger");
    const changed = { status: 409, code: "bill.changed", params: { workingOrderId: bill.tabId } };
    await refuses(bill, await requestFor(bill, { shown, expectedPartyRevision: 0 }), changed);
    await refuses(bill, await requestFor(bill, { expectedPartyRevision: 0 }), {
      status: 409,
      code: "party.out_of_date",
    });
  });

  it("takes only the unpaid ending, and only on a bill with a dish served", async () => {
    const bill = await seated();
    await sendDishes(bill, [{ name: "Burger" }]);
    await print(bill);
    await refuses(bill, await requestFor(bill), { status: 409, code: "bill.changed" });
    await refuses(bill, await requestFor(bill, { ending: "cancel" }), {
      status: 400,
      code: "management.request_invalid",
      params: { field: "ending" },
    });
  });

  it("files nothing on a damaged chain", async () => {
    const bill = await soupServed();
    const saleId = await print(bill);
    const damaged = vi.spyOn(venue.backend, "checkIntegrity").mockResolvedValue({
      ok: false,
      checked: 1,
      issues: [{ code: "predecessor-hash-mismatch", params: {} }],
    } as Awaited<ReturnType<PartyVenue["backend"]["checkIntegrity"]>>);
    onTestFinished(() => damaged.mockRestore());
    await refuses(bill, await requestFor(bill), {
      status: 409,
      code: "invoice_correction.chain_unsound",
      params: { saleId },
    });
  });

  it("keeps nothing, the corrective included, when stopping the kitchen fails", async () => {
    const bill = await soupServed();
    await print(bill);
    const request = await requestFor(bill);
    venue.db.run(sql`create trigger refuse_stop before insert on line_service_cancellations
      begin select raise(abort, 'stop refused'); end`);
    onTestFinished(() => void venue.db.run(sql`drop trigger refuse_stop`));
    const filing = vi.spyOn(venue.backend, "recordCorrection");
    onTestFinished(() => filing.mockRestore());
    await refuses(bill, request, { status: 500 });
    expect(filing).toHaveBeenCalledTimes(1);
  });
});
