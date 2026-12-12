import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { html, LitElement, render } from "lit";
import { applyTokens } from "@waitron/ui";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { composedContains, deepActiveElement } from "@waitron/ui/src/tabbable.js";
import type { WtDialog } from "@waitron/ui/src/components/wt-dialog.js";
import type { WtFormActions } from "@waitron/ui/src/components/wt-form-actions.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import "./foot-refusal.js";
import "./bill-pay-dialog.js";
import "./supervisor-override-dialog.js";
import "./profile-dialog.js";
import "./device-zones-dialog.js";
import "./custom-item-dialog.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";
import type { TillSupervisorOverrideDialog } from "./supervisor-override-dialog.js";
import type { TablePayQuoteRequest } from "../state/table-pay-quote.js";
import type { AllocationPreview } from "../api/payments-api.js";
import { refusalText } from "./pay-refusal.js";
import { codeMessage } from "../i18n/codes.js";
import { scrollAreaOf } from "./row-text.js";
import { pressCashKeys } from "../../test/cash-pay.js";

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

const sizes = [
  [390, 844],
  [1024, 768],
] as const;

async function viewport(width: number, height: number) {
  await page.viewport(width, height);
  onTestFinished(() => page.viewport(414, 896));
}

/** Every element matching `selector` under `root`, through every shadow root. */
function deepAll<T extends Element = HTMLElement>(root: ParentNode, selector: string): T[] {
  const found: T[] = [...root.querySelectorAll<T>(selector)];
  if (root instanceof Element && root.shadowRoot)
    found.push(...deepAll<T>(root.shadowRoot, selector));
  for (const each of root.querySelectorAll("*"))
    if (each.shadowRoot) found.push(...deepAll<T>(each.shadowRoot, selector));
  return found;
}

const frames = async (count = 3) => {
  for (let at = 0; at < count; at += 1) await new Promise(requestAnimationFrame);
};

/** The refusal box shown in `host`, once its words are in. */
async function shownBox(host: Element) {
  await expect
    .poll(() => deepAll(host, "till-foot-refusal").filter((box) => !box.hidden).length)
    .toBe(1);
  await frames();
  return deepAll(host, "till-foot-refusal").find((box) => !box.hidden)!;
}

const noBox = (host: Element) =>
  deepAll(host, "till-foot-refusal").every(
    (box) => box.hidden || box.getBoundingClientRect().height === 0,
  );

const closeButton = (box: Element) =>
  deepAll<HTMLElement>(box.shadowRoot!, "wt-icon-button")[0] ?? null;

async function close(box: Element) {
  const button = deepAll<HTMLElement>(closeButton(box)!.shadowRoot!, "button")[0]!;
  button.click();
  await frames();
}

const rect = (node: Element) => {
  const { top, left, width, height } = node.getBoundingClientRect();
  return { top, left, width, height };
};

const overlaps = (one: Element, other: Element) => {
  const a = one.getBoundingClientRect();
  const b = other.getBoundingClientRect();
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
};

const pressable = (node: Element) => {
  const { left, top, width, height } = node.getBoundingClientRect();
  let hit = document.elementFromPoint(left + width / 2, top + height / 2);
  while (hit?.shadowRoot) {
    const inner = hit.shadowRoot.elementFromPoint(left + width / 2, top + height / 2);
    if (inner === null || inner === hit) break;
    hit = inner;
  }
  for (let at: Node | null = hit; at; at = at.parentNode ?? (at as ShadowRoot).host ?? null)
    if (at === node) return true;
  return false;
};

// Pay, as the cash suite mounts it.

const cardFigure = (applied: string): AllocationPreview => ({
  kind: "allocated",
  applied,
  tip: "0.00",
  charged: applied,
  change: null,
});

async function mountPay(theme?: "light" | "dark") {
  const { el } = await mountWidget<TillBillPayDialog>(
    "till-bill-pay-dialog",
    {
      quiet: true,
      quoteContext: "table bill",
      billName: "Bill 1",
      tableName: "Table 4",
      way: "whole",
      cardReader: "simulator",
      balance: {
        workingOrderId: "wo-4",
        revision: 0,
        status: "open",
        total: "80.52",
        received: "0.00",
        reserved: "0.00",
        outstanding: "80.52",
        tips: "0.00",
        payments: [],
      },
    },
    theme,
  );
  const seen: TablePayQuoteRequest[] = [];
  el.addEventListener("bill-pay-quote", (event) =>
    seen.push((event as CustomEvent<TablePayQuoteRequest>).detail),
  );
  await expect.poll(() => seen.length).toBeGreaterThan(0);
  const preview = cardFigure("80.52");
  el.checkedQuote = { request: seen.at(-1)!, preview, cash: preview, refusal: null, revisions: {} };
  await el.updateComplete;
  return el;
}

const find = <T extends Element = HTMLElement>(el: Element, selector: string) =>
  el.shadowRoot!.querySelector<T>(selector)!;
const charge = (el: TillBillPayDialog) => find(el, "[data-quiet-pay-card]");
const payFoot = (el: TillBillPayDialog) => find(el, "[data-quiet-pay] wt-foot-button-bar");
const cashFoot = (el: TillBillPayDialog) => find(el, "[data-cash-pay] wt-foot-button-bar");
const keys = (root: Element) =>
  deepAll(root, "till-numeric-pad").flatMap((pad) => [
    ...pad.shadowRoot!.querySelectorAll<HTMLElement>("[data-key]"),
  ]);
const nothingOutstanding = { code: "bill.nothing_outstanding" };

