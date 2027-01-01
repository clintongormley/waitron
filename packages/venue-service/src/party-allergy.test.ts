import { randomUUID } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  insertInChunks,
  CORE_MIGRATIONS,
  parties,
  orderDrafts,
  orderDraftLines,
  workingOrderLines,
  workingOrders,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedMenuItem, seedPerson, seedVenue, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import * as allergy from "./index.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
});
const actor = randomUUID();
const tx = <T>(fn: (t: Transaction) => Promise<T>) => withTransaction(suite.db, fn);
let partyId: string;
beforeEach(async () => {
  await seedVenue(suite.db, {
    name: "Dining room",
    invoiceLocales: ["en"],
    timeZone: "UTC",
  });
  await seedPerson(suite.db, { id: actor });
  const [party] = await suite.db.insert(parties).values({ openedBy: actor }).returning();
  partyId = party!.id;
});
const guest = {
  who: "Seat three",
  allergens: { gluten: { kinds: ["wheat"] } },
  note: "Coeliac, severe",
};
function read(id = partyId) {
  return tx((t) => allergy.readPartyAllergy(t, id));
}
function save(input: unknown, revision = 0, id = partyId) {
  return tx((t) => allergy.savePartyAllergy(t, id, revision, input, actor));
}

const customer = { source: "customer", deviceId: null } as const;

it("a phone saying none leaves a waiter's allergy warning without guest details in place", async () => {
  const warning = await save({ answer: "allergies", guests: [] });
  await tx((t) => allergy.writePartyAllergy(t, partyId, { answer: "none", guests: [] }, customer));
  expect(await read()).toEqual(warning);
});

it("keeps earlier guests when another phone answers and lets staff correct the list", async () => {
  const add = (input: unknown) => tx((t) => allergy.writePartyAllergy(t, partyId, input, customer));
  await add({ answer: "allergies", guests: [guest] });
  const first = await read();
  const second = { who: "Seat four", allergens: { milk: {} } };
  await add({ answer: "allergies", guests: [second] });
  await add({ answer: "none", guests: [] });
  expect(await read()).toMatchObject({
    answer: "allergies",
    changedBy: null,
    revision: 0,
    guests: [
      { ...guest, id: first.guests[0]!.id, position: 0 },
      { ...second, position: 1 },
    ],
  });
  expect(await save({ answer: "none", guests: [] })).toMatchObject({
    changedBy: actor,
    guests: [],
  });
});

it("keeps the customer's no-allergies answer when a bill moves to the counter", async () => {
  await tx((t) => allergy.writePartyAllergy(t, partyId, { answer: "none", guests: [] }, customer));
  const bill = await seedWorkingOrder(suite.db, { partyId, source: "dashboard" });
  expect(await toCounter(bill.id)).toMatchObject({
    allergyAnswer: "none",
    allergyAnsweredBy: null,
    allergyAnsweredByCustomer: true,
  });
});

it("keeps a counter order's own answer, and refuses one for a table's order, a paid order or an unknown one", async () => {
  const order = await seedWorkingOrder(suite.db);
  const owner = { orderId: order.id };
  const answer = (input: unknown, by: typeof customer | string = customer, id = order.id) =>
    tx((t) => allergy.writePartyAllergy(t, { orderId: id }, input, by));
  await answer({ answer: "allergies", guests: [guest] });
  await answer({ answer: "none", guests: [] });
  const answered = await tx((t) => allergy.readPartyAllergy(t, owner));
  expect(answered).toMatchObject({ answer: "allergies", changedBy: null, guests: [guest] });
  const corrected = { ...guest, id: answered.guests[0]!.id, who: "Ana" };
  await answer({ answer: "allergies", guests: [corrected] }, actor);
  const latest = await tx((t) => allergy.readPartyAllergy(t, owner));
  expect(latest).toMatchObject({ changedBy: actor, guests: [corrected] });
  expect((await read()).answer).toBeNull();
  const seated = await seedWorkingOrder(suite.db, { partyId });
  await suite.db
    .update(workingOrders)
    .set({ status: "settled", settledAt: "2026-10-05T12:00:00.000Z" })
    .where(eq(workingOrders.id, order.id));
  for (const id of [seated.id, order.id, randomUUID()])
    await expect(answer({ answer: "none", guests: [] }, actor, id)).rejects.toMatchObject({
      code: "allergy.invalid",
      params: { field: "orderId" },
    });
});

it("writes a validated replacement without advancing the caller-owned party revision", async () => {
  await tx((t) =>
    allergy.writePartyAllergy(t, partyId, { answer: "allergies", guests: [guest] }, actor),
  );
  const first = await read();
  expect(first).toMatchObject({ answer: "allergies", revision: 0, changedBy: actor });
  expect(first.guests).toHaveLength(1);
  const workingLineId = await workingLine();
  await tx((t) =>
    allergy.setAllergyLineTicks(t, partyId, [{ guestId: first.guests[0]!.id, workingLineId }]),
  );
  await tx((t) => allergy.writePartyAllergy(t, partyId, { answer: "none", guests: [] }, actor));
  expect(await read()).toMatchObject({ answer: "none", guests: [], ticks: [], revision: 0 });
  await expect(tx((t) => allergy.writePartyAllergy(t, partyId, null, actor))).rejects.toMatchObject(
    { code: "allergy.invalid", params: { field: "answer" } },
  );
  expect(await read()).toMatchObject({ answer: "none", guests: [], ticks: [], revision: 0 });
});

it("A669 reads only the requested parties with guests, including an empty selection", async () => {
  const [other] = await suite.db.insert(parties).values({ openedBy: actor }).returning();
  await save({ answer: "allergies", guests: [guest, { who: "Guest B", allergens: { milk: {} } }] });
  expect(await tx((t) => allergy.partiesWithAllergicGuests(t, []))).toEqual(new Set());
  expect(await tx((t) => allergy.partiesWithAllergicGuests(t, [other!.id]))).toEqual(new Set());
  expect(await tx((t) => allergy.partiesWithAllergicGuests(t, [partyId, other!.id]))).toEqual(
    new Set([partyId]),
  );
  await save({ answer: "none", guests: [] }, 1);
  expect(await tx((t) => allergy.partiesWithAllergicGuests(t, [partyId]))).toEqual(new Set());
});
async function draftLine(id = partyId) {
  const [draft] = await suite.db
    .insert(orderDrafts)
    .values({ partyId: id, ownerId: actor })
    .returning();
  const [line] = await suite.db
    .insert(orderDraftLines)
    .values({
      draftId: draft!.id,
      position: 0,
      menuItemId: await seedMenuItem(suite.db),
      options: [],
      extras: [],
      quantity: 1000,
    })
    .returning();
  return line!.id;
}
async function workingLine(id = partyId, parentLineId?: string) {
  const order = await seedWorkingOrder(suite.db, {
    partyId: id,
    source: "dashboard",
  });
  const [line] = await suite.db
    .insert(workingOrderLines)
    .values({
      workingOrderId: order.id,
      lineNo: 1,
      name: "Dish",
      descriptions: { en: "Dish" },
      quantity: 1000,
      unitPriceGross: 500,
      lineTotal: 500,
      parentLineId,
    })
    .returning();
  return line!.id;
}

