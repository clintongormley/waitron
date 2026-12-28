export type FindBillDates =
  | { preset: "today" | "yesterday" | "business-day" | "last-7-days" | "this-month" }
  | { preset: "custom"; from: string; to: string }
  | { preset: "any" }
  /** Every date when the list of customers answers the words typed, otherwise today. */
  | { preset: "unchosen" };
export type FindBillSort = { key: string; direction: "ascending" | "descending" };
export type FindBillQuery = { q: string; page: number; staffId?: string };
export type BillState = "unpaid" | "held" | "part-paid" | "paid-not-handed-over";
export type TransactionType =
  | "sale"
  | "full-invoice"
  | "correction"
  | "full-correction"
  | "cancellation"
  | "full-cancellation"
  | "replacement"
  | "full-replacement"
  | "receipt-credit"
  | "refund";
export type TenderMethod = "cash" | "card" | "voucher" | "deferred" | "other";
/** `owed` and `counter` together ask for the bills either one names. */
export type BillsQuery = FindBillQuery & {
  sort: FindBillSort;
  owed?: true;
  counter?: true;
};
/**
 * `corrective` asks for every `correction`, `full-correction`, `cancellation`, `full-cancellation`,
 * `replacement`, `full-replacement` and `receipt-credit`.
 */
export type TransactionKind = TransactionType | "corrective" | "overpaid";
export type TransactionsQuery = FindBillQuery & {
  zoneId?: string;
  departmentId?: string;
  dates: FindBillDates;
  type?:
    TransactionKind | "paid" | "cancelled" | "deferred" | "open" | "all" | "bills" | "payments";
  status?:
    | "parked"
    | "reopened"
    | "to-pay"
    | "preparing"
    | "ready"
    | "received"
    | "pending"
    | "failed"
    | "declined"
    | "outside";
};
export type DateWindow = { startAt: string; endAt: string; from: string; to: string } | null;
