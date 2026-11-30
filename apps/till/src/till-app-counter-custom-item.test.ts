import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WtCombobox } from "@waitron/ui";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { TillCustomItemDialog } from "./widgets/custom-item-dialog.js";
import type { TillSupervisorOverrideDialog } from "./widgets/supervisor-override-dialog.js";
import type { TillApi } from "./api/client.js";
import type { ZoneOffers } from "./api/menu-api.js";
import type { Station } from "./api/kitchen-api.js";
import { cleanupWidgets, mountWidget, startCounterBasket } from "./widgets/test-helpers.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import { currentLocale, overLimitText, setLocale, t } from "./i18n/t.js";
import { TABLE_REQUEST_LIMIT_MS } from "./state/draft-sync.js";
import {
  emit,
  flush,
  invoiceOf,
  lock,
  offers,
  openTable,
  resetBillPayDrafts,
  stubApi,
  text,
  till,
} from "../test/bill-pay-app.js";

const KITCHEN: Station = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Kitchen",
  isDefault: true,
  active: true,
  open: true,
  byHand: null,
  sendsTo: null,
  why: "default",
};
const RATES = ["0.00", "4.00", "10.00", "21.00"];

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

async function counterApp(
  options: { permissions?: string[]; offers?: ZoneOffers; api?: Record<string, unknown> } = {},
) {
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({ ...till, takeawayVat: true, takeawayVatRates: RATES }),
    listStations: vi.fn().mockResolvedValue([KITCHEN]),
    listDefaultZoneOffers: vi.fn().mockResolvedValue(options.offers ?? offers),
    recordSale: vi.fn().mockResolvedValue(invoiceOf("12.50")),
    parkOrder: vi.fn().mockResolvedValue({ id: "wo-1", orderNumber: 5 }),
    ...options.api,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", {
    personId: "p1",
    displayName: "Alex",
    permissions: options.permissions ?? ["order.custom_item"],
  });
  await flush(el);
  const counter = () => el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
  await startCounterBasket(el);
  emit(counter(), "menu-selected", { id: "cat-default" });
  await flush(el);
  return { el, api: api as TillApi, counter };
}

const browser = (counter: TillCounterScreen) =>
  counter.shadowRoot!.querySelector("till-menu-browser");
const tile = (host: Element | null | undefined) =>
  host?.shadowRoot?.querySelector<HTMLElement>('[data-kind="custom_item"]') ?? null;
const windowOf = (counter: TillCounterScreen) =>
  counter.shadowRoot!.querySelector<TillCustomItemDialog>("till-custom-item-dialog");

async function openWindow(el: TillApp, counter: TillCounterScreen): Promise<TillCustomItemDialog> {
  tile(browser(counter))!.click();
  await flush(el);
  return windowReady(counter);
}

async function windowReady(counter: TillCounterScreen): Promise<TillCustomItemDialog> {
  const dialog = windowOf(counter)!;
  await dialog.updateComplete;
  await dialog.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return dialog;
}

async function fillIn(
  el: TillApp,
  dialog: TillCustomItemDialog,
  item: { name: string; price: string; rate?: string; station?: string },
  add = true,
): Promise<void> {
  const name = dialog
    .shadowRoot!.querySelector('wt-input[name="name"]')!
    .shadowRoot!.querySelector("input")!;
  name.value = item.name;
  name.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await dialog.updateComplete;
  const choose = async (field: string, value: string) => {
    dialog
      .shadowRoot!.querySelector<WtCombobox>(`wt-combobox[name="${field}"]`)!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
    await dialog.updateComplete;
  };
  for (const key of item.price) {
    dialog
      .shadowRoot!.querySelector("till-numeric-pad")!
      .shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!
      .click();
    await dialog.updateComplete;
  }
  if (item.rate !== undefined) await choose("takeawayRate", item.rate);
  if (item.station !== undefined) await choose("makeAt", item.station);
  if (add) await pressAdd(el, dialog);
}

async function pressAdd(el: TillApp, dialog: TillCustomItemDialog): Promise<void> {
  dialog.shadowRoot!.querySelector<HTMLElement>("[data-custom-add]")!.click();
  await flush(el);
}

const cake = { name: "Birthday cake", unitPriceGross: "12.50", takeawayRateBp: null };

const APPROVERS = [
  { personId: "m-1", displayName: "Marta" },
  { personId: "m-2", displayName: "Luis" },
];
const byMarta = { customItemApproval: { override: { personId: "m-1", pin: "1234" } } };

/** The Counter for a person without the permission, whose approvers are {@link APPROVERS}. */
function pinApp(options: { api?: Record<string, unknown>; offers?: ZoneOffers } = {}) {
  return counterApp({
    ...options,
    permissions: [],
    api: {
      listApprovers: vi.fn().mockResolvedValue(APPROVERS),
      approveCustomItem: vi.fn().mockResolvedValue(undefined),
      ...options.api,
    },
  });
}

const approval = (counter: TillCounterScreen) =>
  counter.shadowRoot!.querySelector<TillSupervisorOverrideDialog>(
    "till-supervisor-override-dialog",
  );

