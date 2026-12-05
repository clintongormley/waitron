import { DragEdgeScroll } from "../drag-edge-scroll.js";
import { ChangeObserver } from "../change-observer.js";
import { subscribePageLanguage } from "../page-language.js";
import { searchClearText } from "../i18n/search.js";
import {
  compareSearchRanks,
  createLabelComparator,
  foldForSearch,
  textSearch,
  type SearchRank,
} from "@waitron/shared";
import { LitElement, css, html, nothing } from "lit";
import type { PropertyValues } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { classMap } from "lit/directives/class-map.js";
import { repeat } from "lit/directives/repeat.js";
import { baseStyles, visuallyHiddenStyles } from "../base-styles.js";
import { iconButtonStyles, trackIconTooltip } from "../icon-button.js";
import { holdPageCursor, offsetY, releasePageCursor, scrollAncestors } from "../reorder-table.js";
import { pinnedRowLink, rowActivate, rowActivateButtonStyles } from "../row-activate.js";
import { createDragCopy, dragCopyStyles, dragGapStyles, placeDragCopy } from "./wt-drag-copy.js";
import { registerIcons } from "./wt-icon.js";
import "./wt-combobox.js";
import "./wt-button.js";
import "./wt-dialog.js";
import "./wt-input.js";
import "./wt-help-tooltip.js";
import {
  cellControlStyles,
  forwardCellClick,
  rememberCellPress,
} from "./wt-data-table-cell-controls.js";

import {
  columnGroups,
  headingLabel,
  tableHeadingStyles,
  withHeadingHelp,
} from "./wt-data-table-heading.js";
import {
  TableReadState,
  tableMessage,
  tableMessageStyles,
  type TableReadError,
} from "./wt-data-table-message.js";
import { FilterExpansion, visibleTree } from "./wt-data-table-filter-expansion.js";
import { revealFocusedTableControl } from "./wt-data-table-focus.js";
import { tableFilterStyles } from "./wt-data-table-filter-styles.js";
import { mergeColumnOrder } from "./wt-data-table-column-order.js";
import {
  renderTableCell,
  renderTableTotals,
  tableReportStyles,
  type DataTableTotalsRow,
} from "./wt-data-table-report.js";
import {
  copyChoices,
  filterChoice,
  isFilterChoice,
  persistTableView,
  sameChoices,
  sameValues,
  type FilterChoice,
} from "./wt-data-table-view.js";

registerIcons({
  "table-filter": "M1 2h14v1.5L10 9v5l-4 1.5V9L1 3.5z",
  "table-customise":
    "M1 2h11v1H2v3h9v1H2v3h6v1H1z M5 3h1v7H5z M12 9l.5 1 1-.2.6 1-.7.8.7.8-.6 1-1-.2-.5 1h-1l-.5-1-1 .2-.6-1 .7-.8-.7-.8.6-1 1 .2.5-1z M11.5 11a.5.5 0 1 0 1 0 .5.5 0 0 0-1 0",
  "eye-open": "M1 8c2-3 4-4 7-4s5 1 7 4c-2 3-4 4-7 4S3 11 1 8zm7-2a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
  "eye-closed":
    "M1 2l13 12 1-1L2 1z M2 8c.7-1 1.5-1.8 2.3-2.4l1.1 1.1A2.5 2.5 0 0 0 9.3 10l1.1 1.1c-.8.3-1.6.4-2.4.4-3 0-5-1-6-3.5z M8 4c3 0 5 1 7 4-.4.7-.9 1.3-1.5 1.8l-5.8-5.8z",
});

export interface DataTableColumn<Row> {
  /** The `actions` key is reserved for a pinned row-menu column. */
  key: string;
  label: string;
  group?: string;
  /** Keep the heading label in the accessible name while taking it out of the visual layout. */
  hideHeadingLabel?: boolean;
  cell: (
    row: Row,
    context: { ancestorOnly: boolean; searchRoot?: boolean; filterMatches?: readonly Row[] },
  ) => unknown;
  sortValue?: (row: Row) => string | number | null | undefined;
  /** Read again only when `rows`, `columns` or the column order change. */
  searchValue?: (row: Row) => string;
  filter?: {
    label: string;
    allLabel: string;
    /** A list keeps the row when it holds a chosen option. */
    value: (row: Row) => string | readonly string[];
    options: { value: string; label: string; fixed?: boolean }[];
    /** Retain a configured, chronological or lifecycle sequence in the filter dropdown. */
    preserveOrder?: boolean;
    /** The option the filter starts on, while no choice is made or restored and the column's
     * options include it. Choosing the all option is then remembered as a choice of its own, so on
     * a table with a `viewKey` it outlives a reload. */
    initial?: string;
    /** Present, several options can be chosen at once and a row passes when it matches any of them.
     * `countLabel` is the closed dropdown's text once two or more are chosen. */
    multiple?: { countLabel: (count: number) => string };
  };
  align?: "start" | "end";
  /** Aligns the heading and values to the end and gives digits equal width. */
  numeric?: boolean;
  /** A native row heading for reports without a row click action. */
  rowHeader?: boolean;
  /** Offers the column in the column chooser, shown or hidden until the person chooses. Absent, the
   * column is always shown. A hidden column still filters and is still searched, but does not sort. */
  choosable?: "shown" | "hidden";
  /** On the table's last column, keeps it at the box's trailing edge while the other columns scroll
   * sideways under it. */
  pinned?: "end";
  /** Keep the whole cell outside row activation, including blank space beside its action. */
  activatesRow?: false;
  /** A help-mode badge over the heading's label; `label` is the badge's whole accessible name. */
  help?: { text: string; label: string };
}

type Filter<Row> = NonNullable<DataTableColumn<Row>["filter"]>;

type SortDirection = "ascending" | "descending";

/** Tree indentation and dense row padding share the scroll box's width cutoff, in px. */
const NARROW_TABLE_WIDTH = 440;

/** The row's activator, for a click on a pinned cell's empty space. Only a cell's own child is read,
 * so markup nested in a cell's content is not taken for it. A tree row spanning its unpinned
 * columns can lack one; then the clicked cell stands in. */
function rowOpener(event: Event): HTMLElement {
  const target = event.currentTarget as HTMLElement;
  const row = target.closest("tr");
  return row?.querySelector<HTMLElement>(":scope > :is(td, th) > .row-activate") ?? target;
}

/** A key function for `repeat`, which needs keys unique where `rowKey` may repeat one: rows that
 * share a key are told apart by which occurrence they are. */
function repeatKeys(keys: readonly string[]): (_item: unknown, index: number) => string {
  const seen = new Map<string, number>();
  const unique = keys.map((key) => {
    const occurrence = seen.get(key) ?? 0;
    seen.set(key, occurrence + 1);
    return `${occurrence}:${key}`;
  });
  return (_item, index) => unique[index]!;
}

/** The host width, in px, from which Filters opens its panel beside the rows rather than
 * over the whole screen: the panel is seven `--wt-tap-min` steps wide, so at this width and above
 * the rows beside it stay wider than NARROW_TABLE_WIDTH at the default tokens. */
const SIDE_FILTERS_WIDTH = 768;

interface Searched<Row> {
  inputs: readonly unknown[];
  candidates: readonly Row[];
  filterMatches?: readonly Row[];
  hasFilters?: boolean;
  visible: readonly Row[];
  ranks: ReadonlyMap<Row, SearchRank> | undefined;
  tree?: TreeShown<Row>;
}

type TreeEntry<Row> = { row: Row; key: string; depth: number; hasChildren: boolean };

/** A Customise dialog row with its box where it rests, its transform left out. */
type RestingColumnRow = {
  row: HTMLElement;
  top: number;
  bottom: number;
  left: number;
  right: number;
};

interface TreeShown<Row> {
  entries?: TreeEntry<Row>[];
  shown: { rows: readonly Row[]; ancestorOnly: ReadonlySet<string>; heldOpen: ReadonlySet<string> };
  byKey: ReadonlyMap<string, Row>;
  ranks: ReadonlyMap<Row, SearchRank> | undefined;
}

interface ActiveFilter<Row> {
  value: (row: Row) => string | readonly string[];
  selected: readonly string[];
}

/** Search and Customise share the last line at or below this host width. */
const STACKED_SEARCH_WIDTH = 640;

// Arrow keys belong to a field, a list or a menu that a cell holds; a tree row takes only the rest.
const KEEPS_ARROWS =
  'input:not([type="checkbox"], [type="button"]), textarea, select, [contenteditable]:not([contenteditable="false"]), [role="combobox"], [role="listbox"], [role="menu"], [role="menuitem"], [role="option"], [role="radio"], [role="radiogroup"], [role="slider"], [role="spinbutton"], [role="tablist"], [role="textbox"], [aria-keyshortcuts*="Arrow"]';

@customElement("wt-data-table")
export class WtDataTable<Row = unknown> extends LitElement {
  static override styles = [
    baseStyles,
    tableHeadingStyles,
    tableReportStyles,
    tableFilterStyles,
    rowActivateButtonStyles,
    css`
      .visually-hidden {
        ${visuallyHiddenStyles}
      }
      :host {
        display: flex;
        flex: none;
        flex-direction: column;
        min-width: 0;
        max-block-size: var(--wt-table-max);
      }

      .pagination {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2);
        padding-block: var(--wt-space-3);
      }
      .pagination p {
        margin: 0;
        margin-inline-end: auto;
      }
      .pagination button {
        min-height: var(--wt-tap-min);
        padding: var(--wt-space-2) var(--wt-space-3);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
        font: inherit;
        cursor: pointer;
      }
      .pagination button:disabled {
        cursor: default;
      }
      .pagination button:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }

      .scroll {
        max-width: 100%;
        overflow-x: auto;
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
      }

      .scroll {
        flex: 1 1 auto;
        min-block-size: 0;
      }

      .scroll:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }

      table {
        width: 100%;
        min-width: max-content;
        border-collapse: collapse;
        color: var(--wt-color-text);
        background: var(--wt-color-surface);
      }

      :host([wrap-to-fit]) table {
        min-width: 0;
      }

      table[data-locked-columns] {
        table-layout: fixed;
      }

      table[data-locked-columns] td {
        overflow-wrap: anywhere;
      }

      th,
      td {
        padding: var(--wt-space-3);
        padding-inline: var(--wt-table-cell-padding-inline, var(--wt-space-3));
        border-bottom: 1px solid var(--wt-color-border);
        text-align: start;
        vertical-align: baseline;
      }

      td {
        background-color: var(--wt-table-row-background);
      }

      :host([top-aligned]) td {
        vertical-align: top;
      }

      th {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
      }

      th[data-filtered] {
        box-shadow: inset 0 calc(-1 * var(--wt-field-line-width-active)) 0 var(--wt-color-primary);
      }

      th[data-align="end"],
      td[data-align="end"] {
        text-align: end;
      }

      th[data-actions][data-pinned="end"] {
        text-align: center;
      }

      tbody tr td[data-pinned="end"]:has(wt-row-actions[data-fallback-popover-open]) {
        z-index: 100;
      }

      tbody tr:last-child td {
        border-bottom: 0;
      }

      tbody tr:hover:where(:not([data-repeated-headings])) {
        background: var(--wt-color-surface-raised);
      }

      /* Opaque, so the columns scrolling under it do not show through; above the lifted controls of
         a clickable row, which would otherwise paint over it as they pass. */
      [data-pinned="end"] {
        position: sticky;
        inset-inline-end: 0;
        z-index: 2;
        background: var(--wt-table-row-background, var(--wt-color-surface));
      }

      [data-actions][data-pinned="end"],
      [data-pinned="end"]:last-child {
        width: 0;
      }

      /* A collapsed border is drawn where the cell sits unscrolled, so the edge that must travel with
         it is drawn by the cell itself. It starts above the cell: at 125% or 150% screen scaling a row's
         edge can fall between screen pixels, and the cell's background would leave a lighter one. */
      [data-pinned="end"]::before {
        content: "";
        position: absolute;
        inset-block: calc(var(--wt-space-1) / -2) 0;
        inset-inline-start: 0;
        border-inline-start: 1px solid var(--wt-color-border);
      }

      tbody tr:hover td[data-pinned="end"] {
        background: var(--wt-color-surface-raised);
      }

      tr.clickable td[data-row-activate="false"] {
        position: relative;
        z-index: 1;
        cursor: default;
      }

      th.select,
      td.select {
        width: var(--wt-tap-min);
        text-wrap: nowrap;
        text-align: center;
      }
      table[data-center-controls] td {
        vertical-align: middle;
      }
      table[data-center-controls] .tree-cell {
        align-items: center;
      }
      .row-controls {
        display: contents;
      }
      table[data-center-controls] .row-controls {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--wt-space-2);
      }

      table[data-selectable] .select {
        text-align: start;
      }
      table[data-selectable] .row-controls {
        display: flex;
        align-items: baseline;
        justify-content: flex-start;
        gap: var(--wt-space-2);
      }
      table[data-selectable][data-center-controls] .row-controls {
        align-items: center;
      }

      .select input {
        width: var(--wt-space-4);
        height: var(--wt-space-4);
        cursor: pointer;
        accent-color: var(--wt-color-primary);
      }

      .message {
        margin: 0;
        color: var(--wt-color-text-muted);
      }

      .error {
        color: var(--wt-color-danger);
      }

      .table-toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-3);
        margin-bottom: var(--wt-space-3);
      }

      .filters-clear-all,
      .filters-close {
        min-height: var(--wt-tap-min);
        padding: var(--wt-space-2) var(--wt-space-3);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
        font: inherit;
        cursor: pointer;
      }

      .filters-clear-all:focus-visible,
      .filters-close:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }

      .filters-count {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: var(--wt-space-5);
        min-height: var(--wt-space-5);
        margin-inline-start: var(--wt-space-2);
        padding-inline: var(--wt-space-1);
        border-radius: var(--wt-radius-full);
        background: var(--wt-color-primary);
        color: var(--wt-color-on-primary);
        font-size: var(--wt-font-size-sm);
      }

      .filters-panel {
        position: fixed;
        margin: 0;
        width: min(calc(var(--wt-tap-min) * 8), calc(100dvw - var(--wt-space-4)));
        max-height: calc(100dvh - 2 * var(--wt-space-2));
        overflow-y: auto;
        padding: var(--wt-space-3);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
        box-shadow: var(--wt-shadow-2);
      }

      .filters-panel[data-fullscreen] {
        inset: 0;
        width: 100dvw;
        height: 100dvh;
        max-height: none;
        border-radius: 0;
      }

      .table-body {
        display: flex;
        align-items: stretch;
        flex: 1 1 auto;
        min-block-size: 0;
        gap: var(--wt-space-3);
      }

      .table-body > :is(.scroll, .empty, .table-loading) {
        flex: 1 1 0;
        min-width: 0;
      }

      .filters-panel[data-side] {
        position: static;
        flex: none;
        width: calc(var(--wt-tap-min) * 7);
        max-height: none;
        box-shadow: none;
      }

      .filter-section {
        border-bottom: 1px solid var(--wt-color-border);
        padding-block: var(--wt-space-2);
      }

      .filter-section h3 {
        margin: 0 0 var(--wt-space-2);
        font-size: var(--wt-font-size-md);
      }

      .filters-panel-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-2);
      }

      .filters-panel h2 {
        margin: 0 0 var(--wt-space-2);
        font-size: var(--wt-font-size-md);
      }

      .table-end {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2);
        margin-inline-start: auto;
      }

      .columns-panel {
        display: contents;
      }

      .expand-all {
        min-width: var(--wt-tap-min);
        min-height: var(--wt-tap-min);
        padding: var(--wt-space-2) var(--wt-space-3);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
        font: inherit;
        cursor: pointer;
      }

      .columns-trigger > .icon-tooltip {
        inset-inline: auto 0;
      }

      .columns-list {
        display: flex;
        flex-direction: column;
      }

      .column-move-status {
        ${visuallyHiddenStyles}
        clip-path: inset(50%);
      }

      .column-choice {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        min-height: var(--wt-tap-min);
        padding-inline: var(--wt-space-2);
        cursor: pointer;
      }

      .column-choice[data-fixed],
      .column-choice[data-unchoosable] {
        color: var(--wt-color-text-muted);
        cursor: default;
      }

      .column-choice[data-sliding] {
        transition: transform var(--wt-duration-move) ease-out;
      }

      @media (prefers-reduced-motion: reduce) {
        .column-choice[data-sliding] {
          transition: none;
        }
      }

      .column-choice[data-dragging] {
        position: relative;
        z-index: 1;
      }
      .column-choice[data-dragging] > * {
        opacity: 0;
      }
      .column-choice[data-dragging]::after {
        ${dragGapStyles}
      }
      ${dragCopyStyles}

      [data-reorder],
      .handle-spacer {
        flex: none;
        width: var(--wt-tap-min);
      }

      [data-reorder] {
        min-width: var(--wt-tap-min);
        min-height: var(--wt-tap-min);
        padding: 0;
        border: 0;
        background: transparent;
        color: var(--wt-color-text);
        cursor: var(--reorder-drag-cursor, grab);
        touch-action: none;
      }

      [data-reorder]:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }

      .column-text {
        display: flex;
        flex: 1;
        flex-direction: column;
      }

      .column-note,
      .column-state {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }

      .column-state {
        padding-inline: var(--wt-space-2);
        text-align: end;
      }

      .eye-toggle {
        position: relative;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: var(--wt-tap-min);
        min-height: var(--wt-tap-min);
        cursor: pointer;
      }

      .eye-toggle input {
        position: absolute;
        width: 1px;
        height: 1px;
        opacity: 0;
      }

      .eye-toggle wt-icon {
        color: var(--wt-color-primary);
      }

      .eye-toggle:has(input:disabled) {
        cursor: default;
      }

      .eye-toggle input:disabled + wt-icon {
        color: var(--wt-color-text-muted);
      }

      .expand-all:focus-visible,
      .eye-toggle input:focus-visible + wt-icon {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }

      /* A screen lines its own slots and headings up with this. At phone width the arrow takes a
         cell padding's width less, which a toggle button's tap target reaches back over (below). */
      :host {
        --tree-arrow-width: var(--wt-tap-min);
      }

      :host([narrow]) {
        --tree-arrow-width: calc(
          var(--wt-tap-min) - var(--wt-table-cell-padding-inline, var(--wt-space-3))
        );
      }

      .tree-toggle {
        width: var(--wt-tap-min);
        height: var(--wt-tap-min);
        padding: 0;
        border: 0;
        background: transparent;
        color: inherit;
        font-size: var(--wt-font-size-xl);
        line-height: 1;
        cursor: pointer;
      }

      :host([narrow]) .tree-toggle {
        margin-inline-start: calc(var(--tree-arrow-width) - var(--wt-tap-min));
        padding-inline-start: calc(var(--wt-tap-min) - var(--tree-arrow-width));
      }

      .tree-toggle:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }

      /* A top-level toggle can sit against the scrolling box's edge, which clips an outward ring. */
      :host([narrow]) .tree-toggle:focus-visible {
        outline-offset: calc(-1 * var(--wt-focus-offset));
      }

      tbody tr[tabindex]:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: calc(-1 * var(--wt-focus-offset));
      }

      .tree-spacer {
        display: inline-block;
        width: var(--tree-arrow-width);
      }

      .tree-arrow {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--tree-arrow-width);
        height: var(--wt-tap-min);
        font-size: var(--wt-font-size-xl);
        line-height: 1;
      }

      :is(.tree-arrow, .tree-toggle) > wt-icon {
        color: var(--wt-color-text-muted);
        rotate: -90deg;
        vertical-align: middle;
      }
      tr[aria-expanded="true"] .tree-arrow > wt-icon,
      .tree-toggle[aria-expanded="true"] > wt-icon {
        rotate: 0deg;
      }

      /* The hover and focus rules are more specific than this resting band, so they still win over it. */
      tr.joined td {
        background: var(--wt-color-bg);
      }

      tbody tr.joined:hover td {
        background: var(--wt-color-surface-raised);
      }

      /* The raised surface equals the resting one in the light theme, so a row that opens something
         takes the lifted one, including in pinned and joined cells. */
      tbody tr.clickable:is(:hover, [data-focus-visible]) td {
        background: var(--wt-color-surface-lifted);
        cursor: pointer;
      }

      tbody
        tr:not(.clickable:is(:hover, [data-focus-visible])):has(
          > td[data-selection-cell] > .row-controls > input[part="row-checkbox"]:checked
        )
        td {
        background: var(--wt-color-row-selected);
      }

      .tree-cell {
        display: inline-flex;
        align-items: baseline;
        padding-inline-start: calc(var(--tree-depth, 0) * var(--wt-space-4));
      }

      :host([narrow]) .tree-cell {
        padding-inline-start: calc(min(var(--tree-depth, 0), 4) * var(--wt-space-2));
      }

      @media (forced-colors: active) {
        th[data-filtered]::after {
          border-block-end: var(--wt-field-line-width-active) solid Highlight;
        }

        tr.joined {
          position: relative;
        }

        tr.joined .tree-cell::after {
          content: "";
          position: absolute;
          inset-block: 0;
          inset-inline-start: 0;
          border-inline-start: var(--wt-field-line-width-active) solid CanvasText;
          pointer-events: none;
          z-index: 2;
        }
      }
    `,
    iconButtonStyles,
    cellControlStyles,
    tableMessageStyles,
  ];

