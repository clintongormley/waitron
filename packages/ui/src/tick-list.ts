import { searchBy } from "@waitron/shared";
import { EMPTY_REQUIRED, fieldFeedbackStyles } from "@waitron/ui-core/field-styles";
import { css, html, nothing, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { repeat } from "lit/directives/repeat.js";
import { disabledStyles, visuallyHiddenStyles } from "./base-styles.js";
import { emptyReadMessage, emptyReadMessageStyles } from "./empty-read-message.js";
import "./components/wt-input.js";

interface TickListRow {
  id: string;
  label: string;
  mark?: string;
  description?: string;
  disabled?: boolean;
  hidden?: boolean;
  required?: boolean;
  error?: string;
}

interface TickListRowsOptions {
  rows: readonly TickListRow[];
  getSelected: () => ReadonlySet<string>;
  name: string;
  disabled?: boolean;
  inputIdPrefix?: string;
  change: (selected: ReadonlySet<string>) => void;
}

interface TickListOptions extends TickListRowsOptions {
  label: string;
  describedBy?: string;
  beforeSearch?: TemplateResult;
  search: {
    value: string;
    placeholder: string;
    clearLabel: string;
    change: (value: string) => void;
  };
  empty: TemplateResult | typeof nothing;
  noMatches: string;
  selectListed: { label: string; accessibleLabel: string };
  countLabel: (count: number) => string;
}

export const tickListStyles = css`
  ${emptyReadMessageStyles}

  .tick-list-filters {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: var(--wt-space-3);
    margin-bottom: var(--wt-space-3);
  }
  .tick-list-filters wt-input {
    flex: 1;
    min-inline-size: min(100%, calc(var(--wt-space-6) * 6));
  }
  .tick-list {
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }
  .tick-list legend {
    ${visuallyHiddenStyles}
  }
  .tick-list-rows {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .tick-list-rows li,
  .tick-list .head {
    border-bottom: 1px solid var(--wt-color-border);
  }
  .tick-list .head {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
  }
  .tick-list .head label,
  .tick-list-rows label {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
    min-height: var(--wt-tap-min);
    padding-block: var(--wt-space-1);
    cursor: pointer;
  }
  .tick-list .head input,
  .tick-list-rows input {
    margin: 0;
    accent-color: var(--wt-color-primary);
  }
  .tick-list-rows label:has(:where(input:disabled)) {
    cursor: default;
  }
  .tick-list-rows label[data-unavailable] {
    ${disabledStyles}
  }
  .tick-list-rows li,
  .tick-list-rows input {
    scroll-margin-block-end: calc(var(--tick-list-footer-height, 0px) + var(--wt-space-2));
  }
  .tick-list .head .name,
  .tick-list-rows .name {
    flex: 1;
    overflow-wrap: anywhere;
  }
  .tick-list-rows .mark {
    padding: 0 var(--wt-space-2);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-sm);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .tick-list-rows li:has(> small) {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    column-gap: var(--wt-space-2);
  }
  .tick-list-rows li:has(> small) > label {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
  }
  .tick-list-rows input[aria-invalid="true"] + .name {
    color: var(--wt-color-danger);
  }
  .tick-list-rows small {
    grid-column: 2 / -1;
    padding-block-end: var(--wt-space-2);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  /* Scoped to the rows, so a caller's own error paragraphs outside them keep their look. */
  .tick-list-rows {
    ${fieldFeedbackStyles}
  }
  .tick-list-full-size .tick-list-rows li {
    min-block-size: var(--wt-tap-min);
    border-block-end: 0;
  }
  .tick-list-full-size .tick-list-rows li:has(> small) {
    grid-template-rows: repeat(2, minmax(calc(var(--wt-tap-min) / 2), auto));
  }
  .tick-list-full-size .tick-list-rows li:has(> small) + li {
    margin-block-start: var(--wt-space-4);
  }
  .tick-list-full-size .tick-list-rows label {
    padding-block: 0;
  }
  .tick-list-full-size .tick-list-rows input {
    inline-size: calc(var(--wt-space-4) + var(--wt-space-1));
    block-size: calc(var(--wt-space-4) + var(--wt-space-1));
  }
  .tick-list-full-size .tick-list-rows li:has(> small) > label {
    grid-row: 1 / span 2;
    grid-template-rows: subgrid;
  }
  .tick-list-full-size .tick-list-rows li:has(> small) input {
    grid-row: 1 / span 2;
  }
  .tick-list-full-size .tick-list-rows small {
    grid-row: 2;
    padding-block-end: 0;
  }
  .tick-list-full-size .tick-list-rows small ~ small {
    grid-row: 3;
  }
  .tick-list-count {
    margin: var(--wt-space-2) 0;
    color: var(--wt-color-text-muted);
  }
`;

function toggle(options: TickListRowsOptions, event: Event, ids: readonly string[]): void {
  event.stopPropagation();
  const next = new Set(options.getSelected());
  const checked = ids.some((id) => !next.has(id));
  for (const id of ids) {
    if (checked) next.add(id);
    else next.delete(id);
  }
  options.change(next);
}

export function tickListRows(options: TickListRowsOptions): TemplateResult {
  const selected = options.getSelected();
  return html`<ul class="tick-list-rows">
    ${repeat(
      options.rows,
      (row) => row.id,
      (row) => {
        const id =
          options.inputIdPrefix !== undefined ? `${options.inputIdPrefix}${row.id}` : nothing;
        const rowId = `${options.inputIdPrefix ?? `${options.name}-`}${row.id}`;
        const descriptionId = `${rowId}-description`;
        const errorId = `${rowId}-error`;
        const message = row.error === EMPTY_REQUIRED ? undefined : row.error;
        const describedBy = [row.description && descriptionId, message && errorId]
          .filter(Boolean)
          .join(" ");
        return html`<li>
          <label ?data-unavailable=${row.disabled}>
            <input
              type="checkbox"
              id=${id}
              data-test=${id}
              name=${options.name}
              value=${row.id}
              .checked=${live(selected.has(row.id))}
              .disabled=${Boolean(options.disabled || row.disabled)}
              ?required=${Boolean(row.required)}
              aria-invalid=${row.error ? "true" : nothing}
              aria-describedby=${describedBy || nothing}
              @change=${(event: Event) => toggle(options, event, [row.id])}
            />
            <span class="name"
              >${row.label}${
                row.required ? html`<span class="required" aria-hidden="true">*</span>` : nothing
              }</span
            >
            ${row.mark ? html`<span class="mark">${row.mark}</span>` : nothing}
          </label>
          ${row.description ? html`<small id=${descriptionId}>${row.description}</small>` : nothing}
          ${message ? html`<small class="error" id=${errorId}>${message}</small>` : nothing}
        </li>`;
      },
    )}
  </ul>`;
}

/**
 * A stand-alone full-size tick group with no group name: its ticks' own sentences are its only
 * words, so a screen reader reads each once. A group that needs a title of its own wraps
 * `tickListRows` in a fieldset with a legend instead.
 */
export function tickGroup(options: TickListRowsOptions): TemplateResult {
  return html`<div class="tick-list tick-list-full-size">${tickListRows(options)}</div>`;
}

export function tickList(options: TickListOptions) {
  const { rows, getSelected, disabled, search, selectListed } = options;
  const selected = getSelected();
  const visible = searchBy(
    search.value,
    rows.filter((row) => !row.hidden),
    (row) => row.label,
  );
  const eligible = visible.filter((row) => !row.disabled);
  const listedCount = eligible.filter(({ id }) => selected.has(id)).length;
  const allListed = eligible.length > 0 && listedCount === eligible.length;
  const count = rows.filter(({ id }) => selected.has(id)).length;

  return {
    filters: html`<div class="tick-list-filters">
      ${options.beforeSearch}
      <wt-input
        name="search"
        type="search"
        variant="outlined"
        clear-label=${search.clearLabel}
        placeholder=${search.placeholder}
        .value=${search.value}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          search.change(event.detail.value);
        }}
      ></wt-input>
    </div>`,
    choices: html`<fieldset class="tick-list" aria-describedby=${options.describedBy ?? nothing}>
      <legend>${options.label}</legend>
      ${
        rows.length === 0
          ? options.empty
          : html`<div class="head">
                <label>
                  <input
                    type="checkbox"
                    name="select-listed"
                    data-test="select-listed"
                    aria-label=${selectListed.accessibleLabel}
                    .checked=${allListed}
                    .indeterminate=${listedCount > 0 && !allListed}
                    .disabled=${Boolean(disabled) || eligible.length === 0}
                    @change=${(event: Event) =>
                      toggle(
                        options,
                        event,
                        eligible.map(({ id }) => id),
                      )}
                  />
                  <span class="name">${selectListed.label}</span>
                </label>
              </div>
              ${
                visible.length
                  ? tickListRows({ ...options, rows: visible })
                  : emptyReadMessage(options.noMatches)
              }`
      }
    </fieldset>`,
    count: html`<p class="tick-list-count" data-test="count" role="status">
      ${options.countLabel(count)}
    </p>`,
  };
}
