import { css, html, nothing } from "lit";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-stepper.js";
import { PORTIONS_AT_ONCE } from "@waitron/shared";
import { formatDecimalInput, formMessage, formMessageStyles, type LeaveReason } from "@waitron/ui";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { TillProduct } from "../api/menu-api.js";
import type { LineSelection } from "../state/working-order.js";
import { optionAnswers } from "./option-snapshot.js";
import { setMenuPrice } from "./set-menu-presentation.js";
import { quantityLabel } from "../state/order-line.js";
import { soldByTheUnit } from "./product-name.js";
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
  /** The dish's declarations, last. */
  facts?: unknown;
  /** Makes the body unusable while the host cannot take a change. */
  inert?: boolean;
  /** What the foot shows before Add, such as a quantity stepper. */
  beforeAdd?: unknown;
  /** No Add or Save when absent: the foot is left out and only × leaves. */
  addLabel?: string;
  addDisabled: boolean;
  addVariant: "primary" | "secondary";
  onAdd: (event: Event) => void;
  /** The form's one message about a failed Save, on its own line above the foot's buttons. */
  footError?: string;
}

export const dishOptionsPanelStyles = [
  dishChoiceGroupStyles,
  dishOptionsRecordedStyles,
  formMessageStyles,
  css`
    .dish-options-body {
      --wt-dish-note-height: calc(var(--wt-tap-min) + var(--wt-space-2));
    }

    /* A field the keyboard brings into view stops this far above the foot rather than against it. */
    .dish-options-panel::part(body) {
      scroll-padding-block-end: var(--wt-space-3);
    }

    /* An outlined field is --wt-tap-min tall; the frame's note is 52. */
    .dish-options-note {
      display: block;
      margin: var(--wt-space-4) var(--wt-space-3) var(--wt-space-3);
      --wt-tap-min: var(--wt-dish-note-height);
    }

    /* Frame f 1's foot: 4 above the buttons, 22 below, 12 at the sides, and a soft shadow above
       instead of a line, from the shadow colour the menu sheet's edge already uses. */
    .dish-options-foot {
      --wt-foot-padding-inline: var(--wt-space-3);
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

    /* The note's side margins, so the row's tools line up with it, and its bottom margin as the
       one gap between the sections under it. */
    .dish-options-details {
      display: flex;
      flex-direction: column;
      gap: var(--wt-space-3);
      padding: 0 var(--wt-space-3) var(--wt-space-4);
    }

    /* With no note above them, the sections keep the gap the note's margin gives them. */
    .dish-options-details:first-child,
    :not(.dish-options-note) + .dish-options-details {
      padding-block-start: var(--wt-space-3);
    }

    .dish-options-details:not(:last-child) {
      padding-block-end: 0;
    }

    .dish-options-body > .dish-options-details > * {
      margin-block: 0;
    }

    /* Text starts where the headings' text does; a boxed field keeps the note's edge. */
    .dish-options-details > .refusal,
    .dish-options-details > .retained-extras {
      padding-inline: var(--wt-space-1);
    }

    .dish-options-body > .dish-options-details > .min-quantity-action {
      margin-block-start: calc(-1 * var(--wt-space-2));
    }

    .dish-options-error {
      padding-inline: var(--wt-space-3);
    }

    .dish-options-error .form-message {
      margin: var(--wt-space-2) 0;
    }
  `,
];

/** The note field holds one line, which would join a saved note's lines; a saved note is kept
 * whole until staff type into it. */
const noteOnOneLine = (note: string) => note.replace(/\s*[\r\n]+\s*/g, " / ");

/** The note's `maxlength` matches the server's 200-character note limit. */
export function renderDishOptionsPanel(props: DishOptionsPanelProps) {
  return html`<wt-dialog
    ${trackDialog()}
    .open=${props.open}
    .fullScreen=${true}
    .beforeClose=${props.beforeClose}
    .ariaLabel=${props.heading}
    @wt-close=${props.onClosed}
  >
    <wt-full-screen-panel class="dish-options-panel" .bodyLabel=${props.heading}>
      <section slot="header">
        <wt-top-bar
          .heading=${props.heading}
          .subtitle=${props.subtitle}
          .closeLabel=${t("table.submitted_close")}
          @wt-back=${props.onBack}
        ></wt-top-bar>
      </section>
      <div class="dish-options-body" ?inert=${props.inert ?? false}>
        ${props.choices}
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
              <div class="dish-options-error">${formMessage(props.footError ?? "")}</div>
              <wt-foot-button-bar class="dish-options-foot" layout="row">
                ${props.beforeAdd ?? nothing}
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

/** What a row that can no longer change shows of itself: its count, picks, answers and note. */
export function renderRecordedLine(
  product: TillProduct,
  quantity: string,
  selection: LineSelection | undefined,
) {
  const amount = soldByTheUnit(product)
    ? formatDecimalInput(quantity, currentLocale())
    : quantityLabel({ product, quantity });
  return html`<p>${t("table.split_quantity")}: ${amount}</p>
    ${(selection?.extras ?? []).map((extra) => html`<p>${extra.name} ×${extra.quantity}</p>`)}
    ${
      selection?.optionSnapshots !== undefined
        ? optionAnswers(selection.optionSnapshots, { reads: "staff" }).map(
            (answer) => html`<p>${answer}</p>`,
          )
        : (selection?.options ?? []).map(
            (answer) =>
              html`<p>
                ${product.offeredModifiers?.flatMap((list) =>
                  list.kind === "options" && list.id === answer.listId
                    ? list.labels
                        .filter((label) => label.id === answer.labelId)
                        .map((label) => label.name)
                    : [],
                )}
              </p>`,
          )
    }
    ${selection?.note ? html`<p>${t("line.note.label")}: ${selection.note}</p>` : nothing}`;
}
