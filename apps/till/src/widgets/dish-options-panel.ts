import { styleMap } from "lit/directives/style-map.js";
import type { OrderSheetInsets } from "../screens/table-action-panel-placement.js";
import { css, html, nothing } from "lit";
import { sheetBackdropStyles } from "@waitron/ui/src/components/menu-sheet-styles.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-dish-facts.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-stepper.js";
import { PORTIONS_AT_ONCE } from "@waitron/shared";
import type { LeaveReason } from "@waitron/ui";
import { fill, t } from "../i18n/t.js";
import type { TillProduct } from "../api/menu-api.js";
import { setMenuPrice } from "./set-menu-presentation.js";
import { dishChoiceGroupStyles } from "./dish-choice-groups.js";
import { dishOptionsRecordedStyles } from "./dish-options-recorded.js";
import { trackDialog } from "./track-dialog.js";

/**
 * The full screen a dish's options are chosen on, adding it or editing a row. A render helper rather than a
 * custom element, as `line-extras-editor.ts` is, so the fields stay in the picker's own shadow root:
 * the picker owns every choice, the leave check and the confirm.
 */
export interface DishOptionsPanelProps {
  open: boolean;
  orderSheetInsets?: OrderSheetInsets;
  heading: string;
  subtitle: string;
  beforeClose: ((reason: LeaveReason) => Promise<boolean>) | undefined;
  onBack: (event: Event) => void;
  onClosed: (event: Event) => void;
  /** The groups, one under another, with any refusal that keeps Add shut. */
  choices: unknown;
  /** No note field when absent, as on a row that can no longer change. */
  note?: string;
  onNoteChange: (note: string) => void;
  /** What an opened row shows under its note: its amount, course and tools. */
  afterNote?: unknown;
  facts?: unknown;
  /** Makes the body unusable while the host cannot take a change. */
  inert?: boolean;
  /** What the foot shows before Add, such as a quantity stepper. */
  beforeAdd?: unknown;
  remove?: { disabled: boolean; run: () => void };
  /** When absent, the foot is left out. */
  addLabel?: string;
  addDisabled: boolean;
  addVariant: "primary" | "secondary";
  onAdd: (event: Event) => void;
}