  @property({ attribute: false }) rows: readonly Row[] = [];
  @property({ attribute: false }) columns: readonly DataTableColumn<Row>[] = [];
  /** Layout can omit cells while retaining the current column choices, sort and filters. */
  @property({ attribute: false }) layoutHiddenColumns?: readonly string[];
  @property({ attribute: false }) rowKey: (row: Row, index: number) => string = (_row, index) =>
    String(index);
  @property({ attribute: false }) rowParent?: (row: Row) => string | null;
  /** Siblings sort by this number first, smallest first in either sort direction, and by the chosen
   * column only within a group. Not applied to the children of a row `rowKeepsChildOrder` keeps in
   * order. */
  @property({ attribute: false }) rowGroup?: (row: Row) => number;
  /** In tree mode, a branch this returns false for is always open: it draws no toggle, is never seeded
   * closed, and `setExpanded` cannot close it. */
  @property({ attribute: false }) rowCollapsible: (row: Row) => boolean = () => true;
  /** For always-open trees with no arrow column to reserve. The nesting indent still applies. */
  @property({ type: Boolean, attribute: "hide-tree-spacer" }) hideTreeSpacer = false;
  /** In tree mode, a row this returns true for is drawn as part of its parent's row: at its parent's
   * indent rather than a level deeper, on the `--wt-color-bg` band, so a run of them reads as one
   * group under that row. Its `aria-level` still puts it a level down. */
  @property({ attribute: false }) rowJoinsParent: (row: Row) => boolean = () => false;
  /** In tree mode, the children of a row this returns true for are drawn in the order `rows` lists
   * them, ignoring `rowGroup` and the sort column, in either direction; their own children still
   * sort. */
  @property({ attribute: false }) rowKeepsChildOrder: (row: Row) => boolean = () => false;
  /** When set, each row becomes activatable, unless `rowActivation` says otherwise: a
   * stretched, focusable button covers the row and calls this on click; it is drawn
   * in the first shown column that does not set `activatesRow: false`, and none when every column
   * sets it; drawn in the pinned column, it covers that cell only. Per-row controls (the selection
   * checkbox, the Edit/Delete menu) sit above the activator, so they are never swallowed. Its
   * second argument is the row's activator, whether the activator or a pinned cell's empty space
   * was clicked, for a dialog the call opens to return focus to. */
  @property({ attribute: false }) rowClick?: (row: Row, opener: HTMLElement) => void;
  /** The address of a clickable flat row. A null address keeps its button. */
  @property({ attribute: false }) rowHref?: (row: Row) => string | null;
  /** Set false when a flat row link needs to suppress native mouse dragging. */
  @property({ attribute: false }) rowLinkDraggable?: boolean;
  @property({ attribute: false }) rowClickLabel: (row: Row) => string = () => "Open row";
  /** What a row's activator does: "click" calls `rowClick`, "none" draws no activator and leaves the
   * row to its own controls, and "toggle" opens and closes a tree row that can collapse and acts as
   * "none" on any other row, every row of a flat table included. Unset, every row clicks. */
  @property({ attribute: false }) rowActivation?: (row: Row) => "toggle" | "click" | "none";
  @property({ type: Boolean }) loading = false;
  @property() loadingMessage = "Loading";
  @property() emptyMessage = "No results";
  @property() errorMessage = "";
  @property({ attribute: false }) readError?: TableReadError;
  readonly #readState = new TableReadState(this);
  @property() collapseLabel = "Collapse";
  @property() expandLabel = "Expand";
  /** Names each row's tree toggle, in place of `collapseLabel` and `expandLabel`, so a toggle can
   * say which branch it opens. */
  @property({ attribute: false }) rowToggleLabel?: (row: Row, expanded: boolean) => string;
  /** Extra part names for a row's tree toggle button, after `tree-toggle`, so a screen can style
   * one kind of row's toggle apart from another's. */
  @property({ attribute: false }) rowToggleParts?: (row: Row) => string;
  /** Part names for every cell of a row, so a screen can style one kind of row's cells, a group
   * heading row's band for one. */
  @property({ attribute: false }) rowCellParts?: (row: Row) => string;
  /** Follow each matching tree row with static column headings in place of the top header. */
  @property({ attribute: false }) rowRepeatsHeadings?: (row: Row) => boolean;
  /** Tree rows with only a heading and pinned controls can use the empty columns for their heading. */
  @property({ attribute: false }) rowSpansUnpinnedColumns?: (
    row: Row,
    columns: readonly DataTableColumn<Row>[],
  ) => boolean;
  @property({ type: Boolean }) initiallyCollapsed = false;
  @property({ type: Boolean }) collapseDescendants = false;
  @property({ attribute: false }) rowInitiallyExpanded: (row: Row) => boolean = () => false;
  @property({ attribute: "aria-label" }) override ariaLabel = "";
  /** Adds row and header checkboxes. The caller updates `selected` on `wt-selection-change`. */
  @property({ type: Boolean }) selectable = false;
  @property({ attribute: false }) rowSelectable: (row: Row) => boolean = () => true;
  /** Limits the tree header to matching rows that pass this check, independently of row boxes. */
  @property({ attribute: false }) rowSelectAll?: (row: Row, filtered: boolean) => boolean;
  /** Domain eligibility for retained ticks; rowSelectable still controls visible checkboxes. */
  @property({ attribute: false }) rowSelectionAllowed?: (row: Row) => boolean;
  /** Copies may share a selection identity while retaining their own row paths. */
  @property({ attribute: false }) rowSelectionKey?: (row: Row) => string;
  @property({ attribute: false }) selected: readonly string[] = [];
  @property({ attribute: false }) selectionLabel: (row: Row) => string = () => "Select row";
  @property() selectAllLabel = "Select all";
  @property({ attribute: false }) rowControls?: (row: Row) => unknown;
  @property() rowControlsLabel = "Row controls";
  @property() rowControlsAlign: "baseline" | "center" = "baseline";

  @property() sortKey: string | null = null;
  @property() sortDirection: SortDirection = "ascending";
  @property({ attribute: false }) serverPaging?: { page: number; pageSize: number; total: number };
  @property({ attribute: false }) pageRangeLabel = (
    from: number,
    to: number,
    total: number,
  ): string => `${from.toLocaleString()}–${to.toLocaleString()} of ${total.toLocaleString()}`;
  @property() previousPageLabel = "Previous page";
  @property() nextPageLabel = "Next page";
  @property({ type: Number }) externalFilterCount = 0;
  #serverQuery = "";
  #filterBackwards = false;
  readonly #containFilterFocus = (event: Event): void => {
    if (
      !this.#usesSlottedFilterFocus() ||
      !this.filtersOpen ||
      this.sideFilters ||
      event.composedPath().includes(this.filtersPanel)
    )
      return;
    const stops = this.#filterStops(this.filtersPanel);
    (this.#filterBackwards ? stops.at(-1) : stops[0])?.focus();
  };
  @property({ type: Boolean }) searchable = false;
  @property() searchLabel = "Search";
  /** Placeholder text for the search box; empty means it repeats `searchLabel`. */
  @property() searchPlaceholder = "";
  @property() noMatchesMessage = "Nothing matches your search or filters.";
  /** The placeholder of a column filter's search box, which a filter shows above seven rows, its all row included. */
  @property() filterSearchPlaceholder = "Search";
  /** What a column filter's open list says when its search matches no option. */
  @property() filterNoResultsLabel = "No results";
  @property() filtersLabel = "Filters";
  @property({ type: Boolean, attribute: "keep-toolbar-when-empty" }) keepToolbarWhenEmpty = false;
  @property() filteredColumnLabel = "Filtered";
  @property() filtersClearAllLabel = "Clear all";
  @property() filtersCloseLabel = "Close filters";
  @property() customiseColumnsLabel = "Customise columns";
  @property() customiseLabel = "Customise";
  @property() restoreColumnsLabel = "Restore defaults";
  @property() doneLabel = "Done";
  @property() moveColumnLabel = "Move";
  @property() showColumnLabel = "Show";
  @property() hideColumnLabel = "Hide";
  @property() columnPositionLabel = "{position} of {total}";
  /** Stands in the Customise dialog where a column that cannot be hidden would have its eye. */
  @property() alwaysShownColumnLabel = "Always shown";
  /** Under the one shown column the person could otherwise hide, saying why its eye is refused. */
  @property() lastShownColumnLabel = "Keep at least one shown";
  /** The tab remembers sort and filter choices, and local storage remembers column visibility and
   * order under this key. Search text is never persisted. */
  @property() viewKey?: string;
  /** Narrows rows as a typed search would, for a table whose search box its consumer draws; ignored
   * while `searchable` draws the table's own. */
  @property() searchTerm = "";
  /** In tree mode, the toolbar's button that opens every branch; it reads `collapseAllLabel` while
   * every branch is open. Empty draws no button. */
  @property() expandAllLabel = "";
  @property() collapseAllLabel = "";
  /** The branches Expand all and Collapse all open, close and count as open; unset, every branch. */
  @property({ attribute: false }) expandAllIncludes?: (row: Row) => boolean;
  /** With `initiallyCollapsed` and a `viewKey`, the browser's local storage keeps the branches a
   * person opens, under `${viewKey}:expanded`, and opens them on the next visit. */
  @property({ type: Boolean }) rememberExpanded = false;
  /** In a tree, while a search is typed, holds open every row above a match, and keeps what passes
   * the filters under a match reachable. Off, only a row kept solely to place a match is held open. */
  @property({ type: Boolean }) searchOpensPath = false;

  @property({ type: Boolean }) flatTreeSearch = false;

  /** Narrows the candidates used by a tree with `flatTreeSearch`. */
  @property({ attribute: false }) filterCandidates?: (
    rows: readonly Row[],
    hasFilters: boolean,
  ) => readonly Row[];

