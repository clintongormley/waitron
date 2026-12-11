import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { page } from "vitest/browser";
import { render } from "lit";
import { COUNTRY_PACKS, guestBillLabelsFor } from "@waitron/country-packs";
import { formatMoney } from "@waitron/shared";
import { currentLocale, fill, setLocale } from "../i18n/t.js";
import type { GuestBillView } from "../state/guest-bill.js";
import { GUEST_START, guestBillHeading, guestBillPanel } from "./bill-pay-guest.js";
import type { GuestShare } from "./guest-share.js";
import {
  cleanupWidgets,
  focusThroughTurns,
  linesOf,
  measured,
  mountWidget,
  pageAt,
  resetPage,
  usePhoneFont,
} from "./test-helpers.js";
import "./guest-bill.js";
import type { TillGuestBill } from "./guest-bill.js";

const originalLocale = currentLocale();
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const view: GuestBillView = {
  venueName: "Casa Delgado",
  table: "4",
  shownAt: "2026-11-26T22:04:00.000Z",
  languages: ["en-GB", "es-ES", "ca-ES"],
  language: "en-GB",
  rows: [],
  billDiscounts: [],
  total: "73.30",
  failed: false,
};
const first: GuestShare = { amount: "24.44", guest: 1, guests: 3, opens: null };

/** Mounts a guest's share with a host that holds the custom amount's step and the language, as Pay
 * does. */
async function mount(share: Partial<GuestShare> = {}, over: Partial<GuestBillView> = {}) {
  const { el } = await mountWidget<TillGuestBill>("till-guest-bill", {
    view: { ...view, ...over },
    tipOffered: true,
    share: { ...first, ...share },
  });
  const heard: unknown[] = [];
  el.addEventListener("guest-bill-custom-step", (event) => {
    el.customStep = (event as CustomEvent<{ custom: boolean }>).detail.custom;
  });
  el.addEventListener("guest-bill-tip-done", (event) => heard.push((event as CustomEvent).detail));
  el.addEventListener("guest-bill-done", () => heard.push("no tip"));
  return { el, heard };
}

const root = (el: TillGuestBill) => el.shadowRoot!;
const text = (el: TillGuestBill, selector: string) =>
  root(el).querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim();
const inner = (el: TillGuestBill, selector: string) =>
  root(el).querySelector(selector)!.shadowRoot!.querySelector("button")!;
async function press(el: TillGuestBill, selector: string) {
  inner(el, selector).click();
  await el.updateComplete;
}
async function type(el: TillGuestBill, keys: string) {
  for (const key of keys) {
    root(el)
      .querySelector("till-numeric-pad")!
      .shadowRoot!.querySelector<HTMLElement>(`[data-key="${key === "\b" ? "backspace" : key}"]`)!
      .click();
    await el.updateComplete;
  }
}
const field = (el: TillGuestBill) =>
  root(el).querySelector("wt-price-input")!.shadowRoot!.querySelector("input")!;
async function setShare(el: TillGuestBill, share: Partial<GuestShare>) {
  el.share = { ...el.share!, ...share };
  await el.updateComplete;
}

/** Each tile as "label amount", the chosen one marked with a star. */
const tiles = (el: TillGuestBill) =>
  [...root(el).querySelectorAll("[data-guest-tip], [data-guest-custom]")].map((tile) => {
    const part = (name: string) =>
      tile.shadowRoot!.querySelector(`[part="${name}"]`)?.textContent?.trim() ?? "";
    const pressed = tile.shadowRoot!.querySelector("button")!.getAttribute("aria-pressed");
    return `${pressed === "true" ? "*" : ""}${part("label")} ${part("hint")}`.trim();
  });
const PLAIN = ["5% €1.22", "10% €2.44", "15% €3.67", "Custom amount"];
type FootButton = HTMLElement & { variant: string; disabled: boolean };
const foot = (el: TillGuestBill) =>
  [...root(el).querySelectorAll<FootButton>("wt-foot-button-bar wt-button")].map(
    ({ textContent, variant, disabled }) => [textContent!.trim(), variant, disabled],
  );
const DONE = "Done · hand back to your waiter";
const NO_TIP = "No tip · hand back to your waiter";
const doneOn = (el: TillGuestBill) => !inner(el, "[data-guest-tip-done]").disabled;

