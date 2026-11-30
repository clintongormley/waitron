import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import { flush, resetBillPayDrafts } from "../test/bill-pay-app.js";
import { SPANISH_CUSTOMER, fill } from "../test/invoice-choice-requests-app.js";
import { invoiceBack, invoiceScreen } from "../test/invoice-screen.js";
import { openDetails } from "../test/full-invoice-app.js";

const originalLocale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const typedName = (form: Element) =>
  form.shadowRoot!.querySelector<HTMLElement & { value: string }>("wt-input[name=legalName]")!
    .value;

it("Back with typed details asks; Keep keeps them, Discard returns to the receipt", async () => {
  const makeFullInvoice = vi.fn();
  const { el, form, ticket } = await openDetails({}, makeFullInvoice);
  await fill(form, SPANISH_CUSTOMER);
  const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  invoiceBack(form).click();
  await vi.waitFor(() => expect(question.open).toBe(true));
  question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await vi.waitFor(() => expect(question.open).toBe(false));
  expect(invoiceScreen(el)).toBe(form);
  expect(typedName(form)).toBe("Example Guest");
  await flush(el);
  invoiceBack(form).click();
  await vi.waitFor(() => expect(question.open).toBe(true));
  question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
  expect(ticket().saleId).toBe("receipt-1");
  expect(makeFullInvoice).not.toHaveBeenCalled();
});

it("Back with nothing typed returns to the receipt without asking", async () => {
  const { el, form, ticket } = await openDetails({}, vi.fn());
  const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  invoiceBack(form).click();
  await flush(el);
  await vi.waitFor(() => expect(invoiceScreen(el)).toBeNull());
  expect(question.open).toBe(false);
  expect(ticket().saleId).toBe("receipt-1");
});
