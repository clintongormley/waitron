import { EMPTY_REQUIRED } from "@waitron/ui";
import { sheetRefusal } from "./test-helpers.js";
// Layer: the Discount sheet's steps, taps and events. Every money and choice case lives in
// state/discount-answers.test.ts; these check only which step shows what and what each tap sends.
import { formatMoney, formatPercent } from "@waitron/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { actionSheetPart, slidIn } from "@waitron/ui/src/test-helpers.js";
import type { AdjustmentPreview, AdjustmentReason } from "../api/payments-api.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import type { AdjustTarget, AdjustmentChoice } from "../state/adjust-target.js";
import {
  cleanupWidgets,
  loadPhoneFont,
  mountWidget,
  PHONE_FONT,
  discountKindRadio,
  segmentedButtons,
} from "./test-helpers.js";
import type { DiscountPreviewDetail, TillDiscountSheet } from "./discount-sheet.js";
import "./discount-sheet.js";
import type { TillSupervisorOverrideDialog } from "./supervisor-override-dialog.js";
import { pastEarlyPress, usePressClock } from "./early-press.test-helpers.js";
import {
  expectApprovalStepFits,
  expectApprovalStepFollowsTheScreen,
  expectApprovalStepLinesUp,
  standInForFootBar,
} from "./approval-step.test-helpers.js";

usePressClock();
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const reason = (
  id: string,
  actions: AdjustmentReason["actions"],
  over: Partial<AdjustmentReason> = {},
): AdjustmentReason => ({
  id,
  name: id,
  kind: actions.includes("cancel") ? "void" : "comp",
  actions,
  noteRequired: false,
  maxPercentBp: null,
  maxAmount: null,
  ...over,
});
const complaint = reason("Complaint", ["comp", "discount_percent"], { maxPercentBp: 2000 });
const staffMeal = reason("Staff meal", ["comp"]);
const regular = reason("Regular", ["discount_percent", "discount_amount"]);
const noted = reason("Noted", ["comp", "discount_percent"], { noteRequired: true });
const notedFree = reason("Noted free", ["comp"], { noteRequired: true });
const voiding = reason("Void", ["cancel"]);
const reasons = [complaint, staffMeal, regular, noted, notedFree, voiding];

const row: AdjustTarget = {
  lineId: "dish",
  lineIds: ["dish", "dish-2"],
  name: "Croquettes",
  quantity: "2",
  total: "15.60",
  unitTotal: "7.80",
};
const single: AdjustTarget = {
  lineId: "burger",
  name: "Burger",
  quantity: "1",
  total: "14.00",
  unitTotal: null,
};
const cheese: AdjustTarget = {
  lineId: "cheese",
  name: "Cheese",
  quantity: "1",
  total: "2.00",
  unitTotal: null,
  extra: true,
};
const withExtras: AdjustTarget = { ...single, extras: [cheese] };
const bill: AdjustTarget = {
  lineId: null,
  name: "The whole bill",
  quantity: null,
  total: "40.00",
  unitTotal: null,
};

const preview = (over: Partial<AdjustmentPreview> = {}): AdjustmentPreview => ({
  reduction: "7.80",
  nominalValue: "7.80",
  needsApproval: null,
  billTotal: { before: "30.00", after: "22.20" },
  lines: [],
  ...over,
});

async function mount(props: Partial<TillDiscountSheet> = {}) {
  const { el } = await mountWidget<TillDiscountSheet>("till-discount-sheet", {
    target: row,
    reasons,
    ...props,
  });
  const previews: DiscountPreviewDetail[] = [];
  const confirms: AdjustmentChoice[] = [];
  const events: string[] = [];
  el.addEventListener("adjust-preview", (event) =>
    previews.push((event as CustomEvent<DiscountPreviewDetail>).detail),
  );
  el.addEventListener("adjust-confirm", (event) =>
    confirms.push((event as CustomEvent<AdjustmentChoice>).detail),
  );
  for (const name of ["adjust-back", "adjust-close"])
    el.addEventListener(name, () => events.push(name));
  await settle(el);
  await slidIn(actionSheetPart(root(el)));
  return { el, previews, confirms, events };
}
const root = (el: TillDiscountSheet) => el.shadowRoot!;
const sheet = (el: TillDiscountSheet) => root(el).querySelector("wt-step-sheet")!;
const find = <T extends Element = HTMLElement>(el: TillDiscountSheet, selector: string) =>
  root(el).querySelector<T & HTMLElement>(selector);
async function settle(el: TillDiscountSheet) {
  for (let pass = 0; pass < 2; pass++) {
    await el.updateComplete;
    await Promise.all(
      [...root(el).querySelectorAll("*")]
        .filter((node) => node.localName.includes("-"))
        .map(
          (node) => (node as HTMLElement & { updateComplete?: Promise<unknown> }).updateComplete,
        ),
    );
  }
}
async function tap(el: TillDiscountSheet, choice: string | HTMLElement) {
  await settle(el);
  pastEarlyPress();
  const control = typeof choice === "string" ? find(el, choice) : choice;
  expect(control).not.toBeNull();
  await userEvent.click(page.elementLocator(control!));
  await settle(el);
}
function pressEnter(field: HTMLElement, init: KeyboardEventInit = {}) {
  const event = { key: "Enter", bubbles: true, composed: true, cancelable: true, ...init };
  field.shadowRoot!.querySelector("input")!.dispatchEvent(new KeyboardEvent("keydown", event));
}
/** The host's answer to the last `adjust-preview`: busy while it is read, then the preview. */
async function answer(el: TillDiscountSheet, read: AdjustmentPreview | null, refusal?: string) {
  el.busy = true;
  await settle(el);
  el.busy = false;
  el.preview = read;
  el.refusal = refusal ?? null;
  await settle(el);
}
const button = (el: TillDiscountSheet) => find<HTMLElement>(el, "[data-discount-confirm]")!;
const buttonText = (el: TillDiscountSheet) => button(el).textContent!.trim();
const tile = (el: TillDiscountSheet, selector: string) =>
  find<HTMLElement & { disabled: boolean; selected: boolean; busy: boolean }>(el, selector)!;
async function stepCount(el: TillDiscountSheet) {
  const stepper = find(el, "wt-count-row")!.shadowRoot!.querySelector("wt-stepper")!;
  await stepper.updateComplete;
  await userEvent.click(
    page.elementLocator(stepper.shadowRoot!.querySelector('button[data-step="1"]')!),
  );
  await settle(el);
}

it("asks How many on a row of 2 from one portion, and not on a dish of 1, the bill or an extra", async () => {
  const { el, previews } = await mount();
  const count = find<HTMLElement & { value: number; max: number }>(el, "wt-count-row")!;
  expect([count.value, count.max]).toEqual([1, 2]);
  expect((count as unknown as { label: string }).label).toBe(t("adjust.quantity"));
  await tap(el, '[data-reason="Staff meal"]');
  expect(previews[0]!.quantity).toBe("1");
  await answer(el, null, "adjustment.no_reduction");
  await stepCount(el);
  await tap(el, '[data-reason="Staff meal"]');
  expect(previews[1]!.quantity).toBeUndefined();

  for (const target of [single, bill, cheese]) {
    const other = await mount({ target });
    expect(find(other.el, "wt-count-row"), target.name).toBeNull();
  }
});

it("draws a chevron on each reason that opens a further step, and none on one that finishes on the tap", async () => {
  const chevrons = (el: TillDiscountSheet) =>
    [...root(el).querySelectorAll<HTMLElementTagNameMap["wt-answer-row"]>("[data-reason]")].map(
      (row) => [row.getAttribute("label"), row.chevron],
    );
  const { el } = await mount();
  expect(chevrons(el)).toEqual([
    ["Complaint", true],
    ["Staff meal", false],
    ["Regular", true],
    ["Noted", true],
    ["Noted free", true],
  ]);
  const extras = await mount({ target: withExtras });
  expect(chevrons(extras.el)).toContainEqual(["Staff meal", true]);
});

