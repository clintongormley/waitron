export function billMoneyWords(locale: string) {
  switch (locale) {
    case "es":
    case "es-ES":
      return {
        "tender_refund.failed": "La devolución ha fallado. Este intento no ha devuelto dinero.",
        "bill_refund.amount": "Importe a devolver",
        "bill_refund.amount_invalid": "El importe debe ser mayor que 0 y de hasta {amount}.",
        "refund.provider_balance_unavailable":
          "El proveedor de pagos aún no puede hacer esta devolución.",
        "give_back.amount": "A devolver",
        "give_back.way_terminal": "En el datáfono aparte",
        "give_back.change_amount": "Este importe no se puede devolver de esta forma.",
        "give_back.uw_left": "Quedan {amount} por devolver.",
        "give_back.terminal_heading": "Devuélvelo en el datáfono aparte",
        "give_back.terminal_explain":
          "Esta tarjeta se cobró en un datáfono aparte, así que Waitron no puede devolverla por sí mismo. Devuelve ahora {amount} en ese datáfono y luego confírmalo aquí.",
        "give_back.terminal_done": "He devuelto {amount} en el datáfono aparte",
        "give_back.terminal_required": "Confirma que has devuelto el dinero en el datáfono aparte.",
        "give_back.terminal_record": "Registrar la devolución",
        "bill_pay.method_booking": "Pago de la reserva",
        "bill_pay.refund_failed_row": "No se completó",
        "bill_pay.refund_waiting": "Esperando al proveedor de pagos",
        "bill_pay.return_card": "Devolución de {amount} a la tarjeta",
        "bill_pay.return_cash": "Devolución de {amount} en efectivo",
        "bill_pay.return_digits": "Devolución de {amount} a la tarjeta {card}",
        "bill_pay.state_declined": "Rechazado",
        "bill_pay.state_failed": "Fallido",
        "bill_refund.card_digits": "Tarjeta acabada en {last4}",
        "find_page.history_by": "por {name}",
        "find_page.history_card": "Devuelto a la tarjeta",
        "find_page.history_cash": "Devuelto en efectivo",
        "find_page.history_digits": "Devuelto a la tarjeta {card}",
        "find_page.includes_tip": "Incluye {amount} de propina",
        "find_page.tip_card": "Propina devuelta a la tarjeta",
        "find_page.tip_cash": "Propina devuelta en efectivo",
        "find_page.tip_digits": "Propina devuelta a la tarjeta {card}",
        "find_page.tip_kept": "{amount} de propina",
        "tender.card": "Tarjeta",
        "tender.cash": "Efectivo",
        "bill_pay.balance": "Esta cuenta",
        "bill_pay.outstanding": "Queda por pagar",
        "bill_pay.overpaid": "Pagado de más",
        "bill_pay.paid": "Pagado",
        "bill_pay.reading": "Leyendo los pagos de la cuenta…",
        "bill_pay.reserved": "Pago con tarjeta en curso",
        "find_page.tip_changed": "Ha cambiado la propina que se puede devolver.",
        "bill_pay.tip": "Propina",
        "bill_pay.total": "Total",
        "give_back.discount": "Descuento",
        "give_back.how": "Cómo devolver",
        "give_back.method_limit": "hasta {amount}",
      };
    case "ca-ES-valencia":
    case "ca-ES":
      return {
        "bill_refund.amount": "Import per retornar",
        "bill_refund.amount_invalid": "L’import ha de ser superior a 0 i de fins a {amount}.",
        "refund.provider_balance_unavailable":
          "El proveïdor de la targeta encara no pot fer la devolució.",
        "tender_refund.failed":
          locale === "ca-ES-valencia"
            ? "No s’ha pogut fer la devolució. Este intent no ha retornat cap import."
            : "No s’ha pogut fer la devolució. Aquest intent no ha retornat cap import.",
        "give_back.amount": "Import per retornar",
        "give_back.way_terminal": "A l’altre datàfon",
        "give_back.change_amount": "Aquest import no es pot retornar així.",
        "give_back.uw_left": "Queden {amount} per retornar.",
        "give_back.terminal_heading": "Fes la devolució a l’altre datàfon",
        "give_back.terminal_explain":
          "El pagament amb targeta es va fer en un altre datàfon i Waitron no el pot retornar. Retorna {amount} en aquell datàfon i confirma-ho aquí.",
        "give_back.terminal_done": "He retornat {amount} a l’altre datàfon",
        "give_back.terminal_required": "Confirma que has retornat els diners a l’altre datàfon.",
        "give_back.terminal_record": "Registra la devolució",
        "bill_pay.method_booking": "Pagament de la reserva",
        "bill_pay.refund_failed_row": "No s’ha completat",
        "bill_pay.refund_waiting": "Pendent de resposta del proveïdor de la targeta",
        "bill_pay.return_card": "Devolució de {amount} a la targeta",
        "bill_pay.return_cash": "Devolució de {amount} en efectiu",
        "bill_pay.return_digits": "Devolució de {amount} a la targeta {card}",
        "bill_pay.state_declined": "Rebutjat",
        "bill_pay.state_failed": "Ha fallat",
        "bill_refund.card_digits": "Targeta acabada en {last4}",
        "find_page.history_by": "per {name}",
        "find_page.history_card": "Retornat a la targeta",
        "find_page.history_cash": "Retornat en efectiu",
        "find_page.history_digits": "Retornat a la targeta {card}",
        "find_page.includes_tip": "Inclou {amount} de propina",
        "find_page.tip_card": "Propina retornada a la targeta",
        "find_page.tip_cash": "Propina retornada en efectiu",
        "find_page.tip_digits": "Propina retornada a la targeta {card}",
        "find_page.tip_kept": "{amount} de propina",
        "tender.card": "Targeta",
        "tender.cash": "Efectiu",
        "bill_pay.balance": locale === "ca-ES-valencia" ? "Este compte" : "Aquest compte",
        "bill_pay.outstanding": "Pendent de pagar",
        "bill_pay.overpaid": "Pagat de més",
        "bill_pay.paid": "Pagat",
        "bill_pay.reading": "S’estan llegint els pagaments del compte…",
        "bill_pay.reserved": "Pagament amb targeta en curs",
        "find_page.tip_changed": "Ha canviat la propina que es pot retornar.",
        "bill_pay.tip": "Propina",
        "bill_pay.total": "Total",
        "give_back.discount": "Descompte",
        "give_back.how": "Com retornar",
        "give_back.method_limit": "fins a {amount}",
        ...(locale === "ca-ES-valencia"
          ? {
              "give_back.way_terminal": "En l’altre datàfon",
              "give_back.change_amount": "Este import no es pot retornar així.",
              "give_back.terminal_heading": "Fes la devolució en l’altre datàfon",
              "give_back.terminal_explain":
                "El pagament amb targeta es va fer en un altre datàfon i Waitron no el pot retornar. Retorna {amount} en aquell datàfon i confirma-ho ací.",
              "give_back.terminal_done": "He retornat {amount} en l’altre datàfon",
              "give_back.terminal_required":
                "Confirma que has retornat els diners en l’altre datàfon.",
            }
          : {}),
      };
    case "gl-ES":
      return {
        "give_back.terminal_done": "Devolvín {amount} no outro datáfono",
        "give_back.terminal_explain":
          "O pagamento fíxose noutro datáfono e Waitron non o pode devolver. Devolve {amount} nese datáfono e confírmao aquí.",
        "bill_refund.amount": "Importe que se devolve",
        "bill_refund.amount_invalid": "O importe debe ser maior ca 0 e de ata {amount}.",
        "refund.provider_balance_unavailable":
          "O provedor da tarxeta aínda non pode facer esta devolución.",
        "tender_refund.failed":
          "Non se puido facer a devolución. Non se devolveu ningún importe neste intento.",
        "give_back.amount": "Importe que se devolve",
        "give_back.change_amount": "Non se pode devolver este importe deste xeito.",
        "give_back.uw_left": "Quedan {amount} por devolver.",
        "give_back.way_terminal": "No outro datáfono",
        "give_back.terminal_heading": "Devolve o importe no outro datáfono",
        "give_back.terminal_record": "Rexistra a devolución",
        "give_back.terminal_required": "Confirma que devolviches o importe no outro datáfono.",
        "bill_pay.method_booking": "Pagamento da reserva",
        "bill_pay.refund_failed_row": "Non se completou",
        "bill_pay.refund_waiting": "Á espera do provedor de tarxetas",
        "bill_pay.return_card": "Devolución de {amount} á tarxeta",
        "bill_pay.return_cash": "Devolución de {amount} en efectivo",
        "bill_pay.return_digits": "Devolución de {amount} á tarxeta {card}",
        "bill_pay.state_declined": "Rexeitado",
        "bill_pay.state_failed": "Fallou",
        "bill_refund.card_digits": "Tarxeta rematada en {last4}",
        "find_page.history_by": "por {name}",
        "find_page.history_card": "Devolto á tarxeta",
        "find_page.history_cash": "Devolto en efectivo",
        "find_page.history_digits": "Devolto á tarxeta {card}",
        "find_page.includes_tip": "Inclúe {amount} de propina",
        "find_page.tip_card": "Propina devolta á tarxeta",
        "find_page.tip_cash": "Propina devolta en efectivo",
        "find_page.tip_digits": "Propina devolta á tarxeta {card}",
        "find_page.tip_kept": "{amount} de propina",
        "tender.card": "Tarxeta",
        "tender.cash": "Efectivo",
        "bill_pay.balance": "Esta conta",
        "bill_pay.outstanding": "Por pagar",
        "bill_pay.overpaid": "Pago de máis",
        "bill_pay.paid": "Pagado",
        "bill_pay.reading": "Consultando os pagamentos da conta…",
        "bill_pay.reserved": "Pagamento con tarxeta en curso",
        "find_page.tip_changed": "Cambiou a propina que se pode devolver.",
        "bill_pay.tip": "Propina",
        "bill_pay.total": "Total",
        "give_back.discount": "Desconto",
        "give_back.how": "Como devolver",
        "give_back.method_limit": "ata {amount}",
      };
    default:
      return {
        "bill_refund.amount": "Amount to refund",
        "bill_refund.amount_invalid": "The amount must be over 0 and up to {amount}.",
        "refund.provider_balance_unavailable": "The card provider cannot refund this yet.",
        "tender_refund.failed": "The refund failed. No money was refunded by this attempt.",
        "give_back.amount": "Refund",
        "give_back.way_terminal": "On the separate card terminal",
        "give_back.change_amount": "This amount cannot be refunded this way.",
        "give_back.uw_left": "{amount} left to refund.",
        "give_back.terminal_heading": "Refund it on the separate card terminal",
        "give_back.terminal_explain":
          "This card was keyed on a separate card terminal, so Waitron cannot refund it itself. Refund {amount} on that terminal now, then confirm it here.",
        "give_back.terminal_done": "I have refunded {amount} on the separate card terminal",
        "give_back.terminal_required":
          "Confirm you have refunded the money on the separate card terminal.",
        "give_back.terminal_record": "Record the refund",
        "bill_pay.method_booking": "Booking payment",
        "bill_pay.refund_failed_row": "Did not go through",
        "bill_pay.refund_waiting": "Waiting for the card provider",
        "bill_pay.return_card": "Refund of {amount} to the card",
        "bill_pay.return_cash": "Refund of {amount} in cash",
        "bill_pay.return_digits": "Refund of {amount} to card {card}",
        "bill_pay.state_declined": "Declined",
        "bill_pay.state_failed": "Failed",
        "bill_refund.card_digits": "Card ending {last4}",
        "find_page.history_by": "by {name}",
        "find_page.history_card": "Refunded to the card",
        "find_page.history_cash": "Refunded in cash",
        "find_page.history_digits": "Refunded to card {card}",
        "find_page.includes_tip": "Includes {amount} tip",
        "find_page.tip_card": "Tip refunded to the card",
        "find_page.tip_cash": "Tip refunded in cash",
        "find_page.tip_digits": "Tip refunded to card {card}",
        "find_page.tip_kept": "{amount} kept as tip",
        "tender.card": "Card",
        "tender.cash": "Cash",
        "bill_pay.balance": "This bill",
        "bill_pay.outstanding": "Still to pay",
        "bill_pay.overpaid": locale === "eu-ES" ? "Gehiegi ordainduta" : "Overpaid",
        "bill_pay.paid": "Paid",
        "bill_pay.reading": "Reading the bill's payments…",
        "bill_pay.reserved": "Card payment in progress",
        "find_page.tip_changed": "The refundable tip has changed.",
        "bill_pay.tip": "Tip",
        "bill_pay.total": "Total",
        "give_back.discount": "Discount",
        "give_back.how": "Refund method",
        "give_back.method_limit": "up to {amount}",
      };
  }
}

