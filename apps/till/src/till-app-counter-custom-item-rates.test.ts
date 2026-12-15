import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WtCombobox } from "@waitron/ui";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { TillCustomItemRatesDialog } from "./widgets/custom-item-rates-dialog.js";
import type { TillApi } from "./api/client.js";
import type { ZoneOffers } from "./api/menu-api.js";
import { cleanupWidgets, mountWidget, startCounterBasket } from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import { answeredPartyAllergy } from "../test/answered-party-allergy.js";
import {
  billOf,
  emit,
  flush,
  invoiceOf,
  lock,
  offers,
  openTable,
  resetBillPayDrafts,
  stubApi,
  tableOrder,
  till,
} from "../test/bill-pay-app.js";

const RATES = ["0.00", "4.00", "10.00", "21.00"];
const HIDDEN = "22222222-2222-4222-8222-222222222222";
const L1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const L2 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";

const withDining = (dining: NonNullable<ZoneOffers["context"]["dining"]>): ZoneOffers => ({
  ...offers,
  context: { ...offers.context, dining },
});
const tillChoice = withDining({ policy: "till_choice", startsAs: "eat_in" });

let previous = currentLocale();
beforeEach(() => {
  previous = currentLocale();
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(previous);
});

const noDeadEnds = () => vi.fn().mockResolvedValue({ sends: false, deadEnds: [], stations: [] });

async function counterApp(options: { offers?: ZoneOffers; api?: Record<string, unknown> } = {}) {
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({ ...till, takeawayVat: true, takeawayVatRates: RATES }),
    listStations: vi.fn().mockResolvedValue([]),
    listDefaultZoneOffers: vi.fn().mockResolvedValue(options.offers ?? tillChoice),
    recordSale: vi.fn().mockResolvedValue(invoiceOf("12.50")),
    parkOrder: vi.fn().mockResolvedValue({ id: "wo-1", orderNumber: 5 }),
    askSaleDeadEnds: noDeadEnds(),
    switchDining: vi.fn(async (_id: string, _dining: string, revision: number) => ({
      revision: revision + 1,
    })),
    ...options.api,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", {
    personId: "p1",
    displayName: "Alex",
    permissions: ["order.custom_item"],
  });
  await flush(el);
  const counter = () => el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  await startCounterBasket(el);
  return { el, api: api as TillApi, counter };
}

const cake = { name: "Birthday cake", unitPriceGross: "12.50", takeawayRateBp: null };
const wine = { name: "Bottle of Rioja", unitPriceGross: "24.00", takeawayRateBp: null };

function addCake(counter: TillCounterScreen, custom: typeof cake = cake) {
  expect(counter.store.addCustomItem({ ...custom }, null)).toBe(true);
}

const ratesDialog = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillCustomItemRatesDialog>("till-custom-item-rates-dialog");

async function ratesReady(el: TillApp): Promise<TillCustomItemRatesDialog> {
  await flush(el);
  const dialog = ratesDialog(el)!;
  expect(dialog).not.toBeNull();
  await dialog.updateComplete;
  await dialog.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return dialog;
}

const askedNames = (dialog: TillCustomItemRatesDialog) =>
  [...dialog.shadowRoot!.querySelectorAll<WtCombobox>('wt-combobox[name="takeawayRate"]')].map(
    (field) => field.label,
  );

async function chooseRates(el: TillApp, dialog: TillCustomItemRatesDialog, rates: string[]) {
  const fields = dialog.shadowRoot!.querySelectorAll<WtCombobox>(
    'wt-combobox[name="takeawayRate"]',
  );
  rates.forEach((value, index) =>
    fields[index]!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
    ),
  );
  await dialog.updateComplete;
  dialog.shadowRoot!.querySelector<HTMLElement>("[data-rates-choose]")!.click();
  await flush(el, 6);
}

async function cancelRates(el: TillApp, dialog: TillCustomItemRatesDialog) {
  dialog.shadowRoot!.querySelector<HTMLElement>("[data-rates-cancel]")!.click();
  await expect.poll(() => ratesDialog(el)).toBeNull();
  await flush(el);
}

const tender = (counter: TillCounterScreen) =>
  counter.shadowRoot!.querySelector("till-tender-pay")!;

function checkBeforeTender(counter: TillCounterScreen, answers: boolean[]) {
  emit(tender(counter), "check-before-tender", {
    resolve: (proceed: boolean) => answers.push(proceed),
  });
}

