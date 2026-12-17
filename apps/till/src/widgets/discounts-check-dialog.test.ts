import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { endSlideOf, slidIn } from "@waitron/ui/src/test-helpers.js";
import type { MouseDragOptions, TouchGesture } from "@waitron/ui/src/vitest-pointer-gestures.js";
import { setLocale } from "../i18n/t.js";
import { checkWords, checkWording, type NoLongerApplies } from "../state/discount-check-words.js";
import { render } from "lit";
import type { StaffMember } from "../api/device-session-api.js";
import "./discounts-check-dialog.js";
import {
  discountApproval,
  discountsCheck,
  type DiscountCheckView,
  type TillDiscountsCheckDialog,
} from "./discounts-check-dialog.js";
import type { TillSupervisorOverrideDialog } from "./supervisor-override-dialog.js";
import {
  cleanupWidgets,
  expectSlidesAway,
  mountWidget,
  sizeActionsAsTheTill,
} from "./test-helpers.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    mouseDrag: (selectors: string[], options?: MouseDragOptions) => Promise<void>;
    touchGesture: (gesture: TouchGesture) => Promise<void>;
    parkTouch: () => Promise<void>;
  }
}

beforeEach(() => setLocale("en"));
afterEach(async () => {
  await commands.parkTouch();
  cleanupWidgets();
  await page.viewport(414, 896);
});

const menuGone: NoLongerApplies = {
  discountId: "d-50",
  why: "set_menu_gone",
  on: { kind: "set_menu", targetName: "Set lunch" },
  action: "discount_percent",
  percentBp: 5000,
  amount: null,
};
const tooBig: NoLongerApplies = {
  discountId: "d-10",
  why: "cut_down",
  on: { kind: "bill", targetName: null },
  action: "discount_amount",
  percentBp: null,
  amount: "10.00",
};
const item = (asked: NoLongerApplies, costs: string | null = null) => ({
  discountId: asked.discountId,
  cutDown: asked.why === "cut_down",
  words: checkWords(asked, costs, null),
});
const viewOf = (over: Partial<DiscountCheckView> = {}): DiscountCheckView => ({
  heading: "Check the discount",
  back: "Back to the bill",
  items: [item(menuGone)],
  removing: null,
  ...over,
});

type Button = HTMLElementTagNameMap["wt-button"];
const all = (el: TillDiscountsCheckDialog, selector: string) => [
  ...el.shadowRoot!.querySelectorAll<HTMLElement>(selector),
];
const one = <T extends HTMLElement = HTMLElement>(el: TillDiscountsCheckDialog, selector: string) =>
  el.shadowRoot!.querySelector<T>(selector)!;
const text = (node: Element) => node.textContent!.replace(/\s+/g, " ").trim();
const sheetPart = (el: TillDiscountsCheckDialog, part: string) =>
  one(el, "wt-step-sheet").shadowRoot!.querySelector<HTMLElement>(`[part="${part}"]`)!;

