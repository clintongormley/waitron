import { burgerLine } from "../test/sent-row-fixtures.js";
import { liveReadFixture } from "../test/live-connection.js";
import { BUILD_CHANGED_EVENT } from "@waitron/diagnostics";
import { applyTokens } from "@waitron/ui";
import { allZones, chooseRoom, navigate } from "../test/floor-navigation.js";
import { deferred } from "../test/clock-app.js";
import { html } from "lit";
import { bill as menuBill } from "../test/set-menu-widgets.js";
import {
  balanceOf,
  paymentOf,
  completedBillRefund,
  openCollectionPay,
} from "../test/bill-pay-app.js";
import { appText } from "../test/order-refusal.js";
import {
  equipmentItem,
  roleOf,
  BAR_PRINTER,
  receiptPrinterEquipment,
} from "../test/pay-equipment-fixtures.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import type { TillFindBillScreen } from "./screens/till-find-bill-screen.js";
import {
  billOptions,
  billRow,
  transactionRow,
  listPage,
  openPage,
  resolvedDates,
} from "../test/find-bill-fixtures.js";
import type { WtChoiceTile, WtCombobox } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { formatClockTime, formatMoney, formatRecentMinute } from "@waitron/shared";
import {
  expectNoA11yViolations,
  pageAt,
  quantityButton,
  resetPage,
  startCounterBasket,
} from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { currentLocale, fill, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillApi } from "./api/client.js";
import type { HeldOrderSummary } from "./api/orders-api.js";
import type { InvoiceDeliveryStatus } from "./api/invoice-delivery-api.js";
import type { PayOutcome, TillSaleResult } from "./api/payments-api.js";
import type { ZoneOffers } from "./api/menu-api.js";
import {
  coffee,
  counter,
  counterBody,
  currentApi,
  defaultMenu,
  emit,
  fixtureOffers,
  flush,
  lock,
  mountApp,
  saleResult,
  shell,
  stubApi,
  tenderPay,
  till,
  toCounter,
} from "../test/till-app-fixture.js";
import {
  alertShown,
  floor,
  floorZone,
  openTable,
  counterOrderAfterCard,
  sendCounterAndReopen,
  ticket,
  printAgain,
  selectTab,
  tableOrder,
  openCounterLine,
  counterFloor,
  toTableOrder,
} from "../test/till-app-shared.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";

usePressClock();