async function confirmDining(el: TillApp) {
  await flush(el);
  expect(ratesDialog(el)).toBeNull();
  const sheet = el.shadowRoot!.querySelector("till-late-send-dialog")!.shadowRoot!;
  sheet.querySelector<HTMLElement>("[data-confirm]")!.click();
  await flush(el);
}

async function takeAway(el: TillApp, counter: TillCounterScreen) {
  emit(counter, "dining-change", { dining: "takeaway" });
  await flush(el);
  expect(counter.store.dining).toBe("takeaway");
}

describe("a takeaway basket's custom item with no rate, before the customer pays", () => {
  it("checks the route before asking for a rate and checks again after Cancel", async () => {
    const { el, api, counter } = await counterApp();
    addCake(counter());
    await takeAway(el, counter());
    const answers: boolean[] = [];

    checkBeforeTender(counter(), answers);
    await confirmDining(el);
    const dialog = await ratesReady(el);
    expect(askedNames(dialog)).toEqual(["Birthday cake"]);
    expect(answers).toEqual([]);
    await cancelRates(el, dialog);
    expect(answers).toEqual([false]);
    expect(api.askSaleDeadEnds).toHaveBeenCalledTimes(1);
    expect(api.recordSale).not.toHaveBeenCalled();
    expect(counter().store.lines[0]!.custom).toEqual(cake);

    checkBeforeTender(counter(), answers);
    await confirmDining(el);
    await chooseRates(el, await ratesReady(el), ["21.00"]);
    expect(answers).toEqual([false, true]);
    expect(ratesDialog(el)).toBeNull();
    expect(api.askSaleDeadEnds).toHaveBeenCalledTimes(2);
    expect(api.askSaleDeadEnds).toHaveBeenLastCalledWith(
      expect.objectContaining({
        dining: "takeaway",
        lines: [{ custom: cake, quantity: "1", makeAt: null }],
      }),
    );
    expect(counter().store.lines[0]!.custom).toEqual({ ...cake, takeawayRateBp: 2100 });
  });

  it("the Counter's Pay asks before the payment window saves anything, then saves it with the rate", async () => {
    const { el, api, counter } = await counterApp();
    addCake(counter());
    await takeAway(el, counter());
    const pay = tender(counter()).shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!;

    pay.click();
    await confirmDining(el);
    await cancelRates(el, await ratesReady(el));
    expect(api.parkOrder).not.toHaveBeenCalled();

    pay.click();
    await confirmDining(el);
    await chooseRates(el, await ratesReady(el), ["21.00"]);
    expect(api.parkOrder).toHaveBeenCalledOnce();
    expect(vi.mocked(api.parkOrder).mock.calls[0]![0]).toMatchObject({
      dining: "takeaway",
      lines: [{ custom: { ...cake, takeawayRateBp: 2100 }, quantity: "1", makeAt: null }],
    });
  });

  it("a basket made takeaway by the menu read's way asks, and pays at the rate chosen", async () => {
    const { el, api, counter } = await counterApp();
    addCake(counter());
    counter().store.setDiningStart({ policy: "takeaway", startsAs: "takeaway" });
    await flush(el);
    expect(counter().store.dining).toBe("takeaway");
    const answers: boolean[] = [];
    checkBeforeTender(counter(), answers);
    await chooseRates(el, await ratesReady(el), ["21.00"]);
    expect(answers).toEqual([true]);

    emit(counter(), "confirm-payment", { method: "cash", amount: "20" });
    await flush(el);
    expect(ratesDialog(el)).toBeNull();
    const [lines, , , , , , , , dining] = vi.mocked(api.recordSale).mock.calls[0]!;
    expect(dining).toBe("takeaway");
    expect(lines).toEqual([
      { custom: { ...cake, takeawayRateBp: 2100 }, quantity: "1", makeAt: null },
    ]);
  });

  it("a rate chosen, then the basket eaten here, sends no rate", async () => {
    const { el, api, counter } = await counterApp();
    addCake(counter());
    await takeAway(el, counter());
    const answers: boolean[] = [];
    checkBeforeTender(counter(), answers);
    await confirmDining(el);
    await chooseRates(el, await ratesReady(el), ["21.00"]);
    emit(counter(), "dining-change", { dining: "eat_in" });
    await flush(el);

    emit(counter(), "confirm-payment", { method: "cash", amount: "20" });
    await flush(el);
    const [lines, , , , , , , , dining] = vi.mocked(api.recordSale).mock.calls[0]!;
    expect(dining).toBe("eat_in");
    expect(lines).toEqual([{ custom: cake, quantity: "1", makeAt: null }]);
  });

  it("a basket with no custom item, or eaten here, is not asked", async () => {
    const { el, api, counter } = await counterApp();
    const answers: boolean[] = [];
    await takeAway(el, counter());
    checkBeforeTender(counter(), answers);
    await confirmDining(el);
    await flush(el);
    addCake(counter());
    emit(counter(), "dining-change", { dining: "eat_in" });
    await flush(el);
    checkBeforeTender(counter(), answers);
    await confirmDining(el);
    await flush(el);
    expect(ratesDialog(el)).toBeNull();
    expect(answers).toEqual([true, true]);
    expect(api.askSaleDeadEnds).toHaveBeenCalledTimes(2);
  });
});

