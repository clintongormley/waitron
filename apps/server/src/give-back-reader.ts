import { withTransaction, type Transaction } from "@waitron/db";
import type { TrustedReading } from "@waitron/fiscal";
import type { Authorization } from "@waitron/identity";
import type { RefundRefusalReason } from "@waitron/payments";
import { codeOf } from "@waitron/server-kit";
import { AppError, type SaleId } from "@waitron/shared";
import { checkCollectionCancellation, stopCollection } from "./collection-cancel.js";
import { cents, type GiveBackPart } from "./give-back-plan.js";
import {
  openCorrectionPart,
  pressIds,
  pressRunning,
  readerPresses,
  readGiveBackOutcomeOf,
  readStoredGiveBack,
  refuseUnseenRefunds,
  type GiveBackOutcome,
  type GiveBackWrite,
  type StoredGiveBack,
} from "./give-back-press.js";
import { reasonOf, type WaitReason } from "./give-back-read.js";
import { closeInvoiceCorrection } from "./invoice-corrections.js";
import { openCorrectionOf } from "./invoice-correction-legs.js";
import { carryNewTenderRefund, refuseUntilRefundable } from "./tender-refund-completion.js";
import { reserveTenderRefund } from "./tender-refund-reservation.js";
import type { TenderRefundRequest } from "./tender-refund-types.js";
import { refuseUnlessProviderRefunds, type TenderRefundDeps } from "./tender-refunds.js";
import { claimTenderRefund, resolveClaimedTenderRefund } from "./tender-refund-sends.js";
import { holdCorrectionFiling } from "./correction-filing-hold.js";
import { fileCorrectionAutomatically } from "./invoice-correction-alerts.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import { requireEconomicWrite } from "./trading-admission.js";

/** One reader part's refund: what it asks for, and who asks and authorizes it. */
type ReaderRefund = {
  /** The sale whose payment it refunds, when not the invoice's own. */
  saleId?: string;
  request: TenderRefundRequest;
  actor: Parameters<typeof reserveTenderRefund>[4];
};

export type PartAuthority = {
  refund?: Authorization;
  rectify?: Authorization;
};

interface SettledPart {
  id: string;
  state: string;
  correctionId?: string;
  refusalReason?: RefundRefusalReason;
}

interface ReaderSequence {
  /** Who gives back; a correction whose leg fails is discarded under their name. */
  personId: string;
  authorize: (
    tx: Transaction,
    part: GiveBackPart,
    reading: TrustedReading,
  ) => Promise<PartAuthority>;
  /** In order; a correction's `refund` takes the correction's id, and is null when its leg holds
   * nothing on this card. */
  parts: {
    part: GiveBackPart;
    refund: ((correctionId: string, fresh: PartAuthority) => ReaderRefund) | null;
  }[];
  open: (
    tx: Transaction,
    reading: TrustedReading,
    part: GiveBackPart,
    authorization: Authorization,
  ) => ReturnType<typeof openCorrectionPart>;
  /** Refuses the press when it is not the one that wrote `stored` under its ids. */
  checkResend: (tx: Transaction, reading: TrustedReading, stored: StoredGiveBack) => Promise<void>;
}

/**
 * Gives the press `ask` back on a card reader (5.3), each part in its own transaction followed by
 * the card company's answer. Splitting the press across transactions is a deliberate decision
 * (CLAUDE.md §3): the card company is asked between parts, and no transaction stays open across its
 * answer. A correction opens in the same transaction as its leg's reservation and is discarded
 * when the card company declines that leg; it stays open, shown under way, when the discard is
 * refused, or when the leg is left pending and later marked failed, unless `recordOutcomeIn`
 * discards it then. A
 * part left pending stops the press, the answer's `rest` naming what was not sent. A part refused
 * after an earlier one moved money answers `refusal` and undoes nothing: that money is already back
 * on the card.
 * A part another send of the same ids already wrote is never carried again.
 */
export async function giveBackOnReader(
  deps: TenderRefundDeps,
  cfg: DeviceRequestConfig,
  saleId: SaleId,
  ask: GiveBackWrite,
  sequence: ReaderSequence,
): Promise<GiveBackOutcome> {
  const running = readerPresses(deps.db);
  if (pressRunning(deps.db, ask))
    return withTransaction(deps.db, (tx) =>
      readGiveBackOutcomeOf(tx, deps, cfg, saleId, ask, true, null, true),
    );
  for (const id of pressIds(ask)) running.add(id);
  const holds: (() => void)[] = [];
  try {
    return await runReaderParts(deps, cfg, saleId, ask, sequence, holds);
  } finally {
    for (const id of pressIds(ask)) running.delete(id);
    for (const release of holds) release();
  }
}

async function fileAfterPayment(
  deps: TenderRefundDeps,
  cfg: DeviceRequestConfig,
  correctionId: string,
  refundId?: string,
) {
  await fileCorrectionAutomatically(deps, correctionId, cfg.origin).catch((error: unknown) => {
    deps.log?.("error", "invoice_correction.automatic_filing_failed", {
      correctionId,
      ...(refundId === undefined ? undefined : { refundId }),
      errorCode: codeOf(error),
    });
  });
}

