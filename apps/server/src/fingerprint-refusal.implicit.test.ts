import { TORTE } from "./testing/venue-dessert.js";
import { createAdjustmentReason } from "@waitron/adjustments";
import { GIVE_AWAY_REASON } from "./testing/cancel-line.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { randomUUID } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  billPayments,
  incidents,
  parties,
  products,
  workingOrders,
  workingOrderLines,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { tillSessions } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { centsToDecimal, deviceId as brandDeviceId } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { payForItems } from "./pay-for-items.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { createTable } from "./testing/live-table.js";
import { observedTableActionBody } from "./testing/table-action-fixture.js";
import type { BillDraftSnapshot } from "./order-drafts.js";
import { readCancellationContext } from "./line-cancel-context.js";
import { cancelBody, cancelItemsRequest } from "./testing/cancel-line.js";
import { closingEditsForTest } from "./testing/party-close-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import {
  provisionBillVenue,
  send,
  tabWith,
  seatedWith,
  placedCounterBillMovedTo,
  statusOf,
  type BillVenue,
} from "./testing/bill-venue.js";
import {
  closeRequest,
  expectStillOpen,
  filedOf,
  pressClose,
} from "./testing/exactly-paid-fixture.js";

const fault = vi.hoisted(() => ({ enabled: false, calls: 0, failAt: 1 }));
vi.mock("@waitron/verifactu", async (importOriginal) => {
  const real = await importOriginal<typeof import("@waitron/verifactu")>();
  return {
    ...real,
    buildAltaRecord: (...args: Parameters<typeof real.buildAltaRecord>) => {
      const record = real.buildAltaRecord(...args);
      if (fault.enabled && ++fault.calls === fault.failAt)
        record.Huella = (record.Huella[0] === "A" ? "B" : "A") + record.Huella.slice(1);
      return record;
    },
  };
});

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
let venue: BillVenue;
beforeEach(async () => {
  venue = await provisionBillVenue(suite.db);
});
afterEach(() => {
  fault.enabled = false;
  fault.calls = 0;
  fault.failAt = 1;
});

function snapshot() {
  const names = suite.db
    .all<{ name: string }>(sql`select name from sqlite_schema where type = 'table' order by name`)
    .map((row) => row.name)
    .filter((name) =>
      /^(working_|order_|bill_|ticket_|kitchen_|service_commands|parties$|party_|sales$|sale_|tenders$|print_jobs$|drawer_opens$|invoice_series$|verifactu_records$|verifactu_submissions$|attendance_|unpaid_departures$)/.test(
        name,
      ),
    );
  const result: Record<string, unknown> = {};
  for (const name of names) {
    if (!/^[a-z_0-9]+$/.test(name)) throw new Error("invalid snapshot identifier");
    result[name] = suite.db.all(sql.raw(`select * from "${name}"`));
  }
  return result;
}

async function paid(billId: string, amount: number) {
  await suite.db.insert(billPayments).values({
    workingOrderId: billId,
    submissionId: randomUUID(),
    fingerprint: "fixture",
    kind: "contribution",
    method: "cash",
    applied: amount,
    tendered: amount,
    state: "received",
    requestedBy: venue.operatorId,
    source: "device",
    deviceId: venue.deviceId,
    receivedAt: new Date().toISOString(),
  });
}

async function partyRevision(partyId: string): Promise<number> {
  const [party] = await suite.db.select().from(parties).where(eq(parties.id, partyId));
  return party!.revision;
}

/** A second table for the party, which Split a table can then take away. */
async function joinSecondTable(partyId: string): Promise<string> {
  const { id: tableId } = await withTransaction(suite.db, (tx) =>
    createTable(tx, {
      label: `Second ${randomUUID().slice(0, 8)}`,
      zoneId: venue.zoneId,
    }),
  );
  const path = `/api/parties/${partyId}/join`;
  const joined = await send(
    venue.app,
    venue.cookie,
    "POST",
    path,
    await observedTableActionBody(suite.db, path, {
      tableId,
      expectedPartyRevision: await partyRevision(partyId),
    }),
  );
  expect(joined.status, JSON.stringify(joined.json)).toBe(200);
  return tableId;
}

