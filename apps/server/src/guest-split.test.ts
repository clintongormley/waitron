import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { expect, it, onTestFinished, vi } from "vitest";
import {
  openVenueDatabase,
  billPayments,
  serviceCommands,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { answerCopiedBill } from "./copied-bill-answer.js";
import { createPublicMenuView } from "./customer-menu-public-view.js";
import { createCustomerMenuApp } from "./customer-menu-public.js";
import { guestBillBalance } from "./guest-table.js";
import { collectionPaymentWriter } from "./online-payment.js";
import { insertPartyBill } from "./parties.js";
import { mergeBills } from "./testing/bill-action-fixture.js";
import { observedPaymentBody } from "./testing/bill-payment-fixture.js";
import {
  inTx,
  partyRevisionOf,
  provisionBillVenue,
  seatedWith,
  send,
  takeContribution,
} from "./testing/bill-venue.js";
import { guestBuild } from "./testing/guest-build.js";
import { scanTable } from "./testing/guest-scan.js";
import { createTable } from "./testing/live-table.js";
import { setPhonePaymentForTest, setTipsForTest } from "./testing/payment-settings.js";
import { printed, reopenInPlace } from "./testing/split-after-print-fixture.js";
import { tableSnapshot } from "./testing/table-snapshot.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

const FIVE = ["Octopus", "Octopus", "Octopus", "Octopus", "Octopus"];
const origin = "https://guest.example";
const start = (people: unknown, tip: unknown = null) => ({ kind: "start", people, tip });
const change = (people: unknown) => ({ kind: "change", people });

async function table(...dishes: string[]) {
  const db = suite.db;
  const venue = await provisionBillVenue(db, { printReceipts: true });
  const { tableId, tabId: billId, partyId } = await seatedWith(venue, ...dishes);
  const phone = await scanTable(db, tableId);
  await setPhonePaymentForTest(db, true, phone.ring);
  await setTipsForTest(db, true);
  const payment = { invoiceEmailAvailable: async () => true };
  const now = () => venue.clock.now().instant;
  const view = createPublicMenuView(
    db,
    "en",
    { zoneId: venue.zoneId, now, tables: { ring: phone.ring, annotators: [] }, payment },
    venue.cfg,
  );
  onTestFinished(() => view.close());
  const app = createCustomerMenuApp(
    await guestBuild(),
    view,
    async () => true,
    () => {},
    undefined,
    async () => origin,
  );
  const post = async (body: unknown, pass = phone.pass, headers: Record<string, string> = {}) => {
    const reply = await app.request("/_order/api/split", {
      method: "POST",
      headers: {
        Origin: origin,
        Authorization: "Bearer " + pass,
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
    });
    return { status: reply.status, json: await reply.json() };
  };
  const set = (choice: unknown, submissionId: string = randomUUID(), pass = phone.pass) =>
    post({ submissionId, billId, set: choice }, pass);
  const read = async (id = billId) => {
    const result = await view.ordering!.table!(phone.pass, id);
    if ("error" in result) throw new Error(result.error);
    return result.table.bill!;
  };
  const rows = () => db.select().from(serviceCommands).where(eq(serviceCommands.scopeId, billId));
  /** As a phone's share will be saved: a contribution, and its people under the same submission. */
  const phoneShare = async (people: number, applied: number, tip = 0) => {
    const submissionId = randomUUID();
    const fingerprint = "share";
    const [row] = await db
      .insert(billPayments)
      .values({
        workingOrderId: billId,
        submissionId,
        fingerprint,
        phoneId: randomUUID(),
        source: "customer",
        kind: "contribution",
        method: "card",
        applied,
        tip,
        state: "pending",
      })
      .returning({ id: billPayments.id });
    await db.insert(serviceCommands).values({
      scopeKind: "bill",
      scopeId: billId,
      submissionId,
      kind: "guest.share",
      fingerprint,
      result: { value: { people } },
    });
    return row!.id;
  };
  return { db, venue, tableId, billId, partyId, phone, post, set, read, rows, phoneShare };
}

const refusal = (code: string, params: object = {}, status = 409) => ({
  status,
  json: { error: { code, params } },
});

it("starts a split once, and offers each person's share and tip in turn", async () => {
  const { set, read, rows, tableId, db } = await table(...FIVE);
  expect((await read()).split).toBeNull();
  const id = randomUUID();
  const split = {
    left: 3,
    shares: ["33.34", "33.33", "33.33"],
    tips: ["3.33", "3.33", "3.33"],
  };
  expect(await set(start(3, { percent: 10 }), id)).toMatchObject({
    status: 200,
    json: { table: { bill: { split } } },
  });
  expect(await set(start(3, { percent: 10 }), id)).toMatchObject({
    status: 200,
    json: { table: { bill: { split } } },
  });
  const other = await scanTable(db, tableId);
  expect(await set(start(3, { percent: 10 }), id, other.pass)).toEqual(
    refusal("submission.id_reused"),
  );
  expect(await set(start(4), id)).toEqual(refusal("submission.id_reused"));
  expect(await set(start(4), randomUUID(), other.pass)).toEqual(refusal("split.exists"));
  expect(await rows()).toMatchObject([{ kind: "guest.split", submissionId: id }]);
  expect((await read()).split).toEqual(split);
});

it("divides a typed tip, less the tips paid since on this bill and with chosen dishes", async () => {
  const { db, venue, tableId, billId, phone, set, read, phoneShare } = await table(
    ...FIVE,
    "Croquettes",
  );
  await takeContribution(venue, billId, "10.00", { method: "card", tip: "2.00" });
  await set(start(3, { amount: "10.00" }));
  expect((await read()).split).toMatchObject({ tips: ["3.34", "3.33", "3.33"] });
  await phoneShare(1, 3334, 600);
  expect((await read()).split).toEqual({
    left: 2,
    shares: ["33.33", "33.33"],
    tips: ["2.00", "2.00"],
  });
  const other = await scanTable(db, tableId);
  const [dish] = await db
    .select({ id: workingOrderLines.id })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId))
    .orderBy(workingOrderLines.lineNo);
  const page = { state: "pending" as const, checkoutId: randomUUID(), declined: false, url: "u" };
  const write = collectionPaymentWriter(
    {
      db,
      cfg: venue.cfg,
      backend: venue.backend,
      clock: venue.clock,
      admission: testTradingAdmission(),
      invoiceEmailAvailable: async () => true,
    },
    phone.ring,
    {
      provider: "sumup",
      initiate: async () => page,
      lookup: async () => page,
      cancel: async () => "cancelled" as const,
    },
  );
  expect(
    await write(
      other.pass,
      {
        submissionId: randomUUID(),
        table: {
          billId,
          what: { kind: "dishes", lines: [{ lineId: dish!.id, quantity: 1 }] },
          toBill: "20.00",
          tip: "1.00",
          receipt: { kind: "email", email: "guest@example.org", language: "en" },
        },
      },
      origin,
    ),
  ).toMatchObject({ payment: { state: "waiting" } });
  expect((await read()).split).toEqual({
    left: 2,
    shares: ["23.33", "23.33"],
    tips: ["1.50", "1.50"],
  });
  await setTipsForTest(db, false);
  expect((await read()).split).toMatchObject({ left: 2, tips: ["0.00", "0.00"] });
});

