import { fill, t } from "../i18n/t.js";
import type { LitElement, ReactiveController } from "lit";
import {
  FOOT_PRESS_GUARD_MS,
  MOVED_PRESS_GUARD_MS,
  holdPressesWhileBusy,
} from "@waitron/ui/src/busy-press.js";
import { html, nothing, type TemplateResult } from "lit";
import { orderSheetInsets, placeOrderPanels } from "./table-action-panel-placement.js";

type Content = TemplateResult | typeof nothing;

interface OrderColumn {
  wide: boolean;
  counter?: { headScrolls: boolean; round: boolean };
  menuOpen: boolean;
  label: string | typeof nothing;
  orderId?: string | undefined;
  heading?: Content;
  top: Content;
  notices?: HTMLElement | typeof nothing;
  menu?: ((hidden: boolean) => TemplateResult) | undefined;
  rows: TemplateResult;
  panel?: Content;
  docked?: boolean;
  foot: TemplateResult;
  dialogs?: Content;
}

export function orderBack(place: string, disabled: boolean, open: () => void) {
  return {
    label: fill(t("paid.back_to"), { place: place || t("floor.all_zones") }),
    disabled,
    open,
  };
}

export function counterTopBar(noteMenu: Content, back?: ReturnType<typeof orderBack>) {
  return orderTopBar({
    inert: false,
    back,
    title: html`<slot name="counter-title" slot="title"></slot>`,
    actions: html`<div slot="action">${noteMenu}</div>`,
  });
}

export function orderTopBar(options: {
  back?: ReturnType<typeof orderBack> | undefined;
  inert: boolean;
  title: TemplateResult;
  actions: Content;
}) {
  return html`<wt-top-bar
    data-order-top-bar
    single-line
    part="top-bar"
    back-icon="chevron-left"
    back-label=${options.back?.label ?? ""}
    ?back-disabled=${options.back?.disabled}
    @wt-back=${options.back?.open}
    ?inert=${options.inert}
  >
    ${options.title} ${options.actions}
  </wt-top-bar>`;
}

/** Keep the menu mounted between views so its open section and search survive. */
export function orderColumn(column: OrderColumn) {
  const { counter } = column;
  const columns = column.wide && column.menu !== undefined;
  const covered = !columns && column.menuOpen;
  const docked = column.docked ?? true;
  return html`
    <section
      class=${`screen${columns ? " columns" : ""}${counter ? " sale-grid" : ""}`}
      data-order-id=${column.orderId ?? nothing}
      aria-label=${column.label}
    >
      ${column.heading} ${column.top} ${column.notices}
      <div class="layout">
        ${
          column.menu === undefined
            ? html`<section class="draft-pane" data-draft-pane>${column.rows}</section>`
            : html`<div class=${columns ? "ordering side-by-side" : "ordering"}>
                ${column.menu(!columns && !covered)}
                <section
                  class=${counter ? "draft-pane basket-cell" : "draft-pane"}
                  ?data-head-scrolls=${counter?.headScrolls}
                  ?data-counter-round=${counter?.round}
                  ?inert=${covered}
                  tabindex=${counter && columns ? 0 : nothing}
                  data-draft-pane
                  aria-labelledby=${counter ? "counter-title" : "draft-title"}
                  ?hidden=${covered && !counter}
                >
                  ${column.rows}
                </section>
              </div>`
        }
        ${column.panel}
      </div>
      <div
        class=${docked ? "order-dock" : nothing}
        ?data-order-dock=${docked}
        ?hidden=${covered && !counter}
        ?inert=${covered}
      >
        ${column.foot}
      </div>
      ${column.dialogs}
    </section>
  `;
}

export function columnInsets(root: HTMLElement | DocumentFragment, wide: boolean) {
  return orderSheetInsets(wide ? root.querySelector("[data-draft-pane]") : null);
}

export function placeColumnPanels(root: HTMLElement | DocumentFragment, wide: boolean) {
  placeOrderPanels(root, () => columnInsets(root, wide));
}

export class OrderFootPresses implements ReactiveController {
  #previous?: string;
  #until = 0;
  readonly #listening = new WeakSet<HTMLElement>();

  constructor(private readonly host: LitElement) {
    host.addController(this);
  }

  hostUpdated(): void {
    const dock = this.host.renderRoot.querySelector<HTMLElement>("[data-order-dock]");
    if (!dock) return;
    const tender = dock.querySelector("till-tender-pay");
    if (tender) void tender.updateComplete.then(() => this.#read(dock, tender.shadowRoot!));
    else this.#read(dock, dock);
  }

  #read(dock: HTMLElement, root: ParentNode): void {
    const menu = dock.inert
      ? this.host.renderRoot.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-menu-foot]")
      : null;
    const bar = root.querySelector("[data-order-foot-bar], [data-selection-foot]");
    if (dock.inert ? !menu || menu.closest("[hidden]") : !bar) return;
    // Refusal actions in the message slot stay available when the buttons change.
    const buttons = menu
      ? [menu]
      : [...bar!.querySelectorAll<HTMLElementTagNameMap["wt-button"]>(":scope > wt-button")];
    const actions = menu
      ? "order"
      : buttons
          .map((button) =>
            [
              button.dataset.foot,
              button.dataset.draftAction,
              button.hasAttribute("data-selected-bin"),
              button.hasAttribute("data-pay-and-send"),
              button.hasAttribute("data-pay-sheet") && button.unavailable,
            ].join(":"),
          )
          .join("|");
    if (this.#previous !== undefined && actions !== this.#previous) {
      // A second press on a closing button would free the table.
      const freesTable =
        this.#previous.startsWith("close-") && buttons[0]?.dataset.foot === "finish";
      this.#until = performance.now() + (freesTable ? MOVED_PRESS_GUARD_MS : FOOT_PRESS_GUARD_MS);
    }
    this.#previous = actions;
    for (const button of buttons) {
      if (this.#listening.has(button)) continue;
      this.#listening.add(button);
      holdPressesWhileBusy(button, () => performance.now() < this.#until);
    }
  }
}
