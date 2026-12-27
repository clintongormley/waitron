import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-icon-button.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import {
  actionChoiceCheck,
  actionChoiceStyles,
  type WtRowActions,
} from "@waitron/ui/src/components/wt-row-actions.js";
import type { orderBack } from "../screens/order-column.js";
import type { MenuState } from "../api/client.js";
import { clockTime, fill, t } from "../i18n/t.js";
import { orderableMenus } from "../menu-filter.js";
import { scrollAncestors } from "@waitron/ui/src/reorder-table.js";
import { chosenWhileClosed } from "../state/closed-order.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { menuPeriod, type MenuPeriodRow } from "../state/menu-period.js";
import { dropdownBoxChevron, dropdownBoxStyles } from "./dropdown-box-styles.js";

interface SwitcherMenu {
  id: string;
  name: string;
  closedOrderKey?: string;
  isDefault: boolean;
  orderable: boolean;
  audience: "customer" | "staff";
  /** On an ended menu still offered to the order: when its last dish stops. */
  until?: string;
  /** On a menu held since its period ended: that period's name. */
  held?: string;
}

function listed(
  menus: readonly SwitcherMenu[],
  service: MenuState["service"] | null,
): SwitcherMenu[] {
  const orderable = orderableMenus(menus);
  const ended = orderable.filter((menu) => menu.until !== undefined || menu.held !== undefined);
  const current = orderable.filter(
    (menu) =>
      !ended.includes(menu) && (service?.open !== false || chosenWhileClosed(service, menu)),
  );
  return [...current, ...ended];
}

function rowName(menu: SwitcherMenu): string {
  return menu.until === undefined
    ? menu.name
    : fill(t("menu.ended_until"), { menu: menu.name, time: clockTime(Date.parse(menu.until)) });
}

const PERIOD_ID = "menu-period";

function periodRow(row: MenuPeriodRow): TemplateResult {
  return html`<dt>${row.label}</dt>
    <dd>
      <strong>${row.name}</strong>${
        row.detail === null ? nothing : html` <span class="when-detail">${row.detail}</span>`
      }
    </dd>`;
}

/**
 * The box at the top of the menu naming the menu on show. It drops down a panel saying which
 * period is on now and which comes next, above the menus that can be ordered from now.
 */
