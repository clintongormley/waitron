import { TORTE } from "./testing/venue-dessert.js";
import { reopeningsOf } from "./testing/bill-reopenings.js";
import { billRefundFields, seedPendingCardPayment } from "./testing/bill-payment-fixture.js";
import { ticketItemsWithBill } from "./testing/ticket-items-with-bill.js";
import { seedDeviceProfiles, seedZone } from "@waitron/db/testing/seed.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { observedMoveBillBody } from "./testing/move-bill-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { closingEditsForTest, readBillsOfParties } from "./testing/party-close-fixture.js";
import { billOwes } from "./party-close.js";
import { addGroupedTabRound, setOrderInvoiceChoice } from "./testing/order-writer-fixture.js";
import { readBillEditState } from "./bill-editing.js";
import { observedGroupSender } from "./testing/group-composition-fixture.js";
import { partyBillEditsForTest } from "./testing/table-action-fixture.js";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  refunds,
  billPayments,
  diningTables,
  invoiceDeliveries,
  kitchenStations,
  partyTables,
  parties,
  printJobs,
  saleSettlements,
  sales,
  taxpayer,
  tenders,
  ticketItems,
  unpaidDepartures,
  workingOrderLines,
  withTransaction,
} from "@waitron/db";
import { listOutstandingSales } from "@waitron/core";
import type { FiscalBackend } from "@waitron/fiscal";
import { hashPin, loginWithPin } from "@waitron/identity";
import { decimal, saleId as brandSaleId } from "@waitron/shared";
import { credit } from "./testing/order-venue.js";
import { setNeedsClearingInEveryDepartment } from "./testing/needs-clearing.js";
import { offerProducts } from "./testing/zone-offers.js";
import { decodeTicket } from "./testing/decode-ticket.js";
import { issueOrderInvoice, printOrderForTest } from "./testing/issue-order.js";
import {
  inTx,
  partyRevisionOf,
  paymentRows,
  placedCounterBillMovedTo,
  provisionBillVenue,
  fiscalRecordCount,
  seatedWith,
  send as rawGroupSend,
  strandedPending,
  statusOf,
  tabWith,
  type Answer,
  type BillVenue,
} from "./testing/bill-venue.js";
import { readInvoiceNumbers } from "./stored-order-lines.js";
import { cancelBillRequest, closeWithoutPayingPath } from "./testing/cancel-bill.js";
import { changeThenPress } from "./testing/exactly-paid-fixture.js";
import {
  closeReopening,
  dishesOf,
  reopenInPlace,
  serve,
} from "./testing/split-after-print-fixture.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { reopenForAdvance } from "./bill-reopen.js";
import { BY_DAY_CLOSE } from "./by-day-close.js";
import { markServed } from "./working-order-serving.js";
import { readOrderRevision } from "./working-order-context.js";
import { setStationsWaitForPass } from "./testing/pass-waiting.js";
import { DEVICE_COOKIE } from "./device-session.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { mountTillApi } from "./till-api.js";
import { SESSION_COOKIE } from "./till-session.js";
import { seedGivenAwayLine } from "./testing/cancel-line.js";
import { zeroBillHoldingMoney } from "./testing/zero-bill-holding-money.js";
import {
  BASIC_ACTIONS,
  revokedDeviceSessionCookie,
  seedSessionDevice,
  sessionCookieForTest,
} from "./testing/session-device.js";
import "./errors.js";
import { watchDerivations, watchedOrder } from "./testing/watched-scrypt.js";

vi.mock("node:crypto", async (importOriginal) =>
  (await import("./testing/watched-scrypt.js")).watchedCrypto(await importOriginal()),
);

let venue: BillVenue;
let ticketThenPayZone: string;
let prepayZone: string;
let supervisorId: string;
/** The supervisor's own session on the first till's device. */
let supervisorCookie: string;
/** The staff operator's session on a device allowed every capability, with no device cookie. */
let staffSessionCookie: string;

const SUPERVISOR_PIN = "7777";
const REASON = "Left without paying";

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    ticketThenPayZone = (
      await inTx(venue, (tx) => offerProducts(tx, { zone: "counter", orderStart: "counter" }))
    ).zoneId;
    prepayZone = await inTx(venue, async (tx) => {
      const [zone] = [await seedZone(tx, { name: "Prepaid counter" })];
      return (await offerProducts(tx, { zone: { zoneId: zone!.id }, orderStart: "counter" }))
        .zoneId;
    });
    const session = await inTx(venue, async (tx) => {
      const [person] = await seedPersons(tx, {
        displayName: "Sophia",
        pinHash: hashPin(SUPERVISOR_PIN),
        role: "supervisor",
      });
      supervisorId = person!.id;
      return loginWithPin(tx, {
        deviceId: venue.deviceId,
        personId: supervisorId,
        pin: SUPERVISOR_PIN,
      });
    });
    // Every station prints to the receipt printer, so a fire is seen as kitchen print jobs.
    db.run(sql`
      update kitchen_stations set printer_ids = (
        select json_group_array(distinct receipt_printer_id) from devices
        where receipt_printer_id is not null
      )
    `);
    const [, ...device] = venue.cookie.split("; ");
    supervisorCookie = [`${SESSION_COOKIE}=${session.token}`, ...device].join("; ");
    const staffDeviceId = await seedSessionDevice(db);
    // On the printer the venue's other devices print their receipts on.
    db.run(sql`
      update devices set receipt_printer_id =
        (select receipt_printer_id from devices where id = ${venue.deviceId})
      where id = ${staffDeviceId}
    `);
    const staff = await inTx(venue, (tx) =>
      loginWithPin(tx, { deviceId: staffDeviceId, personId: venue.operatorId, pin: "5555" }),
    );
    staffSessionCookie = await sessionCookieForTest(db, staff.token);
  },
});

async function depart(partyId: string, body: Record<string, unknown>, cookie = supervisorCookie) {
  const bills = (await readBillsOfParties(venue.db, [partyId])).get(partyId)!;
  return send(venue.app, cookie, "POST", `/api/parties/${partyId}/unpaid-departure`, {
    billId: (bills.find((bill) => billOwes(bill)) ?? bills[0])?.workingOrderId,
    ...body,
  });
}

function revisionOf(partyId: string): number {
  const [row] = venue.db.all<{ revision: number }>(
    sql`select revision from parties where id = ${partyId}`,
  );
  return row!.revision;
}

function departuresOf(billId: string) {
  return inTx(venue, (tx) =>
    tx.select().from(unpaidDepartures).where(eq(unpaidDepartures.workingOrderId, billId)),
  );
}

async function invoiceNumbersOf(billId: string) {
  const issued = await salesOf(billId);
  return inTx(venue, (tx) =>
    readInvoiceNumbers(
      tx,
      issued.map((sale) => brandSaleId(sale.id)),
    ),
  );
}

function salesOf(billId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({ id: sales.id, total: sales.total, settledAt: saleSettlements.settledAt })
      .from(sales)
      .leftJoin(saleSettlements, eq(saleSettlements.saleId, sales.id))
      .where(eq(sales.workingOrderId, billId)),
  );
}

async function partyState(partyId: string) {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({ state: parties.state, closedBy: parties.closedBy })
      .from(parties)
      .where(eq(parties.id, partyId)),
  );
  return row!;
}

async function tableHeldBy(tableId: string): Promise<string | null> {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({ partyId: partyTables.partyId })
      .from(partyTables)
      .where(and(eq(partyTables.tableId, tableId), sql`${partyTables.leftAt} is null`)),
  );
  return row?.partyId ?? null;
}

async function needsClearingSince(tableId: string): Promise<string | null> {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({ since: diningTables.needsClearingSince })
      .from(diningTables)
      .where(eq(diningTables.id, tableId)),
  );
  return row!.since;
}

/** Nothing of the refused departure was written: no invoice, no record, the party still open. */
async function expectNothingWritten(
  partyId: string,
  billId: string,
  billStatus: "open" | "placed" = "open",
): Promise<void> {
  expect(fiscalRecordCount(venue, billId)).toBe(0);
  expect(await departuresOf(billId)).toEqual([]);
  expect(await statusOf(venue, billId)).toBe(billStatus);
  expect((await partyState(partyId)).state).toBe("open");
}

/** Records a corrective of 2.00 base (-2.20) against the bill's invoice. */
function creditTwoEuros(billId: string): Promise<void> {
  return credit(venue, billId, "2.00", "-2.20");
}

function nextInvoiceNumbers(): { id: string; next: number }[] {
  return venue.db.all<{ id: string; next: number }>(
    sql`select id, (select coalesce(max(sales.invoice_number), 0) + 1 from sales where sales.series_id = invoice_series.id) as next from invoice_series order by id`,
  );
}

it("an invoiced unpaid departure cannot become a counter waiting order", async () => {
  const party = await seatedWith(venue, "Steak");
  const departed = await depart(party.partyId, {
    expectedPartyRevision: revisionOf(party.partyId),
    reason: "Guest left without paying",
  });
  expect(departed.status).toBe(200);
  const path = `/api/bills/${party.tabId}/move`;
  const moved = await send(
    venue.app,
    supervisorCookie,
    "POST",
    path,
    await observedMoveBillBody(venue.db, path, {
      to: { counter: { zoneId: ticketThenPayZone } },
      expectedPartyRevision: revisionOf(party.partyId),
    }),
  );
  expect(moved.status).toBe(409);
  expect(moved.json).toMatchObject({ code: "party.not_open" });
  const waiting = await send(venue.app, venue.cookie, "GET", "/api/orders/counter-waiting");
  expect(waiting.status).toBe(200);
  expect(waiting.json).toEqual(expect.any(Array));
  expect(waiting.json).not.toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: party.tabId, invoiceNumber: expect.any(String) }),
    ]),
  );
});

it("Move bill still refuses an invoiced unpaid departure, its party closed, a table to go to", async () => {
  const party = await seatedWith(venue, "Steak");
  const departed = await depart(party.partyId, {
    expectedPartyRevision: revisionOf(party.partyId),
    reason: "Guest left without paying",
  });
  expect(departed.status).toBe(200);
  expect((await partyState(party.partyId)).state).toBe("closed");
  const path = `/api/bills/${party.tabId}/move`;
  const moved = await send(
    venue.app,
    supervisorCookie,
    "POST",
    path,
    await observedMoveBillBody(venue.db, path, {
      to: { tableId: party.tableId },
      otherPartyId: null,
      partyId: party.partyId,
      expectedPartyRevision: revisionOf(party.partyId),
    }),
  );
  expect(moved.status).toBe(409);
  expect(moved.json).toMatchObject({ code: "party.not_open" });
  expect(await tableHeldBy(party.tableId)).toBeNull();
});

