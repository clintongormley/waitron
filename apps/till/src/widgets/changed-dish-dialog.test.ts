import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { render } from "lit";
import { commands, page, userEvent } from "vitest/browser";
import { slidIn } from "@waitron/ui/src/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import {
  changedDishWords,
  type ChangedDish,
  type ChangedDishItem,
  type ChangedDishView,
} from "../state/changed-dish-question.js";
import "./changed-dish-dialog.js";
import { changedDishQuestion, type TillChangedDishDialog } from "./changed-dish-dialog.js";
import {
  cleanupWidgets,
  expectSlidesAway,
  mountWidget,
  sizeActionsAsTheTill,
  segmentedButton,
  segmentedButtons,
} from "./test-helpers.js";

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

const burger: ChangedDish = {
  discountId: "d-burger",
  amount: "2.00",
  from: { name: "Burger", variantName: null },
  to: { name: "Burger", variantName: "Large" },
};
const soup: ChangedDish = {
  discountId: "d-soup",
  amount: "3.00",
  from: { name: "Soup", variantName: null },
  to: { name: "Soup", variantName: null },
};
const item = (changed: ChangedDish, over: Partial<ChangedDishItem> = {}): ChangedDishItem => ({
  discountId: changed.discountId,
  ...changedDishWords(changed),
  choice: null,
  value: "",
  error: null,
  ...over,
});
const viewOf = (over: Partial<ChangedDishView> = {}): ChangedDishView => ({
  heading: "Save blocked by a discount",
  back: "Back to the bill",
  items: [item(burger)],
  confirm: false,
  ready: false,
  refusal: null,
  approve: null,
  approval: null,
  ...over,
});

type Button = HTMLElementTagNameMap["wt-button"];
const all = (el: TillChangedDishDialog, selector: string) => [
  ...el.shadowRoot!.querySelectorAll<HTMLElement>(selector),
];
const one = <T extends HTMLElement = HTMLElement>(el: TillChangedDishDialog, selector: string) =>
  el.shadowRoot!.querySelector<T>(selector)!;
const text = (node: Element) => node.textContent!.replace(/\s+/g, " ").trim();