it("sets any number of ticks in as many queries as one", async () => {
  const state = await save({ answer: "allergies", guests: [guest] });
  const guestId = state.guests[0]!.id;
  const session = (t: Transaction) =>
    (t as unknown as { session: { prepareQuery: (...args: never[]) => unknown } }).session;
  const queriesFor = (ticks: unknown[]) =>
    tx(async (t) => {
      const prepared = vi.spyOn(session(t), "prepareQuery");
      try {
        await allergy.setAllergyLineTicks(t, partyId, ticks);
        return prepared.mock.calls.length;
      } finally {
        prepared.mockRestore();
      }
    });
  const one = await queriesFor([
    { guestId, workingLineId: await workingLine() },
    { guestId, draftLineId: await draftLine() },
  ]);
  const working = [await workingLine(), await workingLine(), await workingLine()];
  const drafts = [await draftLine(), await draftLine(), await draftLine()];
  const many = await queriesFor([
    ...working.map((workingLineId) => ({ guestId, workingLineId })),
    ...drafts.map((draftLineId) => ({ guestId, draftLineId })),
  ]);
  expect(many).toBe(one);
  expect((await read()).ticks).toHaveLength(8);
});

it("starts unanswered, records the editor and time, and advances the party revision", async () => {
  expect(await read()).toEqual({
    answer: null,
    guests: [],
    ticks: [],
    changedBy: null,
    changedAt: null,
    revision: 0,
  });
  const result = await save({ answer: "allergies", guests: [guest] });
  expect(result).toMatchObject({
    answer: "allergies",
    changedBy: actor,
    revision: 1,
    guests: [{ position: 0, ...guest }],
    ticks: [],
  });
  expect(result.changedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  expect((await read()).guests[0]!.id).toBe(result.guests[0]!.id);
});

it("keeps guest ids and ticks on edit, clears them on deletion and retains an empty Allergies answer", async () => {
  const first = await save({
    answer: "allergies",
    guests: [guest, { who: "Guest B", allergens: { milk: {} } }],
  });
  const draftLineId = await draftLine();
  await tx((t) =>
    allergy.setAllergyLineTicks(t, partyId, [{ guestId: first.guests[0]!.id, draftLineId }]),
  );
  const edited = await save(
    {
      answer: "allergies",
      guests: [{ ...first.guests[0]!, who: "Window seat" }, first.guests[1]!],
    },
    1,
  );
  expect(edited.guests.map((g) => g.id)).toEqual(first.guests.map((g) => g.id));
  expect(edited.ticks).toEqual([
    { guestId: first.guests[0]!.id, draftLineId, workingLineId: null },
  ]);
  const removed = await save({ answer: "allergies", guests: [] }, 2);
  expect(removed).toMatchObject({ answer: "allergies", guests: [], ticks: [], revision: 3 });
});

it("No allergies clears every guest and both kinds of tick", async () => {
  const first = await save({ answer: "allergies", guests: [guest] });
  const draftLineId = await draftLine();
  const workingLineId = await workingLine();
  await tx((t) =>
    allergy.setAllergyLineTicks(t, partyId, [
      { guestId: first.guests[0]!.id, draftLineId },
      { guestId: first.guests[0]!.id, workingLineId },
    ]),
  );
  expect(await save({ answer: "none", guests: [] }, 1)).toMatchObject({
    answer: "none",
    guests: [],
    ticks: [],
    revision: 2,
  });
});

it("refuses a stale save without losing guests, ticks or the winning revision", async () => {
  const first = await save({ answer: "allergies", guests: [guest] });
  const draftLineId = await draftLine();
  await tx((t) =>
    allergy.setAllergyLineTicks(t, partyId, [{ guestId: first.guests[0]!.id, draftLineId }]),
  );
  const before = await read();
  await expect(save({ answer: "none", guests: [] })).rejects.toMatchObject({
    code: "allergy.out_of_date",
    params: { revision: 1 },
  });
  expect(await read()).toEqual(before);
});

it.each([
  [null, "answer"],
  [{ answer: null, guests: [] }, "answer"],
  [{ answer: ["none"], guests: [] }, "answer"],
  [{ answer: "none", guests: [guest] }, "guests"],
  [{ answer: "allergies", guests: null }, "guests"],
  [{ answer: "allergies", guests: [{ ...guest, who: " " }] }, "guests.0.who"],
  [{ answer: "allergies", guests: [{ ...guest, who: "x".repeat(41) }] }, "guests.0.who"],
  [{ answer: "allergies", guests: [{ ...guest, allergens: {} }] }, "guests.0.allergens"],
  [{ answer: "allergies", guests: [{ ...guest, allergens: null }] }, "guests.0.allergens"],
  [{ answer: "allergies", guests: [{ ...guest, note: "x".repeat(2001) }] }, "guests.0.note"],
  [{ answer: "allergies", guests: [{ ...guest, id: randomUUID() }] }, "guests.0.id"],
])("refuses invalid allergy input %j before writing", async (input, field) => {
  await expect(save(input)).rejects.toMatchObject({ code: "allergy.invalid", params: { field } });
  expect(await read()).toMatchObject({ answer: null, guests: [], revision: 0 });
});

it("uses the menu kind validator and normalises printable guest text", async () => {
  await expect(
    save({ answer: "allergies", guests: [{ ...guest, allergens: { gluten: {} } }] }),
  ).rejects.toMatchObject({ code: "allergy.invalid", params: { field: "guests.0.allergens" } });
  await expect(
    save({
      answer: "allergies",
      guests: [{ ...guest, allergens: { nuts: { kinds: ["wheat"] } } }],
    }),
  ).rejects.toMatchObject({ code: "allergy.invalid", params: { field: "guests.0.allergens" } });
  const result = await save({
    answer: "allergies",
    guests: [{ who: ` Seat\n3 `, allergens: { milk: {} }, note: "  no\x1bmilk\nplease  " }],
  });
  expect(result.guests[0]).toMatchObject({
    who: "Seat 3",
    note: "no milk please",
    allergens: { milk: {} },
  });
});

it("reassigns and clears whole lines without duplicating them", async () => {
  const first = await save({
    answer: "allergies",
    guests: [guest, { who: "Guest B", allergens: { eggs: {} } }],
  });
  const draftLineId = await draftLine();
  await tx((t) =>
    allergy.setAllergyLineTicks(t, partyId, [{ guestId: first.guests[0]!.id, draftLineId }]),
  );
  await tx((t) =>
    allergy.setAllergyLineTicks(t, partyId, [{ guestId: first.guests[1]!.id, draftLineId }]),
  );
  expect((await read()).ticks).toEqual([
    { guestId: first.guests[1]!.id, draftLineId, workingLineId: null },
  ]);
  await tx((t) => allergy.setAllergyLineTicks(t, partyId, [{ guestId: null, draftLineId }]));
  expect((await read()).ticks).toEqual([]);
});

it("rejects another party's guest and line without changing any assignment", async () => {
  const [other] = await suite.db.insert(parties).values({ openedBy: actor }).returning();
  const a = await save({ answer: "allergies", guests: [guest] });
  const b = await save({ answer: "allergies", guests: [guest] }, 0, other!.id);
  const draftLineId = await draftLine();
  const otherLine = await draftLine(other!.id);
  await expect(
    tx((t) => allergy.setAllergyLineTicks(t, partyId, [{ guestId: b.guests[0]!.id, draftLineId }])),
  ).rejects.toMatchObject({ code: "allergy.invalid", params: { field: "ticks.0.guestId" } });
  await expect(
    tx((t) =>
      allergy.setAllergyLineTicks(t, partyId, [
        { guestId: a.guests[0]!.id, draftLineId: otherLine },
      ]),
    ),
  ).rejects.toMatchObject({ code: "allergy.invalid", params: { field: "ticks.0.line" } });
  expect((await read()).ticks).toEqual([]);
});

it("enforces one target and one guest per line at the database boundary", async () => {
  const a = await save({ answer: "allergies", guests: [guest] });
  const draftLineId = await draftLine();
  const guestId = a.guests[0]!.id;
  await expect(tx((t) => t.insert(allergy.allergyLineTicks).values({ guestId }))).rejects.toThrow(
    /allergy_line_ticks_target_ck/,
  );
  await tx((t) => t.insert(allergy.allergyLineTicks).values({ guestId, draftLineId }));
  await expect(
    tx((t) => t.insert(allergy.allergyLineTicks).values({ guestId, draftLineId })),
  ).rejects.toThrow(/UNIQUE/);
  await tx((t) => t.delete(orderDraftLines).where(eq(orderDraftLines.id, draftLineId)));
  expect((await read()).ticks).toEqual([]);
  const tables = await suite.db.execute<{ name: string }>(
    sql`select name from sqlite_master where type = 'table' and name in ('party_allergy_guests','allergy_line_ticks')`,
  );
  expect(tables.rows.map((r) => r.name).sort()).toEqual([
    "allergy_line_ticks",
    "party_allergy_guests",
  ]);
});

it("rejects an empty, malformed or unassigned confirmation", async () => {
  const state = await save({ answer: "allergies", guests: [guest] });
  const guestId = state.guests[0]!.id;
  const draftLineId = await draftLine();
  for (const tick of [
    { guestId, acceptedClashes: {} },
    { guestId, acceptedClashes: { nuts: { kinds: ["wheat"] } } },
    { guestId: null, acceptedClashes: { milk: {} } },
  ]) {
    await expect(
      tx((t) => allergy.setAllergyLineTicks(t, partyId, [{ ...tick, draftLineId }])),
    ).rejects.toMatchObject({
      code: "allergy.invalid",
      params: { field: "ticks.0.acceptedClashes" },
    });
  }
  expect((await read()).ticks).toEqual([]);
});

it("keeps a confirmation when the same allergies and kinds arrive in a different order", async () => {
  const state = await save({
    answer: "allergies",
    guests: [{ ...guest, allergens: { milk: {}, gluten: { kinds: ["rye", "wheat"] } } }],
  });
  const draftLineId = await draftLine();
  const tick = { guestId: state.guests[0]!.id, draftLineId, acceptedClashes: { milk: {} } };
  await tx((t) => allergy.setAllergyLineTicks(t, partyId, [tick]));
  await save(
    {
      answer: "allergies",
      guests: [
        { ...state.guests[0]!, allergens: { gluten: { kinds: ["wheat", "rye"] }, milk: {} } },
      ],
    },
    1,
  );
  expect((await read()).ticks).toEqual([{ ...tick, workingLineId: null }]);
});

it("moves a draft tick to its corresponding working dish and keeps unsubmitted ticks", async () => {
  const state = await save({ answer: "allergies", guests: [guest] });
  const a = await draftLine();
  const [draft] = await suite.db.select().from(orderDrafts).where(eq(orderDrafts.partyId, partyId));
  const [b] = await suite.db
    .insert(orderDraftLines)
    .values({
      draftId: draft!.id,
      position: 1,
      menuItemId: await seedMenuItem(suite.db),
      options: [],
      extras: [],
      quantity: 1000,
    })
    .returning();
  const workingLineId = await workingLine();
  await tx((t) =>
    allergy.setAllergyLineTicks(t, partyId, [
      {
        guestId: state.guests[0]!.id,
        draftLineId: a,
        acceptedClashes: { gluten: { kinds: ["rye"] } },
      },
      { guestId: state.guests[0]!.id, draftLineId: b!.id },
    ]),
  );
  await tx((t) => allergy.moveAllergyDraftTicks(t, partyId, [{ draftLineId: a, workingLineId }]));
  expect((await read()).ticks).toEqual(
    expect.arrayContaining([
      {
        guestId: state.guests[0]!.id,
        draftLineId: null,
        workingLineId,
        acceptedClashes: { gluten: { kinds: ["rye"] } },
      },
      { guestId: state.guests[0]!.id, draftLineId: b!.id, workingLineId: null },
    ]),
  );
  await tx((t) => t.delete(orderDraftLines).where(eq(orderDraftLines.id, a)));
  expect((await read()).ticks).toHaveLength(2);
});

it("credits the waiter with the combined list from two guest answers", async () => {
  const [other] = await suite.db.insert(parties).values({ openedBy: actor }).returning();
  const answer = { answer: "allergies", guests: [guest] };
  await tx(async (t) => {
    await allergy.writePartyAllergy(t, partyId, answer, customer);
    await allergy.writePartyAllergy(t, other!.id, answer, customer);
    await allergy.mergePartyAllergies(t, other!.id, partyId, actor);
  });
  expect(await read()).toMatchObject({ changedBy: actor, guests: [guest, guest] });
  expect((await read(other!.id)).answer).toBeNull();
});

it("merges guests with identical Who labels without losing ids or ticks", async () => {
  const [other] = await suite.db.insert(parties).values({ openedBy: actor }).returning();
  const a = await save({ answer: "allergies", guests: [guest] });
  const b = await save(
    { answer: "allergies", guests: [{ ...guest, allergens: { milk: {} } }] },
    0,
    other!.id,
  );
  const draftLineId = await draftLine(other!.id);
  await tx((t) =>
    allergy.setAllergyLineTicks(t, other!.id, [{ guestId: b.guests[0]!.id, draftLineId }]),
  );
  await tx((t) => allergy.mergePartyAllergies(t, other!.id, partyId, actor));
  const result = await read();
  expect(result.guests.map((g) => [g.id, g.position, g.allergens])).toEqual([
    [a.guests[0]!.id, 0, { gluten: { kinds: ["wheat"] } }],
    [b.guests[0]!.id, 1, { milk: {} }],
  ]);
  expect(result.ticks).toEqual([{ guestId: b.guests[0]!.id, draftLineId, workingLineId: null }]);
  expect(await read(other!.id)).toMatchObject({ answer: null, guests: [], ticks: [] });
});

it.each([null, "none", "allergies"] as const)(
  "joining an unanswered party retains Allergies and otherwise asks again (%s)",
  async (answer) => {
    const [other] = await suite.db.insert(parties).values({ openedBy: actor }).returning();
    if (answer !== null) await save({ answer, guests: answer === "none" ? [] : [guest] });
    await tx((t) => allergy.mergePartyAllergies(t, other!.id, partyId, actor));
    expect((await read()).answer).toBe(answer === "allergies" ? "allergies" : null);
  },
);

it("split copies every guest, moving only the leaving bill's ticks to new ids", async () => {
  const [other] = await suite.db.insert(parties).values({ openedBy: actor }).returning();
  const state = await save({
    answer: "allergies",
    guests: [guest, { who: "Guest B", allergens: { eggs: {} } }],
  });
  const staying = await workingLine();
  const leaving = await workingLine();
  const [line] = await suite.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.id, leaving));
  await tx((t) =>
    allergy.setAllergyLineTicks(t, partyId, [
      { guestId: state.guests[0]!.id, workingLineId: staying },
      { guestId: state.guests[1]!.id, workingLineId: leaving },
    ]),
  );
  await tx((t) =>
    allergy.splitPartyAllergies(t, partyId, other!.id, [line!.workingOrderId], actor),
  );
  const source = await read();
  const target = await read(other!.id);
  expect(source.guests).toEqual(state.guests);
  expect(source.ticks).toEqual([
    { guestId: state.guests[0]!.id, draftLineId: null, workingLineId: staying },
  ]);
  expect(target.guests.map((g) => [g.who, g.allergens])).toEqual([
    ["Seat three", { gluten: { kinds: ["wheat"] } }],
    ["Guest B", { eggs: {} }],
  ]);
  expect(target.guests.every((g) => !state.guests.some((old) => old.id === g.id))).toBe(true);
  expect(target.ticks).toEqual([
    { guestId: target.guests[1]!.id, draftLineId: null, workingLineId: leaving },
  ]);
});

