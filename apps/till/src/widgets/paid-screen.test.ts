import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { html } from "lit";
import { userEvent } from "vitest/browser";
import { deepActive } from "../../test/cash-pay.js";
import { COUNTER_PAID_PANES } from "../../test/counter-paid-pane.js";
import type { WtAmountBlock, WtButton, WtTopBar } from "@waitron/ui";
import {
  cleanupWidgets,
  drawnRange,
  focusThroughTurns,
  linesOf,
  loadPhoneFont,
  measured,
  mountWidget,
  pageAt,
  PHONE_FONT,
  placeGlyphsFractionally,
  resetPage,
  tokenColour,
} from "./test-helpers.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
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
const status = (el: TillPaidScreen) => root(el).querySelector<HTMLElement>('[role="status"]')!;
const amountBlock = (el: TillPaidScreen) =>
  root(el).querySelector<WtAmountBlock>("wt-amount-block")!;
const tick = (el: TillPaidScreen) => root(el).querySelector<HTMLElement>(".large-success-mark")!;
const footButtons = (el: TillPaidScreen) =>
  [...root(el).querySelectorAll<WtButton>("wt-foot-button-bar wt-button")].map((button) =>
    button.textContent!.trim(),
  );
const slipButton = (el: TillPaidScreen) =>
  root(el).querySelector<WtButton>("wt-button[data-print-payment-slip]");
const text = (node: Element | null) => node?.textContent?.replace(/\s+/g, " ").trim();

/** Mounts the screen filling the page, as Pay's full-screen dialog holds it. */
async function mountFull(props: Partial<TillPaidScreen>, inside: string) {
  const el = await mount(props, inside);
  Object.assign(el.parentElement!.style, { position: "fixed", inset: "0" });
  await measured();
  return el;
}

const body = (el: TillPaidScreen) =>
  root(el)
    .querySelector("wt-full-screen-panel")!
    .shadowRoot!.querySelector<HTMLElement>('[part="body"]')!;

async function scrollToEnd(el: TillPaidScreen): Promise<void> {
  const scroller = body(el);
  expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
  scroller.scrollTop = scroller.scrollHeight;
  await measured();
  expect(scroller.scrollTop).toBeGreaterThan(0);
}

const guests = Array.from({ length: 12 }, (_, i) => `<p>Guest ${i + 1}</p>`).join("");

/** Draws the screen in the phone font, so a check of what fits does not measure CI's wider font. */
async function inPhoneFont(el: TillPaidScreen): Promise<void> {
  const face = await loadPhoneFont();
  onTestFinished(() => void document.fonts.delete(face));
  el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
  placeGlyphsFractionally(root(el));
  const buttons = [...root(el).querySelectorAll<WtButton>("wt-button")];
  for (const button of buttons) placeGlyphsFractionally(button.shadowRoot!);
  await measured();
  for (const button of buttons) {
    const control = button.shadowRoot!.querySelector("button")!;
    expect(getComputedStyle(control).fontFamily).toBe(PHONE_FONT);
    expect(getComputedStyle(control).textRendering).toBe("geometricprecision");
  }
}

const footer = (el: TillPaidScreen) =>
  root(el).querySelector("wt-foot-button-bar")!.shadowRoot!.querySelector("footer")!;

/** Where the slip sits: in the result under its receipt line, outside its status, never the foot. */
function slipPlacement(el: TillPaidScreen) {
  const slip = root(el).querySelector<HTMLElement>(
    ".slip, [data-payment-slip-queued], [data-payment-slip-reader]",
  )!;
  const shown = (slip.querySelector("wt-button") ?? slip).getBoundingClientRect();
  const result = root(el).querySelector<HTMLElement>(".result")!;
  const receipt = root(el).querySelector<HTMLSlotElement>('slot[name="receipt"]')!;
  const above = [status(el), ...receipt.assignedElements()].map(
    (line) => line.getBoundingClientRect().bottom,
  );
  const foot = root(el).querySelector("wt-foot-button-bar")!;
  const middle = (box: { left: number; right: number }) => (box.left + box.right) / 2;
  return {
    inResult: slip.parentElement === result,
    afterReceipt: Boolean(receipt.compareDocumentPosition(slip) & Node.DOCUMENT_POSITION_FOLLOWING),
    outsideStatus: !status(el).contains(slip),
    underReceipt: shown.top >= Math.max(...above),
    centred: Math.abs(middle(shown) - middle(result.getBoundingClientRect())) <= 1,
    aboveFoot: slip.getBoundingClientRect().bottom <= foot.getBoundingClientRect().top,
    footButtonsOnly: [...foot.children].every((child) =>
      child.matches(
        "wt-button[data-pay-next], wt-button[data-pay-rest], wt-button[data-pay-close], .form-message, slot[name='message']",
      ),
    ),
  };
}

