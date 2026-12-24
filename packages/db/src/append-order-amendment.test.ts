import { triggerRaised } from "./constraint-target.js";
import { seedVenueSettings, seedBusinessDay } from "@waitron/db/testing/seed.js";
/**
 * `appendOrderAmendment`'s per-order hash chain: the genesis shape, the link, the stored hash's
 * coverage, and that overlapping appends land as one gap-free chain.
 *
 * What serialises overlapping writers is the venue file's write queue
 * (`packages/store/src/write-queue.ts`), so the last case shows the queue serialising them. The
 * receipt for the queue itself, with a control in the other direction, is `racePair` in
 * `packages/menu/test/fixtures.ts`.
 *
 * The suite runs with `resetPerTest: false`, so `order_amendments` only grows across tests: each
 * test seeds its OWN working order and scopes its reads to that order's id.
 *
 * A second LOCATION is seeded only to mint `nodeB`, the foreign node id the hash-tamper case swaps
 * in. There is one taxpayer row: a second `taxpayer` row cannot be inserted.
 */
import { asc, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { deviceOrigin, jobOrigin } from "@waitron/shared";
import type { Origin } from "@waitron/shared";
import { appendOrderAmendment, type AppendAmendmentInput } from "./append-order-amendment.js";
import type { Transaction } from "./client.js";
import { CORE_MIGRATIONS } from "./migrations.js";
import { verifyAmendmentChain, type VerifiableAmendment } from "./order-amendment-hash.js";
import { FOREIGN_KEY_VIOLATION } from "./sql-state.js";
import { isRefusal } from "./unique-violation.js";
import { captureError, engineErrorMessage } from "./testing/errors.js";
import { seedDevice, seedNode, seedPerson, seedVenue } from "./testing/seed.js";
import { useVenueDb } from "./testing/venue-db.js";
import { withTransaction } from "./tenancy.js";
import { orderAmendments } from "./schema/order-amendments.js";
import { workingOrders } from "./schema/orders.js";

const OPERATOR_A = "aaaaaaaa-2222-4000-8000-000000000001";
const OTHER_ACTOR = "cccccccc-2222-4000-8000-000000000001";
const AT = "2026-07-20T19:20:30+00:00";

// Captured at seed time — the node and device ids the amendments attribute to.
let nodeA = "";
let deviceA1 = "";
let deviceA2 = "";
let nodeB = "";
// A fresh order number per seeded working order, so no two collide on the counter's uniqueness.
let orderNumberSeq = 0;

describe("order_amendments append helper", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], resetPerTest: false });

  // Working orders are seeded per-test (see openOrder).
  beforeAll(async () => {
    const admin = suite.db;
    await seedPerson(admin, { id: OPERATOR_A });
    await seedVenue(admin, {
      name: "Fixture Venue A",
      invoiceLocales: ["es"],
    });
    nodeA = await seedNode(admin);
    ({ deviceId: deviceA1 } = await seedDevice(admin));
    ({ deviceId: deviceA2 } = await seedDevice(admin));
    await seedVenueSettings(admin, {
      name: "Fixture Venue B",
      invoiceLocales: ["es"],
    });
    await seedBusinessDay(admin, {});
    nodeB = await seedNode(admin);
  });

  /** Seeds one fresh open working order and returns its id. A fresh chain per test so sequence
   * numbers are predictable and one test's rows never interleave with another's. Through the
   * Drizzle builder, since `id` is a `$defaultFn` column applied CLIENT-side. */
  async function openOrder(node: string): Promise<string> {
    orderNumberSeq += 1;
    const [row] = await suite.db
      .insert(workingOrders)
      .values({
        source: "dashboard",
        deviceId: null,
        nodeId: node,
        orderNumber: orderNumberSeq,
        dining: "eat_in",
        status: "open",
        openedAt: AT,
      })
      .returning({ id: workingOrders.id });
    return row!.id;
  }

  function inTx<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
    return withTransaction(suite.db, fn);
  }

  /** Taxpayer A's genesis `order_placed` input for an order. Reason null (a placement has no contest). */
  function genesisA(order: string): AppendAmendmentInput {
    return {
      workingOrderId: order,
      kind: "order_placed",
      actorId: OPERATOR_A,
      reason: null,
      origin: deviceOrigin(deviceA1),
      capturedByNodeId: nodeA,
      eventAt: new Date("2026-08-06T10:00:00.500Z"),
      eventOffsetMinutes: 120,
    };
  }

  /** Reads one order's whole chain back as verifiable rows, ordered by chain position.
   *
   * Through the Drizzle export rather than raw SQL, for two reasons the engine forces: a raw
   * `select` of `is_first_entry` returns 0 or 1 where `verifyAmendmentChain` reads a boolean, and
   * `event_at` needs no projection at all — it is stored as the exact ISO instant
   * `appendOrderAmendment` truncated to whole seconds. */
  async function readAmendments(order: string): Promise<VerifiableAmendment[]> {
    return suite.db
      .select({
        sequenceNo: orderAmendments.sequenceNo,
        workingOrderId: orderAmendments.workingOrderId,
        kind: orderAmendments.kind,
        actorId: orderAmendments.actorId,
        reason: orderAmendments.reason,
        capturedBySource: orderAmendments.capturedBySource,
        capturedByDeviceId: orderAmendments.capturedByDeviceId,
        capturedByNodeId: orderAmendments.capturedByNodeId,
        eventAt: orderAmendments.eventAt,
        eventOffsetMinutes: orderAmendments.eventOffsetMinutes,
        entryHash: orderAmendments.entryHash,
        prevEntryHash: orderAmendments.prevEntryHash,
        isFirstEntry: orderAmendments.isFirstEntry,
      })
      .from(orderAmendments)
      .where(eq(orderAmendments.workingOrderId, order))
      .orderBy(asc(orderAmendments.sequenceNo));
  }

  it("appends a hashed per-order sequence, genesis first then linked", async () => {
    const order = await openOrder(nodeA);
    const first = await inTx((tx) => appendOrderAmendment(tx, genesisA(order)));
    expect(first.sequenceNo).toBe(1);
    const second = await inTx((tx) =>
      appendOrderAmendment(tx, {
        workingOrderId: order,
        kind: "order_cancelled",
        actorId: OPERATOR_A,
        reason: "customer left",
        origin: deviceOrigin(deviceA1),
        capturedByNodeId: nodeA,
        eventAt: new Date("2026-08-06T10:05:00.900Z"),
        eventOffsetMinutes: 120,
      }),
    );
    expect(second.sequenceNo).toBe(2);

    const rows = await readAmendments(order);
    expect(rows).toHaveLength(2);
    // The genesis carries no predecessor; the second links to the first's stored hash.
    expect(rows[0]!.isFirstEntry).toBe(true);
    expect(rows[0]!.prevEntryHash).toBeNull();
    expect(rows[1]!.isFirstEntry).toBe(false);
    expect(rows[1]!.prevEntryHash).toBe(rows[0]!.entryHash);
    expect(rows[1]!.entryHash).toBe(second.entryHash);
    // The whole chain re-verifies against the stored hashes end to end.
    expect(verifyAmendmentChain(rows)).toEqual({ ok: true });
    // event_at was truncated to whole seconds at the write choke point (the sub-second .500 / .900
    // is gone), which is what keeps the stored value, the hashed instant and the read-back identical.
    expect(rows[0]!.eventAt).toBe("2026-08-06T10:00:00.000Z");
    expect(rows[1]!.eventAt).toBe("2026-08-06T10:05:00.000Z");
    expect(rows[0]).toMatchObject({ capturedBySource: "device", capturedByDeviceId: deviceA1 });
  });

  it("links a box placement without changing earlier staff entries", async () => {
    const order = await openOrder(nodeA);
    const input = genesisA(order);
    await inTx((tx) => appendOrderAmendment(tx, input));
    const prior = await readAmendments(order);
    await inTx((tx) =>
      appendOrderAmendment(tx, {
        ...input,
        actorId: null,
        origin: jobOrigin("business_day_close"),
      }),
    );
    const rows = await readAmendments(order);
    expect(rows.slice(0, -1)).toEqual(prior);
    expect(rows[1]).toMatchObject({ actorId: null, prevEntryHash: prior[0]!.entryHash });
    expect(verifyAmendmentChain(rows)).toEqual({ ok: true });
  });

  it("records a job's amendment with no device, and the chain verifies", async () => {
    const order = await openOrder(nodeA);
    await inTx((tx) =>
      appendOrderAmendment(tx, { ...genesisA(order), origin: jobOrigin("dashboard") }),
    );
    const rows = await readAmendments(order);
    expect(rows[0]).toMatchObject({ capturedBySource: "dashboard", capturedByDeviceId: null });
    expect(verifyAmendmentChain(rows)).toEqual({ ok: true });
  });

  it("refuses a device source that names no device", async () => {
    const order = await openOrder(nodeA);
    const deviceless = { source: "device", deviceId: null } as unknown as Origin;
    const error = await captureError(() =>
      inTx((tx) => appendOrderAmendment(tx, { ...genesisA(order), origin: deviceless })),
    );
    expect(engineErrorMessage(error)).toBe(
      "CHECK constraint failed: order_amendments_captured_by_source_device_ck",
    );
  });

  it("refuses a capturing device that does not exist", async () => {
    const order = await openOrder(nodeA);
    const error = await captureError(() =>
      inTx((tx) =>
        appendOrderAmendment(tx, {
          ...genesisA(order),
          origin: deviceOrigin("dddddddd-0000-4000-8000-0000000000aa"),
        }),
      ),
    );
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
  });

  it("is append-only: the trigger refuses an UPDATE and a DELETE", async () => {
    const order = await openOrder(nodeA);
    await inTx((tx) => appendOrderAmendment(tx, genesisA(order)));
    const eU = await captureError(() =>
      suite.db
        .update(orderAmendments)
        .set({ reason: "forged" })
        .where(eq(orderAmendments.workingOrderId, order)),
    );
    expect(triggerRaised(eU, "order_amendments is append-only")).toBe(true);
    expect(engineErrorMessage(eU)).toBe("order_amendments is append-only");
    const eD = await captureError(() =>
      suite.db.delete(orderAmendments).where(eq(orderAmendments.workingOrderId, order)),
    );
    expect(triggerRaised(eD, "order_amendments is append-only")).toBe(true);
    expect(engineErrorMessage(eD)).toBe("order_amendments is append-only");
  });

  it("the stored hash commits the reason, actor, capturing node and device — a tamper of any breaks verification", async () => {
    const order = await openOrder(nodeA);
    await inTx((tx) => appendOrderAmendment(tx, genesisA(order)));
    await inTx((tx) =>
      appendOrderAmendment(tx, {
        workingOrderId: order,
        kind: "order_cancelled",
        actorId: OPERATOR_A,
        reason: "customer left",
        origin: deviceOrigin(deviceA1),
        capturedByNodeId: nodeA,
        eventAt: new Date("2026-08-06T10:05:00Z"),
        eventOffsetMinutes: 120,
      }),
    );
    const rows = await readAmendments(order);
    // The genuine, untouched chain verifies against the stored hashes.
    expect(verifyAmendmentChain(rows)).toEqual({ ok: true });
    // Rewriting any hashed field WITHOUT recomputing the stored hash — exactly what a party past the
    // immutability floor would attempt — recomputes a different digest and is caught. The trigger
    // above stops the write reaching the row; this proves that even if it did, the hash names it.
    expect(verifyAmendmentChain([rows[0]!, { ...rows[1]!, reason: "no refund given" }])).toEqual({
      ok: false,
      reason: "hash_mismatch",
      sequenceNo: 2,
    });
    // The actor and the capturing node are hashed at the genesis (seq 1), so a tamper of either is
    // caught there.
    expect(verifyAmendmentChain([{ ...rows[0]!, actorId: OTHER_ACTOR }, rows[1]!])).toEqual({
      ok: false,
      reason: "hash_mismatch",
      sequenceNo: 1,
    });
    expect(verifyAmendmentChain([{ ...rows[0]!, capturedByNodeId: nodeB }, rows[1]!])).toEqual({
      ok: false,
      reason: "hash_mismatch",
      sequenceNo: 1,
    });
    expect(verifyAmendmentChain([{ ...rows[0]!, capturedByDeviceId: deviceA2 }, rows[1]!])).toEqual(
      { ok: false, reason: "hash_mismatch", sequenceNo: 1 },
    );
  });

  it("serialises overlapping appends to one order into a gap-free, verifiable chain", async () => {
    // The subject: N callers append to ONE fresh order at once and all N commit with contiguous
    // positions 1..N and one unbroken hash chain. See this file's header for what arranges that.
    const WRITERS = 10;
    const order = await openOrder(nodeA);
    // A distinct instant per writer, so a lost race would also show as a wrong hash, not only a
    // duplicate position.
    const results = await Promise.all(
      Array.from({ length: WRITERS }, (_, i) =>
        inTx((tx) =>
          appendOrderAmendment(tx, {
            workingOrderId: order,
            kind: i === 0 ? "order_placed" : "order_cancelled",
            actorId: OPERATOR_A,
            reason: i === 0 ? null : `amend ${String(i)}`,
            origin: deviceOrigin(deviceA1),
            capturedByNodeId: nodeA,
            eventAt: new Date(Date.parse("2026-08-06T10:00:00Z") + i * 1000),
            eventOffsetMinutes: 120,
          }),
        ),
      ),
    );
    // Every caller committed — none was starved or collided.
    expect(results).toHaveLength(WRITERS);
    const rows = await readAmendments(order);
    // Positions are contiguous 1..N, exactly one genesis, and the whole chain re-verifies.
    expect(rows.map((r) => r.sequenceNo)).toEqual(Array.from({ length: WRITERS }, (_, i) => i + 1));
    expect(rows.filter((r) => r.isFirstEntry)).toHaveLength(1);
    expect(verifyAmendmentChain(rows)).toEqual({ ok: true });
  });
});
