import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { watchFirstRead, type FirstReadView } from "@waitron/ui/src/first-read.js";
import {
  firstReadNotice,
  firstReadNoticeStyles,
  listReadShapes,
} from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  QueryController,
  panelReadFailure,
  readFailure,
  currentLocale,
  tableNoMatches,
} from "@waitron/dashboard-kit";
import {
  addDecimal,
  decimal,
  formatAbsoluteDate,
  formatPercent,
  formatRecentMinute,
  subscribeLocalDay,
} from "@waitron/shared";
import {
  baseStyles,
  ChangeObserver,
  formatDecimalInput,
  pageTitleStyles,
  UrlStateController,
  type ComboboxOption,
  rowLinkColumn,
  type DataTableColumn,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-date-range-filter.js";
import "@waitron/ui/src/components/wt-notice.js";
import {
  AdjustmentReportAddress,
  adjustmentReportPath,
  entryHref,
  entryKey,
  type ReportRange,
} from "./adjustment-report-address.js";
import { MAX_ENTRY_PAGE_SIZE } from "../entry-pages.js";
import type {
  AdjustmentAction,
  AdjustmentEntry,
  AdjustmentEntryPage,
  AdjustmentReport,
  AdjustmentStageGroup,
  AdjustmentTally,
  AdjustmentTotals,
  AdjustmentsApi,
  EntriesOf,
} from "./client.js";
import {
  count,
  entryWords,
  focusEntryOpener,
  money,
  NONE,
  NO_TOTALS,
  peopleCell,
  personName,
  personRows,
  reasonLabel,
  type PersonRow,
} from "./adjustment-report-presentation.js";
import { firstReadThenPassive } from "./first-read.js";
import { QUERY_DEPENDENCIES } from "./live-queries.js";
import { kindTotalName, stageName, t, tf, type StringKey } from "./strings.js";

const COMP_ACTIONS: readonly AdjustmentAction[] = ["comp", "discount_percent", "discount_amount"];
const KINDS: readonly { kind: "void" | "comp"; actions: readonly AdjustmentAction[] }[] = [
  { kind: "void", actions: ["cancel"] },
  { kind: "comp", actions: COMP_ACTIONS },
];
const STAGES: readonly AdjustmentStageGroup[] = [
  "beforeFiring",
  "afterFiring",
  "afterServing",
  "billDiscount",
];
interface BreakdownRow {
  key: string;
  label: string;
  tally: AdjustmentTally;
}

/** The route writes a rate as a one-place decimal string; it is only ever displayed. */
function rate(value: string | null): string {
  return value === null ? NONE : formatPercent(Number(value), currentLocale(), 1, 1);
}

function sumTallies(tallies: AdjustmentTally[]): AdjustmentTally {
  return tallies.reduce((sum, tally) => ({
    count: sum.count + tally.count,
    reduction: addDecimal(decimal(sum.reduction), decimal(tally.reduction)),
    cancelledNominalValue: addDecimal(
      decimal(sum.cancelledNominalValue),
      decimal(tally.cancelledNominalValue),
    ),
  }));
}

/** How many, and what they took off; just the count when there were none. */
function tallyCell(tally: AdjustmentTally): string {
  return tally.count === 0 ? count(0) : `${count(tally.count)} · ${money(tally.reduction)}`;
}

/** The rows a read of the list brought, from the top; `met` when they reached a row shown. */
interface ListRead extends AdjustmentEntryPage {
  met: boolean;
}

/** What a list asked for; `reasonId` is absent while every reason is listed. */
interface Listed {
  from: string;
  to: string;
  of: EntriesOf;
  reasonId?: string;
}

/** The Reason field's value while no reason is chosen; a reason's id is a UUID, never this. */
const ALL_REASONS = "all";

@customElement("dashboard-adjustment-report-screen")
export class AdjustmentReportScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    firstReadNoticeStyles,
    emptyReadMessageStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      h1 {
        margin-top: 0;
      }
      h2 {
        margin: var(--wt-space-6) 0 var(--wt-space-2);
        font-size: var(--wt-font-size-md);
      }
      .intro,
      .hint {
        margin-top: 0;
        color: var(--wt-color-text-muted);
      }
      .pickers,
      #summary-heading + wt-card {
        margin-bottom: var(--wt-space-4);
      }
      .summary {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-3) var(--wt-space-6);
        margin: 0 0 var(--wt-space-3);
      }
      .summary dt {
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
      }
      .summary dd {
        margin: 0;
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
        font-variant-numeric: tabular-nums;
      }
      .breakdowns {
        display: flex;
        flex-wrap: wrap;
        gap: 0 var(--wt-space-6);
        container-type: inline-size;
      }
      .breakdowns section {
        flex: 1 1 calc(var(--wt-tap-min) * 8);
        min-width: 0;
      }
      .breakdowns section.wide {
        flex-basis: 100%;
      }
      .breakdowns wt-data-table {
        margin-block-start: var(--wt-space-6);
      }
      .breakdowns h2[slot="toolbar-start"] {
        align-self: end;
        margin: 0 0 var(--wt-space-1);
      }
      .breakdowns wt-data-table::part(toolbar) {
        margin-block-end: var(--wt-space-1);
      }
      .breakdowns wt-data-table::part(column-count),
      .breakdowns wt-data-table::part(column-reduction),
      .breakdowns wt-data-table::part(column-cancelled) {
        text-wrap: wrap;
      }
      @container (max-width: 440px) {
        .breakdowns wt-data-table::part(column-count),
        .breakdowns wt-data-table::part(column-reduction),
        .breakdowns wt-data-table::part(column-cancelled) {
          padding-inline-start: var(--wt-space-1);
        }
      }
      @container (min-width: 800px) {
        .wide wt-data-table::part(column-count),
        .wide wt-data-table::part(column-reduction),
        .wide wt-data-table::part(column-cancelled) {
          inline-size: 14%;
        }
        .wide wt-data-table::part(column-requestedBy) {
          padding-inline-start: calc(
            var(--wt-table-cell-padding-inline, var(--wt-space-3)) + var(--wt-space-4)
          );
        }
        .wide wt-data-table::part(requested-by) {
          margin-inline-start: var(--wt-space-4);
        }
      }
      wt-combobox[name="reason"] {
        width: fit-content;
        max-width: 100%;
      }
      .entries-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-2);
        margin: var(--wt-space-6) 0 var(--wt-space-2);
      }
      .entries-head h2 {
        margin: 0;
      }
      wt-data-table + [data-first-read-failed] {
        margin-top: var(--wt-space-3);
      }
      .more {
        margin-top: var(--wt-space-3);
      }
      /* Cell markup lives in the table's shadow root, so only a part reaches it. */
      wt-data-table::part(amount) {
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }
      /* A table cell does not wrap, so a long note would widen the whole list. */
      wt-data-table::part(note) {
        display: block;
        min-width: calc(var(--wt-tap-min) * 4);
        max-width: calc(var(--wt-tap-min) * 8);
        white-space: normal;
      }
    `,
  ];

  @property({ attribute: false }) api!: AdjustmentsApi;
  readonly reportUrl = new UrlStateController(
    this,
    () => this.#restoreAddress(),
    adjustmentReportPath,
  );
  @property({ attribute: false }) entryAddress = new AdjustmentReportAddress(this.reportUrl);
  @state() private entryNotice?: StringKey;
  #connected = false;
  /** Empty until the first answer names the venue's current business day. */
  @state() private from?: string;
  @state() private to?: string;
  @state() private firstRead: FirstReadView = "quiet";
  #stopFirstRead?: () => void;
  @state() private report?: AdjustmentReport;
  @state() private loadError?: ReturnType<typeof readFailure>;
  @state() private entriesOf?: EntriesOf;
  /** The person's name as the report showed it when their list was opened: a later range may
   * hold no row for them. */
  @state() private entriesName = "";
  @state() private entries?: AdjustmentEntry[];
  @state() private entriesError?: ReturnType<typeof readFailure>;
  @state() private entriesNext: string | null = null;
  @state() private loadingMore = false;
  @state() private moreError?: ReturnType<typeof readFailure>;
  /** The reason the list is narrowed to, under the name it had when chosen: a later range may
   * hold no row for it. */
  @state() private reasonFilter?: { id: string; name: string };
  /** What the shown list asked for, so a further page asks for the same rows. */
  #listed?: Listed;
  /** Moved on whenever the list starts again from its first page, so a further page asked for
   * before then is dropped. */
  #pagesGeneration = 0;
  /** The server chooses the current business day until the viewer supplies a range. */
  #rangeChosen = false;
  @state() private customDates = false;
  readonly #reports = new QueryController(
    this,
    () => this.api.liveData,
    (error) => {
      this.loadError = readFailure(error, t("adjustment_report.load_error"), "");
    },
  );
  readonly #entryQueries = new QueryController(
    this,
    () => this.api.liveData,
    (error) => {
      this.entriesError = readFailure(error, t("adjustment_report.entries.error"), "");
    },
  );

  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#connected = true;
    this.#load();
  }

  override disconnectedCallback(): void {
    this.#connected = false;
    this.#stopFirstRead?.();
    super.disconnectedCallback();
  }

  #range(): ReportRange | undefined {
    const { from, to } = this;
    return this.#rangeChosen && from !== undefined && to !== undefined && from <= to
      ? { from, to }
      : undefined;
  }

  #restoreAddress(): void {
    if (!this.entryAddress.onReport) return;
    const id = this.entryAddress.entry;
    if (id === null) {
      this.#closeEntries();
      return;
    }
    const range = this.entryAddress.range;
    if (range === null) {
      this.entryNotice = "adjustment_report.link_dates_invalid";
      this.entryAddress.clear();
    }
    if (
      this.#rangeChosen !== Boolean(range) ||
      (range && (range.from !== this.from || range.to !== this.to))
    ) {
      this.#rangeChosen = this.customDates = Boolean(range);
      this.from = range?.from;
      this.to = range?.to;
      if (this.#connected) this.#load();
    } else if (this.report) this.#openAddressedEntries(this.report);
  }

  #openAddressedEntries(report: AdjustmentReport): void {
    const id = this.entryAddress.entry;
    if (id === null || (this.entriesOf !== undefined && entryKey(this.entriesOf) === id)) return;
    const row = personRows(report).find((person) => person.key === id);
    if (row === undefined && id !== "everyone") {
      this.entryNotice = "adjustment_report.link_person_missing";
      this.entryAddress.clear();
    } else {
      this.entryNotice = undefined;
      void this.#openEntries(row?.of ?? "everyone", row?.name);
    }
  }

  async #openEntryLink(of: EntriesOf, name?: string): Promise<void> {
    if (!this.entryAddress.onReport) return this.#openEntries(of, name);
    await this.entryAddress.open(entryKey(of), this.#range());
    if (this.isConnected) this.#restoreAddress();
  }

  async #dismissEntries(): Promise<void> {
    const id = this.entryAddress.entry;
    if (id === null) this.#closeEntries();
    else {
      await this.entryAddress.close(id);
      this.#restoreAddress();
    }
  }

  #backwards(): boolean {
    return this.from !== undefined && this.to !== undefined && this.from > this.to;
  }

  #load(): void {
    this.#stopFirstRead?.();
    this.firstRead = "quiet";
    this.report = undefined;
    this.loadError = undefined;
    if (!this.from || !this.to || this.#backwards()) this.entriesError = undefined;
    const range = this.#range();
    if (this.#rangeChosen && !range) {
      this.#firstPage();
      this.#reports.release("report");
      this.#entryQueries.release("entries");
      return;
    }
    void this.#watchReport(range);
    if (range && this.entriesOf !== undefined) this.#loadEntries(this.entriesOf);
  }

  #watchReport(range?: ReportRange) {
    const stop = (this.#stopFirstRead = watchFirstRead((stage) => (this.firstRead = stage)));
    return this.#reports
      .watch(
        "report",
        {
          key: JSON.stringify(["adjustments:report", range ?? "current"]),
          dependencies: QUERY_DEPENDENCIES.report.map((type) => ({ type })),
          refreshMs: 60_000,
          read: firstReadThenPassive(
            () => this.api,
            (api) => api.getReport(range),
          ),
        },
        (report) => this.#answered(report),
      )
      .catch(() => {
        // The query's error callback has already said why.
      })
      .finally(() => {
        stop();
        if (this.#stopFirstRead === stop) this.firstRead = "quiet";
      });
  }

  /** Until a day is chosen, the answer's days are the range, and a new business day moves it. */
  #answered(report: AdjustmentReport): void {
    this.report = report;
    this.loadError = undefined;
    if (
      !this.#rangeChosen &&
      (report.fromBusinessDay !== this.from || report.toBusinessDay !== this.to)
    ) {
      this.from = report.fromBusinessDay;
      this.to = report.toBusinessDay;
      if (this.entriesOf !== undefined) this.#loadEntries(this.entriesOf);
    }
    this.#openAddressedEntries(report);
  }

  #loadEntries(of: EntriesOf): void {
    this.#firstPage();
    this.entries = undefined;
    this.entriesError = undefined;
    const from = this.from!;
    const to = this.to!;
    const reasonId = this.reasonFilter?.id;
    const listed: Listed = { from, to, of, ...(reasonId === undefined ? {} : { reasonId }) };
    this.#listed = listed;
    void this.#watchEntries(listed);
  }

  #watchEntries(listed: Listed) {
    const { from, to, of, reasonId } = listed;
    return this.#entryQueries
      .watch(
        "entries",
        {
          key: JSON.stringify(["adjustments:entries", from, to, of, reasonId ?? null]),
          dependencies: QUERY_DEPENDENCIES.entries.map((type) => ({ type })),
          refreshMs: 60_000,
          quietWhileConnected: true,
          read: firstReadThenPassive(
            () => this.api,
            (api) => this.#readList(api, listed),
          ),
        },
        (read) => this.#listRead(read),
      )
      .catch(async () => {
        await this.updateComplete;
        if (this.shadowRoot?.activeElement?.id === "entries-heading")
          this.renderRoot.querySelector<HTMLElement>("[data-first-read-retry]")?.focus();
      });
  }

  /**
   * Adjustments are never changed or removed, so between two reads a new row almost always arrives
   * at the top; a server clock stepping back, two adjustments saved in the same millisecond, or a
   * change to the venue's day cutover or time zone can place one lower. A refresh reads from the
   * top until it meets a row already shown, at most a largest page of rows.
   */
  async #readList(api: AdjustmentsApi, listed: Listed): Promise<ListRead> {
    const generation = this.#pagesGeneration;
    const shown = new Set((this.entries ?? []).map((entry) => entry.id));
    const meets = (page: AdjustmentEntryPage) => page.entries.some((entry) => shown.has(entry.id));
    const first = await this.#ask(api, listed);
    const entries = [...first.entries];
    let next = first.next;
    let met = meets(first);
    while (
      !met &&
      shown.size > 0 &&
      next !== null &&
      entries.length < MAX_ENTRY_PAGE_SIZE &&
      generation === this.#pagesGeneration
    ) {
      const page = await this.#ask(api, listed, {
        after: next,
        limit: MAX_ENTRY_PAGE_SIZE - entries.length,
      });
      entries.push(...page.entries);
      next = page.next;
      met = meets(page);
    }
    return { entries, next, met };
  }

  /**
   * A read that met the list replaces it down to the last row both hold; the rows below, and the
   * cursor after them, stay, so a Show more on its way still continues the list. Rows read past
   * the last row both hold are dropped while a next page exists, because Show more's cursor brings
   * them back; when that row ends the list and there is no next page, the whole read and its cursor
   * are taken, since Show more can be loading only while a next page exists. Any other read starts
   * the list again.
   */
  #listRead({ entries, next, met }: ListRead): void {
    this.entriesError = undefined;
    if (!met) {
      this.#firstPage();
      this.entries = entries;
      this.entriesNext = next;
      return;
    }
    const shown = this.entries!;
    const read = new Set(entries.map((entry) => entry.id));
    let last = shown.length - 1;
    while (!read.has(shown[last]!.id)) last -= 1;
    if (last === shown.length - 1 && this.entriesNext === null) {
      this.entries = entries;
      this.entriesNext = next;
      return;
    }
    const upTo = entries.findIndex((entry) => entry.id === shown[last]!.id);
    this.entries = [...entries.slice(0, upTo + 1), ...shown.slice(last + 1)];
  }

  #ask(
    api: AdjustmentsApi,
    listed: Listed,
    page: { after?: string; limit?: number } = {},
  ): Promise<AdjustmentEntryPage> {
    const options = {
      ...page,
      ...(listed.reasonId === undefined ? {} : { reasonId: listed.reasonId }),
    };
    return Object.keys(options).length === 0
      ? api.listEntries(listed.from, listed.to, listed.of)
      : api.listEntries(listed.from, listed.to, listed.of, options);
  }

  /** Drops any further page still on its way, and what the list said about the last one. */
  #firstPage(): void {
    this.#pagesGeneration += 1;
    this.entriesNext = null;
    this.loadingMore = false;
    this.moreError = undefined;
  }

  /** The person's own request. Focus stays on Show more, or moves to the list's heading once there
   * is no more to show. */
  async #showMore(): Promise<void> {
    const listed = this.#listed!;
    const generation = this.#pagesGeneration;
    const button = this.renderRoot.querySelector<HTMLElement>('[data-test="show-more"]')!;
    const hadFocus = button.matches(":focus-within");
    this.loadingMore = true;
    try {
      const page = await this.#ask(this.api, listed, { after: this.entriesNext! });
      if (generation !== this.#pagesGeneration) return;
      this.moreError = undefined;
      this.entries = [...this.entries!, ...page.entries];
      this.entriesNext = page.next;
    } catch (error) {
      if (generation !== this.#pagesGeneration) return;
      this.moreError = readFailure(error, t("adjustment_report.entries.more_error"), "");
    }
    this.loadingMore = false;
    await this.updateComplete;
    if (!hadFocus) return;
    const target = this.entriesNext === null ? "entries-heading" : "show-more";
    this.renderRoot.querySelector<HTMLElement>(`[data-test="${target}"]`)!.focus();
  }

  #chooseDates(key: string): void {
    this.customDates = key === "custom";
    if (this.customDates) return;
    this.entryNotice = undefined;
    this.#rangeChosen = false;
    this.from = undefined;
    this.to = undefined;
    this.#entryQueries.release("entries");
    this.#firstPage();
    this.entryAddress.replaceRange(undefined);
    this.#load();
  }

  #onDateChange(event: CustomEvent<{ field: "from" | "to"; value: string }>): void {
    event.stopPropagation();
    const { field, value } = event.detail;
    // A date box reads "" while it is cleared or not yet a whole day, which names no day.
    if (value === "") return;
    this.entryNotice = undefined;
    this.#rangeChosen = true;
    this[field] = value;
    const range = this.#range();
    if (range) this.entryAddress.replaceRange(range);
    this.#load();
  }

  async #openEntries(of: EntriesOf, name = ""): Promise<void> {
    this.entriesName = name;
    if (this.entriesOf === undefined || entryKey(this.entriesOf) !== entryKey(of)) {
      this.entriesOf = of;
      this.#loadEntries(of);
    }
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>('[data-test="entries-heading"]')?.focus();
  }

  #closeEntries(): void {
    const of = this.entriesOf;
    this.#entryQueries.release("entries");
    this.#firstPage();
    this.entriesOf = undefined;
    this.entries = undefined;
    this.entriesError = undefined;
    this.reasonFilter = undefined;
    if (of !== undefined && this.entryAddress.onReport) focusEntryOpener(this.renderRoot, of);
  }

  /** Every reason the range counted, by name, and the chosen one even when the range lost it. */
  #reasonOptions(report: AdjustmentReport): ComboboxOption[] {
    const reasons = report.overall.byReason.flatMap((reason) =>
      reason.reasonId === null ? [] : [{ id: reason.reasonId, name: reason.reasonName! }],
    );
    const chosen = this.reasonFilter;
    if (chosen !== undefined && !reasons.some((reason) => reason.id === chosen.id)) {
      reasons.push(chosen);
    }
    reasons.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    return [
      { value: ALL_REASONS, fixed: true, label: t("adjustment_report.entries.all_reasons") },
      ...reasons.map((reason) => ({ value: reason.id, label: reason.name })),
    ];
  }

  #onReasonChange(event: CustomEvent<{ value: string }>, report: AdjustmentReport): void {
    event.stopPropagation();
    const value = event.detail.value;
    this.reasonFilter =
      value === ALL_REASONS
        ? undefined
        : {
            id: value,
            name: this.#reasonOptions(report).find((option) => option.value === value)!.label,
          };
    this.#loadEntries(this.entriesOf!);
  }

  #personColumns(): DataTableColumn<PersonRow>[] {
    const amount = (value: string) => html`<span part="amount">${money(value)}</span>`;
    const stage = (key: AdjustmentStageGroup): DataTableColumn<PersonRow> => ({
      key,
      label: stageName(key),
      numeric: true,
      choosable: "shown",
      sortValue: (row) => row.totals.byStage[key].count,
      cell: (row) => html`<span part="amount">${tallyCell(row.totals.byStage[key])}</span>`,
    });
    return [
      {
        key: "name",
        label: t("adjustment_report.column.name"),
        sortValue: (row) => row.name,
        cell: (row) => row.name,
      },
      {
        key: "count",
        label: t("adjustment_report.column.count"),
        numeric: true,
        choosable: "shown",
        sortValue: (row) => row.totals.count,
        cell: (row) => count(row.totals.count),
      },
      {
        key: "reduction",
        label: t("adjustment_report.column.reduction"),
        numeric: true,
        choosable: "shown",
        sortValue: (row) => Number(row.totals.reduction),
        cell: (row) => amount(row.totals.reduction),
      },
      {
        key: "sales",
        label: t("adjustment_report.column.sales"),
        numeric: true,
        choosable: "shown",
        sortValue: (row) => (row.sales === null ? null : Number(row.sales)),
        cell: (row) => (row.sales === null ? NONE : amount(row.sales)),
      },
      {
        key: "rate",
        label: t("adjustment_report.column.rate"),
        numeric: true,
        choosable: "shown",
        sortValue: (row) => (row.ratePercent === null ? null : Number(row.ratePercent)),
        cell: (row) => html`<span part="amount">${rate(row.ratePercent)}</span>`,
      },
      {
        key: "cancelled",
        label: t("adjustment_report.column.cancelled"),
        numeric: true,
        choosable: "shown",
        sortValue: (row) => Number(row.totals.cancelledNominalValue),
        cell: (row) => amount(row.totals.cancelledNominalValue),
      },
      ...STAGES.map(stage),
      {
        key: "approvedBy",
        label: t("adjustment_report.column.approved_by"),
        choosable: "shown",
        cell: (row) => peopleCell(row.approvers),
      },
      {
        key: "approvalsGiven",
        label: t("adjustment_report.column.approvals_given"),
        numeric: true,
        choosable: "hidden",
        sortValue: (row) => row.approvalsGiven,
        cell: (row) => (row.approvalsGiven === null ? NONE : count(row.approvalsGiven)),
      },
      rowLinkColumn(t("adjustment_report.view_entries")),
    ];
  }

  #entryColumns(): DataTableColumn<AdjustmentEntry>[] {
    const amount = (value: string) => html`<span part="amount">${money(value)}</span>`;
    const locale = currentLocale();
    return [
      {
        key: "time",
        label: t("adjustment_report.entries.time"),
        sortValue: (entry) => entry.createdAt,
        cell: (entry) =>
          html`<span part="amount">${formatRecentMinute(entry.createdAt, locale)}</span>`,
      },
      {
        key: "action",
        label: t("adjustment_report.column.action"),
        choosable: "shown",
        sortValue: (entry) => entryWords(entry, locale),
        cell: (entry) => entryWords(entry, locale),
      },
      {
        key: "stage",
        label: t("adjustment_report.entries.when"),
        choosable: "shown",
        cell: (entry) => stageName(entry.stageGroup),
      },
      {
        key: "preparation",
        label: t("adjustment_report.entries.preparation"),
        choosable: "shown",
        sortValue: (entry) =>
          entry.preparationStarted === null ? null : Number(entry.preparationStarted),
        cell: (entry) =>
          entry.preparationStarted === null
            ? NONE
            : t(
                entry.preparationStarted
                  ? "adjustment_report.entries.yes"
                  : "adjustment_report.entries.no",
              ),
      },
      {
        key: "reason",
        label: t("adjustment_report.column.reason"),
        choosable: "shown",
        sortValue: (entry) => reasonLabel(entry.reasonName),
        cell: (entry) => reasonLabel(entry.reasonName),
      },
      {
        key: "note",
        label: t("adjustment_report.entries.note"),
        choosable: "shown",
        cell: (entry) =>
          entry.note === null ? NONE : html`<span part="note">${entry.note}</span>`,
      },
      {
        key: "item",
        label: t("adjustment_report.entries.item"),
        choosable: "shown",
        cell: (entry) => entry.lineName ?? stageName("billDiscount"),
      },
      {
        key: "quantity",
        label: t("adjustment_report.entries.quantity"),
        numeric: true,
        choosable: "shown",
        cell: (entry) =>
          entry.quantity === null
            ? NONE
            : formatDecimalInput(String(Number(entry.quantity)), locale),
      },
      {
        key: "reduction",
        label: t("adjustment_report.column.reduction"),
        numeric: true,
        choosable: "shown",
        sortValue: (entry) => Number(entry.reduction),
        cell: (entry) => amount(entry.reduction),
      },
      {
        key: "listValue",
        label: t("adjustment_report.entries.list_value"),
        numeric: true,
        choosable: "shown",
        sortValue: (entry) => Number(entry.nominalValue),
        cell: (entry) => amount(entry.nominalValue),
      },
      {
        key: "refunded",
        label: t("adjustment_report.entries.refunded"),
        numeric: true,
        choosable: "shown",
        sortValue: (entry) =>
          entry.refunded.length === 0
            ? null
            : Number(
                entry.refunded.reduce(
                  (sum, each) => addDecimal(sum, decimal(each.amount)),
                  decimal("0"),
                ),
              ),
        cell: (entry) =>
          entry.refunded.length === 0
            ? NONE
            : entry.refunded.map(
                (each) =>
                  html`<div part="amount">
                    ${tf(
                      each.state === "completed"
                        ? "adjustment_report.entries.refunded_amount"
                        : "adjustment_report.entries.refund_pending",
                      { amount: money(each.amount) },
                    )}
                  </div>`,
              ),
      },
      {
        key: "requestedBy",
        label: t("adjustment_report.entries.requested_by"),
        choosable: "shown",
        cell: (entry) =>
          entry.byGuest ? t("adjustment_report.entries.guest") : personName(entry.requestedBy),
      },
      {
        key: "approvedBy",
        label: t("adjustment_report.column.approved_by"),
        choosable: "shown",
        cell: (entry) => (entry.approvedBy === null ? NONE : personName(entry.approvedBy)),
      },
      {
        key: "creditedTo",
        label: t("adjustment_report.entries.credited_to"),
        choosable: "hidden",
        cell: (entry) => (entry.creditedTo === null ? NONE : personName(entry.creditedTo)),
      },
      {
        key: "order",
        label: t("adjustment_report.entries.order"),
        numeric: true,
        choosable: "shown",
        sortValue: (entry) => entry.orderNumber,
        cell: (entry) => String(entry.orderNumber),
      },
    ];
  }

  #breakdown<Row extends BreakdownRow>(
    test: string,
    heading: string,
    first: string,
    lines: Row[],
    totals: AdjustmentTally,
    extraColumns: DataTableColumn<Row>[] = [],
  ): TemplateResult {
    const id = `${test}-heading`;
    const columns: DataTableColumn<Row>[] = [
      {
        key: "label",
        label: first,
        rowHeader: true,
        sortValue: (row) => row.label,
        cell: (row) => row.label,
      },
      {
        key: "count",
        label: t("adjustment_report.column.count"),
        numeric: true,
        choosable: "shown",
        sortValue: (row) => row.tally.count,
        cell: (row) => count(row.tally.count),
      },
      {
        key: "reduction",
        label: t("adjustment_report.column.reduction"),
        numeric: true,
        choosable: "shown",
        sortValue: (row) => Number(row.tally.reduction),
        cell: (row) => money(row.tally.reduction),
      },
      {
        key: "cancelled",
        label: t("adjustment_report.column.cancelled"),
        numeric: true,
        choosable: "shown",
        sortValue: (row) => Number(row.tally.cancelledNominalValue),
        cell: (row) => money(row.tally.cancelledNominalValue),
      },
      ...extraColumns,
    ];
    return html`<section class=${extraColumns.length > 0 ? "wide" : ""}>
      <wt-data-table
        data-test=${test}
        aria-label=${heading}
        viewKey=${`waitron.adjustments.report.${test}`}
        report
        wrap-to-fit
        customiseColumnsLabel=${t("adjustments.customise_columns")}
        customiseLabel=${t("adjustments.customise")}
        restoreColumnsLabel=${t("adjustments.restore_columns")}
        doneLabel=${t("adjustments.done")}
        moveColumnLabel=${t("adjustments.move_column")}
        showColumnLabel=${t("adjustments.show_column")}
        hideColumnLabel=${t("adjustments.hide_column")}
        alwaysShownColumnLabel=${t("adjustments.column_always_shown")}
        lastShownColumnLabel=${t("adjustments.column_last_shown")}
        columnPositionLabel=${t("adjustments.column_position")}
        .rows=${lines}
        .columns=${columns}
        .rowKey=${(row: Row) => row.key}
        .totalsRows=${[
          {
            label: t("adjustment_report.total"),
            cells: {
              count: count(totals.count),
              reduction: money(totals.reduction),
              cancelled: money(totals.cancelledNominalValue),
            },
          },
        ]}
      >
        <h2 slot="toolbar-start" id=${id} data-test=${id}>${heading}</h2>
      </wt-data-table>
    </section>`;
  }

  #summary(report: AdjustmentReport): TemplateResult {
    const { overall } = report;
    const figure = (name: string, label: string, value: string) =>
      html`<div data-figure=${name}>
        <dt>${label}</dt>
        <dd>${value}</dd>
      </div>`;
    return html`<section>
      <h2 id="summary-heading">${t("adjustment_report.summary")}</h2>
      ${
        overall.count === 0
          ? html`<wt-card data-test="none"
              >${emptyReadMessage(t("adjustment_report.none"))}</wt-card
            >`
          : nothing
      }
      <dl class="summary" data-test="summary">
        ${figure("count", t("adjustment_report.figure.count"), count(overall.count))}
        ${figure("reduction", t("adjustment_report.figure.reduction"), money(overall.reduction))}
        ${figure("cancelled", t("adjustment_report.figure.cancelled"), money(overall.cancelledNominalValue))}
        ${figure("sales", t("adjustment_report.figure.sales"), money(overall.sales))}
        ${figure("rate", t("adjustment_report.figure.rate"), rate(overall.ratePercent))}
      </dl>
      <wt-button
        variant="secondary"
        data-test="show-all"
        @click=${() => void this.#openEntryLink("everyone")}
        >${t("adjustment_report.show_all")}</wt-button
      >
    </section>`;
  }

  #people(report: AdjustmentReport): TemplateResult {
    return html`<section>
      <h2 id="people-heading">${t("adjustment_report.people")}</h2>
      <p class="hint">${t("adjustment_report.people_hint")}</p>
      <wt-data-table
        data-test="people"
        aria-label=${t("adjustment_report.people")}
        viewKey="waitron.adjustments.report.people"
        customiseColumnsLabel=${t("adjustments.customise_columns")}
        customiseLabel=${t("adjustments.customise")}
        restoreColumnsLabel=${t("adjustments.restore_columns")}
        doneLabel=${t("adjustments.done")}
        moveColumnLabel=${t("adjustments.move_column")}
        showColumnLabel=${t("adjustments.show_column")}
        hideColumnLabel=${t("adjustments.hide_column")}
        alwaysShownColumnLabel=${t("adjustments.column_always_shown")}
        lastShownColumnLabel=${t("adjustments.column_last_shown")}
        columnPositionLabel=${t("adjustments.column_position")}
        .rows=${personRows(report)}
        .columns=${this.#personColumns()}
        .rowKey=${(row: PersonRow) => row.key}
        .rowHref=${(row: PersonRow) => entryHref(row.of, this.#range())}
        .rowClick=${(row: PersonRow) => void this.#openEntryLink(row.of, row.name)}
        .rowClickLabel=${(row: PersonRow) =>
          row.of === "guests"
            ? t("adjustment_report.open_guests")
            : tf("adjustment_report.open_person", { name: row.name })}
        .noMatchesMessage=${tableNoMatches()}
      ></wt-data-table>
    </section>`;
  }

  #breakdownOf(report: AdjustmentReport): {
    totals: AdjustmentTotals;
    heading: (by: "action" | "stage" | "reason") => string;
  } {
    const of = this.entriesOf;
    if (of === undefined || of === "everyone")
      return { totals: report.overall, heading: (by) => t(`adjustment_report.by_${by}`) };
    if (of === "guests")
      return { totals: report.guests, heading: (by) => t(`adjustment_report.guests_by_${by}`) };
    const name = this.entriesName;
    return {
      totals: report.people.find((person) => person.personId === of.personId) ?? NO_TOTALS,
      heading: (by) => tf(`adjustment_report.person_by_${by}`, { name }),
    };
  }

  #breakdowns(report: AdjustmentReport): TemplateResult {
    const { totals, heading } = this.#breakdownOf(report);
    return html`<div class="breakdowns">
      ${this.#breakdown(
        "by-action",
        heading("action"),
        t("adjustment_report.column.action"),
        KINDS.map(({ kind, actions }) => ({
          key: kind,
          label: kindTotalName(kind),
          tally: sumTallies(actions.map((action) => totals.byAction[action])),
        })),
        totals,
      )}
      ${this.#breakdown(
        "by-stage",
        heading("stage"),
        t("adjustment_report.column.stage"),
        STAGES.map((stage) => ({
          key: stage,
          label: stageName(stage),
          tally: totals.byStage[stage],
        })),
        totals,
      )}
      ${
        totals.byReason.length === 0
          ? html`<section class="wide">
              <h2 id="by-reason-heading" data-test="by-reason-heading">${heading("reason")}</h2>
              <wt-card data-test="no-reasons">
                ${emptyReadMessage(t("adjustment_report.no_reasons"))}
              </wt-card>
            </section>`
          : this.#breakdown(
              "by-reason",
              heading("reason"),
              t("adjustment_report.column.reason"),
              totals.byReason.map((reason) => ({
                key: reason.reasonId ?? "no-reason",
                label: reasonLabel(reason.reasonName),
                tally: reason,
              })),
              totals,
              [
                {
                  key: "requestedBy",
                  label: t("adjustment_report.entries.requested_by"),
                  choosable: "shown",
                  cell: ({ tally }) =>
                    html`<div part="requested-by">
                      ${peopleCell(tally.requesters, tally.guestRequests)}
                    </div>`,
                },
                {
                  key: "approvedBy",
                  label: t("adjustment_report.column.approved_by"),
                  choosable: "shown",
                  cell: ({ tally }) => peopleCell(tally.approvers),
                },
              ],
            )
      }
    </div>`;
  }

  #entriesSection(report: AdjustmentReport, notice: unknown): TemplateResult | typeof nothing {
    const of = this.entriesOf;
    if (of === undefined) return nothing;
    const heading =
      of === "everyone"
        ? t("adjustment_report.entries.everyone")
        : of === "guests"
          ? t("adjustment_report.entries.guests")
          : tf("adjustment_report.entries.person", { name: this.entriesName });
    return html`<section>
      <div class="entries-head">
        <h2 id="entries-heading" tabindex="-1" data-test="entries-heading">${heading}</h2>
        <wt-button
          variant="secondary"
          size="sm"
          data-test="close-entries"
          @click=${() => void this.#dismissEntries()}
          >${t("adjustment_report.entries.close")}</wt-button
        >
      </div>
      <wt-combobox
        name="reason"
        stable-width
        label=${t("adjustment_report.column.reason")}
        search="auto"
        searchPlaceholder=${t("adjustments.search")}
        noResultsLabel=${t("adjustments.no_results")}
        .options=${this.#reasonOptions(report)}
        .value=${this.reasonFilter?.id ?? ALL_REASONS}
        @wt-change=${(event: CustomEvent<{ value: string }>) => this.#onReasonChange(event, report)}
      ></wt-combobox>
      ${
        this.entriesError && !this.entries
          ? nothing
          : html`<wt-data-table
              data-test="entries"
              aria-label=${heading}
              viewKey="waitron.adjustments.report.entries"
              customiseColumnsLabel=${t("adjustments.customise_columns")}
              customiseLabel=${t("adjustments.customise")}
              restoreColumnsLabel=${t("adjustments.restore_columns")}
              doneLabel=${t("adjustments.done")}
              moveColumnLabel=${t("adjustments.move_column")}
              showColumnLabel=${t("adjustments.show_column")}
              hideColumnLabel=${t("adjustments.hide_column")}
              alwaysShownColumnLabel=${t("adjustments.column_always_shown")}
              lastShownColumnLabel=${t("adjustments.column_last_shown")}
              columnPositionLabel=${t("adjustments.column_position")}
              .rows=${this.entries ?? []}
              .columns=${this.#entryColumns()}
              .rowKey=${(entry: AdjustmentEntry) => entry.id}
              .loading=${this.entries === undefined}
              .loadingMessage=${t("adjustment_report.loading")}
              .emptyMessage=${this.reasonFilter === undefined ? t("adjustment_report.none") : tableNoMatches()}
              .noMatchesMessage=${tableNoMatches()}
            ></wt-data-table>`
      }
      ${notice}
      ${
        this.entriesNext === null
          ? nothing
          : html`<wt-button
              class="more"
              variant="secondary"
              data-test="show-more"
              ?loading=${this.loadingMore}
              @click=${() => void this.#showMore()}
              >${t("adjustment_report.entries.show_more")}</wt-button
            >`
      }
    </section>`;
  }

  override render(): TemplateResult {
    const pagingOnly = this.moreError && !this.loadError && !this.entriesError;
    const failure = panelReadFailure(this.loadError, this.entriesError, this.moreError);
    const notice = failure
      ? firstReadNotice(
          failure.unreachable ? "unreachable" : { failed: failure.message },
          readStateCopy(currentLocale()),
          () =>
            Promise.all([
              this.loadError && this.#watchReport(this.#range()),
              this.entriesError && this.#watchEntries(this.#listed!),
              this.moreError && !this.loadingMore && this.#showMore(),
            ]),
          true,
        )
      : nothing;
    const backwards = this.#backwards();
    const report = this.report;
    const picker = (field: "from" | "to") => ({
      name: field,
      label: t(`adjustment_report.${field}`),
      value: this[field] ?? "",
      required: true,
      error: field === "to" && backwards ? t("adjustment_report.range_backwards") : "",
    });
    return html`<h1 data-test="heading">${t("adjustment_report.title")}</h1>
      <p class="intro" data-test="intro">${t("adjustment_report.intro")}</p>
      <wt-date-range-filter
        class="pickers"
        heading=${t("adjustment_report.business_days")}
        locale=${currentLocale()}
        chosen=${this.customDates ? "custom" : "business-day"}
        .choices=${[
          { key: "business-day", label: t("adjustment_report.this_business_day") },
          { key: "custom", label: t("adjustment_report.custom_dates") },
        ]}
        .from=${picker("from")}
        .to=${picker("to")}
        @wt-date-preset=${(event: CustomEvent<{ key: string }>) => this.#chooseDates(event.detail.key)}
        @wt-date-edit=${this.#onDateChange}
        >${!this.customDates && this.from ? html`<span class="intro">${formatAbsoluteDate(this.from, currentLocale())}</span>` : nothing}</wt-date-range-filter
      >
      ${this.entryNotice ? html`<wt-notice duration="0" data-test="entry-address-notice">${t(this.entryNotice)}</wt-notice>` : nothing}
      ${pagingOnly ? nothing : notice}
      ${
        report
          ? html`${this.#summary(report)}${this.#people(report)}${this.#entriesSection(report, pagingOnly ? notice : nothing)}${this.#breakdowns(report)}`
          : this.firstRead === "quiet" || this.loadError
            ? nothing
            : html`<div class="first-content-read" data-test="loading">
                ${listReadShapes()}
                ${firstReadNotice(this.firstRead, readStateCopy(currentLocale()))}
              </div>`
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-adjustment-report-screen": AdjustmentReportScreen;
  }
}
