import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { formatMoney } from "@waitron/shared";
import {
  cleanupWidgets,
  loadPhoneFont,
  measured,
  mountWidget,
  pageAt,
  PHONE_FONT,
  resetPage,
} from "./test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import { codeMessage } from "../i18n/codes.js";
import {
  refusalField,
  type AdjustmentChoice,
  type AdjustTarget,
  type TillAdjustmentDialog,
} from "./adjustment-dialog.js";
import type { AdjustmentPreview, AdjustmentReason } from "../api/payments-api.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("en"));

function reason(id: string, over: Partial<AdjustmentReason> = {}): AdjustmentReason {
  return {
    id,
    name: id,
    kind: "comp",
    actions: ["comp"],
    noteRequired: false,
    maxPercentBp: null,
    maxAmount: null,

    ...over,
  };
}

const complaint = reason("Complaint", { actions: ["comp", "discount_percent"] });
const mistake = reason("Mistake", {
  kind: "void",
  actions: ["cancel"],
  noteRequired: true,
});
const regular = reason("Regular", { actions: ["discount_percent", "discount_amount"] });
const staffMeal = reason("Staff meal", { actions: ["comp", "discount_amount"] });
const allReasons = [complaint, mistake, regular, staffMeal];

const burger: AdjustTarget = {
  lineId: "line-1",
  name: "Burger",
  quantity: "1",
  total: "12.00",
  unitTotal: null,
};
const steaks: AdjustTarget = {
  lineId: "line-2",
  name: "Steak",
  quantity: "2",
  total: "50.00",
  unitTotal: "25.00",
};
const wholeBill: AdjustTarget = {
  lineId: null,
  name: "Whole bill",
  quantity: null,
  total: "50.00",
  unitTotal: null,
};
const voiding = reason("Void", { kind: "void", actions: ["cancel"] });

async function mount(over: Partial<TillAdjustmentDialog> = {}) {
  const { el } = await mountWidget<TillAdjustmentDialog>("till-adjustment-dialog", {
    kind: "comp",
    target: burger,
    reasons: allReasons,
    ...over,
  });
  return el;
}

const root = (el: TillAdjustmentDialog) => el.shadowRoot!;
const text = (el: Element | ShadowRoot) => (el.textContent ?? "").replace(/[ \t\n]+/g, " ").trim();
const reasonNames = (el: TillAdjustmentDialog) =>
  [...root(el).querySelectorAll<HTMLInputElement>('input[name="reason"]')].map((radio) =>
    radio.closest("label")!.textContent!.trim(),
  );
const continueButton = (el: TillAdjustmentDialog) =>
  root(el).querySelector<HTMLElement & { disabled: boolean }>("[data-adjust-continue]")!;
const confirmButton = (el: TillAdjustmentDialog) =>
  root(el).querySelector<HTMLElement & { disabled: boolean }>("[data-adjust-confirm]")!;
const actions = (el: TillAdjustmentDialog) =>
  root(el).querySelector<HTMLElement & { error: string }>("wt-form-actions")!;
const field = (el: TillAdjustmentDialog, name: string) =>
  root(el).querySelector<
    HTMLElement & {
      error: string;
      required: boolean;
      value: string;
      updateComplete: Promise<unknown>;
    }
  >(`:is(wt-input, wt-price-input)[name="${name}"]`)!;
const fieldsetError = (el: TillAdjustmentDialog, which: string) =>
  root(el).querySelector(`[data-error-for="${which}"]`)?.textContent?.trim() ?? "";

/** Every message the form shows: under each field, and above the action. */
const shownMessages = (el: TillAdjustmentDialog) => [
  ...[
    ...root(el).querySelectorAll<HTMLElement & { error: string }>("wt-input, wt-price-input"),
  ].map((input) => input.error),
  ...[...root(el).querySelectorAll("[data-error-for]")].map((error) => error.textContent!.trim()),
  actions(el).error,
];

async function chooseReason(el: TillAdjustmentDialog, name: string): Promise<void> {
  const radio = [...root(el).querySelectorAll<HTMLInputElement>('input[name="reason"]')].find(
    (candidate) => candidate.closest("label")!.textContent!.trim().split(" · ")[0] === name,
  )!;
  radio.click();
  await el.updateComplete;
}

