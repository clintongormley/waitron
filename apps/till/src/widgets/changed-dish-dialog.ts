import { css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import { repeat } from "lit/directives/repeat.js";
import { formMessage, formMessageStyles } from "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-price-input.js";
import { currentLocale, t } from "../i18n/t.js";
import type {
  ChangedDishChoice,
  ChangedDishItem,
  ChangedDishView,
} from "../state/changed-dish-question.js";
import { DiscountSheet } from "./discounts-check-dialog.js";
import type { OverrideConfirmDetail } from "./supervisor-override-dialog.js";
import "./supervisor-override-dialog.js";

/** The sheet while `view` asks something; nothing once it is closed. */
export function changedDishQuestion(view: ChangedDishView | null) {
  return view === null
    ? nothing
    : html`<till-changed-dish-dialog .view=${view}></till-changed-dish-dialog>`;
}

const CHOICES: readonly ChangedDishChoice[] = ["keep", "edit", "remove"];

const SHOWN = {
  keep: "discount_check.keep",
  edit: "discount_check.change_amount",
  remove: "discount_check.remove_whole",
} as const;

/**
 * Asks, for each fixed amount off a dish whose price a save changed, whether to keep it, change its
 * amount or remove it. It sends events and keeps no state.
 */
@customElement("till-changed-dish-dialog")
export class TillChangedDishDialog extends DiscountSheet {
  static override styles = [
    ...DiscountSheet.styles,
    formMessageStyles,
    css`
      section > .refusal,
      section > .form-message {
        margin-block-start: var(--wt-space-4);
      }
      wt-price-input {
        margin-block-end: var(--wt-space-2);
      }
      [data-changed-confirm],
      [data-changed-approve] {
        margin-block-start: var(--wt-space-4);
        --wt-tap-min: var(--check-action-height);
        --wt-action-font-size: var(--wt-font-size-lg);
      }
    `,
  ];

  protected readonly closeEvent = "changed-dish-close";

  @property({ attribute: false }) view!: ChangedDishView;

  #button(item: ChangedDishItem, choice: ChangedDishChoice, many: boolean) {
    const chosen = item.choice === choice;
    // With one discount Keep is the way on until Change amount opens; then Change amount is drawn
    // chosen beside Confirm.
    const primary = many || item.choice === "edit" ? chosen : choice === "keep";
    return html`<wt-button
      data-changed-choice=${choice}
      variant=${primary ? "primary" : "secondary"}
      aria-pressed=${chosen}
      aria-label=${item.names[choice]}
      aria-description=${chosen ? t("discount_check.chosen") : nothing}
      @click=${() => this.emit("changed-dish-choose", { discountId: item.discountId, choice })}
      >${t(SHOWN[choice])}</wt-button
    >`;
  }

  #field(item: ChangedDishItem) {
    return html`<wt-price-input
      name="amount"
      fixed-unit
      required
      .label=${t("discount_check.new_amount")}
      .locale=${currentLocale()}
      .value=${live(item.value)}
      .error=${item.error ?? ""}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        this.emit("changed-dish-amount", {
          discountId: item.discountId,
          value: event.detail.value,
        });
      }}
    ></wt-price-input>`;
  }

  #approval() {
    const approval = this.view.approval;
    if (approval === null) return nothing;
    return html`<till-supervisor-override-dialog
      data-changed-approval
      .authorizers=${approval.authorizers}
      .error=${approval.error}
      .reason=${approval.prompt}
      @override-confirm=${(event: CustomEvent<OverrideConfirmDetail>) => {
        event.stopPropagation();
        this.emit("changed-dish-pin", event.detail);
      }}
      @override-cancel=${(event: Event) => {
        event.stopPropagation();
        this.emit("changed-dish-pin-cancel");
      }}
    ></till-supervisor-override-dialog>`;
  }

  override render() {
    const { heading, back, items, confirm, ready, refusal, approve } = this.view;
    const many = items.length > 1;
    return this.sheet(
      heading,
      back,
      html`${repeat(
        items,
        (item) => item.discountId,
        (item) =>
          html`<div class="block" data-changed-dish=${item.discountId}>
            ${many ? html`<p class="label" data-check-label>${item.label}</p>` : nothing}
            <p class="sentence" data-check-sentence>${item.sentence}</p>
            ${CHOICES.map(
              (choice) =>
                html`${this.#button(item, choice, many)}${
                  choice === "edit" && item.choice === "edit" ? this.#field(item) : nothing
                }`,
            )}
          </div>`,
      )}
      ${
        refusal === null
          ? nothing
          : html`<p class="refusal" role="alert" data-check-refusal>${refusal}</p>`
      }
      ${
        approve === null
          ? nothing
          : html`<wt-button
              data-changed-approve
              variant="secondary"
              @click=${() => this.emit("changed-dish-approve")}
              >${approve}</wt-button
            >`
      }
      ${formMessage(items.some((item) => item.error !== null) ? t("form.fix_fields") : "")}
      ${
        confirm
          ? html`<wt-button
              data-changed-confirm
              variant=${ready ? "primary" : "secondary"}
              ?disabled=${!ready}
              @click=${() => this.emit("changed-dish-confirm")}
              >${t("discount_check.confirm")}</wt-button
            >`
          : nothing
      }
      ${this.#approval()}`,
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-changed-dish-dialog": TillChangedDishDialog;
  }
}
