import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  billOf,
  emit,
  flush,
  invoiceOf,
  lock,
  openTable,
  openDialog,
  orderTakingTill,
  resetBillPayDrafts,
  showBillFooter,
  stubApi,
  till,
} from "../test/bill-pay-app.js";
import {
  OFFICE,
  SPANISH_CUSTOMER,
  fill,
  openCounterSaleInvoice,
  openPayInvoice,
  useFullInvoice,
} from "../test/invoice-choice-requests-app.js";
import {
  chooseInvoiceDelivery,
  invoiceBack,
  invoiceMessage,
  invoiceScreen,
} from "../test/invoice-screen.js";
import {
  cleanupWidgets,
  counterInvoiceAction,
  counterTicketMenu,
  mountWidget,
  startCounterBasket,
} from "./widgets/test-helpers.js";
import { invalidFieldsMessage, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { TillApp } from "./till-app.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import type { TillProduct } from "./api/menu-api.js";
import { billLabel } from "./state/bill-state.js";
import type { TillTableOrderScreen } from "./screens/till-table-order-screen.js";
import { chooseInvoiceFromTableMenu } from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import "./till-app.js";

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
const before = { width: window.innerWidth, height: window.innerHeight };
afterEach(async () => {
  cleanupWidgets();
  await page.viewport(before.width, before.height);
});

async function openTableWith(overrides: Record<string, unknown> = {}) {
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({ ...orderTakingTill, fullInvoices: true }),
    getPartyBills: vi.fn().mockResolvedValue([billOf({ revision: 7 })]),
    ...overrides,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  const order = await openTable(el);
  await showBillFooter(order);
  return { el, order };
}

async function openFrom(el: TillApp, order: TillTableOrderScreen, from: "menu" | "pay") {
  if (from === "menu") await chooseInvoiceFromTableMenu(order);
  else {
    await openDialog(el, "rest");
    await openPayInvoice(el);
  }
  await vi.waitFor(() => expect(invoiceScreen(el)).not.toBeNull());
  await flush(el);
  return invoiceScreen(el)!;
}

describe("the till opens the full invoice as a full screen", () => {
  it.each(["menu", "pay"] as const)(
    "from the bill's %s, Back names its source and the bill is under the heading",
    async (from) => {
      const { el, order } = await openTableWith();
      const screen = await openFrom(el, order, from);

      if (from === "menu") {
        const panel = screen
          .shadowRoot!.querySelector("wt-dialog")!
          .shadowRoot!.querySelector("dialog")!;
        await expect.poll(() => panel.getBoundingClientRect().bottom).toBe(innerHeight);
      }
      expect(screen.backLabel).toBe(from === "pay" ? t("action.pay") : order.tableHeading);
      expect(screen.backLabel).not.toBe("");
      expect(screen.billName).toBe(billLabel(billOf({ revision: 7 })));
    },
  );

  it("from the Counter, Back says Counter", async () => {
    const { form } = await openCounterSaleInvoice();

    expect(form.localName).toBe("till-invoice-details-screen");
    expect(form.backLabel).toBe(t("tab.counter"));
  });

  it("shows a changed printer under Printer and offers the box's new one", async () => {
    const getInvoiceDeliveryOptions = vi
      .fn()
      .mockResolvedValueOnce({
        printers: [OFFICE],
        emailAvailable: false,
        emailNeedsReceiptContact: false,
      })
      .mockResolvedValue({
        printers: [{ id: "pp-bar", name: "Bar", kind: "a4", own: "invoice" }],
        emailAvailable: false,
        emailNeedsReceiptContact: false,
      });
    const { el, order } = await openTableWith({
      getInvoiceDeliveryOptions,
      setOrderInvoiceChoice: vi
        .fn()
        .mockRejectedValueOnce({ code: "invoice_delivery.printer_invalid" }),
    });
    const screen = await openFrom(el, order, "menu");
    await fill(screen, SPANISH_CUSTOMER);
    await useFullInvoice(el, screen);
    await vi.waitFor(() => expect(getInvoiceDeliveryOptions).toHaveBeenCalledTimes(2));
    await flush(el);

    const printer = screen.shadowRoot!.querySelector<HTMLElement & { error: string }>(
      "[name=printer]",
    )!;
    expect(printer.error).toBe(t("invoice.delivery_printer_changed"));
    expect(
      (
        printer as unknown as {
          options: { label: string; trailing?: string; valueLabel?: string }[];
        }
      ).options.map((o) => [o.valueLabel ?? o.label, o.trailing]),
    ).toContainEqual(["Bar", "A4"]);
  });
  it("leaves delivery to Pay until a refused printer needs replacing", async () => {
    let refuse!: (error: unknown) => void;
    const getInvoiceDeliveryOptions = vi.fn().mockResolvedValue({
      printers: [OFFICE],
      emailAvailable: true,
      emailNeedsReceiptContact: false,
    });
    const { el, order } = await openTableWith({
      getInvoiceDeliveryOptions,
      setOrderInvoiceChoice: vi.fn(
        () =>
          new Promise((_, reject) => {
            refuse = reject;
          }),
      ),
    });
    const screen = await openFrom(el, order, "menu");
    expect(screen.shadowRoot!.querySelector("[name=delivery]")).toBeNull();
    await fill(screen, SPANISH_CUSTOMER);
    await useFullInvoice(el, screen);
    refuse({ code: "invoice_delivery.printer_invalid" });
    await vi.waitFor(() => expect(getInvoiceDeliveryOptions).toHaveBeenCalledTimes(2));
    await flush(el);

    expect(screen.shadowRoot!.querySelector("[name=printer]")).toHaveProperty(
      "error",
      t("invoice.delivery_printer_changed"),
    );
    expect(screen.shadowRoot!.querySelector("[name=delivery]")).not.toBeNull();
  });

  it("names a refused document country above the foot when Tax number was chosen while the save was sent", async () => {
    let refuse!: (error: unknown) => void;
    const { el, order } = await openTableWith({
      setOrderInvoiceChoice: vi.fn(
        () =>
          new Promise((_, reject) => {
            refuse = reject;
          }),
      ),
    });
    const screen = await openFrom(el, order, "menu");
    await fill(screen, { ...SPANISH_CUSTOMER, identifierType: "passport" });
    await fill(screen, { identifierCountryCode: "FR" });
    await useFullInvoice(el, screen);
    await fill(screen, { identifierType: "tax-number" });

    refuse({ code: "invoice.recipient_invalid", field: "identifierCountryCode" });
    await flush(el);

    expect(screen.shadowRoot!.querySelector("[name=identifierCountryCode]")).toBeNull();
    expect(invoiceMessage(screen)).toBe(codeMessage("invoice.recipient_invalid"));
  });

  it("clears a refused email address when staff switch to Print it", async () => {
    const { el, order } = await openTableWith({
      getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({
        printers: [OFFICE],
        emailAvailable: true,
        emailNeedsReceiptContact: false,
      }),
      setOrderInvoiceChoice: vi
        .fn()
        .mockRejectedValueOnce({ code: "invoice_delivery.printer_invalid" })
        .mockRejectedValueOnce({ code: "management.request_invalid", field: "delivery.recipient" }),
    });
    const screen = await openFrom(el, order, "menu");
    await fill(screen, SPANISH_CUSTOMER);
    await useFullInvoice(el, screen);
    await vi.waitFor(() =>
      expect(screen.shadowRoot!.querySelector("[name=delivery]")).not.toBeNull(),
    );
    await chooseInvoiceDelivery(screen, "email");
    await fill(screen, { email: "guest@example.com" });
    await useFullInvoice(el, screen);
    const errors = () =>
      [...screen.shadowRoot!.querySelectorAll<HTMLElement & { error?: string }>("[name]")]
        .map((field) => field.error ?? "")
        .filter(Boolean);
    expect(errors()).toEqual([t("invoice.email_invalid")]);
    expect(invoiceMessage(screen)).toBe(invalidFieldsMessage(1));

    emit(screen.shadowRoot!.querySelector("[name=delivery]")!, "wt-change", { value: "print" });
    await flush(el);

    expect(screen.shadowRoot!.querySelector("[name=printer]")).not.toBeNull();
    expect(invoiceMessage(screen)).toBe("");
    expect(errors()).toEqual([]);
  });
});

describe("the Counter ticket menu gets focus back from Full invoice", () => {
  const meal: TillProduct = {
    id: "meal",
    menuItemId: "offer-meal",
    menuId: "cat-default",
    name: "Lunch",
    pricingUnit: "each",
    unitPrice: "30.00",
    category: null,
    allergens: null,
  };

  function focusedOn(host: Element): boolean {
    for (let at = document.activeElement; at !== null; at = at.shadowRoot?.activeElement ?? null)
      if (at === host) return true;
    return false;
  }

  async function openCounterInvoice() {
    const api = stubApi({
      getTill: vi.fn().mockResolvedValue({ ...till, fullInvoices: true }),
      recordSale: vi.fn().mockResolvedValue(invoiceOf("30.00")),
      getInvoiceDeliveryOptions: vi.fn(
        () => new Promise((resolve) => setTimeout(() => resolve({ printers: [] }), 50)),
      ),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await flush(el);
    emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flush(el);
    await startCounterBasket(el);
    const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
    counter.store.addProduct(meal, "1");
    await flush(el);
    const tender = counter.shadowRoot!.querySelector("till-tender-pay")!;
    await tender.updateComplete;
    const menu = counterTicketMenu(counter);
    await menu.updateComplete;
    const opener = menu.shadowRoot!.querySelector<HTMLButtonElement>('button[part="trigger"]')!;
    await userEvent.click(opener);
    const action = counterInvoiceAction(counter);
    expect(action?.querySelector("wt-menu-row")?.getAttribute("label")).toBe("Full invoice");
    expect(tender.shadowRoot!.querySelector("[data-full-invoice]")).toBeNull();
    await userEvent.click(action!);
    await vi.waitFor(() => expect(invoiceScreen(el)).not.toBeNull());
    await flush(el);
    return { el, screen: invoiceScreen(el)!, opener };
  }

  it("after Back", async () => {
    const { el, screen, opener } = await openCounterInvoice();

    await userEvent.click(invoiceBack(screen));
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
    await flush(el);

    expect(focusedOn(opener)).toBe(true);
  });

  it("after Use full invoice", async () => {
    const { el, screen, opener } = await openCounterInvoice();

    await fill(screen, SPANISH_CUSTOMER);
    await useFullInvoice(el, screen);
    await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
    await flush(el);

    expect(focusedOn(opener)).toBe(true);
  });
});

describe("the full invoice on the wide till", () => {
  async function dialogLeft(screen: Element): Promise<number> {
    const dialog = screen.shadowRoot!.querySelector("wt-dialog")!;
    await (dialog as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    return dialog.shadowRoot!.querySelector("dialog")!.getBoundingClientRect().left;
  }

  function footButtonMatchesFirstField(screen: Element) {
    const field = screen.shadowRoot!.querySelector(".invoice-body [name]")!.getBoundingClientRect();
    const button = screen.shadowRoot!.querySelector("[data-invoice-save]")!.getBoundingClientRect();
    expect(field.width).toBeGreaterThan(0);
    expect([button.left, button.width]).toEqual([field.left, field.width]);
  }

  it.each([
    {
      from: "the Counter",
      dialogInset: 0,
      open: async () => (await openCounterSaleInvoice()).form,
    },
    {
      from: "the bill's menu",
      dialogInset: undefined,
      open: async () => {
        const { el, order } = await openTableWith();
        return openFrom(el, order, "menu");
      },
    },
  ])("from $from, puts the foot button in the fields' column", async ({ dialogInset, open }) => {
    await page.viewport(1280, 800);
    const screen = await open();
    const left = await dialogLeft(screen);
    if (dialogInset === undefined) expect(left).toBeGreaterThan(0);
    else expect(left).toBe(dialogInset);

    footButtonMatchesFirstField(screen);
  });

  it("from the bill's menu, sits in the order's column", async () => {
    await page.viewport(1280, 800);
    const { el, order } = await openTableWith();
    const screen = await openFrom(el, order, "menu");

    const pane = order.shadowRoot!.querySelector("[data-draft-pane]")!.getBoundingClientRect();
    expect(pane.left).toBeGreaterThan(0);
    expect(await dialogLeft(screen)).toBeCloseTo(pane.left, 0);
  });

  it("from the Counter, covers the whole window", async () => {
    await page.viewport(1280, 800);
    const { form } = await openCounterSaleInvoice();

    expect(await dialogLeft(form)).toBe(0);
  });
});
