import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { billReopenings, sales, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal, saleId as brandSaleId, type SaleId } from "@waitron/shared";
import { readFindBill, readFindBills } from "./find-bill-bills.js";
import { parseBillsQuery } from "./find-bill-query.js";
import { readCurrentOrders } from "./order-group-reads.js";
import { readOrderDetail } from "./orders-detail.js";
import { listOrders } from "./orders-list.js";
import { readFamilyBills } from "./party-close.js";
import {
  closeBillHelpers,
  setupCloseVenue,
  type CloseBill,
  type CloseVenue,
} from "./testing/close-without-paying-fixture.js";
import { printOrderForTest } from "./testing/issue-order.js";
import { counterOrder, inTx } from "./testing/party-venue.js";
import { specDeps } from "./testing/set-menu-spec-fixture.js";
import { insertDeparture } from "./unpaid-departure.js";
import { listCounterWaiting } from "./working-order-counter.js";

let at: CloseVenue;
useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    at = await setupCloseVenue(db);
  },
});
const { print, seated, sendDishes } = closeBillHelpers(() => at);
const run = <T>(fn: Parameters<typeof inTx<T>>[1]) => inTx(at.spec.venue, fn);

/** What happens to the printed bill `billId` once its guests have gone. */
function printedBill(billId: string, partyId: string | null, saleId: SaleId) {
  const by = at.spec.venue.operator.personId;
  const setStatus = (status: "open" | "placed") =>
    run((tx) => tx.update(workingOrders).set({ status }).where(eq(workingOrders.id, billId)));
  return {
    billId,
    leave: (reason: string) =>
      run((tx) =>
        insertDeparture(tx, billId, saleId, decimal("12.00"), {
          partyId,
          reason,
          recordedBy: by,
          authorizedBy: by,
          source: "dashboard",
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

async function tableBill() {
  const bill: CloseBill = await seated();
  await sendDishes(bill, [{ name: "Burger" }]);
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
