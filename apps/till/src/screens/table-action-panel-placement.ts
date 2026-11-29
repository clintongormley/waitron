import type { WtDialog } from "@waitron/ui";

export function placeOrderPanels(
  root: HTMLElement | DocumentFragment,
  readInset: () => number,
): void {
  const sheet = root.querySelector<HTMLElement>(".table-action-sheet[data-open]");
  const panels = root.querySelectorAll<HTMLElement & { panelInset: number }>("[data-order-panel]");
  const actions = root.querySelectorAll<WtDialog>(
    "[data-table-action-dialog], [data-bill-print-panel]",
  );
  if (sheet === null && panels.length === 0 && actions.length === 0) return;
  const inset = readInset();
  for (const action of actions)
    action.style.setProperty("--wt-dialog-inset-inline-start", `${inset}px`);
  sheet?.style.setProperty("--wt-table-action-sheet-left", `${inset}px`);
  for (const panel of panels) panel.panelInset = inset;
}
