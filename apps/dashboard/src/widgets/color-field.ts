import { css, html, nothing, type TemplateResult } from "lit";
import { CATEGORY_PALETTE, trackIconTooltip } from "@waitron/ui";
import { isStoredColor } from "@waitron/shared";
import "@waitron/ui/src/components/wt-input.js";
import { fill, t } from "../i18n/t.js";

const PALETTE_HUES = [
  "red",
  "orange",
  "yellow",
  "green",
  "teal",
  "blue",
  "violet",
  "magenta",
] as const;

function swatchName(index: number): string {
  const hue = t(`editor.color.${PALETTE_HUES[Math.floor(index / 3)]!}`);
  const tone = index % 3;
  if (tone === 1) return hue;
  const name = fill(tone === 0 ? "editor.color.dark" : "editor.color.pale", {
    colour: hue.toLowerCase(),
  });
  return name.charAt(0).toUpperCase() + name.slice(1);
}

const BLACK = "#000000";
const PALETTE_GROUP_SIZE = CATEGORY_PALETTE.length / 2;
const PALETTE_GROUPS = [
  CATEGORY_PALETTE.slice(0, PALETTE_GROUP_SIZE),
  CATEGORY_PALETTE.slice(PALETTE_GROUP_SIZE),
];

/** A host adds these to its own styles: the field renders into the host's shadow root. */
export const colorFieldStyles = css`
  fieldset.color {
    display: grid;
    gap: var(--wt-space-2);
    border: none;
    margin: 0;
    padding: 0;
  }
  fieldset.color legend {
    padding: 0;
    font: inherit;
  }
  .color-options {
    display: grid;
    justify-items: start;
    gap: var(--wt-space-2);
  }
  .color-palette {
    position: relative;
    font-size: var(--wt-font-size-sm);
    padding-block-start: calc(1lh + 3 * var(--wt-space-1));
  }
  /* Each half holds four complete hues. They sit together as an 8 × 3 matrix when there is
     room, then wrap as two 4 × 3 blocks without splitting any hue's three tones. */
  .swatches {
    display: flex;
    flex-wrap: wrap;
    row-gap: var(--wt-space-2);
  }
  .swatch-group {
    display: grid;
    grid-template-rows: repeat(3, var(--wt-tap-min));
    grid-auto-flow: column;
    grid-auto-columns: var(--wt-tap-min);
  }
  .swatch {
    width: var(--wt-tap-min);
    height: var(--wt-tap-min);
    padding: var(--wt-space-1);
    border: 0;
    background: transparent;
    border-radius: var(--wt-radius-sm);
    cursor: pointer;
  }
  .swatch:not(.none) {
    padding: calc(var(--wt-space-1) - 2px);
    border: 2px solid transparent;
    border-radius: calc(var(--wt-radius-md) + 2px);
  }
  .swatch:not(.none).on {
    padding: var(--wt-space-1);
  }
  .swatch:not(.none) > .chip {
    display: block;
    width: 100%;
    height: 100%;
    border: 0;
    border-radius: calc((var(--wt-radius-sm) + var(--wt-radius-md)) / 2);
    forced-color-adjust: none;
  }
  .swatch.on:not(.none),
  .swatch.none.on {
    border-color: var(--wt-color-text);
  }
  .swatch > .icon-tooltip {
    position: absolute;
    inset-block-start: 0;
    inset-inline-start: 0;
    z-index: 4;
    display: none;
    padding: var(--wt-space-1) var(--wt-space-2);
    border-radius: var(--wt-radius-sm);
    background: var(--wt-color-text);
    color: var(--wt-color-surface);
    font-size: var(--wt-font-size-sm);
    white-space: nowrap;
  }
  .swatch:focus-visible:not([data-tooltip-hidden]) > .icon-tooltip {
    display: block;
  }
  @media (hover: hover) {
    .color-palette:hover:not(:has(.swatch:focus-visible))
      .swatch[data-name-hover]:not([data-tooltip-hidden])
      > .icon-tooltip {
      display: block;
    }
  }
  .swatch.none {
    display: inline-grid;
    grid-template-columns: auto auto;
    align-items: center;
    column-gap: var(--wt-space-2);
    width: auto;
    height: auto;
    min-width: var(--wt-tap-min);
    min-height: var(--wt-tap-min);
    padding: var(--wt-space-1) var(--wt-space-2);
    border: 2px solid var(--wt-color-border);
    background: var(--wt-color-surface);
    color: var(--wt-color-text);
    font-size: var(--wt-font-size-sm);
    text-align: start;
  }
  .swatch.none > :not(.chip) {
    grid-column: 1 / -1;
  }
  .swatch.none > .chip ~ :not(.chip) {
    grid-column: 2;
  }
  .chip {
    width: var(--wt-space-4);
    height: var(--wt-space-4);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-sm);
  }
  .note {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  /* Row named: a host's own label rule may stack its labels' contents. */
  .custom {
    display: inline-flex;
    flex-direction: row;
    align-items: center;
    gap: var(--wt-space-2);
    font-size: var(--wt-font-size-sm);
  }
  .custom input[type="color"] {
    width: var(--wt-tap-min);
    height: var(--wt-tap-min);
    padding: 0;
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-sm);
    cursor: pointer;
  }
  .custom input[type="color"].on {
    border: var(--wt-selected-ring);
  }
  /* Separate rules, never one selector list: Chromium drops a whole list that names
     ::-moz-color-swatch. */
  .custom input[type="color"]::-webkit-color-swatch-wrapper {
    padding: 0;
  }
  .custom input[type="color"]::-webkit-color-swatch {
    border: none;
  }
  .custom input[type="color"]::-moz-color-swatch {
    border: none;
  }
  /* A native colour input always holds a colour (an empty value reads back as #000000), so with
     none chosen it would paint black. */
  .custom input[type="color"].empty {
    background: transparent;
  }
  .custom input[type="color"].mistyped {
    background: repeating-linear-gradient(
      135deg,
      var(--wt-color-surface) 0 var(--wt-space-2),
      var(--wt-color-border) var(--wt-space-2) var(--wt-space-4)
    );
  }
  .custom input[type="color"].empty::-webkit-color-swatch {
    visibility: hidden;
  }
  .custom input[type="color"].empty::-moz-color-swatch {
    visibility: hidden;
  }
  .custom-row {
    display: flow-root;
  }
  /* The input box flows beside the well. Its error can use the whole row below it. */
  .custom-row > .custom {
    float: left;
    float: inline-start;
    margin-inline-end: var(--wt-space-2);
  }
  .custom-row > wt-input::part(field) {
    max-inline-size: 20ch;
  }
  .custom-row + .field-error:empty {
    display: none;
  }
  .field-error {
    color: var(--wt-color-danger);
  }
`;

