import { appRefusal, appText } from "../test/order-refusal.js";
import { invoiceScreen, refusalFullInvoice } from "../test/invoice-screen.js";
import { deferred } from "../test/clock-app.js";
import { pushedPaths, settledAt } from "../test/window-back.js";
import { deviceZonesFixture, deviceZonesFor } from "../test/device-zones.js";
import { passBoard, passCard, passItem } from "../test/pass-board-fixtures.js";
import { navigationGuardFor } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { applyTokens, currentContentLanguages } from "@waitron/ui";
import indexHtml from "../index.html?raw";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { DEFAULT_HOME_ORDER, UNDECLARED_DIET } from "@waitron/shared";
import {
  chooseCounterInvoice,
  openAllZones,
  counterInvoiceAction,
  mountWidget,
  segmentedButton,
  showCounterMenu,
  startCounterBasket,
} from "./widgets/test-helpers.js";
import type { TillMenuBrowser } from "./widgets/menu-browser.js";
import type { TillDeadEndsSection } from "./widgets/dead-ends-section.js";
import { TillApp } from "./till-app.js";
import { EquipmentPoll } from "./state/equipment-poll.js";
import { ServerRouter } from "./api/server-router.js";
import { currentLocale, fill, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { TillMainServerStrip } from "./widgets/main-server-strip.js";
import { dialogOpenUnder } from "./widgets/track-dialog.js";
import type { TillTenderPay } from "./widgets/tender-pay.js";
import type { TillStationQueue } from "./widgets/station-queue.js";
import type { CapabilityFlag } from "./layout.js";
import type { TillApi } from "./api/client.js";
import type { CounterWaitingOrder, HeldOrderSummary } from "./api/orders-api.js";
import type { TableState } from "./api/floor-api.js";
import type { DeadEndAnswer } from "./api/drafts-api.js";
import type { TillSaleResult } from "./api/payments-api.js";
import type { DevDeviceList } from "./api/device-session-api.js";
import type { TillProduct, ZoneOffers } from "./api/menu-api.js";
import { DEV_DEVICE_STORAGE_KEY } from "./api/dev-device.js";
import {
  coffee,
  counter,
  counterBody,
  currentApi,
  defaultMenu,
  defaultStation,
  emit,
  fakeSessionActivity,
  fixtureOffers,
  flush,
  lock,
  mountApp,
  openMore,
  placedResult,
  saleResult,
  schedule,
  setCurrentApi,
  shell,
  stubApi,
  tenderPay,
  till,
  toCounter,
} from "../test/till-app-fixture.js";
import {
  alertShown,
  DISH_NAMES,
  ham,
  heldSummary,
  parkedAtCounter,
  floorZone,
  freeTable,
  openTable,
  phoneFormFactor,
  diskStopEquipment,
  stationScreen,
  kdsFormFactor,
  counterOrderAfterCard,
  sendCounterAndReopen,
  ticket,
  closeTicket,
  openFiledReceipt,
  activeTabGrid,
  selectTab,
  floor,
  station,
  enrolScreen,
  chooser,
  tableOrder,
  counterFloor,
  parkedList,
  openCounterFloor,
  zonesWithoutNamedStart,
  holdMenu,
  BOX,
  CLOUD,
  probeFetch,
  memoryStorage,
} from "../test/till-app-shared.js";

const stationGroup = {
  orderId: "wo-1",
  orderNumber: 5,
  label: "Table 4",
  queuedAt: "2026-08-17T10:00:00.000Z",
  status: "settled" as const,
  thresholds: { warmAfterMinutes: 5, overdueAfterMinutes: 10, forgottenAfterMinutes: 15 },
  items: [
    {
      id: "ti-1",
      workingOrderLineId: "wol-1",
      state: "queued" as const,
      descriptions: { "es-ES": "Paella" },
      quantity: "2.000",
    },
  ],
};

const waitingOrder: CounterWaitingOrder = {
  items: [],
  id: "wo-sent",
  orderNumber: 12,
  label: null,
  status: "placed",
  openedAt: "2026-10-01T10:02:00.000Z",
  settledAt: null,
  readyAt: null,
  zoneId: "zone-counter",
  collectedAt: null,
  total: "3.00",
  counts: { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 0 },
  canHandOver: true,
  serviceMode: "ticket_then_pay",
  movableDishes: [],
};

/** A menu's structure listing one offer, and a Device Home Page with no shortcuts. */
function servedAs(menuItemId: string, productId: string) {
  return {
    audience: "customer" as const,
    orderable: true,
    endedPeriodName: null,
    structure: { members: [{ kind: "product" as const, menuItemId, productId }] },
    home: {
      shortcuts: [],
      order: DEFAULT_HOME_ORDER,
    },
  };
}
const modeIndicator = (el: TillApp) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=mode-indicator]");
const fullInvoicesOn = () => ({
  getTill: vi.fn().mockResolvedValue({ ...till, fullInvoices: true }),
});

/** Pay refused the basket for the limit without opening the customer form; opens it from the
 * refusal's Full invoice. */
async function fullInvoiceFromRefusal(el: TillApp): Promise<void> {
  expect(invoiceScreen(el)).toBeNull();
  expect(refusalFullInvoice(el)).not.toBeNull();
  refusalFullInvoice(el)!.click();
  await flush(el);
}

