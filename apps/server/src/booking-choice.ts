import { and, eq, inArray } from "drizzle-orm";
import {
  copiedBillAnswers,
  orderEvents,
  triggerRaised,
  parties,
  readVenueClock,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import type { CustomerBooking, CustomerBookings, CustomerBookingPayment } from "@waitron/module";
import {
  addDay,
  sumDecimals,
  AppError,
  bookingPartyName,
  businessDayAt,
  businessDayOfLocal,
} from "@waitron/shared";
import { requireBodyUuid } from "@waitron/server-kit";
import { invalid } from "./bill-allocation.js";
import { refuseWhileAdvanceCorrectionOpen } from "./bill-advances.js";
import { bookingMove, bookingReleaseDetail } from "./booking-release.js";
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
import { refuseUnansweredCopiedBill } from "./copied-bill-mark.js";
import type { requireSession } from "./till-session.js";

export async function isBookingPaymentDay(
  tx: Transaction,
  now: Date,
  booking: Pick<CustomerBooking, "bookingDate" | "bookingTime">,
) {
  const clock = await readVenueClock(tx);
  const today = businessDayAt(clock, now);
  const date = businessDayOfLocal(clock, booking.bookingDate, booking.bookingTime);
  return date === today || date === addDay(today, -1);
}

export function sourceTableIds(value: unknown): string[] {
  if (!Array.isArray(value)) throw invalid("fromTableIds");
  return value.map((id: unknown) => requireBodyUuid(id, "fromTableIds").toLowerCase());
}

export async function assignBookingPayments(
  tx: Transaction,
  deps: TillApiDeps,
  session: Awaited<ReturnType<typeof requireSession>>,
  seat: CustomerBookings,
  booking: CustomerBooking,
  body: Record<string, unknown>,
  readPayments: (row: CustomerBooking) => Promise<CustomerBookingPayment[]>,
  reopen?: (id: string, revision: number) => Promise<void>,
) {
  const submissionId = requireBodyUuid(body.submissionId, "submissionId");
  const bookingId = booking.id;
  const choice =
    body.previousBookingId === undefined
      ? null
      : {
          previous:
            body.previousBookingId === null
              ? null
              : requireBodyUuid(body.previousBookingId, "previousBookingId"),
          from: sourceTableIds(body.fromTableIds),
          paid: body.paid,
          clear: body.clear === true,
        };
  const entries = choice ? [] : body.payments;
  if (!Array.isArray(entries) || (!choice && !entries.length)) throw invalid("payments");
  const payments = entries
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
  if (reopen && (!target || choice)) throw invalid("reopen");
  const revision =
    target === null ? 0 : whole(body.revision, "revision", 0, Number.MAX_SAFE_INTEGER);
  const expectedPartyRevision =
    partyId === null
      ? null
      : whole(body.expectedPartyRevision, "expectedPartyRevision", 0, Number.MAX_SAFE_INTEGER);
  const source =
    body.fromOrderId === undefined
      ? null
      : {
          orderId: requireBodyUuid(body.fromOrderId, "fromOrderId").toLowerCase(),
          revision: whole(body.fromRevision, "fromRevision", 0, Number.MAX_SAFE_INTEGER),
        };
  await checkZones(tx, session, [
    ...(source ? [source] : []),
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
    {
      bookingId,
      partyId,
      revision,
      expectedPartyRevision,
      payments,
      source,
      choice,
      reopen: !!reopen,
    },
    () => opened(source?.orderId, () => opened(target, assign)),
  );

  async function opened<T>(id: string | null | undefined, write: () => Promise<T>) {
    return id ? withSentOrderOpen(tx, id, write) : write();
  }
  async function assign() {
    if (!(await isBookingPaymentDay(tx, deps.clock.now().instant, booking)))
      throw new AppError("booking.invalid_transition", { bookingId });
    await refuseUnansweredCopiedBill(
      tx,
      [source?.orderId, target].filter((id) => id != null),
    );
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
      if (reopen) {
        const [paid] = await tx
          .select({ id: copiedBillAnswers.workingOrderId })
          .from(copiedBillAnswers)
          .where(
            and(
              eq(copiedBillAnswers.workingOrderId, workingOrderId),
              inArray(copiedBillAnswers.answer, ["paid_on_old_box", "sold_on_old_box"]),
            ),
          );
        if (paid) throw new AppError("copied_bill.already_paid", { workingOrderId });
      }
      // Reopening advances both revisions before the assignment sees the bill.
      await reopen?.(workingOrderId, revision);
      const bump = reopen ? 1 : 0;
      const bill = await requireEditableOrder(tx, workingOrderId, revision + bump);
      if (bill.partyId !== partyId) throw new AppError("bill.other_party", { workingOrderId });
      if (partyId !== null)
        await guardReopenedBillParty(
          tx,
          partyId,
          { expectedPartyRevision: expectedPartyRevision! + bump },
          { billId: workingOrderId },
        );
    }
    await refusePendingPartPayment(tx, [workingOrderId], "any");
    await refuseWhileAdvanceCorrectionOpen(tx, workingOrderId);
    if (!choice?.clear) await assertPaymentAllergyAnswered(tx, workingOrderId, partyId);
    const release = async (
      id: string,
      orderId: string,
      count: number,
      destination: string | null,
    ) => {
      const detail = await bookingReleaseDetail(tx, seat, orderId, id);
      if (detail.payments.length !== count) throw new AppError("booking.payments_changed", {});
      try {
        await tx.insert(orderEvents).values({
          kind: "booking.released",
          actorId: session.personId,
          fromOrderId: orderId,
          toOrderId: destination,
          detail,
        });
      } catch (error) {
        if (triggerRaised(error, "booking release refused"))
          throw new AppError("booking.payments_changed", {});
        throw error;
      }
    };
    const ids = family.map(({ id }) => id);
    const changed = new AppError("booking.payments_changed", {});
    const seated = async () => (await seat.read(tx, ids)).filter((b) => b.status === "seated");
    if (source) {
      if (source.orderId === workingOrderId) throw changed;
      await requireEditableOrder(tx, source.orderId, source.revision);
    }
    if (choice) {
      if (partyId === null) throw invalid("partyId");
      const linked = await seated();
      const old = linked.find((row) => row.id === choice.previous);
      if (
        (choice.previous === null ? linked.length > 0 : !old || linked.length > 1) ||
        JSON.stringify(booking.tables.flatMap((t) => t.id ?? [])) !== JSON.stringify(choice.from) ||
        !(await memberTables(tx, partyId)).length ||
        (source && old?.tabId !== source.orderId) ||
        (choice.clear
          ? old?.id !== bookingId
          : booking.status !== "booked" && !(source && old?.id === bookingId))
      )
        throw changed;
      if (old) {
        const prior = old.tabId!;
        const held = await readPayments(old);
        if (held.some((p) => p.usedOn)) {
          const move = await bookingMove(tx, session, held);
          if (prior !== (source?.orderId ?? workingOrderId) || move?.fromOrderId !== prior)
            throw changed;
          await release(
            old.id,
            prior,
            move.payments.length,
            !choice.clear && old.id === bookingId ? workingOrderId : null,
          );
        }
        await seat.unlinkSeatedBooking(tx, old.id, prior, !choice.clear && old.id === bookingId);
        if (choice.clear) return { workingOrderId };
      }
    } else if (source) {
      await release(bookingId, source.orderId, payments.length, workingOrderId);
    }
    const waiting = (await readPayments(booking)).filter((payment) => payment.waiting);
    if (choice) {
      if ((waiting.length ? sumDecimals(waiting.map((p) => p.left!)) : null) !== choice.paid)
        throw changed;
    } else {
      const seen = new Map(payments.map((p) => [p.saleId, p.left]));
      if (
        seen.size !== payments.length ||
        waiting.length !== seen.size ||
        waiting.some((p) => seen.get(p.saleId) !== p.left)
      )
        throw new AppError("booking.payments_changed", {});
    }
    const movingSeat = booking.status === "seated" && booking.tabId === source?.orderId;
    if (partyId !== null && (booking.status === "booked" || movingSeat)) {
      const members = await memberTables(tx, partyId);
      const [tableId] = members;
      if (tableId && !(await seated()).some((row) => row.id !== bookingId)) {
        if (movingSeat && !choice)
          await seat.unlinkSeatedBooking(tx, bookingId, source.orderId, true);
        const keepTables =
          booking.tables.length > 0 && booking.tables.every((t) => t.id && members.includes(t.id));
        await seat.linkSeatedBooking(tx, bookingId, keepTables ? null : tableId, workingOrderId);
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
    if (!waiting.length) return { workingOrderId };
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
