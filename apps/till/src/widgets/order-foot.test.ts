import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtButton } from "@waitron/ui";
import {
  cleanupWidgets,
  loadPhoneFont,
  mountWidget,
  PHONE_FONT,
  placeGlyphsFractionally,
} from "./test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import "./order-foot.test-helpers.js";
import type { TestOrderFoot as TillOrderFoot } from "./order-foot.test-helpers.js";

let originalLocale = currentLocale();

beforeEach(() => {
  originalLocale = currentLocale();
  setLocale("en-GB");
});

afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const FULL: Partial<TillOrderFoot> = { menu: true, payAmount: "59.00", sendCount: 5 };

const buttons = (el: TillOrderFoot) => [
  ...el.shadowRoot!.querySelectorAll<WtButton>("wt-foot-button-bar > wt-button"),
];
const button = (el: TillOrderFoot, kind: "menu" | "pay" | "send") =>
  el.shadowRoot!.querySelector<WtButton>(`wt-button[data-foot="${kind}"]`);
const inner = (b: WtButton) => b.shadowRoot!.querySelector("button")!;
const words = (b: WtButton) => b.textContent!.replace(/\s+/g, " ").trim();
/** The rows a button's words sit on, by where each word's box starts. */
function lines(b: WtButton): number {
  const tops = new Set<number>();
  const walker = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) if (rect.width > 0) tops.add(Math.round(rect.top));
  }
  return tops.size;
}

describe.each([
  ["en-GB", ["Menu", "Pay €59.00", "Send 5"]],
  ["es-ES", ["Carta", "Cobrar 59,00 €", "Enviar 5"]],
] as const)("in %s", (locale, expected) => {
  it("draws Menu, Pay and Send, left to right, with their words as their names", async () => {
    setLocale(locale);
    const { el } = await mountWidget<TillOrderFoot>("test-order-foot", FULL);
    const drawn = buttons(el);
    expect(drawn.map((b) => b.dataset.foot)).toEqual(["menu", "pay", "send"]);
    expect(drawn.map(words)).toEqual(expected);
    for (const b of drawn) expect(b.getAttribute("aria-label")).toBeNull();
  });
});

it("follows a language change while shown", async () => {
  const { el } = await mountWidget<TillOrderFoot>("test-order-foot", FULL);
  setLocale("es-ES");
  await el.updateComplete;
  expect(buttons(el).map(words)).toEqual(["Carta", "Cobrar 59,00 €", "Enviar 5"]);
});

it("draws Menu with an up chevron before the word, outlined", async () => {
  const { el } = await mountWidget<TillOrderFoot>("test-order-foot", FULL);
  const menu = button(el, "menu")!;
  expect(menu.icon).toBe("chevron-up");
  expect(menu.variant).toBe("secondary");
});

it("draws the amount on Pay in its own span", async () => {
  const { el } = await mountWidget<TillOrderFoot>("test-order-foot", FULL);
  const amount = button(el, "pay")!.querySelector<HTMLElement>(".foot-amount")!;
  expect(amount.textContent).toBe("€59.00");
  const style = getComputedStyle(amount);
  expect(style.fontVariantNumeric).toBe("tabular-nums");
  expect(style.fontWeight).toBe("500");
});

it("keeps Pay and Send their widths while Pay's amount is out, the amount hidden from sight and from screen readers", async () => {
  const { el } = await mountWidget<TillOrderFoot>("test-order-foot", FULL);
  const pay = button(el, "pay")!;
  const widths = () => [pay.offsetWidth, button(el, "send")!.offsetWidth];
  const shown = widths();

  el.payAmountPending = true;
  await el.updateComplete;

  expect(pay.querySelector(".foot-amount")).toBeNull();
  const held = pay.querySelector<HTMLElement>(".foot-amount-held")!;
  expect(held.checkVisibility({ visibilityProperty: true })).toBe(false);
  expect(held.getAttribute("aria-hidden")).toBe("true");
  expect(widths()).toEqual(shown);
});

it("leaves Menu out when the screen says the menu is beside the order", async () => {
  const { el } = await mountWidget<TillOrderFoot>("test-order-foot", { ...FULL, menu: false });
  expect(buttons(el).map((b) => b.dataset.foot)).toEqual(["pay", "send"]);
});

it("leaves Pay out with no amount", async () => {
  const { el } = await mountWidget<TillOrderFoot>("test-order-foot", { ...FULL, payAmount: null });
  expect(buttons(el).map((b) => b.dataset.foot)).toEqual(["menu", "send"]);
});

it("leaves Send out with no count", async () => {
  const { el } = await mountWidget<TillOrderFoot>("test-order-foot", { ...FULL, sendCount: null });
  expect(buttons(el).map((b) => b.dataset.foot)).toEqual(["menu", "pay"]);
});

it("draws Pay outlined, enabled or disabled, as the frames draw it", async () => {
  const { el } = await mountWidget<TillOrderFoot>("test-order-foot", FULL);
  expect(button(el, "pay")!.variant).toBe("secondary");
  expect(button(el, "pay")!.disabled).toBe(false);
  el.payDisabled = true;
  await el.updateComplete;
  expect(button(el, "pay")!.variant).toBe("secondary");
  expect(button(el, "pay")!.disabled).toBe(true);
});

