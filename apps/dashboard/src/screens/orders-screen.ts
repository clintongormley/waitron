import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { isUnreachableReadError, panelReadFailure, tableNoMatches } from "@waitron/dashboard-kit";
import {
  ListRefusalActions,
  DialogEntryHistory,
  ChangeObserver,
  UrlStateController,
  TableRequestController,
  baseStyles,
  belongsToComposition,
  encodePathSegment,
  navigationGuardFor,
  pageTitleStyles,
  rowLinkChevron,
  type DataTableColumn,
} from "@waitron/ui";
import {
  subscribeLocalDay,
  formatAbsoluteDate,
  formatMoney,
  formatRecentDate,
  formatRecentMinute,
} from "@waitron/shared";
import { tableFilterSectionStyles } from "@waitron/ui/src/components/wt-data-table-filter-styles.js";
import type { TableFilterTag } from "@waitron/ui/src/components/wt-data-table-filter-tags.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-date-range-filter.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-switch.js";
import "@waitron/ui/src/components/wt-toast.js";
import { PanelRetry } from "./panel-retry.js";
import { DashboardQueries } from "../api/query-controller.js";
import { type DashboardApi } from "../api/client.js";
import {
  ORDER_STATUS_FILTERS,
  type OrderRowDto,
  type OrdersPageDto,
  type OrdersPageQuery,
  type OrderStatusFilter,
} from "../api/orders-api.js";
import {
  dashboardReadError,
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { codeOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { dashboardPath } from "../navigation.js";
import {
  DEFAULT_ORDERS_FILTER,
  readOrdersFilter,
  withStatus,
  writeOrdersFilter,
  type OrdersFilter,
} from "./orders-filter.js";
import "../widgets/invoice-customer-dialog.js";
import "../widgets/order-detail-dialog.js";
import { mayPrintInvoice, mayReprint } from "../widgets/order-print-actions.js";
import "../widgets/order-reprint-dialog.js";
import { titleRowStyles } from "../widgets/title-row.js";

const money = (value: string) => formatMoney(value, currentLocale());
const canPrintFromRow = (row: OrderRowDto) => mayReprint(row) || mayPrintInvoice(row);
const PANEL_FIELDS = ["status", "credited", "staff", "table"] as const;
const FIELD_OF: Record<string, { control: string; message: StringKey }> = {
  status: { control: "status", message: "orders.refused.status" },
  from: { control: "from", message: "tax_office.refused.date" },
  to: { control: "to", message: "tax_office.refused.date" },
  range: { control: "to", message: "reports.range_backwards" },
  anyDate: { control: "anyDate", message: "orders.refused.any_date" },
  credited: { control: "credited", message: "orders.refused.credited" },
  staff: { control: "staff", message: "orders.refused.staff" },
  table: { control: "table", message: "orders.refused.table" },
  q: { control: "q", message: "orders.refused.search" },
};
/** The filter as read and written to the address; `filter.table` keeps the field's text as typed. */
const sent = (filter: OrdersFilter): OrdersFilter => ({
  ...filter,
  table: filter.table?.trim() || undefined,
});
const addressOf = (filter: OrdersFilter) => JSON.stringify(writeOrdersFilter(filter));
const hasBackwardsDates = ({ anyDate, from, to }: OrdersFilter): boolean =>
  !anyDate && from !== undefined && to !== undefined && from > to;

@customElement("dashboard-orders-screen")
export class OrdersScreen extends LitElement {
  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
  }

  static override styles = [
    ListRefusalActions.styles,
    dashboardReadNoticeStyles,
    baseStyles,
    pageTitleStyles,
    titleRowStyles,
    tableFilterSectionStyles,
    css`
      :host {
        display: block;
      }
      .staff-failure {
        margin-block-end: var(--wt-space-3);
      }
      .muted {
        color: var(--wt-color-text-muted);
      }
      wt-data-table::part(order-cell) {
        vertical-align: middle;
      }
      wt-data-table::part(owed) {
        font-weight: var(--wt-font-weight-bold);
      }
      wt-data-table::part(mark) {
        display: block;
        color: var(--wt-color-text-muted);
      }
      wt-data-table::part(invoice-type) {
        display: block;
        color: var(--wt-color-text-muted);
      }
      wt-data-table::part(order-row-action) {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-block-size: var(--wt-tap-min);
        min-inline-size: var(--wt-tap-min);
        vertical-align: text-top;
      }
      wt-toast {
        position: fixed;
        inset-block-end: calc(var(--wt-space-3) + env(safe-area-inset-bottom));
        inset-inline-end: var(--wt-space-3);
        max-inline-size: min(calc(100% - 2 * var(--wt-space-3)), calc(var(--wt-tap-min) * 11));
        z-index: 40;
        overflow-wrap: anywhere;
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  /** The session holds `report.export`. */
  @property({ attribute: false }) canExport = false;
  /** The session holds `personal_data.export`. */
  @property({ attribute: false }) canExportPersonalData = false;
  @property({ attribute: false }) canInspectInvoices = false;
  @state() private filter: OrdersFilter = DEFAULT_ORDERS_FILTER;
  @state() private appliedTable?: string;
  @state() private page?: OrdersPageDto;
  @state() private customDates = false;
  @state() private staff: { id: string; name: string | null }[] = [];
  @state() private refusal: { field: string; message: string } | null = null;
  @state() private loading = true;
  @state() private linkedOrder: string | null = null;
  @state() private detailUnavailable = false;
  readonly #savedLinkRefusal = new ListRefusalActions(
    this,
    'wt-data-table[viewKey="waitron.orders.table"]',
    () => {
      this.detailUnavailable = false;
    },
  );
  @state() private reprintRow: OrderRowDto | null = null;
  @state() private reprintMode: "receipt" | "choose" = "receipt";
  @state() private printNotice: string | null = null;
  @state() private findingCustomer = false;
  #textTimer?: ReturnType<typeof setTimeout>;
  #addressFilters = addressOf(DEFAULT_ORDERS_FILTER);
  #printingFromDetail = false;
  #openedFrom?: HTMLElement;
  readonly #detailOpener = () =>
    this.#openedFrom?.isConnected ? this.#openedFrom : this.renderRoot.querySelector("h1");
  #sort?: Pick<OrdersPageQuery, "sortKey" | "sortDirection">;
  #rangeReleased = false;
  #shownQuery?: Omit<OrdersPageQuery, "q" | "page"> & { search: string };
  readonly #pages = new TableRequestController<
    Omit<OrdersPageQuery, "q" | "page"> & { search: string }
  >(this, async (query, page) => {
    this.loading = this.page === undefined;
    const { search, ...filters } = query;
    await this.#queries
      .watch("listOrdersPage", [{ ...filters, q: search || undefined, page }], (value) => {
        this.page = value;
        this.#shownQuery = query;
        this.loading = false;
        this.refusal = null;
        if (this.#pages.query === query) this.#pages.move(value.page);
      })
      .catch(() => undefined);
  });

  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    () => {
      const failure = this.#queries.failure("listOrdersPage");
      if (!failure) return;
      const { error } = failure;
      this.loading = false;
      const raw = (error as { params?: { field?: unknown } } | null)?.params?.field;
      const field =
        codeOf(error) === "management.request_invalid" && typeof raw === "string"
          ? FIELD_OF[raw]
          : undefined;
      this.refusal =
        field === undefined ? null : { field: field.control, message: t(field.message) };
    },
  );
  readonly #url = new UrlStateController(this, () => this.#restoreAddress(), dashboardPath);
  readonly #detailHistory = new DialogEntryHistory(this.#url, "order");

  #restoreAddress(): void {
    if (this.#url.read("dashboard") !== "orders") return;
    const id = this.#url.read("order");
    const detailChanged = id !== this.linkedOrder;
    if (detailChanged) {
      this.linkedOrder = id;
      if (id !== null) {
        this.printNotice = null;
        this.detailUnavailable = false;
      }
      if (this.#printingFromDetail) this.reprintRow = null;
    }
    const address = readOrdersFilter((key) => this.#url.read(key));
    const filters = addressOf(address);
    const pendingTable = this.#textTimer !== undefined;
    this.#cancelTableTimer();
    if (detailChanged && filters === this.#addressFilters) {
      if (pendingTable) this.filter = { ...this.filter, table: address.table };
      return;
    }
    this.#addressFilters = filters;
    // A write of the filters must leave the Table field's spelling alone.
    if (addressOf(sent(this.filter)) !== filters) {
      this.filter = address;
      this.customDates = !address.anyDate && address.from !== undefined;
    }
    this.#watch();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#watchStaff();
  }

  #retryRead(name: "listOrdersPage" | "listOrderStaff") {
    const failure = this.#queries.failure(name);
    return failure && (this.linkedOrder === null || isUnreachableReadError(failure.error));
  }

  readonly #retry = new PanelRetry(this, "wt-data-table, .staff-failure", () =>
    Promise.all([
      !this.refusal && this.#retryRead("listOrdersPage") && this.#pages.reload(),
      this.#retryRead("listOrderStaff") && this.#watchStaff(),
    ]),
  );

  #watchStaff() {
    return this.#queries
      .watch("listOrderStaff", [], ({ staff }) => {
        this.staff = staff;
      })
      .catch(() => undefined);
  }

  override disconnectedCallback(): void {
    this.#cancelTableTimer();
    super.disconnectedCallback();
  }

  #watch(): void {
    if (hasBackwardsDates(this.filter)) {
      this.#pages.hostDisconnected();
      this.#queries.release("listOrdersPage");
      this.#rangeReleased = true;
      this.loading = false;
      this.refusal = { field: "to", message: t("reports.range_backwards") };
      return;
    }
    if (this.#sort === undefined) return;
    const previous = this.#pages.query;
    const released = this.#rangeReleased;
    this.#rangeReleased = false;
    const { q, ...filter } = sent(this.filter);
    this.appliedTable = filter.table;
    this.#pages.setQuery({ ...filter, search: q ?? "", ...this.#sort });
    if (released && previous === this.#pages.query) void this.#pages.reload();
  }

  #cancelTableTimer(): void {
    clearTimeout(this.#textTimer);
    this.#textTimer = undefined;
  }

  #apply(next: OrdersFilter, replace = false) {
    this.#savedLinkRefusal.clear();
    this.#cancelTableTimer();
    const filter = next.from && next.to ? next : { ...next, from: undefined, to: undefined };
    this.filter = filter;
    if (hasBackwardsDates(filter)) {
      if (sent(filter).table === undefined) this.appliedTable = undefined;
      this.#watch();
      return;
    }
    const move = this.#url.write(writeOrdersFilter(sent(filter)), replace);
    if (!move) this.#addressFilters = addressOf(readOrdersFilter((key) => this.#url.read(key)));
    this.#watch();
    return move;
  }

  #chooseDates(key: string): void {
    this.#savedLinkRefusal.clear();
    this.customDates = key === "custom";
    if (this.customDates) return;
    this.#apply({ ...this.filter, from: undefined, to: undefined, anyDate: key === "any" });
  }

  #applyKeepingDateDraft(draft: OrdersFilter) {
    if (draft.from && draft.to) return this.#apply(draft);
    const { from, to, anyDate } = readOrdersFilter((key) => this.#url.read(key));
    const move = this.#apply({ ...draft, from, to, anyDate });
    const restoreDraft = () => {
      this.filter = { ...this.filter, from: draft.from, to: draft.to };
    };
    if (!move) {
      restoreDraft();
      return;
    }
    return move.then((result) => {
      if (result === "proceeded") restoreDraft();
      return result;
    });
  }

  #dateValue(field: "from" | "to"): string {
    return this.filter[field] ?? (this.filter.anyDate ? "" : (this.page?.[field] ?? ""));
  }

  #date(field: "from" | "to", value: string): void {
    this.#savedLinkRefusal.clear();
    const next = {
      ...this.filter,
      from: this.#dateValue("from"),
      to: this.#dateValue("to"),
      [field]: value,
    };
    if (next.from && next.to) this.#apply({ ...next, anyDate: false });
    else this.filter = next;
  }

  #text(field: "table" | "q", value: string, immediate = false): void {
    this.#savedLinkRefusal.clear();
    if (field === "q") {
      this.#apply({ ...this.filter, q: value.trim() === "" ? undefined : value }, true);
      if (immediate) void this.#pages.reload();
      return;
    }
    this.#cancelTableTimer();
    this.filter = { ...this.filter, table: value };
    if (immediate) this.#apply(this.filter);
    else this.#textTimer = setTimeout(() => this.#apply(this.filter), 400);
  }

  #tableQuery(event: CustomEvent<Pick<OrdersPageQuery, "sortKey" | "sortDirection">>): void {
    event.stopPropagation();
    const { sortKey, sortDirection } = event.detail;
    this.#sort = {
      sortKey: ["opened", "invoice", "total"].includes(sortKey)
        ? (sortKey as OrdersPageQuery["sortKey"])
        : "",
      sortDirection,
    };
    this.#watch();
  }

  #openPrint(row: OrderRowDto, fromDetail = false): void {
    this.#printingFromDetail = fromDetail;
    this.reprintMode = row.invoiceType === "F1" ? "choose" : "receipt";
    this.reprintRow = row;
  }

  #orderPath(id: string | null): string {
    const pairs = Object.entries(dashboardPath.children.orders!).flatMap(([key, label]) => {
      const value = key === "order" ? id : this.#url.read(key);
      return value === null ? [] : [label, encodePathSegment(value)];
    });
    return [`${dashboardPath.basePath}/orders`, ...pairs].join("/");
  }

  async #openDetails(id: string, opener: HTMLElement): Promise<void> {
    if (this.#textTimer !== undefined) {
      const move = this.#applyKeepingDateDraft(this.filter);
      if (move && (await move) !== "proceeded") return;
    }
    this.#openedFrom = opener;
    void this.#detailHistory.push(id);
    if (!navigationGuardFor(window)) this.#restoreAddress();
  }

  #closeOrder(id: string): void {
    if (this.#detailHistory.owns(id)) {
      history.back();
      return;
    }
    const guard = navigationGuardFor(window);
    if (guard) {
      const address = new URL(guard.href);
      address.pathname = this.#orderPath(null);
      guard.rewrite(address);
    } else {
      this.#url.write({ order: null }, true);
      this.#restoreAddress();
    }
  }

  #closeDetails(event: Event): void {
    const id = this.linkedOrder;
    if (id === null || this.#url.read("order") !== id) return;
    const detail = event.currentTarget as HTMLElementTagNameMap["dashboard-order-detail-dialog"];
    if (event.composedPath()[0] !== detail.shadowRoot?.querySelector("wt-dialog")) return;
    this.#closeOrder(id);
  }

  #printConfirmation() {
    return html`<wt-toast
      .open=${this.printNotice !== null}
      .message=${this.printNotice ?? ""}
      close-label=${t("action.close")}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.printNotice = null;
      }}
    ></wt-toast>`;
  }

  #columns(rows: readonly OrderRowDto[]): DataTableColumn<OrderRowDto>[] {
    return [
      {
        key: "opened",
        sortValue: (row) => row.at,
        label: t("orders.col.opened"),
        cell: (row) => formatRecentMinute(row.at, currentLocale()),
      },
      {
        key: "bill",
        label: t("orders.col.bill"),
        cell: (row) =>
          row.orderNumber === null
            ? (row.label ?? "")
            : fill("orders.order_number", { number: String(row.orderNumber) }),
      },
      {
        key: "table",
        label: t("orders.col.table"),
        cell: (row) => row.tables.join(", ") || (row.counter ? t("orders.counter") : ""),
      },
      {
        key: "invoice",
        sortValue: (row) => row.invoiceNumber ?? "",
        label: t("orders.col.invoice"),
        cell: (row) =>
          html`${row.invoiceNumber ?? ""}${row.invoiceType === null ? nothing : html`<span part="invoice-type">${t(row.invoiceType === "F1" ? "orders.invoice_full" : "orders.invoice_simplified")}</span>`}${row.correctives.map(
            (number) => html`<span part="mark">${number}</span>`,
          )}`,
      },
      {
        key: "status",
        label: t("orders.col.status"),
        choosable: "shown",
        cell: (row) =>
          html`${t(`orders.status.${row.status}`)}${row.credited ? html`<span part="mark">${t(row.credited === "in_full" ? "orders.credited_in_full" : "orders.credited_in_part")}</span>` : nothing}${row.departedAt && (row.status === "paid" || row.status === "deferred_payment" || row.status === "cancelled") ? html`<span part="mark">${fill("orders.left_on", { date: formatRecentDate(row.departedAt, currentLocale()) })}</span>` : nothing}`,
      },
      {
        key: "total",
        label: t("orders.col.total"),
        numeric: true,
        sortValue: (row) => row.total,
        cell: (row) => money(row.total),
      },
      {
        key: "owed",
        label: t("orders.col.owed"),
        numeric: true,
        choosable: "shown",
        cell: (row) =>
          row.stillOwed === null ? "" : html`<span part="owed">${money(row.stillOwed)}</span>`,
      },
      {
        key: "staff",
        label: t("orders.col.staff"),
        choosable: "shown",
        cell: (row) =>
          row.staff.map((person) => person.name ?? t("orders.staff_unknown")).join(", "),
      },
      {
        key: "actions",
        label: t("orders.col.actions"),
        hideHeadingLabel: !rows.some(canPrintFromRow),
        pinned: "end",
        align: "end",
        cell: (row) =>
          html`<span part="order-row-action"
            >${
              canPrintFromRow(row)
                ? html`<wt-row-actions
                    label=${`${t("orders.col.actions")}: ${row.invoiceNumber ?? row.label ?? row.id}`}
                    ><wt-button
                      icon="menu-open"
                      @click=${(event: Event) => {
                        event.stopPropagation();
                        void this.#openDetails(row.id, event.currentTarget as HTMLElement);
                      }}
                      >${t("orders.view")}</wt-button
                    ><wt-button
                      icon="menu-print"
                      @click=${(event: Event) => {
                        event.stopPropagation();
                        this.#openPrint(row);
                      }}
                      >${t("orders.print_document.title_dialog")}</wt-button
                    ></wt-row-actions
                  >`
                : rowLinkChevron()
            }</span
          >`,
      },
    ];
  }

  #renderDateFilter() {
    const { anyDate } = this.filter;
    const custom =
      this.customDates || this.refusal?.field === "from" || this.refusal?.field === "to";
    const field = (name: "from" | "to") => ({
      name,
      label: t(name === "from" ? "orders.opened_from" : "orders.opened_to"),
      value: this.#dateValue(name),
      required: true,
      error: this.refusal?.field === name ? this.refusal.message : "",
    });
    const businessDay =
      this.#shownQuery &&
      !this.#shownQuery.anyDate &&
      this.#shownQuery.from === undefined &&
      this.page?.from === this.page?.to
        ? this.page?.from
        : undefined;
    return html`<wt-date-range-filter
      slot="toolbar-date"
      heading=${t("orders.opened")}
      locale=${currentLocale()}
      chosen=${custom ? "custom" : anyDate ? "any" : "business-day"}
      .choices=${[
        { key: "business-day", label: t("reports.this_business_day") },
        { key: "custom", label: t("reports.custom_dates") },
        { key: "any", label: t("orders.any_date") },
      ]}
      .from=${field("from")}
      .to=${field("to")}
      @wt-date-preset=${(event: CustomEvent<{ key: string }>) => this.#chooseDates(event.detail.key)}
      @wt-date-edit=${(event: CustomEvent<{ field: "from" | "to"; value: string }>) => {
        event.stopPropagation();
        this.#date(event.detail.field, event.detail.value);
      }}
      >${
        !custom && !anyDate && typeof businessDay === "string"
          ? html`<span class="muted">${formatAbsoluteDate(businessDay, currentLocale())}</span>`
          : nothing
      }${this.refusal?.field === "anyDate" ? html`<span role="alert">${this.refusal.message}</span>` : nothing}</wt-date-range-filter
    >`;
  }

  #clearPanelFilters(): void {
    void this.#applyKeepingDateDraft({
      ...this.filter,
      status: "all",
      credited: false,
      staff: undefined,
      table: undefined,
    });
  }

  #panelTags(): TableFilterTag[] {
    const { status, credited, staff } = this.filter;
    const table = this.appliedTable;
    const tags: TableFilterTag[] = [];
    const add = <Key extends (typeof PANEL_FIELDS)[number]>(
      key: Key,
      label: StringKey,
      choice: string,
      clear: OrdersFilter[Key],
    ) =>
      tags.push({
        key,
        columnKey: key === "credited" ? "status" : key,
        label: t(label),
        choice,
        remove: () => void this.#applyKeepingDateDraft({ ...this.filter, [key]: clear }),
      });
    if (status !== "all") add("status", "orders.status", t(`orders.status.${status}`), "all");
    if (credited) add("credited", "orders.status", t("orders.credited_only"), false);
    if (staff)
      add(
        "staff",
        "orders.staff",
        this.staff.find((person) => person.id === staff)?.name ?? t("orders.staff_unknown"),
        undefined,
      );
    if (table) add("table", "orders.table", table, undefined);
    return tags;
  }

  #panelFields() {
    const errorFor = (field: string) => (this.refusal?.field === field ? this.refusal.message : "");
    return html`<div class="table-filters" slot="filters-start">
      <div class="filter-section">
        <h3>${t("orders.status")}</h3>
        <wt-combobox
          ?preserve-order=${true /* Preserve order lifecycle. */}
          name="status"
          label=${t("orders.status")}
          hide-label
          .error=${errorFor("status")}
          .options=${ORDER_STATUS_FILTERS.map((status) => ({ value: status, label: t(`orders.status.${status}`) }))}
          .value=${this.filter.status}
          @wt-change=${(event: CustomEvent<{ value: OrderStatusFilter }>) => this.#apply(withStatus(this.filter, event.detail.value))}
        ></wt-combobox>
      </div>
      <div class="filter-section">
        <wt-switch
          name="credited"
          label=${t("orders.credited_only")}
          .checked=${this.filter.credited}
          @wt-change=${(event: CustomEvent<{ checked: boolean }>) => this.#apply({ ...this.filter, credited: event.detail.checked })}
        ></wt-switch>
      </div>
      <div class="filter-section">
        <h3>${t("orders.staff")}</h3>
        <wt-combobox
          name="staff"
          label=${t("orders.staff")}
          hide-label
          search="auto"
          show-empty-option
          .error=${errorFor("staff")}
          .options=${[{ value: "", label: t("orders.staff_anyone") }, ...this.staff.map((person) => ({ value: person.id, label: person.name ?? t("orders.staff_unknown") }))]}
          .value=${this.filter.staff ?? ""}
          @wt-change=${(event: CustomEvent<{ value: string }>) => this.#apply({ ...this.filter, staff: event.detail.value || undefined })}
        ></wt-combobox>
      </div>
      <div class="filter-section">
        <h3>${t("orders.table")}</h3>
        <wt-input
          name="table"
          label=${t("orders.table")}
          hide-label
          .error=${errorFor("table")}
          .value=${this.filter.table ?? ""}
          @wt-change=${(event: CustomEvent<{ value: string }>) => this.#text("table", event.detail.value)}
          @keydown=${(event: KeyboardEvent) => {
            if (event.key === "Enter" && !belongsToComposition(event))
              this.#text("table", (event.currentTarget as HTMLInputElement).value, true);
          }}
        ></wt-input>
      </div>
    </div>`;
  }

  #searchField() {
    return html`<wt-input
      slot="toolbar-search"
      name="q"
      type="search"
      variant="outlined"
      clear-label=${t("search.clear")}
      placeholder=${t("orders.search_hint")}
      .error=${this.refusal?.field === "q" ? this.refusal.message : ""}
      .value=${this.filter.q ?? ""}
      @wt-change=${(event: CustomEvent<{ value: string }>) => this.#text("q", event.detail.value)}
      @keydown=${(event: KeyboardEvent) => {
        if (event.key === "Enter" && !belongsToComposition(event))
          this.#text("q", (event.currentTarget as HTMLInputElement).value, true);
      }}
    ></wt-input>`;
  }

  override render() {
    const detailOrderId = this.linkedOrder;
    const refusal = this.refusal;
    const listError =
      refusal && PANEL_FIELDS.some((field) => field === refusal.field) ? refusal.message : "";
    const orders = !refusal && this.#queries.failure("listOrdersPage");
    const staff = this.#queries.failure("listOrderStaff");
    const orderDown = !!orders && isUnreachableReadError(orders.error);
    const staffDown = !!staff && isUnreachableReadError(staff.error);
    const inWindow = detailOrderId !== null && (orderDown || staffDown);
    const pageOrders = inWindow && orderDown ? undefined : orders;
    const pageStaff = inWindow && staffDown ? undefined : staff;
    const failure = pageOrders
      ? panelReadFailure(
          dashboardReadError(pageOrders.error, t("orders.load_failed")),
          pageStaff && dashboardReadError(pageStaff.error, t("orders.staff_load_failed")),
        )
      : undefined;
    const rows = orders && this.#shownQuery !== this.#pages.query ? [] : (this.page?.rows ?? []);
    return html`<div class="heading">
        <h1 tabindex="-1">${t("orders.title")}</h1>
        ${
          this.canExportPersonalData
            ? html`<wt-button
                variant="secondary"
                data-test="find-invoice-customer"
                @click=${() => {
                  this.findingCustomer = true;
                }}
                >${t("invoice_customer.heading")}</wt-button
              >`
            : nothing
        }
      </div>
      ${pageStaff && !pageOrders ? html`<div class="staff-failure">${dashboardReadNotice(pageStaff.error, this.#retry.start, t("orders.staff_load_failed"), this.#retry.out)}</div>` : nothing}
      <wt-data-table
        dense-rows
        noMatchesMessage=${orderDown ? "" : tableNoMatches()}
        aria-label=${t("orders.title")}
        viewKey="waitron.orders.table"
        filtersLabel=${t("table.filters")}
        filtersClearAllLabel=${t("table.filters_clear_all")}
        filtersCloseLabel=${t("table.filters_close")}
        filteredColumnLabel=${t("table.filtered_column")}
        .externalFilterTags=${this.#panelTags()}
        @wt-filters-clear=${this.#clearPanelFilters}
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
        .serverPaging=${{ page: this.page?.page ?? 0, pageSize: 50, total: this.page?.total ?? 0 }}
        .pageRangeLabel=${(from: number, to: number, total: number) => fill("table.page_range", { from: from.toLocaleString(currentLocale()), to: to.toLocaleString(currentLocale()), total: total.toLocaleString(currentLocale()) })}
        previousPageLabel=${t("table.previous_page")}
        nextPageLabel=${t("table.next_page")}
        @wt-query-change=${this.#tableQuery}
        @wt-page-change=${(event: CustomEvent<{ page: number }>) => {
          event.stopPropagation();
          this.#savedLinkRefusal.clear();
          if (this.#queries.failing("listOrdersPage") && this.#pages.page === event.detail.page)
            void this.#pages.reload();
          else this.#pages.move(event.detail.page);
        }}
        .rows=${rows}
        .columns=${this.#columns(rows)}
        .rowCellParts=${() => "order-cell"}
        .rowKey=${(row: OrderRowDto) => row.id}
        .rowHref=${(row: OrderRowDto) => this.#orderPath(row.id)}
        .rowClick=${(row: OrderRowDto, opener: HTMLElement) => void this.#openDetails(row.id, opener)}
        .rowClickLabel=${(row: OrderRowDto) => {
          const label =
            row.invoiceNumber ??
            (row.orderNumber === null
              ? row.label
              : fill("orders.order_number", { number: String(row.orderNumber) })) ??
            formatRecentMinute(row.at, currentLocale());
          return `${t("orders.view")}: ${label}`;
        }}
        .loading=${this.loading}
        .loadingMessage=${t("orders.loading")}
        .emptyMessage=${orderDown ? "" : tableNoMatches()}
        .errorMessage=${listError}
        .readError=${
          failure && {
            ...failure,
            retry: this.#retry.start,
          }
        }
        >${this.#renderDateFilter()} ${this.#searchField()} ${this.#panelFields()}
        ${this.#savedLinkRefusal.render(
          this.detailUnavailable ? t("orders.detail_unavailable") : null,
          t("action.close"),
          "row-refusal",
        )}</wt-data-table
      >
      <dashboard-order-detail-dialog
        .api=${this.api}
        .orderId=${detailOrderId}
        .retryOutage=${inWindow ? this.#retry.start : undefined}
        .opener=${this.#detailOpener}
        .mayReprint=${mayReprint}
        .mayExport=${this.canExport}
        .canInspectInvoices=${this.canInspectInvoices}
        @order-reprint=${(event: CustomEvent<{ row: OrderRowDto }>) => {
          this.#openPrint(event.detail.row, true);
        }}
        @order-invoice-print=${(event: CustomEvent<{ row: OrderRowDto }>) => {
          this.#openPrint(event.detail.row, true);
        }}
        @order-unavailable=${(event: CustomEvent<string>) => {
          if (this.#url.read("order") !== event.detail) return;
          event.preventDefault();
          this.detailUnavailable = true;
          this.#closeOrder(event.detail);
        }}
        @wt-close=${this.#closeDetails}
        >${detailOrderId === null ? nothing : this.#printConfirmation()}</dashboard-order-detail-dialog
      >
      <dashboard-order-reprint-dialog
        .api=${this.api}
        .row=${this.reprintRow}
        .mode=${this.reprintMode}
        .opener=${this.#printingFromDetail ? this.#detailOpener() : null}
        @wt-close=${() => {
          this.reprintRow = null;
        }}
        @order-print-queued=${(event: CustomEvent<string>) => {
          this.reprintRow = null;
          this.printNotice = event.detail;
        }}
      ></dashboard-order-reprint-dialog>
      <dashboard-invoice-customer-dialog
        .api=${this.api}
        .open=${this.findingCustomer}
        .canInspectInvoices=${this.canInspectInvoices}
        @wt-close=${() => {
          this.findingCustomer = false;
        }}
      ></dashboard-invoice-customer-dialog>
      ${detailOrderId === null ? this.#printConfirmation() : nothing}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-orders-screen": OrdersScreen;
  }
}
