import {
  addDay,
  addDecimal,
  bookingTableNames,
  decimal,
  formatMoney,
  formatWeekdayDate,
  keepsSetEnd,
  MAX_GUEST_COUNT,
} from "@waitron/shared";
import {
  baseStyles,
  detailListStyles,
  detailRow,
  draftScopeFor,
  EMPTY_REQUIRED,
  FormFeedback,
  MediaQueryController,
  saveActionState,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason } from "@waitron/ui";
import * as bookingText from "@waitron/ui/src/booking-payment-line.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-count-row.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { isNetworkFailure, type TillApi } from "../api/client.js";
import type { BookingChange, FoundBooking } from "../api/find-bill-types.js";
import { codeMessage } from "../i18n/codes.js";
import { hoursText } from "@waitron/workforce/hours-strings";
import { localTimeOccurrences } from "@waitron/venue-service/hours-occurrences";
import { countText, currentLocale, fill, t } from "../i18n/t.js";
import { asRefusal } from "../state/draft-sync.js";
import { failedTillRead, type FailedReadView } from "../state/first-read.js";
import { APPROVER_REFUSALS } from "../state/late-send.js";
import { PHONE_WIDTH } from "./chooser-styles.js";
import { decreaseLabel, increaseLabel } from "./count-row.js";
import { firstReadNotice, firstReadNoticeStyles } from "./first-read-notice.js";
import { ignoreEarlyPress } from "./reason-steps.js";
import {
  approverRefusal,
  type ApproverRefusal,
  type OverrideConfirmDetail,
} from "./supervisor-override-dialog.js";
import { trackDialog } from "./track-dialog.js";

const NO_TABLE = "none";
const SAVED = "saved";
const liveTables = (booking: FoundBooking) => booking.tables.filter((table) => table.id !== null);
function savedChoice(booking: FoundBooking) {
  const held = liveTables(booking);
  if (!held.length) return NO_TABLE;
  return held.length > 1 || booking.chosenBy === "waitron" ? SAVED : held[0]!.id!;
}

type Draft = { bookingDate: string; bookingTime: string; partySize: number; tableId: string };
type TableChoice = { value: string; label: string; fixed?: true; onlyOn?: string | undefined };
type Write = (override?: OverrideConfirmDetail) => Promise<void>;

const draftOf = (booking: FoundBooking): Draft => ({
  bookingDate: booking.bookingDate,
  bookingTime: booking.bookingTime.slice(0, 5),
  partySize: booking.partySize,
  tableId: savedChoice(booking),
});

/** The refusals after which the results may be out of date. `server.internal` also stands for no
 * answer, when the box may have saved the change. */
const RESULTS_CHANGED = new Set([
  "booking.invalid_transition",
  "booking.not_found",
  "booking.payments_changed",
  "server.internal",
  "service_zone.not_allowed",
]);

function changeOf(booking: FoundBooking, draft: Draft): BookingChange {
  const saved = draftOf(booking);
  const { bookingDate, bookingTime, partySize, tableId } = draft;
  const moved = bookingDate !== saved.bookingDate || bookingTime !== saved.bookingTime;
  return {
    ...(moved && { bookingDate, bookingTime }),
    ...(partySize !== saved.partySize && { partySize }),
    ...(saved.tableId === SAVED &&
      tableId !== SAVED &&
      tableId !== NO_TABLE && { single: true as const }),
    ...(tableId !== saved.tableId && { tableId: tableId === NO_TABLE ? null : tableId }),
  };
}

const sameDraft = (a: Draft, b: Draft) =>
  (Object.keys(a) as (keyof Draft)[]).every((key) => a[key] === b[key]);

/** Why a booking cannot be cancelled here, or "" when no payment on it waits. */
function waitingText({ payments }: FoundBooking): string {
  const waiting = payments.filter((payment) => payment.waiting);
  if (waiting.length === 0) return "";
  const amount = waiting.reduce(
    (total, payment) => addDecimal(total, decimal(payment.left ?? payment.total)),
    decimal("0.00"),
  );
  return fill(t("found_booking.has_advance"), { amount: formatMoney(amount, currentLocale()) });
}

