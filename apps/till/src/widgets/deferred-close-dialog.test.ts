import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { page, userEvent } from "vitest/browser";
import { formatMoney } from "@waitron/shared";
import { cleanupWidgets, mountWidget, segmentedButton } from "./test-helpers.js";
import { galicianCorrections } from "../i18n/strings/corrections-gl.js";
import { es } from "../i18n/strings.js";
import { catalanCorrections, valencianCorrections } from "../i18n/strings/corrections.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import "./deferred-close-dialog.js";
import type { DeferredCloseBill, TillDeferredCloseDialog } from "./deferred-close-dialog.js";
import { pastEarlyPress, usePressClock } from "./early-press.test-helpers.js";

usePressClock();

beforeEach(() => setLocale("es"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const SIMPLIFIED: DeferredCloseBill = {
  label: "Table 4 · Bill 2",
  total: "62.40",
  customer: null,
  issued: false,
};

async function mount(over: Partial<TillDeferredCloseDialog> = {}) {
  const { el } = await mountWidget<TillDeferredCloseDialog>("till-deferred-close-dialog", {
    open: true,
    bill: SIMPLIFIED,
    ...over,
  });
  return el;
}

const root = (el: TillDeferredCloseDialog) => el.shadowRoot!;
const text = (node: Element | ShadowRoot | null) =>
  (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const money = (amount: string) => formatMoney(amount, currentLocale()).replace(/\s+/g, " ");
const confirmButton = (el: TillDeferredCloseDialog) =>
  root(el).querySelector<HTMLElement & { disabled: boolean; loading: boolean }>(
    "[data-deferred-close-confirm]",
  )!;
const actions = (el: TillDeferredCloseDialog) =>
  root(el).querySelector<HTMLElement & { error: string }>("wt-form-actions")!;

function count(el: TillDeferredCloseDialog, type: string): { n: number } {
  const seen = { n: 0 };
  el.addEventListener(type, () => seen.n++);
  return seen;
}

describe("till-deferred-close-dialog", () => {
  it.each([
    ["ca-ES", catalanCorrections],
    ["ca-ES-valencia", { ...catalanCorrections, ...valencianCorrections }],
    ["gl-ES", galicianCorrections],
  ] as const)("explains the deferred payment when the till uses %s", async (locale, words) => {
    setLocale(locale);
    const el = await mount();
    expect(text(root(el).querySelector("[data-deferred-close-sentence]"))).toBe(
      words["deferred_close.final"],
    );
    expect(text(confirmButton(el))).toBe(words["deferred_close.issue_receipt"]);
  });

  it("shows only the bill and total in the summary", async () => {
    const el = await mount();
    expect(root(el).querySelectorAll("[data-deferred-close-summary] dt")).toHaveLength(2);
    expect(root(el).querySelector("till-pay-invoice-line")).toBeNull();
  });

  it("names the receipt on the button and explains the final close", async () => {
    const el = await mount();
    const body = text(root(el).querySelector("[data-deferred-close-summary]"));
    expect(body).toContain("Table 4 · Bill 2");
    expect(text(root(el).querySelector("[data-deferred-close-total]"))).toBe(money("62.40"));
    expect(text(root(el).querySelector("[data-deferred-close-sentence]"))).toBe(
      es["deferred_close.final"],
    );
    expect(text(confirmButton(el))).toBe(es["deferred_close.issue_receipt"]);
    expect(text(root(el).querySelector("[data-deferred-close-cancel]"))).toBe(t("action.cancel"));

    setLocale("en");
    el.requestUpdate();
    await el.updateComplete;
    expect(text(root(el).querySelector("[data-deferred-close-sentence]"))).toBe(
      "The customer will pay later. This closes the bill now, and Waitron will not record the payment when it arrives.",
    );
    expect(text(confirmButton(el))).toBe("Issue receipt and close");
  });

  it.each([false, true])(
    "shows the full invoice separately without Change (issued %s)",
    async (issued) => {
      const el = await mount({
        bill: {
          ...SIMPLIFIED,
          customer: { legalName: "Levante Catering SL", taxId: "B12345678" },
          issued,
        },
      });
      expect(text(confirmButton(el))).toBe(
        issued ? es["deferred_close.close"] : es["deferred_close.issue_and_close"],
      );
      expect(root(el).querySelectorAll("[data-deferred-close-summary] dt")).toHaveLength(2);
      const line = root(el).querySelector("till-pay-invoice-line")!.shadowRoot!;
      expect(text(line.querySelector("[data-pay-invoice-text]"))).toBe(
        t("invoice.full") + " · Levante Catering SL",
      );
      expect(line.querySelector("[data-change-invoice]")).toBeNull();
    },
  );

  it.each(["receipt", "invoice"])(
    "keeps the %s delivery choice and error visible on a sideways phone",
    async (kind) => {
      await page.viewport(844, 390);
      onTestFinished(() => page.viewport(414, 896));
      const el = await mount({
        bill:
          kind === "receipt"
            ? SIMPLIFIED
            : { ...SIMPLIFIED, customer: { legalName: "Levante Catering SL", taxId: "B12345678" } },
        offer: { mayPrint: true },
      });
      const ways = root(el).querySelector("wt-segmented-control")!;
      await expect
        .poll(() => {
          const { x, width, bottom } = ways.getBoundingClientRect();
          return root(el).elementFromPoint(x + width / 2, bottom - 2) === ways;
        })
        .toBe(true);
      segmentedButton(root(el), "wt-segmented-control", "email")!.click();
      await el.updateComplete;
      const field = root(el).querySelector("wt-input")!;
      const visible = () => {
        const { x, width, bottom } = field.getBoundingClientRect();
        return root(el).elementFromPoint(x + width / 2, bottom - 2) === field;
      };
      await expect.poll(visible).toBe(true);
      expect(field.getBoundingClientRect().top - ways.getBoundingClientRect().bottom).toBe(8);
      confirmButton(el).click();
      await expect.poll(() => field.error).toBe(EMPTY_REQUIRED);
      await expect.poll(visible).toBe(true);
    },
  );

  it("sends one confirm however often it is tapped or Enter pressed while busy", async () => {
    const el = await mount();
    const confirms = count(el, "deferred-close-confirm");
    confirmButton(el).click();
    confirmButton(el).click();
    confirmButton(el).focus();
    pastEarlyPress();
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    el.busy = true;
    await el.updateComplete;
    confirmButton(el).click();
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(confirms.n).toBe(1);
    expect(confirmButton(el).loading).toBe(true);
  });

  it("takes the next confirm when the app cancels one it refused without sending", async () => {
    const el = await mount();
    const confirms = count(el, "deferred-close-confirm");
    el.addEventListener("deferred-close-confirm", (event) => {
      event.preventDefault();
      el.refusal = "This bill still has unsent dishes.";
    });
    confirmButton(el).click();
    await el.updateComplete;
    confirmButton(el).click();
    await el.updateComplete;
    confirmButton(el).click();
    await el.updateComplete;
    expect(confirms.n).toBe(3);
  });

  it("shows a refusal at the bottom and keeps the confirm usable", async () => {
    const el = await mount();
    const confirms = count(el, "deferred-close-confirm");
    confirmButton(el).click();
    el.busy = true;
    await el.updateComplete;
    el.busy = false;
    el.refusal = "This total has changed.";
    await el.updateComplete;
    expect(actions(el).error).toBe("This total has changed.");
    expect(confirmButton(el).disabled).toBe(false);
    confirmButton(el).click();
    await el.updateComplete;
    expect(confirms.n).toBe(2);
  });

  it("asks to cancel with Cancel, and not while busy", async () => {
    const el = await mount();
    const cancels = count(el, "deferred-close-cancel");
    el.busy = true;
    await el.updateComplete;
    root(el).querySelector<HTMLElement>("[data-deferred-close-cancel]")!.click();
    await el.updateComplete;
    expect(cancels.n).toBe(0);
    el.busy = false;
    await el.updateComplete;
    root(el).querySelector<HTMLElement>("[data-deferred-close-cancel]")!.click();
    await expect.poll(() => cancels.n).toBe(1);
  });
});