describe("recording that a table left without paying", () => {
  it("issues a saved full invoice when the party leaves without paying", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    await inTx(venue, (tx) =>
      tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" }),
    );
    await setOrderInvoiceChoice(venue.db, venue.backend, venue.cfg, party.tabId, {
      revision: await inTx(venue, (tx) => readOrderRevision(tx, party.tabId)),
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Customer SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    const answer = await depart(party.partyId, {
      expectedPartyRevision: party.revision,
      reason: REASON,
    });

    expect(answer.status, JSON.stringify(answer)).toBe(200);
    expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
    expect(
      venue.db.all(sql`select tipo_factura from verifactu_records
      where sale_id in (select id from sales where working_order_id = ${party.tabId})`),
    ).toEqual([{ tipo_factura: "F1" }]);
    expect(
      venue.db.all(sql`select counterparty_tax_id from sales
      where working_order_id = ${party.tabId}`),
    ).toEqual([{ counterparty_tax_id: "B12345674" }]);
    expect(await salesOf(party.tabId)).toEqual([
      { id: expect.any(String), total: 3000, settledAt: null },
    ]);
    expect(await departuresOf(party.tabId)).toEqual([
      expect.objectContaining({ workingOrderId: party.tabId, amount: 3000, reason: REASON }),
    ]);
    expect(await partyState(party.partyId)).toEqual({ state: "closed", closedBy: supervisorId });
    expect(await tableHeldBy(party.tableId)).toBeNull();
  });

  it("invoices the open bill in full, leaves it unpaid, records who and why, and frees the table", async () => {
    const party = await seatedWith(venue, "Red wine bottle");

    const answer = await depart(party.partyId, {
      expectedPartyRevision: party.revision,
      reason: `  ${REASON}  `,
    });

    expect(answer.status).toBe(200);
    expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
    const issued = await salesOf(party.tabId);
    expect(issued).toEqual([{ id: expect.any(String), total: 3000, settledAt: null }]);
    expect(await statusOf(venue, party.tabId)).toBe("placed");
    expect(await departuresOf(party.tabId)).toEqual([
      {
        id: expect.any(String),
        partyId: party.partyId,
        workingOrderId: party.tabId,
        saleId: issued[0]!.id,
        amount: 3000,
        reason: REASON,
        recordedBy: supervisorId,
        authorizedBy: supervisorId,
        source: "device",
        deviceId: venue.deviceId,
        recordedAt: expect.any(String),
        reopenings: 0,
      },
    ]);
    expect(answer.json).toEqual({
      state: "closed",
      departures: [
        {
          id: (await departuresOf(party.tabId))[0]!.id,
          workingOrderId: party.tabId,
          saleId: issued[0]!.id,
          invoiceNumber: expect.stringMatching(/^A/),
          amount: "30.00",
        },
      ],
    });
    expect(await partyState(party.partyId)).toEqual({ state: "closed", closedBy: supervisorId });
    expect(await tableHeldBy(party.tableId)).toBeNull();
    expect(await needsClearingSince(party.tableId)).toBeNull();
  });

  it("leaves the table needing clearing when its department has Needs clearing on", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    await inTx(venue, (tx) => setNeedsClearingInEveryDepartment(tx, true));
    try {
      const answer = await depart(party.partyId, {
        expectedPartyRevision: party.revision,
        reason: REASON,
      });

      expect(answer.status).toBe(200);
      expect(await tableHeldBy(party.tableId)).toBeNull();
      expect(await needsClearingSince(party.tableId)).not.toBeNull();
    } finally {
      await inTx(venue, (tx) => setNeedsClearingInEveryDepartment(tx, false));
    }
  });

  it("removes the unserved kitchen item and queues its cancellation slip", async () => {
    const counts = () =>
      venue.db.all<{ items: number; kitchen: number; corrections: number; prints: number }>(sql`
        select (select count(*) from ticket_items) as items,
               (select count(*) from kitchen_print_jobs where correction_slip = false) as kitchen,
               (select count(*) from kitchen_print_jobs where correction_slip = true) as corrections,
               (select count(*) from print_jobs) as prints
      `)[0];
    const atStart = counts();
    const party = await seatedWith(venue, "Red wine bottle");
    const before = counts();
    // The control: sending the dish is seen by all three counts.
    expect(before!.items).toBeGreaterThan(atStart!.items);
    expect(before!.kitchen).toBeGreaterThan(atStart!.kitchen);
    expect(before!.prints).toBeGreaterThan(atStart!.prints);

    const answer = await depart(party.partyId, {
      expectedPartyRevision: party.revision,
      reason: REASON,
    });

    expect(answer.status).toBe(200);
    expect(counts()).toEqual({
      items: before!.items - 1,
      kitchen: before!.kitchen,
      corrections: before!.corrections + 1,
      prints: before!.prints + 1,
    });
  });

  it("refuses a request from a session whose device has been revoked, and writes nothing", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    const revoked = await revokedDeviceSessionCookie(venue.db, supervisorId, SUPERVISOR_PIN);

    const answer = await depart(
      party.partyId,
      { expectedPartyRevision: party.revision, reason: REASON },
      revoked,
    );

    expect(answer).toMatchObject({ status: 401, json: { code: "device.unauthorized" } });
    await expectNothingWritten(party.partyId, party.tabId);
  });

  it("prints no receipt on a till that may not, lists it as not delivered, and can still print it again", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    await depart(party.partyId, { expectedPartyRevision: party.revision, reason: REASON });
    const [issued] = await salesOf(party.tabId);
    const receiptsOf = () =>
      inTx(venue, (tx) => tx.select().from(printJobs).where(eq(printJobs.saleId, issued!.id)));
    expect(await receiptsOf()).toEqual([]);
    const listed = await inTx(venue, (tx) =>
      tx.select().from(invoiceDeliveries).where(eq(invoiceDeliveries.saleId, issued!.id)),
    );
    expect(listed).toMatchObject([{ medium: "receipt", status: "failed", printJobId: null }]);

    const reprinted = await send(
      venue.app,
      staffSessionCookie,
      "POST",
      `/api/sales/${party.tabId}/reprint`,
    );

    expect(reprinted.status).toBe(200);
    expect(await receiptsOf()).toHaveLength(1);
  });

  it("keeps the closed party's bills readable", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    await depart(party.partyId, { expectedPartyRevision: party.revision, reason: REASON });

    const bills = await send(venue.app, venue.cookie, "GET", `/api/parties/${party.partyId}/bills`);

    expect(bills.status).toBe(200);
    expect(bills.json).toEqual([
      expect.objectContaining({
        workingOrderId: party.tabId,
        status: "placed",
        total: "30.00",
        outstanding: "30.00",
        receiptAvailable: true,
      }),
    ]);
  });
});

describe("who may record it", () => {
  it("refuses an operator without the permission, and writes nothing", async () => {
    const party = await seatedWith(venue, "Red wine bottle");

    const answer = await depart(
      party.partyId,
      { expectedPartyRevision: party.revision, reason: REASON },
      venue.cookie,
    );

    expect(answer).toMatchObject({
      status: 403,
      json: {
        code: "authorization.not_permitted",
        params: { permission: "sale.void" },
      },
    });
    await expectNothingWritten(party.partyId, party.tabId);
  });

  it("records it for an operator with a supervisor's PIN, naming the supervisor as authorising", async () => {
    const party = await seatedWith(venue, "Red wine bottle");

    const answer = await depart(
      party.partyId,
      {
        expectedPartyRevision: party.revision,
        reason: REASON,
        override: { personId: supervisorId, pin: SUPERVISOR_PIN },
      },
      venue.cookie,
    );

    expect(answer.status).toBe(200);
    expect(await departuresOf(party.tabId)).toEqual([
      expect.objectContaining({ recordedBy: venue.operatorId, authorizedBy: supervisorId }),
    ]);
    expect((await partyState(party.partyId)).closedBy).toBe(venue.operatorId);
  });

  it("records it from a handheld for a person holding the permission, filing under the handheld", async () => {
    const [profile] = await inTx(venue, (tx) =>
      seedDeviceProfiles(tx, {
        name: "Handheld",
        formFactor: "pos",
        capabilities: [...BASIC_ACTIONS, "take-cash"],
      }),
    );
    const handheld = await enrolDeviceForTest(venue.db, venue.cfg, {
      name: "Handheld",
      profileId: profile!.id,
    });
    const party = await seatedWith(venue, "Red wine bottle");
    const onHandheld = await inTx(venue, (tx) =>
      loginWithPin(tx, {
        deviceId: handheld.deviceId,
        personId: supervisorId,
        pin: SUPERVISOR_PIN,
      }),
    );

    const answer = await depart(
      party.partyId,
      { expectedPartyRevision: party.revision, reason: REASON },
      `${SESSION_COOKIE}=${onHandheld.token}; ${DEVICE_COOKIE}=${handheld.deviceId}.${handheld.token}`,
    );

    expect(answer).toMatchObject({ status: 200, json: { state: "closed" } });
    expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
    expect(await departuresOf(party.tabId)).toEqual([
      expect.objectContaining({
        amount: 3000,
        recordedBy: supervisorId,
        authorizedBy: supervisorId,
        source: "device",
        deviceId: handheld.deviceId,
      }),
    ]);
    expect((await partyState(party.partyId)).state).toBe("closed");
  });

  it("records the departure under the device it was recorded on", async () => {
    const [profile] = await inTx(venue, (tx) =>
      seedDeviceProfiles(tx, {
        name: "Handheld origin",
        formFactor: "pos",
        capabilities: [...BASIC_ACTIONS, "take-cash"],
      }),
    );
    const handheld = await enrolDeviceForTest(venue.db, venue.cfg, {
      name: "Handheld origin",
      profileId: profile!.id,
    });
    const party = await seatedWith(venue, "Red wine bottle");
    const onHandheld = await inTx(venue, (tx) =>
      loginWithPin(tx, {
        deviceId: handheld.deviceId,
        personId: supervisorId,
        pin: SUPERVISOR_PIN,
      }),
    );

    const answer = await depart(
      party.partyId,
      { expectedPartyRevision: party.revision, reason: REASON },
      `${SESSION_COOKIE}=${onHandheld.token}; ${DEVICE_COOKIE}=${handheld.deviceId}.${handheld.token}`,
    );

    expect(answer.status).toBe(200);
    const expected = [{ source: "device", device_id: handheld.deviceId }];
    expect(
      venue.db.all(
        sql`select source, device_id from unpaid_departures where working_order_id = ${party.tabId}`,
      ),
    ).toEqual(expected);
    expect(
      venue.db.all(
        sql`select source, device_id from sales where working_order_id = ${party.tabId}`,
      ),
    ).toEqual(expected);
  });

  it("refuses a wrong supervisor PIN, and writes nothing", async () => {
    const party = await seatedWith(venue, "Red wine bottle");

    const answer = await depart(
      party.partyId,
      {
        expectedPartyRevision: party.revision,
        reason: REASON,
        override: { personId: supervisorId, pin: "0000" },
      },
      venue.cookie,
    );

    expect(answer).toMatchObject({ status: 401, json: { code: "pin.invalid" } });
    await expectNothingWritten(party.partyId, party.tabId);
  });

  it("lists the active holders of the permission, and no one else, by id and name only", async () => {
    const listed = await send(
      venue.app,
      venue.cookie,
      "GET",
      "/api/adjustment-approvers?permission=sale.void",
    );

    expect(listed.status).toBe(200);
    const people = listed.json as unknown as Record<string, unknown>[];
    const ids = people.map((person) => person.personId);
    expect(ids).toEqual(expect.arrayContaining([venue.adminId, supervisorId]));
    expect(ids).not.toContain(venue.operatorId);
    for (const person of people) expect(Object.keys(person)).toEqual(["personId", "displayName"]);
  });
});

describe("a supervisor's PIN on a departure", () => {
  const anotherWriter = () => withTransaction(venue.db, (tx) => tx.execute(sql`select 1`));

  afterEach(async () => {
    await watchedOrder();
  });

  it("is checked while another writer commits, outside the write lock", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    watchDerivations(SUPERVISOR_PIN, anotherWriter, anotherWriter, anotherWriter);

    const answer = await depart(
      party.partyId,
      {
        expectedPartyRevision: party.revision,
        reason: REASON,
        override: { personId: supervisorId, pin: SUPERVISOR_PIN },
      },
      venue.cookie,
    );

    expect(answer.status).toBe(200);
    expect(await watchedOrder()).toEqual(["writer", "derived"]);
    expect(await departuresOf(party.tabId)).toEqual([
      expect.objectContaining({ recordedBy: venue.operatorId, authorizedBy: supervisorId }),
    ]);
  });
});

describe("the reason", () => {
  it.each([undefined, null, "", "not-a-bill"])(
    "requires the selected bill id (%s)",
    async (billId) => {
      const party = await seatedWith(venue, "Red wine bottle");
      const answer = await depart(party.partyId, {
        billId,
        expectedPartyRevision: party.revision,
        reason: REASON,
      });
      expect(answer).toMatchObject({
        status: 400,
        json: { code: "management.request_invalid", params: { field: "billId" } },
      });
      await expectNothingWritten(party.partyId, party.tabId);
    },
  );

  it.each([
    ["missing", undefined],
    ["blank", "   "],
    ["too long", "x".repeat(501)],
    ["not text", 42],
  ])("refuses a %s reason, and writes nothing", async (_, reason) => {
    const party = await seatedWith(venue, "Red wine bottle");

    const answer = await depart(party.partyId, {
      expectedPartyRevision: party.revision,
      ...(reason === undefined ? {} : { reason }),
    });

    expect(answer).toMatchObject({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "reason" } },
    });
    await expectNothingWritten(party.partyId, party.tabId);
  });

  it("refuses an override that is not an object, and writes nothing", async () => {
    const party = await seatedWith(venue, "Red wine bottle");

    const answer = await depart(
      party.partyId,
      { expectedPartyRevision: party.revision, reason: REASON, override: SUPERVISOR_PIN },
      venue.cookie,
    );

    expect(answer).toMatchObject({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "override" } },
    });
    await expectNothingWritten(party.partyId, party.tabId);
  });

  it("takes a reason of exactly 500 characters", async () => {
    const party = await seatedWith(venue, "Red wine bottle");

    const answer = await depart(party.partyId, {
      expectedPartyRevision: party.revision,
      reason: "x".repeat(500),
    });

    expect(answer.status).toBe(200);
  });
});