/** A booking found by Find a bill, to read, change or cancel. `found-booking-close` says whether
 * the results it was opened from may be out of date. */
@customElement("till-found-booking-dialog")
export class TillFoundBookingDialog extends LitElement {
  static override styles = [
    baseStyles,
    detailListStyles,
    bookingText.paymentLineStyles,
    bookingText.alsoBookedStyles,
    firstReadNoticeStyles,
    FirstListRead.styles,
    css`
      .body {
        inline-size: min(
          var(--wt-form-max-width),
          calc(var(--wt-dialog-max-width) - 2 * var(--wt-space-5))
        );
        max-inline-size: 100%;
      }
      wt-combobox::part(value) {
        text-wrap: wrap;
        overflow-wrap: anywhere;
      }
      .fields {
        display: grid;
        gap: var(--wt-space-4);
        --wt-count-row-inset: 0px;
      }
      .passed {
        margin: var(--wt-space-1) 0 0;
        color: var(--wt-color-warning);
        font-size: var(--wt-font-size-sm);
      }
      dl.details {
        margin-block: 0;
      }
      dl.details + [part="booking-payment-line"],
      .body > .first-read-notice.inline {
        margin-block-start: var(--wt-space-3);
      }
      [data-booking-cancel] {
        --wt-action-border-color: var(--wt-color-danger);
        --wt-action-text: var(--wt-color-danger);
      }
      wt-form-actions:not([stacked]) [data-booking-cancel] {
        margin-inline-end: auto;
      }
    `,
  ];

  @property({ attribute: false }) api!: TillApi;
  @property() bookingId = "";
  /** The venue's. */
  @property() timeZone?: string;