async function billOfLine(lineId: string) {
  const [line] = await suite.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.id, lineId));
  return line!.workingOrderId;
}

it("A803 split: guests are copied once and the ticks of every listed bill move to the copies", async () => {
  const [other] = await suite.db.insert(parties).values({ openedBy: actor }).returning();
  const state = await save({
    answer: "allergies",
    guests: [guest, { who: "Guest B", allergens: { eggs: {} } }],
  });
  const g = state.guests[0]!.id;
  const onBill1 = await workingLine();
  const onBill2 = await workingLine();
  const onBill3 = await workingLine();
  const bill1 = await billOfLine(onBill1);
  const bill2 = await billOfLine(onBill2);
  const draftOnBill2 = await draftLine();
  const [draftRow] = await suite.db
    .select()
    .from(orderDraftLines)
    .where(eq(orderDraftLines.id, draftOnBill2));
  await suite.db
    .update(orderDrafts)
    .set({ billId: bill2 })
    .where(eq(orderDrafts.id, draftRow!.draftId));
  await tx((t) =>
    allergy.setAllergyLineTicks(t, partyId, [
      { guestId: g, workingLineId: onBill1 },
      { guestId: g, workingLineId: onBill2 },
      { guestId: g, workingLineId: onBill3 },
      { guestId: g, draftLineId: draftOnBill2 },
    ]),
  );

  await tx((t) => allergy.splitPartyAllergies(t, partyId, other!.id, [bill1, bill2], actor));

  const source = await read();
  const target = await read(other!.id);
  expect(source.guests).toEqual(state.guests);
  expect(target.guests.map((row) => row.who)).toEqual(["Seat three", "Guest B"]);
  const copy = target.guests[0]!.id;
  expect(copy).not.toBe(g);
  const byLine = (a: { workingLineId: string | null }, b: { workingLineId: string | null }) =>
    (a.workingLineId ?? "").localeCompare(b.workingLineId ?? "");
  expect([...target.ticks].sort(byLine)).toEqual(
    [
      { guestId: copy, draftLineId: null, workingLineId: onBill1 },
      { guestId: copy, draftLineId: null, workingLineId: onBill2 },
      { guestId: copy, draftLineId: draftOnBill2, workingLineId: null },
    ].sort(byLine),
  );
  expect(source.ticks).toEqual([{ guestId: g, draftLineId: null, workingLineId: onBill3 }]);
});

