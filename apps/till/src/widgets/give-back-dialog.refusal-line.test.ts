import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { page, userEvent } from "vitest/browser";
import { equipmentItem, roleOf } from "../../test/pay-equipment-fixtures.js";
import { GiveBackSession } from "../state/give-back.js";
import { setLocale, t } from "../i18n/t.js";
import { InvoiceCorrectionSession } from "../state/invoice-correction.js";
import type { InvoiceCorrectionView } from "../api/invoice-correction-types.js";
import type { RoleEquipment } from "../api/device-session-api.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import {
  SCOPE,
  UNDER_WAY,
  VIEW,
  fakeGiveBackApi,
  openRefundMethod,
  refundsOn,
} from "./give-back-dialog.test-helpers.js";
import { composedContains } from "@waitron/ui/src/tabbable.js";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import type { WtFormActions } from "@waitron/ui";
import "./give-back-dialog.js";
import type { TillGiveBackDialog } from "./give-back-dialog.js";

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  localStorage.clear();
});

const sizes = [
  [390, 844],
  [390, 667],
  [844, 390],
  [1024, 768],
] as const;

const lost = () => new TypeError("Failed to fetch");
const frames = async (count = 6) => {
  for (let at = 0; at < count; at += 1) await new Promise(requestAnimationFrame);
};
const ALL_BACK = { ...UNDER_WAY, moneyBack: "6.00", left: "0.00" };

async function mount(
  correction: InvoiceCorrectionView,
  api = fakeGiveBackApi(),
  theme: "light" | "dark" = "light",
  receiptPrinter?: RoleEquipment,
) {
  api.readGiveBack.mockResolvedValue({ ...VIEW, underWay: correction });
  api.getInvoiceCorrection.mockResolvedValue(correction);
  const { el } = await mountWidget<TillGiveBackDialog>(
    "till-give-back-dialog",
    {
      api,
      session: new GiveBackSession(SCOPE, api),
      corrections: new InvoiceCorrectionSession(SCOPE, api),
      refunds: refundsOn(api),
      capabilities: ["take-cash", "integrated-card-payment"],
      saleId: "sale-1",
      invoiceNumber: "A/1042",
      namesLocale: "en",
      receiptPrinter,
    },
    theme,
  );
  await expect.poll(() => view(el)?.querySelector("[data-choice=check]")).toBeTruthy();
  return { el, api };
}

const view = (el: TillGiveBackDialog) =>
  el.shadowRoot!.querySelector("till-give-back-under-way")?.shadowRoot;
const button = (el: TillGiveBackDialog, selector: string) =>
  view(el)!.querySelector<HTMLElementTagNameMap["wt-button"]>(selector)!;
/** The window's foot: its buttons and, above them, the row holding the red line. */
const foot = (el: TillGiveBackDialog) => el.shadowRoot!.querySelector("wt-foot-button-bar")!;
/** The foot's own surface, whose top border is the line drawn above the foot. */
const footLine = (el: TillGiveBackDialog) => foot(el).shadowRoot!.querySelector("footer")!;
const closeButton = (el: TillGiveBackDialog) => foot(el).querySelector("[data-close]")!;
/** The red line drawn above the foot's buttons, if any. */
const redLine = (el: TillGiveBackDialog) =>
  foot(el)
    .querySelector("wt-form-actions")
    ?.shadowRoot?.querySelector<HTMLElement>(".form-message[role=alert]") ?? null;

/** Presses the step at `selector`, and waits for the red line to settle. */
async function refused(el: TillGiveBackDialog, selector: string) {
  button(el, selector).click();
  await expect.poll(() => redLine(el)?.textContent?.trim()).toBeTruthy();
  await frames(10);
}
/** What a tap at the middle of `node` lands on, through every shadow root. */
function hitAtCentre(node: Element): Element | null {
  const { left, width, top: at, height } = node.getBoundingClientRect();
  let hit = document.elementFromPoint(left + width / 2, at + height / 2);
  while (hit?.shadowRoot) {
    const inner = hit.shadowRoot.elementFromPoint(left + width / 2, at + height / 2);
    if (inner === null || inner === hit) break;
    hit = inner;
  }
  return hit;
}
const top = (node: Element) => node.getBoundingClientRect().top;
const bottom = (node: Element) => node.getBoundingClientRect().bottom;

async function viewport(width: number, height: number) {
  await page.viewport(width, height);
  onTestFinished(() => page.viewport(414, 896));
}

