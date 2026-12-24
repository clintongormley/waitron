import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { createPublicMenuView } from "./customer-menu-public-view.js";
import { billPayments, floorZones } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { payments } from "@waitron/payments";
import { decimal } from "@waitron/shared";
import { provisionBillVenue, seatedWith, takeCashContribution } from "./testing/bill-venue.js";
import { scanTable } from "./testing/guest-scan.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { collectionPaymentWriter, reserveOnlinePayment } from "./online-payment.js";
import "./errors.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

it("two phones press Everything after a waiter takes cash", async () => {
  const db = suite.db;
  const venue = await provisionBillVenue(db);
  const { tableId, tabId: workingOrderId } = await seatedWith(venue, "Octopus");
  await takeCashContribution(venue, workingOrderId, "3.50");
  const left = await scanTable(db, tableId);
  const right = await scanTable(db, tableId);
  const deps = {
    db,
    backend: venue.backend,
    clock: venue.clock,
    admission: testTradingAdmission(),
    invoiceEmailAvailable: async () => true,
  };
  const ids = [randomUUID(), randomUUID()] as const;
  const pay = (phone: typeof left, submissionId: string, language = "en", amount = "16.50") =>
    reserveOnlinePayment(deps, venue.cfg, {
      workingOrderId,
      submissionId,
      applied: decimal(amount),
      tip: decimal("0.00"),
      receiptEmail: "first@example.org",
      visit: { ring: phone.ring, pass: phone.pass, language },
    });
  await expect(pay(left, randomUUID(), "en", "20.00")).rejects.toMatchObject({
    code: "payment.amount_changed",
    params: { owed: "16.50" },
  });
  const attempts = await Promise.allSettled([pay(left, ids[0]), pay(right, ids[1])]);
  const winner = attempts[0].status === "fulfilled" ? 0 : 1;
  const result = attempts[winner];
  if (result.status === "rejected") throw result.reason;
  const saved = result.value;
  const id = ids[winner];
  const [first, other] = winner === 0 ? ([left, right] as const) : ([right, left] as const);
  expect(attempts[1 - winner]).toMatchObject({
    status: "rejected",
    reason: { code: "payment.amount_changed", params: { owed: "0.00" } },
  });
  expect(saved.created).toBe(true);
  await expect(pay(first, id)).resolves.toEqual({ ...saved, created: false });
  await expect(pay(first, id, "es")).rejects.toMatchObject({ code: "submission.id_reused" });
  await expect(pay(other, id)).rejects.toMatchObject({ code: "submission.id_reused" });
  await expect(pay(first, randomUUID())).rejects.toMatchObject({
    code: "payment.in_progress",
    params: { paymentId: saved.paymentRef },
  });
  const visit = await first(workingOrderId);
  if ("error" in visit) throw new Error(visit.error);
  expect(
    (await db.select().from(billPayments)).filter((row) => row.source === "customer"),
  ).toMatchObject([{ phoneId: visit.phoneId, applied: 1650, tip: 0, state: "pending" }]);
  const url = `/api/working-orders/${workingOrderId}/payments`;
  const headers = { cookie: venue.cookie };
  const cancel = (cookie: string) =>
    venue.app.request(`${url}/${id}/cancel`, { method: "POST", headers: { cookie } });
  expect((await cancel(venue.cookieNoCard)).status).toBe(403);
  expect(await (await cancel(venue.cookie)).json()).toEqual({ outcome: "requested" });
  expect(await db.select().from(payments)).toMatchObject([
    { paymentRef: saved.paymentRef, cancelRequestedAt: expect.any(String) },
  ]);
  expect(await (await venue.app.request(url, { headers })).json()).toMatchObject({
    payments: expect.arrayContaining([
      expect.objectContaining({ submissionId: id, entry: "online", state: "pending" }),
    ]),
  });
});

it("only the payer sees the checkout link and can stop the payment", async () => {
  const db = suite.db;
  const venue = await provisionBillVenue(db);
  const { tableId, tabId: billId } = await seatedWith(venue, "Octopus");
  const payer = await scanTable(db, tableId);
  const other = await scanTable(db, tableId);
  const page = {
    state: "pending" as const,
    checkoutId: randomUUID(),
    declined: false,
    url: "https://example.org/pay",
  };
  const write = collectionPaymentWriter(
    {
      db,
      cfg: venue.cfg,
      backend: venue.backend,
      clock: venue.clock,
      admission: testTradingAdmission(),
      invoiceEmailAvailable: async () => true,
    },
    payer.ring,
    {
      provider: "sumup",
      initiate: async () => page,
      lookup: async () => page,
      cancel: async () => "cancelled",
    },
  );
  const origin = "https://example.org";
  const press = {
    submissionId: randomUUID(),
    table: {
      billId,
      what: { kind: "everything" },
      toBill: "20.00",
      tip: "0.00",
      receipt: { kind: "email", email: "first@example.org", language: "en" },
    },
  } as const;
  const result = await write(payer.pass, press, origin);
  expect(result).toMatchObject({
    payment: { state: "waiting", payUrl: page.url, amount: "20.00", stopsAt: expect.any(String) },
  });
  if (!result || !("payment" in result)) throw new Error("Missing payment");
  await db.update(floorZones).set({ tableOrdering: "once_seated" });
  const view = createPublicMenuView(db, "en", {
    zoneId: venue.zoneId,
    now: () => venue.clock.now().instant,
    tables: { ring: payer.ring, annotators: [] },
  });
  const balance = { paid: "0.00", waiting: "20.00", owed: "0.00" };
  try {
    const read = view.ordering!.table!;
    expect(await read(other.pass, billId)).toMatchObject({
      table: { bill: { ...balance, payments: [] } },
    });
    expect(await read(payer.pass, billId)).toMatchObject({
      table: { bill: { ...balance, payments: [result.payment] } },
    });
  } finally {
    view.close();
  }
  const stop = { paymentId: result.payment.paymentId };
  expect(await write(other.pass, press, origin)).toMatchObject({
    status: 409,
    error: { code: "submission.id_reused" },
  });
  expect(await write(other.pass, stop, origin)).toEqual({
    status: 401,
    error: { code: "pass.invalid", params: {} },
  });
  expect((await db.select().from(billPayments))[0]?.state).toBe("pending");
  expect(await write(payer.pass, stop, origin)).toMatchObject({
    payment: { ...stop, state: "stopped", payUrl: null },
  });
});
