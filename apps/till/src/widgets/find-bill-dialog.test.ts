import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  loadPhoneFont,
  mountWidget,
  pageAt,
  PHONE_FONT,
  resetPage,
  textRects,
  tokenColour,
} from "./test-helpers.js";
import { holdPressClock, pastEarlyPress, usePressClock } from "./early-press.test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import "./find-bill-dialog.js";
import type { TillFindBillDialog } from "./find-bill-dialog.js";
import type { BillLookupRow } from "../api/find-bill-api.js";
import type { WtDialog, WtFormActions } from "@waitron/ui";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";

const debt: BillLookupRow = {
  workingOrderId: "wo-1",
  orderNumber: 12,
  label: "Birthday",
  partyName: "Smith family",
  tables: ["Table 4"],
  invoiceNumber: "A/12",
  openedAt: "2026-10-01T18:00:00.000Z",
  departedAt: "2026-10-01T21:30:00.000Z",
  status: "left_without_paying",
  stillOwed: "30.00",
};
const takesBoth = { takesCash: true, takesManualCard: true };
async function mount(bill = debt) {
  const { el } = await mountWidget<TillFindBillDialog>("till-find-bill-dialog", {
    bill,
    ...takesBoth,
  });
  return el;
}
async function click(el: TillFindBillDialog, selector: string) {
  el.shadowRoot!.querySelector<HTMLElement>(selector)!.click();
  await el.updateComplete;
}

usePressClock();
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
});

