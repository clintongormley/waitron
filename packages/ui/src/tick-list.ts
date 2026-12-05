import { searchBy } from "@waitron/shared";
import { css, html, nothing, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { visuallyHiddenStyles } from "./base-styles.js";
import { emptyReadMessage, emptyReadMessageStyles } from "./empty-read-message.js";
import "./components/wt-input.js";

interface TickListRow {
  id: string;
  label: string;
  mark?: string;
  disabled?: boolean;
  hidden?: boolean;
}

interface TickListOptions {
  rows: readonly TickListRow[];
  getSelected: () => ReadonlySet<string>;
  name: string;
  label: string;
  disabled?: boolean;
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
  change: (selected: ReadonlySet<string>) => void;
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
  .tick-list ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .tick-list li,
  .tick-list .head {
    border-bottom: 1px solid var(--wt-color-border);
  }
  .tick-list .head {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
  }
  .tick-list label {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
    min-height: var(--wt-tap-min);
    padding-block: var(--wt-space-1);
    cursor: pointer;
  }
  .tick-list input[type="checkbox"] {
    margin: 0;
    accent-color: var(--wt-color-primary);
  }
  .tick-list li,
  .tick-list li input[type="checkbox"] {
    scroll-margin-block-end: calc(var(--tick-list-footer-height, 0px) + var(--wt-space-2));
  }
  .tick-list .name {
    flex: 1;
    overflow-wrap: anywhere;
  }
  .tick-list .mark {
    padding: 0 var(--wt-space-2);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-sm);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .tick-list .notice,
  .tick-list-count {
    margin: var(--wt-space-2) 0;
    color: var(--wt-color-text-muted);
  }
`;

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

  function toggle(event: Event, ids: readonly string[]): void {
    event.stopPropagation();
    const next = new Set(getSelected());
    const checked = ids.some((id) => !next.has(id));
    for (const id of ids) {
      if (checked) next.add(id);
      else next.delete(id);
    }
    options.change(next);
  }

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
                        event,
                        eligible.map(({ id }) => id),
                      )}
                  />
                  <span class="name">${selectListed.label}</span>
                </label>
              </div>
              ${
                visible.length
                  ? html`<ul>
                      ${repeat(
                        visible,
                        (row) => row.id,
                        (row) =>
                          html`<li>
                            <label>
                              <input
                                type="checkbox"
                                name=${options.name}
                                value=${row.id}
                                .checked=${selected.has(row.id)}
                                .disabled=${Boolean(disabled || row.disabled)}
                                @change=${(event: Event) => toggle(event, [row.id])}
                              />
                              <span class="name">${row.label}</span>
                              ${row.mark ? html`<span class="mark">${row.mark}</span>` : nothing}
                            </label>
                          </li>`,
                      )}
                    </ul>`
                  : emptyReadMessage(options.noMatches)
              }`
      }
    </fieldset>`,
    count: html`<p class="tick-list-count" data-test="count" role="status">
      ${options.countLabel(count)}
    </p>`,
  };
}
