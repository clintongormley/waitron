import { deviceZonesFixture } from "../test/device-zones.js";
import { expectRefusal } from "../test/order-refusal.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";
import { holdNext } from "../test/clock-app.js";
import type { AllergySendTarget, PartyAllergyRead } from "@waitron/module";
import { navigationGuardFor } from "@waitron/ui";
import { actionSheetPart, slideOf, slidIn } from "@waitron/ui/src/test-helpers.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  adjustmentStubs,
  cancellationStubs,
  cancelReason,
  cleanupWidgets,
  lineNoteBox,
  pageAt,
  pickerCancel,
  resetPage,
} from "./widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import {
  approvalIn,
  chooseApprover,
  typeApproverPin,
} from "./widgets/approval-step.test-helpers.js";
import {
  allergyView,
  api,
  browser,
  dialog,
  draft,
  emit,
  flush,
  floor,
  lock,
  menu,
  mountApp,
  openTable,
  party,
  resetAllergyFixture,
  server,
  shell,
  signIn,
  table,
  tableOrder,
  till,
} from "../test/allergy-app-fixture.js";
import { doneness } from "../test/dish-options.js";
import {
  drawn,
  openDialogs,
  openPopovers,
  pageEntry,
  pressBack,
  settledAt,
  whileStepRemoval,
} from "../test/window-back.js";
import { openSentDetails } from "../test/open-sent-row.js";
import { saleResult, tabBill, tabLine } from "../test/party-app-fixture.js";
import { row } from "./screens/till-table-order-screen.current-orders.test-helpers.js";
import {
  openDraftLine,
  openRowControls,
  showView,
  shownView,
} from "./screens/till-table-order-screen.test-helpers.js";
import type { TillApi } from "./api/client.js";
import type { UnservedDish } from "./api/finish-table-types.js";
import type { TillApp } from "./till-app.js";
import type { TillSentOrders } from "./widgets/sent-orders.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";

