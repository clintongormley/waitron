import { divertToPhone } from "@waitron/ui/src/phone-action.js";
import {
  personTotalsModal,
  personTotalsFailure,
  watchPersonTotals,
} from "../widgets/hours-balance.js";
import { monthlyClose } from "./attendance-corrections-screen-close.js";
import { html, nothing, type LitElement, type TemplateResult } from "lit";
import { QueryController, type LiveData } from "@waitron/dashboard-kit";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { totalsContent } from "@waitron/dashboard-modules/hours-ui";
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
  #person?: PersonHoursTotals;
  #personKey = "";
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
    if (!force && key === this.#personKey) return;
    this.#queries.release("person");
    this.#person = undefined;
    this.#personKey = key;
    if (id) void this.#readPerson(month, id);
  }

  #readPerson(month: string, id: string) {
    return watchPersonTotals(this.#queries, this.#api!.personTotalsQuery(month, id), (data) => {
      this.#person = data;
      this.host.requestUpdate();
    });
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
    return personTotalsModal(
      !!id,
      this.#totalsOpener,
      data ? personTotalsTitle(data.displayName) : t("hours.totals"),
      close,
      failure ||
        (data
          ? totalsContent(data, currentLocale(), t("hours.total_difference"))
          : id
            ? this.#personLoading.render()
            : nothing),
      id && !failure && data?.canOpenContract && !data.runs.length
        ? html`<wt-button href=${contractHref(id)}>${t("person.open_contract")}</wt-button>`
        : nothing,
    );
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
