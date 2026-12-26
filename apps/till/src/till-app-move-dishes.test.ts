import { invoiceOf } from "../test/bill-pay-app.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { appRefusal } from "../test/order-refusal.js";
import { page, userEvent } from "vitest/browser";
import { formatMoney, type BillSetMenuState, type PendingDiscountView } from "@waitron/shared";
import type { PartyBill } from "./api/floor-api.js";
import type { BillBalance } from "./api/payments-api.js";
import type { TabLine, TabLines } from "./api/kitchen-api.js";
import { codeMessage } from "./i18n/codes.js";
import { currentLocale, differentPeopleText, setLocale, t } from "./i18n/t.js";
import { bill as setMenuBill } from "../test/set-menu-widgets.js";
import { es } from "./i18n/strings.js";
import {
  cleanupWidgets,
  expectActionsSideBySide,
  expectActionsStacked,
  pageAt,
  partyBillOf,
  quantityButton,
  resetPage,
  usePhoneFont,
} from "./widgets/test-helpers.js";
import { openTableMenu } from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import type { TillApp } from "./till-app.js";
import type { TillPortionPicker } from "./widgets/portion-picker.js";
import {
  api,
  drillFormFactor,
  emit,
  flush,
  lock,
  mountApp,
  openTable,
  party,
  resetAllergyFixture,
  table,
  table7,
  tableOrder,
  till,
  server,
} from "../test/allergy-app-fixture.js";

const locale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetAllergyFixture();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

const money = (amount: string) => formatMoney(amount, currentLocale());
const banner = (el: TillApp) => appRefusal(el);
const bannerText = (el: TillApp) => banner(el)?.textContent?.replace(/\s+/g, " ").trim() ?? "";

function bill(id: string, billNumber: number, over: Partial<PartyBill> = {}): PartyBill {
  return { ...partyBillOf("v1", id, billNumber), ...over };
}

const DISH: TabLine = {
  customerName: "Customer name",
  id: "line-1",
  lineNo: 1,
  stationId: "bar",
  changesAfterSending: null,
  movable: true,
  name: "Beer",
  productId: "cana",
  parentProductId: null,
  parentLineNo: null,
  quantity: "1.000",
  priceQuantity: "1.000",
  unitPrecision: 0,
  unitPriceGross: "3.00",
  servedAt: null,
  courseId: null,
  sentAt: null,
  firedAt: null,
  state: null,
  groupId: null,
  note: null,
  listId: null,
  menuItemId: "offer-cana",
  portion: true,
};

function balance(over: Partial<BillBalance> = {}): BillBalance {
  return {
    workingOrderId: "wo-4",
    revision: 0,
    status: "open",
    total: "3.00",
    received: "0.00",
    reserved: "0.00",
    outstanding: "3.00",
    tips: "0.00",
    payments: [],
    ...over,
  };
}

const twoBills = () => [bill("wo-4", 1), bill("bill-1", 2)];
/** Bill 1 holds a payment, so the app reads its balance with the bills. */
const partPaid = () => [bill("wo-4", 1, { hasPayments: true }), bill("bill-1", 2)];
const seated = party({ billCount: 2 });

async function open(overrides: Record<string, unknown> = {}) {
  const { el } = await mountApp({
    getTablesState: vi.fn().mockResolvedValue([table("t4", "4", seated), table7]),
    getPartyBills: vi.fn().mockResolvedValue(twoBills()),
    getTabLines: vi.fn().mockResolvedValue({ lines: [DISH], revision: 0 }),
    moveDishes: vi.fn().mockResolvedValue({ billId: "bill-1" }),
    ...overrides,
  });
  const order = await openTable(el);
  return { el, order };
}

const sourceEdit = { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null };

/** A Move whose answer waits until the test settles or refuses it. */
function heldMove() {
  let settle!: (value: { billId: string }) => void;
  let refuse!: (error: unknown) => void;
  const call = vi.fn(
    () =>
      new Promise<{ billId: string }>((resolve, reject) => {
        settle = resolve;
        refuse = reject;
      }),
  );
  return {
    call,
    settle: (value: { billId: string }) => settle(value),
    refuse: (error: unknown) => refuse(error),
  };
}

/** A read whose answer waits until the test answers it. */
function heldRead<T>() {
  let settle!: (value: T) => void;
  const call = vi.fn(
    () =>
      new Promise<T>((resolve) => {
        settle = resolve;
      }),
  );
  return { call, settle: (value: T) => settle(value) };
}

const MENU_LINE: TabLine = {
  ...DISH,
  id: "daily-1",
  lineNo: 1,
  name: "Daily menu",
  productId: null,
  unitPriceGross: "14.00",
  portion: false,
};

const SIRLOIN_LINE: TabLine = {
  ...DISH,
  id: "sent-sirloin",
  lineNo: 2,
  name: "Sirloin",
  productId: "product-sirloin",
  unitPriceGross: "5.00",
};

const sourceMenus = {
  ...setMenuBill,
  setMenus: setMenuBill.setMenus.filter(({ lineId }) => lineId === MENU_LINE.id),
};

const targetMenus: BillSetMenuState = {
  ...setMenuBill,
  setMenus: setMenuBill.setMenus.filter(({ lineId }) => lineId === "special-1"),
  dishes: [],
};

async function openSetMenuMove(overrides: Record<string, unknown> = {}) {
  const { el, order } = await open({
    getPartyBills: vi
      .fn()
      .mockResolvedValue([
        bill("wo-4", 1, { setMenus: sourceMenus }),
        bill("bill-1", 2, { setMenus: targetMenus }),
      ]),
    getTabLines: vi.fn().mockResolvedValue({ lines: [MENU_LINE, SIRLOIN_LINE], revision: 0 }),
    ...overrides,
  });
  const root = order.shadowRoot!;
  const menu = root.querySelector<HTMLElement>("[data-table-menu]")!;
  await openTableMenu(order);
  await userEvent.click(menu.querySelector<HTMLElement>('[data-action="move-dishes"]')!);
  const picker = () => root.querySelector<TillPortionPicker>("till-portion-picker")!;
  await vi.waitFor(() => expect(picker()).not.toBeNull());
  return {
    el,
    order,
    root,
    pick: async (id: string) => {
      await picker().updateComplete;
      await userEvent.click(
        quantityButton(picker().shadowRoot!.querySelector(`[data-pick="${id}"]`)!),
      );
    },
    chooseBill: (id: string) =>
      userEvent.click(root.querySelector<HTMLElement>(`[data-move-dishes-to="${id}"]`)!),
    confirm: () => userEvent.click(root.querySelector<HTMLElement>("[data-move-dishes-confirm]")!),
    preview: () => root.querySelector("wt-foot-button-bar")!.textContent ?? "",
  };
}

it("moves a saved portion while the original bill keeps its invoice choice", async () => {
  const move = vi.fn().mockResolvedValue({ billId: "bill-1" });
  const { el, order } = await open({
    getPartyBills: vi.fn().mockResolvedValue([
      bill("wo-4", 1, {
        invoiceType: "F1",
        recipient: {
          taxId: "12345678Z",
          legalName: "Table Guest",
          address: "1 Oak Street",
          countryCode: "ES",
        },
      }),
      bill("bill-1", 2),
    ]),
    moveDishes: move,
    getTabLines: vi.fn().mockResolvedValue({
      lines: [{ ...DISH, quantity: "3.000", portion: false }],
      revision: 0,
    }),
  });
  const part = { lineId: DISH.id, quantity: "1", state: "served" };
  emit(order, "move-dishes", { lineIds: [DISH.id], toBillId: "bill-1", part });

  await vi.waitFor(() => expect(move).toHaveBeenCalledOnce());
  expect(move).toHaveBeenCalledWith("wo-4", [DISH.id], "bill-1", expect.objectContaining({ part }));
  expect(el.renderRoot.querySelector("[data-merge-invoice]")).toBeNull();
});

it("moves the selected dish to the shown table once and stays on the source bill", async () => {
  const move = vi.fn().mockResolvedValue({ billId: "new-at-seven" });
  const targetEdit = { ...sourceEdit, billId: "wo-7", editorVersion: 4 };
  const listDrafts = vi.fn(async (id: string) => ({
    drafts: [],
    billEdits: (id === "v7" ? [targetEdit] : [sourceEdit]).map((edit) => ({
      ...edit,
      editorId: null,
      editorName: null,
    })),
  }));
  const { order } = await open({ moveDishes: move, listDrafts });
  const root = order.shadowRoot!;
  const control = (selector: string) => root.querySelector<HTMLElement>(selector)!;
  const menu = control("[data-table-menu]");
  await openTableMenu(order);
  await userEvent.click(menu.querySelector<HTMLElement>('[data-action="move-dishes"]')!);
  await vi.waitFor(() => expect(control('[data-move-dishes-to="table"]')).not.toBeNull());
  const picker = root.querySelector<TillPortionPicker>("till-portion-picker")!;
  await picker.updateComplete;
  quantityButton(picker.shadowRoot!.querySelector("[data-pick]")!).click();
  await userEvent.click(control('[data-move-dishes-to="table"]'));
  await userEvent.click(control('[data-target="t7"]'));
  await vi.waitFor(() =>
    expect(control("[data-move-dishes-confirm]")?.textContent?.trim()).toBe(
      "Move 1 dish to a new bill at 7",
    ),
  );
  const chosen = root.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
    '[data-move-dishes-to="table"]',
  )!;
  expect(chosen).toMatchObject({ selected: true, label: "7" });
  await userEvent.click(control("[data-move-dishes-confirm]"));

  await vi.waitFor(() => expect(move).toHaveBeenCalledTimes(1));
  expect(move).toHaveBeenCalledWith(
    "wo-4",
    [DISH.id],
    { toTableId: "t7" },
    {
      partyId: "v1",
      expectedPartyRevision: 3,
      otherPartyId: "v7",
      expectedOtherPartyRevision: 9,
      expectedEdits: [sourceEdit, targetEdit],
    },
  );
  await vi.waitFor(() => expect(root.querySelector("[data-move-dishes]")).toBeNull());
  expect(order.orderId).toBe("wo-4");
});

