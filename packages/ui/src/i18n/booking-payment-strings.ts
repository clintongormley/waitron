const line = "{purpose}: {kind} {number} · {amount} · {place} · {date}";

const en = {
  "payment.note": "Note",
  "booking.also": "Also booked:",
  "payment.receipt": "Receipt",
  "payment.full_invoice": "Full invoice",
  "payment.line": line,
  "payment.place_outside": "outside Waitron",
  "payment.purpose_advance": "Advance payment",
  "payment.state_kept": "Kept by the restaurant",
  "payment.state_drawer": "Refunded from {printer} drawer · {date}",
  "payment.state_outside": "Refunded outside Waitron · {date}",
  "payment.paid": "Paid {time}",
  "payment.paid_yesterday": "Paid yesterday {time}",
  "payment.state_on_table_bill": "Used on {table}'s bill",
  "payment.state_on_bill": "Used on a bill",
  "payment.state_refunded_cash": "{used} · {amount} refunded in cash",
  "payment.state_refunded_outside": "{used} · {amount} refunded outside Waitron",
};

export type BookingPaymentWords = typeof en;

const es: BookingPaymentWords = {
  "payment.note": "Nota",
  "booking.also": "Otras reservas:",
  "payment.receipt": "Ticket",
  "payment.full_invoice": "Factura completa",
  "payment.line": line,
  "payment.place_outside": "fuera de Waitron",
  "payment.purpose_advance": "Pago a cuenta",
  "payment.state_kept": "Se queda en el restaurante",
  "payment.state_drawer": "Devolución desde el cajón de {printer} · {date}",
  "payment.state_outside": "Devolución fuera de Waitron · {date}",
  "payment.paid": "Pagada {time}",
  "payment.paid_yesterday": "Pagada ayer {time}",
  "payment.state_on_table_bill": "Se usó en la cuenta de {table}",
  "payment.state_on_bill": "Se usó en una cuenta",
  "payment.state_refunded_cash": "{used} · {amount} devueltos en efectivo",
  "payment.state_refunded_outside": "{used} · {amount} devueltos fuera de Waitron",
};

const ca: BookingPaymentWords = {
  "payment.note": "Nota",
  "booking.also": "Altres reserves:",
  "payment.receipt": "Tiquet",
  "payment.full_invoice": "Factura completa",
  "payment.line": line,
  "payment.place_outside": "fora de Waitron",
  "payment.purpose_advance": "Pagament a compte",
  "payment.state_kept": "Es queda al restaurant",
  "payment.state_drawer": "Devolució des del calaix de {printer} · {date}",
  "payment.state_outside": "Devolució fora de Waitron · {date}",
  "payment.paid": "Pagat {time}",
  "payment.paid_yesterday": "Pagat ahir {time}",
  "payment.state_on_table_bill": "Es va fer servir al compte de {table}",
  "payment.state_on_bill": "Es va fer servir en un compte",
  "payment.state_refunded_cash": "{used} · {amount} retornats en efectiu",
  "payment.state_refunded_outside": "{used} · {amount} retornats fora de Waitron",
};

const gl: BookingPaymentWords = {
  "payment.note": "Nota",
  "booking.also": "Outras reservas:",
  "payment.receipt": "Tícket",
  "payment.full_invoice": "Factura completa",
  "payment.line": line,
  "payment.place_outside": "fóra de Waitron",
  "payment.purpose_advance": "Pagamento a conta",
  "payment.state_kept": "Queda no restaurante",
  "payment.state_drawer": "Devolución desde o caixón de {printer} · {date}",
  "payment.state_outside": "Devolución fóra de Waitron · {date}",
  "payment.paid": "Pagada {time}",
  "payment.paid_yesterday": "Pagada onte {time}",
  "payment.state_on_table_bill": "Usouse na conta de {table}",
  "payment.state_on_bill": "Usouse nunha conta",
  "payment.state_refunded_cash": "{used} · {amount} devoltos en efectivo",
  "payment.state_refunded_outside": "{used} · {amount} devoltos fóra de Waitron",
};

const eu: BookingPaymentWords = {
  "payment.note": "Oharra",
  "booking.also": "Beste erreserbak:",
  "payment.receipt": "Tiketa",
  "payment.full_invoice": "Faktura osoa",
  "payment.line": line,
  "payment.place_outside": "Waitronetik kanpo",
  "payment.purpose_advance": "Aurrerakina",
  "payment.state_kept": "Jatetxeak mantendu du",
  "payment.state_drawer": "{printer} tiraderatik itzulita · {date}",
  "payment.state_outside": "Waitronetik kanpo itzulita · {date}",
  "payment.paid": "Ordainduta {time}",
  "payment.paid_yesterday": "Atzo ordainduta {time}",
  "payment.state_on_table_bill": "Mahai honen kontuan erabilita: {table}",
  "payment.state_on_bill": "Kontu batean erabilita",
  "payment.state_refunded_cash": "{used} · {amount} eskudirutan itzulita",
  "payment.state_refunded_outside": "{used} · {amount} Waitronetik kanpo itzulita",
};

/** Valencian has no forms of its own for these words, so it shares Catalan's. */
export const bookingPaymentWords = { en, es, ca, gl, eu };