describe("a refusal in an unfinished refund", () => {
  it.each(sizes)(
    "at %i×%i is the red line above the foot's buttons, which do not move",
    async (width, height) => {
      await viewport(width, height);
      const { el, api } = await mount(ALL_BACK);
      api.fileInvoiceCorrection.mockRejectedValue(lost());
      const closeAt = top(closeButton(el));
      const lineAt = top(footLine(el));

      await refused(el, "[data-choice=finish]");
      const line = redLine(el)!;
      expect(line.textContent!.trim()).toBe(t("give_back.uw_unknown_end"));
      expect(line.checkVisibility()).toBe(true);
      expect(top(closeButton(el))).toBeCloseTo(closeAt, 0);
      expect(top(footLine(el))).toBeLessThan(lineAt);
      expect(top(line)).toBeGreaterThan(top(footLine(el)));
      expect(bottom(line)).toBeLessThanOrEqual(top(closeButton(el)));
      expect(composedContains(closeButton(el), hitAtCentre(closeButton(el)))).toBe(true);
    },
  );

  it("keeps its recovery link in the line, above the buttons", async () => {
    await viewport(390, 844);
    const { el, api } = await mount(ALL_BACK);
    api.fileInvoiceCorrection.mockRejectedValue({
      code: "sif.allocation_invalid",
      reason: "conflict_requires_administrator",
      recoveryUrl: "/recovery/fiscal-conflict",
      status: 409,
    });
    const closeAt = top(closeButton(el));

    await refused(el, "[data-choice=finish]");
    const link = foot(el).querySelector("[data-recovery]")!;
    expect(link.checkVisibility()).toBe(true);
    expect(top(link)).toBeGreaterThan(top(footLine(el)));
    expect(bottom(link)).toBeLessThanOrEqual(closeAt);
    expect(top(closeButton(el))).toBeCloseTo(closeAt, 0);
    expect(composedContains(link, hitAtCentre(link))).toBe(true);
  });

  it.each(["light", "dark"] as const)(
    "in the %s theme is the danger colour on the foot's own surface",
    async (theme) => {
      const { el, api } = await mount(ALL_BACK, fakeGiveBackApi(), theme);
      api.fileInvoiceCorrection.mockRejectedValue(lost());
      await refused(el, "[data-choice=finish]");
      const paint = (node: Element) => getComputedStyle(node).backgroundColor;
      const probe = document.createElement("div");
      probe.style.color = "var(--wt-color-danger)";
      probe.style.background = "var(--wt-color-surface)";
      foot(el).append(probe);
      const danger = getComputedStyle(probe).color;
      const surface = paint(probe);
      probe.remove();
      expect(getComputedStyle(redLine(el)!).color).toBe(danger);
      expect(paint(footLine(el))).toBe(surface);
      const row = foot(el).querySelector("wt-form-actions")!;
      for (const node of [row, ...row.shadowRoot!.querySelectorAll("*")])
        expect(paint(node)).toBe("rgba(0, 0, 0, 0)");
    },
  );
});

it("says on the red line, above Back to the receipt, that no receipt printer is assigned", async () => {
  await viewport(390, 844);
  const unassigned = roleOf("receipt", null, [equipmentItem("p1", "Bar printer")]);
  const { el, api } = await mount(ALL_BACK, fakeGiveBackApi(), "light", unassigned);
  api.fileInvoiceCorrection.mockResolvedValue({
    ...ALL_BACK,
    state: "filed",
    correctiveSaleId: "corrective-1",
    receiptPrint: { status: "not_queued", thisDevice: true },
  });
  button(el, "[data-choice=finish]").click();
  await expect
    .poll(() => redLine(el)?.textContent?.trim())
    .toBe("No receipt printer is assigned to this device.");
  await frames(10);
  const back = foot(el).querySelector("[data-close]")!;
  expect(back.textContent!.trim()).toBe(t("give_back.back_receipt"));
  expect(redLine(el)!.checkVisibility()).toBe(true);
  expect(bottom(redLine(el)!)).toBeLessThanOrEqual(top(back));
  expect(view(el)!.querySelector("[data-outcome]")!.textContent).not.toMatch(/printer/i);
});

