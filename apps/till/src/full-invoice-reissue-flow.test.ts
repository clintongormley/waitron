import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TillApp } from "./till-app.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { currentLocale, fill as fillText, setLocale } from "./i18n/t.js";
import { en, es } from "./i18n/strings.js";
import {
  emit,
  flush,
  invoiceOf,
  openTable,
  resetBillPayDrafts,
  shell,
  stubApi,
  till,
} from "../test/bill-pay-app.js";
import {
  OFFICE,
  SPANISH_CUSTOMER,
  fill,
  useFullInvoice,
} from "../test/invoice-choice-requests-app.js";
import { invoiceScreen } from "../test/invoice-screen.js";
import { transactionRow } from "../test/find-bill-fixtures.js";

const originalLocale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const preview = { number: "T-0007", total: "120.00", lines: [], operationDay: "2026-10-15" };
const recipient = {
  taxId: "12345678Z",
  legalName: "Example Guest",
  address: "1 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
};
const attempt = (over: Record<string, unknown>) => ({
  id: "delivery-1",
  medium: "receipt",
  designation: "original",
  status: "queued",
  failureCode: null,
  requestedAt: "2026-11-30T10:00:00.000Z",
  at: null,
  personId: "p1",
  printerHold: null,
  lateSuccess: false,
  ...over,
});
const made = (delivery: unknown) => ({
  invoiceSaleId: "invoice-9",
  invoiceNumber: "FF-0012",
  creditSaleId: "credit-3",
  creditNumber: "T-0008",
  delivery,
});

async function openDetails(
  options: Record<string, unknown>,
  makeFullInvoice: ReturnType<typeof vi.fn>,
) {
  const receipt = { ...invoiceOf("120.00"), invoiceNumber: "T-0007", invoiceType: "F2" as const };
  const api = stubApi({
    getTill: vi
      .fn()
      .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "take-orders"] }),
    getTransactionReceipt: vi
      .fn()
      .mockImplementation(async (saleId: string) =>
        saleId === "receipt-1"
          ? receipt
          : { ...invoiceOf("120.00"), invoiceNumber: "FF-0012", invoiceType: "F1" },
      ),
    getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "not_queued" }),
    getRefundableTenders: vi.fn().mockResolvedValue([]),
    previewFullInvoice: vi.fn().mockResolvedValue(preview),
    getInvoiceDeliveryOptions: vi.fn().mockResolvedValue({
      printers: [],
      emailAvailable: false,
      emailNeedsReceiptContact: false,
      ...options,
    }),
    makeFullInvoice,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  emit(shell(el), "find-bill");
  await flush(el);
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-transaction-open", {
    row: transactionRow({ saleId: "receipt-1", workingOrderId: "wo-4" }),
  });
  await flush(el);
  const ticket = () => el.shadowRoot!.querySelector("till-ticket-view")!;
  const offer = () => ticket().shadowRoot!.querySelector("till-receipt-full-invoice")!;
  await vi.waitFor(() =>
    expect(offer().shadowRoot!.querySelector("[data-full-invoice-make]")).not.toBeNull(),
  );
  offer().shadowRoot!.querySelector<HTMLElement>("[data-full-invoice-make]")!.click();
  await flush(el);
  await vi.waitFor(() => expect(invoiceScreen(el)).not.toBeNull());
  const form = invoiceScreen(el)!;
  await form.updateComplete;
  return { api, el, form, ticket };
}

const line = (el: TillApp) =>
  el
    .shadowRoot!.querySelector("till-ticket-view")!
    .shadowRoot!.querySelector("[data-full-invoice-line]")
    ?.textContent!.replace(/\s+/g, " ")
    .trim();

