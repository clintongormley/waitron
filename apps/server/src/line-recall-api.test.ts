import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  kitchenCourses,
  orderGroups,
  parties,
  printJobs,
  products,
  sales,
  taxpayer,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { writeProductModifiers } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillBalance } from "./bill-balance.js";
import { readBillEditState } from "./bill-editing.js";
import { kitchenTicketWords } from "./i18n/kitchen-ticket.js";
import { createCourse } from "./kitchen.js";
import { VENUE_SERVICE } from "./modules.js";
import { readDrafts } from "./order-drafts.js";
import { placeGroups } from "./order-group-submission.js";
import { printedLines } from "./testing/decode-ticket.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import { setMenuOnFullMenu } from "./testing/set-menu-bill-fixture.js";
import { send } from "./testing/bill-venue.js";
import { ticketItemsWithBill } from "./testing/ticket-items-with-bill.js";
import {
  billWith,
  inTx,
  provisionAdjustmentVenue,
  type AdjustmentVenue,
  type RoundLine,
} from "./testing/adjustment-venue.js";

let venue: AdjustmentVenue;
let daily: Awaited<ReturnType<typeof setMenuOnFullMenu>>;
const words = kitchenTicketWords("es");

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
    await inTx(venue, (tx) =>
      tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" }),
    );
    daily = await inTx(venue, (tx) =>
      setMenuOnFullMenu(tx, venue.tables.menuId, venue.productId("Peppers")),
    );
  },
});

type Bill = { partyId: string; billId: string };
type Line = typeof workingOrderLines.$inferSelect;

async function dishesOf(billId: string): Promise<Line[]> {
  const rows = await inTx(venue, (tx) =>
    tx
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(asc(workingOrderLines.lineNo)),
  );
  return rows.filter((row) => row.parentLineId === null);
}

async function order(lines: RoundLine[], release: "fire" | "hold" = "fire") {
  const placed = await billWith(venue, lines, { release });
  return { ...placed, dishes: await dishesOf(placed.billId) };
}

/** The body the till sends to recall `dishes`, read from the stored state now. */
async function bodyFor(bill: Bill, dishes: Line[], extras: unknown[] = []) {
  return inTx(venue, async (tx) => {
    const [party] = await tx.select().from(parties).where(eq(parties.id, bill.partyId));
    const [row] = await tx.select().from(workingOrders).where(eq(workingOrders.id, bill.billId));
    const contexts = await VENUE_SERVICE.listLineContexts(tx, bill.billId);
    return {
      submissionId: randomUUID(),
      lineIds: dishes.map((dish) => dish.id),
      expectedBillRevision: row!.revision,
      expectedPartyRevision: party!.revision,
      expectedEdit: await readBillEditState(tx, bill.billId),
      line: {
        menuItemId: contexts.find((line) => line.workingOrderLineId === dishes[0]!.id)!.menuItemId,
        variantId: null,
        options: [],
        extras,
        note: dishes[0]!.note,
      },
    };
  });
}

function recall(bill: Bill, body: unknown) {
  return send(
    venue.app,
    venue.cookie.staff,
    "POST",
    `/api/parties/${bill.partyId}/bills/${bill.billId}/recall`,
    body,
  );
}

/** The bill's lines, its kitchen tickets, every print job and the party's drafts. */
async function snapshot(bill: Bill) {
  return inTx(venue, async (tx) => ({
    lines: await tx
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, bill.billId))
      .orderBy(asc(workingOrderLines.lineNo)),
    tickets: await ticketItemsWithBill(tx).where(eq(workingOrderLines.workingOrderId, bill.billId)),
    jobs: await tx.select({ id: printJobs.id }).from(printJobs),
    drafts: await readDrafts(tx, bill.partyId),
  }));
}

async function newSlips(before: { id: string }[]) {
  const known = new Set(before.map(({ id }) => id));
  const jobs = await inTx(venue, (tx) => tx.select().from(printJobs));
  return jobs.filter((job) => !known.has(job.id)).map((job) => printedLines(job.payload));
}

