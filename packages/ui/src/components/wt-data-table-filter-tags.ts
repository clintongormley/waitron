import { tableDefaultWords } from "../i18n/table-strings.js";
import { html, nothing, type ReactiveController } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { removeFilterLabel } from "../i18n/filter-tags.js";
import type { WtDataTable } from "./wt-data-table.js";
import "./wt-icon-button.js";

export type TableFilterTag = {
  key: string;
  columnKey?: string;
  label: string;
  choice: string;
  remove: () => void;
};

export class TableFilterTags<Row> implements ReactiveController {
  #pendingFocus?: { control: HTMLElement; index?: number };

  constructor(private readonly table: WtDataTable<Row>) {
    table.addController(this);
  }

  active(): readonly TableFilterTag[] {
    const columnTags = this.table.columns.flatMap(({ filter, key }) => {
      if (!filter) return [];
      const values = this.table.filterValues(key);
      if (values.length === 0) return [];
      const choice = values
        .map((value) => filter.options.find((option) => option.value === value)?.label ?? value)
        .join(", ");
      return [{ key, label: filter.label, choice, remove: () => this.table.chooseFilter(key, []) }];
    });
    return [...this.table.externalFilterTags, ...columnTags];
  }

  hostDisconnected(): void {
    this.#pendingFocus = undefined;
  }

  hostUpdated(): void {
    const pending = this.#pendingFocus;
    if (!pending || pending.control.isConnected) return;
    this.#pendingFocus = undefined;
    if (document.activeElement !== document.body) return;
    const root = this.table.renderRoot;
    const buttons = root.querySelectorAll<HTMLElement>(".filter-tag wt-icon-button");
    const next =
      pending.index === undefined
        ? undefined
        : buttons[Math.min(pending.index, buttons.length - 1)];
    (next ?? root.querySelector<HTMLButtonElement>(".filters-trigger"))?.focus();
  }

  #rememberFocus(event: Event, index?: number): void {
    const control = event.currentTarget as HTMLElement;
    if (this.table.shadowRoot?.activeElement === control) this.#pendingFocus = { control, index };
  }

  render(tags: readonly TableFilterTag[], clearAll: (event: Event) => void, showClearAll: boolean) {
    if (tags.length === 0) return nothing;
    return html`<div class="filter-tags">
      ${repeat(
        tags,
        (tag) => tag.key,
        (tag, index) => {
          const text = `${tag.label}: ${tag.choice}`;
          return html`<span class="filter-tag">
            <span>${text}</span>
            <wt-icon-button
              icon="close"
              label=${removeFilterLabel(document.documentElement.lang, text)}
              @click=${(event: Event) => {
                this.#rememberFocus(event, index);
                tag.remove();
              }}
            ></wt-icon-button>
          </span>`;
        },
      )}
      ${
        showClearAll && tags.length > 1
          ? html`<button
              type="button"
              class="filter-tags-clear"
              @click=${(event: Event) => {
                this.#rememberFocus(event);
                clearAll(event);
              }}
            >
              ${this.table.filtersClearAllLabel ?? tableDefaultWords(document.documentElement.lang).filtersClearAll}
            </button>`
          : nothing
      }
    </div>`;
  }
}
