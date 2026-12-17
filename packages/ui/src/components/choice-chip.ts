import { css, html, nothing } from "lit";
import { ifDefined } from "lit/directives/if-defined.js";
import { actionChoiceCheck } from "./wt-row-actions.js";
import { menuSheetHeadingStyles } from "./menu-sheet-styles.js";
import "./wt-icon.js";
import "./wt-menu-row.js";

export const choiceChipStyles = css`
  span.chip,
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
  .chip-menu-heading {
    ${menuSheetHeadingStyles}
    padding-block: var(--wt-space-2);
    border-block-end: var(--wt-field-line-width) solid var(--wt-color-border);
  }
  .chip [data-menu-options] [data-row-check] {
    order: 1;
    margin-inline-start: auto;
  }
`;

export function choiceChip<Key extends string>(options: {
  name: string;
  label: string;
  heading: string;
  chosen: Key;
  choices: readonly { key: Key; label: string; lang?: string }[];
  choose: (key: Key) => void;
  chipText?: string;
  sheet?: boolean;
}) {
  const shown = options.choices.find((choice) => choice.key === options.chosen);
  return html`<wt-row-actions
    align="start"
    class="chip"
    data-sheet=${options.name}
    ?bottom-sheet=${options.sheet}
    label=${options.label}
    sheet-heading=${options.heading}
  >
    <span slot="trigger" lang=${ifDefined(options.chipText === undefined ? shown?.lang : undefined)}
      >${options.chipText ?? shown?.label}<wt-icon name="chevron-down" aria-hidden="true"></wt-icon
    ></span>
    ${options.sheet ? nothing : html`<div class="chip-menu-heading" aria-hidden="true">${options.heading}</div>`}
    <div role="menu" ?data-menu-options=${!options.sheet} aria-label=${options.heading}>
      ${options.choices.map(
        (choice) =>
          html`<button
            type="button"
            role="menuitemradio"
            data-row-choice
            data-choice=${choice.key}
            aria-checked=${choice.key === options.chosen ? "true" : "false"}
            @click=${() => options.choose(choice.key)}
          >
            ${
              options.sheet
                ? html`<wt-menu-row
                    label=${choice.label}
                    lang=${ifDefined(choice.lang)}
                    .check=${choice.key === options.chosen}
                  ></wt-menu-row>`
                : html`${actionChoiceCheck()}<span lang=${ifDefined(choice.lang)}
                      >${choice.label}</span
                    >`
            }
          </button>`,
      )}
    </div>
  </wt-row-actions>`;
}