describe("A737 Find a bill page", () => {
  const selectedTab = (el: TillApp) =>
    shell(el)!.shadowRoot!.querySelector('[data-floor-bar] > [aria-current="page"]');
  const pageOf = (el: TillApp) =>
    el.shadowRoot!.querySelector<TillFindBillScreen>("till-find-bill-screen");
  const refusedEmail = {
    id: "d1",
    medium: "email",
    designation: "original",
    status: "failed",
    failureCode: "transport_failed",
    requestedAt: "2026-08-05T12:35:00.000Z",
    at: "2026-08-05T12:35:01.000Z",
    personId: "p1",
    printerHold: null,
    lateSuccess: false,
    invoiceRecipientEmail: "guest@example.test",
  } as const;
  const emailDeliveryStatus = {
    current: refusedEmail,
    originalCompleted: false,
    originalPrinterId: null,
    actions: { email: null, print: null, receiptInstead: null, retryOriginal: { medium: "email" } },
    history: [refusedEmail],
  } satisfies InvoiceDeliveryStatus;
  async function open(
    overrides: Record<string, unknown> = {},
    basket = true,
    permissions: string[] = [],
  ) {
    const { el } = await mountApp({
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
      listBills: vi.fn().mockResolvedValue(listPage()),
      listTransactions: vi
        .fn()
        .mockResolvedValue({ ...listPage([transactionRow()]), dates: resolvedDates }),
      ...overrides,
    });
    const counter = await toCounter(el, basket, permissions);
    if (basket) emit(shell(el)!, "find-bill");
    else await navigate(el, "Bills");
    await flush(el);
    expect(pageOf(el), "Find a bill is a full page").not.toBeNull();
    await vi.waitFor(() =>
      expect(pageOf(el)!.shadowRoot!.querySelectorAll("button[data-transaction]")).toHaveLength(1),
    );
    return { el, counter, view: pageOf(el)! };
  }
  async function chooseBill(view: TillFindBillScreen) {
    await userEvent.click(view.shadowRoot!.querySelector<HTMLElement>("[data-bill]")!);
  }

  it.each(["normal", "paid_on_old_box", "stale"])(
    "Counter orders opens the copied collection question and refreshes on %s",
    async (answer) => {
      await pageAt(390, 667);
      onTestFinished(resetPage);
      const row = billRow({
        tables: [],
        state: "held",
        label: null,
        paid: "0.00",
        stillOwed: "25.10",
        copiedCollection: {
          revision: 0,
          name: "Lucy",
          wantedAt: new Date(
            Date.now() - (answer === "paid_on_old_box" ? 86400000 : 0),
          ).toISOString(),
          payBy:
            answer === "normal"
              ? new Date(Date.now() + 600000).toISOString()
              : answer === "stale"
                ? null
                : "2025-01-01T00:00:00Z",
          items: Array.from({ length: 30 }, (_, i) => ({
            name: "Soup " + i,
            quantity: "2",
            note: null,
            extras: [],
          })),
        },
      });
      const getFindBill = vi.fn().mockRejectedValue({ code: "working_order.not_found" });
      const answerCopiedBill = vi.fn().mockResolvedValue({});
      if (answer === "stale")
        answerCopiedBill.mockRejectedValue({ code: "working_order.out_of_date" });
      const listTransactions = vi.fn().mockResolvedValue(openPage([row]));
      const { el, view } = await open({ listTransactions, answerCopiedBill, getFindBill }, false);
      const dialog = () => el.shadowRoot!.querySelector("till-copied-bill-dialog")?.shadowRoot;
      const press = (key: string) =>
        userEvent.click(dialog()!.querySelector<HTMLElement>(`[data-copied-${key}]`)!);
      await expect.poll(() => view.shadowRoot!.querySelector("[data-bill]")).not.toBeNull();
      expect(view.shadowRoot!.querySelector("[data-bill]")!.textContent).toContain("Lucy");
      await chooseBill(view);
      await expect.poll(() => dialog()?.textContent).toContain("SumUp");
      expect(dialog()!.textContent).toContain(
        t("find_page.order_number").replace("{number}", "42"),
      );
      const at = row.copiedCollection!.wantedAt;
      const when =
        answer === "paid_on_old_box"
          ? formatRecentMinute(at, currentLocale(), { timeZone: billOptions.timeZone })
          : formatClockTime(at, billOptions.timeZone, currentLocale());
      expect(dialog()!.textContent).toContain(
        "Lucy · " + when + " · " + formatMoney(row.total, currentLocale()),
      );
      const normal = dialog()!.querySelector("[data-copied-normal]")!.textContent;
      if (answer === "normal")
        expect(normal).toContain(
          formatClockTime(row.copiedCollection!.payBy!, billOptions.timeZone, currentLocale()),
        );
      else if (answer === "stale") expect(normal).toBe(t("copied_bill.unpaid"));
      else expect(normal).toContain(t("copied_bill.ends"));
      await press("back");
      await expect.poll(dialog).toBeUndefined();
      expect(answerCopiedBill).not.toHaveBeenCalled();
      await chooseBill(view);
      await expect.poll(dialog).toBeTruthy();
      listTransactions.mockResolvedValue(openPage([]));
      if (answer === "paid_on_old_box") {
        await press("paid");
        expect(dialog()!.textContent).toContain("Soup");
        expect(dialog()!.querySelector("strong")!.textContent).toContain(
          t("copied_bill.no_ticket"),
        );
        expect(dialog()!.activeElement?.localName).not.toBe("wt-input");
        const rows = dialog()!
          .querySelector("wt-step-sheet")!
          .shadowRoot!.querySelector<HTMLElement>('[part="rows"]')!;
        const warning = dialog()!.querySelector("strong")!;
        const top = warning.getBoundingClientRect().top;
        rows.scrollTop = rows.scrollHeight;
        expect(rows.scrollTop).toBeGreaterThan(0);
        expect(warning.getBoundingClientRect().top).toBeCloseTo(top);
        expect(
          dialog()!.querySelector(".order-preview")!.getBoundingClientRect().bottom,
        ).toBeLessThan(rows.getBoundingClientRect().bottom);
        answerCopiedBill.mockRejectedValueOnce(new TypeError("Failed to fetch"));
        await press("unknown");
        await expect.poll(() => dialog()?.querySelector(".form-message[data-error]")).toBeTruthy();
        const line = dialog()!.querySelector(".form-message")!;
        const visible = dialog()!
          .querySelector("wt-step-sheet")!
          .shadowRoot!.querySelector('[part="rows"]')!;
        await expect
          .poll(() => line.getBoundingClientRect().bottom)
          .toBeLessThan(visible.getBoundingClientRect().bottom);
        expect(line.getBoundingClientRect().top).toBeGreaterThanOrEqual(
          visible.getBoundingClientRect().top,
        );
        await press("unknown");
      } else await press("normal");
      await expect.poll(() => view.shadowRoot!.querySelector("[data-bill]")).toBeNull();
      expect(appText(el).includes(t("copied_bill.answer_late"))).toBe(answer === "stale");
      expect(answerCopiedBill).toHaveBeenCalledWith("bill-1", {
        expectedRevision: 0,
        expectedEdit: null,
        ...(answer === "paid_on_old_box"
          ? { answer, oldInvoiceNumber: null }
          : { answer: "normal" }),
      });
      expect(pageOf(el)).toBe(view);
      expect(getFindBill).not.toHaveBeenCalled();
    },
  );

  async function openWithNotices(width: number, update: boolean) {
    const root = document.documentElement;
    const themed = root.hasAttribute("data-wt-theme-root");
    applyTokens(root);
    if (!themed) onTestFinished(() => root.removeAttribute("data-wt-theme-root"));
    await pageAt(width, width === 844 ? 390 : 844);

    const printerWarning = {
      owner: "box",
      key: "printer.ticket_failed:p1",
      code: "printer.ticket_failed",
      severity: "warning",
      params: { printer: "Kitchen", printerId: "p1" },
    };
    const result = await open(
      {
        getTablesState: vi.fn().mockResolvedValue([openTable]),
        listZones: vi.fn().mockResolvedValue([floorZone]),
        getDeviceEquipment: vi.fn().mockResolvedValue({
          ...receiptPrinterEquipment(),
          notices: update ? [] : [printerWarning],
        }),
      },
      false,
    );
    result.el.parentElement!.style.blockSize = "100%";
    return result;
  }

  it.each([390, 1280, 844])("keeps the warning above the zone cards at %i px", async (width) => {
    onTestFinished(resetPage);
    const { el } = await openWithNotices(width, false);
    const overview = await allZones(el);
    const card = overview.querySelector<HTMLElement>('[data-floor-overview-zone="z1"]')!;
    const warning = () =>
      el.shadowRoot!.querySelector("till-notice-strip")!.getBoundingClientRect();
    const box = warning();
    expect(box.height).toBeGreaterThan(0);
    expect([box.left, box.top, box.right]).toEqual([0, 0, width]);
    expect(overview.firstElementChild!.getBoundingClientRect().top - box.bottom).toBe(
      width === 390 ? 16 : 24,
    );
    if (width === 844) {
      await userEvent.click(card);
      await flush(el);
      expect(floor(el)!.shadowRoot!.querySelector("h1")).not.toBeNull();
      expect(warning().top).toBe(0);
    }
    window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
    await flush(el);
    const update = el.shadowRoot!.querySelector("[data-test=update-bar]")!.getBoundingClientRect();
    expect(warning().top).toBeGreaterThanOrEqual(update.bottom);
  });

  it.each([
    [390, false],
    [1280, false],
    [390, true],
    [1280, true],
  ] as const)(
    "keeps Bills selected on a second tap and both headings below notices at %i px, update %s",
    async (width, update) => {
      try {
        const { el, view } = await openWithNotices(width, update);
        if (update) {
          window.dispatchEvent(new Event(BUILD_CHANGED_EVENT));
          await flush(el);
        }
        const strip = el.shadowRoot!.querySelector("till-notice-strip")!;
        const warning = update
          ? el.shadowRoot!.querySelector("[data-test=update-bar]")!
          : strip.shadowRoot!.querySelector('[data-notice-tone="warning"]')!;
        const title = view.shadowRoot!.querySelector("wt-top-bar")!;
        expect(title.shadowRoot!.querySelector("[part=back] wt-button")).toBeNull();
        const expectBelowNotice = (heading: Element) => {
          const notice = warning.getBoundingClientRect();
          if (!update) expect([notice.left, notice.top, notice.right]).toEqual([0, 0, width]);
          expect(notice.height).toBeGreaterThan(0);
          expect(heading.getBoundingClientRect().top).toBeGreaterThanOrEqual(notice.bottom);
        };
        expectBelowNotice(title);
        const search = view
          .shadowRoot!.querySelector('wt-input[name="search"]')!
          .shadowRoot!.querySelector("input")!;
        await userEvent.fill(page.elementLocator(search), "0091");
        await navigate(el, "Bills");
        await flush(el);
        expect(pageOf(el)).toBe(view);
        expect.soft(search.value).toBe("");
        expect.soft(title.getBoundingClientRect().height).toBe(60);
        expect(
          title.shadowRoot!.querySelector("h2")!.getBoundingClientRect().left -
            title.getBoundingClientRect().left,
        ).toBe(20);
        expect(selectedTab(el)?.textContent?.trim()).toBe(t("floor.bills"));
        await chooseRoom(el, "z1");
        await flush(el);
        const room = floor(el)!.shadowRoot!.querySelector("h1")!;
        expect(room.getBoundingClientRect().height).toBeGreaterThan(0);
        expectBelowNotice(room);
      } finally {
        await resetPage();
      }
    },
  );

  it.each([390, 1280])("floats a refused bill above the bar at %i px", async (width) => {
    await pageAt(width, 844);
    try {
      const { el } = await open(
        {
          getFindBill: vi.fn().mockRejectedValue({ code: "working_order.not_found" }),
          listTransactions: vi.fn().mockResolvedValue(openPage([billRow()])),
        },
        false,
      );
      el.parentElement!.style.blockSize = "100%";
      const view = pageOf(el)!;
      await expect.poll(() => view.shadowRoot!.querySelector("[data-bill]")).not.toBeNull();
      const top = view.getBoundingClientRect().top;
      await chooseBill(view);
      const box = () => view.shadowRoot!.querySelector("[data-local-refusals] > wt-banner");
      await expect.poll(() => box()?.textContent).toContain(t("held.stale"));
      expect(pageOf(el)!.getBoundingClientRect().top).toBe(top);
      const bar = shell(el)!.shadowRoot!.querySelector("[data-drill-controls]")!;
      await expect
        .poll(() => bar.getBoundingClientRect().top - box()!.getBoundingClientRect().bottom)
        .toBeCloseTo(8, 0);
    } finally {
      await resetPage();
    }
  });

  it("keeps the reader warning and prior decline on the list after viewing a receipt", async () => {
    const { el, view } = await open(
      { getTransactionReceipt: vi.fn().mockResolvedValue(saleResult) },
      false,
    );
    const floor = counterFloor(el)!.host as HTMLElementTagNameMap["till-counter-floor"];
    const foot = floor.shadowRoot!.querySelector<HTMLElement>(".new-order")!;
    // The Counter can report its controls last while the list still covers it.
    for (const hidden of [true, false]) {
      foot.hidden = hidden;
      floor.requestUpdate();
      await floor.updateComplete;
    }
    Object.assign(el, { captureWarning: { requestedAmount: "52.00", reportedAmount: "53.00" } });
    view.cardDecline = "Previous decline";
    const messages = () => view.shadowRoot!.querySelector("[data-local-refusals]")?.textContent;
    await expect.poll(messages).toContain(formatMoney("53.00", currentLocale()));
    await userEvent.click(view.shadowRoot!.querySelector<HTMLElement>("button[data-transaction]")!);
    await expect.poll(() => ticket(el)).not.toBeNull();
    emit(ticket(el)!, "back-to-find-bill");
    await expect.poll(() => pageOf(el)?.hidden).toBe(false);
    await flush(el);
    expect.soft(messages()).toContain(formatMoney("53.00", currentLocale()));
    expect(messages()).toContain("Previous decline");
  });

  it("Back closes Find a bill’s collection window and keeps the search and basket", async () => {
    const { el, counter, view } = await open({
      listTransactions: vi.fn().mockResolvedValue(openPage([billRow()])),
      getFindBill: vi.fn().mockResolvedValue(billRow({ collectionStatus: "waiting_for_payment" })),
    });
    view.cardDecline = "Previous decline";
    await view.updateComplete;
    expect(view.shadowRoot!.textContent).toContain("Previous decline");
    const findPath = location.pathname;
    counter.store.addProduct(coffee, "2");
    await chooseBill(view);
    const collector = () => el.shadowRoot!.querySelector("till-find-bill-dialog");
    await expect.poll(collector).not.toBeNull();
    expect(location.pathname).toBe(`${findPath}/payment/pay`);

    history.back();
    await expect.poll(collector).toBeNull();
    expect(location.pathname).toBe(findPath);
    expect(view.shadowRoot!.textContent).not.toContain("Previous decline");
    expect(pageOf(el)).toBe(view);
    expect(counter.store.lines[0]!.quantity).toBe("2");
    expect(currentApi.pay).not.toHaveBeenCalled();
  });

  it("keeps a sent Counter order underneath Find a bill’s collection window", async () => {
    const { el } = await mountApp({
      zonePolicy: { serviceMode: "ticket_then_pay" },
      getTill: vi.fn().mockResolvedValue({ ...till, orderFlow: "ticket_then_pay" }),
      getFindBill: vi.fn().mockResolvedValue(billRow({ collectionStatus: "waiting_for_payment" })),
    });
    const counter = await toCounter(el);
    counter.store.addProduct(coffee, "2");
    const orderId = counter.store.id;
    await el.updateComplete;
    await sendCounterAndReopen(el);
    await expect.poll(() => tenderPay(el).stage).toBe("collect");
    const collectPath = location.pathname;

    emit(shell(el)!, "find-bill");
    await expect.poll(() => pageOf(el)).not.toBeNull();
    emit(pageOf(el)!, "find-bill-open", { row: billRow() });
    const collector = () => el.shadowRoot!.querySelector("till-find-bill-dialog");
    await expect.poll(collector).not.toBeNull();
    history.back();
    await expect.poll(collector).toBeNull();
    expect(pageOf(el)).not.toBeNull();
    expect(location.pathname).toContain("/view/find-bill");
    expect(counter.store.id).toBe(orderId);
    history.back();
    await expect.poll(() => pageOf(el)).toBeNull();
    expect(location.pathname).toBe(collectPath);
    expect(tenderPay(el).stage).toBe("collect");
  });

  it("Find gate ignores a second selection while the first fresh read is pending", async () => {
    let finish!: (row: ReturnType<typeof billRow>) => void;
    const getFindBill = vi.fn(
      () =>
        new Promise<ReturnType<typeof billRow>>((done) => {
          finish = done;
        }),
    );
    const { el, view } = await open({ getFindBill });
    emit(view, "find-bill-open", { row: billRow() });
    emit(view, "find-bill-open", { row: billRow({ workingOrderId: "other-bill" }) });
    await flush(el);
    expect(getFindBill).toHaveBeenCalledExactlyOnceWith("bill-1", {
      signal: expect.any(AbortSignal),
    });
    expect(view.busy).toBe(true);
    finish(billRow({ collectionStatus: "waiting_for_payment", invoiceNumber: "F/99" }));
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-find-bill-dialog")).not.toBeNull(),
    );
    expect(
      el.shadowRoot!.querySelector("till-find-bill-dialog")!.shadowRoot!.textContent,
    ).toContain("F/99");
  });
  it.each(["clear", "move", "order"])(
    "an open table uses the floor's %s action",
    async (action) => {
      const bill = billRow({ workingOrderId: "wo-7", partyId: "v-2", tables: ["2"] });
      const table = {
        ...openTable,
        condition: action === "clear" ? "needs_clearing" : "free",
        today: action === "move" ? { needsMoving: true } : null,
      };
      const { el, view } = await open(
        {
          getTablesState: vi.fn().mockResolvedValue([table]),
          getFindBill: vi.fn().mockResolvedValue(bill),
          listTransactions: vi.fn().mockResolvedValue(openPage([bill])),
        },
        false,
      );
      await chooseBill(view);
      if (action === "order") await expect.poll(() => tableOrder(el)?.party?.id).toBe("v-2");
      else
        await expect
          .poll(() =>
            el
              .shadowRoot!.querySelector("till-floor-screen")
              ?.shadowRoot?.querySelector("[data-" + action + "-dialog]"),
          )
          .toBeTruthy();
    },
  );
  it("Find gate refuses a table bill it cannot collect without replacing the counter draft", async () => {
    const { el, view, counter } = await open({
      getFindBill: vi.fn().mockResolvedValue(billRow({ partyId: "departed-party" })),
      getTablesState: vi.fn().mockResolvedValue([]),
      getPartyBills: vi.fn(),
    });
    counter.store.addProduct(coffee, "2");
    emit(view, "find-bill-open", { row: billRow() });
    await vi.waitFor(() => expect(appText(el)).toContain(t("held.stale")));
    expect(pageOf(el)).toBe(view);
    expect(view.busy).toBe(false);
    expect(counter.store.lines[0]!.quantity).toBe("2");
    expect(tableOrder(el)).toBeNull();
    expect(currentApi.getPartyBills).not.toHaveBeenCalled();
  });
  it("Find gate keeps the draft when a paid bill's filed receipt read fails and allows retry", async () => {
    const getFiledTicket = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(saleResult);
    const { el, view, counter } = await open({
      getFindBill: vi.fn().mockResolvedValue(
        billRow({
          orderStatus: "settled",
          state: "paid-not-handed-over",
          paid: "25.10",
          stillOwed: "0.00",
        }),
      ),
      getFiledTicket,
    });
    counter.store.addProduct(coffee, "2");
    emit(view, "find-bill-open", { row: billRow() });
    await vi.waitFor(() => expect(appText(el)).toContain(t("held.open_failed")));
    expect(appText(el)).not.toContain(t("held.stale"));
    expect(view.busy).toBe(false);
    expect(ticket(el)).toBeNull();
    expect(counter.store.lines[0]!.quantity).toBe("2");
    emit(view, "find-bill-open", { row: billRow() });
    await vi.waitFor(() => expect(ticket(el)?.result).toEqual(saleResult));
    expect(currentApi.markCollected).not.toHaveBeenCalled();
  });
  it("shows the refused invoice email's address beside Send the email again in Bills", async () => {
    const { el, view } = await open({
      getFindBill: vi.fn().mockResolvedValue(
        billRow({
          orderStatus: "settled",
          state: "paid-not-handed-over",
          paid: "25.10",
          stillOwed: "0.00",
        }),
      ),
      getFiledTicket: vi.fn().mockResolvedValue({ ...saleResult, invoiceType: "F1" }),
      getInvoiceDeliveries: vi.fn().mockResolvedValue(emailDeliveryStatus),
      getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    });
    emit(view, "find-bill-open", { row: billRow() });
    await vi.waitFor(() => {
      const delivery = ticket(el)?.shadowRoot!.querySelector("[data-test=original-delivery]");
      expect(delivery?.querySelector("[data-test=email-again]")?.textContent?.trim()).toBe(
        t("invoice.email_again"),
      );
      expect(delivery?.textContent).toContain(refusedEmail.invoiceRecipientEmail);
    });
  });
  it("Find gate cannot show a paid receipt answered after Back", async () => {
    let finish!: (result: TillSaleResult) => void;
    const getFiledTicket = vi.fn(
      () =>
        new Promise<TillSaleResult>((done) => {
          finish = done;
        }),
    );
    const { el, view } = await open({
      getFindBill: vi.fn().mockResolvedValue(
        billRow({
          orderStatus: "settled",
          state: "paid-not-handed-over",
          paid: "25.10",
          stillOwed: "0.00",
        }),
      ),
      getFiledTicket,
    });
    emit(view, "find-bill-open", { row: billRow() });
    await vi.waitFor(() => expect(getFiledTicket).toHaveBeenCalledOnce());
    history.back();
    await vi.waitFor(() => expect(pageOf(el)).toBeNull());
    await flush(el);
    finish(saleResult);
    await flush(el);
    expect(ticket(el)).toBeNull();
    expect(pageOf(el)).toBeNull();
    expect(currentApi.markCollected).not.toHaveBeenCalled();
  });
  it("Find gate refuses an abandoned counter bill without retrieving or collecting it", async () => {
    const { el, view, counter } = await open({
      getFindBill: vi
        .fn()
        .mockResolvedValue(billRow({ orderStatus: "abandoned", state: "held", paid: "0.00" })),
      retrievePlacedOrder: vi.fn(),
    });
    const id = counter.store.id;
    emit(view, "find-bill-open", { row: billRow() });
    await vi.waitFor(() => expect(appText(el)).toContain(t("held.stale")));
    expect(pageOf(el)).toBe(view);
    expect(counter.store.id).toBe(id);
    expect(counter.store.lines).toEqual([]);
    expect(currentApi.retrieveWorkingOrder).not.toHaveBeenCalled();
    expect(currentApi.retrievePlacedOrder).not.toHaveBeenCalled();
    expect(currentApi.collectOrder).not.toHaveBeenCalled();
  });
  it("Find gate ignores a held order answered after Back and preserves a newer basket", async () => {
    let finish!: (value: Awaited<ReturnType<TillApi["retrieveWorkingOrder"]>>) => void;
    const retrieveWorkingOrder = vi.fn<TillApi["retrieveWorkingOrder"]>(
      () =>
        new Promise((done) => {
          finish = done;
        }),
    );
    const { el, view, counter } = await open({
      getFindBill: vi.fn().mockResolvedValue(billRow({ state: "held", paid: "0.00" })),
      retrieveWorkingOrder,
    });
    emit(view, "find-bill-open", { row: billRow() });
    await vi.waitFor(() => expect(retrieveWorkingOrder).toHaveBeenCalledOnce());
    history.back();
    await vi.waitFor(() => expect(pageOf(el)).toBeNull());
    await flush(el);
    counter.store.addProduct(coffee, "2");
    const id = counter.store.id;
    finish({
      zoneId: null,
      dining: "eat_in",
      diningChoice: "none",
      discounts: [],
      expectedEdit: null,
      kitchenNote: {
        scope: { workingOrderId: "bill-1" },
        note: null,
        revision: 0,
        ownerRevision: 3,
      },
      id: "bill-1",
      orderNumber: 42,
      label: "Held",
      invoiceType: "F2",
      revision: 3,
      total: "4.50",
      lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "3.000" }],
    });
    await flush(el);
    expect(pageOf(el)).toBeNull();
    expect(counter.store.id).toBe(id);
    expect(counter.store.lines[0]!.quantity).toBe("2");
    expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull();
    expect(appText(el)).not.toContain(t("held.stale"));
  });
  it("opens without a duplicate in More and Back preserves the counter basket", async () => {
    const { el, counter } = await open();
    counter.store.addProduct(coffee, "2");
    await flush(el);
    const sh = shell(el)!;
    expect(sh.shadowRoot!.querySelector(".session > .find-bill")).toBeNull();
    expect(sh.shadowRoot!.querySelector("[data-test=more-menu] .find-bill")).toBeNull();
    expect(el.shadowRoot!.querySelector("till-find-bill-dialog")).toBeNull();
    expect(location.pathname).toContain("/view/find-bill");
    history.back();
    await expect.poll(() => location.pathname).toBe("/app/tabs/counter/pane/basket");
    await flush(el);
    expect(pageOf(el)).toBeNull();
    expect(counter.store.lines).toHaveLength(1);
    expect(counter.store.lines[0]!.quantity).toBe("2");
    expect(location.pathname).not.toContain("/view/find-bill");
  });
  it("opens the Counter without Pay from a stale collection address", async () => {
    history.replaceState(null, "", "/app/tabs/counter/collect/gone-order/payment/pay");
    const retrievePlacedOrder = vi.fn();
    const { el } = await mountApp({ retrievePlacedOrder });
    await toCounter(el, false);
    expect(location.pathname).toBe("/app/tabs/counter");
    await startCounterBasket(el);
    expect(location.pathname).toBe("/app/tabs/counter/pane/basket");
    expect(tenderPay(el).stage).toBe("order");
    expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull();
    expect(retrievePlacedOrder).not.toHaveBeenCalled();
  });
  it.each(["", "/document/open", "/document/open/print-again/open/window/2"])(
    "restores the Find a bill list from its address (%s)",
    async (suffix) => {
      history.replaceState(null, "", "/app/tabs/counter/view/find-bill" + suffix);
      const { el } = await mountApp({
        findBillOptions: vi.fn().mockResolvedValue(billOptions),
        listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
        listBills: vi.fn().mockResolvedValue(listPage()),
      });
      await toCounter(el, false);
      expect(pageOf(el)).not.toBeNull();
      expect(location.pathname).toBe("/app/tabs/counter/view/find-bill");
      expect(el.shadowRoot!.querySelector("till-find-bill-dialog")).toBeNull();
    },
  );
  it("reads an orderless historical receipt by sale ID and returns to the same search and rows without altering the basket", async () => {
    const getTransactionReceipt = vi.fn().mockResolvedValue({
      ...saleResult,
      invoiceType: "F1",
      locale: "es-ES",
      receiptPreview: [{ kind: "text", text: "Recorded customer name", indent: 0 }],
    });
    const originalRead = vi.fn();
    const reprintTransaction = vi.fn().mockResolvedValue(undefined);
    let searchRequested!: () => void;
    const searchRequest = new Promise<void>((resolve) => (searchRequested = resolve));
    const listTransactions = vi.fn(async (query: { page: number; q: string }) => {
      if (query.q === "0091 ") searchRequested();
      return {
        ...listPage(
          [query.page === 0 ? transactionRow({ transactionId: "sale-0" }) : transactionRow()],
          101,
          query.page,
        ),
        dates: resolvedDates,
      };
    });
    const { el, counter, view } = await open({
      listTransactions,
      getTransactionReceipt,
      reprintTransaction,
      getDeviceEquipment: vi.fn().mockResolvedValue(receiptPrinterEquipment()),
      getReceiptPrintStatus: originalRead,
      getInvoiceDeliveries: originalRead,
      getTransactionReceiptPrint: vi
        .fn()
        .mockResolvedValue({ status: "done", jobId: "history-print", canRetry: false }),
      getTransactionDeliveries: vi.fn().mockResolvedValue({
        current: null,
        originalCompleted: true,
        originalPrinterId: null,
        history: [],
        actions: { print: null, retryOriginal: null, receiptInstead: null, email: null },
      }),
    });
    const findPath = location.pathname;
    counter.store.addProduct(coffee, "2");
    await view.updateComplete;
    const field = view.shadowRoot!.querySelector<HTMLElement>('wt-input[name="search"]')!;
    const search = field.shadowRoot!.querySelector<HTMLInputElement>("input")!;
    await userEvent.fill(page.elementLocator(search), "0091 ");
    await searchRequest;
    expect(listTransactions.mock.calls.at(-1)?.[0]).toMatchObject({ q: "0091 " });
    const more = await vi.waitFor(() => {
      const found = view.shadowRoot!.querySelector<HTMLElement>("[data-list-more]");
      expect(found).not.toBeNull();
      return found!;
    });
    await userEvent.click(page.elementLocator(more));
    await vi.waitFor(() =>
      expect(listTransactions.mock.calls.at(-1)?.[0]).toMatchObject({ page: 1, q: "0091 " }),
    );
    const later = await vi.waitFor(() => {
      const found = view.shadowRoot!.querySelector<HTMLElement>(
        'button[data-transaction="sale-1"]',
      );
      expect(found, "the row Show more added").not.toBeNull();
      return found!;
    });
    const calledBefore = listTransactions.mock.calls.length;
    await userEvent.click(page.elementLocator(later));
    await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
    expect(getTransactionReceipt.mock.calls[0]![0]).toBe("sale-1");
    const receipt = ticket(el)!;
    await receipt.updateComplete;
    expect(receipt.shadowRoot!.querySelector("article")?.textContent).toContain(
      "Recorded customer name",
    );
    expect(receipt.shadowRoot!.querySelector(".new-sale")).toBeNull();
    expect(receipt.shadowRoot!.querySelector("[data-test=original-delivery]")).not.toBeNull();
    expect(receipt.shadowRoot!.querySelector("[data-test=reprint]")).not.toBeNull();
    await printAgain(el);
    expect(reprintTransaction).toHaveBeenCalledExactlyOnceWith("sale-1", undefined, BAR_PRINTER.id);
    expect(originalRead).not.toHaveBeenCalled();
    emit(receipt, "back-to-find-bill");
    await expect.poll(() => pageOf(el)?.hidden).toBe(false);
    expect(pageOf(el)).toBe(view);
    expect(view.shadowRoot!.querySelector('wt-input[name="search"]')).toBe(field);
    expect(counter.store.lines[0]!.quantity).toBe("2");
    await vi.waitFor(() =>
      expect(
        [...view.shadowRoot!.querySelectorAll<HTMLElement>("button[data-transaction]")].map(
          (row) => row.dataset.transaction,
        ),
      ).toEqual(["sale-0", "sale-1"]),
    );
    await expect
      .poll(() => listTransactions.mock.calls.slice(calledBefore).map(([query]) => query))
      .toMatchObject([
        { page: 0, q: "0091 " },
        { page: 1, q: "0091 " },
      ]);
    expect(search.value).toBe("0091 ");
    expect(location.pathname).toBe(findPath);

    const forwarded = new Promise((resolve) =>
      window.addEventListener("popstate", resolve, { once: true }),
    );
    history.forward();
    await forwarded;
    await flush(el);
    expect(location.pathname).toBe(findPath);
    expect(ticket(el)).toBeNull();
    history.back();
    await expect.poll(() => pageOf(el)).toBeNull();
    expect(location.pathname).toBe("/app/tabs/counter/pane/basket");
  });
  it("on a phone keeps the top bar and search in place while only the list scrolls, and brings a sale opened after Show more back into that list", async () => {
    await pageAt(390, 844);
    try {
      const sales = Array.from({ length: 51 }, (_, index) =>
        transactionRow({ transactionId: `sale-${index + 1}` }),
      );
      const { el } = await mountApp({
        findBillOptions: vi.fn().mockResolvedValue(billOptions),
        listInvoiceCorrections: vi.fn().mockResolvedValue({ corrections: [], waitingRefunds: [] }),
        listBills: vi.fn().mockResolvedValue(listPage([])),
        listTransactions: vi.fn(async (query: { page: number }) => ({
          ...listPage(query.page === 0 ? sales.slice(0, 50) : sales.slice(50), 51, query.page),
          dates: resolvedDates,
        })),
        getTransactionReceipt: vi.fn().mockResolvedValue({ ...saleResult, invoiceType: "F1" }),
      });
      el.parentElement!.style.blockSize = "100%";
      await toCounter(el);
      emit(shell(el)!, "find-bill");
      await flush(el);
      const view = pageOf(el)!;
      const more = await vi.waitFor(() => {
        const found = view.shadowRoot!.querySelector<HTMLElement>("[data-list-more]");
        expect(found).not.toBeNull();
        return found!;
      });
      const list = view
        .shadowRoot!.querySelector("wt-full-screen-panel")!
        .shadowRoot!.querySelector<HTMLElement>(".body")!;
      const drill = shell(el)!.shadowRoot!.querySelector<HTMLElement>(".drill")!;
      const bar = view.shadowRoot!.querySelector("wt-top-bar")!;
      const field = view.shadowRoot!.querySelector('wt-input[name="search"]')!;
      const barTop = bar.getBoundingClientRect().top;
      const fieldTop = field.getBoundingClientRect().top;
      const seen = () =>
        `screen ${view.getBoundingClientRect().height} tall, list scrollTop ${list.scrollTop}, page scrollTop ${drill.scrollTop}, bar ${bar.getBoundingClientRect().top}`;
      expect(view.getBoundingClientRect().height, seen()).toBeLessThanOrEqual(drill.clientHeight);
      more.scrollIntoView({ block: "center" });
      expect(list.scrollTop, seen()).toBeGreaterThan(1000);
      expect(drill.scrollTop, seen()).toBe(0);
      expect(bar.getBoundingClientRect().top, seen()).toBe(barTop);
      expect(field.getBoundingClientRect().top, seen()).toBe(fieldTop);
      await userEvent.click(page.elementLocator(more));
      const last = await vi.waitFor(() => {
        const found = view.shadowRoot!.querySelector<HTMLElement>(
          'button[data-transaction="sale-51"]',
        );
        expect(found).not.toBeNull();
        return found!;
      });
      last.scrollIntoView({ block: "center" });
      await userEvent.click(page.elementLocator(last));
      await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
      expect(view.checkVisibility(), "Find a bill is hidden under the receipt").toBe(false);
      emit(ticket(el)!, "back-to-find-bill");
      await expect.poll(() => pageOf(el)?.hidden).toBe(false);
      expect(view.checkVisibility()).toBe(true);
      await vi.waitFor(() => {
        const row = view.shadowRoot!.querySelector('button[data-transaction="sale-51"]');
        expect(row).not.toBeNull();
        const box = row!.getBoundingClientRect();
        const shown = list.getBoundingClientRect();
        expect(box.top, seen()).toBeGreaterThanOrEqual(shown.top);
        expect(box.bottom, seen()).toBeLessThanOrEqual(shown.bottom);
      });
      expect(drill.scrollTop, seen()).toBe(0);
      expect(bar.getBoundingClientRect().top, seen()).toBe(barTop);
    } finally {
      await resetPage();
    }
  });
  it("ignores a historical receipt answered after Back", async () => {
    let resolve!: (value: TillSaleResult) => void;
    const getTransactionReceipt = vi.fn(
      () =>
        new Promise<TillSaleResult>((done) => {
          resolve = done;
        }),
    );
    const { el, view } = await open({ getTransactionReceipt });
    emit(view, "find-transaction-open", { row: transactionRow() });
    await vi.waitFor(() => expect(getTransactionReceipt).toHaveBeenCalled());
    history.back();
    await vi.waitFor(() => expect(pageOf(el)).toBeNull());
    await flush(el);
    resolve(saleResult);
    await flush(el);
    expect(ticket(el)).toBeNull();
    expect(pageOf(el)).toBeNull();
  });
  it("opens payment history on the bill behind a refund without an invoice", async () => {
    const { getBillBalance } = completedBillRefund({ workingOrderId: "wo-4" });
    const { el, view } = await open({
      getBillBalance,
      listTransactions: vi.fn().mockResolvedValue({
        ...openPage([]),
        total: 1,
        rows: [
          {
            transactionId: "pending:refund-1",
            issuedAt: "2026-09-30T20:10:00Z",
            refundBillId: "wo-4",
            tables: [],
            orderNumber: 471,
            amount: "1.00",
          },
        ],
      }),
    });
    expect(view.shadowRoot!.querySelector("[data-transaction]")?.textContent).toContain(
      t("find_page.order_number").replace("{number}", "471"),
    );
    await userEvent.click(view.shadowRoot!.querySelector<HTMLElement>("[data-transaction]")!);
    await expect
      .poll(() => el.shadowRoot!.querySelector("till-bill-pay-dialog")?.paymentsOnly)
      .toBe(true);
    expect(vi.mocked(getBillBalance).mock.calls.at(-1)?.[0]).toBe("wo-4");
    expect(ticket(el)).toBeNull();
  });
  it("reads a refund row receipt's own bill and retries a failed payment read", async () => {
    const fixture = completedBillRefund();
    const gate = deferred<void>();
    const getBillBalance = vi.fn(async (id: string) => {
      await gate.promise;
      return fixture.getBillBalance(id);
    });

    const { el, view } = await open({
      getBillBalance,
      getTransactionReceipt: vi.fn().mockResolvedValue({ ...saleResult, workingOrderId: "wo-4" }),
    });
    emit(view, "find-refund-open", { saleId: "sale-1" });
    await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
    const root = ticket(el)!.shadowRoot!;
    await vi.waitFor(() =>
      expect(root.querySelector(".field-loading wt-placeholder")).not.toBeNull(),
    );
    gate.resolve();
    await vi.waitFor(() => expect(root.querySelectorAll("wt-menu-row")).toHaveLength(2));
    expect(root.querySelector(".field-loading")).toBeNull();
    vi.mocked(getBillBalance).mockRejectedValueOnce(new Error("offline"));
    emit(el.shadowRoot!.querySelector("till-give-back-dialog")!, "give-back-close");
    await vi.waitFor(() => expect(root.querySelector("[data-first-read-retry]")).not.toBeNull());
    const retry = root.querySelector<HTMLElement>("[data-first-read-retry]")!;
    retry.focus();
    expect(root.activeElement).toBe(retry);
    ticket(el)!.requestUpdate();
    await ticket(el)!.updateComplete;
    expect(root.activeElement).toBe(retry);
    await userEvent.click(retry);
    await vi.waitFor(() => expect(root.querySelectorAll("wt-menu-row")).toHaveLength(2));
    expect(vi.mocked(getBillBalance).mock.calls.map(([id]) => id)).toEqual([
      "wo-4",
      "wo-4",
      "wo-4",
    ]);
  });

  it.each(["received", "failed"])(
    "opens the receipt from a %s payment and outlines only its own listed charge",
    async (state) => {
      const part = {
        transactionId: "payment:second",
        issuedAt: transactionRow().issuedAt,
        payment: {
          id: "second",
          saleId: "sale-1",
          workingOrderId: "wo-4",
          state,
          method: "cash",
          name: "Sam",
          place: "Table 4",
          amount: "50.00",
          total: "100.00",
          tip: "0.00",
        },
      };
      const { el, view } = await open({
        listTransactions: vi.fn().mockResolvedValue({ ...listPage([part]), dates: resolvedDates }),
        getTransactionReceipt: vi.fn().mockResolvedValue({
          ...saleResult,
          receiptPreview: Array.from({ length: 60 }, () => ({
            kind: "text",
            text: "Dish",
            indent: 0,
          })),
        }),
        getBillBalance: vi.fn().mockResolvedValue(
          balanceOf({
            status: "settled",
            payments: [
              paymentOf(),
              paymentOf({ id: "second", state: state as "failed" | "received" }),
            ],
          }),
        ),
      });
      await userEvent.click(
        view.shadowRoot!.querySelector<HTMLElement>("button[data-transaction]")!,
      );
      await expect
        .poll(() => ticket(el)?.shadowRoot?.querySelectorAll(".closed-history wt-menu-row").length)
        .toBe(state === "received" ? 2 : 1);
      const root = ticket(el)!.shadowRoot!;
      const marked = root.querySelectorAll("[data-found-payment]");
      expect(marked.length).toBe(state === "received" ? 1 : 0);
      if (state === "received") {
        expect(marked[0]!.querySelector("wt-menu-row")).toBe(
          root.querySelectorAll(".closed-history wt-menu-row")[1],
        );
        expect(marked[0]!.getAttribute("aria-current")).toBe("true");
        expect(getComputedStyle(marked[0]!).outlineStyle).toBe("solid");
        await expect
          .poll(() => marked[0]!.getBoundingClientRect().bottom)
          .toBeLessThanOrEqual(innerHeight);
      }
    },
  );

  async function tipReceipt(allowed = true) {
    const bill = balanceOf({
      status: "settled",
      total: "53.00",
      received: "50.00",
      outstanding: "3.00",
      tips: "2.00",
      tipToUse: "2.00",
      payments: [paymentOf({ tip: "2.00", tendered: "52.00" })],
    });
    const stream = liveReadFixture();
    const getBillBalance = vi.fn().mockResolvedValue(bill);
    const useTip = vi.fn<TillApi["useTip"]>();
    const { el, view } = await open(
      {
        useTip,
        getBillBalance,
        readLiveEvents: stream.read,
        getTransactionReceipt: vi.fn().mockResolvedValue(saleResult),
      },
      true,
      allowed ? ["payment.take"] : [],
    );
    stream.event("ready");
    emit(view, "find-transaction-open", { row: transactionRow({ workingOrderId: "wo-4" }) });
    await expect
      .poll(() => ticket(el)?.shadowRoot?.querySelector("[data-pay-outstanding]"))
      .toBeTruthy();
    const root = ticket(el)!.shadowRoot!;
    const button = () => root.querySelector<HTMLElement>("[data-use-tip]");
    async function edit() {
      expect(button()?.textContent).toContain(t("use_tip.title"));
      button()!.click();
      await expect.poll(() => root.querySelector("till-bill-use-tip-dialog")).toBeTruthy();
      const step = root.querySelector("till-bill-use-tip-dialog")!.shadowRoot!;
      return { step, send: step.querySelector<HTMLElement>("wt-button[variant=primary]")! };
    }
    return { el, bill, stream, getBillBalance, useTip, root, button, edit };
  }

  it("hides the tip on the receipt without Take payments", async () => {
    expect((await tipReceipt(false)).button()).toBeNull();
  });

  it("uses a tip on the receipt and retries the same request after no answer", async () => {
    const { bill, useTip, root, button, edit } = await tipReceipt();
    useTip
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockImplementation(async (_, request) => ({
        ...bill,
        outstanding: "1.00",
        tips: "0.00",
        tipToUse: undefined,
        tipsUsed: [
          {
            id: request.submissionId,
            amount: request.amount,
            at: "2026-09-30T20:10:00Z",
            by: "Ana",
          },
        ],
      }));
    const { step, send } = await edit();
    send.click();
    await expect
      .poll(
        () =>
          step.querySelector("wt-form-actions")?.shadowRoot?.querySelector('[role="alert"]')
            ?.textContent,
      )
      .toContain(t("use_tip.unconfirmed"));
    expect(useTip).toHaveBeenCalledWith("wo-4", {
      amount: "2.00",
      outstanding: "3.00",
      submissionId: expect.any(String),
    });
    send.click();
    await expect
      .poll(() => Array.from(root.querySelectorAll("wt-menu-row"), (row) => row.label))
      .toContain(fill(t("find_page.tip_used"), { amount: formatMoney("2.00", currentLocale()) }));
    expect(useTip.mock.calls[1]).toEqual(useTip.mock.calls[0]);
    expect(button()).toBeNull();
    expect(root.querySelector("[data-pay-outstanding]")?.textContent).toContain(
      formatMoney("1.00", currentLocale()),
    );
  });

  it("follows a smaller tip on the receipt and closes the step when another till uses the rest", async () => {
    const { stream, bill, getBillBalance, el, root, edit } = await tipReceipt();
    await edit();
    const dialog = () => root.querySelector("till-bill-use-tip-dialog");
    await expect.poll(() => dialog()?.limit).toBe("2.00");
    getBillBalance.mockResolvedValue({
      ...bill,
      tipToUse: "1.00",
      outstanding: "2.00",
      tips: "1.00",
    });
    stream.event("change", '[{"type":"bill_payments"}]');
    await expect.poll(() => dialog()?.limit).toBe("1.00");
    getBillBalance.mockResolvedValue({
      ...bill,
      tipToUse: undefined,
      outstanding: "1.00",
      tips: "0.00",
    });
    stream.event("change", '[{"type":"bill_payments"}]');
    await expect.poll(() => appText(el)).toContain(codeMessage("bill.changed"));
    expect(dialog()).toBeNull();
    expect(root.querySelector("[data-use-tip]")).toBeNull();
  });

  it("opens on the first press after cancelling a lost tip reply that has since arrived", async () => {
    const { bill, stream, getBillBalance, useTip, root, edit } = await tipReceipt();
    useTip.mockRejectedValue(new TypeError("offline"));
    const { step, send } = await edit();
    getBillBalance.mockRejectedValueOnce(new TypeError("offline"));
    send.click();
    await expect
      .poll(
        () =>
          step.querySelector("wt-form-actions")?.shadowRoot?.querySelector('[role="alert"]')
            ?.textContent,
      )
      .toContain(t("use_tip.unconfirmed"));
    emit(root.querySelector("till-bill-use-tip-dialog")!, "use-tip-close");
    await expect.poll(() => root.querySelector("till-bill-use-tip-dialog")).toBeNull();
    getBillBalance.mockResolvedValue({
      ...bill,
      tips: "1.00",
      tipToUse: "1.00",
      outstanding: "2.00",
      tipsUsed: [
        {
          id: useTip.mock.calls[0]![1].submissionId,
          at: "2026-09-30T20:10:00Z",
          by: "Ana",
          amount: "2.00",
        },
      ],
    });
    stream.event("change", '[{"type":"bill_payments"}]');
    await expect
      .poll(() => root.querySelector("[data-pay-outstanding]")?.textContent)
      .toContain(formatMoney("2.00", currentLocale()));
    await edit();
    expect(useTip).toHaveBeenCalledOnce();
  });

  it("recognises its own tip on the receipt after a lost reply even if the amount was edited", async () => {
    const { bill, getBillBalance, useTip, root, edit } = await tipReceipt();
    useTip.mockRejectedValue(new TypeError("offline"));
    const { step, send } = await edit();
    step
      .querySelector("till-numeric-pad")!
      .shadowRoot!.querySelector<HTMLElement>('[data-key="1"]')!
      .click();
    await expect.poll(() => send.textContent).toContain(formatMoney("1.00", currentLocale()));
    send.click();
    await expect
      .poll(
        () =>
          step.querySelector("wt-form-actions")?.shadowRoot?.querySelector('[role="alert"]')
            ?.textContent,
      )
      .toContain(t("use_tip.unconfirmed"));
    const request = useTip.mock.calls[0]![1];
    expect(request.amount).toBe("1.00");
    getBillBalance.mockResolvedValue({
      ...bill,
      tips: "1.00",
      tipToUse: "1.00",
      outstanding: "2.00",
      tipsUsed: [
        { id: request.submissionId, at: "2026-09-30T20:10:00Z", by: "Ana", amount: "1.00" },
      ],
    });
    emit(step.querySelector("wt-price-input")!, "wt-change", { value: "0.50" });
    await expect.poll(() => send.textContent).toContain(formatMoney("0.50", currentLocale()));
    send.click();
    await expect.poll(() => root.querySelector("till-bill-use-tip-dialog")).toBeNull();
    expect(useTip).toHaveBeenCalledOnce();
    expect(root.querySelector("[data-pay-outstanding]")?.textContent).toContain(
      formatMoney("2.00", currentLocale()),
    );
  });

  it("keeps the lost answer warning when the tip on the receipt disappears without a matching use", async () => {
    const { el, bill, getBillBalance, useTip, edit } = await tipReceipt();
    const { send } = await edit();
    getBillBalance.mockResolvedValue({ ...bill, tipToUse: undefined, tips: "0.00" });
    useTip.mockRejectedValue(new TypeError("offline"));
    send.click();
    await expect.poll(() => appText(el)).toContain(t("use_tip.unconfirmed"));
  });

  it.each([false, true])(
    "opens a long receipt with Still to pay above the foot (tip %s)",
    async (tip) => {
      await pageAt(390, 667);
      onTestFinished(resetPage);
      const { el, view } = await open(
        {
          getTransactionReceipt: vi.fn().mockResolvedValue({
            ...saleResult,
            receiptPreview: Array.from({ length: 60 }, () => ({
              kind: "text",
              text: "Dish",
              indent: 0,
            })),
          }),
          ...completedBillRefund({
            status: "settled",
            total: "1.00",
            outstanding: "1.00",
            ...(tip ? { tips: "1.00", tipToUse: "1.00" } : {}),
          }),
        },
        true,
        ["payment.take"],
      );
      emit(view, "find-transaction-open", { row: transactionRow({ workingOrderId: "wo-4" }) });
      await expect
        .poll(() => ticket(el)?.shadowRoot?.querySelector("[data-pay-outstanding]"))
        .toBeTruthy();
      const root = ticket(el)!.shadowRoot!;
      const owed = root.querySelector("[data-pay-outstanding]")!;
      const foot = root.querySelector("wt-foot-button-bar")!;
      await expect
        .poll(() => owed.getBoundingClientRect().bottom - foot.getBoundingClientRect().top)
        .toBeLessThanOrEqual(-11);
      if (tip) {
        const button = root.querySelector("[data-use-tip]")!;
        expect(button.getBoundingClientRect().width).toBeCloseTo(
          root.querySelector("[data-pay-balance]")!.getBoundingClientRect().width,
          0,
        );
        expect(button.getBoundingClientRect().bottom).toBeLessThanOrEqual(
          foot.getBoundingClientRect().top - 11,
        );
        expect(
          button.getBoundingClientRect().top - owed.getBoundingClientRect().bottom,
        ).toBeGreaterThanOrEqual(11);
      }
      expect(owed.getBoundingClientRect().top).toBeGreaterThan(0);
    },
  );

  it("keeps fully refunded payments outside the closed bill's receipt", async () => {
    const { el, view } = await open({
      getTransactionReceipt: vi.fn().mockResolvedValue({
        ...saleResult,
        receiptPreview: [{ kind: "text", text: "Filed bill", indent: 0 }],
      }),
      ...completedBillRefund({ status: "settled", total: "0.00", outstanding: "0.00" }),
    });
    emit(view, "find-transaction-open", { row: transactionRow({ workingOrderId: "wo-4" }) });
    await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
    const root = ticket(el)!.shadowRoot!;
    const amount = formatMoney("1.00", currentLocale());
    await expect
      .poll(() => [...root.querySelectorAll("wt-menu-row")].map((row) => row.value))
      .toEqual([amount, "−" + amount]);
    const balance = root.querySelector("[data-pay-balance]")!;
    expect(root.querySelector(".closed-history h3")?.textContent).toBe(t("bill_pay.payments"));
    expect(balance.querySelector("[data-pay-outstanding]")).toBeNull();
    expect(getComputedStyle(balance).display).toBe("grid");
    expect
      .soft(balance.querySelector("dd")!.getBoundingClientRect().left)
      .toBeGreaterThan(balance.querySelector("dt")!.getBoundingClientRect().right);
    const next = currentLocale().startsWith("es") ? "en-GB" : "es-ES";
    setLocale(next);
    await expect
      .poll(() => ticket(el)?.shadowRoot?.querySelector("wt-menu-row")?.label)
      .toBe(t("tender.cash", next));
    expect(root.querySelector("article")!.querySelector("wt-menu-row")).toBeNull();
  });
  it("uses the historical sale ID for Reprint and a different offered language", async () => {
    const reprintTransaction = vi.fn().mockResolvedValue(undefined);
    const reprint = vi.fn();
    const { el, view } = await open({
      getTill: vi.fn().mockResolvedValue({ ...till, receiptLanguages: ["es-ES", "ca-ES"] }),
      getTransactionReceipt: vi.fn().mockResolvedValue({ ...saleResult, locale: "es-ES" }),
      reprintTransaction,
      reprint,
    });
    emit(view, "find-transaction-open", { row: transactionRow() });
    await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
    await printAgain(el, { language: "ca-ES" });
    await vi.waitFor(() =>
      expect(reprintTransaction).toHaveBeenCalledWith("sale-1", "ca-ES", undefined),
    );
    expect(reprint).not.toHaveBeenCalled();
  });
  it("aborts an outstanding receipt read on Back and leaves the reopened page usable", async () => {
    const getTransactionReceipt = vi
      .fn()
      .mockImplementationOnce(
        (_id, { signal }) =>
          new Promise((_resolve, reject) =>
            signal.addEventListener("abort", () =>
              reject(new DOMException("Aborted", "AbortError")),
            ),
          ),
      )
      .mockResolvedValue(saleResult);
    const { el, view } = await open({ getTransactionReceipt });
    emit(view, "find-transaction-open", { row: transactionRow() });
    await vi.waitFor(() => expect(getTransactionReceipt).toHaveBeenCalledTimes(1));
    history.back();
    await expect.poll(() => location.pathname).toBe("/app/tabs/counter/pane/basket");
    await flush(el);
    expect(getTransactionReceipt.mock.calls[0]![1].signal.aborted).toBe(true);
    emit(shell(el)!, "find-bill");
    await flush(el);
    emit(pageOf(el)!, "find-transaction-open", { row: transactionRow({ saleId: "sale-2" }) });
    await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
    expect(getTransactionReceipt.mock.calls[1]![0]).toBe("sale-2");
  });

  const refundRow = () =>
    transactionRow({
      transactionId: "refund:refund-1",
      type: "refund",
      refundId: "refund-1",
      amount: "-13.75",
    });
  const acknowledgment = {
    parent: "sale" as const,
    printQueued: false,
    refund: {
      id: "refund-1",
      saleId: "sale-1",
      tenderId: "tender-1",
      state: "completed",
      appliedAmount: "12.50",
      tipAmount: "1.25",
      createdAt: "2026-10-16T10:00:00Z",
      completedAt: "2026-10-16T10:01:00Z",
    },
    invoiceNumber: "F/0012",
    issuer: { venueName: "Original issuer", nif: "61000002T" },
    customerName: null,
    method: "card",
    last4: "0091",
  };
  const refundView = (el: TillApp) => el.shadowRoot!.querySelector("till-refund-acknowledgment");
  it.each(["API replacement", "detach", "sign-out"])(
    "retires the historical document step on %s",
    async (exit) => {
      const { el, view } = await open({
        getTenderRefundAcknowledgment: vi.fn().mockResolvedValue(acknowledgment),
      });
      const findPath = location.pathname;
      emit(view, "find-transaction-open", { row: refundRow() });
      await expect.poll(() => refundView(el)).not.toBeNull();
      expect(location.pathname).toBe(findPath + "/document/open");

      const nextPop = () =>
        new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
      const leavingDocument = exit === "sign-out" ? nextPop() : undefined;
      if (exit === "API replacement") el.api = { ...el.api } as TillApi;
      else if (exit === "detach") el.remove();
      else emit(shell(el)!, "logout");
      if (exit !== "detach") await expect.poll(() => refundView(el)).toBeNull();
      expect(location.pathname).not.toContain("/document/");
      if (exit === "API replacement") {
        expect(pageOf(el)).toBe(view);
        history.back();
        await expect.poll(() => pageOf(el)).toBeNull();
      } else if (exit === "sign-out") {
        await leavingDocument;
        await expect.poll(() => lock(el)).not.toBeNull();
        await expect.poll(() => location.pathname).toBe("/app/tabs/counter");
        emit(lock(el)!, "logged-in", { personId: "p2", displayName: "Bea", permissions: [] });
        await expect.poll(() => shell(el)).not.toBeNull();
        expect(pageOf(el)).toBeNull();
        const popped = nextPop();
        history.back();
        await popped;
        await flush(el);
        expect(location.pathname).toBe("/app/tabs/counter");
        expect(pageOf(el)).toBeNull();
      }
    },
  );

  it("Back on a handheld without a Counter zone returns from a receipt to Find a bill", async () => {
    await pageAt(390, 844);
    try {
      const { el, view } = await open(
        {
          smallScreen: true,
          getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture([], ["z1"])),
          getTransactionReceipt: vi.fn().mockResolvedValue(saleResult),
        },
        false,
      );
      const findPath = location.pathname;
      expect(findPath).toBe("/app/tabs/floor/view/find-bill");
      emit(view, "find-transaction-open", { row: transactionRow() });
      await expect.poll(() => ticket(el)).not.toBeNull();
      expect(view.hidden).toBe(true);
      expect(selectedTab(el)?.textContent?.trim()).toBe(t("floor.bills"));
      history.back();
      await expect.poll(() => ticket(el)).toBeNull();
      expect(location.pathname).toBe(findPath);
      expect(pageOf(el)).toBe(view);
      expect(selectedTab(el)?.textContent?.trim()).toBe(t("floor.bills"));
      expect(view.hidden).toBe(false);
    } finally {
      await resetPage();
    }
  });

  it("prints a bill refund from Transactions after the bill was invoiced", async () => {
    const reprintTenderRefund = vi.fn().mockResolvedValue(undefined);
    const { el, view } = await open({
      getTill: vi.fn().mockResolvedValue({ ...till, receiptLanguages: ["es-ES", "en-GB"] }),
      getTenderRefundAcknowledgment: vi.fn().mockResolvedValue({
        parent: "bill",
        workingOrderId: "working-1",
        paymentReference: "payment-1",
        refund: { ...acknowledgment.refund, paymentId: "payment-1" },
        issuer: acknowledgment.issuer,
        method: "card",
        customerName: null,
        last4: "0091",
        printQueued: false,
      }),
      reprintTenderRefund,
    });
    emit(view, "find-transaction-open", { row: { ...refundRow(), workingOrderId: "working-1" } });
    await vi.waitFor(() => expect(refundView(el)).not.toBeNull());
    const receipt = refundView(el)!;
    receipt.shadowRoot!.querySelector<HTMLElement>("[data-refund-reprint]")!.click();
    await vi.waitFor(() =>
      expect(reprintTenderRefund).toHaveBeenCalledExactlyOnceWith("refund-1", undefined),
    );
    await flush(el);
    expect(receipt.shadowRoot!.querySelector("[data-refund-reprint]")).toBeNull();
  });
  it("Bill gate reports an acknowledgment print refusal, permits retry, and blocks original opening while printing", async () => {
    let refuse!: (error: Error) => void;
    const reprintTenderRefund = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            refuse = reject;
          }),
      )
      .mockResolvedValue(undefined);
    const getTransactionReceipt = vi.fn().mockResolvedValue(saleResult);
    const { el, view } = await open({
      getTill: vi.fn().mockResolvedValue({ ...till, receiptLanguages: ["es-ES"] }),
      getTenderRefundAcknowledgment: vi.fn().mockResolvedValue(acknowledgment),
      reprintTenderRefund,
      getTransactionReceipt,
    });
    emit(view, "find-transaction-open", { row: refundRow() });
    await vi.waitFor(() => expect(refundView(el)).not.toBeNull());
    const receipt = refundView(el)!;
    emit(receipt, "reprint");
    await vi.waitFor(() => expect(receipt.busy).toBe(true));
    emit(receipt, "refund-original");
    await flush(el);
    expect(getTransactionReceipt).not.toHaveBeenCalled();
    expect(refundView(el)).toBe(receipt);
    refuse(new TypeError("printer offline"));
    await vi.waitFor(() => expect(appText(el)).toContain(t("refund_ack.print_failed")));
    const line = receipt.querySelector(".form-message")!;
    expect(line?.textContent).toContain(t("refund_ack.print_failed"));
    const actions = receipt.shadowRoot!.querySelector(".actions")!;
    expect(actions.getBoundingClientRect().top - line.getBoundingClientRect().bottom).toBe(12);
    expect(receipt.busy).toBe(false);
    const print = receipt.shadowRoot!.querySelector<HTMLElement>("[data-refund-reprint]")!;
    expect(print.textContent!.trim()).toBe(t("refund_ack.print"));
    print.click();
    await vi.waitFor(() => expect(reprintTenderRefund).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(receipt.busy).toBe(false);
    expect(receipt.shadowRoot!.querySelector("[data-refund-reprint]")).toBeNull();
    expect(appText(el)).not.toContain(t("refund_ack.print_failed"));
    emit(receipt, "refund-original");
    await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
    expect(getTransactionReceipt).toHaveBeenCalledExactlyOnceWith("sale-1", {
      signal: expect.any(AbortSignal),
    });
  });
  it("a full disk refuses an acknowledgment copy without losing the completed refund", async () => {
    const { el, view } = await open({
      getTill: vi.fn().mockResolvedValue({ ...till, receiptLanguages: ["es-ES"] }),
      getTenderRefundAcknowledgment: vi.fn().mockResolvedValue(acknowledgment),
      reprintTenderRefund: vi.fn().mockRejectedValue({ code: "storage.disk_full" }),
    });
    emit(view, "find-transaction-open", { row: refundRow() });
    await vi.waitFor(() => expect(refundView(el)).not.toBeNull());
    const receipt = refundView(el)!;

    emit(receipt, "reprint");
    await flush(el);

    expect(appText(el)).toContain(codeMessage("storage.disk_full"));
    expect(refundView(el)).toBe(receipt);
    expect(receipt.busy).toBe(false);
  });

  it("a device with no receipt printer says so when asked for an acknowledgment copy", async () => {
    const { el, view } = await open({
      getTill: vi.fn().mockResolvedValue({ ...till, receiptLanguages: ["es-ES"] }),
      getTenderRefundAcknowledgment: vi.fn().mockResolvedValue(acknowledgment),
      reprintTenderRefund: vi.fn().mockRejectedValue({ code: "receipt.no_printer", status: 409 }),
    });
    emit(view, "find-transaction-open", { row: refundRow() });
    await vi.waitFor(() => expect(refundView(el)).not.toBeNull());
    const receipt = refundView(el)!;

    emit(receipt, "reprint");
    await flush(el);

    expect(appText(el)).toContain(codeMessage("receipt.no_printer"));
    expect(appText(el)).not.toContain(t("refund_ack.print_failed"));
  });

  it("Bill gate opens only the first transaction while its receipt is loading", async () => {
    let finish!: (value: TillSaleResult) => void;
    const getTransactionReceipt = vi.fn(
      () =>
        new Promise<TillSaleResult>((done) => {
          finish = done;
        }),
    );
    const { el, view } = await open({ getTransactionReceipt });
    emit(view, "find-transaction-open", { row: transactionRow({ saleId: "sale-first" }) });
    emit(view, "find-transaction-open", { row: transactionRow({ saleId: "sale-second" }) });
    await flush(el);
    expect(getTransactionReceipt).toHaveBeenCalledExactlyOnceWith("sale-first", {
      signal: expect.any(AbortSignal),
    });
    expect(ticket(el)).toBeNull();
    finish(saleResult);
    await vi.waitFor(() => expect(ticket(el)?.result).toEqual(saleResult));
  });
  it("opens a refund as its own payment acknowledgment, with no invoice reads or refund-on-refund", async () => {
    const getTenderRefundAcknowledgment = vi.fn().mockResolvedValue(acknowledgment);
    const getTransactionReceipt = vi.fn().mockResolvedValue(saleResult),
      getRefundableTenders = vi.fn().mockResolvedValue([]);
    const { el, counter, view } = await open({
      getTenderRefundAcknowledgment,
      getTransactionReceipt,
      getRefundableTenders,
    });
    const findPath = location.pathname;
    counter.store.addProduct(coffee, "2");
    emit(view, "find-transaction-open", { row: refundRow() });
    await vi.waitFor(() => expect(refundView(el)).not.toBeNull());
    expect(getTenderRefundAcknowledgment.mock.calls[0]![0]).toBe("refund-1");
    expect(getTransactionReceipt).not.toHaveBeenCalled();
    expect(getRefundableTenders).not.toHaveBeenCalled();
    expect(ticket(el)).toBeNull();
    expect(refundView(el)!.shadowRoot!.querySelector("[data-give-back]")).toBeNull();
    expect(el.shadowRoot!.querySelector("till-give-back-dialog")).toBeNull();
    emit(refundView(el)!, "back-to-find-bill");
    await expect.poll(() => pageOf(el)?.hidden).toBe(false);
    expect(pageOf(el)).toBe(view);
    expect(location.pathname).toBe(findPath);
    expect(counter.store.lines[0]!.quantity).toBe("2");
    history.back();
    await expect.poll(() => pageOf(el)).toBeNull();
    expect(location.pathname).toBe("/app/tabs/counter/pane/basket");
  });
  it("uses the full invoice's own bill when the opening row lacks it", async () => {
    const getReceiptPrintStatus = vi.fn().mockResolvedValue({ status: "not_queued" });
    const { view } = await open({
      getTransactionReceipt: vi.fn().mockResolvedValue({
        ...saleResult,
        invoiceType: "F1",
        workingOrderId: "bill-7",
      }),
      getReceiptPrintStatus,
    });
    emit(view, "find-transaction-open", { row: transactionRow({ workingOrderId: null }) });
    await vi.waitFor(() => expect(getReceiptPrintStatus).toHaveBeenCalledWith("bill-7"));
  });
  it("Refund Original leaves a simplified receipt without a bill print read", async () => {
    const receipt = { ...saleResult, invoiceType: "F2", workingOrderId: "bill-7" };
    const getReceiptPrintStatus = vi.fn().mockResolvedValue({ status: "not_queued" });
    const { el, view } = await open({
      getTenderRefundAcknowledgment: vi.fn().mockResolvedValue(acknowledgment),
      getTransactionReceipt: vi.fn().mockResolvedValue(receipt),
      getReceiptPrintStatus,
    });
    emit(view, "find-transaction-open", { row: refundRow() });
    await vi.waitFor(() => expect(refundView(el)).not.toBeNull());
    emit(refundView(el)!, "refund-original");
    await vi.waitFor(() => expect(ticket(el)?.result).toEqual(receipt));
    expect(getReceiptPrintStatus).not.toHaveBeenCalled();
  });
  it("Refund Original shows billed F1 delivery and sends Email and Print", async () => {
    const sent = { ...refusedEmail, status: "sent", failureCode: null };
    const office = equipmentItem("office", "Office", { kind: "a4" });
    const getReceiptPrintStatus = vi.fn().mockResolvedValue({ status: "not_queued" });
    const getInvoiceDeliveries = vi.fn().mockResolvedValue({
      current: sent,
      history: [sent],
      originalCompleted: true,
      originalPrinterId: null,
      actions: {
        email: { designation: "duplicate" },
        print: { printers: [office], designation: "duplicate" },
        retryOriginal: null,
        receiptInstead: null,
      },
    });
    const requestEmailDelivery = vi.fn().mockResolvedValue({});
    const requestPrintDelivery = vi.fn().mockResolvedValue({});
    const { el, view } = await open({
      getTenderRefundAcknowledgment: vi.fn().mockResolvedValue(acknowledgment),
      getTransactionReceipt: vi.fn().mockResolvedValue({
        ...saleResult,
        invoiceType: "F1",
        workingOrderId: "bill-7",
      }),
      getDeviceEquipment: vi
        .fn()
        .mockResolvedValue({ roles: [roleOf("invoice", office, [office])] }),
      getReceiptPrintStatus,
      getInvoiceDeliveries,
      requestEmailDelivery,
      requestPrintDelivery,
    });
    emit(view, "find-transaction-open", { row: refundRow() });
    await vi.waitFor(() => expect(refundView(el)).not.toBeNull());
    emit(refundView(el)!, "refund-original");
    const checkReads = async (count: number) =>
      vi.waitFor(() => {
        expect(getInvoiceDeliveries).toHaveBeenNthCalledWith(count, "bill-7");
        expect(getReceiptPrintStatus).toHaveBeenNthCalledWith(count, "bill-7");
      });
    await checkReads(1);
    const root = ticket(el)!.shadowRoot!;
    await vi.waitFor(() => expect(root.textContent).toContain(sent.invoiceRecipientEmail));
    emit(ticket(el)!, "email-invoice");
    await flush(el);
    emit(root.querySelector("wt-invoice-email-dialog")!, "invoice-email-send", {
      recipient: "copy@example.com",
    });
    await checkReads(2);
    expect(requestEmailDelivery).toHaveBeenCalledExactlyOnceWith(
      "bill-7",
      "copy@example.com",
      expect.any(String),
    );
    await printAgain(el);
    await checkReads(3);
    expect(requestPrintDelivery).toHaveBeenCalledExactlyOnceWith(
      "bill-7",
      "office",
      expect.any(String),
    );
    expect(requestPrintDelivery.mock.calls[0]![2]).not.toBe(requestEmailDelivery.mock.calls[0]![2]);
  });
  describe("a receipt with no bill of its own", () => {
    const corrects = { invoiceNumber: "A/12", issuedAt: "2026-10-14T21:30:00Z" };
    const wentNoWay = {
      ...refusedEmail,
      id: "listed",
      medium: "receipt",
      failureCode: null,
      invoiceRecipientEmail: undefined,
    };
    const sent = { ...refusedEmail, status: "sent", failureCode: null };
    const delivery = (current: object, offered: boolean) => ({
      current,
      history: [current],
      originalCompleted: !offered,
      originalPrinterId: null,
      actions: {
        email: offered ? { designation: "original" } : null,
        print: null,
        retryOriginal: null,
        receiptInstead: null,
      },
    });
    it.each([
      ["correction", { invoiceType: "R5", corrects }],
      ["payer's own receipt", { invoiceType: "F2" }],
    ])("sends a listed %s by email from Find a bill", async (_, document) => {
      const getTransactionDeliveries = vi
        .fn()
        .mockResolvedValueOnce(delivery(wentNoWay, true))
        .mockResolvedValue(delivery(sent, false));
      const emailTransactionInvoice = vi.fn().mockResolvedValue({});
      const { el, view } = await open({
        getTransactionReceipt: vi
          .fn()
          .mockResolvedValue({ ...saleResult, ...document, deliveryTracked: true }),
        getTransactionReceiptPrint: vi.fn().mockResolvedValue({ status: "not_queued" }),
        getTransactionDeliveries,
        emailTransactionInvoice,
      });
      emit(view, "find-transaction-open", {
        row: transactionRow({ saleId: "sale-9", workingOrderId: null }),
      });
      await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
      const root = ticket(el)!.shadowRoot!;
      const button = () => root.querySelector<HTMLElement>('[data-test="email-invoice"]');
      await vi.waitFor(() => expect(button()?.textContent?.trim()).toBe(t("invoice.email_send")));
      button()!.click();
      await vi.waitFor(() => expect(root.querySelector("wt-invoice-email-dialog")).not.toBeNull());
      emit(root.querySelector("wt-invoice-email-dialog")!, "invoice-email-send", {
        recipient: "ana@example.com",
      });
      await vi.waitFor(() => expect(getTransactionDeliveries).toHaveBeenCalledTimes(2));
      expect(emailTransactionInvoice).toHaveBeenCalledExactlyOnceWith(
        "sale-9",
        "ana@example.com",
        expect.any(String),
      );
      await vi.waitFor(() => expect(button()).toBeNull());
      expect(root.querySelector('[data-test="delivery-status"]')?.textContent).toBe(
        t("paid.receipt_emailed"),
      );
    });
    const waitingPrint = { ...wentNoWay, id: null, status: "queued", at: null };
    const printedLate = { ...wentNoWay, lateSuccess: true };
    const no = "invoice.delivery_failed";
    const doubt = "invoice.delivery_unknown";
    const queued = { status: "queued", jobId: "j1", canRetry: false };
    const printing = { ...queued, status: "printing" };
    const failedOnce = { status: "failed", jobId: "j1", canRetry: false };
    const gaveUp = { status: "failed", jobId: "j1", canRetry: true };
    const notQueued = { status: "not_queued" };
    const openUndelivered = async (
      workingOrderId: string | null,
      current: object,
      print: object,
      email: boolean,
      undelivered: boolean,
      others: (typeof BAR_PRINTER)[] = [],
      own: typeof BAR_PRINTER | null = BAR_PRINTER,
    ) => {
      const attempt = print === printing ? "sending" : print === gaveUp ? "failed" : "queued";
      const status = {
        ...delivery(current, email),
        // The box adds the print as the oldest attempt, queued while it has tries left.
        ...(current !== waitingPrint && print !== notQueued
          ? { history: [current, { ...waitingPrint, status: attempt }] }
          : {}),
        originalCompleted: false,
        ...(undelivered ? { undelivered } : {}),
        ...(undelivered && (print === queued || print === failedOnce)
          ? { stuckPrinterId: BAR_PRINTER.id }
          : {}),
      };
      const reads = vi.fn().mockResolvedValue(status);
      const reprintTransaction = vi.fn().mockResolvedValue(undefined);
      const { el, view } = await open({
        getDeviceEquipment: vi.fn().mockResolvedValue({
          roles: [
            roleOf("receipt", own, [own?.available === false ? own : BAR_PRINTER, ...others]),
          ],
        }),
        getTransactionReceipt: vi.fn().mockResolvedValue({
          ...saleResult,
          invoiceType: "F2",
          ...(workingOrderId ? { workingOrderId } : { deliveryTracked: true }),
        }),
        getTransactionReceiptPrint: vi.fn().mockResolvedValue(print),
        getReceiptPrintStatus: vi.fn().mockResolvedValue(print),
        getTransactionDeliveries: reads,
        getReceiptEmailDeliveries: reads,
        reprintTransaction,
      });
      emit(view, "find-transaction-open", {
        row: transactionRow({ saleId: "sale-9", workingOrderId }),
      });
      await vi.waitFor(() =>
        expect(
          ticket(el)?.shadowRoot!.querySelector('[data-test="original-delivery"]'),
        ).toBeTruthy(),
      );
      const root = ticket(el)!.shadowRoot!;
      return {
        el,
        root,
        box: root.querySelector('[data-test="original-delivery"]')!,
        reprintTransaction,
        reads,
      };
    };
    const payersOwn = null;
    describe.each([true, false])("the box can email: %s", (email) => {
      it.each([
        ["a payer's own receipt waiting at a stuck printer", payersOwn, waitingPrint, queued],
        ["a bill's receipt waiting at a stuck printer", "bill-7", waitingPrint, queued],
        ["a listed bill's receipt", "bill-7", wentNoWay, notQueued],
        ["a listed receipt the printer spoke for late", "bill-7", printedLate, notQueued, doubt],
      ] as const)(
        "says so in amber on %s",
        async (_, workingOrderId, current, print, words: typeof no | typeof doubt = no) => {
          const { box } = await openUndelivered(workingOrderId, current, print, email, true);
          expect(box.querySelector('[data-test="delivery-status"]')?.textContent).toBe(t(words));
          expect(box.hasAttribute("data-warning")).toBe(true);
          expect(box.querySelector('[data-test="email-invoice"]') !== null).toBe(email);
        },
      );
    });
    it.each([
      ["whose print was queued seconds ago", waitingPrint, queued],
      ["since made a full invoice", wentNoWay, notQueued],
    ])("draws no delivery section for a receipt %s", async (_, current, print) => {
      const { box } = await openUndelivered("bill-7", current, print, false, false);
      expect(box.getBoundingClientRect().height).toBe(0);
    });
    it("says only that the print failed on an undelivered receipt whose print gave up", async () => {
      const { box } = await openUndelivered("bill-7", wentNoWay, gaveUp, false, true);
      expect(box.hasAttribute("data-warning")).toBe(true);
      expect(box.textContent).toContain(t("invoice.print_failed"));
      expect(box.textContent).not.toContain(t(no));
    });
    const terrace = { ...BAR_PRINTER, id: "terrace", name: "Terrace" };
    const patio = { ...BAR_PRINTER, id: "patio", name: "Patio" };
    const OFF = { ...BAR_PRINTER, available: false };
    it.each([
      ["one whose email and first try failed", "bill-7", BAR_PRINTER, refusedEmail, failedOnce],
      ["one whose email failed", "bill-7", BAR_PRINTER, refusedEmail, queued],
      ["a bill's receipt", "bill-7", BAR_PRINTER, waitingPrint, queued],
      ["a payer's own receipt", payersOwn, BAR_PRINTER, waitingPrint, queued],
      ["a receipt sent elsewhere", "bill-7", terrace, waitingPrint, queued, "Terrace", "Patio"],
      ["a receipt from a phone", "bill-7", null, waitingPrint, queued],
      ["a listed receipt between tries", "bill-7", BAR_PRINTER, wentNoWay, failedOnce],
    ] as const)(
      "Print again moves %s from a stuck printer, which it never lists, to another",
      async (_, bill, own, current, print, first: string = "Patio", second: string = "Terrace") => {
        const others = [terrace, patio];
        const opened = await openUndelivered(bill, current, print, false, true, others, own);
        const { el, root, reprintTransaction } = opened;
        const row = root.querySelector<WtChoiceTile>("[data-test=reprint]")!;
        await vi.waitFor(() => expect(row.hint).toBe(first));
        await userEvent.click(row);
        await flush(el);
        const box = root.querySelector<WtCombobox>("wt-combobox[name=printerId]")!;
        expect(box.options.map(({ label }) => label)).toEqual([first, second]);
        const sheet = root.querySelector(".print-again-content")!;
        expect(sheet.textContent).not.toContain(t("paid.receipt_active"));
        const button = root.querySelector<HTMLElement>("[data-print-again]")!;
        expect(button.textContent!.trim()).toBe(fill(t("invoice.print_on"), { printer: first }));
        await userEvent.click(button);
        await vi.waitFor(() => expect(reprintTransaction).toHaveBeenCalledOnce());
        expect(reprintTransaction).toHaveBeenCalledWith("sale-9", undefined, first.toLowerCase());
      },
    );
    it("Print again prints a listed bill's receipt on another printer when the device has none", async () => {
      const opened = await openUndelivered("bill-7", wentNoWay, notQueued, false, true, [], null);
      const { el, root, reprintTransaction } = opened;
      await userEvent.click(root.querySelector("[data-test=reprint]")!);
      await flush(el);
      await userEvent.click(root.querySelector("[data-print-again]")!);
      await vi.waitFor(() => expect(reprintTransaction).toHaveBeenCalledOnce());
      expect(reprintTransaction).toHaveBeenCalledWith("sale-9", undefined, BAR_PRINTER.id);
    });
    it.each([
      ["a bill's receipt", "bill-7", true, []],
      ["a payer's own receipt", payersOwn, true, []],
      ["a receipt queued seconds ago", "bill-7", false, [patio]],
      ["a listed receipt queued seconds ago", "bill-7", false, [patio], wentNoWay],
      ["a listed receipt between tries", "bill-7", false, [patio], wentNoWay, failedOnce],
    ] as const)("offers no copy of %s whose first paper still waits", async (...sent) => {
      const [, bill, stuck, others, current = waitingPrint, print = queued] = sent;
      const opened = await openUndelivered(bill, current, print, false, stuck, [...others]);
      const { el, root } = opened;
      const row = root.querySelector<WtChoiceTile>("[data-test=reprint]")!;
      await userEvent.click(row);
      await flush(el);
      expect(row.hint).toBe("");
      expect(root.querySelector("wt-combobox[name=printerId]")).toBeNull();
      const note = root.querySelector(".print-again-content .note p")!;
      expect(note.textContent).toBe(t("paid.receipt_active"));
      const button = root.querySelector(".print-again-content wt-form-actions wt-button")!;
      expect(button.getBoundingClientRect().top - note.getBoundingClientRect().bottom).toBeCloseTo(
        12,
        1,
      );
    });
    it.each([
      ["queued after a failed email", refusedEmail, queued],
      ["listed and being printed", wentNoWay, printing],
      ["listed whose print gave up", wentNoWay, gaveUp],
      ["of a guest's own, listed and queued", wentNoWay, queued, payersOwn],
    ] as const)("still offers this printer for a receipt %s", async (...sent) => {
      const [, current, print, bill = "bill-7"] = sent;
      const { el, root } = await openUndelivered(bill, current, print, false, print === gaveUp);
      await userEvent.click(root.querySelector("[data-test=reprint]")!);
      await flush(el);
      const box = root.querySelector<WtCombobox>("wt-combobox[name=printerId]");
      expect(box?.options.map(({ label }) => label)).toEqual([BAR_PRINTER.name]);
    });
    it.each([
      ["a bill's receipt", "bill-7", waitingPrint, [], BAR_PRINTER, false],
      ["a payer's own receipt", payersOwn, waitingPrint, [], BAR_PRINTER, false],
      ["a listed receipt", "bill-7", wentNoWay, [], BAR_PRINTER, false],
      ["a receipt on a device with only another printer", "bill-7", waitingPrint, [], null, false],
      ["a receipt on a device with every printer off", "bill-7", waitingPrint, [], OFF, true],
    ] as const)(
      "once the print of %s gave up, Retry original stands only where Print again lists no printer",
      async (...sent) => {
        const [, bill, current, others, own, retry] = sent;
        const gone = current === waitingPrint ? { ...current, status: "failed" } : current;
        const listed = current === wentNoWay;
        const opened = await openUndelivered(bill, gone, gaveUp, false, listed, [...others], own);
        const root = opened.root;
        await flush(opened.el);
        expect(root.querySelector("[data-test=retry-receipt]") !== null).toBe(retry);
        await userEvent.click(root.querySelector("[data-test=reprint]")!);
        await flush(opened.el);
        expect(root.querySelector("wt-combobox[name=printerId]") === null).toBe(retry);
      },
    );
    it("offers another printer once a listed receipt left open becomes stuck", async () => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      onTestFinished(() => void vi.useRealTimers());
      const opened = await openUndelivered("bill-7", wentNoWay, queued, false, false, [patio]);
      const { root, reads } = opened;
      const row = root.querySelector<WtChoiceTile>("[data-test=reprint]")!;
      await vi.waitFor(() => expect(row.hint).toBe(""));
      const stuck = { undelivered: true, stuckPrinterId: BAR_PRINTER.id };
      reads.mockResolvedValue({ ...(await reads()), ...stuck });
      await vi.advanceTimersByTimeAsync(5_000);
      await vi.waitFor(() => expect(row.hint).toBe("Patio"));
    });
    it.each([
      ["may have arrived", "unknown", true],
      ["failed", "failed", false],
    ] as const)(
      "offers a language for the next print of a correction whose email %s: %s, %s",
      async (_, status, offered) => {
        const email = { ...refusedEmail, status };
        const { el, view } = await open({
          getTill: vi.fn().mockResolvedValue({ ...till, receiptLanguages: ["es-ES", "ca-ES"] }),
          getDeviceEquipment: vi.fn().mockResolvedValue({
            roles: [roleOf("receipt", BAR_PRINTER, [BAR_PRINTER])],
          }),
          getTransactionReceipt: vi.fn().mockResolvedValue({
            ...saleResult,
            invoiceType: "R5",
            corrects,
            locale: "es-ES",
            deliveryTracked: true,
          }),
          getTransactionReceiptPrint: vi.fn().mockResolvedValue({ status: "not_queued" }),
          getTransactionDeliveries: vi.fn().mockResolvedValue(delivery(email, true)),
        });
        emit(view, "find-transaction-open", {
          row: transactionRow({ saleId: "sale-9", workingOrderId: null }),
        });
        await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
        const root = ticket(el)!.shadowRoot!;
        await vi.waitFor(() =>
          expect(root.querySelector('[data-test="delivery-status"]')).not.toBeNull(),
        );
        root.querySelector<HTMLElement>("[data-test=reprint]")!.click();
        await vi.waitFor(() =>
          expect(root.querySelector("wt-combobox[name=printerId]")).not.toBeNull(),
        );
        expect(root.querySelector("wt-combobox[name=language]") !== null).toBe(offered);
      },
    );
    it("shows no delivery section for an ordinary correction", async () => {
      const getTransactionDeliveries = vi.fn().mockResolvedValue(delivery(wentNoWay, true));
      const { el, view } = await open({
        getTransactionReceipt: vi
          .fn()
          .mockResolvedValue({ ...saleResult, invoiceType: "R5", corrects }),
        getTransactionDeliveries,
      });
      emit(view, "find-transaction-open", { row: transactionRow({ workingOrderId: null }) });
      await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
      await flush(el);
      expect(getTransactionDeliveries).not.toHaveBeenCalled();
      expect(ticket(el)!.shadowRoot!.querySelector('[data-test="original-delivery"]')).toBeNull();
    });
  });
  it("opens the refund's original fiscal receipt through its sale identity and leaves its filed totals unchanged", async () => {
    const getTransactionReceipt = vi.fn().mockResolvedValue(saleResult);
    const { el, view } = await open({
      getTenderRefundAcknowledgment: vi.fn().mockResolvedValue(acknowledgment),
      getTransactionReceipt,
    });
    emit(view, "find-transaction-open", { row: refundRow() });
    await vi.waitFor(() => expect(refundView(el)).not.toBeNull());
    emit(refundView(el)!, "refund-original");
    await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
    expect(getTransactionReceipt.mock.calls[0]![0]).toBe("sale-1");
    expect(ticket(el)!.result).toEqual(saleResult);
    expect(refundView(el)).toBeNull();
    emit(ticket(el)!, "back-to-find-bill");
    await expect.poll(() => pageOf(el)?.hidden).toBe(false);
    expect(pageOf(el)).toBe(view);
  });
  it.each(["back", "api", "detach", "logout"])(
    "ignores a refund acknowledgment that answers after %s",
    async (departure) => {
      let answer!: (value: unknown) => void;
      const getTenderRefundAcknowledgment = vi.fn(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
      const { el, view } = await open({ getTenderRefundAcknowledgment });
      emit(view, "find-transaction-open", { row: refundRow() });
      await vi.waitFor(() => expect(getTenderRefundAcknowledgment).toHaveBeenCalledOnce());
      if (departure === "back") {
        history.back();
        await vi.waitFor(() => expect(pageOf(el)).toBeNull());
      } else if (departure === "api") el.api = { ...el.api } as unknown as TillApi;
      else if (departure === "detach") el.remove();
      else emit(shell(el)!, "logout");
      await flush(el);
      answer(acknowledgment);
      await flush(el);
      await new Promise(requestAnimationFrame);
      await flush(el);
      expect(refundView(el)).toBeNull();
      expect(ticket(el)).toBeNull();
    },
  );
  it("reprints the acknowledgment with its refund identity and chosen language, never an invoice", async () => {
    const reprintTenderRefund = vi.fn().mockResolvedValue(undefined),
      reprintTransaction = vi.fn(),
      reprint = vi.fn();
    const { el, view } = await open({
      getTill: vi.fn().mockResolvedValue({ ...till, receiptLanguages: ["es-ES", "ca-ES"] }),
      getTenderRefundAcknowledgment: vi.fn().mockResolvedValue(acknowledgment),
      reprintTenderRefund,
      reprintTransaction,
      reprint,
    });
    emit(view, "find-transaction-open", { row: refundRow() });
    await vi.waitFor(() => expect(refundView(el)).not.toBeNull());
    emit(refundView(el)!, "reprint");
    await flush(el);
    const chooser = el.shadowRoot!.querySelector("till-reprint-language-dialog")!;
    expect(chooser.shadowRoot!.querySelector("wt-dialog")!.heading).toBe("Reimprimir ticket");
    emit(chooser, "reprint-language-confirm", { language: "ca-ES" });
    await vi.waitFor(() =>
      expect(reprintTenderRefund).toHaveBeenCalledExactlyOnceWith("refund-1", "ca-ES"),
    );
    expect(reprintTransaction).not.toHaveBeenCalled();
    expect(reprint).not.toHaveBeenCalled();
  });
  it("keeps a refund load failure on the list and lets the same row be retried", async () => {
    const getTenderRefundAcknowledgment = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(acknowledgment);
    const { el, view } = await open({ getTenderRefundAcknowledgment });
    emit(view, "find-transaction-open", { row: refundRow() });
    await vi.waitFor(() => expect(appText(el)).toContain(t("refund_ack.load_failed")));
    expect(pageOf(el)).toBe(view);
    expect(refundView(el)).toBeNull();
    emit(view, "find-transaction-open", { row: refundRow() });
    await vi.waitFor(() => expect(refundView(el)).not.toBeNull());
  });

  it("an API replacement releases the old refund read so a new context can open the same row", async () => {
    let answer!: (value: unknown) => void;
    const oldRead = vi.fn(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { el, view } = await open({ getTenderRefundAcknowledgment: oldRead });
    emit(view, "find-transaction-open", { row: refundRow() });
    await vi.waitFor(() => expect(oldRead).toHaveBeenCalledOnce());
    const nextRead = vi.fn().mockResolvedValue(acknowledgment);
    el.api = { ...el.api, getTenderRefundAcknowledgment: nextRead } as unknown as TillApi;
    await flush(el);
    emit(view, "find-transaction-open", { row: refundRow() });
    await vi.waitFor(() => expect(refundView(el)).not.toBeNull());
    expect(nextRead).toHaveBeenCalledOnce();
    answer({ ...acknowledgment, invoiceNumber: "OLD CONTEXT" });
    await flush(el);
    await new Promise(requestAnimationFrame);
    await flush(el);
    expect(refundView(el)!.acknowledgment).toMatchObject({ invoiceNumber: "F/0012" });
  });
  it("a refund print is sent once while busy and its late refusal cannot replace a new visit's error", async () => {
    let refuse!: (error: unknown) => void;
    const reprintTenderRefund = vi.fn(
      () =>
        new Promise((_resolve, reject) => {
          refuse = reject;
        }),
    );
    const { el, view } = await open({
      getTill: vi.fn().mockResolvedValue({ ...till, receiptLanguages: ["es-ES"] }),
      getTenderRefundAcknowledgment: vi.fn().mockResolvedValue(acknowledgment),
      reprintTenderRefund,
    });
    emit(view, "find-transaction-open", { row: refundRow() });
    await vi.waitFor(() => expect(refundView(el)).not.toBeNull());
    const old = refundView(el)!;
    emit(old, "reprint");
    emit(old, "reprint");
    await flush(el);
    expect(reprintTenderRefund).toHaveBeenCalledExactlyOnceWith("refund-1", undefined);
    expect(old.busy).toBe(true);
    emit(old, "back-to-find-bill");
    await expect.poll(() => pageOf(el)?.hidden).toBe(false);
    emit(view, "find-transaction-open", { row: refundRow() });
    await vi.waitFor(() => expect(refundView(el)).not.toBeNull());
    refuse(new Error("late offline"));
    await flush(el);
    await new Promise(requestAnimationFrame);
    await flush(el);
    expect(
      el.shadowRoot!.querySelector(".error[role=alert], .error > .form-message[role=alert]"),
    ).toBeNull();
    expect(refundView(el)!.busy).toBe(false);
  });
  it("Back cancels an original-invoice read from a refund and a late invoice cannot replace Transactions", async () => {
    let answer!: (value: TillSaleResult) => void;
    const getTransactionReceipt = vi.fn<TillApi["getTransactionReceipt"]>(
      () =>
        new Promise<TillSaleResult>((resolve) => {
          answer = resolve;
        }),
    );
    const { el, view } = await open({
      getTenderRefundAcknowledgment: vi.fn().mockResolvedValue(acknowledgment),
      getTransactionReceipt,
    });
    emit(view, "find-transaction-open", { row: refundRow() });
    await vi.waitFor(() => expect(refundView(el)).not.toBeNull());
    const old = refundView(el)!;
    emit(old, "refund-original");
    await vi.waitFor(() => expect(getTransactionReceipt).toHaveBeenCalledOnce());
    const findPath = location.pathname.replace(/\/document\/open$/, "");
    history.back();
    await expect.poll(() => pageOf(el)?.hidden).toBe(false);
    expect(getTransactionReceipt.mock.calls[0]![1]!.signal!.aborted).toBe(true);
    answer(saleResult);
    await flush(el);
    await new Promise(requestAnimationFrame);
    await flush(el);
    expect(ticket(el)).toBeNull();
    expect(refundView(el)).toBeNull();
    expect(pageOf(el)).toBe(view);
    expect(location.pathname).toBe(findPath);
  });

  it("freshens a bill by ID before showing the selected unpaid-invoice collector", async () => {
    let resolve!: (value: Awaited<ReturnType<TillApi["getFindBill"]>>) => void;
    const getFindBill = vi.fn<TillApi["getFindBill"]>(
      () =>
        new Promise<Awaited<ReturnType<TillApi["getFindBill"]>>>((done) => {
          resolve = done;
        }),
    );
    const { el, counter, view } = await open({
      getFindBill,
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          workingOrderId: "bill-1",
          total: "17.25",
          outstanding: "17.25",
          status: "placed",
        }),
      ),
    });
    counter.store.addProduct(coffee, "1");
    emit(view, "find-bill-open", { row: billRow() });
    await vi.waitFor(() => expect(getFindBill).toHaveBeenCalledTimes(1));
    expect(getFindBill.mock.calls[0]![0]).toBe("bill-1");
    expect(el.shadowRoot!.querySelector("till-find-bill-dialog")).toBeNull();
    resolve({
      ...billRow({
        invoiceNumber: "F/99",
        total: "17.25",
        paid: "0.00",
        state: "unpaid",
        orderStatus: "placed",
        stillOwed: "17.25",
        collectionStatus: "left_without_paying",
        departedAt: "2026-10-14T20:00:00Z",
      }),
      edit: null,
      close: null,
    });
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-find-bill-dialog")).not.toBeNull(),
    );
    const collector = el.shadowRoot!.querySelector("till-find-bill-dialog")!;
    await collector.updateComplete;
    expect(collector.shadowRoot!.querySelector("[name=bill-search]")).toBeNull();
    expect(collector.shadowRoot!.textContent).toContain("F/99");
    expect(counter.store.lines).toHaveLength(1);
    const pay = await openCollectionPay(el);
    expect(pay.shadowRoot!.querySelector("[data-quiet-pay-amount]")!.textContent).toBe(
      formatMoney("17.25", currentLocale()),
    );
  });
  it("a refused fresh bill read keeps the basket and page without collecting", async () => {
    const collectOrder = vi.fn();
    const getFindBill = vi.fn().mockRejectedValue({ code: "working_order.not_found" });
    const { el, counter, view } = await open({ getFindBill, collectOrder });
    counter.store.addProduct(coffee, "1");
    emit(view, "find-bill-open", { row: billRow() });
    await vi.waitFor(() => expect(getFindBill).toHaveBeenCalledTimes(1));
    await flush(el);
    expect(pageOf(el)).toBe(view);
    expect(counter.store.lines).toHaveLength(1);
    expect(collectOrder).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("till-find-bill-dialog")).toBeNull();
    expect(appText(el)).toContain(t("held.stale"));
  });
  it("an edited basket can stay or discard before a fresh held order replaces it", async () => {
    const retrieveWorkingOrder = vi.fn().mockResolvedValue({
      zoneId: null,
      kitchenNote: {
        scope: { workingOrderId: "bill-1" },
        note: null,
        revision: 0,
        ownerRevision: 3,
      },
      id: "bill-1",
      orderNumber: 42,
      label: "Held",
      revision: 3,
      discounts: [],
      lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "3.000" }],
    });
    const { el, counter, view } = await open({
      getFindBill: vi.fn().mockResolvedValue(billRow({ state: "held", paid: "0.00" })),
      retrieveWorkingOrder,
    });
    counter.store.addProduct(coffee, "1");
    await flush(el);
    emit(view, "find-bill-open", { row: billRow() });
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("wt-unsaved-changes")?.open).toBe(true),
    );
    expect(retrieveWorkingOrder).not.toHaveBeenCalled();
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await question.updateComplete;
    question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
    await flush(el);
    expect(pageOf(el)).toBe(view);
    expect(counter.store.lines[0]!.quantity).toBe("1");
    emit(view, "find-bill-open", { row: billRow() });
    await vi.waitFor(() => expect(question.open).toBe(true));
    question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await vi.waitFor(() => expect(counter.store.id).toBe("bill-1"));
    expect(pageOf(el)).toBeNull();
    expect(counter.store.lines[0]!.quantity).toBe("3");
  });
  it("a partly paid counter bill enters bill payments without using whole-order collection", async () => {
    const collectOrder = vi.fn(),
      recordSale = vi.fn();
    const getBillBalance = vi.fn().mockResolvedValue({
      workingOrderId: "bill-1",
      status: "open",
      total: "25.10",
      received: "5.00",
      reserved: "0.00",
      outstanding: "20.10",
      tips: "0.00",
      payments: [],
    });
    const { el, counter, view } = await open({
      getFindBill: vi.fn().mockResolvedValue(billRow()),
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: "bill-1" },
          note: null,
          revision: 0,
          ownerRevision: 3,
        },
        id: "bill-1",
        orderNumber: 42,
        label: "Partial",
        revision: 3,
        discounts: [],
        lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
      }),
      getBillBalance,
      collectOrder,
      recordSale,
    });
    emit(view, "find-bill-open", { row: billRow() });
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).not.toBeNull(),
    );
    expect(counter.store.id).toBe("bill-1");
    expect(getBillBalance).toHaveBeenCalledWith("bill-1");
    expect(collectOrder).not.toHaveBeenCalled();
    expect(recordSale).not.toHaveBeenCalled();
  });

  it("a historical F1 linked to an order keeps that order's original delivery controls", async () => {
    const filed = { ...saleResult, invoiceType: "F1" as const, invoiceNumber: "FF/7" };
    const getReceiptPrintStatus = vi.fn().mockResolvedValue({ status: "not_queued" });
    const { el, view } = await open({
      getTransactionReceipt: vi.fn().mockResolvedValue(filed),
      getReceiptPrintStatus,
      getInvoiceDeliveries: vi.fn().mockResolvedValue(emailDeliveryStatus),
      getDeviceEquipment: vi.fn().mockResolvedValue(receiptPrinterEquipment()),
      reprintTransaction: vi.fn().mockResolvedValue(undefined),
    });
    emit(view, "find-transaction-open", { row: transactionRow({ workingOrderId: "wo-filed" }) });
    await vi.waitFor(() =>
      expect(ticket(el)?.originalReceiptPrint).toEqual({ status: "not_queued" }),
    );
    await ticket(el)!.updateComplete;
    expect(getReceiptPrintStatus).toHaveBeenCalledWith("wo-filed");
    await printAgain(el);
    expect(currentApi.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-filed");
    expect(currentApi.reprintTransaction).not.toHaveBeenCalled();
    await vi.waitFor(() =>
      expect(ticket(el)!.shadowRoot!.textContent).toContain(refusedEmail.invoiceRecipientEmail),
    );
    expect(currentApi.collectOrder).not.toHaveBeenCalled();
    expect(currentApi.recordSale).not.toHaveBeenCalled();
  });
  it.each([
    ["may have arrived", "unknown", true],
    ["failed", "failed", false],
  ] as const)(
    "prints a bill's receipt whose email %s, with nothing printed yet, as a copy: %s, %s",
    async (_, status, copy) => {
      const email = { ...refusedEmail, status };
      const { el, view } = await open({
        getTransactionReceipt: vi.fn().mockResolvedValue({ ...saleResult, invoiceType: "F2" }),
        getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
        getReceiptEmailDeliveries: vi
          .fn()
          .mockResolvedValue({ ...emailDeliveryStatus, current: email, history: [email] }),
        getDeviceEquipment: vi.fn().mockResolvedValue(receiptPrinterEquipment()),
        reprintTransaction: vi.fn().mockResolvedValue(undefined),
      });
      emit(view, "find-transaction-open", {
        row: transactionRow({ saleId: "sale-9", workingOrderId: "wo-filed" }),
      });
      await vi.waitFor(() =>
        expect(ticket(el)?.deliveries?.current).toMatchObject({ medium: "email", status }),
      );
      await vi.waitFor(() =>
        expect(ticket(el)!.originalReceiptPrint).toEqual({ status: "not_queued" }),
      );
      await printAgain(el);
      if (copy) {
        await vi.waitFor(() => expect(currentApi.reprintTransaction).toHaveBeenCalledOnce());
        expect(vi.mocked(currentApi.reprintTransaction).mock.calls[0]![0]).toBe("sale-9");
        expect(currentApi.printReceipt).not.toHaveBeenCalled();
      } else {
        await vi.waitFor(() =>
          expect(currentApi.printReceipt).toHaveBeenCalledExactlyOnceWith("wo-filed"),
        );
        expect(currentApi.reprintTransaction).not.toHaveBeenCalled();
      }
    },
  );
  it("Back returns keyboard focus to Bills", async () => {
    const { el } = await open({}, false);
    history.back();
    await vi.waitFor(() => expect(pageOf(el)).toBeNull());
    await flush(el);
    const bar = shell(el)!.shadowRoot!;
    expect(bar.activeElement?.textContent?.trim()).toBe(t("floor.bills"));
  });
  it.each([
    ["is gone", { code: "working_order.not_found", status: 404 }, "held.stale"],
    ["fails for another reason", { code: "server.internal", status: 500 }, "held.open_failed"],
  ] as const)(
    "a held retrieval whose order %s leaves the current basket on the page and says so",
    async (_label, refusal, key) => {
      const { el, view, counter } = await open({
        getFindBill: vi.fn().mockResolvedValue(billRow({ paid: "0.00", state: "held" })),
        retrieveWorkingOrder: vi.fn().mockRejectedValue(refusal),
      });
      emit(view, "find-bill-open", { row: billRow() });
      await vi.waitFor(() => expect(currentApi.retrieveWorkingOrder).toHaveBeenCalled());
      await flush(el);
      expect(pageOf(el)).toBe(view);
      expect(counter.store.lines).toHaveLength(0);
      expect(appText(el)).toContain(t(key));
      expect(appText(el)).not.toContain(
        t(key === "held.stale" ? "held.open_failed" : "held.stale"),
      );
    },
  );

  it.each(["placed", "open", "held", "set menu"] as const)(
    "shows a failed counted card only on the reopened Counter order (%s)",
    async (route) => {
      const saved = await stubApi().retrieveWorkingOrder("wo-1");
      const row = billRow({
        workingOrderId: "wo-1",
        orderStatus: route === "open" || route === "held" ? "open" : "placed",
        state: route === "held" ? "held" : "part-paid",
        paid: route === "held" ? "0.00" : "80.00",
        total: route === "held" ? "40.00" : "120.00",
        stillOwed: "40.00",
        invoiceNumber: route === "open" || route === "held" ? null : "S/101",
      });
      const { el, view, counter } = await open({
        getFindBill: vi.fn().mockResolvedValue({ ...row, failedCountedCard: "42.00" }),
        retrievePlacedOrder: vi.fn().mockImplementation(async (id: string) => ({
          ...saved,
          id,
          invoiced: true,
          setMenus: route === "set menu" && id === "wo-1" ? menuBill : undefined,
        })),
        getBillBalance: vi.fn().mockImplementation(async (id: string) =>
          balanceOf({
            workingOrderId: id,
            status: row.orderStatus,
            total: row.total,
            received: row.paid,
            outstanding: row.stillOwed,
          }),
        ),
      });
      emit(view, "find-bill-open", { row });

      const message = () => tenderPay(el).shadowRoot!.textContent;
      const warning = [
        t("bill_pay.late_not_charged").replace("{amount}", formatMoney("42.00", currentLocale())),
        t("staff_notice.card.shortfall").replace(
          "{difference}",
          formatMoney("40.00", currentLocale()),
        ),
      ].join(" ");
      if (route === "open") {
        await expect
          .poll(
            () =>
              el
                .shadowRoot!.querySelector("till-bill-pay-dialog")
                ?.shadowRoot?.querySelector("wt-form-actions")?.error,
          )
          .toBe(warning);
        expect(message()).not.toContain(warning);
        return;
      }
      if (route === "placed")
        await expect.poll(() => tenderPay(el).directBalance?.outstanding).toBe("40.00");
      await expect.poll(message).toContain(warning);
      if (route === "held" || route === "set menu")
        expect(
          tenderPay(el).shadowRoot!.querySelector('wt-foot-button-bar [slot="message"]')
            ?.textContent,
        ).toContain(warning);
      if (route === "placed") {
        const tender = tenderPay(el);
        tender.counterFoot = { ...tender.counterFoot!, message: html`<span>Failed check</span>` };
        await tender.updateComplete;
        expect(message()).toContain("Failed check");
        expect.soft(message()).not.toContain(warning);
        counter.store.loadFrom("wo-1", [...counter.store.lines]);
        await flush(el);
        const refreshed = tenderPay(el);
        refreshed.directBalance = balanceOf({
          workingOrderId: "wo-1",
          status: "placed",
          total: "120.00",
          received: "90.00",
          outstanding: "30.00",
        });
        await refreshed.updateComplete;
        expect(message()).toContain(
          warning.replace(
            formatMoney("40.00", currentLocale()),
            formatMoney("30.00", currentLocale()),
          ),
        );
      }
      if (route === "held") return;
      if (route === "set menu") expect(tenderPay(el).hasSetMenus).toBe(true);
      emit(counter, "pay-waiting-order", { id: "wo-2" });
      await expect.poll(() => counter.store.id).toBe("wo-2");
      await expect.poll(() => tenderPay(el).directBalance?.workingOrderId).toBe("wo-2");
      expect(message()).not.toContain(warning);
    },
  );

  function waitingBill(row: ReturnType<typeof billRow>) {
    return {
      id: row.workingOrderId,
      orderNumber: 42,
      items: [],
      label: null,
      status: "placed",
      openedAt: row.openedAt,
      settledAt: null,
      readyAt: row.openedAt,
      zoneId: row.zoneId,
      collectedAt: null,
      total: row.total,
      counts: { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 0 },
      canHandOver: false,
      serviceMode: "ticket_then_pay",
      movableDishes: [],
    };
  }

  it("opens Nora’s paid order from Bills over an empty new counter order", async () => {
    const row = billRow({
      label: "Nora",
      orderStatus: "settled",
      state: "paid-not-handed-over",
      total: "9.50",
      paid: "9.50",
      stillOwed: "0.00",
      zoneId: "zone-counter",
      tables: [],
    });
    const order = {
      ...waitingBill(row),
      label: row.label,
      status: "settled",
      settledAt: row.openedAt,
      canHandOver: true,
      items: [{ name: "Burger", quantity: "1", extras: [] }],
    };
    const { view, el } = await open({
      listTransactions: vi.fn().mockResolvedValue(openPage([row])),
      listCounterWaiting: vi.fn().mockResolvedValue([order]),
      getTabLines: vi.fn().mockResolvedValue({ settled: true, lines: [burgerLine("burger", 1)] }),
    });
    await chooseBill(view);
    await expect
      .poll(() => counter(el)?.shadowRoot?.querySelector(".order-title")?.textContent)
      .toContain("Nora");
    await expect.poll(() => counter(el)?.shadowRoot?.textContent).toContain("Burger");
  });

  it.each([false, true])(
    "settled counter tap opens the paid view or deferred preview (deferred %s)",
    async (deferred) => {
      const paid = billRow({ orderStatus: "settled", zoneId: "zone-counter", tables: [] });
      const row = { ...paid, stillOwed: "0.00", deferred };
      const order = {
        ...waitingBill(row),
        status: "settled",
        settledAt: row.openedAt,
        closedDeferred: deferred,
        canHandOver: true,
        items: [{ name: "Coffee", quantity: "1", extras: [] }],
      };
      const listCounterWaiting = vi.fn().mockResolvedValue([order]);
      const { view, el } = await open(
        {
          listTransactions: vi.fn().mockResolvedValue(openPage([row])),
          listCounterWaiting,
          getTabLines: vi.fn().mockResolvedValue({ settled: true, lines: [] }),
        },
        false,
      );
      listCounterWaiting.mockClear();
      Object.assign(el, { counterWaiting: [] });
      await flush(el);
      await chooseBill(view);
      await flush(el);
      expect(listCounterWaiting).toHaveBeenCalledWith({ signal: expect.any(AbortSignal) });
      const root = counter(el)?.shadowRoot;
      if (deferred) {
        const preview = root
          ?.querySelector("till-counter-floor")
          ?.shadowRoot?.querySelector("till-counter-waiting")?.shadowRoot;
        expect(preview?.querySelector("[data-preview-dish]")?.textContent).toContain("Coffee");
        expect(preview?.querySelector("[data-waiting-hand-over]")).toBeTruthy();
      } else expect(root?.querySelector(".order-title")?.textContent).toContain("42");
    },
  );

  it("checks a ready placed bill before opening it for handover", async () => {
    const row = billRow({
      orderStatus: "placed",
      zoneId: "zone-counter",
      tables: [],
      state: "unpaid",
      paid: "0.00",
    });
    const getFindBill = vi.fn().mockResolvedValue(row);
    const { view, el } = await open({
      getFindBill,
      listTransactions: vi.fn().mockResolvedValue(openPage([row])),
    });
    const handover = vi.fn((event: Event) => event.stopPropagation());
    view.addEventListener("open-parked", handover);
    Object.assign(el, { counterWaiting: [waitingBill(row)] });
    await flush(el);
    await chooseBill(view);
    await vi.waitFor(() => expect(handover).toHaveBeenCalledOnce());
    expect(getFindBill).toHaveBeenCalledBefore(handover);
    expect((handover.mock.calls[0]![0] as CustomEvent).detail).toMatchObject({
      id: row.workingOrderId,
      placed: true,
      ready: true,
    });
  });

  it("a placed uninvoiced counter order opens the existing collection stage", async () => {
    const retrievePlacedOrder = vi.fn().mockResolvedValue({
      zoneId: null,
      kitchenNote: {
        scope: { workingOrderId: "bill-placed" },
        note: null,
        revision: 0,
        ownerRevision: 2,
      },
      id: "bill-placed",
      orderNumber: 14,
      revision: 2,
      label: "Waiting",
      discounts: [],
      lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
    });
    const { el, view, counter } = await open({
      getFindBill: vi.fn().mockResolvedValue(
        billRow({
          workingOrderId: "bill-placed",
          orderStatus: "placed",
          state: "unpaid",
          paid: "0.00",
        }),
      ),
      retrievePlacedOrder,
    });
    emit(view, "find-bill-open", { row: billRow({ workingOrderId: "bill-placed" }) });
    await vi.waitFor(() => expect(counter.store.id).toBe("bill-placed"));
    expect(retrievePlacedOrder.mock.calls[0]![0]).toBe("bill-placed");
    expect(pageOf(el)).toBeNull();
    expect(tenderPay(el).stage).toBe("collect");
    expect(location.pathname).toBe("/app/tabs/counter/zone/zone-counter/collect/bill-placed");
    expect(el.shadowRoot!.querySelector("till-find-bill-dialog")).toBeNull();
    expect(currentApi.collectOrder).not.toHaveBeenCalled();
  });
  it("opens a deferred document outside Counter", async () => {
    const row = { ...billRow({ orderStatus: "settled" }), deferred: true };
    const { view, el } = await open({
      listTransactions: async () => openPage([row]),
      getFiledTicket: vi.fn().mockResolvedValue(saleResult),
    });
    await chooseBill(view);
    await vi.waitFor(() => expect(ticket(el)).toBeTruthy());
  });
  it("a paid waiting order opens its receipt without discarding the current basket or handing over", async () => {
    const result = {
      ...saleResult,
      receiptPreview: [{ kind: "text", text: "Paid bill customer name", indent: 0 }],
    };
    const getFiledTicket = vi.fn().mockResolvedValue(result);
    const { el, view, counter } = await open({
      getFindBill: vi.fn().mockResolvedValue(
        billRow({
          workingOrderId: "bill-paid",
          orderStatus: "settled",
          state: "paid-not-handed-over",
          paid: "25.10",
          stillOwed: "0.00",
        }),
      ),
      listTransactions: async () =>
        openPage([billRow({ orderStatus: "settled", workingOrderId: "bill-paid" })]),
      getFiledTicket,
    });
    counter.store.addProduct(coffee, "1");
    await flush(el);
    await chooseBill(view);
    await vi.waitFor(() =>
      expect(ticket(el)?.shadowRoot?.querySelector("article")?.textContent).toContain(
        "Paid bill customer name",
      ),
    );
    expect(getFiledTicket).toHaveBeenCalledWith("bill-paid", { receiptPreview: true });
    expect(counter.store.lines[0]!.quantity).toBe("1");
    expect(currentApi.markCollected).not.toHaveBeenCalled();
    expect(currentApi.collectOrder).not.toHaveBeenCalled();
  });

  it("Back aborts a pending placed-order read, which cannot replace a newer basket", async () => {
    let finish!: (value: object) => void;
    const retrievePlacedOrder = vi.fn<
      (id: string, options: { signal: AbortSignal }) => Promise<object>
    >(
      () =>
        new Promise<object>((done) => {
          finish = done;
        }),
    );
    const { el, view, counter } = await open({
      getFindBill: vi.fn().mockResolvedValue(
        billRow({
          workingOrderId: "bill-placed",
          orderStatus: "placed",
          state: "unpaid",
          paid: "0.00",
        }),
      ),
      retrievePlacedOrder,
    });
    emit(view, "find-bill-open", { row: billRow({ workingOrderId: "bill-placed" }) });
    await vi.waitFor(() => expect(retrievePlacedOrder).toHaveBeenCalledTimes(1));
    history.back();
    await vi.waitFor(() => expect(pageOf(el)).toBeNull());
    await flush(el);
    expect(retrievePlacedOrder.mock.calls[0]![1].signal.aborted).toBe(true);
    counter.store.addProduct(coffee, "1");
    const id = counter.store.id;
    finish({
      zoneId: null,
      kitchenNote: {
        scope: { workingOrderId: "bill-placed" },
        note: null,
        revision: 0,
        ownerRevision: 2,
      },
      id: "bill-placed",
      orderNumber: 14,
      revision: 2,
      label: "Late",
      discounts: [],
      lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
    });
    await flush(el);
    expect(counter.store.id).toBe(id);
    expect(counter.store.lines[0]!.quantity).toBe("1");
    expect(tenderPay(el).stage).toBe("order");
  });
  it("a fresh bill answered after logout cannot open the collector for another person", async () => {
    let finish!: (row: ReturnType<typeof billRow>) => void;
    const getFindBill = vi.fn(
      () =>
        new Promise<ReturnType<typeof billRow>>((done) => {
          finish = done;
        }),
    );
    const { el, view } = await open({ getFindBill });
    emit(view, "find-bill-open", { row: billRow() });
    await vi.waitFor(() => expect(getFindBill).toHaveBeenCalled());
    emit(shell(el)!, "logout");
    await flush(el);
    finish(billRow({ collectionStatus: "waiting_for_payment", invoiceNumber: "F/99" }));
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-find-bill-dialog")).toBeNull();
    expect(lock(el)).not.toBeNull();
    expect(currentApi.collectOrder).not.toHaveBeenCalled();
  });

  it("browser Back leaves the page with the basket intact", async () => {
    const { el, counter } = await open();
    counter.store.addProduct(coffee, "1");
    await flush(el);
    history.back();
    await vi.waitFor(() => expect(pageOf(el)).toBeNull());
    expect(counter.store.lines[0]!.quantity).toBe("1");
    expect(location.pathname).not.toContain("/view/find-bill");
  });
});