async function askPin(el: TillApp, counter: TillCounterScreen) {
  tile(browser(counter))!.click();
  await flush(el);
  const dialog = approval(counter);
  await dialog?.updateComplete;
  return dialog;
}

/** Picks the approver in the dialog, as staff do, then sends their PIN. */
async function enterPin(
  el: TillApp,
  dialog: TillSupervisorOverrideDialog,
  personId = "m-1",
  pin = "1234",
): Promise<void> {
  dialog
    .shadowRoot!.querySelector<WtCombobox>('wt-combobox[name="approver"]')!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: personId }, bubbles: true, composed: true }),
    );
  await dialog.updateComplete;
  emit(dialog, "override-confirm", { personId, pin });
  await flush(el);
}

/** A tap, then the PIN: the window it opens. */
async function approvedWindow(
  el: TillApp,
  counter: TillCounterScreen,
  personId = "m-1",
  pin = "1234",
): Promise<TillCustomItemDialog> {
  await enterPin(el, (await askPin(el, counter))!, personId, pin);
  return windowReady(counter);
}

describe("the Counter's custom item tile", () => {
  it("is on the Counter for a person who holds the permission", async () => {
    const { counter } = await counterApp();
    expect(tile(browser(counter()))).not.toBeNull();
  });

  it("is drawn for a person without the permission, and a tap asks for a PIN instead of opening the window", async () => {
    const { el, api, counter } = await pinApp();
    expect(tile(browser(counter()))).not.toBeNull();
    const dialog = await askPin(el, counter());
    expect(windowOf(counter())).toBeNull();
    expect(api.approveCustomItem).not.toHaveBeenCalled();
    expect(dialog).not.toBeNull();
  });

  it("is not on a table's order screen", async () => {
    const api = stubApi();
    const { el } = await mountWidget<TillApp>("till-app", { api });
    const order = await openTable(el, ["order.custom_item"]);
    emit(order, "menu-selected", { id: "cat-default" });
    await flush(el);
    await order.updateComplete;
    const menu = order.shadowRoot!.querySelector("till-menu-browser");
    expect(menu).not.toBeNull();
    expect(tile(menu)).toBeNull();
  });
});

describe("adding a custom item at the Counter", () => {
  it("a holder fills it in; the window closes and the basket shows its name and price", async () => {
    const { el, counter } = await counterApp();
    const dialog = await openWindow(el, counter());
    expect(dialog.takeaway).toBe(false);
    expect(dialog.stations.map(({ id }) => id)).toEqual([KITCHEN.id]);
    await fillIn(el, dialog, { name: "Birthday cake", price: "12.50", station: KITCHEN.id });

    expect(windowOf(counter())).toBeNull();
    expect(counter().store.lines).toHaveLength(1);
    expect(counter().store.lines[0]).toMatchObject({ custom: cake, makeAt: KITCHEN.id });
    const basket = counter().shadowRoot!.querySelector("till-basket")!;
    await basket.updateComplete;
    const rows = basket.shadowRoot!.querySelectorAll(".line");
    expect(rows).toHaveLength(1);
    const shown = text(rows[0]);
    expect(shown).toContain("Birthday cake");
    expect(shown).toContain("€12.50");
  });

  it("closes the window as Add is handled, so a second Add in the same moment adds nothing more", async () => {
    const { el, counter } = await counterApp();
    const dialog = await openWindow(el, counter());
    const add = () =>
      dialog.dispatchEvent(
        new CustomEvent("custom-item-add", {
          detail: { ...cake, makeAt: null },
          bubbles: true,
          composed: true,
        }),
      );
    add();
    add();
    await flush(el);
    expect(windowOf(counter())).toBeNull();
    expect(counter().store.lines).toHaveLength(1);
  });

  it("Cancel closes the window and adds nothing", async () => {
    const { el, counter } = await counterApp();
    const dialog = await openWindow(el, counter());
    const cancelled = new Promise((resolve) =>
      dialog.addEventListener("custom-item-cancel", resolve, { once: true }),
    );
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-custom-cancel]")!.click();
    await cancelled;
    await flush(el);
    expect(windowOf(counter())).toBeNull();
    expect(counter().store.lines).toEqual([]);
  });

  it("nothing merges into the line: the same item twice is two lines", async () => {
    const { el, counter } = await counterApp();
    await fillIn(el, await openWindow(el, counter()), { name: "Birthday cake", price: "12.50" });
    await fillIn(el, await openWindow(el, counter()), { name: "Birthday cake", price: "12.50" });
    expect(counter().store.lines.map((line) => line.quantity)).toEqual(["1", "1"]);
  });

  it("shows its allergens as not recorded, never as containing none", async () => {
    const { el, counter } = await counterApp();
    await fillIn(el, await openWindow(el, counter()), { name: "Birthday cake", price: "12.50" });
    const basket = counter().shadowRoot!.querySelector("till-basket")!;
    basket.openLineDetails(counter().store.lines[0]!);
    await basket.updateComplete;
    const picker = basket.shadowRoot!.querySelector("till-modifier-picker")!;
    await picker.updateComplete;
    const words = text(picker.shadowRoot!.querySelector("[data-line-nutrition]"));
    expect(words).toContain(t("product_info.not_reviewed"));
    expect(words).not.toContain(t("allergens.as_served_none"));
  });
});

