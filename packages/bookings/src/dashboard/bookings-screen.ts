import { answerError, declineDialog } from "./decline-dialog.js";
import { pairingRequestStyles } from "@waitron/ui/src/request-card.js";
import { requestCards, requestList, type RequestCards } from "./request-list.js";
import { ref } from "lit/directives/ref.js";
import { live } from "lit/directives/live.js";
import { serviceRooms } from "./booking-timeline.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import {
  allergyText,
  bookedBy,
  bookingEmailLine,
  bookingName,
  bookingPlaces,
  bookingTimeText,
} from "./booking-row.js";
import { bookingDayGroups } from "./booking-day-groups.js";
import { keepsTables } from "./booking-tables-field.js";
import { QUERY_DEPENDENCIES } from "./live-queries.js";
import { watchRead } from "./watch-read.js";
import {
  subscribeLocale,
  QueryController,
  readFailure,
  type DashboardModuleContext,
} from "@waitron/dashboard-kit";
import { repeat } from "lit/directives/repeat.js";
import { LitElement, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  ChangeObserver,
  DialogEntryHistory,
  UrlStateController,
  baseStyles,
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
import { isCalendarDate } from "@waitron/shared";
import { t, bookingStatusName, guestsText } from "./strings.js";
import { codeOf, codeMessage, currentLocale } from "@waitron/dashboard-kit";
import { bookingHref, bookingsPath } from "./bookings-address.js";
import { TickingClock } from "@waitron/ui/src/ticking-clock.js";
import { paymentLineStyles, waitingForDrawer } from "@waitron/ui/src/booking-payment-line.js";
import { bookingsScreenStyles } from "./bookings-screen-styles.js";
import { today } from "./date-utils.js";
import { BookingActions, canComplete, onBookingDay } from "./booking-actions.js";
import { BookingPause } from "./booking-pause.js";
import { paymentLines } from "./booking-payment-row.js";
import { tablesInNumberOrder } from "./booking-form.js";
import type { Booking, BookingApi, TablesDay, DashboardTable } from "./client.js";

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
    pairingRequestStyles,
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

  @state() private service?: string;
  @state() private byTable = false;
  @state() private roomDay?: TablesDay;
  @state() private bookings: Booking[] = [];
  @state() private bookingsDate?: string;
  @state() private firstRead: FirstReadView = "quiet";
  #stopFirstRead?: () => void;
  @state() private tables: DashboardTable[] = [];
  @state() private date = today();
  @state() private linkRefusal: BookingLinkRefusal | null = null;
  #editAddress: { id: string; date: string | null; pending: boolean } | null = null;
  #beforeAlert: string | null = null;
  #started = false;
  readonly #url = new UrlStateController(this, () => this.#restoreAddress(), bookingsPath);
  readonly #history = new DialogEntryHistory(this.#url, "booking");
  readonly #listRefusal = new ListRefusalActions(this, ".list", () => {
    this.replyError = null;
    this.linkRefusal = null;
    this.#pause.clearRefusal();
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
      this.replyError = null;
      this.linkRefusal = null;
      this.#pause.clearRefusal();
    },
    focusLost: () => this.#focusHeading({ preventScroll: true }),
  });
  readonly #pause: BookingPause = new BookingPause(this, {
    api: () => this.api,
    starting: () => this.#listRefusal.clear(),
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
    void this.#watchRequests();
    await this.#load();
    await this.#watchTables();
  }

  @state() private waiting: RequestCards = [];
  @state() private answering: string | null = null;
  #watchRequests() {
    return watchRead(
      this.#queries,
      "requests",
      () => this.api,
      requestCards,
      (cards) => {
        this.waiting = cards;
      },
    );
  }
  @state() private declining: RequestCards[number]["request"] | null = null;
  @state() private replyError: string | null = null;
  async #answer(
    b: RequestCards[number]["request"],
    action: "accept" | "decline",
    message?: string,
  ) {
    this.#listRefusal.clear();
    this.answering = b.id;
    try {
      await this.api.answerRequest(b, action, message);
      this.declining = null;
      await Promise.all([this.#watchRequests(), this.#reload()]);
      this.#focusHeading({ preventScroll: true });
    } catch (error) {
      if (codeOf(error) === "booking.already_answered") {
        this.declining = null;
        await Promise.all([this.#watchRequests(), this.#reload()]);
      }
      this.replyError = answerError(error);
    } finally {
      this.answering = null;
    }
  }

  #watchTables(): Promise<void> {
    return watchRead(
      this.#queries,
      "tables",
      () => this.api,
      (api) => api.listTables(),
      (tables) => {
        this.tables = tablesInNumberOrder(tables);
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
    const tables = this.byTable;
    this.#clearFirstRead();
    const stop =
      date !== this.bookingsDate || (tables && !this.roomDay)
        ? watchFirstRead((stage) => (this.firstRead = stage))
        : undefined;
    this.#stopFirstRead = stop;
    let initial = true;
    await this.#queries
      .watch(
        "bookings",
        {
          key: tables ? `bookings:tables:${date}` : `bookings:${date}`,
          dependencies: QUERY_DEPENDENCIES[tables ? "bookingsByTable" : "bookings"].map((type) => ({
            type,
          })),
          refreshMs: 60_000,
          quietWhileConnected: true,
          read: async () => {
            const api = initial ? this.api : (this.api.background ?? this.api);
            initial = false;
            return tables ? api.tablesDay(date) : api.listBookings(date);
          },
        },
        (value) => {
          this.roomDay = Array.isArray(value) ? undefined : value;
          this.bookings = Array.isArray(value) ? value : value.bookings;
          if (this.bookings.some((booking) => booking.payments.some(waitingForDrawer)))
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
    this.#selectDay(event.detail.value);
  }

  #selectDay(value: string) {
    this.#listRefusal.clear();
    this.#beforeAlert = null;
    if (this.#editAddress?.pending || this.#url.read("date") !== null) {
      this.#editAddress = null;
      void this.#url.write({ date: null, booking: null }, true);
    }
    this.date = value;
    void this.#load();
  }

  #focusHeading(options?: FocusOptions): void {
    void this.updateComplete.then(() => {
      if (this.isConnected && !this.#actions.formOpen)
        this.renderRoot.querySelector("h1")?.focus(options);
    });
  }

  #restoreAddress(): void {
    if (this.#url.read("dashboard") !== "bookings") return;
    const tables = this.#url.read("view") === "tables";
    if (tables !== this.byTable) {
      this.byTable = tables;
      if (this.#started) void this.#load();
    }
    const id = this.#url.read("booking");
    const date = this.#url.read("date");
    if (id === null) {
      if (this.#editAddress) {
        this.#editAddress = null;
        this.#actions.formOpen = false;
      }
      const day = date ?? this.#beforeAlert;
      if (date && this.linkRefusal) this.#listRefusal.clear();
      if (date === null) this.#beforeAlert = null;
      if (day && isCalendarDate(day) && day !== this.date) {
        if (date) this.#beforeAlert ??= this.date;
        this.date = day;
        if (this.#started) void this.#load();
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
    this.#beforeAlert = null;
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

  #renderControls(b: Booking): TemplateResult {
    return html`
      ${
        b.status === "booked" && onBookingDay(b)
          ? html`<wt-button
              size="sm"
              variant="secondary"
              data-test=${`seat-${b.id}`}
              @click=${() => this.#actions.seat(b)}
              >${this.#actions.seatLabel(b)}</wt-button
            >`
          : canComplete(b)
            ? html`<wt-button
                size="sm"
                variant="secondary"
                data-test=${`complete-${b.id}`}
                @click=${() => this.#actions.complete(b)}
                >${t("booking.complete")}</wt-button
              >`
            : nothing
      }
    `;
  }

  #dayList(bookings: Booking[], title: string, sitting: boolean): TemplateResult {
    const showMissing = this.tables.length > 0 || !!this.#queries.failure("tables");
    const note = (b: Booking) =>
      b.notes ? html`<span part="booking-note">${b.notes}</span>` : nothing;
    const allergies = (b: Booking) => {
      const text = allergyText(b);
      return text ? html`<span part="booking-allergies">${text}</span>` : nothing;
    };
    const time: DataTableColumn<Booking> = {
      key: "time",
      label: t("booking.time"),
      cell: (b) => html`<span data-test="row-time">${bookingTimeText(b, true)}</span>`,
    };
    const columns: DataTableColumn<Booking>[] = [
      ...(sitting ? [] : [time]),
      {
        key: "name",
        label: t("booking.contact_name"),
        cell: (b) =>
          html`${bookingName(b)}${allergies(b)}${note(b)}${bookingEmailLine(b)}${paymentLines(b, this.invoicePreviewHref).map((line) => html`<div part="payment">${line}</div>`)}`,
      },
      {
        key: "guests",
        label: t("booking.guest_column"),
        numeric: true,
        align: "end",
        cell: (b) => html`<span data-test="row-party">${b.partySize}</span>`,
      },
      {
        key: "table",
        label: t("booking.table"),
        cell: (b) => {
          const places = bookingPlaces(b, this.bookings, showMissing);
          return html`${places === nothing ? nothing : html`<span data-test="row-table">${places}</span>`}
          ${
            this.#actions.seatingId === b.id
              ? html`<div part="seat-prompt">
                  ${this.#actions.seatPicker(b)}
                  <span part="seat-name" aria-hidden="true" hidden ${ref(showClippedName())}></span>
                  ${this.#actions.seatButton(b.id, false)}
                </div>`
              : nothing
          }`;
        },
      },
      {
        key: "source",
        label: t("booking.booked_by"),
        cell: (b) => html`<span data-test="row-source">${bookedBy(b)}</span>`,
      },
      {
        key: "status",
        label: t("booking.status"),
        cell: (b) => html`<span data-test="row-status">${bookingStatusName(b.status)}</span>`,
      },
      {
        key: "actions",
        label: t("booking.actions"),
        pinned: "end",
        cell: (b) => {
          if (this.#layout.narrow) return this.#actions.menu(b, "phone");
          const menu = this.#actions.menu(b, "wide");
          return html`<div part="booking-actions">
            ${this.#renderControls(b)}${menu === nothing ? html`<span part="menu-space"></span>` : menu}
          </div>`;
        },
      },
    ];
    const phoneRow: PhoneRowSummary<Booking> = (b) => {
      const places = bookingPlaces(b, this.bookings, showMissing, true);
      const facts = phoneRowJoined(
        [guestsText(b), places],
        typeof places === "string" ? " · " : " ",
      );
      return {
        title: html`${sitting ? "" : `${bookingTimeText(b)} `}${bookingName(b)}`,
        end: bookingStatusName(b.status),
        detail: html`${phoneRowJoined([facts, bookedBy(b)], " · ")}${allergies(b)}${note(b)}${bookingEmailLine(b)}${paymentLines(b, this.invoicePreviewHref)}`,
      };
    };
    return html`<wt-data-table
      lang=${currentLocale()}
      wrap-to-fit
      class=${this.#layout.narrow ? "phone-row-table" : nothing}
      aria-label=${title}
      .rows=${bookings}
      .columns=${columns}
      .phoneRow=${this.#layout.narrow ? phoneRow : undefined}
      .rowKey=${(b: Booking) => b.id}
      .rowHref=${(b: Booking) => bookingHref(b.businessDay ?? b.bookingDate, b.id)}
      .rowClick=${(b: Booking) => void this.#onEdit(b.id)}
      .rowClickLabel=${(b: Booking) => `${t("action.edit")}: ${b.contactName}`}
      .rowActivation=${(b: Booking) => (b.status === "booked" ? "click" : "none")}
    ></wt-data-table>`;
  }

  #readPanel() {
    const day = this.#queries.failure("bookings");
    const tables = this.#queries.failure("tables");
    const pauses = this.#pause.failure;
    const requests = this.#queries.failure("requests");
    const failure = day ?? requests ?? tables ?? pauses;
    if (!failure) return nothing;
    const { message, unreachable } = readFailure(
      failure.error,
      t(
        day || requests
          ? "booking.load_failed"
          : tables
            ? "booking.tables_load_failed"
            : "booking.pauses_load_failed",
      ),
      "",
    );
    return firstReadNotice(
      unreachable ? "unreachable" : { failed: message },
      readStateCopy(currentLocale()),
      () =>
        Promise.all([
          day && this.#reload(),
          requests && this.#watchRequests(),
          tables && this.#watchTables(),
          pauses && this.#pause.load(),
        ]),
      true,
    );
  }

  #groups(rows: Booking[], showDepartment: boolean) {
    return repeat(
      bookingDayGroups(rows, showDepartment),
      (group) => group.key,
      (group) =>
        html`<section>
          <h2>${group.title} <span>${group.counts}</span></h2>
          ${this.#dayList(group.rows, group.title, group.sitting)}
        </section>`,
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
    const waitingIds = new Set(this.waiting.map((c) => c.request.id));
    const ordered = answered
      ? this.#ordered().filter((b) => b.status !== "requested" || !waitingIds.has(b.id))
      : [];
    const rooms =
      this.byTable && this.#layout.narrow === false && this.roomDay
        ? serviceRooms(this.roomDay)
        : [];
    const timeline = rooms.length > 0;
    const showDepartment = rooms.length > 1 || new Set(ordered.map((b) => b.departmentId)).size > 1;
    const outside = timeline
      ? ordered.filter(
          (b) =>
            keepsTables(b) &&
            !this.roomDay!.rooms.some(
              (room) =>
                room.id === b.departmentId &&
                room.periods.some(
                  (p) =>
                    Date.parse(b.arrivesAt!) < Date.parse(p.endsAt) &&
                    Date.parse(b.untilAt!) > Date.parse(p.startsAt),
                ),
            ),
        )
      : [];
    const phoneSeating =
      this.#layout.narrow || timeline
        ? ordered.find((b) => b.id === this.#actions.seatingId && !outside.includes(b))
        : undefined;
    const refusal =
      linkRefusal ?? this.#pause.refusal ?? this.#actions.refusal(phoneSeating !== undefined);
    return html`
      ${phoneRowLayoutProbe}
      <div class="header">
        <h1 class="title" tabindex="-1">${t("booking.title")}</h1>
        ${this.#pause.menu()}
        <wt-button
          variant="primary"
          data-test="add-booking"
          @click=${() => this.#actions.openForm()}
          >${t("booking.add")}</wt-button
        >
      </div>
      ${this.#pause.strips()}
      ${
        this.declining
          ? declineDialog(
              this.declining,
              this.answering !== null,
              this.replyError,
              () => {
                this.declining = null;
                this.replyError = null;
              },
              (message) => void this.#answer(this.declining!, "decline", message),
            )
          : this.#listRefusal.render(this.replyError, t("action.close"))
      }
      ${requestList(
        this.waiting,
        (date) => this.#selectDay(date),
        (b) => void this.#answer(b, "accept"),
        (b) => {
          this.#listRefusal.clear();
          this.declining = b;
        },
        this.answering,
        !!this.#layout.narrow,
      )}
      <div class="toolbar">
        <wt-input
          class="picker"
          type="date"
          data-test="booking-date-picker"
          label=${t("booking.date")}
          .value=${this.date}
          @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onDateChange(e)}
        ></wt-input>
        ${
          this.#layout.narrow === false
            ? html`<wt-segmented-control
                hide-label
                label=${t("booking.title")}
                .value=${live(this.byTable && (!answered || !this.roomDay || timeline) ? "tables" : "list")}
                .options=${[
                  { value: "list", label: t("booking.list") },
                  { value: "tables", label: t("booking.tables") },
                ]}
                @wt-change=${async (e: CustomEvent<{ value: string }>) => {
                  const tables = e.detail.value === "tables";
                  if (tables === this.byTable) {
                    this.requestUpdate();
                    return;
                  }
                  if (this.#url.read("dashboard") === "bookings") {
                    await this.#url.write({ view: tables ? "tables" : null });
                    this.#restoreAddress();
                  } else {
                    this.byTable = tables;
                    void this.#load();
                  }
                }}
              ></wt-segmented-control>`
            : nothing
        }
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
              answered &&
              !(
                this.byTable &&
                !this.roomDay &&
                this.firstRead !== "quiet" &&
                !this.#queries.failing("bookings")
              )
                ? timeline && this.roomDay
                  ? html`<wt-booking-timeline
                        .day=${this.roomDay}
                        .selected=${this.service}
                        .onSelect=${(value: string) => (this.service = value)}
                        .actions=${this.#actions}
                      ></wt-booking-timeline
                      >${this.#groups(outside, showDepartment)}`
                  : ordered.length > 0
                    ? this.#layout.narrow === undefined
                      ? nothing
                      : this.#groups(ordered, showDepartment)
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

function showClippedName() {
  let observer: ResizeObserver | undefined;
  let frame = 0;
  return (name?: Element) => {
    observer?.disconnect();
    cancelAnimationFrame(frame);
    if (!name) return;
    const picker = name.previousElementSibling!;
    observer = new ResizeObserver(() => {
      // Changing the row height during delivery can strand an ancestor's resize notification.
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const value = picker.shadowRoot!.querySelector<HTMLElement>('[part="value"]')!;
        name.textContent = value.textContent;
        name.toggleAttribute("hidden", value.scrollWidth <= value.clientWidth);
      });
    });
    observer.observe(picker);
  };
}
