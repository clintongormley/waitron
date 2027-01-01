import { html, nothing, type LitElement, type TemplateResult } from "lit";
import { EMPTY_REQUIRED, FormFeedback, draftScopeFor, type LeaveReason } from "@waitron/ui";
import type { PersonHoursTotals } from "@waitron/dashboard-modules";
import {
  hoursText,
  owedToday,
  paidHoursWarning,
  payrollPreview,
} from "@waitron/dashboard-modules/hours-ui";
import {
  formatDateRange,
  formatDayLength,
  formatMoney,
  centsToDecimal,
  formatMonthName,
} from "@waitron/shared";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { PayrollAddition } from "../api/hours.js";
import "@waitron/ui/src/components/wt-number-stepper.js";

import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-sum-lines.js";

type Totals = PersonHoursTotals["runs"][number];
type Run = Pick<
  Totals,
  "employmentIds" | "prices" | "countFrom" | "paidYear" | "payrollFullTime"
> & {
  holidays: Pick<Totals["holidays"], "year" | "left" | "unknown">;
  owed: Pick<Totals["owed"], "totalMinutes" | "monthEnd"> & {
    question: { minutes: number } | null;
    forPayroll: Pick<Totals["owed"]["forPayroll"], "mostMinutes" | "startMinutes" | "entries">;
  };
};

export class PayrollWindow {
  private draft: ReturnType<typeof draftScopeFor<string>>;
  private feedback: FormFeedback;
  private days?: string;
  private hours: string;
  private minutes: string;
  private id = crypto.randomUUID();

  constructor(
    private host: LitElement,
    private run: Run,
    private period: NonNullable<PersonHoursTotals["payroll"]> & { ended: boolean },
    private answersQuestion: boolean,
    private opener: HTMLElement,
    private close: () => void,
    private submit: (body: PayrollAddition) => void,
  ) {
    this.feedback = new FormFeedback(host);
    const start = answersQuestion ? run.owed.question!.minutes : run.owed.forPayroll.startMinutes;
    this.hours = String(Math.floor(start / 60));
    this.minutes = String(start % 60);
    if (
      (period.ended || period.payableDuringContract) &&
      (run.holidays.unknown !== null || run.holidays.left > 0)
    )
      this.days = run.holidays.unknown === null ? String(Math.max(0, run.holidays.left)) : "";
    this.draft = draftScopeFor(host, {
      id: this,
      current: () => [this.hours, this.minutes, this.days].join("/"),
      snapshot: (v) => v,
      equal: (a, b) => a === b,
      restore: close,
    });
  }

  private stale?: "changed" | "closed";

  refuse(reason: "changed" | "closed") {
    this.stale = reason;
  }

  refresh(data: PersonHoursTotals) {
    if (this.stale !== "changed" || data.payroll?.month !== this.period.month) return;
    const run = data.runs.find((r) => r.employmentIds.at(-1) === this.run.employmentIds.at(-1));
    if (!run) return;
    this.run = run;
    if (!run.owed.forPayroll.mostMinutes) this.hours = this.minutes = "0";
    if (this.answersQuestion && !run.owed.question) return;
    this.id = crypto.randomUUID();
    this.stale = undefined;
  }

