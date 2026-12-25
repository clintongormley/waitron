import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formatMoney } from "@waitron/shared";
import { page, userEvent } from "vitest/browser";
import { actionSheetPart, slidIn } from "@waitron/ui/src/test-helpers.js";
import type { AdjustmentReason } from "../api/payments-api.js";
import type { CancellationRead } from "../api/line-cancel-types.js";
import type { CancelItemChoice } from "../state/cancel-answers.js";
import { es } from "../i18n/strings.js";
import { fill, setLocale, t } from "../i18n/t.js";
import { sheetRefusal, cleanupWidgets, mountWidget } from "./test-helpers.js";
import {
  chooseApprover,
  expectApprovalStepFollowsTheScreen,
  standInForFootBar,
  typeApproverPin,
} from "./approval-step.test-helpers.js";
import type { TillCancelSheet } from "./cancel-sheet.js";
import type { TillSupervisorOverrideDialog } from "./supervisor-override-dialog.js";
import "./cancel-sheet.js";
import { pastEarlyPress, usePressClock } from "./early-press.test-helpers.js";

usePressClock();
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const reason = (id: string, name: string, noteRequired = false): AdjustmentReason => ({
  id,
  name,
  actions: ["cancel"],
  noteRequired,
  maxPercentBp: null,
  maxAmount: null,
  kind: "void",
});
const house = reason("house", "House");
const other = reason("other", "Other", true);
const discountOnly: AdjustmentReason = { ...reason("comp", "Comp"), actions: ["discount_percent"] };

function consent(
  status: "open" | "settled" = "open",
  stage: "not_started" | "started" = "not_started",
  fired = true,
): CancellationRead {
  return {
    billId: "bill",
    revision: 4,
    billRevision: 2,
    context: {
      billStatus: status,
      stage,
      components: [
        {
          id: "ticket",
          lineId: "dish",
          state: stage === "started" ? "preparing" : "queued",
          firedAt: fired ? "2026-10-19T10:00:00Z" : null,
          requestedAt: null,
          stationId: "station-1",
          quantity: "3.000",
          kitchenQuantity: "3.000",
          servedQuantity: "0.000",
          cancelledQuantity: "0.000",
        },
      ],
    },
  };
}
function paid(): CancellationRead {
  return {
    ...consent("settled", "started"),
    saleId: "sale",
    refundValue: { quantity: "3.000", gross: "10.00" },
  };
}

async function mount(props: Partial<TillCancelSheet> = {}) {
  const { el } = await mountWidget<TillCancelSheet>("till-cancel-sheet", {
    lineId: "dish",
    name: "Croquetas",
    consent: consent(),
    reasons: [house, other, discountOnly],
    ...props,
  });
  const calls: CancelItemChoice[] = [];
  const events: string[] = [];
  el.addEventListener("cancel-item-choice", (event) =>
    calls.push((event as CustomEvent<CancelItemChoice>).detail),
  );
  for (const name of [
    "cancel-item-back",
    "cancel-item-close",
    "cancel-item-reasons",
    "cancel-item-confirm",
  ])
    el.addEventListener(name, () => events.push(name));
  await slidIn(actionSheetPart(root(el)));
  return { el, calls, events };
}
const root = (el: TillCancelSheet) => el.shadowRoot!;
const sheet = (el: TillCancelSheet) => root(el).querySelector("wt-step-sheet")!;
const labels = (el: TillCancelSheet) =>
  [...root(el).querySelectorAll("wt-answer-row")].map((row) => row.getAttribute("label"));
async function settle(el: TillCancelSheet) {
  await el.updateComplete;
  await sheet(el).updateComplete;
  await Promise.all(
    [...root(el).querySelectorAll("wt-answer-row")].map((row) => row.updateComplete),
  );
}
async function tap(el: TillCancelSheet, selector: string) {
  await settle(el);
  pastEarlyPress();
  const control = root(el).querySelector<HTMLElement>(selector);
  expect(control, selector).not.toBeNull();
  await userEvent.click(page.elementLocator(control!));
  await settle(el);
}
const answer = (words: string) => `[data-answer="${words}"]`;
async function stepCount(el: TillCancelSheet, step: 1 | -1) {
  const stepper = root(el).querySelector("wt-count-row")!.shadowRoot!.querySelector("wt-stepper")!;
  await stepper.updateComplete;
  await userEvent.click(
    page.elementLocator(stepper.shadowRoot!.querySelector(`button[data-step="${step}"]`)!),
  );
  await settle(el);
}

it("Not started yet sends the literal choice at once", async () => {
  const read = consent();
  const { el, calls } = await mount({ consent: read });
  expect(sheet(el).heading).toBe(t("table.cancel_line"));
  expect(labels(el)).toEqual([
    t("table.sent_not_started"),
    t("cancel.started_charge"),
    t("cancel.started_no_charge"),
  ]);
  await tap(el, answer("table.sent_not_started"));
  expect(calls).toEqual([
    {
      lineId: "dish",
      quantity: "1",
      outcome: "remove_charge",
      preparationStarted: false,
      consent: read,
    },
  ]);
});

