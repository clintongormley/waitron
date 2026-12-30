import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import "../screens/till-ticket-view.js";
import type { TillTicketView } from "../screens/till-ticket-view.js";
import type { TillSaleResult } from "../api/payments-api.js";
import type { CustomerChangeView } from "../api/customer-change-api.js";

const result: TillSaleResult = {
  receiptTrim: {},
  venueAddress: [],
  receiptSettings: { printAddress: false },
  orderLabel: "Table 6",
  orderNumber: 41,
  invoiceNumber: "F/7",
  issuedAt: "2026-08-05T12:34:56.000Z",
  total: "9.40",
  vatBreakdown: [{ rate: "10.00", base: "8.55", tax: "0.85" }],
  lines: [{ descriptions: { en: "Coffee" }, quantity: "2", gross: "9.40" }],
  tender: { method: "cash", change: "0.00" },
  qr: "https://example.test/qr",
  qrText: { caption: "Tax QR:", legend: "VERI*FACTU" },
  invoiceType: "F1",
};

const view = (over: Partial<CustomerChangeView> = {}): CustomerChangeView => ({
  customer: {
    taxId: "B12345674",
    legalName: "Acme SL",
    address: "Calle Mayor 1, 28001 Madrid",
    countryCode: "ES",
  },
  latestNumber: "F/7",
  offered: true,
  alwaysMoves: false,
  delivery: { default: null, printers: [], emailAvailable: false, emailNeedsReceiptContact: false },
  moveDelivery: {
    default: null,
    printers: [],
    emailAvailable: false,
    emailNeedsReceiptContact: false,
  },
  ...over,
});

const mountPast = (answer: CustomerChangeView, over: Partial<TillSaleResult> = {}) => {
  const readCustomerChange = vi.fn().mockResolvedValue(answer);
  const mounted = mountWidget<TillTicketView>("till-ticket-view", {
    result: { ...result, ...over },
    historical: true,
    customerChangeApi: { readCustomerChange },
    saleId: "sale-1",
  });
  return { mounted, readCustomerChange };
};

const button = (el: TillTicketView) =>
  el
    .shadowRoot!.querySelector("till-receipt-customer-change")
    ?.shadowRoot?.querySelector<HTMLElement>("[data-customer-change]") ?? null;

afterEach(() => cleanupWidgets());

describe("Change customer on a past full invoice", () => {
  it("offers Change customer where the read offers it, and asks to open it", async () => {
    const answer = view();
    const { mounted, readCustomerChange } = mountPast(answer);
    const { el } = await mounted;
    await vi.waitFor(() => expect(button(el)).not.toBeNull());
    expect(readCustomerChange).toHaveBeenCalledWith("sale-1");
    expect((button(el) as HTMLElement & { label: string }).label).toBe("Change customer");
    expect((button(el) as HTMLElement & { hint: string }).hint).toBe(answer.customer!.legalName);
    const opened: CustomEvent[] = [];
    el.addEventListener("customer-change-open", (event) => opened.push(event as CustomEvent));
    await userEvent.click(page.elementLocator(button(el)!));
    expect(opened).toHaveLength(1);
    expect(opened[0]!.bubbles && opened[0]!.composed).toBe(true);
    expect(opened[0]!.detail).toEqual({ saleId: "sale-1", view: answer });
  });

  it("reads again when the ticket opens the sale again", async () => {
    const { mounted, readCustomerChange } = mountPast(view());
    const { el } = await mounted;
    await vi.waitFor(() => expect(readCustomerChange).toHaveBeenCalledOnce());
    el.result = { ...result };
    await el.updateComplete;
    await vi.waitFor(() => expect(readCustomerChange).toHaveBeenCalledTimes(2));
  });

  it("offers nothing where the read does not", async () => {
    const { mounted, readCustomerChange } = mountPast(view({ offered: false }));
    const { el } = await mounted;
    await vi.waitFor(() => expect(readCustomerChange).toHaveBeenCalledOnce());
    await el.updateComplete;
    expect(button(el)).toBeNull();
  });

  it("offers nothing when the read fails", async () => {
    const readCustomerChange = vi.fn().mockRejectedValue(new Error("offline"));
    const { el } = await mountWidget<TillTicketView>("till-ticket-view", {
      result,
      historical: true,
      customerChangeApi: { readCustomerChange },
      saleId: "sale-1",
    });
    await vi.waitFor(() => expect(readCustomerChange).toHaveBeenCalledOnce());
    await el.updateComplete;
    expect(button(el)).toBeNull();
  });

  it("asks nothing for a corrective invoice that does not replace the invoice", async () => {
    const corrects = { invoiceNumber: "F/7", issuedAt: "2026-08-05T12:34:56.000Z" };
    for (const over of [
      { invoiceType: "R1", corrects },
      { invoiceType: "R4", corrects: { ...corrects, inFull: true } },
      { invoiceType: "R5", corrects },
    ] as const) {
      const { mounted, readCustomerChange } = mountPast(view(), over);
      const { el } = await mounted;
      expect(button(el)).toBeNull();
      expect(readCustomerChange).not.toHaveBeenCalled();
    }
  });

  it("offers Change customer on a corrective invoice that replaces the invoice", async () => {
    const { mounted, readCustomerChange } = mountPast(view(), {
      invoiceType: "R4",
      corrects: {
        invoiceNumber: "F/7",
        issuedAt: "2026-08-05T12:34:56.000Z",
        inFull: true,
        replacement: true,
      },
    });
    const { el } = await mounted;
    await vi.waitFor(() => expect(button(el)).not.toBeNull());
    expect(readCustomerChange).toHaveBeenCalledOnce();
  });

  it("asks nothing for a simplified invoice", async () => {
    const { mounted, readCustomerChange } = mountPast(view(), { invoiceType: "F2" });
    const { el } = await mounted;
    expect(button(el)).toBeNull();
    expect(readCustomerChange).not.toHaveBeenCalled();
  });
});

it.each([
  ["may be reopened", () => undefined, { refund: false, reopen: true }],
  ["may not be reopened", undefined, { refund: true, reopen: false }],
])("offers Refund on a past receipt only where its bill %s", async (_which, reopen, offered) => {
  const { el } = await mountWidget<TillTicketView>("till-ticket-view", {
    result,
    historical: true,
    refundable: true,
    refundableTenders: [],
    reopen,
    saleId: "sale-1",
  });
  const offers = (selector: string) => el.shadowRoot!.querySelector(selector) !== null;
  expect({
    refund: offers("[data-give-back]"),
    reopen: offers('[data-test="reopen-bill"]'),
  }).toEqual(offered);
});