it.each([
  ["en", "Free or a percentage · up to 20%"],
  ["gl-ES", `De balde ou unha porcentaxe · ata o ${formatPercent(20, "gl-ES")}`],
])("offers only discount reasons and describes the choices in %s", async (locale, words) => {
  setLocale(locale);
  const { el } = await mount();
  expect(find(el, '[data-reason="Void"]')).toBeNull();
  expect(find(el, '[data-reason="Complaint"]')!.getAttribute("description")).toBe(words);
});

it("a Free-only reason sends adjust-preview with oneTap on the tap, then stops on How much", async () => {
  const { el, previews } = await mount();
  await tap(el, '[data-reason="Staff meal"]');
  expect(previews).toEqual([
    {
      action: "comp",
      reasonId: "Staff meal",
      note: null,
      quantity: "1",
      lineIds: ["dish", "dish-2"],
      oneTap: true,
    },
  ]);
  el.busy = true;
  await settle(el);
  expect(find(el, '[data-reason="Staff meal"]')!.hasAttribute("busy")).toBe(true);
  el.busy = false;
  el.preview = preview({ billTotal: { before: "7.80", after: "0.00" } });
  await settle(el);
  expect(find(el, "[data-how-much]"), "a Free-only reason draws no kinds row").toBeNull();
  expect(find(el, "[data-discount-fact]")!.textContent!.trim()).toBe(
    "The bill goes from €7.80 to €0.00",
  );
  expect(buttonText(el)).toBe("Make 1 Croquettes free ·\u00a0−\u2060€7.80");
  expect(sheet(el).backLabel).toBe("Staff meal · Croquettes");
});

it("a one-tap Free that stopped on How much, after Back and the same reason, shows How much again and waits for its button", async () => {
  const { el, previews, confirms } = await mount();
  await tap(el, '[data-reason="Staff meal"]');
  await answer(el, preview({ billTotal: { before: "7.80", after: "0.00" } }));
  expect(find(el, "[data-discount-confirm]")).not.toBeNull();
  sheet(el).shadowRoot!.querySelector<HTMLElement>(".back")!.click();
  await settle(el);
  expect(find(el, "[data-discount-confirm]")).toBeNull();
  await tap(el, '[data-reason="Staff meal"]');
  expect(find(el, "[data-discount-confirm]")).not.toBeNull();
  expect(buttonText(el)).toBe("Make 1 Croquettes free · −⁠€7.80");
  expect(previews).toHaveLength(1);
  expect(confirms).toEqual([]);
  await tap(el, "[data-discount-confirm]");
  expect(confirms).toHaveLength(1);
});

it("a reason needing a note steps to few words, with a primary button, then to How much", async () => {
  const { el, previews } = await mount({ target: single });
  await tap(el, '[data-reason="Noted"]');
  expect(sheet(el).heading).toBe(t("cancel.few_words"));
  expect(sheet(el).backLabel).toBe("Noted · Burger");
  const confirm = find<HTMLElementTagNameMap["wt-button"]>(el, "[data-few-words-confirm]")!;
  expect(confirm.getAttribute("variant")).toBe("primary");
  expect(confirm.textContent!.trim()).toBe(t("adjust.continue"));
  const note = find<HTMLElementTagNameMap["wt-input"]>(el, "wt-input")!;
  expect(confirm.disabled).toBe(false);
  await tap(el, "[data-few-words-confirm]");
  expect(previews).toEqual([]);
  expect(note.error).toBe(EMPTY_REQUIRED);
  expect(note.matches(":focus-within")).toBe(true);
  expect(confirm.disabled).toBe(true);
  note.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: " cold " }, bubbles: true, composed: true }),
  );
  await settle(el);
  expect(note.error).toBe("");
  expect(confirm.disabled).toBe(false);
  await tap(el, "[data-few-words-confirm]");
  expect(find(el, "[data-discount-confirm]")).not.toBeNull();
  expect(previews).toEqual([{ action: "comp", reasonId: "Noted", note: "cold" }]);
  sheet(el).shadowRoot!.querySelector<HTMLElement>(".back")!.click();
  await settle(el);
  expect(sheet(el).heading).toBe(t("cancel.few_words"));
});

it("Enter marks a missing note and picking the reason again starts fresh", async () => {
  const { el, previews } = await mount({ target: single });
  await tap(el, '[data-reason="Noted"]');
  const field = find<HTMLElementTagNameMap["wt-input"]>(el, "wt-input")!;
  pressEnter(field);
  await settle(el);
  expect(field.error).toBe(EMPTY_REQUIRED);
  expect(field.matches(":focus-within")).toBe(true);
  expect(find<HTMLElementTagNameMap["wt-button"]>(el, "[data-few-words-confirm]")!.disabled).toBe(
    true,
  );
  expect(previews).toEqual([]);
  sheet(el).shadowRoot!.querySelector<HTMLElement>(".back")!.click();
  await tap(el, '[data-reason="Noted"]');
  expect(find<HTMLElementTagNameMap["wt-button"]>(el, "[data-few-words-confirm]")!.disabled).toBe(
    false,
  );
});

it("a Free-only reason needing a note sends from its few words, its button saying what it does", async () => {
  const { el, previews } = await mount({ target: single });
  await tap(el, '[data-reason="Noted free"]');
  const confirm = find(el, "[data-few-words-confirm]")!;
  expect(confirm.textContent!.trim()).toBe("Make 1 Burger free");
  find(el, "wt-input")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "cold" }, bubbles: true, composed: true }),
  );
  await tap(el, "[data-few-words-confirm]");
  expect(previews).toEqual([
    { action: "comp", reasonId: "Noted free", note: "cold", oneTap: true },
  ]);
});

it("leaves out the kinds a reason lacks, and opens on its first kind", async () => {
  const { el, previews } = await mount();
  await tap(el, '[data-reason="Regular"]');
  await expect.element(page.getByRole("radiogroup", { name: "How much" })).toBeInTheDocument();
  const radios = segmentedButtons(root(el), "[data-how-much]");
  expect(
    radios.map((radio) => [radio.value, radio.getAttribute("aria-checked"), radio.disabled]),
  ).toEqual([
    ["percent", "true", false],
    ["amount", "false", false],
  ]);
  expect(previews).toEqual([]);
  expect(
    button(el).hasAttribute("disabled") || (button(el) as { disabled?: boolean }).disabled,
  ).toBe(true);
});

it.each([
  ["a percentage", ["discount_percent"], "[data-quick]"],
  ["an amount", ["discount_amount"], 'wt-price-input[name="amount"]'],
] as const)(
  "draws no kinds row when the reason allows only %s, showing its own way in",
  async (_, actions, shown) => {
    const only = reason("Only", [...actions]);
    const { el } = await mount({ target: single, reasons: [only] });
    await tap(el, '[data-reason="Only"]');
    expect(find(el, "[data-how-much]"), "no row of one kind").toBeNull();
    expect(find(el, shown)).not.toBeNull();
    expect(find(el, "[data-discount-confirm]")).not.toBeNull();
  },
);

it("offers only the quick percentages at or under the reason's limit, then … for a typed one", async () => {
  const { el } = await mount();
  await tap(el, '[data-reason="Complaint"]');
  await answer(el, preview());
  await tap(el, discountKindRadio(el, "percent"));
  const quick = [...root(el).querySelectorAll("[data-quick]")].map((node) =>
    node.getAttribute("data-quick"),
  );
  expect(quick).toEqual(["10", "20"]);
  expect(find(el, "[data-quick-more]")).not.toBeNull();
  expect(find(el, "wt-price-input")).toBeNull();
  await tap(el, "[data-quick-more]");
  const field = find(el, 'wt-price-input[name="percent"]')!;
  expect((field as unknown as { label: string }).label).toBe(t("adjust.percent"));
  expect(root(el).activeElement).toBe(field);
  expect(find(el, "till-numeric-pad")).not.toBeNull();
});

