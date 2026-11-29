import {
  CUSTOMER_MENU_PRINT_CHOICES,
  CUSTOMER_MENU_PRINT_LAYOUTS,
  DEFAULT_CUSTOMER_MENU_PRINT,
  SET_MENU_PRINT_LAYOUTS,
  printSectionsFor,
  type CustomerMenuPrintPreferences,
  type PrintSection,
} from "@waitron/shared";
import { baseStyles, disabledStyles, ReorderController, reorder } from "@waitron/ui";
import "@waitron/ui/src/components/wt-choice-tile.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { t } from "../i18n/t.js";

export const menuPrintStyles = css`
  .print-layout {
    display: grid;
    gap: var(--wt-space-2);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-md);
  }
  .print-layout-options {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2) var(--wt-space-1);
  }
  .print-layout-options wt-choice-tile {
    flex: 1 0 var(--wt-tap-min);
    max-inline-size: 100%;
  }
  .print-layout-options wt-choice-tile::part(button) {
    align-items: start;
    block-size: 100%;
    padding: var(--wt-space-2) 0;
    font-size: var(--wt-font-size-sm);
    text-align: center;
  }
  .print-layout-options wt-choice-tile::part(label) {
    order: 1;
    overflow-wrap: break-word;
  }
  .print-layout-options wt-choice-tile::part(check) {
    display: none;
  }
  .layout-diagram {
    display: flex;
    justify-content: center;
    gap: var(--wt-space-1);
    block-size: var(--wt-space-6);
    margin-block-end: var(--wt-space-2);
  }
  .layout-diagram span {
    inline-size: 65%;
    color: var(--wt-color-text-muted);
    background: repeating-linear-gradient(
      to bottom,
      currentColor 0 var(--wt-field-line-width),
      transparent var(--wt-field-line-width) var(--wt-space-1)
    );
  }
  [data-layout="two-columns"] .layout-diagram span {
    inline-size: 39%;
  }
  [data-layout="side-panel"] .layout-diagram span:last-child {
    inline-size: 27%;
    background: var(--wt-color-text-muted);
  }
  [data-layout="card"] .layout-diagram span {
    inline-size: 60%;
    background-size: 65% 100%;
    background-repeat: no-repeat;
    background-position: center;
    border-block-end: var(--wt-space-1) solid currentColor;
    background-clip: content-box;
    padding-block-end: var(--wt-space-1);
  }
  [data-layout="price-list"] .layout-diagram span {
    inline-size: 24%;
  }
  [data-layout="price-list"] .layout-diagram span:first-child {
    inline-size: 40%;
  }
`;

export function printSectionChoicesChanged(
  a: CustomerMenuPrintPreferences,
  b: CustomerMenuPrintPreferences,
) {
  const differentFlags = (left: string[] = [], right: string[] = []) =>
    left.length !== right.length || left.some((id) => !right.includes(id));
  return (
    a.sections.length !== b.sections.length ||
    a.sections.some((id, index) => id !== b.sections[index]) ||
    differentFlags(a.excludedSections, b.excludedSections) ||
    differentFlags(a.pageBreakSections, b.pageBreakSections) ||
    differentFlags(a.sidePanelSections, b.sidePanelSections)
  );
}

