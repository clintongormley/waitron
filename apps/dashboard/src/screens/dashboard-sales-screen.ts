import { divertToPhone } from "@waitron/ui/src/phone-action.js";
import {
  renderOverpaidWarning,
  OverpaidBills,
  renderOverpaidBills,
  renderCashRefunds,
} from "../widgets/overpaid-bills.js";
import { isUnreachableReadError } from "@waitron/dashboard-kit";
import "@waitron/ui/src/components/wt-placeholder.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { firstReadNotice, keptRead } from "@waitron/ui/src/first-read-notice.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { handoverOutage } from "../widgets/handover-report-warning.js";
import "../widgets/drawer-close-history.js";
import { renderTipShares, tipShareStyles } from "../widgets/tip-shares.js";
import { renderDepartmentTakings } from "../widgets/department-takings-table.js";
import { renderOutsidePayments } from "../widgets/outside-payments-table.js";
import { ChangeObserver, ContentLanguageController } from "@waitron/ui";
import { DashboardQueries } from "../api/query-controller.js";
import { LitElement, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  tableTextLinkStyles,
  saveFile,
  baseStyles,
  formMessage,
  formMessageStyles,
  pageTitleStyles,
  printerDetail,
  type DataTableColumn,
} from "@waitron/ui";
import { formatAbsoluteDate, formatMoney, formatPercent, subscribeLocalDay } from "@waitron/shared";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-date-range-filter.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import { emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { metricStyles, renderFromOldBox, renderMetric } from "../widgets/metric-row.js";
import { methodName, sourceLabel } from "../widgets/alert-format.js";
import {
  renderTopSellers,
  topSellersStyles,
  type TopSellersLabels,
} from "../widgets/top-sellers-table.js";
import type { DashboardApi } from "../api/client.js";
import type {
  CashUpDto,
  CategoryReportMode,
  CategorySalesDto,
  ClosureSummaryDto,
  DailyCloseDto,
  ReportPrinter,
  SalesPeriodDto,
  TenderMethodRow,
  VatRateRow,
  VatSummaryDto,
} from "../api/reporting-api.js";
import { today } from "../date-utils.js";
import { categorySalesStyles, renderCategorySales } from "../widgets/category-sales-table.js";

const money = (value: string): string => formatMoney(value, currentLocale());

type TenderRow = TenderMethodRow & { key: string; device: string };

/**
 * A single day (`from === to`) shows the full daily close; a range shows a period roll-up of VAT and
 * top sellers only, because the per-device cash-up does not roll up across days. A `from > to`
 * range is left for the server to reject. The category report follows either range, and is not
 * asked for over a backwards one, whose refusal the banner already shows.
 */
@customElement("dashboard-sales-screen")
export class SalesScreen extends LitElement {
  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
    new ContentLanguageController(this);
  }

  static override styles = [
    tableTextLinkStyles,
    baseStyles,
    formMessageStyles,
    pageTitleStyles,
    metricStyles,
    topSellersStyles,
    tipShareStyles,
    FirstListRead.styles,
    dashboardReadNoticeStyles,
    categorySalesStyles,
    emptyReadMessageStyles,
    css`
      :host {
        display: block;
      }
      h1 {
        margin: 0 0 var(--wt-space-4);
        color: var(--wt-color-text);
      }
      h2 {
        margin: var(--wt-space-4) 0 var(--wt-space-2);
        font-size: var(--wt-font-size-md);
        color: var(--wt-color-text-muted);
      }
      .read-kept {
        --wt-floating-refusal-offset: calc(var(--wt-space-4) + 1lh + var(--wt-space-2));
      }
      wt-data-table[viewKey="waitron.sales.overpaid"]::part(table-text-link) {
        text-decoration: underline;
      }
      wt-data-table::part(overpaid-status) {
        overflow-wrap: anywhere;
      }
      @media (max-width: 600px) {
        wt-data-table[viewKey="waitron.sales.overpaid"] {
          --wt-table-cell-padding-inline: var(--wt-space-1);
        }
      }
      wt-data-table + .pickers {
        margin-top: var(--wt-space-5);
      }
      .pickers {
        margin-bottom: var(--wt-space-4);
      }
      .pickers > .muted {
        margin-block-start: 0;
      }
      table {
        width: 100%;
        border-collapse: collapse;
        color: var(--wt-color-text);
      }
      th,
      td {
        background: var(--wt-color-surface);
        border: 1px solid var(--wt-color-border);
        padding: var(--wt-space-2);
        text-align: left;
      }
      th.num,
      td.num {
        text-align: right;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }
      .counts {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-4);
      }
      wt-data-table + .metric {
        margin-top: var(--wt-space-2);
      }
      wt-banner[tone="warning"] {
        border-radius: var(--wt-radius-md);
        margin-bottom: var(--wt-space-3);
      }
      wt-banner [slot="message"] {
        font-weight: normal;
      }
      .cash-refunds {
        margin-top: var(--wt-space-2);
      }
      .cash-refunds .metric {
        justify-content: space-between;
      }
      .metric {
        display: flex;
        gap: var(--wt-space-2);
        color: var(--wt-color-text);
      }
      .muted {
        color: var(--wt-color-text-muted);
        margin-top: var(--wt-space-3);
      }
      .category-controls {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: var(--wt-space-2) var(--wt-space-4);
        margin-bottom: var(--wt-space-2);
        color: var(--wt-color-text);
      }
      .choice {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        min-height: var(--wt-tap-min);
        cursor: pointer;
      }
      .choice input {
        margin: 0;
        accent-color: var(--wt-color-primary);
      }
      .warning {
        margin: var(--wt-space-2) 0;
        padding: var(--wt-space-2) var(--wt-space-3);
        border-inline-start: var(--wt-space-1) solid var(--wt-color-warning);
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
      }
      .print {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: var(--wt-space-2) var(--wt-space-4);
        margin-top: var(--wt-space-4);
      }
      .printer-failure + .print {
        margin-top: var(--wt-space-3);
      }
      .export {
        margin-bottom: var(--wt-space-4);
      }
      .printer-failure,
      .print-action {
        margin-top: var(--wt-space-4);
      }
      .print .first-content-read {
        min-block-size: var(--wt-field-height);
      }
      .print wt-placeholder {
        height: var(--wt-field-height);
      }
      .print .first-content-read,
      .print wt-combobox {
        flex: 0 1 auto;
        min-width: min(calc(var(--wt-space-6) * 7), 100%);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) reportDay: string | null = null;
  @property({ attribute: false }) canViewReport = false;
  @property({ attribute: false })
  permissionContinuation?: import("@waitron/dashboard-kit").DashboardPermissionContinuation;
  @property({ attribute: false }) canInspectInvoices = false;
  @property({ attribute: false }) canViewHours = false;
  @property({ attribute: false }) canConfigureTips = false;
  @property({ attribute: false }) canExport = false;
  @property({ attribute: false }) canManagePrinters = false;
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.errorKey = { error };
    },
    () => {
      this.errorKey = this.#queries.anyFailure ?? null;
      // Released here rather than in its own apply, which would stop this callback from firing.
      if (this.#rangeChosen) this.#queries.release("getSalesOverview");
      else void this.#loadInitialRange();
    },
  );

  // The category report and the printer list keep their own errors, so a refused current report
  // explains itself beside the report and leaves the close or period on screen.
  readonly #categoryQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.categories = null;
      this.categoryErrorKey = { error };
    },
  );
  readonly #printerQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.printersErrorKey = { error };
    },
  );

  @state() private from = today();
  @state() private to = today();
  @state() private overpaidReport?: { report: DailyCloseDto["overpaid"]; from: string; to: string };
  @state() private close: DailyCloseDto | null = null;
  @state() private period: SalesPeriodDto | null = null;
  @state() private errorKey: { error: unknown } | null = null;
  @state() private mode: CategoryReportMode = "at_time_of_sale";
  @state() private extrasIntoDish = false;
  @state() private categories: CategorySalesDto | null = null;
  @state() private categoryErrorKey: { error: unknown } | null = null;
  @state() private printers: ReportPrinter[] | null = null;
  @state() private printerId: string | null = null;
  @state() private printing = false;
  @state() private printSentTo: string | null = null;
  @state() private printErrorKey: string | null = null;
  @state() private handoverRetry: (() => Promise<unknown>) | null = null;
  @state() private drawerRetry: (() => Promise<unknown>) | null = null;
  @state() private printersErrorKey: { error: unknown } | null = null;
  @state() private accountantExporting = false;
  @state() private accountantErrorKey: string | null = null;
  @state() private incompleteDates: Readonly<Record<"from" | "to", boolean>> = {
    from: false,
    to: false,
  };
  @state() private customDates = false;
  @state() private businessDay?: string;
  @state() private resettingBusinessDay = false;
  readonly #reportRead = new FirstListRead(this, () => this.#reportPending());
  readonly #printerRead = new FirstListRead(this, () => this.#printerPending());
  readonly #categoryRead = new FirstListRead(this, () => this.#categoryPending());
  readonly #overpaid = new OverpaidBills(this);
  #rangeChosen = false;
  /** Bumped on every new category question, so a print sent for an earlier one reports nothing. */
  #categoryGeneration = 0;
  /** Bumped on every new range, so an export sent for an earlier one reports nothing. */
  #exportGeneration = 0;

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.reportDay !== null) {
      this.from = this.reportDay;
      this.to = this.reportDay;
      this.customDates = true;
      this.#rangeChosen = true;
    }
    void this.#load();
    void this.#loadCategories();
    void this.#loadInitialRange();
    void this.#loadPrinters();
  }

  #loadPrinters(): Promise<void> {
    return this.#printerQueries
      .watch("getReportPrinters", [], (value) => {
        this.printers = value;
        this.printersErrorKey = null;
        if (!value.some((printer) => printer.id === this.printerId)) {
          this.printerId = value[0]?.id ?? null;
        }
      })
      .catch(() => {
        // The query's error callback has already recorded the code.
      });
  }

  #rangeRunsBackwards(): boolean {
    return this.from > this.to;
  }

  #exportBlocked(): boolean {
    return (
      this.resettingBusinessDay ||
      this.incompleteDates.from ||
      this.incompleteDates.to ||
      this.#rangeRunsBackwards()
    );
  }

  async #loadInitialRange(): Promise<void> {
    if (this.#rangeChosen) return;
    try {
      await this.#queries.watch("getSalesOverview", [], ({ businessDay }) => {
        if (this.#rangeChosen) return;
        this.#rangeChosen = true;
        this.businessDay = businessDay;
        if (this.resettingBusinessDay) this.customDates = false;
        this.resettingBusinessDay = false;
        if (this.from === businessDay && this.to === businessDay) return;
        this.from = businessDay;
        this.to = businessDay;
        this.incompleteDates = { from: false, to: false };
        this.#exportGeneration += 1;
        this.accountantErrorKey = null;
        void this.#load();
        void this.#loadCategories();
      });
    } catch {
      // The query's error callback has already recorded the code; the read stays watched so it is
      // retried, and the recovery callback releases it.
      return;
    }
    if (this.#rangeChosen) this.#queries.release("getSalesOverview");
  }

  #chooseDates(key: string): void {
    if (key === "custom") {
      this.customDates = true;
      if (this.resettingBusinessDay) {
        this.resettingBusinessDay = false;
        this.#rangeChosen = true;
        this.#queries.release("getSalesOverview");
        this.errorKey = this.#queries.anyFailure ?? null;
      }
      return;
    }
    this.resettingBusinessDay = true;
    this.incompleteDates = { from: false, to: false };
    this.#rangeChosen = false;
    this.#exportGeneration += 1;
    this.accountantErrorKey = null;
    void this.#loadInitialRange();
  }

  async #loadCategories(): Promise<void> {
    this.#categoryGeneration += 1;
    this.categories = null;
    this.categoryErrorKey = null;
    this.printSentTo = null;
    this.printErrorKey = null;
    if (this.#rangeRunsBackwards()) {
      this.#categoryQueries.release("getCategorySales");
      return;
    }
    await this.#categoryQueries
      .watch("getCategorySales", [this.from, this.to, this.mode, this.extrasIntoDish], (value) => {
        this.categories = value;
        this.categoryErrorKey = null;
      })
      .catch(() => {
        // The query's error callback has already recorded the code.
      });
  }

  #onModeChange(event: CustomEvent<{ value: CategoryReportMode }>): void {
    event.stopPropagation();
    this.mode = event.detail.value;
    void this.#loadCategories();
  }

  #onExtrasChange(event: Event): void {
    event.stopPropagation();
    this.extrasIntoDish = (event.target as HTMLInputElement).checked;
    void this.#loadCategories();
  }

  #onPrinterChange(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    this.printerId = event.detail.value;
  }

  async #print(): Promise<void> {
    const printer = this.printers?.find((p) => p.id === this.printerId);
    if (printer === undefined || this.printing || this.resettingBusinessDay) return;
    this.printing = true;
    this.printSentTo = null;
    this.printErrorKey = null;
    const generation = this.#categoryGeneration;
    try {
      await this.api.printCategorySales({
        from: this.from,
        to: this.to,
        mode: this.mode,
        extrasIntoDish: this.extrasIntoDish,
        printerId: printer.id,
      });
      if (generation === this.#categoryGeneration) this.printSentTo = printer.name;
    } catch (error) {
      if (generation === this.#categoryGeneration) this.printErrorKey = codeOf(error);
    } finally {
      this.printing = false;
    }
  }

  #exportsDailyReport(): boolean {
    return this.reportDay === this.from && this.from === this.to;
  }

  async #exportReport(): Promise<void> {
    if (divertToPhone()) return;
    const daily = this.#exportsDailyReport();
    if (
      !(daily ? this.canViewReport : this.canExport) ||
      this.accountantExporting ||
      this.#exportBlocked()
    )
      return;
    const sent = { from: this.from, to: this.to };
    const generation = this.#exportGeneration;
    this.accountantExporting = true;
    this.accountantErrorKey = null;
    try {
      if (daily) {
        const file = await this.api.downloadDailyReport(sent.from);
        if (this.isConnected && generation === this.#exportGeneration)
          saveFile(file, `daily-report-${sent.from}.txt`);
      } else {
        const file = await this.api.downloadAccountantExport(sent);
        saveFile(file, `accountant-${sent.from}-${sent.to}.xlsx`);
      }
    } catch (error) {
      if (generation === this.#exportGeneration) this.accountantErrorKey = codeOf(error);
    } finally {
      this.accountantExporting = false;
    }
  }

  async #load(keepReport = false): Promise<void> {
    if (!keepReport) {
      this.errorKey = null;
      this.close = null;
      this.period = null;
    }
    const backwards = this.#rangeRunsBackwards();
    if (backwards) this.drawerRetry = null;
    const range = backwards ? this.overpaidReport : { from: this.from, to: this.to };
    if (!range) {
      this.#queries.release("getDailyClose");
      this.#queries.release("getSalesPeriod");
      return;
    }
    const { from, to } = range;
    try {
      if (from === to) {
        this.#queries.release("getSalesPeriod");
        await this.#queries.watch("getDailyClose", [from], (value) => {
          if (!this.#rangeRunsBackwards()) this.close = value;
          this.overpaidReport = { report: value.overpaid, from, to };
        });
      } else {
        this.#queries.release("getDailyClose");
        await this.#queries.watch("getSalesPeriod", [from, to], (value) => {
          if (!this.#rangeRunsBackwards()) this.period = value;
          this.overpaidReport = { report: value.overpaid, from, to };
        });
      }
    } catch (error) {
      this.errorKey = { error };
    }
  }

  #onDateChange(event: CustomEvent<{ field: "from" | "to"; value: string }>): void {
    event.stopPropagation();
    const { field, value } = event.detail;
    // A date field reads "" while cleared or part-typed, which parses to NaN: the reports keep the
    // last good range, and the export waits until the field holds a date again.
    const incomplete = Number.isNaN(Date.parse(`${value}T00:00:00Z`));
    this.incompleteDates = { ...this.incompleteDates, [field]: incomplete };
    if (incomplete) return;
    this.#rangeChosen = true;
    this.resettingBusinessDay = false;
    this[field] = value;
    this.#exportGeneration += 1;
    this.accountantErrorKey = null;
    void this.#load();
    void this.#loadCategories();
  }

  #reportPending(): boolean {
    return (
      this.close === null && this.period === null && !this.errorKey && !this.#rangeRunsBackwards()
    );
  }

  #printerPending(): boolean {
    return this.printers === null && !this.printersErrorKey && !this.#rangeRunsBackwards();
  }

  #categoryPending(): boolean {
    return this.categories === null && !this.categoryErrorKey && !this.#rangeRunsBackwards();
  }

  get #reportFailed() {
    return this.#queries.failing("getDailyClose") || this.#queries.failing("getSalesPeriod");
  }

  #retryReport() {
    return Promise.all([
      this.#queries.failing("getSalesOverview") && this.#loadInitialRange(),
      this.#reportFailed && this.#load(true),
    ]);
  }

  get #sharedOutage() {
    if (this.handoverRetry) return { error: { code: "connection.failed" } };
    const failures = [this.errorKey, this.categoryErrorKey, this.printersErrorKey].filter(
      (failure) => failure && isUnreachableReadError(failure.error),
    );
    return failures.length + (this.drawerRetry ? 1 : 0) > 1 ? failures[0] : null;
  }

  #retryOutage() {
    return Promise.all([
      isUnreachableReadError(this.errorKey?.error) && this.#retryReport(),
      isUnreachableReadError(this.categoryErrorKey?.error) && this.#loadCategories(),
      isUnreachableReadError(this.printersErrorKey?.error) && this.#loadPrinters(),
      this.handoverRetry?.(),
      this.drawerRetry?.(),
    ]);
  }

  override render(): TemplateResult {
    const outage = this.#sharedOutage;
    const sharedReport = outage && isUnreachableReadError(this.errorKey?.error);
    return html`
      <h1>${t("sales.title")}</h1>
      <dashboard-handover-report-warning
        .api=${this.api}
        .onConnectionFailure=${(failed: boolean, retry: () => Promise<unknown>) => {
          this.handoverRetry = failed ? retry : null;
        }}
      ></dashboard-handover-report-warning>
      ${renderOverpaidWarning(this.overpaidReport?.report)}
      ${this.overpaidReport && renderOverpaidBills(this.#overpaid, this.overpaidReport.report, this.overpaidReport.from, this.overpaidReport.to)}
      <wt-date-range-filter
        class="pickers"
        heading=${t("reports.business_days")}
        locale=${currentLocale()}
        chosen=${this.customDates ? "custom" : "business-day"}
        .choices=${[
          { key: "business-day", label: t("reports.this_business_day") },
          { key: "custom", label: t("reports.custom_dates") },
        ]}
        .from=${{ name: "from", label: t("sales.from"), value: this.from, required: true }}
        .to=${{
          name: "to",
          label: t("sales.to"),
          value: this.to,
          required: true,
          error: this.#rangeRunsBackwards() ? t("reports.range_backwards") : "",
        }}
        @wt-date-preset=${(event: CustomEvent<{ key: string }>) => this.#chooseDates(event.detail.key)}
        @wt-date-edit=${this.#onDateChange}
        >${!this.customDates && this.businessDay ? html`<span class="muted">${formatAbsoluteDate(this.businessDay, currentLocale())}</span>` : nothing}</wt-date-range-filter
      >
      ${(this.#exportsDailyReport() ? this.canViewReport : this.canExport) ? this.#renderExport() : nothing}
      ${this.#overpaid.dialog()}
      ${this.handoverRetry ? handoverOutage(() => this.#retryOutage()) : outage && !sharedReport ? dashboardReadNotice(outage.error, () => this.#retryOutage()) : nothing}
      ${keptRead(
        this.errorKey && !(this.handoverRetry && sharedReport)
          ? dashboardReadNotice(
              this.errorKey.error,
              () => (sharedReport ? this.#retryOutage() : this.#retryReport()),
              t(this.#reportFailed ? "sales.load_failed" : "sales.day_load_failed"),
              false,
              !this.#reportFailed || (!this.close && !this.period),
            )
          : nothing,
        html`
          ${this.#reportPending() ? this.#reportRead.render("sales-loading") : nothing}
          ${this.close ? this.#renderClose(this.close) : nothing}
          ${this.period ? this.#renderPeriod(this.period) : nothing}
        `,
      )}
      ${
        this.#rangeRunsBackwards()
          ? nothing
          : html`
              ${this.#renderReportPrinter()}
              <dashboard-drawer-close-history
                .api=${this.api}
                .from=${this.from}
                .to=${this.to}
                .printer=${this.printers?.find(({ id }) => id === this.printerId)}
                .onConnectionFailure=${(failed: boolean, retry: () => Promise<unknown>) => {
                  this.drawerRetry = failed ? retry : null;
                }}
                .sharedOutage=${!!outage}
                .showWaitingNotice=${!this.#reportPending() && !this.#categoryPending() && !this.#printerPending()}
              ></dashboard-drawer-close-history>
              ${this.#renderCategories()}
            `
      }
    `;
  }

  #renderExport(): TemplateResult {
    const dates =
      t("sales.accountant_dates") + (this.canViewHours ? " " + t("sales.payroll_months") : "");
    const daily = this.#exportsDailyReport();
    return html`
      <div class="export">
        ${daily ? nothing : html`<p class="muted">${dates}</p>`}
        ${
          this.accountantErrorKey
            ? html`<div data-test="accountant-error">
                ${formMessage(codeMessage(this.accountantErrorKey))}
              </div>`
            : nothing
        }
        <wt-button
          variant=${this.#exportBlocked() ? "secondary" : "primary"}
          data-test=${daily ? "export-daily-report" : "export-accountant"}
          aria-description=${daily ? nothing : dates}
          ?disabled=${this.#exportBlocked()}
          ?loading=${this.accountantExporting}
          @click=${() => void this.#exportReport()}
          >${t(daily ? "sales.export_daily_report" : "sales.export_accountant")}</wt-button
        >
      </div>
    `;
  }

  #renderCategories(): TemplateResult {
    const heading =
      this.mode === "current"
        ? t("sales.categories_current")
        : t("sales.categories_at_time_of_sale");
    return html`
      <section data-test="categories" aria-labelledby="categories-heading">
        <h2 id="categories-heading" data-test="categories-heading">${heading}</h2>
        <div class="category-controls">
          <wt-segmented-control
            name="mode"
            data-test="category-mode"
            label=${t("sales.categories_mode")}
            .value=${this.mode}
            .options=${[
              { value: "at_time_of_sale", label: t("sales.mode_at_time_of_sale") },
              { value: "current", label: t("sales.mode_current") },
            ]}
            manual-activation
            @wt-change=${this.#onModeChange}
          ></wt-segmented-control>
          <label class="choice">
            <input
              type="checkbox"
              name="extrasIntoDish"
              data-test="extras-into-dish"
              .checked=${this.extrasIntoDish}
              @change=${(e: Event) => this.#onExtrasChange(e)}
            />
            ${t("sales.extras_into_dish")}
          </label>
        </div>
        ${
          this.categoryErrorKey &&
          !(this.#sharedOutage && isUnreachableReadError(this.categoryErrorKey.error))
            ? html`<div data-test="categories-error">
                ${dashboardReadNotice(this.categoryErrorKey.error, () => this.#loadCategories(), t("sales.categories_load_failed"))}
              </div>`
            : nothing
        }
        ${this.#categoryPending() ? this.#categoryRead.render("categories-loading", !this.#reportPending()) : nothing}
        ${this.categories ? renderCategorySales(this.categories) : nothing} ${this.#renderPrint()}
      </section>
    `;
  }

  #renderReportPrinter(): TemplateResult {
    const printers = this.printers ?? [];
    return html`
      ${
        this.printersErrorKey &&
        !(this.#sharedOutage && isUnreachableReadError(this.printersErrorKey.error))
          ? html`<div class="printer-failure" data-test="printers-error">
              ${dashboardReadNotice(this.printersErrorKey.error, () => this.#loadPrinters(), t("orders.reprint.load_failed"))}
            </div>`
          : nothing
      }
      <div class="print">
        ${
          this.#printerPending() && this.#printerRead.view !== "quiet"
            ? html`<div class="first-content-read" data-test="printers-loading">
                <wt-placeholder></wt-placeholder>
                ${this.#reportPending() || this.#categoryPending() ? nothing : firstReadNotice(this.#printerRead.view, readStateCopy(currentLocale()))}
              </div>`
            : nothing
        }
        ${
          printers.length > 0
            ? html`<wt-combobox
                name="printerId"
                data-test="print-printer"
                stable-width
                label=${t("sales.printer")}
                search="auto"
                searchPlaceholder=${t("categories.combobox_search")}
                noResultsLabel=${t("categories.combobox_no_results")}
                .options=${printers.map((printer) => ({
                  value: printer.id,
                  label: printer.name,
                  trailing: printerDetail(currentLocale(), { paper: "receipt" }),
                }))}
                .value=${this.printerId ?? ""}
                @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onPrinterChange(e)}
              ></wt-combobox>`
            : nothing
        }
      </div>
      ${this.printers !== null && printers.length === 0 ? this.#renderNoPrinters() : nothing}
    `;
  }

  #renderPrint(): TemplateResult {
    return html`
      <div class="print-action">
        ${
          this.printErrorKey
            ? html`<div data-test="print-error">
                ${formMessage(codeMessage(this.printErrorKey))}
              </div>`
            : nothing
        }
        <wt-button
          variant="secondary"
          data-test="print-categories"
          ?disabled=${this.printerId === null || this.resettingBusinessDay}
          ?loading=${this.printing}
          @click=${() => void this.#print()}
          >${t("sales.print_categories")}</wt-button
        >
      </div>
      ${
        this.printSentTo === null
          ? nothing
          : html`<p class="muted" role="status" data-test="print-status">
              ${fill("sales.print_sent", { printer: this.printSentTo })}
            </p>`
      }
    `;
  }

  #renderNoPrinters(): TemplateResult {
    return this.canManagePrinters
      ? html`<div class="muted" data-test="no-printers">
          <p data-test="no-printers-text">${t("sales.no_printers_manage")}</p>
          <a data-test="no-printers-link" href="/printers">${t("nav.printers")}</a>
        </div>`
      : html`<div class="muted" data-test="no-printers">
          <p data-test="no-printers-text">${t("sales.no_printers_sign_in")}</p>
          <wt-button
            data-test="no-printers-sign-in"
            @click=${() =>
              this.dispatchEvent(
                new CustomEvent("admin-sign-in", { bubbles: true, composed: true }),
              )}
            >${t("staff.sign_in_as_admin")}</wt-button
          >
        </div>`;
  }

  #renderClose(close: DailyCloseDto): TemplateResult {
    return html`
      <div data-test="daily-close">
        ${renderDepartmentTakings(close.departmentTakings, "waitron.sales.departments")}
        ${this.#renderTender(close.cash, close.closureSummary, close.fromOldBox)}
        ${this.canExport ? renderTipShares(close.tipShares, this) : nothing}
        ${renderCashRefunds(close.cash.cashGivenBackForCardPayments)}
        ${renderOutsidePayments(close.outsidePayments, close.timeZone)}
        ${this.#renderVat(close.vat)} ${renderFromOldBox(close.fromOldBox?.gross, "old-box-gross")}
        <h2>${t("sales.counts_title")}</h2>
        <div class="counts" data-test="counts">
          ${renderMetric(
            t("sales.bills_closed"),
            `${close.closureSummary.billsClosed.count} · ${money(close.closureSummary.billsClosed.total)}`,
            "bills-closed",
          )}
          ${renderMetric(t("sales.sales"), String(close.counts.sales), "count-sales")}
          ${renderMetric(t("sales.corrections"), String(close.counts.corrections), "count-corrections")}
          ${renderMetric(t("sales.voids"), String(close.counts.voids), "count-voids")}
        </div>
        <h2>${t("sales.top_sellers_title")}</h2>
        ${renderTopSellers(close.topSellers, this.#topSellerLabels())}
      </div>
    `;
  }

  #renderPeriod(period: SalesPeriodDto): TemplateResult {
    return html`
      <div data-test="period">
        ${this.canExport ? renderTipShares(period.tipShares, this) : nothing}
        ${this.#renderVat(period.vat)}
        <h2>${t("sales.top_sellers_title")}</h2>
        ${renderTopSellers(period.topSellers, this.#topSellerLabels())}
      </div>
    `;
  }

  #renderTender(
    cash: CashUpDto,
    summary: ClosureSummaryDto,
    fromOldBox: DailyCloseDto["fromOldBox"],
  ): TemplateResult {
    const rows = cash.byOrigin.flatMap((origin) =>
      origin.byMethod
        .filter((line) => line.method !== "deferred")
        .map(({ method, ...line }) => ({
          ...line,
          key: `${origin.deviceId ?? origin.source}-${method}`,
          device: sourceLabel(origin),
          method: methodName(method),
        })),
    );
    const columns: DataTableColumn<TenderRow>[] = [
      {
        key: "device",
        label: t("sales.device"),
        rowHeader: true,
        cell: (row) => row.device,
        sortValue: (row) => row.device,
      },
      {
        key: "method",
        label: t("sales.method"),
        choosable: "shown",
        cell: (row) => row.method,
        sortValue: (row) => row.method,
      },
      {
        key: "amount",
        label: t("sales.amount"),
        numeric: true,
        cell: (row) => money(row.amount),
        sortValue: (row) => Number(row.amount),
      },
      {
        key: "tip",
        label: t("sales.tip"),
        numeric: true,
        cell: (row) => money(row.tip),
        sortValue: (row) => Number(row.tip),
      },
    ];
    return html`
      <h2>${t("sales.tender_title")}</h2>
      <wt-data-table
        report
        data-test="tender-table"
        aria-label=${t("sales.tender_title")}
        viewKey="waitron.sales.tender"
        customiseColumnsLabel=${t("table.customise_columns")}
        customiseLabel=${t("table.customise")}
        restoreColumnsLabel=${t("table.restore_columns")}
        doneLabel=${t("table.done")}
        moveColumnLabel=${t("table.move_column")}
        showColumnLabel=${t("table.show_column")}
        hideColumnLabel=${t("table.hide_column")}
        alwaysShownColumnLabel=${t("table.column_always_shown")}
        lastShownColumnLabel=${t("table.column_last_shown")}
        columnPositionLabel=${t("table.column_position")}
        .rows=${rows}
        .columns=${columns}
        .rowKey=${(row: TenderRow) => row.key}
        .totalsRows=${[{ label: t("sales.total"), cells: { amount: money(summary.received), tip: money(cash.tipTotal) } }]}
      ></wt-data-table>
      ${renderFromOldBox(fromOldBox?.received, "old-box-received")}
      ${renderMetric(
        t("sales.deferred_payments"),
        money(summary.deferredPayments),
        "deferred-total",
      )}
    `;
  }

  #renderVat(vat: VatSummaryDto): TemplateResult {
    const columns: DataTableColumn<VatRateRow>[] = [
      {
        key: "rate",
        label: t("sales.rate"),
        rowHeader: true,
        cell: (row) => formatPercent(Number(row.rate), currentLocale()),
        sortValue: (row) => Number(row.rate),
      },
      {
        key: "base",
        label: t("sales.base"),
        numeric: true,
        cell: (row) => money(row.base),
        sortValue: (row) => Number(row.base),
      },
      {
        key: "tax",
        label: t("sales.tax"),
        numeric: true,
        cell: (row) => money(row.tax),
        sortValue: (row) => Number(row.tax),
      },
    ];
    return html`
      <h2>${t("sales.vat_title")}</h2>
      <wt-data-table
        report
        data-test="vat-table"
        aria-label=${t("sales.vat_title")}
        viewKey="waitron.sales.vat"
        .rows=${vat.byRate}
        .columns=${columns}
        .rowKey=${(row: VatRateRow) => row.rate}
        .totalsRows=${[{ label: t("sales.total"), cells: { base: money(vat.baseTotal), tax: money(vat.taxTotal) } }]}
      ></wt-data-table>
      ${renderMetric(t("sales.gross_total"), money(vat.grossTotal), "vat-gross-total")}
    `;
  }

  #topSellerLabels(): TopSellersLabels {
    return {
      product: t("sales.top_sellers_product"),
      quantity: t("sales.quantity"),
      total: t("sales.net"),
      empty: t("sales.empty_sellers"),
      heading: t("sales.top_sellers_title"),
      viewKey: "waitron.sales.top-sellers",
    };
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-sales-screen": SalesScreen;
  }
}
