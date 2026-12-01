import type { PartyAllergyRead } from "@waitron/module";
import type { AllergyFieldRefusal } from "./widgets/party-allergy-dialog.js";
import type { CounterError } from "./state/counter-error.js";
import { profileZoneRefusal } from "./state/refusal-errors.js";
import { asRefusal } from "./state/draft-sync.js";
import { countText, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import type { CancellationRead } from "./api/line-cancel-types.js";
import type { StringKey } from "./i18n/strings.js";
import type { PartyBill } from "./api/floor-api.js";
import type { BillPaymentResult } from "./api/payments-api.js";
import { isOrderGone } from "./state/counter-copies-read.js";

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

export function submittedText(tally: { fired: number; held: number; joined: number }): string {
  const count = (n: number, many: StringKey, one: StringKey) =>
    n === 0 ? [] : [countText(n, many, one)];
  return [
    ...count(tally.fired, "table.submitted_fired", "table.submitted_fired_one"),
    ...count(tally.held, "table.submitted_held", "table.submitted_held_one"),
    ...(tally.joined === 0 ? [] : [t("table.submitted_joined")]),
  ].join(" ");
}
