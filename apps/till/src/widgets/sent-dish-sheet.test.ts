// Layer: the sent dish's ⋮ sheet drawn on its own, with no screen behind it.
import { html, nothing, render } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import {
  currentGroup,
  row,
} from "../screens/till-table-order-screen.current-orders.test-helpers.js";
import { en, es } from "../i18n/strings.js";
import { setLocale } from "../i18n/t.js";
import { type SentDishSheetView, sentDishSheet } from "./sent-dish-sheet.js";
import type { SentChangeStep } from "./sent-change-step.js";

afterEach(() => setLocale("en"));

it.each(["en", "es"] as const)(
  "keeps the question’s caption dot on the line of the station after it (%s)",
  (locale) => {
    setLocale(locale);
    const dish = row("l-sirloin", "Sirloin", "1.000");
    const host = document.createElement("div");
    render(
      html`${sentDishSheet({
        row: dish,
        line: undefined,
        extraLine: () => undefined,
        group: currentGroup("g1", 1, "fired", [dish], { sentBy: "Javier Torres" }),
        station: "Kitchen",
        quantity: "1.000",
        price: "€24.00",
        state: nothing,
        served: undefined,
        allergy: undefined,
        disabled: false,
        choices: [],
        change: step(),
      })}`,
      host,
    );
    const caption = host.querySelector("[data-sent-facts]")!.getAttribute("caption")!;
    expect(caption).toMatch(/Javier Torres ·\u00a0Kitchen$/);
  },
);

function changeSheet(change: SentChangeStep, over: Partial<SentDishSheetView> = {}): HTMLElement {
  const dish = row("l-flan", "Flan", "1.000");
  const host = document.createElement("div");
  render(
    html`${sentDishSheet({
      row: dish,
      line: undefined,
      extraLine: () => undefined,
      group: undefined,
      station: undefined,
      quantity: "1.000",
      price: "€2.00",
      state: nothing,
      served: undefined,
      allergy: undefined,
      disabled: false,
      choices: [{ action: "change", act: () => {}, keepOpen: true }],
      change,
      ...over,
    })}`,
    host,
  );
  return host;
}

it("shows Online for a guest dish even when a waiter sent the course", () => {
  const guest = row("l-soup", "Soup", "1.000", { online: true });
  const staff = row("l-flan", "Flan", "1.000", { takenBy: "Alex" });
  const group = currentGroup("g1", 1, "fired", [guest, staff], { sentBy: "Alex" });
  const facts = (dish: typeof guest, ask: boolean) =>
    changeSheet(step({ ask }), { group, row: dish }).querySelector("wt-dish-facts")!;
  expect(facts(guest, false).subtitle).toMatch(/ · Online$/);
  expect(facts(staff, false).subtitle).toMatch(/ · Taken by Alex$/);
  expect(facts(guest, true).getAttribute("caption")).toMatch(/^Sent .* · Online$/);
});

it("keeps both takers on the kitchen question for a mixed row", () => {
  const guest = row("l1", "Soup", "1.000", { online: true });
  const staff = row("l2", "Soup", "1.000", { takenBy: "Alex" });
  const group = currentGroup("g1", 1, "fired", [guest, staff], { sentBy: "Luis" });
  const sheet = changeSheet(step(), { group, row: guest, portions: [guest, staff] });
  expect(sheet.querySelector("wt-dish-facts")!.getAttribute("caption")).toMatch(
    /^Sent .* · Taken by Alex · Online$/,
  );
});

function step(over: Partial<SentChangeStep> = {}): SentChangeStep {
  return {
    ask: true,
    busy: false,
    refusal: undefined,
    notStarted: vi.fn(),
    started: vi.fn(),
    back: vi.fn(),
    ...over,
  };
}