describe("a bill reopened in place", () => {
  it("is closed unchanged, filing nothing, then recorded as left unpaid", async () => {
    const party = await seatedWith(venue, "Small beer");
    await printOrderForTest(
      { ...venue, admission: testTradingAdmission() },
      venue.cfg,
      party.tabId,
      venue.operatorId,
    );
    const reopened = await reopenInPlace(venue, party.tabId);
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    const sold = await salesOf(party.tabId);
    const revision = revisionOf(party.partyId);

    const answer = await depart(party.partyId, {
      billId: party.tabId,
      expectedPartyRevision: revision,
      reason: REASON,
    });

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
    expect(await salesOf(party.tabId)).toEqual(sold);
    expect(reopeningsOf(venue.db, party.tabId)).toEqual([
      { closedHow: "unchanged", correctiveSaleId: null },
    ]);
    expect(await departuresOf(party.tabId)).toMatchObject([
      { saleId: sold[0]!.id, amount: sold[0]!.total },
    ]);
    expect(await statusOf(venue, party.tabId)).toBe("placed");
    expect(revisionOf(party.partyId)).toBeGreaterThan(revision);
  });

  it("is recorded as left unpaid with how many times a person had reopened it, not the box", async () => {
    const party = await seatedWith(venue, "Small beer");
    await printOrderForTest(
      { ...venue, admission: testTradingAdmission() },
      venue.cfg,
      party.tabId,
      venue.operatorId,
    );
    await inTx(venue, (tx) =>
      reopenForAdvance(tx, { clock: venue.clock }, party.tabId, BY_DAY_CLOSE),
    );
    venue.db.run(sql`update bill_reopenings set closed_at = reopened_at, closed_how = 'day_close'
      where working_order_id = ${party.tabId}`);
    venue.db.run(sql`update working_orders set status = 'placed' where id = ${party.tabId}`);
    for (let press = 0; press < 2; press += 1) {
      const reopened = await reopenInPlace(venue, party.tabId);
      expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
      closeReopening(venue, party.tabId);
    }

    const answer = await depart(party.partyId, {
      billId: party.tabId,
      expectedPartyRevision: revisionOf(party.partyId),
      reason: REASON,
    });

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await departuresOf(party.tabId)).toMatchObject([{ reopenings: 2 }]);
  });

  /** The press that moves these dishes of the table's bill to a new one. */
  async function movingToNewBill(party: { tabId: string; partyId: string }, lineIds: string[]) {
    const path = `/api/bills/${party.tabId}/move-dishes`;
    const expectedPartyRevision = revisionOf(party.partyId);
    const asked = { lineIds, toBillId: null, expectedPartyRevision };
    const body = await observedBillActionBody(venue.db, path, asked);
    return () => send(venue.app, venue.cookie, "POST", path, body);
  }

  it.each([
    ["Record unpaid departure, its button pressed", true, "departure"],
    ["Record unpaid departure, its button not pressed", false, "departure"],
    ["Close without paying, its button not pressed", false, "close"],
  ])("with every dish moved off it: %s, frees the table", async (_, pressed, way) => {
    const party = await seatedWith(venue, "Small beer");
    await printOrderForTest(
      { ...venue, admission: testTradingAdmission() },
      venue.cfg,
      party.tabId,
      venue.operatorId,
    );
    const reopened = await reopenInPlace(venue, party.tabId);
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    const [receipt] = await salesOf(party.tabId);
    const salesBefore = venue.db.all<{ n: number }>(sql`select max(rowid) as n from sales`)[0]!.n;
    const lineIds = (await dishesOf(venue, party.tabId)).map((line) => line.id);
    const move = await movingToNewBill(party, lineIds);
    const moved = await (pressed ? changeThenPress(venue, party.tabId, move) : move());
    expect(moved.status, JSON.stringify(moved.json)).toBe(200);
    const billId = moved.json.billId as string;
    const served = await serve(venue, party, billId);
    expect(served.status, JSON.stringify(served.json)).toBe(200);
    expect(
      venue.db.all(
        sql`select closed_how as how from bill_reopenings where working_order_id = ${party.tabId}`,
      ),
    ).toEqual([{ how: pressed ? "printed" : null }]);
    const closeWithoutPaying = async () => {
      const closing = closeWithoutPayingPath(billId);
      const view = await send(venue.app, supervisorCookie, "GET", closing);
      const request = await cancelBillRequest(venue.db, billId, view.json.shown);
      return send(venue.app, supervisorCookie, "POST", closing, { ...request, ending: "unpaid" });
    };
    const revision = revisionOf(party.partyId);

    const answer = await (way === "close"
      ? closeWithoutPaying()
      : depart(party.partyId, { billId, expectedPartyRevision: revision, reason: REASON }));

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      state: "closed",
      departures: [{ workingOrderId: billId, amount: "3.00" }],
    });
    const filed = venue.db.all<{ workingOrderId: string | null; correctsSaleId: string | null }>(
      sql`select working_order_id as workingOrderId, corrects_sale_id as correctsSaleId, total
        from sales where rowid > ${salesBefore} order by rowid`,
    );
    expect(filed).toEqual([
      { workingOrderId: null, correctsSaleId: receipt!.id, total: -300 },
      { workingOrderId: billId, correctsSaleId: null, total: 300 },
    ]);
    expect(await departuresOf(billId)).toHaveLength(1);
    expect(fiscalRecordCount(venue, billId)).toBe(1);
    expect(await statusOf(venue, party.tabId)).toBe("settled");
    expect(await statusOf(venue, billId)).toBe("placed");
    expect((await partyState(party.partyId)).state).toBe("closed");
    expect(await tableHeldBy(party.tableId)).toBeNull();
  });

  it("closes by itself, filing its correction once, when the two bills its dishes went to leave unpaid with no press", async () => {
    const party = await seatedWith(venue, "Small beer", "Croquettes");
    const deps = { ...venue, admission: testTradingAdmission() };
    await printOrderForTest(deps, venue.cfg, party.tabId, venue.operatorId);
    expect((await reopenInPlace(venue, party.tabId)).status).toBe(200);
    const [receipt] = await salesOf(party.tabId);
    const salesBefore = venue.db.all<{ n: number }>(sql`select max(rowid) as n from sales`)[0]!.n;
    const bills: string[] = [];
    for (const { id } of await dishesOf(venue, party.tabId)) {
      const moved = await (await movingToNewBill(party, [id]))();
      expect(moved.status, JSON.stringify(moved.json)).toBe(200);
      bills.push(moved.json.billId as string);
    }
    const reopenings = () => reopeningsOf(venue.db, party.tabId).map(({ closedHow }) => closedHow);
    expect(reopenings()).toEqual([null]);

    for (const billId of bills) {
      const expectedPartyRevision = revisionOf(party.partyId);
      const answer = await depart(party.partyId, { billId, expectedPartyRevision, reason: REASON });
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      expect(reopenings()).toEqual(["split"]);
    }

    const filed = venue.db.all(
      sql`select working_order_id as billId, corrects_sale_id as corrects, total
        from sales where rowid > ${salesBefore} order by rowid`,
    );
    expect(filed).toEqual([
      { billId: null, corrects: receipt!.id, total: -1300 },
      { billId: bills[0], corrects: null, total: 300 },
      { billId: bills[1], corrects: null, total: 1000 },
    ]);
    expect((await partyState(party.partyId)).state).toBe("closed");
  });
});

