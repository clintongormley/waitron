import { expect } from "vitest";
import type { WtMenuRow } from "@waitron/ui";
import { slidIn } from "@waitron/ui/src/test-helpers.js";

/** A Move to choice's words on one line: the course, then its pill word. */
export function moveChoiceText(choice: Element): string {
  const row = choice.querySelector<WtMenuRow>("wt-menu-row")!;
  return [row.label, String(row.value)].filter((part) => part !== "").join(" · ");
}

/** The Move to sheet's drawn panel, under the screen's shadow root. */
export function moveSheetPanel(root: ParentNode): HTMLElement {
  return root
    .querySelector("[data-draft-move-sheet]")!
    .shadowRoot!.querySelector<HTMLElement>("[popover]")!;
}

/** Waits until the Move to sheet is on the page and has slid in, or is off it. */
export async function moveSheetShown(root: ParentNode, shown = true): Promise<void> {
  await expect.poll(() => moveSheetPanel(root).matches(":popover-open")).toBe(shown);
  if (shown) await slidIn(moveSheetPanel(root).querySelector(".sheet")!);
}