describe("a guest's share", () => {
  it("shows the venue, the share, whose it is and the tips worked out on it", async () => {
    const { el } = await mount();
    expect(text(el, "[data-guest-venue]")).toBe("Casa Delgado");
    expect(text(el, "h2")).toBe("Your share");
    expect(text(el, "[data-guest-when]")).toBe("Table 4 · Guest 1 of 3 · bill €73.30");
    expect(text(el, "wt-amount-block")).toBe("€24.44");
    expect(text(el, "[data-guest-share-tip]")).toBe("Leave a tip?");
    expect(tiles(el)).toEqual(PLAIN);
    expect(text(el, "[data-guest-skip]")).toBe("Skip ›");
    expect(root(el).querySelector("[data-guest-total], [data-guest-row]")).toBeNull();
    expect(root(el).querySelector("wt-full-screen-panel")!.bodyLabel).toBe("Your share");
  });

  it("keeps Done off above No tip until a tip is chosen, then hands back with it", async () => {
    const { el, heard } = await mount();
    expect(foot(el)).toEqual([
      [DONE, "secondary", true],
      [NO_TIP, "secondary", false],
    ]);
    await press(el, '[data-guest-tip="10"]');
    expect(tiles(el)).toEqual(["5% €1.22", "*10% €2.44", "15% €3.67", "Custom amount"]);
    expect(foot(el)).toEqual([
      [DONE, "primary", false],
      [NO_TIP, "secondary", false],
    ]);
    await press(el, "[data-guest-tip-done]");
    expect(heard).toEqual([{ amount: "2.44", percent: 10 }]);
  });

  it("leaves the bill out of the line while its total is unknown", async () => {
    const { el } = await mount({}, { total: null });
    expect(text(el, "[data-guest-when]")).toBe("Table 4 · Guest 1 of 3");
  });

  it.each([
    [844, 390],
    [390, 844],
  ])("wraps a long table name with no spaces inside its line at %i x %i", async (width, height) => {
    await pageAt(width, height);
    onTestFinished(resetPage);
    const table = "T".repeat(60);
    const { el } = await mount({}, { table });
    const line = document.createRange();
    line.selectNodeContents(root(el).querySelector("[data-guest-when]")!);
    const words = line.getBoundingClientRect();
    const tips = root(el).querySelector(".share-tips")!.getBoundingClientRect();
    expect(words.width).toBeGreaterThan(0);
    expect(words.right).toBeLessThanOrEqual(width > height ? tips.left : width);
    expect(text(el, "[data-guest-when]")).toBe(`Table ${table} · Guest 1 of 3 · bill €73.30`);
  });

  it("shows the tiles with no amounts and Done off while the share is unknown, then the amounts", async () => {
    const { el, heard } = await mount({ amount: null });
    expect(root(el).querySelector("wt-amount-block wt-placeholder")).not.toBeNull();
    expect(tiles(el)).toEqual(["5%", "10%", "15%", "Custom amount"]);
    await press(el, '[data-guest-tip="10"]');
    expect(doneOn(el)).toBe(false);
    await setShare(el, { amount: "24.44" });
    expect(tiles(el)[1]).toBe("*10% €2.44");
    expect(doneOn(el)).toBe(true);
    expect(heard).toEqual([]);
  });

  it("words the share and its money in the guest's language", async () => {
    const { el } = await mount({}, { language: "ca-ES" });
    const words = guestBillLabelsFor("ca-ES");
    const money = (amount: string) => formatMoney(amount, "ca-ES").replace(/\s+/g, " ");
    expect(text(el, "h2")).toBe(words.shareHeading);
    expect(text(el, "[data-guest-when]")).toBe(
      fill(words.shareLine, { table: "4", guest: "1", guests: "3", amount: money("73.30") }),
    );
    expect(text(el, "wt-amount-block")).toBe(money("24.44"));
    expect(root(el).querySelector("wt-amount-block")!.closest("[lang]")!.getAttribute("lang")).toBe(
      "ca-ES",
    );
    expect(text(el, "[data-guest-share-tip]")).toBe(words.leaveTip);
    expect(foot(el).map(([label]) => label)).toEqual([words.tipDone, words.noTip]);
    await press(el, "[data-guest-custom]");
    expect(text(el, "[data-guest-custom-bill]")).toBe(
      words.customOnShare.replace("{amount}", money("24.44")),
    );
    await type(el, "20");
    expect(root(el).querySelector("wt-price-input")!.error).toBe(words.customShareShort);
  });

  it("still asks on the share when the bill's dishes could not be read", async () => {
    const { el } = await mount({}, { failed: true, total: null });
    expect(tiles(el)).toEqual(PLAIN);
  });
});

