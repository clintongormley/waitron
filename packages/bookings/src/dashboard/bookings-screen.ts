import { QUERY_DEPENDENCIES } from "./live-queries.js";
import { watchTables } from "./watch-tables.js";
import {
  subscribeLocale,
  QueryController,
  readFailure,
  type DashboardModuleContext,
} from "@waitron/dashboard-kit";
import { LitElement, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  ChangeObserver,
  DialogEntryHistory,
  UrlStateController,
  baseStyles,
  leftToBrowser,
  navigationGuardFor,
  pageTitleStyles,
} from "@waitron/ui";
import { ListRefusalActions } from "@waitron/ui/src/list-refusal-actions.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { watchFirstRead, type FirstReadView } from "@waitron/ui/src/first-read.js";
import {
  firstReadNotice,
  firstReadNoticeStyles,
  keptRead,
  listReadShapes,
} from "@waitron/ui/src/first-read-notice.js";
import { searchClearText } from "@waitron/ui/src/i18n/search.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-data-table.js";
import type { DataTableColumn } from "@waitron/ui/src/components/wt-data-table.js";
import {
  phoneRowJoined,
  type PhoneRowSummary,
} from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import {
  PhoneRowLayout,
  phoneRowLayoutProbe,
  phoneRowLayoutStyles,
} from "@waitron/ui/src/phone-row-layout.js";
import type { WtInvoiceRecipientFields } from "@waitron/ui/src/components/wt-invoice-recipient-fields.js";
import { bookingTableNames, isCalendarDate } from "@waitron/shared";
import { t, bookingStatusName, guestsText } from "./strings.js";
import { codeMessage, currentLocale } from "@waitron/dashboard-kit";
import { bookingHref, bookingsPath } from "./bookings-address.js";
import { TickingClock } from "@waitron/ui/src/ticking-clock.js";
import { paymentLineStyles, waitingForDrawer } from "@waitron/ui/src/booking-payment-line.js";
import { bookingsScreenStyles } from "./bookings-screen-styles.js";
import { today } from "./date-utils.js";
import { BookingActions, canComplete } from "./booking-actions.js";
import { paymentLines, paymentPanel } from "./booking-payment-row.js";
import { tablesInNumberOrder } from "./booking-form.js";
import type { Booking, BookingApi, DashboardTable } from "./client.js";

type BookingLinkRefusal = "missing" | "unavailable";