async function choose(el: TillAdjustmentDialog, name: string, value: string): Promise<void> {
  root(el).querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`)!.click();
  await el.updateComplete;
}

async function type(el: TillAdjustmentDialog, name: string, value: string): Promise<void> {
  const input = field(el, name).shadowRoot!.querySelector("input")!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
}

function capture<T>(el: TillAdjustmentDialog, type: string): T[] {
  const seen: T[] = [];
  el.addEventListener(type, (event) => seen.push((event as CustomEvent<T>).detail));
  return seen;
}

async function press(button: HTMLElement, el: TillAdjustmentDialog): Promise<void> {
  button.click();
  await el.updateComplete;
}

const money = (amount: string) => formatMoney(amount, currentLocale());

it("keeps the larger type for discount choices in the full-screen panel", async () => {
  const el = await mount({ kind: "discount", target: wholeBill, panelInset: 0 });
  const control = root(el).querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
    'wt-segmented-control[name="discountKind"]',
  )!;
  control.style.setProperty("--wt-font-size-md", "19px");
  await control.updateComplete;
  const buttons = [...control.shadowRoot!.querySelectorAll('[role="radio"]')];
  expect(buttons.map((button) => getComputedStyle(button).fontSize)).toEqual([
    "19px",
    "19px",
    "19px",
  ]);
});

it("keeps the Spanish percentage choice's words whole in the phone panel", async () => {
  await pageAt(390, 800);
  const font = await loadPhoneFont();
  const previousLocale = currentLocale();
  try {
    setLocale("es-ES");
    const el = await mount({ kind: "discount", target: wholeBill, panelInset: 0 });
    el.style.setProperty("--wt-font-family", PHONE_FONT);
    const control = root(el).querySelector('wt-segmented-control[name="discountKind"]')!;
    const choice = control.shadowRoot!.querySelector('button[value="percent"]')!;
    const label = t("comp.a_percentage");
    const text = [...choice.childNodes].find((node) => node.textContent === label)!;
    const word = document.createRange();
    word.setStart(text, label.indexOf(" ") + 1);
    word.setEnd(text, label.length);

    expect(word.getClientRects()).toHaveLength(1);
    expect(choice.scrollWidth).toBeLessThanOrEqual(choice.clientWidth);
  } finally {
    setLocale(previousLocale);
    document.fonts.delete(font);
    await resetPage();
  }
});

describe("till-adjustment-dialog: the reasons it offers", () => {
  it("lists only the reasons that allow a cancel", async () => {
    const el = await mount({ kind: "cancel" });
    expect(reasonNames(el)).toEqual(["Mistake"]);
  });

  it("lists the reasons for the kind of discount chosen", async () => {
    const el = await mount({ kind: "discount", target: wholeBill });
    expect(reasonNames(el)).toEqual(["Complaint", "Regular"]);
    await chooseReason(el, "Complaint");

    await choose(el, "discountKind", "amount");

    expect(reasonNames(el)).toEqual(["Regular", "Staff meal"]);
    // The reason chosen does not allow an amount, so nothing stays chosen.
    expect(
      [...root(el).querySelectorAll<HTMLInputElement>('input[name="reason"]')].some(
        (radio) => radio.checked,
      ),
    ).toBe(false);
  });

  it("offers only the kinds of discount some reason allows", async () => {
    const el = await mount({ kind: "discount", target: wholeBill, reasons: [staffMeal] });
    expect(root(el).querySelector('input[name="discountKind"]')).toBeNull();
    expect(field(el, "amount")).not.toBeNull();
    expect(root(el).querySelector('wt-price-input[name="percent"]')).toBeNull();
  });

  it("says a manager must add a reason in the dashboard when none allows the action, and offers only Close", async () => {
    const el = await mount({ kind: "cancel", reasons: [complaint] });
    expect(text(root(el))).toContain(t("adjust.no_reasons"));
    expect(root(el).querySelector("[data-adjust-continue]")).toBeNull();
    const closed = capture(el, "adjust-close");
    await press(root(el).querySelector<HTMLElement>("[data-adjust-close]")!, el);
    expect(closed).toHaveLength(1);
  });

  it("says so for a discount when no reason allows either kind", async () => {
    const el = await mount({ kind: "discount", target: wholeBill, reasons: [mistake] });
    expect(text(root(el))).toContain(t("adjust.no_reasons"));
  });

  it("says Needs approval for a reason whose bill limit is 0, and the limit otherwise", async () => {
    const always = reason("Always", { maxAmount: "0.00" });
    const capped = reason("Capped", { maxAmount: "30.00" });
    const el = await mount({ reasons: [always, capped] });
    expect(reasonNames(el)).toEqual([
      "Always · Free · Needs approval",
      `Capped · Free · Bill limit: ${money("30.00")}`,
    ]);

    setLocale("es");
    const spanish = await mount({ reasons: [always, capped] });
    expect(reasonNames(spanish)).toEqual([
      "Always · Gratis · Necesita aprobación",
      `Capped · Gratis · Límite por cuenta: ${money("30.00")}`,
    ]);
  });
});

describe("till-adjustment-dialog: the form", () => {
  it("shows what it acts on before anything is done", async () => {
    const el = await mount({ kind: "comp", target: steaks });
    expect(text(root(el).querySelector("[data-adjust-scope]")!)).toBe(
      `Steak ×2 · ${money("50.00")}`,
    );
  });

  it.each([
    ["en-GB", "0.35"],
    ["es-ES", "0,35"],
  ])("writes a weighed line's quantity with the %s till's decimal mark", async (locale, shown) => {
    setLocale(locale);
    const ham: AdjustTarget = {
      lineId: "line-4",
      name: "Ham",
      quantity: "0.35",
      total: "7.00",
      unitTotal: null,
      weighed: true,
    };
    const el = await mount({ kind: "cancel", target: ham });
    expect(text(root(el).querySelector("[data-adjust-scope]")!)).toBe(
      `Ham ×${shown} · ${money("7.00")}`,
    );
  });

  it("tells staff, above the action, to discount the whole of a weighed line rather than part", async () => {
    const ham: AdjustTarget = {
      lineId: "line-4",
      name: "Ham",
      quantity: "0.333",
      total: "7.99",
      unitTotal: null,
      weighed: true,
    };
    const hint = (el: TillAdjustmentDialog) =>
      root(el).querySelector("[data-weighed-hint]")?.textContent?.trim() ?? null;
    const el = await mount({ kind: "comp", target: ham });
    expect(hint(el)).toBe(codeMessage("adjustment.weighed_partial"));
    expect(root(el).querySelector("[data-quantity]")).toBeNull();
    // Above the action: the last thing before the row holding it.
    expect(root(el).querySelector("[data-weighed-hint]")!.nextElementSibling!.tagName).toBe(
      "WT-FORM-ACTIONS",
    );
    expect(hint(await mount({ kind: "cancel", target: ham }))).toBeNull();
    expect(hint(await mount({ kind: "comp", target: burger }))).toBeNull();

    setLocale("es-ES");
    expect(hint(await mount({ kind: "comp", target: ham }))).toBe(
      codeMessage("adjustment.weighed_partial", "es"),
    );
  });

  it("titles an extra's cancel with an extra, and a dish's with an item, in both languages", async () => {
    const olives: AdjustTarget = { ...burger, name: "Olives (with Pizza)", extra: true };
    const heading = async (kind: TillAdjustmentDialog["kind"], target: AdjustTarget) =>
      root(await mount({ kind, target })).querySelector<HTMLElement & { heading: string }>(
        "wt-dialog",
      )!.heading;

    expect(await heading("cancel", olives)).toBe("Cancel an extra");
    expect(await heading("cancel", burger)).toBe("Cancel an item");

    setLocale("es-ES");
    expect(await heading("cancel", olives)).toBe("Cancelar un extra");
  });

  // Fails if cancelling an extra of a dish the kitchen has does not say the kitchen is told, or if
  // any other cancel starts saying so.
  it("says the kitchen is told when an extra of a fired dish is cancelled, and only then", async () => {
    const olives: AdjustTarget = { ...burger, name: "Olives (with Pizza)", extra: true };
    const lead = async (target: AdjustTarget) =>
      text(root(await mount({ kind: "cancel", target })).querySelector("p.lead")!);

    expect(await lead({ ...olives, kitchenTold: true })).toBe(
      "It comes off the bill, and the station is told.",
    );
    expect(await lead(olives)).toBe(t("table.cancel_sent"));
    expect(await lead(burger)).toBe(t("table.cancel_sent"));
    expect(t("table.cancel_sent")).toBe("It comes off the bill.");

    setLocale("es-ES");
    expect(await lead({ ...olives, kitchenTold: true })).toBe(
      "Se quitará de la cuenta y se avisará a la estación.",
    );
    expect(await lead(olives)).toBe("Se quitará de la cuenta.");
  });

  it("names the whole bill for a bill discount", async () => {
    const el = await mount({
      kind: "discount",
      target: {
        lineId: null,
        name: t("adjust.whole_bill"),
        quantity: null,
        total: "42.48",
        unitTotal: null,
      },
    });
    expect(text(root(el).querySelector("[data-adjust-scope]")!)).toBe(
      `${t("adjust.whole_bill")} · ${money("42.48")}`,
    );
  });

  it("marks the reason and the value required, and explains an empty submission beside each field", async () => {
    const el = await mount({ kind: "discount", target: wholeBill });
    const asked = capture<AdjustmentChoice>(el, "adjust-preview");
    expect(root(el).querySelector("[data-reason-required]")).not.toBeNull();
    expect(field(el, "percent").required).toBe(true);
    expect(continueButton(el).disabled).toBe(false);

    await press(continueButton(el), el);

    expect(asked).toEqual([]);
    expect(fieldsetError(el, "reason")).toBe(t("adjust.reason_required"));
    expect(field(el, "percent").error).toBe(t("adjust.percent_invalid"));
    expect(actions(el).error).toBe("");
    expect(continueButton(el).disabled).toBe(true);

    await chooseReason(el, "Regular");
    expect(fieldsetError(el, "reason")).toBe("");
    expect(continueButton(el).disabled).toBe(true);
    await type(el, "percent", "12,5");
    expect(field(el, "percent").error).toBe("");
    expect(actions(el).error).toBe("");
    expect(continueButton(el).disabled).toBe(false);

    await press(continueButton(el), el);
    expect(asked).toEqual([
      { action: "discount_percent", reasonId: "Regular", note: null, percentBp: 1250 },
    ]);
  });

  it("enforces a note beside the note field when the chosen reason needs one", async () => {
    const el = await mount({ kind: "cancel" });
    const asked = capture<AdjustmentChoice>(el, "adjust-preview");
    expect(field(el, "note").required).toBe(false);
    await chooseReason(el, "Mistake");
    expect(field(el, "note").required).toBe(true);

    await press(continueButton(el), el);
    expect(field(el, "note").error).toBe(t("adjust.note_required"));
    expect(actions(el).error).toBe("");
    expect(asked).toEqual([]);

    await type(el, "note", "  wrong table  ");
    expect(field(el, "note").error).toBe("");
    await press(continueButton(el), el);
    expect(asked).toEqual([{ action: "cancel", reasonId: "Mistake", note: "wrong table" }]);
  });

  it("refuses a percentage above 100 and an amount above what it applies to", async () => {
    const el = await mount({ kind: "discount", target: wholeBill });
    await chooseReason(el, "Regular");
    await type(el, "percent", "101");
    await press(continueButton(el), el);
    expect(field(el, "percent").error).toBe(t("adjust.percent_invalid"));

    await choose(el, "discountKind", "amount");
    await chooseReason(el, "Regular");
    await type(el, "amount", "50.01");
    expect(field(el, "amount").error).toBe(
      t("adjust.amount_too_large").replace("{total}", money("50.00")),
    );
    await type(el, "amount", "2.555");
    expect(field(el, "amount").error).toBe(t("adjust.amount_invalid"));
  });

  it("sends an amount with a point, whichever separator was typed", async () => {
    const el = await mount({ kind: "discount", target: wholeBill, reasons: [staffMeal] });
    const asked = capture<AdjustmentChoice>(el, "adjust-preview");
    await chooseReason(el, "Staff meal");
    await type(el, "amount", "2,5");
    await press(continueButton(el), el);
    expect(asked).toEqual([
      { action: "discount_amount", reasonId: "Staff meal", note: null, amount: "2.5" },
    ]);
  });

  it("offers one or all of a line of several whole units, and sends one when chosen", async () => {
    const el = await mount({ kind: "cancel", target: steaks, reasons: [voiding] });
    const asked = capture<AdjustmentChoice>(el, "adjust-preview");
    const labels = [...root(el).querySelectorAll('input[name="quantity"]')].map((radio) =>
      radio.closest("label")!.textContent!.trim(),
    );
    expect(labels).toEqual([
      t("adjust.quantity_one"),
      t("adjust.quantity_all").replace("{n}", "2"),
    ]);
    await chooseReason(el, "Void");
    await press(continueButton(el), el);
    await choose(el, "quantity", "1");
    await press(continueButton(el), el);
    expect(asked).toEqual([
      { action: "cancel", reasonId: "Void", note: null },
      { action: "cancel", reasonId: "Void", note: null, quantity: "1" },
    ]);
  });

  it("goes back to all of the dish when All is chosen again", async () => {
    const el = await mount({ kind: "cancel", target: steaks, reasons: [voiding] });
    const asked = capture<AdjustmentChoice>(el, "adjust-preview");
    await chooseReason(el, "Void");
    await choose(el, "quantity", "1");
    await choose(el, "quantity", "all");
    await press(continueButton(el), el);
    expect(asked).toEqual([{ action: "cancel", reasonId: "Void", note: null }]);
  });

  it("continues on Enter in the note and in the amount", async () => {
    const el = await mount({ kind: "discount", target: wholeBill, reasons: [staffMeal] });
    const asked = capture<AdjustmentChoice>(el, "adjust-preview");
    await chooseReason(el, "Staff meal");
    for (const name of ["amount", "note"]) {
      await type(el, name, name === "amount" ? "2" : "Regular");
      field(el, name)
        .shadowRoot!.querySelector("input")!
        .dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
        );
      await el.updateComplete;
    }
    expect(asked).toEqual([
      { action: "discount_amount", reasonId: "Staff meal", note: null, amount: "2" },
      { action: "discount_amount", reasonId: "Staff meal", note: "Regular", amount: "2" },
    ]);
  });

  it("draws nothing until it is given what it acts on", async () => {
    const el = await mount({ target: null });
    expect(root(el).querySelector("wt-dialog")).toBeNull();
  });

  it("asks no quantity of a line that can only be done whole", async () => {
    const el = await mount({ kind: "cancel", target: burger });
    expect(root(el).querySelector('input[name="quantity"]')).toBeNull();
  });

  it("closes on Close and on Escape", async () => {
    const el = await mount();
    const closed = capture(el, "adjust-close");
    await press(root(el).querySelector<HTMLElement>("[data-adjust-close]")!, el);
    root(el).querySelector("wt-dialog")!.dispatchEvent(new CustomEvent("wt-close"));
    expect(closed).toHaveLength(2);
  });

  it("holds its actions, and cannot be closed, while a request is out", async () => {
    const el = await mount({ busy: true });
    expect(continueButton(el).disabled).toBe(true);
    expect(
      root(el).querySelector<HTMLElement & { disabled: boolean }>("[data-adjust-close]")!.disabled,
    ).toBe(true);
    expect(
      root(el).querySelector<HTMLElement & { dismissible: boolean }>("wt-dialog")!.dismissible,
    ).toBe(false);
    el.busy = false;
    await el.updateComplete;
    expect(
      root(el).querySelector<HTMLElement & { dismissible: boolean }>("wt-dialog")!.dismissible,
    ).toBe(true);
  });
});

describe("till-adjustment-dialog: what a request out holds still", () => {
  it("holds every field while a request is out", async () => {
    const el = await mount({ kind: "discount", target: wholeBill, busy: true });
    const fieldsets = [...root(el).querySelectorAll<HTMLFieldSetElement>("fieldset")];
    expect(fieldsets.length).toBeGreaterThan(0);
    expect(fieldsets.every((fieldset) => fieldset.disabled)).toBe(true);
    for (const name of ["percent", "note"])
      expect((field(el, name) as unknown as { disabled: boolean }).disabled).toBe(true);
  });

  it("confirms the choice it was previewed with, whatever the form now holds", async () => {
    const el = await mount({ kind: "cancel", target: steaks });
    await chooseReason(el, "Mistake");
    const previewed: AdjustmentChoice = {
      action: "cancel",
      reasonId: "Staff meal",
      note: "cold",
      quantity: "1",
    };
    el.choice = previewed;
    el.preview = {
      reduction: "25.00",
      nominalValue: "25.00",
      billTotal: { before: "25.00", after: "0.00" },
      needsApproval: null,
      lines: [],
    };
    await el.updateComplete;
    const confirmed = capture<AdjustmentChoice>(el, "adjust-confirm");

    expect(root(el).querySelector("[data-quantity-shown]")).not.toBeNull();
    expect(text(root(el))).toContain(t("adjust.reason_shown").replace("{reason}", "Staff meal"));
    expect(text(root(el))).toContain(t("adjust.note_shown").replace("{note}", "cold"));
    await press(confirmButton(el), el);
    expect(confirmed).toEqual([previewed]);
  });
});

describe("till-adjustment-dialog: before confirming", () => {
  const preview = (over: Partial<AdjustmentPreview> = {}): AdjustmentPreview => ({
    reduction: "12.00",
    nominalValue: "12.00",
    needsApproval: null,
    billTotal: { before: over.reduction ?? "12.00", after: "0.00" },
    lines: [],
    ...over,
  });

  async function atConfirm(
    over: Partial<TillAdjustmentDialog>,
    fill: (el: TillAdjustmentDialog) => Promise<void>,
  ) {
    const { preview: answer, ...rest } = over;
    const el = await mount(rest);
    const asked = capture<AdjustmentChoice>(el, "adjust-preview");
    await fill(el);
    await press(continueButton(el), el);
    expect(asked).toHaveLength(1);
    el.choice = asked[0]!;
    el.preview = answer ?? preview();
    await el.updateComplete;
    return { el, asked };
  }

  it("shows what the bill actually loses, and confirms the choice it previewed", async () => {
    const { el, asked } = await atConfirm({}, (el) => chooseReason(el, "Complaint"));
    const confirmed = capture<AdjustmentChoice>(el, "adjust-confirm");
    expect(text(root(el).querySelector("[data-takes-off]")!)).toBe(
      t("adjust.takes_off").replace("{amount}", money("12.00")),
    );
    expect(text(root(el))).toContain(t("adjust.reason_shown").replace("{reason}", "Complaint"));
    expect(text(root(el).querySelector("[data-adjust-scope]")!)).toBe(
      `Burger ×1 · ${money("12.00")}`,
    );
    expect(confirmButton(el).textContent!.trim()).toBe(t("comp.make_free").replace("{n}", "1"));

    await press(confirmButton(el), el);
    expect(confirmed).toEqual(asked);
  });

  it("says the set menu's 10% it replaces, under what the bill loses, and nothing when it replaces none", async () => {
    const { el } = await atConfirm(
      {
        preview: preview({
          replaces: { action: "discount_percent", percentBp: 1000, amount: "1.40" },
        }),
      },
      (el) => chooseReason(el, "Complaint"),
    );
    const replaces = root(el).querySelector("[data-replaces]")!;
    expect(text(replaces)).toBe("This replaces the set menu's 10% (−\u2060€1.40).");
    expect(root(el).querySelector("[data-takes-off]")!.nextElementSibling).toBe(replaces);
    expect(getComputedStyle(replaces).color).toBe(
      getComputedStyle(root(el).querySelector(".detail:not([data-replaces])")!).color,
    );

    el.preview = preview();
    await el.updateComplete;
    expect(root(el).querySelector("[data-replaces]")).toBeNull();
  });

  it.each([
    [
      "en",
      { action: "discount_amount", percentBp: null, amount: "2.00" },
      "This replaces the set menu's €2.00 discount.",
    ],
    [
      "en",
      { action: "comp", percentBp: null, amount: "14.00" },
      "This replaces the set menu being free (−\u2060€14.00).",
    ],
    [
      "es",
      { action: "discount_percent", percentBp: 1000, amount: "1.40" },
      "Sustituye el 10\u00a0% del menú (−1,40\u00a0€).",
    ],
    [
      "es",
      { action: "discount_amount", percentBp: null, amount: "2.00" },
      "Sustituye el descuento de 2,00\u00a0€ del menú.",
    ],
    [
      "es",
      { action: "comp", percentBp: null, amount: "14.00" },
      "Sustituye el menú gratis (−14,00\u00a0€).",
    ],
  ] as const)("says what it replaces in %s: %j", async (locale, replaced, sentence) => {
    setLocale(locale);
    const { el } = await atConfirm({ preview: preview({ replaces: replaced }) }, (el) =>
      chooseReason(el, "Complaint"),
    );
    expect(text(root(el).querySelector("[data-replaces]")!)).toBe(sentence);
  });

  it("restates that it acts on one of several units", async () => {
    const { el } = await atConfirm(
      { kind: "cancel", target: steaks, reasons: [voiding] },
      async (el) => {
        await chooseReason(el, "Void");
        await choose(el, "quantity", "1");
      },
    );
    expect(text(root(el).querySelector("[data-quantity-shown]")!)).toBe(
      t("adjust.quantity_shown").replace("{n}", "2"),
    );
  });

  it("says nothing of a quantity when it acts on all of the dish", async () => {
    const { el } = await atConfirm({ kind: "cancel", target: steaks, reasons: [voiding] }, (el) =>
      chooseReason(el, "Void"),
    );
    expect(root(el).querySelector("[data-quantity-shown]")).toBeNull();
  });

  it("names the reason's approvers for a comp, and asks for approval", async () => {
    const { el } = await atConfirm(
      {
        preview: preview({
          needsApproval: {
            by: "limit",
            permission: "adjustment.approve",
            limit: { kind: "reason", amount: "30.00", percentBp: null },
          },
        }),
      },
      (el) => chooseReason(el, "Complaint"),
    );
    expect(text(root(el).querySelector("[data-needs-approval]")!)).toBe(
      "Complaint needs an approver's PIN.",
    );
    expect(confirmButton(el).textContent!.trim()).toBe("Ask for approval");
  });

  it("says the till's own approval words, when it gives them, in place of the reason's", async () => {
    const { el } = await atConfirm(
      {
        approvalWords: "With this discount, Regular discounts take €49.50, €19.50 over its limit.",
        preview: preview({
          needsApproval: {
            by: "limit",
            permission: "adjustment.approve",
            limit: { kind: "reason", amount: "30.00", percentBp: null },
          },
        }),
      },
      (el) => chooseReason(el, "Complaint"),
    );
    expect(text(root(el).querySelector("[data-needs-approval]")!)).toBe(
      "With this discount, Regular discounts take €49.50, €19.50 over its limit.",
    );
  });

  it("names the reason's approvers in Spanish", async () => {
    setLocale("es");
    const { el } = await atConfirm(
      {
        preview: preview({
          needsApproval: {
            by: "limit",
            permission: "adjustment.approve",
            limit: { kind: "reason", amount: "30.00", percentBp: null },
          },
        }),
      },
      (el) => chooseReason(el, "Complaint"),
    );
    expect(text(root(el).querySelector("[data-needs-approval]")!)).toBe(
      es["adjust.approval_reason"].replace("{reason}", "Complaint"),
    );
  });

  it("names the bill's limit past it, and asks for approval", async () => {
    const { el } = await atConfirm(
      {
        kind: "discount",
        target: wholeBill,
        reasons: [regular],
        preview: preview({
          needsApproval: {
            by: "limit",
            permission: "adjustment.approve",
            limit: { kind: "bill", amount: "50.00", percentBp: null },
          },
        }),
      },
      async (el) => {
        await chooseReason(el, "Regular");
        await type(el, "percent", "30");
      },
    );
    expect(text(root(el).querySelector("[data-needs-approval]")!)).toBe(
      `This is past the bill's discount limit of ${money("50.00")}.`,
    );
    expect(confirmButton(el).textContent!.trim()).toBe("Ask for approval");
  });

  it("names the bill's limit past it in Spanish", async () => {
    setLocale("es");
    const { el } = await atConfirm(
      {
        preview: preview({
          needsApproval: {
            by: "limit",
            permission: "adjustment.approve",
            limit: { kind: "bill", amount: "50.00", percentBp: null },
          },
        }),
      },
      (el) => chooseReason(el, "Complaint"),
    );
    expect(text(root(el).querySelector("[data-needs-approval]")!)).toBe(
      es["adjust.approval_bill_limit"].replace("{limit}", money("50.00")),
    );
  });

  it("names refunds for a cancel, and asks for approval", async () => {
    const { el } = await atConfirm(
      {
        kind: "cancel",
        reasons: [reason("Void", { kind: "void", actions: ["cancel"] })],
        preview: preview({ needsApproval: { by: "refund", permission: "sale.refund" } }),
      },
      (el) => chooseReason(el, "Void"),
    );
    expect(text(root(el).querySelector("[data-needs-approval]")!)).toBe(
      "This needs the PIN of someone who can give refunds.",
    );
    expect(confirmButton(el).textContent!.trim()).toBe("Ask for approval");
  });

  it("names refunds for a cancel in Spanish", async () => {
    setLocale("es");
    const { el } = await atConfirm(
      {
        kind: "cancel",
        reasons: [reason("Void", { kind: "void", actions: ["cancel"] })],
        preview: preview({ needsApproval: { by: "refund", permission: "sale.refund" } }),
      },
      (el) => chooseReason(el, "Void"),
    );
    expect(text(root(el).querySelector("[data-needs-approval]")!)).toBe(
      "Esto necesita el PIN de alguien que pueda hacer devoluciones.",
    );
  });

  it("names no reason it no longer holds, still asking for a PIN", async () => {
    const { el } = await atConfirm(
      {
        preview: preview({
          needsApproval: {
            by: "limit",
            permission: "adjustment.approve",
            limit: { kind: "reason", amount: "30.00", percentBp: null },
          },
        }),
      },
      (el) => chooseReason(el, "Complaint"),
    );
    el.reasons = [staffMeal];
    await el.updateComplete;
    expect(text(root(el).querySelector("[data-needs-approval]")!)).toBe(
      "This needs the PIN of someone who can approve it.",
    );
  });

  it("names no reason it no longer holds in Spanish", async () => {
    setLocale("es");
    const { el } = await atConfirm(
      {
        preview: preview({
          needsApproval: {
            by: "limit",
            permission: "adjustment.approve",
            limit: { kind: "reason", amount: "30.00", percentBp: null },
          },
        }),
      },
      (el) => chooseReason(el, "Complaint"),
    );
    el.reasons = [staffMeal];
    await el.updateComplete;
    expect(text(root(el).querySelector("[data-needs-approval]")!)).toBe(
      "Esto necesita el PIN de alguien que pueda autorizarlo.",
    );
  });

  it("says when the prices allow a different amount than the one asked for", async () => {
    const { el } = await atConfirm(
      {
        kind: "discount",
        target: wholeBill,
        reasons: [staffMeal],
        preview: preview({ reduction: "3.28" }),
      },
      async (el) => {
        await chooseReason(el, "Staff meal");
        await type(el, "amount", "3.27");
      },
    );
    expect(text(root(el).querySelector("[data-takes-off]")!)).toBe(
      t("adjust.takes_off").replace("{amount}", money("3.28")),
    );
    expect(text(root(el))).toContain(
      t("adjust.nearest").replace("{amount}", money("3.28")).replace("{asked}", money("3.27")),
    );
    expect(confirmButton(el).textContent!.trim()).toBe(t("adjust.do_discount"));
  });

  it("says what the bill goes to when its change is not what the discount takes off", async () => {
    const shown = async (billTotal: AdjustmentPreview["billTotal"]) => {
      const { el } = await atConfirm({ preview: preview({ reduction: "1.60", billTotal }) }, (el) =>
        chooseReason(el, "Complaint"),
      );
      return text(root(el).querySelector("[data-takes-off]")!);
    };

    expect(await shown({ before: "14.00", after: "20.40" })).toBe(
      `The bill goes from ${money("14.00")} to ${money("20.40")}`,
    );
    expect(await shown({ before: "28.00", after: "26.40" })).toBe(
      t("adjust.takes_off").replace("{amount}", money("1.60")),
    );
    expect(await shown({ before: "14.00", after: "14.00" })).toBe(
      `The bill stays at ${money("14.00")}`,
    );

    setLocale("es-ES");
    expect(await shown({ before: "14.00", after: "20.40" })).toBe(
      "La cuenta pasa de 14,00\u00a0€ a 20,40\u00a0€",
    );
    expect(await shown({ before: "14.00", after: "14.00" })).toBe(
      "La cuenta sigue en 14,00\u00a0€",
    );
  });

  it("names no reason once the reasons no longer hold the one chosen", async () => {
    const { el } = await atConfirm({}, (el) => chooseReason(el, "Complaint"));
    el.reasons = [staffMeal];
    await el.updateComplete;
    expect(text(root(el))).not.toContain(t("adjust.reason_shown").replace("{reason}", "Complaint"));
    expect(root(el).querySelector("[data-takes-off]")).not.toBeNull();
  });

  it("goes back to the form, keeping what was chosen", async () => {
    const { el } = await atConfirm({ kind: "cancel" }, async (el) => {
      await chooseReason(el, "Mistake");
      await type(el, "note", "wrong table");
    });
    expect(confirmButton(el).textContent!.trim()).toBe(t("adjust.do_cancel"));
    expect(text(root(el))).toContain(t("adjust.note_shown").replace("{note}", "wrong table"));
    const edits = capture(el, "adjust-edit");
    await press(root(el).querySelector<HTMLElement>("[data-adjust-back]")!, el);
    expect(edits).toHaveLength(1);
    el.preview = null;
    await el.updateComplete;
    expect(field(el, "note").shadowRoot!.querySelector("input")!.value).toBe("wrong table");
  });
});

