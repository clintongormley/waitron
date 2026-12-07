import { html, nothing } from "lit";
import type { TableState } from "../api/floor-api.js";
import { tableTarget } from "./table-targets.js";

export function floorMoveTargets(
  question: string,
  targets: readonly TableState[],
  empty: string,
  pick: (table: TableState) => void,
  useTile = true,
) {
  return html`<p data-sheet-question>${question}</p>
    ${
      targets.length === 0
        ? html`<p data-sheet-message>${empty}</p>`
        : targets.map((table) => tableTarget(table, undefined, pick, useTile))
    }`;
}

export function floorMoveConfirm(
  question: string,
  label: string,
  busy: boolean,
  submit: () => void,
  warning?: string,
) {
  return html`<p data-sheet-question>${question}</p>
    ${warning === undefined ? nothing : html`<p data-sheet-message role="alert">${warning}</p>`}
    <wt-button variant="primary" ?disabled=${busy} @click=${submit}>${label}</wt-button>`;
}
