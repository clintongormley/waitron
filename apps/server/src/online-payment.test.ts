import { chooseFullInvoice } from "./testing/full-invoice-give-back.js";
import { sumupClient } from "@waitron/payments-sumup";
import { setPhonePaymentForTest } from "./testing/payment-settings.js";
import { scanTable } from "./testing/guest-scan.js";
import { seatGuests } from "./guest-seat.js";
import { createTable } from "./testing/live-table.js";
import { placeGuestGroups } from "./order-group-submission.js";
import { VENUE_SERVICE } from "./modules.js";
import { moveBill } from "./testing/move-bill-fixture.js";
import { partyRevision } from "./parties.js";
import { guestBuild } from "./testing/guest-build.js";
import { createCustomerMenuApp } from "./customer-menu-public.js";
import { createPublicMenuView } from "./customer-menu-public-view.js";
import {
  ephemeralServerFixture,
  withTradingBootServer,
  untilBoxAnswers,
} from "./testing/ephemeral-server-fixture.js";
import { TRADING_BOOT_KEY_ENV } from "./testing/boot-trading-fixture.js";
import { loadKeyRing, putCredential } from "@waitron/credentials";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";
import { dishesOf, printed, reopenInPlace } from "./testing/split-after-print-fixture.js";
import {
  cancelItemHttp,
  compWholeBill,
  reasonIdOf,
  COMP_BILL_REASON,
} from "./testing/cancel-line.js";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, isNull, eq, sql } from "drizzle-orm";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import {
  billDiscounts,
  deviceProfiles,
  incidents,
  billPayments,
  openVenueDatabase,
  ticketItems,
  copiedBillAnswers,
  collectionSchedule,
  taxpayer,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  claimAbandonedCapture,
  recordFailedRefund,
  recordRefund,
  CheckoutAmountMismatch,
  payments,
  type PolledPaymentProvider,
} from "@waitron/payments";
import { decimal } from "@waitron/shared";
import {
  send,
  cashPayment,
  capturedPendingPayment,
  seatedWith,
  tabWith,
  fiscalRecordCount,
  inTx,
  provisionBillVenue,
  type BillVenue,
} from "./testing/bill-venue.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { createOpenOrder } from "./working-order-open.js";
import {
  stopPhonePayment,
  refreshOnlinePayment,
  collectionPaymentReturn,
  collectionPaymentRoutes,
  collectionPaymentWriter,
  collectionPaymentReader,
  reserveOnlinePayment,
  startOnlinePayment,
} from "./online-payment.js";
import { gateSeatOnStartClock } from "./start-clock-gate.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { createDiskFullState } from "./disk-full-state.js";
import { managementPayments } from "./testing/later-sale-date-fixture.js";
import { testCardFollowUp } from "./testing/card-follow-up.js";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { seedCashWithTip } from "./testing/bill-payment-fixture.js";
import { abandonExpiredOrders, requestCheckoutCancellation } from "./online-payment-result.js";
import { onlinePaymentsIn } from "./online-payment-mode.js";
import type { OnboardingIntent } from "./trading-config.js";
import "./errors.js";

let venue: BillVenue;
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
beforeEach(async () => {
  venue = await provisionBillVenue(suite.db);
});

function paymentDisk() {
  return createDiskFullState({
    dir: "/nonexistent",
    now: () => new Date(),
    log: () => {},
    statfs: async () => ({ bavail: 0, frsize: 1 }),
  });
}

