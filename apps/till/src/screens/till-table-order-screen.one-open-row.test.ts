import { layerLeaving } from "@waitron/ui/src/leaving-layer.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { openSentRow, sentDetailsButton, sentRowButton } from "../../test/open-sent-row.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import type { TillModifierPicker } from "../widgets/modifier-picker.js";
import { baskets, hold, open, pointer, q } from "./till-table-order-screen.drag.test-helpers.js";
import {
  draftRow,
  openDraftLine,
  openRowControls,
  showView,
} from "./till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

beforeEach(() => setLocale("en"));
afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
});

async function openAt(width: number) {
  await page.viewport(width, 1800);
  const opened = await open(`${width}px`);
  await showView(opened.el, "order", { ifShown: true });
  await baskets(opened.el);
  return opened;
}

const panel = (el: TillTableOrderScreen) =>
  q(el, "till-sent-orders") as HTMLElementTagNameMap["till-sent-orders"];

/** The dish names belonging to the actual open popovers. */
async function framed(el: TillTableOrderScreen): Promise<string[]> {
  await el.updateComplete;
  await panel(el).updateComplete;
  await baskets(el);
  const roots = [panel(el), ...el.shadowRoot!.querySelectorAll("till-basket")];
  return roots.flatMap((host) =>
    [
      ...host.shadowRoot!.querySelectorAll(
        "wt-row-actions[data-sent-dish-sheet], wt-row-actions[data-draft-dish-sheet]",
      ),
    ]
      .filter((sheet) => {
        const popup = sheet.shadowRoot?.querySelector("[popover]");
        return !!popup?.matches(":popover-open") && !layerLeaving(popup);
      })
      .map((sheet) => sheet.querySelector(".row-name")!.textContent!.trim()),
  );
}

async function dismiss(el: TillTableOrderScreen) {
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => framed(el)).toEqual([]);
}

it.each([390, 1280])(
  "at %i px opening a sent dish lets go of the open new dish, and the other way round",
  async (width) => {
    const { el } = await openAt(width);
    await openRowControls(el, 1);
    expect(await framed(el)).toEqual(["Flan"]);
    await dismiss(el);
    await openSentRow(panel(el), "l-tarta");
    expect(await framed(el)).toEqual(["Tarta"]);
    expect(el.shadowRoot!.querySelector("[data-draft-open]")).toBeNull();
    await dismiss(el);
    await openRowControls(el, 2);
    expect(await framed(el)).toEqual(["Pie"]);
    expect(sentRowButton(panel(el), "l-tarta").getAttribute("aria-expanded")).toBe("false");
  },
);

it("opening a second sent dish still closes the first, and closing one opens nothing", async () => {
  const { el } = await openAt(1280);
  await openSentRow(panel(el), "l-tarta");
  await dismiss(el);
  await openSentRow(panel(el), "l-steak");
  expect(await framed(el)).toEqual(["Steak"]);
  await dismiss(el);
});

it("opening a new dish folds an unfolded sent row, as opening another sent dish does", async () => {
  const { el } = await openAt(1280);
  await sentDetailsButton(panel(el), "l-flan", "held");
  await userEvent.click(panel(el).renderRoot.querySelector('[data-sent-unfold="l-flan"]')!);
  await panel(el).updateComplete;
  expect(panel(el).shadowRoot!.querySelectorAll("[data-sent-portion]")).toHaveLength(2);
  await openRowControls(el, 2);
  expect(await framed(el)).toEqual(["Pie"]);
  expect(panel(el).shadowRoot!.querySelectorAll("[data-sent-portion]")).toHaveLength(0);
});

it("a new dish's changed count and note survive a sent dish opening", async () => {
  const { el, draft } = await openAt(1280);
  const controls = await openRowControls(el, 1);
  const stepper = controls.querySelector("wt-stepper")!;
  await userEvent.click(stepper.shadowRoot!.querySelector<HTMLElement>('[data-step="1"]')!);
  const details: TillModifierPicker = await openDraftLine(el, 1);
  await userEvent.fill(
    page
      .elementLocator(details.shadowRoot!.querySelector('wt-input[data-test="line-note"]')!)
      .getByRole("textbox"),
    "no cream",
  );
  await userEvent.click(details.shadowRoot!.querySelector<HTMLElement>(".confirm")!);
  await expect.poll(() => framed(el)).toEqual([]);
  const line = draft.lines[1]!;

  await openSentRow(panel(el), "l-tarta");
  expect(await framed(el)).toEqual(["Tarta"]);
  expect(draft.lines[1]).toBe(line);
  expect([line.quantity, line.note]).toEqual(["2", "no cream"]);
  const row = draftRow(el, 1)!;
  expect(row.querySelector(".row-name")!.textContent!.trim()).toBe("Flan\u00a0×\u00a02");
  expect(row.querySelector(".row-note")!.textContent).toContain("no cream");
  await dismiss(el);
  const again = await openRowControls(el, 1);
  expect(again.querySelector("wt-stepper")!.value).toBe(2);
});

it("ticking a new dish lets go of the open sent dish, and ticking a second keeps both ticked", async () => {
  const { el } = await openAt(1280);
  const ticked = () =>
    [1, 2].map((at) => q(el, `[data-draft-select="${at}"]`).getAttribute("aria-checked"));
  await openSentRow(panel(el), "l-tarta");
  expect(await framed(el)).toEqual(["Tarta"]);
  q(el, '[data-draft-select="1"]').click();
  expect(await framed(el)).toEqual([]);
  expect(ticked()).toEqual(["true", "false"]);
  q(el, '[data-draft-select="2"]').click();
  expect(await framed(el)).toEqual([]);
  expect(ticked()).toEqual(["true", "true"]);
});

it.each([390, 1280])(
  "at %i px holding a new dish to select it lets go of the open sent dish",
  async (width) => {
    const { el } = await openAt(width);
    await openSentRow(panel(el), "l-tarta");
    expect(await framed(el)).toEqual(["Tarta"]);
    const row = draftRow(el, 1)!;
    const at = await hold(row);
    pointer(window, "pointerup", at);
    vi.useRealTimers();
    row.click();
    expect(await framed(el)).toEqual([]);
    expect(sentRowButton(panel(el), "l-tarta").getAttribute("aria-expanded")).toBe("false");
    expect(q(el, '[data-draft-select="1"]').getAttribute("aria-checked")).toBe("true");
  },
);