  dispose() {
    const modal =
      this.host.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-modal"]>(
        "wt-modal[data-payroll]",
      );
    if (modal) modal.open = false;
    this.draft.scope.dispose();
  }

  render(busy: boolean, error?: string, readFailure?: TemplateResult) {
    const locale = currentLocale();
    const text = hoursText.bind(null, locale);
    const time = (n: number) => formatDayLength(n, locale);
    const money = (n: number) => formatMoney(String(centsToDecimal(n)), locale);
    const { owed, holidays, employmentIds, prices } = this.run;
    const max = owed.forPayroll.mostMinutes;
    const workedMinutes = Number(this.hours) * 60 + Number(this.minutes);
    const holidayDays = Number(this.days ?? 0);
    const validDays =
      this.days === undefined ||
      (this.days !== "" &&
        Number.isSafeInteger(holidayDays) &&
        holidayDays >= (max > 0 ? 0 : 1) &&
        holidayDays <= Math.max(0, holidays.left));
    const wholeHours =
      this.hours !== "" && Number.isSafeInteger(Number(this.hours)) && Number(this.hours) >= 0;
    const validHours =
      wholeHours &&
      Number.isSafeInteger(Number(this.minutes)) &&
      Number(this.minutes) >= 0 &&
      Number(this.minutes) < 60 &&
      Number.isSafeInteger(workedMinutes) &&
      (workedMinutes > 0 || (!this.answersQuestion && holidayDays > 0)) &&
      workedMinutes <= max;
    const valid = !this.stale && validDays && validHours;
    const { paidYear, payrollFullTime } = this.run;
    const hoursLabel = payrollFullTime === false ? "hours.pay_part" : "hours.pay_hours";
    const { removed, added, fullTimeMinutes } = payrollPreview(
      owed.forPayroll.entries,
      validHours ? workedMinutes : 0,
      this.answersQuestion,
      paidYear?.year,
    );
    const warning =
      paidYear && fullTimeMinutes > 0 ? paidHoursWarning(paidYear, locale, added) : nothing;
    const rate = prices?.extraHourCents;
    const beforeClose = async (reason: LeaveReason) =>
      !busy &&
      (!this.draft.coordinator ||
        (await this.draft.coordinator.request({ scopes: [this], reason, proceed() {} })) ===
          "proceeded");
    const dayLimit = Math.max(0, holidays.left);
    const dayError = validDays
      ? ""
      : max === 0 && holidayDays === 0 && this.days !== ""
        ? text("hours.pay_min_day")
        : this.days === ""
          ? EMPTY_REQUIRED
          : text("hours.pay_day_limit", {
              days: text(dayLimit === 1 ? "hours.one_day" : "hours.many_days", {
                n: String(dayLimit),
              }),
            });
    const field = (key: "hours" | "minutes" | "days") =>
      html`<wt-number-stepper
        .label=${text(key === "days" ? "hours.pay_days" : key === "hours" ? hoursLabel : "hours.pay_minutes")}
        .decreaseLabel=${(label: string) => fill("action.decrease", { label })}
        .increaseLabel=${(label: string) => fill("action.increase", { label })}
        .error=${!this.feedback.attempted ? "" : key === "days" ? dayError : !validHours && key === (Number(this.hours) > Math.floor(max / 60) || !wholeHours ? "hours" : "minutes") ? text("hours.pay_range", { time: time(max) }) : ""}
        unit=${key === "days" ? text("hours.calendar_days") : key === "hours" ? "h" : "min"}
        .value=${this[key]}
        ?required=${key !== "minutes"}
        min="0"
        max=${key === "days" ? dayLimit : key === "hours" ? Math.floor(max / 60) : 59}
        ?disabled=${busy}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          if (this[key] === event.detail.value) return;
          this[key] = event.detail.value;
          this.id = crypto.randomUUID();
          this.draft.scope.changed();
          this.host.requestUpdate();
        }}
      ></wt-number-stepper>`;
    const save = () => {
      if (busy || this.stale) return;
      this.feedback.press();
      if (!valid) return;
      this.submit({
        id: this.id,
        employmentId: employmentIds.at(-1)!,
        month: this.period.month,
        workedMinutes,
        holidayDays,
        answersQuestion: this.answersQuestion,
        seen: { totalMinutes: owed.totalMinutes, holidaysLeft: holidays.left },
      });
    };
    const dayRate = prices?.holidayDayCents;
    const lines: { label: string; value: string }[] = [];
    let gross = 0;
    const addLine = (
      key: "hours.pay_rate" | "hours.pay_day_rate",
      amount: string,
      price: number,
      cents: number,
    ) => {
      lines.push({
        label: text(key, { time: amount, price: money(price) }),
        value: money(cents),
      });
      gross += cents;
    };
    if (valid && typeof rate === "number" && workedMinutes)
      addLine("hours.pay_rate", time(workedMinutes), rate, Math.round((rate * workedMinutes) / 60));
    if (valid && typeof dayRate === "number" && holidayDays)
      addLine(
        "hours.pay_day_rate",
        text(holidayDays === 1 ? "hours.one_day" : "hours.many_days", { n: String(holidayDays) }),
        dayRate,
        dayRate * holidayDays,
      );
    const totalLabel = text(
      workedMinutes && rate === null
        ? "hours.pay_days"
        : holidayDays && dayRate === null
          ? hoursLabel
          : "hours.pay_gross",
    );
    return html`<wt-modal
      data-payroll
      open
      size="compact"
      .opener=${this.opener}
      .heading=${text("hours.pay_title", { month: formatMonthName(Number(this.period.month.slice(5)), locale) })}
      .dismissible=${!busy}
      .beforeClose=${beforeClose}
      @wt-close=${this.close}
    >
      <div class="payroll-fields">
        <div>
          <div class="muted">${text("hours.owed_today")}</div>
          ${this.days === undefined ? time(owed.totalMinutes) : owedToday(owed.totalMinutes, holidays, locale) || time(owed.totalMinutes)}
        </div>
        ${
          owed.monthEnd
            ? html`<div>
                <div class="muted">${text("hours.pay_left_end")}</div>
                ${time(owed.monthEnd.totalMinutes)}
              </div>`
            : nothing
        }
        ${readFailure}
        ${max > 0 ? html`<div class="payroll-duration">${field("hours")}${field("minutes")}</div>` : nothing}
        ${removed !== workedMinutes && validHours ? html`<div class="muted">${text("hours.pay_conversion", { worked: time(workedMinutes), removed: time(removed) })}</div>` : nothing}
        ${this.days !== undefined ? field("days") : nothing}
        ${this.days !== undefined && holidays.unknown !== null ? html`<div class="muted">${text("hours.holiday_unknown", { year: String(holidays.unknown), date: formatDateRange(this.run.countFrom, this.run.countFrom, locale) })}</div>` : nothing}
        ${
          lines.length
            ? html`<wt-sum-lines
                  .label=${totalLabel}
                  .lines=${lines}
                  .totalLabel=${totalLabel}
                  .total=${money(gross)}
                ></wt-sum-lines>
                ${warning}
                <div class="muted">
                  ${text("hours.pay_estimate")}${this.period.ended ? ". " + text("hours.settlement") : ""}
                </div>`
            : html`${warning}${this.period.ended ? html`<div class="muted">${text("hours.settlement")}</div>` : nothing}`
        }
      </div>
      <wt-form-actions slot="footer" .error=${error ?? ""}>
        <wt-button slot="cancel" variant="secondary" .disabled=${busy} @click=${this.close}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          variant="primary"
          .disabled=${busy || !!this.stale || (this.feedback.attempted && !valid)}
          .loading=${busy}
          @click=${save}
          >${t("action.save")}</wt-button
        >
      </wt-form-actions></wt-modal
    >`;
  }
}