it("focuses the first answer on opening, not How many, on the started question too", async () => {
  const { el } = await mount();
  await settle(el);
  expect(root(el).activeElement).toBe(root(el).querySelector(answer("table.sent_not_started")));
  cleanupWidgets();
  const read = consent();
  read.context.billStatus = "settled";
  const asked = await mount({ consent: read });
  await settle(asked.el);
  expect(root(asked.el).querySelector("wt-count-row")).not.toBeNull();
  expect(root(asked.el).activeElement).toBe(root(asked.el).querySelector('[data-started="no"]'));
});

it("draws a chevron on each answer that steps to Why?, and on none that finishes on the tap", async () => {
  const chevrons = (el: TillCancelSheet) =>
    [...root(el).querySelectorAll<HTMLElementTagNameMap["wt-answer-row"]>("wt-answer-row")].map(
      (row) => [row.getAttribute("label"), row.chevron],
    );
  const { el } = await mount({ consent: consent() });
  expect(chevrons(el)).toEqual([
    [t("table.sent_not_started"), false],
    [t("cancel.started_charge"), true],
    [t("cancel.started_no_charge"), true],
  ]);
  await tap(el, answer("cancel.started_no_charge"));
  expect(chevrons(el)).toEqual([
    ["House", false],
    ["Other", true],
  ]);
});

it("lines up every answer's amount, a chevron's room kept on the answer without one", async () => {
  const { el } = await mount({
    consent: consent(),
    amounts: {
      price: { totals: { dish: "3.20" }, quantity: "1" },
      discounts: [],
      setMenuDishes: new Map(),
    },
  });
  await settle(el);
  const rights = [...root(el).querySelectorAll("wt-answer-row")].map(
    (row) => row.shadowRoot!.querySelector('[part~="amount"]')!.getBoundingClientRect().right,
  );
  expect(rights).toHaveLength(3);
  for (const right of rights) expect(right).toBeCloseTo(rights[1]!, 0);
});

it("the amounts stand alone under the three kitchen answers", async () => {
  const { el } = await mount();
  const row = root(el).querySelector(answer("cancel.started_charge"))!;
  expect(
    [...root(el).querySelectorAll("[data-answer]")].map((answer) =>
      answer.getAttribute("description"),
    ),
  ).toEqual(["", "", ""]);
  expect(row.getAttribute("amount")).toBe("€0.00");
});

it("Started, don't charge asks why, and a reason sends its id", async () => {
  const read = consent();
  const { el, calls } = await mount({ consent: read });
  await tap(el, answer("cancel.started_no_charge"));
  expect(calls).toEqual([]);
  expect(sheet(el).heading).toBe(t("cancel.why"));
  expect(sheet(el).backLabel).toBe(`${t("cancel.started_no_charge")} · 1 Croquetas`);
  expect(labels(el)).toEqual(["House", "Other"]);
  await tap(el, '[data-reason="house"]');
  expect(calls).toEqual([
    {
      lineId: "dish",
      quantity: "1",
      outcome: "remove_charge",
      preparationStarted: true,
      reasonId: "house",
      consent: read,
    },
  ]);
});

it("Started, still charge with No reason sends no reason", async () => {
  const read = consent();
  const { el, calls } = await mount({ consent: read });
  await tap(el, answer("cancel.started_charge"));
  expect(sheet(el).heading).toBe(t("cancel.why_optional"));
  await tap(el, "[data-no-reason]");
  expect(calls).toEqual([
    {
      lineId: "dish",
      quantity: "1",
      outcome: "keep_charge",
      preparationStarted: true,
      consent: read,
    },
  ]);
});

it("insets the failed reasons panel on a phone and still sends No reason", async () => {
  await page.viewport(390, 844);
  try {
    const { el, calls } = await mount({ reasons: null, reasonsFailure: "box-unreachable" });
    await tap(el, answer("cancel.started_charge"));
    const notice = root(el).querySelector("[data-first-read-failed]")!;
    expect(getComputedStyle(notice).borderTopWidth).toBe("1px");
    const panel = notice.getBoundingClientRect();
    expect(panel.left).toBeGreaterThanOrEqual(16);
    expect(panel.right).toBeLessThanOrEqual(374);
    await tap(el, "[data-no-reason]");
    expect(calls[0]).toMatchObject({ outcome: "keep_charge" });
    expect(calls[0]).not.toHaveProperty("reasonId");
  } finally {
    await page.viewport(1280, 900);
  }
});