describe("till-discounts-check-dialog", () => {
  it("drawn by discountsCheck, closes at once on Escape and slides away", async () => {
    const { el: owner } = await mountWidget<HTMLDivElement>("div", {});
    owner.style.setProperty("--wt-duration-move", "9s");
    owner.addEventListener("discount-check-close", () => render(discountsCheck(null), owner));
    render(discountsCheck(viewOf()), owner);
    const el = owner.querySelector<TillDiscountsCheckDialog>("till-discounts-check-dialog")!;
    await el.updateComplete;
    const sheet = el.shadowRoot!.querySelector("wt-step-sheet")!;
    await sheet.updateComplete;
    await sheet.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
    await endSlideOf(el);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(el.inert || !el.isConnected).toBe(true));
    await expectSlidesAway(el);
  });

  it.each([
    ["ca-ES", "Treu-lo"],
    ["ca-ES-valencia", "Trau-lo"],
  ])("opens a blocked payment with the discount action in %s", async (locale, remove) => {
    setLocale(locale);
    const pay = checkWording("pay");
    const { el } = await mountWidget<TillDiscountsCheckDialog>("till-discounts-check-dialog", {
      view: viewOf({ heading: pay.heading(1), back: pay.back }),
    });
    expect(text(one(el, "[data-check-heading]"))).toBe("Un descompte ha impedit el cobrament");
    expect(text(one(el, "[data-check-remove]"))).toBe(remove);
  });

  it("opening the question lets staff read it before Enter can remove a discount", async () => {
    const { el } = await mountWidget<TillDiscountsCheckDialog>("till-discounts-check-dialog", {
      view: viewOf(),
    });
    const removed = vi.fn();
    el.addEventListener("discount-check-remove", removed);
    await expect.element(page.getByRole("dialog", { name: "Check the discount" })).toBeVisible();

    await userEvent.keyboard("{Enter}");
    expect(removed).not.toHaveBeenCalled();

    await userEvent.click(one(el, "[data-check-remove]"));
    expect(removed).toHaveBeenCalledOnce();
  });

  it("returns focus to Pay when Escape closes the question", async () => {
    const opener = document.createElement("button");
    opener.textContent = "Pay";
    document.body.append(opener);
    try {
      opener.focus();
      const { el } = await mountWidget<TillDiscountsCheckDialog>("till-discounts-check-dialog", {
        view: viewOf(),
      });
      el.addEventListener("discount-check-close", () => el.remove(), { once: true });
      await expect.element(page.getByRole("dialog", { name: "Check the discount" })).toBeVisible();

      await userEvent.keyboard("{Escape}");
      await expect.poll(() => el.isConnected).toBe(false);
      expect(document.activeElement).toBe(opener);
    } finally {
      opener.remove();
    }
  });

  it("a refused Remove says why beside its own discount only, as an alert", async () => {
    const { el } = await mountWidget<TillDiscountsCheckDialog>("till-discounts-check-dialog", {
      view: viewOf({
        items: [item(menuGone), item(tooBig, "7.80")],
        refused: { discountId: "d-10", said: "Someone else changed this order." },
      }),
    });

    const refusals = all(el, ".form-message[role=alert]");
    expect(refusals.map(text)).toEqual(["Someone else changed this order."]);
    expect(refusals[0]!.closest("[data-discount-check]")!.getAttribute("data-discount-check")).toBe(
      "d-10",
    );
    const replace = one(el, '[data-discount-check="d-10"] [data-check-replace]');
    expect(
      refusals[0]!.getBoundingClientRect().top - replace.getBoundingClientRect().bottom,
    ).toBeCloseTo(16);
    expect(refusals[0]!.getAttribute("role")).toBe("alert");
  });

  it("paints a refused Remove's words in the danger colour", async () => {
    const { el, host } = await mountWidget<TillDiscountsCheckDialog>(
      "till-discounts-check-dialog",
      { view: viewOf({ refused: { discountId: "d-50", said: "Refused." } }) },
    );
    host.style.setProperty("--wt-color-danger", "rgb(13, 14, 15)");

    expect(getComputedStyle(one(el, ".form-message[role=alert]")).color).toBe("rgb(13, 14, 15)");
  });

  it("dt-c 1: one discount, its sentence, Remove it teal, and no label above it", async () => {
    const { el } = await mountWidget<TillDiscountsCheckDialog>("till-discounts-check-dialog", {
      view: viewOf(),
    });

    expect(text(one(el, "[data-check-heading]"))).toBe("Check the discount");
    expect(all(el, "[data-check-sentence]").map(text)).toEqual([
      "The 50% off the Set lunch no longer applies: that set menu is no longer on the bill.",
    ]);
    expect(all(el, "[data-check-label]")).toEqual([]);
    const remove = one<Button>(el, "[data-check-remove]");
    sizeActionsAsTheTill(el);
    expect(getComputedStyle(one(el, "[data-check-sentence]")).fontSize).toBe("14px");
    expect(getComputedStyle(remove.shadowRoot!.querySelector("button")!).fontSize).toBe("16px");
    expect(remove.variant).toBe("primary");
    expect(text(remove)).toBe("Remove it");
    expect(remove.getAttribute("aria-label")).toBe("Remove it: the 50% off the Set lunch");
    const replace = one<Button>(el, "[data-check-replace]");
    expect(replace.variant).toBe("secondary");
    expect(text(replace)).toBe("Give a different discount");
    expect(replace.getAttribute("aria-label")).toBe(
      "Give a different discount instead of the 50% off the Set lunch",
    );
    expect(text(one(el, "[data-check-back]"))).toBe("Back to the bill");
  });

  it("dt-c 2: two blocks, each labelled in capitals, and the cut-down one's Remove it outlined", async () => {
    const { el } = await mountWidget<TillDiscountsCheckDialog>("till-discounts-check-dialog", {
      view: viewOf({ heading: "Check 2 discounts", items: [item(menuGone), item(tooBig, "7.80")] }),
    });

    expect(text(one(el, "[data-check-heading]"))).toBe("Check 2 discounts");
    const labels = all(el, "[data-check-label]");
    expect(labels.map(text)).toEqual(["50% · Set lunch", "Discount €10.00"]);
    expect(labels.map((label) => getComputedStyle(label).textTransform)).toEqual([
      "uppercase",
      "uppercase",
    ]);
    expect(all(el, "[data-check-sentence]").map(text)).toEqual([
      "The 50% off the Set lunch no longer applies: that set menu is no longer on the bill.",
      "The €10.00 off the bill is more than its dishes cost (€7.80).",
    ]);
    expect(all(el, "[data-check-remove]").map((button) => (button as Button).variant)).toEqual([
      "primary",
      "secondary",
    ]);
    const second = one(el, '[data-discount-check="d-10"]');
    expect(getComputedStyle(second).borderTopWidth).toBe("1px");
  });

  it("while a Remove is out, it shows loading and the sheet's buttons wait", async () => {
    const { el } = await mountWidget<TillDiscountsCheckDialog>("till-discounts-check-dialog", {
      view: viewOf({ items: [item(menuGone), item(tooBig)], removing: "d-50" }),
    });

    const removes = all(el, "[data-check-remove]") as Button[];
    expect(removes.map((button) => button.loading)).toEqual([true, false]);
    expect(removes.map((button) => button.disabled)).toEqual([true, true]);
    expect(all(el, "[data-check-replace]").map((button) => (button as Button).disabled)).toEqual([
      true,
      true,
    ]);
  });

  it("sends Remove it, Give a different discount and Back with the discount they act on", async () => {
    const { el } = await mountWidget<TillDiscountsCheckDialog>("till-discounts-check-dialog", {
      view: viewOf({ items: [item(menuGone), item(tooBig)] }),
    });
    const heard = vi.fn();
    for (const type of ["discount-check-remove", "discount-check-replace", "discount-check-close"])
      document.body.addEventListener(type, heard);

    (all(el, "[data-check-remove]")[1] as Button).click();
    (all(el, "[data-check-replace]")[0] as Button).click();
    one<Button>(el, "[data-check-back]").click();
    await vi.waitFor(() => expect(heard).toHaveBeenCalledTimes(3));

    expect(heard.mock.calls.map(([event]) => [event.type, event.detail])).toEqual([
      ["discount-check-remove", { discountId: "d-10" }],
      ["discount-check-replace", { discountId: "d-50" }],
      ["discount-check-close", null],
    ]);
    for (const type of ["discount-check-remove", "discount-check-replace", "discount-check-close"])
      document.body.removeEventListener(type, heard);
  });

  describe("closing like Back, by real pointer input", () => {
    // Tall enough that the middle of the veiled bill is well above the sheet.
    const VEILED = "[data-test-veiled-bill]";
    async function opened() {
      await page.viewport(414, 1400);
      const { el, host } = await mountWidget<TillDiscountsCheckDialog>(
        "till-discounts-check-dialog",
        {
          view: viewOf(),
        },
      );
      host.setAttribute("data-test-veiled-bill", "");
      host.style.cssText += "; position: fixed; inset: 0";
      const closed = vi.fn();
      el.addEventListener("discount-check-close", closed);
      const step = one<HTMLElementTagNameMap["wt-step-sheet"]>(el, "wt-step-sheet");
      await step.updateComplete;
      await slidIn(
        step.shadowRoot!.querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!,
      );
      expect(
        sheetPart(el, "sheet").getBoundingClientRect().top,
        "the veiled bill's middle is above the sheet",
      ).toBeGreaterThan(innerHeight / 2);
      return { el, closed };
    }
    /** Lets a close the dialog was asked for arrive, or show that none was. */
    const settle = () => new Promise((resolve) => setTimeout(resolve, 100));

    it("a tap on the veiled bill above the sheet is Back", async () => {
      const { closed } = await opened();

      await commands.mouseDrag(["till-discounts-check-dialog [data-check-sentence]"]);
      await settle();
      expect(closed, "a tap on the sheet").not.toHaveBeenCalled();
      await commands.mouseDrag([VEILED]);
      await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
    });

    it("a press that starts on the sheet and lets go over the veiled bill does not close it", async () => {
      const { closed } = await opened();

      await commands.mouseDrag(["till-discounts-check-dialog [data-check-sentence]", VEILED]);
      await settle();
      expect(closed).not.toHaveBeenCalled();
    });

    it("a swipe down from the grab handle is Back", async () => {
      const { closed } = await opened();

      await commands.touchGesture({
        at: "till-discounts-check-dialog wt-step-sheet [part=handle]",
        moveBy: { x: 0, y: 100 },
      });
      await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
    });

    it("a swipe down from the heading is Back", async () => {
      const { closed } = await opened();

      await commands.touchGesture({
        at: "till-discounts-check-dialog [data-check-heading]",
        moveBy: { x: 0, y: 100 },
      });
      await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
    });

    it("a swipe across the heading leaves the question open", async () => {
      const { closed } = await opened();

      await commands.touchGesture({
        at: "till-discounts-check-dialog [data-check-heading]",
        moveBy: { x: 150, y: 80 },
      });
      expect(closed).not.toHaveBeenCalled();
    });

    it("a swipe down that starts on a discount's sentence leaves the sheet open", async () => {
      const { closed } = await opened();

      await commands.touchGesture({
        at: "till-discounts-check-dialog [data-check-sentence]",
        moveBy: { x: 0, y: 100 },
      });
      await settle();
      expect(closed).not.toHaveBeenCalled();
    });

    it("a short drag down from the grab handle leaves the sheet open", async () => {
      const { closed } = await opened();

      await commands.touchGesture({
        at: "till-discounts-check-dialog wt-step-sheet [part=handle]",
        moveBy: { x: 0, y: 20 },
      });
      await settle();
      expect(closed).not.toHaveBeenCalled();
    });

    it("a swipe up from the grab handle leaves the sheet open", async () => {
      const { closed } = await opened();

      await commands.touchGesture({
        at: "till-discounts-check-dialog wt-step-sheet [part=handle]",
        moveBy: { x: 0, y: -100 },
      });
      await settle();
      expect(closed).not.toHaveBeenCalled();
    });
  });

  it("paints the sheet and its Back link from their tokens", async () => {
    const { el, host } = await mountWidget<TillDiscountsCheckDialog>(
      "till-discounts-check-dialog",
      { view: viewOf({ items: [item(menuGone), item(tooBig)] }) },
    );
    const tokens = {
      "--wt-color-surface": "rgb(1, 2, 3)",
      "--wt-color-border": "rgb(4, 5, 6)",
      "--wt-color-text-muted": "rgb(7, 8, 9)",
      "--wt-color-primary-text": "rgb(10, 11, 12)",
      "--wt-font-size-lg": "19px",
      "--wt-font-size-sm": "11px",
    };
    for (const [token, value] of Object.entries(tokens)) host.style.setProperty(token, value);

    const panel = sheetPart(el, "sheet");
    expect(getComputedStyle(panel).backgroundColor).toBe(tokens["--wt-color-surface"]);
    expect(getComputedStyle(one(el, "[data-check-heading]")).fontSize).toBe(
      tokens["--wt-font-size-lg"],
    );
    const label = getComputedStyle(one(el, "[data-check-label]"));
    expect(label.color).toBe(tokens["--wt-color-text-muted"]);
    expect(label.fontSize).toBe(tokens["--wt-font-size-sm"]);
    expect(getComputedStyle(one(el, '[data-discount-check="d-10"]')).borderTopColor).toBe(
      tokens["--wt-color-border"],
    );
    const back = one<Button>(el, "[data-check-back]").shadowRoot!.querySelector("button")!;
    expect(getComputedStyle(back).color).toBe(tokens["--wt-color-primary-text"]);
  });
});