describe("till-adjustment-dialog: a refusal from the server", () => {
  it("puts a refusal that names a shown field under that field, keeps the action working, and clears it once the field changes", async () => {
    const el = await mount({ kind: "cancel" });
    await chooseReason(el, "Mistake");
    await type(el, "note", "x");
    el.refusal = "adjustment.note_required";
    await el.updateComplete;

    expect(field(el, "note").error).toBe(codeMessage("adjustment.note_required"));
    expect(actions(el).error).toBe("");
    expect(continueButton(el).disabled).toBe(false);

    await type(el, "note", "wrong table");
    expect(field(el, "note").error).toBe("");
    expect(actions(el).error).toBe("");
  });

  it("puts a refusal that names no shown field above the action, and the action stays enabled", async () => {
    const el = await mount({ kind: "cancel", refusal: "bill.received_exceeds_total" });
    expect(actions(el).error).toBe(codeMessage("bill.received_exceeds_total"));
    expect(continueButton(el).disabled).toBe(false);
  });

  it.each([
    "adjustment.action_not_allowed",
    "adjustment.note_required",
    "adjustment.exceeds_amount",
    "adjustment.approval_required",
    "adjustment.free_not_allowed",
    "adjustment.weighed_partial",
    "adjustment.quantity_invalid",
    "adjustment_reason.not_found",
    "bill.received_exceeds_total",
    "bill.refund_in_progress",
    "order.payment_in_flight",
    "tab.not_open",
  ])("shows %s in its own words", async (code) => {
    const el = await mount({ kind: "discount", target: wholeBill, refusal: code });
    expect(codeMessage(code)).not.toBe(codeMessage("server.internal"));
    expect(shownMessages(el).join(" ")).toContain(codeMessage(code));
  });

  it("keeps choices and Close usable when approval is required", async () => {
    const el = await mount({ kind: "discount", target: wholeBill });
    await chooseReason(el, "Regular");
    el.refusal = "adjustment.approval_required";
    await el.updateComplete;
    expect(actions(el).error).toBe("This needs the PIN of someone who can approve it.");
    expect(shownMessages(el).filter((message) => message !== "")).toHaveLength(1);
    expect(continueButton(el).disabled).toBe(false);
    expect(field(el, "percent").hasAttribute("disabled")).toBe(false);
    const radios = [...root(el).querySelectorAll<HTMLInputElement>('input[name="reason"]')];
    expect(radios.length).toBeGreaterThan(0);
    expect(radios.every((radio) => !radio.disabled)).toBe(true);

    // A refusal about no field stays until the next submission.
    await type(el, "percent", "5");
    expect(actions(el).error).toContain(codeMessage("adjustment.approval_required"));

    const sent = [
      ...capture(el, "adjust-preview"),
      ...capture(el, "adjust-confirm"),
      ...capture(el, "adjust-edit"),
    ];
    const closed = capture(el, "adjust-close");
    const close = root(el).querySelector<HTMLElement & { disabled: boolean }>(
      "[data-adjust-close]",
    )!;
    expect(close.disabled).toBe(false);
    await press(close, el);
    expect(closed).toHaveLength(1);
    expect(sent).toEqual([]);
  });

  it("puts the server's refusal of everything off under the value, in both languages", async () => {
    const el = await mount({ kind: "discount", target: wholeBill });
    await chooseReason(el, "Regular");
    await type(el, "percent", "99.99");
    el.refusal = "adjustment.free_not_allowed";
    await el.updateComplete;
    expect(field(el, "percent").error).toBe("This reason can't take everything off.");
    expect(actions(el).error).toBe("");
    setLocale("es");
    el.requestUpdate();
    await el.updateComplete;
    expect(field(el, "percent").error).toBe("Este motivo no puede quitarlo todo.");
    await type(el, "percent", "90");
    expect(field(el, "percent").error).toBe("");
  });

  it("says a discount over the simplified-invoice limit raises the bill, in both languages, and leaves the form usable", async () => {
    const el = await mount({ kind: "comp" });
    await chooseReason(el, "Complaint");
    await choose(el, "discountKind", "percent");
    await type(el, "percent", "10");
    el.refusal = "sale.total_exceeds_simplified_limit";
    await el.updateComplete;
    expect(actions(el).error).toBe(
      "This would raise the bill above the limit for a simplified invoice.",
    );
    expect(shownMessages(el).filter((message) => message !== "")).toHaveLength(1);
    expect(continueButton(el).disabled).toBe(false);
    expect(field(el, "percent").hasAttribute("disabled")).toBe(false);
    setLocale("es");
    el.requestUpdate();
    await el.updateComplete;
    expect(actions(el).error).toBe(
      "Esto subiría la cuenta por encima del límite de una factura simplificada.",
    );
  });

  it("offers no more off when a free comp would pass the simplified-invoice limit, in both languages", async () => {
    const el = await mount({ kind: "comp" });
    await chooseReason(el, "Complaint");
    el.refusal = "sale.total_exceeds_simplified_limit";
    await el.updateComplete;
    expect(actions(el).error).toBe(
      "This would raise the bill above the limit for a simplified invoice.",
    );
    expect(continueButton(el).disabled).toBe(false);
    setLocale("es");
    el.requestUpdate();
    await el.updateComplete;
    expect(actions(el).error).toBe(
      "Esto subiría la cuenta por encima del límite de una factura simplificada.",
    );
  });

  it("explains required approval in Spanish", async () => {
    setLocale("es");
    const el = await mount({
      kind: "discount",
      target: wholeBill,
      refusal: "adjustment.approval_required",
    });
    expect(actions(el).error).toBe("Esto necesita el PIN de alguien que pueda autorizarlo.");
  });

  it("shows a refusal on the confirm step above the action", async () => {
    const el = await mount({ kind: "comp" });
    const asked = capture<AdjustmentChoice>(el, "adjust-preview");
    await chooseReason(el, "Complaint");
    await press(continueButton(el), el);
    el.choice = asked[0]!;
    el.preview = {
      reduction: "12.00",
      nominalValue: "12.00",
      billTotal: { before: "12.00", after: "0.00" },
      needsApproval: null,
      lines: [],
    };
    el.refusal = "order.payment_in_flight";
    await el.updateComplete;
    expect(actions(el).error).toBe(codeMessage("order.payment_in_flight"));
    expect(confirmButton(el).disabled).toBe(false);
  });

  it("names the field each refusal belongs to", () => {
    expect(refusalField("adjustment.note_required", "comp", false)).toBe("note");
    expect(refusalField("adjustment.exceeds_amount", "discount", false)).toBe("value");
    expect(refusalField("adjustment.over_limit", "comp", false)).toBeNull();
    expect(refusalField("adjustment.action_not_allowed", "comp", false)).toBe("reason");
    expect(refusalField("adjustment_reason.not_found", "comp", false)).toBe("reason");
    expect(refusalField("adjustment.weighed_partial", "discount", true)).toBe("quantity");
    expect(refusalField("adjustment.quantity_invalid", "comp", true)).toBe("quantity");
    expect(refusalField("adjustment.quantity_invalid", "comp", false)).toBeNull();
    expect(refusalField("adjustment.exceeds_amount", "comp", false)).toBeNull();
    expect(refusalField("adjustment.no_reduction", "discount", false)).toBe("value");
    expect(refusalField("adjustment.no_reduction", "comp", true)).toBeNull();
    expect(refusalField("adjustment.free_not_allowed", "discount", false)).toBe("value");
    expect(refusalField("adjustment.free_not_allowed", "comp", false)).toBeNull();
    expect(refusalField("bill.received_exceeds_total", "comp", false)).toBeNull();
  });
});