it("A803 split: no answer at the source copies nothing, whatever bills are named", async () => {
  const [other] = await suite.db.insert(parties).values({ openedBy: actor }).returning();
  const bill1 = await billOfLine(await workingLine());

  await tx((t) => allergy.splitPartyAllergies(t, partyId, other!.id, [bill1], actor));

  const target = await read(other!.id);
  expect(target.answer).toBeNull();
  expect(target.guests).toEqual([]);
  expect(target.ticks).toEqual([]);
});

it.each([-1, 0.5, NaN, Infinity])(
  "refuses invalid revision %s without creating an answer",
  async (revision) => {
    await expect(save({ answer: "none", guests: [] }, revision)).rejects.toMatchObject({
      code: "allergy.invalid",
      params: { field: "revision" },
    });
    expect((await read()).answer).toBeNull();
  },
);

it("refuses missing and closed parties and duplicate guest ids", async () => {
  await expect(read(randomUUID())).rejects.toMatchObject({
    code: "allergy.invalid",
    params: { field: "partyId" },
  });
  await expect(save({ answer: "none", guests: [] }, 0, randomUUID())).rejects.toMatchObject({
    code: "allergy.invalid",
    params: { field: "partyId" },
  });
  const state = await save({ answer: "allergies", guests: [guest] });
  await expect(
    save({ answer: "allergies", guests: [state.guests[0], state.guests[0]] }, 1),
  ).rejects.toMatchObject({ code: "allergy.invalid", params: { field: "guests.1.id" } });
  await tx((t) =>
    t
      .update(parties)
      .set({ state: "closed", closedAt: new Date().toISOString(), closedBy: actor })
      .where(eq(parties.id, partyId)),
  );
  await expect(save({ answer: "none", guests: [] }, 1)).rejects.toMatchObject({
    code: "allergy.invalid",
    params: { field: "partyId" },
  });
  expect((await read()).guests).toEqual(state.guests);
});

