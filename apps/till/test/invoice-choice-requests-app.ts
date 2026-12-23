import { expect, vi } from "vitest";
import { userEvent } from "vitest/browser";
import {
  chooseCounterInvoice,
  mountWidget,
  startCounterBasket,
} from "../src/widgets/test-helpers.js";
import type { TillApp } from "../src/till-app.js";
import type { TillApi } from "../src/api/client.js";
import { chooseInvoiceFromTableMenu } from "../src/screens/till-table-order-screen.bill-switcher.test-helpers.js";
import type { TillCounterScreen } from "../src/screens/till-counter-screen.js";
import { pastFootChange } from "../src/widgets/early-press.test-helpers.js";
import type { TillProduct } from "../src/api/menu-api.js";
import {
  balanceOf,
  emit,
  flush,
  invoiceOf,
  line,
  lock,
  openDialog,
  openTable,
  stubApi,
  orderTakingTill,
} from "./bill-pay-app.js";
import { chooseInvoiceDelivery, invoiceScreen, type InvoiceScreen } from "./invoice-screen.js";

/** Drives the till to the invoice choice's requests; `invoice-choice-requests.test.ts` holds the
 * bodies they must send. */

type Form = InvoiceScreen;
interface Opened {
  el: TillApp;
  api: TillApi;
  form: Form;
}

export const OFFICE = {
  id: "pp-office",
  name: "Office",
  kind: "a4" as const,
  own: "invoice" as const,
};

export const meal: TillProduct = {
  id: "meal",
  menuItemId: "offer-meal",
  menuId: "cat-default",
  name: "Lunch",
  pricingUnit: "each",
  unitPrice: "30.00",
  category: null,
  allergens: null,
};

export const form = invoiceScreen;

async function mount(overrides: Record<string, unknown>, orderFlow?: "ticket_then_pay") {
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({
      ...orderTakingTill,
      fullInvoices: true,
      ...(orderFlow ? { orderFlow } : {}),
    }),
    setOrderInvoiceChoice: vi.fn().mockResolvedValue({ revision: 1 }),
    ...overrides,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  return { el, api };
}

async function opened(el: TillApp): Promise<Form> {
  await vi.waitFor(() => expect(form(el)).not.toBeNull());
  await form(el)!.updateComplete;
  return form(el)!;
}

/** Opens Full invoice for a seated table's one bill from its menu. */
export async function openBillInvoice(overrides: Record<string, unknown> = {}): Promise<Opened> {
  const { el, api } = await mount(overrides);
  const order = await openTable(el);
  await chooseInvoiceFromTableMenu(order);
  await flush(el);
  return { el, api, form: await opened(el) };
}

const COMBOBOXES = new Set(["identifierType", "identifierCountryCode", "countryCode"]);

/** Types each field, or chooses it for a dropdown, in the order given; `delivery` takes the
 * delivery value the requests file names and chooses it through the screen's switch and Printer. */
export async function fill(target: Form, fields: Record<string, string>): Promise<void> {
  for (const [name, value] of Object.entries(fields)) {
    if (name === "delivery") {
      await chooseInvoiceDelivery(target, value);
      continue;
    }
    const control = target.shadowRoot!.querySelector<HTMLElement>(`[name=${name}]`)!;
    if (COMBOBOXES.has(name)) emit(control, "wt-change", { value });
    else {
      const input = control.shadowRoot!.querySelector<HTMLInputElement>("input")!;
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    }
    await target.updateComplete;
  }
}

export const SPANISH_CUSTOMER = {
  taxId: "12345678Z",
  legalName: "Example Guest",
  address: "1 Main Street",
  postalCode: "28013",
  locality: "Madrid",
  province: "Madrid",
};

export async function useFullInvoice(el: TillApp, target: Form): Promise<void> {
  target.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
  await flush(el);
}

export async function receiptInstead(el: TillApp, target: Form): Promise<void> {
  target.shadowRoot!.querySelector<HTMLElement>("[data-invoice-simplified]")!.click();
  await flush(el);
}

