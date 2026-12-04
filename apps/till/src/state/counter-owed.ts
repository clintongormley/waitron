import { compareDecimal, decimal, type Decimal } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type { BillBalance } from "../api/payments-api.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "./draft-sync.js";

export type OwedReader = (orderId: string) => Promise<BillBalance>;

/** A read with no answer within a request's time limit counts as failed. */
export function owedReader(api: Pick<TillApi, "getBillBalance">): OwedReader {
  return async (orderId) => {
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      return await api.getBillBalance(orderId, { signal: limit.signal });
    } finally {
      limit.done();
    }
  };
}

/** Null when the balance leaves nothing to collect on a placed bill. */
export function owedOf(balance: BillBalance): Decimal | null {
  const outstanding = decimal(balance.outstanding);
  return balance.status === "placed" && compareDecimal(outstanding, decimal("0")) > 0
    ? outstanding
    : null;
}