  @state() private found?: Awaited<ReturnType<TillApi["getBooking"]>>;
  @state() private readError?: FailedReadView;
  @state() private tableError?: FailedReadView;
  @state() private tables: TableChoice[] = [];
  /** Set while Change booking is shown. */
  @state() private draft?: Draft;
  @state() private busy = false;
  @state() private refusal = "";
  @state() private skippedTime = false;
  /** The box has said, by a read or a refusal, that this booking can no longer be changed. */
  @state() private closed = false;
  @state() private approval?: { write: Write; reason: string; error: ApproverRefusal | null };
  readonly #feedback = new FormFeedback(this);
  #changed = false;
  #scope?: DraftScope<Draft>;
  #leave?: LeaveCoordinator;
  readonly #phone = new MediaQueryController(this, PHONE_WIDTH);
  readonly #loading = new FirstListRead(
    this,
    () => !this.found && !this.readError && !this.refusal,
    { locale: currentLocale },
  );

  override firstUpdated(): void {
    void this.#read();
  }

  override disconnectedCallback(): void {
    this.#endDraft();
    super.disconnectedCallback();
  }

  async #read(): Promise<void> {
    this.readError = undefined;
    try {
      this.found = await this.api.getBooking(this.bookingId);
      if (this.found.booking.status !== "booked") this.closed = this.#changed = true;
    } catch (error) {
      const code = asRefusal(error)?.refused;
      if (this.found) return;
      if (code === "booking.not_found" || code === "service_zone.not_allowed") this.#refuse(code);
      else this.readError = failedTillRead(error, "found_booking.load_failed");
    }
  }

  #refuse(code: string): void {
    if (RESULTS_CHANGED.has(code)) this.#changed = true;
    this.refusal = codeMessage(code);
  }

  #close(): void {
    this.dispatchEvent(
      new CustomEvent("found-booking-close", {
        detail: { changed: this.#changed },
        bubbles: true,
        composed: true,
      }),
    );
  }

  async #startChange(booking: FoundBooking): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.refusal = "";
    try {
      const tables = (await this.api.getTablesState()).map(
        ({ id, label, onlyOn }): TableChoice => ({ value: id, label, onlyOn }),
      );
      if (!this.isConnected) return;
      const held = liveTables(booking);
      const value = savedChoice(booking);
      if (held.length && !tables.some((option) => option.value === value)) {
        const names = bookingTableNames(held)!;
        const label =
          booking.chosenBy === "waitron" ? fill(t("found_booking.chosen"), { names }) : names;
        tables.unshift({ value, label, ...(value === SAVED && { fixed: true as const }) });
      }
      tables.unshift({ value: NO_TABLE, fixed: true, label: t("found_booking.choose") });
      this.tables = tables;
      this.tableError = undefined;
      this.#feedback.reset();
      this.draft = draftOf(booking);
      const { coordinator, scope } = draftScopeFor<Draft>(this, {
        id: this,
        current: () => this.draft!,
        snapshot: (draft) => ({ ...draft }),
        equal: sameDraft,
        restore: (draft) => (this.draft = draft),
      });
      this.#leave = coordinator;
      this.#scope = scope;
      scope.commit(this.draft);
    } catch (error) {
      this.tableError = failedTillRead(error, "floor.read_failed");
    } finally {
      this.busy = false;
    }
  }

  #edit(patch: Partial<Draft>): void {
    if (this.busy) return;
    if ("bookingDate" in patch || "bookingTime" in patch) this.skippedTime = false;
    this.draft = { ...this.draft!, ...patch };
    this.refusal = "";
    this.#scope?.changed();
  }

  #endDraft(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    this.skippedTime = false;
    this.draft = undefined;
  }

  readonly #mayLeave = async (reason: LeaveReason): Promise<boolean> => {
    if (this.busy) return false;
    if (!this.#leave) return true;
    const answer = await this.#leave.request({ scopes: [this], reason, proceed() {} });
    return answer === "proceeded";
  };

  async #back(): Promise<void> {
    if (!(await this.#mayLeave("navigation"))) return;
    this.refusal = "";
    this.#endDraft();
  }

  async #send(reason: string, write: Write, override?: OverrideConfirmDetail): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.refusal = "";
    try {
      await write(override);
      if (!this.isConnected) return;
      this.#changed = true;
      this.#endDraft();
      this.#close();
    } catch (error) {
      if (!this.isConnected) return;
      const code = asRefusal(error)?.refused ?? "server.internal";
      const unapproved = code === "authorization.not_permitted";
      if (override && (unapproved || APPROVER_REFUSALS.has(code))) {
        this.approval = { write, reason, error: approverRefusal(error, override.personId) };
        return;
      }
      if (unapproved && this.found!.authorizers.length > 0) {
        this.approval = { write, reason, error: null };
        return;
      }
      this.approval = undefined;
      if (code === "booking.invalid" && asRefusal(error)?.field === "bookingTime") {
        this.skippedTime = true;
        return;
      }
      const over = code === "booking.invalid_transition";
      if (over || code === "booking.payments_changed") await this.#read();
      if (over) this.closed = true;
      if (this.closed) this.#endDraft();
      this.#refuse(code);
      if (isNetworkFailure(error)) this.refusal = t("deferred_close.unanswered");
    } finally {
      this.busy = false;
    }
  }

  #facts(booking: FoundBooking) {
    const row = (label: string, value: string | number | null) =>
      value === null || value === "" ? nothing : detailRow(label, value);
    return html`<dl class="details">
        ${row(t("floor.rename_label"), booking.contactName)}
        ${row(t("visit.phone"), booking.contactPhone)}
        ${row(t("found_booking.date"), formatWeekdayDate(booking.bookingDate, currentLocale()))}
        ${row(t("found_booking.time"), booking.bookingTime.slice(0, 5))}
        ${row(t("seat.guest_count"), booking.partySize)}
        ${row(t("found_booking.table"), bookingTableNames(booking.tables))}
        ${row(t("found_booking.notes"), booking.notes)}
      </dl>
      ${bookingText.paymentLines(booking.payments, currentLocale())}`;
  }

  #isOver({ bookingDate, bookingTime }: Draft): boolean {
    if (!this.timeZone || !bookingDate || !bookingTime) return false;
    const [arrival] = localTimeOccurrences(bookingDate, bookingTime, this.timeZone);
    return arrival !== undefined && arrival.getTime() < Math.floor(Date.now() / 60_000) * 60_000;
  }

  #fields(booking: FoundBooking, draft: Draft) {
    const moved = changeOf(booking, draft).bookingTime !== undefined;
    const passed = moved && this.#isOver(draft);
    const { bookingTime: from, until, dayStart } = booking;
    const endLost =
      until !== undefined && !keepsSetEnd({ from, until }, draft.bookingTime, dayStart);
    const end =
      moved && !passed && draft.bookingDate && draft.bookingTime && endLost
        ? fill(t("found_booking.stay"), { until })
        : "";
    const input = (name: "bookingDate" | "bookingTime", type: "date" | "time", label: string) =>
      html`<wt-input
        name=${name}
        type=${type}
        .badInputMessage=${hoursText(currentLocale(), type === "date" ? "attendance.date_required" : "attendance.time_required")}
        required
        .label=${label}
        .value=${draft[name]}
        .helpText=${type === "time" ? end : ""}
        .error=${name === "bookingTime" && this.skippedTime ? hoursText(currentLocale(), "attendance.time_skipped") : this.#feedback.attempted && draft[name] === "" ? EMPTY_REQUIRED : ""}
        .disabled=${this.busy}
        @wt-change=${(event: CustomEvent<{ value: string }>) =>
          this.#edit({ [name]: event.detail.value })}
      ></wt-input>`;
    const held = liveTables(booking);
    const afterMidnight = draft.bookingDate && draft.bookingTime && draft.bookingTime < dayStart;
    const evening = afterMidnight ? addDay(draft.bookingDate, -1) : draft.bookingDate;
    const offered = this.tables.filter(
      ({ value, onlyOn }) =>
        !onlyOn ||
        onlyOn === evening ||
        value === draft.tableId ||
        held.some(({ id }) => id === value),
    );
    return html`<div class="fields">
      <wt-count-row
        name="partySize"
        .min=${1}
        .max=${MAX_GUEST_COUNT}
        .label=${t("seat.guest_count")}
        .decreaseLabel=${decreaseLabel}
        .increaseLabel=${increaseLabel}
        .value=${draft.partySize}
        .disabled=${this.busy}
        @wt-count-change=${(event: CustomEvent<{ value: number | null }>) =>
          this.#edit({ partySize: event.detail.value ?? draft.partySize })}
      ></wt-count-row>
      ${input("bookingDate", "date", t("found_booking.date"))}
      <div>
        ${input("bookingTime", "time", t("found_booking.time"))}
        <div role="status">
          ${passed ? html`<p class="passed" data-time-passed>${t("found_booking.time_passed")}</p>` : nothing}
        </div>
      </div>
      <wt-combobox
        name="tableId"
        search="auto"
        .searchPlaceholder=${t("form.combobox_search")}
        .noResultsLabel=${t("form.combobox_no_results")}
        .label=${t("found_booking.table")}
        .options=${offered}
        .value=${draft.tableId}
        .disabled=${this.busy}
        @wt-change=${(event: CustomEvent<{ value: string }>) =>
          this.#edit({ tableId: event.detail.value })}
      ></wt-combobox>
      ${
        draft.tableId === NO_TABLE
          ? nothing
          : bookingText.alsoBooked(
              [draft.bookingDate, draft.tableId, this.bookingId],
              currentLocale(),
              () =>
                this.api.alsoBooked(
                  this.bookingId,
                  draft.tableId === SAVED ? held[0]!.id! : draft.tableId,
                  draft.bookingDate,
                  draft.tableId !== SAVED,
                ),
              ({ partySize }) =>
                countText(partySize, "seat.booking_guests_many", "seat.booking_guests_one"),
              t("seat.bookings_failed"),
            )
      }
    </div>`;
  }

  #changeActions(booking: FoundBooking, draft: Draft) {
    const { variant, unchanged } = saveActionState(this.#scope);
    const missing = draft.bookingDate === "" || draft.bookingTime === "";
    return html`<wt-form-actions slot="footer" .error=${this.refusal}>
      <wt-button
        slot="cancel"
        data-booking-back
        variant="secondary"
        ?disabled=${this.busy}
        @click=${() => void this.#back()}
        >${t("action.back")}</wt-button
      >
      <wt-button
        data-booking-save
        variant=${variant}
        ?disabled=${this.busy || unchanged || (this.#feedback.attempted && missing)}
        ${ignoreEarlyPress()}
        @click=${() => {
          this.#feedback.press();
          if (missing) {
            void this.#feedback.focus(this.renderRoot);
            return;
          }
          const change = changeOf(booking, draft);
          void this.#send(t("found_booking.change"), (override) =>
            this.api.changeBooking(booking.id, change, override),
          );
        }}
        >${t("table.guests_save")}</wt-button
      >
    </wt-form-actions>`;
  }

  #factActions(booking: FoundBooking | undefined) {
    const waiting = booking ? waitingText(booking) : "";
    return html`<wt-form-actions
      slot="footer"
      ?stacked=${this.#phone.matches}
      .error=${this.closed ? t("found_booking.closed") : this.refusal}
    >
      <wt-button
        slot="cancel"
        data-booking-results
        variant="secondary"
        ?disabled=${this.busy}
        @click=${() => this.#close()}
        >${t("floor.bills")}</wt-button
      >
      ${
        booking === undefined || this.closed
          ? nothing
          : html`<wt-button
                data-booking-cancel
                variant="secondary"
                .unavailable=${waiting !== ""}
                ?disabled=${this.busy}
                ${ignoreEarlyPress()}
                @click=${() => {
                  this.tableError = undefined;
                  if (waiting !== "") this.refusal = waiting;
                  else
                    void this.#send(t("found_booking.cancel"), (override) =>
                      this.api.cancelBooking(booking.id, override),
                    );
                }}
                >${t("found_booking.cancel")}</wt-button
              >${
                this.tableError
                  ? nothing
                  : html`<wt-button
                      data-booking-change
                      variant="primary"
                      ?disabled=${this.busy}
                      ${ignoreEarlyPress()}
                      @click=${() => void this.#startChange(booking)}
                      >${t("found_booking.change")}</wt-button
                    >`
              }`
      }
    </wt-form-actions>`;
  }

  override render() {
    const { approval, draft } = this;
    const booking = this.found?.booking;
    const changing = booking !== undefined && draft !== undefined;
    return html`<wt-dialog
        ${trackDialog()}
        open
        .heading=${t(changing ? "found_booking.change" : "found_booking.title")}
        .beforeClose=${this.#mayLeave}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          if (event.target === event.currentTarget && this.isConnected) this.#close();
        }}
      >
        <div class="body">
          ${
            changing
              ? this.#fields(booking, draft)
              : booking !== undefined
                ? html`${this.#facts(booking)}
                  ${
                    this.tableError
                      ? firstReadNotice(this.tableError, () => this.#startChange(booking), true)
                      : nothing
                  }`
                : this.readError
                  ? html`<div class="first-content-read">
                      ${firstReadNotice(this.readError, () => this.#read(), true)}
                    </div>`
                  : this.refusal
                    ? nothing
                    : this.#loading.render()
          }
        </div>
        ${changing ? this.#changeActions(booking, draft) : this.#factActions(booking)}
      </wt-dialog>
      ${
        approval === undefined
          ? nothing
          : html`<till-supervisor-override-dialog
              .authorizers=${this.found!.authorizers}
              .error=${approval.error}
              .reason=${approval.reason}
              @override-cancel=${(event: Event) => {
                event.stopPropagation();
                if (!this.busy) this.approval = undefined;
              }}
              @override-confirm=${(event: CustomEvent<OverrideConfirmDetail>) => {
                event.stopPropagation();
                void this.#send(approval.reason, approval.write, event.detail);
              }}
            ></till-supervisor-override-dialog>`
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-found-booking-dialog": TillFoundBookingDialog;
  }
  interface HTMLElementEventMap {
    "found-booking-close": CustomEvent<{ changed: boolean }>;
  }
}
