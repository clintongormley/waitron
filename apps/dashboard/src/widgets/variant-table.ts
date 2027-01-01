import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import {
  EMPTY_REQUIRED,
  fieldFeedbackStyles,
  itemEditLink,
  rowActionTail,
  rowActivate,
  rowActivateStyles,
  ReorderController,
  reorder,
  visuallyHiddenStyles,
  type ReorderModel,
} from "@waitron/ui";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import "@waitron/ui/src/components/wt-switch.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import type { ProductEditorVariant } from "../api/client.js";
import { fill, t } from "../i18n/t.js";
import { priceText } from "./form-fields.js";

interface VariantRow {
  key: string;
  variant: ProductEditorVariant;
}

/**
 * A plain `<table>`, deliberately NOT `wt-data-table`: the rows are a draft being edited in place,
 * not an administrative collection to sort and search.
 *
 * The host owns the variants. Every row action leaves as an event carrying the row's INDEX, which
 * is the same index in the array the host handed over — deleted rows included.
 *
 * The name shown is the STAFF name. The customer-facing name belongs to a receipt or a menu.
 */
@customElement("dashboard-variant-table")
export class VariantTable extends LitElement {
  static override styles = [
    emptyReadMessageStyles,
    ReorderController.styles,
    rowActivateStyles,
    fieldFeedbackStyles,
    css`
      :host {
        /* Not the raised surface: that is the dialog panel's own colour, so the tint would not show. */
        --wt-row-activate-surface: var(--wt-color-bg);
        display: block;
        container-type: inline-size;
      }
      /* Where the columns cannot fit, the table scrolls sideways inside its own box rather than
         widening the dialog. */
      .wrap {
        overflow-x: auto;
      }
      table {
        width: 100%;
        border-collapse: collapse;
        color: var(--wt-color-text);
        font-family: var(--wt-font-family);
        font-size: var(--wt-font-size-md);
      }
      th,
      td {
        padding: var(--wt-space-2) var(--wt-space-1);
        text-align: start;
        vertical-align: middle;
        border-bottom: 1px solid var(--wt-color-border);
      }
      th {
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
      }
      /* The grip, the switch and the row menu are a tap target tall and the name and price are
         text, so the cells start at their top and each text cell is padded by half the difference:
         a one-line row reads as one line, and a wrapping name keeps the rest on its first line.
         The --wt-space-2 term repeats the cell padding of the th, td rule above and must change
         with it. Guard, weaker than its name: the wrapping-name case in variant-table.test.ts
         holds the first line only; nothing holds a one-line row or the --wt-space-2 term. */
      tbody td {
        vertical-align: top;
      }
      tbody td:is(:nth-child(2), :nth-child(3)) {
        padding-block-start: calc(var(--wt-space-2) + (var(--wt-tap-min) - 1lh) / 2);
      }
      /* The grip and the row menu are each a tap-target-wide button that already centres its icon,
         so their cells need no inline padding. */
      th:first-child,
      td:first-child,
      th:last-child,
      td:last-child {
        padding-inline: 0;
      }
      /* The name is the one column that may break inside a word, so it is what gives way when a
         row is short of room. */
      th:nth-child(2),
      td:nth-child(2) {
        overflow-wrap: anywhere;
      }
      td:nth-child(2) {
        max-width: var(--wt-cell-name-max-width);
      }
      .price-heading {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2);
      }
      [data-test="pricing-unit"]::part(button) {
        border: 0;
        padding-inline: 0;
        color: var(--wt-color-primary-text);
      }
      [data-test="pricing-unit"] wt-icon {
        color: var(--wt-color-primary);
      }
      /* An amount never breaks inside the number. */
      /* The last button reaches the table's scroll clip. Keep its outline inside the button. */
      wt-row-actions::part(trigger):focus-visible {
        outline-offset: calc(-1 * var(--wt-focus-offset));
      }
      .amount {
        white-space: nowrap;
      }
      /* Shown only on a narrow table, where the price moves under the name. */
      .stacked-price {
        display: none;
      }
      /* On a narrow table the price moves under the name and its own column goes, taking the
         heading's unit button with it; the price field above the table has a unit button that
         opens the same chooser. The name column takes what the grip, Available and row menu
         columns leave, and is never narrower than its widest price. An Available heading longer
         than its cap runs on into the row menu's empty heading. Receipt: the --wt-cell-name-max-width entry in
         docs/developers/design-system.md; guard: the phone-width cases in product-editor.test.ts. */
      @container (max-width: 30rem) {
        th:nth-child(2) {
          width: 100%;
        }
        th:nth-child(3),
        td:nth-child(3) {
          display: none;
        }
        /* A secondary line, in the small size, so a four-digit price with its sign still fits a
           320px phone with the text sizes raised. */
        .stacked-price {
          display: block;
          font-size: var(--wt-font-size-sm);
          margin-block-start: var(--wt-space-1);
        }
        th:nth-child(4) {
          max-width: calc(var(--wt-tap-min) + var(--wt-space-6));
        }
      }
      /* A rejected row is marked in the row itself: a message above Save alone does not say
         WHICH variant is wrong, and these rows have no field of their own to attach it to. */
      tr.invalid td:first-child {
        border-inline-start: 2px solid var(--wt-color-danger);
      }
      /* Let the message use the space beneath the price without sizing the name column. */
      @container (width > 30rem) {
        .row-message {
          contain: inline-size;
        }
        .row-message > div {
          inline-size: 50cqw;
        }
      }
      .muted {
        color: var(--wt-color-text-muted);
      }
      .notice {
        margin: var(--wt-space-2) 0 0;
        color: var(--wt-color-text-muted);
        font-family: var(--wt-font-family);
      }
      .visually-hidden {
        ${visuallyHiddenStyles}
      }
    `,
  ];

