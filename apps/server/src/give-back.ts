import { createHash } from "node:crypto";
import { MANUAL_PROVIDER } from "@waitron/payments";
import { assertTakesTender } from "./device-session.js";
import { emergencyRefundTenders, refundsOfPayments } from "./closed-bill-money.js";
import { receiptThenTip } from "./found-refunds.js";
import { refusePlainRefundOfAdvance } from "./advance-taken-off.js";
import { profileAllows } from "@waitron/layouts";
import { and, eq, ne, inArray, sql } from "drizzle-orm";
import { findAdjustmentReason, listAdjustmentReasons } from "@waitron/adjustments";
import { billPayments, saleLines, tenders, type Transaction } from "@waitron/db";
import type { TrustedReading } from "@waitron/fiscal";
import {
  authorize,
  type Authorization,
  type Override,
  type PersonAuthority,
  type PinAttempts,
  type SecretCheck,
} from "@waitron/identity";
import { AppError, centsToDecimal, hasCode, type SaleId } from "@waitron/shared";
import { refundApprovedCorrection, refundApprovesCorrection } from "./advance-reopening.js";
import { invalid } from "./bill-allocation.js";
import { checkCollectionCancellation } from "./collection-cancel.js";
import { correctionPaymentSales, refundIdsOn } from "./correction-payments.js";
import { sameCorrectiveDelivery } from "./corrective-delivery.js";
import { resolveTransactionScope } from "./find-bill-transactions.js";
import { refuseReopenedBills } from "./reopened-party-guard.js";
import type { DeviceBinding } from "./device-session.js";
import {
  cents,
  tenderMethods,
  partRefunds,
  giveBackRefundOf,
  orderedEntries,
  planWithRights,
  rightsFor,
  type GiveBackPart,
  type NeededRight,
} from "./give-back-plan.js";
import {
  comparablePartsOf,
  legsOf,
  openCorrectionPart,
  outcomeOf,
  parseGiveBackWrite,
  partsKey,
  partSubmissionId,
  pressRunning,
  readGiveBackOutcomeOf,
  readStoredGiveBack,
  refuseUnseenRefunds,
  slotOf,
  type GiveBackOutcome,
  type GiveBackWrite,
  type GiveBackWriteDeps,
  type RefundRow,
  type StoredGiveBack,
} from "./give-back-press.js";
import { correctionTargetLines } from "./cancelled-lines.js";
import { isCardWay, readFacts, OUTSIDE_WAITRON, refundFamilies } from "./give-back-read.js";
import { giveBackOnReader, type PartAuthority } from "./give-back-reader.js";
import { giveCorrectionCash } from "./invoice-correction-cash.js";
import { deviceDrawer, enqueueRefundDrawer } from "./receipt-print.js";
import {
  authorizeRefund,
  ownRepeatAdmitted,
  refundPermission,
  type RefundOf,
} from "./refund-permission.js";
import { readRefundableTenders } from "./tender-refund-balance.js";
import { carryNewTenderRefund } from "./tender-refund-completion.js";
import {
  insertRefundReservation,
  isPartPayment,
  refundPrint,
  reserveTenderRefund,
} from "./tender-refund-reservation.js";
import type { TenderRefundReservationRequest } from "./tender-refund-types.js";
import { captureFor, capturesFor, type TenderRefundDeps } from "./tender-refunds.js";
import type { TenderRefundRequest } from "./tender-refund-types.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import { requireEconomicWrite } from "./trading-admission.js";
import "./errors.js";

const reasonText = (name: string, note: string | null) =>
  (note === null ? name : `${name}: ${note}`).slice(0, 500);

async function reasonTextOf(tx: Transaction, ask: GiveBackWrite): Promise<string> {
  const reason = await findAdjustmentReason(tx, ask.reasonId);
  if (reason.noteRequired && ask.note === null) throw new AppError("adjustment.note_required", {});
  return reasonText(reason.name, ask.note);
}

/**
 * The reason text the press's rows were stored under, once `ask`'s reason and note are found to
 * have written it; otherwise refuses `reused`. The rows hold only the text, so a reason renamed
 * since is matched by the text alone: the note must be the one the text ends with, and then which
 * reason it was is not checked. A name holding ": ", or a text 500 characters long (which may have
 * been cut short), cannot be split from the stored text, so such a press is matched only while its
 * reason keeps its name.
 */
