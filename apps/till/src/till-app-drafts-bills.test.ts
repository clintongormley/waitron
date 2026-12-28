import { pastEarlyPress } from "./widgets/early-press.test-helpers.js";
import { spanishKilogram } from "../test/i18n/till-app-text.js";
import { balanceOf, cash, invoiceOf, type as typePay } from "../test/bill-pay-app.js";
import { billOptions, billRow, openPage } from "../test/find-bill-fixtures.js";
import { payFoundTableBill } from "../test/cash-pay.js";
import {
  current,
  currentGroup,
  row,
  orderGroup,
} from "./screens/till-table-order-screen.current-orders.test-helpers.js";
import { switchToBill } from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { moveSheetShown } from "./screens/draft-move.test-helpers.js";
import { describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  partyBillOf,
  pressTick,
} from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { DRAFT_SAVE_DELAY_MS } from "./state/draft-sync.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";
import {
  draftRow,
  resized,
  cancelSelecting,
  showView,
  shownView,
} from "./screens/till-table-order-screen.test-helpers.js";
import type { FormFactor, CapabilityFlag } from "./layout.js";
import type { TillApi } from "./api/client.js";

import {
  unit,
  zoneOffers,
  party,
  table,
  table7,
  drillFormFactor,
  orderTabFormFactor,
  till,
  server,
  api,
  mountApp,
  flush,
  emit,
  lock,
  shell,
  floor,
  tableOrder,
  banner,
  browser,
  draft,
  rows,
  retainedCandidate,
  signIn,
  revealTable4,
  openTable,
  press,
  tap,
  toggle,
  act,
  back,
  savedLines,
  holdNextSave,
} from "../test/draft-app-fixture.js";

describe("fresh draft commands", () => {
  it("saves an empty draft and presents the invoice when removing its last unsent dish settles the bill", async () => {
    const { el } = await mountApp({ listAdjustmentReasons: vi.fn(), applyAdjustment: vi.fn() });
    const order = await openTable(el);
    await tap(el, "Beer");
    await showView(order, "order", { ifShown: true });
    await vi.waitFor(() => expect(server.drafts[0]?.lines).toHaveLength(1));
    const save = server.saveDraft.getMockImplementation()!;
    server.saveDraft.mockImplementationOnce(async (partyId, ask) => ({
      ...(await save(partyId, ask)),
      invoice: invoiceOf("8.00"),
    }));

    const root = order.shadowRoot!;
    await pressTick(root.querySelector<HTMLElement>('[data-draft-select="0"]')!);
    pastEarlyPress();
    await userEvent.click(root.querySelector<HTMLElement>("[data-draft-remove]")!);

    expect(rows(el)).toEqual([]);
    expect(root.querySelector("[data-undo]")).not.toBeNull();
    await vi.waitFor(() => expect(server.drafts.flatMap(({ lines }) => lines)).toEqual([]), {
      timeout: 8_000,
    });
    await expect
      .poll(
        () => el.shadowRoot!.querySelector("till-settlement-document-dialog")?.result.invoiceNumber,
      )
      .toBe("F-0007");
    expect(api.listAdjustmentReasons).not.toHaveBeenCalled();
    expect(api.applyAdjustment).not.toHaveBeenCalled();
  });

  it("keeps fresh-line splitting local without calling the recorded-family command", async () => {
    const split = vi.fn();
    const { el } = await mountApp({ splitHeldLineIntoUnits: split });
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Beer");
    const order = tableOrder(el)!;
    await showView(order, "order", { ifShown: true });
    await userEvent.click(
      order.shadowRoot!.querySelector<HTMLElement>("[data-split-draft-line='0']")!,
    );
    expect(rows(el)).toEqual(["Beer ×1", "Beer ×1"]);
    expect(draft(el).lines.every((line) => line.workingOrderLineId === undefined)).toBe(true);
    expect(split).not.toHaveBeenCalled();
  });
});

describe("A773 Pay saves the bill's New order before payment", () => {
  function saveGate() {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }
  const bills = () => [
    {
      workingOrderId: "wo-4",
      revision: 0,
      invoiceType: "F2",
      recipient: null,
      partyId: "v1",
      label: null,
      status: "open",
      total: "3.00",
      outstanding: "3.00",
      hasPayments: false,
      receiptAvailable: false,
      billNumber: 1,
      billName: null,
    },
  ];
  const unsent = {
    code: "bill.unsent_dishes",
    status: 409,
    billId: "wo-4",
    owners: [
      { personId: "p1", name: "Ana", quantity: "1.000" },
      { personId: "p2", name: "Alex", quantity: "2.500" },
    ],
  };

  it.each([
    { status: "open", tender: { method: "cash", tendered: "3.00" }, method: "recordSale" },
    { status: "open", tender: { method: "card", externalRef: "manual-1" }, method: "recordSale" },
    { status: "placed", tender: { method: "cash", tendered: "3.00" }, method: "collectOrder" },
    {
      status: "placed",
      tender: { method: "card", externalRef: "manual-1" },
      method: "collectOrder",
    },
  ])(
    "flushes before $status $tender.method Pay and retains the bill and dishes on refusal",
    async ({ status, tender, method }) => {
      const pending = saveGate();
      const save = server.saveDraft.getMockImplementation()!;
      const getPartyBills = vi.fn().mockResolvedValue(bills());
      const { el } = await mountApp({
        getPartyBills,
        mergeBills: vi.fn().mockRejectedValue({ code: "working_order.not_open" }),
        saveDraft: vi.fn(async (...args: Parameters<typeof save>) => {
          await pending.promise;
          return save(...args);
        }),
        recordSale: vi.fn().mockRejectedValue(unsent),
        collectOrder: vi.fn().mockRejectedValue(unsent),
      });
      const order = await openTable(el);
      await tap(el, "Beer");
      if (status === "placed") {
        await vi.waitFor(() => expect(api.saveDraft).toHaveBeenCalledOnce());
        getPartyBills.mockResolvedValue(bills().map((bill) => ({ ...bill, status })));
        emit(order, "merge-bills", { fromBillId: "wo-check" });
        await flush(el);
      }
      emit(order, "pay-tab", tender);
      await flush(el);
      try {
        expect(api.saveDraft).toHaveBeenCalledOnce();
        expect(api[method]).not.toHaveBeenCalled();
      } finally {
        pending.resolve();
      }
      await flush(el, 8);
      expect(savedLines()).toEqual(["offer-beer ×1"]);
      expect(api[method]).toHaveBeenCalledOnce();
      expect(rows(el)).toEqual(["Beer ×1"]);
      expect(tableOrder(el)!.orderId).toBe("wo-4");
      expect(el.shadowRoot!.querySelector("till-ticket-screen")).toBeNull();
      expect(banner(el)!.textContent?.trim()).toBe(
        tender.method === "card"
          ? "This bill cannot be paid while it has unsent dishes. Any charge made on the card terminal still stands."
          : "This bill cannot be paid while it has unsent dishes.",
      );
      expect(api.submitDraft).not.toHaveBeenCalled();
    },
  );

  it.each(["items", "contribution", "share", "rest"])(
    "flushes before opening %s payment",
    async (way) => {
      const pending = saveGate();
      const save = server.saveDraft.getMockImplementation()!;
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue(bills()),
        saveDraft: vi.fn(async (...args: Parameters<typeof save>) => {
          await pending.promise;
          return save(...args);
        }),
      });
      const order = await openTable(el);
      await tap(el, "Beer");
      emit(order, "bill-pay", { way, lines: [], amount: "3.00" });
      await flush(el);
      try {
        expect(api.saveDraft).toHaveBeenCalledOnce();
        expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull();
      } finally {
        pending.resolve();
      }
      await flush(el, 8);
      expect(savedLines()).toEqual(["offer-beer ×1"]);
      expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).not.toBeNull();
      expect(tableOrder(el)!.orderId).toBe("wo-4");
    },
  );

  it.each(["pay-tab", "bill-pay"])(
    "sends no %s when the local draft cannot be saved",
    async (kind) => {
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue(bills()),
        saveDraft: vi.fn().mockRejectedValue(new TypeError("offline")),
        recordSale: vi.fn().mockRejectedValue(unsent),
        collectOrder: vi.fn().mockRejectedValue(unsent),
      });
      const order = await openTable(el);
      await tap(el, "Beer");
      emit(
        order,
        kind,
        kind === "pay-tab"
          ? { method: "cash", tendered: "3.00" }
          : { way: "contribution", lines: [], amount: "3.00" },
      );
      await flush(el, 8);
      expect(api.recordSale).not.toHaveBeenCalled();
      expect(api.collectOrder).not.toHaveBeenCalled();
      expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull();
      expect(rows(el)).toEqual([]);
      expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
      expect(draft(el).editsLocked).toBe(true);
      expect(tableOrder(el)!.orderId).toBe("wo-4");
      expect(banner(el)!.textContent).toContain(t("table.draft_save_failed"));
    },
  );
  it.each(["pay-tab", "bill-pay"])(
    "abandons %s when the API changes while saving",
    async (kind) => {
      const pending = saveGate();
      const save = server.saveDraft.getMockImplementation()!;
      const recordSale = vi.fn().mockRejectedValue(unsent);
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue(bills()),
        recordSale,
        saveDraft: vi.fn(async (...args: Parameters<typeof save>) => {
          await pending.promise;
          return save(...args);
        }),
      });
      const order = await openTable(el);
      await tap(el, "Beer");
      emit(
        order,
        kind,
        kind === "pay-tab"
          ? { method: "cash", tendered: "3.00" }
          : { way: "contribution", lines: [], amount: "3.00" },
      );
      await flush(el);
      const replacement = {
        ...api,
        recordSale: vi.fn().mockRejectedValue(unsent),
        getBillBalance: vi.fn(api.getBillBalance),
      };
      el.api = replacement as unknown as TillApi;
      await flush(el);
      pending.resolve();
      await flush(el, 8);
      expect(recordSale).not.toHaveBeenCalled();
      expect(replacement.recordSale).not.toHaveBeenCalled();
      expect(replacement.getBillBalance).not.toHaveBeenCalled();
      expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull();
      expect(rows(el)).toEqual([]);
      expect(
        tableOrder(el)!.shadowRoot!.querySelector("[data-draft-candidate]")?.textContent ?? "",
      ).toContain("Beer");
      expect(draft(el).editsLocked).toBe(true);
    },
  );

  it.each(["pay-tab", "bill-pay"])(
    "abandons %s after leaving the table during its save",
    async (kind) => {
      const pending = saveGate();
      const save = server.saveDraft.getMockImplementation()!;
      const { el } = await mountApp({
        getPartyBills: vi.fn().mockResolvedValue(bills()),
        recordSale: vi.fn().mockRejectedValue(unsent),
        saveDraft: vi.fn(async (...args: Parameters<typeof save>) => {
          await pending.promise;
          return save(...args);
        }),
      });
      const order = await openTable(el);
      await tap(el, "Beer");
      emit(
        order,
        kind,
        kind === "pay-tab"
          ? { method: "cash", tendered: "3.00" }
          : { way: "contribution", lines: [], amount: "3.00" },
      );
      await flush(el);
      emit(shell(el), "screen-select", { screen: "counter" });
      await flush(el);
      pending.resolve();
      await flush(el, 8);
      expect(api.recordSale).not.toHaveBeenCalled();
      expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull();
      expect(savedLines()).toEqual(["offer-beer ×1"]);
    },
  );
  it("saves local dishes before opening Bills to collect, without sending them", async () => {
    const pending = saveGate();
    const save = server.saveDraft.getMockImplementation()!;
    const bill = billRow({
      workingOrderId: "wo-4",
      partyId: "v1",
      collectionStatus: "waiting_for_payment",
      invoiceNumber: null,
      total: "3.00",
      stillOwed: "3.00",
    });
    const { el } = await mountApp({
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listTransactions: vi.fn().mockResolvedValue(openPage([bill])),
      getTill: vi.fn().mockResolvedValue({
        ...till(),
        capabilities: ["print-receipt", "take-cash"] as CapabilityFlag[],
      }),
      getBillBalance: vi.fn().mockResolvedValue(balanceOf({ total: "3.00", outstanding: "3.00" })),
      previewBillPayment: vi.fn().mockResolvedValue(cash("3.00", "0.00")),
      takeBillPayment: vi.fn().mockRejectedValue(unsent),
      saveDraft: vi.fn(async (...args: Parameters<typeof save>) => {
        await pending.promise;
        return save(...args);
      }),
    });
    await openTable(el);
    await tap(el, "Beer");
    emit(shell(el), "find-bill");
    try {
      await flush(el);
      expect(el.shadowRoot!.querySelector("till-find-bill-screen")).toBeNull();
      expect(api.saveDraft).toHaveBeenCalledOnce();
      expect(api.takeBillPayment).not.toHaveBeenCalled();
    } finally {
      pending.resolve();
    }
    await expect.poll(() => el.shadowRoot!.querySelector("till-find-bill-screen")).toBeTruthy();
    await payFoundTableBill(el, api, bill);
    await flush(el, 8);
    expect(savedLines()).toEqual(["offer-beer ×1"]);
    expect(api.takeBillPayment).toHaveBeenCalledOnce();
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it("keeps an actionable Pay refusal if owner details are unavailable", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue(bills()),
      recordSale: vi
        .fn()
        .mockRejectedValue({ code: "bill.unsent_dishes", billId: "wo-4", owners: [] }),
    });
    const order = await openTable(el);
    emit(order, "pay-tab", { method: "cash", tendered: "3.00" });
    await flush(el, 6);
    expect(banner(el)!.textContent).toContain(
      "This bill cannot be paid while it has unsent dishes.",
    );
    expect(tableOrder(el)!.orderId).toBe("wo-4");
  });

  it("opens a bill payment without saving the draft while a part payment on the bill is out", async () => {
    const takeBillPayment = vi.fn(() => new Promise<never>(() => {}));
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue(bills()),
      previewBillPayment: vi.fn().mockResolvedValue({
        kind: "allocated",
        applied: "3.00",
        tip: "0.00",
        change: null,
        charged: "3.00",
      }),
      takeBillPayment,
    });
    const order = await openTable(el);
    const payDialog = () => el.shadowRoot!.querySelector<HTMLElement>("till-bill-pay-dialog");
    const inPay = (selector: string) =>
      payDialog()!.shadowRoot!.querySelector<HTMLElement>(selector);
    emit(order, "bill-pay", { way: "contribution", lines: [], amount: "3.00" });
    await flush(el, 8);
    await typePay(el, "externalRef", "manual-1");
    await expect.poll(() => inPay("[data-pay-continue]")?.hasAttribute("disabled")).toBe(false);
    inPay("[data-pay-continue]")!.click();
    await expect.poll(() => takeBillPayment.mock.calls.length).toBe(1);
    emit(payDialog()!, "bill-pay-close");
    await expect.poll(payDialog).toBeNull();
    await tap(el, "Beer");
    const saves = api.saveDraft.mock.calls.length;

    emit(tableOrder(el)!, "bill-pay", { way: "contribution", lines: [], amount: "3.00" });
    await flush(el, 8);

    expect(api.saveDraft).toHaveBeenCalledTimes(saves);
    expect(payDialog()).not.toBeNull();
    expect((payDialog() as HTMLElement & { busy: boolean }).busy).toBe(true);
    expect(takeBillPayment).toHaveBeenCalledOnce();
  });
});

