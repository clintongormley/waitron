import { css, html, nothing, type TemplateResult } from "lit";
import { html as staticHtml, literal } from "lit/static-html.js";
import type { DataTableColumn } from "./wt-data-table.js";

export interface DataTableTotalsRow {
  label: string;
  cells: Readonly<Record<string, string | number | TemplateResult>>;
}

export const tableReportStyles = css`
  [data-numeric] {
    font-variant-numeric: tabular-nums;
  }

  :host([report]) [data-numeric] {
    white-space: nowrap;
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
    border-top: var(--wt-field-line-width-active) solid var(--wt-color-text);
  }

  tfoot td {
    font-weight: var(--wt-font-weight-bold);
  }
`;

export function renderTableTotals<Row>(
  rows: readonly DataTableTotalsRow[],
  columns: readonly DataTableColumn<Row>[],
  tree = false,
) {
  return html`<tfoot role=${tree ? "rowgroup" : nothing}>
    ${rows.map(
      ({ label, cells }) =>
        html`<tr role=${tree ? "row" : nothing}>
          <th scope="row" role=${tree ? "rowheader" : nothing}>${label}</th>
          ${columns
            .slice(1)
            .map(
              (column) =>
                html`<td
                  role=${tree ? "gridcell" : nothing}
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

export function renderTableCell<Row>(
  column: DataTableColumn<Row>,
  part: string | undefined,
  content: unknown,
  openFromPinnedCell: ((event: Event) => void) | undefined,
  treeSpan?: number,
) {
  const tag = column.rowHeader ? literal`th` : literal`td`;
  return staticHtml`<${tag}
    scope=${column.rowHeader ? "row" : nothing}
    role=${treeSpan === undefined ? nothing : column.rowHeader ? "rowheader" : "gridcell"}
    colspan=${treeSpan === undefined || treeSpan === 1 ? nothing : treeSpan}
    part=${part || nothing}
    data-align=${column.numeric ? "end" : (column.align ?? "start")}
    ?data-numeric=${column.numeric}
    data-pinned=${column.pinned ?? nothing}
    data-actions=${column.key === "actions" ? "" : nothing}
    data-row-activate=${column.activatesRow === false ? "false" : nothing}
    @click=${openFromPinnedCell ?? nothing}
  >
    ${content}
  </${tag}>`;
}
