import { LitElement, type PropertyValues, css, html } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  submitOnEnter,
  EMPTY_REQUIRED,
  baseStyles,
  draftScopeFor,
  saveActionState,
  focusFirstInvalid,
  FormFeedback,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason } from "@waitron/ui";
import { keyed } from "lit/directives/keyed.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-number-stepper.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { alsoBooked, alsoBookedStyles } from "@waitron/ui/src/booking-payment-line.js";
import "./booking-guest-fields.js";
import { guestFieldErrors, type GuestFieldsValue } from "./booking-guest-fields.js";
import { guestsText, t, tf } from "./strings.js";
import {
  currentLocale,
  codeMessage,
  codeOf,
  formatBusinessDate,
  readFailure,
} from "@waitron/dashboard-kit";
import { addDay, createLabelComparator, isValidGuestCount, MAX_GUEST_COUNT } from "@waitron/shared";
import { roomNotice, roomNoticeStyles } from "./booking-room-notice.js";
import {
  choiceZone,
  chosenInstead,
  holdsNoTable,
  sentChoice,
  storedChoice,
  tableOptions,
  waitronChooses,
  type TableChoice,
} from "./booking-tables-field.js";
import type {
  Booking,
  BookingInput,
  BookingPatch,
  BookingPreview,
  BookingPreviewInput,
  DashboardTable,
  NamedTable,
} from "./client.js";

export function tablesInNumberOrder(tables: readonly DashboardTable[]): DashboardTable[] {
  const compare = createLabelComparator(currentLocale());
  return [...tables].sort((a, b) => compare(a.label, b.label));
}

export type TableRefusal =
  | string
  | { layoutName: string; tableName: string }
  | { closedZoneName: string }
  | { firstTable: string; secondTable: string };
export type TimeField = "bookingTime" | "until";

/** The field a refusal from the box belongs beside, or null when it names none of these. */
export function refusedField(error: unknown): { table?: TableRefusal; time?: TimeField } | null {
  const code = codeOf(error);
  const params = (error as { params?: Record<string, unknown> } | null)?.params;
  if (code === "booking.invalid" && (params?.field === "bookingTime" || params?.field === "until"))
    return { time: params.field };
  if (
    params?.field !== "tableId" &&
    !(code === "table.not_found" && typeof params?.tableId === "string")
  )
    return null;
  const { layoutName, tableName, closedZoneName, firstTable, secondTable } = params;
  if (
    code === "booking.table_off_layout" &&
    typeof layoutName === "string" &&
    typeof tableName === "string"
  )
    return { table: { layoutName, tableName } };
  if (code === "booking.zone_closed" && typeof closedZoneName === "string")
    return { table: { closedZoneName } };
  if (
    code === "booking.tables_in_different_zones" &&
    typeof firstTable === "string" &&
    typeof secondTable === "string"
  )
    return { table: { firstTable, secondTable } };
  return { table: code };
}

export interface UpdateBookingDetail {
  id: string;
  patch: BookingPatch;
}

const POSITIVE_INT = /^\d+$/;
const PREVIEW_DELAY_MS = 300;

interface BookingDraft extends GuestFieldsValue {
  date: string;
  time: string;
  partySize: string;
  contactName: string;
  contactPhone: string;
  notes: string;
  departmentId: string;
  /** Empty while nobody has changed it, null once staff emptied the one they had set. */
  until: string | null;
  choice: TableChoice;
}

const sameChoice = (a: TableChoice, b: TableChoice) =>
  a.length === b.length && a.every((value) => b.includes(value));

/** What the booking holds as saved. Its end is read off its length, so on a night the clocks change
 * it can be an hour out until the box answers. */
function savedAnswer(booking: Booking | null, tables: NamedTable[]): BookingPreview | null {
  if (!booking) return null;
  const end =
    Date.parse(`1970-01-01T${booking.bookingTime}Z`) +
    Date.parse(booking.untilAt ?? "") -
    Date.parse(booking.arrivesAt ?? "");
  const until =
    booking.openEnded || Number.isNaN(end) ? null : new Date(end).toISOString().slice(11, 16);
  const notes = { closedTables: [], lostUntil: null, evening: null, past: false };
  return { tables, until, problem: null, alsoBooked: [], ...notes };
}