describe("A773 non-open bill draft restrictions", () => {
  const bill = (status: "open" | "placed" | "settled" | "abandoned") => ({
    workingOrderId: "wo-4",
    revision: 0,
    invoiceType: "F2",
    recipient: null,
    partyId: "v1",
    label: null,
    status,
    total: "3.00",
    outstanding: "3.00",
    hasPayments: false,
    receiptAvailable: status !== "open",
    billNumber: status === "abandoned" ? null : 1,
    billName: null,
  });

  it.each(["placed", "settled"] as const)(
    "opening a %s bill keeps its Sent reads but accepts no fresh dishes",
    async (status) => {
      const { el } = await mountApp({ getPartyBills: vi.fn().mockResolvedValue([bill(status)]) });
      const order = await openTable(el);
      await tap(el, "Beer");
      expect(rows(el)).toEqual([]);
      expect(browser(el)!.inert).toBe(false);
      expect(
        browser(el)!.shadowRoot!.querySelector("[data-region=search]")?.hasAttribute("inert"),
      ).toBe(true);
      expect(
        browser(el)!.shadowRoot!.querySelector("[data-menu-content]")?.hasAttribute("inert"),
      ).toBe(true);
      expect(order.orderId).toBe("wo-4");
      expect(order.bills[0]!.status).toBe(status);
      expect(api.getTabLines).toHaveBeenCalledWith("wo-4");
      expect(server.saveDraft).not.toHaveBeenCalled();
    },
  );

  it("opening a table whose floor names an abandoned bill leaves it and accepts no fresh dishes", async () => {
    const { el } = await mountApp({
      getPartyBills: vi.fn().mockResolvedValue([bill("abandoned")]),
      getTabLines: vi.fn().mockResolvedValue({
        lines: [
          {
            id: "line-1",
            groupId: null,
            lineNo: 1,
            productId: "product-offer-beer",
            quantity: "1.000",
            unitPriceGross: "5.00",
            servedAt: null,
            courseId: null,
            sentAt: "2026-07-01T10:00:00.000Z",
            firedAt: null,
            state: null,
            note: null,
            listId: null,
            menuItemId: null,
            parentProductId: null,
          },
        ],
        revision: 0,
      }),
    });
    const order = await openTable(el);
    expect(browser(el)).toBeNull();
    expect(order.orderId).toBeUndefined();
    expect(order.lines).toEqual([]);
    expect(order.draftStore).toBeNull();
    expect(order.shadowRoot!.querySelector("[data-bill-gone]")).toBeNull();
    expect(api.getTabLines).toHaveBeenCalledWith("wo-4");
    expect(server.saveDraft).not.toHaveBeenCalled();
  });

  it("a refreshed presented bill freezes unsaved dishes and a failed later read cannot unlock it", async () => {
    const getPartyBills = vi.fn().mockResolvedValue([bill("open")]);
    const { el } = await mountApp({
      getPartyBills,
      mergeBills: vi.fn().mockRejectedValue({ code: "working_order.not_open" }),
      markServed: vi.fn().mockResolvedValue({ revision: 4 }),
    });
    await openTable(el);
    await tap(el, "Beer");
    getPartyBills.mockResolvedValue([bill("placed")]);
    emit(tableOrder(el)!, "merge-bills", { fromBillId: "wo-check" });
    await flush(el);
    expect(tableOrder(el)!.bills[0]!.status).toBe("placed");
    await tap(el, "Steak");
    expect(rows(el)).toEqual(["Beer ×1"]);
    const count = server.saveDraft.mock.calls.length;
    getPartyBills.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    emit(tableOrder(el)!, "merge-bills", { fromBillId: "wo-check" });
    await flush(el);
    expect(tableOrder(el)!.bills).toEqual([]);
    emit(tableOrder(el)!, "serve-lines", { items: [{ lineId: "sent-line", quantity: "1" }] });
    await flush(el);
    expect(api.markServed).toHaveBeenCalledOnce();
    await tap(el, "Flan");
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(server.saveDraft).toHaveBeenCalledTimes(count);
    expect(draft(el).editsLocked).toBe(true);
  });
});

