import { css, html, nothing } from "lit";

export const tableHeadingStyles = css`
  thead {
    position: sticky;
    inset-block-start: 0;
    z-index: 3;
    background: var(--wt-color-surface);
  }

  thead th {
    border-block-end: 0;
    position: relative;
    background: var(--wt-color-surface);
  }

  thead tr:has(.sort) > th {
    vertical-align: middle;
  }

  tr[data-repeated-headings] > th {
    border-block-start: 1px solid var(--wt-color-border);
    background: var(--wt-color-surface);
  }

  thead th:has(.sort) {
    padding-block: 0;
  }

  thead th::after {
    content: "";
    position: absolute;
    inset-inline: 0;
    inset-block-end: 0;
    border-block-end: 1px solid var(--wt-color-border);
  }

  .sort {
    display: inline-flex;
    align-items: center;
    gap: var(--wt-space-1);
    min-block-size: var(--wt-tap-min);
    padding: 0 var(--wt-space-1);
    margin-inline: calc(-1 * var(--wt-space-1));
    border: 0;
    color: inherit;
    background: transparent;
    font: inherit;
    text-align: inherit;
    cursor: pointer;
  }

  .sort:has(.visually-hidden) {
    min-inline-size: var(--wt-tap-min);
    vertical-align: middle;
  }

  .sort:focus-visible {
    /* An adjacent heading can cover the ring where the buttons meet. */
    position: relative;
    z-index: 1;
    outline: var(--wt-focus-ring);
    outline-offset: calc(-1 * var(--wt-focus-offset));
  }

  .head-label {
    position: relative;
    display: inline-block;
  }

  th:not([aria-sort]) .indicator {
    display: none;
  }

  th[data-align="end"] .indicator {
    order: -1;
  }

  .indicator {
    width: var(--wt-font-size-md);
    text-align: center;
  }
`;

export const tableRefusalStyles = css`
  .table-body > .table-rows,
  .table-body > .table-rows > :is(.scroll, .empty, .table-loading) {
    flex: 1 1 0;
    min-width: 0;
  }

  .table-rows {
    display: contents;
    --wt-refusal-heading-size: 0px;
    --wt-floating-refusal-min-size: auto;
  }

  .table-rows:is([data-refusal], :has(> :is(.message, [data-first-read-failed]))) {
    display: grid;
    flex-grow: 1;
    grid-template-columns: minmax(0, 1fr);
    min-block-size: 0;
  }

  .table-rows[data-refusal] > slot::slotted(*) {
    grid-area: 1 / 1;
    align-self: start;
    padding-block-start: var(--wt-refusal-heading-size);
    --wt-floating-refusal-position: relative;
  }

  .table-rows[data-refusal]:has(> .scroll thead) > slot::slotted(*) {
    padding-block-start: calc(var(--wt-refusal-heading-size) + var(--wt-space-1));
  }

  .table-rows[data-refusal] > :is(.scroll, .empty, .table-loading, .message, .inline) {
    grid-area: 1 / 1;
  }

  /* Without rows the box can extend beyond the table without moving what follows. */
  .table-rows[data-refusal]:not(:has(> .scroll)) > slot::slotted(*) {
    block-size: 0;
  }

  .table-rows:has(> :is(.message, [data-first-read-failed].inline)) {
    grid-template-rows: auto 1fr;
  }

  .table-rows[data-refusal]:has(> :is(.message, [data-first-read-failed].inline))
    > slot::slotted(*) {
    align-self: end;
    margin-block-end: calc(-1 * var(--wt-space-2));
  }
`;

export function tableHeading(root: ParentNode): Element | null {
  const heading = root.querySelector("thead, tr[data-repeated-headings]");
  if (!(root instanceof ShadowRoot && root.host.hasAttribute("phone-rows"))) return heading;
  // Phone rows hide the headings, so a tree's one top row, which holds every other row, heads the list.
  const tops = root.querySelectorAll('tbody > tr[aria-level="1"]');
  const countLine = tops.length === 1 && tops[0]!.querySelector('[part="phone-row-disclosure"]');
  return countLine || heading;
}

export function padTableScrollForHeading(root: ParentNode): void {
  const scroll = root.querySelector<HTMLElement>(".scroll");
  const head = tableHeading(root);
  const bounds = head?.getBoundingClientRect();
  const sticky = head?.matches("thead");
  const headingHeight = bounds?.height ?? 0;
  if (scroll) scroll.style.scrollPaddingBlockStart = sticky ? `${headingHeight}px` : "";
  // Repeated headings sit below their department row inside the scroll area.
  const offset =
    scroll && bounds && !sticky
      ? bounds.bottom - scroll.getBoundingClientRect().top + scroll.scrollTop
      : headingHeight + (scroll?.clientTop ?? 0);
  const rows = root.querySelector<HTMLElement>(".table-rows");
  rows?.style.setProperty("--wt-refusal-heading-size", `${offset}px`);
  // Tall enough to cover the first child row's two lines, so no strip of them shows below the box.
  if (head?.matches('[part="phone-row-disclosure"]'))
    rows?.style.setProperty("--wt-floating-refusal-min-size", "54px");
  else rows?.style.removeProperty("--wt-floating-refusal-min-size");
}

export function placeRowRefusal(event: Event): void {
  const slot = event.currentTarget as HTMLSlotElement;
  slot.parentElement!.toggleAttribute(
    "data-refusal",
    slot.assignedElements({ flatten: true }).length > 0,
  );
}

export function columnGroups(columns: readonly { group?: string }[], leadingCell: boolean) {
  const groups: { label: string; span: number }[] = [];
  for (const column of columns) {
    const previous = groups.at(-1);
    if (column.group && previous?.label === column.group) previous.span += 1;
    else groups.push({ label: column.group ?? "", span: 1 });
  }
  if (!groups.some(({ label }) => label !== "")) return nothing;
  return html`<tr role="row" class="column-groups">
    ${leadingCell ? html`<td aria-hidden="true"></td>` : nothing}
    ${groups.map(({ label, span }) =>
      label
        ? html`<th role="columnheader" scope="colgroup" colspan=${span}>${label}</th>`
        : html`<td aria-hidden="true" colspan=${span}></td>`,
    )}
  </tr>`;
}

export function headingLabel(column: {
  key: string;
  label: string;
  hideHeadingLabel?: boolean;
  pinned?: "start" | "end";
  sortValue?: unknown;
}) {
  if (
    column.key === "actions" &&
    column.pinned === "end" &&
    column.sortValue === undefined &&
    !column.hideHeadingLabel
  ) {
    return html`<wt-icon name="kebab"></wt-icon
      ><span class="visually-hidden">${column.label}</span>`;
  }
  return html`<span
    part=${`column-heading-${column.key}`}
    class=${column.hideHeadingLabel ? "visually-hidden" : "heading-label"}
    >${column.label}</span
  >`;
}

export function withHeadingHelp(
  column: { help?: { label: string; text: string } },
  content: unknown,
) {
  return column.help
    ? html`<span class="head-label"
        >${content}<wt-help-tooltip mode="help-mode" aria-label=${column.help.label}
          >${column.help.text}</wt-help-tooltip
        ></span
      >`
    : content;
}
