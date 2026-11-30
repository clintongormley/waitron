import { defaultGuestCount } from "@waitron/shared";
import type { TableParty } from "../api/floor-api.js";

/**
 * The count Split equally starts from: the party's count while it holds one bill and the count is
 * from 1 to 999, otherwise none.
 */
export function defaultReceiptGuestCount(party: TableParty | null | undefined): number | null {
  return party == null ? null : defaultGuestCount(party);
}
