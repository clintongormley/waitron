import { html, nothing } from "lit";
import type { DraftPreview } from "../api/drafts-api.js";
import type { PartyBill } from "../api/floor-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import { linesCurrent, savedSetMenuBill, type SavedSetMenuBill } from "../state/bill-lines.js";
import {
  TableDraftPreview,
  draftPreviewAuthority,
  type Held,
} from "../state/table-draft-preview.js";
import {
  billMenusByKind,
  namedBillMenus,
  setMenuOrder,
  type NamedBillMenu,
  tableSetMenuBill,
  type TableSetMenuBill,
} from "../state/table-set-menu-bill.js";
import { toDraftLineInput } from "../state/draft-lines.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import { t } from "../i18n/t.js";
import type { SetMenuDiscountChoice } from "./table-set-menu-discount.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

interface TableOrderSetMenuOptions {
  readonly host: TillTableOrderScreen;
  readonly shownBill: PartyBill | undefined;
  draftLines(): readonly OrderLine[];
  sendOrder(lines: readonly OrderLine[]): OrderLine[];
  held(): Held | undefined;
  nameForLine(line: TabLine): string;
  adjustable(): boolean;
}

export class TableOrderSetMenuDisplay {
  constructor(private readonly options: TableOrderSetMenuOptions) {}

  #bill?: TableSetMenuBill;
  /** The bill's total with its unsent dishes from the set-menu bill or the box's quote; the box
   * takes a whole-bill discount off unsent dishes too, which their own prices do not show. */
  #quotedBill?: Pick<TableSetMenuBill, "total" | "savedTotal">;
  #quotedDiscounts?: DraftPreview["discounts"];
  /** False while set menus or discounts could reprice the New order and the box's price is not in. */
  #risePriced = true;
  /** Pay shows no amount while {@link #risePriced} is false on an open bill the box can price: the
   * till's own figure could be wrong, and Pay is quiet while unsent dishes wait. */
  #payPending = false;
  #savedSetMenuBill?: SavedSetMenuBill;
  readonly #draftPreview = new TableDraftPreview(() => this.options.host.requestUpdate());

  get bill() {
    return this.#bill;
  }

  get quotedBill() {
    return this.#quotedBill;
  }

  get quotedDiscounts() {
    return this.#quotedDiscounts;
  }

  get risePriced() {
    return this.#risePriced;
  }

  get payPending() {
    return this.#payPending;
  }

  get courseNames() {
    return Object.fromEntries(this.options.host.courses.map(({ id, name }) => [id, name]));
  }

  #previewLines(draft: readonly OrderLine[]) {
    const held = this.options.held();
    if (draft.length < 2 || draft.some((line) => line.draftLineId === undefined)) return { held };
    const ordered = this.options.sendOrder(draft);
    if (ordered.every((line, index) => line === draft[index])) return { held };
    return { held, ordered: ordered.map(toDraftLineInput) };
  }

  refresh(): void {
    const { host } = this.options;
    const bill = this.options.shownBill;
    const draft = this.options.draftLines();
    const kinds = setMenuOrder(host.menus);
    const possible =
      kinds.length > 0 ||
      host.setMenuCopies.length > 0 ||
      (bill?.setMenus?.copies.length ?? 0) > 0 ||
      draft.some(({ setMenuId }) => setMenuId !== undefined);
    const priced = possible || (bill?.discounts ?? []).length > 0;
    this.#draftPreview.follow(
      priced && !host.loading && host.isConnected
        ? draftPreviewAuthority({
            api: host.api,
            closedOrder: host.closedOrder,
            bill,
            linesRevision: host.revision,
            visit: host.serviceVisit,
            draftCount: draft.length,
            edit: host.billEdit,
            routingRevision: host.routingRevision,
            others: host.otherDrafts,
            ...this.#previewLines(draft),
          })
        : undefined,
    );
    const saved = (this.#savedSetMenuBill = savedSetMenuBill(this.#savedSetMenuBill, bill, host));
    const quote = this.#draftPreview.quote;
    this.#risePriced = !priced || quote !== undefined;
    this.#payPending = !this.#risePriced && host.api !== undefined && bill?.status === "open";
    this.#bill =
      saved !== undefined &&
      (saved.bill.setMenus !== undefined || (possible && quote !== undefined))
        ? tableSetMenuBill(saved.bill, saved.lines, draft, quote, kinds, (line) =>
            this.options.nameForLine(line),
          )
        : undefined;
    this.#quotedDiscounts = saved === undefined ? undefined : quote?.discounts;
    this.#quotedBill =
      this.#bill ??
      (saved === undefined || quote === undefined
        ? undefined
        : { total: quote.total, savedTotal: saved.bill.total });
  }

  estimateNotice() {
    return this.#bill?.menus.length === 0 && !this.#bill.exact
      ? html`<p data-not-cheapest>${t("set_menu.none_maybe_cheaper")}</p>`
      : nothing;
  }

  get namedSavedMenus(): readonly NamedBillMenu[] {
    const saved = this.#bill?.menus.filter((menu) => menu.saved) ?? [];
    return [...billMenusByKind(saved).values()].flatMap(namedBillMenus);
  }

  discountsAvailable(store: WorkingOrderStore | null): readonly SetMenuDiscountChoice[] {
    const { host, shownBill } = this.options;
    if (
      !this.options.adjustable() ||
      !host.orderingAllowed ||
      shownBill === undefined ||
      !linesCurrent(shownBill, host) ||
      store?.editsLocked ||
      store?.sending ||
      host.busy ||
      host.groupCommandBusy
    )
      return [];
    const choices = this.namedSavedMenus;
    if (choices.length === 0) return [];
    // A draft quote can regroup dishes before Send. Name the dishes in the saved discount target.
    const saved = tableSetMenuBill(shownBill, host.lines, [], undefined, [], (line) =>
      this.options.nameForLine(line),
    );
    const descriptions = new Map(
      saved.menus.map(({ key, places }) => [
        key,
        [
          ...new Set(
            places.flatMap(({ dishes }) =>
              dishes.filter(({ cancelled }) => !cancelled).map(({ name }) => name),
            ),
          ),
        ].join(" · "),
      ]),
    );
    return choices.map((choice) => ({
      ...choice,
      description: descriptions.get(choice.menu.key) ?? "",
    }));
  }

  reset(): void {
    this.#savedSetMenuBill = undefined;
  }

  disconnect(): void {
    this.#draftPreview.follow();
  }

  retryQuote(): void {
    this.#draftPreview.askAgain();
  }
}
