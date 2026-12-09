import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { openSentRow, sentRowButton } from "../../test/open-sent-row.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import type { TillModifierPicker } from "../widgets/modifier-picker.js";
import { baskets, open, q } from "./till-table-order-screen.drag.test-helpers.js";
import {
  draftRow,
  openDraftLine,
  openRowControls,
  showView,
} from "./till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

async function openAt(width: number) {
  await page.viewport(width, 1800);
  const opened = await open(`${width}px`);
  await showView(opened.el, "order", { ifShown: true });
  await baskets(opened.el);
  return opened;
}

const panel = (el: TillTableOrderScreen) =>
  q(el, "till-sent-orders") as HTMLElementTagNameMap["till-sent-orders"];

/** The names of the dishes drawn open, sent and new. */
async function framed(el: TillTableOrderScreen): Promise<string[]> {
  await el.updateComplete;
  await panel(el).updateComplete;
  await baskets(el);
  const roots = [panel(el), ...el.shadowRoot!.querySelectorAll("till-basket")];
  return roots.flatMap((host) =>
    [...host.shadowRoot!.querySelectorAll(":is(li, .entry)[data-open]")].map((box) =>
      box.querySelector(".row-name")!.textContent!.trim(),
    ),
  );
}

it.each([390, 1280])(
  "at %i px opening a sent dish lets go of the open new dish, and the other way round",
  async (width) => {
    const { el } = await openAt(width);
    await openRowControls(el, 1);
    expect(await framed(el)).toEqual(["Flan"]);
    await openSentRow(panel(el), "l-tarta");
    expect(await framed(el)).toEqual(["Tarta"]);
    expect(el.shadowRoot!.querySelector("[data-draft-open]")).toBeNull();
    await openRowControls(el, 2);
    expect(await framed(el)).toEqual(["Pie"]);
    expect(sentRowButton(panel(el), "l-tarta").getAttribute("aria-expanded")).toBe("false");
  },
);

it("opening a second sent dish still closes the first, and closing one opens nothing", async () => {
  const { el } = await openAt(1280);
  await openSentRow(panel(el), "l-tarta");
  await openSentRow(panel(el), "l-steak");
  expect(await framed(el)).toEqual(["Steak"]);
  await userEvent.click(sentRowButton(panel(el), "l-steak"));
  expect(await framed(el)).toEqual([]);
});

it("opening a new dish folds an unfolded sent row, as opening another sent dish does", async () => {
  const { el } = await openAt(1280);
  const flans = sentRowButton(panel(el), "l-flan");
  await userEvent.click(flans);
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
  expect(await framed(el)).toEqual(["Flan"]);
  const line = draft.lines[1]!;

  await openSentRow(panel(el), "l-tarta");
  expect(await framed(el)).toEqual(["Tarta"]);
  expect(draft.lines[1]).toBe(line);
  expect([line.quantity, line.note]).toEqual(["2", "no cream"]);
  const row = draftRow(el, 1)!;
  expect(row.querySelector(".row-qty")!.textContent!.trim()).toBe("2");
  expect(row.querySelector(".row-note")!.textContent).toContain("no cream");
  const again = await openRowControls(el, 1);
  expect(again.querySelector("wt-stepper")!.value).toBe(2);
});

it("selecting several new dishes leaves an open sent dish open", async () => {
  const { el } = await openAt(1280);
  await openSentRow(panel(el), "l-tarta");
  q(el, '[data-draft-select="1"]').click();
  expect(await framed(el)).toEqual(["Tarta"]);
  await userEvent.click(draftRow(el, 2)!);
  expect(await framed(el)).toEqual(["Tarta"]);
});