it("lets the quick tiles a limit leaves fill the whole row", async () => {
  const capped = reason("Capped", ["discount_percent"], { maxPercentBp: 3000 });
  const { el } = await mount({ target: single, reasons: [capped] });
  await tap(el, '[data-reason="Capped"]');
  const tiles = [...root(el).querySelectorAll("[data-quick], [data-quick-more]")];
  expect(tiles).toHaveLength(3);
  const row = tiles[0]!.parentElement!.getBoundingClientRect();
  const last = tiles.at(-1)!.getBoundingClientRect();
  expect(Math.abs(row.right - last.right)).toBeLessThanOrEqual(
    1 + parseFloat(getComputedStyle(tiles[0]!.parentElement!).paddingRight),
  );
});

it("€ shows its typed field at once, and Enter sends it as one press", async () => {
  const { el, previews } = await mount({ target: single });
  await tap(el, '[data-reason="Regular"]');
  await tap(el, discountKindRadio(el, "amount"));
  const field = find(el, 'wt-price-input[name="amount"]')!;
  expect((field as unknown as { label: string }).label).toBe(t("adjust.amount"));
  expect(find(el, "[data-quick]")).toBeNull();
  field.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "3" }, bubbles: true, composed: true }),
  );
  await settle(el);
  expect(previews).toEqual([]);
  pressEnter(field);
  await settle(el);
  expect(previews).toEqual([
    { action: "discount_amount", reasonId: "Regular", note: null, amount: "3", oneTap: true },
  ]);
});

it("the button sends a typed € amount as one press, and a typed percentage as a question to read first", async () => {
  const { el, previews, confirms } = await mount({ target: single });
  await tap(el, '[data-reason="Regular"]');
  await tap(el, "[data-quick-more]");
  await type(el, "percent", "15");
  await tap(el, "[data-discount-confirm]");
  await answer(el, preview({ reduction: "2.10" }));
  await tap(el, discountKindRadio(el, "amount"));
  await type(el, "amount", "3");
  await tap(el, "[data-discount-confirm]");
  expect(previews).toEqual([
    { action: "discount_percent", reasonId: "Regular", note: null, percentBp: 1500 },
    { action: "discount_amount", reasonId: "Regular", note: null, amount: "3", oneTap: true },
  ]);
  expect(confirms).toEqual([]);
});

it.each([
  {
    name: "amount",
    value: "3",
    reduction: "2.99",
    action: { action: "discount_amount", amount: "3" },
  },
  {
    name: "percent",
    value: "15",
    reduction: "2.10",
    action: { action: "discount_percent", percentBp: 1500 },
  },
])(
  "Enter on a typed $name whose answer waits takes it off on a fresh Enter, never on a held one's repeats",
  async ({ name, value, reduction, action }) => {
    const { el, previews, confirms } = await mount({ target: single });
    await tap(el, '[data-reason="Regular"]');
    await tap(el, name === "amount" ? discountKindRadio(el, "amount") : "[data-quick-more]");
    const field = await type(el, name, value);
    const enter = async (repeat: boolean) => {
      pressEnter(field, { repeat });
      await settle(el);
    };
    await enter(false);
    await answer(el, preview({ reduction }));
    await enter(true);
    expect(previews).toHaveLength(1);
    expect(confirms).toEqual([]);
    await enter(false);
    expect(confirms).toEqual([{ reasonId: "Regular", note: null, ...action }]);
    expect(previews).toHaveLength(1);
  },
);

it.each(["ctrlKey", "altKey", "metaKey", "shiftKey", "isComposing"])(
  "Enter with %s on a typed amount asks nothing and takes nothing off, and a plain Enter still does",
  async (held) => {
    const { el, previews, confirms } = await mount({ target: single });
    await tap(el, '[data-reason="Regular"]');
    await tap(el, discountKindRadio(el, "amount"));
    const field = await type(el, "amount", "3");
    const sent: { previews: number; confirms: number }[] = [];
    const enter = async (init?: KeyboardEventInit) => {
      pressEnter(field, init);
      await settle(el);
      sent.push({ previews: previews.length, confirms: confirms.length });
    };
    await enter({ [held]: true });
    await enter();
    await answer(el, preview({ reduction: "2.99" }));
    await enter({ [held]: true });
    await enter();
    expect(sent).toEqual([
      { previews: 0, confirms: 0 },
      { previews: 1, confirms: 0 },
      { previews: 1, confirms: 0 },
      { previews: 1, confirms: 1 },
    ]);
  },
);

it("picking another What tile with an € amount typed asks about it without sending it as one press", async () => {
  const { el, previews } = await mount({ target: withExtras });
  await tap(el, '[data-reason="Regular"]');
  await tap(el, discountKindRadio(el, "amount"));
  await type(el, "amount", "1");
  await tap(el, '[data-discount-target="cheese"]');
  expect(previews).toEqual([
    { action: "discount_amount", reasonId: "Regular", note: null, amount: "1", lineId: "cheese" },
  ]);
});

it.each(["adjustment.no_reduction", "adjustment.exceeds_amount"])(
  "%s for an € amount sent as one press stays on How much with the amount typed",
  async (code) => {
    const { el } = await mount({ target: single });
    await tap(el, '[data-reason="Regular"]');
    await tap(el, discountKindRadio(el, "amount"));
    await type(el, "amount", "3");
    await tap(el, "[data-discount-confirm]");
    await answer(el, null, code);
    expect(sheetRefusal(sheet(el))).toBe(codeMessage(code));
    expect(find(el, 'wt-price-input[name="amount"]')).toHaveProperty("value", "3");
  },
);

it("a typed value fails its own check under the field, and asks nothing", async () => {
  const { el, previews } = await mount({ target: single });
  await tap(el, '[data-reason="Regular"]');
  await tap(el, "[data-quick-more]");
  const field = find<HTMLElement & { error: string }>(el, 'wt-price-input[name="percent"]')!;
  field.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "101" }, bubbles: true, composed: true }),
  );
  await settle(el);
  pressEnter(field);
  await settle(el);
  expect(previews).toEqual([]);
  expect(field.error).toBe(t("adjust.percent_invalid"));
});

const disabled = (el: TillDiscountSheet) =>
  (button(el) as unknown as { disabled: boolean }).disabled;
async function type(el: TillDiscountSheet, name: string, value: string) {
  const field = find<HTMLElement & { error: string }>(el, `wt-price-input[name="${name}"]`)!;
  field.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await settle(el);
  return field;
}

it.each([
  {
    kind: "€",
    open: "amount",
    name: "amount",
    value: "99",
    error: () =>
      t("adjust.amount_too_large").replace("{total}", () => formatMoney("14.00", currentLocale())),
  },
  {
    kind: "€",
    open: "amount",
    name: "amount",
    value: "abc",
    error: () => t("adjust.amount_invalid"),
  },
  {
    kind: "%",
    open: "[data-quick-more]",
    name: "percent",
    value: "101",
    error: () => t("adjust.percent_invalid"),
  },
  {
    kind: "%",
    open: "[data-quick-more]",
    name: "percent",
    value: "0",
    error: () => t("adjust.percent_invalid"),
  },
])(
  "a typed $kind $value that fails its own check greys the button and says so under the field on the first press",
  async ({ open, name, value, error }) => {
    const { el, previews, confirms } = await mount({ target: single });
    await tap(el, '[data-reason="Regular"]');
    await tap(el, open === "amount" ? discountKindRadio(el, open) : open);
    const field = await type(el, name, value);
    expect(disabled(el)).toBe(false);
    expect(field.error).toBe("");
    await tap(el, "[data-discount-confirm]");
    expect(root(el).activeElement).toBe(field);
    expect(field.error).toBe(error());
    expect(disabled(el)).toBe(true);
    expect(previews).toEqual([]);
    expect(confirms).toEqual([]);
  },
);