describe("Find a bill", () => {
  it("shows the selected debt with its invoice, table, name and amount", async () => {
    const el = await mount();
    expect(el.shadowRoot!.textContent).toContain("Smith family");
    expect(el.shadowRoot!.textContent).toContain("A/12");
    expect(el.shadowRoot!.textContent).toContain("Table 4");
    expect(el.shadowRoot!.textContent).toContain("30.00");
  });

  it("names a bill's several tables as one list in the till's language", async () => {
    const el = await mount({ ...debt, tables: ["4", "5"] });
    expect(el.shadowRoot!.querySelector(".summary")!.textContent).toContain("4 and 5 Smith family");
    el.remove();
    setLocale("es");
    const es = await mount({ ...debt, tables: ["4", "5"] });
    expect(es.shadowRoot!.querySelector(".summary")!.textContent).toContain("4 y 5 Smith family");
  });

  it("shows a newly selected bill, and tells the app when the collector closes", async () => {
    const el = await mount();
    const closes = vi.fn();
    el.addEventListener("find-bill-close", closes);
    el.bill = { ...debt, workingOrderId: "wo-2", invoiceNumber: "A/13" };
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".summary")!.textContent).toContain("A/13");
    expect(closes).not.toHaveBeenCalled();
    await click(el, "[slot=cancel]");
    await vi.waitFor(() => expect(closes).toHaveBeenCalledTimes(1));
  });

  it("offers Defer payment only for a bill that can close that way, closing to it", async () => {
    const plain = await mount();
    expect(plain.shadowRoot!.querySelector("[data-close-deferred]")).toBeNull();
    cleanupWidgets();
    const bill = { workingOrderId: "wo-1", revision: 8, total: "30.00" };
    const deferred = { bill, expectedEdit: null } as BillLookupRow["deferred"];
    const el = await mount({ ...debt, deferred });
    const button = el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      "[data-close-deferred]",
    )!;
    await button.updateComplete;
    expect(button.shadowRoot!.querySelector('[part="label"]')!.textContent!.trim()).toBe(
      t("deferred_close.title"),
    );
    const closed: unknown[] = [];
    el.addEventListener("find-bill-close", (event) => closed.push((event as CustomEvent).detail));
    await click(el, "[data-close-deferred]");
    await vi.waitFor(() => expect(closed).toEqual([{ deferred: true }]));
  });

  it("keeps the slip retry below its refusal and clears the line when sent", async () => {
    const el = await mount();
    const print = vi.fn();
    el.paymentSlip = { print, state: "failed" };
    await el.updateComplete;
    const root = el.shadowRoot!;
    const button = root.querySelector<HTMLElement>("[data-print-payment-slip]")!;
    expect(button.previousElementSibling?.matches(".form-message")).toBe(true);
    expect(button.previousElementSibling?.textContent).toContain(t("payment_slip.capture_failed"));
    expect(
      button.getBoundingClientRect().top -
        button.previousElementSibling!.getBoundingClientRect().bottom,
    ).toBe(12);
    button.click();
    expect(print).toHaveBeenCalledOnce();
    el.paymentSlip = { print, state: "queued" };
    await el.updateComplete;
    expect(root.querySelector(".form-message, [data-print-payment-slip]")).toBeNull();
  });

  it("draws a refusal as the red line below the summary and the slip button with no action rows, and above the foot's buttons, marking no room", async () => {
    const plain = await mount();
    plain.paymentSlip = { print: () => {} };
    plain.error = { code: "network" };
    await plain.updateComplete;
    const root = plain.shadowRoot!;
    expect(root.querySelector(".actions")).toBeNull();
    const actions = root.querySelector<WtFormActions>("wt-form-actions")!;
    const line = (await formMessageOf(actions))!;
    expect(line.getAttribute("role")).toBe("alert");
    expect(line.textContent!.trim()).toBe(codeMessage("network"));
    for (const above of [".summary", "[data-print-payment-slip]"])
      expect(line.getBoundingClientRect().top, above).toBeGreaterThanOrEqual(
        root.querySelector(above)!.getBoundingClientRect().bottom,
      );
    for (const button of actions.querySelectorAll("wt-button"))
      expect(line.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        button.getBoundingClientRect().top,
      );
    cleanupWidgets();
    const bill = { workingOrderId: "wo-1", revision: 8, total: "30.00" };
    const deferred = { bill, expectedEdit: null } as BillLookupRow["deferred"];
    const withActions = (await mount({ ...debt, deferred })).shadowRoot!;
    expect(withActions.querySelector(".actions")).not.toBeNull();
  });

  it.each([false, true])(
    "at 390 px wide with no refusal, the slip offered: %s, sets the buttons one gap below the bill",
    async (slip) => {
      await pageAt(390, 844);
      try {
        const el = await mount();
        if (slip) el.paymentSlip = { print: () => {} };
        await el.updateComplete;
        const root = el.shadowRoot!;
        const last = root.querySelector(slip ? "[data-print-payment-slip]" : ".summary")!;
        const gap = parseFloat(getComputedStyle(root.querySelector(".body")!).rowGap);
        expect(gap).toBeGreaterThan(0);
        expect(
          root.querySelector("wt-form-actions")!.getBoundingClientRect().top -
            last.getBoundingClientRect().bottom,
        ).toBeCloseTo(gap, 1);
      } finally {
        await resetPage();
      }
    },
  );

  it("hides Defer payment while a payment of the bill is unanswered", async () => {
    const deferred = {
      bill: { workingOrderId: "wo-1", revision: 8, total: "30.00" },
      expectedEdit: null,
    } as BillLookupRow["deferred"];
    const el = await mount({ ...debt, deferred });
    expect(el.shadowRoot!.querySelector("[data-close-deferred]")).not.toBeNull();
    Object.assign(el, { unconfirmed: true, error: "sale.unconfirmed" });
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-close-deferred]")).toBeNull();
  });

  it("draws Full invoice instead, with a hint, and Defer payment, with none, as 52 px outlined action rows with a brand-coloured icon, lined up with the summary above them", async () => {
    await pageAt(1024, 768);
    try {
      const deferred = {
        bill: { workingOrderId: "wo-1", revision: 8, total: "30.00" },
        expectedEdit: null,
      } as BillLookupRow["deferred"];
      const el = await mount({ ...debt, receiptSaleId: "sale-1", deferred });
      const summaryLeft = el.shadowRoot!.querySelector(".summary")!.getBoundingClientRect().left;
      const rowHeight = parseFloat(getComputedStyle(el).getPropertyValue("--wt-menu-row-height"));
      const probe = document.createElement("span");
      probe.style.cssText =
        "font-size: var(--wt-menu-row-label-size); font-weight: var(--wt-font-weight-bold)";
      el.shadowRoot!.appendChild(probe);
      const tokens = getComputedStyle(probe);
      const [rowLabelSize, boldWeight] = [tokens.fontSize, tokens.fontWeight];
      probe.remove();
      el.style.setProperty("--wt-color-primary-text", "rgb(17, 90, 100)");
      const primaryText = tokenColour(el.shadowRoot!, "--wt-color-primary-text");
      expect(primaryText).toBe("rgb(17, 90, 100)");
      expect(tokenColour(el.shadowRoot!, "--wt-color-primary")).not.toBe(primaryText);
      expect(tokenColour(el.shadowRoot!, "--wt-color-text")).not.toBe(primaryText);
      expect(rowHeight).toBeGreaterThanOrEqual(44);
      for (const [selector, icon, hint] of [
        ["[data-full-invoice-instead]", "page", t("full_invoice.make_hint")],
        ["[data-close-deferred]", "card-clock", undefined],
      ] as const) {
        const row = el.shadowRoot!.querySelector<
          HTMLElement & { updateComplete: Promise<unknown> }
        >(selector)!;
        expect(row.tagName, selector).toBe("WT-CHOICE-TILE");
        expect(row.getAttribute("check-position"), selector).toBe("none");
        expect(row.getAttribute("size"), selector).toBe("row");
        expect(row.hasAttribute("chevron"), selector).toBe(true);
        expect(row.querySelector('wt-icon[slot="leading"]')?.getAttribute("name"), selector).toBe(
          icon,
        );
        await row.updateComplete;
        const button = row.shadowRoot!.querySelector("button")!;
        expect(button.hasAttribute("aria-pressed"), selector).toBe(false);
        expect(row.shadowRoot!.querySelector('[part="hint"]')?.textContent, selector).toBe(hint);
        expect(getComputedStyle(button).borderTopWidth, selector).not.toBe("0px");
        const label = row.shadowRoot!.querySelector<HTMLElement>('[part="label"]')!;
        expect(getComputedStyle(label).fontSize, selector).toBe(rowLabelSize);
        expect(getComputedStyle(label).fontWeight, selector).toBe(boldWeight);
        expect(textRects(label), selector).toHaveLength(1);
        expect(getComputedStyle(row.querySelector("wt-icon")!).color, selector).toBe(primaryText);
        const box = button.getBoundingClientRect();
        expect(Math.abs(box.left - summaryLeft), selector).toBeLessThan(1);
        expect(box.height, selector).toBeCloseTo(rowHeight, 1);
        const iconBox = row.querySelector("wt-icon")!.getBoundingClientRect();
        expect(
          Math.abs((iconBox.top + iconBox.bottom) / 2 - (box.top + box.bottom) / 2),
          `${selector} icon centred in the row`,
        ).toBeLessThan(1);
      }
    } finally {
      await resetPage();
    }
  });

  it.each([
    [320, "en"],
    [320, "es"],
    [390, "en"],
    [390, "es"],
  ] as const)(
    "at %i px in %s, ends each row with its › after the label and hint, centred in the row, and keeps the hint on one line under the label from its left edge, the icon centred on both lines or, when the label wraps, level with its first line, with at least 8 px between the words and the row's top and bottom borders",
    async (width, locale) => {
      const face = await loadPhoneFont();
      try {
        await pageAt(width, 844);
        setLocale(locale);
        const deferred = {
          bill: { workingOrderId: "wo-1", revision: 8, total: "30.00" },
          expectedEdit: null,
        } as BillLookupRow["deferred"];
        const el = await mount({ ...debt, receiptSaleId: "sale-1", deferred });
        el.style.setProperty("--wt-font-family", PHONE_FONT);
        await document.fonts.ready;
        // Two frames: the tile notices a wrapped label in the first frame's resize check.
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        for (const selector of ["[data-full-invoice-instead]", "[data-close-deferred]"]) {
          const row = el.shadowRoot!.querySelector<
            HTMLElement & { updateComplete: Promise<unknown> }
          >(selector)!;
          await row.updateComplete;
          const button = row.shadowRoot!.querySelector("button")!;
          const label = row.shadowRoot!.querySelector<HTMLElement>('[part="label"]')!;
          const hint = row.shadowRoot!.querySelector<HTMLElement>('[part="hint"]');
          expect(getComputedStyle(label).fontFamily, selector).toBe(PHONE_FONT);
          const style = getComputedStyle(button);
          const box = button.getBoundingClientRect();
          const icon = row.querySelector("wt-icon")!.getBoundingClientRect();
          const chevronPart = row.shadowRoot!.querySelector('[part="chevron"]');
          expect(chevronPart, `${selector} draws a ›`).not.toBeNull();
          const chevron = chevronPart!.getBoundingClientRect();
          expect(Math.round(box.right - chevron.right), `${selector} › at the row's end`).toBe(
            Math.round(parseFloat(style.paddingInlineEnd) + parseFloat(style.borderRightWidth)),
          );
          expect(
            Math.abs((chevron.top + chevron.bottom) / 2 - (box.top + box.bottom) / 2),
            `${selector} › centred in the row`,
          ).toBeLessThan(1);
          const wordsRight = chevron.left - parseFloat(style.columnGap);
          const labelLines = textRects(label);
          expect(labelLines.length, selector).toBeGreaterThan(0);
          expect(chevron.left, `${selector} › after the label`).toBeGreaterThanOrEqual(
            label.getBoundingClientRect().right,
          );
          const labelLineCount = new Set(labelLines.map((line) => Math.round(line.top))).size;
          if (width === 390 && !(locale === "es" && selector === "[data-full-invoice-instead]")) {
            expect(labelLineCount, `${selector} label on one line`).toBe(1);
          }
          const words = [...labelLines, ...(hint === null ? [] : textRects(hint))];
          expect(
            Math.min(...words.map((line) => line.top)) -
              (box.top + parseFloat(style.borderTopWidth)),
            `${selector} room above the words`,
          ).toBeGreaterThanOrEqual(8);
          expect(
            box.bottom -
              parseFloat(style.borderBottomWidth) -
              Math.max(...words.map((line) => line.bottom)),
            `${selector} room below the words`,
          ).toBeGreaterThanOrEqual(8);
          // Defer payment has no hint.
          if (hint === null) continue;
          expect(chevron.left, `${selector} › after the hint`).toBeGreaterThanOrEqual(
            hint.getBoundingClientRect().right,
          );
          const hintLines = textRects(hint);
          if (labelLineCount > 1) {
            const contentWidth =
              box.width -
              parseFloat(style.borderLeftWidth) -
              parseFloat(style.paddingLeft) -
              parseFloat(style.borderRightWidth) -
              parseFloat(style.paddingRight);
            const chevronRoom = chevron.width + parseFloat(style.columnGap);
            const cap = contentWidth - icon.width - parseFloat(style.columnGap) - chevronRoom;
            expect(
              Math.abs(label.getBoundingClientRect().width - cap),
              `${selector} wrapped label fills its cap`,
            ).toBeLessThan(0.5);
          }
          const firstLine = labelLines[0]!;
          expect(hintLines, `${selector} hint on one line`).toHaveLength(1);
          const hintLine = hintLines[0]!;
          for (const line of [...labelLines, hintLine]) {
            expect(line.right, `${selector} clear of the ›`).toBeLessThanOrEqual(wordsRight + 0.5);
          }
          const iconMiddle = (icon.top + icon.bottom) / 2;
          const hintMiddle = (hintLine.top + hintLine.bottom) / 2;
          const besideLabel = labelLines.some(
            (line) => hintMiddle > line.top && hintMiddle < line.bottom,
          );
          expect(besideLabel, `${selector} hint under the label`).toBe(false);
          const labelBottom = Math.max(...labelLines.map((line) => line.bottom));
          expect(hintLine.top, `${selector} hint under the label`).toBeGreaterThanOrEqual(
            labelBottom - 0.5,
          );
          expect(
            Math.abs(hintLine.left - firstLine.left),
            `${selector} hint from the label's left edge`,
          ).toBeLessThan(0.5);
          if (labelLineCount > 1) {
            expect(
              Math.abs(iconMiddle - (firstLine.top + firstLine.bottom) / 2),
              `${selector} icon level with the label's first line`,
            ).toBeLessThan(1);
          } else {
            const wordsTop = Math.min(firstLine.top, hintLine.top);
            const wordsBottom = Math.max(firstLine.bottom, hintLine.bottom);
            expect(
              Math.abs(iconMiddle - (wordsTop + wordsBottom) / 2),
              `${selector} icon centred on the words`,
            ).toBeLessThan(1);
          }
        }
      } finally {
        document.fonts.delete(face);
        await resetPage();
      }
    },
  );

  describe("while Pay's card on the bill has an unknown outcome", () => {
    async function mountCardUnanswered() {
      const el = await mount({
        ...debt,
        receiptSaleId: "sale-1",
        deferred: {
          bill: { workingOrderId: "wo-1", revision: 8, total: "30.00" },
          expectedEdit: null,
        } as BillLookupRow["deferred"],
        reopenElsewhere: { customer: null },
      });
      el.cardUnanswered = true;
      await el.updateComplete;
      const sent: { type: string; detail: unknown }[] = [];
      for (const type of ["find-bill-close", "find-bill-reopen", "find-bill-open-pay"])
        el.addEventListener(type, (event) =>
          sent.push({ type, detail: (event as CustomEvent).detail }),
        );
      return { el, sent };
    }

    it("greys Defer payment and Reopen bill, which then do nothing", async () => {
      const { el, sent } = await mountCardUnanswered();
      expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
        t("deferred_close.payment_unconfirmed"),
      );
      const closeAsked = vi.spyOn(
        el.shadowRoot!.querySelector<WtDialog>("wt-dialog")!,
        "requestClose",
      );
      for (const selector of ["[data-close-deferred]", "[data-reopen-bill]"]) {
        const row = el.shadowRoot!.querySelector<
          HTMLElement & { updateComplete: Promise<unknown> }
        >(selector)!;
        await row.updateComplete;
        expect(row.shadowRoot!.querySelector("button")!.disabled, selector).toBe(true);
        await click(el, selector);
      }
      expect(closeAsked).not.toHaveBeenCalled();
      expect(sent).toEqual([]);
      expect(el.shadowRoot!.querySelector("[data-reopen-bill]")).not.toBeNull();
    });

    it.each([
      [
        "Full invoice instead",
        "[data-full-invoice-instead]",
        { type: "find-bill-close", detail: { saleId: "sale-1" } },
      ],
      [
        "Back to results",
        "wt-form-actions > wt-button[slot=cancel]",
        { type: "find-bill-close", detail: null },
      ],
      [
        "Check again",
        "[data-pay]",
        { type: "find-bill-open-pay", detail: { workingOrderId: "wo-1", check: true } },
      ],
    ])("leaves %s usable", async (_, selector, event) => {
      const { el, sent } = await mountCardUnanswered();
      const control = el.shadowRoot!.querySelector<
        HTMLElement & { updateComplete: Promise<unknown> }
      >(selector)!;
      await control.updateComplete;
      control.shadowRoot!.querySelector("button")!.click();
      await vi.waitFor(() => expect(sent).toEqual([event]));
    });

    it("can be dismissed", async () => {
      const { el } = await mountCardUnanswered();
      expect(el.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.dismissible).toBe(true);
    });
  });

  it("leaves Full invoice instead and Defer payment disabled and doing nothing while busy", async () => {
    const deferred = {
      bill: { workingOrderId: "wo-1", revision: 8, total: "30.00" },
      expectedEdit: null,
    } as BillLookupRow["deferred"];
    const el = await mount({ ...debt, receiptSaleId: "sale-1", deferred });
    const closed: unknown[] = [];
    el.addEventListener("find-bill-close", (event) => closed.push((event as CustomEvent).detail));
    const closeAsked = vi.spyOn(
      el.shadowRoot!.querySelector<WtDialog>("wt-dialog")!,
      "requestClose",
    );
    el.busy = true;
    await el.updateComplete;
    for (const selector of ["[data-full-invoice-instead]", "[data-close-deferred]"]) {
      const row = el.shadowRoot!.querySelector<
        HTMLElement & { disabled: boolean; updateComplete: Promise<unknown> }
      >(selector)!;
      await row.updateComplete;
      expect(row.disabled, selector).toBe(true);
      expect(row.shadowRoot!.querySelector("button")!.disabled, selector).toBe(true);
      await click(el, selector);
    }
    await new Promise((done) => setTimeout(done, 50));
    expect(closeAsked).not.toHaveBeenCalled();
    expect(closed).toEqual([]);
  });

  it.each([
    ["en", "This would take the order over €3,010.00, the limit for a simplified invoice."],
    ["es", "El pedido pasaría de 3010,00 €, el límite de una factura simplificada."],
  ])("words an over-limit refusal naming the limit in %s", async (locale, sentence) => {
    setLocale(locale);
    const el = await mount();
    el.error = { overLimit: "3010.00" };
    await el.updateComplete;
    const actions = el.shadowRoot!.querySelector("wt-form-actions")!;
    await actions.updateComplete;
    expect(
      actions.shadowRoot!.querySelector("[data-error]")!.textContent!.trim().replace(/\s/g, " "),
    ).toBe(sentence);
  });

  it("keeps the bill name and terminal warning on a refused manual payment", async () => {
    const el = await mount();
    el.error = { unsentBill: { billId: debt.workingOrderId }, manualCard: true };
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
      "Birthday. This bill cannot be paid while it has unsent dishes. Any charge made on the card terminal still stands.",
    );
  });

  it("keeps the collector readable at phone width", async () => {
    await page.viewport(390, 844);
    try {
      const el = await mount();
      const dialog = el
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector("dialog")!;
      expect(dialog.getBoundingClientRect().width).toBeGreaterThanOrEqual(300);
      expect(dialog.getBoundingClientRect().right).toBeLessThanOrEqual(390);
    } finally {
      await page.viewport(1280, 720);
    }
  });
});

