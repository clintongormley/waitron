import { BalanceWindow } from "./hours-correct.js";
import { divertToPhone } from "@waitron/ui/src/phone-action.js";
import { pageToast } from "../widgets/page-toast.js";
import { PayrollWindow } from "./hours-payroll.js";
import {
  personTotalsModal,
  personTotalsFailure,
  watchPersonTotals,
} from "../widgets/hours-balance.js";
import { monthlyClose } from "./attendance-corrections-screen-close.js";
import { html, nothing, type LitElement, type TemplateResult } from "lit";
import { QueryController, type LiveData } from "@waitron/dashboard-kit";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { bookingDates, totalsContent, hoursText } from "@waitron/dashboard-modules/hours-ui";
import { contractHref } from "@waitron/dashboard-modules";
import type { HoursTotals, ManagerHours, PersonHoursTotals } from "@waitron/dashboard-modules";
import { formatMonthTitle, calendarDateKey, isCalendarDate } from "@waitron/shared";
import {
  formMessage,
  saveFile,
  DialogEntryHistory,
  periodStepper,
  type UrlStateController,
  navigationGuardFor,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-tabs.js";
import type { HoursApi } from "../api/hours.js";
import { currentLocale, t } from "../i18n/t.js";
import { clearedDayAddress } from "../navigation.js";
import { wholeMonth, periodLabelCandidates } from "../hours-format.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { dashboardReadNotice } from "../widgets/dashboard-read-notice.js";
import { personTotalsTitle, totalsTable } from "./hours-totals.js";

export class HoursTabs {
  #month?: string | null;
  #downloading = false;
  #downloadFailure?: { error: unknown };
  #closed = false;
  payrollButton() {
    return html`<wt-button
      data-payroll
      variant="secondary"
      .disabled=${!this.#data || this.#queries.failing("totals")}
      .loading=${this.#downloading}
      @click=${() => void this.#download()}
      >${this.#closed ? t("hours.payroll") : t("hours.payroll_open")}</wt-button
    >`;
  }

  async #download() {
    if (!this.#data || this.#downloading || divertToPhone()) return;
    const month = this.#month ?? this.#data.today.slice(0, 7);
    const request = this.host.request;
    this.#downloading = true;
    this.#downloadFailure = undefined;
    this.host.requestUpdate();
    try {
      const file = await this.#api!.payroll(month);
      if (this.host.isConnected && request === this.host.request)
        saveFile(file, `payroll-${month}.xlsx`);
    } catch (error) {
      if (request === this.host.request) this.#downloadFailure = { error };
    } finally {
      this.#downloading = false;
      this.host.requestUpdate();
    }
  }
  #payroll?: PayrollWindow | BalanceWindow;
  #leaveEntry: DialogEntryHistory;
  #leaveOpener?: { button: HTMLElement; year: number };
  #leave?: { id: string; year: number; booking?: Awaited<ReturnType<HoursApi["readLeave"]>> };
  #notice = "";
  navigationScopes(): object[] {
    const editor = this.host.shadowRoot?.querySelector("wt-change-leave");
    if (editor) return [editor];
    return this.#payroll ? [this.#payroll] : [];
  }
  #person?: PersonHoursTotals;
  #personKey = "";
  #choice: { busy: boolean; saved?: boolean; error?: string } = { busy: false };
  #totalsEntry: DialogEntryHistory;
  #totalsOpener: HTMLElement | null = null;
  #today?: string;
  #data?: HoursTotals;
  #queries: QueryController;
  #loading: FirstListRead;
  #personLoading: FirstListRead;
  #api?: HoursApi;

  constructor(
    private host: LitElement & { liveData?: LiveData; request: unknown },
    private url: UrlStateController,
    private restore: () => void,
  ) {
    this.#leaveEntry = new DialogEntryHistory(url, "changeLeave");
    this.#totalsEntry = new DialogEntryHistory(url, "totalsPerson");
    host.addEventListener("hours-open-totals", (event) => {
      const { personId, month, opener } = (
        event as CustomEvent<{ personId: string; month: string; opener: HTMLElement }>
      ).detail;
      this.#open(personId, month, opener);
    });
    this.#queries = new QueryController(
      host,
      () => host.liveData,
      () => undefined,
    );
    this.#personLoading = new FirstListRead(
      host,
      () => !!this.#personKey && !this.#person && !this.#queries.failing("person"),
    );
    this.#loading = new FirstListRead(
      host,
      () => this.active && !this.#data && !this.#queries.failing("totals"),
    );
  }

  #open(personId: string, month: string, opener: HTMLElement) {
    this.#totalsOpener = opener;
    void this.#totalsEntry.writeStep(personId, { month }, { start: true }).then(() => {
      if (!navigationGuardFor(window)) this.restore();
    });
  }

  get active() {
    return this.#month !== undefined;
  }

  #address(only: boolean) {
    if (!only && this.url.read("tab") !== "totals") return undefined;
    const month = this.url.read("month") ?? this.url.read("period")?.slice(0, 7);
    return month && isCalendarDate(month + "-01") ? month : null;
  }

  changed(only: boolean) {
    return this.#month !== this.#address(only);
  }

  start(api: HoursApi, only: boolean) {
    this.#api = api;
    this.syncPerson(true);
    this.#queries.release("totals");
    this.#data = undefined;
    this.#downloadFailure = undefined;
    this.#month = this.#address(only);
    if (this.active) this.#read();
    return this.active;
  }

  #read() {
    void this.#queries
      .watch("totals", this.#api!.totalsQuery(this.#month ?? null), (data) => {
        this.#data = data;
        this.#closed = !!data.monthClose?.closedAt;
        this.#today = data.today.slice(0, 7);
        this.host.requestUpdate();
      })
      .catch(() => undefined);
  }

  #go(tab: string | null, month: string | null) {
    void this.url.write({
      ...clearedDayAddress,
      tab,
      month,
      period: null,
      view: null,
    });
    if (!navigationGuardFor(window)) this.restore();
  }

  downloadRefusal() {
    return this.#downloadFailure
      ? formMessage(codeMessage(codeOf(this.#downloadFailure.error)))
      : nothing;
  }

  render(period: ManagerHours["period"] | null, only: boolean, days: TemplateResult) {
    if (only) return this.#totals();
    if (period && !wholeMonth(period)) return days;
    const value = this.active ? "totals" : "days";
    return html`<wt-tabs
      label=${t("hours.tab")}
      .value=${value}
      .items=${[
        { key: "days", label: t("hours.days_tab") },
        { key: "totals", label: t("hours.totals") },
      ]}
      @wt-tab-change=${(event: CustomEvent<{ value: string }>) => {
        if (event.detail.value === "days") this.#go(null, this.#month ?? this.#today ?? null);
        else this.#go("totals", period?.start.slice(0, 7) ?? this.#address(true) ?? null);
      }}
    >
      <div class="hours-panel" slot=${value}>${this.active ? this.#totals() : days}</div>
    </wt-tabs>`;
  }

  balance(period: ManagerHours["period"], personId: string, pageFailed: boolean) {
    if (!personId || !wholeMonth(period) || this.url.read("dashboard") !== "hours") return nothing;
    return html`<dashboard-hours-balance
      slot="balance"
      .pageFailed=${pageFailed}
      .api=${this.#api}
      .personId=${personId}
      month=${period.start.slice(0, 7)}
    ></dashboard-hours-balance>`;
  }

  #personMonth() {
    return this.#address(true) ?? calendarDateKey(Date.now()).slice(0, 7);
  }

  syncPerson(force = false) {
    const id = this.url.read("totalsPerson");
    const month = this.#personMonth();
    const key = id ? month + "/" + id : "";
    if (!force && key === this.#personKey) return this.#syncLeave();
    this.#leave = undefined;
    this.#notice = "";
    this.#queries.release("person");
    this.#person = undefined;
    this.#personKey = key;
    this.#payroll?.dispose();
    this.#payroll = undefined;
    this.#choice = { busy: false };
    if (id) void this.#readPerson(month, id);
  }

  #readPerson(month: string, id: string) {
    return watchPersonTotals(this.#queries, this.#api!.personTotalsQuery(month, id), (data) => {
      const focused = this.host.shadowRoot?.activeElement;
      const job = focused?.getAttribute("data-add-payroll");
      this.#person = data;
      this.#syncLeave();
      this.#payroll?.refresh(data);
      this.host.requestUpdate();
      if (job)
        void this.host.updateComplete.then(() => {
          if (!focused?.isConnected) this.#focusPayroll(job);
        });
    });
  }

  #syncLeave() {
    const id = this.url.read("changeLeave");
    if (!id) {
      if (this.#leave) {
        this.#choice.busy = false;
        const opener = this.#leaveOpener?.button;
        this.#leaveOpener = undefined;
        if (opener) void this.host.updateComplete.then(() => opener.focus());
      }
      this.#leave = undefined;
      return;
    }
    if (!this.#person || this.#leave?.id === id) return;
    const run = this.#person.runs.find((r) => r.holidays.bookings?.some((b) => b.absenceId === id));
    if (!run) {
      this.#choice = { busy: false, error: codeMessage("absence.not_found") };
      this.#closeLeave(id);
      return;
    }
    const leave = (this.#leave = { id, year: this.#leaveOpener?.year ?? run.holidays.year });
    this.#choice = { busy: true };
    void this.#api!.readLeave(id)
      .then((booking) => {
        if (this.#leave !== leave) return;
        this.#leave.booking = booking;
        this.#choice = { busy: false };
        this.host.requestUpdate();
      })
      .catch((error) => {
        if (this.#leave !== leave) return;
        this.#choice = { busy: false, error: codeMessage(codeOf(error)) };
        this.#closeLeave(id);
      });
  }

  #closeLeave(id: string) {
    void this.#leaveEntry.close(id);
    if (!navigationGuardFor(window)) this.restore();
  }

  #editor() {
    const leave = this.#leave;
    if (!leave?.booking) return nothing;
    const { id, booking } = leave;
    const api = this.#api!;
    return html`<wt-change-leave
      .booking=${booking}
      .locale=${currentLocale()}
      .cardYear=${leave.year}
      .todayLabel=${hoursText(currentLocale(), "hours.holidays_today")}
      .read=${(day?: string | null) => api.readLeave(id, day)}
      .save=${(edit: Parameters<HoursApi["changeLeave"]>[1]) => api.changeLeave(id, edit)}
      @wt-close=${() => this.#closeLeave(id)}
      @saved=${({ detail }: CustomEvent<Parameters<HoursApi["changeLeave"]>[1]>) => {
        this.#notice = hoursText(
          currentLocale(),
          detail.lastDay ? "hours.leave_changed" : "hours.leave_cancelled",
          {
            name: booking.displayName,
            dates: bookingDates(detail.startsOn, detail.lastDay ?? detail.endsOn, currentLocale()),
          },
        );
        if (
          this.#leaveOpener &&
          (!detail.lastDay || (this.#person && detail.lastDay <= this.#person.today))
        ) {
          const close = this.host.shadowRoot?.querySelector<HTMLElement>(
            "[data-person-totals] wt-form-actions > [slot=cancel]",
          );
          if (close) this.#leaveOpener.button = close;
        }
        this.#closeLeave(id);
        if (!this.host.liveData) {
          void this.#readPerson(this.#personMonth(), booking.personId);
          if (this.active) this.#read();
        }
      }}
    ></wt-change-leave>`;
  }

  #focusPayroll(job: string) {
    const root = this.host.shadowRoot!;
    const id = CSS.escape(job);
    const target =
      root.querySelector<HTMLElement>(`[data-add-payroll="${id}"]`) ??
      root.querySelector<HTMLElement>(`[data-owed="${id}"]`);
    target?.focus();
  }

  async #save(
    personId: string,
    job: string,
    action: "remove" | "keep" | "add",
    send: () => Promise<void>,
    opener?: HTMLElement,
  ) {
    if (this.#choice.busy) return;
    const choice = (this.#choice = { busy: true });
    this.host.requestUpdate();
    try {
      await send();
      if (this.#choice !== choice) return;
      this.#payroll?.dispose();
      this.#payroll = undefined;
      this.#choice = { busy: false, saved: action !== "remove" };
      if (!this.host.liveData) {
        void this.#readPerson(this.#personMonth(), personId);
        if (this.active) this.#read();
      }
    } catch (error) {
      if (this.#choice !== choice) return;
      const code = codeOf(error);
      if (code === "hours_owed.changed" || code === "hours_owed.month_closed") {
        const closed = code === "hours_owed.month_closed";
        this.#payroll?.refuse(closed ? "closed" : "changed");
        this.#choice = {
          busy: false,
          error: hoursText(
            currentLocale(),
            closed
              ? "hours.pay_closed"
              : this.#payroll instanceof BalanceWindow
                ? "hours.figures_changed"
                : "hours.pay_changed",
          ),
        };
        void this.#readPerson(this.#personMonth(), personId);
      } else this.#choice = { busy: false, error: codeMessage(code) };
      this.host.requestUpdate();
      return;
    }
    const saved = this.#choice;
    this.host.requestUpdate();
    await this.host.updateComplete;
    if (this.#choice !== saved) return;
    if (opener?.isConnected) opener.focus();
    else this.#focusPayroll(job);
  }

  personDialog() {
    const id = this.url.read("totalsPerson");
    const close = () => {
      if (!id) return;
      void this.#totalsEntry.close(id);
      if (!navigationGuardFor(window)) this.restore();
    };
    const failure =
      id && personTotalsFailure(this.#queries, () => this.#readPerson(this.#personMonth(), id));
    const data = this.#person;
    return html`${personTotalsModal(
      !!id,
      this.#totalsOpener,
      data ? personTotalsTitle(data.displayName) : t("hours.totals"),
      close,
      html`${pageToast(
        !!this.#notice || !!this.#choice.saved,
        this.#notice || hoursText(currentLocale(), "hours.pay_saved"),
        () => {
          this.#notice = "";
          this.#choice.saved = false;
          this.host.requestUpdate();
        },
      )}${
        (!this.#payroll && failure) ||
        (data
          ? totalsContent(data, currentLocale(), t("hours.total_difference"), false, {
              busy: this.#choice.busy,
              openingLeave: this.#leave?.booking ? undefined : this.#leave?.id,
              changeLeave: (absenceId, button, year) => {
                this.#leaveOpener = { button, year };
                this.#notice = "";
                void this.#leaveEntry.push(absenceId).then(() => {
                  if (!navigationGuardFor(window)) this.restore();
                });
              },
              remove: (rowId, job) =>
                void this.#save(id!, job, "remove", () => this.#api!.removeFromPayroll(id!, rowId)),
              keep: (employmentId, months) =>
                void this.#save(id!, employmentId, "keep", () =>
                  this.#api!.keepAsTimeOff(id!, { employmentId, months }),
                ),
              correct: (run, opener, holidays) => {
                this.#choice = { busy: false };
                const editor = new BalanceWindow(
                  this.host,
                  run,
                  holidays,
                  data.today,
                  opener,
                  () => {
                    if (this.#payroll !== editor) return;
                    editor.dispose();
                    this.#payroll = undefined;
                    this.#choice = { busy: false };
                    this.host.requestUpdate();
                    opener.focus();
                  },
                  (body) =>
                    void this.#save(
                      id!,
                      body.employmentId,
                      "add",
                      () => this.#api!.correctBalance(id!, body),
                      opener,
                    ),
                );
                this.#payroll = editor;
                this.host.requestUpdate();
              },
              add: (run, opener, answersQuestion) => {
                this.#choice = { busy: false };
                const payroll = new PayrollWindow(
                  this.host,
                  run,
                  { ...data.payroll!, ended: !!run.ending && run.ending < data.today },
                  answersQuestion,
                  opener,
                  () => {
                    if (this.#payroll !== payroll) return;
                    this.#payroll?.dispose();
                    this.#payroll = undefined;
                    this.#choice = { busy: false };
                    this.host.requestUpdate();
                    void this.host.updateComplete.then(() => {
                      if (opener.isConnected) opener.focus();
                      else this.#focusPayroll(run.employmentIds.at(-1)!);
                    });
                  },
                  (body) =>
                    void this.#save(
                      id!,
                      body.employmentId,
                      "add",
                      () => this.#api!.addToPayroll(id!, body),
                      opener,
                    ),
                );
                this.#payroll = payroll;
                this.host.requestUpdate();
              },
            })
          : id
            ? this.#personLoading.render()
            : nothing)
      }`,
      id && !failure && data?.canOpenContract && !data.runs.length
        ? html`<wt-button href=${contractHref(id)}>${t("person.open_contract")}</wt-button>`
        : nothing,
      this.#payroll ? "" : this.#choice.error,
    )}${this.#editor()}${this.#payroll?.render(this.#choice.busy, this.#choice.error, failure || undefined)}`;
  }

  #totals() {
    const month = this.#month ?? this.#today;
    const failure = this.#queries.failure("totals");
    const today = this.#today;
    if (!month)
      return failure
        ? dashboardReadNotice(
            failure.error,
            () => this.#read(),
            t("attendance.corrections_load_failed"),
          )
        : this.#loading.render("loading", true);
    return html`<div class="actions period" role="group" aria-label=${t("hours.window")}>
        ${periodStepper({
          title: html`<span data-hours-period aria-live="polite"
            >${formatMonthTitle(month, currentLocale())}</span
          >`,
          candidates: periodLabelCandidates(true),
          previousLabel: t("hours.previous"),
          nextLabel: t("hours.next"),
          nextDisabled: !today || month >= today,
          onStep: (step) => {
            const date = new Date(month + "-01");
            date.setUTCMonth(date.getUTCMonth() + step);
            this.#go("totals", date.toISOString().slice(0, 7));
          },
          todayLabel: t("hours.today"),
          todayDisabled: !today,
          onToday: () => this.#go("totals", today!),
        })}
      </div>
      ${monthlyClose(this.#data?.monthClose)}
      ${failure ? dashboardReadNotice(failure.error, () => this.#read(), t("attendance.corrections_load_failed")) : nothing}
      ${this.#data ? totalsTable(this.#data, month, (id, opener) => this.#open(id, month, opener)) : this.#loading.render("loading", !failure)}`;
  }
}
