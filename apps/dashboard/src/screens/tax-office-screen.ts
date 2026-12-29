import { ref } from "lit/directives/ref.js";
import { divertToPhone } from "@waitron/ui/src/phone-action.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { tableNoMatches } from "@waitron/dashboard-kit";
import {
  ChangeObserver,
  DialogEntryHistory,
  EMPTY_REQUIRED,
  FormFeedback,
  ListRefusalActions,
  UrlStateController,
  baseStyles,
  formMessage,
  formMessageStyles,
  belongsToComposition,
  navigationGuardFor,
  pageTitleStyles,
  rowLinkColumn,
  type DataTableColumn,
  type TableFilterTag,
} from "@waitron/ui";
import {
  formatAbsoluteDate,
  formatDateRange,
  formatMoney,
  formatPercent,
  formatRecentDate,
  formatRecentMinute,
  isCalendarDate,
  isUuid,
  subscribeLocalDay,
  TAX_OFFICE_NUMBER_PATTERNS,
} from "@waitron/shared";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-data-table.js";
import { tableFilterSectionStyles } from "@waitron/ui/src/components/wt-data-table-filter-styles.js";
import "@waitron/ui/src/components/wt-date-range-filter.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-price-input.js";
import { type DashboardApi } from "../api/client.js";
import {
  TAX_OFFICE_KINDS,
  type MonthDownloadDto,
  type TaxOfficeCursor,
  type TaxOfficeInvoiceDto,
  type TaxOfficeKind,
  type TaxOfficeQuery,
} from "../api/reporting-api.js";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { dashboardReadError, dashboardReadNoticeStyles } from "../widgets/dashboard-read-notice.js";
import type { TableReadError } from "@waitron/ui/src/components/wt-data-table-message.js";
import { codeMessage, codeOf, paramsOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { guideHref } from "../help-guide.js";
import { dashboardPath, invoicePreviewAddress } from "../navigation.js";
import {
  clockTime,
  downloadLabel,
  monthName,
  saveTaxOfficeFile,
  startBrowserDownload,
  type StartDownload,
} from "../tax-office-download.js";
import { goToLabel } from "../widgets/alert-format.js";
import "../widgets/invoice-preview-dialog.js";
import { titleRowStyles } from "../widgets/title-row.js";

type Filter = Omit<TaxOfficeQuery, "after">;
const TEXT_FIELDS = ["q", "rate", "amount"] as const;
type TextField = (typeof TEXT_FIELDS)[number];
type NumericFilter = Exclude<TextField, "q">;
const PANEL_FIELDS = ["amount", "rate", "kind", "operationFrom", "operationTo"] as const;
const DATE_FIELDS = {
  issued: ["from", "to"],
  operation: ["operationFrom", "operationTo"],
} as const;
type DateRange = keyof typeof DATE_FIELDS;
type DateField = (typeof DATE_FIELDS)[DateRange][number];

const FILTER_KEYS = [
  "from",
  "to",
  "q",
  "rate",
  "amount",
  "operationFrom",
  "operationTo",
  "kind",
] as const satisfies readonly (keyof Filter)[];
const FIELD_OF: Record<string, { control: string; message: StringKey }> = {
  from: { control: "from", message: "tax_office.refused.date" },
  to: { control: "to", message: "tax_office.refused.date" },
  range: { control: "to", message: "tax_office.refused.range" },
  operationFrom: { control: "operationFrom", message: "tax_office.refused.date" },
  operationTo: { control: "operationTo", message: "tax_office.refused.date" },
  operationRange: { control: "operationTo", message: "tax_office.refused.operation_range" },
  q: { control: "q", message: "tax_office.refused.search" },
  rate: { control: "rate", message: "tax_office.refused.rate" },
  amount: { control: "amount", message: "tax_office.refused.amount" },
  kind: { control: "kind", message: "tax_office.refused.kind" },
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const keyOf = (filter: Filter) => JSON.stringify(FILTER_KEYS.map((name) => filter[name] ?? null));

function monthRange(offset = 0): { from: string; to: string } {
  const now = new Date();
  const month = now.getMonth() + offset;
  const day = (date: Date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  return {
    from: day(new Date(now.getFullYear(), month, 1)),
    to: day(new Date(now.getFullYear(), month + 1, 0)),
  };
}

@customElement("dashboard-tax-office-screen")
export class TaxOfficeScreen extends LitElement {
  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
  }

  static override styles = [
    baseStyles,
    formMessageStyles,
    pageTitleStyles,
    titleRowStyles,
    tableFilterSectionStyles,
    dashboardReadNoticeStyles,
    ListRefusalActions.styles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .guide {
        color: var(--wt-color-primary-text);
      }
      .guide-line {
        margin: 0 0 var(--wt-space-4);
      }
      .notice {
        --wt-form-message-margin: 0;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-3);
        margin: 0 0 var(--wt-space-3);
      }
      .month-file p {
        margin: 0;
      }
      .notice:has(.form-message) {
        flex-direction: column;
        align-items: flex-start;
      }
      wt-data-table + [data-first-read-failed] {
        margin-top: var(--wt-space-3);
      }
      .more {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-3);
        margin-top: var(--wt-space-4);
      }
      wt-data-table::part(open) {
        display: inline-flex;
        align-items: center;
        min-width: var(--wt-tap-min);
        padding: 0;
        border: 0;
        background: none;
        font: inherit;
        color: var(--wt-color-primary-text);
        text-decoration: underline;
        cursor: pointer;
      }
      wt-data-table::part(mark),
      wt-data-table::part(line) {
        display: block;
      }
      wt-data-table::part(mark) {
        color: var(--wt-color-text-muted);
      }
      wt-data-table::part(customer),
      wt-data-table::part(refs) {
        display: block;
        max-width: var(--wt-cell-name-max-width);
        white-space: normal;
      }
      wt-data-table::part(line) {
        white-space: nowrap;
      }
      wt-data-table::part(cancelled) {
        display: block;
        font-weight: var(--wt-font-weight-bold);
        color: var(--wt-color-danger);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) startDownload: StartDownload = startBrowserDownload;
  @property({ attribute: false }) refusalLine?: (line?: Element) => void;
  @property({ attribute: false }) monthFile: MonthDownloadDto = { status: "none" };
  /** The file that has no line here, though the box prepares or holds it. */
  @property({ attribute: false }) settledFile: string | null = null;
  @property({ attribute: false }) canOpenBackups = false;
  /** The fields as the person left them, text untrimmed; a read waits until both issue dates are filled. */
  @state() private filter: Filter = monthRange();
  @state() private customRanges: Partial<Record<DateRange, boolean>> = {};
  @state() private invoices: TaxOfficeInvoiceDto[] = [];
  @state() private next: TaxOfficeCursor | null = null;
  @state() private timeZone = "UTC";
  @state() private loading = true;
  @state() private loadingMore = false;
  @state() private refusal: { field: string; message: string } | null = null;
  @state() private readError?: TableReadError;
  /** A press that failed; kept apart from a read's message so neither clears the other. */
  @state() private actionRefusal: { code: string; message: string } | null = null;
  @state() private previewAddress: string | null = null;
  @state() private invoiceUnavailable = false;
  #openedFrom?: { invoice: TaxOfficeInvoiceDto; opener: HTMLElement };
  #addressFilters?: string;
  /** The `YYYY-MM` being asked for: the month pressed, which a later Issued from change does not move. */
  @state() private requestingMonth: string | null = null;
  #saving = false;
  #read = 0;
  /** The filter of the read last sent, so the address change this screen writes does not send it twice. */
  #requested?: string;
  #textTimer?: ReturnType<typeof setTimeout>;
  /** The filter the listed rows answer; a half-typed range must not change what the next page reads. */
  #shown?: Filter;

  readonly #url = new UrlStateController(this, () => this.#restoreAddress(), dashboardPath);
  readonly #previewHistory = new DialogEntryHistory(this.#url, "invoice");
  readonly #listRefusals = new ListRefusalActions(this, "wt-data-table", () => {
    this.invoiceUnavailable = false;
  });

  #restoreAddress(): void {
    if (this.#url.read("dashboard") !== "invoices") return;
    const address = this.#readAddress();
    const filters = keyOf(address);
    const invoice = this.#url.read("invoice");
    const filtersChanged = filters !== this.#addressFilters;
    const previewChanged = invoice !== this.previewAddress;
    this.#cancelText();
    if (filtersChanged) this.invoiceUnavailable = false;
    if (!previewChanged || filtersChanged) {
      const fields = this.#query(this.filter);
      if (fields === null || keyOf(fields) !== filters) {
        this.#feedback.reset();
        this.filter = address;
        this.customRanges = {};
      }
      void this.#load(address);
    }
    this.#addressFilters = filters;
    if (!previewChanged) return;
    this.previewAddress = invoice;
    if (invoice === null) return;
    if (this.#openedFrom?.invoice.id !== invoice.toLowerCase()) this.#openedFrom = undefined;
    this.invoiceUnavailable = false;
    if (!isUuid(invoice)) this.#unavailable(invoice);
  }

  override disconnectedCallback(): void {
    this.#cancelText();
    this.#read++;
    this.previewAddress = null;
    this.#openedFrom = undefined;
    this.#requested = undefined;
    super.disconnectedCallback();
  }

  #readAddress(): Filter {
    const read = (key: keyof Filter) => {
      const value = this.#url.read(key)?.trim();
      return value === undefined || value === "" ? undefined : value;
    };
    const from = read("from");
    const to = read("to");
    const kind = read("kind");
    const filter: Filter =
      from !== undefined && to !== undefined && DAY.test(from) && DAY.test(to)
        ? { from, to }
        : monthRange();
    for (const key of ["q", "rate", "amount", "operationFrom", "operationTo"] as const) {
      const value = read(key);
      if (value !== undefined) filter[key] = value;
    }
    if ((TAX_OFFICE_KINDS as readonly string[]).includes(kind ?? ""))
      filter.kind = kind as TaxOfficeKind;
    return filter;
  }

  /** The read the fields ask for, or null while an issue date is empty. */
  #query(fields: Filter): Filter | null {
    if (fields.from === undefined || fields.to === undefined) return null;
    const query: Filter = { ...fields };
    for (const key of TEXT_FIELDS) {
      const value = fields[key]?.trim();
      if (value) query[key] = value;
      else delete query[key];
    }
    return query;
  }

  readonly #feedback = new FormFeedback(this);

  #edit(key: keyof Filter, value: string): void {
    const next: Filter = { ...this.filter };
    if (value === "") delete next[key];
    else (next as Record<string, string>)[key] = value;
    this.filter = next;
  }

  #cancelText(): void {
    clearTimeout(this.#textTimer);
    this.#textTimer = undefined;
  }

  #send(force = false, fields = this.filter) {
    this.#cancelText();
    this.invoiceUnavailable = false;
    const query = this.#query(fields);
    if (query === null) return;
    this.#addressFilters = keyOf(query);
    // Read first: the address change that follows then finds this read already sent.
    void this.#load(query, { force });
    return this.#url.write({
      ...Object.fromEntries(FILTER_KEYS.map((key) => [key, query[key] ?? null])),
      invoice: null,
    });
  }

  #text(key: TextField, value: string, immediate = false): void {
    if (key !== "q" && !immediate) this.#feedback.editNumber(key);
    this.#edit(key, value);
    this.#cancelText();
    if (immediate) this.#send(true);
    else this.#textTimer = setTimeout(() => this.#send(), 400);
  }

  #fieldRefusal(error: unknown) {
    const raw = (error as { params?: { field?: unknown } } | null)?.params?.field;
    const field =
      codeOf(error) === "management.request_invalid" && typeof raw === "string"
        ? FIELD_OF[raw]
        : undefined;
    return field === undefined ? null : { field: field.control, message: t(field.message) };
  }

  async #load(filter: Filter, { force = false } = {}): Promise<void> {
    const key = keyOf(filter);
    if (!force && key === this.#requested) return;
    this.#requested = key;
    const read = ++this.#read;
    this.loading = true;
    this.loadingMore = false;
    this.readError = undefined;
    try {
      const page = await this.api.listTaxOfficeInvoices(filter);
      if (read !== this.#read) return;
      this.invoices = page.rows;
      this.next = page.next;
      this.timeZone = page.timeZone;
      this.#shown = filter;
      this.refusal = null;
    } catch (error) {
      if (read !== this.#read) return;
      this.invoices = [];
      this.next = null;
      this.refusal = this.#fieldRefusal(error);
      if (!this.refusal) {
        this.readError = {
          ...dashboardReadError(error, t("tax_office.load_failed")),
          retry: () => this.#load(filter, { force: true }),
        };
      }
    } finally {
      if (read === this.#read) this.loading = false;
    }
  }

  async #more(): Promise<void> {
    if (this.next === null || this.#shown === undefined || this.loadingMore) return;
    const read = this.#read;
    this.loadingMore = true;
    try {
      const page = await this.api.listTaxOfficeInvoices({ ...this.#shown, after: this.next });
      if (read !== this.#read) return;
      this.readError = undefined;
      this.invoices = [...this.invoices, ...page.rows];
      this.next = page.next;
    } catch (error) {
      if (read === this.#read) {
        this.readError = {
          ...dashboardReadError(error, t("tax_office.more_failed")),
          retry: () => this.#more(),
        };
      }
    } finally {
      if (read === this.#read) this.loadingMore = false;
    }
  }

  #invoicePath(id: string): string | null {
    if (this.#shown === undefined) return null;
    const { from, to } = this.#shown;
    return invoicePreviewAddress(from, to, id);
  }

  async #open(invoice: TaxOfficeInvoiceDto, opener: HTMLElement): Promise<void> {
    if (this.#shown === undefined) return;
    const { from, to } = this.#shown;
    if (this.#textTimer !== undefined) {
      const draft = this.filter;
      const complete = this.#query(draft) !== null;
      const move = this.#send(false, complete ? draft : { ...draft, from, to });
      if (move && (await move) !== "proceeded") return;
      if (!complete) this.filter = draft;
    }
    this.#openedFrom = { invoice, opener };
    void this.#previewHistory.writeStep(invoice.id, { from, to }, { start: true });
    if (!navigationGuardFor(window)) this.#restoreAddress();
  }

  #closePreview(id: string): void {
    const address = this.#url.read("invoice");
    if (address?.toLowerCase() !== id) return;
    void this.#previewHistory.close(address);
    if (!navigationGuardFor(window) && this.#url.read("invoice") === null) this.#restoreAddress();
  }

  #unavailable(address: string): void {
    if (this.#url.read("invoice") !== address) return;
    this.invoiceUnavailable = true;
    void this.#url.write({ invoice: null }, true);
    if (!navigationGuardFor(window)) this.#restoreAddress();
  }

  /** The `YYYY-MM` of the issue range's start, or null while that date is not a calendar day. */
  #month(): string | null {
    const from = this.filter.from;
    return from !== undefined && isCalendarDate(from) ? from.slice(0, 7) : null;
  }

  #refused(error: unknown): void {
    const code = codeOf(error);
    this.actionRefusal = { code, message: codeMessage(code, currentLocale(), paramsOf(error)) };
  }

  #tell(type: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  /** The answer goes to the app shell, which keeps it unless a read already saw that build. */
  async #requestMonth(): Promise<void> {
    if (divertToPhone()) return;
    const month = this.#month();
    if (month === null || this.#busyMonth() !== null) return;
    this.requestingMonth = month;
    this.actionRefusal = null;
    try {
      this.#tell("tax-office-month-requested", await this.api.requestTaxOfficeMonth(month));
    } catch (error) {
      this.#refused(error);
    } finally {
      this.requestingMonth = null;
    }
  }

  async #saveMonth(file: { id: string; month: string }): Promise<void> {
    if (divertToPhone()) return;
    if (this.#saving) return;
    this.#saving = true;
    this.actionRefusal = null;
    try {
      const id = await saveTaxOfficeFile(this.api, file.month, this.startDownload);
      this.#tell("tax-office-month-settled", { id });
    } catch (error) {
      this.#refused(error);
      // Only a file found gone is settled; any other refusal leaves Download to try again.
      if (codeOf(error) === "tax_office.download_missing")
        this.#tell("tax-office-month-settled", { id: file.id });
    } finally {
      this.#saving = false;
    }
  }

  /** Space is freed on Backups; a session that cannot open it is offered an administrator's sign-in. */
  #spaceNextStep() {
    return this.canOpenBackups
      ? html`<wt-button
          variant="secondary"
          data-test="space-go-to-backups"
          @click=${() => this.#tell("wt-alert-go-to", { screen: "backup" })}
          >${goToLabel("backup")}</wt-button
        >`
      : html`<wt-button
          variant="secondary"
          data-test="space-admin-sign-in"
          @click=${() => this.#tell("admin-sign-in", null)}
          >${t("staff.sign_in_as_admin")}</wt-button
        >`;
  }

  /** The month the server is preparing for this person, or the one being asked for. */
  #busyMonth(): string | null {
    return (
      this.requestingMonth ?? (this.monthFile.status === "building" ? this.monthFile.month : null)
    );
  }

  #monthAction() {
    const busy = this.#busyMonth();
    const month = busy ?? this.#month();
    const label = (key: StringKey, yearMonth: string) => fill(key, { month: monthName(yearMonth) });
    return html`<wt-button
      data-test="download-month"
      variant=${month === null ? "secondary" : "primary"}
      ?disabled=${month === null}
      ?loading=${busy !== null}
      @click=${() => void this.#requestMonth()}
      >${
        busy !== null
          ? label("tax_office.downloading_month", busy)
          : month === null
            ? t("tax_office.download_no_month")
            : label("tax_office.download_month", month)
      }</wt-button
    >`;
  }

  #monthFileLine() {
    const file = this.monthFile;
    if (file.status === "none" || file.id === this.settledFile) return nothing;
    const month = monthName(file.month);
    if (file.status !== "ready") {
      if (file.status === "building")
        return html`<div class="notice month-file" data-test="month-file" role="status">
          <p>${t("backup.download.leave")}</p>
        </div>`;
      const stopped = file.refusal;
      const reason = stopped
        ? codeMessage(stopped.code, currentLocale(), stopped.params)
        : fill("tax_office.notice_failed", { month });
      return html`<div class="notice month-file failed" data-test="month-file">
        <div ${this.refusalLine ? ref(this.refusalLine) : nothing}>${formMessage(reason)}</div>
        ${stopped === null ? nothing : this.#spaceNextStep()}
      </div>`;
    }
    return html`<div class="notice month-file" data-test="month-file" role="status">
      <p>${fill("tax_office.notice_ready", { month, time: clockTime(file.expiresAt) })}</p>
      <wt-button
        variant="secondary"
        data-test="save-month-file"
        @click=${() => void this.#saveMonth(file)}
        >${downloadLabel(file.bytes)}</wt-button
      >
    </div>`;
  }

  #columns(): DataTableColumn<TaxOfficeInvoiceDto>[] {
    const locale = currentLocale();
    const money = (value: string) => formatMoney(value, locale);
    const zone = { timeZone: this.timeZone };
    const lines = (
      invoice: TaxOfficeInvoiceDto,
      part: string,
      value: (line: TaxOfficeInvoiceDto["vat"][number]) => string,
    ) => invoice.vat.map((line) => html`<span part="line ${part}">${value(line)}</span>`);
    return [
      {
        key: "number",
        label: t("tax_office.col.number"),
        cell: (invoice) => {
          return html`<span part="open">${invoice.number}</span>${
              invoice.corrects.length === 0
                ? nothing
                : html`<span part="mark refs"
                    >${fill("tax_office.corrects", {
                      numbers: invoice.corrects.join(", "),
                    })}</span
                  >`
            }${
              invoice.reissueOf === null
                ? nothing
                : html`<span part="mark refs"
                    >${fill("tax_office.reissue_of", { number: invoice.reissueOf })}</span
                  >`
            }${
              invoice.cancelledAt === null
                ? nothing
                : html`<span part="cancelled">${t("tax_office.cancelled")}</span
                    ><span part="mark"
                      >${formatRecentDate(invoice.cancelledAt, locale, zone)}</span
                    >`
            }`;
        },
      },
      {
        key: "kind",
        label: t("tax_office.col.kind"),
        choosable: "shown",
        cell: (invoice) =>
          html`<abbr title=${t(`tax_office.kind.${invoice.kind}`)}>${invoice.kind}</abbr>`,
      },
      {
        key: "issued",
        label: t("tax_office.col.issued"),
        choosable: "shown",
        cell: (invoice) =>
          html`${formatRecentMinute(invoice.issuedAt, locale, zone)}${
            invoice.operationDate === null
              ? nothing
              : html`<span part="mark"
                  >${fill("tax_office.operation_on", { date: formatAbsoluteDate(invoice.operationDate, locale) })}</span
                >`
          }`,
      },
      {
        key: "customer",
        label: t("tax_office.col.customer"),
        choosable: "shown",
        cell: (invoice) =>
          html`<span part="customer">${invoice.customerName ?? ""}</span
            >${invoice.customerTaxId === null ? nothing : html`<span part="mark">${invoice.customerTaxId}</span>`}`,
      },
      {
        key: "total",
        label: t("tax_office.col.total"),
        choosable: "shown",
        numeric: true,
        cell: (invoice) => money(invoice.total),
      },
      {
        key: "base",
        label: t("tax_office.col.base"),
        choosable: "shown",
        numeric: true,
        cell: (invoice) => lines(invoice, "base", (line) => money(line.base)),
      },
      {
        key: "rate",
        label: t("tax_office.col.rate"),
        choosable: "shown",
        numeric: true,
        cell: (invoice) =>
          lines(invoice, "rate", (line) => formatPercent(Number(line.rate), locale)),
      },
      {
        key: "tax",
        label: t("tax_office.col.tax"),
        choosable: "shown",
        numeric: true,
        cell: (invoice) => lines(invoice, "tax", (line) => money(line.tax)),
      },
      rowLinkColumn(t("orders.view")),
    ];
  }

  #chooseDates(range: DateRange, key: string): void {
    this.customRanges = { ...this.customRanges, [range]: key === "custom" };
    if (key === "custom") return;
    const [from, to] = DATE_FIELDS[range];
    const retry = this.refusal?.field === from || this.refusal?.field === to;
    if (retry) this.refusal = null;
    const next = { ...this.filter };
    if (key === "any") {
      delete next[from];
      delete next[to];
    } else {
      const month = monthRange(key === "last-month" ? -1 : 0);
      next[from] = month.from;
      next[to] = month.to;
    }
    this.filter = next;
    this.#send(retry);
  }

  #dateFilter(range: DateRange) {
    const [from, to] = DATE_FIELDS[range];
    const required = range === "issued";
    const current = monthRange();
    const previous = monthRange(-1);
    const matches = (month: typeof current) =>
      this.filter[from] === month.from && this.filter[to] === month.to;
    const chosen =
      this.customRanges[range] || this.refusal?.field === from || this.refusal?.field === to
        ? "custom"
        : matches(current)
          ? "this-month"
          : required && matches(previous)
            ? "last-month"
            : !required && this.filter[from] === undefined && this.filter[to] === undefined
              ? "any"
              : "custom";
    const field = (name: DateField, label: StringKey, bound: StringKey) => ({
      name,
      label: t(label),
      boundLabel: t(bound),
      badInputMessage: required ? t("attendance_export.invalid_date") : "",
      value: this.filter[name] ?? "",
      required,
      error:
        required && this.filter[name] === undefined
          ? EMPTY_REQUIRED
          : this.refusal?.field === name
            ? this.refusal.message
            : "",
    });
    return html`<wt-date-range-filter
      slot=${required ? "toolbar-date" : nothing}
      ?preset-field=${!required}
      data-range=${range}
      heading=${t(required ? "tax_office.issued_dates" : "tax_office.operation_dates")}
      locale=${currentLocale()}
      chosen=${chosen}
      .choices=${[
        ...(required ? [] : [{ key: "any", label: t("tax_office.date_any") }]),
        { key: "this-month", label: t("tax_office.date_this_month") },
        ...(required ? [{ key: "last-month", label: t("tax_office.date_last_month") }] : []),
        { key: "custom", label: t("tax_office.date_custom") },
      ]}
      .from=${field(from, required ? "tax_office.issued_from" : "tax_office.operation_from", "tax_office.date_from")}
      .to=${field(to, required ? "tax_office.issued_to" : "tax_office.operation_to", "tax_office.date_until")}
      @wt-date-preset=${(event: CustomEvent<{ key: string }>) =>
        this.#chooseDates(range, event.detail.key)}
      @wt-date-edit=${(event: CustomEvent<{ field: DateField; value: string }>) => {
        this.customRanges = { ...this.customRanges, [range]: true };
        this.#edit(event.detail.field, event.detail.value);
        this.#send();
      }}
    ></wt-date-range-filter>`;
  }

  #submitText(key: TextField, event: KeyboardEvent): void {
    if (event.key === "Enter" && !belongsToComposition(event))
      this.#text(key, (event.currentTarget as HTMLElementTagNameMap["wt-input"]).value, true);
  }

  #searchField() {
    return html`<wt-input
      slot="toolbar-search"
      type="search"
      variant="outlined"
      name="q"
      label=${t("tax_office.search")}
      placeholder=${t("tax_office.search_hint")}
      clear-label=${t("search.clear")}
      .error=${this.refusal?.field === "q" ? this.refusal.message : ""}
      .value=${this.filter.q ?? ""}
      @wt-change=${(event: CustomEvent<{ value: string }>) => this.#text("q", event.detail.value)}
      @keydown=${(event: KeyboardEvent) => this.#submitText("q", event)}
    ></wt-input>`;
  }

  #numberField(key: NumericFilter, label: StringKey, hint?: StringKey) {
    const value = this.filter[key] ?? "";
    const refused = this.refusal?.field === key ? this.refusal.message : "";
    const text = value.trim();
    const invalid =
      this.#feedback.checksNumber(key) &&
      text !== "" &&
      !TAX_OFFICE_NUMBER_PATTERNS[key].test(text);
    return html`<div class="filter-section">
      <h3>${t(label)}</h3>
      <wt-price-input
        name=${key}
        label=${t(label)}
        hide-label
        help-text=${hint === undefined ? "" : t(hint)}
        fixed-unit
        unit=${key === "rate" ? "%" : ""}
        locale=${key === "amount" ? currentLocale() : ""}
        decimal-locale=${currentLocale()}
        .error=${invalid ? t(FIELD_OF[key]!.message) : refused}
        .value=${value}
        @focusout=${() => this.#feedback.leaveNumber(key)}
        @wt-change=${(event: CustomEvent<{ value: string }>) => this.#text(key, event.detail.value)}
        @keydown=${(event: KeyboardEvent) => this.#submitText(key, event)}
      ></wt-price-input>
    </div>`;
  }

  #clearPanelFilters(): void {
    const filter = { ...this.filter };
    for (const field of PANEL_FIELDS) delete filter[field];
    this.filter = filter;
    this.customRanges = { ...this.customRanges, operation: false };
    this.#feedback.reset();
    this.#send();
  }

  #panelTags(): TableFilterTag[] {
    const { amount, rate, kind, operationFrom, operationTo } = this.filter;
    const locale = currentLocale();
    const tags: TableFilterTag[] = [];
    const add = (
      key: NumericFilter | "kind",
      label: StringKey,
      choice: string,
      columnKey?: string,
    ) =>
      tags.push({
        key,
        columnKey,
        label: t(label),
        choice,
        remove: () => {
          this.#edit(key, "");
          this.#send();
        },
      });
    if (amount?.trim()) {
      const choice = TAX_OFFICE_NUMBER_PATTERNS.amount.test(amount.trim())
        ? formatMoney(amount, locale)
        : amount;
      add("amount", "tax_office.amount", choice);
    }
    if (rate?.trim()) {
      const choice = TAX_OFFICE_NUMBER_PATTERNS.rate.test(rate.trim())
        ? formatPercent(Number(rate), locale)
        : rate;
      add("rate", "tax_office.rate", choice, "rate");
    }
    if (kind) add("kind", "tax_office.kind", `${kind} ${t(`tax_office.kind.${kind}`)}`, "kind");
    if (operationFrom || operationTo) {
      const format = (date: string) =>
        isCalendarDate(date) ? formatAbsoluteDate(date, locale) : date;
      const choice =
        operationFrom && operationTo
          ? isCalendarDate(operationFrom) && isCalendarDate(operationTo)
            ? formatDateRange(operationFrom, operationTo, locale)
            : `${format(operationFrom)} – ${format(operationTo)}`
          : operationFrom
            ? `${t("tax_office.date_from")} ${format(operationFrom)}`
            : `${t("tax_office.date_until")} ${format(operationTo!)}`;
      tags.push({
        key: "operation",
        label: t("tax_office.operation_dates"),
        choice,
        remove: () => this.#chooseDates("operation", "any"),
      });
    }
    return tags;
  }

  #panelFields() {
    return html`<div class="table-filters" slot="filters-start">
      ${this.#numberField("amount", "tax_office.amount", "tax_office.amount_hint")}
      ${this.#numberField("rate", "tax_office.rate")}
      <div class="filter-section">
        <h3>${t("tax_office.kind")}</h3>
        <wt-combobox
          ?preserve-order=${true /* The book's own order of kinds. */}
          name="kind"
          label=${t("tax_office.kind")}
          hide-label
          search="never"
          show-empty-option
          .error=${this.refusal?.field === "kind" ? this.refusal.message : ""}
          .options=${[
            { value: "", label: t("tax_office.kind_any") },
            ...TAX_OFFICE_KINDS.map((kind) => ({
              value: kind,
              label: `${kind} ${t(`tax_office.kind.${kind}`)}`,
            })),
          ]}
          .value=${this.filter.kind ?? ""}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            this.#edit("kind", event.detail.value);
            this.#send();
          }}
        ></wt-combobox>
      </div>
      <div class="filter-section">
        <h3>${t("tax_office.operation_dates")}</h3>
        ${this.#dateFilter("operation")}
      </div>
    </div>`;
  }

  override render() {
    const invoiceId = this.previewAddress?.toLowerCase() ?? null;
    const openedFrom = this.#openedFrom?.invoice.id === invoiceId ? this.#openedFrom : undefined;
    const opener = (invoiceId === null ? this.#openedFrom : openedFrom)?.opener;
    const number =
      openedFrom?.invoice.number ?? this.invoices.find(({ id }) => id === invoiceId)?.number;
    const refusal = this.refusal;
    const moreError = this.invoices.length ? this.readError : undefined;
    const listError =
      refusal && PANEL_FIELDS.some((field) => field === refusal.field) ? refusal.message : "";
    return html`<div class="heading">
        <h1 tabindex="-1">${t("tax_office.title")}</h1>
        ${this.#monthAction()}
      </div>
      <p class="guide-line">
        <a class="guide" href=${guideHref("invoices.overview")}>${t("tax_office.guide")}</a>
      </p>
      ${this.#monthFileLine()}
      ${
        this.actionRefusal === null
          ? nothing
          : html`<div class="notice">
              <div data-test="action-error">${formMessage(this.actionRefusal.message)}</div>
              ${this.actionRefusal.code === "tax_office.space_low" ? this.#spaceNextStep() : nothing}
            </div>`
      }
      <wt-data-table
        aria-label=${t("tax_office.title")}
        viewKey="waitron.invoices.table"
        filtersLabel=${t("table.filters")}
        filteredColumnLabel=${t("table.filtered_column")}
        filtersClearAllLabel=${t("table.filters_clear_all")}
        filtersCloseLabel=${t("table.filters_close")}
        .externalFilterTags=${this.#panelTags()}
        @wt-filters-clear=${this.#clearPanelFilters}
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
        .rows=${this.invoices}
        .columns=${this.#columns()}
        .rowKey=${(invoice: TaxOfficeInvoiceDto) => invoice.id}
        .rowHref=${(invoice: TaxOfficeInvoiceDto) => this.#invoicePath(invoice.id)}
        .rowClick=${(invoice: TaxOfficeInvoiceDto, opener: HTMLElement) => void this.#open(invoice, opener)}
        .rowClickLabel=${(invoice: TaxOfficeInvoiceDto) =>
          fill("tax_office.open_label", { number: invoice.number })}
        .loading=${this.loading}
        .loadingMessage=${t("tax_office.loading")}
        .emptyMessage=${tableNoMatches()}
        noMatchesMessage=${tableNoMatches()}
        .readError=${moreError ? undefined : this.readError}
        .errorMessage=${listError}
        >${this.#dateFilter("issued")} ${this.#searchField()} ${this.#panelFields()}
        ${this.#listRefusals.render(
          this.invoiceUnavailable ? codeMessage("invoice_delivery.not_found") : null,
          t("action.close"),
          "row-refusal",
        )}</wt-data-table
      >
      ${
        moreError
          ? firstReadNotice(
              moreError.unreachable ? "unreachable" : { failed: moreError.message },
              readStateCopy(currentLocale()),
              moreError.retry,
              true,
            )
          : nothing
      }
      ${
        this.next === null
          ? nothing
          : html`<div class="more">
              <wt-button
                data-test="more"
                ?loading=${this.loadingMore}
                @click=${() => void this.#more()}
                >${t("tax_office.more")}</wt-button
              >
            </div>`
      }
      <dashboard-invoice-preview-dialog
        .api=${this.api}
        .invoiceId=${invoiceId}
        .invoiceNumber=${number}
        .opener=${() => (opener?.isConnected ? opener : this.renderRoot.querySelector("h1"))}
        @invoice-preview-close=${(event: CustomEvent<string>) => this.#closePreview(event.detail)}
        @invoice-preview-unavailable=${(event: CustomEvent<string>) => {
          const address = this.previewAddress;
          if (address?.toLowerCase() === event.detail) this.#unavailable(address);
        }}
      ></dashboard-invoice-preview-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-tax-office-screen": TaxOfficeScreen;
  }
}
