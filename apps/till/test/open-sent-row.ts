import { expect } from "vitest";
import { userEvent } from "vitest/browser";
import { actionSheetPart, slidIn } from "@waitron/ui/src/test-helpers.js";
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

/** Opens `lineId`'s sent row in place unless it is already open, and returns its list item. */
export async function openSentRow(
  panel: LitElement,
  lineId: string,
  kind?: SentRowKind,
): Promise<HTMLLIElement> {
  const button = sentRowButton(panel, lineId, kind);
  await expandSentDone(button);
  const heading = button.closest("section[data-sent-section]")?.querySelector("wt-course-heading");
  if (heading) await expandSentCourse(heading);
  expect(button.checkVisibility(), `the sent row for ${lineId} is visible`).toBe(true);
  if (button.getAttribute("aria-expanded") !== "true") {
    await userEvent.click(button);
    await panel.updateComplete;
  }
  expect(button.getAttribute("aria-expanded"), `the sent row for ${lineId} opened`).toBe("true");
  return button.closest("li")!;
}

/** The open row's More trigger, after opening `lineId`'s row; its sheet holds the dish's details
 * and actions. */
export async function sentDetailsButton(
  panel: LitElement,
  lineId: string,
  kind?: SentRowKind,
): Promise<HTMLButtonElement> {
  const row = await openSentRow(panel, lineId, kind);
  const more = row.querySelector<LitElement>("[data-sent-more]");
  expect(more, `More for ${lineId} is offered`).not.toBeNull();
  await more!.updateComplete;
  const trigger = more!.shadowRoot!.querySelector<HTMLButtonElement>("button[part=trigger]")!;
  expect(trigger.checkVisibility(), `More for ${lineId} is visible`).toBe(true);
  return trigger;
}

/** Opens `lineId`'s row and its More sheet, the dish's details and actions, and returns the sheet's
 * `wt-row-actions`. */
export async function openSentDetails(
  panel: LitElement,
  lineId: string,
  kind?: SentRowKind,
): Promise<LitElement> {
  const trigger = await sentDetailsButton(panel, lineId, kind);
  const more = (trigger.getRootNode() as ShadowRoot).host as LitElement;
  // A scripted click on the real trigger: each pointer press costs these suites a frame wait, and
  // the sheet's own pointer path is tested in sent-row-open.test.ts.
  if (trigger.getAttribute("aria-expanded") !== "true") trigger.click();
  await more.updateComplete;
  expect(trigger.getAttribute("aria-expanded"), `More for ${lineId} opened`).toBe("true");
  // Wait for the sheet's slide to end in one step; a pointer press would wait on it frame by frame.
  await slidIn(actionSheetPart(more.shadowRoot!));
  await panel.updateComplete;
  return more;
}

/** The open ⋮ sheet's facts (`wt-dish-facts`), after `openSentDetails`: its `heading`, `price` and
 * `caption` attributes and its text are what the sheet says about the dish. */
export function sentFacts(panel: LitElement): HTMLElement {
  const facts = panel.shadowRoot!.querySelector<HTMLElement>("[data-sent-facts]");
  expect(facts, "the ⋮ sheet shows the dish's facts").not.toBeNull();
  return facts!;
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
