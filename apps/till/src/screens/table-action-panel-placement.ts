import type { WtDialog } from "@waitron/ui";
import { css } from "lit";

export const DRAFT_SIDE_BY_SIDE_MIN_WIDTH = 720;

export const orderSheetInsetStyles = css`
  .table-action-sheet {
    --wt-table-action-sheet-left: 0px;
  }
  .table-action-sheet::part(sheet) {
    margin-left: var(--wt-table-action-sheet-left);
  }
`;

export function placeOrderSheet(sheet: HTMLElement | null, inset: number): void {
  sheet?.style.setProperty("--wt-table-action-sheet-left", `${inset}px`);
}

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
  placeOrderSheet(sheet, inset);
  for (const panel of panels) panel.panelInset = inset;
}