describe("A773 known bill draft switch restrictions", () => {
  it("switching to a known paid bill cannot open an editable draft", async () => {
    const bills = ["wo-4", "wo-check"].map((id, index) => ({
      workingOrderId: id,
      revision: 0,
      invoiceType: "F2",
      recipient: null,
      partyId: "v1",
      label: null,
      status: id === "wo-4" ? "open" : "settled",
      total: "3.00",
      outstanding: id === "wo-4" ? "3.00" : "0.00",
      hasPayments: false,
      receiptAvailable: id !== "wo-4",
      billNumber: index + 1,
      billName: null,
    }));
    const { el } = await mountApp({ getPartyBills: vi.fn().mockResolvedValue(bills) });
    const order = await openTable(el);
    emit(order, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    expect(tableOrder(el)!.orderId).toBe("wo-check");
    await tap(el, "Beer");
    expect(rows(el)).toEqual([]);
    expect(browser(el)!.inert).toBe(false);
    expect(
      browser(el)!.shadowRoot!.querySelector("[data-region=search]")?.hasAttribute("inert"),
    ).toBe(true);
    expect(
      browser(el)!.shadowRoot!.querySelector("[data-menu-content]")?.hasAttribute("inert"),
    ).toBe(true);
    expect(server.saveDraft).not.toHaveBeenCalled();
  });
});

describe("A773 retained bill candidates in the app", () => {
  const candidate = (el: TillApp) =>
    tableOrder(el)!.shadowRoot!.querySelector<HTMLElement>("[data-draft-candidate]");
  const slow = { timeout: 3_000 };
  async function loseSave(el: TillApp, dish = "Beer"): Promise<void> {
    // Set before the tap: the tap starts the timer that saves the dish by itself.
    api.saveDraft.mockRejectedValueOnce(new TypeError("lost save reply"));
    await tap(el, dish);
    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
    await flush(el, 6);
    await vi.waitFor(() => expect(candidate(el)?.textContent ?? "").toContain(dish), slow);
  }
  async function reopen(el: TillApp, personId: string, name: string): Promise<void> {
    await signIn(el, personId, name);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el, 6);
  }

  it("keeps a failed save separate from the saved order without an automatic retry", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await loseSave(el);
    expect(rows(el)).toEqual([]);
    expect(candidate(el)?.textContent ?? "").toContain("Beer");
    expect(candidate(el)!.querySelector("[data-draft-select]")).toBeNull();
    expect(draft(el).editsLocked).toBe(true);
    await tap(el, "Steak");
    expect(rows(el)).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 20));
    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it("retains the same person's candidate across sign-out and hides it from another person", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await loseSave(el);
    emit(tableOrder(el)!, "logout");
    await flush(el, 6);
    await reopen(el, "p2", "Luis");
    expect(candidate(el)).toBeNull();
    expect(rows(el)).toEqual([]);
    emit(tableOrder(el)!, "logout");
    await flush(el, 6);
    await reopen(el, "p1", "Ana");
    expect(candidate(el)?.textContent ?? "").toContain("Beer");
    expect(rows(el)).toEqual([]);
    expect(api.saveDraft).toHaveBeenCalledOnce();
  });

  it("signs the order's person out on this screen, keeps their lines, and leaves the device's session alone, when a live order's save is refused for them", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn().mockRejectedValue({ code: "session.person_not_signed_in", status: 409 }),
    });
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const settleTimers = async (ms: number) => {
        await vi.advanceTimersByTimeAsync(ms);
        for (let i = 0; i < 3; i++) {
          await vi.advanceTimersByTimeAsync(0);
          await el.updateComplete;
        }
      };
      // Replacing the API re-arms the 15 s bill refresh under the fake clock.
      el.api = { ...api } as unknown as TillApi;
      await settleTimers(0);
      press(el, "Beer");
      await settleTimers(DRAFT_SAVE_DELAY_MS);
      expect(lock(el)).not.toBeNull();
      expect(banner(el)).toBeNull();
      expect(api.logout).not.toHaveBeenCalled();
      expect(api.saveDraft).toHaveBeenCalledOnce();
      await settleTimers(20_000);
      expect(api.saveDraft).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
    await reopen(el, "p2", "Luis");
    expect(retainedCandidate(el)).toBeNull();
    expect(rows(el)).toEqual([]);
    emit(tableOrder(el)!, "logout");
    await flush(el, 6);
    await reopen(el, "p1", "Ana");
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
  });

  it("still signs the order's person out on this screen when their save is refused and the bill's other change has not reached this till", async () => {
    let reject!: (error: unknown) => void;
    const { el } = await mountApp({
      saveDraft: vi.fn(() => new Promise<never>((_resolve, fail) => (reject = fail))),
    });
    await openTable(el);
    await tap(el, "Beer");
    await vi.waitFor(() => expect(api.saveDraft).toHaveBeenCalledOnce());
    server.personId = "p2";
    server.personName = "Luis";
    const sent = api.saveDraft.mock.calls[0]![1];
    server.save("v1", {
      ...sent,
      draftId: null,
      revision: 0,
      lines: [{ ...sent.lines[0], menuItemId: "offer-steak" }],
    });

    reject({ code: "session.person_not_signed_in", status: 409 });
    await flush(el, 6);

    expect(lock(el)).not.toBeNull();
    expect(api.logout).not.toHaveBeenCalled();
    await reopen(el, "p2", "Luis");
    expect(retainedCandidate(el)).toBeNull();
    expect(rows(el)).toEqual(["Steak ×1"]);
    emit(tableOrder(el)!, "logout");
    await flush(el, 6);
    await reopen(el, "p1", "Ana");
    expect(retainedCandidate(el)?.lines.map((line) => line.product.name)).toEqual(["Beer"]);
  });

  it.each([
    "idle callback",
    "expired-session save refusal",
    "save refused for another signed-in person",
  ] as const)(
    "retains the complete local candidate after %s without exposing it to the next person",
    async (ending) => {
      const activity = {
        configure: vi.fn(),
        noteInteraction: vi.fn(),
        reacquire: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      const { el } = await mountApp({}, activity as never);
      await openTable(el);
      await tap(el, "Beer");
      await tap(el, "Steak");
      draft(el).setLineExtras(1, { note: "No salt" });
      const local = structuredClone([...draft(el).lines]);
      if (ending === "expired-session save refusal") {
        api.saveDraft.mockRejectedValueOnce({ code: "session.required", status: 401 });
        await back(el);
        expect(api.saveDraft).toHaveBeenCalledOnce();
      }
      if (ending === "save refused for another signed-in person") {
        api.saveDraft.mockRejectedValueOnce({ code: "session.person_not_signed_in", status: 409 });
        await back(el);
        expect(api.saveDraft).toHaveBeenCalledOnce();
        expect(lock(el)).not.toBeNull();
        expect(api.logout).not.toHaveBeenCalled();
      }
      (activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void }).onIdle();
      await flush(el, 6);
      expect(lock(el)).not.toBeNull();
      expect(server.drafts).toEqual([]);
      const saves = api.saveDraft.mock.calls.length;
      await reopen(el, "p2", "Luis");
      expect(retainedCandidate(el)).toBeNull();
      expect(rows(el)).toEqual([]);
      emit(tableOrder(el)!, "logout");
      await flush(el, 6);
      await reopen(el, "p1", "Ana");
      expect(retainedCandidate(el)).toMatchObject({
        personId: "p1",
        partyId: "v1",
        billId: "wo-4",
        base: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
      });
      expect(retainedCandidate(el)?.lines).toEqual(local);
      expect(
        retainedCandidate(el)?.lines.map((line) => [line.product.name, line.quantity, line.note]),
      ).toEqual([
        ["Beer", "1", undefined],
        ["Steak", "1", "No salt"],
      ]);
      expect(rows(el)).toEqual([]);
      expect(draft(el).editsLocked).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 20));
      expect(api.saveDraft.mock.calls.length).toBe(saves);
      expect(api.submitDraft).not.toHaveBeenCalled();
      expect(server.drafts).toEqual([]);
    },
  );

  it("retains edits made after an unanswered save and keeps its late answer out of the candidate", async () => {
    const { el } = await mountApp();
    await openTable(el);
    const answer = holdNextSave();
    try {
      await tap(el, "Beer");
      await expect.poll(() => api.saveDraft.mock.calls.length).toBe(1);
      await tap(el, "Beer");
      await tap(el, "Steak");
      draft(el).setLineExtras(1, { note: "No salt" });
      const local = structuredClone([...draft(el).lines]);
      expect(local.map((line) => [line.product.name, line.quantity, line.note])).toEqual([
        ["Beer", "2", undefined],
        ["Steak", "1", "No salt"],
      ]);
      emit(tableOrder(el)!, "logout");
      await flush(el, 6);
      expect(lock(el)).not.toBeNull();
      await signIn(el, "p2", "Luis");
      answer();
      await flush(el, 8);
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
      await flush(el, 6);
      expect(retainedCandidate(el)).toBeNull();
      expect(rows(el)).toEqual(["Beer ×1"]);
      emit(tableOrder(el)!, "logout");
      await flush(el, 6);
      await reopen(el, "p1", "Ana");
      expect(retainedCandidate(el)?.lines).toEqual(local);
      expect(retainedCandidate(el)).toMatchObject({
        personId: "p1",
        partyId: "v1",
        billId: "wo-4",
        base: { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null },
      });
      expect(rows(el)).toEqual(["Beer ×1"]);
      expect(draft(el).editsLocked).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 20));
      expect(api.saveDraft).toHaveBeenCalledOnce();
      expect(api.submitDraft).not.toHaveBeenCalled();
      expect(
        server.drafts.map((saved) => [
          saved.ownerId,
          saved.lines.map((line) => [line.menuItemId, line.quantity]),
        ]),
      ).toEqual([["p1", [["offer-beer", "1"]]]]);
    } finally {
      answer();
    }
  });

  it.each([
    {
      story: "holds a carried Mains that joins another bill's first order with Drinks",
      destinationDish: "Beer",
      manual: false,
      placements: [
        ["Beer", { kind: "fire" }],
        ["Steak", { kind: "new", slot: 1 }],
      ],
    },
    {
      story: "keeps a carried manual Hold when Mains becomes the first course",
      destinationDish: "Flan",
      manual: true,
      placements: [
        ["Flan", { kind: "new", slot: 2 }],
        ["Steak", { kind: "new", slot: 1 }],
      ],
    },
  ])("$story", async ({ destinationDish, manual, placements }) => {
    const destination = partyBillOf("v1", "wo-4", 1);
    const source = partyBillOf("v1", "wo-check", 2);
    const getPartyBills = vi.fn().mockResolvedValue([destination, source]);
    const { el } = await mountApp({ getPartyBills });
    await openTable(el);
    await loseSave(el, destinationDish);
    expect(retainedCandidate(el)?.billId).toBe("wo-4");

    emit(tableOrder(el)!, "logout");
    await flush(el, 6);
    api.getTablesState.mockResolvedValue([
      table("t4", "4", party({ openingBillId: "wo-check", billCount: 2 })),
      table7,
    ]);
    await reopen(el, "p1", "Ana");
    expect(tableOrder(el)!.orderId).toBe("wo-check");
    await tap(el, "Steak");
    const sourcePlace = manual ? ({ kind: "new", slot: 1 } as const) : ({ kind: "fire" } as const);
    if (manual) draft(el).setLinePlaces([0], sourcePlace);
    api.saveDraft.mockRejectedValueOnce(new TypeError("lost save reply"));
    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-4" });
    await flush(el, 6);
    expect(retainedCandidate(el)?.lines.map((line) => line.place)).toEqual([sourcePlace]);

    getPartyBills.mockResolvedValue([destination]);
    window.dispatchEvent(new Event("focus"));
    await vi.waitFor(() => expect(tableOrder(el)!.orderId).toBe("wo-4"));
    expect(retainedCandidate(el)?.lines.map((line) => [line.product.name, line.place])).toEqual(
      placements,
    );
  });

  it("finds the bill's candidate after relocation without applying its old party or expectation", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await loseSave(el);
    emit(tableOrder(el)!, "logout");
    await flush(el, 6);
    api.getTablesState.mockResolvedValue([
      table("t4", "4", party({ id: "joined", openingBillId: "wo-4" })),
      table7,
    ]);
    await reopen(el, "p1", "Ana");
    expect(candidate(el)?.textContent ?? "").toContain("Beer");
    expect(rows(el)).toEqual([]);
    const saves = api.saveDraft.mock.calls.length;
    expect(candidate(el)).not.toBeNull();
    candidate(el)!.querySelector<HTMLElement>("[data-candidate-apply]")!.click();
    await flush(el, 6);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(candidate(el)).toBeNull();
    expect(api.saveDraft.mock.calls.length).toBe(saves);
    await back(el);
    expect(api.saveDraft.mock.calls.at(-1)![0]).toBe("joined");
    expect(api.saveDraft.mock.calls.at(-1)![1].expectedEdit).toEqual({
      billId: "wo-4",
      editorVersion: 0,
      draftId: null,
      draftRevision: null,
    });
  });

  it("requires an authoritative read before applying a reviewed candidate", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await loseSave(el);
    api.listDrafts.mockRejectedValueOnce(new TypeError("offline"));
    expect(candidate(el)).not.toBeNull();
    candidate(el)!.querySelector<HTMLElement>("[data-candidate-apply]")!.click();
    await flush(el, 6);
    expect(rows(el)).toEqual([]);
    expect(candidate(el)?.textContent ?? "").toContain("Beer");
    expect(draft(el).editsLocked).toBe(true);
    expect(api.saveDraft).toHaveBeenCalledOnce();
  });

  it("keeps writes frozen after discarding a candidate whose recovery read failed", async () => {
    const size = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(1280, 900);
    try {
      const { el } = await mountApp();
      await openTable(el);
      await tap(el, "Beer");
      api.saveDraft.mockRejectedValueOnce({ code: "draft.out_of_date", status: 409 });
      const readDrafts = api.listDrafts.getMockImplementation()!;
      api.listDrafts.mockRejectedValue(new TypeError("Offline"));
      emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-4" });
      await flush(el, 6);
      expect(candidate(el)?.textContent ?? "").toContain("Beer");
      await resized(tableOrder(el)!);
      await userEvent.click(candidate(el)!.querySelector<HTMLElement>("[data-candidate-discard]")!);
      await flush(el, 6);
      expect(candidate(el)).toBeNull();
      expect(draft(el).editsLocked).toBe(true);
      expect(rows(el)).toEqual([]);
      await tap(el, "Steak");
      expect(rows(el)).toEqual([]);
      expect(api.saveDraft).toHaveBeenCalledOnce();

      api.listDrafts.mockImplementation(readDrafts);
      window.dispatchEvent(new Event("focus"));
      await flush(el, 6);
      expect(draft(el).editsLocked).toBe(false);
      await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_DELAY_MS + 20));
      expect(rows(el)).toEqual([]);
      expect(api.saveDraft).toHaveBeenCalledOnce();
      expect(api.submitDraft).not.toHaveBeenCalled();
      expect(server.drafts).toEqual([]);
      await tap(el, "Steak");
      expect(rows(el)).toEqual(["Steak ×1"]);
    } finally {
      await page.viewport(size.width, size.height);
    }
  });

  it("discards only the local candidate without writing or sending the saved order", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await loseSave(el);
    expect(candidate(el)).not.toBeNull();
    candidate(el)!.querySelector<HTMLElement>("[data-candidate-discard]")!.click();
    await flush(el, 6);
    expect(candidate(el)).toBeNull();
    expect(rows(el)).toEqual([]);
    expect(draft(el).editsLocked).toBe(false);
    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(api.submitDraft).not.toHaveBeenCalled();
    await tap(el, "Steak");
    expect(rows(el)).toEqual(["Steak ×1"]);
  });
  it("refreshes the visible bill on focus and separates a rival takeover from local edits", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await back(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el, 6);
    await tap(el, "Steak");
    const saved = server.drafts[0]!;
    server.personId = "p2";
    server.personName = "Luis";
    server.takeOver("v1", saved.id, saved.revision);
    server.personId = "p1";
    server.personName = "Ana";
    const reads = api.listDrafts.mock.calls.length;
    window.dispatchEvent(new Event("focus"));
    await flush(el, 6);
    expect(api.listDrafts.mock.calls.length).toBe(reads + 1);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(draft(el).editsLocked).toBe(true);
    expect(candidate(el)?.textContent ?? "").toContain("Steak");
    expect(banner(el)?.textContent ?? "").toContain("Luis");
    expect(candidate(el)!.querySelector("[data-candidate-apply]")!.hasAttribute("disabled")).toBe(
      true,
    );
    expect(tableOrder(el)!.shadowRoot!.querySelectorAll("[data-draft-select]")).toHaveLength(0);
    await flush(el);
    expect(tableOrder(el)!.shadowRoot!.querySelectorAll("[data-draft-select]")).toHaveLength(0);
    expect(api.saveDraft).toHaveBeenCalledOnce();
  });

  it("refreshes every fifteen seconds and keeps confirmed authority after a failed periodic read", async () => {
    const { el } = await mountApp();
    await openTable(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      el.api = { ...api } as unknown as TillApi;
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      const reads = api.listDrafts.mock.calls.length;
      api.listDrafts.mockRejectedValueOnce(new TypeError("offline"));
      await vi.advanceTimersByTimeAsync(15_000);
      await el.updateComplete;
      expect(api.listDrafts.mock.calls.length).toBe(reads + 1);
      expect(draft(el).editsLocked).toBe(false);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(api.listDrafts.mock.calls.length).toBe(reads + 2);
      expect(api.saveDraft).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
    await back(el);
    const reads = api.listDrafts.mock.calls.length;
    window.dispatchEvent(new Event("focus"));
    await flush(el);
    expect(api.listDrafts.mock.calls.length).toBe(reads);
  });

  it("retains unsaved work when the API is replaced and ignores the old save reply", async () => {
    const { el } = await mountApp();
    await openTable(el);
    let answer!: () => void;
    api.saveDraft.mockImplementationOnce(async (partyId, save) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return server.snapshot(server.save(partyId, save));
    });
    await tap(el, "Beer");
    emit(tableOrder(el)!, "take-payment", { workingOrderId: "wo-check" });
    await flush(el);
    const read = vi.fn(server.listDrafts.getMockImplementation()!);
    el.api = { ...api, listDrafts: read } as unknown as TillApi;
    await flush(el, 6);
    expect(read).toHaveBeenCalled();
    expect(candidate(el)?.textContent ?? "").toContain("Beer");
    expect(rows(el)).toEqual([]);
    answer();
    await flush(el, 6);
    expect(tableOrder(el)!.orderId).toBe("wo-4");
    expect(rows(el)).toEqual([]);
    expect(candidate(el)?.textContent ?? "").toContain("Beer");
  });

  it("protects retained candidates from browser unload until they are explicitly resolved", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await loseSave(el);
    const before = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(before);
    expect(before.defaultPrevented).toBe(true);
    expect(candidate(el)).not.toBeNull();
    candidate(el)!.querySelector<HTMLElement>("[data-candidate-discard]")!.click();
    await flush(el);
    const after = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });

  it("keeps the candidate when the saved bill changes during explicit review", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await loseSave(el);
    const originalRead = server.listDrafts.getMockImplementation()!;
    api.listDrafts.mockImplementationOnce(async (partyId) => {
      server.personId = "p1";
      server.personName = "Ana";
      server.save(partyId, {
        ...api.saveDraft.mock.calls[0]![1],
        lines: [{ ...api.saveDraft.mock.calls[0]![1].lines[0], menuItemId: "offer-flan" }],
      });
      server.personId = "p1";
      server.personName = "Ana";
      return originalRead(partyId);
    });
    expect(candidate(el)).not.toBeNull();
    candidate(el)!.querySelector<HTMLElement>("[data-candidate-apply]")!.click();
    await flush(el, 6);
    expect(rows(el)).toEqual(["Flan ×1"]);
    expect(candidate(el)?.textContent ?? "").toContain("Beer");
    expect(draft(el).editsLocked).toBe(true);
    expect(api.saveDraft).toHaveBeenCalledOnce();
  });

  for (const locale of ["en", "es"] as const)
    for (const theme of ["light", "dark"] as const)
      for (const width of [390, 1280])
        it(`retained candidate native review and discard ${locale} ${theme} ${width}`, async () => {
          const size = { width: window.innerWidth, height: window.innerHeight };
          await page.viewport(width, 900);
          try {
            const { el, host } = await mountApp({}, undefined, theme);
            await openTable(el);
            await loseSave(el);
            setLocale(locale);
            await flush(el, 6);
            const screen = tableOrder(el)!;
            await resized(screen);
            if (width === 390) {
              await showView(screen, "order");
              await flush(el);
            }
            const panel = candidate(el)!;
            expect(panel.getBoundingClientRect().width).toBeGreaterThan(0);
            expect(panel.textContent).toContain(t("unsaved.message"));
            expect(panel.textContent).toContain("Beer");
            await commands.parkPointer();
            await expectNoA11yViolations(host);
            await page.screenshot({
              path: `__screenshots__/a773-candidate-look/${locale}-${theme}-${width}.png`,
            });
            await userEvent.click(panel.querySelector<HTMLElement>("[data-candidate-discard]")!);
            await flush(el, 6);
            expect(candidate(el)).toBeNull();
            expect(rows(el)).toEqual([]);
            expect(api.saveDraft).toHaveBeenCalledOnce();
          } finally {
            setLocale("en");
            await page.viewport(size.width, size.height);
          }
        });
  it("keeps a pending reviewed candidate after leaving its table", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await loseSave(el);
    const read = server.listDrafts.getMockImplementation()!;
    let answer!: () => void;
    api.listDrafts.mockImplementationOnce(async (partyId) => {
      const observed = await read(partyId);
      await new Promise<void>((resolve) => (answer = resolve));
      return observed;
    });
    expect(candidate(el)).not.toBeNull();
    const apply = candidate(el)!.querySelector<HTMLElement>("[data-candidate-apply]")!;
    expect(apply.hasAttribute("disabled")).toBe(false);
    apply.click();
    await flush(el);
    const applyDisabledWhileReading = apply.hasAttribute("disabled");
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    expect(tableOrder(el)).toBeNull();
    answer();
    await flush(el, 6);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await flush(el, 6);
    expect(rows(el)).toEqual([]);
    expect(candidate(el)?.textContent ?? "").toContain("Beer");
    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(applyDisabledWhileReading).toBe(true);
  });
  it("starts another bill's candidate review while an old bill's read is still pending", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await loseSave(el);
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
    await vi.waitFor(() => {
      expect(tableOrder(el)!.orderId).toBe("wo-7");
      expect(draft(el).editsLocked).toBe(false);
    }, slow);
    await loseSave(el, "Steak");
    emit(shell(el), "screen-select", { screen: "floor" });
    await flush(el);
    emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
    await vi.waitFor(() => {
      expect(candidate(el)?.textContent ?? "").toContain("Beer");
      expect(candidate(el)!.querySelector("[data-candidate-apply][disabled]")).toBeNull();
    }, slow);
    const read = server.listDrafts.getMockImplementation()!;
    let answer: (() => void) | undefined;
    api.listDrafts.mockImplementationOnce(async (partyId) => {
      const observed = await read(partyId);
      await new Promise<void>((resolve) => (answer = resolve));
      return observed;
    });
    expect(candidate(el)).not.toBeNull();
    candidate(el)!.querySelector<HTMLElement>("[data-candidate-apply]")!.click();
    try {
      await vi.waitFor(() => expect(answer).toBeDefined(), slow);
      emit(shell(el), "screen-select", { screen: "floor" });
      await flush(el);
      emit(floor(el)!, "open-table", { tableId: "t7", seated: true });
      await vi.waitFor(() => expect(candidate(el)?.textContent ?? "").toContain("Steak"), slow);
      const apply = candidate(el)!.querySelector<HTMLElement>("[data-candidate-apply]")!;
      expect(apply.hasAttribute("disabled")).toBe(false);
      apply.click();
      await vi.waitFor(() => expect(rows(el)).toEqual(["Steak ×1"]), slow);
      expect(rows(el)).toEqual(["Steak ×1"]);
      expect(candidate(el)).toBeNull();
      expect(api.saveDraft).toHaveBeenCalledTimes(2);
    } finally {
      answer?.();
      await flush(el, 6);
    }
  }, 30_000);
});

