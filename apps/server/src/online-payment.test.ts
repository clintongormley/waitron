import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import { billPayments } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { payments, type PolledPaymentProvider } from "@waitron/payments";
import { decimal } from "@waitron/shared";
import {
  fiscalRecordCount,
  inTx,
  provisionBillVenue,
  type BillVenue,
} from "./testing/bill-venue.js";
import { createOpenOrder } from "./working-order-open.js";
import { reserveOnlinePayment, startOnlinePayment } from "./online-payment.js";
import { gateSeatOnStartClock } from "./start-clock-gate.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { createDiskFullState } from "./disk-full-state.js";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import "./errors.js";

let venue: BillVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
  },
});

function paymentDisk() {
  return createDiskFullState({
    dir: "/nonexistent",
    now: () => new Date(),
    log: () => {},
    statfs: async () => ({ bavail: 0, frsize: 1 }),
  });
}

async function customerOrder() {
  const workingOrderId = randomUUID();
  await inTx(venue, (tx) =>
    createOpenOrder(
      tx,
      { ...venue.cfg, origin: { source: "customer", deviceId: null } },
      workingOrderId,
      [{ menuItemId: venue.offerFor("Steak"), quantity: "1" }],
      null,
    ),
  );
  const request = {
    workingOrderId,
    submissionId: randomUUID(),
    applied: decimal("25"),
    tip: decimal("2"),
    receiptEmail: "guest@example.org",
  };
  const deps = {
    db: venue.db,
    backend: venue.backend,
    clock: venue.clock,
    admission: testTradingAdmission(),
    disk: paymentDisk(),
  };
  const reserve = (input = request, emailAvailable = true) =>
    reserveOnlinePayment(
      { ...deps, invoiceEmailAvailable: async () => emailAvailable },
      venue.cfg,
      input,
    );
  const checkout = (provider: PolledPaymentProvider) => () =>
    startOnlinePayment(
      { ...deps, invoiceEmailAvailable: async () => true },
      venue.cfg,
      request,
      provider,
      "EUR",
      "https://example.org/order",
    );
  return { request, reserve, workingOrderId, deps, checkout };
}

it("recovers a lost checkout by reference, then by id after a decline without a guest retry", async () => {
  const { reserve, deps, workingOrderId } = await customerOrder();
  const { paymentRef } = await reserve();
  const checkoutId = randomUUID();
  const externalRef = randomUUID();
  const lookup = vi
    .fn<PolledPaymentProvider["lookup"]>()
    .mockResolvedValueOnce({ state: "pending", checkoutId, declined: true })
    .mockResolvedValueOnce({ state: "paid", checkoutId, externalRef });
  const provider = { provider: "sumup", initiate: vi.fn(), lookup, cancel: vi.fn() };
  const pass = () =>
    settlePendingBillPayments({
      ...deps,
      cfg: venue.cfg,
      onlineProvider: async () => provider,
    });
  const input = { paymentRef, currency: "EUR", amount: "27.00" };
  expect(await pass()).toMatchObject({ checkoutPending: true, errors: [] });
  expect(lookup).toHaveBeenNthCalledWith(1, input);
  expect(fiscalRecordCount(venue, workingOrderId)).toBe(0);
  expect(await pass()).toMatchObject({ received: 1, errors: [] });
  expect(lookup).toHaveBeenNthCalledWith(2, { ...input, checkoutId });
  expect(await pass()).toMatchObject({ received: 0, errors: [] });
  expect(fiscalRecordCount(venue, workingOrderId)).toBe(1);
});

it.each(["clock", "stepdown"])("defers issuance when %s stops a lookup in flight", async (stop) => {
  const { reserve, deps, workingOrderId } = await customerOrder();
  const { paymentRef } = await reserve();
  const paid = { state: "paid" as const, checkoutId: randomUUID(), externalRef: randomUUID() };
  const controller = new AbortController();
  let holds = false;
  const lookup = vi
    .fn(async () => paid)
    .mockImplementationOnce(async () => {
      if (stop === "clock") holds = true;
      else controller.abort();
      return paid;
    });
  const loop = {
    ...deps,
    cfg: venue.cfg,
    clockUnconfirmed: () => holds,
    onlineProvider: async () => ({ provider: "sumup", initiate: vi.fn(), lookup, cancel: vi.fn() }),
  };
  await settlePendingBillPayments(loop, controller.signal);
  expect(fiscalRecordCount(venue, workingOrderId)).toBe(0);
  expect(
    await venue.db.select().from(payments).where(eq(payments.paymentRef, paymentRef)),
  ).toMatchObject([{ state: stop === "clock" ? "captured" : "initiated" }]);
  holds = false;
  expect(await settlePendingBillPayments(loop)).toMatchObject({ received: 1, errors: [] });
  expect(fiscalRecordCount(venue, workingOrderId)).toBe(1);
});

it.each([
  [{ applied: decimal("24") }, "bill.allocation_changed"],
  [{ tip: decimal("-1") }, "management.request_invalid"],
  [{ receiptEmail: "invalid" }, "management.request_invalid"],
] as const)("refuses %j before reserving money", async (change, code) => {
  const { request, reserve } = await customerOrder();
  await expect(reserve({ ...request, ...change })).rejects.toMatchObject({ code });
  expect(await reserve()).toMatchObject({ created: true });
});

it("requires email for a new reservation but replays during an outage", async () => {
  const { request, reserve } = await customerOrder();
  await expect(reserve(request, false)).rejects.toMatchObject({
    code: "invoice_delivery.email_unavailable",
  });
  const { paymentRef } = await reserve();
  expect(await reserve(request, false)).toEqual({ paymentRef, created: false });
});

