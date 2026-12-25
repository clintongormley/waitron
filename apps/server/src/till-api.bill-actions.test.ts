import { testTradingAdmission } from "./testing/trading-admission.js";
import { writePartyAllergy } from "@waitron/venue-service";
import { addTabRound } from "./testing/order-writer-fixture.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { workingOrders } from "@waitron/db";
import { takeBillPayment } from "./testing/bill-payment-fixture.js";
import { seatTable } from "./parties.js";
import { createTable } from "./testing/live-table.js";
import {
  inTx,
  provisionBillVenue,
  fiscalRecordCount,
  send,
  statusOf,
  type BillVenue,
} from "./testing/bill-venue.js";
import { openTillSession } from "./testing/session-device.js";
import { readBillEditState } from "./bill-editing.js";
import { discountRowsHeldOn, holdTenPercent } from "./testing/bill-discounts.js";
import { VENUE_SERVICE } from "./modules.js";
import { saveDraftForTest } from "./testing/draft-command-fixture.js";

import { expectClosedByButton } from "./testing/exactly-paid-fixture.js";
import "./errors.js";
import { billActionBody, splitBill } from "./testing/bill-action-fixture.js";
import { printOrderForTest } from "./testing/issue-order.js";
import { reopenInPlace, written } from "./testing/split-after-print-fixture.js";

// The HTTP surface of merge and move dishes between a party's bills: the session guard, the id
// and body screens, the answers and the status of each code. Move dishes' own cases are in
// `till-api.move-dishes.test.ts`.
// The verbs themselves are tested in `party-bill-actions.test.ts`.
let venue: BillVenue;
/** The operator's open session on `venue.cfg`'s device, which a bill payment is taken under. */
let operator: { personId: string; sessionId: string };

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    operator = {
      personId: venue.operatorId,
      sessionId: await openTillSession(db, {
        deviceId: venue.cfg.origin.deviceId,
        personId: venue.operatorId,
      }),
    };
  },
});

const NOT_A_UUID = "not-a-uuid";

/** A party at a fresh table whose main bill holds one of each dish named, in order. */
async function seated(...names: string[]): Promise<{ partyId: string; tabId: string }> {
  return inTx(venue, async (tx) => {
    const table = await createTable(tx, {
      label: `Table ${randomUUID().slice(0, 8)}`,
      zoneId: venue.zoneId,
    });
    const { partyId, tabId } = await seatTable(tx, venue.cfg, {
      tableId: table.id,
      guestCount: null,
      operatorId: venue.operatorId,
    });
    await writePartyAllergy(tx, partyId, { answer: "none", guests: [] }, venue.operatorId);
    await addTabRound(
      tx,
      venue.cfg,
      tabId,
      names.map((name) => ({ menuItemId: venue.offerFor(name), quantity: "1" })),
    );
    return { partyId, tabId };
  });
}

async function revisionOf(partyId: string): Promise<number> {
  const [row] = venue.db.all<{ revision: number }>(
    sql`select revision from parties where id = ${partyId}`,
  );
  return row!.revision;
}

/** A party with a main bill (Seafood rice) and a second bill (Small beer) split off it. */
async function twoBills(): Promise<{ partyId: string; main: string; second: string }> {
  const { partyId, tabId } = await seated("Seafood rice", "Small beer");
  const expectedPartyRevision = await revisionOf(partyId);
  const { billId: checkId } = await inTx(venue, (tx) =>
    splitBill(tx, venue.cfg, tabId, [{ lineNo: 2 }], {
      expectedPartyRevision,
      operatorId: venue.operatorId,
    }),
  );
  return { partyId, main: tabId, second: checkId };
}

async function post(path: string, body: unknown, cookie = venue.cookie) {
  return send(
    venue.app,
    cookie,
    "POST",
    path,
    await inTx(venue, (tx) => billActionBody(tx, path, body)),
  );
}

const ROUTES = ["merge", "move-dishes"] as const;
type Route = (typeof ROUTES)[number];

