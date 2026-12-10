import type { PartyAllergyRead } from "@waitron/module";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  adjustmentStubs,
  cancellationStubs,
  cancelReason,
  cleanupWidgets,
  lineNoteBox,
  pageAt,
  resetPage,
} from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import {
  allergyView,
  api,
  browser,
  dialog,
  draft,
  emit,
  flush,
  lock,
  menu,
  mountApp,
  openTable,
  resetAllergyFixture,
  server,
  shell,
  till,
} from "../test/allergy-app-fixture.js";
import { doneness } from "../test/dish-options.js";
import { openSentDetails } from "../test/open-sent-row.js";
import { saleResult, tabBill, tabLine } from "../test/party-app-fixture.js";
import { row } from "./screens/till-table-order-screen.current-orders.test-helpers.js";
import {
  openDraftLine,
  showView,
  shownView,
} from "./screens/till-table-order-screen.test-helpers.js";
import type { UnservedDish } from "./api/finish-table-types.js";
import type { TillApp } from "./till-app.js";
import type { TillSentOrders } from "./widgets/sent-orders.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";

const locale = currentLocale();
const firedAt = "2026-09-28T19:50:00.000Z";
beforeEach(() => {
  setLocale("en");
  resetAllergyFixture();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

/** Every element matching `selector` in `root` and in every shadow root inside it. */
function drawn(root: Document | ShadowRoot, selector: string): HTMLElement[] {
  const found = [...root.querySelectorAll<HTMLElement>(selector)];
  for (const each of root.querySelectorAll("*"))
    if (each.shadowRoot) found.push(...drawn(each.shadowRoot, selector));
  return found;
}
const openDialogs = (root: Document | ShadowRoot) => drawn(root, "dialog[open]");
const openPopovers = () => drawn(document, ":popover-open");

async function tapDish(el: TillApp, name: string): Promise<void> {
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
): Promise<{ el: TillApp; order: TillTableOrderScreen }> {
  await pageAt(390, 844);
  onTestFinished(resetPage);
  const { el } = await mountApp(overrides, undefined, "light", true);
  const order = await openTable(el);
  await showView(order, "menu");
  await flush(el);
  await tapDish(el, "Steak");
  await showView(order, "order");
  await flush(el);
  return { el, order };
}

async function optionsOnPhone(): Promise<{ el: TillApp; order: TillTableOrderScreen }> {
  const shown = await orderOnPhone();
  await openDraftLine(shown.order, 0);
  await flush(shown.el);
  expect(openDialogs(document)).toHaveLength(1);
  return shown;
}

async function pressBack(el: TillApp): Promise<void> {
  const popped = new Promise((resolve) => addEventListener("popstate", resolve, { once: true }));
  history.back();
  await popped;
  await flush(el, 6);
}

const picker = (order: TillTableOrderScreen) =>
  order
    .shadowRoot!.querySelector("till-basket")
    ?.shadowRoot?.querySelector<HTMLElement>("till-modifier-picker") ?? null;

/** The table's own sheet, opened from its name in the top bar. */
async function openSheet(el: TillApp, order: TillTableOrderScreen): Promise<HTMLElement> {
  const sheet = order.shadowRoot!.querySelector<HTMLElement>("[data-party-menu]")!;
  await userEvent.click(sheet.querySelector<HTMLElement>('[slot="trigger"]')!);
  await flush(el);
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
async function backReachesTheMenu(el: TillApp, order: TillTableOrderScreen): Promise<void> {
  await pressBack(el);
  await expect.poll(() => shownView(order)).toBe("menu");
  expect(location.pathname).toMatch(/\/bill\/wo-4\/pane\/menu$/);
  expect([...openDialogs(document), ...openPopovers()]).toEqual([]);
  await tapDish(el, "Flan");
  expect(draft(el).lines.map((line) => line.product.name)).toEqual(["Steak", "Flan"]);
}

const unsavedQuestion = (el: TillApp) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-unsaved-changes"]>("wt-unsaved-changes")!;

describe("till-app: Back on a phone's order while a dish's Options is open", () => {
  it("closes Options and stays on the order; the next Back shows the menu", async () => {
    const { el, order } = await optionsOnPhone();

    await pressBack(el);

    await expect.poll(() => openDialogs(document)).toEqual([]);
    await expectOnOrder(order);
    await backReachesTheMenu(el, order);
  });

  it("asks before dropping a changed note, keeps it when the person stays, and on Discard drops it with Options and stays on the order", async () => {
    const { el, order } = await optionsOnPhone();
    await userEvent.fill(lineNoteBox(picker(order)!), "No onions");
    await flush(el);

    await pressBack(el);

    const warning = unsavedQuestion(el);
    await expect.poll(() => warning.open).toBe(true);
    emit(warning, "wt-unsaved-choice", { decision: "keep" });
    await flush(el, 6);
    expect(warning.open).toBe(false);
    expect(lineNoteBox(picker(order)!).value).toBe("No onions");
    expect(openDialogs(document)).toHaveLength(1);
    await expectOnOrder(order);

    await pressBack(el);
    await expect.poll(() => warning.open).toBe(true);
    emit(warning, "wt-unsaved-choice", { decision: "discard" });
    await expect.poll(() => openDialogs(document)).toEqual([]);
    await expectOnOrder(order);
    expect(draft(el).lines.map((line) => line.note ?? null)).toEqual([null]);
    await backReachesTheMenu(el, order);
  });

  it("keeps the changed note on a Back pressed at the question, as Keep does", async () => {
    const { el, order } = await optionsOnPhone();
    await userEvent.fill(lineNoteBox(picker(order)!), "No onions");
    await flush(el);
    await pressBack(el);
    const warning = unsavedQuestion(el);
    await expect.poll(() => warning.open).toBe(true);

    await pressBack(el);

    await expect.poll(() => warning.open).toBe(false);
    await expect.poll(() => openDialogs(document)).toHaveLength(1);
    expect(lineNoteBox(picker(order)!).value).toBe("No onions");
    await expectOnOrder(order);

    await pressBack(el);
    await expect.poll(() => warning.open).toBe(true);
    emit(warning, "wt-unsaved-choice", { decision: "discard" });
    await expect.poll(() => openDialogs(document)).toEqual([]);
    await backReachesTheMenu(el, order);
  });
});

describe("till-app: Back on a phone's order while the table's sheet is open", () => {
  it("closes the sheet and stays on the order; the next Back shows the menu", async () => {
    const { el, order } = await orderOnPhone();
    await openSheet(el, order);
    expect(openPopovers()).toHaveLength(1);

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
    ["allergy", "till-party-allergy-dialog"],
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
    await userEvent.click(form.querySelector<HTMLElement>("[data-add]")!);
    await userEvent.fill(
      form.querySelector("wt-input")!.shadowRoot!.querySelector("input")!,
      "Eva",
    );
    await userEvent.click(form.querySelector<HTMLElement>('[data-code="milk"]')!);
    await userEvent.click(form.querySelector<HTMLElement>("[data-primary]")!);
    await expect.poll(() => savePartyAllergy.mock.calls.length).toBe(1);

    await pressBack(el);

    await expectOnOrder(order);
    expect(openDialogs(document)).toHaveLength(1);
    saved(allergyView("none"));
    await expect.poll(() => dialog(el)).toBeNull();
    await backReachesTheMenu(el, order);
  });

  it("a sent dish's sheet, then Move to station: each Back closes the one open", async () => {
    const { el, order } = await orderOnPhone(sentWine);
    const sent = order.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
    await openSentDetails(sent, "line-1");
    expect(openPopovers()).toHaveLength(1);

    await pressBack(el);

    await expect.poll(openPopovers).toEqual([]);
    await expectOnOrder(order);

    await openSentDetails(sent, "line-1");
    await userEvent.click(sent.shadowRoot!.querySelector<HTMLElement>("[data-sent-line-station]")!);
    const moving = () => el.shadowRoot!.querySelector("[data-move-station-sheet]");
    await expect.poll(moving).not.toBeNull();
    await expect.poll(openPopovers).toHaveLength(1);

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
    /** Asks for the PIN again from the sheet, once its window is closed. */
    askAgain: () => Promise<void>;
    /** Answers what the sheet asks before it closes. */
    discard: () => Promise<void>;
    completed: () => Promise<void>;
  };
  const managers = [{ personId: "m-1", displayName: "Marta" }];
  const pinWindow = (el: TillApp) =>
    el.shadowRoot!.querySelector("till-supervisor-override-dialog");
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
    const askAgain = () => tap(`[data-reason="${cancelReason.id}"]`);
    await askAgain();
    const completed = async () => {
      await expect.poll(sheet).toBeNull();
      expect(pinWindow(el)).toBeNull();
      await expectOnOrder(order);
    };
    return { el, order, pins, answers, sheet, askAgain, discard: async () => {}, completed };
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
      listRefundAuthorizers: vi.fn().mockResolvedValue(managers),
      getTransactionReceipt: vi.fn().mockResolvedValue(saleResult),
    });
    const menuSheet = await openSheet(el, order);
    await userEvent.click(menuSheet.querySelector<HTMLElement>("[data-finish-table]")!);
    const sheet = () => el.shadowRoot!.querySelector("till-finish-table-dialog");
    await expect.poll(sheet).not.toBeNull();
    const reason = () => sheet()!.shadowRoot!.querySelector('wt-combobox[name="reason"]');
    await expect.poll(reason).not.toBeNull();
    emit(reason()!, "wt-change", { value: cancelReason.id });
    await flush(el);
    const askAgain = () =>
      userEvent.click(sheet()!.shadowRoot!.querySelector<HTMLElement>("[data-confirm]")!);
    await askAgain();
    const discard = async () => {
      await expect.poll(() => unsavedQuestion(el).open).toBe(true);
      emit(unsavedQuestion(el), "wt-unsaved-choice", { decision: "discard" });
    };
    const completed = async () => {
      await expect.poll(() => order.isConnected).toBe(false);
      expect(sheet()).toBeNull();
      expect(pinWindow(el)).toBeNull();
    };
    return { el, order, pins, answers, sheet, askAgain, discard, completed };
  }

  async function typePin({ el, pins }: Asked, pin: string): Promise<void> {
    const sent = pins.length;
    await expect.poll(() => pinWindow(el)).not.toBeNull();
    await flush(el);
    const manager = pinButton(el, '[data-person="m-1"]');
    if (manager) await userEvent.click(manager);
    await flush(el);
    const pad = pinWindow(el)!.shadowRoot!.querySelector("till-numeric-pad")!.shadowRoot!;
    for (const digit of pin)
      await userEvent.click(pad.querySelector<HTMLElement>(`[data-key="${digit}"]`)!);
    await flush(el);
    await userEvent.click(pinButton(el, ".authorize")!);
    await expect.poll(() => pins.length).toBe(sent + 1);
    await flush(el);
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
    expect(pinWindow(el)?.shadowRoot!.querySelector("wt-dialog")!.open ?? false).toBe(false);
    await expectOnOrder(order);
  }

  describe.each([
    ["cancelling a sent dish", cancelASentDish],
    ["Finish table", finishTheTable],
  ] as const)("%s", (_name, ask) => {
    it("says on the sheet that the PIN was refused, and a second PIN completes it", async () => {
      const asked = await ask();
      const { el, pins, answers, askAgain, completed } = asked;
      await typePin(asked, "11");
      await backClosesPinWindow(asked);

      answers[0]!.refuse({ code: "pin.invalid" });
      await expect.element(page.getByText("Wrong PIN, try again")).toBeVisible();
      expect(pinWindow(el)).toBeNull();

      await askAgain();
      await typePin(asked, "77");
      answers[1]!.accept();
      await completed();
      expect(pins).toEqual(["11", "77"]);
    });

    it("after a refusal, Back closes the PIN window asked for again, then the sheet", async () => {
      const asked = await ask();
      const { el, order, pins, answers, sheet, askAgain, discard } = asked;
      await typePin(asked, "11");
      await backClosesPinWindow(asked);
      answers[0]!.refuse({ code: "pin.invalid" });
      await expect.element(page.getByText("Wrong PIN, try again")).toBeVisible();

      await askAgain();
      await expect.poll(() => pinWindow(el)).not.toBeNull();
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
      const { el, order, pins, answers, sheet, completed } = asked;
      await typePin(asked, "77");
      await backClosesPinWindow(asked);

      await pressBack(el);
      await expectOnOrder(order);
      expect(sheet()).not.toBeNull();

      answers[0]!.accept();
      await completed();
      expect(pins).toEqual(["77"]);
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
    await expectOnOrder(order);
  });

  it("signing out shows the sign-in screen", async () => {
    const { el } = await allergiesOnPhone();
    emit(shell(el), "logout");
    await expect.poll(() => lock(el)).not.toBeNull();
    expect(location.pathname).not.toContain("/table/");
  });
});

describe("till-app: Back on Find a bill opened over a phone's order", () => {
  it("leaves Find a bill, with a window open over it", async () => {
    const { el } = await orderOnPhone();
    emit(shell(el), "find-bill");
    await expect.poll(() => location.pathname).toContain("/find-bill");
    emit(shell(el), "open-problem-report", { opener: shell(el) });
    await expect.poll(() => openDialogs(document)).toHaveLength(1);

    await pressBack(el);

    await expect.poll(() => location.pathname).toMatch(/\/bill\/wo-4$/);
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
      expect(location.pathname).toBe(address);
      expect(order.isConnected).toBe(true);

      await pressBack(el);
      await expect.poll(() => order.isConnected).toBe(false);
      expect(location.pathname).not.toContain("/table/");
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
    await expectOnOrder(order);
    refuse({ code: "server.internal" });
    await flush(el, 6);

    const [shown] = openDialogs(document);
    expect(openDialogs(document)).toHaveLength(1);
    await expect.poll(() => shown!.checkVisibility({ visibilityProperty: true })).toBe(true);
    await expectOnOrder(order);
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
