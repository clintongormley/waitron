import { html, nothing, type LitElement, type TemplateResult } from "lit";
import { draftScopeFor, EMPTY_REQUIRED, FormFeedback, type LeaveReason } from "@waitron/ui";
import { formatDayLength, isCalendarDate } from "@waitron/shared";
import { hoursText } from "@waitron/dashboard-modules/hours-ui";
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
    private opener: HTMLElement,
    private close: () => void,
    private submit: (body: BalanceEdit) => void,
  ) {
    this.feedback = new FormFeedback(host);
    const h = run.holidays;
    const time = Math.abs(run.owed.totalMinutes);
    this.minutes = String(time % 60);
    const amounts = new Map(h.earlier.map((row) => [row.year, row.days]));
    if (h.unknown !== null) amounts.set(h.unknown, 0);
    amounts.set(h.year, h.left - h.earlier.reduce((sum, row) => sum + row.days, 0));
    this.rows = days
      ? Array.from(amounts, ([year, n]) => ({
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
    const show = this.feedback.attempted;
    const change = (set: (value: string) => void) => (event: CustomEvent<{ value: string }>) => {
      set(event.detail.value);
      for (const row of this.rows) row.id = crypto.randomUUID();
      this.draft.scope.changed();
      this.host.requestUpdate();
    };
    const corrections = this.rows.map(({ id, year, from, value }) => {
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
        takeBy: side === "time_off" && to > Math.abs(owed.totalMinutes) ? this.date : undefined,
      };
    });
    const dated = corrections[0]!.takeBy !== undefined;
    const valid = (value: string) =>
      value !== "" && Number.isSafeInteger(Number(value)) && (this.days || Number(value) >= 0);
    const minutesOK =
      Number.isSafeInteger(Number(this.minutes)) &&
      Number(this.minutes) >= 0 &&
      Number(this.minutes) < 60;
    const reason = this.reason.trim();
    const ok =
      reason &&
      (!dated || isCalendarDate(this.date)) &&
      minutesOK &&
      this.rows.every((row) => valid(row.value)) &&
      corrections.every((c) => Number.isSafeInteger(c.to));
    const save = () => {
      this.feedback.press();
      if (!ok || busy || this.stale) return;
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
    const field = (label: string, value: string, set: (v: string) => void, minutes = false) =>
      html`<wt-number-stepper
        .label=${label}
        .value=${value}
        .min=${this.days ? Number.MIN_SAFE_INTEGER : 0}
        .max=${minutes ? 59 : null}
        unit=${this.days ? text("hours.calendar_days") : minutes ? "min" : "h"}
        ?required=${!minutes}
        .disabled=${busy}
        .decreaseLabel=${(label: string) => fill("action.decrease", { label })}
        .increaseLabel=${(label: string) => fill("action.increase", { label })}
        .error=${show && !(minutes ? minutesOK : valid(value)) ? EMPTY_REQUIRED : ""}
        @wt-change=${change(set)}
      ></wt-number-stepper>`;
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
      <div class="payroll-fields">
        ${
          !this.days
            ? html`<div>
                <div class="muted">${text(short ? "hours.total_today" : "hours.owed_today")}</div>
                ${time(Math.abs(owed.totalMinutes))}
              </div>`
            : nothing
        }
        ${readFailure}
        ${this.rows.map((row, index) => {
          const label =
            this.days && this.rows.length > 1
              ? text(row.year === holidays.year ? "hours.holiday_for" : "hours.holiday_from", {
                  year: String(row.year),
                })
              : text("hours.new_total");
          const total = field(label, row.value, (v) => (row.value = v));
          const delta = corrections[index]!.to - Number(row.from);
          return html`${this.days ? total : html`<div class="payroll-duration">${total}${field(text("hours.pay_minutes"), this.minutes, (v) => (this.minutes = v), true)}</div>`}
          ${
            row.from !== null && valid(row.value) && minutesOK
              ? html`<div>
                  <div class="muted">${text("hours.change")}</div>
                  ${delta > 0 ? "+" : ""}${this.days ? text(Math.abs(delta) === 1 ? "hours.one_day" : "hours.many_days", { n: String(delta) }) : time(delta)}
                </div>`
              : nothing
          }`;
        })}
        ${dated ? html`<wt-input type="date" required .label=${text("hours.take_by")} .value=${this.date} .disabled=${busy} .error=${show && !isCalendarDate(this.date) ? EMPTY_REQUIRED : ""} @wt-change=${change((v) => (this.date = v))}></wt-input>` : nothing}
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
          variant="primary"
          .loading=${busy}
          .disabled=${busy || this.stale || (show && !ok)}
          @click=${save}
          >${t("action.save")}</wt-button
        >
      </wt-form-actions></wt-modal
    >`;
  }
}