it("after a failed press a correction enables the button until the field is emptied", async () => {
  const { el } = await mount({ target: single });
  await tap(el, '[data-reason="Regular"]');
  await tap(el, discountKindRadio(el, "amount"));
  let field = await type(el, "amount", "99");
  await tap(el, "[data-discount-confirm]");
  expect([field.error !== "", disabled(el)]).toEqual([true, true]);
  field = await type(el, "amount", "3");
  expect([field.error, disabled(el)]).toEqual(["", false]);
  field = await type(el, "amount", "");
  expect([field.error, disabled(el)]).toEqual([EMPTY_REQUIRED, true]);
});

it("starts a new reason with a fresh amount after a failed press", async () => {
  const { el } = await mount({ target: single, reasons: [reason("Only", ["discount_amount"])] });
  await tap(el, '[data-reason="Only"]');
  await tap(el, "[data-discount-confirm]");
  expect(disabled(el)).toBe(true);
  sheet(el).shadowRoot!.querySelector<HTMLElement>(".back")!.click();
  await tap(el, '[data-reason="Only"]');
  expect(disabled(el)).toBe(false);
});

it("Enter checks a blank amount and switching to a typed percentage starts fresh", async () => {
  const { el, previews } = await mount({ target: single });
  await tap(el, '[data-reason="Regular"]');
  await tap(el, discountKindRadio(el, "amount"));
  expect(disabled(el)).toBe(false);
  const field = find<HTMLElement & { error: string }>(el, 'wt-price-input[name="amount"]')!;
  pressEnter(field);
  await settle(el);
  expect(field.error).toBe(EMPTY_REQUIRED);
  expect(disabled(el)).toBe(true);
  expect(previews).toEqual([]);
  await tap(el, discountKindRadio(el, "percent"));
  await tap(el, "[data-quick-more]");
  expect(disabled(el)).toBe(false);
});

describe("the button's amount on a 390 px phone", () => {
  const dot = (el: TillDiscountSheet) => find(el, "[data-discount-dot]");
  const off = (el: TillDiscountSheet) => find(el, "[data-discount-off]");
  const words = (el: TillDiscountSheet) => find(el, "[data-discount-words]")!;
  const lines = (element: Element) =>
    new Set([...element.getClientRects()].map((rect) => Math.round(rect.top))).size;
  beforeEach(() => page.viewport(390, 844));
  afterEach(() => page.viewport(1280, 900));

  it("keeps words and amount on one line with the dot where they fit", async () => {
    const { el } = await mount({ target: { ...row, name: "Tea" } });
    await tap(el, '[data-reason="Complaint"]');
    await answer(el, preview());
    expect(buttonText(el)).toBe("Make 1 Tea free ·\u00a0−\u2060€7.80");
    expect(lines(button(el).querySelector("[data-discount-label]")!)).toBe(1);
    expect(getComputedStyle(dot(el)!).display).not.toBe("none");
  });

  it.each([
    ["en", "Hand-cut Iberian ham croquettes with garlic mayonnaise"],
    ["es", "Homemade Iberian ham croquettes with the house garlic mayonnaise"],
    ["es", "Croquettes"],
  ])(
    "in %s, puts the amount on its own line, with no dot, where they do not fit: %s",
    async (locale, name) => {
      setLocale(locale);
      const { el } = await mount({ target: { ...row, name } });
      await tap(el, '[data-reason="Regular"]');
      await tap(el, "[data-quick='20']");
      await answer(el, preview({ reduction: "3.12" }));
      expect(getComputedStyle(dot(el)!).display).toBe("none");
      expect(off(el)!.textContent).toBe(locale === "en" ? "−\u2060€3.12" : "−3,12\u00a0€");
      expect(lines(off(el)!)).toBe(1);
      expect(off(el)!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        words(el).getBoundingClientRect().bottom - 1,
      );
      expect(button(el).getBoundingClientRect().right).toBeLessThanOrEqual(390);
    },
  );

  it("says a typed € amount once when the box takes off exactly that", async () => {
    const { el } = await mount();
    await tap(el, '[data-reason="Regular"]');
    await tap(el, discountKindRadio(el, "amount"));
    const field = find(el, 'wt-price-input[name="amount"]')!;
    field.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "5" }, bubbles: true, composed: true }),
    );
    await settle(el);
    pressEnter(field);
    await answer(el, preview({ reduction: "5.00" }));
    expect(buttonText(el)).toBe("Take €5.00 off 1 Croquettes");
    expect(off(el)).toBeNull();
    expect(dot(el)).toBeNull();
  });
});

it("How much opening on Free asks its preview at once; the button is busy until it comes, then confirms", async () => {
  const { el, previews, confirms } = await mount();
  await tap(el, '[data-reason="Complaint"]');
  expect(previews).toEqual([
    {
      action: "comp",
      reasonId: "Complaint",
      note: null,
      quantity: "1",
      lineIds: ["dish", "dish-2"],
    },
  ]);
  el.busy = true;
  await settle(el);
  expect((button(el) as unknown as { loading: boolean }).loading).toBe(true);
  expect(buttonText(el)).toBe("Make 1 Croquettes free");
  expect(sheet(el).shadowRoot!.querySelector(".sheet")!.getAttribute("aria-busy")).toBe("true");
  el.busy = false;
  el.preview = preview();
  await settle(el);
  expect(sheet(el).shadowRoot!.querySelector(".sheet")!.hasAttribute("aria-busy")).toBe(false);
  expect(buttonText(el)).toBe("Make 1 Croquettes free ·\u00a0−\u2060€7.80");
  expect(find(el, "[data-discount-fact]")).toBeNull();
  await tap(el, "[data-discount-confirm]");
  expect(confirms).toEqual([previews[0]]);
});

it("a changed choice after a preview asks again instead of confirming", async () => {
  const { el, previews, confirms } = await mount();
  await tap(el, '[data-reason="Complaint"]');
  await answer(el, preview());
  await tap(el, discountKindRadio(el, "percent"));
  expect(previews).toHaveLength(1);
  expect(buttonText(el)).not.toContain("−");
  await tap(el, '[data-quick="10"]');
  expect(previews[1]).toMatchObject({ action: "discount_percent", percentBp: 1000 });
  expect(tile(el, '[data-quick="10"]').selected).toBe(true);
  await answer(el, preview({ reduction: "0.78" }));
  await tap(el, "[data-quick-more]");
  const field = find(el, 'wt-price-input[name="percent"]')!;
  field.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "15" }, bubbles: true, composed: true }),
  );
  await settle(el);
  await tap(el, "[data-discount-confirm]");
  expect(confirms).toEqual([]);
  expect(previews[2]).toMatchObject({ action: "discount_percent", percentBp: 1500 });
});

it("a row whose members change after a preview goes back to the reasons and confirms nothing", async () => {
  const { el, confirms } = await mount();
  await tap(el, '[data-reason="Complaint"]');
  await answer(el, preview());
  el.target = { ...row, lineIds: ["dish", "dish-2", "dish-4"] };
  await settle(el);
  expect(find(el, "[data-discount-confirm]")).toBeNull();
  expect(find(el, '[data-reason="Complaint"]')).not.toBeNull();
  expect(confirms).toEqual([]);
});

