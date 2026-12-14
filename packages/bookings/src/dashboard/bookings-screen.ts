import { QUERY_DEPENDENCIES } from "./live-queries.js";
import { subscribeLocale, QueryController } from "@waitron/dashboard-kit";
import { LitElement, type TemplateResult, html, nothing } from "lit";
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
  firstReadNoticeBaseStyles,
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
import { formatAbsoluteDate, formatMoney, isCalendarDate } from "@waitron/shared";
import { t, bookingStatusName } from "./strings.js";
import { codeMessage, codeOf, currentLocale } from "@waitron/dashboard-kit";
import { bookingHref, bookingsPath } from "./bookings-address.js";
import { bookingsScreenStyles } from "./bookings-screen-styles.js";
import { today } from "./date-utils.js";
import "./booking-form.js";
import "./booking-payment-dialog.js";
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

const kindName = (payment: BookingPayment) =>
  t(payment.kind === "full" ? "payment.full_invoice" : "payment.receipt");

function emailHeading(payment: BookingPayment): string {
  const key =
    payment.kind === "full" ? "payment.email_heading_full" : "payment.email_heading_ticket";
  return t(key).replace("{number}", () => payment.invoiceNumber);
}

/** Each number, amount and date is kept whole, so the line breaks only between them. */
function paymentLine(payment: BookingPayment): TemplateResult {
  const locale = currentLocale();
  const parts: Record<string, string> = {
    kind: kindName(payment),
    number: payment.invoiceNumber,
    amount: formatMoney(payment.total, locale),
    date: formatAbsoluteDate(payment.issuedOn, locale),
  };
  const pieces = t("payment.line").split(/(\{\w+\})/);
  return html`${pieces.map((piece) => {
    const name = /^\{(\w+)\}$/.exec(piece)?.[1];
    return name === undefined
      ? piece
      : html`<span class="whole" part="booking-payment-word">${parts[name]}</span>`;
  })}`;
}

type BookingLinkRefusal = "missing" | "unavailable";