it("holds a person while their payment is live, and counts one for a till share only", async () => {
  const { db, venue, billId, set, read, phoneShare } = await table(...FIVE);
  await set(start(5));
  const held = await phoneShare(2, 4000);
  expect((await read()).split).toMatchObject({ left: 3, shares: ["20.00", "20.00", "20.00"] });
  await db
    .update(billPayments)
    .set({ state: "failed", failedAt: new Date().toISOString() })
    .where(eq(billPayments.id, held));
  expect((await read()).split).toMatchObject({ left: 5 });
  await takeContribution(venue, billId, "10.00");
  expect((await read()).split).toMatchObject({ left: 5, shares: Array(5).fill("18.00") });
  const path = `/api/working-orders/${billId}/payments`;
  const share = await observedPaymentBody(db, path, {
    submissionId: randomUUID(),
    kind: "share",
    shareOf: 5,
    method: "cash",
    tendered: "18.00",
    applied: "18.00",
    tip: "0.00",
  });
  expect(await send(venue.app, venue.cookie, "POST", path, share)).toMatchObject({ status: 200 });
  expect((await read()).split).toMatchObject({ left: 4, shares: Array(4).fill("18.00") });
});

it("changes who is left, keeping the tip, even after the clock goes back", async () => {
  const { set, read, rows, phoneShare } = await table(...FIVE);
  expect(await set(change(2))).toEqual(refusal("split.none"));
  await set(start(4, { amount: "10.00" }));
  await phoneShare(1, 2500, 100);
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() - 60_000 });
  onTestFinished(() => void vi.useRealTimers());
  expect(await set(change(2))).toMatchObject({
    status: 200,
    json: { table: { bill: { split: { left: 2, shares: ["37.50", "37.50"] } } } },
  });
  expect((await read()).split).toMatchObject({ left: 2, tips: ["4.50", "4.50"] });
  expect(await set(change(1))).toMatchObject({ status: 200 });
  expect((await read()).split).toEqual({ left: 1, shares: ["75.00"], tips: ["9.00"] });
  const totals = (await rows()).flatMap(({ kind, result }) =>
    kind === "guest.split" ? [(result.value as { total: number }).total] : [],
  );
  expect(totals.sort()).toEqual([2, 3, 4]);
});

