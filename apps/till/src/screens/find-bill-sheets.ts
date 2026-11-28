import { css, html, type TemplateResult } from "lit";
import { ifDefined } from "lit/directives/if-defined.js";
import { fill, t } from "../i18n/t.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-row-actions.js";

export const findBillSheetStyles = css`
  .chip::part(trigger) {
    display: inline-flex;
    align-items: center;
    gap: var(--wt-space-1);
    min-height: var(--wt-tap-min);
    padding-inline: var(--wt-space-3);
    border: var(--wt-field-line-width) solid var(--wt-color-border);
    border-radius: var(--wt-radius-full);
    background: var(--wt-color-surface);
    font-size: var(--wt-font-size-md);
    font-weight: var(--wt-font-weight-bold);
  }
  .chip [slot="trigger"] {
    display: inline-flex;
    align-items: center;
    gap: var(--wt-space-1);
  }
  .chip [slot="trigger"] wt-icon {
    width: var(--wt-space-4);
    height: var(--wt-space-4);
  }
  .strip {
    display: block;
  }
  .strip::part(trigger) {
    display: flex;
    align-items: center;
    width: 100%;
    padding: calc(var(--wt-space-2) + var(--wt-space-1) / 2)
      calc(var(--wt-space-3) + var(--wt-space-1) / 2);
    background: var(--wt-color-surface-lifted);
    text-align: start;
  }
  .strip [slot="trigger"] {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
    min-width: 0;
  }
  .strip-lines {
    display: grid;
    flex: 1 1 auto;
    min-width: 0;
  }
  [data-strip-title] {
    font-size: var(--wt-font-size-md);
    font-weight: var(--wt-font-weight-bold);
  }
  [data-strip-detail] {
    overflow: hidden;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .strip [data-row-choice]:disabled {
    color: var(--wt-color-text-muted);
    background: transparent;
    cursor: not-allowed;
  }
`;

export function findBillChip<Key extends string>(options: {
  name: string;
  label: string;
  heading: string;
  chosen: Key;
  choices: readonly { key: Key; label: string }[];
  choose: (key: Key) => void;
}) {
  const shown = options.choices.find((choice) => choice.key === options.chosen);
  return html`<wt-row-actions
    class="chip"
    data-sheet=${options.name}
    bottom-sheet
    sheet-variant="menu"
    label=${options.label}
    sheet-heading=${options.heading}
  >
    <span slot="trigger"
      >${shown?.label}<wt-icon name="chevron-down" aria-hidden="true"></wt-icon
    ></span>
    <div role="menu" aria-label=${options.heading}>
      ${options.choices.map(
        (choice, index) =>
          html`<button
            type="button"
            role="menuitemradio"
            data-row-choice
            data-choice=${choice.key}
            aria-checked=${choice.key === options.chosen ? "true" : "false"}
            @click=${() => options.choose(choice.key)}
          >
            <wt-menu-row
              label=${choice.label}
              .check=${choice.key === options.chosen}
              ?divider=${index < options.choices.length - 1}
            ></wt-menu-row>
          </button>`,
      )}
    </div>
  </wt-row-actions>`;
}

export function findBillStrip(options: {
  name: string;
  title: string;
  detail: string;
  heading: string;
  rows: TemplateResult;
}) {
  return html`<wt-row-actions
    class="strip"
    data-sheet=${options.name}
    bottom-sheet
    sheet-variant="menu"
    label=${fill(t("find_page.strip_label"), { title: options.title, detail: options.detail })}
    sheet-heading=${options.heading}
  >
    <span slot="trigger"
      ><span class="strip-lines"
        ><span data-strip-title>${options.title}</span>
        <span data-strip-detail>${options.detail}</span></span
      ><wt-icon name="chevron-right" aria-hidden="true"></wt-icon
    ></span>
    ${options.rows}
  </wt-row-actions>`;
}

export function findBillSheetRow(
  label: string,
  divider: boolean,
  disabled: boolean,
  open: () => void,
  data: { correction?: string; bill?: string },
) {
  return html`<button
    type="button"
    role="menuitem"
    data-row-choice
    data-correction=${ifDefined(data.correction)}
    data-bill=${ifDefined(data.bill)}
    ?disabled=${disabled}
    @click=${open}
  >
    <wt-menu-row label=${label} ?divider=${divider}></wt-menu-row>
  </button>`;
}

/** Show more, or Retry once a later page fails: one element, so focus stays on it across the change. */
export function findBillPageRow(options: { failed: boolean; loading: boolean; read: () => void }) {
  return html`<button
    type="button"
    role="menuitem"
    data-row-choice
    data-keep-open
    data-page-row
    ?data-owed-more=${!options.failed}
    ?data-owed-retry=${options.failed}
    aria-disabled=${options.loading ? "true" : "false"}
    aria-busy=${options.loading ? "true" : "false"}
    @click=${() => {
      if (!options.loading) options.read();
    }}
  >
    <wt-menu-row
      label=${t(options.failed ? "find_page.retry" : "find_page.show_more")}
    ></wt-menu-row>
  </button>`;
}