@customElement("dashboard-bookings-screen")
export class BookingsScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    phoneRowLayoutStyles,
    emptyReadMessageStyles,
    firstReadNoticeBaseStyles,
    ListRefusalActions.styles,
    bookingsScreenStyles,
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
  readonly #queries = new QueryController(
    this,
    () => this.api.liveData,
    (error) => this.#showReadError(error),
    () => {
      if (this.#readErrorShown) this.#showError(null);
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
  #formOpener: HTMLElement | null = null;
  #editAddress: { id: string; date: string | null; pending: boolean } | null = null;
  #requestedEdit?: { id: string; date: string; opener: HTMLElement };
  #started = false;
  readonly #url = new UrlStateController(this, () => this.#restoreAddress(), bookingsPath);
  readonly #history = new DialogEntryHistory(this.#url, "booking");
  readonly #listRefusal = new ListRefusalActions(this, ".list", () => {
    this.linkRefusal = null;
  });
  /** Null for a create. */
  @state() private editingBooking: Booking | null = null;
  readonly #layout = new PhoneRowLayout(this, (focused) =>
    focused.closest(".list") ? this.renderRoot.querySelector("h1") : null,
  );
  @state() private seatingId: string | null = null;
  @state() private seatTableId = "";
  @state() private errorKey: string | null = null;
  /** A save's refusal naming the table, which the form shows under its Table field. */
  @state() private tableRefusal: TableRefusal | null = null;
  @state() private formRefusal: string | null = null;
  @state() private paymentBooking: Booking | null = null;
  @state() private paymentOpen = false;
  @state() private paymentRefusal: PaymentRefusal | null = null;
  @state() private emailing: { bookingId: string; payment: BookingPayment } | null = null;
  @state() private emailBusy = false;
  @state() private emailRefusal?: EmailDialogRefusal;
  #emailOpening = 0;
  /** Whether `errorKey` is a read's failure, the only message the reads' recovery may clear. */
  #readErrorShown = false;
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

  #showError(code: string | null, fromRead = false): void {
    this.errorKey = code;
    this.#readErrorShown = fromRead;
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

  /** A read's failure never replaces an action's message. */
  #showReadError(error: unknown): void {
    if (this.errorKey === null || this.#readErrorShown) this.#showError(codeOf(error), true);
  }

  /** Bookings load first because `#load()` clears `errorKey`, which would hide a table-load failure. */
  async #init(): Promise<void> {
    await this.#load();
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
    } catch (error) {
      this.#showReadError(error);
    }
  }

  async #load(): Promise<void> {
    this.#showError(null);
    try {
      await this.#observeBookings();
    } catch (error) {
      this.#showReadError(error);
    }
  }

  /** Throws, so the mutation's own catch shows a reload failure. */
  async #reload(): Promise<void> {
    await this.#observeBookings();
  }

  #rereadIfStatusChanged(error: unknown): void {
    if (codeOf(error) === "booking.invalid_transition")
      void this.#reload().catch((e: unknown) => this.#showReadError(e));
  }

  async #observeBookings(): Promise<void> {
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
        if (this.formOpen) this.#endForm();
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
    if (found?.status === "booked") {
      const requested = this.#requestedEdit;
      this.#openForm(
        found,
        requested?.id === address.id && requested.date === address.date ? requested.opener : null,
      );
    } else {
      this.#refuseAddress(found ? "unavailable" : "missing");
    }
  }

  #refuseAddress(reason: BookingLinkRefusal): void {
    this.#editAddress = null;
    this.formOpen = false;
    this.linkRefusal = reason;
    void this.#url.write({ date: null, booking: null }, true);
    this.#focusHeading();
  }

  #openForm(booking: Booking | null = null, opener: HTMLElement | null = null): void {
    this.#listRefusal.clear();
    if (booking || !this.#readErrorShown) this.#showError(null);
    this.tableRefusal = null;
    this.formRefusal = null;
    this.editingBooking = booking;
    this.#formOpener = opener;
    this.formOpen = true;
  }

  #endForm(): void {
    this.formOpen = false;
    if (this.editingBooking && !this.#formOpener?.isConnected) this.#focusHeading();
  }

  #closeForm(): void {
    this.#endForm();
    const id = this.editingBooking?.id;
    if (id && !navigationGuardFor(window)?.hasPendingNavigation) {
      this.#history.close(id, ["date"]);
      this.#restoreAddress();
    }
  }

  async #onEdit(id: string, opener: HTMLElement): Promise<void> {
    const found = this.bookings.find((b) => b.id === id);
    if (found?.status !== "booked") return;
    if (this.#url.read("dashboard") !== "bookings") {
      this.#openForm(found, opener);
      return;
    }
    const date = found.bookingDate;
    const requested = { id, date, opener };
    this.#requestedEdit = requested;
    await this.#history.writeStep(id, { date }, { start: true });
    if (this.#requestedEdit === requested) {
      this.#restoreAddress();
      this.#requestedEdit = undefined;
    }
  }

  async #onCreate(event: CustomEvent<BookingInput>): Promise<void> {
    event.stopPropagation();
    if (this.busy) return;
    const write = this.shadowRoot!.querySelector("dashboard-booking-form")!.writeCompletion();
    this.busy = true;
    if (!this.#readErrorShown) this.#showError(null);
    this.tableRefusal = null;
    this.formRefusal = null;
    let written = false;
    try {
      await this.api.createBooking(event.detail);
      written = true;
      if (write.succeeded()) this.formOpen = false;
      await this.#reload();
    } catch (error) {
      if (written) this.#showReadError(error);
      else if (write.isCurrent()) this.#showSaveRefusal(error);
    } finally {
      this.busy = false;
    }
  }

  async #onUpdate(event: CustomEvent<UpdateBookingDetail>): Promise<void> {
    event.stopPropagation();
    if (this.busy) return;
    const write = this.shadowRoot!.querySelector("dashboard-booking-form")!.writeCompletion();
    this.busy = true;
    this.#showError(null);
    this.tableRefusal = null;
    this.formRefusal = null;
    let written = false;
    try {
      await this.api.updateBooking(event.detail.id, event.detail.patch);
      written = true;
      if (write.succeeded()) this.#closeForm();
      await this.#reload();
    } catch (error) {
      if (written) this.#showReadError(error);
      else {
        if (write.isCurrent()) this.#showSaveRefusal(error);
        this.#rereadIfStatusChanged(error);
      }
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
      this.#showError("booking.table_required");
      return;
    }
    this.#showError(null);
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
      this.#showError("booking.table_required");
    } else this.seatTableId = first.id;
  }

  #onSeatConfirm(id: string): void {
    void this.#seat(id, this.seatTableId);
  }

  async #seat(id: string, tableId?: string): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.#showError(null);
    let written = false;
    try {
      await (tableId === undefined
        ? this.api.seatBooking(id)
        : this.api.seatBooking(id, { tableId }));
      written = true;
      this.seatingId = null;
      await this.#reload();
    } catch (error) {
      if (written) this.#showReadError(error);
      else {
        this.#showError(codeOf(error));
        this.#rereadIfStatusChanged(error);
      }
    } finally {
      this.busy = false;
    }
  }

  async #lifecycle(op: (id: string) => Promise<void>, id: string): Promise<void> {
    this.#listRefusal.clear();
    if (this.busy) return;
    this.busy = true;
    this.#showError(null);
    let written = false;
    try {
      await op(id);
      written = true;
      await this.#reload();
    } catch (error) {
      if (written) this.#showReadError(error);
      else {
        this.#showError(codeOf(error));
        this.#rereadIfStatusChanged(error);
      }
    } finally {
      this.busy = false;
    }
  }

  #openPayment(b: Booking): void {
    this.#listRefusal.clear();
    this.#showError(null);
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
    this.#showError(null);
    this.paymentRefusal = null;
    let written = false;
    try {
      await this.api.recordBookingPayment(event.detail.bookingId, event.detail.body);
      written = true;
      if (write.succeeded()) this.paymentOpen = false;
      await this.#reload();
    } catch (error) {
      if (written) this.#showReadError(error);
      else {
        if (write.isCurrent()) this.paymentRefusal = refusalOf(error);
        this.#rereadIfStatusChanged(error);
      }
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
          : { message: codeMessage(refused.code), clearOnEdit: true };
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
          @click=${() => void this.#lifecycle((id) => this.api.markNoShow(id), b.id)}
          >${t("booking.no_show")}</wt-button
        >
        <wt-button
          size="sm"
          variant="danger"
          data-test=${`cancel-${b.id}`}
          @click=${() => void this.#lifecycle((id) => this.api.cancelBooking(id), b.id)}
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
            void this.#onEdit(b.id, event.currentTarget as HTMLElement);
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

  #tableText(b: Booking): string {
    const label = b.tableName;
    return label ? t("booking.row_table").replace("{label}", () => label) : "";
  }

  #phoneActions(b: Booking): TemplateResult | typeof nothing {
    if (b.status !== "booked" && b.status !== "seated" && b.payments.length === 0) return nothing;
    return html`<wt-row-actions align="end" label=${`${t("booking.actions")}: ${b.contactName}`}>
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
              <wt-button
                icon="menu-no-show"
                @click=${() => void this.#lifecycle((id) => this.api.markNoShow(id), b.id)}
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
                  void this.#onEdit(b.id, menu);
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
                @click=${() => void this.#lifecycle((id) => this.api.cancelBooking(id), b.id)}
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
          this.#tableText(b),
        ],
        " · ",
      )}${b.payments.map((payment) => html`<span part="booking-payment-line">${paymentLine(payment)}</span>`)}`,
    });
    return html`<wt-data-table
      class="phone-row-table"
      aria-label=${t("booking.title")}
      .rows=${bookings}
      .columns=${columns}
      .phoneRow=${phoneRow}
      .rowKey=${(b: Booking) => b.id}
      .rowHref=${(b: Booking) => bookingHref(b.bookingDate, b.id)}
      .rowClick=${(b: Booking, opener: HTMLElement) => void this.#onEdit(b.id, opener)}
      .rowClickLabel=${(b: Booking) => `${t("action.edit")}: ${b.contactName}`}
      .rowActivation=${(b: Booking) => (b.status === "booked" ? "click" : "none")}
    ></wt-data-table>`;
  }

  #renderRow(b: Booking): TemplateResult {
    const table = this.#tableText(b);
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
        this.#showError(null);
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
            <span class="payment-line" data-test="payment-line">${paymentLine(payment)}</span>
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

      ${this.#listRefusal.render(linkRefusal, t("action.close"))}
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
            : this.#stopFirstRead
              ? html`<div class=${this.firstRead === "quiet" ? "" : "first-content-read"}>
                  ${this.firstRead === "quiet" ? nothing : listReadShapes()}
                  ${firstReadNotice(this.firstRead, readStateCopy(currentLocale()))}
                </div>`
              : nothing
        }
      </div>
      ${
        phoneSeating
          ? this.#phoneSeatDialog(phoneSeating)
          : this.errorKey && !this.linkRefusal
            ? html`<p class="error" role="alert">${codeMessage(this.errorKey)}</p>`
            : nothing
      }

      <dashboard-booking-form
        .open=${this.formOpen}
        .booking=${this.editingBooking}
        .opener=${this.#formOpener}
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
