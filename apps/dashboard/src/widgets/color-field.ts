import { css, html, nothing, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { styleMap } from "lit/directives/style-map.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-icon.js";
/** A host adds these, after `baseStyles`, whose `:focus-visible` ring the picker keeps. */
export const colourValueStyles = css`
  .colour-value {
    display: flex;
    align-items: flex-start;
    gap: var(--wt-space-2);
    min-width: 0;
  }
  .colour-value > wt-input {
    flex: 1;
    min-width: 0;
  }
  .colour-value > wt-input[data-has-code]::part(native) {
    font-family: var(--wt-font-family-mono);
  }
  .colour-value > wt-input::part(native)::placeholder {
    font-size: var(--wt-font-size-sm);
  }
  .colour-picker {
    position: relative;
    flex: none;
  }
  .colour-square {
    display: block;
    inline-size: var(--wt-field-height);
    block-size: var(--wt-field-height);
    padding: 0;
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-sm);
    cursor: pointer;
    forced-color-adjust: none;
  }
  .colour-value.compact .colour-square {
    inline-size: var(--wt-tap-min);
    block-size: var(--wt-tap-min);
  }
  .colour-picker input[type="color"] {
    position: absolute;
    inset: 0;
    inline-size: 100%;
    block-size: 100%;
    opacity: 0;
    pointer-events: none;
  }
`;

export interface ColourValueOptions {
  /** The `#rrggbb` the picker shows. */
  colour: string;
  /** The code field's text. */
  code: string;
  name: string;
  pickerName: string;
  /** The picker's accessible name. */
  label: string;
  codeLabel: string;
  compact?: boolean;
  defaultHint: string;
  clearLabel: string;
  error: string;
  busy: boolean;
  clear(): void;
  pick(colour: string): void;
  type(text: string): void;
}

/** One colour as a picker and a code field, with no palette. */
export function colourValueField(options: ColourValueOptions): TemplateResult {
  return html`<span class="colour-value ${options.compact ? "compact" : ""}">
    <span class="colour-picker">
      <button
        class="colour-square"
        type="button"
        aria-label=${options.label}
        style=${styleMap({ backgroundColor: options.colour })}
        ?disabled=${options.busy}
        @click=${(event: Event) => {
          const button = event.currentTarget as HTMLButtonElement;
          const input = button.nextElementSibling as HTMLInputElement;
          if (typeof input.showPicker === "function") input.showPicker();
          else input.click();
        }}
      ></button>
      <input
        type="color"
        name=${options.pickerName}
        tabindex="-1"
        aria-hidden="true"
        .value=${options.colour}
        .disabled=${options.busy}
        @input=${(event: Event) => {
          event.stopPropagation();
          options.pick((event.target as HTMLInputElement).value);
        }}
      />
    </span>
    <wt-input
      name=${options.name}
      label=${options.codeLabel}
      ?hide-label=${options.compact ?? false}
      ?data-has-code=${options.code !== ""}
      .value=${live(options.code)}
      .hint=${options.code === "" ? options.defaultHint : ""}
      .error=${options.error}
      .disabled=${options.busy}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        const { value } = event.detail;
        options.type(value.trim() === "" ? "" : value);
      }}
      >${
        options.code !== ""
          ? html`<wt-button
              slot="end"
              variant="ghost"
              shape="round"
              aria-label=${options.clearLabel}
              ?disabled=${options.busy}
              @click=${(event: Event) => {
                const field = (event.currentTarget as HTMLElement).closest("wt-input");
                options.clear();
                field?.shadowRoot?.querySelector<HTMLElement>('[part="native"]')?.focus();
              }}
              ><wt-icon name="search-clear" aria-hidden="true"></wt-icon
            ></wt-button>`
          : nothing
      }</wt-input
    >
  </span>`;
}
