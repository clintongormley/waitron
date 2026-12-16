import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import type { LitElement } from "lit";
import { formatMoney } from "@waitron/shared";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  loadPhoneFont,
  mountWidget,
  PHONE_FONT,
  segmentedButton,
} from "./test-helpers.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import "./bill-pay-dialog.js";
import { pendingCard } from "../../test/bill-pay-fixtures.js";
import { payDishCheckbox, splitAmong } from "../../test/bill-pay-app.js";
import type { TablePayQuoteRequest } from "../state/table-pay-quote.js";
import type { PayLine, PayRequest, TillBillPayDialog } from "./bill-pay-dialog.js";
import type { AllocationPreview, BillBalance, BillPaymentView } from "../api/payments-api.js";
import type { DeviceEquipment, EquipmentItem, RoleEquipment } from "../api/device-session-api.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("es-ES"));

const balance: BillBalance = {
  workingOrderId: "wo-4",
  revision: 0,
  status: "open",
  total: "120.00",
  received: "50.00",
  reserved: "20.00",
  outstanding: "50.00",
  tips: "0.00",
  payments: [],
};

const lines: PayLine[] = [
  { lineNo: 1, lineId: "line-1", name: "Paella", quantity: "1", total: "35.00", unitTotal: null },
  { lineNo: 2, lineId: "line-2", name: "Caña", quantity: "3", total: "9.00", unitTotal: "3.00" },
  { lineNo: 3, lineId: "line-3", name: "Tiramisú", quantity: "1", total: "6.00", unitTotal: null },
];

const pressed = async (el: TillBillPayDialog, selector: string) => {
  el.shadowRoot!.querySelector<HTMLElement>(selector)!.click();
  await el.updateComplete;
};

async function typed(el: TillBillPayDialog, name: string, value: string): Promise<void> {
  const input = el
    .shadowRoot!.querySelector(`:is(wt-input, wt-price-input)[name="${name}"]`)!
    .shadowRoot!.querySelector("input")!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
}

/** Continue, answered with `preview` as the app answers it. */
async function previewed(el: TillBillPayDialog, preview: AllocationPreview): Promise<void> {
  let asked: PayRequest | undefined;
  el.addEventListener("bill-pay-preview", (event) => {
    asked = (event as CustomEvent<PayRequest>).detail;
  });
  await pressed(el, "[data-pay-continue]");
  el.asked = asked!;
  el.preview = preview;
  await el.updateComplete;
}

const lockBackgrounds = new Map<string, string>();
const askBackgrounds = new Map<string, string>();
const handheldBackgrounds = new Map<string, string>();
const nextBackgrounds = new Map<string, string>();
const uncertainBackgrounds = new Map<string, string>();
const rowBackgrounds = new Map<string, string>();
const noticeBackgrounds = new Map<string, string>();
const tableBackgrounds = new Map<string, string>();

const READER_2: EquipmentItem = {
  id: "r2",
  name: "Lector 2",
  portable: true,
  available: true,
  busy: false,
  heldBy: null,
  provider: "sumup",
};
const BAR_PRINTER: EquipmentItem = {
  id: "p1",
  name: "Barra",
  portable: false,
  available: true,
  busy: false,
  heldBy: null,
};
const role = (name: RoleEquipment["role"], item: EquipmentItem): RoleEquipment => ({
  role: name,
  selection: "item",
  chosenId: item.id,
  resolved: { id: item.id, name: item.name, available: true, provider: item.provider },
  chosen: item,
  default: null,
  choices: [item],
});
const equipment: DeviceEquipment = {
  roles: [role("receipt", BAR_PRINTER), role("card_terminal", READER_2)],
};
const shareOf3: AllocationPreview = {
  kind: "allocated",
  applied: "20.80",
  tip: "0.00",
  change: null,
  charged: "20.80",
};

/** A camera filming a plain grey frame, so the scanner shows its video. */
function blankCamera(): () => void {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 480;
  const context = canvas.getContext("2d")!;
  const draw = () => {
    context.fillStyle = "#888";
    context.fillRect(0, 0, 640, 480);
  };
  draw();
  const redraw = setInterval(draw, 50);
  const spy = vi
    .spyOn(navigator.mediaDevices, "getUserMedia")
    .mockResolvedValue(canvas.captureStream(20));
  return () => {
    clearInterval(redraw);
    spy.mockRestore();
  };
}

async function pressQr(el: HTMLElement & { updateComplete: Promise<unknown> }): Promise<void> {
  const row = el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
    "till-pay-equipment",
  )!;
  await row.updateComplete;
  row.shadowRoot!.querySelector<HTMLElement>("[data-pay-qr]")!.click();
  await el.updateComplete;
}

const scanBackgrounds = new Map<string, string>();
const footBackgrounds = new Map<string, string>();