export function renderMenuPrintEditor(
  print: CustomerMenuPrintPreferences,
  menuId: string,
  sections: PrintSection[],
  saving: boolean,
  edit: (change: Partial<CustomerMenuPrintPreferences>) => void,
  standaloneSet = false,
) {
  const layouts = standaloneSet ? SET_MENU_PRINT_LAYOUTS : CUSTOMER_MENU_PRINT_LAYOUTS;
  return html`<div class="online-settings">
    <div class="online-appearance print-settings">
      <div class="print-layout">
        <span aria-hidden="true">${t("customer_menu.print_layout")}</span>
        <div
          class="print-layout-options"
          role="group"
          aria-label=${t("customer_menu.print_layout")}
        >
          ${layouts.map(
            (layout) =>
              html`<wt-choice-tile
                data-layout=${layout}
                .label=${t(`customer_menu.print_${layout}`)}
                .selected=${print.layout === layout}
                .disabled=${saving}
                @click=${() => edit({ layout })}
              >
                <span class="layout-diagram" slot="detail" aria-hidden="true">
                  <span></span>
                  ${
                    layout === "two-columns" || layout === "side-panel" || layout === "price-list"
                      ? html`<span></span>`
                      : nothing
                  }
                  ${layout === "price-list" ? html`<span></span>` : nothing}
                </span>
              </wt-choice-tile>`,
          )}
        </div>
      </div>
      ${Object.entries(CUSTOMER_MENU_PRINT_CHOICES).map(([choice, values]) => {
        const key = choice as keyof typeof CUSTOMER_MENU_PRINT_CHOICES;
        if (standaloneSet && key === "photos") return nothing;
        return html`<wt-segmented-control
          equal-width
          name=${`customer-print-${key}`}
          label=${t(`customer_menu.print_${key}`)}
          .options=${values.map((value) => ({
            value,
            label:
              value === "a3" || value === "a4" || value === "a5"
                ? value.toUpperCase()
                : t(`customer_menu.print_${value}`),
          }))}
          .value=${print[key]}
          .disabled=${saving}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            edit({ [key]: event.detail.value });
          }}
        ></wt-segmented-control>`;
      })}
    </div>
    ${
      !standaloneSet && sections.length
        ? html`<dashboard-menu-print-sections
            class="online-card"
            .available=${sections.map((section) =>
              section.id === menuId
                ? { ...section, name: t("customer_menu.print_outside_sections") }
                : section,
            )}
            .menuId=${menuId}
            .print=${print}
            .saving=${saving}
            @print-choices=${(event: CustomEvent<Partial<CustomerMenuPrintPreferences>>) => edit(event.detail)}
          ></dashboard-menu-print-sections>`
        : nothing
    }
  </div>`;
}

@customElement("dashboard-menu-print-sections")
export class MenuPrintSections extends LitElement {
  static override styles = [
    baseStyles,
    ReorderController.styles,
    css`
      :host {
        display: block;
        min-inline-size: 0;
      }
      table {
        inline-size: 100%;
        border-collapse: collapse;
      }
      caption {
        padding-block-end: var(--wt-space-2);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        text-align: start;
      }
      tr + tr td {
        border-block-start: 1px solid var(--wt-color-border);
      }
      td {
        overflow-wrap: anywhere;
      }
      [data-side-panel] td:nth-child(-n + 2) {
        vertical-align: top;
      }
      td:first-child {
        padding: 0;
      }
      td:first-child,
      td:last-child {
        inline-size: 1%;
      }
      label {
        display: flex;
        align-items: center;
        gap: var(--wt-space-1);
        min-block-size: var(--wt-tap-min);
      }
      input {
        accent-color: var(--wt-color-primary);
      }
      .page-break {
        padding-inline-start: var(--wt-space-2);
        white-space: nowrap;
      }
      .page-break:has(input:disabled) {
        ${disabledStyles}
      }
    `,
  ];

  @property({ attribute: false }) menuId?: string;
  @property({ attribute: false }) available: PrintSection[] = [];
  @property({ attribute: false }) print = DEFAULT_CUSTOMER_MENU_PRINT;
  @property({ type: Boolean }) saving = false;
  @state() private dragOrder?: string[];