describe("direct line editing authority", () => {
  const observation = () => {
    const { billId, editorVersion, draftId, draftRevision } = server.edit("wo-4");
    return { billId, editorVersion, draftId, draftRevision };
  };
  const change = () => ({
    lineNo: 1,
    lineName: "Beer",
    patch: { quantity: "2" },
    revision: 0,
    expectedEdit: observation(),
  });

  it("carries the shown observation in the line change", async () => {
    const updateOrderLine = vi
      .fn()
      .mockResolvedValue({ revision: 1, party: { id: "v1", revision: 4 } });
    const { el } = await mountApp({ updateOrderLine });
    const order = await openTable(el);
    const ask = change();
    emit(order, "change-line", ask);
    await flush(el);
    expect(updateOrderLine).toHaveBeenCalledExactlyOnceWith(
      "wo-4",
      1,
      { quantity: "2" },
      0,
      ask.expectedEdit,
      undefined,
    );
  });

  it("refreshes committed line facts after its own autosave without restoring the older bill observation", async () => {
    let answer!: (value: unknown) => void;
    const updateOrderLine = vi.fn(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { el } = await mountApp({ updateOrderLine });
    const order = await openTable(el);
    emit(order, "change-line", change());
    await flush(el);
    await tap(el, "Beer");
    await vi.waitFor(() => expect(tableOrder(el)!.billEdit?.editorVersion).toBe(1));
    const saved = tableOrder(el)!.billEdit;
    const reads = api.getTabLines.mock.calls.length;
    api.getTabLines.mockResolvedValue({ lines: [], revision: 5 });
    answer({ revision: 2, party: { id: "v1", revision: 4 } });
    await flush(el, 6);
    expect(api.getTabLines).toHaveBeenCalledTimes(reads + 1);
    expect(tableOrder(el)!.revision).toBe(5);
    expect(tableOrder(el)!.billEdit).toEqual(saved);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(api.takeOverDraft).not.toHaveBeenCalled();
  });

  it.each(["missing", "wrong bill", "old version", "old draft", "old draft revision"])(
    "sends nothing for a %s editing observation",
    async (kind) => {
      const updateOrderLine = vi.fn().mockResolvedValue({ revision: 1, party: null });
      const { el } = await mountApp({ updateOrderLine });
      const order = await openTable(el);
      const ask = change();
      const expectedEdit =
        kind === "missing"
          ? undefined
          : {
              ...ask.expectedEdit,
              ...(kind === "wrong bill" ? { billId: "wo-7" } : {}),
              ...(kind === "old version" ? { editorVersion: 7 } : {}),
              ...(kind === "old draft" ? { draftId: "old-draft" } : {}),
              ...(kind === "old draft revision" ? { draftRevision: 7 } : {}),
            };
      emit(order, "change-line", { ...ask, expectedEdit });
      await flush(el);
      expect(updateOrderLine).not.toHaveBeenCalled();
      expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
      expect(api.saveDraft).not.toHaveBeenCalled();
      expect(api.takeOverDraft).not.toHaveBeenCalled();
    },
  );

  it.each(["success", "refusal"])(
    "keeps a newer editor observation after a late line-edit %s",
    async (outcome) => {
      let answer!: (value: unknown) => void;
      let refuse!: (error: unknown) => void;
      const updateOrderLine = vi.fn(
        () =>
          new Promise((resolve, reject) => {
            answer = resolve;
            refuse = reject;
          }),
      );
      const { el } = await mountApp({ updateOrderLine });
      const order = await openTable(el);
      emit(order, "change-line", change());
      await flush(el);
      const refreshed = await server.listDrafts("v1");
      api.listDrafts.mockResolvedValue({
        ...refreshed,
        billEdits: refreshed.billEdits.map((edit) =>
          edit.billId === "wo-4" ? { ...edit, editorVersion: edit.editorVersion + 2 } : edit,
        ),
      });
      window.dispatchEvent(new Event("focus"));
      await flush(el, 6);
      const reads = api.getTabLines.mock.calls.length;
      if (outcome === "success") answer({ revision: 23, party: { id: "v1", revision: 23 } });
      else refuse({ code: "ticket.already_started" });
      await flush(el, 6);
      expect(updateOrderLine).toHaveBeenCalledOnce();
      expect(api.getTabLines).toHaveBeenCalledTimes(reads);
      expect(tableOrder(el)!.revision).not.toBe(23);
      expect(tableOrder(el)!.billEdit?.editorVersion).toBe(2);
      expect(tableOrder(el)!.changeRefusal).toBeNull();
      expect(banner(el)?.textContent ?? "").not.toContain(codeMessage("ticket.already_started"));
    },
  );

  it.each(["success", "refusal"])("ignores an old API's late line-edit %s", async (outcome) => {
    let answer!: (value: { revision: number; party: { id: string; revision: number } }) => void;
    let refuse!: (error: unknown) => void;
    const updateOrderLine = vi.fn(
      () =>
        new Promise((resolve, reject) => {
          answer = resolve;
          refuse = reject;
        }),
    );
    const { el } = await mountApp({ updateOrderLine });
    const order = await openTable(el);
    emit(order, "change-line", change());
    await flush(el);
    expect(updateOrderLine).toHaveBeenCalledOnce();
    el.api = { ...api } as unknown as TillApi;
    await flush(el, 6);
    const calls = api.getTabLines.mock.calls.length;
    if (outcome === "success") answer({ revision: 23, party: { id: "v1", revision: 23 } });
    else refuse({ code: "ticket.already_started" });
    await flush(el, 6);
    expect(api.getTabLines).toHaveBeenCalledTimes(calls);
    expect(tableOrder(el)!.revision).not.toBe(23);
    expect(tableOrder(el)!.changeRefusal).toBeNull();
    expect(banner(el)?.textContent ?? "").not.toContain(codeMessage("ticket.already_started"));
  });
});

describe("direct course and send editing authority", () => {
  const observation = () => {
    const { billId, editorVersion, draftId, draftRevision } = server.edit("wo-4");
    return { billId, editorVersion, draftId, draftRevision };
  };
  const actions = [
    {
      type: "set-line-course",
      method: "setLineCourse",
      detail: { lineNo: 1, courseId: null },
      args: ["wo-4", 1, null],
    },
    { type: "send-lines", method: "sendLines", detail: { lineNos: [1] }, args: ["wo-4", [1]] },
  ] as const;

  describe.each(actions)("$type", ({ type, method, detail, args }) => {
    it("carries the shown editing observation and reloads after the command", async () => {
      const write = vi.fn().mockResolvedValue(undefined);
      const { el } = await mountApp({ [method]: write });
      const order = await openTable(el);
      const expectedEdit = observation();
      const reads = api.getTabLines.mock.calls.length;
      emit(order, type, { ...detail, expectedEdit });
      await flush(el, 6);
      expect(write).toHaveBeenCalledExactlyOnceWith(
        ...args,
        expectedEdit,
        ...(type === "send-lines"
          ? [
              { submissionId: expect.any(String), expectedPartyRevision: 3 },
              { signal: expect.any(AbortSignal) },
            ]
          : []),
      );
      expect(api.getTabLines).toHaveBeenCalledTimes(reads + 1);
      expect(api.saveDraft).not.toHaveBeenCalled();
      expect(api.takeOverDraft).not.toHaveBeenCalled();
    });

    it.each(["missing", "wrong bill", "old version", "old draft", "old draft revision"])(
      "sends nothing for a %s observation",
      async (kind) => {
        const write = vi.fn().mockResolvedValue(undefined);
        const { el } = await mountApp({ [method]: write });
        const order = await openTable(el);
        const expectedEdit =
          kind === "missing"
            ? undefined
            : {
                ...observation(),
                ...(kind === "wrong bill" ? { billId: "wo-7" } : {}),
                ...(kind === "old version" ? { editorVersion: 7 } : {}),
                ...(kind === "old draft" ? { draftId: "old-draft" } : {}),
                ...(kind === "old draft revision" ? { draftRevision: 7 } : {}),
              };
        emit(order, type, { ...detail, expectedEdit });
        await flush(el, 6);
        expect(write).not.toHaveBeenCalled();
        expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
        expect(api.saveDraft).not.toHaveBeenCalled();
        expect(api.takeOverDraft).not.toHaveBeenCalled();
      },
    );

    it.each(["success", "refusal"])(
      "ignores a late %s after an API replacement",
      async (outcome) => {
        let answer!: () => void;
        let refuse!: (error: unknown) => void;
        const write = vi.fn(
          () =>
            new Promise<void>((resolve, reject) => {
              answer = resolve;
              refuse = reject;
            }),
        );
        const { el } = await mountApp({ [method]: write });
        const order = await openTable(el);
        emit(order, type, { ...detail, expectedEdit: observation() });
        await flush(el);
        expect(write).toHaveBeenCalledOnce();
        el.api = { ...api } as unknown as TillApi;
        await flush(el, 6);
        const reads = api.getTabLines.mock.calls.length;
        if (outcome === "success") answer();
        else refuse({ code: "ticket.already_started" });
        await flush(el, 6);
        expect(api.getTabLines).toHaveBeenCalledTimes(reads);
        expect(banner(el)?.textContent ?? "").not.toContain(codeMessage("ticket.already_started"));
      },
    );

    it.each(["success", "refusal"])(
      "keeps a newer editor observation after a late %s",
      async (outcome) => {
        let answer!: () => void;
        let refuse!: (error: unknown) => void;
        const write = vi.fn(
          () =>
            new Promise<void>((resolve, reject) => {
              answer = resolve;
              refuse = reject;
            }),
        );
        const { el } = await mountApp({ [method]: write });
        const order = await openTable(el);
        emit(order, type, { ...detail, expectedEdit: observation() });
        await flush(el);
        expect(write).toHaveBeenCalledOnce();
        const refreshed = await server.listDrafts("v1");
        api.listDrafts.mockResolvedValue({
          ...refreshed,
          billEdits: refreshed.billEdits.map((edit) =>
            edit.billId === "wo-4" ? { ...edit, editorVersion: edit.editorVersion + 2 } : edit,
          ),
        });
        window.dispatchEvent(new Event("focus"));
        await flush(el, 6);
        const reads = api.getTabLines.mock.calls.length;
        if (outcome === "success") answer();
        else refuse({ code: "ticket.already_started" });
        await flush(el, 6);
        expect(api.getTabLines).toHaveBeenCalledTimes(reads);
        expect(tableOrder(el)!.billEdit?.editorVersion).toBe(2);
        expect(banner(el)?.textContent ?? "").not.toContain(codeMessage("ticket.already_started"));
      },
    );
  });
});

describe("held-line move editing authority", () => {
  const source = () => {
    const { billId, editorVersion, draftId, draftRevision } = server.edit("wo-7");
    return { billId, editorVersion, draftId, draftRevision };
  };
  const detail = () => ({
    lineId: "other-line",
    quantity: "2.000",
    target: { groupId: "g4" },
    expectedEdits: [source()],
  });
  async function chooseSourceBill(el: TillApp, order: TillTableOrderScreen) {
    expect(order.shadowRoot!.querySelector('[data-move-line="other-line"]')).toBeNull();
    await switchToBill(order, "wo-7");
    await flush(el, 6);
    expect(tableOrder(el)!.orderId).toBe("wo-7");
  }
  async function opening(
    write: ReturnType<typeof vi.fn>,
    formFactor: FormFactor = drillFormFactor,
  ) {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue(till()),
      moveLinesToGroup: write,
      listGroups: vi.fn().mockResolvedValue({
        revision: 3,
        groups: [orderGroup("g3", 3, "held"), orderGroup("g4", 4, "held")],
        printProblems: [],
      }),
      readCurrentOrders: vi.fn().mockResolvedValue(
        current({
          revision: 3,
          groups: [
            currentGroup("g3", 3, "held", [
              row("other-line", "Other bill dish", "2.000", {
                workingOrderId: "wo-7",
                released: false,
              }),
            ]),
          ],
          ungrouped: [],
          reminder: null,
        }),
      ),
      getPartyBills: vi.fn().mockResolvedValue(
        ["wo-4", "wo-7"].map((workingOrderId, index) => ({
          workingOrderId,
          revision: 0,
          invoiceType: "F2",
          recipient: null,
          partyId: "v1",
          label: null,
          status: "open",
          total: "4.00",
          outstanding: "4.00",
          hasPayments: false,
          receiptAvailable: false,
          billNumber: index + 1,
          billName: null,
        })),
      ),
      smallScreen: formFactor !== "till",
    });
    return { el, order: await openTable(el) };
  }

  it.each([drillFormFactor, orderTabFormFactor])(
    "the retained move command carries only the source bill on the %s screen",
    async (formFactor) => {
      const write = vi.fn().mockResolvedValue({ revision: 4 });
      const { el, order } = await opening(write, formFactor);
      await chooseSourceBill(el, order);
      expect(order.shadowRoot!.querySelector('[data-move-line="other-line"]')).toBeNull();
      emit(order, "move-group-line", detail());
      await flush(el, 6);
      expect(write).toHaveBeenCalledExactlyOnceWith(
        "v1",
        [{ lineId: "other-line", quantity: "2.000" }],
        { groupId: "g4" },
        {
          submissionId: expect.any(String),
          expectedPartyRevision: 3,
          expectedEdits: [{ billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null }],
        },
      );
      expect(api.saveDraft).not.toHaveBeenCalled();
      expect(api.takeOverDraft).not.toHaveBeenCalled();
    },
  );

  it.each([
    "missing",
    "empty",
    "wrong bill",
    "old version",
    "old draft",
    "old draft revision",
    "extra bill",
    "duplicate bill",
    "unknown line",
  ])("sends no move for a %s observation", async (kind) => {
    const write = vi.fn().mockResolvedValue({ revision: 4 });
    const { el, order } = await opening(write);
    const expectedEdits =
      kind === "missing"
        ? undefined
        : kind === "empty"
          ? []
          : [
              {
                ...source(),
                ...(kind === "wrong bill" ? { billId: "wo-4" } : {}),
                ...(kind === "old version" ? { editorVersion: 7 } : {}),
                ...(kind === "old draft" ? { draftId: "old-draft" } : {}),
                ...(kind === "old draft revision" ? { draftRevision: 7 } : {}),
              },
              ...(kind === "extra bill"
                ? [{ billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null }]
                : kind === "duplicate bill"
                  ? [source()]
                  : []),
            ];
    emit(order, "move-group-line", {
      ...detail(),
      ...(kind === "unknown line" ? { lineId: "unknown" } : {}),
      expectedEdits,
    });
    await flush(el, 6);
    expect(write).not.toHaveBeenCalled();
    expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
    expect(api.saveDraft).not.toHaveBeenCalled();
    expect(api.takeOverDraft).not.toHaveBeenCalled();
  });

  it("refuses a retained move command whose captured source observation changed", async () => {
    const write = vi.fn().mockResolvedValue({ revision: 4 });
    const { el, order } = await opening(write);
    await chooseSourceBill(el, order);
    const opened = detail();
    const refreshed = await server.listDrafts("v1");
    api.listDrafts.mockResolvedValue({
      ...refreshed,
      billEdits: refreshed.billEdits.map((edit) =>
        edit.billId === "wo-7" ? { ...edit, editorVersion: edit.editorVersion + 2 } : edit,
      ),
    });
    window.dispatchEvent(new Event("focus"));
    await flush(el, 6);
    emit(order, "move-group-line", opened);
    await flush(el, 6);
    expect(write).not.toHaveBeenCalled();
    expect(banner(el)?.textContent).toContain(codeMessage("draft.out_of_date"));
  });

  it.each(["success", "refusal"])(
    "ignores a late move %s after an API replacement",
    async (outcome) => {
      let answer!: (value: { revision: number }) => void;
      let refuse!: (error: unknown) => void;
      const write = vi.fn(
        () =>
          new Promise((resolve, reject) => {
            answer = resolve;
            refuse = reject;
          }),
      );
      const { el, order } = await opening(write);
      emit(order, "move-group-line", detail());
      await flush(el);
      expect(write).toHaveBeenCalledOnce();
      el.api = { ...api } as unknown as TillApi;
      await flush(el, 6);
      const reads = api.getTabLines.mock.calls.length;
      if (outcome === "success") answer({ revision: 25 });
      else refuse({ code: "group.not_held" });
      await flush(el, 6);
      expect(api.getTabLines).toHaveBeenCalledTimes(reads);
      expect(tableOrder(el)!.party?.revision).not.toBe(25);
      expect(banner(el)?.textContent ?? "").not.toContain(codeMessage("group.not_held"));
    },
  );
});

