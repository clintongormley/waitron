import { css, html, nothing, type TemplateResult } from "lit";
import { visuallyHiddenStyles } from "../base-styles.js";
import type { DataTableColumn } from "./wt-data-table.js";
import "./wt-button.js";

type Content = string | TemplateResult | readonly TemplateResult[] | typeof nothing;

export interface TablePhoneRow {
  title: Content;
  end?: Content;
  detail?: Content;
  disclosure?: { label: string; detail?: Content; description?: string };
}

export interface PhoneRowColumn {
  /** On a phone, draws this `pinned: "end"` column's cell under the details, not beside them.
   * Flat tables only. A cell with nothing to draw returns `nothing`: even an empty element leaves a gap. */
  belowPhoneRow?: true;
}

export type PhoneRowSummary<Row> = (
  row: Row,
  context: Parameters<DataTableColumn<Row>["cell"]>[1],
) => TablePhoneRow;

type PhoneRowToggle = { expanded: boolean; toggle: () => void };

const PHONE_WIDTH_REM = 48;
export const PHONE_ROW_MAX_WIDTH = `${PHONE_WIDTH_REM}rem`;

export function isPhoneRowWidth(width: number): boolean {
  return width <= PHONE_WIDTH_REM * parseFloat(getComputedStyle(document.documentElement).fontSize);
}

export function measurePhoneRows(table: HTMLElement, enabled: boolean): boolean {
  const width = enabled ? table.getBoundingClientRect().width : 0;
  if (enabled && width === 0) return false;
  const narrow = enabled && isPhoneRowWidth(width);
  const previous = table.hasAttribute("phone-rows");
  table.toggleAttribute("phone-rows", narrow);
  return narrow !== previous;
}

export function phoneRowColumns<Row>(
  columns: DataTableColumn<Row>[],
  summary: PhoneRowSummary<Row>,
  label?: string,
): DataTableColumn<Row>[] {
  const [first, ...rest] = columns;
  if (!first) return columns;
  const pinned = rest.filter((column) => column.pinned === "end");
  const below = pinned.filter((column) => column.belowPhoneRow);
  return [
    {
      ...first,
      label: label ?? first.label,
      cell: (row, context) =>
        html`${renderPhoneRow(summary(row, context))}${below.map((column) => {
          const cell = column.cell(row, context);
          return cell === nothing ? nothing : html`<div part="phone-row-below">${cell}</div>`;
        })}`,
    },
    ...pinned.filter((column) => !column.belowPhoneRow),
  ];
}

export function renderPhoneRow(
  { title, end, detail, disclosure }: TablePhoneRow,
  control?: PhoneRowToggle,
): TemplateResult {
  return html`<span part="phone-row">
    <span part="phone-row-top"
      ><span part="phone-row-title">${title}</span
      >${end ? html`<span part="phone-row-end">${end}</span>` : nothing}</span
    >${detail && detail !== nothing ? html`<span part="phone-row-detail">${detail}</span>` : nothing}
    ${
      disclosure
        ? html`<span part="phone-row-disclosure"
            >${
              control
                ? html`<wt-button
                    part="phone-row-toggle"
                    variant="link"
                    aria-description=${disclosure.description ?? nothing}
                    aria-expanded=${String(control.expanded)}
                    @click=${(event: Event) => {
                      event.stopPropagation();
                      control.toggle();
                    }}
                    >${disclosure.label}<wt-icon
                      name="chevron-down"
                      size="sm"
                      aria-hidden="true"
                    ></wt-icon
                  ></wt-button>`
                : disclosure.label
            }${disclosure.detail ?? nothing}</span
          >`
        : nothing
    }
  </span>`;
}

/** Joins a label to its value with no-break spaces: the label and the value's first word split only when wider than the line. */
export const phoneRowLabelled = (label: string, value: Content): TemplateResult =>
  html`${label.replaceAll(" ", "\u00a0")}:&nbsp;${value}`;