it("a reason needing a note steps to a few words, which sends the trimmed note", async () => {
  const { el, calls } = await mount();
  await tap(el, answer("cancel.started_no_charge"));
  await tap(el, '[data-reason="other"]');
  expect(calls).toEqual([]);
  expect(sheet(el).heading).toBe(t("cancel.few_words"));
  expect(sheet(el).backLabel).toBe("Other · 1 Croquetas");
  const input = root(el).querySelector("wt-input")!;
  input.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "  burnt  " }, bubbles: true, composed: true }),
  );
  await settle(el);
  const button = root(el).querySelector("[data-few-words-confirm]")!;
  expect(button.textContent!.trim()).toBe("Cancel 1 Croquetas");
  await tap(el, "[data-few-words-confirm]");
  expect(calls).toMatchObject([{ outcome: "remove_charge", reasonId: "other", note: "burnt" }]);
});

it.each(["en", "es"] as const)(
  "names a measured dish with its unit on the reasons' Back and the few words' confirm (%s)",
  async (locale) => {
    setLocale(locale);
    const read = consent();
    read.context.components[0]!.quantity = "250.000";
    read.context.components[0]!.kitchenQuantity = "250.000";
    const { el } = await mount({
      consent: read,
      name: "Juice",
      wholeLine: true,
      unit: { unitName: { en: "ml", es: "ml" } },
    });
    expect(root(el).querySelector("[data-whole-quantity]")!.textContent!.trim()).toBe("250 ml");
    await tap(el, answer("cancel.started_no_charge"));
    expect(sheet(el).backLabel).toBe(
      fill(t("cancel.answer_back"), {
        answer: t("cancel.started_no_charge"),
        n: "250 ml",
        dish: "Juice",
      }),
    );
    await tap(el, '[data-reason="other"]');
    expect(root(el).querySelector("[data-few-words-confirm]")!.textContent!.trim()).toBe(
      locale === "en"
        ? "Cancel 250 ml Juice"
        : fill(es["cancel.confirm"], { n: "250 ml", dish: "Juice" }),
    );
  },
);

it("says grams for a dish in Waitron's kilograms, and for one that comes back free with it", async () => {
  const unit = { unitName: { en: "kg" }, hardwareUnit: "kg" as const };
  const read = paid();
  read.context.components[0]!.quantity = "0.200";
  read.context.components[0]!.kitchenQuantity = "0.200";
  read.withFree = [
    { lineId: "cheese", name: "Cheese", quantity: "0.050", ...unit, refundAmount: "1.00" },
  ];
  const { el } = await mount({
    consent: read,
    name: "Ham",
    wholeLine: true,
    unit,
    refundAvailable: true,
  });
  expect(root(el).querySelector("[data-whole-quantity]")!.textContent!.trim()).toBe("200 g");
  const refund = root(el).querySelector(answer("cancel_item.refund"))!;
  expect(refund.getAttribute("description")).toBe(
    "Comes back with it, given free: Cheese\u00a050\u00a0g",
  );
  await tap(el, answer("cancel_item.refund"));
  expect(sheet(el).backLabel).toContain("200 g");
});

it("asks for the reasons when it steps to them before they have loaded", async () => {
  const { el, events } = await mount({ reasons: null });
  await tap(el, answer("cancel.started_charge"));
  expect(events).toEqual(["cancel-item-reasons"]);
  el.reasonsLoading = true;
  await settle(el);
  expect(root(el).querySelector("[data-reasons-retry]")).toBeNull();
  expect(root(el).querySelector("wt-placeholder")).toBeNull();
  await expect.poll(() => root(el).querySelector("wt-placeholder")).not.toBeNull();
  const shapes = root(el).querySelector(".read-list-shapes")!;
  expect.soft(getComputedStyle(shapes).borderTopWidth).toBe("0px");
  expect(shapes.closest('[role="status"]')?.getAttribute("aria-label")).toBe(t("login.loading"));
  expect(root(el).querySelector("[data-no-reason]")).not.toBeNull();
  expect(events).toEqual(["cancel-item-reasons"]);
});

it("Back from the reasons returns to the answers", async () => {
  const { el, events } = await mount({ backLabel: "Croquetas" });
  await tap(el, answer("cancel.started_charge"));
  sheet(el).shadowRoot!.querySelector<HTMLElement>(".back")!.click();
  await settle(el);
  expect(sheet(el).heading).toBe(t("table.cancel_line"));
  expect(sheet(el).backLabel).toBe("Croquetas");
  expect(events).toEqual([]);
});