describe("till-changed-dish-dialog", () => {
  it("one discount: its sentence, Keep teal, Change amount and Remove outlined, one under the other", async () => {
    const { el } = await mountWidget<TillChangedDishDialog>("till-changed-dish-dialog", {
      view: viewOf(),
    });

    expect(text(one(el, "[data-check-heading]"))).toBe("Save blocked by a discount");
    expect(all(el, "[data-check-sentence]").map(text)).toEqual([
      "The Burger had €2.00 off. It is now the Burger (Large): keep the €2.00 off, change it or remove it?",
    ]);
    expect(all(el, "[data-check-label]")).toEqual([]);
    const buttons = all(el, "[data-changed-choice]") as Button[];
    expect(buttons.map((button) => [text(button), button.variant])).toEqual([
      ["Keep", "primary"],
      ["Change amount", "secondary"],
      ["Remove", "secondary"],
    ]);
    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
      "Keep: the €2.00 off the Burger",
      "Change amount: the €2.00 off the Burger",
      "Remove: the €2.00 off the Burger",
    ]);
    expect(buttons[0]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      buttons[1]!.getBoundingClientRect().top,
    );
    expect(all(el, "[data-changed-confirm]")).toEqual([]);
    expect(all(el, "wt-price-input")).toEqual([]);
    expect(text(one(el, "[data-check-back]"))).toBe("Back to the bill");
  });

  it("Change amount shows a required money field with its error inline, and Confirm waits", async () => {
    const { el } = await mountWidget<TillChangedDishDialog>("till-changed-dish-dialog", {
      view: viewOf({
        items: [item(burger, { choice: "edit", value: "0", error: "Enter no more" })],
        confirm: true,
      }),
    });

    const field = one<HTMLElementTagNameMap["wt-price-input"]>(el, "wt-price-input");
    const confirm = one<Button>(el, "[data-changed-confirm]");
    expect(confirm.disabled).toBe(false);
    expect(field.error).toBe("");
    confirm.click();
    await el.updateComplete;
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(field));
    expect(field.required).toBe(true);
    expect(field.label).toBe("New amount off");
    expect(field.error).toBe("Enter no more");
    expect(field.value).toBe("0");
    expect(one<Button>(el, "[data-changed-confirm]").disabled).toBe(true);
    expect(text(one(el, "[data-changed-confirm]"))).toBe("Confirm");
  });

  it("one discount with Change amount open: Change amount teal and pressed, Keep and Remove outlined", async () => {
    const { el } = await mountWidget<TillChangedDishDialog>("till-changed-dish-dialog", {
      view: viewOf({
        items: [item(burger, { choice: "edit", value: "1.50" })],
        confirm: true,
        ready: true,
      }),
    });

    const buttons = all(el, "[data-changed-choice]") as Button[];
    expect(
      buttons.map((button) => [
        text(button),
        button.variant,
        button.getAttribute("aria-description"),
        button.getAttribute("aria-pressed"),
      ]),
    ).toEqual([
      ["Keep", "secondary", null, "false"],
      ["Change amount", "primary", "Chosen", "true"],
      ["Remove", "secondary", null, "false"],
    ]);
    expect(one<Button>(el, "[data-changed-confirm]").variant).toBe("primary");
  });

  it("draws Confirm quiet while it waits for an answer or a valid amount, teal once it can be pressed", async () => {
    const { el } = await mountWidget<TillChangedDishDialog>("till-changed-dish-dialog", {
      view: viewOf({ items: [item(burger), item(soup)], confirm: true }),
    });
    const confirm = () => one<Button>(el, "[data-changed-confirm]");
    const state = () => [confirm().variant, confirm().disabled];

    expect(state()).toEqual(["secondary", true]);

    el.view = viewOf({
      items: [item(burger, { choice: "keep" }), item(soup, { choice: "remove" })],
      confirm: true,
      ready: true,
    });
    await el.updateComplete;
    expect(state()).toEqual(["primary", false]);

    el.view = viewOf({
      items: [item(burger, { choice: "edit", value: "9", error: "Enter no more" })],
      confirm: true,
    });
    await el.updateComplete;
    expect(state()).toEqual(["primary", false]);
    confirm().click();
    await el.updateComplete;
    expect(state()).toEqual(["secondary", true]);
  });

  it("an invalid amount is said under its field alone, with no line above Confirm, in English and Spanish", async () => {
    const invalid = viewOf({
      items: [item(burger, { choice: "edit", value: "9", error: "Enter no more" })],
      confirm: true,
    });
    const { el } = await mountWidget<TillChangedDishDialog>("till-changed-dish-dialog", {
      view: invalid,
    });
    one<Button>(el, "[data-changed-confirm]").click();
    await el.updateComplete;
    const messages = () => all(el, "[data-error]");

    expect(one<HTMLElementTagNameMap["wt-price-input"]>(el, "wt-price-input").error).toBe(
      "Enter no more",
    );
    expect(messages()).toEqual([]);

    setLocale("es");
    el.view = { ...invalid };
    await el.updateComplete;
    expect(one<HTMLElementTagNameMap["wt-price-input"]>(el, "wt-price-input").error).toBe(
      "Enter no more",
    );
    expect(messages()).toEqual([]);
    setLocale("en");

    el.view = viewOf({
      items: [item(burger, { choice: "edit", value: "1.50" })],
      confirm: true,
      ready: true,
    });
    await el.updateComplete;
    expect(one<HTMLElementTagNameMap["wt-price-input"]>(el, "wt-price-input").error).toBe("");
    expect(messages()).toEqual([]);
  });

  it("draws Confirm as tall as Keep, Change amount and Remove, at least 44", async () => {
    const { el } = await mountWidget<TillChangedDishDialog>("till-changed-dish-dialog", {
      view: viewOf({
        items: [item(burger, { choice: "edit", value: "1.50" })],
        confirm: true,
        ready: true,
      }),
    });

    const height = (node: HTMLElement) => node.getBoundingClientRect().height;
    const keep = height(one(el, '[data-changed-choice="keep"]'));
    sizeActionsAsTheTill(el);
    expect(
      getComputedStyle(one(el, "[data-changed-confirm]").shadowRoot!.querySelector("button")!)
        .fontSize,
    ).toBe("16px");
    expect(keep).toBeGreaterThanOrEqual(44);
    expect(all(el, "[data-changed-choice]").map(height)).toEqual([keep, keep, keep]);
    expect(height(one(el, "[data-changed-confirm]"))).toBe(keep);
  });

  it("several: each discount has its own named choices and checked answer", async () => {
    const { el } = await mountWidget<TillChangedDishDialog>("till-changed-dish-dialog", {
      view: viewOf({
        heading: "Save blocked by 2 discounts",
        items: [item(burger, { choice: "remove" }), item(soup)],
        confirm: true,
      }),
    });

    expect(all(el, "[data-check-label]").map(text)).toEqual([
      "Discount €2.00 · Burger",
      "Discount €3.00 · Soup",
    ]);
    const burgerChoices = page.getByRole("radiogroup", { name: "Discount €2.00 · Burger" });
    const soupChoices = page.getByRole("radiogroup", { name: "Discount €3.00 · Soup" });
    await expect.poll(() => burgerChoices.getByRole("radio").elements()).toHaveLength(3);
    expect(soupChoices.getByRole("radio").elements()).toHaveLength(3);
    await expect
      .element(burgerChoices.getByRole("radio", { name: "Remove: the €2.00 off the Burger" }))
      .toBeChecked();
    expect(burgerChoices.getByRole("radio", { checked: true }).elements()).toHaveLength(1);
    expect(soupChoices.getByRole("radio", { checked: true }).elements()).toHaveLength(0);

    const choice = vi.fn();
    const rawChange = vi.fn();
    el.addEventListener("changed-dish-choose", choice);
    el.addEventListener("wt-change", rawChange);
    await soupChoices.getByRole("radio", { name: "Remove: the €3.00 off the Soup" }).click();
    await burgerChoices.getByRole("radio", { name: "Keep: the €2.00 off the Burger" }).click();
    expect(choice.mock.calls.map(([event]) => event.detail)).toEqual([
      { discountId: "d-soup", choice: "remove" },
      { discountId: "d-burger", choice: "keep" },
    ]);
    expect(rawChange).not.toHaveBeenCalled();
  });

  it.each(["en", "es"])("fits all three %s choice labels on one line at 390 px", async (locale) => {
    const size = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(390, 844);
    onTestFinished(() => page.viewport(size.width, size.height));
    setLocale(locale);
    const { el } = await mountWidget<TillChangedDishDialog>("till-changed-dish-dialog", {
      view: viewOf({ items: [item(burger), item(soup)], confirm: true }),
    });
    const buttons = segmentedButtons(el.shadowRoot!, "wt-segmented-control");
    const lineCounts = buttons.map((button) => {
      const label = document.createRange();
      label.selectNodeContents(button);
      return label.getClientRects().length;
    });
    expect(lineCounts).toEqual([1, 1, 1]);
  });

  it("keeps a failed amount marked when another dish changes to Keep", async () => {
    const bad = item(burger, { choice: "edit", value: "0", error: "Too low" });
    const keep = item(soup, { choice: "keep" });
    const { el } = await mountWidget<TillChangedDishDialog>("till-changed-dish-dialog", {
      view: viewOf({
        items: [bad, item(soup, { choice: "edit", error: "Missing" })],
        confirm: true,
      }),
    });
    const confirm = () => one<Button>(el, "[data-changed-confirm]");
    confirm().click();
    await el.updateComplete;
    el.view = viewOf({ items: [bad, keep], confirm: true });
    await el.updateComplete;
    expect(one<HTMLElementTagNameMap["wt-price-input"]>(el, "wt-price-input").error).toBe(
      "Too low",
    );
    expect(confirm().disabled).toBe(true);
    el.view = viewOf({
      items: [item(burger, { choice: "remove" }), keep],
      confirm: true,
      ready: true,
    });
    await el.updateComplete;
    el.view = viewOf({ items: [bad, keep], confirm: true });
    await el.updateComplete;
    expect(confirm().disabled).toBe(false);
  });

  it.each([
    [390, 844],
    [1024, 768],
  ])("keeps Remove and Back in view after a failed press at %i × %i", async (width, height) => {
    const size = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, height);
    onTestFinished(() => page.viewport(size.width, size.height));
    const { el } = await mountWidget<TillChangedDishDialog>("till-changed-dish-dialog", {
      view: viewOf({
        items: [item(burger, { choice: "edit", value: "9", error: "Too much" })],
        confirm: true,
      }),
    });
    await slidIn(
      one(el, "wt-step-sheet")
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector("dialog")!,
    );
    one<Button>(el, "[data-changed-confirm]").click();
    await el.updateComplete;
    expect(one<HTMLElement & { compact: boolean }>(el, "till-numeric-pad").compact).toBe(true);
    expect(one(el, "[data-check-back]").getBoundingClientRect().bottom).toBeLessThanOrEqual(
      window.innerHeight,
    );
    const remove = one(el, '[data-changed-choice="remove"]').getBoundingClientRect();
    expect(remove.bottom).toBeLessThanOrEqual(
      one(el, "wt-form-actions").getBoundingClientRect().top,
    );
  });

  it("types each amount on one till keypad, under the amount it is typing into", async () => {
    const { el } = await mountWidget<TillChangedDishDialog>("till-changed-dish-dialog", {
      view: viewOf({
        items: [
          item(burger, { choice: "edit", value: "1" }),
          item(soup, { choice: "edit", value: "" }),
        ],
        confirm: true,
      }),
    });
    const heard = vi.fn();
    document.body.addEventListener("changed-dish-amount", heard);
    onTestFinished(() => document.body.removeEventListener("changed-dish-amount", heard));
    const pads = () => all(el, "till-numeric-pad");
    const fields = all(el, "wt-price-input") as HTMLElementTagNameMap["wt-price-input"][];
    await fields[0]!.updateComplete;
    expect(fields.map((field) => field.shadowRoot!.querySelector("input")!.inputMode)).toEqual([
      "none",
      "none",
    ]);
    expect(pads()).toHaveLength(1);
    expect(fields[0]!.compareDocumentPosition(pads()[0]!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(fields[1]!.compareDocumentPosition(pads()[0]!)).toBe(Node.DOCUMENT_POSITION_PRECEDING);
    expect(fields.map((field) => field.active)).toEqual([true, false]);
    pads()[0]!.shadowRoot!.querySelector<HTMLElement>('[data-key="5"]')!.click();

    fields[1]!.shadowRoot!.querySelector("input")!.focus();
    await el.updateComplete;
    expect(pads()).toHaveLength(1);
    expect(fields[1]!.compareDocumentPosition(pads()[0]!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(fields.map((field) => field.active)).toEqual([false, true]);
    pads()[0]!.shadowRoot!.querySelector<HTMLElement>('[data-key="2"]')!.click();

    await vi.waitFor(() => expect(heard).toHaveBeenCalledTimes(2));
    expect(heard.mock.calls.map(([event]) => event.detail)).toEqual([
      { discountId: "d-burger", value: "15" },
      { discountId: "d-soup", value: "2" },
    ]);
  });

  it("on a phone, with two dishes being changed, shows the compact keypad, Confirm and the second dish's start together", async () => {
    const size = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(390, 844);
    onTestFinished(() => page.viewport(size.width, size.height));
    const { el } = await mountWidget<TillChangedDishDialog>("till-changed-dish-dialog", {
      view: viewOf({
        heading: "Save blocked by 2 discounts",
        items: [
          item(burger, { choice: "edit", value: "" }),
          item(soup, { choice: "edit", value: "" }),
        ],
        confirm: true,
      }),
    });
    await slidIn(
      one(el, "wt-step-sheet")
        .shadowRoot!.querySelector("wt-dialog")!
        .shadowRoot!.querySelector("dialog")!,
    );
    const pad = one<HTMLElement & { compact: boolean }>(el, "till-numeric-pad");
    expect(pad.compact).toBe(true);
    const confirm = one(el, "[data-changed-confirm]");
    const shown = confirm.getBoundingClientRect();
    expect(shown.height).toBeGreaterThan(0);
    expect(shown.bottom).toBeLessThanOrEqual(window.innerHeight);
    expect(
      el
        .shadowRoot!.elementFromPoint(shown.left + shown.width / 2, shown.top + shown.height / 2)
        ?.closest("[data-changed-confirm]"),
    ).toBe(confirm);
    const second = one(
      el,
      '[data-changed-dish="d-soup"] [data-check-label]',
    ).getBoundingClientRect();
    expect(second.top).toBeGreaterThan(0);
    expect(second.bottom).toBeLessThanOrEqual(shown.top);
  });

  it.each([
    { width: 390, height: 844 },
    { width: 1024, height: 768 },
  ])(
    "at $width × $height, Confirm's foot reaches the sheet's bottom edge, so nothing scrolled shows below it",
    async ({ width, height }) => {
      const size = { width: window.innerWidth, height: window.innerHeight };
      await page.viewport(width, height);
      onTestFinished(() => page.viewport(size.width, size.height));
      const { el } = await mountWidget<TillChangedDishDialog>("till-changed-dish-dialog", {
        view: viewOf({
          heading: "Save blocked by 2 discounts",
          items: [
            item(burger, { choice: "edit", value: "2.5", error: "Enter no more than €2.00" }),
            item(soup, { choice: "edit", value: "" }),
          ],
          confirm: true,
        }),
      });
      const rows = one(el, "wt-step-sheet").shadowRoot!.querySelector<HTMLElement>(".rows")!;
      // The sheet rises into place: measure once it has.
      await vi.waitFor(() =>
        expect(rows.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight),
      );
      expect(rows.scrollHeight).toBeGreaterThan(rows.clientHeight);
      // Every point from Confirm down to the sheet's bottom edge is the foot, not what scrolls under it.
      const edge = rows.getBoundingClientRect();
      const confirm = one(el, "[data-changed-confirm]").getBoundingClientRect();
      expect(confirm.bottom).toBeLessThan(edge.bottom - 4);
      for (let y = confirm.bottom + 1; y < edge.bottom; y += 2) {
        const shown = el.shadowRoot!.elementFromPoint(edge.left + edge.width / 2, y);
        expect(shown, `at ${y}`).not.toBeNull();
        expect(shown!.closest("wt-form-actions"), `at ${y}`).not.toBeNull();
      }
      rows.scrollTop = rows.scrollHeight;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const back = one(el, "[data-check-back]").getBoundingClientRect();
      expect(back.top).toBeGreaterThanOrEqual(
        one(el, "wt-form-actions").getBoundingClientRect().bottom,
      );
      expect(back.bottom).toBeLessThanOrEqual(rows.getBoundingClientRect().bottom);
    },
  );

  it.each([
    { width: 390, height: 844 },
    { width: 1024, height: 768 },
  ])(
    "at $width × $height, a line tops Confirm's foot while the questions scroll under it, and the last question's Remove scrolls wholly clear of it",
    async ({ width, height }) => {
      const size = { width: window.innerWidth, height: window.innerHeight };
      await page.viewport(width, height);
      onTestFinished(() => page.viewport(size.width, size.height));
      const { el } = await mountWidget<TillChangedDishDialog>("till-changed-dish-dialog", {
        view: viewOf({
          heading: "Save blocked by 2 discounts",
          items: [
            item(burger, { choice: "edit", value: "2.5", error: "Enter no more than €2.00" }),
            item(soup, { choice: "edit", value: "" }),
          ],
          confirm: true,
        }),
      });
      const rows = one(el, "wt-step-sheet").shadowRoot!.querySelector<HTMLElement>(".rows")!;
      await vi.waitFor(() =>
        expect(rows.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight),
      );
      const foot = one(el, "wt-form-actions");
      const line = () => getComputedStyle(foot.shadowRoot!.querySelector("[data-bar]")!);
      expect(rows.scrollHeight).toBeGreaterThan(rows.clientHeight);
      expect(line().borderTopWidth).toBe("1px");
      expect(line().borderTopStyle).toBe("solid");
      expect(line().borderTopColor).toBe(
        getComputedStyle(one(el, ".block + .block")).borderTopColor,
      );
      rows.scrollTop = rows.scrollHeight;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(line().borderTopColor, "resting above Back at the end").toBe("rgba(0, 0, 0, 0)");
      const remove = segmentedButton(
        el.shadowRoot!,
        '[data-changed-dish="d-soup"] wt-segmented-control',
        "remove",
      )!;
      expect(remove.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        foot.getBoundingClientRect().top,
      );
    },
  );

  it.each([
    { width: 390, height: 844 },
    { width: 1024, height: 768 },
  ])(
    "at $width × $height, choosing the second dish's amount brings its question, field and keypad into view under the heading",
    async ({ width, height }) => {
      const size = { width: window.innerWidth, height: window.innerHeight };
      await page.viewport(width, height);
      onTestFinished(() => page.viewport(size.width, size.height));
      const { el } = await mountWidget<TillChangedDishDialog>("till-changed-dish-dialog", {
        view: viewOf({
          heading: "Save blocked by 2 discounts",
          items: [
            item(burger, { choice: "edit", value: "1.5" }),
            item(soup, { choice: "edit", value: "" }),
          ],
          confirm: true,
        }),
      });
      const rows = one(el, "wt-step-sheet").shadowRoot!.querySelector<HTMLElement>(".rows")!;
      await vi.waitFor(() =>
        expect(rows.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight),
      );
      // Staff scroll down to the Soup's field, under the Burger's keypad, and tap it.
      const field = one(el, '[data-changed-dish="d-soup"] wt-price-input');
      field.scrollIntoView({ block: "nearest" });
      await userEvent.click(field);
      await el.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const pad = one(el, "till-numeric-pad");
      expect(field.compareDocumentPosition(pad)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      const shown = rows.getBoundingClientRect();
      expect(one(el, "[data-check-heading]").getBoundingClientRect().bottom).toBeLessThanOrEqual(
        shown.top,
      );
      expect(one(el, "[data-check-heading]").getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
      const label = one(el, '[data-changed-dish="d-soup"] [data-check-label]');
      expect(label.getBoundingClientRect().top).toBeGreaterThanOrEqual(shown.top);
      const foot = one(el, "wt-form-actions").getBoundingClientRect();
      expect(field.getBoundingClientRect().bottom).toBeLessThanOrEqual(foot.top);
      expect(pad.getBoundingClientRect().bottom).toBeLessThanOrEqual(foot.top);
    },
  );

  it("says why the box refused the answers, as an alert in the danger colour", async () => {
    const { el, host } = await mountWidget<TillChangedDishDialog>("till-changed-dish-dialog", {
      view: viewOf({ refusal: "You may not change or remove discounts." }),
    });
    host.style.setProperty("--wt-color-danger", "rgb(13, 14, 15)");

    const refusal = one(el, ".form-message[role=alert]");
    expect(refusal.getAttribute("role")).toBe("alert");
    expect(text(refusal)).toBe("You may not change or remove discounts.");
    expect(getComputedStyle(refusal).color).toBe("rgb(13, 14, 15)");
  });

  it("sends each choice, the typed amount, Confirm and Back", async () => {
    const { el } = await mountWidget<TillChangedDishDialog>("till-changed-dish-dialog", {
      view: viewOf({
        items: [item(burger, { choice: "edit", value: "1.50" })],
        confirm: true,
        ready: true,
      }),
    });
    const types = [
      "changed-dish-choose",
      "changed-dish-amount",
      "changed-dish-confirm",
      "changed-dish-close",
    ];
    const heard = vi.fn();
    for (const type of types) document.body.addEventListener(type, heard);

    (all(el, "[data-changed-choice]")[2] as Button).click();
    one(el, "wt-price-input").dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "1.25" }, bubbles: true, composed: true }),
    );
    one<Button>(el, "[data-changed-confirm]").click();
    one<Button>(el, "[data-check-back]").click();
    await vi.waitFor(() => expect(heard).toHaveBeenCalledTimes(4));

    expect(heard.mock.calls.map(([event]) => [event.type, event.detail])).toEqual([
      ["changed-dish-choose", { discountId: "d-burger", choice: "remove" }],
      ["changed-dish-amount", { discountId: "d-burger", value: "1.25" }],
      ["changed-dish-confirm", null],
      ["changed-dish-close", null],
    ]);
    for (const type of types) document.body.removeEventListener(type, heard);
  });

  it("retries the staff read separately from the discount refusal", async () => {
    const retry = vi.fn(async () => {});
    const { el } = await mountWidget<TillChangedDishDialog>("till-changed-dish-dialog", {
      view: viewOf({
        refusal: "Why.",
        approve: "Ask for approval",
        approversFailure: { view: { failed: "discount_check.approvers_failed" }, retry },
      }),
    });

    expect(text(one(el, ".form-message"))).toBe("Why.");
    expect(all(el, "[data-changed-approve]")).toEqual([]);
    const button = one(el, "[data-first-read-retry]");
    expect(text(button)).toBe("Try again");
    button.click();
    expect((button as HTMLElement & { loading: boolean }).loading).toBe(true);
    expect(retry).toHaveBeenCalledOnce();
  });

  it("offers an approver's PIN under the refusal, and sends the PIN step's answer or its cancel", async () => {
    const martha = { personId: "p-m", displayName: "Martha" };
    const refused = viewOf({ refusal: "Why.", approve: "Ask for approval" });
    const { el } = await mountWidget<TillChangedDishDialog>("till-changed-dish-dialog", {
      view: refused,
    });
    const types = ["changed-dish-approve", "changed-dish-pin", "changed-dish-pin-cancel"];
    const heard = vi.fn();
    for (const type of types) document.body.addEventListener(type, heard);
    expect(all(el, "till-supervisor-override-dialog")).toEqual([]);

    const approve = one<Button>(el, "[data-changed-approve]");
    expect(text(approve)).toBe("Ask for approval");
    approve.click();
    el.view = { ...refused, approval: { authorizers: [martha], error: null, prompt: "Why." } };
    await el.updateComplete;
    const step = one<HTMLElementTagNameMap["till-supervisor-override-dialog"]>(
      el,
      "till-supervisor-override-dialog",
    );
    expect([step.authorizers, step.reason]).toEqual([[martha], "Why."]);
    for (const [type, detail] of [
      ["override-confirm", { personId: "p-m", pin: "7777" }],
      ["override-cancel", undefined],
    ] as const)
      step.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
    await vi.waitFor(() => expect(heard).toHaveBeenCalledTimes(3));

    expect(heard.mock.calls.map(([event]) => [event.type, event.detail])).toEqual([
      ["changed-dish-approve", null],
      ["changed-dish-pin", { personId: "p-m", pin: "7777" }],
      ["changed-dish-pin-cancel", null],
    ]);
    for (const type of types) document.body.removeEventListener(type, heard);
  });

  it("paints the sheet from its tokens", async () => {
    const { el, host } = await mountWidget<TillChangedDishDialog>("till-changed-dish-dialog", {
      view: viewOf({ items: [item(burger), item(soup)], confirm: true }),
    });
    const tokens = {
      "--wt-color-surface": "rgb(1, 2, 3)",
      "--wt-color-border": "rgb(4, 5, 6)",
      "--wt-color-text-muted": "rgb(7, 8, 9)",
      "--wt-color-primary-text": "rgb(10, 11, 12)",
      "--wt-font-size-md": "19px",
    };
    for (const [token, value] of Object.entries(tokens)) host.style.setProperty(token, value);

    const sheet = one(el, "wt-step-sheet").shadowRoot!.querySelector('[part="sheet"]')!;
    expect(getComputedStyle(sheet).backgroundColor).toBe(tokens["--wt-color-surface"]);
    expect(getComputedStyle(one(el, "[data-check-sentence]")).fontSize).toBe(
      tokens["--wt-font-size-md"],
    );
    expect(getComputedStyle(one(el, "[data-check-label]")).color).toBe(
      tokens["--wt-color-text-muted"],
    );
    expect(getComputedStyle(one(el, '[data-changed-dish="d-soup"]')).borderTopColor).toBe(
      tokens["--wt-color-border"],
    );
    const back = one<Button>(el, "[data-check-back]").shadowRoot!.querySelector("button")!;
    expect(getComputedStyle(back).color).toBe(tokens["--wt-color-primary-text"]);
  });
});

describe("changedDishQuestion", () => {
  it.each([
    ["slides away", false],
    ["goes at once", true],
  ] as const)("Escape closes the question at once, and the sheet %s", async (_, reduced) => {
    await commands.emulateReducedMotion(reduced);
    onTestFinished(() => commands.emulateReducedMotion(false));
    const { el: owner } = await mountWidget<HTMLDivElement>("div", {});
    owner.style.setProperty("--wt-duration-move", "9s");
    const closed = vi.fn(() => render(changedDishQuestion(null), owner));
    owner.addEventListener("changed-dish-close", closed);
    render(changedDishQuestion(viewOf()), owner);
    const el = owner.querySelector<TillChangedDishDialog>("till-changed-dish-dialog")!;
    await el.updateComplete;
    await el.shadowRoot!.querySelector("wt-step-sheet")!.updateComplete;
    const native = el
      .shadowRoot!.querySelector("wt-step-sheet")!
      .shadowRoot!.querySelector("wt-dialog")!
      .shadowRoot!.querySelector("dialog")!;
    await slidIn(native);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
    expect(native.matches(":modal")).toBe(false);
    if (reduced) {
      expect(el.isConnected).toBe(false);
      return;
    }
    await expectSlidesAway(el);
  });
});
