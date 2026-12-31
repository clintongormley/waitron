import { chooseCounterDining } from "../test/bill-pay-app.js";
import { reopenSentOrder } from "../test/window-back.js";
import { appRefusal } from "../test/order-refusal.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { endSlideOf, frames } from "@waitron/ui/src/test-helpers.js";
import { EMPTY_REQUIRED, type WtCombobox } from "@waitron/ui";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { TillCustomItemDialog } from "./widgets/custom-item-dialog.js";
import type { TillSupervisorOverrideDialog } from "./widgets/supervisor-override-dialog.js";
import type { TillApi } from "./api/client.js";
import { menuOfferToTillProduct, type TillMenuOffer, type ZoneOffers } from "./api/menu-api.js";
import type { Station } from "./api/kitchen-api.js";
import {
  cleanupWidgets,
  expectSlidesAway,
  mountWidget,
  servedMenus,
  startCounterBasket,
} from "./widgets/test-helpers.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import { deferred } from "../test/clock-app.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { DraftStore, TABLE_REQUEST_LIMIT_MS } from "./state/draft-sync.js";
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

const browser = (counter: Element) => counter.shadowRoot!.querySelector("till-menu-browser");
const tile = (host: Element | null | undefined) =>
  host?.shadowRoot?.querySelector<HTMLElement>('[data-kind="custom_item"]') ?? null;
const windowOf = (counter: Element) =>
  counter.shadowRoot!.querySelector<TillCustomItemDialog>("till-custom-item-dialog");

async function openWindow(el: TillApp, counter: Element): Promise<TillCustomItemDialog> {
  tile(browser(counter))!.click();
  await flush(el);
  return windowReady(counter);
}

async function windowReady(counter: Element): Promise<TillCustomItemDialog> {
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

async function viewport(width: number, height: number): Promise<void> {
  const was = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...was));
  await page.viewport(width, height);
}