it("reuses the committed payment on retry and refuses changed or competing holds", async () => {
  const { request, reserve, workingOrderId } = await customerOrder();
  const committed = await reserve();
  const retry = await reserve();
  expect(retry).toEqual({ paymentRef: expect.any(String), created: false });
  expect(committed).toEqual({ paymentRef: retry.paymentRef, created: true });
  await expect(reserve({ ...request, tip: decimal("3") })).rejects.toMatchObject({
    code: "submission.id_reused",
  });
  await expect(reserve({ ...request, submissionId: randomUUID() })).rejects.toMatchObject({
    code: "bill.payments_received",
  });
  const holds = await venue.db
    .select()
    .from(billPayments)
    .where(eq(billPayments.workingOrderId, workingOrderId));
  expect(holds).toMatchObject([
    {
      state: "pending",
      applied: 2500,
      tip: 200,
      receiptEmail: request.receiptEmail,
      source: "customer",
    },
  ]);
  expect(
    await venue.db.select().from(payments).where(eq(payments.workingOrderId, workingOrderId)),
  ).toMatchObject([
    {
      state: "initiated",
      amount: 2700,
      provider: "sumup",
      paymentRef: retry.paymentRef,
      billPaymentId: holds[0]!.id,
      externalRef: null,
      checkoutId: null,
      source: "customer",
    },
  ]);
});

it("checks trading, the clock and disk before holding money, but not on replay", async () => {
  const { deps, reserve } = await customerOrder();
  deps.admission.requireRestart();
  await expect(reserve()).rejects.toMatchObject({ code: "venue.time_zone_not_ready" });
  deps.admission.admit();
  deps.backend = gateSeatOnStartClock(venue.backend, () => true);
  await expect(reserve()).rejects.toMatchObject({ code: "clock.unconfirmed" });
  deps.backend = venue.backend;

  deps.disk.noteRefused();
  await expect(reserve()).rejects.toMatchObject({ code: "storage.disk_full" });
  deps.disk = paymentDisk();
  const first = await reserve();
  expect(first.created).toBe(true);
  deps.disk.noteRefused();
  deps.admission.requireRestart();
  expect(await reserve()).toEqual({ ...first, created: false });
});

it.each([
  { name: "a repeat after a lost reply never orders twice", retry: true },
  { name: "a slow checkout saves its id even if the phone closes", retry: false },
])("$name", async ({ retry }) => {
  const { checkout, workingOrderId } = await customerOrder();
  const redirectUrl = "https://example.org/order";
  const checkoutId = randomUUID();
  const externalRef = randomUUID();
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const initiate = vi.fn(async () => {
    await held;
    return {
      state: "pending" as const,
      checkoutId,
      declined: false,
      url: "https://checkout.sumup.com/pay/c-" + checkoutId,
    };
  });
  const lookup = vi.fn(async () => ({ state: "paid" as const, checkoutId, externalRef }));
  const provider = { provider: "sumup", initiate, lookup, cancel: vi.fn() };
  const start = checkout(provider);
  const rows = () =>
    venue.db.select().from(payments).where(eq(payments.workingOrderId, workingOrderId));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const first = start();
    await vi.advanceTimersByTimeAsync(500);
    expect(initiate).toHaveBeenCalledTimes(1);
    expect(await Promise.race([first, Promise.resolve("late")])).toEqual({ state: "waiting" });
    const saved = await rows();
    expect(saved).toMatchObject([{ state: "initiated", checkoutId: null }]);
    const paymentRef = saved[0]!.paymentRef;
    expect(initiate.mock.calls).toEqual([
      [{ paymentRef, amount: "27", currency: "EUR", redirectUrl }],
    ]);
    if (!retry) {
      release();
      await vi.advanceTimersByTimeAsync(0);
      expect(await rows()).toMatchObject([{ state: "initiated", checkoutId }]);
      return;
    }
    expect(await start()).toEqual({ state: "paid" });
    expect(lookup).toHaveBeenCalledWith({ paymentRef, amount: "27", currency: "EUR" });
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(await start()).toEqual({ state: "paid" });
    expect(initiate).toHaveBeenCalledTimes(1);
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(await rows()).toMatchObject([{ state: "captured", checkoutId, externalRef }]);
    expect(fiscalRecordCount(venue, workingOrderId)).toBe(1);
  } finally {
    release();
    vi.useRealTimers();
  }
});

it("returns the checkout link and resumes by saved id after a decline", async () => {
  const { checkout, workingOrderId } = await customerOrder();
  const checkoutId = randomUUID();
  const url = "https://checkout.sumup.com/pay/c-" + checkoutId;
  const page = { state: "pending" as const, checkoutId, url, declined: false };
  const lookup = vi.fn(async () => ({ ...page, declined: true }));
  const provider = { provider: "sumup", initiate: async () => page, lookup, cancel: vi.fn() };
  const start = checkout(provider);
  expect(await start()).toEqual({ state: "pending", url, declined: false });
  expect(await start()).toEqual({ state: "pending", url, declined: true });
  expect(lookup).toHaveBeenCalledWith(expect.objectContaining({ checkoutId }));
  expect(
    await venue.db.select().from(payments).where(eq(payments.workingOrderId, workingOrderId)),
  ).toMatchObject([{ state: "initiated", checkoutId }]);
});

it("keeps the hold after a network error and a missing lookup", async () => {
  const { checkout } = await customerOrder();
  const initiate = vi.fn(async () => {
    throw new Error("lost reply");
  });
  const provider = { provider: "sumup", initiate, lookup: async () => null, cancel: vi.fn() };
  const start = checkout(provider);
  expect(await start()).toEqual({ state: "waiting" });
  expect(await start()).toEqual({ state: "waiting" });
  expect(initiate).toHaveBeenCalledTimes(1);
});
