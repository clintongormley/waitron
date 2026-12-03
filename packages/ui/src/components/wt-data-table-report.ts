import { css, html, nothing } from "lit";
import { html as staticHtml, literal } from "lit/static-html.js";
import type { DataTableColumn } from "./wt-data-table.js";

export interface DataTableTotalsRow {
  label: string;
  cells: Readonly<Record<string, string | number>>;
}

export const tableReportStyles = css`
  [data-numeric] {
    font-variant-numeric: tabular-nums;
  }

  :host([report]) :is(tbody, tfoot) tr {
    height: var(--wt-tap-min);
  }

  :host([report]) :is(tbody, tfoot) :is(td, th) {
    padding-block: var(--wt-space-2);
    vertical-align: middle;
  }

  tbody th[scope="row"],
  tfoot th[scope="row"] {
    color: inherit;
    font-size: inherit;
  }

  tbody th[scope="row"] {
    font-weight: var(--wt-font-weight-normal);
  }

  tbody tr:last-child th[scope="row"],
  tfoot tr:last-child > * {
    border-bottom: 0;
  }

  tfoot tr:first-child > * {
    border-top: 2px solid var(--wt-color-text);
  }

  tfoot td {
    font-weight: var(--wt-font-weight-bold);
  }
`;

export function renderTableTotals<Row>(
  rows: readonly DataTableTotalsRow[],
  columns: readonly DataTableColumn<Row>[],
) {
  return html`<tfoot>
    ${rows.map(
      ({ label, cells }) =>
        html`<tr>
          <th scope="row">${label}</th>
          ${columns
            .slice(1)
            .map(
              (column) =>
                html`<td
                  data-align=${column.numeric ? "end" : (column.align ?? "start")}
                  ?data-numeric=${column.numeric}
                >
                  ${cells[column.key] ?? nothing}
                </td>`,
            )}
        </tr>`,
    )}
  </tfoot>`;
}

export function renderFlatTableCell<Row>(
  column: DataTableColumn<Row>,
  part: string | undefined,
  content: unknown,
  openFromPinnedCell: ((event: Event) => void) | undefined,
) {
  const tag = column.rowHeader ? literal`th` : literal`td`;
  return staticHtml`<${tag}
    scope=${column.rowHeader ? "row" : nothing}
    part=${part || nothing}
    data-align=${column.numeric ? "end" : (column.align ?? "start")}
    ?data-numeric=${column.numeric}
    data-pinned=${column.pinned ?? nothing}
    data-actions=${column.key === "actions" ? "" : nothing}
    data-row-activate=${column.activatesRow === false ? "false" : nothing}
    @click=${openFromPinnedCell ?? nothing}
  >${content}</${tag}>`;
}
