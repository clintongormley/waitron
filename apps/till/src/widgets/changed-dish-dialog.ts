import { css, html, nothing, type LitElement } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { scrollingBox } from "@waitron/ui/src/popup-helpers.js";
import { t } from "../i18n/t.js";
import type {
  ChangedDishChoice,
  ChangedDishItem,
  ChangedDishView,
} from "../state/changed-dish-question.js";
import { approverPinStep, DiscountSheet } from "./discounts-check-dialog.js";
import { amountEntry, typedAmountEntryStyles } from "./till-amount-entry.js";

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
    typedAmountEntryStyles,
    ...DiscountSheet.styles,
    css`
      section > .refusal {
        margin-block-start: var(--wt-space-4);
      }
      wt-price-input,
      till-numeric-pad {
        margin-block-end: var(--wt-space-2);
      }
      [data-changed-confirm],
      [data-changed-approve] {
        --wt-tap-min: var(--check-action-height);
        --wt-action-font-size: var(--wt-font-size-lg);
      }
      [data-changed-approve] {
        margin-block-start: var(--wt-space-4);
      }
      :host {
        --changed-sheet-end: max(var(--wt-space-5), env(safe-area-inset-bottom));
      }
      wt-step-sheet::part(rows) {
        padding-block-end: var(--changed-sheet-end);
      }
      /* Confirm stays in sight over the questions scrolling under it. A sticky box stops at its
         scroller's padding, so the foot reaches past it to the sheet's bottom edge and covers it.
         Not wt-form-actions: it paints that padding only through a scroll-state container query,
         which WebKit 27.2 does not support. */
      .foot {
        display: grid;
        position: sticky;
        inset-block-end: calc(-1 * var(--changed-sheet-end));
        z-index: 1;
        margin-block-start: var(--wt-space-2);
        padding-block: var(--wt-space-2) calc(var(--wt-space-2) + var(--changed-sheet-end));
        /* What stops part-way under the foot reads as passing under a pinned bar. */
        border-block-start: 1px solid var(--wt-color-border);
        background: var(--wt-color-surface);
      }
      .foot + [data-check-back] {
        margin-block-start: 0;
      }
    `,
  ];

  protected readonly closeEvent = "changed-dish-close";

  @property({ attribute: false }) view!: ChangedDishView;
  @state() private selected: string | null = null;
  /** The dish the keypad sat under at the last render. */
  #typed: string | undefined;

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

  /** The amount the one keypad types into: the one last focused, else the first being changed. */
  #typing(items: readonly ChangedDishItem[]): string | undefined {
    const editing = items.filter((item) => item.choice === "edit");
    return (editing.find((item) => item.discountId === this.selected) ?? editing[0])?.discountId;
  }

  #field(item: ChangedDishItem, typing: boolean, compact: boolean) {
    const entry = amountEntry({
      name: "amount",
      label: t("discount_check.new_amount"),
      required: true,
      compact,
      value: item.value,
      error: item.error ?? "",
      active: typing,
      change: (event) => {
        event.stopPropagation();
        this.emit("changed-dish-amount", {
          discountId: item.discountId,
          value: event.detail.value,
        });
      },
    });
    return html`<div @focusin=${() => (this.selected = item.discountId)}>
      ${entry.field} ${typing ? entry.pad : nothing}
    </div>`;
  }

  /** When the keypad moves to another dish, the space it left above closes up and can carry that
   * dish's question out of sight, so the question is brought to the top, its field and keypad
   * under it. */
  protected override updated(): void {
    const typing = this.#typing(this.view.items);
    const moved = this.#typed !== undefined && typing !== undefined && typing !== this.#typed;
    this.#typed = typing;
    if (moved) void this.#bringUp(typing);
  }

  async #bringUp(discountId: string): Promise<void> {
    const block = this.renderRoot.querySelector<HTMLElement>(
      `[data-changed-dish="${CSS.escape(discountId)}"]`,
    )!;
    // The keypad's keys are drawn after it: until then the sheet may be too short to scroll there.
    await block.querySelector<LitElement>("till-numeric-pad")!.updateComplete;
    // Not scrollIntoView, which also scrolls the sheet's clipped boxes and hides its heading.
    const scroller = scrollingBox(block)!;
    scroller.scrollTop += block.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  }

  override render() {
    const { heading, back, items, confirm, ready, refusal, approve } = this.view;
    const many = items.length > 1;
    const typing = this.#typing(items);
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
                  choice === "edit" && item.choice === "edit"
                    ? this.#field(item, item.discountId === typing, many)
                    : nothing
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
      ${
        confirm
          ? html`<div class="foot">
              <wt-button
                data-changed-confirm
                variant=${ready ? "primary" : "secondary"}
                ?disabled=${!ready}
                @click=${() => this.emit("changed-dish-confirm")}
                >${t("discount_check.confirm")}</wt-button
              >
            </div>`
          : nothing
      }
      ${approverPinStep(this.view.approval, {
        sheet: "changed",
        confirm: (detail) => this.emit("changed-dish-pin", detail),
        cancel: () => this.emit("changed-dish-pin-cancel"),
      })}`,
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-changed-dish-dialog": TillChangedDishDialog;
  }
}