async function customerOrder(partyId?: string) {
  const workingOrderId = randomUUID();
  await inTx(venue, (tx) =>
    createOpenOrder(
      tx,
      { ...venue.cfg, origin: { source: "customer", deviceId: null } },
      workingOrderId,
      [{ menuItemId: venue.offerFor("Steak"), quantity: "1" }],
      null,
      { partyId },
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
      "https://example.org",
    );
  return { request, reserve, workingOrderId, deps, checkout };
}

it.each(["back", "return"] as const)(
  "refuses %s with another guest order's payment reference",
  async (action) => {
    const { workingOrderId, deps, reserve } = await customerOrder();
    await reserve();
    const other = await customerOrder();
    const { paymentRef } = await other.reserve();
    const provider = { provider: "sumup", initiate: vi.fn(), lookup: vi.fn(), cancel: vi.fn() };
    await expect(
      refreshOnlinePayment(
        { ...deps, cfg: venue.cfg },
        provider,
        workingOrderId,
        paymentRef,
        action,
      ),
    ).rejects.toMatchObject({ code: "working_order.not_found" });
    expect(provider.lookup).not.toHaveBeenCalled();
    expect(provider.cancel).not.toHaveBeenCalled();
    expect(
      await venue.db.select().from(payments).where(eq(payments.paymentRef, paymentRef)),
    ).toMatchObject([{ state: "initiated", cancelRequestedAt: null }]);
  },
);

// No device asks for an online payment, so nothing could file the close under one.
it("refuses, reserving nothing, an order holding a dish a reopened bill's receipt still charges", async () => {
  venue.db
    .run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
    where name = 'Counter till'`);
  const table = await printed(venue, await seatedWith(venue, "Steak", "Steak"));
  expect((await reopenInPlace(venue, table.tabId)).status).toBe(200);
  const { reserve, workingOrderId } = await customerOrder();
  const [dish] = await dishesOf(venue, table.tabId);
  // The database lets the dish be moved; no route is asked to.
  venue.db.run(sql`delete from working_order_lines where working_order_id = ${workingOrderId}`);
  venue.db.run(sql`update working_order_lines set working_order_id = ${workingOrderId}
    where id = ${dish!.id}`);

  await expect(reserve()).rejects.toMatchObject({
    code: "bill.reopened",
    params: { workingOrderId: table.tabId },
  });

  expect(await venue.db.select().from(payments)).toEqual([]);
});

it("recovers a declined checkout from disk and issues once across repeated starts", async () => {
  const { request, deps, workingOrderId } = await customerOrder();
  const directory = await mkdtemp(join(tmpdir(), "checkout-"));
  const checkoutId = randomUUID();
  const lookup = vi
    .fn<PolledPaymentProvider["lookup"]>()
    .mockResolvedValueOnce({ state: "pending", checkoutId, declined: true })
    .mockResolvedValueOnce({ state: "paid", checkoutId, externalRef: randomUUID() });
  try {
    venue.db.run(sql`vacuum into ${join(directory, "venue.db")}`);
    const first = await openVenueDatabase(directory);
    const reserve = async () => {
      try {
        return await reserveOnlinePayment(
          { ...deps, db: first.venue, invoiceEmailAvailable: async () => true },
          venue.cfg,
          request,
        );
      } finally {
        await first.close();
      }
    };
    const { paymentRef } = await reserve();
    for (const [received, receipts] of [
      [0, 0],
      [1, 1],
      [0, 1],
    ] as const) {
      const store = await openVenueDatabase(directory);
      try {
        const db = store.venue;
        const read = collectionPaymentReader(db);
        if (!receipts) {
          expect(await read(randomUUID())).toBeNull();
          expect(await read(paymentRef)).toEqual({ state: "starting", declined: false });
        }
        if (received) expect(await read(paymentRef)).toEqual({ state: "waiting", declined: false });
        const pass = await settlePendingBillPayments({
          ...deps,
          db,
          cfg: venue.cfg,
          onlineProvider: async () => ({
            provider: "sumup",
            initiate: vi.fn(),
            lookup,
            cancel: vi.fn(),
          }),
        });
        expect(pass).toMatchObject({ received, errors: [] });
        expect(await read(paymentRef)).toEqual({
          state: receipts ? "paid" : "waiting",
          declined: !receipts,
        });
        if (receipts === 0) expect(pass.checkoutPending).toBe(true);
        expect(fiscalRecordCount({ db }, workingOrderId)).toBe(receipts);
      } finally {
        await store.close();
      }
    }
    expect(lookup).toHaveBeenNthCalledWith(1, { paymentRef, currency: "EUR", amount: "27.00" });
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(lookup).toHaveBeenNthCalledWith(2, {
      paymentRef,
      checkoutId,
      currency: "EUR",
      amount: "27.00",
    });
  } finally {
    await rm(directory, { recursive: true });
  }
});

it("recovers a missing checkout on Back and never offers the cancelling page again", async () => {
  const { checkout, reserve, deps, workingOrderId } = await customerOrder();
  const { paymentRef } = await reserve();
  const page = {
    state: "pending" as const,
    checkoutId: randomUUID(),
    declined: false,
    url: "https://example.org/pay",
  };
  const initiate = vi.fn(async () => page);
  const lookup = vi
    .fn<PolledPaymentProvider["lookup"]>()
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(null)
    .mockResolvedValue(page);
  const cancel = vi
    .fn<PolledPaymentProvider["cancel"]>()
    .mockResolvedValueOnce("unresolved")
    .mockResolvedValue("cancelled");
  const provider = { provider: "sumup", initiate, lookup, cancel };
  const start = checkout(provider);
  const poll = { ...deps, cfg: venue.cfg, onlineProvider: async () => provider };
  expect(await settlePendingBillPayments(poll)).toMatchObject({
    checkoutPending: true,
    errors: [],
  });
  expect(initiate).not.toHaveBeenCalled();
  expect(
    await refreshOnlinePayment(
      { ...deps, cfg: venue.cfg },
      provider,
      workingOrderId,
      paymentRef,
      "back",
    ),
  ).toBe("waiting");
  expect(initiate.mock.calls).toEqual([[{ paymentRef, amount: "27.00", currency: "EUR" }]]);
  expect(cancel).toHaveBeenCalledWith(page.checkoutId);
  expect(await start()).toEqual({ state: "waiting" });
  expect(
    await settlePendingBillPayments({
      ...deps,
      cfg: venue.cfg,
      onlineProvider: async () => provider,
    }),
  ).toMatchObject({ failed: 1, errors: [] });
  expect(await start()).toEqual({ state: "cancelled" });
  expect(initiate).toHaveBeenCalledTimes(1);
  expect(fiscalRecordCount(venue, workingOrderId)).toBe(0);
});

it("keeps a verified charge when a clock hold prevents the receipt on replay", async () => {
  const { reserve, deps, checkout, workingOrderId } = await customerOrder();
  await reserve();
  deps.backend = gateSeatOnStartClock(venue.backend, () => true);
  const paid = { state: "paid" as const, checkoutId: randomUUID(), externalRef: randomUUID() };
  const provider = {
    provider: "sumup",
    initiate: vi.fn(),
    lookup: async () => paid,
    cancel: vi.fn(),
  };
  expect(await checkout(provider)()).toEqual({ state: "waiting" });
  expect(await checkout(provider)()).toEqual({ state: "waiting" });
  expect(fiscalRecordCount(venue, workingOrderId)).toBe(0);
  expect(
    await venue.db.select().from(payments).where(eq(payments.workingOrderId, workingOrderId)),
  ).toMatchObject([{ state: "captured", externalRef: paid.externalRef }]);
  const [charge] = await venue.db.select().from(payments);
  expect(
    await stopPhonePayment({ ...deps, cfg: venue.cfg }, workingOrderId, charge!.billPaymentId!),
  ).toBe("unavailable");
  deps.backend = venue.backend;
  expect(await settlePendingBillPayments({ ...deps, cfg: venue.cfg })).toMatchObject({
    received: 1,
    errors: [],
  });
  expect(fiscalRecordCount(venue, workingOrderId)).toBe(1);
});

it("settles a new staff capture while the previous guest lookup still waits", async () => {
  const { reserve, deps, workingOrderId } = await customerOrder();
  await reserve();
  let release!: () => void;
  let entered!: () => void;
  const waiting = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const lookup = vi.fn(async () => {
    entered();
    await held;
    return { state: "paid" as const, checkoutId: randomUUID(), externalRef: randomUUID() };
  });
  const loop = {
    ...deps,
    cfg: venue.cfg,
    onlineProvider: async () => ({ provider: "sumup", initiate: vi.fn(), lookup, cancel: vi.fn() }),
  };
  const job = testCardFollowUp({
    settle: (...args) => settlePendingBillPayments(loop, ...args),
  });
  const ctx = { now: venue.clock.now().instant, signal: new AbortController().signal };
  const first = job.pass(ctx);
  try {
    await waiting;
    await expect(
      Promise.race([first, new Promise((resolve) => setTimeout(resolve, 500, "blocked"))]),
    ).resolves.toEqual({ nextDueAt: new Date(ctx.now.getTime() + 5000) });
    const staff = await tabWith(venue, "Seafood rice");
    await capturedPendingPayment(venue, staff, 3500);
    await job.pass(ctx);
    expect(fiscalRecordCount(venue, staff)).toBe(1);
    expect(fiscalRecordCount(venue, workingOrderId)).toBe(0);
    expect(lookup).toHaveBeenCalledOnce();
  } finally {
    release();
    await first;
    await job.onStop?.();
  }
  expect(fiscalRecordCount(venue, workingOrderId)).toBe(1);
});

it("both tills finish cash sales while a guest lookup waits", async () => {
  const { reserve, deps, workingOrderId } = await customerOrder();
  await reserve();
  const staff = await tabWith(venue, "Seafood rice");
  await capturedPendingPayment(venue, staff, 3500);
  const bills = await Promise.all([tabWith(venue, "Steak"), tabWith(venue, "Steak")]);
  let release!: () => void;
  let entered!: () => void;
  const waiting = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const pass = settlePendingBillPayments({
    ...deps,
    cfg: venue.cfg,
    onlineProvider: async () => ({
      provider: "sumup",
      initiate: vi.fn(),
      cancel: vi.fn(),
      lookup: async () => {
        entered();
        await held;
        return { state: "paid", checkoutId: randomUUID(), externalRef: randomUUID() };
      },
    }),
  });
  try {
    await waiting;
    expect(fiscalRecordCount(venue, staff)).toBe(1);
    const answers = await Promise.all(
      [venue.cookie, venue.cookie2].map((cookie, i) =>
        cashPayment(venue, cookie, bills[i]!, "25.00"),
      ),
    );
    expect(answers.map((answer) => answer.status)).toEqual([200, 200]);
    expect(bills.map((id) => fiscalRecordCount(venue, id))).toEqual([1, 1]);
    expect(fiscalRecordCount(venue, workingOrderId)).toBe(0);
  } finally {
    release();
    await pass;
  }
  expect(fiscalRecordCount(venue, workingOrderId)).toBe(1);
});

it.each(["clock", "stepdown"])("defers issuance when %s stops a lookup in flight", async (stop) => {
  const { reserve, deps, workingOrderId } = await customerOrder();
  const { paymentRef } = await reserve();
  const paid = { state: "paid" as const, checkoutId: randomUUID(), externalRef: randomUUID() };
  const controller = new AbortController();
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let holds = false;
  const lookup = vi
    .fn(async () => paid)
    .mockImplementationOnce(async () => {
      if (stop === "clock") holds = true;
      else {
        controller.abort();
        await held;
      }
      return paid;
    });
  const loop = {
    ...deps,
    cfg: venue.cfg,
    clockUnconfirmed: () => holds,
    onlineProvider: async () => ({ provider: "sumup", initiate: vi.fn(), lookup, cancel: vi.fn() }),
  };
  const pass = settlePendingBillPayments(loop, controller.signal);
  try {
    await expect.poll(() => controller.signal.aborted || holds).toBe(true);
    expect(
      await Promise.race([pass, new Promise((resolve) => setTimeout(resolve, 500, "blocked"))]),
    ).toMatchObject({ errors: [] });
  } finally {
    release();
    await pass;
  }
  expect(fiscalRecordCount(venue, workingOrderId)).toBe(0);
  expect(
    await venue.db.select().from(payments).where(eq(payments.paymentRef, paymentRef)),
  ).toMatchObject([{ state: stop === "clock" ? "captured" : "initiated" }]);
  holds = false;
  expect(await settlePendingBillPayments(loop)).toMatchObject({ received: 1, errors: [] });
  expect(fiscalRecordCount(venue, workingOrderId)).toBe(1);
});

it("refuses a guest checkout before reserving money for a full invoice without a registered address", async () => {
  const { partyId, tableId } = await seatedWith(venue, "Steak");
  const { request, deps, workingOrderId } = await customerOrder(partyId);
  const visit = { ...(await scanTable(venue.db, tableId)), language: "en" };
  await setPhonePaymentForTest(venue.db, true, visit.ring);
  await chooseFullInvoice(venue, workingOrderId);
  await venue.db.update(taxpayer).set({ taxpayerDomicile: null });
  const input = { ...request, visit };
  const initiate = vi.fn().mockResolvedValue({ state: "pending" });
  await expect(
    startOnlinePayment(
      { ...deps, invoiceEmailAvailable: async () => true },
      venue.cfg,
      input,
      { provider: "sumup", initiate, lookup: vi.fn(), cancel: vi.fn() },
      "https://example.org",
    ),
  ).rejects.toMatchObject({
    status: 409,
    code: "fiscal.taxpayer_domicile_missing",
  });
  expect(initiate).not.toHaveBeenCalled();
  expect(
    await venue.db.select().from(payments).where(eq(payments.workingOrderId, workingOrderId)),
  ).toEqual([]);
});

it.each(["table", "collection"])(
  "releases a %s payment when SumUp page creation is refused",
  async (kind) => {
    const seat = kind === "table" ? await seatedWith(venue, "Steak") : undefined;
    const { request, deps, reserve } = await customerOrder(seat?.partyId);
    const visit = seat
      ? { ...(await scanTable(venue.db, seat.tableId)), language: "en" }
      : undefined;
    if (visit) await setPhonePaymentForTest(venue.db, true, visit.ring);
    const input = { ...request, ...(visit && { visit }) };
    const fetch = vi.fn(async () => Response.json({ error_code: "INVALID" }, { status: 400 }));
    const { hosted } = sumupClient({ apiKey: "test", merchantCode: "MC", fetch });
    const log = vi.fn();
    const reply = await startOnlinePayment(
      { ...deps, log, invoiceEmailAvailable: async () => true },
      venue.cfg,
      input,
      hosted,
      "https://example.org",
    );
    expect(fetch).toHaveBeenCalledTimes(1);
    const refusal = expect.objectContaining({ status: 400 });
    expect(log).toHaveBeenCalledWith("warn", "payment.checkout_failed", refusal);
    expect(reply).toEqual({ state: "cancelled" });
    expect(await venue.db.select().from(payments)).toMatchObject([
      { state: "failed", resolutionOutcome: "failed" },
    ]);
    await reserve({ ...input, submissionId: randomUUID() });
  },
);

it("keeps the hold when saving a first refusal fails", async () => {
  const { checkout, deps } = await customerOrder();
  const log = vi.fn();
  Object.assign(deps, { log });
  await venue.db.run(sql`CREATE TRIGGER refuse_release BEFORE UPDATE ON ${payments}
    WHEN NEW.state = 'failed' BEGIN SELECT RAISE(ABORT, 'write failed'); END`);
  try {
    const fetch = async () => Response.json({}, { status: 403 });
    const start = checkout(sumupClient({ apiKey: "test", merchantCode: "MC", fetch }).hosted);
    expect(await start()).toEqual({ state: "waiting" });
    expect(log).toHaveBeenCalledWith("warn", "payment.checkout_release_failed", expect.anything());
    expect(await venue.db.select().from(payments)).toMatchObject([{ state: "initiated" }]);
    expect(await venue.db.select().from(billPayments)).toMatchObject([{ state: "pending" }]);
  } finally {
    await venue.db.run(sql`DROP TRIGGER refuse_release`);
  }
});

it("does not recreate a page if Cancel arrives during the retry lookup", async () => {
  const { checkout, reserve } = await customerOrder();
  await reserve();
  const [row] = await venue.db.select().from(payments);
  const initiate = vi.fn().mockRejectedValue(new Error("unexpected create"));
  const start = checkout({
    provider: "sumup",
    initiate,
    lookup: async () => {
      await requestCheckoutCancellation(venue.db, row!.id, venue.clock.now().instant);
      return null;
    },
    cancel: async () => "unresolved",
  });
  expect(await start()).toEqual({ state: "waiting" });
  expect((await venue.db.select().from(payments))[0]!.cancelRequestedAt).not.toBeNull();
  expect(initiate).not.toHaveBeenCalled();
});

it("stops a retry when the box steps down during the final payment read", async () => {
  const { reserve, deps, checkout } = await customerOrder();
  await reserve();
  const initiate = vi.fn().mockRejectedValue(new Error("unexpected create"));
  const start = checkout({
    provider: "sumup",
    initiate,
    lookup: async () => {
      const ready = deps.admission.snapshot();
      vi.spyOn(deps.admission, "snapshot").mockImplementationOnce(() => {
        queueMicrotask(() => deps.admission.requireRestart());
        return ready;
      });
      return null;
    },
    cancel: async () => "unresolved",
  });
  expect(await start()).toEqual({ state: "waiting" });
  expect(deps.admission.snapshot().state).not.toBe("ready");
  expect(initiate).not.toHaveBeenCalled();
});

it("keeps a lost SumUp page reply reserved even when a retry is refused", async () => {
  const { partyId, tableId } = await seatedWith(venue, "Steak");
  const { request, deps, workingOrderId } = await customerOrder(partyId);
  const visit = { ...(await scanTable(venue.db, tableId)), language: "en" };
  await setPhonePaymentForTest(venue.db, true, visit.ring);
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockRejectedValueOnce(new Error("lost"))
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json({}, { status: 400 }));
  const { hosted } = sumupClient({ apiKey: "test", merchantCode: "MC", fetch });
  const start = () =>
    startOnlinePayment(
      { ...deps, invoiceEmailAvailable: async () => true },
      venue.cfg,
      { ...request, visit },
      hosted,
      "https://example.org",
    );
  expect(await start()).toEqual({ state: "waiting" });
  expect(await start()).toEqual({ state: "waiting" });
  expect(fetch).toHaveBeenCalledTimes(3);
  const [row] = await venue.db.select().from(payments);
  expect(row).toMatchObject({ state: "initiated" });
  const loop = { ...deps, cfg: venue.cfg };
  expect(await stopPhonePayment(loop, workingOrderId, row!.billPaymentId!)).toBe("requested");
  fetch
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json({}, { status: 400 }));
  const pass = (provider: PolledPaymentProvider) =>
    settlePendingBillPayments({ ...loop, onlineProvider: async () => provider });
  expect(await pass(hosted)).toMatchObject({ pending: 1, errors: [] });
  const checkoutId = randomUUID();
  const cancel = vi.fn<PolledPaymentProvider["cancel"]>().mockResolvedValue("cancelled");
  expect(
    await pass({
      ...hosted,
      lookup: async () => ({ state: "pending", checkoutId, declined: false }),
      cancel,
    }),
  ).toMatchObject({ failed: 1, errors: [] });
  expect(cancel).toHaveBeenCalledWith(checkoutId);
  expect(await start()).toEqual({ state: "cancelled" });
});

it("does not recreate a SumUp page from an empty lookup returned after refusal", async () => {
  const { checkout } = await customerOrder();
  let refuse!: (response: Response) => void;
  let empty!: (response: Response) => void;
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        refuse = resolve;
      }),
    )
    .mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        empty = resolve;
      }),
    )
    .mockResolvedValueOnce(Response.json({}, { status: 400 }));
  const start = checkout(sumupClient({ apiKey: "test", merchantCode: "MC", fetch }).hosted);
  const reply = start();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  const retry = start();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  refuse(Response.json({}, { status: 400 }));
  await reply;
  empty(Response.json([]));
  await retry;
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(await start()).toEqual({ state: "cancelled" });
});

it("does not create another SumUp page while the first answer is outstanding", async () => {
  const { checkout } = await customerOrder();
  let lose!: () => void;
  const first = new Promise<Response>((_, reject) => {
    lose = () => reject(new Error("lost"));
  });
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockReturnValueOnce(first)
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json({}, { status: 400 }));
  const { hosted } = sumupClient({ apiKey: "test", merchantCode: "MC", fetch });
  const start = checkout(hosted);
  try {
    expect(await start()).toEqual({ state: "waiting" });
    expect(await start()).toEqual({ state: "waiting" });
    expect(fetch.mock.calls.map(([, options]) => options?.method)).toEqual(["POST", "GET"]);
  } finally {
    lose();
  }
});

it("keeps a late table link hidden after Stop and settles once on restart without callbacks", async () => {
  const { tableId, tabId: workingOrderId } = await seatedWith(venue, "Octopus");
  const { ring, pass } = await scanTable(venue.db, tableId);
  await setPhonePaymentForTest(venue.db, true, ring);
  const deps = {
    db: venue.db,
    cfg: venue.cfg,
    backend: venue.backend,
    clock: venue.clock,
    admission: testTradingAdmission(),
    invoiceEmailAvailable: async () => true,
  };
  const page = {
    state: "pending" as const,
    checkoutId: randomUUID(),
    declined: true,
    url: "https://example.org/pay",
  };
  const lookup = vi
    .fn<PolledPaymentProvider["lookup"]>()
    .mockResolvedValueOnce(page)
    .mockResolvedValue({ state: "paid", checkoutId: page.checkoutId, externalRef: randomUUID() });
  const provider: PolledPaymentProvider = {
    provider: "sumup",
    lookup,
    cancel: async () => "unresolved",
    initiate: async ({ paymentRef }) => {
      await setPhonePaymentForTest(venue.db, false);
      await refreshOnlinePayment(deps, provider, workingOrderId, paymentRef, "back");
      return page;
    },
  };
  const start = await startOnlinePayment(
    deps,
    venue.cfg,
    {
      workingOrderId,
      submissionId: randomUUID(),
      applied: decimal("20.00"),
      tip: decimal("0"),
      receiptEmail: "guest@example.org",
      visit: { ring, pass, language: "en" },
    },
    provider,
    "https://example.org",
  );
  expect(start).toEqual({ state: "waiting" });
  expect(await venue.db.select().from(billPayments)).toMatchObject([{ state: "pending" }]);
  expect(await venue.db.select().from(payments)).toMatchObject([
    { cancelRequestedAt: expect.any(String), checkoutId: page.checkoutId },
  ]);
  const directory = await mkdtemp(join(tmpdir(), "table-checkout-"));
  try {
    venue.db.run(sql`vacuum into ${join(directory, "venue.db")}`);
    const store = await openVenueDatabase(directory);
    try {
      const db = store.venue;
      const run = () =>
        settlePendingBillPayments({ ...deps, db, onlineProvider: async () => provider });
      expect(await run()).toMatchObject({ received: 1, errors: [] });
      expect(await run()).toMatchObject({ received: 0, errors: [] });
      expect(fiscalRecordCount({ db }, workingOrderId)).toBe(1);
    } finally {
      await store.close();
    }
  } finally {
    await rm(directory, { recursive: true });
  }
});

/** A collection order or a table's bill, paid online on a box in `mode`. */
async function onlinePressIn(mode: OnboardingIntent | undefined, kind: "collection" | "table") {
  const seated = kind === "table" ? await seatedWith(venue, "Steak") : undefined;
  const { request, deps } = await customerOrder(seated?.partyId);
  const provider = {
    provider: "sumup",
    initiate: vi.fn(async () => ({
      state: "pending" as const,
      checkoutId: randomUUID(),
      declined: false,
      url: "https://example.org/pay",
    })),
    lookup: vi.fn(async () => null),
    cancel: vi.fn(async () => "cancelled" as const),
  };
  let visit = {};
  if (seated) {
    const { ring, pass } = await scanTable(venue.db, seated.tableId);
    await setPhonePaymentForTest(venue.db, true, ring);
    visit = { visit: { ring, pass, language: "en" } };
  }
  const { paymentsEnabled, onlineProvider } = onlinePaymentsIn(mode, true, async () => provider);
  const start = async () =>
    startOnlinePayment(
      { ...deps, paymentsEnabled, invoiceEmailAvailable: async () => true },
      venue.cfg,
      { ...request, ...visit },
      await onlineProvider(),
      "https://example.org",
    );
  return { start, provider, onlineProvider };
}

it.each([
  ["prepare", "collection"],
  ["prepare", "table"],
  ["demo", "collection"],
  ["demo", "table"],
  [undefined, "collection"],
  [undefined, "table"],
] as const)(
  "refuses an online payment, saving nothing, on a box in mode %s (%s)",
  async (mode, kind) => {
    const { start, provider } = await onlinePressIn(mode, kind);
    await expect(start()).rejects.toMatchObject({ code: "payment.not_offered" });
    expect(await venue.db.select().from(payments)).toEqual([]);
    expect(await venue.db.select().from(billPayments)).toEqual([]);
    expect(provider.initiate).not.toHaveBeenCalled();
  },
);

it.each(["collection", "table"] as const)(
  "a live box still starts an online payment (%s)",
  async (kind) => {
    const { start, provider } = await onlinePressIn("live", kind);
    expect(await start()).toMatchObject({ state: "pending", url: "https://example.org/pay" });
    expect(provider.initiate).toHaveBeenCalledOnce();
    expect(await venue.db.select().from(payments)).toMatchObject([{ state: "initiated" }]);
  },
);

it("a practice box starts no checkout but still checks and cancels one", async () => {
  const { onlineProvider, provider } = await onlinePressIn("prepare", "collection");
  const gated = await onlineProvider();
  const ask = { paymentRef: randomUUID(), amount: decimal("1.00"), currency: "EUR" };
  await expect(gated.initiate(ask)).rejects.toMatchObject({ code: "module.disabled" });
  expect(provider.initiate).not.toHaveBeenCalled();
  expect(await gated.lookup(ask)).toBeNull();
  expect(await gated.cancel("checkout")).toBe("cancelled");
});

it("a stopped table checkout leaves ten minutes for the next attempt", async () => {
  const { partyId, tableId } = await seatedWith(venue, "Steak");
  const { reserve, request, workingOrderId, deps } = await customerOrder(partyId);
  const provider = {
    provider: "sumup",
    initiate: vi.fn(),
    lookup: vi
      .fn<PolledPaymentProvider["lookup"]>()
      .mockResolvedValueOnce({ state: "pending", checkoutId: randomUUID(), declined: false })
      .mockResolvedValue({ state: "pending", checkoutId: randomUUID(), declined: false }),
    cancel: vi.fn<PolledPaymentProvider["cancel"]>().mockResolvedValue("cancelled"),
  };
  const pass = () =>
    settlePendingBillPayments({ ...deps, cfg: venue.cfg, onlineProvider: async () => provider });
  const order = () =>
    venue.db.select().from(workingOrders).where(eq(workingOrders.id, workingOrderId));
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const start = Date.now();
    const { ring, pass: token } = await scanTable(venue.db, tableId);
    await setPhonePaymentForTest(venue.db, true, ring);
    const tableRequest = { ...request, visit: { ring, pass: token, language: "es-ES" } };
    const first = await reserve(tableRequest);
    vi.setSystemTime(start + 300000);
    expect(
      await refreshOnlinePayment(
        { ...deps, cfg: venue.cfg },
        provider,
        workingOrderId,
        first.paymentRef,
        "back",
      ),
    ).toBe("cancelled");
    expect(await order()).toMatchObject([{ status: "open" }]);
    await reserve({ ...tableRequest, submissionId: randomUUID() });
    vi.setSystemTime(start + 899999);
    expect(await pass()).toMatchObject({ failed: 0, errors: [] });
    expect(provider.cancel).toHaveBeenCalledTimes(1);
    vi.setSystemTime(start + 900000);
    expect(await pass()).toMatchObject({ failed: 1, errors: [] });
    expect(provider.cancel).toHaveBeenCalledTimes(2);
    expect(await order()).toMatchObject([{ status: "open" }]);
    await venue.db
      .update(workingOrders)
      .set({ partyId: null, billNumber: null })
      .where(eq(workingOrders.id, workingOrderId));
    await pass();
    expect(await order()).toMatchObject([{ status: "open" }]);
  } finally {
    vi.useRealTimers();
  }
});

it.each([true, false])(
  "keeps the original order deadline after early expiry (retry %s)",
  async (retry) => {
    const { reserve, request, deps } = await customerOrder();
    const first = await reserve();
    const [row] = await venue.db
      .select()
      .from(payments)
      .where(eq(payments.paymentRef, first.paymentRef));
    const start = Date.parse(row!.createdAt);
    const cancel = vi.fn<PolledPaymentProvider["cancel"]>().mockResolvedValue("cancelled");
    const lookup = vi
      .fn<PolledPaymentProvider["lookup"]>()
      .mockResolvedValueOnce({ state: "expired", checkoutId: randomUUID() })
      .mockResolvedValue({ state: "pending", checkoutId: randomUUID(), declined: false });
    const pass = () =>
      settlePendingBillPayments({
        ...deps,
        cfg: venue.cfg,
        onlineProvider: async () => ({ provider: "sumup", initiate: vi.fn(), lookup, cancel }),
      });
    const next = () => reserve({ ...request, submissionId: randomUUID() });
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(start + 300000);
      expect(await pass()).toMatchObject({ failed: 1, errors: [] });
      expect(cancel).not.toHaveBeenCalled();
      if (retry) expect((await next()).paymentRef).not.toBe(first.paymentRef);
      vi.setSystemTime(start + 600000);
      expect(await pass()).toMatchObject({ failed: retry ? 1 : 0, errors: [] });
      expect(cancel).toHaveBeenCalledTimes(retry ? 1 : 0);
      expect(
        await venue.db
          .select()
          .from(workingOrders)
          .where(eq(workingOrders.id, request.workingOrderId)),
      ).toMatchObject([{ status: "abandoned" }]);
      await expect(next()).rejects.toMatchObject({ code: "working_order.not_open" });
    } finally {
      vi.useRealTimers();
    }
  },
);

it("issues a payment made while the box was off before trying to cancel it", async () => {
  const { reserve, deps, workingOrderId } = await customerOrder();
  const { paymentRef } = await reserve();
  const row = async () =>
    (await venue.db.select().from(payments).where(eq(payments.paymentRef, paymentRef)))[0]!;
  const started = Date.parse((await row()).createdAt);
  const checkoutId = randomUUID();
  const cancel = vi.fn();
  const lookup = vi
    .fn<PolledPaymentProvider["lookup"]>()
    .mockResolvedValueOnce({ state: "pending", checkoutId, declined: false })
    .mockImplementationOnce(async () => {
      vi.setSystemTime(started + 1802000);
      return { state: "paid", checkoutId, externalRef: randomUUID() };
    });
  const pass = () =>
    settlePendingBillPayments({
      ...deps,
      cfg: venue.cfg,
      onlineProvider: async () => ({ provider: "sumup", initiate: vi.fn(), lookup, cancel }),
    });
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(started + 120000);
    expect(await pass()).toMatchObject({ pending: 1, errors: [] });
    vi.setSystemTime(started + 1800000);
    const outage = await settlePendingBillPayments({
      ...deps,
      cfg: venue.cfg,
      onlineProvider: async () => {
        throw new Error("offline");
      },
    });
    expect((await row()).cancelRequestedAt).toBe(new Date().toISOString());
    expect(outage.checkoutPending).toBe(true);
    expect(await pass()).toMatchObject({ received: 1, errors: [] });
    expect(cancel).not.toHaveBeenCalled();
    expect(fiscalRecordCount(venue, workingOrderId)).toBe(1);
    expect((await row()).settledAt).toBe(new Date().toISOString());
  } finally {
    vi.useRealTimers();
  }
});

it.each(["cancelled", "expired", "paid"])(
  "checks before cancelling at ten minutes and honours %s after a bank check",
  async (outcome) => {
    const { reserve, deps, workingOrderId } = await customerOrder();
    const { paymentRef } = await reserve();
    const row = async () =>
      (await venue.db.select().from(payments).where(eq(payments.paymentRef, paymentRef)))[0]!;
    const started = Date.parse((await row()).createdAt);
    const checkoutId = randomUUID();
    const pending = { state: "pending" as const, checkoutId, declined: true };
    const lookup = vi.fn<PolledPaymentProvider["lookup"]>().mockResolvedValue(pending);
    const cancel = vi
      .fn<PolledPaymentProvider["cancel"]>()
      .mockResolvedValueOnce("unresolved")
      .mockResolvedValue("cancelled");
    const pass = () =>
      settlePendingBillPayments({
        ...deps,
        cfg: venue.cfg,
        onlineProvider: async () => ({ provider: "sumup", initiate: vi.fn(), lookup, cancel }),
      });
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(started + 599999);
      expect(await pass()).toMatchObject({ checkoutPending: true, errors: [] });
      expect(cancel).not.toHaveBeenCalled();
      vi.setSystemTime(started + 600000);
      expect(await pass()).toMatchObject({ checkoutPending: true, errors: [] });
      expect(cancel.mock.calls).toEqual([[checkoutId]]);
      expect(await row()).toMatchObject({
        state: "initiated",
        cancelRequestedAt: new Date().toISOString(),
      });
      vi.setSystemTime(started + 1800000);
      if (outcome === "paid")
        lookup.mockResolvedValue({ state: "paid", checkoutId, externalRef: randomUUID() });
      if (outcome === "expired") lookup.mockResolvedValue({ state: "expired", checkoutId });
      expect(await pass()).toMatchObject({ pending: 0, errors: [] });
      expect(lookup).toHaveBeenCalledTimes(3);
      expect(cancel).toHaveBeenCalledTimes(outcome === "cancelled" ? 2 : 1);
      expect(fiscalRecordCount(venue, workingOrderId)).toBe(outcome === "paid" ? 1 : 0);
      if (outcome === "paid") return;
      expect(await row()).toMatchObject({
        state: "failed",
        resolutionOutcome: "failed",
        resolvedBy: null,
        resolutionCancelledAtProvider: outcome === "cancelled",
      });
      expect(
        await venue.db
          .select()
          .from(billPayments)
          .where(eq(billPayments.workingOrderId, workingOrderId)),
      ).toMatchObject([{ state: "failed", receiptEmail: null }]);
      expect(
        await venue.db.select().from(workingOrders).where(eq(workingOrders.id, workingOrderId)),
      ).toMatchObject([{ status: "abandoned" }]);
    } finally {
      vi.useRealTimers();
    }
  },
);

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
    const redirectUrl = "https://example.org/_order/back/" + paymentRef;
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

it.each(["start", "back"])(
  "times out saving %s at four seconds and keeps the late write",
  async (action) => {
    const { reserve, deps, workingOrderId, checkout } = await customerOrder();
    const prior = action === "back" ? await reserve() : undefined;
    const initiate = vi.fn(async () => ({
      state: "pending" as const,
      checkoutId: randomUUID(),
      declined: false,
      url: "https://checkout.sumup.com/pay/c-recovered",
    }));
    const provider = { provider: "sumup", initiate, lookup: async () => null, cancel: vi.fn() };
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const writer = inTx(venue, () => new Promise<void>((resolve) => setTimeout(resolve, 4100)));
      await vi.advanceTimersByTimeAsync(0);
      const reply = prior
        ? refreshOnlinePayment(
            { ...deps, cfg: venue.cfg },
            provider,
            workingOrderId,
            prior.paymentRef,
            "back",
          )
        : checkout(provider)();
      const read = () => Promise.race([reply, Promise.resolve("saving")]);
      await vi.advanceTimersByTimeAsync(3999);
      expect.soft(await read()).toBe("saving");
      await vi.advanceTimersByTimeAsync(1);
      expect.soft(await read()).toBeNull();
      await vi.advanceTimersByTimeAsync(100);
      await writer;
      const rows = await venue.db
        .select()
        .from(payments)
        .where(eq(payments.workingOrderId, workingOrderId));
      expect(rows).toMatchObject([
        { state: "initiated", cancelRequestedAt: prior ? expect.any(String) : null },
      ]);
      if (!prior) {
        const paymentRef = rows[0]!.paymentRef;
        expect(await checkout(provider)()).toMatchObject({ state: "pending" });
        expect(initiate.mock.calls).toEqual([
          [
            {
              paymentRef,
              amount: "27",
              currency: "EUR",
              redirectUrl: "https://example.org/_order/back/" + paymentRef,
            },
          ],
        ]);
      }
    } finally {
      vi.useRealTimers();
    }
  },
);

it("gives SumUp half a second after a slow reservation to return the payment page", async () => {
  const { checkout } = await customerOrder();
  const checkoutId = randomUUID();
  const url = "https://checkout.sumup.com/pay/c-" + checkoutId;
  const initiate = async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 450));
    return { state: "pending" as const, checkoutId, url, declined: false };
  };
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  try {
    const writer = inTx(venue, () => new Promise<void>((resolve) => setTimeout(resolve, 600)));
    await vi.advanceTimersByTimeAsync(0);
    const start = checkout({ provider: "sumup", initiate, lookup: vi.fn(), cancel: vi.fn() })();
    await vi.advanceTimersByTimeAsync(1050);
    await writer;
    expect(await start).toEqual({ state: "pending", url, declined: false });
  } finally {
    vi.useRealTimers();
  }
});

it("returns the checkout link and resumes by saved id after a decline", async () => {
  const { checkout, workingOrderId } = await customerOrder();
  const checkoutId = randomUUID();
  const url = "https://checkout.sumup.com/pay/c-" + checkoutId;
  const page = { state: "pending" as const, checkoutId, url, declined: false };
  const lookup = vi.fn(async () => page).mockResolvedValueOnce({ ...page, declined: true });
  const provider = { provider: "sumup", initiate: async () => page, lookup, cancel: vi.fn() };
  const start = checkout(provider);
  expect(await start()).toEqual({ state: "pending", url, declined: false });
  expect(await start()).toEqual({ state: "pending", url, declined: true });
  await start();
  const rows = await venue.db
    .select()
    .from(payments)
    .where(eq(payments.workingOrderId, workingOrderId));
  expect(lookup).toHaveBeenCalledWith(expect.objectContaining({ checkoutId }));
  expect(rows).toMatchObject([{ state: "initiated", checkoutId }]);
  expect(await collectionPaymentReader(venue.db)(rows[0]!.paymentRef)).toEqual({
    state: "waiting",
    declined: true,
  });
});

it("withholds the page when lookup crosses ten minutes and skips a later retry", async () => {
  const { reserve, checkout } = await customerOrder();
  const { paymentRef } = await reserve();
  const [row] = await venue.db.select().from(payments).where(eq(payments.paymentRef, paymentRef));
  const end = Date.parse(row!.createdAt) + 600000;
  const checkoutId = randomUUID();
  const url = "https://example.org/pay";
  const lookup = vi.fn(async () => {
    vi.setSystemTime(end);
    return { state: "pending" as const, checkoutId, declined: false, url };
  });
  const start = checkout({ provider: "sumup", initiate: vi.fn(), lookup, cancel: vi.fn() });
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(end - 1);
    expect(await start()).toEqual({ state: "waiting" });
    expect(await start()).toEqual({ state: "waiting" });
    expect(lookup).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it("recreates only a missing checkout, with the original reference", async () => {
  const { checkout } = await customerOrder();
  const url = "https://checkout.sumup.com/pay/c-retry";
  const initiate = vi
    .fn<PolledPaymentProvider["initiate"]>()
    .mockRejectedValueOnce(new Error("lost reply"))
    .mockResolvedValue({ state: "pending", checkoutId: "retry", url, declined: false });
  const lookup = vi
    .fn<PolledPaymentProvider["lookup"]>()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue(null);
  const start = checkout({ provider: "sumup", initiate, lookup, cancel: vi.fn() });
  expect(await start()).toEqual({ state: "waiting" });
  expect(await start()).toEqual({ state: "waiting" });
  expect(initiate).toHaveBeenCalledTimes(1);
  expect(await start()).toEqual({ state: "pending", url, declined: false });
  expect(initiate.mock.calls[1]).toEqual(initiate.mock.calls[0]);
  expect(await start()).toEqual({ state: "waiting" });
  expect(initiate).toHaveBeenCalledTimes(2);
});

it.each(["paid", "cancelled"])(
  "Back waits half a second and preserves the first final result (%s)",
  async (winner) => {
    const { reserve, deps, workingOrderId } = await customerOrder();
    const { paymentRef } = await reserve();
    const checkoutId = randomUUID();
    const lookup = vi
      .fn<PolledPaymentProvider["lookup"]>()
      .mockResolvedValueOnce({ state: "pending", checkoutId, declined: false })
      .mockResolvedValue({ state: "paid", checkoutId, externalRef: randomUUID() });
    let release!: () => void;
    const held = new Promise<"cancelled">((resolve) => {
      release = () => resolve("cancelled");
    });
    const cancel = vi.fn(() => held);
    const provider = { provider: "sumup", initiate: vi.fn(), lookup, cancel };
    const refresh = (action: "back" | "return") =>
      refreshOnlinePayment(
        { ...deps, cfg: venue.cfg },
        provider,
        workingOrderId,
        paymentRef,
        action,
      );
    const rows = () => venue.db.select().from(payments).where(eq(payments.paymentRef, paymentRef));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      let locked!: () => void;
      const ready = new Promise<void>((resolve) => {
        locked = resolve;
      });
      const writer = inTx(venue, async () => {
        locked();
        await new Promise<void>((resolve) => setTimeout(resolve, 600));
      });
      await ready;
      const back = refresh("back");
      await vi.advanceTimersByTimeAsync(599);
      const beforeSave = await Promise.race([back, Promise.resolve("saving")]);
      await vi.advanceTimersByTimeAsync(1);
      await writer;
      expect(beforeSave).toBe("saving");
      await vi.advanceTimersByTimeAsync(499);
      expect(cancel.mock.calls).toEqual([[checkoutId]]);
      expect((await rows())[0]!.cancelRequestedAt).not.toBeNull();
      expect(await Promise.race([back, Promise.resolve("pending")])).toBe("pending");
      await vi.advanceTimersByTimeAsync(1);
      expect(await Promise.race([back, Promise.resolve("late")])).toBe("waiting");
      if (winner === "paid") expect(await refresh("return")).toBe("paid");
      release();
      await vi.advanceTimersByTimeAsync(0);
      expect(await refresh("return")).toBe(winner);
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(await rows()).toMatchObject([{ state: winner === "paid" ? "captured" : "failed" }]);
      expect(fiscalRecordCount(venue, workingOrderId)).toBe(winner === "paid" ? 1 : 0);
    } finally {
      release();
      vi.useRealTimers();
    }
  },
);

it.each(["start", "return"])(
  "holds a wrong charge on %s and alerts once with both amounts",
  async (action) => {
    const { reserve, checkout, deps, workingOrderId } = await customerOrder();
    const checkoutId = randomUUID(),
      externalRef = randomUUID();
    const wrong = async () => {
      throw new CheckoutAmountMismatch(checkoutId, externalRef, decimal("20.00"), "EUR");
    };
    const provider = { provider: "sumup", initiate: wrong, lookup: wrong, cancel: vi.fn() };
    if (action === "start") expect(await checkout(provider)()).toEqual({ state: "waiting" });
    const { paymentRef } = await reserve();
    const refresh = () =>
      refreshOnlinePayment(
        { ...deps, cfg: venue.cfg },
        provider,
        workingOrderId,
        paymentRef,
        "return",
      );
    if (action === "return") expect(await refresh()).toBe("waiting");
    const rows = () => venue.db.select().from(payments).where(eq(payments.paymentRef, paymentRef));
    expect(await rows()).toMatchObject([{ checkoutId, externalRef, state: "initiated" }]);
    const manager = await managementPayments(venue, venue.clock.now().instant.toISOString());
    const waiting = await manager("/management-api/payments/bill-payments", undefined, "GET");
    expect(waiting.json).toContainEqual(
      expect.objectContaining({ billPaymentId: (await rows())[0]!.billPaymentId }),
    );
    const pass = await settlePendingBillPayments({
      ...deps,
      cfg: venue.cfg,
      onlineProvider: async () => provider,
    });
    expect(pass.errors).toEqual([]);
    expect(pass.checkoutPending).toBeUndefined();
    await refresh();
    expect(
      await venue.db
        .select()
        .from(incidents)
        .where(
          and(eq(incidents.code, "payment.capture_mismatch"), isNull(incidents.acknowledgedAt)),
        ),
    ).toMatchObject([
      {
        params: {
          payments: expect.arrayContaining([
            expect.objectContaining({
              paymentRef,
              externalRef,
              requestedAmount: "27.00",
              reportedAmount: "20.00",
            }),
          ]),
        },
      },
    ]);
    expect(fiscalRecordCount(venue, workingOrderId)).toBe(0);
  },
);

it.each([false, true])("staff take cash for a phone bill (moved to counter: %s)", async (move) => {
  const id = await inTx(venue, async (tx) => {
    const table = await createTable(tx, { label: "Door", zoneId: venue.zoneId });
    const { partyId, billId } = await seatGuests(tx, venue.cfg, table.id, undefined, 2);
    await VENUE_SERVICE.writePartyAllergy(
      tx,
      partyId,
      { answer: "none", guests: [] },
      {
        source: "customer",
        deviceId: null,
      },
    );
    const lines = [{ menuItemId: venue.offerFor("Steak"), quantity: "1" }];
    await placeGuestGroups(tx, venue.cfg, partyId, billId, randomUUID(), [
      { release: "fire", lines },
    ]);
    if (move)
      await moveBill(
        tx,
        venue.cfg,
        billId,
        { counter: { zoneId: null } },
        {
          partyId,
          operatorId: venue.operatorId,
          expectedPartyRevision: await partyRevision(tx, partyId),
        },
      );
    return billId;
  });
  const list = await send(
    venue.app,
    venue.cookie,
    "GET",
    move ? "/api/bills?counter=true" : "/api/bills",
  );
  const rows = list.json.rows as { workingOrderId: string; copiedCollection?: unknown }[];
  const row = rows.find((item) => item.workingOrderId === id);
  expect.soft(row).toBeDefined();
  expect.soft(row?.copiedCollection).toBeUndefined();
  expect.soft((await send(venue.app, venue.cookie, "GET", "/api/bills/" + id)).status).toBe(200);
  const paid = await cashPayment(venue, venue.cookie, id, "25.00");
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  expect(fiscalRecordCount(venue, id)).toBe(1);
});

it("keeps an unpaid guest order out of staff search, payment and placing", async () => {
  const { workingOrderId: id } = await customerOrder();
  const get = (url: string) => send(venue.app, venue.cookie, "GET", url);
  const url = "/api/working-orders/" + id;
  const lines = [{ menuItemId: venue.offerFor("Steak"), quantity: "2" }];
  for (const [method, action, fields, refusal = "working_order.not_open"] of [
    ["PUT", "", { lines, dining: "takeaway" }],
    ["PUT", "/lines/1", { quantity: "2", portionLineNos: [] }],
    ["PATCH", "/lines/1/course", { courseId: null }, "tab.not_open"],
    ["POST", "/lines/send", { lineNos: [1] }, "tab.not_open"],
    ["POST", "/rounds", { submissionId: randomUUID(), lines }, "working_order.not_placed"],
    [
      "POST",
      "/lines/move-station",
      { submissionId: randomUUID(), lineIds: [randomUUID()], stationId: randomUUID() },
    ],
    ["PUT", "/label", { label: "Staff" }],
    ["PUT", "/dining", { dining: "takeaway" }],
    ["PUT", "/make-at", { lines: {} }],
    [
      "PUT",
      "/invoice-choice",
      { invoiceType: "F2", recipient: null, delivery: { medium: "receipt" } },
    ],
    ["PUT", "/receipt-language", { language: "es-ES" }],
  ] as const) {
    const body = { revision: 0, expectedEdit: null, ...fields };
    const reply = await send(venue.app, venue.cookie, method, url + action, body);
    expect.soft(reply.json.code, action).toBe(refusal);
  }
  const discard = await send(venue.app, venue.cookie, "DELETE", url, { expectedEdit: null });
  expect.soft(discard.json.code).toBe("working_order.not_open");
  const list = await get("/api/bills?counter=true");
  expect(list.status).toBe(200);
  expect.soft(list.json.rows).not.toContainEqual(expect.objectContaining({ workingOrderId: id }));
  expect.soft((await get("/api/bills/" + id)).json.code).toBe("working_order.not_found");
  expect
    .soft(
      (await send(venue.app, venue.cookie, "POST", "/api/working-orders/" + id + "/place")).json
        .code,
    )
    .toBe("working_order.not_open");
  expect
    .soft((await cashPayment(venue, venue.cookie, id, "25.00")).json.code)
    .toBe("working_order.not_open");
  expect(fiscalRecordCount(venue, id)).toBe(0);
});

it.each(["back", "return"] as const)(
  "keeps received cash and alerts once after %s",
  async (action) => {
    const { workingOrderId: id, reserve, deps } = await customerOrder();
    const { paymentRef } = await reserve();
    await seedCashWithTip(venue.db, id, venue.operatorId);
    const provider = {
      provider: "sumup",
      initiate: vi.fn(),
      lookup: async () => ({ state: "expired" as const, checkoutId: randomUUID() }),
      cancel: vi.fn(),
    };
    expect(
      await refreshOnlinePayment({ ...deps, cfg: venue.cfg }, provider, id, paymentRef, action),
    ).toBe("cancelled");
    const order = () => venue.db.select().from(workingOrders).where(eq(workingOrders.id, id));
    expect(await order()).toMatchObject([{ status: "open" }]);
    const alerts = () =>
      venue.db.select().from(incidents).where(eq(incidents.code, "payment.online_attention"));
    expect.soft(await alerts()).toHaveLength(action === "back" ? 1 : 0);
    for (let pass = 0; pass < 2; pass++)
      await inTx(venue, (tx) =>
        abandonExpiredOrders(tx, new Date(venue.clock.now().instant.getTime() + 600001)),
      );
    expect(await order()).toMatchObject([{ status: "open" }]);
    expect(await alerts()).toMatchObject([
      { acknowledgedAt: null, params: { payments: [{ workingOrderId: id, outcome: "received" }] } },
    ]);
  },
);

it.each([true, false])(
  "keeps a released payment failed and saves late charges only for its checkout (matches %s)",
  async (matches) => {
    const { reserve, deps, workingOrderId } = await customerOrder();
    const { paymentRef } = await reserve();
    const checkoutId = randomUUID();
    const externalRef = randomUUID();
    let started!: () => void;
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const lookup = vi
      .fn<PolledPaymentProvider["lookup"]>()
      .mockImplementationOnce(async () => {
        started();
        await held;
        return { state: "paid", checkoutId: matches ? checkoutId : randomUUID(), externalRef };
      })
      .mockResolvedValueOnce({ state: "expired", checkoutId });
    const provider = { provider: "sumup", initiate: vi.fn(), lookup, cancel: vi.fn() };
    const refresh = (action: "back" | "return") =>
      refreshOnlinePayment(
        { ...deps, cfg: venue.cfg },
        provider,
        workingOrderId,
        paymentRef,
        action,
      );
    const late = refresh("return");
    await ready;
    try {
      expect(await refresh("back")).toBe("cancelled");
    } finally {
      release();
    }
    expect(await late).toBe("cancelled");
    expect(
      await venue.db.select().from(payments).where(eq(payments.paymentRef, paymentRef)),
    ).toMatchObject([
      {
        state: "failed",
        checkoutId,
        externalRef: matches ? externalRef : null,
        resolutionOutcome: "failed",
      },
    ]);
    const alerts = await venue.db
      .select()
      .from(incidents)
      .where(eq(incidents.code, "payment.online_attention"));
    expect(alerts).toMatchObject(
      matches
        ? [
            {
              acknowledgedAt: null,
              params: { payments: [{ workingOrderId, paymentRef, outcome: "unconfirmed" }] },
            },
          ]
        : [],
    );
    expect(fiscalRecordCount(venue, workingOrderId)).toBe(0);
  },
);

it("blocks staff changes to an unpaid guest order through adjustments, cancellation and deferred close", async () => {
  const { workingOrderId: id } = await customerOrder();
  const check = async (action: string, fields: Record<string, unknown>) => {
    const { workingOrderId } = await customerOrder();
    const url = "/api/working-orders/" + workingOrderId + "/";
    const reply = await send(venue.app, venue.cookie, "POST", url + action, {
      expectedRevision: 0,
      expectedEdit: null,
      ...fields,
    });
    expect.soft(reply.json.code, action).toBe("working_order.not_open");
  };
  await check("adjustments", {
    submissionId: randomUUID(),
    lineId: null,
    note: null,
    action: "discount_percent",
    percentBp: 1000,
    reasonId: await inTx(venue, (tx) => reasonIdOf(tx, COMP_BILL_REASON)),
  });
  const cancel = await cancelItemHttp(venue.db, venue.app, venue.cookie, id, 1);
  expect.soft(cancel.json.code, "cancel-item").toBe("working_order.not_open");
  await inTx(venue, (tx) =>
    tx
      .update(deviceProfiles)
      .set({ capabilities: ["close-deferred"] })
      .where(eq(deviceProfiles.name, "Counter till")),
  );
  await check("close-deferred", {
    submissionId: randomUUID(),
    expectedTotal: "25.00",
    invoiceType: "F2",
    recipient: null,
    delivery: null,
    receiptLanguage: "es-ES",
    partyFinish: null,
  });
});

it("blocks staff changes to a copied unpaid guest order", async () => {
  const { workingOrderId: id } = await customerOrder();
  await inTx(venue, (tx) =>
    tx.update(workingOrders).set({ beforeRestore: true }).where(eq(workingOrders.id, id)),
  );
  const reply = await send(
    venue.app,
    venue.cookie,
    "POST",
    "/api/working-orders/" + id + "/copied-bill-answer",
    { expectedRevision: 0, expectedEdit: null, answer: "normal" },
  );
  expect(reply.json.code).toBe("working_order.not_open");
});

it("blocks staff changes to a discount on an unpaid guest order", async () => {
  const id = randomUUID();
  await inTx(venue, (tx) =>
    createOpenOrder(
      tx,
      venue.cfg,
      id,
      [{ menuItemId: venue.offerFor("Steak"), quantity: "1" }],
      null,
    ),
  );
  await compWholeBill(venue, id, 1000);
  const [discount] = await venue.db
    .select()
    .from(billDiscounts)
    .where(eq(billDiscounts.workingOrderId, id));
  const [order] = await inTx(venue, (tx) =>
    tx
      .update(workingOrders)
      .set({ source: "customer", deviceId: null })
      .where(eq(workingOrders.id, id))
      .returning(),
  );
  const reply = await send(
    venue.app,
    venue.cookie,
    "DELETE",
    "/api/working-orders/" + id + "/discounts/" + discount!.id,
    { submissionId: randomUUID(), expectedRevision: order!.revision, expectedEdit: null },
  );
  expect(reply.json.code).toBe("working_order.not_open");
});

it.each(["expired", "cancelled", "expired without retry"] as const)(
  "claims only the released checkout once after it was %s",
  async (release) => {
    const { reserve, request, workingOrderId, deps, checkout } = await customerOrder();
    const { paymentRef } = await reserve();
    const checkoutId = randomUUID();
    const externalRef = randomUUID();
    const lookup = vi
      .fn<PolledPaymentProvider["lookup"]>()
      .mockResolvedValue(
        release !== "cancelled"
          ? { state: "expired", checkoutId }
          : { state: "pending", checkoutId, declined: false },
      );
    const provider = {
      provider: "sumup",
      initiate: vi.fn(),
      lookup,
      cancel: vi.fn<PolledPaymentProvider["cancel"]>().mockResolvedValue("cancelled"),
    };
    const refresh = (ref: string, action: "back" | "return") =>
      refreshOnlinePayment({ ...deps, cfg: venue.cfg }, provider, workingOrderId, ref, action);
    expect(await refresh(paymentRef, release !== "cancelled" ? "return" : "back")).toBe(
      "cancelled",
    );
    const read = collectionPaymentReader(venue.db);
    expect(await read(paymentRef)).toEqual({ state: "stopped", declined: false });
    if (release === "expired") {
      const retry = await reserve({ ...request, submissionId: randomUUID() });
      lookup.mockResolvedValue({
        state: "paid",
        checkoutId: randomUUID(),
        externalRef: randomUUID(),
      });
      expect(await refresh(retry.paymentRef, "return")).toBe("paid");
    }
    const now = venue.clock.now().instant;
    const verified = {
      provider: "sumup",
      paymentRef,
      checkoutId,
      externalRef,
      amount: decimal("27.00"),
      at: now,
      settledAt: now,
    };
    const claim = (input = verified) => inTx(venue, (tx) => claimAbandonedCapture(tx, input));
    const order = () =>
      venue.db.select().from(workingOrders).where(eq(workingOrders.id, workingOrderId));
    const rows = () =>
      venue.db.select().from(payments).where(eq(payments.workingOrderId, workingOrderId));
    const before = await order();
    lookup.mockResolvedValue({ state: "paid", checkoutId, externalRef });
    expect(await refresh(paymentRef, "return")).toBe("cancelled");
    expect((await rows()).find((row) => row.paymentRef === paymentRef)).toMatchObject({
      state: "failed",
      checkoutId,
      externalRef,
      reconcileRemediatedAt: null,
    });
    const other = (await rows()).filter((row) => row.paymentRef !== paymentRef);
    expect(await claim({ ...verified, externalRef: randomUUID() })).toBeUndefined();
    expect(await claim({ ...verified, checkoutId: randomUUID() })).toBeUndefined();
    expect(await claim({ ...verified, amount: decimal("25.00") })).toBeUndefined();
    const claimed = await Promise.all([claim(), claim()]);
    expect(claimed.filter(Boolean)).toMatchObject([
      { paymentRef, externalRef, workingOrderStatus: before[0]!.status },
    ]);
    expect(await read(paymentRef)).toEqual({ state: "waiting", declined: false });
    const after = await rows();
    expect(after.find((row) => row.paymentRef === paymentRef)).toMatchObject({
      state: "captured",
      resolutionOutcome: "failed",
      checkoutId,
      externalRef,
      reconcileRemediatedAt: now.toISOString(),
      saleId: null,
    });
    expect(after.filter((row) => row.paymentRef !== paymentRef)).toEqual(other);
    expect(await order()).toEqual(before);
    expect.soft(await refresh(paymentRef, "return")).toBe("cancelled");
    expect.soft(await checkout(provider)()).toEqual({ state: "cancelled" });
    if (release === "expired without retry") {
      await inTx(venue, (tx) => abandonExpiredOrders(tx, new Date(now.getTime() + 600001)));
      expect(await order()).toMatchObject([{ status: "abandoned" }]);
    }
    expect(fiscalRecordCount(venue, workingOrderId)).toBe(release === "expired" ? 1 : 0);
    if (release === "expired") {
      await inTx(venue, (tx) => recordFailedRefund(tx, verified));
      expect(await read(paymentRef)).toMatchObject({ state: "waiting" });
      const manager = await managementPayments(venue, now.toISOString());
      const list = await manager("/management-api/payments/abandoned-refunds", undefined, "GET");
      expect(list.json).toEqual([]);
      expect((await reopenInPlace(venue, workingOrderId)).status).toBe(200);
    } else {
      await inTx(venue, (tx) => recordRefund(tx, verified));
      expect(await read(paymentRef)).toEqual({ state: "refunded", declined: false });
    }
  },
);

it("records the wrong amount on return after release", async () => {
  const { reserve, deps, workingOrderId } = await customerOrder();
  const { paymentRef } = await reserve();
  const checkoutId = randomUUID();
  const externalRef = randomUUID();
  const lookup = vi
    .fn()
    .mockResolvedValueOnce({ state: "expired", checkoutId })
    .mockRejectedValueOnce(
      new CheckoutAmountMismatch(checkoutId, externalRef, decimal("30.00"), "EUR"),
    );
  const provider = { provider: "sumup", lookup, initiate: vi.fn(), cancel: vi.fn() };
  const loop = { ...deps, cfg: venue.cfg };
  const check = () => refreshOnlinePayment(loop, provider, workingOrderId, paymentRef, "return");
  expect(await check()).toBe("cancelled");
  expect(await check()).toBe("cancelled");
  expect(
    await venue.db.select().from(payments).where(eq(payments.paymentRef, paymentRef)),
  ).toMatchObject([{ state: "failed", checkoutId, externalRef }]);
  expect(
    await venue.db.select().from(incidents).where(eq(incidents.code, "payment.capture_mismatch")),
  ).toMatchObject([{ params: { payments: [{ paymentRef, externalRef }] } }]);
});

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

it("recovers a paid guest checkout on boot without either callback", async () => {
  const fixture = ephemeralServerFixture();
  fixture.beforeServerStarts();
  const { reserve, workingOrderId } = await customerOrder();
  const { paymentRef } = await reserve();
  await inTx(venue, (tx) =>
    putCredential(tx, loadKeyRing(TRADING_BOOT_KEY_ENV), {
      personId: null,
      purpose: "payments.sumup",
      value: { apiKey: "synthetic", merchantCode: "MC" },
    }),
  );
  const money = { merchant_code: "MC", amount: 27, currency: "EUR" };
  const transaction = randomUUID();
  const checkout = {
    ...money,
    id: randomUUID(),
    checkout_reference: paymentRef,
    status: "PAID",
    transaction_id: transaction,
    transactions: [{ ...money, id: transaction, status: "SUCCESSFUL" }],
  };
  const localFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url).startsWith("http://127.0.0.1:")) return localFetch(url, init);
    if (String(url) === "https://api.sumup.com/v0.1/checkouts?checkout_reference=" + paymentRef)
      return Response.json([checkout]);
    return Response.json({ items: [], links: [] });
  });
  try {
    await withTradingBootServer(
      {
        db: venue.db,
        nodeId: venue.cfg.nodeId,
        scratchPrefix: "guest-payment-",
        start: (env) => fixture.startServer(env, env, { boxHost: synchronisedBoxHost() }),
        httpPort: fixture.httpPort,
      },
      async () => {
        await untilBoxAnswers(async () => {
          expect(
            await venue.db.select().from(payments).where(eq(payments.paymentRef, paymentRef)),
          ).toMatchObject([{ externalRef: transaction, checkoutId: checkout.id }]);
          expect(fiscalRecordCount(venue, workingOrderId)).toBe(1);
        });
      },
    );
  } finally {
    vi.unstubAllGlobals();
  }
}, 60000);

async function scheduledOrder() {
  const order = await customerOrder();
  const orderId = order.workingOrderId;
  const [saved] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, orderId));
  const deadline = Date.parse(saved!.openedAt) + 600000;
  const wantedAt = new Date(deadline + 3600000).toISOString();
  await inTx(venue, (tx) =>
    tx.insert(collectionSchedule).values({
      orderId,
      wantedAt,
      countedAt: wantedAt,
      prepareAt: wantedAt,
      name: "Guest",
      email: order.request.receiptEmail,
      language: "en",
    }),
  );
  return { ...order, deadline, wantedAt };
}

async function answerCollection(id: string, paid = false, expectedRevision = 0) {
  const reply = await send(
    venue.app,
    venue.cookie,
    "POST",
    "/api/working-orders/" + id + "/copied-bill-answer",
    {
      expectedRevision,
      expectedEdit: null,
      ...(paid
        ? { answer: "paid_on_old_box", oldInvoiceNumber: "T1-000415" }
        : { answer: "normal" }),
    },
  );
  return reply.json;
}

it("shows a copied collection only in Counter orders and keeps staff edits and cash closed", async () => {
  const { workingOrderId: id, wantedAt, deadline } = await scheduledOrder();
  const get = (url: string) => send(venue.app, venue.cookie, "GET", url);
  const rows = async () => (await get("/api/bills?owed=true&counter=true")).json.rows;
  const other = await customerOrder();
  expect(await rows()).toEqual([]);
  await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  expect(await rows()).toMatchObject([
    {
      workingOrderId: id,
      copiedCollection: {
        revision: 0,
        name: "Guest",
        wantedAt,
        payBy: new Date(deadline).toISOString(),
        items: [{ name: "Steak" }],
      },
    },
  ]);
  expect(await answerCollection(other.workingOrderId)).toMatchObject({
    code: "working_order.not_open",
  });
  expect((await get("/api/bills")).json.rows).toEqual([]);
  expect((await get("/api/bills/" + id)).json.code).toBe("working_order.not_found");
  expect((await cashPayment(venue, venue.cookie, id, "25.00")).json.code).toBe(
    "copied_bill.unanswered",
  );
  expect(
    (
      await send(venue.app, venue.cookie, "DELETE", "/api/working-orders/" + id, {
        expectedEdit: null,
      })
    ).json.code,
  ).toBe("working_order.not_open");
  expect(await answerCollection(id)).toEqual({ revision: 1 });
  expect((await cashPayment(venue, venue.cookie, id, "25.00")).json.code).toBe(
    "working_order.not_open",
  );
  expect(await rows()).toEqual([]);
});

it("hides the copied collection and refuses the answer without take-orders", async () => {
  const { workingOrderId: id } = await scheduledOrder();
  await inTx(venue, async (tx) => {
    await leaveOpenBillsForStaffTx(tx, "restore");
    await tx
      .update(deviceProfiles)
      .set({ capabilities: ["close-deferred"] })
      .where(eq(deviceProfiles.name, "Counter till"));
  });
  expect((await send(venue.app, venue.cookie, "GET", "/api/bills?counter=true")).json.rows).toEqual(
    [],
  );
  expect(await answerCollection(id)).toMatchObject({ code: "device.forbidden_action" });
});

it("Not paid lets the guest pay once for a copied collection", async () => {
  const { workingOrderId: id, reserve } = await scheduledOrder();
  await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  expect(await answerCollection(id, false, 1)).toMatchObject({ code: "working_order.out_of_date" });
  await expect(reserve()).rejects.toMatchObject({ code: "copied_bill.unanswered" });
  expect(await answerCollection(id)).toEqual({ revision: 1 });
  const first = await reserve();
  expect(first.created).toBe(true);
  expect(await reserve()).toEqual({ ...first, created: false });
  expect(await venue.db.select().from(copiedBillAnswers)).toMatchObject([
    { workingOrderId: id, answer: "normal", personId: venue.operatorId, billRevision: 0 },
  ]);
});

it("Paid closes a copied collection without charging again", async () => {
  const { workingOrderId: id, reserve, deadline, deps } = await scheduledOrder();
  await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  expect(await answerCollection(id, true)).toEqual({ revision: 1 });
  expect(await orderState(id)).toBe("abandoned");
  await expect(reserve()).rejects.toMatchObject({ code: "working_order.not_open" });
  expect(await venue.db.select().from(copiedBillAnswers)).toMatchObject([
    {
      workingOrderId: id,
      answer: "paid_on_old_box",
      personId: venue.operatorId,
      oldInvoiceNumber: "T1-000415",
    },
  ]);
  const { collectionOrderView } = await import("./collection-view.js");
  for (const now of [new Date(deadline - 1), new Date(deadline)]) {
    const view = await inTx(venue, (tx) =>
      collectionOrderView(tx, id, { now, payment: null, language: undefined }),
    );
    expect
      .soft(view)
      .toMatchObject({ state: "received", number: expect.any(Number), paid: "25.00", payBy: null });
  }
  const { createOrderKey } = await import("./collection-key.js");
  const ring = loadKeyRing(TRADING_BOOT_KEY_ENV);
  const key = await inTx(venue, (tx) => createOrderKey(tx, ring, id));
  const write = collectionPaymentWriter(
    { ...deps, cfg: venue.cfg, invoiceEmailAvailable: async () => true },
    ring,
    { provider: "sumup", initiate: vi.fn(), lookup: vi.fn(), cancel: vi.fn() },
  );
  expect(
    await write(key, { submissionId: randomUUID(), expectedTotal: "25.00" }, "https://example.org"),
  ).toMatchObject({ error: { code: "order.not_payable", params: { state: "paid" } } });
  expect(await venue.db.select().from(billPayments)).toEqual([]);
  expect(await venue.db.select().from(ticketItems)).toEqual([]);
  expect(fiscalRecordCount(venue, id)).toBe(0);
});

it("Not paid waits for confirmed time to start a missing collection deadline", async () => {
  const { workingOrderId: id, reserve } = await scheduledOrder();
  await inTx(venue, async (tx) => {
    await tx.update(workingOrders).set({ trustedOpenedAt: null }).where(eq(workingOrders.id, id));
    await leaveOpenBillsForStaffTx(tx, "restore");
  });
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 1200000 });
  try {
    let clockHeld = true;
    venue.app = venue.appWith({ clockUnconfirmed: () => clockHeld });
    expect(await answerCollection(id)).toMatchObject({ code: "clock.unconfirmed" });
    clockHeld = false;
    expect(await answerCollection(id)).toEqual({ revision: 1 });
    await inTx(venue, (tx) => abandonExpiredOrders(tx, new Date(Date.now() + 599999)));
    expect(await orderState(id)).toBe("open");
    vi.setSystemTime(Date.now() + 600000);
    await expect(reserve()).rejects.toMatchObject({ code: "working_order.not_open" });
  } finally {
    vi.useRealTimers();
  }
});

it("a late Not paid leaves the copied collection to expire", async () => {
  const { workingOrderId: id, deadline, reserve } = await scheduledOrder();
  await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(deadline);
    expect(await answerCollection(id)).toEqual({ revision: 1 });
    await expect(reserve()).rejects.toMatchObject({ code: "working_order.not_open" });
    await inTx(venue, (tx) => abandonExpiredOrders(tx, new Date(deadline)));
    expect(await orderState(id)).toBe("abandoned");
  } finally {
    vi.useRealTimers();
  }
});

it("a pending checkout blocks both answers on a copied collection", async () => {
  const { workingOrderId: id, reserve } = await scheduledOrder();
  await reserve();
  await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  for (const paid of [true, false]) {
    expect(await answerCollection(id, paid)).toMatchObject({ code: "order.payment_in_flight" });
  }
});

async function orderState(id: string) {
  const [row] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, id));
  return row!.status;
}

async function contact(id: string) {
  return venue.db
    .select({ name: collectionSchedule.name, email: collectionSchedule.email })
    .from(collectionSchedule)
    .where(eq(collectionSchedule.orderId, id));
}

it("expires only scheduled collections when the phone never starts payment", async () => {
  const other = await customerOrder();
  const { deadline, workingOrderId } = await scheduledOrder();
  const sweep = (at: number) => inTx(venue, (tx) => abandonExpiredOrders(tx, new Date(at)));
  await sweep(deadline - 1);
  expect(await orderState(workingOrderId)).toBe("open");
  expect(await contact(workingOrderId)).toEqual([
    { name: "Guest", email: expect.stringContaining("@") },
  ]);
  await sweep(deadline);
  expect(await orderState(workingOrderId)).toBe("abandoned");
  expect(await contact(workingOrderId)).toEqual([{ name: "", email: "" }]);
  expect(await orderState(other.workingOrderId)).toBe("open");
});

it("refuses even the first collection payment at the deadline before the sweep", async () => {
  const { reserve, deadline } = await scheduledOrder();
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(deadline);
    await expect(reserve()).rejects.toMatchObject({ code: "working_order.not_open" });
  } finally {
    vi.useRealTimers();
  }
});

it("lets a stopped collection retry and holds that unsettled payment at the original deadline", async () => {
  const { reserve, request, workingOrderId, deps, deadline } = await scheduledOrder();
  await inTx(venue, (tx) =>
    tx
      .update(workingOrders)
      .set({ openedAt: new Date(deadline - 1800000).toISOString() })
      .where(eq(workingOrders.id, workingOrderId)),
  );
  const { paymentRef } = await reserve();
  const provider: PolledPaymentProvider = {
    provider: "sumup",
    initiate: vi.fn(),
    lookup: async () => ({ state: "pending", checkoutId: randomUUID(), declined: false }),
    cancel: async () => "cancelled",
  };
  expect(
    await refreshOnlinePayment(
      { ...deps, cfg: venue.cfg },
      provider,
      workingOrderId,
      paymentRef,
      "back",
    ),
  ).toBe("cancelled");
  expect(await orderState(workingOrderId)).toBe("open");
  const retry = await reserve({ ...request, submissionId: randomUUID() });
  expect(retry.paymentRef).not.toBe(paymentRef);
  await inTx(venue, (tx) => abandonExpiredOrders(tx, new Date(deadline)));
  expect(await orderState(workingOrderId)).toBe("open");
});

it("counts ten minutes from clock confirmation when the original clock was wrong", async () => {
  const { deadline, workingOrderId } = await scheduledOrder();
  const confirm = (at: string | null) =>
    inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({ trustedOpenedAt: at })
        .where(eq(workingOrders.id, workingOrderId)),
    );
  const sweep = (at: number) => inTx(venue, (tx) => abandonExpiredOrders(tx, new Date(at)));
  await confirm(null);
  await sweep(deadline);
  expect(await orderState(workingOrderId)).toBe("open");
  await confirm(new Date(deadline).toISOString());
  await sweep(deadline + 599999);
  expect(await orderState(workingOrderId)).toBe("open");
  await sweep(deadline + 600000);
  expect(await orderState(workingOrderId)).toBe("abandoned");
});

it.each(["restore", "emergency_switch"] as const)(
  "refuses new money after %s but returns a saved reservation",
  async (marking) => {
    const unpaid = await scheduledOrder();
    const started = await scheduledOrder();
    const { paymentRef } = await started.reserve();
    await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, marking));

    await expect(started.reserve()).resolves.toEqual({ paymentRef, created: false });
    await expect(unpaid.reserve()).rejects.toMatchObject({ code: "copied_bill.unanswered" });
  },
);

it("keeps a copied collection unanswered when the original box may have taken payment", async () => {
  const { deadline, workingOrderId } = await scheduledOrder();
  await inTx(venue, (tx) =>
    tx
      .update(workingOrders)
      .set({ beforeRestore: true })
      .where(eq(workingOrders.id, workingOrderId)),
  );
  await inTx(venue, (tx) => abandonExpiredOrders(tx, new Date(deadline)));
  expect(await orderState(workingOrderId)).toBe("open");
});

it("refuses a first payment when correcting a fast clock moved opening back ten minutes", async () => {
  const { reserve, workingOrderId, deadline } = await scheduledOrder();
  await inTx(venue, (tx) =>
    tx
      .update(workingOrders)
      .set({ trustedOpenedAt: new Date(deadline - 1200000).toISOString() })
      .where(eq(workingOrders.id, workingOrderId)),
  );
  await expect(reserve()).rejects.toMatchObject({ code: "working_order.not_open" });
});

it("binds Pay and Stop to the collection key even when two orders use the same submission", async () => {
  const { createOrderKey } = await import("./collection-key.js");
  const ring = loadKeyRing(TRADING_BOOT_KEY_ENV);
  const a = await scheduledOrder();
  const b = await scheduledOrder();
  const key = (id: string) => inTx(venue, (tx) => createOrderKey(tx, ring, id));
  const first = await key(a.workingOrderId);
  const second = await key(b.workingOrderId);
  const page = {
    state: "pending" as const,
    checkoutId: randomUUID(),
    declined: false,
    url: "https://example.org/pay",
  };
  const cancel = vi.fn().mockResolvedValue("cancelled");
  const initiate = vi
    .fn()
    .mockResolvedValueOnce(page)
    .mockResolvedValueOnce({ ...page, checkoutId: randomUUID() });
  const { writePayment: write } = collectionPaymentRoutes(
    {
      ...a.deps,
      cfg: venue.cfg,
      invoiceEmailAvailable: async () => true,
      onlineProvider: async () => ({
        provider: "sumup",
        initiate,
        lookup: async () => page,
        cancel,
      }),
    },
    ring,
  );
  const origin = "https://example.org";
  const press = { submissionId: randomUUID(), expectedTotal: "25.00" };
  expect(await write("invalid", press, origin)).toEqual({
    status: 401,
    error: { code: "pass.invalid", params: {} },
  });
  expect(
    await write(
      first,
      {
        submissionId: press.submissionId,
        table: {
          billId: a.workingOrderId,
          what: { kind: "everything" },
          toBill: "25.00",
          tip: "0.00",
          receipt: { kind: "email", email: "guest@example.org", language: "es" },
        },
      },
      origin,
    ),
  ).toEqual({ status: 401, error: { code: "pass.invalid", params: {} } });
  const result = await write(first, press, origin);
  expect(result).toEqual({
    payment: {
      paymentId: expect.any(String),
      state: "waiting",
      declined: false,
      payUrl: page.url,
      amount: "25.00",
      toBill: "25.00",
      tip: "0.00",
      stopsAt: new Date(a.deadline).toISOString(),
    },
  });
  if (!result || !("payment" in result)) throw new Error("Missing payment");
  const stop = { paymentId: result.payment.paymentId };
  expect(await write(second, stop, origin)).toMatchObject({
    status: 401,
    error: { code: "pass.invalid" },
  });
  expect(cancel).not.toHaveBeenCalled();
  expect(await write(second, press, origin)).toMatchObject({
    status: 409,
    error: { code: "submission.id_reused" },
  });
  expect(await write(first, { ...press, expectedTotal: "24.00" }, origin)).toMatchObject({
    status: 409,
    error: { code: "submission.id_reused" },
  });
  expect(initiate).toHaveBeenCalledTimes(1);
  const leave = { ...stop, leave: true } as const;
  cancel.mockResolvedValueOnce("unresolved");
  expect(await write(first, leave, origin)).toMatchObject({ payment: { state: "waiting" } });
  expect(await orderState(a.workingOrderId)).toBe("open");
  expect(await write(first, stop, origin)).toMatchObject({
    payment: { ...stop, state: "stopped", payUrl: null },
  });
  expect(cancel).toHaveBeenCalledWith(page.checkoutId);
  expect(await orderState(a.workingOrderId)).toBe("open");
  expect(await write(first, leave, origin)).toMatchObject({ payment: { state: "stopped" } });
  expect(await orderState(a.workingOrderId)).toBe("abandoned");
  expect(await contact(a.workingOrderId)).toEqual([{ name: "", email: "" }]);
  expect(await write(first, press, origin)).toMatchObject({
    payment: { ...stop, state: "stopped", payUrl: null },
  });
  expect(await write(first, { ...press, expectedTotal: "24.00" }, origin)).toMatchObject({
    status: 409,
    error: { code: "submission.id_reused" },
  });
  expect(initiate).toHaveBeenCalledTimes(1);
  expect(await orderState(b.workingOrderId)).toBe("open");
});

it("answers a collection press with the corrected total or the pending payment, without another checkout", async () => {
  const { createOrderKey } = await import("./collection-key.js");
  const ring = loadKeyRing(TRADING_BOOT_KEY_ENV);
  const { workingOrderId, deps, deadline } = await scheduledOrder();
  const key = await inTx(venue, (tx) => createOrderKey(tx, ring, workingOrderId));
  const initiate = vi.fn().mockResolvedValue({
    state: "pending",
    checkoutId: randomUUID(),
    declined: false,
    url: "https://example.org/pay",
  });
  const write = collectionPaymentWriter(
    { ...deps, cfg: venue.cfg, invoiceEmailAvailable: async () => true },
    ring,
    { provider: "sumup", initiate, lookup: vi.fn(), cancel: vi.fn() },
  );
  const pay = (expectedTotal: string) =>
    write(key, { submissionId: randomUUID(), expectedTotal }, "https://example.org");
  expect(await pay("24.00")).toEqual({
    status: 409,
    error: { code: "payment.amount_changed", params: { toBill: "25.00", owed: "25.00" } },
  });
  expect(initiate).not.toHaveBeenCalled();
  const started = await pay("25.00");
  if (!started || !("payment" in started)) throw new Error("Missing payment");
  const pending = {
    status: 409,
    error: { code: "payment.in_progress", params: { paymentId: started.payment.paymentId } },
  };
  expect(await pay("25.00")).toEqual(pending);
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(deadline);
    expect(await pay("25.00")).toEqual(pending);
    vi.setSystemTime(deadline - 1000);
    await inTx(venue, (tx) =>
      tx
        .update(billPayments)
        .set({ state: "received", receivedAt: new Date().toISOString() })
        .where(eq(billPayments.workingOrderId, workingOrderId)),
    );
    expect(await pay("25.00")).toEqual(pending);
    vi.setSystemTime(deadline);
    expect(await pay("25.00")).toEqual(pending);
  } finally {
    vi.useRealTimers();
  }
  expect(initiate).toHaveBeenCalledTimes(1);
});

it("reports an expired collection at the payment deadline before and after the sweep", async () => {
  const { createOrderKey } = await import("./collection-key.js");
  const ring = loadKeyRing(TRADING_BOOT_KEY_ENV);
  const { workingOrderId, deps, deadline } = await scheduledOrder();
  const key = await inTx(venue, (tx) => createOrderKey(tx, ring, workingOrderId));
  const initiate = vi.fn();
  const write = collectionPaymentWriter(
    { ...deps, cfg: venue.cfg, invoiceEmailAvailable: async () => true },
    ring,
    { provider: "sumup", initiate, lookup: vi.fn(), cancel: vi.fn() },
  );
  const pay = () =>
    write(key, { submissionId: randomUUID(), expectedTotal: "25.00" }, "https://example.org");
  const expired = {
    status: 409,
    error: { code: "order.not_payable", params: { state: "expired" } },
  };
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(deadline);
    expect(await pay()).toEqual(expired);
    await inTx(venue, (tx) => abandonExpiredOrders(tx, new Date(deadline)));
    expect(await pay()).toEqual(expired);
    expect(initiate).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it("refuses a new submission for an already paid collection but replays the original", async () => {
  const { createOrderKey } = await import("./collection-key.js");
  const ring = loadKeyRing(TRADING_BOOT_KEY_ENV);
  const { workingOrderId, deps, reserve, request, wantedAt } = await scheduledOrder();
  const key = await inTx(venue, (tx) => createOrderKey(tx, ring, workingOrderId));
  await reserve({ ...request, applied: decimal("25.00"), tip: decimal("0") });
  const paid = { state: "paid" as const, checkoutId: randomUUID(), externalRef: randomUUID() };
  const initiate = vi.fn();
  const write = collectionPaymentWriter(
    { ...deps, cfg: venue.cfg, invoiceEmailAvailable: async () => true },
    ring,
    { provider: "sumup", initiate, lookup: async () => paid, cancel: vi.fn() },
  );
  const pay = (submissionId: string) =>
    write(key, { submissionId, expectedTotal: "25.00" }, "https://example.org");
  expect(await pay(request.submissionId)).toMatchObject({ payment: { state: "paid" } });
  expect(await pay(randomUUID())).toEqual({
    status: 409,
    error: { code: "order.not_payable", params: { state: "paid" } },
  });
  expect(await pay(request.submissionId)).toMatchObject({ payment: { state: "paid" } });
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(Date.parse(wantedAt) + 24 * 60 * 60 * 1000);
    expect(await pay(request.submissionId)).toMatchObject({ payment: { state: "paid" } });
    expect(await pay(randomUUID())).toEqual({
      status: 410,
      error: { code: "order.closed", params: {} },
    });
  } finally {
    vi.useRealTimers();
  }
  expect(initiate).not.toHaveBeenCalled();
  expect(fiscalRecordCount(venue, workingOrderId)).toBe(1);
});

it("reports a collection cancelled before its payment deadline without starting checkout", async () => {
  const { createOrderKey } = await import("./collection-key.js");
  const ring = loadKeyRing(TRADING_BOOT_KEY_ENV);
  const { workingOrderId, deps } = await scheduledOrder();
  const key = await inTx(venue, (tx) => createOrderKey(tx, ring, workingOrderId));
  await inTx(venue, (tx) =>
    tx
      .update(workingOrders)
      .set({ status: "abandoned" })
      .where(eq(workingOrders.id, workingOrderId)),
  );
  const initiate = vi.fn();
  const write = collectionPaymentWriter(
    { ...deps, cfg: venue.cfg, invoiceEmailAvailable: async () => true },
    ring,
    { provider: "sumup", initiate, lookup: vi.fn(), cancel: vi.fn() },
  );
  expect(
    await write(key, { submissionId: randomUUID(), expectedTotal: "25.00" }, "https://example.org"),
  ).toEqual({
    status: 409,
    error: { code: "order.not_payable", params: { state: "cancelled" } },
  });
  expect(initiate).not.toHaveBeenCalled();
});

it("reports starting until the collection checkout page arrives", async () => {
  const { createOrderKey } = await import("./collection-key.js");
  const ring = loadKeyRing(TRADING_BOOT_KEY_ENV);
  const { workingOrderId, deps } = await scheduledOrder();
  const key = await inTx(venue, (tx) => createOrderKey(tx, ring, workingOrderId));
  const initiate = vi.fn().mockRejectedValue(new Error("lost reply"));
  const lookup = vi.fn().mockResolvedValue({
    state: "pending",
    checkoutId: randomUUID(),
    declined: true,
    url: "https://example.org/pay",
  });
  const write = collectionPaymentWriter(
    { ...deps, cfg: venue.cfg, invoiceEmailAvailable: async () => true },
    ring,
    { provider: "sumup", initiate, lookup, cancel: vi.fn() },
  );
  const press = { submissionId: randomUUID(), expectedTotal: "25.00" };
  const pay = () => write(key, press, "https://example.org");
  const first = await pay();
  expect(first).toMatchObject({ payment: { state: "starting", payUrl: null, declined: false } });
  if (!first || !("payment" in first)) throw new Error("Missing payment");
  const { paymentId } = first.payment;
  expect(await pay()).toMatchObject({
    payment: { paymentId, state: "waiting", declined: true, payUrl: "https://example.org/pay" },
  });
  expect(await collectionPaymentReader(venue.db)(paymentId)).toEqual({
    state: "waiting",
    declined: true,
  });
  expect(initiate).toHaveBeenCalledTimes(1);
  expect(lookup).toHaveBeenCalledTimes(1);
});

it("checks SumUp on return and serves the saved answer without polling SumUp again", async () => {
  const { createOrderKey } = await import("./collection-key.js");
  const ring = loadKeyRing(TRADING_BOOT_KEY_ENV);
  const { deps, workingOrderId } = await scheduledOrder();
  const key = await inTx(venue, (tx) => createOrderKey(tx, ring, workingOrderId));
  const service = { ...deps, cfg: venue.cfg, invoiceEmailAvailable: async () => true };
  const origin = "https://example.org";
  const page = {
    state: "pending" as const,
    checkoutId: randomUUID(),
    declined: false,
    url: "https://example.org/pay",
  };
  const lookup = vi.fn().mockResolvedValue({ ...page, declined: true });
  const provider = {
    provider: "sumup",
    initiate: vi.fn().mockResolvedValue(page),
    lookup,
    cancel: vi.fn(),
  };
  const view = createPublicMenuView(venue.db, "en");
  onTestFinished(() => view.close());
  const app = createCustomerMenuApp(
    await guestBuild(),
    {
      ...view,
      ...collectionPaymentRoutes({ ...service, onlineProvider: async () => provider }, ring),
    },
    async () => true,
    () => {},
    undefined,
    async (candidate) => (candidate === origin ? origin : "https://new.example.org"),
  );
  const start = await app.request("/_order/api/payments", {
    method: "POST",
    headers: { origin, authorization: "Bearer " + key, "content-type": "application/json" },
    body: JSON.stringify({ submissionId: randomUUID(), collection: { expectedTotal: "25.00" } }),
  });
  expect(start.status).toBe(200);
  const {
    payment: { paymentId: paymentRef },
  } = (await start.json()) as { payment: { paymentId: string } };
  expect(provider.initiate).toHaveBeenCalledWith(
    expect.objectContaining({ redirectUrl: origin + "/_order/back/" + paymentRef }),
  );
  expect((await app.request("/_order/back/" + randomUUID())).status).toBe(404);
  const read = async () =>
    (await app.request("/_order/api/payments/" + paymentRef + "?state=paid")).json();
  expect(await read()).toEqual({ version: 1, state: "waiting", declined: false });
  expect(lookup).not.toHaveBeenCalled();
  const back = await app.request("/_order/back/" + paymentRef + "?state=paid&checkoutId=other");
  expect(back.status).toBe(200);
  expect(back.headers.get("cache-control")).toBe("no-store");
  expect(back.headers.get("referrer-policy")).toBe("no-referrer");
  expect(back.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  const html = await back.text();
  expect(JSON.parse(html.split('id="customer-menu-data">')[1]!.split("</script>")[0]!)).toEqual({
    payment: { paymentId: paymentRef, state: "waiting", declined: true },
  });
  expect(await read()).toEqual({ version: 1, state: "waiting", declined: true });
  expect(lookup).toHaveBeenCalledExactlyOnceWith({
    paymentRef,
    amount: "25.00",
    currency: "EUR",
    checkoutId: page.checkoutId,
  });
  expect((await app.request("/_order/back/" + paymentRef)).status).toBe(200);
  expect(lookup).toHaveBeenCalledTimes(1);
  await new Promise((resolve) => setTimeout(resolve, 2010));
  let release!: () => void;
  lookup.mockImplementation(
    () =>
      new Promise((resolve) => {
        release = () => resolve(page);
      }),
  );
  try {
    const replies = await Promise.all([1, 2].map(() => app.request("/_order/back/" + paymentRef)));
    expect(replies.map((r) => r.status)).toEqual([200, 200]);
    expect(lookup).toHaveBeenCalledTimes(2);
  } finally {
    release();
    await app.request("/_order/back/" + paymentRef);
  }
  deps.admission.requireRestart();
  expect(await collectionPaymentReturn(service, provider)(paymentRef)).toMatchObject({
    state: "waiting",
  });
});

it("answers a copied Pay from storage and refuses a fresh press without retry", async () => {
  const { createOrderKey } = await import("./collection-key.js");
  const ring = loadKeyRing(TRADING_BOOT_KEY_ENV);
  const { deps, workingOrderId, reserve, request } = await scheduledOrder();
  const key = await inTx(venue, (tx) => createOrderKey(tx, ring, workingOrderId));
  const { paymentRef } = await reserve({
    ...request,
    applied: decimal("25.00"),
    tip: decimal("0"),
  });
  await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  const lookup = vi.fn().mockResolvedValue(null);
  const initiate = vi.fn();
  const write = collectionPaymentWriter(
    { ...deps, cfg: venue.cfg, invoiceEmailAvailable: async () => true },
    ring,
    { provider: "sumup", initiate, lookup, cancel: vi.fn() },
  );
  const pay = (submissionId: string, expectedTotal = "25.00") =>
    write(key, { submissionId, expectedTotal }, "https://example.org");
  expect(await pay(request.submissionId, "26.00")).toMatchObject({
    error: { code: "submission.id_reused" },
  });
  expect(await pay(request.submissionId)).toMatchObject({
    payment: { paymentId: paymentRef, payUrl: null, stopsAt: null },
  });
  expect(lookup).not.toHaveBeenCalled();
  expect(initiate).not.toHaveBeenCalled();
  expect(await pay(randomUUID())).toEqual({
    status: 409,
    error: { code: "copied_bill.unanswered", params: {} },
  });
});

it("returns a definite refusal when email is unavailable or the bill has been placed", async () => {
  const { createOrderKey } = await import("./collection-key.js");
  const ring = loadKeyRing(TRADING_BOOT_KEY_ENV);
  const { deps, workingOrderId } = await scheduledOrder();
  const key = await inTx(venue, (tx) => createOrderKey(tx, ring, workingOrderId));
  const write = collectionPaymentWriter(
    { ...deps, cfg: venue.cfg, invoiceEmailAvailable: async () => false },
    ring,
    { provider: "sumup", initiate: vi.fn(), lookup: vi.fn(), cancel: vi.fn() },
  );
  const pay = () =>
    write(key, { submissionId: randomUUID(), expectedTotal: "25.00" }, "https://example.org");
  expect(await pay()).toEqual({
    status: 409,
    error: { code: "invoice_delivery.email_unavailable", params: {} },
  });
  await seedCashWithTip(venue.db, workingOrderId, venue.operatorId);
  expect(await pay()).toMatchObject({ status: 409, error: { code: "bill.payments_received" } });
  await inTx(venue, (tx) =>
    tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, workingOrderId)),
  );
  expect(await pay()).toEqual({
    status: 409,
    error: { code: "working_order.not_open", params: {} },
  });
});