for (const locale of ["en", "es"]) {
  for (const value of ["05,50", "05.50", "000000005.50", "00.01"]) {
    it(`sends the leading-zero amount ${value} as an exact decimal in ${locale}`, async () => {
      setLocale(locale);
      const el = await mount({ kind: "discount", target: wholeBill, reasons: [staffMeal] });
      const asked = capture<AdjustmentChoice>(el, "adjust-preview");
      await chooseReason(el, "Staff meal");
      await type(el, "amount", value);
      await press(continueButton(el), el);
      expect(field(el, "amount").error).toBe("");
      expect(asked).toEqual([
        {
          action: "discount_amount",
          reasonId: "Staff meal",
          note: null,
          amount: value === "00.01" ? "0.01" : "5.50",
        },
      ]);
    });
  }

  it(`keeps the amount limits for leading-zero input in ${locale}`, async () => {
    setLocale(locale);
    const el = await mount({ kind: "discount", target: { ...wholeBill, total: "25.00" } });
    const asked = capture<AdjustmentChoice>(el, "adjust-preview");
    await choose(el, "discountKind", "amount");
    // Staff meal offers Free, so it may take the whole bill off (owner, 2026-10-28).
    await chooseReason(el, "Staff meal");
    for (const value of ["00.00", "0000000005.50", "05.555", "-05.50", "05,5.0"]) {
      await type(el, "amount", value);
      await press(continueButton(el), el);
      expect(field(el, "amount").error, value).toBe(t("adjust.amount_invalid"));
      expect(actions(el).error, value).toBe("");
      expect(continueButton(el).disabled, value).toBe(true);
    }
    await type(el, "amount", "025,01");
    expect(field(el, "amount").error).toBe(
      t("adjust.amount_too_large").replace("{total}", money("25.00")),
    );
    expect(continueButton(el).disabled).toBe(true);
    expect(asked).toEqual([]);
    await type(el, "amount", "025.00");
    expect(field(el, "amount").error).toBe("");
    expect(actions(el).error).toBe("");
    expect(continueButton(el).disabled).toBe(false);
    await press(continueButton(el), el);
    expect(asked).toEqual([
      {
        action: "discount_amount",
        reasonId: "Staff meal",
        note: null,
        amount: "25.00",
      },
    ]);
  });

  it(`decimal input in a till discount follows ${locale}`, async () => {
    setLocale(locale);
    const el = await mount({ kind: "discount", target: wholeBill, reasons: [staffMeal] });
    const asked = capture<AdjustmentChoice>(el, "adjust-preview");
    await chooseReason(el, "Staff meal");
    const control = field(el, "amount") as HTMLElement & { updateComplete: Promise<unknown> };
    await control.updateComplete;
    const native = control.shadowRoot!.querySelector("input")!;
    for (const separator of [".", ","]) {
      native.value = `2${separator}80`;
      native.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      await el.updateComplete;
      await control.updateComplete;
      expect(native.value).toBe(locale === "es" ? "2,80" : "2.80");
    }
    await press(continueButton(el), el);
    expect(asked).toEqual([
      { action: "discount_amount", reasonId: "Staff meal", note: null, amount: "2.80" },
    ]);
  });

  it(`draws the euro sign inside the amount box in ${locale}, not in its label`, async () => {
    setLocale(locale);
    const el = await mount({ kind: "discount", target: wholeBill, reasons: [staffMeal] });
    const asked = capture<AdjustmentChoice>(el, "adjust-preview");
    await chooseReason(el, "Staff meal");
    const amount = root(el).querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      'wt-price-input[name="amount"]',
    );
    expect(amount).not.toBeNull();
    await amount!.updateComplete;
    const box = amount!.shadowRoot!;
    expect(box.querySelector('[part="currency"]')?.textContent?.trim()).toBe("€");
    expect(
      box.querySelector(".amount-box")!.classList.contains(locale === "es" ? "after" : "before"),
    ).toBe(true);
    expect(box.querySelector("label")!.textContent).not.toContain("€");
    await type(el, "amount", locale === "es" ? "2,50" : "2.50");
    amount!
      .shadowRoot!.querySelector("input")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
    await el.updateComplete;
    expect(asked).toEqual([
      { action: "discount_amount", reasonId: "Staff meal", note: null, amount: "2.50" },
    ]);
  });

  it(`keeps the percentage a field without a currency sign in ${locale}`, async () => {
    setLocale(locale);
    const el = await mount({ kind: "discount", target: wholeBill, reasons: [regular] });
    await choose(el, "discountKind", "percent");
    const percent = root(el).querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      'wt-price-input[name="percent"]',
    );
    expect(percent).not.toBeNull();
    await percent!.updateComplete;
    expect(percent!.shadowRoot!.querySelector('[part="currency"]')).toBeNull();
    expect(percent!.shadowRoot!.querySelector('[part="unit"]')?.textContent?.trim()).toBe("%");
    expect(root(el).querySelector('[name="amount"]')).toBeNull();
  });
}

