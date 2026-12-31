import { fileLate, LateRefundInsertFailed, storeLateDepositRefund } from "./late-deposit-refund.js";
import { countedOpen, shareEqual, alertLateRefund } from "./counted-refunds.js";
import { and, eq, isNotNull, ne, sql } from "drizzle-orm";
import { withIssuanceTransaction } from "@waitron/core";
import { IssuanceRefusedError, type TrustedReading } from "@waitron/fiscal";
import { clockUnusableAt } from "./clock-unusable.js";
import { requireEconomicWrite } from "./trading-admission.js";
import {
  billPayments,
  refunds,
  tenders,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import {
  payments,
  recordRefund,
  type PaymentProvider,
  type CompletedRefunds,
  type RefundAnswer,
  type RefundLookup,
  type RefundOutcome,
  type RefundRefusalReason,
} from "@waitron/payments";
import { paymentRefunds } from "@waitron/payments/src/schema/payment-refunds.js";
import { AppError, centsToDecimal, decimalToCents, isAppError, jobOrigin } from "@waitron/shared";
import {
  closeRefundWarning,
  raiseCollectionReturned,
  raiseRefundFound,
  raiseRefundOutcomeConflict,
  raiseTenderRefundConflict,
} from "./bill-refund-alerts.js";
import {
  alertOrigin,
  paymentStaffId,
  storedActingConfig,
  storedDeviceOrigin,
  type AlertOrigin,
} from "./request-config.js";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { type Attestation, attestationColumns } from "./payment-attestation.js";
import { claimLive, perDatabase } from "./live-in-process.js";
import { correctionOfLeg } from "./tender-refund-reservation.js";
import { advancesTakenOff } from "./advance-taken-off.js";
import { billOfAdvance } from "./bill-advances.js";
import { closeInvoiceCorrection } from "./invoice-corrections.js";
import {
  openCorrectionOf,
  readCorrectionRow,
  readCorrectionMoney,
} from "./invoice-correction-legs.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import { failedRefundReturned } from "./closed-bill-money.js";
import { toTenderRefundView, type TenderRefundDeps } from "./tender-refunds.js";
import { newProviderRefunds, storeFoundRefunds, type ListedRefund } from "./found-refunds.js";
import "./errors.js";

type RefundRow = typeof refunds.$inferSelect;
type RefundResolver = "retry" | "manager" | "loop";

interface Resolution {
  signal: AbortSignal;
  expired: () => boolean;
  raisedBy: AlertOrigin;
  lookup: RefundLookup | null;
  resent: boolean;
  refusalReason?: RefundRefusalReason;
}

export async function refundsPaused(
  deps: TenderRefundDeps,
  reading: TrustedReading,
): Promise<boolean> {
  if (deps.clockUnconfirmed?.() === true) return true;
  if (clockUnusableAt(deps.backend, reading)) return true;
  return withTransaction(deps.db, (tx) => refundRefused(tx, deps));
}

export async function refundRefused(tx: Transaction, deps: TenderRefundDeps): Promise<boolean> {
  try {
    await deps.backend.refuseNewRefund(tx, deps.cfg.nodeId);
    return false;
  } catch (error) {
    if (error instanceof IssuanceRefusedError) return true;
    throw error;
  }
}

/** What is known of a card refund, from which design §6b's table decides its outcome. `returned`:
 * this one made nothing, and the provider lists refunds adding up to the whole payment.
 * On an unsent attempt, only the new `foundRefs` that stopped it belong in refsBeforeSend. */
export type RefundEvidence = { returned?: true } & (
  | { kind: "never_sent"; foundRefs?: string[] }
  | { kind: "answer"; answer: RefundAnswer; sendCount: number }
  | { kind: "lookup"; lookup: RefundLookup }
  | { kind: "attested"; outcome: "completed" | "failed" }
);

/**
 * Design §6b's evidence table, shared by the send, a retry, the loop and the manager, so none
 * concludes more than another. An outcome is recorded only on the provider's own record of the
 * refund, on a manager's confirmed outcome, or on a refusal the provider documents as no refund
 * made that answered the ONLY send: after a resend, a refusal answers that send alone and the
 * earlier one is still unknown.
 */
export function refundOutcome(evidence: RefundEvidence): RefundOutcome {
  switch (evidence.kind) {
    case "never_sent":
      return "failed";
    case "attested":
      return evidence.outcome;
    case "lookup":
      return evidence.lookup.kind === "match" ? evidence.lookup.outcome : "pending";
    case "answer": {
      const { answer } = evidence;
      if (answer.kind === "outcome") return answer.outcome;
      if (answer.kind === "refused" && answer.documented && evidence.sendCount === 1) {
        return "failed";
      }
      return "pending";
    }
  }
}

/**
 * Whether a refund's send or outcome, dated by `reading` in `tx`, is held: while the start clock
 * gate holds, or while the seat would refuse a record at `reading` (`clock.unusable`, before
 * 28-10-2024). Judged again here because a provider wait since the request's own check can end
 * after the clock moves or the gate starts holding; the refund is then left pending for a later
 * pass. A manager's confirmed outcome (`evidence` attested) is refused instead, by the seat's
 * `refuseUntilRecordable`, as their route refuses it.
 */
export async function clockStopsRefund(
  tx: Transaction,
  deps: Pick<TenderRefundDeps, "backend" | "clockUnconfirmed">,
  evidence: RefundEvidence | null,
  reading: TrustedReading,
): Promise<boolean> {
  if (evidence?.kind === "attested") {
    await deps.backend.refuseUntilRecordable(tx, reading);
    return false;
  }
  if (deps.clockUnconfirmed?.() === true) return true;
  return clockUnusableAt(deps.backend, reading);
}
const SHUTDOWN_GRACE_MS = 2_000;
const liveOf = perDatabase(() => new Set<string>());
const resolversOf = perDatabase(() => ({
  stopping: false,
  pending: new Map<
    Promise<RefundRow>,
    { id: string; controller: AbortController; resolution: Resolution }
  >(),
}));
export function startTenderRefundResolvers(db: Database): void {
  resolversOf(db).stopping = false;
}
export async function stopTenderRefundResolvers(db: Database): Promise<string[]> {
  const state = resolversOf(db);
  state.stopping = true;
  const drain = async () => {
    while (state.pending.size > 0) await Promise.allSettled([...state.pending.keys()]);
  };
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<string[]>((done) => {
    timer = setTimeout(() => {
      const ids = [...state.pending.values()].map(({ id }) => id);
      for (const { controller } of state.pending.values()) controller.abort();
      done(ids);
    }, SHUTDOWN_GRACE_MS);
  });
  try {
    const timedOut = await Promise.race([drain().then(() => [] as string[]), timeout]);
    // Provider waits are interrupted locally; finish any local transaction before the store closes.
    await drain();
    return timedOut;
  } finally {
    clearTimeout(timer!);
  }
}
async function providerResult<T>(signal: AbortSignal, call: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  let abort!: () => void;
  const stopped = new Promise<never>((_resolve, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
  });
  try {
    return await Promise.race([call(), stopped]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
}
export function tenderRefundIsLive(db: Database, refundId: string): boolean {
  return liveOf(db).has(refundId);
}
export function claimTenderRefund(db: Database, refundId: string): () => void {
  return claimLive(liveOf(db), refundId);
}
async function read(tx: Transaction, id: string): Promise<RefundRow> {
  const [row] = await tx.select().from(refunds).where(eq(refunds.id, id));
  if (row === undefined) throw new AppError("tender.refund_not_found", { refundId: id });
  return row;
}

export async function readRefundWithSale(tx: Transaction, id: string) {
  const row = await read(tx, id);
  if (row.billPaymentId) {
    const link = await correctionOfLeg(tx, id);
    if (link) {
      const { originalSaleId } = await readCorrectionRow(tx, link);
      return {
        ...row,
        saleId: originalSaleId,
        tenderId: row.billPaymentId,
        invoiceCorrection: { id: link, requestId: row.submissionId },
      };
    }
  }
  return row;
}

export async function readSaleRefund(tx: Transaction, id: string) {
  const row = await readRefundWithSale(tx, id);
  if (row.saleId === null || row.tenderId === null)
    throw new AppError("tender.refund_not_found", { refundId: id });
  return { ...row, saleId: row.saleId, tenderId: row.tenderId };
}

async function readTenderRefund(tx: Transaction, id: string): Promise<RefundRow> {
  const refund = await read(tx, id);
  if (refund.saleId === null) throw new AppError("tender.refund_not_found", { refundId: id });
  return refund;
}

async function readBillRefund(tx: Transaction, id: string): Promise<RefundRow> {
  const [refund] = await tx.select().from(refunds).where(eq(refunds.id, id));
  if (refund === undefined || refund.billPaymentId === null)
    throw new AppError("bill.refund_not_found", { refundId: id });
  return refund;
}

async function raiseConflict(
  tx: Transaction,
  refund: RefundRow,
  ref: string | null,
  now: Date,
  raisedBy: AlertOrigin,
) {
  if (refund.billPaymentId === null || refund.source === "customer") {
    return raiseTenderRefundConflict(tx, refund, ref, now);
  }
  const [parent] = await tx
    .select({ workingOrderId: billPayments.workingOrderId })
    .from(billPayments)
    .where(eq(billPayments.id, refund.billPaymentId));
  return raiseRefundOutcomeConflict(
    tx,
    refund,
    parent!.workingOrderId,
    ref,
    now,
    alertOrigin(raisedBy, { source: refund.source, deviceId: refund.deviceId }),
  );
}

export async function capture(tx: Transaction, refund: RefundRow) {
  const [row] = await tx
    .select()
    .from(payments)
    .where(
      and(
        eq(payments.provider, refund.provider!),
        eq(payments.paymentRef, refund.providerPaymentRef!),
      ),
    );
  return row!;
}
const amount = (row: RefundRow) => centsToDecimal(row.appliedAmount + row.tipAmount);
async function excludedRefs(tx: Transaction, refund: RefundRow): Promise<string[]> {
  const payment = await capture(tx, refund);
  const others = await tx
    .select({ ref: refunds.providerRefundRef })
    .from(refunds)
    .where(
      and(
        eq(refunds.provider, refund.provider!),
        eq(refunds.providerPaymentRef, refund.providerPaymentRef!),
        ne(refunds.id, refund.id),
        isNotNull(refunds.providerRefundRef),
      ),
    );
  const recorded = await tx
    .select({ ref: paymentRefunds.providerRefundRef })
    .from(paymentRefunds)
    .where(
      and(eq(paymentRefunds.paymentId, payment.id), isNotNull(paymentRefunds.providerRefundRef)),
    );
  return [
    ...new Set([
      ...others.map((row) => row.ref!),
      ...recorded.map((row) => row.ref!).filter((ref) => ref !== refund.providerRefundRef),
    ]),
  ];
}
async function recordOutcome(
  deps: TenderRefundDeps,
  id: string,
  evidence: RefundEvidence,
  { signal, raisedBy }: Resolution,
): Promise<RefundRow> {
  signal.throwIfAborted();
  const saved = await withIssuanceTransaction(
    deps.db,
    (tx) => recordOutcomeIn(tx, deps, id, evidence, signal, raisedBy),
    deps.log,
  ).catch(async (error: unknown) => {
    if (!(error instanceof LateRefundInsertFailed)) throw error;
    // The failed write must roll back before the alert can survive it.
    await withTransaction(deps.db, async (tx) => {
      await requireEconomicWrite(tx, deps.cfg, deps.admission);
      await raiseRefundFound(tx, error.refund, error.bill, deps.clock.now().instant);
    });
    throw error.cause;
  });
  if (saved.lateRefundOf) await fileLate(deps, saved);
  return saved;
}
async function recordOutcomeIn(
  tx: Transaction,
  deps: TenderRefundDeps,
  id: string,
  evidence: RefundEvidence,
  signal: AbortSignal,
  raisedBy: AlertOrigin,
  attestation?: Attestation | { attestedBy: string; counted: true },
): Promise<RefundRow> {
  signal.throwIfAborted();
  await requireEconomicWrite(tx, deps.cfg, deps.admission);
  const refund = await read(tx, id);
  const outcome = refundOutcome(evidence);
  const reading = deps.clock.now();
  const providerRef =
    evidence.kind === "answer" && evidence.answer.kind === "outcome"
      ? evidence.answer.providerRefundRef
      : evidence.kind === "lookup" && evidence.lookup.kind === "match"
        ? evidence.lookup.providerRefundRef
        : null;
  const providerTime =
    evidence.kind === "lookup" && evidence.lookup.kind === "match" ? evidence.lookup.at : undefined;
  const late = countedOpen(refund) && evidence.kind === "lookup";
  if (late && !providerRef) return refund;
  if (refund.state !== "pending" && !late) {
    if (outcome !== "pending" && outcome !== refund.state)
      await raiseConflict(tx, refund, providerRef, reading.instant, raisedBy);
    return refund;
  }
  if (
    providerRef !== null &&
    ((refund.providerRefundRef !== null && refund.providerRefundRef !== providerRef) ||
      (await excludedRefs(tx, refund)).includes(providerRef))
  ) {
    await raiseConflict(tx, refund, providerRef, reading.instant, raisedBy);
    return refund;
  }
  if (outcome !== "pending" && (await clockStopsRefund(tx, deps, evidence, reading))) return refund;
  const now = reading.instant.toISOString();
  const update = tx
    .update(refunds)
    .set({
      state: late && outcome === "pending" ? "failed" : outcome,
      ...(evidence.kind === "lookup" &&
      outcome === "pending" &&
      !(refund.lastLookupAnswer === "ambiguous" && evidence.lookup.kind === "unreachable")
        ? { lastLookupAnswer: evidence.lookup.kind === "match" ? outcome : evidence.lookup.kind }
        : {}),
      ...(attestation && "counted" in attestation ? attestation : attestationColumns(attestation)),
      ...(outcome === "pending" ? {} : { nextRetryAt: null }),
      ...(providerRef === null ? {} : { providerRefundRef: providerRef, providerStatus: outcome }),
      ...(evidence.kind === "never_sent" && evidence.foundRefs
        ? { refsBeforeSend: evidence.foundRefs }
        : {}),
      ...(evidence.returned ? { providerStatus: "completed" } : {}),
      ...(outcome === "completed" ? { completedAt: now } : {}),
      ...(outcome === "failed" && !late ? { failedAt: now } : {}),
    })
    .where(eq(refunds.id, id))
    .returning();
  const arrived =
    late && outcome === "completed"
      ? await storeLateDepositRefund(tx, refund, providerRef!, now)
      : undefined;
  const [saved] = arrived ?? (await update);
  if (attestation && "counted" in attestation) await closeRefundWarning(tx, id, reading.instant);
  if (outcome === "failed") await raiseCollectionReturned(tx, refund, reading.instant);
  if (outcome === "failed" && refund.saleId !== null) {
    const id = await correctionOfLeg(tx, refund.id);
    if (id && id === (await openCorrectionOf(tx, refund.saleId))) {
      const advance = await billOfAdvance(tx, refund.saleId);
      // Left open with nothing back, it would hold its reopened or printed bill's payment.
      const holdsItsBill =
        advance !== undefined &&
        (await readCorrectionMoney(tx, id)).completed === 0 &&
        ((await readCorrectionRow(tx, id)).submissionId === refund.submissionId ||
          (await isReopenedIn(tx, null, advance.workingOrderId)) ||
          (await advancesTakenOff(tx, [refund.saleId])).has(refund.saleId));
      if (holdsItsBill) {
        await closeInvoiceCorrection(tx, deps, storedActingConfig(deps.cfg, refund), id, {
          personId: paymentStaffId(refund),
        });
      }
    }
  }
  if (outcome === "completed")
    await recordRefund(tx, {
      provider: refund.provider!,
      paymentRef: refund.providerPaymentRef!,
      amount: amount(refund),
      ...(providerTime && { at: providerTime }),
      authorizedBy:
        (refund.billPaymentId === null ? attestation?.attestedBy : undefined) ??
        refund.authorizedBy ??
        undefined,
      ...(providerRef === null ? {} : { providerRefundRef: providerRef }),
    });
  if (!arrived && outcome === "completed" && refund.source !== "dashboard") {
    if (refund.billPaymentId !== null) await issueAfterBillRefund(tx, deps, saved!);
    if (refund.tenderId !== null) await settleAfterTenderRefund(tx, deps, saved!);
  }
  if (outcome === "completed") await alertLateRefund(tx, saved!, reading.instant, providerTime);
  signal.throwIfAborted();
  return saved!;
}

async function issueAfterBillRefund(tx: Transaction, deps: TenderRefundDeps, refund: RefundRow) {
  const [parent] = await tx
    .select({ workingOrderId: billPayments.workingOrderId })
    .from(billPayments)
    .where(eq(billPayments.id, refund.billPaymentId!));
  try {
    await issueIfFullyPaid(
      tx,
      deps,
      { ...deps.cfg, origin: storedDeviceOrigin(refund) },
      parent!.workingOrderId,
      paymentStaffId(refund),
      { unattended: true, datedByLatestAcceptance: true, refundCompletedAt: refund.completedAt! },
    );
  } catch (error) {
    // Thrown before the issuing writes anything.
    if (isAppError(error) && error.code === "advance.correction_open") return;
    throw error;
  }
}

/** A completed refund through the tender a payment of a reopened bill became runs that bill's
 * settle check, under the device and person that asked for it. */
async function settleAfterTenderRefund(tx: Transaction, deps: TenderRefundDeps, refund: RefundRow) {
  const [paid] = await tx
    .select({ workingOrderId: billPayments.workingOrderId })
    .from(tenders)
    .innerJoin(billPayments, eq(billPayments.id, tenders.billPaymentId))
    .where(eq(tenders.id, refund.tenderId!));
  if (paid === undefined || !(await isReopenedIn(tx, null, paid.workingOrderId))) return;
  await issueIfFullyPaid(
    tx,
    deps,
    { ...deps.cfg, origin: storedDeviceOrigin(refund) },
    paid.workingOrderId,
    paymentStaffId(refund),
    { unattended: true, refundCompletedAt: refund.completedAt! },
  );
}

/** Whether the refund is another box's, replaced by an emergency switch: that box may have sent a
 * refund the last copy shows unsent, so only the provider or a manager can say. */
function boxReplaced(
  tx: Database | Transaction,
  { cfg }: TenderRefundDeps,
  refund: RefundRow,
): boolean {
  if (refund.nodeId === cfg.nodeId) return false;
  const switches = tx.all(sql`select 1 from handover_activations
    where scenario = 'emergency' and source_node_id = ${refund.nodeId}`);
  return switches.length > 0;
}

function canResolve(db: Database, refund: RefundRow, silentLookup = false): boolean {
  return (
    refund.state === "pending" &&
    refund.method === "card" &&
    !refund.manual &&
    (silentLookup || !tenderRefundIsLive(db, refund.id)) &&
    !resolversOf(db).stopping
  );
}

export async function readStuckTenderRefund(
  tx: Transaction,
  db: Database,
  id: string,
): Promise<RefundRow> {
  const refund = await readTenderRefund(tx, id);
  if (!canResolve(db, refund)) throw new AppError("tender.refund_not_stuck", { refundId: id });
  return refund;
}

export async function countRefundIn(
  tx: Transaction,
  deps: TenderRefundDeps,
  id: string,
  attestedBy: string,
  check: "silent" | "none" | "unreachable",
) {
  const row = await read(tx, id);
  const silent = check === "silent";
  // A disconnected provider cannot supply a stored lookup answer.
  const answer = row.lastLookupAnswer ?? (check === "unreachable" ? check : null);
  if (
    !canResolve(deps.db, row, silent) ||
    !row.sentAt ||
    deps.clock.now().instant.getTime() - Date.parse(row.sentAt) < 60000 ||
    row.providerStatus === "pending" ||
    answer === "ambiguous" ||
    (!silent && answer !== "none" && answer !== "unreachable")
  )
    return;
  await recordOutcomeIn(
    tx,
    deps,
    id,
    { kind: "attested", outcome: "failed" },
    new AbortController().signal,
    "stored",
    { attestedBy, counted: true },
  );
}

async function attestRefundIn(
  tx: Transaction,
  deps: TenderRefundDeps,
  refund: RefundRow,
  outcome: "completed" | "failed",
  attestation: Attestation,
) {
  if (outcome === "completed" && refund.sentAt === null && !boxReplaced(tx, deps, refund)) {
    if (refund.billPaymentId !== null)
      throw new AppError("bill.attestation_contradicted", {
        id: refund.id,
        evidence: "never_sent",
      });
    throw new AppError("tender.attestation_contradicted", {
      refundId: refund.id,
      evidence: "never_sent",
    });
  }
  return recordOutcomeIn(
    tx,
    deps,
    refund.id,
    { kind: "attested", outcome },
    new AbortController().signal,
    "stored",
    attestation,
  );
}

export async function attestTenderRefundIn(
  tx: Transaction,
  deps: TenderRefundDeps,
  refundId: string,
  outcome: "completed" | "failed",
  attestation: Attestation,
) {
  await requireEconomicWrite(tx, deps.cfg, deps.admission);
  const refund = await readStuckTenderRefund(tx, deps.db, refundId);
  return toTenderRefundView(await attestRefundIn(tx, deps, refund, outcome, attestation));
}

export async function attestBillCardRefundIn(
  tx: Transaction,
  deps: TenderRefundDeps,
  refundId: string,
  outcome: "completed" | "failed",
  attestation: Attestation,
) {
  await requireEconomicWrite(tx, deps.cfg, deps.admission);
  const refund = await readBillRefund(tx, refundId);
  if (!canResolve(deps.db, refund)) throw new AppError("bill.refund_not_stuck", { refundId });
  return attestRefundIn(tx, deps, refund, outcome, attestation);
}

export function attestBillCardRefund(
  deps: TenderRefundDeps,
  refundId: string,
  outcome: "completed" | "failed",
  attestation: Attestation,
) {
  return withTransaction(deps.db, (tx) =>
    attestBillCardRefundIn(tx, deps, refundId, outcome, attestation),
  );
}

export function attestTenderRefund(
  deps: TenderRefundDeps,
  refundId: string,
  outcome: "completed" | "failed",
  attestation: Attestation,
) {
  return withTransaction(deps.db, (tx) =>
    attestTenderRefundIn(tx, deps, refundId, outcome, attestation),
  );
}

async function lookup(
  deps: TenderRefundDeps,
  provider: PaymentProvider,
  refund: RefundRow,
  signal: AbortSignal,
): Promise<RefundLookup> {
  signal.throwIfAborted();
  if (provider.lookupRefund === undefined) return { kind: "unreachable" };
  const payment = await capture(deps.db, refund);
  const excludeRefs = await withTransaction(deps.db, (tx) => excludedRefs(tx, refund));
  await withTransaction(deps.db, async (tx) => {
    signal.throwIfAborted();
    deps.stopSignal?.throwIfAborted();
    await requireEconomicWrite(tx, deps.cfg, deps.admission);
    const current = await read(tx, refund.id);
    if (current.state === "pending" || countedOpen(current))
      await tx
        .update(refunds)
        .set({
          lastLookupAt: deps.clock.now().instant.toISOString(),
          lastLookupAnswer: current.lastLookupAnswer === "ambiguous" ? "ambiguous" : null,
        })
        .where(eq(refunds.id, refund.id));
  });
  // Refunds of one pass run side by side, so the stop can arrive while this one's stamp commits.
  deps.stopSignal?.throwIfAborted();
  try {
    return await providerResult(signal, () =>
      provider.lookupRefund!({
        processorRef: payment.externalRef ?? payment.paymentRef,
        refundId: refund.id,
        amount: amount(refund),
        sentAt: new Date(refund.sentAt ?? refund.createdAt),
        excludeRefs,
        ...(refund.refsBeforeSend === null ? {} : { refsBeforeSend: refund.refsBeforeSend }),
      }),
    );
  } catch {
    signal.throwIfAborted();
    return { kind: "unreachable" };
  }
}
async function returnedRefunds(
  provider: PaymentProvider,
  payment: typeof payments.$inferSelect,
  signal: AbortSignal,
  snapshot?: CompletedRefunds,
): Promise<true | ListedRefund[] | null> {
  const processorRef = payment.externalRef ?? payment.paymentRef;
  try {
    const found =
      snapshot ??
      (await providerResult(signal, () => provider.lookupCompletedRefunds!(processorRef)));
    if (found.kind === "unknown") return null;
    if (found.processorRef !== processorRef || decimalToCents(found.captured) !== payment.amount)
      return [];
    if (found.refunds.reduce((sum, row) => sum + decimalToCents(row.amount), 0) === payment.amount)
      return true;
    return found.refunds.map((row) => ({ ...row, at: row.at ?? new Date() }));
  } catch {
    return null;
  }
}
async function send(
  deps: TenderRefundDeps,
  provider: PaymentProvider,
  refund: RefundRow,
  resolution: Resolution,
): Promise<RefundRow> {
  const { expired, signal } = resolution;
  signal.throwIfAborted();
  const payment = await capture(deps.db, refund);
  const asks = refund.sentAt === null && provider.existingRefundRefs !== undefined;
  let snapshot: CompletedRefunds | undefined;
  const refs = asks
    ? await providerResult(signal, () =>
        provider.existingRefundRefs!(payment.externalRef ?? payment.paymentRef, (result) => {
          snapshot = result;
        }),
      ).catch(() => {
        signal.throwIfAborted();
        return null;
      })
    : null;
  signal.throwIfAborted();
  const returned =
    asks && (snapshot || (refs?.length !== 0 && provider.lookupCompletedRefunds))
      ? await returnedRefunds(provider, payment, signal, snapshot)
      : [];
  if (returned === true)
    return recordOutcome(deps, refund.id, { kind: "never_sent", returned: true }, resolution);
  // Money already returned at the provider could go out again, so no clear answer sends nothing.
  if ((asks && refs === null) || returned === null)
    return recordOutcome(deps, refund.id, { kind: "never_sent" }, resolution);
  if (expired()) return read(deps.db, refund.id);
  // The reservation and send intent commit separately so no provider wait holds the venue writer.
  const stamped = await withTransaction(deps.db, async (tx) => {
    signal.throwIfAborted();
    await requireEconomicWrite(tx, deps.cfg, deps.admission);
    const current = await read(tx, refund.id);
    if (expired()) return null;
    const reading = deps.clock.now();
    if (await clockStopsRefund(tx, deps, null, reading)) return null;
    if (await refundRefused(tx, deps)) return null;
    const fresh = returned.length
      ? await newProviderRefunds(tx, payment, returned, reading.instant, current.id)
      : [];
    if (fresh.length) {
      const failed = await recordOutcomeIn(
        tx,
        deps,
        current.id,
        { kind: "never_sent", foundRefs: fresh.map((r) => r.providerRefundRef) },
        signal,
        resolution.raisedBy,
      );
      if (failed.state !== "failed") return null;
      const box = { nodeId: deps.cfg.nodeId, now: reading.instant };
      await storeFoundRefunds(tx, box, payment.id, returned);
      return failed;
    }
    const [row] = await tx
      .update(refunds)
      .set({
        sentAt: current.sentAt ?? reading.instant.toISOString(),
        sendCount: current.sendCount + 1,
        ...(refs === null ? {} : { refsBeforeSend: refs }),
      })
      .where(eq(refunds.id, refund.id))
      .returning();
    return row!;
  });
  if (stamped === null) return read(deps.db, refund.id);
  if (stamped.state !== "pending" || expired()) return stamped;
  let answer: RefundAnswer;
  try {
    answer = await providerResult(signal, () =>
      provider.sendRefund!({
        processorRef: payment.externalRef ?? payment.paymentRef,
        amount: amount(stamped),
        refundId: stamped.id,
        idempotencyKey: `tr_${stamped.id}`,
      }),
    );
  } catch {
    signal.throwIfAborted();
    answer = { kind: "uncertain", reason: "network" };
  }
  const evidence: RefundEvidence =
    answer.kind === "accepted"
      ? { kind: "lookup", lookup: await lookup(deps, provider, stamped, signal) }
      : { kind: "answer", answer, sendCount: stamped.sendCount };
  if (
    refundOutcome(evidence) === "failed" &&
    provider.lookupCompletedRefunds &&
    (await returnedRefunds(provider, payment, signal)) === true
  )
    evidence.returned = true;
  const answered = { ...resolution, signal: new AbortController().signal };
  const recorded = await recordOutcome(deps, refund.id, evidence, answered);
  if (
    !evidence.returned &&
    stamped.state === "pending" &&
    stamped.sendCount === 1 &&
    recorded.state === "failed" &&
    answer.kind === "refused" &&
    answer.documented &&
    answer.reason === "provider_balance_unavailable"
  ) {
    resolution.refusalReason = answer.reason;
  }
  return recorded;
}
async function resolve(
  deps: TenderRefundDeps,
  refund: RefundRow,
  resolver: RefundResolver,
  resolution: Resolution,
): Promise<RefundRow> {
  const { expired, signal } = resolution;
  signal.throwIfAborted();
  await withTransaction(deps.db, (tx) => requireEconomicWrite(tx, deps.cfg, deps.admission));
  const replaced = boxReplaced(deps.db, deps, refund);
  if (refund.sentAt === null && resolver !== "retry" && !replaced)
    return recordOutcome(deps, refund.id, { kind: "never_sent" }, resolution);
  const provider = await providerResult(signal, async () => {
    try {
      return await deps.refundProviderFor?.(refund.provider!);
    } catch (error) {
      if (refund.billPaymentId !== null && !countedOpen(refund)) throw error;
      return undefined;
    }
  });
  if (provider === undefined || provider.provider !== refund.provider) {
    if (refund.sentAt !== null || replaced) resolution.lookup = { kind: "unreachable" };
    return refund;
  }
  if (refund.sentAt === null && !replaced)
    return provider.sendRefund === undefined || expired()
      ? refund
      : send(deps, provider, refund, resolution);
  const reply = await lookup(deps, provider, refund, signal);
  const found = provider.existingRefundRefs ? await shareEqual(deps, refund, reply) : reply;
  resolution.lookup = found;
  if (refund.sentAt === null)
    return recordOutcome(
      deps,
      refund.id,
      found.kind === "none" ? { kind: "never_sent" } : { kind: "lookup", lookup: found },
      resolution,
    );
  const window = provider.refundResendWindowMs ?? null;
  const age = deps.clock.now().instant.getTime() - Date.parse(refund.sentAt);
  if (
    found.kind === "none" &&
    resolver !== "loop" &&
    provider.sendRefund !== undefined &&
    window !== null &&
    age >= 0 &&
    age < window &&
    !expired()
  ) {
    resolution.resent = true;
    return send(deps, provider, refund, resolution);
  }
  return recordOutcome(deps, refund.id, { kind: "lookup", lookup: found }, resolution);
}

export async function resumeTenderRefund(
  deps: TenderRefundDeps,
  refundId: string,
  resolver: RefundResolver,
) {
  const { refund, release } = await claimPendingRefund(deps, refundId, readSaleRefund);
  if (release === null)
    return { ...toTenderRefundView(refund), ...failedRefundReturned(deps.db, refund) };
  return resolveClaimedTenderRefund(deps, refundId, resolver, release);
}

export async function resumeBillCardRefund(
  deps: TenderRefundDeps,
  refundId: string,
  resolver: RefundResolver,
  raisedBy: AlertOrigin = "stored",
) {
  const { refund, release } = await claimPendingRefund(deps, refundId, readBillRefund);
  if (release === null) return { claimed: false as const, refund };
  const result = await resolveClaimedRefund(deps, refundId, resolver, release, raisedBy);
  return { claimed: true as const, ...result };
}

export async function recoverCardRefund(deps: TenderRefundDeps, refundId: string): Promise<void> {
  const { release } = await claimPendingRefund(deps, refundId, read);
  if (release !== null)
    await resolveClaimedRefund(deps, refundId, "loop", release, jobOrigin("payment_check"));
}

export async function checkCountedRefund(deps: TenderRefundDeps, id: string) {
  const { refund, release } = await claimPendingRefund(deps, id, read);
  if (release) {
    const checked = await resolveClaimedRefund(
      deps,
      id,
      "loop",
      release,
      jobOrigin("payment_check"),
    );
    return { ...checked, silent: checked.lookup === null && tenderRefundIsLive(deps.db, id) };
  }
  for (const [task, running] of resolversOf(deps.db).pending) {
    if (running.id !== id) continue;
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<null>((done) => {
      timer = setTimeout(() => done(null), 10000);
    });
    try {
      const row = await Promise.race([task, timeout]);
      return {
        refund: row ?? refund,
        lookup: row ? running.resolution.lookup : null,
        silent: !row && !running.resolution.resent,
      };
    } finally {
      clearTimeout(timer!);
    }
  }
}

function claimPendingRefund(
  deps: TenderRefundDeps,
  refundId: string,
  readRefund: (tx: Transaction, id: string) => Promise<RefundRow>,
) {
  return withTransaction(deps.db, async (tx) => {
    await requireEconomicWrite(tx, deps.cfg, deps.admission);
    const refund = await readRefund(tx, refundId);
    const release =
      canResolve(deps.db, refund) ||
      (readRefund === read &&
        countedOpen(refund) &&
        !tenderRefundIsLive(deps.db, refundId) &&
        !resolversOf(deps.db).stopping)
        ? claimTenderRefund(deps.db, refundId)
        : null;
    return { refund, release };
  });
}

export async function resolveClaimedTenderRefund(
  deps: TenderRefundDeps,
  refundId: string,
  resolver: RefundResolver,
  release: () => void,
) {
  const { refund, refusalReason } = await resolveClaimedRefund(deps, refundId, resolver, release);
  return {
    ...toTenderRefundView(refund),
    ...failedRefundReturned(deps.db, refund),
    ...(refusalReason === undefined ? {} : { refusalReason }),
  };
}

export async function resolveClaimedRefund(
  deps: TenderRefundDeps,
  refundId: string,
  resolver: RefundResolver,
  release: () => void,
  raisedBy: AlertOrigin = "stored",
) {
  let expired = false;
  let timer: ReturnType<typeof setTimeout>;
  // A response deadline does not end the actual provider call or release its resolver ownership.
  const state = resolversOf(deps.db);
  const pending = state.pending;
  const controller = new AbortController();
  const resolution: Resolution = {
    signal: controller.signal,
    expired: () => expired,
    raisedBy,
    lookup: null,
    resent: false,
  };
  const task: Promise<RefundRow> = read(deps.db, refundId)
    .then(async (refund) => {
      if (state.stopping) return refund;
      try {
        return await resolve(deps, refund, resolver, resolution);
      } catch (error) {
        if (controller.signal.aborted) return refund;
        if (deps.stopSignal?.aborted && error === deps.stopSignal.reason) return refund;
        throw error;
      }
    })
    .finally(() => {
      pending.delete(task);
      release();
    });
  pending.set(task, { id: refundId, controller, resolution });
  const deadline = new Promise<RefundRow>((resolveDeadline, rejectDeadline) => {
    timer = setTimeout(() => {
      expired = true;
      read(deps.db, refundId).then(resolveDeadline, rejectDeadline);
    }, 10_000);
  });
  try {
    return await Promise.race([
      task.then((row) => ({
        refund: row,
        lookup: resolution.lookup,
        resent: resolution.resent,
        refusalReason: row.state === "failed" ? resolution.refusalReason : undefined,
      })),
      deadline.then((refund) => ({
        refund,
        lookup: null,
        resent: false,
        refusalReason: undefined,
      })),
    ]);
  } finally {
    clearTimeout(timer!);
  }
}