async function storedReasonOf(
  tx: Transaction,
  ask: GiveBackWrite,
  rows: readonly { reason: string }[],
  reused: () => AppError,
): Promise<string> {
  const texts = new Set(rows.map((row) => row.reason));
  if (texts.size !== 1) throw reused();
  const [text] = [...texts] as [string];
  const reasons = await listAdjustmentReasons(tx);
  const writer = reasons.find((reason) => reasonText(reason.name, ask.note) === text);
  if (writer !== undefined) {
    if (writer.id !== ask.reasonId) throw reused();
    return text;
  }
  const suffix = ask.note === null ? "" : `: ${ask.note}`;
  const name = text.slice(0, text.length - suffix.length);
  if (text.length >= 500 || !text.endsWith(suffix) || name.includes(": ")) throw reused();
  return text;
}

/** Whether any of `rows` is a reader card's refund, whose press writes its parts one at a time. */
const onReader = (rows: readonly RefundRow[]) =>
  rows.some((row) => row.method === "card" && !row.manual);

/**
 * Checks a resend of the press `ask` against the rows its first send wrote, as each write's own
 * replay checks them: every part it names was written with the same money, reason
 * and note, and nothing it does not name was. Writes nothing.
 */
async function checkResend(
  tx: Transaction,
  deps: GiveBackWriteDeps,
  cfg: DeviceRequestConfig,
  reading: TrustedReading,
  saleId: SaleId,
  ask: GiveBackWrite,
  stored: StoredGiveBack,
  legs: readonly RefundRow[],
  personId: string,
): Promise<void> {
  const reused = () => new AppError("submission.id_reused", { submissionId: ask.ids.refund });
  const amountOf = (kind: string) =>
    ask.expected.filter((part) => part.kind === kind).reduce((sum, part) => sum + part.amount, 0);
  const asked = cents(ask.request.amount);
  if (
    ask.request.purpose === "extra"
      ? amountOf("extra") !== asked || ask.expected.some((part) => part.kind !== "extra")
      : amountOf("refund") + amountOf("correction") !== asked ||
        amountOf("extra") !== cents(ask.request.extra)
  )
    throw reused();
  const reason = await storedReasonOf(
    tx,
    ask,
    [...stored.refund, ...stored.extra, ...legs, ...(stored.correction ? [stored.correction] : [])],
    reused,
  );
  const kinds = new Set(ask.expected.map((part) => part.kind));
  if (ask.request.correctiveDelivery !== undefined && !kinds.has("correction"))
    throw invalid("correctiveDelivery");
  if (
    (stored.refund.length > 0 &&
      !ask.expected.some(
        (part) => part.kind !== "correction" && slotOf(ask, part.kind) === "refund",
      )) ||
    (stored.extra.length > 0 &&
      !ask.expected.some(
        (part) => part.kind !== "correction" && slotOf(ask, part.kind) === "extra",
      )) ||
    (stored.correction !== undefined && !kinds.has("correction"))
  )
    throw reused();
  const orderId = ask.request.cancelCollectionId;
  if (
    orderId !== undefined &&
    (ask.request.purpose !== "goodwill" ||
      legs.length !== 1 ||
      legs[0]!.tipAmount !== cents(ask.request.extra) ||
      legs[0]!.appliedAmount !== asked ||
      !(await tx.get(sql`select 1 from collection_schedule c join sales s on s.working_order_id=c.order_id
      where c.order_id=${orderId} and s.id=${saleId} and c.cancelled_at is not null`)))
  )
    throw reused();
  if (orderId === undefined && legs.some((row) => row.tipAmount > 0)) throw reused();
  const present = ask.expected.map((part) =>
    part.kind === "extra" && orderId !== undefined
      ? true
      : part.kind === "correction"
        ? stored.correction !== undefined
        : stored[slotOf(ask, part.kind)].length > 0,
  );
  // Only a reader's press stops between parts, and only ever before all the later ones.
  const missing = present.indexOf(false);
  if (
    missing !== -1 &&
    (!onReader([...stored.refund, ...stored.extra, ...legs]) ||
      present.slice(missing).some(Boolean))
  )
    throw reused();
  const { way } = ask.request;
  if (ask.expected.some((part) => part.way !== way)) throw reused();
  if (legs.some((leg) => leg.note !== (ask.outsideNote ?? null))) throw reused();
  const methods = await tenderMethods(
    tx,
    ask.request.cashInstead
      ? [...stored.refund, ...stored.extra, ...legs].map((row) => row.tenderId!)
      : [],
  );
  for (const [index, part] of ask.expected.entries()) {
    if (!present[index] || (orderId !== undefined && part.kind === "extra")) continue;
    if (part.kind === "correction") {
      const row = stored.correction!;
      for (const leg of legs) {
        if (
          leg.method === "cash" &&
          leg.fingerprint !==
            refundPrint({
              saleId: leg.saleId!,
              tenderId: leg.tenderId!,
              appliedAmount: leg.appliedAmount,
              tipAmount: leg.tipAmount,
              reason: leg.reason,
              manualConfirmed: false,
              invoiceCorrectionId: row.id,
              ...(methods.get(leg.tenderId!) === "card" && { cashInstead: true as const }),
              ...(ask.drawer === undefined ? {} : { drawer: ask.drawer }),
            })
        )
          throw reused();
      }
      let quoted = row.allocation;
      let quotedIds = row.lineIds;
      if (row.allocation !== null) {
        const { lines } = await correctionTargetLines(tx, saleId);
        const ids = [...new Set([...lines.map((line) => line.id), ...Object.keys(row.allocation)])];
        const familyOf = await refundFamilies(tx, saleId, lines, ids);
        quoted = {};
        for (const line of lines) {
          for (const id of familyOf(line.id)) {
            const amount = row.allocation[id];
            if (amount === undefined) continue;
            const total = (quoted[line.id] ??= { count: 0, cents: 0 });
            total.cents += amount.cents;
            total.count += amount.count;
          }
        }
        quotedIds = Object.keys(quoted);
      }
      const counted = Object.entries(quoted ?? {}).filter(([, line]) => line.count > 0);
      if (
        row.gross !== part.amount ||
        JSON.stringify([...(quotedIds ?? [])].sort()) !== JSON.stringify(part.lineIds ?? []) ||
        (quoted === null ? undefined : JSON.stringify(orderedEntries(quoted))) !==
          JSON.stringify(part.allocation) ||
        (quoted !== null &&
          JSON.stringify(
            orderedEntries(Object.fromEntries(counted.map(([id, row]) => [id, row.count]))),
          ) !== JSON.stringify(ask.request.portionCounts ?? {})) ||
        (ask.request.allocation !== undefined &&
          JSON.stringify(ask.request.allocation) !== JSON.stringify(part.allocation)) ||
        !sameCorrectiveDelivery(row.delivery, ask.request.correctiveDelivery)
      )
        throw new AppError("submission.id_reused", { submissionId: ask.ids.correction });
      if (quoted !== null && counted.length === 0) {
        const ids = JSON.stringify(Object.keys(quoted));
        const allocated = await tx
          .select({ dish: sql<string>`coalesce(${saleLines.parentLineId}, ${saleLines.id})` })
          .from(saleLines)
          .where(inArray(saleLines.id, sql`(select value from json_each(${ids}))`));
        if (allocated.some(({ dish }) => !ask.request.lineIds?.includes(dish)))
          throw new AppError("submission.id_reused", { submissionId: ask.ids.correction });
      }
      continue;
    }
    const rows = stored[slotOf(ask, part.kind)];
    const given = (row: RefundRow) =>
      part.kind === "extra" ? row.tipAmount + row.appliedAmount : row.appliedAmount;
    const sum = rows.reduce((total, row) => total + given(row), 0);
    // A reader stops an extra after its tip's refund when that one is not made at once, before
    // the overpayment's is sent.
    const stoppedAfterTip =
      part.kind === "extra" &&
      onReader(rows) &&
      rows.every((row) => row.appliedAmount === 0) &&
      sum < part.amount;
    if (sum !== part.amount && !stoppedAfterTip) throw reused();
    // When an extra takes payment money too, each of its tip refunds names the whole extra, so a
    // resend naming another amount is refused by the refund's own repeat check.
    const splitTip = (row: RefundRow) =>
      part.kind === "extra" &&
      row.appliedAmount === 0 &&
      (stoppedAfterTip || rows.some((other) => other.appliedAmount > 0));
    for (const row of rows)
      await reserveTenderRefund(
        tx,
        cfg,
        saleId,
        {
          ...(ask.drawer === undefined ? {} : { drawer: ask.drawer }),
          submissionId: row.submissionId!,
          tenderId: row.tenderId!,
          appliedAmount: centsToDecimal(row.appliedAmount),
          tipAmount: centsToDecimal(row.tipAmount),
          ...(splitTip(row) && { extraOf: centsToDecimal(part.amount) }),
          reason,
          ...(row.manual ? { manualConfirmed: true } : {}),
          ...(methods.get(row.tenderId!) === "card" ? { cashInstead: true } : {}),
        },
        { requestedBy: personId, authorizedBy: row.authorizedBy! },
        reading.instant.toISOString(),
        { backend: deps.backend, reading },
      );
  }
}

