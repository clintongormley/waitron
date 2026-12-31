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
import { firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { alsoBooked, alsoBookedStyles } from "@waitron/ui/src/booking-payment-line.js";
import { guestsText, t } from "./strings.js";
import { currentLocale, codeMessage } from "@waitron/dashboard-kit";
import { createLabelComparator, isValidGuestCount, MAX_GUEST_COUNT } from "@waitron/shared";
import type { Booking, BookingInput, BookingPatch, DashboardTable } from "./client.js";

export function tablesInNumberOrder(tables: readonly DashboardTable[]): DashboardTable[] {
  const compare = createLabelComparator(currentLocale());
  return [...tables].sort((a, b) => compare(a.label, b.label));
}

export type TableRefusal = string | { layoutName: string };

export interface UpdateBookingDetail {
  id: string;
  patch: BookingPatch;
}

const POSITIVE_INT = /^\d+$/;

interface BookingDraft {
  date: string;
  time: string;
  partySize: string;
  contactName: string;
  contactPhone: string;
  notes: string;
  departmentId: string;
  tableId: string;
}

function comparable(value: BookingDraft): string {
  return JSON.stringify({
    ...value,
    partySize: POSITIVE_INT.test(value.partySize)
      ? Number(value.partySize)
      : { invalid: value.partySize },
    contactPhone: value.contactPhone.trim() === "" ? null : value.contactPhone,
    notes: value.notes.trim() === "" ? null : value.notes,
    tableId: value.tableId === "" ? null : value.tableId,
  });
}

/** Date and time stay venue-local values, never instants. */
@customElement("dashboard-booking-form")
export class BookingForm extends LitElement {
  static override styles = [
    baseStyles,
    firstReadNoticeStyles,
    alsoBookedStyles,
    css`
      :host {
        display: block;
      }
      .field {
        display: block;
        margin-bottom: var(--wt-space-4);
      }
    `,
  ];

  @property({ type: Boolean, reflect: true }) open = false;

  @property({ attribute: false }) booking: Booking | null = null;

  @property({ attribute: false }) tables: DashboardTable[] = [];

  @property({ type: Boolean }) skippedTime = false;
  @property({ attribute: false }) dayBookings?: readonly Booking[];
  @property({ attribute: false }) listBookings?: (date: string) => Promise<Booking[]>;
  @property() defaultDate = "";

  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) tableRefusal: TableRefusal | null = null;
  @property() error = "";

  @state() private date = "";
  @state() private time = "";
  @state() private partySize = "";
  @state() private contactName = "";
  @state() private contactPhone = "";
  @state() private notes = "";
  @state() private departmentId = "";
  @state() private tableId = "";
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

  #value(): BookingDraft {
    return {
      date: this.date,
      time: this.time,
      partySize: this.partySize,
      contactName: this.contactName,
      contactPhone: this.contactPhone,
      notes: this.notes,
      departmentId: this.departmentId,
      tableId: this.tableId,
    };
  }

  #restore(value: BookingDraft): void {
    this.date = value.date;
    this.time = value.time;
    this.partySize = value.partySize;
    this.contactName = value.contactName;
    this.contactPhone = value.contactPhone;
    this.notes = value.notes;
    this.departmentId = value.departmentId;
    this.tableId = value.tableId;
  }

  #disposeDraft(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#disposeDraft();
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
          if (scope?.isDirty()) return false;
        }
        this.#disposeDraft();
        this.shadowRoot!.querySelector("wt-modal")!.closeAfter("saved");
        this.open = false;
        return true;
      },
    };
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
        departmentId: b?.departmentId ?? "",
        tableId: b?.tables.find((table) => table.id !== null)?.id ?? "",
      });
      this.#feedback.reset();
    } else if (changed.has("tableRefusal")) {
      this.#feedback.newRefusal("tableId");
    }
    if (changed.has("skippedTime")) this.#feedback.newRefusal("time");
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
  }

  #onFieldChange(
    event: CustomEvent<{ value: string }>,
    field:
      "date" | "time" | "partySize" | "contactName" | "contactPhone" | "notes" | "departmentId",
    opening: object,
  ): void {
    event.stopPropagation();
    if (!this.isConnected || !this.open || opening !== this.#opening) return;
    if (
      (field === "date" || field === "time") &&
      event.detail.value !== this[field] &&
      this.tableRefusal !== null &&
      typeof this.tableRefusal === "object"
    ) {
      this.#feedback.dismiss("tableId");
    }
    if (field === "date" || field === "time") this.#feedback.dismiss("time");
    if (field === "partySize") this.#feedback.editNumber(field);
    if (field === "departmentId" && this.departmentId !== event.detail.value) {
      this.tableId = "";
      this.#feedback.dismiss("tableId");
    }
    this[field] = event.detail.value;
    this.#scope?.changed();
  }

  #onTableChange(event: CustomEvent<{ value: string }>, opening: object): void {
    event.stopPropagation();
    if (!this.isConnected || !this.open || opening !== this.#opening) return;
    this.tableId = event.detail.value;
    this.#feedback.dismiss("tableId");
    this.#scope?.changed();
  }

  #tableError(): string | undefined {
    const refusal = this.tableRefusal;
    if (refusal === null || !this.#feedback.shows("tableId")) return undefined;
    if (typeof refusal === "string") return codeMessage(refusal);
    const label = this.tables.find(({ id }) => id === this.tableId)?.label;
    const message = t(label ? "booking.table_off_layout" : "booking.table_off_layout_unlabelled");
    const names = { table: label ?? "", layout: refusal.layoutName };
    return message.replace(/\{(table|layout)\}/g, (_, key: keyof typeof names) => names[key]);
  }

  get #departments() {
    const choices = new Map<string, string>();
    for (const { department } of this.tables)
      if (department) choices.set(department.id, department.name);
    return choices;
  }

  #ownErrors(): Partial<Record<keyof BookingDraft, string>> {
    const errors: Partial<Record<keyof BookingDraft, string>> = {};
    if (this.#departments.size > 1 && !this.#departments.has(this.departmentId))
      errors.departmentId = EMPTY_REQUIRED;
    if (this.date.trim() === "") errors.date = EMPTY_REQUIRED;
    if (this.time.trim() === "") errors.time = EMPTY_REQUIRED;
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
      bookingDate: this.date,
      bookingTime: this.time,
      partySize: Number(this.partySize),
      contactName: this.contactName,
      contactPhone: this.contactPhone.trim() === "" ? null : this.contactPhone,
      notes: this.notes.trim() === "" ? null : this.notes,
      ...(this.#departments.size > 1 ? { departmentId: this.departmentId } : {}),
      tableId: this.tableId === "" ? null : this.tableId,
    };

    if (this.booking) {
      this.dispatchEvent(
        new CustomEvent<UpdateBookingDetail>("update-booking", {
          detail: { id: this.booking.id, patch: body },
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

  #otherBookings() {
    const { date, tableId, booking, listBookings } = this;
    if (!this.open || !listBookings) return "";
    const others = async () =>
      (await listBookings(date))
        .filter((b) => b.tables.some((table) => table.id === tableId) && b.id !== booking?.id)
        .filter((b) => b.status === "booked" || b.status === "seated")
        .map((b) => ({
          guestName: b.contactName,
          time: b.bookingTime.slice(0, 5),
          partySize: b.partySize,
        }));
    return alsoBooked(
      [date, tableId, booking?.id, this.dayBookings],
      currentLocale(),
      others,
      guestsText,
      t("booking.load_failed"),
    );
  }

  override render() {
    const opening = this.#opening;
    const departments = this.#departments;
    const save = saveActionState(this.#scope);
    const errors = this.#feedback.validation(this.#ownErrors());
    const invalid = Object.keys(errors).length > 0;
    if (this.skippedTime && this.#feedback.shows("time")) errors.time = t("booking.time_skipped");
    const tableError = this.#tableError();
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
            .error=${errors.time ?? ""}
            @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onFieldChange(e, "time", opening)}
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
            placeholder=${t("booking.table_none")}
            search="auto"
            searchPlaceholder=${t("booking.combobox_search")}
            noResultsLabel=${t("booking.combobox_no_results")}
            .options=${[
              { value: "", label: t("booking.table_none") },
              ...this.tables
                .filter(
                  (table) => departments.size < 2 || table.department?.id === this.departmentId,
                )
                .filter(
                  ({ id, onlyOn = this.date }) =>
                    onlyOn === this.date ||
                    id === this.tableId ||
                    this.booking?.tables.some((held) => held.id === id),
                )
                .map((table) => ({ value: table.id, label: table.label })),
            ]}
            .value=${this.tableId}
            .error=${tableError ?? ""}
            @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onTableChange(e, opening)}
          ></wt-combobox>
          ${this.#otherBookings()}

          <wt-form-actions
            slot="footer"
            .error=${this.#feedback.message(
              { request: this.error, ...errors, tableId: tableError },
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
              >${t("action.save")}</wt-button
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
