import { expect, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { WtRowActions } from "@waitron/ui/src/components/wt-row-actions.js";
import type { TillMenuSwitcher } from "./menu-switcher.js";

/** The shared dropdown inside a menu box. */
export function menuBox(switcher: TillMenuSwitcher): WtRowActions {
  return switcher.shadowRoot!.querySelector("wt-row-actions")!;
}

export function menuBoxTrigger(switcher: TillMenuSwitcher): HTMLButtonElement {
  return menuBox(switcher).shadowRoot!.querySelector<HTMLButtonElement>("button[part=trigger]")!;
}

/** The name the closed box shows. */
export function menuBoxName(switcher: TillMenuSwitcher): string {
  return switcher.shadowRoot!.querySelector("[data-menu-box-name]")?.textContent?.trim() ?? "";
}

/** The menu rows of the box's panel, in the order they are listed. */
export function menuBoxRows(switcher: TillMenuSwitcher): HTMLElement[] {
  return [...switcher.shadowRoot!.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
}

/** The box's panel, the popover holding Now, Next and the menu rows. */
export function menuBoxPanel(switcher: TillMenuSwitcher): HTMLElement {
  return menuBox(switcher).shadowRoot!.querySelector<HTMLElement>("[popover]")!;
}

export function menuBoxIsOpen(switcher: TillMenuSwitcher): boolean {
  return menuBoxPanel(switcher).matches(":popover-open");
}

/** Taps the box and waits for its panel to open. */
export async function openMenuBox(switcher: TillMenuSwitcher): Promise<void> {
  await switcher.updateComplete;
  await menuBox(switcher).updateComplete;
  await userEvent.click(menuBoxTrigger(switcher));
  await vi.waitFor(() => expect(menuBoxIsOpen(switcher)).toBe(true));
}

/** Opens the box and taps the menu named `name`. */
export async function pickFromMenuBox(switcher: TillMenuSwitcher, name: string): Promise<void> {
  await openMenuBox(switcher);
  const row = menuBoxRows(switcher).find(
    (each) => each.querySelector("[data-menu-row-name]")?.textContent?.trim() === name,
  );
  expect(row, `no menu row named ${name}`).toBeDefined();
  await userEvent.click(row!);
}
