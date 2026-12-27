import type { Transaction } from "@waitron/db";

/** The host's delivery of a replacement, or of a correction issued again, whether Fix's Send the
 * replacement or the box by itself filed it. */
export interface ReplacementDelivery {
  /** Runs inside the filing's transaction, after the document and its case event are written. Send
   * wraps it in a savepoint; the box's own job does not, so there a throw undoes the filing too. */
  sendReplacement(
    tx: Transaction,
    input: {
      saleId: string;
      /** The sale of the invoice or correction `saleId` replaces. */
      replacedSaleId: string;
      /** Whoever sends it; null for a correction the day close filed naming nobody. */
      personId: string | null;
    },
  ): Promise<void>;
  /** How the replacement is being or was sent, read now from the host's own record; null when that
   * record counts no email or print of it. */
  replacementSent(tx: Transaction, saleId: string): Promise<"email" | "print" | null>;
}
