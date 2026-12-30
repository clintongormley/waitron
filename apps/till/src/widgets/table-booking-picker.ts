import type { FloorBookingChoice } from "@waitron/module";
import { html, nothing } from "lit";
import { isNetworkFailure } from "../api/client.js";
import { codeMessage } from "../i18n/codes.js";
import type { TillApp } from "../till-app.js";
import { asRefusal } from "../state/draft-sync.js";
import { payWholeAfterAnswer } from "../state/payment-allergy.js";
import { formatMoney } from "@waitron/shared";
import { currentLocale, fill, t } from "../i18n/t.js";
import { waitingAmount } from "./booking-payment-choice.js";
import type { FoundBooking } from "../api/find-bill-types.js";
import { bookingPicker } from "./booking-picker.js";
import { firstReadNotice } from "./first-read-notice.js";
import { partyTablesLabel } from "./table-targets.js";

export class TableBookingPicker {
  constructor(private readonly options: TillApp["viewOptions"]) {}
  render: () => unknown = () => nothing;

  open() {
    const { app, bill, placement, tableReads } = this.options;
    const { api } = app;
    const { orderParty: party, activeTableId: table, activeTabId: id } = bill;
    if (!party || !table || !id) return;
    const session = placement.operatorSession();
    const current = () =>
      app.isConnected &&
      session === placement.operatorSession() &&
      bill.activeTabId === id &&
      bill.orderParty?.id === party.id &&
      this.render === view;
    let query = "",
      refusal = "",
      busy = false,
      failed = false;
    let choices: FloorBookingChoice[] | undefined;
    const update = () => app.requestUpdate();
    const close = () => {
      this.render = () => nothing;
      update();
    };
    let old: FoundBooking | undefined;
    const read = async () => {
      failed = false;
      choices = undefined;
      update();
      try {
        const linked = bill.partyBills.find((b) => b.seatedBookingId)?.seatedBookingId;
        old = linked ? (await api.getBooking(linked)).booking : undefined;
        choices = (await api.getSeatBooking(table, [], "choices"))?.choices ?? [];
      } catch {
        failed = true;
      }
      update();
    };
    let retry: { id: string; send: () => Promise<{ workingOrderId: string }> } | undefined;
    const save = async (
      choice: Pick<FloorBookingChoice, "id" | "tableId" | "paid">,
      clear = false,
    ) => {
      const target = bill.partyBills.find((b) => b.workingOrderId === id);
      if (!current() || busy || !target || (retry && retry.id !== choice.id)) return;
      busy = true;
      update();
      const request = {
        partyId: party.id,
        expectedPartyRevision: bill.orderParty!.revision,
        workingOrderId: id,
        revision: target.revision,
        previousBookingId: old?.id ?? null,
        clear,
        ...(old?.move &&
          old.move.fromOrderId !== id && {
            fromOrderId: old.move.fromOrderId,
            fromRevision: old.move.fromRevision,
          }),
        fromTableId: choice.tableId,
        paid: choice.paid ?? null,
      };
      const submission = crypto.randomUUID();
      const send =
        retry?.send ?? (() => api.assignBookingPayments({ id: choice.id }, request, submission));
      try {
        const result = await payWholeAfterAnswer(this.options.tableAllergy(), id, current, send);
        if (!result || !current()) return;
        close();
      } catch (error) {
        if (!current()) return;
        if (isNetworkFailure(error)) {
          retry = { id: choice.id, send };
          return void (refusal = t("deferred_close.unanswered"));
        }
        retry = undefined;
        const code = asRefusal(error)?.refused ?? "server.internal";
        refusal = codeMessage(code);
        if (
          ["booking.payments_changed", "working_order.out_of_date", "party.out_of_date"].includes(
            code,
          )
        ) {
          await tableReads().retakePartyFromFloor();
          if (!current()) return;
          const refreshed = await tableReads().loadPartyBills();
          if (!current()) return;
          await read();
          if (code !== "booking.payments_changed" || !current()) return;
          refusal = t("found_booking.closed");
          if (!old || old.id !== request.previousBookingId || old.move) return;
          const linked = refreshed.bills?.find((b) => b.seatedBookingId === old?.id);
          if (!linked?.hasPayments) return;
          const balance =
            linked.workingOrderId === id
              ? (await refreshed.balance) && this.options.billBalance()
              : await api.getBillBalance(linked.workingOrderId).catch(() => null);
          const affected = old.payments.find(
            (p) =>
              p.usedOn?.refunded ||
              p.usedOn?.refundedOutside ||
              (balance && balance.payments.some((b) => b.saleId === p.saleId && b.keptTip)),
          );
          if (affected)
            refusal = fill(t("seat.refunded_or_tip"), {
              name: old.contactName,
              amount: formatMoney(affected.total, currentLocale()),
            });
        }
        return;
      } finally {
        busy = false;
        update();
      }
      await tableReads().loadPartyBills();
      await tableReads().loadBillBalance();
    };
    const view = () =>
      current()
        ? bookingPicker(
            choices ?? [],
            partyTablesLabel(party, bill.tables),
            query,
            (value) => {
              if (busy) return;
              if (value === undefined) return close();
              query = value;
              update();
            },
            (choice) => void save(choice),
            {
              busy,
              refusal,
              clear:
                old && choices && !query
                  ? html`<wt-answer-row
                      .label=${t("seat.none")}
                      .description=${fill(t(waitingAmount(old) ? "seat.return_paid" : "seat.return"), { name: old.contactName, amount: waitingAmount(old) })}
                      ?disabled=${busy}
                      @click=${() => old && save(old, true)}
                    ></wt-answer-row>`
                  : undefined,
              notice: choices
                ? undefined
                : firstReadNotice(failed ? { failed: "seat.bookings_failed" } : "waiting", read),
            },
          )
        : nothing;
    this.render = view;
    void read();
  }
}