it("a typed percentage that fails its check does not confirm the preview of the percentage it rounds to", async () => {
  const { el, previews, confirms } = await mount();
  await tap(el, '[data-reason="Complaint"]');
  await answer(el, preview());
  await tap(el, discountKindRadio(el, "percent"));
  await tap(el, '[data-quick="20"]');
  await answer(el, preview({ reduction: "1.56" }));
  await tap(el, "[data-quick-more]");
  const field = find<HTMLElement & { error: string }>(el, 'wt-price-input[name="percent"]')!;
  field.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "20.001" }, bubbles: true, composed: true }),
  );
  await settle(el);
  await tap(el, "[data-discount-confirm]");
  expect(confirms).toEqual([]);
  expect(previews).toHaveLength(2);
  expect(field.error).toBe(t("adjust.percent_invalid"));
});

it.each([
  ["Space", () => userEvent.keyboard("{ >}"), () => userEvent.keyboard("{/ }")],
  [
    "pointer",
    () => commands.mouseDownOn('[data-how-much] button[value="free"]'),
    () => commands.mouseUp(),
  ],
] as const)(
  "keeps Free checked and focused when a %s press crosses the preview on a reopened bar",
  async (gesture, press, release) => {
    const { el, previews } = await mount();
    await tap(el, '[data-reason="Regular"]');
    sheet(el).shadowRoot!.querySelector<HTMLButtonElement>(".back")!.click();
    await settle(el);
    await tap(el, '[data-reason="Complaint"]');
    const free = discountKindRadio(el, "free");
    const percent = discountKindRadio(el, "percent");
    free.focus();
    el.busy = true;
    await settle(el);
    expect(sheet(el).shadowRoot!.querySelector(".sheet")!.getAttribute("aria-busy")).toBe("true");
    const bar = root(el).querySelector("wt-segmented-control")!;
    const clicks = vi.fn();
    bar.addEventListener("click", clicks, { capture: true });
    await userEvent.click(free);
    await userEvent.keyboard("{Enter}");
    expect(clicks).not.toHaveBeenCalled();
    expect(bar.shadowRoot!.activeElement).toBe(free);

    bar.value = percent.value;
    bar.dispatchEvent(new CustomEvent("wt-change", { detail: { value: percent.value } }));
    await settle(el);
    expect([free.getAttribute("aria-checked"), percent.getAttribute("aria-checked")]).toEqual([
      "true",
      "false",
    ]);
    await press();
    try {
      el.busy = false;
      el.refusal = "management.request_invalid";
      await settle(el);
      if (gesture === "pointer") {
        // Release over Free so the sheet moving under the pointer cannot suppress the click for us.
        await userEvent.hover(free);
        const { x, y, width, height } = free.getBoundingClientRect();
        expect(bar.shadowRoot!.elementFromPoint(x + width / 2, y + height / 2)).toBe(free);
      }
    } finally {
      await release();
    }
    await settle(el);
    expect(previews).toHaveLength(1);
    expect(bar.shadowRoot!.activeElement).toBe(free);
  },
);

it("Dish and extras swaps the target for the chosen extra", async () => {
  const { el, previews } = await mount({ target: withExtras });
  expect(find(el, '[data-reason="Staff meal"]')).not.toBeNull();
  await tap(el, '[data-reason="Staff meal"]');
  expect(previews).toEqual([{ action: "comp", reasonId: "Staff meal", note: null }]);
  expect(tile(el, '[data-discount-target="burger"]').selected).toBe(true);
  expect((tile(el, '[data-discount-target="burger"]') as unknown as { label: string }).label).toBe(
    t("comp.whole_dish"),
  );
  await answer(el, preview());
  await tap(el, '[data-discount-target="cheese"]');
  expect(previews[1]).toEqual({
    action: "comp",
    reasonId: "Staff meal",
    note: null,
    lineId: "cheese",
  });
  expect(buttonText(el)).toBe("Make Cheese free");
});

it("names each What tile whose label another shares by its price, and no other tile", async () => {
  const pricier: AdjustTarget = { ...cheese, lineId: "cheese-2", total: "3.00" };
  const bacon: AdjustTarget = { ...cheese, lineId: "bacon", name: "Bacon", total: "1.50" };
  const { el } = await mount({ target: { ...single, extras: [cheese, pricier, bacon] } });
  await tap(el, '[data-reason="Complaint"]');
  const shown = [...el.shadowRoot!.querySelectorAll("[data-discount-target]")].map((option) => [
    option.getAttribute("data-discount-target"),
    option.shadowRoot!.querySelector("button")!.textContent!.replace(/\s+/g, " ").trim(),
  ]);

  expect(shown).toEqual([
    ["burger", t("comp.whole_dish")],
    ["cheese", `Cheese${formatMoney("2.00", currentLocale())}`],
    ["cheese-2", `Cheese${formatMoney("3.00", currentLocale())}`],
    ["bacon", "Bacon"],
  ]);
});

describe("the What row on a 390 px phone", () => {
  let phoneFont: FontFace;
  beforeEach(async () => {
    phoneFont = await loadPhoneFont();
    await page.viewport(390, 844);
  });
  afterEach(async () => {
    document.fonts.delete(phoneFont);
    await page.viewport(1280, 900);
  });
  async function inPhoneFont(el: TillDiscountSheet) {
    const host = el.parentElement!;
    host.style.setProperty("--wt-font-family", PHONE_FONT);
    host.style.fontFamily = "var(--wt-font-family)";
    await document.fonts.ready;
    await settle(el);
    const label = find(el, "[data-discount-target]")!.shadowRoot!.querySelector('[part="label"]')!;
    expect(getComputedStyle(label).fontFamily).toBe(PHONE_FONT);
  }
  const boxes = (el: TillDiscountSheet) =>
    [...root(el).querySelectorAll("[data-discount-target]")].map((option) => {
      const inner = option.shadowRoot!;
      return {
        button: inner.querySelector("button")!.getBoundingClientRect(),
        label: inner.querySelector('[part="label"]')!.getBoundingClientRect(),
      };
    });

  it("draws tiles of a row at one height, with room between a long name and the border", async () => {
    const extra = { ...cheese, name: "Coca-Cola Zero (with Cola)" };
    const { el } = await mount({
      target: {
        ...single,
        name: "Cola",
        extras: [
          { ...extra, total: "1.00" },
          { ...extra, lineId: "zero-2", total: "1.50" },
        ],
      },
    });
    await tap(el, '[data-reason="Staff meal"]');
    await inPhoneFont(el);
    const [whole, first, second] = boxes(el);
    expect(first!.button.top).toBeCloseTo(whole!.button.top, 0);
    expect(whole!.button.height).toBeCloseTo(first!.button.height, 0);
    for (const { button, label } of [whole!, first!, second!]) {
      expect(label.top - button.top).toBeGreaterThanOrEqual(4);
      expect(button.bottom - label.bottom).toBeGreaterThanOrEqual(4);
    }
  });

  it("keeps a tall What tile's words where they were in it when it is picked", async () => {
    const extra = { ...cheese, name: "Coca-Cola Zero (with Cola)" };
    const { el } = await mount({
      target: {
        ...single,
        name: "Cola",
        extras: [
          { ...extra, total: "1.00" },
          { ...extra, lineId: "zero-2", total: "1.50" },
        ],
      },
    });
    await tap(el, '[data-reason="Staff meal"]');
    await inPhoneFont(el);
    const inTile = () => {
      const { button, label } = boxes(el)[1]!;
      return [label.top - button.top, button.bottom - label.bottom, button.height];
    };
    const before = inTile();
    expect(before[2]).toBeGreaterThan(56);
    expect(tile(el, '[data-discount-target="cheese"]').selected).toBe(false);
    await tap(el, '[data-discount-target="cheese"]');
    await answer(el, preview());
    expect(tile(el, '[data-discount-target="cheese"]').selected).toBe(true);
    expect(inTile()).toEqual(before);
  });

  it("keeps one-line tiles at their usual height", async () => {
    const { el } = await mount({ target: withExtras });
    await tap(el, '[data-reason="Staff meal"]');
    await inPhoneFont(el);
    for (const { button } of boxes(el)) expect(button.height).toBeCloseTo(56, 0);
  });
});

