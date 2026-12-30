import "@waitron/ui/src/components/wt-icon.js";
import { css, html, nothing, type TemplateResult } from "lit";
import { itemEditLink } from "@waitron/ui";
import "@waitron/ui/src/components/wt-choice-tile.js";
import type { CalendarColour } from "../hours-types.js";
import { format } from "./hours-view.js";
import { t } from "./strings.js";

export function paintKeyboardHint() {
  const keyCaps = t("painter.keyboard_keys")
    .split(/(\{[^}]+\})/)
    .map((part) => (part.startsWith("{") ? html`<kbd>${part.slice(1, -1)}</kbd>` : part));
  return html`<p slot="hint" class="keyboard-hint" data-test="hint">
    ${t("painter.hint")}. ${keyCaps}
  </p>`;
}

/** A paint chip: a period, or `id: null` for Closed. */
export interface PaintPot {
  id: string | null;
  name: string;
  colour?: CalendarColour;
  edit?: { href: string; open(): void };
  testId?: string;
}

/** The row of paint chips above a painter's grid; the host also takes `periodColourStyles`. */
export const paintRowStyles = css`
  .keyboard-hint {
    margin: var(--wt-space-1) 0 0;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    line-height: 1.45;
  }
  .keyboard-hint kbd {
    border: var(--wt-field-line-width) solid var(--wt-color-border);
    border-block-end-width: var(--wt-field-line-width-active);
    border-radius: var(--wt-radius-sm);
    padding-inline: var(--wt-space-1);
    background: var(--wt-color-bg);
    color: var(--wt-color-text);
    font: inherit;
    font-weight: var(--wt-font-weight-bold);
    margin-inline: calc(var(--wt-space-1) / 4);
  }

  .paint {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
    border-block-start: 1px solid var(--wt-color-border);
    border-block-end: 1px solid var(--wt-color-border);
    padding-block: var(--wt-space-2);
  }
  .paint > wt-help-tooltip {
    margin-inline-end: 0;
  }
  .paint .label {
    color: var(--wt-color-text-muted);
  }
  .pots {
    display: contents;
  }
  /* On a phone the paint chips scroll sideways in one line, leaving the height to the grid. */
  @media (width < 720px) {
    .pots {
      display: flex;
      align-items: center;
      gap: var(--wt-space-2);
      flex: 1 1 100%;
      min-width: 0;
      overflow-x: auto;
      padding: var(--wt-field-line-width-active);
    }
    .pots > * {
      flex: none;
    }
    /* A scroller with nothing to focus in it cannot be scrolled by keyboard; nothing here acts. */
    .paint[data-disabled] .pots {
      overflow-x: clip;
    }
  }
  .pot {
    display: inline-flex;
    align-items: stretch;
    gap: var(--wt-space-1);
  }
  .pot wt-choice-tile::part(button) {
    min-block-size: var(--wt-tap-min);
    block-size: 100%;
    font-size: var(--wt-font-size-md);
  }
  .edit,
  .new {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-inline-size: var(--wt-tap-min);
    min-block-size: var(--wt-tap-min);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
    color: var(--wt-color-text);
    padding-inline: var(--wt-space-3);
    font: inherit;
    cursor: pointer;
  }
  :is(.edit, .new):disabled {
    opacity: var(--wt-opacity-disabled);
    cursor: default;
  }
  :is(.edit, .new):focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }
  .hours-period {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: end;
    gap: var(--wt-space-2);
  }
  .edit {
    --wt-action-native-icon-color: var(--wt-color-primary-text);
    text-decoration: none;
    padding-inline: var(--wt-space-2);
    color: var(--wt-color-primary-text);
  }
  .new {
    border-style: dashed;
  }
  .swatch {
    inline-size: var(--wt-space-3);
    block-size: var(--wt-space-3);
    border-radius: var(--wt-radius-sm);
    background: var(--period-fill);
  }
  .swatch.closed {
    background: repeating-linear-gradient(
      135deg,
      var(--wt-color-text-muted) 0 var(--wt-space-1),
      transparent 0 calc(var(--wt-space-1) * 2)
    );
  }
`;

export function paintRow(options: {
  pots: readonly PaintPot[];
  chosen: string | null;
  choose: (id: string | null) => void;
  /** Offers "+ New period" after the chips. */
  newPeriod?: () => void;
  newLabel?: string;
  newTestId?: string;
  after?: TemplateResult;
  /** Nothing can be painted yet: every button is disabled and the chips are drawn quiet. */
  disabled?: boolean;
  slot?: string;
  help?: TemplateResult;
}) {
  const { pots, chosen, choose, newPeriod, disabled = false, slot } = options;
  return html`<div
    slot=${slot ?? nothing}
    class="paint"
    data-test="paint-row"
    ?data-disabled=${disabled}
  >
    <div class="pots">
      <span class="label">${t("painter.paint")}</span>
      ${pots.map(
        (pot) =>
          html`<span class="pot">
            <wt-choice-tile
              data-test=${pot.testId ?? (pot.id === null ? "paint-closed" : `paint-${pot.id}`)}
              label=${pot.name}
              check-position="hidden"
              label-weight="medium"
              ?selected=${chosen === pot.id}
              ?disabled=${disabled}
              @click=${disabled ? nothing : () => choose(pot.id)}
            >
              <span
                slot="leading"
                aria-hidden="true"
                class=${pot.id === null ? "swatch closed" : "swatch"}
                data-colour=${pot.colour ?? nothing}
              ></span>
            </wt-choice-tile>
            ${pot.edit ? periodPencil(pot, pot.edit, disabled) : nothing}
          </span>`,
      )}
      ${
        newPeriod
          ? html`<button
              type="button"
              class="new"
              data-test=${options.newTestId ?? "new-period"}
              ?disabled=${disabled}
              @click=${newPeriod}
            >
              ${options.newLabel ?? t("painter.new_period")}
            </button>`
          : nothing
      }
    </div>
    ${options.help ?? nothing}${options.after ?? nothing}
  </div>`;
}

export function periodPencil(
  pot: PaintPot,
  edit: NonNullable<PaintPot["edit"]>,
  disabled: boolean,
) {
  const label = format("painter.edit_period", { name: pot.name });
  const test = `edit-${pot.id}`;
  const content = html`<wt-icon name="pencil" aria-hidden="true"></wt-icon>`;
  return disabled
    ? html`<button
        type="button"
        class="edit"
        data-test=${test}
        aria-label=${label}
        title=${label}
        disabled
      >
        ${content}
      </button>`
    : itemEditLink({ ...edit, test, className: "edit", label, title: label, disabled, content });
}
