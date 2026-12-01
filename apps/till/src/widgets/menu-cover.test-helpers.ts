import { expect, vi } from "vitest";
import { cdp, commands } from "vitest/browser";
import type { TouchGesture } from "@waitron/ui/src/vitest-pointer-gestures.js";
import "./till-shell.js";
import type { TillShell } from "./till-shell.js";
import type { TillMenuSwitcher } from "./menu-switcher.js";
import { menuBox, menuBoxIsOpen, openMenuBox } from "./menu-switcher.test-helpers.js";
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
 * slot) out, with a notice and, where the shell draws its header (on a till, not for a table's
 * screen), the header's Floor tab. */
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
  // The shell drops its header for a table's screen on the update its slots' change asks for.
  await new Promise((resolve) => requestAnimationFrame(resolve));
  while (!(await shell.updateComplete));
  const floorTab = [...shell.shadowRoot!.querySelectorAll<HTMLElement>(".head button.tab")].find(
    (tab) => tab.textContent?.trim() === "Floor",
  );
  return { shell, host, notice, floorTab };
}

declare module "vitest/browser" {
  interface BrowserCommands {
    touchGesture: (gesture: TouchGesture) => Promise<void>;
    parkTouch: () => Promise<void>;
  }
}

/** One real finger, through Chromium's DevTools input: down at the middle of `spot`, a box in the
 * window, moved `by` of this page's pixels down (up when negative) in steps, and lifted; `by` 0 is
 * a tap. The runner may draw this page scaled, so the finger moves to a marker, not by a distance. */
export async function touchAt(spot: DOMRect, by = 0): Promise<void> {
  const x = spot.left + spot.width / 2;
  const y = spot.top + spot.height / 2;
  const markers = [y, y + by].map((top, n) => {
    const marker = document.createElement("div");
    marker.id = `menu-cover-touch-${n}`;
    Object.assign(marker.style, {
      position: "fixed",
      left: `${x - 1}px`,
      top: `${top - 1}px`,
      width: "2px",
      height: "2px",
      pointerEvents: "none",
    });
    document.body.append(marker);
    return marker;
  });
  try {
    await commands.touchGesture({
      at: `#${markers[0]!.id}`,
      ...(by === 0 ? {} : { moveTo: `#${markers[1]!.id}` }),
    });
  } finally {
    for (const marker of markers) marker.remove();
  }
}

/** A real mouse wheel of `deltaY` at the middle of `spot`, a box in the window, no button held. */
export async function wheelAt(spot: DOMRect, deltaY: number): Promise<void> {
  const frame = window.frameElement!.getBoundingClientRect();
  const scale = frame.width / window.innerWidth;
  const x = frame.left + (spot.left + spot.width / 2) * scale;
  const y = frame.top + (spot.top + spot.height / 2) * scale;
  const session = cdp();
  await session.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await session.send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY });
}

/** For each file that calls `touchAt`, after each test: see `parkTouch`. */
export const parkTouch = () => commands.parkTouch();

/** Records, until `stop`, the element each click reached first, through every shadow root. */
export function watchClicks(): { reached: EventTarget[]; stop: () => void } {
  const reached: EventTarget[] = [];
  const record = (event: Event) => reached.push(event.composedPath()[0]!);
  document.addEventListener("click", record, { capture: true });
  return { reached, stop: () => document.removeEventListener("click", record, { capture: true }) };
}

const TRAVEL = 150;
/** A tap's finger rarely lands and lifts at one point. */
const TAP_SHIFT = -4;
const frames = () =>
  new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

/**
 * With the menu box's panel open on `screen`, whose `scroller` scrolls at least `TRAVEL` further
 * down: a tap on `layer` (the cover unless given) at the middle of `spot` (`layer`'s box unless
 * given), its finger shifting `TAP_SHIFT`, closes the panel, scrolls nothing and clicks nothing but
 * `layer`; a finger swiped up there closes the panel and scrolls `scroller` by the finger's travel.
 * Then, the panel closed, the same swipe scrolls `scroller` and the same tap clicks what lies under
 * where `layer` was, so neither gesture is one the page ignores anyway.
 */
export async function expectTouchOverCover(
  screen: HTMLElement & { updateComplete: Promise<unknown> },
  scroller: HTMLElement,
  {
    layer = menuCoverOf(screen)!,
    spot = layer.getBoundingClientRect(),
  }: { layer?: HTMLElement; spot?: DOMRect } = {},
): Promise<void> {
  const switcher = menuSwitcherOf(screen);
  const hit = () => hitAtPoint(spot.left + spot.width / 2, spot.top + spot.height / 2);
  expect(hit()).toBe(layer);
  expect(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop).toBeGreaterThan(
    TRAVEL,
  );
  const start = scroller.scrollTop;
  const clicks = watchClicks();
  try {
    await touchAt(spot, TAP_SHIFT);
    await vi.waitFor(() => expect(menuBoxIsOpen(switcher)).toBe(false));
    await frames();
    expect(scroller.scrollTop).toBe(start);
    expect(clicks.reached.filter((target) => target !== layer)).toEqual([]);

    await openMenuBox(switcher);
    await screen.updateComplete;
    expect(hit()).toBe(layer);
    clicks.reached.length = 0;
    await touchAt(spot, -TRAVEL);
    await vi.waitFor(() =>
      expect({ open: menuBoxIsOpen(switcher), moved: scroller.scrollTop - start }).toEqual({
        open: false,
        moved: TRAVEL,
      }),
    );
    expect(clicks.reached.filter((target) => target !== layer)).toEqual([]);

    scroller.scrollTop = start;
    await frames();
    expect(isShown(layer)).toBe(false);
    await touchAt(spot, -TRAVEL);
    await vi.waitFor(() => expect(scroller.scrollTop).toBeGreaterThan(start));
    await parkTouch();
    await frames();
    const tapped = clicks.reached.length;
    await touchAt(spot, TAP_SHIFT);
    await vi.waitFor(() => expect(clicks.reached.length).toBeGreaterThan(tapped));
    expect(clicks.reached.at(-1)).not.toBe(layer);
  } finally {
    clicks.stop();
  }
}
