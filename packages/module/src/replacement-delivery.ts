import type { Transaction } from "@waitron/db";

/** The host's delivery of a full invoice's replacement that Put this right files. */
export interface ReplacementDelivery {
  /** Runs inside the remedy's transaction, after the replacement and its case event are written:
   * a throw undoes the whole put-right, so the host contains its own failures. */
  sendReplacement?(tx: Transaction, input: { saleId: string; personId: string }): Promise<void>;
  /** How the replacement was sent, read from the host's own record of it. */
  replacementSent?(tx: Transaction, saleId: string): Promise<"email" | null>;
}
