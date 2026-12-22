import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { ifDefined } from "lit/directives/if-defined.js";
import { keyed } from "lit/directives/keyed.js";
import { tableNoMatches, type DashboardPermissionContinuation } from "@waitron/dashboard-kit";
import { formatMoney } from "@waitron/shared";
import {
  baseStyles,
  ListRefusalActions,
  ContentLanguageController,
  currentContentLanguages,
  navigationGuardFor,
  pageTitleStyles,
  itemEditLink,
  rowActionTail,
  setContentLanguages,
  UrlStateController,
  encodePathSegment,
  type DataTableColumn,
  tableTextLinkStyles,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-data-table.js";
import {
  phoneRowJoined,
  phoneRowLabelled,
  type TablePhoneRow,
} from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-tabs.js";
import type { DashboardApi, DashboardMenuSummary } from "../api/client.js";
import type { MenuSummary } from "../api/menu-api.js";
import { DashboardQueries } from "../api/query-controller.js";
import { guideHref } from "../help-guide.js";
import { currentLocale, t } from "../i18n/t.js";
import { dashboardPath, leftToBrowser, setMenuAddress, dishVariantsEditor } from "../navigation.js";
import { renderCustomerOnlineEditor } from "../widgets/menu-customer-online-editor.js";
import { MenuOnlineSave, menuOnlineStyles } from "../widgets/menu-online-save.js";
import "../widgets/menu-copy-dialog.js";
import "../widgets/menu-delete-dialog.js";
import "../widgets/set-menu-editor.js";
import { ChildEditorAddress, childNavigationScopes } from "./child-editor-address.js";
import {
  menuEditorHeading,
  menuEditorHeadingStyles,
  menuEditorNamePlaceholder,
} from "./menu-editor-heading.js";
import { menuListStyles } from "./menu-list-layout.js";
import {
  clearCustomerStyle,
  customerStyleScopes,
  customerStyleWindow,
  dropCustomerStyle,
  namesCustomerStyle,
} from "./menu-window-address.js";

const clearEditors = { [dishVariantsEditor]: null, ...clearCustomerStyle };

@customElement("dashboard-set-menus-screen")
export class SetMenusScreen extends LitElement {
  static override styles = [
    tableTextLinkStyles,
    dashboardReadNoticeStyles,
    baseStyles,
    pageTitleStyles,
    menuListStyles,
    ListRefusalActions.styles,
    menuEditorHeadingStyles,
    menuOnlineStyles,
    css`
      :host {
        display: block;
      }
      wt-data-table::part(price),
      wt-data-table::part(holders) {
        display: block;
      }
      wt-data-table:not([phone-rows])::part(price),
      wt-data-table:not([phone-rows])::part(holders) {
        padding-block-start: calc((var(--wt-tap-min) - 1lh) / 2);
      }
      wt-data-table::part(holder-list) {
        list-style: none;
        margin: 0;
        padding: 0;
        overflow-wrap: anywhere;
      }
      wt-data-table:not([phone-rows])::part(holder-link) {
        display: inline-block;
        min-block-size: var(--wt-space-5);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;
  @state() private menus: DashboardMenuSummary[] | null = null;
  @state() private rows: DashboardMenuSummary[] = [];
  @state() private menuId: string | null = null;
  @state() private customer = false;
  @state() private variantsId: string | null = null;
  @state() private loading = true;
  readonly #listRead = new FirstListRead(this, () => this.loading);
  @state() private loadError: { error: unknown } | null = null;
  @state() private unavailableMenu: "set_menus.unavailable" | "set_menus.link_unavailable" | null =
    null;
  readonly #menuLinkRefusals = new ListRefusalActions(this, '[data-test="set-menus"]', () => {
    this.unavailableMenu = null;
  });
  @state() private creating = false;
  @state() private copying: MenuSummary | null = null;
  @state() private deleting: MenuSummary | null = null;

  readonly #print = new MenuOnlineSave(
    this,
    () => this.api,
    () => false,
    true,
  );
  readonly #url = new UrlStateController(this, () => this.#restore(), dashboardPath);
  readonly #variantsAddress = new ChildEditorAddress(this.#url, "setMenu", dishVariantsEditor, () =>
    this.#restore(),
  );
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.loadError = { error };
    },
    () => {
      this.loadError = null;
    },
  );
  readonly #columns = this.#buildColumns();

  constructor() {
    super();
    new ContentLanguageController(this);
  }

  navigationScopes(destination: URL): readonly object[] | undefined {
    return (
      customerStyleScopes(destination, this.renderRoot) ??
      childNavigationScopes(destination, dishVariantsEditor, () => this.#variantsForm)
    );
  }

  blocksNavigation(): true | undefined {
    return (
      this.#variantsForm?.savingVariants ||
      customerStyleWindow(this.renderRoot)?.saving ||
      undefined
    );
  }

  get #variantsForm() {
    return this.shadowRoot
      ?.querySelector("dashboard-set-menu-editor")
      ?.shadowRoot?.querySelector("dashboard-set-menu-dishes")
      ?.shadowRoot?.querySelector("dashboard-set-menu-dish-choices");
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
  }

  async #load(): Promise<void> {
    this.loading = true;
    this.loadError = null;
    try {
      await Promise.all([
        this.#watchMenus(),
        this.#queries.watch("getContentLanguages", [], setContentLanguages),
      ]);
    } catch (error) {
      this.loadError = { error };
    } finally {
      this.loading = false;
      this.#checkAddress();
    }
  }

  #watchMenus(): Promise<void> {
    return this.#queries
      .watch("listMenus", [], (menus) => {
        this.menus = menus;
        this.rows = menus.filter(({ active, kind }) => active && kind === "set_menu");
        this.#checkAddress();
      })
      .catch(() => undefined);
  }

  #restore(): void {
    if (this.#url.read("dashboard") !== "set-menus") return;
    this.menuId = this.#url.read("setMenu");
    this.customer = this.menuId !== null && this.#url.read("view") === "customer";
    this.variantsId = this.#variantsAddress.read(this.menuId);
    this.#print.show(this.customer ? this.menuId : null);
    if (this.menuId !== null) {
      this.creating = false;
      this.unavailableMenu = null;
    }
    this.#checkAddress();
  }

  #checkAddress(): void {
    if (
      this.#url.read("dashboard") === "set-menus" &&
      this.menuId !== null &&
      this.menus !== null &&
      !this.#queries.failing("listMenus") &&
      !this.rows.some(({ id }) => id === this.menuId)
    ) {
      // This editor can no longer save, so correct the current address without a leave question.
      this.unavailableMenu = this.menus.some(({ id, active }) => id === this.menuId && active)
        ? "set_menus.unavailable"
        : "set_menus.link_unavailable";
      this.menuId = null;
      const guard = navigationGuardFor(window);
      if (guard) {
        const address = new URL(guard.href);
        address.pathname = "/set-menus";
        guard.rewrite(address);
      } else this.#url.write({ setMenu: null, view: null, ...clearEditors }, true);
    } else if (
      this.#url.read("dashboard") === "set-menus" &&
      !this.customer &&
      namesCustomerStyle(this.#url)
    )
      dropCustomerStyle(this.#url);
  }

  #open(id: string | null): void {
    void this.#url.write({
      dashboard: "set-menus",
      setMenu: id,
      view: null,
      ...clearEditors,
    });
    if (!navigationGuardFor(window)) this.#restore();
  }

  #price(menu: DashboardMenuSummary) {
    return html`<span part="price"
      >${menu.setPrice === null ? "" : formatMoney(menu.setPrice, currentLocale())}</span
    >`;
  }

  #holderLinks(menu: DashboardMenuSummary) {
    return (menu.heldBy ?? []).map(
      ({ id, name }) =>
        html`<a
          part="holder-link table-text-link"
          href=${`/menus/menu/${encodePathSegment(id)}/view/structure`}
          @click=${(event: MouseEvent) => {
            if (leftToBrowser(event)) return;
            event.preventDefault();
            event.stopPropagation();
            void this.#url.write({ dashboard: "menus", menu: id, view: "structure" });
          }}
          >${name}</a
        >`,
    );
  }

  #offeredOn(menu: DashboardMenuSummary) {
    const links = this.#holderLinks(menu);
    if (!links.length) return html`<span part="holders muted">${t("set_menus.no_holder")}</span>`;
    return html`<div part="holders">
      <ul part="holder-list">
        ${links.map((link) => html`<li>${link}</li>`)}
      </ul>
    </div>`;
  }

  #phoneRow(menu: DashboardMenuSummary): TablePhoneRow {
    const links = this.#holderLinks(menu);
    return {
      title: menu.name,
      end: this.#price(menu),
      detail: links.length
        ? phoneRowLabelled(t("set_menus.offered_on"), phoneRowJoined(links, ", "))
        : t("set_menus.no_holder"),
    };
  }

  #buildColumns(): DataTableColumn<DashboardMenuSummary>[] {
    return [
      {
        key: "name",
        label: t("menus.name"),
        sortValue: (menu) => menu.name,
        searchValue: (menu) => menu.name,
        cell: (menu) => html`<span part="name">${menu.name}</span>`,
      },
      {
        key: "price",
        label: t("set_menus.price"),
        numeric: true,
        choosable: "shown",
        sortValue: (menu) => (menu.setPrice === null ? null : Number(menu.setPrice)),
        cell: (menu) => this.#price(menu),
      },
      {
        key: "offered-on",
        label: t("set_menus.offered_on"),
        choosable: "shown",
        cell: (menu) => this.#offeredOn(menu),
      },
      {
        key: "actions",
        label: t("menus.actions"),
        pinned: "end",
        cell: (menu) =>
          html`<wt-row-actions label=${`${t("menus.actions")}: ${menu.name}`}>
            ${itemEditLink({
              test: `edit-${menu.id}`,
              href: setMenuAddress(menu.id),
              disabled: false,
              icon: "menu-open",
              content: t("menus.open"),
              open: () => this.#open(menu.id),
            })}
            <wt-button
              icon="menu-copy"
              data-test=${`duplicate-${menu.id}`}
              ?disabled=${this.copying?.id === menu.id}
              @click=${() => {
                if (!this.copying) this.copying = menu;
              }}
              >${t("menus.copy")}</wt-button
            >
            ${rowActionTail(true, [
              html`<wt-button
                icon="menu-delete"
                variant="danger"
                data-test=${`delete-${menu.id}`}
                @click=${() => {
                  this.deleting = menu;
                }}
                >${t("action.delete_dialog")}</wt-button
              >`,
            ])}
          </wt-row-actions>`,
      },
    ];
  }

  #add(slot?: "empty-action") {
    return html`<wt-button
      data-test="add-menu"
      slot=${ifDefined(slot)}
      variant="primary"
      @click=${() => {
        this.unavailableMenu = null;
        this.creating = true;
      }}
      >${t("menus.add_set_menu")}</wt-button
    >`;
  }

  #create(menu: MenuSummary): void {
    this.creating = false;
    if (!this.rows.some(({ id }) => id === menu.id))
      this.rows = [...this.rows, { ...menu, heldBy: [] }];
    this.#open(menu.id);
    void this.#watchMenus();
  }

  #renderList() {
    const loaded = !this.loading && !this.loadError;
    return html`<div class="header">
        <h1>${t("nav.set_menus")}</h1>
        ${loaded && this.rows.length ? this.#add() : nothing}
      </div>
      ${this.#renderLoadState()}
      ${
        loaded
          ? html`<div class="list">
              <wt-data-table
                data-test="set-menus"
                wrap-to-fit
                top-aligned
                searchable
                aria-label=${t("nav.set_menus")}
                searchLabel=${t("set_menus.search")}
                noMatchesMessage=${tableNoMatches()}
                emptyMessage=${t("set_menus.empty")}
                viewKey="waitron.set-menus.list.table"
                customiseColumnsLabel=${t("table.customise_columns")}
                customiseLabel=${t("table.customise")}
                restoreColumnsLabel=${t("table.restore_columns")}
                doneLabel=${t("table.done")}
                moveColumnLabel=${t("table.move_column")}
                showColumnLabel=${t("table.show_column")}
                hideColumnLabel=${t("table.hide_column")}
                alwaysShownColumnLabel=${t("table.column_always_shown")}
                lastShownColumnLabel=${t("table.column_last_shown")}
                columnPositionLabel=${t("table.column_position")}
                sortKey="name"
                sortDirection="ascending"
                .rows=${this.rows}
                .columns=${this.#columns}
                .phoneRow=${(menu: DashboardMenuSummary) => this.#phoneRow(menu)}
                .rowKey=${(menu: DashboardMenuSummary) => menu.id}
                .rowHref=${(menu: DashboardMenuSummary) => setMenuAddress(menu.id)}
                .rowClick=${(menu: DashboardMenuSummary) => this.#open(menu.id)}
                .rowClickLabel=${(menu: DashboardMenuSummary) => `${t("menus.open")}: ${menu.name}`}
                >${this.rows.length ? nothing : this.#add("empty-action")}${this.#menuLinkRefusals.render(this.unavailableMenu ? t(this.unavailableMenu) : null, t("action.close"), "row-refusal")}</wt-data-table
              >
            </div>`
          : nothing
      }
      ${
        this.creating
          ? html`<dashboard-set-menu-terms-form
              creating
              .api=${this.api}
              .languages=${currentContentLanguages()}
              @set-menu-terms-cancelled=${() => {
                this.creating = false;
              }}
              @set-menu-terms-saved=${(event: CustomEvent<{ created: MenuSummary }>) => this.#create(event.detail.created)}
            ></dashboard-set-menu-terms-form>`
          : nothing
      }
      <dashboard-menu-copy-dialog
        .open=${this.copying !== null}
        .menu=${this.copying}
        .menus=${this.menus ?? []}
        .api=${this.api}
        @menu-copy-close=${() => {
          this.copying = null;
        }}
        @menu-copied=${() => {
          this.copying = null;
          void this.#watchMenus();
        }}
      ></dashboard-menu-copy-dialog>
      ${
        this.deleting
          ? html`<dashboard-menu-delete-dialog
              .menu=${this.deleting}
              .api=${this.api}
              .permissionContinuation=${this.permissionContinuation}
              @menu-delete-close=${() => {
                this.deleting = null;
              }}
              @menu-deleted=${() => {
                this.deleting = null;
                void this.#watchMenus();
              }}
            ></dashboard-menu-delete-dialog>`
          : nothing
      }`;
  }

  #renderLoadState() {
    if (this.loading) return this.#listRead.render();
    if (!this.loadError) return nothing;
    return dashboardReadNotice(
      this.loadError.error,
      () => this.#load(),
      t("menus.set_menu_sources_load_error"),
    );
  }

  #renderEditor(id: string) {
    const menu = this.rows.find((row) => row.id === id);
    const name = menu?.name ?? "";
    const parent = t("nav.set_menus");
    return html`${menuEditorHeading({
      href: "/set-menus",
      parent,
      trail: t("menus.set_menu_trail"),
      title: html`<h1 tabindex="-1" aria-label=${name ? nothing : parent}>
        ${name || menuEditorNamePlaceholder}
      </h1>`,
      back: () => this.#open(null),
      help: menu
        ? html`<wt-help-tooltip
            mode="help-mode"
            aria-label=${t("menus.set_menu_help_label")}
            guide-href=${guideHref("products.set-menus")}
            guide-label=${t("menus.set_menu_help_guide")}
            >${t("menus.set_menu_help")}</wt-help-tooltip
          >`
        : nothing,
    })}
    ${this.#renderLoadState()}
    ${
      menu
        ? html`<wt-tabs
            data-test="menu-tabs"
            label=${menu.name}
            .value=${this.customer ? "customer" : "set-menu"}
            .items=${[
              { key: "set-menu", label: t("menus.set_menu_kind") },
              { key: "customer", label: t("menus.tab_customer_menu") },
            ]}
            @wt-tab-change=${(event: CustomEvent<{ value: string }>) => {
              if (event.target !== event.currentTarget) return;
              const tabs = event.currentTarget as HTMLElementTagNameMap["wt-tabs"];
              tabs.value = this.customer ? "customer" : "set-menu";
              void this.#url.write({
                view: event.detail.value === "customer" ? "customer" : null,
                ...clearEditors,
              });
              if (!navigationGuardFor(window)) this.#restore();
            }}
          >
            <div slot="set-menu">
              ${keyed(
                id,
                this.customer
                  ? nothing
                  : html`<dashboard-set-menu-editor
                      .api=${this.api}
                      .menuId=${id}
                      .variantsAddress=${this.#variantsAddress}
                      .variantsId=${this.variantsId}
                      @set-menu-terms-saved=${() => void this.#watchMenus()}
                    ></dashboard-set-menu-editor>`,
              )}
            </div>
            <div slot="customer" class="online-editor">
              ${
                this.customer
                  ? keyed(
                      id,
                      renderCustomerOnlineEditor({
                        api: this.api,
                        menuId: id,
                        menuName: menu.name,
                        defaultLanguage: currentContentLanguages().defaultLanguage,
                        online: this.#print,
                      }),
                    )
                  : nothing
              }
            </div>
          </wt-tabs>`
        : nothing
    }`;
  }

  override render() {
    return this.menuId === null ? this.#renderList() : this.#renderEditor(this.menuId);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-set-menus-screen": SetMenusScreen;
  }
}
