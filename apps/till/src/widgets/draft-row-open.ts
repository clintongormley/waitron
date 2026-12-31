import { canIncreaseLine } from "../state/order-line.js";
import type { WtStepper } from "@waitron/ui";
import "@waitron/ui/src/components/wt-stepper.js";
import {
  type ReactiveController,
  type ReactiveControllerHost,
  type TemplateResult,
  css,
  html,
  nothing,
} from "lit";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import type { TillBasket } from "./basket.js";
import { dishFacts } from "./product-info.js";
import { sentChangeQuestion, sentStepBack } from "./sent-change-step.js";
import "@waitron/ui/src/components/wt-answer-row.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import { menuSheetMessageStyles } from "@waitron/ui/src/components/menu-sheet-styles.js";
import type { savedDishView } from "./basket-adjustment-actions.js";
import { dishFacts as savedFacts, dishSheetAction, dishSheetStyles } from "./sent-dish-sheet.js";
import { draftRowSlotStyles } from "./row-selection.js";
import { type DraftRowTap } from "./draft-row.js";
import { together, type CoursePrice } from "../state/table-set-menu-bill.js";
import { coursePriceText } from "./set-menu-presentation.js";
import { formatMoney } from "@waitron/shared";
import { dishUnitPrice, draftDishText } from "./dish-format.js";
import { lineProductName, soldByTheUnit, unitName } from "./product-name.js";
import { revealOpenBox } from "./row-text.js";
import { ifDefined } from "lit/directives/if-defined.js";

/** Tracks the open draft dish. Opening a draft or sent dish closes the other. */
export class OpenDraftRow implements ReactiveController {
  #confirmRemove?: OrderLine;
  #opened?: { store: WorkingOrderStore; line: OrderLine; generation: number; group: boolean };
  readonly #host: ReactiveControllerHost & HTMLElement;
  readonly #inFlight: () => boolean;
  readonly #current: () => WorkingOrderStore | null;
  readonly #scroller: () => Element;

  /** `current` is the order the screen shows now, which a control drawn earlier may no longer be;
   * `scroller` is the area the order scrolls in. */
  constructor(
    host: ReactiveControllerHost & HTMLElement,
    inFlight: () => boolean,
    current: () => WorkingOrderStore | null,
    scroller: () => Element,
    private readonly sheet = false,
  ) {
    this.#host = host;
    this.#inFlight = inFlight;
    this.#current = current;
    this.#scroller = scroller;
    host.addController(this);
  }

  hostConnected(): void {
    this.#host.addEventListener("draft-row-tap", this.#tap);
    this.#host.addEventListener("sent-row-opened", this.#sentOpened);
    if (this.sheet) this.#host.addEventListener("wt-row-actions-toggle", this.#sheetToggle);
  }

  hostDisconnected(): void {
    this.#host.removeEventListener("draft-row-tap", this.#tap);
    this.#host.removeEventListener("sent-row-opened", this.#sentOpened);
    if (this.sheet) this.#host.removeEventListener("wt-row-actions-toggle", this.#sheetToggle);
  }

  readonly #sentOpened = (event: Event): void => {
    event.stopPropagation();
    if (this.#opened !== undefined) this.#closeNew();
  };

