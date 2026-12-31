import { capturesFor } from "./tender-refunds.js";
import { and, eq, isNull, or } from "drizzle-orm";
import {
  refunds,
  invoiceCorrectionRefunds,
  invoiceCorrections,
  devices,
  deviceProfiles,
  tenders,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import {
  authorize,
  authorizeApproval,
  canUseDeviceProfile,
  type Authorization,
  type Override,
  type PinAttempts,
  type SecretCheck,
} from "@waitron/identity";
import { MANUAL_PROVIDER, payments } from "@waitron/payments";
import { AppError, centsToDecimal } from "@waitron/shared";
import { invalid } from "./bill-allocation.js";
import {
  assertTakesTender,
  deviceBindingColumns,
  deviceProfileJoin,
  toDeviceBinding,
  type DeviceBinding,
  type TenderKind,
} from "./device-session.js";
import { resolveTransactionScope } from "./find-bill-transactions.js";
import { overrideToCheck, withCheck, withPinCheckAhead } from "./pin-check-ahead.js";
import {
  authorizeRefund,
  refundPermission,
  type RefundOf,
  type RefundPermission,
} from "./refund-permission.js";
import { matchTenderRefundCapture } from "./tender-refund-capture.js";
import { assertStillSignedIn, canonicaliseUuid } from "./till-session.js";
import { anyReceivedOnEarlierDay } from "./trading-day.js";
import { assertSubjectZones } from "./zone-access.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import { readCorrectionRow } from "./invoice-correction-legs.js";
import { moneyCents } from "./tender-refund-reservation.js";
import type { TenderRefundRequest } from "./tender-refund-types.js";
import "./errors.js";

/** The sale's tender `tenderId` names, with its kind. */
export async function tenderToRefund(
  tx: Transaction,
  saleId: string,
  request: TenderRefundRequest,
): Promise<{ kind: TenderKind; id: string } | undefined> {
  const id = canonicaliseUuid(request.tenderId);
  if (id === null) return undefined;
  const originals = await tx.select().from(tenders).where(eq(tenders.saleId, saleId));
  const tender = originals.find((row) => row.id === id);
  if (tender === undefined) {
    if (!request.invoiceCorrection) return undefined;
    const capture = (await capturesFor(tx, saleId, [id])).get(id);
    if (!capture) {
      const submission = canonicaliseUuid(request.submissionId);
      const correction = canonicaliseUuid(request.invoiceCorrection.id);
      if (!submission || !correction) return undefined;
      const [prior] = await tx
        .select({ manual: refunds.manual })
        .from(refunds)
        .innerJoin(
          invoiceCorrectionRefunds,
          eq(invoiceCorrectionRefunds.tenderRefundId, refunds.id),
        )
        .innerJoin(
          invoiceCorrections,
          eq(invoiceCorrections.id, invoiceCorrectionRefunds.invoiceCorrectionId),
        )
        .where(
          and(
            eq(invoiceCorrections.originalSaleId, saleId),
            eq(invoiceCorrections.id, correction),
            eq(refunds.billPaymentId, id),
            eq(refunds.submissionId, submission),
            eq(refunds.state, "completed"),
            eq(refunds.method, "card"),
          ),
        );
      if (!prior) return undefined;
      return { kind: prior.manual ? "hand-keyed-card" : "reader-card", id };
    }
    return { kind: capture.provider === MANUAL_PROVIDER ? "hand-keyed-card" : "reader-card", id };
  }
  const kind = await refundTenderKind(tx, saleId, tender, originals);
  return kind === undefined ? undefined : { kind, id };
}

async function refundTenderKind(
  tx: Transaction,
  saleId: string,
  tender: typeof tenders.$inferSelect,
  originals: (typeof tenders.$inferSelect)[],
): Promise<TenderKind | undefined> {
  if (tender.method === "cash") return "cash";
  if (tender.method !== "card") return undefined;
  const captures = await tx
    .select()
    .from(payments)
    .where(
      or(
        eq(payments.saleId, saleId),
        tender.billPaymentId === null
          ? undefined
          : eq(payments.billPaymentId, tender.billPaymentId),
      ),
    );
  const capture = matchTenderRefundCapture(
    { ...tender, amount: centsToDecimal(tender.amount) },
    captures,
    originals.filter((row) => row.method === "card" && row.billPaymentId === null).length,
  );
  return capture === undefined
    ? undefined
    : capture.provider === MANUAL_PROVIDER
      ? "hand-keyed-card"
      : "reader-card";
}

/** Refused unless the person is still signed in on `session.deviceId`, the device is not a kitchen
 * screen, its profile admits the person and serves every zone of `parent`'s orders. */
export async function checkAccess(
  tx: Transaction,
  session: { deviceId: string; personId: string; sessionId: string },
  parent: string | { workingOrderId: string },
): Promise<DeviceBinding> {
  await assertStillSignedIn(tx, session);
  const [row] = await tx
    .select(deviceBindingColumns)
    .from(devices)
    .innerJoin(deviceProfiles, deviceProfileJoin)
    .where(and(eq(devices.id, session.deviceId), isNull(deviceProfiles.retiredAt)));
  if (row === undefined) throw new AppError("device.unauthorized", {});
  const device = toDeviceBinding(session.deviceId, row);
  if (device.formFactor === "kds")
    throw new AppError("device.forbidden_action", { action: "refund" });
  if (!(await canUseDeviceProfile(tx, device.deviceProfileId, session.personId)))
    throw new AppError("device_profile.not_admitted", {});
  const orderIds =
    typeof parent === "string"
      ? (await resolveTransactionScope(tx, parent)).workingOrderIds
      : [parent.workingOrderId];
  await assertSubjectZones(
    tx,
    device.deviceProfileId,
    orderIds.map((orderId) => ({ orderId })),
  );
  return device;
}

/** Runs `body` with an approver's PIN checked ahead of the write lock, against the permission
 * `needed` reads, when the operator lacks it; `needed` is read only when a PIN was sent, and
 * undefined means the refund is refused before any PIN is checked. */
export async function withRefundPinCheck<T>(
  db: Database,
  operator: { sessionId: string; attempts: PinAttempts },
  override: Override | undefined,
  needed: () => Promise<RefundPermission | "sale.rectify" | undefined>,
  body: (checked: SecretCheck | undefined) => Promise<T>,
): Promise<T> {
  const permission = override === undefined ? undefined : await needed();
  const check =
    permission === undefined
      ? undefined
      : await overrideToCheck(db, { sessionId: operator.sessionId, permission }, override);
  return withPinCheckAhead(db, check, operator.attempts, body);
}

/** The one refund rule's facts for refunding `tender` to where it was paid. */
async function tenderRefundOf(
  tx: Transaction,
  { kind, id }: { kind: TenderKind; id: string },
  now: Date,
  tipAmount: string,
): Promise<RefundOf> {
  return {
    payout: kind === "cash" ? "cash" : "card",
    paidBy: kind === "cash" ? "cash" : "card",
    manual: kind === "hand-keyed-card",
    includesTip: moneyCents(tipAmount, "tipAmount") > 0,
    receivedOnEarlierDay: await anyReceivedOnEarlierDay(tx, [id], now),
  };
}

// The body must call `authorize` before writing. PIN derivation runs ahead of the write lock;
// the session, device, zones and permission decision belong to the command's transaction.
export async function withTenderRefundAuthorization<T>(
  db: Database,
  clock: { now(): { instant: Date } },
  cfg: DeviceRequestConfig,
  saleId: string,
  request: TenderRefundRequest,
  operator: { personId: string; sessionId: string; attempts: PinAttempts },
  body: (
    tx: Transaction,
    authorize: () => Promise<Authorization>,
    checked: SecretCheck | undefined,
  ) => Promise<T>,
): Promise<T> {
  const guestRequest = async (tx: Transaction) =>
    request.invoiceCorrection !== undefined &&
    (await readCorrectionRow(tx, request.invoiceCorrection.id)).source === "customer";
  const needed = async (): Promise<RefundPermission | "sale.rectify" | undefined> => {
    const tender = await tenderToRefund(db, saleId, request);
    if (
      tender &&
      (await guestRequest(db)) &&
      (await overrideToCheck(
        db,
        { sessionId: operator.sessionId, permission: "sale.rectify" },
        request.override,
      ))
    )
      return "sale.rectify";
    return (
      tender &&
      refundPermission(await tenderRefundOf(db, tender, clock.now().instant, request.tipAmount))
    );
  };
  return withRefundPinCheck(db, operator, request.override, needed, (checked) =>
    withTransaction(db, async (tx) => {
      const device = await checkAccess(
        tx,
        {
          deviceId: cfg.origin.deviceId,
          personId: operator.personId,
          sessionId: operator.sessionId,
        },
        saleId,
      );
      const tender = await tenderToRefund(tx, saleId, request);
      if (tender === undefined)
        throw new AppError("tender.refund_unavailable", { tenderId: request.tenderId });
      const { kind } = tender;
      assertTakesTender(device, kind);
      const override = withCheck(request.override, checked);
      return body(
        tx,
        async () => {
          const of = await tenderRefundOf(tx, tender, clock.now().instant, request.tipAmount);
          const authorization = await authorizeRefund(tx, operator, override, of);
          if (kind === "hand-keyed-card" && request.manualConfirmed !== true)
            throw invalid("manualConfirmed");
          if (await guestRequest(tx)) {
            // The refund stores one approver. That person must also be able to file on recovery.
            if (authorization.viaOverride) {
              await authorizeApproval(tx, {
                personId: authorization.authorizedBy,
                permission: "sale.rectify",
              });
            } else {
              const filing = await authorize(
                tx,
                { sessionId: operator.sessionId, permission: "sale.rectify", override },
                operator.attempts,
              );
              if (filing.viaOverride) {
                await authorizeApproval(tx, {
                  personId: filing.authorizedBy,
                  permission: refundPermission(of),
                });
                return { ...authorization, authorizedBy: filing.authorizedBy, viaOverride: true };
              }
            }
          }
          return authorization;
        },
        checked,
      );
    }),
  );
}