it("keeps the invoice choice when retrying a dish move with the confirmed destination zone", async () => {
  const move = vi
    .fn()
    .mockRejectedValueOnce({
      code: "service_zone.closed",
      status: 409,
      zoneId: "z2",
      closedZoneName: "Terrace",
      closesAt: "22:00",
    })
    .mockResolvedValueOnce({ billId: "new-at-seven" });
  const destination = { ...table("t7", "7", null), zoneId: "z2" };
  const recipient = {
    taxId: "12345678Z",
    legalName: "Table Guest",
    address: "1 Oak Street",
    countryCode: "ES",
  };
  const { el, order } = await open({
    moveDishes: move,
    getPartyBills: vi.fn().mockResolvedValue([bill("wo-4", 1, { invoiceType: "F1", recipient })]),
    getTablesState: vi.fn().mockResolvedValue([table("t4", "4", seated), destination]),
  });
  const prompt = {};
  const ready = vi.fn();
  emit(order, "table-relocation-open", { verb: "move-dishes", table: destination, prompt, ready });
  await vi.waitFor(() => expect(ready).toHaveBeenCalledOnce());
  emit(order, "move-dishes", { lineIds: [DISH.id], toBillId: null, toTableId: "t7", prompt });

  const keep = () => el.shadowRoot!.querySelector<HTMLElement>('[data-merge-keep="from"]');
  await vi.waitFor(() => expect(keep()).not.toBeNull());
  expect(move).not.toHaveBeenCalled();
  keep()!.click();

  const dialog = () => el.shadowRoot!.querySelector("till-late-send-dialog");
  await vi.waitFor(() =>
    expect(dialog()?.shadowRoot?.querySelector("wt-dialog")?.heading).toBe(
      "Terrace closed at 22:00",
    ),
  );
  expect(move).toHaveBeenCalledOnce();
  await userEvent.click(dialog()!.shadowRoot!.querySelector<HTMLElement>("[data-late-agreed]")!);
  await vi.waitFor(() => expect(move).toHaveBeenCalledTimes(2));

  const revisions = {
    partyId: "v1",
    expectedPartyRevision: 3,
    otherPartyId: null,
    expectedEdits: [sourceEdit],
  };
  const choice = { keep: "from", into: null, from: { taxId: recipient.taxId } };
  expect(move.mock.calls).toEqual([
    ["wo-4", [DISH.id], { toTableId: "t7" }, revisions, choice],
    ["wo-4", [DISH.id], { toTableId: "t7" }, { ...revisions, closedZoneId: "z2" }, choice],
  ]);
});

describe("set menus in Move dishes", () => {
  it("names the dishes included in a set-menu move and sends the menu to the new bill", async () => {
    const moved = vi.fn().mockResolvedValue({ billId: "wo-new" });
    const move = await openSetMenuMove({ moveDishes: moved });
    const menu = move.root
      .querySelector<TillPortionPicker>("till-portion-picker")!
      .shadowRoot!.querySelector('[data-pick-row="daily-1"]')!;
    expect(menu.textContent).toContain("Sirloin");

    await move.pick("daily-1");
    await move.chooseBill("new");
    expect(move.root.querySelector("[data-move-dishes-confirm]")!.textContent).toContain(
      "Move 1 item to a new bill",
    );
    await move.confirm();
    await vi.waitFor(() =>
      expect(moved).toHaveBeenCalledWith("wo-4", ["daily-1"], null, expect.any(Object)),
    );
  });

  const invoiceBills = () =>
    vi.fn().mockResolvedValue([
      bill("wo-4", 1, {
        setMenus: sourceMenus,
        invoiceType: "F1",
        recipient: {
          taxId: "12345678Z",
          legalName: "Table Guest",
          address: "1 Oak Street",
          countryCode: "ES",
        },
      }),
      bill("bill-1", 2, { setMenus: targetMenus }),
    ]);
  const invoiceQuestion = (el: TillApp) =>
    el.shadowRoot!.querySelector<HTMLElement>("[data-merge-invoice]");
  const keepGuest = async (el: TillApp) => {
    el.shadowRoot!.querySelector<HTMLElement>('[data-merge-keep="from"]')!.click();
    await flush(el, 6);
  };

  it("starts a set-menu dish's details with its menu's name, and no other row's", async () => {
    const move = await openSetMenuMove({
      getTabLines: vi.fn().mockResolvedValue({
        lines: [
          MENU_LINE,
          { ...SIRLOIN_LINE, sentAt: "2026-12-07T12:00:00.000Z" },
          { ...DISH, id: "loose", lineNo: 3 },
        ],
        revision: 0,
      }),
    });
    const picker = move.root.querySelector<TillPortionPicker>("till-portion-picker")!;
    await picker.updateComplete;
    const row = (id: string) => picker.shadowRoot!.querySelector(`[data-pick-row="${id}"]`)!;
    const details = (id: string) => row(id).querySelector(".extra")!.textContent;
    expect(details("sent-sirloin")).toBe("Daily menu · Sent · 1 on the bill");
    expect(details("daily-1")).toBe("With Sirloin · 1 on the bill");
    expect(details("loose")).toBe("1 on the bill");
    const parts = [...row("sent-sirloin").querySelectorAll(".extra > *")];
    expect(parts.map((part) => [part.textContent, getComputedStyle(part).display])).toEqual([
      ["Daily menu ·", "inline-block"],
      ["Sent ·", "inline-block"],
      ["1 on the bill", "inline-block"],
    ]);
    expect(row("daily-1").querySelector("wt-lozenge")).toBeNull();
    expect(
      page.getByRole("group", { name: "Daily menu, With Sirloin, 1 on the bill" }).element(),
    ).toBeInstanceOf(HTMLElement);
    expect(
      picker.shadowRoot!.querySelector<HTMLElement & { label: string }>(
        '[data-pick="sent-sirloin"]',
      )!.label,
    ).toBe("Sirloin, Daily menu, Sent, 1 on the bill");
  });

  it("wraps a set-menu name wider than a narrow picker inside its column", async () => {
    const name = "Daily menu of three courses with bread, a glass of wine and coffee";
    const move = await openSetMenuMove({
      getTabLines: vi.fn().mockResolvedValue({
        lines: [{ ...MENU_LINE, name }, SIRLOIN_LINE],
        revision: 0,
      }),
    });
    const picker = move.root.querySelector<TillPortionPicker>("till-portion-picker")!;
    picker.style.display = "block";
    picker.style.width = "240px";
    await picker.updateComplete;
    const column = picker.shadowRoot!.querySelector('[data-pick-row="sent-sirloin"] .name')!;
    const part = column.querySelector(".extra > *")!;
    expect(part.textContent).toBe(`${name} ·`);
    expect(part.getBoundingClientRect().right).toBeLessThanOrEqual(
      column.getBoundingClientRect().right,
    );
  });

  it("asks about the invoice customer before moving all the lines with one menu pick", async () => {
    const { el, order } = await openSetMenuMove({
      getPartyBills: invoiceBills(),
    });
    emit(order, "move-dishes", { lineIds: ["daily-1"], toBillId: "bill-1" });
    await flush(el, 6);

    expect(el.shadowRoot!.querySelector("[data-merge-invoice]")?.textContent).toContain(
      "Table Guest",
    );
    expect(api.moveDishes).not.toHaveBeenCalled();
  });

  it("asks about the invoice customer when the server refuses a set menu's every dish chosen one by one", async () => {
    const moved = vi
      .fn()
      .mockRejectedValueOnce({ code: "bill.merge_invoice_choice_required" })
      .mockResolvedValue({ billId: "bill-1" });
    const { el, order } = await openSetMenuMove({
      getPartyBills: invoiceBills(),
      moveDishes: moved,
    });

    emit(order, "move-dishes", { lineIds: ["sent-sirloin"], toBillId: "bill-1" });
    await flush(el, 6);

    expect(invoiceQuestion(el)?.textContent).toContain("Table Guest");
    expect(banner(el)).toBeNull();

    await keepGuest(el);

    expect(moved).toHaveBeenCalledTimes(2);
    expect(moved).toHaveBeenLastCalledWith("wo-4", ["sent-sirloin"], "bill-1", expect.any(Object), {
      keep: "from",
      into: null,
      from: { taxId: "12345678Z" },
    });
    expect(invoiceQuestion(el)).toBeNull();
    expect(banner(el)).toBeNull();
  });

  it("asks again on the next Move when the answer to a set menu's every dish is refused", async () => {
    const moved = vi.fn().mockRejectedValue({ code: "bill.merge_invoice_choice_required" });
    const { el, order } = await openSetMenuMove({
      getPartyBills: invoiceBills(),
      moveDishes: moved,
    });
    const move = { lineIds: ["sent-sirloin"], toBillId: "bill-1" };
    emit(order, "move-dishes", move);
    await flush(el, 6);
    await keepGuest(el);
    expect(invoiceQuestion(el)).toBeNull();
    expect(bannerText(el)).toContain("The bills' invoice details have changed.");

    emit(tableOrder(el)!, "move-dishes", move);
    await flush(el, 6);

    expect(invoiceQuestion(el)?.textContent).toContain("Table Guest");
    expect(banner(el)).toBeNull();
  });

  it("moves a loose dish with no target price shown", async () => {
    const move = await openSetMenuMove({
      getPartyBills: vi.fn().mockResolvedValue([
        bill("wo-4", 1, {
          setMenus: {
            ...sourceMenus,
            dishes: sourceMenus.dishes.map((dish) => ({ ...dish, movable: false })),
          },
        }),
        bill("bill-1", 2, { setMenus: targetMenus }),
      ]),
    });
    await move.pick("sent-sirloin");
    await move.chooseBill("bill-1");

    await vi.waitFor(() =>
      expect(move.root.querySelector("[data-move-dishes-confirm]")).not.toHaveAttribute("disabled"),
    );
    expect(move.preview()).not.toContain("Sirloin");
    expect(move.preview()).not.toContain(money("0.00"));
    expect(move.preview()).not.toContain(money("5.00"));
    expect(api.moveDishes).not.toHaveBeenCalled();

    await move.confirm();
    await vi.waitFor(() =>
      expect(api.moveDishes).toHaveBeenCalledWith(
        "wo-4",
        ["sent-sirloin"],
        "bill-1",
        expect.any(Object),
      ),
    );
  });

  it("moves a loose set-menu dish to a new bill with no place for it", async () => {
    const move = await openSetMenuMove();
    await move.pick("sent-sirloin");
    await move.chooseBill("new");

    expect(move.preview()).not.toContain("Sirloin can only move together with its set menu");
    expect(move.root.querySelector("[data-move-dishes-confirm]")).not.toHaveAttribute("disabled");
    await move.confirm();
    await vi.waitFor(() =>
      expect(api.moveDishes).toHaveBeenCalledWith(
        "wo-4",
        ["sent-sirloin"],
        null,
        expect.any(Object),
      ),
    );
  });

  it("separates identical dishes with different menu places in the move picker, and not in the list of the bill's dishes", async () => {
    const extraDish = { ...SIRLOIN_LINE, id: "other-sirloin", lineNo: 4 };
    const extraMenu = { ...MENU_LINE, id: "daily-2", lineNo: 3 };
    const move = await openSetMenuMove({
      getPartyBills: vi.fn().mockResolvedValue([
        bill("wo-4", 1, {
          setMenus: {
            ...sourceMenus,
            setMenus: setMenuBill.setMenus.slice(0, 2),
            dishes: [
              ...sourceMenus.dishes,
              { ...sourceMenus.dishes[0]!, lineId: extraDish.id, setMenuLineId: extraMenu.id },
            ],
          },
        }),
        bill("bill-1", 2, { setMenus: targetMenus }),
      ]),
      getTabLines: vi.fn().mockResolvedValue({
        lines: [MENU_LINE, SIRLOIN_LINE, extraMenu, extraDish],
        revision: 0,
      }),
    });
    const picker = move.root.querySelector<TillPortionPicker>("till-portion-picker")!;
    await picker.updateComplete;
    expect(picker.shadowRoot!.querySelectorAll('[data-pick-row$="sirloin"]')).toHaveLength(2);
    expect(
      [...picker.shadowRoot!.querySelectorAll('[data-pick-row^="daily-"] .extra')].map(
        (detail) => detail.textContent,
      ),
    ).toEqual(["With Sirloin · 1 on the bill", "With Sirloin · 1 on the bill"]);

    move.order.currentOrders = null;
    await move.order.updateComplete;

    const fallback = move.root.querySelector("[data-sent-fallback]")!;
    expect(fallback.querySelectorAll('[data-sent-fallback-line$="sirloin"]')).toHaveLength(1);
    expect(
      fallback.querySelector('[data-sent-fallback-line="sent-sirloin"]')?.textContent,
    ).toContain("Sirloin\u00a0×\u00a02");
  });

  it("lets staff move a stopped dish with its charge on its own", async () => {
    const move = await openSetMenuMove({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          bill("wo-4", 1, { setMenus: sourceMenus }),
          bill("bill-1", 2, { setMenus: targetMenus }),
        ]),
      getTabLines: vi.fn().mockResolvedValue({
        lines: [MENU_LINE, { ...SIRLOIN_LINE, cancelledQuantity: "1.000" }],
        revision: 0,
      }),
    });
    await move.pick("sent-sirloin");
    await move.chooseBill("bill-1");
    await vi.waitFor(() =>
      expect(move.root.querySelector("[data-move-dishes-confirm]")).not.toHaveAttribute("disabled"),
    );
    await move.confirm();

    await vi.waitFor(() =>
      expect(api.moveDishes).toHaveBeenCalledWith(
        "wo-4",
        ["sent-sirloin"],
        "bill-1",
        expect.any(Object),
      ),
    );
  });

  it("says what failed when the server refuses a move after the preview", async () => {
    const move = await openSetMenuMove({
      moveDishes: vi.fn().mockRejectedValue({
        code: "set_menu.moves_with_set_menu",
        dishName: "Sirloin",
        status: 409,
      }),
    });
    await move.pick("sent-sirloin");
    await move.chooseBill("bill-1");
    await vi.waitFor(() =>
      expect(move.root.querySelector("[data-move-dishes-confirm]")).not.toHaveAttribute("disabled"),
    );
    await move.confirm();

    await vi.waitFor(() =>
      expect(bannerText(move.el)).toBe("Sirloin can only move together with its set menu."),
    );
  });
});