it("ends when nobody is left or less than a cent each is owed, and can start again", async () => {
  const { venue, billId, set, read, phoneShare } = await table(...FIVE);
  await set(start(2));
  await phoneShare(2, 5000);
  expect((await read()).split).toBeNull();
  expect(await set(change(2))).toEqual(refusal("split.none"));
  await set(start(3));
  expect((await read()).split).toMatchObject({ left: 3 });
  await takeContribution(venue, billId, "49.98");
  expect(await read()).toMatchObject({ owed: "0.02", split: null });
  expect(await set(start(3))).toEqual(refusal("request.invalid", { field: "set.people" }, 400));
  expect(await set(start(2))).toMatchObject({ status: 200 });
  expect((await read()).split).toMatchObject({ shares: ["0.01", "0.01"] });
});

it.each([
  [{ set: start(1) }, "set.people"],
  [{ set: start(1000) }, "set.people"],
  [{ set: start(2.5) }, "set.people"],
  [{ set: change(0) }, "set.people"],
  [{ set: change("2") }, "set.people"],
  [{ set: { kind: "start", people: 2 } }, "set.tip"],
  [{ set: start(2, { percent: 101 }) }, "set.tip"],
  [{ set: start(2, { percent: "10" }) }, "set.tip"],
  [{ set: start(2, { amount: "1" }) }, "set.tip"],
  [{ set: { kind: "end" } }, "set"],
  [{ set: null }, "set"],
  [{ submissionId: "one" }, "submissionId"],
  [{ billId: null }, "billId"],
  [{ billId: "unknown" }, "billId"],
])("refuses %j as a malformed %s", async (over, field) => {
  const { db, billId, post } = await table("Octopus");
  const before = await tableSnapshot(db);
  const body = { submissionId: randomUUID(), billId, set: start(2), ...over };
  expect(await post(body)).toEqual(refusal("request.invalid", { field }, 400));
  expect(await tableSnapshot(db)).toEqual(before);
});

it("answers only a signed visit on the menu's own page", async () => {
  const { post, billId } = await table("Octopus");
  const body = { submissionId: randomUUID(), billId, set: start(2) };
  expect(await post(body, undefined, { Origin: "https://other.example" })).toEqual(
    refusal("request.foreign", {}, 403),
  );
  expect(await post(body, "invalid")).toEqual(refusal("pass.invalid", {}, 401));
});