export const dishOptionsPanelStyles = [
  dishChoiceGroupStyles,
  dishOptionsRecordedStyles,
  css`
    wt-dialog[data-order-sheet] {
      --wt-dialog-surface: transparent;
    }

    wt-dialog[data-order-sheet]::part(dialog) {
      box-shadow: none;
    }

    wt-dialog[data-order-sheet]::part(dialog)::backdrop {
      ${sheetBackdropStyles}
      padding-inline-end: var(--dish-options-end-inset);
    }

    wt-dialog[data-order-sheet]::part(body) {
      display: grid;
      grid-template-rows: minmax(0, 1fr);
      align-items: end;
      padding-inline-end: var(--dish-options-end-inset);
    }

    .dish-options-panel[rising] {
      inline-size: 100%;
      block-size: auto;
      max-block-size: 100%;
    }

    /* On a screen wider than a form, the choices, the note, the message and the foot's controls
       keep to one centred column of form width. The body and the foot both measure from the
       panel's width, not the scrolling body's, so a scrollbar that takes room shortens only the
       body's end. */
    .dish-options-panel {
      container-type: inline-size;
      --dish-options-margin: max(0px, (100cqi - var(--wt-form-max-width)) / 2);
      --dish-options-edge: calc(
        var(--dish-options-margin) + var(--dish-options-inset, var(--wt-space-3))
      );
    }

    .dish-options-panel[data-draft] {
      --dish-options-inset: var(--wt-menu-row-padding-start);
    }

    [data-draft]
      :is(
        .choice-heading,
        .choice-tiles,
        .dish-facts-text,
        .dish-facts-chips,
        .dish-options-details
      ) {
      padding-inline: var(--dish-options-inset);
    }

    .draft-options-header {
      margin-inline: var(--dish-options-edge);
    }

    /* Align the painted chevron with the name while keeping the whole Back target. */
    .draft-options-header wt-top-bar {
      margin-inline-start: calc(var(--wt-space-3) / 2 - var(--dish-options-inset));
    }

    .draft-options-header wt-top-bar::part(bar) {
      background: transparent;
      border-block-end: 0;
    }

    .draft-options-header wt-top-bar::part(heading) {
      display: none;
    }

    .draft-options-header wt-dish-facts {
      --wt-menu-row-padding-start: 0px;
    }

    [data-remove-draft] {
      flex: 1;
      --wt-action-text: var(--wt-color-danger);
    }

    .dish-options-body {
      --wt-dish-note-height: calc(var(--wt-tap-min) + var(--wt-space-2));
      max-inline-size: var(--wt-form-max-width);
      margin-inline-start: var(--dish-options-margin);
    }

    /* A field the keyboard brings into view stops this far above the foot rather than against it. */
    .dish-options-panel::part(body) {
      scroll-padding-block-end: var(--wt-space-3);
    }

    /* An outlined field is --wt-tap-min tall; the frame's note is 52. */
    .dish-options-note {
      display: block;
      margin: var(--wt-space-4) var(--wt-space-3) 0;
      --wt-tap-min: var(--wt-dish-note-height);
    }

    [data-draft] .dish-options-note {
      margin: 0 var(--dish-options-inset);
    }

    /* A note at the end needs room to scroll clear of the footer when the keyboard opens. */
    .dish-options-note:last-child {
      margin-block-end: var(--wt-space-3);
    }

    .dish-options-foot {
      --wt-foot-padding-inline: var(--dish-options-edge);
      --wt-foot-padding-bottom: calc(var(--wt-space-5) - var(--wt-space-1) / 2);
    }

    .dish-options-foot::part(footer) {
      padding-block-start: var(--wt-space-1);
      border-block-start: 0;
      box-shadow: 0 calc(-1 * var(--wt-space-1)) var(--wt-space-3)
        var(--wt-color-menu-sheet-edge-shadow);
    }

    .dish-options-foot .dish-options-quantity {
      align-self: center;
    }

    .dish-options-foot .confirm {
      flex: 1;
    }

    .dish-options-body > .refusal {
      margin-inline: var(--wt-space-4);
    }

    .dish-options-body > .allergen-removal {
      margin-inline: var(--wt-space-3);
    }

    .dish-options-details {
      display: flex;
      flex-direction: column;
      padding: 0 var(--wt-space-3) var(--wt-space-4);
    }

    .dish-options-details:not(:last-child) {
      padding-block-end: 0;
    }

    .dish-options-details > :not(slot),
    .dish-options-details > slot::slotted(:not([hidden])) {
      margin-block: var(--wt-space-3) 0;
    }

    /* Text starts where the headings' text does; a boxed field keeps the note's edge. */
    .dish-options-details > .refusal,
    .dish-options-details > .retained-extras {
      padding-inline: var(--wt-space-1);
    }

    .dish-options-body > .dish-options-details > .min-quantity-action {
      margin-block-start: calc(var(--wt-space-3) - var(--wt-space-2));
    }
  `,
];

/** The note field holds one line, which would join a saved note's lines; a saved note is kept
 * whole until staff type into it. A single "/" never makes the note longer than the server's limit
 * allowed it to be saved. */
export const noteOnOneLine = (note: string) => note.replace(/\s*[\r\n]+\s*/g, "/");

