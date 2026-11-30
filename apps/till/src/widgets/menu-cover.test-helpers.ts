import { expect } from "vitest";
import "./till-shell.js";
import type { TillShell } from "./till-shell.js";
import type { TillMenuSwitcher } from "./menu-switcher.js";
import { menuBox } from "./menu-switcher.test-helpers.js";
import { mountWidget } from "./test-helpers.js";

/** A screen, or its shadow root. */
type Screen = Element | ShadowRoot;
const rootOf = (screen: Screen) => (screen instanceof ShadowRoot ? screen : screen.shadowRoot!);

export const menuCoverOf = (screen: Screen) =>
  rootOf(screen).querySelector<HTMLElement>("[data-menu-cover]");
export const menuClearOf = (screen: Screen) =>
  rootOf(screen).querySelector<HTMLElement>("[data-menu-clear]");
export const menuClearOutsideOf = (screen: Screen) =>
  rootOf(screen).querySelector<HTMLElement>("[data-menu-clear-outside]");
/** The menu box in the menu area: the table's menu column or sheet, or the Counter's column. */
export const menuSwitcherOf = (screen: Screen) =>
  rootOf(screen).querySelector<TillMenuSwitcher>("[data-menu-area] till-menu-switcher")!;
export const isShown = (element: HTMLElement | null) => element?.checkVisibility() === true;

/** As the shell's drill box holds a screen: a positioned box the window's size that scrolls. */
export function standInDrill(host: HTMLElement): void {
  Object.assign(host.style, { position: "fixed", inset: "0", overflowY: "auto" });
}

/** What a tap at the middle of `element` would land on, through every shadow root. */
export function hitAt(element: Element): Element | null {
  const box = element.getBoundingClientRect();
  return hitAtPoint(box.left + box.width / 2, box.top + box.height / 2);
}

/** What a tap at `x`, `y` would land on, through every shadow root. */
export function hitAtPoint(x: number, y: number): Element | null {
  let hit = document.elementFromPoint(x, y);
  while (hit?.shadowRoot) {
    const inner = hit.shadowRoot.elementFromPoint(x, y);
    if (inner === null || inner === hit) break;
    hit = inner;
  }
  return hit;
}

/** The cover is shown, runs from 6 under the menu box to `foot` across `area`'s width, paints
 * `--wt-color-veil` and blurs what is behind it by `--wt-blur-veil`. */
export function expectCoverUnderBox(screen: Screen, area: Element, foot: number): void {
  const cover = menuCoverOf(screen)!;
  const gap = parseFloat(getComputedStyle(cover).getPropertyValue("--wt-space-1")) * 1.5;
  const under = menuBox(menuSwitcherOf(screen)).getBoundingClientRect();
  const across = area.getBoundingClientRect();
  const dim = cover.getBoundingClientRect();
  expect(isShown(cover)).toBe(true);
  expect(dim.top).toBeCloseTo(under.bottom + gap, 1);
  expect([dim.left, dim.right]).toEqual([across.left, across.right]);
  expect(dim.bottom).toBeCloseTo(foot, 1);
  const probe = document.createElement("span");
  rootOf(screen).append(probe);
  probe.style.color = "var(--wt-color-veil)";
  probe.style.backdropFilter = "blur(var(--wt-blur-veil))";
  const veil = getComputedStyle(probe).color;
  const blur = getComputedStyle(probe).backdropFilter;
  probe.remove();
  expect(blur).not.toBe("none");
  expect(getComputedStyle(cover).backgroundColor).toBe(veil);
  expect(getComputedStyle(cover).backdropFilter).toBe(blur);
}

/** `screen` in the real shell, as the till lays a table (`drill`) or the Counter (the shell's main
 * slot) out, with a notice and, on a till, the header's Floor tab. */
export async function inTillShell(
  screen: HTMLElement,
  slot: "drill" | "" = "",
  {
    formFactor = "till",
    height = innerHeight,
  }: { formFactor?: TillShell["formFactor"]; height?: number } = {},
) {
  const { el: shell, host } = await mountWidget<TillShell>("till-shell", {
    formFactor,
    operatorName: "Ana",
  });
  host.style.height = `${height}px`;
  shell.style.height = "100%";
  const notice = document.createElement("p");
  notice.slot = "notices";
  notice.textContent = "The box needs attention";
  if (slot !== "") screen.slot = slot;
  shell.append(notice, screen);
  await shell.updateComplete;
  const floorTab = [...shell.shadowRoot!.querySelectorAll<HTMLElement>(".head button.tab")].find(
    (tab) => tab.textContent?.trim() === "Floor",
  );
  return { shell, host, notice, floorTab };
}
