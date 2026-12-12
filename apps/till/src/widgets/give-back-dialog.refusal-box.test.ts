import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { page } from "vitest/browser";
import { GiveBackSession } from "../state/give-back.js";
import { setLocale } from "../i18n/t.js";
import { InvoiceCorrectionSession } from "../state/invoice-correction.js";
import type { InvoiceCorrectionView } from "../api/invoice-correction-types.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import {
  SCOPE,
  UNDER_WAY,
  VIEW,
  fakeGiveBackApi,
  refundsOn,
} from "./give-back-dialog.test-helpers.js";
import { scrollAreaOf } from "./row-text.js";
import { shownFootRefusal } from "./refusal-box.test-helpers.js";
import "./foot-refusal.js";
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

async function mount(
  correction: InvoiceCorrectionView,
  api = fakeGiveBackApi(),
  theme: "light" | "dark" = "light",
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
const boxIn = (el: TillGiveBackDialog) =>
  view(el)!.querySelector("wt-form-actions")!.shadowRoot!.querySelector("till-foot-refusal");
const banner = (el: TillGiveBackDialog) => boxIn(el)!.shadowRoot!.querySelector("wt-banner")!;

/** Refuses the step pressed at `selector` for want of an answer, and waits for the box to settle. */
async function unanswered(el: TillGiveBackDialog, selector: string) {
  button(el, selector).click();
  await expect.poll(() => boxIn(el)).not.toBeNull();
  await frames(20);
}
async function closeBox(el: TillGiveBackDialog) {
  const close = banner(el).shadowRoot!.querySelector("wt-icon-button")!;
  close.shadowRoot!.querySelector("button")!.click();
  await frames();
  expect(boxIn(el)!.hidden).toBe(true);
}
const top = (node: Element) => node.getBoundingClientRect().top;
const bottom = (node: Element) => node.getBoundingClientRect().bottom;
const panel = (el: TillGiveBackDialog) => scrollAreaOf(button(el, "[data-choice=check]"));

async function viewport(width: number, height: number) {
  await page.viewport(width, height);
  onTestFinished(() => page.viewport(414, 896));
}

describe("the next step in an unfinished refund, drawn above the window's foot", () => {
  it.each(sizes)("at %i×%i stays clear of the box", async (width, height) => {
    await viewport(width, height);
    const { el, api } = await mount({ ...UNDER_WAY, moneyBack: "6.00", left: "0.00" });
    api.fileInvoiceCorrection.mockRejectedValue(lost());
    const closeAt = top(button(el, "[data-close]"));

    await unanswered(el, "[data-choice=finish]");
    const finish = button(el, "[data-choice=finish]");
    expect(top(banner(el)) - bottom(finish)).toBeGreaterThanOrEqual(16);
    const line = view(el)!.querySelector("wt-form-actions")!;
    expect(top(line) - bottom(banner(el))).toBeCloseTo(8, 0);

    await closeBox(el);
    expect(top(button(el, "[data-close]"))).toBeCloseTo(closeAt, 0);
  });

  it("is scrolled clear of the box with its help line in a window too short for its steps, and ✕ moves nothing", async () => {
    await viewport(740, 360);
    const { el, api } = await mount(UNDER_WAY);
    api.fileInvoiceCorrection.mockRejectedValue(lost());
    const stop = button(el, "[data-choice=stop]");
    expect(panel(el).scrollHeight).toBeGreaterThan(panel(el).clientHeight);

    await unanswered(el, "[data-choice=stop]");
    expect(panel(el).scrollTop).toBeGreaterThan(0);
    const help = view(el)!.querySelector("[data-hint=stop]")!;
    expect(bottom(help)).toBeGreaterThan(bottom(stop));
    expect(top(banner(el)) - bottom(help)).toBeGreaterThanOrEqual(15.5);

    const stood = top(stop);
    await closeBox(el);
    expect(top(stop)).toBeCloseTo(stood, 0);
  });

  it("is scrolled clear when the window's steps grow under a box that did not cover it", async () => {
    await viewport(844, 390);
    const { el, api } = await mount({ ...UNDER_WAY, moneyBack: "6.00", left: "0.00" });
    api.fileInvoiceCorrection.mockRejectedValue(lost());
    await unanswered(el, "[data-choice=finish]");
    expect(panel(el).scrollTop).toBe(0);
    const more = document.createElement("div");
    more.style.height = "120px";
    view(el)!.querySelector("[data-refusal-steps]")!.prepend(more);
    await frames(20);
    const finish = button(el, "[data-choice=finish]");
    expect(top(banner(el)) - bottom(finish)).toBeGreaterThanOrEqual(15.5);
  });

  it("is clear of the box once the box has grown", async () => {
    await viewport(390, 844);
    const { el, api } = await mount({ ...UNDER_WAY, moneyBack: "6.00", left: "0.00" });
    api.fileInvoiceCorrection.mockRejectedValue(lost());
    await unanswered(el, "[data-choice=finish]");
    banner(el).style.marginBlockStart = "80px";
    await frames(20);
    const finish = button(el, "[data-choice=finish]");
    expect(top(boxIn(el)!) - bottom(finish)).toBeGreaterThanOrEqual(16);
  });

  it("leaves no room once the next step is answered", async () => {
    await viewport(390, 844);
    const { el, api } = await mount({ ...UNDER_WAY, moneyBack: "6.00", left: "0.00" });
    api.fileInvoiceCorrection.mockRejectedValueOnce(lost());
    const closeAt = top(button(el, "[data-close]"));
    await unanswered(el, "[data-choice=finish]");
    button(el, "[data-choice=check]").click();
    await expect.poll(() => boxIn(el)).toBeNull();
    await frames();
    expect(top(button(el, "[data-close]"))).toBeCloseTo(closeAt, 0);
  });
});

it.each([
  [390, 844],
  [740, 360],
] as const)("at %i×%i keeps the choice of refund clear of the box", async (width, height) => {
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
      expected: [{ kind: "refund", amount: "5.00", way: "cash" }],
    }),
  ).rejects.toThrow();
  const { el } = await mountWidget<TillGiveBackDialog>("till-give-back-dialog", {
    api,
    session,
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
  const box = await shownFootRefusal(root.querySelector("wt-dialog")!);
  expect(top(box) - bottom(choice()!)).toBeGreaterThanOrEqual(15.5);
});

it.each(["light", "dark"] as const)(
  "paints the row holding Close as the page behind it in the %s theme",
  async (theme) => {
    const { el } = await mount(UNDER_WAY, fakeGiveBackApi(), theme);
    const paint = (node: Element) => getComputedStyle(node).backgroundColor;
    const row = view(el)!.querySelector("wt-form-actions")!;
    const page = paint(el.shadowRoot!.querySelector("wt-full-screen-panel")!);
    expect(page).not.toBe("rgba(0, 0, 0, 0)");
    expect(paint(row)).toBe(page);
    expect(paint(row.shadowRoot!.querySelector(".below")!)).toBe(page);
  },
);
