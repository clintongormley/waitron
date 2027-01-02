import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { billReopenings, parties, sales, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal, saleId as brandSaleId, type SaleId } from "@waitron/shared";
import { isLeftUnpaid, leftUnpaidPartyClosed } from "./bill-reopen-state.js";
import { readCounterBill } from "./close-without-paying-counter.js";
import { dueTables, dueUnpaid } from "./day-close-finish.js";
import { readFindBill, readFindBills } from "./find-bill-bills.js";
import { parseBillsQuery } from "./find-bill-query.js";
import { leftUnservedByDayClose } from "./left-by-day-close.js";
import { readCurrentOrders } from "./order-group-reads.js";
import { fireHeldLine } from "./order-group-release.js";
import { readOrderDetail } from "./orders-detail.js";
import { listOrders } from "./orders-list.js";
import { readBillsOfParties } from "./parties.js";
import { readFamilyBills } from "./party-close.js";
import { handedOver, servedOrCharged } from "./served-dishes.js";
import {
  closeBillHelpers,
  setupCloseVenue,
  type CloseBill,
  type CloseVenue,
} from "./testing/close-without-paying-fixture.js";
import { printOrderForTest } from "./testing/issue-order.js";
import { moveBill } from "./testing/move-bill-fixture.js";
import { commandFor, counterOrder, inTx, nextMillisecond } from "./testing/party-venue.js";
import { specDeps } from "./testing/set-menu-spec-fixture.js";
import { insertDeparture, stopDepartureKitchen } from "./unpaid-departure.js";
import { listCounterWaiting } from "./working-order-counter.js";
import { listTablesWithState } from "./working-order-table-state.js";

let at: CloseVenue;
useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    at = await setupCloseVenue(db);
  },
});
const { print, rowNamed, seated, sendDishes, serve } = closeBillHelpers(() => at);
const run = <T>(fn: Parameters<typeof inTx<T>>[1]) => inTx(at.spec.venue, fn);

/** What happens to the printed bill `billId` once its guests have gone. */
function printedBill(billId: string, partyId: string | null, saleId: SaleId) {
  const by = at.spec.venue.operator.personId;
  const setStatus = (status: "open" | "placed") =>
    run((tx) => tx.update(workingOrders).set({ status }).where(eq(workingOrders.id, billId)));
  return {
    billId,
    leave: (reason: string, byDayClose = false) =>
      run((tx) =>
        insertDeparture(tx, billId, saleId, decimal("12.00"), {
          partyId,
          reason,
          recordedBy: byDayClose ? null : by,
          authorizedBy: byDayClose ? null : by,
          source: byDayClose ? "business_day_close" : "dashboard",
          deviceId: null,
        }),
      ),
    async reopen() {
      await run((tx) =>
        tx.insert(billReopenings).values({
          workingOrderId: billId,
          reopenedAt: new Date().toISOString(),
          reopenedBy: by,
          statusBefore: "placed",
          reopenedVersionId: saleId,
          partyAtReopening: partyId,
        }),
      );
      await setStatus("open");
    },
    async closeAgain() {
      await run((tx) =>
        tx
          .update(billReopenings)
          .set({ closedAt: new Date().toISOString(), closedBy: by, closedHow: "unchanged" })
          .where(eq(billReopenings.workingOrderId, billId)),
      );
      await setStatus("placed");
    },
  };
}

async function tableBill(release: "fire" | "hold" = "fire", dishes = [{ name: "Burger" }]) {
  const bill: CloseBill = await seated();
  await sendDishes(bill, dishes, release);
  return { ...bill, ...printedBill(bill.tabId, bill.partyId, await print(bill)) };
}

async function counterBill() {
  const { venue } = at.spec;
  const billId = await counterOrder(venue, "Burger");
  await printOrderForTest(specDeps(at.spec), venue.cfg, billId, venue.operator.personId);
  const [sale] = await run((tx) =>
    tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, billId)),
  );
  return printedBill(billId, null, brandSaleId(sale!.id));
}

it("shows a reopened bill's dishes in its table's current orders", async () => {
  const bill = await tableBill();
  const dishes = () =>
    run(async (tx) => {
      const { groups, ungrouped } = await readCurrentOrders(tx, bill.partyId);
      return [...groups.flatMap(({ rows }) => rows), ...ungrouped].map(({ name }) => name);
    });
  await bill.leave("first");
  expect(await dishes()).toEqual([]);
  await bill.reopen();
  expect(await dishes()).toEqual(["Burger"]);
  await bill.closeAgain();
  await bill.leave("second");
  expect(await dishes()).toEqual([]);
});

it("lists a reopened bill in Bills as not left, and one left twice once", async () => {
  const bill = await tableBill();
  const read = () =>
    run(async (tx) => {
      const { departedAt, collectionStatus } = await readFindBill(tx, bill.billId);
      return { left: departedAt !== null, collectionStatus };
    });
  await bill.leave("first");
  expect(await read()).toEqual({ left: true, collectionStatus: "left_without_paying" });
  await bill.reopen();
  expect(await read()).toMatchObject({ left: false });
  await bill.closeAgain();
  expect(await read()).toEqual({ left: false, collectionStatus: "waiting_for_payment" });
  await bill.leave("second");
  const { rows } = await run((tx) => readFindBills(tx, parseBillsQuery(new URLSearchParams())));
  expect(
    rows
      .filter(({ workingOrderId }) => workingOrderId === bill.billId)
      .map(({ collectionStatus }) => collectionStatus),
  ).toEqual(["left_without_paying"]);
});

