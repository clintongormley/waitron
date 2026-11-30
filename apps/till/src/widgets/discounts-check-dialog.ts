import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-dialog.js";
import type { WtDialog } from "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import { t } from "../i18n/t.js";
import type { BillDiscountsController } from "../state/bill-discounts-controller.js";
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
  /** Give a different discount is not offered: the comp window cannot open on this bill. */
  withoutReplace?: true;
  /** Why only Remove it is offered, and what to do instead, said once under the discounts. */
  removeOnly?: string;
  /** Why the box refused the last Remove, said beside that discount. */
  refused?: { discountId: string; said: string };
}

export interface DiscountCheckDetail {
  discountId: string;
}

/** How far a press from the top of the sheet must travel down before it closes the sheet. */
const SWIPE_CLOSE_PX = 60;

/** The sheet while `view` asks something; nothing once it is closed. */
export function discountsCheck(view: DiscountCheckView | null) {
  return view === null
    ? nothing
    : html`<till-discounts-check-dialog .view=${view}></till-discounts-check-dialog>`;
}

/** The PIN step a refused Remove waits on; nothing while none does. */
export function discountApproval(
  discounts: Pick<BillDiscountsController, "approval" | "approve" | "cancelApproval">,
) {
  const approval = discounts.approval;
  if (approval === null) return nothing;
  return html`<till-supervisor-override-dialog
    data-discount-approval
    .authorizers=${approval.authorizers}
    .error=${approval.error}
    .reason=${approval.prompt}
    @override-confirm=${(event: CustomEvent<OverrideConfirmDetail>) => {
      event.stopPropagation();
      void discounts.approve(event.detail);
    }}
    @override-cancel=${(event: Event) => {
      event.stopPropagation();
      discounts.cancelApproval();
    }}
  ></till-supervisor-override-dialog>`;
}

/** A question about a bill's discounts, rising from the bottom over the bill it is about; Back, a
 * swipe down from its top or a press on the dimmed bill closes it, sending `closeEvent`. */
export abstract class DiscountSheet extends LitElement {
  static override styles = [
    baseStyles,
    css`
      wt-dialog {
        --wt-dialog-surface: transparent;
      }
      wt-dialog::part(body) {
        display: grid;
        grid-template-rows: minmax(0, 1fr);
        place-items: end center;
      }
      wt-full-screen-panel {
        inline-size: 100%;
        block-size: auto;
        max-block-size: 100%;
        background: var(--wt-color-surface);
        box-shadow: var(--wt-shadow-2);
      }
      @media (min-width: 800px) {
        wt-full-screen-panel {
          max-inline-size: var(--wt-dialog-max-width);
        }
      }
      section {
        display: grid;
        padding: 0 var(--wt-space-4) var(--wt-space-5);
      }
      /* The browser would take a drag here as a scroll and cancel the swipe down that closes. */
      wt-full-screen-panel::part(handle),
      .top {
        touch-action: none;
      }
      .top {
        padding-block-start: var(--wt-space-3);
      }
      h2 {
        margin: 0 0 var(--wt-space-3);
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }
      .block {
        display: grid;
        gap: var(--wt-space-2);
        --check-action-height: calc(var(--wt-tap-min) + var(--wt-space-2));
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
        --wt-action-font-size: var(--wt-font-size-lg);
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

  protected emit(type: string, detail?: object): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #press?: { pointerId: number; y: number; on: "dimmed" | "top" | "sheet" };

  #close(reason: "cancel" | "backdrop"): void {
    void this.renderRoot.querySelector<WtDialog>("wt-dialog")!.requestClose(reason);
  }

  #inSheet(event: Event): boolean {
    return event.composedPath().includes(this.renderRoot.querySelector("wt-full-screen-panel")!);
  }

  #pressed(event: PointerEvent): void {
    if (!event.isPrimary) {
      this.#press = undefined;
      return;
    }
    const path = event.composedPath();
    const top = path.some((node) => node instanceof Element && node.matches("[part=handle], .top"));
    this.#press = {
      pointerId: event.pointerId,
      y: event.clientY,
      on: !this.#inSheet(event) ? "dimmed" : top ? "top" : "sheet",
    };
  }

  #released(event: PointerEvent): void {
    const press = this.#press;
    if (press?.on !== "top" || press.pointerId !== event.pointerId) return;
    this.#press = undefined;
    if (event.clientY - press.y >= SWIPE_CLOSE_PX) this.#close("cancel");
  }

  // wt-dialog's dismiss-on-backdrop never fires here: a full-screen dialog covers the whole screen,
  // so the dimmed bill above the sheet is inside the dialog, not its backdrop. Like that option, a
  // press must start on the dimmed bill, so a press that starts on the sheet does not close it.
  #clicked(event: MouseEvent): void {
    const press = this.#press;
    this.#press = undefined;
    if (press?.on === "dimmed" && !this.#inSheet(event)) this.#close("backdrop");
  }

  protected sheet(heading: string, back: string, body: unknown) {
    return html`<wt-dialog
      ${trackDialog()}
      open
      full-screen
      aria-label=${heading}
      @pointerdown=${(event: PointerEvent) => this.#pressed(event)}
      @pointerup=${(event: PointerEvent) => this.#released(event)}
      @pointercancel=${() => (this.#press = undefined)}
      @click=${(event: MouseEvent) => this.#clicked(event)}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.emit(this.closeEvent);
      }}
    >
      <wt-full-screen-panel rising body-label=${heading}>
        <section>
          <div class="top"><h2 data-check-heading>${heading}</h2></div>
          ${body}
          <wt-button data-check-back variant="ghost" @click=${() => this.#close("cancel")}
            >${back}</wt-button
          >
        </section>
      </wt-full-screen-panel>
    </wt-dialog>`;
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
    const { heading, back, items, removing, withoutReplace, removeOnly, refused } = this.view;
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
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-discounts-check-dialog": TillDiscountsCheckDialog;
  }
}
