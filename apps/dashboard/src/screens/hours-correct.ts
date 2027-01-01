import { html, nothing, type LitElement, type TemplateResult } from "lit";
import {
  draftScopeFor,
  focusFirstInvalid,
  submitOnEnter,
  saveActionState,
  EMPTY_REQUIRED,
  FormFeedback,
  type LeaveReason,
} from "@waitron/ui";
import { formatDayLength, isCalendarDate } from "@waitron/shared";
import { holidayDaysText, hoursText } from "@waitron/dashboard-modules/hours-ui";
import type { PersonHoursTotals } from "@waitron/dashboard-modules";
import type { BalanceEdit } from "../api/hours.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import "@waitron/ui/src/components/wt-input.js";

type Run = PersonHoursTotals["runs"][number];

export class BalanceWindow {
  private draft;
  private feedback;
  private stale = false;
  private reason = "";
  private date = "";
  private minutes: string;
  private rows: { year?: number; from: number | null; value: string; id: string }[];

  constructor(
    private host: LitElement,
    private run: Run,
    private days: boolean,
    private today: string,
    private opener: HTMLElement,
    private close: () => void,
    private submit: (body: BalanceEdit) => void,
  ) {
    this.feedback = new FormFeedback(host);
    const h = run.holidays;
    const time = Math.abs(run.owed.totalMinutes);
    this.minutes = String(time % 60);
    const amounts = Object.entries(run.correctionDays!).map(
      ([year, n]) => [Number(year), n] as const,
    );
    this.rows = days
      ? amounts.map(([year, n]) => ({
          year,
          from: h.unknown === year ? null : n,
          value: h.unknown === year ? "" : String(n),
          id: crypto.randomUUID(),
        }))
      : [{ from: time, value: String(Math.floor(time / 60)), id: crypto.randomUUID() }];
    this.draft = draftScopeFor(host, {
      id: this,
      current: () =>
        JSON.stringify([this.rows.map((r) => r.value), this.minutes, this.date, this.reason]),
      snapshot: (v) => v,
      equal: (a, b) => a === b,
      restore: close,
    });
  }

  refuse() {
    this.stale = true;
  }
  refresh(data: PersonHoursTotals) {
    if (!this.stale) return;
    const run = data.runs.find((r) => r.employmentIds.at(-1) === this.run.employmentIds.at(-1));
    if (!run?.correctionDays || run.holidays.year !== this.run.holidays.year) return;
    if (!this.days && run.owed.totalMinutes < 0 !== this.run.owed.totalMinutes < 0) return;
    for (const row of this.rows) {
      if (row.year === undefined) row.from = Math.abs(run.owed.totalMinutes);
      else {
        const from = run.holidays.unknown === row.year ? null : run.correctionDays[row.year]!;
        if (row.value === String(row.from ?? "")) row.value = String(from ?? "");
        row.from = from;
      }
      row.id = crypto.randomUUID();
    }
    this.today = data.today;
    this.run = run;
    this.stale = false;
  }