describe("a guest's share that opens with a part of the table's tip", () => {
  it("opens on an agreed percentage, Done on", async () => {
    const { el, heard } = await mount({ opens: { percent: 10 } });
    expect(tiles(el)[1]).toBe("*10% €2.44");
    await press(el, "[data-guest-tip-done]");
    expect(heard).toEqual([{ amount: "2.44", percent: 10 }]);
  });

  it("opens on a typed tip as Custom amount, the tip at its end, Done on", async () => {
    const { el, heard } = await mount({ opens: { tip: "2.24" } });
    expect(tiles(el)).toEqual(["5% €1.22", "10% €2.44", "15% €3.67", "*Custom amount €2.24"]);
    await press(el, "[data-guest-tip-done]");
    expect(heard).toEqual([{ amount: "2.24", percent: null }]);
  });

  it("opens Custom amount already holding the share and the typed tip", async () => {
    const { el, heard } = await mount({ opens: { tip: "2.24" } });
    await press(el, "[data-guest-custom]");
    expect(field(el).value).toBe("26.68");
    expect(text(el, "[data-guest-custom-row]")).toBe("Share €24.44 Tip €2.24");
    await press(el, "[data-guest-tip-done]");
    expect(heard).toEqual([{ amount: "2.24", percent: null }]);
  });

  it("shows on Custom amount what the guest changed the typed tip to, and no choice below the share", async () => {
    const { el } = await mount({ opens: { tip: "2.24" } });
    await press(el, "[data-guest-custom]");
    await type(el, "\b\b\b");
    await press(el, "[data-guest-custom-back]");
    expect(tiles(el)[3]).toBe("*Custom amount €1.56");
    await press(el, "[data-guest-custom]");
    await type(el, "\b\b\b\b");
    await press(el, "[data-guest-custom-back]");
    expect(tiles(el)).toEqual(PLAIN);
    expect(doneOn(el)).toBe(false);
  });

  it("gives up the typed tip for a percentage", async () => {
    const { el, heard } = await mount({ opens: { tip: "2.24" } });
    await press(el, '[data-guest-tip="5"]');
    expect(tiles(el)).toEqual(["*5% €1.22", "10% €2.44", "15% €3.67", "Custom amount"]);
    await press(el, "[data-guest-tip-done]");
    expect(heard).toEqual([{ amount: "1.22", percent: 5 }]);
  });

  it("follows a part that changes while the guest has touched nothing", async () => {
    const { el } = await mount({ opens: { tip: "2.24" } });
    await setShare(el, { amount: "20.00", opens: { tip: "1.49" } });
    expect(tiles(el)[3]).toBe("*Custom amount €1.49");
    await press(el, "[data-guest-custom]");
    expect(field(el).value).toBe("21.49");
    await setShare(el, { amount: "30.00" });
    expect(field(el).value).toBe("31.49");
    await press(el, "[data-guest-custom-back]");
    await setShare(el, { opens: { percent: 15 } });
    expect(tiles(el)[2]).toBe("*15% €4.50");
    await setShare(el, { opens: null });
    expect(tiles(el)).toEqual(["5% €1.50", "10% €3.00", "15% €4.50", "Custom amount"]);
  });

  it("still follows the part after the guest only looks at the field holding it", async () => {
    const { el } = await mount({ opens: { tip: "2.24" } });
    await press(el, "[data-guest-custom]");
    field(el).focus();
    field(el).blur();
    await el.updateComplete;
    await setShare(el, { amount: "20.00", opens: { tip: "1.49" } });
    expect(field(el).value).toBe("21.49");
  });

  it("keeps the guest's own choice when the part changes", async () => {
    const { el } = await mount({ opens: { percent: 10 } });
    await press(el, '[data-guest-tip="5"]');
    await setShare(el, { amount: "30.00", opens: { percent: 15 } });
    expect(tiles(el)[0]).toBe("*5% €1.50");
    expect(tiles(el)[2]).toBe("15% €4.50");
  });

  it("keeps the total the guest typed when the part changes", async () => {
    const { el } = await mount({ opens: { tip: "2.24" } });
    await press(el, "[data-guest-custom]");
    await type(el, "\b\b\b\b\b40");
    await setShare(el, { amount: "30.00", opens: { tip: "1.49" } });
    expect(field(el).value).toBe("40");
    expect(text(el, "[data-guest-custom-row]")).toBe("Share €30.00 Tip €10.00");
  });

  it("chooses the part once the share is known", async () => {
    const { el } = await mount({ amount: null, opens: { tip: "2.24" } });
    expect(tiles(el)).toEqual(["5%", "10%", "15%", "*Custom amount"]);
    expect(doneOn(el)).toBe(false);
    await setShare(el, { amount: "24.44" });
    expect(tiles(el)[3]).toBe("*Custom amount €2.24");
    expect(doneOn(el)).toBe(true);
  });
});

