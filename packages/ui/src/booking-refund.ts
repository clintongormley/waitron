import { compareDecimal, decimal, formatMoney, sumDecimals } from "@waitron/shared";
import { bookingWords } from "./i18n/booking-payment-strings.js";
import { cashFrom, readRefundDrawer } from "./bill-money/cash-from.js";
import { outsideNote } from "./bill-money/outside-note.js";
import { refundMethodName, wayLines } from "./bill-money/way-lines.js";
import { billMoneyWords, fill } from "./i18n/bill-money-strings.js";
export interface BookingBalance {
  saleId: string;
  invoiceNumber: string;
  waiting: boolean;
  left: string | null;
  pendingRefund?: { amount: string };
}

export function needsSettlement({ payments }: { payments: readonly BookingBalance[] }) {
  return payments.some((p) => p.waiting && p.pendingRefund?.amount !== p.left);
}

/** Each waiting payment the confirmation names, as the server checks it. */
export function namedPayments(booking: { payments: readonly BookingBalance[] }) {
  return booking.payments.flatMap(({ saleId, waiting, left, invoiceNumber }) =>
    waiting ? [{ saleId, amount: left!, invoiceNumber }] : [],
  );
}

type Drawers = readonly { id: string; name: string }[];
export interface BookingRefundDraft {
  card?: { last4: string | null } | undefined;
  method: "" | "card" | "cash" | "outside_waitron";
  drawer: string;
  note: string;
  attempted: boolean;
  unavailable: boolean;
}
export function bookingRefundDefaults(
  payments: readonly { place: "card" | "outside_waitron" | { id: string } }[],
  drawers: Drawers,
) {
  let method: BookingRefundDraft["method"];
  let drawer = "";
  const cash = new Set(
    payments.flatMap(({ place }) => (typeof place === "object" ? [place.id] : [])),
  );
  const outside = payments.some(({ place }) => place === "outside_waitron");
  const card = payments.some(({ place }) => place === "card");
  if (!drawers.length) method = "outside_waitron";
  else if (card || (outside && cash.size)) method = "";
  else method = cash.size ? "cash" : "outside_waitron";
  if (cash.size === 1) drawer = drawers.find(({ id }) => cash.has(id))?.id ?? "";
  else if (!cash.size)
    drawer = drawers.length === 1 ? drawers[0]!.id : (readRefundDrawer(drawers) ?? "");
  return { method, drawer };
}
export function bookingRefundMethods(
  locale: string,
  drawers: Drawers,
  draft: BookingRefundDraft,
  busy: boolean,
  change: (patch: Partial<BookingRefundDraft>) => void,
  keydown?: (event: KeyboardEvent) => void,
  till?: { assigned: boolean; noDrawer: string },
) {
  const words = billMoneyWords(locale);
  const outside = {
    id: "outside_waitron",
    name: words["tender.outside_waitron"],
    choose: () => {
      change({ method: "outside_waitron" });
    },
    field:
      draft.method === "outside_waitron"
        ? outsideNote({
            name: "note",
            autocomplete: "",
            locale,
            busy,
            value: draft.note,
            keydown,
            change: (note) => change({ note }),
          })
        : undefined,
  };
  const cash = {
    id: "cash",
    reason: drawers.length ? undefined : till?.noDrawer,
    name: words["tender.cash"],
    choose: () => {
      change({ method: "cash" });
    },
    field:
      draft.method === "cash" && !till?.assigned
        ? cashFrom({
            locale,
            drawers,
            value: draft.drawer,
            drawerLabel: words["give_back.cash_from"],
            busy,
            attempted: draft.attempted,
            unavailable: draft.unavailable,
            choose: (id) => {
              change({ drawer: id, unavailable: false });
            },
          })
        : undefined,
  };
  const rows = [
    ...(drawers.length || till ? [cash] : []),
    ...(draft.card
      ? [
          {
            id: "card",
            name: refundMethodName(locale, "card", draft.card.last4),
            choose: () => change({ method: "card" }),
          },
        ]
      : []),
    outside,
  ];
  return wayLines(rows, draft.method, locale, {
    busy,
    invalid: draft.attempted && !draft.method,
  });
}

export function bookingAdvance(
  payments: readonly { left: string | null; total: string }[],
  name: string,
  locale: string,
) {
  const words = bookingWords(locale);
  const left = sumDecimals(payments.map((p) => decimal(p.left!)));
  const paid = sumDecimals(payments.map((p) => decimal(p.total)));
  const amount = formatMoney(left, locale);
  const paidLine =
    compareDecimal(left, paid) < 0
      ? fill(words["payment.paid_advance_left"], {
          name,
          paid: formatMoney(paid, locale),
          left: amount,
        })
      : fill(words["payment.paid_advance"], { name, amount });
  return { amount, paidLine, balance: left };
}
