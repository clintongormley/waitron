import { QUERY_DEPENDENCIES } from "./live-queries.js";
import {
  subscribeLocale,
  QueryController,
  readFailure,
  type DashboardModuleContext,
} from "@waitron/dashboard-kit";
import { LitElement, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import {
  ChangeObserver,
  DialogEntryHistory,
  UrlStateController,
  baseStyles,
  itemEditLink,
  leftToBrowser,
  navigationGuardFor,
  pageTitleStyles,
  rowActionTail,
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
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-form-actions.js";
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
import "@waitron/ui/src/components/wt-invoice-email-dialog.js";
import type { EmailDialogRefusal } from "@waitron/ui/src/components/wt-invoice-email-dialog.js";
import type { WtInvoiceRecipientFields } from "@waitron/ui/src/components/wt-invoice-recipient-fields.js";
import { isCalendarDate } from "@waitron/shared";
import { t, bookingStatusName } from "./strings.js";
import { codeMessage, codeOf, currentLocale } from "@waitron/dashboard-kit";
import { bookingHref, bookingsPath } from "./bookings-address.js";
import { bookingsScreenStyles } from "./bookings-screen-styles.js";
import { today } from "./date-utils.js";
import "./booking-form.js";
import "./booking-payment-dialog.js";
import { paymentLine, paymentStateLine } from "./booking-payment-row.js";
import {
  asksBeforeClosing,
  closeBooking,
  type CloseAction,
  notSentText,
  type BookingClosedDetail,
  type NotSent,
  type ClosingBooking,
} from "./booking-payment-actions.js";
import type { PaymentRefusal, RecordBookingPaymentDetail } from "./booking-payment-dialog.js";
import {
  tablesInNumberOrder,
  type TableRefusal,
  type UpdateBookingDetail,
} from "./booking-form.js";
import type {
  Booking,
  BookingInput,
  BookingApi,
  BookingPayment,
  DashboardTable,
} from "./client.js";

function refusalOf(error: unknown): PaymentRefusal {
  const params = (error as { params?: unknown } | null)?.params;
  return typeof params === "object" && params !== null
    ? { code: codeOf(error), params: params as Record<string, unknown> }
    : { code: codeOf(error) };
}

function emailHeading(payment: BookingPayment): string {
  const key =
    payment.kind === "full" ? "payment.email_heading_full" : "payment.email_heading_ticket";
  return t(key).replace("{number}", () => payment.invoiceNumber);
}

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
  @state() private formOpen = false;
  @state() private linkRefusal: BookingLinkRefusal | null = null;
  #editAddress: { id: string; date: string | null; pending: boolean } | null = null;
  #started = false;
  readonly #url = new UrlStateController(this, () => this.#restoreAddress(), bookingsPath);
  readonly #history = new DialogEntryHistory(this.#url, "booking");
  readonly #listRefusal = new ListRefusalActions(this, ".list", () => {
    this.linkRefusal = null;
    this.errorKey = null;
    this.closeNotice = null;
  });
  /** Null for a create. */
  @state() private editingBooking: Booking | null = null;
  readonly #layout = new PhoneRowLayout(this, (focused) =>
    focused.closest(".list") ? this.renderRoot.querySelector("h1") : null,
  );
  @state() private seatingId: string | null = null;
  @state() private seatTableId = "";
  @state() private errorKey: string | null = null;
  /** A close's corrective the confirmation said is emailed that could not go. */
  @state() private closeNotice: NotSent | null = null;
  /** A save's refusal naming the table, which the form shows under its Table field. */
  @state() private tableRefusal: TableRefusal | null = null;
  @state() private formRefusal: string | null = null;
  @state() private paymentBooking: Booking | null = null;
  @state() private closing: ClosingBooking | null = null;
  @state() private paymentOpen = false;
  @state() private paymentRefusal: PaymentRefusal | null = null;
  @state() private emailing: { bookingId: string; payment: BookingPayment } | null = null;
  @state() private emailBusy = false;
  @state() private emailRefusal?: EmailDialogRefusal;
  #emailOpening = 0;
  // Single-flight, so a double-fired event makes at most one call.
  @state() private busy = false;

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

  #showSaveRefusal(error: unknown): void {
    const code = codeOf(error);
    const params = (
      error as { params?: { field?: unknown; tableId?: unknown; layoutName?: unknown } } | null
    )?.params;
    if (
      params?.field === "tableId" ||
      (code === "table.not_found" && typeof params?.tableId === "string")
    ) {
      this.tableRefusal =
        code === "booking.table_off_layout" && typeof params?.layoutName === "string"
          ? { layoutName: params.layoutName }
          : code;
    } else this.formRefusal = code;
  }

  async #init(): Promise<void> {
    await this.#load();
    await this.#watchTables();
  }

  async #watchTables(): Promise<void> {
    try {
      let initial = true;
      await this.#queries.watch(
        "tables",
        {
          key: "bookings:tables",
          dependencies: QUERY_DEPENDENCIES.tables.map((type) => ({ type })),
          refreshMs: 60_000,
          read: () => {
            const api = initial ? this.api : (this.api.background ?? this.api);
            initial = false;
            return api.listTables();
          },
        },
        (value) => {
          this.tables = tablesInNumberOrder(value);
          this.#keepSeatTableOffered();
        },
      );
    } catch {
      // QueryController keeps the failure for the panel.
    }
  }

  #load(): Promise<void> {
    this.errorKey = null;
    this.#queries.release("bookings");
    return this.#reload();
  }

  #rereadIfBookingChanged(error: unknown): void {
    const code = codeOf(error);
    if (code === "booking.invalid_transition" || code === "booking.payments_changed")
      void this.#reload();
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
      if (this.isConnected && !this.formOpen) this.renderRoot.querySelector("h1")?.focus();
    });
  }

  #restoreAddress(): void {
    if (this.#url.read("dashboard") !== "bookings") return;
    const id = this.#url.read("booking");
    const date = this.#url.read("date");
    if (id === null) {
      if (this.#editAddress) {
        this.#editAddress = null;
        this.formOpen = false;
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
    if (found?.status === "booked") this.#openForm(found);
    else this.#refuseAddress(found ? "unavailable" : "missing");
  }

  #refuseAddress(reason: BookingLinkRefusal): void {
    this.#editAddress = null;
    this.formOpen = false;
    this.linkRefusal = reason;
    void this.#url.write({ date: null, booking: null }, true);
    this.#focusHeading();
  }

  #openForm(booking: Booking | null = null): void {
    this.#listRefusal.clear();
    this.errorKey = null;
    this.tableRefusal = null;
    this.formRefusal = null;
    this.editingBooking = booking;
    this.formOpen = true;
  }

  #closeForm(): void {
    this.formOpen = false;
    const id = this.editingBooking?.id;
    if (id === undefined || this.#url.read("booking") !== id) return;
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
      this.#openForm(found);
      return;
    }
    await this.#history.writeStep(id, { date: found.bookingDate }, { start: true });
    this.#restoreAddress();
  }

  async #onCreate(event: CustomEvent<BookingInput>): Promise<void> {
    event.stopPropagation();
    if (this.busy) return;
    const write = this.shadowRoot!.querySelector("dashboard-booking-form")!.writeCompletion();
    this.busy = true;
    this.errorKey = null;
    this.tableRefusal = null;
    this.formRefusal = null;
    try {
      await this.api.createBooking(event.detail);
      if (write.succeeded()) this.formOpen = false;
      await this.#reload();
    } catch (error) {
      if (write.isCurrent()) this.#showSaveRefusal(error);
    } finally {
      this.busy = false;
    }
  }

  async #onUpdate(event: CustomEvent<UpdateBookingDetail>): Promise<void> {
    event.stopPropagation();
    if (this.busy) return;
    const write = this.shadowRoot!.querySelector("dashboard-booking-form")!.writeCompletion();
    this.busy = true;
    this.errorKey = null;
    this.tableRefusal = null;
    this.formRefusal = null;
    try {
      await this.api.updateBooking(event.detail.id, event.detail.patch);
      if (write.succeeded()) this.#closeForm();
      await this.#reload();
    } catch (error) {
      if (write.isCurrent()) this.#showSaveRefusal(error);
      this.#rereadIfBookingChanged(error);
    } finally {
      this.busy = false;
    }
  }

  /** With no table assigned and none to offer, seating could only fail with
   * `booking.table_required`, so that is shown at once rather than after a round trip. */
  #onSeatClick(b: Booking): void {
    this.#listRefusal.clear();
    if (b.tableId !== null) {
      void this.#seat(b.id);
      return;
    }
    if (this.tables.length === 0) {
      this.seatingId = null;
      this.errorKey = "booking.table_required";
      return;
    }
    this.errorKey = null;
    this.seatingId = b.id;
    this.seatTableId = this.tables[0]!.id;
  }

  /** An open picker never confirms a table the list no longer offers. */
  #keepSeatTableOffered(): void {
    if (this.seatingId === null) return;
    if (this.tables.some((table) => table.id === this.seatTableId)) return;
    const [first] = this.tables;
    if (first === undefined) {
      this.seatingId = null;
      this.errorKey = "booking.table_required";
    } else this.seatTableId = first.id;
  }

  #onSeatConfirm(id: string): void {
    void this.#seat(id, this.seatTableId);
  }

  async #seat(id: string, tableId?: string): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.errorKey = null;
    try {
      await (tableId === undefined
        ? this.api.seatBooking(id)
        : this.api.seatBooking(id, { tableId }));
      this.seatingId = null;
      await this.#reload();
    } catch (error) {
      this.errorKey = codeOf(error);
      this.#rereadIfBookingChanged(error);
    } finally {
      this.busy = false;
    }
  }

  async #lifecycle(op: (id: string) => Promise<void>, id: string): Promise<void> {
    this.#listRefusal.clear();
    if (this.busy) return;
    this.busy = true;
    this.errorKey = null;
    try {
      await op(id);
      await this.#reload();
    } catch (error) {
      this.errorKey = codeOf(error);
      this.#rereadIfBookingChanged(error);
    } finally {
      this.busy = false;
    }
  }

  #close(b: Booking, action: CloseAction): void {
    if (!asksBeforeClosing(b)) {
      void this.#lifecycle((id) => closeBooking(this.api, action, id), b.id);
      return;
    }
    this.#listRefusal.clear();
    this.errorKey = null;
    this.closing = { booking: b, action };
  }

  #openPayment(b: Booking): void {
    this.#listRefusal.clear();
    this.errorKey = null;
    this.paymentRefusal = null;
    this.paymentBooking = b;
    this.paymentOpen = true;
  }

  async #onRecordPayment(event: CustomEvent<RecordBookingPaymentDetail>): Promise<void> {
    event.stopPropagation();
    if (this.busy) return;
    const write = this.shadowRoot!.querySelector(
      "dashboard-booking-payment-dialog",
    )!.writeCompletion();
    this.busy = true;
    this.errorKey = null;
    this.paymentRefusal = null;
    try {
      await this.api.recordBookingPayment(event.detail.bookingId, event.detail.body);
      if (write.succeeded()) this.paymentOpen = false;
      await this.#reload();
    } catch (error) {
      if (write.isCurrent()) this.paymentRefusal = refusalOf(error);
      this.#rereadIfBookingChanged(error);
    } finally {
      this.busy = false;
    }
  }

  #openEmail(bookingId: string, payment: BookingPayment): void {
    this.#listRefusal.clear();
    if (this.emailing !== null) return;
    this.#emailOpening += 1;
    this.emailRefusal = undefined;
    this.emailing = { bookingId, payment };
  }

  #closeEmail(): void {
    if (this.emailing === null) return;
    this.#emailOpening += 1;
    this.emailing = null;
    this.emailBusy = false;
    this.shadowRoot!.querySelector("wt-invoice-email-dialog")?.dismiss();
  }

  readonly #sendEmail = async (recipient: string): Promise<void> => {
    const target = this.emailing;
    if (target === null || this.emailBusy) return;
    const opening = this.#emailOpening;
    this.emailBusy = true;
    this.emailRefusal = undefined;
    try {
      await this.api.emailBookingPayment(
        target.bookingId,
        target.payment.saleId,
        recipient,
        crypto.randomUUID(),
      );
      if (opening === this.#emailOpening) this.#closeEmail();
    } catch (error) {
      if (opening !== this.#emailOpening) return;
      this.emailBusy = false;
      const refused = refusalOf(error);
      this.emailRefusal =
        refused.code === "management.request_invalid" && refused.params?.field === "recipient"
          ? { recipient: true }
          : {
              message:
                refused.code === "invoice_delivery.active" && target.payment.kind === "ticket"
                  ? t("payment.receipt_delivery_active")
                  : codeMessage(refused.code),
              clearOnEdit: true,
            };
    }
  };

  #ordered(): Booking[] {
    return [...this.bookings].sort((a, b) => a.bookingTime.localeCompare(b.bookingTime));
  }

  /** Offers only the moves the server accepts from `b.status`. */
  #renderControls(b: Booking): TemplateResult | typeof nothing {
    if (b.status === "booked") {
      return html`<div class="controls">
        <wt-button
          size="sm"
          variant="primary"
          data-test=${`seat-${b.id}`}
          @click=${() => this.#onSeatClick(b)}
          >${t("booking.seat")}</wt-button
        >
        <wt-button
          size="sm"
          variant="secondary"
          data-test=${`record-payment-${b.id}`}
          @click=${() => this.#openPayment(b)}
          >${t("payment.record")}…</wt-button
        >
        <wt-button
          size="sm"
          variant="secondary"
          data-test=${`no-show-${b.id}`}
          @click=${() => this.#close(b, "no_show")}
          >${t("booking.no_show")}</wt-button
        >
        <wt-button
          size="sm"
          variant="danger"
          data-test=${`cancel-${b.id}`}
          @click=${() => this.#close(b, "cancel")}
          >${t("booking.cancel")}</wt-button
        >
        <wt-button
          size="sm"
          variant="ghost"
          data-test=${`edit-${b.id}`}
          href=${bookingHref(b.bookingDate, b.id)}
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
    if (b.status === "seated") {
      return html`<div class="controls">
        <wt-button
          size="sm"
          variant="primary"
          data-test=${`complete-${b.id}`}
          @click=${() => void this.#lifecycle((id) => this.api.completeBooking(id), b.id)}
          >${t("booking.complete")}</wt-button
        >
      </div>`;
    }
    return nothing;
  }

  #phoneActions(b: Booking): TemplateResult | typeof nothing {
    if (b.status !== "booked" && b.status !== "seated" && b.payments.length === 0) return nothing;
    return html`<wt-row-actions label=${`${t("booking.actions")}: ${b.contactName}`}>
      ${
        b.status === "booked"
          ? html`<wt-button
                icon="menu-clock-in"
                data-test=${`seat-${b.id}`}
                @click=${() => this.#onSeatClick(b)}
                >${t("booking.seat")}${b.tableId === null && this.tables.length > 0 ? "…" : ""}</wt-button
              >
              <wt-button icon="menu-cash" @click=${() => this.#openPayment(b)}
                >${t("payment.record")}…</wt-button
              >
              <wt-button icon="menu-no-show" @click=${() => this.#close(b, "no_show")}
                >${t("booking.no_show")}</wt-button
              >
              ${itemEditLink({
                test: `phone-edit-${b.id}`,
                href: bookingHref(b.bookingDate, b.id),
                disabled: false,
                content: `${t("action.edit")}…`,
                open: (link) => {
                  const menu = link.closest("wt-row-actions")!;
                  menu.hide();
                  void this.#onEdit(b.id);
                },
              })}`
          : b.status === "seated"
            ? html`<wt-button
                icon="menu-finish"
                @click=${() => void this.#lifecycle((id) => this.api.completeBooking(id), b.id)}
                >${t("booking.complete")}</wt-button
              >`
            : nothing
      }
      ${b.payments.map(
        (payment) =>
          html`<wt-button icon="menu-resend" @click=${() => this.#openEmail(b.id, payment)}
            >${emailHeading(payment)}…</wt-button
          >`,
      )}
      ${
        b.status === "booked"
          ? rowActionTail(true, [
              html`<wt-button
                icon="menu-cancel"
                variant="danger"
                @click=${() => this.#close(b, "cancel")}
                >${t("booking.cancel")}</wt-button
              >`,
            ])
          : nothing
      }
    </wt-row-actions>`;
  }

  #phoneList(bookings: Booking[]): TemplateResult {
    const columns: DataTableColumn<Booking>[] = [
      { key: "name", label: t("booking.contact_name"), cell: (b) => b.contactName },
      {
        key: "actions",
        label: t("booking.actions"),
        pinned: "end",
        cell: (b) => this.#phoneActions(b),
      },
    ];
    const phoneRow: PhoneRowSummary<Booking> = (b) => ({
      title: b.contactName,
      end: bookingStatusName(b.status),
      detail: html`${phoneRowJoined(
        [
          b.bookingTime.slice(0, 5),
          b.partySize === 1
            ? t("booking.one_guest")
            : t("booking.guests").replace("{count}", String(b.partySize)),
          b.tableName ?? "",
        ],
        " · ",
      )}${b.payments.map(
        (payment) =>
          html`<span part="booking-payment-line"
              >${paymentLine(payment, this.invoicePreviewHref)}</span
            >${paymentStateLine(payment, "phone")}`,
      )}`,
    });
    return html`<wt-data-table
      class="phone-row-table"
      aria-label=${t("booking.title")}
      .rows=${bookings}
      .columns=${columns}
      .phoneRow=${phoneRow}
      .rowKey=${(b: Booking) => b.id}
      .rowHref=${(b: Booking) => bookingHref(b.bookingDate, b.id)}
      .rowClick=${(b: Booking) => void this.#onEdit(b.id)}
      .rowClickLabel=${(b: Booking) => `${t("action.edit")}: ${b.contactName}`}
      .rowActivation=${(b: Booking) => (b.status === "booked" ? "click" : "none")}
    ></wt-data-table>`;
  }

  #renderRow(b: Booking): TemplateResult {
    const table = b.tableName ?? "";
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
        this.seatingId === b.id
          ? html`<div class="seat-prompt">
              ${this.#seatPicker(b.id)}${this.#seatButton(b.id, false)}
            </div>`
          : nothing
      }
      ${this.#renderPayments(b)}
    </wt-card>`;
  }

  #seatPicker(id: string): TemplateResult {
    return html`<wt-combobox
      name="seat-table"
      data-test=${`seat-table-${id}`}
      label=${t("booking.table")}
      search="auto"
      searchPlaceholder=${t("booking.combobox_search")}
      noResultsLabel=${t("booking.combobox_no_results")}
      .options=${this.tables.map((table) => ({ value: table.id, label: table.label }))}
      .value=${this.seatTableId}
      @wt-change=${(e: CustomEvent<{ value: string }>) => {
        e.stopPropagation();
        this.seatTableId = e.detail.value;
      }}
    ></wt-combobox>`;
  }

  #seatButton(id: string, phone: boolean): TemplateResult {
    return html`<wt-button
      size=${phone ? nothing : "sm"}
      variant="primary"
      ?disabled=${this.busy}
      data-test=${`confirm-seat-${id}`}
      @click=${() => this.#onSeatConfirm(id)}
      >${t(phone ? "booking.seat" : "booking.confirm_seat")}</wt-button
    >`;
  }

  #phoneSeatDialog(booking: Booking): TemplateResult {
    return html`<wt-modal
      size="compact"
      heading=${t("booking.seat_name").replace("{name}", () => booking.contactName)}
      open
      .dismissible=${!this.busy}
      @wt-close=${() => {
        this.seatingId = null;
        this.errorKey = null;
      }}
    >
      ${this.#seatPicker(booking.id)}
      <wt-form-actions slot="footer" .error=${this.errorKey ? codeMessage(this.errorKey) : ""}>
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.busy}
          @click=${(event: Event) => {
            const button = event.currentTarget as HTMLElement;
            void button.closest("wt-modal")!.requestClose("cancel");
          }}
          >${t("action.cancel")}</wt-button
        >
        ${this.#seatButton(booking.id, true)}
      </wt-form-actions>
    </wt-modal>`;
  }

  #renderPayments(b: Booking): TemplateResult | typeof nothing {
    if (b.payments.length === 0) return nothing;
    return html`<div class="payments">
      ${b.payments.map(
        (payment) =>
          html`<div class="payment">
            <span class="payment-text">
              <span class="payment-line" data-test="payment-line"
                >${paymentLine(payment, this.invoicePreviewHref)}</span
              >${paymentStateLine(payment, "panel")}
            </span>
            <wt-button
              size="sm"
              variant="secondary"
              data-test=${`email-payment-${payment.saleId}`}
              @click=${() => this.#openEmail(b.id, payment)}
              >${t("payment.email")}</wt-button
            >
          </div>`,
      )}
    </div>`;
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
      ? ordered.find((b) => b.id === this.seatingId)
      : undefined;
    const refusal =
      linkRefusal ?? (!phoneSeating && this.errorKey ? codeMessage(this.errorKey) : null);
    return html`
      ${phoneRowLayoutProbe}
      <div class="header">
        <h1 class="title" tabindex="-1">${t("booking.title")}</h1>
        <wt-button variant="primary" data-test="add-booking" @click=${() => this.#openForm()}
          >${t("booking.add")}</wt-button
        >
      </div>

      <wt-input
        class="picker"
        type="date"
        data-test="booking-date-picker"
        label=${t("booking.date")}
        .value=${this.date}
        @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onDateChange(e)}
      ></wt-input>

      ${keptRead(
        this.#readPanel(),
        html`${
            refusal
              ? this.#listRefusal.render(refusal, t("action.close"))
              : this.closeNotice &&
                html`<div class="close-notice">
                  ${this.#listRefusal.render(notSentText(this.closeNotice), t("action.close"))}
                </div>`
          }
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
      ${phoneSeating ? this.#phoneSeatDialog(phoneSeating) : nothing}

      <dashboard-booking-form
        .open=${this.formOpen}
        .booking=${this.editingBooking}
        .tables=${this.tables}
        .defaultDate=${this.date}
        .busy=${this.busy}
        .tableRefusal=${this.tableRefusal}
        .error=${this.formRefusal === null ? "" : codeMessage(this.formRefusal)}
        @create-booking=${(e: CustomEvent<BookingInput>) => void this.#onCreate(e)}
        @update-booking=${(e: CustomEvent<UpdateBookingDetail>) => void this.#onUpdate(e)}
        @wt-close=${() => this.#closeForm()}
      ></dashboard-booking-form>

      <dashboard-booking-payment-dialog
        .open=${this.paymentOpen}
        .booking=${this.paymentBooking}
        .busy=${this.busy}
        .refusal=${this.paymentRefusal}
        .lookupAddress=${this.lookupAddress}
        @record-booking-payment=${(e: CustomEvent<RecordBookingPaymentDetail>) =>
          void this.#onRecordPayment(e)}
        @wt-close=${() => (this.paymentOpen = false)}
      ></dashboard-booking-payment-dialog>

      <dashboard-booking-payment-actions
        .api=${this.api}
        .closing=${this.closing}
        .date=${this.date}
        .bookings=${this.bookings}
        .permissionContinuation=${this.permissionContinuation}
        @booking-closed=${(e: CustomEvent<BookingClosedDetail>) => {
          this.closing = null;
          this.closeNotice = e.detail.date === this.date ? e.detail.notice : null;
          void this.#reload();
        }}
        @booking-close-refused=${(e: CustomEvent) => this.#rereadIfBookingChanged(e.detail)}
        @booking-close-dropped=${(e: CustomEvent<string>) => (this.errorKey = e.detail)}
        @wt-close=${() => (this.closing = null)}
      ></dashboard-booking-payment-actions>

      <wt-invoice-email-dialog
        .open=${live(this.emailing !== null)}
        .busy=${this.emailBusy}
        .labels=${{
          heading: this.emailing === null ? "" : emailHeading(this.emailing.payment),
          address: t("payment.email_address"),
          invalid: t("payment.email_invalid"),
          fixFields: "",
          send: t("payment.email_send"),
          cancel: t("action.cancel"),
        }}
        .refusal=${this.emailRefusal}
        .send=${this.#sendEmail}
        @wt-invoice-email-cancel=${(event: Event) => {
          event.stopPropagation();
          this.#closeEmail();
        }}
      ></wt-invoice-email-dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-bookings-screen": BookingsScreen;
  }
}
