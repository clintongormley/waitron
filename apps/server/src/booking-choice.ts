import type { Transaction } from "@waitron/db";
import type { CustomerBookingPayment } from "@waitron/module";
import { AppError } from "@waitron/shared";
import { requireBodyUuid } from "@waitron/server-kit";
import { invalid } from "./bill-allocation.js";
import { refuseWhileAdvanceCorrectionOpen } from "./bill-advances.js";
import { applySeatedAdvances } from "./booking-advance-take-off.js";
import { whole } from "./floor-today-api.js";
import { guardReopenedBillParty } from "./reopened-party-guard.js";
import { releaseWhenNothingOwed } from "./after-staff-change.js";
import { assertPaymentAllergyAnswered } from "./bill-payment-allergy.js";
import { runServiceCommand } from "./parties.js";
import { requestCfg } from "./request-config.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { requireEditableOrder, refusePendingPartPayment } from "./working-order-edit-state.js";
import { checkZones } from "./zone-access.js";
import type { requireSession } from "./till-session.js";

export async function assignBookingPayments(
  tx: Transaction,
  deps: TillApiDeps,
  session: Awaited<ReturnType<typeof requireSession>>,
  bookingId: string,
  body: Record<string, unknown>,
  readPayments: () => Promise<CustomerBookingPayment[]>,
) {
  const submissionId = requireBodyUuid(body.submissionId, "submissionId");
  const workingOrderId = requireBodyUuid(body.workingOrderId, "workingOrderId").toLowerCase();
  const revision = whole(body.revision, "revision", 0, Number.MAX_SAFE_INTEGER);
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
  await checkZones(tx, session, [{ orderId: workingOrderId }, ...(partyId ? [{ partyId }] : [])]);
  return runServiceCommand(
    tx,
    { kind: "bill", workingOrderId },
    submissionId,
    "booking.assign",
    { bookingId, partyId, revision, payments },
    async () => {
      const bill = await requireEditableOrder(tx, workingOrderId, revision);
      if (bill.partyId !== partyId) throw new AppError("bill.other_party", { workingOrderId });
      if (partyId !== null) {
        const expected = whole(
          body.expectedPartyRevision,
          "expectedPartyRevision",
          0,
          Number.MAX_SAFE_INTEGER,
        );
        await guardReopenedBillParty(
          tx,
          partyId,
          { expectedPartyRevision: expected },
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
      const cfg = requestCfg(deps.cfg, session);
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
    },
  );
}