it("the refund row sends a refund with the free items when it takes all", async () => {
  const read: CancellationRead = {
    ...paid(),
    withFree: [
      {
        lineId: "water-1",
        name: "Water",
        quantity: "1.000",
        unitName: { en: "l" },
        refundAmount: "1.67",
      },
    ],
  };
  const { el, calls } = await mount({ consent: read, refundAvailable: true });
  await stepCount(el, 1);
  await stepCount(el, 1);
  expect(labels(el)).toEqual([t("cancel.paid_still_charge"), "Cancel and refund €11.67"]);
  const row = root(el).querySelector(answer("cancel_item.refund"))!;
  expect(row.getAttribute("description")).toBe(
    "Comes back with it, given free: Water\u00a01\u00a0l",
  );
  await tap(el, answer("cancel_item.refund"));
  await tap(el, "[data-no-reason]");
  expect(calls).toEqual([
    { lineId: "dish", quantity: "3", outcome: "refund", withFree: ["water-1"], consent: read },
  ]);
});

it("the count chosen in How many reaches the choice", async () => {
  const { el, calls } = await mount();
  await stepCount(el, 1);
  await tap(el, answer("table.sent_not_started"));
  expect(calls).toMatchObject([{ quantity: "2" }]);
});

it("How many starts at one portion of a whole-portion dish, as frame phone A does", async () => {
  const { el, calls } = await mount();
  const count = root(el).querySelector("wt-count-row")!;
  expect(count.value).toBe(1);
  expect(count.max).toBe(3);
  await tap(el, answer("table.sent_not_started"));
  expect(calls).toMatchObject([{ quantity: "1" }]);
});

it("a weighed dish shows its quantity as a line, not a count, and cancels all of it", async () => {
  const read = consent();
  read.context.components[0]!.quantity = "0.450";
  read.context.components[0]!.kitchenQuantity = "0.450";
  const { el, calls } = await mount({ consent: read, wholeLine: true });
  expect(root(el).querySelector("wt-count-row")).toBeNull();
  expect(root(el).querySelector("[data-whole-quantity]")!.textContent).toContain("How many: 0.45");
  await tap(el, answer("table.sent_not_started"));
  expect(calls).toMatchObject([{ quantity: "0.450" }]);
});

it("a paid dish fired and not started is asked first, keeping the answer through the refund", async () => {
  const read = consent();
  read.context.billStatus = "settled";
  read.saleId = "sale";
  read.refundValue = { quantity: "3.000", gross: "10.00" };
  const { el, calls } = await mount({ consent: read, refundAvailable: true });
  expect(root(el).querySelector("[data-sheet-question]")!.textContent!.trim()).toBe(
    t("table.change_ask"),
  );
  expect(labels(el)).toEqual([t("table.sent_not_started"), t("table.sent_started")]);
  await tap(el, '[data-started="no"]');
  await tap(el, answer("cancel_item.refund"));
  await tap(el, '[data-reason="house"]');
  expect(calls).toEqual([
    {
      lineId: "dish",
      quantity: "1",
      outcome: "refund",
      reasonId: "house",
      preparationStarted: false,
      consent: read,
    },
  ]);
});

it("the row being sent is busy, and no other tap counts", async () => {
  const { el, calls } = await mount();
  await tap(el, answer("table.sent_not_started"));
  el.busy = true;
  await settle(el);
  expect(root(el).querySelector(answer("table.sent_not_started"))!.hasAttribute("busy")).toBe(true);
  expect(root(el).querySelector(answer("cancel.started_charge"))!.hasAttribute("busy")).toBe(false);
  await tap(el, answer("cancel.started_charge"));
  expect(calls).toHaveLength(1);
  expect(sheet(el).heading).toBe(t("table.cancel_line"));
});

it("while a reason is being sent, No reason sends nothing more", async () => {
  const { el, calls } = await mount();
  await tap(el, answer("cancel.started_charge"));
  await tap(el, '[data-reason="house"]');
  el.busy = true;
  await settle(el);
  expect(root(el).querySelector('[data-reason="house"]')!.hasAttribute("busy")).toBe(true);
  await tap(el, "[data-no-reason]");
  expect(calls).toMatchObject([{ reasonId: "house" }]);
});

it("a refusal shows as the sheet's alert on the step staff were at", async () => {
  const { el } = await mount();
  await tap(el, answer("cancel.started_no_charge"));
  await tap(el, '[data-reason="house"]');
  el.busy = true;
  await settle(el);
  el.busy = false;
  el.refusal = "That reason can't be used for this.";
  await settle(el);
  expect(sheet(el).heading).toBe(t("cancel.why"));
  expect(sheetRefusal(sheet(el))).toBe("That reason can't be used for this.");
  expect(sheet(el).querySelector(".form-message [data-danger-icon]")).not.toBeNull();
  expect(root(el).querySelector('[data-reason="house"]')!.hasAttribute("busy")).toBe(false);
});

