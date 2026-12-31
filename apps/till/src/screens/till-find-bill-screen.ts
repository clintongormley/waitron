import {
  placeChips,
  staffChip,
  type BillPlace,
  billFilters,
  billQuery,
  type BillFilter,
} from "./find-bill-filters.js";
import { repeat } from "lit/directives/repeat.js";
import { liveRefresh } from "../state/live-gate.js";
import { TILL_LIVE_TYPES } from "../api/live-connection.js";
import type { BillListSnapshot } from "./find-bill-open.js";
import {
  localRefusals,
  localRefusalStyles,
  RefusalFoot,
  refusalBox,
} from "../widgets/refusal-box.js";
import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { formMessageStyles, baseStyles, TickingClock, visuallyHiddenStyles } from "@waitron/ui";
import { formatDecimalNumber } from "@waitron/shared";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import { choiceChipStyles } from "@waitron/ui/src/components/choice-chip.js";
import type { RefundSubmission } from "../state/bill-payment.js";
import { giveBackStyles } from "../widgets/give-back-styles.js";
import { type RefundEnding } from "../widgets/give-back-result.js";
import { historyStyles } from "../widgets/bill-pay-dialog-styles.js";
import type { DeviceEquipment } from "../api/device-session-api.js";
import { withoutDrawer } from "../widgets/refund-payout.js";
import { tipActionStyles, tipSheet, TipRefund } from "./find-tip-sheet.js";
import { stillUnanswered } from "./refund-outcome.js";
import { billMoneyNoticeStyles } from "./bill-money-notice.js";
import type { BillBalance } from "../api/payments-api.js";
import type { TillApi } from "../api/client.js";
import { billHeading, resultRow, bookingTarget } from "./find-bill-booking-choice.js";
import type {
  BillRow,
  FoundRow,
  FindBillDates,
  FindBillOptions,
  TransactionRow,
  TransactionsPage,
  UpcomingBooking,
} from "../api/find-bill-types.js";
import { countText, currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { failedTillRead, type FailedReadView } from "../state/first-read.js";
import { firstReadNoticeStyles, firstReadNotice } from "../widgets/first-read-notice.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { billRefundCompactStyles } from "../widgets/bill-refund-compact.js";
import { DialogKeysFit } from "../widgets/compact-keys.js";
import { typedAmountEntryStyles } from "../widgets/till-amount-entry.js";
import {
  bookingGroups,
  findBillRowStyles,
  showsAnotherDay,
  upcomingBookingRow,
} from "./find-bill-row.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-date-range-filter.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-input.js";
import { floorTitleStyles } from "../widgets/floor-bar-styles.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import "../widgets/found-booking-dialog.js";

const presets = [
  "today",
  "yesterday",
  "business-day",
  "last-7-days",
  "this-month",
  "custom",
  "any",
] as const;

const label = (key: string) => t(`find_page.${key}` as StringKey);
function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

@customElement("till-find-bill-screen")
export class TillFindBillScreen extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
  }
  readonly #app = new RefusalFoot(this, "wt-full-screen-panel", { inStack: true });
  @state() cardDecline = "";
  static override styles = [
    typedAmountEntryStyles,
    localRefusalStyles,
    formMessageStyles,
    baseStyles,
    actionChoiceStyles,
    choiceChipStyles,
    findBillRowStyles,
    billMoneyNoticeStyles,
    firstReadNoticeStyles,
    FirstListRead.styles,
    css`
      .bill-kinds {
        display: flex;
        gap: var(--wt-space-2);
      }
      :host {
        position: relative;
        display: block;
        block-size: 100%;
        min-width: 0;
        color: var(--wt-color-text);
      }
      wt-top-bar:not([back-label])::part(bar) {
        ${floorTitleStyles}
        gap: 0;
      }
      wt-top-bar:not([back-label])::part(heading) {
        text-align: start;
        min-inline-size: 0;
      }
      [data-local-refusals] {
        position: absolute;
        bottom: var(--wt-space-2);
      }
      .band {
        --wt-filter-inset: var(--wt-space-3);
        display: grid;
        gap: var(--wt-space-2);
        padding: var(--wt-space-2) var(--wt-space-3);
        background: var(--wt-color-surface);
        border-block-end: var(--wt-field-line-width) solid var(--wt-color-border);
      }
      .search {
        --wt-search-hint-font-size: var(--wt-font-size-md);
      }
      [data-result-count] {
        display: flex;
        align-items: center;
        min-height: var(--wt-tap-min);
        padding-inline: calc(var(--wt-space-3) + var(--wt-space-1) / 2);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
      }
      .order {
        margin: 0;
        padding: var(--wt-space-3) var(--wt-space-4) calc(var(--wt-space-1) + var(--wt-space-1) / 2);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
      }
      [data-test="options-loading"],
      [data-list-loading],
      .read-error {
        margin: var(--wt-space-3) var(--wt-space-4);
      }
      .retained-transactions > .read-error {
        position: sticky;
        inset-block-start: 0;
        z-index: 1;
        margin: 0;
      }
      .retained-transactions .first-read-notice {
        inset: 0 0 auto;
      }
      .retained-transactions:has(> [data-list-error]) > [data-transactions] {
        opacity: var(--wt-opacity-disabled);
      }
      [data-tip] {
        ${giveBackStyles}
        .form-message {
          margin: var(--wt-space-4) 0 0;
        }
      }
      [data-tip] .bill-order-totals {
        border-block-start: none;
        margin-block-start: 0;
        padding-block-start: 0;
      }
      ${tipActionStyles}
      [data-refund-total] {
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
      }
      [data-tip] [data-left-room] {
        font-size: var(--wt-font-size-md);
        text-wrap: balance;
        text-align: center;
        color: var(--wt-color-text-muted);
        margin: 0 0 var(--wt-space-2);
      }
      ${historyStyles}
      .more {
        padding: var(--wt-space-3) var(--wt-space-4) var(--wt-space-4);
      }
      .visually-hidden {
        ${visuallyHiddenStyles}
      }
      wt-full-screen-panel > :last-child {
        margin-block-end: env(safe-area-inset-bottom);
      }
    `,
    billRefundCompactStyles,
  ];
  @property({ attribute: false }) capabilities: string[] = [];
  @property({ attribute: false }) equipment: DeviceEquipment | null = null;
  @property({ attribute: false }) bookingRefusal?: { said: string; close: () => void };
  @property() bookingSubtitle = "";
  @property({ attribute: false }) bookingSourceOrderId?: string;
  @property({ attribute: false }) chooseBookingBill?: (bill: BillRow | TransactionRow) => void;
  @property({ attribute: false }) snapshot?: BillListSnapshot;
  readonly #clock = new TickingClock(this, 5000, undefined, {
    startOnConnect: false,
    onTick: () => this.#watch?.tick(),
  });
  #watch?: { stop(): void; tick(): void };
  #watchList() {
    this.#watch?.stop();
    if (!this.isConnected || !this.active) return;
    const live = this.snapshot?.live;
    let changed = false;
    const watch = liveRefresh(live, {
      types: [...TILL_LIVE_TYPES.floor!, ...TILL_LIVE_TYPES.counter!],
      run: () => {
        changed = true;
      },
    });
    const tick = () => {
      if (
        (!changed && live?.up) ||
        (this.booking === undefined &&
          !this.#openOnly &&
          this.kind !== "bills" &&
          this.kind !== "pending" &&
          (this.#shownPreset === "any" ||
            (this.kind !== "any" &&
              billQuery(this.kind).type !== "payments" &&
              this.kind !== "refund"))) ||
        this.busy ||
        this.listLoading ||
        this.#refresh ||
        !this.options ||
        this.listError
      )
        return;
      changed = false;
      this.snapshot?.refresh?.();
      void this.#reread(true, () => {
        changed = true;
      });
    };
    this.#clock.start();
    this.#watch = {
      tick,
      stop: () => {
        this.#clock.stop();
        watch.stop();
      },
    };
  }
  @property({ attribute: false }) permissions: string[] = [];
  @property({ attribute: false }) api!: TillApi;
  @property({ type: Boolean }) active = false;
  @property({ type: Boolean }) busy = false;
  @state() private options?: FindBillOptions;
  @state() private optionsError?: FailedReadView;
  @state() private dates: FindBillDates = { preset: "unchosen" };
  @state() private answeredAnyDate = false;
  @state() private dateFrom = "";
  @state() private dateTo = "";
  @state() private search = "";
  @state() private place: BillPlace = {};
  @state() private zones: NonNullable<TransactionsPage["zones"]> = [];
  @state() private staffId?: string;
  @state() private chosenKind?: BillFilter;
  get kind(): BillFilter {
    return (
      this.chosenKind ?? (this.#searching || this.dates.preset !== "unchosen" ? "any" : "open")
    );
  }
  get #openOnly(): boolean {
    return billQuery(this.kind).type === "open";
  }
  #history?: FindBillOptions;
  @state() private rows: FoundRow[] = [];
  @state() private upcoming: UpcomingBooking[] = [];
  #pickedBill?: string;
  @state() private booking?: string;
  @state() private found: number | null = null;
  @state() private more = false;
  @state() private uncounted = false;
  @state() private listLoading: "list" | "more" | null = null;
  /** `through` is the last page the failed read was to show. */
  @state() private listError: {
    page: "list" | "more";
    view: FailedReadView;
    through: number;
  } | null = null;
  #page = 0;
  /** The last page a refresh under way reads; Show more pressed meanwhile adds one. */
  #refresh: { through: number } | null = null;
  #opened?: string;
  @state() private tip?: {
    row: TransactionRow;
    timeZone: string;
    balance?: BillBalance;
    refund?: TipRefund;
    ending?: RefundEnding;
    refusal?: string;
    error?: FailedReadView;
  };
  readonly #tipKeys = new DialogKeysFit(this, () => null, "[data-tip]:has(till-numeric-pad)");
  #retryTip: { submission: RefundSubmission | null } = { submission: null };
  readonly #optionsLoading = new FirstListRead(
    this,
    () => this.active && !this.options && !this.optionsError,
    { locale: currentLocale },
  );
  readonly #resultsLoading = new FirstListRead(
    this,
    () => this.active && this.listLoading === "list",
    { locale: currentLocale },
  );
  readonly #tipLoading = new FirstListRead(
    this,
    () =>
      !!this.tip && !this.tip.balance && !this.tip.error && !this.tip.ending && !this.tip.refusal,
    { locale: currentLocale },
  );
  #tipRead?: AbortController;
  #closeWindows() {
    this.booking = undefined;
    this.#tipRead?.abort();
    this.tip = undefined;
  }

  async #openTip(row: TransactionRow, timeZone: string, refusal?: string, ending?: RefundEnding) {
    this.#closeWindows();
    const { signal } = (this.#tipRead = new AbortController());
    this.tip = { row, timeZone };
    try {
      const balance = await this.api.getBillBalance(row.workingOrderId!, { signal });
      if (signal.aborted) return;
      this.#retryTip.submission = stillUnanswered(this.#retryTip.submission, balance);
      const refund = new TipRefund(
        this,
        this.api,
        this.permissions,
        this.#retryTip,
        row.workingOrderId!,
        signal,
        async (refusal, ending, answer) => {
          if (signal.aborted) return;
          if (answer && this.tip) this.tip = { ...this.tip, balance: answer };
          await this.#reread();
          if (signal.aborted) return;
          const updated = this.rows.find((r) => r.transactionId === row.transactionId);
          if (!ending && this.listError) {
            const { view } = this.listError;
            this.tip?.refund?.readFailed(
              t(view === "box-unreachable" ? "deferred_close.unanswered" : view.failed),
            );
            return;
          }
          if (answer && (ending || updated || row.type === "overpaid")) {
            if (updated && "type" in updated && this.tip) this.tip = { ...this.tip, row: updated };
            return;
          }
          if (!updated) {
            if (ending || refusal) this.tip = { row, timeZone, ending, refusal };
            else this.#closeWindows();
            return;
          }
          if ("type" in updated) await this.#openTip(updated, timeZone, refusal, ending);
        },
        refusal,
        ending,
      );
      this.tip = { row, timeZone, balance, refund };
    } catch (error) {
      if (!signal.aborted)
        this.tip = {
          row,
          timeZone,
          ending,
          refusal,
          error: failedTillRead(error, "bill_pay.balance_unavailable"),
        };
    }
  }
  #controller?: AbortController;
  #optionsController?: AbortController;
  #generation = 0;
  #timer?: ReturnType<typeof setTimeout>;
  #optionsGeneration = 0;

  protected override updated(changed: PropertyValues): void {
    if (
      changed.has("active") ||
      changed.has("api") ||
      ((changed.get("snapshot") as BillListSnapshot | undefined)?.live !== this.snapshot?.live &&
        changed.has("snapshot"))
    )
      this.#watchList();
    if (changed.has("active") || changed.has("api")) {
      this.#closeWindows();
      this.#cancel();
      this.#optionsController?.abort();
      this.#optionsGeneration++;
      if (changed.has("api") && changed.get("api") !== undefined) {
        this.options = undefined;
        this.#history = undefined;
        this.#opened = undefined;
        this.#clearRows();
        this.#page = 0;
        this.more = false;
        this.listError = null;
        this.optionsError = undefined;
      }
      if (this.active && this.api) {
        if (this.options) void this.#reread();
        else void this.#loadOptions();
      }
    }
  }
  override disconnectedCallback(): void {
    this.#closeWindows();
    this.#cancel();
    this.#optionsController?.abort();
    this.#optionsGeneration++;
    this.#watch?.stop();
    super.disconnectedCallback();
  }
  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated && this.active) {
      this.#watchList();
      if (this.options) void this.#reread();
      else void this.#loadOptions();
    }
  }
  startAgain(): void {
    this.search = this.dateFrom = this.dateTo = "";
    this.place = {};
    this.staffId = this.chosenKind = undefined;
    this.dates = { preset: "unchosen" };
    this.answeredAnyDate = false;
    this.renderRoot
      .querySelector("wt-full-screen-panel")
      ?.shadowRoot?.querySelector(".body")
      ?.scrollTo(0, 0);
    this.#schedule();
  }
  readAgain(): void {
    if (this.active && this.optionsError) void this.#loadOptions();
    else void this.#reread(true);
  }
  #clearRows(): void {
    this.rows = [];
    this.upcoming = [];
    this.found = null;
  }
  #cancel(): void {
    this.#generation++;
    this.#controller?.abort();
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.listLoading = null;
    this.#refresh = null;
  }
  async #loadOptions(): Promise<void> {
    const generation = ++this.#optionsGeneration;
    this.#optionsController?.abort();
    const controller = (this.#optionsController = new AbortController());
    this.optionsError = undefined;
    try {
      if (this.#openOnly) {
        const first = await this.#readPage(0, true, controller.signal);
        if (generation !== this.#optionsGeneration || !this.active || !this.isConnected) return;
        if (this.staffId && !first.transactionStaff!.some(({ id }) => id === this.staffId)) {
          this.staffId = undefined;
          return this.#loadOptions();
        }
        this.#take(first, 0, []);
        return;
      }
      const options = await this.api.findBillOptions({ signal: controller.signal });
      if (generation !== this.#optionsGeneration || !this.active || !this.isConnected) return;
      this.options = this.#history = options;
      if (!options.transactionStaff.some(({ id }) => id === this.staffId)) this.staffId = undefined;
      void this.#read();
    } catch (error) {
      if (generation === this.#optionsGeneration && this.active && this.isConnected)
        this.optionsError = failedTillRead(error, "find_page.load_failed");
    }
  }
  #schedule(debounce = false): void {
    this.bookingRefusal?.close();
    this.#cancel();
    this.listError = null;
    this.#clearRows();
    this.#page = 0;
    this.#opened = undefined;
    if (!this.active || this.#dateErrorField) return;
    if (!this.options) {
      void this.#loadOptions();
      return;
    }
    this.listLoading = "list";
    if (debounce)
      this.#timer = setTimeout(() => {
        this.#timer = undefined;
        void this.#read();
      }, 200);
    else void this.#read();
  }
  async #read(more = false, through = 0): Promise<void> {
    if (!this.options || !this.active || !this.isConnected || this.#dateErrorField) return;
    this.#cancel();
    const generation = this.#generation;
    const controller = (this.#controller = new AbortController());
    const page = more ? this.#page + 1 : 0;
    this.listError = null;
    this.listLoading = more ? "more" : "list";
    if (!more) {
      this.#clearRows();
      this.#page = 0;
      this.#opened = undefined;
    }
    const last = Math.max(page, through);
    try {
      for (let next = page; next <= last; next++) {
        const result = await this.#readPage(next, this.answeredAnyDate, controller.signal);
        if (generation !== this.#generation || !this.active || !this.isConnected) return;
        this.#take(result, next, more || next > page ? this.rows : []);
        if ((next + 1) * result.pageSize >= result.total) break;
      }
    } catch (error) {
      if (generation !== this.#generation || !this.active || !this.isConnected) return;
      const later = more || this.rows.length > 0;
      this.listError = {
        page: later ? "more" : "list",
        view: failedTillRead(error, later ? "find_page.more_failed" : "find_page.load_failed"),
        through: last,
      };
    } finally {
      if (generation === this.#generation) this.listLoading = null;
    }
  }
  /** Reads every page shown before again, in turn, so a return to the screen keeps staff's place.
   * With `keepRows`, any rows shown stay until the last page answers or a page fails. */
  async #reread(keepRows = false, background?: () => void): Promise<void> {
    if (!this.options || !this.active || !this.isConnected || this.#dateErrorField) return;
    const through =
      this.#refresh?.through ??
      (this.listLoading === "more" ? this.#page + 1 : (this.listError?.through ?? this.#page));
    this.#cancel();
    const generation = this.#generation;
    const controller = (this.#controller = new AbortController());
    const refresh = (this.#refresh = { through });
    const kept = keepRows && this.rows.length + this.upcoming.length > 0;
    this.listError = null;
    if (!kept) {
      this.listLoading = "list";
      this.#clearRows();
    } else if (through > this.#page) this.listLoading = "more";
    const read: { result: TransactionsPage; page: number }[] = [];
    try {
      for (let page = 0; page <= refresh.through; page++) {
        const result = await this.#readPage(
          page,
          read[0]?.result.dates === null,
          controller.signal,
        );
        if (generation !== this.#generation || !this.active || !this.isConnected) return;
        read.push({ result, page });
        if ((page + 1) * result.pageSize >= result.total) break;
      }
    } catch (error) {
      if (generation !== this.#generation || !this.active || !this.isConnected) return;
      if (background && kept) return background();
      const later = read.length > 0;
      this.listError = {
        page: later ? "more" : "list",
        view: failedTillRead(error, later ? "find_page.more_failed" : "find_page.load_failed"),
        through: refresh.through,
      };
    } finally {
      if (generation === this.#generation) {
        this.listLoading = null;
        this.#refresh = null;
      }
    }
    const body = kept
      ? this.renderRoot
          .querySelector("wt-full-screen-panel")
          ?.shadowRoot?.querySelector<HTMLElement>(".body")
      : null;
    const anchor = body?.scrollTop
      ? [...this.renderRoot.querySelectorAll<HTMLElement>("[data-transaction]")].find(
          (el) => el.getBoundingClientRect().bottom > body.getBoundingClientRect().top,
        )
      : undefined;
    const top = anchor?.getBoundingClientRect().top;
    const id = anchor?.dataset.transaction;
    this.#clearRows();
    // A visit ended part-way leaves #page alone, so the next visit reads the same pages again.
    for (const { result, page } of read) this.#take(result, page, this.rows);
    if (!kept) void this.#showOpened();
    else if (body && id && top !== undefined) {
      await this.updateComplete;
      const after = this.renderRoot.querySelector(`[data-transaction="${CSS.escape(id)}"]`);
      if (after) body.scrollTop += after.getBoundingClientRect().top - top;
    }
  }
  /** The reread draws the list from empty, losing its scroll position and the sale staff opened. */
  async #showOpened(): Promise<void> {
    const opened = this.#opened;
    this.#opened = undefined;
    if (opened === undefined) return;
    await this.updateComplete;
    const button = this.renderRoot.querySelector<HTMLElement>(
      `button[data-transaction="${CSS.escape(opened)}"]`,
    );
    if (button === null) return;
    button.scrollIntoView({ block: "center" });
    if (document.activeElement === document.body) button.focus({ preventScroll: true });
  }
  /** `anyDate` says what page 0 covered: the box can start or stop answering `unchosen` for every
   * date between two pages, and a later page must stay on page 0's range. */
  async #readPage(page: number, anyDate: boolean, signal: AbortSignal) {
    if (!this.#openOnly && !this.#history) {
      const options = await this.api.findBillOptions({ signal });
      signal.throwIfAborted();
      this.#history = options;
    }
    let dates = this.dates;
    if (dates.preset === "unchosen") {
      if (this.chooseBookingBill || !this.#searching || this.kind === "overpaid")
        dates = { preset: "any" };
      else if (page > 0) dates = { preset: anyDate ? "any" : "today" };
    }
    return this.api.listTransactions(
      {
        q: this.search,
        page,
        dates,
        ...(this.staffId === undefined ? {} : { staffId: this.staffId }),
        ...this.place,
        ...billQuery(this.kind),
      },
      { signal },
    );
  }
  #take(result: TransactionsPage, page: number, shown: FoundRow[]): void {
    if (page === 0) {
      this.zones = result.zones ?? [];
      const chosen = this.options?.transactionStaff.find((person) => person.id === this.staffId);
      this.options = this.#openOnly
        ? { timeZone: result.timeZone!, transactionStaff: result.transactionStaff ?? [] }
        : this.#history;
      if (
        chosen &&
        this.options &&
        !this.options.transactionStaff.some((person) => person.id === chosen.id)
      )
        this.options = {
          ...this.options,
          transactionStaff: [...this.options.transactionStaff, chosen],
        };
    }
    // Paging is by offset, so a sale recorded between reads would come back a second time.
    const held = new Set(shown.map((row) => row.transactionId));
    this.rows = [
      ...shown,
      ...result.rows.filter(
        (row) =>
          (!this.chooseBookingBill ||
            bookingTarget(row, this.bookingSourceOrderId, !this.#openOnly)) &&
          !held.has(row.transactionId),
      ),
    ];
    if (page === 0) this.upcoming = this.chooseBookingBill ? [] : (result.upcoming ?? []);
    this.found = result.total + this.upcoming.length;
    this.uncounted = result.more === true;
    this.answeredAnyDate = result.dates === null;
    this.#page = page;
    this.more = (page + 1) * result.pageSize < result.total;
  }
  #showMore(): void {
    if (this.listLoading !== null) return;
    if (this.#refresh === null) {
      void this.#read(true);
      return;
    }
    this.#refresh.through++;
    this.listLoading = "more";
  }
  #onSearch(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    if (event.detail.value === this.search) return;
    this.search = event.detail.value;
    this.#restoreDefault();
    this.#schedule(true);
  }
  #restoreDefault() {
    if (this.#searching || (this.dates.preset !== "unchosen" && this.dates.preset !== "any"))
      return;
    if (this.chosenKind === "open") this.chosenKind = undefined;
    if (!this.chosenKind) this.dates = { preset: "unchosen" };
  }
  get #shownPreset(): (typeof presets)[number] {
    if (this.#openOnly && this.dates.preset === "unchosen") return "any";
    if (this.dates.preset !== "unchosen") return this.dates.preset;
    return !this.#searching || this.answeredAnyDate ? "any" : "today";
  }
  #setDates(preset: (typeof presets)[number]): void {
    if (preset === this.dates.preset) return;
    if (preset === "any" && this.kind === "open" && this.dates.preset === "unchosen") return;
    if (this.chosenKind === "open" && this.dates.preset === "unchosen") this.chosenKind = undefined;
    this.dates =
      preset === "custom" ? { preset, from: this.dateFrom, to: this.dateTo } : { preset };
    this.#restoreDefault();
    this.#dateChanged();
  }
  #setKind(kind: BillFilter): void {
    const previous = this.kind;
    this.chosenKind = kind;
    this.#restoreDefault();
    if (kind === previous) return;
    this.#schedule();
  }
  #filterChips() {
    return html`${staffChip(this.options?.transactionStaff ?? [], this.staffId, (id) => {
        this.staffId = id;
        this.#schedule();
      })}
      ${placeChips(this.zones, this.place, (place) => {
        this.place = place;
        this.#schedule();
      })}
      <div slot="before" class="bill-kinds">
        ${billFilters(this.kind, this.#searching || this.#shownPreset !== "any", (kind) => this.#setKind(kind), !!this.chooseBookingBill)}
      </div>`;
  }
  get #dateErrorField(): "from" | "to" | undefined {
    if (this.dates.preset !== "custom") return undefined;
    if (!validDate(this.dateFrom)) return "from";
    if (!validDate(this.dateTo) || this.dateFrom > this.dateTo) return "to";
    return undefined;
  }
  #dateChanged(): void {
    if (this.dates.preset === "custom")
      this.dates = { preset: "custom", from: this.dateFrom, to: this.dateTo };
    this.#schedule();
  }
  #emit(name: string, detail: unknown = {}): void {
    if (name === "find-bill-open") this.cardDecline = "";
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }
  get #searching(): boolean {
    return this.search.trim() !== "";
  }
  get #recentPayments() {
    return (
      this.uncounted &&
      (this.kind === "any" || this.kind === "refund" || billQuery(this.kind).type === "payments") &&
      /^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(this.search.trim())
    );
  }
  #resultCount(found: number): string {
    if (this.#recentPayments)
      return fill(
        label(
          this.kind === "any"
            ? "recent_mixed"
            : this.kind === "refund"
              ? "recent_refunds"
              : "recent_payments",
        ),
        {
          found: countText(found, "find_page.found", "find_page.found_one"),
          limit: formatDecimalNumber(1000, currentLocale(), 0),
        },
      );
    if (!this.uncounted) return countText(found, "find_page.found", "find_page.found_one");
    const thousands = Math.floor(found / 1000) * 1000;
    return fill(label("found"), {
      n: `${formatDecimalNumber(thousands, currentLocale(), 0)}+`,
    });
  }
  #dateFilter() {
    const errorField = this.#dateErrorField;
    const error = errorField ? label("invalid_dates") : "";
    return html`<wt-date-range-filter
        heading=${label("dates")}
        locale=${currentLocale()}
        chosen=${this.#shownPreset}
        .chipText=${this.#shownPreset === "any" ? label("any_date_chip") : undefined}
        sliding
        bottom-sheet
        .choices=${presets.map((key) => ({ key, label: label(key) }))}
        .from=${{
          name: "from",
          label: label("from"),
          value: this.dateFrom,
          required: true,
          error: errorField === "from" ? error : "",
        }}
        .to=${{
          name: "to",
          label: label("to"),
          value: this.dateTo,
          required: true,
          error: errorField === "to" ? error : "",
        }}
        @wt-date-preset=${(event: CustomEvent<{ key: (typeof presets)[number] }>) =>
          this.#setDates(event.detail.key)}
        @wt-date-edit=${(event: CustomEvent<{ field: "from" | "to"; value: string }>) => {
          const { field, value } = event.detail;
          if (field === "from") this.dateFrom = value;
          else this.dateTo = value;
          this.#dateChanged();
        }}
      >
        ${this.#filterChips()}
      </wt-date-range-filter>
      <span class="visually-hidden" role="status">${error}</span>`;
  }
  #header() {
    return html`<div slot="header">
      ${billHeading(!!this.chooseBookingBill, this.busy, this.bookingSubtitle)}
      <div class="band">
        <wt-input
          class="search"
          name="search"
          type="search"
          variant="outlined"
          clear-label=${t("menu.clear_search")}
          hide-label
          label=${label("transaction_search")}
          placeholder=${label("transaction_search")}
          autocapitalize="none"
          .value=${this.search}
          @wt-change=${(event: CustomEvent<{ value: string }>) => this.#onSearch(event)}
        ></wt-input>
        ${this.#dateFilter()}
      </div>
    </div>`;
  }
  #list(timeZone: string) {
    const error = this.listError;
    const failure =
      error &&
      html`<div class="read-error" data-list-error>
        ${firstReadNotice(
          error.view,
          () => (error.page === "more" ? this.#read(true, error.through) : this.#read()),
          error.page === "list",
        )}
      </div>`;
    if (error?.page === "list") return failure;
    if (this.listLoading === "list")
      return html`<div data-list-loading>
        ${this.#resultsLoading.view === "quiet" ? nothing : this.#resultsLoading.render()}
      </div>`;
    if (this.rows.length + this.upcoming.length === 0 && !this.more)
      return this.#dateErrorField
        ? nothing
        : html`<div data-list-empty>
            ${emptyReadMessage(this.#recentPayments ? this.#resultCount(0) : this.kind === "open" && !this.staffId && !this.place.departmentId && !this.place.zoneId && !this.#searching && this.dates.preset === "unchosen" ? t("floor.no_open_bills") : label("none"))}
          </div>`;
    const disabled = this.busy || !this.active;
    const heading = (text: string) => html`<p class="order">${text}</p>`;
    const { coming, past } = bookingGroups(this.upcoming, this.rows, timeZone);
    const grouped = coming.length > 0 && past.length > 0;
    const bookingRow = (booking: UpcomingBooking) =>
      upcomingBookingRow(booking, { timeZone, disabled, open: () => (this.booking = booking.id) });
    return html`${
        this.chooseBookingBill || this.kind === "open" || !this.found
          ? nothing
          : html`<div data-result-count>${this.#resultCount(this.found)}</div>`
      }
      ${grouped ? heading(label("coming_up")) : nothing}
      <div class="retained-transactions">
        ${failure ?? nothing}
        <div
          data-transactions
          ?data-other-days=${this.upcoming.length > 0 || this.rows.some((row) => showsAnotherDay(row, timeZone))}
        >
          ${repeat(coming, (booking) => booking.id, bookingRow)}
          ${grouped ? heading(label("past")) : nothing}
          ${repeat(
            past,
            (row) => ("bookingDate" in row ? row.id : row.transactionId),
            (row) => {
              if ("bookingDate" in row) return bookingRow(row);
              return resultRow(row, {
                timeZone,
                disabled,
                snapshot: this.snapshot,
                mixed: this.kind === "any",
                waiting: this.busy && this.#pickedBill === row.transactionId,
                choose:
                  this.chooseBookingBill &&
                  ((bill) => {
                    this.#pickedBill = row.transactionId;
                    this.chooseBookingBill!(bill);
                  }),
                tip: (sale) => void this.#openTip(sale, timeZone),
                emit: (name, detail) => {
                  this.#opened = row.transactionId;
                  this.#emit(name, detail);
                },
                active: () => !this.busy && this.active,
              });
            },
          )}
        </div>
      </div>
      ${
        !error && this.more
          ? html`<div class="more">
              <wt-button
                variant="secondary"
                data-list-more
                ?loading=${this.listLoading === "more"}
                @click=${() => this.#showMore()}
                >${label("show_more")}</wt-button
              >
            </div>`
          : nothing
      }`;
  }
  #body() {
    const options = this.options;
    if (!options)
      return this.optionsError
        ? html`<div class="read-error" data-options-error>
            ${firstReadNotice(this.optionsError, () => this.#loadOptions(), true)}
          </div>`
        : html`<div data-list-loading>
            ${this.#optionsLoading.view === "quiet" ? nothing : this.#optionsLoading.render("options-loading")}
          </div>`;
    return this.#list(options.timeZone);
  }
  override render() {
    return html`<wt-full-screen-panel .bodyLabel=${t("floor.bills")}>
        ${this.#header()} ${this.#body()}
      </wt-full-screen-panel>
      ${localRefusals(
        ...this.#app.boxes,
        this.bookingRefusal ? refusalBox(this.bookingRefusal, { resting: () => this }) : nothing,
        this.cardDecline
          ? refusalBox(
              { said: this.cardDecline, close: () => (this.cardDecline = "") },
              { resting: () => this },
            )
          : nothing,
      )}
      ${
        this.tip
          ? tipSheet(
              { ...this.tip, noDrawer: withoutDrawer(this.equipment, this.capabilities) },
              this.#tipLoading.render(),
              this.capabilities,
              () => this.#closeWindows(),
              () => void this.#openTip(this.tip!.row, this.tip!.timeZone),
              this.#tipKeys,
            )
          : nothing
      }
      ${
        this.booking === undefined
          ? nothing
          : html`<till-found-booking-dialog
              .api=${this.api}
              .floor=${this.snapshot}
              .takesOrders=${this.capabilities.includes("take-orders")}
              .bookingId=${this.booking}
              @found-booking-close=${(event: CustomEvent<{ changed: boolean }>) => {
                this.booking = undefined;
                if (event.detail.changed) void this.#reread(true);
              }}
            ></till-found-booking-dialog>`
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-find-bill-screen": TillFindBillScreen;
  }
}