describe("A803 move dishes app:", () => {
  it("Move to a new bill sends the picked ids with the two revisions and the source's editor, then shows the new bill", async () => {
    const getPartyBills = vi
      .fn()
      .mockResolvedValueOnce(twoBills())
      .mockResolvedValue([...twoBills(), bill("wo-new", 3)]);
    const { el, order } = await open({
      getPartyBills,
      moveDishes: vi.fn().mockResolvedValue({ billId: "wo-new" }),
    });

    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await flush(el, 6);

    expect(api.moveDishes).toHaveBeenCalledTimes(1);
    expect(api.moveDishes).toHaveBeenCalledWith("wo-4", ["line-1"], null, {
      expectedPartyRevision: 3,
      partyId: "v1",
      expectedEdits: [sourceEdit],
    });
    expect(tableOrder(el)!.orderId).toBe("wo-new");
    expect(bannerText(el)).toBe("");
  });

  it("Move to Bill 2 sends both editors in bill-id order and stays on Bill 1", async () => {
    const { el, order } = await open();
    const lineReads = api.getTabLines.mock.calls.length;

    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
    await flush(el, 6);

    expect(api.moveDishes).toHaveBeenCalledWith("wo-4", ["line-1"], "bill-1", {
      expectedPartyRevision: 3,
      partyId: "v1",
      expectedEdits: [
        { billId: "bill-1", editorVersion: 0, draftId: null, draftRevision: null },
        sourceEdit,
      ],
    });
    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(api.getTabLines.mock.calls.length).toBeGreaterThan(lineReads);
  });

  it("sends nothing for an empty choice", async () => {
    const { el, order } = await open();

    emit(order, "move-dishes", { lineIds: [], toBillId: "bill-1" });
    await flush(el);

    expect(api.moveDishes).not.toHaveBeenCalled();
    expect(bannerText(el)).toBe("");
  });

  it.each([
    [390, "stacked, Cancelar above", expectActionsStacked],
    [1024, "side by side", expectActionsSideBySide],
  ] as const)(
    "at %i px the different-people question's buttons are %s, with 16 px labels, in Spanish",
    async (width, _look, expectActions) => {
      onTestFinished(resetPage);
      onTestFinished(() => setLocale("en"));
      await usePhoneFont();
      const { el, order } = await open({
        getTill: vi
          .fn()
          .mockResolvedValue({ ...till(drillFormFactor), simplifiedInvoiceLimit: "3000.00" }),
        getPartyBills: vi
          .fn()
          .mockResolvedValue([
            bill("wo-4", 1, { total: "3500.00", outstanding: "3500.00" }),
            bill("bill-1", 2),
          ]),
      });
      emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: null });
      await flush(el);
      setLocale("es");
      await pageAt(width, 844);
      const row = el.shadowRoot!.querySelector("[data-confirm-different-people] wt-form-actions")!;
      expect(row).not.toBeNull();
      await vi.waitFor(
        () =>
          expectActions(row, [es["action.cancel"], es["table.confirm_different_people_action"]]),
        5_000,
      );
      for (const button of row.querySelectorAll("wt-button")) {
        expect(getComputedStyle(button.shadowRoot!.querySelector("button")!).fontSize).toBe("16px");
      }
    },
  );

  it.each([
    { to: "a new bill", toBillId: null },
    { to: "Bill 2", toBillId: "bill-1" },
  ])(
    "over the simplified-invoice limit, a move to $to asks the question first: No sends nothing and Yes sends once",
    async ({ toBillId }) => {
      const { el, order } = await open({
        getTill: vi
          .fn()
          .mockResolvedValue({ ...till(drillFormFactor), simplifiedInvoiceLimit: "3000.00" }),
        getPartyBills: vi
          .fn()
          .mockResolvedValue([
            bill("wo-4", 1, { total: "3500.00", outstanding: "3500.00" }),
            bill("bill-1", 2),
          ]),
      });

      emit(order, "move-dishes", { lineIds: ["line-1"], toBillId });
      await flush(el);

      const dialog = el.shadowRoot!.querySelector<HTMLElement>("[data-confirm-different-people]");
      expect(dialog?.textContent).toContain(differentPeopleText("3000.00"));
      expect(api.moveDishes).not.toHaveBeenCalled();
      dialog!.querySelector<HTMLElement>("[data-cancel]")!.click();
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-confirm-different-people]")).toBeNull();
      expect(api.moveDishes).not.toHaveBeenCalled();

      emit(tableOrder(el)!, "move-dishes", { lineIds: ["line-1"], toBillId });
      await flush(el);
      el.shadowRoot!.querySelector<HTMLElement>(
        "[data-confirm-different-people] [data-confirm]",
      )!.click();
      await flush(el);
      expect(api.moveDishes).toHaveBeenCalledTimes(1);
      expect(api.moveDishes).toHaveBeenCalledWith("wo-4", ["line-1"], toBillId, expect.any(Object));
    },
  );

  it.each(["received", "lost"])(
    "Done returns to the source after paying the destination, reply %s",
    async (reply) => {
      const invoice = invoiceOf("3.00");
      const others = [
        bill("bill-2", 2, { outstanding: "3.00" }),
        bill("wo-4", 3, { outstanding: "3.00" }),
      ];
      const { el, order } = await open({
        getPartyBills: vi.fn().mockResolvedValue([bill("bill-1", 1), ...others]),
        getBillBalance: vi.fn(async (id: string) =>
          id === "bill-1"
            ? balance({
                workingOrderId: id,
                status: "settled",
                outstanding: "0.00",
                received: "3.00",
              })
            : balance({ workingOrderId: id }),
        ),
        getFiledTicket: vi.fn().mockResolvedValue(invoice),
        printReceipt: vi.fn().mockResolvedValue(undefined),
        getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
        moveDishes: vi.fn(async () => {
          api.getPartyBills.mockResolvedValue([
            bill("bill-1", 1, { status: "settled", total: "3.00" }),
            ...others,
          ]);
          if (reply === "lost") throw new TypeError("Failed to fetch");
          return { billId: "bill-1", destinationInvoice: invoice };
        }),
      });
      expect(order.orderId).toBe("wo-4");
      emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
      await flush(el, 6);
      const dialog = el.shadowRoot!.querySelector("till-settlement-document-dialog")!;
      expect(dialog.result.invoiceNumber).toBe(invoice.invoiceNumber);
      dialog.shadowRoot!.querySelector<HTMLElement>("[data-settlement-done]")!.click();
      await flush(el, 6);
      expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBeNull();
      expect(tableOrder(el)!.orderId).toBe("wo-4");
    },
  );

  it("names the booking's payment when a move would leave a reopened bill below it", async () => {
    const refused = { code: "advance.exceeds_bill", advances: "10.00", mealTotal: "5.00" };
    const { el, order } = await open({ moveDishes: vi.fn().mockRejectedValue(refused) });
    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await expect
      .poll(() => bannerText(el))
      .toBe("The booking's payment (€10.00) is more than this bill would come to (€5.00).");
  });

  it("says a payment has its own receipt when a move would leave the bill below it", async () => {
    const refused = { code: "bill.below_advances", advances: "10.00", mealTotal: "2.00" };
    const { el, order } = await open({ moveDishes: vi.fn().mockRejectedValue(refused) });
    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await expect
      .poll(() => bannerText(el))
      .toBe(
        "Part of this bill was paid with its own receipt or invoice (€10.00), so it cannot come to less than that.",
      );
    expect(tableOrder(el)!.orderId).toBe("wo-4");
  });

  it("bill.received_exceeds_total shows the approved sentence with Refund {amount}", async () => {
    const { el, order } = await open({
      moveDishes: vi.fn().mockRejectedValue({
        code: "bill.received_exceeds_total",
        status: 409,
        workingOrderId: "wo-4",
        excess: "2.00",
      }),
    });

    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await flush(el, 6);

    expect(bannerText(el)).toContain(
      t("bill.received_exceeds_total_excess").replaceAll("{amount}", money("2.00")),
    );
    const refund = banner(el)!.querySelector<HTMLElement>("[data-refund-excess]")!;
    expect(refund.textContent!.trim()).toBe(
      t("bill.refund_excess").replace("{amount}", money("2.00")),
    );
    expect(tableOrder(el)!.orderId).toBe("wo-4");
  });

  it("bill.received_exceeds_total naming the bill moved to names it, and Refund switches to it and offers its payment", async () => {
    const paidBalance = (workingOrderId: string): BillBalance =>
      balance({
        workingOrderId,
        total: "20.00",
        received: "20.00",
        outstanding: "0.00",
        payments: [
          {
            id: `pay-${workingOrderId}`,
            submissionId: `sub-${workingOrderId}`,
            kind: "contribution",
            shareOf: null,
            method: "cash",
            entry: null,
            applied: "20.00",
            tip: "0.00",
            tendered: "20.00",
            change: "0.00",
            state: "received",
            createdAt: "2026-09-30T20:00:00.000Z",
            receivedAt: "2026-09-30T20:00:00.000Z",
            refunds: [],
          },
        ],
      });
    const { el, order } = await open({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([bill("wo-4", 1), bill("bill-1", 2, { hasPayments: true })]),
      getBillBalance: vi.fn(async (id: string) => paidBalance(id)),
      moveDishes: vi.fn().mockRejectedValue({
        code: "bill.received_exceeds_total",
        status: 409,
        workingOrderId: "bill-1",
        excess: "2.00",
      }),
    });

    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
    await flush(el, 6);

    expect(bannerText(el)).toContain(
      t("table.refused_on_bill")
        .replace("{bill}", "Bill 2")
        .replace(
          "{message}",
          t("bill.received_exceeds_total_excess").replaceAll("{amount}", money("2.00")),
        ),
    );
    expect(tableOrder(el)!.orderId).toBe("wo-4");
    banner(el)!.querySelector<HTMLElement>("[data-refund-excess]")!.click();
    await flush(el, 6);

    await expect.poll(() => tableOrder(el)!.orderId).toBe("bill-1");
    const dialog = await vi.waitUntil(() =>
      el.shadowRoot!.querySelector<HTMLElement & { payment: { id: string } }>(
        "till-bill-refund-dialog",
      ),
    );
    expect(dialog.payment.id).toBe("pay-bill-1");
  });

  it("bill.received_exceeds_total naming a bill this party does not list says the refusal's own words, with nothing to refund", async () => {
    const { el, order } = await open({
      getPartyBills: vi.fn().mockResolvedValue([bill("wo-4", 1)]),
      moveDishes: vi.fn().mockRejectedValue({
        code: "bill.received_exceeds_total",
        status: 409,
        workingOrderId: "bill-9",
        excess: "2.00",
      }),
    });

    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await flush(el, 6);

    expect(bannerText(el)).toContain(codeMessage("bill.received_exceeds_total"));
    expect(bannerText(el)).not.toContain(
      t("bill.received_exceeds_total_excess").replaceAll("{amount}", money("2.00")),
    );
    expect(banner(el)!.querySelector("[data-refund-excess]")).toBeNull();
  });

  it("Refund for the bill moved to, once that bill has left the party, says so without Split's advice", async () => {
    const { el, order } = await open({
      getPartyBills: vi
        .fn()
        .mockResolvedValue([bill("wo-4", 1), bill("bill-1", 2, { hasPayments: true })]),
      moveDishes: vi.fn().mockRejectedValue({
        code: "bill.received_exceeds_total",
        status: 409,
        workingOrderId: "bill-1",
        excess: "2.00",
      }),
    });
    const reads = api.getPartyBills.mock.calls.length;
    api.getPartyBills.mockResolvedValue([bill("wo-4", 1)]);

    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
    await flush(el, 6);
    expect(api.getPartyBills.mock.calls.length).toBeGreaterThan(reads);
    banner(el)!.querySelector<HTMLElement>("[data-refund-excess]")!.click();
    await flush(el, 6);

    expect(bannerText(el)).toContain(t("bill.refund_excess_bill_gone").replace("{bill}", "Bill 2"));
    expect(bannerText(el)).not.toContain(t("table.split_bill_gone").replace("{bill}", "Bill 2"));
    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(el.shadowRoot!.querySelector("till-bill-refund-dialog")).toBeNull();
  });

  it("opening Move dishes waits for its balance and disables a dish the money taken on another till keeps on the bill", async () => {
    const { el, order } = await open({
      getPartyBills: vi.fn().mockResolvedValue(twoBills()),
      getBillBalance: vi.fn().mockResolvedValue(balance()),
    });
    const menu = order.shadowRoot!.querySelector<HTMLElement>("[data-table-menu]")!;
    await openTableMenu(order);
    await flush(el);
    api.getPartyBills.mockResolvedValue(partPaid());
    const read = heldRead<BillBalance>();
    api.getBillBalance.mockImplementationOnce(read.call);
    const bills = api.getPartyBills.mock.calls.length;
    const balances = api.getBillBalance.mock.calls.length;
    await userEvent.click(menu.querySelector<HTMLElement>('[data-action="move-dishes"]')!);
    await flush(el);
    expect(order.shadowRoot!.querySelector("[data-move-dishes]")).toBeNull();
    expect(api.getPartyBills.mock.calls.length).toBe(bills + 1);
    expect(api.getBillBalance.mock.calls.length).toBe(balances + 1);
    read.settle(
      balance({
        received: "3.00",
        outstanding: "0.00",
      }),
    );
    await flush(el, 6);
    const picker = order.shadowRoot!.querySelector<TillPortionPicker>("till-portion-picker")!;
    await picker.updateComplete;
    expect(quantityButton(picker.shadowRoot!.querySelector('[data-pick="line-1"]')!).disabled).toBe(
      true,
    );
    expect(picker.rows[0]!.blocked).toEqual({ reason: "floor", kept: "3.00" });
    expect(api.moveDishes).not.toHaveBeenCalled();
  });

  it("opens Move dishes while this till's earlier move is still waiting for its reply", async () => {
    const moving = heldMove();
    const { el, order } = await open({ moveDishes: moving.call });
    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
    await flush(el);
    expect(moving.call).toHaveBeenCalledOnce();
    try {
      const menu = order.shadowRoot!.querySelector<HTMLElement>("[data-table-menu]")!;
      await openTableMenu(order);
      await userEvent.click(menu.querySelector<HTMLElement>('[data-action="move-dishes"]')!);
      await flush(el, 6);
      expect(order.shadowRoot!.querySelector("[data-move-dishes]")).not.toBeNull();
      expect(api.moveDishes).toHaveBeenCalledOnce();
    } finally {
      moving.refuse({ code: "bill.received_exceeds_total", status: 409 });
      await flush(el, 6);
    }
  });

  it("reads once more when a newer bills read overtakes the Move dishes opening", async () => {
    const { el, order } = await open({
      getPartyBills: vi.fn().mockResolvedValue(partPaid()),
      getBillBalance: vi.fn().mockResolvedValue(balance()),
    });
    const menu = order.shadowRoot!.querySelector<HTMLElement>("[data-table-menu]")!;
    await openTableMenu(order);
    await flush(el);
    const read = heldRead<PartyBill[]>();
    api.getPartyBills.mockImplementationOnce(read.call);
    const bills = api.getPartyBills.mock.calls.length;
    await userEvent.click(menu.querySelector<HTMLElement>('[data-action="move-dishes"]')!);
    await flush(el);
    expect(order.shadowRoot!.querySelector("[data-move-dishes]")).toBeNull();
    api.getBillBalance.mockResolvedValue(
      balance({
        received: "3.00",
        outstanding: "0.00",
      }),
    );
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => api.getPartyBills.mock.calls.length).toBe(bills + 2);
    await flush(el);
    read.settle(partPaid());
    await flush(el, 6);
    expect(api.getPartyBills.mock.calls.length).toBe(bills + 3);
    const picker = order.shadowRoot!.querySelector<TillPortionPicker>("till-portion-picker")!;
    expect(picker).not.toBeNull();
    await picker.updateComplete;
    expect(quantityButton(picker.shadowRoot!.querySelector('[data-pick="line-1"]')!).disabled).toBe(
      true,
    );
    expect(picker.rows[0]!.blocked).toEqual({ reason: "floor", kept: "3.00" });
    expect(api.moveDishes).not.toHaveBeenCalled();
  });

  it.each(["bills", "balance"])(
    "a failed opening %s read leaves Move dishes closed and lets the waiter retry",
    async (read) => {
      const { el, order } = await open({
        getPartyBills: vi.fn().mockResolvedValue(partPaid()),
        getBillBalance: vi.fn().mockResolvedValue(balance()),
      });
      const menu = order.shadowRoot!.querySelector<HTMLElement>("[data-table-menu]")!;
      await openTableMenu(order);
      await flush(el);
      (read === "bills" ? api.getPartyBills : api.getBillBalance).mockRejectedValueOnce(
        new TypeError("offline"),
      );
      await userEvent.click(menu.querySelector<HTMLElement>('[data-action="move-dishes"]')!);
      await flush(el, 6);
      expect(order.shadowRoot!.querySelector("[data-move-dishes]")).toBeNull();
      expect(bannerText(el)).toContain(t("table.reread_failed"));
      await openTableMenu(order);
      expect(menu.querySelector('[data-action="move-dishes"]')).not.toBeNull();
      await userEvent.click(menu.querySelector<HTMLElement>('[data-action="move-dishes"]')!);
      await flush(el, 6);
      expect(order.shadowRoot!.querySelector("[data-move-dishes]")).not.toBeNull();
      expect(bannerText(el)).not.toContain(t("table.reread_failed"));
      expect(api.moveDishes).not.toHaveBeenCalled();
    },
  );

  it("bill.received_exceeds_total shows its sentence and reads the party's bills and the bill's balance again, not its lines", async () => {
    const { el, order } = await open({
      // Both bills still owe, so Still to pay shows.
      getPartyBills: vi
        .fn()
        .mockResolvedValue(
          partPaid().map((each) => ({ ...each, total: "0.50", outstanding: "0.50" })),
        ),
      moveDishes: vi.fn().mockRejectedValue({ code: "bill.received_exceeds_total", status: 409 }),
    });
    const bills = api.getPartyBills.mock.calls.length;
    const balances = api.getBillBalance.mock.calls.length;
    const lineReads = api.getTabLines.mock.calls.length;
    api.getTablesState.mockResolvedValue([
      table("t4", "4", { ...seated, outstanding: "1.00" }),
      table7,
    ]);

    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
    await flush(el, 6);

    expect(bannerText(el)).toContain(codeMessage("bill.received_exceeds_total"));
    expect(api.getPartyBills.mock.calls.length).toBe(bills + 1);
    expect(api.getBillBalance.mock.calls.length).toBeGreaterThan(balances);
    expect(api.getTabLines.mock.calls.length).toBe(lineReads);
    expect(order.shadowRoot!.querySelector("[data-party-outstanding]")!.textContent).toContain(
      money("1.00"),
    );
  });

  it("party.out_of_date reloads the order and says what changed", async () => {
    const getTablesState = vi
      .fn()
      .mockResolvedValueOnce([table("t4", "4", seated), table7])
      .mockResolvedValue([
        table("t4", "4", party({ billCount: 2, revision: 4, tableIds: ["t4", "t7"] })),
        table7,
      ]);
    const { el, order } = await open({
      getTablesState,
      moveDishes: vi
        .fn()
        .mockRejectedValue({ code: "party.out_of_date", partyId: "v1", revision: 4 }),
    });
    const floorReads = getTablesState.mock.calls.length;

    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
    await flush(el, 6);

    expect(getTablesState.mock.calls.length).toBeGreaterThan(floorReads);
    expect(bannerText(el)).toContain(t("party.changed").replace("{table}", "4"));
    expect(bannerText(el)).not.toContain(t("table.error"));
  });

  it.each(["draft.taken_over", "draft.out_of_date"])(
    "%s shows its own words and reads the bill's drafts again",
    async (code) => {
      const { el, order } = await open({
        moveDishes: vi.fn().mockRejectedValue({ code, status: 409 }),
      });
      const draftReads = api.listDrafts.mock.calls.length;

      emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
      await flush(el, 6);

      expect(bannerText(el)).toContain(codeMessage(code));
      expect(bannerText(el)).not.toContain(t("table.error"));
      expect(api.listDrafts.mock.calls.length).toBeGreaterThan(draftReads);
    },
  );

  it.each(["fiscal.taxpayer_domicile_missing", "advance.correction_open"])(
    "a join explains %s",
    async (code) => {
      const { el, order } = await open({
        mergeBills: vi.fn().mockRejectedValue({ code, status: 409 }),
      });
      emit(order, "merge-bills", { fromBillId: "bill-1" });
      await flush(el, 6);
      expect(bannerText(el)).toBe(codeMessage(code));
    },
  );

  describe("refused for the destination's state", () => {
    const onDestination = () => [bill("wo-4", 1), bill("bill-1", 2, { hasPayments: true })];

    const billRefusals = [
      "order.payment_in_flight",
      "bill.refund_in_progress",
      "bill.presented",
      "bill.paid",
    ];
    it.each([...billRefusals, "adjustment.no_longer_applies"])(
      "%s naming the destination names that bill before its words",
      async (code) => {
        const { el, order } = await open({
          getPartyBills: vi.fn().mockResolvedValue(onDestination()),
          moveDishes: vi.fn().mockRejectedValue({ code, status: 409, workingOrderId: "bill-1" }),
        });

        emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
        await flush(el, 6);

        expect(bannerText(el)).toBe(`Bill 2: ${codeMessage(code)}`);
      },
    );

    it("a destination named like a placeholder is printed as it is", async () => {
      const { el, order } = await open({
        getPartyBills: vi
          .fn()
          .mockResolvedValue([
            bill("wo-4", 1),
            bill("bill-1", 2, { hasPayments: true, billName: "{message}" }),
          ]),
        moveDishes: vi.fn().mockRejectedValue({
          code: "order.payment_in_flight",
          status: 409,
          workingOrderId: "bill-1",
        }),
      });

      emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
      await flush(el, 6);

      expect(bannerText(el)).toBe(`Bill 2 · {message}: ${codeMessage("order.payment_in_flight")}`);
    });

    it("in Spanish the destination is named the same way", async () => {
      const { el, order } = await open({
        getPartyBills: vi.fn().mockResolvedValue(onDestination()),
        moveDishes: vi.fn().mockRejectedValue({
          code: "order.payment_in_flight",
          status: 409,
          workingOrderId: "bill-1",
        }),
      });
      setLocale("es");

      emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
      await flush(el, 6);

      expect(bannerText(el)).toBe(`Cuenta 2: ${codeMessage("order.payment_in_flight")}`);
      expect(bannerText(el)).toContain("Este pedido ya tiene un cobro con tarjeta en curso.");
    });

    const threeBills = () => [...onDestination(), bill("bill-3", 3)];
    const inFlight = (workingOrderId: string) => ({
      code: "order.payment_in_flight",
      status: 409,
      workingOrderId,
    });
    const send = {
      move: (order: HTMLElement) =>
        emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" }),
      merge: (order: HTMLElement) => emit(order, "merge-bills", { fromBillId: "bill-1" }),
      close: (order: HTMLElement) => emit(order, "close-bill", { workingOrderId: "wo-4" }),
    };
    const write = { move: "moveDishes", merge: "mergeBills", close: "closeBill" } as const;

    it.each([
      ["move", "bill-3", "Bill 3: "],
      ["merge", "bill-3", "Bill 3: "],
      ["close", "bill-3", "Bill 3: "],
      ["move", "at-another-table", "Another bill: "],
      ["merge", "at-another-table", "Another bill: "],
      ["close", "at-another-table", "Another bill: "],
      ["merge", "wo-4", ""],
      ["close", "wo-4", ""],
    ] as const)("%s refused for bill %s says %j before its words", async (verb, billId, named) => {
      const { el, order } = await open({
        getPartyBills: vi.fn().mockResolvedValue(threeBills()),
        [write[verb]]: vi.fn().mockRejectedValue(inFlight(billId)),
      });

      send[verb](order);
      await flush(el, 6);

      expect(bannerText(el)).toBe(`${named}${codeMessage("order.payment_in_flight")}`);
    });

    it.each(billRefusals)(
      "%s naming the bill on screen keeps its words as they are",
      async (code) => {
        const { el, order } = await open({
          moveDishes: vi.fn().mockRejectedValue({ code, status: 409, workingOrderId: "wo-4" }),
        });

        emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
        await flush(el, 6);

        expect(bannerText(el)).toBe(codeMessage(code));
      },
    );
  });

  it.each(["draft.taken_over", "draft.out_of_date"])(
    "Merge bills refused %s shows the words Move dishes shows for it",
    async (code) => {
      const { el, order } = await open({
        mergeBills: vi.fn().mockRejectedValue({ code, status: 409 }),
      });
      const draftReads = api.listDrafts.mock.calls.length;

      emit(order, "merge-bills", { fromBillId: "bill-1" });
      await flush(el, 6);

      expect(api.mergeBills).toHaveBeenCalledTimes(1);
      expect(bannerText(el)).toContain(codeMessage(code));
      expect(bannerText(el)).not.toContain(t("table.error"));
      expect(api.listDrafts.mock.calls.length).toBeGreaterThan(draftReads);
    },
  );

  it("service_zone.mode_incompatible says the two bills are served differently", async () => {
    const { el, order } = await open({
      moveDishes: vi.fn().mockRejectedValue({ code: "service_zone.mode_incompatible" }),
    });

    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
    await flush(el, 6);

    expect(bannerText(el)).toContain(t("table.bills_served_differently"));
  });

  it.each([
    ["department.operation_description_required", 400],
    ["sale.department_missing", 400],
    ["fiscal.chain_handed_over", 409],
  ])(
    "%s, from issuing the part-paid bill, shows that code's own sentence",
    async (code, status) => {
      const { el, order } = await open({
        getPartyBills: vi.fn().mockResolvedValue(partPaid()),
        moveDishes: vi.fn().mockRejectedValue({ code, status }),
      });

      emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
      await flush(el, 6);

      expect(bannerText(el)).toContain(codeMessage(code));
      expect(bannerText(el)).not.toContain(t("table.error"));
    },
  );

  it("restores the dish and destination after taking over a bill and waits for another Move", async () => {
    server.bills.add("bill-1");
    server.drafts.push({
      id: "held-draft",
      partyId: "v1",
      billId: "bill-1",
      ownerId: "luis",
      ownerName: "Luis",
      revision: 2,
      takenOverFrom: null,
      lines: [
        {
          id: "unsent-dish",
          menuItemId: "offer-cana",
          menuVersionId: null,
          variantId: null,
          sourceLineId: null,
          source: null,
          options: [],
          extras: [],
          note: null,
          quantity: "1",
          courseId: null,
          noMerge: false,
          slot: 0,
          joinGroupId: null,
          afterGroupId: null,
          unavailable: false,
        },
      ],
    });
    const conflict = server.edit("bill-1");
    const moveDishes = vi
      .fn()
      .mockRejectedValueOnce({
        code: "draft.taken_over",
        status: 409,
        billId: conflict.billId,
        draftId: conflict.draftId,
        ownerId: conflict.editorId,
        ownerName: conflict.editorName,
        edit: conflict,
        conflicts: [conflict],
      })
      .mockResolvedValue({ billId: "bill-1" });
    const { el, order } = await open({ moveDishes });
    const root = order.shadowRoot!;
    const menu = () => root.querySelector<HTMLElement>("[data-table-menu]")!;
    const picker = () => root.querySelector<TillPortionPicker>("till-portion-picker");
    const move = () => root.querySelector<HTMLElement>("[data-move-dishes-confirm]")!;
    await openTableMenu(order);
    await userEvent.click(menu().querySelector<HTMLElement>('[data-action="move-dishes"]')!);
    await vi.waitFor(() => expect(picker()).not.toBeNull());
    await userEvent.click(
      quantityButton(picker()!.shadowRoot!.querySelector('[data-pick="line-1"]')!),
    );
    await userEvent.click(root.querySelector<HTMLElement>('[data-move-dishes-to="bill-1"]')!);
    await userEvent.click(move());

    const dialog = () => el.shadowRoot!.querySelector("till-bill-edit-conflicts-dialog");
    await vi.waitFor(() => expect(dialog()).not.toBeNull());
    const controls = dialog()!.shadowRoot!;
    expect(controls.textContent).toContain("Luis");
    await userEvent.click(controls.querySelector<HTMLElement>('[data-split-take-over="bill-1"]')!);
    await userEvent.click(controls.querySelector<HTMLElement>("[data-confirm-take-over]")!);
    const review = () => controls.querySelector<HTMLElement>("[data-finish-conflicts]");
    await vi.waitFor(() => expect(review()).not.toBeNull());
    await userEvent.click(review()!);

    await vi.waitFor(() => expect(picker()?.picks).toEqual(new Set(["line-1"])));
    expect(
      root
        .querySelector('[data-move-dishes-to="bill-1"]')
        ?.shadowRoot?.querySelector("button")
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
    expect(moveDishes).toHaveBeenCalledTimes(1);
    await userEvent.click(move());
    await vi.waitFor(() => expect(moveDishes).toHaveBeenCalledTimes(2));
    expect(moveDishes.mock.calls[1]).toEqual([
      "wo-4",
      ["line-1"],
      "bill-1",
      expect.objectContaining({
        expectedEdits: [
          expect.objectContaining({ billId: "bill-1", editorVersion: conflict.editorVersion + 1 }),
          sourceEdit,
        ],
      }),
    ]);
  });

  describe("dt-e 2: a move refused because a discount no longer applies", () => {
    const held: PendingDiscountView = {
      id: "d-50",
      lines: [],
      target: { kind: "bill" },
      action: "discount_percent",
      percentBp: 5000,
      amount: null,
      takes: "1.50",
      holds: "cut_down",
      origin: "given",
      reasonName: "Regular",
    };
    const refusal = {
      code: "adjustment.no_longer_applies",
      status: 409,
      workingOrderId: "wo-4",
      discounts: [
        {
          discountId: "d-50",
          why: "cut_down",
          on: { kind: "bill", targetName: null },
          action: "discount_percent",
          percentBp: 5000,
          amount: null,
        },
      ],
    };

    async function refusedMove() {
      let removed = false;
      const moveDishes = vi
        .fn()
        .mockRejectedValueOnce(refusal)
        .mockResolvedValue({ billId: "bill-1" });
      const getPartyBills = vi.fn(async () => [
        bill("wo-4", 1, { discounts: removed ? [] : [held] }),
        bill("bill-1", 2),
      ]);
      const removeDiscount = vi.fn(async () => {
        removed = true;
        return { revision: 1, party: { id: "v1", revision: 4 } };
      });
      const { el, order } = await open({ moveDishes, getPartyBills, removeDiscount });
      const root = order.shadowRoot!;
      const menu = () => root.querySelector<HTMLElement>("[data-table-menu]")!;
      const picker = () => root.querySelector<TillPortionPicker>("till-portion-picker");
      await openTableMenu(order);
      await userEvent.click(menu().querySelector<HTMLElement>('[data-action="move-dishes"]')!);
      await vi.waitFor(() => expect(picker()).not.toBeNull());
      await userEvent.click(
        quantityButton(picker()!.shadowRoot!.querySelector('[data-pick="line-1"]')!),
      );
      await userEvent.click(root.querySelector<HTMLElement>('[data-move-dishes-to="bill-1"]')!);
      await userEvent.click(root.querySelector<HTMLElement>("[data-move-dishes-confirm]")!);
      const sheet = () => el.shadowRoot!.querySelector("till-discounts-check-dialog");
      await vi.waitFor(() => expect(sheet()).not.toBeNull());
      await sheet()!.updateComplete;
      expect(picker(), "the sheet stands over a closed Move dishes form").toBeNull();
      return {
        el,
        root,
        picker,
        moveDishes,
        removeDiscount,
        sheetButton: (selector: string) =>
          sheet()!.shadowRoot!.querySelector<HTMLElement>(selector)!,
        sheet,
      };
    }

    async function expectFormRestored(move: Awaited<ReturnType<typeof refusedMove>>) {
      await vi.waitFor(() => expect(move.picker()?.picks).toEqual(new Set(["line-1"])));
      expect(
        move.root
          .querySelector('[data-move-dishes-to="bill-1"]')
          ?.shadowRoot?.querySelector("button")
          ?.getAttribute("aria-pressed"),
      ).toBe("true");
      expect(move.moveDishes).toHaveBeenCalledTimes(1);
      await userEvent.click(move.root.querySelector<HTMLElement>("[data-move-dishes-confirm]")!);
      await vi.waitFor(() => expect(move.moveDishes).toHaveBeenCalledTimes(2));
      expect(move.moveDishes.mock.calls[1]!.slice(0, 3)).toEqual(["wo-4", ["line-1"], "bill-1"]);
    }

    it("Back to Move dishes brings the form back with its dish and destination, and Move sends again", async () => {
      const move = await refusedMove();
      expect(move.sheetButton("[data-check-back]").textContent?.trim()).toBe("Back to Move dishes");

      await userEvent.click(move.sheetButton("[data-check-back]"));

      await vi.waitFor(() => expect(move.sheet()).toBeNull());
      await expectFormRestored(move);
    });

    it("Remove it takes the discount off and brings the form back, so Move sends again", async () => {
      const move = await refusedMove();

      await userEvent.click(move.sheetButton("[data-check-remove]"));

      await vi.waitFor(() => expect(move.removeDiscount).toHaveBeenCalledOnce());
      await vi.waitFor(() => expect(move.sheet()).toBeNull());
      await expectFormRestored(move);
    });
  });

  it("a refusal leaves the source bill on screen with the panel closed, and opening Move dishes again starts with nothing picked over the re-read balance", async () => {
    const getBillBalance = vi
      .fn()
      .mockResolvedValueOnce(balance())
      .mockResolvedValueOnce(balance())
      .mockResolvedValue(
        balance({
          received: "3.00",
          outstanding: "0.00",
        }),
      );
    const { el, order } = await open({
      getPartyBills: vi.fn().mockResolvedValue(partPaid()),
      getBillBalance,
      moveDishes: vi.fn().mockRejectedValue({ code: "bill.received_exceeds_total", status: 409 }),
    });
    const menu = () => order.shadowRoot!.querySelector<HTMLElement>("[data-table-menu]")!;
    const picker = () => order.shadowRoot!.querySelector<TillPortionPicker>("till-portion-picker");
    await openTableMenu(order);
    await userEvent.click(menu().querySelector<HTMLElement>('[data-action="move-dishes"]')!);
    await order.updateComplete;
    await picker()!.updateComplete;
    quantityButton(picker()!.shadowRoot!.querySelector('[data-pick="line-1"]')!).click();
    await order.updateComplete;
    order.shadowRoot!.querySelector<HTMLElement>('[data-move-dishes-to="new"]')!.click();
    await order.updateComplete;
    order
      .shadowRoot!.querySelector("[data-move-dishes-confirm]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    await flush(el, 6);

    expect(api.moveDishes).toHaveBeenCalledWith("wo-4", ["line-1"], null, expect.any(Object));
    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(order.shadowRoot!.querySelector("[data-move-dishes]")).toBeNull();

    await openTableMenu(order);
    await userEvent.click(menu().querySelector<HTMLElement>('[data-action="move-dishes"]')!);
    await order.updateComplete;
    await picker()!.updateComplete;
    expect(picker()!.picks).toEqual(new Set());
    expect(picker()!.rows[0]!.blocked).toEqual({ reason: "floor", kept: "3.00" });
  });

  it("a reply after the waiter switched bills does not change the screen", async () => {
    let answer!: (value: { billId: string }) => void;
    const { el, order } = await open({
      getPartyBills: vi.fn().mockResolvedValue([...twoBills(), bill("wo-new", 3)]),
      moveDishes: vi.fn(
        () =>
          new Promise<{ billId: string }>((resolve) => {
            answer = resolve;
          }),
      ),
    });

    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await flush(el);
    emit(tableOrder(el)!, "switch-bill", { workingOrderId: "bill-1" });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("bill-1");

    answer({ billId: "wo-new" });
    await flush(el, 6);

    expect(tableOrder(el)!.orderId).toBe("bill-1");
  });

  it("the request after a refused one carries the re-read revisions", async () => {
    const getTablesState = vi
      .fn()
      .mockResolvedValueOnce([table("t4", "4", seated), table7])
      .mockResolvedValue([table("t4", "4", party({ billCount: 2, revision: 4 })), table7]);
    const moveDishes = vi
      .fn()
      .mockRejectedValueOnce({ code: "party.out_of_date", partyId: "v1", revision: 4 })
      .mockResolvedValue({ billId: "bill-1" });
    const { el, order } = await open({ getTablesState, moveDishes });

    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
    await flush(el, 6);
    emit(tableOrder(el)!, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
    await flush(el, 6);

    expect(moveDishes).toHaveBeenCalledTimes(2);
    expect(moveDishes.mock.calls[0]![3]).toMatchObject({ expectedPartyRevision: 3 });
    expect(moveDishes.mock.calls[1]![3]).toMatchObject({ expectedPartyRevision: 4 });
  });

  it("a successful move after a refused one takes the refusal's words away", async () => {
    const moveDishes = vi
      .fn()
      .mockRejectedValueOnce({ code: "tab.not_open" })
      .mockResolvedValue({ billId: "bill-1" });
    const { el, order } = await open({ moveDishes });

    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
    await flush(el, 6);
    expect(bannerText(el)).toContain(t("table.move_bill_gone"));
    emit(tableOrder(el)!, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
    await flush(el, 6);

    expect(moveDishes).toHaveBeenCalledTimes(2);
    expect(bannerText(el)).toBe("");
  });

  describe("a refusal meaning the screen is out of date", () => {
    const OTHER_DISH: TabLine = { ...DISH, id: "line-2", lineNo: 2, name: "Flan" };
    const gone = (el: TillApp) =>
      tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>("[data-bill-gone]");

    it.each([
      ["en", "A dish you picked is no longer on this bill, so nothing moved."],
      ["es", "Un plato que has elegido ya no está en esta cuenta, así que no se ha movido nada."],
    ] as const)(
      "tab.line_not_found says the dish has left, in %s, and shows the bill's current dishes",
      async (language, sentence) => {
        const getTabLines = vi.fn().mockResolvedValue({ lines: [DISH], revision: 0 });
        const { el, order } = await open({
          getTabLines,
          moveDishes: vi.fn().mockRejectedValue({ code: "tab.line_not_found", status: 400 }),
        });
        setLocale(language);
        getTabLines.mockResolvedValue({ lines: [OTHER_DISH], revision: 1 });
        const lineReads = getTabLines.mock.calls.length;
        const drafts = api.listDrafts.mock.calls.length;

        emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
        await flush(el, 8);

        expect(bannerText(el)).toBe(sentence);
        expect(getTabLines.mock.calls.length).toBe(lineReads + 1);
        expect(tableOrder(el)!.lines.map((line) => line.id)).toEqual(["line-2"]);
        expect(api.listDrafts.mock.calls.length).toBeGreaterThan(drafts);
      },
    );

    it.each([
      ["en", "That bill is no longer open, so nothing moved."],
      ["es", "Esa cuenta ya no está abierta, así que no se ha movido nada."],
    ] as const)(
      "tab.not_open for the destination says so, in %s, and reads the bills and dishes again",
      async (language, sentence) => {
        const getPartyBills = vi.fn().mockResolvedValue(twoBills());
        const getTabLines = vi.fn().mockResolvedValue({ lines: [DISH], revision: 0 });
        const { el, order } = await open({
          getPartyBills,
          getTabLines,
          moveDishes: vi.fn().mockRejectedValue({ code: "tab.not_open", status: 409 }),
        });
        setLocale(language);
        getPartyBills.mockResolvedValue([bill("wo-4", 1)]);
        const lineReads = getTabLines.mock.calls.length;

        emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
        await flush(el, 8);

        expect(bannerText(el)).toBe(sentence);
        expect(getTabLines.mock.calls.length).toBe(lineReads + 1);
        expect(tableOrder(el)!.bills.map((each) => each.workingOrderId)).toEqual(["wo-4"]);
        expect(tableOrder(el)!.orderId).toBe("wo-4");
        expect(gone(el)).toBeNull();
      },
    );

    it.each([
      ["tab.line_not_found", "table.move_dish_gone"],
      ["tab.not_open", "table.move_bill_gone"],
    ] as const)(
      "%s shows its sentence only once the bill on screen has been read again",
      async (code, key) => {
        const getTabLines = vi.fn().mockResolvedValue({ lines: [DISH], revision: 0 });
        const { el, order } = await open({
          getTabLines,
          moveDishes: vi.fn().mockRejectedValue({ code, status: 409 }),
        });
        const read = heldRead<TabLines>();
        getTabLines.mockImplementationOnce(read.call);

        emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
        await vi.waitFor(() => expect(read.call).toHaveBeenCalled());
        await flush(el, 8);

        expect(bannerText(el)).toBe("");
        expect(tableOrder(el)!.lines.map((line) => line.id)).toEqual(["line-1"]);

        read.settle({ lines: [OTHER_DISH], revision: 1, receiptTradingName: null });
        await flush(el, 8);

        expect(bannerText(el)).toBe(t(key));
        expect(tableOrder(el)!.lines.map((line) => line.id)).toEqual(["line-2"]);
      },
    );

    it("a refusal whose dishes cannot be read again still says what happened", async () => {
      const getTabLines = vi.fn().mockResolvedValue({ lines: [DISH], revision: 0 });
      const { el, order } = await open({
        getTabLines,
        moveDishes: vi.fn().mockRejectedValue({ code: "tab.line_not_found", status: 400 }),
      });
      getTabLines.mockRejectedValue(new TypeError("Failed to fetch"));

      emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
      await flush(el, 8);

      expect(bannerText(el)).toBe(t("table.move_dish_gone"));
    });

    it("a refusal says nothing on a bill the waiter chose while the bill was read again", async () => {
      const getTabLines = vi.fn().mockResolvedValue({ lines: [DISH], revision: 0 });
      const { el, order } = await open({
        getTabLines,
        moveDishes: vi.fn().mockRejectedValue({ code: "tab.line_not_found", status: 400 }),
      });
      const read = heldRead<TabLines>();
      getTabLines.mockImplementationOnce(read.call);

      emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
      await vi.waitFor(() => expect(read.call).toHaveBeenCalled());
      emit(tableOrder(el)!, "switch-bill", { workingOrderId: "bill-1" });
      await flush(el, 8);
      read.settle({ lines: [OTHER_DISH], revision: 1, receiptTradingName: null });
      await flush(el, 8);

      expect(tableOrder(el)!.orderId).toBe("bill-1");
      expect(bannerText(el)).toBe("");
    });

    it("a refusal read again after Ana signed out and Sam signed in shows Sam nothing", async () => {
      const getTabLines = vi.fn().mockResolvedValue({ lines: [DISH], revision: 0 });
      const { el, order } = await open({
        getTabLines,
        moveDishes: vi.fn().mockRejectedValue({ code: "tab.line_not_found", status: 400 }),
      });
      const read = heldRead<TabLines>();
      getTabLines.mockImplementationOnce(read.call);

      emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
      await vi.waitFor(() => expect(read.call).toHaveBeenCalled());
      emit(tableOrder(el)!, "logout");
      await flush(el);
      emit(lock(el), "logged-in", { personId: "p2", displayName: "Sam", permissions: [] });
      await flush(el, 6);
      read.settle({ lines: [OTHER_DISH], revision: 1, receiptTradingName: null });
      await flush(el, 8);

      expect(bannerText(el)).toBe("");
    });

    it("the bill on screen merged away moves the screen to the bill left, whose buttons still work", async () => {
      const getPartyBills = vi.fn().mockResolvedValue(twoBills());
      const getTabLines = vi.fn().mockResolvedValue({ lines: [DISH], revision: 0 });
      const moveDishes = vi
        .fn()
        .mockRejectedValueOnce({ code: "tab.not_open", status: 409 })
        .mockResolvedValue({ billId: "wo-new" });
      const { el, order } = await open({ getPartyBills, getTabLines, moveDishes });
      getPartyBills.mockResolvedValue([
        { ...bill("wo-4", 1), billNumber: null, status: "abandoned" },
        bill("bill-1", 2),
      ]);
      getTabLines.mockResolvedValue({
        lines: [{ ...OTHER_DISH, id: "line-3" }],
        revision: 1,
      });

      emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
      await flush(el, 8);

      expect(bannerText(el)).toBe("That bill is no longer open, so nothing moved.");
      expect(gone(el)!.textContent!.trim()).toBe(
        "Bill 1 is no longer at this table. Now showing Bill 2.",
      );
      const shown = tableOrder(el)!;
      expect(shown.orderId).toBe("bill-1");
      expect(shown.lines.map((line) => line.id)).toEqual(["line-3"]);

      const menu = () => shown.shadowRoot!.querySelector<HTMLElement>("[data-table-menu]")!;
      const picker = () =>
        shown.shadowRoot!.querySelector<TillPortionPicker>("till-portion-picker");
      await openTableMenu(shown);
      await userEvent.click(menu().querySelector<HTMLElement>('[data-action="move-dishes"]')!);
      await shown.updateComplete;
      await picker()!.updateComplete;
      quantityButton(picker()!.shadowRoot!.querySelector('[data-pick="line-3"]')!).click();
      await shown.updateComplete;
      shown.shadowRoot!.querySelector<HTMLElement>('[data-move-dishes-to="new"]')!.click();
      await shown.updateComplete;
      shown
        .shadowRoot!.querySelector("[data-move-dishes-confirm]")!
        .dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
      await flush(el, 8);

      expect(moveDishes).toHaveBeenCalledTimes(2);
      expect(moveDishes.mock.calls[1]!.slice(0, 3)).toEqual(["bill-1", ["line-3"], null]);
    });
  });

  it("a successful move to Bill 2 reads the bill's drafts once more", async () => {
    const { el, order } = await open();
    const draftReads = api.listDrafts.mock.calls.length;

    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
    await flush(el, 8);

    expect(api.moveDishes).toHaveBeenCalledOnce();
    expect(api.listDrafts.mock.calls.length).toBe(draftReads + 1);
  });

  it("a refusal answering after the waiter switched bills says nothing on the bill now shown and reads nothing more", async () => {
    const move = heldMove();
    const { el, order } = await open({
      getPartyBills: vi.fn().mockResolvedValue(partPaid()),
      moveDishes: move.call,
    });
    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
    await flush(el);
    emit(tableOrder(el)!, "switch-bill", { workingOrderId: "bill-1" });
    await flush(el, 6);
    expect(tableOrder(el)!.orderId).toBe("bill-1");
    const bills = api.getPartyBills.mock.calls.length;
    const drafts = api.listDrafts.mock.calls.length;

    move.refuse({ code: "bill.received_exceeds_total", status: 409 });
    await flush(el, 6);

    expect(move.call).toHaveBeenCalledOnce();
    expect(tableOrder(el)!.orderId).toBe("bill-1");
    expect(bannerText(el)).toBe("");
    expect(api.getPartyBills.mock.calls.length).toBe(bills);
    expect(api.listDrafts.mock.calls.length).toBe(drafts);
  });

  it("a party.out_of_date refusal answering after Ana signed out and Sam signed in shows Sam nothing and reads no floor", async () => {
    const move = heldMove();
    const { el, order } = await open({ moveDishes: move.call });
    emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: null });
    await flush(el);
    emit(tableOrder(el)!, "logout");
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p2", displayName: "Sam", permissions: [] });
    await flush(el, 6);
    const floorReads = api.getTablesState.mock.calls.length;

    move.refuse({ code: "party.out_of_date", partyId: "v1", revision: 4 });
    await flush(el, 6);

    expect(move.call).toHaveBeenCalledOnce();
    expect(bannerText(el)).toBe("");
    expect(api.getTablesState.mock.calls.length).toBe(floorReads);
  });

  describe("while this till's own Move is out", () => {
    afterEach(() => vi.useRealTimers());

    it.each([
      { sent: "straight away", limit: undefined },
      { sent: "after Yes to the question", limit: "3000.00" },
    ])(
      "the 15-second re-read that comes due reads no bills, when the Move was sent $sent",
      async ({ limit }) => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
        const move = heldMove();
        const { el, order } = await open({
          moveDishes: move.call,
          ...(limit === undefined
            ? {}
            : {
                getTill: vi
                  .fn()
                  .mockResolvedValue({ ...till(drillFormFactor), simplifiedInvoiceLimit: limit }),
                getPartyBills: vi
                  .fn()
                  .mockResolvedValue([
                    bill("wo-4", 1, { total: "3500.00", outstanding: "3500.00" }),
                    bill("bill-1", 2),
                  ]),
              }),
        });
        emit(order, "move-dishes", { lineIds: ["line-1"], toBillId: "bill-1" });
        await flush(el);
        if (limit !== undefined) {
          el.shadowRoot!.querySelector<HTMLElement>(
            "[data-confirm-different-people] [data-confirm]",
          )!.click();
          await flush(el);
        }
        expect(move.call).toHaveBeenCalledOnce();
        const bills = api.getPartyBills.mock.calls.length;
        const drafts = api.listDrafts.mock.calls.length;

        await vi.advanceTimersByTimeAsync(15_000);
        await flush(el);

        expect(api.listDrafts.mock.calls.length).toBeGreaterThan(drafts);
        expect(api.getPartyBills.mock.calls.length).toBe(bills);
        move.settle({ billId: "bill-1" });
        await flush(el, 6);
        expect(api.getPartyBills.mock.calls.length).toBeGreaterThan(bills);
        expect(bannerText(el)).toBe("");
      },
    );
  });
});