describe("Make it a full invoice's details", () => {
  it("opens over the receipt with its own words and sends receipt paper where nothing else is offered", async () => {
    const makeFullInvoice = vi.fn().mockResolvedValue(made(attempt({})));
    const { api, el, form } = await openDetails({}, makeFullInvoice);
    expect(api.getInvoiceDeliveryOptions).toHaveBeenCalledWith("wo-4", expect.anything());
    expect(el.shadowRoot!.querySelector("till-ticket-view")).not.toBeNull();
    expect(form.shadowRoot!.querySelector("[data-invoice-save]")!.textContent!.trim()).toBe(
      "Make it a full invoice",
    );
    const top = form.shadowRoot!.querySelector("wt-top-bar")!;
    expect(top.backLabel).toBe("Receipt");
    expect(top.subtitle).toBe("T-0007");
    expect(form.shadowRoot!.querySelector("[data-invoice-simplified]")).toBeNull();
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    expect(makeFullInvoice.mock.calls).toEqual([
      ["receipt-1", { recipient, delivery: { medium: "receipt" } }],
    ]);
  });

  it("opens the full invoice it made, with no working order, and Back goes to Find a bill", async () => {
    const makeFullInvoice = vi.fn().mockResolvedValue(made(attempt({})));
    const { api, el, form } = await openDetails({}, makeFullInvoice);
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    await vi.waitFor(() =>
      expect(api.getTransactionReceipt).toHaveBeenLastCalledWith("invoice-9", expect.anything()),
    );
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-ticket-view")!.saleId).toBe("invoice-9");
    expect(api.getReceiptPrintStatus).toHaveBeenCalledExactlyOnceWith("wo-4");
    expect(invoiceScreen(el)).toBeNull();
    emit(el.shadowRoot!.querySelector("till-ticket-view")!, "back-to-find-bill");
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-find-bill-screen")).not.toBeNull();
  });

  it("sends nothing on a second press while the first is out", async () => {
    let answer!: (value: unknown) => void;
    const makeFullInvoice = vi.fn().mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { el, form } = await openDetails({}, makeFullInvoice);
    await fill(form, SPANISH_CUSTOMER);
    await useFullInvoice(el, form);
    await useFullInvoice(el, form);
    expect(makeFullInvoice).toHaveBeenCalledOnce();
    answer(made(null));
    await flush(el);
  });

  const cases: {
    name: string;
    options: Record<string, unknown>;
    choose: Record<string, string>;
    delivery: unknown;
    key:
      | "full_invoice.made_printing"
      | "full_invoice.made_held"
      | "full_invoice.made_emailing"
      | "full_invoice.made";
    values: Record<string, string>;
    english: string;
  }[] = [
    {
      name: "receipt paper",
      options: {},
      choose: {},
      delivery: attempt({}),
      key: "full_invoice.made_printing",
      values: {},
      english: "Full invoice FF-0012 for Example Guest is printing.",
    },
    {
      name: "an A4 printer",
      options: { printers: [OFFICE] },
      choose: {},
      delivery: attempt({ medium: "a4" }),
      key: "full_invoice.made_held",
      values: { printer: "Office" },
      english: "Full invoice FF-0012 for Example Guest is waiting at Office.",
    },
    {
      name: "email",
      options: { emailAvailable: true },
      choose: { delivery: "email", email: "guest@example.com" },
      delivery: attempt({ medium: "email" }),
      key: "full_invoice.made_emailing",
      values: { address: "guest@example.com" },
      english: "Full invoice FF-0012 for Example Guest is being emailed to guest@example.com.",
    },
    {
      name: "a print that failed at once",
      options: {},
      choose: {},
      delivery: attempt({ status: "failed", failureCode: "print.failed" }),
      key: "full_invoice.made",
      values: {},
      english: "Full invoice FF-0012 for Example Guest is made. Print or email it from here.",
    },
    {
      name: "no delivery recorded",
      options: {},
      choose: {},
      delivery: null,
      key: "full_invoice.made",
      values: {},
      english: "Full invoice FF-0012 for Example Guest is made. Print or email it from here.",
    },
  ];

  for (const { name, options, choose, delivery, key, values, english } of cases) {
    it(`says how it went: ${name}`, async () => {
      const makeFullInvoice = vi.fn().mockResolvedValue(made(delivery));
      const { el, form } = await openDetails(options, makeFullInvoice);
      await fill(form, { ...SPANISH_CUSTOMER, ...choose });
      await useFullInvoice(el, form);
      await vi.waitFor(() => expect(line(el)).toBe(english));
      expect(fillText(en[key], { number: "FF-0012", name: "Example Guest", ...values })).toBe(
        english,
      );
    });

    it(`says how it went in Spanish: ${name}`, async () => {
      const makeFullInvoice = vi.fn().mockResolvedValue(made(delivery));
      const { el, form } = await openDetails(options, makeFullInvoice);
      setLocale("es-ES");
      await fill(form, { ...SPANISH_CUSTOMER, ...choose });
      await useFullInvoice(el, form);
      const spanish = fillText(es[key], { number: "FF-0012", name: "Example Guest", ...values });
      expect(spanish).not.toBe(english);
      await vi.waitFor(() => expect(line(el)).toBe(spanish));
    });
  }
});