describe("bills already presented", () => {
  it("files no second invoice for a bill invoiced when it was placed, and records what that invoice still owes", async () => {
    const party = await seatedWith(venue, "Small beer");
    const placedId = await placedCounterBillMovedTo(venue, ticketThenPayZone, party, true);
    await creditTwoEuros(placedId);
    const [invoiced] = await salesOf(placedId);

    const answer = await depart(party.partyId, {
      billId: placedId,
      expectedPartyRevision: revisionOf(party.partyId),
      reason: REASON,
    });

    expect(answer.status).toBe(200);
    expect(fiscalRecordCount(venue, placedId)).toBe(1);
    expect(await salesOf(placedId)).toEqual([invoiced]);
    expect(await departuresOf(placedId)).toEqual([
      expect.objectContaining({ saleId: invoiced!.id, amount: 1580 }),
    ]);
    expect(fiscalRecordCount(venue, party.tabId)).toBe(0);
    expect(await departuresOf(party.tabId)).toEqual([]);
  });

  it("invoices in full a bill placed without an invoice", async () => {
    const party = await seatedWith(venue, "Small beer");
    const placedId = await placedCounterBillMovedTo(venue, prepayZone, party);
    expect(await salesOf(placedId)).toEqual([]);

    const answer = await depart(party.partyId, {
      billId: placedId,
      expectedPartyRevision: revisionOf(party.partyId),
      reason: REASON,
    });

    expect(answer.status).toBe(200);
    expect(fiscalRecordCount(venue, placedId)).toBe(1);
    const [invoiced] = await salesOf(placedId);
    expect(invoiced).toMatchObject({ total: 1800, settledAt: null });
    expect(await statusOf(venue, placedId)).toBe("placed");
    expect(await departuresOf(placedId)).toEqual([
      expect.objectContaining({ saleId: invoiced!.id, amount: 1800 }),
    ]);
  });

  it("records a bill presented after a part payment at the counter as left unpaid", async () => {
    const party = await seatedWith(venue, "Small beer");
    const id = await placedCounterBillMovedTo(venue, prepayZone, party, false, async (sent) => {
      const part = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${sent}/payments`,
        {
          submissionId: randomUUID(),
          kind: "contribution",
          amount: "5.00",
          method: "cash",
          tendered: "5.00",
          applied: "5.00",
          tip: "0.00",
          expectedEdit: null,
        },
      );
      expect(part.status).toBe(200);
    });

    const answer = await depart(party.partyId, {
      billId: id,
      expectedPartyRevision: revisionOf(party.partyId),
      reason: REASON,
    });

    expect(answer.status, JSON.stringify(answer)).toBe(200);
    expect(await salesOf(id)).toEqual([{ id: expect.any(String), total: 1800, settledAt: null }]);
    expect(fiscalRecordCount(venue, id)).toBe(1);
    expect(await departuresOf(id)).toEqual([expect.objectContaining({ amount: 1300 })]);
    expect(await departuresOf(party.tabId)).toEqual([]);
  });
});

describe("a presented bill whose card is in flight", () => {
  function pay(billId: string) {
    return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/payments`, {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "card",
      entry: "reader",
      applied: "18.00",
      tip: "0.00",
    });
  }

  /** Everything a departure could write, across the venue. */
  function snapshot() {
    return venue.db.all(sql`
      select
        (select count(*) from sales) as sales,
        (select count(*) from verifactu_records) as fiscalRecords,
        (select count(*) from sale_settlements) as settlements,
        (select count(*) from unpaid_departures) as departures,
        (select count(*) from print_jobs) as printJobs
    `)[0];
  }

  function cardPaymentsOf(billId: string) {
    return venue.db.all<{ state: string; saleId: string | null }>(sql`
      select state, sale_id as saleId from payments
      where working_order_id = ${billId} order by created_at`);
  }

  describe.each([
    { label: "with an invoice", issued: true },
    { label: "with no invoice", issued: false },
  ])("$label", ({ issued }) => {
    const presented = (party: { partyId: string; tableId: string }) =>
      placedCounterBillMovedTo(venue, issued ? ticketThenPayZone : prepayZone, party, issued);

    it("refuses a departure while the bill's card is at the reader, writing nothing, and the card then pays the bill", async () => {
      const party = await seatedWith(venue, "Small beer");
      const placedId = await presented(party);
      const salesBefore = await salesOf(placedId);
      const calls = venue.card.collectCalls.length;
      const release = venue.card.holdNextCollect();
      let paying: ReturnType<typeof pay> | undefined;
      let observed;
      try {
        paying = pay(placedId);
        await expect.poll(() => venue.card.collectCalls.length).toBe(calls + 1);
        const before = snapshot();
        const revision = revisionOf(party.partyId);
        const answer = await depart(party.partyId, {
          billId: placedId,
          expectedPartyRevision: revision,
          reason: REASON,
        });
        observed = {
          answer,
          before,
          after: snapshot(),
          revision,
          revisionAfter: revisionOf(party.partyId),
          sales: await salesOf(placedId),
          departures: await departuresOf(placedId),
          status: await statusOf(venue, placedId),
        };
      } finally {
        release();
      }
      const paid = await paying;

      expect(observed.answer).toMatchObject({
        status: 409,
        json: { code: "order.payment_in_flight", params: { workingOrderId: placedId } },
      });
      expect(observed.after).toEqual(observed.before);
      expect(observed.revisionAfter).toBe(observed.revision);
      expect(observed.sales).toEqual(salesBefore);
      expect(observed.departures).toEqual([]);
      expect(observed.status).toBe("placed");
      await expectNothingWritten(party.partyId, party.tabId);
      expect(paid.status).toBe(200);
      expect(paid.json.outcome).toBe("received");
      const sales = await salesOf(placedId);
      expect(sales).toHaveLength(1);
      expect(sales[0]!.settledAt).not.toBeNull();
      expect(cardPaymentsOf(placedId)).toEqual([{ state: "captured", saleId: sales[0]!.id }]);
      expect(await statusOf(venue, placedId)).toBe("settled");
    });

    it("refuses a departure while a card captured for the bill is not yet on a sale, writing nothing", async () => {
      const party = await seatedWith(venue, "Small beer");
      const placedId = await presented(party);
      const salesBefore = await salesOf(placedId);
      venue.card.crashNextCollect("captured");
      expect((await pay(placedId)).status).toBe(500);
      const before = snapshot();
      const revision = revisionOf(party.partyId);

      const answer = await depart(party.partyId, {
        billId: placedId,
        expectedPartyRevision: revision,
        reason: REASON,
      });

      expect(answer).toMatchObject({
        status: 409,
        json: { code: "order.payment_in_flight", params: { workingOrderId: placedId } },
      });
      expect(snapshot()).toEqual(before);
      expect(revisionOf(party.partyId)).toBe(revision);
      expect(await salesOf(placedId)).toEqual(salesBefore);
      expect(await departuresOf(placedId)).toEqual([]);
      expect(await statusOf(venue, placedId)).toBe("placed");
      await expectNothingWritten(party.partyId, party.tabId);
    });

    it("records the departure after the bill's card was declined", async () => {
      const party = await seatedWith(venue, "Small beer");
      const placedId = await presented(party);
      venue.card.failNextCollect();
      expect(await pay(placedId)).toMatchObject({ status: 200, json: { outcome: "declined" } });

      const answer = await depart(party.partyId, {
        billId: placedId,
        expectedPartyRevision: revisionOf(party.partyId),
        reason: REASON,
      });

      expect(answer.status).toBe(200);
      const [invoiced] = await salesOf(placedId);
      expect(invoiced).toMatchObject({ total: 1800, settledAt: null });
      expect(await departuresOf(placedId)).toEqual([
        expect.objectContaining({ saleId: invoiced!.id, amount: 1800 }),
      ]);
      expect(cardPaymentsOf(placedId)).toEqual([{ state: "failed", saleId: null }]);
      expect((await partyState(party.partyId)).state).toBe("open");
    });
  });
  it("refuses a departure while a card captured for the party's second presented bill is not yet on a sale, writing nothing", async () => {
    const party = await seatedWith(venue, "Small beer");
    const firstId = await placedCounterBillMovedTo(venue, ticketThenPayZone, party, true);
    const secondId = await placedCounterBillMovedTo(venue, prepayZone, party);
    venue.card.crashNextCollect("captured");
    expect((await pay(secondId)).status).toBe(500);
    const before = snapshot();
    const revision = revisionOf(party.partyId);

    const answer = await depart(party.partyId, {
      billId: secondId,
      expectedPartyRevision: revision,
      reason: REASON,
    });

    expect(answer).toMatchObject({
      status: 409,
      json: { code: "order.payment_in_flight", params: { workingOrderId: secondId } },
    });
    expect(snapshot()).toEqual(before);
    expect(revisionOf(party.partyId)).toBe(revision);
    for (const billId of [party.tabId, firstId, secondId]) {
      expect(await departuresOf(billId)).toEqual([]);
    }
    expect(await statusOf(venue, firstId)).toBe("placed");
    expect(await statusOf(venue, secondId)).toBe("placed");
    await expectNothingWritten(party.partyId, party.tabId);
  });
});

describe("a bill that owes nothing", () => {
  it("settles a presented bill whose corrective brought it to nothing, so no sale is left owing nothing", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    const placedId = await placedCounterBillMovedTo(venue, ticketThenPayZone, party, true);
    await credit(venue, placedId, "16.36", "-18.00");
    const [invoiced] = await salesOf(placedId);

    const answer = await depart(party.partyId, {
      expectedPartyRevision: revisionOf(party.partyId),
      reason: REASON,
    });

    expect(answer.status).toBe(200);
    expect((await partyState(party.partyId)).state).toBe("open");
    expect(
      (
        await depart(party.partyId, {
          billId: placedId,
          expectedPartyRevision: revisionOf(party.partyId),
          reason: REASON,
        })
      ).status,
    ).toBe(200);
    expect(answer.json.departures).toEqual([
      expect.objectContaining({ workingOrderId: party.tabId, amount: "30.00" }),
    ]);
    expect(await departuresOf(placedId)).toEqual([]);
    expect(await departuresOf(party.tabId)).toEqual([expect.objectContaining({ amount: 3000 })]);
    expect((await partyState(party.partyId)).state).toBe("closed");
    expect(await salesOf(placedId)).toEqual([
      { id: invoiced!.id, total: 1800, settledAt: expect.any(String) },
    ]);
    expect(await statusOf(venue, placedId)).toBe("settled");
    expect(fiscalRecordCount(venue, placedId)).toBe(1);
    const outstanding = (await inTx(venue, listOutstandingSales)).map((sale) => sale.saleId);
    expect(outstanding).not.toContain(invoiced!.id);
    const [owed] = await salesOf(party.tabId);
    expect(outstanding).toContain(owed!.id);
  });

  it("invoices and settles an open bill whose every line was given away, beside a bill it records", async () => {
    const anna = await seatedWith(venue, "Small beer");
    await seedGivenAwayLine(venue, anna.tabId, 1);
    const lewis = await seatedWith(venue, "Red wine bottle");
    const joined = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/parties/${anna.partyId}/join`,
      {
        tableId: lewis.tableId,
        expectedEdits: await inTx(venue, (tx) =>
          partyBillEditsForTest(tx, [anna.partyId, lewis.partyId]),
        ),
        expectedPartyRevision: revisionOf(anna.partyId),
        otherPartyId: lewis.partyId,
        expectedOtherPartyRevision: revisionOf(lewis.partyId),
      },
    );
    expect(joined.status).toBe(200);

    const answer = await depart(anna.partyId, {
      expectedPartyRevision: revisionOf(anna.partyId),
      reason: REASON,
    });

    expect(answer.status).toBe(200);
    expect(answer.json.departures).toEqual([]);
    expect(
      (
        await depart(anna.partyId, {
          billId: lewis.tabId,
          expectedPartyRevision: revisionOf(anna.partyId),
          reason: REASON,
        })
      ).status,
    ).toBe(200);
    expect(await departuresOf(lewis.tabId)).toEqual([expect.objectContaining({ amount: 3000 })]);
    expect(await departuresOf(anna.tabId)).toEqual([]);
    expect(fiscalRecordCount(venue, anna.tabId)).toBe(1);
    const [given] = await salesOf(anna.tabId);
    expect(given).toEqual({ id: expect.any(String), total: 0, settledAt: expect.any(String) });
    expect(await statusOf(venue, anna.tabId)).toBe("settled");
    const outstanding = (await inTx(venue, listOutstandingSales)).map((sale) => sale.saleId);
    expect(outstanding).not.toContain(given!.id);
    expect((await partyState(anna.partyId)).state).toBe("closed");
  });

  it("closes a party whose only owing bill a corrective has brought to nothing, settling it and recording no departure", async () => {
    const party = await seatedWith(venue);
    const placedId = await placedCounterBillMovedTo(venue, ticketThenPayZone, party, true);
    await credit(venue, placedId, "16.36", "-18.00");
    const [invoiced] = await salesOf(placedId);

    const answer = await depart(party.partyId, {
      expectedPartyRevision: revisionOf(party.partyId),
      reason: REASON,
    });

    expect(answer).toMatchObject({ status: 200, json: { state: "closed", departures: [] } });
    expect(await departuresOf(placedId)).toEqual([]);
    expect(fiscalRecordCount(venue, placedId)).toBe(1);
    expect(await salesOf(placedId)).toEqual([
      { id: invoiced!.id, total: 1800, settledAt: expect.any(String) },
    ]);
    expect(await statusOf(venue, placedId)).toBe("settled");
    expect((await partyState(party.partyId)).state).toBe("closed");
    expect(await tableHeldBy(party.tableId)).toBeNull();
  });

  it("closes a party whose only owing bill was given away in full, invoicing it at 0.00 and settling it", async () => {
    const party = await seatedWith(venue, "Small beer");
    await seedGivenAwayLine(venue, party.tabId, 1);

    const answer = await depart(party.partyId, {
      expectedPartyRevision: revisionOf(party.partyId),
      reason: REASON,
    });

    expect(answer).toMatchObject({ status: 200, json: { state: "closed", departures: [] } });
    expect(await departuresOf(party.tabId)).toEqual([]);
    expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
    expect(await salesOf(party.tabId)).toEqual([
      { id: expect.any(String), total: 0, settledAt: expect.any(String) },
    ]);
    expect(await statusOf(venue, party.tabId)).toBe("settled");
    expect(
      await inTx(venue, (tx) =>
        ticketItemsWithBill(tx).where(eq(workingOrderLines.workingOrderId, party.tabId)),
      ),
    ).toEqual([]);
    expect(
      venue.db.all<{ collected: string | null }>(
        sql`select collected_at as collected from working_orders where id = ${party.tabId}`,
      ),
    ).toEqual([{ collected: expect.any(String) }]);
    expect((await partyState(party.partyId)).state).toBe("closed");
    expect(await tableHeldBy(party.tableId)).toBeNull();
  });
});

describe("a bill holding more than it comes to", () => {
  it("refuses an open bill whose total is zero but which holds money, and writes nothing", async () => {
    const { partyId, billId } = await zeroBillHoldingMoney(venue);

    const answer = await depart(partyId, {
      billId,
      expectedPartyRevision: revisionOf(partyId),
      reason: REASON,
    });

    expect(answer).toEqual({
      status: 409,
      json: { code: "bill.overpaid", params: { workingOrderId: billId } },
    });
    expect(await salesOf(billId)).toEqual([]);
    expect(await departuresOf(billId)).toEqual([]);
    expect(await statusOf(venue, billId)).toBe("open");
    expect(
      (await send(venue.app, venue.cookie, "GET", `/api/working-orders/${billId}/payments`)).json,
    ).toMatchObject({ total: "0.00", received: "15.00", overpaid: "15.00" });
  });
});

describe("what the departure dialog lists for each bill (GET /api/parties/:id/bills)", () => {
  async function billsOf(partyId: string): Promise<Record<string, unknown>[]> {
    const listed = await send(venue.app, venue.cookie, "GET", `/api/parties/${partyId}/bills`);
    expect(listed.status).toBe(200);
    return listed.json as unknown as Record<string, unknown>[];
  }

  it("reads a presented bill whose corrective cancels its invoice as owing nothing, leaving its outstanding as it was", async () => {
    const party = await seatedWith(venue);
    const placedId = await placedCounterBillMovedTo(venue, ticketThenPayZone, party, true);
    await credit(venue, placedId, "16.36", "-18.00");

    const bill = (await billsOf(party.partyId)).find((b) => b.workingOrderId === placedId);

    expect(bill).toMatchObject({ status: "placed", outstanding: "18.00", amountDue: "0.00" });
  });

  it("reads a partly credited presented bill at what its invoice still owes, the amount the departure then records", async () => {
    const party = await seatedWith(venue);
    const placedId = await placedCounterBillMovedTo(venue, ticketThenPayZone, party, true);
    await creditTwoEuros(placedId);

    const bill = (await billsOf(party.partyId)).find((b) => b.workingOrderId === placedId);
    const answer = await depart(party.partyId, {
      expectedPartyRevision: revisionOf(party.partyId),
      reason: REASON,
    });

    expect(bill).toMatchObject({ outstanding: "18.00", amountDue: "15.80" });
    expect(answer.status).toBe(200);
    expect(answer.json.departures).toEqual([
      expect.objectContaining({ workingOrderId: placedId, amount: "15.80" }),
    ]);
  });

  it("gives no amount due for a bill with no invoice", async () => {
    const party = await seatedWith(venue, "Small beer");

    const bill = (await billsOf(party.partyId)).find((b) => b.workingOrderId === party.tabId);

    expect(bill).toMatchObject({ status: "open", outstanding: "3.00" });
    expect(bill).not.toHaveProperty("amountDue");
  });
});

describe("two departures at once, and a failure part-way", () => {
  it("records a party once when two departures of it are sent together", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    const placedId = await placedCounterBillMovedTo(venue, prepayZone, party);
    const body = {
      billId: party.tabId,
      expectedPartyRevision: revisionOf(party.partyId),
      reason: REASON,
    };

    const answers = await Promise.all([depart(party.partyId, body), depart(party.partyId, body)]);

    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    expect(answers.find((answer) => answer.status === 409)!.json).toMatchObject({
      code: "party.out_of_date",
    });
    for (const billId of [party.tabId]) {
      expect(await salesOf(billId)).toHaveLength(1);
      expect(fiscalRecordCount(venue, billId)).toBe(1);
      expect(await departuresOf(billId)).toHaveLength(1);
    }
    expect(await salesOf(placedId)).toEqual([]);
    expect(await departuresOf(placedId)).toEqual([]);
  });

  it("keeps nothing when filing the selected bill’s invoice fails", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    const placedId = await placedCounterBillMovedTo(venue, prepayZone, party);
    let filed = 0;
    const failing = new Proxy(venue.backend, {
      get(target, property) {
        if (property === "recordSale") {
          return (...args: Parameters<FiscalBackend["recordSale"]>) => {
            filed += 1;
            if (filed === 1) throw new Error("the selected invoice could not be filed");
            return target.recordSale(...args);
          };
        }
        const value: unknown = Reflect.get(target, property, target);
        return typeof value === "function" ? (value as () => unknown).bind(target) : value;
      },
    });
    const app = new Hono();
    mountTillApi(
      app,
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: failing,
        clock: venue.clock,
        cfg: venue.cfg,
        secureCookies: false,
        venueLocale: venue.cfg.locale,
        pool: venue.pool,
      },
      () => {},
    );
    const counters = nextInvoiceNumbers();

    const answer = await send(
      app,
      supervisorCookie,
      "POST",
      `/api/parties/${party.partyId}/unpaid-departure`,
      {
        billId: party.tabId,
        expectedPartyRevision: revisionOf(party.partyId),
        expectedEdits: await inTx(venue, (tx) => closingEditsForTest(tx, party.partyId)),
        reason: REASON,
      },
    );

    expect(filed).toBe(1);
    expect(answer.status).toBe(500);
    await expectNothingWritten(party.partyId, party.tabId);
    await expectNothingWritten(party.partyId, placedId, "placed");
    expect(await salesOf(party.tabId)).toEqual([]);
    expect(await salesOf(placedId)).toEqual([]);
    expect(nextInvoiceNumbers()).toEqual(counters);
  });
});

describe("a departure sent together with a payment or Finish table on the same party", () => {
  /** Starts the departure and the other request in the order `first` names, and awaits both. */
  function together(
    first: "departure" | "other",
    departure: () => Promise<Answer>,
    other: () => Promise<Answer>,
  ): Promise<[Answer, Answer]> {
    if (first === "departure") {
      const departed = departure();
      return Promise.all([departed, other()]);
    }
    const answered = other();
    return Promise.all([departure(), answered]);
  }

  function payInCash(billId: string, amount: string): Promise<Answer> {
    return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/payments`, {
      submissionId: randomUUID(),
      kind: "contribution",
      amount,
      method: "cash",
      tendered: amount,
      applied: amount,
      tip: "0.00",
    });
  }

  function finish(partyId: string, expectedPartyRevision: number): Promise<Answer> {
    return send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/finish`, {
      expectedPartyRevision,
    });
  }

  function departuresOfParty(partyId: string) {
    return inTx(venue, (tx) =>
      tx.select().from(unpaidDepartures).where(eq(unpaidDepartures.partyId, partyId)),
    );
  }

  /** The departure landed alone: the bill invoiced once and left unpaid, the party closed by it. */
  async function expectDepartureAlone(party: { partyId: string; tabId: string; tableId: string }) {
    expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
    expect(await salesOf(party.tabId)).toEqual([
      { id: expect.any(String), total: 3000, settledAt: null },
    ]);
    expect(await statusOf(venue, party.tabId)).toBe("placed");
    expect(await departuresOfParty(party.partyId)).toEqual([
      expect.objectContaining({ workingOrderId: party.tabId, amount: 3000 }),
    ]);
    expect(await partyState(party.partyId)).toEqual({ state: "closed", closedBy: supervisorId });
    expect(await tableHeldBy(party.tableId)).toBeNull();
  }

  const orders = [
    ["the departure started first", "departure"],
    ["the other request started first", "other"],
  ] as const;

  it.each(orders)(
    "accepts a part payment and the departure sent together, whichever lands first, with %s",
    async (_, first) => {
      const party = await seatedWith(venue, "Red wine bottle");
      const body = { expectedPartyRevision: party.revision, reason: REASON };

      const [departed, paid] = await together(
        first,
        () => depart(party.partyId, body),
        () => payInCash(party.tabId, "5.00"),
      );

      expect([departed.status, paid.status], JSON.stringify([departed, paid])).toEqual([200, 200]);
      const paidFirst = (paid.json.balance as { status: string }).status === "open";
      expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
      expect(await salesOf(party.tabId)).toEqual([
        { id: expect.any(String), total: 3000, settledAt: null },
      ]);
      expect(await statusOf(venue, party.tabId)).toBe("placed");
      expect(await departuresOfParty(party.partyId)).toEqual([
        expect.objectContaining({ workingOrderId: party.tabId, amount: paidFirst ? 2500 : 3000 }),
      ]);
      expect(await partyState(party.partyId)).toEqual({ state: "closed", closedBy: supervisorId });
      expect(await paymentRows(venue, party.tabId)).toEqual([
        expect.objectContaining({ applied: 500, state: "received" }),
      ]);
    },
  );

  it.each(orders)(
    "accepts whichever of a payment in full and the departure lands first, the other answering consistently and the bill invoiced once, with %s",
    async (_, first) => {
      const party = await seatedWith(venue, "Red wine bottle");
      const body = { expectedPartyRevision: party.revision, reason: REASON };

      const [departed, paid] = await together(
        first,
        () => depart(party.partyId, body),
        () => payInCash(party.tabId, "30.00"),
      );

      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
      if (departed.status !== 200) {
        expect(departed.json).toMatchObject({
          code: "unpaid_departure.nothing_outstanding",
          params: { partyId: party.partyId },
        });
        expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
        expect(await salesOf(party.tabId)).toEqual([
          { id: expect.any(String), total: 3000, settledAt: expect.any(String) },
        ]);
        expect(await statusOf(venue, party.tabId)).toBe("settled");
        expect(await departuresOfParty(party.partyId)).toEqual([]);
        expect((await partyState(party.partyId)).state).toBe("open");
        expect(await paymentRows(venue, party.tabId)).toEqual([
          expect.objectContaining({ applied: 3000, state: "received" }),
        ]);
      } else {
        expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
        expect(await salesOf(party.tabId)).toEqual([
          { id: expect.any(String), total: 3000, settledAt: expect.any(String) },
        ]);
        expect(await statusOf(venue, party.tabId)).toBe("settled");
        expect(await departuresOfParty(party.partyId)).toEqual([
          expect.objectContaining({ workingOrderId: party.tabId, amount: 3000 }),
        ]);
        expect(await partyState(party.partyId)).toEqual({
          state: "closed",
          closedBy: supervisorId,
        });
        expect(await paymentRows(venue, party.tabId)).toEqual([
          expect.objectContaining({ applied: 3000, state: "received" }),
        ]);
      }
    },
  );

  it.each(orders)(
    "records an owing party once and closes it once when Finish table is sent too, with %s",
    async (_, first) => {
      const party = await seatedWith(venue, "Red wine bottle");

      const [departed, finished] = await together(
        first,
        () => depart(party.partyId, { expectedPartyRevision: party.revision, reason: REASON }),
        () => finish(party.partyId, party.revision),
      );

      expect(departed.status).toBe(200);
      expect(finished.status).toBe(409);
      // Finish refuses the owing bill when it runs first, and the party the departure closed after.
      expect(["party.bill_outstanding", "party.not_open"]).toContain(finished.json.code);
      await expectDepartureAlone(party);
    },
  );

  it.each(orders)(
    "closes a party whose only bill was given away in full once when Finish table is sent too, with %s",
    async (_, first) => {
      const party = await seatedWith(venue, "Small beer");
      await seedGivenAwayLine(venue, party.tabId, 1);
      const revision = revisionOf(party.partyId);

      const [departed, finished] = await together(
        first,
        () => depart(party.partyId, { expectedPartyRevision: revision, reason: REASON }),
        () => finish(party.partyId, revision),
      );

      expect(departed).toMatchObject({ status: 200, json: { state: "closed", departures: [] } });
      expect(finished.status).toBe(409);
      // Finish refuses the bill still open with a line when it runs first, and the closed party after.
      expect(["party.bill_outstanding", "party.not_open"]).toContain(finished.json.code);
      expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
      expect(await salesOf(party.tabId)).toEqual([
        { id: expect.any(String), total: 0, settledAt: expect.any(String) },
      ]);
      expect(await statusOf(venue, party.tabId)).toBe("settled");
      expect(await departuresOfParty(party.partyId)).toEqual([]);
      expect(await partyState(party.partyId)).toEqual({ state: "closed", closedBy: supervisorId });
    },
  );

  it.each(orders)(
    "lets Finish table close a party owing nothing, and records no departure, with %s",
    async (_, first) => {
      const party = await seatedWith(venue);

      const [departed, finished] = await together(
        first,
        () => depart(party.partyId, { expectedPartyRevision: party.revision, reason: REASON }),
        () => finish(party.partyId, party.revision),
      );

      expect(finished).toMatchObject({ status: 200, json: { state: "closed" } });
      expect(departed.status).toBe(409);
      // The departure refuses a party owing nothing when it runs first, and the closed party after.
      expect(["unpaid_departure.nothing_outstanding", "party.not_open"]).toContain(
        departed.json.code,
      );
      expect(await departuresOfParty(party.partyId)).toEqual([]);
      expect(fiscalRecordCount(venue, party.tabId)).toBe(0);
      expect(await statusOf(venue, party.tabId)).toBe("abandoned");
      expect(await partyState(party.partyId)).toEqual({
        state: "closed",
        closedBy: venue.operatorId,
      });
      expect(await tableHeldBy(party.tableId)).toBeNull();
    },
  );
});

describe("the party's other bills", () => {
  it("abandons an empty bill, as Finish does", async () => {
    const party = await seatedWith(venue);
    const placedId = await placedCounterBillMovedTo(venue, ticketThenPayZone, party, true);

    const answer = await depart(party.partyId, {
      expectedPartyRevision: revisionOf(party.partyId),
      reason: REASON,
    });

    expect(answer.status).toBe(200);
    expect(await statusOf(venue, party.tabId)).toBe("abandoned");
    expect(await departuresOf(party.tabId)).toEqual([]);
    expect(await departuresOf(placedId)).toEqual([expect.objectContaining({ amount: 1800 })]);
  });
});

/** A €10 part payment on the party's bill, then given back in full through the refund route. */
async function payPartAndGiveItBack(
  party: { tabId: string },
  method: "cash" | "card" = "cash",
): Promise<void> {
  const paid = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${party.tabId}/payments`,
    {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "10.00",
      method,
      ...(method === "cash" ? { tendered: "10.00" } : { entry: "reader" }),
      applied: "10.00",
      tip: "0.00",
    },
  );
  expect(paid.status).toBe(200);
  const paymentId = (paid.json.payment as { id: string }).id;
  const givenBack = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${party.tabId}/payments/${paymentId}/refunds`,
    {
      submissionId: randomUUID(),
      appliedAmount: "10.00",
      tipAmount: "0.00",
      reason: "Overcharged",
      override: { personId: venue.adminId, pin: "1234" },
    },
  );
  expect(givenBack.status, JSON.stringify(givenBack)).toBe(200);
}

describe("what is refused", () => {
  it("refuses a bill holding dishes never sent to the kitchen, and writes nothing", async () => {
    const billId = await tabWith(venue, "Red wine bottle");
    const [{ partyId }] = venue.db.all<{ partyId: string }>(
      sql`select party_id as partyId from working_orders where id = ${billId}`,
    ) as [{ partyId: string }];

    const answer = await depart(partyId, {
      expectedPartyRevision: await partyRevisionOf(venue, billId),
      reason: REASON,
    });

    expect(answer).toMatchObject({
      status: 409,
      json: { code: "unpaid_departure.unfired_dishes", params: { workingOrderId: billId } },
    });
    await expectNothingWritten(partyId, billId);
  });

  it("refuses a bill holding a dish whose group is still held, then records the rest once that dish is cancelled", async () => {
    const party = await seatedWith(venue);
    const ordered = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/parties/${party.partyId}/groups`,
      {
        submissionId: randomUUID(),
        expectedPartyRevision: party.revision,
        groups: [
          {
            lines: [{ menuItemId: venue.offerFor("Red wine bottle"), quantity: "1" }],
            release: "fire",
          },
          { lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }], release: "hold" },
        ],
      },
    );
    expect(ordered.status).toBe(200);

    const refused = await depart(party.partyId, {
      expectedPartyRevision: revisionOf(party.partyId),
      reason: REASON,
    });

    expect(refused).toMatchObject({
      status: 409,
      json: { code: "unpaid_departure.unfired_dishes", params: { workingOrderId: party.tabId } },
    });
    await expectNothingWritten(party.partyId, party.tabId);

    const cancelled = await cancelItemHttp(venue.db, venue.app, venue.cookie, party.tabId, 2);
    expect(cancelled.status).toBe(200);

    const recorded = await depart(party.partyId, {
      expectedPartyRevision: revisionOf(party.partyId),
      reason: REASON,
    });

    expect(recorded.status).toBe(200);
    expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
    expect(await salesOf(party.tabId)).toEqual([
      { id: expect.any(String), total: 3000, settledAt: null },
    ]);
    expect(await departuresOf(party.tabId)).toEqual([expect.objectContaining({ amount: 3000 })]);
  });

  it("refuses a presented bill with no invoice yet holding a dish whose group is still held, and writes nothing", async () => {
    const party = await seatedWith(venue);
    const ordered = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/parties/${party.partyId}/groups`,
      {
        submissionId: randomUUID(),
        expectedPartyRevision: party.revision,
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, party.tabId)),
        groups: [
          {
            lines: [{ menuItemId: venue.offerFor("Red wine bottle"), quantity: "1" }],
            release: "fire",
          },
          { lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }], release: "hold" },
        ],
      },
    );
    expect(ordered.status).toBe(200);
    const placed = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${party.tabId}/place`,
      { expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, party.tabId)) },
    );
    expect(placed.status).toBe(200);
    expect(await statusOf(venue, party.tabId)).toBe("placed");
    expect(await salesOf(party.tabId)).toEqual([]);

    const answer = await depart(party.partyId, {
      expectedPartyRevision: revisionOf(party.partyId),
      reason: REASON,
    });

    expect(answer).toMatchObject({
      status: 409,
      json: { code: "unpaid_departure.unfired_dishes", params: { workingOrderId: party.tabId } },
    });
    await expectNothingWritten(party.partyId, party.tabId, "placed");
  });

  it("records the whole bill as unpaid after its part payment was given back in full, tendering nothing", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    await payPartAndGiveItBack(party);

    const answer = await depart(party.partyId, {
      expectedPartyRevision: revisionOf(party.partyId),
      reason: REASON,
    });

    expect(answer.status, JSON.stringify(answer)).toBe(200);
    const [invoiced] = await salesOf(party.tabId);
    expect(invoiced).toEqual({ id: expect.any(String), total: 3000, settledAt: null });
    expect(await departuresOf(party.tabId)).toEqual([
      expect.objectContaining({ saleId: invoiced!.id, amount: 3000 }),
    ]);
    expect(
      await inTx(venue, (tx) => tx.select().from(tenders).where(eq(tenders.saleId, invoiced!.id))),
    ).toEqual([]);
    const outstanding = await inTx(venue, listOutstandingSales);
    expect(outstanding.find((sale) => sale.saleId === invoiced!.id)).toMatchObject({
      amountDue: "30.00",
    });
    expect(await paymentRows(venue, party.tabId)).toEqual([
      expect.objectContaining({ applied: 1000, state: "received" }),
    ]);
    expect(await partyState(party.partyId)).toEqual({ state: "closed", closedBy: supervisorId });
  });

  it("links a card part payment given back in full to the invoice it issues, as the bill's own invoice does", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    await payPartAndGiveItBack(party, "card");

    const answer = await depart(party.partyId, {
      expectedPartyRevision: revisionOf(party.partyId),
      reason: REASON,
    });

    expect(answer.status, JSON.stringify(answer)).toBe(200);
    const [invoiced] = await salesOf(party.tabId);
    expect(
      venue.db.all(
        sql`select state, sale_id as saleId from payments where working_order_id = ${party.tabId}`,
      ),
    ).toEqual([{ state: "refunded", saleId: invoiced!.id }]);
  });

  it("settles the unpaid debt left by a card given back in full, part by a short card capture and the rest in cash, linking both cards to its invoice", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    await payPartAndGiveItBack(party, "card");
    expect(
      (
        await depart(party.partyId, {
          expectedPartyRevision: revisionOf(party.partyId),
          reason: REASON,
        })
      ).status,
    ).toBe(200);
    const [invoiced] = await salesOf(party.tabId);
    const collect = venue.card.collect.bind(venue.card);
    vi.spyOn(venue.card, "collect").mockImplementationOnce((params) =>
      collect({ ...params, amount: decimal("20.00") }),
    );

    const short = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${party.tabId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "share",
        shareOf: 1,
        method: "card",
        entry: "reader",
        applied: "30.00",
        tip: "0.00",
      },
    );
    expect(short.status, JSON.stringify(short)).toBe(200);
    expect(short.json).toMatchObject({ outcome: "received", balance: { outstanding: "10.00" } });

    const rest = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${party.tabId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "10.00",
        method: "cash",
        tendered: "10.00",
        applied: "10.00",
        tip: "0.00",
      },
    );

    expect(rest.status, JSON.stringify(rest)).toBe(200);
    expect(await statusOf(venue, party.tabId)).toBe("settled");
    expect(await salesOf(party.tabId)).toEqual([
      { id: invoiced!.id, total: 3000, settledAt: expect.any(String) },
    ]);
    expect(
      await inTx(venue, (tx) =>
        tx
          .select({ method: tenders.method, amount: tenders.amount })
          .from(tenders)
          .where(eq(tenders.saleId, invoiced!.id))
          .orderBy(tenders.method),
      ),
    ).toEqual([
      { method: "card", amount: 2000 },
      { method: "cash", amount: 1000 },
    ]);
    expect(
      venue.db.all(
        sql`select state, amount, sale_id as saleId from payments where working_order_id = ${party.tabId} order by state`,
      ),
    ).toEqual([
      { state: "captured", amount: 2000, saleId: invoiced!.id },
      { state: "refunded", amount: 1000, saleId: invoiced!.id },
    ]);
  });

  it.each([
    { method: "cash", givenBack: "cash" },
    { method: "card", givenBack: "cash" },
    { method: "cash", givenBack: "card" },
    { method: "card", givenBack: "card" },
  ] as const)(
    "settles the whole unpaid debt by $method after its $givenBack part payment was given back in full, the given-back payment no tender",
    async ({ method, givenBack }) => {
      const party = await seatedWith(venue, "Red wine bottle");
      await payPartAndGiveItBack(party, givenBack);
      expect(
        (
          await depart(party.partyId, {
            expectedPartyRevision: revisionOf(party.partyId),
            reason: REASON,
          })
        ).status,
      ).toBe(200);
      const [invoiced] = await salesOf(party.tabId);

      const collected = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${party.tabId}/payments`,
        {
          submissionId: randomUUID(),
          kind: "share",
          shareOf: 1,
          applied: "30.00",
          tip: "0.00",
          ...(method === "cash" ? { method, tendered: "30.00" } : { method, entry: "reader" }),
        },
      );

      expect(collected.status, JSON.stringify(collected)).toBe(200);
      expect(await salesOf(party.tabId)).toEqual([
        { id: invoiced!.id, total: 3000, settledAt: expect.any(String) },
      ]);
      expect(
        await inTx(venue, (tx) =>
          tx
            .select({
              method: tenders.method,
              amount: tenders.amount,
              billPaymentId: tenders.billPaymentId,
            })
            .from(tenders)
            .where(eq(tenders.saleId, invoiced!.id)),
        ),
      ).toEqual([
        { method, amount: 3000, billPaymentId: (collected.json.payment as { id: string }).id },
      ]);
      expect(await statusOf(venue, party.tabId)).toBe("settled");
    },
  );

  it("refuses a bill with a pending reader payment, and writes nothing", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    const paymentId = await inTx(venue, (tx) => seedPendingCardPayment(tx, party.tabId));
    try {
      const answer = await depart(party.partyId, {
        expectedPartyRevision: party.revision,
        reason: REASON,
      });

      expect(answer).toMatchObject({
        status: 409,
        json: { code: "order.payment_in_flight", params: { workingOrderId: party.tabId } },
      });
      await expectNothingWritten(party.partyId, party.tabId);
    } finally {
      await inTx(venue, (tx) =>
        tx
          .update(billPayments)
          .set({ state: "failed", failedAt: new Date().toISOString() })
          .where(eq(billPayments.id, paymentId)),
      );
    }
  });

  it("refuses a party with nothing outstanding, which Finish table then closes", async () => {
    const party = await seatedWith(venue);

    const answer = await depart(party.partyId, {
      expectedPartyRevision: party.revision,
      reason: REASON,
    });

    expect(answer).toMatchObject({
      status: 409,
      json: { code: "unpaid_departure.nothing_outstanding", params: { partyId: party.partyId } },
    });
    expect((await partyState(party.partyId)).state).toBe("open");
    const finished = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/parties/${party.partyId}/finish`,
      { expectedPartyRevision: revisionOf(party.partyId) },
    );
    expect(finished).toMatchObject({ status: 200, json: { state: "closed" } });
  });

  it("refuses a stale party revision as Finish does, and writes nothing", async () => {
    const party = await seatedWith(venue, "Red wine bottle");

    const answer = await depart(party.partyId, {
      expectedPartyRevision: party.revision - 1,
      reason: REASON,
    });

    expect(answer).toMatchObject({
      status: 409,
      json: { code: "party.out_of_date", params: { revision: party.revision } },
    });
    await expectNothingWritten(party.partyId, party.tabId);
  });

  it("answers a retry after it was recorded as Finish does a closed party, and invoices nothing twice", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    const body = { expectedPartyRevision: party.revision, reason: REASON };
    expect((await depart(party.partyId, body)).status).toBe(200);

    const retried = await depart(party.partyId, body);

    expect(retried).toMatchObject({ status: 409, json: { code: "party.not_open" } });
    expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
    expect(await departuresOf(party.tabId)).toHaveLength(1);
  });
});