describe("a tile chosen by keyboard keeps focus while its preview is read and after it arrives", () => {
  const bacon: AdjustTarget = { ...cheese, lineId: "bacon", name: "Bacon", total: "1.50" };
  const named = (host: Element | null | undefined) =>
    host?.getAttribute("data-discount-target") ??
    host?.getAttribute("data-quick") ??
    (host?.hasAttribute("data-quick-more") ? "…" : undefined);
  const focused = (el: TillDiscountSheet) => {
    const host = root(el).activeElement;
    return [named(host), host?.shadowRoot?.activeElement?.localName];
  };
  const busyTiles = (el: TillDiscountSheet) =>
    [...root(el).querySelectorAll<HTMLElement & { busy: boolean }>("wt-choice-tile")]
      .filter((each) => each.busy)
      .map(named);
  async function choose(el: TillDiscountSheet, selector: string, key: string) {
    find(el, selector)!.focus();
    await userEvent.keyboard(key);
    await settle(el);
    el.busy = true;
    await settle(el);
    const busy = busyTiles(el);
    await new Promise((done) => setTimeout(done, 150));
    el.busy = false;
    el.preview = preview();
    await settle(el);
    await new Promise((done) => setTimeout(done, 150));
    await settle(el);
    return busy;
  }

  it.each([
    ["{Enter}", "cheese"],
    [" ", "bacon"],
  ])("a What tile, by %j", async (key, id) => {
    const { el, previews } = await mount({ target: { ...single, extras: [cheese, bacon] } });
    await tap(el, '[data-reason="Staff meal"]');
    await answer(el, preview());
    await choose(el, `[data-discount-target="${id}"]`, key);
    expect(previews.at(-1)).toMatchObject({ lineId: id });
    expect(focused(el)).toEqual([id, "button"]);
  });

  it("a quick percentage", async () => {
    const { el } = await mount({ target: single });
    await tap(el, '[data-reason="Complaint"]');
    await answer(el, preview());
    await tap(el, discountKindRadio(el, "percent"));
    expect(await choose(el, '[data-quick="20"]', "{Enter}")).toEqual(["20"]);
    expect(focused(el)).toEqual(["20", "button"]);
  });

  it("the … tile, with a typed percentage, keeps its focus and the typed value while a preview is read", async () => {
    const { el, previews } = await mount({ target: single });
    await tap(el, '[data-reason="Complaint"]');
    await answer(el, preview());
    await tap(el, discountKindRadio(el, "percent"));
    await tap(el, "[data-quick-more]");
    const field = () =>
      find<HTMLElement & { value: string }>(el, 'wt-price-input[name="percent"]')!;
    field().dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "15" }, bubbles: true, composed: true }),
    );
    await settle(el);
    pressEnter(field());
    await settle(el);
    expect(previews).toHaveLength(2);
    find(el, "[data-quick-more]")!.focus();
    el.busy = true;
    await settle(el);
    await new Promise((done) => setTimeout(done, 150));
    await settle(el);
    expect(focused(el)).toEqual(["…", "button"]);
    expect(busyTiles(el)).toEqual(["…"]);
    expect(discountKindRadio(el, "percent").getAttribute("aria-checked")).toBe("true");
    expect([tile(el, "[data-quick-more]").selected, field().value]).toEqual([true, "15"]);
    expect(previews).toHaveLength(2);
    el.busy = false;
    el.preview = preview();
    await settle(el);
    expect(focused(el)).toEqual(["…", "button"]);
  });
});

it("a Space press begun on a chosen What tile while its preview is read and ended after a refusal sends nothing; a fresh press asks again", async () => {
  const bacon: AdjustTarget = { ...cheese, lineId: "bacon", name: "Bacon", total: "1.50" };
  const { el, previews } = await mount({ target: { ...single, extras: [cheese, bacon] } });
  await tap(el, '[data-reason="Staff meal"]');
  await answer(el, preview());
  find(el, '[data-discount-target="cheese"]')!.focus();
  await userEvent.keyboard("{Enter}");
  await settle(el);
  expect(previews).toHaveLength(2);
  el.busy = true;
  await settle(el);
  await userEvent.keyboard("{ >}");
  el.busy = false;
  el.preview = null;
  el.refusal = "management.request_invalid";
  await settle(el);
  await userEvent.keyboard("{/ }");
  await settle(el);
  expect(previews).toHaveLength(2);
  expect(sheetRefusal(sheet(el))).toBe("Request unsuccessful, please try again.");
  await userEvent.keyboard(" ");
  await settle(el);
  expect(previews).toHaveLength(3);
  expect(previews.at(-1)).toMatchObject({ lineId: "cheese" });
});

it("shows no Dish and extras tile on a dish without priced extras", async () => {
  const { el } = await mount({ target: single });
  await tap(el, '[data-reason="Complaint"]');
  expect(find(el, "[data-discount-target]")).toBeNull();
});

it.each([
  [
    "adjustment.action_not_allowed",
    "Complaint",
    "reasons",
    codeMessage("adjustment.action_not_allowed"),
  ],
  ["adjustment.no_reduction", "Complaint", "how-much", codeMessage("adjustment.no_reduction")],
  [
    "sale.total_exceeds_simplified_limit",
    "Complaint",
    "how-much",
    t("adjust.over_simplified_limit"),
  ],
  [
    "adjustment.quantity_invalid",
    "Complaint",
    "reasons",
    codeMessage("adjustment.quantity_invalid"),
  ],
  ["something.unknown", "Complaint", "how-much", "Request unsuccessful, please try again."],
  [
    "management.request_invalid",
    "Complaint",
    "how-much",
    "Request unsuccessful, please try again.",
  ],
] as const)(
  "the refusal %s lands on its step as the sheet's alert",
  async (code, picked, step, words) => {
    const { el } = await mount();
    await tap(el, `[data-reason="${picked}"]`);
    await answer(el, null, code);
    expect(sheetRefusal(sheet(el))).toBe(words);
    expect(sheet(el).querySelector(".form-message [data-danger-icon]")).not.toBeNull();
    if (step === "how-much") {
      const line = sheet(el).querySelector(".form-message")!;
      const bar = find(el, "[data-how-much]")!;
      expect(
        line.getBoundingClientRect().top -
          bar.getBoundingClientRect().bottom +
          parseFloat(getComputedStyle(bar).paddingBottom),
      ).toBeCloseTo(16, 0);
      expect(
        find(el, "[data-discount-confirm]")!.getBoundingClientRect().top -
          line.getBoundingClientRect().bottom,
      ).toBeCloseTo(12, 0);
    }
    const shown = {
      reasons: find(el, "[data-reason]") !== null && find(el, "[data-discount-confirm]") === null,
      "few-words": find(el, "[data-few-words-confirm]") !== null,
      "how-much": find(el, "[data-discount-confirm]") !== null,
    };
    expect(shown[step]).toBe(true);
  },
);

it("the refusal of a missing note lands on few words beside the note, not as the sheet's alert", async () => {
  const { el } = await mount();
  await tap(el, '[data-reason="Noted"]');
  find(el, "wt-input")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "x" }, bubbles: true, composed: true }),
  );
  await tap(el, "[data-few-words-confirm]");
  await answer(el, null, "adjustment.note_required");
  expect(find(el, "[data-few-words-confirm]")).not.toBeNull();
  expect(sheetRefusal(sheet(el))).toBe("");
  const note = find<HTMLElement & { error: string }>(el, "wt-input")!;
  expect(note.error).toBe(codeMessage("adjustment.note_required"));
  note.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "cold" }, bubbles: true, composed: true }),
  );
  await settle(el);
  expect(find<HTMLElement & { error: string }>(el, "wt-input")!.error).toBe("");
});