it("draws Send filled, growing into the rest of the row, with the send-all hook", async () => {
  const { el } = await mountWidget<TillOrderFoot>("test-order-foot", FULL);
  const send = button(el, "send")!;
  expect(send.variant).toBe("primary");
  expect(send.disabled).toBe(false);
  expect(send.dataset.draftAction).toBe("send-all");
  expect(getComputedStyle(send).flexGrow).toBe("1");
  const row = el
    .shadowRoot!.querySelector("wt-foot-button-bar")!
    .shadowRoot!.querySelector(".actions")!
    .getBoundingClientRect();
  const sent = send.getBoundingClientRect();
  expect(sent.right).toBeCloseTo(row.right, 0);
  expect(sent.top).toBe(button(el, "pay")!.getBoundingClientRect().top);
  expect(sent.height).toBe(52);
});

it.each([
  ["en-GB", "Send"],
  ["es-ES", "Enviar"],
] as const)(
  "reads %s's plain Send, quiet and disabled, with nothing to send",
  async (locale, word) => {
    setLocale(locale);
    const { el } = await mountWidget<TillOrderFoot>("test-order-foot", { ...FULL, sendCount: 0 });
    const send = button(el, "send")!;
    expect(words(send)).toBe(word);
    expect(send.variant).toBe("secondary");
    expect(send.disabled).toBe(true);
  },
);

it("draws Send quiet and disabled when the screen disables it", async () => {
  const { el } = await mountWidget<TillOrderFoot>("test-order-foot", {
    ...FULL,
    sendDisabled: true,
  });
  const send = button(el, "send")!;
  expect(words(send)).toBe("Send 5");
  expect(send.variant).toBe("secondary");
  expect(send.disabled).toBe(true);
});

describe("on a 390 px phone", () => {
  let size: [number, number];
  beforeEach(async () => {
    size = [innerWidth, innerHeight];
    await page.viewport(390, 844);
  });
  afterEach(async () => {
    await page.viewport(...size);
  });

  it.each(["es-ES", "en-GB"] as const)(
    "keeps each word of the %s foot on one line while Send shows its spinner",
    async (locale) => {
      setLocale(locale);
      const face = await loadPhoneFont();
      onTestFinished(() => void document.fonts.delete(face));
      const { el } = await mountWidget<TillOrderFoot>("test-order-foot", {
        menu: true,
        payAmount: "2.50",
        sendCount: 1,
      });
      el.style.setProperty("--wt-font-family", PHONE_FONT);
      placeGlyphsFractionally(el.shadowRoot!);
      for (const b of buttons(el)) placeGlyphsFractionally(b.shadowRoot!);
      await document.fonts.ready;
      expect(getComputedStyle(buttons(el)[0]!).fontFamily).toBe(PHONE_FONT);
      const heights = () => buttons(el).map((b) => b.getBoundingClientRect().height);
      const still = heights();
      expect(buttons(el).map(lines)).toEqual([1, 1, 1]);

      el.sendLoading = true;
      await el.updateComplete;
      await button(el, "send")!.updateComplete;

      expect(inner(button(el, "send")!).querySelector("wt-spinner")).not.toBeNull();
      expect(buttons(el).map(lines)).toEqual([1, 1, 1]);
      expect(heights()).toEqual(still);
    },
  );
});

describe("taps", () => {
  const listen = () => {
    const seen = { menu: vi.fn(), pay: vi.fn(), send: vi.fn() };
    // Listened on the page, so each event must leave the widget's shadow root.
    document.addEventListener("order-foot-menu", seen.menu);
    document.addEventListener("order-foot-pay", seen.pay);
    document.addEventListener("order-foot-send", seen.send);
    cleanups.push(() => {
      document.removeEventListener("order-foot-menu", seen.menu);
      document.removeEventListener("order-foot-pay", seen.pay);
      document.removeEventListener("order-foot-send", seen.send);
    });
    return seen;
  };
  const cleanups: (() => void)[] = [];
  afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  });

  it.each(["menu", "pay", "send"] as const)("a tap on %s fires its event once", async (kind) => {
    const { el } = await mountWidget<TillOrderFoot>("test-order-foot", FULL);
    const seen = listen();
    await userEvent.click(inner(button(el, kind)!));
    expect(seen[kind]).toHaveBeenCalledTimes(1);
    const others = (["menu", "pay", "send"] as const).filter((k) => k !== kind);
    for (const other of others) expect(seen[other]).not.toHaveBeenCalled();
  });

  it("fires nothing while busy", async () => {
    const { el } = await mountWidget<TillOrderFoot>("test-order-foot", { ...FULL, busy: true });
    const seen = listen();
    for (const kind of ["menu", "pay", "send"] as const) {
      const b = button(el, kind)!;
      expect(b.disabled).toBe(true);
      // A script click reaches the handler even on a disabled control's host.
      b.click();
      inner(b).click();
    }
    expect(seen.menu).not.toHaveBeenCalled();
    expect(seen.pay).not.toHaveBeenCalled();
    expect(seen.send).not.toHaveBeenCalled();
  });

  it("a disabled Pay fires nothing", async () => {
    const { el } = await mountWidget<TillOrderFoot>("test-order-foot", {
      ...FULL,
      payDisabled: true,
    });
    const seen = listen();
    expect(button(el, "pay")!.disabled).toBe(true);
    button(el, "pay")!.click();
    expect(seen.pay).not.toHaveBeenCalled();
  });

  it("a disabled Send fires nothing", async () => {
    const { el } = await mountWidget<TillOrderFoot>("test-order-foot", { ...FULL, sendCount: 0 });
    const seen = listen();
    button(el, "send")!.click();
    expect(seen.send).not.toHaveBeenCalled();
  });
});