describe("in Pay", () => {
  it.each(sizes)(
    "at %i×%i floats 8 px above the foot's line and 12 px in, moving nothing",
    async (width, height) => {
      await viewport(width, height);
      const el = await mountPay();
      const foot = payFoot(el);
      const shot = () => [rect(foot), ...[...foot.querySelectorAll("wt-button")].map(rect)];
      const before = shot();
      expect(before.length).toBeGreaterThan(2);
      el.refusal = nothingOutstanding;
      await el.updateComplete;
      const box = await shownBox(el);
      const banner = box.shadowRoot!.querySelector("wt-banner")!;
      expect(foot.getBoundingClientRect().top - banner.getBoundingClientRect().bottom).toBeCloseTo(
        8,
        0,
      );
      const column = find(el, "[data-quiet-pay] .quiet-pay-footer").getBoundingClientRect();
      expect(banner.getBoundingClientRect().left - column.left).toBeCloseTo(12, 0);
      expect(column.right - banner.getBoundingClientRect().right).toBeCloseTo(12, 0);
      expect(shot()).toEqual(before);
      await close(box);
      expect(noBox(el)).toBe(true);
      expect(shot()).toEqual(before);
    },
  );

  it("closes only the box: the window stays open and Charge still offers the retry", async () => {
    const el = await mountPay();
    el.refusal = { code: "declined" };
    await el.updateComplete;
    const box = await shownBox(el);
    expect(box.textContent!.trim()).toBe(refusalText({ code: "declined" }, { billPayment: true }));
    expect(box.getAttribute("role")).toBe("alert");
    await close(box);
    expect(find<WtDialog>(el, "wt-dialog").open).toBe(true);
    expect(noBox(el)).toBe(true);
    expect(charge(el).textContent!.trim()).toBe(t("bill_pay.retry"));
  });

  it("names ✕ “Close message”", async () => {
    const el = await mountPay();
    el.refusal = nothingOutstanding;
    await el.updateComplete;

    const box = await shownBox(el);
    expect((closeButton(box) as HTMLElement & { label: string }).label).toBe("Close message");
    setLocale("es-ES");
    expect(t("refusal.close_message")).toBe("Cerrar mensaje");
  });

  it("stays closed from Pay to Cash, and is back once the same refusal is raised again", async () => {
    const el = await mountPay();
    el.refusal = nothingOutstanding;
    await el.updateComplete;
    await close(await shownBox(el));
    find(el, "[data-quiet-pay-cash]").click();
    await el.updateComplete;
    await frames(6);
    expect(find(el, "[data-cash-pay]")).not.toBeNull();
    expect(deepAll(el, "till-foot-refusal").length).toBeGreaterThan(0);
    expect(noBox(el)).toBe(true);
    el.refusal = null;
    await el.updateComplete;
    await frames();
    el.refusal = nothingOutstanding;
    await el.updateComplete;
    await shownBox(el);
  });

  it("is back after the main button is pressed while the refusal stays", async () => {
    const el = await mountPay();
    el.refusal = nothingOutstanding;
    await el.updateComplete;
    await close(await shownBox(el));
    el.addEventListener("bill-pay-confirm", (event) => event.stopImmediatePropagation(), true);
    charge(el).click();
    await el.updateComplete;
    el.refusal = nothingOutstanding;
    await el.updateComplete;
    await shownBox(el);
  });

  it("shows new words after ✕", async () => {
    const el = await mountPay();
    el.refusal = nothingOutstanding;
    await el.updateComplete;
    await close(await shownBox(el));
    el.refusal = { code: "declined" };
    await el.updateComplete;
    const box = await shownBox(el);
    expect(box.textContent!.trim()).toBe(refusalText({ code: "declined" }, { billPayment: true }));
  });

  it("lets a mouse resting on ✕ still press Charge: the label opens upward", async () => {
    await viewport(390, 844);
    const el = await mountPay();
    el.refusal = nothingOutstanding;
    await el.updateComplete;
    const box = await shownBox(el);
    const button = closeButton(box)!;
    await userEvent.hover(button);
    const tooltip = button.shadowRoot!.querySelector(".icon-tooltip")!;
    await expect.poll(() => getComputedStyle(tooltip).display).not.toBe("none");
    expect(tooltip.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      button.getBoundingClientRect().top,
    );
    expect(pressable(charge(el))).toBe(true);
  });

  it.each(["light", "dark"] as const)("has no accessibility violations (%s)", async (theme) => {
    const el = await mountPay(theme);
    el.refusal = nothingOutstanding;
    await el.updateComplete;
    await shownBox(el);
    await expectNoA11yViolations(el);
  });
});

describe("in View payments", () => {
  const notOpened = { code: "refund_ack.load_failed", text: t("refund_ack.load_failed") };
  const mountPayments = async (refunds = 1, refusal: TillBillPayDialog["refusal"] = notOpened) => {
    const { el } = await mountWidget<TillBillPayDialog>("till-bill-pay-dialog", {
      paymentsOnly: true,
      billName: "Bill 1",
      refusal,
      balance: {
        workingOrderId: "wo-4",
        revision: 0,
        status: "open",
        total: "80.52",
        received: "0.00",
        reserved: "0.00",
        outstanding: "80.52",
        tips: "0.00",
        payments: [
          {
            id: "pay-1",
            submissionId: "s-1",
            kind: "contribution",
            shareOf: null,
            method: "cash",
            entry: null,
            applied: "50.00",
            tip: "0.00",
            tendered: "50.00",
            change: "0.00",
            state: "received",
            createdAt: "2026-10-16T12:40:00Z",
            receivedAt: "2026-10-16T12:40:00Z",
            refunds: Array.from({ length: refunds }, (_, at) => ({
              id: `r-${at + 1}`,
              paymentId: "pay-1",
              submissionId: `rs-${at + 1}`,
              appliedAmount: "5.00",
              tipAmount: "0.00",
              reason: "Charged twice",
              state: "completed",
              createdAt: "2026-10-16T12:50:00Z",
              completedAt: "2026-10-16T12:50:00Z",
            })),
          },
        ],
      },
    });
    return el;
  };

  it.each([
    [390, 844],
    [740, 360],
  ] as const)(
    "at %i×%i keeps the acknowledgment that could not be opened clear of the box",
    async (width, height) => {
      await viewport(width, height);
      const el = await mountPayments();
      const box = await shownBox(el);
      await frames(20);
      const again = find(el, "[data-payment-refund-ack]");
      expect(
        box.getBoundingClientRect().top - again.getBoundingClientRect().bottom,
      ).toBeGreaterThanOrEqual(15.5);
    },
  );

  const acknowledgments = (el: Element) => deepAll(el, "[data-payment-refund-ack]");
  const scrolling = (el: Element) => scrollAreaOf(acknowledgments(el)[0]!);

  it.each([
    [390, 844, 0],
    [740, 360, 0],
    [740, 360, 2],
  ] as const)(
    "at %i×%i keeps acknowledgment %i, the one pressed, in view and clear of the box",
    async (width, height, at) => {
      await viewport(width, height);
      const el = await mountPayments(12, null);
      const pressed = acknowledgments(el)[at]!;
      await userEvent.click(pressed);
      el.refusal = notOpened;
      const box = await shownBox(el);
      await frames(20);
      const { top, bottom } = pressed.getBoundingClientRect();
      expect(top).toBeGreaterThanOrEqual(scrolling(el).getBoundingClientRect().top);
      expect(box.getBoundingClientRect().top - bottom).toBeGreaterThanOrEqual(15.5);
    },
  );

  it.each([
    [390, 844],
    [740, 360],
  ] as const)(
    "at %i×%i opens a long list at its start under a refusal from Pay, and lets its end be scrolled clear",
    async (width, height) => {
      await viewport(width, height);
      const el = await mountPayments(12, {
        code: "bill_pay.unconfirmed",
        text: t("bill_pay.unconfirmed"),
      });
      const box = await shownBox(el);
      await frames(20);
      const area = scrolling(el);
      expect(area.scrollTop).toBe(0);
      area.scrollTop = area.scrollHeight;
      await frames(6);
      expect(
        box.getBoundingClientRect().top -
          acknowledgments(el).at(-1)!.getBoundingClientRect().bottom,
      ).toBeGreaterThanOrEqual(15.5);
    },
  );
});