describe("when the Counter may not take the custom item", () => {
  it("an add refused while the order is being sent keeps the window, the typed name and says why", async () => {
    const { el, counter } = await counterApp();
    const dialog = await openWindow(el, counter());
    await fillIn(el, dialog, { name: "Birthday cake", price: "12.50" }, false);
    counter().store.sending = true;
    await pressAdd(el, dialog);

    expect(counter().store.lines).toEqual([]);
    expect(windowOf(counter())).toBe(dialog);
    const name =
      dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>('wt-input[name="name"]')!;
    expect(name.value).toBe("Birthday cake");
    expect(dialog.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
      t("custom_item.order_sending"),
    );

    counter().store.sending = false;
    await pressAdd(el, dialog);
    expect(windowOf(counter())).toBeNull();
    expect(counter().store.lines).toHaveLength(1);
  });

  it("over the simplified-invoice limit says so in the window only, and clears it on the next change", async () => {
    const { el, counter } = await counterApp({
      api: {
        getTill: vi.fn().mockResolvedValue({
          ...till,
          takeawayVat: true,
          takeawayVatRates: RATES,
          simplifiedInvoiceLimit: "10.00",
        }),
      },
    });
    const dialog = await openWindow(el, counter());
    await fillIn(el, dialog, { name: "Birthday cake", price: "12.50" });
    const actions = () => dialog.shadowRoot!.querySelector("wt-form-actions")!;

    expect(counter().store.lines).toEqual([]);
    expect(windowOf(counter())).toBe(dialog);
    expect(actions().error).toBe(overLimitText("10.00"));
    expect(el.shadowRoot!.querySelector(".error")).toBeNull();

    const name = dialog
      .shadowRoot!.querySelector('wt-input[name="name"]')!
      .shadowRoot!.querySelector("input")!;
    name.value = "Birthday cake!";
    name.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await flush(el);
    expect(actions().error).toBe("");

    await pressAdd(el, dialog);
    expect(actions().error).toBe(overLimitText("10.00"));
    expect(el.shadowRoot!.querySelector(".error")).toBeNull();
  });

  it("closes the window when the Counter moves on to collecting", async () => {
    const { el, counter } = await counterApp();
    await openWindow(el, counter());
    counter().stage = "collect";
    await flush(el);
    counter().stage = "order";
    await flush(el);
    expect(windowOf(counter())).toBeNull();
  });

  it("a device that does not serve the Counter's zone has no tile and cannot add one", async () => {
    const { el, counter } = await counterApp({
      api: {
        getDeviceZones: vi.fn().mockResolvedValue({
          ...deviceZonesFixture(undefined, ["z1"]),
          selectedZoneIds: ["zone-counter"],
        }),
      },
    });
    expect(browser(counter())).not.toBeNull();
    expect(tile(browser(counter()))).toBeNull();
    counter().store.addCustomItem(cake, null);
    await flush(el);
    expect(counter().store.lines).toEqual([]);
  });
});

