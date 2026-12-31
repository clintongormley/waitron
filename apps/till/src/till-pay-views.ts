import { payConnectionNotice } from "./widgets/main-server-notice.js";
import { mayHaveSaved } from "./state/bill-payment.js";
import { payWholeAfterAnswer } from "./state/payment-allergy.js";
import { payFullRecipient } from "./state/pay-invoice-printer.js";
import { tablesTitle } from "./state/floor-today.js";
import { refundActions } from "./screens/bill-money-notice.js";
import { readRefundBalance } from "./screens/till-bill-refund.js";
import * as payInvoice from "./state/pay-invoice-choice.js";
import type { ReopenedPaymentWay } from "./state/till-app-types.js";
import { defaultReceiptGuestCount } from "./state/receipt-guests.js";
import { needsReceiptChoice } from "./widgets/pay-delivery.js";
import type { EquipmentCode } from "./state/equipment-nfc.js";
import { billLabel, issuedTableBill } from "./state/bill-state.js";
import type { StringKey } from "./i18n/strings.js";
import { billNoticeText } from "./state/reopened-bill.js";
import {
  counterZeroPay,
  counterZeroTender,
  quietPayOf,
  type BillPaying,
  type TablePayQuoteRequest,
} from "./state/table-pay-quote.js";
import { itemsBarredReason, withoutItemsInvoice } from "./state/pay-for-items.js";
import { readInvoiceDeliveryOptions } from "./screens/invoice-details-view.js";
import type {
  TillBillPayDialog,
  PayRequest,
  BillPayConfirmDetail,
} from "./widgets/bill-pay-dialog.js";
import type { PresentedPayDetail } from "./widgets/presented-pay-dialog.js";
import type { SettlementDocumentClose } from "./widgets/settlement-document-dialog.js";
import { CounterPaidSettlement } from "./state/counter-paid-settlement.js";
import { settlementDocumentView } from "./screens/settlement-document-view.js";
import { foundPayView } from "./state/found-bill-pay.js";
import { t } from "./i18n/t.js";
import { compareDecimal, decimal } from "@waitron/shared";
import { canFilm } from "@waitron/ui";
import { type TemplateResult, html, nothing } from "lit";
import type { BillBalance, BillPaymentView } from "./api/payments-api.js";
import type { PayEquipmentPick, PaymentSlipAction } from "./widgets/pay-equipment.js";
import type { TillApp } from "./till-app.js";
import type { CounterPaidBill } from "./screens/counter-paid-bill.js";
import { requestBillReaderStop, type BillReaderStop } from "./state/bill-reader-stop.js";
import { changeSplit } from "./state/change-split.js";
import { failedCard, counterFailedCard } from "./state/counter-owed.js";
export class TillPayViews {
  constructor(
    private readonly options: TillApp["viewOptions"],
    private readonly counterPaidBill: () => CounterPaidBill,
  ) {}
  paymentSlip(
    orderId: string | undefined,
    paymentId: string | undefined,
  ): PaymentSlipAction | undefined {
    if (orderId === undefined || paymentId === undefined || !this.options.slipPrinterAvailable())
      return;
    return {
      state:
        this.options.slipRequest?.paymentId === paymentId
          ? this.options.slipRequest.state
          : undefined,
      print: () => void this.options.printPaymentSlip(orderId, paymentId),
    };
  }

  #takeOffSent?: { key: string; id: string };

