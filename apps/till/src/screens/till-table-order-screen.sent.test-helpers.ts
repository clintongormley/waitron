import { resizeTestWindow } from "../widgets/test-helpers.js";
import { expect } from "vitest";
import { userEvent } from "vitest/browser";
import type { WtDialog, WtRowActions } from "@waitron/ui";
import type { CancelAmounts } from "../state/cancel-answers.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { resized, showView } from "./till-table-order-screen.test-helpers.js";
import { openSentDetails } from "../../test/open-sent-row.js";

export async function sentPanelFor(screen: TillTableOrderScreen): Promise<TillSentOrders> {
  await resizeTestWindow(1280);
  await resized(screen);
  const panel = screen.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  await panel.updateComplete;
  return panel;
}

export async function openSentDish(
  screen: TillTableOrderScreen,
  lineId: string,
  kind: "fired" | "held" | "served" = "fired",
): Promise<WtDialog> {
  await openSentDetails(await sentPanelFor(screen), lineId, kind);
  await screen.updateComplete;
  const dialog = screen.shadowRoot!.querySelector<WtDialog>("[data-sent-line-dialog]")!;
  await dialog.updateComplete;
  return dialog;
}

/** The open ⋮ sheet's `action` choice (`[data-sent-line-<action>]`), or null when it is not offered. */
export function sentAction(screen: TillTableOrderScreen, action: string): HTMLElement | null {
  return screen
    .shadowRoot!.querySelector("till-sent-orders")!
    .shadowRoot!.querySelector<HTMLElement>(`li[data-open] [data-sent-line-${action}]`);
}

/** Opens `lineId`'s served row's ⋮ sheet and taps its Undo served. */
export async function chooseUndoServed(screen: TillTableOrderScreen, lineId: string) {
  await openSentDish(screen, lineId, "served");
  await userEvent.click(sentAction(screen, "unserve")!);
  await screen.updateComplete;
}

/** Closes the open row's ⋮ sheet, as a tap on the dimmed page does. */
export async function closeSentSheet(screen: TillTableOrderScreen) {
  const more = screen
    .shadowRoot!.querySelector("till-sent-orders")!
    .shadowRoot!.querySelector<WtRowActions>("li[data-open] [data-sent-more]")!;
  more.hide();
  await new Promise((resolve) => setTimeout(resolve));
  await screen.updateComplete;
}

export async function sentFallbackFor(screen: TillTableOrderScreen): Promise<HTMLElement> {
  const pane = screen.shadowRoot!.querySelector<HTMLElement>("[data-draft-pane]")!;
  if (pane.hidden) await showView(screen, "order");
  const fallback = screen.shadowRoot!.querySelector<HTMLElement>("[data-sent-fallback]");
  expect(
    fallback,
    "stored bill details remain in Sent while the service read is unavailable",
  ).not.toBeNull();
  expect(fallback!.checkVisibility()).toBe(true);
  return fallback!;
}

/** The `amounts` a sent dish's `cancel-item` carries: what the bill holds for each dish named, on
 * a bill with no held discounts and no set-menu dishes. */
export function expectedCancelAmounts(
  totals: Record<string, string>,
  quantity: string,
): CancelAmounts {
  return { price: { totals, quantity }, discounts: [], setMenuDishes: new Map() };
}
