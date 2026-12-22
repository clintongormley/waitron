import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { TablePayQuoteRequest } from "./state/table-pay-quote.js";
import { balanceOf, cash } from "../test/bill-pay-app.js";
import { BAR_PRINTER, roleOf } from "../test/pay-equipment-fixtures.js";
import { setLocale } from "./i18n/t.js";
import { cleanupWidgets, mountWidget, segmentedButton } from "./widgets/test-helpers.js";
import "./widgets/bill-pay-dialog.js";
import type { TillBillPayDialog } from "./widgets/bill-pay-dialog.js";

beforeEach(async () => {
  setLocale("en");
  await page.viewport(390, 844);
});
afterEach(cleanupWidgets);

async function pay(over: Partial<TillBillPayDialog> = {}) {
  const { el } = await mountWidget<TillBillPayDialog>("till-bill-pay-dialog", {
    balance: balanceOf(),
    lines: [],
    way: "whole",
    quiet: true,
    tableName: "Table 4",
    takesCash: true,
    cardReader: "simulator",
    invoiceChoiceOffered: true,
    receiptDelivery: { mayPrint: true, emailAvailable: true },
    ...over,
  });
  el.addEventListener("bill-pay-quote", (event) => {
    el.checkedQuote = {
      request: (event as CustomEvent<TablePayQuoteRequest>).detail,
      preview: { ...cash("120.00", "0.00"), charged: "120.00", change: null },
      cash: cash("120.00", "0.00"),
      refusal: null,
      revisions: {},
    };
  });
  el.quoteContext = "table bill";
  await expect.poll(() => el.checkedQuote).not.toBeNull();
  return el.shadowRoot!;
}
const ways = 'wt-segmented-control[name="delivery"]';
const address = (root: ShadowRoot) => root.querySelector('wt-input[name="email"]');
const invoice = (root: ShadowRoot) =>
  root
    .querySelector("till-pay-invoice-line")
    ?.shadowRoot?.querySelector("[data-full-invoice-instead]");

it("starts on Print with no assigned printer and checks Email before opening Cash", async () => {
  const root = await pay();
  expect(segmentedButton(root, ways, "print")?.getAttribute("aria-checked")).toBe("true");
  expect(address(root)).toBeNull();
  expect(invoice(root)).toBeTruthy();
  await userEvent.click(segmentedButton(root, ways, "email")!);
  const field = address(root)!.shadowRoot!.querySelector("input")!;
  await userEvent.fill(field, "ana");
  await userEvent.click(root.querySelector<HTMLElement>("[data-quiet-pay-cash]")!);
  expect(address(root)?.shadowRoot?.textContent).toContain("Enter an email address");
  await userEvent.fill(field, "ana@example.org");
  await userEvent.click(root.querySelector<HTMLElement>("[data-quiet-pay-cash]")!);
  await expect.poll(() => root.querySelector("[data-cash-pay]")).not.toBeNull();
});

it("asks only for the address where printing is forbidden", async () => {
  const root = await pay({ receiptDelivery: { mayPrint: false, emailAvailable: true } });
  expect(root.querySelector(ways)).toBeNull();
  expect(address(root)?.shadowRoot?.textContent).toContain("Email for the receipt");
  expect(invoice(root)).toBeTruthy();
});

it("says neither way is available and still lets staff take cash", async () => {
  const root = await pay({ receiptDelivery: { mayPrint: true, emailAvailable: false } });
  expect(root.textContent).toContain("The receipt cannot be printed or emailed.");
  expect(invoice(root)).toBeFalsy();
  await userEvent.click(root.querySelector<HTMLElement>("[data-quiet-pay-cash]")!);
  await expect.poll(() => root.querySelector("[data-cash-pay]")).not.toBeNull();
});

it.each([true, false])(
  "keeps the assigned printer (available %s) without asking",
  async (available) => {
    const root = await pay({
      equipment: { roles: [roleOf("receipt", { ...BAR_PRINTER, available }, [])] },
    });
    expect(root.querySelector(ways)).toBeNull();
    expect(address(root)).toBeNull();
    expect(invoice(root)).toBeTruthy();
  },
);