describe("A767 card outcome belongs to its order", () => {
  const readerTill = () => ({
    getTill: vi.fn().mockResolvedValue({
      ...till,
      cardProvider: "stripe_on_device",
      capabilities: ["print-receipt", "integrated-card-payment"],
    }),
  });

  for (const locale of ["en-GB", "es-ES"] as const)
    for (const theme of ["light", "dark"] as const)
      for (const width of [390, 1280])
        it(`hides and restores the order's decline and retries its own reader, ${locale}, ${theme}, ${width}`, async () => {
          const size = { width: window.innerWidth, height: window.innerHeight };
          await page.viewport(width, 900);
          try {
            const pay = vi.fn().mockResolvedValue({ outcome: "declined" });
            const retrieveWorkingOrder = vi.fn(async (id: string) => ({
              zoneId: null,
              id,
              orderNumber: id === "declined-order" ? 41 : 42,
              revision: 3,
              label: id === "declined-order" ? "Order 41" : "Order 42",
              kitchenNote: {
                scope: { workingOrderId: id },
                note: null,
                revision: 0,
                ownerRevision: 3,
              },
              discounts: [],
              lines: [
                {
                  menuItemId: "menu-item-cafe-0",
                  productId: "cafe",
                  quantity: id === "declined-order" ? "2.000" : "1.000",
                },
              ],
            }));
            const { el } = await mountApp({ ...readerTill(), pay, retrieveWorkingOrder }, theme);
            await toCounter(el);
            setLocale(locale);
            await flush(el);
            const c = counter(el)!;
            emit(c, "retrieve-order", { id: "declined-order" });
            await flush(el);
            emit(c, "collect-card", { readerId: "reader-41", tip: "0.50" });
            await flush(el);
            expect(tenderPay(el).shadowRoot!.querySelector(".retry")).not.toBeNull();
            await page.screenshot({
              path: `__screenshots__/a767/${locale}-${theme}-${width}-declined.png`,
            });
            emit(c, "retrieve-order", { id: "other-order" });
            await flush(el);
            expect(c.store.id).toBe("other-order");
            expect(tenderPay(el).shadowRoot!.querySelector(".retry")).toBeNull();
            expect(tenderPay(el).shadowRoot!.querySelector(".card-outcome")).toBeNull();
            await page.screenshot({
              path: `__screenshots__/a767/${locale}-${theme}-${width}-other.png`,
            });
            emit(c, "retrieve-order", { id: "declined-order" });
            await flush(el);
            expect(tenderPay(el).shadowRoot!.querySelector(".retry")).not.toBeNull();
            selectTab(el, "floor");
            await flush(el);
            selectTab(el, "counter");
            await flush(el);
            emit(counter(el)!, "retrieve-order", { id: "declined-order" });
            await flush(el);
            expect(tenderPay(el).shadowRoot!.querySelector(".retry")).not.toBeNull();
            await expectNoA11yViolations(tenderPay(el));
            await page.screenshot({
              path: `__screenshots__/a767/${locale}-${theme}-${width}-restored.png`,
            });
            pay.mockClear();
            pastEarlyPress();
            await userEvent.click(
              tenderPay(el)
                .shadowRoot!.querySelector(".retry")!
                .shadowRoot!.querySelector("button")!,
            );
            await flush(el);
            expect(pay).toHaveBeenCalledExactlyOnceWith(
              expect.objectContaining({
                id: "declined-order",
                readerId: "reader-41",
                tip: "0.50",
              }),
            );
          } finally {
            await page.viewport(size.width, size.height);
          }
        });

  it("stops the Counter reader payment and keeps the basket to take payment again", async () => {
    let resolve!: (outcome: PayOutcome) => void;
    const promise = new Promise<PayOutcome>((settle) => {
      resolve = settle;
    });
    const pay = vi.fn((_req, options?: { onSubmission(id: string): void }) => {
      options?.onSubmission("counter-submission");
      return promise;
    });
    const cancel = vi.fn().mockResolvedValue({ outcome: "requested" });
    const saved = await stubApi().retrieveWorkingOrder("wo-1");
    const { el } = await mountApp({
      // Direct Card collects a sent order only once its receipt is issued.
      retrievePlacedOrder: vi.fn().mockResolvedValue({ ...saved, invoiced: true }),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          workingOrderId: "wo-1",
          status: "placed",
          total: "3.00",
          outstanding: "3.00",
        }),
      ),
      getTill: vi.fn().mockResolvedValue({
        ...till,
        cardProvider: "sumup_cloud",
        capabilities: ["print-receipt", "integrated-card-payment"],
      }),
      pay,
      cancelBillReaderPayment: cancel,
    });
    const c = await toCounter(el);
    emit(c, "pay-waiting-order", { id: "wo-1" });
    await expect.poll(() => tenderPay(el).stage).toBe("collect");
    await flush(el);
    tenderPay(el).shadowRoot!.querySelector<HTMLElement>(".pay-card")!.click();
    const panel = () => tenderPay(el).shadowRoot!;
    const stop = () => panel().querySelector<HTMLElement>("[data-pay-cancel-reader]");
    try {
      await expect.poll(stop).not.toBeNull();
      emit(c, "retrieve-order", { id: "wo-2" });
      await expect.poll(() => c.store.id).toBe("wo-2");
      expect(stop()).toBeNull();
      const localCancel = panel().querySelector<HTMLElement>(".collecting + .actions .cancel");
      expect(localCancel).not.toBeNull();
      localCancel!.click();
      emit(c, "retrieve-order", { id: "wo-1" });
      await expect.poll(() => c.store.id).toBe("wo-1");
      await expect.poll(stop).not.toBeNull();
      await userEvent.click(stop()!.shadowRoot!.querySelector("button")!);
      expect(cancel.mock.calls[0]?.slice(0, 2)).toEqual(["wo-1", "counter-submission"]);
      await expect
        .poll(() => panel().querySelector("[data-pay-stop-status]")?.textContent)
        .toContain(t("bill_pay.stop_requested"));
      expect(panel().querySelector(".collecting")?.textContent).not.toContain(t("card.collecting"));
    } finally {
      resolve({ outcome: "declined" });
      await flush(el);
    }
    expect(panel().querySelector(".card-outcome")?.textContent).toContain(
      t("bill_pay.no_payment_taken"),
    );
    expect(panel().querySelector(".retry")).not.toBeNull();
    expect(c.store.lines[0]?.quantity).toBe("2");
  });

  it("stores a late decline for its own order while another order is open", async () => {
    let decline!: (outcome: PayOutcome) => void;
    const pay = vi.fn(
      () =>
        new Promise<PayOutcome>((resolve) => {
          decline = resolve;
        }),
    );
    const retrieveWorkingOrder = vi.fn(async (id: string) => ({
      zoneId: null,
      id,
      orderNumber: 41,
      revision: 3,
      kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 3 },
      discounts: [],
      lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
    }));
    const { el } = await mountApp({ ...readerTill(), pay, retrieveWorkingOrder });
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "declined-order" });
    await flush(el);
    emit(c, "collect-card", { readerId: "reader-41", tip: "0.50" });
    await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
    emit(c, "retrieve-order", { id: "other-order" });
    await flush(el);
    expect(c.store.id).toBe("other-order");
    decline({ outcome: "declined" });
    await flush(el);
    expect(tenderPay(el).shadowRoot!.querySelector(".retry")).toBeNull();
    expect(c.store.id).toBe("other-order");
    emit(c, "retrieve-order", { id: "declined-order" });
    await flush(el);
    expect(tenderPay(el).shadowRoot!.querySelector(".retry")).not.toBeNull();
  });

  it("restores the declined order's panel after Hold and Retrieve, and Retry pays that order", async () => {
    const pay = vi.fn().mockResolvedValue({ outcome: "declined" });
    const { el } = await mountApp({ ...readerTill(), pay });
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    emit(c, "collect-card", { readerId: "reader-41", tip: "0.50" });
    await flush(el);
    emit(c, "park-order", { label: "Table 4" });
    await flush(el);
    expect(tenderPay(el).shadowRoot!.querySelector(".retry")).toBeNull();
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    expect(tenderPay(el).shadowRoot!.querySelector(".retry")).not.toBeNull();
    pay.mockClear();
    pastEarlyPress();
    await userEvent.click(
      tenderPay(el).shadowRoot!.querySelector(".retry")!.shadowRoot!.querySelector("button")!,
    );
    await flush(el);
    expect(pay).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: "wo-1", readerId: "reader-41", tip: "0.50" }),
    );
  });

  it("updates the panel when the shared basket changes order without a list refresh", async () => {
    const pay = vi.fn().mockResolvedValue({ outcome: "declined" });
    const { el } = await mountApp({ ...readerTill(), pay });
    const c = await toCounter(el);
    emit(c, "retrieve-order", { id: "wo-1" });
    await flush(el);
    emit(c, "collect-card", {});
    await flush(el);
    const lines = [...c.store.lines];
    c.store.loadFrom("other-order", [{ product: coffee, quantity: "1" }]);
    await flush(el);
    expect(tenderPay(el).shadowRoot!.querySelector(".retry")).toBeNull();
    c.store.loadFrom("wo-1", lines, "Table 4", 3);
    await flush(el);
    expect(tenderPay(el).shadowRoot!.querySelector(".retry")).not.toBeNull();
  });

  it("does not charge the replacement order from a Retry control painted for the previous order", async () => {
    const pay = vi.fn().mockResolvedValue({ outcome: "declined" });
    const { el } = await mountApp({ ...readerTill(), pay });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    emit(c, "collect-card", {});
    await flush(el);
    const retry = tenderPay(el).shadowRoot!.querySelector<HTMLElement>(".retry")!;
    pay.mockClear();
    c.store.loadFrom("other-order", [{ product: coffee, quantity: "1" }]);
    retry.click();
    await flush(el);
    expect(c.store.id).toBe("other-order");
    expect(pay).not.toHaveBeenCalled();
  });
});