describe("what the Counter sends for a custom item", () => {
  it("Pay sends the typed name, price and no rate eaten here, and no menu dish", async () => {
    const { el, api, counter } = await counterApp();
    await fillIn(el, await openWindow(el, counter()), {
      name: "Birthday cake",
      price: "12.50",
      station: KITCHEN.id,
    });
    emit(counter(), "confirm-payment", { method: "cash", amount: "20", guestCount: null });
    await flush(el);
    expect(api.recordSale).toHaveBeenCalledOnce();
    const [lines, , , , , , , , , dining] = vi.mocked(api.recordSale).mock.calls[0]!;
    expect(dining).toBe("eat_in");
    expect(lines).toEqual([{ custom: cake, quantity: "1", makeAt: KITCHEN.id }]);
  });

  it("Park sends the same shape", async () => {
    const { el, api, counter } = await counterApp();
    await fillIn(el, await openWindow(el, counter()), { name: "Birthday cake", price: "12.50" });
    emit(counter(), "park-order", { label: undefined });
    await flush(el);
    expect(api.parkOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        dining: "eat_in",
        lines: [{ custom: cake, quantity: "1", makeAt: null }],
      }),
    );
  });

  it("a takeaway order asks the rate and sends it in basis points", async () => {
    const { el, api, counter } = await counterApp({
      offers: {
        ...offers,
        context: { ...offers.context, dining: { policy: "takeaway", startsAs: "takeaway" } },
      },
    });
    expect(counter().store.dining).toBe("takeaway");
    const dialog = await openWindow(el, counter());
    expect(dialog.takeaway).toBe(true);
    expect(dialog.rates).toEqual(RATES);
    await fillIn(el, dialog, { name: "Birthday cake", price: "12.50", rate: "10.00" });
    emit(counter(), "confirm-payment", { method: "cash", amount: "20", guestCount: null });
    await flush(el);
    const [lines, , , , , , , , , dining] = vi.mocked(api.recordSale).mock.calls[0]!;
    expect(dining).toBe("takeaway");
    expect(lines).toEqual([
      { custom: { ...cake, takeawayRateBp: 1000 }, quantity: "1", makeAt: null },
    ]);
  });

  it("a saved bill eaten here, now on the Counter of a takeaway-only department, opens the window with no rate choice and sends `takeawayRateBp: null`", async () => {
    const saved = {
      zoneId: null,
      id: "wo-1",
      orderNumber: 5,
      revision: 2,
      label: null,
      expectedEdit: null,
      invoiceType: "F2",
      dining: "eat_in",
      diningChoice: "none",
      kitchenNote: { scope: { workingOrderId: "wo-1" }, note: null, revision: 0, ownerRevision: 0 },
      lines: [],
    };
    const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 3 });
    const { el, counter } = await counterApp({
      offers: {
        ...offers,
        context: { ...offers.context, dining: { policy: "takeaway", startsAs: "takeaway" } },
      },
      api: { retrieveWorkingOrder: vi.fn().mockResolvedValue(saved), updateWorkingOrder },
    });
    emit(counter(), "retrieve-order", { id: "wo-1" });
    await flush(el);
    expect(counter().store.persisted).toBe(true);
    expect(counter().store.dining).toBe("eat_in");
    expect(counter().store.diningStart?.startsAs).toBe("takeaway");

    const dialog = await openWindow(el, counter());
    expect(dialog.takeaway).toBe(false);
    expect(dialog.shadowRoot!.querySelector('wt-combobox[name="takeawayRate"]')).toBeNull();
    await fillIn(el, dialog, { name: "Birthday cake", price: "12.50" });
    emit(counter(), "park-order", { label: undefined });
    await flush(el);

    expect(updateWorkingOrder).toHaveBeenCalledWith(
      "wo-1",
      expect.objectContaining({
        dining: "eat_in",
        lines: [{ custom: cake, quantity: "1", makeAt: null }],
      }),
    );
  });
});

const HIDDEN = "22222222-2222-4222-8222-222222222222";
const OLD_STATION = "33333333-3333-4333-8333-333333333333";

/** A stored custom line as `GET /api/working-orders/:id` answers it: no rate, no menu dish. */
const storedCustom = (id: string, over: Record<string, unknown> = {}) => ({
  workingOrderLineId: id,
  custom: true,
  productId: HIDDEN,
  name: "Birthday cake",
  unitPriceGross: "12.50",
  quantity: "1.000",
  makeAt: KITCHEN.id,
  ...over,
});

/** The same line as the order's line listing reads it. */
const listedCustom = (id: string, lineNo: number, over: Record<string, unknown> = {}) => ({
  id,
  lineNo,
  stationId: KITCHEN.id,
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
  ...over,
});

/** A stored menu dish whose menu no longer offers it. */
const storedDish = {
  workingOrderLineId: "dish-1",
  menuItemId: "offer-tostada",
  productId: "tostada",
  quantity: "1.000",
  makeAt: null,
  product: {
    id: "tostada",
    name: "Tostada",
    menuItemId: "offer-tostada",
    pricingUnit: "each",
    unitPrice: "3.00",
    category: null,
    allergens: null,
  },
};

const parked = (lines: unknown[]) => ({
  zoneId: null,
  id: "wo-1",
  orderNumber: 5,
  revision: 2,
  total: "12.50",
  label: null,
  expectedEdit: null,
  invoiceType: "F2",
  dining: "eat_in",
  diningChoice: "none",
  discounts: [],
  kitchenNote: { scope: { workingOrderId: "wo-1" }, note: null, revision: 0, ownerRevision: 0 },
  lines,
});

async function reopened(
  lines: unknown[],
  listed: unknown[],
  api: Record<string, unknown> = {},
  open: typeof counterApp = counterApp,
): Promise<Awaited<ReturnType<typeof counterApp>> & { update: ReturnType<typeof vi.fn> }> {
  const update = vi.fn(async (_id: string, request: { revision: number }) => ({
    revision: request.revision + 1,
  }));
  const app = await open({
    api: {
      retrieveWorkingOrder: vi.fn().mockResolvedValue(parked(lines)),
      getTabLines: vi.fn().mockResolvedValue({ revision: 2, lines: listed }),
      updateWorkingOrder: update,
      ...api,
    },
  });
  emit(app.counter(), "retrieve-order", { id: "wo-1" });
  await flush(app.el);
  return { ...app, update };
}