describe("automatic saved-draft routing", () => {
  it.each(["till", "phone-portrait"] as const)(
    "checks the %s's saved lines and shows routing warnings before Send",
    async (formFactor) => {
      const askDraftDeadEnds = vi.fn(async (_partyId: string, _draftId: string, ids: string[]) => ({
        sends: true,
        deadEnds: [
          {
            key: ids[0]!,
            name: "Beer",
            quantity: "1",
            stationId: "bar",
            stationName: "Bar",
            why: "closed",
          },
        ],
        stations: [{ id: "kitchen", name: "Kitchen", open: true }],
      }));
      const { el } = await mountApp({
        askDraftDeadEnds,
        getTill: vi.fn().mockResolvedValue(till()),
        smallScreen: formFactor !== "till",
      });
      await openTable(el);
      await tap(el, "Beer");
      await expect.poll(() => askDraftDeadEnds.mock.calls.length, { timeout: 2000 }).toBe(1);
      const saved = server.drafts[0]!;
      expect(askDraftDeadEnds).toHaveBeenCalledWith(
        "v1",
        saved.id,
        [saved.lines[0]!.id],
        expect.any(Object),
      );
      await expect
        .poll(() => tableOrder(el)!.shadowRoot!.querySelector("[data-draft-routing-warning]"))
        .not.toBeNull();
      expect(api.saveDraft).toHaveBeenCalledOnce();
      expect(api.submitDraft).not.toHaveBeenCalled();
      expect(rows(el)).toEqual(["Beer ×1"]);
      expect(tableOrder(el)!.shadowRoot!.querySelector("[data-draft-preview]")).toBeNull();
    },
  );
});