  get #rows() {
    return printSectionsFor(this.available, this.print, this.menuId);
  }
  #order() {
    return this.dragOrder ?? this.#rows.map(({ id }) => id);
  }

  readonly #reorder = new ReorderController(
    this,
    {
      order: () => this.#order(),
      move: (id, to, via) => {
        const order = this.#order();
        const moved = reorder(order, order.indexOf(id), to);
        if (via === "key") this.#edit({ sections: moved });
        else this.dragOrder = moved;
      },
      drop: () => {
        const order = this.dragOrder;
        this.dragOrder = undefined;
        if (order?.some((id, index) => id !== this.#order()[index]))
          this.#edit({ sections: order });
      },
      label: (id) => this.available.find((section) => section.id === id)?.name ?? "",
      busy: () => this.saving,
      get reorderLabel() {
        return t("members.reorder");
      },
    },
    { announce: () => t("action.reordered") },
  );

  #edit(change: Partial<CustomerMenuPrintPreferences>) {
    const rows = this.#rows;
    const panel = this.print.sidePanelSections;
    const detail = {
      sections: rows.map(({ id }) => id),
      excludedSections: rows.filter(({ included }) => !included).map(({ id }) => id),
      pageBreakSections: rows.filter(({ newPage }) => newPage).map(({ id }) => id),
      ...(panel && {
        sidePanelSections: rows.map(({ id }) => id).filter((id) => panel.includes(id)),
      }),
      ...change,
    };
    this.print = { ...this.print, ...detail };
    this.dispatchEvent(new CustomEvent("print-choices", { detail }));
  }

  #toggle(
    key: "excludedSections" | "pageBreakSections" | "sidePanelSections",
    id: string,
    on: boolean,
  ) {
    const selected = new Set(this.print[key]);
    if (on) selected.add(id);
    else selected.delete(id);
    this.#edit({ [key]: this.#rows.map((row) => row.id).filter((rowId) => selected.has(rowId)) });
  }

  protected override render() {
    if (this.available.length === 0) return nothing;
    const rows = new Map(this.#rows.map((row) => [row.id, row]));
    return html`<table ?data-side-panel=${this.print.layout === "side-panel"}>
        <caption>
          ${t("customer_menu.print_sections")}
        </caption>
        <tbody>
          ${repeat(
            this.#order(),
            (id) => id,
            (id) => {
              const row = rows.get(id);
              if (!row) return nothing;
              return html`<tr>
                <td>${this.#reorder.handle(id)}</td>
                <td>
                  <label
                    ><input
                      type="checkbox"
                      .checked=${row.included}
                      ?disabled=${this.saving}
                      @change=${(event: Event) => this.#toggle("excludedSections", id, !(event.target as HTMLInputElement).checked)}
                    />${row.name}</label
                  >
                </td>
                <td>
                  <label class="page-break"
                    ><input
                      type="checkbox"
                      .checked=${row.newPage}
                      ?disabled=${this.saving || !row.included}
                      aria-label=${`${t("customer_menu.print_new_page")}: ${row.name}`}
                      @change=${(event: Event) => this.#toggle("pageBreakSections", id, (event.target as HTMLInputElement).checked)}
                    />${t("customer_menu.print_new_page")}</label
                  >
                  ${
                    this.print.layout === "side-panel"
                      ? html`<label
                          class="page-break"
                          @mousedown=${(event: MouseEvent) => {
                            const input = (event.currentTarget as HTMLLabelElement).querySelector(
                              "input",
                            )!;
                            if (event.button !== 0 || input.disabled) return;
                            // Moving focus to the tabs above can scroll this row away before mouseup.
                            event.preventDefault();
                            input.focus({ preventScroll: true });
                          }}
                          ><input
                            type="checkbox"
                            .checked=${this.print.sidePanelSections?.includes(id) ?? false}
                            ?disabled=${this.saving || !row.included}
                            aria-label=${`${t("customer_menu.print_side-panel")}: ${row.name}`}
                            @change=${(event: Event) => this.#toggle("sidePanelSections", id, (event.target as HTMLInputElement).checked)}
                          />${t("customer_menu.print_side-panel")}</label
                        >`
                      : nothing
                  }
                </td>
              </tr>`;
            },
          )}
        </tbody>
      </table>
      ${this.#reorder.liveRegion()}`;
  }
}