it.each(["printed", "reopened", "copied", "tips off", "not offered"])(
  "refuses a split on a bill %s, writing nothing",
  async (state) => {
    const { db, venue, billId, partyId, set, read } = await table("Octopus");
    if (state === "tips off") {
      await setTipsForTest(db, false);
      expect(await set(start(2, { percent: 0 }))).toMatchObject({ status: 200 });
      await db.delete(serviceCommands).where(eq(serviceCommands.kind, "guest.split"));
    } else if (state === "not offered") await setPhonePaymentForTest(db, false);
    else {
      expect(await set(start(2))).toMatchObject({ status: 200 });
      if (state === "copied") await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
      else await printed(venue, { partyId, tabId: billId });
      if (state === "reopened") expect((await reopenInPlace(venue, billId)).status).toBe(200);
    }
    expect((await read()).split).toBeNull();
    const before = await tableSnapshot(db);
    expect(await set(start(2, { amount: "1.00" }))).toEqual(
      state === "copied"
        ? refusal("copied_bill.unanswered")
        : state === "tips off"
          ? refusal("bill.tip_not_allowed")
          : state === "not offered"
            ? refusal("payment.not_offered")
            : refusal("bill.closed", { billId }),
    );
    expect(await tableSnapshot(db)).toEqual(before);
  },
);

it.each(["restore", "emergency_switch"] as const)(
  "forgets a copied bill's split after a %s, also once staff answer normal",
  async (marking) => {
    const { venue, billId, set, read, rows } = await table("Octopus");
    await set(start(2));
    await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, marking));
    await inTx(venue, async (tx) => {
      const [bill] = await tx.select().from(workingOrders).where(eq(workingOrders.id, billId));
      const request = {
        expectedRevision: bill!.revision,
        expectedEdit: await readBillEditState(tx, billId),
        answer: "normal" as const,
      };
      const deps = { ...venue, admission: testTradingAdmission() };
      await answerCopiedBill(tx, deps, venue.cfg, billId, request, venue.operatorId);
    });
    expect((await read()).split).toBeNull();
    expect(await rows()).toEqual([]);
    expect(await set(start(2))).toMatchObject({ status: 200 });
  },
);

it("keeps the split when the party moves, and the remaining bill's when bills merge", async () => {
  const { venue, billId, partyId, set, post, read } = await table(...FIVE);
  await set(start(3));
  const other = await inTx(venue, (tx) => createTable(tx, { label: "Door", zoneId: venue.zoneId }));
  const moved = await send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/move`, {
    toTableId: other.id,
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, billId))],
    expectedPartyRevision: await partyRevisionOf(venue, billId),
    otherPartyId: null,
  });
  expect(moved.status, JSON.stringify(moved.json)).toBe(200);
  const spare = await inTx(venue, (tx) => insertPartyBill(tx, venue.cfg, partyId));
  const command = {
    operatorId: venue.operatorId,
    expectedPartyRevision: await partyRevisionOf(venue, billId),
  };
  await inTx(venue, (tx) => mergeBills(tx, venue.cfg, billId, spare, command));
  expect((await read()).split).toMatchObject({ left: 3 });
  expect(await post({ submissionId: randomUUID(), billId: spare, set: start(2) })).toEqual(
    refusal("bill.closed", { billId: spare }),
  );
});

it("keeps the split in the venue's database file", async () => {
  const { db, venue, billId, set, read } = await table(...FIVE);
  await set(start(3, { percent: 10 }));
  const folder = await mkdtemp(join(tmpdir(), "guest-split-"));
  onTestFinished(() => rm(folder, { recursive: true }));
  db.run(sql`vacuum into ${join(folder, "venue.db")}`);
  const { venue: copy, close } = await openVenueDatabase(folder);
  onTestFinished(close);
  const { split } = await copy.withReadTransaction((tx) =>
    guestBillBalance(tx, { billId, number: 1, name: null }, new Date(), venue.zoneId),
  );
  expect(split).toMatchObject({ left: 3 });
  expect(split).toEqual((await read()).split);
});