describe("in Cash", () => {
  it.each([
    [390, 844],
    [740, 360],
  ] as const)(
    "at %i×%i keeps the foot, its button and the keys in place and the row empty",
    async (width, height) => {
      await viewport(width, height);
      const el = await mountPay();
      find(el, "[data-quiet-pay-cash]").click();
      await el.updateComplete;
      await pressCashKeys(el, ["1", "0", "0"]);
      await frames();
      const shot = () => [
        rect(cashFoot(el)),
        rect(find(el, "[data-cash-pay] [data-pay-continue]")),
        ...keys(find(el, "[data-cash-pay]")).map(rect),
      ];
      const before = shot();
      el.refusal = nothingOutstanding;
      await el.updateComplete;
      const box = await shownBox(el);
      expect(find(el, "[data-cash-pay] wt-form-actions").hasAttribute("data-actions-empty")).toBe(
        true,
      );
      const banner = box.shadowRoot!.querySelector("wt-banner")!;
      expect(
        cashFoot(el).getBoundingClientRect().top - banner.getBoundingClientRect().bottom,
      ).toBeCloseTo(8, 0);
      expect(shot()).toEqual(before);
      await close(box);
      expect(shot()).toEqual(before);
    },
  );

  const sideways = [
    [740, 360],
    [844, 390],
  ] as const;
  const lowestRow = (el: TillBillPayDialog) => {
    const all = keys(find(el, "[data-cash-pay]"));
    const bottom = Math.max(...all.map((key) => key.getBoundingClientRect().bottom));
    return all.filter((key) => Math.abs(key.getBoundingClientRect().bottom - bottom) < 1);
  };
  const otherRows = (el: TillBillPayDialog) =>
    keys(find(el, "[data-cash-pay]")).filter((key) => !lowestRow(el).includes(key));

  it.each(sideways)(
    "at %i×%i covers part of the keypad's lowest row, moves nothing, and ✕ leaves every key pressable",
    async (width, height) => {
      await viewport(width, height);
      const el = await mountPay();
      find(el, "[data-quiet-pay-cash]").click();
      await el.updateComplete;
      await frames();
      const shot = () => keys(find(el, "[data-cash-pay]")).map(rect);
      const before = shot();
      expect(keys(find(el, "[data-cash-pay]")).every(pressable)).toBe(true);
      el.refusal = nothingOutstanding;
      await el.updateComplete;
      const box = await shownBox(el);
      expect(shot()).toEqual(before);
      const banner = box.shadowRoot!.querySelector("wt-banner")!;
      expect(lowestRow(el).filter((key) => overlaps(key, banner))).toEqual(lowestRow(el));
      expect(otherRows(el).filter((key) => overlaps(key, banner))).toEqual([]);
      await close(box);
      expect(noBox(el)).toBe(true);
      expect(shot()).toEqual(before);
      expect(keys(find(el, "[data-cash-pay]")).every(pressable)).toBe(true);
    },
  );

  it.each(sideways)(
    "at %i×%i clears the refusal when a key it leaves clear changes the amount",
    async (width, height) => {
      await viewport(width, height);
      const el = await mountPay();
      find(el, "[data-quiet-pay-cash]").click();
      await el.updateComplete;
      el.refusal = nothingOutstanding;
      await el.updateComplete;
      await shownBox(el);
      const clear = keys(find(el, "[data-cash-pay]")).find(
        (key) => pressable(key) && key.dataset.key === "5",
      )!;
      clear.click();
      await el.updateComplete;
      await frames();
      expect(
        find<HTMLInputElement>(el, '[data-cash-pay] wt-price-input[name="tendered"]').value,
      ).toBe("5");
      expect(noBox(el)).toBe(true);
    },
  );

  it("does not bring a closed box back while a digit is typed", async () => {
    const el = await mountPay();
    find(el, "[data-quiet-pay-cash]").click();
    await el.updateComplete;
    el.refusal = nothingOutstanding;
    await el.updateComplete;
    await close(await shownBox(el));
    keys(find(el, "[data-cash-pay]"))
      .find((key) => key.dataset.key === "5")!
      .click();
    await el.updateComplete;
    await frames();
    expect(noBox(el)).toBe(true);
  });
});

// The approval window.

const authorizers = [{ personId: "sup-1", displayName: "Responsable" }];

