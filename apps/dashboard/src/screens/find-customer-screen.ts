import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type {
  CustomerBookingsHost,
  CustomerBookingsView,
  DashboardCustomerBooking,
  DashboardModuleContext,
  DashboardPermissionContinuation,
} from "@waitron/dashboard-kit";
import { DASHBOARD_MODULES } from "@waitron/dashboard-modules";
import {
  baseStyles,
  DialogEntryHistory,
  encodePathSegment,
  ListRefusalActions,
  navigationGuardFor,
  pageTitleStyles,
  rowLinkChevron,
  tableTextLinkStyles,
  UrlStateController,
  type DataTableColumn,
} from "@waitron/ui";
import { phoneRowJoined } from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import {
  calendarDateKey,
  formatMoney,
  formatRecentMinute,
  formatUpcomingMinute,
} from "@waitron/shared";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-toast.js";
import type { DashboardApi } from "../api/client.js";
import type { FoundVisitDto, OrderRowDto } from "../api/orders-api.js";
import { codeMessage, codeOf, paramsOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { dashboardPath } from "../navigation.js";
import { dashboardReadError } from "../widgets/dashboard-read-notice.js";
import "../widgets/order-detail-dialog.js";
import { mayReprint } from "../widgets/order-print-actions.js";
import "../widgets/order-reprint-dialog.js";
import { CustomerSearch } from "./find-customer-search.js";
import { PanelRetry } from "./panel-retry.js";

type Heading = { heading: "coming" | "past" };
type Row = FoundVisitDto | Heading;
type BookingsViewFactory = (host: CustomerBookingsHost) => CustomerBookingsView;

const isHeading = (row: Row): row is Heading => "heading" in row;
const headingText = ({ heading }: Heading) =>
  t(heading === "coming" ? "find.coming_up" : "find.past");
const headingKey = (part: string) => `heading-${part}`;
const none = "—";

/** What draws bookings here: absent while no enabled module takes them, or this person may not see
 * them. */
export function customerBookingsFor(
  contexts: ReadonlyMap<string, DashboardModuleContext>,
  permissions: readonly string[],
): BookingsViewFactory | undefined {
  for (const { module, customerBookings } of DASHBOARD_MODULES) {
    const ctx = contexts.get(module);
    if (ctx && customerBookings && permissions.includes(customerBookings.requiresPermission))
      return (host) => customerBookings.create(ctx, host);
  }
  return undefined;
}

/** Everything somebody booked, ordered or was invoiced for, from one field. */
@customElement("dashboard-find-customer-screen")
export class FindCustomerScreen extends LitElement {
  static override styles = [
    ListRefusalActions.styles,
    baseStyles,
    pageTitleStyles,
    tableTextLinkStyles,
    css`
      :host {
        display: block;
      }
      .search {
        display: block;
        max-width: var(--wt-form-max-width);
        margin-bottom: var(--wt-space-4);
      }
      .more {
        margin-top: var(--wt-space-3);
      }
      wt-data-table::part(who) {
        font-weight: var(--wt-font-weight-bold);
      }
      wt-data-table::part(what),
      wt-data-table:not([phone-rows])::part(booking-payment-line) {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      wt-data-table::part(mark) {
        display: block;
        color: var(--wt-color-text-muted);
      }
      wt-data-table::part(heading-cell) {
        background: var(--wt-color-bg);
        padding-block: var(--wt-space-2);
      }
      wt-data-table:not([phone-rows])::part(heading-cell) {
        font-weight: var(--wt-font-weight-bold);
      }
      wt-data-table::part(tree-cell) {
        padding-inline-start: 0;
      }
      wt-data-table::part(booking-payment-line) {
        display: block;
      }
      wt-data-table::part(booking-payment-word) {
        white-space: nowrap;
      }
      /* The button is taller than two lines of text: it gives the cell's padding back. */
      wt-data-table::part(row-menu) {
        display: block;
        margin-block: calc(-1 * var(--wt-space-3));
      }
      wt-data-table[phone-rows]::part(row-menu) {
        margin-block: calc(-1 * var(--wt-space-1)) 0;
      }
      wt-data-table[phone-rows]::part(row-link-chevron) {
        position: relative;
        inset-block-start: var(--wt-space-1);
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
  /** Read once, as the page connects. */
  @property({ attribute: false }) customerBookings?: BookingsViewFactory;
  /** The session holds `report.export`. */
  @property({ attribute: false }) canExport = false;
  @property({ attribute: false }) canInspectInvoices = false;
  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;
  @state() private orderId: string | null = null;
  @state() private refusal: string | null = null;
  @state() private reprintRow: OrderRowDto | null = null;
  @state() private printNotice: string | null = null;
  #bookingId: string | null = null;
  #bookings?: CustomerBookingsView;
  #started = false;
  #openedFrom?: HTMLElement;
  readonly #search = new CustomerSearch(this, () => this.api);
  readonly #retry = new PanelRetry(this, "wt-data-table", this.#search.retry);
  readonly #refusals = new ListRefusalActions(this, "wt-data-table", () => {
    this.refusal = null;
    this.#bookings?.clearRefusal();
  });
  readonly #url = new UrlStateController(this, () => this.#restoreAddress(), dashboardPath);
  readonly #history = {
    order: new DialogEntryHistory(this.#url, "order"),
    booking: new DialogEntryHistory(this.#url, "booking"),
  };
  readonly #opener = () =>
    this.#openedFrom?.isConnected ? this.#openedFrom : this.renderRoot.querySelector("h1");

  override connectedCallback(): void {
    super.connectedCallback();
    this.#bookings ??= this.customerBookings?.({
      element: this,
      bookings: () => this.#search.rows?.flatMap(({ booking }) => booking ?? []) ?? [],
      changed: () => this.#search.reread(),
      open: (id) => this.#open("booking", id),
      closed: (id) => {
        if (!navigationGuardFor(window)?.hasPendingNavigation) this.#close("booking", id);
      },
      focusLost: () => this.#focusHeading(),
    });
    this.#started = true;
    this.#restoreAddress();
  }

  override firstUpdated(): void {
    if (this.orderId !== null || this.#bookingId !== null) return;
    const field = this.renderRoot.querySelector("wt-input")!;
    void field.updateComplete.then(() => field.focus());
  }

  #focusHeading(): void {
    void this.updateComplete.then(() => this.renderRoot.querySelector("h1")!.focus());
  }

  #restoreAddress(): void {
    if (!this.#started || this.#url.read("dashboard") !== "find") return;
    const order = this.#url.read("order");
    if (order !== null && order !== this.orderId) this.refusal = this.printNotice = null;
    if (order !== this.orderId) this.reprintRow = null;
    this.orderId = order;
    const booking = this.#url.read("booking");
    if (booking === this.#bookingId) return;
    this.#bookingId = booking;
    if (booking === null) this.#bookings?.close();
    else void this.#openBooking(booking);
  }

  async #openBooking(id: string): Promise<void> {
    this.refusal = null;
    if (!this.#bookings) return this.#close("booking", id);
    try {
      await this.#bookings.open(id);
    } catch (error) {
      if (this.#url.read("booking") !== id) return;
      this.refusal = codeMessage(codeOf(error), currentLocale(), paramsOf(error));
      this.#close("booking", id);
    }
  }

  #open(kind: "order" | "booking", id: string): void {
    void this.#history[kind].push(id);
    this.#restoreAddress();
  }

  #close(kind: "order" | "booking", id: string): void {
    void this.#history[kind].close(id);
    this.#restoreAddress();
  }

  #showMore = async (event: Event): Promise<void> => {
    const hadFocus = (event.currentTarget as HTMLElement).matches(":focus-within");
    await this.#search.showMore();
    if (hadFocus && !this.#search.hasMore) this.#focusHeading();
  };

  #rows(): Row[] {
    const found = this.#search.rows ?? [];
    const of = (part: FoundVisitDto["part"]) => found.filter((row) => row.part === part);
    const [exact, coming, past] = [of("exact"), of("coming"), of("past")];
    return coming.length > 0 && past.length > 0
      ? [...exact, { heading: "coming" }, ...coming, { heading: "past" }, ...past]
      : [...exact, ...coming, ...past];
  }

  #toCome({ status, bookingDate }: DashboardCustomerBooking): boolean {
    return status === "booked" && bookingDate >= this.#today();
  }

  #today(): string {
    return calendarDateKey(new Date(), this.#search.timeZone);
  }

  #visit({ order, booking }: FoundVisitDto): string[] {
    if (order === null) return [t("orders.detail.booking"), this.#bookings?.guests(booking!) ?? ""];
    const number = String(order.orderNumber);
    if (order.online) return [fill("orders.detail.online_order", { number })];
    return [
      order.tables.join(", ") ||
        (order.counter ? t("orders.counter") : null) ||
        order.label ||
        (order.orderNumber === null ? none : fill("orders.order_number", { number })),
    ];
  }

  #date({ at, booking }: FoundVisitDto): string {
    const locale = currentLocale();
    const { timeZone } = this.#search;
    if (at !== null)
      return Date.parse(at) > Date.now()
        ? formatUpcomingMinute(at, locale, { timeZone })
        : formatRecentMinute(at, locale, { timeZone });
    const { bookingDate: day, bookingTime: time } = booking!;
    if (this.#toCome(booking!)) return formatUpcomingMinute({ day, time }, locale, { timeZone });
    // The booking's own day and time are the venue's, so they are read, and today with them, as UTC.
    const now = new Date(`${this.#today()}T12:00Z`);
    return formatRecentMinute(`${day}T${time}Z`, locale, { now, timeZone: "UTC" });
  }

  /** The status, then what a corrective took off it. */
  #status({ order, booking }: FoundVisitDto): string[] {
    if (order === null) return [this.#bookings?.status(booking!) ?? ""];
    const status = t(`orders.status.${order.status}`);
    if (!order.credited) return [status];
    return [
      status,
      t(order.credited === "in_full" ? "orders.credited_in_full" : "orders.credited_in_part"),
    ];
  }

  #payments({ booking }: FoundVisitDto) {
    return booking && this.#bookings ? this.#bookings.payments(booking) : nothing;
  }

  #action({ booking }: FoundVisitDto) {
    const menu = booking && this.#bookings ? this.#bookings.menu(booking) : nothing;
    return menu === nothing ? rowLinkChevron() : html`<span part="row-menu">${menu}</span>`;
  }

  #href({ kind, id, booking }: FoundVisitDto): string {
    const path = encodePathSegment(id);
    if (kind !== "booking") return `/orders/order/${path}`;
    return this.#bookings?.href(booking!) ?? `/find/booking/${path}`;
  }

  #phoneRow(row: Row) {
    if (isHeading(row)) return { title: headingText(row) };
    const { customer, order, booking } = row;
    const usual = order ? order.status === "paid" && !order.credited : this.#toCome(booking!);
    const line = [...this.#visit(row), this.#date(row), ...(usual ? [] : this.#status(row))];
    return {
      title: customer.name ?? customer.detail?.value ?? none,
      end: order ? formatMoney(order.total, currentLocale()) : nothing,
      detail: html`${customer.name && customer.detail ? html`<div>${customer.detail.value}</div>` : nothing}
        <div>${phoneRowJoined(line, " · ")}</div>
        ${this.#payments(row)}`,
    };
  }

  #columns(): DataTableColumn<Row>[] {
    const column = (
      key: string,
      label: string,
      cell: (row: FoundVisitDto) => unknown,
      more: Partial<DataTableColumn<Row>> = {},
    ): DataTableColumn<Row> => ({
      key,
      label,
      cell: (row) => (isHeading(row) ? nothing : cell(row)) as TemplateResult,
      ...more,
    });
    return [
      column("customer", t("orders.detail.customer"), () => nothing, {
        cell: (row) =>
          isHeading(row)
            ? headingText(row)
            : html`<div>
                <div part="who">${row.customer.name ?? row.customer.detail?.value ?? none}</div>
                ${row.customer.name && row.customer.detail ? html`<div part="what">${row.customer.detail.value}</div>` : nothing}
              </div>`,
      }),
      column(
        "visit",
        t("find.visit"),
        (row) => html`${this.#visit(row).join(" · ")}${this.#payments(row)}`,
      ),
      column("date", t("find.date"), (row) => this.#date(row)),
      column("status", t("orders.col.status"), (row) => {
        const [status, mark] = this.#status(row);
        return html`${status}${mark ? html`<span part="mark">${mark}</span>` : nothing}`;
      }),
      column(
        "total",
        t("orders.col.total"),
        ({ order }) => (order ? formatMoney(order.total, currentLocale()) : none),
        { numeric: true },
      ),
      column("actions", t("orders.col.actions"), (row) => this.#action(row), {
        hideHeadingLabel: true,
        pinned: "end",
        align: "end",
      }),
    ];
  }

  #results(refusal: string | null) {
    const { failure, rows: found, hasMore, loadingMore } = this.#search;
    const rows = this.#rows();
    const grouped = rows.some(isHeading);
    return html`<wt-data-table
        aria-label=${t("find.title")}
        .rows=${rows}
        .columns=${this.#columns()}
        .rowKey=${(row: Row) => (isHeading(row) ? headingKey(row.heading) : row.id)}
        .rowParent=${(row: Row) => (grouped && !isHeading(row) && row.part !== "exact" ? headingKey(row.part) : null)}
        hide-tree-spacer
        .rowCollapsible=${() => false}
        .rowSpansUnpinnedColumns=${isHeading}
        .rowCellParts=${(row: Row) => (isHeading(row) ? "heading-cell" : "row-cell")}
        .rowActivation=${(row: Row) => (isHeading(row) ? "none" : "click")}
        .rowHref=${(row: Row) => (isHeading(row) ? null : this.#href(row))}
        .rowClick=${(row: FoundVisitDto, opener: HTMLElement) => {
          this.#openedFrom = opener;
          this.#open(row.kind === "booking" ? "booking" : "order", row.id);
        }}
        .rowClickLabel=${(row: FoundVisitDto) =>
          `${t(row.order === null && row.booking!.status === "booked" ? "action.edit" : "orders.view")}: ${row.customer.name ?? row.customer.detail?.value ?? this.#visit(row).join(" · ")}`}
        .phoneRow=${(row: Row) => this.#phoneRow(row)}
        .loading=${found === undefined && !failure}
        .loadingMessage=${t("find.loading")}
        .emptyMessage=${t("find.nothing")}
        .noMatchesMessage=${t("find.nothing")}
        .readError=${failure && { ...dashboardReadError(failure.error, t("find.load_failed")), retry: this.#retry.start }}
        >${this.#refusals.render(refusal, t("action.close"), "row-refusal")}</wt-data-table
      >
      ${
        found && hasMore
          ? html`<wt-button
              class="more"
              variant="secondary"
              data-test="show-more"
              ?loading=${loadingMore}
              @click=${this.#showMore}
              >${t("find.show_more")}</wt-button
            >`
          : nothing
      }`;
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

  #orderWindows() {
    const id = this.orderId;
    const print = (event: CustomEvent<{ row: OrderRowDto }>) => {
      this.reprintRow = event.detail.row;
    };
    return html`<dashboard-order-detail-dialog
        .api=${this.api}
        .orderId=${id}
        .opener=${this.#opener}
        .mayReprint=${mayReprint}
        .permissionContinuation=${this.permissionContinuation}
        .mayExport=${this.canExport}
        .canInspectInvoices=${this.canInspectInvoices}
        @order-reprint=${print}
        @order-invoice-print=${print}
        @order-unavailable=${(event: CustomEvent<string>) => {
          if (this.#url.read("order") !== event.detail) return;
          event.preventDefault();
          this.refusal = t("orders.detail_unavailable");
          this.#close("order", event.detail);
        }}
        @wt-close=${(event: Event) => {
          const detail = event.currentTarget as HTMLElement;
          if (id && event.composedPath()[0] === detail.shadowRoot?.querySelector("wt-dialog"))
            this.#close("order", id);
        }}
        >${id === null ? nothing : this.#printConfirmation()}</dashboard-order-detail-dialog
      >
      <dashboard-order-reprint-dialog
        .api=${this.api}
        .row=${this.reprintRow}
        .mode=${this.reprintRow?.invoiceType === "F1" ? "choose" : "receipt"}
        .opener=${this.#opener()}
        @wt-close=${() => {
          this.reprintRow = null;
        }}
        @order-print-queued=${(event: CustomEvent<string>) => {
          this.reprintRow = null;
          this.printNotice = event.detail;
        }}
      ></dashboard-order-reprint-dialog>
      ${id === null ? this.#printConfirmation() : nothing}`;
  }

  override render() {
    const error = this.#search.failure?.error;
    const tooLong = error !== undefined && codeOf(error) === "management.request_invalid";
    const refusal = this.refusal ?? this.#bookings?.refusal() ?? null;
    const results = this.#search.asks && !tooLong;
    return html`<h1 tabindex="-1">${t("find.title")}</h1>
      <wt-input
        class="search"
        name="q"
        type="search"
        variant="outlined"
        hide-label
        label=${t("find.title")}
        clear-label=${t("search.clear")}
        placeholder=${t("find.hint")}
        .error=${tooLong ? t("orders.refused.search") : ""}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          this.#refusals.clear();
          this.#search.type(event.detail.value);
        }}
      ></wt-input>
      ${results ? this.#results(refusal) : this.#refusals.render(refusal, t("action.close"))}
      ${this.#orderWindows()} ${this.#bookings?.windows() ?? nothing}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-find-customer-screen": FindCustomerScreen;
  }
}