describe("till-app", () => {
  it("asks before Counter Pay and saves a chosen station before opening the window", async () => {
    const order: string[] = [];
    const askSaleDeadEnds = vi.fn(async () => {
      order.push("ask");
      return {
        sends: true,
        deadEnds: [
          {
            key: "0",
            name: "Coffee",
            quantity: "1",
            stationId: "bar",
            stationName: "Bar",
            why: "closed" as const,
          },
        ],
        stations: [{ id: "kitchen", name: "Kitchen", open: true }],
      };
    });
    const recordSale = vi.fn(async () => {
      order.push("pay");
      return saleResult;
    });
    const { el } = await mountApp({
      askSaleDeadEnds,
      recordSale,
      listStations: vi
        .fn()
        .mockResolvedValue([
          defaultStation,
          { ...defaultStation, id: "kitchen", name: "Kitchen", isDefault: false },
        ]),
      retrieveWorkingOrder: vi.fn(async (id: string) => ({
        zoneId: null,
        id,
        orderNumber: 5,
        label: null,
        revision: 0,
        expectedEdit: null,
        kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
        discounts: [],
        lines: [
          { product: coffee, menuItemId: "menu-item-cafe-0", quantity: "1", makeAt: "kitchen" },
        ],
      })),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "1");
    await flush(el);
    tenderPay(el).shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
    await flush(el);
    expect(askSaleDeadEnds).toHaveBeenCalledWith({
      step: "pay",
      lines: [{ menuItemId: "menu-item-cafe-0", quantity: "1", makeAt: null }],
      dining: "eat_in",
      zoneId: "zone-counter",
    });
    expect(order).toEqual(["ask"]);
    const dialog = el.shadowRoot!.querySelector<HTMLElement>("till-dead-ends-dialog")!;
    expect(dialog).not.toBeNull();
    dialog
      .shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!
      .dispatchEvent(new CustomEvent("make-at", { detail: { key: "0", stationId: "kitchen" } }));
    await (dialog as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    askSaleDeadEnds.mockResolvedValueOnce({ sends: true, deadEnds: [], stations: [] });
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-continue]")!.click();
    await flush(el);
    expect(c.store.lines[0]!.makeAt).toBe("kitchen");
    expect(recordSale).not.toHaveBeenCalled();
    expect(currentApi.parkOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        lines: [{ menuItemId: "menu-item-cafe-0", quantity: "1", makeAt: "kitchen" }],
      }),
    );
    expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).not.toBeNull();
  });

  it("a counter routing question that a second question replaces settles as cancelled, and nothing is sent for it", async () => {
    const askSaleDeadEnds = vi.fn(async () => ({
      sends: true,
      deadEnds: [
        {
          key: "0",
          name: "Coffee",
          quantity: "1",
          stationId: "bar",
          stationName: "Bar",
          why: "closed" as const,
        },
      ],
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
    }));
    const recordSale = vi.fn(async () => saleResult);
    const { el } = await mountApp({ askSaleDeadEnds, recordSale });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "1");
    await flush(el);
    const first = vi.fn();
    const second = vi.fn();
    emit(tenderPay(el), "check-before-tender", { resolve: first });
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-dead-ends-dialog")).not.toBeNull();
    emit(tenderPay(el), "check-before-tender", { resolve: second });
    await flush(el);

    expect(askSaleDeadEnds).toHaveBeenCalledTimes(2);
    expect(first).toHaveBeenCalledExactlyOnceWith(false);
    expect(second).not.toHaveBeenCalled();
    expect(c.store.lines.map((line) => line.makeAt)).toEqual([undefined]);
    expect(el.shadowRoot!.querySelector("till-dead-ends-dialog")).not.toBeNull();
    const dialog = el.shadowRoot!.querySelector("till-dead-ends-dialog")!;
    const cancelled = new Promise((done) =>
      dialog.addEventListener("dead-ends-cancel", done, { once: true }),
    );
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-cancel]")!.click();
    await cancelled;
    await flush(el);
    expect(second).toHaveBeenCalledExactlyOnceWith(false);
    expect(recordSale).not.toHaveBeenCalled();
  });

  it("a counter routing question that replaces another starts with none of the first question's picks or removals", async () => {
    const row = {
      name: "Coffee",
      quantity: "1",
      stationId: "bar",
      stationName: "Bar",
      why: "closed" as const,
    };
    const askSaleDeadEnds = vi.fn(async () => ({
      sends: true,
      deadEnds: [
        { ...row, key: "0" },
        { ...row, key: "1" },
      ],
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
    }));
    const { el } = await mountApp({ askSaleDeadEnds });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "1");
    c.store.addProduct(coffee, "1");
    await flush(el);
    expect(c.store.lines).toHaveLength(2);
    const first = vi.fn();
    const second = vi.fn();
    emit(tenderPay(el), "check-before-tender", { resolve: first });
    await flush(el);
    const before = el.shadowRoot!.querySelector("till-dead-ends-dialog")!;
    const beforeSection = before.shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!;
    beforeSection.dispatchEvent(
      new CustomEvent("make-at", { detail: { key: "0", stationId: "kitchen" } }),
    );
    beforeSection.dispatchEvent(new CustomEvent("remove", { detail: { key: "1" } }));
    await before.updateComplete;
    expect(before.shadowRoot!.querySelector<HTMLButtonElement>("[data-continue]")!.disabled).toBe(
      false,
    );

    emit(tenderPay(el), "check-before-tender", { resolve: second });
    await flush(el);
    expect(first).toHaveBeenCalledExactlyOnceWith(false);
    const dialog = el.shadowRoot!.querySelector("till-dead-ends-dialog")!;
    await dialog.updateComplete;
    const section =
      dialog.shadowRoot!.querySelector<TillDeadEndsSection>("till-dead-ends-section")!;
    expect(section.answer.deadEnds.map((deadEnd) => deadEnd.key)).toEqual(["0", "1"]);
    expect(section.choices.size).toBe(0);
    const proceed =
      dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-continue]")!;
    expect(proceed.disabled).toBe(false);
    proceed.click();
    await expect
      .poll(() => section.shadowRoot!.querySelectorAll("wt-combobox[invalid]").length)
      .toBe(2);
    expect(proceed.disabled).toBe(true);

    expect(second).not.toHaveBeenCalled();
    expect(c.store.lines).toHaveLength(2);
    expect(c.store.lines.map((line) => line.makeAt)).toEqual([undefined, undefined]);

    await userEvent.keyboard("{Escape}");
    await flush(el);
    const unsaved = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await unsaved.updateComplete;
    expect(unsaved.open).toBe(false);
    await expect.poll(() => second.mock.calls).toEqual([[false]]);
    expect(el.shadowRoot!.querySelector("till-dead-ends-dialog")).toBeNull();
  });

  it("holds the Counter payment window until its routing question is answered", async () => {
    let answer: (value: DeadEndAnswer) => void = () => undefined;
    const askSaleDeadEnds = vi.fn(
      () => new Promise<DeadEndAnswer>((resolve) => (answer = resolve)),
    );
    const pay = vi.fn().mockResolvedValue({ outcome: "captured", ticket: saleResult });
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        cardProvider: "simulator",
        capabilities: ["print-receipt", "integrated-card-payment"],
      }),
      askSaleDeadEnds,
      pay,
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "1");
    await flush(el);
    tenderPay(el).shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
    await flush(el);
    expect(askSaleDeadEnds).toHaveBeenCalledWith(expect.objectContaining({ step: "pay" }));
    expect(pay).not.toHaveBeenCalled();

    answer({
      sends: true,
      deadEnds: [
        {
          key: "0",
          name: "Coffee",
          quantity: "1",
          stationId: "bar",
          stationName: "Bar",
          why: "closed",
        },
      ],
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
    });
    await flush(el);
    expect(pay).not.toHaveBeenCalled();
    const dialog = el.shadowRoot!.querySelector<HTMLElement>("till-dead-ends-dialog")!;
    expect(dialog).not.toBeNull();
    dialog
      .shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!
      .dispatchEvent(new CustomEvent("make-at", { detail: { key: "0", stationId: "kitchen" } }));
    await (dialog as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    askSaleDeadEnds.mockResolvedValueOnce({ sends: true, deadEnds: [], stations: [] });
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-continue]")!.click();
    await flush(el);
    expect(currentApi.parkOrder).toHaveBeenCalledOnce();
    expect(vi.mocked(currentApi.parkOrder).mock.invocationCallOrder[0]!).toBeGreaterThan(
      askSaleDeadEnds.mock.invocationCallOrder[0]!,
    );
  });

  it("asks before Place and rechecks after a station refusal", async () => {
    const answer = {
      sends: true,
      deadEnds: [
        {
          key: "0",
          name: "Coffee",
          quantity: "1",
          stationId: "bar",
          stationName: "Bar",
          why: "closed" as const,
        },
      ],
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
    };
    const askSaleDeadEnds = vi.fn().mockResolvedValue(answer);
    const placeOrder = vi
      .fn()
      .mockRejectedValueOnce({ code: "station.no_replacement" })
      .mockResolvedValue(placedResult);
    const { el } = await mountApp({
      zonePolicy: { serviceMode: "ticket_then_pay" },
      getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
      askSaleDeadEnds,
      placeOrder,
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "1");
    await flush(el);
    emit(c, "place-order");
    await flush(el);
    expect(currentApi.parkOrder).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("till-dead-ends-dialog")).not.toBeNull();
    const choose = async () => {
      const dialog = el.shadowRoot!.querySelector<HTMLElement>("till-dead-ends-dialog")!;
      dialog
        .shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!
        .dispatchEvent(new CustomEvent("make-at", { detail: { key: "0", stationId: "kitchen" } }));
      await (dialog as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
      dialog.shadowRoot!.querySelector<HTMLElement>("[data-continue]")!.click();
      await flush(el);
    };
    await choose();
    expect(placeOrder).toHaveBeenCalledOnce();
    expect(el.shadowRoot!.querySelector("till-dead-ends-dialog")).not.toBeNull();
    await choose();
    expect(placeOrder).toHaveBeenCalledTimes(2);
    expect(askSaleDeadEnds).toHaveBeenCalledTimes(2);
  });

  it("shows the retry wording when a Place station recheck has no answer", async () => {
    const askSaleDeadEnds = vi
      .fn()
      .mockResolvedValueOnce({ sends: false, deadEnds: [], stations: [] })
      .mockRejectedValue(new TypeError("offline"));
    const placeOrder = vi
      .fn()
      .mockRejectedValueOnce({ code: "station.no_replacement" })
      .mockImplementation(() => new Promise(() => {}));
    const { el } = await mountApp({
      zonePolicy: { serviceMode: "ticket_then_pay" },
      getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
      askSaleDeadEnds,
      placeOrder,
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "1");
    emit(c, "place-order");
    await flush(el);
    expect(askSaleDeadEnds).toHaveBeenCalledTimes(2);
    expect(placeOrder).toHaveBeenCalledOnce();
    expect(alertShown(el)!.textContent).toContain(t("place.error"));
  });

  it("stops Pay when the question has no answer", async () => {
    const askSaleDeadEnds = vi.fn().mockRejectedValue(new TypeError("offline"));
    const { el } = await mountApp({ askSaleDeadEnds });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "1");
    await flush(el);
    tenderPay(el).shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
    await flush(el);
    expect(askSaleDeadEnds).toHaveBeenCalledOnce();
    expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull();
    expect(alertShown(el)!.textContent).toContain(t("sale.error"));
  });

  it.each(["prepay", "ticket_then_pay", "ticket_then_pay"] as const)(
    "%s asks before paying a counter order and skips the dialog when the server says it sends nothing",
    async (orderFlow) => {
      const askSaleDeadEnds = vi.fn().mockResolvedValue({
        sends: false,
        deadEnds: [
          {
            key: "0",
            name: "Coffee",
            quantity: "1",
            stationId: "bar",
            stationName: "Bar",
            why: "closed",
          },
        ],
        stations: [],
      });
      const { el } = await mountApp({
        zonePolicy: { serviceMode: orderFlow },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow }),
        askSaleDeadEnds,
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "1");
      await flush(el);
      tenderPay(el).shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
      await flush(el);
      expect(askSaleDeadEnds).toHaveBeenCalledWith(expect.objectContaining({ step: "pay" }));
      expect(el.shadowRoot!.querySelector("till-dead-ends-dialog")).toBeNull();
      expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).not.toBeNull();
    },
  );

  it.each(["prepay", "ticket_then_pay", "ticket_then_pay"] as const)(
    "%s blocks counter tender when its payment will send a dead-end dish",
    async (orderFlow) => {
      const askSaleDeadEnds = vi.fn().mockResolvedValue({
        sends: true,
        deadEnds: [
          {
            key: "0",
            name: "Coffee",
            quantity: "1",
            stationId: "bar",
            stationName: "Bar",
            why: "closed",
          },
        ],
        stations: [{ id: "kitchen", name: "Kitchen", open: true }],
      });
      const { el } = await mountApp({
        zonePolicy: { serviceMode: orderFlow },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow }),
        askSaleDeadEnds,
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "1");
      await flush(el);
      tenderPay(el).shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
      await flush(el);
      expect(askSaleDeadEnds).toHaveBeenCalledWith(expect.objectContaining({ step: "pay" }));
      expect(el.shadowRoot!.querySelector("till-dead-ends-dialog")).not.toBeNull();
      expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull();
    },
  );

  it("removes a dead-end dish before entering tender and leaves the remaining basket total", async () => {
    const askSaleDeadEnds = vi.fn().mockResolvedValue({
      sends: true,
      deadEnds: [
        {
          key: "0",
          name: "Coffee",
          quantity: "1",
          stationId: "bar",
          stationName: "Bar",
          why: "closed",
        },
      ],
      stations: [],
    });
    const { el } = await mountApp({
      askSaleDeadEnds,
      retrieveWorkingOrder: vi.fn(async (id: string) => ({
        zoneId: null,
        id,
        orderNumber: 5,
        label: null,
        revision: 0,
        expectedEdit: null,
        kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 0 },
        discounts: [],
        lines: [{ product: ham, menuItemId: "menu-item-ham", quantity: "1" }],
      })),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "1");
    c.store.addProduct(ham, "1");
    await flush(el);
    tenderPay(el).shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
    await flush(el);
    const dialog = el.shadowRoot!.querySelector<HTMLElement>("till-dead-ends-dialog")!;
    dialog
      .shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!
      .dispatchEvent(new CustomEvent("remove", { detail: { key: "0" } }));
    await (dialog as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    askSaleDeadEnds.mockResolvedValueOnce({ sends: true, deadEnds: [], stations: [] });
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-continue]")!.click();
    await flush(el);
    expect(c.store.lines).toHaveLength(1);
    expect(c.store.lines[0]!.product.id).toBe("jamon");
    expect(c.store.total).toBe("10.00");
    expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).not.toBeNull();
  });

  it("cancels a dead-end question and keeps the counter idle without paying", async () => {
    const askSaleDeadEnds = vi.fn().mockResolvedValue({
      sends: true,
      deadEnds: [
        {
          key: "0",
          name: "Coffee",
          quantity: "1",
          stationId: "bar",
          stationName: "Bar",
          why: "closed",
        },
      ],
      stations: [],
    });
    const recordSale = vi.fn().mockResolvedValue(saleResult);
    const { el } = await mountApp({ askSaleDeadEnds, recordSale });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "1");
    await flush(el);
    tenderPay(el).shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("till-dead-ends-dialog")!
      .shadowRoot!.querySelector<HTMLElement>("[data-cancel]")!
      .click();
    await flush(el);
    expect(recordSale).not.toHaveBeenCalled();
    expect(tenderPay(el).shadowRoot!.querySelector("[data-counter-pay], .pay")).not.toBeNull();
    expect(c.store.lines).toHaveLength(1);
  });

  it("keeps a retrieved dish's chosen station when saving the edited basket", async () => {
    const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 4 });
    const { el } = await mountApp({
      updateWorkingOrder,
      listStations: vi
        .fn()
        .mockResolvedValue([defaultStation, { ...defaultStation, id: "kitchen" }]),
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-1" },
          note: null,
          revision: 0,
          ownerRevision: 3,
        },
        id: "wo-1",
        orderNumber: 5,
        label: "Table 4",
        revision: 3,
        discounts: [],
        lines: [
          {
            menuItemId: "menu-item-cafe-0",
            productId: "cafe",
            quantity: "2.000",
            makeAt: "kitchen",
          },
        ],
      }),
    });
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    expect(c.store.lines[0]!.makeAt).toBe("kitchen");
    c.store.addProduct(coffee, "1");
    emit(c, "park-order", { label: c.store.label });
    await flush(el);
    expect(updateWorkingOrder).toHaveBeenCalledWith(
      "wo-1",
      expect.objectContaining({
        lines: [
          { menuItemId: "menu-item-cafe-0", quantity: "2", makeAt: "kitchen" },
          { menuItemId: "menu-item-cafe-0", quantity: "1", makeAt: null },
        ],
      }),
    );
  });

  it("rechecks a retrieved counter order when its chosen station is switched off during save", async () => {
    const recordSale = vi
      .fn()
      .mockRejectedValueOnce({ code: "route.station_inactive" })
      .mockResolvedValue(saleResult);
    const askSaleDeadEnds = vi.fn().mockResolvedValue({
      sends: true,
      deadEnds: [
        {
          key: "0",
          name: "Coffee",
          quantity: "2",
          stationId: "bar",
          stationName: "Bar",
          why: "switched_off",
        },
      ],
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
    });
    const { el } = await mountApp({ askSaleDeadEnds, recordSale });
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    c.store.addProduct(coffee, "1");
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    expect(recordSale).toHaveBeenCalledOnce();
    expect(askSaleDeadEnds).toHaveBeenCalledOnce();
    const dialog = el.shadowRoot!.querySelector<HTMLElement>("till-dead-ends-dialog")!;
    expect(dialog).not.toBeNull();
    dialog
      .shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!
      .dispatchEvent(new CustomEvent("make-at", { detail: { key: "0", stationId: "kitchen" } }));
    await (dialog as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-continue]")!.click();
    await flush(el);
    expect(currentApi.updateWorkingOrder).not.toHaveBeenCalled();
    expect(recordSale).toHaveBeenCalledTimes(2);
  });

  it.each(["cash", "integrated card", "Place", "Hold"] as const)(
    "%s clears only an inactive Make at choice when the retry question has a valid fallback",
    async (action) => {
      const updateWorkingOrder = vi.fn(
        async (_id: string, request: { lines: { makeAt: string | null }[] }) => {
          if (request.lines[0]?.makeAt === "retired") throw { code: "route.station_inactive" };
          return { revision: 4 };
        },
      );
      const askSaleDeadEnds = vi.fn().mockResolvedValue({
        sends: true,
        deadEnds: [],
        stations: [{ id: "kitchen", name: "Kitchen", open: true }],
      });
      const check = (lines: { makeAt?: string | null }[]) => {
        if (lines[0]?.makeAt === "retired") throw { code: "route.station_inactive" };
      };
      const recordSale = vi.fn(async (lines: { makeAt?: string | null }[]) => {
        check(lines);
        return saleResult;
      });
      const pay = vi.fn(async ({ lines }: { lines: { makeAt?: string | null }[] }) => {
        check(lines);
        return { outcome: "captured", ticket: saleResult };
      });
      const placeOrder = vi.fn().mockResolvedValue(placedResult);
      const { el } = await mountApp({
        zonePolicy: { serviceMode: action === "Place" ? "ticket_then_pay" : "prepay" },
        getTill: vi.fn().mockResolvedValue({
          ...till,
          orderFlow: action === "Place" ? "ticket_then_pay" : "prepay",
          cardProvider: "simulator",
        }),
        listStations: vi
          .fn()
          .mockResolvedValue([
            defaultStation,
            { ...defaultStation, id: "retired", active: false, open: false },
            { ...defaultStation, id: "kitchen" },
          ]),
        retrieveWorkingOrder: vi.fn().mockResolvedValue({
          zoneId: null,
          kitchenNote: {
            scope: { workingOrderId: "wo-1" },
            note: null,
            revision: 0,
            ownerRevision: 3,
          },
          id: "wo-1",
          orderNumber: 5,
          label: "Table 4",
          revision: 3,
          discounts: [],
          lines: [
            {
              workingOrderLineId: "wl-1",
              menuItemId: "menu-item-cafe-0",
              productId: "cafe",
              quantity: "1.000",
              makeAt: "retired",
            },
            {
              workingOrderLineId: "wl-2",
              menuItemId: "menu-item-cafe-0",
              productId: "cafe",
              quantity: "1.000",
              makeAt: "kitchen",
            },
          ],
        }),
        updateWorkingOrder,
        askSaleDeadEnds,
        recordSale,
        pay,
        placeOrder,
      });
      const c = await toCounter(el);
      emit(c, "retrieve-order", { id: "wo-1" });
      await flush(el);
      expect(c.store.lines.map((line) => line.makeAt)).toEqual(["retired", "kitchen"]);
      c.store.setLineMakeAt(0, "retired");
      if (action === "cash") emit(c, "confirm-payment", { method: "cash", amount: "5" });
      else if (action === "integrated card") emit(c, "collect-card", {});
      else if (action === "Hold") emit(c, "park-order", { label: "Table 4" });
      else emit(c, "place-order");
      await flush(el);

      const payment = action === "cash" || action === "integrated card";
      expect(updateWorkingOrder).toHaveBeenCalledTimes(payment ? 0 : 2);
      const sent =
        action === "cash"
          ? recordSale.mock.calls[1]?.[0]
          : action === "integrated card"
            ? pay.mock.calls[1]?.[0].lines
            : updateWorkingOrder.mock.calls[1]?.[1].lines;
      expect(sent?.map((line) => line.makeAt)).toEqual([null, "kitchen"]);
      expect(c.store.lines.map((line) => line.makeAt ?? null)).toEqual(
        payment ? [null, "kitchen"] : [],
      );
      if (action === "cash") expect(recordSale).toHaveBeenCalledTimes(2);
      else if (action === "integrated card") expect(pay).toHaveBeenCalledTimes(2);
      else if (action === "Place") expect(placeOrder).toHaveBeenCalledOnce();
    },
  );

  it("rechecks an integrated card's save refusal before calling pay", async () => {
    const pay = vi
      .fn()
      .mockRejectedValueOnce({ code: "station.no_replacement" })
      .mockResolvedValue({ outcome: "captured", ticket: saleResult });
    const askSaleDeadEnds = vi.fn().mockResolvedValue({
      sends: true,
      deadEnds: [
        {
          key: "0",
          name: "Coffee",
          quantity: "2",
          stationId: "bar",
          stationName: "Bar",
          why: "closed",
        },
      ],
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
    });
    const { el } = await mountApp({ askSaleDeadEnds, pay });
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    c.store.addProduct(coffee, "1");
    emit(c, "collect-card", {});
    await flush(el);
    expect(pay).toHaveBeenCalledOnce();
    const dialog = el.shadowRoot!.querySelector<HTMLElement>("till-dead-ends-dialog")!;
    expect(dialog).not.toBeNull();
    dialog
      .shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!
      .dispatchEvent(new CustomEvent("make-at", { detail: { key: "0", stationId: "kitchen" } }));
    await (dialog as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-continue]")!.click();
    await flush(el);
    expect(currentApi.updateWorkingOrder).not.toHaveBeenCalled();
    expect(pay).toHaveBeenCalledTimes(2);
  });

  it("rechecks a retrieved bill's Hold save refusal before clearing the basket", async () => {
    const updateWorkingOrder = vi
      .fn()
      .mockRejectedValueOnce({ code: "station.no_replacement" })
      .mockResolvedValue({ revision: 4 });
    const askSaleDeadEnds = vi.fn().mockResolvedValue({
      sends: true,
      deadEnds: [
        {
          key: "0",
          name: "Coffee",
          quantity: "2",
          stationId: "bar",
          stationName: "Bar",
          why: "closed",
        },
      ],
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
    });
    const { el } = await mountApp({ updateWorkingOrder, askSaleDeadEnds });
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    c.store.addProduct(coffee, "1");
    emit(c, "park-order", { label: "Table 4" });
    await flush(el);
    expect(c.store.lines).toHaveLength(2);
    const dialog = el.shadowRoot!.querySelector<HTMLElement>("till-dead-ends-dialog")!;
    expect(dialog).not.toBeNull();
    dialog
      .shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!
      .dispatchEvent(new CustomEvent("make-at", { detail: { key: "0", stationId: "kitchen" } }));
    await (dialog as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-continue]")!.click();
    await flush(el);
    expect(updateWorkingOrder).toHaveBeenCalledTimes(2);
    expect(c.store.lines).toHaveLength(0);
  });

  it("loads the site's content default without changing the interface or receipt language", async () => {
    const api = stubApi({
      getContentLanguages: vi
        .fn()
        .mockResolvedValue({ defaultLanguage: "fr", languages: ["fr", "en"] }),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await flush(el);
    await vi.waitFor(() => expect(currentContentLanguages().defaultLanguage).toBe("fr"));
    expect(currentLocale()).toBe(till.locale);
  });
  it("registers as a custom element", () => {
    expect(customElements.get("till-app")).toBe(TillApp);
  });

  it.each([
    ["prepare", "Preparación"],
    ["demo", "Demostración"],
    ["live", undefined],
  ] as const)(
    "shows the %s badge on PIN and beside the name in More",
    async (onboardingIntent, label) => {
      const api = stubApi({
        getTill: vi.fn().mockResolvedValue({ ...till, onboardingIntent }),
      });
      const { el } = await mountWidget<TillApp>("till-app", { api });
      await flush(el);
      expect(el.shadowRoot!.querySelector("wt-demo-bar")).toBeNull();
      expect(modeIndicator(el)).toBeNull();
      const screen = lock(el)!;
      const badge = "wt-lozenge[data-mode]";
      expect(screen.shadowRoot!.querySelector(badge)).toBeNull();
      screen.shadowRoot!.querySelector<HTMLElement>("[data-person]")!.click();
      await screen.updateComplete;
      expect(screen.shadowRoot!.querySelector(badge)?.textContent?.trim()).toBe(label);
      await toCounter(el, false);
      const menu = await openMore(el);
      expect(modeIndicator(el)).toBeNull();
      expect(menu.querySelector(".floor-operator " + badge)?.textContent?.trim()).toBe(label);
    },
  );

  it("shows no demo navigation on the device in preparation mode", async () => {
    const api = stubApi({
      getTill: vi.fn().mockResolvedValue({ ...till, onboardingIntent: "prepare" }),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await flush(el);
    expect(el.shadowRoot!.querySelector("wt-demo-bar")).toBeNull();
    expect(el.shadowRoot!.querySelector('a[href="/"]')).toBeNull();
    expect(el.shadowRoot!.querySelector('a[href="/email"]')).toBeNull();
    expect(modeIndicator(el)).toBeNull();
  });

  it("draws text on the page itself, outside the app, at the 14px body size", () => {
    // In the app, tokens sit on <html> and index.html styles <body>; anything rendered straight into
    // the page rather than inside the app's own element inherits the body's size.
    const style = document.createElement("style");
    style.textContent = /<style>([\s\S]*?)<\/style>/.exec(indexHtml)![1]!;
    document.head.append(style);
    applyTokens(document.documentElement);
    try {
      expect(getComputedStyle(document.body).fontSize).toBe("14px");
    } finally {
      style.remove();
      document.documentElement.removeAttribute("data-wt-theme-root");
    }
  });

  it("draws text on the page itself at the theme's Normal weight", () => {
    const style = document.createElement("style");
    style.textContent = /<style>([\s\S]*?)<\/style>/.exec(indexHtml)![1]!;
    document.head.append(style);
    applyTokens(document.documentElement);
    document.documentElement.style.setProperty("--wt-font-weight-normal", "800");
    try {
      expect(getComputedStyle(document.body).fontWeight).toBe("800");
    } finally {
      style.remove();
      document.documentElement.style.removeProperty("--wt-font-weight-normal");
      document.documentElement.removeAttribute("data-wt-theme-root");
    }
  });

  it("draws the paired lock screen at the 14px body size with its 24px heading", async () => {
    const { el } = await mountApp();
    await flush(el);
    const screen = lock(el)!.shadowRoot!;
    expect(getComputedStyle(screen.querySelector(".screen")!).fontSize).toBe("14px");
    expect(getComputedStyle(screen.querySelector(".heading")!).fontSize).toBe("24px");
  });

  it("starts on the lock screen", async () => {
    const { el } = await mountApp();
    await flush(el);
    expect(lock(el)).not.toBeNull();
    expect(counter(el)).toBeNull();
    expect(ticket(el)).toBeNull();
  });

  it("a server switch rebuilds a mounted PIN owner and later input is not protected", async () => {
    const router = new ServerRouter({
      origin: BOX,
      fetchImpl: probeFetch(),
      storage: memoryStorage(),
    });
    setCurrentApi(stubApi());
    const { el } = await mountWidget<TillApp>("till-app", { api: currentApi, router });
    await flush(el);
    const before = lock(el)!;
    before.shadowRoot!.querySelector<HTMLElement>("[data-person]")!.click();
    await before.updateComplete;
    const pad = before.shadowRoot!.querySelector("till-numeric-pad")!;
    await pad.updateComplete;
    pad.shadowRoot!.querySelector<HTMLElement>("[data-key='0']")!.click();
    await before.updateComplete;
    router.dispatchEvent(new CustomEvent("server-changed", { detail: { from: BOX, to: CLOUD } }));
    await flush(el);
    const after = lock(el)!;
    expect(after).not.toBe(before);
    expect(after.shadowRoot!.querySelector("till-numeric-pad")).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    after.shadowRoot!.querySelector<HTMLElement>("[data-person]")!.click();
    await after.updateComplete;
    const newPad = after.shadowRoot!.querySelector("till-numeric-pad")!;
    await newPad.updateComplete;
    newPad.shadowRoot!.querySelector<HTMLElement>("[data-key='0']")!.click();
    await after.updateComplete;
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    expect(currentApi.login).not.toHaveBeenCalled();
  });

  it("changing the lock screen language drops its typed PIN without asking", async () => {
    const { el } = await mountApp();
    await flush(el);
    const screen = lock(el)!;
    screen.shadowRoot!.querySelector<HTMLElement>("[data-person]")!.click();
    await screen.updateComplete;
    const pad = screen.shadowRoot!.querySelector("till-numeric-pad")!;
    await pad.updateComplete;
    pad.shadowRoot!.querySelector<HTMLElement>("[data-key='0']")!.click();
    await screen.updateComplete;
    expect(screen.shadowRoot!.querySelectorAll("[data-pin-dot]")).toHaveLength(1);
    const original = currentLocale();
    expect(document.documentElement.lang).toBe(original);
    const next = original === "en" ? "es" : "en";
    emit(screen, "wt-locale-selected", { code: next });
    await expect.poll(() => currentLocale()).toBe(next);
    expect(document.documentElement.lang).toBe(next);
    await expect
      .poll(async () => {
        const reply = await caches.match("/app/offline-locale", {
          cacheName: "waitron-till-locale",
        });
        return reply?.text();
      })
      .toBe(next);
    await flush(el);
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await question.updateComplete;
    expect(question.open).toBe(false);
    expect(lock(el)).not.toBe(screen);
    expect(lock(el)!.shadowRoot!.querySelector("till-numeric-pad")).toBeNull();
    lock(el)!.shadowRoot!.querySelector<HTMLElement>("[data-person]")!.click();
    await lock(el)!.updateComplete;
    expect(lock(el)!.shadowRoot!.querySelector("till-numeric-pad")).not.toBeNull();
    expect(lock(el)!.shadowRoot!.querySelectorAll("[data-pin-dot]")).toHaveLength(0);
    expect(currentApi.login).not.toHaveBeenCalled();
  });

  it("keeps the previous reconnect language when startup cannot read its locale", async () => {
    const cache = await caches.open("waitron-till-locale");
    const key = "/app/offline-locale";
    await cache.put(key, new Response("es-ES"));
    const openLocaleCache = vi.spyOn(caches, "open");
    setLocale("en-GB");
    try {
      const failure = new Error("server down");
      const { el } = await mountApp({
        getTill: vi.fn().mockRejectedValue(failure),
        getLocales: vi.fn().mockRejectedValue(failure),
      });
      await flush(el);
      expect(lock(el)!.shadowRoot!.querySelector("[role=alert]")?.textContent).toContain(
        t("boot.error"),
      );
      expect(openLocaleCache).not.toHaveBeenCalledWith("waitron-till-locale");
      expect(await (await cache.match(key))?.text()).toBe("es-ES");
    } finally {
      openLocaleCache.mockRestore();
      await cache.delete(key);
    }
  });

  it("boots: getTill sets the active locale", async () => {
    // getTill returns a locale that differs from the es-ES baseline (beforeEach), so the change is observable.
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, locale: "en" }),
    });
    await flush(el);
    expect(currentApi.getTill).toHaveBeenCalledOnce();
    expect(currentLocale()).toBe("en");
  });

  it("logs in: fetches products, shows the counter with the operator name", async () => {
    const { el } = await mountApp();
    const c = await toCounter(el);
    expect(currentApi.listDefaultZoneOffers).toHaveBeenCalledOnce();
    expect(lock(el)).toBeNull();
    expect(c).not.toBeNull();
    expect(c.products).toEqual([
      expect.objectContaining({
        id: "cafe",
        productId: "cafe",
        menuItemId: "menu-item-cafe-0",
        unitPrice: "1.50",
      }),
    ]);
    expect(el.shadowRoot!.querySelector("till-shell")!.operatorName).toBe("Ana");
  });

  it("loads the default zone's offers and orders two menu identities for one product", async () => {
    const listDefaultZoneOffers = vi.fn().mockResolvedValue({
      service: {
        open: true,
        zoneOpen: true,
        periodName: null,
        periodOccurrenceKey: null,
        keepOpen: null,
        closedZoneName: null,
      },
      context: {
        departmentName: "Restaurant",
        zoneId: "zone-counter",
        departmentId: "department-bar",
        serviceMode: "prepay",
      },
      zones: [
        {
          id: "zone-counter",
          name: "Bar",
          departmentId: "department-bar",
          departmentName: "Bar",
          serviceMode: "prepay",
        },
      ],
      defaultMenuId: "menu-standard",
      menus: [
        {
          id: "menu-standard",
          name: "Standard",
          isDefault: true,
          ...servedAs("offer-standard", "product-negroni"),
        },
        {
          id: "menu-happy-hour",
          name: "Happy hour",
          isDefault: false,
          ...servedAs("offer-happy-hour", "product-negroni"),
        },
      ],
      offers: [
        {
          id: "offer-standard",
          menuId: "menu-standard",
          productId: "product-negroni",
          grossPrice: "9.00",
          unitPrice: "9.00",
          menuName: "Standard",
          placements: [[]],
          descriptions: { en: "Negroni" },
          pricingUnit: "each",
          category: "Cocktail",
          allergens: null,
          diet: null,
          dietOverride: null,
          courseId: null,
          available: true,
          offeredModifiers: [],
          variants: [],
        },
        {
          id: "offer-happy-hour",
          menuId: "menu-happy-hour",
          productId: "product-negroni",
          grossPrice: "7.00",
          unitPrice: "7.00",
          menuName: "Happy hour",
          placements: [[]],
          descriptions: { en: "Negroni" },
          pricingUnit: "each",
          category: "Cocktail",
          allergens: null,
          diet: null,
          dietOverride: null,
          courseId: null,
          available: true,
          offeredModifiers: [],
          variants: [],
        },
      ],
    });
    const recordSale = vi.fn().mockResolvedValue(saleResult);
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue({
        ...deviceZonesFixture(),
        zones: [
          {
            id: "zone-counter",
            name: "Bar",
            departmentId: "department-default",
            departmentName: "Restaurant",
            serviceMode: "prepay",
          },
        ],
      }),
      listDefaultZoneOffers,
      recordSale,
    });
    const c = await toCounter(el);

    expect(listDefaultZoneOffers).toHaveBeenCalledOnce();
    expect(currentApi.listZoneOffers).not.toHaveBeenCalled();
    expect(c.selectedServiceZoneId).toBe("zone-counter");
    expect(c.serviceZones.map((zone) => zone.name)).toEqual(["Bar"]);
    expect(
      c.products.map(({ id, productId, menuItemId, unitPrice }) => ({
        id,
        productId,
        menuItemId,
        unitPrice,
      })),
    ).toEqual([
      {
        id: "product-negroni",
        productId: "product-negroni",
        menuItemId: "offer-standard",
        unitPrice: "9.00",
      },
      {
        id: "product-negroni",
        productId: "product-negroni",
        menuItemId: "offer-happy-hour",
        unitPrice: "7.00",
      },
    ]);

    c.store.addProduct(c.products[0]!, "1");
    c.store.addProduct(c.products[1]!, "1");
    emit(c, "confirm-payment", { method: "cash", amount: "20.00" });
    await flush(el);
    expect(recordSale).toHaveBeenCalledWith(
      [
        { makeAt: null, menuItemId: "offer-standard", quantity: "1" },
        { makeAt: null, menuItemId: "offer-happy-hour", quantity: "1" },
      ],
      { method: "cash", amount: "20.00" },
      expect.any(String),
      undefined,
      undefined,
      undefined,
      undefined,
      null,
      "eat_in",
      null,
      undefined,
      undefined,
    );
  });

  it("still opens the counter when its default zone offers cannot be loaded", async () => {
    const { el } = await mountApp({
      listDefaultZoneOffers: vi.fn().mockRejectedValue(new Error("configuration incomplete")),
    });

    const c = await toCounter(el);
    expect(c.products).toEqual([]);
    expect(alertShown(el)?.textContent).toContain(t("service_zone.load_error"));
  });

  it("says in its own words that the device's profile has no zone left to order in", async () => {
    const { el } = await mountApp({
      listDefaultZoneOffers: vi.fn().mockRejectedValue({ code: "device_profile.no_service_zone" }),
    });

    await toCounter(el);
    expect(counter(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-menu-browser")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-device-zones-empty]")).not.toBeNull();
    const alert = alertShown(el)?.textContent;
    expect(alert).toContain(codeMessage("device_profile.no_service_zone"));
    expect(alert).not.toContain(t("service_zone.load_error"));
  });

  it("changes the counter zone and accepts a re-selection of the current zone", async () => {
    const defaultZoneOffers = fixtureOffers({ menus: [defaultMenu], products: [coffee] });
    defaultZoneOffers.zones = [
      {
        id: "zone-counter",
        name: "Counter",
        departmentId: "department-default",
        departmentName: "Restaurant",
        serviceMode: "prepay",
      },
      {
        id: "zone-deli",
        name: "Deli",
        departmentId: "department-deli",
        departmentName: "Deli",
        serviceMode: "ticket_then_pay",
      },
    ];
    const deliMenu = fixtureOffers({
      menus: [{ id: "menu-deli", name: "Deli", isDefault: true }],
      products: [{ ...ham, menuId: "menu-deli", menuName: "Deli" }],
    });
    deliMenu.context = {
      dining: null,
      departmentName: "Restaurant",
      zoneId: "zone-deli",
      departmentId: "department-deli",
      serviceMode: "ticket_then_pay",
    };
    const listZoneOffers = vi.fn().mockResolvedValue(deliMenu);
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(defaultZoneOffers)),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(defaultZoneOffers),
      listZoneOffers,
    });
    const c = await toCounter(el);

    emit(c, "counter-zone-selected", { zoneId: "zone-deli" });
    await flush(el);
    expect(listZoneOffers).toHaveBeenLastCalledWith("zone-deli");
    expect(c.selectedServiceZoneId).toBe("zone-deli");
    expect(c.products.map((product) => product.id)).toEqual(["jamon"]);
    expect(c.orderFlow).toBe("ticket_then_pay");
    expect(currentApi.setServiceZone).toHaveBeenLastCalledWith("zone-deli");

    emit(c, "counter-zone-selected", { zoneId: "zone-deli" });
    await flush(el);
    expect(listZoneOffers).toHaveBeenCalledTimes(2);
  });

  it("a Counter zone change loads the zone and reads the station list again, and no kitchen queue", async () => {
    const defaultZoneOffers = fixtureOffers({ menus: [defaultMenu], products: [coffee] });
    defaultZoneOffers.zones = [
      {
        id: "zone-counter",
        name: "Counter",
        departmentId: "department-restaurant",
        departmentName: "Restaurant",
        serviceMode: "prepay",
      },
      {
        id: "zone-deli",
        name: "Deli",
        departmentId: "department-deli",
        departmentName: "Deli",
        serviceMode: "ticket_then_pay",
      },
    ];
    const deliMenu = fixtureOffers({
      menus: [{ id: "menu-deli", name: "Deli", isDefault: true }],
      products: [{ ...ham, menuId: "menu-deli", menuName: "Deli" }],
    });
    deliMenu.context = {
      dining: null,
      departmentName: "Restaurant",
      zoneId: "zone-deli",
      departmentId: "department-deli",
      serviceMode: "ticket_then_pay",
    };
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(defaultZoneOffers)),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(defaultZoneOffers),
      listZoneOffers: vi.fn().mockResolvedValue(deliMenu),
    });
    const c = await toCounter(el);
    const stationReads = vi.mocked(currentApi.listStations).mock.calls.length;
    expect(stationReads).toBeGreaterThan(0);

    emit(c, "counter-zone-selected", { zoneId: "zone-deli" });
    await flush(el);

    expect(currentApi.getStationQueue).not.toHaveBeenCalled();
    expect(c.selectedServiceZoneId).toBe("zone-deli");
    expect(c.selectedMenuId).toBe("menu-deli");
    expect(alertShown(el)?.textContent ?? "").not.toContain(t("service_zone.load_error"));
    expect(currentApi.listStations).toHaveBeenCalledTimes(stationReads + 1);
  });

  it.each(["es-ES", "ca-ES", "ca-ES-valencia"])(
    "visibly refuses a service-zone change with items in the basket in %s",
    async (locale) => {
      const zoneOffers = fixtureOffers({ menus: [defaultMenu], products: [coffee] });
      zoneOffers.zones = [
        {
          id: "zone-counter",
          name: "Counter",
          departmentId: "department-default",
          departmentName: "Restaurant",
          serviceMode: "prepay",
        },
        {
          id: "zone-deli",
          name: "Deli",
          departmentId: "department-deli",
          departmentName: "Deli",
          serviceMode: "prepay",
        },
      ];
      const listZoneOffers = vi.fn();
      const { el } = await mountApp({
        getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(zoneOffers)),
        listDefaultZoneOffers: vi.fn().mockResolvedValue(zoneOffers),
        listZoneOffers,
      });
      await toCounter(el, false);
      setLocale(locale);
      await flush(el);
      const c = counter(el)!;
      expect(c.selectedServiceZoneId).toBe("zone-counter");
      await startCounterBasket(el);
      c.store.addProduct(c.products[0]!, "1");
      await vi.waitFor(() =>
        expect(
          shell(el)!
            .shadowRoot!.querySelector("[data-floor-bar] [aria-current=page]")
            ?.textContent?.trim(),
        ).toBe(t("table.view_menu")),
      );
      emit(shell(el)!, "counter-zone-selected", { zoneId: "zone-deli", counterFloor: true });
      await flush(el);
      expect(c.selectedServiceZoneId).toBe("zone-counter");
      expect(listZoneOffers).not.toHaveBeenCalled();
      const refusal = alertShown(el)?.textContent;
      expect(refusal).toContain(t("service_zone.basket_active", locale));
      expect(refusal).not.toContain(t("service_zone.basket_active", "en"));
    },
  );

  it("ignores a late counter-zone response and keeps the accepted zone for new orders", async () => {
    const defaultZoneOffers = fixtureOffers({ menus: [defaultMenu], products: [coffee] });
    defaultZoneOffers.zones = ["counter", "upstairs", "deli"].map((id) => ({
      id,
      name: id,
      departmentId: id,
      departmentName: id,
      serviceMode: "prepay" as const,
    }));
    const upstairs = fixtureOffers({
      menus: [{ id: "upstairs-menu", name: "Upstairs", isDefault: true }],
      products: [{ ...coffee, id: "upstairs-product", menuId: "upstairs-menu" }],
    });
    upstairs.context.zoneId = "upstairs";
    const deli = fixtureOffers({
      menus: [{ id: "deli-menu", name: "Deli", isDefault: true }],
      products: [{ ...ham, id: "deli-product", menuId: "deli-menu" }],
    });
    deli.context.zoneId = "deli";
    let resolveUpstairs!: (value: ZoneOffers) => void;
    let resolveDeli!: (value: ZoneOffers) => void;
    const requests = {
      upstairs: new Promise<ZoneOffers>((resolve) => (resolveUpstairs = resolve)),
      deli: new Promise<ZoneOffers>((resolve) => (resolveDeli = resolve)),
    };
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(defaultZoneOffers)),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(defaultZoneOffers),
      listZoneOffers: vi.fn((zoneId: "upstairs" | "deli") => requests[zoneId]),
    });
    const c = await toCounter(el);

    emit(c, "counter-zone-selected", { zoneId: "upstairs" });
    emit(c, "counter-zone-selected", { zoneId: "deli" });
    resolveDeli(deli);
    await flush(el);
    resolveUpstairs(upstairs);
    await flush(el);

    expect(c.selectedServiceZoneId).toBe("deli");
    expect(c.products.map((product) => product.id)).toEqual(["deli-product"]);
    expect(currentApi.setServiceZone).toHaveBeenLastCalledWith("deli");
  });

  it("asks for the profile's people without invitations before pairing and every colleague after sign-in", async () => {
    const { el } = await mountApp();
    await toCounter(el);
    await flush(el);

    const calls = vi.mocked(currentApi.listStaff).mock.calls;
    expect(calls[0]).toEqual([{ includeInvitations: false }]);
    expect(calls.at(-1)).toEqual([{ everyone: true }]);
  });

  it("a failing listStaff on the first login leaves the roster empty and never blocks the counter (no unhandled rejection)", async () => {
    // An empty roster alone cannot distinguish a handled failure from an unhandled rejection.
    const rejections: unknown[] = [];
    const onRejection = (event: PromiseRejectionEvent): void => {
      rejections.push(event.reason);
      event.preventDefault(); // mark handled so it doesn't pollute sibling tests
    };
    window.addEventListener("unhandledrejection", onRejection);
    try {
      const { el } = await mountApp({
        listStaff: vi.fn().mockRejectedValue(new Error("roster down")),
      });
      const c = await toCounter(el);
      // Give any pending unhandled-rejection notification a couple of macrotasks to surface.
      await flush(el);
      await flush(el);

      expect(c).not.toBeNull();
      expect(counter(el)).not.toBeNull();
      expect((el as unknown as { staff: unknown[] }).staff).toEqual([]);
      expect(alertShown(el)).toBeNull();
      expect(rejections).toEqual([]);
    } finally {
      window.removeEventListener("unhandledrejection", onRejection);
    }
  });

  // Both boot-failure shapes reach the same bare `catch`: a network rejection (server unreachable) and a
  // non-2xx `{ code }` the client throws (e.g. `server.internal`).
  it.each([
    { label: "server unreachable", reason: new Error("server down") },
    { label: "non-2xx { code }", reason: { code: "server.internal" } },
  ])(
    "a failing getTill ($label) surfaces the boot error, never an unhandled rejection",
    async ({ reason }) => {
      // The lock screen must show the failure even when getTill rejects.
      const rejections: unknown[] = [];
      const onRejection = (event: PromiseRejectionEvent): void => {
        rejections.push(event.reason);
        event.preventDefault(); // mark handled so it doesn't pollute sibling tests
      };
      window.addEventListener("unhandledrejection", onRejection);
      try {
        const { el } = await mountApp({
          getTill: vi.fn().mockRejectedValue(reason),
        });
        // Give any pending unhandled-rejection notification a couple of macrotasks to surface.
        await flush(el);
        await flush(el);

        expect(lock(el)).not.toBeNull();
        const panel = lock(el)!.shadowRoot!.querySelector("[data-first-read-failed]");
        expect(panel?.querySelector("[role=alert]")?.textContent).toContain(t("boot.error"));
        expect(panel?.querySelector("[data-first-read-retry]")).not.toBeNull();
        expect(rejections).toEqual([]);
      } finally {
        window.removeEventListener("unhandledrejection", onRejection);
      }
    },
  );

  // Device mode: an enrolled kds display boots straight into its station screen in
  // the kiosk shell (past the login screen); the fuller boot decision (chooser/enrol/login) is exercised
  // by the "Device front door" suite below.
  it("boots an ENROLLED kds_station device straight into the station screen in device mode", async () => {
    const { el } = await mountApp({
      getDevDevices: vi.fn().mockResolvedValue({ devices: [] }),
      getTill: vi.fn().mockResolvedValue({
        ...till,
        locale: "en-GB",
        formFactor: kdsFormFactor,
        capabilities: [],
      }),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "dev-1",
        formFactor: "kds",
        kitchenScreens: [stationScreen],
      }),
      getDeviceStationScreen: vi.fn().mockResolvedValue({
        stations: [
          {
            name: "Kitchen",
            available: true,
            today: {
              open: true,
              isDefault: false,
              byHand: null,
              sendsTo: null,
              why: "open" as const,
            },
            id: "st-dev",
            queue: [],
            notices: [],
          },
        ],
      }),
    });
    await flush(el);
    expect(currentApi.getDeviceStationScreen).toHaveBeenCalled();
    expect(lock(el)).toBeNull();
    const s = station(el);
    expect(s).not.toBeNull();
    expect(s!.deviceMode).toBe(true);
    expect(currentLocale()).toBe("en-GB");
    await page.getByRole("button", { name: t("shell.more"), exact: true }).click();
    await expect.element(page.getByRole("button", { name: t("device.switch") })).toBeVisible();
  });

  it("never starts the equipment poll or reads equipment on an enrolled kds_station device, and for a till starts the PIN-screen poll, then a separate signed-in poll", async () => {
    const start = vi.spyOn(EquipmentPoll.prototype, "start");
    try {
      const { el: kds } = await mountApp({
        getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [], notices: [] }),
        getTill: vi.fn().mockResolvedValue({
          ...till,
          locale: "en-GB",
          formFactor: kdsFormFactor,
          capabilities: [],
        }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "dev-1",
          formFactor: "kds",
          kitchenScreens: [stationScreen],
        }),
        getDeviceStationScreen: vi.fn().mockResolvedValue({
          stations: [
            {
              name: "Kitchen",
              available: true,
              today: {
                open: true,
                isDefault: false,
                byHand: null,
                sendsTo: null,
                why: "open" as const,
              },
              id: "st-dev",
              queue: [],
              notices: [],
            },
          ],
        }),
      });
      await flush(kds);
      expect(station(kds)).not.toBeNull();
      expect(start).toHaveBeenCalledTimes(0);
      expect(currentApi.getDeviceEquipment).not.toHaveBeenCalled();
      kds.remove();

      const { el } = await mountApp();
      // The PIN-screen poll starts once the device is proved, before anyone signs in.
      await vi.waitFor(() => expect(lock(el)?.deviceId).toBeDefined());
      expect(start).toHaveBeenCalledTimes(1);
      const pinScreenPoll = start.mock.contexts[0];
      await toCounter(el);
      expect(start).toHaveBeenCalledTimes(2);
      expect(start.mock.contexts[1]).not.toBe(pinScreenPoll);
    } finally {
      start.mockRestore();
    }
  });

  it("shows an enrolled kitchen display in its browser's language when nothing was picked on it", async () => {
    const { el } = await mountApp({
      getLocales: vi.fn().mockResolvedValue({
        locales: [],
        venueDefault: "es-ES",
        loginDefault: "en-GB",
      }),
      getTill: vi.fn().mockResolvedValue({
        ...till,
        formFactor: kdsFormFactor,
        capabilities: [],
      }),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "dev-1",
        formFactor: "kds",
        kitchenScreens: [stationScreen],
      }),
      getDeviceStationScreen: vi.fn().mockResolvedValue({
        stations: [
          {
            name: "Kitchen",
            available: true,
            today: {
              open: true,
              isDefault: false,
              byHand: null,
              sendsTo: null,
              why: "open" as const,
            },
            id: "st-dev",
            queue: [],
            notices: [],
          },
        ],
      }),
    });
    await flush(el);
    expect(station(el)).not.toBeNull();
    expect(currentLocale()).toBe("en-GB");
  });

  it.each([false, true])(
    "keeps the latest station queue across Spanish and English switches (old notice reply: %s)",
    async (refresh) => {
      const { allergyQueue, allergyNotice } = await import("../test/kitchen-allergy-fixtures.js");
      const previousLocale = currentLocale();
      const previousSize = { width: innerWidth, height: innerHeight };
      await page.viewport(1280, 900);
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      let releaseRead: (() => void) | undefined;
      try {
        const template = allergyQueue();
        const queue = [1, 2, 4, 7].map((number) => ({
          ...template,
          orderId: `order-${number}`,
          orderNumber: number,
          kitchenNote: null,
          items: [
            {
              ...template.items[0]!,
              id: `item-${number}`,
              workingOrderLineId: `line-${number}`,
              allergy: null,
            },
          ],
        }));
        const notice = { ...allergyNotice("removed"), stationId: "kitchen" };
        const answer = (numbers: number[], notices: ReturnType<typeof allergyNotice>[] = []) => ({
          stations: [
            {
              id: "kitchen",
              name: "Kitchen",
              available: true,
              today: { open: true, isDefault: true, byHand: null, sendsTo: null, why: "open" },
              queue: queue.filter((group) => numbers.includes(group.orderNumber)),
              notices,
            },
          ],
        });
        const read = vi.fn().mockResolvedValue(answer([2, 4]));
        const { el } = await mountApp({
          getTill: vi.fn().mockResolvedValue({
            ...till,
            locale: "en-GB",
            formFactor: kdsFormFactor,
            capabilities: [],
          }),
          getDeviceIdentity: vi.fn().mockResolvedValue({
            deviceId: "display",
            formFactor: "kds",
            kitchenScreens: [stationScreen],
          }),
          getDeviceStationScreen: read,
          deviceAcknowledgeKitchenNotice: vi.fn().mockResolvedValue(undefined),
        });
        const board = () =>
          station(el)!.shadowRoot!.querySelector<TillStationQueue>("till-station-queue")!;
        const shown = () =>
          [...board().shadowRoot!.querySelectorAll<HTMLElement>("[data-order]")]
            .map((card) => Number(card.dataset.order))
            .sort((a, b) => a - b);
        const noticeNode = () => board().shadowRoot!.querySelector(`[data-notice="${notice.id}"]`);
        await flush(el);
        emit(shell(el)!, "wt-locale-selected", { code: "en-GB" });
        await flush(el);
        expect(shown()).toEqual([2, 4]);
        read.mockResolvedValue(answer([1, 2, 7], [notice]));
        vi.advanceTimersByTime(15_000);
        await flush(el);
        expect(shown()).toEqual([1, 2, 7]);
        expect(noticeNode()).not.toBeNull();
        if (refresh) {
          read.mockImplementationOnce(
            () =>
              new Promise((resolve) => (releaseRead = () => resolve(answer([1, 2, 7], [notice])))),
          );
          vi.advanceTimersByTime(15_000);
          await flush(el);
          expect(releaseRead).toBeDefined();
        }
        const acknowledge = board().shadowRoot!.querySelector<HTMLElement>("[data-acknowledge]")!;
        acknowledge.shadowRoot!.querySelector<HTMLButtonElement>("button")!.click();
        await flush(el);
        expect(noticeNode()).toBeNull();
        releaseRead?.();
        await flush(el);
        expect(noticeNode()).toBeNull();
        for (const code of ["es-ES", "en-GB"]) {
          const reads = read.mock.calls.length;
          emit(shell(el)!, "wt-locale-selected", { code });
          await flush(el);
          expect(currentLocale()).toBe(code);
          expect(shown()).toEqual([1, 2, 7]);
          expect(noticeNode()).toBeNull();
          expect(read).toHaveBeenCalledTimes(reads);
        }
      } finally {
        releaseRead?.();
        vi.useRealTimers();
        setLocale(previousLocale);
        await page.viewport(previousSize.width, previousSize.height);
      }
    },
  );

  it.each(["pass", "pass_monitor"] as const)(
    "keeps the latest %s board across Spanish and English switches",
    async (kind) => {
      const previousLocale = currentLocale();
      const previousSize = { width: innerWidth, height: innerHeight };
      await page.viewport(1280, 900);
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      try {
        const answer = (numbers: number[]) => ({
          board: passBoard({
            inProgress: numbers.map((number) =>
              passCard({
                key: `bill:order-${number}`,
                target: { kind: "bill", workingOrderId: `order-${number}` },
                orders: [
                  {
                    orderId: `order-${number}`,
                    orderNumber: number,
                    tableLabel: `T${number}`,
                    kitchenNote: null,
                    dining: "eat_in",
                  },
                ],
                items: [
                  passItem({
                    id: `item-${number}`,
                    orderId: `order-${number}`,
                    lineId: `line-${number}`,
                  }),
                ],
              }),
            ),
          }),
          stations: [],
          zones: null,
          display: { showNonPassStations: true },
        });
        const read = vi.fn().mockResolvedValue(answer([2, 4]));
        const { el } = await mountApp({
          getTill: vi.fn().mockResolvedValue({
            ...till,
            locale: "en-GB",
            formFactor: kdsFormFactor,
            capabilities: [],
          }),
          getDeviceIdentity: vi.fn().mockResolvedValue({
            deviceId: "display",
            formFactor: "kds",
            kitchenScreens: [{ kind, available: true, stations: [], zones: null }],
          }),
          [kind === "pass" ? "getDevicePassBoard" : "getDevicePassMonitorBoard"]: read,
        });
        const shown = () => {
          const screen = el.shadowRoot!.querySelector("till-pass-screen")!;
          const board = screen.shadowRoot!.querySelector("till-pass-board")!;
          return [...board.shadowRoot!.querySelectorAll<HTMLElement>("[data-card]")]
            .map((card) => card.dataset.card)
            .sort();
        };
        await flush(el);
        expect(shown()).toEqual(["bill:order-2", "bill:order-4"]);
        read.mockResolvedValue(answer([1, 2, 7]));
        vi.advanceTimersByTime(15_000);
        await flush(el);
        expect(shown()).toEqual(["bill:order-1", "bill:order-2", "bill:order-7"]);
        for (const code of ["es-ES", "en-GB"]) {
          const reads = read.mock.calls.length;
          emit(shell(el)!, "wt-locale-selected", { code });
          await flush(el);
          expect(currentLocale()).toBe(code);
          expect(shown()).toEqual(["bill:order-1", "bill:order-2", "bill:order-7"]);
          expect(read).toHaveBeenCalledTimes(reads);
        }
      } finally {
        vi.useRealTimers();
        setLocale(previousLocale);
        await page.viewport(previousSize.width, previousSize.height);
      }
    },
  );

  it("boots a HANDHELD device into the phone shell (stays on lock) and lands on the floor after login", async () => {
    const { el } = await mountApp({
      getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture([], ["z1"])),
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: phoneFormFactor }),
      getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
      getTablesState: vi.fn().mockResolvedValue([freeTable]),
      listZones: vi.fn().mockResolvedValue([floorZone]),
      smallScreen: true,
    });
    await flush(el);
    // A handheld waits on the lock screen (unlike a kds_station, which skips it) — but in handheld mode.
    expect(lock(el)).not.toBeNull();
    expect(counter(el)).toBeNull();
    expect(station(el)).toBeNull();
    expect((el as unknown as { handheldMode: boolean }).handheldMode).toBe(true);
    // A handheld is NOT a KDS display — the kind branch never prefetches the station queue.
    expect(currentApi.getDeviceStationScreen).not.toHaveBeenCalled();
    // After login the waiter lands on the FLOOR, this phone layout's first tab; it has no Counter tab.
    emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    expect(counter(el)).toBeNull();
    // The floor was LOADED, not just shown.
    expect(currentApi.getTablesState).toHaveBeenCalled();
    expect(currentApi.listZones).toHaveBeenCalled();
    const f = floor(el);
    expect(f).not.toBeNull();
    expect(f!.tables).toEqual([freeTable]);
    expect(f!.zones).toEqual([floorZone]);
    expect(currentApi.listWorkingOrders).toHaveBeenCalledTimes(1);
  });

  // A `back-to-counter` on a phone layout with no Counter tab leaves the handheld on the floor.
  describe("a handheld on a phone layout with no Counter tab", () => {
    /** Boots a HANDHELD, logs the waiter in, and returns the app on the floor (the post-login face). */
    async function toHandheldFloor(capabilities = till.capabilities): Promise<TillApp> {
      const { el } = await mountApp({
        getDeviceZones: zonesWithoutNamedStart(),
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: phoneFormFactor, capabilities }),
        getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
        getTablesState: vi.fn().mockResolvedValue([openTable]),
        listZones: vi.fn().mockResolvedValue([floorZone]),
        getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
        smallScreen: true,
      });
      await flush(el);
      emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
      return el;
    }

    it("gives the handheld's floor no way into a station view when its profile lacks the Station switch", async () => {
      const el = await toHandheldFloor(["print-receipt"]);
      expect(floor(el)!.canOpenStation).toBe(false);
    });

    it("lands on the floor, not a counter, when back-to-counter bubbles from the table-order screen", async () => {
      const el = await toHandheldFloor();
      emit(floor(el)!, "open-table", { tableId: openTable.id, seated: openTable.hasOpenTab });
      await flush(el);
      expect(tableOrder(el)).not.toBeNull();
      emit(tableOrder(el)!, "back-to-counter");
      await flush(el);
      expect(counter(el)).toBeNull();
      expect(floor(el)).not.toBeNull();
    });
  });

  describe("fixed selling screens and profile controls", () => {
    const readers = [
      {
        printsOwnSlipAutomatically: false,
        id: "5b1c3a52-0000-4000-8000-000000000001",
        name: "Bar",
        provider: "stripe_terminal",
      },
    ];

    async function toFixedCounter(
      tillOverrides: Record<string, unknown> = {},
      overrides: Record<string, unknown> = {},
    ): Promise<TillApp> {
      const { el } = await mountApp({
        zonePolicy: {
          serviceMode: tillOverrides.orderFlow ?? "prepay",
        },
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos", ...tillOverrides }),
        getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
        ...overrides,
      });
      await flush(el);
      emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
      return el;
    }

    /** The default menu with one shortcut and the full menu shown first. */
    const displayedMenus = (): Record<string, unknown> => {
      const served = fixtureOffers({ menus: [defaultMenu], products: [coffee] });
      const offers = {
        ...served,
        menus: served.menus.map((menu) => ({
          ...menu,
          home: {
            shortcuts: [{ kind: "product" as const, productId: "cafe" }],
            order: "menu_first" as const,
          },
        })),
      };
      return {
        listZoneOffers: vi.fn().mockResolvedValue(offers),
        getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFor(offers)),
        listDefaultZoneOffers: vi.fn().mockResolvedValue(offers),
      };
    };

    async function menuOrder(screen: HTMLElement): Promise<string[]> {
      const browser = screen.shadowRoot!.querySelector<TillMenuBrowser>("till-menu-browser")!;
      await browser.updateComplete;
      return [...browser.shadowRoot!.querySelectorAll<HTMLElement>("[data-region]")].map(
        (region) => region.dataset.region!,
      );
    }

    it("shows the shared menu order on a handheld", async () => {
      const { el } = await mountApp({
        ...displayedMenus(),
        getDeviceZones: zonesWithoutNamedStart(),
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
        getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
        getTablesState: vi.fn().mockResolvedValue([openTable]),
        listZones: vi.fn().mockResolvedValue([floorZone]),
        getTabLines: vi.fn().mockResolvedValue({ lines: [], revision: 0 }),
        smallScreen: true,
      });
      await toCounter(el);
      emit(floor(el)!, "open-table", { tableId: openTable.id, seated: true });
      await flush(el);
      expect(tableOrder(el)).not.toBeNull();
      expect(await menuOrder(tableOrder(el)!)).toEqual(["search", "structure", "shortcuts"]);
    });

    it("shows the shared menu order on a till", async () => {
      const { el } = await mountApp(displayedMenus());
      await flush(el);
      emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
      await startCounterBasket(el);
      expect(await menuOrder(counter(el)!)).toEqual(["search", "structure", "shortcuts"]);
    });

    it("loads the counter's lists at login and shows held orders on fixed Counter", async () => {
      const el = await toFixedCounter(
        {},
        { listWorkingOrders: vi.fn().mockResolvedValue([heldSummary]) },
      );
      expect(currentApi.listWorkingOrders).toHaveBeenCalled();
      expect(currentApi.listCounterWaiting).toHaveBeenCalled();
      selectTab(el, "counter");
      await flush(el);
      await startCounterBasket(el);
      expect(counter(el)!.heldOrders).toEqual([heldSummary]);
    });

    it("loads the counter's held-orders list and the kitchen stations at login, never the default station's queue, and displays the held rows", async () => {
      const el = await toFixedCounter(
        { orderFlow: "ticket_then_pay" },
        {
          listWorkingOrders: vi.fn().mockResolvedValue([parkedAtCounter]),
          getStationQueue: vi.fn().mockResolvedValue({ items: [stationGroup], notices: [] }),
        },
      );
      expect(currentApi.listWorkingOrders).toHaveBeenCalled();
      expect(currentApi.listStations).toHaveBeenCalled();
      expect(currentApi.getStationQueue).not.toHaveBeenCalled();
      expect(currentApi.listCounterWaiting).toHaveBeenCalled();
      await openCounterFloor(el);
      expect(activeTabGrid(el)!.shadowRoot!.querySelector("till-station-queue")).toBeNull();
      expect(parkedList(el)!.orders).toEqual([parkedAtCounter]);
    });

    const payCard = (el: TillApp, tab: string): TillTenderPay =>
      tab === "counter"
        ? tenderPay(el)
        : activeTabGrid(el)!.shadowRoot!.querySelector<TillTenderPay>("till-tender-pay")!;

    const withReader = ["print-receipt", "integrated-card-payment"];
    it.each([
      {
        tab: "counter",
        capabilities: withReader,
        offered: "stripe_terminal",
      },
      {
        tab: "counter",
        capabilities: ["print-receipt"],
        offered: "none",
      },
      {
        tab: "sale",
        capabilities: withReader,
        offered: "stripe_terminal",
      },
      { tab: "sale", capabilities: ["print-receipt"], offered: "none" },
    ])(
      "on its $tab tab, gives the pay card the reader $offered when its profile's capabilities are $capabilities",
      async ({ tab, capabilities, offered }) => {
        const el = await toFixedCounter({
          capabilities,
          cardProvider: "stripe_terminal",
          activeReaders: readers,
          defaultReaderId: readers[0]!.id,
        });
        selectTab(el, tab);
        await flush(el);
        await startCounterBasket(el);
        expect(payCard(el, tab).cardProvider).toBe(offered);
      },
    );

    it("says the POS device is not set up when the server refuses it the reader", async () => {
      const el = await toFixedCounter(
        {
          capabilities: withReader,
          cardProvider: "stripe_terminal",
          activeReaders: readers,
          defaultReaderId: readers[0]!.id,
        },
        {
          pay: vi
            .fn()
            .mockRejectedValue({ code: "device.forbidden_action", status: 403, action: "pay" }),
        },
      );
      selectTab(el, "counter");
      await flush(el);
      await startCounterBasket(el);
      const c = counter(el)!;
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "collect-card", {});
      await flush(el);

      const banner = alertShown(el)!;
      expect(banner.textContent).toContain(t("card_reader.not_set_up"));
      expect(banner.textContent).not.toContain(t("sale.error"));
    });

    it("says the profile does not allow it when the server refuses the sale for want of a profile action", async () => {
      const el = await toFixedCounter(
        {
          capabilities: withReader,
          cardProvider: "stripe_terminal",
          activeReaders: readers,
          defaultReaderId: readers[0]!.id,
        },
        {
          pay: vi.fn().mockRejectedValue({
            code: "device.forbidden_action",
            status: 403,
            action: "take-orders",
          }),
        },
      );
      selectTab(el, "counter");
      await flush(el);
      await startCounterBasket(el);
      const c = counter(el)!;
      c.store.addProduct(coffee, "2");
      await el.updateComplete;

      emit(c, "collect-card", {});
      await flush(el);

      const banner = alertShown(el)!;
      expect(banner.textContent).toContain(codeMessage("device.forbidden_action"));
      expect(banner.textContent).not.toContain(t("card_reader.not_set_up"));
    });

    it("puts its sale tab's pay card back to its choices after the reader payment is refused", async () => {
      const pay = vi
        .fn()
        .mockRejectedValue({ code: "device.forbidden_action", status: 403, action: "pay" });
      const el = await toFixedCounter(
        {
          capabilities: [...withReader, "take-cash"],
          cardProvider: "stripe_terminal",
          activeReaders: readers,
          defaultReaderId: readers[0]!.id,
        },
        { pay },
      );
      selectTab(el, "sale");
      await flush(el);
      await startCounterBasket(el);
      payCard(el, "sale").store.addProduct(coffee, "2");
      await flush(el);

      Object.assign(el, { stage: "collect", collectFlow: "ticket_then_pay" });
      el.requestUpdate();
      emit(counter(el)!, "collect-card", {});
      await flush(el);

      expect(pay).toHaveBeenCalledTimes(1);
      const banner = alertShown(el)!;
      expect(banner.textContent).toContain(t("card_reader.not_set_up"));
      await payCard(el, "sale").updateComplete;
      const card = payCard(el, "sale").shadowRoot!;
      expect(card.querySelector(".collecting")).toBeNull();
      expect(card.querySelector("[data-counter-pay], .pay")).not.toBeNull();
      expect(card.querySelector("[data-counter-pay], .pay-card")).not.toBeNull();
    });

    describe("a list that cannot be read at login", () => {
      let rejections: unknown[];
      const onRejection = (event: PromiseRejectionEvent): void => {
        rejections.push(event.reason);
        event.preventDefault();
      };
      beforeEach(() => {
        rejections = [];
        window.addEventListener("unhandledrejection", onRejection);
      });
      afterEach(() => window.removeEventListener("unhandledrejection", onRejection));

      async function logIn(
        device: "till" | "handheld",
        overrides: Record<string, unknown>,
      ): Promise<TillApp> {
        if (device === "handheld")
          return toFixedCounter({ orderFlow: "ticket_then_pay" }, overrides);
        const { el } = await mountApp({
          zonePolicy: { serviceMode: "ticket_then_pay" },
          getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
          ...overrides,
        });
        await toCounter(el);
        return el;
      }
      const notice = (el: TillApp, list: "held" | "waiting") =>
        el.shadowRoot!.querySelector<HTMLElement>(`[data-refresh-notice="${list}"]`)!;
      const stationsOf = (el: TillApp) => (el as unknown as { stations: unknown[] }).stations;

      it("keeps the Counter quiet before and after the last list answers empty", async () => {
        const held = deferred<HeldOrderSummary[]>();
        const el = await logIn("till", { listWorkingOrders: vi.fn(() => held.promise) });
        try {
          await openCounterFloor(el);
          const list = counterFloor(el)!;
          expect(list.querySelector('[role="status"]')).toBeNull();
          const sections = list.querySelector("till-counter-sections")!.shadowRoot!;
          expect(sections.querySelectorAll("h2 span")).toHaveLength(0);
        } finally {
          held.resolve([]);
        }
        await flush(el);
        const list = counterFloor(el)!;
        expect(list.querySelector('[role="status"]')).toBeNull();
        const sections = list.querySelector("till-counter-sections")!.shadowRoot!;
        expect(sections.querySelectorAll("section[data-empty]")).toHaveLength(3);
        expect([...sections.querySelectorAll("h2 span")].map((span) => span.textContent)).toEqual([
          "0",
          "0",
          "0",
        ]);
      });

      it("a held-orders read that never answers still installs the kitchen stations, waiting list and staff at sign-in", async () => {
        let release!: (rows: HeldOrderSummary[]) => void;
        const held = new Promise<HeldOrderSummary[]>((done) => (release = done));
        const staff = [{ personId: "p2", displayName: "Ben" }];
        let el: TillApp | undefined;
        try {
          el = await logIn("till", {
            listWorkingOrders: vi.fn(() => held),
            listStations: vi.fn().mockResolvedValue([defaultStation]),
            listCounterWaiting: vi.fn().mockResolvedValue([waitingOrder]),
            listStaff: vi.fn().mockResolvedValueOnce([]).mockResolvedValue(staff),
          });
          await flush(el);

          expect(stationsOf(el)).toEqual([defaultStation]);
          expect(counter(el)!.counterWaiting).toEqual([waitingOrder]);
          expect((el as unknown as { staff: unknown[] }).staff).toEqual(staff);
          expect(counter(el)!.heldOrders).toEqual([]);
        } finally {
          release([heldSummary]);
          if (el) await flush(el);
        }
        expect(counter(el!)!.heldOrders).toEqual([heldSummary]);
      });

      it.each(["till", "handheld"] as const)(
        "on a %s, a failed read of the held orders still loads the other lists and the roster, and says which failed",
        async (device) => {
          const el = await logIn(device, {
            listWorkingOrders: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
          });
          await flush(el);

          expect(stationsOf(el)).toEqual([defaultStation]);
          expect(currentApi.listCounterWaiting).toHaveBeenCalled();
          expect(currentApi.listStaff).toHaveBeenCalled();
          expect(notice(el, "held").hasAttribute("data-active")).toBe(true);
          expect(notice(el, "held").querySelector(".refresh-message")!.textContent!.trim()).toBe(
            t("refresh.held"),
          );
          expect(rejections).toEqual([]);
        },
      );

      it.each(["till", "handheld"] as const)(
        "on a %s, the waiting orders and the roster load at sign-in with no notice",
        async (device) => {
          const el = await logIn(device, {});
          await flush(el);

          expect(currentApi.listCounterWaiting).toHaveBeenCalled();
          expect(currentApi.listStaff).toHaveBeenCalled();
          expect(notice(el, "waiting").hasAttribute("data-active")).toBe(false);
          expect(rejections).toEqual([]);
        },
      );

      it("a station list that fails on a first read leaves the other counter lists available, puts up no notice, and a later Counter visit reads it again", async () => {
        const el = await logIn("till", {
          listStations: vi
            .fn()
            .mockRejectedValueOnce(new TypeError("Failed to fetch"))
            .mockResolvedValue([defaultStation]),
        });
        await flush(el);

        expect(currentApi.listCounterWaiting).toHaveBeenCalled();
        expect(currentApi.listStaff).toHaveBeenCalled();
        expect(rejections).toEqual([]);
        expect(stationsOf(el)).toEqual([]);

        selectTab(el, "floor");
        await flush(el);
        selectTab(el, "counter");
        await flush(el);
        await startCounterBasket(el);
        expect(stationsOf(el)).toEqual([defaultStation]);
      });
    });
  });

  describe("a back-to-counter that arrives on the lock screen", () => {
    it("leaves a logged-out till on the lock screen", async () => {
      const { el } = await mountApp();
      const c = await toCounter(el);
      emit(c, "logout");
      await flush(el);
      emit(lock(el)!, "back-to-counter");
      await flush(el);
      expect(lock(el)).not.toBeNull();
      expect(shell(el)).toBeNull();
    });

    it("leaves a logged-out handheld on the lock screen", async () => {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: phoneFormFactor }),
        getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
        smallScreen: true,
      });
      await flush(el);
      emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
      emit(shell(el)!, "logout");
      await flush(el);
      emit(lock(el)!, "back-to-counter");
      await flush(el);
      expect(lock(el)).not.toBeNull();
      expect(shell(el)).toBeNull();
    });
  });

  describe("a navigation event that arrives on the lock screen", () => {
    const handheld = () => ({
      getDeviceZones: zonesWithoutNamedStart(),
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: phoneFormFactor }),
      getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
    });
    const devices = [
      { device: "till", overrides: () => ({}), home: "counter", other: "floor" },
      { device: "handheld", overrides: handheld, home: "floor", other: "order" },
    ];

    async function signIn(el: TillApp): Promise<void> {
      emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
    }

    async function lockedTill(overrides: Record<string, unknown>): Promise<TillApp> {
      const { el } = await mountApp(overrides);
      await flush(el);
      await signIn(el);
      emit(shell(el)!, "logout");
      await flush(el);
      return el;
    }

    const message = (el: TillApp) => appRefusal(el)?.textContent ?? "";

    describe.each(devices)("on a $device", ({ overrides, home, other }) => {
      it.each([
        { type: "show-station", detail: undefined },
        { type: "show-expo", detail: undefined },
        { type: "show-schedule", detail: undefined },
        { type: "new-sale", detail: undefined },
        { type: "back-to-counter", detail: undefined },
        { type: "back-to-floor", detail: undefined },
        { type: "floor-refresh", detail: undefined },
        { type: "move-held-order-open", detail: undefined },
        { type: "open-table", detail: { tableId: openTable.id, seated: true } },
      ])("keeps the lock screen's message after $type", async ({ type, detail }) => {
        const router = new ServerRouter({
          origin: BOX,
          fetchImpl: probeFetch(),
          storage: memoryStorage(),
        });
        setCurrentApi(stubApi(overrides()));
        const { el } = await mountWidget<TillApp>("till-app", { api: currentApi, router });
        await flush(el);
        await signIn(el);
        router.dispatchEvent(
          new CustomEvent("server-changed", { detail: { from: BOX, to: CLOUD } }),
        );
        await flush(el);
        expect(lock(el)).not.toBeNull();
        expect(message(el)).toContain(t("server.switched"));
        emit(lock(el)!, type, detail);
        await flush(el);
        await flush(el);
        expect(lock(el)).not.toBeNull();
        expect(message(el)).toContain(t("server.switched"));
      });

      it.each([
        "show-station",
        "show-expo",
        "show-schedule",
        "show-floor",
        "new-sale",
        "back-to-counter",
        "back-to-floor",
      ])(
        "leaves a logged-out till locked after %s, reading neither the stations nor the floor and leaving no destination to restore",
        async (type) => {
          const el = await lockedTill(overrides());
          const stationReads = vi.mocked(currentApi.listStations).mock.calls.length;
          const floorReads = vi.mocked(currentApi.getTablesState).mock.calls.length;
          emit(lock(el)!, type);
          await flush(el);
          await flush(el);
          expect(lock(el)).not.toBeNull();
          expect(shell(el)).toBeNull();
          expect(location.pathname).not.toContain("/view/");
          expect(currentApi.listStations).toHaveBeenCalledTimes(stationReads);
          expect(currentApi.getTablesState).toHaveBeenCalledTimes(floorReads);
        },
      );

      it.each([
        { name: "floor-refresh", type: "floor-refresh", detail: undefined },
        { name: "move-held-order-open", type: "move-held-order-open", detail: undefined },
        {
          name: "open-table on a free table",
          type: "open-table",
          detail: { tableId: "tb-1", seated: false, guestCount: 2 },
        },
        {
          name: "open-table on a seated table",
          type: "open-table",
          detail: { tableId: openTable.id, seated: true },
        },
      ])(
        "leaves a logged-out till locked after $name, without reading the stations, the floor or the drafts, or seating a table",
        async ({ type, detail }) => {
          // The floor is read before logout, so the till still holds the seated table and its party
          // when the event arrives; an open that ran would read that party's drafts.
          const { el } = await mountApp({
            ...overrides(),
            getTablesState: vi.fn().mockResolvedValue([openTable]),
          });
          await flush(el);
          await signIn(el);
          selectTab(el, "floor");
          await flush(el);
          emit(shell(el)!, "logout");
          await flush(el);
          const stationReads = vi.mocked(currentApi.listStations).mock.calls.length;
          const floorReads = vi.mocked(currentApi.getTablesState).mock.calls.length;
          emit(lock(el)!, type, detail);
          await flush(el);
          await flush(el);
          expect(lock(el)).not.toBeNull();
          expect(shell(el)).toBeNull();
          expect(location.pathname).not.toContain("/view/");
          expect(currentApi.listStations).toHaveBeenCalledTimes(stationReads);
          expect(currentApi.getTablesState).toHaveBeenCalledTimes(floorReads);
          expect(currentApi.seatTable).not.toHaveBeenCalled();
          expect(currentApi.listDrafts).not.toHaveBeenCalled();
        },
      );

      it("ignores a tab-select sent while logout is still taking the shell down", async () => {
        const { el } = await mountApp(overrides());
        await flush(el);
        await signIn(el);
        const floorReads = vi.mocked(currentApi.getTablesState).mock.calls.length;
        const outgoing = shell(el)!;
        emit(outgoing, "logout");
        emit(outgoing, "screen-select", { screen: other });
        await flush(el);
        await flush(el);
        expect(lock(el)).not.toBeNull();
        expect(location.pathname).toBe(`/app/tabs/${home}`);
        expect(currentApi.getTablesState).toHaveBeenCalledTimes(floorReads);
        await signIn(el);
        expect(shell(el)!.activeScreen).toBe(home);
      });
    });

    // Till only: the phone layout the handheld cases above use has no counter tab or sale cards, so
    // nothing on it fills the basket.
    it("leaves a logged-out till's basket in place after new-sale, for the next sign-in", async () => {
      const { el } = await mountApp({
        parkOrder: vi.fn().mockRejectedValue({ code: "service_zone.closed" }),
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await el.updateComplete;
      emit(c, "logout");
      await flush(el);
      expect(c.store.lines).toHaveLength(1);
      emit(lock(el)!, "new-sale");
      await flush(el);
      expect(lock(el)).not.toBeNull();
      expect(c.store.lines).toHaveLength(1);
      await toCounter(el);
      expect(counter(el)!.store.lines).toHaveLength(1);
    });
  });

  // ── Device front door ───────────────────────────────────────────────────────
  // One boot decision: dev + no adopted tab device → the chooser; dev + an adopted device refused
  // `device.unauthorized` → forgotten, then the chooser (the join screen if the device list fails);
  // not enrolled (401, not dev) → the join screen; enrolled `kds` → the kiosk shell (the kds-boot test
  // above); enrolled other → the login (lock) screen. The default stub is an enrolled `till` (→ login);
  // these tests override it.

  it("a NOT-enrolled browser (401 identity probe, not dev) shows the join screen", async () => {
    // getDevDevices rejects (not dev) and getDeviceIdentity 401s — the fresh production-browser case.
    const { el } = await mountApp({
      getDeviceIdentity: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
    });
    await flush(el);
    expect(enrolScreen(el)).not.toBeNull();
    expect(lock(el)).toBeNull();
    expect((el as unknown as { frontDoor?: string }).frontDoor).toBe("enrol");
    expect(alertShown(el)).toBeNull();
    const opened = enrolScreen(el);
    const router = new ServerRouter({
      origin: BOX,
      fetchImpl: probeFetch(),
      storage: memoryStorage(),
    });
    el.router = router;
    await router.probeNow();
    await flush(el);
    expect(enrolScreen(el)).toBe(opened);
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        "wt-banner[data-server-notice]",
      )?.message,
    ).toBe(t("server.none_answering"));
  });

  it.each(["edited", "reverted", "submitted"] as const)(
    "applies native leave protection to %s enrolment input",
    async (state) => {
      const { el } = await mountApp({
        getDeviceIdentity: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
      });
      await flush(el);
      const screen = enrolScreen(el)!;
      const field =
        screen.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[data-name]")!;
      field.dispatchEvent(
        new CustomEvent("wt-change", {
          detail: { value: "Counter edited" },
          bubbles: true,
          composed: true,
        }),
      );
      if (state === "reverted")
        field.dispatchEvent(
          new CustomEvent("wt-change", {
            detail: { value: "" },
            bubbles: true,
            composed: true,
          }),
        );
      await (screen as HTMLElementTagNameMap["till-enrol-screen"]).updateComplete;
      if (state === "submitted") {
        screen.shadowRoot!.querySelector<HTMLElement>("[data-submit]")!.click();
        await expect
          .poll(() => screen.shadowRoot!.querySelector("[data-number]")?.textContent?.trim())
          .toBe("47");
      }
      expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
      const unload = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(unload);
      expect(unload.defaultPrevented).toBe(state === "edited");
      expect(currentApi.join).toHaveBeenCalledTimes(state === "submitted" ? 1 : 0);
      if (state === "submitted") expect(currentApi.join).toHaveBeenCalledWith("Counter edited");
      else expect(field.value).toBe(state === "edited" ? "Counter edited" : "");
      expect(enrolScreen(el)).toBe(screen);
    },
  );

  it("a server switch rebuilds enrolment and protects a new device name", async () => {
    const router = new ServerRouter({
      origin: BOX,
      fetchImpl: probeFetch(),
      storage: memoryStorage(),
    });
    setCurrentApi(
      stubApi({
        getDeviceIdentity: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
      }),
    );
    const { el } = await mountWidget<TillApp>("till-app", { api: currentApi, router });
    await flush(el);
    const before = enrolScreen(el)!;
    expect(before).not.toBeNull();
    const name =
      before.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[data-name]")!;
    emit(name, "wt-change", { value: "Old server name" });
    router.dispatchEvent(new CustomEvent("server-changed", { detail: { from: BOX, to: CLOUD } }));
    await expect.poll(() => enrolScreen(el)).not.toBe(before);
    await expect.poll(() => enrolScreen(el)).not.toBeNull();
    const after = enrolScreen(el)!;
    await (after as HTMLElementTagNameMap["till-enrol-screen"]).updateComplete;
    const next = after.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[data-name]")!;
    expect(next.value).toBe("");
    emit(next, "wt-change", { value: "New server name" });
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(currentApi.join).not.toHaveBeenCalled();
  });

  it("a NON-401 identity-probe failure (transient) stays on the LOGIN screen, never the enrol front door", async () => {
    // A temporary failure must not send an enrolled till back through device approval.
    const { el } = await mountApp({
      getDeviceIdentity: vi.fn().mockRejectedValue(new Error("network")), // no `code` → not a 401
    });
    await flush(el);
    expect(lock(el)).not.toBeNull();
    expect(enrolScreen(el)).toBeNull();
    expect((el as unknown as { frontDoor?: string }).frontDoor).toBeUndefined();
    expect(alertShown(el)).toBeNull();
  });

  it("boots an ENROLLED till device onto the login screen and lands on the counter after login", async () => {
    const { el } = await mountApp();
    await flush(el);
    expect(enrolScreen(el)).toBeNull();
    expect(chooser(el)).toBeNull();
    expect(lock(el)).not.toBeNull();
    expect(station(el)).toBeNull();
    expect((el as unknown as { handheldMode: boolean }).handheldMode).toBe(false);
    expect((el as unknown as { deviceMode: boolean }).deviceMode).toBe(false);
    expect(currentApi.getDeviceStationScreen).not.toHaveBeenCalled();
    expect(lock(el)!.deviceName).toBe("Till 1");
    expect(lock(el)!.deviceId).toBe("till-dev");
    emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    expect(counter(el)).not.toBeNull();
    expect(counter(el)!.shadowRoot!.querySelector("till-counter-floor")).not.toBeNull();
  });

  it.each([{ status: 503 }, new TypeError("Network unavailable")])(
    "keeps a paired till usable when the optional chooser probe fails: %j",
    async (error) => {
      const { el } = await mountApp({ getDevDevices: vi.fn().mockRejectedValue(error) });
      await flush(el);
      expect(lock(el)?.deviceId).toBe("till-dev");
      expect(lock(el)?.shadowRoot!.querySelector("[data-switch-device]")).toBeNull();
      expect(chooser(el)).toBeNull();
      expect(alertShown(el)).toBeNull();
    },
  );

  it("shows the device list for an unpaired development tab", async () => {
    const list: DevDeviceList = { devices: [] };
    const getDeviceIdentity = vi.fn().mockRejectedValue({ code: "device.unauthorized" });
    const { el } = await mountApp({
      getDevDevices: vi.fn().mockResolvedValue(list),
      getDeviceIdentity,
    });
    await flush(el);
    expect(chooser(el)).not.toBeNull();
    expect(lock(el)).toBeNull();
    expect((el as unknown as { frontDoor?: string }).frontDoor).toBe("chooser");
    expect(getDeviceIdentity).toHaveBeenCalledOnce();
    expect(chooser(el)!.list).toEqual(list);
    const opened = chooser(el);
    const router = new ServerRouter({
      origin: BOX,
      fetchImpl: probeFetch(),
      storage: memoryStorage(),
    });
    el.router = router;
    await router.probeNow();
    await flush(el);
    expect(chooser(el)).toBe(opened);
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        "wt-banner[data-server-notice]",
      )?.message,
    ).toBe(t("server.none_answering"));
  });

  it("keeps / while the dev chooser is open instead of exposing a post-login tab route", async () => {
    history.replaceState(null, "", "/");
    const { el } = await mountApp({
      getDevDevices: vi.fn().mockResolvedValue({ devices: [] }),
      getDeviceIdentity: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
    });
    await flush(el);
    expect(chooser(el)).not.toBeNull();
    expect(location.pathname).toBe("/");
  });

  it.each(["demo", "prepare"] as const)(
    "keeps a paired %s device and offers an explicit chooser",
    async (onboardingIntent) => {
      const { el } = await mountApp({
        getTill: vi.fn().mockResolvedValue({ ...till, onboardingIntent }),
        getDevDevices: vi.fn().mockResolvedValue({ devices: [] }),
      });
      await flush(el);
      expect(chooser(el)).toBeNull();
      expect(lock(el)?.deviceId).toBe("till-dev");
      expect(lock(el)?.shadowRoot!.querySelector("[data-switch-device]")).not.toBeNull();
      emit(lock(el)!, "switch-device");
      await flush(el);
      expect(chooser(el)).not.toBeNull();
    },
  );

  it("skips the chooser when this tab has already adopted a device (probes identity with its header)", async () => {
    // A dev tab that adopted a device (sessionStorage id set) boots AS that device — its identity probe
    // (carrying the x-waitron-dev-device header) decides the shell, and the dev list is never read.
    sessionStorage.setItem(DEV_DEVICE_STORAGE_KEY, "adopted-1");
    try {
      const getDevDevices = vi.fn().mockResolvedValue({ devices: [] });
      const { el } = await mountApp({
        getDevDevices,
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "adopted-1",
          name: "Till 2",
          formFactor: "pos",
        }),
      });
      await flush(el);
      expect(chooser(el)).toBeNull();
      expect(lock(el)).not.toBeNull();
      expect(getDevDevices).not.toHaveBeenCalled();
    } finally {
      sessionStorage.removeItem(DEV_DEVICE_STORAGE_KEY);
    }
  });

  it("forgets a remembered dev device the server no longer knows and shows the chooser", async () => {
    sessionStorage.setItem(DEV_DEVICE_STORAGE_KEY, "deleted-by-reset");
    try {
      const list: DevDeviceList = { devices: [] };
      const { el } = await mountApp({
        getDevDevices: vi.fn().mockResolvedValue(list),
        getDeviceIdentity: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
      });
      await flush(el);
      expect(sessionStorage.getItem(DEV_DEVICE_STORAGE_KEY)).toBeNull();
      expect(chooser(el)).not.toBeNull();
      expect(chooser(el)!.list).toEqual(list);
      expect(enrolScreen(el)).toBeNull();
      expect((el as unknown as { frontDoor?: string }).frontDoor).toBe("chooser");
    } finally {
      sessionStorage.removeItem(DEV_DEVICE_STORAGE_KEY);
    }
  });

  it("reports a failed device list after forgetting a stale selected device", async () => {
    sessionStorage.setItem(DEV_DEVICE_STORAGE_KEY, "deleted-by-reset");
    try {
      const { el } = await mountApp({
        getDevDevices: vi.fn().mockRejectedValue({ code: "connection.failed" }),
        getDeviceIdentity: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
      });
      await flush(el);
      expect(sessionStorage.getItem(DEV_DEVICE_STORAGE_KEY)).toBeNull();
      expect(chooser(el)).toBeNull();
      expect(enrolScreen(el)).toBeNull();
      expect(appText(el)).toContain(t("boot.error"));
    } finally {
      sessionStorage.removeItem(DEV_DEVICE_STORAGE_KEY);
    }
  });

  it("keeps the join screen when the chooser is unavailable, even with a remembered id", async () => {
    sessionStorage.setItem(DEV_DEVICE_STORAGE_KEY, "deleted-by-reset");
    try {
      const { el } = await mountApp({
        getDevDevices: vi.fn().mockRejectedValue({ code: "server.not_found", status: 404 }),
        getDeviceIdentity: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
      });
      await flush(el);
      expect(chooser(el)).toBeNull();
      expect(enrolScreen(el)).not.toBeNull();
      expect((el as unknown as { frontDoor?: string }).frontDoor).toBe("enrol");
      expect(sessionStorage.getItem(DEV_DEVICE_STORAGE_KEY)).toBeNull();
    } finally {
      sessionStorage.removeItem(DEV_DEVICE_STORAGE_KEY);
    }
  });

  it("keeps a remembered dev device when its identity read fails for another reason", async () => {
    sessionStorage.setItem(DEV_DEVICE_STORAGE_KEY, "adopted-1");
    try {
      const getDevDevices = vi.fn().mockResolvedValue({ devices: [] });
      const { el } = await mountApp({
        getDevDevices,
        getDeviceIdentity: vi.fn().mockRejectedValue({ code: "connection.failed" }),
      });
      await flush(el);
      expect(sessionStorage.getItem(DEV_DEVICE_STORAGE_KEY)).toBe("adopted-1");
      expect(chooser(el)).toBeNull();
      expect(lock(el)).not.toBeNull();
      expect(enrolScreen(el)).toBeNull();
      expect((el as unknown as { frontDoor?: string }).frontDoor).toBeUndefined();
      expect(getDevDevices).not.toHaveBeenCalled();
    } finally {
      sessionStorage.removeItem(DEV_DEVICE_STORAGE_KEY);
    }
  });

  it("the login screen offers a Choose another device link that clears the tab device and returns to the chooser", async () => {
    sessionStorage.setItem(DEV_DEVICE_STORAGE_KEY, "adopted-1");
    try {
      const { el } = await mountApp({
        getDevDevices: vi.fn().mockResolvedValue({ devices: [] }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "adopted-1",
          name: "Till 2",
          formFactor: "pos",
        }),
      });
      await flush(el);
      expect(lock(el)).not.toBeNull();
      expect(lock(el)!.canChooseDevice).toBe(true);
      emit(lock(el)!, "switch-device");
      await flush(el);
      expect(sessionStorage.getItem(DEV_DEVICE_STORAGE_KEY)).toBeNull();
      expect(chooser(el)).not.toBeNull();
    } finally {
      sessionStorage.removeItem(DEV_DEVICE_STORAGE_KEY);
    }
  });

  it("the login screen offers no device choice when the chooser is unavailable", async () => {
    const { el } = await mountApp();
    await flush(el);
    expect(lock(el)).not.toBeNull();
    expect(lock(el)!.canChooseDevice).toBe(false);
  });

  it("a fresh browser enrols through the front door and re-boots into the login shell", async () => {
    // 401 first (fresh) → enrol screen; its `enrolled` event re-boots; the second identity probe now
    // resolves an enrolled till → the login screen. Proof of a real re-boot: two identity probes.
    const { el } = await mountApp({
      getDeviceIdentity: vi
        .fn()
        .mockRejectedValueOnce({ code: "device.unauthorized" })
        .mockResolvedValue({ deviceId: "d1", name: "Till 9", formFactor: "pos" }),
    });
    await flush(el);
    expect(enrolScreen(el)).not.toBeNull();
    emit(enrolScreen(el)!, "enrolled", { deviceId: "d1" });
    await flush(el);
    expect(enrolScreen(el)).toBeNull();
    expect(lock(el)).not.toBeNull();
    expect(lock(el)!.deviceId).toBe("d1");
    expect(currentApi.getDeviceIdentity).toHaveBeenCalledTimes(2);
  });

  it("a fresh KDS enrols through the front door and re-boots into the kiosk shell", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: kdsFormFactor, capabilities: [] }),
      getDeviceIdentity: vi
        .fn()
        .mockRejectedValueOnce({ code: "device.unauthorized" })
        .mockResolvedValue({
          deviceId: "dev-1",
          name: "Pass",
          formFactor: "kds",
          kitchenScreens: [stationScreen],
        }),
      getDeviceStationScreen: vi.fn().mockResolvedValue({
        stations: [
          {
            name: "Kitchen",
            available: true,
            today: {
              open: true,
              isDefault: false,
              byHand: null,
              sendsTo: null,
              why: "open" as const,
            },
            id: "st-dev",
            queue: [],
            notices: [],
          },
        ],
      }),
    });
    await flush(el);
    expect(enrolScreen(el)).not.toBeNull();
    emit(enrolScreen(el)!, "enrolled", { deviceId: "dev-1" });
    await flush(el);
    expect(enrolScreen(el)).toBeNull();
    expect(lock(el)).toBeNull();
    expect((el as unknown as { deviceMode: boolean }).deviceMode).toBe(true);
    const grid = el;
    expect(grid.shadowRoot!.querySelector("till-station-screen")).not.toBeNull();
    // Proof it RE-BOOTED rather than merely flipping a state: the identity probe ran a second time.
    expect(currentApi.getDeviceIdentity).toHaveBeenCalledTimes(2);
  });

  it("a revoked KDS (device-unauthorized mid-session) re-boots into the two-step enrol front door", async () => {
    // Cold boot resolves an enrolled kds → kiosk shell. Then its device-station probe 401s (cookie
    // revoked/expired) and the station screen emits `device-unauthorized`; the app re-boots and the
    // identity probe now 401s too, so the unified front door routes it to the two-step enrol screen.
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: kdsFormFactor, capabilities: [] }),
      getDeviceIdentity: vi
        .fn()
        .mockResolvedValueOnce({
          deviceId: "dev-1",
          formFactor: "kds",
          kitchenScreens: [stationScreen],
        })
        .mockRejectedValue({ code: "device.unauthorized" }),
      getDeviceStationScreen: vi.fn().mockResolvedValue({
        stations: [
          {
            name: "Kitchen",
            available: true,
            today: {
              open: true,
              isDefault: false,
              byHand: null,
              sendsTo: null,
              why: "open" as const,
            },
            id: "st-dev",
            queue: [],
            notices: [],
          },
        ],
      }),
    });
    await flush(el);
    expect((el as unknown as { deviceMode: boolean }).deviceMode).toBe(true);
    expect(station(el)).not.toBeNull();
    // The station screen's probe 401s mid-session → it emits device-unauthorized (bubbles to the app).
    emit(station(el)!, "device-unauthorized");
    await flush(el);
    expect(enrolScreen(el)).not.toBeNull();
    expect(station(el)).toBeNull();
    expect((el as unknown as { deviceMode: boolean }).deviceMode).toBe(false);
    expect(currentApi.getDeviceIdentity).toHaveBeenCalledTimes(2);
  });

  // Enrolment can run boot again on the same element, so the old device mode must be reset.
  it("a re-boot resolving handheld after a prior kds device-mode state ends in handheld mode on login", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: kdsFormFactor, capabilities: [] }),
      getDeviceIdentity: vi
        .fn()
        .mockResolvedValueOnce({
          deviceId: "dev-1",
          formFactor: "kds",
          kitchenScreens: [stationScreen],
        })
        .mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
      getDeviceStationScreen: vi.fn().mockResolvedValue({
        stations: [
          {
            name: "Kitchen",
            available: true,
            today: {
              open: true,
              isDefault: false,
              byHand: null,
              sendsTo: null,
              why: "open" as const,
            },
            id: "st-dev",
            queue: [],
            notices: [],
          },
        ],
      }),
      smallScreen: true,
    });
    await flush(el);
    expect((el as unknown as { deviceMode: boolean }).deviceMode).toBe(true);
    expect(lock(el)).toBeNull();
    // Re-boot via the enrolled event (it bubbles to the app's handler); identity now resolves handheld.
    emit(shell(el)!, "enrolled");
    await flush(el);
    expect(lock(el)).not.toBeNull();
    expect(station(el)).toBeNull();
    expect((el as unknown as { handheldMode: boolean }).handheldMode).toBe(true);
    expect((el as unknown as { deviceMode: boolean }).deviceMode).toBe(false);
  });

  it("a re-boot resolving NO device after a prior handheld boot lands on the enrol screen (both modes cleared)", async () => {
    const { el } = await mountApp({
      getDeviceIdentity: vi
        .fn()
        .mockResolvedValueOnce({ deviceId: "d1", formFactor: "pos" })
        .mockRejectedValue({ code: "device.unauthorized" }),
      smallScreen: true,
    });
    await flush(el);
    expect((el as unknown as { handheldMode: boolean }).handheldMode).toBe(true);
    emit(lock(el)!, "enrolled");
    await flush(el);
    expect(enrolScreen(el)).not.toBeNull();
    expect((el as unknown as { handheldMode: boolean }).handheldMode).toBe(false);
    expect((el as unknown as { deviceMode: boolean }).deviceMode).toBe(false);
  });

  it("confirm-payment: records the sale with the mapped lines and tender, then shows the document choices", async () => {
    const getFiledTicket = vi.fn();
    const { el } = await mountApp({ getFiledTicket });
    const c = await toCounter(el);
    const store = c.store;
    store.addProduct(coffee, "2");
    await el.updateComplete;
    const workingOrderId = store.id; // the walk-up's STABLE client-minted id — the pay-idempotency key

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    expect(currentApi.recordSale).toHaveBeenCalledWith(
      [{ makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "2" }],
      { method: "cash", amount: "5" },
      // The workingOrderId sent is the store's stable id, NOT a fresh uuid, so a lost-response re-tap
      // replays and a retrieved order settles under its own id.
      workingOrderId,
      undefined,
      undefined,
      undefined,
      undefined,
      null,
      "eat_in",
      null,
      undefined,
      undefined,
    );
    // A FRESH walk-up (never persisted) is filed straight from its lines — no pre-pay re-lock. Only a
    // RETRIEVED/parked basket is synced first; syncing a walk-up here
    // would try to update a working order the server has never seen.
    expect(currentApi.updateWorkingOrder).not.toHaveBeenCalled();
    const view = ticket(el)!;
    expect(view).not.toBeNull();
    expect(view.result).toBe(saleResult);
    expect(view.localName).toBe("till-settlement-document-dialog");
    expect(getFiledTicket).not.toHaveBeenCalled();
  });

  it("opens customer details before a walk-up full invoice choice can pay", async () => {
    const { el } = await mountApp(fullInvoicesOn());
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await flush(el);

    await chooseCounterInvoice(c);
    await flush(el);

    expect(invoiceScreen(el)).not.toBeNull();
    expect(currentApi.recordSale).not.toHaveBeenCalled();
    expect(currentApi.pay).not.toHaveBeenCalled();
  });

  it("asks for a full-invoice recipient before charging a loaded bill over €3,000", async () => {
    const { el } = await mountApp(fullInvoicesOn());
    const c = await toCounter(el);
    c.store.loadFrom("large-bill", [{ product: coffee, quantity: "2001" }]);
    await flush(el);

    emit(c, "confirm-payment", { method: "cash", amount: "3001.50" });
    await flush(el);
    expect(currentApi.recordSale).not.toHaveBeenCalled();
    await fullInvoiceFromRefusal(el);

    expect(invoiceScreen(el)).not.toBeNull();
    expect(currentApi.recordSale).not.toHaveBeenCalled();

    emit(invoiceScreen(el)!, "invoice-recipient-confirm", {
      invoiceType: "F1",
      recipient: {
        taxId: "12345678Z",
        legalName: "Ana Smith",
        address: "1 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    await flush(el);
    emit(c, "confirm-payment", { method: "cash", amount: "3001.50" });
    await flush(el);
    expect(currentApi.recordSale).toHaveBeenCalledWith(
      [{ makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "2001" }],
      { method: "cash", amount: "3001.50" },
      "large-bill",
      undefined,
      {
        invoiceType: "F1",
        recipient: {
          taxId: "12345678Z",
          legalName: "Ana Smith",
          address: "1 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      },
      undefined,
      undefined,
      null,
      "eat_in",
      { taxId: "12345678Z" },
      undefined,
      undefined,
    );
  });

  it("asks for a full-invoice recipient before starting card payment on a loaded bill over €3,000", async () => {
    const { el } = await mountApp(fullInvoicesOn());
    const c = await toCounter(el);
    c.store.loadFrom("large-bill", [{ product: coffee, quantity: "2001" }]);
    await flush(el);

    emit(c, "collect-card", {});
    await flush(el);
    expect(currentApi.pay).not.toHaveBeenCalled();
    await fullInvoiceFromRefusal(el);

    expect(invoiceScreen(el)).not.toBeNull();
    expect(currentApi.pay).not.toHaveBeenCalled();
  });

  it.each([
    ["park-order", "parkOrder", "success"],
    ["park-order", "parkOrder", "refusal"],
    ["place-order", "retrieveWorkingOrder", "success"],
  ] as const)(
    "%s leaves the next order alone when %s answers late (%s)",
    async (action, method, outcome) => {
      const { el } = await mountApp({ zonePolicy: { serviceMode: "ticket_then_pay" } });
      const c = await toCounter(el);
      if (action === "place-order") {
        emit(c, "retrieve-order", { id: "wo-1" });
        await flush(el);
      }
      c.store.addProduct(coffee, "2");
      const read = vi.mocked(currentApi[method] as (id: never) => Promise<unknown>);
      const answer = await read.getMockImplementation()!("wo-1" as never);
      const late = deferred<unknown>();
      read.mockClear();
      read.mockReturnValueOnce(late.promise);
      emit(c, action, {});
      await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
      c.store.loadFrom("next", [{ product: coffee, quantity: "1" }], "Next order", 8);
      if (outcome === "success") late.resolve(answer);
      else {
        emit(shell(el)!, "logout");
        await flush(el);
        emit(lock(el)!, "logged-in", { personId: "p2", displayName: "Ben", permissions: [] });
        await flush(el);
        late.reject({ code: "sale.refused" });
      }
      await flush(el);
      await flush(el);
      expect(c.store.id).toBe("next");
      expect(c.store.lines.map((line) => line.quantity)).toEqual(["1"]);
      expect(currentApi.placeOrder).not.toHaveBeenCalled();
      expect(appRefusal(el)).toBeNull();
    },
  );

  it("Send on an order another till has paid opens its receipt and sends nothing", async () => {
    const { el } = await mountApp({
      zonePolicy: { serviceMode: "ticket_then_pay" },
      updateWorkingOrder: vi.fn().mockResolvedValue({ revision: 4, invoice: saleResult }),
    });
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    c.store.addProduct(coffee, "1");
    emit(c, "place-order");
    await vi.waitFor(() =>
      expect(
        el.shadowRoot!.querySelector("till-settlement-document-dialog")?.result.invoiceNumber,
      ).toBe(saleResult.invoiceNumber),
    );
    expect(currentApi.placeOrder).not.toHaveBeenCalled();
  });

  it.each([
    ["basket", "success"],
    ["basket", "refusal"],
    ["api", "success"],
    ["api", "refusal"],
  ] as const)("ignores a Place %s replacement's late %s", async (replacement, outcome) => {
    let accept!: () => void;
    let refuse!: (error: unknown) => void;
    const placeOrder = vi.fn(
      () =>
        new Promise<void>((resolve, reject) => {
          accept = resolve;
          refuse = reject;
        }),
    );
    const { el } = await mountApp({
      zonePolicy: { serviceMode: "ticket_then_pay" },
      getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
      placeOrder,
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await flush(el);
    const originalId = c.store.id;
    emit(c, "place-order");
    await flush(el);
    expect(placeOrder).toHaveBeenCalledExactlyOnceWith(originalId, null);

    if (replacement === "basket")
      c.store.loadFrom("replacement", [{ product: coffee, quantity: "1" }], "Next order", 8);
    else el.api = stubApi();
    await flush(el);
    const lines = structuredClone(c.store.lines);
    const id = c.store.id;
    const api = el.api;
    const waitingReads = vi.mocked(api.listCounterWaiting).mock.calls.length;
    const stationReads = vi.mocked(api.getStationQueue).mock.calls.length;
    if (outcome === "success") accept();
    else refuse({ code: "sale.refused" });
    await flush(el);

    expect(tenderPay(el).stage).toBe("order");
    expect(alertShown(el)?.textContent?.trim() ?? "").toBe("");
    expect(c.store.id).toBe(id);
    expect(c.store.lines).toEqual(lines);
    expect(api.listCounterWaiting).toHaveBeenCalledTimes(waitingReads);
    expect(api.getStationQueue).toHaveBeenCalledTimes(stationReads);
    expect(api.placeOrder).toHaveBeenCalledTimes(replacement === "api" ? 0 : 1);
  });

  it.each(["basket", "api"] as const)(
    "does not place after a %s replacement while the invoice choice waits",
    async (replacement) => {
      let accept!: (value: { revision: number }) => void;
      const setOrderInvoiceChoice = vi.fn(
        () =>
          new Promise<{ revision: number }>((resolve) => {
            accept = resolve;
          }),
      );
      const { el } = await mountApp({
        ...fullInvoicesOn(),
        zonePolicy: { serviceMode: "ticket_then_pay" },
        setOrderInvoiceChoice,
      });
      const c = await toCounter(el);
      c.store.addProduct(coffee, "2");
      await flush(el);
      emit(c, "choose-invoice");
      await flush(el);
      emit(invoiceScreen(el)!, "invoice-recipient-confirm", {
        invoiceType: "F1",
        recipient: {
          taxId: "12345678Z",
          legalName: "Ana Smith",
          address: "1 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      });
      await flush(el);
      const originalApi = el.api;
      emit(c, "place-order");
      await flush(el);
      expect(setOrderInvoiceChoice).toHaveBeenCalledOnce();
      expect(originalApi.placeOrder).not.toHaveBeenCalled();
      if (replacement === "basket")
        c.store.loadFrom("next-basket", [{ product: coffee, quantity: "1" }], "Next order", 8);
      else el.api = stubApi();
      await flush(el);
      const id = c.store.id;
      const revision = c.store.revision;
      const lines = structuredClone(c.store.lines);
      accept({ revision: 9 });
      await flush(el);
      expect(originalApi.placeOrder).not.toHaveBeenCalled();
      expect(el.api.placeOrder).not.toHaveBeenCalled();
      expect(c.store.id).toBe(id);
      expect(c.store.revision).toBe(revision);
      expect(c.store.lines).toEqual(lines);
      expect(tenderPay(el).stage).toBe("order");
    },
  );

  it("places a loaded bill over €3,000 without a recipient prompt despite retired timing metadata", async () => {
    const { el } = await mountApp({
      zonePolicy: { serviceMode: "invoice_first" },
      getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "invoice_first" }),
    });
    const c = await toCounter(el);
    c.store.loadFrom("large-bill", [{ product: coffee, quantity: "2001" }]);
    await flush(el);

    emit(c, "place-order");
    await flush(el);

    expect(invoiceScreen(el)).toBeNull();
    expect(currentApi.placeOrder).toHaveBeenCalledWith("large-bill", null);
    expect(c.store.lines).toHaveLength(0);
    expect(ticket(el)).toBeNull();
    expect(currentApi.recordSale).not.toHaveBeenCalled();
    expect(currentApi.pay).not.toHaveBeenCalled();
  });

  it("saves a chosen full-invoice recipient before placing and paying by reader", async () => {
    const placeOrder = vi.fn().mockResolvedValue(placedResult);
    const pay = vi.fn().mockResolvedValue({ outcome: "captured", ticket: saleResult });
    const { el } = await mountApp({
      ...fullInvoicesOn(),
      zonePolicy: { serviceMode: "ticket_then_pay" },
      placeOrder,
      pay,
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await flush(el);
    const id = c.store.id;
    const recipient = {
      taxId: "12345678Z",
      legalName: "Ana Smith",
      address: "1 Main Street, 28013 Madrid, Madrid",
      countryCode: "ES" as const,
    };

    emit(c, "choose-invoice");
    await flush(el);
    emit(invoiceScreen(el)!, "invoice-recipient-confirm", {
      invoiceType: "F1",
      recipient,
    });
    await flush(el);
    await sendCounterAndReopen(el, { invoiceType: "F1", recipient });
    await flush(el);

    expect(currentApi.setOrderInvoiceChoice).toHaveBeenCalledWith(id, {
      expectedEdit: null,
      revision: 0,
      invoiceType: "F1",
      recipient,
    });
    expect(placeOrder).toHaveBeenCalledWith(id, null);
    expect(vi.mocked(currentApi.setOrderInvoiceChoice).mock.invocationCallOrder[0]).toBeLessThan(
      placeOrder.mock.invocationCallOrder[0]!,
    );
    emit(c, "collect-card", {});
    await flush(el);
    expect(pay).toHaveBeenCalledExactlyOnceWith({
      id,
      lines: [],
      dining: "eat_in",
      expectedEdit: null,
      shownInvoice: { taxId: "12345678Z" },
    });
  });

  it("keeps charging the box's total once placing saves only the invoice choice of a retrieved order", async () => {
    const setOrderInvoiceChoice = vi.fn().mockResolvedValue({ revision: 4 });
    const { el } = await mountApp({
      ...fullInvoicesOn(),
      zonePolicy: { serviceMode: "ticket_then_pay" },
      setOrderInvoiceChoice,
      retrieveWorkingOrder: vi.fn(async (id: string) => ({
        zoneId: null,
        kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 3 },
        id,
        orderNumber: 5,
        label: null,
        revision: 3,
        // Two coffees add up to 3.00; the box's figure is 2.70.
        total: "2.70",
        discounts: [],
        lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
      })),
    });
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    expect(tenderPay(el).store.total).toBe("2.70");

    emit(c, "choose-invoice");
    await flush(el);
    emit(invoiceScreen(el)!, "invoice-recipient-confirm", {
      invoiceType: "F1",
      recipient: {
        taxId: "12345678Z",
        legalName: "Ana Smith",
        address: "1 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    await flush(el);
    let atSend;
    vi.mocked(currentApi.placeOrder).mockImplementationOnce(async () => {
      atSend = { revision: c.store.revision, total: c.store.total };
      return placedResult;
    });
    await sendCounterAndReopen(el, { revision: 4, total: "2.70" });
    expect(atSend).toEqual({ revision: 4, total: "2.70" });
    await flush(el);

    expect(setOrderInvoiceChoice).toHaveBeenCalledWith(
      "wo-1",
      expect.objectContaining({ revision: 3 }),
    );
    expect(currentApi.placeOrder).toHaveBeenCalledWith("wo-1", null);
    expect(tenderPay(el).stage).toBe("collect");
    expect(c.store.revision).toBe(4);
    expect(tenderPay(el).store.total).toBe("2.70");
  });

  it("keeps a placed bill open when the reader would ignore an unsaved full-invoice choice", async () => {
    const pay = vi.fn().mockResolvedValue({ outcome: "captured", ticket: saleResult });
    const { el } = await mountApp({ ...fullInvoicesOn(), pay });
    const c = await toCounter(el);
    c.store.loadFrom("large-bill", [{ product: coffee, quantity: "2001" }]);
    await flush(el);
    await sendCounterAndReopen(el, {
      total: "3001.50",
      lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2001.000" }],
    });
    await flush(el);
    expect(tenderPay(el).stage).toBe("collect");

    emit(c, "collect-card", {});
    await flush(el);
    await fullInvoiceFromRefusal(el);
    emit(invoiceScreen(el)!, "invoice-recipient-confirm", {
      invoiceType: "F1",
      recipient: {
        taxId: "12345678Z",
        legalName: "Ana Smith",
        address: "1 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    await flush(el);
    emit(c, "collect-card", {});
    await flush(el);

    expect(pay).not.toHaveBeenCalled();
    expect(alertShown(el)?.textContent).toContain(codeMessage("sale.full_invoice_unavailable"));
    expect(ticket(el)).toBeNull();
  });

  it("offers A4 on the device's invoice printer at the counter and stages the chosen A4 before placing", async () => {
    const placeOrder = vi.fn().mockResolvedValue(placedResult);
    const officePrinter = {
      id: "pp-office",
      name: "Office HP",
      kind: "a4" as const,
      own: "invoice" as const,
    };
    const getInvoiceDeliveryOptions = vi.fn().mockResolvedValue({ printers: [officePrinter] });
    const { el } = await mountApp({
      ...fullInvoicesOn(),
      zonePolicy: { serviceMode: "ticket_then_pay" },
      placeOrder,
      getInvoiceDeliveryOptions,
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await flush(el);
    const id = c.store.id;
    const recipient = {
      taxId: "12345678Z",
      legalName: "Ana Smith",
      address: "1 Main Street, 28013 Madrid, Madrid",
      countryCode: "ES" as const,
    };

    emit(c, "choose-invoice");
    await flush(el);
    const dialog = invoiceScreen(el)!;
    expect(getInvoiceDeliveryOptions).toHaveBeenCalledOnce();
    expect(dialog.deliveryOptions).toEqual({ printers: [officePrinter] });
    expect(dialog.savedDelivery).toBeUndefined();
    emit(dialog, "invoice-recipient-confirm", {
      invoiceType: "F1",
      recipient,
      delivery: { medium: "a4", pagePrinterId: "pp-office" },
    });
    await flush(el);
    emit(c, "place-order");
    await flush(el);

    expect(currentApi.setOrderInvoiceChoice).toHaveBeenCalledWith(id, {
      expectedEdit: null,
      revision: 0,
      invoiceType: "F1",
      recipient,
      delivery: { medium: "a4", pagePrinterId: "pp-office" },
    });
  });

  it("keeps the counter's chosen A4 when Full invoice is chosen again and the options read fails", async () => {
    const placeOrder = vi.fn().mockResolvedValue(placedResult);
    const getInvoiceDeliveryOptions = vi
      .fn()
      .mockResolvedValueOnce({
        printers: [{ id: "pp-office", name: "Office HP", kind: "a4", own: "invoice" }],
      })
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { el } = await mountApp({
      ...fullInvoicesOn(),
      zonePolicy: { serviceMode: "ticket_then_pay" },
      placeOrder,
      getInvoiceDeliveryOptions,
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await flush(el);
    const id = c.store.id;
    const recipient = {
      taxId: "12345678Z",
      legalName: "Ana Smith",
      address: "1 Main Street, 28013 Madrid, Madrid",
      countryCode: "ES" as const,
    };
    emit(c, "choose-invoice");
    await flush(el);
    emit(invoiceScreen(el)!, "invoice-recipient-confirm", {
      invoiceType: "F1",
      recipient,
      delivery: { medium: "a4", pagePrinterId: "pp-office" },
    });
    await flush(el);
    emit(c, "choose-invoice");
    await flush(el);
    const form = invoiceScreen(el)!;
    expect(form.savedDelivery).toEqual({ medium: "a4", pagePrinterId: "pp-office" });
    for (const [name, value] of [
      ["taxId", "12345678Z"],
      ["legalName", "Ana Smith Jones"],
      ["address", "1 Main Street"],
      ["postalCode", "28013"],
      ["locality", "Madrid"],
      ["province", "Madrid"],
    ]) {
      const input = form
        .shadowRoot!.querySelector(`:is(wt-input,wt-address-lookup)[name=${name}]`)!
        .shadowRoot!.querySelector<HTMLInputElement>("input")!;
      input.value = value!;
      input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      await form.updateComplete;
    }
    form.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
    await flush(el);
    emit(c, "place-order");
    await flush(el);
    expect(currentApi.setOrderInvoiceChoice).toHaveBeenCalledWith(id, {
      expectedEdit: null,
      revision: 0,
      invoiceType: "F1",
      recipient: { ...recipient, legalName: "Ana Smith Jones" },
      delivery: { medium: "a4", pagePrinterId: "pp-office" },
    });
  });

  it("holds Pay on a bill over the limit while the options are read, releases it at the limit, and ignores a late answer", async () => {
    let answer!: (value: unknown) => void;
    const getInvoiceDeliveryOptions = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({
        ...till,
        fullInvoices: true,
        cardProvider: "simulator",
        capabilities: ["print-receipt", "integrated-card-payment"],
      }),
      getInvoiceDeliveryOptions,
    });
    const c = await toCounter(el);
    c.store.loadFrom("large-bill", [{ product: coffee, quantity: "2001" }]);
    await flush(el);
    const pay = () =>
      tenderPay(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "[data-counter-pay], .pay-card",
      )!;
    expect(pay().disabled).toBe(false);
    pay().click();
    await flush(el);
    expect(currentApi.pay).not.toHaveBeenCalled();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      refusalFullInvoice(el)!.click();
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      await tenderPay(el).updateComplete;
      expect(pay().disabled).toBe(true);
      await vi.advanceTimersByTimeAsync(5_000);
      await el.updateComplete;
    } finally {
      vi.useRealTimers();
    }
    await flush(el);
    const dialog = invoiceScreen(el)!;
    expect(dialog.deliveryOptions).toBeNull();
    expect(pay().disabled).toBe(false);
    answer({ printers: [{ id: "pp-office", name: "Office HP", kind: "a4", own: "invoice" }] });
    await flush(el);
    expect(invoiceScreen(el)).toBe(dialog);
    expect(dialog.deliveryOptions).toBeNull();
    expect(currentApi.pay).not.toHaveBeenCalled();
  });

  it("holds the counter's Full invoice quiet while the delivery options are read", async () => {
    let answer!: (value: unknown) => void;
    const getInvoiceDeliveryOptions = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { el } = await mountApp({ ...fullInvoicesOn(), getInvoiceDeliveryOptions });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await flush(el);
    const button = () => counterInvoiceAction(c)!;
    expect(button().disabled).toBe(false);
    await chooseCounterInvoice(c);
    await flush(el);
    expect(button().disabled).toBe(true);
    answer({ printers: [] });
    await flush(el);
    expect(invoiceScreen(el)).not.toBeNull();
    expect(button().disabled).toBe(false);
  });

  it("opens the counter's full invoice screen on the latest ask's options when an earlier read answers last", async () => {
    const officePrinter = {
      id: "pp-office",
      name: "Office HP",
      kind: "a4" as const,
      own: "invoice" as const,
    };
    const answers: ((value: unknown) => void)[] = [];
    const getInvoiceDeliveryOptions = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          answers.push(resolve);
        }),
    );
    const { el } = await mountApp({ ...fullInvoicesOn(), getInvoiceDeliveryOptions });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await flush(el);
    emit(c, "choose-invoice");
    await flush(el);
    emit(c, "choose-invoice");
    await flush(el);
    expect(answers).toHaveLength(2);
    answers[1]!({ printers: [officePrinter] });
    await flush(el);
    const dialog = invoiceScreen(el)!;
    expect(dialog.deliveryOptions).toEqual({ printers: [officePrinter] });
    answers[0]!({ printers: [] });
    await flush(el);
    expect(invoiceScreen(el)).toBe(dialog);
    expect(dialog.deliveryOptions).toEqual({ printers: [officePrinter] });
  });

  it("does not open the counter's full invoice screen when the operator signed out while its options were read", async () => {
    let answer!: (value: unknown) => void;
    const getInvoiceDeliveryOptions = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { el } = await mountApp({ ...fullInvoicesOn(), getInvoiceDeliveryOptions });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await flush(el);
    emit(c, "choose-invoice");
    await flush(el);
    expect(invoiceScreen(el)).toBeNull();
    emit(c, "logout");
    await flush(el);
    answer({ printers: [] });
    await flush(el);
    expect(invoiceScreen(el)).toBeNull();
  });

  it("sends the chosen Spanish recipient with the first walk-up cash sale", async () => {
    const { el } = await mountApp(fullInvoicesOn());
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await flush(el);
    const id = c.store.id;

    await chooseCounterInvoice(c);
    await flush(el);
    const dialog = invoiceScreen(el)!;
    for (const [name, value] of [
      ["taxId", "12345678Z"],
      ["legalName", "Ana Smith"],
      ["address", "1 Main Street"],
      ["postalCode", "28013"],
      ["locality", "Madrid"],
      ["province", "Madrid"],
    ]) {
      const input = dialog
        .shadowRoot!.querySelector(`:is(wt-input,wt-address-lookup)[name=${name}]`)!
        .shadowRoot!.querySelector<HTMLInputElement>("input")!;
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      await dialog.updateComplete;
    }
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
    await flush(el);

    expect(invoiceScreen(el)).toBeNull();
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    expect(currentApi.recordSale).toHaveBeenCalledWith(
      [{ makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "2" }],
      { method: "cash", amount: "5" },
      id,
      undefined,
      {
        invoiceType: "F1",
        recipient: {
          taxId: "12345678Z",
          legalName: "Ana Smith",
          address: "1 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      },
      undefined,
      undefined,
      null,
      "eat_in",
      { taxId: "12345678Z" },
      undefined,
      undefined,
    );
  });

  it("keeps the chosen full-invoice recipient for a card retry after a decline", async () => {
    const pay = vi
      .fn()
      .mockResolvedValueOnce({ outcome: "declined" })
      .mockResolvedValueOnce({ outcome: "captured", ticket: saleResult });
    const { el } = await mountApp({ ...fullInvoicesOn(), pay });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await flush(el);
    const id = c.store.id;
    const recipient = {
      taxId: "12345678Z",
      legalName: "Ana Smith",
      address: "1 Main Street, 28013 Madrid, Madrid",
      countryCode: "ES",
    };

    emit(c, "choose-invoice");
    await flush(el);
    emit(invoiceScreen(el)!, "invoice-recipient-confirm", {
      invoiceType: "F1",
      recipient,
    });
    await flush(el);

    emit(c, "collect-card", {});
    await flush(el);
    expect(ticket(el)).toBeNull();
    emit(c, "collect-card", {});
    await flush(el);

    expect(pay).toHaveBeenCalledTimes(2);
    expect(pay).toHaveBeenNthCalledWith(1, {
      dining: "eat_in",
      expectedEdit: null,
      id,
      lines: [{ makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "2" }],
      invoiceType: "F1",
      recipient,
      shownInvoice: { taxId: "12345678Z" },
    });
    expect(pay).toHaveBeenNthCalledWith(2, {
      dining: "eat_in",
      expectedEdit: null,
      id,
      lines: [{ makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "2" }],
      invoiceType: "F1",
      recipient,
      shownInvoice: { taxId: "12345678Z" },
    });
    expect(ticket(el)).not.toBeNull();
  });

  it("does not send one customer's full-invoice choice with a different basket", async () => {
    const { el } = await mountApp(fullInvoicesOn());
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await flush(el);
    emit(c, "choose-invoice");
    await flush(el);
    emit(invoiceScreen(el)!, "invoice-recipient-confirm", {
      invoiceType: "F1",
      recipient: {
        taxId: "12345678Z",
        legalName: "Ana Smith",
        address: "1 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    await flush(el);

    c.store.clear();
    c.store.addProduct(coffee, "2");
    const nextId = c.store.id;
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    expect(currentApi.recordSale).toHaveBeenCalledWith(
      [{ makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "2" }],
      { method: "cash", amount: "5" },
      nextId,
      undefined,
      undefined,
      undefined,
      undefined,
      null,
      "eat_in",
      null,
      undefined,
      undefined,
    );
  });

  it("confirm-payment: sends a line's picks as one entry per list, and omits the key on a plain line", async () => {
    // A line carrying picks sends `extras: [{ listId, picks }]` — never the display name or price
    // (the server re-resolves both). A plain line still omits the key.
    const { el } = await mountApp();
    const c = await toCounter(el);
    c.store.addProduct(coffee, "1", {
      extras: [
        {
          listId: "list-milk",
          productId: "p-oat",
          name: "Oat milk",
          price: "0.50",
          quantity: 1,
        },
      ],
    });
    c.store.addProduct(coffee, "2"); // a plain line — must reach the wire with NO answer keys
    await el.updateComplete;

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    expect(currentApi.recordSale).toHaveBeenCalledWith(
      [
        {
          makeAt: null,
          menuItemId: "menu-item-cafe-0",
          quantity: "1",
          extras: [{ listId: "list-milk", picks: [{ productId: "p-oat", quantity: 1 }] }],
        },
        { makeAt: null, menuItemId: "menu-item-cafe-0", quantity: "2" },
      ],
      { method: "cash", amount: "5" },
      c.store.id,
      undefined,
      undefined,
      undefined,
      undefined,
      null,
      "eat_in",
      null,
      undefined,
      undefined,
    );
  });

  it("confirm-payment: sends each pick's own per-dish count and the line's options answers", async () => {
    // The picker sets a pick's per-dish count; the send builder forwards it so the server prices and
    // re-validates it. An options answer rides the same line under its own key.
    const { el } = await mountApp();
    const c = await toCounter(el);
    c.store.addProduct(coffee, "1", {
      extras: [
        {
          listId: "list-extras",
          productId: "p-shot",
          name: "Extra shot",
          price: "0.50",
          quantity: 2,
        },
        {
          listId: "list-milk",
          productId: "p-oat",
          name: "Oat milk",
          price: "0.50",
          quantity: 1,
        },
      ],
      options: [{ listId: "list-cooked", labelId: "label-medium" }],
    });
    await el.updateComplete;

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);

    expect(currentApi.recordSale).toHaveBeenCalledWith(
      [
        {
          makeAt: null,
          menuItemId: "menu-item-cafe-0",
          quantity: "1",
          extras: [
            { listId: "list-extras", picks: [{ productId: "p-shot", quantity: 2 }] },
            { listId: "list-milk", picks: [{ productId: "p-oat", quantity: 1 }] },
          ],
          options: [{ listId: "list-cooked", labelId: "label-medium" }],
        },
      ],
      { method: "cash", amount: "5" },
      c.store.id,
      undefined,
      undefined,
      undefined,
      undefined,
      null,
      "eat_in",
      null,
      undefined,
      undefined,
    );
  });

  it("shows the server's receipt goods even when the sale fields and basket disagree", async () => {
    const filed: TillSaleResult = {
      ...saleResult,
      total: "6.00",
      lines: [{ descriptions: { "es-ES": "Raw sale wording" }, quantity: "3", gross: "6.00" }],
    };
    const norm = (s: string): string => s.replace(/[\u00A0\u202F]/g, " ");
    const { el } = await mountApp({
      recordSale: vi.fn().mockResolvedValue(filed),
      getTransactionReceipt: vi.fn().mockResolvedValue({
        ...filed,
        receiptPreview: [
          {
            kind: "amount",
            caption: "3 × Mineral water",
            amount: "6,00 €",
            indent: { after: "3 × " },
          },
        ],
      }),
    });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2"); // client basket — different from the filed lines
    await el.updateComplete;

    emit(c, "confirm-payment", { method: "cash", amount: "10" });
    await flush(el);

    expect(ticket(el)!.result).toBe(filed);
    await openFiledReceipt(el);
    const article = ticket(el)!.shadowRoot!.querySelector("article")!;
    const rows = article.querySelectorAll("p");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent).toContain("Mineral water");
    expect(rows[0]!.textContent).toContain("3");
    expect(norm(rows[0]!.textContent!)).toContain("6,00 €");
    expect(article.textContent).not.toContain("Coffee");
    expect(article.textContent).not.toContain("Raw sale wording");
  });

  // ── Counter receipt/drawer: the ticket screen's Reprint + Open drawer buttons ────────────────
  // The view dispatches `reprint`/`open-drawer`; the app owns the API call and (for reprint) the
  // working-order id. `#store.id` is STILL the just-filed sale's id at the ticket stage — nothing clears
  // the store between recordSale and New sale — so reprint replays against the sale the ticket shows.

  it("reprint (from the ticket view) calls TillApi.reprint with the just-filed sale's working-order id", async () => {
    const { el } = await mountApp();
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    await el.updateComplete;
    const workingOrderId = c.store.id; // the STABLE id recordSale files against — the reprint target

    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    expect(currentApi.recordSale).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      workingOrderId,
      undefined,
      undefined,
      undefined,
      undefined,
      null,
      "eat_in",
      null,
      undefined,
      undefined,
    );
    expect(ticket(el)).not.toBeNull();

    // Press Reprint on the ticket view — the event bubbles to the app, which calls the API with the SAME id.
    emit(ticket(el)!, "reprint");
    await flush(el);
    expect(currentApi.reprint).toHaveBeenCalledTimes(1);
    expect(currentApi.reprint).toHaveBeenCalledWith(workingOrderId);
    // A successful reprint stays on the ticket with no error banner (non-fiscal, non-fatal).
    expect(ticket(el)).not.toBeNull();
    expect(alertShown(el)).toBeNull();
  });
});

it("keeps More reachable below the scrolling counter and Language in You", async () => {
  const width = window.innerWidth;
  const height = window.innerHeight;
  await page.viewport(390, 900);
  try {
    const { el } = await mountApp();
    await toCounter(el);
    selectTab(el, "counter");
    await flush(el);
    const body = shell(el)!.shadowRoot!.querySelector<HTMLElement>(".body")!;
    const foot = tenderPay(el).shadowRoot!.querySelector<HTMLElement>(".foot-bar")!;
    expect(foot.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      body.getBoundingClientRect().bottom,
    );
    await openCounterFloor(el);
    const menu = shell(el)!.shadowRoot!.querySelector('wt-row-actions[data-test="more-menu"]')!;
    const trigger = menu.shadowRoot!.querySelector<HTMLElement>("button")!;
    const bar = shell(el)!.shadowRoot!.querySelector<HTMLElement>("[data-floor-bar]")!;
    body.scrollTop = body.scrollHeight;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    expect(trigger.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      body.getBoundingClientRect().bottom,
    );
    expect(trigger.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      bar.getBoundingClientRect().bottom,
    );
    await openMore(el, "you");
    await page.getByRole("button", { name: new RegExp(`^${t("shell.language")}`) }).click();
    await page
      .getByRole("button", { name: new RegExp(`^${t("shell.language")} `), expanded: false })
      .click();
    const language = page.getByRole("menuitemradio");
    await expect.element(language.first()).toBeVisible();
    await vi.waitFor(() => expect(language.elements()).toHaveLength(2));
  } finally {
    await page.viewport(width, height);
  }
});

it("leaves login and pairing actions clear of the language chooser on a narrow screen", async () => {
  const width = window.innerWidth,
    height = window.innerHeight;
  await page.viewport(375, 667);
  try {
    const { el } = await mountApp({
      listStaff: vi.fn().mockResolvedValue(
        Array.from({ length: 30 }, (_, i) => ({
          personId: `p${i}`,
          displayName: `Operator ${i}`,
        })),
      ),
    });
    await flush(el);
    const screen = el.shadowRoot!.querySelector("till-lock-screen")!;
    const chooser = screen.shadowRoot!.querySelector("wt-row-actions")!;
    window.scrollTo(0, document.documentElement.scrollHeight);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const trigger = chooser
      .shadowRoot!.querySelector<HTMLElement>('[part="trigger"]')!
      .getBoundingClientRect();
    expect(trigger.right).toBeLessThanOrEqual(window.innerWidth);
    el.remove();
    // The device front door: a FRESH browser (401 identity probe) renders the
    // pairing screen — its own language chooser must sit clear of Ask to pair.
    const fresh = await mountApp({
      getDeviceIdentity: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
    });
    await flush(fresh.el);
    const enrol = fresh.el.shadowRoot!.querySelector("till-enrol-screen")!;
    window.scrollTo(0, document.documentElement.scrollHeight);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const language = enrol
      .shadowRoot!.querySelector("wt-language-chooser")!
      .shadowRoot!.querySelector<HTMLElement>('[data-test="lang-trigger"]')!
      .getBoundingClientRect();
    expect(language.bottom).toBeLessThanOrEqual(
      enrol.shadowRoot!.querySelector<HTMLElement>("[data-submit]")!.getBoundingClientRect().top,
    );
  } finally {
    await page.viewport(width, height);
    window.scrollTo(0, 0);
  }
});

describe("remembered dietary filters", () => {
  // Each dish is its own offer, with its own menu-item id, as every served offer is.
  const salad: TillProduct = {
    ...coffee,
    id: "salad",
    menuItemId: "menu-item-salad",
    name: "Salad",
    customerName: { es: "Salad for guests" },
    diet: UNDECLARED_DIET,
    dietaryDeclarations: ["vegan"],
  };
  const mixed: TillProduct = {
    ...coffee,
    id: "mixed",
    menuItemId: "menu-item-mixed",
    name: "Mixed sandwich",
    customerName: { es: "Mixed sandwich for guests" },
    diet: UNDECLARED_DIET,
    dietaryDeclarations: [],
  };
  const listDefaultZoneOffers = () =>
    vi.fn().mockResolvedValue(fixtureOffers({ menus: [defaultMenu], products: [salad, mixed] }));
  const filter = (screen: HTMLElement) => screen.shadowRoot!.querySelector("till-diet-filter")!;
  const pick = async (screen: HTMLElement, predicate: string) => {
    const widget = filter(screen) as HTMLElement & { updateComplete: Promise<unknown> };
    widget.shadowRoot!.querySelector<HTMLElement>("[data-filter-open]")!.click();
    await widget.updateComplete;
    widget
      .shadowRoot!.querySelector<HTMLElement>(`[data-test="diet-filter-${predicate}"]`)!
      .click();
    await widget.updateComplete;
    widget.shadowRoot!.querySelector<HTMLElement>("wt-dialog [data-filter-close]")!.click();
    await widget.updateComplete;
  };
  const pressed = (screen: HTMLElement, predicate: string) =>
    filter(screen)
      .shadowRoot!.querySelector(`[data-test="diet-filter-${predicate}"]`)!
      .getAttribute("aria-pressed");
  const names = (el: TillApp) =>
    [
      ...counterBody(el)!
        .shadowRoot!.querySelector("till-menu-browser")!
        .shadowRoot!.querySelectorAll(DISH_NAMES),
    ].map((n) => n.textContent);

  it.each(["vegetarian", "vegan", "no-meat", "no-fish"])(
    "remembers %s across screen changes, then clears it on a new login",
    async (predicate) => {
      const { el } = await mountApp({
        listDefaultZoneOffers: listDefaultZoneOffers(),
        retrieveWorkingOrder: vi.fn(async (id: string) => ({
          ...counterOrderAfterCard(id),
          lines: [{ menuItemId: mixed.menuItemId, productId: mixed.id, quantity: "1.000" }],
        })),
      });
      const c = await toCounter(el);
      c.store.addProduct(mixed, "1");
      const id = c.store.id;
      const push = vi.spyOn(history, "pushState");
      const path = location.href;
      await pick(c, predicate);
      await flush(el);
      expect(names(el)).toEqual(["Salad"]);
      expect(push).not.toHaveBeenCalled();
      expect(location.href).toBe(path);
      selectTab(el, "floor");
      await flush(el);
      selectTab(el, "counter");
      await flush(el);
      expect(pressed(counter(el)!, predicate)).toBe("true");
      expect(names(el)).toEqual(["Salad"]);
      emit(counter(el)!, "retrieve-order", { id });
      await flush(el);
      expect(counter(el)!.store.lines[0]!.product.id).toBe("mixed");
      expect(sessionStorage.getItem("waitron.dietFilter")).toBeNull();
      emit(counter(el)!, "logout");
      await flush(el);
      await toCounter(el);
      expect(pressed(counter(el)!, predicate)).toBe("false");
      expect(names(el)).toEqual(["Salad", "Mixed sandwich"]);
      expect(sessionStorage.getItem("waitron.dietFilter")).toBeNull();
    },
  );

  it("shares the selection with table ordering and remembers clearing it", async () => {
    const { el } = await mountApp({
      listDefaultZoneOffers: listDefaultZoneOffers(),
      getTablesState: vi.fn().mockResolvedValue([freeTable]),
      listZones: vi.fn().mockResolvedValue([floorZone]),
    });
    const c = await toCounter(el);
    await pick(c, "vegetarian");
    await flush(el);
    selectTab(el, "floor");
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: freeTable.id, seated: false });
    await flush(el);
    expect(pressed(tableOrder(el)!, "vegetarian")).toBe("true");
    await pick(tableOrder(el)!, "vegetarian");
    await flush(el);
    selectTab(el, "counter");
    await flush(el);
    expect(pressed(counter(el)!, "vegetarian")).toBe("false");
    expect(names(el)).toEqual(["Salad", "Mixed sandwich"]);
    expect(sessionStorage.getItem("waitron.dietFilter")).toBeNull();
  });

  it("keeps dietary filtering usable when browser storage is blocked", async () => {
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const remove = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    try {
      const { el } = await mountApp({ listDefaultZoneOffers: listDefaultZoneOffers() });
      const c = await toCounter(el);
      await pick(c, "vegan");
      await flush(el);
      selectTab(el, "floor");
      await flush(el);
      selectTab(el, "counter");
      await flush(el);
      expect(names(el)).toEqual(["Salad"]);
      await pick(counter(el)!, "vegan");
      await flush(el);
      expect(names(el)).toEqual(["Salad", "Mixed sandwich"]);
    } finally {
      set.mockRestore();
      remove.mockRestore();
    }
  });

  it("does not clear a live app's filter when a detached login finishes", async () => {
    let resolve!: (value: Awaited<ReturnType<TillApi["listDefaultZoneOffers"]>>) => void;
    const { el } = await mountApp({
      listDefaultZoneOffers: vi.fn(
        () =>
          new Promise<Awaited<ReturnType<TillApi["listDefaultZoneOffers"]>>>((done) => {
            resolve = done;
          }),
      ),
    });
    await toCounter(el);
    el.remove();
    const { el: live } = await mountApp({ listDefaultZoneOffers: listDefaultZoneOffers() });
    const c = await toCounter(live);
    await pick(c, "vegetarian");
    await flush(live);
    expect(sessionStorage.getItem("waitron.dietFilter")).toBeNull();
    resolve(fixtureOffers({ menus: [defaultMenu], products: [salad, mixed] }));
    await flush(el);
    expect(sessionStorage.getItem("waitron.dietFilter")).toBeNull();
    expect(names(live)).toEqual(["Salad"]);
  });

  it("A738 shares filters across Counter and table Order without changing the basket or the history entry it rests on", async () => {
    const almond: TillProduct = { ...salad, allergens: { nuts: { kinds: ["almonds"] } } };
    const walnut: TillProduct = {
      ...salad,
      id: "walnut",
      menuItemId: "menu-item-walnut",
      name: "Walnut salad",
      allergens: { nuts: { kinds: ["walnuts"] } },
    };
    const { el } = await mountApp({
      listDefaultZoneOffers: vi
        .fn()
        .mockResolvedValue(
          fixtureOffers({ menus: [defaultMenu], products: [almond, walnut, mixed] }),
        ),
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "wo-1" },
          note: null,
          revision: 0,
          ownerRevision: 3,
        },
        id: "wo-1",
        orderNumber: 5,
        label: "Next",
        revision: 3,
        discounts: [],
        lines: [{ menuItemId: mixed.menuItemId, productId: mixed.id, quantity: "1.000" }],
      }),
      getTablesState: vi.fn().mockResolvedValue([freeTable]),
      listZones: vi.fn().mockResolvedValue([floorZone]),
    });
    const c = await toCounter(el);
    c.store.addProduct(mixed, "1");
    const before = c.store.lines.map((line) => ({
      name: line.product.name,
      quantity: line.quantity,
    }));
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    const menuPath = "/app/tabs/counter/pane/menu";
    const index = navigationGuardFor(window)!.position.index;
    await showCounterMenu(c);
    await pick(c, "vegan");
    await pick(c, "no-fish");
    const widget = filter(c);
    widget.shadowRoot!.querySelector<HTMLElement>("[data-filter-open]")!.click();
    await widget.updateComplete;
    await userEvent.click(widget.shadowRoot!.querySelector<HTMLElement>('[data-allergen="nuts"]')!);
    await userEvent.click(
      widget.shadowRoot!.querySelector<HTMLElement>('[data-test="kind-walnuts"]')!,
    );
    await flush(el);
    expect(names(el)).toEqual(["Salad"]);
    await settledAt(index + 2, `${menuPath}/window/1`);
    expect(pushedPaths(push)).toEqual([menuPath, `${menuPath}/window/1`]);
    expect(replace).not.toHaveBeenCalled();
    expect(
      c.store.lines.map((line) => ({ name: line.product.name, quantity: line.quantity })),
    ).toEqual(before);
    widget.shadowRoot!.querySelector<HTMLElement>("wt-dialog [data-filter-close]")!.click();
    await flush(el);
    await settledAt(index + 1, menuPath);
    expect(pushedPaths(push)).toEqual([menuPath, `${menuPath}/window/1`]);
    expect(replace).not.toHaveBeenCalled();
    const chosen = { diets: ["vegan", "no-fish"], exclude: { nuts: ["walnuts"] } };
    expect(sessionStorage.getItem("waitron.dietFilter")).toBeNull();
    selectTab(el, "floor");
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: freeTable.id, seated: false });
    await flush(el);
    expect(filter(tableOrder(el)!).selected).toEqual(chosen);
    selectTab(el, "counter");
    await flush(el);
    expect(filter(counter(el)!).selected).toEqual(chosen);
    expect(names(el)).toEqual(["Salad"]);
    const oldOrder = counter(el)!.store.id;
    emit(counter(el)!, "park-order", { label: "Next" });
    await flush(el);
    expect(counter(el)!.store.id).not.toBe(oldOrder);
    expect(counter(el)!.store.lineCount).toBe(0);
    expect(filter(counter(el)!).selected).toEqual(chosen);
    emit(counter(el)!, "retrieve-order", { id: "wo-1" });
    await flush(el);
    expect(
      counter(el)!.store.lines.map((line) => ({
        product: line.product.id,
        quantity: line.quantity,
      })),
    ).toEqual([{ product: "mixed", quantity: "1" }]);
    expect(filter(counter(el)!).selected).toEqual(chosen);
    emit(counter(el)!, "logout");
    await flush(el);
    await toCounter(el);
    expect(filter(counter(el)!).selected).toEqual({ diets: [], exclude: {} });
    expect(names(el)).toEqual(["Salad", "Walnut salad", "Mixed sandwich"]);
    expect(sessionStorage.getItem("waitron.dietFilter")).toBeNull();
  });

  it("keeps a filter through payment, new orders and parked orders", async () => {
    const { el } = await mountApp({ listDefaultZoneOffers: listDefaultZoneOffers() });
    const c = await toCounter(el);
    await pick(c, "vegan");
    c.store.addProduct(salad, "1");
    emit(c, "confirm-payment", { method: "cash", amount: "5" });
    await flush(el);
    closeTicket(el);
    await flush(el);
    await startCounterBasket(el);
    expect(pressed(counter(el)!, "vegan")).toBe("true");
    counter(el)!.store.addProduct(salad, "1");
    emit(counter(el)!, "park-order", { label: "Next" });
    await flush(el);
    selectTab(el, "floor");
    await flush(el);
    selectTab(el, "counter");
    await flush(el);
    await startCounterBasket(el);
    expect(pressed(counter(el)!, "vegan")).toBe("true");
    expect(names(el)).toEqual(["Salad"]);
  });
});

describe("persistent till destinations", () => {
  it("an old Pass address opens no screen for an unconfigured profile", async () => {
    history.replaceState(null, "", "/app/tabs/counter/view/expo/watcher/pass");
    const { el } = await mountApp({
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "till-dev",
        formFactor: "pos",
        name: "Till",
        kitchenScreens: [],
      }),
      getDevicePassBoard: vi.fn().mockResolvedValue({
        board: passBoard(),
        stations: [],
        zones: null,
        display: { showNonPassStations: true },
      }),
    });
    await toCounter(el, false);
    const expo = el.shadowRoot!.querySelector("till-pass-screen")!;
    await flush(el);
    expect(expo).toBeNull();
    expect(location.pathname).toBe("/app/tabs/counter");
  });

  it("ignores an old monitor address when the profile configures Pass", async () => {
    history.replaceState(null, "", "/app/tabs/counter/view/expo/watcher/monitor");
    const { el } = await mountApp({ getDevicePassMonitorBoard: vi.fn() });
    await toCounter(el);
    await flush(el);
    const expo = el.shadowRoot!.querySelector("till-pass-screen")!;
    expect(expo).not.toBeNull();
    expect(expo.monitor).toBe(false);
    expect(currentApi.getDevicePassBoard).toHaveBeenCalled();
    expect(currentApi.getDevicePassMonitorBoard).not.toHaveBeenCalled();
  });

  it.each([
    ["without", till.capabilities, false],
    ["with", [...till.capabilities, "run-the-pass"], true],
  ])("draws the Pass screen's levers %s Run the pass", async (_, capabilities, runsPass) => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, capabilities }),
    });
    await toCounter(el);
    emit(el.shadowRoot!.querySelector("till-shell")!, "show-expo");
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-pass-screen")!.runsPass).toBe(runsPass);
  });

  async function traverse(direction: "back" | "forward", el: TillApp) {
    const moved = new Promise<void>((resolve) =>
      window.addEventListener("popstate", () => resolve(), { once: true }),
    );
    history[direction]();
    await moved;
    await flush(el);
  }
  it.each([
    ["show-schedule", "schedule", "till-schedule-screen"],
    ["show-station", "station", "till-station-screen"],
    ["show-expo", "expo", "till-pass-screen"],
  ])("restores %s with Back, Forward, login and refresh", async (event, view, selector) => {
    const { el } = await mountApp({
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "till-dev",
        name: "Till 1",
        formFactor: "pos",
        kitchenScreens: [
          {
            kind: view === "station" ? "station" : "pass",
            available: true,
            stations: [],
            zones: null,
          },
        ],
      }),
    });
    await toCounter(el, false);
    emit(el.shadowRoot!.querySelector("till-shell")!, event);
    await flush(el);
    expect(el.shadowRoot!.querySelector(selector)).not.toBeNull();
    expect(location.pathname).toContain(`/app/tabs/counter/view/${view}`);
    const destination = location.pathname;
    await traverse("back", el);
    expect(el.shadowRoot!.querySelector(selector)).toBeNull();
    expect(location.pathname).toBe("/app/tabs/counter");
    await traverse("forward", el);
    expect(el.shadowRoot!.querySelector(selector)).not.toBeNull();
    el.remove();
    const { el: fresh } = await mountApp({
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "till-dev",
        name: "Till 1",
        formFactor: "pos",
        kitchenScreens: [
          {
            kind: view === "station" ? "station" : "pass",
            available: true,
            stations: [],
            zones: null,
          },
        ],
      }),
    });
    await flush(fresh);
    expect(fresh.shadowRoot!.querySelector(selector)).toBeNull();
    await toCounter(fresh, false);
    expect(fresh.shadowRoot!.querySelector(selector)).not.toBeNull();
    expect(location.pathname).toBe(destination);
    const pushes = vi.spyOn(history, "pushState");
    emit(fresh.shadowRoot!.querySelector(selector)!, "back-to-counter");
    await flush(fresh);
    expect(location.pathname).toBe("/app/tabs/counter");
    expect(fresh.shadowRoot!.querySelector(selector)).toBeNull();
    expect(pushes).not.toHaveBeenCalled();
    pushes.mockRestore();
  });

  it.each([true, false])(
    "the till Station view offers moves only with Take orders (%s)",
    async (allowed) => {
      const { el } = await mountApp({
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "till-dev",
          name: "Till 1",
          formFactor: "pos",
          kitchenScreens: [{ kind: "station", available: true, stations: [], zones: null }],
        }),
        getTill: vi.fn().mockResolvedValue({
          ...till,
          capabilities: ["show-station", ...(allowed ? ["take-orders"] : [])],
        }),
      });
      await toCounter(el);
      emit(el.shadowRoot!.querySelector("till-shell")!, "show-station");
      await flush(el);
      expect(station(el)!.canMoveStation).toBe(allowed);
    },
  );

  it("restores selected stations and ignores a departed station list request", async () => {
    const second = { ...defaultStation, id: "st-bar", name: "Bar", isDefault: false };
    const { el } = await mountApp({
      listStations: vi.fn().mockResolvedValue([defaultStation, second]),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "till-1",
        formFactor: "pos",
        kitchenScreens: [
          {
            kind: "station",
            available: true,
            stations: [defaultStation, second].map(({ id, name }) => ({
              id,
              name,
              available: true,
            })),
            zones: null,
          },
        ],
      }),
    });
    await toCounter(el);
    emit(el.shadowRoot!.querySelector("till-shell")!, "show-station");
    await flush(el);
    segmentedButton(station(el)!.shadowRoot!, ".picker", "st-bar")!.click();
    await flush(el);
    expect(location.pathname).toBe("/app/tabs/counter/view/station/station/st-bar");
    await traverse("back", el);
    expect(
      station(el)!.shadowRoot!.querySelector<TillStationQueue>("till-station-queue")!.stationId,
    ).toBe("st-default");
    await traverse("forward", el);
    expect(
      station(el)!.shadowRoot!.querySelector<TillStationQueue>("till-station-queue")!.stationId,
    ).toBe("st-bar");
    el.remove();
    let resolve!: (value: (typeof defaultStation)[]) => void;
    const { el: fresh } = await mountApp({
      listStations: vi.fn(
        () =>
          new Promise((done) => {
            resolve = done;
          }),
      ),
    });
    await toCounter(fresh);
    selectTab(fresh, "floor");
    await flush(fresh);
    const departed = location.pathname;
    resolve([defaultStation, second]);
    await flush(fresh);
    expect(location.pathname).toBe(departed);
    expect(station(fresh)).toBeNull();
  });

  it("opens the station the floor's summary names, and the floor offers it on a till", async () => {
    const second = { ...defaultStation, id: "st-bar", name: "Bar", isDefault: false };
    const { el } = await mountApp({
      listStations: vi.fn().mockResolvedValue([defaultStation, second]),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "till-1",
        formFactor: "pos",
        kitchenScreens: [
          {
            kind: "station",
            available: true,
            stations: [defaultStation, second].map(({ id, name }) => ({
              id,
              name,
              available: true,
            })),
            zones: null,
          },
        ],
      }),
    });
    await toCounter(el);
    selectTab(el, "floor");
    await flush(el);
    expect(floor(el)!.canOpenStation).toBe(true);

    emit(floor(el)!, "show-station", { stationId: "st-bar" });
    await flush(el);

    expect(location.pathname).toBe("/app/tabs/floor/view/station/station/st-bar");
    expect(
      station(el)!.shadowRoot!.querySelector<TillStationQueue>("till-station-queue")!.stationId,
    ).toBe("st-bar");
  });

  it("uses the current destination when login is pending and leaves history inert after logout", async () => {
    history.replaceState(null, "", "/app/tabs/counter/view/expo");
    history.pushState(null, "", "/app/tabs/counter/view/schedule");
    let resolve!: (value: Awaited<ReturnType<TillApi["listDefaultZoneOffers"]>>) => void;
    const { el } = await mountApp({
      listDefaultZoneOffers: vi.fn(
        () =>
          new Promise((done) => {
            resolve = done;
          }),
      ),
    });
    await toCounter(el);
    await traverse("back", el);
    resolve(fixtureOffers({ menus: [], products: [] }));
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-pass-screen")).not.toBeNull();
    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await flush(el);
    await traverse("forward", el);
    expect(el.shadowRoot!.querySelector("till-shell")).toBeNull();
    expect(el.shadowRoot!.querySelector("till-schedule-screen")).toBeNull();
  });

  it.each(["ticket", "table-order", "unknown"])("drops non-restorable %s paths", async (view) => {
    history.replaceState(null, "", `/app/tabs/counter/view/${view}/station/forbidden`);
    const { el } = await mountApp();
    await toCounter(el, false);
    expect(location.pathname).toBe("/app/tabs/counter");
    expect(el.shadowRoot!.querySelector('[slot="drill"]')).toBeNull();
  });

  it("does not restore operator destinations on an enrolled kitchen display", async () => {
    history.replaceState(null, "", "/app/tabs/kitchen/view/station/station/forbidden");
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: kdsFormFactor, capabilities: [] }),
      getDeviceIdentity: vi
        .fn()
        .mockResolvedValue({ deviceId: "d1", formFactor: "kds", kitchenScreens: [stationScreen] }),
      getDeviceStationScreen: vi.fn().mockResolvedValue({
        stations: [
          {
            name: "Kitchen",
            available: true,
            today: {
              open: true,
              isDefault: false,
              byHand: null,
              sendsTo: null,
              why: "open" as const,
            },
            id: "st-dev",
            queue: [],
            notices: [],
          },
        ],
      }),
    });
    await flush(el);
    expect(station(el)!.deviceMode).toBe(true);
    await expect
      .element(
        page.elementLocator(station(el)!).getByRole("radiogroup", { name: t("station.pick") }),
      )
      .not.toBeInTheDocument();
    expect(currentApi.listStations).not.toHaveBeenCalled();
    expect(location.pathname).toBe("/app/tabs/kitchen");
  });
});