describe("A773 requested lifecycle", () => {
  /** Runs `body` with every station waiting for the pass, then puts each station's setting back. */
  async function whileStationsWait(body: () => Promise<void>): Promise<void> {
    const stations = await inTx(venue, (tx) =>
      tx
        .select({ id: kitchenStations.id, waits: kitchenStations.waitsForPass })
        .from(kitchenStations),
    );
    await inTx(venue, (tx) =>
      setStationsWaitForPass(
        tx,
        true,
        stations.map((station) => station.id),
      ),
    );
    try {
      await body();
    } finally {
      await inTx(venue, async (tx) => {
        for (const station of stations)
          await setStationsWaitForPass(tx, station.waits, [station.id]);
      });
    }
  }

  /** A seated party whose bill holds one line of two "Red wine bottle" behind one kitchen item. */
  async function seatedWithTwoBottles() {
    const party = await seatedWith(venue);
    await inTx(venue, (tx) =>
      addGroupedTabRound(tx, venue.cfg, party.tabId, [
        { menuItemId: venue.offerFor("Red wine bottle"), quantity: "2" },
      ]),
    );
    return party;
  }

  async function onlyLine(billId: string) {
    const [line] = await inTx(venue, (tx) =>
      tx
        .select({ id: workingOrderLines.id, lineNo: workingOrderLines.lineNo })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, billId)),
    );
    return line!;
  }

  async function serve(partyId: string, lineId: string, quantity: string): Promise<void> {
    await inTx(venue, (tx) =>
      markServed(tx, venue.cfg, partyId, [{ lineId, quantity }], {
        operatorId: venue.operatorId,
        submissionId: randomUUID(),
        expectedPartyRevision: revisionOf(partyId),
      }),
    );
  }

  function kitchenTimes(billId: string) {
    return inTx(venue, (tx) =>
      tx
        .select({ requestedAt: ticketItems.requestedAt, firedAt: ticketItems.firedAt })
        .from(ticketItems)
        .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
        .where(eq(workingOrderLines.workingOrderId, billId)),
    );
  }

  it("refuses a bill holding a dish waiting for the pass, and writes nothing", async () => {
    await whileStationsWait(async () => {
      const party = await seatedWith(venue, "Red wine bottle");
      expect(await kitchenTimes(party.tabId)).toEqual([
        { requestedAt: expect.any(String), firedAt: null },
      ]);
      const numbersBefore = nextInvoiceNumbers();

      const answer = await depart(party.partyId, {
        expectedPartyRevision: revisionOf(party.partyId),
        reason: REASON,
      });

      expect(answer).toMatchObject({
        status: 409,
        json: { code: "unpaid_departure.unfired_dishes", params: { workingOrderId: party.tabId } },
      });
      await expectNothingWritten(party.partyId, party.tabId);
      expect(await salesOf(party.tabId)).toEqual([]);
      expect(nextInvoiceNumbers()).toEqual(numbersBefore);
    });
  });

  it("records a bill whose waiting dish was served whole, and invoices it (D41)", async () => {
    await whileStationsWait(async () => {
      const party = await seatedWith(venue, "Red wine bottle");
      await serve(party.partyId, (await onlyLine(party.tabId)).id, "1");
      expect(await kitchenTimes(party.tabId)).toEqual([
        { requestedAt: expect.any(String), firedAt: null },
      ]);

      const answer = await depart(party.partyId, {
        expectedPartyRevision: revisionOf(party.partyId),
        reason: REASON,
      });

      expect(answer).toMatchObject({ status: 200 });
      expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
      expect(await departuresOf(party.tabId)).toHaveLength(1);
      expect((await partyState(party.partyId)).state).toBe("closed");
    });
  });

  it("refuses a bill whose waiting dish was served only in part, and writes nothing", async () => {
    await whileStationsWait(async () => {
      const party = await seatedWithTwoBottles();
      await serve(party.partyId, (await onlyLine(party.tabId)).id, "1");
      expect(await kitchenTimes(party.tabId)).toEqual([
        { requestedAt: expect.any(String), firedAt: null },
      ]);

      const answer = await depart(party.partyId, {
        expectedPartyRevision: revisionOf(party.partyId),
        reason: REASON,
      });

      expect(answer).toMatchObject({
        status: 409,
        json: { code: "unpaid_departure.unfired_dishes", params: { workingOrderId: party.tabId } },
      });
      await expectNothingWritten(party.partyId, party.tabId);
    });
  });
});