describe("a takeaway basket's custom item with no rate, as it is sent", () => {
  it.each([
    ["a cash payment", "confirm-payment", { method: "cash", amount: "20" }],
    ["Park", "park-order", { label: undefined }],
  ])("%s asks first, Cancel sends nothing, and a rate sends it", async (_, event, detail) => {
    const { el, api, counter } = await counterApp();
    addCake(counter());
    await takeAway(el, counter());
    const sent = () =>
      event === "park-order"
        ? vi.mocked(api.parkOrder).mock.calls
        : vi.mocked(api.recordSale).mock.calls;

    emit(counter(), event, detail);
    await cancelRates(el, await ratesReady(el));
    expect(sent()).toEqual([]);

    emit(counter(), event, detail);
    await chooseRates(el, await ratesReady(el), ["10.00"]);
    expect(sent()).toHaveLength(1);
    const lines =
      event === "park-order" ? (sent()[0]![0] as { lines: unknown }).lines : sent()[0]![0];
    expect(lines).toEqual([
      { custom: { ...cake, takeawayRateBp: 1000 }, quantity: "1", makeAt: null },
    ]);
  });

  it("Place asks before it saves", async () => {
    const { el, api, counter } = await counterApp({
      offers: { ...tillChoice, context: { ...tillChoice.context, serviceMode: "ticket_then_pay" } },
    });
    addCake(counter());
    emit(counter(), "place-order");
    await flush(el);
    const sheet = el.shadowRoot!.querySelector("till-late-send-dialog");
    expect(sheet).not.toBeNull();
    sheet!.shadowRoot!.querySelectorAll<HTMLElement>("wt-choice-tile")[1]!.click();
    await confirmDining(el);
    await chooseRates(el, await ratesReady(el), ["4.00"]);
    expect(api.parkOrder).toHaveBeenCalledOnce();
    expect(vi.mocked(api.parkOrder).mock.calls[0]![0]).toMatchObject({
      dining: "takeaway",
      lines: [{ custom: { ...cake, takeawayRateBp: 400 }, quantity: "1", makeAt: null }],
    });
  });
});

/** A saved order eaten here as `GET /api/working-orders/:id` answers it. */
const saved = (lines: unknown[]) => ({
  zoneId: null,
  id: "wo-1",
  orderNumber: 5,
  revision: 2,
  total: "12.50",
  label: null,
  expectedEdit: null,
  invoiceType: "F2",
  dining: "eat_in",
  diningChoice: "open",
  discounts: [],
  kitchenNote: { scope: { workingOrderId: "wo-1" }, note: null, revision: 0, ownerRevision: 0 },
  lines,
});
const storedCake = {
  workingOrderLineId: L1,
  custom: true,
  productId: HIDDEN,
  name: "Birthday cake",
  unitPriceGross: "12.50",
  quantity: "1.000",
  makeAt: null,
};
const RATE_REQUIRED = {
  code: "order.custom_item_rate_required",
  status: 409,
  workingOrderId: "wo-1",
  lineIds: [L1],
};

async function savedApp(switchDining: ReturnType<typeof vi.fn>, lines: unknown[] = [storedCake]) {
  const updateWorkingOrder = vi.fn(async (_id: string, request: { revision: number }) => ({
    revision: request.revision + 1,
  }));
  const app = await counterApp({
    api: {
      retrieveWorkingOrder: vi.fn().mockResolvedValue(saved(lines)),
      getTabLines: vi.fn().mockResolvedValue({ revision: 2, lines: [] }),
      updateWorkingOrder,
      switchDining,
    },
  });
  emit(app.counter(), "retrieve-order", { id: "wo-1" });
  await flush(app.el);
  expect(app.counter().store.persisted).toBe(true);
  return { ...app, updateWorkingOrder };
}

