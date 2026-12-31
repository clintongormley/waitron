import { paymentLineStyles } from "@waitron/ui/src/booking-payment-line.js";
import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { ref } from "lit/directives/ref.js";
import {
  isUnreachableReadError,
  type CustomerBookingsHost,
  type CustomerBookingsView,
  type DashboardModuleContext,
  type DashboardPermissionContinuation,
} from "@waitron/dashboard-kit";
import { DASHBOARD_MODULES } from "@waitron/dashboard-modules";
import {
  baseStyles,
  DialogEntryHistory,
  encodePathSegment,
  formMessageStyles,
  ListRefusalActions,
  navigationGuardFor,
  pageTitleStyles,
  rowLinkChevron,
  tableTextLinkStyles,
  UrlStateController,
  type DataTableColumn,
} from "@waitron/ui";
import { phoneRowJoined } from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import { formatMoney, formatRecentMinute, formatUpcomingMinute } from "@waitron/shared";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-input.js";
import type { DashboardApi } from "../api/client.js";
import type { FoundVisitDto } from "../api/orders-api.js";
import { codeMessage, codeOf, paramsOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { dashboardPath } from "../navigation.js";
import {
  dashboardReadError,
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import "../widgets/order-detail-dialog.js";
import { mayReprint } from "../widgets/order-print-actions.js";
import { OrderPrinting } from "../widgets/order-printing.js";
import { titleRowStyles } from "../widgets/title-row.js";
import { CustomerCopy } from "./find-customer-copy.js";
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
    OrderPrinting.styles,
    baseStyles,
    paymentLineStyles,
    pageTitleStyles,
    titleRowStyles,
    tableTextLinkStyles,
    dashboardReadNoticeStyles,
    formMessageStyles,
    CustomerCopy.styles,
    css`
      :host {
        display: block;
      }
      .search {
        display: block;
        max-width: var(--wt-form-max-width);
        margin-bottom: var(--wt-space-4);
      }
      .booking-read {
        margin-bottom: var(--wt-space-3);
      }
      .more {
        margin-top: var(--wt-space-3);
      }
      wt-data-table::part(who) {
        font-weight: var(--wt-font-weight-bold);
      }
      wt-data-table::part(what),
      wt-data-table:not([phone-rows])::part(booking-payment-line) {
        font-size: var(--wt-font-size-sm);
      }
      wt-data-table::part(what),
      wt-data-table::part(mark),
      wt-data-table:not([phone-rows])::part(booking-payment-line) {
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
      wt-data-table::part(mark),
      wt-data-table::part(booking-payment-line),
      wt-data-table::part(row-menu) {
        display: block;
      }
      wt-data-table::part(booking-payment-word) {
        white-space: nowrap;
      }
      /* The button is taller than two lines of text: it gives the cell's padding back. */
      wt-data-table::part(row-menu) {
        margin-block: calc(-1 * var(--wt-space-3));
      }
      wt-data-table[phone-rows]::part(row-menu) {
        margin-block: calc(-1 * var(--wt-space-1)) 0;
      }
      wt-data-table[phone-rows]::part(row-link-chevron) {
        position: relative;
        inset-block-start: var(--wt-space-1);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  /** Read once, as the page connects. */
  @property({ attribute: false }) customerBookings?: BookingsViewFactory;
  /** The session holds `report.export`. */
  @property({ attribute: false }) canExport = false;
  /** The session holds `personal_data.export`. */
  @property({ attribute: false }) canExportPersonalData = false;
  @property({ attribute: false }) canInspectInvoices = false;
  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;
  @state() private orderId: string | null = null;
  @state() private refusal: string | null = null;
  @state() private bookingFailure?: { id: string; error: unknown };
  #bookingId: string | null = null;
  #bookings?: CustomerBookingsView;
  #started = false;
  #openedFrom?: HTMLElement;
  readonly #search = new CustomerSearch(
    this,
    () => this.api,
    () => this.#bookings,
  );
  readonly #copy = new CustomerCopy(this, () => this.api);
  readonly #retry = new PanelRetry(this, "wt-data-table, .more, .booking-read", async () => {
    const booking = this.bookingFailure;
    await Promise.all([
      booking && this.#openBooking(booking.id),
      this.#bookings?.tableFailure()?.retry(),
      this.#search.failure && this.#search.retry(),
    ]);
  });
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
  readonly #printing = new OrderPrinting(this, this.#opener);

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
    if (order !== this.orderId) {
      if (order !== null) this.refusal = null;
      this.#printing.detailChanged(order);
      this.orderId = order;
    }
    const booking = this.#url.read("booking");
    if (booking === this.#bookingId) return;
    this.bookingFailure = undefined;
    this.#bookingId = booking;
    if (booking === null) this.#bookings?.close();
    else void this.#openBooking(booking);
  }

  async #openBooking(id: string): Promise<void> {
    this.refusal = null;
    if (!this.#bookings) return this.#close("booking", id);
    try {
      await this.#bookings.open(id);
      if (this.#bookingId === id) this.bookingFailure = undefined;
    } catch (error) {
      if (this.#url.read("booking") !== id) return;
      const code = codeOf(error);
      if (code === "server.internal" || isUnreachableReadError(error)) {
        this.bookingFailure = { id, error };
        return;
      }
      this.refusal = codeMessage(code, currentLocale(), paramsOf(error));
      this.#close("booking", id);
    }
  }

  #open(kind: "order" | "booking", id: string): void {
    if (kind === "booking" && this.bookingFailure?.id === id) return void this.#openBooking(id);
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

  #date({ at, coming }: FoundVisitDto): string {
    const format = coming ? formatUpcomingMinute : formatRecentMinute;
    return format(at, currentLocale(), { timeZone: this.#search.timeZone });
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

  #href({ order, id, booking }: FoundVisitDto): string {
    const path = encodePathSegment(id);
    if (order) return `/orders/order/${path}`;
    return this.#bookings?.href(booking!) ?? `/find/booking/${path}`;
  }

  #words(row: FoundVisitDto): string {
    return [row.customer.name ?? [], this.#visit(row), this.#date(row)].flat().join(" · ");
  }

  #clickLabel(row: FoundVisitDto): string {
    const edits = row.order === null && row.booking!.status === "booked";
    return `${t(edits ? "action.edit" : "orders.view")}: ${this.#words(row)}`;
  }

  #phoneRow(row: Row) {
    if (isHeading(row)) return { title: headingText(row) };
    const { order } = row;
    const { name, detail } = row.customer;
    const usual = order
      ? order.status === "paid" && !order.credited
      : row.coming && row.booking!.status === "booked";
    const line = [...this.#visit(row), this.#date(row), ...(usual ? [] : this.#status(row))];
    return {
      title: name ?? none,
      end: order ? formatMoney(order.total, currentLocale()) : nothing,
      detail: html`${detail === null ? nothing : html`<div>${detail}</div>`}
        <div>${phoneRowJoined(line, " · ")}</div>
        ${this.#payments(row)}`,
    };
  }

  #columns(): DataTableColumn<Row>[] {
    const of = (cell: (row: FoundVisitDto) => TemplateResult | string) => (row: Row) =>
      isHeading(row) ? "" : cell(row);
    return [
      {
        key: "customer",
        label: t("orders.detail.customer"),
        cell: (row) => {
          if (isHeading(row)) return headingText(row);
          const { name, detail } = row.customer;
          return html`<div>
            <div part="who">${name ?? none}</div>
            ${detail === null ? nothing : html`<div part="what">${detail}</div>`}
          </div>`;
        },
      },
      {
        key: "visit",
        label: t("find.visit"),
        cell: of((row) => html`${this.#visit(row).join(" · ")}${this.#payments(row)}`),
      },
      { key: "date", label: t("menu_publications.date_label"), cell: of((row) => this.#date(row)) },
      {
        key: "status",
        label: t("orders.col.status"),
        cell: of((row) => {
          const [status, mark] = this.#status(row);
          return html`${status}${mark ? html`<span part="mark">${mark}</span>` : nothing}`;
        }),
      },
      {
        key: "total",
        label: t("orders.col.total"),
        cell: of(({ order }) => (order ? formatMoney(order.total, currentLocale()) : none)),
        numeric: true,
      },
      {
        key: "actions",
        label: t("orders.col.actions"),
        cell: of((row) => this.#action(row)),
        hideHeadingLabel: true,
        pinned: "end",
        align: "end",
      },
    ];
  }

  #results(refusal: string | null, panelAbove: boolean) {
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
          this.#open(row.order ? "order" : "booking", row.id);
        }}
        .rowClickLabel=${(row: FoundVisitDto) => this.#clickLabel(row)}
        .phoneRow=${(row: Row) => this.#phoneRow(row)}
        .selectable=${this.#copy.selecting}
        .rowSelectable=${(row: Row) => !isHeading(row)}
        .selected=${this.#copy.selected(found ?? [])}
        .selectionLabel=${(row: FoundVisitDto) => this.#words(row)}
        @wt-selection-change=${(event: CustomEvent<{ selected: string[] }>) =>
          this.#copy.tick(event.detail.selected, found ?? [])}
        .loading=${found === undefined && !failure}
        .loadingMessage=${t("find.loading")}
        .emptyMessage=${t("find.nothing")}
        .noMatchesMessage=${t("find.nothing")}
        .readError=${!panelAbove && failure && !failure.more && { ...dashboardReadError(failure.error, t("find.load_failed")), retry: this.#retry.start }}
        >${this.#refusals.render(refusal, t("action.close"), "row-refusal")}</wt-data-table
      >
      ${!panelAbove && failure?.more ? html`<div class="more">${dashboardReadNotice(failure.error, this.#retry.start, t("find.more_failed"), this.#retry.out)}</div>` : nothing}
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

  #orderWindows() {
    const id = this.orderId;
    return html`<dashboard-order-detail-dialog
        .api=${this.api}
        .orderId=${id}
        .opener=${this.#opener}
        .mayReprint=${mayReprint}
        .permissionContinuation=${this.permissionContinuation}
        .mayExport=${this.canExport}
        .canInspectInvoices=${this.canInspectInvoices}
        @order-reprint=${this.#printing.openFromDetail}
        @order-invoice-print=${this.#printing.openFromDetail}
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
        >${id === null ? nothing : this.#printing.confirmation()}</dashboard-order-detail-dialog
      >
      ${this.#printing.window(this.api)} ${id === null ? this.#printing.confirmation() : nothing}`;
  }

  readonly #revealFailure = (panel?: Element) => {
    if (panel) queueMicrotask(() => panel.scrollIntoView({ block: "nearest" }));
  };

  override render() {
    const error = this.#search.failure?.error;
    const tooLong = error !== undefined && codeOf(error) === "management.request_invalid";
    const tables = this.#bookings?.tableFailure();
    const booking = this.bookingFailure;
    const failure = booking
      ? { error: booking.error, subject: this.#bookings!.loadFailure() }
      : tables;
    const outage = [booking?.error, tables?.error, error].find(isUnreachableReadError);
    const refusal = this.refusal ?? this.#bookings?.refusal() ?? null;
    const search = this.#search.failure;
    const subjects = [
      booking && failure?.subject,
      tables?.subject,
      search && !tooLong && t(search.more ? "find.more_failed" : "find.load_failed"),
    ]
      .filter(Boolean)
      .join(" ");
    const results =
      this.#search.asks && !tooLong && !(failure && search && !this.#search.rows?.length);
    return html`<div class="heading">
        <h1 tabindex="-1">${t("find.title")}</h1>
        ${this.canExportPersonalData ? this.#copy.menu() : nothing}
      </div>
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
          if (this.bookingFailure) this.#close("booking", this.bookingFailure.id);
          this.#search.type(event.detail.value);
        }}
      ></wt-input>
      ${this.#copy.bar()}
      ${failure ? html`<div class="booking-read" ${ref(this.#revealFailure)}>${dashboardReadNotice(outage ?? failure.error, this.#retry.start, subjects, this.#retry.out)}</div>` : nothing}
      ${results ? this.#results(refusal, !!failure) : this.#refusals.render(refusal, t("action.close"))}
      ${this.#orderWindows()} ${this.#bookings?.windows() ?? nothing}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-find-customer-screen": FindCustomerScreen;
  }
}