describe("leaving a guest's share without choosing", () => {
  it.each([
    ["nothing", null, "no tip"],
    ["a percentage", { percent: 10 }, { amount: "2.44", percent: 10 }],
    ["a typed tip", { tip: "2.24" }, { amount: "2.24", percent: null }],
    ["a typed tip of €0.00", { tip: "0.00" }, "no tip"],
  ] as const)("Skip hands back with %s it opened with", async (_, opens, sent) => {
    const { el, heard } = await mount({ opens });
    await press(el, "[data-guest-skip]");
    expect(heard).toEqual([sent]);
  });

  it("Skip hands back the part at the current share, whatever the guest tapped", async () => {
    const { el, heard } = await mount({ opens: { percent: 10 } });
    await press(el, '[data-guest-tip="15"]');
    await setShare(el, { amount: "30.00" });
    await press(el, "[data-guest-skip]");
    expect(heard).toEqual([{ amount: "3.00", percent: 10 }]);
  });

  it("Skip drops a tip the guest tapped when the screen opened with none", async () => {
    const { el, heard } = await mount();
    await press(el, '[data-guest-tip="15"]');
    await press(el, "[data-guest-skip]");
    expect(heard).toEqual(["no tip"]);
  });

  it("Skip waits for the share only while there is a part to work out on it", async () => {
    const { el, heard } = await mount({ amount: null, opens: { percent: 10 } });
    expect(inner(el, "[data-guest-skip]").disabled).toBe(true);
    await setShare(el, { opens: null });
    expect(inner(el, "[data-guest-skip]").disabled).toBe(false);
    await press(el, "[data-guest-skip]");
    expect(heard).toEqual(["no tip"]);
  });

  it.each([{ percent: 10 }, { tip: "2.24" }] as const)(
    "No tip hands back with none, though it opened with %o",
    async (opens) => {
      const { el, heard } = await mount({ opens });
      await press(el, "[data-guest-done]");
      expect(heard).toEqual(["no tip"]);
    },
  );
});

describe("a custom amount on a guest's share", () => {
  it("makes the tip what is typed above the share", async () => {
    const { el, heard } = await mount();
    await press(el, "[data-guest-custom]");
    expect(text(el, "h2")).toBe("How much would you like to pay?");
    expect(text(el, "[data-guest-custom-bill]")).toBe(
      "Your share is €24.44. Anything above it is a tip.",
    );
    expect(text(el, "[data-guest-custom-row]")).toBe("Share €24.44 Tip €0.00");
    expect(root(el).querySelector("[data-guest-skip], wt-amount-block")).toBeNull();
    await type(el, "30");
    expect(text(el, "[data-guest-custom-row]")).toBe("Share €24.44 Tip €5.56");
    await press(el, "[data-guest-tip-done]");
    expect(heard).toEqual([{ amount: "5.56", percent: null }]);
  });

  it("is refused below the share and is no tip at it", async () => {
    const { el, heard } = await mount({ opens: { percent: 10 } });
    await press(el, "[data-guest-custom]");
    await type(el, "24.4");
    expect(root(el).querySelector("wt-price-input")!.error).toBe("That is less than your share.");
    expect(doneOn(el)).toBe(false);
    await type(el, "4");
    expect(root(el).querySelector("wt-price-input")!.error).toBe("");
    await press(el, "[data-guest-tip-done]");
    expect(heard).toEqual(["no tip"]);
  });

  it("goes Back to the share, keeping the percentage chosen and focusing the new heading", async () => {
    const { el } = await mount();
    await press(el, '[data-guest-tip="10"]');
    await press(el, "[data-guest-custom]");
    expect(root(el).activeElement?.textContent).toBe("How much would you like to pay?");
    await type(el, "30");
    await press(el, "[data-guest-custom-back]");
    expect(text(el, "h2")).toBe("Your share");
    expect(root(el).activeElement?.textContent).toBe("Your share");
    expect(tiles(el)).toEqual(["5% €1.22", "*10% €2.44", "15% €3.67", "Custom amount"]);
    await press(el, "[data-guest-custom]");
    expect(field(el).value).toBe("30.00");
  });
});