it("a selected collector has no search, and Back closes to the page", async () => {
  const { el } = await mountWidget<TillFindBillDialog>("till-find-bill-dialog", {
    bill: debt,
    ...takesBoth,
  });
  const closed = vi.fn();
  el.addEventListener("find-bill-close", closed);
  expect(el.shadowRoot!.querySelector("[name=bill-search]")).toBeNull();
  await click(el, "[slot=cancel]");
  await vi.waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
  expect(el.shadowRoot!.querySelector("[data-search]")).toBeNull();
});
it("no selected bill means no collection or legacy search", async () => {
  const { el } = await mountWidget<TillFindBillDialog>("till-find-bill-dialog", {});
  expect(el.shadowRoot!.querySelector("[name=bill-search]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-pay]")).toBeNull();
});

describe("the window's one Pay button", () => {
  type Takes = { takesCash: boolean; takesManualCard: boolean; takesReaderCard: boolean };
  const none: Takes = { takesCash: false, takesManualCard: false, takesReaderCard: false };
  async function mountTaking(takes: Partial<Takes>, bill: BillLookupRow = debt) {
    const { el } = await mountWidget<TillFindBillDialog>("till-find-bill-dialog", {
      bill,
      ...none,
      ...takes,
    });
    const sent: { type: string; detail: unknown }[] = [];
    for (const type of ["find-bill-open-pay", "find-bill-pay"])
      el.addEventListener(type, (event) =>
        sent.push({ type, detail: (event as CustomEvent).detail }),
      );
    return { el, sent };
  }
  const payButton = (el: TillFindBillDialog) =>
    el.shadowRoot!.querySelector<HTMLElement & { loading: boolean; disabled: boolean }>(
      "wt-form-actions > wt-button[data-pay]",
    );
  async function refusal(el: TillFindBillDialog) {
    const actions = el.shadowRoot!.querySelector("wt-form-actions")!;
    await actions.updateComplete;
    return actions.shadowRoot!.querySelector("[data-error]")?.textContent?.trim() ?? "";
  }

  it.each([
    ["en", "Pay €30.00"],
    ["es", "Cobrar 30,00 €"],
  ] as const)(
    "in %s reads %s and asks the app to open Pay for the bill, with no method row or card fields",
    async (locale, words) => {
      setLocale(locale);
      const { el, sent } = await mountTaking({ ...takesBoth, takesReaderCard: true });
      expect(payButton(el)!.textContent!.trim().replace(/\s/g, " ")).toBe(words);
      for (const gone of [
        "[data-cash]",
        "[data-card]",
        "[data-collect]",
        "[name=terminal-reference]",
      ])
        expect(el.shadowRoot!.querySelector(gone), gone).toBeNull();
      await click(el, "[data-pay]");
      expect(sent).toEqual([{ type: "find-bill-open-pay", detail: { workingOrderId: "wo-1" } }]);
      expect(el.shadowRoot!.querySelector("[data-cash-pay]")).toBeNull();
    },
  );

  it("a device that takes only the reader gets the button, with no refusal", async () => {
    const { el, sent } = await mountTaking({ takesReaderCard: true });
    expect(payButton(el)).not.toBeNull();
    expect(await refusal(el)).toBe("");
    await click(el, "[data-pay]");
    expect(sent.map((s) => s.type)).toEqual(["find-bill-open-pay"]);
  });

  it.each(["en", "es"] as const)(
    "a device that takes none of Pay's three says its profile does not allow it, in %s, and has no button",
    async (locale) => {
      setLocale(locale);
      const { el } = await mountTaking({});
      expect(payButton(el)).toBeNull();
      expect(await refusal(el)).toBe(codeMessage("device.forbidden_action"));
    },
  );

  it("a device that takes none but closes as deferred offers that, with no refusal", async () => {
    const deferred = {
      bill: { workingOrderId: "wo-1", revision: 8, total: "30.00" },
      expectedEdit: null,
    } as BillLookupRow["deferred"];
    const { el } = await mountTaking({}, { ...debt, deferred });
    expect(el.shadowRoot!.querySelector("[data-close-deferred]")).not.toBeNull();
    expect(payButton(el)).toBeNull();
    expect(await refusal(el)).not.toContain(codeMessage("device.forbidden_action"));
  });

  it.each([
    [
      { takesCash: true, takesManualCard: true },
      { method: "cash", amount: "0.00" },
    ],
    [{ takesManualCard: true }, { method: "card", amount: "0.00" }],
  ] as const)(
    "at €0.00 with %o, Pay takes it at once as %o without opening Pay",
    async (takes, tender) => {
      const { el, sent } = await mountTaking(takes, { ...debt, stillOwed: "0.00" });
      await click(el, "[data-pay]");
      expect(sent).toEqual([
        { type: "find-bill-pay", detail: { workingOrderId: "wo-1", tender, invoiced: true } },
      ]);
    },
  );

  it("at €0.00 sends nothing on a press as soon as Pay is drawn, and pays once on a later one", async () => {
    holdPressClock();
    const { el, sent } = await mountTaking(takesBoth, { ...debt, stillOwed: "0.00" });
    await userEvent.click(payButton(el)!);
    expect(sent).toEqual([]);
    pastEarlyPress();
    await userEvent.click(payButton(el)!);
    expect(sent.map(({ type }) => type)).toEqual(["find-bill-pay"]);
  });

  it("at €0.00 a device that takes only the reader has no button and says its profile does not allow it", async () => {
    const { el } = await mountTaking({ takesReaderCard: true }, { ...debt, stillOwed: "0.00" });
    expect(payButton(el)).toBeNull();
    expect(await refusal(el)).toBe(codeMessage("device.forbidden_action"));
  });

  it("while a payment of the bill is unanswered, Pay still opens Pay and Back stays shut", async () => {
    const { el, sent } = await mountTaking(takesBoth);
    Object.assign(el, { unconfirmed: true, error: "sale.unconfirmed" });
    await el.updateComplete;
    const back = el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
      "wt-form-actions > wt-button[slot=cancel]",
    )!;
    expect(back.disabled).toBe(true);
    await click(el, "[data-pay]");
    expect(sent.map((s) => s.type)).toEqual(["find-bill-open-pay"]);
  });

  it("while busy, Pay is loading and asks for nothing", async () => {
    const { el, sent } = await mountTaking(takesBoth);
    el.busy = true;
    await el.updateComplete;
    expect(payButton(el)!.loading).toBe(true);
    await click(el, "[data-pay]");
    expect(sent).toEqual([]);
  });
});