it("a below-paid refusal shows its statement and Remove on the step staff were at", async () => {
  const { el } = await mount();
  await tap(el, answer("cancel.started_no_charge"));
  await tap(el, '[data-reason="house"]');
  el.busy = true;
  await settle(el);
  el.busy = false;
  el.belowPaid = {
    sentence: "Cancelling it would leave the bill below what was paid.",
    removals: [{ discountId: "d1", label: "Remove the 10% off", name: "10% off" }],
    removing: null,
  };
  await settle(el);
  expect(sheet(el).heading).toBe(t("cancel.why"));
  expect(root(el).querySelector("[data-cancel-below-paid]")!.textContent).toBe(
    "Cancelling it would leave the bill below what was paid.",
  );
  expect(root(el).querySelector('[data-cancel-discount-remove="d1"]')).not.toBeNull();
});

it("a quantity refusal clears when the count changes; another refusal stays", async () => {
  for (const [field, kept] of [
    ["quantity", ""],
    [null, "Request unsuccessful, please try again."],
  ] as const) {
    const { el } = await mount();
    await tap(el, answer("table.sent_not_started"));
    el.busy = true;
    await settle(el);
    el.busy = false;
    el.refusalField = field;
    el.refusal = "Request unsuccessful, please try again.";
    await settle(el);
    expect(sheetRefusal(sheet(el))).toBe("Request unsuccessful, please try again.");
    await stepCount(el, 1);
    expect(sheetRefusal(sheet(el)), String(field)).toBe(kept);
    cleanupWidgets();
  }
});

it("a reason sent without a note that the box says needs one steps to a few words, the refusal under the note", async () => {
  const { el } = await mount();
  await tap(el, answer("cancel.started_no_charge"));
  await tap(el, '[data-reason="house"]');
  el.busy = true;
  await settle(el);
  el.busy = false;
  el.refusalField = "note";
  el.refusal = "This reason needs a note";
  await settle(el);
  expect(sheet(el).heading).toBe(t("cancel.few_words"));
  expect(sheetRefusal(sheet(el))).toBe("");
  const input = root(el).querySelector("wt-input")!;
  expect(input.error).toBe("This reason needs a note");
  input.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "burnt" }, bubbles: true, composed: true }),
  );
  await settle(el);
  expect(root(el).querySelector("wt-input")!.error).toBe("");
});

it("a reason's name holding a slot's spelling is shown as typed", async () => {
  const odd = reason("odd", "Burnt {n} {dish}", true);
  const { el } = await mount({ reasons: [odd] });
  await tap(el, answer("cancel.started_no_charge"));
  await tap(el, '[data-reason="odd"]');
  expect(sheet(el).backLabel).toBe("Burnt {n} {dish} · 1 Croquetas");
});

it("a changed read returns the sheet to the answers, drawn from it", async () => {
  const { el } = await mount();
  await tap(el, answer("cancel.started_no_charge"));
  el.consent = { ...consent("open", "started"), revision: 5 };
  await settle(el);
  expect(sheet(el).heading).toBe(t("table.cancel_line"));
  expect(labels(el)).toEqual([t("cancel.started_charge"), t("cancel.started_no_charge")]);
});

it("Back sends cancel-item-back, and there is no Back without its label", async () => {
  const { el, events } = await mount({ backLabel: "Croquetas" });
  await settle(el);
  sheet(el).shadowRoot!.querySelector<HTMLElement>(".back")!.click();
  expect(events).toEqual(["cancel-item-back"]);
  const counter = await mount();
  await settle(counter.el);
  expect(sheet(counter.el).shadowRoot!.querySelector(".back")).toBeNull();
});

/** The host's answer to the sent choice: busy while the box is asked, then its stop. */
async function stopWith(el: TillCancelSheet, stop: TillCancelSheet["stop"]) {
  el.busy = true;
  await settle(el);
  el.busy = false;
  el.stop = stop;
  await settle(el);
}
const bill = { before: "10.00", after: "8.00" };
const backButton = (el: TillCancelSheet) =>
  sheet(el).shadowRoot!.querySelector<HTMLElement>(".back")!;

it.each([
  ["en", "The bill goes from €10.00 to €8.00", "Cancel 1 Croquetas"],
  [
    "es",
    fill(es["adjust.bill_goes"], {
      before: formatMoney("10.00", "es"),
      after: formatMoney("8.00", "es"),
    }),
    null,
  ],
] as const)(
  "stops, in %s, with the bill's before and after and a danger button when the host sets the stop",
  async (locale, fact, words) => {
    setLocale(locale);
    const { el, events } = await mount();
    await tap(el, answer("table.sent_not_started"));
    await stopWith(el, bill);
    expect(sheet(el).heading).toBe("");
    expect(sheet(el).ariaLabel).toBe(
      locale === "en" ? "Cancel Croquetas" : fill(es["cancel.heading"], { dish: "Croquetas" }),
    );
    const facts = [...root(el).querySelectorAll("[data-cancel-fact]")];
    expect(facts.map((line) => line.textContent!.trim())).toEqual([fact]);
    const button = root(el).querySelector<HTMLElement & { variant: string }>(
      "[data-cancel-confirm]",
    )!;
    expect(button.variant).toBe("danger");
    expect(button.textContent!.trim()).toBe(
      words ?? fill(es["cancel.confirm"], { n: "1", dish: "Croquetas" }),
    );
    expect(events).toEqual([]);
  },
);