  #bookingKey(open: BillPaying, saleId: string) {
    return JSON.stringify([open.id, open.billId, saleId]);
  }

  async #bookingApplied(open: BillPaying, balance: BillBalance) {
    const { app, placement } = this.options;
    const session = placement.operatorSession();
    this.#takeOffSent = undefined;
    if (compareDecimal(decimal(balance.outstanding), decimal("0")) > 0) return;
    await this.options.paymentChecks().rereadPayingOrder(open, balance);
    if (app.isConnected && session === placement.operatorSession()) this.#dismissPay(open);
  }

  #offer?: {
    id: number;
    billId: string;
    options?: Awaited<ReturnType<typeof readInvoiceDeliveryOptions>>;
  };

  #receiptDelivery(open: BillPaying, full: boolean, items: boolean) {
    const { mayPrintReceipt: mayPrint, deviceEquipment } = this.options.bill;
    if (
      !quietPayOf(open) ||
      (open.printed && !items) ||
      open.paymentsOnly ||
      (!items &&
        !full &&
        open.ownInvoice?.invoiceType !== "F1" &&
        !needsReceiptChoice(mayPrint, deviceEquipment))
    )
      return null;
    const { id, billId } = open;
    if (this.#offer?.id !== id || this.#offer.billId !== billId) {
      const offer = { id, billId };
      this.#offer = offer;
      void readInvoiceDeliveryOptions(this.options.app.api, billId).then(async (options) => {
        if (!options && this.#offer === offer)
          options = await readInvoiceDeliveryOptions(this.options.app.api, billId);
        if (this.#offer !== offer) return;
        this.#offer.options = options;
        this.options.app.requestUpdate();
      });
    }
    const options = this.#offer.options;
    const customer =
      open.itemsInvoice?.invoiceType === "F1"
        ? open.itemsInvoice.recipient
        : open.ownInvoice?.invoiceType === "F1"
          ? open.ownInvoice.recipient
          : full
            ? payFullRecipient(open, this.options.payInvoiceFacts())
            : null;
    return options
      ? {
          itemsOnly: !!open.printed,
          customer: customer && JSON.stringify([customer.taxId, customer.legalName]),
          mayPrint,
          emailAvailable: options.emailAvailable,
          invoicePrinter: options.printers.length > 0,
          saveInvoice: async (email: string | undefined, target?: "items" | "own") => {
            const now = this.options.bill.billPayingNow(id);
            if (!now || now.busy) return false;
            const delivery =
              email !== undefined
                ? { medium: "email" as const, recipient: email }
                : this.options.payPrinter().printDelivery(now, options);
            if (target) {
              const flow = target === "items" ? this.options.payItems() : this.options.payOwn();
              if (!flow.chooseDelivery(now, delivery)) return false;
              await this.options.app.updateComplete;
              return this.options.bill.billPayingNow(id) !== null;
            }
            const saving = this.options.payPrinter().saveDelivery(delivery, (refusal) => {
              const current = this.options.bill.billPayingNow(id);
              if (current) this.options.billPaying = { ...current, refusal };
            });
            this.options.billPaying = { ...now, busy: true, refusal: null };
            try {
              return (await saving) && this.options.bill.billPayingNow(id) !== null;
            } finally {
              const current = this.options.bill.billPayingNow(id);
              if (current) this.options.billPaying = { ...current, busy: false };
            }
          },
        }
      : null;
  }

  #receipt(open: BillPaying, event: Event, deferred = false) {
    const { delivery } = event.currentTarget as TillBillPayDialog;
    const recipient = delivery.recipient;
    const separate = delivery.separate();
    const session = this.options.placement.operatorSession();
    let sent = false;
    return (payment?: BillPaymentView, paidOn?: string, late = false) => {
      if (
        recipient &&
        (deferred || this.options.billPaying?.id === open.id) &&
        session === this.options.placement.operatorSession()
      ) {
        if (!separate)
          this.options.documentDelivery().payEmail.set(paidOn ?? open.billId, recipient, session);
        else if (payment?.saleId && !sent) {
          // Check again and the balance refresh can both confirm the same payment.
          sent = true;
          delivery.sendSeparate(this.options.app.api, payment.id, payment.saleId, recipient, late);
        }
      }
    };
  }

  get showsNotice() {
    const open = this.options.billPaying;
    return (
      (open !== null && !open.openingRefund) || this.options.wholePay().presentedNow() !== null
    );
  }

  #dismissPay(open: BillPaying) {
    if (this.options.billPaying?.id === open.id && !this.options.opening().backToCollection(open))
      this.options.placement.navigation.dismissPay(open.surface);
  }

  renderBillPaying(): unknown {
    const open = this.options.billPaying;
    if (open === null || open.openingRefund) return this.options.refunds().renderBillRefunding();
    const quiet = quietPayOf(open);
    const overCollection = !!open.found && this.options.found.collectionBill() !== null;
    const bill =
      open.surface === "table"
        ? this.options.bill.partyBills.find((row) => row.workingOrderId === open.billId)
        : undefined;
    const zones = this.options.deviceZoneSelection()?.zones ?? this.options.profileServiceZones();
    const counterZone = zones.find(
      (zone) => zone.id === this.options.bill.counterServiceZoneId,
    )?.name;
    const counterBack =
      open.surface === "counter" && quiet ? t(open.found ? "floor.bills" : "tab.counter") : "";
    const openingBack =
      counterBack && counterZone && !open.found ? `${counterBack} · ${counterZone}` : counterBack;
    const counterBillName =
      counterBack || open.unpaidPark === true
        ? (this.options.placement.shownCounterBill()?.name ??
          this.options.placement.store.label ??
          t("tab.counter"))
        : "";
    const billName =
      open.found?.label ?? (this.options.payItems().billName(open) || counterBillName);
    const send = this.options.paymentsOut().get(open.billId);
    const stop = send?.dialogId === open.id ? send.readerStop : undefined;
    const reason = this.options.equipmentFlow().payReaderReason();
    const takesOrders = this.options.bill.capabilities.includes("take-orders");
    const itemsInvoice = this.options
      .payItems()
      .lineFor(takesOrders ? open : withoutItemsInvoice(open));
    const choice = this.options.payInvoiceChoice(open);
    const savedOnly = open.found && !open.printed && !choice.offered && choice.saved !== null;
    const guestFacts = {
      read: this.options.tableReads().linesRead,
      lines: this.options.bill.tabLines,
      revision: this.options.tabRevision(),
      legalName: this.options.issuer()?.venueName ?? "",
      table: open.found
        ? tablesTitle(open.found.invoice?.tables ?? []) || billName
        : (this.options.bill.tables.find((table) => table.id === this.options.bill.activeTableId)
            ?.label ?? ""),
      languages: this.options.receiptLanguages(),
      language:
        this.options.receiptLanguage().tableLanguage(open.billId) || this.options.invoiceLocale(),
    };
    const results = this.options.payResults();
    return html`<till-bill-pay-dialog
        .returnToCollection=${overCollection ? () => this.options.billPaying?.id === open.id && this.options.opening().backToCollection(open) : undefined}
        .payHistory=${quiet && !overCollection ? this.options.placement.navigation : undefined}
        .qrHistory=${quiet ? undefined : this.options.placement.navigation}
        .panelInset=${this.options.payOrderPanePlacement()(open.found ? "find-bill" : open).start}
        .unpaidPark=${open.unpaidPark === true}
        .foundBill=${open.found !== undefined}
        .finishedBill=${open.found?.finished === true}
        .quiet=${quiet}
        .printedTableBill=${issuedTableBill(open, this.options.bill.partyBills)}
        @pay-reopen=${(event: CustomEvent<ReopenedPaymentWay>) => this.#onPayReopen(open, event.detail, event.currentTarget!)}
        .billName=${billName}
        .openingBack=${open.found ? t("action.back") : openingBack}
        .paidBack=${counterBack}
        .counterZoneName=${counterZone ?? ""}
        .sumUpConnected=${this.options.sumUpConnected()}
        .otherCardMachines=${this.options.otherCardMachines()}
        .otherCardMachineVenue=${this.options.issuer()?.nif}
        .checkTimeOffered=${this.options.bill.checkTimeOffered}
        .retryBalance=${
          open.refusal?.balanceRead && !open.refunding && !open.asked
            ? async () => {
                await this.options.paymentChecks().retryBalance(open);
                const now = this.options.bill.billPayingNow(open.id);
                const pending = this.#takeOffSent;
                if (
                  pending &&
                  now?.balance?.payments.some(
                    (p) =>
                      p.method === "booking_advance" &&
                      p.saleId !== undefined &&
                      pending.key === this.#bookingKey(open, p.saleId),
                  )
                )
                  await this.#bookingApplied(open, now.balance);
              }
            : undefined
        }
        .refreshChoice=${async () => {
          const sentAt = results.nextTick();
          const balance = await readRefundBalance(this.options.app.api, open.billId);
          const now = this.options.bill.billPayingNow(open.id);
          if (balance && now && !now.busy && now.balance === open.balance)
            await results.showBillPayingBalance(open.id, open.billId, balance, sentAt);
        }}
        .changeSplit=${changeSplit(this.options.app, results, open)}
        .balance=${open.balance}
        .itemCapture=${this.options.captureOwner() === open.id ? this.options.captureWarning() : null}
        .lines=${open.lines}
        .courses=${this.options.openingHost.courses()}
        .way=${open.way}
        .amount=${open.amount}
        .asked=${open.asked}
        .preview=${open.preview}
        .quoteContext=${quiet ? this.options.paymentChecks().billPayQuoteContext(open) : ""}
        .retryQuote=${(request: TablePayQuoteRequest) => this.options.paymentChecks().onBillPayQuote(request)}
        .checkedQuote=${open.quote ?? null}
        .refusal=${open.refusal}
        .failedCardWarning=${open.surface === "counter" && !open.found && open.billId === this.options.placement.store.id ? counterFailedCard(this.options.placement.store, open.balance) : failedCard(open.found?.invoice?.failedCountedCard, open.balance?.outstanding)}
        .taken=${open.taken}
        .partyBills=${this.options.bill.partyBills}
        .replacePending=${(id: string, done: (balance: BillBalance) => void) => results.checkPending(open, id, "replace", done)}
        .countPending=${(id: string) => results.checkPending(open, id, "count-paid")}
        .cancelOnline=${
          this.options.canPayFromFloor()
            ? async (submissionId: string) => {
                const stop: BillReaderStop = { submissionId, status: "ready" };
                await requestBillReaderStop(this.options.app.api, open.billId, stop, () => {
                  const now = this.options.bill.billPayingNow(open.id);
                  if (now?.billId === open.billId)
                    this.options.billPaying = {
                      ...now,
                      busy: stop.status === "sending",
                      cancellingOnline: open.lines,
                      refusal:
                        stop.refusal ??
                        (stop.status === "unknown"
                          ? { code: "online_unanswered", onlineSubmissionId: submissionId }
                          : stop.status === "unavailable"
                            ? { code: "online_failed", onlineSubmissionId: submissionId }
                            : null),
                    };
                });
                await results.rereadBillPaying(open.id, open.billId);
              }
            : undefined
        }
        .checkPending=${(submissionId: string) => results.checkPending(open, submissionId)}
        .guestBill=${this.options.guestBill(open, bill, guestFacts)}
        .guestFacts=${guestFacts}
        @guest-bill-retry=${() => this.options.tableReads().refreshTableLines()}
        .tableTip=${this.options.tableTip()}
        @bill-pay-guest-done=${() => {
          if (this.options.billPaying?.id === open.id)
            this.options.billPaying = { ...this.options.billPaying, guestHandedBack: true };
        }}
        .rereadBalance=${() => results.rereadBillPaying(open.id, open.billId)}
        .takeOff=${async (saleId: string) => {
          const { id, billId } = open;
          const { app, bill, placement } = this.options;
          const key = this.#bookingKey(open, saleId);
          if (this.#takeOffSent?.key !== key) this.#takeOffSent = { key, id: crypto.randomUUID() };
          const sent = this.#takeOffSent.id;
          const session = placement.operatorSession();
          const current = () =>
            app.isConnected &&
            session === placement.operatorSession() &&
            bill.billPayingNow(id)?.billId === billId;
          let taken: BillBalance | null;
          try {
            taken = await payWholeAfterAnswer(this.options.tableAllergy(), billId, current, () =>
              app.api.takeOffBookingPayment(billId, sent, saleId),
            );
            if (!taken) return;
          } catch (error) {
            if (!mayHaveSaved(error, false) || !current()) throw error;
            const refreshed = await results.rereadBillPaying(id, billId);
            if (
              !refreshed?.payments.some(
                (p) => p.method === "booking_advance" && p.saleId === saleId,
              )
            )
              throw error;
            if (current()) await this.#bookingApplied(open, refreshed);
            return;
          }
          await results.showBillPayingBalance(id, billId, taken, results.nextTick());
          if (current()) await this.#bookingApplied(open, taken);
        }}
        .zeroClose=${counterZeroPay(
          open,
          () =>
            this.options.canPayFromFloor() &&
            !this.options.placement.submitting() &&
            !this.options.paymentSent(open.billId),
          () =>
            this.options.placement.store.id === open.billId
              ? this.options.bill.billPayingNow(open.id)
              : null,
          (pay) => (this.options.billPaying = pay),
          () =>
            this.options.app.api.closeZeroBill(open.billId, {
              ...counterZeroTender(this.options.takesCash(), this.options.bill.capabilities),
              revision: this.options.placement.store.revision,
              expectedEdit: this.options.placement.counterExpectedEdit(open.billId) ?? null,
              dining: this.options.placement.store.dining,
              shownInvoice: payInvoice.shownInvoiceFor(this.options.payInvoiceFacts(), open.billId),
              receiptLanguage: this.options.receiptLanguage().chosen(open.billId),
            }),
          (receipt) => results.showPaidTicket(open, receipt, null, {}),
          () => results.rereadBillPaying(open.id, open.billId),
        )}
        .paymentSlip=${this.paymentSlip(open.taken?.slipBillId ?? open.billId, open.taken?.pending === undefined ? open.taken?.slipPaymentId : undefined)}
        .refunded=${open.refunded}
        .showsRefundAcknowledgment=${this.options.billRefundAcknowledgment() !== null}
        .refundActions=${
          open.paymentsOnly && open.balance
            ? (refund: import("./api/payments-api.js").BillRefundView) =>
                refundActions(
                  open.balance!,
                  refund,
                  {
                    api: this.options.app.api,
                    permissions: this.options.bill.permissions,
                    capabilities: this.options.bill.capabilities,
                    refresh: (balance) => {
                      if (open.surface === "counter")
                        this.counterPaidBill().acceptRefundBalance(balance);
                      return results.showBillPayingBalance(
                        open.id,
                        open.billId,
                        balance,
                        results.nextTick(),
                      );
                    },
                  },
                  true,
                )
            : undefined
        }
        .paymentsOnly=${open.paymentsOnly === true}
        .busy=${open.busy}
        .confirmationLocked=${this.options.paymentChecks().billPayLocked(open)}
        .sentMachineName=${this.options.paymentChecks().lockedMachineName(open)}
        .tipsEnabled=${this.options.tipsEnabled()}
        .tipRates=${this.options.tipRates()}
        .deferredOffered=${this.options.deferredClose().offerFor(open)}
        .ownReceiptOffered=${open.printed !== true}
        .receiptDelivery=${this.#receiptDelivery(open, takesOrders && choice.invoice !== null, takesOrders && !!itemsInvoice?.line)}
        .invoiceChoiceOffered=${takesOrders && choice.offered}
        .invoiceReadOnly=${!takesOrders || !!savedOnly}
        .invoice=${savedOnly ? choice.saved : choice.invoice}
        .savedInvoice=${choice.saved}
        @pay-choose-invoice=${(event: Event) => this.#onPayChooseInvoice(open, (event.currentTarget as TillBillPayDialog).delivery.whole())}
        .receiptLanguage=${this.options.receiptLanguage().payLanguage(open)}
        @pay-choose-receipt-language=${() => this.options.receiptLanguage().chooseFromPay(open)}
        @pay-receipt-instead=${() => void this.options.invoiceRecipient().receiptInstead(open)}
        .itemsInvoice=${itemsInvoice}
        .printedCustomer=${this.options.payItems().printedCustomer(open)}
        @pay-items-choose-invoice=${() => void this.options.payItems().change(open)}
        @pay-items-receipt-instead=${() => this.options.payItems().receiptInstead(open)}
        .ownInvoice=${takesOrders ? this.options.payOwn().lineFor(open) : null}
        .simplifiedLimit=${this.options.simplifiedInvoiceLimit()}
        @pay-own-choose-invoice=${(event: CustomEvent<{ receiptAllowed: boolean }>) => void this.options.payOwn().change(open, event.detail.receiptAllowed)}
        @pay-own-receipt-instead=${() => this.options.payOwn().receiptInstead(open)}
        @pay-own-receipt-cleared=${() => this.options.payOwn().forget()}
        @pay-own-review-left=${() => this.options.payOwn().cancelRead()}
        .itemsBarred=${this.#itemsBarredFor(open)}
        .sentWithoutReceipt=${open.surface === "counter" && open.printed !== true}
        .counter=${open.surface === "counter"}
        .credited=${open.removed ? billNoticeText(open.removed, false) : billNoticeText(open.credited)}
        .cardReader=${this.options.cardReader()}
        .takesCash=${this.options.takesCash()}
        .receiptGuests=${open.surface === "table" ? defaultReceiptGuestCount(this.options.bill.orderParty) : null}
        .handheld=${this.options.handheldMode()}
        .boxOffline=${this.options.app.router?.waiting === true && this.options.app.router.noBoxAnswering}
        .boxNotice=${payConnectionNotice(this.options.app.router, this.options.paymentChecks().billPayLocked(open) || open.taken?.pending !== undefined)}
        .notice=${this.options.nfcNotice()}
        .nfcPermission=${this.options.nfcPermission()}
        .nfcUnavailable=${this.options.equipmentFlow().nfcUnavailable}
        .capabilities=${this.options.bill.capabilities}
        .takesReaderCard=${this.options.bill.capabilities.includes("integrated-card-payment")}
        .takesManualCard=${this.options.bill.capabilities.includes("hand-keyed-card-payment")}
        .tableName=${open.surface === "table" ? this.options.activeTableTitle() : ""}
        .equipment=${this.options.bill.deviceEquipment}
        .retryEquipment=${this.options.equipmentFlow().retrySheetEquipment}
        .canScan=${canFilm()}
        .fixedReader=${this.options.fixedPayReader()}
        .autoPicking=${this.options.payAutoPicking()}
        .cardUnanswered=${this.options.unknownCardOutcome().has(open.billId)}
        .readerReason=${reason?.line ?? null}
        .readerHint=${reason?.hint ?? null}
        .equipmentBusy=${this.options.equipmentBusy() || this.options.payPrinter().busy}
        .equipmentSaving=${this.options.payEquipmentSaving()}
        .equipmentErrors=${this.options.payEquipmentErrors()}
        .invoicePrinter=${takesOrders ? this.options.payPrinter().sheet(open, choice.invoice) : null}
        @pay-equipment-pick=${(event: CustomEvent<PayEquipmentPick>) =>
          void this.options.equipmentFlow().onPayEquipmentPick(event.detail)}
        @pay-equipment-sticker=${(event: CustomEvent<EquipmentCode>) => void this.options.payPrinter().sticker(event.detail)}
        @pay-equipment-nfc=${() => this.options.equipmentFlow().askNfc()}
        @bill-pay-use-tip=${async (event: CustomEvent<string>) => {
          if (!open.balance || open.busy) return;
          const receipt = this.#receipt(open, event);
          const amount = event.detail;
          const language = this.options.receiptLanguage().payLanguage(open);
          // Preview an exact contribution. Only the tip route may collect it.
          const asked: PayRequest = {
            choice: { kind: "contribution", amount },
            pay: { method: "cash", tendered: amount },
            useTip: {
              amount,
              outstanding: open.balance.outstanding,
              ...(language && { receiptLanguage: language }),
            },
          };
          await this.options.paymentChecks().onBillPayPreview(asked);
          const checked = this.options.bill.billPayingNow(open.id);
          if (checked?.asked === asked && checked.preview)
            await results.onBillPayConfirm({}, receipt);
        }}
        @bill-pay-preview=${(event: CustomEvent<PayRequest>) => void this.options.paymentChecks().onBillPayPreview(event.detail)}
        @bill-pay-quote=${(event: CustomEvent<TablePayQuoteRequest>) => void this.options.paymentChecks().onBillPayQuote(event.detail)}
        @bill-pay-quote-stale=${() => (this.options.paymentChecks().quoteRead = undefined)}
        .checkingReader=${send?.dialogId === open.id && send.checking}
        .readerStop=${stop?.status ?? null}
        .readerPaymentInFlight=${send?.dialogId === open.id && send.shown.asked.card?.entry === "reader"}
        .readerStopRefusal=${stop?.refusal ?? null}
        @bill-pay-stop=${() => void results.onBillPayStop()}
        @bill-pay-confirm=${(event: CustomEvent<BillPayConfirmDetail | null>) =>
          (!overCollection ||
            this.options.opening().observation?.api === this.options.app.api ||
            (this.options.billPaying?.id === open.id &&
              this.options.found.collectionBill()?.workingOrderId === open.billId &&
              this.options.paymentChecks().billPayLocked(open) &&
              !this.options.paymentChecks().billPaymentSending(open.billId))) &&
          void results.onBillPayConfirm(event.detail ?? {}, this.#receipt(open, event))}
        @bill-pay-reader-missing=${() => this.options.paymentChecks().onBillPayReaderMissing(open)}
        @bill-pay-edit=${() => this.options.paymentChecks().onBillPayEdit()}
        @bill-pay-deferred=${(event: Event) => this.options.deferredClose().openFromBillPay(this.#receipt(open, event, true))}
        @bill-pay-close=${() => this.#dismissPay(open)}
        @bill-refund=${(event: Event) => this.options.refunds().onBillRefund(event)}
        @bill-refund-acknowledgment-close=${() => void this.options.refunds().closeBillRefundAcknowledgment(true)}
        @bill-refund-acknowledgment=${(event: CustomEvent<{ refundId: string }>) =>
          void this.options.refunds().openBillRefundAcknowledgment(open, event.detail.refundId)}
      >
        ${this.options.refunds().renderAcknowledgment()}
      </till-bill-pay-dialog>
      ${this.options.refunds().renderBillRefunding()}`;
  }

  /** Before its balance is read, a Counter bill in the collect stage is taken as placed. */
  #itemsBarredFor(open: BillPaying): StringKey | null {
    const counter = open.surface === "counter";
    const mode = this.options.counterOrderMode();
    const placed = this.options.placement.stage() === "collect" ? "placed" : undefined;
    return itemsBarredReason({
      found: open.found !== undefined,
      counter,
      printed: open.printed === true,
      paysAfterSending: mode?.orderId === open.billId && mode.mode === "ticket_then_pay",
      status:
        open.balance?.status ??
        (counter
          ? placed
          : this.options.bill.partyBills.find((bill) => bill.workingOrderId === open.billId)
              ?.status),
    });
  }
  #onPayReopen(open: BillPaying, way: ReopenedPaymentWay, dialog: EventTarget): void {
    const reopen = () => {
      const current = this.options.bill.billPayingNow(open.id);
      if (
        current === null ||
        current.busy ||
        this.options.paymentChecks().billPayLocked(current) ||
        this.options.bill.activeTabId !== current.billId ||
        this.options.unknownCardOutcome().has(current.billId) ||
        !this.options.canPayFromFloor() ||
        !issuedTableBill(current, this.options.bill.partyBills)
      )
        return;
      this.options.cancelCredit().openForPayment(current.billId, way);
    };
    // As on a bill not printed, leaving Whole bill does not ask about the guest's tip.
    this.options.requestLeave(reopen, "navigation", way.agreed === null ? [] : [dialog]);
  }

  #onPayChooseInvoice(open: BillPaying, whole: boolean): void {
    const { offered, receiptSaleId: receipt, reopened } = this.options.payInvoiceChoice(open);
    if (receipt !== undefined)
      return this.options.requestLeave(() =>
        this.options.opening().openReceiptFromPay(open, receipt, false),
      );
    if (!offered) return;
    if (reopened)
      return void this.options.invoiceRecipient().changeReopened(open, reopened, this.options);
    this.options
      .invoiceRecipient()
      .chooseFromPay(
        open,
        whole &&
          (this.#offer?.id !== open.id ||
            this.#offer.billId !== open.billId ||
            this.#offer.options?.emailAvailable === true),
      );
  }
  renderPresentedPaying(): TemplateResult | typeof nothing {
    const open = this.options.wholePay().presentedNow();
    if (open === null) return nothing;
    const found = open.found ? this.options.found.collectionBill() : null;
    const bill =
      found === null
        ? this.options.bill.partyBills.find((row) => row.workingOrderId === open.billId)
        : undefined;
    const view =
      found !== null
        ? foundPayView(found)
        : bill && {
            amount: bill.outstanding,
            tableName: this.options.activeTableTitle(),
            billName: billLabel(bill),
            canPayInParts:
              !bill.receiptAvailable &&
              !this.options.unknownCardOutcome().has(open.billId) &&
              compareDecimal(decimal(bill.outstanding), decimal("0")) > 0,
            deferredOffered: this.options.deferredClose().offerOn(bill),
          };
    if (view === undefined) return nothing;
    const reason = this.options.equipmentFlow().payReaderReason();
    const canPayInParts = view.canPayInParts;
    return html`<till-presented-pay-dialog
      .panelInset=${this.options.payOrderPanePlacement()(open.found ? "find-bill" : open).start}
      .sumUpConnected=${this.options.sumUpConnected()}
      .otherCardMachines=${this.options.otherCardMachines()}
      .otherCardMachineVenue=${this.options.issuer()?.nif}
      .checkTimeOffered=${this.options.bill.checkTimeOffered}
      .open=${true}
      .amount=${view.amount}
      .tableName=${view.tableName}
      .billName=${view.billName}
      .takesCash=${this.options.takesCash()}
      .readerOnly=${this.options.readerOnly(open.billId)}
      .recordedLater=${this.options.unknownCardOutcome().get(open.billId)?.recordedLater === true}
      .capabilities=${this.options.bill.capabilities}
      .equipment=${this.options.bill.deviceEquipment}
      .boxOffline=${this.options.app.router?.waiting === true && this.options.app.router.noBoxAnswering}
      .boxNotice=${payConnectionNotice(this.options.app.router, this.options.found.unanswered.has(open.billId))}
      .notice=${this.options.nfcNotice()}
      .nfcPermission=${this.options.nfcPermission()}
      .nfcUnavailable=${this.options.equipmentFlow().nfcUnavailable}
      .fixedReader=${this.options.fixedPayReader()}
      .autoPicking=${this.options.payAutoPicking()}
      .cardUnanswered=${this.options.unknownCardOutcome().has(open.billId)}
      .readerReason=${reason?.line ?? null}
      .readerHint=${reason?.hint ?? null}
      .equipmentBusy=${this.options.equipmentBusy()}
      .equipmentSaving=${this.options.payEquipmentSaving()}
      .equipmentErrors=${this.options.payEquipmentErrors()}
      .busy=${this.options.placement.submitting() || (found !== null && this.options.findBillBusy())}
      .checkingReader=${this.options.checkingReaderDialog() === open.id}
      .readerStop=${this.options.directReaderControl(open.billId, open.id)}
      .pendingSimulationOutcome=${this.options.cardProvider() === "simulator" ? this.options.app.api.pendingSimulationOutcome(open.billId) : undefined}
      .refusal=${open.refusal}
      .failedCardWarning=${failedCard(found?.failedCountedCard, view.amount)}
      .confirmation=${this.options.found.unanswered.get(open.billId)}
      .canPayInParts=${canPayInParts}
      .deferredOffered=${view.deferredOffered}
      @pay-equipment-pick=${(event: CustomEvent<PayEquipmentPick>) =>
        void this.options.equipmentFlow().onPayEquipmentPick(event.detail)}
      @pay-equipment-sticker=${(event: CustomEvent<EquipmentCode>) =>
        void this.options.equipmentFlow().pickUpSticker(event.detail)}
      @pay-equipment-nfc=${() => this.options.equipmentFlow().askNfc()}
      @presented-pay=${(event: CustomEvent<PresentedPayDetail>) =>
        void (found === null
          ? this.options.wholePay().presentedTender.pay(event.detail)
          : this.options.foundBillPay().payFromPay(open.id, event.detail))}
      @presented-pay-resend=${() =>
        void (found === null
          ? this.options.wholePay().presentedTender.resend()
          : this.options.foundBillPay().resend(open.id))}
      @presented-pay-step-change=${this.options.placement.navigation.collectionChanged}
      @presented-pay-parts=${() => {
        if (
          !canPayInParts ||
          this.options.placement.submitting() ||
          this.options.wholePay().presentedNow(open.id) === null
        )
          return;
        this.options.wholePay().closePresented(open.id);
        void this.options
          .paymentChecks()
          .openBillPaying("contribution", this.options.paymentChecks().payLinesOnScreen());
      }}
      @presented-pay-deferred=${() => this.options.deferredClose().openFromPresentedPay()}
      @presented-pay-close=${() => (found === null ? this.options.placement.navigation.dismissPay("table") : this.options.wholePay().closePresented(open.id))}
    ></till-presented-pay-dialog>`;
  }
  renderSettlementDocument(counterPaid?: ReturnType<CounterPaidSettlement["view"]>) {
    const document = this.options.settlementDocument();
    if (document === null) return nothing;
    return settlementDocumentView({
      capture: this.options.captureOwner() === document ? this.options.captureWarning() : null,
      document,
      result: this.options.bill.result!,
      paidTable: {
        ...this.options.settlement().view(),
        ...(document.surface === "counter" && document.earlierCards?.counted
          ? {
              table: t(document.found ? "floor.bills" : "tab.counter"),
              backLabel: document.found ? undefined : t("paid.counter_back"),
            }
          : {}),
      },
      counterPaid,
      panelInset: this.options.payOrderPanePlacement()(
        document.found
          ? "find-bill"
          : {
              surface: document.surface,
              // Split Paid stays in the source basket’s column.
              billId: counterPaid
                ? this.options.placement.store.id
                : (this.options.bill.activeTabId ?? this.options.ticketWorkingOrderId() ?? ""),
            },
      ).start,
      paymentSlip: this.paymentSlip(this.options.ticketWorkingOrderId(), document.slipPaymentId),
      canOpenDrawer: this.options.mayOpenDrawer(),
      canPrintReceipt: this.options.bill.mayPrintReceipt,
      invoiceLocale: this.options.invoiceLocale(),
      invoicePrintersEnabled: this.options.deviceId !== undefined,
      documentDelivery: this.options.documentDelivery(),
      close: (detail: SettlementDocumentClose) => {
        if (typeof detail === "string" || (detail != null && "way" in detail))
          return this.options.placement.navigation.closePayReceipt(detail);
        this.options.placement.navigation.closePayReceipt(null, detail !== null);
        if (detail !== null && "counter" in detail && document.keepsBasket)
          this.options.onNewSale(() =>
            this.options.app.renderRoot.querySelector("till-counter-screen")?.returnToOverview(),
          );
      },
    });
  }
}
