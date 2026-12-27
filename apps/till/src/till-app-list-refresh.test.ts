import { cashCollection } from "../test/bill-pay-app.js";
import { collectFindBillCashExact } from "../test/cash-pay.js";
import { page } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountWidget, startCounterBasket } from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { ServerRouter } from "./api/server-router.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { CounterWaitingOrder, HeldOrderSummary } from "./api/orders-api.js";
import {
  coffee,
  counter,
  currentApi,
  defaultMenu,
  emit,
  fixtureOffers,
  lock,
  mountApp,
  shell,
  stubApi,
  tenderPay,
  till,
} from "../test/till-app-fixture.js";
import {
  alertShown,
  counterOrderAfterCard,
  heldSummary,
  ticket,
  closeTicket,
  selectDebt,
  BOX,
  CLOUD,
  probeFetch,
  memoryStorage,
} from "../test/till-app-shared.js";

describe("a failed list refresh after a successful write", () => {
  // Fake timers from mount on: the retry countdown is a chain of one-second timeouts.
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function settle(el: TillApp): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
    await el.updateComplete;
  }

  async function toCounterFake(el: TillApp): Promise<TillCounterScreen> {
    await settle(el);
    emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await settle(el);
    await startCounterBasket(el);
    return counter(el)!;
  }

  async function tick(el: TillApp, ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
    await el.updateComplete;
  }

  const notice = (el: TillApp, list: "held" | "waiting") =>
    el.shadowRoot!.querySelector<HTMLElement>(`[data-refresh-notice="${list}"]`)!;
  const message = (el: TillApp, list: "held" | "waiting") =>
    notice(el, list).querySelector<HTMLElement>(".refresh-message")!.textContent!.trim();
  const countdown = (el: TillApp, list: "held") =>
    notice(el, list).querySelector<HTMLElement>(".refresh-countdown")?.textContent?.trim() ?? "";
  const tryAgain = (el: TillApp, list: "held") =>
    notice(el, list).querySelector<HTMLElement>("wt-button[data-refresh-retry]");
  const alertText = (el: TillApp) => alertShown(el)?.textContent ?? "";
  const secondsLeft = (n: number) =>
    n === 1 ? t("refresh.retry_in_one") : t("refresh.retry_in").replace("{n}", String(n));

  /** The login's own read succeeds; every read after it fails until the test says otherwise. */
  function failingAfterLogin<T>(first: T) {
    return vi.fn().mockResolvedValueOnce(first).mockRejectedValue(new TypeError("Failed to fetch"));
  }

  async function parkWithFailingRefresh() {
    const listWorkingOrders = failingAfterLogin<HeldOrderSummary[]>([]);
    const { el } = await mountApp({ listWorkingOrders });
    const c = await toCounterFake(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;
    emit(c, "park-order", { label: "Table 4" });
    await settle(el);
    return { el, c, listWorkingOrders };
  }

  it("park: the hold stands and the refresh failure is reported as one, never as held.park_error", async () => {
    const { el, c, listWorkingOrders } = await parkWithFailingRefresh();

    expect(currentApi.parkOrder).toHaveBeenCalledOnce();
    expect(listWorkingOrders).toHaveBeenCalledTimes(2);
    expect(c.store.lines).toHaveLength(0); // the hold succeeded, so the basket is cleared
    expect(alertText(el)).not.toContain(t("held.park_error"));
    expect(message(el, "held")).toBe(t("refresh.held_after_park"));
    expect(countdown(el, "held")).toBe(secondsLeft(5));
    expect(tryAgain(el, "held")).not.toBeNull();
  });

  it("counts down each second, retries after 5 s, then 10 s, then every 30 s", async () => {
    const { el, listWorkingOrders } = await parkWithFailingRefresh();

    await tick(el, 1000);
    expect(countdown(el, "held")).toBe(secondsLeft(4));
    await tick(el, 3000);
    expect(countdown(el, "held")).toBe(secondsLeft(1));
    expect(listWorkingOrders).toHaveBeenCalledTimes(2);
    await tick(el, 1000);
    expect(listWorkingOrders).toHaveBeenCalledTimes(3);
    expect(countdown(el, "held")).toBe(secondsLeft(10));
    await tick(el, 9000);
    expect(listWorkingOrders).toHaveBeenCalledTimes(3);
    await tick(el, 1000);
    expect(listWorkingOrders).toHaveBeenCalledTimes(4);
    expect(countdown(el, "held")).toBe(secondsLeft(30));
    await tick(el, 30_000);
    expect(listWorkingOrders).toHaveBeenCalledTimes(5);
    expect(countdown(el, "held")).toBe(secondsLeft(30));
  });

  it("a retry that succeeds shows the refreshed list and clears the message", async () => {
    const { el, listWorkingOrders } = await parkWithFailingRefresh();
    listWorkingOrders.mockResolvedValue([heldSummary]);

    await tick(el, 5000);

    expect(el.shadowRoot!.querySelector("[data-refresh-retry]")).toBeNull();
    expect(message(el, "held")).toBe("");
    expect(counter(el)!.heldOrders).toEqual([heldSummary]);
  });

  it("Try again retries at once, and a failure restarts the countdown at the next step", async () => {
    const { el, listWorkingOrders } = await parkWithFailingRefresh();
    await tick(el, 2000);

    tryAgain(el, "held")!.click();
    await settle(el);

    expect(listWorkingOrders).toHaveBeenCalledTimes(3);
    expect(countdown(el, "held")).toBe(secondsLeft(10));
    await tick(el, 3000); // the countdown the click replaced would have fired here
    expect(listWorkingOrders).toHaveBeenCalledTimes(3);
  });

  it("the announced message does not change as the countdown ticks", async () => {
    const { el } = await parkWithFailingRefresh();
    const region = notice(el, "held").querySelector<HTMLElement>('[role="status"]')!;
    const before = region.textContent;

    await tick(el, 1000);

    expect(region.textContent).toBe(before);
    expect(region.textContent).not.toContain(secondsLeft(4));
  });

  it("a second failure while a retry counts down joins that retry, keeping its countdown", async () => {
    const { el, c, listWorkingOrders } = await parkWithFailingRefresh();
    await tick(el, 2000);
    c.store.addProduct(coffee, "1");
    await el.updateComplete;
    emit(c, "park-order", { label: "Table 5" });
    await settle(el);
    expect(listWorkingOrders).toHaveBeenCalledTimes(3);
    expect(countdown(el, "held")).toBe(secondsLeft(3));

    await tick(el, 3000);

    expect(listWorkingOrders).toHaveBeenCalledTimes(4);
    await tick(el, 5000);
    expect(listWorkingOrders).toHaveBeenCalledTimes(4);
  });

  it("signing out stops the retries and clears the message", async () => {
    const { el, listWorkingOrders } = await parkWithFailingRefresh();

    emit(counter(el)!, "logout");
    await settle(el);
    await tick(el, 60_000);

    expect(listWorkingOrders).toHaveBeenCalledTimes(2);
    expect(el.shadowRoot!.querySelector("[data-refresh-retry]")).toBeNull();
  });

  it("while a retry is running it says so, and Try again does not start a second one", async () => {
    const { el, listWorkingOrders } = await parkWithFailingRefresh();
    let fail: (error: unknown) => void = () => undefined;
    listWorkingOrders.mockImplementationOnce(
      () => new Promise((_resolve, reject) => (fail = reject)),
    );

    tryAgain(el, "held")!.click();
    await settle(el);
    expect(countdown(el, "held")).toBe(t("refresh.retrying"));
    tryAgain(el, "held")!.click();
    await settle(el);
    expect(listWorkingOrders).toHaveBeenCalledTimes(3);

    fail(new TypeError("Failed to fetch"));
    await settle(el);
    expect(countdown(el, "held")).toBe(secondsLeft(10));
  });

  it("a retry that fails after the operator signed out does not bring the message back", async () => {
    const { el, listWorkingOrders } = await parkWithFailingRefresh();
    let fail: (error: unknown) => void = () => undefined;
    listWorkingOrders.mockImplementationOnce(
      () => new Promise((_resolve, reject) => (fail = reject)),
    );
    tryAgain(el, "held")!.click();
    await settle(el);

    emit(counter(el)!, "logout");
    await settle(el);
    fail(new TypeError("Failed to fetch"));
    await tick(el, 60_000);

    expect(el.shadowRoot!.querySelector("[data-refresh-retry]")).toBeNull();
    expect(listWorkingOrders).toHaveBeenCalledTimes(3);
  });

  it("an unattended operator's idle sign-out still falls due", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, inactivityTimeoutSeconds: 75 }),
    });
    await toCounterFake(el);
    await tick(el, 60_000);
    expect(lock(el)).toBeNull();
    await tick(el, 15_000);
    expect(lock(el)).not.toBeNull();
    expect(currentApi.logout).toHaveBeenCalledOnce();
  });

  it("automatic retries do not count as operator activity: the idle sign-out still falls due", async () => {
    const listWorkingOrders = failingAfterLogin<HeldOrderSummary[]>([]);
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, inactivityTimeoutSeconds: 20 }),
      listWorkingOrders,
    });
    const c = await toCounterFake(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;
    emit(c, "park-order", { label: "Table 4" });
    await settle(el);

    await tick(el, 15_000); // retries at 5 s and 15 s, both failing
    expect(listWorkingOrders).toHaveBeenCalledTimes(4);
    expect(lock(el)).toBeNull();

    await tick(el, 5000);
    expect(lock(el)).not.toBeNull();
    expect(currentApi.logout).toHaveBeenCalledOnce();
    await tick(el, 60_000);
    expect(listWorkingOrders).toHaveBeenCalledTimes(4);
  });

  it.each(["signing out", "a re-boot", "disconnecting"])(
    "%s while the post-write refresh is still pending starts no retry when that refresh fails",
    async (boundary) => {
      let fail: (error: unknown) => void = () => undefined;
      const listWorkingOrders = vi
        .fn()
        .mockResolvedValueOnce([])
        .mockImplementationOnce(() => new Promise((_resolve, reject) => (fail = reject)))
        .mockRejectedValue(new TypeError("Failed to fetch"));
      const router = new ServerRouter({
        origin: BOX,
        fetchImpl: probeFetch(),
        storage: memoryStorage(),
      });
      const { el } = await mountWidget<TillApp>("till-app", {
        api: stubApi({ listWorkingOrders }),
        router,
      });
      const c = await toCounterFake(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "park-order", { label: "Table 4" });
      await settle(el);
      expect(listWorkingOrders).toHaveBeenCalledTimes(2);

      if (boundary === "signing out") emit(c, "logout");
      else if (boundary === "a re-boot")
        router.dispatchEvent(
          new CustomEvent("server-changed", { detail: { from: BOX, to: CLOUD } }),
        );
      else el.remove();
      await settle(el);
      fail(new TypeError("Failed to fetch"));
      await tick(el, 60_000);

      expect(listWorkingOrders).toHaveBeenCalledTimes(2);
      expect(el.shadowRoot!.querySelector("[data-refresh-notice][data-active]")).toBeNull();
    },
  );

  /** A park's retry left in flight across a sign-out, then a new session whose sale's refresh fails. */
  async function retryInFlightAcrossSessions() {
    const { el, listWorkingOrders } = await parkWithFailingRefresh();
    let resolve: (rows: HeldOrderSummary[]) => void = () => undefined;
    let reject: (error: unknown) => void = () => undefined;
    listWorkingOrders.mockImplementationOnce(
      () =>
        new Promise((yes, no) => {
          resolve = yes;
          reject = no;
        }),
    );
    tryAgain(el, "held")!.click();
    await settle(el);
    emit(counter(el)!, "logout");
    await settle(el);
    listWorkingOrders.mockResolvedValueOnce([]);
    const c = await toCounterFake(el);
    c.store.addProduct(coffee, "1");
    await el.updateComplete;
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await settle(el);
    expect(listWorkingOrders).toHaveBeenCalledTimes(5);
    expect(message(el, "held")).toBe(t("refresh.held_after_sale"));
    expect(countdown(el, "held")).toBe(secondsLeft(5));
    return { el, listWorkingOrders, resolve, reject };
  }

  it("a retry from before a sign-out that succeeds late neither installs its rows nor clears the new session's notice", async () => {
    const { el, listWorkingOrders, resolve } = await retryInFlightAcrossSessions();

    resolve([heldSummary]);
    await settle(el);

    expect(counter(el)!.heldOrders).toEqual([]);
    expect(message(el, "held")).toBe(t("refresh.held_after_sale"));
    expect(countdown(el, "held")).toBe(secondsLeft(5));
    await tick(el, 5000);
    expect(listWorkingOrders).toHaveBeenCalledTimes(6);
  });

  it("a retry from before a sign-out that fails late changes neither the new session's message nor its countdown", async () => {
    const { el, listWorkingOrders, reject } = await retryInFlightAcrossSessions();

    reject(new TypeError("Failed to fetch"));
    await settle(el);

    expect(message(el, "held")).toBe(t("refresh.held_after_sale"));
    expect(countdown(el, "held")).toBe(secondsLeft(5));
    await tick(el, 5000);
    expect(listWorkingOrders).toHaveBeenCalledTimes(6);
  });

  it("an older refresh failing after a newer refresh of the list succeeded does not bring the notice back", async () => {
    const { el, c, listWorkingOrders } = await parkWithFailingRefresh();
    let fail: (error: unknown) => void = () => undefined;
    listWorkingOrders.mockImplementationOnce(
      () => new Promise((_resolve, reject) => (fail = reject)),
    );
    c.store.addProduct(coffee, "1");
    await el.updateComplete;
    emit(c, "park-order", { label: "Table 5" });
    await settle(el);
    listWorkingOrders.mockResolvedValueOnce([heldSummary]);
    tryAgain(el, "held")!.click();
    await settle(el);
    expect(tryAgain(el, "held")).toBeNull();

    fail(new TypeError("Failed to fetch"));
    await tick(el, 60_000);

    expect(message(el, "held")).toBe("");
    expect(tryAgain(el, "held")).toBeNull();
    expect(counter(el)!.heldOrders).toEqual([heldSummary]);
    expect(listWorkingOrders).toHaveBeenCalledTimes(4);
  });

  it("a newer write's failed refresh takes over a retry still in flight, whose late answer is then ignored", async () => {
    const { el, c, listWorkingOrders } = await parkWithFailingRefresh();
    let resolve: (rows: HeldOrderSummary[]) => void = () => undefined;
    listWorkingOrders.mockImplementationOnce(() => new Promise((yes) => (resolve = yes)));
    tryAgain(el, "held")!.click();
    await settle(el);
    expect(countdown(el, "held")).toBe(t("refresh.retrying"));

    c.store.addProduct(coffee, "1");
    await el.updateComplete;
    emit(c, "park-order", { label: "Table 5" });
    await settle(el);

    expect(countdown(el, "held")).toBe(secondsLeft(10));
    resolve([heldSummary]);
    await settle(el);
    expect(counter(el)!.heldOrders).toEqual([]);
    expect(countdown(el, "held")).toBe(secondsLeft(10));
    await tick(el, 10_000);
    expect(listWorkingOrders).toHaveBeenCalledTimes(5);
  });

  it("a discard refusal remains visible when its held-list refresh also fails", async () => {
    const { el } = await mountApp({
      abandonWorkingOrder: vi.fn().mockRejectedValue({ code: "order.payment_in_flight" }),
      listWorkingOrders: failingAfterLogin<HeldOrderSummary[]>([]),
    });
    const c = await toCounterFake(el);
    emit(c, "discard-order", { id: "wo-1" });
    await settle(el);
    expect(alertText(el)).toContain(codeMessage("order.payment_in_flight"));
    expect(alertText(el)).not.toContain(t("refresh.held"));
    expect(el.shadowRoot!.querySelector("[data-refresh-notice][data-active]")).toBeNull();
  });

  it.each(["a newer successful refresh", "signing out"])(
    "a failed discard refresh after %s installs no load-failure banner",
    async (boundary) => {
      let fail: (error: unknown) => void = () => undefined;
      const listWorkingOrders = vi
        .fn()
        .mockResolvedValueOnce([])
        .mockImplementationOnce(() => new Promise((_resolve, reject) => (fail = reject)))
        .mockResolvedValueOnce([heldSummary]);
      const { el } = await mountApp({ listWorkingOrders });
      const c = await toCounterFake(el);
      emit(c, "discard-order", { id: "wo-1" });
      await settle(el);
      if (boundary === "signing out") emit(c, "logout");
      else emit(c, "discard-order", { id: "wo-2" });
      await settle(el);
      fail(new TypeError("Failed to fetch"));
      await settle(el);
      expect(alertText(el)).not.toContain(t("refresh.held"));
      if (boundary !== "signing out") expect(counter(el)!.heldOrders).toEqual([heldSummary]);
    },
  );

  it("a plain list refresh that fails starts no retry, leaves a countdown alone, and takes over a retry in flight", async () => {
    const rejections: unknown[] = [];
    const onRejection = (event: PromiseRejectionEvent): void => {
      rejections.push(event.reason);
      event.preventDefault();
    };
    window.addEventListener("unhandledrejection", onRejection);
    try {
      const listWorkingOrders = failingAfterLogin<HeldOrderSummary[]>([]);
      const { el } = await mountApp({ listWorkingOrders });
      const c = await toCounterFake(el);

      emit(c, "discard-order", { id: "wo-1" });
      await settle(el);
      expect(listWorkingOrders).toHaveBeenCalledTimes(2);
      expect(alertText(el)).toContain(t("refresh.held"));
      expect(el.shadowRoot!.querySelector("[data-refresh-notice][data-active]")).toBeNull();

      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "park-order", { label: "Table 4" });
      await settle(el);
      await tick(el, 2000);
      emit(c, "discard-order", { id: "wo-1" });
      await settle(el);
      expect(listWorkingOrders).toHaveBeenCalledTimes(4);
      expect(message(el, "held")).toBe(t("refresh.held_after_park"));
      expect(countdown(el, "held")).toBe(secondsLeft(3));

      let resolve: (rows: HeldOrderSummary[]) => void = () => undefined;
      listWorkingOrders.mockImplementationOnce(() => new Promise((yes) => (resolve = yes)));
      tryAgain(el, "held")!.click();
      await settle(el);
      emit(c, "discard-order", { id: "wo-1" });
      await settle(el);
      expect(listWorkingOrders).toHaveBeenCalledTimes(6);
      expect(message(el, "held")).toBe(t("refresh.held_after_park"));
      expect(countdown(el, "held")).toBe(secondsLeft(10));

      resolve([heldSummary]);
      await settle(el);
      expect(countdown(el, "held")).toBe(secondsLeft(10));
      expect(counter(el)!.heldOrders).toEqual([]);
      expect(rejections).toHaveLength(0);
    } finally {
      window.removeEventListener("unhandledrejection", onRejection);
    }
  });

  it("cash sale: the ticket stands and the refresh failure never shows sale.unconfirmed", async () => {
    const listWorkingOrders = failingAfterLogin<HeldOrderSummary[]>([]);
    const { el } = await mountApp({ listWorkingOrders });
    const c = await toCounterFake(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await settle(el);

    expect(ticket(el)).not.toBeNull();
    expect(alertText(el)).not.toContain(t("sale.unconfirmed"));
    expect(alertText(el)).not.toContain(t("sale.error"));
    expect(message(el, "held")).toBe(t("refresh.held_after_sale"));
  });

  it("card sale: a captured payment's ticket stands and the refresh failure never shows sale.unconfirmed", async () => {
    const listWorkingOrders = failingAfterLogin<HeldOrderSummary[]>([]);
    const { el } = await mountApp({ listWorkingOrders });
    const c = await toCounterFake(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;

    emit(c, "collect-card", {});
    await settle(el);

    expect(ticket(el)).not.toBeNull();
    expect(alertText(el)).not.toContain(t("sale.unconfirmed"));
    expect(message(el, "held")).toBe(t("refresh.held_after_sale"));
  });

  it.each(["success", "sign-out"])("Send notice lasts until %s", async (until) => {
    const listCounterWaiting = failingAfterLogin<CounterWaitingOrder[]>([]);
    const { el } = await mountApp({
      zonePolicy: { serviceMode: "ticket_then_pay" },
      getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
      listCounterWaiting,
    });
    const c = await toCounterFake(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;

    emit(c, "place-order");
    await settle(el);

    expect(currentApi.placeOrder).toHaveBeenCalledOnce();
    expect(c.store.lines).toHaveLength(0);
    expect(alertText(el)).not.toContain(t("place.unconfirmed"));
    expect(alertText(el)).not.toContain(t("place.error"));
    expect(message(el, "waiting")).toBe(t("refresh.waiting_after_place"));
    if (until === "success") {
      listCounterWaiting.mockResolvedValueOnce([]);
      await tick(el, 5000);
      expect(message(el, "waiting")).toBe("");
      await tick(el, 15000);
    } else {
      emit(c, "logout");
      await settle(el);
      await toCounterFake(el);
    }
    expect(message(el, "waiting")).toBe(t("refresh.waiting"));
  });

  describe("a list read after a write that never answers leaves the basket usable", () => {
    /** Like fetch, the read rejects only when its signal aborts. */
    function unanswered(...args: unknown[]): Promise<never> {
      const options = args.at(-1) as { signal?: AbortSignal } | undefined;
      return new Promise((_, reject) =>
        options?.signal?.addEventListener("abort", () => reject(options.signal!.reason)),
      );
    }

    /** The login's own read answers; every read after it stays out. */
    function unansweredAfterLogin<T>(first: T) {
      return vi.fn().mockResolvedValueOnce(first).mockImplementation(unanswered);
    }

    async function payNextSale(el: TillApp): Promise<void> {
      closeTicket(el);
      await settle(el);
      expect(counter(el)!.busy).toBe(false);
      counter(el)!.store.addProduct(coffee, "1");
      await el.updateComplete;
      emit(counter(el)!, "confirm-payment", { method: "cash", amount: "5" });
      await settle(el);
    }

    const ticketThenPay = {
      zonePolicy: { serviceMode: "ticket_then_pay" },
      getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
    };

    for (const locale of ["en-GB", "es-ES"])
      for (const theme of ["light", "dark"] as const)
        for (const width of [390, 1280])
          it(`A318 look: held refresh and retry, ${locale}, ${theme}, ${width}`, async () => {
            const size = { width: window.innerWidth, height: window.innerHeight };
            const previousLocale = currentLocale();
            await page.viewport(width, 900);
            try {
              const listWorkingOrders = unansweredAfterLogin<HeldOrderSummary[]>([]);
              const { el } = await mountApp(
                {
                  listWorkingOrders,
                  listDefaultZoneOffers: vi.fn().mockResolvedValue(
                    fixtureOffers({
                      menus: [defaultMenu],
                      products: [
                        {
                          ...coffee,
                          unit: {
                            staffName: "Staff unit",
                            staffAbbreviation: "su",
                            id: "unit-each",
                            name: { en: "Each", es: "Unidad" },
                            abbreviation: { en: "ea", es: "ud" },
                            precision: 0,
                            hardwareUnit: null,
                          },
                        },
                      ],
                    }),
                  ),
                  getTill: vi.fn().mockResolvedValue({ ...till, locale }),
                },
                theme,
              );
              const c = await toCounterFake(el);
              c.store.addProduct(coffee, "1");
              emit(c, "park-order", { label: "Table 4" });
              await settle(el);
              expect(counter(el)!.store.lines).toEqual([]);
              await page.screenshot({
                path: `__screenshots__/a318/${locale}-${theme}-${width}-held.png`,
              });
              await tick(el, 150_000);
              expect(message(el, "held")).toBe(t("refresh.held_after_park"));
              tryAgain(el, "held")!.click();
              await settle(el);
              expect(countdown(el, "held")).toBe(t("refresh.retrying"));
              await page.screenshot({
                path: `__screenshots__/a318/${locale}-${theme}-${width}-retrying.png`,
              });
              await tick(el, 150_000);
              expect(countdown(el, "held")).toBe(secondsLeft(10));
              await page.screenshot({
                path: `__screenshots__/a318/${locale}-${theme}-${width}-notice.png`,
              });
            } finally {
              setLocale(previousLocale);
              await page.viewport(size.width, size.height);
            }
          });

    it("A318: Hold frees the next basket while the held-list read never answers", async () => {
      const listWorkingOrders = unansweredAfterLogin<HeldOrderSummary[]>([]);
      const { el } = await mountApp({ listWorkingOrders });
      const c = await toCounterFake(el);
      c.store.addProduct(coffee, "2");
      const id = c.store.id;
      emit(c, "park-order", { label: "Table 4" });
      await settle(el);

      expect(c.store.id).not.toBe(id);
      expect(c.store.lines).toEqual([]);
      expect(counter(el)!.busy).toBe(false);
      counter(el)!.store.addProduct(coffee, "1");
      emit(counter(el)!, "park-order", { label: "Table 5" });
      await settle(el);
      expect(currentApi.parkOrder).toHaveBeenCalledTimes(2);
      expect(counter(el)!.store.lines).toEqual([]);
      await tick(el, 150_000);
      expect(message(el, "held")).toBe(t("refresh.held_after_park"));
      expect(countdown(el, "held")).toBe(secondsLeft(5));
      expect(counter(el)!.busy).toBe(false);
    });

    it.each(["automatic", "Try again"])(
      "A318: a never-answering %s retry returns to the countdown at 150 seconds",
      async (trigger) => {
        const { el, listWorkingOrders } = await parkWithFailingRefresh();
        listWorkingOrders.mockImplementation(unanswered);
        if (trigger === "automatic") await tick(el, 5000);
        else {
          tryAgain(el, "held")!.click();
          await settle(el);
        }
        expect(countdown(el, "held")).toBe(t("refresh.retrying"));
        expect(counter(el)!.busy).toBe(false);
        await tick(el, 149_999);
        expect(countdown(el, "held")).toBe(t("refresh.retrying"));
        await tick(el, 1);
        expect(message(el, "held")).toBe(t("refresh.held_after_park"));
        expect(countdown(el, "held")).toBe(secondsLeft(10));
        expect(counter(el)!.busy).toBe(false);
        listWorkingOrders.mockResolvedValue([heldSummary]);
        await tick(el, 10_000);
        expect(counter(el)!.heldOrders).toEqual([heldSummary]);
        expect(message(el, "held")).toBe("");
      },
    );

    it("a cash sale shows its ticket and the next sale can be paid", async () => {
      const listWorkingOrders = unansweredAfterLogin<HeldOrderSummary[]>([]);
      const { el } = await mountApp({ listWorkingOrders });
      const c = await toCounterFake(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await settle(el);

      expect(ticket(el)).not.toBeNull();
      expect(listWorkingOrders).toHaveBeenCalledTimes(2);
      await payNextSale(el);
      expect(currentApi.recordSale).toHaveBeenCalledTimes(2);
    });

    it("a card sale shows its ticket and the next sale can be paid", async () => {
      const listWorkingOrders = unansweredAfterLogin<HeldOrderSummary[]>([]);
      const { el } = await mountApp({ listWorkingOrders });
      const c = await toCounterFake(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "collect-card", {});
      await settle(el);

      expect(ticket(el)).not.toBeNull();
      expect(listWorkingOrders).toHaveBeenCalledTimes(2);
      await payNextSale(el);
      expect(currentApi.recordSale).toHaveBeenCalledOnce();
    });

    it("a place leaves the basket free, and the order can be collected", async () => {
      const listCounterWaiting = unansweredAfterLogin<CounterWaitingOrder[]>([]);
      const { el } = await mountApp({ ...ticketThenPay, listCounterWaiting });
      const c = await toCounterFake(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      const id = c.store.id;
      const back = new Promise((resolve) => addEventListener("popstate", resolve, { once: true }));
      emit(c, "place-order");
      await settle(el);

      expect(listCounterWaiting).toHaveBeenCalledTimes(3);
      await back;
      currentApi.retrievePlacedOrder = vi.fn(counterOrderAfterCard);
      emit(c, "pay-waiting-order", { id });
      await settle(el);
      expect(tenderPay(el).stage).toBe("collect");
      expect(counter(el)!.busy).toBe(false);
      emit(counter(el)!, "collect-order", { method: "cash", amount: "5" });
      await settle(el);
      expect(currentApi.collectOrder).toHaveBeenCalledOnce();
      expect(ticket(el)).not.toBeNull();
    });

    it("a collect shows its ticket and the next sale can be paid", async () => {
      const listCounterWaiting = vi.fn().mockResolvedValue([]);
      const { el } = await mountApp({ ...ticketThenPay, listCounterWaiting });
      const c = await toCounterFake(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      const id = c.store.id;
      const back = new Promise((resolve) => addEventListener("popstate", resolve, { once: true }));
      emit(c, "place-order");
      await settle(el);
      await back;
      currentApi.retrievePlacedOrder = vi.fn(counterOrderAfterCard);
      emit(c, "pay-waiting-order", { id });
      await settle(el);
      listCounterWaiting.mockImplementation(unanswered);
      const reads = listCounterWaiting.mock.calls.length;

      emit(counter(el)!, "collect-order", { method: "cash", amount: "5" });
      await settle(el);

      expect(ticket(el)).not.toBeNull();
      expect(listCounterWaiting).toHaveBeenCalledTimes(reads + 1);
      await payNextSale(el);
      expect(currentApi.recordSale).toHaveBeenCalledOnce();
    });

    it("a Find a bill payment shows its ticket and the next sale can be paid", async () => {
      const listCounterWaiting = unansweredAfterLogin<unknown[]>([]);
      const { el } = await mountApp({ ...cashCollection("30.00"), listCounterWaiting });
      await toCounterFake(el);
      emit(shell(el)!, "find-bill");
      await el.updateComplete;
      await collectFindBillCashExact(await selectDebt(el));
      await settle(el);

      expect(ticket(el)).not.toBeNull();
      expect(listCounterWaiting).toHaveBeenCalledTimes(2);
      await payNextSale(el);
      expect(currentApi.recordSale).toHaveBeenCalledOnce();
    });

    it("keeps the recorded sale notice after closing the receipt", async () => {
      const listWorkingOrders = failingAfterLogin<HeldOrderSummary[]>([]);
      const { el } = await mountApp({ listWorkingOrders });
      const c = await toCounterFake(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await settle(el);
      expect(message(el, "held")).toBe(t("refresh.held_after_sale"));
      closeTicket(el);
      await settle(el);
      expect(listWorkingOrders).toHaveBeenCalledTimes(3);
      expect(message(el, "held")).toBe(t("refresh.held_after_sale"));
    });

    it("a read still out when the till's request limit passes is cancelled, said in the list's retry notice, and retried", async () => {
      const listWorkingOrders = unansweredAfterLogin<HeldOrderSummary[]>([]);
      const { el } = await mountApp({ listWorkingOrders });
      const c = await toCounterFake(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await settle(el);
      const [options] = listWorkingOrders.mock.lastCall as [{ signal?: AbortSignal }?];

      // TABLE_REQUEST_LIMIT_MS in till-app.ts.
      await tick(el, 149_999);
      expect(options?.signal?.aborted).toBe(false);
      expect(message(el, "held")).toBe("");
      await tick(el, 1);
      expect(options?.signal?.aborted).toBe(true);
      expect(message(el, "held")).toBe(t("refresh.held_after_sale"));
      expect(countdown(el, "held")).toBe(secondsLeft(5));

      listWorkingOrders.mockResolvedValue([heldSummary]);
      await tick(el, 5000);
      expect(message(el, "held")).toBe("");
      closeTicket(el);
      await settle(el);
      expect(counter(el)!.heldOrders).toEqual([heldSummary]);
    });

    it.each([false, true])("Send times out after prior list failure: %s", async (failed) => {
      const { el } = await mountApp({
        ...ticketThenPay,
        ...(failed
          ? { listCounterWaiting: vi.fn().mockRejectedValue(new TypeError("Offline")) }
          : {}),
      });
      const c = await toCounterFake(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      const read = vi.mocked(currentApi.listCounterWaiting);
      read.mockImplementation(unanswered);
      const reads = read.mock.calls.length;

      emit(c, "place-order");
      await settle(el);
      expect(read).toHaveBeenCalledTimes(reads + 2);
      const options = read.mock.lastCall!.at(-1) as { signal?: AbortSignal } | undefined;
      const said = () =>
        el.shadowRoot!.querySelector('[data-refresh-notice="waiting"]')?.textContent ?? "";

      // TABLE_REQUEST_LIMIT_MS in till-app.ts.
      await tick(el, 149_999);
      expect(options?.signal?.aborted).toBe(false);
      expect(said()).not.toContain(t("refresh.waiting_after_place"));
      await tick(el, 1);
      expect(options?.signal?.aborted).toBe(true);
      expect(said()).toContain(t("refresh.waiting_after_place"));
    });
  });
});
