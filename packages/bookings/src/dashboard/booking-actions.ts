import { TickingClock } from "@waitron/ui/src/ticking-clock.js";
import { codeMessage, codeOf, type DashboardModuleContext } from "@waitron/dashboard-kit";
import { encodePathSegment, itemEditLink, rowActionTail } from "@waitron/ui";
import { deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { html, nothing, type LitElement, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-invoice-email-dialog.js";
import type { EmailDialogRefusal } from "@waitron/ui/src/components/wt-invoice-email-dialog.js";
import type { WtInvoiceRecipientFields } from "@waitron/ui/src/components/wt-invoice-recipient-fields.js";
import { t, tf } from "./strings.js";
import { bookingHref } from "./bookings-address.js";
import "./booking-form.js";
import "./booking-payment-dialog.js";
import { emailHeading, paymentMenuItems, type PaymentHandlers } from "./booking-payment-row.js";
import {
  asksBeforeClosing,
  closeBooking,
  type CloseAction,
  notSentText,
  type BookingClosedDetail,
  type NotSent,
  type BookingDroppedDetail,
  type ClosingBooking,
} from "./booking-payment-actions.js";
import type { PaymentRefusal, RecordBookingPaymentDetail } from "./booking-payment-dialog.js";
import type { TableRefusal, UpdateBookingDetail } from "./booking-form.js";
import type {
  Booking,
  BookingInput,
  BookingApi,
  BookingPayment,
  DashboardTable,
} from "./client.js";

function hasAssignedTable(b: Booking): boolean {
  return b.tables.some((table) => table.id !== null);
}

export function onBookingDay({ seatDay }: Booking): boolean {
  const now = Date.now();
  return !seatDay || (Date.parse(seatDay.startAt) <= now && now < Date.parse(seatDay.endAt));
}

export function canComplete(b: Booking): boolean {
  return b.status === "seated" && !b.payments.some((payment) => payment.usedOn?.countsOnOpenBill);
}

/** What a page showing bookings gives their actions, and is told by them. */
export interface BookingActionsPage {
  api: () => BookingApi;
  /** The bookings as the page last read them, which an open question compares with. */
  bookings: () => readonly Booking[];
  /** The tables Seat and the booking window offer, in number order. */
  tables: () => DashboardTable[];
  /** The day the page shows, which a new booking starts on; empty when it shows no one day. */
  day: () => string;
  lookupAddress: () => WtInvoiceRecipientFields["lookupAddress"];
  permissionContinuation: () => DashboardModuleContext["permissionContinuation"];
  /** A booking changed, here or, as a refusal showed, elsewhere: the page reads again. */
  changed: () => Promise<void>;
  /** Edit was pressed: the page writes its address, then calls `openForm`. */
  edit: (booking: Booking) => void;
  /** The window of the booking `id` closed: the page puts its address back. */
  formClosed: (id: string) => void;
  /** An action started: the page takes away a refusal of its own. */
  clearRefusal: () => void;
  /** The control a window hands focus back to has gone. */
  focusLost: () => void;
}

function refusalOf(error: unknown): PaymentRefusal {
  const params = (error as { params?: unknown } | null)?.params;
  return typeof params === "object" && params !== null
    ? { code: codeOf(error), params: params as Record<string, unknown> }
    : { code: codeOf(error) };
}

/** Setting the field redraws its host, as Lit's `@state` does for an element's own. */
function redrawsHost(target: { readonly host: LitElement }, name: string): void {
  const values = new WeakMap<object, unknown>();
  Object.defineProperty(target, name, {
    get(this: object) {
      return values.get(this);
    },
    set(this: { readonly host: LitElement }, value: unknown) {
      if (Object.is(values.get(this), value)) return;
      values.set(this, value);
      this.host.requestUpdate();
    },
  });
}

/** A booking's ⋮ and everything it opens, for any page that lists bookings. The page draws `menu`
 * on each booking, `seatDialog` for the one `seatingId` names, and `windows` once. */
export class BookingActions {
  @redrawsHost formOpen = false;
  /** Null for a create. */
  @redrawsHost private editingBooking: Booking | null = null;
  @redrawsHost seatingId: string | null = null;
  @redrawsHost private seatTableId = "";
  /** The department that had no free table when a booking of it was last asked about, else null. It
   * outlives the booking, which can leave the list while the message is up. */
  noTableIn: string | null | undefined = null;
  #refusedTable?: string;
  @redrawsHost errorKey: string | null = null;
  @redrawsHost private closeNotice: NotSent | null = null;
  /** A save's refusal naming the table, which the form shows under its Table field. */
  @redrawsHost private tableRefusal: TableRefusal | null = null;
  @redrawsHost private formRefusal: string | null = null;
  @redrawsHost private paymentBooking: Booking | null = null;
  @redrawsHost private closing: ClosingBooking | null = null;
  @redrawsHost private paymentOpen = false;
  @redrawsHost private paymentRefusal: PaymentRefusal | null = null;
  @redrawsHost private emailing: { bookingId: string; payment: BookingPayment } | null = null;
  @redrawsHost private emailBusy = false;
  @redrawsHost private emailRefusal?: EmailDialogRefusal;
  #emailOpening = 0;
  // Single-flight, so a double-fired event makes at most one call.
  @redrawsHost private busy = false;

  constructor(
    readonly host: LitElement,
    private readonly page: BookingActionsPage,
  ) {
    const boundary = new TickingClock(host, undefined, undefined, { startOnConnect: false });
    host.addController({
      hostUpdated: () => {
        boundary.stop();
        const now = Date.now();
        let next = Infinity;
        for (const { status, seatDay } of page.bookings()) {
          if (status !== "booked" || !seatDay) continue;
          for (const at of [Date.parse(seatDay.startAt), Date.parse(seatDay.endAt)]) {
            if (at > now) next = Math.min(next, at);
          }
        }
        if (next === Infinity) return;
        boundary.schedule(
          () => {
            const seating = page.bookings().find((b) => b.id === this.seatingId);
            if (seating && !onBookingDay(seating)) this.seatingId = null;
            host.requestUpdate();
          },
          Math.min(next - now, 86_400_000),
        );
      },
    });
  }

  private get api(): BookingApi {
    return this.page.api();
  }

  private get tables(): DashboardTable[] {
    return this.page.tables();
  }

  /** What the page says of the last action, or null. `seating` while `seatDialog` says it. */
  refusal(seating: boolean): string | null {
    if (!seating && this.errorKey && this.#refusedTable) {
      const table = this.#refusedTable;
      if (this.errorKey === "tab.already_open") return tf("floor.back_group_occupied", { table });
      if (this.errorKey === "table.needs_clearing")
        return tf("floor.back_group_needs_clearing", { table });
      if (this.errorKey === "table.needs_moving") return tf("floor.needs_moving_first", { table });
      return `${table}: ${codeMessage(this.errorKey)}`;
    }
    return (
      (!seating && this.errorKey ? codeMessage(this.errorKey) : null) ??
      (this.closeNotice && notSentText(this.closeNotice))
    );
  }

  /** Takes away what `refusal` says. */
  clearRefusal(): void {
    this.noTableIn = null;
    this.#refusedTable = undefined;
    this.errorKey = null;
    this.closeNotice = null;
  }

  #startAction(): void {
    this.clearRefusal();
    this.page.clearRefusal();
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
    } else
      this.formRefusal =
        code === "booking.invalid" && params?.field === "bookingTime" ? "bookingTime" : code;
  }

  #rereadIfBookingChanged(error: unknown): void {
    const code = codeOf(error);
    if (code === "booking.invalid_transition" || code === "booking.payments_changed")
      void this.page.changed();
  }

  /** The row's button a dialog hands focus back to is gone once the list read after it no longer
   * offers that action. */
  async #headingIfFocusLost(read: Promise<void>): Promise<void> {
    await read;
    await this.host.updateComplete;
    if (deepActiveElement() === document.body) this.page.focusLost();
  }

  openForm(booking: Booking | null = null): void {
    this.#startAction();
    this.tableRefusal = null;
    this.formRefusal = null;
    this.editingBooking = booking;
    this.formOpen = true;
  }

  #closeForm(): void {
    this.formOpen = false;
    const id = this.editingBooking?.id;
    if (id !== undefined) this.page.formClosed(id);
  }

  async #onCreate(event: CustomEvent<BookingInput>): Promise<void> {
    event.stopPropagation();
    if (this.busy) return;
    const write = this.host.shadowRoot!.querySelector("dashboard-booking-form")!.writeCompletion();
    this.busy = true;
    this.errorKey = null;
    this.tableRefusal = null;
    this.formRefusal = null;
    try {
      await this.api.createBooking(event.detail);
      if (write.succeeded()) this.formOpen = false;
      await this.page.changed();
    } catch (error) {
      if (write.isCurrent()) this.#showSaveRefusal(error);
    } finally {
      this.busy = false;
    }
  }

  async #onUpdate(event: CustomEvent<UpdateBookingDetail>): Promise<void> {
    event.stopPropagation();
    if (this.busy) return;
    const write = this.host.shadowRoot!.querySelector("dashboard-booking-form")!.writeCompletion();
    this.busy = true;
    this.errorKey = null;
    this.tableRefusal = null;
    this.formRefusal = null;
    try {
      await this.api.updateBooking(event.detail.id, event.detail.patch);
      if (write.succeeded()) this.#closeForm();
      await this.page.changed();
    } catch (error) {
      if (write.isCurrent()) this.#showSaveRefusal(error);
      this.#rereadIfBookingChanged(error);
    } finally {
      this.busy = false;
    }
  }

  /** With no table assigned and none free in the booking's department, seating could only fail, so
   * `booking.table_required` is shown at once rather than after a round trip. */
  seat(b: Booking): void {
    if (!onBookingDay(b)) return;
    this.#startAction();
    if (hasAssignedTable(b)) {
      void this.#seat(b.id);
      return;
    }
    const first = this.#firstFree(b.departmentId);
    if (first === undefined) {
      this.seatingId = null;
      this.noTableIn = b.departmentId;
      this.errorKey = "booking.table_required";
      return;
    }
    this.seatingId = b.id;
    this.seatTableId = first.id;
  }

  seatLabel(b: Booking): string {
    return `${t("booking.seat")}${!hasAssignedTable(b) && this.#firstFree(b.departmentId) ? "…" : ""}`;
  }

  #seatTables(departmentId: string | undefined): DashboardTable[] {
    return this.tables.filter((table) => table.department?.id === departmentId);
  }

  #firstFree(departmentId: string | undefined): DashboardTable | undefined {
    return this.#seatTables(departmentId).find((table) => !table.inUse);
  }

  /** For the page to call when it has read its tables: "no table" goes once the booking's own
   * department has one free, and an open picker never confirms a table no longer offered. A chosen
   * table where a party has since sat down stays, for the box to refuse. */
  tablesRead(): void {
    if (this.noTableIn !== null && this.#firstFree(this.noTableIn)) {
      this.noTableIn = null;
      // Another action's refusal may have replaced it.
      if (this.errorKey === "booking.table_required") this.errorKey = null;
    }
    const seating = this.page.bookings().find(({ id }) => id === this.seatingId);
    if (seating === undefined) {
      this.seatingId = null;
      return;
    }
    const { departmentId } = seating;
    if (this.#seatTables(departmentId).some((table) => table.id === this.seatTableId)) return;
    const first = this.#firstFree(departmentId);
    if (first === undefined) {
      this.noTableIn = departmentId;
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
      await this.page.changed();
    } catch (error) {
      // The box's own refusal can carry the same code, and a freed table does not answer it.
      this.noTableIn = null;
      const { code, params } = refusalOf(error);
      this.errorKey = code;
      if (params?.tableId !== undefined)
        this.#refusedTable = this.page
          .bookings()
          .find((b) => b.id === id)
          ?.tables.find((table) => table.id !== null && table.id === params?.tableId)?.name;
      this.#rereadIfBookingChanged(error);
    } finally {
      this.busy = false;
    }
  }

  async #lifecycle(op: (id: string) => Promise<void>, id: string): Promise<void> {
    this.#startAction();
    if (this.busy) return;
    this.busy = true;
    try {
      await op(id);
      await this.#headingIfFocusLost(this.page.changed());
    } catch (error) {
      this.errorKey = codeOf(error);
      this.#rereadIfBookingChanged(error);
    } finally {
      this.busy = false;
    }
  }

  complete(b: Booking): void {
    void this.#lifecycle((id) => this.api.completeBooking(id), b.id);
  }

  close(b: Booking, action: CloseAction): void {
    if (!asksBeforeClosing(b)) {
      void this.#lifecycle((id) => closeBooking(this.api, action, id), b.id);
      return;
    }
    this.#startAction();
    this.closing = { booking: b, action };
  }

  openPayment(b: Booking): void {
    this.#startAction();
    this.paymentRefusal = null;
    this.paymentBooking = b;
    this.paymentOpen = true;
  }

  async #onRecordPayment(event: CustomEvent<RecordBookingPaymentDetail>): Promise<void> {
    event.stopPropagation();
    if (this.busy) return;
    const write = this.host
      .shadowRoot!.querySelector("dashboard-booking-payment-dialog")!
      .writeCompletion();
    this.busy = true;
    this.errorKey = null;
    this.paymentRefusal = null;
    try {
      await this.api.recordBookingPayment(event.detail.bookingId, event.detail.body);
      if (write.succeeded()) this.paymentOpen = false;
      await this.page.changed();
    } catch (error) {
      if (write.isCurrent()) this.paymentRefusal = refusalOf(error);
      this.#rereadIfBookingChanged(error);
    } finally {
      this.busy = false;
    }
  }

  #openEmail(bookingId: string, payment: BookingPayment): void {
    this.#startAction();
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
    this.host.shadowRoot!.querySelector("wt-invoice-email-dialog")?.dismiss();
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
      const department = refused.params?.receiptDepartmentId;
      if (refused.code === "invoice_delivery.email_unavailable" && department !== undefined) {
        const account = this.page.permissionContinuation()?.snapshot();
        const editor = account?.permissions.includes("venue.configure");
        const message = t("payment.contact_missing");
        if (typeof department === "string" && editor) {
          const href = `/venue-operations/department/${encodePathSegment(department)}/view/receipt`;
          this.emailRefusal = { message, link: { href, label: t("payment.receipt_settings") } };
        } else this.emailRefusal = { message };
        return;
      }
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

  /** The booking's ⋮, or nothing when it has no action left. */
  menu(
    b: Booking,
    layout: "wide" | "phone" | "customer" = "customer",
    opener?: TemplateResult,
  ): TemplateResult | typeof nothing {
    const wide = layout === "wide";
    if (b.status !== "booked" && (wide || !canComplete(b)) && b.payments.length === 0)
      return opener ?? nothing;
    const payments = paymentMenuItems(b, this.#paymentHandlers(b));
    return html`<wt-row-actions label=${`${t("booking.actions")}: ${b.contactName}`}>
      ${opener}
      ${
        b.status === "booked"
          ? html`${
                !wide && onBookingDay(b)
                  ? html`<wt-button
                      icon="menu-clock-in"
                      data-test=${`seat-${b.id}`}
                      @click=${() => this.seat(b)}
                      >${this.seatLabel(b)}</wt-button
                    > `
                  : nothing
              }
              <wt-button
                icon="menu-cash"
                data-test=${`record-payment-${b.id}`}
                @click=${() => this.openPayment(b)}
                >${t("payment.record")}…</wt-button
              >
              <wt-button
                icon="menu-no-show"
                data-test=${`no-show-${b.id}`}
                @click=${() => this.close(b, "no_show")}
                >${t("booking.no_show")}</wt-button
              >
              ${itemEditLink({
                test: `${wide ? "" : "phone-"}edit-${b.id}`,
                href: bookingHref(b.businessDay ?? b.bookingDate, b.id),
                disabled: false,
                content: `${t("action.edit")}…`,
                open: (link) => {
                  const menu = link.closest("wt-row-actions")!;
                  menu.hide();
                  this.page.edit(b);
                },
              })}`
          : !wide && canComplete(b)
            ? html`<wt-button icon="menu-finish" @click=${() => this.complete(b)}
                >${t("booking.complete")}</wt-button
              >`
            : nothing
      }
      ${payments}
      ${
        b.status === "booked"
          ? rowActionTail(true, [
              html`<wt-button
                icon="menu-cancel"
                data-test=${`cancel-${b.id}`}
                variant="danger"
                @click=${() => this.close(b, "cancel")}
                >${t("booking.cancel_booking")}</wt-button
              >`,
            ])
          : nothing
      }
    </wt-row-actions>`;
  }

  seatPicker({ id, departmentId }: Booking): TemplateResult {
    return html`<wt-combobox
      name="seat-table"
      data-test=${`seat-table-${id}`}
      label=${t("booking.table")}
      search="auto"
      searchPlaceholder=${t("booking.combobox_search")}
      noResultsLabel=${t("booking.combobox_no_results")}
      .options=${this.#seatTables(departmentId).map((table) => ({
        value: table.id,
        label: table.label,
        ...(table.inUse && { description: t("booking.table_in_use"), disabled: true }),
      }))}
      .value=${this.seatTableId}
      @wt-change=${(e: CustomEvent<{ value: string }>) => {
        e.stopPropagation();
        this.seatTableId = e.detail.value;
      }}
    ></wt-combobox>`;
  }

  seatButton(id: string, phone: boolean): TemplateResult {
    return html`<wt-button
      size=${phone ? nothing : "sm"}
      variant="primary"
      ?disabled=${this.busy}
      data-test=${`confirm-seat-${id}`}
      @click=${() => this.#onSeatConfirm(id)}
      >${t(phone ? "booking.seat" : "booking.confirm_seat")}</wt-button
    >`;
  }

  seatDialog(booking: Booking): TemplateResult {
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
      ${this.seatPicker(booking)}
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
        ${this.seatButton(booking.id, true)}
      </wt-form-actions>
    </wt-modal>`;
  }

  #paymentHandlers(b: Booking): PaymentHandlers {
    return {
      email: (payment) => this.#openEmail(b.id, payment),
      refund: (payment) => {
        this.#startAction();
        this.closing = { booking: b, action: "refund", payment };
      },
    };
  }

  /** The windows the actions open, drawn once in the page. */
  windows(): TemplateResult {
    return html`
      <dashboard-booking-form
        .open=${this.formOpen}
        .booking=${this.editingBooking}
        .tables=${this.tables}
        .dayBookings=${this.page.day() ? this.page.bookings() : undefined}
        .listBookings=${(date: string) => this.api.listBookings(date, true)}
        .defaultDate=${this.page.day()}
        .busy=${this.busy}
        .tableRefusal=${this.tableRefusal}
        .skippedTime=${this.formRefusal === "bookingTime"}
        .error=${this.formRefusal === null || this.formRefusal === "bookingTime" ? "" : codeMessage(this.formRefusal)}
        @create-booking=${(e: CustomEvent<BookingInput>) => void this.#onCreate(e)}
        @update-booking=${(e: CustomEvent<UpdateBookingDetail>) => void this.#onUpdate(e)}
        @wt-close=${() => this.#closeForm()}
      ></dashboard-booking-form>

      <dashboard-booking-payment-dialog
        .api=${this.api}
        .open=${this.paymentOpen}
        .booking=${this.paymentBooking}
        .busy=${this.busy}
        .refusal=${this.paymentRefusal}
        .lookupAddress=${this.page.lookupAddress()}
        @record-booking-payment=${(e: CustomEvent<RecordBookingPaymentDetail>) =>
          void this.#onRecordPayment(e)}
        @wt-close=${() => (this.paymentOpen = false)}
      ></dashboard-booking-payment-dialog>

      <dashboard-booking-payment-actions
        .api=${this.api}
        .closing=${this.closing}
        .date=${this.page.day()}
        .bookings=${this.page.bookings()}
        .permissionContinuation=${this.page.permissionContinuation()}
        @booking-closed=${(e: CustomEvent<BookingClosedDetail>) => {
          this.closing = null;
          this.closeNotice = e.detail.date === this.page.day() ? e.detail.notice : null;
          void this.#headingIfFocusLost(this.page.changed());
        }}
        @booking-close-refused=${(e: CustomEvent) => this.#rereadIfBookingChanged(e.detail)}
        @booking-close-dropped=${(e: CustomEvent<BookingDroppedDetail>) => {
          this.errorKey = e.detail.code;
          if (e.detail.reread) void this.#headingIfFocusLost(this.page.changed());
        }}
        @wt-close=${() => (this.closing = null)}
      ></dashboard-booking-payment-actions>

      <wt-invoice-email-dialog
        .open=${live(this.emailing !== null)}
        .busy=${this.emailBusy}
        .labels=${{
          heading: this.emailing === null ? "" : emailHeading(this.emailing.payment),
          address: t("payment.email_address"),
          invalid: t("payment.email_invalid"),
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
