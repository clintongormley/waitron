import type {
  ChangeLineDetail,
  LinesIndex,
  TillTableOrderScreen,
} from "./till-table-order-screen.js";
import { sentMenuDishes } from "../state/set-menus.js";
import type { CancelItemDetail } from "./item-cancellation.js";
import type { PartyAllergyRead } from "@waitron/module";
import { allergyGuestWho } from "../widgets/party-allergy-mark.js";
import { DraftStore } from "../state/draft-sync.js";
import type { TillApi } from "../api/client.js";
import type { LeaveReason, WtDialog } from "@waitron/ui";
import { type LitElement, type TemplateResult, html, nothing } from "lit";
import { trackDialog } from "../widgets/track-dialog.js";
import { keyed } from "lit/directives/keyed.js";
import type { SentLineInfo } from "../widgets/sent-orders.js";
import { sentPanel, type SentSlice } from "../state/sent-panel.js";
import { type SentWindowCount, partlyServed, sentWindowShare } from "../state/sent-window.js";
import {
  allowsChangeAfterSending,
  compareDecimal,
  decimal,
  multiplyDecimal,
  type BillSetMenuState,
} from "@waitron/shared";
import { t } from "../i18n/t.js";
import { trimQuantity } from "../widgets/dish-format.js";
import type { WorkingOrderStore, OrderLine } from "../state/working-order.js";
import {
  sentChoices,
  type SentLineAction,
  type SentOffers,
  sentDishSheet,
  sentPartStep,
  sentSliceState,
  servedOfText,
} from "../widgets/sent-dish-sheet.js";
import { offeredListsOf, toWireModifiers } from "../state/order-line.js";
import type {
  ModifierChangeDetail,
  ModifierConfirmDetail,
  TillModifierPicker,
} from "../widgets/modifier-picker.js";
import { sameOptionSelections } from "../state/held-options.js";
import { SentChangeFlow } from "./sent-change-flow.js";
import {
  type SentChangeSeed,
  sentChangeSeedOf,
  storedSentFacts,
} from "../state/sent-change-seed.js";
import { cancelAmounts, isStarted, lineAdjustTarget, rowAdjustTarget } from "../state/adjust-target.js";
import type { PartyBill } from "../api/floor-api.js";
import type { OrderLinePatch } from "../api/orders-api.js";
import type {
  CurrentOrderGroup,
  CurrentOrderRow,
  CurrentOrders,
  TabLine,
} from "../api/kitchen-api.js";
import type { TillProduct } from "../api/menu-api.js";
import type { AdjustTarget } from "../widgets/adjustment-dialog.js";
import {
  type SentRowPortionKey,
  sentPortionsApart,
  sentSliceNotPrinted,
  sentRowPortionKey,
} from "../state/portion-groups.js";
import { type SentRow, formsOneSentRow } from "../state/sent-sections.js";

function findSlice(
  slices: readonly SentSlice[],
  kind: SentSlice["kind"],
  workingOrderId: string,
  lineId: string,
): SentSlice | undefined {
  return slices.find(
    (slice) =>
      slice.kind === kind &&
      slice.row.lineId === lineId &&
      slice.row.workingOrderId === workingOrderId,
  );
}

export function stationAllowsChange(row: TabLine): boolean {
  return (
    row.changesAfterSending === null ||
    allowsChangeAfterSending(row.changesAfterSending, row.firedAt !== null)
  );
}

export interface SentLinePending {
  info: SentLineInfo;
  api: TillApi | undefined;
  partyId: string | null;
  billId: string | undefined;
  visit: number;
}

interface SentDishesOptions {
  host: Pick<
    TillTableOrderScreen,
    | "addController"
    | "api"
    | "billEdit"
    | "bills"
    | "busy"
    | "changeRefusal"
    | "currentOrders"
    | "currentOrdersUnread"
    | "groupCommandBusy"
    | "groups"
    | "isConnected"
    | "lines"
    | "now"
    | "orderId"
    | "party"
    | "removeController"
    | "renderRoot"
    | "requestUpdate"
    | "revision"
    | "serviceVisit"
    | "stations"
    | "updateComplete"
  >;
  sentLinePending: SentLinePending | null;
  sentWindow: SentLinePending | null;
  sentStationAsking: SentLinePending | null;
  sentPart: { pending: SentLinePending; action: "void" | "comp" } | null;
  sentChange: { pending: SentLinePending; detail: ModifierChangeDetail } | null;
  sentChangeRefused: {
    pending: SentLinePending;
    message: string;
    selection: ModifierConfirmDetail;
  } | null;
  sentChangeOvertaken: SentLinePending | null;
  draftStore(): WorkingOrderStore | null;
  shownBill(): PartyBill | undefined;
  linesIndex(): LinesIndex;
  liveProduct(line: TabLine): TillProduct | undefined;
  nameForLine(line: TabLine): string;
  setMenus(): BillSetMenuState | undefined;
  allergy(): PartyAllergyRead["snapshot"] | null;
  unprintedLineIds(): ReadonlySet<string>;
  adjustName(line: TabLine): string;
  displayQty(quantity: string): string;
  requestUnserve(
    row: CurrentOrderRow,
    shown: SentWindowCount,
    members?: readonly CurrentOrderRow[],
  ): void;
  openRecalled(store: WorkingOrderStore, line: OrderLine): void;
  dispatch(
    type:
      | "recall-line"
      | "change-line"
      | "change-refusal-taken"
      | "fire-held-line"
      | "adjust"
      | "cancel-item"
      | "move-station",
    detail: unknown,
  ): void;
}

