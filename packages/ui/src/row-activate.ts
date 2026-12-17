import { css, html, nothing, type TemplateResult } from "lit";
import { leftToBrowser } from "./app-links.js";
import type { DataTableColumn, WtDataTable } from "./components/wt-data-table.js";

export interface RowActivateOptions {
  /** The activator's accessible name: the action and the row it opens, e.g. "Edit: Starters". */
  label: string;
  /** Receives the row's button, the element to give focus back to when what it opened closes. */
  onClick: (opener: HTMLButtonElement) => void;
  href?: undefined;
  disabled?: boolean;
  /** Its `data-test` value. */
  test?: string;
}

interface RowLinkOptions {
  label: string;
  href: string;
  draggable?: boolean;
  disabled?: boolean;
  onClick: (opener: HTMLElement) => void;
  test?: string;
}

/**
 * The row's activator and the controls lifted above it, shared by `wt-data-table` and
 * `rowActivateStyles`. The button covers its row, or only a positioned cell it sits in, so a click
 * on blank space opens the row; the controls listed here sit above it and keep their own click.
 */
export const rowActivateButtonStyles = css`
  tr:has(> :is(td, th) > .row-activate) {
    position: relative;
  }

  .row-activate,
  .pinned-row-link {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: pointer;
    z-index: 0;
  }

  [part~="row-link-chevron"] {
    margin: var(--wt-space-1);
    vertical-align: middle;
  }

  td[data-pinned="end"]:not([data-actions]):has(> [part~="row-link-chevron"]) {
    --wt-table-cell-padding-inline: var(--wt-space-3);
  }

  td[data-actions]:has(> [part~="row-link-chevron"]) {
    text-align: center;
  }

  .row-activate:is(:disabled, [aria-disabled="true"]) {
    cursor: default;
  }

  .row-activate:focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }

  /* The link reaches the row edge, where the scrolling table can clip an outer outline. */
  a.row-activate:focus-visible {
    outline-offset: calc(-1 * var(--wt-focus-offset));
  }

  tr:has(> :is(td, th) > .row-activate)
    > :is(td, th)
    :is(
      button,
      a,
      input,
      select,
      textarea,
      label,
      wt-button,
      wt-row-actions,
      wt-relative-time,
      wt-help-tooltip[placement="inline"],
      wt-switch,
      wt-combobox,
      wt-input,
      .handle
    ):not(.row-activate, .pinned-row-link) {
    position: relative;
    z-index: 1;
  }
`;

/**
 * For a hand-built `<table>` whose rows open something, as `wt-data-table`'s `rowClick` does.
 * Put `rowActivate(…)` in any cell of a row and adopt `rowActivateStyles`. A hovered row, or one
 * holding keyboard focus, takes `--wt-row-activate-surface` when a screen sets it, the lifted
 * surface otherwise.
 */
export const rowActivateStyles = css`
  ${rowActivateButtonStyles}

  tr:has(> :is(td, th) > .row-activate):not([data-dragging]):is(:hover, :has(:focus-visible))
    > :is(td, th) {
    background: var(--wt-row-activate-surface, var(--wt-color-surface-lifted));
  }
`;

function followRowLink(event: MouseEvent, open: () => void): void {
  if (leftToBrowser(event)) return;
  event.preventDefault();
  event.stopPropagation();
  open();
}

export function rowActivate(options: RowActivateOptions | RowLinkOptions): TemplateResult {
  const { label, test } = options;
  if (options.href !== undefined) {
    return html`<a
      class="row-activate"
      aria-label=${label}
      data-test=${test ?? nothing}
      href=${options.href}
      draggable=${options.draggable ?? nothing}
      aria-disabled=${options.disabled ? "true" : nothing}
      data-own-click
      @auxclick=${options.disabled ? (event: MouseEvent) => event.preventDefault() : nothing}
      @click=${(event: MouseEvent) => {
        if (options.disabled) event.preventDefault();
        else followRowLink(event, () => options.onClick(event.currentTarget as HTMLElement));
      }}
    ></a>`;
  }
  return html`<button
    type="button"
    class="row-activate"
    aria-label=${label}
    data-test=${test ?? nothing}
    .disabled=${options.disabled ?? false}
    @click=${(event: Event) => {
      event.stopPropagation();
      options.onClick(event.currentTarget as HTMLButtonElement);
    }}
  ></button>`;
}

/** A sticky cell covers the row's link and any controls scrolled under it. A pointer can use the
 * same address there while focus stays with the row's named link. */
export function pinnedRowLink(
  href: string,
  open: (opener: HTMLElement) => void,
  { draggable, disabled = false }: { draggable?: boolean; disabled?: boolean } = {},
): TemplateResult {
  return html`<a
    class="pinned-row-link"
    href=${href}
    tabindex="-1"
    aria-hidden="true"
    aria-disabled=${disabled ? "true" : nothing}
    draggable=${draggable ?? nothing}
    data-own-click
    @mousedown=${(event: MouseEvent) => event.preventDefault()}
    @auxclick=${disabled ? (event: MouseEvent) => event.preventDefault() : nothing}
    @click=${(event: MouseEvent) => {
      if (disabled) event.preventDefault();
      else
        followRowLink(event, () => {
          const opener = rowOpener(event);
          opener.focus({ preventScroll: true });
          open(opener);
        });
    }}
  ></a>`;
}

export function rowLinkChevron(): TemplateResult {
  return html`<wt-icon
    part="row-link-chevron"
    name="chevron-right"
    size="lg"
    aria-hidden="true"
  ></wt-icon>`;
}

export function rowLinkColumn<Row>(label: string): DataTableColumn<Row> {
  return {
    key: "view",
    label,
    hideHeadingLabel: true,
    pinned: "end",
    cell: rowLinkChevron,
  };
}

export function rowOpener(event: Event): HTMLElement {
  const target = event.currentTarget as HTMLElement;
  return (
    target.closest("tr")?.querySelector<HTMLElement>(":scope > :is(td, th) > .row-activate") ??
    target
  );
}

export function tableRowActivator<Row>(
  primary: boolean,
  pinned: boolean,
  href: string | null | undefined,
  table: Pick<WtDataTable<Row>, "rowLinkDraggable" | "rowClickLabel" | "rowClick">,
  row: Row,
): TemplateResult | typeof nothing {
  const open = (opener: HTMLElement) => table.rowClick!(row, opener);
  if (primary) {
    const label = table.rowClickLabel(row);
    const drag = table.rowLinkDraggable;
    return href == null
      ? html`<button
          class="row-activate"
          aria-label=${label}
          @click=${(event: Event) => open(event.currentTarget as HTMLElement)}
        ></button>`
      : rowActivate({
          href,
          draggable: typeof drag === "function" ? drag(row) : drag,
          label,
          onClick: open,
        });
  }
  if (href == null || !pinned) return nothing;
  return pinnedRowLink(href, open);
}
