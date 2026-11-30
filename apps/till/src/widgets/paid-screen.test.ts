import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { WtAmountBlock, WtButton, WtTopBar } from "@waitron/ui";
import { cleanupWidgets, mountWidget, tokenColour } from "./test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import "./paid-screen.js";
import type { TillPaidScreen } from "./paid-screen.js";
import type { PaymentSlipAction } from "./pay-equipment.js";

const originalLocale = currentLocale();

beforeEach(() => setLocale("en"));

afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const PAID: Partial<TillPaidScreen> = {
  backLabel: "Table 4",
  heading: "Paid",
  subtitle: "Bill 1 · €24.43 left",
  label: "Guest 2 paid",
  sentence: "€24.43 by card",
  receiptLine: "On the bill's receipt at the end",
  next: "Next: Guest 3 · €24.43",
  backToTable: "Back to Table 4",
};

async function mount(props: Partial<TillPaidScreen> = {}, inside?: string) {
  const { el } = await mountWidget<TillPaidScreen>("till-paid-screen", { ...PAID, ...props });
  if (inside !== undefined) {
    el.innerHTML = inside;
    await el.updateComplete;
  }
  return el;
}

const root = (el: TillPaidScreen) => el.shadowRoot!;
const topBar = (el: TillPaidScreen) => root(el).querySelector<WtTopBar>("wt-top-bar")!;
const status = (el: TillPaidScreen) => root(el).querySelector<WtAmountBlock>('[role="status"]')!;
const amountBlock = (el: TillPaidScreen) =>
  root(el).querySelector<WtAmountBlock>("wt-amount-block")!;
const tick = (el: TillPaidScreen) => root(el).querySelector<HTMLElement>("[data-paid-tick]")!;
const footButtons = (el: TillPaidScreen) =>
  [...root(el).querySelectorAll<WtButton>("wt-foot-button-bar wt-button")].map((button) =>
    button.textContent!.trim(),
  );
const slipButton = (el: TillPaidScreen) =>
  root(el).querySelector<WtButton>("wt-button[data-print-payment-slip]");
const text = (node: Element | null) => node?.textContent?.replace(/\s+/g, " ").trim();

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

async function atViewport(width: number, height: number, run: () => Promise<void>): Promise<void> {
  const before = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(width, height);
  await frame();
  try {
    await run();
  } finally {
    await page.viewport(before.width, before.height);
  }
}

function deepActive(): Element | null {
  let focused = document.activeElement;
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
  return focused;
}