it("draws the refund method step's refusal as the red line above its button", async () => {
  await viewport(390, 844);
  const api = fakeGiveBackApi();
  api.giveBack.mockRejectedValue({ code: "clock.unconfirmed", status: 409 });
  const { el } = await mountWidget<TillGiveBackDialog>("till-give-back-dialog", {
    api,
    session: new GiveBackSession(SCOPE, api),
    corrections: new InvoiceCorrectionSession(SCOPE, api),
    refunds: refundsOn(api),
    capabilities: ["take-cash", "integrated-card-payment"],
    saleId: "sale-1",
    invoiceNumber: "A/1042",
    namesLocale: "en",
  });
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector("[data-choice=goodwill]")).not.toBeNull();
  root.querySelector<HTMLElement>("[data-choice=goodwill]")!.click();
  await el.updateComplete;
  root.querySelector("wt-combobox[name=reason]")!.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: "complaint" },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
  const amount = root.querySelector("wt-price-input[name=amount]")!;
  await userEvent.fill(page.elementLocator(amount.shadowRoot!.querySelector("input")!), "5");
  await el.updateComplete;
  await openRefundMethod(el);
  const submit = () => foot(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-submit]")!;
  await expect.poll(() => submit()?.variant).toBe("primary");
  const submitAt = top(submit());

  submit().click();
  await expect.poll(() => redLine(el)?.textContent?.trim()).toBeTruthy();
  await frames(10);
  expect(redLine(el)!.checkVisibility()).toBe(true);
  expect(bottom(redLine(el)!)).toBeLessThanOrEqual(top(submit()));
  expect(top(submit())).toBeCloseTo(submitAt, 0);
});

it.each([
  [390, 844],
  [740, 360],
] as const)(
  "at %i×%i draws a refused refund as the line 16 px under the last choice of refund",
  async (width, height) => {
    await viewport(width, height);
    const api = fakeGiveBackApi();
    api.giveBack.mockRejectedValueOnce(lost());
    api.giveBack.mockRejectedValueOnce({ code: "clock.unconfirmed", status: 409 });
    const session = new GiveBackSession(SCOPE, api);
    await expect(
      session.submit("sale-1", {
        request: { purpose: "goodwill", amount: "5.00", extra: "0.00", way: "cash" },
        reasonId: "complaint",
        note: null,
        refundsSeen: [],
        expected: [{ kind: "refund", amount: "5.00", way: "cash" }],
      }),
    ).rejects.toThrow();
    const { el } = await mountWidget<TillGiveBackDialog>("till-give-back-dialog", {
      api,
      session,
      corrections: new InvoiceCorrectionSession(SCOPE, api),
      refunds: refundsOn(api),
      capabilities: ["take-cash", "integrated-card-payment"],
      saleId: "sale-1",
      invoiceNumber: "A/1042",
      namesLocale: "en",
    });
    const root = el.shadowRoot!;
    await expect.poll(() => root.querySelector("[data-send-again]")).not.toBeNull();
    root.querySelector<HTMLElement>("[data-send-again]")!.click();
    const choice = () => root.querySelector("[data-choice=extra]");
    await expect.poll(choice).not.toBeNull();
    const actions = root.querySelector<WtFormActions>("wt-form-actions")!;
    await expect.poll(() => formMessageOf(actions)).not.toBeNull();
    const line = (await formMessageOf(actions))!;
    expect(line.getAttribute("role")).toBe("alert");
    expect([line.textContent!.trim()]).toEqual([actions.error].flat());
    const last = [...root.querySelectorAll("[data-choice]")].at(-1)!;
    await expect.poll(() => top(line) - bottom(last)).toBeCloseTo(16, 0);
  },
);

it("says a lost answer once, as the red line above Send again", async () => {
  await viewport(390, 844);
  const api = fakeGiveBackApi();
  api.giveBack.mockRejectedValueOnce(lost());
  const session = new GiveBackSession(SCOPE, api);
  await expect(
    session.submit("sale-1", {
      request: { purpose: "goodwill", amount: "5.00", extra: "0.00", way: "cash" },
      reasonId: "complaint",
      note: null,
      refundsSeen: [],
      expected: [{ kind: "refund", amount: "5.00", way: "cash" }],
    }),
  ).rejects.toThrow();
  const { el } = await mountWidget<TillGiveBackDialog>("till-give-back-dialog", {
    api,
    session,
    corrections: new InvoiceCorrectionSession(SCOPE, api),
    refunds: refundsOn(api),
    capabilities: ["take-cash", "integrated-card-payment"],
    saleId: "sale-1",
    invoiceNumber: "A/1042",
    namesLocale: "en",
  });
  const sendAgain = () => foot(el).querySelector("[data-send-again]");
  await expect.poll(sendAgain).not.toBeNull();
  await expect.poll(() => redLine(el)?.textContent?.trim()).toBe(t("give_back.lost"));
  await frames(10);
  expect(el.shadowRoot!.querySelector("wt-dialog")!.textContent).not.toContain(t("give_back.lost"));
  expect(bottom(redLine(el)!)).toBeLessThanOrEqual(top(sendAgain()!));
});
