import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { checkFailed } from "../constraint-target.js";
import { CORE_MIGRATIONS } from "../migrations.js";
import { FOREIGN_KEY_VIOLATION } from "../sql-state.js";
import { captureError } from "../testing/errors.js";
import { seedDevice, seedPerson, seedVenue, seedWorkingOrder } from "../testing/seed.js";
import { useVenueDb } from "../testing/venue-db.js";
import { isRefusal } from "../unique-violation.js";
import { newId } from "./columns.js";
import { persons } from "./identity/persons.js";
import { orderDrafts } from "./order-drafts.js";
import { parties } from "./parties.js";

const AT = "2026-10-27T12:00:00.000Z";
const ACTOR = "bbbbbbbb-2222-4000-8000-000000000001";
const MISSING = "bbbbbbbb-2222-4000-8000-0000000000ff";

describe("order events", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], resetPerTest: false });
  let partyId: string;
  let draftId: string;

  beforeAll(async () => {
    const db = suite.db;
    await seedVenue(db, { name: "Dining room", invoiceLocales: ["en"] });
    await seedPerson(db, { id: ACTOR });
    partyId = newId();
    draftId = newId();
    await db.insert(parties).values({ id: partyId, openedBy: ACTOR });
    const bill = await seedWorkingOrder(db, { source: "dashboard", partyId });
    await db.insert(orderDrafts).values({ id: draftId, billId: bill.id, partyId, ownerId: ACTOR });
  });

  it("requires the bill and the person releasing a booking payment", async () => {
    for (const [bill, person] of [
      [null, ACTOR],
      [newId(), null],
    ] as const) {
      const error = await captureError(() =>
        suite.db.run(sql`
        insert into order_events (id, kind, at, from_order_id, actor_id)
        values (${newId()}, 'booking.released', ${AT}, ${bill}, ${person})
      `),
      );
      expect(checkFailed(error, "order_events_release_ck")).toBe(true);
    }
  });

  it("keeps a cancelled dish's identity and refuses a dish event without that identity or order", async () => {
    const insert = (lineId: string | null, orderId: string | null) =>
      suite.db.get<{ line_id: string; detail: string }>(sql`
        insert into order_events (id, kind, at, line_id, from_order_id)
        values (${newId()}, 'dish.cancelled', ${AT}, ${lineId}, ${orderId})
        returning line_id, detail
      `);
    expect(insert("removed-dish", "removed-order")).toEqual({
      line_id: "removed-dish",
      detail: "{}",
    });
    for (const [lineId, orderId] of [
      [null, "removed-order"],
      ["removed-dish", null],
    ] as const) {
      expect(
        checkFailed(await captureError(() => insert(lineId, orderId)), "order_events_dish_ck"),
      ).toBe(true);
    }
  });

  it("keeps a reorder without a group and refuses one without a party", async () => {
    const insert = (party: string | null) =>
      suite.db.get<{ group_id: string | null }>(sql`
        insert into order_events (id, kind, at, party_id, actor_id)
        values (${newId()}, 'group.reordered', ${AT}, ${party}, ${ACTOR})
        returning group_id
      `);
    expect(insert(partyId)).toEqual({ group_id: null });
    expect(checkFailed(await captureError(() => insert(null)), "order_events_group_ck")).toBe(true);
  });

  it("lets the day close remove a group naming nobody, and do nothing else to one", async () => {
    const insert = (kind: string, source: string, actor: string | null, device: string | null) =>
      suite.db.get(sql`
        insert into order_events (id, kind, at, party_id, actor_id, actor_device_id, detail)
        values (${newId()}, ${kind}, ${AT}, ${partyId}, ${actor}, ${device},
          ${JSON.stringify({ source })})
        returning actor_id, actor_device_id
      `);
    const { deviceId } = await seedDevice(suite.db);
    expect(insert("group.removed", "business_day_close", null, null)).toEqual({
      actor_id: null,
      actor_device_id: null,
    });
    for (const [kind, source, actor, device] of [
      ["group.submitted", "business_day_close", null, null],
      ["group.fired", "business_day_close", null, null],
      ["group.removed", "business_day_close", ACTOR, null],
      ["group.removed", "business_day_close", null, deviceId],
      ["group.fired", "business_day_close", ACTOR, null],
      ["group.removed", "dashboard", null, null],
    ] as const) {
      expect(
        checkFailed(
          await captureError(() => insert(kind, source, actor, device)),
          "order_events_group_ck",
        ),
        `${kind} ${source} ${actor} ${device}`,
      ).toBe(true);
    }
  });

  it("requires a draft, actor and new owner on a draft event", async () => {
    const insert = (draft: string | null, actor: string | null, owner: string | null) =>
      suite.db.get<{ to_person: string }>(sql`
        insert into order_events (id, kind, at, draft_id, actor_id, to_person)
        values (${newId()}, 'draft.created', ${AT}, ${draft}, ${actor}, ${owner})
        returning to_person
      `);
    expect(insert(draftId, ACTOR, ACTOR)).toEqual({ to_person: ACTOR });
    for (const [draft, actor, owner] of [
      [null, ACTOR, ACTOR],
      [draftId, null, ACTOR],
      [draftId, ACTOR, null],
    ] as const) {
      const error = await captureError(() => insert(draft, actor, owner));
      expect(checkFailed(error, "order_events_draft_ck")).toBe(true);
    }
  });

  it("allows a missing person only for a day-close discard", async () => {
    const insert = (kind: string, detail: string) =>
      suite.db.get(sql`
        insert into order_events (id, kind, at, draft_id, to_person, detail)
        values (${newId()}, ${kind}, ${AT}, ${draftId}, ${ACTOR}, ${detail})
        returning actor_id
      `);
    const day = JSON.stringify({ source: "business_day_close" });
    for (const [kind, detail] of [
      ["draft.discarded", "{}"],
      ["draft.created", day],
    ] as const) {
      expect(
        checkFailed(await captureError(() => insert(kind, detail)), "order_events_draft_ck"),
      ).toBe(true);
    }
    expect(insert("draft.discarded", day)).toEqual({ actor_id: null });
  });

  it("keeps the day close's end of a bill, which names the bill and nobody", async () => {
    const day = JSON.stringify({ source: "business_day_close" });
    const insert = (order: string | null, person: string | null, detail = day) =>
      suite.db.get(sql`
        insert into order_events (id, kind, at, from_order_id, actor_id, detail)
        values (${newId()}, 'bill.closed', ${AT}, ${order}, ${person}, ${detail})
        returning from_order_id
      `);
    expect(insert("ended-order", null)).toEqual({ from_order_id: "ended-order" });
    for (const [order, person, detail] of [
      [null, null, day],
      ["ended-order", ACTOR, day],
      ["ended-order", null, "{}"],
    ] as const) {
      const error = await captureError(() => insert(order, person, detail));
      expect(checkFailed(error, "order_events_bill_ck"), `${order} ${person} ${detail}`).toBe(true);
    }
  });

  it("refuses to credit a dish event to a person who does not exist", async () => {
    const insert = (actor: string) =>
      suite.db.get<{ actor_id: string }>(sql`
        insert into order_events (id, kind, at, line_id, from_order_id, actor_id)
        values (${newId()}, 'dish.cancelled', ${AT}, 'dish', 'order', ${actor})
        returning actor_id
      `);
    expect(insert(ACTOR)).toEqual({ actor_id: ACTOR });
    expect(isRefusal(await captureError(() => insert(MISSING)), FOREIGN_KEY_VIOLATION)).toBe(true);
  });

  it("keeps the previous owner of a taken-over draft", async () => {
    const previousOwner = newId();
    await seedPerson(suite.db, { id: previousOwner, displayName: "Nora" });
    const eventId = newId();
    await suite.db.run(sql`
      insert into order_events (id, kind, at, draft_id, actor_id, from_person, to_person)
      values (${eventId}, 'draft.taken_over', ${AT}, ${draftId}, ${ACTOR}, ${previousOwner}, ${ACTOR})
    `);
    const deletePerson = (personId: string) =>
      suite.db.delete(persons).where(eq(persons.id, personId));

    const error = await captureError(() => deletePerson(previousOwner));
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
    const unreferenced = newId();
    await seedPerson(suite.db, { id: unreferenced, displayName: "Mia" });
    await deletePerson(unreferenced);
    expect(
      await suite.db.select({ id: persons.id }).from(persons).where(eq(persons.id, unreferenced)),
    ).toEqual([]);
  });
});
