import { eq } from "drizzle-orm";
import { parties, readVenueClock, workingOrders, type Transaction } from "@waitron/db";
import type { CustomerBooking, CustomerBookings, CustomerBookingPayment } from "@waitron/module";
import { addDay, AppError, bookingPartyName, businessDayAt } from "@waitron/shared";
import { requireBodyUuid } from "@waitron/server-kit";
import { invalid } from "./bill-allocation.js";
import { refuseWhileAdvanceCorrectionOpen } from "./bill-advances.js";
import { applySeatedAdvances } from "./booking-advance-take-off.js";
import { whole } from "./floor-today-api.js";
import { guardReopenedBillParty } from "./reopened-party-guard.js";
import { releaseWhenNothingOwed } from "./after-staff-change.js";
import { assertPaymentAllergyAnswered } from "./bill-payment-allergy.js";
import {
  createPartyBill,
  memberTables,
  notAbandonedInFamily,
  partyFamily,
  runServiceCommand,
  setPartyName,
} from "./parties.js";
import { withSentOrderOpen } from "./sent-order-open.js";
import { requestCfg } from "./request-config.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { requireEditableOrder, refusePendingPartPayment } from "./working-order-edit-state.js";
import { checkZones } from "./zone-access.js";
import type { requireSession } from "./till-session.js";

export async function isBookingPaymentDay(tx: Transaction, now: Date, date: string) {
  const today = businessDayAt(await readVenueClock(tx), now);
  return date === today || date === addDay(today, -1);
}

export async function assignBookingPayments(
  tx: Transaction,
  deps: TillApiDeps,
  session: Awaited<ReturnType<typeof requireSession>>,
  seat: CustomerBookings,
  booking: CustomerBooking,
  body: Record<string, unknown>,
  readPayments: () => Promise<CustomerBookingPayment[]>,
) {
  const submissionId = requireBodyUuid(body.submissionId, "submissionId");
  const bookingId = booking.id;
  if (!Array.isArray(body.payments) || !body.payments.length) throw invalid("payments");
  const payments = body.payments
    .map((entry: unknown) => {
      if (
        !entry ||
        typeof entry !== "object" ||
        !("left" in entry) ||
        typeof entry.left !== "string" ||
        !("saleId" in entry)
      )
        throw invalid("payments");
      return { saleId: requireBodyUuid(entry.saleId, "saleId").toLowerCase(), left: entry.left };
    })
    .sort((a, b) => a.saleId.localeCompare(b.saleId));
  const partyId =
    body.partyId === undefined ? null : requireBodyUuid(body.partyId, "partyId").toLowerCase();
  const target =
    body.workingOrderId === undefined && partyId !== null
      ? null
      : requireBodyUuid(body.workingOrderId, "workingOrderId").toLowerCase();
  const revision =
    target === null ? 0 : whole(body.revision, "revision", 0, Number.MAX_SAFE_INTEGER);
  const expectedPartyRevision =
    partyId === null
      ? null
      : whole(body.expectedPartyRevision, "expectedPartyRevision", 0, Number.MAX_SAFE_INTEGER);
  await checkZones(tx, session, [
    ...(target ? [{ orderId: target }] : []),
    ...(partyId ? [{ partyId }] : []),
  ]);
  return runServiceCommand(
    tx,
    target === null
      ? { kind: "party", partyId: partyId! }
      : { kind: "bill", workingOrderId: target },
    submissionId,
    "booking.assign",
    { bookingId, partyId, revision, expectedPartyRevision, payments },
    () => (target && partyId === null ? withSentOrderOpen(tx, target, assign) : assign()),
  );

  async function assign() {
    if (!(await isBookingPaymentDay(tx, deps.clock.now().instant, booking.bookingDate)))
      throw new AppError("booking.invalid_transition", { bookingId });
    const cfg = requestCfg(deps.cfg, session);
    const family =
      partyId === null
        ? []
        : await tx
            .select({ id: workingOrders.id })
            .from(workingOrders)
            .where(notAbandonedInFamily(await partyFamily(tx, partyId)));
    let workingOrderId = target;
    if (workingOrderId === null) {
      if (family.length) throw new AppError("booking.payments_changed", {});
      workingOrderId = (
        await createPartyBill(tx, cfg, partyId!, {
          expectedPartyRevision: expectedPartyRevision!,
        })
      ).billId;
    } else {
      const bill = await requireEditableOrder(tx, workingOrderId, revision);
      if (bill.partyId !== partyId) throw new AppError("bill.other_party", { workingOrderId });
      if (partyId !== null)
        await guardReopenedBillParty(
          tx,
          partyId,
          { expectedPartyRevision: expectedPartyRevision! },
          { billId: workingOrderId },
        );
    }
    const waiting = (await readPayments()).filter((payment) => payment.waiting);
    const seen = new Map(payments.map((p) => [p.saleId, p.left]));
    if (
      seen.size !== payments.length ||
      waiting.length !== seen.size ||
      waiting.some((p) => seen.get(p.saleId) !== p.left)
    )
      throw new AppError("booking.payments_changed", {});
    await refusePendingPartPayment(tx, [workingOrderId], "any");
    await refuseWhileAdvanceCorrectionOpen(tx, workingOrderId);
    await assertPaymentAllergyAnswered(tx, workingOrderId, partyId);
    if (partyId !== null && booking.status === "booked") {
      const [tableId] = await memberTables(tx, partyId);
      const ids = family.map(({ id }) => id);
      if (tableId && !(await seat.read(tx, ids)).length) {
        await seat.linkSeatedBooking(tx, bookingId, tableId, workingOrderId);
        const party = await tx
          .select({ name: parties.name, revision: parties.revision })
          .from(parties)
          .where(eq(parties.id, partyId))
          .get();
        const name = bookingPartyName(booking.contactName);
        if (party?.name === null && name)
          await setPartyName(tx, { partyId, name, expectedPartyRevision: party.revision });
      }
    }
    await applySeatedAdvances(
      tx,
      deps,
      cfg,
      workingOrderId,
      session.personId,
      waiting.map((p) => p.saleId),
    );
    await releaseWhenNothingOwed(tx, deps, cfg, workingOrderId);
    return { workingOrderId };
  }
}