describe("reopening a parked order holding a custom item", () => {
  it("shows the line with its name and price, not as withdrawn, and with no VAT rate", async () => {
    const { el, counter } = await reopened([storedCustom("l1")], [listedCustom("l1", 1)]);
    expect(counter().store.persisted).toBe(true);
    expect(counter().store.lines).toHaveLength(1);
    const line = counter().store.lines[0]!;
    expect(line).toMatchObject({ custom: true, workingOrderLineId: "l1", makeAt: KITCHEN.id });
    expect(line.custom).toBe(true);
    expect(line.notOffered).toBeUndefined();
    expect(line.product.name).toBe("Birthday cake");
    expect(el.shadowRoot!.querySelector(".error")).toBeNull();
    const basket = counter().shadowRoot!.querySelector("till-basket")!;
    await basket.updateComplete;
    const rows = basket.shadowRoot!.querySelectorAll(".line");
    expect(rows).toHaveLength(1);
    expect(text(rows[0])).toContain("Birthday cake");
    expect(text(rows[0])).toContain("€12.50");
  });

  it("a change saves it by its id alone, never echoing its name, price or product", async () => {
    const { el, counter, update } = await reopened([storedCustom("l1")], [listedCustom("l1", 1)]);
    counter().store.setLineQuantity(0, "2");
    emit(counter(), "park-order", { label: undefined });
    await flush(el);
    expect(update).toHaveBeenCalled();
    expect((update.mock.calls[0]![1] as { lines: object[] }).lines).toEqual([
      { workingOrderLineId: "l1", custom: true, quantity: "2", makeAt: KITCHEN.id },
    ]);
  });

  it("folds three portions of one custom item into one row, but never two different custom items", async () => {
    const { el, counter, update } = await reopened(
      [
        storedCustom("l1"),
        storedCustom("l2"),
        storedCustom("l3"),
        storedCustom("l4", { name: "Bottle of white wine" }),
        storedCustom("l5", { unitPriceGross: "9.00" }),
      ],
      [
        listedCustom("l1", 1),
        listedCustom("l2", 2),
        listedCustom("l3", 3),
        listedCustom("l4", 4, { name: "Bottle of white wine" }),
        listedCustom("l5", 5, { unitPriceGross: "9.00" }),
      ],
    );
    expect(
      counter().store.lines.map((line) => [line.product.name, line.quantity, line.portionLineIds]),
    ).toEqual([
      ["Birthday cake", "3", ["l1", "l2", "l3"]],
      ["Bottle of white wine", "1", undefined],
      ["Birthday cake", "1", undefined],
    ]);

    counter().store.setLineQuantity(0, "2");
    emit(counter(), "park-order", { label: undefined });
    await flush(el);
    expect((update.mock.calls[0]![1] as { lines: object[] }).lines).toEqual([
      { workingOrderLineId: "l1", custom: true, quantity: "1", makeAt: KITCHEN.id },
      { workingOrderLineId: "l2", custom: true, quantity: "1", makeAt: KITCHEN.id },
      { workingOrderLineId: "l4", custom: true, quantity: "1", makeAt: KITCHEN.id },
      { workingOrderLineId: "l5", custom: true, quantity: "1", makeAt: KITCHEN.id },
    ]);
  });
});

describe("the kitchen question with a custom item in the basket", () => {
  it("asks with the custom line in its own shape and applies the answer to the other line", async () => {
    const askSaleDeadEnds = vi.fn().mockResolvedValue({
      sends: true,
      deadEnds: [
        {
          key: "1",
          name: "Tostada",
          quantity: "1",
          stationId: "grill",
          stationName: "Grill",
          why: "closed",
        },
      ],
      stations: [{ id: KITCHEN.id, name: "Kitchen", open: true }],
    });
    const { el, counter } = await reopened(
      [storedCustom("l1"), storedDish],
      [listedCustom("l1", 1)],
      { askSaleDeadEnds, recordSale: vi.fn(() => new Promise(() => {})) },
    );
    emit(counter().shadowRoot!.querySelector("till-tender-pay")!, "check-before-tender", {
      resolve: () => undefined,
    });
    await flush(el);

    const asked = askSaleDeadEnds.mock.calls[0]![0] as { lines: object[] };
    expect(asked.lines[0]).toEqual({
      workingOrderLineId: "l1",
      custom: true,
      quantity: "1",
      makeAt: KITCHEN.id,
    });
    expect(asked.lines[1]).toMatchObject({ workingOrderLineId: "dish-1" });
    const dialog = el.shadowRoot!.querySelector<HTMLElement>("till-dead-ends-dialog")!;
    dialog
      .shadowRoot!.querySelector<HTMLElement>("till-dead-ends-section")!
      .dispatchEvent(new CustomEvent("make-at", { detail: { key: "1", stationId: KITCHEN.id } }));
    await (dialog as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-continue]")!.click();
    await flush(el);
    expect(counter().store.lines.map((line) => [line.product.name, line.makeAt])).toEqual([
      ["Birthday cake", KITCHEN.id],
      ["Tostada", KITCHEN.id],
    ]);
  });

  it("a custom line whose station is no longer offered keeps it when the payment is asked again", async () => {
    const recordSale = vi
      .fn()
      .mockRejectedValueOnce({ code: "route.station_inactive", params: { stationId: "gone" } })
      .mockImplementation(() => new Promise(() => {}));
    const askSaleDeadEnds = vi.fn().mockResolvedValue({
      sends: true,
      deadEnds: [],
      stations: [{ id: KITCHEN.id, name: "Kitchen", open: true }],
    });
    const { el, counter } = await reopened(
      [storedCustom("l1", { makeAt: OLD_STATION }), { ...storedDish, makeAt: "gone" }],
      [listedCustom("l1", 1, { stationId: OLD_STATION })],
      { askSaleDeadEnds, recordSale },
    );
    emit(counter(), "confirm-payment", { method: "cash", amount: "20", guestCount: null });
    await flush(el);
    await flush(el);

    expect(askSaleDeadEnds).toHaveBeenCalled();
    expect(counter().store.lines.map((line) => [line.product.name, line.makeAt])).toEqual([
      ["Birthday cake", OLD_STATION],
      ["Tostada", undefined],
    ]);
    expect(recordSale).toHaveBeenCalledTimes(2);
    const [lines] = recordSale.mock.calls[1]!;
    expect((lines as object[])[0]).toEqual({
      workingOrderLineId: "l1",
      custom: true,
      quantity: "1",
      makeAt: OLD_STATION,
    });
  });
});