it.each([
  ["en", en],
  ["es", es],
] as const)(
  "asks in place whether the kitchen started the dish, each answer acting (%s)",
  (locale, words) => {
    setLocale(locale);
    const question = words["table.change_ask"];
    const [notStarted, description, started, back] = [
      words["table.sent_not_started"],
      words["table.change_to_new_order"],
      words["table.sent_started"],
      words["table.change_sent"],
    ];
    const change = step();
    const host = changeSheet(change);
    expect(host.querySelector("[data-sent-action]")).toBeNull();
    expect(host.querySelector("[data-sent-change-question]")!.textContent!.trim()).toBe(question);
    const rows = [
      ...host.querySelectorAll<HTMLElement>("[data-sent-change-answers] wt-answer-row"),
    ];
    expect(rows.map((one) => [one.getAttribute("label"), one.getAttribute("description")])).toEqual(
      [
        [notStarted, description],
        [started, null],
      ],
    );
    expect(rows[0]!.hasAttribute("data-keep-open")).toBe(true);
    rows[0]!.click();
    expect(change.notStarted).toHaveBeenCalledOnce();
    rows[1]!.click();
    expect(change.started).toHaveBeenCalledOnce();
    const backButton = host.querySelector<HTMLButtonElement>("[data-sent-change-back]")!;
    expect(backButton.textContent!.trim()).toBe(back);
    expect(backButton.hasAttribute("data-keep-open")).toBe(true);
    backButton.click();
    expect(change.back).toHaveBeenCalledOnce();
  },
);

it("shows the dish's actions again once the step is not asking", () => {
  const host = changeSheet(step({ ask: false }));
  expect(host.querySelector("[data-sent-line-change]")).not.toBeNull();
  expect(host.querySelector("[data-sent-change-question]")).toBeNull();
  expect(host.querySelector("[data-sent-change-back]")).toBeNull();
});

it.each([true, false])(
  "says why the dish did not go back to New order as an alert (asking: %s)",
  (ask) => {
    const host = changeSheet(step({ ask, refusal: "Rare is no longer offered for Flan." }));
    const alert = host.querySelector('.form-message[role="alert"]');
    expect(alert?.textContent?.trim()).toBe("Rare is no longer offered for Flan.");
  },
);

it.each(["en", "es"] as const)(
  "names the dish on Back once the box will not take it back, Change… being gone (%s)",
  (locale) => {
    setLocale(locale);
    const change = step({ refusal: "Rare is no longer offered for Flan.", cancelOnly: true });
    const backButton =
      changeSheet(change).querySelector<HTMLButtonElement>("[data-sent-change-back]")!;
    expect(backButton.textContent!.trim()).toBe("Flan");
    backButton.click();
    expect(change.back).toHaveBeenCalledOnce();
  },
);

it.each([
  ["en", en],
  ["es", es],
] as const)(
  "names Change… on the kitchen step's Back while it is offered, and the dish once it is not (%s)",
  (locale, words) => {
    setLocale(locale);
    const kitchen = step({
      ask: false,
      kitchen: true,
      kitchenCan: vi.fn(),
      cancelInstead: vi.fn(),
    });
    const back = (change: SentChangeStep) =>
      changeSheet(change).querySelector("[data-sent-change-back]")!.textContent!.trim();
    expect(back(kitchen)).toBe(words["table.change_sent"]);
    expect(back({ ...kitchen, kitchenCan: undefined })).toBe("Flan");
  },
);

it("keeps the step's answers from acting while the sheet is disabled, the busy one keeping focus", () => {
  const change = step({ busy: true });
  const host = changeSheet(change, { disabled: true });
  const rows = [...host.querySelectorAll<HTMLElement>("wt-answer-row")];
  expect(rows.map((one) => [one.hasAttribute("busy"), one.hasAttribute("disabled")])).toEqual([
    [true, false],
    [false, true],
  ]);
  for (const row of rows) row.click();
  expect(change.notStarted).not.toHaveBeenCalled();
  expect(change.started).not.toHaveBeenCalled();
});

