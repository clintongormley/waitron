import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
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
import { setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import "./find-bill-dialog.js";
import type { TillFindBillDialog } from "./find-bill-dialog.js";
import type { BillLookupRow } from "../api/find-bill-api.js";
import type { WtDialog } from "@waitron/ui";
import {
  backFromCash,
  chooseCash,
  cashScreen,
  cashField,
  pressCollect,
  pressCashFoot,
  typeCash,
} from "../../test/cash-pay.js";

const debt: BillLookupRow = {
  workingOrderId: "wo-1",
  orderNumber: 12,
  label: "Birthday",
  partyName: "Familia Ruiz",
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
function input(el: TillFindBillDialog, name: string) {
  return el.shadowRoot!.querySelector<
    HTMLElement & { value: string; error: string; updateComplete: Promise<unknown> }
  >(`[name="${name}"]`)!;
}
async function type(el: TillFindBillDialog, name: string, value: string) {
  input(el, name).shadowRoot!.querySelector<HTMLInputElement>("input")!.value = value;
  input(el, name)
    .shadowRoot!.querySelector("input")!
    .dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
}
async function click(el: TillFindBillDialog, selector: string) {
  el.shadowRoot!.querySelector<HTMLElement>(selector)!.click();
  await el.updateComplete;
}

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
});