function clearHoverName(palette: Element): void {
  palette.querySelector("[data-name-hover]")?.removeAttribute("data-name-hover");
}

function trackSwatchName(event: Event): void {
  const swatch = event.currentTarget as HTMLButtonElement;
  clearHoverName(swatch.closest(".color-palette")!);
  swatch.setAttribute("data-name-hover", "");
  trackIconTooltip(event);
}

function leaveSwatchName(event: Event): void {
  const swatch = event.currentTarget as HTMLButtonElement;
  // Escape can hide the name under the pointer while the pointer stays inside the palette.
  if (swatch.hasAttribute("data-tooltip-hidden")) swatch.removeAttribute("data-name-hover");
  trackIconTooltip(event);
}

export interface ColorFieldOptions {
  /** A hex colour, or null for none. */
  color: string | null;
  busy: boolean;
  error: string;
  /** The custom colour input's `name`. */
  name: string;
  /** When the custom colour reaches `change`: on each `input` as the person picks (the default), or
   * only on the input's `change`, once they settle on one. */
  customEvent?: "input" | "change";
  errorId: string;
  change: (color: string | null) => void;
  /** Replaces "Colour" as the legend and the radio group's name. */
  legend?: string;
  /** Replaces the no-colour choice's label and chip; choosing it still reports null. */
  noneChoice?: { label: string; chip: string | null; describeChip?: boolean };
  codeInvalid?: boolean;
  /** A text field beside the custom input holding the colour as typed. */
  code?: {
    name: string;
    label: string;
    value: string;
    error: string;
    change(text: string): void;
  };
}

/**
 * A "no colour" choice and the palette as one radio group, and a custom colour input beside it.
 * The custom input's selection is shown by its ring alone: a colour input may take no role (ARIA in
 * HTML, `input type=color`), so it cannot join the radio group.
 */
