import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { isCalendarDate } from "@waitron/shared";
import {
  draftScopeFor,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import { codeMessage, codeOf, readFailure } from "@waitron/dashboard-kit";
import { customElement, property, state } from "lit/decorators.js";
import { css, html, LitElement } from "lit";
import "@waitron/ui/src/components/wt-input.js";
import { contractsText } from "./i18n/strings/contracts.js";
import type { AbsenceKind } from "../absence-kinds.js";
import { nextDate } from "../record-dates.js";
import { bookingDates, holidayDaysText, hoursText } from "../hours-ui/strings.js";
import { holidayPreview } from "../hours-ui/hours-totals-dialog.js";

type Dates = { kind?: AbsenceKind; startsOn: string; endsOn: string };
type Preview = Parameters<typeof holidayPreview>[0];
type Selection = {
  lastDay: string | null;
  edit?: Dates & { lastDay: string | null; changeId: string };
  preview?: Preview;
  conflict?: boolean;
  reading?: "pending" | "failed";
  failure?: { error: unknown };
};

export class LeaveDraft {
  attempted = false;
  private shortening: Selection;
  private cancellation?: Selection;

  constructor(
    private dates: Dates,
    private read: (day?: string | null) => Promise<Dates & { preview?: Preview }>,
  ) {
    this.shortening = { lastDay: dates.endsOn };
  }

  fields(locale: string, cardYear: number, todayLabel: string, select: (day: string) => void) {
    const { startsOn, endsOn } = this.dates;
    if (startsOn === endsOn) return null;
    const dates = bookingDates(startsOn, endsOn, locale);
    const failure =
      this.shortening.failure &&
      readFailure(
        this.shortening.failure.error,
        hoursText(
          locale,
          this.dates.kind && this.dates.kind !== "holiday"
            ? "hours.leave_dates_failed"
            : "hours.leave_load_failed",
        ),
      );
    const error =
      !this.attempted || !this.invalid
        ? ""
        : this.lastDay && isCalendarDate(this.lastDay)
          ? hoursText(locale, "hours.leave_outside", { dates })
          : hoursText(locale, "attendance.date_required");
    return html`<wt-input
        type="date"
        name="lastDay"
        required
        .label=${hoursText(locale, "hours.leave_last")}
        .badInputMessage=${hoursText(locale, "attendance.date_required")}
        .value=${this.lastDay}
        .error=${error}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          select(event.detail.value);
        }}
      ></wt-input>
      ${failure ? firstReadNotice(failure.unreachable ? "unreachable" : { failed: failure.message }, readStateCopy(locale), () => select(this.lastDay!), true) : null}
      ${this.summary(locale, cardYear, todayLabel)}`;
  }

  summary(locale: string, cardYear: number, todayLabel: string, cancel = false) {
    const choice = cancel ? this.cancellation : this.shortening;
    if (!this.dates.kind || this.dates.kind === "holiday")
      return holidayPreview(choice?.preview ?? [], cardYear, locale, todayLabel);
    if (!choice?.edit || choice.conflict) return null;
    const { startsOn, endsOn, lastDay } = choice.edit;
    const from = lastDay ? nextDate(lastDay) : startsOn;
    const days = 1 + (Date.parse(endsOn) - Date.parse(from)) / 86_400_000;
    const label = hoursText(locale, "hours.leave_released", {
      dates: bookingDates(from, endsOn, locale),
    });
    return html`<wt-sum-lines
      .label=${hoursText(locale, `hours.change_${this.dates.kind}_title`)}
      .lines=${[{ label, value: holidayDaysText(locale, days) }]}
    ></wt-sum-lines>`;
  }

  get lastDay() {
    return this.shortening.lastDay;
  }

  get reading() {
    return this.shortening.reading;
  }

  get invalid() {
    const day = this.lastDay;
    return !day || !isCalendarDate(day) || day < this.dates.startsOn || day > this.dates.endsOn;
  }

  get edit() {
    return (this.cancellation ?? this.shortening).edit;
  }

  get conflict() {
    return (this.cancellation ?? this.shortening).conflict === true;
  }

  get preview() {
    return (this.cancellation ?? this.shortening).preview;
  }

  back() {
    this.cancellation = undefined;
  }

  async select(lastDay: string | null) {
    const selection: Selection = { lastDay };
    const { startsOn, endsOn } = this.dates;
    if (lastDay === null) this.cancellation = selection;
    else {
      this.shortening = selection;
      if (this.invalid || lastDay === endsOn) return;
    }
    selection.reading = "pending";
    try {
      const result = await this.read(lastDay).catch(async (error: unknown) => {
        // A shorter booking can put a locally valid last day outside the saved range.
        if (lastDay === null || codeOf(error) !== "management.request_invalid") throw error;
        const latest = await this.read();
        if (latest.startsOn === startsOn && latest.endsOn === endsOn) throw error;
        return latest;
      });
      selection.conflict = result.startsOn !== startsOn || result.endsOn !== endsOn;
      if (!selection.conflict) selection.preview = result.preview;
    } catch (error) {
      if (lastDay !== null && selection !== this.shortening) return;
      if (codeOf(error) !== "absence.not_found") {
        selection.reading = "failed";
        selection.failure = { error };
        throw error;
      }
      selection.conflict = true;
    }
    selection.reading = undefined;
    selection.edit = { startsOn, endsOn, lastDay, changeId: crypto.randomUUID() };
  }
}

@customElement("wt-change-leave")
export class ChangeLeave extends LitElement {
  static override styles = [
    firstReadNoticeStyles,
    css`
      wt-modal > div {
        display: grid;
        gap: var(--wt-space-5);
      }
    `,
  ];
  @property({ attribute: false }) booking!: Dates & { displayName: string };
  @property({ attribute: false }) read!: ConstructorParameters<typeof LeaveDraft>[1];
  @property({ attribute: false }) save!: (edit: NonNullable<LeaveDraft["edit"]>) => Promise<void>;
  @state() private conflict = false;
  @state() private asking = false;
  @state() private busy: false | "cancel" | "reload" | "save" = false;
  @state() private error = "";
  @property() locale!: string;
  @property({ type: Number }) cardYear!: number;
  @property() todayLabel!: string;
  private draft!: LeaveDraft;
  private scope?: DraftScope<string>;
  private coordinator?: LeaveCoordinator;

  override connectedCallback() {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback() {
    this.scope?.dispose();
    this.scope = undefined;
    super.disconnectedCallback();
  }

  protected override willUpdate() {
    if (!this.isConnected || this.scope) return;
    this.draft ??= new LeaveDraft(this.booking, this.read);
    const { scope, coordinator } = draftScopeFor<string>(this, {
      id: this,
      current: () => this.draft.lastDay!,
      snapshot: (value) => value,
      equal: (a, b) => a === b,
      restore: () => {
        this.draft = new LeaveDraft(this.booking, this.read);
        this.requestUpdate();
      },
    });
    this.scope = scope;
    this.coordinator = coordinator;
    scope.commit(this.booking.endsOn);
  }

  private readonly beforeClose = async (reason: LeaveReason) =>
    !this.busy &&
    (!this.coordinator ||
      (await this.coordinator.request({ scopes: [this], reason, proceed() {} })) === "proceeded");

  private readonly select = async (day: string | null) => {
    this.error = "";
    if (day === null) this.busy = "cancel";
    const preview = this.draft.select(day);
    this.scope?.changed();
    this.requestUpdate();
    try {
      await preview;
      if (this.draft.conflict) this.conflict = true;
      if (day === null) this.asking = true;
    } catch (error) {
      if (day === null) {
        this.draft.back();
        this.error = codeMessage(codeOf(error), this.locale);
      }
    } finally {
      if (day === null) this.busy = false;
      this.requestUpdate();
    }
  };

  get submitting() {
    return this.busy === "save";
  }

  private async reload() {
    this.busy = "reload";
    this.error = "";
    try {
      const current = await this.read();
      this.booking = { ...this.booking, ...current };
      this.draft = new LeaveDraft(this.booking, this.read);
      this.scope?.commit(current.endsOn);
      this.asking = false;
      this.conflict = false;
      this.busy = false;
      await this.updateComplete;
      this.renderRoot.querySelector("wt-modal")!.focusHeading();
    } catch (error) {
      if (codeOf(error) !== "absence.not_found") {
        this.error = codeMessage(codeOf(error), this.locale);
        return;
      }
      this.scope?.commit(this.draft.lastDay!);
      this.asking = false;
      this.busy = false;
      await this.updateComplete;
      await this.renderRoot.querySelector("wt-modal")!.requestClose("navigation");
    } finally {
      this.busy = false;
    }
  }

  private async submit() {
    if (!this.asking && this.draft.invalid) {
      this.draft.attempted = true;
      this.requestUpdate();
      await this.updateComplete;
      this.renderRoot.querySelector("wt-input")?.focus();
      return;
    }
    const edit = this.draft.edit;
    if (!edit || this.busy) return;
    this.busy = "save";
    this.error = "";
    try {
      await this.save(edit);
      this.scope?.commit(this.draft.lastDay!);
    } catch (error) {
      const code = codeOf(error);
      if (code === "absence.changed" || code === "absence.not_found") this.conflict = true;
      else this.error = codeMessage(code, this.locale);
      return;
    } finally {
      this.busy = false;
    }
    this.dispatchEvent(new CustomEvent("saved", { detail: edit }));
  }

  override render() {
    const { displayName, startsOn, endsOn, kind = "holiday" } = this.booking;
    const n = 1 + (Date.parse(endsOn) - Date.parse(startsOn)) / 86_400_000;
    const cancel = hoursText(this.locale, n === 1 ? "hours.leave_one" : "hours.leave_all", {
      n: String(n),
    });
    const refusal =
      this.error || (this.conflict ? hoursText(this.locale, "hours.leave_conflict") : "");
    const reload = this.conflict
      ? html`<wt-button
          data-reload
          slot="cancel"
          variant="secondary"
          ?loading=${this.busy === "reload"}
          ?disabled=${this.busy && this.busy !== "reload"}
          @click=${this.reload}
          >${contractsText("reload")}</wt-button
        >`
      : null;
    const action = saveActionState(this.scope);
    const saving = this.busy === "save" && !this.asking;
    const back = hoursText(this.locale, "hours.leave_back");
    const close = (e: Event) =>
      (e.currentTarget as HTMLElement).closest("wt-modal")!.requestClose("navigation");
    return html`<wt-modal
        open
        size="compact"
        heading=${hoursText(this.locale, kind === "holiday" ? "hours.leave_title" : `hours.change_${kind}_title`)}
        description-subtitle
        .description=${displayName + " · " + bookingDates(startsOn, endsOn, this.locale)}
        .dismissible=${!this.busy}
        .beforeClose=${this.beforeClose}
      >
        <div
          ?inert=${this.busy}
          @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.shadowRoot!.querySelector("[data-save]"))}
        >
          ${this.draft.fields(this.locale, this.cardYear, this.todayLabel, this.select)}
        </div>
        <wt-form-actions slot="footer" .error=${this.asking ? "" : refusal}>
          <wt-button slot="cancel" variant="secondary" ?disabled=${this.busy} @click=${close}
            >${back}</wt-button
          >
          ${this.asking ? null : reload}
          <wt-button
            slot="cancel"
            variant="danger"
            ?loading=${this.busy === "cancel"}
            ?disabled=${this.busy && this.busy !== "cancel"}
            @click=${() => this.select(null)}
            >${cancel}…</wt-button
          >
          ${n === 1 ? null : html`<wt-button data-save ?loading=${this.draft.reading === "pending" || saving} variant=${action.variant} ?disabled=${(this.busy && !saving) || action.unchanged || this.draft.reading === "failed" || (this.draft.invalid && this.draft.attempted)} @click=${this.submit}>${hoursText(this.locale, "attendance.save")}</wt-button>`}
        </wt-form-actions>
      </wt-modal>
      ${
        this.asking
          ? html`<wt-modal
              open
              size="compact"
              .dismissible=${!this.busy}
              heading=${hoursText(this.locale, kind === "holiday" ? "hours.leave_question" : `hours.change_${kind}_question`, { person: displayName.split(" ")[0]! })}
              @wt-close=${(e: Event) => {
                e.stopPropagation();
                this.draft.back();
                this.asking = false;
                this.error = "";
              }}
            >
              <div>${this.draft.summary(this.locale, this.cardYear, this.todayLabel, true)}</div>
              <wt-form-actions slot="footer" .error=${refusal}>
                <wt-button slot="cancel" variant="secondary" ?disabled=${this.busy} @click=${close}
                  >${back}</wt-button
                >
                ${reload}
                <wt-button
                  variant="danger"
                  ?disabled=${this.busy === "reload" || !this.draft.edit}
                  ?loading=${this.busy === "save"}
                  @click=${this.submit}
                  >${cancel}</wt-button
                >
              </wt-form-actions>
            </wt-modal>`
          : null
      }`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "wt-change-leave": ChangeLeave;
  }
}