it.each([
  [{ answer: "allergies", guests: [null] }, "guests.0.who"],
  [{ answer: "allergies", guests: [{ ...guest, who: 7 }] }, "guests.0.who"],
  [{ answer: "allergies", guests: [{ ...guest, note: [] }] }, "guests.0.note"],
  [{ answer: "allergies", guests: [{ ...guest, id: null }] }, "guests.0.id"],
])("rejects malformed guest fields %j", async (input, field) => {
  await expect(save(input)).rejects.toMatchObject({ code: "allergy.invalid", params: { field } });
  expect((await read()).guests).toEqual([]);
});

it.each([
  [null, "ticks"],
  [[], null],
  [[null], "ticks.0.line"],
  [[{}], "ticks.0.line"],
  [[{ draftLineId: "bad", guestId: null }], "ticks.0.line"],
  [[{ draftLineId: randomUUID(), workingLineId: randomUUID(), guestId: null }], "ticks.0.line"],
  [[{ workingLineId: randomUUID(), guestId: null }], "ticks.0.line"],
])("validates assignment shapes %j before touching lines", async (input, field) => {
  if (field === null) await tx((t) => allergy.setAllergyLineTicks(t, partyId, input));
  else
    await expect(tx((t) => allergy.setAllergyLineTicks(t, partyId, input))).rejects.toMatchObject({
      code: "allergy.invalid",
      params: { field },
    });
  expect((await read()).ticks).toEqual([]);
});

it("refuses the first bad entry in order, whether its line is missing or it is malformed", async () => {
  const state = await save({ answer: "allergies", guests: [guest] });
  const guestId = state.guests[0]!.id;
  const missing = { guestId, workingLineId: randomUUID() };
  const malformed = { guestId, draftLineId: "bad" };
  const fine = { guestId, workingLineId: await workingLine() };
  for (const [ticks, field] of [
    [[fine, missing, malformed], "ticks.1.line"],
    [[fine, malformed, missing], "ticks.1.line"],
    [[missing, { guestId: randomUUID(), workingLineId: fine.workingLineId }], "ticks.0.line"],
    [[{ guestId: randomUUID(), workingLineId: fine.workingLineId }, missing], "ticks.0.guestId"],
  ] as const)
    await expect(
      tx((t) => allergy.setAllergyLineTicks(t, partyId, [...ticks])),
      JSON.stringify(ticks),
    ).rejects.toMatchObject({ code: "allergy.invalid", params: { field } });
  expect((await read()).ticks).toEqual([]);
});

it("rejects duplicate line ids and extras children while keeping existing assignments", async () => {
  const state = await save({ answer: "allergies", guests: [guest] });
  const workingLineId = await workingLine();
  const [parent] = await suite.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.id, workingLineId));
  const [extra] = await suite.db
    .insert(workingOrderLines)
    .values({
      workingOrderId: parent!.workingOrderId,
      lineNo: 2,
      parentLineId: workingLineId,
      name: "Sauce",
      descriptions: { en: "Sauce" },
      quantity: 1000,
      unitPriceGross: 100,
      lineTotal: 100,
    })
    .returning();
  const tick = { guestId: state.guests[0]!.id, workingLineId };
  await tx((t) => allergy.setAllergyLineTicks(t, partyId, [tick]));
  const before = (await read()).ticks;
  await expect(
    tx((t) => allergy.setAllergyLineTicks(t, partyId, [tick, tick])),
  ).rejects.toMatchObject({ code: "allergy.invalid", params: { field: "ticks.1.line" } });
  await expect(
    tx((t) => allergy.setAllergyLineTicks(t, partyId, [{ ...tick, workingLineId: extra!.id }])),
  ).rejects.toMatchObject({ code: "allergy.invalid", params: { field: "ticks.0.line" } });
  expect((await read()).ticks).toEqual(before);
  await tx((t) => allergy.setAllergyLineTicks(t, partyId, [{ guestId: null, workingLineId }]));
  expect((await read()).ticks).toEqual([]);
});

it.each([
  ["none", null, null],
  ["none", "allergies", "allergies"],
  ["allergies", "none", "allergies"],
] as const)("merges source %s into target %s as %s", async (from, into, expected) => {
  const [other] = await suite.db.insert(parties).values({ openedBy: actor }).returning();
  await save({ answer: from, guests: from === "none" ? [] : [guest] }, 0, other!.id);
  if (into !== null) await save({ answer: into, guests: into === "none" ? [] : [guest] });
  await tx((t) => allergy.mergePartyAllergies(t, other!.id, partyId, actor));
  expect((await read()).answer).toBe(expected);
  expect((await read(other!.id)).guests).toEqual([]);
});