export function colorField(options: ColorFieldOptions): TemplateResult {
  const { color, busy, error, name, errorId, change, customEvent = "input" } = options;
  const { noneChoice, code, codeInvalid } = options;
  // Without a code field, offer black directly because the empty picker already holds it.
  const blackSwatch = code === undefined;
  const chip = isStoredColor(noneChoice?.chip) ? noneChoice.chip : null;
  const describeChip = chip !== null && noneChoice?.describeChip;
  const labelId = `${name}-none-label`;
  const descriptionId = `${name}-none-value`;
  const legend = options.legend ?? t("editor.color");
  const swatch = (value: string, label: string) =>
    html`<button
      type="button"
      class="swatch ${color === value ? "on" : ""}"
      role="radio"
      aria-checked=${color === value}
      aria-label=${label}
      data-color=${value}
      .disabled=${busy}
      @pointerenter=${trackSwatchName}
      @pointerleave=${leaveSwatchName}
      @focus=${trackIconTooltip}
      @blur=${trackIconTooltip}
      @click=${(event: Event) => {
        event.stopPropagation();
        change(value);
      }}
    >
      <span class="chip" aria-hidden="true" style=${`background:${value}`}></span
      ><span class="icon-tooltip" aria-hidden="true">${label}</span>
    </button>`;
  const custom = html`<label class="custom"
    >${t("editor.color_custom")}
    <input
      type="color"
      class=${
        codeInvalid
          ? "empty mistyped"
          : color === null
            ? "empty"
            : (blackSwatch && color === BLACK) ||
                (CATEGORY_PALETTE as readonly string[]).includes(color)
              ? ""
              : "on"
      }
      name=${name}
      aria-invalid=${error ? "true" : "false"}
      aria-describedby=${errorId}
      .value=${color ?? BLACK}
      .disabled=${busy}
      @input=${(event: Event) => {
        event.stopPropagation();
        if (customEvent === "input") change((event.target as HTMLInputElement).value);
      }}
      @change=${(event: Event) => {
        if (customEvent !== "change") return;
        event.stopPropagation();
        change((event.target as HTMLInputElement).value);
      }}
  /></label>`;
  return html`<fieldset class="color">
    <legend>${legend}</legend>
    <div class="color-options" role="radiogroup" aria-label=${legend}>
      <button
        type="button"
        class="swatch none ${color === null ? "on" : ""}"
        role="radio"
        aria-checked=${color === null}
        aria-labelledby=${labelId}
        aria-describedby=${describeChip ? descriptionId : nothing}
        data-color=""
        .disabled=${busy}
        @click=${(event: Event) => {
          event.stopPropagation();
          change(null);
        }}
      >
        ${chip ? html`<span class="chip" aria-hidden="true" style=${`background:${chip}`}></span>` : nothing}
        <span id=${labelId}>${noneChoice?.label ?? t("editor.color_none")}</span>
        ${describeChip ? html`<span id=${descriptionId} hidden>${chip}</span>` : nothing}
      </button>
      <div
        class="color-palette"
        @pointerleave=${(event: Event) => clearHoverName(event.currentTarget as Element)}
      >
        <div class="swatches">
          ${PALETTE_GROUPS.map(
            (group, half) =>
              html`<div class="swatch-group">
                ${group.map((value, index) => swatch(value, swatchName(half * PALETTE_GROUP_SIZE + index)))}
              </div>`,
          )}
          ${blackSwatch ? swatch(BLACK, t("editor.color_black")) : nothing}
        </div>
      </div>
    </div>
    ${code ? html`<div class="custom-row">${custom}${codeInput(code, busy)}</div>` : custom}
    <span class="field-error" id=${errorId}>${error || nothing}</span>
  </fieldset>`;
}

function codeInput(code: NonNullable<ColorFieldOptions["code"]>, busy: boolean): TemplateResult {
  return html`<wt-input
    name=${code.name}
    label=${code.label}
    hide-label
    placeholder="#"
    .value=${code.value}
    .error=${code.error}
    .disabled=${busy}
    @wt-change=${(event: CustomEvent<{ value: string }>) => {
      event.stopPropagation();
      code.change(event.detail.value);
    }}
  ></wt-input>`;
}

/** A host adds these, after `baseStyles`, whose `:focus-visible` ring the picker keeps. */
export const colourValueStyles = css`
  .colour-value {
    display: flex;
    align-items: baseline;
    gap: var(--wt-space-2);
    min-width: 0;
  }
  .colour-value > wt-input {
    flex: 0 1 auto;
    min-width: 0;
  }
  /* A #rrggbb code's seven characters, the field's own padding, and a little room; the ch is
     this element's own font's. */
  .colour-value > wt-input::part(field) {
    flex: none;
    width: calc(7ch + 2 * var(--wt-space-3) + var(--wt-space-1));
    font-family: var(--wt-font-family-mono);
    font-size: var(--wt-text-control-font-size);
  }
  .colour-value input[type="color"] {
    flex: none;
    align-self: flex-start;
    margin-block-start: calc((var(--wt-tap-min) - var(--wt-space-6)) / 2);
    width: var(--wt-space-6);
    height: var(--wt-space-6);
    padding: 0;
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-sm);
    cursor: pointer;
  }
  .colour-value input[type="color"]::-webkit-color-swatch-wrapper {
    padding: 0;
  }
  .colour-value input[type="color"]::-webkit-color-swatch {
    border: none;
  }
  .colour-value input[type="color"]::-moz-color-swatch {
    border: none;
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
  /** The code field's label, not drawn. */
  codeLabel: string;
  error: string;
  busy: boolean;
  pick(colour: string): void;
  type(text: string): void;
}

/** One colour as a picker and a code field, with no palette. */
export function colourValueField(options: ColourValueOptions): TemplateResult {
  return html`<span class="colour-value"
    ><input
      type="color"
      name=${options.pickerName}
      aria-label=${options.label}
      .value=${options.colour}
      .disabled=${options.busy}
      @input=${(event: Event) => {
        event.stopPropagation();
        options.pick((event.target as HTMLInputElement).value);
      }}
    />${codeInput(
      {
        name: options.name,
        label: options.codeLabel,
        value: options.code,
        error: options.error,
        change: options.type,
      },
      options.busy,
    )}</span
  >`;
}
