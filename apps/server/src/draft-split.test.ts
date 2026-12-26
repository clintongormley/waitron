import { TORTE } from "./testing/venue-dessert.js";
import { expectClosedByButton } from "./testing/exactly-paid-fixture.js";
import { recordOrderCancelled } from "./working-order-counter.js";
import { partyAllergyGuests, allergyLineTicks } from "@waitron/db/schema/venue-service.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  billPayments,
  ticketItems,
  printJobs,
  sales,
  tenders,
  orderDraftLines,
  orderEvents,
  orderDrafts,
  parties,
  workingOrderLines,
  workingOrders,
  serviceCommands,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { offerMenuThroughZone } from "@waitron/venue-service/testing/zone-menus.js";
import { partyRevision } from "./parties.js";
import type { SplitDraftResult, BillDraftSnapshot } from "./order-drafts.js";
import { inTx, provisionBillVenue, send, type BillVenue } from "./testing/bill-venue.js";
import { createTable } from "./testing/live-table.js";
import { placeGrouped } from "./testing/adjustment-venue.js";
import { observedGroupSubmitBody } from "./testing/group-submit-fixture.js";
import { splitDraft, takeOverDraft } from "./order-drafts.js";
import { createDepartment, createServiceZone, writePartyAllergy } from "@waitron/venue-service";
import { createExtraList, createMenu, writeProductModifiers } from "@waitron/menu";
import type { ExtraSelection } from "@waitron/shared";
import { VENUE_SERVICE } from "./modules.js";
import { createOpenOrder } from "./working-order-open.js";
import { saveDraft } from "./order-drafts.js";
import { publishWorkingMenu, republishMenus } from "./testing/publish-menu.js";

let venue: BillVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, async (tx) => {
      const { offers } = await VENUE_SERVICE.listZoneOffers(tx, venue.zoneId);
      const mainOffer = offers.find((offer) => offer.id === venue.offerFor("Seafood rice"))!;
      const sideOffer = offers.find((offer) => offer.id === venue.offerFor("Croquettes"))!;
      const list = await createExtraList(
        tx,
        {
          name: "Side dishes",
          customerName: null,
          kitchenName: null,
          minPicks: 0,
          maxPicks: 1,
          active: true,
          items: [
            { productId: sideOffer.productId, maxQuantity: 1, preselected: false, price: "2.50" },
          ],
        },
        venue.cfg.locale,
      );
      await writeProductModifiers(tx, mainOffer.productId, [{ kind: "extras", id: list.id }]);
      await republishMenus(tx);
      return [{ listId: list.id, picks: [{ productId: sideOffer.productId, quantity: 1 }] }];
    });
  },
});

async function setup(held: boolean | "now" = false) {
  const table = await inTx(venue, (tx) =>
    createTable(tx, { label: `Split-${randomUUID()}`, zoneId: venue.zoneId }),
  );
  const seated = await send(venue.app, venue.cookie, "POST", `/api/tables/${table.id}/seat`, {});
  expect(seated.status).toBe(200);
  const { partyId, tabId: billId } = seated.json as unknown as {
    partyId: string;
    tabId: string;
  };
  const saved = await send(venue.app, venue.cookie, "PUT", `/api/parties/${partyId}/drafts`, {
    billId,
    draftId: null,
    revision: 0,
    expectedEdit: { billId, editorVersion: 0, draftId: null, draftRevision: null },
    lines: [TORTE, "Croquettes"].map((name, index) => ({
      menuItemId: venue.offerFor(name),
      variantId: null,
      menuVersionId: null,
      quantity: String(index + 1),
      options: [],
      extras: [],
      note: `Dish ${index + 1}`,
      courseId: null,
      noMerge: false,
      slot: held === "now" ? 0 : index + 1,
      ...(held === true && index === 0 ? { releaseOverride: "hold" } : {}),
      joinGroupId: null,
      afterGroupId: null,
    })),
  });
  expect(saved.status).toBe(200);
  const snapshot = saved.json as unknown as BillDraftSnapshot;
  const [party] = await venue.db.select().from(parties).where(eq(parties.id, partyId));
  const { billId: editBillId, editorVersion, draftId, draftRevision } = snapshot.edit;
  const body = {
    submissionId: randomUUID(),
    expectedPartyRevision: party!.revision,
    expectedEdit: { billId: editBillId, editorVersion, draftId, draftRevision },
    lineIds: [snapshot.draft!.lines[1]!.id],
  };
  const path = `/api/parties/${partyId}/drafts/${snapshot.draft!.id}/split`;
  return { partyId, billId, snapshot, body, path, tableId: table.id };
}