describe("a refused invoice rolls back the request that asked for it", () => {
  it.each([
    "held save",
    "line edit",
    "adjustment",
    "line cancellation",
    "several dishes cancellation",
    "bill move-dishes",
    "table split",
    "draft save",
    "draft split",
    "draft submit",
    "draft discard",
  ])("%s goes through; a refused button keeps its rows and one refusal incident", async (kind) => {
    const [first, second] = await suite.db.select().from(products);
    if (first?.unitPrice == null || second?.unitPrice == null)
      throw new Error("fixture needs priced products");
    const several = kind === "several dishes cancellation";
    const reduces =
      several ||
      ["adjustment", "line cancellation", "bill move-dishes", "table split"].includes(kind);
    const billId = await tabWith(
      venue,
      first.name,
      ...(reduces ? [second.name] : []),
      ...(several ? [second.name] : []),
    );
    const [bill] = await suite.db.select().from(workingOrders).where(eq(workingOrders.id, billId));
    const partyId = bill!.partyId!;
    let method = "POST";
    let path: string;
    let body: Record<string, unknown>;
    if (kind.startsWith("draft")) {
      const saved = await send(venue.app, venue.cookie, "PUT", `/api/parties/${partyId}/drafts`, {
        billId,
        draftId: null,
        revision: 0,
        expectedEdit: await readBillEditState(suite.db, billId),
        lines: [
          {
            menuItemId: venue.offerFor(second.name),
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
      });
      expect(saved.status, JSON.stringify(saved.json)).toBe(200);
      const state = saved.json as unknown as BillDraftSnapshot;
      const [party] = await suite.db.select().from(parties).where(eq(parties.id, partyId));
      const command = {
        submissionId: randomUUID(),
        expectedPartyRevision: party!.revision,
        expectedEdit: state.edit,
      };
      if (kind === "draft save") {
        method = "PUT";
        path = `/api/parties/${partyId}/drafts`;
        body = {
          billId,
          draftId: state.draft!.id,
          revision: state.draft!.revision,
          expectedEdit: state.edit,
          lines: [],
        };
      } else {
        const action = kind.split(" ")[1];
        path = `/api/parties/${partyId}/drafts/${state.draft!.id}/${action}`;
        body =
          action === "split"
            ? { ...command, lineIds: state.draft!.lines.map((line) => line.id) }
            : action === "submit"
              ? {
                  ...command,
                  dining: "eat_in",
                  draftRevision: state.draft!.revision,
                  groups: [{ lineIds: state.draft!.lines.map((line) => line.id), release: "fire" }],
                }
              : { ...command, revision: state.draft!.revision, expectedRevision: bill!.revision };
      }
      await paid(billId, first.unitPrice + (kind === "draft submit" ? second.unitPrice : 0));
    } else {
      await paid(billId, first.unitPrice);
      const leaving = kind === "table split" ? await joinSecondTable(partyId) : null;
      const edit = await readBillEditState(suite.db, billId);
      const lines = await suite.db
        .select()
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, billId));
      const [party] = await suite.db.select().from(parties).where(eq(parties.id, partyId));
      if (kind === "held save") {
        method = "PUT";
        path = `/api/working-orders/${billId}`;
        body = {
          revision: bill!.revision,
          expectedEdit: edit,
          dining: "eat_in",
          label: "Revised label",
          lines: lines.map((line) => ({
            workingOrderLineId: line.id,
            menuItemId: venue.offerFor(line.name),
            quantity: "1",
            options: [],
            extras: [],
          })),
        };
      } else if (kind === "line edit") {
        method = "PUT";
        path = `/api/working-orders/${billId}/lines/1`;
        body = {
          revision: bill!.revision,
          expectedEdit: edit,
          note: "Revised note",
          portionLineNos: [],
        };
      } else if (kind === "bill move-dishes") {
        path = `/api/bills/${billId}/move-dishes`;
        body = {
          expectedPartyRevision: party!.revision,
          expectedEdits: [edit],
          lineIds: [lines.find((line) => line.lineNo === 2)!.id],
          toBillId: null,
        };
      } else if (kind === "table split") {
        path = `/api/parties/${partyId}/split-table`;
        body = {
          tableId: leaving,
          selection: {
            wholeBillIds: [],
            loose: [{ billId, lineIds: [lines.find((line) => line.lineNo === 2)!.id] }],
          },
          expectedPartyRevision: party!.revision,
          expectedEdits: [edit],
        };
      } else if (kind === "line cancellation") {
        path = `/api/parties/${partyId}/lines/${lines[1]!.id}/cancel-item`;
        body = {
          quantity: "1",
          expectedEdit: edit,
          outcome: "remove_charge",
          expectedPartyRevision: party!.revision,
          expectedBillRevision: bill!.revision,
          expectedContext: await readCancellationContext(suite.db, partyId, lines[1]!.id),
          submissionId: randomUUID(),
        };
      } else if (several) {
        ({ path, body } = await cancelItemsRequest(
          suite.db,
          billId,
          lines.filter((line) => line.lineNo > 1).map((line) => line.id),
        ));
      } else {
        path = `/api/working-orders/${billId}/adjustments`;
        body = {
          ...(await cancelBody(suite.db, billId, 2)),
          action: "comp",
          reasonId: await withTransaction(suite.db, (tx) =>
            createAdjustmentReason(tx, GIVE_AWAY_REASON),
          ).then((reason) => reason.id),
        };
      }
    }
    fault.enabled = true;
    await expectStillOpen(venue, billId, await send(venue.app, venue.cookie, method, path, body));
    expect(await suite.db.select().from(incidents)).toEqual([]);
    const before = snapshot();
    const answer = await pressClose(venue, venue.cookie, billId);
    expect(fault.calls).toBe(1);
    expect(answer.json).toEqual({ code: "fiscal.fingerprint_mismatch", params: {} });
    expect(answer.status).toBe(409);
    expect(snapshot()).toEqual(before);
    expect(
      (await suite.db.select().from(incidents)).map((row) => ({
        code: row.code,
        saleId: row.saleId,
      })),
    ).toEqual([{ code: "fiscal.fingerprint_mismatch", saleId: null }]);
    fault.enabled = false;
    const repaired = await pressClose(venue, venue.cookie, billId);
    expect(repaired.status, JSON.stringify(repaired.json)).toBe(200);
    expect(suite.db.all(sql`select count(*) as count from verifactu_records`)).toEqual([
      { count: 1 },
    ]);
  });

  it.each([1, 2])(
    "a table split goes through, and the button refused at invoice %i of two takes no number",
    async (failAt) => {
      const { partyId, tabId: bill1 } = await seatedWith(
        venue,
        "Small beer",
        "Small beer",
        "Seafood rice",
        "Small beer",
      );
      const leaving = await joinSecondTable(partyId);
      const carvePath = `/api/bills/${bill1}/move-dishes`;
      const carvedLines = await suite.db
        .select({ id: workingOrderLines.id, lineNo: workingOrderLines.lineNo })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, bill1));
      const carved = await send(
        venue.app,
        venue.cookie,
        "POST",
        carvePath,
        await observedBillActionBody(suite.db, carvePath, {
          lineIds: carvedLines.filter((line) => line.lineNo >= 3).map((line) => line.id),
          toBillId: null,
          expectedPartyRevision: await partyRevision(partyId),
        }),
      );
      expect(carved.status, JSON.stringify(carved.json)).toBe(200);
      const bill2 = carved.json.billId as string;
      const lastBeer = async (billId: string) => {
        const lines = await suite.db
          .select()
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, billId));
        return lines.sort((a, b) => b.lineNo - a.lineNo)[0]!;
      };
      const [beerOfBill1, beerOfBill2] = [await lastBeer(bill1), await lastBeer(bill2)];
      await paid(bill1, beerOfBill1.unitPriceGross);
      await paid(bill2, 3500);
      const path = `/api/parties/${partyId}/split-table`;
      const body = await observedTableActionBody(suite.db, path, {
        tableId: leaving,
        selection: {
          wholeBillIds: [],
          loose: [
            { billId: bill2, lineIds: [beerOfBill2.id] },
            { billId: bill1, lineIds: [beerOfBill1.id] },
          ],
        },
        expectedPartyRevision: await partyRevision(partyId),
      });
      fault.enabled = true;
      fault.failAt = failAt;
      const split = await send(venue.app, venue.cookie, "POST", path, body);
      for (const billId of [bill1, bill2]) await expectStillOpen(venue, billId, split);
      expect(fault.calls).toBe(0);
      const press = (billId: string) => pressClose(venue, venue.cookie, billId);
      const [refusedBill, ...waiting] = [bill1, bill2].slice(failAt - 1);
      if (failAt === 2) expect((await press(bill1)).status).toBe(200);
      const before = snapshot();

      const answer = await press(refusedBill!);

      expect(fault.calls).toBe(failAt);
      expect(answer).toEqual({
        status: 409,
        json: { code: "fiscal.fingerprint_mismatch", params: {} },
      });
      expect(snapshot()).toEqual(before);
      expect(
        (await suite.db.select().from(incidents)).map((row) => ({
          code: row.code,
          saleId: row.saleId,
        })),
      ).toEqual([{ code: "fiscal.fingerprint_mismatch", saleId: null }]);

      fault.enabled = false;
      for (const billId of [refusedBill!, ...waiting]) {
        const repaired = await press(billId);
        expect(repaired.status, JSON.stringify(repaired.json)).toBe(200);
      }
      const issued = suite.db.all<{ bill: string; numSerie: string }>(sql`
        select s.working_order_id as bill, r.num_serie_factura as numSerie
        from verifactu_records r join sales s on s.id = r.sale_id
        order by s.invoice_number
      `);
      expect(issued.map((row) => row.bill)).toEqual([bill1, bill2]);
      expect(issued.map((row) => row.numSerie)).toEqual(["A/1", "A/2"]);
    },
  );

  it("a refused departure invoice rolls back its bill while preserving the other bills", async () => {
    const [product] = await suite.db.select().from(products);
    const party = await seatedWith(venue, product!.name);
    const zone = await withTransaction(suite.db, (tx) =>
      offerProducts(tx, { zone: "counter", orderStart: "counter", paidWhen: "prepay" }),
    );
    await placedCounterBillMovedTo(venue, zone.zoneId, party);
    const [row] = await suite.db.select().from(parties).where(eq(parties.id, party.partyId));
    const body = {
      billId: party.tabId,
      expectedPartyRevision: row!.revision,
      expectedEdits: await withTransaction(suite.db, (tx) =>
        closingEditsForTest(tx, party.partyId),
      ),
      reason: "Guests left without paying",
      override: { personId: venue.adminId, pin: "1234" },
    };
    const before = snapshot();
    fault.enabled = true;
    fault.failAt = 1;
    const answer = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/parties/${party.partyId}/unpaid-departure`,
      body,
    );
    expect(fault.calls).toBe(1);
    expect(answer).toEqual({
      status: 409,
      json: { code: "fiscal.fingerprint_mismatch", params: {} },
    });
    expect(snapshot()).toEqual(before);
    expect((await suite.db.select().from(incidents)).map((row) => row.code)).toEqual([
      "fiscal.fingerprint_mismatch",
    ]);
  });
});

describe("closing a bill with nothing left to pay by paying 0.00", () => {
  it("leaves the bill open with nothing filed when its record is refused, then closes it once", async () => {
    const billId = await tabWith(venue, TORTE);
    await paid(billId, 1800);
    const press = () =>
      send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${billId}/payments`,
        closeRequest(),
      );
    const before = snapshot();
    fault.enabled = true;

    const refused = await press();

    expect(fault.calls).toBe(1);
    expect(refused).toEqual({
      status: 409,
      json: { code: "fiscal.fingerprint_mismatch", params: {} },
    });
    expect(snapshot()).toEqual(before);
    expect(await statusOf(venue, billId)).toBe("open");
    expect(filedOf(venue, billId)).toEqual([]);
    expect((await suite.db.select().from(incidents)).map((row) => row.code)).toEqual([
      "fiscal.fingerprint_mismatch",
    ]);

    fault.enabled = false;
    const closed = await press();
    const again = await press();

    const [record, ...more] = filedOf(venue, billId);
    expect(more).toEqual([]);
    expect(record).toMatchObject({ total: 1800, tendered: 1800 });
    for (const answer of [closed, again])
      expect(answer).toMatchObject({
        status: 200,
        json: { invoice: { invoiceNumber: record!.number, total: "18.00" } },
      });
    expect(await statusOf(venue, billId)).toBe("settled");
  });
});