it("the stop's button sends cancel-item-confirm once", async () => {
  const { el, calls, events } = await mount();
  await tap(el, answer("table.sent_not_started"));
  await stopWith(el, bill);
  await tap(el, "[data-cancel-confirm]");
  await tap(el, "[data-cancel-confirm]");
  expect(events).toEqual(["cancel-item-confirm"]);
  expect(calls).toHaveLength(1);
});

it("while busy, the stop's button shows busy and a press sends nothing", async () => {
  const { el, events } = await mount();
  await tap(el, answer("table.sent_not_started"));
  await stopWith(el, bill);
  el.busy = true;
  await settle(el);
  const button = root(el).querySelector<HTMLElement & { loading: boolean }>(
    "[data-cancel-confirm]",
  )!;
  expect(button.loading).toBe(true);
  await tap(el, "[data-cancel-confirm]");
  expect(events).toEqual([]);
});

it("Back from the stop returns to the answers, and a later answer is not shown the old stop", async () => {
  const { el, calls, events } = await mount({ backLabel: "Croquetas" });
  await tap(el, answer("table.sent_not_started"));
  await stopWith(el, bill);
  expect(sheet(el).backLabel).toBe(`${t("table.sent_not_started")} · 1 Croquetas`);
  backButton(el).click();
  await settle(el);
  expect(root(el).querySelector("[data-cancel-confirm]")).toBeNull();
  expect(sheet(el).heading).toBe(t("table.cancel_line"));
  expect(labels(el)).toContain(t("cancel.started_charge"));
  await tap(el, answer("cancel.started_charge"));
  await tap(el, "[data-no-reason]");
  await stopWith(el, bill);
  expect(calls).toHaveLength(2);
  expect(root(el).querySelector("[data-cancel-confirm]")).toBeNull();
  expect(sheet(el).heading).toBe(t("cancel.why_optional"));
  expect(events).toEqual([]);
});

it("Back from the stop returns to the reasons when it named a reason that needed no note", async () => {
  const { el, events } = await mount();
  await tap(el, answer("cancel.started_no_charge"));
  await tap(el, '[data-reason="house"]');
  await stopWith(el, bill);
  expect(sheet(el).backLabel).toBe("House · 1 Croquetas");
  backButton(el).click();
  await settle(el);
  expect(root(el).querySelector("[data-cancel-confirm]")).toBeNull();
  expect(sheet(el).heading).toBe(t("cancel.why"));
  expect(labels(el)).toContain("House");
  expect(sheet(el).backLabel).toBe(`${t("cancel.started_no_charge")} · 1 Croquetas`);
  expect(events).toEqual([]);
});

it("Back from the stop returns to a few words when the reason needed a note", async () => {
  const { el, events } = await mount();
  await tap(el, answer("cancel.started_no_charge"));
  await tap(el, '[data-reason="other"]');
  root(el)
    .querySelector("wt-input")!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "burnt" }, bubbles: true, composed: true }),
    );
  await settle(el);
  await tap(el, "[data-few-words-confirm]");
  await stopWith(el, bill);
  expect(sheet(el).backLabel).toBe("Other · 1 Croquetas");
  backButton(el).click();
  await settle(el);
  expect(root(el).querySelector("[data-cancel-confirm]")).toBeNull();
  expect(sheet(el).heading).toBe(t("cancel.few_words"));
  expect(root(el).querySelector("wt-input")!.value).toBe("burnt");
  expect(events).toEqual([]);
});

it.each([
  ["en", "Cancel Croquetas"],
  ["es", "Cancelar Croquetas"],
] as const)(
  "on the Counter, in %s, the answers are headed for the dish",
  async (locale, heading) => {
    setLocale(locale);
    const { el } = await mount({ counter: true });
    await settle(el);
    expect(sheet(el).heading).toBe(heading);
    expect(sheet(el).shadowRoot!.querySelector(".back")).toBeNull();
    await tap(el, answer("cancel.started_no_charge"));
    expect(sheet(el).heading).toBe(t("cancel.why"));
  },
);

it("Escape sends cancel-item-close", async () => {
  const { el, events } = await mount();
  await settle(el);
  await userEvent.keyboard("{Escape}");
  expect(events).toEqual(["cancel-item-close"]);
});