const locale = currentLocale();
const firedAt = "2026-09-28T19:50:00.000Z";
usePressClock();
beforeEach(() => {
  setLocale("en");
  resetAllergyFixture();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

async function tapDish(el: TillApp, name: string): Promise<void> {
  const sheet = browser(el)!.closest("[data-menu-sheet]");
  if (sheet) await slidIn(sheet);
  const tile = [...browser(el)!.shadowRoot!.querySelectorAll<HTMLElement>("wt-button")].find(
    (button) => button.querySelector(".name")?.textContent === name,
  )!;
  await userEvent.click(tile);
  await flush(el);
}

/** A phone at a table: Menu, one Steak, then back to Order by the sheet's foot, so the menu's
 * history step is behind the order's. */
async function orderOnPhone(
  overrides: Record<string, unknown> = {},
  sessionActivity?: TillApp["sessionActivity"],
): Promise<{ el: TillApp; order: TillTableOrderScreen }> {
  await pageAt(390, 844);
  onTestFinished(resetPage);
  const { el } = await mountApp(overrides, sessionActivity, "light", true);
  const order = await openTable(el);
  await showView(order, "menu");
  await flush(el);
  await tapDish(el, "Steak");
  await showView(order, "order");
  await flush(el);
  return { el, order };
}

/** `base` is the order's place in history, below the step Options takes. */
async function optionsOnPhone(): Promise<{
  el: TillApp;
  order: TillTableOrderScreen;
  base: number;
}> {
  const shown = await orderOnPhone();
  const base = navigationGuardFor(window)!.position.index;
  await openDraftLine(shown.order, 0);
  await flush(shown.el);
  expect(openDialogs(document)).toHaveLength(1);
  await slidIn(slideOf(picker(shown.order)!).sheet);
  return { ...shown, base };
}

const picker = (order: TillTableOrderScreen) =>
  order
    .shadowRoot!.querySelector("till-basket")
    ?.shadowRoot?.querySelector<HTMLElement>("till-modifier-picker") ?? null;

it("picking an empty bill from the title keeps the phone on Order", async () => {
  const empty = {
    ...tabBill,
    workingOrderId: "wo-new",
    billNumber: 2,
    total: "0.00",
    outstanding: "0.00",
  };
  const { order } = await orderOnPhone({
    getPartyBills: vi.fn().mockResolvedValue([tabBill, empty]),
  });
  const billPicker = order.shadowRoot!.querySelector("[data-bill-switcher]")!;
  await userEvent.click(billPicker.shadowRoot!.querySelector("button")!);
  await slidIn(actionSheetPart(billPicker.shadowRoot));
  await userEvent.click(billPicker.querySelector<HTMLElement>('[data-switch-bill="wo-new"]')!);
  await expect.poll(() => order.orderId).toBe("wo-new");
  await expect.poll(() => order.billLinesState).toBe("ready");
  await expect.poll(() => order.billDraftReady).toBe(true);
  await order.updateComplete;
  expect(order.lines).toEqual([]);
  expect(shownView(order)).toBe("order");
});

async function openBillSheet(el: TillApp, order: TillTableOrderScreen): Promise<void> {
  const bill = order.shadowRoot!.querySelector<HTMLElement>("[data-table-menu]")!;
  await userEvent.click(bill.shadowRoot!.querySelector("button")!);
  await flush(el);
  await slidIn(actionSheetPart(bill.shadowRoot));
}

async function openSheet(el: TillApp, order: TillTableOrderScreen): Promise<HTMLElement> {
  const sheet = order.shadowRoot!.querySelector<HTMLElement>("[data-party-menu]")!;
  await openBillSheet(el, order);
  await userEvent.click(sheet.querySelector<HTMLElement>("[data-open-table-menu]")!);
  await flush(el);
  await slidIn(actionSheetPart(sheet.shadowRoot));
  return sheet;
}

async function openFromSheet(
  { el, order }: { el: TillApp; order: TillTableOrderScreen },
  action: string,
): Promise<void> {
  const sheet = await openSheet(el, order);
  await userEvent.click(sheet.querySelector<HTMLElement>(`[data-action="${action}"]`)!);
  await flush(el, 6);
}

async function expectOnOrder(order: TillTableOrderScreen): Promise<void> {
  expect(shownView(order)).toBe("order");
  await expect.poll(() => location.pathname).toMatch(/\/bill\/wo-4$/);
}

/** With no window open, Back from the order shows the menu, and the menu takes a tap. */
async function backReachesTheMenu(
  el: TillApp,
  order: TillTableOrderScreen,
  move?: () => void,
): Promise<void> {
  await pressBack(el, move);
  await expect.poll(() => shownView(order)).toBe("menu");
  expect(location.pathname).toMatch(/\/bill\/wo-4\/pane\/menu$/);
  expect([...openDialogs(document), ...openPopovers()]).toEqual([]);
  await tapDish(el, "Flan");
  expect(draft(el).lines.map((line) => line.product.name)).toEqual(["Steak", "Flan"]);
}

const guard = () => navigationGuardFor(window)!;
const windowSteps = () => Number(/\/window\/(\d+)$/.exec(location.pathname)?.[1] ?? 0);

/** Waits for the till to settle `count` window steps above the order's entry at `base`. */
async function expectWindowSteps(count: number, base: number): Promise<void> {
  await expect
    .poll(() => [guard().hasPendingNavigation, guard().position.index, windowSteps()])
    .toEqual([false, base + count, count]);
}

const payDialog = (el: TillApp) => el.shadowRoot!.querySelector("till-bill-pay-dialog");

async function pressEscape(el: TillApp): Promise<void> {
  await userEvent.keyboard("{Escape}");
  await flush(el, 6);
}

/** The order is shown, and the till is on the step of the `count`th window open over it. */
async function expectOnWindowStep(
  order: TillTableOrderScreen,
  count: number,
  base?: number,
): Promise<void> {
  expect(shownView(order)).toBe("order");
  await expect
    .poll(() => [guard().hasPendingNavigation, location.pathname])
    .toEqual([false, expect.stringMatching(new RegExp(`/bill/wo-4/window/${count}$`))]);
  if (base !== undefined) expect(guard().position.index).toBe(base + count);
}

const unsavedQuestion = (el: TillApp) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-unsaved-changes"]>("wt-unsaved-changes")!;

async function expectClosedOptions(order: TillTableOrderScreen, base: number) {
  await expect.poll(openPopovers).toEqual([]);
  await expectWindowSteps(0, base);
  await expectOnOrder(order);
}

it("Back from Options stays available while a wide order is busy and checks the staged note", async () => {
  await pageAt(1180, 844);
  onTestFinished(resetPage);
  const { el } = await mountApp({}, undefined, "light", true);
  const order = await openTable(el);
  await tapDish(el, "Steak");
  await openDraftLine(order, 0);
  await flush(el);
  const editor = picker(order)!;
  await slidIn(slideOf(editor).sheet);
  await userEvent.fill(lineNoteBox(editor), "No onions");
  order.groupCommandBusy = true;
  await order.updateComplete;
  const done =
    editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("wt-button.confirm")!;
  await expect.poll(() => done.disabled).toBe(true);
  const back = pickerCancel(editor);
  expect(back.getAttribute("aria-label")).toBe("Back");
  await userEvent.click(back);
  const warning = unsavedQuestion(el);
  await expect.poll(() => warning.open).toBe(true);
  emit(warning, "wt-unsaved-choice", { decision: "keep" });
  await expect.poll(() => warning.open).toBe(false);
  expect(lineNoteBox(editor).value).toBe("No onions");
  await userEvent.click(back);
  await expect.poll(() => warning.open).toBe(true);
  emit(warning, "wt-unsaved-choice", { decision: "discard" });
  await expect.poll(() => picker(order)).toBeNull();
  expect([...openDialogs(document), ...openPopovers()]).toEqual([]);
  expect(draft(el).lines[0]!.note).toBeUndefined();
});

describe("till-app: Back on a phone's order while a dish's Options is open", () => {
  it("Menu reopens the table order once, so Back returns to its dishes", async () => {
    const { el, order } = await orderOnPhone();
    const button = el
      .shadowRoot!.querySelector("till-shell")!
      .shadowRoot!.querySelector<HTMLButtonElement>('[data-floor-bar] button[aria-current="page"]');
    expect(button?.textContent?.trim()).toBe("Menu");
    await userEvent.click(button!);
    await expect.poll(() => shownView(order)).toBe("menu");
    await userEvent.click(button!);
    await pressBack(el);
    await expect.poll(() => shownView(order)).toBe("order");
    expect(draft(el).lines).toHaveLength(1);
  });

  it("closes Options to the order, then returns to the menu", async () => {
    const { el, order, base } = await optionsOnPhone();

    await pressBack(el);

    await expect.poll(() => openDialogs(document)).toEqual([]);
    await expectClosedOptions(order, base);
    await backReachesTheMenu(el, order);
  });

  it.each(["Done", "Remove"])("Back after %s reaches a working menu", async (action) => {
    const { el, order, base } = await optionsOnPhone();
    const selector = action === "Done" ? ".confirm" : "[data-remove-draft]";
    await userEvent.click(picker(order)!.shadowRoot!.querySelector<HTMLElement>(selector)!);
    await expectClosedOptions(order, base);
    await pressBack(el);
    await expect.poll(() => shownView(order)).toBe("menu");
    expect([...openDialogs(document), ...openPopovers()]).toEqual([]);
    await tapDish(el, "Flan");
    expect(draft(el).lines.map((line) => line.product.name)).toEqual(
      action === "Done" ? ["Steak", "Flan"] : ["Flan"],
    );
  });

  it("asks before dropping a changed note, keeps it when the person stays, and on Discard drops it with Options and stays on the order", async () => {
    const { el, order, base } = await optionsOnPhone();
    await userEvent.fill(lineNoteBox(picker(order)!), "No onions");
    await flush(el);

    await pressBack(el);

    const warning = unsavedQuestion(el);
    await expect.poll(() => warning.open).toBe(true);
    await expectWindowSteps(2, base);
    emit(warning, "wt-unsaved-choice", { decision: "keep" });
    await flush(el, 6);
    expect(warning.open).toBe(false);
    expect(lineNoteBox(picker(order)!).value).toBe("No onions");
    expect(openDialogs(document)).toHaveLength(1);
    await expectOnWindowStep(order, 1, base);

    await pressBack(el);
    await expect.poll(() => warning.open).toBe(true);
    emit(warning, "wt-unsaved-choice", { decision: "discard" });
    await expect.poll(() => openDialogs(document)).toEqual([]);
    await expectClosedOptions(order, base);
    expect(draft(el).lines.map((line) => line.note ?? null)).toEqual([null]);
    await backReachesTheMenu(el, order);
  });

  it("keeps the changed note on a Back pressed at the question, as Keep does", async () => {
    const { el, order, base } = await optionsOnPhone();
    await userEvent.fill(lineNoteBox(picker(order)!), "No onions");
    await flush(el);
    await pressBack(el);
    const warning = unsavedQuestion(el);
    await expect.poll(() => warning.open).toBe(true);
    await expectWindowSteps(2, base);

    await pressBack(el);

    await expect.poll(() => warning.open).toBe(false);
    await expect.poll(() => openDialogs(document)).toHaveLength(1);
    expect(lineNoteBox(picker(order)!).value).toBe("No onions");
    await expectOnWindowStep(order, 1, base);

    await pressBack(el);
    await expect.poll(() => warning.open).toBe(true);
    emit(warning, "wt-unsaved-choice", { decision: "discard" });
    await expect.poll(() => openDialogs(document)).toEqual([]);
    await expectClosedOptions(order, base);
    await backReachesTheMenu(el, order);
  });

  it("shows Order one entry back when Back overtakes Discard of a menu dish's Options", async () => {
    const plain = menu("v1");
    const offers = {
      ...plain,
      offers: plain.offers.map((offer) =>
        offer.id === "offer-flan" ? { ...offer, offeredModifiers: [doneness] } : offer,
      ),
    };
    const { el, order } = await orderOnPhone({ listZoneOffers: vi.fn().mockResolvedValue(offers) });
    const address = location.pathname;
    const parent = guard().position.index;
    pastEarlyPress();
    await showView(order, "menu");
    await flush(el);
    const base = guard().position.index;
    expect(base).toBe(parent + 1);
    await tapDish(el, "Flan");
    await expectWindowSteps(1, base);
    const [details] = drawn(document, "till-modifier-picker");
    await userEvent.fill(lineNoteBox(details!), "No onions");
    await flush(el);
    await pressBack(el);
    await expect.poll(() => unsavedQuestion(el).open).toBe(true);
    await expectWindowSteps(2, base);
    const go = history.go.bind(history);
    let removal: (() => void) | undefined;
    const held = vi.spyOn(history, "go").mockImplementationOnce((delta) => {
      removal = () => go(delta);
    });
    onTestFinished(() => held.mockRestore());
    emit(unsavedQuestion(el), "wt-unsaved-choice", { decision: "discard" });
    await expect.poll(() => removal).toBeDefined();
    expect(openDialogs(document)).toEqual([]);

    await pressBack(el);
    await expectWindowSteps(0, base);
    removal!();

    await settledAt(parent, address);
    await expect.poll(openPopovers).toEqual([]);
    await expectOnOrder(order);
    expect(draft(el).lines.map((line) => line.product.name)).toEqual(["Steak"]);
  });

  it("returns to a working menu when Back overtakes Discard from Options", async () => {
    const { el, order, base } = await optionsOnPhone();
    await userEvent.fill(lineNoteBox(picker(order)!), "No onions");
    await flush(el);
    await pressBack(el);
    const warning = unsavedQuestion(el);
    await expect.poll(() => warning.open).toBe(true);
    await expectWindowSteps(2, base);

    const go = history.go.bind(history);
    let removal: (() => void) | undefined;
    const held = vi.spyOn(history, "go").mockImplementationOnce((delta) => {
      removal = () => go(delta);
    });
    onTestFinished(() => held.mockRestore());
    emit(warning, "wt-unsaved-choice", { decision: "discard" });
    await expect.poll(() => removal).toBeDefined();
    expect([...openDialogs(document), ...openPopovers()]).toEqual([]);

    await pressBack(el);
    await expectClosedOptions(order, base);
    expect(draft(el).lines.map((line) => line.note ?? null)).toEqual([null]);
    await backReachesTheMenu(el, order, removal!);
    expect(guard().position.index).toBe(base - 1);
  });
});

describe("till-app: Back on a phone's order while the table's sheet is open", () => {
  it("returns from table actions to bill actions, then to the order and Menu", async () => {
    const { el, order } = await orderOnPhone();
    const base = guard().position.index;
    const table = await openSheet(el, order);
    expect(openPopovers()).toHaveLength(2);
    await expectWindowSteps(2, base);

    await pressBack(el);

    await expect
      .poll(() => table.shadowRoot!.querySelector("[popover]")?.matches(":popover-open"))
      .toBe(false);
    expect(openPopovers()).toHaveLength(1);
    await expectWindowSteps(1, base);

    await pressBack(el);

    await expect.poll(openPopovers).toEqual([]);
    await expectOnOrder(order);
    await backReachesTheMenu(el, order);
  });
});

describe("till-app: Back on a phone's order while a window from the table's sheet is open", () => {
  it.each([
    ["name", "till-party-name-dialog"],
    ["guests", "till-party-guests-dialog"],
    ["kitchen-note", "till-order-kitchen-note"],
    ["move", "till-table-order-screen"],
    ["join", "till-table-order-screen"],
    ["allergy", "wt-step-sheet"],
  ])(
    "%s: closes it and stays on the order; the next Back shows the menu",
    async (action, drawnBy) => {
      const shown = await orderOnPhone();
      const { el, order } = shown;
      await openFromSheet(shown, action);
      const windows = openDialogs(document);
      expect(windows).toHaveLength(1);
      expect(
        ((windows[0]!.getRootNode() as ShadowRoot).host.getRootNode() as ShadowRoot).host.localName,
      ).toBe(drawnBy);

      await pressBack(el);

      await expect.poll(() => openDialogs(document)).toEqual([]);
      await expectOnOrder(order);
      await backReachesTheMenu(el, order);
    },
  );
});

const unservedSteak: UnservedDish = {
  billId: "wo-4",
  billRevision: 0,
  lineId: "line-1",
  name: "Steak",
  quantity: "1.000",
  context: { billStatus: "open", stage: "not_started", components: [] },
};

const stations = ["Kitchen", "Upstairs bar"].map((name, index) => ({
  id: `station-${index}`,
  name,
  isDefault: index === 0,
  active: true,
  open: true,
  byHand: null,
  sendsTo: null,
  why: "open",
}));

const sentWine = {
  getTabLines: vi.fn().mockResolvedValue({
    lines: [
      {
        ...tabLine,
        stationId: "station-0",
        movable: true,
        sentAt: firedAt,
        firedAt,
        state: "queued",
      },
    ],
    revision: 1,
  }),
  readCurrentOrders: vi.fn().mockResolvedValue({
    hasGroups: false,
    nextDisplayNumber: 1,
    retainedCourses: [],
    revision: 1,
    reminder: null,
    groups: [],
    ungrouped: [
      row("line-1", "Vino", "1.000", {
        kitchen: { stationId: "station-0", movable: true, state: "queued", firedAt },
      }),
    ],
  }),
  listStations: vi.fn().mockResolvedValue(stations),
};

describe("till-app: Back on a phone's order while a window the app draws is open", () => {
  it("Finish table: closes it and stays on the order; the next Back shows the menu", async () => {
    const shown = await orderOnPhone({
      finishTable: vi
        .fn()
        .mockRejectedValue({ code: "party.unserved_dishes", dishes: [unservedSteak] }),
      getCancellation: vi.fn().mockResolvedValue({ ...unservedSteak, revision: 3 }),
      listAdjustmentReasons: vi.fn().mockResolvedValue([]),
    });
    const { el, order } = shown;
    const sheet = await openSheet(el, order);
    await userEvent.click(sheet.querySelector<HTMLElement>("[data-finish-table]")!);
    const finishing = () => el.shadowRoot!.querySelector("till-finish-table-dialog");
    await expect.poll(finishing).not.toBeNull();
    await expect.poll(() => openDialogs(document)).toHaveLength(1);

    await pressBack(el);

    await expect.poll(finishing).toBeNull();
    await expectOnOrder(order);
    await backReachesTheMenu(el, order);
  });

  it("the allergy question Send asks: closes it, sends nothing and stays on the order", async () => {
    const { el, order } = await orderOnPhone();
    pastEarlyPress();
    await userEvent.click(
      order.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
    );
    await expect.poll(() => dialog(el)).not.toBeNull();
    await expect.poll(() => openDialogs(document)).toHaveLength(1);

    await pressBack(el);

    await expect.poll(() => dialog(el)).toBeNull();
    expect(server.submitDraft).not.toHaveBeenCalled();
    await expectOnOrder(order);
    await backReachesTheMenu(el, order);
  });

  it("Allergies being saved: keeps it and the order until the save answers", async () => {
    let saved!: (view: PartyAllergyRead) => void;
    const savePartyAllergy = vi.fn(() => new Promise((resolve) => (saved = resolve)));
    const shown = await orderOnPhone({ savePartyAllergy });
    const { el, order } = shown;
    await openFromSheet(shown, "allergy");
    const form = dialog(el)!.shadowRoot!;
    await slidIn(slideOf(dialog(el)!).sheet);
    await userEvent.click(form.querySelector<HTMLElement>("[data-add]")!);
    await userEvent.fill(
      form.querySelector("wt-input")!.shadowRoot!.querySelector("input")!,
      "Eva",
    );
    await userEvent.click(form.querySelector<HTMLElement>('[data-code="milk"]')!);
    await userEvent.click(form.querySelector<HTMLElement>("[data-primary]")!);
    await expect.poll(() => savePartyAllergy.mock.calls.length).toBe(1);

    await pressBack(el);

    await expectOnWindowStep(order, 1);
    expect(openDialogs(document)).toHaveLength(1);
    saved(allergyView("none"));
    await expect.poll(() => dialog(el)).toBeNull();
    await expectOnOrder(order);
    await backReachesTheMenu(el, order);
  });

  it("a sent dish's sheet, then Move to station: each Back closes the one open", async () => {
    const { el, order } = await orderOnPhone(sentWine);
    const sent = order.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
    await openSentDetails(sent, "line-1");
    expect(openPopovers()).toHaveLength(1);
    await expect.poll(windowSteps).toBe(1);

    await pressBack(el);

    await expect.poll(openPopovers).toEqual([]);
    await expectOnOrder(order);

    await openSentDetails(sent, "line-1");
    await userEvent.click(sent.shadowRoot!.querySelector<HTMLElement>("[data-sent-line-station]")!);
    const moving = () => el.shadowRoot!.querySelector("[data-move-station-sheet]");
    await expect.poll(moving).not.toBeNull();
    await expect.poll(openPopovers).toHaveLength(1);
    await expect.poll(windowSteps).toBe(1);

    await pressBack(el);

    await expect.poll(moving).toBeNull();
    await expectOnOrder(order);
    await backReachesTheMenu(el, order);
  });

  it("an overpaid bill's question at Finish table: closes it and stays on the order", async () => {
    const { el, order } = await orderOnPhone({
      finishTable: vi.fn().mockRejectedValue({ code: "party.bill_outstanding" }),
    });
    api["getPartyBills"]!.mockResolvedValue([
      { ...tabBill, outstanding: "0.00", overpaid: "2.00", hasPayments: true },
    ]);
    const sheet = await openSheet(el, order);
    await userEvent.click(sheet.querySelector<HTMLElement>("[data-finish-table]")!);
    const overpaid = () => el.shadowRoot!.querySelector("[data-finish-overpaid]");
    await expect.poll(overpaid).not.toBeNull();
    await expect.poll(() => openDialogs(document)).toHaveLength(1);

    await pressBack(el);

    await expect.poll(overpaid).toBeNull();
    await expectOnOrder(order);
    await backReachesTheMenu(el, order);
  });
});

describe("till-app: Back on a phone's order while a manager's PIN is being checked", () => {
  type Answer = { accept: () => void; refuse: (error: unknown) => void };
  type Asked = {
    el: TillApp;
    order: TillTableOrderScreen;
    /** Each request sent with a manager's PIN, and how to answer it. */
    pins: string[];
    answers: Answer[];
    sheet: () => Element | null;
    /** Answers what the sheet asks before it closes. */
    discard: () => Promise<void>;
    completed: () => Promise<void>;
  };
  const managers = [{ personId: "m-1", displayName: "Marta" }];
  const pinWindow = (el: TillApp) =>
    el
      .shadowRoot!.querySelector("till-finish-table-dialog")
      ?.shadowRoot!.querySelector("till-supervisor-override-dialog") ?? null;
  const pinButton = (el: TillApp, selector: string) =>
    pinWindow(el)!.shadowRoot!.querySelector<HTMLElement>(selector);

  function approvals(accepted: unknown) {
    const pins: string[] = [];
    const answers: Answer[] = [];
    const send = (pin: string) =>
      new Promise((resolve, reject) => {
        pins.push(pin);
        answers.push({ accept: () => resolve(accepted), refuse: reject });
      });
    return { pins, answers, send };
  }

  /** With the unsent Steak's save answered: a save answered later changes the order under the
   * sheet, which then refuses to send. */
  async function savedOrderOnPhone(overrides: Record<string, unknown>) {
    const shown = await orderOnPhone(overrides);
    await expect.poll(() => server.saveDraft.mock.settledResults.at(-1)?.type).toBe("fulfilled");
    await flush(shown.el);
    return shown;
  }

  async function cancelASentDish(): Promise<Asked> {
    const { pins, answers, send } = approvals({ revision: 4 });
    const { el, order } = await savedOrderOnPhone({
      ...sentWine,
      ...cancellationStubs(),
      ...adjustmentStubs(),
      previewAdjustment: vi.fn().mockResolvedValue({
        reduction: "1.00",
        nominalValue: "1.00",
        needsApproval: { by: "served", permission: "adjustment.approve" },
        billTotal: { before: "8.50", after: "7.50" },
        lines: [],
      }),
      listApprovers: vi.fn().mockResolvedValue(managers),
      cancelItem: vi.fn((_party, _line, body: { approver: { pin: string } }) =>
        send(body.approver.pin),
      ),
    });
    const sent = order.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
    await openSentDetails(sent, "line-1");
    await userEvent.click(sent.shadowRoot!.querySelector<HTMLElement>("[data-sent-line-void]")!);
    const sheet = () => el.shadowRoot!.querySelector("till-cancel-sheet");
    const tap = async (selector: string) => {
      const control = () => sheet()?.shadowRoot!.querySelector<HTMLElement>(selector) ?? null;
      await expect.poll(control).not.toBeNull();
      await userEvent.click(control()!);
    };
    await tap('[data-answer="cancel.started_no_charge"]');
    await tap(`[data-reason="${cancelReason.id}"]`);
    const completed = async () => {
      await expect.poll(sheet).toBeNull();
      expect(pinWindow(el)).toBeNull();
      await expectOnOrder(order);
    };
    return { el, order, pins, answers, sheet, discard: async () => {}, completed };
  }

  async function finishTheTable(): Promise<Asked> {
    const { pins, answers, send } = approvals({ state: "closed" });
    const paid: UnservedDish = {
      ...unservedSteak,
      context: {
        billStatus: "settled",
        stage: "not_started",
        components: [
          {
            id: "kitchen-1",
            lineId: unservedSteak.lineId,
            state: "queued",
            firedAt: null,
            requestedAt: null,
            stationId: "station-0",
            quantity: "1.000",
            kitchenQuantity: "1.000",
            servedQuantity: "0.000",
            cancelledQuantity: "0.000",
          },
        ],
      },
    };
    const { el, order } = await savedOrderOnPhone({
      ...adjustmentStubs(),
      finishTable: vi.fn(
        async (
          _party,
          _revision,
          _edits,
          command?: { cancellations?: unknown; approver?: { pin: string } },
        ) => {
          if (command?.approver) return send(command.approver.pin);
          throw command?.cancellations
            ? { code: "authorization.not_permitted" }
            : { code: "party.unserved_dishes", dishes: [paid] };
        },
      ),
      getCancellation: vi.fn().mockResolvedValue({
        ...paid,
        revision: 3,
        saleId: "sale-1",
        refundValue: { quantity: "1.000", gross: "5.00" },
      }),
      getRefundableTenders: vi.fn().mockResolvedValue([
        {
          tenderId: "cash-1",
          method: "cash",
          manual: false,
          last4: null,
          appliedRemaining: "5.00",
          tipRemaining: "0.00",
          pendingRefundId: null,
        },
      ]),
      getTill: vi.fn().mockResolvedValue({
        ...till("pos"),
        capabilities: ["print-receipt", "take-cash"],
      }),
      listApprovers: vi.fn().mockResolvedValue(managers),
      getTransactionReceipt: vi.fn().mockResolvedValue(saleResult),
    });
    const menuSheet = await openSheet(el, order);
    await userEvent.click(menuSheet.querySelector<HTMLElement>("[data-finish-table]")!);
    const sheet = () => el.shadowRoot!.querySelector("till-finish-table-dialog");
    await expect.poll(sheet).not.toBeNull();
    await slidIn(slideOf(sheet()!).sheet);
    const reason = () => sheet()!.shadowRoot!.querySelector<HTMLButtonElement>("[data-row-choice]");
    await expect.poll(reason).not.toBeNull();
    reason()!.click();
    await sheet()!.updateComplete;
    sheet()!.shadowRoot!.querySelector<HTMLElement>(`[data-reason="${cancelReason.id}"]`)!.click();
    await flush(el);
    pastEarlyPress();
    await userEvent.click(sheet()!.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!);
    const discard = async () => {
      await expect.poll(() => unsavedQuestion(el).open).toBe(true);
      emit(unsavedQuestion(el), "wt-unsaved-choice", { decision: "discard" });
    };
    const completed = async () => {
      await expect.poll(() => order.isConnected).toBe(false);
      expect(sheet()).toBeNull();
      expect(pinWindow(el)).toBeNull();
    };
    return { el, order, pins, answers, sheet, discard, completed };
  }

  async function typePin({ el, pins }: Asked, pin: string): Promise<void> {
    const sent = pins.length;
    await expect.poll(() => pinWindow(el)).not.toBeNull();
    await flush(el);
    await chooseApprover(pinWindow(el)!, "m-1");
    await flush(el);
    const pad = pinWindow(el)!.shadowRoot!.querySelector("till-numeric-pad")!.shadowRoot!;
    for (const digit of pin)
      await userEvent.click(pad.querySelector<HTMLElement>(`[data-key="${digit}"]`)!);
    await flush(el);
    await userEvent.click(pinButton(el, ".authorize")!);
    await expect.poll(() => pins.length).toBe(sent + 1);
    await flush(el);
  }

  async function expectChecking({ el, order, sheet }: Asked): Promise<void> {
    await flush(el);
    expect(sheet()).not.toBeNull();
    expect(pinWindow(el)).not.toBeNull();
    expect(pinButton(el, ".authorize")!.hasAttribute("loading")).toBe(true);
    expect(unsavedQuestion(el).open).toBe(false);
    await expectOnWindowStep(order, 1);
  }

  /** Presses Back and waits for the PIN window's own close, which follows its hiding. */
  async function backClosesPinWindow({ el, order, sheet }: Asked): Promise<void> {
    const closed = new Promise((resolve) =>
      el.shadowRoot!.addEventListener("override-cancel", resolve, { capture: true, once: true }),
    );
    await pressBack(el);
    await closed;
    await flush(el);
    expect(sheet()).not.toBeNull();
    expect(pinWindow(el)).toBeNull();
    await expectOnWindowStep(order, 1);
  }

  it("Finish table: approval stays in the same sheet and Cancel returns without asking", async () => {
    const asked = await finishTheTable();
    const { el, sheet } = asked;
    await expect.poll(() => pinWindow(el)).not.toBeNull();
    await expect.poll(windowSteps).toBe(1);
    const top = guard().position.index;
    expect(unsavedQuestion(el).open).toBe(false);

    await userEvent.click(pinButton(el, ".cancel")!);

    await expect.poll(() => pinWindow(el)).toBeNull();
    await expectWindowSteps(1, top - 1);
    expect(unsavedQuestion(el).open).toBe(false);
    expect(sheet()).not.toBeNull();
  });

  describe.each([["Finish table", finishTheTable]] as const)("%s", (_name, ask) => {
    it("keeps checking through Back, Escape, Cancel and a tap outside, then accepts a second PIN after refusal", async () => {
      const asked = await ask();
      const { el, pins, answers, completed } = asked;
      await typePin(asked, "11");
      await pressBack(el);
      await expectChecking(asked);
      await pressEscape(el);
      await expectChecking(asked);
      await userEvent.click(pinButton(el, ".cancel")!);
      await expectChecking(asked);
      await userEvent.click(page.elementLocator(document.body), { position: { x: 5, y: 5 } });
      await expectChecking(asked);

      answers[0]!.refuse({ code: "pin.invalid" });
      await expect
        .element(page.getByText(t("override.pin_invalid"), { exact: true }))
        .toBeVisible();
      await typeApproverPin(pinWindow(el)!, "77");
      await userEvent.click(pinButton(el, ".authorize")!);
      await expect.poll(() => pins.length).toBe(2);
      answers[1]!.accept();
      await completed();
      expect(pins).toEqual(["11", "77"]);
    });

    it("after a refusal, Back closes the PIN step, then the sheet", async () => {
      const asked = await ask();
      const { el, order, pins, answers, sheet, discard } = asked;
      await typePin(asked, "11");
      answers[0]!.refuse({ code: "pin.invalid" });
      await expect
        .element(page.getByText(t("override.pin_invalid"), { exact: true }))
        .toBeVisible();
      await backClosesPinWindow(asked);
      expect(pinWindow(el)).toBeNull();

      await pressBack(el);
      await discard();
      await expect.poll(sheet).toBeNull();
      expect(pins).toEqual(["11"]);
      await expectOnOrder(order);
      await backReachesTheMenu(el, order);
    });

    it("completes it with one request when that PIN is accepted, a second Back changing nothing", async () => {
      const asked = await ask();
      const { el, pins, answers, completed } = asked;
      await typePin(asked, "77");
      await pressBack(el);
      await expectChecking(asked);
      await pressBack(el);
      await expectChecking(asked);

      answers[0]!.accept();
      await completed();
      expect(pins).toEqual(["77"]);
    });
  });

  describe("cancelling a sent dish", () => {
    /** Chooses Marta, types `pin` and presses Authorise on the Cancel sheet's PIN step. */
    async function typeStepPin({ el, pins }: Asked, pin: string): Promise<void> {
      const sent = pins.length;
      await expect.poll(() => approvalIn(el)).not.toBeNull();
      await flush(el);
      const step = approvalIn(el)!;
      await chooseApprover(step, "m-1");
      await typeApproverPin(step, pin);
      await userEvent.click(step.shadowRoot!.querySelector<HTMLElement>(".authorize")!);
      await expect.poll(() => pins.length).toBe(sent + 1);
      await flush(el);
    }

    /** The sheet is open on its PIN step, nothing asked, and the till on the sheet's own step. */
    async function expectStillAsked({ el, order, sheet }: Asked): Promise<void> {
      expect(sheet()).not.toBeNull();
      expect(approvalIn(el)).not.toBeNull();
      expect(unsavedQuestion(el).open).toBe(false);
      await expectOnWindowStep(order, 1);
    }

    const tapOutside = () =>
      userEvent.click(page.elementLocator(document.body), { position: { x: 5, y: 5 } });

    it("Back, Escape and a tap outside change nothing while the PIN is checked; the step then says it was refused, and a second PIN completes it", async () => {
      const asked = await cancelASentDish();
      const { el, pins, answers, completed } = asked;
      await typeStepPin(asked, "11");

      await pressBack(el);
      await expectStillAsked(asked);
      await pressEscape(el);
      await expectStillAsked(asked);
      await tapOutside();
      await flush(el, 6);
      await expectStillAsked(asked);

      answers[0]!.refuse({ code: "pin.invalid" });
      await expect
        .element(page.getByText(t("override.pin_invalid"), { exact: true }))
        .toBeVisible();
      await expectStillAsked(asked);

      await typeStepPin(asked, "77");
      answers[1]!.accept();
      await completed();
      expect(pins).toEqual(["11", "77"]);
    });

    it("after a refusal, Back with digits typed asks first: Keep leaves the step and its digits, Discard closes the sheet", async () => {
      const asked = await cancelASentDish();
      const { el, order, pins, answers, sheet } = asked;
      await typeStepPin(asked, "11");
      answers[0]!.refuse({ code: "pin.invalid" });
      await expect
        .element(page.getByText(t("override.pin_invalid"), { exact: true }))
        .toBeVisible();
      await typeApproverPin(approvalIn(el)!, "4");
      const dots = () => approvalIn(el)!.shadowRoot!.querySelectorAll("[data-pin-dot]").length;

      await pressBack(el);
      await expect.poll(() => unsavedQuestion(el).open).toBe(true);
      emit(unsavedQuestion(el), "wt-unsaved-choice", { decision: "keep" });
      await flush(el, 6);
      await expectStillAsked(asked);
      expect(dots()).toBe(1);

      await pressBack(el);
      await expect.poll(() => unsavedQuestion(el).open).toBe(true);
      emit(unsavedQuestion(el), "wt-unsaved-choice", { decision: "discard" });
      await expect.poll(sheet).toBeNull();
      expect(approvalIn(el)).toBeNull();
      expect(pins).toEqual(["11"]);
      await expectOnOrder(order);
      await backReachesTheMenu(el, order);
    });

    it("completes it with one request when that PIN is accepted, two Backs while it is checked changing nothing", async () => {
      const asked = await cancelASentDish();
      const { el, order, pins, answers, completed } = asked;
      await typeStepPin(asked, "77");

      await pressBack(el);
      await expectStillAsked(asked);
      await pressBack(el);
      await expectStillAsked(asked);

      answers[0]!.accept();
      await completed();
      expect(pins).toEqual(["77"]);
      await backReachesTheMenu(el, order);
    });

    it("with nothing typed, Back closes the sheet without asking, and the next Back shows the menu", async () => {
      const asked = await cancelASentDish();
      const { el, order, pins, sheet } = asked;
      await expect.poll(() => approvalIn(el)).not.toBeNull();
      await chooseApprover(approvalIn(el)!, "m-1");

      await pressBack(el);

      await expect.poll(sheet).toBeNull();
      expect(unsavedQuestion(el).open).toBe(false);
      expect(pins).toEqual([]);
      await expectOnOrder(order);
      await backReachesTheMenu(el, order);
    });
  });
});

describe("till-app: the till's own moves while a window is open over a phone's order", () => {
  async function allergiesOnPhone() {
    const shown = await orderOnPhone();
    await openFromSheet(shown, "allergy");
    expect(openDialogs(document)).toHaveLength(1);
    return shown;
  }

  it("Floor leaves the table", async () => {
    const { order } = await allergiesOnPhone();
    emit(order, "back-to-floor");
    await expect.poll(() => order.isConnected).toBe(false);
    await expect.poll(() => location.pathname).not.toContain("/table/");
  });

  it("Pay opens, and its Back returns to the order", async () => {
    const { el, order } = await allergiesOnPhone();
    emit(order, "bill-pay", { way: "whole", lines: [] });
    await expect.poll(() => location.pathname).toMatch(/\/bill\/wo-4\/payment\/pay$/);
    await expect.poll(() => el.shadowRoot!.querySelector("till-bill-pay-dialog")).not.toBeNull();
    await pressBack(el);
    await expect.poll(() => el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull();
    expect(dialog(el)).not.toBeNull();
    await expectOnWindowStep(order, 1);
  });

  it("signing out shows the sign-in screen", async () => {
    const { el } = await allergiesOnPhone();
    emit(shell(el), "logout");
    await expect.poll(() => lock(el)).not.toBeNull();
    await expect.poll(() => location.pathname).not.toContain("/table/");
  });
});

describe("till-app: Back on Find a bill opened over a phone's order", () => {
  it("closes the window before leaving Find a bill for the table", async () => {
    const { el } = await orderOnPhone();
    const order = await pageEntry(/\/bill\/wo-4$/);
    emit(shell(el), "find-bill");
    const find = await pageEntry(/\/view\/find-bill$/);
    emit(shell(el), "open-problem-report", { opener: shell(el) });
    await expect.poll(() => openDialogs(document)).toHaveLength(1);
    await settledAt(find.index + 1, find.pathname + "/window/1");

    await pressBack(el);
    await settledAt(find.index, find.pathname);
    expect(openDialogs(document)).toEqual([]);
    await pressBack(el);
    await settledAt(order.index, order.pathname);
  });
});

describe("till-app: Back on a wide till's order while a window is open", () => {
  it.each(["name", "allergy"])(
    "%s: closes it and stays at the table; the next Back leaves it",
    async (action) => {
      await pageAt(1280, 800);
      onTestFinished(resetPage);
      const { el } = await mountApp({}, undefined, "light", true);
      const order = await openTable(el);
      const address = location.pathname;
      await openFromSheet({ el, order }, action);
      expect(openDialogs(document)).toHaveLength(1);

      await pressBack(el);

      await expect.poll(() => openDialogs(document)).toEqual([]);
      await expect.poll(() => location.pathname).toBe(address);
      expect(order.isConnected).toBe(true);

      await pressBack(el);
      await expect.poll(() => order.isConnected).toBe(false);
      await expect.poll(() => location.pathname).not.toContain("/table/");
    },
  );
});

describe("till-app: Back on a phone's order while the station note is being saved", () => {
  it("keeps the note on screen when it cannot close, and the note still saves after a refusal", async () => {
    let refuse!: (error: unknown) => void;
    const setKitchenNote = vi.fn(
      () =>
        new Promise((_, reject) => {
          refuse = reject;
        }),
    );
    const { el, order } = await orderOnPhone({ setKitchenNote });
    await openFromSheet({ el, order }, "kitchen-note");
    const editor = order.shadowRoot!.querySelector("till-order-kitchen-note")!;
    const box = editor
      .shadowRoot!.querySelector("wt-textarea")!
      .shadowRoot!.querySelector("textarea")!;
    await userEvent.fill(page.elementLocator(box), "Together");
    await userEvent.click(page.elementLocator(editor.shadowRoot!.querySelector("[data-save]")!));
    await flush(el);
    expect(setKitchenNote).toHaveBeenCalledTimes(1);

    await pressBack(el);
    expect(unsavedQuestion(el).open).toBe(false);
    expect(openDialogs(document)).toHaveLength(1);
    await expectOnWindowStep(order, 1);
    refuse({ code: "server.internal" });
    await flush(el, 6);

    const [shown] = openDialogs(document);
    expect(openDialogs(document)).toHaveLength(1);
    await expect.poll(() => shown!.checkVisibility({ visibilityProperty: true })).toBe(true);
    await expectOnWindowStep(order, 1);
    expect(editor.shadowRoot!.textContent).toContain("Request unsuccessful, please try again.");
    setKitchenNote.mockResolvedValue({
      scope: { partyId: "v1" },
      note: "Together",
      revision: 1,
      ownerRevision: 4,
    });
    await userEvent.fill(page.elementLocator(box), "Together");
    await userEvent.click(page.elementLocator(editor.shadowRoot!.querySelector("[data-save]")!));
    await expect.poll(() => openDialogs(document)).toEqual([]);
    expect(setKitchenNote).toHaveBeenCalledTimes(2);
  });
});

describe("till-app: a phone's menu while a dish's window is open and Finish table is refused", () => {
  async function dishWindowWhileFinishing() {
    let refuse!: (error: unknown) => void;
    const finishTable = vi.fn(
      () =>
        new Promise((_, reject) => {
          refuse = reject;
        }),
    );
    const plain = menu("v1");
    const offers = {
      ...plain,
      offers: plain.offers.map((each) => ({ ...each, offeredModifiers: [doneness] })),
    };
    await pageAt(390, 844);
    onTestFinished(resetPage);
    const { el } = await mountApp(
      { finishTable, listZoneOffers: vi.fn().mockResolvedValue(offers) },
      undefined,
      "light",
      true,
    );
    const order = await openTable(el);
    await showView(order, "order");
    await flush(el);
    const sheet = await openSheet(el, order);
    await userEvent.click(sheet.querySelector<HTMLElement>("[data-finish-table]")!);
    await flush(el);
    expect(finishTable).toHaveBeenCalledTimes(1);
    await showView(order, "menu");
    await flush(el);
    await tapDish(el, "Steak");
    expect(openDialogs(document)).toHaveLength(1);
    return { el, order, refuse: () => refuse({ code: "party.bill_outstanding" }) };
  }

  it("shows the order with the refusal and closes the window the menu took with it", async () => {
    const { order, refuse } = await dishWindowWhileFinishing();

    refuse();

    await expect.poll(() => shownView(order)).toBe("order");
    expect(order.finishRefused).toBe(true);
    await expect.poll(() => openDialogs(document)).toEqual([]);
  });

  it("brings the menu back with a changed window the person keeps", async () => {
    const { el, order, refuse } = await dishWindowWhileFinishing();
    const [dish] = drawn(document, "till-modifier-picker");
    await userEvent.fill(lineNoteBox(dish!), "No onions");
    await flush(el);

    refuse();

    const warning = unsavedQuestion(el);
    await expect.poll(() => warning.open).toBe(true);
    expect(shownView(order)).toBe("order");
    emit(warning, "wt-unsaved-choice", { decision: "keep" });

    await expect.poll(() => shownView(order)).toBe("menu");
    await expect.poll(() => openDialogs(document)).toHaveLength(1);
    expect(openDialogs(document)[0]!.checkVisibility({ visibilityProperty: true })).toBe(true);
    expect(drawn(document, "till-modifier-picker")).toEqual([dish]);
    expect(lineNoteBox(dish!).value).toBe("No onions");
  });
});

describe("till-app: every window over a phone's order takes one history step", () => {
  const windows: [
    string,
    Record<string, unknown>,
    (shown: { el: TillApp; order: TillTableOrderScreen }) => Promise<void>,
    () => boolean,
  ][] = [
    [
      "a draft dish's sheet",
      {},
      async ({ order }) => void (await openRowControls(order, 0)),
      () => openPopovers().length > 0,
    ],
    [
      "the bill's sheet",
      {},
      async ({ el, order }) => openBillSheet(el, order),
      () => openPopovers().length > 0,
    ],
    [
      "a sent dish's action menu",
      sentWine,
      async ({ order }) =>
        void (await openSentDetails(
          order.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!,
          "line-1",
        )),
      () => openPopovers().length > 0,
    ],
    [
      "Move to station's step sheet",
      sentWine,
      async ({ el, order }) => {
        const sent = order.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
        await openSentDetails(sent, "line-1");
        await userEvent.click(
          sent.shadowRoot!.querySelector<HTMLElement>("[data-sent-line-station]")!,
        );
        await expect
          .poll(() => el.shadowRoot!.querySelector("[data-move-station-sheet]"))
          .not.toBeNull();
      },
      () => openPopovers().length > 0,
    ],
  ];

  it.each(windows)(
    "%s: Back and Escape each close it and remove its step, and the next Back shows the menu",
    async (_name, overrides, open, isOpen) => {
      const shown = await orderOnPhone(overrides);
      const { el, order } = shown;
      const base = guard().position.index;

      await open(shown);
      await expectWindowSteps(1, base);
      await pressBack(el);
      await expect.poll(isOpen).toBe(false);
      await expectWindowSteps(0, base);
      await expectOnOrder(order);

      await open(shown);
      await expectWindowSteps(1, base);
      await pressEscape(el);
      await expect.poll(isOpen).toBe(false);
      await expectWindowSteps(0, base);
      await backReachesTheMenu(el, order);
    },
  );

  it("Back with a window open over an order that is the tab's first page closes it and stays on the order", async () => {
    history.replaceState(null, "", "/app/tabs/floor/table/t4/bill/wo-4");
    await pageAt(390, 844);
    onTestFinished(resetPage);
    const { el } = await mountApp({}, undefined, "light", true);
    await signIn(el);
    await expect.poll(() => tableOrder(el)).not.toBeNull();
    const order = tableOrder(el)!;
    await flush(el, 6);
    expect(guard().position.index).toBe(0);
    await openBillSheet(el, order);
    await expectWindowSteps(1, 0);

    await pressBack(el);

    await expect.poll(openPopovers).toEqual([]);
    await expectWindowSteps(0, 0);
    expect(order.isConnected).toBe(true);
    await expectOnOrder(order);
  });

  it("a reload at a window's step shows the order and replaces that entry", async () => {
    history.replaceState(null, "", "/app/tabs/floor/table/t4/bill/wo-4/window/1");
    await pageAt(390, 844);
    onTestFinished(resetPage);
    const { el } = await mountApp({}, undefined, "light", true);
    const push = vi.spyOn(history, "pushState");
    await signIn(el);
    await expect.poll(() => tableOrder(el)).not.toBeNull();

    await expectWindowSteps(0, 0);
    await expectOnOrder(tableOrder(el)!);
    expect([...openDialogs(document), ...openPopovers()]).toEqual([]);
    expect(
      push.mock.calls.map(([, , url]) => String(url)).filter((url) => url.includes("/window/")),
    ).toEqual([]);
  });

  it("Forward onto a closed window's step shows the order, and Back then shows the menu", async () => {
    const { el, order } = await orderOnPhone();
    const base = guard().position.index;
    await openRowControls(order, 0);
    await expectWindowSteps(1, base);
    await pressBack(el);
    await expectWindowSteps(0, base);

    history.forward();

    await expectWindowSteps(0, base + 1);
    expect(openDialogs(document)).toEqual([]);
    expect(openPopovers()).toEqual([]);
    expect(unsavedQuestion(el).open).toBe(false);
    await expectOnOrder(order);
    await backReachesTheMenu(el, order);
  });

  it("Forward onto the question's step while Options is kept open leaves Options open and asks nothing", async () => {
    const { el, order } = await orderOnPhone();
    const base = guard().position.index;
    await openDraftLine(order, 0);
    await userEvent.fill(lineNoteBox(picker(order)!), "No onions");
    await flush(el);
    await pressBack(el);
    const warning = unsavedQuestion(el);
    await expect.poll(() => warning.open).toBe(true);
    await expectWindowSteps(2, base);
    emit(warning, "wt-unsaved-choice", { decision: "keep" });
    await expectWindowSteps(1, base);

    history.forward();

    await expectWindowSteps(1, base + 1);
    expect(warning.open).toBe(false);
    expect(openDialogs(document)).toHaveLength(1);
    expect(lineNoteBox(picker(order)!).value).toBe("No onions");
  });

  it("Back closes the window opened last, not the one later on the page", async () => {
    const { el } = await orderOnPhone();
    const base = guard().position.index;
    const [earlierOnPage, laterOnPage] = ["Earlier on the page", "Later on the page"].map(
      (heading) => {
        const sheet = document.createElement("wt-step-sheet");
        sheet.heading = heading;
        sheet.addEventListener("wt-step-sheet-dismiss", () => (sheet.open = false));
        return sheet;
      },
    );
    document.body.append(earlierOnPage!, laterOnPage!);
    onTestFinished(() => {
      earlierOnPage!.remove();
      laterOnPage!.remove();
    });
    laterOnPage!.open = true;
    await expectWindowSteps(1, base);
    earlierOnPage!.open = true;
    await expectWindowSteps(2, base);

    await pressBack(el);

    await expectWindowSteps(1, base);
    expect([earlierOnPage!.open, laterOnPage!.open]).toEqual([false, true]);
  });

  it.each(["Back", "Arrow"])("after moving guests, %s skips the old table", async (exit) => {
    let moved = false;
    const across = exit === "Arrow";
    const destination = () => ({
      ...table("t7", "7", moved ? party({ tableIds: ["t7"] }) : null),
      zoneId: across ? "z2" : "z1",
    });
    const shown = await orderOnPhone({
      ...(across && {
        getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1", "z2"])),
        listZones: vi.fn().mockResolvedValue(
          ["Dining room", "Terrace"].map((name, i) => ({
            id: "z" + (i + 1),
            name,
            displayOrder: i,
            active: true,
            serviceMode: "table_tab",
          })),
        ),
      }),
      getTablesState: vi.fn(async () =>
        moved
          ? [table("t4", "4", null), destination()]
          : [table("t4", "4", party()), destination()],
      ),
      moveGuests: vi.fn(async () => {
        moved = true;
        return { partyId: "v1", billIds: ["wo-4"] };
      }),
    });
    const { el } = shown;
    const shownTable = () => (el as unknown as { activeTableId?: string }).activeTableId;
    const base = guard().position.index;
    await openFromSheet(shown, "move");
    await expectWindowSteps(1, base);

    await userEvent.click(drawn(document, '[data-target="t7"]')[0]!);

    await expect.poll(shownTable).toBe("t7");
    await expect.poll(() => openDialogs(document)).toEqual([]);
    await expectWindowSteps(0, base);
    await flush(el, 6);
    expect(shownTable()).toBe("t7");
    expect(tableOrder(el)).not.toBeNull();
    expect(location.pathname).toMatch(/\/table\/t7\/bill\/wo-4$/);
    if (across) {
      await page.getByRole("button", { name: "Back to Terrace" }).click({ timeout: 2000 });
      await expect.poll(() => location.pathname).toBe("/app/tabs/floor/zone/z2");
    } else await pressBack(el);
    await expect.poll(() => guard().hasPendingNavigation).toBe(false);
    await flush(el, 6);
    expect(windowSteps()).toBe(0);
    expect(location.pathname).not.toContain("/table/t4/");
  });

  it("joining a table from the Join window stays at the order's address, and Back lands on no window step", async () => {
    let joined = false;
    const shown = await orderOnPhone({
      getTablesState: vi.fn(async () =>
        joined
          ? [table("t4", "4", party({ tableIds: ["t4", "t7"] })), table("t7", "7", null)]
          : [table("t4", "4", party()), table("t7", "7", null)],
      ),
      joinTables: vi.fn(async () => {
        joined = true;
        return { partyId: "v1", billIds: ["wo-4"] };
      }),
    });
    const { el, order } = shown;
    const base = guard().position.index;
    await openFromSheet(shown, "join");
    await expectWindowSteps(1, base);

    await userEvent.click(drawn(document, '[data-target="t7"]')[0]!);

    await expect.poll(() => joined).toBe(true);
    await expect.poll(() => openDialogs(document)).toEqual([]);
    await expectWindowSteps(0, base);
    await flush(el, 6);
    await expectOnOrder(order);
    await backReachesTheMenu(el, order);
  });

  it("Pay opened while a closed window's step is still being removed takes its own step, and Split equally the next", async () => {
    const { el, order } = await orderOnPhone();
    const base = guard().position.index;
    await openBillSheet(el, order);
    await expectWindowSteps(1, base);

    await whileStepRemoval(
      () => pressEscape(el),
      async () => {
        emit(order, "bill-pay", { way: "whole", lines: [] });
        await expect.poll(() => payDialog(el)).not.toBeNull();
      },
    );

    await expect.poll(() => location.pathname).toMatch(/\/bill\/wo-4\/payment\/pay$/);
    expect(guard().position.index).toBe(base + 1);
    const pay = payDialog(el)!;
    const split = () => pay.shadowRoot!.querySelector<HTMLElement>('[data-quiet-pay-way="share"]');
    await expect.poll(split).not.toBeNull();
    await userEvent.click(split()!);
    await expect.poll(() => pay.shadowRoot!.querySelector("till-split-equally")).not.toBeNull();
    await expect.poll(() => location.pathname).toMatch(/\/bill\/wo-4\/payment\/split$/);
    expect(guard().position.index).toBe(base + 2);
  });

  it("Split equally tapped while a closed window's step is still being removed opens once the removal arrives, on its own step", async () => {
    const { el, order } = await orderOnPhone();
    const base = guard().position.index;
    await openBillSheet(el, order);
    await expectWindowSteps(1, base);
    const split = () =>
      payDialog(el)?.shadowRoot!.querySelector<HTMLElement>('[data-quiet-pay-way="share"]');

    await whileStepRemoval(
      () => pressEscape(el),
      async () => {
        emit(order, "bill-pay", { way: "whole", lines: [] });
        await expect.poll(split).toBeTruthy();
        await userEvent.click(split()!);
        await flush(el, 6);
        expect(payDialog(el)!.shadowRoot!.querySelector("till-split-equally")).toBeNull();
      },
    );

    const pay = payDialog(el)!;
    await expect.poll(() => pay.shadowRoot!.querySelector("till-split-equally")).not.toBeNull();
    await expect.poll(() => location.pathname).toMatch(/\/bill\/wo-4\/payment\/split$/);
    expect(guard().position.index).toBe(base + 2);
  });

  const acknowledgment = {
    parent: "sale",
    printQueued: false,
    refund: {
      id: "refund-1",
      saleId: "sale-1",
      tenderId: "tender-1",
      state: "completed",
      appliedAmount: "12.50",
      tipAmount: "0.00",
      createdAt: "2026-10-16T10:00:00Z",
      completedAt: "2026-10-16T10:01:00Z",
    },
    invoiceNumber: "F/0012",
    issuer: { venueName: "Bar Test", nif: "61000002T" },
    customerName: null,
    method: "card",
    last4: "0091",
  };
  // Set by hand: during a removal only a replaced API leaves a found document at once, and only a
  // refund's acknowledgment, whose `returnTo` is always "find-bill" (`HistoricalReceipt`).
  it("a found document left for its origin on an API replaced while a closed window's step is still being removed adds no history entry", async () => {
    const { el, order } = await orderOnPhone();
    history.replaceState(
      history.state,
      "",
      location.pathname.replace("/table/", "/view/expo/table/"),
    );
    const base = guard().position.index;
    await openBillSheet(el, order);
    await expectWindowSteps(1, base);
    const app = el as unknown as { drill?: { kind: string }; historicalReceipt: unknown };

    await whileStepRemoval(
      () => pressEscape(el),
      async () => {
        app.drill = { kind: "ticket" };
        app.historicalReceipt = {
          kind: "refund",
          refundId: "refund-1",
          saleId: "sale-1",
          acknowledgment,
          returnTo: "origin",
        };
        await flush(el);
        el.api = { ...el.api } as TillApi;
        await flush(el);
        expect(app.drill?.kind).toBe("find-bill");
      },
    );
    const pushed = vi.spyOn(history, "pushState");
    onTestFinished(() => pushed.mockRestore());

    await expectWindowSteps(0, base);
    await flush(el, 6);
    expect(pushed.mock.calls).toEqual([]);
    expect(guard().position.index).toBe(base);
  });

  it("Pay opened while a closed window's step is still being removed returns to the order's address when it closes", async () => {
    const { el, order } = await orderOnPhone();
    const base = guard().position.index;
    await openBillSheet(el, order);
    await expectWindowSteps(1, base);

    await whileStepRemoval(
      () => pressEscape(el),
      async () => {
        emit(order, "bill-pay", { way: "whole", lines: [] });
        await expect.poll(() => payDialog(el)).not.toBeNull();
      },
    );
    await expect.poll(() => location.pathname).toMatch(/\/bill\/wo-4\/payment\/pay$/);

    emit(payDialog(el)!, "bill-pay-close");

    await expect.poll(() => payDialog(el)).toBeNull();
    await expect.poll(() => guard().hasPendingNavigation).toBe(false);
    await expectOnOrder(order);
    expect(guard().position.index).toBe(base);
  });

  it("Tables tapped while a closed window's step is still being removed, on an order that is the tab's first page, leaves the table", async () => {
    history.replaceState(null, "", "/app/tabs/floor/table/t4/bill/wo-4");
    await pageAt(390, 844);
    onTestFinished(resetPage);
    const { el } = await mountApp({}, undefined, "light", true);
    await signIn(el);
    await expect.poll(() => tableOrder(el)).not.toBeNull();
    const order = tableOrder(el)!;
    await flush(el, 6);
    expect(guard().position.index).toBe(0);
    await openBillSheet(el, order);
    await expectWindowSteps(1, 0);

    await whileStepRemoval(
      () => pressEscape(el),
      () =>
        userEvent.click(
          order
            .closest("till-shell")!
            .shadowRoot!.querySelector<HTMLElement>("[data-floor-bar] > button")!,
        ),
    );

    await expect.poll(() => location.pathname).not.toContain("/table/");
    expect(order.isConnected).toBe(false);
    expect(guard().position.index).toBe(0);
  });
});

describe("till-app: the till's own moves with a window open over a phone's order leave no window step", () => {
  it("Tables from the table's sheet, then Back", async () => {
    const { el, order } = await orderOnPhone();
    await openSheet(el, order);
    await expect.poll(windowSteps).toBe(2);

    emit(order, "back-to-floor");
    await expect.poll(() => order.isConnected).toBe(false);
    await expect.poll(() => guard().hasPendingNavigation).toBe(false);
    await pressBack(el);
    await expect.poll(() => guard().hasPendingNavigation).toBe(false);
    await flush(el, 6);

    expect(windowSteps()).toBe(0);
    expect(openPopovers()).toEqual([]);
  });

  it.each(["signing out", "the idle sign-out"])(
    "%s with the table's sheet open, then Back",
    async (how) => {
      const activity = {
        configure: vi.fn(),
        noteInteraction: vi.fn(),
        reacquire: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      const { el, order } = await orderOnPhone(
        {},
        activity as unknown as TillApp["sessionActivity"],
      );
      await openSheet(el, order);
      await expect.poll(windowSteps).toBe(2);

      if (how === "signing out") emit(shell(el), "logout");
      else (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
      await expect.poll(() => lock(el)).not.toBeNull();
      await expect.poll(() => guard().hasPendingNavigation).toBe(false);
      await pressBack(el);
      await expect.poll(() => guard().hasPendingNavigation).toBe(false);
      await flush(el, 6);

      expect(windowSteps()).toBe(0);
    },
  );
});

async function pressRoomArrow(order: TillTableOrderScreen) {
  const bar = order.shadowRoot!.querySelector("wt-top-bar[data-order-top-bar]")!;
  const arrow = bar.shadowRoot!.querySelector('wt-button[aria-label="Back to Dining room"]');
  expect(arrow).not.toBeNull();
  await userEvent.click(arrow!);
}

it("returns to the table's room with the draft saved", async () => {
  const { el, order } = await orderOnPhone();
  await pressRoomArrow(order);
  await expect
    .poll(() => floor(el)?.shadowRoot?.querySelector("h1")?.textContent?.trim())
    .toBe("Dining room");
  expect(location.pathname).toBe("/app/tabs/floor/zone/z1");
  expect(tableOrder(el)).toBeNull();
  expect(server.saveDraft).toHaveBeenCalled();
});

it("stays at the table with the unsaved dish when the room arrow cannot save", async () => {
  const saveDraft = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
  const { el, order } = await orderOnPhone({ saveDraft });
  await pressRoomArrow(order);
  await expectRefusal(el, t("table.draft_save_failed"));
  expect(order.shadowRoot!.querySelector("wt-top-bar")!.backDisabled).toBe(false);
  await expect.poll(() => order.retainedDraft?.lines.length).toBe(1);
  expect(tableOrder(el)).toBe(order);
  expect(shownView(order)).toBe("order");
});

it.each(["leave", "add"])("empty phone Menu at a table can %s", async (action) => {
  await pageAt(390, 844);
  onTestFinished(resetPage);
  const { el } = await mountApp({}, undefined, "light", true);
  const order = await openTable(el);
  await showView(order, "menu");
  await flush(el);
  await slidIn(browser(el)!.closest("[data-menu-sheet]")!);
  const arrow = () =>
    order
      .shadowRoot!.querySelector("till-menu-switcher")!
      .shadowRoot!.querySelector('wt-icon-button[label="Back to Dining room"]');
  expect(arrow()).not.toBeNull();
  if (action === "leave") {
    await userEvent.click(arrow()!);
    await expect.poll(() => location.pathname).toBe("/app/tabs/floor/zone/z1");
    expect(tableOrder(el)).toBeNull();
  } else {
    const top = () => browser(el)!.shadowRoot!.querySelector(".name")!.getBoundingClientRect().top;
    const before = top();
    await tapDish(el, "Steak");
    expect(arrow()).toBeNull();
    expect(top()).toBe(before);
  }
});

it("returns from a direct bill link to the room without a preceding floor visit", async () => {
  await pageAt(1180, 844);
  onTestFinished(resetPage);
  history.replaceState(null, "", "/app/tabs/floor/table/t4/bill/wo-4");
  const { el } = await mountApp();
  await signIn(el);
  await expect.poll(() => tableOrder(el)?.orderId).toBe("wo-4");
  await pressRoomArrow(tableOrder(el)!);
  await expect.poll(() => location.pathname).toBe("/app/tabs/floor/zone/z1");
  await expect.poll(() => floor(el)?.selectedZoneId).toBe("z1");
});

it("Send during the room arrow's save keeps the order open and sends once", async () => {
  const save = holdNext(server.saveDraft);
  const { el, order } = await orderOnPhone({
    previewPartyAllergy: vi.fn(async (_id: string, target: AllergySendTarget) =>
      allergyView("none", target),
    ),
  });
  await pressRoomArrow(order);
  await save.asked;
  await order.updateComplete;
  expect(order.shadowRoot!.querySelector("wt-top-bar")!.backDisabled).toBe(true);
  pastEarlyPress();
  await userEvent.click(
    order.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!,
  );
  save.release();
  await expect.poll(() => server.submitDraft.mock.calls.length).toBe(1);
  expect(tableOrder(el)).toBe(order);
});

it("Pay during the room arrow's save of a removed dish opens the bill", async () => {
  const { el, order } = await orderOnPhone();
  await expect.poll(() => server.saveDraft.mock.settledResults.at(-1)?.type).toBe("fulfilled");
  const save = holdNext(server.saveDraft);
  draft(el).removeLine(0);
  await flush(el);
  await pressRoomArrow(order);
  await save.asked;
  await order.updateComplete;
  expect(order.shadowRoot!.querySelector("wt-top-bar")!.backDisabled).toBe(true);
  pastEarlyPress();
  const paying = vi.fn();
  order.addEventListener("bill-pay", paying);
  await userEvent.click(order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!);
  expect(paying).toHaveBeenCalledOnce();
  save.release();
  await expect.poll(() => payDialog(el)).not.toBeNull();
});