describe("discountApproval", () => {
  const approver: StaffMember = { personId: "p-1", displayName: "Ana" };
  const stepOf = (approval: { prompt: string } | null) => {
    const discounts: Parameters<typeof discountApproval>[0] = {
      approval: approval === null ? null : { authorizers: [approver], error: null, ...approval },
      approve: vi.fn(async () => {}),
      cancelApproval: vi.fn(),
      approvalOverSheet: false,
    };
    const host = document.createElement("div");
    document.body.append(host);
    const outside = vi.fn();
    host.addEventListener("override-confirm", outside);
    host.addEventListener("override-cancel", outside);
    render(discountApproval(discounts), host);
    const dialog = host.querySelector<TillSupervisorOverrideDialog>(
      "till-supervisor-override-dialog[data-discount-approval]",
    );
    return { discounts, host, dialog, outside };
  };
  const fire = (target: Element, type: string, detail?: unknown) =>
    target.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));

  it("draws nothing while no Remove waits on a PIN", () => {
    const { dialog, host } = stepOf(null);
    expect(dialog).toBeNull();
    host.remove();
  });

  it("asks for the PIN with the step's words and sends it, the event stopping there", () => {
    const { discounts, dialog, host, outside } = stepOf({ prompt: "Takes 5.00 past" });
    expect(dialog!.reason).toBe("Takes 5.00 past");
    expect(dialog!.authorizers).toEqual([approver]);
    fire(dialog!, "override-confirm", { personId: "p-1", pin: "1234" });
    expect(discounts.approve).toHaveBeenCalledWith({ personId: "p-1", pin: "1234" });
    fire(dialog!, "override-cancel");
    expect(discounts.cancelApproval).toHaveBeenCalledOnce();
    expect(outside).not.toHaveBeenCalled();
    host.remove();
  });
});
