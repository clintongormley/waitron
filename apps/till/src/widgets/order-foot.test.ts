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

const FULL: Partial<TillOrderFoot> = { payAmount: "59.00", sendCount: 5 };

const buttons = (el: TillOrderFoot) => [
  ...el.shadowRoot!.querySelectorAll<WtButton>("wt-foot-button-bar > wt-button"),
];
const button = (el: TillOrderFoot, kind: "pay" | "send") =>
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
  ["en-GB", ["Pay €59.00", "Send 5"]],
  ["es-ES", ["Cobrar 59,00 €", "Enviar 5"]],
] as const)("in %s", (locale, expected) => {
  it("draws Pay and Send, left to right, with their words as their names", async () => {
    setLocale(locale);
    const { el } = await mountWidget<TillOrderFoot>("test-order-foot", FULL);
    const drawn = buttons(el);
    expect(drawn.map((b) => b.dataset.foot)).toEqual(["pay", "send"]);
    expect(drawn.map(words)).toEqual(expected);
    for (const b of drawn) expect(b.getAttribute("aria-label")).toBeNull();
  });
});

it("follows a language change while shown", async () => {
  const { el } = await mountWidget<TillOrderFoot>("test-order-foot", FULL);
  setLocale("es-ES");
  await el.updateComplete;
  expect(buttons(el).map(words)).toEqual(["Cobrar 59,00 €", "Enviar 5"]);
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

it("leaves Pay out with no amount", async () => {
  const { el } = await mountWidget<TillOrderFoot>("test-order-foot", { ...FULL, payAmount: null });
  expect(buttons(el).map((b) => b.dataset.foot)).toEqual(["send"]);
});

it("leaves Send out with no count", async () => {
  const { el } = await mountWidget<TillOrderFoot>("test-order-foot", { ...FULL, sendCount: null });
  expect(buttons(el).map((b) => b.dataset.foot)).toEqual(["pay"]);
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

it("draws Send filled, with the wider share of the row, with the send-all hook", async () => {
  const { el } = await mountWidget<TillOrderFoot>("test-order-foot", FULL);
  const send = button(el, "send")!;
  expect(send.variant).toBe("primary");
  expect(send.disabled).toBe(false);
  expect(send.dataset.draftAction).toBe("send-all");
  expect(getComputedStyle(send).flexGrow).toBe("1.3");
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
      expect(buttons(el).map(lines)).toEqual([1, 1]);

      el.sendLoading = true;
      await el.updateComplete;
      await button(el, "send")!.updateComplete;

      expect(inner(button(el, "send")!).querySelector("wt-spinner")).not.toBeNull();
      expect(buttons(el).map(lines)).toEqual([1, 1]);
      expect(heights()).toEqual(still);
    },
  );
});

describe("taps", () => {
  const listen = () => {
    const seen = { pay: vi.fn(), send: vi.fn() };
    // Listened on the page, so each event must leave the widget's shadow root.
    document.addEventListener("order-foot-pay", seen.pay);
    document.addEventListener("order-foot-send", seen.send);
    cleanups.push(() => {
      document.removeEventListener("order-foot-pay", seen.pay);
      document.removeEventListener("order-foot-send", seen.send);
    });
    return seen;
  };
  const cleanups: (() => void)[] = [];
  afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  });

  it.each(["pay", "send"] as const)("a tap on %s fires its event once", async (kind) => {
    const { el } = await mountWidget<TillOrderFoot>("test-order-foot", FULL);
    const seen = listen();
    await userEvent.click(inner(button(el, kind)!));
    expect(seen[kind]).toHaveBeenCalledTimes(1);
    const others = (["pay", "send"] as const).filter((k) => k !== kind);
    for (const other of others) expect(seen[other]).not.toHaveBeenCalled();
  });

  it("fires nothing while busy", async () => {
    const { el } = await mountWidget<TillOrderFoot>("test-order-foot", { ...FULL, busy: true });
    const seen = listen();
    for (const kind of ["pay", "send"] as const) {
      const b = button(el, kind)!;
      expect(b.disabled).toBe(true);
      // A script click reaches the handler even on a disabled control's host.
      b.click();
      inner(b).click();
    }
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

describe("the foot of a bill with nothing left to pay", () => {
  /** The full invoice a bill closes as. */
  const invoice = {
    ...{ name: "Acme SL", delivery: null, receiptAllowed: true, readOnly: false },
    ...{ onChange: vi.fn(), onReceipt: vi.fn() },
  };
  const closing = (over: object = {}) => ({
    print: true,
    email: true,
    waiting: false,
    onPress: vi.fn(),
    ...over,
  });
  const mountClosing = async (over: object = {}, props: Partial<TillOrderFoot> = {}) => {
    const closes = closing(over);
    const { el } = await mountWidget<TillOrderFoot>("test-order-foot", {
      ...{ payAmount: "0.00", sendCount: 0 },
      ...{ closes, ...props },
    });
    return { el, closes };
  };
  const said = (el: TillOrderFoot) => el.shadowRoot!.querySelector("[data-receipt-no-way]");

  it.each([
    [
      {},
      [
        ["print", "Print receipt", "primary"],
        ["email", "Email receipt", "secondary"],
      ],
    ],
    [
      { invoice },
      [
        ["print", "Print invoice", "primary"],
        ["email", "Email invoice", "secondary"],
      ],
    ],
    [{ print: false }, [["email", "Email receipt", "primary"]]],
    [{ email: false }, [["print", "Print receipt", "primary"]]],
    [{ print: false, email: false }, [["close", "Close bill", "primary"]]],
    ...["receipt", "invoice"].map((correction): [object, string[][]] => [
      { correction },
      [
        ["print", `Print corrected ${correction}`, "primary"],
        ["email", `Email corrected ${correction}`, "secondary"],
      ],
    ]),
    [
      { correction: "new" },
      [
        ["print", "Print invoice", "primary"],
        ["email", "Email invoice", "secondary"],
      ],
    ],
    [{ correction: "receipt", print: false }, [["email", "Email corrected receipt", "primary"]]],
    [{ correction: "receipt", print: false, email: false }, [["close", "Close bill", "primary"]]],
    [
      { correction: "unchanged", print: false, email: false },
      [["close", "Close, no changes", "secondary"]],
    ],
  ])("draws %o in place of Pay and Send", async (over, expected) => {
    const { el, closes } = await mountClosing(over);
    const drawn = buttons(el);
    expect(drawn.map((b) => [b.dataset.foot!.replace("close-", ""), words(b), b.variant])).toEqual(
      expected,
    );
    expect(said(el)?.textContent?.trim()).toBe(
      expected[0]![1] === "Close bill" ? "The receipt cannot be printed or emailed." : undefined,
    );
    for (const b of drawn) await userEvent.click(b);
    expect(closes.onPress.mock.calls).toEqual(expected.map(([way]) => [way]));
  });

  it.each([
    [{ invoice }, "The invoice cannot be printed or emailed."],
    [{ correction: "new" }, "The invoice cannot be printed or emailed."],
    [
      { correction: "invoice" },
      "This device cannot print the invoice correction, and it cannot be emailed.",
    ],
  ])("says which document can go no way: %o", async (over, words) => {
    const { el } = await mountClosing({ ...over, print: false, email: false });
    expect(said(el)?.textContent?.trim()).toBe(words);
  });

  it.each([
    [{ waiting: true }, {}],
    [{}, { busy: true }],
  ])("starts nothing while %o %o", async (over, props) => {
    const { el, closes } = await mountClosing(over, props);
    expect(buttons(el).map((b) => b.disabled)).toEqual([true, true]);
    for (const b of buttons(el)) b.click();
    expect(closes.onPress).not.toHaveBeenCalled();
  });

  it.each(
    ["en-GB", "es-ES", "ca-ES", "gl-ES", "eu-ES"].flatMap((locale) => [
      [locale, "a receipt", null] as const,
      [locale, "a full invoice", invoice] as const,
    ]),
  )(
    "fits the pair at 390 in at most two lines each, Basque's in three, the first wider (%s, %s)",
    async (locale, _, closesAs) => {
      setLocale(locale);
      await page.viewport(390, 844);
      const { el } = await mountClosing({ invoice: closesAs });
      const [print, email] = buttons(el);
      const most = locale === "eu-ES" ? 3 : 2;
      expect(Math.max(lines(print!), lines(email!))).toBeLessThanOrEqual(most);
      expect(print!.offsetWidth).toBeGreaterThan(email!.offsetWidth);
      for (const b of [print!, email!])
        expect(inner(b).scrollWidth).toBeLessThanOrEqual(inner(b).clientWidth);
    },
  );

  it.each(
    ["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"].flatMap((locale) =>
      ["receipt", "invoice"].map((correction) => [locale, correction]),
    ),
  )("fits the corrected pair at 390 in at most two lines each (%s, %s)", async (locale, what) => {
    setLocale(locale);
    await page.viewport(390, 844);
    const { el } = await mountClosing({ correction: what });
    for (const b of buttons(el)) {
      expect(lines(b)).toBeLessThanOrEqual(2);
      expect(inner(b).scrollWidth).toBeLessThanOrEqual(inner(b).clientWidth);
    }
  });
});
