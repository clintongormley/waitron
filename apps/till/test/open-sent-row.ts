import { expect } from "vitest";
import { userEvent } from "vitest/browser";
import { actionSheetPart, slidIn } from "@waitron/ui/src/test-helpers.js";
import { layerLeaving } from "@waitron/ui/src/leaving-layer.js";
import type { LitElement } from "lit";
import type { WtCountRow } from "@waitron/ui";

export type SentRowKind = "fired" | "held" | "served" | "cancelled";
export type SentServeKind = "one" | "rest" | "whole";

export async function expandSentCourse(heading: HTMLElementTagNameMap["wt-course-heading"]) {
  if (heading.expanded !== false) return;
  await heading.updateComplete;
  await userEvent.click(heading.shadowRoot!.querySelector("button[aria-expanded]")!);
  await ((heading.getRootNode() as ShadowRoot).host as LitElement).updateComplete;
}

export async function expandSentDone(target: Element): Promise<void> {
  const done = target.closest<HTMLElementTagNameMap["wt-disclosure"]>("wt-disclosure[data-done]");
  if (done === null || done.open) return;
  await done.updateComplete;
  await userEvent.click(done.shadowRoot!.querySelector("button")!);
  await done.whenSettled();
}

/** A sent row's own button (`data-sent-row`), the row picked by `kind` when given. */
export function sentRowButton(
  panel: LitElement,
  lineId: string,
  kind?: SentRowKind,
): HTMLButtonElement {
  const prefix =
    kind === undefined
      ? ""
      : kind === "cancelled"
        ? "[data-charged-cancellation] "
        : `[data-${kind}-line="${lineId}"] `;
  const button = panel.shadowRoot!.querySelector<HTMLButtonElement>(
    `${prefix}[data-sent-row="${lineId}"]`,
  );
  expect(button, `the sent row for ${lineId} is drawn`).toBeTruthy();
  return button!;
}

/** The dish's sheet opener after making its course or Done section visible. */
export async function sentDetailsButton(
  panel: LitElement,
  lineId: string,
  kind?: SentRowKind,
): Promise<HTMLButtonElement> {
  const button = sentRowButton(panel, lineId, kind);
  await expandSentDone(button);
  const heading = button.closest("section[data-sent-section]")?.querySelector("wt-course-heading");
  if (heading) await expandSentCourse(heading);
  expect(button.checkVisibility(), `the sent row for ${lineId} is visible`).toBe(true);
  return button;
}

/** Opens the sent dish's sheet and returns its list item. */
export async function openSentRow(
  panel: LitElement,
  lineId: string,
  kind?: SentRowKind,
): Promise<HTMLLIElement> {
  const button = await sentDetailsButton(panel, lineId, kind);
  await showDishSheet(button);
  return button.closest("li")!;
}

/** Opens the sent dish's sheet and waits for it to be ready for a pointer action. */
export async function openSentDetails(
  panel: LitElement,
  lineId: string,
  kind?: SentRowKind,
): Promise<LitElement> {
  const button = await sentDetailsButton(panel, lineId, kind);
  const sheet = await showDishSheet(button);
  await slidIn(actionSheetPart(sheet.shadowRoot!));
  return sheet;
}

async function showDishSheet(button: HTMLButtonElement) {
  const sheet = button.closest("wt-row-actions")!;
  await sheet.updateComplete;
  const popup = sheet.shadowRoot!.querySelector("[popover]")!;
  const open = () => popup.matches(":popover-open") && !layerLeaving(popup);
  if (!open()) await userEvent.click(button);
  await ((button.getRootNode() as ShadowRoot).host as LitElement).updateComplete;
  expect(open(), "the dish sheet opened").toBe(true);
  return sheet;
}

/** The open dish sheet's facts, after `openSentDetails`. */
export function sentFacts(panel: LitElement): HTMLElementTagNameMap["wt-dish-facts"] {
  const facts =
    panel.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-dish-facts"]>("[data-sent-facts]");
  expect(facts, "the ⋮ sheet shows the dish's facts").not.toBeNull();
  return facts!;
}

export function openedSentRowPrice(facts: HTMLElementTagNameMap["wt-dish-facts"]): string {
  return facts.closest("li")!.querySelector(".row-price")!.textContent!.trim();
}

/** Opens `lineId`'s ⋮ sheet, a fired dish the kitchen has not started, and taps its Change…,
 * Started and The kitchen can change it, which opens the Change dish window. */
export async function openSentChange(
  panel: LitElement,
  lineId: string,
  kind?: SentRowKind,
): Promise<void> {
  await openSentDetails(panel, lineId, kind);
  for (const selector of [
    "[data-sent-line-change]",
    '[data-sent-change-answer="started"]',
    '[data-sent-change-kitchen="can"]',
  ]) {
    const tap = panel.shadowRoot!.querySelector<HTMLElement>(`li[data-open] ${selector}`);
    expect(tap, `${selector} for ${lineId} is offered`).not.toBeNull();
    await userEvent.click(tap!);
    await panel.updateComplete;
  }
}

/** The open row's Serve button of `serve`'s kind, after opening `lineId`'s row. */
export async function sentServeButton(
  panel: LitElement,
  lineId: string,
  serve: SentServeKind,
  kind?: SentRowKind,
): Promise<HTMLButtonElement> {
  const row = await openSentRow(panel, lineId, kind);
  const button = row.querySelector<HTMLButtonElement>(`[data-sent-serve="${serve}"]`);
  expect(button, `the open row for ${lineId} offers its "${serve}" Serve`).not.toBeNull();
  return button!;
}

/** Opens `lineId`'s row and presses its Serve of `serve`'s kind. */
export async function serveSentRow(
  panel: LitElement,
  lineId: string,
  serve: SentServeKind,
  kind?: SentRowKind,
): Promise<void> {
  await userEvent.click(await sentServeButton(panel, lineId, serve, kind));
  await panel.updateComplete;
}

export function undoServedCount(screen: HTMLElement): WtCountRow {
  return screen.shadowRoot!.querySelector<WtCountRow>("[data-serve-dialog] wt-count-row")!;
}