@customElement("dashboard-bookings-screen")
export class BookingsScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    phoneRowLayoutStyles,
    emptyReadMessageStyles,
    firstReadNoticeStyles,
    ListRefusalActions.styles,
    paymentLineStyles,
    bookingsScreenStyles,
    css`
      .read-kept > [data-first-read-failed] {
        margin-bottom: var(--wt-space-3);
      }
    `,
  ];

  constructor() {
    super();
    new ChangeObserver(this, subscribeLocale, () => {
      this.tables = tablesInNumberOrder(this.tables);
    });
  }

  @property({ attribute: false }) api!: BookingApi;
  /** Offered to the company fields when the person may use the venue's address search. */
  @property({ attribute: false }) lookupAddress?: WtInvoiceRecipientFields["lookupAddress"];
  @property({ attribute: false }) invoicePreviewHref?: DashboardModuleContext["invoicePreviewHref"];
  @property({ attribute: false })
  permissionContinuation?: DashboardModuleContext["permissionContinuation"];
  readonly #drawerCheck = new TickingClock(this, 5_000, undefined, {
    startOnConnect: false,
    onTick: () => this.api.liveData?.invalidate([{ type: "print_jobs" }]),
  });
  readonly #queries = new QueryController(
    this,
    () => this.api.liveData,
    () => {
      if (this.bookingsDate !== this.date) this.#listRefusal.clear();
    },
  );

  @state() private bookings: Booking[] = [];
  @state() private bookingsDate?: string;
  @state() private firstRead: FirstReadView = "quiet";
  #stopFirstRead?: () => void;
  @state() private tables: DashboardTable[] = [];
  @state() private date = today();
  @state() private linkRefusal: BookingLinkRefusal | null = null;
  #editAddress: { id: string; date: string | null; pending: boolean } | null = null;
  #started = false;
  readonly #url = new UrlStateController(this, () => this.#restoreAddress(), bookingsPath);
  readonly #history = new DialogEntryHistory(this.#url, "booking");
  readonly #listRefusal = new ListRefusalActions(this, ".list", () => {
    this.linkRefusal = null;
    this.#actions.clearRefusal();
  });
  readonly #layout = new PhoneRowLayout(this, (focused) =>
    focused.closest(".list") ? this.renderRoot.querySelector("h1") : null,
  );
  readonly #actions: BookingActions = new BookingActions(this, {
    api: () => this.api,
    bookings: () => this.bookings,
    tables: () => this.tables,
    day: () => this.date,
    lookupAddress: () => this.lookupAddress,
    permissionContinuation: () => this.permissionContinuation,
    changed: () => this.#reload(),
    edit: (b) => void this.#onEdit(b.id),
    formClosed: (id) => this.#formClosed(id),
    clearRefusal: () => {
      this.linkRefusal = null;
    },
    focusLost: () => this.#focusHeading(),
  });

  override connectedCallback(): void {
    super.connectedCallback();
    this.#started = true;
    void this.#init();
  }

  override disconnectedCallback(): void {
    this.#started = false;
    this.#clearFirstRead();
    super.disconnectedCallback();
  }

  #clearFirstRead(): void {
    this.#stopFirstRead?.();
    this.#stopFirstRead = undefined;
    this.firstRead = "quiet";
  }

  async #init(): Promise<void> {
    await this.#load();
    await this.#watchTables();
  }

  #watchTables(): Promise<void> {
    return watchTables(
      this.#queries,
      () => this.api,
      (tables) => {
        this.tables = tables;
        this.#actions.tablesRead();
      },
    );
  }

  #load(): Promise<void> {
    this.#actions.errorKey = null;
    this.#drawerCheck.stop();
    this.#queries.release("bookings");
    return this.#reload();
  }

  async #reload(): Promise<void> {
    const date = this.date;
    this.#clearFirstRead();
    const stop =
      date !== this.bookingsDate ? watchFirstRead((stage) => (this.firstRead = stage)) : undefined;
    this.#stopFirstRead = stop;
    let initial = true;
    await this.#queries
      .watch(
        "bookings",
        {
          key: `bookings:${date}`,
          dependencies: QUERY_DEPENDENCIES.bookings.map((type) => ({ type })),
          refreshMs: 60_000,
          quietWhileConnected: true,
          read: () => {
            const api = initial ? this.api : (this.api.background ?? this.api);
            initial = false;
            return api.listBookings(date);
          },
        },
        (value) => {
          this.bookings = value;
          if (value.some((booking) => booking.payments.some(waitingForDrawer)))
            this.#drawerCheck.start();
          else this.#drawerCheck.stop();
          this.bookingsDate = date;
          this.#resolveAddress();
        },
      )
      .catch(() => undefined)
      .finally(() => {
        if (stop && this.#stopFirstRead === stop) this.#clearFirstRead();
      });
  }

  #onDateChange(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    this.#listRefusal.clear();
    if (this.#editAddress?.pending) {
      this.#editAddress = null;
      void this.#url.write({ date: null, booking: null }, true);
    }
    this.date = event.detail.value;
    void this.#load();
  }

  #focusHeading(): void {
    void this.updateComplete.then(() => {
      if (this.isConnected && !this.#actions.formOpen) this.renderRoot.querySelector("h1")?.focus();
    });
  }

  #restoreAddress(): void {
    if (this.#url.read("dashboard") !== "bookings") return;
    const id = this.#url.read("booking");
    const date = this.#url.read("date");
    if (id === null) {
      if (this.#editAddress) {
        this.#editAddress = null;
        this.#actions.formOpen = false;
      }
      return;
    }
    if (this.#editAddress?.id === id && this.#editAddress.date === date) return;
    this.#editAddress = { id, date, pending: true };
    if (date === null || !isCalendarDate(date)) {
      this.#refuseAddress("missing");
      return;
    }
    if (date !== this.date) {
      this.date = date;
      if (this.#started) void this.#load();
    }
    this.#resolveAddress();
  }

  #resolveAddress(): void {
    const address = this.#editAddress;
    if (
      !address?.pending ||
      address.date !== this.bookingsDate ||
      this.#queries.failing("bookings")
    )
      return;
    address.pending = false;
    const found = this.bookings.find((b) => b.id === address.id);
    if (found?.status === "booked") this.#actions.openForm(found);
    else this.#refuseAddress(found ? "unavailable" : "missing");
  }

  #refuseAddress(reason: BookingLinkRefusal): void {
    this.#editAddress = null;
    this.#actions.formOpen = false;
    this.linkRefusal = reason;
    void this.#url.write({ date: null, booking: null }, true);
    this.#focusHeading();
  }

  #formClosed(id: string): void {
    if (this.#url.read("booking") !== id) return;
    if (!this.#history.owns(id)) this.#focusHeading();
    if (!navigationGuardFor(window)?.hasPendingNavigation) {
      this.#history.close(id, ["date"]);
      this.#restoreAddress();
    }
  }

  async #onEdit(id: string): Promise<void> {
    const found = this.bookings.find((b) => b.id === id);
    if (found?.status !== "booked") return;
    if (this.#url.read("dashboard") !== "bookings") {
      this.#actions.openForm(found);
      return;
    }
    await this.#history.writeStep(
      id,
      { date: found.businessDay ?? found.bookingDate },
      { start: true },
    );
    this.#restoreAddress();
  }

  #ordered(): Booking[] {
    return [...this.bookings].sort(
      (a, b) =>
        a.bookingDate.localeCompare(b.bookingDate) || a.bookingTime.localeCompare(b.bookingTime),
    );
  }

  /** Offers only the moves the server accepts from `b.status`. */
  #renderControls(b: Booking): TemplateResult | typeof nothing {
    if (b.status === "booked") {
      return html`<div class="controls">
        <wt-button
          size="sm"
          variant="primary"
          data-test=${`seat-${b.id}`}
          @click=${() => this.#actions.seat(b)}
          >${t("booking.seat")}</wt-button
        >
        <wt-button
          size="sm"
          variant="secondary"
          data-test=${`record-payment-${b.id}`}
          @click=${() => this.#actions.openPayment(b)}
          >${t("payment.record")}…</wt-button
        >
        <wt-button
          size="sm"
          variant="secondary"
          data-test=${`no-show-${b.id}`}
          @click=${() => this.#actions.close(b, "no_show")}
          >${t("booking.no_show")}</wt-button
        >
        <wt-button
          size="sm"
          variant="danger"
          data-test=${`cancel-${b.id}`}
          @click=${() => this.#actions.close(b, "cancel")}
          >${t("booking.cancel")}</wt-button
        >
        <wt-button
          size="sm"
          variant="ghost"
          data-test=${`edit-${b.id}`}
          href=${bookingHref(b.businessDay ?? b.bookingDate, b.id)}
          data-own-click
          @click=${(event: MouseEvent) => {
            if (leftToBrowser(event)) return;
            event.preventDefault();
            void this.#onEdit(b.id);
          }}
          >${t("action.edit")}…</wt-button
        >
      </div>`;
    }
    if (canComplete(b)) {
      return html`<div class="controls">
        <wt-button
          size="sm"
          variant="primary"
          data-test=${`complete-${b.id}`}
          @click=${() => this.#actions.complete(b)}
          >${t("booking.complete")}</wt-button
        >
      </div>`;
    }
    return nothing;
  }

  #phoneList(bookings: Booking[]): TemplateResult {
    const columns: DataTableColumn<Booking>[] = [
      { key: "name", label: t("booking.contact_name"), cell: (b) => b.contactName },
      {
        key: "actions",
        label: t("booking.actions"),
        pinned: "end",
        cell: (b) => this.#actions.menu(b),
      },
    ];
    const phoneRow: PhoneRowSummary<Booking> = (b) => ({
      title: b.contactName,
      end: bookingStatusName(b.status),
      detail: html`${phoneRowJoined(
        [b.bookingTime.slice(0, 5), guestsText(b), bookingTableNames(b.tables) ?? ""],
        " · ",
      )}${paymentLines(b, this.invoicePreviewHref)}`,
    });
    return html`<wt-data-table
      class="phone-row-table"
      aria-label=${t("booking.title")}
      .rows=${bookings}
      .columns=${columns}
      .phoneRow=${phoneRow}
      .rowKey=${(b: Booking) => b.id}
      .rowHref=${(b: Booking) => bookingHref(b.businessDay ?? b.bookingDate, b.id)}
      .rowClick=${(b: Booking) => void this.#onEdit(b.id)}
      .rowClickLabel=${(b: Booking) => `${t("action.edit")}: ${b.contactName}`}
      .rowActivation=${(b: Booking) => (b.status === "booked" ? "click" : "none")}
    ></wt-data-table>`;
  }

  #renderRow(b: Booking): TemplateResult {
    const table = bookingTableNames(b.tables) ?? "";
    return html`<wt-card data-test="row">
      <div class="row">
        <div class="details">
          <span class="time" data-test="row-time">${b.bookingTime.slice(0, 5)}</span>
          <span class="name" data-test="row-name">${b.contactName}</span>
          <span class="party" data-test="row-party">${b.partySize}</span>
          ${table ? html`<span class="table" data-test="row-table">${table}</span>` : nothing}
          <span class="status" data-test="row-status">${bookingStatusName(b.status)}</span>
        </div>
        ${this.#renderControls(b)}
      </div>
      ${
        this.#actions.seatingId === b.id
          ? html`<div class="seat-prompt">
              ${this.#actions.seatPicker(b)}${this.#actions.seatButton(b.id, false)}
            </div>`
          : nothing
      }
      ${paymentPanel(b, this.invoicePreviewHref, this.#actions.paymentHandlers(b))}
    </wt-card>`;
  }

  #readPanel() {
    const day = this.#queries.failure("bookings");
    const tables = this.#queries.failure("tables");
    const failure = day ?? tables;
    if (!failure) return nothing;
    const { message, unreachable } = readFailure(
      failure.error,
      t(day ? "booking.load_failed" : "booking.tables_load_failed"),
      "",
    );
    return firstReadNotice(
      unreachable ? "unreachable" : { failed: message },
      readStateCopy(currentLocale()),
      () => Promise.all([day && this.#reload(), tables && this.#watchTables()]),
      true,
    );
  }

  override render(): TemplateResult {
    const linkRefusal =
      this.linkRefusal === "missing"
        ? codeMessage("booking.not_found")
        : this.linkRefusal === "unavailable"
          ? t("booking.edit_unavailable")
          : null;
    const answered = this.bookingsDate === this.date;
    const ordered = answered ? this.#ordered() : [];
    const phoneSeating = this.#layout.narrow
      ? ordered.find((b) => b.id === this.#actions.seatingId)
      : undefined;
    const refusal = linkRefusal ?? this.#actions.refusal(phoneSeating !== undefined);
    return html`
      ${phoneRowLayoutProbe}
      <div class="header">
        <h1 class="title" tabindex="-1">${t("booking.title")}</h1>
        <wt-button
          variant="primary"
          data-test="add-booking"
          @click=${() => this.#actions.openForm()}
          >${t("booking.add")}</wt-button
        >
      </div>

      <div class="toolbar">
        <wt-input
          class="picker"
          type="date"
          data-test="booking-date-picker"
          label=${t("booking.date")}
          .value=${this.date}
          @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onDateChange(e)}
        ></wt-input>
        <a class="find-customer" href="/find" aria-label=${t("booking.find_customer")}>
          <wt-input
            inert
            type="search"
            variant="outlined"
            clear-label=${searchClearText(currentLocale())}
            label=${t("booking.find_customer")}
            placeholder=${t("booking.find_customer")}
          ></wt-input>
        </a>
      </div>

      ${keptRead(
        this.#readPanel(),
        html`${this.#listRefusal.render(refusal, t("action.close"))}
          <div class="list">
            ${
              answered
                ? ordered.length > 0
                  ? this.#layout.narrow === undefined
                    ? nothing
                    : this.#layout.narrow
                      ? this.#phoneList(ordered)
                      : ordered.map((b) => this.#renderRow(b))
                  : html`<wt-card data-test="no-bookings"
                      >${emptyReadMessage(t("booking.empty"))}</wt-card
                    >`
                : this.#stopFirstRead && !this.#queries.failing("bookings")
                  ? html`<div class=${this.firstRead === "quiet" ? "" : "first-content-read"}>
                      ${this.firstRead === "quiet" ? nothing : listReadShapes()}
                      ${firstReadNotice(this.firstRead, readStateCopy(currentLocale()))}
                    </div>`
                  : nothing
            }
          </div>`,
      )}
      ${phoneSeating ? this.#actions.seatDialog(phoneSeating) : nothing} ${this.#actions.windows()}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-bookings-screen": BookingsScreen;
  }
}
