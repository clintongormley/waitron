export function billMoneyWords(locale: string) {
  switch (locale) {
    case "es":
    case "es-ES":
      return {
        "bill_pay.balance": "Esta cuenta",
        "bill_pay.outstanding": "Queda por pagar",
        "bill_pay.overpaid": "Pagado de más",
        "bill_pay.paid": "Pagado",
        "bill_pay.reading": "Leyendo los pagos de la cuenta…",
        "bill_pay.reserved": "Pago con tarjeta en curso",
        "bill_pay.tip": "Propina",
        "bill_pay.total": "Total",
        "give_back.discount": "Descuento",
        "give_back.how": "Cómo devolver",
        "give_back.method_limit": "hasta {amount}",
      };
    case "ca-ES":
    case "ca-ES-valencia":
      return {
        "bill_pay.balance": locale === "ca-ES-valencia" ? "Este compte" : "Aquest compte",
        "bill_pay.outstanding": "Pendent de pagar",
        "bill_pay.overpaid": "Pagat de més",
        "bill_pay.paid": "Pagat",
        "bill_pay.reading": "S’estan llegint els pagaments del compte…",
        "bill_pay.reserved": "Pagament amb targeta en curs",
        "bill_pay.tip": "Propina",
        "bill_pay.total": "Total",
        "give_back.discount": "Descompte",
        "give_back.how": "Com retornar",
        "give_back.method_limit": "fins a {amount}",
      };
    case "gl-ES":
      return {
        "bill_pay.balance": "Esta conta",
        "bill_pay.outstanding": "Por pagar",
        "bill_pay.overpaid": "Pago de máis",
        "bill_pay.paid": "Pagado",
        "bill_pay.reading": "Consultando os pagamentos da conta…",
        "bill_pay.reserved": "Pagamento con tarxeta en curso",
        "bill_pay.tip": "Propina",
        "bill_pay.total": "Total",
        "give_back.discount": "Desconto",
        "give_back.how": "Como devolver",
        "give_back.method_limit": "ata {amount}",
      };
    default:
      return {
        "bill_pay.balance": "This bill",
        "bill_pay.outstanding": "Still to pay",
        "bill_pay.overpaid": locale === "eu-ES" ? "Gehiegi ordainduta" : "Overpaid",
        "bill_pay.paid": "Paid",
        "bill_pay.reading": "Reading the bill's payments…",
        "bill_pay.reserved": "Card payment in progress",
        "bill_pay.tip": "Tip",
        "bill_pay.total": "Total",
        "give_back.discount": "Discount",
        "give_back.how": "Refund method",
        "give_back.method_limit": "up to {amount}",
      };
  }
}