describe("direct New order actions", () => {
  it.each(["send-all", "fire-selected"] as const)(
    "keeps %s locked through native repeated presses until the submit answers",
    async (kind) => {
      let answer!: () => void;
      const waiting = new Promise<void>((resolve) => (answer = resolve));
      let started!: () => void;
      const entered = new Promise<void>((resolve) => (started = resolve));
      const submitDraft = vi.fn(async (...args: Parameters<TillApi["submitDraft"]>) => {
        started();
        await waiting;
        return server.submitDraft(args[0], args[1], args[2]);
      });
      const { el } = await mountApp({ submitDraft });
      try {
        await openTable(el);
        await tap(el, "Beer");
        await tap(el, "Steak");
        draft(el).setLinePlaces([0], { kind: "new", slot: 1 }, { from: 1 });
        await expect.poll(() => tableOrder(el)!.billEdit?.draftRevision).toBe(1);
        const order = tableOrder(el)!;
        const outbox = draft(el);
        const before = [...outbox.lines];
        const saved = structuredClone(server.drafts);
        const root = order.shadowRoot!;
        await showView(order, "order");
        if (kind === "fire-selected")
          await pressTick(
            [...root.querySelectorAll<HTMLElement>("[data-draft-select]")].find((row) =>
              row.getAttribute("aria-label")!.includes("Steak"),
            )!,
          );
        const action = root.querySelector<HTMLElement>(`[data-draft-action="${kind}"]`)!;
        pastEarlyPress();
        await userEvent.dblClick(action);
        await entered;
        await flush(el);

        expect(submitDraft).toHaveBeenCalledOnce();
        expect(outbox.sending).toBe(true);
        expect(outbox.lines).toEqual(before);
        expect(outbox.lines.every((line, index) => line === before[index])).toBe(true);
        expect(server.drafts).toEqual(saved);
        const native = (selector: string) =>
          root
            .querySelector<HTMLElement>(selector)!
            .shadowRoot!.querySelector<HTMLButtonElement>("button")!;
        const shown =
          kind === "send-all"
            ? ['[data-draft-action="send-all"]']
            : ['[data-draft-action="fire-selected"]', "[data-draft-move]", "[data-selected-bin]"];
        for (const selector of shown) expect(native(selector).disabled).toBe(true);
        await userEvent.click(native(`[data-draft-action="${kind}"]`), { force: true });
        await flush(el);
        expect(submitDraft).toHaveBeenCalledOnce();
        expect(outbox.lines).toEqual(before);
        expect(server.drafts).toEqual(saved);

        answer();
        await expect.poll(() => outbox.sending).toBe(false);
        await flush(el);
        expect(submitDraft).toHaveBeenCalledOnce();
        expect(banner(el)).toBeNull();
        expect(outbox.lines.map((line) => `${line.product.name} ×${line.quantity}`)).toEqual(
          kind === "send-all" ? [] : ["Beer ×1"],
        );
        expect(savedLines()).toEqual(kind === "send-all" ? [] : ["offer-beer ×1"]);
        expect(submitDraft.mock.calls[0]![2].groups).toEqual(
          kind === "send-all"
            ? [
                { release: "hold", lineIds: ["line-2"] },
                { release: "hold", lineIds: ["line-3"] },
              ]
            : [{ release: "fire", lineIds: ["line-3"] }],
        );
        if (kind === "fire-selected") {
          await expect.poll(() => root.querySelector("[data-selection-foot]")).toBeNull();
          expect(native('[data-draft-action="send-all"]').disabled).toBe(false);
          pastEarlyPress();
          await userEvent.click(root.querySelector<HTMLElement>('[data-draft-action="send-all"]')!);
          await expect.poll(() => outbox.lineCount).toBe(0);
          expect(submitDraft).toHaveBeenCalledTimes(2);
          expect(submitDraft.mock.calls[1]![2].groups).toEqual([
            { release: "hold", lineIds: ["line-2"] },
          ]);
          expect(server.drafts).toEqual([]);
        }
      } finally {
        answer();
        await flush(el);
      }
    },
  );

  it("keeps a saved selection and its Move window through an unchanged focus refresh", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await userEvent.click(
      [...browser(el)!.shadowRoot!.querySelectorAll<HTMLElement>("wt-button")].find(
        (button) => button.querySelector(".name")?.textContent === "Beer",
      )!,
    );
    draft(el).setLinePlaces([0], { kind: "new", slot: 1 });
    await expect.poll(() => api.saveDraft.mock.calls.length).toBe(1);
    await expect.poll(() => tableOrder(el)!.billEdit?.draftRevision).toBe(1);
    const [selected] = draft(el).lines;
    expect(selected!.place).toEqual({ kind: "new", slot: 1 });
    const screen = tableOrder(el)!.shadowRoot!;
    await showView(tableOrder(el)!, "order");
    const tick = screen.querySelector<HTMLElement>("[data-draft-select]")!;
    await pressTick(tick);
    expect(tick.getAttribute("aria-checked")).toBe("true");
    pastEarlyPress();
    await userEvent.click(screen.querySelector<HTMLElement>("[data-draft-move]")!);
    const move = screen.querySelector<HTMLElement & { open: boolean }>("[data-draft-move-sheet]")!;
    expect(move.open).toBe(true);
    const reads = api.listDrafts.mock.calls.length;

    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => api.listDrafts.mock.calls.length).toBe(reads + 1);
    await flush(el, 6);

    expect(draft(el).lines[0]).toBe(selected);
    expect(screen.querySelector("[data-draft-select]")!.getAttribute("aria-checked")).toBe("true");
    expect(move.open).toBe(true);
    await moveSheetShown(screen);
    await userEvent.click(move.querySelector<HTMLElement>('[data-draft-move-to="new"]')!);
    await moveSheetShown(screen, false);
    await flush(el);
    expect(draft(el).lines[0]!.place).toEqual({ kind: "new", slot: 2 });
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(api.takeOverDraft).not.toHaveBeenCalled();
  });

  async function direct(el: TillApp, kind: "send-all" | "fire-selected") {
    pastEarlyPress();
    tableOrder(el)!
      .shadowRoot!.querySelector<HTMLElement>(`[data-draft-action="${kind}"]`)!
      .click();
    await flush(el, 6);
  }
  it("sends without a preview and empties the saved outbox only after the accepted response", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Steak");
    draft(el).setLinePlaces([0], { kind: "new", slot: 1 }, { from: 1 });
    const outbox = draft(el);
    await direct(el, "send-all");
    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(api.submitDraft.mock.calls[0]![2].groups).toEqual([
      { release: "hold", lineIds: ["line-2"] },
      { release: "hold", lineIds: ["line-3"] },
    ]);
    expect(outbox.lineCount).toBe(0);
    expect(server.drafts).toEqual([]);
  });
  it("fires only the ticked saved row and retains the unticked dish and its bill", async () => {
    const { el } = await mountApp();
    await openTable(el);
    await tap(el, "Beer");
    await tap(el, "Steak");
    await toggle(el, "Steak");
    await direct(el, "fire-selected");
    expect(api.submitDraft).toHaveBeenCalledOnce();
    expect(api.submitDraft.mock.calls[0]![2].groups).toEqual([
      { release: "fire", lineIds: ["line-3"] },
    ]);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(server.drafts[0]!.billId).toBe("wo-4");
    expect(savedLines()).toEqual(["offer-beer ×1"]);
  });
  it("a direct send refused station.no_default says no station can make the dish", async () => {
    const { el } = await mountApp({
      submitDraft: vi.fn().mockRejectedValue({ code: "station.no_default", status: 409 }),
    });
    await openTable(el);
    await tap(el, "Beer");
    await direct(el, "send-all");
    await expect
      .poll(() => banner(el)?.textContent ?? "")
      .toContain(codeMessage("station.no_default"));
  });

  it("a send refused because the reopened bill's receipt is from an earlier day says so", async () => {
    const submitDraft = vi.fn().mockRejectedValue({ code: "bill.reopened_away", status: 409 });
    const { el } = await mountApp({ submitDraft });
    await openTable(el);
    await tap(el, "Beer");
    await direct(el, "send-all");
    expect(submitDraft).toHaveBeenCalledOnce();
    await expect
      .poll(() => banner(el)?.textContent ?? "")
      .toContain(codeMessage("bill.reopened_away"));
  });

  it("refreshes routing warnings after a refused direct send, without preview or automatic resubmission", async () => {
    let refused = false;
    const submitDraft = vi.fn(async () => {
      refused = true;
      throw { code: "station.no_replacement" };
    });
    const askDraftDeadEnds = vi.fn(async (_party: string, _draft: string, ids: string[]) => ({
      sends: true,
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
      deadEnds: refused
        ? [
            {
              key: ids[0]!,
              name: "Beer",
              quantity: "1",
              stationId: "bar",
              stationName: "Bar",
              why: "closed",
            },
          ]
        : [],
    }));
    const { el } = await mountApp({ submitDraft, askDraftDeadEnds });
    await openTable(el);
    await tap(el, "Beer");
    await expect.poll(() => askDraftDeadEnds.mock.calls.length).toBe(1);
    await direct(el, "send-all");
    await expect
      .poll(() => tableOrder(el)!.shadowRoot!.querySelector("[data-draft-routing-warning]"))
      .not.toBeNull();
    expect(submitDraft).toHaveBeenCalledOnce();
    expect(askDraftDeadEnds).toHaveBeenCalledTimes(2);
    expect(rows(el)).toEqual(["Beer ×1"]);
    expect(savedLines()).toEqual(["offer-beer ×1"]);
    expect(tableOrder(el)!.shadowRoot!.querySelector("[data-draft-preview]")).toBeNull();
  });
  it("retains the whole outbox and sends nothing when its save is refused", async () => {
    const { el } = await mountApp({
      saveDraft: vi.fn().mockRejectedValue({ code: "draft.out_of_date", status: 409 }),
    });
    await openTable(el);
    await tap(el, "Beer");
    await direct(el, "send-all");
    expect(api.submitDraft).not.toHaveBeenCalled();
    expect(retainedCandidate(el)?.lines.map((line) => [line.product.name, line.quantity])).toEqual([
      ["Beer", "1"],
    ]);
    expect(banner(el)).not.toBeNull();
  });
});