/** The note's `maxlength` matches the server's 200-character note limit. */
export function renderDishOptionsPanel(props: DishOptionsPanelProps) {
  const { start, end } = props.orderSheetInsets ?? { start: 0, end: 0 };
  const editingDraft = props.remove !== undefined;
  const rising = start > 0 || editingDraft;
  return html`<wt-dialog
    ${trackDialog()}
    .open=${props.open}
    .fullScreen=${true}
    .panelInset=${start}
    ?data-order-sheet=${rising}
    style=${styleMap({ "--dish-options-end-inset": rising ? `${end}px` : undefined })}
    .beforeClose=${props.beforeClose}
    .ariaLabel=${props.heading}
    @wt-close=${props.onClosed}
  >
    <wt-full-screen-panel
      class="dish-options-panel"
      ?data-draft=${editingDraft}
      ?rising=${rising}
      .bodyLabel=${props.heading}
    >
      <section slot="header" class=${editingDraft ? "draft-options-header" : ""}>
        <wt-top-bar
          .heading=${editingDraft ? "" : props.heading}
          .subtitle=${editingDraft ? "" : props.subtitle}
          .backLabel=${t("action.back")}
          back-icon="chevron-left"
          @wt-back=${props.onBack}
        ></wt-top-bar>
        ${
          editingDraft
            ? html`<wt-dish-facts .heading=${props.heading} .subtitle=${props.subtitle}>
                <div slot="heading-control">${props.beforeAdd ?? nothing}</div>
              </wt-dish-facts>`
            : nothing
        }
      </section>
      <div class="dish-options-body" ?inert=${props.inert ?? false}>
        ${props.choices}
        ${
          editingDraft && props.note !== undefined
            ? html`<div class="choice-heading" aria-hidden="true">
                <span class="choice-heading-name">${t("line.note.button")}</span>
              </div>`
            : nothing
        }
        ${
          props.note === undefined
            ? nothing
            : html`<wt-input
                class="dish-options-note"
                data-test="line-note"
                name="note"
                variant="outlined"
                dashed
                maxlength="200"
                .label=${t("line.note.kitchen")}
                placeholder=${t("line.note.kitchen")}
                .value=${noteOnOneLine(props.note)}
                @wt-change=${(event: CustomEvent<{ value: string }>) => {
                  event.stopPropagation();
                  props.onNoteChange(event.detail.value);
                }}
                ><wt-icon slot="start" name="pencil" aria-hidden="true"></wt-icon
              ></wt-input>`
        }
        ${
          props.afterNote === undefined
            ? nothing
            : html`<div class="dish-options-details">${props.afterNote}</div>`
        }
        ${props.facts ?? nothing}
      </div>
      ${
        props.addLabel === undefined
          ? nothing
          : html`<section slot="footer">
              <wt-foot-button-bar class="dish-options-foot" layout="row">
                ${
                  editingDraft
                    ? html`<wt-button
                        data-remove-draft
                        variant="secondary"
                        ?disabled=${props.remove?.disabled}
                        @click=${props.remove?.run}
                        >${t("action.remove")}</wt-button
                      >`
                    : (props.beforeAdd ?? nothing)
                }
                <wt-button
                  class="confirm"
                  variant=${props.addVariant}
                  ?disabled=${props.addDisabled}
                  @click=${props.onAdd}
                  >${props.addLabel}</wt-button
                >
              </wt-foot-button-bar>
            </section>`
      }
    </wt-full-screen-panel>
  </wt-dialog>`;
}

/** How many of the dish one Add sends, from 1 to the most one write may add; an opened row's
 * `max` is never below its own count, so opening it changes nothing. */
export function renderPortionStepper(props: {
  value: number;
  label: string;
  max?: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  return html`<wt-stepper
    class="dish-options-quantity"
    .label=${props.label}
    .value=${props.value}
    .disabled=${props.disabled}
    .min=${1}
    .max=${props.max ?? PORTIONS_AT_ONCE}
    .decreaseLabel=${(name: string) => fill(t("action.decrease"), { label: name })}
    .increaseLabel=${(name: string) => fill(t("action.increase"), { label: name })}
    @wt-change=${(event: CustomEvent<{ value: number }>) => {
      event.stopPropagation();
      props.onChange(event.detail.value);
    }}
  ></wt-stepper>`;
}

/** A set menu's dish carries its supplement as its price, as the folder shows it. */
export function setMenuDishSubtitle(product: TillProduct): string {
  const prices = product.variants?.length
    ? product.variants.map((variant) => variant.unitPrice)
    : [product.unitPrice];
  return [...new Set(prices)].map((price) => setMenuPrice(price, "set_menu.included")).join(" / ");
}