describe("the next guest's share in the same window", () => {
  const second = { amount: "24.43", guest: 2 };

  it("starts with nothing the last guest chose or typed, focus on its heading", async () => {
    const { el } = await mount();
    await press(el, "[data-guest-custom]");
    await type(el, "30");
    await press(el, "[data-guest-custom-back]");
    await press(el, '[data-guest-tip="15"]');
    inner(el, "[data-guest-tip-done]").focus();
    await press(el, "[data-guest-tip-done]");
    await setShare(el, second);
    expect(text(el, "[data-guest-when]")).toBe("Table 4 · Guest 2 of 3 · bill €73.30");
    expect(tiles(el)).toEqual(["5% €1.22", "10% €2.44", "15% €3.66", "Custom amount"]);
    expect(root(el).activeElement?.id).toBe("guest-bill-heading");
    await press(el, "[data-guest-custom]");
    expect(field(el).value).toBe("");
  });

  it("opens on their own part after the last guest chose no tip", async () => {
    const { el } = await mount({ opens: { tip: "2.24" } });
    await press(el, "[data-guest-done]");
    await setShare(el, { ...second, opens: { tip: "3.35" } });
    expect(tiles(el)[3]).toBe("*Custom amount €3.35");
  });

  it("starts clean when the same place comes round again in a new split", async () => {
    const { el } = await mount();
    await press(el, '[data-guest-tip="15"]');
    await setShare(el, { amount: "18.33", guests: 4 });
    expect(doneOn(el)).toBe(false);
  });

  it("takes no choice from the whole bill's screen", async () => {
    const { el } = await mount();
    el.share = null;
    el.tipStep = true;
    await el.updateComplete;
    expect(text(el, "h2")).toBe("Leave a tip");
    await press(el, '[data-guest-tip="15"]');
    el.tipStep = false;
    el.share = first;
    await el.updateComplete;
    expect(tiles(el)).toEqual(PLAIN);
  });
});

