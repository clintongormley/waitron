import type { PendingDiscountView } from "@waitron/shared";
import type { CurrentOrderRow } from "./kitchen-api.js";
import type { BillEditExpected } from "./order-types.js";
import type { BillParty } from "./payments-api.js";

interface TakenOffBase {
  /** Names the entry in the put-back path, and stays the same across reads. */
  recordId: string;
  /** What came off the bill, never negative; "0.00" for a dish that was free. */
  amount: string;
  /** As written down when it came off, already in one language; null when none was asked for. */
  reasonName: string | null;
  canPutBack: boolean;
}

export interface TakenOffDish
  extends TakenOffBase, Pick<CurrentOrderRow, "unitName" | "hardwareUnit"> {
  kind: "dish";
  /** The dish lines it stands for, still among the bill's lines at no charge. */
  lineIds: string[];
  /** The first of those lines' place on the bill. */
  lineNo: number;
  name: string;
  quantity: string;
  unitPrecision: number | null;
  /** What came off with it, without its prices. */
  extras: Omit<
    CurrentOrderRow["extras"][number],
    "netAmount" | "unitPriceGross" | "priceQuantity"
  >[];
}

export interface TakenOffDiscount extends TakenOffBase {
  kind: "discount";
  /** As the bill held it; its `id` no longer names anything. */
  discount: PendingDiscountView;
}

/** What came off a reopened bill since it was reopened, and is not back on it. */
export type TakenOff = TakenOffDish | TakenOffDiscount;

export interface PutBackCommand {
  submissionId: string;
  expectedRevision: number;
  expectedEdit: BillEditExpected | null;
  /** Only a discount's put-back is ever refused for the want of one. */
  approver?: { personId: string; pin: string };
}

export interface PutBackAnswer {
  revision: number;
  party: BillParty;
}