it.each([null, "none", "allergies"] as const)(
  "copies a split's %s answer without a bill and a self-merge changes nothing",
  async (answer) => {
    const [other] = await suite.db.insert(parties).values({ openedBy: actor }).returning();
    if (answer !== null) await save({ answer, guests: answer === "none" ? [] : [guest] });
    const before = await read();
    await tx((t) => allergy.mergePartyAllergies(t, partyId, partyId, actor));
    expect(await read()).toEqual(before);
    await tx((t) => allergy.splitPartyAllergies(t, partyId, other!.id, [], actor));
    expect((await read(other!.id)).answer).toBe(answer);
    expect((await read(other!.id)).ticks).toEqual([]);
  },
);

it("accepts a working dish from a party merged into this party, while keeping unrelated parties out", async () => {
  const [source] = await suite.db.insert(parties).values({ openedBy: actor }).returning();
  const state = await save({ answer: "allergies", guests: [guest] });
  const workingLineId = await workingLine(source!.id);
  await tx((t) =>
    t
      .update(parties)
      .set({
        state: "closed",
        closedAt: new Date().toISOString(),
        closedBy: actor,
        mergedIntoPartyId: partyId,
      })
      .where(eq(parties.id, source!.id)),
  );
  await tx((t) =>
    allergy.setAllergyLineTicks(t, partyId, [{ guestId: state.guests[0]!.id, workingLineId }]),
  );
  expect((await read()).ticks).toEqual([
    { guestId: state.guests[0]!.id, draftLineId: null, workingLineId },
  ]);
});

it("refuses dish assignments once the party is closed", async () => {
  const state = await save({ answer: "allergies", guests: [guest] });
  const draftLineId = await draftLine();
  await tx((t) =>
    t
      .update(parties)
      .set({ state: "closed", closedAt: new Date().toISOString(), closedBy: actor })
      .where(eq(parties.id, partyId)),
  );
  await expect(
    tx((t) =>
      allergy.setAllergyLineTicks(t, partyId, [{ guestId: state.guests[0]!.id, draftLineId }]),
    ),
  ).rejects.toMatchObject({ code: "allergy.invalid", params: { field: "partyId" } });
  expect((await read()).ticks).toEqual([]);
});

it("identifies the guest whose allergen declaration is invalid", async () => {
  await expect(
    save({
      answer: "allergies",
      guests: [guest, { who: "Second guest", allergens: { bogus: {} } }],
    }),
  ).rejects.toMatchObject({ code: "allergy.invalid", params: { field: "guests.1.allergens" } });
  expect((await read()).guests).toEqual([]);
});

it.each([
  [null, null, null, 0],
  [null, "none", null, 0],
  ["none", null, null, 0],
  ["none", "none", "none", 0],
  [null, "allergies", "allergies", 1],
  ["allergies", null, "allergies", 1],
  ["none", "allergies", "allergies", 1],
  ["allergies", "none", "allergies", 1],
  ["allergies", "allergies", "allergies", 2],
] as const)(
  "owner merge answer: source %s, target %s gives %s with %s guests",
  async (from, into, expected, count) => {
    const [source] = await suite.db.insert(parties).values({ openedBy: actor }).returning();
    if (from !== null)
      await save({ answer: from, guests: from === "allergies" ? [guest] : [] }, 0, source!.id);
    if (into !== null) await save({ answer: into, guests: into === "allergies" ? [guest] : [] });
    await tx((t) => allergy.mergePartyAllergies(t, source!.id, partyId, actor));
    const result = await read();
    expect(result.answer).toBe(expected);
    expect(result.guests).toHaveLength(count);
    expect((await read(source!.id)).guests).toEqual([]);
  },
);

it("moving a bill copies guests without replacing the destination and moves only its working and open draft ticks", async () => {
  const [other] = await suite.db.insert(parties).values({ openedBy: actor }).returning();
  const source = await save({ answer: "allergies", guests: [guest] });
  const target = await save(
    { answer: "allergies", guests: [{ who: "Already here", allergens: { milk: {} } }] },
    0,
    other!.id,
  );
  await suite.db
    .update(allergy.partyAllergyGuests)
    .set({ position: 7 })
    .where(eq(allergy.partyAllergyGuests.id, target.guests[0]!.id));
  const leaving = await workingLine();
  const staying = await workingLine();
  const targetLine = await workingLine(other!.id);
  const [line] = await suite.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.id, leaving));
  const fresh = await draftLine();
  const terminal = await draftLine();
  const elsewhere = await draftLine();
  const rows = await suite.db.select().from(orderDraftLines);
  const draftOf = (id: string) => rows.find((row) => row.id === id)!.draftId;
  await suite.db
    .update(orderDrafts)
    .set({ billId: line!.workingOrderId })
    .where(eq(orderDrafts.id, draftOf(fresh)));
  await suite.db
    .update(orderDrafts)
    .set({ billId: line!.workingOrderId, state: "discarded" })
    .where(eq(orderDrafts.id, draftOf(terminal)));
  await tx((t) =>
    allergy.setAllergyLineTicks(t, partyId, [
      { guestId: source.guests[0]!.id, workingLineId: leaving },
      { guestId: source.guests[0]!.id, workingLineId: staying },
      { guestId: source.guests[0]!.id, draftLineId: fresh },
      { guestId: source.guests[0]!.id, draftLineId: elsewhere },
    ]),
  );
  await suite.db
    .insert(allergy.allergyLineTicks)
    .values({ guestId: source.guests[0]!.id, draftLineId: terminal });
  await tx((t) =>
    allergy.setAllergyLineTicks(t, other!.id, [
      { guestId: target.guests[0]!.id, workingLineId: targetLine },
    ]),
  );
  await tx((t) =>
    allergy.VENUE_SERVICE.moveBillAllergies(t, partyId, other!.id, line!.workingOrderId, actor),
  );
  const after = await read(other!.id);
  expect(after.guests[0]).toEqual({ ...target.guests[0], position: 7 });
  expect(after.guests[1]).toEqual({
    ...source.guests[0],
    id: expect.any(String),
    partyId: other!.id,
    position: 8,
  });
  expect(after.guests.map((g) => [g.who, g.allergens])).toEqual([
    ["Already here", { milk: {} }],
    ["Seat three", { gluten: { kinds: ["wheat"] } }],
  ]);
  expect(after.ticks).toEqual(
    expect.arrayContaining([
      { guestId: target.guests[0]!.id, draftLineId: null, workingLineId: targetLine },
      { guestId: after.guests[1]!.id, draftLineId: fresh, workingLineId: null },
      { guestId: after.guests[1]!.id, draftLineId: null, workingLineId: leaving },
    ]),
  );
  expect(after.ticks).toHaveLength(3);
  expect((await read()).guests).toEqual(source.guests);
  expect((await read()).ticks).toEqual(
    expect.arrayContaining([
      { guestId: source.guests[0]!.id, draftLineId: null, workingLineId: staying },
      { guestId: source.guests[0]!.id, draftLineId: elsewhere, workingLineId: null },
      { guestId: source.guests[0]!.id, draftLineId: terminal, workingLineId: null },
    ]),
  );
  expect((await read()).ticks).toHaveLength(3);
});

