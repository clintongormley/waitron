const line = "{purpose}: {kind} {number} · {amount} · {place} · {date}";

const en = {
  "payment.drawers_load_failed": "The drawers could not be loaded.",
  "payment.cancel_heading": "Cancel {name}'s booking?",
  "payment.paid_advance": "{name} made a {amount} advance payment.",
  "payment.paid_advance_left": "{name} made a {paid} advance payment; {left} of it is left.",
  "payment.keep": "Keep {amount}",
  "payment.refund_choice": "Refund {amount}…",
  "payment.cancel_drawer": "Cancel and refund {amount}",
  "payment.cancel_outside": "Cancel and record refund",
  "payment.refund_to": "Refund {left} to {name}.",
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
  "payment.state_on_table_bill": "Used on {table}'s bill",
  "payment.state_on_bill": "Used on a bill",
  "payment.state_refunded_cash": "{used} · {amount} refunded in cash",
  "payment.state_refunded_card": "{used} · {amount} refunded to the card",
  "payment.state_refunded_outside": "{used} · {amount} refunded outside Waitron",
};

export type BookingPaymentWords = typeof en;

const es: BookingPaymentWords = {
  "payment.drawers_load_failed": "No se pudieron cargar los cajones.",
  "payment.cancel_heading": "¿Cancelar la reserva de {name}?",
  "payment.paid_advance": "{name} hizo un pago a cuenta de {amount}.",
  "payment.paid_advance_left": "{name} hizo un pago a cuenta de {paid}; quedan {left}.",
  "payment.keep": "Quedarse con {amount}",
  "payment.refund_choice": "Devolver {amount}…",
  "payment.cancel_drawer": "Cancelar y devolver {amount}",
  "payment.cancel_outside": "Cancelar y registrar devolución",
  "payment.refund_to": "Devolver {left} a {name}.",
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
  "payment.state_on_table_bill": "Se usó en la cuenta de {table}",
  "payment.state_on_bill": "Se usó en una cuenta",
  "payment.state_refunded_cash": "{used} · {amount} devueltos en efectivo",
  "payment.state_refunded_card": "{used} · {amount} devueltos a la tarjeta",
  "payment.state_refunded_outside": "{used} · {amount} devueltos fuera de Waitron",
};

const ca: BookingPaymentWords = {
  "payment.drawers_load_failed": "No s’han pogut carregar els calaixos.",
  "payment.cancel_heading": "Cancel·lar la reserva de {name}?",
  "payment.paid_advance": "{name} va fer un pagament a compte de {amount}.",
  "payment.paid_advance_left": "{name} va fer un pagament a compte de {paid}; queden {left}.",
  "payment.keep": "Quedar-se {amount}",
  "payment.refund_choice": "Retornar {amount}…",
  "payment.cancel_drawer": "Cancel·lar i retornar {amount}",
  "payment.cancel_outside": "Cancel·lar i registrar devolució",
  "payment.refund_to": "Retornar {left} a {name}.",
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
  "payment.state_on_table_bill": "Es va fer servir al compte de {table}",
  "payment.state_on_bill": "Es va fer servir en un compte",
  "payment.state_refunded_cash": "{used} · {amount} retornats en efectiu",
  "payment.state_refunded_card": "{used} · {amount} retornats a la targeta",
  "payment.state_refunded_outside": "{used} · {amount} retornats fora de Waitron",
};

const gl: BookingPaymentWords = {
  "payment.drawers_load_failed": "Non se puideron cargar os caixóns.",
  "payment.cancel_heading": "Cancelar a reserva de {name}?",
  "payment.paid_advance": "{name} fixo un pagamento a conta de {amount}.",
  "payment.paid_advance_left": "{name} fixo un pagamento a conta de {paid}; quedan {left}.",
  "payment.keep": "Quedar con {amount}",
  "payment.refund_choice": "Devolver {amount}…",
  "payment.cancel_drawer": "Cancelar e devolver {amount}",
  "payment.cancel_outside": "Cancelar e rexistrar devolución",
  "payment.refund_to": "Devolver {left} a {name}.",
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
  "payment.state_on_table_bill": "Usouse na conta de {table}",
  "payment.state_on_bill": "Usouse nunha conta",
  "payment.state_refunded_cash": "{used} · {amount} devoltos en efectivo",
  "payment.state_refunded_card": "{used} · {amount} devoltos á tarxeta",
  "payment.state_refunded_outside": "{used} · {amount} devoltos fóra de Waitron",
};

const eu: BookingPaymentWords = {
  "payment.drawers_load_failed": "Ezin izan dira tiraderak kargatu.",
  "payment.cancel_heading": "Bertan behera utzi bezero honen erreserba ({name})?",
  "payment.paid_advance": "{name} bezeroak {amount} ordaindu ditu aldez aurretik.",
  "payment.paid_advance_left":
    "{name} bezeroak {paid} ordaindu ditu aldez aurretik. {left} geratzen dira.",
  "payment.keep": "Mantendu {amount}",
  "payment.refund_choice": "Itzuli {amount}…",
  "payment.cancel_drawer": "Bertan behera utzi eta itzuli {amount}",
  "payment.cancel_outside": "Bertan behera utzi eta erregistratu itzulketa",
  "payment.refund_to": "Itzuli {left} bezero honi: {name}.",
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
  "payment.state_on_table_bill": "Mahai honen kontuan erabilita: {table}",
  "payment.state_on_bill": "Kontu batean erabilita",
  "payment.state_refunded_cash": "{used} · {amount} eskudirutan itzulita",
  "payment.state_refunded_card": "{used} · {amount} txartelera itzulita",
  "payment.state_refunded_outside": "{used} · {amount} Waitronetik kanpo itzulita",
};

/** Valencian has no forms of its own for these words, so it shares Catalan's. */
export const bookingPaymentWords = { en, es, ca, gl, eu };

export function bookingWords(locale: string): BookingPaymentWords {
  const language = locale.toLowerCase().split("-")[0]!;
  return Object.hasOwn(bookingPaymentWords, language)
    ? bookingPaymentWords[language as keyof typeof bookingPaymentWords]
    : bookingPaymentWords.en;
}