describe("till-paid-screen", () => {
  it("shows the top bar, the tick, what was paid, what the host places, then the foot", async () => {
    const el = await mount({ extraLine: "Give €5.57 in change" }, "<p data-guests>Guests</p>");
    expect([topBar(el).backLabel, topBar(el).heading, topBar(el).subtitle]).toEqual([
      "Table 4",
      "Paid",
      "Bill 1 · €24.43 left",
    ]);
    const shown = [
      topBar(el),
      tick(el),
      status(el),
      root(el).querySelector("slot:not([name])")!,
      root(el).querySelector("wt-foot-button-bar")!,
    ];
    for (let i = 1; i < shown.length; i++)
      expect(
        shown[i - 1]!.compareDocumentPosition(shown[i]!) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    expect(text(status(el))).toBe(
      "Guest 2 paid €24.43 by card Give €5.57 in change On the bill's receipt at the end",
    );
    expect(
      root(el).querySelector<HTMLSlotElement>("slot:not([name])")!.assignedElements()[0]!
        .textContent,
    ).toBe("Guests");
    expect(footButtons(el)).toEqual(["Next: Guest 3 · €24.43", "Back to Table 4"]);
  });

  it("draws the tick as a success-coloured circle the size of a tap target and a gap", async () => {
    const el = await mount();
    const circle = getComputedStyle(tick(el));
    expect([circle.width, circle.height]).toEqual(["56px", "56px"]);
    expect(circle.backgroundColor).toBe(tokenColour(root(el), "--wt-color-success"));
    const icon = tick(el).querySelector("wt-icon")!;
    expect(icon.getAttribute("name")).toBe("check");
    expect(getComputedStyle(icon).width).toBe("24px");
    expect(getComputedStyle(icon).color).toBe(tokenColour(root(el), "--wt-color-on-success"));
  });

  it("writes what was paid at 30 px and the change in the text colour", async () => {
    const el = await mount({ extraLine: "Give €5.57 in change" });
    const amount = status(el).shadowRoot!.querySelector('[part="amount"]')!;
    expect(getComputedStyle(amount).fontSize).toBe("30px");
    const change = status(el).querySelector("[data-paid-extra]")!;
    expect(getComputedStyle(change).color).toBe(tokenColour(root(el), "--wt-color-text"));
  });

  it("puts what the host gives as the result in the tick and sentence's place, keeping the label and receipt line", async () => {
    const el = await mount(
      { receiptLine: "Own receipt prints when the card goes through" },
      '<p slot="result" data-held>Card payment in progress</p>',
    );
    await el.updateComplete;

    expect(el.querySelector("[data-held]")!.checkVisibility()).toBe(true);
    expect(tick(el)?.checkVisibility() ?? false).toBe(false);
    expect(amountBlock(el).checkVisibility()).toBe(true);
    expect(text(amountBlock(el))).toBe(
      "Guest 2 paid Own receipt prints when the card goes through",
    );
    const line = [...amountBlock(el).querySelectorAll("div")].find(
      (shown) => text(shown) === "Own receipt prints when the card goes through",
    );
    expect(line?.checkVisibility()).toBe(true);
  });

  it("leaves the announcing to what the host gives as the result, and announces the amount itself otherwise", async () => {
    const el = await mount();
    expect(amountBlock(el).getAttribute("role")).toBe("status");

    el.innerHTML = '<p slot="result" role="status">Card payment in progress</p>';
    await expect.poll(() => amountBlock(el).hasAttribute("role")).toBe(false);
  });

  it("insets what the host gives as the result like the list, under the top bar's gap", async () => {
    const el = await mount({}, '<p slot="result" data-held>Card payment in progress</p>');
    const held = getComputedStyle(el.querySelector("[data-held]")!);
    expect([held.marginTop, held.marginLeft, held.marginRight]).toEqual(["16px", "12px", "12px"]);
  });

  it("leaves 18 px between the tick and the label", async () => {
    const el = await mount();
    expect(getComputedStyle(amountBlock(el)).paddingTop).toBe("18px");
  });

  it("puts Next and Back side by side and keeps the tick and amount in view on a landscape phone", async () => {
    const el = await mount();
    const foot = () => root(el).querySelector("wt-foot-button-bar")!;
    const result = () => getComputedStyle(root(el).querySelector(".result")!);
    expect([foot().getAttribute("layout"), result().position]).toEqual([null, "static"]);

    await atViewport(844, 390, async () => {
      await expect.poll(() => foot().getAttribute("layout")).toBe("row");
      expect([foot().getAttribute("layout"), result().position, result().top]).toEqual([
        "row",
        "sticky",
        "0px",
      ]);
    });
    await expect.poll(() => foot().getAttribute("layout")).toBeNull();
  });

  it("shows no change line and no Next when none is given", async () => {
    const el = await mount({ next: null });
    expect(status(el).querySelector("[data-paid-extra]")).toBeNull();
    expect(footButtons(el)).toEqual(["Back to Table 4"]);
  });

  it("offers Back to the table only when the host names it", async () => {
    const el = await mount({ backToTable: null });
    expect(footButtons(el)).toEqual(["Next: Guest 3 · €24.43"]);
  });

  it("offers the payment slip once, with its note, and then says it printed", async () => {
    const printed: string[] = [];
    const slip: PaymentSlipAction = { print: () => printed.push("slip") };
    const el = await mount({ slip });
    expect(text(slipButton(el))).toBe("Print payment slip");
    expect(text(root(el).querySelector("[data-paid-slip-note]"))).toBe(
      "Only if the guest asks. It prints once.",
    );
    slipButton(el)!.shadowRoot!.querySelector("button")!.click();
    expect(printed).toEqual(["slip"]);

    el.slip = { ...slip, state: "queued" };
    await el.updateComplete;
    expect(slipButton(el)).toBeNull();
    expect(root(el).querySelector("[data-paid-slip-printed] button")).toBeNull();
    expect(text(root(el).querySelector("[data-paid-slip-printed]"))).toBe("Slip printed");
    expect(getComputedStyle(root(el).querySelector("[data-paid-slip-printed]")!).color).toBe(
      tokenColour(root(el), "--wt-color-text-muted"),
    );
  });

  it("keeps the slip link and raises the alert when the slip could not print", async () => {
    const el = await mount({ slip: { print: () => {}, state: "failed" } });
    expect(text(slipButton(el))).toBe("Print payment slip");
    expect(slipButton(el)!.disabled).toBe(false);
    expect(text(root(el).querySelector('[role="alert"]'))).toBe(
      "Payment received, but the payment slip could not print.",
    );
  });

  it("offers no slip when the host gives none", async () => {
    const el = await mount();
    expect(slipButton(el)).toBeNull();
    expect(root(el).querySelector("[data-paid-slip-note]")).toBeNull();
  });

  it("sends Next once, and back once from the top bar and once from Back to the table", async () => {
    const el = await mount();
    const heard: string[] = [];
    for (const name of ["paid-next", "paid-back"])
      el.addEventListener(name, () => heard.push(name));
    const press = (label: string) =>
      [...root(el).querySelectorAll<WtButton>("wt-foot-button-bar wt-button")]
        .find((button) => text(button) === label)!
        .shadowRoot!.querySelector("button")!
        .click();
    press("Next: Guest 3 · €24.43");
    expect(heard).toEqual(["paid-next"]);
    topBar(el).shadowRoot!.querySelector("wt-button")!.shadowRoot!.querySelector("button")!.click();
    expect(heard).toEqual(["paid-next", "paid-back"]);
    press("Back to Table 4");
    expect(heard).toEqual(["paid-next", "paid-back", "paid-back"]);
  });

  it("puts keyboard focus on the top bar's back when the host asks", async () => {
    const el = await mount();
    await el.focusBack();
    const back = topBar(el).shadowRoot!.querySelector("wt-button")!;
    expect(deepActive()).toBe(back.shadowRoot!.querySelector("button"));
  });
});
