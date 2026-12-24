import { withTransaction, type Transaction } from "@waitron/db";
import type { TrustedReading } from "@waitron/fiscal";
import { readPersonAuthority, type Authorization, type PersonAuthority } from "@waitron/identity";
import type { RefundRefusalReason } from "@waitron/payments";
import { codeOf } from "@waitron/server-kit";
import { AppError, type SaleId } from "@waitron/shared";
import { sql } from "drizzle-orm";
import { checkCollectionCancellation } from "./collection-cancel.js";
import { stopDepartureKitchen } from "./unpaid-departure.js";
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

/** The rights one reader part was granted in its own transaction, and the person's roles then. */
export type PartAuthority = {
  refund?: Authorization;
  rectify?: Authorization;
  authority: PersonAuthority;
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
  ) => Promise<{ refund?: Authorization; rectify?: Authorization }>;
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
      readGiveBackOutcomeOf(tx, deps, cfg, saleId, ask, null, true),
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
  for (const [index, step] of sequence.parts.entries()) {
    let settled: SettledPart | null;
    try {
      settled = await readerPart(deps, cfg, saleId, ask, sequence, step, holds);
    } catch (error) {
      if (index === 0 || !(error instanceof AppError)) throw error;
      refusal = reasonOf(error);
      break;
    }
    if (settled === null) break;
    refusalReason = settled.refusalReason;
    if (settled.correctionId !== undefined && settled.state === "completed")
      await fileCorrectionAutomatically(deps, settled.correctionId, cfg.origin).catch(
        (error: unknown) => {
          deps.log?.("error", "invoice_correction.automatic_filing_failed", {
            correctionId: settled.correctionId,
            refundId: settled.id,
            errorCode: codeOf(error),
          });
        },
      );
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
    if (settled.state !== "completed") break;
  }
  const outcome = await withTransaction(deps.db, (tx) =>
    readGiveBackOutcomeOf(tx, deps, cfg, saleId, ask, refusal),
  );
  return refusalReason === undefined ? outcome : { ...outcome, refusalReason };
}

/** Writes one reader part in its own transaction, then waits for the card company's answer as
 * Refund a payment does; null when nothing was sent: another send of these ids wrote the part, or
 * the correction's leg holds nothing on this card. A correction's leg holds that correction from
 * the background pass (`holdCorrectionFiling`), its release added to `holds`. */
async function readerPart(
  deps: TenderRefundDeps,
  cfg: DeviceRequestConfig,
  saleId: SaleId,
  ask: GiveBackWrite,
  sequence: ReaderSequence,
  step: ReaderSequence["parts"][number],
  holds: (() => void)[],
): Promise<SettledPart | null> {
  let release: (() => void) | undefined;
  try {
    const reserved = await withTransaction(deps.db, async (tx) => {
      await requireEconomicWrite(tx, cfg, deps.admission);
      const reading = deps.clock.now();
      const stored = await readStoredGiveBack(tx, saleId, ask.ids);
      // Rows before the first part are another send's of this press. Looked up before every refusal
      // the till reads as proof that nothing is stored under these ids (`provesNothing`).
      if (stored !== undefined && step === sequence.parts[0]) {
        await sequence.checkResend(tx, reading, stored);
        return null;
      }
      await refuseUntilRefundable(tx, deps.backend, cfg.nodeId, reading);
      const fresh: PartAuthority = {
        ...(await sequence.authorize(tx, step.part, reading)),
        authority: await readPersonAuthority(tx, sequence.personId),
      };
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
        if (opened.replayed) return null;
        correctionId = opened.correction.id;
      }
      const own = [...(stored?.refund ?? []), ...(stored?.extra ?? [])].map((row) => row.id);
      await refuseUnseenRefunds(tx, saleId, [...ask.refundsSeen, ...own]);
      if (step.refund === null) return null;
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
      if (begun.replayed) return null;
      if (orderId !== undefined) {
        await tx.run(
          sql`update collection_schedule set cancelled_at=${reading.instant.toISOString()} where order_id=${orderId}`,
        );
        await stopDepartureKitchen(tx, cfg, [orderId], sequence.personId, true);
      }
      if (correctionId !== undefined) holds.push(holdCorrectionFiling(deps.db, correctionId));
      const carried = await carryNewTenderRefund(tx, deps, cfg.nodeId, reading, begun.refund, {
        beforeCompletion: (refund) => refuseUnlessProviderRefunds(tx, deps, refund),
      });
      release = claimTenderRefund(deps.db, carried.id);
      return { id: carried.id, correctionId };
    });
    if (reserved === null) return null;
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
