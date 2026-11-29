import {
  CUSTOMER_MENU_PRINT_CHOICES,
  DEFAULT_CUSTOMER_MENU_PRINT,
  printSectionsFor,
  type CustomerMenuPrintPreferences,
  type PrintSection,
} from "@waitron/shared";
import { baseStyles, disabledStyles, ReorderController, reorder } from "@waitron/ui";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { t } from "../i18n/t.js";

export function renderMenuPrintEditor(
  print: CustomerMenuPrintPreferences,
  menuId: string,
  sections: PrintSection[],
  saving: boolean,
  edit: (change: Partial<CustomerMenuPrintPreferences>) => void,
) {
  return html`<div class="online-settings">
    <div class="online-appearance print-settings">
      ${Object.entries(CUSTOMER_MENU_PRINT_CHOICES).map(([choice, values]) => {
        const key = choice as keyof typeof CUSTOMER_MENU_PRINT_CHOICES;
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
      sections.length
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
    const detail = {
      sections: rows.map(({ id }) => id),
      excludedSections: rows.filter(({ included }) => !included).map(({ id }) => id),
      pageBreakSections: rows.filter(({ newPage }) => newPage).map(({ id }) => id),
      ...change,
    };
    this.print = { ...this.print, ...detail };
    this.dispatchEvent(new CustomEvent("print-choices", { detail }));
  }

  #toggle(key: "excludedSections" | "pageBreakSections", id: string, on: boolean) {
    const selected = new Set(this.print[key]);
    if (on) selected.add(id);
    else selected.delete(id);
    this.#edit({ [key]: this.#rows.map((row) => row.id).filter((rowId) => selected.has(rowId)) });
  }

  protected override render() {
    if (this.available.length === 0) return nothing;
    const rows = new Map(this.#rows.map((row) => [row.id, row]));
    return html`<table>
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
                </td>
              </tr>`;
            },
          )}
        </tbody>
      </table>
      ${this.#reorder.liveRegion()}`;
  }
}