it("Remove in the below-paid statement sends remove-discount", async () => {
  const { el } = await mount({
    belowPaid: {
      sentence: "Cancelling it would leave the bill below what was paid.",
      removals: [{ discountId: "d1", label: "Remove the 10% off", name: "10% off" }],
      removing: null,
    },
  });
  const removed: unknown[] = [];
  el.addEventListener("remove-discount", (event) => removed.push((event as CustomEvent).detail));
  await tap(el, '[data-cancel-discount-remove="d1"]');
  expect(removed).toEqual([{ discountId: "d1", counter: false }]);
});

it("says when this device cannot refund the payment", async () => {
  const { el } = await mount({ consent: paid(), refundAtTill: true });
  expect(root(el).querySelector("[data-refund-at-till]")!.textContent).toBe(
    t("cancel_item.refund_at_till"),
  );
});

it("leaves the sheet's gap between the last answer's line and the refund statement", async () => {
  const { el } = await mount({ consent: paid(), refundAtTill: true });
  const rows = root(el).querySelectorAll("wt-answer-row");
  const line = rows[rows.length - 1]!.getBoundingClientRect().bottom;
  const text = document.createRange();
  text.selectNodeContents(root(el).querySelector("[data-refund-at-till]")!);
  const gap = text.getBoundingClientRect().top - line;
  const space = parseFloat(getComputedStyle(el).getPropertyValue("--wt-space-3"));
  expect(space).toBeGreaterThan(0);
  expect(gap).toBeGreaterThanOrEqual(space);
});

it("leaves the sheet's gap between the started question's last answer and the refund statement", async () => {
  const read = consent();
  read.context.billStatus = "settled";
  read.saleId = "sale";
  read.refundValue = { quantity: "3.000", gross: "10.00" };
  const { el } = await mount({ consent: read, refundAtTill: true });
  const rows = root(el).querySelectorAll("wt-answer-row[data-started]");
  expect(rows).toHaveLength(2);
  const line = rows[rows.length - 1]!.getBoundingClientRect().bottom;
  const text = document.createRange();
  text.selectNodeContents(root(el).querySelector("[data-refund-at-till]")!);
  const gap = text.getBoundingClientRect().top - line;
  const space = parseFloat(getComputedStyle(el).getPropertyValue("--wt-space-3"));
  expect(space).toBeGreaterThan(0);
  expect(gap).toBeGreaterThanOrEqual(space);
});

it("says when the dish cannot be cancelled here", async () => {
  const read = consent();
  read.context.components[0]!.cancelledQuantity = "3.000";
  const { el } = await mount({ consent: read });
  expect(root(el).querySelector("[data-unavailable]")!.textContent).toBe(
    t("cancel_item.unavailable"),
  );
  expect(root(el).querySelector("wt-answer-row")).toBeNull();
});