it("keeps a reopened Counter order waiting at the Counter", async () => {
  const bill = await counterBill();
  const waiting = async () =>
    (await listCounterWaiting({ db: at.spec.venue.db })).some(({ id }) => id === bill.billId);
  await bill.leave("first");
  expect(await waiting()).toBe(false);
  await bill.reopen();
  expect(await waiting()).toBe(false);
  await bill.closeAgain();
  expect(await waiting()).toBe(true);
  await bill.leave("second");
  expect(await waiting()).toBe(false);
});

it("lists a reopened bill in Orders as not left, and one left twice once", async () => {
  const bill = await tableBill();
  const listed = () =>
    run(async (tx) => {
      const page = await listOrders(tx, {
        status: "all",
        dates: "any",
        credited: false,
        limit: 50,
        scope: "all",
        ids: [bill.billId],
      });
      return page.rows.map(({ status, departedAt }) => ({ status, left: departedAt !== null }));
    });
  await bill.leave("first");
  expect(await listed()).toEqual([{ status: "left_without_paying", left: true }]);
  await bill.reopen();
  expect(await listed()).toEqual([{ status: "open", left: false }]);
  await bill.closeAgain();
  expect(await listed()).toEqual([{ status: "waiting_for_payment", left: false }]);
  await bill.leave("second");
  expect(await listed()).toEqual([{ status: "left_without_paying", left: true }]);
});

it("shows an order's departure only while it stands, and the latest of two", async () => {
  const bill = await tableBill();
  const reason = async () =>
    (await run((tx) => readOrderDetail(tx, bill.billId, "all", false))).departure?.reason;
  await bill.leave("first");
  expect(await reason()).toBe("first");
  await bill.reopen();
  expect(await reason()).toBeUndefined();
  await bill.closeAgain();
  await bill.leave("second");
  expect(await reason()).toBe("second");
});

it("reads a reopened bill among its party's as not left, and one left twice once", async () => {
  const bill = await tableBill();
  const family = () => run((tx) => readFamilyBills(tx, [bill.partyId]));
  const row = { id: bill.billId, lines: 1 };
  await bill.leave("first");
  expect(await family()).toEqual([{ ...row, status: "placed", leftUnpaid: true }]);
  await bill.reopen();
  expect(await family()).toEqual([{ ...row, status: "open", leftUnpaid: false }]);
  await bill.closeAgain();
  await bill.leave("second");
  expect(await family()).toEqual([{ ...row, status: "placed", leftUnpaid: true }]);
});

it("sends a reopened bill's held dish to the kitchen, and refuses one left again", async () => {
  const { venue } = at.spec;
  const bill = await tableBill("hold", [{ name: "Burger" }, { name: "Red wine bottle" }]);
  const fire = async (name: string) => {
    const { id } = await rowNamed(bill, name);
    const command = await commandFor(venue, bill.partyId);
    await run((tx) =>
      fireHeldLine(tx, venue.cfg, bill.partyId, id, {
        ...command,
        submissionId: crypto.randomUUID(),
      }),
    );
  };
  const refusal = { code: "tab.not_open", params: { tabId: bill.billId } };
  await bill.leave("first");
  await expect(fire("Burger")).rejects.toMatchObject(refusal);
  await bill.reopen();
  await fire("Burger");
  await bill.closeAgain();
  await bill.leave("second");
  await expect(fire("Red wine bottle")).rejects.toMatchObject(refusal);
});

it("answers a reopened bill as not left unpaid, its party open or closed", async () => {
  const bill = await tableBill();
  await run((tx) =>
    tx
      .update(parties)
      .set({ state: "closed", closedAt: new Date().toISOString() })
      .where(eq(parties.id, bill.partyId)),
  );
  const answers = () =>
    run(async (tx) => ({
      left: await isLeftUnpaid(tx, bill.billId),
      partyClosed: await leftUnpaidPartyClosed(tx, bill.billId, bill.partyId),
    }));
  await bill.leave("first");
  expect(await answers()).toEqual({ left: true, partyClosed: true });
  await bill.reopen();
  expect(await answers()).toEqual({ left: false, partyClosed: false });
  await bill.closeAgain();
  await bill.leave("second");
  expect(await answers()).toEqual({ left: true, partyClosed: true });
});