it("shows a refused one-tap discount below a long list on a short phone", async () => {
  const previous = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(390, 667);
    const { el } = await mount({
      reasons: [staffMeal, ...Array.from({ length: 10 }, (_, i) => reason(`Offer ${i}`, ["comp"]))],
    });
    await tap(el, '[data-reason="Staff meal"]');
    await answer(el, null, "adjustment.no_reduction");
    const rows = sheet(el).shadowRoot!.querySelector(".rows")!;
    const line = sheet(el).querySelector(".form-message")!;
    await sheet(el).updateComplete;
    expect(line.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      rows.getBoundingClientRect().bottom - parseFloat(getComputedStyle(rows).paddingBottom),
    );
    expect(line.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      rows.getBoundingClientRect().top,
    );
  } finally {
    await page.viewport(...previous);
  }
});

it("a refusal after a one-tap Free stays on the reasons", async () => {
  const { el } = await mount();
  await tap(el, '[data-reason="Staff meal"]');
  await answer(el, null, "adjustment.no_reduction");
  expect(sheetRefusal(sheet(el))).toBe(codeMessage("adjustment.no_reduction"));
  expect(find(el, "[data-discount-confirm]")).toBeNull();
  expect(find(el, '[data-reason="Staff meal"]')).not.toBeNull();
});

it.each([
  ["en", "Discount"],
  ["es", "Descuento"],
] as const)(
  "on a sent dish, in %s, the reasons are headed %s with Back named for the dish",
  async (locale, heading) => {
    setLocale(locale);
    const { el, events } = await mount({ backLabel: "Croquettes" });
    expect(sheet(el).heading).toBe(heading);
    expect(find(el, "[data-discount-title]"), "Back already names the dish").toBeNull();
    expect(sheet(el).nameDetail).toBe("");
    expect(sheet(el).backLabel).toBe("Croquettes");
    sheet(el).shadowRoot!.querySelector<HTMLElement>(".back")!.click();
    expect(events).toEqual(["adjust-back"]);
  },
);

it.each([
  ["en", "Discount"],
  ["es", "Descuento"],
] as const)(
  "every other way in, in %s, is headed %s over a title naming what it discounts, with no Back",
  async (locale, heading) => {
    setLocale(locale);
    const named = [
      [single, "Burger"],
      [{ ...bill, name: "Table 1 · Bill 1" }, "Table 1 · Bill 1"],
      [{ ...single, lineId: "menu", name: "Menu of the day", setMenu: true }, "Menu of the day"],
    ] as const;
    for (const [target, title] of named) {
      const { el } = await mount({ target });
      expect(sheet(el).heading).toBe(heading);
      expect(find(el, "[data-discount-title]")?.textContent?.trim(), title).toBe(title);
      expect(sheet(el).nameDetail, "name-detail carries the title").toBe(title);
      expect(sheet(el).shadowRoot!.querySelector(".back")).toBeNull();
    }
  },
);

it("draws the title as the frame's: large and bold under the small heading, lined up with the rows", async () => {
  const { el } = await mount({ target: { ...bill, name: "Table 1 · Bill 1" } });
  const title = getComputedStyle(find(el, "[data-discount-title]")!);
  // Phone 3's title: 18px, weight 600, 20px in from the edge, 4px above the rows.
  expect(title.fontSize).toBe("18px");
  expect(title.fontWeight).toBe("600");
  expect(title.paddingInlineStart).toBe("20px");
  expect(title.paddingBlockEnd).toBe("4px");
  expect(title.paddingBlockStart).toBe("0px");
  expect(title.color).not.toBe(getComputedStyle(sheet(el).shadowRoot!.querySelector("h2")!).color);
  await tap(el, '[data-reason="Regular"]');
  expect(find(el, "[data-discount-title]"), "How much is named by its Back").toBeNull();
  expect(sheet(el).nameDetail).toBe("");
});

it("names a set menu bare in Back, as its button does", async () => {
  const { el } = await mount({
    target: { ...single, lineId: "menu", name: "Menu of the day", setMenu: true },
  });
  await tap(el, '[data-reason="Regular"]');
  expect(sheet(el).backLabel).toBe("Regular · Menu of the day");
});

it("Back from How much returns to the reasons, named for the reason and the dish", async () => {
  const { el, events } = await mount({ target: single });
  await tap(el, '[data-reason="Regular"]');
  expect(sheet(el).backLabel).toBe("Regular · Burger");
  sheet(el).shadowRoot!.querySelector<HTMLElement>(".back")!.click();
  await settle(el);
  expect(find(el, "[data-discount-confirm]")).toBeNull();
  expect(find(el, '[data-reason="Regular"]')).not.toBeNull();
  expect(events).toEqual([]);
});

it("Escape sends adjust-close, and nothing while a preview is out", async () => {
  const { el, events } = await mount();
  await tap(el, '[data-reason="Complaint"]');
  el.busy = true;
  await settle(el);
  sheet(el).dispatchEvent(
    new CustomEvent("wt-step-sheet-dismiss", { detail: {}, bubbles: true, composed: true }),
  );
  expect(events).toEqual([]);
  el.busy = false;
  await settle(el);
  await userEvent.keyboard("{Escape}");
  expect(events).toEqual(["adjust-close"]);
});

it("goes back to the reasons when the reason being used is no longer offered", async () => {
  const { el } = await mount({ target: single });
  await tap(el, '[data-reason="Regular"]');
  expect(find(el, "[data-discount-confirm]")).not.toBeNull();
  el.reasons = reasons.filter((each) => each !== regular);
  await settle(el);
  expect(find(el, "[data-discount-confirm]")).toBeNull();
  expect(find(el, '[data-reason="Regular"]')).toBeNull();
  expect(find(el, '[data-reason="Complaint"]')).not.toBeNull();
});

it("moves focus between discount kinds with arrows and commits with Enter or Space", async () => {
  const { el, previews } = await mount({ target: single });
  await tap(el, '[data-reason="Complaint"]');
  await answer(el, preview());
  const free = discountKindRadio(el, "free");
  const percent = discountKindRadio(el, "percent");
  const bar = find(el, "[data-how-much]")!;
  free.focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(bar.shadowRoot!.activeElement).toBe(percent);
  expect(free.getAttribute("aria-checked")).toBe("true");
  expect(previews).toHaveLength(1);
  await userEvent.keyboard("{Enter}");
  await settle(el);
  expect(percent.getAttribute("aria-checked")).toBe("true");
  await userEvent.keyboard("{ArrowLeft}");
  expect(bar.shadowRoot!.activeElement).toBe(free);
  expect(previews).toHaveLength(1);
  await userEvent.keyboard(" ");
  await settle(el);
  expect(free.getAttribute("aria-checked")).toBe("true");
  expect(previews).toHaveLength(1);
});

it("Free after a percentage asks the box about Free again", async () => {
  const { el, previews } = await mount({ target: single });
  await tap(el, '[data-reason="Complaint"]');
  await answer(el, preview());
  await tap(el, discountKindRadio(el, "percent"));
  await tap(el, '[data-quick="10"]');
  await answer(el, preview({ reduction: "1.40" }));
  await tap(el, discountKindRadio(el, "free"));
  expect(previews).toEqual([
    { action: "comp", reasonId: "Complaint", note: null },
    { action: "discount_percent", reasonId: "Complaint", note: null, percentBp: 1000 },
    { action: "comp", reasonId: "Complaint", note: null },
  ]);
  expect(discountKindRadio(el, "free").getAttribute("aria-checked")).toBe("true");
});

