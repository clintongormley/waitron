import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import type { WtChoiceTile } from "@waitron/ui/src/components/wt-choice-tile.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import type { WtFormActions } from "@waitron/ui";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import "./find-bill-dialog.js";
import type { TillFindBillDialog } from "./find-bill-dialog.js";
import type { BillLookupRow } from "../api/find-bill-api.js";

const left: BillLookupRow = {
  workingOrderId: "wo-1",
  orderNumber: 12,
  label: null,
  partyName: null,
  tables: ["Table 2"],
  invoiceNumber: "S/101",
  openedAt: "2026-10-01T18:00:00.000Z",
  departedAt: "2026-10-01T21:30:00.000Z",
  status: "left_without_paying",
  stillOwed: "52.00",
  reopens: true,
};

const view = (failure = "", press = () => {}) => ({ busy: false, failure, press });

async function mount(over: Partial<TillFindBillDialog> = {}) {
  const { el } = await mountWidget<TillFindBillDialog>("till-find-bill-dialog", {
    bill: left,
    takesCash: true,
    ...over,
  });
  return el;
}
const root = (el: TillFindBillDialog) => el.shadowRoot!;
const tile = (el: TillFindBillDialog) => root(el).querySelector<WtChoiceTile>("[data-reopen-bill]");
async function press(el: TillFindBillDialog, selector: string) {
  root(el).querySelector<HTMLElement>(selector)!.click();
  await el.updateComplete;
}
beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

describe("Find a bill's Reopen bill", () => {
  it.each(["ca-ES", "ca-ES-valencia", "gl-ES"])(
    "draws the reopen action and closed-bill refusal in %s",
    async (locale) => {
      const previous = currentLocale();
      try {
        setLocale(locale);
        const el = await mount({ reopen: view(codeMessage("bill.paid", locale)) });
        const action = tile(el)?.label;
        const refusal = el.shadowRoot!.querySelector("wt-form-actions")?.error;
        expect(action).toBe(t("split.action", locale));
        expect(action).not.toBe(t("split.action", "en-GB"));
        if (locale === "ca-ES-valencia") expect(action).not.toBe(t("split.action", "ca-ES"));
        expect(refusal).toBe(codeMessage("bill.paid", locale));
        expect(refusal).not.toBe(codeMessage("bill.paid", "en-GB"));
      } finally {
        setLocale(previous);
      }
    },
  );

  it("is offered for a left-unpaid bill, with the return icon, no hint and no ›", async () => {
    const el = await mount();
    expect(tile(el)!.label).toBe("Reopen bill");
    expect(tile(el)!.hint).toBe("");
    expect(tile(el)!.querySelector("wt-icon")!.getAttribute("name")).toBe("menu-undo");
    expect(tile(el)!.chevron).toBe(false);
  });

  it.each([
    [390, 844, false],
    [740, 360, false],
    [390, 844, true],
    [740, 360, true],
  ] as const)(
    "at %i×%i draws the refusal as the red line under Reopen bill and above the buttons (takes cash: %s)",
    async (width, height, takesCash) => {
      await page.viewport(width, height);
      onTestFinished(() => page.viewport(414, 896));
      const el = await mount({
        takesCash,
        reopen: view(codeMessage("party.out_of_date")),
      });
      const actions = root(el).querySelector<WtFormActions>("wt-form-actions")!;
      await expect.poll(() => formMessageOf(actions)).not.toBeNull();
      const line = (await formMessageOf(actions))!;
      expect(line.getAttribute("role")).toBe("alert");
      expect(line.textContent!.trim()).toBe(codeMessage("party.out_of_date"));
      expect(line.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        tile(el)!.getBoundingClientRect().bottom,
      );
      for (const button of actions.querySelectorAll("wt-button"))
        expect(line.getBoundingClientRect().bottom).toBeLessThanOrEqual(
          button.getBoundingClientRect().top,
        );
    },
  );

  it("is not offered for a bill not marked as reopening", async () => {
    const el = await mount({ bill: { ...left, reopens: false } });
    expect(tile(el)).toBeNull();
  });

  it("asks for the reopen once at each press, and not while the window is busy", async () => {
    const asked = vi.fn();
    const el = await mount({ reopen: view("", asked) });

    await press(el, "[data-reopen-bill]");
    expect(asked).toHaveBeenCalledOnce();
    expect(root(el).querySelector("[data-pay]")).not.toBeNull();

    el.busy = true;
    await el.updateComplete;
    expect(tile(el)!.disabled).toBe(true);
    await press(el, "[data-reopen-bill]");
    expect(asked).toHaveBeenCalledOnce();
  });

  it.each([
    [true, false],
    [false, true],
  ])(
    "while the window is busy, Reopen bill out %s, Pay shows it is working: %s",
    async (busy, loading) => {
      const el = await mount();
      Object.assign(el, { busy: true, reopen: { ...view(), busy } });
      await el.updateComplete;
      const pay = root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-pay]")!;
      expect([pay.disabled, pay.loading]).toEqual([true, loading]);
    },
  );

  it("drops a refused reopen's red line once Pay is pressed, so the payment's own line shows", async () => {
    const el = await mount();
    const line = () =>
      root(el).querySelector<HTMLElement & { error: string }>("wt-form-actions")!.error;
    el.reopen = view(codeMessage("party.out_of_date"));
    await el.updateComplete;
    expect(line()).toBe(codeMessage("party.out_of_date"));

    await press(el, "[data-pay]");
    el.error = "find_bill.reader_unanswered";
    el.cardUnanswered = true;
    await el.updateComplete;

    expect(line()).toBe(t("find_bill.reader_unanswered"));
  });

  it("shows Full invoice instead without a hint on phone and desktop", async () => {
    const bill = { ...left, receiptSaleId: "s-1" };
    const checkInvoice = async () => {
      const el = await mount({ bill });
      const invoice = root(el).querySelector<WtChoiceTile>("[data-full-invoice-instead]")!;
      await invoice.updateComplete;
      expect(invoice.label).toBe("Full invoice instead");
      expect(invoice.shadowRoot!.querySelector('[part="hint"]')).toBeNull();
    };
    await page.viewport(390, 844);
    try {
      await checkInvoice();
    } finally {
      await page.viewport(1280, 720);
    }
    cleanupWidgets();
    await checkInvoice();
  });
});
