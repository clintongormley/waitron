import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { fontPicker, readFont } from "./font-picker.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-lozenge.js";
import "@waitron/ui/src/components/wt-number-stepper.js";
import {
  TEXT_SIZE_KEYS,
  TEXT_WEIGHTS,
  TEXT_WEIGHT_KEYS,
  TYPEFACES,
  drawnSize,
  drawnTextSize,
  isTextWarning,
  isUploadedTypeface,
  textNotes,
  type DerivedTheme,
  type TextSizeKey,
  type TextWeight,
  type TextWeightKey,
  type Typeface,
} from "@waitron/ui-core/theme";
import { WAITRON_DEFAULTS } from "@waitron/ui-core/theme/waitron";
import { fill, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { textTouched, type LookDraft, type TextField } from "./look-draft.js";
import { fixLineStyles } from "./fix-line-styles.js";
import {
  textAtStep,
  textFieldName,
  textFixLabel,
  textLargerLine,
  textWarningLine,
} from "./theme-words.js";

export type TextAction =
  | { kind: "family"; family: Typeface; upload?: LookDraft["upload"] }
  | { kind: "size"; key: TextSizeKey; text: string }
  | { kind: "weight"; key: TextWeightKey; weight: TextWeight }
  | { kind: "worked-out"; field: TextField }
  | { kind: "fix"; key: TextSizeKey; px: number };

const decreaseLabel = (label: string) => fill("action.decrease", { label });
const increaseLabel = (label: string) => fill("action.increase", { label });

const WORKED_OUT_WORDS = {
  family: "appearance.use_worked_out_typeface",
  size: "appearance.use_worked_out_size",
  weight: "appearance.use_worked_out_weight",
} as const;

const isTypeface = (value: string): value is Typeface =>
  (TYPEFACES as readonly string[]).includes(value);

function asWeight(value: string): TextWeight | undefined {
  return TEXT_WEIGHTS.find((weight) => String(weight) === value);
}

/** Advanced's Text rows: the typeface, the four sizes and the three weights. */
@customElement("dashboard-theme-text")
export class ThemeTextRows extends LitElement {
  static override styles = [
    baseStyles,
    fixLineStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .table {
        container-type: inline-size;
        display: grid;
      }
      .row {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--wt-space-1);
        padding-block: var(--wt-space-1);
        border-bottom: 1px solid var(--wt-color-border);
      }
      .name {
        font-weight: var(--wt-font-weight-bold);
      }
      .value {
        display: grid;
        justify-items: start;
        min-width: 0;
      }
      .typeface::part(value) {
        text-wrap: wrap;
        overflow-wrap: anywhere;
      }
      .value.hand wt-number-stepper::part(field),
      .value.hand wt-combobox::part(field) {
        font-weight: var(--wt-font-weight-bold);
      }
      /* By baseline, not centre: a control's error grows its host downwards, and its baseline is
         still the text in its box. */
      .line {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: var(--wt-space-2);
        min-width: 0;
      }
      .size {
        display: inline-flex;
        align-items: baseline;
        gap: var(--wt-space-2);
      }
      /* The stepper keeps its box's width while it shows an error, so "px" and the tag stay beside
         the box. */
      .size > wt-number-stepper {
        width: var(--wt-stepper-field-width);
      }
      .status {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-normal);
        white-space: nowrap;
      }
      wt-button.link::part(button) {
        font-weight: var(--wt-font-weight-normal);
        text-decoration: underline;
      }
      wt-button.link.flush::part(button) {
        padding-inline: 0;
      }
      .notes {
        grid-column: 1 / -1;
        display: grid;
        gap: var(--wt-space-2);
        min-width: 0;
      }
      .upload {
        display: grid;
        gap: var(--wt-space-3);
        padding-bottom: var(--wt-space-2);
      }
      .upload p {
        margin: 0;
        font-size: var(--wt-font-size-md);
        color: var(--wt-color-text);
      }
      .notes:empty {
        display: none;
      }
      .step {
        margin: 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .notes > .warning,
      .note {
        margin: 0;
      }
      .note {
        color: var(--wt-color-text-muted);
      }
      @container (min-width: 600px) {
        .row {
          /* The name column of Advanced's colour rows (1 : 1.5 : 1.5 between two gaps). */
          grid-template-columns: calc((100% - 2 * var(--wt-space-4)) / 4) minmax(0, 1fr);
          align-items: start;
          column-gap: var(--wt-space-4);
        }
        .name {
          display: flex;
          align-items: center;
          min-height: var(--wt-tap-min);
          font-weight: var(--wt-font-weight-normal);
        }
        .upload wt-file-input {
          width: 186px;
        }
        .notes {
          grid-column: 2;
        }
      }
    `,
  ];

  @property({ attribute: false }) draft!: LookDraft;
  @property({ attribute: false }) derived!: DerivedTheme;
  @property({ attribute: false }) errors: Readonly<Partial<Record<TextField, string>>> = {};
  @property({ type: Boolean }) busy = false;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  #send(detail: TextAction): void {
    if (
      detail.kind === "family" ||
      (detail.kind === "worked-out" && detail.field === "text.family")
    ) {
      this.#request++;
      this.fontError = "";
    }
    this.dispatchEvent(
      new CustomEvent<TextAction>("text-change", { detail, bubbles: true, composed: true }),
    );
  }

  #status(field: TextField, hand: boolean): TemplateResult {
    const row = field.slice("text.".length);
    return hand
      ? html`<wt-lozenge tone="current" data-test="text-status-${row}"
          >${t("appearance.set_by_hand")}</wt-lozenge
        >`
      : html`<span class="status" data-test="text-status-${row}"
          >${t("appearance.worked_out")}</span
        >`;
  }

  #workedOut(field: TextField, part: keyof typeof WORKED_OUT_WORDS): TemplateResult {
    const words = t(WORKED_OUT_WORDS[part]);
    return html`<wt-button
      data-test="text-worked-out-${field.slice("text.".length)}"
      class="link flush"
      variant="ghost"
      size="sm"
      aria-label=${fill("appearance.hand_action", { action: words, value: textFieldName(field) })}
      ?disabled=${this.busy}
      @click=${() => this.#send({ kind: "worked-out", field })}
      >${words}</wt-button
    >`;
  }

  #row(
    field: TextField,
    part: keyof typeof WORKED_OUT_WORDS,
    control: TemplateResult,
    notes: TemplateResult | typeof nothing = nothing,
  ): TemplateResult {
    const hand = textTouched(this.draft, field);
    return html`<div class="row" data-test="text-row-${field.slice("text.".length)}">
      <span class="name">${textFieldName(field)}</span>
      <div class="value ${hand ? "hand" : ""}">
        <span class="line">${control}${this.#status(field, hand)}</span>
        ${hand ? this.#workedOut(field, part) : nothing}
      </div>
      <div class="notes">${notes}</div>
    </div>`;
  }

  @state() private fontError = "";
  #request = 0;
  #face?: FontFace;

  override disconnectedCallback(): void {
    this.#request++;
    this.#releaseFont();
    super.disconnectedCallback();
  }

  #releaseFont() {
    if (this.#face) document.fonts.delete(this.#face);
    this.#face = undefined;
  }

  override updated() {
    if (!this.isConnected) return;
    const family = this.draft.choices.text.family;
    if (family === this.#face?.family) return;
    this.#releaseFont();
    if (!isUploadedTypeface(family)) return;
    const { upload, themeId } = this.draft;
    if (!upload && !themeId) return;
    const face =
      upload?.face ??
      new FontFace(
        family,
        `url("/management-api/themes/${encodeURIComponent(themeId!)}/fonts/${family.slice(5)}.woff2")`,
      );
    this.#face = face;
    document.fonts.add(face);
    // A saved preview can fail offline. Only a file picked here gets a file error.
    void face.load().catch(() => undefined);
  }

  async #pick(file?: File) {
    const request = ++this.#request;
    this.fontError = "";
    if (!file) return;
    const result = await readFont(file, (hash) => "font-" + hash);
    if (this.#request !== request || !this.isConnected) return;
    if ("error" in result) {
      this.fontError = result.error;
      return;
    }
    const { base64, face } = result;
    this.#send({ kind: "family", family: `font-${result.hash}`, upload: { file, base64, face } });
  }

  #family(): TemplateResult {
    const field = "text.family";
    const family = this.draft.choices.text.family;
    const uploaded = isUploadedTypeface(family);
    const options: { value: string; label: string }[] = TYPEFACES.map((value) => ({
      value,
      label: t(`appearance.typeface.${value}`),
    }));
    if (uploaded)
      options.push({
        value: family,
        label: this.draft.fontName ?? t("appearance.typeface.uploaded"),
      });
    return this.#row(
      field,
      "family",
      html`<wt-combobox
        class="typeface"
        name=${field}
        label=${textFieldName(field)}
        hide-label
        search="never"
        stable-width
        .options=${options}
        .value=${this.draft.choices.text.family ?? "system"}
        .error=${this.errors[field] ?? ""}
        ?disabled=${this.busy}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          if (isTypeface(event.detail.value)) {
            this.#send({ kind: "family", family: event.detail.value });
          }
        }}
      ></wt-combobox>`,
      html`<div class="upload">
        ${fontPicker({
          name: "fontFile",
          label: t("appearance.typeface.upload"),
          hasFont: uploaded,
          file: this.draft.upload?.file,
          error: this.fontError,
          disabled: this.busy,
          onPick: (file) => void this.#pick(file),
        })}
        <p>${t("appearance.typeface.license")}</p>
      </div>`,
    );
  }

  #size(key: TextSizeKey): TemplateResult {
    const field = `text.size.${key}` as const;
    const { choices, textCodes } = this.draft;
    const own = drawnTextSize({ text: {}, textScale: 100 }, key, WAITRON_DEFAULTS);
    const step =
      choices.textScale === 100
        ? nothing
        : html`<p class="step" data-test="text-step-size.${key}">
            ${textAtStep(choices.textScale, drawnTextSize(choices, key, WAITRON_DEFAULTS))}
          </p>`;
    return this.#row(
      field,
      "size",
      html`<span class="size"
        ><wt-number-stepper
          name=${field}
          label=${fill("appearance.text_px_label", { name: textFieldName(field) })}
          hide-label
          .min=${8}
          .max=${40}
          .decreaseLabel=${decreaseLabel}
          .increaseLabel=${increaseLabel}
          .value=${textCodes[key] ?? String(choices.text.size?.[key] ?? own)}
          .error=${this.errors[field] ?? ""}
          ?disabled=${this.busy}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            this.#send({ kind: "size", key, text: event.detail.value });
          }}
        ></wt-number-stepper
        ><span aria-hidden="true">${t("appearance.px")}</span></span
      >`,
      html`${step}${this.#sizeCheck(key)}`,
    );
  }

  #fixButton(key: TextSizeKey, px: number): TemplateResult {
    const scale = this.draft.choices.textScale;
    const label = textFixLabel(px, scale, drawnSize(px, scale));
    return html`<p class="fixed">
      <wt-button
        data-test="text-fix-size.${key}"
        size="sm"
        aria-label=${fill("appearance.hand_action", {
          action: label,
          value: textFieldName(`text.size.${key}`),
        })}
        ?disabled=${this.busy}
        @click=${() => this.#send({ kind: "fix", key, px })}
        >${label}</wt-button
      >
    </p>`;
  }

  #sizeCheck(key: TextSizeKey): TemplateResult | typeof nothing {
    const { choices } = this.draft;
    const warning = this.derived.warnings
      .filter(isTextWarning)
      .find((w) => w.field === `text.size.${key}`);
    if (warning !== undefined) {
      return html`<p class="warning">
          <wt-icon name="warning"></wt-icon
          ><span data-test="text-warning-size.${key}">${textWarningLine(warning, choices)}</span>
        </p>
        ${this.#fixButton(key, warning.fix)}`;
    }
    const note = textNotes(choices, WAITRON_DEFAULTS).find((n) => n.key === key);
    if (note === undefined) return nothing;
    return html`<p class="note">
        <span data-test="text-note-size.${key}">${textLargerLine(key, note.drawn)}</span>
      </p>
      ${this.#fixButton(key, note.fix)}`;
  }

  #weight(key: TextWeightKey): TemplateResult {
    const field = `text.weight.${key}` as const;
    const own = WAITRON_DEFAULTS.structure[`--wt-font-weight-${key}`];
    return this.#row(
      field,
      "weight",
      html`<wt-combobox
        name=${field}
        label=${textFieldName(field)}
        hide-label
        search="never"
        stable-width
        .options=${TEXT_WEIGHTS.map((weight) => ({ value: String(weight), label: String(weight) }))}
        .value=${String(this.draft.choices.text.weight?.[key] ?? own)}
        .error=${this.errors[field] ?? ""}
        ?disabled=${this.busy}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          const weight = asWeight(event.detail.value);
          if (weight !== undefined) this.#send({ kind: "weight", key, weight });
        }}
      ></wt-combobox>`,
    );
  }

  override render() {
    return html`<div class="table">
      ${this.#family()} ${TEXT_SIZE_KEYS.map((key) => this.#size(key))}
      ${TEXT_WEIGHT_KEYS.map((key) => this.#weight(key))}
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-theme-text": ThemeTextRows;
  }
}