it.each(["unanswered", "none", "same party"] as const)(
  "a bill move to a party already seated keeps allergy snapshots unchanged for %s",
  async (kind) => {
    const [other] = await suite.db.insert(parties).values({ openedBy: actor }).returning();
    const lineId = await workingLine();
    const [line] = await suite.db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.id, lineId));
    if (kind === "none") await save({ answer: "none", guests: [] });
    if (kind === "same party") await save({ answer: "allergies", guests: [guest] });
    await save(
      { answer: "allergies", guests: [{ who: "Already here", allergens: { milk: {} } }] },
      0,
      other!.id,
    );
    const before = [await read(), await read(other!.id)];
    await tx((t) =>
      allergy.VENUE_SERVICE.moveBillAllergies(
        t,
        partyId,
        kind === "same party" ? partyId : other!.id,
        line!.workingOrderId,
        actor,
      ),
    );
    expect([await read(), await read(other!.id)]).toEqual(before);
  },
);

it("records the guest assignment for every dish in a 12,000-dish bill", async () => {
  await save({ answer: "allergies", guests: [guest] });
  const guestId = (await read()).guests[0]!.id;
  const first = await workingLine();
  const [template] = await suite.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.id, first));
  const ids = [first, ...Array.from({ length: 11999 }, () => randomUUID())];
  await tx((t) =>
    insertInChunks(
      t,
      workingOrderLines,
      ids.slice(1).map((id, i) => ({ ...template!, id, lineNo: i + 2 })),
    ),
  );
  await tx((t) =>
    allergy.setAllergyLineTicks(
      t,
      partyId,
      ids.map((workingLineId) => ({ guestId, workingLineId })),
    ),
  );
  const snapshot = await read();
  expect(snapshot.ticks).toHaveLength(12000);
  expect(new Set(snapshot.ticks.map((tick) => tick.workingLineId))).toEqual(new Set(ids));
  expect(
    snapshot.ticks.every((tick) => tick.guestId === guestId && tick.draftLineId === null),
  ).toBe(true);
});

async function toCounter(billId: string) {
  await tx((t) =>
    allergy.VENUE_SERVICE.moveBillAllergies(
      t,
      partyId,
      {
        counter: async (answer) => {
          await t
            .update(workingOrders)
            .set({ partyId: null, ...answer })
            .where(eq(workingOrders.id, billId));
        },
      },
      billId,
      actor,
    ),
  );
  const [bill] = await suite.db.select().from(workingOrders).where(eq(workingOrders.id, billId));
  return bill;
}

it("copies only the guests assigned to the Counter bill's saved and draft dishes", async () => {
  const source = await save({
    answer: "allergies",
    guests: [guest, { ...guest, who: "Other bill" }, { ...guest, who: "Draft" }],
  });
  const leaving = await workingLine();
  const staying = await workingLine();
  const [line] = await suite.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.id, leaving));
  const draft = await draftLine();
  await suite.db.update(orderDrafts).set({ billId: line!.workingOrderId });
  await tx((t) =>
    allergy.setAllergyLineTicks(t, partyId, [
      { guestId: source.guests[0]!.id, workingLineId: leaving },
      { guestId: source.guests[1]!.id, workingLineId: staying },
      { guestId: source.guests[2]!.id, draftLineId: draft },
    ]),
  );
  expect(await toCounter(line!.workingOrderId)).toMatchObject({
    allergyAnswer: "allergies",
    allergyAnsweredBy: actor,
  });
  const copies = await suite.db
    .select()
    .from(allergy.partyAllergyGuests)
    .where(eq(allergy.partyAllergyGuests.workingOrderId, line!.workingOrderId))
    .orderBy(allergy.partyAllergyGuests.position);
  expect(copies.map((g) => g.who)).toEqual(["Seat three", "Draft"]);
  expect(copies[0]).toMatchObject({ ...guest, partyId: null });
  const after = await read();
  expect(after.guests).toEqual(source.guests);
  expect(after.ticks).toEqual([
    { guestId: source.guests[1]!.id, workingLineId: staying, draftLineId: null },
  ]);
  expect(await suite.db.select().from(allergy.allergyLineTicks)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ workingLineId: leaving, guestId: copies[0]!.id }),
      expect.objectContaining({ draftLineId: draft, guestId: copies[1]!.id }),
    ]),
  );
});

it.each(["none", "allergies"] as const)(
  "moves an unassigned bill from a table that answered %s",
  async (answer) => {
    await save({ answer, guests: answer === "none" ? [] : [guest] });
    const bill = await seedWorkingOrder(suite.db, { partyId, source: "dashboard" });
    expect(await toCounter(bill.id)).toMatchObject({
      partyId: null,
      allergyAnswer: answer === "none" ? "none" : null,
    });
  },
);

it.each([null, "none", "allergies"] as const)(
  "a Counter None leaves the seated party's answer and attribution intact (%s)",
  async (answer) => {
    await save({ answer: "none", guests: [] });
    const bill = await seedWorkingOrder(suite.db, { partyId, source: "dashboard" });
    await toCounter(bill.id);
    const [other] = await suite.db.insert(parties).values({ openedBy: actor }).returning();
    if (answer !== null)
      await save({ answer, guests: answer === "none" ? [] : [guest] }, 0, other!.id);
    if (answer !== null)
      await suite.db
        .update(parties)
        .set({ allergyAnsweredAt: "2026-10-16T12:00:00.000Z" })
        .where(eq(parties.id, other!.id));
    const before = await read(other!.id);
    await tx((t) =>
      allergy.mergePartyAllergies(t, { orderId: bill.id, newParty: false }, other!.id, actor),
    );
    expect(await read(other!.id)).toEqual(before);
    expect((await tx((t) => allergy.readPartyAllergy(t, { orderId: bill.id }))).answer).toBeNull();
  },
);

