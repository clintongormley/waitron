import "../widgets/table-status.js";
import { LitElement, html, nothing, type TemplateResult } from "lit";
import type { PartyAllergyRead } from "@waitron/module";
import { inInertTree } from "@waitron/ui";
import type { PartyBill } from "../api/floor-api.js";
import { countText, t } from "../i18n/t.js";
import { orderAlert } from "../state/order-alerts.js";
import { billLabel, overpaidOf } from "../state/bill-state.js";
import type { FloorPartyAction } from "../state/floor-job-actions.js";
import type { OrderSelection } from "../state/order-selection.js";
import { billRequestOf } from "../state/table-signals.js";
import type { WorkingOrderStore } from "../state/working-order.js";
import type { MenuPick } from "../widgets/menu-browser.js";
import { billActionRow } from "./order-bill-sheet.js";
import { orderBack, orderTopBar } from "./order-column.js";
import { billSwitcher, titleReopened } from "./table-bill-controls.js";
import {
  orderShortTableHeading,
  tablePartyMenu,
  type TablePartyAction,
} from "./table-party-menu.js";
import type {
  TableOrderActionWindow,
  TableOrderActionWindowOptions,
} from "./till-table-order-action-window.js";
import type { TableOrderBillDocuments } from "./till-table-order-bill-documents.js";
import type { TableOrderDraftDishes } from "./till-table-order-draft-dishes.js";
import type { TableOrderNaming } from "./till-table-order-naming.js";
import type { TableOrderPaySummary } from "./till-table-order-pay-summary.js";
import type { SwitchBillDetail } from "./till-table-order-screen.js";

export interface TopBarOptions extends TableOrderActionWindowOptions {
  actionWindow(): TableOrderActionWindow;
  names(): TableOrderNaming;
  pay(): TableOrderPaySummary;
  draftStore(): WorkingOrderStore | null;
  shownBill(): PartyBill | undefined;
  billDocuments(): TableOrderBillDocuments;
  partyAllergy(): PartyAllergyRead | null;
  returnToOrder(): void;
  placeOrderPanels(): void;
  selecting(): boolean;
  selected(): OrderSelection;
  draftDishes(): TableOrderDraftDishes;
}

export function roomBack(host: TopBarOptions["host"]) {
  const room = host.returnRoom;
  const blocked = () => host.busy || host.sendPending || host.sendingTender !== null;
  return orderBack(room?.name ?? "", host.savingForRoom || blocked(), () =>
    host.dispatchEvent(
      new CustomEvent("order-to-room", {
        bubbles: true,
        composed: true,
        detail: { zone: room?.id, blocked, screen: host },
      }),
    ),
  );
}

export class TableOrderTopBar {
  constructor(private readonly options: TopBarOptions) {}

  /** Return focus to the menu that opened the naming or guests window. */
  refocusMenu(): void {
    const open =
      this.options.host.renderRoot.querySelector(
        "till-party-name-dialog, till-bill-name-dialog, till-party-guests-dialog, till-bill-code-sheet",
      ) !== null;
    if (this.#menuWindowOpen && !open) this.focusMenuOpener();
    this.#menuWindowOpen = open;
  }

  #menuWindowOpen = false;
  #menuOpener: "[data-party-menu]" | "[data-table-menu]" | null = null;

  focusMenuOpener(opener = this.#menuOpener): void {
    if (opener === null) return;
    const trigger =
      this.options.host.renderRoot.querySelector<HTMLElement>(opener) ??
      this.options.host.renderRoot.querySelector<HTMLElement>("[data-bill-switcher]") ??
      this.options.host.renderRoot.querySelector<HTMLElement>("[data-party-menu]");
    const tableRow = trigger?.querySelector<HTMLElement>(":scope > [data-open-table-menu]");
    const control =
      tableRow && (!tableRow.checkVisibility() || inInertTree(tableRow))
        ? this.options.host.renderRoot.querySelector<HTMLElement>("[data-table-menu]")
        : (tableRow ?? trigger);
    if (control instanceof LitElement && !control.hasUpdated) {
      void control.updateComplete.then(() => {
        if (control.isConnected) control.focus();
      });
    } else control?.focus();
  }

  fromMenu(event: Event, choose: () => void): void {
    if (!this.options.actionControlCurrent(event)) return;
    const opener = (event.currentTarget as HTMLElement).closest("[data-party-menu]")
      ? "[data-party-menu]"
      : "[data-table-menu]";
    this.options.actionWindow().leavingActions(() => {
      this.#menuOpener = opener;
      this.options.returnToOrder();
      choose();
    });
  }

  readonly switchBill = (workingOrderId: string) =>
    this.options.actionWindow().leavingActions(() =>
      this.options.dispatch("switch-bill", {
        workingOrderId,
        keepOrder: true,
      } satisfies SwitchBillDetail),
    );

  warnings() {
    const { host } = this.options;
    const bills = this.options.shownBills();
    const orders = host.currentOrders;
    const waits = orders?.courseLateness?.filter((wait) =>
      bills.some((bill) => bill.workingOrderId === wait.workingOrderId),
    );
    const other = orderAlert(waits?.filter((wait) => wait.workingOrderId !== host.orderId));
    const bill = bills.find((item) => item.workingOrderId === other?.workingOrderId);
    const course = orders?.retainedCourses.find((item) => item.id === other?.courseId);
    return html`<till-table-warning-band
      .tables=${host.tables}
      .party=${host.party}
      .canAnswerWarnings=${host.canAnswerWarnings}
      .answeringWarnings=${host.answeringWarnings}
      .courseWaitsShown=${orders !== null && !host.currentOrdersUnread && bills.length > 0}
      .otherBill=${other && bill ? { wait: other, label: [billLabel(bill), course?.name].filter(Boolean).join(" · "), open: this.switchBill } : undefined}
    ></till-table-warning-band>`;
  }

  #billPicker(): TemplateResult | typeof nothing {
    const draft = this.options.draftStore();
    const hideAmount =
      this.options.pay().billHasUnsent() && overpaidOf(this.options.shownBill() ?? null) !== null;
    return billSwitcher({
      balance: this.options.pay().balanceShown(),
      party: this.options.host.party,
      tables: this.options.host.tables,
      bills: this.options.host.bills,
      billId: this.options.host.orderId,
      personId: this.options.host.personId,
      tableName: orderShortTableHeading(
        this.options.host.tables,
        this.options.host.activeTableId,
        this.options.host.party,
        this.options.host.tableHeading,
      ),
      shownOwes: hideAmount ? null : this.options.pay().payAmount(draft),
      shownCardsTakeAll: this.options.pay().cardsTakePay(draft),
      newBillBusy: this.options.host.newBillBusy,
      place: () => {
        this.options.host.requestUpdate();
        this.options.placeOrderPanels();
      },
      onSwitch: this.switchBill,
      orders: this.options.host.currentOrders,
      onNewBill: () =>
        this.options.actionWindow().leavingActions(() => this.options.dispatch("new-bill", {})),
    });
  }