  /** For trees with collapseDescendants, temporarily opens these branches during column filtering. */
  @property({ attribute: false }) filterOpensBranch?: (row: Row) => boolean;
  #filterExpansion = new FilterExpansion();
  #filteringTree(): boolean {
    return (
      this.collapseDescendants &&
      this.rowParent !== undefined &&
      this.filterOpensBranch !== undefined &&
      this.#searched().hasFilters === true
    );
  }

  @state() private searchExpanded = new Set<string>();
  #searchExpansionQuery = "";
  /** Starts every body cell's content at the cell's top rather than lining cells up by their
   * first line's baseline. */
  @property({ type: Boolean, reflect: true, attribute: "top-aligned" }) topAligned = false;
  /** Lets headings and cell text wrap at spaces so the columns fit the box, which then scrolls
   * sideways only when they cannot. Off, nothing wraps to make room: the box scrolls instead. */
  @property({ type: Boolean, reflect: true, attribute: "wrap-to-fit" }) wrapToFit = false;
  /** Reduce body padding while letting controls and wrapping text set the row's height. */
  @property({ type: Boolean, reflect: true, attribute: "dense-rows" }) denseRows = false;
  @property({ type: Boolean, reflect: true }) report = false;
  /** Totals for flat tables without selection or row controls. The first column holds the label. */
  @property({ attribute: false }) totalsRows: readonly DataTableTotalsRow[] = [];
  @state() private sideFilters = false;
  @state() private searchText = "";
  /** Every filter choice, chosen or restored, keyed by column key: a string for a single-choice
   * filter, a list for a multi-select one. An absent key means the column's `initial` option, or
   * "all" when it has none, and "" or [] is "all" chosen over an `initial` one. A choice filters
   * rows only while its column offers it (see #activeValues), and #judgeFilters removes what its
   * column's options no longer include. */
  @state() private filterSelections: Record<string, FilterChoice> = {};
  readonly #temporaryFilters = new Map<string, FilterChoice | undefined>();
  /** A filter must not let disappearing or returning rows resize the headings. */
  private filterColumnWidths: number[] | null = null;
  private filterHostWidth: number | null = null;
  #resizeFrame: number | null = null;
  @state() private filtersOpen = false;
  @query(".filters-trigger") private filtersTrigger!: HTMLButtonElement;
  @query(".filters-panel") private filtersPanel!: HTMLElement;
  @state() private collapsed = new Set<string>();
  /** Each column's shown state, chosen or restored; it applies only while its column is choosable. */
  @state() private columnChoices: Record<string, boolean> = {};
  @state() private columnOrder: string[] = [];
  @state() private columnMoveAnnouncement = "";
  @state() private chooserOpen = false;
  @query(".columns-trigger") private chooserTrigger!: HTMLButtonElement;
  @query(".columns-panel") private chooserPanel!: HTMLElement;
  readonly #edgeScroll = new DragEdgeScroll();
  #columnPoint = { x: 0, y: 0 };
  #columnDrag: {
    key: string;
    pointerId: number;
    startY: number;
    label: string;
    copy: HTMLElement | null;
    /** The movable columns' keys when the drag began, as JSON. */
    movable: string;
  } | null = null;
  #columnScrollTargets: EventTarget[] = [];
  private readonly seededBranches = new Set<string>();
  #restored = false;
  /** A CSS condition cannot read a token, so the width is compared here and the host carries the
   * answer as `narrow`. Setting it inside the callback would let rules keyed on `narrow` resize
   * the box this observer watches, which Chromium reports as a ResizeObserver loop. A hidden box's
   * 0 is no width to lay out for. It reads the same width as `measureWidth()`: the entry's
   * fractional `contentRect` (440.25) can fall on the other side of the line from the whole-pixel
   * `clientWidth` (440), which would undo the first frame's layout a frame later. */
  readonly #scrollObserver = new ResizeObserver((entries) => {
    const width = (entries.at(-1)!.target as HTMLElement).clientWidth;
    if (width === 0) return;
    this.#scrollWidth = width;
    if (this.#narrowFrame !== null) return;
    this.#narrowFrame = requestAnimationFrame(() => {
      this.#narrowFrame = null;
      this.toggleAttribute("narrow", this.#scrollWidth <= NARROW_TABLE_WIDTH);
    });
  });
  #scrollWidth = 0;
  #narrowFrame: number | null = null;
  /** Watched while column widths are held, a column has a filter or the table is searchable. Its
   * effects wait a frame: run inside the callback, they make Chromium report "ResizeObserver loop
   * completed with undelivered notifications". */
  readonly #hostObserver = new ResizeObserver(([entry]) => {
    this.#hostWidth = entry!.borderBoxSize[0]!.inlineSize;
    if (
      this.filterColumnWidths &&
      this.filterHostWidth !== null &&
      Math.abs(entry!.contentRect.width - this.filterHostWidth) > 0.5
    ) {
      this.#releaseColumnWidths();
      this.#widthsReleased = true;
    }
    if (this.#resizeFrame !== null) return;
    this.#resizeFrame = requestAnimationFrame(() => {
      this.#resizeFrame = null;
      if (!this.isConnected) return;
      this.sideFilters = this.#hostWidth >= SIDE_FILTERS_WIDTH;
      // A hidden table measures 0 wide and is not stacked, so it is not drawn stacked for a frame
      // when shown in a wide window.
      this.toggleAttribute(
        "stacked-search",
        this.#hasToolbarSearch() && this.#hostWidth > 0 && this.#hostWidth <= STACKED_SEARCH_WIDTH,
      );
      if (this.#widthsReleased) this.requestUpdate();
      this.#widthsReleased = false;
    });
  });
  #hostWidth = 0;
  #widthsReleased = false;
  #observedScroll: HTMLElement | null = null;
  /** Keeps a revealed or focused row clear of the headings held over the top of the box. */
  readonly #headObserver = new ResizeObserver(() => this.#padScroll());
  #observedHead: Element | null = null;
  #remembered: Set<string> | null = null;

  #rememberedOpen(): Set<string> {
    if (this.#remembered) return this.#remembered;
    let parsed: unknown = [];
    if (this.rememberExpanded && this.viewKey) {
      try {
        parsed = JSON.parse(localStorage.getItem(`${this.viewKey}:expanded`) ?? "[]");
      } catch {
        // Blocked or malformed storage reads as nothing remembered.
      }
    }
    this.#remembered = new Set(
      Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === "string") : [],
    );
    return this.#remembered;
  }

  #deliberatelyClosed: Set<string> | null = null;

  #closedChoices(): Set<string> {
    if (this.#deliberatelyClosed) return this.#deliberatelyClosed;
    let parsed: unknown = [];
    if (this.collapseDescendants && this.rememberExpanded && this.viewKey) {
      try {
        parsed = JSON.parse(localStorage.getItem(`${this.viewKey}:collapsed`) ?? "[]");
      } catch {
        // A saved closure is optional when storage is unavailable.
      }
    }
    this.#deliberatelyClosed = new Set(
      Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === "string") : [],
    );
    return this.#deliberatelyClosed;
  }

  /** Indent and density respond to the scrolling box's own width. */
  #observeScroll(): void {
    const scroll =
      this.rowParent || this.denseRows
        ? this.renderRoot.querySelector<HTMLElement>(".scroll")
        : null;
    if (!scroll) {
      this.#cancelNarrowFrame();
      this.removeAttribute("narrow");
    }
    if (!this.isConnected || scroll === this.#observedScroll) return;
    if (this.#observedScroll) this.#scrollObserver.unobserve(this.#observedScroll);
    this.#observedScroll = scroll;
    if (scroll) {
      this.measureWidth();
      this.#scrollObserver.observe(scroll);
    }
  }

  /** Takes the phone layout or not from the scrolling box's width now. A screen that shows a table
   * it drew hidden calls this before the next frame, or the layout follows a frame later. */
  measureWidth(): void {
    // The same whole-pixel width the observer reads; `.scroll` has no padding.
    const width = this.#observedScroll?.clientWidth ?? 0;
    if (width === 0) return;
    this.#scrollWidth = width;
    this.toggleAttribute("narrow", width <= NARROW_TABLE_WIDTH);
  }

  #cancelNarrowFrame(): void {
    if (this.#narrowFrame !== null) cancelAnimationFrame(this.#narrowFrame);
    this.#narrowFrame = null;
  }

  #padScroll(): void {
    const scroll = this.renderRoot.querySelector<HTMLElement>(".scroll");
    const head = this.renderRoot.querySelector("thead");
    if (scroll)
      scroll.style.scrollPaddingBlockStart = head ? `${head.getBoundingClientRect().height}px` : "";
  }

  #observeHead(): void {
    const head = this.renderRoot.querySelector("thead");
    if (head === this.#observedHead) return;
    this.#headObserver.disconnect();
    if (head) this.#headObserver.observe(head);
    this.#observedHead = head;
    this.#padScroll();
  }

  #hasSlottedFilters(): boolean {
    return this.querySelector(':scope > [slot="filters-start"]') !== null;
  }

  #usesSlottedFilterFocus(): boolean {
    return (
      this.serverPaging !== undefined ||
      (this.#hasSlottedFilters() && !this.columns.some((column) => column.filter))
    );
  }

  #hasFilters(): boolean {
    return (
      this.columns.some((column) => column.filter) ||
      this.#hasSlottedFilters() ||
      (this.serverPaging !== undefined && this.externalFilterCount > 0)
    );
  }

  #hasToolbarSearch(): boolean {
    if (this.searchable) return true;
    const slot = this.renderRoot.querySelector<HTMLSlotElement>('slot[name="toolbar-search"]');
    return slot
      ? slot.assignedElements({ flatten: true }).length > 0
      : this.querySelector(':scope > [slot="toolbar-search"]') !== null;
  }

  #watchesHost(): boolean {
    return this.#hasFilters() || this.#hasToolbarSearch();
  }

  #observeHost(): void {
    const search = this.#hasToolbarSearch();
    // Until the observer reports, measure the untransformed width it will report, to the whole pixel.
    const width =
      search && !this.#hostWidth && this.hasUpdated ? this.offsetWidth : this.#hostWidth;
    this.toggleAttribute("stacked-search", search && width > 0 && width <= STACKED_SEARCH_WIDTH);
    if (this.#watchesHost() || this.filterColumnWidths) this.#hostObserver.observe(this);
    else this.#hostObserver.disconnect();
  }

  /** Below the side width the panel is a full-screen popover, shown once it is rendered as one. */
  #placeFilters(): void {
    const panel = this.filtersPanel;
    if (!panel || !this.isConnected) return;
    panel.toggleAttribute("data-fullscreen", !this.sideFilters);
    if (this.filtersOpen && !this.sideFilters && !panel.matches(":popover-open"))
      panel.showPopover();
  }

  // The composed path reaches a shared control's native button; CSS :has() stops at its shadow.
  readonly #paintRowFocus = (event: Event): void => {
    const path = event.composedPath();
    const row = path.find(
      (node): node is HTMLElement =>
        node instanceof HTMLElement && node.matches("tbody tr.clickable"),
    );
    const control = path[0];
    const visible = control instanceof Element && control.matches(":focus-visible");
    row?.toggleAttribute("data-focus-visible", event.type !== "focusout" && visible);
    if (event.type === "focusin" && visible)
      revealFocusedTableControl(control, path, this.renderRoot);
  };

  readonly #treeKey = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return;
    if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
    const path = event.composedPath();
    const at = path.findIndex(
      (node) => node instanceof HTMLTableRowElement && node.getRootNode() === this.renderRoot,
    );
    const row = path[at] as HTMLTableRowElement;
    // A table nested in a cell keeps the arrow keys pressed anywhere inside it, not only in its rows.
    const inner = path.slice(0, at);
    if (inner.some((node) => node instanceof WtDataTable)) return;
    if (inner.some((node) => node instanceof Element && node.matches(KEEPS_ARROWS))) return;
    const open = row.getAttribute("aria-expanded");
    const level = Number(row.getAttribute("aria-level"));
    const toggle = row.querySelector<HTMLButtonElement>(
      ".tree-toggle, .row-activate[aria-expanded]",
    );
    const adjacent = (
      from: Element,
      direction: "nextElementSibling" | "previousElementSibling",
    ) => {
      const sibling = from[direction];
      return sibling?.hasAttribute("data-repeated-headings") ? sibling[direction] : sibling;
    };
    let target: Element | null = null;
    if (event.key === "ArrowDown") target = adjacent(row, "nextElementSibling");
    else if (event.key === "ArrowUp") target = adjacent(row, "previousElementSibling");
    else if (toggle && open === (event.key === "ArrowRight" ? "false" : "true")) toggle.click();
    else if (event.key === "ArrowRight")
      target = open === "true" ? adjacent(row, "nextElementSibling") : null;
    else {
      target = adjacent(row, "previousElementSibling");
      while (target && Number(target.getAttribute("aria-level")) >= level)
        target = adjacent(target, "previousElementSibling");
    }
    event.preventDefault();
    if (!(target instanceof HTMLTableRowElement)) return;
    const control = target.querySelector<HTMLElement>(".row-activate, .tree-toggle");
    if (control) control.focus();
    else {
      target.tabIndex = -1;
      target.focus();
    }
  };

  override connectedCallback(): void {
    super.connectedCallback();
    document.addEventListener("focusin", this.#containFilterFocus);
    this.renderRoot.addEventListener("focusin", this.#containFilterFocus);
    for (const name of ["focusin", "focusout", "keydown"])
      this.renderRoot.addEventListener(name, this.#paintRowFocus);
    this.#observeHost();
    if (this.hasUpdated) {
      this.#observeScroll();
      this.#observeHead();
    }
  }

  constructor() {
    super();
    new ChangeObserver(this, subscribePageLanguage);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    document.removeEventListener("focusin", this.#containFilterFocus);
    this.renderRoot.removeEventListener("focusin", this.#containFilterFocus);
    for (const name of ["focusin", "focusout", "keydown"])
      this.renderRoot.removeEventListener(name, this.#paintRowFocus);
    this.#endColumnDrag();
    // Removal hides an open popover without firing beforetoggle, so `placed` never records the close.
    if (!this.sideFilters) this.filtersOpen = false;
    this.#hostObserver.disconnect();
    if (this.#resizeFrame !== null) cancelAnimationFrame(this.#resizeFrame);
    this.#resizeFrame = null;
    this.#scrollObserver.disconnect();
    this.#cancelNarrowFrame();
    this.#observedScroll = null;
    this.#headObserver.disconnect();
    this.#observedHead = null;
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed);
    this.#refocusActivator();
    this.#observeScroll();
    this.#observeHead();
    if (changed.has("columns") || changed.has("searchable")) this.#observeHost();
    if (changed.has("filtersOpen") || changed.has("sideFilters") || changed.has("columns"))
      this.#placeFilters();
    this.#reportServerQuery();
  }

  #reportServerQuery(): void {
    if (!this.isConnected) return;
    if (this.serverPaging === undefined) {
      this.#serverQuery = "";
      return;
    }
    if (this.columns.length === 0) return;
    const detail = {
      search: this.searchable ? this.searchText : this.searchTerm,
      sortKey: this.#sortColumn(this.#shownColumns())?.key ?? "",
      sortDirection: this.sortDirection,
      filters: Object.fromEntries(
        this.columns.flatMap((column) => {
          const values = this.#activeValues(column);
          return values.length === 0
            ? []
            : [[column.key, column.filter?.multiple ? [...values] : values[0]]];
        }),
      ),
    };
    const next = JSON.stringify(detail);
    if (next === this.#serverQuery) return;
    this.#serverQuery = next;
    this.dispatchEvent(
      new CustomEvent("wt-query-change", { detail, bubbles: true, composed: true }),
    );
  }

  // A render can move a row's activator to another cell, which drops the focus it held.
  #focusedActivatorRow: string | undefined;

  #refocusActivator(): void {
    const key = this.#focusedActivatorRow;
    if (key === undefined) return;
    const activator = this.renderRoot.querySelector<HTMLButtonElement>(
      `tr[data-row-key="${CSS.escape(key)}"] .row-activate`,
    );
    if (activator !== this.shadowRoot!.activeElement) activator?.focus();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    this.#focusedActivatorRow = this.shadowRoot?.activeElement?.matches(".row-activate")
      ? this.shadowRoot.activeElement.closest<HTMLElement>("tr")!.dataset.rowKey
      : undefined;
    this.#searchMemo = undefined;
    const query = this.#flatSearching()
      ? this.searchable
        ? this.searchText
        : this.searchTerm
      : "";
    if (query !== this.#searchExpansionQuery) {
      this.#searchExpansionQuery = query;
      this.searchExpanded = new Set();
    } else if (changed.has("rows")) {
      const keys = this.#rowsByKey();
      this.searchExpanded = new Set([...this.searchExpanded].filter((key) => keys.has(key)));
    }
    if (
      changed.has("rows") ||
      changed.has("columns") ||
      changed.has("selectable") ||
      changed.has("layoutHiddenColumns")
    )
      this.#releaseColumnWidths();
    if (
      !this.#hasFilters() ||
      (this.serverPaging === undefined &&
        ((this.rows.length === 0 && !this.keepToolbarWhenEmpty && !this.#hasSlottedFilters()) ||
          this.loading ||
          this.errorMessage !== ""))
    )
      this.filtersOpen = false;
    else if (
      this.filtersOpen &&
      this.serverPaging === undefined &&
      changed.has("readError") &&
      !changed.get("readError") &&
      this.readError
    ) {
      if (this.filtersPanel.matches(":focus-within")) this.#closeFilters();
      else this.#hideFilters();
    }
    if (!this.#offersChooser()) this.chooserOpen = false;
    if (
      this.#columnDrag &&
      changed.has("columns") &&
      (!this.chooserOpen || JSON.stringify(this.#movableKeys()) !== this.#columnDrag.movable)
    )
      this.#endColumnDrag();
    if (
      changed.has("viewKey") ||
      changed.has("rememberExpanded") ||
      changed.has("collapseDescendants")
    ) {
      this.#remembered = null;
      this.#deliberatelyClosed = null;
    }
    if (
      this.initiallyCollapsed &&
      this.rowParent &&
      (changed.has("rows") || changed.has("rowParent") || changed.has("initiallyCollapsed"))
    ) {
      const byKey = this.#rowsByKey();
      const next = new Set(this.collapsed);
      let seeded = false;
      for (const row of this.rows) {
        const parent = this.rowParent(row);
        if (parent === null || !byKey.has(parent) || this.seededBranches.has(parent)) continue;
        this.seededBranches.add(parent);
        if (!this.rowCollapsible(byKey.get(parent)!)) continue;
        if (this.collapseDescendants && this.#closedChoices().has(parent)) {
          next.add(parent);
          seeded = true;
          continue;
        }
        if (this.#rememberedOpen().has(parent) || this.rowInitiallyExpanded(byKey.get(parent)!))
          continue;
        next.add(parent);
        seeded = true;
      }
      if (seeded) this.collapsed = next;
    }
    if (changed.has("viewKey")) {
      for (const key of this.#temporaryFilters.keys()) this.restoreFilter(key);
      this.#restored = false;
    }
    if (changed.has("viewKey") || changed.has("columns")) {
      this.#restoreView();
      if (this.#judgeFilters()) this.#persistView();
    }
    this.#filterExpansion.reset(this.#filteringTree() ? this.filterSelections : undefined);
  }

  /** Reads the stored view once there are columns to check it against. A stored sort is adopted
   * only if a current column can sort by it, and its direction only together with that column.
   * Stored filter strings and lists of strings join filterSelections, to be judged like any other
   * choice. */
  #restoreView(): void {
    if (!this.viewKey || this.columns.length === 0) return;
    if (!this.#restored) {
      this.#restored = true;
      this.#restoreColumns(this.viewKey);
      let raw: string | null;
      try {
        raw = sessionStorage.getItem(this.viewKey);
      } catch {
        return; // storage blocked; defaults stand
      }
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw) as {
          sortKey?: unknown;
          sortDirection?: unknown;
          filters?: unknown;
        };
        if (
          typeof parsed.sortKey === "string" &&
          this.columns.some((c) => c.key === parsed.sortKey && c.sortValue !== undefined)
        ) {
          this.sortKey = parsed.sortKey;
          if (parsed.sortDirection === "ascending" || parsed.sortDirection === "descending")
            this.sortDirection = parsed.sortDirection;
        }
        if (parsed.filters && typeof parsed.filters === "object") {
          const stored = Object.entries(parsed.filters as Record<string, unknown>).filter(
            (entry): entry is [string, FilterChoice] => isFilterChoice(entry[1]),
          );
          this.filterSelections = { ...this.filterSelections, ...Object.fromEntries(stored) };
        }
      } catch {
        // A malformed store is ignored, exactly like a first visit.
      }
    }
  }

  /** Replaces the column choices with the ones stored under this key; anything unreadable is a
   * first visit. */
  #restoreColumns(viewKey: string): void {
    this.#releaseColumnWidths();
    let parsed: unknown;
    try {
      parsed = JSON.parse(localStorage.getItem(`${viewKey}:columns`) ?? "null");
    } catch {
      // Blocked or malformed storage reads as nothing stored.
    }
    // Object() makes an object of nothing read, null, a number, a string or a boolean, and none of
    // those has an own entry that is a boolean.
    const entries = Array.isArray(parsed) ? [] : Object.entries(Object(parsed) as object);
    this.columnChoices = Object.fromEntries(
      entries.filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean"),
    );
    try {
      const order: unknown = JSON.parse(localStorage.getItem(`${viewKey}:column-order`) ?? "null");
      this.columnOrder = Array.isArray(order)
        ? order.filter((key): key is string => typeof key === "string")
        : [];
    } catch {
      this.columnOrder = [];
    }
  }

  #orderedColumns(): DataTableColumn<Row>[] {
    const [first, ...rest] = this.columns;
    if (!first) return [];
    const movable = rest.filter((column) => column.pinned !== "end");
    const pinned = rest.filter((column) => column.pinned === "end");
    const byKey = new Map(movable.map((column) => [column.key, column]));
    const ordered = [...new Set(this.columnOrder)].filter((key) => byKey.has(key));
    for (const column of movable) {
      if (ordered.includes(column.key)) continue;
      const before = movable
        .slice(0, movable.indexOf(column))
        .reverse()
        .find((item) => ordered.includes(item.key));
      if (before) ordered.splice(ordered.indexOf(before.key) + 1, 0, column.key);
      else {
        const after = movable
          .slice(movable.indexOf(column) + 1)
          .filter((item) => ordered.includes(item.key))
          .sort((a, b) => ordered.indexOf(a.key) - ordered.indexOf(b.key))[0];
        if (after) ordered.splice(ordered.indexOf(after.key), 0, column.key);
        else ordered.push(column.key);
      }
    }
    return [first, ...ordered.map((key) => byKey.get(key)!), ...pinned];
  }

  isColumnShown(key: string): boolean {
    return (
      !this.layoutHiddenColumns?.includes(key) &&
      this.#shownColumns().some((column) => column.key === key)
    );
  }

  /** The person's visible columns, in their order; the first column stays selected. */
  #shownColumns(): DataTableColumn<Row>[] {
    const ordered = this.#orderedColumns();
    const shown = ordered.filter(
      (column, index) =>
        index === 0 ||
        column.pinned === "end" ||
        column.choosable === undefined ||
        (this.columnChoices[column.key] ?? column.choosable === "shown"),
    );
    if (shown.some((column) => column !== ordered[0] && column.pinned !== "end")) return shown;
    const firstMovable = ordered.find((column, index) => index > 0 && column.pinned !== "end");
    return firstMovable
      ? ordered.filter((column) => shown.includes(column) || column === firstMovable)
      : shown;
  }

  #movableColumns(): DataTableColumn<Row>[] {
    return this.#orderedColumns().filter((column, index) => index > 0 && column.pinned !== "end");
  }

  #movableKeys(): string[] {
    return this.#movableColumns().map((column) => column.key);
  }

  #moveColumn(key: string, delta: number): void {
    const focusedHandle = [
      ...this.renderRoot.querySelectorAll<HTMLButtonElement>("[data-reorder]"),
    ].find((handle) => handle.dataset.reorder === key && handle === this.shadowRoot?.activeElement);
    const movable = this.#movableColumns();
    const from = movable.findIndex((column) => column.key === key);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= movable.length) return;
    this.#releaseColumnWidths();
    const [moving] = movable.splice(from, 1);
    movable.splice(to, 0, moving!);
    const keys = movable.map((column) => column.key);
    this.columnOrder = mergeColumnOrder(this.columnOrder, keys);
    if (focusedHandle) void this.updateComplete.then(() => focusedHandle.focus());
    this.columnMoveAnnouncement = `${moving!.label}, ${this.columnPositionLabel.replace("{position}", String(to + 2)).replace("{total}", String(this.columns.length))}`;
    if (this.viewKey) {
      try {
        localStorage.setItem(`${this.viewKey}:column-order`, JSON.stringify(this.columnOrder));
      } catch {
        // The table can be reordered without storage.
      }
    }
    this.dispatchEvent(
      new CustomEvent("wt-columns-change", {
        detail: { shown: this.#shownColumns().map((column) => column.key) },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #startColumnDrag(event: PointerEvent, key: string, label: string): void {
    if (event.button !== 0 || (event.pointerType === "mouse" && event.ctrlKey) || this.#columnDrag)
      return;
    const row = (event.currentTarget as HTMLElement).closest<HTMLElement>("[data-column-row]")!;
    this.#columnDrag = {
      key,
      pointerId: event.pointerId,
      startY: event.clientY,
      label,
      copy: null,
      movable: JSON.stringify(this.#movableKeys()),
    };
    this.#columnScrollTargets = scrollAncestors(row);
    for (const target of this.#columnScrollTargets)
      target.addEventListener("scroll", this.#scrollColumnDrag, { passive: true });
    document.addEventListener("pointermove", this.#moveColumnDrag);
    document.addEventListener("pointerup", this.#dropColumnDrag);
    document.addEventListener("pointercancel", this.#cancelColumnDrag);
    document.addEventListener("keydown", this.#columnDragKey, true);
  }

  readonly #moveColumnDrag = (event: PointerEvent): void => {
    const drag = this.#columnDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (!drag.copy && Math.abs(event.clientY - drag.startY) < 5) return;
    event.preventDefault();
    if (!drag.copy) {
      drag.copy = createDragCopy(this.chooserPanel, drag.label);
      holdPageCursor();
      const origin = this.chooserPanel.querySelector(`[data-reorder="${CSS.escape(drag.key)}"]`)!;
      this.#edgeScroll.start(origin, { x: event.clientX, y: event.clientY }, () =>
        this.#trackColumnDrop(),
      );
    }
    this.#columnPoint = { x: event.clientX, y: event.clientY };
    this.#edgeScroll.update(this.#columnPoint);
    this.#trackColumnDrop();
  };

  /** A scroll moves the resting rows under a pointer that has not moved. */
  readonly #scrollColumnDrag = (): void => {
    if (this.#columnDrag!.copy) this.#trackColumnDrop();
  };

  /** The movable rows with where each rests, read without its transform so rows sliding out of
   * the dragged row's way never change which row the pointer is over. */
  #restingColumnRows(): RestingColumnRow[] {
    return [...this.chooserPanel.querySelectorAll<HTMLElement>("[data-column-row]")]
      .filter((row) => row.querySelector("[data-reorder]"))
      .map((row) => {
        const box = row.getBoundingClientRect();
        const top = box.top - offsetY(row);
        return { row, top, bottom: top + box.height, left: box.left, right: box.right };
      });
  }

  /** The index, among `rows`, of the movable row resting under the pointer, or -1. */
  #columnDropIndex(rows: RestingColumnRow[]): number {
    const { x, y } = this.#columnPoint;
    return rows.findIndex(
      (rest) => x >= rest.left && x < rest.right && y >= rest.top && y < rest.bottom,
    );
  }

  #trackColumnDrop(): void {
    const drag = this.#columnDrag!;
    const rows = this.#restingColumnRows();
    const from = rows.findIndex((rest) => rest.row.dataset.columnRow === drag.key);
    if (from < 0) {
      this.#endColumnDrag();
      return;
    }
    const dragged = rows[from]!;
    const height = dragged.bottom - dragged.top;
    const first = rows[0]!;
    const nameEnd = dragged.row.querySelector(".column-text")!.getBoundingClientRect().right;
    placeDragCopy(
      drag.copy!,
      this.#columnPoint.y,
      new DOMRect(first.left, first.top, first.right - first.left, rows.at(-1)!.bottom - first.top),
      nameEnd - first.left,
      height,
    );
    const target = this.#columnDropIndex(rows);
    const to = target < 0 ? from : target;
    const gapTop = to > from ? rows[to]!.bottom - height : rows[to]!.top;
    dragged.row.setAttribute("data-dragging", "");
    dragged.row.style.transform = `translateY(${gapTop - dragged.top}px)`;
    rows.forEach((rest, index) => {
      if (index === from) return;
      rest.row.setAttribute("data-sliding", "");
      const shift =
        from < index && index <= to ? -height : to <= index && index < from ? height : 0;
      if (shift) rest.row.style.transform = `translateY(${shift}px)`;
      else rest.row.style.removeProperty("transform");
    });
  }

  readonly #dropColumnDrag = (event: PointerEvent): void => {
    const drag = this.#columnDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (drag.copy) {
      this.#columnPoint = { x: event.clientX, y: event.clientY };
      const rows = this.#restingColumnRows();
      const from = rows.findIndex((rest) => rest.row.dataset.columnRow === drag.key);
      const to = this.#columnDropIndex(rows);
      this.#endColumnDrag();
      if (from >= 0 && to >= 0) this.#moveColumn(drag.key, to - from);
      return;
    }
    this.#endColumnDrag();
  };

  readonly #cancelColumnDrag = (event: PointerEvent): void => {
    if (event.pointerId === this.#columnDrag?.pointerId) this.#endColumnDrag();
  };

  readonly #columnDragKey = (event: KeyboardEvent): void => {
    if (this.#columnDrag) this.#chooserKeydown(event);
  };

  #endColumnDrag(): void {
    this.#edgeScroll.stop();
    if (this.#columnDrag?.copy) {
      releasePageCursor();
      this.#columnDrag.copy.remove();
    }
    this.#columnDrag = null;
    for (const row of this.chooserPanel?.querySelectorAll<HTMLElement>("[data-column-row]") ?? []) {
      row.removeAttribute("data-dragging");
      row.removeAttribute("data-sliding");
      row.style.removeProperty("transform");
    }
    document.removeEventListener("pointermove", this.#moveColumnDrag);
    document.removeEventListener("pointerup", this.#dropColumnDrag);
    document.removeEventListener("pointercancel", this.#cancelColumnDrag);
    document.removeEventListener("keydown", this.#columnDragKey, true);
    for (const target of this.#columnScrollTargets)
      target.removeEventListener("scroll", this.#scrollColumnDrag);
    this.#columnScrollTargets = [];
  }

  #restoreColumnDefaults(): void {
    this.#releaseColumnWidths();
    this.columnChoices = {};
    this.columnOrder = [];
    this.columnMoveAnnouncement = "";
    if (this.viewKey) {
      try {
        localStorage.removeItem(`${this.viewKey}:columns`);
        localStorage.removeItem(`${this.viewKey}:column-order`);
      } catch {
        // Defaults still apply for this visit when storage is blocked.
      }
    }
    this.dispatchEvent(
      new CustomEvent("wt-columns-change", {
        detail: { shown: this.#shownColumns().map((column) => column.key) },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #chooseColumn(key: string, shown: boolean): void {
    this.#releaseColumnWidths();
    this.columnChoices = { ...this.columnChoices, [key]: shown };
    if (this.viewKey) {
      try {
        localStorage.setItem(`${this.viewKey}:columns`, JSON.stringify(this.columnChoices));
      } catch {
        // The remembered columns are a convenience; the table works without them.
      }
    }
    this.dispatchEvent(
      new CustomEvent("wt-columns-change", {
        detail: { shown: this.#shownColumns().map((column) => column.key) },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #toggleChooser(event: MouseEvent): void {
    event.preventDefault();
    if (this.chooserOpen) this.#closeChooser();
    else this.chooserOpen = true;
  }

  #closeChooser = (): void => {
    this.#endColumnDrag();
    this.chooserOpen = false;
  };

  #chooserKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || event.defaultPrevented || !this.chooserOpen) return;
    event.preventDefault();
    event.stopPropagation();
    this.#closeChooser();
    this.chooserTrigger.focus();
  }

  /** The options a column's filter currently offers, or undefined while it offers none: the column
   * is absent, has no filter, or has an empty list (a consumer still loading the data behind it). */
  #offered(key: string): { value: string }[] | undefined {
    const options = this.columns.find((column) => column.key === key)?.filter?.options;
    return options && options.length > 0 ? options : undefined;
  }

  /** Removes every choice whose column offers options that do not include it, or whose shape (a
   * string or a list) is not its column's mode, and reports whether it changed any. A list loses
   * only the values its column's options do not include, and is removed when that leaves none. A
   * chosen "all" ("" or an empty list) is kept exactly while its column names an `initial`, and
   * removed otherwise. Any other choice whose column offers no options waits, kept and stored but
   * not applied, until the column offers a non-empty list to judge it by. */
  #judgeFilters(): boolean {
    const judged = Object.entries(this.filterSelections).flatMap(
      ([key, value]): [string, FilterChoice][] => {
        const filter = this.columns.find((column) => column.key === key)?.filter;
        if (filter && Array.isArray(value) !== Boolean(filter.multiple)) return [];
        const options = this.#offered(key);
        const offered = (choice: string) =>
          !options || options.some((option) => option.value === choice);
        // The all option is kept only where it overrides an initial choice; anywhere else it is
        // what an absent choice already means.
        if (value.length === 0) return filter?.initial !== undefined ? [[key, value]] : [];
        const kept = typeof value === "string" ? value : value.filter(offered);
        if (kept.length === 0) return [];
        return typeof kept === "string" && !offered(kept) ? [] : [[key, kept]];
      },
    );
    const next = Object.fromEntries(judged);
    if (sameChoices(next, this.filterSelections)) return false;
    this.filterSelections = next;
    return true;
  }

  #filterOptions = new WeakMap<
    Filter<Row>,
    { allLabel: string; options: Filter<Row>["options"]; list: Filter<Row>["options"] }
  >();

  /** The same list while the filter's options and all label are unchanged, so a table render does
   * not make each filter dropdown recompute what depends on its options. */
  #filterOptionList(filter: Filter<Row>): Filter<Row>["options"] {
    const cached = this.#filterOptions.get(filter);
    if (cached?.allLabel === filter.allLabel && cached.options === filter.options)
      return cached.list;
    const list = [{ value: "", label: filter.allLabel }, ...filter.options];
    this.#filterOptions.set(filter, { allLabel: filter.allLabel, options: filter.options, list });
    return list;
  }

  /** The values that narrow rows for this column, none when there are none or they are waiting. An
   * initial choice applies only while nothing was chosen and the column offers it. */
  #activeValues(column: DataTableColumn<Row>): readonly string[] {
    const options = this.#offered(column.key);
    if (!options) return [];
    const chosen = this.filterSelections[column.key];
    if (chosen !== undefined) return typeof chosen === "string" ? (chosen ? [chosen] : []) : chosen;
    const initial = column.filter?.initial;
    return options.some((option) => option.value === initial) ? [initial!] : [];
  }

  #chooseFilter(column: DataTableColumn<Row>, values: readonly string[], remember = true): void {
    const key = column.key;
    const stored = this.filterSelections[key];
    const wasTemporary = remember && this.#temporaryFilters.delete(key);
    if (
      sameValues(values, this.#activeValues(column)) &&
      (values.length > 0 || stored === undefined || stored.length === 0)
    ) {
      if (wasTemporary) this.#persistView();
      return;
    }
    if (!remember && !this.#temporaryFilters.has(key)) this.#temporaryFilters.set(key, stored);
    const widths = this.filterColumnWidths ?? this.#currentColumnWidths();
    const choice =
      values.length === 0 && column.filter?.initial === undefined
        ? undefined
        : column.filter?.multiple
          ? [...values]
          : (values[0] ?? "");
    const next = filterChoice(this.filterSelections, key, choice);
    this.filterSelections = next;
    this.filterColumnWidths = widths;
    if (widths) this.#hostObserver.observe(this);
    this.#persistView();
    this.dispatchEvent(
      new CustomEvent("wt-filter-change", {
        detail: { filters: copyChoices(next) },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #clearAllFilters(event: Event): void {
    if (this.serverPaging !== undefined || this.#hasSlottedFilters()) {
      event.stopPropagation();
      this.dispatchEvent(
        new CustomEvent("wt-filters-clear", { detail: {}, bubbles: true, composed: true }),
      );
    }
    this.clearFilters();
  }

  /** Saves the view without this column's filter or sort, even when restore skipped its sort. */
  resetColumnView(key: string, defaultSortKey: string): void {
    if (this.sortKey === key) {
      this.sortKey = defaultSortKey;
      this.sortDirection = "ascending";
    }
    this.#temporaryFilters.delete(key);
    this.filterSelections = filterChoice(this.filterSelections, key, undefined);
    this.#persistView();
  }

  /** Clears the choices on the table’s columns. */
  clearFilters(): void {
    const widths = this.filterColumnWidths ?? this.#currentColumnWidths();
    const next = Object.fromEntries(
      this.columns
        .filter((column) => column.filter?.initial !== undefined)
        .map((column): [string, FilterChoice] => [column.key, column.filter?.multiple ? [] : ""]),
    );
    if (sameChoices(next, this.filterSelections) && this.#temporaryFilters.size === 0) return;
    this.#temporaryFilters.clear();
    this.filterSelections = next;
    this.filterColumnWidths = widths;
    if (widths) this.#hostObserver.observe(this);
    this.#persistView();
    this.dispatchEvent(
      new CustomEvent("wt-filter-change", {
        detail: { filters: copyChoices(next) },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #currentColumnWidths(): number[] | null {
    const headers = this.shadowRoot?.querySelectorAll("thead th");
    if (headers?.length) this.filterHostWidth = this.getBoundingClientRect().width;
    return headers?.length
      ? [...headers].map((header) => header.getBoundingClientRect().width)
      : null;
  }

  #releaseColumnWidths(): void {
    this.filterColumnWidths = null;
    this.filterHostWidth = null;
    if (!this.#watchesHost()) this.#hostObserver.disconnect();
  }

  async #toggleFilters(event: MouseEvent): Promise<void> {
    event.preventDefault();
    if (this.filtersOpen) {
      this.#hideFilters();
      return;
    }
    this.sideFilters = this.getBoundingClientRect().width >= SIDE_FILTERS_WIDTH;
    this.filtersOpen = true;
    await this.updateComplete;
    if (this.filtersOpen) this.#focusFirstFilter();
  }

  /** Widths held for a choice made beside the rows would keep them at that narrower width. */
  #hideFilters(): void {
    if (this.filtersPanel.matches(":popover-open")) this.filtersPanel.hidePopover();
    if (this.sideFilters) this.#releaseColumnWidths();
    this.filtersOpen = false;
  }

  #focusFirstFilter(): void {
    if (this.#usesSlottedFilterFocus()) {
      const slot = this.filtersPanel.querySelector<HTMLSlotElement>('slot[name="filters-start"]')!;
      const first = this.#filterStops(slot)[0];
      if (first) {
        first.focus();
        return;
      }
    }
    this.filtersPanel
      .querySelector<HTMLElement>(".filter-section .table-filter")
      ?.shadowRoot?.querySelector<HTMLElement>(".trigger")
      ?.focus();
  }

  #filterStops(root: Element): HTMLElement[] {
    const stops: HTMLElement[] = [];
    const visit = (element: Element): void => {
      if (
        element instanceof HTMLElement &&
        element.tabIndex >= 0 &&
        !element.matches(":disabled") &&
        element.getClientRects().length > 0
      )
        stops.push(element);
      const children =
        element instanceof HTMLSlotElement
          ? element.assignedElements({ flatten: true })
          : [...(element.shadowRoot ?? element).children];
      for (const child of children) visit(child);
    };
    visit(root);
    return stops;
  }

  #persistView(): void {
    persistTableView(
      this.viewKey,
      {
        sortKey: this.sortKey,
        sortDirection: this.sortDirection,
        filters: this.filterSelections,
      },
      this.#temporaryFilters,
    );
  }

  #shownRows(): readonly Row[] {
    return this.rowParent
      ? this.#treeShown().shown.rows
      : this.#sortedRows(
          this.#visibleRows(),
          this.#sortColumn(this.#shownColumns()),
          this.#searched().ranks,
        );
  }

  #selectionKey(row: Row, key: string): string {
    return this.rowSelectionKey?.(row) ?? key;
  }

  #emitSelection(next: string[]): void {
    const keyedRows = this.#shownRows();
    const selectable = new Map(
      this.rows.map((row, index) => [
        this.#selectionKey(row, this.rowKey(row, index)),
        this.rowSelectable(row),
      ]),
    );
    // Rendered keys take precedence: a caller can key flat rows by their sorted, filtered position.
    keyedRows.forEach((row, index) => {
      selectable.set(this.#selectionKey(row, this.rowKey(row, index)), this.rowSelectable(row));
    });
    let selected: string[];
    if (this.rowSelectionAllowed) {
      const allowed = new Map(
        this.rows.map((row, index) => [
          this.#selectionKey(row, this.rowKey(row, index)),
          this.rowSelectionAllowed!(row),
        ]),
      );
      keyedRows.forEach((row, index) => {
        allowed.set(
          this.#selectionKey(row, this.rowKey(row, index)),
          this.rowSelectionAllowed!(row),
        );
      });
      selected = next.filter(
        (key) =>
          allowed.get(key) === true &&
          (this.selected.includes(key) || selectable.get(key) === true),
      );
    } else {
      selected = next.filter((key) => selectable.get(key) !== false);
    }
    this.dispatchEvent(
      new CustomEvent("wt-selection-change", {
        detail: { selected: [...new Set(selected)] },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #toggleRow(key: string): void {
    this.#emitSelection(
      this.selected.includes(key)
        ? this.selected.filter((each) => each !== key)
        : [...this.selected, key],
    );
  }

  #toggleAll(visibleKeys: string[]): void {
    const allSelected =
      visibleKeys.length > 0 && visibleKeys.every((key) => this.selected.includes(key));
    this.#emitSelection(
      allSelected
        ? this.selected.filter((key) => !visibleKeys.includes(key))
        : [...this.selected, ...visibleKeys.filter((key) => !this.selected.includes(key))],
    );
  }

  #sort(column: DataTableColumn<Row>): void {
    if (column.sortValue === undefined) return;
    if (this.sortKey === column.key) {
      this.sortDirection = this.sortDirection === "ascending" ? "descending" : "ascending";
    } else {
      this.sortKey = column.key;
      this.sortDirection = "ascending";
    }
    this.dispatchEvent(
      new CustomEvent("wt-sort-change", {
        detail: { sortKey: this.sortKey, sortDirection: this.sortDirection },
        bubbles: true,
        composed: true,
      }),
    );
    this.#persistView();
  }

  /** Nulls sort last in either direction, and a tie keeps the incoming order. */
  #sortByColumn(
    rows: readonly Row[],
    column: DataTableColumn<Row> | undefined,
    indexOf: ReadonlyMap<Row, number>,
    ranks: ReadonlyMap<Row, SearchRank> | undefined,
    rankFirst = false,
  ): Row[] {
    const group = this.rowGroup;
    if (column?.sortValue === undefined && group === undefined && ranks === undefined)
      return [...rows];
    const direction = this.sortDirection === "ascending" ? 1 : -1;
    const compareLabels = createLabelComparator(document.documentElement.lang);
    return [...rows]
      .map((row) => ({
        row,
        index: indexOf.get(row)!,
        group: group?.(row) ?? 0,
        rank: ranks?.get(row),
        value: column?.sortValue?.(row),
      }))
      .sort((left, right) => {
        if (!rankFirst && left.group !== right.group) return left.group - right.group;
        if (left.rank !== right.rank) {
          if (left.rank === undefined) return 1;
          if (right.rank === undefined) return -1;
          const ranked = compareSearchRanks(left.rank, right.rank);
          if (ranked !== 0) return ranked;
        }
        if (rankFirst && left.group !== right.group) return left.group - right.group;
        if (left.value == null && right.value == null) return left.index - right.index;
        if (left.value == null) return 1;
        if (right.value == null) return -1;
        const compared =
          typeof left.value === "number" && typeof right.value === "number"
            ? left.value - right.value
            : compareLabels(String(left.value), String(right.value));
        return compared === 0 ? left.index - right.index : compared * direction;
      })
      .map(({ row }) => row);
  }

  /** Kept while `rows`, `columns` and `columnOrder` stay the same, so typing does not fold every
   * row again. A `Map`, not a `WeakMap`: `Row` is unconstrained and may be a primitive. */
  #folded?: {
    inputs: readonly unknown[];
    columns: readonly DataTableColumn<Row>[];
    parts: Map<Row, readonly string[]>;
  };
  /** Dropped on every update, so a filter reading something outside the table is asked again on
   * each redraw. Between updates it is reused until one of its `inputs` is replaced, because
   * `sortedSiblings` can be called after a property change and before the update that follows. */
  #searchMemo?: Searched<Row>;

  /** A row's parts follow the displayed column order, hidden columns included. */
  #searchParts(): (row: Row) => readonly string[] {
    const inputs = [this.rows, this.columns, this.columnOrder];
    const held = this.#folded;
    const folded =
      held && inputs.every((input, index) => input === held.inputs[index])
        ? held
        : (this.#folded = {
            inputs,
            columns: this.#orderedColumns().filter((column) => column.searchValue),
            parts: new Map(),
          });
    return (row) => {
      let parts = folded.parts.get(row);
      if (parts === undefined) {
        parts = folded.columns.map((column) => foldForSearch(column.searchValue!(row)));
        folded.parts.set(row, parts);
      }
      return parts;
    };
  }

  #search() {
    return textSearch(this.searchable ? this.searchText : this.searchTerm);
  }

  #activeFilters(): ActiveFilter<Row>[] {
    return this.columns.flatMap((column) => {
      const selected = this.#activeValues(column);
      return selected.length === 0 ? [] : [{ value: column.filter!.value, selected }];
    });
  }

  #passesFilters(row: Row, active: readonly ActiveFilter<Row>[]): boolean {
    return active.every(({ value, selected }) => {
      const held = value(row);
      return typeof held === "string"
        ? selected.includes(held)
        : held.some((each) => selected.includes(each));
    });
  }

  #searched(): Searched<Row> {
    if (this.serverPaging !== undefined)
      return { inputs: [], candidates: this.rows, visible: this.rows, ranks: undefined };
    const inputs = [
      this.rows,
      this.columns,
      this.filterSelections,
      this.searchable ? this.searchText : this.searchTerm,
      this.rowKey,
      this.rowParent,
      this.searchOpensPath,
      this.flatTreeSearch,
      this.filterCandidates,
      this.filterOpensBranch,
      this.columnOrder,
    ];
    const held = this.#searchMemo;
    if (held && inputs.every((input, index) => Object.is(input, held.inputs[index]))) return held;
    const active = this.#activeFilters();
    const search = this.#search();
    const filtered =
      active.length === 0 ? this.rows : this.rows.filter((row) => this.#passesFilters(row, active));
    const narrow = this.rowParent && this.flatTreeSearch ? this.filterCandidates : undefined;
    const filterMatches = narrow && active.length > 0 ? filtered : undefined;
    const candidates =
      narrow && (active.length > 0 || search !== undefined)
        ? narrow(filtered, active.length > 0)
        : filtered;
    const ranks = search === undefined ? undefined : new Map<Row, SearchRank>();
    if (search && ranks) {
      const partsOf = this.#searchParts();
      for (const row of candidates) {
        const rank = search.rank(partsOf(row));
        if (rank !== undefined) ranks.set(row, rank);
      }
    }
    this.#searchMemo = {
      inputs,
      candidates,
      filterMatches,
      hasFilters: active.length > 0,
      visible: ranks ? candidates.filter((row) => ranks.has(row)) : candidates,
      ranks,
    };
    return this.#searchMemo;
  }

  #visibleRows(): readonly Row[] {
    return this.#searched().visible;
  }

  #treeShown(): TreeShown<Row> {
    const searched = this.#searched();
    if (searched.tree === undefined && this.#flatSearching()) {
      const entries = this.#flatSearchEntries();
      const context = this.#treeVisible(searched.candidates, false);
      searched.tree = {
        entries,
        shown: {
          rows: entries.map(({ row }) => row),
          ancestorOnly: context.ancestorOnly,
          heldOpen: new Set(),
        },
        byKey: this.#rowsByKey(),
        ranks: searched.ranks,
      };
    }
    if (searched.tree === undefined) {
      const shown = this.#treeVisible(searched.visible, searched.ranks !== undefined);
      const byKey = this.#rowsByKey();
      searched.tree = { shown, byKey, ranks: this.#treeRanks(shown.rows, byKey, searched.ranks) };
    }
    return searched.tree;
  }

  /** A column hidden by the person's choice stops sorting until they show it again. */
  #sortColumn(shown: readonly DataTableColumn<Row>[]): DataTableColumn<Row> | undefined {
    return shown.find((column) => column.key === this.sortKey && column.sortValue !== undefined);
  }

  #sortedRows(
    rows: readonly Row[],
    column: DataTableColumn<Row> | undefined,
    ranks: ReadonlyMap<Row, SearchRank> | undefined,
  ): Row[] {
    if (this.serverPaging !== undefined) return [...rows];
    const indexOf = new Map<Row, number>();
    rows.forEach((row, index) => indexOf.set(row, index));
    return this.#sortByColumn(rows, column, indexOf, ranks);
  }

  #flatSearching(): boolean {
    return this.flatTreeSearch && this.rowParent !== undefined && this.#search() !== undefined;
  }

  #flatSearchEntries(expandAll = false): TreeEntry<Row>[] {
    const parentOf = this.rowParent!;
    const indexOf = new Map(this.rows.map((row, index) => [row, index]));
    const keyOf = (row: Row) => this.rowKey(row, indexOf.get(row)!);
    const { candidates, visible, ranks } = this.#searched();
    const allowed = this.#treeVisible(candidates, false).rows;
    const present = new Set(allowed.map(keyOf));
    const children = new Map<string, Row[]>();
    for (const row of allowed) {
      const parent = parentOf(row);
      if (parent === null || !present.has(parent)) continue;
      const list = children.get(parent) ?? [];
      list.push(row);
      children.set(parent, list);
    }
    const isOpen = (row: Row) =>
      expandAll || !this.rowCollapsible(row) || this.searchExpanded.has(keyOf(row));
    const column = this.#sortColumn(this.#shownColumns());
    const roots = this.#sortByColumn(visible, column, indexOf, ranks, true);
    const out: TreeEntry<Row>[] = [];
    const walk = (row: Row, depth: number, ancestors = new Set<string>()) => {
      const key = keyOf(row);
      if (ancestors.has(key)) return;
      const next = new Set(ancestors).add(key);
      const below = children.get(key) ?? [];
      out.push({ row, key, depth, hasChildren: below.length > 0 });
      if (!isOpen(row)) return;
      const ordered = this.rowKeepsChildOrder(row)
        ? below
        : this.#sortByColumn(below, column, indexOf, undefined);
      for (const child of ordered) walk(child, depth + 1, next);
    };
    for (const row of roots) walk(row, 0);
    return out;
  }

  #treeVisible(visible: readonly Row[], searchTyped: boolean): TreeShown<Row>["shown"] {
    const active = this.#activeFilters();
    return visibleTree(
      this.rows,
      visible,
      (row, index) => this.rowKey(row, index),
      (row) => this.rowParent!(row),
      this.searchOpensPath && searchTyped,
      (row) => this.#passesFilters(row, active),
      this.#filteringTree() ? this.filterOpensBranch : undefined,
    );
  }

  #treeRows(
    rows: readonly Row[],
    forcedOpen: ReadonlySet<string>,
    column: DataTableColumn<Row> | undefined,
  ): { row: Row; key: string; depth: number; hasChildren: boolean }[] {
    const keyOf = (row: Row, i: number) => this.rowKey(row, i);
    const parentOf = this.rowParent!;
    const indexOf = new Map<Row, number>();
    rows.forEach((r, i) => indexOf.set(r, i));
    const present = new Set(rows.map((r) => keyOf(r, indexOf.get(r)!)));
    // group children by parent key ("" = top level, including orphans whose parent is absent)
    const childrenByParent = new Map<string, Row[]>();
    for (const row of rows) {
      const p = parentOf(row);
      const bucket = p !== null && present.has(p) ? p : "";
      (childrenByParent.get(bucket) ?? childrenByParent.set(bucket, []).get(bucket)!).push(row);
    }
    const { byKey, ranks } = this.#treeShown();
    const out: { row: Row; key: string; depth: number; hasChildren: boolean }[] = [];
    const walk = (parentKey: string, depth: number, visited = new Set<string>()) => {
      const children = childrenByParent.get(parentKey) ?? [];
      const parent = byKey.get(parentKey);
      const siblings =
        parent !== undefined && this.rowKeepsChildOrder(parent)
          ? children
          : this.#sortByColumn(children, column, indexOf, ranks);
      for (const row of siblings) {
        const key = keyOf(row, indexOf.get(row)!);
        if (visited.has(key)) continue;
        const hasChildren = (childrenByParent.get(key) ?? []).length > 0;
        out.push({ row, key, depth, hasChildren });
        if (hasChildren && this.#ordinaryOpen(key, forcedOpen))
          walk(key, depth + 1, new Set(visited).add(key));
      }
    };
    walk("", 0);
    return out;
  }

  /** A row that does not match takes the best rank among its matching descendants; one with
   * neither has no rank, and sorts after its ranked siblings. */
  #treeRanks(
    rows: readonly Row[],
    byKey: ReadonlyMap<string, Row>,
    own: ReadonlyMap<Row, SearchRank> | undefined,
  ): ReadonlyMap<Row, SearchRank> | undefined {
    if (own === undefined) return undefined;
    const parentOf = this.rowParent!;
    const best = new Map(own);
    for (const row of rows) {
      const rank = own.get(row);
      if (rank === undefined) continue;
      const visited = new Set<string>();
      let parentKey = parentOf(row);
      while (parentKey !== null && !visited.has(parentKey)) {
        visited.add(parentKey);
        const parent = byKey.get(parentKey);
        if (parent === undefined) break;
        const held = best.get(parent);
        if (held === undefined || (!own.has(parent) && compareSearchRanks(rank, held) < 0))
          best.set(parent, rank);
        parentKey = parentOf(parent);
      }
    }
    return best;
  }

  #rowsByKey(): Map<string, Row> {
    const byKey = new Map<string, Row>();
    this.rows.forEach((row, index) => {
      const key = this.rowKey(row, index);
      if (!byKey.has(key)) byKey.set(key, row);
    });
    return byKey;
  }

  #closureKeys(keys: readonly string[]): string[] {
    const children = new Map<string, string[]>();
    const byKey = this.#rowsByKey();
    this.rows.forEach((row, index) => {
      const parent = this.rowParent?.(row);
      if (parent == null) return;
      const below = children.get(parent) ?? [];
      below.push(this.rowKey(row, index));
      children.set(parent, below);
    });
    const seen = new Set<string>();
    const pending = [...keys];
    const branches: string[] = [];
    while (pending.length > 0) {
      const key = pending.pop()!;
      if (seen.has(key)) continue;
      seen.add(key);
      const row = byKey.get(key);
      const below = children.get(key) ?? [];
      pending.push(...below);
      if (row && this.rowCollapsible(row) && (below.length > 0 || keys.includes(key)))
        branches.push(key);
    }
    return branches;
  }

  #setOpen(keys: readonly string[], open: boolean, fromToggle = false): void {
    const filtering = this.#filteringTree();
    const searching = this.#flatSearching();
    if (filtering && fromToggle && !searching) {
      const byKey = this.#treeShown().byKey;
      const persistent = this.#filterExpansion.choose(
        keys,
        open,
        (key) => {
          const row = byKey.get(key);
          return (
            this.#filterExpansion.get(key) !== undefined ||
            (row !== undefined && this.filterOpensBranch!(row))
          );
        },
        (keys) => this.#closureKeys(keys),
      );
      if (persistent.length !== keys.length) this.requestUpdate();
      if (persistent.length === 0) return;
      keys = persistent;
    }
    if (!open && this.collapseDescendants) keys = this.#closureKeys(keys);
    if (filtering && !fromToggle) this.#filterExpansion.set(keys, open);
    if (searching) {
      const next = new Set(this.searchExpanded);
      for (const key of keys) {
        if (open) next.add(key);
        else next.delete(key);
      }
      this.searchExpanded = next;
      if ((filtering && fromToggle) || (!open && !this.collapseDescendants)) return;
      if (open) {
        const byKey = this.#rowsByKey();
        const persistent = new Set(keys);
        for (const key of keys) {
          let row = byKey.get(key);
          while (row) {
            const parent = this.rowParent!(row);
            if (parent === null || persistent.has(parent)) break;
            persistent.add(parent);
            row = byKey.get(parent);
          }
        }
        keys = [...persistent];
      }
    }
    const next = new Set(this.collapsed);
    const remembered = this.#rememberedOpen();
    const closed = this.#closedChoices();
    for (const key of keys) {
      if (open) {
        next.delete(key);
        remembered.add(key);
        closed.delete(key);
      } else {
        next.add(key);
        remembered.delete(key);
        if (this.collapseDescendants) closed.add(key);
      }
    }
    this.collapsed = next;
    if (!this.rememberExpanded || !this.viewKey) return;
    try {
      localStorage.setItem(`${this.viewKey}:expanded`, JSON.stringify([...remembered]));
      if (this.collapseDescendants)
        localStorage.setItem(`${this.viewKey}:collapsed`, JSON.stringify([...closed]));
    } catch {
      // The remembered branches are a convenience; the table works without them.
    }
  }

  #ordinaryOpen(key: string, heldOpen: ReadonlySet<string>): boolean {
    const row = this.#treeShown().byKey.get(key);
    if (row && !this.rowCollapsible(row)) return true;
    if (row !== undefined && this.#filteringTree()) {
      const choice = this.#filterExpansion.get(key);
      if (choice !== undefined) return choice;
      if (heldOpen.has(key) && this.filterOpensBranch!(row)) return true;
    }
    if (this.collapseDescendants && this.#closedChoices().has(key)) return false;
    return !this.collapsed.has(key) || heldOpen.has(key);
  }

  #toggle(key: string): void {
    const expanded = !this.isExpanded(key);
    this.#setOpen([key], expanded, true);
    this.dispatchEvent(
      new CustomEvent("wt-expand-change", {
        detail: { key, expanded, ...(this.#filteringTree() ? { filtering: true } : {}) },
        bubbles: true,
        composed: true,
      }),
    );
  }

  isExpanded(key: string): boolean {
    if (this.#flatSearching()) {
      const row = this.#treeShown().byKey.get(key);
      return (row !== undefined && !this.rowCollapsible(row)) || this.searchExpanded.has(key);
    }
    if (!this.collapseDescendants || !this.rowParent) return !this.collapsed.has(key);
    return this.#ordinaryOpen(key, this.#treeShown().shown.heldOpen);
  }

  setExpanded(key: string, expanded: boolean): void {
    const row = this.#rowsByKey().get(key);
    if (!expanded && row !== undefined && !this.rowCollapsible(row)) return;
    this.#setOpen([key], expanded);
  }

  /** Flat search reports rendered keys; ordinary trees include children of collapsed branches. */
  shownKeys({ includeCollapsedSearchMatches = false } = {}): string[] {
    if (this.#flatSearching())
      return (
        includeCollapsedSearchMatches ? this.#flatSearchEntries(true) : this.#treeShown().entries!
      ).map(({ key }) => key);
    return this.#shownRows().map((row, index) => this.rowKey(row, index));
  }

  /** The values the filter on the column with this key narrows rows by now; none for all. */
  filterValues(key: string): readonly string[] {
    const column = this.columns.find((candidate) => candidate.key === key);
    return column ? this.#activeValues(column) : [];
  }

  /** Chooses these values on the column's filter as the person choosing them would, so the choice
   * is reported and remembered: only the values it offers now, one on a single-choice filter, and
   * none chosen (all) when given none. One or more values, none of which it offers, leave it alone,
   * as does a column without a filter. A temporary choice leaves the remembered view alone. */
  chooseFilter(key: string, values: readonly string[], { remember = true } = {}): void {
    const column = this.columns.find((candidate) => candidate.key === key);
    const options = this.#offered(key);
    const offered = values.filter((value) => options?.some((option) => option.value === value));
    if (!column?.filter || (values.length > 0 && offered.length === 0)) return;
    this.#chooseFilter(column, column.filter.multiple ? offered : offered.slice(0, 1), remember);
  }

  /** Restores the earlier choice if this column still holds a temporary filter. */
  restoreFilter(key: string): void {
    const previous = this.#temporaryFilters.get(key);
    if (this.#temporaryFilters.delete(key))
      this.filterSelections = filterChoice(this.filterSelections, key, previous);
  }

  /** The order the table draws these rows in when they share a parent. */
  sortedSiblings(rows: readonly Row[]): Row[] {
    const tree = this.rowParent ? this.#treeShown() : undefined;
    const parentKey = rows[0] === undefined ? null : (this.rowParent?.(rows[0]) ?? null);
    const parent = parentKey === null ? undefined : tree?.byKey.get(parentKey);
    if (parent !== undefined && this.rowKeepsChildOrder(parent)) {
      const position = new Map(this.rows.map((row, index) => [row, index]));
      return [...rows].sort((a, b) => (position.get(a) ?? -1) - (position.get(b) ?? -1));
    }
    const ranks = tree ? tree.ranks : this.#searched().ranks;
    return this.#sortedRows(rows, this.#sortColumn(this.#shownColumns()), ranks);
  }

  /** Opens every closed branch above the row with this key, then scrolls the row into view. */
  async revealRow(key: string): Promise<void> {
    const byKey = this.#rowsByKey();
    const closed: string[] = [];
    const seen = new Set<string>();
    const row = byKey.get(key);
    let parent = row !== undefined && this.rowParent ? this.rowParent(row) : null;
    while (parent !== null && byKey.has(parent) && !seen.has(parent)) {
      seen.add(parent);
      if (!this.isExpanded(parent) || (this.#filteringTree() && this.collapsed.has(parent)))
        closed.push(parent);
      parent = this.rowParent!(byKey.get(parent)!);
    }
    if (closed.length > 0) this.#setOpen(closed, true);
    await this.updateComplete;
    this.#padScroll();
    const tr = this.shadowRoot!.querySelector(`tr[data-row-key="${CSS.escape(key)}"]`);
    if (!tr) return;
    tr.scrollIntoView({ block: "nearest" });
    const scroll = tr.closest<HTMLElement>(".scroll")!;
    // Chromium sets the scroll position to the nearest whole pixel (measured at a device pixel
    // ratio of 1), which can leave a row part of a pixel under the headings. A larger overlap is
    // a row taller than the view, which this leaves where scrollIntoView put it.
    const clear =
      scroll.getBoundingClientRect().top +
      scroll.clientTop +
      (parseFloat(scroll.style.scrollPaddingBlockStart) || 0);
    const under = clear - tr.getBoundingClientRect().top;
    if (under > 0 && under < 1) scroll.scrollTop = Math.floor(scroll.scrollTop - under);
  }

  /** A pinned cell is layered above the row's activator, so a click on its empty space reaches the
   * cell rather than the activator. Anything inside the cell may be a control of its own. */
  #openFromPinnedCell(event: Event, row: Row): void {
    if (event.target === event.currentTarget) this.rowClick!(row, rowOpener(event));
  }

  #selectionState(visibleKeys: string[]): { allSelected: boolean; someSelected: boolean } {
    const allSelected =
      visibleKeys.length > 0 && visibleKeys.every((key) => this.selected.includes(key));
    const someSelected = visibleKeys.some((key) => this.selected.includes(key));
    return { allSelected, someSelected };
  }

  /**
   * The header both rendering paths share. The `role=` attributes are the implicit roles of
   * `thead`, `tr` and `th`, so stating them costs nothing on the plain table and keeps the tree's
   * `role="treegrid"` complete — axe wants every level named once the table's own role is
   * overridden.
   */
  #renderHead(visibleKeys: string[], shown: readonly DataTableColumn<Row>[], repeated = false) {
    const { allSelected, someSelected } = this.#selectionState(visibleKeys);
    const row = html`
      <tr role="row" ?data-repeated-headings=${repeated}>
        ${
          this.selectable || this.rowControls
            ? html`<th
                scope="col"
                role="columnheader"
                class="select"
                ?data-selection-cell=${this.selectable}
                @pointerdown=${this.selectable ? rememberCellPress : nothing}
                @click=${this.selectable ? forwardCellClick : nothing}
                aria-label=${this.rowControls ? this.rowControlsLabel : nothing}
              >
                ${this.rowControls ? html`<span class="visually-hidden">${this.rowControlsLabel}</span>` : nothing}
                ${
                  this.selectable
                    ? html`<span class="row-controls" part="row-controls"
                        ><input
                          type="checkbox"
                          data-test="select-all"
                          aria-label=${this.selectAllLabel}
                          ?disabled=${this.rowSelectAll !== undefined && visibleKeys.length === 0}
                          .checked=${allSelected}
                          .indeterminate=${someSelected && !allSelected}
                          @change=${(event: Event) => {
                            event.stopPropagation();
                            this.#toggleAll(visibleKeys);
                          }}
                      /></span>`
                    : nothing
                }
              </th>`
            : nothing
        }
        ${shown.map(
          (column, index) => html`
            <th
              role="columnheader"
              scope="col"
              part=${`column-${column.key}`}
              data-align=${column.numeric ? "end" : (column.align ?? "start")}
              ?data-numeric=${column.numeric}
              data-pinned=${column.pinned ?? nothing}
              data-actions=${column.key === "actions" ? "" : nothing}
              @pointerdown=${column.sortValue === undefined ? nothing : rememberCellPress}
              @click=${column.sortValue === undefined ? nothing : forwardCellClick}
              data-filtered=${column.filter && this.#activeValues(column).length > 0 ? "" : nothing}
              aria-label=${
                column.filter && this.#activeValues(column).length > 0
                  ? `${column.label}: ${this.filteredColumnLabel}`
                  : column.help
                    ? column.label
                    : nothing
              }
              aria-sort=${
                column.sortValue !== undefined && this.sortKey === column.key
                  ? this.sortDirection
                  : nothing
              }
            >
              ${this.#treeHeading(
                index,
                withHeadingHelp(
                  column,
                  column.sortValue === undefined
                    ? column.key === "actions" && column.pinned === "end"
                      ? html`<wt-icon name="kebab"></wt-icon
                          ><span class="visually-hidden">${column.label}</span>`
                      : headingLabel(column)
                    : html`<button
                        class="sort"
                        part=${`column-sort-${column.key}`}
                        data-sort=${column.key}
                        @click=${(event: Event) => {
                          event.stopPropagation();
                          this.#sort(column);
                        }}
                      >
                        ${headingLabel(column)}<span class="indicator" aria-hidden="true"
                          >${
                            this.sortKey === column.key
                              ? this.sortDirection === "ascending"
                                ? "▲"
                                : "▼"
                              : ""
                          }</span
                        >
                      </button>`,
                ),
              )}
            </th>
          `,
        )}
      </tr>
    `;
    return repeated
      ? row
      : html`<thead role="rowgroup" part="table-head">
          ${columnGroups(shown, this.selectable || this.rowControls !== undefined)} ${row}
        </thead>`;
  }

  /** In a tree, the heading over the column that draws the tree, for a consumer to line up with
   * what its rows draw there. */
  #treeHeading(index: number, content: unknown) {
    return index === 0 && this.rowParent
      ? html`<span part="tree-heading">${content}</span>`
      : content;
  }

  /** The per-row checkbox cell both rendering paths share; `role="gridcell"` only in tree mode,
   * where the table's own role is overridden to `treegrid` and every cell needs one. */
  #renderSelectCell(key: string, row: Row, isTree: boolean) {
    if (!this.selectable && !this.rowControls) return nothing;
    const selectable = this.selectable && this.rowSelectable(row);
    return html`<td
      class="select"
      ?data-selection-cell=${selectable}
      @pointerdown=${selectable ? rememberCellPress : nothing}
      @click=${selectable ? forwardCellClick : nothing}
      role=${isTree ? "gridcell" : nothing}
      part=${this.rowCellParts?.(row) || nothing}
    >
      <span class="row-controls" part="row-controls">
        ${
          selectable
            ? html`<input
                type="checkbox"
                part="row-checkbox"
                data-test=${`select-${key}`}
                aria-label=${this.selectionLabel(row)}
                .checked=${this.selected.includes(this.#selectionKey(row, key))}
                @change=${(event: Event) => {
                  event.stopPropagation();
                  this.#toggleRow(this.#selectionKey(row, key));
                }}
              />`
            : nothing
        }
        ${this.rowControls?.(row) ?? nothing}
      </span>
    </td>`;
  }

  #branchKeys(): string[] {
    if (this.#flatSearching())
      return this.#flatSearchEntries(true)
        .filter(
          ({ row, hasChildren }) =>
            hasChildren && this.rowCollapsible(row) && (this.expandAllIncludes?.(row) ?? true),
        )
        .map(({ key }) => key);
    const byKey = this.#rowsByKey();
    const parents = new Set<string>();
    for (const row of this.rows) {
      const parent = this.rowParent!(row);
      if (parent === null || !byKey.has(parent)) continue;
      const branch = byKey.get(parent)!;
      if (this.rowCollapsible(branch) && (this.expandAllIncludes?.(branch) ?? true))
        parents.add(parent);
    }
    return [...parents];
  }

  #renderExpandAll() {
    if (!this.rowParent || this.expandAllLabel === "") return nothing;
    const branches = this.#branchKeys();
    const allOpen = branches.length > 0 && branches.every((key) => this.isExpanded(key));
    return html`<button
      type="button"
      class="expand-all"
      @click=${() => this.#setOpen(branches, !allOpen, true)}
    >
      ${allOpen ? this.collapseAllLabel : this.expandAllLabel}
    </button>`;
  }

  #renderToolbar() {
    const hasFilters = this.#hasFilters();
    const activeCount =
      this.columns.filter((column) => column.filter && this.#activeValues(column).length > 0)
        .length + this.externalFilterCount;
    const chooser = this.#offersChooser();
    const slotted = (name: string) => this.querySelector(`:scope > [slot="${name}"]`) !== null;
    const start = slotted("toolbar-start");
    const end = slotted("toolbar-end");
    const search = slotted("toolbar-search");
    const expandAll = this.#renderExpandAll();
    if (
      !this.searchable &&
      !hasFilters &&
      !chooser &&
      !start &&
      !end &&
      !search &&
      expandAll === nothing
    )
      return nothing;
    return html`<div class="table-toolbar">
      ${hasFilters ? this.#renderFiltersTrigger(activeCount) : nothing}
      <slot name="toolbar-start"></slot>
      ${
        expandAll !== nothing || end
          ? html`<div class="table-end">${expandAll}<slot name="toolbar-end"></slot></div>`
          : nothing
      }
      <div
        class="table-search-end"
        part=${this.#hasToolbarSearch() ? "toolbar-search" : nothing}
        ?data-search=${this.#hasToolbarSearch()}
        ?data-chooser=${chooser}
      >
        ${
          this.searchable
            ? html`<wt-input
                class="table-search"
                variant="outlined"
                type="search"
                name="search"
                label=${this.searchLabel}
                placeholder=${this.searchPlaceholder || this.searchLabel}
                clear-label=${searchClearText(document.documentElement.lang)}
                .value=${this.searchText}
                @wt-change=${(event: CustomEvent<{ value: string }>) => {
                  event.stopPropagation();
                  this.searchText = event.detail.value;
                }}
              ></wt-input>`
            : nothing
        }
        <slot
          name="toolbar-search"
          @slotchange=${() => {
            this.#observeHost();
            this.requestUpdate();
          }}
        ></slot>
        ${chooser ? this.#renderChooser() : nothing}
      </div>
    </div>`;
  }

  #renderFiltersTrigger(activeCount: number) {
    return html`<button
      type="button"
      class="filters-trigger icon-button"
      aria-label=${activeCount ? `${this.filtersLabel} ${activeCount}` : this.filtersLabel}
      aria-expanded=${this.filtersOpen}
      aria-controls="filters-panel"
      popovertarget="filters-panel"
      @click=${this.#toggleFilters}
      @pointerenter=${trackIconTooltip}
      @pointerleave=${trackIconTooltip}
      @focus=${trackIconTooltip}
      @blur=${trackIconTooltip}
    >
      <wt-icon name="table-filter"></wt-icon>
      <!-- Tooltip before the count, whitespace between: while the tooltip shows, the drawn text reads "Filters 1", as the name does. -->
      <span class="icon-tooltip" aria-hidden="true">${this.filtersLabel}</span>
      ${activeCount ? html`<span class="filters-count">${activeCount}</span>` : nothing}
    </button>`;
  }

  #filtersKeydown(event: KeyboardEvent): void {
    if (event.key === "Tab" && this.#usesSlottedFilterFocus()) {
      this.#filterBackwards = event.shiftKey;
      return;
    }
    if (event.key === "Tab" && this.filtersPanel.hasAttribute("data-fullscreen")) {
      const first = this.filtersPanel.querySelector<HTMLButtonElement>(".filters-clear-all");
      const last = [
        ...this.filtersPanel.querySelectorAll<HTMLElement>(".filter-section .table-filter"),
      ]
        .at(-1)
        ?.shadowRoot?.querySelector<HTMLButtonElement>(".trigger");
      const origin = event.composedPath()[0];
      if (event.shiftKey && origin === first && last) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && origin === last && first) {
        event.preventDefault();
        first.focus();
      }
    }
    if (
      event.key !== "Escape" ||
      event.defaultPrevented ||
      !(this.filtersPanel.matches(":popover-open") || this.filtersOpen)
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    this.#closeFilters();
  }

  #closeFilters(): void {
    this.#hideFilters();
    this.filtersTrigger.focus();
  }

  /** One panel serves both widths: in the flow beside the rows, or a
   * full-screen popover. Any close of the popover closes the filters; the close reported
   * when the panel stops being a popover is ignored, because the panel stays open beside the
   * rows. */
  #renderFiltersPanel() {
    const side = this.sideFilters;
    const placed = (event: ToggleEvent) => {
      if ((event.currentTarget as HTMLElement).hasAttribute("popover"))
        this.filtersOpen = event.newState === "open";
    };
    return html`<div
      id="filters-panel"
      class="filters-panel"
      popover=${side ? nothing : ""}
      ?hidden=${side && !this.filtersOpen}
      ?data-side=${side}
      role="group"
      aria-label=${this.filtersLabel}
      @beforetoggle=${placed}
      @keydown=${this.#filtersKeydown}
    >
      <h2>${this.filtersLabel}</h2>
      <div class="filters-panel-header">
        <button type="button" class="filters-clear-all" @click=${this.#clearAllFilters}>
          ${this.filtersClearAllLabel}
        </button>
        <button type="button" class="filters-close" @click=${this.#closeFilters}>
          ${this.filtersCloseLabel}
        </button>
      </div>
      <div class="table-filters">
        <slot name="filters-start"></slot>
        ${this.columns.map((column) => {
          const active = this.#activeValues(column);
          const multiple = column.filter?.multiple;
          return column.filter
            ? html`<div
                class="filter-section"
                data-section=${column.key}
                role="group"
                aria-label=${column.filter.label}
              >
                <h3>${column.filter.label}</h3>
                <wt-combobox
                  class="table-filter"
                  name=${`${column.key}-filter`}
                  data-filter=${column.key}
                  label=${column.filter.label}
                  hide-label
                  search="auto"
                  placeholder=${column.filter.allLabel}
                  show-empty-option
                  stable-width
                  searchPlaceholder=${this.filterSearchPlaceholder}
                  noResultsLabel=${this.filterNoResultsLabel}
                  ?multiple=${Boolean(multiple)}
                  ?preserve-order=${column.filter.preserveOrder}
                  .countLabel=${multiple?.countLabel ?? String}
                  .options=${this.#filterOptionList(column.filter)}
                  .value=${multiple ? "" : (active[0] ?? "")}
                  .values=${multiple ? [...active] : []}
                  @wt-change=${(event: CustomEvent<{ value?: string; values?: string[] }>) => {
                    event.stopPropagation();
                    const { value, values } = event.detail;
                    this.#chooseFilter(column, values ?? (value ? [value] : []));
                  }}
                ></wt-combobox>
              </div>`
            : nothing;
        })}
      </div>
    </div>`;
  }

  /** Keep the same toolbar and filter panel mounted when a choice empties or restores the rows. */
  #withToolbar(content: unknown) {
    const notice =
      this.readError && !this.loading && !this.errorMessage
        ? this.#readState.error(this.readError)
        : nothing;
    return html`${this.#renderToolbar()}<slot name="toolbar-bottom"></slot>${notice}${
        this.#hasFilters()
          ? html`<div class="table-body">${this.#renderFiltersPanel()}${content}</div>`
          : content
      }${this.#renderPaging()}`;
  }

  #renderPaging() {
    const paging = this.serverPaging;
    if (paging === undefined) return nothing;
    const offset = paging.page * paging.pageSize;
    const hasRows = offset < paging.total;
    const move = (event: Event, page: number) => {
      event.stopPropagation();
      this.dispatchEvent(
        new CustomEvent("wt-page-change", { detail: { page }, bubbles: true, composed: true }),
      );
    };
    return html`<div class="pagination" part="pagination">
      <p role="status">
        ${this.pageRangeLabel(hasRows ? offset + 1 : 0, hasRows ? Math.min(offset + paging.pageSize, paging.total) : 0, paging.total)}
      </p>
      <button
        type="button"
        data-previous-page
        ?disabled=${this.loading || paging.page <= 0}
        @click=${(event: Event) => move(event, paging.page - 1)}
      >
        ${this.previousPageLabel}
      </button>
      <button
        type="button"
        data-next-page
        ?disabled=${this.loading || offset + paging.pageSize >= paging.total}
        @click=${(event: Event) => move(event, paging.page + 1)}
      >
        ${this.nextPageLabel}
      </button>
    </div>`;
  }

  /** Whether the chooser could change anything: a table opts in with a `choosable` column, and
   * there are two movable columns to reorder. One movable column can be neither moved nor hidden,
   * because the last shown movable column stays shown. */
  #offersChooser(): boolean {
    return (
      this.columns.some((column) => column.choosable !== undefined) &&
      this.columns.filter((column, index) => index > 0 && column.pinned !== "end").length >= 2
    );
  }

  #renderChooser() {
    const shown = this.#shownColumns();
    const visibleMovable = shown.filter(
      (column) => column !== this.columns[0] && column.pinned !== "end",
    );
    return html`<button
        type="button"
        class="columns-trigger icon-button"
        aria-expanded=${this.chooserOpen}
        aria-label=${this.customiseColumnsLabel}
        @pointerenter=${trackIconTooltip}
        @pointerleave=${trackIconTooltip}
        @focus=${trackIconTooltip}
        @blur=${trackIconTooltip}
        @click=${this.#toggleChooser}
        @keydown=${this.#chooserKeydown}
      >
        <wt-icon name="table-customise"></wt-icon>
        <span class="icon-tooltip" aria-hidden="true">${this.customiseColumnsLabel}</span>
      </button>
      <wt-dialog
        class="columns-panel"
        heading=${this.customiseLabel}
        .open=${this.chooserOpen}
        @wt-close=${this.#closeChooser}
        @keydown=${this.#chooserKeydown}
      >
        <div class="columns-list">
          ${repeat(
            this.#orderedColumns(),
            (column) => column.key,
            (column, index) => {
              const isShown = shown.includes(column);
              const fixed = index === 0 || column.pinned === "end";
              const alwaysShown = fixed || column.choosable === undefined;
              const lastShown = !alwaysShown && isShown && visibleMovable.length === 1;
              const note = `column-note-${column.key}`;
              return html`<div
                class="column-choice"
                data-column-row=${column.key}
                ?data-fixed=${fixed}
                ?data-unchoosable=${column.choosable === undefined}
              >
                ${
                  fixed
                    ? html`<span class="handle-spacer" aria-hidden="true"></span>`
                    : html`<button
                        type="button"
                        data-reorder=${column.key}
                        aria-label=${`${this.moveColumnLabel} ${column.label}`}
                        @keydown=${(event: KeyboardEvent) => {
                          const delta =
                            event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
                          if (!delta) return;
                          event.preventDefault();
                          event.stopPropagation();
                          this.#moveColumn(column.key, delta);
                        }}
                        @pointerdown=${(event: PointerEvent) => this.#startColumnDrag(event, column.key, column.label)}
                      >
                        <wt-icon name="column-grip"></wt-icon>
                      </button>`
                }
                <span class="column-text">
                  <span class="column-name">${column.label}</span>
                  ${
                    lastShown
                      ? html`<span class="column-note" id=${note}
                          >${this.lastShownColumnLabel}</span
                        >`
                      : nothing
                  }
                </span>
                ${
                  alwaysShown
                    ? html`<span class="column-state">${this.alwaysShownColumnLabel}</span>`
                    : html`<label class="eye-toggle">
                        <input
                          type="checkbox"
                          name=${`${column.key}-column`}
                          data-column=${column.key}
                          aria-label=${`${isShown ? this.hideColumnLabel : this.showColumnLabel} ${column.label}`}
                          aria-describedby=${lastShown ? note : nothing}
                          .checked=${isShown}
                          ?disabled=${lastShown}
                          @change=${(event: Event) => {
                            event.stopPropagation();
                            this.#chooseColumn(
                              column.key,
                              (event.target as HTMLInputElement).checked,
                            );
                          }} /><wt-icon name=${isShown ? "eye-open" : "eye-closed"}></wt-icon
                      ></label>`
                }
              </div>`;
            },
          )}
        </div>
        <div class="column-move-status" role="status" aria-live="polite">
          ${this.columnMoveAnnouncement}
        </div>
        <wt-button
          slot="footer"
          variant="secondary"
          data-restore-columns
          @click=${this.#restoreColumnDefaults}
        >
          ${this.restoreColumnsLabel}
        </wt-button>
        <wt-button slot="footer" @click=${this.#closeChooser}> ${this.doneLabel} </wt-button>
      </wt-dialog>`;
  }

  override render() {
    if (this.loading) {
      const message = this.#readState.render(this.loadingMessage);
      return this.serverPaging === undefined ? message : this.#withToolbar(message);
    }
    if (this.errorMessage !== "") {
      const message = html`<p class="message error" role="alert">${this.errorMessage}</p>`;
      return this.serverPaging === undefined ? message : this.#withToolbar(message);
    }
    const { visible, ranks: searchRanks, filterMatches, hasFilters } = this.#searched();
    const isTree = this.rowParent !== undefined;
    const showTotals =
      this.totalsRows.length > 0 &&
      !this.selectable &&
      this.rowControls === undefined &&
      (!isTree || (this.report && !this.rowRepeatsHeadings));
    if (this.rows.length === 0 && !showTotals) {
      const empty = this.readError ? nothing : tableMessage(this.emptyMessage, "empty-action");
      return this.keepToolbarWhenEmpty ||
        this.serverPaging !== undefined ||
        this.#hasSlottedFilters()
        ? this.#withToolbar(empty)
        : this.readError
          ? this.#readState.error(this.readError)
          : empty;
    }

    const label = this.ariaLabel || undefined;
    const treeVisible = isTree ? this.#treeShown().shown : undefined;
    const renderedCount = isTree ? treeVisible!.rows.length : visible.length;
    if (renderedCount === 0 && !(showTotals && this.rows.length === 0))
      return this.#withToolbar(
        this.readError ? nothing : tableMessage(this.noMatchesMessage, "no-matches-action"),
      );

    const preferred = this.#shownColumns();
    const hidden = this.layoutHiddenColumns;
    const shown = hidden ? preferred.filter((column) => !hidden.includes(column.key)) : preferred;
    const widths =
      this.filterColumnWidths?.length ===
      shown.length + Number(this.selectable || this.rowControls !== undefined)
        ? this.filterColumnWidths
        : null;
    const lockedWidth = widths?.reduce((sum, width) => sum + width, 0);
    const sortColumn = this.#sortColumn(preferred);
    const activatorColumn = shown.findIndex((column) => column.activatesRow !== false);
    if (!isTree) {
      const sorted = this.#sortedRows(visible, sortColumn, searchRanks);
      const rowKeys = sorted.map((row, index) => this.rowKey(row, index));
      const visibleKeys = sorted.flatMap((row, index) =>
        this.rowSelectable(row) ? [this.#selectionKey(row, this.rowKey(row, index))] : [],
      );
      return this.#withToolbar(
        html`<div class="scroll" tabindex="0" role="region" aria-label=${label ?? nothing}>
          <table
            aria-label=${this.report ? (label ?? nothing) : nothing}
            ?data-selectable=${this.selectable}
            ?data-center-controls=${this.rowControls !== undefined && this.rowControlsAlign === "center"}
            data-locked-columns=${widths ? "" : nothing}
            style=${lockedWidth === undefined ? nothing : `width: ${lockedWidth}px`}
          >
            ${
              widths
                ? html`<colgroup>
                    ${widths.map((width) => html`<col style=${`width: ${width}px`} />`)}
                  </colgroup>`
                : nothing
            }
            ${this.#renderHead(visibleKeys, shown)}
            <tbody>
              ${repeat(sorted, repeatKeys(rowKeys), (row, index) => {
                const key = rowKeys[index]!;
                const clicks =
                  this.rowClick !== undefined && (this.rowActivation?.(row) ?? "click") === "click";
                const href = clicks ? this.rowHref?.(row) : null;
                const cellParts = this.rowCellParts?.(row);
                return html`
                  <tr data-row-key=${key} class=${classMap({ clickable: clicks })}>
                    ${this.#renderSelectCell(key, row, false)}
                    ${shown.map((column, ci) =>
                      renderTableCell(
                        column,
                        cellParts,
                        html`
                          ${
                            ci === activatorColumn && clicks
                              ? href == null
                                ? html`<button
                                    class="row-activate"
                                    aria-label=${this.rowClickLabel(row)}
                                    @click=${(event: Event) =>
                                      this.rowClick!(row, event.currentTarget as HTMLElement)}
                                  ></button>`
                                : rowActivate({
                                    href,
                                    draggable: this.rowLinkDraggable,
                                    label: this.rowClickLabel(row),
                                    onClick: (opener) => this.rowClick!(row, opener),
                                  })
                              : href != null && column.pinned && column.activatesRow !== false
                                ? pinnedRowLink(href, (event) => {
                                    const opener = rowOpener(event);
                                    opener.focus({ preventScroll: true });
                                    this.rowClick!(row, opener);
                                  })
                                : nothing
                          }${column.cell(row, { ancestorOnly: false })}
                        `,
                        column.pinned && column.activatesRow !== false && clicks && href == null
                          ? (event: Event) => this.#openFromPinnedCell(event, row)
                          : undefined,
                      ),
                    )}
                  </tr>
                `;
              })}
            </tbody>
            ${showTotals && shown.length > 0 ? renderTableTotals(this.totalsRows, shown) : nothing}
          </table>
        </div>`,
      );
    }

    const { rows: treeRows, ancestorOnly, heldOpen } = treeVisible!;
    const entries = this.#treeShown().entries ?? this.#treeRows(treeRows, heldOpen, sortColumn);
    const unpinned = shown.filter((column) => column.pinned !== "end");
    const spanningColumns = [shown[0]!, ...shown.slice(unpinned.length)];
    const matching =
      this.rowSelectAll &&
      new Set(visible.filter((row) => this.rowSelectAll!(row, hasFilters === true)));
    const visibleKeys = entries
      .filter(({ row }) => this.rowSelectable(row) && (!matching || matching.has(row)))
      .map(({ row, key }) => this.#selectionKey(row, key));
    return this.#withToolbar(
      html`<div class="scroll" tabindex="0" role="region" aria-label=${label ?? nothing}>
        <table
          role="treegrid"
          aria-label=${this.report ? (label ?? nothing) : nothing}
          ?data-selectable=${this.selectable}
          ?data-center-controls=${this.rowControls !== undefined && this.rowControlsAlign === "center"}
          data-locked-columns=${widths ? "" : nothing}
          style=${lockedWidth === undefined ? nothing : `width: ${lockedWidth}px`}
        >
          ${
            widths
              ? html`<colgroup>
                  ${widths.map((width) => html`<col style=${`width: ${width}px`} />`)}
                </colgroup>`
              : nothing
          }
          ${this.rowRepeatsHeadings ? nothing : this.#renderHead(visibleKeys, shown)}
          <tbody role="rowgroup" @keydown=${this.#treeKey}>
            ${repeat(
              entries,
              repeatKeys(entries.map(({ key }) => key)),
              ({ row, key, depth, hasChildren }) => {
                const collapsible = this.rowCollapsible(row);
                const held = heldOpen.has(key);
                const expanded =
                  !collapsible || this.isExpanded(key) || (!this.collapseDescendants && held);
                const cellContext = {
                  ancestorOnly: ancestorOnly.has(key),
                  ...(filterMatches === undefined ? {} : { filterMatches }),
                  ...(this.#flatSearching() ? { searchRoot: depth === 0 } : {}),
                };
                const branch = hasChildren && collapsible && (!held || this.collapseDescendants);
                const mode = this.rowActivation?.(row) ?? "click";
                const toggles = mode === "toggle" && branch;
                const clicks = mode === "click" && this.rowClick !== undefined;
                const toggleLabel = this.rowToggleLabel
                  ? this.rowToggleLabel(row, expanded)
                  : expanded
                    ? this.collapseLabel
                    : this.expandLabel;
                const joined = depth > 0 && this.rowJoinsParent(row);
                const cellParts = this.rowCellParts?.(row);
                const activate = toggles
                  ? () => this.#toggle(key)
                  : clicks
                    ? (event: Event) => this.rowClick!(row, rowOpener(event))
                    : undefined;
                const span = this.rowSpansUnpinnedColumns?.(row, unpinned) ? unpinned.length : 1;
                const rowColumns = span > 1 ? spanningColumns : shown;
                const dataRow = html`<tr
                  data-row-key=${key}
                  role="row"
                  part="tree-row"
                  class=${classMap({ clickable: activate !== undefined, joined })}
                  aria-level=${depth + 1}
                  aria-expanded=${hasChildren ? String(expanded) : nothing}
                >
                  ${this.#renderSelectCell(key, row, true)}
                  ${repeat(
                    rowColumns,
                    (column) => column.key,
                    (column, ci) =>
                      renderTableCell(
                        column,
                        cellParts,
                        html`
                          ${
                            column === shown[activatorColumn]
                              ? html`${
                                  toggles
                                    ? html`<button
                                        class="row-activate"
                                        aria-label=${toggleLabel}
                                        aria-expanded=${String(expanded)}
                                        @click=${(event: Event) => {
                                          event.stopPropagation();
                                          this.#toggle(key);
                                        }}
                                      ></button>`
                                    : clicks
                                      ? html`<button
                                          class="row-activate"
                                          aria-label=${this.rowClickLabel(row)}
                                          @click=${(event: Event) =>
                                            this.rowClick!(row, event.currentTarget as HTMLElement)}
                                        ></button>`
                                      : nothing
                                }`
                              : nothing
                          }
                          ${
                            ci === 0
                              ? html`<span
                                  class="tree-cell"
                                  part="tree-cell"
                                  style=${`--tree-depth: ${joined ? depth - 1 : depth}`}
                                >
                                  ${
                                    !branch
                                      ? this.hideTreeSpacer
                                        ? nothing
                                        : html`<span class="tree-spacer" part="tree-indent"></span>`
                                      : toggles
                                        ? html`<span
                                            class="tree-arrow"
                                            part="tree-indent"
                                            aria-hidden="true"
                                            ><wt-icon name="chevron-down" size="sm"></wt-icon
                                          ></span>`
                                        : html`<button
                                            class="tree-toggle"
                                            part=${`tree-toggle ${this.rowToggleParts?.(row) ?? ""}`.trim()}
                                            aria-label=${toggleLabel}
                                            aria-expanded=${String(expanded)}
                                            @click=${(event: Event) => {
                                              event.stopPropagation();
                                              this.#toggle(key);
                                            }}
                                          >
                                            <wt-icon
                                              name="chevron-down"
                                              size="sm"
                                              aria-hidden="true"
                                            ></wt-icon>
                                          </button>`
                                  }
                                  ${column.cell(row, cellContext)}
                                </span>`
                              : column.cell(row, cellContext)
                          }
                        `,
                        column.pinned && column.activatesRow !== false && activate !== undefined
                          ? (event: Event) => {
                              if (event.target === event.currentTarget) activate(event);
                            }
                          : undefined,
                        ci === 0 ? span : 1,
                      ),
                  )}
                </tr>`;
                return this.rowRepeatsHeadings?.(row)
                  ? [dataRow, this.#renderHead(visibleKeys, shown, true)]
                  : dataRow;
              },
            )}
          </tbody>
          ${showTotals && shown.length > 0 ? renderTableTotals(this.totalsRows, shown, true) : nothing}
        </table>
      </div>`,
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-data-table": WtDataTable;
  }
}