export class TableOrderSentDishes {
  readonly #change: SentChangeFlow<SentLinePending>;

  get #host() {
    return this.options.host;
  }

  constructor(private readonly options: SentDishesOptions) {
    this.#change = new SentChangeFlow(options.host, {
      where: () => ({ billId: this.#host.orderId, store: this.options.draftStore() }),
      pending: () => this.options.sentLinePending,
      blocked: () => this.#host.busy || this.#host.groupCommandBusy,
      members: () => this.#sentLineMembers(),
      lines: (members) => this.#sentChangeLines(members),
      children: () => this.options.linesIndex().children,
      live: (line) => this.options.liveProduct(line),
      nameOf: (line) => this.options.nameForLine(line),
      bills: () => this.#host.bills,
      setMenuDishes: () => this.#menuDishes(),
      focus: (...selectors) => this.#focusOpenSentRow(...selectors),
      openWindow: (pending) => this.#openSentWindow(pending),
      cancelStarted: (pending) => this.#actOnSentLine(pending, "void-kitchen-started"),
      dispatch: (detail) => this.options.dispatch("recall-line", detail),
      sheetOpen: (lineId) =>
        this.#host.renderRoot
          .querySelector("till-sent-orders")
          ?.openMore(lineId)
          ?.hasAttribute("data-open") === true,
      letGo: (pending, lineId) => {
        this.#host.renderRoot.querySelector("till-sent-orders")?.openMore(lineId)?.hide();
        if (this.options.sentLinePending === pending) this.options.sentLinePending = null;
      },
    });
  }

  /** Each line's last Change dish sent, kept so a refusal of it can reopen its window as it was
   * left. By line, as changes to two dishes can be out at once and either may be refused. */
  readonly #sentChangeAttempts = new Map<
    number,
    {
      pending: SentLinePending;
      selection: ModifierConfirmDetail;
    }
  >();
  /** The product and selection the open Sent window's fields started from, and its dishes' counts. */
  #sentChangeSeed?: SentChangeSeed<SentLinePending>;
  readonly #beforeSentLineClose = (reason: LeaveReason): Promise<boolean> =>
    this.#host.renderRoot
      .querySelector<TillModifierPicker>("[data-sent-change-fields]")
      ?.requestLeave(reason) ?? Promise.resolve(true);

  prepare(changeRefusalChanged: boolean): void {
    if (changeRefusalChanged) this.#reopenRefusedChange();
    if (this.options.sentLinePending !== null && this.#sentLine() === undefined)
      this.options.sentLinePending = null;
    const pending = this.options.sentLinePending;
    const refused = this.options.sentChangeRefused;
    if (refused !== null && refused.pending !== pending) this.options.sentChangeRefused = null;
    if (this.options.sentChangeOvertaken !== pending) this.options.sentChangeOvertaken = null;
  }

  follow(): void {
    this.#followSentPart();
    this.#followSentChange();
    this.#change.openRecalled(this.#host.groupCommandBusy, this.options.openRecalled);
    this.#change.follow(this.#host.renderRoot);
  }

  holdOpenLineId(): string | undefined {
    // The app's command ends a render after its answer, which must not close the sheet.
    const pending = this.options.sentLinePending;
    return this.#change.of(pending) ? pending!.info.lineId : undefined;
  }

  lineClosed(event: Event): void {
    event.stopPropagation();
    const pending = this.options.sentLinePending;
    if (this.options.sentWindow !== pending && !this.#change.of(pending)?.busy)
      this.options.sentLinePending = null;
    this.options.sentStationAsking = null;
  }

  lineInfo(event: CustomEvent<SentLineInfo>): void {
    event.stopPropagation();
    if (!this.#host.isConnected || this.#host.busy || this.#host.groupCommandBusy) return;
    this.options.sentLinePending = {
      info: event.detail,
      api: this.#host.api,
      partyId: this.#host.party?.id ?? null,
      billId: this.#host.orderId,
      visit: this.#host.serviceVisit,
    };
  }

  sendingWords(): string {
    return this.#change.sendingWords();
  }

  /** Once the which-part step's action may no longer take either part, goes back to the dish's
   * actions for good, as the step's Back does; focus that was in the step moves with it. */
  #followSentPart(): void {
    const asked = this.options.sentPart;
    if (asked === null) return;
    const members =
      asked.pending === this.options.sentLinePending ? this.#sentLineMembers() : undefined;
    const offers = members?.[0] === undefined ? undefined : this.#sentOffers(members).offers;
    if (offers?.[asked.action] && offers[`${asked.action}Served`]) return;
    this.options.sentPart = null;
    const panel = this.#host.renderRoot.querySelector<LitElement>("till-sent-orders");
    const active = panel?.shadowRoot?.activeElement;
    if (offers !== undefined && active?.closest("li[data-open]")?.querySelector("[data-sent-part]"))
      this.#focusOpenSentRow(
        `[data-sent-line-${asked.action}]`,
        "[data-sent-action]:not([disabled])",
      );
  }

  /** Keeps the open Sent window's fields on the dish as it is stored. Once the dish can no longer be
   * changed, or its stored facts change, what the fields staged is thrown away and they start again
   * from the dish as it is then. `follow()` runs last in the screen's `willUpdate`, when
   * everything this check reads is current. */
  #followSentChange(): void {
    const seed = this.#sentChangeSeed;
    if (this.options.sentChange === null && seed === undefined) return;
    const pending = this.options.sentLinePending;
    const members = pending === null ? undefined : this.#sentLineMembers();
    const lines = members === undefined ? undefined : this.#sentChangeLines(members);
    if (lines !== undefined && seed?.pending === pending) {
      if (seed.stored === storedSentFacts(lines, this.options.linesIndex().children)) return;
      if (this.#sentChangeHeld(pending!)) this.options.sentChangeOvertaken = pending;
      this.options.sentChangeRefused = null;
    }
    this.options.sentChange = null;
    this.#sentChangeSeed = undefined;
  }

  #stationsAllowChange(line: TabLine): boolean {
    return (
      stationAllowsChange(line) && !this.options.linesIndex().extraForbidsChange.has(line.lineNo)
    );
  }

  /** The dish line of each member a Sent window can change, or undefined when it is read-only. */
  #sentChangeLines(members: readonly SentSlice[]): TabLine[] | undefined {
    const zero = decimal("0");
    if (
      members.some(
        (member) =>
          (member.kind !== "held" && member.kind !== "fired") ||
          compareDecimal(decimal(member.row.servedQuantity), zero) > 0,
      )
    )
      return;
    const lines = members.map((member) => this.#sentOrderLine(member));
    if (lines.some((line) => line === undefined)) return;
    const editable = (line: TabLine) =>
      this.options.liveProduct(line) !== undefined && this.#stationsAllowChange(line);
    return (lines as TabLine[]).every(editable) ? (lines as TabLine[]) : undefined;
  }

  #sentChangeSeedFor(
    pending: SentLinePending,
    lines: readonly TabLine[],
  ): SentChangeSeed<SentLinePending> {
    if (this.#sentChangeSeed?.pending !== pending)
      this.#sentChangeSeed = sentChangeSeedOf(pending, lines, {
        children: this.options.linesIndex().children,
        live: this.options.liveProduct(lines[0]!)!,
        nameOf: (line) => this.options.nameForLine(line),
      });
    return this.#sentChangeSeed;
  }

  #sentLine(): SentSlice | undefined {
    return this.#sentLineMembers()?.[0];
  }

  #sentSlicesRead?: { orders: CurrentOrders; billId: string; slices: SentSlice[] };

  /** Every row Sent lists now, as its own slice; worked out once per read and bill. */
  #sentSlices(orders: CurrentOrders): SentSlice[] {
    const billId = this.#host.orderId ?? "";
    const read = this.#sentSlicesRead;
    if (read?.orders === orders && read.billId === billId) return read.slices;
    const model = sentPanel(orders, billId);
    const slices = [...model.served, ...model.fired, ...model.held.flatMap((group) => group.rows)];
    this.#sentSlicesRead = { orders, billId, slices };
    return slices;
  }

  /** The portions the open sheet speaks for, by line number: the row's one slice, or every member
   * of a grouped row while they all still show as that one row. */
  #sentLineMembers(): SentSlice[] | undefined {
    const info = this.#sentLineInfo();
    return info && this.#sentPortions(info);
  }

  /** What Not served takes back: the sheet's own portions when they are served, else the served
   * portions its row joins to them, while they are still the same dish. */
  #sentTakeBack(
    members: readonly SentSlice[] | undefined = this.#sentLineMembers(),
  ): readonly SentSlice[] | undefined {
    const info = this.#sentLineInfo();
    if (members === undefined || info === undefined) return;
    if (members[0]!.kind === "served") return members;
    const served = this.#sentPortions(info, true);
    if (served === undefined) return;
    if (members.length === 1 && served.length === 1 && members[0]!.row === served[0]!.row)
      return served;
    return formsOneSentRow(members, this.#sentPortionKey(), served) ? served : undefined;
  }

  /** The served portions the sheet's row joins to other lines, for Cancel and Discount to take alone;
   * `served` is {@link #sentTakeBack}'s answer for `members`. */
  #sentServedApart(
    members: readonly SentSlice[] | undefined,
    served: readonly SentSlice[] | undefined,
  ): readonly SentSlice[] | undefined {
    return served?.some((slice) => members!.some((member) => member.row === slice.row))
      ? undefined
      : served;
  }

  #sentLineInfo(): SentLineInfo | undefined {
    const pending = this.options.sentLinePending;
    if (
      pending === null ||
      this.#host.currentOrders === null ||
      this.#host.currentOrdersUnread ||
      pending.api !== this.#host.api ||
      pending.partyId !== (this.#host.party?.id ?? null) ||
      pending.billId !== this.#host.orderId ||
      pending.visit !== this.#host.serviceVisit
    )
      return;
    return pending.info;
  }

  #sentMenuDishes?: {
    setMenus: BillSetMenuState | undefined;
    dishes: ReturnType<typeof sentMenuDishes>;
  };

  #menuDishes(): ReturnType<typeof sentMenuDishes> {
    const setMenus = this.options.setMenus();
    let cached = this.#sentMenuDishes;
    if (cached === undefined || cached.setMenus !== setMenus)
      cached = this.#sentMenuDishes = { setMenus, dishes: sentMenuDishes(setMenus) };
    return cached.dishes;
  }

  /** {@link sentRowPortionKey} as the sent rows draw it once the bill's lines and current orders
   * agree, with each portion's allergy and set menu. */
  #sentPortionKey(): (slice: SentSlice) => SentRowPortionKey | null {
    const shown = sentPortionsApart(this.options.allergy(), this.#menuDishes());
    return (slice) =>
      sentRowPortionKey(
        slice,
        this.#host.lines,
        shown(slice),
        sentSliceNotPrinted(slice, this.options.unprintedLineIds()),
      );
  }

  /** The slices `info` names, or its served ones, by line number, while all are identical portions. */
  #sentPortions(info: SentLineInfo, served = false): SentSlice[] | undefined {
    const lineIds = served ? info.servedLineIds : (info.lineIds ?? [info.lineId]);
    if (lineIds === undefined) return;
    const slices = this.#sentSlices(this.#host.currentOrders!);
    const members: SentSlice[] = [];
    for (const lineId of lineIds) {
      const member = findSlice(slices, served ? "served" : info.kind, info.workingOrderId, lineId);
      if (member === undefined) return;
      members.push(member);
    }
    members.sort((a, b) => a.row.lineNo - b.row.lineNo);
    return formsOneSentRow(members, this.#sentPortionKey()) ? members : undefined;
  }

  #unserveFromSentLine(pending: SentLinePending | null, asked = false): void {
    if (
      pending === null ||
      pending !== this.options.sentLinePending ||
      !this.#host.isConnected ||
      this.#host.busy ||
      this.#host.groupCommandBusy
    )
      return;
    if (!asked && this.#sentChangeHeld(pending)) {
      this.#askSentChangeLeave(() => this.#unserveFromSentLine(pending, true));
      return;
    }
    const own = this.#sentLineMembers();
    const members = this.#sentTakeBack(own);
    if (
      members === undefined ||
      members.some((slice) => slice.kind !== "served" || !this.billOpen(slice.row))
    )
      return;
    this.options.sentLinePending = null;
    this.#host.renderRoot.querySelector<WtDialog>("[data-sent-line-dialog]")!.closeAfter("saved");
    this.options.requestUnserve(
      members[0]!.row,
      sentWindowShare(own!, members),
      members.length === 1 ? undefined : members.map((member) => member.row),
    );
  }

  #changeSentLine(pending: SentLinePending, detail: ModifierConfirmDetail): boolean {
    if (
      pending !== this.options.sentLinePending ||
      !this.#host.isConnected ||
      this.#host.busy ||
      this.#host.groupCommandBusy
    )
      return false;
    const members = this.#sentLineMembers();
    const lines = members === undefined ? undefined : this.#sentChangeLines(members);
    const seed = this.#sentChangeSeed;
    if (lines === undefined || seed?.pending !== pending) return false;
    const total = multiplyDecimal(
      decimal(members![0]!.row.quantity),
      decimal(String(members!.length)),
    );
    const [line, ...others] = [...lines].sort((a, b) => a.lineNo - b.lineNo) as [
      TabLine,
      ...TabLine[],
    ];
    const offered = offeredListsOf(seed.product);
    const patch: OrderLinePatch = {
      note: detail.note ?? null,
      portionLineNos: others.map((other) => other.lineNo),
      // Staff reach the window only through The kitchen can change it, or a refusal reopening it.
      kitchenAgreed: true,
    };
    // The server takes a row's total only as digits, so "3.0" goes as "3".
    const quantity = detail.quantity === undefined ? undefined : trimQuantity(detail.quantity);
    if (quantity !== undefined && compareDecimal(decimal(quantity), total) !== 0)
      patch.quantity = quantity;
    const options = detail.options ?? [];
    if (
      offered.some((entry) => entry.kind === "options") &&
      !sameOptionSelections(options, seed.selection.options ?? [])
    )
      patch.options = options;
    const extras = toWireModifiers({ extras: detail.extras }).extras ?? [];
    if (offered.some((entry) => entry.kind === "extras")) patch.extras = extras;
    const change: ChangeLineDetail = {
      lineNo: line.lineNo,
      lineName: this.options.nameForLine(line),
      patch,
      revision: this.#host.revision,
      expectedEdit: this.#host.billEdit,
      saleLine: {
        menuItemId: line.menuItemId ?? undefined,
        ...(line.parentProductId === null || line.productId === null
          ? {}
          : { variantId: line.productId }),
        quantity: quantity ?? line.quantity,
        options,
        extras,
        ...(detail.note ? { note: detail.note } : {}),
      },
    };
    this.#sentChangeAttempts.set(line.lineNo, { pending, selection: detail });
    this.options.sentLinePending = null;
    this.#host.renderRoot.querySelector<WtDialog>("[data-sent-line-dialog]")!.closeAfter("saved");
    this.options.dispatch("change-line", change);
    return true;
  }

  /** Reopens the window of the Change dish the app says was refused, and tells the app whether it
   * did: while another window is open, the change was not sent from here, or Sent does not show the
   * dish, the app's banner says it instead. Either way the app then drops it, so a screen drawn
   * afresh never says it again. */
  #reopenRefusedChange(): void {
    const refusal = this.#host.changeRefusal;
    if (refusal === null) return;
    const attempt = this.#sentChangeAttempts.get(refusal.lineNo);
    this.#sentChangeAttempts.delete(refusal.lineNo);
    let shown = false;
    if (attempt !== undefined && this.options.sentLinePending === null) {
      const pending = { ...attempt.pending };
      this.options.sentLinePending = this.options.sentWindow = pending;
      shown = this.#sentLine() !== undefined;
      if (shown)
        this.options.sentChangeRefused = {
          pending,
          message: refusal.message,
          selection: attempt.selection,
        };
      else this.options.sentLinePending = null;
    }
    this.options.dispatch("change-refusal-taken", { refusal, shown });
  }

  #sentChangeHeld(pending: SentLinePending): boolean {
    return this.options.sentChange?.pending === pending && this.options.sentChange.detail.changed;
  }

  /** Asks the window's leave question, as Close does, and runs `act` only on Discard. */
  #askSentChangeLeave(act: () => void): void {
    const picker = this.#host.renderRoot.querySelector<TillModifierPicker>(
      "[data-sent-change-fields]",
    );
    if (picker === null) return;
    void picker.requestLeave("navigation").then((leave) => {
      if (leave) act();
    });
  }

  billOpen(row: CurrentOrderRow): boolean {
    const bill = this.#host.bills.find((bill) => bill.workingOrderId === row.workingOrderId);
    return row.billStatus === "open" && (bill === undefined || bill.status === "open");
  }

  #sentOrderLine(slice: SentSlice): TabLine | undefined {
    if (
      !this.billOpen(slice.row) ||
      this.options.draftStore()?.editsLocked ||
      this.options.draftStore()?.sending
    )
      return;
    const line = this.options.linesIndex().byNo.get(slice.row.lineNo);
    return line?.id === slice.row.lineId && line.parentLineNo == null ? line : undefined;
  }

  #canMoveSent(slice: SentSlice): boolean {
    const store = this.options.draftStore();
    const locked = store instanceof DraftStore ? store.compositionLocked : store?.editsLocked;
    const line = this.#host.lines.find((line) => line.id === slice.row.lineId);
    const bill = this.#host.bills.find((bill) => bill.workingOrderId === slice.row.workingOrderId);
    return (
      slice.kind !== "cancelled_charged" &&
      (slice.row.billStatus === "open" || slice.row.billStatus === "placed") &&
      (bill === undefined || bill.status === "open" || bill.status === "placed") &&
      !locked &&
      !store?.sending &&
      (line === undefined ||
        (line.lineNo === slice.row.lineNo &&
          line.parentLineNo == null &&
          line.movable &&
          !isStarted(line))) &&
      slice.row.kitchen?.movable === true &&
      slice.row.kitchen.state === "queued"
    );
  }

  #canFireSent(slice: SentSlice): boolean {
    if (slice.kind !== "held") return false;
    const group = this.#host.currentOrders?.groups.find((group) =>
      group.rows.some((row) => row.lineId === slice.row.lineId),
    );
    return (
      group !== undefined &&
      this.#host.groups.find((known) => known.id === group.id)?.state !== "fired"
    );
  }

  #canVoidSent(slice: SentSlice): boolean {
    const store = this.options.draftStore();
    const locked = store instanceof DraftStore ? store.compositionLocked : store?.editsLocked;
    const bill = this.#host.bills.find((bill) => bill.workingOrderId === slice.row.workingOrderId);
    return (
      slice.kind !== "cancelled_charged" &&
      !(
        slice.kind === "served" &&
        (slice.row.billStatus === "settled" || bill?.status === "settled")
      ) &&
      slice.row.billStatus !== "abandoned" &&
      bill?.status !== "abandoned" &&
      !locked &&
      !this.options.draftStore()?.sending
    );
  }

  /** What Discount… takes off the open sent dish and its priced extras; undefined when it may not be
   * discounted or nothing on it still costs anything. A count of the cancelled portions comps
   * exactly those: the server's split moves cancelled portions first (`splitLineServiceState`).
   * A grouped cancelled row comps whole only, as the server takes part of a row from its portions
   * not cancelled (`takenPortions`). */
  #sentCompTarget(members: readonly SentSlice[]): AdjustTarget | undefined {
    const lines = members.map((member) => this.#sentOrderLine(member));
    const line = lines[0];
    if (line === undefined || lines.some((one) => one === undefined)) return;
    const zero = decimal("0");
    const priced = (target: AdjustTarget) => compareDecimal(decimal(target.total), zero) > 0;
    const target =
      members.length > 1
        ? rowAdjustTarget(
            lines as TabLine[],
            this.#host.lines,
            this.options.adjustName(line),
            (extra) => this.options.adjustName(extra),
          )
        : lineAdjustTarget(line, this.#host.lines, this.options.adjustName(line));
    if (!priced(target)) return;
    target.extras =
      members.length > 1
        ? target.extras!.filter(priced)
        : this.#host.lines
            .filter((row) => row.parentLineNo === line.lineNo)
            .map((row) => lineAdjustTarget(row, this.#host.lines, this.options.adjustName(row)))
            .filter(priced);
    const slice = members[0]!;
    if (slice.kind === "cancelled_charged") {
      if (members.length > 1) target.unitTotal = null;
      else if (
        target.unitTotal !== null &&
        compareDecimal(decimal(slice.quantity), decimal(target.quantity!)) < 0
      )
        target.startCount = slice.quantity;
    }
    return target;
  }

  #actOnSentLine(
    pending: SentLinePending | null,
    action: SentLineAction | "void-kitchen-started",
    asked = false,
  ): void {
    if (
      pending === null ||
      pending !== this.options.sentLinePending ||
      !this.#host.isConnected ||
      this.#host.busy ||
      this.#host.groupCommandBusy ||
      this.options.sentStationAsking !== null
    )
      return;
    if (!asked && this.#sentChangeHeld(pending)) {
      this.#askSentChangeLeave(() => this.#actOnSentLine(pending, action, true));
      return;
    }
    const apart = action === "void-served" || action === "comp-served";
    const started = action === "void-kitchen-started";
    const own = this.#sentLineMembers();
    const members = apart ? this.#sentServedApart(own, this.#sentTakeBack(own)) : own;
    const slice = members?.[0];
    if (apart) action = action === "void-served" ? "void" : "comp";
    else if (started) action = "void";
    if (
      members === undefined ||
      slice === undefined ||
      (action === "fire" && !members.every((member) => this.#canFireSent(member))) ||
      (action === "station" && !members.every((member) => this.#canMoveSent(member))) ||
      (action === "void" && !this.#canVoidSent(slice)) ||
      (action === "comp" && this.#sentCompTarget(members) === undefined)
    )
      return;
    // Move to station… keeps the sheet until its step takes over from it.
    if (action !== "station") this.options.sentLinePending = null;
    this.#host.renderRoot.querySelector<WtDialog>("[data-sent-line-dialog]")!.closeAfter("saved");
    const lineIds =
      members.length > 1 ? { lineIds: members.map((member) => member.row.lineId) } : {};
    if (action === "fire")
      this.options.dispatch("fire-held-line", { lineId: slice.row.lineId, ...lineIds });
    else if (action === "comp")
      this.options.dispatch("adjust", { kind: "comp", target: this.#sentCompTarget(members)! });
    else if (action === "void") {
      const dishes = members.map((member) => this.#sentOrderLine(member));
      const bill = this.options.shownBill();
      this.options.dispatch("cancel-item", {
        lineId: slice.row.lineId,
        ...lineIds,
        ...(started ? { preparationStarted: true } : {}),
        // The bill's discounts and set menus are known only at the lines' revision.
        ...(bill?.revision === this.#host.revision && dishes.every((dish) => dish !== undefined)
          ? { amounts: cancelAmounts(dishes, this.#host.lines, bill) }
          : {}),
      } satisfies CancelItemDetail);
    } else {
      this.options.sentStationAsking = pending;
      this.options.dispatch("move-station", {
        workingOrderId: slice.row.workingOrderId,
        lineId: slice.row.lineId,
        ...lineIds,
        name: slice.row.name,
        stationId: slice.row.kitchen!.stationId,
        asked: () => this.options.sentLinePending === pending,
        settled: (opened: boolean) => {
          if (!opened && this.options.sentStationAsking === pending)
            this.options.sentStationAsking = null;
        },
      });
    }
  }

  #sentGroup(row: CurrentOrderRow): CurrentOrderGroup | undefined {
    return this.#host.currentOrders?.groups.find((group) =>
      group.rows.some(
        (member) => member.lineId === row.lineId && member.workingOrderId === row.workingOrderId,
      ),
    );
  }

  sheet(row: SentRow, price: string): TemplateResult | typeof nothing {
    const pending = this.options.sentLinePending;
    const members = this.#sentLineMembers();
    const slice = members?.[0];
    const lead = slice?.row;
    if (
      pending === null ||
      lead === undefined ||
      !row.slices.some(
        (each) =>
          each.row.lineId === lead.lineId && each.row.workingOrderId === lead.workingOrderId,
      )
    )
      return nothing;
    const { offers, takeBack, apart } = this.#sentOffers(members!);
    const share = sentWindowShare(members!, takeBack);
    const recall = this.#change.of(pending);
    const asked =
      this.options.sentPart?.pending === pending ? this.options.sentPart.action : undefined;
    // Asked only while the action may still take either part, by the rule `sentChoices` asks by.
    const part =
      asked !== undefined && offers[asked] && offers[asked === "void" ? "voidServed" : "compServed"]
        ? asked
        : undefined;
    return sentDishSheet({
      row: lead,
      line: this.#sentBillLine(lead),
      extraLine: (extra) => this.#sentBillLine(lead, extra),
      group: this.#sentGroup(lead),
      station: this.#host.stations.find((station) => station.id === lead.kitchen?.stationId)?.name,
      quantity: share.quantity,
      price,
      state: sentSliceState(slice!, this.#host.now),
      served: slice!.kind === "fired" || partlyServed(share) ? servedOfText(share) : undefined,
      allergy: allergyGuestWho(this.options.allergy(), {
        kind: "working",
        id: lead.lineId,
      }),
      disabled:
        this.#host.busy ||
        this.#host.groupCommandBusy ||
        this.options.sentStationAsking !== null ||
        recall?.busy === true,
      asking: this.options.sentStationAsking === pending,
      change: this.#change.step(pending, offers),
      choices: sentChoices(
        recall?.busy === true && !recall.ask ? { ...recall.shown, change: "recall" } : offers,
        (action) =>
          action === "unserve"
            ? this.#unserveFromSentLine(pending)
            : action === "change"
              ? this.#change.change(pending, offers.change, offers)
              : this.#actOnSentLine(pending, action),
        (action) => this.#askSentPart(pending, action),
      ),
      part:
        part === undefined || apart === undefined
          ? undefined
          : sentPartStep(
              part,
              members!,
              apart,
              (served) => this.#actOnSentLine(pending, served ? `${part}-served` : part),
              () => this.#askSentPart(pending, undefined, `[data-sent-line-${part}]`),
            ),
    });
  }

  /** What the sheet may offer for the pending dish's `members`; `apart` is the served part a partly
   * served row's Cancel… and Discount… may take alone. */
  #sentOffers(members: readonly SentSlice[]): {
    offers: SentOffers;
    takeBack: readonly SentSlice[] | undefined;
    apart: readonly SentSlice[] | undefined;
  } {
    const takeBack = this.#sentTakeBack(members);
    const apart = this.#sentServedApart(members, takeBack);
    const offers: SentOffers = {
      fire: members.every((member) => this.#canFireSent(member)),
      unserve: takeBack !== undefined && takeBack.every((member) => this.billOpen(member.row)),
      change: this.#change.offer(members) ?? false,
      station: members.every((member) => this.#canMoveSent(member)),
      comp: this.#sentCompTarget(members) !== undefined,
      compServed: apart !== undefined && this.#sentCompTarget(apart) !== undefined,
      void: this.#canVoidSent(members[0]!),
      voidServed: apart !== undefined && this.#canVoidSent(apart[0]!),
    };
    return { offers, takeBack, apart };
  }

  #openSentWindow(pending: SentLinePending): void {
    if (pending !== this.options.sentLinePending || this.#host.busy || this.#host.groupCommandBusy)
      return;
    this.#change.clear();
    this.options.sentWindow = pending;
  }

  /** Asks which part `action` takes, or with none goes back to the dish's actions; then focuses
   * `focus` in the open row. */
  #askSentPart(
    pending: SentLinePending,
    action: "void" | "comp" | undefined,
    focus = "[data-sent-part]",
  ): void {
    if (pending !== this.options.sentLinePending || this.#host.busy || this.#host.groupCommandBusy)
      return;
    this.options.sentPart = action === undefined ? null : { pending, action };
    this.#focusOpenSentRow(focus);
  }

  /** Once drawn, focuses the first of `selectors` found in the open sent row. */
  #focusOpenSentRow(...selectors: string[]): void {
    void this.#host.updateComplete.then(async () => {
      const panel = this.#host.renderRoot.querySelector<LitElement>("till-sent-orders");
      await panel?.updateComplete;
      for (const selector of selectors) {
        const target = panel?.shadowRoot?.querySelector<HTMLElement>(`li[data-open] ${selector}`);
        if (target) return target.focus();
      }
    });
  }

  #sentBillLine(
    row: CurrentOrderRow,
    extra?: CurrentOrderRow["extras"][number],
  ): TabLine | undefined {
    return row.workingOrderId === this.#host.orderId
      ? this.#host.lines.find(
          (line) =>
            line.id === (extra?.lineId ?? row.lineId) &&
            (extra === undefined
              ? line.lineNo === row.lineNo && line.parentLineNo == null
              : line.parentLineNo === row.lineNo),
        )
      : undefined;
  }

  dialog(): TemplateResult {
    const pending = this.options.sentLinePending;
    const members = this.#sentLineMembers();
    const slice = members?.[0];
    const row = slice?.row;
    const count = members?.length ?? 1;
    const shownQuantity =
      row === undefined ? "0" : multiplyDecimal(decimal(row.quantity), decimal(String(count)));
    const disabled = this.#host.busy || this.#host.groupCommandBusy;
    const changeLines =
      pending === null || members === undefined ? undefined : this.#sentChangeLines(members);
    const seed =
      changeLines === undefined ? undefined : this.#sentChangeSeedFor(pending!, changeLines);
    const change =
      this.options.sentChange?.pending === pending ? this.options.sentChange.detail : undefined;
    const changeReady = change?.savable === true && !disabled;
    const refused =
      this.options.sentChangeRefused?.pending === pending
        ? this.options.sentChangeRefused
        : undefined;
    const voidable = slice !== undefined && this.#canVoidSent(slice);
    const compable = members !== undefined && this.#sentCompTarget(members) !== undefined;
    const refusedVoid = refused !== undefined && voidable;
    const refusedComp = refused !== undefined && compable;
    // More of a weighed dish is weighed on its own, so it goes in the New order.
    const weighed = changeLines !== undefined && (changeLines[0]!.unitPrecision ?? 0) > 0;
    return html`<wt-dialog
      ${trackDialog()}
      data-sent-line-dialog
      .open=${row !== undefined && this.options.sentWindow === pending}
      .heading=${t("table.change_dish")}
      .beforeClose=${seed === undefined ? undefined : this.#beforeSentLineClose}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget && !(event.currentTarget as WtDialog).open)
          this.options.sentLinePending = null;
      }}
    >
      ${
        seed === undefined
          ? nothing
          : keyed(
              seed,
              html`<till-modifier-picker
                data-sent-change-fields
                inline
                withNote
                lineDetails
                ?quantityReadOnly=${weighed}
                .minQuantity=${weighed ? undefined : this.options.displayQty(shownQuantity)}
                .minQuantityMessage=${t("table.change_dish_lower")}
                .draftParent=${this.#host}
                .product=${seed.product}
                .quantity=${this.options.displayQty(shownQuantity)}
                .initialSelections=${seed.selection}
                .restoredSelection=${refused?.selection}
                .disabled=${disabled}
                @wt-modifier-change=${(event: CustomEvent<ModifierChangeDetail>) => {
                  event.stopPropagation();
                  if (pending !== this.options.sentLinePending) return;
                  this.options.sentChange = { pending: pending!, detail: event.detail };
                  if (event.detail.changed) this.options.sentChangeOvertaken = null;
                }}
                @wt-modifier-confirm=${(event: CustomEvent<ModifierConfirmDetail>) => {
                  event.stopPropagation();
                  if (!this.#changeSentLine(pending!, event.detail)) event.preventDefault();
                }}
                ><wt-button
                  slot="min-quantity-action"
                  variant="secondary"
                  data-sent-change-void
                  ?disabled=${disabled}
                  @click=${() =>
                    // A below-minimum total cannot be saved, so Cancel… skips the draft prompt.
                    this.#actOnSentLine(pending, "void-kitchen-started", true)}
                  >${t("table.void_line")}</wt-button
                ></till-modifier-picker
              >`,
            )
      }
      <wt-form-actions
        slot="footer"
        .error=${
          refused?.message ??
          (pending !== null && this.options.sentChangeOvertaken === pending
            ? t("held.changed_elsewhere")
            : "")
        }
      >
        <wt-button
          slot="cancel"
          variant="secondary"
          data-sent-line-close
          @click=${(event: Event) => {
            if (seed === undefined) this.options.sentLinePending = null;
            else
              void (event.currentTarget as HTMLElement)
                .closest<WtDialog>("wt-dialog")!
                .requestClose("navigation");
          }}
          >${t("table.submitted_close")}</wt-button
        >
        ${seed === undefined ? nothing : html`<wt-button data-sent-change variant=${changeReady ? "primary" : "secondary"} ?disabled=${!changeReady} @click=${() => this.#host.renderRoot.querySelector<TillModifierPicker>("[data-sent-change-fields]")?.confirm()}>${t("table.change_dish")}</wt-button>`}
        ${refusedVoid ? html`<wt-button variant="secondary" data-sent-change-refused-void ?disabled=${disabled} @click=${() => this.#actOnSentLine(pending, "void-kitchen-started")}>${t("table.void_line")}</wt-button>` : nothing}
        ${refusedComp ? html`<wt-button variant="secondary" data-sent-change-refused-comp ?disabled=${disabled} @click=${() => this.#actOnSentLine(pending, "comp")}>${t("comp.title")}</wt-button>` : nothing}
      </wt-form-actions>
    </wt-dialog>`;
  }
}
