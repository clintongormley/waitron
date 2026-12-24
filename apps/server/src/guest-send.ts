import type { Transaction } from "@waitron/db";
import {
  ALLERGEN_CODES,
  AppError,
  canonicalAllergens,
  isValidGuestCount,
  isUuid,
} from "@waitron/shared";
import { bodyId, invalid, object } from "./menu-request-fields.js";
import { requireBillOfParty, runServiceCommand } from "./parties.js";
import type { KeyRing } from "@waitron/credentials";
import { answer, refuse, type CollectionDeps } from "./collection-send.js";
import { currentGuestMenu, guestTableHeader } from "./guest-table.js";
import { resolveVisit } from "./guest-visit.js";
import { refuseRefundInProgress, refusePendingPartPayment } from "./working-order-edit-state.js";
import { guestBasket, only, quoteGuestBasket, refused } from "./guest-order.js";
import { VENUE_SERVICE } from "./modules.js";
import { routingOnce } from "./working-order-kitchen-fire.js";

function submission(value: unknown) {
  if (typeof value !== "string" || !isUuid(value) || /[A-F]/.test(value)) invalid("submissionId");
  return value;
}

export function runTableSubmission<T>(
  tx: Transaction,
  pass: string,
  value: unknown,
  place: (body: Record<string, unknown>) => Promise<T>,
) {
  const body = object(value, "body");
  const submissionId = submission(body.submissionId);
  // Nest the body so the staff command's revision exclusions cannot hide a changed request.
  return runServiceCommand(
    tx,
    { kind: "guest" },
    submissionId,
    "guest.table",
    { path: "/_order/api/orders", pass, body },
    () => place(body),
  );
}

export async function tableOrderTarget(
  tx: Transaction,
  ring: KeyRing,
  pass: string,
  at: Date,
  billId: string | undefined,
  send: boolean,
) {
  const visit = await resolveVisit(tx, ring, pass, at.getTime(), billId);
  if (visit.error !== undefined) {
    if (visit.status === 400) refuse(400, visit.error, { field: visit.field });
    refuse(visit.status, visit.error, visit.status === 409 ? { billId } : {});
  }
  const selection: { menu: string | null } = { menu: null };
  const header = await guestTableHeader(tx, visit, at, async (zone) => {
    const current = await currentGuestMenu(tx, zone, at);
    selection.menu = current.running;
    return current.state;
  });
  if (header.ordering.state !== "open") refuse(409, "table.not_open", header.ordering);
  if (header.payFirst) refuse(409, "ordering.not_open", { state: "off", opensAt: null });
  if (!billId || !visit.partyId) refuse(400, "request.invalid", { field: "table.bill" });
  if (visit.billId !== billId || visit.bills.some((b) => b.billId === billId && b.paid))
    refuse(409, "bill.closed", { billId });
  if (send) {
    try {
      await refuseRefundInProgress(tx, [billId]);
      await refusePendingPartPayment(tx, [billId], "any");
      await requireBillOfParty(tx, visit.partyId, billId);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      if (error.code === "order.payment_in_flight") refuse(409, "bill.payment_in_progress", {});
      if (error.code === "bill.refund_in_progress") refuse(409, error.code, {});
      if (error.code === "bill.presented") refuse(409, "bill.closed", { billId });
      throw error;
    }
  }
  return { partyId: visit.partyId, phoneId: visit.phoneId, billId, header, menu: selection.menu };
}

type TableDeps = CollectionDeps & { ring: KeyRing };

function partyAnswer(value: unknown) {
  if (value === null || value === undefined) return null;
  const row = object(value, "party");
  only(row, ["guests", "allergies"]);
  const { guests, allergies } = row;
  if (guests !== null && !isValidGuestCount(guests)) invalid("guests");
  if (!Array.isArray(allergies) || allergies.some((code) => !ALLERGEN_CODES.includes(code)))
    invalid("allergies");
  return { guests, allergens: Object.fromEntries(allergies.map((code: string) => [code, {}])) };
}

export async function quoteTableOrder(
  tx: Transaction,
  deps: TableDeps,
  pass: string,
  value: unknown,
  send: boolean,
): Promise<
  Awaited<ReturnType<typeof tableOrderTarget>> &
    Awaited<ReturnType<typeof quoteGuestBasket>> & {
      party: ReturnType<typeof partyAnswer>;
      offers: Awaited<ReturnType<typeof VENUE_SERVICE.listZoneOffers>>;
    }
> {
  const { table, submissionId, ...basket } = object(value, "body");
  if (send || submissionId !== undefined) submission(submissionId);
  const row = object(table, "table");
  only(row, ["bill", "party"]);
  const bill = object(row.bill, "table.bill");
  const starting = "newBill" in bill;
  only(bill, [starting ? "newBill" : "billId"]);
  const id = starting ? undefined : bodyId(bill.billId, "billId");
  const at = deps.now();
  const target = await tableOrderTarget(tx, deps.ring, pass, at, id, send);
  const party = partyAnswer(row.party);
  if (send && target.header.askGuests && party?.guests == null)
    refuse(409, "table.guests_needed", {});
  const input = guestBasket(basket);
  const zone = target.header.place;
  const { menu } = target;
  const offers = await VENUE_SERVICE.listZoneOffers(tx, zone, { at });
  const saved = await VENUE_SERVICE.readPartyAllergy(tx, target.partyId);
  const allergies = canonicalAllergens([...saved.guests.map((g) => g.allergens), party?.allergens]);
  const result =
    menu === null
      ? { quote: refused("time_closed"), requested: [] }
      : await quoteGuestBasket(
          tx,
          deps.cfg,
          zone,
          input,
          menu,
          offers,
          routingOnce(tx, at),
          allergies,
        );
  if (send && result.quote.differences.length) refuse(409, "order.changed", result.quote);
  return { ...result, ...target, party, offers };
}

export function checkTableOrder(deps: TableDeps, pass: string, value: unknown) {
  return answer(() =>
    deps.db.withReadTransaction(
      async (tx) => (await quoteTableOrder(tx, deps, pass, value, false)).quote,
    ),
  );
}
