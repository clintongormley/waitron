import { appRefusal } from "../test/order-refusal.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import {
  billOf,
  cash,
  deviceSheetOpen,
  dialog,
  emit,
  flush,
  resetBillPayDrafts,
  takenOf,
  text,
  orderTakingTill,
} from "../test/bill-pay-app.js";
import { takeCash } from "../test/cash-pay.js";
import {
  openCounterPay,
  openTablePay,
  payInvoiceLine,
  retrievedCounterOrder,
} from "../test/invoice-choice-requests-app.js";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import { setLocale, t } from "./i18n/t.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);

const offered = (languages: string[]) => ({
  getTill: vi
    .fn()
    .mockResolvedValue({ ...orderTakingTill, fullInvoices: true, receiptLanguages: languages }),
});

const languageLink = (el: TillApp) =>
  payInvoiceLine(el)?.shadowRoot!.querySelector<HTMLElement>("[data-pay-receipt-language]") ?? null;

function focusedOn(host: Element): boolean {
  for (let at = document.activeElement; at !== null; at = at.shadowRoot?.activeElement ?? null)
    if (at === host) return true;
  return false;
}

const chooser = (el: TillApp) => el.shadowRoot!.querySelector("till-reprint-language-dialog");

async function chooseLanguage(el: TillApp, language: string): Promise<void> {
  await vi.waitFor(() => expect(languageLink(el)).not.toBeNull());
  await userEvent.click(
    languageLink(el)!.querySelector<HTMLElement>("[data-change-receipt-language]")!,
  );
  await flush(el);
  expect(chooser(el), "Change opens the till's receipt-language choice").not.toBeNull();
  emit(chooser(el)!, "reprint-language-confirm", { language });
  await flush(el, 6);
}

function counterPayApi() {
  return {
    previewBillPayment: vi.fn().mockResolvedValue(cash("30.00", "0.00")),
    takeBillPayment: vi.fn(async () =>
      takenOf(
        { applied: "30.00", tendered: "30.00", change: "0.00" },
        { workingOrderId: "wo-1", status: "settled", total: "30.00", received: "30.00" },
      ),
    ),
    setOrderReceiptLanguage: vi.fn().mockResolvedValue({ revision: 4 }),
  };
}

describe("Pay's receipt language", () => {
  it("is not offered while the venue offers one language", async () => {
    const { el } = await openTablePay(offered(["es-ES"]));
    await vi.waitFor(() => expect(payInvoiceLine(el)?.hidden).toBe(false));
    expect(languageLink(el)).toBeNull();
  });

  it("on the Counter, names the language, opens the choice, and pays in the one chosen", async () => {
    const { el, api } = await retrievedCounterOrder(null, {
      ...offered(["es-ES", "ca-ES"]),
      ...counterPayApi(),
    });
    await openCounterPay(el);
    await vi.waitFor(() => expect(text(languageLink(el))).toBe("Receipt in Spanish · Change"));

    await chooseLanguage(el, "ca-ES");

    expect(api.setOrderReceiptLanguage).toHaveBeenCalledExactlyOnceWith(
      "wo-1",
      expect.objectContaining({ revision: 3, language: "ca-ES" }),
    );
    expect(chooser(el)).toBeNull();
    await vi.waitFor(() => expect(text(languageLink(el))).toBe("Receipt in Catalan · Change"));
    await takeCash(el, { tendered: "30" });
    await vi.waitFor(() => expect(api.takeBillPayment).toHaveBeenCalledOnce());
    expect(vi.mocked(api.setOrderReceiptLanguage).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(api.takeBillPayment).mock.invocationCallOrder[0]!,
    );
  });

  it("on a table's bill, saves the choice on the bill and shows it", async () => {
    const { el, api } = await openTablePay({
      ...offered(["es-ES", "ca-ES"]),
      getPartyBills: vi.fn().mockResolvedValue([billOf({ revision: 8 })]),
      setOrderReceiptLanguage: vi.fn().mockResolvedValue({ revision: 9 }),
    });
    await vi.waitFor(() => expect(text(languageLink(el))).toBe("Receipt in Spanish · Change"));

    await chooseLanguage(el, "ca-ES");

    expect(api.setOrderReceiptLanguage).toHaveBeenCalledExactlyOnceWith(
      "wo-4",
      expect.objectContaining({ revision: 8, language: "ca-ES" }),
    );
    await vi.waitFor(() => expect(text(languageLink(el))).toBe("Receipt in Catalan · Change"));
  });

  it("gives focus back to the language's Change once the choice is saved", async () => {
    const { el } = await openTablePay({
      ...offered(["es-ES", "ca-ES"]),
      getPartyBills: vi.fn().mockResolvedValue([billOf({ revision: 8 })]),
      setOrderReceiptLanguage: vi.fn().mockResolvedValue({ revision: 9 }),
    });
    await chooseLanguage(el, "ca-ES");

    const change = () => languageLink(el)!.querySelector("[data-change-receipt-language]")!;
    await vi.waitFor(() => expect(focusedOn(change())).toBe(true));
  });

  it("sits in a saved full invoice's box", async () => {
    const { el } = await openTablePay({
      ...offered(["es-ES", "ca-ES"]),
      getPartyBills: vi.fn().mockResolvedValue([
        billOf({
          revision: 8,
          invoiceType: "F1",
          receiptLanguage: "ca-ES",
          recipient: {
            taxId: "12345678Z",
            legalName: "Example Guest",
            address: "1 Main Street, 28013 Madrid, Madrid",
            countryCode: "ES",
          },
        }),
      ]),
    });
    await vi.waitFor(() => expect(text(languageLink(el))).toBe("Invoice in Catalan · Change"));
    const box = payInvoiceLine(el)!.shadowRoot!.querySelector("[data-pay-invoice-line]")!;
    expect(box.contains(languageLink(el))).toBe(true);
  });
});

