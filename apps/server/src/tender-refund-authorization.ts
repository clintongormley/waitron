import { and, eq, isNull, or } from "drizzle-orm";
import {
  billPayments,
  devices,
  deviceProfiles,
  tenders,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import {
  authorizeByPin,
  canUseDeviceProfile,
  holds,
  verifyThrottledCredential,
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
import { authorizeRefund, refundPermission } from "./refund-permission.js";
import { matchTenderRefundCapture } from "./tender-refund-capture.js";
import { assertStillSignedIn, canonicaliseUuid } from "./till-session.js";
import { receivedOnEarlierDay } from "./trading-day.js";
import { assertSubjectZones } from "./zone-access.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import type { TenderRefundRequest } from "./tender-refund-types.js";
import "./errors.js";

/** The tender's kind and when its money was received: its bill payment's `received_at`, or for a
 * tender with no bill payment its own `settled_at`. */
async function refundTender(
  tx: Transaction,
  saleId: string,
  tenderId: string,
): Promise<{ kind: TenderKind; receivedAt: string } | undefined> {
  const id = canonicaliseUuid(tenderId);
  if (id === null) return undefined;
  const originals = await tx.select().from(tenders).where(eq(tenders.saleId, saleId));
  const tender = originals.find((row) => row.id === id);
  if (tender === undefined) return undefined;
  const kind = await refundTenderKind(tx, saleId, tender, originals);
  if (kind === undefined) return undefined;
  const [payment] =
    tender.billPaymentId === null
      ? []
      : await tx
          .select({ receivedAt: billPayments.receivedAt })
          .from(billPayments)
          .where(eq(billPayments.id, tender.billPaymentId));
  return { kind, receivedAt: payment?.receivedAt ?? tender.settledAt };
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

export async function withRefundPinCheck<T>(
  db: Database,
  operator: { sessionId: string; attempts: PinAttempts },
  override: Override | undefined,
  confirmsManual: boolean,
  body: (checked: SecretCheck | undefined) => Promise<T>,
): Promise<T> {
  const check = await overrideToCheck(
    db,
    { sessionId: operator.sessionId, permission: "sale.refund" },
    override,
    confirmsManual,
  );
  return withPinCheckAhead(db, check, operator.attempts, body);
}

export async function confirmManualRefundAuthority(
  tx: Transaction,
  authorization: Authorization,
  override: ReturnType<typeof withCheck>,
  attempts: PinAttempts,
  pinRequired: () => AppError,
): Promise<Authorization> {
  if (authorization.viaOverride) return authorization;
  if (override === undefined) throw pinRequired();
  const confirmer = await verifyThrottledCredential(
    tx,
    override.personId,
    override.pin,
    attempts,
    override.checked,
  );
  if (!holds(confirmer.authority, "sale.refund"))
    throw new AppError("authorization.not_permitted", { permission: "sale.refund" });
  return { ...authorization, authorizedBy: override.personId, viaOverride: true };
}

export async function authorizeCashForCard(
  tx: Transaction,
  operator: { attempts: PinAttempts },
  override: ReturnType<typeof withCheck>,
): Promise<Authorization> {
  const permission = "sale.refund";
  if (override === undefined) throw new AppError("authorization.not_permitted", { permission });
  return authorizeByPin(tx, { permission, override }, operator.attempts);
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
    authorize: (cancelledBy?: string) => Promise<Authorization>,
    checked: SecretCheck | undefined,
  ) => Promise<T>,
): Promise<T> {
  return withRefundPinCheck(db, operator, request.override, false, (checked) =>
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
      const tender = await refundTender(tx, saleId, request.tenderId);
      if (tender === undefined)
        throw new AppError("tender.refund_unavailable", { tenderId: request.tenderId });
      const { kind } = tender;
      assertTakesTender(device, kind);
      const override = withCheck(request.override, checked);
      return body(
        tx,
        async (cancelledBy) => {
          const of = {
            payout: kind === "cash" ? "cash" : "card",
            paidBy: kind === "cash" ? "cash" : "card",
            manual: kind === "hand-keyed-card",
            receivedOnEarlierDay: await receivedOnEarlierDay(
              tx,
              tender.receivedAt,
              clock.now().instant,
            ),
          } as const;
          let authorization: Authorization;
          try {
            authorization = await authorizeRefund(tx, operator, override, of);
          } catch (error) {
            if (
              error instanceof AppError &&
              error.code === "authorization.not_permitted" &&
              request.override === undefined &&
              kind !== "hand-keyed-card" &&
              cancelledBy !== undefined
            )
              return {
                authorizedBy: cancelledBy,
                permission: refundPermission(of),
                viaOverride: cancelledBy !== operator.personId,
              };
            throw error;
          }
          if (kind === "hand-keyed-card" && request.manualConfirmed !== true)
            throw invalid("manualConfirmed");
          return authorization;
        },
        checked,
      );
    }),
  );
}
