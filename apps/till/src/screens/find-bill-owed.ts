import { html, nothing, type ReactiveElement } from "lit";
import type { TillApi } from "../api/client.js";
import type { BillRow, FindBillPage } from "../api/find-bill-types.js";
import { countText, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { failedTillRead, type FailedReadView } from "../state/first-read.js";
import { firstReadNotice } from "../widgets/first-read-notice.js";
import { billLines, findBillPageRow, findBillSheetRow, findBillStrip } from "./find-bill-sheets.js";

const label = (key: string) => t(`find_page.${key}` as StringKey);

/** Find a bill's unpaid bills and counter orders: their reading and their strip. */
export class FindBillOwed {
  constructor(
    private readonly host: ReactiveElement & { api: TillApi; active: boolean; busy: boolean },
    private readonly open: (detail: { row: BillRow; timeZone?: string }) => void,
  ) {}
  #rows: BillRow[] = [];
  #more = false;
  #total = 0;
  /** A page past those shown is being read, so Show more is busy. */
  #loading = false;
  /** `through` is the last page the failed read was to show. */
  #error: {
    page: "list" | "more";
    view: FailedReadView;
    through: number;
  } | null = null;
  #page = 0;
  /** The last page of bills the read under way shows. */
  #asking: number | null = null;
  #controller?: AbortController;
  cancel(): void {
    this.#controller?.abort();
    this.#controller = undefined;
    this.#asking = null;
    this.#loading = false;
  }
  clear(): void {
    this.#rows = [];
    this.#more = false;
  }
  readAgain(): void {
    void this.load(false, this.#asking ?? this.#error?.through ?? this.#page);
  }
  /** Reads from the next page of bills with `more`, otherwise from the first, through to `through`
   * (with `more`, at least the next page), shown together once the last answers. */
  async load(more = false, through = 0): Promise<void> {
    this.#controller?.abort();
    this.#controller = undefined;
    this.#asking = null;
    if (!more) this.#error = null;
    this.#loading = false;
    this.host.requestUpdate();
    if (!this.host.active || !this.host.api) return;
    const first = more ? this.#page + 1 : 0;
    const controller = (this.#controller = new AbortController());
    this.#asking = more ? Math.max(first, through) : through;
    this.#loading = this.#asking > this.#page;
    const read: FindBillPage<BillRow>[] = [];
    try {
      for (let page = first; page <= this.#asking!; page++) {
        const result = await this.host.api.listBills(
          {
            q: "",
            page,
            sort: { key: "openedAt", direction: "descending" },
            owed: true,
            counter: true,
          },
          { signal: controller.signal },
        );
        if (controller !== this.#controller) return;
        read.push(result);
        if ((page + 1) * result.pageSize >= result.total) break;
      }
      this.#error = null;
    } catch (error) {
      if (controller !== this.#controller) return;
      const nothingShown = !more && read.length === 0;
      this.#error = {
        page: nothingShown ? "list" : "more",
        view: failedTillRead(
          error,
          nothingShown ? "find_page.load_failed" : "find_page.more_failed",
        ),
        through: this.#asking!,
      };
      if (nothingShown) {
        this.#rows = [];
        this.#more = false;
      }
    } finally {
      if (controller === this.#controller) {
        this.#loading = false;
        this.#asking = null;
        this.host.requestUpdate();
      }
    }
    if (this.#error?.page === "more") void this.#prepareRetry();
    const answered = read.at(-1);
    if (answered === undefined) return;
    const pageRowFocused =
      this.host.shadowRoot?.activeElement?.matches("[data-page-row], [data-owed-retry]") === true;
    const shown = new Set(more ? this.#rows.map((row) => row.workingOrderId) : []);
    const added: BillRow[] = [];
    /** Bills on pages past those shown before, which the focus moves to. */
    const further = new Set<string>();
    for (const [index, result] of read.entries())
      for (const row of result.rows) {
        if (shown.has(row.workingOrderId)) continue;
        shown.add(row.workingOrderId);
        added.push(row);
        if (first + index > this.#page) further.add(row.workingOrderId);
      }
    this.#rows = [...(more ? this.#rows : []), ...added];
    this.#page = first + read.length - 1;
    this.#total = answered.total;
    this.#more = (this.#page + 1) * answered.pageSize < answered.total;
    if (pageRowFocused) void this.#focusAfterPage(further);
  }
  /** Show more pressed while the bills shown are read again adds its page to that read. */
  #showMore(): void {
    if (this.#asking === null) {
      void this.load(true);
      return;
    }
    this.#asking++;
    this.#loading = true;
    this.host.requestUpdate();
  }
  async #prepareRetry(): Promise<void> {
    const focused = this.host.shadowRoot?.activeElement?.hasAttribute("data-owed-more");
    await this.host.updateComplete;
    const retry = this.host.renderRoot.querySelector<HTMLElement>(
      ".sheet-more [data-first-read-retry]",
    );
    if (!retry) return;
    // The sheet's Home, End and arrow keys visit only menu items.
    retry.role = "menuitem";
    retry.dataset.owedRetry = "";
    if (focused) retry.focus();
    retry.closest(".sheet-more")?.scrollIntoView({ block: "nearest" });
  }
  async #focusAfterPage(added: Set<string>): Promise<void> {
    await this.host.updateComplete;
    const menu = this.host.renderRoot.querySelector<HTMLElement>(
      '[data-sheet="owed-strip"] [role="menu"]',
    );
    if (!menu) return;
    const bills = [...menu.querySelectorAll<HTMLButtonElement>("[data-bill]")];
    const target =
      bills.find((bill) => added.has(bill.dataset.bill!)) ??
      menu.querySelector<HTMLButtonElement>("[data-page-row]") ??
      bills.at(-1);
    if (!target) return;
    // A busy till disables every bill, and a disabled one cannot take focus.
    (target.disabled ? menu : target).focus();
  }
  render(timeZone: string) {
    const error = this.#error;
    if (error?.page === "list")
      return html`<section class="strip-error" data-owed-error>
        <h2>${label("unpaid_and_counter_orders")}</h2>
        ${firstReadNotice(error.view, () => this.load(), true)}
      </section>`;
    if (this.#rows.length === 0) return nothing;
    const owed = this.#rows.filter((row) => row.partyId !== null);
    const counter = this.#rows.filter((row) => row.partyId === null);
    const failed = error?.page === "more";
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
                  this.host.busy,
                  () => this.open(row.copiedCollection ? { row, timeZone } : { row }),
                  { bill: row.workingOrderId },
                ),
              )}
            </div>
          </div>`;
    return findBillStrip({
      name: "owed-strip",
      opensBelow: true,
      title: countText(this.#total, "find_page.bills_open", "find_page.bills_open_one"),
      detail: billLines(this.#rows[0]!, timeZone).strip,
      sheetLabel: label("unpaid_and_counter_orders"),
      rows: html`<div role="menu" tabindex="-1" aria-label=${label("unpaid_and_counter_orders")}>
        ${group(owed, false, t("find_bill.unpaid"))}${group(counter, true, label("counter_orders"))}
        ${
          failed
            ? html`<div class="sheet-more" data-keep-open>
                ${firstReadNotice(error.view, () => this.load(true, error.through), true, this.#loading)}
              </div>`
            : this.#more
              ? findBillPageRow({ loading: this.#loading, read: () => this.#showMore() })
              : nothing
        }
      </div>`,
    });
  }
}
