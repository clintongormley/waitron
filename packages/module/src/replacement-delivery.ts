import type { Transaction } from "@waitron/db";

/** The host's delivery of a full invoice's replacement that Fix's Send the replacement files. */
export interface ReplacementDelivery {
  /** Runs inside the remedy's transaction, after the replacement and its case event are written,
   * in a savepoint: a throw undoes only what it wrote. */
  sendReplacement(
    tx: Transaction,
    input: {
      saleId: string;
      /** The sale of the invoice `saleId` replaces: the caller passes the one `recordReplacement`
       * was given as `correctsSaleId`. */
      replacedSaleId: string;
      personId: string;
    },
  ): Promise<void>;
  /** How the replacement was sent, read from the host's own record of it. */
  replacementSent(tx: Transaction, saleId: string): Promise<"email" | null>;
}
