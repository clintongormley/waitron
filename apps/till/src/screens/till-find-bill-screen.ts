import { localRefusals, localRefusalStyles, refusalBox } from "../widgets/refusal-box.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { LitElement, css, html, nothing, unsafeCSS, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { formMessageStyles, baseStyles, visuallyHiddenStyles } from "@waitron/ui";
import { formatDateRange } from "@waitron/shared";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import { choiceChip, choiceChipStyles } from "@waitron/ui/src/components/choice-chip.js";
import type { RefundSubmission } from "../state/bill-payment.js";
import { giveBackStyles } from "../widgets/give-back-styles.js";
import { type RefundEnding } from "../widgets/give-back-result.js";
import { tipSheet, TipRefund } from "./find-tip-sheet.js";
import { billMoneyNoticeStyles } from "./bill-money-notice.js";
import type { BillBalance } from "../api/payments-api.js";
import type { TillApi } from "../api/client.js";
import type { RefundsUnderWay } from "../api/invoice-correction-types.js";
import type {
  BillRow,
  FindBillDates,
  FindBillOptions,
  FindBillPage,
  TransactionRow,
  TransactionsPage,
} from "../api/find-bill-types.js";
import { countText, currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { failedTillRead, type FailedReadView } from "../state/first-read.js";
import { firstReadNoticeStyles, firstReadNotice } from "../widgets/first-read-notice.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { PHONE_WIDTH } from "../widgets/chooser-styles.js";
import { findBillRow, findBillRowStyles, foundLine } from "./find-bill-row.js";
import {
  billLines,
  findBillPageRow,
  findBillSheetRow,
  findBillSheetStyles,
  findBillStrip,
  refundLines,
  underWayInTimeOrder,
  underWayStripLine,
  waitingRefundLines,
} from "./find-bill-sheets.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-date-range-filter.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-top-bar.js";

const presets = [
  "today",
  "yesterday",
  "business-day",
  "last-7-days",
  "this-month",
  "custom",
  "any",
] as const;
const kinds = ["any", "sale", "full-invoice", "corrective", "refund", "overpaid"] as const;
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
  @state() cardDecline = "";
  static override styles = [
    localRefusalStyles,
    formMessageStyles,
    baseStyles,
    actionChoiceStyles,
    choiceChipStyles,
    findBillRowStyles,
    billMoneyNoticeStyles,
    findBillSheetStyles,
    firstReadNoticeStyles,
    FirstListRead.styles,
    css`
      :host {
        display: block;
        block-size: 100%;
        min-width: 0;
        color: var(--wt-color-text);
        --find-bill-edge: var(--wt-screen-edge, 0px);
      }
      /* The search band's and the rows' white runs to the drill's sides; their words keep
         --find-bill-edge more inside it. Frame be puts a phone's words nearer the window. */
      @media ${unsafeCSS(PHONE_WIDTH)} {
        :host {
          --find-bill-edge: 0px;
        }
      }
      .band {
        display: grid;
        gap: var(--wt-space-2);
        padding: var(--wt-space-2) calc(var(--wt-space-3) + var(--find-bill-edge));
        background: var(--wt-color-surface);
        border-block-end: var(--wt-field-line-width) solid var(--wt-color-border);
      }
      .search {
        --wt-search-hint-font-size: var(--wt-font-size-md);
      }
      .sections {
        display: grid;
        gap: var(--wt-space-2);
        padding: calc(var(--wt-space-2) + var(--wt-space-1) / 2)
          calc(var(--wt-space-3) + var(--find-bill-edge)) 0;
      }
      .strip-group {
        position: relative;
        display: grid;
        gap: var(--wt-space-2);
      }
      .strip-error {
        display: grid;
        gap: var(--wt-space-2);
      }
      .strip-error h2 {
        margin: 0;
        font-size: var(--wt-font-size-md);
      }
      .sheet-more {
        padding: var(--wt-space-2) var(--wt-menu-row-padding-start) 0;
      }
      .order {
        margin: 0;
        padding: var(--wt-space-3) calc(var(--wt-space-4) + var(--find-bill-edge))
          calc(var(--wt-space-1) + var(--wt-space-1) / 2);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
      }
      .state {
        display: grid;
        justify-items: start;
        gap: var(--wt-space-2);
        padding: var(--wt-space-3) calc(var(--wt-space-4) + var(--find-bill-edge));
      }
      .state p {
        margin: 0;
      }
      .read-error {
        margin: var(--wt-space-3) calc(var(--wt-space-4) + var(--find-bill-edge));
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
      .tip-actions {
        display: grid;
        gap: var(--wt-space-3);
      }
      .tip-actions wt-button {
        --wt-tap-min: var(--wt-form-actions-button-height, inherit);
        --wt-action-font-size: var(--wt-form-actions-button-font-size, inherit);
      }
      .tip-permission {
        text-wrap: balance;
        text-align: center;
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
        margin: 0;
      }
      [data-tip] wt-menu-row {
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        margin-block-start: var(--wt-space-2);
      }
      .more {
        padding-block-end: var(--wt-space-4);
      }
      .visually-hidden {
        ${visuallyHiddenStyles}
      }
      wt-full-screen-panel > :last-child {
        margin-block-end: env(safe-area-inset-bottom);
      }
    `,
  ];
  @property({ attribute: false }) capabilities: string[] = [];
  @property({ attribute: false }) permissions: string[] = [];
  @property({ attribute: false }) api!: TillApi;
  @property({ type: Boolean }) active = false;
  @property({ type: Boolean }) busy = false;
  @state() private options?: FindBillOptions;
  @state() private optionsError?: FailedReadView;
  @state() private dates: FindBillDates = { preset: "today" };
  @state() private dateFrom = "";
  @state() private dateTo = "";
  @state() private search = "";
  @state() private staffId?: string;
  @state() private kind: (typeof kinds)[number] = "any";
  @state() private rows: TransactionRow[] = [];
  @state() private found: number | null = null;
  @state() private more = false;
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
  #retryTip: { submission: RefundSubmission | null } = { submission: null };
  readonly #tipLoading = new FirstListRead(
    this,
    () => !!this.tip && !this.tip.balance && !this.tip.error && !this.tip.ending,
    { locale: currentLocale },
  );
  #tipRead?: AbortController;
  #closeTip() {
    this.#tipRead?.abort();
    this.tip = undefined;
  }

  async #openTip(row: TransactionRow, timeZone: string, refusal?: string, ending?: RefundEnding) {
    this.#closeTip();
    const { signal } = (this.#tipRead = new AbortController());
    this.tip = { row, timeZone };
    try {
      const balance = await this.api.getBillBalance(row.workingOrderId!, { signal });
      if (signal.aborted) return;
      const refund = new TipRefund(
        this,
        this.api,
        this.permissions,
        this.#retryTip,
        row.workingOrderId!,
        signal,
        async (refusal, ending, pending) => {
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
          if (pending) {
            if (updated && this.tip) this.tip = { ...this.tip, row: updated };
            return;
          }
          if (!updated) {
            if (ending) this.tip = { row, timeZone, ending, refusal };
            else this.#closeTip();
            return;
          }
          await this.#openTip(updated, timeZone, refusal, ending);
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
  @state() private underWay: RefundsUnderWay = { corrections: [], waitingRefunds: [] };
  @state() private correctionsError?: FailedReadView;
  #correctionsController?: AbortController;
  @state() private owed: BillRow[] = [];
  @state() private owedMore = false;
  @state() private owedTotal = 0;
  /** A page past those shown is being read, so Show more is busy. */
  @state() private owedLoading = false;
  /** `through` is the last page the failed read was to show. */
  @state() private owedError: {
    page: "list" | "more";
    view: FailedReadView;
    through: number;
  } | null = null;
  #owedPage = 0;
  /** The last page of bills the read under way shows. */
  #owedAsking: number | null = null;
  #owedController?: AbortController;
  #controller?: AbortController;
  #optionsController?: AbortController;
  #generation = 0;
  #timer?: ReturnType<typeof setTimeout>;
  #optionsGeneration = 0;

  protected override updated(changed: PropertyValues): void {
    if (changed.has("active") || changed.has("api")) {
      this.#closeTip();
      this.#cancel();
      this.#optionsController?.abort();
      this.#optionsGeneration++;
      if (changed.has("api") && changed.get("api") !== undefined) {
        this.options = undefined;
        this.rows = [];
        this.#page = 0;
        this.found = null;
        this.more = false;
        this.listError = null;
        this.optionsError = undefined;
        this.owed = [];
        this.owedMore = false;
        this.underWay = { corrections: [], waitingRefunds: [] };
      }
      if (this.active && this.api) {
        if (this.options) void this.#reread();
        else void this.#loadOptions();
      }
      void this.#loadCorrections();
      void this.#loadOwed();
    }
  }
  override disconnectedCallback(): void {
    this.#closeTip();
    this.#correctionsController?.abort();
    this.#owedController?.abort();
    this.#owedController = undefined;
    this.#owedAsking = null;
    this.owedLoading = false;
    this.#cancel();
    this.#optionsController?.abort();
    this.#optionsGeneration++;
    super.disconnectedCallback();
  }
  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated && this.active) {
      if (this.options) void this.#reread();
      else void this.#loadOptions();
      void this.#loadCorrections();
      void this.#loadOwed();
    }
  }
  readAgain(): void {
    void this.#reread(true);
    void this.#loadOwed(false, this.#owedAsking ?? this.owedError?.through ?? this.#owedPage);
  }
  /** Reads from the next page of bills with `more`, otherwise from the first, through to `through`
   * (with `more`, at least the next page), shown together once the last answers. */
  async #loadOwed(more = false, through = 0): Promise<void> {
    this.#owedController?.abort();
    this.#owedController = undefined;
    this.#owedAsking = null;
    this.owedError = null;
    this.owedLoading = false;
    if (!this.active || !this.api) return;
    const first = more ? this.#owedPage + 1 : 0;
    const controller = (this.#owedController = new AbortController());
    this.#owedAsking = more ? Math.max(first, through) : through;
    this.owedLoading = this.#owedAsking > this.#owedPage;
    const read: FindBillPage<BillRow>[] = [];
    try {
      for (let page = first; page <= this.#owedAsking!; page++) {
        const result = await this.api.listBills(
          {
            q: "",
            page,
            sort: { key: "openedAt", direction: "descending" },
            owed: true,
            counter: true,
          },
          { signal: controller.signal },
        );
        if (controller !== this.#owedController) return;
        read.push(result);
        if ((page + 1) * result.pageSize >= result.total) break;
      }
    } catch (error) {
      if (controller !== this.#owedController) return;
      const nothingShown = !more && read.length === 0;
      this.owedError = {
        page: nothingShown ? "list" : "more",
        view: failedTillRead(error, "find_page.load_failed"),
        through: this.#owedAsking!,
      };
      if (nothingShown) {
        this.owed = [];
        this.owedMore = false;
      }
    } finally {
      if (controller === this.#owedController) {
        this.owedLoading = false;
        this.#owedAsking = null;
      }
    }
    const answered = read.at(-1);
    if (answered === undefined) return;
    const pageRowFocused = this.shadowRoot?.activeElement?.hasAttribute("data-page-row") === true;
    const shown = new Set(more ? this.owed.map((row) => row.workingOrderId) : []);
    const added: BillRow[] = [];
    /** Bills on pages past those shown before, which the focus moves to. */
    const further = new Set<string>();
    for (const [index, result] of read.entries())
      for (const row of result.rows) {
        if (shown.has(row.workingOrderId)) continue;
        shown.add(row.workingOrderId);
        added.push(row);
        if (first + index > this.#owedPage) further.add(row.workingOrderId);
      }
    this.owed = [...(more ? this.owed : []), ...added];
    this.#owedPage = first + read.length - 1;
    this.owedTotal = answered.total;
    this.owedMore = (this.#owedPage + 1) * answered.pageSize < answered.total;
    if (pageRowFocused) void this.#focusAfterPage(further);
  }
  /** Show more pressed while the bills shown are read again adds its page to that read. */
  #owedShowMore(): void {
    if (this.#owedAsking === null) {
      void this.#loadOwed(true);
      return;
    }
    this.#owedAsking++;
    this.owedLoading = true;
  }
  async #focusAfterPage(added: Set<string>): Promise<void> {
    await this.updateComplete;
    const menu = this.renderRoot.querySelector<HTMLElement>(
      '[data-sheet="owed-strip"] [role="menu"]',
    );
    if (!menu) return;
    const bills = [...menu.querySelectorAll<HTMLButtonElement>("[data-bill]")];
    const target =
      bills.find((bill) => added.has(bill.dataset.bill!)) ??
      (menu.querySelector("[data-page-row]") ? undefined : bills.at(-1));
    if (!target) return;
    // A busy till disables every bill, and a disabled one cannot take focus.
    (target.disabled ? menu : target).focus();
  }
  #billSections(timeZone: string) {
    const error = this.owedError;
    if (error?.page === "list")
      return html`<section class="strip-error" data-owed-error>
        <h2>${label("unpaid_and_counter_orders")}</h2>
        ${firstReadNotice(error.view, () => this.#loadOwed(), true)}
      </section>`;
    if (this.owed.length === 0) return nothing;
    const owed = this.owed.filter((row) => row.partyId !== null);
    const counter = this.owed.filter((row) => row.partyId === null);
    const failed = error?.page === "more";
    const pageRow = failed || this.owedMore;
    const group = (rows: BillRow[], counterOrders: boolean, heading: string) =>
      rows.length === 0
        ? nothing
        : html`<div
            role="group"
            aria-label=${heading}
            ?data-owed=${!counterOrders}
            ?data-counter-orders=${counterOrders}
          >
            <div data-section-heading aria-hidden="true">${heading}</div>
            <div>
              ${rows.map((row) =>
                findBillSheetRow(
                  billLines(row, timeZone),
                  this.busy,
                  () => this.#emit("find-bill-open", { row }),
                  { bill: row.workingOrderId },
                ),
              )}
            </div>
          </div>`;
    return findBillStrip({
      name: "owed-strip",
      opensBelow: true,
      title: countText(this.owedTotal, "find_page.bills_open", "find_page.bills_open_one"),
      detail: billLines(this.owed[0]!, timeZone).strip,
      sheetLabel: label("unpaid_and_counter_orders"),
      rows: html`<div role="menu" tabindex="-1" aria-label=${label("unpaid_and_counter_orders")}>
          ${group(owed, false, t("find_bill.unpaid"))}${group(counter, true, label("counter_orders"))}
          ${
            pageRow
              ? findBillPageRow({
                  failed,
                  loading: this.owedLoading,
                  read: () =>
                    failed ? void this.#loadOwed(true, error.through) : this.#owedShowMore(),
                })
              : nothing
          }
        </div>
        ${
          failed
            ? html`<div class="sheet-more">${firstReadNotice(error.view, undefined, true)}</div>`
            : nothing
        }`,
    });
  }
  async #loadCorrections(): Promise<void> {
    this.#correctionsController?.abort();
    this.#correctionsController = undefined;
    this.correctionsError = undefined;
    if (!this.active || !this.api) return;
    const controller = (this.#correctionsController = new AbortController());
    try {
      const underWay = await this.api.listInvoiceCorrections({ signal: controller.signal });
      if (controller === this.#correctionsController) this.underWay = underWay;
    } catch (error) {
      if (controller === this.#correctionsController)
        this.correctionsError = failedTillRead(error, "find_page.load_failed");
    }
  }
  #correctionsList(timeZone: string) {
    const underWay = underWayInTimeOrder(this.underWay);
    const count = underWay.length;
    if (count === 0 && !this.correctionsError) return nothing;
    return html`<div class="strip-group" data-corrections>
      ${
        this.correctionsError
          ? html`<section class="strip-error" data-corrections-error>
              ${count === 0 ? html`<h2>${label("corrections")}</h2>` : nothing}
              ${firstReadNotice(this.correctionsError, () => this.#loadCorrections(), count === 0)}
            </section>`
          : nothing
      }
      ${
        count === 0
          ? nothing
          : findBillStrip({
              name: "refunds-strip",
              title: countText(
                count,
                "find_page.refunds_under_way",
                "find_page.refunds_under_way_one",
              ),
              detail: underWayStripLine(underWay[0]!),
              heading: label("corrections"),
              rows: html`<div role="menu" aria-label=${label("corrections")}>
                ${underWay.map((row) =>
                  row.kind === "correction"
                    ? findBillSheetRow(
                        refundLines(row.correction, timeZone),
                        this.busy,
                        () => this.#emit("find-refund-open", { saleId: row.correction.saleId }),
                        { correction: row.correction.id },
                      )
                    : findBillSheetRow(
                        waitingRefundLines(row.refund, timeZone),
                        this.busy,
                        () => this.#emit("find-refund-open", { saleId: row.refund.saleId }),
                        { refund: row.refund.id },
                      ),
                )}
              </div>`,
            })
      }
    </div>`;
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
      const options = await this.api.findBillOptions({ signal: controller.signal });
      if (generation !== this.#optionsGeneration || !this.active || !this.isConnected) return;
      this.options = options;
      if (!options.transactionStaff.some(({ id }) => id === this.staffId)) this.staffId = undefined;
      void this.#read();
    } catch (error) {
      if (generation === this.#optionsGeneration && this.active && this.isConnected)
        this.optionsError = failedTillRead(error, "find_page.load_failed");
    }
  }
  #schedule(debounce = false): void {
    this.#cancel();
    this.listError = null;
    this.rows = [];
    this.found = null;
    this.#page = 0;
    this.#opened = undefined;
    if (!this.active || !this.options || this.#dateErrorField) return;
    this.listLoading = "list";
    if (debounce)
      this.#timer = setTimeout(() => {
        this.#timer = undefined;
        void this.#read();
      }, 200);
    else void this.#read();
  }
  /** Reads from the next page with `more`, otherwise from the first, through to `through` (at least
   * one page), showing each as it answers. */
  async #read(more = false, through = 0): Promise<void> {
    if (!this.options || !this.active || !this.isConnected || this.#dateErrorField) return;
    this.#cancel();
    const generation = this.#generation;
    const controller = (this.#controller = new AbortController());
    const page = more ? this.#page + 1 : 0;
    this.listError = null;
    this.listLoading = more ? "more" : "list";
    if (!more) {
      this.rows = [];
      this.found = null;
      this.#page = 0;
      this.#opened = undefined;
    }
    const last = Math.max(page, through);
    try {
      for (let next = page; next <= last; next++) {
        const result = await this.#readPage(next, controller.signal);
        if (generation !== this.#generation || !this.active || !this.isConnected) return;
        this.#take(result, next, more || next > page ? this.rows : []);
        if ((next + 1) * result.pageSize >= result.total) break;
      }
    } catch (error) {
      if (generation !== this.#generation || !this.active || !this.isConnected) return;
      this.listError = {
        page: more || this.rows.length > 0 ? "more" : "list",
        view: failedTillRead(error, "find_page.load_failed"),
        through: last,
      };
    } finally {
      if (generation === this.#generation) this.listLoading = null;
    }
  }
  /** Reads every page shown before again, in turn, so a return to the screen keeps staff's place.
   * With `keepRows`, any rows shown stay until the last page answers or a page fails. */
  async #reread(keepRows = false): Promise<void> {
    if (!this.options || !this.active || !this.isConnected || this.#dateErrorField) return;
    const through =
      this.#refresh?.through ??
      (this.listLoading === "more" ? this.#page + 1 : (this.listError?.through ?? this.#page));
    this.#cancel();
    const generation = this.#generation;
    const controller = (this.#controller = new AbortController());
    const refresh = (this.#refresh = { through });
    const kept = keepRows && this.rows.length > 0;
    this.listError = null;
    if (!kept) {
      this.listLoading = "list";
      this.rows = [];
      this.found = null;
    } else if (through > this.#page) this.listLoading = "more";
    const read: { result: TransactionsPage; page: number }[] = [];
    try {
      for (let page = 0; page <= refresh.through; page++) {
        const result = await this.#readPage(page, controller.signal);
        if (generation !== this.#generation || !this.active || !this.isConnected) return;
        read.push({ result, page });
        if ((page + 1) * result.pageSize >= result.total) break;
      }
    } catch (error) {
      if (generation !== this.#generation || !this.active || !this.isConnected) return;
      this.listError = {
        page: read.length === 0 ? "list" : "more",
        view: failedTillRead(error, "find_page.load_failed"),
        through: refresh.through,
      };
    } finally {
      if (generation === this.#generation) {
        this.listLoading = null;
        this.#refresh = null;
      }
    }
    this.rows = [];
    this.found = null;
    // A visit ended part-way leaves #page alone, so the next visit reads the same pages again.
    for (const { result, page } of read) this.#take(result, page, this.rows);
    if (!kept) void this.#showOpened();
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
  #readPage(page: number, signal: AbortSignal) {
    return this.api.listTransactions(
      {
        q: this.search,
        page,
        dates: this.dates,
        ...(this.staffId === undefined ? {} : { staffId: this.staffId }),
        ...(this.kind === "any" ? {} : { type: this.kind }),
      },
      { signal },
    );
  }
  #take(result: TransactionsPage, page: number, shown: TransactionRow[]): void {
    // Paging is by offset, so a sale recorded between reads would come back a second time.
    const held = new Set(shown.map((row) => row.transactionId));
    this.rows = [...shown, ...result.rows.filter((row) => !held.has(row.transactionId))];
    this.found = result.total;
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
    this.#schedule(true);
  }
  #setDates(preset: FindBillDates["preset"]): void {
    if (preset === this.dates.preset) return;
    this.dates =
      preset === "custom" ? { preset, from: this.dateFrom, to: this.dateTo } : { preset };
    this.#dateChanged();
  }
  #setStaff(id: string): void {
    const staffId = id === "any" ? undefined : id;
    if (staffId === this.staffId) return;
    this.staffId = staffId;
    this.#schedule();
  }
  #setKind(kind: (typeof kinds)[number]): void {
    if (kind === this.kind) return;
    this.kind = kind;
    if (kind === "overpaid") this.dates = { preset: "any" };
    this.#schedule();
  }
  #filterChips() {
    const staff = [
      { key: "any", label: label("any_staff") },
      ...(this.options?.transactionStaff ?? []).map(({ id, name }) => ({ key: id, label: name })),
    ];
    const kindLabel = (kind: string) =>
      kind === "overpaid" ? t("bill_pay.overpaid") : label(kind === "any" ? "any_kind" : kind);
    const chosenStaff = staff.find((choice) => choice.key === (this.staffId ?? "any"));
    const staffText = this.staffId === undefined ? label("any_staff_chip") : chosenStaff?.label;
    const kindText = this.kind === "any" ? label("any_kind_chip") : kindLabel(this.kind);
    return html`${choiceChip({
      name: "staff",
      sheet: true,
      label: fill(label("staff_chip"), { staff: staffText ?? "" }),
      heading: label("staff"),
      chosen: this.staffId ?? "any",
      choices: staff,
      choose: (id) => this.#setStaff(id),
      chipText: staffText,
    })}${choiceChip({
      name: "kind",
      sheet: true,
      label: fill(label("kind_chip"), { kind: kindText }),
      heading: label("kind"),
      chosen: this.kind,
      choices: kinds.map((kind) => ({ key: kind, label: kindLabel(kind) })),
      choose: (kind) => this.#setKind(kind),
      chipText: kindText,
    })}`;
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
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }
  get #searching(): boolean {
    return this.search.trim() !== "";
  }
  #subtitle(): string {
    if ((this.#searching || this.kind === "overpaid") && this.found !== null)
      return countText(this.found, "find_page.found", "find_page.found_one");
    if (this.dates.preset === "today") return "";
    const period =
      this.kind === "corrective" ? "issued" : this.kind === "refund" ? "refunded" : "paid";
    if (this.dates.preset !== "custom") return label(`${period}_${this.dates.preset}`);
    if (this.#dateErrorField) return label("custom");
    return fill(label(`${period}_custom`), {
      range: formatDateRange(this.dateFrom, this.dateTo, currentLocale()),
    });
  }
  #dateFilter() {
    const errorField = this.#dateErrorField;
    const error = errorField ? label("invalid_dates") : "";
    return html`<wt-date-range-filter
        heading=${label("dates")}
        locale=${currentLocale()}
        chosen=${this.dates.preset}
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
        @wt-date-preset=${(event: CustomEvent<{ key: FindBillDates["preset"] }>) =>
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
      <wt-top-bar
        .heading=${t("find_bill.open")}
        .subtitle=${this.#subtitle()}
        .backLabel=${t("action.back")}
        @wt-back=${() => {
          this.#cancel();
          this.#emit("find-bill-back");
        }}
      ></wt-top-bar>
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
  #orderLabel(): string {
    if (this.rows[0]?.amountMatch === "amount") return label("amount_match");
    return this.#searching ? label("best_match") : label("newest_first");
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
      return html`<p class="state" role="status" data-list-loading>${label("loading")}</p>`;
    if (this.rows.length === 0)
      return this.#dateErrorField
        ? nothing
        : html`<p class="state" data-list-empty>${label("none")}</p>`;
    const disabled = this.busy || !this.active;
    return html`<p class="order" data-order-label>${this.#orderLabel()}</p>
      <div class="retained-transactions">
        ${failure ?? nothing}
        <div data-transactions>
          ${this.rows.map((row) =>
            findBillRow(row, {
              timeZone,
              disabled,
              open: () => {
                if (!this.busy && this.active) {
                  if (row.type === "tip") {
                    void this.#openTip(row, timeZone);
                    return;
                  }
                  this.#opened = row.transactionId;
                  this.#emit("find-transaction-open", { row, found: foundLine(row, timeZone) });
                }
              },
            }),
          )}
        </div>
      </div>
      ${
        !error && this.more
          ? html`<div class="state more">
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
        : html`<p class="state" role="status">${label("loading")}</p>`;
    return html`${
      this.#searching
        ? nothing
        : html`<div class="sections">
            ${this.#correctionsList(options.timeZone)}${this.#billSections(options.timeZone)}
          </div>`
    }
    ${this.#list(options.timeZone)}`;
  }
  override render() {
    return html`<wt-full-screen-panel .bodyLabel=${t("find_bill.open")}>
        ${this.#header()} ${this.#body()}
      </wt-full-screen-panel>
      ${this.cardDecline ? localRefusals(refusalBox({ said: this.cardDecline, close: () => (this.cardDecline = "") }, { resting: () => this })) : nothing}
      ${
        this.tip
          ? tipSheet(
              this.tip,
              this.#tipLoading.render(),
              this.capabilities,
              () => this.#closeTip(),
              () => void this.#openTip(this.tip!.row, this.tip!.timeZone),
            )
          : nothing
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-find-bill-screen": TillFindBillScreen;
  }
}
