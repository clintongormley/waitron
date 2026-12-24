import { css, html, nothing, type TemplateResult } from "lit";
import type { DataTableColumn } from "./wt-data-table.js";

export interface DataTableTotalsRow {
  label: string | TemplateResult;
  spanEmptyColumns?: boolean;
  cells: Readonly<Record<string, string | number | TemplateResult>>;
}

export const tableReportStyles = css`
  [data-numeric] {
    font-variant-numeric: tabular-nums;
  }

  :host([report]) [data-numeric] {
    text-wrap: nowrap;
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
    ${rows.map(({ label, cells, spanEmptyColumns }) => {
      let span = 1;
      if (spanEmptyColumns) {
        while (span < columns.length && !(columns[span]!.key in cells)) span++;
      }
      return html`<tr role=${tree ? "row" : nothing}>
        <th scope="row" colspan=${span > 1 ? span : nothing} role=${tree ? "rowheader" : nothing}>
          ${label}
        </th>
        ${columns
          .slice(span)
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
      </tr>`;
    })}
  </tfoot>`;
}

export function renderTableCell<Row>(
  column: DataTableColumn<Row>,
  part: string | undefined,
  content: unknown,
  openFromPinnedCell: ((event: Event) => void) | undefined,
  treeSpan?: number,
) {
  const tree = treeSpan !== undefined;
  const span = tree && treeSpan > 1 ? treeSpan : nothing;
  const align = column.numeric ? "end" : (column.align ?? "start");
  const pinned = column.pinned ?? nothing;
  const actions = column.key === "actions" ? "" : nothing;
  const activatesRow = column.activatesRow === false ? "false" : nothing;
  return column.rowHeader
    ? html`<th
        scope="row"
        role=${tree ? "rowheader" : nothing}
        colspan=${span}
        part=${part || nothing}
        data-align=${align}
        ?data-numeric=${column.numeric}
        data-pinned=${pinned}
        data-actions=${actions}
        data-row-activate=${activatesRow}
        @click=${openFromPinnedCell ?? nothing}
      >
        ${content}
      </th>`
    : html`<td
        role=${tree ? "gridcell" : nothing}
        colspan=${span}
        part=${part || nothing}
        data-align=${align}
        ?data-numeric=${column.numeric}
        data-pinned=${pinned}
        data-actions=${actions}
        data-row-activate=${activatesRow}
        @click=${openFromPinnedCell ?? nothing}
      >
        ${content}
      </td>`;
}
