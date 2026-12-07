import { css, html } from "lit";
import type { TableState } from "../api/floor-api.js";
import { tableTarget } from "./table-targets.js";

export const floorMoveStepStyles = css`
  .floor-move-summary {
    padding-inline: max(0px, calc(var(--wt-menu-row-padding-start) - var(--wt-space-4)));
  }
`;

export function floorMoveTargets(
  question: string,
  targets: readonly TableState[],
  empty: string,
  pick: (table: TableState) => void,
  useTile = true,
) {
  return html`<p class="floor-move-summary" data-sheet-question>${question}</p>
    ${
      targets.length === 0
        ? html`<p class="floor-move-summary" data-sheet-message>${empty}</p>`
        : targets.map((table) => tableTarget(table, undefined, pick, useTile))
    }`;
}

export function floorMoveConfirm(
  question: string,
  label: string,
  busy: boolean,
  submit: () => void,
) {
  return html`<p class="floor-move-summary" data-sheet-question>${question}</p>
    <wt-button variant="primary" ?disabled=${busy} @click=${submit}>${label}</wt-button>`;
}