const PLACED = {
  inResult: true,
  afterReceipt: true,
  outsideStatus: true,
  underReceipt: true,
  centred: true,
  aboveFoot: true,
  footButtonsOnly: true,
};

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
      amountBlock(el),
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
    expect(circle.marginBlockStart).toBe("32px");
    expect(circle.backgroundColor).toBe(tokenColour(root(el), "--wt-color-success"));
    const icon = tick(el).querySelector("wt-icon")!;
    expect(icon.getAttribute("name")).toBe("check");
    expect(getComputedStyle(icon).width).toBe("32px");
    expect(getComputedStyle(icon).color).toBe(tokenColour(root(el), "--wt-color-on-success"));
  });

  it("writes what was paid at 30 px and the change in the text colour", async () => {
    const el = await mount({ extraLine: "Give €5.57 in change" });
    const amount = amountBlock(el).shadowRoot!.querySelector('[part="amount"]')!;
    const next = root(el).querySelector("[data-pay-next]")!;
    expect(getComputedStyle(next.shadowRoot!.querySelector("button")!).fontSize).toBe("16px");
    expect(getComputedStyle(amount).fontSize).toBe("30px");
    const change = amountBlock(el).querySelector("[data-paid-extra]")!;
    expect(getComputedStyle(change).color).toBe(tokenColour(root(el), "--wt-color-text"));
  });

  it("puts what the host gives as the result in the tick and sentence's place, keeping the label and receipt line", async () => {
    const el = await mount(
      {
        heading: "Split equally",
        label: "Guest 2: card at the reader",
        receiptLine: "Separate receipt prints when the card goes through",
      },
      '<p slot="result" data-held>Card payment in progress</p>',
    );
    await el.updateComplete;

    expect(el.querySelector("[data-held]")!.checkVisibility()).toBe(true);
    expect(tick(el)?.checkVisibility() ?? false).toBe(false);
    expect(amountBlock(el).checkVisibility()).toBe(true);
    expect(text(amountBlock(el))).toBe(
      "Guest 2: card at the reader Separate receipt prints when the card goes through",
    );
    const line = [...amountBlock(el).querySelectorAll("div")].find(
      (shown) => text(shown) === "Separate receipt prints when the card goes through",
    );
    expect(line?.checkVisibility()).toBe(true);
    const label = amountBlock(el).shadowRoot!.querySelector('[part="label"]')!;
    const receipt = amountBlock(el).shadowRoot!.querySelector('[part="breakdown"]')!;
    expect(receipt.getBoundingClientRect().top).toBe(label.getBoundingClientRect().bottom);
  });

  it("announces through one status that holds what the host gives as the result and stays as the card goes through", async () => {
    const el = await mount(
      {
        heading: "Split equally",
        label: "Guest 2: card at the reader",
        receiptLine: "Separate receipt prints when the card goes through",
      },
      '<p slot="result" data-held>Card payment in progress</p>',
    );
    const statuses = () => [...root(el).querySelectorAll('[role="status"]')];
    const [announcer] = statuses();
    expect(statuses()).toHaveLength(1);
    expect(announcer!.contains(el.querySelector("[data-held]")!.assignedSlot)).toBe(true);
    expect(text(announcer!)).not.toContain("€24.43 by card");

    Object.assign(el, {
      heading: "Paid",
      label: "Guest 2 paid",
      receiptLine: "Separate receipt sent to Bar",
    });
    el.innerHTML = "";
    await expect
      .poll(() => text(statuses()[0]!))
      .toBe("Guest 2 paid €24.43 by card Separate receipt sent to Bar");
    expect(statuses()).toEqual([announcer]);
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
    const el = await mountFull({}, guests);
    const buttons = () =>
      [...root(el).querySelectorAll("wt-foot-button-bar wt-button")].map((button) =>
        button.getBoundingClientRect(),
      );
    const [next, back] = buttons();
    expect(back!.left).toBe(next!.left);
    expect(back!.top).toBeGreaterThanOrEqual(next!.bottom);

    await pageAt(844, 390);
    onTestFinished(resetPage);
    await expect.poll(() => buttons()[1]!.top - buttons()[0]!.top).toBe(0);
    expect(buttons()[1]!.left).toBeGreaterThanOrEqual(buttons()[0]!.right);
    const amount = () => amountBlock(el).shadowRoot!.querySelector('[part="amount"]')!;
    const tops = () => [tick(el), amount()].map((shown) => shown.getBoundingClientRect().top);
    const before = tops();
    await scrollToEnd(el);
    expect(tops()).toEqual(before);
  });

  it("draws Next first upright and last on a landscape phone", async () => {
    const order = (el: TillPaidScreen) =>
      [...root(el).querySelectorAll("wt-foot-button-bar > wt-button")].map((button) =>
        button.getAttributeNames().find((name) => name.startsWith("data-pay-"))!,
      );
    const el = await mount({ payRest: "Pay the rest" });
    expect(order(el)).toEqual(["data-pay-next", "data-pay-rest", "data-pay-close"]);
    await pageAt(844, 390);
    onTestFinished(resetPage);
    await expect
      .poll(() => order(el))
      .toEqual(["data-pay-rest", "data-pay-close", "data-pay-next"]);
  });

  it.each([
    ["", false],
    [", with a refusal above them", true],
  ] as const)(
    "on a landscape phone in Spanish%s, keeps Pay the rest's words together on its first line beside two more actions, with the slip link in the result's column",
    async (_, refused) => {
      await pageAt(844, 390);
      onTestFinished(resetPage);
      setLocale("es");
      const el = await mountFull(
        {
          next: fill(t("paid.pay_the_rest"), { amount: "43,20\u00a0€" }),
          payRest: t("paid.another_amount"),
          backToTable: fill(t("paid.back_to"), {
            place: "4",
          }),
          slip: { print: () => {} },
          ...(refused ? { refusal: t("deferred_close.unanswered") } : {}),
        },
        guests,
      );
      await inPhoneFont(el);
      const next = root(el).querySelector("[data-pay-next]")!;
      const rest = root(el).querySelector("[data-pay-rest]")!;
      await expect
        .poll(() => next.getBoundingClientRect().top - rest.getBoundingClientRect().top)
        .toBe(0);
      const label = [...next.childNodes].find(
        (node): node is Text => node instanceof Text && node.data.includes("resto"),
      )!;
      const words = document.createRange();
      words.setStart(label, label.data.indexOf("Cobrar"));
      words.setEnd(label, label.data.indexOf("·") + 1);
      expect(new Set([...words.getClientRects()].map((line) => Math.round(line.top))).size).toBe(1);
      const back = root(el).querySelector("[data-pay-close]")!;
      expect(back.getBoundingClientRect().top).toBe(next.getBoundingClientRect().top);
      const slip = root(el).querySelector(".slip")!.getBoundingClientRect();
      const list = root(el).querySelector<HTMLSlotElement>("slot:not([name])")!;
      expect(slip.right).toBeLessThanOrEqual(
        list.assignedElements()[0]!.getBoundingClientRect().left,
      );
      expect(root(el).querySelector(".form-message") !== null).toBe(refused);
      expect(slipPlacement(el)).toEqual(PLACED);
    },
  );

  it.each([
    ["not yet printed", undefined],
    ["failed", "failed"],
  ] as const)(
    "on a landscape phone, gives the buttons the whole foot row and the slip link (%s) a full 44 px tap in the result",
    async (_, state) => {
      await pageAt(844, 390);
      onTestFinished(resetPage);
      const el = await mount({ payRest: "Pay the rest", slip: { print: () => {}, state } });
      const box = (selector: string) => root(el).querySelector(selector)!.getBoundingClientRect();
      await expect.poll(() => box("[data-pay-next]").top - box("[data-pay-rest]").top).toBe(0);
      const style = getComputedStyle(footer(el));
      const inner = footer(el).getBoundingClientRect();
      const buttons = ["[data-pay-rest]", "[data-pay-close]", "[data-pay-next]"].map(box);
      expect(buttons[0]!.left).toBeCloseTo(inner.left + parseFloat(style.paddingLeft), 0);
      expect(buttons[2]!.right).toBeCloseTo(inner.right - parseFloat(style.paddingRight), 0);
      expect(slipButton(el)!.getBoundingClientRect().height).toBe(44);
      expect(slipPlacement(el)).toEqual(PLACED);
    },
  );

  it.each([
    ["en", "offered", undefined],
    ["en", "sent", "queued"],
    ["es", "offered", undefined],
    ["es", "sent", "queued"],
  ] as const)(
    "on a landscape phone in %s, draws the %s slip's text about 30 px under the receipt line's, its tap still 44 px and wholly below the receipt line",
    async (locale, _, state) => {
      await pageAt(844, 390);
      onTestFinished(resetPage);
      setLocale(locale);
      const el = await mount({
        receiptLine: fill(t("paid.receipt_printed"), { printer: "Bar" }),
        payRest: t("paid.another_amount"),
        slip: { print: () => {}, state },
      });
      await inPhoneFont(el);
      const slip = root(el).querySelector<HTMLElement>(
        ".slip wt-button, [data-payment-slip-queued]",
      )!;
      const receipt = [...root(el).querySelectorAll("wt-amount-block [slot='breakdown'] div")].at(
        -1,
      )!;
      const middle = (node: Element) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        const box = range.getBoundingClientRect();
        return (box.top + box.bottom) / 2;
      };
      expect({
        pitch: Math.abs(middle(slip) - middle(receipt) - 30) <= 1,
        tap: slip.getBoundingClientRect().height,
        belowReceipt: slip.getBoundingClientRect().top >= receipt.getBoundingClientRect().bottom,
      }).toEqual({ pitch: true, tap: 44, belowReceipt: true });
    },
  );

  it("on a landscape phone, gives a host's message its own row above the buttons, and the slip link stays in the result", async () => {
    await pageAt(844, 390);
    onTestFinished(resetPage);
    const el = await mount(
      { payRest: "Pay the rest", slip: { print: () => {} } },
      `<div slot="message" class="bill-check"><p role="status">Checking the bills…</p></div>`,
    );
    const box = (selector: string) => root(el).querySelector(selector)!.getBoundingClientRect();
    await expect.poll(() => box("[data-pay-next]").top - box("[data-pay-rest]").top).toBe(0);
    const message = el.querySelector('[slot="message"]')!.getBoundingClientRect();
    expect(message.bottom).toBeLessThanOrEqual(box("[data-pay-next]").top);
    expect(slipPlacement(el)).toEqual(PLACED);
  });

  for (const [turned, from, to] of [
    ["upright to sideways", [390, 844], [844, 390]],
    ["sideways to upright", [844, 390], [390, 844]],
  ] as const) {
    it(`keeps focus on Next when the phone turns ${turned} and back`, async () => {
      await pageAt(from[0], from[1]);
      onTestFinished(resetPage);
      const el = await mount({ payRest: "Pay the rest" });
      expect(await focusThroughTurns(el, "data-pay-next", [to, from])).toEqual([true, true, true]);
    });
  }

  it.each([
    ["en", "Bar printer"],
    ["es", "Barra"],
  ] as const)(
    "on a landscape phone in %s, keeps the result whole below the top bar with a failed slip in it and a refusal in the foot, however far the list scrolls",
    async (locale, printer) => {
      await pageAt(844, 390);
      onTestFinished(resetPage);
      setLocale(locale);
      const receipt = fill(t("paid.own_receipt_sent"), { printer });
      const el = await mountFull(
        {
          sentence: fill(t("paid.in_cash"), { amount: "€30.00" }),
          extraLine: fill(t("paid.change"), { amount: "€5.57" }),
          receiptLine: receipt,
          ...(locale === "es"
            ? { next: fill(t("paid.pay_the_rest"), { amount: "24,43\u00a0€" }) }
            : {}),
          backToTable: fill(t("paid.back_to"), {
            place: "4",
          }),
          slip: { print: () => {}, state: "failed" },
          refusal: t("deferred_close.unanswered"),
        },
        guests,
      );
      await inPhoneFont(el);
      const shown = () => [
        root(el).querySelector(".result")!,
        tick(el),
        amountBlock(el).shadowRoot!.querySelector('[part="amount"]')!,
        amountBlock(el).querySelector("[data-paid-extra]")!,
        [...amountBlock(el).querySelectorAll("div")].find((line) => text(line) === receipt)!,
      ];
      const expectWhole = () => {
        const view = body(el).getBoundingClientRect();
        expect(view.top).toBe(topBar(el).getBoundingClientRect().bottom);
        for (const line of shown()) {
          const box = line.getBoundingClientRect();
          expect([box.top >= view.top, box.bottom <= view.bottom]).toEqual([true, true]);
        }
      };
      expectWhole();
      const [next, back] = ["[data-pay-next]", "[data-pay-close]"].map((selector) =>
        root(el).querySelector(selector)!.getBoundingClientRect(),
      );
      const refusal = root(el).querySelector(".form-message")!.getBoundingClientRect();
      expect(refusal.bottom).toBeLessThanOrEqual(Math.min(next!.top, back!.top));
      expect(slipPlacement(el)).toEqual(PLACED);
      await scrollToEnd(el);
      expectWhole();
    },
  );

  it("puts the slip link under what the host gives as the receipt", async () => {
    const el = await mount(
      { slip: { print: () => {} } },
      `<p slot="receipt" data-receipt>The receipt could not print.</p>`,
    );
    const receipt = el.querySelector("[data-receipt]")!.getBoundingClientRect();
    expect(slipButton(el)!.getBoundingClientRect().top).toBeGreaterThanOrEqual(receipt.bottom);
    expect(slipPlacement(el)).toEqual(PLACED);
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

  it("shows only the print action until the payment slip is queued", async () => {
    const printed: string[] = [];
    const slip: PaymentSlipAction = { print: () => printed.push("slip") };
    const el = await mount({ slip });
    expect(text(slipButton(el))).toBe("Print payment slip");
    expect(slipButton(el)!.variant).toBe("link");
    expect(slipPlacement(el)).toEqual(PLACED);
    expect(slipButton(el)!.getBoundingClientRect().height).toBe(44);
    expect(getComputedStyle(root(el).querySelector(".slip")!).marginTop).toBe("2px");
    slipButton(el)!.shadowRoot!.querySelector("button")!.click();
    expect(printed).toEqual(["slip"]);

    el.slip = { ...slip, state: "queued" };
    await el.updateComplete;
    expect(slipButton(el)).toBeNull();
    expect(root(el).querySelector("[data-payment-slip-queued] button")).toBeNull();
    expect(text(root(el).querySelector("[data-payment-slip-queued]"))).toBe(
      "Slip sent to the printer",
    );
    expect(slipPlacement(el)).toEqual(PLACED);
    expect(getComputedStyle(root(el).querySelector("[data-payment-slip-queued]")!).color).toBe(
      tokenColour(root(el), "--wt-color-text-muted"),
    );
  });

  it("keeps keyboard focus on Print payment slip while it sends and after it fails, then on Slip sent to the printer", async () => {
    const printed: string[] = [];
    const slip: PaymentSlipAction = { print: () => printed.push("slip") };
    const el = await mount({ slip });
    const onSlip = () => deepActive()?.getRootNode() === slipButton(el)?.shadowRoot;
    const show = async (state: PaymentSlipAction["state"]) => {
      el.slip = { ...slip, state };
      await el.updateComplete;
      await slipButton(el)?.updateComplete;
      // Chromium moves focus off a control disabled under it only at the next frame.
      await measured();
    };
    slipButton(el)!.focus();
    expect(onSlip()).toBe(true);

    await userEvent.keyboard("{Enter}");
    expect(printed).toEqual(["slip"]);
    await show("sending");
    expect(onSlip()).toBe(true);
    await userEvent.keyboard("{Enter}");
    expect(printed).toEqual(["slip"]);

    await show("failed");
    expect(onSlip()).toBe(true);
    await userEvent.keyboard("{Enter}");
    expect(printed).toEqual(["slip", "slip"]);
    await show("sending");
    expect(onSlip()).toBe(true);

    await show("queued");
    expect(deepActive()).toBe(root(el).querySelector("[data-payment-slip-queued]"));
  });

  it("leaves focus where it is when the slip is sent while focus is elsewhere", async () => {
    const slip: PaymentSlipAction = { print: () => {} };
    const el = await mount({ slip });
    const back = topBar(el).shadowRoot!.querySelector<WtButton>("wt-button")!;
    back.focus();
    el.slip = { ...slip, state: "queued" };
    await el.updateComplete;
    await measured();
    expect(topBar(el).shadowRoot!.activeElement).toBe(back);
  });

  it.each([
    ["en", "The card reader prints the slip"],
    ["es", "El lector imprime el justificante"],
  ] as const)(
    "in %s, says the reader prints the slip, on one line of a 390 px phone, when the box answers that the reader is set to print its own",
    async (locale, words) => {
      await pageAt(390, 844);
      onTestFinished(resetPage);
      setLocale(locale);
      const slip: PaymentSlipAction = { print: () => {} };
      const el = await mount({ slip });
      await inPhoneFont(el);
      slipButton(el)!.focus();
      el.slip = { ...slip, state: "reader" };
      await el.updateComplete;
      await measured();
      const line = root(el).querySelector<HTMLElement>("[data-payment-slip-reader]")!;
      expect(linesOf(drawnRange(line, words))).toBe(1);
      expect(slipButton(el)).toBeNull();
      expect(root(el).querySelector("[data-payment-slip-queued]")).toBeNull();
      expect([text(line), line.getAttribute("role"), getComputedStyle(line).color]).toEqual([
        words,
        "status",
        tokenColour(root(el), "--wt-color-text-muted"),
      ]);
      expect(slipPlacement(el)).toEqual(PLACED);
      expect(deepActive()).toBe(line);
    },
  );

  it.each([
    ["en", (): string => "Print payment slip", (): string => "The payment slip could not print."],
    ["es", (): string => t("payment_slip.request"), (): string => t("payment_slip.print_failed")],
  ] as const)(
    "in %s, says the slip could not print on the refusal line above the buttons and keeps the slip link",
    async (locale, link, refusal) => {
      setLocale(locale);
      const printed: string[] = [];
      const el = await mount({ slip: { print: () => printed.push("slip"), state: "failed" } });
      const alerts = [...root(el).querySelectorAll('[role="alert"]')];
      expect(alerts.map(text)).toEqual([refusal()]);
      const line = alerts[0]!;
      expect(line.classList.contains("form-message")).toBe(true);
      expect(line.closest(".result")).toBeNull();
      expect(line.parentElement!.localName).toBe("wt-foot-button-bar");
      expect(getComputedStyle(line).textAlign).toBe("start");
      expect(getComputedStyle(line).color).toBe(tokenColour(root(el), "--wt-color-danger"));
      const next = root(el).querySelector("[data-pay-next]")!;
      expect(line.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(text(root(el).querySelector(".result > .slip"))).toBe(link());
      expect(slipPlacement(el)).toEqual(PLACED);
      expect(slipButton(el)!.disabled).toBe(false);
      slipButton(el)!.shadowRoot!.querySelector("button")!.click();
      expect(printed).toEqual(["slip"]);
    },
  );

  /** Every alert the foot shows: the screen's own and any the host slots above the buttons. */
  const footAlerts = (el: TillPaidScreen) => [
    ...root(el).querySelectorAll('[role="alert"]'),
    ...el.querySelectorAll('[slot="message"][role="alert"], [slot="message"] [role="alert"]'),
  ];

  it.each(["en", "es"] as const)(
    "in %s, says the host's refusal and its link, then that the slip could not print, on one refusal line",
    async (locale) => {
      setLocale(locale);
      const words = t("deferred_close.unanswered");
      const el = await mount({
        refusal: html`${words} <a href="/recovery/fiscal-conflict">Open recovery</a>`,
        slip: { print: () => {}, state: "failed" },
      });
      const alerts = footAlerts(el);
      expect(alerts.map(text)).toEqual([
        `${words} Open recovery ${t("payment_slip.print_failed")}`,
      ]);
      expect(alerts[0]!.classList.contains("form-message")).toBe(true);
      expect(alerts[0]!.parentElement!.localName).toBe("wt-foot-button-bar");
      expect(text(root(el).querySelector(".result > .slip"))).toBe(t("payment_slip.request"));
      expect(slipPlacement(el)).toEqual(PLACED);
    },
  );

  it("says the host's refusal alone on the refusal line while the slip has not failed", async () => {
    for (const state of [undefined, "sending", "queued"] as const) {
      const el = await mount({ refusal: "Not allowed here.", slip: { print: () => {}, state } });
      expect(footAlerts(el).map(text)).toEqual(["Not allowed here."]);
      cleanupWidgets();
    }
    const el = await mount({ refusal: "Not allowed here." });
    expect(footAlerts(el).map(text)).toEqual(["Not allowed here."]);
  });

  it("offers no slip when the host gives none", async () => {
    const el = await mount();
    expect(slipButton(el)).toBeNull();
    expect(root(el).querySelector(".slip, [data-payment-slip-queued]")).toBeNull();
    expect(root(el).querySelector('wt-foot-button-bar > [slot="link"]')).toBeNull();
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

  it("docked beside the counter's order on a screen 800 px tall or less, shrinks the tick to a tap target with a 30 px check", async () => {
    await pageAt(1280, 800);
    onTestFinished(resetPage);
    const el = await mount();
    el.toggleAttribute("data-counter-paid", true);
    el.toggleAttribute("data-counter-docked", true);
    await measured();
    const circle = tick(el).getBoundingClientRect();
    expect([circle.width, circle.height]).toEqual([44, 44]);
    expect(getComputedStyle(tick(el)).marginBlockStart).toBe("8px");
    const icon = tick(el).querySelector("wt-icon")!.getBoundingClientRect();
    expect([icon.width, icon.height]).toEqual([30, 30]);

    await pageAt(1280, 801);
    await expect.poll(() => tick(el).getBoundingClientRect().width).toBe(56);
  });

  it("docked in the Counter's pane at 1024x768 in Spanish with three actions and a refusal, puts the slip link in the result under the receipt line at the full 44 px tap height, and the refusal above the buttons", async () => {
    const { pane } = COUNTER_PAID_PANES.find(({ window }) => window.height === 768)!;
    await pageAt(1024, 768);
    onTestFinished(resetPage);
    setLocale("es");
    const el = await mount({
      next: t("paid.items_next_guest"),
      payRest: fill(t("paid.pay_the_rest"), { amount: "43,20\u00a0€" }),
      backToTable: fill(t("paid.counter_back_order"), {
        place: fill(t("find_page.order_number"), { number: "12" }),
      }),
      slip: { print: () => {} },
      refusal: t("deferred_close.unanswered"),
    });
    el.toggleAttribute("data-counter-paid", true);
    el.toggleAttribute("data-counter-docked", true);
    Object.assign(el.parentElement!.style, {
      position: "fixed",
      insetInlineStart: `${pane.left}px`,
      insetBlockStart: `${pane.top}px`,
      inlineSize: `${pane.width}px`,
      blockSize: `${pane.height}px`,
    });
    await inPhoneFont(el);
    const box = (selector: string) => root(el).querySelector(selector)!.getBoundingClientRect();
    expect({
      footWidth: footer(el).getBoundingClientRect().width,
      slipInsidePane:
        box(".slip").left >= pane.left && box(".slip").right <= pane.left + pane.width,
      tap: slipButton(el)!.getBoundingClientRect().height,
      refusalAboveButtons:
        box(".form-message").bottom <=
        Math.min(
          ...["[data-pay-next]", "[data-pay-rest]", "[data-pay-close]"].map((at) => box(at).top),
        ),
      placement: slipPlacement(el),
    }).toEqual({
      footWidth: pane.width,
      slipInsidePane: true,
      tap: 44,
      refusalAboveButtons: true,
      placement: PLACED,
    });
  });
});
