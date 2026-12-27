import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { copiedBillAnswers, personRoles, workingOrders } from "@waitron/db";
import { readBillEditState } from "./bill-editing.js";
import type { BillEditExpected } from "./order-drafts.js";
import { parkOrder } from "./working-order-open.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { inTx, provisionBillVenue, send, tabWith, type BillVenue } from "./testing/bill-venue.js";
import { tableSnapshot } from "./testing/table-snapshot.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

let venue: BillVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    // The till's person holds no permission at all: answering needs none.
    await inTx(venue, (tx) =>
      tx.delete(personRoles).where(eq(personRoles.personId, venue.operatorId)),
    );
  },
});

async function mark(billId: string): Promise<void> {
  await inTx(venue, (tx) =>
    tx.update(workingOrders).set({ beforeRestore: true }).where(eq(workingOrders.id, billId)),
  );
}

async function markedTab(): Promise<string> {
  const billId = await tabWith(venue, "Seafood rice");
  await mark(billId);
  return billId;
}

async function bodyFor(
  billId: string,
): Promise<{ expectedRevision: number; expectedEdit: BillEditExpected }> {
  return inTx(venue, async (tx) => {
    const [row] = await tx
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId));
    const edit = await readBillEditState(tx, billId);
    return {
      expectedRevision: row!.revision,
      expectedEdit: {
        billId: edit.billId,
        editorVersion: edit.editorVersion,
        draftId: edit.draftId,
        draftRevision: edit.draftRevision,
      },
    };
  });
}