describe("a merged party", () => {
  it("invoices and records an owing bill brought by each party, and frees every table", async () => {
    const anna = await seatedWith(venue, "Red wine bottle");
    const lewis = await seatedWith(venue, "Octopus");
    const joined = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/parties/${anna.partyId}/join`,
      {
        tableId: lewis.tableId,
        expectedEdits: await inTx(venue, (tx) =>
          partyBillEditsForTest(tx, [anna.partyId, lewis.partyId]),
        ),
        expectedPartyRevision: revisionOf(anna.partyId),
        otherPartyId: lewis.partyId,
        expectedOtherPartyRevision: revisionOf(lewis.partyId),
      },
    );
    expect(joined.status).toBe(200);

    const answer = await depart(anna.partyId, {
      billId: anna.tabId,
      expectedPartyRevision: revisionOf(anna.partyId),
      reason: REASON,
    });

    expect(answer.status).toBe(200);
    expect(answer.json.state).toBe("open");
    expect(
      (
        await depart(anna.partyId, {
          billId: lewis.tabId,
          expectedPartyRevision: revisionOf(anna.partyId),
          reason: REASON,
        })
      ).status,
    ).toBe(200);
    expect(fiscalRecordCount(venue, anna.tabId)).toBe(1);
    expect(fiscalRecordCount(venue, lewis.tabId)).toBe(1);
    expect(await departuresOf(anna.tabId)).toEqual([expect.objectContaining({ amount: 3000 })]);
    expect(await departuresOf(lewis.tabId)).toEqual([expect.objectContaining({ amount: 2000 })]);
    expect(await tableHeldBy(anna.tableId)).toBeNull();
    expect(await tableHeldBy(lewis.tableId)).toBeNull();
  });

  it("invoices merged bills in the order staff mark them unpaid", async () => {
    const anna = await seatedWith(venue, "Red wine bottle");
    const lewis = await seatedWith(venue, "Octopus");
    const joined = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/parties/${lewis.partyId}/join`,
      {
        tableId: anna.tableId,
        expectedEdits: await inTx(venue, (tx) =>
          partyBillEditsForTest(tx, [lewis.partyId, anna.partyId]),
        ),
        expectedPartyRevision: revisionOf(lewis.partyId),
        otherPartyId: anna.partyId,
        expectedOtherPartyRevision: revisionOf(anna.partyId),
      },
    );
    expect(joined.status).toBe(200);
    const listed = await send(
      venue.app,
      venue.cookie,
      "GET",
      `/api/parties/${lewis.partyId}/bills`,
    );
    expect(listed.status).toBe(200);
    const numberOf = (billId: string) =>
      (listed.json as unknown as { workingOrderId: string; billNumber: number | null }[]).find(
        (bill) => bill.workingOrderId === billId,
      )!.billNumber;
    expect([numberOf(lewis.tabId), numberOf(anna.tabId)]).toEqual([1, 2]);

    const answer = await depart(lewis.partyId, {
      billId: anna.tabId,
      expectedPartyRevision: revisionOf(lewis.partyId),
      reason: REASON,
    });

    expect(answer.status).toBe(200);
    expect(
      (
        await depart(lewis.partyId, {
          billId: lewis.tabId,
          expectedPartyRevision: revisionOf(lewis.partyId),
          reason: REASON,
        })
      ).status,
    ).toBe(200);
    const filed = (billId: string) => {
      const [row] = venue.db.all<{ number: number; num: string; previous: string | null }>(sql`
        select s.invoice_number as number, r.num_serie_factura as num,
          r.anterior_num_serie_factura as previous
        from sales s join verifactu_records r on r.sale_id = s.id
        where s.working_order_id = ${billId}
      `);
      return row!;
    };
    const first = filed(anna.tabId);
    const second = filed(lewis.tabId);
    expect(second.number).toBe(first.number + 1);
    expect(second.previous).toBe(first.num);
  });
});