const counter = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;

/** The box's answers to Pay saving the walk-up: parked as order 7, then read back holding the
 * one Lunch. */
function parkedWalkUp() {
  return {
    parkOrder: vi.fn(async (request: { id: string }) => ({ id: request.id, orderNumber: 7 })),
    retrieveWorkingOrder: vi.fn(async (orderId: string) => ({
      zoneId: null,
      id: orderId,
      orderNumber: 7,
      revision: 0,
      label: null,
      expectedEdit: null,
      kitchenNote: {
        scope: { workingOrderId: orderId },
        note: null,
        revision: 0,
        ownerRevision: 0,
      },
      discounts: [],
      lines: [
        {
          workingOrderLineId: "dish-1",
          menuItemId: "offer-meal",
          quantity: "1.000",
          product: meal,
        },
      ],
    })),
  };
}

/** A till that takes cards on an integrated reader, so Card sends the payment at once. */
export function readerTill(): Record<string, unknown> {
  return {
    getTill: vi.fn().mockResolvedValue({
      ...orderTakingTill,
      fullInvoices: true,
      cardProvider: "simulator",
      capabilities: [...orderTakingTill.capabilities, "integrated-card-payment"],
    }),
  };
}

/** A walk-up Counter sale holding one Lunch, with Full invoice opened from its ticket menu. */
export async function openCounterSaleInvoice(
  overrides: Record<string, unknown> = {},
): Promise<Opened & { id: string }> {
  const { el, api } = await mount({
    recordSale: vi.fn().mockResolvedValue(invoiceOf("30.00")),
    ...parkedWalkUp(),
    ...overrides,
  });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
  await flush(el);
  await startCounterBasket(el);
  counter(el).store.addProduct(meal, "1");
  await flush(el);
  await chooseCounterInvoice(counter(el));
  await flush(el);
  return { el, api, form: await opened(el), id: counter(el).store.id };
}

/** A real tap on the Counter panel's control matching `selector`. */
export async function tenderTap(el: TillApp, selector: string): Promise<void> {
  const tender = counter(el).shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  pastFootChange();
  await userEvent.click(tender.shadowRoot!.querySelector<HTMLElement>(selector)!);
  await tender.updateComplete;
}

/** A parked Counter order retrieved for paying after it is sent, its Full invoice opened. */
export async function openRetrievedCounterInvoice(
  expectedEdit: unknown,
  overrides: Record<string, unknown> = {},
): Promise<Opened> {
  const { el, api } = await retrievedCounterOrder(expectedEdit, overrides);
  emit(counter(el), "choose-invoice");
  await flush(el);
  return { el, api, form: await opened(el) };
}

/** A parked Counter order, wo-1 at revision 3 holding one Lunch, retrieved into the basket for
 * paying after it is sent. */
export async function retrievedCounterOrder(
  expectedEdit: unknown,
  overrides: Record<string, unknown> = {},
): Promise<{ el: TillApp; api: TillApi }> {
  const id = "wo-1";
  const { el, api } = await mount(
    {
      retrieveWorkingOrder: vi.fn(async () => ({
        zoneId: null,
        serviceMode: "ticket_then_pay",
        id,
        orderNumber: 7,
        revision: 3,
        label: null,
        expectedEdit,
        kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 3 },
        discounts: [],
        lines: [
          {
            workingOrderLineId: "dish-1",
            menuItemId: "offer-meal",
            quantity: "1.000",
            product: meal,
          },
        ],
      })),
      getTabLines: vi.fn().mockResolvedValue({
        revision: 3,
        lines: [line({ id: "dish-1", lineNo: 1, name: "Lunch", unitPriceGross: "30.00" })],
      }),
      setOrderInvoiceChoice: vi.fn().mockResolvedValue({ revision: 4 }),
      getBillBalance: vi.fn(async () =>
        balanceOf({ workingOrderId: id, total: "30.00", outstanding: "30.00" }),
      ),
      ...overrides,
    },
    "ticket_then_pay",
  );
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
  await flush(el);
  emit(counter(el), "retrieve-order", { id });
  await flush(el, 6);
  return { el, api };
}