describe("a guest's share on a phone", () => {
  const languages = [
    ...new Set(COUNTRY_PACKS.flatMap((pack) => Object.keys(pack.guestBillLabels ?? {}))),
  ];
  async function mountAt(
    [width, height]: readonly [number, number],
    share: Partial<GuestShare> = {},
    over: Partial<GuestBillView> = {},
    scale = 100,
  ) {
    await pageAt(width, height, scale);
    onTestFinished(resetPage);
    const { el } = await mount(share, over);
    Object.assign(el.parentElement!.style, { position: "fixed", inset: "0" });
    await measured();
    return el;
  }
  const footTop = (el: TillGuestBill) =>
    root(el).querySelector("wt-foot-button-bar")!.getBoundingClientRect().top;
  const panel = (el: TillGuestBill) => root(el).querySelector("wt-full-screen-panel")!;
  const body = (el: TillGuestBill) =>
    panel(el).shadowRoot!.querySelector<HTMLElement>('[part="body"]')!;
  const percentHeights = (el: TillGuestBill) =>
    [...root(el).querySelectorAll("[data-guest-tip]")].map(
      (tile) => tile.shadowRoot!.querySelector("button")!.getBoundingClientRect().height,
    );
  /** Waits for the first measurement and each of `PanelKeysFit`'s three steps. */
  async function fitted() {
    for (let step = 0; step < 4; step++) await measured();
  }

  for (const [tile, ...size] of [
    [64, 390, 844],
    [64, 360, 760],
    [56, 390, 667],
    [56, 360, 640],
    [64, 844, 390],
  ] as const)
    for (const language of languages)
      it(`shows everything inside the screen and above the foot at ${size.join("×")} in ${language}`, async () => {
        await usePhoneFont();
        const el = await mountAt(
          size,
          { amount: "124.44", guest: 10, guests: 12, opens: { tip: "12.24" } },
          { language, total: "1493.28" },
        );
        await fitted();
        expect(body(el).scrollHeight).toBeLessThanOrEqual(body(el).clientHeight);
        expect(root(el).querySelector("[data-guest-venue]")!.checkVisibility()).toBe(true);
        expect(panel(el).hasAttribute("data-crowded")).toBe(false);
        expect(percentHeights(el)).toEqual([tile, tile, tile]);
        const parts = [
          ...root(el).querySelectorAll<HTMLElement>(
            "h2, .venue, .when, wt-amount-block, [data-guest-share-tip], wt-choice-tile",
          ),
        ];
        expect(parts).toHaveLength(9);
        for (const part of parts) {
          const box = part.getBoundingClientRect();
          expect(box.left).toBeGreaterThanOrEqual(0);
          expect(box.right).toBeLessThanOrEqual(size[0]);
          expect(box.bottom, part.outerHTML).toBeLessThanOrEqual(footTop(el));
          expect(part.scrollWidth).toBeLessThanOrEqual(part.clientWidth);
        }
        for (const button of root(el).querySelectorAll("wt-foot-button-bar wt-button")) {
          const box = button.getBoundingClientRect();
          expect(box.left).toBeGreaterThanOrEqual(0);
          expect(box.right).toBeLessThanOrEqual(size[0]);
          expect(box.bottom).toBeLessThanOrEqual(size[1]);
        }
        await press(el, "[data-guest-custom]");
        await type(el, "\b\b\b\b\b");
        await measured();
        expect(root(el).querySelector("wt-price-input")!.error).toBe(
          guestBillLabelsFor(language).customShareShort,
        );
        for (const key of root(el)
          .querySelector("till-numeric-pad")!
          .shadowRoot!.querySelectorAll("[data-key]"))
          expect(key.getBoundingClientRect().bottom).toBeLessThanOrEqual(footTop(el));
      });

  /** Each word drawn in `part`. A no-break space joins a figure to its sign, so the two are one. */
  function* wordsIn(part: Element) {
    const texts = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const node = texts.currentNode as Text;
      for (const { 0: word, index } of node.data.matchAll(/[^ \n]+/g)) {
        const range = document.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + word.length);
        yield { word, range };
      }
    }
  }

  /** Checks that each tile is in the body's visible part before any scrolling, above the foot and at
   * least 44 px tall, and that none of its words breaks or runs into its end padding. */
  function expectWholeTiles(el: TillGuestBill, at: string) {
    const tiles = [...root(el).querySelectorAll<HTMLElement>("wt-choice-tile")];
    expect(tiles).toHaveLength(4);
    expect(body(el).scrollTop, at).toBe(0);
    const visible = body(el).getBoundingClientRect();
    for (const tile of tiles) {
      const button = tile.shadowRoot!.querySelector("button")!;
      const box = button.getBoundingClientRect();
      const named = `${at}: ${tile.shadowRoot!.querySelector('[part="label"]')!.textContent!.trim()}`;
      expect(box.height, named).toBeGreaterThanOrEqual(44);
      expect(box.top, named).toBeGreaterThanOrEqual(visible.top);
      expect(box.left, named).toBeGreaterThanOrEqual(visible.left);
      expect(box.right, named).toBeLessThanOrEqual(visible.right);
      expect(box.bottom, named).toBeLessThanOrEqual(visible.bottom);
      expect(box.bottom, named).toBeLessThanOrEqual(footTop(el));
      const { paddingInlineEnd, borderInlineEndWidth } = getComputedStyle(button);
      const end = box.right - parseFloat(paddingInlineEnd) - parseFloat(borderInlineEndWidth);
      for (const part of button.querySelectorAll('[part="label"], [part="hint"]'))
        for (const { word, range } of wordsIn(part)) {
          expect(linesOf(range), `${named}, "${word}"`).toBe(1);
          expect(range.getBoundingClientRect().right, named).toBeLessThanOrEqual(end + 0.5);
        }
    }
  }
  const plain = { amount: "24.44", opens: null };
  const typed = { amount: "24.44", opens: { tip: "2.24" } };
  const largest = { amount: "999.99", opens: { tip: "150.00" } };

  for (const language of languages) {
    it(`shows every tip above the foot in whole words on a phone held sideways in ${language}`, async () => {
      await usePhoneFont();
      const el = await mountAt([640, 360], typed, { language });
      for (const [width, height] of [
        [640, 360],
        [667, 375],
        [740, 360],
        [844, 390],
      ] as const) {
        await page.viewport(width, height);
        for (const share of [plain, typed, largest]) {
          await setShare(el, share);
          await measured();
          const at = `${width}×${height}, share ${share.amount}`;
          expectWholeTiles(el, at);
          for (const tile of root(el).querySelectorAll("[data-guest-tip]")) {
            const box = (part: string) =>
              tile.shadowRoot!.querySelector(`[part="${part}"]`)!.getBoundingClientRect();
            expect(box("hint").top, at).toBeGreaterThanOrEqual(box("label").bottom - 0.5);
          }
        }
      }
    });

    for (const size of [
      [360, 640],
      [640, 360],
    ] as const)
      it(`shows every tip above the foot in whole words at ${size.join("×")} with text at 130% in ${language}`, async () => {
        await usePhoneFont();
        const el = await mountAt(size, plain, { language }, 130);
        for (const share of [plain, typed, largest]) {
          await setShare(el, share);
          await fitted();
          expectWholeTiles(el, `share ${share.amount}`);
          const when = root(el).querySelector("[data-guest-when]")!;
          expect(when.scrollHeight, `share ${share.amount}`).toBe(when.clientHeight);
        }
      });
  }

  for (const [width, height, wordings] of [
    [360, 760, languages],
    [390, 760, ["en-GB", "es-ES"]],
    [390, 780, ["en-GB", "es-ES"]],
    [360, 800, ["en-GB", "es-ES"]],
  ] as const)
    for (const language of wordings)
      it(`shows every tip above the foot, and the venue's name, at ${width}×${height} with text at 130% in ${language}`, async () => {
        await usePhoneFont();
        // Each share on a new screen: one that changes on the screen is measured again.
        for (const share of [plain, typed, largest]) {
          cleanupWidgets();
          const el = await mountAt([width, height], share, { language }, 130);
          await fitted();
          const at = `share ${share.amount}, tip ${share.opens?.tip}`;
          expectWholeTiles(el, at);
          expect(body(el).scrollHeight, at).toBe(body(el).clientHeight);
          expect(root(el).querySelector("[data-guest-venue]")!.checkVisibility(), at).toBe(true);
        }
      });

  it.each([
    [360, 760, 130, "whole", typed],
    [360, 640, 115, "whole", largest],
    [360, 640, 130, "cut to one line over the guest and the bill", largest],
  ] as const)(
    "keeps every tip above the foot at %i×%i with text at %i% and a long table name, its line %s",
    async (width, height, scale, line, share) => {
      await usePhoneFont();
      const table =
        "Terrace beside the old fountain, under the vine, by the garden gate and the well";
      const el = await mountAt([width, height], share, { language: "es-ES", table }, scale);
      await fitted();
      expectWholeTiles(el, table);
      expect(panel(el).hasAttribute("data-crowded")).toBe(true);
      expect(root(el).querySelector("[data-guest-venue]")!.checkVisibility()).toBe(false);
      const when = root(el).querySelector<HTMLElement>("[data-guest-when]")!;
      expect(when.textContent).toContain(table);
      expect(when.scrollHeight).toBe(when.clientHeight);
      if (line === "whole") return;
      const parts = [...when.querySelectorAll<HTMLElement>(".dot-part")];
      const name = parts.find((part) => part.querySelector("[data-guest-table]") !== null)!;
      const rest = parts.filter((part) => part !== name);
      const oneLine = rest[0]!.getBoundingClientRect().height;
      expect(name.getBoundingClientRect().height).toBeLessThanOrEqual(oneLine + 0.5);
      expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
      expect(getComputedStyle(name).textOverflow).toBe("ellipsis");
      const box = when.getBoundingClientRect();
      expect(box.height).toBeLessThanOrEqual(2 * oneLine + 0.5);
      expect(rest.map((part) => part.textContent!.replace(/\s+/g, " ").trim()).join(" ")).toBe(
        "Comensal 1 de 3 · cuenta 73,30 €",
      );
      for (const part of rest) {
        const words = document.createRange();
        words.selectNodeContents(part);
        const drawn = words.getBoundingClientRect();
        expect(drawn.top).toBeGreaterThanOrEqual(box.top - 0.5);
        expect(drawn.bottom).toBeLessThanOrEqual(box.bottom + 0.5);
        expect(drawn.right).toBeLessThanOrEqual(box.right + 0.5);
        expect(drawn.bottom).toBeLessThanOrEqual(window.innerHeight);
        expect(part.checkVisibility()).toBe(true);
      }
    },
  );

  /** The space between the lowest ink of Custom amount's label and the tile's bottom border, and how
   * many lines the label takes. A text rectangle ends at the font's descent, not at the ink's. */
  function underCustomLabel(el: TillGuestBill) {
    const button = inner(el, "[data-guest-custom]");
    const label = button.querySelector('[part="label"]')!;
    const { fontWeight, fontSize, fontFamily } = getComputedStyle(label);
    const canvas = document.createElement("canvas").getContext("2d")!;
    canvas.font = `${fontWeight} ${fontSize} ${fontFamily}`;
    let ink = 0;
    for (const { word, range } of wordsIn(label)) {
      const drawn = canvas.measureText(word);
      const { bottom } = range.getBoundingClientRect();
      ink = Math.max(ink, bottom - drawn.fontBoundingBoxDescent + drawn.actualBoundingBoxDescent);
    }
    const border = parseFloat(getComputedStyle(button).borderBlockEndWidth);
    const words = document.createRange();
    words.selectNodeContents(label);
    return {
      clear: button.getBoundingClientRect().bottom - border - ink,
      lines: linesOf(words),
    };
  }

  it.each([
    [360, 640],
    [390, 760],
    [390, 844],
    [640, 360],
  ] as const)(
    "keeps Custom amount's words clear of its border at %i×%i, text scale 130",
    async (width, height) => {
      await usePhoneFont();
      const el = await mountAt([width, height], typed, { language: "es-ES" }, 130);
      for (const share of [typed, largest]) {
        await setShare(el, share);
        await fitted();
        const { clear, lines } = underCustomLabel(el);
        expect(lines).toBe(2);
        expect(clear, `picked, share ${share.amount}`).toBeGreaterThanOrEqual(2);
      }
      await press(el, '[data-guest-tip="10"]');
      await measured();
      expect(inner(el, "[data-guest-custom]").getAttribute("aria-pressed")).not.toBe("true");
      expect(underCustomLabel(el).clear, "not picked").toBeGreaterThanOrEqual(2);
    },
  );

  it("shares spare height out above the amount and above the tips at 360×640 with text at 130%", async () => {
    await usePhoneFont();
    const el = await mountAt([360, 640], plain, {}, 130);
    await fitted();
    const box = (selector: string) => root(el).querySelector(selector)!.getBoundingClientRect();
    expect(panel(el).hasAttribute("data-crowded")).toBe(true);
    const amount = box("wt-amount-block");
    const aboveAmount = amount.top - body(el).getBoundingClientRect().top;
    const aboveTips = box("[data-guest-share-tip]").top - amount.bottom;
    expect(aboveAmount).toBeGreaterThan(12);
    expect(aboveTips).toBeCloseTo(aboveAmount, 0);
    const underTiles = footTop(el) - box("[data-guest-custom]").bottom;
    expect(underTiles).toBeGreaterThanOrEqual(8);
    expect(underTiles).toBeLessThan(aboveAmount);
    expect(box("[data-guest-tip]").top - box("[data-guest-share-tip]").bottom).toBeLessThan(4);
    expect(body(el).scrollHeight).toBe(body(el).clientHeight);
  });

  it.each([
    [640, 360, 100],
    [360, 640, 130],
  ] as const)(
    "lines the tiles' words up and keeps them still as a tip is picked at %i×%i, text scale %i",
    async (width, height, scale) => {
      const el = await mountAt([width, height], plain, {}, scale);
      await measured();
      const inset = (tile: string) => {
        const button = inner(el, tile);
        const label = button.querySelector('[part="label"]')!;
        return label.getBoundingClientRect().left - button.getBoundingClientRect().left;
      };
      const ten = inset('[data-guest-tip="10"]');
      expect(inset("[data-guest-custom]")).toBeCloseTo(ten, 1);
      await press(el, '[data-guest-tip="10"]');
      await measured();
      expect(inner(el, '[data-guest-tip="10"]').getAttribute("aria-pressed")).toBe("true");
      expect(inset('[data-guest-tip="10"]')).toBeCloseTo(ten, 1);
    },
  );

  const upright = [390, 844] as const;
  const sideways = [844, 390] as const;

  it("puts No tip first and Done last on a phone held sideways", async () => {
    const el = await mountAt(sideways);
    expect(foot(el).map(([words]) => words)).toEqual([NO_TIP, DONE]);
  });

  it.each(["data-guest-tip-done", "data-guest-done"])(
    "keeps focus on the foot's %s as the phone turns and back",
    async (button) => {
      const el = await mountAt(upright, { opens: { percent: 10 } });
      expect(await focusThroughTurns(el, button, [sideways, upright])).toEqual([true, true, true]);
    },
  );

  it("keeps focus on the heading and on a tile as the phone turns", async () => {
    const el = await mountAt(upright);
    const heading = () => root(el).querySelector<HTMLElement>("#guest-bill-heading")!;
    const turn = async (size: readonly [number, number]) => {
      const before = heading();
      await page.viewport(...size);
      await expect.poll(() => heading() !== before).toBe(true);
      await el.updateComplete;
    };
    heading().focus();
    await turn(sideways);
    expect(root(el).activeElement).toBe(heading());
    const tile = root(el).querySelector('[data-guest-tip="10"]')!;
    inner(el, '[data-guest-tip="10"]').focus();
    await turn(upright);
    expect(root(el).activeElement).toBe(tile);
  });
});