async function matchesPayout(
  tx: Transaction,
  saleId: SaleId,
  { way, cashInstead }: GiveBackWrite["request"],
  rows: readonly RefundRow[],
): Promise<boolean> {
  if (isCardWay(way))
    return (
      (!cashInstead || rows.length > 0) &&
      rows.every((row) => row.tenderId === way && row.method === (cashInstead ? "cash" : "card"))
    );
  if (rows.some((row) => row.method !== way)) return false;
  if (rows.length === 0) return true;
  const paying = await correctionPaymentSales(tx, saleId);
  const originals = await tx
    .select({ id: tenders.id })
    .from(tenders)
    .where(
      and(
        inArray(
          tenders.saleId,
          paying.map((sale) => sale.saleId),
        ),
        cashInstead ? undefined : ne(tenders.method, "card"),
      ),
    );
  const later = rows.flatMap((row) => (row.billPaymentId === null ? [] : [row.billPaymentId]));
  if (later.length)
    originals.push(
      ...(await tx
        .select({ id: billPayments.id })
        .from(billPayments)
        .where(
          and(
            inArray(billPayments.id, later),
            cashInstead ? undefined : ne(billPayments.method, "card"),
          ),
        )),
    );
  return rows.every((row) => originals.some(({ id }) => id === row.tenderId));
}