it.each(["station", "expo", "schedule"])(
  "rejects the %s destination on a handheld whose profile lacks its switch, without hiding its floor",
  async (view) => {
    history.replaceState(null, "", `/app/tabs/floor/view/${view}`);
    const { el } = await mountApp({
      getDeviceZones: zonesWithoutNamedStart(),
      getTill: vi.fn().mockResolvedValue({
        ...till,
        formFactor: phoneFormFactor,
        capabilities: ["print-receipt"],
      }),
      getDeviceIdentity: vi.fn().mockResolvedValue({ deviceId: "d1", formFactor: "pos" }),
      smallScreen: true,
    });
    await toCounter(el);
    expect(location.pathname).toBe("/app/tabs/floor");
    expect(floor(el)).not.toBeNull();
    expect(el.shadowRoot!.querySelector('[slot="drill"]')).toBeNull();
  },
);

describe("the device profile decides which screens a device offers", () => {
  const switches: CapabilityFlag[] = [
    "print-receipt",
    "show-station",
    "show-expo",
    "show-schedule",
  ];
  const handheld = (kind: "station" | "pass") =>
    vi.fn().mockResolvedValue({
      deviceId: "d1",
      formFactor: "pos",
      kitchenScreens: [{ kind, available: true, stations: [], zones: null }],
    });
  const affordances = (el: TillApp) =>
    (shell(el) as unknown as { affordances: unknown[] }).affordances;
  const headerButton = (el: TillApp, name: string) =>
    shell(el)!.shadowRoot!.querySelector(`.${name}`);
  const floorOnly = { getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture([], ["z1"])) };

  async function signIn(
    device: "till" | "handheld",
    capabilities: CapabilityFlag[],
    smallScreen = false,
    overrides: Record<string, unknown> = {},
    screenKind: "station" | "pass" = "pass",
  ): Promise<TillApp> {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos", capabilities }),
      ...(smallScreen ? { getDeviceZones: zonesWithoutNamedStart() } : {}),
      getDeviceIdentity:
        device === "handheld"
          ? handheld(screenKind)
          : vi.fn().mockResolvedValue({
              deviceId: "till-dev",
              name: "Till",
              formFactor: "pos",
              kitchenScreens: [{ kind: screenKind, available: true, stations: [], zones: null }],
            }),
      ...overrides,
      smallScreen: smallScreen,
    });
    await toCounter(el);
    return el;
  }

  it("gives a handheld with a Pass profile only Pass and Schedule, despite both screen capabilities", async () => {
    const previousSize = { width: innerWidth, height: innerHeight };
    await page.viewport(1280, 900);
    try {
      const el = await signIn("handheld", switches, true, floorOnly);
      expect((el as unknown as { handheldMode: boolean }).handheldMode).toBe(true);
      expect(affordances(el)).toEqual(["expo", "schedule", "find-bill"]);
      await openAllZones(shell(el)!);
      const chooser = shell(el)!.querySelector("till-floor-screen")!.shadowRoot!;
      await vi.waitFor(() =>
        expect(chooser.querySelector("[data-floor-kitchen-row]")).not.toBeNull(),
      );
      const boards = [
        ...chooser.querySelectorAll<HTMLElementTagNameMap["wt-choice-tile"]>(
          "[data-floor-kitchen-row]",
        ),
      ];
      expect(boards.map(({ label }) => label)).toEqual([t("expo.open")]);
      expect((await openMore(el, "you")).querySelector(".schedule")).not.toBeNull();
      await userEvent.keyboard("{Escape}");
      expect((await openMore(el)).querySelector(".find-bill")).toBeNull();
    } finally {
      await page.viewport(previousSize.width, previousSize.height);
    }
  });

  it("offers no optional screens without profile switches", async () => {
    const el = await signIn("till", ["print-receipt"]);
    expect(affordances(el)).toEqual(["find-bill"]);
    for (const name of ["station", "expo", "schedule"]) expect(headerButton(el, name)).toBeNull();
  });

  it.each([
    ["show-station", "station"],
    ["show-expo", "expo"],
    ["show-schedule", "schedule"],
  ] as const)("offers a till only the screen its %s switch turns on", async (flag, screen) => {
    const el = await signIn(
      "till",
      ["print-receipt", flag],
      false,
      {},
      screen === "station" ? "station" : "pass",
    );
    expect(affordances(el)).toEqual([screen, "find-bill"]);
  });

  it.each(["station", "expo", "schedule"])(
    "restores the %s destination on a handheld whose profile has its switch",
    async (view) => {
      history.replaceState(null, "", `/app/tabs/floor/view/${view}`);
      const el = await signIn(
        "handheld",
        switches,
        true,
        {},
        view === "station" ? "station" : "pass",
      );
      expect(location.pathname).toContain(`/app/tabs/floor/view/${view}`);
      expect(el.shadowRoot!.querySelector('[slot="drill"]')).not.toBeNull();
    },
  );

  it.each(["station", "expo", "schedule"])(
    "rejects the %s destination on a till whose profile lacks its switch",
    async (view) => {
      history.replaceState(null, "", `/app/tabs/counter/view/${view}`);
      const el = await signIn("till", ["print-receipt"]);
      expect(location.pathname).toBe("/app/tabs/counter/pane/basket");
      expect(el.shadowRoot!.querySelector('[slot="drill"]')).toBeNull();
    },
  );

  it("lets a handheld's floor open a station view when its profile has the Station switch", async () => {
    const el = await signIn(
      "handheld",
      ["show-station"],
      true,
      {
        getTablesState: vi.fn().mockResolvedValue([freeTable]),
        listZones: vi.fn().mockResolvedValue([floorZone]),
      },
      "station",
    );
    expect(floor(el)!.canOpenStation).toBe(true);
  });

  it("gives a till's floor no way into a station view when its profile lacks the Station switch", async () => {
    const el = await signIn("till", ["print-receipt"], false, {
      getTablesState: vi.fn().mockResolvedValue([freeTable]),
      listZones: vi.fn().mockResolvedValue([floorZone]),
    });
    selectTab(el, "floor");
    await flush(el);
    expect(floor(el)!.canOpenStation).toBe(false);
  });

  it("loads parked orders but skips Counter waiting and station lists on a seating-only handheld", async () => {
    await signIn("till", switches, true, floorOnly);
    expect(currentApi.listWorkingOrders).toHaveBeenCalledTimes(1);
    expect(currentApi.getStationQueue).not.toHaveBeenCalled();
    expect(currentApi.listCounterWaiting).not.toHaveBeenCalled();
  });

  it("gives Schedule its roster on a handheld with the Schedule switch", async () => {
    const el = await signIn("handheld", ["show-schedule"], true, floorOnly);
    expect(currentApi.listWorkingOrders).toHaveBeenCalledTimes(1);
    emit(shell(el)!, "show-schedule");
    await flush(el);
    expect(schedule(el)!.staff).toEqual([{ personId: "p1", displayName: "Ana" }]);
  });

  it("opens a handheld's Floor while its first read waits", async () => {
    let resolve!: (value: TableState[]) => void;
    const el = await signIn("till", switches, true, {
      getTablesState: vi.fn(
        () =>
          new Promise<TableState[]>((done) => {
            resolve = done;
          }),
      ),
    });
    expect(shell(el)?.activeScreen).toBe("floor");
    expect(floor(el)?.firstRead).toBeDefined();
    resolve([freeTable]);
    await flush(el);
    expect(shell(el)!.activeScreen).toBe("floor");
    expect(floor(el)!.tables).toEqual([freeTable]);
  });

  it("opens fixed Till Counter without waiting for Floor", async () => {
    const el = await signIn("till", ["print-receipt"], false, {
      getTablesState: vi.fn(() => new Promise<TableState[]>(() => undefined)),
    });
    expect(shell(el)!.activeScreen).toBe("counter");
    expect(counter(el)).not.toBeNull();
  });

  describe("a sign-in that something newer replaced while it loaded", () => {
    const signedIn = (el: TillApp) =>
      el as unknown as {
        screen: string;
        operatorName: string;
        operatorPersonId: string;
        permissions: string[];
      };

    it.each(["loads", "fails"] as const)(
      "leaves the newer person signed in when an older sign-in's menu %s last",
      async (outcome) => {
        const { el } = await mountApp();
        await flush(el);
        const release = await holdMenu();
        emit(lock(el)!, "logged-in", {
          personId: "manager",
          displayName: "Manager",
          permissions: ["venue.configure"],
        });
        await flush(el);
        await startCounterBasket(el);
        emit(shell(el)!, "logged-in", { personId: "staff", displayName: "Staff", permissions: [] });
        await flush(el);
        await startCounterBasket(el);
        release(outcome);
        await flush(el);
        expect(signedIn(el).permissions).toEqual([]);
        expect(signedIn(el).operatorPersonId).toBe("staff");
        expect(signedIn(el).operatorName).toBe("Staff");
      },
    );

    it("installs no counter-list replies that arrive after logout", async () => {
      let held!: (rows: HeldOrderSummary[]) => void;
      let waiting!: (rows: CounterWaitingOrder[]) => void;
      const { el } = await mountApp({
        zonePolicy: { serviceMode: "ticket_then_pay" },
        getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
        listWorkingOrders: vi.fn(() => new Promise((done) => (held = done))),
        listCounterWaiting: vi.fn(() => new Promise((done) => (waiting = done))),
      });
      await toCounter(el);
      expect(currentApi.listWorkingOrders).toHaveBeenCalledOnce();
      expect(currentApi.getStationQueue).not.toHaveBeenCalled();
      expect(currentApi.listCounterWaiting).toHaveBeenCalledOnce();
      emit(shell(el)!, "logout");
      await flush(el);
      held([heldSummary]);
      waiting([waitingOrder]);
      await flush(el);

      expect(lock(el)).not.toBeNull();
      const lists = el as unknown as Pick<TillCounterScreen, "heldOrders" | "counterWaiting">;
      expect(lists.heldOrders).toEqual([]);
      expect(lists.counterWaiting).toEqual([]);
    });

    it("keeps the roster it had when a logout comes while the sign-in's roster loads", async () => {
      const { el } = await mountApp();
      await flush(el);
      let release!: (staff: { personId: string; displayName: string }[]) => void;
      vi.mocked(currentApi.listStaff).mockImplementationOnce(
        () => new Promise((done) => (release = done)),
      );
      emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
      await startCounterBasket(el);
      // The lock screen's own read, then the sign-in's.
      expect(currentApi.listStaff).toHaveBeenCalledTimes(2);
      emit(shell(el)!, "logout");
      await flush(el);
      release([{ personId: "p2", displayName: "Ben" }]);
      await flush(el);
      expect((el as unknown as { staff: unknown[] }).staff).toEqual([]);
    });

    it("stays locked when the idle logout comes while a sign-in waits for the floor", async () => {
      const sa = fakeSessionActivity();
      let resolve!: (value: TableState[]) => void;
      setCurrentApi(
        stubApi({
          getDeviceZones: zonesWithoutNamedStart(),
          getTill: vi
            .fn()
            .mockResolvedValue({ ...till, formFactor: phoneFormFactor, capabilities: [] }),
          getTablesState: vi.fn(() => new Promise<TableState[]>((done) => (resolve = done))),
        }),
      );
      const { el } = await mountWidget<TillApp>("till-app", {
        api: currentApi,
        smallScreen: true,
        sessionActivity: sa as never,
      });
      await flush(el);
      emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
      await startCounterBasket(el);
      (sa.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
      await flush(el);
      resolve([freeTable]);
      await flush(el);
      expect(signedIn(el).screen).toBe("lock");
      expect(shell(el)).toBeNull();
      expect((el as unknown as { tables: TableState[] }).tables).toEqual([]);
    });

    it("installs no floor when a logout comes while a restored floor tab loads after the counter", async () => {
      history.replaceState(null, "", "/app/tabs/floor");
      let resolve!: (value: TableState[]) => void;
      const { el } = await mountApp({
        getTablesState: vi.fn(() => new Promise<TableState[]>((done) => (resolve = done))),
      });
      await flush(el);
      emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
      await flush(el);
      await startCounterBasket(el);
      expect(shell(el)!.activeScreen).toBe("floor");
      expect(currentApi.getTablesState).toHaveBeenCalledOnce();
      emit(shell(el)!, "logout");
      await flush(el);
      resolve([freeTable]);
      await flush(el);
      expect(signedIn(el).screen).toBe("lock");
      expect((el as unknown as { tables: TableState[] }).tables).toEqual([]);
    });

    it("stays locked when the till moves to another server while a sign-in loads", async () => {
      const router = new ServerRouter({
        origin: BOX,
        fetchImpl: probeFetch(),
        storage: memoryStorage(),
      });
      setCurrentApi(stubApi());
      const { el } = await mountWidget<TillApp>("till-app", { api: currentApi, router });
      await flush(el);
      const release = await holdMenu();
      emit(lock(el)!, "logged-in", {
        personId: "manager",
        displayName: "Manager",
        permissions: ["venue.configure"],
      });
      await flush(el);
      await startCounterBasket(el);
      router.dispatchEvent(new CustomEvent("server-changed", { detail: { from: BOX, to: CLOUD } }));
      await flush(el);
      release();
      await flush(el);
      expect(signedIn(el).screen).toBe("lock");
      expect(signedIn(el).operatorName).toBe("");
      expect(signedIn(el).permissions).toEqual([]);
    });
  });
});