describe("switching a saved order to takeaway with a custom item whose rate nobody chose", () => {
  it.each([true, false])(
    "continues to Pay only after reading back the takeaway rate on a saved order (read %s)",
    async (read) => {
      const switchDining = vi
        .fn()
        .mockRejectedValueOnce(RATE_REQUIRED)
        .mockResolvedValueOnce({ revision: 3 });
      const lines = [{ ...storedCake, makeAt: "kitchen" }];
      const { el, api, counter } = await savedApp(switchDining, lines);
      api.askSaleDeadEnds = vi.fn().mockResolvedValue({
        sends: true,
        needsPreparation: true,
        numbered: false,
        deadEnds: [],
        stations: [],
      });
      api.setWorkingOrderLabel = vi.fn().mockResolvedValue({ revision: 4 });
      vi.mocked(api.retrieveWorkingOrder).mockResolvedValue({
        ...saved(lines),
        dining: "takeaway",
        revision: 3,
      } as never);
      if (!read)
        vi.mocked(api.retrieveWorkingOrder).mockRejectedValueOnce(new TypeError("offline"));
      const answers: boolean[] = [];
      checkBeforeTender(counter(), answers);
      await flush(el);
      const sheet = el.shadowRoot!.querySelector("till-late-send-dialog")!.shadowRoot!;
      emit(sheet.querySelector("wt-input")!, "wt-change", { value: " Jo " });
      sheet.querySelectorAll<HTMLElement>("wt-choice-tile")[1]!.click();
      await flush(el);
      sheet.querySelector<HTMLElement>("[data-confirm]")!.click();
      const dialog = await ratesReady(el);
      expect(askedNames(dialog)).toEqual(["Birthday cake"]);
      await chooseRates(el, dialog, ["21.00"]);
      expect(counter().store.dining).toBe("takeaway");
      expect(api.retrieveWorkingOrder).toHaveBeenCalledTimes(2);
      if (!read) {
        expect(answers).toEqual([false]);
        expect(api.setWorkingOrderLabel).not.toHaveBeenCalled();
        return;
      }
      expect(api.setWorkingOrderLabel).toHaveBeenCalledExactlyOnceWith("wo-1", {
        label: "Jo",
        revision: 3,
        expectedEdit: null,
      });
      expect(answers).toEqual([true]);
    },
  );

  it("asks the item's rate by its name, switches again with it, and the order is takeaway", async () => {
    const switchDining = vi
      .fn()
      .mockRejectedValueOnce(RATE_REQUIRED)
      .mockResolvedValueOnce({ revision: 3 });
    const { el, api, counter } = await savedApp(switchDining);
    vi.mocked(api.retrieveWorkingOrder).mockResolvedValue({
      ...saved([storedCake]),
      dining: "takeaway",
      revision: 3,
    } as never);
    emit(counter(), "dining-change", { dining: "takeaway" });
    const dialog = await ratesReady(el);
    expect(askedNames(dialog)).toEqual(["Birthday cake"]);
    await chooseRates(el, dialog, ["21.00"]);

    expect(switchDining.mock.calls).toEqual([
      ["wo-1", "takeaway", 2, null],
      ["wo-1", "takeaway", 2, null, [{ lineId: L1, takeawayRateBp: 2100 }]],
    ]);
    expect(counter().store.dining).toBe("takeaway");
    expect(counter().store.revision).toBe(3);
    expect(el.shadowRoot!.querySelector(".error")).toBeNull();
  });

  it("asks two cakes rung apart one rate each, numbered, and switches with both", async () => {
    const switchDining = vi
      .fn()
      .mockRejectedValueOnce({ ...RATE_REQUIRED, lineIds: [L1, L2] })
      .mockResolvedValueOnce({ revision: 3 });
    const { el, counter } = await savedApp(switchDining, [
      storedCake,
      { ...storedCake, workingOrderLineId: L2 },
    ]);
    emit(counter(), "dining-change", { dining: "takeaway" });
    const dialog = await ratesReady(el);
    expect(askedNames(dialog)).toEqual(["Birthday cake (1)", "Birthday cake (2)"]);
    await chooseRates(el, dialog, ["21.00", "10.00"]);
    expect(switchDining.mock.calls[1]![4]).toEqual([
      { lineId: L1, takeawayRateBp: 2100 },
      { lineId: L2, takeawayRateBp: 1000 },
    ]);
  });

  it("gives every portion of one row the same rate", async () => {
    const portions = [L1, L2];
    const switchDining = vi
      .fn()
      .mockRejectedValueOnce({ ...RATE_REQUIRED, lineIds: portions })
      .mockResolvedValueOnce({ revision: 3 });
    const { el, counter } = await savedApp(switchDining);
    counter().store.lines[0]!.portionLineIds = portions;
    emit(counter(), "dining-change", { dining: "takeaway" });
    const dialog = await ratesReady(el);
    expect(askedNames(dialog)).toEqual(["Birthday cake"]);
    await chooseRates(el, dialog, ["10.00"]);
    expect(switchDining.mock.calls[1]![4]).toEqual([
      { lineId: L1, takeawayRateBp: 1000 },
      { lineId: L2, takeawayRateBp: 1000 },
    ]);
  });

  it("asks for an unsaved custom item beside it too, and the next save sends that item's rate", async () => {
    const switchDining = vi
      .fn()
      .mockRejectedValueOnce(RATE_REQUIRED)
      .mockResolvedValueOnce({ revision: 3 });
    const { el, counter, updateWorkingOrder } = await savedApp(switchDining);
    addCake(counter(), wine);
    await flush(el);
    emit(counter(), "dining-change", { dining: "takeaway" });
    const dialog = await ratesReady(el);
    expect(askedNames(dialog)).toEqual(["Birthday cake", "Bottle of Rioja"]);
    await chooseRates(el, dialog, ["21.00", "10.00"]);
    expect(switchDining.mock.calls[1]![4]).toEqual([{ lineId: L1, takeawayRateBp: 2100 }]);

    emit(counter(), "park-order", { label: undefined });
    await flush(el);
    expect(ratesDialog(el)).toBeNull();
    expect(updateWorkingOrder).toHaveBeenCalledOnce();
    expect(updateWorkingOrder.mock.calls[0]![1]).toMatchObject({
      dining: "takeaway",
      lines: [
        { workingOrderLineId: L1, custom: true },
        { custom: { ...wine, takeawayRateBp: 1000 }, quantity: "1", makeAt: null },
      ],
    });
  });

  it("Cancel leaves the order eaten here, its unsaved item unrated, and says nothing", async () => {
    const switchDining = vi.fn().mockRejectedValue(RATE_REQUIRED);
    const { el, counter } = await savedApp(switchDining);
    addCake(counter(), wine);
    emit(counter(), "dining-change", { dining: "takeaway" });
    await cancelRates(el, await ratesReady(el));
    expect(switchDining).toHaveBeenCalledOnce();
    expect(counter().store.dining).toBe("eat_in");
    expect(counter().store.revision).toBe(2);
    expect(counter().store.lines[1]!.custom).toEqual(wine);
    expect(el.shadowRoot!.querySelector(".error")).toBeNull();
  });

  it("another refusal of the second switch is shown as any refusal is", async () => {
    const switchDining = vi
      .fn()
      .mockRejectedValueOnce(RATE_REQUIRED)
      .mockRejectedValueOnce({ code: "order.dining_locked", status: 409, reason: "sent" });
    const { el, counter } = await savedApp(switchDining);
    emit(counter(), "dining-change", { dining: "takeaway" });
    await chooseRates(el, await ratesReady(el), ["21.00"]);
    expect(switchDining).toHaveBeenCalledTimes(2);
    expect(counter().store.dining).toBe("eat_in");
    expect(el.shadowRoot!.querySelector(".error")).not.toBeNull();
  });
});

