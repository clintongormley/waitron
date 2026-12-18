import { afterEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import type { TouchGesture } from "@waitron/ui/src/vitest-pointer-gestures.js";
import { DraftStore } from "../state/draft-sync.js";
import type { TillBasket } from "../widgets/basket.js";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
  focusTick,
} from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { point, pointer } from "./till-table-order-screen.drag.test-helpers.js";
import { moveChoiceText, moveSheetShown } from "./draft-move.test-helpers.js";
import { beer, draftRow, flan, resized, showView } from "./till-table-order-screen.test-helpers.js";
import { TillTableOrderScreen } from "./till-table-order-screen.js";
import "../till-app.js";
import { pastEarlyPress, usePressClock } from "../widgets/early-press.test-helpers.js";

usePressClock();

declare module "vitest/browser" {
  interface BrowserCommands {
    touchGesture: (gesture: TouchGesture) => Promise<void>;
    parkTouch: () => Promise<void>;
    mouseDownOn: (selector: string) => Promise<void>;
    mouseUp: () => Promise<void>;
  }
}

afterEach(async () => {
  await commands.parkTouch();
  cleanupWidgets();
  setLocale("en");
  await page.viewport(1280, 900);
});

async function open(theme: "light" | "dark") {
  const draft = new DraftStore();
  draft.loadFrom("draft", [
    { product: beer, quantity: "2", place: { kind: "fire" } },
    { product: flan, quantity: "1", place: { kind: "new", slot: 1 } },
    {
      product: { ...flan, id: "pie", name: "Pie" },
      quantity: "1",
      place: { kind: "new", slot: 2 },
    },
  ]);
  const { el, host } = await mountWidget<TillTableOrderScreen>(
    "till-table-order-screen",
    {
      draftStore: draft,
      products: [beer, flan],
      orderId: "wo-4",
    },
    theme,
  );
  await resized(el);
  await showView(el, "order", { ifShown: true });
  for (const basket of el.shadowRoot!.querySelectorAll<TillBasket>("till-basket"))
    await basket.updateComplete;
  return { el, host, draft };
}

describe.each(["en", "es"] as const)("unsent gestures %s", (locale) => {
  describe.each(["light", "dark"] as const)("%s", (theme) => {
    it.each([390, 1280])(
      "moves a real touch and keeps a keyboard alternative at %i",
      async (width) => {
        await page.viewport(width, 1800);
        setLocale(locale);
        const { el, host, draft } = await open(theme);
        expect(window.innerWidth).toBe(width);
        const before = [...draft.lines];
        let activity = 0;
        host.addEventListener("pointerdown", () => activity++);
        await commands.touchGesture({
          at: '[data-draft-grip="0"]',
          moveTo: '[data-draft-group="new:1"] [data-draft-group-name]',
        });
        await el.updateComplete;
        expect(draft.lines[0]!.place).toEqual({ kind: "new", slot: 1 });
        expect(draft.lines.every((line, index) => line === before[index])).toBe(true);
        expect(activity).toBe(1);
        expect(
          [...el.shadowRoot!.querySelectorAll("[data-draft-select]")].map((control) =>
            control.getAttribute("aria-checked"),
          ),
        ).toEqual(["false", "false", "false"]);
        for (const basket of el.shadowRoot!.querySelectorAll<TillBasket>("till-basket")) {
          await basket.updateComplete;
          expect(basket.shadowRoot!.querySelector("till-modifier-picker")).toBeNull();
        }
        // At rest the box is hidden until it has keyboard focus; focused, it is a whole tap target,
        // and ticking it starts selecting.
        const box = el.shadowRoot!.querySelector<HTMLElement>('[data-draft-select="0"]')!;
        await focusTick(box);
        const atRest = box.getBoundingClientRect();
        expect(atRest.width).toBeGreaterThanOrEqual(44);
        expect(atRest.height).toBeGreaterThanOrEqual(44);
        expect(atRest.left).toBeGreaterThanOrEqual(0);
        expect(atRest.right).toBeLessThanOrEqual(width);
        for (const row of [0, 1]) {
          el.shadowRoot!.querySelector<HTMLElement>(`[data-draft-select="${row}"]`)!.focus();
          await userEvent.keyboard(" ");
        }
        await el.updateComplete;
        // While selecting a tap anywhere on a row ticks it, so each whole row is the tap target:
        // 44 px tall and inside the window, and a real tap at its centre ticks or unticks it.
        for (const basket of el.shadowRoot!.querySelectorAll<TillBasket>("till-basket"))
          await basket.updateComplete;
        const rows = [0, 1, 2].map((index) => draftRow(el, index)!);
        for (const row of rows) {
          const rect = row.getBoundingClientRect();
          expect(rect.height).toBeGreaterThanOrEqual(44);
          expect(rect.left).toBeGreaterThanOrEqual(0);
          expect(rect.top).toBeGreaterThanOrEqual(0);
          expect(rect.right).toBeLessThanOrEqual(width);
          expect(rect.bottom).toBeLessThanOrEqual(window.innerHeight);
        }
        const checked = () =>
          [...el.shadowRoot!.querySelectorAll("[data-draft-select]")].map((control) =>
            control.getAttribute("aria-checked"),
          );
        expect(checked()).toEqual(["true", "true", "false"]);
        await userEvent.click(rows[2]!);
        await el.updateComplete;
        expect(checked()).toEqual(["true", "true", "true"]);
        await userEvent.click(draftRow(el, 2)!);
        await el.updateComplete;
        expect(checked()).toEqual(["true", "true", "false"]);
        const move =
          el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-draft-move]")!;
        await move.updateComplete;
        move.shadowRoot!.querySelector<HTMLButtonElement>("button")!.focus();
        pastEarlyPress();
        await userEvent.keyboard("{Enter}");
        await el.updateComplete;
        await moveSheetShown(el.shadowRoot!);
        const action = el.shadowRoot!.querySelector<HTMLButtonElement>(
          '[data-draft-move-to="new"]',
        )!;
        expect(moveChoiceText(action)).toBe(
          locale === "en" ? "New course" : "Nuevo orden del plato",
        );
        expect(action.checkVisibility()).toBe(true);
        for (const control of [action]) {
          const rect = control.getBoundingClientRect();
          expect(rect.width).toBeGreaterThanOrEqual(44);
          expect(rect.height).toBeGreaterThanOrEqual(44);
          expect(rect.left).toBeGreaterThanOrEqual(0);
          expect(rect.right).toBeLessThanOrEqual(width);
        }
        await expectNoA11yViolations(host);
        await page.screenshot({
          path: `__screenshots__/a773-unsent-drag-${locale}-${theme}-${width}.png`,
        });
        action.focus();
        await userEvent.keyboard("{Enter}");
        expect(draft.lines[0]!.place).toEqual({ kind: "new", slot: 3 });
        expect(draft.lines[1]!.place).toEqual({ kind: "new", slot: 3 });
        expect(draft.lines[2]!.place).toEqual({ kind: "new", slot: 2 });
      },
    );
  });
});