async function withSentFood(
  p: Awaited<ReturnType<typeof setup>>,
  keepSent = false,
  selections: ExtraSelection[] = [],
  shape?: "grouped",
) {
  const lines = [
    { menuItemId: venue.offerFor("Seafood rice"), quantity: "2", extras: selections },
    ...(keepSent ? [{ menuItemId: venue.offerFor("Small beer"), quantity: "1" }] : []),
  ];
  if (shape === "grouped") {
    await inTx(venue, async (tx) => {
      await writePartyAllergy(tx, p.partyId, { answer: "none", guests: [] }, venue.operatorId);
      const seated = { partyId: p.partyId, tabId: p.billId };
      await placeGrouped(tx, venue.cfg, seated, lines, "hold", venue.operatorId);
    });
  } else {
    const groupPath = `/api/parties/${p.partyId}/groups`;
    const sent = await send(
      venue.app,
      venue.cookie,
      "POST",
      groupPath,
      await observedGroupSubmitBody(venue.db, groupPath, {
        allergy: { party: { answer: "none", guests: [] }, ticks: [] },
        submissionId: randomUUID(),
        expectedPartyRevision: p.body.expectedPartyRevision,
        billId: p.billId,
        groups: [{ release: "hold", lines }],
      }),
    );
    expect(sent.status, JSON.stringify(sent.json)).toBe(200);
  }
  const [source] = await venue.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, p.billId))
    .orderBy(workingOrderLines.lineNo);
  if (keepSent) {
    const cancelled = await cancelItemHttp(
      venue.db,
      venue.app,
      venue.cookie,
      p.billId,
      source!.lineNo,
    );
    expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
  }
  const [current] = await venue.db.select().from(parties).where(eq(parties.id, p.partyId));
  return { source: source!, snapshot: { ...p.snapshot, revision: current!.revision } };
}

async function frozen() {
  return {
    bills: await venue.db.select().from(workingOrders).orderBy(workingOrders.id),
    numbers: venue.db.all(
      sql`select count(*) as count, max(order_number) as maximum from working_orders`,
    ),
    states: await venue.db
      .select({
        billId: workingOrders.id,
        editorId: workingOrders.editorId,
        editorVersion: workingOrders.editorVersion,
      })
      .from(workingOrders)
      .orderBy(workingOrders.id),
    drafts: await venue.db.select().from(orderDrafts).orderBy(orderDrafts.id),
    fresh: await venue.db.select().from(orderDraftLines).orderBy(orderDraftLines.id),
    lines: await venue.db.select().from(workingOrderLines).orderBy(workingOrderLines.id),
    parties: await venue.db.select().from(parties).orderBy(parties.id),
    events: await venue.db
      .select()
      .from(orderEvents)
      .where(sql`${orderEvents.kind} like 'draft.%'`)
      .orderBy(orderEvents.id),
    commands: await venue.db.select().from(serviceCommands).orderBy(serviceCommands.id),
    payments: await venue.db.select().from(billPayments).orderBy(billPayments.id),
    tickets: await venue.db.select().from(ticketItems).orderBy(ticketItems.id),
    jobs: await venue.db.select().from(printJobs).orderBy(printJobs.id),
    sales: await venue.db.select().from(sales).orderBy(sales.id),
    tenders: await venue.db.select().from(tenders).orderBy(tenders.id),
  };
}

function resave(partyId: string, { edit, draft }: BillDraftSnapshot) {
  return inTx(venue, (tx) =>
    saveDraft(tx, partyId, venue.operatorId, {
      billId: edit.billId,
      draftId: edit.draftId,
      revision: edit.draftRevision!,
      expectedEdit: edit,
      lines: draft!.lines,
    }),
  );
}