it("stores a note of only spaces and line breaks as no note", async () => {
  const state = await save({ answer: "allergies", guests: [{ ...guest, note: " \n\t " }] });
  expect(state.guests[0]).toMatchObject({ who: "Seat three", note: null });
});

it("refuses to write an allergy answer for a closed party", async () => {
  await tx((t) =>
    t
      .update(parties)
      .set({ state: "closed", closedAt: new Date().toISOString(), closedBy: actor })
      .where(eq(parties.id, partyId)),
  );
  await expect(
    tx((t) =>
      allergy.writePartyAllergy(t, partyId, { answer: "allergies", guests: [guest] }, actor),
    ),
  ).rejects.toMatchObject({ code: "allergy.invalid", params: { field: "partyId" } });
  expect(await read()).toMatchObject({ answer: null, guests: [] });
});

it("moves nothing for a sent draft dish that no guest was assigned to", async () => {
  const state = await save({ answer: "allergies", guests: [guest] });
  const unticked = await draftLine();
  const ticked = await draftLine();
  const workingLineId = await workingLine();
  const otherWorkingLineId = await workingLine();
  await tx((t) =>
    allergy.setAllergyLineTicks(t, partyId, [
      { guestId: state.guests[0]!.id, draftLineId: ticked },
    ]),
  );
  await tx(async (t) => {
    const reads = vi.spyOn(t, "select");
    try {
      await allergy.moveAllergyDraftTicks(t, partyId, [
        { draftLineId: unticked, workingLineId: otherWorkingLineId },
        { draftLineId: ticked, workingLineId },
      ]);
      expect(reads).toHaveBeenCalledTimes(1);
    } finally {
      reads.mockRestore();
    }
  });
  expect((await read()).ticks).toEqual([
    { guestId: state.guests[0]!.id, draftLineId: null, workingLineId },
  ]);
});

async function lineOn(workingOrderId: string) {
  const [line] = await suite.db
    .insert(workingOrderLines)
    .values({
      workingOrderId,
      lineNo: 2,
      name: "Dish",
      descriptions: { en: "Dish" },
      quantity: 1000,
      unitPriceGross: 500,
      lineTotal: 500,
    })
    .returning();
  return line!.id;
}

async function allergicCounterBill() {
  const source = await save({ answer: "allergies", guests: [guest] });
  const leaving = await workingLine();
  const [line] = await suite.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.id, leaving));
  await tx((t) =>
    allergy.setAllergyLineTicks(t, partyId, [
      { guestId: source.guests[0]!.id, workingLineId: leaving },
    ]),
  );
  const billId = line!.workingOrderId;
  await toCounter(billId);
  return { billId, leaving };
}

it("assigns a Counter bill's own dishes to its guests and refuses another Counter bill's", async () => {
  const { billId, leaving } = await allergicCounterBill();
  const copy = (await tx((t) => allergy.readPartyAllergy(t, { orderId: billId }))).guests[0]!;
  const added = await lineOn(billId);
  await tx((t) =>
    allergy.setAllergyLineTicks(t, { orderId: billId }, [
      { guestId: copy.id, workingLineId: added },
    ]),
  );
  expect((await tx((t) => allergy.readPartyAllergy(t, { orderId: billId }))).ticks).toEqual(
    expect.arrayContaining([
      { guestId: copy.id, draftLineId: null, workingLineId: leaving },
      { guestId: copy.id, draftLineId: null, workingLineId: added },
    ]),
  );
  const otherBill = await seedWorkingOrder(suite.db, { partyId, source: "dashboard" });
  await toCounter(otherBill.id);
  const elsewhere = await lineOn(otherBill.id);
  await expect(
    tx((t) =>
      allergy.setAllergyLineTicks(t, { orderId: billId }, [
        { guestId: copy.id, workingLineId: elsewhere },
      ]),
    ),
  ).rejects.toMatchObject({ code: "allergy.invalid", params: { field: "ticks.0.line" } });
});

it("seats a Counter bill's allergic guests on the table it joins and clears the bill", async () => {
  const { billId } = await allergicCounterBill();
  const [other] = await suite.db.insert(parties).values({ openedBy: actor }).returning();
  await tx((t) =>
    allergy.mergePartyAllergies(t, { orderId: billId, newParty: false }, other!.id, actor),
  );
  const joined = await read(other!.id);
  expect(joined).toMatchObject({ answer: "allergies", changedBy: actor });
  expect(joined.guests.map((g) => g.who)).toEqual(["Seat three"]);
  expect(await tx((t) => allergy.readPartyAllergy(t, { orderId: billId }))).toMatchObject({
    answer: null,
    guests: [],
  });
});

it("gives a new table the None answer of the Counter bill that opens it", async () => {
  await save({ answer: "none", guests: [] });
  const bill = await seedWorkingOrder(suite.db, { partyId, source: "dashboard" });
  await toCounter(bill.id);
  const [other] = await suite.db.insert(parties).values({ openedBy: actor }).returning();
  await tx((t) =>
    allergy.mergePartyAllergies(t, { orderId: bill.id, newParty: true }, other!.id, actor),
  );
  expect(await read(other!.id)).toMatchObject({ answer: "none", changedBy: actor, guests: [] });
  expect((await tx((t) => allergy.readPartyAllergy(t, { orderId: bill.id }))).answer).toBeNull();
});

it("leaves a new table unanswered when the Counter bill that opens it was never asked", async () => {
  const bill = await seedWorkingOrder(suite.db, { partyId, source: "dashboard" });
  await toCounter(bill.id);
  const [other] = await suite.db.insert(parties).values({ openedBy: actor }).returning();
  await tx((t) =>
    allergy.mergePartyAllergies(t, { orderId: bill.id, newParty: true }, other!.id, actor),
  );
  expect(await read(other!.id)).toMatchObject({ answer: null, changedBy: null, guests: [] });
});