describe("the guests its invoice's receipts print", () => {
  async function seatedFor(guestCount: number, ...names: string[]) {
    const party = await seatedWith(venue, ...names);
    const counted = await send(
      venue.app,
      venue.cookie,
      "PUT",
      `/api/parties/${party.partyId}/guests`,
      {
        expectedPartyRevision: revisionOf(party.partyId),
        guestCount,
      },
    );
    expect(counted.status).toBe(200);
    return party;
  }

  function guestsRowsOf(billId: string) {
    return inTx(venue, (tx) =>
      tx
        .select({ guests: sales.receiptGuestCount })
        .from(sales)
        .where(eq(sales.workingOrderId, billId)),
    );
  }

  function payDepartedInvoice(billId: string, guestCount: number) {
    return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/payments`, {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "30.00",
      applied: "30.00",
      tip: "0.00",
      guestCount,
    });
  }

  it("stores the party's count at the departure, and keeps it when the bill payment sends another count", async () => {
    const party = await seatedFor(4, "Red wine bottle");
    const answer = await depart(party.partyId, {
      expectedPartyRevision: revisionOf(party.partyId),
      reason: REASON,
    });
    expect(answer.status).toBe(200);
    expect(await guestsRowsOf(party.tabId)).toEqual([{ guests: 4 }]);

    // By direct write: the guests route answers 409 `party.not_open` for the party the departure closed.
    venue.db.run(sql`update parties set guest_count = 6 where id = ${party.partyId}`);
    const collected = await payDepartedInvoice(party.tabId, 2);
    expect(collected.status).toBe(200);
    expect(await guestsRowsOf(party.tabId)).toEqual([{ guests: 4 }]);

    const reprinted = await send(
      venue.app,
      staffSessionCookie,
      "POST",
      `/api/sales/${party.tabId}/reprint`,
    );
    expect(reprinted.status).toBe(200);
    const [issued] = await salesOf(party.tabId);
    const copies = await inTx(venue, (tx) =>
      tx.select().from(printJobs).where(eq(printJobs.saleId, issued!.id)),
    );
    expect(decodeTicket(copies.at(-1)!.payload)).toContain("4 comensales");
  });

  it("refuses a guest count of 0 on a payment of the departed invoice, and writes nothing", async () => {
    const party = await seatedFor(4, "Red wine bottle");
    expect(
      (
        await depart(party.partyId, {
          expectedPartyRevision: revisionOf(party.partyId),
          reason: REASON,
        })
      ).status,
    ).toBe(200);
    const before = await salesOf(party.tabId);
    const refused = await payDepartedInvoice(party.tabId, 0);
    expect(refused).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "guestCount" } },
    });
    expect(await salesOf(party.tabId)).toEqual(before);
    expect(before).toEqual([{ id: expect.any(String), total: 3000, settledAt: null }]);
    expect(await statusOf(venue, party.tabId)).toBe("placed");
    expect(await guestsRowsOf(party.tabId)).toEqual([{ guests: 4 }]);
  });

  it("holds a part payment on the departed bill against its one invoice, never filed again, and the row stands", async () => {
    const party = await seatedFor(4, "Red wine bottle");
    expect(
      (
        await depart(party.partyId, {
          expectedPartyRevision: revisionOf(party.partyId),
          reason: REASON,
        })
      ).status,
    ).toBe(200);
    const before = await salesOf(party.tabId);
    const numbers = await invoiceNumbersOf(party.tabId);
    const departures = await departuresOf(party.tabId);

    const paid = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${party.tabId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "10.00",
        method: "cash",
        tendered: "10.00",
        applied: "10.00",
        tip: "0.00",
        guestCount: 2,
      },
    );

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await statusOf(venue, party.tabId)).toBe("placed");
    expect(await salesOf(party.tabId)).toEqual(before);
    expect(await invoiceNumbersOf(party.tabId)).toEqual(numbers);
    expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
    expect(await departuresOf(party.tabId)).toEqual(departures);
    expect(await paymentRows(venue, party.tabId)).toEqual([
      expect.objectContaining({ applied: 1000, state: "received" }),
    ]);
    expect(await guestsRowsOf(party.tabId)).toEqual([{ guests: 4 }]);
  });

  it("stores the party's count on an invoice issued unpaid without a departure", async () => {
    const party = await seatedFor(3, "Red wine bottle");
    await issueOrderInvoice(
      { ...venue, admission: testTradingAdmission() },
      venue.cfg,
      party.tabId,
      venue.operatorId,
    );
    expect(await guestsRowsOf(party.tabId)).toEqual([{ guests: 3 }]);
  });
});

describe("left unpaid with part paid", () => {
  it("records a bill holding a payment as left unpaid, owing the rest", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    const paid = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${party.tabId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "5.00",
        method: "cash",
        tendered: "5.00",
        applied: "5.00",
        tip: "0.00",
      },
    );
    expect(paid.status).toBe(200);

    const answer = await depart(party.partyId, {
      expectedPartyRevision: revisionOf(party.partyId),
      reason: REASON,
    });

    expect(answer.status, JSON.stringify(answer)).toBe(200);
    expect(await departuresOf(party.tabId)).toEqual([expect.objectContaining({ amount: 2500 })]);
  });

  it.each([
    { label: "in cash", method: "cash" as const },
    { label: "by card at the reader", method: "card" as const },
  ])(
    "holds a new part payment $label on the bill left unpaid after its card was given back, against the one ticket, the departure standing",
    async ({ method }) => {
      const party = await seatedWith(venue, "Red wine bottle");
      await payPartAndGiveItBack(party, "card");
      expect(
        (
          await depart(party.partyId, {
            expectedPartyRevision: revisionOf(party.partyId),
            reason: REASON,
          })
        ).status,
      ).toBe(200);
      const sales = await salesOf(party.tabId);
      const numbers = await invoiceNumbersOf(party.tabId);
      const departures = await departuresOf(party.tabId);

      const paid = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${party.tabId}/payments`,
        {
          submissionId: randomUUID(),
          kind: "contribution",
          amount: "10.00",
          method,
          ...(method === "cash" ? { tendered: "10.00" } : { entry: "reader" }),
          applied: "10.00",
          tip: "0.00",
        },
      );

      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
      expect((await paymentRows(venue, party.tabId)).at(-1)).toMatchObject({
        method,
        applied: 1000,
        state: "received",
      });
      expect(await salesOf(party.tabId)).toEqual(sales);
      expect(await invoiceNumbersOf(party.tabId)).toEqual(numbers);
      expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
      expect(await departuresOf(party.tabId)).toEqual(departures);
      expect(await statusOf(venue, party.tabId)).toBe("placed");
    },
  );

  function payInCash(billId: string, amount: string): Promise<Answer> {
    return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/payments`, {
      submissionId: randomUUID(),
      kind: "contribution",
      amount,
      method: "cash",
      tendered: amount,
      applied: amount,
      tip: "0.00",
    });
  }

  function departNow(partyId: string): Promise<Answer> {
    return depart(partyId, { expectedPartyRevision: revisionOf(partyId), reason: REASON });
  }

  function tendersOf(billId: string) {
    return inTx(venue, (tx) =>
      tx
        .select({ amount: tenders.amount })
        .from(tenders)
        .innerJoin(sales, eq(sales.id, tenders.saleId))
        .where(eq(sales.workingOrderId, billId)),
    );
  }

  it("records a part-paid bill as left unpaid, with the ticket for the whole bill and the rest as the debt", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    expect((await payInCash(party.tabId, "5.00")).status).toBe(200);

    const answer = await departNow(party.partyId);

    expect(answer.status, JSON.stringify(answer)).toBe(200);
    expect(answer.json.departures).toEqual([expect.objectContaining({ amount: "25.00" })]);
    expect(await salesOf(party.tabId)).toEqual([
      { id: expect.any(String), total: 3000, settledAt: null },
    ]);
    expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
    expect(await statusOf(venue, party.tabId)).toBe("placed");
    expect(await departuresOf(party.tabId)).toEqual([expect.objectContaining({ amount: 2500 })]);
    expect(await paymentRows(venue, party.tabId)).toEqual([
      expect.objectContaining({ applied: 500, state: "received" }),
    ]);
    expect(await tendersOf(party.tabId)).toEqual([]);
  });

  it("a printed bill with a part payment records only the rest", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    await printOrderForTest(
      { ...venue, admission: testTradingAdmission() },
      venue.cfg,
      party.tabId,
      venue.operatorId,
    );
    expect((await payInCash(party.tabId, "5.00")).status).toBe(200);

    const answer = await departNow(party.partyId);

    expect(answer.status, JSON.stringify(answer)).toBe(200);
    expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
    expect(await departuresOf(party.tabId)).toEqual([expect.objectContaining({ amount: 2500 })]);
  });

  it("a part payment partly given back counts only the money kept", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    const paid = await payInCash(party.tabId, "10.00");
    expect(paid.status).toBe(200);
    const givenBack = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${party.tabId}/payments/${(paid.json.payment as { id: string }).id}/refunds`,
      {
        submissionId: randomUUID(),
        appliedAmount: "4.00",
        tipAmount: "0.00",
        reason: "Overcharged",
        override: { personId: venue.adminId, pin: "1234" },
      },
    );
    expect(givenBack.status, JSON.stringify(givenBack)).toBe(200);

    const answer = await departNow(party.partyId);

    expect(answer.status, JSON.stringify(answer)).toBe(200);
    expect(await departuresOf(party.tabId)).toEqual([expect.objectContaining({ amount: 2400 })]);
  });

  it("collecting the rest later settles the ticket", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    expect((await payInCash(party.tabId, "5.00")).status).toBe(200);
    expect((await departNow(party.partyId)).status).toBe(200);
    const [issued] = await salesOf(party.tabId);

    const rest = await payInCash(party.tabId, "25.00");

    expect(rest.status, JSON.stringify(rest.json)).toBe(200);
    expect(await salesOf(party.tabId)).toEqual([
      { id: issued!.id, total: 3000, settledAt: expect.any(String) },
    ]);
    expect(await statusOf(venue, party.tabId)).toBe("settled");
    expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
    expect((await tendersOf(party.tabId)).map((row) => row.amount).sort((a, b) => a - b)).toEqual([
      500, 2500,
    ]);
  });

  it("refuses a printed bill whose corrective leaves no more owed than was paid, and writes nothing", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    await printOrderForTest(
      { ...venue, admission: testTradingAdmission() },
      venue.cfg,
      party.tabId,
      venue.operatorId,
    );
    expect((await payInCash(party.tabId, "20.00")).status).toBe(200);
    await credit(venue, party.tabId, "11.00", "-12.10");

    const answer = await departNow(party.partyId);

    expect(answer).toMatchObject({
      status: 409,
      json: { code: "bill.overpaid", params: { workingOrderId: party.tabId } },
    });
    expect(await departuresOf(party.tabId)).toEqual([]);
    expect(await statusOf(venue, party.tabId)).toBe("placed");
    expect((await partyState(party.partyId)).state).toBe("open");
  });

  it("refuses a printed bill whose corrective leaves exactly what was paid, and writes nothing", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    await printOrderForTest(
      { ...venue, admission: testTradingAdmission() },
      venue.cfg,
      party.tabId,
      venue.operatorId,
    );
    expect((await payInCash(party.tabId, "20.00")).status).toBe(200);
    await credit(venue, party.tabId, "9.09", "-10.00");

    const answer = await departNow(party.partyId);

    expect(answer).toMatchObject({
      status: 409,
      json: { code: "unpaid_departure.nothing_outstanding", params: { partyId: party.partyId } },
    });
    expect(await departuresOf(party.tabId)).toEqual([]);
    expect(await statusOf(venue, party.tabId)).toBe("placed");
    expect((await partyState(party.partyId)).state).toBe("open");
  });

  function pendingCard(billId: string) {
    return strandedPending(venue, billId, 1000);
  }

  function printBill(billId: string) {
    return printOrderForTest(
      { ...venue, admission: testTradingAdmission() },
      venue.cfg,
      billId,
      venue.operatorId,
    );
  }

  it.each([1300, 1299])(
    "checks a counted reader contribution of %i cents before closing",
    async (applied) => {
      const party = await seatedWith(venue);
      const { partyId } = party;
      const billId = await placedCounterBillMovedTo(venue, prepayZone, party);
      expect((await payInCash(billId, "5.00")).status).toBe(200);
      const id = await strandedPending(venue, billId, applied);
      await venue.db
        .update(billPayments)
        .set({
          readerChoice: "count-paid",
          readerChosenBy: venue.operatorId,
          readerChosenAt: new Date().toISOString(),
        })
        .where(eq(billPayments.id, id));
      if (applied < 1300) await strandedPending(venue, billId, 1);
      const covered = applied === 1300;
      const expectedPartyRevision = revisionOf(partyId);
      const base = `/api/parties/${partyId}`;
      const unpaid = await depart(partyId, { billId, expectedPartyRevision, reason: REASON });
      const meal = await send(venue.app, venue.cookie, "POST", `${base}/end-meal`, {
        billId,
        expectedPartyRevision,
        submissionId: randomUUID(),
        expectedEdits: await closingEditsForTest(venue.db, partyId),
      });
      const close = await send(
        venue.app,
        supervisorCookie,
        "GET",
        `/api/bills/${billId}/close-without-paying`,
      );
      const finish = await send(venue.app, venue.cookie, "POST", `${base}/finish`, {
        expectedPartyRevision,
      });
      expect([
        unpaid.json.code,
        meal.json.code,
        close.json.code,
        finish.json.state ?? finish.json.code,
      ]).toEqual(
        covered
          ? [
              "unpaid_departure.nothing_outstanding",
              "bill.nothing_outstanding",
              "bill.nothing_outstanding",
              "closed",
            ]
          : [
              "order.payment_in_flight",
              "order.payment_in_flight",
              "order.payment_in_flight",
              "party.bill_outstanding",
            ],
      );
      expect(await departuresOf(billId)).toEqual([]);
      expect(await statusOf(venue, billId)).toBe("placed");
    },
  );

  it("a pending card payment is still refused", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    expect((await payInCash(party.tabId, "5.00")).status).toBe(200);
    await pendingCard(party.tabId);

    const answer = await departNow(party.partyId);

    expect(answer).toMatchObject({
      status: 409,
      json: { code: "order.payment_in_flight", params: { workingOrderId: party.tabId } },
    });
    await expectNothingWritten(party.partyId, party.tabId);
  });

  it("refuses a printed bill with a pending card part payment, and writes nothing", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    await printBill(party.tabId);
    expect((await payInCash(party.tabId, "5.00")).status).toBe(200);
    await pendingCard(party.tabId);

    const answer = await departNow(party.partyId);

    expect(answer).toMatchObject({
      status: 409,
      json: { code: "order.payment_in_flight", params: { workingOrderId: party.tabId } },
    });
    expect(await departuresOf(party.tabId)).toEqual([]);
    expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
    expect(await statusOf(venue, party.tabId)).toBe("placed");
    expect((await partyState(party.partyId)).state).toBe("open");
  });

  it("refuses a Counter bill moved to the table with a pending card part payment, and writes nothing", async () => {
    const party = await seatedWith(venue, "Small beer");
    const id = await placedCounterBillMovedTo(venue, prepayZone, party);
    await pendingCard(id);

    const answer = await depart(party.partyId, {
      billId: id,
      expectedPartyRevision: revisionOf(party.partyId),
      reason: REASON,
    });

    expect(answer).toMatchObject({
      status: 409,
      json: { code: "order.payment_in_flight", params: { workingOrderId: id } },
    });
    expect(await salesOf(id)).toEqual([]);
    await expectNothingWritten(party.partyId, id, "placed");
  });

  it("refuses a printed bill with a card refund in progress, and writes nothing", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    await printBill(party.tabId);
    const paid = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${party.tabId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "5.00",
        method: "card",
        entry: "reader",
        applied: "5.00",
        tip: "0.00",
      },
    );
    expect(paid.status).toBe(200);
    await inTx(venue, (tx) =>
      tx.insert(refunds).values({
        billPaymentId: (paid.json.payment as { id: string }).id,
        ...billRefundFields(tx, venue.cfg.nodeId, (paid.json.payment as { id: string }).id),
        submissionId: randomUUID(),
        fingerprint: "pending",
        appliedAmount: 200,
        reason: "error",
        authorizedBy: venue.adminId,
        requestedBy: venue.adminId,
        source: "device",
        deviceId: venue.deviceId,
        state: "pending",
      }),
    );

    const answer = await departNow(party.partyId);

    expect(answer).toMatchObject({
      status: 409,
      json: { code: "bill.refund_in_progress", params: { workingOrderId: party.tabId } },
    });
    expect(await departuresOf(party.tabId)).toEqual([]);
    expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
    expect(await statusOf(venue, party.tabId)).toBe("placed");
  });
});

const send = observedGroupSender(() => venue.db, rawGroupSend);