/** The id of the first line on the party's bill that is not `other`. */
function firstLineBeside(other: string): string {
  const [row] = venue.db.all<{ id: string }>(sql`
    select l.id from working_order_lines l
    join working_orders o on o.id = l.working_order_id
    where o.party_id = (select party_id from working_orders where id = ${other})
      and o.id <> ${other}
    order by l.line_no limit 1
  `);
  return row!.id;
}

/** A well-formed body for the route, between the two bills. */
function bodyFor(route: Route, other: string, extra: Record<string, unknown> = {}) {
  if (route === "merge") return { fromBillId: other, ...extra };
  return { toBillId: other, lineIds: [firstLineBeside(other)], ...extra };
}

/** Sets `billId` for a full invoice to Acme Travel SL through the till's own route. */
async function chooseAcmeInvoice(billId: string): Promise<void> {
  const chosen = await send(
    venue.app,
    venue.cookie,
    "PUT",
    `/api/working-orders/${billId}/invoice-choice`,
    {
      revision: venue.db.all<{ revision: number }>(
        sql`select revision from working_orders where id = ${billId}`,
      )[0]!.revision,
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Acme Travel SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    },
  );
  expect(chosen.status).toBe(200);
}

/** The id of the bill's dish at `lineNo`. */
function lineIdAt(billId: string, lineNo: number): string {
  const [row] = venue.db.all<{ id: string }>(
    sql`select id from working_order_lines
        where working_order_id = ${billId} and line_no = ${lineNo}`,
  );
  return row!.id;
}

