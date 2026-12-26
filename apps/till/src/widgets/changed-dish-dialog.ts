import { formMessage } from "@waitron/ui";
import { css, html, nothing, type PropertyValues, type LitElement } from "lit";
import { leavingSheet } from "./leaving-sheet.js";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import { scrollingBox } from "@waitron/ui/src/popup-helpers.js";
import { t } from "../i18n/t.js";
import type {
  ChangedDishChoice,
  ChangedDishItem,
  ChangedDishView,
} from "../state/changed-dish-question.js";
import { failedReadPanel, firstReadNoticeStyles } from "./first-read-notice.js";
import { approverPinStep, DiscountSheet } from "./discounts-check-dialog.js";
import { amountEntry, AmountFeedback, typedAmountEntryStyles } from "./till-amount-entry.js";

/** The sheet while `view` asks something; nothing once it is closed. */
export function changedDishQuestion(view: ChangedDishView | null): unknown {
  return leavingSheet(
    view === null
      ? nothing
      : html`<till-changed-dish-dialog .view=${view}></till-changed-dish-dialog>`,
  );
}

const CHOICES: readonly ChangedDishChoice[] = ["keep", "edit", "remove"];

const SHOWN = {
  keep: "discount_check.keep",
  edit: "discount_check.change_amount",
  remove: "discount_check.remove_whole",
} as const;

/**
 * Asks, for each fixed amount off a dish whose price a save changed, whether to keep it, change its
 * amount or remove it.
 */
@customElement("till-changed-dish-dialog")
export class TillChangedDishDialog extends DiscountSheet {
  static override styles = [
    typedAmountEntryStyles,
    ...DiscountSheet.styles,
    ...firstReadNoticeStyles,
    css`
      section > .form-message + * {
        margin-block-start: 0;
      }
      wt-price-input,
      till-numeric-pad {
        margin-block-end: var(--wt-space-2);
      }
      [data-changed-confirm],
      [data-changed-approve] {
        --wt-tap-min: var(--check-action-height);
        --wt-action-font-size: var(--wt-form-actions-button-font-size);
      }
      [data-changed-approve] {
        margin-block-start: var(--wt-space-4);
      }
      wt-form-actions {
        margin-block-start: var(--wt-space-2);
      }
      section:has([data-changed-choice]):has(till-numeric-pad) {
        & .sentence,
        & wt-price-input,
        & till-numeric-pad {
          margin-block-end: 0;
        }
        & wt-form-actions,
        & [data-check-back] {
          margin-block-start: 0;
        }
      }
    `,
  ];

  protected readonly closeEvent = "changed-dish-close";

  @property({ attribute: false }) view!: ChangedDishView;
  @state() private selected: string | null = null;
  /** The dish the keypad sat under at the last render. */
  #typed: string | undefined;

  readonly #feedback = new AmountFeedback(this);

  override willUpdate(changed: PropertyValues<this>): void {
    const previous = changed.get("view");
    if (
      previous &&
      !this.view.items.some(
        (item) =>
          item.choice === "edit" &&
          previous.items.some((old) => old.discountId === item.discountId && old.choice === "edit"),
      )
    )
      this.#feedback.reset();
  }

  #action(item: ChangedDishItem, choice: ChangedDishChoice) {
    const chosen = item.choice === choice;
    // With one discount Keep is the way on until Change amount opens; then Change amount is drawn
    // chosen beside Confirm.
    const primary = item.choice === "edit" ? chosen : choice === "keep";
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

  #choices(item: ChangedDishItem) {
    return html`<wt-segmented-control
      hide-label
      fill
      .label=${item.label}
      .value=${item.choice ?? ""}
      .options=${CHOICES.map((choice) => ({
        value: choice,
        label: t(SHOWN[choice]),
        accessibleLabel: item.names[choice],
      }))}
      @wt-change=${(event: CustomEvent<{ value: ChangedDishChoice }>) => {
        event.stopPropagation();
        this.emit("changed-dish-choose", {
          discountId: item.discountId,
          choice: event.detail.value,
        });
      }}
    ></wt-segmented-control>`;
  }

  /** The amount the one keypad types into: the one last focused, else the first being changed. */
  #typing(items: readonly ChangedDishItem[]): string | undefined {
    const editing = items.filter((item) => item.choice === "edit");
    return (editing.find((item) => item.discountId === this.selected) ?? editing[0])?.discountId;
  }

  #field(item: ChangedDishItem, typing: boolean) {
    const entry = amountEntry({
      name: "amount",
      label: t("discount_check.new_amount"),
      required: true,
      compact: true,
      value: item.value,
      error: item.boxLimit ? (item.error ?? "") : this.#feedback.error(item.error ?? ""),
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
    const { heading, back, items, confirm, ready, refusal, approve, approversFailure } = this.view;
    const enabled =
      ready ||
      (!this.#feedback.attempted &&
        items.every((item) => item.choice !== null && !(item.boxLimit && item.error)));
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
            ${
              many
                ? html`${this.#choices(item)}${
                    item.choice === "edit" ? this.#field(item, item.discountId === typing) : nothing
                  }`
                : CHOICES.map(
                    (choice) =>
                      html`${this.#action(item, choice)}${
                        choice === "edit" && item.choice === "edit"
                          ? this.#field(item, item.discountId === typing)
                          : nothing
                      }`,
                  )
            }
          </div>`,
      )}
      ${formMessage(refusal ?? "")}
      ${
        approversFailure
          ? failedReadPanel(approversFailure, () => this.emit("changed-dish-approve"))
          : approve === null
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
          ? html`<wt-form-actions stacked>
              <wt-button
                data-changed-confirm
                variant=${enabled ? "primary" : "secondary"}
                ?disabled=${!enabled}
                @click=${() => (ready ? this.emit("changed-dish-confirm") : this.#feedback.refuse(this.renderRoot))}
                >${t("discount_check.confirm")}</wt-button
              >
            </wt-form-actions>`
          : nothing
      }
      ${approverPinStep(this.view.approval, {
        sheet: "changed",
        inOrderColumn: true,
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