function post(billId: string, body: unknown) {
  return send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/copied-bill-answer`,
    body,
  );
}

async function bill(billId: string) {
  const [row] = await inTx(venue, (tx) =>
    tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
  );
  return row!;
}

async function counterOrder(place: boolean): Promise<string> {
  const id = randomUUID();
  const deps = { db: venue.db, backend: venue.backend, clock: venue.clock };
  await parkOrder(deps, venue.cfg, {
    id,
    lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }],
    zoneId: venue.zoneId,
    operatorId: venue.operatorId,
  });
  if (place)
    await placeOrder(
      { ...deps, admission: testTradingAdmission() },
      venue.cfg,
      id,
      venue.operatorId,
    );
  return id;
}

function without(base: Record<string, unknown>, field: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(base).filter(([key]) => key !== field));
}

describe("POST /api/working-orders/:id/copied-bill-answer", () => {
  it("lets a signed-in person with no permissions answer normal", async () => {
    const billId = await markedTab();
    const before = await bill(billId);

    const answered = await post(billId, { ...(await bodyFor(billId)), answer: "normal" });

    expect(answered).toEqual({ status: 200, json: { revision: before.revision + 1 } });
    expect(await bill(billId)).toMatchObject({ beforeRestore: false, status: "open" });
  });

  it("lets a signed-in person with no permissions answer paid on the old box", async () => {
    const billId = await markedTab();
    const before = await bill(billId);

    const answered = await post(billId, {
      ...(await bodyFor(billId)),
      answer: "paid_on_old_box",
      oldInvoiceNumber: "T1-000415",
    });

    const after = await bill(billId);
    expect(answered).toEqual({ status: 200, json: { revision: before.revision + 1 } });
    expect(after.status).toBe("abandoned");
    const rows = await inTx(venue, (tx) =>
      tx.select().from(copiedBillAnswers).where(eq(copiedBillAnswers.workingOrderId, billId)),
    );
    expect(rows).toMatchObject([
      { answer: "paid_on_old_box", oldInvoiceNumber: "T1-000415", personId: venue.operatorId },
    ]);
  });

  for (const [name, typed] of [
    ["empty", ""],
    ["only spaces", "   "],
  ] as const)
    it(`stores no old invoice number when it is ${name}`, async () => {
      const billId = await markedTab();

      const answered = await post(billId, {
        ...(await bodyFor(billId)),
        answer: "paid_on_old_box",
        oldInvoiceNumber: typed,
      });

      expect(answered.status).toBe(200);
      const rows = await inTx(venue, (tx) =>
        tx.select().from(copiedBillAnswers).where(eq(copiedBillAnswers.workingOrderId, billId)),
      );
      expect(rows).toMatchObject([{ answer: "paid_on_old_box", oldInvoiceNumber: null }]);
    });

  it("answers an unmarked bill 409 copied_bill.not_marked", async () => {
    const billId = await tabWith(venue, "Seafood rice");

    const answered = await post(billId, { ...(await bodyFor(billId)), answer: "normal" });

    expect(answered.status).toBe(409);
    expect(answered.json).toEqual({
      code: "copied_bill.not_marked",
      params: { workingOrderId: billId },
    });
  });

  it("answers a bill id that is not an id 404 working_order.not_found before reading its empty body", async () => {
    const answered = await post("not-an-id", {});

    expect(answered.status).toBe(404);
    expect(answered.json).toEqual({
      code: "working_order.not_found",
      params: { workingOrderId: "not-an-id" },
    });
  });

  describe("refuses a malformed body with the field named, writing nothing", () => {
    const cases: [string, (base: Record<string, unknown>) => unknown, string][] = [
      ["not an object", () => [], "body"],
      ["no answer", (base) => without(base, "answer"), "answer"],
      ["an unknown answer", (base) => ({ ...base, answer: "maybe" }), "answer"],
      ["a stray field", (base) => ({ ...base, extra: 1 }), "extra"],
      [
        "a number on a normal answer",
        (base) => ({ ...base, oldInvoiceNumber: null }),
        "oldInvoiceNumber",
      ],
      [
        "no number on paid on the old box",
        (base) => ({ ...base, answer: "paid_on_old_box" }),
        "oldInvoiceNumber",
      ],
      [
        "a number that is not text",
        (base) => ({ ...base, answer: "paid_on_old_box", oldInvoiceNumber: 415 }),
        "oldInvoiceNumber",
      ],
      [
        "a number over 60 characters",
        (base) => ({ ...base, answer: "paid_on_old_box", oldInvoiceNumber: "x".repeat(61) }),
        "oldInvoiceNumber",
      ],
      ["no revision", (base) => without(base, "expectedRevision"), "expectedRevision"],
      ["a negative revision", (base) => ({ ...base, expectedRevision: -1 }), "expectedRevision"],
      ["no expected edit", (base) => without(base, "expectedEdit"), "expectedEdit"],
      ["a malformed expected edit", (base) => ({ ...base, expectedEdit: 3 }), "expectedEdit"],
    ];
    for (const [name, make, field] of cases)
      it(name, async () => {
        const billId = await markedTab();
        const base = { ...(await bodyFor(billId)), answer: "normal" };
        const before = await tableSnapshot(venue.db);

        const answered = await post(billId, make(base));

        expect(answered.status).toBe(400);
        expect(answered.json).toEqual({ code: "management.request_invalid", params: { field } });
        expect(await tableSnapshot(venue.db)).toEqual(before);
      });

    it("names an over-long number even on a bill that is not marked", async () => {
      const billId = await tabWith(venue, "Seafood rice");

      const answered = await post(billId, {
        ...(await bodyFor(billId)),
        answer: "paid_on_old_box",
        oldInvoiceNumber: "x".repeat(61),
      });

      expect(answered.json).toEqual({
        code: "management.request_invalid",
        params: { field: "oldInvoiceNumber" },
      });
    });
  });

  it("takes a 60-character number with spaces around it", async () => {
    const billId = await markedTab();

    const answered = await post(billId, {
      ...(await bodyFor(billId)),
      answer: "paid_on_old_box",
      oldInvoiceNumber: ` ${"x".repeat(60)} `,
    });

    expect(answered.status).toBe(200);
  });
});

describe("fromCopy", () => {
  it("is true on a marked party bill and absent on an unmarked one", async () => {
    const marked = await markedTab();
    const unmarked = await tabWith(venue, "Seafood rice");

    for (const [billId, expected] of [
      [marked, true],
      [unmarked, false],
    ] as const) {
      const { partyId, orderNumber } = await bill(billId);
      const read = await send(venue.app, venue.cookie, "GET", `/api/parties/${partyId}/bills`);
      expect(read.status).toBe(200);
      const found = (read.json as unknown as Record<string, unknown>[]).find(
        (row) => row.workingOrderId === billId,
      )!;
      if (expected) expect(found).toMatchObject({ fromCopy: true, orderNumber });
      else expect(found).not.toHaveProperty("fromCopy");
    }
  });

  it("is gone from the party read once the bill is answered paid on the old box", async () => {
    const billId = await markedTab();
    const { partyId } = await bill(billId);

    expect(
      (
        await post(billId, {
          ...(await bodyFor(billId)),
          answer: "paid_on_old_box",
          oldInvoiceNumber: null,
        })
      ).status,
    ).toBe(200);

    const read = await send(venue.app, venue.cookie, "GET", `/api/parties/${partyId}/bills`);
    const found = (read.json as unknown as Record<string, unknown>[]).find(
      (row) => row.workingOrderId === billId,
    )!;
    expect(found.status).toBe("abandoned");
    expect((await bill(billId)).beforeRestore).toBe(true);
    expect(found).not.toHaveProperty("fromCopy");
  });

  it("is true on a marked open Counter order and absent on an unmarked one", async () => {
    const marked = await counterOrder(false);
    await mark(marked);
    const unmarked = await counterOrder(false);

    const markedRead = await send(venue.app, venue.cookie, "GET", `/api/working-orders/${marked}`);
    const unmarkedRead = await send(
      venue.app,
      venue.cookie,
      "GET",
      `/api/working-orders/${unmarked}`,
    );

    expect(markedRead.status).toBe(200);
    expect(markedRead.json.fromCopy).toBe(true);
    expect(unmarkedRead.status).toBe(200);
    expect(unmarkedRead.json).not.toHaveProperty("fromCopy");
  });

  it("is true on a marked sent Counter order in both Counter reads, and absent on an unmarked one", async () => {
    const marked = await counterOrder(true);
    await mark(marked);
    const unmarked = await counterOrder(true);

    const placed = async (id: string) =>
      send(venue.app, venue.cookie, "GET", `/api/working-orders/${id}/placed`);
    expect((await placed(marked)).json.fromCopy).toBe(true);
    expect((await placed(unmarked)).json).not.toHaveProperty("fromCopy");

    const waiting = await send(venue.app, venue.cookie, "GET", "/api/orders/counter-waiting");
    expect(waiting.status).toBe(200);
    const rows = waiting.json as unknown as Record<string, unknown>[];
    expect(rows.find((row) => row.id === marked)!.fromCopy).toBe(true);
    expect(rows.find((row) => row.id === unmarked)!).not.toHaveProperty("fromCopy");
  });
});