/** Where the window, its body, its title, what is under the title and its buttons are drawn. */
function panelOf(dialog: TillCustomItemDialog) {
  const root = dialog.shadowRoot!;
  const window = root.querySelector("wt-dialog")!.shadowRoot!;
  const box = (from: ShadowRoot, selector: string) =>
    from.querySelector(selector)!.getBoundingClientRect();
  return {
    window: box(window, "dialog"),
    body: box(window, "[part=body]"),
    title: box(window, "h2"),
    contents: {
      name: box(root, 'wt-input[name="name"]'),
      makeAt: box(root, 'wt-combobox[name="makeAt"]'),
      pad: box(root, "till-numeric-pad"),
    },
    cancel: box(root, "[data-custom-cancel]"),
    add: box(root, "[data-custom-add]"),
  };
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

const approval = (counter: Element) =>
  counter.shadowRoot!.querySelector<TillSupervisorOverrideDialog>(
    "till-supervisor-override-dialog",
  );

async function askPin(el: TillApp, counter: Element) {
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
    expect(api.listApprovers).toHaveBeenCalledExactlyOnceWith("order.custom_item", {
      signal: expect.any(AbortSignal),
    });
    expect(windowOf(counter())).toBeNull();
    expect(api.approveCustomItem).not.toHaveBeenCalled();
    expect(dialog).not.toBeNull();
  });

  it("offers Custom item on a table’s Home menu", async () => {
    const api = stubApi();
    const { el } = await mountWidget<TillApp>("till-app", { api });
    const order = await openTable(el, ["order.custom_item"]);
    emit(order, "menu-selected", { id: "cat-default" });
    await flush(el);
    await order.updateComplete;
    const menu = order.shadowRoot!.querySelector("till-menu-browser");
    expect(menu).not.toBeNull();
    expect(tile(menu)).not.toBeNull();
    const dialog = await openWindow(el, order);
    expect(dialog.takeaway).toBe(false);
    const cancelled = new Promise((resolve) =>
      dialog.addEventListener("custom-item-cancel", resolve, { once: true }),
    );
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-custom-cancel]")!.click();
    await cancelled;
    await flush(el);
    expect(windowOf(order)).toBeNull();
    expect(order.draftStore!.lines).toEqual([]);
  });

  it("asks for takeaway VAT on a takeaway bill moved to a table", async () => {
    const api = stubApi({
      getTill: vi.fn().mockResolvedValue({ ...till, takeawayVat: true, takeawayVatRates: RATES }),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    const order = await openTable(el, ["order.custom_item"]);
    emit(order, "menu-selected", { id: "cat-default" });
    await flush(el);
    order.dining = "takeaway";
    await order.updateComplete;
    const dialog = await openWindow(el, order);
    expect(dialog.shadowRoot!.querySelector("wt-combobox[name=takeawayRate]")).not.toBeNull();
  });

  it("dismisses the custom window when the table bill closes elsewhere", async () => {
    const { el } = await mountWidget<TillApp>("till-app", { api: stubApi() });
    const order = await openTable(el, ["order.custom_item"]);
    emit(order, "menu-selected", { id: "cat-default" });
    await flush(el);
    await openWindow(el, order);
    const store = order.draftStore;
    if (!(store instanceof DraftStore)) throw new Error("Missing table draft");
    store.billStatus = "settled";
    el.requestUpdate();
    await flush(el);
    await order.updateComplete;
    expect(windowOf(order)).toBeNull();
  });

  it("disabling ordering dismisses the table custom window", async () => {
    const { el } = await mountWidget<TillApp>("till-app", { api: stubApi() });
    const order = await openTable(el, ["order.custom_item"]);
    emit(order, "menu-selected", { id: "cat-default" });
    await flush(el);
    await openWindow(el, order);
    order.orderingAllowed = false;
    await order.updateComplete;
    expect(tile(browser(order))).toBeNull();
    expect(windowOf(order)).toBeNull();
  });

  it("holds the fields and Cancel while the table Add waits", async () => {
    const reply = deferred<void>();
    const api = stubApi({ addDraftCustomItem: () => reply.promise });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    const order = await openTable(el, ["order.custom_item"]);
    emit(order, "menu-selected", { id: "cat-default" });
    await flush(el);
    const dialog = await openWindow(el, order);
    await fillIn(el, dialog, { name: "Flowers", price: "5.00" }, false);
    const root = dialog.shadowRoot!;
    const unlock = order.draftStore!.lockEdits();
    await pressAdd(el, dialog);
    expect(dialog.refusal).not.toBe("");
    unlock();
    await pressAdd(el, dialog);
    try {
      expect(root.querySelector("wt-form-actions")!.error).toBe("");
      expect(root.querySelector("[data-custom-add]")).toMatchObject({ loading: true });
      expect(root.querySelector("[data-custom-cancel]")).toMatchObject({ disabled: true });
      expect(root.querySelector(".layout")).toMatchObject({ inert: true });
      await root.querySelector("wt-dialog")!.requestClose("cancel");
      expect(windowOf(order)).toBe(dialog);
    } finally {
      reply.reject({ code: "draft.out_of_date" });
      await flush(el);
    }
    expect(root.querySelector("[data-custom-add]")).toMatchObject({ loading: false });
    expect(root.querySelector(".layout")).toMatchObject({ inert: false });
  });

  it("uses the PIN only for the table Add and leaves a refused item out of the draft", async () => {
    const addDraftCustomItem = vi.fn().mockRejectedValue({ code: "draft.out_of_date" });
    const api = stubApi({
      addDraftCustomItem,
      listApprovers: vi.fn().mockResolvedValue(APPROVERS),
      approveCustomItem: vi.fn().mockResolvedValue(undefined),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    const order = await openTable(el, []);
    emit(order, "menu-selected", { id: "cat-default" });
    await flush(el);
    await enterPin(el, (await askPin(el, order))!);
    const dialog = await windowReady(order);
    await fillIn(el, dialog, { name: "Minimum spend as agreed", price: "20.00" });
    expect(addDraftCustomItem).toHaveBeenCalledExactlyOnceWith(
      expect.any(String),
      expect.objectContaining({
        ...byMarta,
        billId: order.orderId,
        expectedEdit: expect.any(Object),
        custom: { name: "Minimum spend as agreed", unitPriceGross: "20.00", takeawayRateBp: null },
        makeAt: null,
      }),
      { signal: expect.any(AbortSignal) },
    );
    expect(windowOf(order)?.refusal).toBe(t("table.draft_changed_elsewhere"));
    expect(windowOf(order)!.shadowRoot!.querySelector(".layout")).toMatchObject({ inert: false });
    expect(order.draftStore!.lines).toEqual([]);
    expect(order.draftStore!.customItemApproval).toBeUndefined();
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
    const increase = rows[0]!.querySelector<HTMLElement>(".step-inc")!;
    expect(increase).toMatchObject({ disabled: false });
    increase.click();
    await flush(el);
    expect(counter().store.lines[0]!.quantity).toBe("2");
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

  it("draws its buttons 52 px tall with 16 px labels", async () => {
    const { el, counter } = await counterApp();
    const dialog = await openWindow(el, counter());
    for (const name of ["cancel", "add"]) {
      const button = dialog
        .shadowRoot!.querySelector(`[data-custom-${name}]`)!
        .shadowRoot!.querySelector("button")!;
      expect(getComputedStyle(button).fontSize, name).toBe("16px");
      expect(button.getBoundingClientRect().height, name).toBe(52);
    }
  });

  it("insets its title and fields 24 px all round beside the menu, in line with its buttons", async () => {
    await viewport(1024, 768);
    const { el, counter } = await counterApp();
    const dialog = await openWindow(el, counter());
    const panel = panelOf(dialog);
    expect(panel.window.left, "beside the menu").toBeGreaterThan(0);
    expect([panel.window.top, panel.window.right, panel.window.bottom]).toEqual([0, 1024, 768]);
    expect([panel.title.top, panel.title.left - panel.window.left]).toEqual([24, 24]);
    for (const [name, box] of Object.entries(panel.contents))
      expect([box.left - panel.window.left, 1024 - box.right], name).toEqual([24, 24]);
    expect([panel.cancel.left, panel.add.right]).toEqual([
      panel.contents.name.left,
      panel.contents.name.right,
    ]);
  });

  it("scrolls what a short window beside the menu cannot show, its buttons staying in view", async () => {
    await viewport(1024, 600);
    const { el, counter } = await counterApp({
      offers: {
        ...offers,
        context: { ...offers.context, dining: { policy: "takeaway", startsAs: "takeaway" } },
      },
    });
    const dialog = await openWindow(el, counter());
    await fillIn(el, dialog, { name: "", price: "12.50" });
    expect(dialog.shadowRoot!.querySelector("wt-combobox[name=takeawayRate]")).toMatchObject({
      error: EMPTY_REQUIRED,
    });
    const before = panelOf(dialog);
    expect(before.window.left, "beside the menu").toBeGreaterThan(0);
    expect(before.title.top).toBe(24);
    expect(before.contents.pad.bottom).toBeGreaterThan(before.body.bottom);

    await userEvent.wheel(dialog.shadowRoot!.querySelector(".fields")!, { delta: { y: 2000 } });
    await expect
      .poll(() => panelOf(dialog).body.bottom - panelOf(dialog).contents.pad.bottom)
      .toBe(24);
    const after = panelOf(dialog);
    for (const { cancel, add } of [before, after]) {
      expect(Math.max(cancel.bottom, add.bottom)).toBeLessThanOrEqual(600);
      expect(Math.min(cancel.top, add.top)).toBeGreaterThanOrEqual(before.body.bottom);
    }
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

  it("an add refused while the basket is held after a failed read says to park and retrieve it", async () => {
    const { el, counter } = await counterApp();
    const dialog = await openWindow(el, counter());
    await fillIn(el, dialog, { name: "Birthday cake", price: "12.50" }, false);
    counter().store.holdEditsUntilLoad();
    await pressAdd(el, dialog);

    expect(counter().store.lines).toEqual([]);
    expect(windowOf(counter())).toBe(dialog);
    expect(dialog.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
      t("held.reread_failed"),
    );
  });

  it("an add refused while the basket waits on a card reader's answer explains the hold", async () => {
    const { el, counter } = await counterApp();
    const dialog = await openWindow(el, counter());
    await fillIn(el, dialog, { name: "Birthday cake", price: "12.50" }, false);
    counter().store.holdEditsUntilLoad("card_unanswered");
    await pressAdd(el, dialog);
    expect(dialog.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
      "The card reader has not said whether this payment went through, so the order can't be changed.",
    );
  });

  it("an add refused while edits are paused says the order can't be changed right now", async () => {
    const { el, counter } = await counterApp();
    const dialog = await openWindow(el, counter());
    await fillIn(el, dialog, { name: "Birthday cake", price: "12.50" }, false);
    const release = counter().store.lockEdits();
    await pressAdd(el, dialog);

    expect(counter().store.lines).toEqual([]);
    expect(dialog.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
      t("basket.edits_paused"),
    );
    release();
  });

  it.each([
    ["held after a failed read", "held.reread_failed"],
    ["locked", "custom_item.order_sending"],
  ] as const)(
    "an add refused while the basket is %s and being sent says %s",
    async (state, key) => {
      const { el, counter } = await counterApp();
      const dialog = await openWindow(el, counter());
      await fillIn(el, dialog, { name: "Birthday cake", price: "12.50" }, false);
      if (state === "locked") counter().store.lockEdits();
      else counter().store.holdEditsUntilLoad();
      counter().store.sending = true;
      await pressAdd(el, dialog);

      expect(counter().store.lines).toEqual([]);
      expect(dialog.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(t(key));
    },
  );

  it("over the simplified-invoice limit goes in, as Pay is where the limit is checked", async () => {
    const { el, counter } = await counterApp({
      api: {
        getTill: vi.fn().mockResolvedValue({
          ...till,
          takeawayVat: true,
          takeawayVatRates: RATES,
          fullInvoices: true,
          simplifiedInvoiceLimit: "10.00",
        }),
      },
    });
    const dialog = await openWindow(el, counter());
    await fillIn(el, dialog, { name: "Birthday cake", price: "12.50" });

    expect(windowOf(counter())).toBeNull();
    expect(
      counter().store.lines.map((line) => [line.product.name, line.product.unitPrice]),
    ).toEqual([["Birthday cake", "12.50"]]);
    expect(appRefusal(el)).toBeNull();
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
    emit(counter(), "confirm-payment", { method: "cash", amount: "20" });
    await flush(el);
    expect(api.recordSale).toHaveBeenCalledOnce();
    const [lines, , , , , , , , dining] = vi.mocked(api.recordSale).mock.calls[0]!;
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
    emit(counter(), "confirm-payment", { method: "cash", amount: "20" });
    await flush(el);
    const [lines, , , , , , , , dining] = vi.mocked(api.recordSale).mock.calls[0]!;
    expect(dining).toBe("takeaway");
    expect(lines).toEqual([
      { custom: { ...cake, takeawayRateBp: 1000 }, quantity: "1", makeAt: null },
    ]);
  });

  it("a takeaway order with no takeaway rate says so whether or not its dining mode can be switched", async () => {
    const noRates = {
      getTill: vi.fn().mockResolvedValue({ ...till, takeawayVat: false, takeawayVatRates: [] }),
    };
    const fixed = await counterApp({
      offers: {
        ...offers,
        context: { ...offers.context, dining: { policy: "takeaway", startsAs: "takeaway" } },
      },
      api: noRates,
    });
    const dialog = await openWindow(fixed.el, fixed.counter());
    expect(dialog.takeaway).toBe(true);
    expect(dialog.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
      t("custom_item.no_takeaway_rates"),
    );
    cleanupWidgets();

    const switchable = await counterApp({
      offers: {
        ...offers,
        context: { ...offers.context, dining: { policy: "till_choice", startsAs: "takeaway" } },
      },
      api: noRates,
    });
    expect(switchable.counter().store.dining).toBe("takeaway");
    const choice = await openWindow(switchable.el, switchable.counter());
    expect(choice.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
      t("custom_item.no_takeaway_rates"),
    );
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
      discounts: [],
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

const TOSTADA = {
  id: "tostada",
  name: "Tostada",
  menuItemId: "offer-tostada",
  menuId: "cat-default",
  menuVersionId: "v1",
  pricingUnit: "each" as const,
  unitPrice: "3.00",
  category: null,
  allergens: null,
};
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
  customerName: "Customer name",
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
  portionGroup: id,
  custom: true as const,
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
    expect(appRefusal(el)).toBeNull();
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

  it("folds three portions of one custom item into one row, but never two different custom items, even alike", async () => {
    const oneCake = { portionGroup: "cake" };
    const { el, counter, update } = await reopened(
      [
        storedCustom("l1"),
        storedCustom("l2"),
        storedCustom("l3"),
        storedCustom("l4", { name: "Bottle of white wine" }),
        storedCustom("l5", { unitPriceGross: "9.00" }),
        storedCustom("l6"),
      ],
      [
        listedCustom("l1", 1, oneCake),
        listedCustom("l2", 2, oneCake),
        listedCustom("l3", 3, oneCake),
        listedCustom("l4", 4, { name: "Bottle of white wine" }),
        listedCustom("l5", 5, { unitPriceGross: "9.00" }),
        listedCustom("l6", 6),
      ],
    );
    expect(
      counter().store.lines.map((line) => [line.product.name, line.quantity, line.portionLineIds]),
    ).toEqual([
      ["Birthday cake", "3", ["l1", "l2", "l3"]],
      ["Bottle of white wine", "1", undefined],
      ["Birthday cake", "1", undefined],
      ["Birthday cake", "1", undefined],
    ]);

    const basket = counter().shadowRoot!.querySelector("till-basket")!;
    await basket.updateComplete;
    expect(basket.querySelector("[data-split-draft-line]")).toBeNull();
    counter().store.setLineQuantity(0, "2");
    emit(counter(), "park-order", { label: undefined });
    await flush(el);
    expect((update.mock.calls[0]![1] as { lines: object[] }).lines).toEqual([
      { workingOrderLineId: "l1", custom: true, quantity: "1", makeAt: KITCHEN.id },
      { workingOrderLineId: "l2", custom: true, quantity: "1", makeAt: KITCHEN.id },
      { workingOrderLineId: "l4", custom: true, quantity: "1", makeAt: KITCHEN.id },
      { workingOrderLineId: "l5", custom: true, quantity: "1", makeAt: KITCHEN.id },
      { workingOrderLineId: "l6", custom: true, quantity: "1", makeAt: KITCHEN.id },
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
    emit(counter(), "confirm-payment", { method: "cash", amount: "20" });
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

  it("dismisses Custom item approval when the Counter switches to collection", async () => {
    const { el, counter } = await pinApp();
    expect(await askPin(el, counter())).not.toBeNull();

    counter().stage = "collect";
    await flush(el);
    counter().stage = "order";
    await flush(el);

    expect(approval(counter())).toBeNull();
    expect(windowOf(counter())).toBeNull();
  });

  it.each([
    ["slides away", false],
    ["goes at once", true],
  ] as const)(
    "Escape on the Custom item PIN window closes it at once, and the window %s",
    async (_, reduced) => {
      await commands.emulateReducedMotion(reduced);
      onTestFinished(() => commands.emulateReducedMotion(false));
      const { el, counter } = await pinApp();
      el.style.setProperty("--wt-duration-move", "9s");
      const pin = (await askPin(el, counter()))!;
      const dialog = pin.shadowRoot!.querySelector("wt-dialog")!;
      const native = dialog.shadowRoot!.querySelector("dialog")!;
      expect(dialog.querySelector("wt-full-screen-panel[rising]")).not.toBeNull();
      await endSlideOf(pin);
      const heard: string[] = [];
      for (const type of ["override-cancel", "wt-close"])
        pin.addEventListener(type, () => heard.push(type));
      await userEvent.keyboard("{Escape}");
      await flush(el);
      expect(dialog.open).toBe(false);
      expect(heard).toEqual(["override-cancel"]);
      expect(native.matches(":modal")).toBe(false);
      if (reduced) {
        expect(approval(counter())).toBeNull();
        return;
      }
      // Long after its page has heard the window closed and stopped drawing it.
      await frames(3);
      await flush(el);
      expect(approval(counter())).toBe(pin);
      await expectSlidesAway(pin);
      expect(approval(counter())).toBeNull();
    },
  );

  it("does not open Custom item when a cancelled PIN check later accepts", async () => {
    const check = deferred<void>();
    const approveCustomItem = vi.fn().mockReturnValue(check.promise);
    const { el, counter } = await pinApp({ api: { approveCustomItem } });
    const dialog = (await askPin(el, counter()))!;
    await enterPin(el, dialog);
    expect(approveCustomItem).toHaveBeenCalledOnce();

    emit(dialog, "override-cancel");
    await flush(el);
    expect(approval(counter())).toBeNull();
    check.resolve();
    await flush(el);

    expect(windowOf(counter())).toBeNull();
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
    emit(counter(), "confirm-payment", { method: "cash", amount: "20" });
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
        timeZone: "Europe/Madrid",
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
    expect(text(dialog.shadowRoot!.querySelector(".sheet-content"))).toContain(
      t("override.pin_invalid"),
    );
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
    expect(text(dialog.shadowRoot!.querySelector(".sheet-content"))).toContain(
      `${t("override.pin_throttled")} ${t("login.throttled").replace("{n}", "30")}`,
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

  it.each(["network", "other"])(
    "retries only the custom item approver list after a %s failure",
    async (failure) => {
      const error = failure === "network" ? new TypeError("Failed to fetch") : new Error();
      const listApprovers = vi.fn().mockRejectedValueOnce(error).mockResolvedValue(APPROVERS);
      const { el, counter, api } = await pinApp({ api: { listApprovers } });
      const dialog = await askPin(el, counter());
      expect(dialog).not.toBeNull();
      const root = dialog!.shadowRoot!;
      expect(text(root.querySelector(".sheet-content"))).toContain(
        failure === "network" ? "Can't reach the box." : t("custom_item.approvers_failed"),
      );
      expect(root.querySelector("wt-combobox")).toBeNull();
      expect(windowOf(counter())).toBeNull();
      expect(appRefusal(el)).toBeNull();
      root.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
      await flush(el);
      expect(listApprovers).toHaveBeenCalledTimes(2);
      expect(root.querySelector("[data-first-read-retry]")).toBeNull();
      expect(root.querySelector("wt-combobox")).not.toBeNull();
      expect(api.approveCustomItem).not.toHaveBeenCalled();
      expect(windowOf(counter())).toBeNull();
    },
  );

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
    vi.mocked(api.parkOrder).mockRejectedValueOnce({ code: "service_zone.closed" });
    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await flush(el);
    expect(store.customItemApproval).toBeUndefined();
    emit(lock(el), "logged-in", { personId: "p2", displayName: "Bea", permissions: [] });
    await flush(el);
    expect(api.parkOrder).toHaveBeenCalledOnce();
    vi.mocked(api.parkOrder).mockClear();
    expect(counter().store.lines).toHaveLength(1);
    emit(counter(), "park-order", { label: undefined });
    await flush(el);
    expect(parkBody(api)).not.toHaveProperty("customItemApproval");
  });
});

describe("a custom item's approval at Pay", () => {
  const NOT_PERMITTED = {
    code: "authorization.not_permitted",
    status: 403,
    permission: "order.custom_item",
  };
  const byLuis = { customItemApproval: { override: { personId: "m-2", pin: "5678" } } };
  const noDeadEnds = vi.fn().mockResolvedValue({ sends: false, deadEnds: [], stations: [] });
  const tender = (counter: TillCounterScreen) =>
    counter.shadowRoot!.querySelector("till-tender-pay")!;
  const press = async (el: TillApp, counter: TillCounterScreen, selector: string) => {
    tender(counter).shadowRoot!.querySelector<HTMLElement>(selector)!.click();
    await flush(el);
    await approval(counter)?.updateComplete;
  };
  const cancelPin = async (el: TillApp, counter: TillCounterScreen) => {
    emit(approval(counter)!, "override-cancel");
    await flush(el);
  };

  /** Marta approved the cake, then Bea, who may not add custom items, signed in. */
  async function approvalGone(
    options: { api?: Record<string, unknown>; offers?: ZoneOffers } = {},
  ) {
    const app = await pinApp({
      ...options,
      api: { askSaleDeadEnds: noDeadEnds, ...options.api },
    });
    await fillIn(app.el, await approvedWindow(app.el, app.counter()), {
      name: "Birthday cake",
      price: "12.50",
    });
    vi.mocked(app.api.parkOrder).mockRejectedValueOnce({ code: "service_zone.closed" });
    emit(app.el.shadowRoot!.querySelector("till-shell")!, "logout");
    await flush(app.el);
    emit(lock(app.el), "logged-in", { personId: "p2", displayName: "Bea", permissions: [] });
    await flush(app.el);
    expect(app.api.parkOrder).toHaveBeenCalledOnce();
    vi.mocked(app.api.parkOrder).mockClear();
    vi.mocked(app.api.approveCustomItem).mockClear();
    noDeadEnds.mockClear();
    return app;
  }

  describe("before the customer pays", () => {
    it("Cancel answers false, and a right PIN answers true once the kitchen question is asked", async () => {
      const { el, api, counter } = await approvalGone();
      const answers: boolean[] = [];
      emit(tender(counter()), "check-before-tender", {
        resolve: (proceed: boolean) => answers.push(proceed),
      });
      await flush(el);
      expect(approval(counter())!.sheet).toEqual({
        heading: t("override.title"),
        prompt: t("custom_item.approval_at_pay"),
      });
      await cancelPin(el, counter());
      expect(answers).toEqual([false]);
      expect(noDeadEnds).not.toHaveBeenCalled();

      emit(tender(counter()), "check-before-tender", {
        resolve: (proceed: boolean) => answers.push(proceed),
      });
      await flush(el);
      await enterPin(el, approval(counter())!, "m-2", "5678");
      expect(api.approveCustomItem).toHaveBeenCalledExactlyOnceWith("m-2", "5678", {
        signal: expect.any(AbortSignal),
      });
      expect(noDeadEnds).toHaveBeenCalledOnce();
      expect(answers).toEqual([false, true]);
      expect(approval(counter())).toBeNull();
      expect(counter().store.customItemApproval).toEqual(byLuis.customItemApproval.override);
    });

    it("asks a takeaway basket's rate only after a right PIN", async () => {
      const { el, counter } = await approvalGone();
      counter().store.setDiningStart({ policy: "takeaway", startsAs: "takeaway" });
      await flush(el);
      const answers: boolean[] = [];
      emit(tender(counter()), "check-before-tender", {
        resolve: (proceed: boolean) => answers.push(proceed),
      });
      await flush(el);
      const rates = () => el.shadowRoot!.querySelector("till-custom-item-rates-dialog");
      expect(approval(counter())).not.toBeNull();
      expect(rates()).toBeNull();
      expect(noDeadEnds).not.toHaveBeenCalled();
      await enterPin(el, approval(counter())!, "m-2", "5678");
      expect(approval(counter())).toBeNull();
      expect(rates()).not.toBeNull();
      expect(noDeadEnds).toHaveBeenCalledOnce();
      expect(answers).toEqual([]);
    });

    it("the Counter's Pay asks for the PIN before the payment window saves anything; a right PIN saves it with the approval", async () => {
      const { el, api, counter } = await approvalGone();
      await press(el, counter(), "[data-counter-pay]");
      expect(approval(counter())).not.toBeNull();
      await cancelPin(el, counter());
      expect(api.parkOrder).not.toHaveBeenCalled();
      await press(el, counter(), "[data-counter-pay]");
      await enterPin(el, approval(counter())!, "m-2", "5678");
      await flush(el, 6);
      expect(api.parkOrder).toHaveBeenCalledOnce();
      expect(vi.mocked(api.parkOrder).mock.calls[0]![0]).toMatchObject(byLuis);
    });

    it("a basket whose approval is kept is not asked", async () => {
      const { el, counter, api } = await pinApp({ api: { askSaleDeadEnds: noDeadEnds } });
      await fillIn(el, await approvedWindow(el, counter()), {
        name: "Birthday cake",
        price: "12.50",
      });
      vi.mocked(api.listApprovers).mockClear();
      await press(el, counter(), "[data-counter-pay]");
      expect(approval(counter())).toBeNull();
      expect(api.listApprovers).not.toHaveBeenCalled();
      expect(vi.mocked(api.parkOrder).mock.calls[0]![0]).toMatchObject(byMarta);
    });

    it("an operator who holds the permission is not asked", async () => {
      const listApprovers = vi.fn().mockResolvedValue(APPROVERS);
      const { el, api, counter } = await counterApp({
        api: { askSaleDeadEnds: noDeadEnds, listApprovers },
      });
      await fillIn(el, await openWindow(el, counter()), { name: "Birthday cake", price: "12.50" });
      await press(el, counter(), "[data-counter-pay]");
      expect(approval(counter())).toBeNull();
      expect(listApprovers).not.toHaveBeenCalled();
      expect(api.parkOrder).toHaveBeenCalledOnce();
      expect(vi.mocked(api.parkOrder).mock.calls[0]![0]).not.toHaveProperty("customItemApproval");
    });
  });

  describe("a send the box refuses for the approval", () => {
    const reader = {
      getTill: vi.fn().mockResolvedValue({
        ...till,
        takeawayVat: true,
        takeawayVatRates: RATES,
        cardProvider: "simulator",
        capabilities: ["print-receipt", "integrated-card-payment"],
      }),
    };
    const sends = {
      cash: {
        api: "recordSale",
        answer: invoiceOf("12.50"),
        send: (counter: TillCounterScreen) =>
          emit(counter, "confirm-payment", { method: "cash", amount: "20" }),
        approvalOf: (call: unknown[]) => call.at(-1),
        extra: {},
      },
      reader: {
        api: "pay",
        answer: { outcome: "declined" },
        send: (counter: TillCounterScreen) => emit(counter, "collect-card", { readerId: "r-2" }),
        approvalOf: (call: unknown[]) =>
          (call[0] as { customItemApproval?: unknown }).customItemApproval,
        extra: reader,
      },
      park: {
        api: "parkOrder",
        answer: { id: "wo-1", orderNumber: 5 },
        send: (counter: TillCounterScreen) => emit(counter, "park-order", { label: undefined }),
        approvalOf: (call: unknown[]) =>
          (call[0] as { customItemApproval?: unknown }).customItemApproval,
        extra: {},
      },
    } as const;

    it.each(Object.keys(sends) as (keyof typeof sends)[])(
      "%s: a PIN changed or throttled since opens the dialog, and a right PIN sends it again with the new approval",
      async (which) => {
        const each = sends[which];
        const send = vi.fn().mockRejectedValueOnce(NOT_PERMITTED).mockResolvedValue(each.answer);
        const { el, api, counter } = await pinApp({ api: { ...each.extra, [each.api]: send } });
        await fillIn(el, await approvedWindow(el, counter()), {
          name: "Birthday cake",
          price: "12.50",
        });
        vi.mocked(api.approveCustomItem).mockClear();
        each.send(counter());
        await flush(el, 6);
        expect(send).toHaveBeenCalledOnce();
        expect(each.approvalOf(send.mock.calls[0]!)).toEqual(byMarta.customItemApproval);
        expect(approval(counter())!.sheet).toEqual({
          heading: t("override.title"),
          prompt: t("custom_item.approval_refused"),
        });
        expect(counter().store.customItemApproval).toBeUndefined();
        await enterPin(el, approval(counter())!, "m-2", "5678");
        await flush(el, 6);
        expect(api.approveCustomItem).toHaveBeenCalledExactlyOnceWith("m-2", "5678", {
          signal: expect.any(AbortSignal),
        });
        expect(send).toHaveBeenCalledTimes(2);
        expect(each.approvalOf(send.mock.calls[1]!)).toEqual(byLuis.customItemApproval);
        expect(approval(counter())).toBeNull();
      },
    );

    it("a holder whose permission was taken away mid-shift is asked, and the payment is sent again with the approval", async () => {
      const recordSale = vi
        .fn()
        .mockRejectedValueOnce(NOT_PERMITTED)
        .mockResolvedValue(invoiceOf("12.50"));
      const { el, counter } = await counterApp({
        api: {
          recordSale,
          listApprovers: vi.fn().mockResolvedValue(APPROVERS),
          approveCustomItem: vi.fn().mockResolvedValue(undefined),
        },
      });
      await fillIn(el, await openWindow(el, counter()), { name: "Birthday cake", price: "12.50" });
      emit(counter(), "confirm-payment", { method: "cash", amount: "20" });
      await flush(el, 6);
      expect(recordSale.mock.calls[0]!).toHaveLength(12);
      await enterPin(el, approval(counter())!, "m-2", "5678");
      await flush(el, 6);
      expect(recordSale).toHaveBeenCalledTimes(2);
      expect(recordSale.mock.calls[1]!.at(-1)).toEqual(byLuis.customItemApproval);
    });

    it("a refusal that arrives with the Counter off screen says why", async () => {
      let refuse!: (reason: unknown) => void;
      const recordSale = vi.fn(() => new Promise((_resolve, reject) => (refuse = reject)));
      const { el, counter } = await pinApp({ api: { recordSale } });
      await fillIn(el, await approvedWindow(el, counter()), {
        name: "Birthday cake",
        price: "12.50",
      });
      const store = counter().store;
      emit(counter(), "confirm-payment", { method: "cash", amount: "20" });
      await flush(el);
      (el as unknown as { activeTabKey?: string }).activeTabKey = "floor";
      await flush(el);
      expect(el.shadowRoot!.querySelector("till-counter-screen")).toBeNull();
      refuse(NOT_PERMITTED);
      await flush(el, 6);
      expect(text(appRefusal(el))).toContain(t("custom_item.approval_off_screen"));
      expect(store.customItemApproval).toBeUndefined();
      expect(recordSale).toHaveBeenCalledOnce();
    });

    it("Cancel sends nothing more and leaves no approval", async () => {
      const recordSale = vi.fn().mockRejectedValue(NOT_PERMITTED);
      const { el, counter } = await pinApp({ api: { recordSale } });
      await fillIn(el, await approvedWindow(el, counter()), {
        name: "Birthday cake",
        price: "12.50",
      });
      emit(counter(), "confirm-payment", { method: "cash", amount: "20" });
      await flush(el, 6);
      await cancelPin(el, counter());
      await flush(el, 6);
      expect(recordSale).toHaveBeenCalledOnce();
      expect(approval(counter())).toBeNull();
      expect(counter().store.customItemApproval).toBeUndefined();
      expect(counter().store.lines).toHaveLength(1);
    });

    it("Place: a refused park opens the dialog and parks again with the new approval", async () => {
      const parkOrder = vi.fn().mockRejectedValueOnce(NOT_PERMITTED).mockResolvedValue({
        id: "wo-1",
        orderNumber: 5,
      });
      const { el, counter } = await pinApp({
        offers: { ...offers, context: { ...offers.context, serviceMode: "ticket_then_pay" } },
        api: { parkOrder, askSaleDeadEnds: noDeadEnds },
      });
      await fillIn(el, await approvedWindow(el, counter()), {
        name: "Birthday cake",
        price: "12.50",
      });
      emit(counter(), "place-order");
      await flush(el, 6);
      await enterPin(el, approval(counter())!, "m-2", "5678");
      await flush(el, 6);
      expect(parkOrder).toHaveBeenCalledTimes(2);
      expect(parkOrder.mock.calls[1]![0]).toMatchObject(byLuis);
    });

    it("the Counter's bill Pay: a refused save opens the dialog and saves again with the new approval", async () => {
      const parkOrder = vi.fn().mockRejectedValueOnce(NOT_PERMITTED).mockResolvedValue({
        id: "wo-1",
        orderNumber: 5,
      });
      const { el, counter } = await pinApp({ api: { parkOrder } });
      await fillIn(el, await approvedWindow(el, counter()), {
        name: "Birthday cake",
        price: "12.50",
      });
      emit(counter(), "counter-bill-pay", {});
      await flush(el, 6);
      await enterPin(el, approval(counter())!, "m-2", "5678");
      await flush(el, 6);
      expect(parkOrder).toHaveBeenCalledTimes(2);
      expect(parkOrder.mock.calls[1]![0]).toMatchObject(byLuis);
    });

    it("with a late-dish PIN in the same send it opens the custom item's dialog, not the late dish's", async () => {
      const parkOrder = vi
        .fn()
        .mockRejectedValueOnce({
          code: "menu_period.ended",
          status: 409,
          departmentId: "department-default",
          menus: [{ menuId: "cat-default", periodName: "Breakfast" }],
          menuItemIds: ["offer-tostada"],
          needsManager: true,
          timeZone: "Europe/Madrid",
        })
        .mockRejectedValueOnce({
          code: "authorization.not_permitted",
          status: 403,
          permission: "venue.configure",
        })
        .mockRejectedValueOnce(NOT_PERMITTED)
        .mockResolvedValue({ id: "wo-1", orderNumber: 5 });
      const { el, counter } = await pinApp({
        api: {
          parkOrder,
          serviceDayAuthorizers: vi.fn().mockResolvedValue([APPROVERS[0]]),
        },
      });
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
      const lateDialog = () => el.shadowRoot!.querySelector("till-supervisor-override-dialog");
      emit(lateDialog()!, "override-confirm", { personId: "m-1", pin: "0000" });
      await flush(el, 6);
      expect(parkOrder).toHaveBeenCalledTimes(3);
      expect(parkOrder.mock.calls[2]![0]).toMatchObject({
        lateSend: { menuIds: ["cat-default"], override: { personId: "m-1", pin: "0000" } },
      });
      expect(lateDialog()).toBeNull();
      expect(approval(counter())!.sheet!.prompt).toBe(t("custom_item.approval_refused"));
      await enterPin(el, approval(counter())!, "m-2", "5678");
      await flush(el, 6);
      expect(parkOrder).toHaveBeenCalledTimes(4);
      expect(parkOrder.mock.calls[3]![0]).toMatchObject({
        lateSend: { menuIds: ["cat-default"], override: { personId: "m-1", pin: "0000" } },
        ...byLuis,
      });
    });
  });

  describe("a stored order whose custom line has no id yet", () => {
    const readerTill = vi.fn().mockResolvedValue({
      ...till,
      takeawayVat: true,
      takeawayVatRates: RATES,
      cardProvider: "simulator",
      capabilities: ["print-receipt", "integrated-card-payment"],
    });
    let stored: Record<"retrieveWorkingOrder" | "getTabLines", ReturnType<typeof vi.fn>>;
    beforeEach(() => {
      stored = {
        // The basket's own id, as the box answers for the order it stored.
        retrieveWorkingOrder: vi.fn(async (id: string) => ({
          ...parked([storedCustom("l1")]),
          id,
        })),
        getTabLines: vi.fn().mockResolvedValue({ revision: 2, lines: [listedCustom("l1", 1)] }),
      };
    });
    const sentLines = (pay: ReturnType<typeof vi.fn>, call: number) =>
      (pay.mock.calls[call]![0] as { lines: object[] }).lines;
    const asNew = [{ custom: cake, quantity: "1", makeAt: null }];

    async function readerBasket(pay: ReturnType<typeof vi.fn>) {
      const app = await pinApp({ api: { pay, getTill: readerTill, ...stored } });
      await fillIn(app.el, await approvedWindow(app.el, app.counter()), {
        name: "Birthday cake",
        price: "12.50",
      });
      return app;
    }
    const collect = async (el: TillApp, counter: TillCounterScreen) => {
      emit(counter, "collect-card", { readerId: "r-2" });
      await flush(el, 6);
    };

    it("a second Pay after a declined reader sends the line by its id and no approval", async () => {
      const pay = vi.fn().mockResolvedValue({ outcome: "declined" });
      const { el, counter } = await readerBasket(pay);
      await collect(el, counter());
      expect(sentLines(pay, 0)).toEqual(asNew);
      expect(counter().store.lines.map((line) => line.workingOrderLineId)).toEqual(["l1"]);
      await collect(el, counter());
      expect(pay).toHaveBeenCalledTimes(2);
      expect(sentLines(pay, 1)).toEqual([
        { workingOrderLineId: "l1", custom: true, quantity: "1", makeAt: KITCHEN.id },
      ]);
      expect(pay.mock.calls[1]![0]).not.toHaveProperty("customItemApproval");
    });

    it("after a timed-out reader the lines stay as sent, and are read once its resend is declined", async () => {
      const pay = vi
        .fn()
        .mockResolvedValueOnce({ outcome: "timeout" })
        .mockResolvedValue({ outcome: "declined" });
      const { el, counter } = await readerBasket(pay);
      await collect(el, counter());
      expect(counter().store.lines.map((line) => line.workingOrderLineId)).toEqual([undefined]);
      expect(stored.getTabLines).not.toHaveBeenCalled();
      await collect(el, counter());
      expect(pay.mock.calls[1]![0]).toEqual(pay.mock.calls[0]![0]);
      expect(sentLines(pay, 1)).toEqual(asNew);
      expect(pay.mock.calls[1]![0]).toMatchObject(byMarta);
      expect(counter().store.lines.map((line) => line.workingOrderLineId)).toEqual(["l1"]);
      await collect(el, counter());
      expect(sentLines(pay, 2)).toEqual([
        { workingOrderLineId: "l1", custom: true, quantity: "1", makeAt: KITCHEN.id },
      ]);
    });

    it("after a timed-out reader, another operator's Pay is not asked for a PIN: nothing new is sent", async () => {
      const pay = vi.fn().mockResolvedValue({ outcome: "timeout" });
      const { el, api, counter } = await readerBasket(pay);
      Object.assign(api, { askSaleDeadEnds: noDeadEnds });
      await collect(el, counter());
      emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
      await flush(el);
      emit(lock(el), "logged-in", { personId: "p2", displayName: "Bea", permissions: [] });
      await flush(el);
      expect(counter().store.lines.map((line) => line.workingOrderLineId)).toEqual([undefined]);
      vi.mocked(api.listApprovers).mockClear();
      const answers: boolean[] = [];
      emit(counter().shadowRoot!.querySelector("till-tender-pay")!, "check-before-tender", {
        resolve: (proceed: boolean) => answers.push(proceed),
      });
      await flush(el);
      expect(approval(counter())).toBeNull();
      expect(api.listApprovers).not.toHaveBeenCalled();
      expect(answers).toEqual([true]);
    });

    it("after a reader payment with no answer the lines stay as sent", async () => {
      const pay = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockImplementation(() => new Promise(() => {}));
      const { el, counter } = await readerBasket(pay);
      await collect(el, counter());
      expect(counter().store.lines.map((line) => line.workingOrderLineId)).toEqual([undefined]);
      expect(stored.getTabLines).not.toHaveBeenCalled();
      await collect(el, counter());
      expect(sentLines(pay, 1)).toEqual(asNew);
      expect(pay.mock.calls[1]![0]).toMatchObject(byMarta);
    });

    const unanswered = [
      ["timed out", () => vi.fn().mockResolvedValueOnce({ outcome: "timeout" })],
      ["got no answer", () => vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch"))],
    ] as const;

    it.each(unanswered)(
      "a reader payment that %s holds the basket, so an edit is refused and Park saves nothing",
      async (_, payOf) => {
        const pay = payOf();
        const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 4 });
        const { el, counter } = await pinApp({
          api: {
            pay,
            getTill: readerTill,
            ...stored,
            updateWorkingOrder,
            getKitchenNote: vi.fn().mockResolvedValue(parked([]).kitchenNote),
          },
        });
        await fillIn(el, await approvedWindow(el, counter()), {
          name: "Birthday cake",
          price: "12.50",
        });
        await collect(el, counter());
        expect(counter().store.persisted).toBe(true);
        expect(counter().store.editsLocked).toBe(true);
        counter().store.setLineQuantity(0, "2");
        expect(counter().store.lines[0]!.quantity).toBe("1");
        emit(counter(), "place-order");
        await flush(el, 8);
        emit(counter(), "park-order", { label: undefined });
        await flush(el, 8);
        expect(updateWorkingOrder).not.toHaveBeenCalled();
      },
    );

    it.each(unanswered)(
      "a reader payment that %s: cash and Place are refused, saying the reader has not answered",
      async (_, payOf) => {
        const pay = payOf();
        const recordSale = vi.fn().mockResolvedValue(invoiceOf("12.50"));
        const placeOrder = vi.fn().mockResolvedValue({ id: "wo-1", status: "placed" });
        const { el, counter } = await pinApp({
          api: {
            pay,
            getTill: readerTill,
            ...stored,
            recordSale,
            placeOrder,
            askSaleDeadEnds: noDeadEnds,
            getKitchenNote: vi.fn().mockResolvedValue(parked([]).kitchenNote),
          },
        });
        await fillIn(el, await approvedWindow(el, counter()), {
          name: "Birthday cake",
          price: "12.50",
        });
        await collect(el, counter());
        emit(counter(), "confirm-payment", { method: "cash", amount: "20" });
        await flush(el, 6);
        expect(recordSale).not.toHaveBeenCalled();
        expect(text(appRefusal(el))).toContain(t("held.card_unanswered"));
        emit(counter(), "place-order");
        await flush(el, 6);
        expect(placeOrder).not.toHaveBeenCalled();
        expect(text(appRefusal(el))).toContain(t("held.card_unanswered"));
      },
    );

    it.each(unanswered)(
      "a reader payment that %s is sent again as it was, and a decline then reads the line's id and frees the basket",
      async (_, payOf) => {
        const pay = payOf().mockResolvedValue({ outcome: "declined" });
        const { el, counter } = await pinApp({
          api: {
            pay,
            getTill: readerTill,
            ...stored,
            getKitchenNote: vi.fn().mockResolvedValue(parked([]).kitchenNote),
          },
        });
        await fillIn(el, await approvedWindow(el, counter()), {
          name: "Birthday cake",
          price: "12.50",
        });
        await collect(el, counter());
        expect(counter().store.editsLocked).toBe(true);
        await collect(el, counter());
        expect(pay).toHaveBeenCalledTimes(2);
        expect(sentLines(pay, 1)).toEqual(asNew);
        expect(counter().store.lines.map((line) => line.workingOrderLineId)).toEqual(["l1"]);
        expect(counter().store.editsLocked).toBe(false);
      },
    );

    /** A basket of a custom item and a dish of menu version v1, held by a reader payment `pay`
     * leaves unanswered; then a sign-in reads the menu's version v2. */
    async function heldAcrossNewerMenu(pay: ReturnType<typeof vi.fn>, available = true) {
      const app = await pinApp({
        offers: tostadaMenu("v1"),
        api: {
          pay,
          getTill: readerTill,
          ...stored,
          listZoneOffers: vi.fn().mockResolvedValue(tostadaMenu("v1")),
        },
      });
      const { el, api, counter } = app;
      await fillIn(el, await approvedWindow(el, counter()), {
        name: "Birthday cake",
        price: "12.50",
      });
      counter().store.addProduct(menuOfferToTillProduct(tostadaOffer(), "v1"), "1");
      await collect(el, counter());
      expect(counter().store.editsHeldFor).toBe("card_unanswered");
      vi.mocked(api.listDefaultZoneOffers).mockResolvedValue(tostadaMenu("v2", available));
      vi.mocked(api.listZoneOffers).mockResolvedValue(tostadaMenu("v2", available));
      emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
      await flush(el);
      emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
      await flush(el, 8);
      return app;
    }
    const versions = (counter: TillCounterScreen) =>
      counter.store.lines.map((line) => line.product.menuVersionId);
    const tenderButton = (counter: TillCounterScreen, selector: string) =>
      counter
        .shadowRoot!.querySelector("till-tender-pay")!
        .shadowRoot!.querySelector<HTMLButtonElement>(selector)!;

    it("a sign-in or a menu review while the reader has not answered leaves the basket as sent, and Retry sends the same lines", async () => {
      const pay = vi
        .fn()
        .mockResolvedValueOnce({ outcome: "timeout" })
        .mockResolvedValue({ outcome: "declined" });
      const { el, counter } = await heldAcrossNewerMenu(pay);
      expect(versions(counter())).toEqual([undefined, "v1"]);

      el.shadowRoot!.querySelector<HTMLElement>("[data-menu-review]")!.click();
      await flush(el, 8);
      expect(versions(counter())).toEqual([undefined, "v1"]);
      expect(counter().store.dirty).toBe(false);
      expect(text(appRefusal(el))).toContain(t("held.card_unanswered"));
      tenderButton(counter(), "wt-button.retry").click();
      await flush(el, 6);
      expect(pay).toHaveBeenCalledTimes(2);
      expect(sentLines(pay, 1)).toEqual(sentLines(pay, 0));
    });

    it("after a reader payment with no answer, a sign-in that reads a newer menu leaves Pay open", async () => {
      const pay = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch"));
      const { el, counter } = await heldAcrossNewerMenu(pay);
      expect(versions(counter())).toEqual([undefined, "v1"]);
      const payButton = tenderButton(counter(), "wt-button[data-counter-pay]");
      expect(payButton.disabled).toBe(false);
      payButton.click();
      await flush(el, 8);
      expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).not.toBeNull();
    });

    it("a sign-in that reads a newer menu without the dish leaves Pay open on a basket waiting for the reader", async () => {
      const pay = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch"));
      const { counter } = await heldAcrossNewerMenu(pay, false);
      expect(counter().store.lines[1]!.blocked).toBe("unavailable");
      expect(tenderButton(counter(), "wt-button[data-counter-pay]").disabled).toBe(false);
    });

    it.each([
      [
        "before the box took the edit",
        2,
        [
          ["l1", "Birthday cake"],
          [undefined, "Candles"],
        ],
      ],
      [
        "after the box took the edit",
        3,
        [
          ["l1", "Birthday cake"],
          ["l2", "Candles"],
        ],
      ],
    ] as const)(
      "a saved order's new custom item whose resent reader payment is refused %s keeps every line, and the basket can be changed",
      async (_, revision, lines) => {
        const pay = vi
          .fn()
          .mockRejectedValueOnce(new TypeError("Failed to fetch"))
          .mockRejectedValueOnce({ code: "device.forbidden_action", action: "pay", status: 403 });
        const { el, counter } = await reopened([storedCustom("l1")], [listedCustom("l1", 1)], {
          pay,
          getTill: readerTill,
        });
        await fillIn(el, await openWindow(el, counter()), { name: "Candles", price: "2.00" });
        await collect(el, counter());
        expect(counter().store.editsHeldFor).toBe("card_unanswered");
        const candles = storedCustom("l2", { name: "Candles", unitPriceGross: "2.00" });
        vi.mocked(counter().api.retrieveWorkingOrder).mockResolvedValue({
          ...parked(revision === 2 ? [storedCustom("l1")] : [storedCustom("l1"), candles]),
          revision,
        } as never);
        vi.mocked(counter().api.getTabLines).mockResolvedValue({
          revision,
          receiptTradingName: null,
          lines:
            revision === 2
              ? [listedCustom("l1", 1)]
              : [listedCustom("l1", 1), listedCustom("l2", 2, { name: "Candles" })],
        });
        await collect(el, counter());
        expect(pay).toHaveBeenCalledTimes(2);
        expect(
          counter().store.lines.map((line) => [line.workingOrderLineId, line.product.name]),
        ).toEqual(lines);
        expect(counter().store.editsLocked).toBe(false);
        counter().store.setLineQuantity(1, "2");
        expect(counter().store.lines[1]!.quantity).toBe("2");
      },
    );

    it("a saved order's new custom item whose resent reader payment is refused for its approval, before the box took the edit, is paid with the item after a PIN", async () => {
      const pay = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockRejectedValueOnce(NOT_PERMITTED)
        .mockResolvedValue({ outcome: "declined" });
      const { el, counter } = await reopened(
        [storedCustom("l1")],
        [listedCustom("l1", 1)],
        { pay, getTill: readerTill },
        pinApp,
      );
      await fillIn(el, await approvedWindow(el, counter()), { name: "Candles", price: "2.00" });
      await collect(el, counter());
      expect(counter().store.editsHeldFor).toBe("card_unanswered");
      await collect(el, counter());
      expect(pay).toHaveBeenCalledTimes(2);
      expect(approval(counter())!.sheet!.prompt).toBe(t("custom_item.approval_refused"));
      await enterPin(el, approval(counter())!, "m-2", "5678");
      await flush(el, 6);
      expect(pay).toHaveBeenCalledTimes(3);
      expect(sentLines(pay, 2)).toEqual([
        { workingOrderLineId: "l1", custom: true, quantity: "1", makeAt: KITCHEN.id },
        {
          custom: { name: "Candles", unitPriceGross: "2.00", takeawayRateBp: null },
          quantity: "1",
          makeAt: null,
        },
      ]);
      expect(pay.mock.calls[2]![0]).toMatchObject({ edit: { revision: 2 }, ...byLuis });
    });

    it("a saved order's new custom item whose resent reader payment is refused, and whose order cannot then be read, is held as unread", async () => {
      const pay = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockRejectedValueOnce({ code: "device.forbidden_action", action: "pay", status: 403 });
      const { el, counter } = await reopened([storedCustom("l1")], [listedCustom("l1", 1)], {
        pay,
        getTill: readerTill,
      });
      await fillIn(el, await openWindow(el, counter()), { name: "Candles", price: "2.00" });
      await collect(el, counter());
      vi.mocked(counter().api.retrieveWorkingOrder).mockRejectedValue({
        code: "server.internal",
        status: 500,
      });
      await collect(el, counter());
      expect(counter().store.editsHeldFor).toBe("unread");
      expect(counter().store.lines.map((line) => line.product.name)).toEqual([
        "Birthday cake",
        "Candles",
      ]);
      expect(text(appRefusal(el))).toContain(t("held.reread_failed"));
    });

    const definite = [
      ["the reader is not set up", { code: "device.forbidden_action", action: "pay", status: 403 }],
      ["the menu has changed", { code: "menu.version_changed", status: 409, menus: [] }],
    ] as const;

    it.each(definite)(
      "a resent reader payment refused because %s reads the order back, freeing the basket",
      async (_, refusal) => {
        const pay = vi
          .fn()
          .mockResolvedValueOnce({ outcome: "timeout" })
          .mockRejectedValueOnce(refusal);
        const { el, counter } = await readerBasket(pay);
        await collect(el, counter());
        expect(counter().store.editsHeldFor).toBe("card_unanswered");
        await collect(el, counter());
        expect(pay).toHaveBeenCalledTimes(2);
        expect(stored.getTabLines).toHaveBeenCalled();
        expect(counter().store.lines.map((line) => line.workingOrderLineId)).toEqual(["l1"]);
        expect(counter().store.editsLocked).toBe(false);
        expect(text(appRefusal(el))).not.toContain(t("held.card_unanswered"));
      },
    );

    it.each(definite)(
      "a resent reader payment refused because %s, whose order then cannot be read, holds the basket as unread",
      async (_, refusal) => {
        const pay = vi
          .fn()
          .mockResolvedValueOnce({ outcome: "timeout" })
          .mockRejectedValueOnce(refusal);
        const { el, counter } = await readerBasket(pay);
        await collect(el, counter());
        stored.retrieveWorkingOrder.mockRejectedValue({ code: "server.internal", status: 500 });
        stored.getTabLines.mockRejectedValue({ code: "server.internal", status: 500 });
        await collect(el, counter());
        expect(counter().store.editsHeldFor).toBe("unread");
        expect(text(appRefusal(el))).toContain(t("held.reread_failed"));
        await collect(el, counter());
        expect(pay).toHaveBeenCalledTimes(2);
      },
    );

    it("a resent reader payment refused because the first is still in progress keeps the basket waiting for the reader", async () => {
      const pay = vi
        .fn()
        .mockResolvedValueOnce({ outcome: "timeout" })
        .mockRejectedValueOnce({ code: "order.payment_in_flight", status: 409 })
        .mockResolvedValue({ outcome: "declined" });
      const { el, counter } = await readerBasket(pay);
      await collect(el, counter());
      await collect(el, counter());
      expect(counter().store.editsHeldFor).toBe("card_unanswered");
      expect(stored.getTabLines).not.toHaveBeenCalled();
      expect(text(appRefusal(el))).toContain(t("sale.payment_in_flight"));
      await collect(el, counter());
      expect(pay).toHaveBeenCalledTimes(3);
      expect(sentLines(pay, 2)).toEqual(sentLines(pay, 0));
    });

    it("a basket changed while the reader has not answered sends no payment, saying the reader has not answered", async () => {
      const pay = vi.fn().mockResolvedValueOnce({ outcome: "timeout" });
      const { el, counter } = await readerBasket(pay);
      await collect(el, counter());
      expect(counter().store.editsHeldFor).toBe("card_unanswered");
      counter().store.adoptLines(new Map([[0, { ...counter().store.lines[0]!, quantity: "2" }]]));
      await collect(el, counter());
      expect(pay).toHaveBeenCalledOnce();
      expect(text(appRefusal(el))).toContain(t("held.card_unanswered"));
    });

    it.each(unanswered)(
      "a saved order's new custom item paid on a reader that %s: the payment is sent again as it went, and a decline frees the basket",
      async (_, payOf) => {
        const pay = payOf().mockResolvedValue({ outcome: "declined" });
        const { el, counter, update } = await reopened(
          [storedCustom("l1")],
          [listedCustom("l1", 1)],
          { pay, getTill: readerTill },
        );
        await fillIn(el, await openWindow(el, counter()), { name: "Candles", price: "2.00" });
        expect(counter().store.dirty).toBe(true);
        const candles = storedCustom("l2", { name: "Candles", unitPriceGross: "2.00" });
        vi.mocked(counter().api.retrieveWorkingOrder).mockResolvedValue({
          ...parked([storedCustom("l1"), candles]),
          revision: 3,
        } as never);
        vi.mocked(counter().api.getTabLines).mockResolvedValue({
          revision: 3,
          receiptTradingName: null,
          lines: [listedCustom("l1", 1), listedCustom("l2", 2, { name: "Candles" })],
        });
        await collect(el, counter());
        expect(counter().store.editsLocked).toBe(true);
        await collect(el, counter());
        expect(pay).toHaveBeenCalledTimes(2);
        expect(pay.mock.calls[1]![0]).toEqual(pay.mock.calls[0]![0]);
        expect(counter().store.lines.map((line) => line.workingOrderLineId)).toEqual(["l1", "l2"]);
        expect(counter().store.editsLocked).toBe(false);
        expect(update).not.toHaveBeenCalled();
      },
    );

    it("Place reads the parked order so its line has an id, then places; after the place call is refused, a changed basket saves the line by its id", async () => {
      const placeOrder = vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal", status: 500 })
        .mockResolvedValue({ id: "wo-1", status: "placed" });
      const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 3 });
      const { el, api, counter } = await pinApp({
        offers: { ...offers, context: { ...offers.context, serviceMode: "ticket_then_pay" } },
        api: {
          ...stored,
          askSaleDeadEnds: noDeadEnds,
          placeOrder,
          updateWorkingOrder,
          getKitchenNote: vi.fn().mockResolvedValue(parked([]).kitchenNote),
        },
      });
      await fillIn(el, await approvedWindow(el, counter()), {
        name: "Birthday cake",
        price: "12.50",
      });
      emit(counter(), "place-order");
      await flush(el, 8);
      expect(api.parkOrder).toHaveBeenCalledOnce();
      expect(stored.getTabLines).toHaveBeenCalled();
      expect(counter().store.lines.map((line) => line.workingOrderLineId)).toEqual(["l1"]);
      expect(placeOrder).toHaveBeenCalledOnce();
      counter().store.addProduct(TOSTADA, "1");
      emit(counter(), "place-order");
      await flush(el, 8);
      expect(api.parkOrder).toHaveBeenCalledOnce();
      expect(updateWorkingOrder).toHaveBeenCalledOnce();
      const saved = updateWorkingOrder.mock.calls[0]![1] as { lines: object[] };
      expect(saved.lines[0]).toEqual({
        workingOrderLineId: "l1",
        custom: true,
        quantity: "1",
        makeAt: KITCHEN.id,
      });
      expect(saved).not.toHaveProperty("customItemApproval");
    });

    it("a Place whose read of the parked order fails keeps the basket locked, so nothing saves the line as new", async () => {
      stored.retrieveWorkingOrder.mockRejectedValueOnce({ code: "server.internal", status: 500 });
      const placeOrder = vi.fn().mockResolvedValue({ id: "wo-1", status: "placed" });
      const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 3 });
      const { el, api, counter } = await pinApp({
        offers: { ...offers, context: { ...offers.context, serviceMode: "ticket_then_pay" } },
        api: {
          ...stored,
          askSaleDeadEnds: noDeadEnds,
          placeOrder,
          updateWorkingOrder,
          getKitchenNote: vi.fn().mockResolvedValue(parked([]).kitchenNote),
        },
      });
      await fillIn(el, await approvedWindow(el, counter()), {
        name: "Birthday cake",
        price: "12.50",
      });
      emit(counter(), "place-order");
      await flush(el, 8);
      expect(text(appRefusal(el))).toContain(t("held.reread_failed"));
      expect(placeOrder).not.toHaveBeenCalled();
      expect(counter().store.editsLocked).toBe(true);
      expect(counter().store.addProduct(TOSTADA, "1")).toBeFalsy();
      expect(counter().store.lines).toHaveLength(1);
      emit(counter(), "counter-bill-pay", {});
      await flush(el, 8);
      expect(api.parkOrder).toHaveBeenCalledOnce();
      expect(updateWorkingOrder).not.toHaveBeenCalled();

      emit(counter(), "retrieve-order", { id: "wo-1" });
      await flush(el, 8);
      expect(counter().store.editsLocked).toBe(false);
      expect(counter().store.lines.map((line) => line.workingOrderLineId)).toEqual(["l1"]);
    });

    it("the Counter's Pay whose read of the order it parked fails holds the basket: no edit, and Pay and Park send nothing", async () => {
      stored.retrieveWorkingOrder.mockRejectedValue({ code: "server.internal", status: 500 });
      const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 4 });
      const { el, api, counter } = await pinApp({ api: { ...stored, updateWorkingOrder } });
      await fillIn(el, await approvedWindow(el, counter()), {
        name: "Birthday cake",
        price: "12.50",
      });
      emit(counter(), "counter-bill-pay", {});
      await flush(el, 8);
      expect(api.parkOrder).toHaveBeenCalledOnce();
      expect(text(appRefusal(el))).toContain(t("held.reread_failed"));
      expect(counter().store.editsLocked).toBe(true);
      counter().store.setLineQuantity(0, "2");
      expect(counter().store.lines[0]!.quantity).toBe("1");
      emit(counter(), "counter-bill-pay", {});
      await flush(el, 8);
      expect(text(appRefusal(el))).toContain(t("held.reread_failed"));
      emit(counter(), "park-order", { label: undefined });
      await flush(el, 8);
      expect(api.parkOrder).toHaveBeenCalledOnce();
      expect(updateWorkingOrder).not.toHaveBeenCalled();
    });

    it("a Place whose read of the kitchen note after its park fails holds the basket, so nothing saves the line as new", async () => {
      const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 4 });
      const placeOrder = vi.fn().mockResolvedValue({ id: "wo-1", status: "placed" });
      const { el, api, counter } = await pinApp({
        offers: { ...offers, context: { ...offers.context, serviceMode: "ticket_then_pay" } },
        api: {
          ...stored,
          askSaleDeadEnds: noDeadEnds,
          placeOrder,
          updateWorkingOrder,
          getKitchenNote: vi.fn().mockRejectedValue({ code: "server.internal", status: 500 }),
        },
      });
      await fillIn(el, await approvedWindow(el, counter()), {
        name: "Birthday cake",
        price: "12.50",
      });
      emit(counter(), "place-order");
      await flush(el, 8);
      expect(api.parkOrder).toHaveBeenCalledOnce();
      expect(placeOrder).not.toHaveBeenCalled();
      expect(counter().store.editsLocked).toBe(true);
      counter().store.setLineQuantity(0, "2");
      expect(counter().store.lines[0]!.quantity).toBe("1");
      emit(counter(), "place-order");
      await flush(el, 8);
      expect(updateWorkingOrder).not.toHaveBeenCalled();
      expect(api.parkOrder).toHaveBeenCalledOnce();
      expect(text(appRefusal(el))).toContain(t("held.reread_failed"));
    });

    it("a second failed read, after a switch to takeaway, keeps the basket locked, and a second Place saves nothing", async () => {
      stored.retrieveWorkingOrder.mockRejectedValue({ code: "server.internal", status: 500 });
      const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 4 });
      const { el, counter } = await pinApp({
        offers: { ...offers, context: { ...offers.context, serviceMode: "ticket_then_pay" } },
        api: {
          ...stored,
          pay: vi.fn().mockResolvedValue({ outcome: "declined" }),
          getTill: readerTill,
          askSaleDeadEnds: noDeadEnds,
          placeOrder: vi.fn().mockResolvedValue({ id: "wo-1", status: "placed" }),
          updateWorkingOrder,
          switchDining: vi.fn().mockResolvedValue({ revision: 3 }),
          getKitchenNote: vi.fn().mockResolvedValue(parked([]).kitchenNote),
        },
      });
      await fillIn(el, await approvedWindow(el, counter()), {
        name: "Birthday cake",
        price: "12.50",
      });
      counter().store.setDiningStart({ policy: "till_choice", startsAs: "eat_in" });
      await collect(el, counter());
      expect(counter().store.editsHeldFor).toBe("unread");
      emit(counter(), "place-order");
      await flush(el, 8);
      expect(counter().store.editsLocked).toBe(true);
      const reads = stored.retrieveWorkingOrder.mock.calls.length;
      await chooseCounterDining(el);
      await flush(el, 8);
      expect(stored.retrieveWorkingOrder.mock.calls.length).toBeGreaterThan(reads);
      expect(counter().store.editsLocked).toBe(true);
      expect(counter().store.addProduct(TOSTADA, "1")).toBeFalsy();
      emit(counter(), "place-order");
      await flush(el, 8);
      expect(updateWorkingOrder).not.toHaveBeenCalled();
      expect(counter().store.lines.map((line) => line.product.name)).toEqual(["Birthday cake"]);
    });

    it.each(["park-order", "place-order", "counter-bill-pay"] as const)(
      "%s saves nothing from a held basket that something marked as changed",
      async (action) => {
        stored.retrieveWorkingOrder.mockRejectedValue({ code: "server.internal", status: 500 });
        const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 4 });
        const placeOrder = vi.fn().mockRejectedValue({ code: "server.internal", status: 500 });
        const { el, api, counter } = await pinApp({
          offers: { ...offers, context: { ...offers.context, serviceMode: "ticket_then_pay" } },
          api: {
            ...stored,
            askSaleDeadEnds: noDeadEnds,
            placeOrder,
            updateWorkingOrder,
            getKitchenNote: vi.fn().mockResolvedValue(parked([]).kitchenNote),
          },
        });
        await fillIn(el, await approvedWindow(el, counter()), {
          name: "Birthday cake",
          price: "12.50",
        });
        emit(counter(), "place-order");
        await flush(el, 8);
        expect(counter().store.editsHeld).toBe(true);
        counter().store.adoptLines(new Map());
        expect(counter().store.dirty).toBe(true);
        emit(counter(), action, action === "park-order" ? { label: undefined } : {});
        await flush(el, 8);
        expect(updateWorkingOrder).not.toHaveBeenCalled();
        expect(api.parkOrder).toHaveBeenCalledOnce();
        expect(placeOrder).not.toHaveBeenCalled();
        expect(text(appRefusal(el))).toContain(t("held.reread_failed"));
      },
    );

    it("a placed order's held basket marked as changed sends no edited cash payment", async () => {
      const recordSale = vi.fn().mockResolvedValue(invoiceOf("12.50"));
      const { el, counter } = await pinApp({
        offers: { ...offers, context: { ...offers.context, serviceMode: "ticket_then_pay" } },
        api: {
          ...stored,
          retrievePlacedOrder: vi.fn().mockResolvedValue(parked([storedCustom("cake")])),
          askSaleDeadEnds: noDeadEnds,
          placeOrder: vi.fn().mockResolvedValue({ id: "wo-1", status: "placed" }),
          getKitchenNote: vi.fn().mockResolvedValue(parked([]).kitchenNote),
          recordSale,
        },
      });
      await fillIn(el, await approvedWindow(el, counter()), {
        name: "Birthday cake",
        price: "12.50",
      });
      emit(counter(), "place-order");
      await flush(el, 8);
      await reopenSentOrder(el, "wo-1");
      expect((el as unknown as { stage: string }).stage).toBe("collect");
      counter().store.holdEditsUntilLoad();
      counter().store.adoptLines(new Map());
      emit(counter(), "confirm-payment", { method: "cash", amount: "20" });
      await flush(el, 6);
      expect(recordSale).not.toHaveBeenCalled();
      expect(text(appRefusal(el))).toContain(t("held.reread_failed"));
    });

    it("a placed order's held basket marked as changed still takes a reader payment, which sends no lines", async () => {
      const pay = vi.fn().mockResolvedValue({ outcome: "declined" });
      const { el, counter } = await pinApp({
        offers: { ...offers, context: { ...offers.context, serviceMode: "ticket_then_pay" } },
        api: {
          ...stored,
          retrievePlacedOrder: vi.fn().mockResolvedValue(parked([storedCustom("cake")])),
          askSaleDeadEnds: noDeadEnds,
          placeOrder: vi.fn().mockResolvedValue({ id: "wo-1", status: "placed" }),
          getKitchenNote: vi.fn().mockResolvedValue(parked([]).kitchenNote),
          pay,
          getTill: readerTill,
        },
      });
      await fillIn(el, await approvedWindow(el, counter()), {
        name: "Birthday cake",
        price: "12.50",
      });
      emit(counter(), "place-order");
      await flush(el, 8);
      await reopenSentOrder(el, "wo-1");
      expect((el as unknown as { stage: string }).stage).toBe("collect");
      counter().store.holdEditsUntilLoad();
      counter().store.adoptLines(new Map());
      expect(counter().store.dirty).toBe(true);
      emit(counter(), "collect-card", { readerId: "r-2" });
      await flush(el, 6);
      expect(pay).toHaveBeenCalledOnce();
      expect(text(appRefusal(el))).not.toContain(t("held.reread_failed"));
    });

    it.each(["cash", "reader"] as const)(
      "a %s payment straight from the pay card sends nothing while the basket is held after a failed read",
      async (which) => {
        stored.retrieveWorkingOrder.mockRejectedValue({ code: "server.internal", status: 500 });
        const recordSale = vi.fn().mockResolvedValue(invoiceOf("12.50"));
        const pay = vi.fn().mockResolvedValue({ outcome: "declined" });
        const { el, counter } = await pinApp({
          offers: { ...offers, context: { ...offers.context, serviceMode: "ticket_then_pay" } },
          api: {
            ...stored,
            askSaleDeadEnds: noDeadEnds,
            placeOrder: vi.fn().mockResolvedValue({ id: "wo-1", status: "placed" }),
            getKitchenNote: vi.fn().mockResolvedValue(parked([]).kitchenNote),
            recordSale,
            pay,
            getTill: readerTill,
          },
        });
        await fillIn(el, await approvedWindow(el, counter()), {
          name: "Birthday cake",
          price: "12.50",
        });
        emit(counter(), "place-order");
        await flush(el, 8);
        expect(counter().store.editsLocked).toBe(true);
        if (which === "cash") emit(counter(), "confirm-payment", { method: "cash", amount: "20" });
        else emit(counter(), "collect-card", { readerId: "r-2" });
        await flush(el, 6);
        expect(recordSale).not.toHaveBeenCalled();
        expect(pay).not.toHaveBeenCalled();
        expect(text(appRefusal(el))).toContain(t("held.reread_failed"));
      },
    );

    it("a Place whose read of the order's dishes alone fails still takes the line's id, and leaves the basket open", async () => {
      stored.getTabLines.mockRejectedValueOnce({ code: "server.internal", status: 500 });
      const { el, counter } = await pinApp({
        offers: { ...offers, context: { ...offers.context, serviceMode: "ticket_then_pay" } },
        api: {
          ...stored,
          askSaleDeadEnds: noDeadEnds,
          placeOrder: vi.fn(() => new Promise(() => {})),
          getKitchenNote: vi.fn().mockResolvedValue(parked([]).kitchenNote),
        },
      });
      await fillIn(el, await approvedWindow(el, counter()), {
        name: "Birthday cake",
        price: "12.50",
      });
      emit(counter(), "place-order");
      await flush(el, 8);
      expect(stored.getTabLines).toHaveBeenCalled();
      expect(counter().store.lines.map((line) => line.workingOrderLineId)).toEqual(["l1"]);
    });

    it("a save whose read-back fails stays held through a later failed read, so nothing more is saved", async () => {
      const switchDining = vi.fn().mockResolvedValue({ revision: 4 });
      const { el, counter, update } = await reopened(
        [storedCustom("l1")],
        [listedCustom("l1", 1)],
        {
          switchDining,
          retrieveWorkingOrder: vi
            .fn()
            .mockResolvedValue({ ...parked([storedCustom("l1")]), diningChoice: "open" }),
        },
      );
      vi.mocked(counter().api.retrieveWorkingOrder).mockRejectedValue({
        code: "server.internal",
        status: 500,
      });
      await fillIn(el, await openWindow(el, counter()), { name: "Candles", price: "2.00" });
      emit(counter(), "counter-bill-pay", {});
      await flush(el, 8);
      expect(update).toHaveBeenCalledOnce();
      expect(text(appRefusal(el))).toContain(t("held.reread_failed"));
      expect(counter().store.editsLocked).toBe(true);
      await chooseCounterDining(el);
      await flush(el, 8);
      expect(switchDining).toHaveBeenCalledOnce();
      expect(counter().store.editsLocked).toBe(true);
      expect(counter().store.addProduct(TOSTADA, "1")).toBeFalsy();
      emit(counter(), "counter-bill-pay", {});
      await flush(el, 8);
      expect(update).toHaveBeenCalledOnce();
    });

    it("a held order's new custom item saved before Pay is read back with its id", async () => {
      const { el, counter, update } = await reopened(
        [storedCustom("l1")],
        [listedCustom("l1", 1)],
        {},
        pinApp,
      );
      vi.mocked(counter().api.retrieveWorkingOrder).mockResolvedValue({
        ...parked([
          storedCustom("l1"),
          storedCustom("l2", { name: "Candles", unitPriceGross: "2.00", makeAt: null }),
        ]),
        revision: 3,
      } as never);
      vi.mocked(counter().api.getTabLines).mockResolvedValue({
        revision: 3,
        receiptTradingName: null,
        lines: [
          listedCustom("l1", 1),
          listedCustom("l2", 2, { name: "Candles", unitPriceGross: "2.00", stationId: null }),
        ],
      });
      await fillIn(el, await approvedWindow(el, counter()), { name: "Candles", price: "2.00" });
      emit(counter(), "counter-bill-pay", {});
      await flush(el, 8);
      expect(update).toHaveBeenCalledOnce();
      expect(update.mock.calls[0]![1]).toMatchObject(byMarta);
      expect(counter().store.lines.map((line) => line.workingOrderLineId)).toEqual(["l1", "l2"]);
      expect(counter().store.customItemApproval).toBeUndefined();
    });
  });
});

function tostadaMenu(version: string, available = true): ZoneOffers {
  const offer = { ...tostadaOffer(), available };
  return {
    ...offers,
    menus: servedMenus(
      [{ id: "cat-default", name: "Carta", isDefault: true, versionId: version }],
      [offer],
    ),
    offers: [offer],
  };
}

function tostadaOffer(): TillMenuOffer {
  return {
    id: "offer-tostada",
    menuId: "cat-default",
    productId: "tostada",
    grossPrice: null,
    unitPrice: "3.00",
    available: true,
    image: null,
    description: null,
    menuName: "Carta",
    placements: [[]],
    name: "Tostada",
    customerName: null,
    kitchenName: null,
    unit: {
      staffName: "Each",
      staffAbbreviation: "ea",
      id: "unit-each",
      name: { en: "unit" },
      abbreviation: { en: "ea" },
      precision: 0,
      hardwareUnit: null,
    },
    category: null,
    allergens: null,
    diet: null,
    dietOverride: null,
    dietaryDeclarations: [],
    courseId: null,
    offeredModifiers: [],
    variants: [],
  };
}