it("a key typed into the € field asks nothing, and Enter routed to its keypad sends it as one press", async () => {
  const { el, previews } = await mount({ target: single });
  await tap(el, '[data-reason="Regular"]');
  await tap(el, discountKindRadio(el, "amount"));
  const field = find(el, 'wt-price-input[name="amount"]')!;
  field.dispatchEvent(
    new KeyboardEvent("keydown", { key: "4", bubbles: true, composed: true, cancelable: true }),
  );
  await settle(el);
  expect((field as unknown as { value: string }).value).toBe("4");
  expect(previews).toEqual([]);
  const pad = find(el, "till-numeric-pad")!;
  pad.dispatchEvent(new CustomEvent("pad-enter", { bubbles: true, composed: true }));
  await settle(el);
  expect(previews).toEqual([
    { action: "discount_amount", reasonId: "Regular", note: null, amount: "4", oneTap: true },
  ]);
});

it("on a sent dish, Back and Escape do nothing while a one-tap preview is out, and work once it answers", async () => {
  const { el, events } = await mount({ backLabel: "Croquettes" });
  await tap(el, '[data-reason="Staff meal"]');
  el.busy = true;
  await settle(el);
  await userEvent.click(page.elementLocator(sheet(el).shadowRoot!.querySelector(".back")!));
  await userEvent.keyboard("{Escape}");
  await settle(el);
  expect(events).toEqual([]);
  expect(find(el, '[data-reason="Staff meal"]')).not.toBeNull();
  el.busy = false;
  el.preview = preview({ billTotal: { before: "7.80", after: "0.00" } });
  await settle(el);
  expect(find(el, "[data-discount-confirm]")).not.toBeNull();
  await userEvent.click(page.elementLocator(sheet(el).shadowRoot!.querySelector(".back")!));
  await settle(el);
  expect(find(el, "[data-discount-confirm]")).toBeNull();
  await userEvent.click(page.elementLocator(sheet(el).shadowRoot!.querySelector(".back")!));
  await userEvent.keyboard("{Escape}");
  expect(events).toEqual(["adjust-back", "adjust-close"]);
});

describe("the approval step", () => {
  const marta = { personId: "m-1", displayName: "Marta" };
  const step = (el: TillDiscountSheet) =>
    root(el).querySelector<TillSupervisorOverrideDialog>("till-supervisor-override-dialog");
  const what = (el: TillDiscountSheet) => find(el, "[data-approval-what]")?.textContent?.trim();
  async function askApproval(el: TillDiscountSheet) {
    el.approval = { authorizers: [marta], error: null, reason: "Over the bill's limit" };
    await settle(el);
  }
  async function dropApproval(el: TillDiscountSheet) {
    el.approval = null;
    await settle(el);
  }

  it("moves the step between the side panel and the bottom as the screen turns, keeping what was typed", async () => {
    await page.viewport(1280, 800);
    const dish = document.createElement("button");
    document.body.append(dish);
    try {
      const { el } = await mount({ anchor: dish });
      standInForFootBar(el);
      await tap(el, '[data-reason="Complaint"]');
      await answer(el, preview());
      await askApproval(el);
      await expectApprovalStepFollowsTheScreen(el);
    } finally {
      dish.remove();
      await page.viewport(1280, 900);
    }
  });

  it("on a sideways phone keeps the buttons at the sheet's foot with every key above them, what is approved muted", async () => {
    await page.viewport(844, 390);
    try {
      const { el } = await mount();
      await tap(el, '[data-reason="Complaint"]');
      await answer(el, preview());
      await askApproval(el);
      await expectApprovalStepFits(el);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("starts every line of the step at the heading's left edge on a 390 px phone", async () => {
    await page.viewport(390, 844);
    try {
      const { el } = await mount();
      await tap(el, '[data-reason="Complaint"]');
      await answer(el, preview());
      await askApproval(el);
      await expectApprovalStepLinesUp(el);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("starts the sentence saying nobody can approve at the heading's left edge", async () => {
    await page.viewport(390, 844);
    try {
      const { el } = await mount();
      await tap(el, '[data-reason="Complaint"]');
      await answer(el, preview());
      el.approval = { authorizers: [], error: null, reason: "Over the bill's limit" };
      await settle(el);
      await expectApprovalStepLinesUp(el);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it.each(["en", "es"] as const)(
    "draws Approval needed, the button's words and amount and why in place of How much (%s)",
    async (locale) => {
      setLocale(locale);
      const { el } = await mount();
      await tap(el, '[data-reason="Complaint"]');
      await answer(el, preview());
      const words = buttonText(el).replace("·\u00a0", "· ");
      await askApproval(el);
      expect(sheet(el).heading).toBe(t("override.title"));
      expect(what(el)).toBe(words);
      if (locale === "en") expect(words).toBe("Make 1 Croquettes free · −\u2060€7.80");
      expect(sheet(el).nameDetail).toBe(words);
      expect(step(el)!.hasAttribute("step")).toBe(true);
      expect(step(el)!.hasAttribute("data-sheet-keep")).toBe(true);
      expect(step(el)!.authorizers).toEqual([marta]);
      expect(
        step(el)!.shadowRoot!.querySelector("[data-override-reason]")!.textContent!.trim(),
      ).toBe("Over the bill's limit");
      expect(find(el, "[data-discount-confirm], [data-how-much], [data-reason]")).toBeNull();
      expect(sheetRefusal(sheet(el))).toBe("");
      expect(sheet(el).backLabel).toBe("");
    },
  );

  it("goes back to How much with the choice, typed value and preview kept, whose button sends the same discount", async () => {
    const { el, previews, confirms } = await mount({ target: single });
    await tap(el, '[data-reason="Regular"]');
    await tap(el, discountKindRadio(el, "amount"));
    const field = find(el, 'wt-price-input[name="amount"]')!;
    field.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "3" }, bubbles: true, composed: true }),
    );
    await settle(el);
    pressEnter(field);
    await answer(el, preview({ reduction: "3.00", nominalValue: "3.00" }));
    const before = buttonText(el);
    await tap(el, "[data-discount-confirm]");
    await askApproval(el);
    await dropApproval(el);
    expect(step(el)).toBeNull();
    expect(discountKindRadio(el, "amount").getAttribute("aria-checked")).toBe("true");
    expect(find<HTMLElement & { value: string }>(el, 'wt-price-input[name="amount"]')!.value).toBe(
      "3",
    );
    expect(buttonText(el)).toBe(before);
    expect(sheet(el).backLabel).toBe("Regular · Burger");
    await tap(el, "[data-discount-confirm]");
    expect(previews).toHaveLength(1);
    expect(confirms).toEqual([
      { action: "discount_amount", reasonId: "Regular", note: null, amount: "3" },
      { action: "discount_amount", reasonId: "Regular", note: null, amount: "3" },
    ]);
  });

  it("goes back to How much with its button after one tap on a Free reason", async () => {
    const { el } = await mount();
    await tap(el, '[data-reason="Staff meal"]');
    el.busy = true;
    await settle(el);
    // The host applies a one-tap Free at once, so the preview arrives as it asks who approves.
    el.preview = preview({ billTotal: { before: "7.80", after: "0.00" } });
    await settle(el);
    el.busy = false;
    await askApproval(el);
    expect(find(el, "[data-discount-confirm]")).toBeNull();
    await dropApproval(el);
    expect(buttonText(el)).toBe("Make 1 Croquettes free ·\u00a0−\u2060€7.80");
  });

  it("passes the host's busy to the step, and a dismiss while busy closes nothing", async () => {
    const { el, events } = await mount();
    await tap(el, '[data-reason="Complaint"]');
    await answer(el, preview());
    await askApproval(el);
    el.busy = true;
    await settle(el);
    expect(step(el)!.busy).toBe(true);
    await userEvent.keyboard("{Escape}");
    await settle(el);
    expect(events).toEqual([]);
    el.busy = false;
    await settle(el);
    expect(step(el)!.busy).toBe(false);
    await userEvent.keyboard("{Escape}");
    expect(events).toEqual(["adjust-close"]);
  });
});