describe("the bill action routes", () => {
  it.each(ROUTES)("%s: 401 without a session", async (route) => {
    const { main, second } = await twoBills();

    const answer = await post(`/api/bills/${main}/${route}`, bodyFor(route, second), "");

    expect(answer.status).toBe(401);
    expect(answer.json).toMatchObject({ code: "session.required" });
  });

  it.each(ROUTES)("%s: a malformed bill id is 409 tab.not_open", async (route) => {
    const { second } = await twoBills();

    const answer = await post(`/api/bills/${NOT_A_UUID}/${route}`, bodyFor(route, second));

    expect(answer.status).toBe(409);
    expect(answer.json).toMatchObject({ code: "tab.not_open", params: { tabId: NOT_A_UUID } });
  });

  it.each(["merge"] as const)(
    "%s: a malformed other bill id is 409 tab.not_open",
    async (route) => {
      const { partyId, main } = await twoBills();
      const expectedPartyRevision = await revisionOf(partyId);

      const answer = await post(
        `/api/bills/${main}/${route}`,
        bodyFor(route, NOT_A_UUID, { expectedPartyRevision }),
      );

      expect(answer.status).toBe(409);
      expect(answer.json).toMatchObject({ code: "tab.not_open", params: { tabId: NOT_A_UUID } });
    },
  );

  it.each(ROUTES)(
    "%s: a party's bill sent without its revision is 400 management.request_invalid, changing nothing",
    async (route) => {
      const { partyId, main, second } = await twoBills();
      const revision = await revisionOf(partyId);

      const answer = await post(`/api/bills/${main}/${route}`, bodyFor(route, second));

      expect(answer.status).toBe(400);
      expect(answer.json).toMatchObject({
        code: "management.request_invalid",
        params: { field: "expectedPartyRevision" },
      });
      expect(await revisionOf(partyId)).toBe(revision);
      expect(await statusOf(venue, second)).toBe("open");
    },
  );

  it.each(ROUTES)(
    "%s: a partyId that is not a UUID is 400 management.request_invalid",
    async (route) => {
      const { partyId, main, second } = await twoBills();
      const expectedPartyRevision = await revisionOf(partyId);

      const answer = await post(
        `/api/bills/${main}/${route}`,
        bodyFor(route, second, { expectedPartyRevision, partyId: NOT_A_UUID }),
      );

      expect(answer.status).toBe(400);
      expect(answer.json).toMatchObject({
        code: "management.request_invalid",
        params: { field: "partyId" },
      });
    },
  );

  it.each(
    ROUTES.flatMap((route) => ["Keep", true, null, ""].map((value) => [route, value] as const)),
  )(
    "%s: originalDiscounts %j is 400 management.request_invalid naming it, changing nothing",
    async (route, originalDiscounts) => {
      const { partyId, main, second } = await twoBills();
      const expectedPartyRevision = await revisionOf(partyId);

      const answer = await post(
        `/api/bills/${main}/${route}`,
        bodyFor(route, second, { expectedPartyRevision, partyId, originalDiscounts }),
      );

      expect(answer.status).toBe(400);
      expect(answer.json).toMatchObject({
        code: "management.request_invalid",
        params: { field: "originalDiscounts" },
      });
      expect(await revisionOf(partyId)).toBe(expectedPartyRevision);
      expect([await statusOf(venue, main), await statusOf(venue, second)]).toEqual([
        "open",
        "open",
      ]);
    },
  );

  it.each(
    ROUTES.flatMap((route) =>
      (
        [
          ["keep", 1],
          ["discard", 0],
        ] as const
      ).map(([answer, shares]) => [route, answer, shares] as const),
    ),
  )(
    "%s: originalDiscounts %s between two bills each holding 10% off leaves %i share of the bill the dish left",
    async (route, originalDiscounts, shares) => {
      const { partyId, main, second } = await twoBills();
      const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
      for (const billId of [main, second]) await holdTenPercent(venue, reason!.id, billId);
      const into = route === "merge" ? main : second;

      const answer = await post(
        `/api/bills/${main}/${route}`,
        bodyFor(route, second, {
          expectedPartyRevision: await revisionOf(partyId),
          partyId,
          ...(originalDiscounts === undefined ? {} : { originalDiscounts }),
        }),
      );

      expect(answer.status).toBeLessThan(300);
      const held = await inTx(venue, (tx) => discountRowsHeldOn(tx, into));
      expect(held.filter(({ origin }) => origin === "bill_share")).toHaveLength(shares);
    },
  );

  it.each(ROUTES)(
    "%s: no originalDiscounts between two bills each holding 10% off is 409 bill.original_discounts_choice_required naming both bills and the 10%, changing nothing",
    async (route) => {
      const { partyId, main, second } = await twoBills();
      const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
      for (const billId of [main, second]) await holdTenPercent(venue, reason!.id, billId);
      const [from, into] = route === "merge" ? [second, main] : [main, second];
      const expectedPartyRevision = await revisionOf(partyId);
      const held = async () =>
        Promise.all(
          [main, second].map((billId) => inTx(venue, (tx) => discountRowsHeldOn(tx, billId))),
        );
      const before = await held();

      const answer = await post(
        `/api/bills/${main}/${route}`,
        bodyFor(route, second, { expectedPartyRevision, partyId }),
      );

      expect(answer.status).toBe(409);
      expect(answer.json).toMatchObject({
        code: "bill.original_discounts_choice_required",
        params: { workingOrderId: from, intoWorkingOrderId: into, percentBp: 1000 },
      });
      expect(await revisionOf(partyId)).toBe(expectedPartyRevision);
      expect([await statusOf(venue, main), await statusOf(venue, second)]).toEqual([
        "open",
        "open",
      ]);
      expect(await held()).toEqual(before);
    },
  );

  it.each(["move-dishes"] as const)(
    "%s: an empty lineIds list is 400 sale.empty_basket, changing nothing",
    async (route) => {
      const { partyId, main, second } = await twoBills();
      const expectedPartyRevision = await revisionOf(partyId);

      const answer = await post(
        `/api/bills/${main}/${route}`,
        bodyFor(route, second, { expectedPartyRevision, partyId, lineIds: [] }),
      );

      expect(answer.status).toBe(400);
      expect(answer.json).toMatchObject({ code: "sale.empty_basket" });
      expect(await revisionOf(partyId)).toBe(expectedPartyRevision);
      expect([await statusOf(venue, main), await statusOf(venue, second)]).toEqual([
        "open",
        "open",
      ]);
    },
  );

  it.each([["merge", "fromBillId"]] as const)(
    "%s: a body without %s is 400 management.request_invalid, changing nothing",
    async (route, field) => {
      const { partyId, main, second } = await twoBills();
      const expectedPartyRevision = await revisionOf(partyId);
      const body: Record<string, unknown> = bodyFor(route, second, { expectedPartyRevision });
      delete body[field];

      const answer = await post(`/api/bills/${main}/${route}`, body);

      expect(answer.status).toBe(400);
      expect(answer.json).toMatchObject({ code: "management.request_invalid", params: { field } });
      expect(await revisionOf(partyId)).toBe(expectedPartyRevision);
    },
  );

  it.each(ROUTES)(
    "%s: a body that is not an object is 400 management.request_invalid",
    async (route) => {
      const { main } = await twoBills();

      const answer = await post(`/api/bills/${main}/${route}`, null);

      expect(answer.status).toBe(400);
      expect(answer.json).toMatchObject({
        code: "management.request_invalid",
        params: { field: "body" },
      });
    },
  );

  it("move-dishes to a new bill answers the new bill's id and moves the party's revision once", async () => {
    const { partyId, tabId } = await seated("Seafood rice", "Small beer");
    const expectedPartyRevision = await revisionOf(partyId);

    const answer = await post(`/api/bills/${tabId}/move-dishes`, {
      lineIds: [lineIdAt(tabId, 2)],
      toBillId: null,
      expectedPartyRevision,
      partyId,
    });

    expect(answer.status).toBe(200);
    const billId = answer.json.billId as string;
    expect(Object.keys(answer.json)).toEqual(["billId"]);
    expect(await statusOf(venue, billId)).toBe("open");
    expect(await revisionOf(partyId)).toBe(expectedPartyRevision + 1);
  });

  it("merge answers 204", async () => {
    const { partyId, main, second } = await twoBills();

    const merged = await post(`/api/bills/${main}/merge`, {
      fromBillId: second,
      expectedPartyRevision: await revisionOf(partyId),
    });

    expect(merged.status).toBe(204);
    expect(await statusOf(venue, second)).toBe("abandoned");
  });

  it("a presented bill is 409 bill.presented", async () => {
    const { partyId, second } = await twoBills();
    await inTx(venue, (tx) =>
      tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, second)),
    );

    const answer = await post(`/api/bills/${second}/move-dishes`, {
      lineIds: [lineIdAt(second, 1)],
      toBillId: null,
      expectedPartyRevision: await revisionOf(partyId),
    });

    expect(answer.status).toBe(409);
    expect(answer.json).toMatchObject({
      code: "bill.presented",
      params: { workingOrderId: second },
    });
  });

  it("a paid bill is 409 bill.paid", async () => {
    const { partyId, main, second } = await twoBills();
    await takeBillPayment(
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
      },
      venue.cfg,
      second,
      {
        submissionId: randomUUID(),
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "3.00",
        applied: "3.00",
        tip: "0.00",
      },
      operator,
    );
    expect(await statusOf(venue, second)).toBe("settled");

    const answer = await post(`/api/bills/${main}/merge`, {
      fromBillId: second,
      expectedPartyRevision: await revisionOf(partyId),
    });

    expect(answer.status).toBe(409);
    expect(answer.json).toMatchObject({ code: "bill.paid", params: { workingOrderId: second } });
  });

  it("another party's bill is 409 bill.other_party", async () => {
    const a = await twoBills();
    const b = await twoBills();

    const answer = await post(`/api/bills/${a.main}/move-dishes`, {
      toBillId: b.main,
      lineIds: [lineIdAt(a.main, 1)],
      expectedPartyRevision: await revisionOf(a.partyId),
    });

    expect(answer.status).toBe(409);
    expect(answer.json).toMatchObject({
      code: "bill.other_party",
      params: { workingOrderId: b.main },
    });
  });

  it("merging away a full-invoice bill without a choice is 409 bill.merge_invoice_choice_required", async () => {
    const { partyId, main, second } = await twoBills();
    await chooseAcmeInvoice(second);

    const answer = await post(`/api/bills/${main}/merge`, {
      fromBillId: second,
      expectedPartyRevision: await revisionOf(partyId),
    });

    expect(answer.status).toBe(409);
    expect(answer.json).toMatchObject({
      code: "bill.merge_invoice_choice_required",
      params: { workingOrderId: second, intoWorkingOrderId: main },
    });
    expect(await statusOf(venue, second)).toBe("open");
  });

  it("move-dishes taking every dish off a full-invoice bill is 409 bill.merge_invoice_choice_required without a choice, and moves with one", async () => {
    const { partyId, main, second } = await twoBills();
    await chooseAcmeInvoice(second);
    const body = { toBillId: main, lineIds: [lineIdAt(second, 1)] };

    const refusedMove = await post(`/api/bills/${second}/move-dishes`, {
      ...body,
      expectedPartyRevision: await revisionOf(partyId),
    });

    expect(refusedMove.status).toBe(409);
    expect(refusedMove.json).toMatchObject({
      code: "bill.merge_invoice_choice_required",
      params: { workingOrderId: second, intoWorkingOrderId: main },
    });

    const moved = await post(`/api/bills/${second}/move-dishes`, {
      ...body,
      expectedPartyRevision: await revisionOf(partyId),
      invoiceChoice: { keep: "from", into: null, from: { taxId: "B12345674" } },
    });

    expect(moved.status).toBe(200);
    const [row] = venue.db.all<{ invoiceType: string; taxId: string | null }>(
      sql`select invoice_type as invoiceType, recipient_tax_id as taxId
          from working_orders where id = ${main}`,
    );
    expect(row).toEqual({ invoiceType: "F1", taxId: "B12345674" });
  });

  it("a stale revision is 409 party.out_of_date", async () => {
    const { partyId, main, second } = await twoBills();

    const answer = await post(`/api/bills/${main}/merge`, {
      fromBillId: second,
      expectedPartyRevision: (await revisionOf(partyId)) - 1,
    });

    expect(answer.status).toBe(409);
    expect(answer.json).toMatchObject({ code: "party.out_of_date" });
  });

  it.each(["move-dishes"] as const)(
    "a %s that leaves the source fully paid leaves it open, and the button issues its invoice",
    async (route) => {
      const { partyId, tabId } = await seated("Seafood rice", "Small beer");
      await takeBillPayment(
        {
          admission: testTradingAdmission(),
          db: venue.db,
          backend: venue.backend,
          clock: venue.clock,
        },
        venue.cfg,
        tabId,
        {
          submissionId: randomUUID(),
          kind: "contribution",
          amount: "35.00",
          method: "cash",
          tendered: "35.00",
          applied: "35.00",
          tip: "0.00",
        },
        operator,
      );
      expect(fiscalRecordCount(venue, tabId)).toBe(0);

      const [line] = venue.db.all<{ id: string }>(
        sql`select id from working_order_lines where working_order_id = ${tabId} and line_no = 2`,
      );
      const answer = await post(`/api/bills/${tabId}/${route}`, {
        lineIds: [line!.id],
        toBillId: null,
        expectedPartyRevision: await revisionOf(partyId),
      });

      const closed = await expectClosedByButton(venue, venue.cookie, tabId, answer);
      expect(closed.json).toMatchObject({ invoice: { total: "35.00", invoiceType: "F2" } });
      expect(fiscalRecordCount(venue, answer.json.billId as string)).toBe(0);
    },
  );
});