async function mountApproval(sheet: boolean, theme?: "light" | "dark") {
  setLocale("en-GB");
  const { el } = await mountWidget<TillSupervisorOverrideDialog>(
    "till-supervisor-override-dialog",
    {
      authorizers,
      ...(sheet ? { sheet: { heading: "Refund approval", prompt: "Approval is required." } } : {}),
    },
    theme,
  );
  if (!sheet) {
    el.shadowRoot!.querySelector<HTMLElement>('[data-person="sup-1"]')!.click();
  } else {
    el.shadowRoot!.querySelector("wt-combobox")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "sup-1" } }),
    );
  }
  await el.updateComplete;
  await settled(() =>
    JSON.stringify([...keys(el), ...deepAll(el, "wt-foot-button-bar")].map(rect)),
  );
  return el;
}

/** Until `layout` reads the same two frames running: the sheet rises into place. */
async function settled(layout: () => string) {
  let last = "";
  let same = 0;
  for (let round = 0; round < 90 && same < 3; round += 1) {
    await frames(1);
    const now = layout();
    same = now === last ? same + 1 : 0;
    last = now;
  }
}

const approvalFoot = (el: TillSupervisorOverrideDialog) =>
  find(el, ".sheet-actions wt-foot-button-bar");

describe("in the approval window", () => {
  it.each(sizes)(
    "at %i×%i floats 8 px above the foot's line and keeps every key and button in place",
    async (width, height) => {
      await viewport(width, height);
      const el = await mountApproval(true);
      const shot = () => [
        rect(approvalFoot(el)),
        ...[...approvalFoot(el).querySelectorAll("wt-button")].map(rect),
        ...keys(el).map(rect),
      ];
      const before = shot();
      el.error = { code: "pin.invalid", personId: "sup-1" };
      await el.updateComplete;
      const box = await shownBox(el);
      const banner = box.shadowRoot!.querySelector("wt-banner")!;
      expect(
        approvalFoot(el).getBoundingClientRect().top - banner.getBoundingClientRect().bottom,
      ).toBeCloseTo(8, 0);
      expect(shot()).toEqual(before);
      const covered = keys(el).filter((key) => !pressable(key));
      expect(covered.length).toBeGreaterThan(0);
      await close(box);
      expect(shot()).toEqual(before);
      expect(covered.filter((key) => !pressable(key))).toEqual([]);
    },
  );

  it("at 844×390 covers part of the keypad scrolled into view, moves nothing, and ✕ leaves every key pressable", async () => {
    await viewport(844, 390);
    const el = await mountApproval(true);
    keys(el).at(-1)!.scrollIntoView({ block: "nearest" });
    await settled(() => JSON.stringify(keys(el).map(rect)));
    expect(keys(el).every(pressable)).toBe(true);
    const shot = () => [
      rect(approvalFoot(el)),
      ...[...approvalFoot(el).querySelectorAll("wt-button")].map(rect),
      ...keys(el).map(rect),
    ];
    const before = shot();
    el.error = { code: "pin.invalid", personId: "sup-1" };
    await el.updateComplete;
    const box = await shownBox(el);
    expect(shot()).toEqual(before);
    expect(keys(el).filter((key) => !pressable(key)).length).toBeGreaterThan(0);
    await close(box);
    expect(shot()).toEqual(before);
    expect(keys(el).every(pressable)).toBe(true);
  });

  it("at 844×390 goes when a key it leaves clear is typed", async () => {
    await viewport(844, 390);
    const el = await mountApproval(true);
    keys(el).at(-1)!.scrollIntoView({ block: "nearest" });
    await settled(() => JSON.stringify(keys(el).map(rect)));
    el.error = { code: "pin.invalid", personId: "sup-1" };
    await el.updateComplete;
    await shownBox(el);
    keys(el)
      .find((key) => pressable(key) && key.dataset.key === "1")!
      .click();
    await el.updateComplete;
    await frames();
    expect(noBox(el)).toBe(true);
  });

  it("goes when a key it leaves clear is typed", async () => {
    const el = await mountApproval(true);
    el.error = { code: "pin.invalid", personId: "sup-1" };
    await el.updateComplete;
    await shownBox(el);
    const clear = keys(el).find((key) => pressable(key) && key.dataset.key === "1")!;
    clear.click();
    await el.updateComplete;
    await frames();
    expect(noBox(el)).toBe(true);
  });

  it.each([true, false])("draws the countdown with no ✕ (sheet: %s)", async (sheet) => {
    const el = await mountApproval(sheet);
    el.error = { code: "pin.throttled", personId: "sup-1", retryAfterSeconds: 30 };
    await el.updateComplete;
    const box = await shownBox(el);
    expect(box.textContent).toContain(t("override.throttled").replace("{n}", "30"));
    expect(closeButton(box)).toBeNull();
  });

  it.each(["light", "dark"] as const)("has no accessibility violations (%s)", async (theme) => {
    const el = await mountApproval(true, theme);
    el.error = { code: "pin.invalid", personId: "sup-1" };
    await el.updateComplete;
    await shownBox(el);
    await expectNoA11yViolations(el);
  });
});

// Any window: ✕ is the box's, never the window's.

customElements.define(
  "test-page-row",
  class extends LitElement {
    override render() {
      return html`<p>Body</p>
        <wt-form-actions .error=${"Refused."}>
          <wt-button variant="primary">Send</wt-button>
        </wt-form-actions>`;
    }
  },
);

async function mountWindow(checksSource: boolean, error = "Refused.", tokens = false) {
  const host = document.createElement("div");
  document.body.append(host);
  if (tokens) applyTokens(host);
  onTestFinished(() => host.remove());
  let closed = 0;
  render(
    html`<wt-dialog
      open
      heading="Window"
      @wt-close=${(event: Event) => {
        if (!checksSource || event.target === event.currentTarget) closed += 1;
      }}
    >
      <p>Body</p>
      <wt-button data-greyed unavailable>Cash</wt-button>
      <wt-form-actions slot="footer" .error=${error}>
        <wt-button slot="cancel">Back</wt-button>
        <wt-button variant="primary" data-main>Save</wt-button>
      </wt-form-actions>
    </wt-dialog>`,
    host,
  );
  const dialog = host.querySelector<WtDialog>("wt-dialog")!;
  await dialog.updateComplete;
  await host.querySelector<WtFormActions>("wt-form-actions")!.updateComplete;
  await dialog.updateComplete;
  return { host, dialog, closed: () => closed };
}

