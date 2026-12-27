import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, frames, host, loadPhoneFont, PHONE_FONT } from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import type { SelectingAction, WtSelectingHeader } from "./wt-selecting-header.js";
import "./wt-selecting-header.js";

// `packages/ui-core` tests the bar with a stand-in for its menu; these use the menu itself.

beforeAll(async () => {
  const font = await loadPhoneFont();
  return () => void document.fonts.delete(font);
});
afterEach(cleanup);

const actions: readonly SelectingAction[] = [
  { id: "move", label: "Move to…" },
  { id: "available", label: "Mark available" },
  { id: "unavailable", label: "Mark unavailable" },
  { id: "delete", label: "Delete", destructive: true },
];

/** An open bar, 350 px wide, with only Move beside More. */
async function foldedBar(theme?: "light" | "dark"): Promise<WtSelectingHeader> {
  const el = (await mountThemed(
    '<wt-selecting-header layout="dashboard">',
    theme,
  )) as WtSelectingHeader;
  el.parentElement!.style.inlineSize = "350px";
  el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
  const words = { label: "2 selected", cancelLabel: "Cancel", moreLabel: "More actions" };
  Object.assign(el, { ...words, actions, open: true });
  await el.updateComplete;
  return el;
}
const trigger = page.getByRole("button", { name: "More actions" });
const choice = (name: string) => page.getByRole("menuitem", { name });
const inBar = (el: Element, id: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`wt-button[data-test="${id}"]`);
const menuOf = (el: Element) => el.shadowRoot!.querySelector<HTMLElement>("wt-row-actions")!;

describe.each(["light", "dark"] as const)("More in the selection bar (%s theme)", (theme) => {
  it("is a white button with three dots", async () => {
    const el = await foldedBar(theme);
    const button = trigger.element();
    const dots = button.querySelector("wt-icon")!;
    expect(dots.shadowRoot!.querySelector("svg path")).not.toBeNull();
    expect(getComputedStyle(dots).color).toBe(getComputedStyle(button).color);
    const move = inBar(el, "move")!.shadowRoot!.querySelector("button")!;
    const paint = (control: Element) => {
      const { color, backgroundColor, borderTopColor, borderTopWidth } = getComputedStyle(control);
      return [color, backgroundColor, borderTopColor, borderTopWidth];
    };
    expect(paint(button)).toEqual(paint(move));
  });

  it("has no accessibility faults, closed or open", async () => {
    await foldedBar(theme);
    await expectNoA11yViolations(host);
    await trigger.click();
    await expect.element(choice("Delete")).toBeVisible();
    await expectNoA11yViolations(host);
  });
});

it("sends a chosen action once, closes, and keeps the focus on More", async () => {
  const el = await foldedBar();
  const sent = vi.fn((event: Event) => (event as CustomEvent).detail);
  el.addEventListener("wt-selecting-action", sent);
  await trigger.click();
  await choice("Delete").click();
  expect(sent.mock.results.map(({ value }) => value)).toEqual([{ action: "delete" }]);
  expect(choice("Delete").query()).toBeNull();
  expect(el.shadowRoot!.activeElement).toBe(menuOf(el));
});

it("closes only the menu on Escape, and the bar on the next", async () => {
  const el = await foldedBar();
  const cancelled = vi.fn();
  el.addEventListener("wt-selecting-cancel", cancelled);
  await trigger.click();
  await userEvent.keyboard("{ArrowDown}{Escape}");
  expect(choice("Delete").query()).toBeNull();
  expect(cancelled).not.toHaveBeenCalled();
  await userEvent.keyboard("{Escape}");
  expect(cancelled).toHaveBeenCalledOnce();
});

it("closes and hands the focus of a choice to its button as the bar widens", async () => {
  const el = await foldedBar();
  await trigger.click();
  (choice("Mark unavailable").element() as HTMLElement).focus();
  el.parentElement!.style.inlineSize = "900px";
  await vi.waitFor(() => expect(inBar(el, "unavailable")).not.toBeNull());
  await frames(2);
  expect(choice("Mark unavailable").query()).toBeNull();
  expect(el.shadowRoot!.activeElement).toBe(inBar(el, "unavailable"));
});

it("closes and takes the focus of a choice that can no longer be pressed", async () => {
  const el = await foldedBar();
  await trigger.click();
  (choice("Mark unavailable").element() as HTMLElement).focus();
  el.actions = actions.map((each) => ({ ...each, disabled: each.id === "unavailable" }));
  await el.updateComplete;
  await frames(2);
  expect(choice("Delete").query()).toBeNull();
  expect(el.shadowRoot!.activeElement).toBe(menuOf(el));
});

it.each([100, 200, 300])(
  "keeps More's size as a spinner takes the place of its dots, with the text at %i percent",
  async (percent) => {
    document.documentElement.style.fontSize = `${percent}%`;
    onTestFinished(() => void (document.documentElement.style.fontSize = ""));
    const el = await foldedBar();
    const size = () => [el, menuOf(el)].map((part) => part.getBoundingClientRect().toJSON());
    const rest = size();
    el.actions = actions.map((each) => ({ ...each, loading: each.id === "delete" }));
    await el.updateComplete;
    expect(trigger.element().querySelector("wt-icon")!.getClientRects()).toHaveLength(0);
    await frames(3);
    expect(size()).toEqual(rest);
  },
);