describe("a declined Pay for items card whose table's invoice is refused", () => {
  it("leaves the card pending and records one refusal incident", async () => {
    const billId = await tabWith(venue, TORTE, TORTE);
    const [bill] = await suite.db.select().from(workingOrders).where(eq(workingOrders.id, billId));
    const lines = await suite.db
      .select({ id: workingOrderLines.id, lineTotal: workingOrderLines.lineTotal })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(workingOrderLines.lineNo);
    await paid(billId, lines[0]!.lineTotal);
    const [session] = await suite.db
      .select({ id: tillSessions.id })
      .from(tillSessions)
      .where(
        and(
          eq(tillSessions.deviceId, venue.deviceId),
          eq(tillSessions.personId, venue.operatorId),
          isNull(tillSessions.endedAt),
        ),
      );
    venue.card.failNextCollect();
    fault.enabled = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    // Putting the second Torte back would take the table's bill past this limit, so it stays on
    // its own bill and the table's bill, which its own payment covers, is issued.
    const answer = payForItems(
      {
        admission: testTradingAdmission(),
        db: suite.db,
        backend: venue.backend,
        clock: venue.clock,
        provider: venue.card,
      },
      {
        ...venue.cfg,
        origin: { ...venue.cfg.origin, deviceId: brandDeviceId(venue.deviceId) },
        simplifiedInvoiceLimit: centsToDecimal(lines[0]!.lineTotal + lines[1]!.lineTotal - 1),
      },
      billId,
      {
        submissionId: randomUUID(),
        picks: [{ lineId: lines[1]!.id }],
        partyId: bill!.partyId!,
        expectedPartyRevision: await partyRevision(bill!.partyId!),
        expectedEdits: [await readBillEditState(suite.db, billId)],
        method: "card",
        entry: "reader",
        applied: centsToDecimal(lines[1]!.lineTotal),
        tip: "0.00",
      },
      { personId: venue.operatorId, sessionId: session!.id },
      null,
    ).finally(() => warn.mockRestore());

    await expect(answer).rejects.toMatchObject({ code: "fiscal.fingerprint_mismatch" });
    expect(fault.calls).toBe(1);
    const [newBill] = await suite.db
      .select({ id: workingOrders.id })
      .from(workingOrders)
      .where(eq(workingOrders.itemsPaidFrom, billId));
    expect(
      await suite.db
        .select({ state: billPayments.state })
        .from(billPayments)
        .where(eq(billPayments.workingOrderId, newBill!.id)),
    ).toEqual([{ state: "pending" }]);
    expect((await suite.db.select().from(incidents)).map((row) => row.code)).toEqual([
      "fiscal.fingerprint_mismatch",
    ]);
  });
});