describe("in any window", () => {
  it.each([true, false])(
    "✕ leaves the window open (it checks wt-close's source: %s)",
    async (checks) => {
      const { host, dialog, closed } = await mountWindow(checks);
      await close(await shownBox(host));
      expect(closed()).toBe(0);
      expect(dialog.open).toBe(true);
      expect(noBox(host)).toBe(true);
    },
  );

  it("brings a closed box back on a press of a greyed button that still answers taps", async () => {
    const { host } = await mountWindow(true);
    await close(await shownBox(host));
    host.querySelector<HTMLElement>("[data-greyed]")!.click();
    await shownBox(host);
  });

  it("brings a closed box back on a press of the main button", async () => {
    const { host } = await mountWindow(true);
    await close(await shownBox(host));
    host.querySelector<HTMLElement>("[data-main]")!.click();
    await shownBox(host);
  });

  it("leaves it closed on a press of the main button of a window nested in this one", async () => {
    const { host, dialog } = await mountWindow(true);
    await close(await shownBox(host));
    const nested = document.createElement("div");
    dialog.append(nested);
    render(
      html`<wt-dialog open heading="Nested">
        <wt-form-actions slot="footer">
          <wt-button variant="primary" data-nested-main>Save</wt-button>
        </wt-form-actions>
      </wt-dialog>`,
      nested,
    );
    await frames();
    nested.querySelector<HTMLElement>("[data-nested-main]")!.click();
    await frames(6);
    expect(noBox(host)).toBe(true);
    host.querySelector<HTMLElement>("[data-main]")!.click();
    await shownBox(host);
  });

  it("is back when the window is opened again with the same refusal", async () => {
    const { host, dialog } = await mountWindow(true);
    await close(await shownBox(host));
    dialog.open = false;
    await dialog.updateComplete;
    dialog.open = true;
    await dialog.updateComplete;
    await shownBox(host);
  });

  it.each(["{Enter}", "[Space]"])("keeps focus in the window when %s presses ✕", async (key) => {
    await viewport(740, 360);
    const { host, dialog } = await mountWindow(true, "Refused.", true);
    const tall = document.createElement("div");
    tall.style.height = "600px";
    dialog.append(tall);
    const box = await shownBox(host);
    const body = dialog.shadowRoot!.querySelector<HTMLElement>(".body")!;
    body.scrollTop = 100;
    const presses = vi.fn();
    for (const button of host.querySelectorAll("wt-button"))
      button.addEventListener("click", presses);
    const cross = deepAll<HTMLElement>(closeButton(box)!.shadowRoot!, "button")[0]!;
    while (deepActiveElement() !== cross) await userEvent.keyboard("{Tab}");
    const shot = () => [...host.querySelectorAll("wt-button, p")].map(rect);
    const before = shot();
    await userEvent.keyboard(key);
    await frames(6);
    expect(noBox(host)).toBe(true);
    expect(deepActiveElement()).toBe(panel(dialog));
    expect(shot()).toEqual(before);
    await userEvent.keyboard(key);
    expect(presses).not.toHaveBeenCalled();
    expect(dialog.open).toBe(true);
    await userEvent.keyboard("{Tab}");
    expect(composedContains(dialog, deepActiveElement())).toBe(true);
  });

  it("moves focus into no field when a tap presses ✕", async () => {
    const { host, dialog } = await mountWindow(true);
    const field = document.createElement("input");
    dialog.prepend(field);
    const box = await shownBox(host);
    field.focus();
    const focused = vi.fn();
    field.addEventListener("focus", focused);
    await userEvent.click(deepAll<HTMLElement>(closeButton(box)!.shadowRoot!, "button")[0]!);
    await frames(6);
    expect(noBox(host)).toBe(true);
    expect(focused).not.toHaveBeenCalled();
    expect(deepActiveElement()).not.toBe(field);
  });

  it("keeps focus by the buttons of a row on a page when Enter presses ✕", async () => {
    const { el: page } = await mountWidget<HTMLElement>("test-page-row", {});
    const box = await shownBox(page);
    const cross = deepAll<HTMLElement>(closeButton(box)!.shadowRoot!, "button")[0]!;
    cross.focus();
    await userEvent.keyboard("{Enter}");
    await frames(6);
    expect(noBox(page)).toBe(true);
    const row = page.shadowRoot!.querySelector("wt-form-actions");
    expect(deepActiveElement()).toBe(row);
    await userEvent.keyboard("{Tab}");
    expect(composedContains(row!, deepActiveElement())).toBe(true);
  });

  it("does not bring it back on another button", async () => {
    const { host } = await mountWindow(true);
    await close(await shownBox(host));
    host.querySelector<HTMLElement>('[slot="cancel"]')!.click();
    await frames();
    expect(noBox(host)).toBe(true);
  });
});

const step = (words: string) => {
  const made = document.createElement("div");
  made.toggleAttribute("data-refusal-steps", true);
  render(html`<wt-button>${words}</wt-button>`, made);
  return made;
};