  dispose() {
    const modal =
      this.host.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-modal"]>(
        "wt-modal[data-balance]",
      );
    if (modal) modal.open = false;
    this.draft.scope.dispose();
  }

  render(busy: boolean, error?: string, readFailure?: TemplateResult) {
    const locale = currentLocale();
    const text = hoursText.bind(null, locale);
    const { owed, holidays, employmentIds } = this.run;
    const short = owed.totalMinutes < 0;
    const time = (n: number) => formatDayLength(n, locale);
    const days = holidayDaysText.bind(null, locale);
    const show = this.feedback.attempted;
    const change = (set: (value: string) => void) => (event: CustomEvent<{ value: string }>) => {
      set(event.detail.value);
      for (const row of this.rows) row.id = crypto.randomUUID();
      this.draft.scope.changed();
      this.host.requestUpdate();
    };
    const corrections = this.rows
      .filter((row) => row.from !== null || row.value !== "")
      .map(({ id, year, from, value }) => {
        const to = this.days ? Number(value) : Number(value) * 60 + Number(this.minutes);
        const side = this.days
          ? ("holidays" as const)
          : short
            ? ("make_up" as const)
            : ("time_off" as const);
        return {
          id,
          side,
          from,
          to,
          holidayYear: year,
          takeBy:
            side === "time_off" &&
            (!this.run.ending || this.run.ending >= this.today) &&
            to > Math.abs(owed.totalMinutes)
              ? this.date
              : undefined,
        };
      });
    const changed = corrections.some((row) => row.from !== row.to);
    const dated = corrections[0]?.takeBy !== undefined;
    const valid = (value: string, year?: number) =>
      value !== "" &&
      Number.isSafeInteger(Number(value)) &&
      (year === holidays.year ||
        Number(value) >= 0 ||
        (year !== undefined && Number(value) === this.run.correctionDays![year]));
    const minutesOK =
      Number.isSafeInteger(Number(this.minutes)) &&
      Number(this.minutes) >= 0 &&
      Number(this.minutes) < 60;
    const reason = this.reason.trim();
    const ok =
      reason &&
      (!dated || isCalendarDate(this.date)) &&
      minutesOK &&
      this.rows.every(
        (row) => (row.from === null && row.value === "") || valid(row.value, row.year),
      ) &&
      corrections.every((c) => Number.isSafeInteger(c.to));
    const save = () => {
      this.feedback.press();
      if (!ok) {
        void this.host.updateComplete.then(() => {
          const modal = this.host.shadowRoot?.querySelector("[data-balance]");
          if (modal) void focusFirstInvalid(modal);
        });
        return;
      }
      if (!changed || busy || this.stale) return;
      this.submit({
        employmentId: employmentIds.at(-1)!,
        seen: { totalMinutes: owed.totalMinutes, holidaysLeft: holidays.left },
        reason,
        corrections,
      });
    };
    const beforeClose = async (reason: LeaveReason) =>
      !busy &&
      (!this.draft.coordinator ||
        (await this.draft.coordinator.request({ scopes: [this], reason, proceed() {} })) ===
          "proceeded");
    const field = (
      label: string,
      value: string,
      set: (v: string) => void,
      minutes = false,
      year?: number,
      optional = false,
    ) => {
      const currentYear = year === holidays.year;
      const invalid = minutes ? !minutesOK : !((optional && !value) || valid(value, year));
      const message = minutes
        ? "hours.whole_minutes"
        : currentYear
          ? "hours.whole_number"
          : "hours.whole_nonnegative";
      return html`<wt-number-stepper
        .label=${label}
        .value=${value}
        .min=${currentYear ? Number.MIN_SAFE_INTEGER : 0}
        .max=${minutes ? 59 : null}
        unit=${this.days ? text("hours.calendar_days") : minutes ? "min" : "h"}
        ?required=${!minutes && !optional}
        .disabled=${busy}
        .decreaseLabel=${(label: string) => fill("action.decrease", { label })}
        .increaseLabel=${(label: string) => fill("action.increase", { label })}
        .error=${show && invalid ? (value ? text(message) : EMPTY_REQUIRED) : ""}
        @wt-change=${change(set)}
      ></wt-number-stepper>`;
    };
    return html`<wt-modal
      data-balance
      open
      size="compact"
      .opener=${this.opener}
      .heading=${text(this.days ? "hours.correct_days" : short ? "hours.correct_short" : "hours.correct_time")}
      .dismissible=${!busy}
      .beforeClose=${beforeClose}
      @wt-close=${this.close}
    >
      <div
        class="payroll-fields"
        @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.host.shadowRoot!.querySelector<HTMLElement>("[data-balance] wt-button:not([slot])"))}
      >
        ${
          !this.days
            ? html`<div>
                <div class="muted">${text(short ? "hours.total_today" : "hours.owed_today")}</div>
                ${time(Math.abs(owed.totalMinutes))}
              </div>`
            : html`<div>
                <div class="muted">${text("hours.holiday_left")}</div>
                ${holidays.unknown !== holidays.year ? days(holidays.left) : "—"}
              </div>`
        }
        ${readFailure}
        ${this.rows.map((row) => {
          const label = this.days
            ? text("hours.days_left_of", {
                year: String(row.year),
              })
            : text("hours.new_total");
          const total = field(
            label,
            row.value,
            (v) => (row.value = v),
            false,
            row.year,
            row.from === null,
          );
          const delta = (this.days ? Number(row.value) : corrections[0]!.to) - Number(row.from);
          return html`${this.days ? total : html`<div class="payroll-duration">${total}${field(text("hours.pay_minutes"), this.minutes, (v) => (this.minutes = v), true)}</div>`}
          ${
            (row.from !== null || row.year !== holidays.year) &&
            (!this.days || delta !== 0) &&
            valid(row.value, row.year) &&
            minutesOK
              ? html`<div>
                  <div class="muted">${text("hours.change")}</div>
                  ${delta > 0 ? "+" : ""}${this.days ? days(delta) : time(delta)}
                </div>`
              : nothing
          }`;
        })}
        ${dated ? html`<wt-input type="date" required .badInputMessage=${text("attendance.date_required")} .label=${text("hours.take_by")} .value=${this.date} .disabled=${busy} .error=${show && !isCalendarDate(this.date) ? EMPTY_REQUIRED : ""} @wt-change=${change((v) => (this.date = v))}></wt-input>` : nothing}
        <wt-input
          data-reason
          required
          .label=${text("attendance.reason")}
          .value=${this.reason}
          .disabled=${busy}
          .error=${show && !reason ? EMPTY_REQUIRED : ""}
          @wt-change=${change((v) => (this.reason = v))}
        ></wt-input>
      </div>
      <wt-form-actions slot="footer" .error=${error ?? ""}>
        <wt-button slot="cancel" variant="secondary" .disabled=${busy} @click=${this.close}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          variant=${saveActionState({ isDirty: () => changed }).variant}
          .loading=${busy}
          .disabled=${busy || this.stale || !changed || (show && !ok)}
          @click=${save}
          >${t("action.save")}</wt-button
        >
      </wt-form-actions></wt-modal
    >`;
  }
}