it("keeps every answer from acting while the sheet is disabled and nothing is busy", () => {
  const host = changeSheet(step(), { disabled: true });
  const rows = [...host.querySelectorAll<HTMLElement>("wt-answer-row")];
  expect(rows.map((one) => one.hasAttribute("disabled"))).toEqual([true, true]);
});

it.each([
  ["en", en],
  ["es", es],
] as const)(
  "groups the kitchen step's rows under its sentence, so a row read alone names the dish (%s)",
  (locale, words) => {
    setLocale(locale);
    const sentence = words["table.change_kitchen_started"].replace("{dish}", "Flan");
    const host = changeSheet(
      step({ ask: false, kitchen: true, kitchenCan: vi.fn(), cancelInstead: vi.fn() }),
    );
    expect(host.querySelector("[data-sent-change-kitchen-started]")!.textContent!.trim()).toBe(
      sentence,
    );
    const group = host.querySelector('[data-sent-change-answers][role="group"]');
    expect(group?.getAttribute("aria-label")).toBe(sentence);
    expect(
      [...group!.querySelectorAll("[data-sent-change-kitchen]")].map((row) =>
        row.getAttribute("data-sent-change-kitchen"),
      ),
    ).toEqual(["can", "cancel"]);
  },
);

it("offers The kitchen can change it and Cancel it instead… on the kitchen step only where each is offered", () => {
  const offered = step({
    ask: false,
    kitchen: true,
    kitchenCan: vi.fn(),
    cancelInstead: vi.fn(),
  });
  const rows = (change: SentChangeStep) =>
    [...changeSheet(change).querySelectorAll<HTMLElement>("[data-sent-change-kitchen]")].map(
      (row) => row.getAttribute("data-sent-change-kitchen"),
    );
  expect(rows(offered)).toEqual(["can", "cancel"]);
  expect(rows({ ...offered, cancelInstead: undefined })).toEqual(["can"]);
  expect(rows({ ...offered, kitchenCan: undefined })).toEqual(["cancel"]);
  const host = changeSheet(offered);
  host.querySelector<HTMLElement>('[data-sent-change-kitchen="cancel"]')!.click();
  expect(offered.cancelInstead).toHaveBeenCalledOnce();
  host.querySelector<HTMLElement>('[data-sent-change-kitchen="can"]')!.click();
  expect(offered.kitchenCan).toHaveBeenCalledOnce();
});

it.each([
  ["en", "Juice\u00a0250\u00a0ml", "Ham\u00a00.35\u00a0kg", "Croquettes\u00a0×\u00a02"],
  ["es", "Juice\u00a0250\u00a0ml", "Ham\u00a00,35\u00a0kg", "Croquettes\u00a0×\u00a02"],
] as const)(
  "heads the sheet with the dish name followed by its measure or count (%s)",
  (locale, juice, ham, croquettes) => {
    setLocale(locale);
    const heading = (dish: ReturnType<typeof row>, quantity: string) => {
      const host = document.createElement("div");
      render(
        html`${sentDishSheet({
          row: dish,
          line: undefined,
          extraLine: () => undefined,
          group: undefined,
          station: undefined,
          quantity,
          price: "€2.00",
          state: nothing,
          served: undefined,
          allergy: undefined,
          disabled: false,
          choices: [],
        })}`,
        host,
      );
      return host.querySelector("[data-sent-facts]")!.getAttribute("heading");
    };
    const measured = { countsWholePortions: false, unitName: { en: "ml", es: "ml" } };
    expect(heading(row("l-juice", "Juice", "250.000", measured), "250.000")).toBe(juice);
    const weighed = { countsWholePortions: false, unitPrecision: 3, unitName: { en: "kg" } };
    expect(heading(row("l-ham", "Ham", "0.350", weighed), "0.350")).toBe(ham);
    expect(heading(row("l-croquettes", "Croquettes", "2.000"), "2.000")).toBe(croquettes);
  },
);