describe("a next step drawn while the box already shows", () => {
  const clearOfBox = (box: Element, held: Element) =>
    box.getBoundingClientRect().top - held.getBoundingClientRect().bottom;

  it.each([
    [390, 844],
    [740, 360],
  ] as const)("at %i×%i is left clear of the box", async (width, height) => {
    await viewport(width, height);
    const { host, dialog } = await mountWindow(true, "Refused.", true);
    const box = await shownBox(host);
    const late = step("Try again");
    dialog.append(late);
    await frames(20);
    expect(clearOfBox(box, late)).toBeGreaterThanOrEqual(15.5);
    expect(pressable(late.firstElementChild!)).toBe(true);
  });

  it("is left clear of the box once what holds it is replaced, and the old one gives its room back", async () => {
    await viewport(390, 844);
    const { host, dialog } = await mountWindow(true, "Refused.", true);
    const first = step("Try again");
    dialog.append(first);
    const box = await shownBox(host);
    await frames(20);
    expect(clearOfBox(box, first)).toBeGreaterThanOrEqual(15.5);
    const second = step("Try again");
    first.replaceWith(second);
    await frames(20);
    expect(clearOfBox(box, second)).toBeGreaterThanOrEqual(15.5);
    expect(first.style.marginBlockEnd).toBe("");
    second.style.height = "90px";
    await frames(20);
    expect(clearOfBox(box, second)).toBeGreaterThanOrEqual(15.5);
  });

  it("gives its room back once it is the next step no longer", async () => {
    await viewport(390, 844);
    const { host, dialog } = await mountWindow(true, "Refused.", true);
    const held = step("Try again");
    dialog.append(held);
    await shownBox(host);
    await frames(20);
    expect(held.style.marginBlockEnd).not.toBe("");
    held.removeAttribute("data-refusal-steps");
    await frames(20);
    expect(held.style.marginBlockEnd).toBe("");
  });

  it("looks for no step while the window's content scrolls", async () => {
    await viewport(390, 844);
    const { host, dialog } = await mountWindow(true, "Refused.", true);
    const tall = document.createElement("div");
    tall.style.height = "2000px";
    dialog.append(tall, step("Try again"));
    await shownBox(host);
    await frames(20);
    const looked = vi.spyOn(dialog, "querySelector");
    dialog.shadowRoot!.querySelector(".body")!.scrollTop = 40;
    await frames(6);
    expect(looked).not.toHaveBeenCalled();
  });

  /** `between` px apart, two steps under 2,000 px of the window's content, the first pressed, and
   * the box then given new words. `help` is the height of the last step's help line, and `then`
   * runs between the press and the new words. */
  const pressFirstOf = async (
    between: number,
    last: "primary" | "secondary",
    {
      tile = false,
      help = 0,
      then,
    }: { tile?: boolean; help?: number; then?: (first: HTMLElement) => void | Promise<void> } = {},
  ) => {
    await viewport(390, 844);
    const { host, dialog } = await mountWindow(true, "Refused.", true);
    const steps = document.createElement("div");
    steps.toggleAttribute("data-refusal-steps", true);
    render(
      html`${
          tile
            ? html`<wt-choice-tile data-first label="Cash"></wt-choice-tile>`
            : html`<wt-button data-first variant="secondary">Cash</wt-button>`
        }
        <div style="height: ${between}px"></div>
        <wt-button variant="secondary">Voucher</wt-button>
        <div data-refusal-step style="display: grid">
          <wt-button data-last variant=${last}>Card</wt-button>
          <div style="height: ${help}px"></div>
        </div>`,
      steps,
    );
    const tall = document.createElement("div");
    tall.style.height = "2000px";
    dialog.append(tall, steps);
    const box = await shownBox(host);
    await frames(20);
    const body = dialog.shadowRoot!.querySelector<HTMLElement>(".body")!;
    const first = steps.querySelector<HTMLElement>("[data-first]")!;
    const lowest = steps.querySelector<HTMLElement>("[data-last]")!;
    body.scrollTop = 0;
    body.scrollTop = first.getBoundingClientRect().bottom - box.getBoundingClientRect().top;
    first.click();
    await then?.(first);
    dialog.querySelector<WtFormActions>("wt-form-actions")!.error = "Refused again.";
    await frames(20);
    return { box, body, first, lowest };
  };

  it("keeps the lowest step clear too where the one pressed stays in view", async () => {
    const { box, body, first, lowest } = await pressFirstOf(100, "secondary");
    expect(clearOfBox(box, lowest)).toBeCloseTo(16, 0);
    expect(rect(first).top).toBeGreaterThanOrEqual(rect(body).top);
  });

  it("keeps the main button clear whichever step was pressed", async () => {
    const { box, lowest } = await pressFirstOf(1000, "primary");
    expect(clearOfBox(box, lowest)).toBeCloseTo(16, 0);
  });

  it("keeps the lowest step clear once the one pressed is gone", async () => {
    const { box, lowest } = await pressFirstOf(1000, "secondary", {
      then: (first) => {
        first.style.display = "none";
      },
    });
    expect(clearOfBox(box, lowest)).toBeCloseTo(16, 0);
  });

  it("keeps the one pressed in view after presses in a window over this one", async () => {
    const { box, body, first } = await pressFirstOf(1000, "secondary", {
      then: async () => {
        const over = await mountWindow(true);
        over.host.querySelector<HTMLElement>("[data-main]")!.click();
        over.host.remove();
      },
    });
    expect(rect(first).top).toBeGreaterThanOrEqual(rect(body).top);
    expect(clearOfBox(box, first)).toBeCloseTo(16, 0);
  });

  it("keeps a pressed tile in view", async () => {
    const { box, body, first } = await pressFirstOf(1000, "secondary", { tile: true });
    expect(rect(first).top).toBeGreaterThanOrEqual(rect(body).top);
    expect(clearOfBox(box, first)).toBeCloseTo(16, 0);
  });

  it("keeps the one pressed in view where the lowest step fits but its help line does not", async () => {
    const { box, body, first } = await pressFirstOf(100, "secondary", { help: 1000 });
    expect(rect(first).top).toBeGreaterThanOrEqual(rect(body).top);
    expect(clearOfBox(box, first)).toBeCloseTo(16, 0);
  });

  it("scrolls nothing for a list that fits above the box only until its words are in", async () => {
    await viewport(390, 844);
    const { host, dialog } = await mountWindow(true, "", true);
    const before = document.createElement("div");
    before.style.height = "200px";
    before.style.width = "300px";
    const steps = document.createElement("div");
    steps.toggleAttribute("data-refusal-steps", true);
    render(
      html`<wt-button variant="secondary">Cash</wt-button>
        <div style="height: 410px"></div>
        <wt-button variant="secondary">Card</wt-button>`,
      steps,
    );
    dialog.append(before, steps);
    await frames(6);
    const body = dialog.shadowRoot!.querySelector<HTMLElement>(".body")!;
    dialog.querySelector<WtFormActions>("wt-form-actions")!.error =
      "The card machine did not answer in time. ".repeat(10);
    const box = await shownBox(host);
    await frames(20);
    expect(rect(steps).height).toBeGreaterThan(rect(box).top - rect(body).top);
    expect(body.scrollTop).toBe(0);
  });

  it("brings a closed box back when it is pressed", async () => {
    const { host, dialog } = await mountWindow(true);
    const held = step("Try again");
    dialog.append(held);
    await close(await shownBox(host));
    held.querySelector<HTMLElement>("wt-button")!.click();
    await shownBox(host);
  });
});