describe("moving unsent dishes to another table", () => {
  it.each(["split to table", "split then move bill"])(
    "%s keeps held dishes in order when their course stays behind",
    async (route) => {
      const direct = route === "split to table";
      const p = await setup();
      const { source, snapshot } = await withSentFood(p, false, [], "grouped");
      const saved = await inTx(venue, (tx) =>
        saveDraft(tx, p.partyId, venue.operatorId, {
          billId: p.billId,
          draftId: snapshot.draft!.id,
          revision: snapshot.draft!.revision,
          expectedEdit: snapshot.edit,
          lines: snapshot.draft!.lines.map((line, i) =>
            i === 0
              ? { ...line, slot: 0, joinGroupId: source.groupId! }
              : { ...line, slot: 1, afterGroupId: source.groupId! },
          ),
        }),
      );
      const table = await inTx(venue, (tx) =>
        createTable(tx, { label: randomUUID(), zoneId: venue.zoneId }),
      );
      const split = await send(venue.app, venue.cookie, "POST", p.path, {
        ...p.body,
        lineIds: saved.draft!.lines.map((l) => l.id),
        ...(direct ? { toTableId: table.id, otherPartyId: null, expectedEdits: [] } : {}),
        expectedPartyRevision: snapshot.revision,
        expectedEdit: saved.edit,
      });
      expect(split.status, JSON.stringify(split.json)).toBe(200);
      const { destination, revision } = split.json as unknown as SplitDraftResult;
      if (!direct) {
        const moved = await send(
          venue.app,
          venue.cookie,
          "POST",
          `/api/bills/${destination.edit.billId}/move`,
          {
            to: { tableId: table.id },
            partyId: p.partyId,
            expectedPartyRevision: revision,
            otherPartyId: null,
            expectedEdits: [destination.edit],
          },
        );
        expect(moved.status, JSON.stringify(moved.json)).toBe(200);
      }
      const cleared = { joinGroupId: null, beforeGroupId: null, afterGroupId: null };
      const rows = await venue.db
        .select()
        .from(orderDraftLines)
        .where(eq(orderDraftLines.draftId, destination.draft!.id))
        .orderBy(orderDraftLines.slot);
      expect(rows).toMatchObject([
        { note: "Dish 1", slot: 1, ...cleared },
        { note: "Dish 2", slot: 2, ...cleared },
      ]);
    },
  );

  it("requires a table's occupancy and refuses a simultaneous bill target", async () => {
    const p = await setup();
    const body = { ...p.body, toTableId: randomUUID(), expectedEdits: [] };
    for (const [field, values] of [
      ["otherPartyId", body],
      ["toTableId", { ...body, otherPartyId: null, destinationEdit: p.snapshot.edit }],
    ] as const) {
      expect(await send(venue.app, venue.cookie, "POST", p.path, values)).toMatchObject({
        status: 400,
        json: { code: "management.request_invalid", params: { field } },
      });
    }
  });

  it("moves only the selection to an occupied table once and binds the retry to that table", async () => {
    const p = await setup("now");
    const other = await setup();
    const body = {
      ...p.body,
      toTableId: other.tableId,
      otherPartyId: other.partyId,
      expectedOtherPartyRevision: other.body.expectedPartyRevision,
      expectedEdits: [other.snapshot.edit],
    };
    const post = (values = body) => send(venue.app, venue.cookie, "POST", p.path, values);
    const result = await post();
    expect(result.status, JSON.stringify(result.json)).toBe(200);
    expect(result.json).toMatchObject({
      source: { draft: { lines: [p.snapshot.draft!.lines[0]] } },
      destination: {
        draft: {
          partyId: other.partyId,
          ownerId: venue.operatorId,
          lines: [p.snapshot.draft!.lines[1]],
        },
      },
    });
    const after = await frozen();
    expect(await post()).toEqual(result);
    expect(await frozen()).toEqual(after);
    expect((await post({ ...body, toTableId: p.tableId })).json.code).toBe("submission.id_reused");
  });

  it.each([true, false])(
    "checks the new table’s menu on save and Send (offered %s)",
    async (offered) => {
      const p = await setup();
      const table = await inTx(venue, async (tx) => {
        if (offered) return createTable(tx, { label: randomUUID(), zoneId: venue.zoneId });
        const { id: departmentId } = await createDepartment(tx, {
          name: "Garden",
          orderStart: "table",
        });
        const { id: zoneId } = await createServiceZone(tx, { name: "Terrace", departmentId });
        const menu = await createMenu(tx, { name: "Garden menu" });
        await offerMenuThroughZone(tx, zoneId, menu.id);
        await publishWorkingMenu(tx, menu.id);
        return createTable(tx, { label: randomUUID(), zoneId });
      });
      const moved = await send(venue.app, venue.cookie, "POST", p.path, {
        ...p.body,
        toTableId: table.id,
        otherPartyId: null,
        expectedEdits: [],
      });
      expect(moved.status, JSON.stringify(moved.json)).toBe(200);
      const { destination, billId, revision } = moved.json as unknown as SplitDraftResult;
      expect(revision).toBe(await inTx(venue, (tx) => partyRevision(tx, p.partyId)));
      const { partyId, lines, id } = destination.draft!;
      expect(partyId).not.toBe(p.partyId);
      expect(lines).toMatchObject([{ id: p.body.lineIds[0], unavailable: !offered }]);
      expect(
        await venue.db
          .select()
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, billId)),
      ).toEqual([]);
      const saved = await resave(partyId, destination);
      const result = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/parties/${partyId}/drafts/${id}/submit`,
        {
          dining: "eat_in",
          submissionId: randomUUID(),
          draftRevision: saved.draft!.revision,
          expectedEdit: saved.edit,
          expectedPartyRevision: await inTx(venue, (tx) => partyRevision(tx, partyId)),
          allergy: { party: { answer: "none", guests: [] }, ticks: [] },
          groups: [{ lineIds: p.body.lineIds, release: "hold" }],
        },
      );
      if (offered) expect(result.status, JSON.stringify(result.json)).toBe(200);
      else
        expect(result.json.code, JSON.stringify(result.json)).toBe(
          "service_zone.offer_not_allowed",
        );
    },
  );

  it("undoes the split if Move this bill refuses the source table", async () => {
    const p = await setup();
    const before = await frozen();
    const result = await send(venue.app, venue.cookie, "POST", p.path, {
      ...p.body,
      toTableId: p.tableId,
      otherPartyId: p.partyId,
      expectedOtherPartyRevision: p.body.expectedPartyRevision,
      expectedEdits: [],
    });
    expect(result.json.code).toBe("table.already_in_party");
    expect(await frozen()).toEqual(before);
  });
});

describe("moving unsent dishes to an existing bill", () => {
  async function target(p: Awaited<ReturnType<typeof setup>>, owner?: string) {
    return inTx(venue, async (tx) => {
      const billId = randomUUID();
      await createOpenOrder(tx, venue.cfg, billId, [], null, {
        partyId: p.partyId,
        existingService: true,
        copyServiceContextFrom: p.billId,
      });
      const expectedEdit = await readBillEditState(tx, billId);
      if (!owner) return { edit: expectedEdit, draft: null };
      return saveDraft(tx, p.partyId, owner, {
        billId,
        expectedEdit,
        draftId: null,
        revision: 0,
        lines: p.snapshot.draft!.lines.map((line) => ({ ...line, id: undefined })),
      });
    });
  }

  it("appends only the chosen group once and keeps its timing and allergy tick on the next save", async () => {
    const p = await setup(true);
    const other = await target(p, venue.operatorId);
    const [chosen, kept] = p.snapshot.draft!.lines;
    await inTx(venue, (tx) =>
      writePartyAllergy(
        tx,
        p.partyId,
        { answer: "allergies", guests: [{ who: "Guest", allergens: { milk: {} }, note: null }] },
        venue.operatorId,
      ),
    );
    const [guest] = await venue.db
      .select()
      .from(partyAllergyGuests)
      .where(eq(partyAllergyGuests.partyId, p.partyId));
    const guestId = guest!.id;
    await venue.db.insert(allergyLineTicks).values({ guestId, draftLineId: chosen!.id });
    const readLine = async () =>
      (await venue.db.select().from(orderDraftLines).where(eq(orderDraftLines.id, chosen!.id)))[0]!;
    const original = await readLine();
    const body = { ...p.body, lineIds: [chosen!.id], destinationEdit: other.edit };
    const post = () => send(venue.app, venue.cookie, "POST", p.path, body);
    const result = await post();
    expect(result.status).toBe(200);
    expect(result.json.billId).toBe(other.edit.billId);
    const { source, destination } = result.json as unknown as {
      source: BillDraftSnapshot;
      destination: BillDraftSnapshot;
    };
    expect(source.draft!.lines).toEqual([kept]);
    const combined = [...other.draft!.lines, { ...chosen, slot: 3 }];
    expect(destination.draft!.lines).toEqual(combined);
    expect(destination.edit.draftRevision).toBe(other.edit.draftRevision! + 1);
    expect(await post()).toEqual(result);
    const changed = await send(venue.app, venue.cookie, "POST", p.path, p.body);
    expect(changed.json).toMatchObject({ code: "submission.id_reused" });
    const saved = await resave(p.partyId, destination);
    expect(saved.draft!.lines).toEqual([
      ...other.draft!.lines,
      { ...chosen, slot: 3, noMerge: true },
    ]);
    expect(await readLine()).toEqual({
      ...original,
      noMerge: true,
      draftId: other.draft!.id,
      slot: 3,
      position: 3,
      releaseOverride: "hold",
    });
    expect(
      await venue.db.select().from(allergyLineTicks).where(eq(allergyLineTicks.guestId, guestId)),
    ).toMatchObject([{ draftLineId: chosen!.id }]);
  });

  it("keeps identical immediate dishes separate on the next save", async () => {
    const p = await setup("now");
    const other = await target(p, venue.operatorId);
    const result = await send(venue.app, venue.cookie, "POST", p.path, {
      ...p.body,
      destinationEdit: other.edit,
    });
    const { destination } = result.json as unknown as { destination: BillDraftSnapshot };
    const saved = await resave(p.partyId, destination);
    expect(saved.draft!.lines.map((line) => line.id)).toEqual([
      ...other.draft!.lines.map((line) => line.id),
      ...p.body.lineIds,
    ]);
  });

  it("takes an empty bill and releases the emptied source", async () => {
    const p = await setup();
    const other = await target(p);
    const result = await send(venue.app, venue.cookie, "POST", p.path, {
      ...p.body,
      lineIds: p.snapshot.draft!.lines.map((line) => line.id),
      destinationEdit: other.edit,
    });
    expect(result.json).toMatchObject({
      billId: other.edit.billId,
      source: { draft: null, edit: { editorId: null } },
      destination: {
        draft: { lines: p.snapshot.draft!.lines },
        edit: { editorId: venue.operatorId },
      },
    });
  });

  it.each([
    ["self", "management.request_invalid"],
    ["foreign", "bill.other_party"],
    ["stale", "draft.out_of_date"],
    ["owned", "draft.taken_over"],
    ["pending", "order.payment_in_flight"],
    ["cancelled", "tab.not_open"],
  ])("leaves both orders unchanged for a %s destination", async (kind, code) => {
    const p = await setup();
    const destinationEdit =
      kind === "self"
        ? p.snapshot.edit
        : kind === "foreign"
          ? (await setup()).snapshot.edit
          : (await target(p, kind === "owned" ? venue.adminId : undefined)).edit;
    if (kind === "stale") destinationEdit.editorVersion++;
    if (kind === "cancelled")
      await inTx(venue, (tx) =>
        recordOrderCancelled(
          tx,
          venue,
          venue.cfg,
          destinationEdit.billId,
          venue.operatorId,
          "Guest left",
        ),
      );
    if (kind === "pending")
      await venue.db.insert(billPayments).values({
        workingOrderId: destinationEdit.billId,
        submissionId: randomUUID(),
        fingerprint: "pending fixture",
        kind: "contribution",
        method: "card",
        applied: 100,
        state: "pending",
        requestedBy: venue.operatorId,
        source: "device",
        deviceId: venue.deviceId,
      });
    const before = await frozen();
    const result = await send(venue.app, venue.cookie, "POST", p.path, {
      ...p.body,
      destinationEdit,
    });
    expect(result.json).toMatchObject({ code });
    if (kind === "owned")
      expect(result.json).toMatchObject({ params: { conflicts: [destinationEdit] } });
    expect(await frozen()).toEqual(before);
  });
});

describe("splitting a saved outbox to a new bill", () => {
  it("moves the chosen unsent row in place and acquires only the new bill for its editor", async () => {
    const p = await setup();
    const before = await frozen();
    const result = await send(venue.app, venue.cookie, "POST", p.path, p.body);
    expect(result.status).toBe(200);
    const answer = result.json as unknown as {
      billId: string;
      revision: number;
      source: BillDraftSnapshot;
      destination: BillDraftSnapshot;
    };
    expect(answer.billId).not.toBe(p.billId);
    expect(answer.revision).toBe(p.body.expectedPartyRevision + 1);
    expect(answer.source.draft!.lines).toEqual([p.snapshot.draft!.lines[0]]);
    expect(answer.source.edit).toEqual({
      ...p.snapshot.edit,
      draftRevision: p.snapshot.edit.draftRevision! + 1,
    });
    expect(answer.destination.draft!.lines).toEqual([p.snapshot.draft!.lines[1]]);
    expect(answer.destination.edit).toEqual({
      billId: answer.billId,
      editorId: venue.operatorId,
      editorName: p.snapshot.edit.editorName,
      editorVersion: 1,
      draftId: answer.destination.draft!.id,
      draftRevision: 0,
    });
    expect(answer.destination.draft).toMatchObject({
      billId: answer.billId,
      partyId: p.partyId,
      ownerId: venue.operatorId,
    });
    expect(await inTx(venue, (tx) => readBillEditState(tx, p.billId))).toEqual(answer.source.edit);
    expect(await inTx(venue, (tx) => readBillEditState(tx, answer.billId))).toEqual(
      answer.destination.edit,
    );
    const after = await frozen();
    expect(after.lines).toEqual(before.lines);
    expect(after.fresh.map((line) => ({ ...line, draftId: null }))).toEqual(
      before.fresh.map((line) => ({ ...line, draftId: null })),
    );
    expect(after.bills).toHaveLength(before.bills.length + 1);
  });

  it("releases an emptied source, records its resolution and replays the original split once", async () => {
    const p = await setup();
    const body = { ...p.body, lineIds: p.snapshot.draft!.lines.map((line) => line.id) };
    const result = await send(venue.app, venue.cookie, "POST", p.path, body);
    expect(result.status).toBe(200);
    const answer = result.json as unknown as {
      billId: string;
      source: BillDraftSnapshot;
      destination: BillDraftSnapshot;
    };
    expect(answer.source).toEqual({
      draft: null,
      edit: {
        billId: p.billId,
        editorId: null,
        editorName: null,
        editorVersion: p.snapshot.edit.editorVersion + 1,
        draftId: null,
        draftRevision: null,
      },
    });
    expect(answer.destination.draft!.lines).toEqual(p.snapshot.draft!.lines);
    const [closed] = await venue.db
      .select()
      .from(orderDrafts)
      .where(eq(orderDrafts.id, p.snapshot.draft!.id));
    expect(closed!.state).toBe("discarded");
    const events = await venue.db
      .select()
      .from(orderEvents)
      .where(eq(orderEvents.draftId, p.snapshot.draft!.id));
    expect(events.map((event) => event.kind)).toEqual(["draft.created", "draft.discarded"]);
    const before = await frozen();
    const retry = await send(venue.app, venue.cookie, "POST", p.path, body);
    expect(retry).toEqual(result);
    expect(await frozen()).toEqual(before);
    const changed = await send(venue.app, venue.cookie, "POST", p.path, {
      ...body,
      lineIds: [body.lineIds[0]],
    });
    expect(changed.status).toBe(409);
    expect(changed.json).toMatchObject({ code: "submission.id_reused" });
    expect(await frozen()).toEqual(before);
    const changedRevision = await send(venue.app, venue.cookie, "POST", p.path, {
      ...body,
      expectedPartyRevision: body.expectedPartyRevision + 1,
    });
    expect(changedRevision).toEqual(result);
    const changedObservation = await send(venue.app, venue.cookie, "POST", p.path, {
      ...body,
      expectedEdit: { ...body.expectedEdit, editorVersion: body.expectedEdit.editorVersion + 1 },
    });
    expect(changedObservation.status).toBe(409);
    expect(changedObservation.json).toMatchObject({ code: "submission.id_reused" });
    const stale = await send(venue.app, venue.cookie, "POST", p.path, {
      ...body,
      submissionId: randomUUID(),
    });
    expect(stale.status).toBe(409);
    expect(stale.json).toMatchObject({ code: "draft.out_of_date" });
    expect(await frozen()).toEqual(before);
    const acquired = await inTx(venue, (tx) =>
      saveDraft(tx, p.partyId, venue.adminId, {
        billId: p.billId,
        draftId: null,
        revision: 0,
        expectedEdit: answer.source.edit,
        lines: [{ ...p.snapshot.draft!.lines[0], id: undefined }],
      }),
    );
    expect(acquired.edit.editorId).toBe(venue.adminId);
    expect(acquired.edit.editorVersion).toBe(answer.source.edit.editorVersion + 1);
    expect(acquired.draft!.id).not.toBe(p.snapshot.draft!.id);
    expect(await inTx(venue, (tx) => readBillEditState(tx, answer.billId))).toEqual(
      answer.destination.edit,
    );
    const acquiredBefore = await frozen();
    expect(await send(venue.app, venue.cookie, "POST", p.path, body)).toEqual(result);
    expect(await frozen()).toEqual(acquiredBefore);
  });

  it.each([
    ["missing observation", { expectedEdit: undefined }, "expectedEdit"],
    ["missing selection", { lineIds: undefined }, "lineIds"],
    ["empty selection", { lineIds: [] }, "lineIds"],
    ["malformed selection", { lineIds: [null] }, "lineIds"],
    ["unknown line", { lineIds: [randomUUID()] }, "lineIds"],
  ])("refuses %s without creating a bill or editing row", async (_name, patch, field) => {
    const p = await setup();
    const before = await frozen();
    const result = await send(venue.app, venue.cookie, "POST", p.path, { ...p.body, ...patch });
    expect(result.status).toBe(400);
    expect(result.json).toMatchObject({ code: "management.request_invalid", params: { field } });
    expect(await frozen()).toEqual(before);
  });

  it("keeps a received contribution on its original bill and refuses moving its charged food", async () => {
    const p = await setup();
    // Grouped, as an order stored before portions.
    const { source, snapshot } = await withSentFood(p, false, [], "grouped");
    const paymentId = randomUUID();
    await inTx(venue, async (tx) => {
      await tx.insert(billPayments).values({
        id: paymentId,
        workingOrderId: p.billId,
        submissionId: randomUUID(),
        fingerprint: "fixture",
        kind: "contribution",
        method: "cash",
        applied: 100,
        tendered: 100,
        state: "received",
        requestedBy: venue.operatorId,
        source: "device",
        deviceId: venue.deviceId,
        receivedAt: new Date().toISOString(),
      });
    });
    const before = await frozen();
    const result = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/bills/${p.billId}/move-dishes`,
      {
        expectedEdits: [snapshot.edit],
        expectedPartyRevision: snapshot.revision,
        lineIds: [source.id],
        toBillId: null,
      },
    );
    expect(result.status).toBe(409);
    expect(result.json).toMatchObject({ code: "bill.received_exceeds_total" });
    expect(await frozen()).toEqual(before);
  });

  it("rolls back moved rows, ownership, numbering and audit when later attendance capture fails", async () => {
    const p = await setup();
    const before = await frozen();
    await expect(
      inTx(venue, (tx) =>
        splitDraft(
          tx,
          venue.cfg,
          p.partyId,
          p.snapshot.draft!.id,
          {
            ...p.body,
            operatorId: venue.operatorId,
          },
          async () => {
            throw new Error("attendance unavailable");
          },
        ),
      ),
    ).rejects.toThrow("attendance unavailable");
    expect(await frozen()).toEqual(before);
  });

  it.each([false, true])(
    "leaves a paid source open, for the button to close once (away %s)",
    async (anotherTable) => {
      const p = await setup();
      // Grouped, as an order stored before portions.
      const { snapshot } = await withSentFood(p, true, [], "grouped");
      await venue.db.insert(billPayments).values({
        workingOrderId: p.billId,
        submissionId: randomUUID(),
        fingerprint: "fixture",
        kind: "contribution",
        method: "cash",
        applied: 300,
        tendered: 300,
        state: "received",
        requestedBy: venue.operatorId,
        source: "device",
        deviceId: venue.deviceId,
        receivedAt: new Date().toISOString(),
      });
      const before = await venue.db.select().from(sales);
      const body = {
        ...p.body,
        ...(anotherTable
          ? {
              toTableId: (
                await inTx(venue, (tx) =>
                  createTable(tx, { label: randomUUID(), zoneId: venue.zoneId }),
                )
              ).id,
              otherPartyId: null,
              expectedEdits: [],
            }
          : {}),
        expectedPartyRevision: snapshot.revision,
        expectedEdit: snapshot.edit,
        lineIds: snapshot.draft!.lines.map((line) => line.id),
      };
      const result = await send(venue.app, venue.cookie, "POST", p.path, body);
      expect(await venue.db.select().from(sales)).toEqual(before);
      const closed = await expectClosedByButton(venue, venue.cookie, p.billId, result);
      const after = await venue.db.select().from(sales);
      expect(after).toHaveLength(before.length + 1);
      expect(closed.json).toMatchObject({
        invoice: { invoiceNumber: expect.any(String), total: "3.00" },
      });
      const frozenAfter = await frozen();
      expect(await send(venue.app, venue.cookie, "POST", p.path, body)).toEqual(result);
      expect(await frozen()).toEqual(frozenAfter);
    },
  );

  it("leaves an unrelated bill's different editor and unsent rows unchanged", async () => {
    const p = await setup();
    const otherBill = randomUUID();
    const other = await inTx(venue, async (tx) => {
      await createOpenOrder(tx, venue.cfg, otherBill, [], null, {
        partyId: p.partyId,
        existingService: true,
        copyServiceContextFrom: p.billId,
      });
      return saveDraft(tx, p.partyId, venue.adminId, {
        billId: otherBill,
        draftId: null,
        revision: 0,
        expectedEdit: { billId: otherBill, editorVersion: 0, draftId: null, draftRevision: null },
        lines: [{ ...p.snapshot.draft!.lines[0], id: undefined }],
      });
    });
    const result = await send(venue.app, venue.cookie, "POST", p.path, p.body);
    expect(result.status).toBe(200);
    expect(await inTx(venue, (tx) => readBillEditState(tx, otherBill))).toEqual(other.edit);
    const [unchanged] = await venue.db
      .select()
      .from(orderDraftLines)
      .where(eq(orderDraftLines.id, other.draft!.lines[0]!.id));
    expect(unchanged!.draftId).toBe(other.draft!.id);
    const [unchangedDraft] = await venue.db
      .select()
      .from(orderDrafts)
      .where(eq(orderDrafts.id, other.draft!.id));
    expect(unchangedDraft!.revision).toBe(other.draft!.revision);
  });

  it("accepts one of two concurrent splits of the same observed outbox", async () => {
    const p = await setup();
    const before = await frozen();
    const results = await Promise.all([
      send(venue.app, venue.cookie, "POST", p.path, p.body),
      send(venue.app, venue.cookie, "POST", p.path, { ...p.body, submissionId: randomUUID() }),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(results.find((result) => result.status === 409)!.json).toMatchObject({
      code: "draft.out_of_date",
    });
    expect((await frozen()).bills).toHaveLength(before.bills.length + 1);
  });

  it("refuses duplicate rows before changing either bill", async () => {
    const p = await setup();
    const before = await frozen();
    const result = await send(venue.app, venue.cookie, "POST", p.path, {
      ...p.body,
      lineIds: [p.body.lineIds[0], p.body.lineIds[0]],
    });
    expect(result.status).toBe(400);
    expect(result.json).toMatchObject({
      code: "management.request_invalid",
      params: { field: "lineIds" },
    });
    expect(await frozen()).toEqual(before);
  });

  it("refuses a selected row from a different bill without changing either outbox", async () => {
    const p = await setup();
    const other = await setup();
    const before = await frozen();
    const result = await send(venue.app, venue.cookie, "POST", p.path, {
      ...p.body,
      lineIds: [other.body.lineIds[0]],
    });
    expect(result.status).toBe(400);
    expect(result.json).toMatchObject({
      code: "management.request_invalid",
      params: { field: "lineIds" },
    });
    expect(await frozen()).toEqual(before);
  });

  it("refuses while a payment is pending without allocating a destination", async () => {
    const p = await setup();
    await venue.db.insert(billPayments).values({
      workingOrderId: p.billId,
      submissionId: randomUUID(),
      fingerprint: "pending fixture",
      kind: "contribution",
      method: "card",
      applied: 100,
      state: "pending",
      requestedBy: venue.operatorId,
      source: "device",
      deviceId: venue.deviceId,
    });
    const before = await frozen();
    const result = await send(venue.app, venue.cookie, "POST", p.path, p.body);
    expect(result.status).toBe(409);
    expect(result.json).toMatchObject({ code: "order.payment_in_flight" });
    expect(await frozen()).toEqual(before);
  });

  it.each(["editorVersion", "draftRevision"] as const)(
    "refuses a stale %s atomically",
    async (key) => {
      const p = await setup();
      const before = await frozen();
      const result = await send(venue.app, venue.cookie, "POST", p.path, {
        ...p.body,
        expectedEdit: { ...p.body.expectedEdit, [key]: p.body.expectedEdit[key]! + 1 },
      });
      expect(result.status).toBe(409);
      expect(result.json).toMatchObject({ code: "draft.out_of_date" });
      expect(await frozen()).toEqual(before);
    },
  );

  it("refuses an old party revision without keeping its new bill", async () => {
    const p = await setup();
    const before = await frozen();
    const result = await send(venue.app, venue.cookie, "POST", p.path, {
      ...p.body,
      expectedPartyRevision: p.body.expectedPartyRevision + 1,
    });
    expect(result.status).toBe(409);
    expect(result.json).toMatchObject({ code: "party.out_of_date" });
    expect(await frozen()).toEqual(before);
  });

  it("refuses after another person takes over and replays a completed split without reacquiring", async () => {
    const p = await setup();
    const result = await send(venue.app, venue.cookie, "POST", p.path, p.body);
    expect(result.status).toBe(200);
    const answer = result.json as unknown as { source: BillDraftSnapshot };
    const remaining = await inTx(venue, (tx) =>
      saveDraft(tx, p.partyId, venue.operatorId, {
        billId: p.billId,
        draftId: answer.source.draft!.id,
        revision: answer.source.draft!.revision,
        expectedEdit: answer.source.edit,
        lines: [
          answer.source.draft!.lines[0],
          {
            ...answer.source.draft!.lines[0],
            id: undefined,
            note: "Second remaining dish",
          },
        ],
      }),
    );
    const takeover = await inTx(venue, (tx) =>
      takeOverDraft(tx, p.partyId, p.snapshot.draft!.id, venue.adminId, {
        submissionId: randomUUID(),
        revision: remaining.edit.draftRevision!,
        expectedEdit: remaining.edit,
      }),
    );
    const before = await frozen();
    const refused = await send(venue.app, venue.cookie, "POST", p.path, {
      ...p.body,
      submissionId: randomUUID(),
      expectedEdit: takeover.edit,
      expectedPartyRevision: p.body.expectedPartyRevision + 1,
      lineIds: [answer.source.draft!.lines[0]!.id],
    });
    expect(refused.status).toBe(409);
    expect(refused.json).toMatchObject({
      code: "draft.taken_over",
      params: { ownerId: venue.adminId },
    });
    expect(await frozen()).toEqual(before);
    expect(await send(venue.app, venue.cookie, "POST", p.path, p.body)).toEqual(result);
    expect(await frozen()).toEqual(before);
  });
});