describe("native app phone order view with mixed dish families", () => {
  for (const locale of ["en", "es"] as const)
    for (const theme of ["light", "dark"] as const)
      for (const width of [360, 390]) {
        it(`${locale}, ${theme}, ${width}px retains saved fresh lines and placement across Menu, and a tick through a focus refresh`, async () => {
          const oldWidth = innerWidth,
            oldHeight = innerHeight;
          await page.viewport(width, 900);
          const menu = zoneOffers("v1");
          menu.offers[0]!.courseId = null;
          menu.offers[1]!.unit = {
            ...unit,
            id: "unit-weight",
            name: { en: "Kilogram", es: spanishKilogram },
            abbreviation: { en: "kg", es: "kg" },
            precision: 3,
          };
          menu.offers[2]!.offeredModifiers = [
            {
              kind: "extras",
              id: "sauces",
              name: "Sauces",
              customerName: null,
              kitchenName: null,
              minPicks: 0,
              maxPicks: null,
              items: [
                {
                  presentation: {
                    name: "Sauce",
                    customerName: null,
                    kitchenName: null,
                    variantName: null,
                    variantCustomerName: null,
                    variantKitchenName: null,
                  },
                  productId: "sauce",
                  name: "Sauce",
                  image: null,
                  available: true,
                  customerName: null,
                  kitchenName: null,
                  price: "0.25",
                  portion: "1",
                  unit,
                  maxQuantity: 3,
                  preselected: false,
                  addAllergens: null,
                  suitableFor: [],
                },
              ],
            },
          ];
          const fresh = (
            id: string,
            menuItemId: string,
            quantity: string,
            slot: number,
          ): import("./api/drafts-api.js").FreshDraftLine => ({
            id,
            menuItemId,
            quantity,
            sourceLineId: null,
            source: null,
            variantId: null,
            menuVersionId: "v1",
            options: [],
            extras: [],
            note: null,
            courseId: null,
            makeAt: null,
            noMerge: false,
            unavailable: false,
            slot,
            joinGroupId: null,
            afterGroupId: null,
          });
          const source: import("./api/kitchen-api.js").TabLine = {
            customerName: "Customer name",
            changesAfterSending: null,
            id: "review-source",
            name: "Recorded dish",
            lineNo: 1,
            productId: "retired-product",
            menuItemId: null,
            parentProductId: null,
            quantity: "2.000",
            unitPrecision: 0,
            unitPriceGross: "3.25",
            groupId: null,
            stationId: null,
            movable: true,
            servedAt: null,
            courseId: null,
            sentAt: null,
            firedAt: null,
            state: null,
            note: "Recorded note",
            listId: null,
          };
          const extra: import("./api/kitchen-api.js").TabLine = {
            ...source,
            id: "review-source-extra",
            lineNo: 2,
            parentLineNo: 1,
            name: "Recorded cheese",
            productId: "retired-cheese",
            unitPriceGross: "0.75",
            note: null,
            listId: "toppings",
          };
          server.drafts.push({
            id: "review-draft",
            partyId: "v1",
            billId: "wo-4",
            ownerId: "p1",
            ownerName: "Ana",
            revision: 2,
            takenOverFrom: null,
            lines: [
              fresh("review-beer", "offer-beer", "2", 0),
              {
                ...fresh("review-flan", "offer-flan", "1", 1),
                extras: [{ listId: "sauces", picks: [{ productId: "sauce", quantity: 3 }] }],
              },
              fresh("review-weight", "offer-steak", "0.375", 1),
            ],
          });
          const savedBefore = structuredClone(server.drafts);
          try {
            const { el, host } = await mountApp(
              {
                smallScreen: true,
                listZoneOffers: vi.fn().mockResolvedValue(menu),
                getTabLines: vi.fn().mockResolvedValue({
                  lines: [source, extra],
                  revision: 0,
                }),
              },
              undefined,
              theme,
            );
            await flush(el);
            await signIn(el);
            setLocale(locale);
            emit(shell(el), "screen-select", { screen: "floor" });
            await flush(el);
            await userEvent.click(await revealTable4(el, true));
            await expect.poll(() => tableOrder(el)?.draftStore?.lines.length).toBe(3);
            const order = tableOrder(el)!;
            const q = (selector: string) => order.shadowRoot!.querySelector<HTMLElement>(selector)!;
            await expect.poll(() => shownView(order)).toBe("order");
            const originalRows = [...draft(el).lines];
            const before = structuredClone(draft(el).lines);
            expect(innerWidth).toBe(width);
            expect(rows(el)).toEqual(["Beer ×2", "Flan ×1", "Steak ×0.375"]);
            const shownRows = rows(el);
            expect(q("[data-browsing]").checkVisibility()).toBe(false);
            expect(q("[data-draft-pane]").checkVisibility()).toBe(true);
            await showView(order, "order");
            await expect.poll(() => q("[data-draft-pane]").checkVisibility()).toBe(true);
            expect(
              [...order.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-group]")].map(
                (group) => group.dataset.draftGroup,
              ),
            ).toEqual(["fire", "new:1"]);
            expect(draftRow(order, 2)!.querySelector(".row-qty")!.textContent).toContain(
              locale === "es" ? "0,375" : "0.375",
            );
            expect(draft(el).lines[1]!.extras).toEqual([
              expect.objectContaining({ productId: "sauce", quantity: 3 }),
            ]);
            expect(order.lines).toEqual([source, extra]);
            await pressTick(q('[data-draft-select="0"]'));
            await flush(el);
            const reads = api.listDrafts!.mock.calls.length;
            window.dispatchEvent(new Event("focus"));
            await expect.poll(() => api.listDrafts!.mock.calls.length).toBeGreaterThan(reads);
            await flush(el);
            expect(q('[data-draft-select="0"]').getAttribute("aria-checked")).toBe("true");
            for (let index = 0; index < originalRows.length; index++)
              expect(draft(el).lines[index]).toBe(originalRows[index]);
            expect(draft(el).lines).toEqual(before);
            const menuButton = page
              .elementLocator(shell(el))
              .getByRole("button", { name: t("table.view_menu"), exact: true });
            expect(order.shadowRoot!.querySelector('[data-foot="menu"]')).toBeNull();
            pastEarlyPress();
            await menuButton.click();
            await flush(el);
            expect(shownView(order)).toBe("order");
            expect(q('[data-draft-select="0"]').getAttribute("aria-checked")).toBe("true");
            await expectNoA11yViolations(host);
            await page.screenshot({
              path: `__screenshots__/a773-app-order-view-${locale}-${theme}-${width}.png`,
            });
            await cancelSelecting(order);
            pastEarlyPress();
            await menuButton.click();
            await expect.poll(() => q("[data-browsing]").checkVisibility()).toBe(true);
            expect(q("[data-draft-pane]").checkVisibility()).toBe(false);
            expect(draft(el).lines).toEqual(before);
            expect(server.drafts).toEqual(savedBefore);
            expect(api.saveDraft).not.toHaveBeenCalled();
            expect(api.submitDraft).not.toHaveBeenCalled();
            expect(api.takeOverDraft).not.toHaveBeenCalled();
            expect(banner(el)).toBeNull();
            await expectNoA11yViolations(host);
            await page.screenshot({
              path: `__screenshots__/a773-app-back-${locale}-${theme}-${width}.png`,
            });
            pastEarlyPress();
            await showView(order, "order");
            await expect.poll(() => q("[data-draft-pane]").checkVisibility()).toBe(true);
            expect(q('[data-draft-select="0"]').getAttribute("aria-checked")).toBe("false");
            expect(draft(el).lines).toEqual(before);
            for (let index = 0; index < originalRows.length; index++)
              expect(draft(el).lines[index]).toBe(originalRows[index]);
            expect(draft(el).lines).toHaveLength(originalRows.length);
            expect(rows(el)).toEqual(shownRows);
            expect(api.submitDraft).not.toHaveBeenCalled();
          } finally {
            cleanupWidgets();
            setLocale("en");
            await page.viewport(oldWidth, oldHeight);
          }
        });
      }
});