  #newBillAction(): TemplateResult {
    return billActionRow(
      "table.new_bill_menu",
      (event) => this.fromMenu(event, () => this.options.dispatch("new-bill", {})),
      { action: "new-bill", disabled: this.options.host.newBillBusy },
    );
  }

  openNextRound(billId: string | undefined, pick?: MenuPick): void {
    const detail = { menu: pick === undefined, pick };
    if (billId === undefined) this.options.dispatch("new-bill", detail);
    else
      this.options.dispatch("switch-bill", {
        workingOrderId: billId,
        ...detail,
      } satisfies SwitchBillDetail);
  }

  readonly focusNoteMenu = () => this.focusMenuOpener("[data-party-menu]");

  /** Mounted while the order shows, so its status region exists before the first count. */
  selectingHeader(store: WorkingOrderStore | null): TemplateResult {
    const sent = this.options.host.sentSelection;
    const active = this.options.selecting() && store !== null;
    const count = active
      ? this.options.selected().counts(
          store.lines,
          (line) => this.options.draftDishes().canEditDraftLine(store, line),
          (line) => this.options.draftDishes().draftSendable(line),
        ).selected
      : sent.count;
    return html`<wt-selecting-header
      ?open=${active || sent.active}
      label=${active || sent.active ? countText(count, "table.selected_count", "table.selected_count_one") : ""}
      cancel-label=${t("action.cancel")}
    ></wt-selecting-header>`;
  }

  orderTopBar(inert: boolean): TemplateResult {
    const party = this.options.host.party;
    const bill =
      party === null
        ? undefined
        : this.options.shownBills().find((row) => row.workingOrderId === this.options.host.orderId);
    const tableMenu = tablePartyMenu({
      heading: this.options.host.tableHeading,
      nested: bill !== undefined,
      party,
      allergy: this.options.partyAllergy() ?? null,
      kitchenNote:
        party === null ? this.options.draftStore()?.kitchenNote : this.options.host.kitchenNote,
      kitchenNoteBusy: this.options.host.busy,
      requested: party !== null && billRequestOf(this.options.host.tables, party.id) !== undefined,
      commandBusy: this.options.host.groupCommandBusy,
      newBill:
        party !== null && this.options.shownBills().length === 0 ? this.#newBillAction() : nothing,
      choose: (event, action) => this.fromMenu(event, () => this.#chooseTableAction(action)),
      place: () => this.options.placeOrderPanels(),
      requestBill: (requested) => this.options.dispatch("request-bill", { requested }),
      finish: () => {
        this.options.host.renderRoot
          .querySelector<HTMLElementTagNameMap["wt-row-actions"]>("[data-table-menu]")
          ?.hide({ restoreFocus: true });
        this.options.dispatch("finish-table", {});
      },
    });
    const picker = this.#billPicker();
    const { host } = this.options;
    return orderTopBar({
      back: roomBack(host),
      inert,
      title:
        picker === nothing
          ? html`<span slot="title" class="order-table-title"
              ><span data-title-name>${host.tableHeading}</span>${titleReopened(bill)}</span
            >`
          : picker,
      actions:
        bill === undefined
          ? tableMenu
          : this.options.billDocuments().actions(bill, tableMenu, this.#newBillAction()),
    });
  }

  openFloorPartyAction(action: FloorPartyAction): void {
    if (this.options.host.loading || this.options.host.busy || this.options.host.party === null)
      return;
    this.options.actionWindow().leavingActions(() => {
      this.#menuOpener = "[data-party-menu]";
      this.options.returnToOrder();
      if (action === "finish") this.options.dispatch("finish-table", {});
      else this.#chooseTableAction(action);
    });
  }

  #chooseTableAction(action: TablePartyAction): void {
    switch (action) {
      case "allergy":
        this.options.actionWindow().closeActions();
        this.options.dispatch("edit-party-allergy", { returnFocus: () => this.focusMenuOpener() });
        break;
      case "kitchen-note":
        this.options.actionWindow().closeActions();
        this.options.host.renderRoot.querySelector("till-order-kitchen-note")?.openEditor("menu");
        break;
      case "booking":
        this.options.actionWindow().closeActions();
        this.options.dispatch("choose-booking", {});
        break;
      case "name":
        this.options.names().openNaming();
        break;
      case "guests":
        this.options.names().openCounting();
        break;
      case "split-table":
        this.options.actionWindow().openSplit();
        break;
      default:
        this.options.actionWindow().chooseVerb(action);
    }
  }
}