describe("Find a bill", () => {
  it("shows the selected debt with its invoice, table, name and amount", async () => {
    const el = await mount();
    expect(el.shadowRoot!.textContent).toContain("Familia Ruiz");
    expect(el.shadowRoot!.textContent).toContain("A/12");
    expect(el.shadowRoot!.textContent).toContain("Table 4");
    expect(el.shadowRoot!.textContent).toContain("30.00");
  });

  it("names a bill's several tables as one list in the till's language", async () => {
    const el = await mount({ ...debt, tables: ["4", "5"] });
    expect(el.shadowRoot!.querySelector(".summary")!.textContent).toContain("4 and 5 Familia Ruiz");
    el.remove();
    setLocale("es");
    const es = await mount({ ...debt, tables: ["4", "5"] });
    expect(es.shadowRoot!.querySelector(".summary")!.textContent).toContain("4 y 5 Familia Ruiz");
  });

  it("collects the chosen invoice debt with a cash tender and closes only after the app succeeds", async () => {
    const el = await mount();
    const paid: unknown[] = [];
    el.addEventListener("find-bill-pay", (event) => paid.push((event as CustomEvent).detail));
    await pressCollect(el);
    await chooseCash(el, t("bill_pay.cash_exact"));
    await pressCashFoot(el);
    expect(paid).toEqual([
      {
        workingOrderId: "wo-1",
        tender: { method: "cash", amount: "30.00" },
        invoiced: true,
      },
    ]);
  });

  it("turns off autocorrect, the capital first letter and spellcheck on the card terminal's reference", async () => {
    const el = await mount();
    await click(el, "[data-card]");
    const field = input(el, "terminal-reference");
    await field.updateComplete;
    const control = field.shadowRoot!.querySelector("input")!;
    expect(
      ["autocapitalize", "autocorrect", "spellcheck"].map((name) => control.getAttribute(name)),
    ).toEqual(["none", "off", "false"]);
  });

  it("refuses cash below the debt and sends a card reference with the exact debt", async () => {
    const el = await mount();
    el.sumUpConnected = true;
    await el.updateComplete;
    const paid: unknown[] = [];
    el.addEventListener("find-bill-pay", (event) => paid.push((event as CustomEvent).detail));
    await pressCollect(el);
    await typeCash(el, "20.00");
    await pressCashFoot(el);
    expect(paid).toEqual([]);
    expect(cashField(el)!.error).toBe(t("bill_pay.tendered_short"));
    await backFromCash(el);
    await click(el, "[data-card]");
    await type(el, "terminal-reference", "123456");
    await page
      .elementLocator(el)
      .getByRole("radio", { name: t("tender.outside_other") })
      .click();
    await el.updateComplete;
    await type(el, "externalMachine", "Bank counter");
    await click(el, "[data-collect]");
    expect(paid).toEqual([
      {
        workingOrderId: "wo-1",
        tender: {
          method: "card",
          amount: "30.00",
          externalRef: "123456",
          externalProvider: "other",
          externalMachine: "Bank counter",
        },
        invoiced: true,
      },
    ]);
  });

  it("marks a bill without an invoice for an original receipt and returns to the page", async () => {
    const el = await mount({ ...debt, invoiceNumber: null });
    const paid: unknown[] = [];
    el.addEventListener("find-bill-pay", (event) => paid.push((event as CustomEvent).detail));
    await pressCollect(el);
    await chooseCash(el, t("bill_pay.cash_exact"));
    await pressCashFoot(el);
    expect(paid).toEqual([
      { workingOrderId: "wo-1", tender: { method: "cash", amount: "30.00" }, invoiced: false },
    ]);
    await backFromCash(el);
    const closed = vi.fn();
    el.addEventListener("find-bill-close", closed);
    await click(el, "[slot=cancel]");
    await vi.waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
  });

  it("tells the app when a new bill is selected and when the collector closes", async () => {
    const el = await mount();
    const changes = vi.fn(),
      closes = vi.fn();
    el.addEventListener("find-bill-selection", changes);
    el.addEventListener("find-bill-close", closes);
    el.bill = { ...debt, workingOrderId: "wo-2" };
    await el.updateComplete;
    expect(changes).toHaveBeenCalledTimes(1);
    await click(el, "[slot=cancel]");
    await vi.waitFor(() => expect(closes).toHaveBeenCalledTimes(1));
    expect(changes).toHaveBeenCalledTimes(1);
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

  it("draws Full invoice instead, with a hint, and Defer payment, with none, as 52 px outlined action rows with a brand-coloured icon, lined up with Cash", async () => {
    await pageAt(1024, 768);
    try {
      const deferred = {
        bill: { workingOrderId: "wo-1", revision: 8, total: "30.00" },
        expectedEdit: null,
      } as BillLookupRow["deferred"];
      const el = await mount({ ...debt, receiptSaleId: "sale-1", deferred });
      const cashLeft = el.shadowRoot!.querySelector("[data-cash]")!.getBoundingClientRect().left;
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
        expect(Math.abs(box.left - cashLeft), selector).toBeLessThan(1);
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

  it.each([
    [760, 900],
    [844, 390],
  ])("opens Cash Pay across the full %i × %i window", async (width, height) => {
    await pageAt(width, height);
    try {
      const el = await mount();
      await pressCollect(el);
      const dialog = el
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector("dialog")!;
      const { left, right } = dialog.getBoundingClientRect();
      expect([left, right]).toEqual([0, width]);
    } finally {
      await resetPage();
    }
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

it("decimal input cash collection shows Spanish and refuses grouped or over-precision text", async () => {
  setLocale("es");
  const el = await mount();
  const paid: unknown[] = [];
  el.addEventListener("find-bill-pay", (event) => paid.push((event as CustomEvent).detail));
  await pressCollect(el);
  for (const bad of ["40,123", "1,234.56", "1.234,56", "1 234,56"]) {
    await typeCash(el, bad);
    await pressCashFoot(el);
    expect(paid).toEqual([]);
  }
  await typeCash(el, "40,80");
  expect(cashField(el)!.shadowRoot!.querySelector("input")!.value).toBe("40,80");
  await pressCashFoot(el);
  expect(paid).toEqual([
    { workingOrderId: "wo-1", tender: { method: "cash", amount: "40.80" }, invoiced: true },
  ]);
});

it("a selected collector has no search, and clean Back closes to the page", async () => {
  const { el } = await mountWidget<TillFindBillDialog>("till-find-bill-dialog", {
    bill: debt,
    ...takesBoth,
  });
  const closed = vi.fn();
  el.addEventListener("find-bill-close", closed);
  expect(el.shadowRoot!.querySelector("[name=bill-search]")).toBeNull();
  expect(cashScreen(el)).toBeNull();
  await click(el, "[slot=cancel]");
  await vi.waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
  expect(el.shadowRoot!.querySelector("[data-search]")).toBeNull();
});
it("no selected bill means no collection or legacy search", async () => {
  const { el } = await mountWidget<TillFindBillDialog>("till-find-bill-dialog", {});
  expect(el.shadowRoot!.querySelector("[name=bill-search]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-collect]")).toBeNull();
});

it.each(["cash", "card"] as const)(
  "A773 unanswered %s collection locks its confirmation but permits retry",
  async (method) => {
    const el = await mount();
    if (method === "card") {
      await click(el, "[data-card]");
      await type(el, "terminal-reference", "original");
    }
    const paid: unknown[] = [];
    el.addEventListener("find-bill-pay", (event) => paid.push((event as CustomEvent).detail));
    Object.assign(el, {
      unconfirmed: true,
      error: "sale.unconfirmed",
      ...(method === "cash" ? { confirmationTender: { method: "cash", amount: "40.00" } } : {}),
    });
    await el.updateComplete;
    if (method === "card") {
      const field = input(el, "terminal-reference");
      await field.updateComplete;
      expect(field.shadowRoot!.querySelector<HTMLInputElement>("input")!.disabled).toBe(true);
    } else {
      expect(el.shadowRoot!.querySelector("[data-pay-tendered]")).not.toBeNull();
      expect(el.shadowRoot!.querySelector("[name=tendered]")).toBeNull();
    }
    expect(el.shadowRoot!.querySelector<HTMLButtonElement>("[slot=cancel]")!.disabled).toBe(true);
    await click(el, method === "cash" ? "[data-card]" : ".methods wt-button");
    expect(
      el.shadowRoot!.querySelector(
        method === "cash" ? "[data-pay-tendered]" : "[name=terminal-reference]",
      ),
    ).not.toBeNull();
    await click(el, "[data-collect]");
    expect(paid).toEqual([
      {
        workingOrderId: "wo-1",
        invoiced: true,
        tender:
          method === "cash"
            ? { method: "cash", amount: "40.00" }
            : { method: "card", amount: "30.00", externalRef: "original" },
      },
    ]);
  },
);

it("A773 reopening an unanswered card collection restores its original shown confirmation", async () => {
  const el = await mount();
  Object.assign(el, {
    unconfirmed: true,
    confirmationTender: { method: "card", amount: "30.00", externalRef: "terminal-original" },
  });
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-pay-tendered]")).toBeNull();
  expect(input(el, "terminal-reference").value).toBe("terminal-original");
});

it("A773 initial unanswered collection renders the original locked card confirmation", async () => {
  const { el } = await mountWidget<TillFindBillDialog>("till-find-bill-dialog", {
    bill: debt,
    ...takesBoth,
    unconfirmed: true,
    confirmationTender: { method: "card", amount: "30.00", externalRef: "original" },
  });
  expect(el.shadowRoot!.textContent).toContain("Birthday");
  expect(input(el, "terminal-reference").value).toBe("original");
  await input(el, "terminal-reference").updateComplete;
  expect(
    input(el, "terminal-reference").shadowRoot!.querySelector<HTMLInputElement>("input")!.disabled,
  ).toBe(true);
});

describe("only the methods the device takes", () => {
  async function mountTaking(takes: { takesCash: boolean; takesManualCard: boolean }) {
    const { el } = await mountWidget<TillFindBillDialog>("till-find-bill-dialog", {
      bill: debt,
      ...takes,
    });
    return el;
  }
  const shown = (el: TillFindBillDialog, selector: string) =>
    el.shadowRoot!.querySelector(selector) !== null;

  it("a device that takes no cash offers only the card on the terminal, and sends a card", async () => {
    const el = await mountTaking({ takesCash: false, takesManualCard: true });
    const paid: unknown[] = [];
    el.addEventListener("find-bill-pay", (event) => paid.push((event as CustomEvent).detail));
    expect(shown(el, "[data-cash]")).toBe(false);
    expect(shown(el, "[data-cash-pay]")).toBe(false);
    expect(shown(el, "[data-card]")).toBe(true);
    await type(el, "terminal-reference", "777");
    await click(el, "[data-collect]");
    expect(paid).toEqual([
      {
        workingOrderId: "wo-1",
        tender: { method: "card", amount: "30.00", externalProvider: "other", externalRef: "777" },
        invoiced: true,
      },
    ]);
  });

  it("a device that takes no card on a terminal offers only cash", async () => {
    const el = await mountTaking({ takesCash: true, takesManualCard: false });
    expect(shown(el, "[data-cash]")).toBe(true);
    expect(shown(el, "[data-card]")).toBe(false);
    await pressCollect(el);
    expect(shown(el, "[data-cash-pay]")).toBe(true);
  });

  it.each(["en", "es"] as const)(
    "a device that takes neither says its profile does not allow it, in %s, and collects nothing",
    async (locale) => {
      setLocale(locale);
      const el = await mountTaking({ takesCash: false, takesManualCard: false });
      const paid: unknown[] = [];
      el.addEventListener("find-bill-pay", (event) => paid.push((event as CustomEvent).detail));
      expect(shown(el, "[data-cash]")).toBe(false);
      expect(shown(el, "[data-card]")).toBe(false);
      expect(shown(el, "[data-cash-pay]")).toBe(false);
      expect(shown(el, "[name=terminal-reference]")).toBe(false);
      expect(shown(el, "[data-collect]")).toBe(false);
      const actions = el.shadowRoot!.querySelector("wt-form-actions")!;
      await actions.updateComplete;
      expect(actions.shadowRoot!.querySelector("[data-error]")!.textContent!.trim()).toBe(
        codeMessage("device.forbidden_action"),
      );
    },
  );

  it("a device that takes neither but closes as deferred offers that, with no refusal", async () => {
    const deferred = {
      bill: { workingOrderId: "wo-1", revision: 8, total: "30.00" },
      expectedEdit: null,
    } as BillLookupRow["deferred"];
    const { el } = await mountWidget<TillFindBillDialog>("till-find-bill-dialog", {
      bill: { ...debt, deferred },
      takesCash: false,
      takesManualCard: false,
    });
    expect(shown(el, "[data-close-deferred]")).toBe(true);
    expect(shown(el, "[data-collect]")).toBe(false);
    const actions = el.shadowRoot!.querySelector("wt-form-actions")!;
    await actions.updateComplete;
    expect(actions.shadowRoot!.textContent).not.toContain(codeMessage("device.forbidden_action"));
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
