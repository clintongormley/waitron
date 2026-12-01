import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtButton } from "@waitron/ui";
import { currentLocale, setLocale } from "../i18n/t.js";
import "./selection-foot.test-helpers.js";
import type { TestSelectionFoot } from "./selection-foot.test-helpers.js";
import { cleanupWidgets, mountWidget, tokenColour } from "./test-helpers.js";

const onRemove = vi.fn();
const onMove = vi.fn();
const onSend = vi.fn();
const actions = [
  ["selection-foot-remove", onRemove],
  ["selection-foot-move", onMove],
  ["selection-foot-send", onSend],
] as const;

let originalLocale = currentLocale();

beforeEach(() => {
  originalLocale = currentLocale();
  setLocale("en-GB");
  vi.clearAllMocks();
  for (const [event, action] of actions) document.addEventListener(event, action);
});

afterEach(() => {
  for (const [event, action] of actions) document.removeEventListener(event, action);
  cleanupWidgets();
  setLocale(originalLocale);
});

const buttons = (el: TestSelectionFoot) => [
  ...el.shadowRoot!.querySelectorAll<WtButton>("wt-foot-button-bar > wt-button"),
];
const inner = (b: WtButton) => b.shadowRoot!.querySelector("button")!;

it("draws the bin, Move and Send these, left to right, named by what they do", async () => {
  const { el } = await mountWidget<TestSelectionFoot>("test-selection-foot", {});
  const [bin, move, send] = buttons(el);
  expect(buttons(el)).toHaveLength(3);
  expect(bin!.hasAttribute("data-draft-remove")).toBe(true);
  expect(bin!.icon).toBe("menu-delete");
  expect(move!.hasAttribute("data-draft-move")).toBe(true);
  expect(move!.variant).toBe("secondary");
  expect(send!.dataset.draftAction).toBe("fire-selected");
  expect(send!.variant).toBe("primary");
  const foot = page.elementLocator(el);
  expect(foot.getByRole("button").elements()).toHaveLength(3);
  ["Remove 3", "Move", "Send these 2 now"].forEach((name, at) =>
    expect(foot.getByRole("button", { name, exact: true }).element(), name).toBe(
      inner(buttons(el)[at]!),
    ),
  );

  el.sendCount = 1;
  await el.updateComplete;
  expect(send!.textContent!.trim()).toBe("Send 1 now");
});

it("outlines the bin and draws its icon in the danger colour", async () => {
  const { el } = await mountWidget<TestSelectionFoot>("test-selection-foot", {});
  const danger = tokenColour(el.shadowRoot!, "--wt-color-danger");
  const bin = inner(buttons(el)[0]!);
  expect(getComputedStyle(bin).color).toBe(danger);
  expect(getComputedStyle(bin).borderTopColor).toBe(danger);
  expect(getComputedStyle(bin.querySelector("wt-icon")!).color).toBe(danger);
  expect(getComputedStyle(buttons(el)[2]!).flexGrow).toBe("1");
});

it("at 390×844 the bin, Move and Send these are level and one height, the bin square with a 22 px icon", async () => {
  await page.viewport(390, 844);
  const { el } = await mountWidget<TestSelectionFoot>("test-selection-foot", {});
  const [bin, move, send] = buttons(el).map((b) => inner(b).getBoundingClientRect());
  for (const other of [move!, send!]) {
    expect(bin!.top).toBe(other.top);
    expect(bin!.bottom).toBe(other.bottom);
  }
  expect(bin!.width).toBe(bin!.height);
  const icon = inner(buttons(el)[0]!).querySelector("wt-icon")!.getBoundingClientRect();
  expect([icon.width, icon.height]).toEqual([22, 22]);
});

it("greys each button by its own flag, and a greyed button does nothing", async () => {
  const { el } = await mountWidget<TestSelectionFoot>("test-selection-foot", {
    removeDisabled: true,
    sendDisabled: true,
  });
  const [bin, move, send] = buttons(el);
  expect([bin!.disabled, move!.disabled, send!.disabled]).toEqual([true, false, true]);
  expect(send!.variant).toBe("secondary");
  await userEvent.click(inner(bin!), { force: true });
  await userEvent.click(inner(send!), { force: true });
  expect(onRemove).not.toHaveBeenCalled();
  expect(onSend).not.toHaveBeenCalled();

  el.removeDisabled = false;
  el.moveDisabled = true;
  el.sendDisabled = false;
  await el.updateComplete;
  expect([bin!.disabled, move!.disabled, send!.disabled]).toEqual([false, true, false]);
});

it("calls each button's own action once per tap", async () => {
  const { el } = await mountWidget<TestSelectionFoot>("test-selection-foot", {});
  const [bin, move, send] = buttons(el);
  await userEvent.click(inner(bin!));
  await userEvent.click(inner(move!));
  await userEvent.click(inner(send!));
  expect([onRemove.mock.calls.length, onMove.mock.calls.length, onSend.mock.calls.length]).toEqual([
    1, 1, 1,
  ]);
});