@customElement("till-menu-switcher")
export class TillMenuSwitcher extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
  }

  static override styles = [
    baseStyles,
    actionChoiceStyles,
    dropdownBoxStyles,
    css`
      /* With the menu browser's own gap of --wt-space-2, the frame's 10 above search. */
      :host([slot="menu-picker"]) {
        margin-block-end: calc(var(--wt-space-1) / 2);
      }
      :host {
        min-inline-size: 0;
        display: flex;
        align-items: center;
      }
      wt-icon-button {
        margin-inline-start: calc(-1 * var(--wt-space-3));
      }
      wt-icon-button::part(button) {
        --wt-font-size-md: calc(var(--wt-space-4) + var(--wt-space-1));
        color: var(--wt-color-primary-text);
        background: transparent;
        border: none;
      }
      .menu-box {
        flex: 1;
        min-inline-size: 0;
        display: block;
        --dropdown-box-padding-end: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
      }
      .menu-box[data-open]::part(trigger) {
        border-color: var(--wt-color-primary);
        box-shadow: 0 0 0 var(--wt-field-line-width) var(--wt-color-primary);
      }
      .menu-box::part(popup) {
        padding: 0;
        border-radius: calc(var(--wt-radius-md) + var(--wt-space-1));
      }
      .menu-box-trigger {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        min-inline-size: 0;
      }
      [data-menu-box-name] {
        flex: 1 1 auto;
        min-inline-size: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: var(--wt-font-size-till-action);
        font-weight: var(--wt-font-weight-bold);
      }
      .menu-box[data-open] .dropdown-box-chevron {
        rotate: 180deg;
      }
      .when {
        display: grid;
        grid-template-columns:
          minmax(calc(var(--wt-space-6) + var(--wt-space-4) + var(--wt-space-1)), max-content)
          minmax(0, 1fr);
        row-gap: calc(var(--wt-space-1) * 1.5);
        align-items: baseline;
        margin: 0;
        padding: calc(var(--wt-space-3) + var(--wt-space-1) / 2) var(--wt-space-4) var(--wt-space-3);
        font-size: var(--wt-font-size-md);
        /* Match the frame’s 20.25 px schedule line at 14 px and scale it with the text. */
        line-height: calc(20.25 / 14);
      }
      .when:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: calc(-1 * var(--wt-focus-offset));
      }
      .when dt {
        padding-inline-end: var(--wt-space-2);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
      }
      .when dd {
        margin: 0;
      }
      .when-detail {
        color: var(--wt-color-text-muted);
      }
      [role="menu"] [data-row-choice] {
        display: grid;
        grid-template-columns: calc(var(--wt-space-5) - var(--wt-space-1) / 2) minmax(0, 1fr);
        align-items: center;
        gap: var(--wt-space-3);
        min-height: var(--wt-field-height);
        padding: var(--wt-space-1) var(--wt-space-4);
        border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
        border-radius: 0;
      }
      [data-menu-row-name] {
        display: block;
        font-size: var(--wt-font-size-till-action);
        font-weight: var(--wt-font-weight-bold);
      }
      [data-menu-audience] {
        display: block;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-md);
      }
    `,
  ];

  @property({ attribute: false }) back?: ReturnType<typeof orderBack>;
  @property({ attribute: false }) menus: readonly SwitcherMenu[] = [];

  @property() selectedId = "";

  @property({ attribute: false }) service: MenuState["service"] | null = null;

  @state() private open = false;

  #scrollers: EventTarget[] = [];
  // Where opening scrolled a box to, so that scroll's own event does not close the panel.
  #raised: { scroller: HTMLElement; top: number } | null = null;

  /** Places the open panel again under the box, for a screen that has moved the box. */
  reposition(): void {
    this.renderRoot.querySelector<WtRowActions>("wt-row-actions")?.reposition();
  }

  close(): void {
    this.renderRoot.querySelector<WtRowActions>("wt-row-actions")?.hide();
  }

  override disconnectedCallback(): void {
    this.#watchScroll(false);
    super.disconnectedCallback();
  }

  /** The panel does not follow the box when something around it scrolls. */
  readonly #closeOnScroll = (event: Event): void => {
    const raised = this.#raised;
    if (raised?.scroller === event.currentTarget && raised.scroller.scrollTop === raised.top) {
      this.#raised = null;
      return;
    }
    this.close();
  };

  /** The panel opens only downwards (spec decision 2): where under the box there is no room for
   * Now, Next and two menus, scroll the nearest box that can so this box nears its top. */
  #raiseForRoom(): void {
    const box = this.renderRoot.querySelector<WtRowActions>("wt-row-actions")!;
    if (box.roomShortfall(2) <= 0) return;
    const gap = parseFloat(getComputedStyle(box).getPropertyValue("--wt-space-1")) || 0;
    const { top } = box.getBoundingClientRect();
    const scroller = scrollAncestors(this).find(
      (node): node is HTMLElement =>
        node instanceof HTMLElement &&
        /(auto|scroll)/.test(getComputedStyle(node).overflowY) &&
        node.scrollHeight > node.clientHeight,
    );
    if (scroller === undefined) return;
    const before = scroller.scrollTop;
    const edge = scroller.getBoundingClientRect().top + scroller.clientTop;
    scroller.scrollBy({ top: top - edge - gap, behavior: "instant" });
    if (scroller.scrollTop !== before) this.#raised = { scroller, top: scroller.scrollTop };
  }

  #watchScroll(open: boolean): void {
    this.#raised = null;
    for (const target of this.#scrollers) target.removeEventListener("scroll", this.#closeOnScroll);
    this.#scrollers = open ? scrollAncestors(this) : [];
    for (const target of this.#scrollers) target.addEventListener("scroll", this.#closeOnScroll);
  }

  #toggle(event: CustomEvent<{ open: boolean }>): void {
    event.stopPropagation();
    this.open = event.detail.open;
    this.#watchScroll(this.open);
    if (this.open) this.#raiseForRoom();
    if (this.open && this.renderRoot.querySelector('[role="menu"]') === null)
      this.renderRoot.querySelector<HTMLElement>(`#${PERIOD_ID}`)?.focus();
    this.dispatchEvent(
      new CustomEvent<{ open: boolean }>("menu-switcher-toggle", {
        detail: { open: this.open },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /** Picking the held menu is a pick too: it lets the order follow its new menus. */
  #pick(id: string): void {
    if (id === this.selectedId && this.menus.find((menu) => menu.id === id)?.held === undefined)
      return;
    this.dispatchEvent(
      new CustomEvent<{ id: string }>("menu-selected", {
        detail: { id },
        bubbles: true,
        composed: true,
      }),
    );
  }

  override render() {
    const menus = listed(this.menus, this.service);
    const name =
      menus.length === 0
        ? t("menu.none_on")
        : (menus.find((menu) => menu.id === this.selectedId)?.name ?? t("menu.switcher"));
    const period = menuPeriod(this.service);
    const many = menus.length > 1;
    const box = html`<wt-row-actions
      class="menu-box dropdown-box"
      opens-below
      stays-below
      starts-at-top
      fit-trigger
      ?data-open=${this.open}
      label=${`${t("menu.switcher")}: ${name}`}
      @wt-row-actions-toggle=${this.#toggle}
    >
      <span slot="trigger" class="menu-box-trigger">
        <span data-menu-box-name>${name}</span>
        ${dropdownBoxChevron}
      </span>
      <div class="menu-panel">
        ${
          period === null
            ? nothing
            : html`<dl id=${PERIOD_ID} class="when" tabindex=${menus.length === 0 ? "-1" : nothing}>
                ${periodRow(period.now)} ${period.next === null ? nothing : periodRow(period.next)}
              </dl>`
        }
        ${
          menus.length === 0
            ? nothing
            : html`<div
                role="menu"
                aria-label=${t("menu.switcher")}
                aria-describedby=${period === null ? nothing : PERIOD_ID}
              >
                ${menus.map(
                  (menu) =>
                    html`<button
                      type="button"
                      role="menuitemradio"
                      data-row-choice
                      data-menu-id=${menu.id}
                      aria-checked=${menu.id === this.selectedId ? "true" : "false"}
                      @click=${() => this.#pick(menu.id)}
                    >
                      ${actionChoiceCheck()}
                      <span>
                        <span data-menu-row-name>${rowName(menu)}</span>
                        ${
                          many
                            ? html`<span data-menu-audience
                                >${t(menu.audience === "staff" ? "menu.for_staff" : "menu.for_guests")}</span
                              >`
                            : nothing
                        }
                      </span>
                    </button>`,
                )}
              </div>`
        }
      </div>
    </wt-row-actions>`;
    return html`${
      this.back
        ? html`<wt-icon-button
            icon="chevron-left"
            label=${this.back.label}
            ?disabled=${this.back.disabled}
            @click=${this.back.open}
          ></wt-icon-button>`
        : nothing
    }${box}`;
  }
}

/** The menu box, slotted into the menu browser's head when `slotted`, else drawn on its own. */
export function menuSwitcher(
  menus: readonly SwitcherMenu[],
  selectedId: string,
  service: MenuState["service"] | null,
  slotted: boolean,
  back?: ReturnType<typeof orderBack>,
): TemplateResult {
  return html`<till-menu-switcher
    slot=${slotted ? "menu-picker" : nothing}
    .back=${back}
    .menus=${menus}
    .selectedId=${selectedId}
    .service=${service}
  ></till-menu-switcher>`;
}

declare global {
  interface HTMLElementTagNameMap {
    "till-menu-switcher": TillMenuSwitcher;
  }
}