describe("till-app follows a server move", () => {
  it("on server-changed: drops the operator, locks with server.switched, and re-boots against the new target", async () => {
    const router = new ServerRouter({
      origin: BOX,
      fetchImpl: probeFetch(),
      storage: memoryStorage(),
    });
    const api = stubApi(); // getTill resolves the shared `till` fixture; getDeviceIdentity rejects (not a device)
    const { el } = await mountWidget<TillApp>("till-app", { api, router });
    const c = await toCounter(el); // the suite's existing login helper (logs in "Ana" = p1)
    // The half-built order the till holds when the box dies — it must survive the move (kept in memory).
    c.store.addProduct(coffee, "2");
    await el.updateComplete;
    expect((el as unknown as { operatorPersonId: string }).operatorPersonId).not.toBe("");

    router.dispatchEvent(new CustomEvent("server-changed", { detail: { from: BOX, to: CLOUD } }));
    await flush(el);

    expect((el as unknown as { screen: string }).screen).toBe("lock");
    expect((el as unknown as { operatorPersonId: string }).operatorPersonId).toBe("");
    expect(appText(el)).toContain(t("server.switched"));
    // Exactly two getTill: the initial boot + the one re-boot the move triggers. A doubled subscription
    // (a handler registered in both connectedCallback and willUpdate) would re-boot twice — this pins it.
    expect(api.getTill).toHaveBeenCalledTimes(2);
    // The working order is KEPT across the move (only the operator session is dropped).
    expect(c.store.lines).toHaveLength(1);
  });

  it("feeds the boot payload's servers to the router", async () => {
    const router = new ServerRouter({
      origin: BOX,
      fetchImpl: probeFetch(),
      storage: memoryStorage(),
    });
    const setServers = vi.spyOn(router, "setServers");
    const servers = [{ nodeId: "c", url: CLOUD, standing: "serving-secondary" as const }];
    const api = stubApi({ getTill: vi.fn().mockResolvedValue({ ...till, servers }) });
    const { el } = await mountWidget<TillApp>("till-app", { api, router });
    await flush(el);
    expect(setServers).toHaveBeenCalledWith(servers);
  });

  it("feeds the boot payload's chart to the router", async () => {
    const router = new ServerRouter({
      origin: BOX,
      fetchImpl: probeFetch(),
      storage: memoryStorage(),
    });
    const offerChart = vi.spyOn(router, "offerChart");
    const membership = { body: { term: 4 } };
    const api = stubApi({ getTill: vi.fn().mockResolvedValue({ ...till, membership }) });
    const { el } = await mountWidget<TillApp>("till-app", { api, router });
    await flush(el);
    expect(offerChart).toHaveBeenCalledWith(membership);
  });

  it("updates the shell banner when the main box gives a reason while the router waits", async () => {
    // On the shell surface (an operator mid-shift) the lock-screen's own status line is not visible, so
    // `till-app` surfaces `server.waiting_sales` in its own `role="status"` banner while the router
    // reports no server is accepting sales. Two-sided: absent before a probe leaves the router waiting,
    // present after.
    const standby = { acceptingSales: false, term: 2, nodeId: "b", standing: "serving-primary" };
    const answers: Record<string, object> = { [BOX]: standby };
    const router = new ServerRouter({
      origin: BOX,
      fetchImpl: answeringFetch(answers),
      storage: memoryStorage(),
    });
    const api = stubApi();
    const { el } = await mountWidget<TillApp>("till-app", { api, router });
    await toCounter(el); // in the shell (logged in on the counter)
    const banner = () =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        "wt-banner[data-server-notice]",
      );
    // Not waiting yet (no probe has run) → no banner.
    expect(router.waiting).toBe(false);
    expect(banner()).toBeNull();
    // The box answers but cannot yet sell.
    await router.probeNow();
    await flush(el);
    expect(router.waiting).toBe(true);
    expect(banner()!.message).toBe(t("server.waiting_sales"));

    answers[BOX] = { ...standby, waitingFor: "bucket" };
    await router.probeNow();
    await flush(el);
    expect(banner()!.message).toBe(t("server.checking_backup"));
  });

  /** A fetch where each listed server answers its `/api/node` with the given body; the rest fail. */
  function answeringFetch(answers: Record<string, object>): typeof fetch {
    return vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const at = Object.keys(answers).find((server) => url.startsWith(server));
      if (at === undefined) throw new TypeError("Failed to fetch");
      return Response.json(answers[at]);
    }) as unknown as typeof fetch;
  }

  async function mountLock(fetchImpl: typeof fetch, overrides: Record<string, unknown> = {}) {
    const router = new ServerRouter({ origin: BOX, fetchImpl, storage: memoryStorage() });
    const api = stubApi(overrides);
    const { el } = await mountWidget<TillApp>("till-app", { api, router });
    await flush(el);
    const root = lock(el)!.shadowRoot!;
    await lock(el)!.updateComplete;
    const round = async () => {
      await router.probeNow();
      await flush(el);
    };
    return { el, router, root, round };
  }

  it("keeps PIN entry after one miss, then covers it using the latest answer and restores it on Check now", async () => {
    const answers: Record<string, object> = {};
    const fetchImpl = answeringFetch(answers);
    const { el, router, root, round } = await mountLock(fetchImpl);
    root.querySelector<HTMLElement>('.operator-button[data-person="p1"]')!.click();
    await lock(el)!.updateComplete;
    await round();
    expect(root.querySelector("till-numeric-pad")).not.toBeNull();
    expect(root.querySelector("wt-stop-screen, [data-server-status]")).toBeNull();

    answers[BOX] = {
      acceptingSales: false,
      term: 2,
      standing: "serving-primary",
      waitingFor: "bucket",
    };
    await round();
    const cover = root.querySelector("wt-stop-screen")!;
    expect(cover?.heading).toBe(t("server.cover.bucket.heading"));
    expect(root.querySelector("till-numeric-pad")).toBeNull();
    expect(el.shadowRoot!.querySelector("till-problem-report")?.triggerVisible).toBe(false);

    answers[BOX] = { acceptingSales: true, term: 2, standing: "serving-primary" };
    cover.querySelector("wt-icon-button")!.shadowRoot!.querySelector("button")!.click();
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    await vi.waitFor(() => expect(router.waiting).toBe(false));
    await flush(el);
    expect(root.querySelector("wt-stop-screen")).toBeNull();
    expect(root.querySelector("till-numeric-pad")).not.toBeNull();
  });

  it("loads the till setup and roster after the box was unavailable on page load", async () => {
    const answers: Record<string, object> = {};
    const getTill = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.waiting_sales" })
      .mockResolvedValue(till);
    const listStaff = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.waiting_sales" })
      .mockResolvedValue([{ personId: "p1", displayName: "Ana" }]);
    const { root, round } = await mountLock(answeringFetch(answers), { getTill, listStaff });
    await round();
    await round();
    answers[BOX] = { acceptingSales: true, term: 1 };
    await round();
    expect(getTill).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(root.querySelector(".roster")?.textContent).toContain("Ana"));
  });

  it("restores the cached disk-full warning when a box takes sales again", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    onTestFinished(() => void vi.useRealTimers());
    const answers: Record<string, object> = {};
    const { el, root, round } = await mountLock(answeringFetch(answers), {
      getDeviceEquipment: vi.fn().mockResolvedValue(diskStopEquipment),
    });
    const disk = () => el.shadowRoot!.querySelector("wt-stop-screen");
    await vi.advanceTimersByTimeAsync(15_000);
    await flush(el);
    expect(disk()).not.toBeNull();
    await round();
    expect(disk()).not.toBeNull();
    await round();
    const cover = root.querySelector("wt-stop-screen")!;
    expect(cover.ariaLabel).toBe(t("server.none_answering"));
    expect(cover.querySelector("wt-banner")?.message).toBe(t("server.none_answering"));
    expect(disk()).toBeNull();

    answers[BOX] = { acceptingSales: true, term: 1 };
    await round();
    expect(disk()?.shadowRoot?.querySelector("dialog:modal")).toBeTruthy();
    expect(root.querySelector("wt-stop-screen")).toBeNull();
  });

  it("leaves PIN entry available when a selling box waits for someone to confirm its time", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    onTestFinished(() => void vi.useRealTimers());
    const { router, root, round } = await mountLock(
      answeringFetch({ [BOX]: { acceptingSales: true, term: 2, nodeId: "b" } }),
      {
        getDeviceEquipment: vi.fn().mockResolvedValue({
          roles: [],
          notices: [
            {
              owner: "box-clock",
              key: "clock.unconfirmed",
              code: "clock.unconfirmed",
              severity: "error",
              params: { agreed: 1, cause: "start" },
            },
          ],
        }),
      },
    );
    await round();
    await round();
    expect(router.waiting).toBe(false);
    expect(root.querySelector("wt-stop-screen, [data-server-status]")).toBeNull();
    await vi.advanceTimersByTimeAsync(15_000);
    await vi.waitFor(() => expect(root.querySelector("[data-clock-notice]")).not.toBeNull());
    root.querySelector<HTMLElement>('.operator-button[data-person="p1"]')!.click();
    await vi.waitFor(() => expect(root.querySelector("till-numeric-pad")).not.toBeNull());
  });

  it("keeps the kitchen display's own screen through two failed probes", async () => {
    const { el, router, root, round } = await mountLock(probeFetch(), {
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "kds" }),
    });
    await round();
    await round();
    expect(router.salesWait?.reason).toBe("unreachable");
    el.requestUpdate();
    await flush(el);
    expect(root.querySelector("wt-stop-screen")).toBeNull();
    expect(root.querySelector("[data-first-read-retry]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("till-problem-report")?.triggerVisible).toBe(true);
  });

  it("draws no cover on a two-box till whose main box takes sales", async () => {
    const { router, root, round } = await mountLock(
      answeringFetch({
        [BOX]: { acceptingSales: true, term: 2, nodeId: "b" },
        [CLOUD]: { acceptingSales: false, term: 2, nodeId: "c" },
      }),
      {
        getTill: vi.fn().mockResolvedValue({
          ...till,
          servers: [{ nodeId: "c", url: CLOUD, standing: "serving-secondary" }],
        }),
      },
    );
    await round();
    expect(router.statuses().map((s) => s.state)).toEqual(["primary", "standby"]);
    expect(router.waiting).toBe(false);
    expect(root.querySelector("wt-stop-screen, [data-server-status]")).toBeNull();
  });
});