describe("Find a bill: the foot's buttons", () => {
  it.each([
    [390, "es"],
    [390, "en"],
    [1024, "es"],
  ] as const)(
    "at %i px in %s, keeps each button's words on one line inside the window, stacked full width on a phone",
    async (width, locale) => {
      const face = await loadPhoneFont();
      try {
        await pageAt(width, 844);
        setLocale(locale);
        const el = await mount();
        el.style.setProperty("--wt-font-family", PHONE_FONT);
        await document.fonts.ready;
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        const body = el.shadowRoot!.querySelector(".body")!.getBoundingClientRect();
        const buttons = [
          ...el.shadowRoot!.querySelectorAll<HTMLElement & { updateComplete: Promise<unknown> }>(
            "wt-form-actions > wt-button",
          ),
        ];
        expect(buttons).toHaveLength(2);
        for (const button of buttons) {
          await button.updateComplete;
          const lines = new Set(textRects(button).map((line) => Math.round(line.top)));
          expect(lines.size, button.textContent!.trim()).toBe(1);
          const box = button.getBoundingClientRect();
          expect(box.left).toBeGreaterThanOrEqual(body.left - 0.5);
          expect(box.right).toBeLessThanOrEqual(body.right + 0.5);
        }
        if (width === 390) {
          const [back, collect] = buttons.map((button) => button.getBoundingClientRect());
          for (const box of [back!, collect!]) {
            expect(box.left).toBeCloseTo(body.left, 0);
            expect(box.right).toBeCloseTo(body.right, 0);
          }
          expect(collect!.top).toBeGreaterThanOrEqual(back!.bottom);
        }
      } finally {
        document.fonts.delete(face);
        await resetPage();
      }
    },
  );
});