describe.each(["light", "dark"] as const)("till-bill-pay-dialog a11y (%s theme)", (theme) => {
  const mount = (over: Partial<TillBillPayDialog> = {}) =>
    mountWidget<TillBillPayDialog>(
      "till-bill-pay-dialog",
      { balance, lines, way: "items", ...over },
      theme,
    );

  for (const locale of ["en", "es"]) {
    for (const [width, height] of [
      [390, 844],
      [844, 390],
      [1024, 1280],
      [1280, 800],
    ] as const) {
      it(`stacks Quiet Pay with Whole bill first in ${locale} at ${width}×${height}`, async () => {
        setLocale(locale);
        await page.viewport(width, height);
        try {
          const { el, host } = await mount({
            quiet: true,
            way: "whole",
            balance: {
              ...balance,
              total: "873.20",
              received: "0.00",
              reserved: "0.00",
              outstanding: "873.20",
            },
            tableName: "4",
            billName: locale === "en" ? "Bill 1" : "Cuenta 1",
            handheld: width <= 844,
            equipment,
            takesReaderCard: true,
            takesCash: true,
            takesManualCard: true,
            cardReader: "stripe_terminal",
          });
          const choices = [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-quiet-pay-way]")];
          expect(choices).toHaveLength(4);
          expect(choices[0]!.dataset.quietPayWay).toBe("whole");
          expect(
            choices[0]!.shadowRoot!.querySelector("button")!.getAttribute("aria-pressed"),
          ).toBe("true");
          for (const choice of choices) {
            const hint = choice.shadowRoot!.querySelector('[part="hint"]')!.getBoundingClientRect();
            expect(choice.getBoundingClientRect().right - hint.right).toBeLessThan(32);
          }
          const boxes = choices.map((choice) => choice.getBoundingClientRect());
          const column = choices[0]!.parentElement!.getBoundingClientRect();
          expect(boxes.map((box) => box.width)).toEqual(boxes.map(() => column.width));
          expect(column.right).toBeLessThanOrEqual(width);
          for (const [index, box] of boxes.slice(1).entries()) {
            expect(box.top).toBeGreaterThanOrEqual(boxes[index]!.bottom);
          }
          await pressed(el, "[data-quiet-pay-tip]");
          const tipField = el.shadowRoot!.querySelector('wt-price-input[name="cardTip"]')!;
          const remove = el.shadowRoot!.querySelector("[data-clear-card-tip]")!;
          expect(remove.shadowRoot!.querySelector("button")!.disabled).toBe(true);
          const tipFieldTop = tipField.getBoundingClientRect().top;
          await typed(el, "cardTip", locale === "en" ? "87.32" : "87,32");
          expect(tipField.getBoundingClientRect().top).toBe(tipFieldTop);
          await pressed(el, "[data-quiet-pay-tip]");
          const root = el.shadowRoot!;
          const breakdown = root.querySelector("[data-quiet-pay-breakdown]")!;
          const summary = breakdown.querySelector("span")!.getBoundingClientRect();
          const actions = [...breakdown.querySelectorAll("wt-button")];
          const label = locale === "en" ? "Remove tip" : "Quitar propina";
          expect(actions.map((action) => action.textContent?.trim())).toEqual([label]);
          const removeTip = actions[0]!;
          const removeBox = removeTip.getBoundingClientRect();
          expect(removeBox.top).toBeLessThan(summary.bottom);
          expect(removeBox.right).toBeLessThanOrEqual(breakdown.getBoundingClientRect().right);
          const icons = [
            root
              .querySelector("till-device-sheet")!
              .shadowRoot!.querySelector("wt-row-actions")!
              .shadowRoot!.querySelector('[part="trigger"] wt-icon')!,
            choices[0]!.shadowRoot!.querySelector("[part=check] wt-icon")!,
            root.querySelector("[data-quiet-pay-card]")!.shadowRoot!.querySelector("wt-icon") ??
              root.querySelector("[data-quiet-pay-card] wt-icon")!,
          ];
          expect(icons.map((icon) => icon.getBoundingClientRect().width)).toEqual([20, 20, 22]);
          if (width === 390) {
            const tipText = document.createRange();
            tipText.selectNodeContents(breakdown.querySelector("span")!);
            const tileTop = choices[0]!.getBoundingClientRect().top;
            expect.soft(tileTop - tipText.getBoundingClientRect().bottom).toBeLessThanOrEqual(15);
            const target = removeTip.shadowRoot!.querySelector("button")!.getBoundingClientRect();
            expect.soft(target.height).toBeGreaterThanOrEqual(24);
            expect.soft(target.bottom).toBeLessThan(tileTop);

            const check = icons[1]!.shadowRoot!.querySelector("path")!;
            expect.soft(check.isPointInFill(new DOMPoint(10, 6.6))).toBe(true);
            expect.soft(check.isPointInFill(new DOMPoint(10, 8.7))).toBe(true);

            const chevron = root.querySelector("wt-top-bar")!.shadowRoot!.querySelector("wt-icon")!;
            const arrow = chevron.shadowRoot!.querySelector("path")!.getBBox();
            const scale = chevron.getBoundingClientRect().width / 16;
            expect.soft(arrow.width * scale).toBeGreaterThanOrEqual(8);
            expect.soft(arrow.height * scale).toBeGreaterThanOrEqual(13.5);
          }
          await expectNoA11yViolations(host);
          await page.screenshot({
            path: `__screenshots__/quiet-pay-q1-${locale}-${theme}-${width}x${height}.png`,
          });
          if (width === 390) {
            const lineButton = removeTip.shadowRoot!.querySelector("button")!;
            expect(lineButton.hasAttribute("aria-expanded")).toBe(false);
            const remove = page.getByRole("button", { name: label, exact: true });
            await remove.click({ timeout: 2000 });
            await el.updateComplete;
            expect(root.activeElement).toBe(removeTip);
            expect(lineButton.getAttribute("aria-expanded")).toBe("false");
            await pressed(el, "[data-quiet-pay-tip]");
            expect(lineButton.getAttribute("aria-expanded")).toBe("true");
            expect(
              root.querySelector("[data-clear-card-tip]")!.getBoundingClientRect().height,
            ).toBeGreaterThanOrEqual(24);
            await expectNoA11yViolations(host);
          }
          if (height === 390) {
            const body = root
              .querySelector("wt-full-screen-panel")!
              .shadowRoot!.querySelector<HTMLElement>("[part=body]")!;
            expect(choices[0]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
              body.getBoundingClientRect().bottom,
            );
            choices.at(-1)!.scrollIntoView({ block: "end" });
            expect(choices.at(-1)!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
              body.getBoundingClientRect().bottom,
            );
            await page.screenshot({
              path: `__screenshots__/quiet-pay-ways-${locale}-${theme}-${width}x${height}.png`,
            });
          }
        } finally {
          setLocale("es-ES");
          await page.viewport(1280, 900);
        }
      });
    }
  }

  for (const locale of ["en", "es"]) {
    for (const width of [390, 1280]) {
      it(`has no violations asking for the payer's own receipt, then answered, then Full invoice chosen with the payer's line, in ${locale} at ${width}px`, async () => {
        setLocale(locale);
        await page.viewport(width, 900);
        try {
          const customer = {
            name: "Example Trading SL",
            delivery: { by: "print" as const, printer: "Office" },
            receiptAllowed: true,
          };
          const { el, host } = await mount({
            way: "contribution",
            ownReceiptOffered: true,
            invoiceChoiceOffered: true,
            savedInvoice: customer,
            ownInvoice: { line: customer },
            asked: {
              choice: { kind: "contribution", amount: "20.00" },
              pay: { method: "cash", tendered: "20.00" },
            },
            preview: {
              kind: "allocated",
              applied: "20.00",
              tip: "0.00",
              change: "0.00",
              charged: null,
            },
          });
          if (!el.shadowRoot!.querySelector("[data-pay-own-receipt]"))
            throw new Error("no own-receipt question");
          await expectNoA11yViolations(host);
          await page.screenshot({
            path: `__screenshots__/own-receipt-${locale}-${theme}-${width}.png`,
          });
          segmentedButton(
            el.shadowRoot!,
            "[data-pay-own-receipt] wt-segmented-control",
            "separate",
          )!.click();
          await el.updateComplete;
          const line = el.shadowRoot!.querySelector("[data-pay-own-invoice] till-pay-invoice-line");
          if (!line?.shadowRoot?.querySelector("[data-receipt-instead]"))
            throw new Error("no payer's invoice line");
          await expectNoA11yViolations(host);
          await page.screenshot({
            path: `__screenshots__/own-receipt-yes-${locale}-${theme}-${width}.png`,
          });
          el.ownInvoice = {
            line: {
              name: "Acme SL",
              delivery: { by: "email", address: "acme@example.com" },
              receiptAllowed: true,
            },
            invoice: {
              invoiceType: "F1",
              recipient: {
                taxId: "12345678Z",
                legalName: "Acme SL",
                address: "2 Main Street, 08001 Barcelona, Barcelona",
                countryCode: "ES",
              },
              delivery: { medium: "email", recipient: "acme@example.com" },
            },
          };
          await el.updateComplete;
          const chosen = el.shadowRoot!.querySelector(
            "[data-pay-own-invoice] till-pay-invoice-line",
          );
          await (chosen as LitElement | null)?.updateComplete;
          if (!chosen?.shadowRoot?.textContent?.includes("acme@example.com"))
            throw new Error("the payer's line does not show the chosen full invoice");
          await expectNoA11yViolations(host);
          await page.screenshot({
            path: `__screenshots__/own-receipt-full-${locale}-${theme}-${width}.png`,
          });
        } finally {
          setLocale("es-ES");
          await page.viewport(1280, 900);
        }
      });

      it(`has no violations on An amount's keypad, then on Pay after Separate receipt with the payer's line in place of the bill's, in ${locale} at ${width}px`, async () => {
        setLocale(locale);
        await page.viewport(width, 900);
        try {
          const customer = {
            name: "Example Trading SL",
            delivery: { by: "print" as const, printer: "Office" },
            receiptAllowed: true,
          };
          const { el, host } = await mount({
            quiet: true,
            way: "whole",
            tableName: "Table 4",
            cardReader: "simulator",
            ownReceiptOffered: true,
            invoiceChoiceOffered: true,
            invoice: customer,
            savedInvoice: customer,
            ownInvoice: { line: customer },
          });
          const quoted = { kind: "allocated" as const, applied: "20.00", tip: "0.00" };
          el.addEventListener("bill-pay-quote", (event) => {
            el.checkedQuote = {
              request: (event as CustomEvent<TablePayQuoteRequest>).detail,
              preview: { ...quoted, change: null, charged: "20.00" },
              cash: { ...quoted, change: "0.00", charged: null },
              refusal: null,
              revisions: {},
            };
          });
          el.quoteContext = "table bill";
          await pressed(el, '[data-quiet-pay-way="contribution"]');
          await typed(el, "amount", "20.00");
          const receipt = el.shadowRoot!.querySelector<
            HTMLElementTagNameMap["wt-segmented-control"]
          >("[data-amount-receipt] wt-segmented-control")!;
          await receipt.updateComplete;
          expect(receipt.value).toBe("part");
          await expectNoA11yViolations(host);
          receipt.shadowRoot!.querySelector<HTMLElement>('button[value="part"]')!.focus();
          await userEvent.keyboard("{ArrowRight}");
          await el.updateComplete;
          expect(receipt.value).toBe("separate");
          await expectNoA11yViolations(host);
          await pressed(el, "[data-amount-continue]");
          const own = () =>
            el.shadowRoot!.querySelector<LitElement>(
              "[data-pay-own-invoice] till-pay-invoice-line",
            );
          await expect.poll(own).not.toBeNull();
          await own()!.updateComplete;
          expect(el.shadowRoot!.querySelectorAll("till-pay-invoice-line")).toHaveLength(1);
          expect(own()!.shadowRoot!.querySelector("[data-receipt-instead]")).not.toBeNull();
          await expectNoA11yViolations(host);
          await page.screenshot({
            path: `__screenshots__/own-receipt-switched-${locale}-${theme}-${width}.png`,
          });
        } finally {
          setLocale("es-ES");
          await page.viewport(1280, 900);
        }
      });
    }
  }

  it("lets a keyboard user choose a separate receipt before choosing a payment", async () => {
    const { el, host } = await mount({
      quiet: true,
      way: "contribution",
      amount: "20.00",
      ownReceiptOffered: true,
      takesCash: true,
      cardReader: "simulator",
    });
    const charge = () =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-quiet-pay-card]");
    el.addEventListener("bill-pay-quote", (event) => {
      const request = (event as CustomEvent<TablePayQuoteRequest>).detail;
      el.checkedQuote = {
        request,
        preview: shareOf3,
        cash: shareOf3,
        refusal: null,
        revisions: {},
      };
    });
    const confirmed = vi.fn();
    el.addEventListener("bill-pay-confirm", confirmed);
    const receiptAnswer = () =>
      segmentedButton(el.shadowRoot!, "[data-pay-own-receipt] wt-segmented-control", "separate");
    expect(receiptAnswer()).toBeNull();
    el.quoteContext = "table bill";
    await expect.poll(receiptAnswer).not.toBeNull();
    expect(charge()?.disabled).toBe(false);
    await expectNoA11yViolations(host);

    receiptAnswer()!.focus();
    await userEvent.keyboard(" ");
    expect(receiptAnswer()!.getAttribute("aria-checked")).toBe("true");
    expect(confirmed).not.toHaveBeenCalled();
    expect(charge()?.disabled).toBe(false);
    await expectNoA11yViolations(host);
  });

  it("has no violations choosing items, with the units of a line", async () => {
    const { el, host } = await mount();
    payDishCheckbox(el, 2).click();
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  it("has no violations offering Defer payment, and with it switched off", async () => {
    const { el, host } = await mount({ way: "whole", deferredOffered: { state: "offered" } });
    await expectNoA11yViolations(host);
    el.deferredOffered = { state: "off", reason: "deferred_close.payment_unconfirmed" };
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-pay-deferred-reason]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("has no violations on a device that does not take cash", async () => {
    const { host } = await mount({ way: "contribution", takesCash: false });
    await expectNoA11yViolations(host);
  });

  it("has no violations on the Cash screen: nothing chosen, a tile with its change, typed, short", async () => {
    const { el, host } = await mount({
      quiet: true,
      way: "whole",
      cardReader: "simulator",
      quoteContext: "table bill",
    });
    const reads: TablePayQuoteRequest[] = [];
    el.addEventListener("bill-pay-quote", (event) =>
      reads.push((event as CustomEvent<TablePayQuoteRequest>).detail),
    );
    const answer = async (over: Partial<NonNullable<TillBillPayDialog["checkedQuote"]>>) => {
      el.checkedQuote = {
        request: reads.at(-1)!,
        preview: null,
        cash: null,
        refusal: null,
        revisions: {},
        ...over,
      };
      await el.updateComplete;
    };
    const cashGiven = (change: string): AllocationPreview => ({
      kind: "allocated",
      applied: "20.80",
      tip: "0.00",
      change,
      charged: null,
    });
    const keys = async (...pressedKeys: string[]) => {
      const pad = el.shadowRoot!.querySelector("till-numeric-pad")!.shadowRoot!;
      for (const key of pressedKeys) {
        pad.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
        await el.updateComplete;
      }
    };
    await expect.poll(() => reads.length).toBeGreaterThan(0);
    await answer({ preview: shareOf3, cash: shareOf3 });
    await pressed(el, "[data-quiet-pay-cash]");
    expect(el.shadowRoot!.querySelector("[data-cash-pay]")).not.toBeNull();
    await expectNoA11yViolations(host);

    el.shadowRoot!.querySelectorAll<HTMLElement>("[data-cash-tile]")[3]!.click();
    await expect.poll(() => reads.at(-1)?.asked.pay.method).toBe("cash");
    await answer({ preview: cashGiven("19.20") });
    expect(
      [
        ...el.shadowRoot!.querySelectorAll<HTMLElement & { selected: boolean }>("[data-cash-tile]"),
      ].map((tile) => tile.selected),
    ).toEqual([false, false, false, true]);
    await expectNoA11yViolations(host);

    await keys("1", "0", "0");
    await expect.poll(() => reads.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "100" });
    await answer({ preview: cashGiven("79.20") });
    await expectNoA11yViolations(host);

    await keys("backspace", "backspace", "backspace", "2", "0");
    await expect.poll(() => reads.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "20" });
    await answer({
      cash: shareOf3,
      refusal: { code: "management.request_invalid", field: "tendered" },
    });
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
        'wt-price-input[name="tendered"]',
      )?.error,
    ).toBe(t("bill_pay.tendered_short"));
    await expectNoA11yViolations(host);
  });

  it("announces short cash politely on the Cash screen, typed or from a tile, with no message above the foot", async () => {
    const { el, host } = await mount({
      quiet: true,
      way: "whole",
      cardReader: "simulator",
      quoteContext: "table bill",
    });
    const reads: TablePayQuoteRequest[] = [];
    el.addEventListener("bill-pay-quote", (event) =>
      reads.push((event as CustomEvent<TablePayQuoteRequest>).detail),
    );
    const answer = async (over: Partial<NonNullable<TillBillPayDialog["checkedQuote"]>>) => {
      el.checkedQuote = {
        request: reads.at(-1)!,
        preview: null,
        cash: null,
        refusal: null,
        revisions: {},
        ...over,
      };
      await el.updateComplete;
    };
    const short = { code: "management.request_invalid", field: "tendered" } as const;
    await expect.poll(() => reads.length).toBeGreaterThan(0);
    await answer({ preview: shareOf3, cash: shareOf3 });
    await pressed(el, "[data-quiet-pay-cash]");
    const status = el.shadowRoot!.querySelector("[data-cash-pay] [data-cash-status]")!;
    expect(status.getAttribute("role")).toBe("status");
    expect(status.textContent!.trim()).toBe("");
    expect(status.getBoundingClientRect().width).toBeLessThanOrEqual(1);

    const pad = el.shadowRoot!.querySelector("till-numeric-pad")!.shadowRoot!;
    for (const key of ["2", "0"]) {
      pad.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
      await el.updateComplete;
    }
    await expect.poll(() => reads.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "20" });
    await answer({ cash: shareOf3, refusal: short });
    expect(el.shadowRoot!.querySelector("[data-cash-pay] [data-cash-status]")).toBe(status);
    expect(status.textContent!.trim()).toBe(t("bill_pay.tendered_short"));
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>(
        "[data-cash-pay] wt-form-actions",
      )!.error,
    ).toBe("");
    await expectNoA11yViolations(host);

    el.shadowRoot!.querySelectorAll<HTMLElement>("[data-cash-tile]")[0]!.click();
    await expect.poll(() => reads.at(-1)?.asked.pay).toEqual({ method: "cash", tendered: "20.80" });
    await answer({ cash: shareOf3, refusal: short });
    const tileError = el.shadowRoot!.querySelector("#cash-error")!;
    expect(tileError.textContent!.trim()).toBe(t("bill_pay.tendered_short"));
    expect.soft(getComputedStyle(tileError).marginBlockStart).toBe("4px");
    expect(status.textContent!.trim()).toBe(t("bill_pay.tendered_short"));
    await expectNoA11yViolations(host);

    el.shadowRoot!.querySelectorAll<HTMLElement>("[data-cash-tile]")[3]!.click();
    await expect
      .poll(() => reads.at(-1)?.asked.pay)
      .not.toEqual({ method: "cash", tendered: "20.80" });
    await answer({ preview: { ...shareOf3, change: "10.00" } });
    expect(status.textContent!.trim()).toBe("");
  });

  it("has no violations with every field marked after an empty submission", async () => {
    const { el, host } = await mount();
    await pressed(el, "[data-pay-continue]");
    await expectNoA11yViolations(host);
  });

  it("has no violations contributing by card, with a refusal above the action", async () => {
    const { el, host } = await mount({
      way: "contribution",
      refusal: { code: "bill.nothing_outstanding" },
    });
    await pressed(el, 'input[name="method"][value="card"]');
    await expectNoA11yViolations(host);
  });

  it("has no violations splitting equally, while the balance is read", async () => {
    const { host } = await mount({ way: "share", balance: null });
    await expectNoA11yViolations(host);
  });

  it("has no violations when every item is paid and a payment was just taken", async () => {
    const { host } = await mount({
      lines: [lines[2]!],
      taken: { change: "10.00" },
    });
    await expectNoA11yViolations(host);
  });

  it("has no violations confirming a card whose amounts changed", async () => {
    const { el, host } = await mount({ way: "contribution" });
    await typed(el, "amount", "40");
    await pressed(el, 'input[name="method"][value="card"]');
    await previewed(el, {
      kind: "allocated",
      applied: "40.00",
      tip: "10.00",
      change: null,
      charged: "50.00",
    });
    el.refusal = { code: "bill.allocation_changed" };
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  it("has no violations when a venue without tips refuses a card contribution larger than is left", async () => {
    const { el, host } = await mount({ way: "contribution", tipsEnabled: false });
    await typed(el, "amount", "50");
    await pressed(el, 'input[name="method"][value="card"]');
    el.refusal = { code: "bill.tip_not_allowed", chargeable: "30.00" };
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  it("has no violations choosing the practice simulator's result", async () => {
    const { el, host } = await mount({ way: "contribution", cardReader: "simulator" });
    await typed(el, "amount", "40");
    await pressed(el, 'input[name="method"][value="card"]');
    await previewed(el, {
      kind: "allocated",
      applied: "40.00",
      tip: "0.00",
      change: null,
      charged: "40.00",
    });
    await pressed(el, "[data-pay-confirm]");
    expect(el.shadowRoot!.querySelector("[data-demo-reader-captured]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("has no violations while the card reader is asked, then when it declines", async () => {
    const { el, host } = await mount({ way: "contribution", cardReader: "stripe_terminal" });
    await typed(el, "amount", "40");
    await pressed(el, 'input[name="method"][value="card"]');
    await previewed(el, {
      kind: "allocated",
      applied: "40.00",
      tip: "0.00",
      change: null,
      charged: "40.00",
    });
    el.busy = true;
    await el.updateComplete;
    await expectNoA11yViolations(host);
    el.busy = false;
    el.refusal = { code: "declined" };
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  it("has no violations when a card is still in progress at the reader", async () => {
    const { host } = await mount({
      taken: { change: null, pending: "40.00" },
      balance: { ...balance, reserved: "40.00" },
    });
    await expectNoA11yViolations(host);
  });

  /** A cash confirmation for the paella that got no answer, locked as A773-1's app locks it. */
  async function lockedConfirmation() {
    const mounted = await mount();
    payDishCheckbox(mounted.el, 1).click();
    await mounted.el.updateComplete;
    await typed(mounted.el, "tendered", "40");
    await previewed(mounted.el, {
      kind: "allocated",
      applied: "35.00",
      tip: "0.00",
      change: "5.00",
      charged: null,
    });
    mounted.el.confirmationLocked = true;
    mounted.el.refusal = { code: "network" };
    await mounted.el.updateComplete;
    if (!mounted.el.shadowRoot!.querySelector("[data-pay-unanswered]"))
      throw new Error("not locked");
    return mounted;
  }

  it("has no violations on a locked confirmation, and on one still waiting for the server", async () => {
    const { el, host } = await lockedConfirmation();
    await expectNoA11yViolations(host);
    el.refusal = { code: "sending" };
    el.busy = true;
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  it.each([390, 1280])("looks right on a locked confirmation at %i px", async (width) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 900);
    try {
      expect(window.innerWidth).toBe(width);
      const { el } = await lockedConfirmation();
      const panel = el
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("dialog")!;
      const background = getComputedStyle(panel).backgroundColor;
      lockBackgrounds.set(`${theme}-${width}`, background);
      if (theme === "dark") {
        const light = lockBackgrounds.get(`light-${width}`);
        expect(light, "run the light case first").toBeDefined();
        expect(background).not.toBe(light);
      }
      const shot = `__screenshots__/look/a796-locked-confirmation-${theme}-${width}`;
      await page.screenshot({
        element: panel,
        path: `__screenshots__/look/a796-locked-confirmation-${theme}-${width}.png`,
      });
      const box = panel.getBoundingClientRect();
      await commands.writeFile(
        `src/widgets/${shot}.json`,
        JSON.stringify({ innerWidth: window.innerWidth, panelWidth: box.width, background }),
      );
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });

  /** A card contribution on a bill whose balance holds a card in progress, asked about. */
  async function askingSecondCard() {
    const mounted = await mount({
      way: "contribution",
      cardReader: "stripe_terminal",
      balance: { ...balance, payments: [pendingCard] },
    });
    await typed(mounted.el, "amount", "40");
    await pressed(mounted.el, 'input[name="method"][value="card"]');
    await pressed(mounted.el, "[data-pay-continue]");
    if (!mounted.el.shadowRoot!.querySelector("[data-pay-card-ask]"))
      throw new Error("no question");
    return mounted;
  }

  it.each([
    ["the quiet window", { quiet: true }, "[data-quiet-pay-cash]"],
    ["the form", {}, 'input[name="method"][value="cash"]'],
  ])(
    "has no violations in %s while a reader card has no answer, and after a tap on greyed Cash",
    async (_, shown, cash) => {
      const { el, host } = await mount({
        way: "whole",
        cardReader: "stripe_terminal",
        takesManualCard: true,
        readerUnanswered: true,
        refusal: { code: "declined" },
        ...shown,
      });
      await expectNoA11yViolations(host);
      await pressed(el, cash);
      expect(
        el.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!.error,
      ).toContain(t("deferred_close.payment_unconfirmed"));
      await expectNoA11yViolations(host);
    },
  );

  it("has no violations asking before a second card while another has no answer, which greys Cash", async () => {
    const { el, host } = await askingSecondCard();
    el.readerUnanswered = true;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector('input[name="method"][value="cash"]')!.ariaDisabled).toBe(
      "true",
    );
    await expectNoA11yViolations(host);
  });

  it("has no violations asking before a second card while one is in progress", async () => {
    const { host } = await askingSecondCard();
    await expectNoA11yViolations(host);
  });

  it.each([390, 1280])("looks right asking before a second card at %i px", async (width) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 900);
    try {
      expect(window.innerWidth).toBe(width);
      const { el } = await askingSecondCard();
      const panel = el
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("dialog")!;
      const background = getComputedStyle(panel).backgroundColor;
      askBackgrounds.set(`${theme}-${width}`, background);
      if (theme === "dark") {
        const light = askBackgrounds.get(`light-${width}`);
        expect(light, "run the light case first").toBeDefined();
        expect(background).not.toBe(light);
      }
      const question = el.shadowRoot!.querySelector<HTMLElement>("[data-pay-card-ask]")!;
      question.scrollIntoView({ block: "center" });
      const shot = `__screenshots__/look/a796-second-card-${theme}-${width}`;
      await page.screenshot({
        element: panel,
        path: `__screenshots__/look/a796-second-card-${theme}-${width}.png`,
      });
      const box = panel.getBoundingClientRect();
      const asked = question.getBoundingClientRect();
      await commands.writeFile(
        `src/widgets/${shot}.json`,
        JSON.stringify({
          innerWidth: window.innerWidth,
          panelWidth: box.width,
          questionLeft: asked.left - box.left,
          questionRight: box.right - asked.right,
          background,
        }),
      );
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });

  const handheld = () =>
    mount({
      handheld: true,
      way: undefined,
      tableName: "Table 4",
      cardReader: "stripe_terminal",
      takesReaderCard: true,
      takesCash: true,
      takesManualCard: true,
    });

  it("has no violations on a handheld, the form", async () => {
    const { host } = await handheld();
    await expectNoA11yViolations(host);
  });

  it("has no violations on a handheld whose profile takes no payments", async () => {
    const { host } = await mount({
      handheld: true,
      way: undefined,
      cardReader: "none",
      takesCash: false,
    });
    await expectNoA11yViolations(host);
  });

  it.each([390, 1280])("looks right on a handheld, the form, at %i px", async (width) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 900);
    try {
      expect(window.innerWidth).toBe(width);
      const { el } = await handheld();
      const panel = el
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("dialog")!;
      const background = getComputedStyle(panel).backgroundColor;
      handheldBackgrounds.set(`${theme}-${width}`, background);
      if (theme === "dark") {
        const light = handheldBackgrounds.get(`light-${width}`);
        expect(light, "run the light case first").toBeDefined();
        expect(background).not.toBe(light);
      }
      const shot = `__screenshots__/look/a796-handheld-form-${theme}-${width}`;
      await page.screenshot({
        element: panel,
        path: `__screenshots__/look/a796-handheld-form-${theme}-${width}.png`,
      });
      const box = panel.getBoundingClientRect();
      const methods = el.shadowRoot!.querySelector<HTMLElement>("[data-pay-method]")!;
      const shown = methods.getBoundingClientRect();
      await commands.writeFile(
        `src/widgets/${shot}.json`,
        JSON.stringify({
          innerWidth: window.innerWidth,
          panelWidth: box.width,
          methodsLeft: shown.left - box.left,
          methodsRight: box.right - shown.right,
          background,
        }),
      );
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });

  /** The first of three shares taken by card on Lector 2, as picture 8 left draws it. */
  async function nextGuest() {
    const mounted = await mount({
      handheld: true,
      way: "share",
      tableName: "Table 4",
      cardReader: "stripe_terminal",
      takesReaderCard: true,
      takesCash: true,
      takesManualCard: true,
      equipment,
      balance: {
        ...balance,
        total: "62.40",
        received: "0.00",
        reserved: "0.00",
        outstanding: "62.40",
      },
    });
    const { el } = mounted;
    await splitAmong(el, 3);
    await pressed(el, 'input[name="method"][value="card"]');
    await previewed(el, shareOf3);
    await pressed(el, "[data-pay-confirm]");
    el.busy = true;
    await el.updateComplete;
    el.busy = false;
    el.asked = null;
    el.preview = null;
    el.balance = {
      ...balance,
      total: "62.40",
      received: "20.80",
      reserved: "0.00",
      outstanding: "41.60",
      payments: [
        { ...pendingCard, kind: "share", shareOf: 3, applied: "20.80", state: "received" },
      ],
    };
    el.taken = { change: null, reader: "Lector 2", charged: "20.80" };
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-pay-next]")).not.toBeNull();
    return mounted;
  }

  it("has no violations on a handheld offering the next guest", async () => {
    const { host } = await nextGuest();
    await expectNoA11yViolations(host);
  });

  it.each([390, 1280])(
    "looks right on a handheld offering the next guest at %i px",
    async (width) => {
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      await page.viewport(width, 900);
      try {
        expect(window.innerWidth).toBe(width);
        const { el } = await nextGuest();
        const panel = el
          .shadowRoot!.querySelector("wt-dialog")!
          .shadowRoot!.querySelector<HTMLElement>("dialog")!;
        const background = getComputedStyle(panel).backgroundColor;
        nextBackgrounds.set(`${theme}-${width}`, background);
        if (theme === "dark") {
          const light = nextBackgrounds.get(`light-${width}`);
          expect(light, "run the light case first").toBeDefined();
          expect(background).not.toBe(light);
        }
        const shot = `__screenshots__/look/a796-next-guest-${theme}-${width}`;
        await page.screenshot({
          element: panel,
          path: `__screenshots__/look/a796-next-guest-${theme}-${width}.png`,
        });
        const box = panel.getBoundingClientRect();
        const next = el.shadowRoot!.querySelector<HTMLElement>("[data-pay-next]")!;
        const shown = next.getBoundingClientRect();
        await commands.writeFile(
          `src/widgets/${shot}.json`,
          JSON.stringify({
            innerWidth: window.innerWidth,
            panelWidth: box.width,
            nextLeft: shown.left - box.left,
            nextRight: box.right - shown.right,
            background,
          }),
        );
      } finally {
        await page.viewport(viewport.width, viewport.height);
      }
    },
  );

  /** A table's Pay on a phone split three ways: Guest 1 paid by card, Guest 2's card still at the
   * reader, and Next pressed on Guest 2's at-the-reader screen for Guest 3. `font` is set before Guest 3's row is scrolled
   * to, as a phone draws in its own font from the start: the screen scrolls only when the paying
   * guest changes. */
  async function sharePayMidSplit(font?: string) {
    const total = "62.40";
    const mounted = await mount({
      quiet: true,
      handheld: true,
      way: "whole",
      billName: "Bill 1",
      tableName: "4",
      cardReader: "stripe_terminal",
      takesReaderCard: true,
      takesCash: true,
      takesManualCard: true,
      equipment,
      receiptGuests: 3,
      balance: { ...balance, total, received: "0.00", reserved: "0.00", outstanding: total },
    });
    const { el } = mounted;
    if (font) mounted.host.style.setProperty("--wt-font-family", font);
    const quotes: TablePayQuoteRequest[] = [];
    el.addEventListener("bill-pay-quote", (event) =>
      quotes.push((event as CustomEvent<TablePayQuoteRequest>).detail),
    );
    el.quoteContext = "table bill";
    const paid = (id: string, state: BillPaymentView["state"]): BillPaymentView => ({
      ...pendingCard,
      id,
      submissionId: `sub-${id}`,
      kind: "share",
      shareOf: 3,
      applied: "20.80",
      state,
    });
    const charge = async (taken: TillBillPayDialog["taken"], after: Partial<BillBalance>) => {
      await expect.poll(() => quotes.length).toBeGreaterThan(0);
      el.checkedQuote = {
        request: quotes.at(-1)!,
        preview: shareOf3,
        cash: null,
        refusal: null,
        revisions: {},
      };
      await el.updateComplete;
      await pressed(el, "[data-quiet-pay-card]");
      el.busy = true;
      await el.updateComplete;
      el.busy = false;
      el.balance = { ...balance, total, ...after };
      el.taken = taken;
      await el.updateComplete;
      quotes.length = 0;
      const shown = el.shadowRoot!.querySelector("till-paid-screen")!;
      await shown.updateComplete;
      shown.shadowRoot!.querySelector<HTMLElement>("[data-pay-next]")!.click();
      await el.updateComplete;
    };
    await pressed(el, '[data-quiet-pay-way="share"]');
    await splitAmong(el, 3);
    await charge(
      { change: null, paymentId: "p1", reader: "Lector 2", charged: "20.80" },
      {
        received: "20.80",
        reserved: "0.00",
        outstanding: "41.60",
        payments: [paid("p1", "received")],
      },
    );
    await charge(
      { change: null, paymentId: "p2", pending: "20.80" },
      {
        received: "20.80",
        reserved: "20.80",
        outstanding: "20.80",
        payments: [paid("p1", "received"), paid("p2", "pending")],
      },
    );
    await expect.poll(() => quotes.length).toBeGreaterThan(0);
    el.checkedQuote = {
      request: quotes.at(-1)!,
      preview: shareOf3,
      cash: null,
      refusal: null,
      revisions: {},
    };
    await el.updateComplete;
    const root = el.shadowRoot!;
    expect(
      (root.querySelector("[data-quiet-pay] wt-top-bar") as HTMLElement & { heading: string })
        .heading,
    ).toBe(fill(t("split_equally.guest_of"), { n: "3", m: "3" }));
    expect(
      root
        .querySelector<HTMLElement & { shares: { state: string }[] }>(
          "[data-quiet-pay] wt-share-list",
        )!
        .shares.map(({ state }) => state),
    ).toEqual(["paid", "pending", "current"]);
    return mounted;
  }

  it("has no violations on a handheld's share Pay with one guest paid and one card in progress", async () => {
    const { host } = await sharePayMidSplit();
    await expectNoA11yViolations(host);
  });

  for (const locale of ["en", "es"]) {
    for (const [width, height] of [
      [390, 844],
      [844, 390],
    ] as const) {
      it(`stacks the share's Pay with its list in ${locale} at ${width}×${height}`, async () => {
        setLocale(locale);
        await page.viewport(width, height);
        const face = await loadPhoneFont();
        try {
          const { el, host } = await sharePayMidSplit(PHONE_FONT);
          const root = el.shadowRoot!;
          const box = (selector: string) =>
            root.querySelector(`[data-quiet-pay] ${selector}`)!.getBoundingClientRect();
          const amount = box("wt-amount-block");
          const list = box("wt-share-list");
          const controls = box(".quiet-pay-controls");
          expect(controls.top).toBeGreaterThanOrEqual(list.bottom);
          if (height < width) {
            expect(list.left).toBeGreaterThanOrEqual(amount.right);
            expect(list.top).toBeLessThan(amount.bottom);
            expect(controls.left).toBe(list.left);
            const paying = root
              .querySelector("[data-quiet-pay] wt-share-list")!
              .shadowRoot!.querySelector('li[aria-current="step"]')!;
            await expect
              .poll(() => paying.getBoundingClientRect().bottom)
              .toBeLessThanOrEqual(box(".quiet-pay-footer").top);
            expect(paying.getBoundingClientRect().top).toBeGreaterThanOrEqual(
              box("wt-top-bar").bottom,
            );
          } else {
            expect(list.top).toBeGreaterThanOrEqual(amount.bottom);
            expect(list.width).toBe(controls.width);
          }
          const back = root
            .querySelector("[data-quiet-pay] wt-top-bar")!
            .shadowRoot!.querySelector<HTMLElement>(".back-label")!;
          expect(getComputedStyle(back).fontFamily).toBe(PHONE_FONT);
          expect(face.status).toBe("loaded");
          expect(document.fonts.has(face)).toBe(true);
          expect(back.scrollWidth).toBeLessThanOrEqual(back.clientWidth);
          const words = document.createRange();
          words.selectNodeContents(back);
          expect(new Set([...words.getClientRects()].map(({ top }) => top)).size).toBe(1);
          for (const each of [amount, list, controls])
            expect(each.right).toBeLessThanOrEqual(width);
          await expectNoA11yViolations(host);
          await page.screenshot({
            path: `__screenshots__/share-pay-${locale}-${theme}-${width}x${height}.png`,
          });
        } finally {
          document.fonts.delete(face);
          setLocale("es-ES");
          await page.viewport(1280, 900);
        }
      });
    }
  }

  /** The first of three shares sent to Lector 2 and still at the reader, as picture 7 left
   * draws it. */
  async function uncertainCard() {
    const mounted = await nextGuest();
    const { el } = mounted;
    el.balance = {
      ...balance,
      total: "62.40",
      received: "0.00",
      reserved: "20.80",
      outstanding: "41.60",
      payments: [{ ...pendingCard, kind: "share", shareOf: 3, applied: "20.80" }],
    };
    el.taken = { change: null, pending: "20.80" };
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-pay-uncertain]")).not.toBeNull();
    return mounted;
  }

  it("has no violations on a handheld whose card is still at the reader", async () => {
    const { host } = await uncertainCard();
    await expectNoA11yViolations(host);
  });

  it.each([390, 1280])(
    "looks right on a handheld whose card is still at the reader at %i px",
    async (width) => {
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      await page.viewport(width, 900);
      try {
        expect(window.innerWidth).toBe(width);
        const { el } = await uncertainCard();
        const panel = el
          .shadowRoot!.querySelector("wt-dialog")!
          .shadowRoot!.querySelector<HTMLElement>("dialog")!;
        const background = getComputedStyle(panel).backgroundColor;
        uncertainBackgrounds.set(`${theme}-${width}`, background);
        if (theme === "dark") {
          const light = uncertainBackgrounds.get(`light-${width}`);
          expect(light, "run the light case first").toBeDefined();
          expect(background).not.toBe(light);
        }
        const shot = `__screenshots__/look/a796-uncertain-card-${theme}-${width}`;
        await page.screenshot({
          element: panel,
          path: `__screenshots__/look/a796-uncertain-card-${theme}-${width}.png`,
        });
        const box = panel.getBoundingClientRect();
        const warning = el.shadowRoot!.querySelector<HTMLElement>("[data-pay-uncertain]")!;
        const shown = warning.getBoundingClientRect();
        await commands.writeFile(
          `src/widgets/${shot}.json`,
          JSON.stringify({
            innerWidth: window.innerWidth,
            panelWidth: box.width,
            warningLeft: shown.left - box.left,
            warningRight: box.right - shown.right,
            background,
          }),
        );
      } finally {
        await page.viewport(viewport.width, viewport.height);
      }
    },
  );

  /** The next guest's card taken, and the notice that the earlier card was not charged. */
  async function lateNotice() {
    const mounted = await nextGuest();
    mounted.el.notice = {
      message: t("bill_pay.late_not_charged").replace("{amount}", () =>
        formatMoney("20.80", currentLocale()),
      ),
      tone: "error",
    };
    await mounted.el.updateComplete;
    return mounted;
  }

  it("has no violations refusing a sticker this device cannot use, with Show the list", async () => {
    const { el, host } = await mount({
      quiet: true,
      way: "whole",
      notice: { message: t("equipment.scan_not_available"), tone: "error", toList: true },
    });
    expect(el.shadowRoot!.querySelector("[data-pay-notice] [data-pay-notice-list]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("has no violations on a handheld saying an earlier card was not charged", async () => {
    const { host } = await lateNotice();
    await expectNoA11yViolations(host);
  });

  it("looks right on a handheld saying an earlier card was not charged at 390 px", async () => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(390, 900);
    try {
      expect(window.innerWidth).toBe(390);
      const { el } = await lateNotice();
      const panel = el
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("dialog")!;
      const background = getComputedStyle(panel).backgroundColor;
      noticeBackgrounds.set(`late-${theme}`, background);
      if (theme === "dark") {
        const light = noticeBackgrounds.get("late-light");
        expect(light, "run the light case first").toBeDefined();
        expect(background).not.toBe(light);
      }
      const shot = `__screenshots__/look/a796-late-notice-${theme}-390`;
      await page.screenshot({
        element: panel,
        path: `__screenshots__/look/a796-late-notice-${theme}-390.png`,
      });
      const box = panel.getBoundingClientRect();
      const notice = el.shadowRoot!.querySelector<HTMLElement>("[data-pay-notice]")!;
      const shown = notice.getBoundingClientRect();
      await commands.writeFile(
        `src/widgets/${shot}.json`,
        JSON.stringify({
          innerWidth: window.innerWidth,
          panelWidth: box.width,
          noticeLeft: shown.left - box.left,
          noticeRight: box.right - shown.right,
          background,
        }),
      );
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });

  const withRow = () =>
    mount({
      handheld: true,
      way: "share",
      tableName: "Table 4",
      cardReader: "stripe_terminal",
      takesReaderCard: true,
      takesCash: true,
      takesManualCard: true,
      tipsEnabled: false,
      canScan: true,
      balance: {
        ...balance,
        total: "62.40",
        received: "0.00",
        reserved: "0.00",
        outstanding: "62.40",
      },
      equipment,
    });

  it("has no violations on a handheld confirming a card on the reader the row names", async () => {
    const { host, el } = await withRow();
    await splitAmong(el, 3);
    await previewed(el, shareOf3);
    await expectNoA11yViolations(host);
  });

  it("has no violations on a handheld with the row opened and no reader", async () => {
    const { host, el } = await mount({
      handheld: true,
      way: undefined,
      cardReader: "stripe_terminal",
      takesReaderCard: true,
      takesCash: true,
      equipment: { roles: [role("receipt", BAR_PRINTER)] },
    });
    const row = el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>(
      "till-pay-equipment",
    )!;
    expect(row.open).toBe(true);
    await expectNoA11yViolations(host);
  });

  it.each([
    ["form", 390],
    ["form", 1280],
    ["confirm", 390],
    ["confirm", 1280],
  ] as const)("looks right on a handheld with the row, the %s, at %i px", async (step, width) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 900);
    try {
      expect(window.innerWidth).toBe(width);
      const { el } = await withRow();
      await splitAmong(el, 3);
      if (step === "confirm") await previewed(el, shareOf3);
      const panel = el
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("dialog")!;
      const background = getComputedStyle(panel).backgroundColor;
      rowBackgrounds.set(`${theme}-${step}-${width}`, background);
      if (theme === "dark") {
        const light = rowBackgrounds.get(`light-${step}-${width}`);
        expect(light, "run the light case first").toBeDefined();
        expect(background).not.toBe(light);
      }
      const shot = `__screenshots__/look/a796-row-${step}-${theme}-${width}`;
      await page.screenshot({
        element: panel,
        path: `__screenshots__/look/a796-row-${step}-${theme}-${width}.png`,
      });
      const box = panel.getBoundingClientRect();
      const row = el.shadowRoot!.querySelector<HTMLElement>("till-pay-equipment")!;
      const shown = row.getBoundingClientRect();
      const action = el.shadowRoot!.querySelector<HTMLElement>(
        step === "form" ? "[data-pay-continue]" : "[data-pay-confirm]",
      )!;
      const pressed = action.getBoundingClientRect();
      await commands.writeFile(
        `src/widgets/${shot}.json`,
        JSON.stringify({
          innerWidth: window.innerWidth,
          panelWidth: box.width,
          rowLeft: shown.left - box.left,
          rowRight: box.right - shown.right,
          actionRight: box.right - pressed.right,
          actionText: action.textContent!.replace(/\s+/g, " ").trim(),
          background,
        }),
      );
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });

  it.each([
    ["info", () => t("equipment.picked_up").replace("{item}", "Lector 3")],
    ["error", () => codeMessage("device.equipment_held")],
  ] as const)(
    "has no violations on a handheld confirmation with a tap's %s notice",
    async (tone, message) => {
      const { host, el } = await withRow();
      await splitAmong(el, 3);
      await previewed(el, shareOf3);
      el.notice = { message: message(), tone };
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("[data-pay-notice]")).not.toBeNull();
      await expectNoA11yViolations(host);
    },
  );

  it.each([390, 1280])(
    "looks right on a handheld confirmation with a tap's notice at %i px",
    async (width) => {
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      await page.viewport(width, 900);
      try {
        expect(window.innerWidth).toBe(width);
        const { el } = await withRow();
        await splitAmong(el, 3);
        await previewed(el, shareOf3);
        el.notice = {
          message: t("equipment.picked_up").replace("{item}", "Lector 3"),
          tone: "info",
        };
        await el.updateComplete;
        const panel = el
          .shadowRoot!.querySelector("wt-dialog")!
          .shadowRoot!.querySelector<HTMLElement>("dialog")!;
        const background = getComputedStyle(panel).backgroundColor;
        noticeBackgrounds.set(`${theme}-${width}`, background);
        if (theme === "dark") {
          const light = noticeBackgrounds.get(`light-${width}`);
          expect(light, "run the light case first").toBeDefined();
          expect(background).not.toBe(light);
        }
        const shot = `__screenshots__/look/a796-notice-confirm-${theme}-${width}`;
        await page.screenshot({
          element: panel,
          path: `__screenshots__/look/a796-notice-confirm-${theme}-${width}.png`,
        });
        const box = panel.getBoundingClientRect();
        const line = el.shadowRoot!.querySelector<HTMLElement>("[data-pay-notice]")!;
        const shown = line.getBoundingClientRect();
        const row = el.shadowRoot!.querySelector<HTMLElement>("till-pay-equipment")!;
        await commands.writeFile(
          `src/widgets/${shot}.json`,
          JSON.stringify({
            innerWidth: window.innerWidth,
            panelWidth: box.width,
            noticeWidth: shown.width,
            noticeAboveRow: shown.bottom <= row.getBoundingClientRect().top,
            noticeColor: getComputedStyle(line).color,
            background,
          }),
        );
      } finally {
        await page.viewport(viewport.width, viewport.height);
      }
    },
  );

  /** Take payment pressed on Lector 2 and the card out at the reader; declined, the reader
   * answered. */
  async function atTheTable(state: "waiting" | "declined") {
    const mounted = await withRow();
    const { el } = mounted;
    await splitAmong(el, 3);
    await previewed(el, shareOf3);
    await pressed(el, "[data-pay-confirm]");
    el.busy = true;
    el.readerPaymentInFlight = true;
    await el.updateComplete;
    if (state === "declined") {
      el.busy = false;
      el.refusal = { code: "declined" };
      await el.updateComplete;
    }
    return mounted;
  }

  it.each(["waiting", "declined"] as const)(
    "has no violations with the card at the table, %s",
    async (state) => {
      const { host, el } = await atTheTable(state);
      expect(el.shadowRoot!.querySelector("till-card-waiting") !== null).toBe(state === "waiting");
      await expectNoA11yViolations(host);
    },
  );

  it.each([
    ["waiting", 390],
    ["waiting", 1280],
    ["declined", 390],
    ["declined", 1280],
  ] as const)("looks right with the card at the table, %s, at %i px", async (state, width) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 900);
    try {
      expect(window.innerWidth).toBe(width);
      const { el } = await atTheTable(state);
      const panel = el
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("dialog")!;
      const background = getComputedStyle(panel).backgroundColor;
      tableBackgrounds.set(`${theme}-${state}-${width}`, background);
      if (theme === "dark") {
        const light = tableBackgrounds.get(`light-${state}-${width}`);
        expect(light, "run the light case first").toBeDefined();
        expect(background).not.toBe(light);
      }
      const shot = `__screenshots__/look/a796-card-at-table-${state}-${theme}-${width}`;
      await page.screenshot({
        element: panel,
        path: `__screenshots__/look/a796-card-at-table-${state}-${theme}-${width}.png`,
      });
      const box = panel.getBoundingClientRect();
      const shown = (
        state === "waiting"
          ? el.shadowRoot!.querySelector<HTMLElement>("till-card-waiting")!
          : el.shadowRoot!.querySelector<HTMLElement>("[data-pay-confirm]")!
      ).getBoundingClientRect();
      await commands.writeFile(
        `src/widgets/${shot}.json`,
        JSON.stringify({
          innerWidth: window.innerWidth,
          panelWidth: box.width,
          shownLeft: shown.left - box.left,
          shownRight: box.right - shown.right,
          shownWidth: shown.width,
          background,
        }),
      );
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  });

  it("has no violations scanning a sticker in place of the form", async () => {
    const stop = blankCamera();
    try {
      const { host, el } = await withRow();
      await pressQr(el);
      await expectNoA11yViolations(host);
    } finally {
      stop();
    }
  });

  it.each([390, 1280])("looks right scanning a sticker at %i px", async (width) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 900);
    const stop = blankCamera();
    try {
      expect(window.innerWidth).toBe(width);
      const { el } = await withRow();
      await pressQr(el);
      const scanner = el.shadowRoot!.querySelector<HTMLElement>("till-equipment-scanner")!;
      await expect
        .poll(() => scanner.shadowRoot!.querySelector("video")?.videoWidth ?? 0)
        .toBeGreaterThan(0);
      const panel = el
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("dialog")!;
      const background = getComputedStyle(panel).backgroundColor;
      scanBackgrounds.set(`${theme}-${width}`, background);
      if (theme === "dark") {
        const light = scanBackgrounds.get(`light-${width}`);
        expect(light, "run the light case first").toBeDefined();
        expect(background).not.toBe(light);
      }
      const shot = `__screenshots__/look/a796-scan-bill-${theme}-${width}`;
      await page.screenshot({
        element: panel,
        path: `__screenshots__/look/a796-scan-bill-${theme}-${width}.png`,
      });
      const box = panel.getBoundingClientRect();
      const back = el.shadowRoot!.querySelector<HTMLElement>("[data-pay-scan-back]")!;
      const shown = back.getBoundingClientRect();
      await commands.writeFile(
        `src/widgets/${shot}.json`,
        JSON.stringify({
          innerWidth: window.innerWidth,
          panelWidth: box.width,
          backRight: box.right - shown.right,
          backBottom: window.innerHeight - shown.bottom,
          backText: back.textContent!.replace(/\s+/g, " ").trim(),
          background,
        }),
      );
    } finally {
      stop();
      await page.viewport(viewport.width, viewport.height);
    }
  });

  it("has no violations listing the bill's payments, one refunded, one at the reader, one declined, after a refund", async () => {
    const payment = (over: Partial<BillPaymentView>): BillPaymentView => ({
      id: "pay-1",
      submissionId: "sub-1",
      kind: "contribution",
      shareOf: null,
      method: "cash",
      entry: null,
      applied: "50.00",
      tip: "0.00",
      tendered: "50.00",
      change: "0.00",
      state: "received",
      createdAt: "2026-09-30T20:00:00.000Z",
      receivedAt: "2026-09-30T20:00:00.000Z",
      refunds: [],
      ...over,
    });
    const { host } = await mount({
      refunded: { state: "pending", amount: "10.00", method: "card", terminal: false },
      balance: {
        ...balance,
        payments: [
          payment({
            refunds: [
              {
                id: "r-1",
                paymentId: "pay-1",
                submissionId: "rs-1",
                appliedAmount: "10.00",
                tipAmount: "0.00",
                reason: "Cobrado de más",
                state: "completed",
                createdAt: "2026-09-30T20:10:00.000Z",
                completedAt: "2026-09-30T20:10:00.000Z",
              },
            ],
          }),
          payment({ id: "pay-2", method: "card", tip: "5.00", tendered: null, change: null }),
          payment({ id: "pay-3", method: "card", state: "pending", tendered: null, change: null }),
          payment({ id: "pay-4", method: "card", state: "declined", tendered: null, change: null }),
        ],
      },
    });
    await expectNoA11yViolations(host);
  });

  /** A bill long enough to scroll the sheet's body: twelve cash payments listed. */
  const longBalance: BillBalance = {
    ...balance,
    received: "60.00",
    reserved: "0.00",
    outstanding: "60.00",
    payments: Array.from({ length: 12 }, (_, n) => ({
      ...pendingCard,
      id: `pay-${n + 1}`,
      submissionId: `sub-${n + 1}`,
      method: "cash" as const,
      entry: null,
      applied: "5.00",
      tendered: "5.00",
      change: "0.00",
      state: "received" as const,
      receivedAt: pendingCard.createdAt,
    })),
  };
  const footViews: Record<
    string,
    { setup: () => Promise<{ el: TillBillPayDialog }>; button: string | null }
  > = {
    "form-refused": {
      setup: () =>
        mount({
          balance: longBalance,
          way: "contribution",
          refusal: {
            code: "bill.unsent_dishes",
            unsent: { billId: "wo-4" },
            billLabel: "Terraza · Cuenta 2",
          },
        }),
      button: "[data-pay-continue]",
    },
    "form-reader-unknown": {
      setup: async () => {
        const mounted = await withRow();
        mounted.el.readerReason = t("bill_pay.reader_not_held_unknown");
        await mounted.el.updateComplete;
        return mounted;
      },
      button: "[data-pay-continue]",
    },
    confirm: {
      setup: async () => {
        const mounted = await mount({ ...handheldProps, balance: longBalance, way: "share" });
        await splitAmong(mounted.el, 3);
        await pressed(mounted.el, 'input[name="method"][value="card"]');
        await previewed(mounted.el, shareOf3);
        return mounted;
      },
      button: "[data-pay-confirm]",
    },
    locked: { setup: () => lockedConfirmation(), button: "[data-pay-confirm]" },
    next: { setup: () => nextGuest(), button: "[data-pay-next]" },
    "card-waiting": {
      setup: async () => {
        const mounted = await mount({ ...handheldProps, way: "share" });
        await splitAmong(mounted.el, 3);
        await pressed(mounted.el, 'input[name="method"][value="card"]');
        await previewed(mounted.el, shareOf3);
        await pressed(mounted.el, "[data-pay-confirm]");
        mounted.el.busy = true;
        mounted.el.readerPaymentInFlight = true;
        await mounted.el.updateComplete;
        expect(mounted.el.shadowRoot!.querySelector("till-card-waiting")).not.toBeNull();
        return mounted;
      },
      button: null,
    },
    scan: {
      setup: async () => {
        const mounted = await withRow();
        await pressQr(mounted.el);
        return mounted;
      },
      button: "[data-pay-scan-back]",
    },
  };
  const handheldProps: Partial<TillBillPayDialog> = {
    handheld: true,
    tableName: "Table 4",
    cardReader: "stripe_terminal",
    takesReaderCard: true,
    takesCash: true,
    takesManualCard: true,
    equipment,
  };

  it.each([
    ...Object.keys(footViews).map((view) => [view, 390] as const),
    ["form-refused", 1280] as const,
  ])("looks right with the buttons at the sheet's foot: %s at %i px", async (view, width) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 900);
    const stop = blankCamera();
    try {
      expect(window.innerWidth).toBe(width);
      const { el } = await footViews[view]!.setup();
      const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
      await dialog.updateComplete;
      const panel = dialog.shadowRoot!.querySelector<HTMLElement>("dialog")!;
      const background = getComputedStyle(panel).backgroundColor;
      footBackgrounds.set(`${theme}-${view}-${width}`, background);
      if (theme === "dark") {
        const light = footBackgrounds.get(`light-${view}-${width}`);
        expect(light, "run the light case first").toBeDefined();
        expect(background).not.toBe(light);
      }
      const box = panel.getBoundingClientRect();
      const body = dialog.shadowRoot!.querySelector<HTMLElement>(".body")!;
      const selector = footViews[view]!.button;
      const shown = selector === null ? null : el.shadowRoot!.querySelector<HTMLElement>(selector)!;
      const button = shown?.getBoundingClientRect();
      const shot = `__screenshots__/look/a796-26f-${view}-${theme}-${width}`;
      await page.screenshot({
        element: panel,
        path: `__screenshots__/look/a796-26f-${view}-${theme}-${width}.png`,
      });
      await commands.writeFile(
        `src/widgets/${shot}.json`,
        JSON.stringify({
          innerWidth: window.innerWidth,
          panelWidth: box.width,
          panelTop: box.top,
          panelBottom: box.bottom,
          bodyScrolls: body.scrollHeight > body.clientHeight,
          buttonInFooter: shown?.closest("wt-form-actions")?.assignedSlot?.name === "footer",
          buttonTop: button?.top ?? null,
          buttonBottom: button?.bottom ?? null,
          footerMessages: dialog.shadowRoot!.querySelectorAll(".footer > [data-error]").length,
          background,
        }),
      );
    } finally {
      stop();
      await page.viewport(viewport.width, viewport.height);
    }
  });
});
