import type { PartyAllergyRead } from "@waitron/module";
import type { AllergyFieldRefusal } from "./widgets/party-allergy-dialog.js";
import type { CounterError } from "./state/counter-error.js";
import { profileZoneRefusal } from "./state/refusal-errors.js";
import { asRefusal } from "./state/draft-sync.js";
import { t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { CancellationRead } from "./api/line-cancel-types.js";
import type { PartyBill } from "./api/floor-api.js";
import type { BillPaymentResult } from "./api/payments-api.js";
import { isOrderGone } from "./state/counter-copies-read.js";
import { decimal, sumDecimals } from "@waitron/shared";
import type { TillApi } from "./api/client.js";
import type { RefundLink } from "./api/line-cancel-types.js";
import type { BillReaderStop } from "./state/bill-reader-stop.js";
import type { BillEditConflict } from "./state/bill-edit-conflicts.js";
import type { CancellingItem } from "./state/bill-windows.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "./state/draft-sync.js";
import type { WorkingOrderStore } from "./state/working-order.js";
import { cancelRefundOf, type CancelItemChoice } from "./state/cancel-answers.js";
import { trimQuantity } from "./widgets/dish-format.js";
import type { GiveBackFill } from "./widgets/give-back-dialog.js";

/** The most dishes one move request may name (`POST /api/working-orders/:id/lines/move-station`). */
export const MOVE_STATION_MAX_LINES = 100;

export function allergyFieldRefusal(error: unknown): AllergyFieldRefusal | undefined {
  if (
    typeof error !== "object" ||
    error === null ||
    !("field" in error) ||
    typeof error.field !== "string"
  )
    return undefined;
  const path = /^guests\.(\d+)\.(who|allergens|note)$/.exec(error.field);
  const field = path?.[2];
  const guestIndex = path === null ? NaN : Number(path[1]);
  return Number.isSafeInteger(guestIndex) &&
    (field === "who" || field === "allergens" || field === "note")
    ? { guestIndex, field, message: codeMessage(asRefusal(error)?.refused ?? "allergy.invalid") }
    : undefined;
}
export const dishesKey = (view: PartyAllergyRead) => JSON.stringify(view.dishes);

export const PRESENTED_CARD_REFUSALS = {
  declined: "declined",
  network_unavailable: "card_network",
  timeout: "card_timeout",
} as const;

export function guestField(count: number | null): string {
  return count === null ? "" : String(count);
}

export function heldOrderLoadRefusal(error: unknown): CounterError {
  if (isOrderGone(error)) return "held.stale";
  return profileZoneRefusal(error) ?? "held.open_failed";
}

export function sameFinishContext(
  a: CancellationRead["context"],
  b: CancellationRead["context"],
): boolean {
  const values = (context: CancellationRead["context"]) => [
    context.billStatus,
    context.stage,
    context.components
      .map((row) => [
        row.id,
        row.lineId,
        row.state,
        row.firedAt,
        row.holdPaperQueued,
        row.requestedAt,
        row.stationId,
        row.quantity,
        row.kitchenQuantity,
        row.servedQuantity,
        row.cancelledQuantity,
      ])
      .sort(
        (x, y) =>
          String(x[1]).localeCompare(String(y[1])) || String(x[0]).localeCompare(String(y[0])),
      ),
  ];
  return JSON.stringify(values(a)) === JSON.stringify(values(b));
}

/** Refusals the server can raise before it looks the submission id up (`resolvePayReader`,
 * `apps/server/src/till-card-collector.ts`). */
export const READER_REFUSED_BEFORE_LOOKUP: ReadonlySet<unknown> = new Set([
  "reader.not_held",
  "reader.payment_in_progress",
]);

/** A card the reader did not charge: nothing was recorded on the bill. */
export const NOT_CHARGED_OUTCOMES = new Set<BillPaymentResult["outcome"]>([
  "declined",
  "failed",
  "network_unavailable",
]);

/** Whether the till's stop ended a bill payment, given the reader stop's answer (`stop`): the
 * reader took the stop, or a Stripe reader whose stop got no sure answer declined the payment
 * without a reason. */
export function stoppedOnReader(
  stop: BillReaderStop["status"] | undefined,
  stripeReader: boolean,
  result: Pick<BillPaymentResult, "outcome" | "failureReason">,
): boolean {
  return (
    stop === "requested" ||
    (stripeReader &&
      stop === "unknown" &&
      result.outcome === "declined" &&
      result.failureReason === undefined)
  );
}

/** Fields of a payment's ask that a preview refuses for what was typed alone. */
export const TYPED_FIELDS = new Set(["tendered", "amount", "shareOf", "addedTip"]);

/** Refusals after which the bill may already be cancelled: no answer, and `working_order.not_placed`,
 * which a cancel gets once an earlier cancel of the same bill has been made. */
export const CANCEL_MAY_HAVE_LANDED = new Set(["network", "working_order.not_placed"]);

/** Refusals about the reason chosen, after which the reasons are read again. */
export const REASON_REFUSALS = new Set([
  "adjustment.action_not_allowed",
  "adjustment_reason.not_found",
]);

/** A read of the party's bills: the party it was for (null when there was none), the bills (null
 * when the read failed), and its generation, current until a later read starts or
 * {@link #forgetParty} clears the order. */
export interface ReadBills {
  /** The read's number; -1 for a read not made, which no read's number can equal. */
  read: number;
  partyId: string | null;
  bills: PartyBill[] | null;
  /** A background read not made, or set aside, because of this till's own change to the bills. */
  setAside?: true;
  balance?: Promise<boolean>;
}

export async function takeOverRemoteConflict(
  api: TillApi,
  { partyId, edit }: BillEditConflict,
): Promise<string | null> {
  const { draftId, draftRevision } = edit;
  if (draftId === null || draftRevision === null) return t("table.take_over_changed");
  const limit = limited(TABLE_REQUEST_LIMIT_MS);
  try {
    await api.takeOverDraft(
      partyId,
      draftId,
      { revision: draftRevision, expectedEdit: edit, submissionId: crypto.randomUUID() },
      { signal: limit.signal },
    );
    return null;
  } catch (error) {
    const code = (error as { code?: string } | undefined)?.code;
    if (
      code === "draft.taken_over" ||
      code === "draft.out_of_date" ||
      code === "draft.not_found" ||
      code === "draft.already_submitted"
    )
      return t("table.take_over_changed");
    return code === undefined ? t("table.error") : codeMessage(code);
  } finally {
    limit.done();
  }
}

export function cancelRefundFill(
  open: CancellingItem,
  choice: CancelItemChoice,
  links: RefundLink[],
): GiveBackFill | undefined {
  const ids = open.lineIds ?? [open.lineId];
  const dishes = choice.consent.context.components.filter((row) => ids.includes(row.lineId));
  if (dishes.length === 0) return undefined;
  const own = cancelRefundOf(
    choice.consent,
    open.lineIds !== undefined,
    sumDecimals(dishes.map((row) => decimal(row.cancelledQuantity))),
    choice.quantity,
  );
  if (own === undefined) return undefined;
  return {
    cancellationIds: links.map((link) => link.adjustmentId),
    reasonId: choice.reasonId ?? "",
  };
}

export function basketPayload(store: WorkingOrderStore): string {
  return JSON.stringify([
    store.label ?? null,
    store.lines.map((line) => [
      line.product.id,
      line.product.menuItemId ?? null,
      line.product.variantId ?? null,
      line.product.menuVersionId ?? null,
      line.workingOrderLineId ?? null,
      trimQuantity(line.quantity),
      line.note ?? null,
      line.makeAt ?? null,
      (line.extras ?? [])
        .map((pick) => JSON.stringify([pick.listId, pick.productId, pick.quantity]))
        .sort(),
      (line.options ?? []).map((answer) => JSON.stringify([answer.listId, answer.labelId])).sort(),
    ]),
    store.kitchenNote,
  ]);
}
