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
import { setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import "./find-bill-dialog.js";
import type { TillFindBillDialog } from "./find-bill-dialog.js";
import type { BillLookupRow } from "../api/find-bill-api.js";
import type { WtDialog } from "@waitron/ui";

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

  it("collects the chosen invoice debt with a cash tender and closes only after the app succeeds", async () => {
    const el = await mount();
    const paid: unknown[] = [];
    el.addEventListener("find-bill-pay", (event) => paid.push((event as CustomEvent).detail));
    await click(el, "[data-collect]");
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
    await type(el, "cash-received", "20.00");
    await click(el, "[data-collect]");
    expect(paid).toEqual([]);
    expect(input(el, "cash-received").error).toContain("30.00");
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
    await click(el, "[data-collect]");
    expect(paid).toEqual([
      { workingOrderId: "wo-1", tender: { method: "cash", amount: "30.00" }, invoiced: false },
    ]);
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

  it("offers Close as deferred payment only for a bill that can close that way, closing to it", async () => {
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

  it("hides Close as deferred payment while a payment of the bill is unanswered", async () => {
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

  it("draws Full invoice instead and Close as deferred payment as 52 px outlined action rows with a brand-coloured icon and a hint, lined up with Cash", async () => {
    await pageAt(1024, 768);
    try {
      const deferred = {
        bill: { workingOrderId: "wo-1", revision: 8, total: "30.00" },
        expectedEdit: null,
      } as BillLookupRow["deferred"];
      const el = await mount({ ...debt, receiptSaleId: "sale-1", deferred });
      el.style.setProperty("--wt-color-primary-text", "var(--wt-color-text)");
      const cashLeft = el.shadowRoot!.querySelector("[data-cash]")!.getBoundingClientRect().left;
      const tapMin = parseFloat(getComputedStyle(el).getPropertyValue("--wt-tap-min"));
      const space2 = parseFloat(getComputedStyle(el).getPropertyValue("--wt-space-2"));
      const probe = document.createElement("span");
      probe.style.cssText =
        "font-size: var(--wt-font-size-md); font-weight: var(--wt-font-weight-bold)";
      el.shadowRoot!.appendChild(probe);
      const tokens = getComputedStyle(probe);
      const [mdSize, boldWeight] = [tokens.fontSize, tokens.fontWeight];
      probe.remove();
      const primary = tokenColour(el.shadowRoot!, "--wt-color-primary");
      expect(primary).not.toBe(tokenColour(el.shadowRoot!, "--wt-color-primary-text"));
      expect(tapMin).toBeGreaterThanOrEqual(44);
      expect(space2).toBeGreaterThan(0);
      for (const [selector, icon, hint] of [
        ["[data-full-invoice-instead]", "menu-bill", t("full_invoice.make_hint")],
        ["[data-close-deferred]", "menu-unpaid", t("deferred_close.title_hint")],
      ] as const) {
        const row = el.shadowRoot!.querySelector<
          HTMLElement & { updateComplete: Promise<unknown> }
        >(selector)!;
        expect(row.tagName, selector).toBe("WT-CHOICE-TILE");
        expect(row.getAttribute("check-position"), selector).toBe("none");
        expect(row.querySelector('wt-icon[slot="leading"]')?.getAttribute("name"), selector).toBe(
          icon,
        );
        await row.updateComplete;
        const button = row.shadowRoot!.querySelector("button")!;
        expect(button.hasAttribute("aria-pressed"), selector).toBe(false);
        expect(row.shadowRoot!.querySelector('[part="hint"]')?.textContent, selector).toBe(hint);
        expect(getComputedStyle(button).borderTopWidth, selector).not.toBe("0px");
        const label = row.shadowRoot!.querySelector<HTMLElement>('[part="label"]')!;
        expect(getComputedStyle(label).fontSize, selector).toBe(mdSize);
        expect(getComputedStyle(label).fontWeight, selector).toBe(boldWeight);
        expect(textRects(label), selector).toHaveLength(1);
        expect(getComputedStyle(row.querySelector("wt-icon")!).color, selector).toBe(primary);
        const box = button.getBoundingClientRect();
        expect(Math.abs(box.left - cashLeft), selector).toBeLessThan(1);
        expect(box.height, selector).toBeCloseTo(tapMin + space2, 1);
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
    "at %i px in %s, keeps each row's icon beside its label and its hint on one line at the row's right end, under the label when it has no room beside it",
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
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        for (const selector of ["[data-full-invoice-instead]", "[data-close-deferred]"]) {
          const row = el.shadowRoot!.querySelector<
            HTMLElement & { updateComplete: Promise<unknown> }
          >(selector)!;
          await row.updateComplete;
          const button = row.shadowRoot!.querySelector("button")!;
          const label = row.shadowRoot!.querySelector<HTMLElement>('[part="label"]')!;
          const hint = row.shadowRoot!.querySelector<HTMLElement>('[part="hint"]')!;
          expect(getComputedStyle(label).fontFamily, selector).toBe(PHONE_FONT);
          const style = getComputedStyle(button);
          const contentRight =
            button.getBoundingClientRect().right -
            parseFloat(style.borderRightWidth) -
            parseFloat(style.paddingRight);
          const icon = row.querySelector("wt-icon")!.getBoundingClientRect();
          const labelLines = textRects(label);
          const hintLines = textRects(hint);
          expect(labelLines.length, selector).toBeGreaterThan(0);
          const labelLineCount = new Set(labelLines.map((line) => Math.round(line.top))).size;
          if (width === 390) {
            expect(labelLineCount, `${selector} label on one line`).toBe(1);
          }
          if (labelLineCount > 1) {
            const contentWidth =
              button.getBoundingClientRect().width -
              parseFloat(style.borderLeftWidth) -
              parseFloat(style.paddingLeft) -
              parseFloat(style.borderRightWidth) -
              parseFloat(style.paddingRight);
            const cap = contentWidth - icon.width - parseFloat(style.columnGap);
            expect(
              Math.abs(label.getBoundingClientRect().width - cap),
              `${selector} wrapped label fills its cap`,
            ).toBeLessThan(0.5);
          }
          const firstLine = labelLines[0]!;
          expect(
            Math.abs((icon.top + icon.bottom) / 2 - (firstLine.top + firstLine.bottom) / 2),
            `${selector} icon level with the label's first line`,
          ).toBeLessThan(firstLine.height / 4);
          expect(hintLines, `${selector} hint on one line`).toHaveLength(1);
          const hintLine = hintLines[0]!;
          expect(
            Math.abs(hintLine.right - contentRight),
            `${selector} hint at the right end`,
          ).toBeLessThan(1);
          for (const line of [...labelLines, hintLine]) {
            expect(line.right, `${selector} inside the row`).toBeLessThanOrEqual(
              contentRight + 0.5,
            );
          }
          const labelBottom = Math.max(...labelLines.map((line) => line.bottom));
          const hintMiddle = (hintLine.top + hintLine.bottom) / 2;
          const besideLabel = labelLines.some(
            (line) => hintMiddle > line.top && hintMiddle < line.bottom,
          );
          if (!besideLabel) {
            expect(hintLine.top, `${selector} hint under the label`).toBeGreaterThanOrEqual(
              labelBottom - 0.5,
            );
          }
        }
      } finally {
        document.fonts.delete(face);
        await resetPage();
      }
    },
  );

  it("leaves Full invoice instead and Close as deferred payment disabled and doing nothing while busy", async () => {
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
  const control = input(el, "cash-received");
  await control.updateComplete;
  const native = control.shadowRoot!.querySelector("input")!;
  expect(native.value).toBe("30,00");
  for (const bad of ["40,123", "1,234.56", "1.234,56", "1 234,56"]) {
    await type(el, "cash-received", bad);
    await click(el, "[data-collect]");
    expect(paid).toEqual([]);
    expect(control.error).not.toBe("");
  }
  await type(el, "cash-received", "40,80");
  await click(el, "[data-collect]");
  expect(paid).toEqual([
    { workingOrderId: "wo-1", tender: { method: "cash", amount: "40.80" }, invoiced: true },
  ]);
});

for (const locale of ["en", "es"]) {
  it(`draws the euro sign inside the cash box on the side ${locale} writes it`, async () => {
    setLocale(locale);
    const el = await mount();
    const paid: unknown[] = [];
    el.addEventListener("find-bill-pay", (event) => paid.push((event as CustomEvent).detail));
    const control = input(el, "cash-received");
    await control.updateComplete;
    const box = control.shadowRoot!;
    expect(box.querySelector('[part="currency"]')?.textContent?.trim()).toBe("€");
    expect(
      box.querySelector(".amount-box")!.classList.contains(locale === "es" ? "after" : "before"),
    ).toBe(true);
    expect(box.querySelector('[part="unit"]')).toBeNull();
    await type(el, "cash-received", locale === "es" ? "40,50" : "40.50");
    await click(el, "[data-collect]");
    expect(paid).toEqual([
      { workingOrderId: "wo-1", tender: { method: "cash", amount: "40.50" }, invoiced: true },
    ]);
  });
}

it("a selected collector has no search, and clean Back closes to the page", async () => {
  const { el } = await mountWidget<TillFindBillDialog>("till-find-bill-dialog", {
    bill: debt,
    ...takesBoth,
  });
  const closed = vi.fn();
  el.addEventListener("find-bill-close", closed);
  expect(el.shadowRoot!.querySelector("[name=bill-search]")).toBeNull();
  expect(input(el, "cash-received").value).toBe("30.00");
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
    Object.assign(el, { unconfirmed: true, error: "sale.unconfirmed" });
    await el.updateComplete;
    const field = input(el, method === "cash" ? "cash-received" : "terminal-reference");
    await field.updateComplete;
    expect(field.shadowRoot!.querySelector<HTMLInputElement>("input")!.disabled).toBe(true);
    expect(el.shadowRoot!.querySelector<HTMLButtonElement>("[slot=cancel]")!.disabled).toBe(true);
    await click(el, method === "cash" ? "[data-card]" : ".methods wt-button");
    expect(input(el, method === "cash" ? "cash-received" : "terminal-reference")).not.toBeNull();
    await click(el, "[data-collect]");
    expect(paid).toEqual([
      {
        workingOrderId: "wo-1",
        invoiced: true,
        tender:
          method === "cash"
            ? { method: "cash", amount: "30.00" }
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
  expect(el.shadowRoot!.querySelector("[name=cash-received]")).toBeNull();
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
    expect(shown(el, "[name=cash-received]")).toBe(false);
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
    expect(input(el, "cash-received").value).toBe("30.00");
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
      expect(shown(el, "[name=cash-received]")).toBe(false);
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

describe("Find a bill: cash received on the till keypad", () => {
  async function pressPad(el: TillFindBillDialog, keys: string) {
    for (const key of keys) {
      el.shadowRoot!.querySelector("till-numeric-pad")!
        .shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!
        .click();
      await el.updateComplete;
    }
  }

  it("types cash under the field on the keypad, the first key replacing the debt, with the device keyboard shut", async () => {
    const el = await mount();
    const paid: unknown[] = [];
    el.addEventListener("find-bill-pay", (event) => paid.push((event as CustomEvent).detail));
    const control = input(el, "cash-received");
    await control.updateComplete;
    expect(control.shadowRoot!.querySelector("input")!.inputMode).toBe("none");
    const pad = el.shadowRoot!.querySelector("till-numeric-pad")!;
    expect(control.compareDocumentPosition(pad)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await pressPad(el, "32.5");
    expect(control.value).toBe("32.5");
    await click(el, "[data-collect]");
    expect(paid).toEqual([
      { workingOrderId: "wo-1", tender: { method: "cash", amount: "32.5" }, invoiced: true },
    ]);
  });

  it("marks cash below the debt as it is typed, with Collect disabled and no payment", async () => {
    const el = await mount();
    const paid: unknown[] = [];
    el.addEventListener("find-bill-pay", (event) => paid.push((event as CustomEvent).detail));
    await pressPad(el, "2.5");
    expect(input(el, "cash-received").error).toBe(
      t("find_bill.cash_short").replace("{amount}", "€30.00"),
    );
    const collect = el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
      "[data-collect]",
    )!;
    expect(collect.disabled).toBe(true);
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(paid).toEqual([]);
  });

  it("collects nothing on a page Enter while the cash is the debt it opened with, untouched", async () => {
    const el = await mount();
    const paid: unknown[] = [];
    el.addEventListener("find-bill-pay", (event) => paid.push((event as CustomEvent).detail));
    expect(input(el, "cash-received").value).toBe("30.00");
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(paid).toEqual([]);
    await click(el, "[data-collect]");
    expect(paid).toEqual([
      { workingOrderId: "wo-1", tender: { method: "cash", amount: "30.00" }, invoiced: true },
    ]);
  });

  it("collects on the keypad's Enter", async () => {
    const el = await mount();
    const paid: unknown[] = [];
    el.addEventListener("find-bill-pay", (event) => paid.push((event as CustomEvent).detail));
    await pressPad(el, "40");
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(paid).toEqual([
      { workingOrderId: "wo-1", tender: { method: "cash", amount: "40" }, invoiced: true },
    ]);
  });
});