/** What saving sends of the guest's own fields: a language only with an email. */
function sentGuest({ email, language, allergens }: GuestFieldsValue) {
  const address = email.trim() || null;
  return { email: address, language: address && language, allergens };
}

function comparable(value: BookingDraft): string {
  return JSON.stringify({
    ...value,
    partySize: POSITIVE_INT.test(value.partySize)
      ? Number(value.partySize)
      : { invalid: value.partySize },
    contactPhone: value.contactPhone.trim() === "" ? null : value.contactPhone,
    notes: value.notes.trim() === "" ? null : value.notes,
    ...sentGuest(value),
    allergens: value.allergens && [...value.allergens].sort(),
    choice: [...value.choice].sort(),
  });
}

/** Date and time stay venue-local values, never instants. */
@customElement("dashboard-booking-form")
export class BookingForm extends LitElement {
  static override styles = [
    baseStyles,
    firstReadNoticeStyles,
    alsoBookedStyles,
    roomNoticeStyles,
    css`
      :host {
        display: block;
      }
      .field {
        display: block;
        margin-bottom: var(--wt-space-4);
      }
      .pairs {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        align-items: start;
        column-gap: var(--wt-space-4);
        max-width: var(--wt-field-max-width);
      }
      .pairs wt-number-stepper {
        --wt-stepper-field-width: 100%;
      }
      .slot-line {
        grid-column: 1 / -1;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .slot-line p {
        margin: calc(var(--wt-space-1) - var(--wt-space-4)) 0 var(--wt-space-4);
      }
      .slot-line .past {
        color: var(--wt-color-warning);
      }
      [name="table"]::part(value) {
        text-wrap: pretty;
      }
      [part="also-booked"] + wt-banner {
        margin-top: var(--wt-space-4);
      }
    `,
  ];

  @property({ type: Boolean, reflect: true }) open = false;

  @property({ attribute: false }) booking: Booking | null = null;

  @property({ attribute: false }) tables: DashboardTable[] = [];

