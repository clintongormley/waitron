import { tableEntry } from "./state/custom-item-command.js";
import { finishOverpaidSheet } from "./widgets/finish-overpaid-sheet.js";
import { formatMoney } from "@waitron/shared";
import { orderLabelFor } from "./state/counter-paid-settlement.js";
import { liveRefundPayments } from "./screens/till-bill-refund.js";
import { orderRefundOutcome } from "./screens/refund-outcome.js";
import { type BuiltInScreen } from "./built-in-screens.js";
import type { Draft as PartyDraft } from "./api/drafts-api.js";
import { counterPaymentWindow, overpaidOf } from "./state/bill-state.js";
import { billNoticeText } from "./state/reopened-bill.js";
import { transferMenuLabel } from "./screens/counter-transfer-menu.js";
import { t, fill, currentLocale } from "./i18n/t.js";
import { guard } from "lit/directives/guard.js";
import { keyed } from "lit/directives/keyed.js";
import { type TemplateResult, html, nothing } from "lit";
import * as deviceZones from "./state/device-zones.js";
import { firstFloorRead } from "./widgets/first-read-notice.js";
import { rememberedFloorPlan, rememberedFloorZone } from "./state/floor-plan-memory.js";
import { counterZoneSummaries } from "./state/counter-zone-summaries.js";
import { counterReadyZones } from "./state/counter-ready.js";
import { tablePaidBill } from "./screens/table-paid-bill.js";
import { CounterPaidBill } from "./screens/counter-paid-bill.js";
import { ReopenedBillNavigation } from "./screens/reopened-bill-navigation.js";
import { isReopenedBillKind } from "./navigation.js";
import { renderCloseEmailDialog } from "./widgets/invoice-email-dialog.js";
import type { TillPayViews } from "./till-pay-views.js";
import type { TillApp } from "./till-app.js";
const NO_PARTY_DRAFTS: readonly PartyDraft[] = Object.freeze([]);
export class TillScreenBodies {
  readonly #paidBill: ReturnType<typeof tablePaidBill>;
  readonly counterPaidBill: CounterPaidBill;
  readonly reopenedBill: ReopenedBillNavigation;
  constructor(
    private readonly options: TillApp["viewOptions"],
    private readonly pay: TillPayViews,
  ) {
    this.#paidBill = tablePaidBill(options);
    this.counterPaidBill = new CounterPaidBill(options);
    this.reopenedBill = new ReopenedBillNavigation(options);
  }
  #refundChecks(counter = false) {
    const { app, bill } = this.options;
    return guard([counter, app.api, bill.permissions, bill.capabilities], () => ({
      api: app.api,
      permissions: bill.permissions,
      capabilities: bill.capabilities,
      refresh: (balance: import("./api/payments-api.js").BillBalance) => {
        if (!counter) return this.options.tableReads().loadBillBalance();
        this.counterPaidBill.acceptRefundBalance(balance);
      },
    }));
  }
  #returnRoom() {
    const { bill, deviceSettings } = this.options;
    const id = this.options.barFloor().find((table) => table.id === bill.activeTableId)?.zoneId;
    if (!id || !deviceSettings().deviceZoneAllows(id)) return undefined;
    return this.options.zones().find((zone) => zone.id === id);
  }

  #handOverQuestion() {
    const row = this.options.basketPaidInPart();
    const handOver = this.options.handOver;
    if (!row || handOver.question !== row.id) return nothing;
    const balance = this.options.placement.counterBillBalance.balanceFor(row);
    if (!balance) return nothing;
    const excess = overpaidOf(balance);
    const [first] = liveRefundPayments(balance, false);
    if (
      !excess ||
      balance.payments.some((p) => p.refunds.some((r) => r.state === "pending")) ||
      first === undefined
    )
      return nothing;
    const busy = this.options.overpaidBusy();
    const close = () => {
      handOver.question = undefined;
      this.options.app.requestUpdate();
    };
    return finishOverpaidSheet({
      handOverTitle: fill(t(row.label ? "waiting.hand_over_named" : "waiting.hand_over_title"), {
        order: row.label || orderLabelFor(row.orderNumber),
      }),
      paid: [],
      busy,
      reading: false,
      error: "",
      close,
      blocks: [
        {
          billId: row.id,
          sentence: fill(t("waiting.overpaid"), { amount: formatMoney(excess, currentLocale()) }),
          excess,
          busy,
          waiting: false,
          status: "",
          refund: () => {
            close();
            this.options.refundCounter(excess);
          },
          keep: this.options.bill.permissions.includes("payment.take")
            ? () => {
                close();
                void this.options.keepCounter({ overpaid: excess });
              }
            : undefined,
        },
      ],
    });
  }
  readonly #continueTable = () => {
    const offers = this.options.placement.menuOffers;
    offers.closedTable.start();
    offers.markDraft();
  };

  readonly #continueCounter = () => {
    const offers = this.options.placement.menuOffers;
    offers.closedCounter.start();
    offers.evaluateBasket();
  };

  #tabBody(tab: BuiltInScreen): TemplateResult | typeof nothing {
    const transfers = this.options.transfers().jobs;
    if (tab === "counter") {
      const bill = this.options.placement.menuOffers.currentCounterSetMenuBill;
      const copies = this.options.placement.menuOffers.counterOffers.ordering(bill);
      const counterPaid = this.options.counterPaid().view();
      const paymentWindow = counterPaymentWindow(
        this.options.placement.store.id,
        this.options.counterWaiting(),
        this.options.counterStoredInvoice(),
        this.options.placement.stage() === "collect",
      );
      const sent =
        paymentWindow && this.options.placement.canAddCounterRound()
          ? this.options.shownCounterBill()
          : undefined;
      const fresh = this.options.billPaying?.balance;
      const balance = this.options.sentBalance.balanceFor(sent, fresh);
      const cancelled =
        fresh?.cancelled && fresh.workingOrderId === this.options.placement.store.id;
      const screen = html`<till-counter-screen
        .paidPane=${counterPaid !== undefined}
        .paidBill=${this.counterPaidBill}
        .cancellingLineId=${this.options.cancellingItem?.counter === undefined ? this.options.tillAdjustments().cancellingLineId() : this.options.cancellingItem.lineId}
        .roundNumber=${this.options.placement.canAddCounterRound() ? this.options.counterBillEdit()?.roundNumber : undefined}
        .heldOrderNumber=${this.options.shownCounterBill()?.orderNumber}
        .heldOrderName=${this.options.shownCounterBill() && (this.options.shownCounterBill()?.name ?? this.options.placement.store.label)}
        .sumUpConnected=${this.options.sumUpConnected()}
        .setMenuBill=${bill?.setMenus}
        .setMenuCopies=${copies}
        .ownSetMenuOffer=${this.options.placement.menuOffers.ownCounterSetMenuOffer}
        .setMenuCourses=${copies.length === 0 ? {} : Object.fromEntries(this.options.openingHost.courses().map(({ id, name }) => [id, name]))}
        .api=${this.options.app.api}
        .store=${this.options.placement.store}
        .products=${this.options.placement.products()}
        .continueOrder=${this.options.bill.capabilities.includes("take-orders") ? this.#continueCounter : undefined}
        .menus=${this.options.menus()}
        .menuEditor=${this.options.menuEditor()}
        .departmentName=${this.options.counterDepartmentName()}
        .service=${this.options.placement.counterService()}
        .zoneName=${(this.options.deviceZoneSelection()?.zones ?? this.options.profileServiceZones()).find((zone) => zone.id === this.options.bill.counterServiceZoneId)?.name ?? ""}
        .selectedMenuId=${this.options.selectedMenuId()}
        .menuSelectionRequired=${true}
        .serviceZones=${this.options.deviceZoneSelection()?.zones.filter((zone) => this.options.deviceNavigation()?.counterZoneIds.includes(zone.id)) ?? []}
        .selectedServiceZoneId=${this.options.bill.counterServiceZoneId}
        .diningChoice=${this.options.placement.diningChoice()}
        .selectedFilters=${this.options.selectedFilters()}
        .heldOrders=${this.options.heldOrders()}
        .counterWaiting=${this.options.counterWaiting()}
        .ordersUnreachable=${this.options.noBoxSpeaks()}
        .ordersUnread=${!this.options.counterListRefresh().ordersRead}
        .ordersReadFailed=${this.options.counterListRefresh().ordersReadFailed}
        .counterFloor=${this.options.showCounterFloor()}
        .incomingTransfers=${transfers ?? []}
        .paymentUnconfirmed=${this.options.paymentUnconfirmed(this.options.placement.store.id)}
        .canDefer=${this.options.bill.capabilities.includes("close-deferred")}
        .sentTransfers=${this.options.transferSnapshot()?.sent}
        .transferLabel=${transferMenuLabel(this.options.transfers().currentTabId, this.options.transferSnapshot()?.sent, transfers)}
        .live=${this.options.box().live}
        .refreshFloorOrders=${this.options.counterListRefresh().refreshOrders}
        .tables=${this.options.tables()}
        .zones=${this.options.zones()}
        .invoiceLocale=${this.options.invoiceLocale()}
        .orderFlow=${this.options.basketFlow()}
        .stage=${this.options.placement.stage()}
        .payOpen=${this.options.billPaying?.surface === "counter"}
        .paymentWindow=${paymentWindow}
        .sentBalance=${sent ? (balance ?? null) : undefined}
        .busy=${this.options.placement.submitting() || this.options.placement.placing() || this.options.invoiceRecipient().reading}
        .sendingTender=${this.options.sendingTender()}
        .placing=${this.options.placement.placing()}
        .payHeld=${this.options.basketHeld()}
        .payRest=${this.options.placement.counterBillBalance.restOf(this.options.basketPaidInPart())}
        .overpaidBalance=${cancelled ? fresh : this.options.placement.counterBillBalance.balanceFor(this.options.basketPaidInPart())}
        .paymentHistory=${this.options.placement.counterBillBalance.paymentHistory}
        .overpaidBusy=${this.options.overpaidBusy()}
        .refundChecks=${this.#refundChecks(true)}
        .refundOutcome=${orderRefundOutcome(this.options.refundedOn(), this.options.placement.counterBillBalance.balanceFor(this.options.basketPaidInPart()))}
        .keepsTips=${this.options.bill.permissions.includes("payment.take")}
        .cardProvider=${this.options.cardReader()}
        .takesCash=${this.options.takesCash()}
        .takesManualCard=${this.options.bill.capabilities.includes("hand-keyed-card-payment")}
        .canMoveStation=${this.options.bill.capabilities.includes("take-orders")}
        .canEditKitchenNote=${this.options.bill.capabilities.includes("take-orders")}
        .tipsEnabled=${this.options.tipsEnabled()}
        .cardOutcome=${this.options.cardOutcome()}
        .readerStop=${this.options.directReaderControl(this.options.placement.store.id)}
        .directPayment=${{ slip: this.pay.paymentSlip.bind(this.pay), settled: this.options.counterSettled }}
        .cardRetryDetail=${this.options.cardRetryDetail()}
        .cardAttemptsOver=${this.options.cardAttemptsOver()}
        .activeReaders=${this.options.payReaders()}
        .defaultReaderId=${this.options.payDefaultReaderId()}
        .receiptLanguages=${this.options.receiptLanguages()}
        .fullInvoices=${this.options.placement.fullInvoices()}
        .receiptLanguage=${this.options.receiptLanguage().counterLanguage(this.options.placement.store.id)}
        .storedLines=${this.options.basketStoredLines()}
        .nutritionLines=${this.options.placement.counterLines()}
        .stationMoveLines=${this.options.bill.capabilities.includes("take-orders") ? this.options.placement.counterLines() : null}
        .makeAtStations=${this.options.stations()}
        .customItem=${this.options.deviceSettings().deviceZoneAllows(this.options.bill.counterServiceZoneId)}
        .customItemAsks=${!this.options.bill.permissions.includes("order.custom_item")}
        @order-edit-refused=${() => this.options.editRefusal().raise()}
        .takeawayVatRates=${this.options.takeawayVatRates()}
        .orderInFlight=${this.options.counterOrderInFlight()}
        .discounts=${this.options.counterDiscounts({ discounts: this.options.placement.billDiscounts.counterFor(this.options.placement.store.id) }, this.options.placement.counterLines()?.lines, this.options.placement.billDiscounts.removing, undefined, false, true)}
        >${counterPaid === undefined ? nothing : this.pay.renderSettlementDocument(counterPaid)}</till-counter-screen
      >`;
      const email = this.counterPaidBill.emailStep(this.options.placement.store.id);
      return html`${screen}${this.#handOverQuestion()}${renderCloseEmailDialog(this.options.app, email)}`;
    }
    if (tab === "floor") {
      const navigation = this.options.deviceNavigation();
      const signingIn = this.options.signInReadView !== undefined;
      const firstRead = this.options.signInReadView ?? this.options.floorRead().firstView;
      const offlineAt = firstRead === undefined ? this.options.floorRead().offlineAt : undefined;
      const memory =
        firstRead === undefined || this.options.deviceId === undefined
          ? undefined
          : { origin: this.options.serverOrigin(), deviceId: this.options.deviceId };
      const selection = this.options.deviceZoneSelection();
      const knownZones = deviceZones.zonesForIds(selection, navigation?.floorZoneIds);
      const counters = signingIn ? [] : deviceZones.counters(selection, navigation);
      const startingZoneId =
        this.options.openingHost.formFactor() === "till"
          ? this.options.deviceZoneSelection()?.startingZoneId
          : navigation?.startingZoneId;
      const held = signingIn ? [] : this.options.heldOrders();
      const basket = this.options.placement.store.id;
      const counterCards = counterZoneSummaries(
        counters,
        this.options.counterWaiting(),
        held,
        basket,
      );
      const orderJobs =
        signingIn || !this.options.bill.capabilities.includes("take-orders")
          ? undefined
          : this.options.orderJobs();
      return html`<till-floor-screen
        .roomParks=${deviceZones.roomParks(navigation, held, basket)}
        .counterCards=${counterCards}
        .counterReady=${counterReadyZones(counterCards)}
        .incomingTransfers=${transfers ?? []}
        .refreshCounterOrders=${this.options.counterListRefresh().forFloor(counters)}
        .allZones=${this.options.floorAllZones()}
        .setAllZones=${this.options.setFloorAllZones()}
        .zoneChosen=${this.options.floorZoneChosen()}
        .writeZone=${this.options.placement.navigation.writeZone}
        .live=${this.options.box().live}
        .zones=${
          signingIn
            ? []
            : navigation === null
              ? this.options.zones()
              : this.options.zones().filter((zone) => navigation.floorZoneIds.includes(zone.id))
        }
        .selectedZoneId=${
          this.options.floorReturnZone() === undefined &&
          startingZoneId != null &&
          navigation?.floorZoneIds.includes(startingZoneId)
            ? startingZoneId
            : undefined
        }
        .tables=${signingIn ? [] : this.options.billNavigation().floorTables(offlineAt === undefined ? this.options.tables() : this.options.barFloor(), orderJobs?.orders)}
        .tablesReadAt=${this.options.floorRead().tablesReadAt}
        .tablesAnswered=${!signingIn && (this.options.floorRead().tablesAnswered || offlineAt !== undefined)}
        .floorReadFailed=${!signingIn && this.options.floorRead().failed}
        .firstRead=${firstRead}
        .offlineAt=${offlineAt}
        .offlineRetrying=${this.options.floorRead().retrying}
        .showOfflineNotice=${!this.options.app.router?.waiting || this.options.app.router.noBoxAnswering}
        .rememberedPlan=${memory === undefined ? undefined : rememberedFloorPlan(memory)}
        .knownZones=${memory === undefined ? undefined : (knownZones ?? rememberedFloorZone(memory))}
        .onZoneShown=${this.options.rememberShownFloorZone()}
        .offerJoinConflicts=${this.options.offerFloorJoinConflicts()}
        .carriedRevisions=${this.options.bill.floorCarried}
        .api=${this.options.app.api}
        .operatorSession=${this.options.bill.operatorSession}
        .personId=${signingIn ? "" : this.options.operatorPersonId()}
        .canOpenStation=${!signingIn && this.options.allowsDestination("station")}
        .canChangeToday=${!signingIn && this.options.bill.capabilities.includes("take-orders")}
        .orderJobs=${orderJobs}
        .canAnswerWarnings=${!signingIn && this.options.bill.capabilities.includes("take-orders")}
        .answeringWarnings=${this.options.warningAnswers().pending}
        .canCollectFloorJobs=${!signingIn && this.options.bill.capabilities.includes("hand-over-orders")}
        .canPayFloorJobs=${!signingIn && this.options.canPayFromFloor()}
        .floorBillRequest=${this.options.tableChecks().billRequests.fromFloor}
        .hasFloorDraft=${this.options.billNavigation().hasFloorDraft}
        .floorJobSettled=${this.options.tableChecks().floorJobSettled}
        .handheld=${this.options.handheld()}
      ></till-floor-screen>`;
    }
    if (tab === "order") return this.#embeddedOrderBody();
    return this.options.kitchenScreens().embedded();
  }

  /** The bill Print the bill or Close is out for. */
  #billClosing(): string | null {
    return this.options.printBill().billPrinting() ?? this.#paidBill.closing();
  }

  #orderBusy(): boolean {
    const { placement, invoiceRecipient, cancelCredit, bill } = this.options;
    return (
      placement.submitting() ||
      invoiceRecipient().reading ||
      this.#billClosing() === bill.activeTabId ||
      cancelCredit().billReopening() === bill.activeTabId
    );
  }

  #embeddedOrderBody(): TemplateResult {
    const draft = this.options.bill.tableOpening ? null : this.options.tableDraft();
    const served = this.options.tableServiceActions().currentServedCommand();
    return html`<till-table-order-screen
      .api=${this.options.app.api}
      .zoneId=${this.options.openingHost.tableZoneId() ?? ""}
      .orderingAllowed=${this.options.deviceSettings().deviceZoneAllows(this.options.openingHost.tableZoneId() ?? "")}
      .sendPending=${this.options.tableAllergy().sendPending(draft)}
      .allergyAsking=${this.options.tableAllergy().open}
      .canAnswerWarnings=${this.options.bill.capabilities.includes("take-orders")}
      .answeringWarnings=${this.options.warningAnswers().pending}
      .boxOffline=${this.options.app.router?.waiting === true && this.options.app.router.noBoxAnswering}
      .tablePayFirst=${this.options.zones().find((zone) => zone.id === this.options.openingHost.tableZoneId())?.tablePayFirst === true}
      .draftActionsAllowed=${this.options.deviceSettings().deviceZoneAllows(this.options.openingHost.tableZoneId() ?? "", true)}
      .continueOrder=${this.options.bill.capabilities.includes("take-orders") ? this.#continueTable : undefined}
      .closedOrder=${this.options.placement.menuOffers.closedTable.confirmation.closedOrder}
      .productSelectable=${this.options.placement.menuOffers.tableProductSelectable}
      .setMenuCopies=${this.options.placement.menuOffers.tableSetMenuCopies()}
      .nextRoundMenu=${this.options.placement.menuOffers.nextRoundMenu}
      .ownSetMenuOffer=${this.options.placement.menuOffers.ownTableSetMenuOffer}
      .returnRoom=${this.#returnRoom()}
      .activeTableId=${this.options.bill.activeTableId}
      .loading=${this.options.bill.tableOpening}
      .openingTable=${this.options.barFloor().find(({ id }) => id === this.options.openingTableId())}
      .menuFirstRead=${this.options.openingHost.tableMenuFirstRead()}
      .retryMenuRead=${this.options.tableOpener().retryMenuRead}
      embedded
      .lines=${this.options.bill.tabLines}
      .linesRead=${this.options.tableReads().linesRead}
      .billLinesState=${this.options.billLinesState()}
      .billDraftReady=${draft !== null}
      .groups=${this.options.tabGroups()}
      .serviceVisit=${this.options.bill.orderVisit}
      .currentOrders=${this.options.currentOrders()}
      .ordersBeforeLastSend=${this.options.tableDraftSend().ordersBeforeLastSend(this.options.currentOrders())}
      .currentOrdersUnread=${this.options.currentOrdersUnread()}
      .printProblems=${this.options.printProblems()}
      .revision=${this.options.tabRevision()}
      .products=${this.options.tableProducts()}
      .menus=${this.options.bill.tableMenus}
      .service=${this.options.tableService()}
      .menuEditor=${this.options.menuEditor()}
      .departmentName=${this.options.tableDepartmentName()}
      .deviceEquipment=${this.options.bill.deviceEquipment}
      .zoneName=${this.options.zones().find((zone) => zone.id === this.options.openingHost.tableZoneId())?.name ?? ""}
      .selectedMenuId=${this.options.tableSelectedMenuId()}
      .menuSelectionRequired=${true}
      .selectedFilters=${this.options.selectedFilters()}
      .courses=${this.options.openingHost.courses()}
      .stations=${this.options.stations()}
      .tables=${this.options.tables()}
      .zones=${this.options.zones()}
      .counterZoneId=${this.options.bill.counterServiceZoneId}
      .orderId=${this.options.bill.activeTabId}
      .billEdits=${this.options.tableChecks().tableBillEdits()}
      .billEdit=${this.options.openingHost.draftReady() ? (this.options.draftSync?.expectedEdit ?? null) : null}
      .discountRemoving=${this.options.placement.billDiscounts.removing}
      .routingRevision=${this.options.tableDraftSend().draftRoutingRevision(draft)}
      .customEntry=${tableEntry(this.options, draft)}
      .draftStore=${draft}
      .otherDrafts=${this.options.tableDraftFlow().otherDrafts(draft)}
      .retainedDraft=${draft === this.options.draftSync?.store ? this.options.draftSync.candidate : null}
      .billGone=${billNoticeText(this.options.bill.billGone)}
      .newBillBusy=${this.options.bill.orderParty !== null && this.options.newBillsOut().has(this.options.bill.orderParty.id)}
      .candidateReviewAllowed=${this.options.draftSync?.billStatus === "open" && (this.options.draftSync.edit?.editorId === null || this.options.draftSync?.edit?.editorId === this.options.operatorPersonId())}
      .candidateReviewBusy=${this.options.tableDraftFlow().resolvingCandidate === this.options.draftSync}
      .takeOversAnswered=${this.options.takeOversAnswered()}
      .splitTakeOverRefusal=${this.options.splitTakeOverRefusal()}
      .party=${this.options.bill.orderParty}
      .allergyView=${this.options.tableAllergy().view}
      .kitchenNote=${this.options.bill.orderParty?.kitchenNote.note ?? null}
      .kitchenNoteRevision=${this.options.bill.orderParty?.kitchenNote.revision ?? 0}
      .bills=${this.options.bill.partyBills}
      .dining=${this.options.dining().tableBillDining(this.options.bill.activeTabId)}
      .diningChoice=${this.options.dining().tableBillDiningChoice(this.options.bill.activeTabId)}
      .diningStart=${this.options.tableDining()}
      .receiptLanguages=${this.options.receiptLanguages()}
      .fullInvoices=${this.options.placement.fullInvoices()}
      .takesOrders=${this.options.bill.capabilities.includes("take-orders")}
      .billBalance=${this.options.billBalance()}
      .billBalanceFailed=${this.options.failedBillBalanceFor() === this.options.bill.activeTabId}
      .tipsEnabled=${this.options.tipsEnabled()}
      .overpaidBusy=${this.options.overpaidBusy()}
      .refundChecks=${this.#refundChecks()}
      .refundOutcome=${orderRefundOutcome(this.options.refundedOn(), this.options.billBalance())}
      .paymentConfirmation=${this.options.bill.activeTabId === undefined ? undefined : this.options.found.unanswered.get(this.options.bill.activeTabId)}
      .paidBill=${this.#paidBill}
      .billPaymentHeld=${this.options.bill.activeTabId !== undefined && this.options.paymentChecks().billPaymentHeld(this.options.bill.activeTabId)}
      .finishRefused=${this.options.finishRefused()}
      .mealEnd=${this.options.printBill().shown()}
      .mealEndRefusal=${this.options.saidInDialog()?.text ?? null}
      .mealEndServedToast=${this.options.tableServiceActions().renderServedToast(served, true)}
      .servedUndoPending=${served !== null}
      .canMarkServed=${this.options.bill.capabilities.includes("hand-over-orders")}
      .canPrintReceipt=${this.options.bill.mayPrintReceipt}
      .takesPayment=${this.options.bill.permissions.includes("payment.take")}
      .canPayGuestOrder=${this.options.canPayFromFloor()}
      .canSettle=${this.options.bill.permissions.includes("payment.take")}
      .nameRefusal=${this.options.nameRefusal()}
      .billNameRefusal=${this.options.billNameRefusal()}
      .revealOtherDrafts=${this.options.bill.revealOtherDrafts}
      .guestsRefusal=${this.options.guestsRefusal()}
      .changeRefusal=${this.options.changeRefusal()}
      .splitRefusal=${this.options.splitRefusal()}
      .splitRowsUnread=${this.options.splitRowsUnread()}
      .splitRead=${this.options.splitRead()}
      .partyDrafts=${this.options.draftSync?.partyDrafts ?? NO_PARTY_DRAFTS}
      .personId=${this.options.draftSync?.personId ?? this.options.bill.sessionPersonId}
      .busy=${this.#orderBusy()}
      .billPrintPending=${this.#billClosing() !== null}
      .sendingTender=${this.options.sendingTender()}
      .groupCommandBusy=${this.options.groupCommandBusy()}
      .handheld=${this.options.handheldMode()}
      .takesCash=${this.options.takesCash()}
      >${this.options.tableServiceActions().renderServedToast(served)}</till-table-order-screen
    >`;
  }
  activeTabBody(openingScreen?: BuiltInScreen): TemplateResult | typeof nothing {
    const tab = this.options.activeTab();
    const handheld = this.options.handheld();
    if (this.options.signInReadView !== undefined) {
      if (openingScreen === undefined)
        return firstFloorRead(
          this.options.signInReadView,
          () => this.options.signInRead()?.retry(),
          undefined,
          true,
        );
      return openingScreen === "counter"
        ? html`<till-menu-browser
            .firstRead=${this.options.signInReadView}
            .retryFirstRead=${this.options.signInRead()?.retry}
          ></till-menu-browser>`
        : html`${keyed("preparing-floor", this.#tabBody("floor"))}`;
    }
    if (tab !== undefined && !this.options.deviceSettings().handheldWithoutZones())
      return this.#tabBody(tab);
    return this.options.deviceSettings().emptyZoneView(handheld);
  }

  drillBody(message: unknown): TemplateResult | typeof nothing {
    const kind = this.options.drill()?.kind;
    if (isReopenedBillKind(kind)) return this.reopenedBill.render();
    switch (kind) {
      case "find-bill":
        return nothing;
      case "table-order": {
        const draft = this.options.bill.tableOpening ? null : this.options.tableDraft();
        const served = this.options.tableServiceActions().currentServedCommand();
        return html`<till-table-order-screen
          .api=${this.options.app.api}
          .zoneId=${this.options.openingHost.tableZoneId() ?? ""}
          .orderingAllowed=${this.options.deviceSettings().deviceZoneAllows(this.options.openingHost.tableZoneId() ?? "")}
          .sendPending=${this.options.tableAllergy().sendPending(draft)}
          .allergyAsking=${this.options.tableAllergy().open}
          .canAnswerWarnings=${this.options.bill.capabilities.includes("take-orders")}
          .answeringWarnings=${this.options.warningAnswers().pending}
          .boxOffline=${this.options.app.router?.waiting === true && this.options.app.router.noBoxAnswering}
          .tablePayFirst=${this.options.zones().find((zone) => zone.id === this.options.openingHost.tableZoneId())?.tablePayFirst === true}
          .draftActionsAllowed=${this.options.deviceSettings().deviceZoneAllows(this.options.openingHost.tableZoneId() ?? "", true)}
          .continueOrder=${this.options.bill.capabilities.includes("take-orders") ? this.#continueTable : undefined}
          .closedOrder=${this.options.placement.menuOffers.closedTable.confirmation.closedOrder}
          .productSelectable=${this.options.placement.menuOffers.tableProductSelectable}
          .setMenuCopies=${this.options.placement.menuOffers.tableSetMenuCopies()}
          .nextRoundMenu=${this.options.placement.menuOffers.nextRoundMenu}
          .ownSetMenuOffer=${this.options.placement.menuOffers.ownTableSetMenuOffer}
          .returnRoom=${this.#returnRoom()}
          .activeTableId=${this.options.bill.activeTableId}
          .loading=${this.options.bill.tableOpening}
          .openingTable=${this.options.barFloor().find(({ id }) => id === this.options.openingTableId())}
          .menuFirstRead=${this.options.openingHost.tableMenuFirstRead()}
          .retryMenuRead=${this.options.tableOpener().retryMenuRead}
          slot="drill"
          .lines=${this.options.bill.tabLines}
          .linesRead=${this.options.tableReads().linesRead}
          .billLinesState=${this.options.billLinesState()}
          .billDraftReady=${draft !== null}
          .groups=${this.options.tabGroups()}
          .serviceVisit=${this.options.bill.orderVisit}
          .currentOrders=${this.options.currentOrders()}
          .ordersBeforeLastSend=${this.options.tableDraftSend().ordersBeforeLastSend(this.options.currentOrders())}
          .currentOrdersUnread=${this.options.currentOrdersUnread()}
          .printProblems=${this.options.printProblems()}
          .revision=${this.options.tabRevision()}
          .products=${this.options.tableProducts()}
          .menus=${this.options.bill.tableMenus}
          .service=${this.options.tableService()}
          .menuEditor=${this.options.menuEditor()}
          .departmentName=${this.options.tableDepartmentName()}
          .deviceEquipment=${this.options.bill.deviceEquipment}
          .zoneName=${this.options.zones().find((zone) => zone.id === this.options.openingHost.tableZoneId())?.name ?? ""}
          .selectedMenuId=${this.options.tableSelectedMenuId()}
          .menuSelectionRequired=${true}
          .selectedFilters=${this.options.selectedFilters()}
          .courses=${this.options.openingHost.courses()}
          .stations=${this.options.stations()}
          .tables=${this.options.tables()}
          .zones=${this.options.zones()}
          .counterZoneId=${this.options.bill.counterServiceZoneId}
          .orderId=${this.options.bill.activeTabId}
          .billEdits=${this.options.tableChecks().tableBillEdits()}
          .billEdit=${this.options.openingHost.draftReady() ? (this.options.draftSync?.expectedEdit ?? null) : null}
          .discountRemoving=${this.options.placement.billDiscounts.removing}
          .routingRevision=${this.options.tableDraftSend().draftRoutingRevision(draft)}
          .customEntry=${tableEntry(this.options, draft)}
          .draftStore=${draft}
          .otherDrafts=${this.options.tableDraftFlow().otherDrafts(draft)}
          .retainedDraft=${draft === this.options.draftSync?.store ? this.options.draftSync.candidate : null}
          .billGone=${billNoticeText(this.options.bill.billGone)}
          .newBillBusy=${this.options.bill.orderParty !== null && this.options.newBillsOut().has(this.options.bill.orderParty.id)}
          .candidateReviewAllowed=${this.options.draftSync?.billStatus === "open" && (this.options.draftSync.edit?.editorId === null || this.options.draftSync?.edit?.editorId === this.options.operatorPersonId())}
          .candidateReviewBusy=${this.options.tableDraftFlow().resolvingCandidate === this.options.draftSync}
          .takeOversAnswered=${this.options.takeOversAnswered()}
          .splitTakeOverRefusal=${this.options.splitTakeOverRefusal()}
          .party=${this.options.bill.orderParty}
          .allergyView=${this.options.tableAllergy().view}
          .kitchenNote=${this.options.bill.orderParty?.kitchenNote.note ?? null}
          .kitchenNoteRevision=${this.options.bill.orderParty?.kitchenNote.revision ?? 0}
          .bills=${this.options.bill.partyBills}
          .dining=${this.options.dining().tableBillDining(this.options.bill.activeTabId)}
          .diningChoice=${this.options.dining().tableBillDiningChoice(this.options.bill.activeTabId)}
          .diningStart=${this.options.tableDining()}
          .fullInvoices=${this.options.placement.fullInvoices()}
          .takesOrders=${this.options.bill.capabilities.includes("take-orders")}
          .billBalance=${this.options.billBalance()}
          .billBalanceFailed=${this.options.failedBillBalanceFor() === this.options.bill.activeTabId}
          .tipsEnabled=${this.options.tipsEnabled()}
          .overpaidBusy=${this.options.overpaidBusy()}
          .refundChecks=${this.#refundChecks()}
          .refundOutcome=${orderRefundOutcome(this.options.refundedOn(), this.options.billBalance())}
          .paymentConfirmation=${this.options.bill.activeTabId === undefined ? undefined : this.options.found.unanswered.get(this.options.bill.activeTabId)}
          .paidBill=${this.#paidBill}
          .billPaymentHeld=${this.options.bill.activeTabId !== undefined && this.options.paymentChecks().billPaymentHeld(this.options.bill.activeTabId)}
          .finishRefused=${this.options.finishRefused()}
          .mealEnd=${this.options.printBill().shown()}
          .mealEndRefusal=${this.options.saidInDialog()?.text ?? null}
          .mealEndServedToast=${this.options.tableServiceActions().renderServedToast(served, true)}
          .servedUndoPending=${served !== null}
          .canMarkServed=${this.options.bill.capabilities.includes("hand-over-orders")}
          .canPrintReceipt=${this.options.bill.mayPrintReceipt}
          .takesPayment=${this.options.bill.permissions.includes("payment.take")}
          .canPayGuestOrder=${this.options.canPayFromFloor()}
          .canSettle=${this.options.bill.permissions.includes("payment.take")}
          .nameRefusal=${this.options.nameRefusal()}
          .billNameRefusal=${this.options.billNameRefusal()}
          .revealOtherDrafts=${this.options.bill.revealOtherDrafts}
          .guestsRefusal=${this.options.guestsRefusal()}
          .changeRefusal=${this.options.changeRefusal()}
          .splitRefusal=${this.options.splitRefusal()}
          .splitRowsUnread=${this.options.splitRowsUnread()}
          .splitRead=${this.options.splitRead()}
          .partyDrafts=${this.options.draftSync?.partyDrafts ?? NO_PARTY_DRAFTS}
          .personId=${this.options.draftSync?.personId ?? this.options.bill.sessionPersonId}
          .busy=${this.#orderBusy()}
          .billPrintPending=${this.#billClosing() !== null}
          .sendingTender=${this.options.sendingTender()}
          .groupCommandBusy=${this.options.groupCommandBusy()}
          .handheld=${this.options.handheldMode()}
          .takesCash=${this.options.takesCash()}
          >${this.options.tableServiceActions().renderServedToast(served)}</till-table-order-screen
        >`;
      }
      case "ticket":
        return this.options.opening().ticketBody(message);
      case "hours":
        return this.options
          .ownTime()
          .renderHours(t(this.options.homeScreen() === "counter" ? "hours.back" : "floor.title"));
      case "schedule":
        return html`<till-schedule-screen
          .live=${this.options.box().live}
          slot="drill"
          .api=${this.options.app.api}
          .backKey=${this.options.homeScreen() === "counter" ? "schedule.back" : "action.back"}
          .staff=${this.options.staff()}
          .operatorPersonId=${this.options.operatorPersonId()}
        ></till-schedule-screen>`;
      case "station":
        return this.options.kitchenScreens().station();
      case "expo":
        return this.options.kitchenScreens().expo();
      case "hours-approval":
      case undefined:
        return nothing;
    }
  }
}
