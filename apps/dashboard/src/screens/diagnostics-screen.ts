import { divertToPhone } from "@waitron/ui/src/phone-action.js";
import { ItemAddress } from "@waitron/ui/src/item-address.js";
import { saveFile } from "@waitron/ui/src/save-file.js";
import { rowLinkColumn } from "@waitron/ui/src/row-activate.js";
import { dashboardPath } from "../navigation.js";
import type { SavedReport } from "../api/cloud-api.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import "@waitron/ui/src/components/wt-text-preview.js";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import { holdRetryFocus } from "@waitron/ui/src/first-read-notice.js";
import { LitElement, type PropertyValues, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  foldForSearch,
  formatClockTime,
  formatLogTimestamp,
  formatRecentMinute,
  subscribeLocalDay,
} from "@waitron/shared";
import {
  UrlStateController,
  encodePathSegment,
  ListRefusalActions,
  formMessage,
  formMessageStyles,
  baseStyles,
  ChangeObserver,
  pageTitleStyles,
  TickingClock,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-input.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import type { DashboardApi } from "../api/client.js";
import type { DiagnosticsLevel, DiagnosticsLog, Verbosity } from "../api/servers-api.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import {
  dashboardReadError,
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";

const POLL_MS = 1500;
const LINE_LIMIT = 200;
/** The node auto-reverts after this window, so a raise always expires. */
const WINDOW_MINUTES = 15;

const worded = (row: SavedReport): SavedReport =>
  row.fromBox
    ? { ...row, description: t("problem_report.by_box"), deviceName: t("printers.agent_this_box") }
    : row;

function sameReadFailure(a: unknown, b: unknown): boolean {
  const [was, is] = [dashboardReadError(a), dashboardReadError(b)];
  return was.message === is.message && was.unreachable === is.unreachable;
}

const LEVELS = ["error", "warn", "info", "all"] as const;

@customElement("dashboard-diagnostics-screen")
export class DiagnosticsScreen extends LitElement {
  static override styles = [
    baseStyles,
    ListRefusalActions.styles,
    formMessageStyles,
    FirstListRead.styles,
    dashboardReadNoticeStyles,
    emptyReadMessageStyles,
    pageTitleStyles,
    css`
      :host {
        display: block;
      }
      .title {
        margin: 0 0 var(--wt-space-4);
        color: var(--wt-color-text);
      }
      .controls {
        display: flex;
        gap: var(--wt-space-2);
        align-items: center;
        flex-wrap: wrap;
        margin-bottom: var(--wt-space-4);
      }
      .log-actions {
        display: flex;
        gap: var(--wt-space-2);
      }
      .verbosity {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .description {
        overflow-wrap: anywhere;
        text-wrap: wrap;
        font-family: inherit;
      }
      section {
        margin-bottom: var(--wt-space-5);
      }
      .report-header {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: var(--wt-space-2);
        margin-bottom: var(--wt-space-3);
      }
      wt-modal::part(dialog) {
        height: fit-content;
      }
      wt-disclosure::part(header),
      wt-disclosure::part(body) {
        padding-inline: 0;
      }
      .report-header h2,
      [data-description-heading] {
        margin: 0;
        font-size: var(--wt-font-size-lg);
      }
      [data-description-heading] {
        margin-bottom: var(--wt-space-3);
      }
      wt-data-table::part(report-description) {
        max-width: 65ch;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
        white-space: normal;
        overflow-wrap: anywhere;
      }
      wt-data-table::part(no-description),
      .report-body.empty,
      .report-info {
        color: var(--wt-color-text-muted);
        font-weight: var(--wt-font-weight-normal);
      }
      wt-data-table::part(saved-time) {
        white-space: nowrap;
      }
      .report-body,
      .report-info {
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      .filters {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
        margin-bottom: var(--wt-space-3);
      }
      .filters wt-input {
        flex: 1 1 calc(var(--wt-tap-min) * 5.5);
        min-width: 0;
      }
      [data-first-read-failed] + :is(.log, .log-frame) {
        margin-block-start: var(--wt-space-2);
      }
      .log,
      .log-frame {
        margin: 0;
        padding: var(--wt-space-2);
        background: var(--wt-color-surface);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
      }
      :is(.first-content-read, [data-first-read-failed]):has(+ .filters),
      .review-empty {
        margin-block-end: var(--wt-space-4);
      }
      .log {
        list-style: none;
        max-height: 60vh;
        overflow: auto;
        font-family: var(--wt-font-family-mono);
        font-size: var(--wt-font-size-sm);
      }
      .log li {
        padding-block: var(--wt-space-1);
        overflow-wrap: anywhere;
      }
      .log li + li {
        border-top: 1px solid var(--wt-color-border);
      }
      .log time,
      .log .level {
        white-space: nowrap;
      }
      .event {
        font-weight: var(--wt-font-weight-bold);
      }
      .lvl-error,
      .lvl-fatal {
        color: var(--wt-color-danger);
      }
      .lvl-warn {
        color: var(--wt-color-primary-text);
      }
      .lvl-info {
        color: var(--wt-color-text);
      }
      .lvl-debug,
      .lvl-trace {
        color: var(--wt-color-text-muted);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ type: Boolean }) canReviewDescriptions = false;

  @state() private descriptions?: Awaited<ReturnType<DashboardApi["getProblemDescriptions"]>>;
  @state() private reviewBusy = false;
  @state() private reviewError = false;
  @state() private reviewResult?: "review_queued" | "review_discarded";
  @state() private reviewFailure?: { error: unknown };
  readonly #draftRead = new FirstListRead(
    this,
    () =>
      this.canReviewDescriptions && this.reviewBusy && !this.descriptions && !this.reviewFailure,
  );
  #reviewRead?: AbortController;

  @state() private recent?: DiagnosticsLog;
  @state() private level: DiagnosticsLevel = "warn";
  @state() private search = "";
  @state() private verbosity?: Verbosity;
  // While true the interval still fires but skips the refresh.
  @state() private paused = false;
  @state() private errorKey: string | null = null;

  @state() private logReadError: { error: unknown } | null = null;
  readonly #logRead = new FirstListRead(this, () => !this.recent && this.logReadError === null);

  /** `#refresh` is driven by the interval, `#raise()` and Try again, and awaits two round trips; a
   * call made while one is in flight shares it, so a slower OLDER response can never overwrite a
   * newer one, and Try again settles when the read in flight settles. */
  #inFlight: Promise<void> | undefined;

  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
    new TickingClock(this, POLL_MS, undefined, {
      onTick: () => {
        if (!this.paused) void this.#refresh(true);
      },
    });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#loadReports();
    void this.#refresh();
    if (this.hasUpdated && this.canReviewDescriptions) void this.#loadDescriptions();
  }

  override disconnectedCallback(): void {
    this.#reviewRead?.abort();
    this.#listRequest?.abort();
    this.#fileRequest?.abort();
    super.disconnectedCallback();
  }

  override updated(changed: PropertyValues<this>): void {
    if (changed.has("canReviewDescriptions") && this.canReviewDescriptions)
      void this.#loadDescriptions();
  }

  async #loadDescriptions(): Promise<void> {
    if (this.reviewBusy) return;
    const read = new AbortController();
    this.#reviewRead = read;
    this.reviewBusy = true;
    this.reviewResult = undefined;
    try {
      const drafts = await this.api.getProblemDescriptions(read.signal);
      if (!read.signal.aborted) {
        this.descriptions = drafts;
        this.reviewFailure = undefined;
        this.reviewError = false;
      }
    } catch (error) {
      if (!read.signal.aborted) {
        this.reviewError = false;
        if (codeOf(error) === "authorization.not_permitted") {
          this.descriptions = undefined;
          this.reviewFailure = undefined;
        } else {
          const button = this.renderRoot.querySelector("[data-description-refresh]");
          const restore = button && holdRetryFocus(button);
          this.reviewFailure = { error };
          restore?.();
        }
      }
    } finally {
      this.#reviewRead = undefined;
      this.reviewBusy = false;
    }
  }

  async #decideDescription(id: string, decision: "send" | "discard"): Promise<void> {
    if (this.reviewBusy || !this.canReviewDescriptions) return;
    this.reviewBusy = true;
    this.reviewError = false;
    this.reviewResult = undefined;
    try {
      await this.api.decideProblemDescription(id, decision);
      this.descriptions = this.descriptions?.filter(({ reportId }) => reportId !== id);
      this.reviewResult = decision === "send" ? "review_queued" : "review_discarded";
      await this.updateComplete;
      this.renderRoot.querySelector<HTMLElement>("[data-description-heading]")?.focus();
    } catch (error) {
      if (codeOf(error) === "authorization.not_permitted") this.descriptions = undefined;
      this.reviewError = true;
    } finally {
      this.reviewBusy = false;
    }
  }

  @state() private reports?: SavedReport[];
  @state() private reportFailure?: { error: unknown };
  @state() private loadingReports = false;
  readonly #listRead = new FirstListRead(this, () => !this.reports && !this.reportFailure);
  readonly #url = new UrlStateController(this, () => this.#restoreReport(), dashboardPath);
  readonly #address = new ItemAddress(this.#url, "diagnostics", "report");
  #listRequest?: AbortController;
  readonly #fileRead = new FirstListRead(
    this,
    () => !!this.selected && this.file === undefined && !this.fileFailure,
  );
  #fileRequest?: AbortController;
  @state() private selected?: SavedReport;
  @state() private file?: string;
  @state() private fileFailure?: { error: unknown };
  readonly #missingNotice = new ListRefusalActions(this, "wt-data-table", () => {
    this.missing = false;
  });
  @state() private missing = false;
  @state() private confirming = false;
  @state() private deleting = false;
  @state() private actionError = "";

  async #loadReports() {
    this.#listRequest?.abort();
    const read = (this.#listRequest = new AbortController());
    this.loadingReports = true;
    try {
      const rows = await this.api.getSavedReports(read.signal);
      if (read.signal.aborted) return;
      this.missing = false;
      this.reports = rows;
      this.reportFailure = undefined;
      this.#restoreReport();
    } catch (error) {
      if (read.signal.aborted) return;
      const button = this.renderRoot.querySelector("[data-refresh-reports]");
      const restore = button && holdRetryFocus(button);
      this.reportFailure = { error };
      restore?.();
    } finally {
      if (!read.signal.aborted) this.loadingReports = false;
    }
  }

  #restoreReport() {
    const id = this.#address.id;
    if (!this.reports || !this.#address.onList) return;
    const row = this.reports.find((r) => r.reportId === id);
    if (id && !row) {
      this.missing = true;
      void this.#address.clear(id);
    }
    if (this.selected?.reportId !== row?.reportId) this.#select(row);
  }

  async #followReport(row: SavedReport) {
    if (this.#address.onList) await this.#address.open(row.reportId);
    this.#select(row);
  }

  #select(row?: SavedReport) {
    this.#fileRequest?.abort();
    this.selected = row;
    this.confirming = false;
    this.actionError = "";
    this.file = undefined;
    this.fileFailure = undefined;
    if (row) {
      this.missing = false;
      void this.#readFile(row);
    }
  }

  async #readFile(row: SavedReport) {
    const read = (this.#fileRequest = new AbortController());
    try {
      const { text } = await this.api.getSavedReport(row.reportId, read.signal);
      if (!read.signal.aborted) {
        this.file = text;
        this.fileFailure = undefined;
      }
    } catch (error) {
      if (read.signal.aborted) return;
      if (codeOf(error) === "problem_report.not_found") {
        this.#forgetReport(row.reportId);
        this.missing = true;
      } else this.fileFailure = { error };
    }
  }

  #closeReport(id: string) {
    this.#select();
    void this.#address.close(id);
  }

  #forgetReport(id: string) {
    this.#listRequest?.abort();
    this.loadingReports = false;
    this.reports = this.reports?.filter((row) => row.reportId !== id);
    if (this.selected?.reportId === id) this.#closeReport(id);
  }

  async #deleteReport(id: string) {
    if (this.deleting) return;
    this.deleting = true;
    try {
      await this.api.deleteSavedReport(id);
      this.#forgetReport(id);
    } catch (error) {
      if (this.selected?.reportId === id) this.actionError = codeMessage(codeOf(error));
    } finally {
      this.deleting = false;
    }
  }

  #download(id: string) {
    if (divertToPhone()) return;
    if (this.file === undefined) return;
    try {
      saveFile(
        new Blob([this.file], { type: "text/markdown;charset=utf-8" }),
        `problem-report-${id}.md`,
        document.body,
      );
      this.#closeReport(id);
    } catch {
      this.actionError = t("problem_report.download_failed");
    }
  }

  #savedTime(row: SavedReport) {
    return formatRecentMinute(row.time, currentLocale(), { timeZone: this.recent?.timeZone });
  }

  #renderReport(row: SavedReport) {
    const id = row.reportId;
    const heading = t("problem_report.delete");
    return html`<wt-modal
        size="standard"
        open
        .heading=${t("problem_report.single")}
        @wt-close=${() => this.#closeReport(id)}
      >
        <p
          class=${row.description ? "report-body" : "report-body empty"}
          .textContent=${row.description || t("problem_report.no_description")}
        ></p>
        <p class="report-info">${row.deviceName} · ${this.#savedTime(row)}</p>
        ${
          this.fileFailure
            ? dashboardReadNotice(
                this.fileFailure.error,
                () => this.#readFile(row),
                t("problem_report.file_failed"),
              )
            : this.file === undefined
              ? this.#fileRead.render("file-loading")
              : html`<wt-disclosure .heading=${t("problem_report.details")}
                  ><wt-text-preview
                    .label=${t("problem_report.preview")}
                    .text=${this.file}
                  ></wt-text-preview
                ></wt-disclosure>`
        }
        <wt-form-actions slot="footer" .error=${this.confirming ? "" : this.actionError}>
          <wt-button slot="cancel" variant="secondary" @click=${() => this.#closeReport(id)}
            >${t("action.close")}</wt-button
          >
          <wt-button
            slot="cancel"
            variant="danger"
            @click=${() => {
              this.confirming = true;
              this.actionError = "";
            }}
            >${t("action.delete_dialog")}</wt-button
          >
          <wt-button
            variant="secondary"
            ?disabled=${this.file === undefined}
            @click=${() => this.#download(id)}
            >${t("problem_report.download")}</wt-button
          >
        </wt-form-actions>
      </wt-modal>
      <wt-delete-dialog
        .open=${this.confirming}
        .submitting=${this.deleting}
        .actionError=${this.actionError}
        .impact=${{ target: { id, name: heading }, ends: [], removes: [], refusals: [] }}
        .copy=${{ heading, summary: () => ({ sentence: "", ends: [], irreversible: t("action.delete_warning") }), ends: "", refusals: "", cancel: t("action.cancel"), confirm: t("action.delete"), retry: "", loading: "", refusal: () => "" }}
        @wt-close=${() => {
          this.confirming = false;
          this.actionError = "";
        }}
        @wt-delete-confirm=${() => this.#deleteReport(id)}
      ></wt-delete-dialog>`;
  }

  #renderReports() {
    const title = (row: SavedReport) =>
      row.description
        ? html`<span part="report-description">${row.description}</span>`
        : html`<span part="no-description">${t("problem_report.no_description")}</span>`;
    const columns = [
      {
        key: "description",
        pinned: "start" as const,
        label: t("problem_report.heading"),
        cell: title,
      },
      {
        key: "device",
        choosable: "shown" as const,
        label: t("problem_report.device"),
        cell: (row: SavedReport) => row.deviceName,
      },
      {
        key: "saved",
        choosable: "shown" as const,
        label: t("problem_report.saved"),
        cell: (row: SavedReport) => html`<span part="saved-time">${this.#savedTime(row)}</span>`,
      },
      rowLinkColumn(t("problem_report.single")),
    ];
    return html`<section>
      <div class="report-header">
        <h2>${t("problem_report.list")}</h2>
        ${this.reportFailure ? nothing : html`<wt-button data-refresh-reports variant="secondary" ?loading=${this.loadingReports} @click=${this.#loadReports}>${t("problem_report.refresh")}</wt-button>`}
      </div>
      ${this.reportFailure && !this.#sharedFailure(this.reportFailure) ? dashboardReadNotice(this.reportFailure.error, () => this.#loadReports(), t("problem_report.failed"), this.loadingReports) : nothing}
      ${
        this.reports
          ? html`<wt-data-table
              viewKey="waitron.problem-reports.table"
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
              wrap-to-fit
              aria-label=${t("problem_report.list")}
              .rows=${this.reports.map(worded)}
              .columns=${columns}
              .emptyMessage=${t("problem_report.empty")}
              .phoneRow=${(row: SavedReport) => ({ title: title(row), detail: `${row.deviceName} · ${this.#savedTime(row)}` })}
              .rowKey=${(row: SavedReport) => row.reportId}
              .rowHref=${(row: SavedReport) => `/diagnostics/report/${encodePathSegment(row.reportId)}`}
              .rowClickLabel=${(row: SavedReport) => `${row.description || t("problem_report.no_description")} · ${row.deviceName} · ${this.#savedTime(row)}`}
              .rowClick=${(row: SavedReport) => this.#followReport(row)}
              >${this.#missingNotice.render(this.missing ? t("problem_report.missing") : null, t("action.close"), "row-refusal")}</wt-data-table
            >`
          : this.reportFailure
            ? nothing
            : this.#listRead.render("reports-loading")
      }
      ${this.selected ? this.#renderReport(worded(this.selected)) : nothing}
    </section>`;
  }

  get #outages() {
    return [
      {
        failure: this.canReviewDescriptions ? this.reviewFailure : undefined,
        retry: () => this.#loadDescriptions(),
      },
      { failure: this.reportFailure, retry: () => this.#loadReports() },
      { failure: this.logReadError, retry: () => this.#refresh() },
    ].filter(({ failure }) => failure && dashboardReadError(failure.error).unreachable);
  }

  #sharedFailure(failure: { error: unknown }) {
    const outages = this.#outages;
    return outages.length > 1 && outages.some((entry) => entry.failure === failure);
  }

  #outageNotice() {
    const outages = this.#outages;
    return outages.length > 1
      ? dashboardReadNotice(outages[0]!.failure!.error, () =>
          Promise.all(outages.map((entry) => entry.retry())),
        )
      : nothing;
  }

  #draftNotice() {
    if (!this.reviewFailure || this.#sharedFailure(this.reviewFailure)) return nothing;
    return dashboardReadNotice(
      this.reviewFailure.error,
      () => this.#loadDescriptions(),
      t("problem_report.descriptions_load_failed"),
      this.reviewBusy,
    );
  }

  #renderDescriptions() {
    if (!this.canReviewDescriptions) return nothing;
    if (!this.descriptions)
      return this.reviewFailure
        ? this.#draftNotice()
        : this.#draftRead.render("descriptions-loading");
    return html`
      <h2 data-description-heading tabindex="-1">${t("problem_report.review_title")}</h2>
      ${this.reviewError ? formMessage(t("problem_report.review_failed")) : nothing}
      ${
        this.reviewFailure
          ? this.#draftNotice()
          : html`<wt-button
              data-description-refresh
              variant="secondary"
              ?loading=${!!this.#reviewRead}
              ?disabled=${this.reviewBusy && !this.#reviewRead}
              @click=${this.#loadDescriptions}
              >${t("problem_report.review_refresh")}</wt-button
            >`
      }
      <p role="status">${this.reviewResult ? t(`problem_report.${this.reviewResult}`) : ""}</p>
      ${
        this.descriptions?.length === 0
          ? html`<div class="log-frame review-empty">
              ${emptyReadMessage(t("problem_report.review_empty"))}
            </div>`
          : nothing
      }
      ${this.descriptions?.map(
        ({ reportId, description, time }) => html`
          <div data-problem-description>
            <time datetime=${new Date(time).toISOString()}
              >${formatRecentMinute(time, currentLocale())}</time
            >
            <pre class="description">${description}</pre>
            <div class="controls">
              ${(["send", "discard"] as const).map(
                (decision) => html`
                  <wt-button
                    data-description-decision=${decision}
                    variant=${decision === "send" && !this.reviewBusy ? "primary" : "secondary"}
                    ?disabled=${this.reviewBusy}
                    @click=${() => this.#decideDescription(reportId, decision)}
                    >${t(`problem_report.review_${decision}`)}</wt-button
                  >
                `,
              )}
            </div>
          </div>
        `,
      )}
    `;
  }

  #refresh(passive = false): Promise<void> {
    this.#inFlight ??= this.#read(passive).then((stale) => {
      this.#inFlight = undefined;
      if (stale && this.isConnected) void this.#refresh();
    });
    return this.#inFlight;
  }

  /** Resolves to whether the level changed while it read, so its answer was dropped. */
  async #read(passive: boolean): Promise<boolean> {
    const level = this.level;
    try {
      const api = passive ? (this.api.background ?? this.api) : this.api;
      const [recent, verbosity] = await Promise.all([
        api.getRecentLogs(LINE_LIMIT, level),
        api.getVerbosity(),
      ]);
      if (level !== this.level) return true;
      this.recent = recent;
      this.verbosity = verbosity;
      this.logReadError = null;
    } catch (error) {
      if (level === this.level) this.#showReadError(error);
    }
    return level !== this.level;
  }

  /** A refresh already in flight is waited for instead, so the header catches up on the next poll
   * tick. */
  async #raise(): Promise<void> {
    this.errorKey = null;
    try {
      await this.api.setVerbosity("debug", WINDOW_MINUTES);
      await this.#refresh();
    } catch (error) {
      this.errorKey = codeOf(error);
    }
  }

  #showReadError(error: unknown): void {
    // A reply from the box rules out the browser's connection message.
    if (codeOf(error) === "connection.failed" && !dashboardReadError(error).unreachable)
      error = undefined;
    if (this.logReadError === null || !sameReadFailure(this.logReadError.error, error))
      this.logReadError = { error };
  }

  #renderLog(): TemplateResult {
    const now = new Date();
    const timeZone = this.recent?.timeZone ?? "UTC";
    const locale = currentLocale();
    const formatAt = (at: string) => formatLogTimestamp(at, locale, { now, timeZone });
    const query = foldForSearch(this.search.trim());
    const rows =
      this.recent?.lines.flatMap(({ at, level, event, requestId, ...fields }) => {
        const localTime = formatAt(at);
        const request = requestId ? `${t("diagnostics.request_id")} ${requestId}` : "";
        const details = Object.entries(fields)
          .map(
            ([key, value]) => `${key}=${typeof value === "string" ? value : JSON.stringify(value)}`,
          )
          .join(" · ");
        const logText = [localTime, level, event, request, details].join(" ");
        // Punctuated fragments such as b2-c3 can match inside request IDs.
        if (query && !foldForSearch(logText).includes(query)) return [];
        return html`<li class="lvl-${level}">
          <time datetime=${at}>${localTime}</time> <span class="level">${level}</span>
          <span class="event">${event}</span>${
            request ? html` · ${request}` : nothing
          }${details ? html` · ${details}` : nothing}
        </li>`;
      }) ?? [];
    const oldest = this.recent?.oldestScannedAt;
    const noMatches = query !== "" || Boolean(oldest);
    return html`
      ${
        rows.length
          ? html`<ol class="log" role="list" data-test="log">
              ${rows}
            </ol>`
          : html`<div class="log-frame" data-test=${noMatches ? "no-matches" : "empty"}>
              ${emptyReadMessage(t(noMatches ? "diagnostics.no_matches" : "diagnostics.empty"))}
            </div>`
      }
      ${
        oldest
          ? html`<p class="verbosity">
              ${fill("diagnostics.searched_since", { limit: String(LINE_LIMIT), time: formatAt(oldest) })}
            </p>`
          : nothing
      }
    `;
  }

  #renderVerbosity(): TemplateResult | typeof nothing {
    if (this.verbosity?.level !== "debug") return nothing;
    return html`<span class="verbosity" data-test="verbosity-on">
      ${t("diagnostics.verbosity.on")}${
        this.verbosity.revertsAt
          ? html` ·
              <span data-test="verbosity-window"
                >${fill("diagnostics.verbosity.window", { time: formatClockTime(this.verbosity.revertsAt, this.recent?.timeZone ?? "UTC") })}</span
              >`
          : nothing
      }
    </span>`;
  }

  override render(): TemplateResult {
    return html`
      <h1 class="title">${t("diagnostics.title")}</h1>
      ${this.errorKey ? formMessage(codeMessage(this.errorKey)) : nothing}
      <div class="controls">
        <wt-button variant="primary" data-test="raise-verbosity" @click=${() => void this.#raise()}>
          ${t("diagnostics.verbosity.raise")}
        </wt-button>
        <div class="log-actions">
          <wt-button
            variant="secondary"
            data-test="toggle-pause"
            @click=${() => (this.paused = !this.paused)}
          >
            ${t(this.paused ? "diagnostics.action.resume" : "diagnostics.action.pause")}
          </wt-button>
          <wt-button
            variant="ghost"
            data-test="clear"
            @click=${() => (this.recent = this.recent && { ...this.recent, lines: [], oldestScannedAt: null })}
          >
            ${t("diagnostics.action.clear")}
          </wt-button>
        </div>
        ${this.#renderVerbosity()}
      </div>

      ${this.#outageNotice()} ${this.#renderDescriptions()} ${this.#renderReports()}

      <div class="filters">
        <wt-combobox
          preserve-order
          search="never"
          name="log-level"
          label=${t("diagnostics.filter.level")}
          .options=${LEVELS.map((value) => ({ value, label: t(`diagnostics.filter.${value}`) }))}
          .value=${this.level}
          @wt-change=${(event: CustomEvent<{ value: DiagnosticsLevel }>) => {
            this.level = event.detail.value;
            if (this.recent) this.recent = { ...this.recent, lines: [], oldestScannedAt: null };
            void this.#refresh();
          }}
        ></wt-combobox>
        <wt-input
          name="log-search"
          type="search"
          variant="outlined"
          placeholder=${t("diagnostics.filter.search")}
          clear-label=${t("search.clear")}
          .value=${this.search}
          @wt-change=${(event: CustomEvent<{ value: string }>) => (this.search = event.detail.value)}
        ></wt-input>
      </div>

      ${this.logReadError && !this.#sharedFailure(this.logReadError) ? dashboardReadNotice(this.logReadError.error, () => this.#refresh(), t("diagnostics.load_error")) : nothing}
      ${this.recent ? this.#renderLog() : this.logReadError ? nothing : this.#logRead.render()}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-diagnostics-screen": DiagnosticsScreen;
  }
}
