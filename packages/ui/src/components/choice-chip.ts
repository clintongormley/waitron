import { css, html, nothing } from "lit";
import { actionChoiceCheck } from "./wt-row-actions.js";
import { menuSheetHeadingStyles } from "./menu-sheet-styles.js";
import "./wt-icon.js";
import "./wt-menu-row.js";

export const choiceChipStyles = css`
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
  choices: readonly { key: Key; label: string }[];
  choose: (key: Key) => void;
  chipText?: string;
  sheet?: boolean;
}) {
  const shown = options.choices.find((choice) => choice.key === options.chosen);
  return html`<wt-row-actions
    class="chip"
    data-sheet=${options.name}
    ?bottom-sheet=${options.sheet}
    sheet-variant="menu"
    label=${options.label}
    sheet-heading=${options.heading}
  >
    <span slot="trigger"
      >${options.chipText ?? shown?.label}<wt-icon name="chevron-down" aria-hidden="true"></wt-icon
    ></span>
    ${options.sheet ? nothing : html`<div class="chip-menu-heading" aria-hidden="true">${options.heading}</div>`}
    <div
      role="menu"
      ?data-sheet-group=${options.sheet}
      ?data-menu-options=${!options.sheet}
      aria-label=${options.heading}
    >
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
            ${
              options.sheet
                ? html`<wt-menu-row
                    label=${choice.label}
                    .check=${choice.key === options.chosen}
                    ?divider=${index < options.choices.length - 1}
                  ></wt-menu-row>`
                : html`${actionChoiceCheck()}${choice.label}`
            }
          </button>`,
      )}
    </div>
  </wt-row-actions>`;
}