it.each(["reducing", "adding"])(
  "locks the recovered invoice draft after a %s save and keeps its paid notice after Done",
  async (kind) => {
    const previousLocale = currentLocale();
    try {
      const { el } = await mountApp({
        getFiledTicket: vi.fn().mockResolvedValue(invoiceOf("120.00")),
        getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
      });
      await openTable(el);
      press(el, "Beer");
      press(el, "Beer");
      await vi.waitFor(() => expect(server.drafts[0]?.lines[0]?.quantity).toBe("2"));
      api.saveDraft.mockRejectedValue({ code: "bill.paid", status: 409 });
      api.getBillBalance.mockResolvedValue(
        balanceOf({ status: "settled", outstanding: "0.00", received: "120.00" }),
      );
      api.getPartyBills.mockResolvedValue([
        partyBillOf("v1", "wo-4", 1, {
          status: "settled",
          total: "120.00",
          outstanding: "0.00",
          hasPayments: true,
        }),
      ]);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      if (kind === "reducing") draft(el).setLineQuantity(0, "1");
      else press(el, "Beer");
      await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS);
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull();
      expect(api.getFiledTicket).toHaveBeenCalledWith("wo-4");
      expect(
        el.shadowRoot!.querySelector("till-settlement-document-dialog")!.result.invoiceNumber,
      ).toBe("F-0007");
      expect(banner(el)?.textContent).toContain(codeMessage("bill.paid"));
      expect(draft(el).editsLocked).toBe(true);
      el.shadowRoot!.querySelector("till-settlement-document-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("[data-settlement-done]")!
        .click();
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBeNull();
      expect(banner(el)?.textContent).toContain(codeMessage("bill.paid"));
      expect(draft(el).lines.map((line) => line.quantity)).toEqual(
        kind === "reducing" ? ["1"] : ["3"],
      );
      await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DELAY_MS);
      expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).toBeNull();
      expect(api.getFiledTicket).toHaveBeenCalledOnce();
      expect(api.saveDraft).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
      setLocale(previousLocale);
    }
  },
);

it("a new dish's save refused because the reopened bill's receipt is from an earlier day says so", async () => {
  const saveDraft = vi.fn().mockRejectedValue({ code: "bill.reopened_away", status: 409 });
  const { el } = await mountApp({ saveDraft });
  await openTable(el);

  press(el, "Beer");

  await vi.waitFor(() => expect(saveDraft).toHaveBeenCalled());
  await expect
    .poll(() => banner(el)?.textContent ?? "")
    .toContain(codeMessage("bill.reopened_away"));
});

it("an unsent dish's save refused because a discount on the bill no longer applies asks Check the discount", async () => {
  const saveDraft = vi.fn(server.saveDraft).mockRejectedValueOnce({
    code: "adjustment.no_longer_applies",
    status: 409,
    workingOrderId: "wo-4",
    discounts: [
      {
        discountId: "d-50",
        why: "set_menu_gone",
        on: { kind: "set_menu", targetName: "Set lunch" },
        action: "discount_percent",
        percentBp: 5000,
        amount: null,
      },
    ],
  });
  const { el } = await mountApp({ saveDraft });
  await openTable(el);
  const sheet = () => el.shadowRoot!.querySelector("till-discounts-check-dialog");

  press(el, "Beer");

  await vi.waitFor(() => expect(saveDraft).toHaveBeenCalled());
  await vi.waitFor(() => expect(sheet()).not.toBeNull());
  await sheet()!.updateComplete;
  expect(sheet()!.shadowRoot!.querySelector("[data-check-sentence]")!.textContent).toContain(
    "Set lunch",
  );
  expect(banner(el), "the sheet alone says what went wrong").toBeNull();
});

it("Send refused at its save because a discount on the bill no longer applies asks Check the discount alone", async () => {
  const saveDraft = vi.fn(server.saveDraft).mockRejectedValueOnce(setLunchGone("wo-4"));
  const { el } = await mountApp({ saveDraft });
  await openTable(el);

  // Held, so the edit is saved by Send and never first by its own timer.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  press(el, "Beer");
  await act(el, "send-all");

  await vi.waitFor(() => expect(checkSheet(el)).not.toBeNull());
  expect(saveDraft).toHaveBeenCalledOnce();
  expect(api.submitDraft).not.toHaveBeenCalled();
  await flush(el, 6);
  expect(banner(el), "the sheet alone says what went wrong").toBeNull();
});

it("Send refused because a discount on the bill no longer applies asks Check the discount, and the dish stays unsent", async () => {
  const submitDraft = vi.fn(server.submitDraft).mockRejectedValueOnce(setLunchGone("wo-4"));
  const { el } = await mountApp({ submitDraft });
  await openTable(el);
  await tap(el, "Beer");
  await vi.waitFor(() => expect(server.drafts[0]?.lines).toHaveLength(1));

  await act(el, "send-all");

  await vi.waitFor(() => expect(checkSheet(el)).not.toBeNull());
  await checkSheet(el)!.updateComplete;
  const inSheet = (selector: string) =>
    checkSheet(el)!.shadowRoot!.querySelector(selector)!.textContent!.trim();
  expect(submitDraft).toHaveBeenCalledOnce();
  expect(inSheet("[data-check-heading]")).toBe("Check the discount");
  expect(inSheet("[data-check-sentence]")).toBe(
    "The 50% off the Set lunch no longer applies: that set menu is no longer on the bill.",
  );
  expect(banner(el), "the sheet alone says what went wrong").toBeNull();
  expect(rows(el)).toEqual(["Beer ×1"]);
});

it("an unsent dish's save refused for a bill other than the one shown says the code's words, with no sheet", async () => {
  const saveDraft = vi.fn(server.saveDraft).mockRejectedValueOnce(setLunchGone("wo-elsewhere"));
  const { el } = await mountApp({ saveDraft });
  await openTable(el);

  press(el, "Beer");

  await vi.waitFor(() => expect(saveDraft).toHaveBeenCalled());
  await vi.waitFor(() =>
    expect(banner(el)?.textContent).toContain(codeMessage("adjustment.no_longer_applies")),
  );
  expect(checkSheet(el)).toBeNull();
});

const checkSheet = (el: TillApp) => el.shadowRoot!.querySelector("till-discounts-check-dialog");
const setLunchGone = (workingOrderId: string) => ({
  code: "adjustment.no_longer_applies",
  status: 409,
  workingOrderId,
  discounts: [
    {
      discountId: "d-50",
      why: "set_menu_gone",
      on: { kind: "set_menu", targetName: "Set lunch" },
      action: "discount_percent",
      percentBp: 5000,
      amount: null,
    },
  ],
});