describe("A767 sign-in and held-order recovery", () => {
  const heldRow = (id: string): HeldOrderSummary => ({
    zoneId: "zone-counter",
    items: [],
    id,
    orderNumber: id === "wo-1" ? 41 : 42,
    label: null,
    counts: { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 0 },
    total: "3.00",
    outstanding: "3.00",
    hasPayments: false,
    partyId: null,
    billNumber: null,
    billName: null,
    openedAt: "2026-10-16T12:00:00.000Z",
    signals: [],
  });

  it("returns the same person to the table order they left on sign-out", async () => {
    const { el } = await mountApp({ getTablesState: vi.fn().mockResolvedValue([openTable]) });
    const opened = await toTableOrder(el, openTable);
    expect(opened).not.toBeNull();
    emit(shell(el)!, "logout");
    await flush(el);
    expect(lock(el)).not.toBeNull();
    emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    await vi.waitFor(() => expect(tableOrder(el)).not.toBeNull());
    expect(tableOrder(el)!.party?.id).toBe("v-2");
    expect(tableOrder(el)!.getBoundingClientRect().width).toBeGreaterThan(0);
    expect(currentApi.listDrafts).toHaveBeenLastCalledWith(
      "v-2",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("starts a different person at home rather than resuming the previous person's table", async () => {
    const { el } = await mountApp({ getTablesState: vi.fn().mockResolvedValue([openTable]) });
    await toTableOrder(el, openTable);
    emit(shell(el)!, "logout");
    await flush(el);
    emit(lock(el)!, "logged-in", { personId: "p2", displayName: "Bea", permissions: [] });
    await flush(el);
    expect(tableOrder(el)).toBeNull();
    expect(counter(el)).not.toBeNull();
  });

  it("does not resume a table that now belongs to a different party", async () => {
    const getTablesState = vi.fn().mockResolvedValue([openTable]);
    const { el } = await mountApp({ getTablesState });
    await toTableOrder(el, openTable);
    emit(shell(el)!, "logout");
    await flush(el);
    getTablesState.mockResolvedValue([
      { ...openTable, party: { ...openTable.party!, id: "new-guests" } },
    ]);
    emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    expect(tableOrder(el)).toBeNull();
    expect(counter(el)).not.toBeNull();
  });

  it("omits the current basket id from Counter and restores its row after switching away", async () => {
    const listWorkingOrders = vi.fn().mockResolvedValue([]);
    const { el } = await mountApp({ listWorkingOrders });
    const c = await toCounter(el);
    const id = c.store.id;
    listWorkingOrders.mockResolvedValue([heldRow(id), heldRow("wo-2")]);
    c.backToCounter();
    await flush(el);
    const parkedIds = () => {
      const sections = counterFloor(el)!.querySelector("till-counter-sections")!;
      return [
        ...sections.shadowRoot!.querySelectorAll<HTMLSlotElement>(
          'section[aria-labelledby="parked"] slot',
        ),
      ].flatMap((slot) => slot.assignedElements().map((row) => row.slot));
    };
    expect(parkedIds()).toEqual([id, "wo-2"]);
    Object.assign(el, { heldOrders: [heldRow(c.store.id), heldRow("wo-2")] });
    await flush(el);
    expect(parkedIds()).toEqual(["wo-2"]);
  });

  it("retrieves without discarding edits after sign-in when a declined card already stored the unchanged order", async () => {
    const { el } = await mountApp({ pay: vi.fn().mockResolvedValue({ outcome: "declined" }) });
    const c = await toCounter(el);
    c.store.addProduct(coffee, "2");
    emit(c, "collect-card", {});
    await flush(el);
    expect(c.store.persisted).toBe(true);
    emit(shell(el)!, "logout");
    await flush(el);
    emit(lock(el)!, "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    emit(counter(el)!, "retrieve-order", { id: "wo-1" });
    await flush(el);
    const question = el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>(
      "wt-unsaved-changes",
    )!;
    expect(question.open).toBe(false);
    expect(c.store.id).toBe("wo-1");
  });
});

it("A767 keeps edits made while the card request was pending protected after a decline", async () => {
  let decline!: (outcome: PayOutcome) => void;
  const pay = vi.fn(
    () =>
      new Promise<PayOutcome>((resolve) => {
        decline = resolve;
      }),
  );
  const { el } = await mountApp({ pay, retrieveWorkingOrder: vi.fn(counterOrderAfterCard) });
  const c = await toCounter(el);
  c.store.addProduct(coffee, "2");
  emit(c, "collect-card", {});
  await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
  c.store.setLineQuantity(0, "3");
  decline({ outcome: "declined" });
  await flush(el);
  expect(c.store.lines[0]!.quantity).toBe("3");
  expect(currentApi.retrieveWorkingOrder).toHaveBeenCalledExactlyOnceWith(c.store.id);
  vi.mocked(currentApi.retrieveWorkingOrder).mockClear();
  emit(c, "retrieve-order", { id: "wo-1" });
  await flush(el);
  expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(true);
  expect(currentApi.retrieveWorkingOrder).not.toHaveBeenCalled();
});

describe("retrieved table bills paid at Counter", () => {
  const expectedEdit = { billId: "wo-1", editorVersion: 7, draftId: null, draftRevision: null };
  it.each(["cash", "card"] as const)(
    "keeps the retrieved table edit observation on a %s payment",
    async (method) => {
      const recordSale = vi.fn().mockImplementation(async (...args: unknown[]) => {
        if (JSON.stringify(args[7]) !== JSON.stringify(expectedEdit))
          throw { code: "management.request_invalid", params: { field: "expectedEdit" } };
        return saleResult;
      });
      const { el } = await mountApp({
        recordSale,
        retrieveWorkingOrder: vi.fn().mockResolvedValue({
          zoneId: null,
          id: "wo-1",
          orderNumber: 5,
          label: "Table 4",
          revision: 3,
          expectedEdit,
          kitchenNote: { scope: { partyId: "party-4" }, note: null, revision: 0, ownerRevision: 3 },
          discounts: [],
          lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
        }),
      });
      const counter = await toCounter(el);
      emit(counter, "retrieve-order", { id: "wo-1" });
      await flush(el);
      expect(counter.store.id).toBe("wo-1");
      emit(counter, "confirm-payment", { method, amount: "3.00" });
      await flush(el);
      expect(recordSale).toHaveBeenCalledTimes(1);
      expect(recordSale.mock.calls[0]![7]).toEqual(expectedEdit);
      expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull();
    },
  );
  it("keeps the retrieved table edit observation on a connected-reader payment", async () => {
    const pay = vi.fn().mockImplementation(async (input) => {
      if (JSON.stringify(input.expectedEdit) !== JSON.stringify(expectedEdit))
        throw { code: "management.request_invalid", params: { field: "expectedEdit" } };
      return { outcome: "captured", ticket: saleResult };
    });
    const { el } = await mountApp({
      pay,
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        zoneId: null,
        id: "wo-1",
        orderNumber: 5,
        label: "Table 4",
        revision: 3,
        expectedEdit,
        kitchenNote: { scope: { partyId: "party-4" }, note: null, revision: 0, ownerRevision: 3 },
        discounts: [],
        lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
      }),
    });
    const counter = await toCounter(el);
    emit(counter, "retrieve-order", { id: "wo-1" });
    await flush(el);
    emit(counter, "collect-card", { readerId: "reader-1" });
    await flush(el);
    expect(pay).toHaveBeenCalledTimes(1);
    expect(pay.mock.calls[0]![0].expectedEdit).toEqual(expectedEdit);
    expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull();
  });
  async function retrievedTable(overrides: Record<string, unknown> = {}) {
    const mounted = await mountApp({
      ...overrides,
      retrieveWorkingOrder: vi.fn().mockResolvedValue({
        zoneId: null,
        id: "wo-1",
        orderNumber: 5,
        label: "Table 4",
        revision: 3,
        expectedEdit,
        kitchenNote: { scope: { partyId: "party-4" }, note: null, revision: 0, ownerRevision: 3 },
        discounts: [],
        lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "2.000" }],
      }),
    });
    const counter = await toCounter(mounted.el);
    emit(counter, "retrieve-order", { id: "wo-1" });
    await flush(mounted.el);
    return { ...mounted, counter };
  }

  it("does not borrow a retrieved table observation when paying the next Counter basket", async () => {
    const recordSale = vi.fn().mockResolvedValue(saleResult);
    const { el, counter } = await retrievedTable({ recordSale });
    counter.store.clear();
    counter.store.addProduct(coffee, "1");
    const next = counter.store.id;
    expect(next).not.toBe("wo-1");
    emit(counter, "confirm-payment", { method: "cash", amount: "1.50" });
    await flush(el);
    expect(recordSale).toHaveBeenCalledTimes(1);
    expect(recordSale.mock.calls[0]![2]).toBe(next);
    expect(recordSale.mock.calls[0]![7]).toBeNull();
  });

  it("sends an edited retrieved table basket and its observation in the payment request", async () => {
    const updateWorkingOrder = vi.fn().mockResolvedValue({ revision: 4 });
    const recordSale = vi.fn().mockResolvedValue(saleResult);
    const { el, counter } = await retrievedTable({ updateWorkingOrder, recordSale });
    counter.store.setLineQuantity(0, "3");
    emit(counter, "confirm-payment", { method: "cash", amount: "4.50" });
    await flush(el);
    expect(updateWorkingOrder).not.toHaveBeenCalled();
    expect(recordSale).toHaveBeenCalledTimes(1);
    const [lines, , orderId, , , , , observation, , , , edit] = recordSale.mock.calls[0]!;
    expect(orderId).toBe("wo-1");
    expect(lines).toMatchObject([{ menuItemId: "menu-item-cafe-0", quantity: "3" }]);
    expect(observation).toEqual(expectedEdit);
    expect(edit).toEqual({ revision: 3, label: "Table 4" });
    expect(el.shadowRoot!.querySelector("till-settlement-document-dialog")).not.toBeNull();
  });
});

