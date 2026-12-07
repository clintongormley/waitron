import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property } from "lit/decorators.js";
import {
  type WtStepper,
  baseStyles,
  ContentLanguageController,
  formatDecimalInput,
  Gestures,
  preventTouchContextMenu,
} from "@waitron/ui";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import { quantityLabel } from "../state/order-line.js";
import { asServedAllergens, asServedDiet } from "../state/as-served.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { lineProductName, soldByTheUnit } from "./product-name.js";
import { trimQuantity } from "./dish-format.js";
import { optionAnswers } from "./option-snapshot.js";
import { nutritionIcons, nutritionIconStyles } from "./nutrition-icons.js";
import { nutritionDietLabels } from "../diet-labels.js";
import "@waitron/ui/src/components/wt-stepper.js";

@customElement("till-last-added")
export class TillLastAdded extends LitElement {
  static override styles = [
    baseStyles,
    nutritionIconStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .last-added {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
        gap: var(--wt-space-2) var(--wt-space-3);
        padding: var(--wt-space-2) var(--wt-space-3) var(--wt-space-2) var(--wt-space-4);
        background: var(--wt-color-surface-lifted);
      }
      /* The label and the name sit together, and the whole of both is the button's tap area. */
      .says {
        position: relative;
        display: flex;
        flex-direction: column;
        justify-content: center;
        min-width: 0;
        min-height: var(--wt-tap-min);
      }
      .kicker {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
        letter-spacing: var(--wt-letter-spacing-caps);
        text-transform: uppercase;
      }
      .detail {
        -webkit-user-select: none;
        user-select: none;
        min-width: 0;
        padding: 0;
        border: 0;
        background: transparent;
        color: var(--wt-color-text);
        font: inherit;
        text-align: start;
        overflow-wrap: anywhere;
        cursor: pointer;
      }
      .detail::after {
        content: "";
        position: absolute;
        inset: 0;
      }
      .detail:focus-visible {
        outline: none;
      }
      .detail:focus-visible::after {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
      .last-added-name {
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }
      .modifier-answer,
      .line-note {
        display: block;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-md);
      }
    `,
  ];
  @property({ attribute: false }) store!: WorkingOrderStore;
  @property({ type: Boolean }) disabled = false;
  @property({ type: Boolean }) readOnly = false;
  #dispose?: () => void;
  #gestures?: Gestures;
  #pressed?: OrderLine;
  #held = false;
  constructor() {
    super();
    new LocaleChangeController(this);
    new ContentLanguageController(this);
  }
  override connectedCallback(): void {
    super.connectedCallback();
    this.#subscribe();
    this.addEventListener("pointerdown", this.#press, true);
    this.#gestures = new Gestures(this, {
      longPress: () => {
        if (this.#pressed !== undefined && this.store.lastAdded === this.#pressed) {
          this.#held = true;
          this.#open(this.#pressed);
        }
      },
    });
  }
  override disconnectedCallback(): void {
    this.removeEventListener("pointerdown", this.#press, true);
    this.#gestures?.disconnect();
    this.#gestures = undefined;
    this.#dispose?.();
    this.#dispose = undefined;
    this.#pressed = undefined;
    super.disconnectedCallback();
  }
  override willUpdate(changed: PropertyValues): void {
    if (changed.has("store")) this.#subscribe();
  }
  #subscribe(): void {
    this.#dispose?.();
    this.#dispose = this.store?.on("changed", () => this.requestUpdate());
  }
  readonly #press = (event: PointerEvent): void => {
    this.#held = false;
    this.#pressed = event
      .composedPath()
      .some((node) => node instanceof HTMLElement && node.hasAttribute("data-last-added-detail"))
      ? this.store.lastAdded
      : undefined;
  };
  #blocked(): boolean {
    return this.disabled || this.store.sending || this.store.editsLocked;
  }
  #open(line: OrderLine): void {
    if (this.#blocked() || this.store.lastAdded !== line) return;
    this.dispatchEvent(
      new CustomEvent("open-line-details", { detail: { line }, bubbles: true, composed: true }),
    );
  }
  #changes(line: OrderLine): boolean {
    return (
      !this.#blocked() &&
      !this.readOnly &&
      this.store.lastAdded === line &&
      soldByTheUnit(line.product)
    );
  }
  // The stepper knows only the count it was last given, which the order may since have changed.
  #step(event: CustomEvent<{ value: number }>, line: OrderLine): void {
    event.stopPropagation();
    if (this.#changes(line))
      this.store.setLineQuantity(this.store.lines.indexOf(line), String(event.detail.value));
    (event.currentTarget as WtStepper).value = Number(line.quantity);
  }
  #remove(event: Event, line: OrderLine): void {
    event.stopPropagation();
    if (this.#changes(line) && Number(line.quantity) <= 1)
      this.dispatchEvent(
        new CustomEvent("remove-last-added", { detail: { line }, bubbles: true, composed: true }),
      );
  }
  override render() {
    const line = this.store.lastAdded;
    if (line === undefined) return nothing;
    const name = lineProductName(line.product) || t("basket.not_offered");
    const served = asServedAllergens(line);
    const icons = nutritionIcons(
      served.pending ? null : served.allergens,
      nutritionDietLabels(asServedDiet(line), line.product.dietaryDeclarations),
    );
    const stepped = line.setMenuId === undefined && soldByTheUnit(line.product);
    // With a stepper drawn, its count is the quantity.
    const quantity = stepped
      ? ""
      : line.notOffered || soldByTheUnit(line.product)
        ? ` ×${formatDecimalInput(trimQuantity(line.quantity), currentLocale())}`
        : ` ${quantityLabel(line)}`;
    const count = Number(line.quantity);
    return html`<div
      class="last-added"
      data-last-added
      role="group"
      aria-labelledby="kicker"
      ?inert=${this.#blocked()}
    >
      <div class="says">
        <span class="kicker" id="kicker" data-last-added-kicker>${t("table.last_added")}</span>
        <button
          type="button"
          class="detail"
          data-last-added-detail
          @contextmenu=${preventTouchContextMenu}
          ?disabled=${this.#blocked()}
          @click=${(event: MouseEvent) => {
            if (!this.#held || event.detail === 0) this.#open(line);
            this.#held = false;
          }}
        >
          <span class="last-added-name">${name}${icons}${quantity}</span>
          ${optionAnswers(line.optionSnapshots, { reads: "staff" }).map((answer) => html`<span class="modifier-answer">${answer}</span>`)}
          ${(line.extras ?? []).map((extra) => html`<span class="modifier-answer">${extra.name || t("basket.not_offered")}${extra.quantity > 1 ? ` ×${extra.quantity}` : ""}</span>`)}
          ${line.note === undefined ? nothing : html`<span class="line-note">${t("line.note.kitchen")}: ${line.note}</span>`}
        </button>
      </div>
      ${
        stepped
          ? html`<wt-stepper
              data-last-added-stepper
              .value=${count}
              .min=${1}
              .max=${this.store.canSelectProduct?.(line.product) === false ? count : null}
              .label=${name}
              ?disabled=${this.#blocked() || this.readOnly}
              .decreaseLabel=${(label: string) => fill(t("action.decrease"), { label })}
              .increaseLabel=${(label: string) => fill(t("action.increase"), { label })}
              .removeLabel=${(label: string) => fill(t("action.remove_named"), { label })}
              @wt-change=${(event: CustomEvent<{ value: number }>) => this.#step(event, line)}
              @wt-remove=${(event: Event) => this.#remove(event, line)}
            ></wt-stepper>`
          : nothing
      }
    </div>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "till-last-added": TillLastAdded;
  }
}