/** `text` with each `{slot}` named in `values` filled in, in one pass: a value holding a slot's
 * spelling is printed as it is, never filled in itself. A slot `values` does not name is left. */
export function fill(text: string, values: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);
}

export const billSettlementMessages = {
  "bill.not_overpaid": {
    en: "This bill has nothing paid over what it comes to.",
    es: "Esta cuenta no tiene nada pagado de más.",
    "ca-ES": "Al compte no hi ha cap import pagat de més.",
    "gl-ES": "Nesta conta non se pagou nada de máis.",
  },
  "bill.overpaid_changed": {
    en: "What this bill was paid over its total has changed.",
    es: "Lo pagado de más en esta cuenta ha cambiado.",
    "ca-ES": "L’import pagat de més ha canviat.",
    "gl-ES": "Cambiou o importe pagado de máis nesta conta.",
  },
  "bill.refund_exceeds_payment": {
    en: "That is more than can be refunded from this payment. A tip is refunded only with the whole payment",
    es: "Es más de lo que se puede devolver de este pago. La propina solo se devuelve con el pago entero",
    "ca-ES":
      "L’import supera el que es pot retornar del pagament. La propina només es pot retornar amb el pagament sencer.",
    "gl-ES":
      "O importe supera o que se pode devolver deste pagamento. A propina só se devolve co pagamento enteiro.",
  },
  "tender.refund_in_progress": {
    en: "A card refund of this payment is still waiting for the card company's answer.",
    es: "Una devolución a tarjeta de este pago aún espera la respuesta de la compañía de la tarjeta.",
    "ca-ES":
      "La devolució amb targeta encara està pendent de resposta del proveïdor de la targeta.",
    "gl-ES": "Unha devolución con tarxeta deste pagamento segue á espera do provedor da tarxeta.",
  },
  "bill.refund_unsupported": {
    en: "This card payment can't be refunded automatically.",
    es: "Este pago con tarjeta no se puede devolver automáticamente.",
    "ca-ES": "El pagament amb targeta no es pot retornar automàticament.",
    "gl-ES": "Este pagamento con tarxeta non se pode devolver automaticamente.",
  },
} as const;