describe("a copied bill still awaiting its answer", () => {
  const copiedSheet = (el: TillApp) =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-copied-bill-dialog"]>(
      "till-copied-bill-dialog",
    );
  const unanswered = (workingOrderId: string) => ({
    code: "copied_bill.unanswered",
    status: 409,
    workingOrderId,
  });
  const free7 = table("t7", "7", null);

  it.each([
    { action: "Merge bills", write: "mergeBills", copied: "wo-4", label: "Bill 1" },
    { action: "Merge bills", write: "mergeBills", copied: "bill-1", label: "Bill 2" },
    { action: "Move to a new bill", write: "moveDishes", copied: "wo-4", label: "Bill 1" },
    { action: "Move to Bill 2", write: "moveDishes", copied: "bill-1", label: "Bill 2" },
    { action: "Move to table 7", write: "moveDishes", copied: "wo-4", label: "Bill 1" },
  ] as const)(
    "$action refused for $label asks Has this table paid? of it; Not paid sends nothing more, and pressing again sends once",
    async ({ action, write, copied, label }) => {
      const { el, order } = await open({
        getPartyBills: vi
          .fn()
          .mockResolvedValue([
            bill("wo-4", 1, copied === "wo-4" ? { fromCopy: true, revision: 5 } : {}),
            bill("bill-1", 2, copied === "bill-1" ? { fromCopy: true, revision: 5 } : {}),
          ]),
        [write]: vi
          .fn()
          .mockRejectedValueOnce(unanswered(copied))
          .mockResolvedValue(write === "mergeBills" ? undefined : { billId: "bill-1" }),
        answerCopiedBill: vi.fn().mockResolvedValue({ revision: 6 }),
        getTablesState: vi.fn().mockResolvedValue([table("t4", "4", seated), free7]),
      });
      const send = async () => {
        if (write === "mergeBills") emit(order, "merge-bills", { fromBillId: "bill-1" });
        else if (action !== "Move to table 7")
          emit(order, "move-dishes", {
            lineIds: [DISH.id],
            toBillId: action === "Move to Bill 2" ? "bill-1" : null,
          });
        else {
          const prompt = {};
          const ready = vi.fn();
          emit(tableOrder(el)!, "table-relocation-open", {
            verb: "move-dishes",
            table: free7,
            prompt,
            ready,
          });
          await vi.waitFor(() => expect(ready).toHaveBeenCalledOnce());
          emit(tableOrder(el)!, "move-dishes", {
            lineIds: [DISH.id],
            toBillId: null,
            toTableId: free7.id,
            prompt,
          });
        }
        await flush(el, 6);
      };

      await send();

      await vi.waitFor(() => expect(copiedSheet(el)).not.toBeNull());
      expect(copiedSheet(el)!.bill.label).toBe(label);
      expect(bannerText(el)).not.toContain(codeMessage("copied_bill.unanswered"));
      const asking = copiedSheet(el)!;
      await asking.updateComplete;
      asking.shadowRoot!.querySelector<HTMLElement>("[data-copied-normal]")!.click();
      await flush(el, 8);
      expect(api.answerCopiedBill).toHaveBeenCalledExactlyOnceWith(
        copied,
        expect.objectContaining({ answer: "normal" }),
      );
      expect(copiedSheet(el)).toBeNull();
      expect(api[write]).toHaveBeenCalledOnce();

      await send();
      expect(api[write]).toHaveBeenCalledTimes(2);
      expect(copiedSheet(el)).toBeNull();
    },
  );
});