describe("A803 rename: PUT /api/bills/:id/name", () => {
  async function editOf(billId: string) {
    return inTx(venue, (tx) => readBillEditState(tx, billId));
  }

  async function put(billId: string, body: Record<string, unknown>, cookie = venue.cookie) {
    return send(venue.app, cookie, "PUT", `/api/bills/${billId}/name`, body);
  }

  async function wellFormed(partyId: string, billId: string, name: unknown = "Ana") {
    return {
      name,
      partyId,
      expectedPartyRevision: await revisionOf(partyId),
      expectedEdit: await editOf(billId),
    };
  }

  /** An unsent Seafood rice on the bill, saved by the admin unless another person is named. */
  async function adminUnsentDish(partyId: string, billId: string, personId = venue.adminId) {
    return inTx(venue, (tx) =>
      saveDraftForTest(tx, partyId, personId, {
        billId,
        draftId: null,
        revision: 0,
        lines: [
          {
            menuItemId: venue.offerFor("Seafood rice"),
            variantId: null,
            menuVersionId: null,
            quantity: "1",
            options: [],
            extras: [],
            note: null,
            courseId: null,
            noMerge: false,
            slot: 1,
            joinGroupId: null,
            afterGroupId: null,
          },
        ],
      }),
    );
  }

  async function nameOf(billId: string) {
    return (await inTx(venue, (tx) => VENUE_SERVICE.readBillIdentities(tx, [billId]))).get(billId)
      ?.name;
  }

  it("401 without a session", async () => {
    const { partyId, second } = await twoBills();

    const answer = await put(second, await wellFormed(partyId, second), "");

    expect(answer.status).toBe(401);
    expect(await nameOf(second)).toBeNull();
  });

  it("names the bill and answers the party's new revision, the bill's number and its name", async () => {
    const { partyId, second } = await twoBills();
    const revision = await revisionOf(partyId);

    const answer = await put(second, await wellFormed(partyId, second, " Ana "));

    expect(answer.status).toBe(200);
    expect(answer.json).toEqual({ revision: revision + 1, billNumber: 2, billName: "Ana" });
    expect(await nameOf(second)).toBe("Ana");
  });

  it.each(["name", "expectedEdit"] as const)(
    "a body with no %s is 400 naming the field, changing nothing",
    async (field) => {
      const { partyId, second } = await twoBills();
      const body: Record<string, unknown> = await wellFormed(partyId, second);
      delete body[field];
      const revision = await revisionOf(partyId);

      const answer = await put(second, body);

      expect(answer.status).toBe(400);
      expect(answer.json).toMatchObject({
        code: "management.request_invalid",
        params: { field },
      });
      expect(await revisionOf(partyId)).toBe(revision);
      expect(await nameOf(second)).toBeNull();
    },
  );

  it("another person's unsent dishes on the bill are 409 draft.taken_over naming them, changing nothing; after the take-over the rename goes through", async () => {
    const { partyId, second } = await twoBills();
    const draft = await adminUnsentDish(partyId, second);
    const revision = await revisionOf(partyId);

    const refused = await put(second, await wellFormed(partyId, second));

    expect(refused.status).toBe(409);
    expect(refused.json).toMatchObject({
      code: "draft.taken_over",
      params: { billId: second, draftId: draft.id, ownerId: venue.adminId },
    });
    expect(await revisionOf(partyId)).toBe(revision);
    expect(await nameOf(second)).toBeNull();

    const taken = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/parties/${partyId}/drafts/${draft.id}/take-over`,
      { revision: draft.revision, expectedEdit: await editOf(second), submissionId: randomUUID() },
    );
    expect(taken.status).toBe(200);

    const renamed = await put(second, await wellFormed(partyId, second));

    expect(renamed.status).toBe(200);
    expect(await nameOf(second)).toBe("Ana");
  });

  it("an editor expectation read before our own unsent dishes were saved is 409 draft.out_of_date, changing nothing", async () => {
    const { partyId, second } = await twoBills();
    const before = await editOf(second);
    await adminUnsentDish(partyId, second, venue.operatorId);
    const body = { ...(await wellFormed(partyId, second)), expectedEdit: before };

    const answer = await put(second, body);

    expect(answer.status).toBe(409);
    expect(answer.json).toMatchObject({ code: "draft.out_of_date", params: { billId: second } });
    expect(await nameOf(second)).toBeNull();
  });
});

describe("merge on a bill reopened in place", () => {
  it("is refused bill.reopened from either side, writing nothing", async () => {
    const { partyId, main, second } = await twoBills();
    await printOrderForTest(
      { ...venue, admission: testTradingAdmission() },
      venue.cfg,
      second,
      venue.operatorId,
    );
    const reopened = await reopenInPlace(venue, second);
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    const before = written(venue);

    for (const [into, from] of [
      [main, second],
      [second, main],
    ] as const) {
      const merged = await post(`/api/bills/${into}/merge`, {
        fromBillId: from,
        expectedPartyRevision: await revisionOf(partyId),
      });
      expect({ status: merged.status, code: merged.json.code }).toEqual({
        status: 409,
        code: "bill.reopened",
      });
    }
    expect(written(venue)).toEqual(before);
    expect([await statusOf(venue, main), await statusOf(venue, second)]).toEqual(["open", "open"]);
  });
});