/** Who gives back, and the supervisor's PIN when one was typed, checked ahead of the transaction. */
export interface GiveBackActor {
  device: DeviceBinding | null;
  authority: PersonAuthority;
  personId: string;
  sessionId: string;
  override?: Override & { checked?: SecretCheck };
  attempts: PinAttempts;
}

/** What the write answers, and the correction the route files once it has committed: a separate
 * terminal's money is already gone, so a refused filing must not undo its record. On a card
 * reader, once the caller's transaction has committed, `onReader` gives every part back and
 * answers. */
export type GiveBackResult =
  | { outcome: GiveBackOutcome; fileAfter: string | null }
  | { onReader: (deps: TenderRefundDeps) => Promise<GiveBackOutcome> };

/** Each of `rights` granted to the signed-in person or the supervisor whose PIN `who` carries,
 * refusing the first neither holds; the refund's right is the one refund rule's for `of`. */
async function authorizeRights(
  tx: Transaction,
  who: GiveBackActor,
  rights: readonly NeededRight[],
  of: RefundOf,
): Promise<{ refund?: Authorization; rectify?: Authorization }> {
  const granted: { refund?: Authorization; rectify?: Authorization } = {};
  for (const right of rights) {
    if (right === "sale.rectify")
      granted.rectify = await authorize(
        tx,
        { sessionId: who.sessionId, permission: right, override: who.override },
        who.attempts,
      );
    else granted.refund = await authorizeRefund(tx, who, who.override, of);
  }
  return granted;
}

async function resendRights(
  tx: Transaction,
  ask: GiveBackWrite,
  stored: StoredGiveBack,
  legs: readonly RefundRow[],
  of: RefundOf,
): Promise<NeededRight[]> {
  return rightsFor({
    refund: ask.expected.some((part) => part.kind === "refund"),
    extra: ask.expected.some((part) => part.kind === "extra"),
    leg: legs.length > 0,
    rectify:
      stored.correction !== undefined && !(await refundApprovedCorrection(tx, stored.correction)),
    refundRight: refundPermission(of),
  });
}

function terminalPrint(ask: GiveBackWrite) {
  const { purpose, lineIds, portionCounts, allocation, way, amount, extra } = ask.request;
  const details = [
    purpose,
    lineIds?.slice().sort(),
    portionCounts && orderedEntries(portionCounts),
    allocation,
    way,
    cents(amount),
    cents(extra),
    ask.expected,
    ask.returned,
    ask.leftUnderWay,
    ask.reasonId,
    ask.note,
  ];
  return "terminal:" + createHash("sha256").update(JSON.stringify(details)).digest("hex");
}

function terminalResult(row: RefundRow, replayed: boolean): GiveBackResult {
  return {
    fileAfter: null,
    outcome: {
      paymentOnly: true,
      parts: [
        {
          kind: "refund",
          state: "completed",
          refundId: row.id,
          amount: centsToDecimal(row.appliedAmount + row.tipAmount),
        },
      ],
      rest: null,
      refusal: null,
      underWay: null,
      replayed,
    },
  };
}

