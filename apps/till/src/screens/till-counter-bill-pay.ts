import type { AllergyPatch } from "@waitron/module";
import type { LateSend } from "../api/drafts-api.js";
import type { HeldOrderSummary } from "../api/orders-api.js";
import type { BillPaymentChecks } from "../state/bill-payment-checks.js";
import type { BillPaying } from "../state/table-pay-quote.js";
import { counterSaleLines, readCounterLines } from "../state/counter-round.js";
import { isCustomItemRefusal } from "../state/custom-item-refusal.js";
import * as customRates from "../state/custom-item-rates.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { joinedAgreement, lateSendApprovalAsked, lateSendAsked } from "../state/late-send.js";
import {
  dropChoiceOnNothingToPay,
  saveReceiptForNothing,
  type CounterNothingToPay,
} from "../state/counter-nothing-to-pay.js";
import { counterError } from "../state/refusal-errors.js";
import type { StoredLines } from "../widgets/basket.js";
import { askCounterClosedZone } from "../widgets/late-send-prompts.js";
import { refusalOf, type CloseWay } from "../state/close-paid-bill.js";
import type { CounterPaidBill } from "./counter-paid-bill.js";
import { counterSetMenuPrices } from "./counter-set-menu-prices.js";
import type { CounterPlacementOptions, TillCounterPlacement } from "./till-counter-placement.js";

interface Host extends Pick<BillPaymentChecks, "counterPayLines" | "openBillPaying"> {
  placement: Pick<TillCounterPlacement, "parkForPayment" | "syncIfDirty" | "askCounterDeadEnds">;
  defer(billId: string, visit: number): Promise<void>;
  basketHeld(): boolean;
  basketPaidInPart(): HeldOrderSummary | undefined;
  billPaying(): BillPaying | null;
  /** Closes a saved order that owes nothing, in place of opening Pay. */
  paidBill(): Pick<CounterPaidBill, "nothingDue" | "press" | "refused" | "reread">;
  nothingToPay(): CounterNothingToPay;
  setSubmitting(value: boolean): void;
  setSendingTender(value: "pay" | null): void;
}

export class TillCounterBillPay {
  constructor(
    private readonly options: CounterPlacementOptions,
    private readonly host: Host,
  ) {}