/** Puts `separator` between the items, skipping `""` and `nothing`; gives `nothing` when none are left.
 * A line breaks after a separator, never before it, unless a button or one long word before it fills
 * the line. */
export function phoneRowJoined(
  items: readonly (string | TemplateResult | symbol)[],
  separator: string,
): TemplateResult | typeof nothing {
  const shown = items.filter((item) => item && item !== nothing);
  const between = separator.replace(/^ /, "\u00a0");
  return shown.length
    ? html`${shown.flatMap((item, index) => (index === 0 ? [item] : [between, item]))}`
    : nothing;
}

export const phoneJoinedRowInset = css`
  padding-inline-start: var(--wt-space-3);
`;

export const phoneRowStyles = css`
  :host([phone-rows]) table {
    min-width: 0;
  }

  :host([phone-rows]) :is(thead, tr[data-repeated-headings]):not(:focus-within) {
    ${visuallyHiddenStyles}
  }

  :host([phone-rows]) :is(td, th):has([part="phone-row-top"]),
  :host([phone-rows]) td:is([data-actions], :has(> [part~="row-link-chevron"])) {
    padding-inline: 0;
  }

  :host([phone-rows]) td:has(> [part~="row-link-chevron"]) {
    min-inline-size: var(--wt-tap-min);
    text-align: center;
    vertical-align: middle;
  }

  :host([phone-rows]) td:is([data-actions], :has(> [part~="row-link-chevron"]))::before {
    border-inline-start: 0;
  }

  :host([phone-rows]) td[data-actions] {
    padding-block: var(--wt-space-1);
    vertical-align: top;
  }

  /* The menu reaches the edge of the card, which clips an outward ring. */
  :host([phone-rows]) td[data-actions] wt-row-actions::part(trigger):focus-visible {
    outline-offset: calc(-1 * var(--wt-focus-offset));
  }

  :host([phone-rows]) :is(td, th):has([part="phone-row-toggle"]) {
    padding-block-end: var(--wt-space-2);
  }

  .tree-cell:has(> [part="phone-row"]) {
    display: flex;
  }

  :host([phone-rows]) tr:is([aria-level="1"], .joined) .tree-spacer {
    display: none;
  }

  [part="phone-row"] {
    display: block;
    flex: 1;
    min-inline-size: 0;
  }

  [part="phone-row-top"],
  [part="phone-row-detail"],
  [part="phone-row-disclosure"],
  [part="phone-row-below"] {
    padding-inline: var(--wt-space-4);
  }

  [part="phone-row-below"] {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
    margin-top: var(--wt-space-2);
  }

  [part="phone-row-top"] {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--wt-space-3);
  }

  [part="phone-row-title"] {
    overflow-wrap: anywhere;
    font-weight: var(--wt-font-weight-bold);
  }

  [part="phone-row-end"] {
    text-wrap: nowrap;
  }

  [part="phone-row-detail"] {
    display: block;
    margin-top: var(--wt-space-1);
    overflow-wrap: anywhere;
    font-size: var(--wt-font-size-sm);
    color: var(--wt-color-text-muted);
  }

  [part="phone-row-disclosure"] {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    column-gap: var(--wt-space-1);
    /* A wrapped detail clears the part of the button that uses the cell's padding. */
    row-gap: var(--wt-space-2);
    font-size: var(--wt-font-size-sm);
    color: var(--wt-color-text-muted);
  }

  [part="phone-row-toggle"] {
    --wt-action-font-size: var(--wt-font-size-sm);
    --wt-action-native-icon-color: var(--wt-color-primary-text);
    --wt-action-gap: var(--wt-space-1);
    --wt-action-padding: var(--wt-space-3) 0 var(--wt-space-1);
    margin-block-end: calc(-1 * var(--wt-space-2));
  }

  [part="phone-row-toggle"][aria-expanded="true"] > wt-icon {
    rotate: 180deg;
  }
`;