async function recordTerminalPayout(
  tx: Transaction,
  deps: GiveBackWriteDeps,
  cfg: DeviceRequestConfig,
  reading: TrustedReading,
  saleId: SaleId,
  who: GiveBackActor,
  ask: GiveBackWrite,
  failure: AppError,
): Promise<GiveBackResult> {
  const { way: tenderId, amount, extra } = ask.request;
  const paying = await correctionPaymentSales(tx, saleId);
  const { refundIds } = await refundIdsOn(tx, paying);
  if (!refundIds.some((id) => !ask.refundsSeen.includes(id))) throw failure;
  const capture = (await capturesFor(tx, saleId, [tenderId])).get(tenderId);
  if (capture?.provider !== MANUAL_PROVIDER || !capture.billPaymentId) throw failure;
  assertTakesTender(who.device, "hand-keyed-card");
  if (await isPartPayment(tx, saleId)) await refusePlainRefundOfAdvance(tx, saleId, { tenderId });
  if (emergencyRefundTenders(tx, [saleId]).has(tenderId))
    throw new AppError("tender.refunded_on_another_box", { tenderId });
  const facts = await readFacts(tx, deps, cfg, reading, saleId, who.device);
  if (facts.fullInvoice && (await facts.recordsUnchecked()))
    throw new AppError("invoice_correction.chain_unsound", { saleId });
  if ((await refundsOfPayments(tx, [capture.billPaymentId])).some((row) => row.state === "pending"))
    throw new AppError("tender.refund_in_progress", { tenderId });
  if (ask.leftUnderWay === undefined) throw invalid("leftUnderWay");
  const total = ask.expected.reduce((sum, part) => sum + part.amount, 0);
  const paid = total - cents(ask.leftUnderWay);
  if (
    total !== cents(amount) + cents(extra) ||
    paid <= 0 ||
    paid > capture.amount ||
    ask.expected.some(
      (part) => part.way !== tenderId || !["refund", "extra", "correction"].includes(part.kind),
    )
  )
    throw invalid("expected");
  const [bill] = await tx
    .select()
    .from(billPayments)
    .where(eq(billPayments.id, capture.billPaymentId));
  if (bill?.state !== "received") throw failure;
  const requestedTip = ask.request.purpose === "extra" ? paid : cents(extra);
  const { appliedAmount, tipAmount } = await receiptThenTip(tx, bill, paid, requestedTip);
  const reason = await reasonTextOf(tx, ask);
  const of = await giveBackRefundOf(tx, ask.request, true, tipAmount > 0, [], reading.instant);
  const granted = await authorizeRefund(tx, who, who.override, of);
  const row = await insertRefundReservation(tx, cfg, {
    ...(capture.billPaymentId === tenderId ? { billPaymentId: tenderId } : { saleId, tenderId }),
    submissionId: ask.ids.refund,
    fingerprint: terminalPrint(ask),
    appliedAmount,
    tipAmount,
    reason,
    requestedBy: who.personId,
    authorizedBy: granted.authorizedBy,
    method: "card",
    manual: true,
    createdAt: reading.instant.toISOString(),
  });
  const completed = await carryNewTenderRefund(tx, deps, cfg.nodeId, reading, row, {
    alreadyPaid: true,
    manualPaymentRef: async () => capture.paymentRef,
  });
  return terminalResult(completed, false);
}