async function expectRefused(bill: Bill, body: unknown, status: number, code: string) {
  const before = await snapshot(bill);
  const answer = await recall(bill, body);
  expect(answer, JSON.stringify(answer.json)).toMatchObject({ status, json: { code } });
  expect(await snapshot(bill)).toEqual(before);
  return answer;
}

const pizzaOlives = () => [
  { listId: venue.pizzaExtras, picks: [{ productId: venue.olivesId, quantity: 2 }] },
];

describe("POST /api/parties/:id/bills/:billId/recall", () => {
  it("answers the draft, the edit, both revisions and the recalled line", async () => {
    const bill = await order([{ name: "Burger" }]);
    const body = await bodyFor(bill, bill.dishes);

    const answer = await recall(bill, body);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const json = answer.json as {
      draft: { id: string; lines: { id: string; menuItemId: string }[] };
      edit: { draftId: string };
      revision: number;
      partyRevision: number;
      recalledLineId: string;
    };
    expect(json.draft.lines).toEqual([
      expect.objectContaining({ id: json.recalledLineId, menuItemId: body.line.menuItemId }),
    ]);
    expect(json.edit.draftId).toBe(json.draft.id);
    expect(json.revision).toBeGreaterThan(body.expectedBillRevision);
    expect(json.partyRevision).toBeGreaterThan(body.expectedPartyRevision);
    expect(await dishesOf(bill.billId)).toEqual([]);
  });

  it.each([
    ["expectedBillRevision", { expectedBillRevision: "1" }],
    ["expectedPartyRevision", { expectedPartyRevision: undefined }],
    ["line", { line: "Burger" }],
    ["lineIds", { lineIds: [] }],
    ["lineIds", { lineIds: ["burger"] }],
    ["submissionId", { submissionId: undefined }],
    ["submissionId", { submissionId: "" }],
    ["submissionId", { submissionId: 7 }],
  ])("refuses a body whose %s is malformed, naming it", async (field, change) => {
    const bill = await order([{ name: "Burger" }]);
    const answer = await expectRefused(
      bill,
      { ...(await bodyFor(bill, bill.dishes)), ...change },
      400,
      "management.request_invalid",
    );
    expect(answer.json).toMatchObject({ params: { field } });
  });

  it("answers a repeated request as it answered the first, writing nothing more", async () => {
    const bill = await order([{ name: "Burger" }]);
    const body = await bodyFor(bill, bill.dishes);
    const jobs = (await snapshot(bill)).jobs;
    const first = await recall(bill, body);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const after = await snapshot(bill);

    const again = await recall(bill, body);

    expect(again).toMatchObject({ status: 200, json: first.json });
    expect(await snapshot(bill)).toEqual(after);
    expect((await newSlips(jobs)).map((lines) => lines[0])).toEqual([`*** ${words.recalled} ***`]);
    expect(after.drafts.flatMap(({ lines }) => lines)).toHaveLength(1);
  });

  it("refuses a repeated submissionId naming another request", async () => {
    const bill = await order([{ name: "Burger" }, { name: "Steak" }]);
    const body = await bodyFor(bill, [bill.dishes[0]!]);
    expect((await recall(bill, body)).status).toBe(200);
    const other = await bodyFor(bill, [bill.dishes[1]!]);
    await expectRefused(
      bill,
      { ...other, submissionId: body.submissionId },
      409,
      "submission.id_reused",
    );
  });

  describe("refuses, writing nothing", () => {
    it("a party moved on since the till read it (one shared refusal)", async () => {
      const bill = await order([{ name: "Burger" }]);
      const body = await bodyFor(bill, bill.dishes);
      await expectRefused(
        bill,
        { ...body, expectedPartyRevision: body.expectedPartyRevision + 1 },
        409,
        "party.out_of_date",
      );
    });

    it("a line of another bill", async () => {
      const bill = await order([{ name: "Burger" }]);
      const other = await order([{ name: "Burger" }]);
      await expectRefused(
        bill,
        { ...(await bodyFor(bill, bill.dishes)), lineIds: [other.dishes[0]!.id] },
        400,
        "tab.line_not_found",
      );
    });

    it("a dish whose course was deleted, as a request naming it (400)", async () => {
      const bill = await order([{ name: "Burger" }]);
      const gone = (await inTx(venue, (tx) => createCourse(tx, { name: `Gone ${randomUUID()}` })))
        .id;
      await inTx(venue, async (tx) => {
        await tx
          .update(workingOrderLines)
          .set({ courseId: gone })
          .where(eq(workingOrderLines.id, bill.dishes[0]!.id));
        await tx.update(kitchenCourses).set({ active: false }).where(eq(kitchenCourses.id, gone));
      });
      await expectRefused(bill, await bodyFor(bill, bill.dishes), 400, "course.not_found");
    });

    it("a line naming another dish", async () => {
      const bill = await order([{ name: "Burger" }]);
      const body = await bodyFor(bill, bill.dishes);
      const answer = await expectRefused(
        bill,
        { ...body, line: { ...body.line, menuItemId: venue.item("Steak") } },
        400,
        "management.request_invalid",
      );
      expect(answer.json).toMatchObject({ params: { field: "line.menuItemId" } });
    });

    it("a custom item", async () => {
      const bill = await order([{ name: "Bottle" }]);
      await inTx(venue, (tx) =>
        tx
          .update(products)
          .set({ customItemKey: `custom-${randomUUID()}` })
          .where(eq(products.id, venue.productId("Bottle"))),
      );
      await expectRefused(bill, await bodyFor(bill, bill.dishes), 409, "line_recall.custom_item");
    });

    it("a set menu's dish", async () => {
      const bill = await order([{ name: "Croquettes" }]);
      await inTx(venue, (tx) =>
        tx
          .update(workingOrderLines)
          .set({ setMenuId: daily.menuId })
          .where(eq(workingOrderLines.id, bill.dishes[0]!.id)),
      );
      await expectRefused(bill, await bodyFor(bill, bill.dishes), 409, "line_recall.set_menu_dish");
    });

    it("a bill holding an advance payment", async () => {
      const bill = await order([{ name: "Steak" }, { name: "Salad" }]);
      const paid = await send(
        venue.app,
        venue.cookie.staff,
        "POST",
        `/api/working-orders/${bill.billId}/payments`,
        {
          submissionId: randomUUID(),
          kind: "contribution",
          amount: "5.00",
          method: "cash",
          tendered: "5.00",
          applied: "5.00",
          tip: "0.00",
          ownReceipt: true,
          expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, bill.billId)),
        },
      );
      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
      await expectRefused(
        bill,
        await bodyFor(bill, [bill.dishes[0]!]),
        409,
        "bill.payments_received",
      );
    });
  });

  it("takes a line id written in capitals as that line", async () => {
    const bill = await order([{ name: "Burger" }]);
    const body = await bodyFor(bill, bill.dishes);
    const answer = await recall(bill, {
      ...body,
      lineIds: body.lineIds.map((id) => id.toUpperCase()),
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await dishesOf(bill.billId)).toEqual([]);
  });

  it("keeps a guest's allergy assignment through recall and an unchanged Send", async () => {
    const bill = await order([{ name: "Burger" }]);
    const guestId = await inTx(venue, async (tx) => {
      await VENUE_SERVICE.writePartyAllergy(
        tx,
        bill.partyId,
        { answer: "allergies", guests: [{ who: "Window seat", allergens: { milk: {} } }] },
        venue.staffId,
      );
      const [guest] = (await VENUE_SERVICE.readPartyAllergy(tx, bill.partyId)).guests;
      await VENUE_SERVICE.setAllergyLineTicks(tx, bill.partyId, [
        { guestId: guest!.id, workingLineId: bill.dishes[0]!.id },
      ]);
      return guest!.id;
    });
    const ticks = () =>
      inTx(venue, async (tx) => (await VENUE_SERVICE.readPartyAllergy(tx, bill.partyId)).ticks);

    const recalled = await recall(bill, await bodyFor(bill, bill.dishes));
    expect(recalled.status, JSON.stringify(recalled.json)).toBe(200);
    const json = recalled.json as {
      draft: { id: string; revision: number };
      edit: unknown;
      recalledLineId: string;
    };
    expect(await ticks()).toEqual([
      { guestId, draftLineId: json.recalledLineId, workingLineId: null },
    ]);
    const [party] = await inTx(venue, (tx) =>
      tx.select().from(parties).where(eq(parties.id, bill.partyId)),
    );
    const sent = await send(
      venue.app,
      venue.cookie.staff,
      "POST",
      `/api/parties/${bill.partyId}/drafts/${json.draft.id}/submit`,
      {
        dining: "eat_in",
        submissionId: randomUUID(),
        draftRevision: json.draft.revision,
        expectedPartyRevision: party!.revision,
        expectedEdit: json.edit,
        groups: [{ lineIds: [json.recalledLineId], release: "fire" }],
      },
    );
    expect(sent.status, JSON.stringify(sent.json)).toBe(200);
    const [resent] = await dishesOf(bill.billId);
    expect(resent!.name).toBe("Burger");
    expect(await ticks()).toEqual([{ guestId, draftLineId: null, workingLineId: resent!.id }]);
  });

  it("sends a recalled dish unchanged back to the bill exactly as it was", async () => {
    const fired = await order([{ name: "Pizza", olives: 2 }, { name: "Water" }]);
    const bill = { ...fired, dishes: await dishesOf(fired.billId) };
    await inTx(venue, async (tx) => {
      const { placeGroups } = await import("./order-group-submission.js");
      await placeGroups(tx, venue.cfg, bill.partyId, {
        groups: [{ lines: [{ menuItemId: venue.item("Burger"), quantity: "1" }], release: "hold" }],
        operatorId: venue.staffId,
        billId: bill.billId,
        expectedEdit: await readBillEditState(tx, bill.billId),
      });
    });
    const shape = async () => {
      const rows = await inTx(venue, (tx) =>
        tx
          .select({
            name: workingOrderLines.name,
            unitPriceGross: workingOrderLines.unitPriceGross,
            lineTotal: workingOrderLines.lineTotal,
            productId: workingOrderLines.productId,
            quantity: workingOrderLines.quantity,
            parent: workingOrderLines.parentLineId,
            groupState: orderGroups.state,
          })
          .from(workingOrderLines)
          .leftJoin(orderGroups, eq(orderGroups.id, workingOrderLines.groupId))
          .where(eq(workingOrderLines.workingOrderId, bill.billId)),
      );
      const [row] = await inTx(venue, (tx) =>
        tx.select().from(workingOrders).where(eq(workingOrders.id, bill.billId)),
      );
      return {
        dining: row!.dining,
        total: (await inTx(venue, (tx) => readBillBalance(tx, bill.billId))).total,
        lines: rows
          .map(({ parent, ...line }) => ({ ...line, extra: parent !== null }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      };
    };
    const before = await shape();
    const jobs = (await snapshot(bill)).jobs;
    const salesBefore = await inTx(venue, (tx) => tx.select({ id: sales.id }).from(sales));
    const pizza = bill.dishes.find((dish) => dish.name === "Pizza")!;

    const recalled = await recall(bill, await bodyFor(bill, [pizza], pizzaOlives()));
    expect(recalled.status, JSON.stringify(recalled.json)).toBe(200);
    const draft = (
      recalled.json as { draft: { id: string; revision: number; lines: { id: string }[] } }
    ).draft;
    const [party] = await inTx(venue, (tx) =>
      tx.select().from(parties).where(eq(parties.id, bill.partyId)),
    );
    const sent = await send(
      venue.app,
      venue.cookie.staff,
      "POST",
      `/api/parties/${bill.partyId}/drafts/${draft.id}/submit`,
      {
        dining: "eat_in",
        submissionId: randomUUID(),
        draftRevision: draft.revision,
        expectedPartyRevision: party!.revision,
        expectedEdit: (recalled.json as { edit: unknown }).edit,
        groups: [{ lineIds: draft.lines.map(({ id }) => id), release: "fire" }],
      },
    );
    expect(sent.status, JSON.stringify(sent.json)).toBe(200);

    expect(await shape()).toEqual(before);
    const slips = await newSlips(jobs);
    expect(slips.map((lines) => lines[0])).toEqual([
      `*** ${words.recalled} ***`,
      expect.not.stringContaining(words.recalled),
    ]);
    expect(await inTx(venue, (tx) => tx.select({ id: sales.id }).from(sales))).toEqual(salesBefore);
  });

  it("leaves another bill's dish joined to the emptied held group held, in its place, and sendable", async () => {
    const bill = await billWith(venue, []);
    await inTx(venue, async (tx) =>
      placeGroups(tx, venue.cfg, bill.partyId, {
        expectedEdit: await readBillEditState(tx, bill.billId),
        groups: [
          { lines: [{ menuItemId: venue.item("Burger"), quantity: "1" }], release: "hold" },
          { lines: [{ menuItemId: venue.item("Steak"), quantity: "1" }], release: "hold" },
        ],
        operatorId: venue.staffId,
        billId: bill.billId,
      }),
    );
    const [burger, steak] = await dishesOf(bill.billId);
    const partyRevision = async () =>
      (await inTx(venue, (tx) => tx.select().from(parties).where(eq(parties.id, bill.partyId))))[0]!
        .revision;
    const opened = await send(
      venue.app,
      venue.cookie.staff,
      "POST",
      `/api/parties/${bill.partyId}/bills`,
      { expectedPartyRevision: await partyRevision() },
    );
    expect(opened.status, JSON.stringify(opened.json)).toBe(200);
    const { billId } = opened.json as { billId: string };
    const saved = await send(
      venue.app,
      venue.cookie.staff,
      "PUT",
      `/api/parties/${bill.partyId}/drafts`,
      {
        billId,
        draftId: null,
        revision: 0,
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
        lines: [
          { menuItemId: venue.item("Bread"), quantity: "1", slot: 0, joinGroupId: steak!.groupId },
        ],
      },
    );
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);

    const recalled = await recall(bill, await bodyFor(bill, [steak!]));
    expect(recalled.status, JSON.stringify(recalled.json)).toBe(200);

    const read = await send(
      venue.app,
      venue.cookie.staff,
      "GET",
      `/api/parties/${bill.partyId}/drafts`,
    );
    const draft = (
      read.json as {
        drafts: {
          id: string;
          billId: string;
          revision: number;
          lines: {
            id: string;
            slot: number;
            joinGroupId: string | null;
            afterGroupId: string | null;
          }[];
        }[];
      }
    ).drafts.find((open) => open.billId === billId)!;
    const [bread] = draft.lines;
    expect(bread).toMatchObject({ slot: 1, joinGroupId: null, afterGroupId: burger!.groupId });
    const sent = await send(
      venue.app,
      venue.cookie.staff,
      "POST",
      `/api/parties/${bill.partyId}/drafts/${draft.id}/submit`,
      {
        dining: "eat_in",
        submissionId: randomUUID(),
        draftRevision: draft.revision,
        expectedPartyRevision: await partyRevision(),
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
        groups: [{ lineIds: [bread!.id], release: "hold", afterGroupId: bread!.afterGroupId }],
      },
    );
    expect(sent.status, JSON.stringify(sent.json)).toBe(200);

    const [sentBread] = await dishesOf(billId);
    const held = await inTx(venue, (tx) =>
      tx
        .select({ id: orderGroups.id })
        .from(orderGroups)
        .where(and(eq(orderGroups.partyId, bill.partyId), eq(orderGroups.state, "held")))
        .orderBy(asc(orderGroups.position)),
    );
    expect(held.map(({ id }) => id)).toEqual([burger!.groupId, sentBread!.groupId]);
  });

  describe("New order's other lines", () => {
    async function withDraft() {
      const bill = await order([{ name: "Soup" }], "hold");
      const [held] = await inTx(venue, (tx) =>
        tx
          .select({ id: orderGroups.id })
          .from(orderGroups)
          .where(eq(orderGroups.partyId, bill.partyId)),
      );
      await inTx(venue, async (tx) => {
        await placeGroups(tx, venue.cfg, bill.partyId, {
          groups: [
            {
              lines: [
                {
                  menuItemId: venue.item("Pizza"),
                  quantity: "1",
                  extras: pizzaOlives(),
                },
              ],
              release: "fire",
            },
          ],
          operatorId: venue.staffId,
          billId: bill.billId,
          expectedEdit: await readBillEditState(tx, bill.billId),
        });
      });
      const line = (fields: Record<string, unknown>) => ({
        menuItemId: venue.item("Bread"),
        quantity: "1",
        slot: 0,
        joinGroupId: null,
        afterGroupId: null,
        ...fields,
      });
      const lines = [
        line({ joinGroupId: held!.id }),
        line({ menuItemId: venue.item("Tortilla"), slot: 1 }),
        line({
          menuItemId: daily.menuItemId,
          menuVersionId: daily.versionId,
          setMenuId: daily.menuId,
        }),
      ];
      const saved = await send(
        venue.app,
        venue.cookie.staff,
        "PUT",
        `/api/parties/${bill.partyId}/drafts`,
        {
          billId: bill.billId,
          draftId: null,
          revision: 0,
          lines,
          expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, bill.billId)),
        },
      );
      expect(saved.status, JSON.stringify(saved.json)).toBe(200);
      const kept = (saved.json as { draft: { lines: unknown[] } }).draft.lines;
      const pizzaLine = (await dishesOf(bill.billId)).find((dish) => dish.name === "Pizza")!;
      return { bill, kept, pizzaLine };
    }

    it("keeps a joined line, a new held group and a set-menu line unchanged", async () => {
      const { bill, kept, pizzaLine } = await withDraft();

      const answer = await recall(bill, await bodyFor(bill, [pizzaLine], pizzaOlives()));

      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      const json = answer.json as { draft: { lines: { id: string }[] }; recalledLineId: string };
      expect(json.draft.lines.filter(({ id }) => id !== json.recalledLineId)).toEqual(kept);
    });

    it("keeps an extra the menu no longer offers, marking the line unavailable", async () => {
      const { bill, pizzaLine } = await withDraft();
      const pizzaId = venue.productId("Pizza");
      await inTx(venue, async (tx) => {
        await writeProductModifiers(tx, pizzaId, []);
        await publishWorkingMenu(tx, venue.tables.menuId);
      });
      try {
        const answer = await recall(bill, await bodyFor(bill, [pizzaLine], pizzaOlives()));
        expect(answer.status, JSON.stringify(answer.json)).toBe(200);
        const json = answer.json as { draft: { lines: { id: string }[] }; recalledLineId: string };
        expect(json.draft.lines.find(({ id }) => id === json.recalledLineId)).toMatchObject({
          extras: pizzaOlives(),
          unavailable: true,
        });
      } finally {
        await inTx(venue, async (tx) => {
          await writeProductModifiers(tx, pizzaId, [{ kind: "extras", id: venue.pizzaExtras }]);
          await publishWorkingMenu(tx, venue.tables.menuId);
        });
      }
    });
  });
});
