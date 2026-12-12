import { css, html, type TemplateResult } from "lit";
import type { TableState } from "../api/floor-api.js";

export const floorMoveStepStyles = css`
  .floor-move-summary {
    padding-inline: max(0px, calc(var(--wt-menu-row-padding-start) - var(--wt-space-4)));
    margin-block-end: var(--wt-space-2);
  }
`;

export function floorMoveTargets(
  question: string,
  targets: readonly TableState[],
  empty: TemplateResult,
  renderTarget: (table: TableState) => TemplateResult,
) {
  return html`<p class="floor-move-summary" data-sheet-question>${question}</p>
    ${targets.length === 0 ? empty : targets.map(renderTarget)}`;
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