describe("a person without the permission, through a supervisor's PIN", () => {
  const parkBody = (api: TillApi, call = 0) => vi.mocked(api.parkOrder).mock.calls[call]![0];

  it("a person who holds the permission is never asked and sends no approval", async () => {
    const listApprovers = vi.fn().mockResolvedValue(APPROVERS);
    const { el, api, counter } = await counterApp({ api: { listApprovers } });
    await fillIn(el, await openWindow(el, counter()), { name: "Birthday cake", price: "12.50" });
    emit(counter(), "park-order", { label: undefined });
    await flush(el);
    expect(listApprovers).not.toHaveBeenCalled();
    expect(parkBody(api)).not.toHaveProperty("customItemApproval");
  });

  it("a tap says why and offers the people who hold the permission", async () => {
    const { el, api, counter } = await pinApp();
    const dialog = (await askPin(el, counter()))!;
    expect(vi.mocked(api.listApprovers).mock.calls[0]![0]).toBe("order.custom_item");
    expect(dialog.authorizers).toEqual(APPROVERS);
    expect(dialog.sheet).toEqual({
      heading: t("override.title"),
      prompt: t("custom_item.approval_prompt"),
    });
  });

  it("a right PIN opens the window, and Park sends the approval with the new line", async () => {
    const { el, api, counter } = await pinApp();
    const window = await approvedWindow(el, counter());
    expect(api.approveCustomItem).toHaveBeenCalledExactlyOnceWith("m-1", "1234", {
      signal: expect.any(AbortSignal),
    });
    expect(approval(counter())).toBeNull();
    await fillIn(el, window, { name: "Birthday cake", price: "12.50" });
    emit(counter(), "park-order", { label: undefined });
    await flush(el);
    expect(parkBody(api)).toMatchObject({
      lines: [{ custom: cake, quantity: "1", makeAt: null }],
      ...byMarta,
    });
  });

  it("a cash payment sends it", async () => {
    const { el, api, counter } = await pinApp();
    await fillIn(el, await approvedWindow(el, counter()), {
      name: "Birthday cake",
      price: "12.50",
    });
    emit(counter(), "confirm-payment", { method: "cash", amount: "20", guestCount: null });
    await flush(el);
    expect(vi.mocked(api.recordSale).mock.calls[0]!.at(-1)).toEqual(byMarta.customItemApproval);
  });

  it("Place sends it when it saves the order", async () => {
    const { el, api, counter } = await pinApp({
      offers: { ...offers, context: { ...offers.context, serviceMode: "ticket_then_pay" } },
      api: {
        askSaleDeadEnds: vi.fn().mockResolvedValue({ sends: false, deadEnds: [], stations: [] }),
      },
    });
    await fillIn(el, await approvedWindow(el, counter()), {
      name: "Birthday cake",
      price: "12.50",
    });
    emit(counter(), "place-order");
    await flush(el, 6);
    expect(api.parkOrder).toHaveBeenCalledOnce();
    expect(parkBody(api)).toMatchObject({
      lines: [{ custom: cake, quantity: "1", makeAt: null }],
      ...byMarta,
    });
  });

  it("the Counter's bill Pay sends it when it saves the order", async () => {
    const { el, api, counter } = await pinApp();
    await fillIn(el, await approvedWindow(el, counter()), {
      name: "Birthday cake",
      price: "12.50",
    });
    emit(counter(), "counter-bill-pay", {});
    await flush(el, 6);
    expect(api.parkOrder).toHaveBeenCalledOnce();
    expect(parkBody(api)).toMatchObject({
      lines: [{ custom: cake, quantity: "1", makeAt: null }],
      ...byMarta,
    });
  });

  it("a reader payment sends it", async () => {
    const pay = vi.fn().mockResolvedValue({ outcome: "declined" });
    const { el, counter } = await pinApp({
      api: {
        pay,
        getTill: vi.fn().mockResolvedValue({
          ...till,
          takeawayVat: true,
          takeawayVatRates: RATES,
          cardProvider: "simulator",
          capabilities: ["print-receipt", "integrated-card-payment"],
        }),
      },
    });
    await fillIn(el, await approvedWindow(el, counter()), {
      name: "Birthday cake",
      price: "12.50",
    });
    emit(counter(), "collect-card", { readerId: "reader-2" });
    await flush(el);
    expect(pay.mock.calls[0]![0]).toMatchObject(byMarta);
  });

  it("a save sends it while a custom line has no id, and not once every custom line has one", async () => {
    const { el, counter, update } = await reopened(
      [storedCustom("l1")],
      [listedCustom("l1", 1)],
      {},
      pinApp,
    );
    await fillIn(el, await approvedWindow(el, counter()), { name: "Candles", price: "2.00" });
    emit(counter(), "park-order", { label: undefined });
    await flush(el);
    expect(update.mock.calls[0]![1]).toMatchObject(byMarta);

    const retrieveWorkingOrder = vi.fn().mockResolvedValue({
      ...parked([
        storedCustom("l1"),
        storedCustom("l2", { name: "Candles", unitPriceGross: "2.00" }),
      ]),
      revision: 3,
    });
    Object.assign(counter().api, { retrieveWorkingOrder });
    emit(counter(), "retrieve-order", { id: "wo-1" });
    await flush(el);
    expect(counter().store.lines.every((line) => line.workingOrderLineId !== undefined)).toBe(true);
    expect(counter().store.customItemApproval).toBeUndefined();
    counter().store.setLineQuantity(0, "2");
    emit(counter(), "park-order", { label: undefined });
    await flush(el);
    expect(update).toHaveBeenCalledTimes(2);
    expect(update.mock.calls[1]![1]).not.toHaveProperty("customItemApproval");
  });

  it("a stored custom line's change asks for no PIN and sends no approval", async () => {
    const { el, counter, update } = await reopened(
      [storedCustom("l1")],
      [listedCustom("l1", 1)],
      {},
      pinApp,
    );
    counter().store.setLineQuantity(0, "2");
    emit(counter(), "park-order", { label: undefined });
    await flush(el);
    expect(update.mock.calls[0]![1]).not.toHaveProperty("customItemApproval");
  });

  it("the park asked again after a late dish's question sends it again", async () => {
    const parkOrder = vi
      .fn()
      .mockRejectedValueOnce({
        code: "menu_period.ended",
        status: 409,
        departmentId: "department-default",
        menus: [{ menuId: "cat-default", periodName: "Breakfast" }],
        menuItemIds: ["offer-tostada"],
        needsManager: false,
      })
      .mockResolvedValue({ id: "wo-1", orderNumber: 5 });
    const { el, counter } = await pinApp({ api: { parkOrder } });
    await fillIn(el, await approvedWindow(el, counter()), {
      name: "Birthday cake",
      price: "12.50",
    });
    counter().store.addProduct(
      {
        id: "tostada",
        name: "Tostada",
        menuItemId: "offer-tostada",
        menuId: "cat-default",
        menuVersionId: "v1",
        pricingUnit: "each",
        unitPrice: "3.00",
        category: null,
        allergens: null,
      },
      "1",
    );
    emit(counter(), "park-order", { label: undefined });
    await flush(el, 6);
    el.shadowRoot!.querySelector("till-late-send-dialog")!
      .shadowRoot!.querySelector<HTMLElement>("[data-late-agreed]")!
      .click();
    await flush(el, 6);
    expect(parkOrder).toHaveBeenCalledTimes(2);
    expect(parkOrder.mock.calls[0]![0]).toMatchObject(byMarta);
    expect(parkOrder.mock.calls[1]![0]).toMatchObject({
      lateSend: { menuIds: ["cat-default"] },
      ...byMarta,
    });
  });

  it("a wrong PIN shows the dialog's error and opens nothing", async () => {
    const { el, counter } = await pinApp({
      api: { approveCustomItem: vi.fn().mockRejectedValue({ code: "pin.invalid" }) },
    });
    const dialog = (await askPin(el, counter()))!;
    await enterPin(el, dialog);
    await dialog.updateComplete;
    expect(approval(counter())).toBe(dialog);
    expect(text(dialog.shadowRoot!.querySelector(".sheet-actions"))).toContain(t("pin.invalid"));
    expect(windowOf(counter())).toBeNull();
    expect(counter().store.customItemApproval).toBeUndefined();
  });

  it("a throttled PIN shows the dialog's countdown and opens nothing", async () => {
    const { el, counter } = await pinApp({
      api: {
        approveCustomItem: vi
          .fn()
          .mockRejectedValue({ code: "pin.throttled", retryAfterSeconds: 30 }),
      },
    });
    const dialog = (await askPin(el, counter()))!;
    await enterPin(el, dialog);
    await dialog.updateComplete;
    expect(text(dialog.shadowRoot!.querySelector(".sheet-actions"))).toContain(
      t("override.throttled").replace("{n}", "30"),
    );
    expect(windowOf(counter())).toBeNull();
  });

  it("a PIN check that never answers ends at the time limit in the dialog's failure, opening nothing", async () => {
    const approveCustomItem = vi.fn(
      (_personId: string, _pin: string, options?: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) =>
          options?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          ),
        ),
    );
    const { el, counter } = await pinApp({ api: { approveCustomItem } });
    const dialog = (await askPin(el, counter()))!;
    dialog
      .shadowRoot!.querySelector<WtCombobox>('wt-combobox[name="approver"]')!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "m-1" }, bubbles: true, composed: true }),
      );
    await dialog.updateComplete;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      emit(dialog, "override-confirm", { personId: "m-1", pin: "1234" });
      await vi.advanceTimersByTimeAsync(0);
      expect(approveCustomItem).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1);
      await dialog.updateComplete;
      expect(text(dialog.shadowRoot!.querySelector(".sheet-actions"))).not.toContain(
        t("override.error"),
      );
      await vi.advanceTimersByTimeAsync(1);
    } finally {
      vi.useRealTimers();
    }
    await flush(el);
    await dialog.updateComplete;
    expect(approval(counter())).toBe(dialog);
    expect(text(dialog.shadowRoot!.querySelector(".sheet-actions"))).toContain(t("override.error"));
    expect(windowOf(counter())).toBeNull();
  });

  it("an approvers list that cannot be read says so and opens nothing", async () => {
    const { el, counter } = await pinApp({
      api: { listApprovers: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")) },
    });
    await askPin(el, counter());
    expect(approval(counter())).toBeNull();
    expect(windowOf(counter())).toBeNull();
    expect(text(el.shadowRoot!.querySelector(".error"))).toContain(
      t("custom_item.approvers_failed"),
    );
  });

  it("Cancel in the PIN dialog opens nothing", async () => {
    const { el, api, counter } = await pinApp();
    emit((await askPin(el, counter()))!, "override-cancel");
    await flush(el);
    expect(approval(counter())).toBeNull();
    expect(windowOf(counter())).toBeNull();
    expect(api.approveCustomItem).not.toHaveBeenCalled();
  });

  it("a second tap while one is held asks again", async () => {
    const { el, api, counter } = await pinApp();
    await fillIn(el, await approvedWindow(el, counter()), {
      name: "Birthday cake",
      price: "12.50",
    });
    expect(await askPin(el, counter())).not.toBeNull();
    expect(windowOf(counter())).toBeNull();
    await enterPin(el, approval(counter())!, "m-2", "9999");
    await fillIn(el, await windowReady(counter()), { name: "Candles", price: "2.00" });
    expect(api.listApprovers).toHaveBeenCalledTimes(2);
    emit(counter(), "park-order", { label: undefined });
    await flush(el);
    expect(parkBody(api).customItemApproval).toEqual({
      override: { personId: "m-2", pin: "9999" },
    });
  });

  it("Cancel in the window after a second PIN keeps the earlier approval and never sends the new PIN", async () => {
    const { el, api, counter } = await pinApp();
    await fillIn(el, await approvedWindow(el, counter()), {
      name: "Birthday cake",
      price: "12.50",
    });
    const window = await approvedWindow(el, counter(), "m-2", "9999");
    const cancelled = new Promise((resolve) =>
      window.addEventListener("custom-item-cancel", resolve, { once: true }),
    );
    window.shadowRoot!.querySelector<HTMLElement>("[data-custom-cancel]")!.click();
    await cancelled;
    await flush(el);
    expect(windowOf(counter())).toBeNull();
    emit(counter(), "park-order", { label: undefined });
    await flush(el);
    expect(parkBody(api)).toMatchObject(byMarta);
  });

  it("removing the last unsaved custom line drops it", async () => {
    const { el, api, counter } = await pinApp();
    await fillIn(el, await approvedWindow(el, counter()), {
      name: "Birthday cake",
      price: "12.50",
    });
    await fillIn(el, await approvedWindow(el, counter()), { name: "Candles", price: "2.00" });
    counter().store.removeLine(0);
    expect(counter().store.customItemApproval).toEqual(byMarta.customItemApproval.override);
    counter().store.removeLine(0);
    expect(counter().store.customItemApproval).toBeUndefined();
    emit(counter(), "park-order", { label: undefined });
    await flush(el);
    expect(api.parkOrder).toHaveBeenCalledOnce();
    expect(parkBody(api)).not.toHaveProperty("customItemApproval");
  });

  it("a cleared basket drops it", async () => {
    const { el, counter } = await pinApp();
    await fillIn(el, await approvedWindow(el, counter()), {
      name: "Birthday cake",
      price: "12.50",
    });
    expect(counter().store.customItemApproval).toEqual(byMarta.customItemApproval.override);
    counter().store.clear();
    expect(counter().store.customItemApproval).toBeUndefined();
  });

  it("another operator drops it", async () => {
    const { el, api, counter } = await pinApp();
    await fillIn(el, await approvedWindow(el, counter()), {
      name: "Birthday cake",
      price: "12.50",
    });
    const store = counter().store;
    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await flush(el);
    expect(store.customItemApproval).toBeUndefined();
    emit(lock(el), "logged-in", { personId: "p2", displayName: "Bea", permissions: [] });
    await flush(el);
    expect(counter().store.lines).toHaveLength(1);
    emit(counter(), "park-order", { label: undefined });
    await flush(el);
    expect(parkBody(api)).not.toHaveProperty("customItemApproval");
  });
});