  @property({ attribute: false }) variants: ProductEditorVariant[] = [];
  @property({ attribute: false }) editHref?: (id: string) => string | null;
  @property({ attribute: false }) openHref?: (id: string) => string | null;
  /** The product's own price, which a variant with no price of its own sells at. */
  @property() basePrice = "";
  /** True while the product has changes not yet saved: opening a variant's page would leave them
   * behind, so Open is held until they are saved. */
  @property({ type: Boolean }) openBlocked = false;
  /** The product's unit as the price heading's button names it. */
  @property() unitLabel = "";
  @property({ type: Boolean }) busy = false;
  /** A problem with one row, keyed by that row's index in `variants`. The host validates; this
   * only shows what it reports, beside the row it belongs to. */
  @property({ attribute: false }) errors: Record<number, string> = {};
  @property({ attribute: false }) deletedIds: ReadonlySet<string> = new Set();
  /** Every row in list order, hidden ones included. A reorder rewrites this before the host
   * confirms it. */
  @state() private rows: VariantRow[] = [];
  #nextKey = 0;
  /** The row whose Delete, Remove or Keep was just chosen. The host hands that variant back as a new
   * object, which re-keys the row and destroys the control holding focus, so focus is put back once
   * the new variants arrive. */
  #refocus: number | null = null;