it("closes a reopened bill at the day's end before it frees the table, once", async () => {
  const bill = await tableBill();
  const rule = {
    dayStartedAt: new Date(Date.now() + 86_400_000),
    venueClock: { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] },
  };
  const due = () =>
    run(async (tx) => ({
      bills: (await dueUnpaid(tx, rule, bill.billId)).map(({ id }) => id),
      tables: dueTables(tx, rule, bill.partyId),
    }));
  await bill.leave("first");
  expect(await due()).toEqual({ bills: [], tables: [bill.partyId] });
  await bill.reopen();
  await bill.closeAgain();
  expect(await due()).toEqual({ bills: [bill.billId], tables: [] });
  await bill.leave("second");
  expect(await due()).toEqual({ bills: [], tables: [bill.partyId] });
});

it("hands over a bill moved to the Counter only while it is left", async () => {
  const { venue } = at.spec;
  const handedOverOnMove = async (bill: Awaited<ReturnType<typeof tableBill>>) => {
    const { expectedPartyRevision, operatorId } = await commandFor(venue, bill.partyId);
    const to = { counter: { zoneId: venue.counter.zoneId } };
    const options = { partyId: bill.partyId, expectedPartyRevision, operatorId };
    await run((tx) => moveBill(tx, venue.cfg, bill.billId, to, options));
    const [row] = await run((tx) =>
      tx
        .select({ collectedAt: workingOrders.collectedAt })
        .from(workingOrders)
        .where(eq(workingOrders.id, bill.billId)),
    );
    return row!.collectedAt !== null;
  };
  const [left, reopened, leftAgain] = [await tableBill(), await tableBill(), await tableBill()];
  for (const bill of [left, reopened, leftAgain]) await bill.leave("first");
  for (const bill of [reopened, leftAgain]) {
    await bill.reopen();
    await bill.closeAgain();
  }
  await leftAgain.leave("second");
  expect(await handedOverOnMove(left)).toBe(true);
  expect(await handedOverOnMove(reopened)).toBe(false);
  expect(await handedOverOnMove(leftAgain)).toBe(true);
});

it("answers for the day's end only while its departure stands", async () => {
  const bill = await tableBill();
  const byDayClose = () =>
    run((tx) => leftUnservedByDayClose(tx, bill.billId, at.spec.venue.cfg.nodeId));
  await bill.leave("first", true);
  expect(await byDayClose()).toBe(true);
  await bill.reopen();
  expect(await byDayClose()).toBe(false);
  await bill.closeAgain();
  await bill.leave("second");
  expect(await byDayClose()).toBe(false);
});

it("reads a reopened Counter order as not left, and one left twice once", async () => {
  const bill = await counterBill();
  const read = async () => {
    const { leftUnpaid, lines } = await run((tx) => readCounterBill(tx, bill.billId));
    return { leftUnpaid, lines };
  };
  await bill.leave("first");
  expect(await read()).toEqual({ leftUnpaid: true, lines: 1 });
  await bill.reopen();
  expect(await read()).toEqual({ leftUnpaid: false, lines: 1 });
  await bill.closeAgain();
  await bill.leave("second");
  expect(await read()).toEqual({ leftUnpaid: true, lines: 1 });
});

it("counts a reopened bill's dishes on its table", async () => {
  const bill = await tableBill();
  const lines = async () =>
    (await run((tx) => listTablesWithState(tx))).find(({ party }) => party?.id === bill.partyId)!
      .tabLineCount;
  await bill.leave("first");
  expect(await lines()).toBeUndefined();
  await bill.reopen();
  expect(await lines()).toBe(1);
  await bill.closeAgain();
  await bill.leave("second");
  expect(await lines()).toBeUndefined();
});

it("shows a reopened bill at its table as not left, and one left twice once", async () => {
  const bill = await tableBill();
  const shown = async () =>
    (await run((tx) => readBillsOfParties(tx, [bill.partyId])))
      .get(bill.partyId)!
      .map(({ leftUnpaid, lines }) => ({ leftUnpaid, lines }));
  await bill.leave("first");
  expect(await shown()).toEqual([{ leftUnpaid: true, lines: 1 }]);
  await bill.reopen();
  expect(await shown()).toEqual([{ leftUnpaid: false, lines: 1 }]);
  await bill.closeAgain();
  await bill.leave("second");
  expect(await shown()).toEqual([{ leftUnpaid: true, lines: 1 }]);
});

it("counts only the dish served on a bill left twice, once", async () => {
  const { venue } = at.spec;
  const bill = await tableBill("fire", [{ name: "Burger" }, { name: "Red wine bottle" }]);
  await serve(bill, "Burger");
  const served = () =>
    run(async (tx) => (await servedOrCharged(tx, bill.billId)).map(({ dishName }) => dishName));
  await bill.leave("first");
  await run(async (tx) => {
    await stopDepartureKitchen(tx, venue.cfg, [bill.billId], venue.operator.personId, true);
    await tx
      .update(workingOrders)
      .set({ collectedAt: new Date().toISOString() })
      .where(eq(workingOrders.id, bill.billId));
  });
  expect(await served()).toEqual(["Burger"]);
  await bill.reopen();
  expect(await served()).toEqual(["Burger"]);
  await bill.closeAgain();
  await nextMillisecond();
  await bill.leave("second");
  expect(await run((tx) => handedOver(tx, bill.billId))).toBe(false);
  expect(await served()).toEqual(["Burger"]);
});