describe("a guest's share inside Pay", () => {
  it("names Pay's window by the share, and by the custom amount over it", () => {
    expect(guestBillHeading(view, GUEST_START, first)).toBe("Your share");
    expect(guestBillHeading(view, { picked: "ca-ES", step: null }, first)).toBe(
      guestBillLabelsFor("ca-ES").shareHeading,
    );
    expect(guestBillHeading(view, { picked: null, step: "guest-custom" }, first)).toBe(
      "How much would you like to pay?",
    );
    expect(guestBillHeading(view, GUEST_START)).toBe("Here is your bill");
  });

  it("hands Pay the tip with its percentage, and neither when there is none", async () => {
    const { host } = await mountWidget("div", {});
    const done: unknown[] = [];
    const show = (opens: GuestShare["opens"]) =>
      render(
        guestBillPanel(
          view,
          GUEST_START,
          true,
          {
            change: () => undefined,
            back: () => undefined,
            done: (tip, percent) => done.push([tip, percent]),
          },
          { ...first, opens },
        ),
        host,
      );
    for (const [opens, button] of [
      [{ percent: 10 }, "[data-guest-tip-done]"],
      [{ tip: "2.24" }, "[data-guest-skip]"],
      [{ tip: "2.24" }, "[data-guest-done]"],
    ] as const) {
      show(opens);
      const el = host.querySelector("till-guest-bill")!;
      await el.updateComplete;
      expect(text(el, "h2")).toBe("Your share");
      await press(el, button);
    }
    expect(done).toEqual([
      ["2.44", 10],
      ["2.24", null],
      [null, null],
    ]);
  });
});
