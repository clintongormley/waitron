import type {
  BillState,
  DateWindow,
  TenderMethod,
  TransactionType,
} from "@waitron/orders-sales/find-bill-types.js";
import type { CustomerBooking } from "@waitron/module";
import type { StaffUnit } from "./staff-unit-names.js";

export type {
  BillsQuery,
  BillState,
  DateWindow,
  FindBillDates,
  FindBillQuery,
  FindBillSort,
  TenderMethod,
  TransactionsQuery,
  TransactionType,
} from "@waitron/orders-sales/find-bill-types.js";

export type FindBillPage<Row> = {
  rows: Row[];
  total: number;
  page: number;
  pageSize: 50;
};
export type FindBillOptions = {
  timeZone: string;
  transactionStaff: { id: string; name: string }[];
};

export interface BillRow {
  copiedCollection?: {
    name: string;
    wantedAt: string;
    payBy: string | null;
    revision: number;
    items: ({
      name: string;
      quantity: string;
      note: null;
      extras: ({ name: string; quantity: string } & Partial<StaffUnit>)[];
    } & Partial<StaffUnit>)[];
  };
  workingOrderId: string;
  openedAt: string;
  orderNumber: number;
  label: string | null;
  partyId: string | null;
  partyName: string | null;
  tables: string[];
  zoneId: string | null;
  zoneName: string | null;
  staff: { id: string; name: string | null }[];
  itemCount: number;
  total: string;
  paid: string;
  stillOwed: string;
  countedPending?: true;
  state: BillState;
  earlierDay: boolean;
  /** Reopened at the Counter or after its table finished. */
  offTable?: {
    /** When it was last paid; null when it closed but was never settled. */
    paidAt: string | null;
    /** In the lists: nothing is owed or overpaid, and closing it files a correction. */
    correctionDue?: true;
  };
  /** The sale the bill issued; absent while it has none. */
  saleId?: string;
  /** That sale was made a full invoice, or reissued by Change customer. */
  reissued?: true;
  invoiceNumber: string | null;
  departedAt: string | null;
  orderStatus: "open" | "placed" | "settled" | "abandoned";
  collectionStatus: "waiting_for_payment" | "left_without_paying" | null;
  invoiceType: "F1" | "F2";
  /** A full invoice's customer; null for a receipt. */
  recipient: {
    taxId: string;
    legalName: string;
    identifierType?: string;
    identifierCountryCode?: string;
  } | null;
}

export interface KeptTipShare {
  paymentId: string;
  amount: string;
  remaining: string;
  refundable: string;
  pending: string;
  keptAt: string;
  keptBy: string;
  refunds: {
    amount: string;
    method: "cash" | "card" | "outside_waitron";
    by?: string;
    at: string;
  }[];
}

export interface TransactionRow {
  /** Overpaid rows: the bill is closed, and staff have not reopened it since the day close closed
   * it. */
  closedAtDayClose?: true;
  /** Overpaid rows: the day close issued the receipt, whether the bill is open or closed. */
  issuedAtDayClose?: true;
  businessDay?: string;
  billNumber?: number | null;
  keptTips?: KeptTipShare[];
  transactionId: string;
  refundId: string | null;
  saleId: string | null;
  workingOrderId: string | null;
  orderNumber: number | null;
  zoneName: string | null;
  scopeOrderIds: string[];
  issuedAt: string;
  invoiceNumber: string | null;
  type: TransactionType | "tip" | "overpaid";
  /** A receipt or full invoice whose corrections leave nothing of its meal: it stands at zero and no
   * advance still pays for part of it. */
  cancelled?: true;
  tableName: string | null;
  /** The bill's tables alone, where `tableName` may hold a guest's name; absent at no table, and on
   * a kept tip or an overpaid bill. */
  tables?: string;
  /** The party's name, or the one typed on the bill, or the online guest's, or that of the booking a
   * payment not yet on a bill is for; absent when there is
   * none, and on a kept tip or an overpaid bill. */
  guestName?: string;
  customerName: string | null;
  methods: { method: TenderMethod | "outside_waitron"; last4: string | null }[];
  staff: { id: string; name: string | null } | null;
  amount: string;
  /** How the search's amount matched: the row's own amount, or one payment of a sale. */
  amountMatch: "amount" | "payment" | null;
}
export type TransactionsPage = FindBillPage<TransactionRow> & {
  dates: DateWindow;
  /** More rows match than `total` counts: only the newest were kept. */
  more?: true;
  /** The bookings still to come among those the words find, the soonest first. Absent when they were
   * not asked for: a later page, no words, or a kind, a member of staff or a past date chosen; and
   * while the list of customers cannot answer or no module takes bookings. */
  upcoming?: UpcomingBooking[];
};

export type UpcomingBooking = Pick<
  CustomerBooking,
  "id" | "bookingDate" | "bookingTime" | "partySize" | "contactName" | "tables"
>;

/** Where an invoice's sale was, as Find a bill's list of sales names it. */
export type SalePlace = Pick<
  TransactionRow,
  "tableName" | "orderNumber" | "zoneName" | "customerName"
>;
