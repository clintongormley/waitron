import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { Transaction } from "../client.js";
import { checkFailed, restrictRefused } from "../constraint-target.js";
import { CORE_MIGRATIONS } from "../migrations.js";
import { FOREIGN_KEY_VIOLATION } from "../sql-state.js";
import { captureError } from "../testing/errors.js";
import { seedDevice, seedNode, seedPerson, seedVenue, seedWorkingOrder } from "../testing/seed.js";
import { useVenueDb } from "../testing/venue-db.js";
import { withTransaction } from "../tenancy.js";
import { isRefusal } from "../unique-violation.js";
import { orderEvents } from "./order-events.js";
import { orderGroups } from "./order-groups.js";
import { workingOrderLines } from "./orders.js";
import { parties } from "./parties.js";
import { persons } from "./identity/persons.js";

/** An order opened from the dashboard, needing no device. */
const DASHBOARD = { source: "dashboard", deviceId: null } as const;
const OPERATOR = "bbbbbbbb-2222-4000-8000-000000000002";
const MISSING = "bbbbbbbb-3333-4000-8000-0000000000ff";

describe("order_groups, order_events and working_order_lines.group_id", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], resetPerTest: false });
  let nodeId = "";
  let deviceId = "";
  let orderSeq = 0;

  const inTx = <T>(fn: (tx: Transaction) => Promise<T>): Promise<T> =>
    withTransaction(suite.db, fn);

  beforeAll(async () => {
    const db = suite.db;
    await seedPerson(db, { id: OPERATOR });
    await seedVenue(db, {
      name: "Room",
      invoiceLocales: ["es"],
    });
    nodeId = await seedNode(db);
    ({ deviceId } = await seedDevice(db));
  });

  async function party(): Promise<string> {
    return inTx(async (tx) => {
      const [row] = await tx
        .insert(parties)
        .values({ openedBy: OPERATOR })
        .returning({ id: parties.id });
      return row!.id;
    });
  }

  async function group(
    values: Partial<typeof orderGroups.$inferInsert> & { partyId: string },
  ): Promise<string> {
    return inTx(async (tx) => {
      const [row] = await tx
        .insert(orderGroups)
        .values({ position: 1, state: "held", submittedBy: OPERATOR, ...values })
        .returning({ id: orderGroups.id });
      return row!.id;
    });
  }

  async function bill(partyId: string): Promise<string> {
    orderSeq += 1;
    return inTx(async (tx) => {
      const row = await seedWorkingOrder(tx, {
        ...DASHBOARD,
        nodeId,
        orderNumber: orderSeq,
        partyId,
      });
      return row.id;
    });
  }

  async function lineIn(workingOrderId: string, lineNo: number, groupId: string): Promise<void> {
    await inTx(async (tx) => {
      await tx.insert(workingOrderLines).values({
        workingOrderId,
        lineNo,
        name: "Steak",
        descriptions: { es: "Solomillo" },
        quantity: 1000,
        unitPriceGross: 2200,
        lineTotal: 2200,
        groupId,
      });
    });
  }

  it.each(["submittedBy", "firedBy"] as const)(
    "requires a person for order group %s and restricts deleting them",
    async (column) => {
      const partyId = await party();
      const values = { partyId, state: "fired", firedAt: new Date().toISOString() } as const;
      const error = await captureError(() => group({ ...values, [column]: MISSING }));
      expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);

      const personId = await seedPerson(suite.db, { displayName: `Order group ${column}` });
      await group({ ...values, [column]: personId });
      const deletion = await captureError(() =>
        inTx((tx) => tx.delete(persons).where(eq(persons.id, personId))),
      );
      expect(restrictRefused(deletion)).toBe(true);
    },
  );

  it("refuses a fired group with no fired time, and accepts one that has it", async () => {
    const partyId = await party();
    const error = await captureError(() => group({ partyId, state: "fired" }));
    expect(checkFailed(error, "order_groups_fired_at_ck")).toBe(true);
    const id = await group({ partyId, state: "fired", firedAt: new Date().toISOString() });
    const [row] = await inTx((tx) => tx.select().from(orderGroups).where(eq(orderGroups.id, id)));
    expect(row).toMatchObject({ state: "fired", firedBy: null, remindAt: null });
  });

  it("records no HOLD-ticket time on a new group, and keeps one written to a held or fired group", async () => {
    const partyId = await party();
    const held = await group({ partyId });
    const printedAt = new Date().toISOString();
    const [fresh] = await inTx((tx) =>
      tx.select().from(orderGroups).where(eq(orderGroups.id, held)),
    );
    expect(fresh!.holdPrintedAt).toBeNull();
    await inTx(async (tx) => {
      await tx
        .update(orderGroups)
        .set({ holdPrintedAt: printedAt })
        .where(eq(orderGroups.id, held));
    });
    const fired = await group({
      partyId,
      state: "fired",
      firedAt: new Date().toISOString(),
      holdPrintedAt: printedAt,
    });
    // Raw SQL, so the stored column is read by its own name rather than through the declaration.
    const { rows } = suite.db.execute(
      sql`select id, hold_printed_at from order_groups where party_id = ${partyId}`,
    );
    expect(new Map(rows.map((row) => [row.id, row.hold_printed_at]))).toEqual(
      new Map([
        [held, printedAt],
        [fired, printedAt],
      ]),
    );
  });

  it("A773 phases: a new group is a new order", async () => {
    const partyId = await party();
    const id = await group({ partyId });
    const [row] = await inTx((tx) => tx.select().from(orderGroups).where(eq(orderGroups.id, id)));
    expect(row!.requestKind).toBe("new_order");
  });

  it("refuses a held group with a fired time, and accepts one without", async () => {
    const partyId = await party();
    const error = await captureError(() =>
      group({ partyId, state: "held", firedAt: new Date().toISOString() }),
    );
    expect(checkFailed(error, "order_groups_fired_at_ck")).toBe(true);
    await group({ partyId, state: "held" });
  });

  it("refuses a state outside the vocabulary, and accepts removed", async () => {
    const partyId = await party();
    const id = await group({ partyId });
    const error = await captureError(() =>
      inTx(async (tx) => {
        await tx.execute(sql`update order_groups set state = 'paused' where id = ${id}`);
      }),
    );
    expect(checkFailed(error, "order_groups_state_ck")).toBe(true);
    await inTx(async (tx) => {
      await tx.execute(sql`update order_groups set state = 'removed' where id = ${id}`);
    });
  });

  it("refuses an event kind outside the vocabulary, and accepts a known one", async () => {
    const partyId = await party();
    const groupId = await group({ partyId });
    const event = { partyId, groupId, actorId: OPERATOR, detail: {} };
    const error = await captureError(() =>
      inTx(async (tx) => {
        await tx.execute(sql`
          insert into order_events (id, party_id, group_id, kind, actor_id, detail, at)
          values (${MISSING}, ${partyId}, ${groupId}, 'cancelled', ${OPERATOR}, '{}',
            ${new Date().toISOString()})
        `);
      }),
    );
    expect(checkFailed(error, "order_events_kind_ck")).toBe(true);
    await inTx((tx) => tx.insert(orderEvents).values({ ...event, kind: "group.submitted" }));
  });

  it("refuses a group naming no party, and accepts one naming a party", async () => {
    const error = await captureError(() => group({ partyId: MISSING }));
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
    await group({ partyId: await party() });
  });

  it("refuses an event naming no party, and accepts one naming a party", async () => {
    const partyId = await party();
    const groupId = await group({ partyId });
    const event = { groupId, kind: "group.submitted" as const, actorId: OPERATOR, detail: {} };
    const error = await captureError(() =>
      inTx((tx) => tx.insert(orderEvents).values({ ...event, partyId: MISSING })),
    );
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
    await inTx((tx) => tx.insert(orderEvents).values({ ...event, partyId }));
  });

  it("refuses an event naming no group, and accepts one naming a group or none", async () => {
    const partyId = await party();
    const event = { partyId, kind: "group.reordered" as const, actorId: OPERATOR, detail: {} };
    const error = await captureError(() =>
      inTx((tx) => tx.insert(orderEvents).values({ ...event, groupId: MISSING })),
    );
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
    const groupId = await group({ partyId });
    await inTx((tx) => tx.insert(orderEvents).values({ ...event, groupId }));
    await inTx((tx) => tx.insert(orderEvents).values({ ...event, groupId: null }));
  });

  it("refuses a line naming no group, and accepts one naming a group", async () => {
    const partyId = await party();
    const workingOrderId = await bill(partyId);
    const error = await captureError(() => lineIn(workingOrderId, 1, MISSING));
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
    const groupId = await group({ partyId });
    await lineIn(workingOrderId, 1, groupId);
    const rows = await inTx((tx) =>
      tx
        .select({ groupId: workingOrderLines.groupId })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, workingOrderId)),
    );
    expect(rows).toEqual([{ groupId }]);
  });

  it("accepts a group fired by a device, and refuses one naming both a person and a device", async () => {
    const partyId = await party();
    const firedAt = new Date().toISOString();
    const id = await group({ partyId, state: "fired", firedAt, firedByDeviceId: deviceId });
    const [row] = await inTx((tx) => tx.select().from(orderGroups).where(eq(orderGroups.id, id)));
    expect(row).toMatchObject({ firedBy: null, firedByDeviceId: deviceId });
    const error = await captureError(() =>
      group({ partyId, state: "fired", firedAt, firedBy: OPERATOR, firedByDeviceId: deviceId }),
    );
    expect(checkFailed(error, "order_groups_firer_ck")).toBe(true);
  });

  it("refuses a group fired by a device that does not exist", async () => {
    const partyId = await party();
    const error = await captureError(() =>
      group({
        partyId,
        state: "fired",
        firedAt: new Date().toISOString(),
        firedByDeviceId: MISSING,
      }),
    );
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
  });

  it("requires either a named submitter or an explicit customer", async () => {
    const partyId = await party();
    await group({ partyId, submittedBy: null, submittedByCustomer: true });
    for (const submittedBy of [null, OPERATOR]) {
      const error = await captureError(() =>
        group({ partyId, submittedBy, submittedByCustomer: submittedBy !== null }),
      );
      expect(checkFailed(error, "order_groups_submitter_ck")).toBe(true);
    }
  });

  it("accepts a customer alone for submitting, joining or removing a group, never for releasing it", async () => {
    const partyId = await party();
    const customer = { partyId, detail: { source: "customer" } };
    for (const kind of ["group.submitted", "group.joined", "group.removed"] as const) {
      await inTx((tx) => tx.insert(orderEvents).values({ ...customer, kind }));
    }
    for (const event of [
      { partyId, kind: "group.submitted", detail: {} },
      { ...customer, kind: "group.submitted", actorId: OPERATOR },
      { ...customer, kind: "group.joined", actorDeviceId: deviceId },
      { ...customer, kind: "group.removed", actorId: OPERATOR },
      { ...customer, kind: "group.fired" },
    ] as const) {
      const error = await captureError(() => inTx((tx) => tx.insert(orderEvents).values(event)));
      expect(checkFailed(error, "order_events_group_ck")).toBe(true);
    }
  });

  it("accepts an event by a device alone, and refuses one by both or by neither", async () => {
    const partyId = await party();
    const event = { partyId, kind: "group.fired" as const, detail: {} };
    await inTx((tx) =>
      tx.insert(orderEvents).values({ ...event, actorId: null, actorDeviceId: deviceId }),
    );
    const rows = await inTx((tx) =>
      tx
        .select({
          actorId: orderEvents.actorId,
          actorDeviceId: orderEvents.actorDeviceId,
        })
        .from(orderEvents)
        .where(eq(orderEvents.partyId, partyId)),
    );
    expect(rows).toEqual([{ actorId: null, actorDeviceId: deviceId }]);
    const both = await captureError(() =>
      inTx((tx) =>
        tx.insert(orderEvents).values({ ...event, actorId: OPERATOR, actorDeviceId: deviceId }),
      ),
    );
    expect(checkFailed(both, "order_events_group_ck")).toBe(true);
    const neither = await captureError(() =>
      inTx((tx) => tx.insert(orderEvents).values({ ...event, actorId: null, actorDeviceId: null })),
    );
    expect(checkFailed(neither, "order_events_group_ck")).toBe(true);
  });

  it("refuses an event by a device that does not exist", async () => {
    const partyId = await party();
    const error = await captureError(() =>
      inTx((tx) =>
        tx.insert(orderEvents).values({
          partyId,
          kind: "group.fired",
          detail: {},
          actorId: null,
          actorDeviceId: MISSING,
        }),
      ),
    );
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
  });

  it("keeps a group's number origin when its current party changes, including duplicate numbers", async () => {
    const origin = await party();
    const destination = await party();
    const original = await group({ partyId: origin, displayNumber: 1, numberPartyId: origin });
    const other = await group({
      partyId: destination,
      displayNumber: 1,
      numberPartyId: destination,
    });
    await inTx((tx) =>
      tx.update(orderGroups).set({ partyId: destination }).where(eq(orderGroups.id, original)),
    );
    const { rows } = suite.db.execute(sql`
      select id, display_number, number_party_id from order_groups where party_id = ${destination}
    `);
    expect(new Map(rows.map((row) => [row.id, [row.display_number, row.number_party_id]]))).toEqual(
      new Map([
        [original, [1, origin]],
        [other, [1, destination]],
      ]),
    );
  });

  it("refuses a number origin that names no party", async () => {
    const partyId = await party();
    const error = await captureError(() =>
      group({ partyId, displayNumber: 1, numberPartyId: MISSING }),
    );
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
    const id = await group({ partyId, displayNumber: 1, numberPartyId: partyId });
    const [stored] = await inTx((tx) =>
      tx.select().from(orderGroups).where(eq(orderGroups.id, id)),
    );
    expect(stored).toMatchObject({ displayNumber: 1, numberPartyId: partyId });
  });

  it("leaves pre-live unnumbered rows explicitly unbound for application refusal", async () => {
    const id = await group({ partyId: await party() });
    const [stored] = await inTx((tx) =>
      tx.select().from(orderGroups).where(eq(orderGroups.id, id)),
    );
    expect(stored).toMatchObject({ displayNumber: 0, numberPartyId: null });
  });
});