  async onCounterBillPay(
    event: Event,
    retried = false,
    lateSend?: LateSend,
    closedZoneId?: string,
  ): Promise<void> {
    if (
      this.options.submitting() ||
      this.host.billPaying() !== null ||
      this.host.basketHeld() ||
      (this.options.store.lines.length === 0 && this.host.basketPaidInPart() === undefined)
    )
      return;
    const { defer, close } =
      (event as CustomEvent<{ defer?: boolean; close?: CloseWay } | undefined>).detail ?? {};
    if (defer && !this.options.capabilities().includes("close-deferred")) return;
    if (this.options.refuseOverLimit(false)) return;
    const retry = (confirmed: LateSend | undefined, zoneId = closedZoneId) =>
      this.onCounterBillPay(event, false, joinedAgreement(lateSend, confirmed), zoneId);
    if (customRates.askBasketRates(this.options.store, this.options.rates.ask, retry)) return;
    if (
      this.options.counterService()?.zoneOpen !== false &&
      this.options.askLateSendAtCounter(lateSend, retry)
    )
      return;
    this.options.noteSend();
    const id = this.options.store.id;
    const allergy = (event as CustomEvent<{ allergy?: AllergyPatch }>).detail?.allergy;
    const basketVisit = this.options.store.loadGeneration;
    const session = this.options.operatorSession();
    const basketLines = [...this.options.store.lines];
    let refused = false;
    let deadEnd: string | undefined;
    let closing = false;
    const { store, menuOffers } = this.options;
    const toReceipt =
      close !== undefined &&
      !counterSetMenuPrices(menuOffers.currentCounterSetMenuBill?.setMenus, store).hasSetMenus &&
      dropChoiceOnNothingToPay(this.host.nothingToPay());
    this.host.setSubmitting(true);
    this.host.setSendingTender("pay");
    try {
      if (!this.options.store.persisted) {
        if (
          !(await this.host.placement.parkForPayment(
            session,
            basketVisit,
            lateSend,
            closedZoneId,
            allergy,
          ))
        )
          return;
        if ((await this.options.reloadCounterOrder(id, session)) !== "read")
          return this.options.holdUnreadCustomLine(id, session, basketVisit);
      } else if (
        !(await this.host.placement.syncIfDirty(
          id,
          counterSaleLines(this.options.store),
          [...this.options.store.lines],
          this.options.store.label,
          lateSend,
          closedZoneId,
          allergy,
        )) ||
        basketVisit !== this.options.store.loadGeneration
      ) {
        if (close) this.host.paidBill().reread(id, basketVisit);
        return;
      }
      if (this.options.hasLeftCounterOrder(id, session)) return;
      if (toReceipt && !(await saveReceiptForNothing(this.host.nothingToPay()))) return;
      // Items chooses from the dishes last read. Unread ones are read only once sent: an unsent
      // order whose dishes could not be read is still paid, with nothing to choose.
      const listed = this.options.counterLines();
      const dishesStale =
        listed === null
          ? this.options.stage() === "collect"
          : listed.orderId !== id || listed.revision !== this.options.store.revision;
      const choiceRevision = await this.options.saveInvoiceChoice(
        id,
        this.options.counterExpectedEdit(id),
      );
      if (choiceRevision !== undefined) {
        if (this.options.hasLeftCounterOrder(id, session)) return;
        this.options.store.markChoiceSaved(choiceRevision);
        // Saved at the revision the dishes were read at, so they are still those dishes.
        if (!dishesStale && listed !== null && this.options.counterLines() === listed)
          this.options.setCounterLines({ ...listed, revision: choiceRevision });
      }
      closing = close !== undefined && (await this.host.paidBill().nothingDue(id));
      if (
        !closing &&
        dishesStale &&
        !(await this.#rereadCounterDishes(id, listed)) &&
        (await this.options.reloadCounterOrder(id, session)) !== "read"
      )
        return;
      if (defer) return await this.host.defer(id, session);
    } catch (error) {
      refused = true;
      if (this.options.askChangedDish(error, "pay", () => retry(lateSend))) return;
      if (!this.options.hasLeftCounterOrder(id, session)) {
        if (
          askCounterClosedZone(
            error,
            this.options.presentLateSend,
            basketLines,
            retry,
            () =>
              !this.options.hasLeftCounterOrder(id, session) &&
              basketVisit === this.options.store.loadGeneration,
          )
        )
          return;
        const asked = lateSendAsked(error, basketLines);
        if (asked !== undefined) return this.options.openCounterLateSend(asked, retry);
        const approval = lateSendApprovalAsked(error, lateSend);
        if (approval !== undefined)
          return await this.options.askLateSendApproval(
            approval.lateSend,
            approval.pinError,
            retry,
          );
        if (isCustomItemRefusal(error))
          return void this.options.customItemPinAgain(() => retry(lateSend));
        const stale = (error as { code?: string }).code === "working_order.out_of_date";
        this.options.say(close && stale ? refusalOf(error) : counterError(error, "sale.error"));
        // The basket itself is saved, so reading the order again loses none of its dishes.
        if (close && store.persisted && !store.dirty) await this.host.paidBill().refused(id, error);
      }
      const code = (error as { code?: string }).code ?? "";
      if (!retried && ["station.no_replacement", "route.station_inactive"].includes(code))
        deadEnd = code;
    } finally {
      this.host.setSubmitting(false);
      this.host.setSendingTender(null);
    }
    if (refused) {
      if (
        deadEnd !== undefined &&
        (await this.host.placement.askCounterDeadEnds(
          "place",
          false,
          deadEnd === "route.station_inactive",
        ))
      ) {
        this.options.say(undefined);
        await this.onCounterBillPay(event, true, lateSend, closedZoneId);
      }
      return;
    }
    if (this.options.hasLeftCounterOrder(id, session)) return;
    if (closing) return await this.host.paidBill().press(id, close!);
    await this.host.openBillPaying("whole", this.host.counterPayLines(), undefined, {
      surface: "counter",
      billId: id,
      visit: session,
      counterPayPanel: true,
    });
  }

  /** Items' dishes alone, read again after the basket's own saves: true once at its revision. */
  async #rereadCounterDishes(id: string, listed: StoredLines | null): Promise<boolean> {
    if (listed?.orderId !== id) return false;
    const visit = this.options.store.loadGeneration;
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const read = await readCounterLines(this.options.api(), id, limit.signal);
      if (
        read?.revision !== this.options.store.revision ||
        visit !== this.options.store.loadGeneration
      )
        return false;
      this.options.setCounterLines(read);
      return true;
    } finally {
      limit.done();
    }
  }
}