describe("request-device refusals keep their recovery instruction", () => {
  afterEach(() => setLocale("es-ES"));

  it.each(["en-GB", "es-ES"] as const)(
    "shows the device instruction for receipt handover in %s",
    async (locale) => {
      const { el } = await mountApp({
        recordSale: vi.fn().mockResolvedValue({ ...saleResult, invoiceType: "F1" }),
        getReceiptPrintStatus: vi
          .fn()
          .mockResolvedValue({ status: "done", jobId: "original", canRetry: false }),
        confirmReceiptHandover: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
      });
      const c = await toCounter(el);
      setLocale(locale);
      c.store.addProduct(coffee, "2");
      emit(c, "confirm-payment", { method: "cash", amount: "5" });
      await flush(el);
      emit(ticket(el)!, "confirm-handover");
      await flush(el);
      expect(alertShown(el)?.textContent).toContain(codeMessage("device.unauthorized", locale));
    },
  );
  it.each(["en-GB", "es-ES"] as const)(
    "shows the device instruction for language save in %s",
    async (locale) => {
      const { el } = await mountApp({
        putLocale: vi.fn().mockRejectedValue({ code: "device.unauthorized" }),
      });
      const c = await toCounter(el);
      setLocale(locale);
      emit(c, "wt-locale-selected", { code: locale === "en-GB" ? "es-ES" : "en-GB" });
      await flush(el);
      expect(currentLocale()).toBe(locale);
      expect(alertShown(el)?.textContent).toContain(codeMessage("device.unauthorized", locale));
    },
  );
});

