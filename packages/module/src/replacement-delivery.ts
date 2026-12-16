import type { Transaction } from "@waitron/db";

/** The host's delivery of the replacement that Fix's Send the replacement files. */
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
  /** How the replacement is being or was sent, read now from the host's own record: null once its
   * email has failed or its print has given up. */
  replacementSent(tx: Transaction, saleId: string): Promise<"email" | "print" | null>;
}