describe("till-adjustment-dialog: comping the whole bill", () => {
  const bill = (): AdjustTarget => ({
    lineId: null,
    name: t("adjust.whole_bill"),
    quantity: null,
    total: "40.00",
    unitTotal: null,
  });
  const mountBill = () =>
    mount({ kind: "discount", target: bill(), reasons: [complaint, regular, staffMeal] });
  const kindRadios = (el: TillAdjustmentDialog) => [
    ...root(el).querySelectorAll<HTMLInputElement>('input[name="discountKind"]'),
  ];
  const reasonChosen = (el: TillAdjustmentDialog) =>
    [...root(el).querySelectorAll<HTMLInputElement>('input[name="reason"]')].some(
      (radio) => radio.checked,
    );

  it("offers Free beside % and € under How much, with % chosen", async () => {
    const el = await mountBill();
    expect(kindRadios(el).map((radio) => radio.value)).toEqual(["free", "percent", "amount"]);
    expect(kindRadios(el).map((radio) => radio.closest("label")!.textContent!.trim())).toEqual([
      t("comp.free"),
      "%",
      "€",
    ]);
    expect(root(el).querySelector("[data-discount-kind] legend")!.textContent!.trim()).toBe(
      t("comp.how_much"),
    );
    expect(kindRadios(el).find((radio) => radio.checked)!.value).toBe("percent");
  });

  it("sends Free as a 100% percentage, asking no value, under the reasons that allow Free and a percentage", async () => {
    const el = await mountBill();
    await choose(el, "discountKind", "free");
    expect(root(el).querySelector('wt-price-input[name="percent"]')).toBeNull();
    expect(root(el).querySelector('[name="amount"]')).toBeNull();
    expect(reasonNames(el)).toEqual(["Complaint"]);
    await chooseReason(el, "Complaint");
    const previews = capture<AdjustmentChoice>(el, "adjust-preview");
    await press(continueButton(el), el);
    expect(previews).toEqual([
      { action: "discount_percent", reasonId: "Complaint", note: null, percentBp: 10000 },
    ]);

    await choose(el, "discountKind", "percent");
    expect(field(el, "percent")).not.toBeNull();
    expect(field(el, "percent").shadowRoot!.querySelector("input")!.value).toBe("");
    await chooseReason(el, "Complaint");
    await choose(el, "discountKind", "amount");
    expect(reasonChosen(el)).toBe(false);

    cleanupWidgets();
    const fresh = await mountBill();
    await chooseReason(fresh, "Regular");
    await choose(fresh, "discountKind", "free");
    expect(reasonChosen(fresh)).toBe(false);
  });

  it("refuses everything off the bill under a reason without Free, under the value (owner, 2026-10-28)", async () => {
    const el = await mountBill();
    const previews = capture<AdjustmentChoice>(el, "adjust-preview");
    await chooseReason(el, "Regular");
    await type(el, "percent", "100");
    await press(continueButton(el), el);
    expect(field(el, "percent").error).toBe(codeMessage("adjustment.free_not_allowed"));
    expect(continueButton(el).disabled).toBe(true);

    await choose(el, "discountKind", "amount");
    await chooseReason(el, "Regular");
    await type(el, "amount", "40.00");
    await press(continueButton(el), el);
    expect(field(el, "amount").error).toBe(codeMessage("adjustment.free_not_allowed"));
    expect(continueButton(el).disabled).toBe(true);
    expect(previews).toEqual([]);
  });

  it("puts a free bill's refusal above the action", async () => {
    const el = await mountBill();
    await choose(el, "discountKind", "free");
    await chooseReason(el, "Complaint");
    el.refusal = "adjustment.no_reduction";
    await el.updateComplete;
    const message = codeMessage("adjustment.no_reduction");
    expect(actions(el).error).toContain(message);
    expect(
      [...root(el).querySelectorAll("[data-error-for]")].map((error) => error.textContent!.trim()),
    ).not.toContain(message);
    expect(
      [
        ...root(el).querySelectorAll<HTMLElement & { error: string }>("wt-input, wt-price-input"),
      ].map((input) => input.error),
    ).not.toContain(message);
  });
});

