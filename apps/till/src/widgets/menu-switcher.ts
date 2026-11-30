import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { DROPDOWN_ICONS, baseStyles, registerIcons } from "@waitron/ui";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import {
  actionChoiceStyles,
  type WtRowActions,
} from "@waitron/ui/src/components/wt-row-actions.js";
import type { MenuState } from "../api/client.js";
import { t } from "../i18n/t.js";
import { orderableMenus } from "../menu-filter.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { menuPeriod, type MenuPeriodRow } from "../state/menu-period.js";
import { dropdownBoxStyles } from "./dropdown-box-styles.js";

registerIcons(DROPDOWN_ICONS);

interface SwitcherMenu {
  id: string;
  name: string;
  isDefault: boolean;
  orderable: boolean;
  audience: "customer" | "staff";
}

const PERIOD_ID = "menu-period";

/** The nearest element above `element` in the composed tree that scrolls, else the document. */
function scrollerAbove(element: Element): EventTarget {
  let node: Node | null = element.assignedSlot ?? element.parentNode;
  while (node !== null) {
    if (node instanceof ShadowRoot) node = node.host;
    else if (!(node instanceof Element)) break;
    else {
      if (/(auto|scroll)/.test(getComputedStyle(node).overflowY)) return node;
      node = node.assignedSlot ?? node.parentNode;
    }
  }
  return document;
}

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
      :host {
        display: block;
        min-inline-size: 0;
      }
      /* With the menu browser's own gap of --wt-space-2, the frame's 10 above search. */
      :host([slot="menu-picker"]) {
        margin-block-end: calc(var(--wt-space-1) / 2);
      }
      .menu-box {
        display: block;
        --dropdown-box-padding-end: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
        --wt-row-actions-offset: var(--wt-space-2);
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
        font-size: calc(var(--wt-font-size-lg) - var(--wt-field-line-width));
        font-weight: var(--wt-font-weight-bold);
      }
      .menu-box-chevron {
        flex: none;
        width: calc(var(--wt-font-size-lg) + var(--wt-space-1) / 2);
        height: calc(var(--wt-font-size-lg) + var(--wt-space-1) / 2);
      }
      .menu-box[data-open] .menu-box-chevron {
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
        font-size: calc(var(--wt-font-size-md) + var(--wt-field-line-width));
      }
      .when:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: calc(-1 * var(--wt-focus-offset));
      }
      .when dt {
        padding-inline-end: var(--wt-space-2);
        color: var(--wt-color-text-muted);
        font-size: calc(var(--wt-font-size-sm) + var(--wt-field-line-width));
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
        gap: 0;
        min-height: var(--wt-field-height);
        padding: var(--wt-space-1) var(--wt-space-4);
        border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
        border-radius: 0;
      }
      [role="menu"] [data-row-check] {
        color: var(--wt-color-primary);
      }
      [data-menu-row-name] {
        display: block;
        font-size: calc(var(--wt-font-size-lg) - var(--wt-field-line-width));
        font-weight: var(--wt-font-weight-bold);
      }
      [data-menu-audience] {
        display: block;
        color: var(--wt-color-text-muted);
        font-size: calc(var(--wt-font-size-sm) + var(--wt-field-line-width));
      }
    `,
  ];

  @property({ attribute: false }) menus: readonly SwitcherMenu[] = [];

  @property() selectedId = "";

  @property({ attribute: false }) service: MenuState["service"] | null = null;

  @state() private open = false;

  #scroller: EventTarget | null = null;

  /** Places the open panel again under the box, for a screen that has moved the box. */
  reposition(): void {
    this.renderRoot.querySelector<WtRowActions>("wt-row-actions")?.reposition();
  }

  override disconnectedCallback(): void {
    this.#watchScroll(false);
    super.disconnectedCallback();
  }

  /** The menu head is not pinned, so a scroll would leave the box behind its panel. */
  readonly #closeOnScroll = (): void => {
    this.renderRoot.querySelector<WtRowActions>("wt-row-actions")?.hide();
  };

  #watchScroll(open: boolean): void {
    this.#scroller?.removeEventListener("scroll", this.#closeOnScroll);
    this.#scroller = open ? scrollerAbove(this) : null;
    this.#scroller?.addEventListener("scroll", this.#closeOnScroll);
  }

  #toggle(event: CustomEvent<{ open: boolean }>): void {
    event.stopPropagation();
    this.open = event.detail.open;
    this.#watchScroll(this.open);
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

  #pick(id: string): void {
    if (id === this.selectedId) return;
    this.dispatchEvent(
      new CustomEvent<{ id: string }>("menu-selected", {
        detail: { id },
        bubbles: true,
        composed: true,
      }),
    );
  }

  override render() {
    const menus = this.service?.open === false ? [] : orderableMenus(this.menus);
    const name =
      menus.length === 0
        ? t("menu.none_on")
        : (menus.find((menu) => menu.id === this.selectedId)?.name ?? t("menu.switcher"));
    const period = menuPeriod(this.service);
    const many = menus.length > 1;
    return html`<wt-row-actions
      class="menu-box dropdown-box"
      opens-below
      fit-trigger
      ?data-open=${this.open}
      label=${`${t("menu.switcher")}: ${name}`}
      @wt-row-actions-toggle=${this.#toggle}
    >
      <span slot="trigger" class="menu-box-trigger">
        <span data-menu-box-name>${name}</span>
        <wt-icon class="menu-box-chevron" name="chevron-down" aria-hidden="true"></wt-icon>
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
                      <wt-icon data-row-check name="check" aria-hidden="true"></wt-icon>
                      <span>
                        <span data-menu-row-name>${menu.name}</span>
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
  }
}

/** The menu box, slotted into the menu browser's head when `slotted`, else drawn on its own. */
export function menuSwitcher(
  menus: readonly SwitcherMenu[],
  selectedId: string,
  service: MenuState["service"] | null,
  slotted: boolean,
): TemplateResult {
  return html`<till-menu-switcher
    slot=${slotted ? "menu-picker" : nothing}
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
