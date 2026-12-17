import { dashboardReadNotice, dashboardReadNoticeStyles } from "./dashboard-read-notice.js";
import { invalidFieldsMessage } from "@waitron/dashboard-kit";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import { repeat } from "lit/directives/repeat.js";
import {
  rowActionTail,
  ListRefusalActions,
  baseStyles,
  belongsToComposition,
  draftScopeFor,
  FormFeedback,
  navigationGuardFor,
  saveActionState,
  submitOnEnter,
  type DataTableColumn,
  type DraftScope,
} from "@waitron/ui";
import { stringToCents } from "@waitron/shared";
import { validSurcharge } from "./set-menu-dish-choices.js";
import "./set-menu-copy-dishes.js";
import type { DashboardApi, SetMenuDetails, SetMenuLine } from "../api/client.js";
import { codeMessage, codeOf, fieldOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { productAddress } from "../navigation.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { ListWriteQueue } from "./section-writes.js";
import { structureProductEditLink } from "./menu-structure-edit-link.js";
import { titleRowStyles } from "./title-row.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-price-input.js";
import "@waitron/ui/src/components/wt-row-actions.js";

type Dish = SetMenuDetails["dishes"][number];
export type SetMenuDishesSaved = {
  details: SetMenuDetails;
  addedLines?: SetMenuLine[];
};

type PriceRefusal = { message: string; namesField: boolean };

const rowKey = (dish: Dish) => dish.menuItemId;
const surchargeFields = new Set(["grossPrice", "price", "surcharge"]);
const sameSurcharge = (a: string | null, b: string | null) =>
  a === null || b === null ? a === b : stringToCents(a) === stringToCents(b);

@customElement("dashboard-set-menu-dishes")
export class SetMenuDishes extends LitElement {
  static override styles = [
    baseStyles,
    ListRefusalActions.styles,
    dashboardReadNoticeStyles,
    titleRowStyles,
    css`
      :host {
        display: block;
      }
      .heading > h2 {
        margin: 0;
      }
      wt-data-table {
        isolation: isolate;
      }
      wt-data-table::part(column-surcharge) {
        inline-size: 0;
      }
      wt-data-table::part(dish-name) {
        overflow-wrap: anywhere;
      }
      wt-data-table::part(dish-surcharge) {
        inline-size: calc(var(--wt-space-6) * 4);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) details!: SetMenuDetails;
  @state() private prices = new Map<string, string>();
  @state() private refusals = new Map<string, PriceRefusal>();
  @state() private savingPrices = false;
  @state() private actionError = "";
  readonly #refusals = new ListRefusalActions(this, "wt-data-table", () => {
    this.actionError = "";
  });
  @state() private loadError: { error: unknown } | null = null;
  @state() private dialog: "add" | "copy" | Dish | null = null;

  showVariants(dish: Dish): void {
    if (dish.variants.length) this.dialog = dish;
  }

  readonly #writes = new ListWriteQueue();
  readonly #feedback = new FormFeedback(this);
  #scope?: DraftScope<boolean>;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#scope = draftScopeFor(this, {
      id: this,
      current: () => !this.savingPrices && this.#changes().length > 0,
      snapshot: (dirty) => dirty,
      equal: (before, after) => before === after,
      restore: () => this.#cancelPrices(),
    }).scope;
  }

  override disconnectedCallback(): void {
    this.#scope?.dispose();
    super.disconnectedCallback();
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (!changed.has("details")) return;
    const ids = new Set(this.details.dishes.map(rowKey));
    this.prices = new Map([...this.prices].filter(([id]) => ids.has(id)));
    this.refusals = new Map([...this.refusals].filter(([id]) => ids.has(id)));
    this.#scope?.changed();
  }

  #changes() {
    return (this.details?.dishes ?? []).flatMap((dish) => {
      const text = this.prices.get(dish.menuItemId);
      if (text === undefined) return [];
      const price = text.trim() || null;
      return this.#invalidPrice(price) || !sameSurcharge(price, dish.surcharge)
        ? [{ dish, price }]
        : [];
    });
  }

  #invalidPrice(price: string | null): boolean {
    return !validSurcharge(price ?? "");
  }

  #priceError(id: string): string {
    if (this.#feedback.checksNumber(id) && this.#invalidPrice(this.prices.get(id)?.trim() ?? null))
      return codeMessage("set_menu.invalid", undefined, { field: "surcharge" });
    const refusal = this.refusals.get(id);
    return refusal?.namesField ? refusal.message : "";
  }

  #updatePrice(id: string, text?: string): void {
    const prices = new Map(this.prices);
    if (text === undefined) prices.delete(id);
    else prices.set(id, text);
    this.prices = prices;
    this.refusals = new Map(this.refusals);
    this.refusals.delete(id);
    if (!this.#changes().length) this.#feedback.reset();
    this.#scope?.changed();
  }

  #cancelPrices(): void {
    this.prices = new Map();
    this.refusals = new Map();
    this.#feedback.reset();
    this.#scope?.changed();
  }

  async #focusPriceError(): Promise<void> {
    await this.updateComplete;
    const tables = [...this.renderRoot.querySelectorAll("wt-data-table")];
    await Promise.all(tables.map(({ updateComplete }) => updateComplete));
    const fields = new Map(
      tables.flatMap((table) =>
        [
          ...table.renderRoot.querySelectorAll<HTMLElementTagNameMap["wt-price-input"]>(
            "wt-price-input[data-item]",
          ),
        ].map((field) => [field.dataset.item!, field] as const),
      ),
    );
    const ids = this.#changes()
      .map(({ dish }) => dish.menuItemId)
      .filter((id) => this.#priceError(id));
    fields.get(ids.find((id) => fields.has(id)) ?? "")?.focus();
  }

  #savePrices(): void {
    if (this.savingPrices || saveActionState(this.#scope).unchanged) return;
    const changes = this.#changes();
    this.#feedback.press();
    this.refusals = new Map();
    if (changes.some(({ price }) => this.#invalidPrice(price))) {
      void this.#focusPriceError();
      return;
    }

    this.savingPrices = true;
    this.#scope?.changed();
    this.#writes.run(this.details.id, async () => {
      const saved = new Map<string, string | null>();
      const refusals = new Map<string, PriceRefusal>();
      for (const { dish, price } of changes) {
        const id = dish.menuItemId;
        if (
          !this.prices.has(id) ||
          !this.details.dishes.some(({ menuItemId }) => menuItemId === id)
        )
          continue;
        try {
          await this.api.updateMenuItem(this.details.id, id, { grossPrice: price });
          saved.set(id, price);
        } catch (error) {
          const field = fieldOf(error);
          refusals.set(id, {
            message: codeMessage(codeOf(error), undefined, { field }),
            namesField: surchargeFields.has(field),
          });
        }
      }
      if (saved.size) {
        this.details = {
          ...this.details,
          dishes: this.details.dishes.map((dish) =>
            saved.has(dish.menuItemId) ? { ...dish, surcharge: saved.get(dish.menuItemId)! } : dish,
          ),
        };
        this.prices = new Map([...this.prices].filter(([id]) => !saved.has(id)));
        await this.#refresh();
      }
      this.refusals = refusals;
      this.savingPrices = false;
      if (!refusals.size) this.#feedback.reset();
      this.#scope?.commit(false);
      if (refusals.size && this.isConnected) await this.#focusPriceError();
    });
  }

  #priceMessage(): string {
    const errors: Record<string, string> = {};
    const fields = new Set<string>();
    for (const {
      dish: { menuItemId: id, name },
    } of this.#changes()) {
      const error = this.#priceError(id);
      if (error) fields.add(id);
      else {
        const reason = this.refusals.get(id)?.message;
        if (reason) errors[id] = fill("menus.change_not_saved", { name, reason });
      }
    }
    return this.#feedback.message(errors, fields, invalidFieldsMessage);
  }

  async #refresh(): Promise<void> {
    try {
      const api = this.api.background ?? this.api;
      this.#saved({ details: await api.readSetMenu(this.details.id) });
    } catch (error) {
      this.loadError = { error };
    }
  }

  #saved(result: SetMenuDishesSaved): void {
    this.loadError = null;
    this.details = result.details;
    this.dispatchEvent(
      new CustomEvent("set-menu-dishes-saved", { detail: result, bubbles: true, composed: true }),
    );
  }

  #removedId?: string;
  #remove(dish: Dish): void {
    this.#writes.run(this.details.id, async () => {
      this.actionError = "";
      const id = this.details.id;
      try {
        const { rootSectionId, root } = await (this.api.background ?? this.api).getMenuStructure(
          id,
        );
        const member = root.members.find(
          ({ ref }) => ref.kind === "product" && ref.productId === dish.productId,
        );
        if (member) await this.api.removeSectionMember(rootSectionId, member.id);
      } catch (error) {
        this.#removedId = dish.menuItemId;
        this.actionError = codeMessage(codeOf(error));
        return;
      }
      this.#updatePrice(dish.menuItemId);
      await this.#refresh();
    });
  }

  #surcharge(dish: Dish) {
    const id = dish.menuItemId;
    return html`<wt-price-input
      part="dish-surcharge"
      name="surcharge"
      data-item=${id}
      hide-label
      fixed-unit
      align-amount-end
      locale=${currentLocale()}
      label=${fill("menus.set_menu_surcharge_for", { name: dish.name })}
      placeholder=${t("menus.set_menu_included")}
      .value=${live(this.prices.get(id) ?? dish.surcharge ?? "")}
      .error=${this.#priceError(id)}
      ?readonly=${this.savingPrices}
      @focusout=${() => this.#feedback.leaveNumber(id)}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        if (this.savingPrices) return;
        this.#feedback.editNumber(id);
        this.#updatePrice(id, event.detail.value);
      }}
      @keydown=${(event: KeyboardEvent) => {
        if (this.savingPrices) return;
        if (event.key === "Escape" && !belongsToComposition(event)) {
          event.preventDefault();
          event.stopPropagation();
          this.#updatePrice(id);
        } else submitOnEnter(event, this.renderRoot.querySelector("[data-surcharge-save]"));
      }}
    ></wt-price-input>`;
  }

  #openProduct(dish: Dish): void {
    void navigationGuardFor(window)?.write(productAddress(dish.productId));
  }

  #columns(): DataTableColumn<Dish>[] {
    return [
      {
        key: "dish",
        label: t("menus.set_menu_dish"),
        cell: (dish) => html`<span part="dish-name">${dish.name}</span>`,
      },
      {
        key: "surcharge",
        label: t("menus.set_menu_surcharge"),
        choosable: "shown",
        cell: (dish) => this.#surcharge(dish),
      },
      {
        key: "actions",
        label: t("members.actions"),
        pinned: "end",
        cell: (dish) =>
          html`<wt-row-actions label=${fill("menus.set_menu_dish_actions", { name: dish.name })}>
            ${structureProductEditLink({
              key: dish.menuItemId,
              id: dish.productId,
              href: productAddress(dish.productId),
              inPlace: true,
              busy: false,
              label: t("product.edit"),
              open: () => this.#openProduct(dish),
            })}
            ${
              dish.variants.length
                ? html`<wt-button
                    icon="menu-variants"
                    variant="secondary"
                    @click=${() => this.showVariants(dish)}
                    >${t("menus.set_menu_variants")}</wt-button
                  >`
                : nothing
            }
            ${rowActionTail(true, [
              html`<wt-button
                icon="menu-remove"
                variant="secondary"
                @click=${() => this.#remove(dish)}
                >${t("menus.remove_selected_confirm")}</wt-button
              >`,
            ])}
          </wt-row-actions>`,
      },
    ];
  }

  #dishTable(name: string, viewKey: string, rows: Dish[], columns: DataTableColumn<Dish>[]) {
    return html`<wt-data-table
      wrap-to-fit
      aria-label=${name}
      viewKey=${viewKey}
      customiseColumnsLabel=${t("table.customise_columns")}
      .emptyMessage=${t("menus.set_menu_no_dishes")}
      .rows=${rows}
      .columns=${columns}
      .rowKey=${rowKey}
      .rowHref=${(dish: Dish) => productAddress(dish.productId)}
      .rowClick=${(dish: Dish) => this.#openProduct(dish)}
      .rowLinkDraggable=${false}
      .rowClickLabel=${(dish: Dish) => dish.name}
      >${rows.some((dish) => dish.menuItemId === this.#removedId) ? this.#refusals.render(this.actionError, t("action.close"), "row-refusal") : nothing}</wt-data-table
    >`;
  }

  #dialog() {
    if (!this.dialog) return nothing;
    const close = () => {
      this.dialog = null;
    };
    const saved = (event: CustomEvent<SetMenuDishesSaved>) => {
      event.stopPropagation();
      this.#saved(event.detail);
    };
    return this.dialog === "copy"
      ? html`<dashboard-set-menu-copy-dishes
          .api=${this.api}
          .menuId=${this.details.id}
          @set-menu-dishes-saved=${saved}
          @set-menu-dish-dialog-closed=${close}
        ></dashboard-set-menu-copy-dishes>`
      : html`<dashboard-set-menu-dish-choices
          .api=${this.api}
          .details=${this.details}
          .dish=${this.dialog === "add" ? null : this.dialog}
          .openCopy=${() => {
            this.dialog = "copy";
          }}
          @set-menu-dishes-saved=${saved}
          @set-menu-dish-dialog-closed=${close}
        ></dashboard-set-menu-dish-choices>`;
  }

  override render() {
    const groups = new Map<string | null, Dish[]>();
    for (const dish of this.details.dishes) {
      const dishes = groups.get(dish.courseId);
      if (dishes) dishes.push(dish);
      else groups.set(dish.courseId, [dish]);
    }
    const courses = [...this.details.courses, { id: null, name: t("menus.set_menu_no_course") }];
    const columns = this.#columns();
    const action = saveActionState(this.#scope);
    const invalid = this.#changes().some(
      ({ dish, price }) =>
        this.#feedback.checksNumber(dish.menuItemId) && this.#invalidPrice(price),
    );
    return html`
      <div class="heading">
        <h2>${t("menus.set_menu_dishes")}</h2>
        <wt-button
          variant="secondary"
          @click=${() => {
            this.dialog = "add";
          }}
          >${t("sections.add_products")}</wt-button
        >
      </div>
      ${this.#dialog()}
      ${
        this.details.dishes.length === 0
          ? this.#dishTable(
              t("menus.set_menu_dishes"),
              "waitron.menus.set-menu.dishes",
              [],
              columns,
            )
          : nothing
      }
      ${repeat(
        courses.filter(({ id }) => groups.has(id)),
        ({ id }) => id,
        ({ id, name }) => html`
          <h3>${name}</h3>
          ${this.#dishTable(
            name,
            `waitron.menus.set-menu.dishes.${id ?? "no-course"}`,
            groups.get(id)!,
            columns,
          )}
        `,
      )}
      ${
        this.loadError
          ? dashboardReadNotice(
              this.loadError.error,
              () => this.#writes.run(this.details.id, () => this.#refresh()),
              t("menus.set_menu_load_error"),
            )
          : nothing
      }
      <wt-form-actions .error=${this.#priceMessage()}>
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.savingPrices || action.unchanged}
          @click=${() => this.#cancelPrices()}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          variant=${this.savingPrices ? "primary" : action.variant}
          data-surcharge-save
          ?disabled=${this.savingPrices || action.unchanged || invalid}
          @click=${() => this.#savePrices()}
          >${t("action.save")}</wt-button
        >
      </wt-form-actions>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-set-menu-dishes": SetMenuDishes;
  }
}
