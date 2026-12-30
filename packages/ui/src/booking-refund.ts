export interface BookingBalance {
  saleId: string;
  invoiceNumber: string;
  waiting: boolean;
  left: string | null;
}

/** Each waiting payment the confirmation names, as the server checks it. */
export function namedPayments(booking: { payments: readonly BookingBalance[] }) {
  return booking.payments.flatMap(({ saleId, waiting, left, invoiceNumber }) =>
    waiting ? [{ saleId, amount: left!, invoiceNumber }] : [],
  );
}
