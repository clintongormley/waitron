const catalan = {
  stuckOrder: (n: number) =>
    `El servidor no ha pogut tancar la comanda ${n} al final de la jornada. Pot ser que aquests totals no incloguin una part de la comanda o la comanda sencera.`,
  stuckOrders: (list: string) =>
    `El servidor no ha pogut tancar les comandes ${list} al final de la jornada. Pot ser que aquests totals no incloguin una part de les comandes o les comandes senceres.`,
  more: (n: number) => `${n} més`,
  received: "Pagaments rebuts",
  deferred: "Pagaments ajornats",
  tips: "Propines",
  billsClosed: "Comptes tancats",
  gross: "Total amb IVA",
  mailTitle: "Vendes i cobraments",
  fullReport: "Mostra l’informe complet",
} as const;

export const REPORT_MAIL_WORDS = {
  en: {
    stuckOrder: (n: number) =>
      `The box could not close order ${n} at the end of the day. These totals may leave out some or all of it.`,
    stuckOrders: (list: string) =>
      `The box could not close orders ${list} at the end of the day. These totals may leave out some or all of them.`,
    more: (n: number) => `${n} more`,
    received: "Payments received",
    deferred: "Deferred payments",
    tips: "Tips",
    billsClosed: "Bills closed",
    gross: "Total including VAT",
    mailTitle: "Sales & takings",
    fullReport: "View full report",
  },
  "gl-ES": {
    stuckOrder: (n: number) =>
      `O servidor non puido pechar o pedido ${n} ao final do día. Pode que estes totais non inclúan unha parte do pedido ou o pedido enteiro.`,
    stuckOrders: (list: string) =>
      `O servidor non puido pechar os pedidos ${list} ao final do día. Pode que estes totais non inclúan unha parte dos pedidos ou os pedidos enteiros.`,
    more: (n: number) => `${n} máis`,
    received: "Pagamentos recibidos",
    deferred: "Pagamentos aprazados",
    tips: "Propinas",
    billsClosed: "Contas pechadas",
    gross: "Total con IVE",
    mailTitle: "Vendas e cobramentos",
    fullReport: "Ver informe completo",
  },
  es: {
    stuckOrder: (n: number) =>
      `El servidor no pudo cerrar el pedido ${n} al final del día. Puede que estos totales no incluyan una parte del pedido o el pedido entero.`,
    stuckOrders: (list: string) =>
      `El servidor no pudo cerrar los pedidos ${list} al final del día. Puede que estos totales no incluyan una parte de los pedidos o los pedidos enteros.`,
    more: (n: number) => `${n} más`,
    received: "Pagos recibidos",
    deferred: "Pagos aplazados",
    tips: "Propinas",
    billsClosed: "Cuentas cerradas",
    gross: "Total con IVA",
    mailTitle: "Ventas y recaudación",
    fullReport: "Ver informe completo",
  },
  "ca-ES": catalan,
  "ca-ES-valencia": {
    ...catalan,
    stuckOrder: (n: number) =>
      `El servidor no ha pogut tancar la comanda ${n} al final de la jornada. Pot ser que estos totals no incloguen una part de la comanda o la comanda sencera.`,
    stuckOrders: (list: string) =>
      `El servidor no ha pogut tancar les comandes ${list} al final de la jornada. Pot ser que estos totals no incloguen una part de les comandes o les comandes senceres.`,
    more: (n: number) => `${n} més`,
  },
} as const;