/** A Counter order sent without payment, wo-2 at revision 3 holding one free Water and saved for a
 * full invoice, opened from the waiting list on a till with a card reader. */
export async function placedFullInvoiceAtNothing(
  overrides: Record<string, unknown> = {},
): Promise<{ el: TillApp; api: TillApi }> {
  const id = "wo-2";
  const water = {
    ...meal,
    id: "water",
    menuItemId: "offer-water",
    name: "Water",
    unitPrice: "0.00",
  };
  const { el, api } = await mount({
    ...readerTill(),
    retrievePlacedOrder: vi.fn(async () => ({
      zoneId: null,
      serviceMode: "ticket_then_pay",
      id,
      orderNumber: 8,
      revision: 3,
      label: null,
      expectedEdit: null,
      total: "0.00",
      invoiceType: "F1",
      recipient: {
        taxId: "12345678Z",
        legalName: "Example Guest",
        address: "1 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
      kitchenNote: { scope: { workingOrderId: id }, note: null, revision: 0, ownerRevision: 3 },
      discounts: [],
      lines: [
        {
          workingOrderLineId: "dish-1",
          menuItemId: "offer-water",
          quantity: "1.000",
          product: water,
        },
      ],
    })),
    getTabLines: vi.fn().mockResolvedValue({
      revision: 3,
      lines: [line({ id: "dish-1", lineNo: 1, name: "Water", unitPriceGross: "0.00" })],
    }),
    pay: vi.fn().mockResolvedValue({ outcome: "captured", ticket: invoiceOf("0.00") }),
    ...overrides,
  });
  await flush(el);
  emit(lock(el), "logged-in", { personId: "p1", displayName: "Alex", permissions: [] });
  await flush(el);
  emit(counter(el), "pay-waiting-order", { id });
  await flush(el, 6);
  return { el, api };
}

export async function openCounterPay(el: TillApp): Promise<void> {
  const tender = counter(el).shadowRoot!.querySelector("till-tender-pay")!;
  await tender.updateComplete;
  tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).not.toBeNull(),
  );
}

/** Pay's invoice choice: Full invoice instead, or the saved full invoice's line. */
export const payInvoiceLine = (el: TillApp) =>
  el
    .shadowRoot!.querySelector("till-bill-pay-dialog")
    ?.shadowRoot!.querySelector<HTMLElementTagNameMap["till-pay-invoice-line"]>(
      "till-pay-invoice-line",
    ) ?? null;

/** Presses Pay's Full invoice instead, or Change once one is saved, and waits for the screen. */
export async function openPayInvoice(el: TillApp): Promise<Form> {
  await vi.waitFor(() => expect(payInvoiceLine(el)?.hidden).toBe(false));
  const line = payInvoiceLine(el)!;
  await line.updateComplete;
  line
    .shadowRoot!.querySelector<HTMLElement>("[data-full-invoice-instead], [data-change-invoice]")!
    .click();
  await flush(el);
  return opened(el);
}

/** Presses Receipt instead under Pay's saved full invoice. */
export async function payReceiptInstead(el: TillApp): Promise<void> {
  await vi.waitFor(() => expect(payInvoiceLine(el)?.hidden).toBe(false));
  const line = payInvoiceLine(el)!;
  await line.updateComplete;
  line.shadowRoot!.querySelector<HTMLElement>("[data-receipt-instead]")!.click();
  await flush(el);
}

/** A seated table's one bill, its Pay opened. */
export async function openTablePay(overrides: Record<string, unknown> = {}): Promise<{
  el: TillApp;
  api: TillApi;
}> {
  const { el, api } = await mount(overrides);
  await openTable(el);
  await openDialog(el, "rest");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).not.toBeNull(),
  );
  return { el, api };
}