// The shortest centred window: one line of body over the shared buttons row.

const within = (inner: Element, outer: Element) => {
  const a = inner.getBoundingClientRect();
  const b = outer.getBoundingClientRect();
  return a.top >= b.top && a.left >= b.left && a.bottom <= b.bottom && a.right <= b.right;
};
const panel = (dialog: WtDialog) => dialog.shadowRoot!.querySelector("dialog")!;
const longWords = Array.from({ length: 14 }, () => "The card machine did not answer in time.").join(
  " ",
);

describe("in a window with one line of body", () => {
  it.each([
    [390, 844],
    [844, 390],
    [740, 360],
  ] as const)("at %i×%i keeps the box inside the window", async (width, height) => {
    await viewport(width, height);
    const { host, dialog } = await mountWindow(true, "Refused.", true);
    const box = await shownBox(host);
    expect(within(box.shadowRoot!.querySelector("wt-banner")!, panel(dialog))).toBe(true);
  });

  it.each([
    [390, 844],
    [1024, 768],
  ] as const)("at %i×%i keeps ✕'s label inside the window, unclipped", async (width, height) => {
    await viewport(width, height);
    const { host, dialog } = await mountWindow(true, "Refused.", true);
    const box = await shownBox(host);
    const button = closeButton(box)!;
    await userEvent.hover(button);
    const tooltip = button.shadowRoot!.querySelector(".icon-tooltip")!;
    await expect.poll(() => getComputedStyle(tooltip).display).not.toBe("none");
    expect(within(tooltip, panel(dialog))).toBe(true);
    expect(within(tooltip, box.parentElement!)).toBe(true);
    expect(tooltip.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      button.getBoundingClientRect().top,
    );
  });

  it.each([
    [390, 844],
    [844, 390],
    [740, 360],
  ] as const)(
    "at %i×%i caps a long message inside the window, scrolls it, and leaves the buttons pressable",
    async (width, height) => {
      await viewport(width, height);
      const { host, dialog } = await mountWindow(true, longWords, true);
      const box = await shownBox(host);
      const holder = box.parentElement!;
      expect(holder.hasAttribute("data-scrolls")).toBe(true);
      expect(holder.scrollHeight).toBeGreaterThan(holder.clientHeight);
      expect(holder.tabIndex).toBe(0);
      const shown = box.getBoundingClientRect();
      const clip = holder.getBoundingClientRect();
      const window = panel(dialog).getBoundingClientRect();
      expect(Math.max(shown.top, clip.top)).toBeGreaterThanOrEqual(window.top);
      expect(Math.min(shown.bottom, clip.bottom)).toBeLessThanOrEqual(window.bottom);
      expect(shown.left).toBeGreaterThanOrEqual(window.left);
      expect(shown.right).toBeLessThanOrEqual(window.right);
      expect(pressable(host.querySelector("[data-main]")!)).toBe(true);
      expect(pressable(host.querySelector('[slot="cancel"]')!)).toBe(true);
    },
  );

  it.each([
    [390, 844],
    [844, 390],
    [740, 360],
  ] as const)(
    "at %i×%i keeps Switch profile's refusal and its recovery link inside the window",
    async (width, height) => {
      await viewport(width, height);
      const { el } = await mountWidget<HTMLElementTagNameMap["till-profile-dialog"]>(
        "till-profile-dialog",
        {
          open: true,
          profiles: [{ id: "pr-counter", name: "Counter till" }],
          activeProfileId: "pr-counter",
          notice: { code: "device.payment_in_progress" },
        },
      );
      const box = await shownBox(el);
      const dialog = el.shadowRoot!.querySelector<WtDialog>("wt-dialog")!;
      expect(box.textContent).toContain(t("profile.payment_recovery"));
      expect(within(box.shadowRoot!.querySelector("wt-banner")!, panel(dialog))).toBe(true);
    },
  );
});

describe("under the window's heading", () => {
  it.each(sizes)(
    "at %i×%i keeps Switch profile's title whole above the box",
    async (width, height) => {
      await viewport(width, height);
      const { el } = await mountWidget<HTMLElementTagNameMap["till-profile-dialog"]>(
        "till-profile-dialog",
        {
          open: true,
          profiles: [{ id: "pr-counter", name: "Counter till" }],
          activeProfileId: "pr-counter",
          notice: { code: "device.payment_in_progress" },
        },
      );
      const box = await shownBox(el);
      const dialog = el.shadowRoot!.querySelector<WtDialog>("wt-dialog")!;
      const title = dialog.shadowRoot!.querySelector("h2")!.getBoundingClientRect();
      const shown = box.shadowRoot!.querySelector("wt-banner")!.getBoundingClientRect();
      const clip = box.parentElement!.getBoundingClientRect();
      expect(Math.max(shown.top, clip.top)).toBeGreaterThanOrEqual(title.bottom);
    },
  );
});

const zones = [
  {
    id: "bar",
    name: "Bar",
    departmentId: "dept",
    departmentName: "Restaurant",
    serviceMode: "prepay",
  },
  {
    id: "room",
    name: "Room",
    departmentId: "dept",
    departmentName: "Restaurant",
    serviceMode: "table_tab",
  },
  {
    id: "terrace",
    name: "Terrace",
    departmentId: "dept",
    departmentName: "Restaurant",
    serviceMode: "table_tab",
  },
];