  readonly #sheetToggle = (event: Event): void => {
    const target = event.composedPath()[0];
    const opened = this.#opened;
    if (
      opened === undefined ||
      !(target instanceof HTMLElement) ||
      target.getAttribute("data-draft-dish-sheet") !==
        String(opened.store.lines.indexOf(opened.line)) ||
      (event as CustomEvent<{ open: boolean }>).detail.open
    )
      return;
    this.#closeNew();
  };

  readonly #tap = (event: Event): void => {
    const { store, line } = (event as CustomEvent<DraftRowTap>).detail;
    if (!this.sheet && this.line(store) === line) this.close();
    else this.open(store, line);
  };

  /** Opens `line`'s row, unless `store` is sending, locked or has an order in flight; once drawn,
   * its row button takes focus if `takeFocus` then says so. */
  open(store: WorkingOrderStore, line: OrderLine, takeFocus?: () => boolean, group = false): void {
    this.#confirmRemove = undefined;
    this.#opened = this.#blocked(store)
      ? undefined
      : { store, line, generation: store.loadGeneration, group };
    if (this.#opened !== undefined) this.#closeSent();
    this.#host.requestUpdate();
    if (this.#opened === undefined) return;
    if (this.sheet) {
      if (takeFocus !== undefined) void this.#showRecalled(store, line);
      return;
    }
    void this.reveal().then(() => {
      if (takeFocus === undefined || this.line(store) !== line || !takeFocus()) return;
      const at = store.lines.indexOf(line);
      this.#host.shadowRoot
        ?.querySelector(`[data-draft-open="${at}"]`)
        ?.closest<TillBasket>("till-basket")
        ?.renderRoot.querySelector<HTMLElement>(`[data-draft-row="${at}"]`)
        ?.focus({ preventScroll: true });
    });
  }

  async #showRecalled(store: WorkingOrderStore, line: OrderLine): Promise<void> {
    await this.#host.updateComplete;
    const index = store.lines.indexOf(line);
    const basket = this.#host.shadowRoot
      ?.querySelector(`[data-draft-open="${index}"]`)
      ?.closest<TillBasket>("till-basket");
    await basket?.updateComplete;
    const sheet = basket?.renderRoot.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
      `[data-draft-dish-sheet="${index}"]`,
    );
    await sheet?.updateComplete;
    if (this.line(store) === line) sheet?.show();
  }

  /** Brings the open row's box's foot above the bar at the scroll area's foot, which the row's
   * `scroll-margin-block-end` measures, once drawn. Where the box is taller than the area, its foot
   * wins. The screen calls it again when its width changes, once the new bar is measured. */
  async reveal(): Promise<void> {
    if (this.sheet || this.#opened === undefined) return;
    const { store, line } = this.#opened;
    await this.#host.updateComplete;
    const basket = this.#host.shadowRoot
      ?.querySelector(`[data-draft-open="${store.lines.indexOf(line)}"]`)
      ?.closest<TillBasket>("till-basket");
    if (basket == null) return;
    await basket.updateComplete;
    await basket.querySelector<WtStepper>("wt-stepper")?.updateComplete;
    if (this.line(store) !== line) return;
    const box = basket.renderRoot
      .querySelector(`[data-draft-row="${store.lines.indexOf(line)}"]`)
      ?.closest<HTMLElement>(".entry");
    if (box != null) revealOpenBox(box, this.#scroller());
  }

  /** Closes the open row, new or sent. */
  close(): void {
    this.#closeNew();
    this.#closeSent();
  }

  #closeNew(): void {
    this.#confirmRemove = undefined;
    this.#opened = undefined;
    this.#host.requestUpdate();
  }

  #closeSent(): void {
    this.#host.shadowRoot?.querySelector("till-sent-orders")?.closeOpen();
  }

  #blocked(store: WorkingOrderStore): boolean {
    return store.sending || store.editsLocked || this.#inFlight();
  }

  /** The dish whose row is open in `store`'s order, if it still may be. */
  line(store: WorkingOrderStore | null): OrderLine | undefined {
    const opened = this.#opened;
    if (opened === undefined) return undefined;
    if (
      store !== opened.store ||
      store.loadGeneration !== opened.generation ||
      !store.lines.includes(opened.line) ||
      this.#blocked(store)
    ) {
      this.#opened = undefined;
      return undefined;
    }
    return opened.line;
  }

  isGroupOpen(store: WorkingOrderStore, line: OrderLine): boolean {
    return this.line(store) === line && this.#opened?.group === true;
  }

  /** The `opened-<n>` controls. When removal is allowed, − becomes a bin at 1.
   * `binWithoutStepper` gives a row with no stepper its own bin. */
  controls(
    store: WorkingOrderStore,
    line: OrderLine,
    index: number,
    remove?: {
      move?: (event: Event) => void;
      allowed: boolean;
      binWithoutStepper?: boolean;
      run: () => void;
    },
    portion = false,
    group?: {
      lines: readonly OrderLine[];
      count: string;
      step: (count: number) => void;
    },
    saved?: ReturnType<typeof savedDishView>,
    prices?: ReadonlyMap<OrderLine, CoursePrice>,
  ): TemplateResult | typeof nothing {
    if (this.line(store) !== line || this.isGroupOpen(store, line) !== (group !== undefined))
      return nothing;
    const name = lineProductName(line.product);
    const count = Number(group?.count ?? line.quantity);
    const slot = ifDefined(group === undefined ? `opened-${index}` : undefined);
    // A weighed dish's amount and a set-menu dish's count are changed in its details.
    const stepped = !portion && soldByTheUnit(line.product) && line.setMenuId === undefined;
    const soldOut = line.blocked === "unavailable";
    const addable =
      canIncreaseLine(store, line) &&
      !line.notOfferedExtras?.some((extra) => extra.listId !== null && extra.productId !== null);
    // As the row button: open only while nothing blocks it, so these are drawn enabled.
    const disabled = this.#blocked(store);
    const live = () => this.line(this.#current()) === line;
    const details = (event: Event, note: boolean) => {
      if (!live()) return;
      (event.currentTarget as Element)
        .closest<TillBasket>("till-basket")
        ?.openLineDetails(line, { note, group: group?.lines });
    };
    if (this.sheet && this.#confirmRemove === line && remove?.allowed) {
      return html`<div slot=${slot} data-draft-open=${index}>
        ${sentStepBack("data-sent-change-back", name, () => {
          this.#confirmRemove = undefined;
          this.#host.requestUpdate();
        })}
        ${sentChangeQuestion(
          null,
          fill(t("action.remove_question"), { label: name }),
          html`<wt-answer-row
            data-draft-remove-confirm
            tone="danger"
            label=${t("action.remove")}
            @click=${() => {
              if (live() && Number(line.quantity) <= 1) remove.run();
            }}
          ></wt-answer-row>`,
        )}
      </div>`;
    }
    const stepper = stepped
      ? html`<wt-stepper
          data-keep-open
          slot=${this.sheet ? "heading-control" : nothing}
          .clearable=${this.sheet && remove?.allowed === true}
          .value=${count}
          .min=${1}
          .max=${addable ? null : count}
          .label=${name}
          ?disabled=${disabled}
          .decreaseLabel=${(label: string) => fill(t("action.decrease"), { label })}
          .increaseLabel=${(label: string) => fill(t("action.increase"), { label })}
          .removeLabel=${
            !this.sheet && remove?.allowed === true
              ? (label: string) => fill(t("action.remove_named"), { label })
              : null
          }
          @wt-remove=${(event: Event) => {
            event.stopPropagation();
            // The stepper knows only the count it was last given, which the order may since have changed.
            if (live() && Number(line.quantity) <= 1) remove?.run();
          }}
          @wt-change=${(event: CustomEvent<{ value: number | null }>) => {
            event.stopPropagation();
            if (live()) {
              if (event.detail.value !== null && group !== undefined)
                group.step(event.detail.value);
              else if (event.detail.value !== null)
                store.setLineQuantity(store.lines.indexOf(line), String(event.detail.value));
              else if (remove?.allowed && Number(line.quantity) <= 1) {
                this.#confirmRemove = line;
                this.#host.requestUpdate();
              }
            }
            (event.currentTarget as WtStepper).value =
              group === undefined ? Number(line.quantity) : (event.detail.value ?? count);
          }}
        ></wt-stepper>`
      : !this.sheet && remove?.allowed && remove.binWithoutStepper
        ? html`<wt-button
            variant="secondary"
            icon="menu-delete"
            data-draft-open-remove
            aria-label=${fill(t("action.remove_named"), { label: name })}
            @click=${() => {
              if (live()) remove.run();
            }}
          ></wt-button>`
        : nothing;
    const price = formatMoney(line.product.unitPrice, currentLocale());
    const unitPrice = soldByTheUnit(line.product)
      ? count > 1
        ? dishUnitPrice(price, "")
        : price
      : dishUnitPrice(price, unitName(line.product));
    const members = (group?.lines ?? [line]).map((member) => prices?.get(member));
    const included = members.every((member): member is CoursePrice => member?.covered === true);
    const subtitle = `${included ? coursePriceText(together(members)) : unitPrice} · ${t("floor.job_not_sent")}${soldOut ? ` · ${t("basket.blocked.unavailable")}` : ""}`;
    return html`<div slot=${slot} data-draft-open=${index}>
      ${
        this.sheet
          ? html`<div data-draft-open-info>
              ${
                saved
                  ? savedFacts(saved, { subtitle, control: stepper })
                  : dishFacts(line.product, {
                      name: stepped ? name : draftDishText(name, line),
                      subtitle,
                      control: stepper,
                    })
              }
            </div>`
          : html`<div class="draft-open-info" data-draft-open-info>${dishFacts(line.product)}</div>
              <div class="draft-open-acts">
                ${stepper}${[false, true].map((note) => this.#detailButton(note, disabled, details))}
              </div>`
      }
      ${this.sheet ? [false, true].map((note) => this.#detailButton(note, disabled, details)) : nothing}
      ${saved?.discount}
      ${
        this.sheet && remove?.move
          ? html`<button
              type="button"
              data-row-choice
              data-sent-action
              data-draft-open-move
              @click=${(event: Event) => {
                if (live()) remove.move?.(event);
              }}
            >
              ${dishSheetAction("menu-move", t("table.move_to_another_bill"), true)}
            </button>`
          : nothing
      }
      ${
        this.sheet && remove?.allowed
          ? html`<button
              type="button"
              data-row-choice
              data-sent-action
              data-tone="danger"
              data-draft-open-remove
              aria-label=${fill(t("action.remove_named"), { label: name })}
              @click=${() => {
                if (live()) remove.run();
              }}
            >
              ${dishSheetAction("menu-remove", t("action.remove"), false)}
            </button>`
          : nothing
      }
    </div>`;
  }

  #detailButton(note: boolean, disabled: boolean, open: (event: Event, note: boolean) => void) {
    const label = t(note ? "line.note.button" : "line.options.button");
    return html`<button
      type="button"
      class=${this.sheet ? nothing : "draft-open-act"}
      ?data-row-choice=${this.sheet}
      ?data-sent-action=${this.sheet}
      ?data-draft-open-options=${!note}
      ?data-draft-open-note=${note}
      ?disabled=${disabled}
      @click=${(event: Event) => open(event, note)}
    >
      ${this.sheet ? dishSheetAction(note ? "menu-details" : "menu-edit", label, true) : label}
    </button>`;
  }
}

const openedRowStyles = css`
  [data-draft-open] [data-sheet-question] {
    ${menuSheetMessageStyles}
    padding-block-end: var(--wt-space-3);
    border-block-end: var(--wt-field-line-width) solid var(--wt-color-border);
    font-size: var(--wt-menu-row-label-size);
  }
  .draft-family-controls > :is(wt-row-actions, .draft-row-split) {
    grid-area: 1 / 2;
  }
  .draft-family-controls > wt-row-actions {
    margin-inline-end: var(--wt-tap-min);
  }
  .draft-family-controls > wt-row-actions .draft-family-row {
    min-height: calc(var(--wt-tap-min) + var(--wt-space-3) - var(--wt-field-line-width));
    grid-template-columns: minmax(0, 1fr) auto;
    column-gap: 0;
    box-shadow: none;
  }
  .draft-family-controls > .draft-row-split {
    justify-self: end;
  }
  .draft-family-controls > .draft-row-split[aria-expanded="true"] wt-icon {
    transform: rotate(180deg);
  }
  .draft-open-info {
    grid-column: 1 / -1;
    padding: 0 var(--wt-space-2);
    font-size: var(--wt-font-size-sm);
    overflow-wrap: anywhere;
  }
  .draft-open-info wt-dish-facts {
    --wt-menu-row-padding-start: 0px;
    font-size: inherit;
  }
  .draft-open-info wt-dish-facts::part(facts) {
    padding: 0;
    font-size: inherit;
  }
  .draft-open-info [data-description] {
    margin: 0 0 var(--wt-space-1);
  }
  .draft-open-acts {
    grid-column: 1 / -2;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
    padding: var(--wt-space-1) var(--wt-space-2) var(--wt-space-2);
    padding-inline-end: var(--wt-space-2);
  }
  .draft-open-act {
    box-sizing: border-box;
    height: var(--wt-tap-min);
    margin: 0;
    padding: 0 var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
    color: var(--wt-color-text);
    font: inherit;
    font-size: var(--wt-font-size-md);
    font-weight: var(--wt-font-weight-bold);
    cursor: pointer;
  }
  .draft-open-act:focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }
`;

/** For the screen's own styles: everything it slots into a row, the opened row's controls included. */
export const draftSlotStyles = [
  draftRowSlotStyles,
  actionChoiceStyles,
  dishSheetStyles,
  openedRowStyles,
];