describe("the main-server strip", () => {
  const ORIGIN = "https://waitron.local";
  const MAIN = "https://box-a.waitron.local";
  const SPARE = "https://box-b.waitron.local";
  const T0 = Date.UTC(2026, 10, 14, 21, 0);
  const bothServers = [
    { nodeId: "a", url: MAIN, standing: "serving-primary" as const },
    { nodeId: "b", url: SPARE, standing: "serving-secondary" as const },
  ];

  let answering: { main: boolean; spare: boolean };
  let originalLocale = currentLocale();

  beforeEach(() => {
    originalLocale = currentLocale();
    setLocale("en");
    vi.useFakeTimers({ now: T0 });
    answering = { main: false, spare: true };
  });
  afterEach(() => {
    vi.useRealTimers();
    setLocale(originalLocale);
  });

  function venueFetch(): typeof fetch {
    return vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith(MAIN) && answering.main)
        return Response.json({ acceptingSales: false, term: 1, nodeId: "a" });
      if (url.startsWith(SPARE) && answering.spare)
        return Response.json({ acceptingSales: false, term: 1, nodeId: "b" });
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
  }

  async function settle(el: TillApp): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
    await el.updateComplete;
  }

  async function mount(
    servers: {
      nodeId: string;
      url: string;
      standing: "serving-primary" | "serving-secondary";
    }[] = bothServers,
    overrides: Record<string, unknown> = {},
  ) {
    const fetchImpl = venueFetch();
    const router = new ServerRouter({ origin: ORIGIN, fetchImpl, storage: memoryStorage() });
    const api = stubApi({ getTill: vi.fn().mockResolvedValue({ ...till, servers }), ...overrides });
    const { el } = await mountWidget<TillApp>("till-app", { api, router });
    await settle(el);
    return { el, router, fetchImpl };
  }

  /** The next fetch stays pending until the returned function fails it. */
  function holdNextFetch(fetchImpl: typeof fetch): () => void {
    let fail!: (reason: Error) => void;
    vi.mocked(fetchImpl).mockImplementationOnce(
      () =>
        new Promise<Response>((_resolve, reject) => {
          fail = reject;
        }),
    );
    return () => fail(new TypeError("Failed to fetch"));
  }

  async function signIn(el: TillApp, permissions: string[]): Promise<void> {
    emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions });
    await settle(el);
  }

  /** A probe round now finds the main server silent, then the clock moves on by `ms`. */
  async function silentFor(el: TillApp, router: ServerRouter, ms: number): Promise<void> {
    await router.probeNow();
    await settle(el);
    await vi.advanceTimersByTimeAsync(ms);
    await el.updateComplete;
  }

  type Strip = TillMainServerStrip;
  const shellStrip = (el: TillApp) => el.shadowRoot!.querySelector<Strip>("till-main-server-strip");
  const lockStrip = (el: TillApp) =>
    lock(el)!.shadowRoot!.querySelector<Strip>("till-main-server-strip");
  const waitingLine = (el: TillApp) =>
    [
      ...el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-banner"]>(
        "wt-banner[data-server-notice]",
      ),
    ].find((banner) => banner.message === t("server.waiting_sales"));
  async function switchControl(strip: Strip): Promise<HTMLButtonElement> {
    await strip.updateComplete;
    const button =
      strip.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "[data-switch-to-spare]",
      )!;
    await button.updateComplete;
    return button.shadowRoot!.querySelector("button")!;
  }
  const press = (strip: Strip) =>
    strip.dispatchEvent(new CustomEvent("switch-to-spare", { bubbles: true, composed: true }));

  it("shows the main-server strip after 20 seconds of silence, not before", async () => {
    const { el, router } = await mount();
    await signIn(el, ["node.manage"]);
    await silentFor(el, router, 19_900);
    expect(shellStrip(el)).toBeNull();
    expect(waitingLine(el)).toBeDefined();
    await vi.advanceTimersByTimeAsync(100);
    await el.updateComplete;
    expect(shellStrip(el)).not.toBeNull();
    expect(shellStrip(el)!.spareAnswering).toBe(true);
    expect(waitingLine(el)).toBeUndefined();
  });

  it("hands both the strip and the sign-in panel the time the silence began, and both draw it as a panel", async () => {
    const { el, router } = await mount();
    await router.probeNow();
    await silentFor(el, router, 19_900);
    const cover = () => lock(el)!.shadowRoot!.querySelector("wt-stop-screen");
    expect(cover()).not.toBeNull();
    await vi.advanceTimersByTimeAsync(100);
    await settle(el);
    expect(cover()).toBeNull();
    expect(lockStrip(el)!.panel).toBe(true);
    expect(lockStrip(el)!.silentSince).toBe(T0);
    expect(el.shadowRoot!.querySelector("till-problem-report")?.triggerVisible).toBe(true);
    await signIn(el, ["node.manage"]);
    expect(shellStrip(el)!.panel).toBe(true);
    expect(shellStrip(el)!.silentSince).toBe(T0);
  });

  it("blocks the signed-in till during silence and returns to the same unsent basket", async () => {
    const { el, router } = await mount();
    await signIn(el, ["node.manage"]);
    const sale = counter(el)!;
    sale.store.addProduct(coffee, "2");
    await settle(el);

    await silentFor(el, router, 20_000);
    const panel = shellStrip(el)!;
    await panel.updateComplete;
    const overlay = panel.shadowRoot!.querySelector("dialog");
    expect(overlay?.matches(":modal")).toBe(true);
    expect(dialogOpenUnder(el)).toBe(true);
    const cancel = new Event("cancel", { cancelable: true });
    overlay!.dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true);

    answering.main = true;
    await router.probeNow();
    await settle(el);
    expect(shellStrip(el)).toBeNull();
    expect(dialogOpenUnder(el)).toBe(false);
    expect(counter(el)).toBe(sale);
    expect(counter(el)!.store.lines.map(({ quantity }) => quantity.toString())).toEqual(["2"]);
  });

  it("counts the last contact on the strip and the sign-in panel from the main box's last answer", async () => {
    answering.main = true;
    const { el, router } = await mount();
    await router.probeNow();
    await vi.advanceTimersByTimeAsync(4_900);
    answering.main = false;
    await vi.advanceTimersByTimeAsync(100);
    await router.probeNow();
    expect(router.mainSilentSince).toBe(T0 + 5_000);
    expect(router.mainLastAnsweredAt).toBe(T0);
    await vi.advanceTimersByTimeAsync(55_000);
    await settle(el);
    const lastContact = (strip: Strip) =>
      strip.shadowRoot!.querySelector("[data-last-contact]")!.textContent!.trim();
    const expectedAge = () =>
      fill(t("server.last_contact_ago"), {
        ago: currentLocale().startsWith("es") ? "hace 1 min" : "1 min ago",
      });
    expect(lockStrip(el)!.lastAnsweredAt).toBe(T0);
    await lockStrip(el)!.updateComplete;
    expect(lastContact(lockStrip(el)!)).toBe(expectedAge());
    await signIn(el, ["node.manage"]);
    expect(shellStrip(el)!.lastAnsweredAt).toBe(T0);
    await shellStrip(el)!.updateComplete;
    expect(lastContact(shellStrip(el)!)).toBe(expectedAge());
  });

  it("a till attached to a router already silent shows the strip 20 seconds after the silence began", async () => {
    const router = new ServerRouter({
      origin: ORIGIN,
      fetchImpl: venueFetch(),
      storage: memoryStorage(),
    });
    router.setServers(bothServers);
    await router.probeNow();
    expect(router.mainSilentSince).toBe(T0);
    await vi.advanceTimersByTimeAsync(5_000);
    const api = stubApi({ getTill: vi.fn().mockResolvedValue({ ...till, servers: bothServers }) });
    const { el } = await mountWidget<TillApp>("till-app", { api, router });
    await settle(el);
    await router.probeNow();
    await vi.advanceTimersByTimeAsync(14_800);
    await router.probeNow();
    await el.updateComplete;
    expect(router.mainSilentSince).toBe(T0);
    expect(lockStrip(el)).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    await el.updateComplete;
    expect(lockStrip(el)).not.toBeNull();
  });

  it("a till put back on the page during silence shows the strip 20 seconds after the silence began", async () => {
    const { el, router } = await mount();
    await silentFor(el, router, 5_000);
    const host = el.parentElement!;
    el.remove();
    host.append(el);
    await settle(el);
    await vi.advanceTimersByTimeAsync(14_800);
    await router.probeNow();
    await el.updateComplete;
    expect(lockStrip(el)).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    await el.updateComplete;
    expect(lockStrip(el)).not.toBeNull();
  });

  it("offers the spare’s sign-in page from the locked till and to signed-in staff", async () => {
    const locked = await mount();
    await silentFor(locked.el, locked.router, 20_000);
    expect(lockStrip(locked.el)!.showSwitch).toBe(true);
    locked.el.remove();

    const manager = await mount();
    await signIn(manager.el, ["node.manage"]);
    await silentFor(manager.el, manager.router, 20_000);
    expect(shellStrip(manager.el)!.showSwitch).toBe(true);
    manager.el.remove();

    const waiter = await mount();
    await signIn(waiter.el, ["payment.take"]);
    await silentFor(waiter.el, waiter.router, 20_000);
    const navigate = vi.fn();
    waiter.el.navigate = navigate;
    const outage = shellStrip(waiter.el)!;
    await outage.updateComplete;
    expect(outage.shadowRoot!.querySelector("[data-switch-to-spare]")).not.toBeNull();
    (await switchControl(outage)).click();
    await settle(waiter.el);
    const opened = new URL(navigate.mock.calls[0]![0] as string);
    expect(`${opened.origin}${opened.pathname}`).toBe(`${SPARE}/handover/emergency`);
  });

  it.each(["online", "silent recovery", "Pass box error", "short outage"])(
    "a kitchen display rereads its board as soon as the box answers after %s",
    async (recovery) => {
      const pass = recovery === "Pass box error";
      const read = vi.fn().mockResolvedValue(
        pass
          ? {
              board: passBoard(),
              stations: [],
              zones: null,
              display: { showNonPassStations: true },
            }
          : { stations: [] },
      );
      const servers = recovery === "silent recovery" ? [bothServers[1]!] : [];
      const { el, router, fetchImpl } = await mount(servers, {
        getTill: vi
          .fn()
          .mockResolvedValue({ ...till, servers, formFactor: kdsFormFactor, capabilities: [] }),
        getDeviceIdentity: vi.fn().mockResolvedValue({
          deviceId: "dev-1",
          formFactor: "kds",
          kitchenScreens: pass
            ? [{ kind: "pass", available: true, stations: [], zones: null }]
            : [stationScreen],
        }),
        [pass ? "getDevicePassBoard" : "getDeviceStationScreen"]: read,
      });
      expect(read).toHaveBeenCalled();
      if (recovery === "online") {
        read.mockReturnValueOnce(new Promise(() => undefined));
        station(el)!.live!.dispatchEvent(new Event("down"));
        await settle(el);
      }
      if (recovery === "short outage")
        vi.mocked(fetchImpl).mockImplementation(async () =>
          Response.json({ acceptingSales: true }),
        );
      router.start();
      onTestFinished(() => router.stop());
      await vi.advanceTimersByTimeAsync(recovery === "silent recovery" ? 16000 : 5000);
      if (recovery === "silent recovery") expect(router.noBoxAnswering).toBe(false);
      expect(router.refusesNewRequests).toBe(recovery !== "short outage");
      read.mockClear();
      if (pass) {
        vi.mocked(fetchImpl).mockResolvedValueOnce(new Response(null, { status: 503 }));
        await router.checkNow();
        await settle(el);
        expect(read).not.toHaveBeenCalled();
      }
      vi.mocked(fetchImpl).mockImplementation(async () => Response.json({ acceptingSales: true }));
      if (recovery === "online" || recovery === "short outage") {
        const fail = recovery === "online" ? holdNextFetch(fetchImpl) : undefined;
        if (fail) void router.probeNow();
        window.dispatchEvent(new Event("online"));
        fail?.();
      } else if (recovery === "silent recovery") await vi.advanceTimersByTimeAsync(5000);
      else await router.checkNow();
      await settle(el);
      expect(router.refusesNewRequests).toBe(false);
      expect(read).toHaveBeenCalledOnce();
    },
  );

  it("a kitchen display shows the strip without the switch", async () => {
    const { el, router } = await mount(bothServers, {
      getTill: vi.fn().mockResolvedValue({
        ...till,
        cloudEmergency: { address: "https://emergency.example.test" },
        servers: bothServers,
        formFactor: kdsFormFactor,
        capabilities: [],
      }),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "dev-1",
        formFactor: "kds",
        kitchenScreens: [stationScreen],
      }),
      getDeviceStationScreen: vi.fn().mockResolvedValue({ stations: [] }),
    });
    expect((el as unknown as { deviceMode: boolean }).deviceMode).toBe(true);
    await silentFor(el, router, 20_000);
    expect(shellStrip(el)).not.toBeNull();
    expect(shellStrip(el)!.showSwitch).toBe(false);
    expect(shellStrip(el)!.showCloud).toBe(true);
    expect(shellStrip(el)!.panel).toBe(false);
  });

  it("a press while the main server is silent opens the spare's switch page with the way back", async () => {
    const { el, router } = await mount();
    await signIn(el, ["node.manage"]);
    const navigate = vi.fn();
    el.navigate = navigate;
    await silentFor(el, router, 20_000);
    press(shellStrip(el)!);
    await settle(el);
    expect(navigate).toHaveBeenCalledTimes(1);
    const opened = new URL(navigate.mock.calls[0]![0] as string);
    expect(`${opened.origin}${opened.pathname}`).toBe(`${SPARE}/handover/emergency`);
    expect(opened.searchParams.get("back")).toBe(location.href);
    expect(shellStrip(el)!.refused).toBe(false);
  });

  it.each(["locked", "signed in"])(
    "disables the %s switch button while checking the main box",
    async (entry) => {
      const { el, router, fetchImpl } = await mount();
      const navigate = vi.fn();
      el.navigate = navigate;
      if (entry === "signed in") await signIn(el, ["node.manage"]);
      await silentFor(el, router, 20_000);
      const strip = (entry === "locked" ? lockStrip(el) : shellStrip(el))!;
      const button = await switchControl(strip);
      const failProbe = holdNextFetch(fetchImpl);
      button.click();
      await settle(el);

      expect((await switchControl(strip)).getAttribute("aria-disabled")).toBe("true");
      expect(button.getAttribute("aria-busy")).toBe("true");
      expect(button.querySelector("wt-spinner")).not.toBeNull();
      button.click();
      failProbe();
      await settle(el);
      expect(navigate).toHaveBeenCalledOnce();
      expect((await switchControl(strip)).hasAttribute("aria-disabled")).toBe(false);
    },
  );

  it("a waiter who stays with an unsent basket can press Switch again", async () => {
    const { el, router } = await mount();
    await signIn(el, ["payment.take"]);
    const sale = counter(el)!;
    sale.store.addProduct(coffee, "2");
    const leave = new Event("beforeunload", { cancelable: true });
    const navigate = vi.fn(() => window.dispatchEvent(leave));
    el.navigate = navigate;

    await silentFor(el, router, 20_000);
    const strip = shellStrip(el)!;
    (await switchControl(strip)).click();
    await settle(el);

    expect(leave.defaultPrevented).toBe(true);
    expect(sale.store.lines[0]!.quantity).toBe("2");
    expect((await switchControl(strip)).hasAttribute("aria-disabled")).toBe(false);
    (await switchControl(strip)).click();
    await settle(el);
    expect(navigate).toHaveBeenCalledTimes(2);
  });

  it("allows switching during a new outage if the first switch left the till open", async () => {
    const { el, router } = await mount();
    const navigate = vi.fn();
    el.navigate = navigate;
    await silentFor(el, router, 20_000);
    (await switchControl(lockStrip(el)!)).click();
    await settle(el);
    expect(navigate).toHaveBeenCalledOnce();

    answering.main = true;
    await router.probeNow();
    await settle(el);
    expect(lockStrip(el)).toBeNull();

    answering.main = false;
    await silentFor(el, router, 20_000);
    const button = await switchControl(lockStrip(el)!);
    expect(button.hasAttribute("aria-disabled")).toBe(false);
    button.click();
    await settle(el);
    expect(navigate).toHaveBeenCalledTimes(2);
  });

  it("a press does not navigate when the spare stops answering during the final probe", async () => {
    const { el, router, fetchImpl } = await mount();
    const navigate = vi.fn();
    el.navigate = navigate;
    await silentFor(el, router, 20_000);
    const failProbe = holdNextFetch(fetchImpl);
    press(lockStrip(el)!);
    answering.spare = false;
    await router.probeNow();
    await settle(el);
    expect(router.spare?.answering).toBe(false);
    failProbe();
    await settle(el);
    expect(navigate).not.toHaveBeenCalled();
    expect(lockStrip(el)!.spareAnswering).toBe(false);
  });

  it("a till removed during the final probe does not navigate", async () => {
    const { el, router, fetchImpl } = await mount();
    const navigate = vi.fn();
    el.navigate = navigate;
    await silentFor(el, router, 20_000);
    const failProbe = holdNextFetch(fetchImpl);
    press(lockStrip(el)!);
    el.remove();
    failProbe();
    await settle(el);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("a page hidden during the final probe does not navigate when it is shown again", async () => {
    const { el, router, fetchImpl } = await mount();
    const navigate = vi.fn();
    el.navigate = navigate;
    await silentFor(el, router, 20_000);
    const failProbe = holdNextFetch(fetchImpl);
    press(lockStrip(el)!);
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    failProbe();
    await settle(el);
    expect(navigate).not.toHaveBeenCalled();
    expect((await switchControl(lockStrip(el)!)).hasAttribute("aria-disabled")).toBe(false);
  });

  it("a till whose router is replaced during the final probe does not navigate", async () => {
    const { el, router, fetchImpl } = await mount();
    const navigate = vi.fn();
    el.navigate = navigate;
    await silentFor(el, router, 20_000);
    const failProbe = holdNextFetch(fetchImpl);
    press(lockStrip(el)!);
    el.router = new ServerRouter({
      origin: ORIGIN,
      fetchImpl: venueFetch(),
      storage: memoryStorage(),
    });
    await settle(el);
    failProbe();
    await settle(el);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("a till whose router moves to another server during the final probe does not navigate", async () => {
    const { el, router, fetchImpl } = await mount();
    const navigate = vi.fn();
    el.navigate = navigate;
    await silentFor(el, router, 20_000);
    const failProbe = holdNextFetch(fetchImpl);
    press(lockStrip(el)!);
    router.dispatchEvent(
      new CustomEvent("server-changed", { detail: { from: ORIGIN, to: router.spare!.url } }),
    );
    await settle(el);
    failProbe();
    await settle(el);
    expect(navigate).not.toHaveBeenCalled();
  });

  it.each(["lock", "shell"])(
    "a till that reaches no server shows no switch on the %s",
    async (screen) => {
      answering.spare = false;
      const { el, router } = await mount();
      if (screen === "shell") await signIn(el, ["node.manage"]);
      await silentFor(el, router, 20_000);
      const strip = screen === "lock" ? lockStrip(el) : shellStrip(el);
      expect(strip).not.toBeNull();
      expect(strip!.spareAnswering).toBe(false);
      await strip!.updateComplete;
      expect(strip!.shadowRoot!.textContent).toContain(t("server.none_answering"));
      expect(strip!.shadowRoot!.querySelector("[data-switch-to-spare]")).toBeNull();
    },
  );

  it("a venue with no spare shows the WiFi line and no strip", async () => {
    const { el, router } = await mount([bothServers[0]!]);
    await signIn(el, ["node.manage"]);
    await silentFor(el, router, 20_000);
    expect(router.spare).toBeUndefined();
    expect(shellStrip(el)).toBeNull();
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        "wt-banner[data-server-notice]",
      )?.message,
    ).toBe(t("server.none_answering"));
  });

  const entrance = { address: "https://emergency.example.test" };
  const dialog = (el: TillApp) => el.shadowRoot!.querySelector("till-cloud-emergency-dialog");
  const cloudPress = (strip: Strip) =>
    strip.dispatchEvent(new CustomEvent("start-in-cloud", { bubbles: true, composed: true }));
  const mountCloud = (servers = bothServers) =>
    mount(servers, {
      getTill: vi.fn().mockResolvedValue({ ...till, servers, cloudEmergency: entrance }),
    });

  it("offers Cloud on a locked one-box till only after 20 seconds of observed silence", async () => {
    const { el, router } = await mountCloud([bothServers[0]!]);
    await silentFor(el, router, 19_900);
    expect(lockStrip(el)).toBeNull();
    await vi.advanceTimersByTimeAsync(100);
    await el.updateComplete;
    expect(lockStrip(el)!.showCloud).toBe(true);
    expect(lockStrip(el)!.spareAnswering).toBe(false);
    cloudPress(lockStrip(el)!);
    await settle(el);
    expect(dialog(el)).not.toBeNull();
  });

  it.each([
    { permissions: [] },
    { permissions: ["payment.take"] },
    { permissions: ["node.manage"] },
  ])("offers Cloud to signed-in staff with $permissions permissions", async ({ permissions }) => {
    const { el, router } = await mountCloud();
    await signIn(el, permissions);
    await silentFor(el, router, 20_000);
    expect(shellStrip(el)!.showCloud).toBe(true);
    expect(shellStrip(el)!.showSwitch).toBe(true);
  });

  it("shows a neutral refusal when the main returns during the Cloud precheck", async () => {
    const { el, router } = await mountCloud([bothServers[0]!]);
    await silentFor(el, router, 20_000);
    answering.main = true;
    cloudPress(lockStrip(el)!);
    await settle(el);
    expect(dialog(el)).toBeNull();
    await vi.waitFor(() => expect(lockStrip(el)!.cloudRefused).toBe(true));
    await lockStrip(el)!.updateComplete;
    expect(lockStrip(el)!.shadowRoot!.textContent).toContain(t("cloud_emergency.main_answering"));
  });

  it("does not open Cloud after the server changes during its busy precheck", async () => {
    const { el, router, fetchImpl } = await mountCloud();
    await silentFor(el, router, 20_000);
    const failProbe = holdNextFetch(fetchImpl);
    cloudPress(lockStrip(el)!);
    await settle(el);
    expect(lockStrip(el)!.cloudBusy).toBe(true);
    router.dispatchEvent(
      new CustomEvent("server-changed", { detail: { from: ORIGIN, to: SPARE } }),
    );
    failProbe();
    await settle(el);
    expect(dialog(el)).toBeNull();
    expect(lockStrip(el)!.cloudBusy).toBe(false);
  });

  it("navigates only from Open here and closes the dialog on recovery or a cleared entrance", async () => {
    const { el, router } = await mountCloud();
    const navigate = vi.fn();
    el.navigate = navigate;
    await silentFor(el, router, 20_000);
    cloudPress(lockStrip(el)!);
    await settle(el);
    expect(dialog(el)).not.toBeNull();
    expect(navigate).not.toHaveBeenCalled();
    dialog(el)!.dispatchEvent(
      new CustomEvent("open-cloud-emergency", { bubbles: true, composed: true }),
    );
    expect(navigate).toHaveBeenCalledWith(entrance.address);
    answering.main = true;
    await router.probeNow();
    await settle(el);
    expect(dialog(el)).toBeNull();
    answering.main = false;
    await silentFor(el, router, 20_000);
    cloudPress(lockStrip(el)!);
    await settle(el);
    expect(dialog(el)).not.toBeNull();
    el.cloudEmergency = undefined;
    await el.updateComplete;
    expect(dialog(el)).toBeNull();
  });

  it("opens Cloud from a signed-in till's strip and closes it from its Close button", async () => {
    const { el, router } = await mountCloud();
    await signIn(el, ["payment.take"]);
    await silentFor(el, router, 20_000);
    cloudPress(shellStrip(el)!);
    await settle(el);
    expect(dialog(el)).not.toBeNull();
    const closed = new Promise<Event>((resolve) =>
      el.addEventListener("close-cloud-emergency", resolve, { once: true }),
    );
    dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-close]")!.click();
    await closed;
    await el.updateComplete;
    expect(dialog(el)).toBeNull();
  });

  it("a press while the main server answers shows the refusal, does not navigate, and clears when it answers again", async () => {
    const { el, router } = await mount();
    const navigate = vi.fn();
    el.navigate = navigate;
    await silentFor(el, router, 20_000);
    answering.main = true;
    press(lockStrip(el)!);
    await settle(el);
    expect(lockStrip(el)!.refused).toBe(true);
    expect((await switchControl(lockStrip(el)!)).hasAttribute("aria-disabled")).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
    await router.probeNow();
    await settle(el);
    expect(lockStrip(el)).toBeNull();
    answering.main = false;
    await silentFor(el, router, 20_000);
    expect(lockStrip(el)!.refused).toBe(false);
  });
});

it("opts into native system text scaling where supported", () => {
  const page = new DOMParser().parseFromString(indexHtml, "text/html");
  expect(page.querySelector('meta[name="text-scale"]')?.getAttribute("content")).toBe("scale");
});