const seen = (node: Element) => node.checkVisibility({ visibilityProperty: true });

describe("a long form's summary", () => {
  it.each(sizes)(
    "at %i×%i on Zones is not drawn over the zones field's own error, which shows in full",
    async (width, height) => {
      await viewport(width, height);
      const { el } = await mountWidget<HTMLElementTagNameMap["till-device-zones-dialog"]>(
        "till-device-zones-dialog",
        {
          open: true,
          selection: {
            profileId: "profile",
            snapshot: "scope",
            adjusted: false,
            saved: true,
            selectedZoneIds: ["bar", "room"],
            startingZoneId: "bar",
            startingZoneFrom: "device",
            zones,
          },
        } as never,
      );
      el.refusal = { code: "device_zones.invalid", field: "selectedZoneIds" };
      await el.updateComplete;
      await expect.poll(() => deepAll(el, "till-foot-refusal").length).toBe(1);
      await frames(4);
      const own = el.shadowRoot!.querySelector<HTMLElement>("[data-zones-error]")!;
      expect(own.textContent).toBe(codeMessage("device_zones.invalid"));
      expect(seen(own)).toBe(true);
      expect(pressable(own)).toBe(true);
      expect(deepAll(el, "till-foot-refusal").filter(seen)).toEqual([]);
    },
  );

  it("on Custom item at 390 is drawn where no field's own error lies under it", async () => {
    await viewport(390, 844);
    const { el } = await mountWidget<HTMLElementTagNameMap["till-custom-item-dialog"]>(
      "till-custom-item-dialog",
      {
        stations: [
          { id: "11111111-1111-4111-8111-111111111111", name: "Kitchen" },
          { id: "22222222-2222-4222-8222-222222222222", name: "Bar" },
        ],
        rates: ["0.00", "4.00", "10.00", "21.00"],
        takeaway: true,
      } as never,
    );
    await el.updateComplete;
    const input = deepAll<HTMLInputElement>(
      el.shadowRoot!.querySelector("wt-input[name=name]")!.shadowRoot!,
      "input",
    )[0]!;
    input.value = "Cake";
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-custom-add]")!.click();
    const box = await shownBox(el);
    await frames(4);
    expect(box.textContent!.trim()).toBe(t("form.fix_fields"));
    expect(seen(box)).toBe(true);
  });
});

async function mountForm(before: number, after: number) {
  const host = document.createElement("div");
  document.body.append(host);
  applyTokens(host);
  onTestFinished(() => host.remove());
  render(
    html`<wt-dialog open heading="Window">
      <div style="height: ${before}px"></div>
      <input aria-label="Price" aria-invalid="true" aria-describedby="price-error" />
      <p id="price-error">Enter a price.</p>
      <div style="height: ${after}px"></div>
      <wt-form-actions slot="footer" .error=${t("form.fix_fields")}>
        <wt-button slot="cancel">Back</wt-button>
        <wt-button variant="primary">Save</wt-button>
      </wt-form-actions>
    </wt-dialog>`,
    host,
  );
  const dialog = host.querySelector<WtDialog>("wt-dialog")!;
  await dialog.updateComplete;
  const box = (await shownBox(host)) as HTMLElementTagNameMap["till-foot-refusal"];
  const body = dialog.shadowRoot!.querySelector<HTMLElement>(".body")!;
  const error = host.querySelector("#price-error")!;
  /** Scrolls the body so the field's error lies under the box. */
  const scrollUnder = () => {
    const banner = box.shadowRoot!.querySelector("wt-banner")!.getBoundingClientRect();
    body.scrollTop += error.getBoundingClientRect().top - banner.top;
  };
  return { box, body, scrollUnder };
}

describe("a form's summary, once the window moves under it", () => {
  it("goes when the window's content scrolls a field's error under it", async () => {
    await viewport(390, 844);
    const { box, scrollUnder } = await mountForm(2000, 2000);
    expect(seen(box)).toBe(true);
    scrollUnder();
    await frames(4);
    expect(seen(box)).toBe(false);
  });

  it("is back when the window's content scrolls the error out from under it", async () => {
    await viewport(390, 844);
    const { box, body, scrollUnder } = await mountForm(2000, 2000);
    scrollUnder();
    box.requestUpdate();
    await frames(4);
    expect(seen(box)).toBe(false);
    body.scrollTop = 0;
    await frames(4);
    expect(seen(box)).toBe(true);
  });

  it("goes when the screen turns and the window's foot comes up over a field's error", async () => {
    await viewport(390, 844);
    const { box } = await mountForm(120, 400);
    expect(seen(box)).toBe(true);
    await viewport(844, 390);
    await frames(4);
    expect(seen(box)).toBe(false);
  });

  it("is back when the screen turns and the window's foot drops clear of the error", async () => {
    await viewport(844, 390);
    const { box } = await mountForm(120, 400);
    box.requestUpdate();
    await frames(4);
    expect(seen(box)).toBe(false);
    await viewport(390, 844);
    await frames(4);
    expect(seen(box)).toBe(true);
  });

  it.each(["visibility: hidden", "display: none", "opacity: 0"])(
    "stays over a field's error that is not seen (%s)",
    async (style) => {
      await viewport(390, 844);
      const { box, scrollUnder } = await mountForm(2000, 2000);
      (box.getRootNode() as ShadowRoot).host
        .querySelector<HTMLElement>("#price-error")!
        .setAttribute("style", style);
      scrollUnder();
      await frames(4);
      expect(seen(box)).toBe(true);
    },
  );

  it("stops listening once it leaves the window", async () => {
    await viewport(390, 844);
    const { box, body, scrollUnder } = await mountForm(2000, 2000);
    const place = vi.spyOn(box, "place");
    box.remove();
    scrollUnder();
    await viewport(844, 390);
    await frames(4);
    expect(place).not.toHaveBeenCalled();
    expect(body.scrollTop).toBeGreaterThan(0);
  });
});
