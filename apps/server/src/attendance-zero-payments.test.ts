import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { testTradingAdmission } from "./testing/trading-admission.js";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { closeZeroBill } from "./bill-payments.js";
import { takeReaderBillPayment } from "./bill-reader-payment.js";
import { readBillEditState } from "./bill-editing.js";
import { newId, parties, tenders, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";

import { updateProduct } from "@waitron/menu";
import { FakePaymentProvider } from "@waitron/payments/src/testing/fake-provider.js";
import { payments } from "@waitron/payments";
import { staffActivity } from "@waitron/workforce";
import { recordAttendanceFact, type AttendanceRecorder } from "./attendance-capture.js";
import { republishMenus } from "./testing/publish-menu.js";
import {
  setupPartyVenue,
  seat,
  order,
  placeByHand,
  OPERATOR,
  type PartyVenue,
} from "./testing/party-venue.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { openTillSession } from "./testing/session-device.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
let v: PartyVenue, collector: { personId: string; sessionId: string };
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-01-05T10:00:00Z"));
  await seedPersons(suite.db, {
    id: OPERATOR,
    displayName: "Invoice author",
    pinHash: "scrypt$00$00",
  });
  v = await setupPartyVenue(suite.db);

  const [worker] = await seedPersons(suite.db, {
    displayName: "Actual collector",
    pinHash: "scrypt$00$00",
  });
  collector = {
    personId: worker!.id,
    sessionId: await openTillSession(suite.db, {
      deviceId: v.cfg.origin.deviceId,
      personId: worker!.id,
    }),
  };
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});
const deps = (attendance: AttendanceRecorder | undefined = recordAttendanceFact) => ({
  db: suite.db,
  backend: v.backend,
  clock: v.clock,
  attendance,
});
function at(instant = "2026-01-05T11:00:00.987Z") {
  const reading = v.clock.now();
  vi.spyOn(v.clock, "now").mockReturnValue({ ...reading, instant: new Date(instant) });
}
const operations = () => suite.db.select().from(staffActivity);
function evidence() {
  return { personId: collector.personId, lastAt: "2026-01-05T11:00:00.000Z" };
}
async function bill(issued = false) {
  const { tabId } = await seat(v, await v.table("Attendance collection"));
  await order(v, tabId, "Burger");
  await placeByHand(v, tabId);
  if (issued)
    await issueOrderInvoice(
      { ...deps(), admission: testTradingAdmission() },
      v.cfg,
      tabId,
      OPERATOR,
    );
  return tabId;
}

describe("a human zero-owing command remains attendance evidence", () => {
  async function freeProduct() {
    await withTransaction(suite.db, async (tx) => {
      await updateProduct(tx, v.productId("Burger"), { unitPrice: "0.00" });
      await republishMenus(tx);
    });
  }
  async function zeroBill(issued = false) {
    await freeProduct();
    return bill(issued);
  }
  async function noMoney() {
    expect(await suite.db.select().from(tenders)).toEqual([]);
    expect(await suite.db.select().from(payments)).toEqual([]);
    const { rows } = await suite.db.execute<{ n: number }>(
      sql`select count(*) as n from drawer_opens`,
    );
    expect(rows).toEqual([{ n: 0 }]);
  }
  it("records staff activity once when the bill route closes an issued zero bill", async () => {
    const id = await zeroBill(true);
    at();
    const req = {
      expectedEdit: await readBillEditState(suite.db, id),
      submissionId: newId(),
      kind: "contribution" as const,
      amount: "0.00",
      method: "cash" as const,
      tendered: "20.00",
      applied: "0.00",
      tip: "0.00",
    };
    const fiscal = { ...deps(), admission: testTradingAdmission() };
    const closed = await closeZeroBill(fiscal, v.cfg, id, req, collector);
    expect(closed.invoice).toMatchObject({ total: "0.00", tender: { method: "unpaid" } });
    expect(await operations()).toMatchObject([evidence()]);
    await noMoney();
    expect(await suite.db.select({ stopped: parties.quietSettledAt }).from(parties)).toEqual([
      { stopped: null },
    ]);

    vi.spyOn(v.clock, "now").mockImplementation(() => {
      throw new Error("New clock unavailable");
    });
    expect(await closeZeroBill(fiscal, v.cfg, id, req, v.operator)).toEqual(closed);
    expect(await operations()).toMatchObject([evidence()]);
  });
  it.each(["issued", "placed", "retrieved", "counter"] as const)(
    "records an integrated %s zero-owing action without a charge",
    async (path) => {
      let id: string;
      if (path === "counter") {
        await freeProduct();
        id = newId();
      } else if (path === "retrieved") {
        await freeProduct();
        const seated = await seat(v, await v.table("Zero retrieved"));
        await order(v, seated.tabId, "Burger");
        id = seated.tabId;
      } else id = await zeroBill(path === "issued");
      const provider = new FakePaymentProvider(suite.db);
      const integrated = { ...deps(), provider };
      const basket =
        path === "counter"
          ? {
              zoneId: v.counter.zoneId,
              lines: [{ menuItemId: v.counterItem("Burger"), quantity: "1" }],
            }
          : undefined;
      const req = {
        submissionId: id,
        expectedEdit: basket === undefined ? await readBillEditState(suite.db, id) : null,
        method: "card" as const,
        entry: "reader" as const,
        applied: "0.00",
        tip: "0.00",
      };
      at();
      const fiscal = { ...integrated, admission: testTradingAdmission() };
      const pay = (operator: typeof collector) =>
        basket === undefined
          ? closeZeroBill(
              fiscal,
              v.cfg,
              id,
              { ...req, kind: "contribution", amount: "0.00" },
              operator,
            )
          : takeReaderBillPayment(
              fiscal,
              v.cfg,
              id,
              { ...req, kind: "share", shareOf: 1 },
              operator,
              basket,
            );
      const result = await pay(collector);
      expect(result.outcome).toBe("settled");
      expect(result.invoice).toMatchObject({ total: "0.00", tender: { method: "unpaid" } });
      expect(provider.collectCalls).toEqual([]);
      expect(await operations()).toMatchObject([evidence()]);
      await noMoney();
      vi.spyOn(v.clock, "now").mockImplementation(() => {
        throw new Error("New clock unavailable");
      });
      expect(await pay(v.operator)).toEqual(result);
      expect(await operations()).toMatchObject([evidence()]);
    },
  );
});
