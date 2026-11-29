import { css, html, nothing } from "lit";
import "@waitron/ui/src/components/wt-dialog.js";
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
import { trackDialog } from "./track-dialog.js";

/**
 * The full screen a dish's options are chosen on while adding it. A render helper rather than a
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
  note: string;
  onNoteChange: (note: string) => void;
  /** What the foot shows before Add, such as a quantity stepper. */
  beforeAdd?: unknown;
  addLabel: string;
  addDisabled: boolean;
  onAdd: (event: Event) => void;
}

export const dishOptionsPanelStyles = [
  dishChoiceGroupStyles,
  css`
    .dish-options-body {
      --wt-dish-note-height: calc(var(--wt-tap-min) + var(--wt-space-2));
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
  `,
];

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
    <wt-full-screen-panel .bodyLabel=${props.heading}>
      <section slot="header">
        <wt-top-bar
          .heading=${props.heading}
          .subtitle=${props.subtitle}
          .closeLabel=${t("table.submitted_close")}
          @wt-back=${props.onBack}
        ></wt-top-bar>
      </section>
      <div class="dish-options-body">
        ${props.choices}
        <wt-input
          class="dish-options-note"
          data-test="line-note"
          name="note"
          variant="outlined"
          dashed
          maxlength="200"
          .label=${t("line.note.kitchen")}
          placeholder=${t("line.note.kitchen")}
          .value=${props.note}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            props.onNoteChange(event.detail.value);
          }}
          ><wt-icon slot="start" name="pencil" aria-hidden="true"></wt-icon
        ></wt-input>
      </div>
      <section slot="footer">
        <wt-foot-button-bar class="dish-options-foot" layout="row">
          ${props.beforeAdd ?? nothing}
          <wt-button
            class="confirm"
            variant=${props.addDisabled ? "secondary" : "primary"}
            ?disabled=${props.addDisabled}
            @click=${props.onAdd}
            >${props.addLabel}</wt-button
          >
        </wt-foot-button-bar>
      </section>
    </wt-full-screen-panel>
  </wt-dialog>`;
}

/** How many of the dish one Add sends, from 1 to the most one write may add. */
export function renderPortionStepper(props: {
  value: number;
  label: string;
  onChange: (value: number) => void;
}) {
  return html`<wt-stepper
    class="dish-options-quantity"
    .label=${props.label}
    .value=${props.value}
    .min=${1}
    .max=${PORTIONS_AT_ONCE}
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