describe("moving dishes into a bill with a whole-bill percentage", () => {
  const unanswered = {
    code: "bill.original_discounts_choice_required",
    status: 409,
    workingOrderId: "wo-4",
    intoWorkingOrderId: "bill-1",
    percentBp: 1000,
  };
  const question = (el: TillApp) =>
    el.shadowRoot!.querySelector<HTMLElement & { heading: string }>("[data-original-discounts]");
  const buttonTexts = (el: TillApp) =>
    [...question(el)!.querySelectorAll<HTMLElement>("wt-button")].map((b) => b.textContent!.trim());
  const answerButton = (el: TillApp, answer: "keep" | "discard") =>
    question(el)!.querySelector<HTMLElement & { variant: string }>(
      `[data-original-discounts-answer="${answer}"]`,
    )!;

  async function moveToBill2(
    move = vi.fn().mockRejectedValueOnce(unanswered).mockResolvedValue({ billId: "bill-1" }),
    overrides: Record<string, unknown> = {},
    first?: (order: HTMLElement) => void,
  ) {
    const { el, order } = await open({ moveDishes: move, ...overrides });
    first?.(order);
    const root = order.shadowRoot!;
    const menu = root.querySelector<HTMLElement>("[data-table-menu]")!;
    await openTableMenu(order);
    await userEvent.click(menu.querySelector<HTMLElement>('[data-action="move-dishes"]')!);
    const picker = () => root.querySelector<TillPortionPicker>("till-portion-picker")!;
    await vi.waitFor(() => expect(picker()).not.toBeNull());
    await picker().updateComplete;
    await userEvent.click(
      quantityButton(picker().shadowRoot!.querySelector('[data-pick="line-1"]')!),
    );
    await userEvent.click(root.querySelector<HTMLElement>('[data-move-dishes-to="bill-1"]')!);
    const confirm = () => root.querySelector<HTMLElement>("[data-move-dishes-confirm]");
    const label = confirm()!.textContent!.trim();
    await userEvent.click(confirm()!);
    await flush(el, 6);
    return { el, order, root, move, confirm, label };
  }

  it("asks Keep or Discard, naming both bills and the percentage, before moving", async () => {
    const { el, move } = await moveToBill2();
    await vi.waitFor(() => expect(question(el)).not.toBeNull());

    expect(question(el)!.heading).toBe("Original discounts");
    const text = question(el)!.textContent!.replace(/\s+/g, " ");
    expect(text).toContain(
      "One or more items from Bill 1 are discounted, but Bill 2 has 10% off the whole bill already.",
    );
    expect(text).toContain("Keep or Discard the original discounts?");
    expect(buttonTexts(el)).toEqual(["Do not move", "Keep", "Discard"]);
    expect(answerButton(el, "discard").variant).toBe("primary");
    expect(answerButton(el, "keep").variant).toBe("secondary");
    expect(move).toHaveBeenCalledOnce();
    expect(bannerText(el)).toBe("");
  });

  it("says the statement before the question, under the short heading", async () => {
    const { el } = await moveToBill2();
    await vi.waitFor(() => expect(question(el)).not.toBeNull());

    expect(question(el)!.heading).toBe("Original discounts");
    expect(
      [...question(el)!.querySelectorAll("p")].map((p) =>
        p.textContent!.replace(/\s+/g, " ").trim(),
      ),
    ).toEqual([
      "One or more items from Bill 1 are discounted, but Bill 2 has 10% off the whole bill already.",
      "Keep or Discard the original discounts?",
    ]);
  });

  it.each(["keep", "discard"] as const)("%s moves again with that answer", async (answer) => {
    const { el, move } = await moveToBill2();

    answerButton(el, answer).click();
    await flush(el, 6);

    expect(question(el)).toBeNull();
    expect(move).toHaveBeenCalledTimes(2);
    expect(move.mock.calls[1]).toEqual([...move.mock.calls[0]!.slice(0, 4), undefined, answer]);
  });

  it("an answer given after the party changed moves at the revision asked, and says what the box refused", async () => {
    let changed = false;
    let refuseRequest!: (error: unknown) => void;
    const move = vi
      .fn()
      .mockRejectedValueOnce(unanswered)
      .mockImplementation(async (...args: unknown[]) => {
        if ((args[3] as { expectedPartyRevision?: number }).expectedPartyRevision !== 4)
          throw { code: "party.out_of_date", partyId: "v1", revision: 4 };
        return { billId: "bill-1" };
      });
    // A bill request sent before the question is refused while it is open, so the order is read
    // again at the other device's revision.
    const { el } = await moveToBill2(
      move,
      {
        getTablesState: vi.fn(async () => [
          table("t4", "4", changed ? party({ billCount: 2, revision: 4 }) : seated),
          table7,
        ]),
        requestBill: vi.fn(() => new Promise((_, reject) => (refuseRequest = reject))),
      },
      (order) => emit(order, "request-bill", { requested: true }),
    );
    await vi.waitFor(() => expect(question(el)).not.toBeNull());
    changed = true;
    refuseRequest({ code: "party.out_of_date", partyId: "v1", revision: 4 });
    await flush(el, 6);
    expect(tableOrder(el)!.party!.revision).toBe(4);
    expect(question(el)).not.toBeNull();

    answerButton(el, "discard").click();
    await flush(el, 6);

    expect(question(el)).toBeNull();
    expect(move).toHaveBeenCalledTimes(2);
    expect(move.mock.calls[1]![3]).toMatchObject({ expectedPartyRevision: 3 });
    expect(move.mock.calls[1]![5]).toBe("discard");
    await expect(move.mock.results[1]!.value).rejects.toMatchObject({ code: "party.out_of_date" });
    expect(bannerText(el)).toContain(t("party.changed").replace("{table}", "4"));
  });

  it.each(["cancel", "close"])(
    "%s moves nothing and shows Move dishes again with the dish picked",
    async (how) => {
      const { el, root, move, confirm, label } = await moveToBill2();

      if (how === "cancel")
        question(el)!.querySelector<HTMLElement>("[data-merge-cancel]")!.click();
      else question(el)!.dispatchEvent(new CustomEvent("wt-close"));
      await flush(el, 6);

      expect(question(el)).toBeNull();
      expect(move).toHaveBeenCalledOnce();
      await vi.waitFor(() => expect(root.querySelector("[data-move-dishes]")).not.toBeNull());
      expect(confirm()!.textContent!.trim()).toBe(label);
    },
  );

  it("writes the percentage the Spanish way in Spanish", async () => {
    const { el } = await moveToBill2();
    try {
      setLocale("es");
      await flush(el);
      const text = question(el)!.textContent!.replace(/\s+/g, " ");
      expect(text).toContain(" 10 % ");
      expect(text).toContain(es["table.original_discounts_question"]);
      expect(buttonTexts(el)).toEqual([
        es["table.move_invoice_cancel"],
        es["table.original_discounts_keep"],
        es["table.original_discounts_discard"],
      ]);
    } finally {
      setLocale("en");
    }
  });

  it("words Keep in Valencian as the till's other Keep for a discount does", async () => {
    const { el } = await moveToBill2();
    try {
      setLocale("ca-ES-valencia");
      await flush(el);
      expect(answerButton(el, "keep").textContent!.trim()).toBe(t("discount_check.keep"));
      expect(question(el)!.textContent).toContain(
        "Vols conservar o descartar els descomptes originals?",
      );
    } finally {
      setLocale("en");
    }
  });

  it("asks the question in Galician", async () => {
    const { el } = await moveToBill2();
    try {
      setLocale("gl-ES");
      await flush(el);
      expect(question(el)!.textContent).toContain(
        "Queres manter ou descartar os descontos orixinais?",
      );
    } finally {
      setLocale("en");
    }
  });

  it("says the bills have changed when the receiving bill is gone on the read again", async () => {
    let bills = twoBills();
    const move = vi.fn(async () => {
      bills = [bill("wo-4", 1)];
      throw unanswered;
    });
    const { el } = await moveToBill2(move, { getPartyBills: vi.fn(async () => bills) });

    expect(question(el)).toBeNull();
    expect(bannerText(el)).toContain("The bills have changed.");
    expect(move).toHaveBeenCalledOnce();
  });

  it("says only that the request was unsuccessful when the bills cannot be read again", async () => {
    let readFails = false;
    const move = vi.fn(async () => {
      readFails = true;
      throw unanswered;
    });
    const getPartyBills = vi.fn(async () => {
      if (readFails) throw new TypeError("Failed to fetch");
      return twoBills();
    });
    const { el } = await moveToBill2(move, { getPartyBills });

    expect(question(el)).toBeNull();
    expect(bannerText(el)).toBe("Request unsuccessful, please try again.");
    expect(move).toHaveBeenCalledOnce();
  });
});
