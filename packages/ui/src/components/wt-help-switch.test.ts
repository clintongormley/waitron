import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, host, mount } from "../test-helpers.js";
import { currentHelpMode, setHelpMode } from "../help-mode.js";
import type { WtHelpSwitch } from "./wt-help-switch.js";
import "./wt-help-switch.js";

afterEach(() => {
  cleanup();
  setHelpMode(false);
});

function buttonOf(el: WtHelpSwitch): HTMLButtonElement {
  return el.shadowRoot!.querySelector("button")!;
}

function iconOf(el: WtHelpSwitch): HTMLElement {
  return el.shadowRoot!.querySelector<HTMLElement>("wt-icon")!;
}

test("starts unpressed while help is off", async () => {
  const el = (await mount("<wt-help-switch></wt-help-switch>")) as WtHelpSwitch;
  const button = buttonOf(el);
  expect(button.getAttribute("aria-pressed")).toBe("false");
  expect(button.getAttribute("aria-label")).toBe("Help");
  expect(iconOf(el)?.getAttribute("name")).toBe("help");
  expect(iconOf(el).getBoundingClientRect().width).toBe(18);
});

test("a click turns help on and shows as pressed; a second turns it off", async () => {
  const el = (await mount("<wt-help-switch></wt-help-switch>")) as WtHelpSwitch;
  buttonOf(el).click();
  await el.updateComplete;
  expect(currentHelpMode()).toBe(true);
  expect(buttonOf(el).getAttribute("aria-pressed")).toBe("true");
  buttonOf(el).click();
  await el.updateComplete;
  expect(currentHelpMode()).toBe(false);
  expect(buttonOf(el).getAttribute("aria-pressed")).toBe("false");
});

test("follows help turned on elsewhere", async () => {
  const el = (await mount("<wt-help-switch></wt-help-switch>")) as WtHelpSwitch;
  setHelpMode(true);
  await el.updateComplete;
  expect(buttonOf(el).getAttribute("aria-pressed")).toBe("true");
});

test("two switches stay in step", async () => {
  await mount("<div><wt-help-switch></wt-help-switch><wt-help-switch></wt-help-switch></div>");
  const [first, second] = [...host.querySelectorAll<WtHelpSwitch>("wt-help-switch")] as [
    WtHelpSwitch,
    WtHelpSwitch,
  ];
  await Promise.all([first.updateComplete, second.updateComplete]);
  buttonOf(first).click();
  await second.updateComplete;
  expect(buttonOf(second).getAttribute("aria-pressed")).toBe("true");
});

test("Enter and Space toggle it", async () => {
  const el = (await mount("<wt-help-switch></wt-help-switch>")) as WtHelpSwitch;
  buttonOf(el).focus();
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  expect(currentHelpMode()).toBe(true);
  await userEvent.keyboard(" ");
  await el.updateComplete;
  expect(currentHelpMode()).toBe(false);
});

test("is a --wt-tap-min target", async () => {
  const el = (await mount("<wt-help-switch></wt-help-switch>")) as WtHelpSwitch;
  host.style.setProperty("--wt-tap-min", "50px");
  const box = buttonOf(el).getBoundingClientRect();
  expect(box.width).toBeGreaterThanOrEqual(50);
  expect(box.height).toBeGreaterThanOrEqual(50);
});

test("paints from the tokens", async () => {
  const el = (await mount("<wt-help-switch></wt-help-switch>")) as WtHelpSwitch;
  host.style.setProperty("--wt-color-text-muted", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-text", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-color-surface", "rgb(247, 248, 249)");
  expect(getComputedStyle(buttonOf(el)).color).toBe("rgb(1, 2, 3)");
  setHelpMode(true);
  await el.updateComplete;
  const pressed = getComputedStyle(buttonOf(el));
  expect(pressed.backgroundColor).toBe("rgb(4, 5, 6)");
  expect(pressed.borderColor).toBe("rgb(4, 5, 6)");
  expect(pressed.color).toBe("rgb(247, 248, 249)");
  expect(parseFloat(pressed.borderWidth)).toBeGreaterThan(0);
  expect(buttonOf(el).querySelector("wt-icon")!.getAttribute("name")).toBe("help");
});

test.each(["light", "dark"] as const)(
  "draws the pressed icon in the button's word colour in the %s theme",
  async (theme) => {
    const el = (await mount("<wt-help-switch></wt-help-switch>")) as WtHelpSwitch;
    host.setAttribute("data-theme", theme);
    setHelpMode(true);
    await el.updateComplete;
    const icon = iconOf(el) as HTMLElement & { updateComplete: Promise<unknown> };
    await icon.updateComplete;
    const button = getComputedStyle(buttonOf(el));
    const fill = getComputedStyle(icon.shadowRoot!.querySelector("path")!).fill;
    expect(fill).toBe(button.color);
    expect(fill).not.toBe(button.backgroundColor);
  },
);

test("takes the app's word for Help", async () => {
  const el = (await mount('<wt-help-switch label="Ayuda"></wt-help-switch>')) as WtHelpSwitch;
  expect(buttonOf(el).getAttribute("aria-label")).toBe("Ayuda");
});