export async function giveBack(
  tx: Transaction,
  deps: GiveBackWriteDeps,
  cfg: DeviceRequestConfig,
  saleId: SaleId,
  who: GiveBackActor,
  body: object,
): Promise<GiveBackResult> {
  const ask = parseGiveBackWrite(body as Record<string, unknown>);
  const reading = deps.clock.now();
  await requireEconomicWrite(tx, cfg, deps.admission);
  const manualFor = (manual: boolean) => {
    if (!manual) return null;
    if (!ask.manualConfirmed) throw invalid("manualConfirmed");
    return { tenderId: ask.request.way };
  };
  const { cashInstead } = ask.request;
  const earlier = await readStoredGiveBack(tx, saleId, ask.ids);
  if (earlier !== undefined) {
    const terminal = earlier.refund.find((row) => row.fingerprint?.startsWith("terminal:"));
    if (terminal) {
      if (
        !ask.manualConfirmed ||
        terminal.submissionId !== ask.ids.refund ||
        terminal.fingerprint !== terminalPrint(ask)
      )
        throw new AppError("submission.id_reused", { submissionId: ask.ids.refund });
      if (terminal.requestedBy !== who.personId || !ownRepeatAdmitted(who.authority, "sale.refund"))
        await authorizeRefund(
          tx,
          who,
          who.override,
          await giveBackRefundOf(
            tx,
            ask.request,
            true,
            terminal.tipAmount > 0,
            [],
            reading.instant,
          ),
        );
      return terminalResult(terminal, true);
    }
    const pressLegs = await legsOf(tx, earlier, ask);
    const legs = pressLegs.own;
    const rows = [...earlier.refund, ...earlier.extra, ...legs];
    if (
      ask.request.way === "cash" &&
      cashInstead &&
      rows.reduce((sum, row) => sum + row.appliedAmount + row.tipAmount, 0) !==
        Math.min(
          cents(ask.request.cashAmount ?? ask.request.amount),
          cents(ask.request.amount) - pressLegs.covered,
        ) +
          cents(ask.request.extra)
    )
      throw new AppError("submission.id_reused", { submissionId: ask.ids.refund });
    if (!(await matchesPayout(tx, saleId, ask.request, rows)))
      throw new AppError("submission.id_reused", { submissionId: ask.ids.refund });
    const manual = rows.some((row) => row.manual);
    if (manual && !ask.manualConfirmed) throw invalid("manualConfirmed");
    const written = [...rows, ...(earlier.correction === undefined ? [] : [earlier.correction])];
    // As of the first press, so whoever could make it can repeat it after the trading day changes.
    const of = await giveBackRefundOf(
      tx,
      ask.request,
      manual,
      rows.some((row) => row.tipAmount > 0),
      rows.flatMap((row) => (row.tenderId === null ? [] : [row.tenderId])),
      new Date(Math.min(...written.map((row) => Date.parse(row.createdAt)))),
    );
    const ownRepeat =
      written.every((row) => row.requestedBy === who.personId) &&
      ownRepeatAdmitted(who.authority, refundPermission(of));
    if (!ownRepeat)
      await authorizeRights(tx, who, await resendRights(tx, ask, earlier, legs, of), of);
    await checkResend(tx, deps, cfg, reading, saleId, ask, earlier, legs, who.personId);
    const fileAfter = manual && earlier.correction?.state === "open" ? earlier.correction.id : null;
    return {
      outcome: await outcomeOf(
        tx,
        deps,
        cfg,
        earlier,
        ask,
        pressLegs,
        true,
        null,
        pressRunning(deps.db, ask),
      ),
      fileAfter,
    };
  }

  await refuseReopenedBills(tx, (await resolveTransactionScope(tx, saleId)).workingOrderIds);
  // First, so a second cancel of one order is refused as cancelled, not for the first one's refund.
  if (ask.request.cancelCollectionId !== undefined)
    await checkCollectionCancellation(
      tx,
      saleId,
      ask.request.cancelCollectionId,
      ask.request,
      cents(ask.request.amount),
      cents(ask.request.extra),
    );
  const terminal = ask.manualConfirmed && isCardWay(ask.request.way);
  if (terminal && ask.leftUnderWay === undefined) throw invalid("leftUnderWay");
  if (!terminal) await refuseUnseenRefunds(tx, saleId, ask.refundsSeen);
  let current;
  try {
    current = await planWithRights(tx, deps, cfg, reading, saleId, who.device, ask.request);
    const { plan } = current;
    if (
      plan.returned !== ask.returned ||
      partsKey(comparablePartsOf(plan.parts)) !== partsKey(ask.expected) ||
      (terminal &&
        ask.leftUnderWay !== undefined &&
        cents(ask.leftUnderWay) !== cents(plan.leftUnderWay) + cents(plan.returned ?? "0.00"))
    )
      throw new AppError("give_back.changed", { saleId });
  } catch (error) {
    if (
      terminal &&
      error instanceof AppError &&
      (hasCode(error, "give_back.changed") ||
        hasCode(error, "invoice_correction.refund_pending") ||
        hasCode(error, "invoice_correction.already_open") ||
        hasCode(error, "tender.refund_exceeds_payment") ||
        (hasCode(error, "management.request_invalid") &&
          ["amount", "way", "lineIds", "portionCounts"].includes(String(error.params.field))))
    )
      return recordTerminalPayout(tx, deps, cfg, reading, saleId, who, ask, error);
    if (
      ask.request.portionCounts !== undefined &&
      error instanceof AppError &&
      hasCode(error, "management.request_invalid") &&
      ["amount", "lineIds", "portionCounts"].includes(String(error.params.field))
    )
      throw new AppError("give_back.changed", { saleId });
    throw error;
  }
  const { plan, rights, refundOf, paidOn, combinedPayments } = current;
  if (terminal && !plan.manual) throw invalid("manualConfirmed");
  const canChoose =
    ask.request.way !== OUTSIDE_WAITRON &&
    who.device !== null &&
    profileAllows(who.device, "open-cash-drawer");
  if (
    ask.drawer !== undefined
      ? !canChoose
      : canChoose &&
        refundOf.payout === "cash" &&
        !(await deviceDrawer(tx, cfg.origin.deviceId)).drawerPrinterId
  )
    throw new AppError("drawer.assignment_changed", {});
  const drawer = ask.drawer === undefined ? {} : { drawer: ask.drawer };
  const manual = manualFor(plan.manual);
  const reason = await reasonTextOf(tx, ask);
  const granted = await authorizeRights(tx, who, rights, refundOf);
  const refundRight = refundPermission(refundOf);
  const correction = plan.parts.find((part) => part.kind === "correction");
  const leg =
    correction === undefined
      ? 0
      : cents(correction.amount) - cents(plan.leftUnderWay) - cents(plan.returned ?? "0.00");

  const cancelling = ask.request.cancelCollectionId !== undefined;
  if (
    cancelling &&
    (manual !== null ||
      leg !== cents(ask.request.amount) ||
      plan.parts.some((part) => part.kind === "refund"))
  )
    throw invalid("cancelCollectionId");

  const payments =
    combinedPayments?.filter((row) => row.saleId === saleId) ??
    (await readRefundableTenders(tx, saleId)).filter((row) =>
      ask.request.way === "cash" ? row.method === "cash" : row.tenderId === ask.request.way,
    );
  const written = { refund: 0, extra: 0 };
  const writes = partRefunds(
    plan.parts.map((part) => ({ kind: part.kind, amount: cents(part.amount) })),
    payments,
  ).map((row) => {
    return {
      kind: row.kind,
      request: {
        ...drawer,
        submissionId: partSubmissionId(ask.ids[slotOf(ask, row.kind)], written[row.kind]++),
        tenderId: row.tenderId,
        appliedAmount: centsToDecimal(row.applied),
        tipAmount: centsToDecimal(row.tip),
        ...(row.extraOf !== undefined && { extraOf: centsToDecimal(row.extraOf) }),
        reason,
        ...(manual === null ? {} : { manualConfirmed: true }),
        ...(cashInstead &&
        payments.some((payment) => payment.tenderId === row.tenderId && payment.method === "card")
          ? { cashInstead: true }
          : {}),
      } satisfies TenderRefundReservationRequest,
    };
  });
  // A card's leg is the refund of one payment, which may be an advance's the invoice took off.
  const legSaleId = ask.request.way === "cash" ? saleId : paidOn;
  const legRequest = (correctionId: string): TenderRefundRequest => ({
    submissionId: ask.ids.leg,
    tenderId: ask.request.way,
    appliedAmount: centsToDecimal(leg),
    tipAmount: cancelling ? ask.request.extra : "0.00",
    reason,
    ...(manual === null ? {} : { manualConfirmed: true }),
    invoiceCorrection: { id: correctionId, requestId: ask.ids.leg },
  });
  const open = (
    into: Transaction,
    reading: TrustedReading,
    part: GiveBackPart,
    authorization: Authorization,
  ) =>
    openCorrectionPart(into, deps, cfg, reading, saleId, ask, part, {
      personId: who.personId,
      authorization,
    });

  if (!cashInstead && !plan.manual && isCardWay(ask.request.way) && (leg > 0 || writes.length > 0))
    return {
      onReader: (refundDeps) =>
        giveBackOnReader(refundDeps, cfg, saleId, ask, {
          personId: who.personId,
          // Each part's transaction asks the rights again, from the person's roles and session as
          // they are then; the supervisor's PIN checked ahead is not asked again. A correction's are
          // judged as of its own opening, which is what its filing stands on.
          authorize: async (into, part, reading) => {
            const fresh: { refund?: Authorization; rectify?: Authorization } = {};
            const needs: NeededRight[] =
              part.kind === "correction"
                ? [
                    ...((await refundApprovesCorrection(into, saleId, reading.instant))
                      ? []
                      : (["sale.rectify"] as const)),
                    ...(leg > 0 ? [refundRight] : []),
                  ]
                : [refundRight];
            for (const right of needs) {
              if (right === "sale.rectify")
                fresh.rectify = await authorize(into, {
                  sessionId: who.sessionId,
                  permission: right,
                  override: who.override,
                });
              else
                fresh.refund = await authorizeRefund(
                  into,
                  { sessionId: who.sessionId },
                  who.override,
                  refundOf,
                );
            }
            return fresh;
          },
          // A part writing two refunds, an extra's tip and its overpayment, sends each in turn.
          parts: plan.parts.flatMap((part): Parameters<typeof giveBackOnReader>[4]["parts"] =>
            part.kind === "correction"
              ? [
                  {
                    part,
                    refund:
                      leg > 0
                        ? (correctionId: string, fresh: PartAuthority) => ({
                            saleId: legSaleId,
                            request: legRequest(correctionId),
                            actor: {
                              requestedBy: who.personId,
                              authorizedBy: fresh.refund!.authorizedBy,
                            },
                          })
                        : null,
                  },
                ]
              : writes
                  .filter((write) => !cancelling && write.kind === part.kind)
                  .map(({ request }) => ({
                    part,
                    refund: (_: string, fresh: PartAuthority) => ({
                      request,
                      actor: {
                        requestedBy: who.personId,
                        authorizedBy: fresh.refund!.authorizedBy,
                      },
                    }),
                  })),
          ),
          open,
          checkResend: async (into, reading, stored) => {
            const { own } = await legsOf(into, stored, ask);
            const rows = [...stored.refund, ...stored.extra, ...own];
            if (!(await matchesPayout(into, saleId, ask.request, rows)))
              throw new AppError("submission.id_reused", { submissionId: ask.ids.refund });
            await checkResend(into, deps, cfg, reading, saleId, ask, stored, own, who.personId);
          },
        }),
    };

  const createdAt = reading.instant.toISOString();
  const manualPaymentRef = async (reserved: RefundRow) =>
    (await captureFor(tx, reserved))!.paymentRef;
  const carry = (reserved: RefundRow, opensDrawer: boolean) =>
    carryNewTenderRefund(
      tx,
      deps,
      cfg.nodeId,
      reading,
      reserved,
      manual !== null
        ? { manualPaymentRef }
        : opensDrawer
          ? {
              ...drawer,
              openDrawer: (done, printers) =>
                enqueueRefundDrawer(
                  tx,
                  cfg,
                  done.id,
                  who.personId,
                  {
                    authorizedBy: done.authorizedBy!,
                    viaOverride: done.authorizedBy !== who.personId,
                  },
                  printers,
                  ask.drawer === undefined &&
                    refundOf.paidBy === "card" &&
                    refundOf.payout === "cash",
                ),
            }
          : drawer,
    );
  for (const [index, write] of writes.entries()) {
    const { refund: reserved } = await reserveTenderRefund(
      tx,
      cfg,
      saleId,
      write.request,
      { requestedBy: who.personId, authorizedBy: granted.refund!.authorizedBy },
      createdAt,
      { backend: deps.backend, reading },
    );
    await carry(reserved, leg === 0 && index === writes.length - 1);
  }
  let fileAfter: string | null = null;
  if (correction !== undefined) {
    const opened = await open(tx, reading, correction, granted.rectify ?? granted.refund!);
    if (leg > 0 && manual === null)
      await giveCorrectionCash(
        tx,
        deps,
        cfg,
        opened.correction.id,
        {
          ...drawer,
          requireDrawer: canChoose,
          submissionId: ask.ids.leg,
          amount: centsToDecimal(leg),
          ...(cashInstead
            ? ask.request.way === "cash"
              ? { cashInstead: true }
              : { tenderId: ask.request.way }
            : {}),
          ...(ask.request.way === OUTSIDE_WAITRON
            ? { outside: true, outsideNote: ask.outsideNote }
            : {}),
        },
        {
          personId: who.personId,
          authz: { sessionId: who.sessionId, override: who.override },
          authorization: granted.refund!,
        },
      );
    if (leg === 0) fileAfter = opened.correction.id;
    if (leg > 0 && manual !== null) {
      const { refund: reserved } = await reserveTenderRefund(
        tx,
        cfg,
        legSaleId,
        legRequest(opened.correction.id),
        { requestedBy: who.personId, authorizedBy: granted.refund!.authorizedBy },
        createdAt,
        { backend: deps.backend, reading },
      );
      await carry(reserved, false);
      fileAfter = opened.correction.id;
    }
  }
  return {
    outcome: await readGiveBackOutcomeOf(tx, deps, cfg, saleId, ask, false),
    fileAfter,
  };
}