  readonly #reorder = new ReorderController(
    this,
    {
      order: () => this.#visible().map((row) => row.key),
      move: (key, to) => this.#move(key, to),
      // The deleted rows left off the screen would otherwise make Escape put the row back on the
      // wrong side of them.
      keepPlace: (key) => {
        const at = this.rows.findIndex((row) => row.key === key);
        return () => this.#place(key, at);
      },
      label: (key) => this.#label(this.rows.find((row) => row.key === key)?.variant),
      busy: () => this.busy,
      get reorderLabel(): string {
        return t("editor.reorder_variant");
      },
    } satisfies ReorderModel,
    { announce: () => t("action.reordered") },
  );

  /** Puts focus on a row's actions trigger. A row just drawn has a trigger only once its menu has
   * rendered, so this waits for that. */
  async focusRow(index: number): Promise<void> {
    const menu = this.shadowRoot?.querySelector<LitElement>(`[data-test="actions-${index}"]`);
    await menu?.updateComplete;
    menu?.focus();
  }

  /** Puts focus back on the price heading's unit button, once the chooser it opened has closed. */
  async focusUnit(): Promise<void> {
    await this.updateComplete;
    this.shadowRoot?.querySelector<HTMLElement>('[data-test="pricing-unit"]')?.focus();
  }

  #shows(variant: ProductEditorVariant): boolean {
    return variant.id === undefined || !this.deletedIds.has(variant.id);
  }

  #visible(): VariantRow[] {
    return this.rows.filter((row) => this.#shows(row.variant));
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("variants")) this.#rekey();
  }

  override updated(changed: PropertyValues<this>): void {
    if (!changed.has("variants") || this.#refocus === null) return;
    const index = this.#refocus;
    this.#refocus = null;
    // The same row while it is still on screen; otherwise the next row on screen (a variant never
    // saved leaves the list, so the one after it now holds its index), then the last one. With no
    // row left on screen the next control is outside the table, so the host places focus.
    const shown = this.rows.flatMap((row, i) => (this.#shows(row.variant) ? [i] : []));
    const target = shown.find((i) => i >= index) ?? shown.at(-1);
    if (target !== undefined) void this.focusRow(target);
  }

  /** Re-reads the host's variants into rows, returning the rows it had not seen before. */
  #rekey(): VariantRow[] {
    // Keys follow the variant OBJECT, so the array coming back from a host that applied a reorder
    // carries the same keys in the same order — which is what keeps a keyboard user's focus on the
    // row they just moved. A host that rebuilds its variants mints new keys and merely loses that
    // focus; it never moves the wrong row, because a key that is gone matches no handle.
    const previous = new Map(this.rows.map((row) => [row.variant, row.key]));
    const added: VariantRow[] = [];
    this.rows = this.variants.map((variant) => {
      const key = previous.get(variant);
      if (key === undefined) {
        const row = { key: `variant-${++this.#nextKey}`, variant };
        added.push(row);
        return row;
      }
      previous.delete(variant);
      return { key, variant };
    });
    return added;
  }

  #label(variant: ProductEditorVariant | undefined): string {
    return variant?.name.trim() || t("editor.variant");
  }

  #emit(name: string, detail: Record<string, unknown>): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  /** `to` is a position among the rows on screen. The row lands where the visible row now at that
   * position is in the whole list, which keeps the visible rows' order what the person made it
   * while the hidden rows stay where they were relative to their neighbours. */
  #move(key: string, to: number): void {
    const target = this.#visible()[to];
    this.#place(key, target === undefined ? -1 : this.rows.indexOf(target));
  }

  /** Moves a row to `at` in the whole list, hidden rows included, and tells the host. */
  #place(key: string, at: number): void {
    const from = this.rows.findIndex((row) => row.key === key);
    // A key that no longer names a row, a place no longer in the list, or a move that lands where it
    // started would otherwise be reported to the host as a move — one of them from index -1.
    if (from < 0 || at < 0 || at >= this.rows.length || from === at) return;
    this.rows = reorder(this.rows, from, at);
    this.#emit("wt-reorder", { from, to: at });
  }

  #action(
    name: string,
    index: number,
    label: string,
    icon: string,
    variant: "secondary" | "danger",
    blocked = false,
  ) {
    return html`<wt-button
      icon=${icon}
      variant=${variant}
      data-test=${`${name}-${index}`}
      .disabled=${this.busy || blocked}
      @click=${(event: Event) => {
        event.stopPropagation();
        if (this.busy || blocked) return;
        if (name === "remove" || name === "restore") this.#refocus = index;
        this.#emit(`wt-${name}`, name === "edit" ? { index, via: "menu" } : { index });
      }}
      >${label}</wt-button
    >`;
  }

  #row(row: VariantRow, index: number) {
    const { variant } = row;
    const label = this.#label(variant);
    const error = this.errors[index] ?? "";
    const href = variant.id !== undefined && variant.active ? this.editHref?.(variant.id) : null;
    const openHref =
      variant.id !== undefined && variant.active && !this.busy && !this.openBlocked
        ? this.openHref?.(variant.id)
        : null;
    const edit = (via: "row" | "menu") => this.#emit("wt-edit", { index, via });
    const price =
      variant.unitPrice !== null
        ? html`<span class="amount">${priceText(variant.unitPrice)}</span>`
        : this.basePrice
          ? html`<span class="muted inherited"
              ><span class="amount">${priceText(this.basePrice)}</span></span
            >`
          : nothing;
    return html`<tr
      aria-invalid=${!!error}
      class=${error ? "invalid" : ""}
      data-test=${`row-${index}`}
    >
      <td>${this.#reorder.handle(row.key)}</td>
      <td>
        ${rowActivate({
          label: `${t("action.edit")}: ${label}`,
          ...(href ? { href, draggable: false } : {}),
          onClick: () => edit("row"),
          disabled: this.busy,
          test: `edit-row-${index}`,
        })}
        ${label}
        ${
          variant.active
            ? nothing
            : html`<span class="muted" data-test=${`inactive-${index}`}
                >${t("product.variant_delete_pending_badge")}</span
              >`
        }
        ${
          price === nothing
            ? nothing
            : html`<span class="stacked-price" data-test=${`stacked-price-${index}`}
                ><span class="visually-hidden">${t("product.price")}</span> ${price}</span
              >`
        }
        ${
          error && error !== EMPTY_REQUIRED
            ? html`<div class="row-message">
                <div><p class="error" data-test=${`error-${index}`}>${error}</p></div>
              </div>`
            : nothing
        }
      </td>
      <td>${price}</td>
      <td>
        <wt-switch
          name=${`available-${index}`}
          data-test=${`available-${index}`}
          label=${t("editor.available")}
          .accessibleName=${variant.name}
          hide-label
          .checked=${variant.available}
          .disabled=${this.busy}
          @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
            // Stop the switch's own event before re-emitting, or the host counts one change twice.
            event.stopPropagation();
            if (this.busy) return;
            this.#emit("wt-toggle-available", { index, available: event.detail.checked });
          }}
        ></wt-switch>
      </td>
      <td>
        <wt-row-actions
          data-test=${`actions-${index}`}
          label=${`${t("editor.variant_actions")}: ${label}`}
          >${
            variant.id === undefined
              ? nothing
              : openHref
                ? itemEditLink({
                    test: `open-${index}`,
                    href: openHref,
                    disabled: false,
                    draggable: false,
                    content: t("editor.open_variant"),
                    icon: "menu-open",
                    open: () => this.#emit("wt-open", { index }),
                  })
                : this.#action(
                    "open",
                    index,
                    t("editor.open_variant"),
                    "menu-open",
                    "secondary",
                    this.openBlocked,
                  )
          }${
            href
              ? itemEditLink({
                  test: `edit-${index}`,
                  href,
                  disabled: this.busy,
                  draggable: false,
                  content: t("action.edit"),
                  open: () => edit("menu"),
                })
              : this.#action("edit", index, t("action.edit"), "menu-edit", "secondary")
          }${
            variant.active
              ? rowActionTail(true, [
                  this.#action(
                    "remove",
                    index,
                    // A variant never saved has no row to keep, so it is really removed.
                    t(variant.id === undefined ? "action.remove" : "action.delete"),
                    variant.id === undefined ? "menu-remove" : "menu-delete",
                    "secondary",
                  ),
                ])
              : html`<wt-menu-row
                  help=${t("help.products.keep_variant")}
                  help-label=${fill("help.badge_label", { part: t("product.keep_variant") })}
                  >${this.#action("restore", index, t("product.keep_variant"), "menu-undo", "secondary")}</wt-menu-row
                >`
          }</wt-row-actions
        >
      </td>
    </tr>`;
  }

  override render() {
    // Each row keeps its index in the whole list, which is what every row action reports.
    const visible = this.rows
      .map((row, index) => ({ row, index }))
      .filter(({ row }) => this.#shows(row.variant));
    return html`<div class="wrap">
        <table>
          <caption class="visually-hidden">
            ${t("editor.variants")}
          </caption>
          <thead>
            <tr>
              <th scope="col">
                <span class="visually-hidden">${t("editor.reorder_variant")}</span>
              </th>
              <th scope="col">${t("editor.name")}</th>
              <th scope="col">
                <span class="price-heading"
                  >${t("product.price")} ·
                  <wt-button
                    variant="ghost"
                    data-test="pricing-unit"
                    aria-label=${fill("editor.change_pricing_unit", { unit: this.unitLabel })}
                    aria-haspopup="dialog"
                    .disabled=${this.busy}
                    @click=${(event: Event) => {
                      event.stopPropagation();
                      if (this.busy) return;
                      this.#emit("wt-unit-click", {});
                    }}
                    >${this.unitLabel}<wt-icon name="chevron-down"></wt-icon></wt-button
                ></span>
              </th>
              <th scope="col">${t("editor.available")}</th>
              <th scope="col">
                <span class="visually-hidden">${t("editor.variant_actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            ${repeat(
              visible,
              ({ row }) => row.key,
              ({ row, index }) => this.#row(row, index),
            )}
          </tbody>
        </table>
      </div>
      ${
        visible.length
          ? nothing
          : html`<div data-test="no-variants">
              ${emptyReadMessage(t("editor.variants_all_deleted"))}
            </div>`
      }
      ${
        this.openBlocked && visible.some(({ row }) => row.variant.id !== undefined)
          ? html`<p class="notice" data-test="open-blocked">${t("editor.open_variant_blocked")}</p>`
          : nothing
      }
      ${this.#reorder.liveRegion()}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-variant-table": VariantTable;
  }
}