describe("a held counter line whose variant has sold out since it was held", () => {
  /** Today's coffee offer: "Normal" sells, "Doble" has sold out. */
  function soldOutDobleOffers(): ZoneOffers {
    const zone = fixtureOffers({ menus: [defaultMenu], products: [coffee] });
    const offer = zone.offers[0]!;
    const variant = (id: string, name: string, unitPrice: string, available: boolean) => ({
      id,
      name,
      customerName: null,
      kitchenName: null,
      image: null,
      unitPrice,
      menuPrice: null,
      available,
      unit: offer.unit,
      pricingUnit: "each" as const,
      category: offer.category,
      allergens: offer.allergens,
      diet: offer.diet,
      dietOverride: offer.dietOverride,
      dietaryDeclarations: offer.dietaryDeclarations,
      courseId: offer.courseId,
    });
    zone.offers[0] = {
      ...offer,
      variants: [
        variant("cafe-normal", "Normal", "1.50", true),
        variant("cafe-doble", "Doble", "2.00", false),
      ],
    };
    return zone;
  }

  /** The order as the server's held-order read answers it: the line's product names its variant
   * and carries no list of variants. */
  function heldDobleOrder() {
    return {
      zoneId: null,
      kitchenNote: {
        scope: { workingOrderId: "wo-doble" },
        note: null,
        revision: 0,
        ownerRevision: 0,
      },
      id: "wo-doble",
      orderNumber: 9,
      label: "Takeaway",
      revision: 0,
      discounts: [],
      lines: [
        {
          workingOrderLineId: "line-doble",
          menuItemId: coffee.menuItemId,
          productId: "cafe",
          variantId: "cafe-doble",
          quantity: "1.000",
          note: "No sugar",
          product: {
            ...coffee,
            productId: "cafe",
            variantId: "cafe-doble",
            variantName: "Doble",
            unitPrice: "2.00",
          },
        },
      ],
    };
  }

  async function retrieveDoble(overrides: Record<string, unknown> = {}) {
    const { el } = await mountApp({
      listDefaultZoneOffers: vi.fn().mockResolvedValue(soldOutDobleOffers()),
      retrieveWorkingOrder: vi.fn().mockResolvedValue(heldDobleOrder()),
      ...overrides,
    });
    const counter = await toCounter(el);
    emit(counter, "retrieve-order", { id: "wo-doble" });
    await flush(el);
    const basket = counterBody(el)!.shadowRoot!.querySelector("till-basket")!;
    return { el, counter, basket };
  }

  it("reopens with no variant choice and saves a changed note, keeping the variant", async () => {
    const { el, counter, basket } = await retrieveDoble();
    expect(counter.store.lines[0]!.product.variants).toBeUndefined();

    const opened = await openCounterLine(counter);
    await userEvent.click(opened.querySelector<HTMLElement>("[data-draft-open-note]")!);
    await flush(el);
    const picker = basket.shadowRoot!.querySelector("till-modifier-picker")!;
    await picker.updateComplete;
    expect(picker.shadowRoot!.querySelectorAll('[id^="variant-"]')).toHaveLength(0);
    picker
      .shadowRoot!.querySelector('[data-test="line-note"]')!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "No milk" } }));
    await picker.updateComplete;
    const save = picker.shadowRoot!.querySelector<HTMLButtonElement>(".confirm")!;
    expect(save.disabled).toBe(false);
    await userEvent.click(save);
    await flush(el);
    expect(basket.shadowRoot!.querySelector("till-modifier-picker")).toBeNull();
    expect(counter.store.lines[0]!.note).toBe("No milk");
    expect(counter.store.lines[0]!.product.variantId).toBe("cafe-doble");

    emit(counter, "park-order", { label: undefined });
    await flush(el);
    expect(vi.mocked(currentApi.updateWorkingOrder).mock.calls[0]![1].lines).toEqual([
      {
        workingOrderLineId: "line-doble",
        menuItemId: coffee.menuItemId,
        variantId: "cafe-doble",
        quantity: "1",
        makeAt: null,
        note: "No milk",
      },
    ]);
  });

  it("sends a raise to the server, and words the server's refusal", async () => {
    const { el, counter } = await retrieveDoble({
      updateWorkingOrder: vi.fn().mockRejectedValue({
        code: "product.variant_unavailable",
        status: 409,
        variantId: "cafe-doble",
      }),
    });
    const opened = await openCounterLine(counter);
    const raise = quantityButton(opened.querySelector("wt-stepper")!);
    expect(raise.disabled).toBe(false);
    await userEvent.click(raise);
    await flush(el);
    expect(counter.store.lines[0]!.quantity).toBe("2");

    emit(counter, "park-order", { label: undefined });
    await flush(el);
    expect(vi.mocked(currentApi.updateWorkingOrder).mock.calls[0]![1].lines).toEqual([
      {
        workingOrderLineId: "line-doble",
        menuItemId: coffee.menuItemId,
        variantId: "cafe-doble",
        quantity: "2",
        makeAt: null,
        note: "No sugar",
      },
    ]);
    expect(alertShown(el)!.textContent).toContain(codeMessage("product.variant_unavailable"));
  });
});