async function runReaderParts(
  deps: TenderRefundDeps,
  cfg: DeviceRequestConfig,
  saleId: SaleId,
  ask: GiveBackWrite,
  sequence: ReaderSequence,
  holds: (() => void)[],
): Promise<GiveBackOutcome> {
  let refusal: WaitReason | null = null;
  let refusalReason: RefundRefusalReason | undefined;
  let replayed = false;
  for (const [index, step] of sequence.parts.entries()) {
    let settled: SettledPart | "repeated" | null;
    try {
      settled = await readerPart(deps, cfg, saleId, ask, sequence, step, holds);
    } catch (error) {
      if (index === 0 || !(error instanceof AppError)) throw error;
      refusal = reasonOf(error);
      break;
    }
    if (settled === "repeated") {
      replayed = index === 0;
      break;
    }
    if (settled === null) break;
    refusalReason = settled.refusalReason;
    if (settled.correctionId !== undefined && settled.state === "completed")
      await fileAfterPayment(deps, cfg, settled.correctionId, settled.id);
    if (settled.correctionId !== undefined && settled.state === "failed") {
      const correctionId = settled.correctionId;
      // Refused (a stepdown, say), the correction stays open and the answer shows it under way.
      await withTransaction(deps.db, async (tx) => {
        // Already discarded with the decline where it held a bill's payment (`recordOutcomeIn`).
        if ((await openCorrectionOf(tx, saleId)) !== correctionId) return;
        await requireEconomicWrite(tx, cfg, deps.admission);
        await closeInvoiceCorrection(tx, deps, cfg, correctionId, {
          personId: sequence.personId,
        });
      }).catch((error: unknown) => {
        if (!(error instanceof AppError)) throw error;
        deps.log?.("error", "give_back.discard_failed", {
          correctionId,
          refundId: settled.id,
          errorCode: error.code,
        });
      });
    }
    if (index === 0 && settled.state === "failed" && ask.request.cancelCollectionId === undefined)
      await withTransaction(deps.db, (tx) =>
        refuseUnseenRefunds(tx, saleId, [...ask.refundsSeen, settled.id]),
      );
    if (settled.state !== "completed") break;
  }
  const outcome = await withTransaction(deps.db, (tx) =>
    readGiveBackOutcomeOf(tx, deps, cfg, saleId, ask, replayed, refusal),
  );
  return refusalReason === undefined ? outcome : { ...outcome, refusalReason };
}

/** Writes one reader part in its own transaction, then waits for the card company's answer as
 * Refund a payment does. "repeated" when another send of these ids wrote the part; null when the
 * correction it opened has no leg on this card, so nothing was sent. A correction's leg holds that
 * correction from the background pass (`holdCorrectionFiling`), its release added to `holds`. */
async function readerPart(
  deps: TenderRefundDeps,
  cfg: DeviceRequestConfig,
  saleId: SaleId,
  ask: GiveBackWrite,
  sequence: ReaderSequence,
  step: ReaderSequence["parts"][number],
  holds: (() => void)[],
): Promise<SettledPart | "repeated" | null> {
  let release: (() => void) | undefined;
  try {
    const reserved = await withTransaction(deps.db, async (tx) => {
      await requireEconomicWrite(tx, cfg, deps.admission);
      const reading = deps.clock.now();
      const stored = await readStoredGiveBack(tx, saleId, ask.ids);
      // A repeated press must see its stored outcome before any new refusal.
      if (stored !== undefined && step === sequence.parts[0]) {
        await sequence.checkResend(tx, reading, stored);
        return "repeated";
      }
      await refuseUntilRefundable(tx, deps.backend, cfg.nodeId, reading);
      const fresh = await sequence.authorize(tx, step.part, reading);
      const orderId = ask.request.cancelCollectionId;
      if (orderId !== undefined)
        await checkCollectionCancellation(
          tx,
          saleId,
          orderId,
          ask.request,
          cents(ask.request.amount),
          cents(ask.request.extra),
        );
      let correctionId: string | undefined;
      if (step.part.kind === "correction") {
        const opened = await sequence.open(tx, reading, step.part, fresh.rectify ?? fresh.refund!);
        if (opened.replayed) return "repeated";
        correctionId = opened.correction.id;
      }
      const own = [...(stored?.refund ?? []), ...(stored?.extra ?? [])].map((row) => row.id);
      deps.recheckCard?.(tx, own);
      await refuseUnseenRefunds(tx, saleId, [...ask.refundsSeen, ...own]);
      if (step.refund === null) return { fileOnly: correctionId! };
      const { request, actor, saleId: paymentSaleId } = step.refund(correctionId ?? "", fresh);
      const begun = await reserveTenderRefund(
        tx,
        cfg,
        paymentSaleId ?? saleId,
        request,
        actor,
        reading.instant.toISOString(),
        { backend: deps.backend, reading, collectionCancellation: orderId !== undefined },
      );
      if (begun.replayed) return "repeated";
      if (orderId !== undefined) {
        await stopCollection(tx, cfg, orderId, sequence.personId, reading.instant);
      }
      if (correctionId !== undefined) holds.push(holdCorrectionFiling(deps.db, correctionId));
      const carried = await carryNewTenderRefund(tx, deps, cfg.nodeId, reading, begun.refund, {
        beforeCompletion: (refund) => refuseUnlessProviderRefunds(tx, deps, refund),
      });
      release = claimTenderRefund(deps.db, carried.id);
      return { id: carried.id, correctionId };
    });
    if (reserved === "repeated") return reserved;
    if (reserved.fileOnly !== undefined) {
      await fileAfterPayment(deps, cfg, reserved.fileOnly);
      return null;
    }
    const held = release!;
    release = undefined;
    const settled = await resolveClaimedTenderRefund(deps, reserved.id, "retry", held);
    return {
      id: settled.id,
      state: settled.state,
      ...(reserved.correctionId === undefined ? {} : { correctionId: reserved.correctionId }),
      ...(settled.refusalReason === undefined ? {} : { refusalReason: settled.refusalReason }),
    };
  } catch (error) {
    release?.();
    throw error;
  }
}