describe("switching a table's bill to takeaway with a custom item whose rate nobody chose", () => {
  const listedCake = (id: string, portionGroup = "cake") => ({
    id,
    lineNo: id === L1 ? 1 : 2,
    stationId: null,
    changesAfterSending: null,
    movable: true,
    name: "Birthday cake",
    productId: HIDDEN,
    parentProductId: null,
    parentLineNo: null,
    quantity: "1.000",
    priceQuantity: "1.000",
    unitPrecision: 0,
    unitPriceGross: "12.50",
    servedAt: null,
    courseId: null,
    sentAt: null,
    firedAt: null,
    state: null,
    groupId: null,
    note: null,
    listId: null,
    menuItemId: null,
    portion: true,
    portionGroup,
    custom: true,
  });

  async function tableApp(
    switchDining: ReturnType<typeof vi.fn>,
    lines = [listedCake(L1), listedCake(L2)],
  ) {
    const api = stubApi({
      getTill: vi.fn().mockResolvedValue({ ...till, takeawayVat: true, takeawayVatRates: RATES }),
      listZoneOffers: vi.fn().mockResolvedValue(tillChoice),
      getPartyBills: vi.fn().mockResolvedValue([billOf({ diningChoice: "open", revision: 5 })]),
      getTabLines: vi.fn().mockResolvedValue({ revision: 5, lines }),
      switchDining,
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    Object.assign(api, answeredPartyAllergy(el));
    await openTable(el);
    await flush(el);
    return { el, api };
  }

  it("asks one rate for the item's portions, by its name, and switches again with it", async () => {
    const switchDining = vi
      .fn()
      .mockRejectedValueOnce({ ...RATE_REQUIRED, workingOrderId: "wo-4", lineIds: [L1, L2] })
      .mockResolvedValueOnce({ revision: 6 });
    const { el } = await tableApp(switchDining);
    emit(tableOrder(el), "dining-change", { dining: "takeaway" });
    const dialog = await ratesReady(el);
    expect(askedNames(dialog)).toEqual(["Birthday cake"]);
    await chooseRates(el, dialog, ["21.00"]);
    expect(switchDining).toHaveBeenCalledTimes(2);
    expect(switchDining.mock.calls[1]!.slice(0, 3)).toEqual(["wo-4", "takeaway", 5]);
    expect(switchDining.mock.calls[1]![4]).toEqual([
      { lineId: L1, takeawayRateBp: 2100 },
      { lineId: L2, takeawayRateBp: 2100 },
    ]);
  });

  it("asks two cakes rung apart one rate each, numbered, and switches with both", async () => {
    const switchDining = vi
      .fn()
      .mockRejectedValueOnce({ ...RATE_REQUIRED, workingOrderId: "wo-4", lineIds: [L1, L2] })
      .mockResolvedValueOnce({ revision: 6 });
    const { el } = await tableApp(switchDining, [listedCake(L1, "a"), listedCake(L2, "b")]);
    emit(tableOrder(el), "dining-change", { dining: "takeaway" });
    const dialog = await ratesReady(el);
    expect(askedNames(dialog)).toEqual(["Birthday cake (1)", "Birthday cake (2)"]);
    await chooseRates(el, dialog, ["21.00", "10.00"]);
    expect(switchDining.mock.calls[1]![4]).toEqual([
      { lineId: L1, takeawayRateBp: 2100 },
      { lineId: L2, takeawayRateBp: 1000 },
    ]);
  });

  it("Cancel switches nothing more and says nothing", async () => {
    const switchDining = vi
      .fn()
      .mockRejectedValue({ ...RATE_REQUIRED, workingOrderId: "wo-4", lineIds: [L1] });
    const { el } = await tableApp(switchDining);
    emit(tableOrder(el), "dining-change", { dining: "takeaway" });
    await cancelRates(el, await ratesReady(el));
    expect(switchDining).toHaveBeenCalledOnce();
    expect(tableOrder(el).dining).toBe("eat_in");
    expect(el.shadowRoot!.querySelector(".error")).toBeNull();
  });
});

describe("a rate question whose basket was replaced before staff answered", () => {
  async function replacedWhileAsked(el: TillApp, counter: () => TillCounterScreen) {
    const dialog = await ratesReady(el);
    counter().store.clear();
    addCake(counter(), wine);
    await flush(el);
    return dialog;
  }

  it("Park's answer parks neither basket", async () => {
    const { el, api, counter } = await counterApp();
    addCake(counter());
    await takeAway(el, counter());
    emit(counter(), "park-order", { label: undefined });
    await chooseRates(el, await replacedWhileAsked(el, counter), ["10.00"]);
    expect(api.parkOrder).not.toHaveBeenCalled();
    expect(counter().store.lines[0]!.custom).toEqual(wine);
  });

  it("the answer before a tender lets neither basket on to it", async () => {
    const { el, api, counter } = await counterApp();
    addCake(counter());
    await takeAway(el, counter());
    const answers: boolean[] = [];
    checkBeforeTender(counter(), answers);
    await confirmDining(el);
    await chooseRates(el, await replacedWhileAsked(el, counter), ["10.00"]);
    expect(answers).toEqual([false]);
    expect(api.askSaleDeadEnds).toHaveBeenCalledTimes(1);
    expect(api.recordSale).not.toHaveBeenCalled();
    expect(counter().store.lines[0]!.custom).toEqual(wine);
  });
});
