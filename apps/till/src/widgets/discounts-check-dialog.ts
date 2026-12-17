import { css, html, LitElement, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { leavingSheet } from "./leaving-sheet.js";
import { repeat } from "lit/directives/repeat.js";
import { styleMap } from "lit/directives/style-map.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-step-sheet.js";
import { t } from "../i18n/t.js";
import { OrderColumnPlace } from "../screens/table-action-panel-placement.js";
import type {
  BillDiscountsController,
  RemoveApprovalView,
} from "../state/bill-discounts-controller.js";
import type { CheckWords } from "../state/discount-check-words.js";
import "./supervisor-override-dialog.js";
import type { OverrideConfirmDetail } from "./supervisor-override-dialog.js";
import { trackDialog } from "./track-dialog.js";

export interface DiscountCheckItem {
  discountId: string;
  /** A discount bigger than what it is on: removing it raises what the guest pays. */
  cutDown: boolean;
  words: CheckWords;
}

/** The sheet's question, as the request it answers words it. */
export interface DiscountCheckView {
  heading: string;
  back: string;
  items: readonly DiscountCheckItem[];
  /** The discount whose Remove is out, if any. */
  removing: string | null;
  /** Give a different discount is not offered: the Discount sheet cannot open on this bill. */
  withoutReplace?: true;
  /** Why only Remove it is offered, and what to do instead, said once under the discounts. */
  removeOnly?: string;
  /** Why the box refused the last Remove, said beside that discount. */
  refused?: { discountId: string; said: string };
  /** The discount whose Give a different discount takes focus as the sheet opens, in place of the
   * sheet itself. */
  focusReplace?: string;
}

export interface DiscountCheckDetail {
  discountId: string;
}

/** The sheet while `view` asks something; nothing once it is closed. */
export function discountsCheck(view: DiscountCheckView | null): unknown {
  return leavingSheet(
    view === null
      ? nothing
      : html`<till-discounts-check-dialog .view=${view}></till-discounts-check-dialog>`,
  );
}

/** An approver's PIN step over a discount question, its events kept from the sheet under it;
 * nothing while `approval` is null. */
export function approverPinStep(
  approval: RemoveApprovalView | null,
  on: {
    sheet: "discount" | "changed";
    inOrderColumn: boolean;
    confirm: (detail: OverrideConfirmDetail) => void;
    cancel: () => void;
  },
) {
  if (approval === null) return nothing;
  return html`<till-supervisor-override-dialog
    ?data-discount-approval=${on.sheet === "discount"}
    ?data-changed-approval=${on.sheet === "changed"}
    .inOrderColumn=${on.inOrderColumn}
    .authorizers=${approval.authorizers}
    .error=${approval.error}
    .reason=${approval.prompt}
    @override-confirm=${(event: CustomEvent<OverrideConfirmDetail>) => {
      event.stopPropagation();
      on.confirm(event.detail);
    }}
    @override-cancel=${(event: Event) => {
      event.stopPropagation();
      on.cancel();
    }}
  ></till-supervisor-override-dialog>`;
}

/** The PIN step a refused Remove waits on; nothing while none does. */
export function discountApproval(
  discounts: Pick<
    BillDiscountsController,
    "approval" | "approve" | "cancelApproval" | "approvalOverSheet"
  >,
) {
  return approverPinStep(discounts.approval, {
    sheet: "discount",
    inOrderColumn: discounts.approvalOverSheet,
    confirm: (detail) => void discounts.approve(detail),
    cancel: () => discounts.cancelApproval(),
  });
}

/** A question about a bill's discounts. Back and the sheet's gestures close it before reporting
 * `closeEvent` to the caller. */
export abstract class DiscountSheet extends LitElement {
  static override styles = [
    baseStyles,
    css`
      section {
        display: grid;
        --check-action-height: calc(var(--wt-tap-min) + var(--wt-space-2));
      }
      h2 {
        margin: 0 0 var(--wt-space-3);
        padding: var(--wt-space-3) var(--wt-space-4) 0;
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }
      .block {
        display: grid;
        gap: var(--wt-space-2);
      }
      .block + .block {
        margin-block-start: var(--wt-space-5);
        padding-block-start: var(--wt-space-5);
        border-block-start: 1px solid var(--wt-color-border);
      }
      .label {
        margin: 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
        letter-spacing: var(--wt-letter-spacing-caps);
        text-transform: uppercase;
      }
      .sentence {
        margin: 0 0 var(--wt-space-2);
        font-size: var(--wt-font-size-lg);
        line-height: 1.45;
      }
      .refusal {
        margin: 0;
        color: var(--wt-color-danger);
      }
      .remove-only {
        margin: var(--wt-space-4) 0 0;
        color: var(--wt-color-text-muted);
      }
      .block wt-button {
        --wt-tap-min: var(--check-action-height);
        --wt-action-font-size: var(--wt-form-actions-button-font-size);
      }
      [data-check-back] {
        justify-self: center;
        margin-block-start: var(--wt-space-4);
        --wt-action-text: var(--wt-color-primary-text);
        --wt-action-font-size: var(--wt-font-size-md);
      }
    `,
  ];

  protected abstract readonly closeEvent: string;
  readonly #place = new OrderColumnPlace(this);

  protected emit(type: string, detail?: object): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private async closeSheet(): Promise<void> {
    const sheet = this.renderRoot.querySelector("wt-step-sheet");
    if (!sheet?.open) return;
    // Close the dialog before its owner removes it so the browser can restore focus.
    sheet.open = false;
    await sheet.updateComplete;
    this.emit(this.closeEvent);
  }

  protected sheet(heading: string, back: string, body: unknown, focusSheet = true) {
    return html`<wt-step-sheet
      ${trackDialog()}
      modal
      open
      ?focus-sheet=${focusSheet}
      aria-label=${heading}
      style=${styleMap(this.#place.style)}
      @wt-step-sheet-dismiss=${(event: Event) => {
        event.stopPropagation();
        void this.closeSheet();
      }}
    >
      <h2 slot="heading" data-check-heading>${heading}</h2>
      <section>
        ${body}
        <wt-button data-check-back variant="ghost" @click=${this.closeSheet}>${back}</wt-button>
      </section>
    </wt-step-sheet>`;
  }
}

/**
 * The question asked when the box refuses a request because a discount on the bill no longer
 * applies: each discount's sentence, with Remove it and Give a different discount. It sends events
 * and keeps no state; its owner drops a discount once it has gone, and closes it when none is left.
 */
@customElement("till-discounts-check-dialog")
export class TillDiscountsCheckDialog extends DiscountSheet {
  protected readonly closeEvent = "discount-check-close";

  @property({ attribute: false }) view!: DiscountCheckView;

  #emit(type: string, detail?: DiscountCheckDetail): void {
    this.emit(type, detail);
  }

  override render() {
    const { heading, back, items, removing, withoutReplace, removeOnly, refused, focusReplace } =
      this.view;
    const many = items.length > 1;
    return this.sheet(
      heading,
      back,
      html`${repeat(
        items,
        (item) => item.discountId,
        ({ discountId, cutDown, words }) =>
          html`<div class="block" data-discount-check=${discountId}>
            ${many ? html`<p class="label" data-check-label>${words.label}</p>` : nothing}
            <p class="sentence" data-check-sentence>${words.sentence}</p>
            ${
              refused?.discountId === discountId
                ? html`<p class="refusal" role="alert" data-check-refusal>${refused.said}</p>`
                : nothing
            }
            <wt-button
              data-check-remove
              variant=${cutDown ? "secondary" : "primary"}
              aria-label=${words.removeName}
              ?loading=${removing === discountId}
              ?disabled=${removing !== null}
              @click=${() => this.#emit("discount-check-remove", { discountId })}
              >${t("discount_check.remove")}</wt-button
            >
            ${
              withoutReplace
                ? nothing
                : html`<wt-button
                    data-check-replace
                    ?data-sheet-start=${discountId === focusReplace}
                    variant="secondary"
                    aria-label=${words.replaceName}
                    ?disabled=${removing !== null}
                    @click=${() => this.#emit("discount-check-replace", { discountId })}
                    >${t("discount_check.replace")}</wt-button
                  >`
            }
          </div>`,
      )}
      ${removeOnly === undefined ? nothing : html`<p class="remove-only" data-check-remove-only>${removeOnly}</p>`}`,
      focusReplace === undefined,
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-discounts-check-dialog": TillDiscountsCheckDialog;
  }
}
