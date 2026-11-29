import { QUERY_DEPENDENCIES } from "./live-queries.js";
import { subscribeLocale, QueryController } from "@waitron/dashboard-kit";
import { LitElement, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { ChangeObserver, baseStyles, pageTitleStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-input.js";
import { t, bookingStatusName } from "./strings.js";
import { codeMessage, codeOf } from "@waitron/dashboard-kit";
import { today } from "./date-utils.js";
import "./booking-form.js";
import {
  tablesInNumberOrder,
  type TableRefusal,
  type UpdateBookingDetail,
} from "./booking-form.js";
import type { Booking, BookingInput, BookingApi, DashboardTable } from "./client.js";

@customElement("dashboard-bookings-screen")
export class BookingsScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    css`
      :host {
        display: block;
      }
      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-3);
        margin-bottom: var(--wt-space-4);
      }
      .title {
        margin: 0;
        color: var(--wt-color-text);
      }
      .picker {
        display: block;
        margin-bottom: var(--wt-space-4);
        max-width: var(--wt-date-field-max-width);
      }
      .list {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-3);
      }
      .row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-3);
        flex-wrap: wrap;
      }
      .details {
        display: flex;
        align-items: baseline;
        gap: var(--wt-space-3);
        min-width: 0;
        flex-wrap: wrap;
      }
      .time {
        font-weight: var(--wt-font-weight-bold);
        color: var(--wt-color-text);
      }
      .name {
        color: var(--wt-color-text);
      }
      .party,
      .table,
      .status {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .controls {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        flex-wrap: wrap;
      }
      .seat-prompt {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        margin-top: var(--wt-space-2);
      }
      .prompt {
        color: var(--wt-color-text);
      }
      .error {
        color: var(--wt-color-danger);
        margin-top: var(--wt-space-3);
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
  readonly #queries = new QueryController(
    this,
    () => this.api.liveData,
    (error) => this.#showReadError(error),
    () => {
      if (this.#readErrorShown) this.#showError(null);
    },
  );

  @state() private bookings: Booking[] = [];
  @state() private tables: DashboardTable[] = [];
  @state() private date = today();
  @state() private formOpen = false;
  /** Null for a create. */
  @state() private editingBooking: Booking | null = null;
  @state() private seatingId: string | null = null;
  @state() private seatTableId = "";
  @state() private errorKey: string | null = null;
  /** A save's refusal naming the table, which the form shows under its Table field. */
  @state() private tableRefusal: TableRefusal | null = null;
  @state() private formRefusal: string | null = null;
  /** Whether `errorKey` is a read's failure, the only message the reads' recovery may clear. */
  #readErrorShown = false;
  // Single-flight, so a double-fired event makes at most one call.
  @state() private busy = false;

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#init();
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
    let initial = true;
    await this.#queries.watch(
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
      },
    );
  }

  #onDateChange(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    this.date = event.detail.value;
    void this.#load();
  }

  #openForm(): void {
    this.#showError(null);
    this.tableRefusal = null;
    this.formRefusal = null;
    this.editingBooking = null;
    this.formOpen = true;
  }

  #onEdit(id: string): void {
    const found = this.bookings.find((b) => b.id === id);
    if (found === undefined) return;
    this.#showError(null);
    this.editingBooking = found;
    this.tableRefusal = null;
    this.formRefusal = null;
    this.formOpen = true;
  }

  async #onCreate(event: CustomEvent<BookingInput>): Promise<void> {
    event.stopPropagation();
    if (this.busy) return;
    const write = this.shadowRoot!.querySelector("dashboard-booking-form")!.writeCompletion();
    this.busy = true;
    this.#showError(null);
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
      if (write.succeeded()) this.formOpen = false;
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
          @click=${() => this.#onEdit(b.id)}
          >${t("action.edit")}</wt-button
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

  #renderTable(b: Booking): TemplateResult | typeof nothing {
    const label = b.tableName;
    if (label === null || label === "") return nothing;
    return html`<span class="table" data-test="row-table"
      >${t("booking.row_table").replace("{label}", () => label)}</span
    >`;
  }

  #renderRow(b: Booking): TemplateResult {
    const arming = this.seatingId === b.id;
    return html`<wt-card data-test="row">
      <div class="row">
        <div class="details">
          <span class="time" data-test="row-time">${b.bookingTime.slice(0, 5)}</span>
          <span class="name" data-test="row-name">${b.contactName}</span>
          <span class="party" data-test="row-party">${b.partySize}</span>
          ${this.#renderTable(b)}
          <span class="status" data-test="row-status">${bookingStatusName(b.status)}</span>
        </div>
        ${this.#renderControls(b)}
      </div>
      ${
        arming
          ? html`<div class="seat-prompt">
              <wt-combobox
                name="seat-table"
                data-test=${`seat-table-${b.id}`}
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
              ></wt-combobox>
              <wt-button
                size="sm"
                variant="primary"
                data-test=${`confirm-seat-${b.id}`}
                @click=${() => this.#onSeatConfirm(b.id)}
                >${t("booking.confirm_seat")}</wt-button
              >
            </div>`
          : nothing
      }
    </wt-card>`;
  }

  override render(): TemplateResult {
    const ordered = this.#ordered();
    return html`
      <div class="header">
        <h1 class="title">${t("booking.title")}</h1>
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

      ${
        ordered.length > 0
          ? html`<div class="list">${ordered.map((b) => this.#renderRow(b))}</div>`
          : html`<p class="prompt" data-test="no-bookings">${t("booking.empty")}</p>`
      }
      ${this.errorKey ? html`<p class="error" role="alert">${codeMessage(this.errorKey)}</p>` : nothing}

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
        @wt-close=${() => (this.formOpen = false)}
      ></dashboard-booking-form>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-bookings-screen": BookingsScreen;
  }
}