describe("till-adjustment-dialog: amounts on the till keypad", () => {
  const padKey = (el: TillAdjustmentDialog, key: string) =>
    root(el)
      .querySelector("till-numeric-pad")!
      .shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!;
  async function pressPad(el: TillAdjustmentDialog, keys: string): Promise<void> {
    for (const key of keys) {
      padKey(el, key).click();
      await el.updateComplete;
    }
  }
  const native = (el: TillAdjustmentDialog, name: string) =>
    field(el, name).shadowRoot!.querySelector("input")!;

  it("types a discount amount on the keypad under the field, with the device keyboard shut", async () => {
    const el = await mount({ kind: "discount", target: wholeBill, reasons: [staffMeal] });
    const asked = capture<AdjustmentChoice>(el, "adjust-preview");
    await chooseReason(el, "Staff meal");
    await field(el, "amount").updateComplete;
    expect(native(el, "amount").inputMode).toBe("none");
    const pad = root(el).querySelector("till-numeric-pad")!;
    expect(field(el, "amount").compareDocumentPosition(pad)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await pressPad(el, "2.5");
    expect(field(el, "amount").value).toBe("2.5");
    await press(continueButton(el), el);
    expect(asked).toEqual([
      { action: "discount_amount", reasonId: "Staff meal", note: null, amount: "2.5" },
    ]);
  });

  it("types a percentage on the keypad, shown with a % unit and no currency", async () => {
    const el = await mount({ kind: "discount", target: wholeBill, reasons: [regular] });
    const asked = capture<AdjustmentChoice>(el, "adjust-preview");
    await choose(el, "discountKind", "percent");
    await chooseReason(el, "Regular");
    const percent = root(el).querySelector<
      HTMLElement & { unit: string; updateComplete: Promise<unknown> }
    >('wt-price-input[name="percent"]')!;
    await percent.updateComplete;
    expect(percent.unit).toBe("%");
    expect(percent.shadowRoot!.textContent).not.toContain("€");
    expect(native(el, "percent").inputMode).toBe("none");
    await pressPad(el, "12.5");
    await press(continueButton(el), el);
    expect(asked).toEqual([
      { action: "discount_percent", reasonId: "Regular", note: null, percentBp: 1250 },
    ]);
  });

  it("marks an out-of-range amount as it is typed, keeps Continue disabled and asks nothing", async () => {
    const el = await mount({ kind: "discount", target: wholeBill, reasons: [regular] });
    const asked = capture<AdjustmentChoice>(el, "adjust-preview");
    await choose(el, "discountKind", "percent");
    await chooseReason(el, "Regular");
    await pressPad(el, "101");
    expect(field(el, "percent").error).toBe(t("adjust.percent_invalid"));
    expect(continueButton(el).disabled).toBe(true);
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;

    await choose(el, "discountKind", "amount");
    await chooseReason(el, "Regular");
    await pressPad(el, "50.01");
    expect(field(el, "amount").error).toBe(
      t("adjust.amount_too_large").replace("{total}", money("50.00")),
    );
    expect(continueButton(el).disabled).toBe(true);
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(asked).toEqual([]);
  });

  it("opens the amount quiet, marks it once typed and cleared again, and asks nothing", async () => {
    const el = await mount({ kind: "discount", target: wholeBill, reasons: [regular] });
    const asked = capture<AdjustmentChoice>(el, "adjust-preview");
    await choose(el, "discountKind", "amount");
    await chooseReason(el, "Regular");
    expect(field(el, "amount").error).toBe("");
    await pressPad(el, "5");
    padKey(el, "backspace").click();
    await el.updateComplete;
    expect(field(el, "amount").value).toBe("");
    expect(field(el, "amount").error).toBe(t("adjust.amount_invalid"));
    expect(continueButton(el).disabled).toBe(true);
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(asked).toEqual([]);
    await choose(el, "discountKind", "percent");
    expect(field(el, "percent").value).toBe("");
    expect(field(el, "percent").error).toBe("");
  });

  it("presses Continue on the keypad's Enter", async () => {
    const el = await mount({ kind: "discount", target: wholeBill, reasons: [staffMeal] });
    const asked = capture<AdjustmentChoice>(el, "adjust-preview");
    await chooseReason(el, "Staff meal");
    await pressPad(el, "4");
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(asked).toEqual([
      { action: "discount_amount", reasonId: "Staff meal", note: null, amount: "4" },
    ]);
  });
});

describe("till-adjustment-dialog: the discount window's layout", () => {
  afterEach(resetPage);
  const body = (el: TillAdjustmentDialog) =>
    root(el).querySelector<HTMLElement>("wt-dialog > .body")!;
  const follows = (first: Element, second: Element) =>
    (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

  it.each(["amount", "percent"])(
    "puts the reason and the note above the %s field, its keypad last, and the buttons in the window's foot",
    async (kind) => {
      const el = await mount({ kind: "discount", target: wholeBill, reasons: [regular] });
      await choose(el, "discountKind", kind);
      const reasons = root(el).querySelector("[data-reasons]")!;
      const note = field(el, "note");
      const value = field(el, kind);
      const pad = root(el).querySelector("till-numeric-pad")!;
      expect(follows(reasons, note)).toBe(true);
      expect(follows(note, value)).toBe(true);
      expect(follows(value, pad)).toBe(true);
      expect(body(el).lastElementChild).toBe(pad);
      expect(actions(el).slot).toBe("footer");
      expect(actions(el).parentElement!.localName).toBe("wt-dialog");
    },
  );

  /** The keypad is fitted a frame after the dialog's contents change size, and redrawn after. */
  async function settled(el: TillAdjustmentDialog): Promise<void> {
    for (let step = 0; step < 3; step++) {
      await measured();
      await el.updateComplete;
    }
  }

  async function inView(el: TillAdjustmentDialog, kind: string): Promise<void> {
    await settled(el);
    const pad = root(el).querySelector<HTMLElement>("till-numeric-pad")!;
    const scroller = root(el).querySelector("wt-dialog")!.shadowRoot!.querySelector(".body")!;
    const visible = scroller.getBoundingClientRect();
    const heading = scroller.querySelector("h2")!;
    expect(heading.getBoundingClientRect().top).toBeGreaterThanOrEqual(visible.top);
    expect(field(el, kind).getBoundingClientRect().top).toBeGreaterThanOrEqual(visible.top);
    expect(pad.getBoundingClientRect().bottom).toBeLessThanOrEqual(visible.bottom + 0.5);
    expect(actions(el).getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
  }

  it.each([
    { width: 390, height: 844, kind: "amount", wrong: "50.01" },
    { width: 1024, height: 768, kind: "amount", wrong: "50.01" },
    { width: 390, height: 844, kind: "percent", wrong: "101" },
    { width: 1024, height: 768, kind: "percent", wrong: "101" },
  ])(
    "at $width × $height shows the heading, the $kind field, all four key rows and the buttons together, at rest and with an error",
    async ({ width, height, kind, wrong }) => {
      await pageAt(width, height);
      const el = await mount({ kind: "discount", target: wholeBill, reasons: [regular] });
      await choose(el, "discountKind", kind);
      await chooseReason(el, "Regular");
      await inView(el, kind);
      for (const key of wrong) {
        root(el)
          .querySelector("till-numeric-pad")!
          .shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!
          .click();
        await el.updateComplete;
      }
      expect(field(el, kind).error).not.toBe("");
      await inView(el, kind);
    },
  );

  it.each(
    [
      { kind: "amount", reason: staffMeal },
      { kind: "percent", reason: regular },
    ].flatMap((typed) =>
      [
        { width: 390, height: 844 },
        { width: 1024, height: 768 },
        { width: 1024, height: 1366 },
      ].flatMap((size) => ["en", "es"].map((locale) => ({ ...typed, ...size, locale }))),
    ),
  )(
    "at $width × $height in $locale never resizes or moves a key under the finger while the $kind is typed, its error showing and clearing",
    async ({ kind, reason, width, height, locale }) => {
      setLocale(locale);
      await pageAt(width, height);
      const el = await mount({ kind: "discount", target: wholeBill, reasons: [reason] });
      if (kind === "percent") await choose(el, "discountKind", "percent");
      await chooseReason(el, reason.name);
      await settled(el);
      const pad = root(el).querySelector("till-numeric-pad")!;
      const keys = () =>
        [...pad.shadowRoot!.querySelectorAll<HTMLElement>("[data-key]")].map((key) => {
          const { left, top, width, height } = key.getBoundingClientRect();
          return { key: key.dataset.key, left, top, width, height };
        });
      const atRest = keys();
      const errors: string[] = [];
      for (const key of "12.5") {
        pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
        await settled(el);
        errors.push(field(el, kind).error);
        expect(keys(), `after ${key}`).toEqual(atRest);
      }
      // "12." is not yet an amount: its error shows, then clears at the next digit.
      expect(errors.map((error) => error !== "")).toEqual([false, false, true, false]);
      expect(field(el, kind).value).toBe("12.5");
    },
  );

  it.each(["amount", "percent"])(
    "at 1024 × 768 lines the %s field and its keypad up with the note above them",
    async (kind) => {
      await pageAt(1024, 768);
      const el = await mount({ kind: "discount", target: wholeBill, reasons: [regular] });
      await choose(el, "discountKind", kind);
      await chooseReason(el, "Regular");
      await settled(el);
      const edges = (element: Element) => {
        const { left, right } = element.getBoundingClientRect();
        return { left: Math.round(left), right: Math.round(right) };
      };
      const note = edges(field(el, "note"));
      expect(edges(field(el, kind))).toEqual(note);
      expect(edges(root(el).querySelector("till-numeric-pad")!)).toEqual(note);
    },
  );

  it.each([
    { height: 768, compact: true },
    { height: 1366, compact: false },
  ])(
    "at 1024 × $height takes compact keys for a percentage only where the full ones would not fit (compact: $compact)",
    async ({ height, compact }) => {
      await pageAt(1024, height);
      const el = await mount({ kind: "discount", target: wholeBill, reasons: [regular] });
      await choose(el, "discountKind", "percent");
      await chooseReason(el, "Regular");
      await settled(el);
      expect(root(el).querySelector("till-numeric-pad")!.hasAttribute("compact")).toBe(compact);
    },
  );

  it.each([
    { width: 1024, height: 768, expected: 384 },
    { width: 390, height: 844, expected: 0.9 * 390 - 2 * 24 },
  ])(
    "keeps the discount window $expected px wide inside at $width px, before and after an error shows",
    async ({ width, height, expected }) => {
      await pageAt(width, height);
      const el = await mount({ kind: "discount", target: wholeBill, reasons: [regular] });
      await choose(el, "discountKind", "amount");
      await chooseReason(el, "Regular");
      expect(body(el).getBoundingClientRect().width).toBeCloseTo(expected, 0);
      await type(el, "amount", "50.01");
      expect(field(el, "amount").error).not.toBe("");
      expect(body(el).getBoundingClientRect().width).toBeCloseTo(expected, 0);
    },
  );
});