describe("the approval step", () => {
  const marta = { personId: "m-1", displayName: "Marta" };
  const asked = () => ({ authorizers: [marta], error: null });
  const step = (el: TillCancelSheet) =>
    root(el).querySelector<TillSupervisorOverrideDialog>("till-supervisor-override-dialog");
  const what = (el: TillCancelSheet) =>
    root(el).querySelector("[data-approval-what]")?.textContent?.trim();
  async function askApproval(el: TillCancelSheet) {
    el.approval = asked();
    await settle(el);
    await step(el)?.updateComplete;
  }
  async function dropApproval(el: TillCancelSheet) {
    el.approval = null;
    await settle(el);
  }

  it.each(["en", "es"] as const)(
    "draws Approval needed and what is approved in place of the step, with nothing else (%s)",
    async (locale) => {
      setLocale(locale);
      const { el } = await mount({
        backLabel: "Croquetas",
        belowPaid: {
          sentence: "Cancelling it would leave the bill below what was paid.",
          removals: [{ discountId: "d1", label: "Remove", name: "10% off" }],
          removing: null,
        },
      });
      await tap(el, answer("cancel.started_no_charge"));
      await tap(el, '[data-reason="house"]');
      el.refusal = "Not now";
      await askApproval(el);
      const words = `${t("cancel.started_no_charge")} · 1 Croquetas · House`;
      expect(sheet(el).heading).toBe(t("override.title"));
      expect(what(el)).toBe(words);
      expect(sheet(el).nameDetail).toBe(words);
      expect(step(el)!.hasAttribute("step")).toBe(true);
      expect(step(el)!.hasAttribute("data-sheet-keep")).toBe(true);
      expect(step(el)!.authorizers).toEqual([marta]);
      expect(root(el).querySelector("wt-answer-row, [data-reason]")).toBeNull();
      expect(root(el).querySelector("[data-cancel-below-paid]")).toBeNull();
      expect(sheetRefusal(sheet(el))).toBe("");
      expect(sheet(el).backLabel).toBe("");
    },
  );

  it("says no reason in what is approved when none was chosen", async () => {
    const { el } = await mount();
    await tap(el, answer("cancel.started_charge"));
    await tap(el, "[data-no-reason]");
    await askApproval(el);
    expect(what(el)).toBe(`${t("cancel.started_charge")} · 1 Croquetas`);
  });

  it("goes back to the reasons it came from when the approval goes", async () => {
    const { el } = await mount();
    await tap(el, answer("cancel.started_no_charge"));
    await tap(el, '[data-reason="house"]');
    await askApproval(el);
    await dropApproval(el);
    expect(step(el)).toBeNull();
    expect(sheet(el).heading).toBe(t("cancel.why"));
    expect(labels(el)).toContain("House");
    expect(sheet(el).backLabel).toBe(`${t("cancel.started_no_charge")} · 1 Croquetas`);
  });

  it("goes back to Why? (optional) after No reason", async () => {
    const { el } = await mount();
    await tap(el, answer("cancel.started_charge"));
    await tap(el, "[data-no-reason]");
    await askApproval(el);
    await dropApproval(el);
    expect(sheet(el).heading).toBe(t("cancel.why_optional"));
  });

  it("goes back to a few words with the note still there", async () => {
    const { el } = await mount();
    await tap(el, answer("cancel.started_no_charge"));
    await tap(el, '[data-reason="other"]');
    root(el)
      .querySelector("wt-input")!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "burnt" }, bubbles: true, composed: true }),
      );
    await settle(el);
    await tap(el, "[data-few-words-confirm]");
    await askApproval(el);
    expect(what(el)).toBe(`${t("cancel.started_no_charge")} · 1 Croquetas · Other`);
    await dropApproval(el);
    expect(sheet(el).heading).toBe(t("cancel.few_words"));
    expect(root(el).querySelector<HTMLElement & { value: string }>("wt-input")!.value).toBe(
      "burnt",
    );
  });

  it("takes a second choice after the approval is dropped, though busy never changed while it was asked", async () => {
    const { el, calls } = await mount();
    await tap(el, answer("cancel.started_no_charge"));
    await tap(el, '[data-reason="house"]');
    expect(calls).toHaveLength(1);
    await askApproval(el);
    await dropApproval(el);
    await tap(el, '[data-reason="house"]');
    expect(calls).toHaveLength(2);
  });

  it("goes from the stop back to the reason when the host asks for the PIN again and drops the stop", async () => {
    const { el } = await mount();
    await tap(el, answer("cancel.started_no_charge"));
    await tap(el, '[data-reason="house"]');
    await stopWith(el, bill);
    el.stop = null;
    await askApproval(el);
    expect(root(el).querySelector("[data-cancel-confirm]")).toBeNull();
    expect(step(el)).not.toBeNull();
    await dropApproval(el);
    expect(root(el).querySelector("[data-cancel-confirm]")).toBeNull();
    expect(sheet(el).heading).toBe(t("cancel.why"));
  });

  it("moves the step between the side panel and the bottom as the screen turns, keeping what was typed", async () => {
    await page.viewport(1280, 800);
    const dish = document.createElement("button");
    dish.textContent = "Croquetas";
    document.body.append(dish);
    try {
      const { el } = await mount({ anchor: dish });
      standInForFootBar(el);
      await tap(el, answer("cancel.started_no_charge"));
      await tap(el, '[data-reason="house"]');
      await askApproval(el);
      await expectApprovalStepFollowsTheScreen(el);
    } finally {
      dish.remove();
      await page.viewport(1280, 900);
    }
  });

  it("moves a step opened on a sideways phone into the side panel when the screen turns upright", async () => {
    await page.viewport(844, 390);
    const dish = document.createElement("button");
    document.body.append(dish);
    try {
      const { el } = await mount({ anchor: dish });
      standInForFootBar(el);
      await tap(el, answer("cancel.started_no_charge"));
      await tap(el, '[data-reason="house"]');
      await askApproval(el);
      await expect.poll(() => step(el)!.isConnected).toBe(true);
      for (let frame = 0; frame < 3; frame++)
        await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(sheet(el).hasAttribute("data-sheet-panel")).toBe(false);
      await chooseApprover(step(el)!, "m-1");
      await typeApproverPin(step(el)!, "3");
      await page.viewport(1280, 800);
      await expect.poll(() => sheet(el).hasAttribute("data-sheet-panel")).toBe(true);
      expect(step(el)!.shadowRoot!.querySelectorAll("[data-pin-dot]")).toHaveLength(1);
    } finally {
      dish.remove();
      await page.viewport(1280, 900);
    }
  });

  it("passes the host's busy to the step, and a dismiss while busy closes nothing", async () => {
    const { el, events } = await mount();
    await tap(el, answer("cancel.started_no_charge"));
    await tap(el, '[data-reason="house"]');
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
    expect(events).toEqual(["cancel-item-close"]);
  });
});