describe("Pay while its bill's language is saved", () => {
  function held() {
    let release!: (value: { revision: number }) => void;
    const save = vi.fn(() => new Promise<{ revision: number }>((resolve) => (release = resolve)));
    return { save, release: (revision: number) => release({ revision }) };
  }

  async function tryCash(el: TillApp): Promise<void> {
    // A held Pay may draw no cash field to type into; what matters is that nothing is sent.
    await takeCash(el, { tendered: "30" }).catch(() => undefined);
    await flush(el, 6);
  }

  it("on the Counter, takes no payment until the save answers", async () => {
    const language = held();
    const { el, api } = await retrievedCounterOrder(null, {
      ...offered(["es-ES", "ca-ES"]),
      ...counterPayApi(),
      setOrderReceiptLanguage: language.save,
    });
    await openCounterPay(el);
    await chooseLanguage(el, "ca-ES");
    expect(language.save).toHaveBeenCalledOnce();
    expect(dialog(el)!.busy).toBe(true);

    await tryCash(el);
    expect(api.takeBillPayment).not.toHaveBeenCalled();

    language.release(4);
    await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
    await takeCash(el, { tendered: "30" });
    await vi.waitFor(() => expect(api.takeBillPayment).toHaveBeenCalledOnce());
  });

  it("on a table's bill, takes no payment until the save answers", async () => {
    const language = held();
    const { el, api } = await openTablePay({
      ...offered(["es-ES", "ca-ES"]),
      getPartyBills: vi.fn().mockResolvedValue([billOf({ revision: 8 })]),
      setOrderReceiptLanguage: language.save,
      previewBillPayment: vi.fn().mockResolvedValue(cash("120.00", "0.00")),
      takeBillPayment: vi.fn(async () =>
        takenOf(
          { applied: "120.00", tendered: "120.00", change: "0.00" },
          { workingOrderId: "wo-4", status: "settled", total: "120.00", received: "120.00" },
        ),
      ),
    });
    await chooseLanguage(el, "ca-ES");
    expect(language.save).toHaveBeenCalledOnce();
    expect(dialog(el)!.busy).toBe(true);

    await tryCash(el);
    expect(vi.mocked(api.takeBillPayment)).not.toHaveBeenCalled();

    language.release(9);
    await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false));
    await takeCash(el, { tendered: "120" });
    await vi.waitFor(() => expect(api.takeBillPayment).toHaveBeenCalledOnce());
  });
});

describe("Pay's receipt language on a bill that can no longer change it", () => {
  it("is not offered once the bill's receipt is printed", async () => {
    const { el } = await openTablePay({
      ...offered(["es-ES", "ca-ES"]),
      getPartyBills: vi
        .fn()
        .mockResolvedValue([billOf({ revision: 8, status: "placed", invoiceNumber: "A-1/405" })]),
    });
    await dialog(el)!.updateComplete;
    await flush(el, 6);
    expect(languageLink(el)).toBeNull();
  });

  it("is still offered, alone, where full invoices are off", async () => {
    const { el } = await openTablePay({
      getTill: vi.fn().mockResolvedValue({
        ...orderTakingTill,
        fullInvoices: false,
        receiptLanguages: ["es-ES", "ca-ES"],
      }),
      getPartyBills: vi.fn().mockResolvedValue([billOf({ revision: 8 })]),
    });
    await vi.waitFor(() => expect(text(languageLink(el))).toBe("Receipt in Spanish · Change"));
    expect(payInvoiceLine(el)!.shadowRoot!.querySelector("[data-full-invoice-instead]")).toBeNull();
  });
});

describe("Pay's refusal of a sticker this device cannot use", () => {
  it("offers the list, which opens the device sheet", async () => {
    const { el } = await openTablePay();
    await dialog(el)!.updateComplete;
    emit(dialog(el)!, "pay-equipment-sticker", { kind: "printer", id: "pp-elsewhere" });
    await flush(el, 6);
    const notice = () => dialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay-notice]");
    await vi.waitFor(() => expect(text(notice())).toContain(t("equipment.scan_not_available")));
    expect(appRefusal(el)).toBeNull();
    const link = notice()!.querySelector<HTMLElement>("[data-pay-notice-list]")!;
    expect(text(link)).toBe("Show the list");
    expect(deviceSheetOpen(el)).toBe(false);

    await userEvent.click(link);
    await flush(el);

    await vi.waitFor(() => expect(deviceSheetOpen(el)).toBe(true));
  });
});