it("a real held mouse press ticks the row once, and the release click does not untick it", async () => {
  const { el, draft } = await open("light");
  const lead = el.shadowRoot!.querySelector<HTMLElement>('[data-draft-select="0"]')!;
  await commands.mouseDownOn('[data-draft-row="0"]');
  await vi.waitFor(() => expect(lead.getAttribute("aria-checked")).toBe("true"));
  await commands.mouseUp();
  await el.updateComplete;
  const basket = [...el.shadowRoot!.querySelectorAll<TillBasket>("till-basket")].find((basket) =>
    basket.lineIndexes?.includes(0),
  )!;
  await basket.updateComplete;
  const picker = basket.shadowRoot!.querySelector<HTMLElement>("till-modifier-picker");
  expect(picker).toBeNull();
  expect(lead.getAttribute("aria-checked")).toBe("true");
  expect(
    el
      .shadowRoot!.querySelector("wt-selecting-header")!
      .shadowRoot!.querySelector('[role="status"]')!
      .textContent!.trim(),
  ).toBe("2 selected");
  expect(draft.lines[0]!.place).toEqual({ kind: "fire" });
});

it.each(["light", "dark"] as const)(
  "a real touch takes a row by its grip, and the grip and + New course stay out of the reading order, %s",
  async (theme) => {
    await page.viewport(390, 1800);
    const { el, host, draft } = await open(theme);
    const root = el.shadowRoot!;
    const grip = root.querySelector<HTMLElement>('[data-draft-grip="0"]')!;
    const row = [...root.querySelectorAll<TillBasket>("till-basket")]
      .find((basket) => basket.lineIndexes?.includes(0))!
      .shadowRoot!.querySelector('[data-draft-row="0"]')!
      .closest(".entry")!;
    expect(grip.getBoundingClientRect().left).toBeCloseTo(row.getBoundingClientRect().left, 0);
    expect(grip.getBoundingClientRect().width).toBeCloseTo(36, 0);
    const start = point(grip);
    pointer(grip, "pointerdown", start);
    pointer(window, "pointermove", { x: start.x, y: start.y + 10 });
    await el.updateComplete;
    const newCourse = root.querySelector<HTMLElement>("[data-draft-new-course]")!;
    pointer(window, "pointermove", point(newCourse));
    expect(newCourse.hasAttribute("dropping")).toBe(true);
    for (const target of [grip, newCourse]) {
      expect(target.checkVisibility()).toBe(true);
      expect(target.getAttribute("aria-hidden")).toBe("true");
      expect(target.tabIndex).toBe(-1);
      expect(target.querySelector("button, [tabindex]")).toBeNull();
    }
    await expectNoA11yViolations(host);
    pointer(window, "pointercancel", start);
    await el.updateComplete;
    await commands.touchGesture({
      at: '[data-draft-grip="0"]',
      moveTo: '[data-draft-group="new:1"] [data-draft-group-name]',
    });
    await el.updateComplete;
    expect(draft.lines[0]!.place).toEqual({ kind: "new", slot: 1 });
    await expectNoA11yViolations(host);
  },
);

it("moves a draft course with the keyboard and keeps focus on its grip", async () => {
  const { el, draft, host } = await open("light");
  const grip = (slot: number) =>
    el.shadowRoot!.querySelector<HTMLButtonElement>(`[data-draft-course-grip="new:${slot}"]`);
  expect(grip(2)).not.toBeNull();
  grip(2)!.focus();
  await userEvent.keyboard("{ArrowUp}");
  await el.updateComplete;
  expect(draft.lines[2]!.place).toEqual({ kind: "new", slot: 1, releaseOverride: "hold" });
  expect(el.shadowRoot!.activeElement).toBe(grip(1));
  await expectNoA11yViolations(host);
});