  @property({ attribute: false }) dayBookings?: readonly Booking[];
  @property({ attribute: false }) preview?: (input: BookingPreviewInput) => Promise<BookingPreview>;
  @property() defaultDate = "";

  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) tableRefusal: TableRefusal | null = null;
  @property({ attribute: false }) timeRefusal: TimeField | null = null;
  @property() error = "";

  @state() private date = "";
  @state() private time = "";
  @state() private partySize = "";
  @state() private contactName = "";
  @state() private contactPhone = "";
  @state() private notes = "";
  @state() private guest: GuestFieldsValue = { email: "", language: "", allergens: null };
  @state() private departmentId = "";
  @state() private until: string | null = "";
  @state() private choice: TableChoice = [];
  /** The box's last answer, kept until the next one arrives; null while there is none. */
  @state() private answer: BookingPreview | null = null;
  @state() private answerRefusal: ReturnType<typeof refusedField> = null;
  /** Why the last answer never came. */
  @state() private lost: { error: unknown } | null = null;
  @state() private clearingUntil = false;
  /** The arrival time when a person typed Until. */
  #untilTypedAt = "";
  /** Tables the booking has or was offered, which today's floor may not hold. */
  #others: NamedTable[] = [];
  /** The last question put to the box, or null when the booking could not be asked about. */
  #asked: string | null | undefined;
  #question: BookingPreviewInput | null = null;
  #asking?: ReturnType<typeof setTimeout>;
  /** Raised by each read and each new question, so an older answer is dropped. */
  #reading = 0;
  /** The date and time `answer` is about. */
  #answeredAt = "";
  readonly #feedback = new FormFeedback(this);

  #identity: string | null | undefined;
  #opening = {};
  #submitted?: BookingDraft;
  #scope?: DraftScope<BookingDraft>;
  #baseline?: BookingDraft;
  #leave?: LeaveCoordinator;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    if (this.busy) return false;
    const opening = this.#opening;
    const outcome = await this.#leave!.request({ scopes: [this], reason, proceed() {} });
    return opening === this.#opening && outcome === "proceeded";
  };

  get #end(): Pick<BookingPreviewInput, "until" | "untilFor"> {
    if (this.until === "") return {};
    if (this.until === null) return { until: null };
    const from = this.#untilTypedAt;
    return { until: this.until, ...(from && from !== this.time ? { untilFor: from } : {}) };
  }

  get #statusError(): string {
    const code = this.lost && codeOf(this.lost.error);
    return code === "booking.invalid_transition" ? codeMessage(code) : "";
  }

  get #untilHalfTyped(): boolean {
    const field = this.shadowRoot?.querySelector("[data-test=booking-until]");
    return field?.shadowRoot?.querySelector("input")?.validity.badInput ?? false;
  }

  #value(): BookingDraft {
    return {
      date: this.date,
      time: this.time,
      partySize: this.partySize,
      contactName: this.contactName,
      contactPhone: this.contactPhone,
      notes: this.notes,
      ...this.guest,
      departmentId: this.departmentId,
      until: this.until,
      choice: this.choice,
    };
  }

  #restore(value: BookingDraft): void {
    this.date = value.date;
    this.time = value.time;
    this.partySize = value.partySize;
    this.contactName = value.contactName;
    this.contactPhone = value.contactPhone;
    this.notes = value.notes;
    const { email, language, allergens } = value;
    this.guest = { email, language, allergens };
    this.departmentId = value.departmentId;
    this.until = value.until;
    this.#untilTypedAt = value.time;
    this.choice = value.choice;
  }

  #disposeDraft(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
  }

  #stopAsking(): void {
    clearTimeout(this.#asking);
    this.#asked = undefined;
  }

  /** The tables saving sends: only where staff changed them or the department. */
  #changedChoice(): ReturnType<typeof sentChoice> {
    const saved = this.booking ? this.#baseline : undefined;
    const moved = saved !== undefined && saved.departmentId !== this.departmentId;
    return moved || !sameChoice(this.choice, saved?.choice ?? []) ? sentChoice(this.choice) : {};
  }

  /** What saving may send of the booking's place: until only where staff typed it, tables only where
   * staff changed them or the department. */
  #place() {
    return {
      bookingDate: this.date,
      bookingTime: this.time,
      partySize: Number(this.partySize),
      ...this.#end,
      ...(this.#departments.size > 1 ? { departmentId: this.departmentId } : {}),
      ...this.#changedChoice(),
    };
  }

  /** An edit sends only what differs from the values this window opened with or last saved. Until
   * is a clock time after the arrival, so it never goes without it. */
  #patch(body: BookingInput): BookingPatch {
    const saved = this.#baseline!;
    const now = this.#value();
    const same = (...fields: (keyof BookingDraft)[]) =>
      fields.every((field) => comparable({ ...saved, [field]: now[field] }) === comparable(saved));
    const patch: BookingPatch = { ...body };
    if (same("date", "time", "until")) {
      delete patch.bookingDate;
      delete patch.bookingTime;
    }
    if (same("email", "language")) {
      delete patch.email;
      delete patch.language;
    }
    for (const field of [
      "partySize",
      "departmentId",
      "contactName",
      "contactPhone",
      "notes",
      "allergens",
    ] as const)
      if (same(field)) delete patch[field];
    return patch;
  }

  get #slot(): BookingPreviewInput {
    return {
      ...(this.booking ? { bookingId: this.booking.id } : {}),
      bookingDate: this.date,
      bookingTime: this.time,
      ...this.#end,
      ...(this.#departments.size > 1 && this.departmentId
        ? { departmentId: this.departmentId }
        : {}),
    };
  }

  #ask(dayChanged: boolean): void {
    const { date, time, partySize, departmentId } = this.#ownErrors();
    const { tables } = this.#changedChoice();
    const question =
      !this.preview || (date ?? time) !== undefined
        ? null
        : (partySize ?? departmentId) === undefined
          ? { ...this.#slot, ...this.#place() }
          : { ...this.#slot, ...(tables && { tables }) };
    const asked = question && JSON.stringify(question);
    if (asked === this.#asked) {
      if (question && dayChanged) {
        clearTimeout(this.#asking);
        void this.#read();
      }
      return;
    }
    const opening = this.#asked === undefined;
    clearTimeout(this.#asking);
    this.#asked = asked;
    this.#reading++;
    this.#question = question;
    this.answerRefusal = null;
    if (!question) {
      this.answer = null;
      this.lost = null;
    } else if (opening) void this.#read();
    else this.#asking = setTimeout(() => void this.#read(), PREVIEW_DELAY_MS);
  }

  async #read(): Promise<void> {
    const slot = this.#slot;
    const opening = this.#opening;
    const asked = this.#asked;
    const reading = ++this.#reading;
    const isCurrent = () =>
      opening === this.#opening && asked === this.#asked && reading === this.#reading;
    let answer: BookingPreview | null = null;
    let refusal: ReturnType<typeof refusedField> = null;
    let lost: BookingForm["lost"] = null;
    try {
      answer = await this.preview!(this.#question!);
    } catch (error) {
      refusal = refusedField(error);
      if (!refusal) lost = { error };
      // A refused table leaves the end and what is closed to be told.
      else if (refusal.table) answer = await this.preview!(slot).catch(() => null);
    }
    if (!isCurrent()) return;
    const saved = this.booking ? this.#baseline : undefined;
    if (answer && slot.bookingDate === saved?.date && slot.bookingTime === saved.time)
      answer = { ...answer, past: false };
    this.answerRefusal = refusal;
    this.lost = lost;
    const at = `${slot.bookingDate} ${slot.bookingTime}`;
    if (!lost) this.#answeredAt = at;
    this.answer = lost
      ? this.answer && {
          ...this.answer,
          problem: null,
          alsoBooked: [],
          closedTables: [],
          ...(at !== this.#answeredAt && { evening: null, past: false, lostUntil: null }),
        }
      : answer;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#disposeDraft();
    this.#stopAsking();
    this.#opening = {};
    super.disconnectedCallback();
  }

  writeCompletion(): { isCurrent(): boolean; succeeded(): boolean } {
    const opening = this.#opening;
    const scope = this.#scope;
    const submitted = this.#submitted;
    const isCurrent = () => this.isConnected && this.open && opening === this.#opening;
    return {
      isCurrent,
      succeeded: () => {
        if (!isCurrent()) return false;
        if (submitted) {
          this.#baseline = { ...submitted };
          scope?.commit(submitted);
          if (scope?.isDirty()) {
            if (this.booking && submitted.until !== "") this.#handOverUntil(submitted, scope);
            if (holdsNoTable(this.choice) && !holdsNoTable(submitted.choice)) {
              this.#choose(submitted.departmentId === this.departmentId ? submitted.choice : []);
              // The question may read as it did, and its answer was just cleared.
              this.#stopAsking();
            }
            return false;
          }
        }
        this.#disposeDraft();
        this.shadowRoot!.querySelector("wt-modal")!.closeAfter("saved");
        this.open = false;
        return true;
      },
    };
  }

  /** An end the box holds is not a typed one: the box applies its own rule to it, and the field
   * shows it from `answer`. */
  #handOverUntil(submitted: BookingDraft, scope: DraftScope<BookingDraft>): void {
    if (!this.answer?.lostUntil)
      this.answer = {
        ...(this.answer ?? savedAnswer(this.booking, [])!),
        until: submitted.until,
      };
    if (this.until === submitted.until) this.until = "";
    // The question may read as it did, and its answer may be from before the save.
    else if (this.until === "") this.#stopAsking();
    this.#baseline = { ...submitted, until: "" };
    scope.commit(this.#baseline);
  }

  override willUpdate(changed: PropertyValues): void {
    const identity = this.booking?.id ?? null;
    if (identity !== this.#identity || (changed.has("open") && this.open)) {
      this.#disposeDraft();
      this.#identity = identity;
      this.#opening = {};
      this.#submitted = undefined;
      this.#baseline = undefined;
      const b = this.booking;
      this.#restore({
        date: b?.bookingDate ?? this.defaultDate,
        time: b ? b.bookingTime.slice(0, 5) : "",
        partySize: b ? String(b.partySize) : "",
        contactName: b?.contactName ?? "",
        contactPhone: b?.contactPhone ?? "",
        notes: b?.notes ?? "",
        email: b?.email ?? "",
        language: b?.language ?? "",
        allergens: b?.allergens ?? null,
        departmentId: b?.departmentId ?? "",
        until: "",
        choice: storedChoice(b),
      });
      this.lost = null;
      this.clearingUntil = false;
      this.#others = b?.tables.flatMap(({ id, name }) => (id === null ? [] : { id, name })) ?? [];
      this.answer = savedAnswer(b, this.#others);
      this.#stopAsking();
      this.#feedback.reset();
    } else {
      if (changed.has("tableRefusal")) this.#feedback.newRefusal("tableId");
      if (changed.has("timeRefusal")) this.#feedback.newRefusal("refusedTime");
    }
    if (!this.open) this.#disposeDraft();
    else if (this.isConnected && !this.#scope) {
      this.#baseline ??= this.#value();
      const draft = draftScopeFor<BookingDraft>(this, {
        id: this,
        current: () => this.#value(),
        snapshot: (value) => ({ ...value }),
        equal: (a, b) => comparable(a) === comparable(b),
        restore: (value) => this.#restore(value),
      });
      this.#leave = draft.coordinator;
      this.#scope = draft.scope;
      draft.scope.commit(this.#baseline);
    }
    if (this.open && this.isConnected) this.#ask(changed.has("dayBookings"));
    else this.#stopAsking();
  }

  override updated(changed: PropertyValues): void {
    if (
      this.open &&
      changed.has("tableRefusal") &&
      this.tableRefusal !== null &&
      typeof this.tableRefusal === "object"
    ) {
      const table = this.shadowRoot!.querySelector("wt-combobox[name=table]")!;
      void this.#feedback.focus(table.shadowRoot!);
    }
    if (this.open && changed.has("timeRefusal") && this.timeRefusal !== null)
      void this.#feedback.focus(this.shadowRoot!);
  }

  #onFieldChange(
    event: CustomEvent<{ value: string }>,
    field:
      | "date"
      | "time"
      | "until"
      | "partySize"
      | "contactName"
      | "contactPhone"
      | "notes"
      | "departmentId",
    opening: object,
  ): void {
    event.stopPropagation();
    if (!this.isConnected || !this.open || opening !== this.#opening) return;
    if (
      (field === "date" || field === "time") &&
      event.detail.value !== this[field] &&
      this.tableRefusal !== null &&
      typeof this.tableRefusal === "object" &&
      ("layoutName" in this.tableRefusal || "closedZoneName" in this.tableRefusal)
    ) {
      this.#feedback.dismiss("tableId");
    }
    if (field === "date" || field === "time" || field === "until")
      this.#feedback.dismiss("refusedTime");
    if (field === "until") {
      this.clearingUntil = event.detail.value === "";
      this.#untilTypedAt = this.time;
      if (event.detail.value !== "") this.answer &&= { ...this.answer, lostUntil: null };
    }
    if (
      (field === "date" || field === "time" || field === "departmentId") &&
      event.detail.value !== this[field]
    )
      this.answer &&= { ...this.answer, closedTables: [] };
    if (field === "partySize") this.#feedback.editNumber(field);
    if (field === "departmentId" && this.departmentId !== event.detail.value) {
      this.#others = [];
      this.#choose([]);
    }
    this[field] = event.detail.value;
    if (field === "until" && this.until === "" && this.booking?.untilSet) {
      this.until = null;
      this.answer &&= { ...this.answer, until: null };
    }
    this.#scope?.changed();
  }

  #onGuestChange(event: CustomEvent<GuestFieldsValue>, opening: object): void {
    event.stopPropagation();
    if (!this.isConnected || !this.open || opening !== this.#opening) return;
    this.guest = { ...event.detail };
    this.#scope?.changed();
  }

  #choose(choice: TableChoice): void {
    this.choice = choice;
    this.answer &&= { ...this.answer, tables: [], problem: null, alsoBooked: [] };
    this.#feedback.dismiss("tableId");
    this.#scope?.changed();
  }

  #onTableChange(event: CustomEvent<{ values: string[] }>, opening: object): void {
    event.stopPropagation();
    if (!this.isConnected || !this.open || opening !== this.#opening) return;
    this.#choose(event.detail.values);
  }

  #tableError(): string | undefined {
    const refusal =
      (this.#feedback.shows("tableId") ? this.tableRefusal : null) ?? this.answerRefusal?.table;
    if (refusal === undefined) return undefined;
    if (typeof refusal === "string") return codeMessage(refusal);
    if ("firstTable" in refusal)
      return tf("booking.tables_in_different_zones", {
        first: refusal.firstTable,
        second: refusal.secondTable,
      });
    if ("closedZoneName" in refusal)
      return tf("booking.zone_closed", { zone: refusal.closedZoneName });
    return tf("booking.table_off_layout", {
      table: refusal.tableName,
      layout: refusal.layoutName,
    });
  }

  #refusedTime(): TimeField | undefined {
    return (
      (this.#feedback.shows("refusedTime") ? this.timeRefusal : null) ?? this.answerRefusal?.time
    );
  }

  get #departments() {
    const choices = new Map<string, string>();
    for (const { department, orderStart } of this.tables)
      if (department && (orderStart !== "counter" || department.id === this.booking?.departmentId))
        choices.set(department.id, department.name);
    return choices;
  }

  #ownErrors(): Partial<Record<keyof BookingDraft, string>> {
    const errors: Partial<Record<keyof BookingDraft, string>> = guestFieldErrors(this.guest);
    if (this.#departments.size > 1 && !this.#departments.has(this.departmentId))
      errors.departmentId = EMPTY_REQUIRED;
    if (this.date.trim() === "") errors.date = EMPTY_REQUIRED;
    if (this.time.trim() === "") errors.time = EMPTY_REQUIRED;
    if (this.#untilHalfTyped) errors.until = EMPTY_REQUIRED;
    if (this.contactName.trim() === "") errors.contactName = EMPTY_REQUIRED;
    if (this.partySize.trim() === "") errors.partySize = EMPTY_REQUIRED;
    else if (!POSITIVE_INT.test(this.partySize) || !isValidGuestCount(Number(this.partySize))) {
      errors.partySize = codeMessage("booking.party_invalid");
    }
    return errors;
  }

  #confirm(event: Event, opening: object): void {
    event.stopPropagation();
    if (this.busy || !this.isConnected || !this.open || opening !== this.#opening) return;
    if (saveActionState(this.#scope).unchanged) return;
    this.#feedback.press();
    if (Object.keys(this.#ownErrors()).length > 0) {
      void this.updateComplete.then(() => {
        if (this.isConnected && this.open && opening === this.#opening)
          focusFirstInvalid(this.shadowRoot!);
      });
      return;
    }
    this.#submitted = this.#value();

    const body: BookingInput = {
      ...this.#place(),
      contactName: this.contactName,
      contactPhone: this.contactPhone.trim() === "" ? null : this.contactPhone,
      notes: this.notes.trim() === "" ? null : this.notes,
      ...sentGuest(this.guest),
    };

    if (this.booking) {
      this.dispatchEvent(
        new CustomEvent<UpdateBookingDetail>("update-booking", {
          detail: { id: this.booking.id, patch: this.#patch(body) },
          bubbles: true,
          composed: true,
        }),
      );
      return;
    }
    this.dispatchEvent(
      new CustomEvent<BookingInput>("create-booking", {
        detail: body,
        bubbles: true,
        composed: true,
      }),
    );
  }

  #onClose(event: Event, opening: object): void {
    event.stopPropagation();
    if (!this.isConnected || !this.open || opening !== this.#opening) return;
    this.#disposeDraft();
    this.open = false;
    this.dispatchEvent(new CustomEvent("wt-close", { detail: {}, bubbles: true, composed: true }));
  }

  #slotLines() {
    const lost = this.answer?.lostUntil;
    return html`${this.#dayLine()}${lost ? html`<p>${tf("booking.end_lost", { until: lost })}</p>` : ""}`;
  }

  #dayLine() {
    if (this.answer?.past) return html`<p class="past">${t("booking.time_passed")}</p>`;
    const evening = this.answer?.evening;
    if (!evening) return "";
    return html`<p>${tf("booking.night_of", { date: formatBusinessDate(evening) })}</p>`;
  }

  #otherBookings() {
    const rows = this.answer?.alsoBooked;
    if (!rows || waitronChooses(this.choice) || holdsNoTable(this.choice)) return "";
    return alsoBooked(
      [this.date, this.choice.join(), this.booking?.id, rows],
      currentLocale(),
      async () => rows,
      guestsText,
      t("booking.load_failed"),
    );
  }

  #lostAnswer() {
    if (!this.lost || this.#statusError) return "";
    const { message, unreachable } = readFailure(this.lost.error, t("booking.load_failed"));
    return firstReadNotice(
      unreachable ? "unreachable" : { failed: message },
      readStateCopy(currentLocale()),
      () => this.#read(),
      true,
    );
  }

  override render() {
    const opening = this.#opening;
    const departments = this.#departments;
    const accepted =
      this.#baseline?.departmentId === this.departmentId ? this.#baseline.choice : [];
    const save = saveActionState(this.#scope);
    const errors = this.#feedback.validation(this.#ownErrors());
    const invalid = Object.keys(errors).length > 0;
    const tableError = this.#tableError();
    const refusedTime = this.#refusedTime();
    const timeError = (field: TimeField) =>
      refusedTime === field ? t("booking.time_skipped") : "";
    const problem = this.answer?.problem;
    const told = this.lost ? null : this.answer;
    const evening = this.answer?.evening;
    const isOn = (day: string, dayStart = "") =>
      !told && !evening && this.time && this.time < dayStart
        ? addDay(day, 1) === this.date
        : day === (evening ?? this.date);
    const fields = new Set(Object.keys(errors));
    if (tableError !== undefined) fields.add("tableId");
    return html`${keyed(
      opening,
      html`
        <wt-modal
          size="standard"
          @keydown=${(e: KeyboardEvent) => {
            if (opening === this.#opening && this.isConnected && this.open)
              submitOnEnter(e, this.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm]"));
          }}
          heading=${this.booking ? t("booking.edit") : t("booking.new")}
          .open=${this.open}
          .dismissible=${!this.busy}
          .beforeClose=${this.#leave ? this.#beforeClose : undefined}
          @wt-close=${(e: Event) => this.#onClose(e, opening)}
        >
          <div class="pairs">
            <wt-input
              class="field"
              type="date"
              data-test="booking-date"
              label=${t("booking.date")}
              .value=${this.date}
              name="booking-date"
              required
              .badInputMessage=${t("booking.date_required")}
              .error=${errors.date ?? ""}
              @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onFieldChange(e, "date", opening)}
            ></wt-input>
            <wt-input
              class="field"
              type="time"
              data-test="booking-time"
              label=${t("booking.time")}
              .value=${this.time}
              name="booking-time"
              required
              .badInputMessage=${t("booking.time_required")}
              .error=${errors.time ?? timeError("bookingTime")}
              @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onFieldChange(e, "time", opening)}
            ></wt-input>
            <div class="slot-line" role="status">${this.#slotLines()}</div>
            <wt-input
              class="field"
              type="time"
              data-test="booking-until"
              label=${t("booking.until")}
              .value=${(this.answer?.lostUntil ? "" : this.until) || (this.clearingUntil ? "" : (this.answer?.until ?? ""))}
              name="booking-until"
              .badInputMessage=${t("booking.time_required")}
              .error=${errors.until ?? timeError("until")}
              @focusout=${() => (this.clearingUntil = this.#untilHalfTyped)}
              @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onFieldChange(e, "until", opening)}
            ></wt-input>
            <wt-number-stepper
              class="field"
              data-test="party-size"
              min="1"
              .max=${MAX_GUEST_COUNT}
              .decreaseLabel=${() => t("booking.party_decrease")}
              .increaseLabel=${() => t("booking.party_increase")}
              label=${t("booking.party_size")}
              .value=${this.partySize}
              name="party-size"
              required
              .error=${errors.partySize ?? ""}
              @focusout=${() => this.#feedback.leaveNumber("partySize")}
              @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onFieldChange(e, "partySize", opening)}
            ></wt-number-stepper>
            <wt-input
              class="field"
              data-test="contact-name"
              label=${t("booking.contact_name")}
              .value=${this.contactName}
              name="contact-name"
              required
              .error=${errors.contactName ?? ""}
              @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onFieldChange(e, "contactName", opening)}
            ></wt-input>
            <wt-input
              class="field"
              data-test="contact-phone"
              label=${t("booking.contact_phone")}
              .value=${this.contactPhone}
              name="contact-phone"
              @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onFieldChange(e, "contactPhone", opening)}
            ></wt-input>
          </div>
          <booking-guest-fields
            .value=${this.guest}
            .errors=${errors}
            ?disabled=${this.busy}
            @guest-fields-change=${(e: CustomEvent<GuestFieldsValue>) => this.#onGuestChange(e, opening)}
          ></booking-guest-fields>
          <wt-input
            class="field"
            data-test="notes"
            label=${t("booking.notes")}
            .value=${this.notes}
            name="notes"
            @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onFieldChange(e, "notes", opening)}
          ></wt-input>
          ${
            departments.size > 1
              ? html` <wt-combobox
                  class="field"
                  name="department"
                  data-test="booking-department"
                  label=${t("booking.department")}
                  required
                  search="auto"
                  searchPlaceholder=${t("booking.combobox_search")}
                  noResultsLabel=${t("booking.combobox_no_results")}
                  .options=${Array.from(departments, ([value, label]) => ({ value, label }))}
                  .value=${this.departmentId}
                  .error=${errors.departmentId ?? ""}
                  @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onFieldChange(e, "departmentId", opening)}
                ></wt-combobox>`
              : null
          }
          <wt-combobox
            class="field"
            name="table"
            data-test="booking-table"
            label=${t("booking.table")}
            multiple
            show-empty-option
            search="auto"
            searchPlaceholder=${t("booking.combobox_search")}
            noResultsLabel=${t("booking.combobox_no_results")}
            .options=${tableOptions(
              this.tables.filter(
                ({ id, onlyOn, dayStart, department }) =>
                  (departments.size < 2 || department?.id === this.departmentId) &&
                  (!onlyOn ||
                    isOn(onlyOn, dayStart) ||
                    this.choice.includes(id) ||
                    this.#others.some((other) => other.id === id)),
              ),
              this.choice,
              this.#others,
              this.answer?.tables ?? [],
              choiceZone(accepted),
              holdsNoTable(accepted),
              this.answer?.closedTables ?? [],
            )}
            .values=${this.choice}
            .selectedValuesLabel=${chosenInstead(this.choice, told?.tables ?? [])}
            .error=${tableError ?? ""}
            @wt-change=${(e: CustomEvent<{ values: string[] }>) => this.#onTableChange(e, opening)}
          ></wt-combobox>
          ${this.#otherBookings()} ${this.#lostAnswer()}
          ${
            problem
              ? roomNotice(problem, (free) => {
                  this.#others = [...this.#others, ...free];
                  this.#choose(free.map(({ id }) => id));
                  this.shadowRoot!.querySelector<HTMLElement>("wt-combobox[name=table]")!.focus();
                })
              : null
          }

          <wt-form-actions
            slot="footer"
            .error=${this.#feedback.message(
              { request: this.error || this.#statusError, ...errors, tableId: tableError },
              fields,
            )}
          >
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
            <wt-button
              variant=${save.variant}
              data-test="confirm"
              ?disabled=${save.unchanged || this.busy || invalid}
              @click=${(e: Event) => this.#confirm(e, opening)}
              >${t(problem?.kind === "taken" ? "booking.save_anyway" : "action.save")}</wt-button
            >
          </wt-form-actions>
        </wt-modal>
      `,
    )}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-booking-form": BookingForm;
  }
}
