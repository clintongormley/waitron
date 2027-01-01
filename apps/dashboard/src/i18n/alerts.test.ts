import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { alertMessage, hasAlertMessage } from "./alerts.js";
import { codeMessage } from "./codes.js";
import { ALERT_MESSAGES, ALERT_WORDS } from "./alert-messages.js";
import { formatAbsoluteDate, formatRecentMinute } from "@waitron/shared";
import { setLocale, t } from "./t.js";

it.each([
  ["en", "in 1 day.", "in 7 days."],
  ["es", "dentro de 1 día.", "dentro de 7 días."],
])("uses the number of days left before certificate expiry (%s)", (locale, one, many) => {
  const expiry = (days: number) =>
    alertMessage("fiscal.certificate_expiring", { days, date: "2026-12-31" }, locale);
  expect(expiry(1)).toContain(one);
  expect(expiry(7)).toContain(many);
});

it.each([
  ["en-GB", "The box keeps failing at checking the box's clock. It keeps trying by itself."],
  [
    "es-ES",
    "El servidor sigue fallando en la comprobación del reloj del servidor. Lo sigue intentando por sí solo.",
  ],
])("words a failing clock check without promising sales can continue (%s)", (locale, expected) => {
  expect(alertMessage("job.failing", { job: "clock.watch" }, locale)).toBe(expected);
});

it.each([
  ["en", "A manager confirmed the venue time zone: Central European Time."],
  ["es", "Un responsable ha confirmado la zona horaria del local: hora de Europa central."],
  ["gl-ES", "Unha persoa responsable confirmou o fuso horario do local: hora de Europa central."],
])("names the confirmed time zone in words (%s)", (locale, expected) => {
  expect(alertMessage("venue.time_zone_repaired", { timeZone: "Europe/Madrid" }, locale)).toBe(
    expected,
  );
});

it("shows the Galician generic wording for an unknown alert", () => {
  expect(alertMessage("test.unknown_alert", {}, "gl-ES")).toBe("Algo precisa atención");
});

it("formats the archive date in a Galician backup alert", () => {
  const day = "2026-10-25";
  const words = alertMessage("backup.archives_deleted", { count: 1, date: day }, "gl-ES");
  expect(words).toContain(formatAbsoluteDate(day, "gl-ES"));
});

it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"])(
  "names the refused correction, then the one issued again (%s)",
  (locale) => {
    const params = { number: "R/25", newNumber: "R/26" };
    const words = alertMessage("fiscal.correction_issued_again", params, locale);
    expect(words).toMatch(/AEAT.* R\/25 .*Waitron.* R\/26\.$/);
  },
);

it("registers the dashboard's alert wording on import", () => {
  expect(hasAlertMessage("payment.refund_unresolved")).toBe(true);
  expect(alertMessage("payment.refund_unresolved", { amount: "12.50" }, "en")).toBe(
    "A card refund of €12.50 has been waiting for over an hour for the card provider to show what happened. Later checks do not add to this alert while it is open, so there may be more.",
  );
});

it.each([
  ["en-GB", "1 fiscal record needs someone to decide", "2 fiscal records need someone to decide"],
  [
    "es-ES",
    "1 registro fiscal necesita que alguien decida",
    "2 registros fiscales necesitan que alguien decida",
  ],
  [
    "ca-ES",
    "1 registre fiscal necessita una decisió",
    "2 registres fiscals necessiten una decisió",
  ],
  [
    "ca-ES-valencia",
    "1 registre fiscal necessita una decisió. Està en «Enviament fiscal»",
    "2 registres fiscals necessiten una decisió. Estan en «Enviament fiscal»",
  ],
])("agrees with one and several open filing cases in %s", (locale, one, several) => {
  expect(alertMessage("fiscal.filing_cases_open", { count: 1 }, locale)).toContain(one);
  expect(alertMessage("fiscal.filing_cases_open", { count: 2 }, locale)).toContain(several);
});

it.each([
  ["en-GB", "1 print job is stuck at “Epson”.", "2 print jobs are stuck at “Epson”."],
  [
    "es-ES",
    "1 trabajo de impresión atascado en «Epson».",
    "2 trabajos de impresión atascados en «Epson».",
  ],
  [
    "ca-ES",
    "1 treball d’impressió encallat a «Epson».",
    "Treballs d’impressió encallats a «Epson»: 2.",
  ],
  [
    "ca-ES-valencia",
    "1 treball d’impressió encallat a «Epson».",
    "Treballs d’impressió encallats a «Epson»: 2.",
  ],
  [
    "gl-ES",
    "1 traballo de impresión atrancado en «Epson».",
    "2 traballos de impresión atrancados en «Epson».",
  ],
])("agrees with one and several waiting print jobs in %s", (locale, one, several) => {
  expect(alertMessage("printer.jobs_waiting", { count: 1, printer: "Epson" }, locale)).toBe(one);
  expect(alertMessage("printer.jobs_waiting", { count: 2, printer: "Epson" }, locale)).toBe(
    several,
  );
});

it.each(["ca-ES", "ca-ES-valencia"])("names the disconnected print agent in %s", (locale) => {
  expect(alertMessage("agent.silent", { agent: "Kitchen" }, locale)).toBe(
    "Fa uns minuts que l’agent d’impressió «Kitchen» no es comunica amb Waitron. Pot afectar la impressió.",
  );
});

it("explains station printer failures in English and Spanish without promising rerouting", () => {
  for (const code of ["station.printer_down", "station.default_printer_down"]) {
    const en = alertMessage(code, { station: "Grill", printer: "Epson" }, "en");
    const es = alertMessage(code, { station: "Grill", printer: "Epson" }, "es");
    expect(en, code).toContain("Grill");
    expect(es, code).toContain("Grill");
    if (code !== "station.printer_down") {
      expect(en, code).toContain("till's station view");
      expect(es, code).toContain("vista de estación del TPV");
    }
  }
});

it("describes an open or closed station in the Catalan kitchen alerts", () => {
  expect(
    alertMessage("station.printer_down", { station: "Grill", printer: "Epson" }, "ca-ES"),
  ).toContain("Si Grill està oberta");
  expect(
    alertMessage("route.dish_not_sent", { orderNumber: 42, dishes: "Salad" }, "ca-ES"),
  ).toContain("si una estació està tancada");
});

it.each([
  ["en-GB", "Grill has dishes waiting", "no active kitchen display is controlling it"],
  ["es-ES", "Grill tiene platos pendientes", "ninguna pantalla de cocina activa la controla"],
  ["ca-ES", "Grill té plats pendents", "cap pantalla de cuina activa la controla"],
  ["ca-ES-valencia", "Grill té plats pendents", "cap pantalla de cuina activa la controla"],
])("names the station with work and no controlling display in %s", (locale, waiting, control) => {
  const normal = alertMessage("station.screens_dark", { station: "Grill" }, locale);
  const fallback = alertMessage("station.default_screens_dark", { station: "Grill" }, locale);
  expect(normal).toContain(waiting);
  expect(normal).toContain(control);
  expect(fallback).toContain(control);
  expect(fallback).toContain("Grill");
});

it("names a dark pass screen or monitor and points to the till's Pass view", () => {
  for (const code of ["kitchen_screen.pass_dark", "kitchen_screen.pass_monitor_dark"]) {
    const en = alertMessage(code, { device: "Front pass" }, "en");
    const es = alertMessage(code, { device: "Front pass" }, "es");
    expect(en, code).toContain("Front pass");
    expect(es, code).toContain("Front pass");
    expect(en, code).toContain("till's Pass view");
    expect(es, code).toContain("vista de pase del TPV");
  }
});

// The clock only raises this for a clock that reads earlier, so the number is never positive: a
// backward step under a second is stored, and shown, as 0.
it("reads a backwards clock jump correctly with its negative number", () => {
  const params = { wallClockDeltaSeconds: -120, monotonicElapsedSeconds: 0 };
  expect(alertMessage("clock.jump_detected", params, "en")).toBe(
    "This device's clock went backwards: it changed by -120 seconds. Check its date and time.",
  );
  expect(alertMessage("clock.jump_detected", params, "es")).toBe(
    "La hora de este servidor ha retrocedido: ha cambiado -120 segundos. Revisa su fecha y hora.",
  );
});

it("shows every amount an alert carries with the euro sign, where each language writes it", () => {
  const cases: [string, Record<string, unknown>, string, string][] = [
    [
      "payment.bill_settle_failed",
      { amount: "12.00" },
      "A card payment of €12.00 towards",
      "un pago de 12,00\u00a0€ a cuenta",
    ],
    [
      "payment.refund_outcome_conflict",
      { amount: "4.20" },
      "a refund of €4.20 as made",
      "una devolución de 4,20\u00a0€ que",
    ],
    [
      "payment.refund_unresolved",
      { amount: "4.20" },
      "A card refund of €4.20 has been",
      "Una devolución con tarjeta de 4,20\u00a0€ lleva",
    ],
  ];
  for (const [code, params, en, es] of cases) {
    expect(alertMessage(code, params, "en-GB"), code).toContain(en);
    expect(alertMessage(code, params, "es-ES"), code).toContain(es);
  }
});

it("names the dishes a paid order could not send to the station", () => {
  const params = {
    dishes: "Croquetas, Pulpo",
    workingOrderId: "w1",
    orderNumber: 42,
    orderLabel: null,
  };
  expect(alertMessage("route.dish_not_sent", params, "en")).toBe(
    "Dishes from paid order 42 could not be sent to a prep station: Croquetas, Pulpo. Dishes can be left without a destination if a station is closed without a replacement or no default station is active.",
  );
  expect(alertMessage("route.dish_not_sent", params, "es")).toBe(
    "No se pudieron enviar a una estación de preparación estos platos del pedido pagado 42: Croquetas, Pulpo. Los platos pueden quedarse sin destino si una estación está cerrada sin sustituta o no hay ninguna estación predeterminada activa.",
  );
});

it("reports uncertain kitchen delivery for a payment on the old box", () => {
  const params = { dishes: "Octopus", orderNumber: 42, paidOnOldBox: true };
  expect(alertMessage("route.dish_not_sent", params, "en")).toBe(
    "Order 42 was paid on the old box. This box cannot tell whether the kitchen got these dishes: Octopus.",
  );
  expect(alertMessage("route.dish_not_sent", params, "es")).toBe(
    "El pedido 42 se pagó en el servidor anterior. Este servidor no puede saber si a la cocina le llegaron estos platos: Octopus.",
  );
});

it("names unanswered allergy information when a paid order could not be sent", () => {
  const params = { dishes: "Steak", orderNumber: 42, allergyUnanswered: true };
  expect(alertMessage("route.dish_not_sent", params, "en")).toContain(
    "the table's allergy question was unanswered",
  );
  expect(alertMessage("route.dish_not_sent", params, "es")).toContain(
    "faltaba responder a la pregunta sobre alergias de la mesa",
  );
});

it.each([
  ["en", 1, "The box closed 1 bill at the end of the day."],
  ["en", 4, "The box closed 4 bills at the end of the day."],
  ["es", 1, "El servidor cerró 1 cuenta al final del día."],
  ["es", 4, "El servidor cerró 4 cuentas al final del día."],
  ["ca-ES", 1, "El servidor ha tancat 1 compte al final de la jornada."],
  ["ca-ES", 4, "El servidor ha tancat 4 comptes al final de la jornada."],
  ["gl-ES", 1, "O servidor pechou 1 conta ao final do día."],
  ["gl-ES", 4, "O servidor pechou 4 contas ao final do día."],
  ["eu-ES", 1, "Waitron zerbitzariak kontu bat itxi du egunaren amaieran."],
  ["eu-ES", 4, "Waitron zerbitzariak 4 kontu itxi ditu egunaren amaieran."],
])("says in %s that the box closed %i at the end of the day", (locale, count, words) => {
  const params = { businessDay: "2026-12-25", count };
  expect(alertMessage("bill.closed_at_day_end", params, locale)).toBe(words);
});

it.each(["ca-ES", "ca-ES-valencia"])(
  "distinguishes routing and unanswered allergies for a paid order in %s",
  (locale) => {
    const params = { dishes: "Steak", orderNumber: 42 };
    const routing = alertMessage("route.dish_not_sent", params, locale);
    const allergy = alertMessage(
      "route.dish_not_sent",
      { ...params, allergyUnanswered: true },
      locale,
    );
    expect(routing).toContain("comanda pagada 42");
    expect(routing).toContain("Steak");
    expect(routing).toContain("sense destinació");
    expect(allergy).toBe(
      "Els plats de la comanda pagada 42 han quedat en espera perquè faltava respondre a la pregunta sobre al·lèrgies de la taula: Steak.",
    );
  },
);

it.each([
  [
    "en",
    "Order 42: Waitron sent Soup to Fryer, which is closed or disabled. Later affected dishes may be missing from this alert.",
    "Order 42: the pass is still waiting to send Soup to Fryer, which is closed or disabled. Later affected dishes may be missing from this alert. The pass’s Fire sends side dishes to Fryer.",
  ],
  [
    "es",
    "Pedido 42: Waitron envió Soup a Fryer, que está cerrada o deshabilitada. Puede haber más platos afectados que no aparezcan en esta alerta.",
    "Pedido 42: el pase aún tiene pendiente enviar Soup a Fryer, que está cerrada o deshabilitada. Puede haber más platos afectados que no aparezcan en esta alerta. La acción «Marchar» del pase envía las guarniciones a Fryer.",
  ],
  [
    "ca-ES",
    "Comanda 42: Waitron ha enviat Soup a Fryer, que està tancada o desactivada. Pot haver-hi més plats afectats que no apareguin en aquest avís.",
    "Comanda 42: el passe encara ha d’enviar Soup a Fryer, que està tancada o desactivada. Pot haver-hi més plats afectats que no apareguin en aquest avís. Al passe, «Envia ara» envia les guarnicions a Fryer.",
  ],
  [
    "ca-ES-valencia",
    "Comanda 42: Waitron ha enviat Soup a Fryer, que està tancada o desactivada. Pot haver-hi més plats afectats que no apareguen en este avís.",
    "Comanda 42: el passe encara ha d’enviar Soup a Fryer, que està tancada o desactivada. Pot haver-hi més plats afectats que no apareguen en este avís. Al passe, «Envia ara» envia les guarnicions a Fryer.",
  ],
])("describes dishes at a closed station in %s", (locale, released, waiting) => {
  const params = { station: "Fryer", dishes: "Soup", orderNumber: 42 };
  expect.soft(alertMessage("route.released_at_closed_station", params, locale)).toBe(released);
  expect(alertMessage("route.waiting_at_closed_station", params, locale)).toBe(waiting);
});

// Slots shown as the param is. Never money: an amount is written `{name:money}`.
const UNMARKED_SLOTS: readonly string[] = [
  "original",
  "returned",
  "standing",
  "agent",
  "agreed",
  "anchorAgeSeconds",
  "box",
  "codigo",
  "count",
  "days",
  "device",
  "dishes",
  "drawer",
  "externalRef",
  "transactionCode",
  "hours",
  "invoice",
  "mensaje",
  "minutes",
  "newNumber",
  "number",
  "numbers",
  "numSerieFactura",
  "orderNumber",
  "paymentRef",
  "person",
  "printer",
  "reader",
  "seconds",
  "station",
  "wallClockDeltaSeconds",
  "toVersion",
  "runningVersion",
];

it("counts outstanding bills without naming them and only mentions receipts if all were issued", () => {
  const message = (count: number, allIssued: boolean, locale: string) =>
    alertMessage("bill.overpaid", { count, allIssued, billIds: ["private"] }, locale);
  expect(message(1, true, "en-GB")).toBe(
    "1 bill was overpaid and is not settled yet. Its receipt was issued when the day closed.",
  );
  expect(message(2, true, "es-ES")).toBe(
    "2 cuentas se pagaron de más y aún no se han resuelto. Sus tickets se emitieron al cerrar el día.",
  );
  expect(message(2, false, "en-GB")).toBe("2 bills were overpaid and are not settled yet.");
  expect(message(1, false, "es-ES")).toBe("1 cuenta se pagó de más y aún no se ha resuelto.");
  expect(message(1, false, "gl-ES")).toBe("Pagouse de máis en 1 conta e aínda non se resolveu.");
});

it("says where to settle overpaid bills when one is open, after any sentence about their receipts", () => {
  const message = (count: number, allIssued: boolean, locale: string) =>
    alertMessage("bill.overpaid", { count, allIssued, open: true, billIds: ["private"] }, locale);
  expect(message(1, false, "en-GB")).toBe(
    "1 bill was overpaid and is not settled yet. Settle it in Bills on a till.",
  );
  expect(message(2, true, "en-GB")).toBe(
    "2 bills were overpaid and are not settled yet. Their receipts were issued when the day closed. Settle them in Bills on a till.",
  );
  expect(message(1, true, "es-ES")).toBe(
    "1 cuenta se pagó de más y aún no se ha resuelto. Su ticket se emitió al cerrar el día. Resuélvela en Cuentas en una caja.",
  );
  expect(message(2, false, "es-ES")).toBe(
    "2 cuentas se pagaron de más y aún no se han resuelto. Resuélvelas en Cuentas en una caja.",
  );
  expect(message(1, false, "ca-ES")).toContain(" Resol-lo a «Comptes» en una caixa.");
  expect(message(2, false, "ca-ES-valencia")).toContain(" Resol-los a «Comptes» en una caixa.");
  expect(message(1, false, "gl-ES")).toContain(" Resólvea en «Contas» nun punto de venda.");
});

const LISTED_WORDS = Object.values(ALERT_WORDS).flatMap((list) => [
  ...Object.values(list.words),
  list.otherwise,
]);

it("marks every amount slot :money; any other new unmarked slot must be added to UNMARKED_SLOTS", () => {
  const unmarked = new Set(
    [
      ...Object.values(ALERT_MESSAGES).flatMap((entry) => [
        entry,
        entry.one,
        entry.items,
        ...Object.values(entry.variants ?? {}),
      ]),
      ...LISTED_WORDS,
    ]
      .flatMap((words) => (words ? [words.en, words.es] : []))
      .flatMap((text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1])),
  );
  expect([...unmarked].sort()).toEqual([...UNMARKED_SLOTS].sort());
  for (const money of ["amount", "captured", "expected"])
    expect(UNMARKED_SLOTS).not.toContain(money);
});

it("names the undelivered full invoice, and says how to hand an unclaimed one to an agent", () => {
  const params = { invoice: "F1A/7", printer: "Back office" };
  for (const code of [
    "invoice_delivery.failed",
    "invoice_delivery.uncertain",
    "invoice_delivery.office_printer_unclaimed",
  ]) {
    expect(alertMessage(code, params, "en"), code).toContain("F1A/7");
    expect(alertMessage(code, params, "es"), code).toContain("F1A/7");
  }
  const en = alertMessage("invoice_delivery.office_printer_unclaimed", params, "en");
  const es = alertMessage("invoice_delivery.office_printer_unclaimed", params, "es");
  expect(en).toContain("Back office");
  expect(en).toContain("Add a printer");
  expect(en).toContain("“Use this agent”");
  expect(es).toContain("Back office");
  expect(es).toContain("Añadir impresora");
  expect(es).toContain("«Usar este agente»");
  // Only a manager holds `hardware.manage`; a supervisor sees this alert too.
  expect(en).toContain("A manager can open Add a printer");
  expect(es).toContain("Un responsable puede abrir Añadir impresora");
});

it("names an invoice correction and distinguishes a possible print from the next waiting print", () => {
  const params = { invoice: "R1A/3", corrective: true };
  expect(alertMessage("invoice_delivery.failed", params, "en")).toBe(
    "Invoice correction R1A/3 has not reached its customer: it has not been emailed or printed.",
  );
  expect(alertMessage("invoice_delivery.failed", params, "es")).toBe(
    "La corrección de factura R1A/3 no ha llegado a su cliente: no se ha enviado por correo ni impreso.",
  );
  const held = { ...params, printer: "Back office", hold: "paper_out" };
  for (const code of ["invoice_delivery.uncertain_held", "invoice_delivery.queued_behind_hold"]) {
    const en = alertMessage(code, held, "en");
    const es = alertMessage(code, held, "es");
    expect(en, code).toContain("Invoice correction R1A/3");
    if (code === "invoice_delivery.uncertain_held") {
      expect(en, code).toContain("may still print on office printer “Back office”");
      expect(es, code).toContain("aún se imprima en la impresora de oficina «Back office»");
    } else {
      expect(en, code).toContain(
        " To give the customer the invoice on the receipt printer instead, open it in Bills on a till.",
      );
      expect(es, code).toContain(
        " Para darle al cliente la factura en la impresora de tickets, ábrela en Cuentas en un TPV.",
      );
    }
    expect(en, code).not.toMatch(/order|Orders/);
    expect(es, code).toContain("corrección de factura R1A/3");
    expect(es, code).not.toMatch(/pedido|Pedidos/);
    for (const text of [en, es]) expect(text, code).not.toMatch(/[{}]/);
  }
});

describe("an invoice correction's, a replacement's and a cancellation invoice's delivery alerts", () => {
  const params = { invoice: "R1A/3", printer: "Back office", hold: "paper_out" };
  const corrections = [
    [
      "invoice_delivery.failed",
      "Invoice correction R1A/3 has not reached its customer: it has not been emailed or printed.",
      "La corrección de factura R1A/3 no ha llegado a su cliente: no se ha enviado por correo ni impreso.",
    ],
    [
      "invoice_delivery.uncertain",
      "Invoice correction R1A/3 may not have reached its customer. Check before sending it again.",
      "Puede que la corrección de factura R1A/3 no haya llegado a su cliente. Compruébalo antes de volver a enviarla.",
    ],
    [
      "invoice_delivery.office_printer_unclaimed",
      "Invoice correction R1A/3 is waiting for office printer “Back office”, and no print agent has taken it. A manager can open Add a printer on the Printers page and choose “Use this agent” on the office printer's row.",
      "La corrección de factura R1A/3 está esperando a la impresora de oficina «Back office» y ningún agente de impresión la ha recogido. Un responsable puede abrir Añadir impresora en la página de Impresoras y elegir «Usar este agente» en la fila de la impresora de oficina.",
    ],
    [
      "invoice_delivery.held",
      "Invoice correction R1A/3 is waiting at office printer “Back office”. It is out of paper: load paper. The invoice will then print by itself: do not print it again.",
      "La corrección de factura R1A/3 está esperando en la impresora de oficina «Back office». No tiene papel: carga papel. Después la factura se imprimirá sola: no la vuelvas a imprimir.",
    ],
    [
      "invoice_delivery.uncertain_held",
      "Invoice correction R1A/3 may still print on office printer “Back office”: the printer was holding it when Waitron lost track of it.",
      "Puede que la corrección de factura R1A/3 aún se imprima en la impresora de oficina «Back office»: la impresora la tenía retenida cuando Waitron perdió su rastro.",
    ],
    [
      "invoice_delivery.queued_behind_hold",
      "Invoice correction R1A/3 is waiting for office printer “Back office”, which is holding an earlier job. It is out of paper: load paper. The invoice will then print after it. To give the customer the invoice on the receipt printer instead, open it in Bills on a till.",
      "La corrección de factura R1A/3 está esperando a la impresora de oficina «Back office», que tiene retenido un trabajo anterior. No tiene papel: carga papel. Después la factura se imprimirá tras él. Para darle al cliente la factura en la impresora de tickets, ábrela en Cuentas en un TPV.",
    ],
  ] as const;
  const cancellations = [
    [
      "invoice_delivery.failed",
      "Cancellation invoice R1A/3 has not reached its customer: it has not been emailed or printed.",
      "La factura de anulación R1A/3 no ha llegado a su cliente: no se ha enviado por correo ni impreso.",
    ],
    [
      "invoice_delivery.uncertain",
      "Cancellation invoice R1A/3 may not have reached its customer. Check before sending it again.",
      "Puede que la factura de anulación R1A/3 no haya llegado a su cliente. Compruébalo antes de volver a enviarla.",
    ],
    [
      "invoice_delivery.office_printer_unclaimed",
      "Cancellation invoice R1A/3 is waiting for office printer “Back office”, and no print agent has taken it. A manager can open Add a printer on the Printers page and choose “Use this agent” on the office printer's row.",
      "La factura de anulación R1A/3 está esperando a la impresora de oficina «Back office» y ningún agente de impresión la ha recogido. Un responsable puede abrir Añadir impresora en la página de Impresoras y elegir «Usar este agente» en la fila de la impresora de oficina.",
    ],
    [
      "invoice_delivery.held",
      "Cancellation invoice R1A/3 is waiting at office printer “Back office”. It is out of paper: load paper. The invoice will then print by itself: do not print it again.",
      "La factura de anulación R1A/3 está esperando en la impresora de oficina «Back office». No tiene papel: carga papel. Después la factura se imprimirá sola: no la vuelvas a imprimir.",
    ],
    [
      "invoice_delivery.uncertain_held",
      "Cancellation invoice R1A/3 may still print on office printer “Back office”: the printer was holding it when Waitron lost track of it.",
      "Puede que la factura de anulación R1A/3 aún se imprima en la impresora de oficina «Back office»: la impresora la tenía retenida cuando Waitron perdió su rastro.",
    ],
    [
      "invoice_delivery.queued_behind_hold",
      "Cancellation invoice R1A/3 is waiting for office printer “Back office”, which is holding an earlier job. It is out of paper: load paper. The invoice will then print after it. To give the customer the invoice on the receipt printer instead, open it in Bills on a till.",
      "La factura de anulación R1A/3 está esperando a la impresora de oficina «Back office», que tiene retenido un trabajo anterior. No tiene papel: carga papel. Después la factura se imprimirá tras él. Para darle al cliente la factura en la impresora de tickets, ábrela en Cuentas en un TPV.",
    ],
  ] as const;
  const replacements = [
    [
      "invoice_delivery.failed",
      "Replacement invoice correction R1A/3 has not reached its customer: it has not been emailed or printed.",
      "La corrección de factura por sustitución R1A/3 no ha llegado a su cliente: no se ha enviado por correo ni impreso.",
    ],
    [
      "invoice_delivery.uncertain",
      "Replacement invoice correction R1A/3 may not have reached its customer. Check before sending it again.",
      "Puede que la corrección de factura por sustitución R1A/3 no haya llegado a su cliente. Compruébalo antes de volver a enviarla.",
    ],
    [
      "invoice_delivery.office_printer_unclaimed",
      "Replacement invoice correction R1A/3 is waiting for office printer “Back office”, and no print agent has taken it. A manager can open Add a printer on the Printers page and choose “Use this agent” on the office printer's row.",
      "La corrección de factura por sustitución R1A/3 está esperando a la impresora de oficina «Back office» y ningún agente de impresión la ha recogido. Un responsable puede abrir Añadir impresora en la página de Impresoras y elegir «Usar este agente» en la fila de la impresora de oficina.",
    ],
    [
      "invoice_delivery.held",
      "Replacement invoice correction R1A/3 is waiting at office printer “Back office”. It is out of paper: load paper. The invoice will then print by itself: do not print it again.",
      "La corrección de factura por sustitución R1A/3 está esperando en la impresora de oficina «Back office». No tiene papel: carga papel. Después la factura se imprimirá sola: no la vuelvas a imprimir.",
    ],
    [
      "invoice_delivery.uncertain_held",
      "Replacement invoice correction R1A/3 may still print on office printer “Back office”: the printer was holding it when Waitron lost track of it.",
      "Puede que la corrección de factura por sustitución R1A/3 aún se imprima en la impresora de oficina «Back office»: la impresora la tenía retenida cuando Waitron perdió su rastro.",
    ],
    [
      "invoice_delivery.queued_behind_hold",
      "Replacement invoice correction R1A/3 is waiting for office printer “Back office”, which is holding an earlier job. It is out of paper: load paper. The invoice will then print after it. To give the customer the invoice on the receipt printer instead, open it in Bills on a till.",
      "La corrección de factura por sustitución R1A/3 está esperando a la impresora de oficina «Back office», que tiene retenido un trabajo anterior. No tiene papel: carga papel. Después la factura se imprimirá tras él. Para darle al cliente la factura en la impresora de tickets, ábrela en Cuentas en un TPV.",
    ],
  ] as const;

  it.each(corrections)("calls a correction an invoice correction in %s", (code, en, es) => {
    expect(alertMessage(code, { ...params, corrective: true }, "en")).toBe(en);
    expect(alertMessage(code, { ...params, corrective: true }, "es")).toBe(es);
  });

  it.each(replacements)(
    "calls a full invoice's replacement a replacement invoice correction in %s",
    (code, en, es) => {
      expect(alertMessage(code, { ...params, replacement: true }, "en")).toBe(en);
      expect(alertMessage(code, { ...params, replacement: true }, "es")).toBe(es);
    },
  );

  it.each(cancellations)(
    "calls a corrective that cancels its invoice a cancellation invoice in %s",
    (code, en, es) => {
      expect(alertMessage(code, { ...params, cancellation: true }, "en")).toBe(en);
      expect(alertMessage(code, { ...params, cancellation: true }, "es")).toBe(es);
    },
  );
});

it.each([
  [
    "invoice_delivery.failed",
    "receipt",
    {
      en: "Receipt T1/4 has not reached its customer: it has not been emailed or printed.",
      es: "El ticket T1/4 no ha llegado a su cliente: no se ha enviado por correo ni impreso.",
      "ca-ES":
        "El tiquet T1/4 no ha arribat al client: no s’ha enviat per correu electrònic ni s’ha imprès.",
      "ca-ES-valencia":
        "El tiquet T1/4 no ha arribat al client: no s’ha enviat per correu electrònic ni s’ha imprés.",
    },
  ],
  [
    "invoice_delivery.failed",
    "receiptCorrection",
    {
      en: "Receipt correction T1/4 has not reached its customer: it has not been emailed or printed.",
      es: "La corrección de ticket T1/4 no ha llegado a su cliente: no se ha enviado por correo ni impreso.",
      "ca-ES":
        "La correcció de tiquet T1/4 no ha arribat al client: no s’ha enviat per correu electrònic ni s’ha imprès.",
      "ca-ES-valencia":
        "La correcció de tiquet T1/4 no ha arribat al client: no s’ha enviat per correu electrònic ni s’ha imprés.",
    },
  ],
  [
    "invoice_delivery.failed",
    "receiptCancellation",
    {
      en: "Cancellation receipt T1/4 has not reached its customer: it has not been emailed or printed.",
      es: "El ticket de anulación T1/4 no ha llegado a su cliente: no se ha enviado por correo ni impreso.",
      "ca-ES":
        "El tiquet d’anul·lació T1/4 no ha arribat al client: no s’ha enviat per correu electrònic ni s’ha imprès.",
      "ca-ES-valencia":
        "El tiquet d’anul·lació T1/4 no ha arribat al client: no s’ha enviat per correu electrònic ni s’ha imprés.",
    },
  ],
  [
    "invoice_delivery.failed",
    "receiptReplacement",
    {
      en: "Replacement receipt correction T1/4 has not reached its customer: it has not been emailed or printed.",
      es: "La corrección de ticket por sustitución T1/4 no ha llegado a su cliente: no se ha enviado por correo ni impreso.",
      "ca-ES":
        "La correcció de tiquet per substitució T1/4 no ha arribat al client: no s’ha enviat per correu electrònic ni s’ha imprès.",
      "ca-ES-valencia":
        "La correcció de tiquet per substitució T1/4 no ha arribat al client: no s’ha enviat per correu electrònic ni s’ha imprés.",
    },
  ],
  [
    "invoice_delivery.failed",
    "receiptCredit",
    {
      "gl-ES":
        "O abono dun tícket T1/4 non chegou ao cliente. Non se enviou por correo nin se imprimiu.",
      en: "Credit of a receipt T1/4 has not reached its customer: it has not been emailed or printed.",
      es: "El abono de un ticket T1/4 no ha llegado a su cliente: no se ha enviado por correo ni impreso.",
      "ca-ES":
        "L’abonament d’un tiquet T1/4 no ha arribat al client: no s’ha enviat per correu electrònic ni s’ha imprès.",
      "ca-ES-valencia":
        "L’abonament d’un tiquet T1/4 no ha arribat al client: no s’ha enviat per correu electrònic ni s’ha imprés.",
    },
  ],
  [
    "invoice_delivery.uncertain",
    "receipt",
    {
      en: "Receipt T1/4 may not have reached its customer.",
      es: "Puede que el ticket T1/4 no haya llegado a su cliente.",
      "ca-ES": "Pot ser que el tiquet T1/4 no hagi arribat al client.",
      "ca-ES-valencia": "Pot ser que el tiquet T1/4 no haja arribat al client.",
    },
  ],
  [
    "invoice_delivery.uncertain",
    "receiptCorrection",
    {
      en: "Receipt correction T1/4 may not have reached its customer.",
      es: "Puede que la corrección de ticket T1/4 no haya llegado a su cliente.",
      "ca-ES": "Pot ser que la correcció de tiquet T1/4 no hagi arribat al client.",
      "ca-ES-valencia": "Pot ser que la correcció de tiquet T1/4 no haja arribat al client.",
    },
  ],
  [
    "invoice_delivery.uncertain",
    "receiptCancellation",
    {
      en: "Cancellation receipt T1/4 may not have reached its customer.",
      es: "Puede que el ticket de anulación T1/4 no haya llegado a su cliente.",
      "ca-ES": "Pot ser que el tiquet d’anul·lació T1/4 no hagi arribat al client.",
      "ca-ES-valencia": "Pot ser que el tiquet d’anul·lació T1/4 no haja arribat al client.",
    },
  ],
  [
    "invoice_delivery.uncertain",
    "receiptReplacement",
    {
      en: "Replacement receipt correction T1/4 may not have reached its customer.",
      es: "Puede que la corrección de ticket por sustitución T1/4 no haya llegado a su cliente.",
      "ca-ES": "Pot ser que la correcció de tiquet per substitució T1/4 no hagi arribat al client.",
      "ca-ES-valencia":
        "Pot ser que la correcció de tiquet per substitució T1/4 no haja arribat al client.",
    },
  ],
  [
    "invoice_delivery.uncertain",
    "receiptCredit",
    {
      "gl-ES": "Pode que o abono dun tícket T1/4 non chegase ao cliente.",
      en: "Credit of a receipt T1/4 may not have reached its customer.",
      es: "Puede que el abono de un ticket T1/4 no haya llegado a su cliente.",
      "ca-ES": "Pot ser que l’abonament d’un tiquet T1/4 no hagi arribat al client.",
      "ca-ES-valencia": "Pot ser que l’abonament d’un tiquet T1/4 no haja arribat al client.",
    },
  ],
] as const)("words %s for a %s as one, in every language", (code, variant, words) => {
  for (const [locale, text] of Object.entries(words))
    expect(alertMessage(code, { invoice: "T1/4", [variant]: true }, locale), locale).toBe(text);
});

it("words the failed delivery of a full invoice", () => {
  const params = { invoice: "F1A/7" };
  expect(alertMessage("invoice_delivery.failed", params, "en")).toBe(
    "Full invoice F1A/7 has not reached its customer: it has not been emailed or printed.",
  );
  expect(alertMessage("invoice_delivery.failed", params, "es")).toBe(
    "La factura completa F1A/7 no ha llegado a su cliente: no se ha enviado por correo ni impreso.",
  );
});

it("says an uncertain invoice may not have arrived in two short sentences", () => {
  const params = { invoice: "F1A/7" };
  expect(alertMessage("invoice_delivery.uncertain", params, "en")).toBe(
    "Full invoice F1A/7 may not have reached its customer. Check before sending it again.",
  );
  expect(alertMessage("invoice_delivery.uncertain", params, "es")).toBe(
    "Puede que la factura completa F1A/7 no haya llegado a su cliente. Compruébalo antes de volver a enviarla.",
  );
});

describe("an invoice the office printer is holding", () => {
  const holds = {
    paper_out: ["It is out of paper: load paper.", "No tiene papel: carga papel."],
    paper_jam: [
      "Paper is jammed in it: clear the jam.",
      "Tiene un atasco de papel: retira el papel atascado.",
    ],
    cover_open: [
      "A cover or door is open: close it.",
      "Tiene una tapa o una puerta abierta: ciérrala.",
    ],
    tray_missing: [
      "A paper tray is missing: put it back.",
      "Le falta una bandeja de papel: vuelve a colocarla.",
    ],
    ink_or_toner_out: [
      "It is out of ink or toner: replace the cartridge.",
      "Se ha quedado sin tinta o sin tóner: cambia el cartucho.",
    ],
    output_full: [
      "Its output tray is full or missing: empty it or put it back.",
      "Su bandeja de salida está llena o no está puesta: vacíala o vuelve a colocarla.",
    ],
    paused: [
      "It is paused: resume it on the printer itself.",
      "Está en pausa: reanúdala en la propia impresora.",
    ],
    stopped: [
      "It has stopped: check the printer for what it needs.",
      "Se ha detenido: revisa qué necesita la impresora.",
    ],
  } as const;

  it.each(Object.entries(holds))(
    "says what to do at the printer for %s, and not to print the invoice again",
    (hold, [enWords, esWords]) => {
      const params = { invoice: "F1A/7", printer: "Back office", hold };
      expect(alertMessage("invoice_delivery.held", params, "en")).toBe(
        `Full invoice F1A/7 is waiting at office printer “Back office”. ${enWords} The invoice will then print by itself: do not print it again.`,
      );
      expect(alertMessage("invoice_delivery.held", params, "es")).toBe(
        `La factura completa F1A/7 está esperando en la impresora de oficina «Back office». ${esWords} Después la factura se imprimirá sola: no la vuelvas a imprimir.`,
      );
    },
  );

  it.each(Object.entries(holds))(
    "names the hold %s ahead of a waiting invoice and offers the receipt printer, not Use this agent",
    (hold, [enWords, esWords]) => {
      const params = { invoice: "F1A/7", printer: "Back office", hold };
      expect(alertMessage("invoice_delivery.queued_behind_hold", params, "en")).toBe(
        `Full invoice F1A/7 is waiting for office printer “Back office”, which is holding an earlier job. ${enWords} The invoice will then print after it. To give the customer the invoice on the receipt printer instead, open the order on the till.`,
      );
      expect(alertMessage("invoice_delivery.queued_behind_hold", params, "es")).toBe(
        `La factura completa F1A/7 está esperando a la impresora de oficina «Back office», que tiene retenido un trabajo anterior. ${esWords} Después la factura se imprimirá tras él. Para darle al cliente la factura en la impresora de tickets, abre el pedido en el TPV.`,
      );
    },
  );

  it("says a hold it has no words for only sends the reader to the printer, never the raw code", () => {
    for (const code of ["invoice_delivery.held", "invoice_delivery.queued_behind_hold"]) {
      for (const hold of ["media_low", undefined]) {
        const params = { invoice: "F1A/7", printer: "Back office", hold };
        const en = alertMessage(code, params, "en");
        const es = alertMessage(code, params, "es");
        expect(en, code).toContain(
          " It is waiting for something: check the printer for what it needs. ",
        );
        expect(es, code).toContain(" Está esperando algo: revisa qué necesita la impresora. ");
        for (const text of [en, es]) {
          expect(text).not.toContain("media_low");
          expect(text).not.toMatch(/[{}]/);
        }
      }
    }
  });

  it("says an invoice that ended while held may still print", () => {
    const params = { invoice: "F1A/7", printer: "Back office" };
    expect(alertMessage("invoice_delivery.uncertain_held", params, "en")).toBe(
      "Full invoice F1A/7 may still print on office printer “Back office”: the printer was holding it when Waitron lost track of it.",
    );
    expect(alertMessage("invoice_delivery.uncertain_held", params, "es")).toBe(
      "Puede que la factura completa F1A/7 aún se imprima en la impresora de oficina «Back office»: la impresora la tenía retenida cuando Waitron perdió su rastro.",
    );
  });
});

it.each([
  [
    "en",
    "Waitron could not fully check your invoices against the tax agency's (AEAT) list. December 2026, not checked: A/1, A/2. January 2027, new AEAT records with no readable invoice number: 1,050.",
  ],
  [
    "es",
    "Waitron no ha podido comprobar por completo las facturas con la lista de la AEAT. Diciembre de 2026, sin comprobar: A/1, A/2. Enero de 2027, registros nuevos de la AEAT sin número de factura legible: 1.050.",
  ],
])("names every month the check with AEAT left open, in one alert (%s)", (locale, words) => {
  const periods = [
    { month: "2026-12", numbers: "A/1, A/2" },
    { month: "2027-01", left: "unplaced", count: 1050 },
  ];
  expect(alertMessage("fiscal.reconcile_not_checked", { periods }, locale)).toBe(words);
});

it.each([
  ["ca-ES", "registres nous de l’AEAT sense número de factura llegible: 3."],
  ["ca-ES-valencia", "registres nous de l’AEAT sense número de factura llegible: 3."],
  ["gl-ES", "rexistros novos da AEAT sen número de factura lexible: 3."],
  [
    "eu-ES",
    "2026(e)ko abendua, faktura-zenbaki irakurgarririk gabeko AEATren erregistro berriak: 3.",
  ],
])("calls AEAT's records with no invoice number new (%s)", (locale, words) => {
  const periods = [{ month: "2026-12", left: "unplaced", count: 3 }];
  expect(alertMessage("fiscal.reconcile_not_checked", { periods }, locale)).toContain(words);
});

it("names only registered word lists in its word-list slots, variants and words for one included", () => {
  const unknown = Object.entries(ALERT_MESSAGES).flatMap(([code, entry]) =>
    [entry, entry.one, entry.items, ...Object.values(entry.variants ?? {})]
      .flatMap((words) => (words ? [words.en, words.es] : []))
      .flatMap((text) =>
        [...text.matchAll(/\{[A-Za-z0-9_]+:([a-z_]+)\}/g)]
          .filter(
            (m) =>
              m[1] !== "money" &&
              m[1] !== "date" &&
              m[1] !== "month" &&
              m[1] !== "bytes" &&
              m[1] !== "percent" &&
              m[1] !== "minute" &&
              m[1] !== "duration" &&
              m[1] !== "count" &&
              m[1] !== "zone" &&
              !Object.hasOwn(ALERT_WORDS, m[1]!),
          )
          .map((m) => `${code}: ${m[0]}`),
      ),
  );
  expect(unknown).toEqual([]);
});

it("names no word list inside a word list's words, which would show a dash", () => {
  const nested = LISTED_WORDS.flatMap((words) => [words.en, words.es]).flatMap((text) =>
    [...text.matchAll(/\{[A-Za-z0-9_]+:([a-z_]+)\}/g)]
      .filter(
        (m) =>
          !["money", "date", "bytes", "percent", "minute", "duration", "count", "zone"].includes(
            m[1]!,
          ),
      )
      .map((m) => m[0]),
  );
  expect(nested).toEqual([]);
});

it("words the box's disk alerts, writing the free space in each language", () => {
  expect(alertMessage("storage.space_low", { freeBytes: 1_800_000_000 }, "en")).toBe(
    "The box has 1.8 GB of disk space left. Everything still works, but if it fills up nothing can be saved. See what is using it on the Box status page.",
  );
  const es = alertMessage("storage.space_low", { freeBytes: 1_800_000_000 }, "es");
  expect(es).toBe(ALERT_MESSAGES["storage.space_low"]!.es.replace("{freeBytes:bytes}", "1,8 GB"));
  expect(es).not.toContain("{");
  expect(alertMessage("storage.disk_full", {}, "en")).toBe(
    "The box is out of disk space: nothing can be saved.",
  );
  expect(alertMessage("storage.disk_full", {}, "es")).toBe(ALERT_MESSAGES["storage.disk_full"]!.es);
  expect(hasAlertMessage("storage.space_low")).toBe(true);
  expect(hasAlertMessage("storage.disk_full")).toBe(true);
});

it("points the disk warning at the Box status page, in three sentences, in both languages", () => {
  const { en, es } = ALERT_MESSAGES["storage.space_low"]!;
  for (const text of [en, es]) {
    expect(text.split(/(?<=\.)\s+/).length).toBe(3);
  }
  expect(en.endsWith("See what is using it on the Box status page.")).toBe(true);
  expect(es).toContain(t("nav.box_status", "es-ES"));
});

it.each([
  [
    "en-GB",
    "Live backups have stopped because this box's backup key is an old type. You can keep selling. Change the backup key in Keys and backup check to restart live backups. If you don't have a master key yet, make one first.",
  ],
  [
    "es-ES",
    "Las copias en directo se han detenido porque la clave de las copias de este servidor es de un tipo antiguo. Puedes seguir vendiendo. Cambia la clave de las copias en Claves y comprobación para reanudar las copias en directo. Si aún no tienes clave maestra, crea una primero.",
  ],
])("explains why a copy stopped for an old backup key in %s", (locale, message) => {
  expect(alertMessage("backup.stream_stopped", { numberedKeyRequired: true }, locale)).toBe(
    message,
  );
});

it.each(["en", "es", "gl-ES", "ca-ES", "ca-ES-valencia", "eu-ES"])(
  "identifies Cloud without blaming personal storage or its key (%s)",
  (locale) => {
    for (const [code, params] of [
      ["backup.stream_paused", {}],
      ["backup.stream_bucket_unusable", {}],
      ["backup.stream_settings_unusable", { reason: "folder_in_use" }],
      ["backup.stream_refused", { reason: "pointer_changed" }],
      ["backup.stream_retention_blocked", {}],
      ["backup.stream_stopped", { reason: "start_failed" }],
    ] as const) {
      const message = alertMessage(code, { ...params, toCloud: true }, locale);
      expect(message).toContain("Waitron Cloud");
      expect(message).not.toContain("access key");
    }
    const stopped = { toCloud: true, numberedKeyRequired: true };
    expect(alertMessage("backup.stream_stopped", stopped, locale)).toBe(
      alertMessage("backup.stream_stopped", { numberedKeyRequired: true }, locale),
    );
  },
);

describe("the copy when it goes to the spare box, not the owner's bucket", () => {
  it.each([
    [
      "backup.stream_behind",
      { seconds: 70, phase: "upload" },
      "The copy on the spare box is 70 seconds behind while changes wait to be sent to the spare. Sales continue.",
      "La copia en el servidor de reserva lleva 70 segundos de retraso mientras hay cambios pendientes de enviar al servidor de reserva. Las ventas continúan.",
    ],
    [
      "backup.stream_paused",
      {},
      "The copy to the spare box is paused. Copying has been paused to prevent this box's disk from filling up. Ensure that both boxes are on and connected to the network. Copying will restart automatically.",
      "La copia en el servidor de reserva está en pausa. La copia se ha pausado para evitar que se llene el disco de este servidor. Comprueba que los dos servidores estén encendidos y conectados a la red. La copia se reanudará automáticamente.",
    ],
    [
      "backup.stream_bucket_unusable",
      {},
      "The spare box isn't receiving this venue's data. This box can't contact the spare box, or the spare box is refusing this box. You can keep selling. Ensure that both boxes are on and connected to the network; copying will restart automatically.",
      "El servidor de reserva no está recibiendo los datos de este local. Este servidor no puede contactar con el servidor de reserva, o el servidor de reserva lo está rechazando. Puedes seguir vendiendo. Comprueba que los dos servidores estén encendidos y conectados a la red; la copia se reanudará automáticamente.",
    ],
    [
      "backup.disabled",
      {},
      "No up-to-date copy of your data is being kept: there are no scheduled backups, and the spare box is not receiving the restaurant's data.",
      "No se está guardando ninguna copia al día de tus datos: no hay copias de seguridad programadas, y el servidor de reserva no está recibiendo los datos del restaurante.",
    ],
    [
      "backup.stream_stopped",
      { reason: "start_failed" },
      "The copy to the spare box is not running. New changes aren't being saved to the spare box, but you can keep selling. The live backup failed to start. Restart live backups with Start the copy again, in Backups.",
      "La copia en el servidor de reserva no está en marcha. Los cambios nuevos no se están guardando en el servidor de reserva, pero puedes seguir vendiendo. La copia en directo no se ha podido iniciar. Reanuda las copias en directo con «Volver a iniciar la copia», en Copias de seguridad.",
    ],
    [
      "backup.stream_refused",
      {},
      "This box has stopped copying to the spare box. No new changes from this box are reaching it.",
      "Este servidor ha dejado de copiar en el servidor de reserva. No le llegan cambios nuevos de este servidor.",
    ],
    [
      "backup.stream_settings_unusable",
      {},
      "The copy to the spare box has not started. This box couldn't use its own settings for copying to the spare box. You can keep selling, but new changes aren't being saved to the spare box. Restarting this box won't fix this.",
      "La copia en el servidor de reserva no se ha iniciado. Este servidor no ha podido usar sus propios ajustes para copiar en el servidor de reserva. Puedes seguir vendiendo, pero los cambios nuevos no se están guardando en el servidor de reserva. Reiniciar este servidor no lo arreglará.",
    ],
  ])("words %s for the spare, never naming a bucket or the internet", (code, params, en, es) => {
    expect(alertMessage(code, { ...params, toSpare: true }, "en")).toBe(en);
    expect(alertMessage(code, { ...params, toSpare: true }, "es")).toBe(es);
    for (const text of [en, es]) expect(text).not.toMatch(/bucket|internet/i);
  });

  it("names the affected destination and qualifies the daily retry while copying", () => {
    for (const lang of ["en", "es"] as const) {
      const bucket = alertMessage("backup.stream_retention_blocked", {}, lang);
      const spare = alertMessage("backup.stream_retention_blocked", { toSpare: true }, lang);
      const cloud = alertMessage("backup.stream_retention_blocked", { toCloud: true }, lang);
      expect(bucket).toContain(
        lang === "en"
          ? "Old live backups couldn't be deleted from the backup location"
          : "No se han podido borrar las copias en directo antiguas de la ubicación de la copia de seguridad",
      );
      expect(spare).toContain(
        lang === "en"
          ? "Old copies couldn't be deleted from the spare box"
          : "No se han podido borrar las copias antiguas del servidor de reserva",
      );
      expect(spare).not.toMatch(/bucket|internet|contact support|switched on|encendido/i);
      for (const text of [bucket, spare, cloud]) {
        expect(text).toContain(
          lang === "en"
            ? "This doesn't stop new backups, and existing backups are safe. This box will try again every day while copying is running. If this message stays, restart this box from Box status."
            : "Esto no detiene las copias nuevas, y las copias que ya tienes están a salvo. Este servidor lo volverá a intentar cada día mientras la copia esté en marcha. Si el mensaje sigue, reinicia este servidor desde Estado del servidor.",
        );
      }
    }
  });

  it.each([
    [
      "backup.stream_refused",
      "pointer_changed",
      "If this box still serves your venue, configure a new backup location",
      "Si este servidor sigue atendiendo el local, configura una ubicación nueva",
    ],
    [
      "backup.stream_refused",
      "pointer_newer_term",
      "restarting this box won't restart them",
      "no se reanudarán aunque lo reinicies",
    ],
    [
      "backup.stream_settings_unusable",
      "folder_in_use",
      "The live backup has not started. The folder in your backup location contains another venue's backup, or a backup that this version of Waitron can't use. That backup hasn't been changed. Configure an unused folder with Change location to start live backups.",
      "La copia en directo no se ha iniciado. La carpeta de la ubicación de la copia de seguridad contiene la copia de otro local, o una copia que esta versión de Waitron no puede usar. Esa copia no se ha modificado. Configura una carpeta sin usar con «Cambiar la ubicación» para iniciar las copias en directo.",
    ],
    [
      "backup.stream_stopped",
      "litestream_unavailable",
      "New changes aren't being saved to your backup location, but you can keep selling. This box couldn't run the live backup program. Restart live backups with Start the copy again, in Backups.",
      "Los cambios nuevos no se están guardando en la ubicación de la copia de seguridad, pero puedes seguir vendiendo. Este servidor no ha podido ejecutar el programa de copia en directo. Reanuda las copias en directo con «Volver a iniciar la copia», en Copias de seguridad.",
    ],
    [
      "backup.stream_stopped",
      "supervisor_failed",
      "New changes aren't being saved to your backup location, but you can keep selling. The live backup program failed. Restart live backups with Start the copy again, in Backups.",
      "Los cambios nuevos no se están guardando en la ubicación de la copia de seguridad, pero puedes seguir vendiendo. El programa de copia en directo ha fallado. Reanuda las copias en directo con «Volver a iniciar la copia», en Copias de seguridad.",
    ],
    [
      "backup.stream_stopped",
      "reseal_required",
      "New changes aren't being saved to your backup location, but you can keep selling. This box couldn't save the locked copy of its keys and settings. Live backups will restart automatically once that copy is saved.",
      "Los cambios nuevos no se están guardando en la ubicación de la copia de seguridad, pero puedes seguir vendiendo. Este servidor no ha podido guardar la copia cifrada de sus claves y ajustes. Las copias en directo se reanudarán automáticamente cuando se guarde.",
    ],
    [
      "backup.stream_stopped",
      "no_membership",
      "New changes aren't being saved to your backup location, but you can keep selling. This box has no record linking this box to this venue.",
      "Los cambios nuevos no se están guardando en la ubicación de la copia de seguridad, pero puedes seguir vendiendo. Este servidor no tiene ningún registro que lo vincule a este local.",
    ],
    [
      "backup.stream_stopped",
      "pointer_missing",
      "New changes aren't being saved to your backup location, but you can keep selling. The file that marks the current copy couldn't be found or saved. Restart live backups with Start the copy again, in Backups.",
      "Los cambios nuevos no se están guardando en la ubicación de la copia de seguridad, pero puedes seguir vendiendo. No se ha podido encontrar ni guardar el archivo que marca la copia actual. Reanuda las copias en directo con «Volver a iniciar la copia», en Copias de seguridad.",
    ],
    [
      "backup.stream_stopped",
      "unknown_reason",
      /^The live backup is stopped\. New changes aren't being saved to your backup location, but you can keep selling\.$/,
      /^La copia en directo está detenida\. Los cambios nuevos no se están guardando en la ubicación de la copia de seguridad, pero puedes seguir vendiendo\.$/,
    ],
  ])("explains %s with reason %s in both languages", (code, reason, en, es) => {
    expect(alertMessage(code, { reason }, "en")).toMatch(en);
    expect(alertMessage(code, { reason }, "es")).toMatch(es);
  });

  it.each([
    [
      "en",
      "New changes aren't being saved to your backup location, but you can keep selling.",
      "This box couldn't save the locked copy of its keys and settings. Live backups will restart automatically once that copy is saved.",
    ],
    [
      "es",
      "Los cambios nuevos no se están guardando en la ubicación de la copia de seguridad, pero puedes seguir vendiendo.",
      "Este servidor no ha podido guardar la copia cifrada de sus claves y ajustes. Las copias en directo se reanudarán automáticamente cuando se guarde.",
    ],
  ])("names the stopped copy’s consequences and cause in %s", (lang, consequence, cause) => {
    const message = alertMessage("backup.stream_stopped", { reason: "reseal_required" }, lang);
    expect(message).toContain(consequence);
    expect(message).toContain(cause);
    expect(message).not.toMatch(/open Diagnostics|abre Diagnóstico/);
  });

  it.each([
    ["reseal_required", "locked copy of its keys", "copia cifrada de sus claves"],
    ["pointer_missing", "file that marks the current copy", "archivo que marca la copia actual"],
  ])("explains %s for a stopped spare copy", (reason, en, es) => {
    for (const [lang, cause] of [
      ["en", en],
      ["es", es],
    ] as const) {
      const message = alertMessage("backup.stream_stopped", { reason, toSpare: true }, lang);
      expect(message).toContain(cause);
      expect(message).not.toMatch(
        /Restart the box|Reiniciar el servidor|open Diagnostics|abre Diagnóstico/,
      );
    }
  });

  it.each([
    [
      "pointer_changed",
      "Another box may have saved a file to the spare box. Copying from this box has been paused to avoid overwriting the other box's files. If this box still serves your venue, restart this box from Box status to restart copying.",
      "Puede que otro servidor haya guardado un archivo en el servidor de reserva. La copia desde este servidor se ha pausado para no sobrescribir los archivos del otro. Si este servidor sigue atendiendo el local, reinícialo desde Estado del servidor para reanudar la copia.",
    ],
    [
      "pointer_newer_term",
      "Another box may have taken over from this one. Copying from this box to the spare box has been paused, and restarting this box won't restart copying.",
      "Puede que otro servidor haya tomado el relevo de este. La copia desde este servidor al de reserva se ha pausado y no se reanudará aunque lo reinicies.",
    ],
  ])("gives the matching spare refusal reason for %s", (reason, en, es) => {
    const params = { reason, toSpare: true };
    expect(alertMessage("backup.stream_refused", params, "en")).toContain(en);
    expect(alertMessage("backup.stream_refused", params, "es")).toContain(es);
  });

  it("keeps the backup location wording when the copy goes to a bucket", () => {
    expect(alertMessage("backup.stream_behind", { minutes: 20 }, "en")).toBe(
      "The live backup is 20 minutes behind. The latest changes on this box, including sales, may not be in the live backup yet. The live backup will catch up automatically. If the delay keeps growing, check this box's internet connection.",
    );
    for (const [code, wording] of [
      ["backup.stream_paused", /both this box and the backup location are online/],
      ["backup.stream_bucket_unusable", /^Your backup location/],
      ["backup.disabled", /the live backup/],
    ] as const) {
      expect(alertMessage(code, {}, "en")).toBe(ALERT_MESSAGES[code]!.en);
      expect(alertMessage(code, {}, "es")).toBe(ALERT_MESSAGES[code]!.es);
      expect(ALERT_MESSAGES[code]!.en).toMatch(wording);
    }
  });
});

describe("a backup destination named in words", () => {
  const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
  const LOCALES = ["en", "es", "gl-ES", "ca-ES", "ca-ES-valencia"] as const;
  type Locale = (typeof LOCALES)[number];
  const IDS = ["primary", "bucket", "cloud", "usb"] as const;

  const SENTENCES: Record<Locale, { overdue: string; failed: string }> = {
    en: {
      overdue: "Backups … are overdue.",
      failed: "The last backup … failed.",
    },
    es: {
      overdue: "Las copias de seguridad … están atrasadas.",
      failed: "La última copia de seguridad … ha fallado.",
    },
    "gl-ES": {
      overdue: "As copias de seguridade … van con atraso.",
      failed: "Fallou a última copia de seguridade ….",
    },
    "ca-ES": {
      overdue: "Les còpies de seguretat … van amb retard.",
      failed: "Ha fallat l’última còpia de seguretat ….",
    },
    "ca-ES-valencia": {
      overdue: "Les còpies de seguretat … van amb retard.",
      failed: "Ha fallat l’última còpia de seguretat ….",
    },
  };

  // Off-box storage and Waitron Cloud read the Backups page's own labels, so renaming either there
  // fails here.
  const destinationWords = (locale: Locale): Record<(typeof IDS)[number], string> => {
    const offBox = lowerFirst(t("backup.destination.bucket", locale));
    const cloud = t("backup.destination.choice_cloud", locale);
    return {
      en: {
        primary: "to the folder on this box",
        bucket: `to ${offBox}`,
        cloud: `to ${cloud}`,
        usb: "to another destination",
      },
      es: {
        primary: "en la carpeta de este servidor",
        bucket: `en el ${offBox}`,
        cloud: `en ${cloud}`,
        usb: "en otro destino",
      },
      "gl-ES": {
        primary: "no cartafol neste servidor",
        bucket: `no ${offBox}`,
        cloud: `en ${cloud}`,
        usb: "noutro destino",
      },
      "ca-ES": {
        primary: "a la carpeta d’aquest servidor",
        bucket: `a l’${offBox}`,
        cloud: `a ${cloud}`,
        usb: "a una altra destinació",
      },
      "ca-ES-valencia": {
        primary: "a la carpeta d’este servidor",
        bucket: `a l’${offBox}`,
        cloud: `a ${cloud}`,
        usb: "a una altra destinació",
      },
    }[locale];
  };

  const CASES = LOCALES.flatMap((locale) =>
    (["overdue", "failed"] as const).flatMap((alert) =>
      IDS.map((destination) => [alert, locale, destination] as const),
    ),
  );

  it.each(CASES)("words the %s alert in full (%s, %s)", (alert, locale, destination) => {
    const text = alertMessage(`backup.destination_${alert}`, { destination }, locale);
    expect(text).toBe(SENTENCES[locale][alert].replace("…", destinationWords(locale)[destination]));
    // Case-sensitive: "cloud" must not show, while "Waitron Cloud" is the page's own name.
    expect(text).not.toContain(destination);
    expect(text).not.toMatch(/bucket/i);
  });

  it("words each reason a destination is reported, in five languages", () => {
    const REASONS: Record<Locale, { unchecked: string; noneYet: string; cloudEnded: string }> = {
      en: {
        unchecked: "Backups … couldn't be checked.",
        noneYet: "No backup … yet.",
        cloudEnded: "This box is no longer connected to Waitron Cloud.",
      },
      es: {
        unchecked: "No se han podido comprobar las copias de seguridad ….",
        noneYet: "Todavía no hay copias de seguridad ….",
        cloudEnded: "Este servidor ya no está conectado a Waitron Cloud.",
      },
      "gl-ES": {
        unchecked: "Non se puideron comprobar as copias de seguridade ….",
        noneYet: "Aínda non hai copias de seguridade ….",
        cloudEnded: "Este servidor xa non está conectado a Waitron Cloud.",
      },
      "ca-ES": {
        unchecked: "No s’han pogut comprovar les còpies de seguretat ….",
        noneYet: "Encara no hi ha còpies de seguretat ….",
        cloudEnded: "Aquest servidor ja no està connectat a Waitron Cloud.",
      },
      "ca-ES-valencia": {
        unchecked: "No s’han pogut comprovar les còpies de seguretat ….",
        noneYet: "Encara no hi ha còpies de seguretat ….",
        cloudEnded: "Este servidor ja no està connectat a Waitron Cloud.",
      },
    };
    for (const locale of LOCALES) {
      for (const [reason, sentence] of Object.entries(REASONS[locale]))
        for (const destination of IDS)
          expect(
            alertMessage("backup.destination_overdue", { destination, [reason]: true }, locale),
          ).toBe(sentence.replace("…", destinationWords(locale)[destination]));
      expect(codeMessage("backup.cloud_disconnected", locale)).toBe(REASONS[locale].cloudEnded);
    }
  });
});

describe("a backup that stopped before reaching any destination", () => {
  const LEAD_EN =
    "The last backup failed before it was saved. This backup wasn't saved to any destination. Existing backups aren't affected.";
  const LEAD_ES =
    "La última copia de seguridad ha fallado antes de guardarse. Esta copia no se ha guardado en ningún destino. Las copias que ya tienes no se ven afectadas.";

  it("explains the backup shortfall in the bell when the sizes round alike", () => {
    const params = { spaceLow: true, neededBytes: 1_020_000_000, availableBytes: 1_000_000_000 };
    expect(alertMessage("backup.run_stopped", params, "es-ES")).toBe(
      "La última copia de seguridad no se ha guardado porque el disco de este servidor está demasiado lleno. Hay menos espacio libre del que necesita la copia (alrededor de 1 GB).",
    );
  });

  it("says how much room the backup needs and how much the disk has", () => {
    const params = {
      errorCode: "backup.staging_space_low",
      spaceLow: true,
      neededBytes: 6_300_000_000,
      availableBytes: 1_900_000_000,
    };
    expect(alertMessage("backup.run_stopped", params, "en")).toBe(
      "The last backup wasn't saved because this box's disk is too full. This backup needed 6.3 GB of free disk space, but only 1.9 GB was free. Free up space on this box's disk. Backups will restart automatically at the next scheduled time.",
    );
    expect(alertMessage("backup.run_stopped", params, "es")).toBe(
      "La última copia de seguridad no se ha guardado porque el disco de este servidor está demasiado lleno. Esta copia necesitaba 6,3 GB libres en el disco, pero solo había 1,9 GB. Libera espacio en el disco de este servidor. Las copias se reanudarán automáticamente a la próxima hora programada.",
    );
  });

  it("keeps no staging-space words in the backup stop word list", () => {
    expect(Object.hasOwn(ALERT_WORDS["backup_stop"]!.words, "backup.staging_space_low")).toBe(
      false,
    );
  });

  it("draws a dash for each size a space refusal does not carry", () => {
    const params = { errorCode: "backup.staging_space_low", spaceLow: true };
    expect(alertMessage("backup.run_stopped", params, "en")).toBe(
      "The last backup wasn't saved because this box's disk is too full. This backup needed — of free disk space, but only — was free. Free up space on this box's disk. Backups will restart automatically at the next scheduled time.",
    );
    expect(alertMessage("backup.run_stopped", params, "es")).toBe(
      "La última copia de seguridad no se ha guardado porque el disco de este servidor está demasiado lleno. Esta copia necesitaba — libres en el disco, pero solo había —. Libera espacio en el disco de este servidor. Las copias se reanudarán automáticamente a la próxima hora programada.",
    );
  });

  it("says files every backup must include are missing, without guessing why", () => {
    const params = { errorCode: "recovery.state_incomplete" };
    expect(alertMessage("backup.run_stopped", params, "en")).toBe(
      `${LEAD_EN} Files that every backup must include are missing from this box.`,
    );
    expect(alertMessage("backup.run_stopped", params, "es")).toBe(
      `${LEAD_ES} Faltan en este servidor archivos que toda copia debe incluir.`,
    );
  });

  it("says any other cause is retried at the next backup, never showing the raw code", () => {
    const params = { errorCode: "unknown" };
    expect(alertMessage("backup.run_stopped", params, "en")).toBe(
      `${LEAD_EN} Backups will restart automatically at the next scheduled time.`,
    );
    expect(alertMessage("backup.run_stopped", params, "es")).toBe(
      `${LEAD_ES} Las copias se reanudarán automáticamente a la próxima hora programada.`,
    );
  });
});

describe("a box that could not update the locked copy of its own keys and settings", () => {
  const LEAD_EN =
    "This box couldn't save its latest keys and settings in the live backup. A box restored from the live backup may get old keys and settings. This box will try again automatically.";
  const LEAD_ES =
    "Este servidor no ha podido guardar sus claves y ajustes más recientes en la copia en directo. Un servidor restaurado con la copia en directo podría tener claves y ajustes antiguos. Este servidor lo volverá a intentar automáticamente.";
  const say = (errorCode: string, lang: "en" | "es") =>
    alertMessage("backup.sealed_state_failed", { errorCode }, lang);

  it("says a full disk stopped the update", () => {
    expect(say("storage.disk_full", "en")).toBe(`${LEAD_EN} The box's disk is full.`);
    expect(say("storage.disk_full", "es")).toBe(`${LEAD_ES} El disco del servidor está lleno.`);
  });

  it("says files the copy must include are missing, and that this is a fault", () => {
    expect(say("recovery.state_incomplete", "en")).toBe(
      `${LEAD_EN} Some of the box's own files that the copy must include are missing. This is a fault in Waitron or this box's disk, or a program other than Waitron removed them.`,
    );
    expect(say("recovery.state_incomplete", "es")).toBe(
      `${LEAD_ES} Faltan algunos archivos propios del servidor que la copia debe incluir. Es un fallo de Waitron o del disco de este servidor, o un programa que no es Waitron los ha quitado.`,
    );
  });

  it("says the box retries automatically for other causes without showing the raw code", () => {
    expect(say("unknown", "en")).toBe(LEAD_EN);
    expect(say("unknown", "es")).toBe(LEAD_ES);
  });
});

it("says the box deleted its oldest backups for low disk space, and the day they were taken", () => {
  const one = { count: 1, date: "2026-10-28", lastDate: "2026-10-28", severalDays: false };
  const three = { count: 3, date: "2026-10-28", lastDate: "2026-10-28", severalDays: false };
  expect(alertMessage("backup.archives_deleted", one, "en")).toBe(
    "Low disk space: the box deleted its oldest backup (28 Oct 2026).",
  );
  expect(alertMessage("backup.archives_deleted", three, "en")).toBe(
    "Low disk space: the box deleted its 3 oldest backups (28 Oct 2026).",
  );
  expect(alertMessage("backup.archives_deleted", one, "es")).toBe(
    "Poco espacio en disco: el servidor borró su copia de seguridad más antigua (28 oct 2026).",
  );
  expect(alertMessage("backup.archives_deleted", three, "es")).toBe(
    "Poco espacio en disco: el servidor borró sus 3 copias más antiguas (28 oct 2026).",
  );
});

it("says the first and last day the deleted backups were taken when they span several days", () => {
  const params = { count: 3, date: "2026-10-21", lastDate: "2026-10-24", severalDays: true };
  expect(alertMessage("backup.archives_deleted", params, "en")).toBe(
    "Low disk space: the box deleted its 3 oldest backups (21 Oct 2026 to 24 Oct 2026).",
  );
  expect(alertMessage("backup.archives_deleted", params, "es")).toBe(
    "Poco espacio en disco: el servidor borró sus 3 copias más antiguas (del 21 oct 2026 al 24 oct 2026).",
  );
});

it("says how many Translate all suggestions wait, and how many could not be done", () => {
  expect(alertMessage("content.suggestions_ready", { count: 1050, failed: 0 }, "en")).toBe(
    "Translations ready. Items to review: 1,050.",
  );
  expect(alertMessage("content.suggestions_ready", { count: 1050, failed: 0 }, "es")).toBe(
    "Traducciones listas. Elementos por revisar: 1.050.",
  );
  expect(
    alertMessage("content.suggestions_ready_partly", { count: 1050, failed: 1088 }, "en"),
  ).toBe("Translations ready. Items to review: 1,050. Couldn't be done this time: 1,088.");
  expect(
    alertMessage("content.suggestions_ready_partly", { count: 1050, failed: 1088 }, "es"),
  ).toBe(
    "Traducciones listas. Elementos por revisar: 1.050. No se han podido hacer esta vez: 1.088.",
  );
});

it("explains conflicting settled-tender evidence without implying a fiscal correction", () => {
  expect(
    alertMessage("payment.tender_refund_outcome_conflict", { amount: "2.00" }, "en"),
  ).toContain("refund of €2.00 conflicts");
  expect(
    alertMessage("payment.tender_refund_outcome_conflict", { amount: "2.00" }, "es"),
  ).toContain("devolución de 2,00\u00a0€ contradice");
});

it("explains an unresolved post-invoice return without claiming the invoice is blocked", () => {
  expect(alertMessage("payment.tender_refund_unresolved", { amount: "2.00" }, "en")).toContain(
    "refund of €2.00 has been waiting for over an hour",
  );
  expect(alertMessage("payment.tender_refund_unresolved", { amount: "2.00" }, "en")).toContain(
    "original invoice is unchanged",
  );
  expect(alertMessage("payment.tender_refund_unresolved", { amount: "2.00" }, "es")).toContain(
    "devolución de 2,00\u00a0€ lleva más de una hora",
  );
  expect(alertMessage("payment.tender_refund_unresolved", { amount: "2.00" }, "es")).toContain(
    "factura original no cambia",
  );
});

it("never says the payments check may not look at a payment again", () => {
  for (const code of [
    "payment.reconcile_unsettled",
    "payment.reconcile_lost_settlement",
    "payment.reconcile_orphan",
    "payment.reconcile_missing_local",
    "payment.reconcile_drift",
  ]) {
    const en = alertMessage(code, { count: 2 }, "en");
    const es = alertMessage(code, { count: 2 }, "es");
    expect(en, code).toContain("Marking it handled does not fix it.");
    expect(es, code).toContain("Marcarla como resuelta no lo soluciona.");
    expect(en, code).not.toContain("may not check");
    expect(es, code).not.toContain("no vuelva a comprobar");
  }
});

describe("the box's clock set before the earliest date", () => {
  it.each([
    ["en", "en-GB", /install|support|manager/i, "an administrator can usually set it"],
    [
      "es",
      "es-ES",
      /instal|soporte|encargad|gerente/i,
      "un administrador normalmente puede ponerla",
    ],
  ] as const)(
    "points %s readers at the Box status page, not the installer or anyone else",
    (lang, locale, elsewhere, administrator) => {
      const text = ALERT_MESSAGES["clock.unusable"]![lang];
      expect(text).toContain(t("nav.box_status", locale));
      expect(text).not.toMatch(elsewhere);
      expect(text).toContain(administrator);
    },
  );

  it.each(["ca-ES", "ca-ES-valencia"] as const)("names the Box status page in %s", (locale) => {
    expect(
      alertMessage("clock.unusable", { clockAt: "2024-10-27T09:00:00.000Z" }, locale),
    ).toContain(t("nav.box_status", locale));
  });
});

describe("the box's clock was stepped", () => {
  const before = "2026-10-19T07:10:00.000Z";
  const after = "2026-10-21T10:10:00.000Z";
  const base = {
    confirmationId: "c1",
    source: "admin",
    person: "Luis",
    deviceId: null,
    device: null,
    before,
    beforeOffsetMinutes: 60,
    after,
    afterOffsetMinutes: 60,
    stepMs: (2 * 24 + 3) * 3_600_000,
    direction: "forward",
    verified: true,
    unverified: false,
    byAdmin: true,
    byStaff: false,
  };
  const now = new Date(after);
  beforeEach(() => {
    vi.setSystemTime(now);
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const at = (iso: string, locale: string) =>
    formatRecentMinute(iso, locale, { now }).replaceAll(" ", "\u00a0");
  const from = at(before, "en-GB");
  const to = at(after, "en-GB");
  const desde = at(before, "es-ES");
  const hasta = at(after, "es-ES");

  function both(params: Record<string, unknown>) {
    const english = alertMessage("clock.corrected", params, "en");
    const spanish = alertMessage("clock.corrected", params, "es");
    for (const text of [english, spanish]) {
      expect(text).not.toContain("—");
      expect(text).not.toMatch(/[{}]/);
    }
    return { english, spanish };
  }

  it("names the till and the staff member who confirmed it", () => {
    const params = {
      ...base,
      source: "staff",
      person: "Ana",
      deviceId: "till-1",
      device: "Bar 1",
      byStaff: true,
      stepMs: -5 * 60_000,
      direction: "back",
    };
    const { english, spanish } = both(params);
    expect(english).toBe(
      `The box's clock was set from till Bar 1, confirmed by Ana: moved back 5 minutes (before: ${from}, after: ${to}).`,
    );
    expect(spanish).toBe(
      `El reloj del servidor se puso con la hora de la caja Bar 1, confirmada por Ana: atrasado 5 minutos (antes: ${desde}, después: ${hasta}).`,
    );
  });

  it.each(["ca-ES", "ca-ES-valencia"] as const)(
    "names the till and staff member with both clock times in %s",
    (locale) => {
      const params = { ...base, person: "Ana", device: "Bar 1", byStaff: true };
      const correction = alertMessage("clock.corrected", params, locale);
      expect(correction).toContain(params.person);
      expect(correction).toContain(params.device);
      expect(correction).toContain(at(before, locale));
      expect(correction).toContain(at(after, locale));
    },
  );

  it.each(["ca-ES", "ca-ES-valencia"] as const)(
    "names Ana directly as the person who set the clock from her device in %s",
    (locale) => {
      expect(alertMessage("clock.corrected", { ...base, person: "Ana" }, locale)).toMatch(/^Ana /);
    },
  );

  it("names the administrator whose device set it", () => {
    const { english, spanish } = both({ ...base, source: "admin", person: "Luis", byAdmin: true });
    expect(english).toBe(
      `The box's clock was set from Luis's device: moved forward 2 days and 3 hours (before: ${from}, after: ${to}).`,
    );
    expect(spanish).toBe(
      `El reloj del servidor se puso con la hora del dispositivo de Luis: adelantado 2 días y 3 horas (antes: ${desde}, después: ${hasta}).`,
    );
  });

  it("says the setup or restore page's device set it, naming the administrator on first setup", () => {
    const named = both({ ...base, source: "setup", person: "Luis", bySetupAdmin: true });
    expect(named.english).toBe(
      `The box's clock was set from the device showing the setup or restore page, by Luis: moved forward 2 days and 3 hours (before: ${from}, after: ${to}).`,
    );
    expect(named.spanish).toBe(
      `El reloj del servidor se puso en hora con el dispositivo que mostraba la página de configuración o restauración, por Luis: adelantado 2 días y 3 horas (antes: ${desde}, después: ${hasta}).`,
    );
    const nobody = both({ ...base, source: "setup", bySetup: true });
    expect(nobody.english).toBe(
      `The box's clock was set from the device showing the setup or restore page: moved forward 2 days and 3 hours (before: ${from}, after: ${to}).`,
    );
    expect(nobody.spanish).toBe(
      `El reloj del servidor se puso en hora con el dispositivo que mostraba la página de configuración o restauración: adelantado 2 días y 3 horas (antes: ${desde}, después: ${hasta}).`,
    );
  });

  it("says a change it could not confirm was tried, and only what the clock read, whoever asked", () => {
    for (const who of [
      {},
      { source: "staff", person: "Ana", device: "Bar 1", byStaff: true },
      { source: "setup", bySetup: true },
    ]) {
      const params = { ...base, ...who, confirmationId: null, verified: false, unverified: true };
      const { english, spanish } = both(params);
      expect(english).toBe(
        `The box tried to set its clock but could not confirm the change took. Before: ${from}. After: ${to} (moved forward 2 days and 3 hours).`,
      );
      expect(spanish).toBe(
        `El servidor intentó poner su reloj, pero no ha podido confirmar que el cambio se aplicara. Antes: ${desde}. Después: ${hasta} (adelantado 2 días y 3 horas).`,
      );
    }
  });

  it("distinguishes both directions of the Basque clock adjustment", () => {
    expect(alertMessage("clock.corrected", base, "eu-ES")).toContain("Aldaketa: aurrera");
    expect(alertMessage("clock.corrected", { ...base, direction: "back" }, "eu-ES")).toContain(
      "Aldaketa: atzera",
    );
  });

  it("words a direction it does not know neutrally", () => {
    expect(ALERT_WORDS["clock_step_direction"]!.otherwise).toEqual({
      en: "moved",
      es: "cambiado",
      "ca-ES": "ajustat",
      "gl-ES": "axustado",
      "eu-ES": "noranzko ezezaguna",
    });
    expect(both({ ...base, direction: "sideways" }).english).toContain(
      ": moved 2 days and 3 hours (before:",
    );
  });
});

describe("the box's time service not keeping its clock right", () => {
  const REASONS = ["off", "stopped", "unsynchronised", "unreachable"] as const;

  it("says what is wrong for each reason, in English", () => {
    expect(alertMessage("clock.sync_off", { reason: "off" }, "en")).toBe(
      "The box's time service is switched off, so nothing keeps its clock right.",
    );
    expect(alertMessage("clock.sync_off", { reason: "stopped" }, "en")).toBe(
      "The box's time service is on but not running, so nothing keeps its clock right.",
    );
    expect(alertMessage("clock.sync_off", { reason: "unsynchronised" }, "en")).toBe(
      "The box's time service has not reached a time server, so its clock may drift.",
    );
    expect(alertMessage("clock.sync_off", { reason: "unreachable" }, "en")).toBe(
      "This box cannot see or control its time service: the part of the box that does that is not answering. If the box can reach the internet, its time service may still keep the clock right by itself.",
    );
  });

  it("words each reason differently in Spanish, with every slot filled", () => {
    const spanish = REASONS.map((reason) => alertMessage("clock.sync_off", { reason }, "es"));
    expect(new Set(spanish).size).toBe(REASONS.length);
    for (const text of spanish) {
      expect(text).not.toContain("{");
      expect(text).not.toBe(alertMessage("clock.sync_off", { reason: "other" }, "es"));
    }
    expect(spanish.slice(0, 3)).toEqual([
      "El servicio de hora del servidor está desactivado, así que nada mantiene su reloj en hora.",
      "El servicio de hora del servidor está activado pero no funciona, así que nada mantiene su reloj en hora.",
      "El servicio de hora del servidor no ha contactado con ningún servidor de hora, así que su reloj puede desviarse.",
    ]);
  });

  it("never tells anyone to install anything when the clock service does not answer", () => {
    for (const language of ["en", "es"] as const) {
      const text = alertMessage("clock.sync_off", { reason: "unreachable" }, language);
      expect(text.toLowerCase()).not.toContain("instal");
    }
  });

  it("never shows a reason it has no words for as the raw code", () => {
    const text = alertMessage("clock.sync_off", { reason: "not_a_reason" }, "en");
    expect(text).not.toContain("not_a_reason");
    expect(text).toBe("The box's clock is not being kept right.");
  });
});

describe("an upgrade that went back or keeps waiting", () => {
  it("says which version failed and which one runs", () => {
    const params = { toVersion: "1.3.0", runningVersion: "1.2.2" };
    expect(alertMessage("upgrade.failed", params, "en")).toBe(
      "Waitron could not be upgraded to 1.3.0. This box still runs 1.2.2. A power cut can also cause this.",
    );
    expect(alertMessage("upgrade.not_opened", params, "en")).toBe(
      "This box now runs Waitron 1.2.2, which did not start properly at first.",
    );
    for (const locale of ["es", "eu-ES", "gl-ES", "ca-ES", "ca-ES-valencia"]) {
      const text = alertMessage("upgrade.failed", params, locale);
      expect(text).toContain("1.3.0");
      expect(text).toContain("1.2.2");
      expect(text).not.toContain("This box");
      expect(alertMessage("upgrade.not_opened", params, locale)).toMatch(/^(?!This ).*n 1\.2\.2/);
    }
  });

  it("names the backup without claiming a fourteen-day wait", () => {
    const messages = ["en", "es", "eu-ES", "ca-ES", "ca-ES-valencia", "gl-ES"].map((locale) =>
      alertMessage("upgrade.waiting", { reason: "backup" }, locale),
    );
    expect(messages[0]).toBe(
      "A newer version of Waitron is waiting. An up-to-date backup outside this box could not be confirmed.",
    );
    expect(new Set(messages).size).toBe(6);
    expect(messages.join(" ")).not.toContain("14");
  });

  it("words every reason for waiting in every language", () => {
    const reasons = {
      busy: "A bill, payment or refund was unfinished or had just finished.",
      off: "Automatic installation was off or had no hours.",
      space: "There was not enough free space on the disk.",
      checks: "The new version did not pass its checks.",
      cloud: "The box could not check with Waitron Cloud whether it could be installed.",
      spare: "The spare box was not ready for the new version.",
      other: "It could not be installed.",
    };
    const inEvery = ["en", "es", "eu-ES", "gl-ES", "ca-ES"].flatMap((locale) =>
      Object.keys(reasons).map((reason) => alertMessage("upgrade.waiting", { reason }, locale)),
    );
    expect(inEvery.slice(0, 7)).toEqual(
      Object.values(reasons).map(
        (reason) => `A newer version of Waitron has been waiting for more than 14 days. ${reason}`,
      ),
    );
    expect(new Set(inEvery).size).toBe(35);
    expect(alertMessage("upgrade.waiting", { reason: "off" }, "ca-ES-valencia")).toBe(
      alertMessage("upgrade.waiting", { reason: "off" }, "ca-ES"),
    );
  });
});

it("says in every language that a system update is there, and when it is over 14 days old", () => {
  const told = ["en", "es", "eu-ES", "gl-ES", "ca-ES", "ca-ES-valencia"].map((locale) => [
    alertMessage("upgrade.system_available", {}, locale),
    alertMessage("upgrade.system_waiting", {}, locale),
  ]);
  expect(told[0]).toEqual([
    "A system update is available for this box.",
    "A system update for this box is more than 14 days old and not installed.",
  ]);
  expect(new Set(told.flat()).size).toBe(12);
  for (const [available, waiting] of told) {
    expect(available).not.toContain("14");
    expect(waiting).toContain("14");
  }
});

it("says in every language that the spare box's own system is behind", () => {
  const told = ["en", "es", "eu-ES", "gl-ES", "ca-ES", "ca-ES-valencia"].map((locale) =>
    alertMessage("spare.system_behind", {}, locale),
  );
  expect(told).toEqual([
    "The spare box's own system is missing security fixes.",
    "Al sistema del servidor de reserva le faltan correcciones de seguridad.",
    "Ordezko Waitron zerbitzariaren sistemari segurtasun-zuzenketak falta zaizkio.",
    "Ao sistema do servidor de reserva fáltanlle correccións de seguridade.",
    "Al sistema del servidor de reserva li falten correccions de seguretat.",
    "Al sistema del servidor de reserva li falten correccions de seguretat.",
  ]);
});

it("says in every language which version did not work on the spare box and which one it runs", () => {
  const params = { toVersion: "1.3.0", runningVersion: "1.2.2" };
  const told = ["en", "es", "eu-ES", "gl-ES", "ca-ES", "ca-ES-valencia"].map((locale) =>
    alertMessage("spare.upgrade_failed", params, locale),
  );
  expect(told).toEqual([
    "The spare box could not be upgraded to Waitron 1.3.0. It still runs 1.2.2.",
    "El servidor de reserva no se ha podido actualizar a Waitron 1.3.0. Sigue con la versión 1.2.2.",
    "Ezin izan da ordezko Waitron zerbitzaria Waitron 1.3.0 bertsiora eguneratu. 1.2.2 bertsioarekin jarraitzen du.",
    "O servidor de reserva non se puido actualizar a Waitron 1.3.0. Segue coa versión 1.2.2.",
    "El servidor de reserva no s’ha pogut actualitzar a Waitron 1.3.0. Continua amb la versió 1.2.2.",
    "El servidor de reserva no s’ha pogut actualitzar a Waitron 1.3.0. Continua amb la versió 1.2.2.",
  ]);
});

describe("the box waiting for its start's time", () => {
  const WAITING_EN =
    "The box has not confirmed its time since it started, so it is not taking payments. It is waiting for tills or handhelds to connect and agree with its time (1 of 2 so far), and confirms by itself once two do or once its time service reaches a time server over the internet.";
  const SILENT_EN =
    "It cannot see its internet time, because the part of the box that reads it is not answering, so it waits like this at every start, and its clock cannot be corrected from Waitron until that part answers.";

  it("says what the box waits for, with the count, and adds why only when its host is silent", () => {
    expect(alertMessage("clock.unconfirmed", { agreed: 1, hostSilent: false }, "en")).toBe(
      WAITING_EN,
    );
    expect(alertMessage("clock.unconfirmed", { agreed: 1, hostSilent: true }, "en")).toBe(
      `${WAITING_EN} ${SILENT_EN}`,
    );
  });

  it("says the same in Spanish", () => {
    expect(alertMessage("clock.unconfirmed", { agreed: 0, hostSilent: true }, "es")).toBe(
      "El servidor no ha confirmado su hora desde que arrancó, así que no acepta cobros. Está esperando a que se conecten cajas o terminales y coincidan con su hora (0 de 2 por ahora), y la confirma por sí solo en cuanto lo hacen dos o en cuanto su servicio de hora contacta con un servidor de hora por internet. No puede ver su hora de internet porque la parte del servidor que la lee no responde, así que espera así en cada arranque, y su reloj no se puede corregir desde Waitron hasta que esa parte responda.",
    );
  });

  it("keeps the start's words for the start and for a cause it does not name", () => {
    for (const cause of ["start", "not_a_cause"])
      expect(alertMessage("clock.unconfirmed", { agreed: 1, hostSilent: true, cause }, "en")).toBe(
        `${WAITING_EN} ${SILENT_EN}`,
      );
  });

  it("says the clock jumped when that is why it waits, never that it waits at every start", () => {
    const JUMPED_EN =
      "The box's clock jumped and it cannot check the time over the internet, so it is not taking payments. It is waiting for tills or handhelds to connect and agree with its time (1 of 2 so far), and confirms by itself once two do or once its time service reaches a time server over the internet.";
    const params = { agreed: 1, cause: "clock_jumped" };
    expect(alertMessage("clock.unconfirmed", { ...params, hostSilent: false }, "en")).toBe(
      JUMPED_EN,
    );
    expect(alertMessage("clock.unconfirmed", { ...params, hostSilent: true }, "en")).toBe(
      `${JUMPED_EN} It cannot see its internet time, because the part of the box that reads it is not answering, and its clock cannot be corrected from Waitron until that part answers.`,
    );
  });

  it("says the clock jumped in Spanish", () => {
    const JUMPED_ES =
      "El reloj del servidor ha saltado y no puede comprobar la hora por internet, así que no acepta cobros. Está esperando a que se conecten cajas o terminales y coincidan con su hora (0 de 2 por ahora), y la confirma por sí solo en cuanto lo hacen dos o en cuanto su servicio de hora contacta con un servidor de hora por internet.";
    const params = { agreed: 0, cause: "clock_jumped" };
    expect(alertMessage("clock.unconfirmed", { ...params, hostSilent: false }, "es")).toBe(
      JUMPED_ES,
    );
    expect(alertMessage("clock.unconfirmed", { ...params, hostSilent: true }, "es")).toBe(
      `${JUMPED_ES} No puede ver su hora de internet porque la parte del servidor que la lee no responde, y su reloj no se puede corregir desde Waitron hasta que esa parte responda.`,
    );
  });

  it("says the tax agency refused a sale dated in the future, with its date, and never offers devices", () => {
    const REFUSED_EN =
      "The tax agency refused a sale dated 2 Nov 2026 because that date was in the future when it was sent, so the box has stopped taking payments until its time is checked.";
    const params = { agreed: 2, cause: "future_date_refused", refusedOn: "2026-11-02" };
    expect(alertMessage("clock.unconfirmed", { ...params, hostSilent: false }, "en")).toBe(
      REFUSED_EN,
    );
    expect(alertMessage("clock.unconfirmed", { ...params, hostSilent: true }, "en")).toBe(
      `${REFUSED_EN} It cannot see its internet time, because the part of the box that reads it is not answering, and its clock cannot be corrected from Waitron until that part answers.`,
    );
  });

  it.each([
    [
      "en",
      "This version of Waitron has a new software producer, so the box opens a new fiscal installation, with new invoice numbers, as soon as its time is confirmed. Until then it is not taking payments. It confirms by itself once its time service reaches a time server over the internet; tills and handhelds agreeing with its time are not enough for this.",
      "It cannot see its internet time, because the part of the box that reads it is not answering, and its clock cannot be corrected from Waitron until that part answers.",
    ],
    [
      "es",
      "Esta versión de Waitron tiene un productor del software nuevo, así que el servidor abre una nueva instalación fiscal, con una numeración de facturas nueva, en cuanto se confirme su hora. Hasta entonces no acepta cobros. La confirma por sí solo en cuanto su servicio de hora contacta con un servidor de hora por internet; para esto no basta con que las cajas o terminales coincidan con su hora.",
      "No puede ver su hora de internet porque la parte del servidor que la lee no responde, y su reloj no se puede corregir desde Waitron hasta que esa parte responda.",
    ],
  ])(
    "says the box waits to open a new fiscal installation, with no device count, in %s",
    (locale, line, silent) => {
      const params = { agreed: 1, cause: "identity_change" };
      expect(alertMessage("clock.unconfirmed", { ...params, hostSilent: false }, locale)).toBe(
        line,
      );
      expect(alertMessage("clock.unconfirmed", { ...params, hostSilent: true }, locale)).toBe(
        `${line} ${silent}`,
      );
    },
  );

  it("says the tax agency refused a sale dated in the future in Spanish", () => {
    const REFUSED_ES =
      "Hacienda rechazó una venta con fecha 2 nov 2026 porque esa fecha era futura cuando se envió, así que el servidor ha dejado de aceptar cobros hasta que se compruebe su hora.";
    const params = { agreed: 2, cause: "future_date_refused", refusedOn: "2026-11-02" };
    expect(alertMessage("clock.unconfirmed", { ...params, hostSilent: false }, "es")).toBe(
      REFUSED_ES,
    );
    expect(alertMessage("clock.unconfirmed", { ...params, hostSilent: true }, "es")).toBe(
      `${REFUSED_ES} No puede ver su hora de internet porque la parte del servidor que la lee no responde, y su reloj no se puede corregir desde Waitron hasta que esa parte responda.`,
    );
  });
});

it.each(["ca-ES", "ca-ES-valencia"] as const)(
  "distinguishes why payments wait and when the time service is silent in %s",
  (locale) => {
    const reasons = ALERT_WORDS.clock_unconfirmed!;
    const supplements = ALERT_WORDS.clock_unconfirmed_host_silent!;
    const startSupplement = supplements.otherwise[locale] ?? supplements.otherwise["ca-ES"];
    const laterSupplement =
      supplements.words.clock_jumped![locale] ?? supplements.words.clock_jumped!["ca-ES"];
    const refusedOn = "2026-11-02";
    const date = formatAbsoluteDate(refusedOn, locale);
    const text = (cause: string, hostSilent: boolean) =>
      alertMessage("clock.unconfirmed", { cause, hostSilent, agreed: 1, refusedOn }, locale);

    expect(text("start", true)).not.toBe(
      alertMessage("clock.unconfirmed", { agreed: 1, hostSilent: true }, "en"),
    );
    expect(startSupplement).not.toBe(laterSupplement);
    expect(text("start", false)).not.toBe(text("clock_jumped", false));
    for (const cause of ["start", "clock_jumped", "future_date_refused", "identity_change"]) {
      const words = reasons.words[cause] ?? reasons.otherwise;
      const lead = (words[locale] ?? words["ca-ES"])
        ?.replace("{agreed}", "1")
        .replace("{refusedOn:date}", date);
      expect(text(cause, false)).toBe(lead);
      expect(text(cause, true)).toBe(
        `${lead} ${cause === "start" ? startSupplement : laterSupplement}`,
      );
    }
  },
);

it.each(["en", "es"])("explains affiliate rejection and refund uncertainty in %s", (locale) => {
  expect(hasAlertMessage("payment.affiliate_rejected")).toBe(true);
  const fallback = alertMessage("payment.affiliate_rejected", { paymentRef: "ref-key" }, locale);
  expect(fallback).toContain("ref-key");
  const refund = alertMessage(
    "payment.pending_outcome_unactionable",
    { paymentRef: "ref-refund", status: "refund_pending" },
    locale,
  );
  expect(refund).not.toContain("refund_pending");
  expect(refund).toContain(locale === "en" ? "there may be more" : "puede haber más");
  expect(refund).toContain("ref-refund");
  expect(refund).not.toMatch(/marked the payment as failed|marcado el pago como fallido/);
});

describe("regional backup and box alerts", () => {
  it.each(["ca-ES", "ca-ES-valencia"] as const)(
    "names the spare box in the copy delay in %s",
    (locale) => {
      expect(
        alertMessage(
          "backup.stream_behind",
          { toSpare: true, seconds: 70, phase: "upload" },
          locale,
        ),
      ).toBe(
        "La còpia al servidor de reserva porta 70 segons de retard mentre hi ha canvis pendents d’enviar al servidor de reserva. Les vendes continuen.",
      );
    },
  );

  it.each(["ca-ES", "ca-ES-valencia"] as const)("shows the backup room needed in %s", (locale) => {
    expect(
      alertMessage(
        "backup.run_stopped",
        {
          spaceLow: true,
          neededBytes: 2_500_000_000,
          availableBytes: 500_000_000,
        },
        locale,
      ),
    ).toBe(
      locale === "ca-ES"
        ? "L’última còpia de seguretat no s’ha desat perquè el disc d’aquest servidor és massa ple. A la còpia li calien 2,5 GB lliures al disc, però només n’hi havia 500 MB. Allibera espai al disc d’aquest servidor. Les còpies es reprendran automàticament a la pròxima hora programada."
        : "L’última còpia de seguretat no s’ha guardat perquè el disc d’este servidor està massa ple. A la còpia li calien 2,5 GB lliures al disc, però només n’hi havia 500 MB. Allibera espai al disc d’este servidor. Les còpies es reprendran automàticament a la pròxima hora programada.",
    );
  });

  it.each(["ca-ES", "ca-ES-valencia"] as const)("names missing recovery files in %s", (locale) => {
    expect(
      alertMessage("backup.run_stopped", { errorCode: "recovery.state_incomplete" }, locale),
    ).toContain("Falten fitxers del servidor que tota còpia ha d’incloure.");
  });

  it.each([
    ["backup.run_stopped", {}, /Esta còpia no s’ha guardat en cap destinació/],
    ["backup.disabled", {}, /No es guarda cap còpia de les teues dades/],
    ["backup.disabled", { toSpare: true }, /No es guarda cap còpia al dia de les teues dades/],
    [
      "backup.sealed_state_failed",
      {},
      /Este servidor no ha pogut guardar les seues claus.*automàticament/,
    ],
    ["storage.space_low", { freeBytes: 500_000_000 }, /no es podrà guardar res/],
    ["storage.disk_full", {}, /no es pot guardar res/],
    ["backup.stream_refused", { reason: "pointer_changed" }, /haja guardat un fitxer/],
  ] as const)("uses Valencian backup wording for %s with %j", (code, params, phrase) => {
    expect(alertMessage(code, params, "ca-ES-valencia")).toMatch(phrase);
  });

  it.each(["ca-ES", "ca-ES-valencia"] as const)(
    "shows the removed archive dates in %s",
    (locale) => {
      const date = "2026-11-02";
      expect(alertMessage("backup.archives_deleted", { count: 1, date }, locale)).toBe(
        "Poc espai al disc: el servidor ha esborrat la còpia de seguretat més antiga (2 de nov. 2026).",
      );
      expect(
        alertMessage(
          "backup.archives_deleted",
          {
            count: 3,
            date,
            lastDate: "2026-11-09",
            severalDays: true,
          },
          locale,
        ),
      ).toBe(
        "Poc espai al disc: el servidor ha esborrat les 3 còpies més antigues (entre 2 de nov. 2026 i 9 de nov. 2026).",
      );
    },
  );

  it.each([
    ["ca-ES", "aquest"],
    ["ca-ES-valencia", "este"],
  ] as const)("names the backup location controls in %s", (locale, thisBox) => {
    const params = { reason: "pointer_changed" };
    const location = alertMessage("backup.stream_refused", params, locale);
    expect(location).toContain(t("backup.front.change_location", locale));
    expect(location).toContain(`Si ${thisBox} servidor`);
    const standby = alertMessage("backup.stream_refused", { ...params, toSpare: true }, locale);
    expect(standby).toContain(
      locale === "ca-ES"
        ? "Aquest servidor ha deixat de copiar"
        : "Este servidor ha deixat de copiar",
    );
    expect(standby).toContain(
      locale === "ca-ES"
        ? "Pot ser que un altre servidor hagi desat un fitxer al servidor de reserva."
        : "Pot ser que un altre servidor haja guardat un fitxer al servidor de reserva.",
    );
    expect(standby).not.toContain(t("backup.front.change_location", locale));
  });

  it.each([
    [
      "ca-ES",
      "La còpia en directe està aturada. Els canvis nous no s’estan desant a la ubicació de la còpia de seguretat, però pots continuar venent.",
    ],
    [
      "ca-ES-valencia",
      "La còpia en directe està parada. Els canvis nous no s’estan guardant a la ubicació de la còpia de seguretat, però pots continuar venent.",
    ],
  ] as const)("adds a stopped-copy reason only when known in %s", (locale, lead) => {
    expect(alertMessage("backup.stream_stopped", { reason: "start_failed" }, locale)).toBe(
      `${lead} No s’ha pogut iniciar la còpia en directe. Reprèn les còpies en directe amb «Torna a iniciar la còpia», a Còpies de seguretat.`,
    );
    expect(alertMessage("backup.stream_stopped", { reason: "unknown" }, locale)).toBe(lead);
  });

  it.each(["ca-ES", "ca-ES-valencia"] as const)("names the disk space page in %s", (locale) => {
    expect(alertMessage("storage.space_low", { freeBytes: 500_000_000 }, locale)).toContain(
      t("nav.box_status", locale),
    );
  });
});

describe("refusals that name a way out the product already has", () => {
  it.each([
    [
      "en",
      "en-GB",
      /install|support|manager/i,
      "If another box replaced this one, switch this box off.",
    ],
    [
      "es",
      "es-ES",
      /instal|soporte|encargad|gerente/i,
      "Si otro servidor sustituyó a este, apaga este servidor.",
    ],
  ] as const)(
    "explains a refused copy restart and keeps the alert's replacement warning in %s",
    (lang, locale, elsewhere, switchOff) => {
      const refusal = codeMessage("backup.stream_held_by_another_box", locale);
      const hiddenActions =
        lang === "en"
          ? /Save and turn on|Restart the box/
          : /Guardar y activar|Reiniciar el servidor/;
      const disputedBucket = alertMessage(
        "backup.stream_refused",
        { reason: "pointer_changed" },
        lang,
      );
      expect(disputedBucket).not.toMatch(hiddenActions);
      expect(refusal).not.toMatch(hiddenActions);
      expect(refusal).toBe(
        lang === "en"
          ? "Another box may be writing the copy, so this box refused to try again."
          : "Puede que otro servidor esté guardando la copia, así que este servidor no ha vuelto a intentarlo.",
      );
      const alert = alertMessage("backup.stream_refused", {}, lang);
      expect(alert.endsWith(switchOff)).toBe(true);
      expect(alert).not.toMatch(elsewhere);
    },
  );

  it.each([
    [
      "en",
      "Live backups haven't started because this box didn't finish its setup after the restore. You can keep selling. Restart this box from Box status to try again.",
    ],
    [
      "es",
      "Las copias en directo no se han iniciado porque este servidor no ha terminado su configuración después de la restauración. Puedes seguir vendiendo. Reinicia este servidor desde Estado del servidor para volver a intentarlo.",
    ],
  ] as const)("says what a failed start after a restore affects in %s", (lang, message) => {
    expect(alertMessage("restore.first_start_failed", {}, lang)).toBe(message);
  });

  it.each([
    ["en", "en-GB", /install|support|manager/i, "Do not charge the card again."],
    ["es", "es-ES", /instal|soporte|encargad|gerente/i, "No vuelvas a cobrar la tarjeta."],
    ["ca-ES", "ca-ES", undefined, "No tornis a cobrar la targeta."],
    ["ca-ES-valencia", "ca-ES-valencia", undefined, "No tornes a cobrar la targeta."],
    ["gl-ES", "gl-ES", undefined, "Non volvas cobrar na tarxeta."],
  ] as const)(
    "uses the payment check labels and warns against a second charge in %s",
    (lang, locale, elsewhere, noSecondCharge) => {
      const text = alertMessage("payment.bill_settle_failed", { amount: "12.00" }, lang);
      for (const label of [
        "nav.check_card_payments",
        "payments.bill.heading",
        "payments.bill.check",
        "nav.group.reports",
      ] as const) {
        expect(text, label).toContain(t(label, locale));
      }
      expect(text).toContain(noSecondCharge);
      if (lang === "ca-ES" || lang === "ca-ES-valencia" || lang === "gl-ES") {
        const messages = [
          alertMessage("payment.pending_outcome_unactionable", { paymentRef: "payment-1" }, lang),
          alertMessage("payment.reconcile_held", { count: 1 }, lang),
          alertMessage("payment.reconcile_held", { count: 2 }, lang),
        ];
        for (const message of messages) {
          for (const label of ["payments.checks_title", "nav.group.reports"] as const) {
            expect(message, label).toContain(t(label, locale));
          }
        }
        return;
      }
      expect(text).toContain(
        lang === "en"
          ? "If recording keeps failing, this is a fault"
          : "Si el registro sigue fallando, es un fallo",
      );
      expect(text).toContain(
        lang === "en"
          ? "Keep the order and payment details"
          : "Conserva los datos del pedido y del cobro",
      );
      expect(text).not.toMatch(elsewhere);
    },
  );

  it("uses the Valencian verb form for a card amount mismatch", () => {
    expect(alertMessage("payment.capture_mismatch", {}, "ca-ES")).toBe(
      "L’import de la targeta no coincideix.",
    );
    expect(alertMessage("payment.capture_mismatch", {}, "ca-ES-valencia")).toBe(
      "L’import de la targeta no coincidix.",
    );
  });

  it("uses Valencian wording for a payment without a recorded match", () => {
    expect(
      alertMessage("payment.reconcile_missing_local", { count: 2 }, "ca-ES-valencia"),
    ).toContain("sense cap pagament completat que hi corresponga ací");
  });

  it("inherits Catalan for the Valencian SumUp partner key alert", () => {
    expect(
      alertMessage("payment.affiliate_rejected", { paymentRef: "ref-key" }, "ca-ES-valencia"),
    ).toBe(
      "SumUp ha rebutjat la clau de soci de Waitron per al pagament ref-key. Waitron ho ha tornat a intentar sense la clau.",
    );
  });

  it.each([
    [
      "en",
      /install|support|manager/i,
      {
        "chain.verification_failed":
          "The new record was still written, and sales and sending to the tax agency (AEAT) carry on.",
        "fiscal.respuesta_descuadrada":
          "put each record back to be sent again. The records sent and AEAT's lines are on Fiscal filing.",
        "fiscal.record_flagged":
          "It is sent to AEAT like any other record; the invoice and the fields involved are on Fiscal filing.",
        "fiscal.record_totals_disagree": "The tax agency accepts it, but check that sale's prices.",
        "fiscal.environment_mismatch":
          "but this box sends to preproduction. That record and the later ones on its chain are kept on this box and not sent; sales carry on.",
        "fiscal.environment_unknown":
          "That record and the later ones on its chain are kept on this box and not sent; sales carry on.",
        "fiscal.reconcile_no_trace":
          "Waitron has already queued it to be sent once more, so it will not send it again by itself; it asks AEAT about it again every day.",
        "fiscal.reconcile_drift_anulada":
          "Waitron leaves its own record of the invoice as it is and asks AEAT about it again every day.",
      },
    ],
    [
      "es",
      /instal|soporte|encargad|gerente/i,
      {
        "chain.verification_failed":
          "El registro nuevo se ha escrito igualmente, y las ventas y los envíos a la AEAT continúan.",
        "fiscal.respuesta_descuadrada":
          "ha vuelto a dejar cada registro pendiente de enviar. Los registros enviados y las líneas de la AEAT están en Remisión a la AEAT.",
        "fiscal.record_flagged":
          "Se envía a la AEAT como cualquier otro; la factura y los campos afectados están en Remisión a la AEAT.",
        "fiscal.record_totals_disagree": "La AEAT la acepta, pero revisa los precios de esa venta.",
        "fiscal.environment_mismatch":
          "pero este servidor envía a preproducción. Ese registro y los posteriores de su cadena se guardan en este servidor y no se envían; las ventas continúan.",
        "fiscal.environment_unknown":
          "Ese registro y los posteriores de su cadena se guardan en este servidor y no se envían; las ventas continúan.",
        "fiscal.reconcile_no_trace":
          "Waitron ya la ha vuelto a poner en cola para enviarla una vez más, así que no la volverá a enviar por su cuenta; cada día vuelve a consultarla a la AEAT.",
        "fiscal.reconcile_drift_anulada":
          "Waitron deja su propio registro de la factura tal como está y cada día vuelve a consultarla a la AEAT.",
      },
    ],
    ...(["ca-ES", "ca-ES-valencia"] as const).map(
      (lang) =>
        [
          lang,
          /instal|suport|responsable/i,
          {
            "fiscal.respuesta_descuadrada":
              "No s’ha aplicat cap resposta. Els registres tornen a estar pendents d’enviament.",
            "fiscal.record_flagged": "S’envia a l’AEAT com qualsevol altre registre.",
            "fiscal.record_totals_disagree": "L’AEAT l’accepta, però revisa els preus de la venda.",
            "fiscal.environment_mismatch":
              "producció de l’AEAT, però el servidor envia els registres al de preproducció.",
            "fiscal.environment_unknown":
              "El servidor conserva el registre i els posteriors de la mateixa cadena sense enviar-los. Les vendes continuen.",
            "fiscal.reconcile_no_trace": `S’ha enviat la factura T1/9, però l’Agència Tributària (AEAT) no en té constància. Waitron ja l’ha posada ${lang === "ca-ES" ? "a" : "en"} la cua per a un únic reenviament. No la tornarà a enviar automàticament. Cada dia en consulta l’estat a l’AEAT.`,
            "fiscal.reconcile_drift_anulada":
              "Waitron manté el registre sense canvis i cada dia en consulta l’estat a l’AEAT.",
            "chain.verification_failed":
              "El registre nou s’ha escrit igualment. Les vendes i els enviaments a l’AEAT continuen. Deixa el servidor en funcionament i anota quan ha aparegut l’avís.",
          },
        ] as const,
    ),
  ] as const)(
    "tells %s readers of each fiscal record alert what Waitron does with the record, and sends nobody elsewhere",
    (lang, elsewhere, sentences) => {
      const params = {
        numSerieFactura: "T1/9",
        recordEnvironment: "production",
        hostEnvironment: "preproduction",
      };
      for (const [code, sentence] of Object.entries(sentences)) {
        const text = alertMessage(code, params, lang);
        expect(text, code).toContain(sentence);
        expect(text, code).not.toMatch(elsewhere);
      }
    },
  );
});

it.each([
  [
    "en",
    "The box could not open its new fiscal installation for the new software producer, so it is not taking payments. It keeps trying.",
  ],
  [
    "es",
    "El servidor no ha podido abrir su nueva instalación fiscal para el productor del software nuevo, así que no acepta cobros. Lo sigue intentando.",
  ],
  [
    "ca-ES",
    "El servidor no ha pogut obrir la nova instal·lació fiscal del nou productor del programari. Els cobraments estan en espera. Ho continua intentant.",
  ],
  [
    "ca-ES-valencia",
    "El servidor no ha pogut obrir la nova instal·lació fiscal del nou productor del programari. Els cobraments estan en espera. Ho continua intentant.",
  ],
] as const)("reports the producer installation failure and retry in %s", (locale, words) => {
  expect(alertMessage("sif.identity_change_blocked", {}, locale)).toBe(words);
});

it.each([
  ["ca-ES", "Faltava una protecció dels registres i s’ha restablert."],
  ["ca-ES-valencia", "Faltava una protecció dels registres i s’ha restablit."],
] as const)("reports restored record protection in %s", (locale, words) => {
  expect(alertMessage("append_only.triggers_restored", {}, locale)).toBe(words);
});

it("reports faulty restored invoice records in Valencian with the Catalan sentence", () => {
  expect(alertMessage("chain.restored_records_faulty", {}, "ca-ES-valencia")).toBe(
    "Waitron ha comprovat els registres de facturació recuperats en la restauració i ha trobat un problema.",
  );
});

describe("a money back left unfinished", () => {
  it("says how much went back and how to finish it on a till", () => {
    const params = { correctionId: "c1", saleId: "s1", moneyBack: "24.20" };
    expect(alertMessage("invoice_correction.unfinished", params, "en")).toBe(
      "€24.20 was refunded to a customer over an hour ago, but that refund is not finished, so nothing has been issued for it. On a till, open Bills, choose the refund under Open: refund the rest, or press Stop here or Finish. If none of these can be pressed, follow what it says, then press Check again there. Later checks do not add to this alert while it is open, so there may be more.",
    );
    expect(alertMessage("invoice_correction.unfinished", params, "es")).toBe(
      "Hace más de una hora se devolvieron 24,20 € a un cliente, pero esa devolución no está terminada, así que no se ha emitido el documento de esa devolución. En una caja, abre Cuentas, elige la devolución en Abiertas: devuelve el resto, o pulsa Parar aquí o Terminar. Si no se puede pulsar ninguna de estas opciones, sigue lo que indica y pulsa allí Comprobar de nuevo. Mientras esta alerta esté abierta, las comprobaciones posteriores no la amplían, así que puede haber más.",
    );
  });
});

describe("a correction whose automatic filing was refused", () => {
  it("reports the failed correction for a tip alone without claiming a refund", () => {
    expect(alertMessage("invoice_correction.filing_refused", { moneyBack: "0.00" }, "en")).toBe(
      "The correction could not be issued.",
    );
  });

  it("says how much went back, without the refusal's code, and what to press whether or not Finish is offered", () => {
    const params = {
      correctionId: "c1",
      saleId: "s1",
      moneyBack: "24.20",
      refusal: "authorization.not_permitted",
    };
    expect(alertMessage("invoice_correction.filing_refused", params, "en")).toBe(
      "€24.20 was refunded to a customer, but the document for it could not be issued. Do not refund it again. On a till, open Bills, choose the refund under Open. If it offers Finish, press it. If not, follow what it says, then press Check again there. Later checks do not add to this alert while it is open, so there may be more.",
    );
    expect(alertMessage("invoice_correction.filing_refused", params, "es")).toBe(
      "Se devolvieron 24,20 € a un cliente, pero no se ha podido emitir el documento de esa devolución. No vuelvas a devolver el dinero. En una caja, abre Cuentas, elige la devolución en Abiertas. Si ofrece Terminar, púlsalo. Si no, sigue lo que indica y pulsa allí Comprobar de nuevo. Mientras esta alerta esté abierta, las comprobaciones posteriores no la amplían, así que puede haber más.",
    );
  });
});

it.each([
  [
    "payment.reconcile_unsettled",
    "not confirmed in the card provider's records",
    "no constan en los registros del proveedor",
  ],
  ["payment.reconcile_lost_settlement", "never finished here", "aquí no se completaron"],
  [
    "payment.reconcile_orphan",
    "may not be refunded automatically",
    "pueden no devolverse automáticamente",
  ],
  [
    "payment.reconcile_missing_local",
    "no matching completed payment here",
    "sin un pago completado correspondiente aquí",
  ],
  [
    "payment.reconcile_drift",
    "different amount in the card provider's records",
    "importe distinto en los registros del proveedor",
  ],
  [
    "payment.reconcile_held",
    "different amount in the card provider's records",
    "importe distinto en los registros del proveedor",
  ],
])("describes provider-record finding %s without asserting a bank payout", (code, en, es) => {
  expect(alertMessage(code, { count: 2 }, "en")).toContain(en);
  expect(alertMessage(code, { count: 2 }, "es")).toContain(es);
});

it("uses singular wording when one card payment is held", () => {
  expect(alertMessage("payment.reconcile_held", { count: 1 }, "en")).toContain(
    "1 card payment for a closed order has a different amount",
  );
  expect(alertMessage("payment.reconcile_held", { count: 1 }, "es")).toContain(
    "1 pago con tarjeta de un pedido cerrado tiene un importe distinto",
  );
});

it("names the payment audit without asserting a bank payout", () => {
  expect(alertMessage("job.failing", { job: "payments.reconcile" }, "en")).toContain(
    "checking card provider records",
  );
  expect(alertMessage("job.failing", { job: "payments.reconcile" }, "es")).toContain(
    "los registros del proveedor de pagos",
  );
});

it("names the actual pending phase and the two clocks in both languages", () => {
  for (const locale of ["en", "es"] as const) {
    const apply = alertMessage(
      "backup.stream_behind",
      { seconds: 80, phase: "apply", toSpare: true },
      locale,
    );
    expect(apply).toContain(
      locale === "en"
        ? "received changes wait to be applied"
        : "hay cambios recibidos pendientes de aplicar",
    );
    expect(apply).toContain("80");
    const device = alertMessage(
      "clock.peer_disagrees",
      { peer: false, differenceMs: 20000 },
      locale,
    );
    const peer = alertMessage("clock.peer_disagrees", { peer: true, differenceMs: 20000 }, locale);
    expect(device).toContain(
      locale === "en" ? "connected device's clock" : "reloj de un dispositivo conectado",
    );
    expect(peer).toContain(locale === "en" ? "spare box's clock" : "reloj del servidor de reserva");
    for (const message of [device, peer]) {
      expect(message).toContain(locale === "en" ? "this box's clock" : "reloj de este servidor");
      expect(message).toContain(locale === "en" ? "20 seconds" : "20 segundos");
    }
  }
});

it.each([
  ["en-GB", "Device “Terrace handheld” battery is low (10%). Charge it."],
  ["es-ES", "La batería del dispositivo «Terrace handheld» está baja (10\u00a0%). Cárgalo."],
  ["ca-ES", "Queda poca bateria al dispositiu «Terrace handheld» (10\u00a0%). Carrega’l."],
  ["ca-ES-valencia", "Queda poca bateria al dispositiu «Terrace handheld» (10\u00a0%). Carrega’l."],
])("names the low-battery device, percent and action (%s)", (locale, expected) => {
  expect(
    alertMessage("device.battery_low", { device: "Terrace handheld", percent: 10 }, locale),
  ).toBe(expected);
});

const catalanReaderAlerts = [
  "Queda poca bateria al lector de targetes «Terrace reader» (12\u00a0%). Carrega’l per evitar interrupcions a la caixa.",
  "Waitron no ha pogut comprovar el lector de targetes «Terrace reader».",
  "«Terrace reader» està sense connexió.",
];

it.each([
  [
    "en-GB",
    [
      "Card reader “Terrace reader” battery is low (12%). Charge it to avoid interruptions at the till.",
      "Waitron could not check card reader “Terrace reader”.",
      "“Terrace reader” is offline.",
    ],
  ],
  [
    "es-ES",
    [
      "La batería del lector de tarjetas «Terrace reader» está baja (12\u00a0%). Cárgalo para evitar interrupciones en la caja.",
      "Waitron no ha podido comprobar el lector de tarjetas «Terrace reader».",
      "«Terrace reader» está sin conexión.",
    ],
  ],
  ["ca-ES", catalanReaderAlerts],
  [
    "ca-ES-valencia",
    [
      "Queda poca bateria al lector de targetes «Terrace reader» (12\u00a0%). Carrega’l per a evitar interrupcions en la caixa.",
      ...catalanReaderAlerts.slice(1),
    ],
  ],
])(
  "names the reader and distinguishes low battery, failed checks and offline in %s",
  (locale, expected) => {
    const params = { reader: "Terrace reader", percent: 12 };
    const codes = ["reader.battery_low", "reader.status_unavailable", "reader.offline"];
    expect(codes.map((code) => alertMessage(code, params, locale))).toEqual(expected);
  },
);

it.each(["en", "es", "ca-ES", "ca-ES-valencia", "eu-ES", "gl-ES"])(
  "names AEAT's code, and not the certificate, when AEAT's own fault keeps a record waiting (%s)",
  (locale) => {
    const params = { count: 1, hours: 7, faulted: true, codigo: "1243" };
    const text = alertMessage("fiscal.submission_delayed", params, locale);
    expect(text).toMatch(/\b1243\b.*\b7\b.*\b1\b/);
    expect(text).not.toMatch(/certifi|ziurtagiri/i);
  },
);

it.each(["en", "es", "ca-ES", "ca-ES-valencia", "eu-ES", "gl-ES"])(
  "names AEAT's code and words, and not the certificate, when AEAT refused a whole sending (%s)",
  (locale) => {
    const refusal = { refused: true, codigo: "4107", mensaje: "El NIF no está identificado." };
    const params = { count: 3, hours: 0, ...refusal };
    const text = alertMessage("fiscal.submission_delayed", params, locale);
    expect(text).toMatch(/[“«]El NIF no está identificado\.[”»].*\b4107\b.*\b3\b/);
    expect(text).not.toMatch(/certifi|ziurtagiri/i);
    const one = alertMessage("fiscal.submission_delayed", { ...params, count: 1 }, locale);
    expect(one).toBe(text.replace("3", "1"));
  },
);

it("shows the differing-records words, and the missing-records words when recordsMissing is true", () => {
  const params = { nodeId: "old-box", orderId: "order-1" };
  expect(alertMessage("chain.set_aside_on_reset", { ...params, recordsMissing: false }, "en")).toBe(
    "The old main box holds invoice records or working hours that differ from this box's, so it was told to set its databases aside when it wipes, instead of deleting them. Keep that box rather than throwing it away. After the wipe, its data can no longer be downloaded from its page.",
  );
  expect(alertMessage("chain.set_aside_on_reset", { ...params, recordsMissing: false }, "es")).toBe(
    "El servidor principal anterior tiene registros de facturación u horas trabajadas que difieren de los de este servidor, así que se le ha indicado que, al borrarse, aparte sus bases de datos en lugar de eliminarlas. Conserva ese servidor en lugar de deshacerte de él. Después del borrado, ya no se pueden descargar sus datos desde su página.",
  );
  expect(alertMessage("chain.set_aside_on_reset", { ...params, recordsMissing: true }, "en")).toBe(
    "The old main box holds invoice records or working hours that this box does not have, so it was told to set its databases aside when it wipes itself, instead of deleting them. They stay on that box but are no longer used; its local backups are removed. Keep that box rather than throwing it away. After the wipe, its data can no longer be downloaded from its page.",
  );
  expect(alertMessage("chain.set_aside_on_reset", { ...params, recordsMissing: true }, "es")).toBe(
    "El servidor principal anterior tiene registros de facturación u horas trabajadas que este servidor no tiene, así que se le ha indicado que, al borrarse, aparte sus bases de datos en lugar de eliminarlas. Se quedan en ese servidor, pero ya no se usan; sus copias de seguridad locales se eliminan. Conserva ese servidor en lugar de deshacerte de él. Después del borrado, ya no se pueden descargar sus datos desde su página.",
  );
});

describe("fiscal.certificate_not_accepted", () => {
  it("names the day AEAT refused the installed certificate, in English and Spanish", () => {
    const params = { date: "2026-10-25" };
    expect(alertMessage("fiscal.certificate_not_accepted", params, "en")).toBe(
      "AEAT did not accept the installed AEAT certificate on 25 Oct 2026. Sales continue, but fiscal records wait. Install a new one in Venue settings.",
    );
    expect(alertMessage("fiscal.certificate_not_accepted", params, "es")).toBe(
      "La AEAT no aceptó el certificado de la AEAT instalado el 25 oct 2026. Las ventas continúan, pero los registros fiscales esperan. Instala uno nuevo en Ajustes del local.",
    );
  });
});

it.each(["en", "es"] as const)("explains filing refusals in %s", (lang) => {
  expect(alertMessage("fiscal.taxpayer_domicile_missing", {}, lang)).toMatch(
    /(registered address is missing|falta el domicilio fiscal del negocio)\.$/,
  );
  expect(alertMessage("fiscal.record_already_corrected", {}, lang)).toMatch(
    /(already has a correction|ya tiene una subsanación)\.$/,
  );
});

it("names both filing services in Galician when the box sends to production", () => {
  expect(
    alertMessage(
      "fiscal.environment_mismatch",
      { recordEnvironment: "preproduction", hostEnvironment: "production" },
      "gl-ES",
    ),
  ).toContain(
    "servizo de preprodución da Axencia Tributaria, pero este servidor envía a produción",
  );
});

describe.each(["ca-ES", "ca-ES-valencia"] as const)("filing and handover in %s", (lang) => {
  const valencia = lang === "ca-ES-valencia";
  const here = valencia ? "este" : "aquest";
  it("distinguishes different records from missing ones and explains what survives the wipe", () => {
    const start =
      "El servidor principal anterior té registres de facturació o hores treballades que";
    const instruction = valencia
      ? "Se li ha indicat que, quan s’esborre, aparte les seues bases de dades en lloc d’eliminar-les."
      : "Se li ha indicat que, quan s’esborri, aparti les seves bases de dades en lloc d’eliminar-les.";
    const end = `Conserva aquell servidor. Després de l’esborrament ja no podràs descarregar les dades des de la ${valencia ? "seua" : "seva"} pàgina.`;
    const differ = valencia ? "coincidixen" : "coincideixen";
    expect(alertMessage("chain.set_aside_on_reset", {}, lang)).toBe(
      `${start} no ${differ} amb els d’${here} servidor. ${instruction} ${end}`,
    );
    expect(alertMessage("chain.set_aside_on_reset", { recordsMissing: true }, lang)).toBe(
      `${start} ${here} servidor no té. ${instruction} Es queden en aquell servidor, però es deixen de fer servir i se n’eliminen les còpies de seguretat locals. ${end}`,
    );
  });
  it.each([0, 1, 3])("uses the right record count and days to expiry for %i", (count) => {
    const records = count === 1 ? "1 registre fiscal" : `${count} registres fiscals`;
    const delayed = alertMessage("fiscal.submission_delayed", { count, hours: 7 }, lang);
    expect(delayed).toContain(records);
    expect(delayed).toContain("7 hores");
    const expiry = alertMessage(
      "fiscal.certificate_expiring",
      { days: count, date: "2026-12-31" },
      lang,
    );
    expect(expiry).toContain(
      `${valencia ? "d’ací" : "d’aquí"} a ${count === 1 ? "1 dia" : `${count} dies`}`,
    );
    expect(expiry).toContain("31 de des. 2026");
    expect(expiry).toContain("«Ajustos del local»");
  });
  it("shows agency replies, missing values and cancellation outcomes", () => {
    expect(
      alertMessage("fiscal.aceptado_con_errores", { mensaje: "X42", codigo: null }, lang),
    ).toContain("X42 (codi —)");
    expect(
      alertMessage("fiscal.estado_desconocido", { mensaje: null, codigo: 123 }, lang),
    ).toContain("— (codi 123)");
    expect(alertMessage("fiscal.duplicado_anulado", {}, lang)).toContain("anul·lat");
    expect(alertMessage("fiscal.anulacion_retenida", {}, lang)).toContain("No s’ha enviat");
    expect(
      alertMessage("fiscal.reconcile_drift_errores", { numSerieFactura: "T1/9" }, lang),
    ).toContain("T1/9 com a acceptada amb errors");
  });
  it("points at the till actions and warns against refunding twice", () => {
    for (const code of ["invoice_correction.unfinished", "invoice_correction.filing_refused"]) {
      const text = alertMessage(code, { moneyBack: "24.20" }, lang);
      expect(text).toContain("24,20 €");
      expect(text).toContain("«Comptes»");
      expect(text).toContain("«Comprova-ho de nou»");
      expect(text).toContain("Pot haver-n’hi més.");
      if (code.endsWith("unfinished"))
        expect(text).toContain(valencia ? "«Para ací»" : "«Atura’t aquí»");
      else
        expect(text).toContain(
          valencia ? "No tornes a retornar els diners" : "No tornis a retornar els diners",
        );
    }
    const held = { invoice: "R1A/3", printer: "Office", hold: "paper_out", corrective: true };
    expect(alertMessage("invoice_delivery.queued_behind_hold", held, lang)).toContain("«Comptes»");
  });
});

it.each([
  ["gl-ES", "«Contas»"],
  ["eu-ES", "«Kontuak»"],
])("names Bills in %s refund and print alerts", (locale, label) => {
  for (const code of ["invoice_correction.unfinished", "invoice_correction.filing_refused"]) {
    expect(alertMessage(code, { moneyBack: "24.20" }, locale)).toContain(label);
  }
  for (const kind of ["corrective", "replacement", "cancellation"]) {
    const params = { invoice: "R1A/3", printer: "Office", hold: "paper_out", [kind]: true };
    expect(alertMessage("invoice_delivery.queued_behind_hold", params, locale)).toContain(label);
  }
});

it.each(["ca-ES", "ca-ES-valencia"])("names the encrypted copy in a failed job (%s)", (locale) => {
  expect(alertMessage("job.failing", { job: "backups.sealed_state" }, locale)).toContain(
    "còpia xifrada de les claus del servidor",
  );
  expect(alertMessage("job.failing", { job: "unknown" }, locale)).toContain("nom no disponible");
});

it("keeps Valencian invoice and printer wording together", () => {
  const params = { invoice: "F1/3", printer: "Office", hold: "output_full" };
  const locale = "ca-ES-valencia";
  expect(alertMessage("invoice_delivery.failed", params, locale)).toContain("s’ha imprés");
  expect(alertMessage("invoice_delivery.uncertain", params, locale)).toContain("no haja arribat");
  expect(alertMessage("invoice_delivery.held", params, locale)).toContain("safata d’eixida");
});

it("names the document whose payment was over-refunded", () => {
  const message = (receipt = false) =>
    alertMessage("bill.excess_refund", { invoice: "A/12", amount: "10.00", receipt }, "en");
  const start = "€10.00 too much was refunded on a payment for";
  expect(message()).toBe(`${start} invoice A/12.`);
  expect(message(true)).toBe(`${start} receipt A/12.`);
});

it("names the sale corrected on more than one box", () => {
  const code = "bill.corrected_twice";
  const rest = "A/12 was corrected on more than one box.";
  expect(alertMessage(code, { invoice: "A/12" }, "en")).toBe(`The sale on invoice ${rest}`);
  expect(alertMessage(code, { invoice: "A/12", receipt: true }, "en")).toBe(
    `The sale on receipt ${rest}`,
  );
});

it.each([
  ["invoiceReceipt", "invoices F/1 and NX/1 for receipt"],
  ["invoiceInvoice", "invoices F/1 and NX/1 for invoice"],
  ["replaceReceipt", "corrections F/1 and NX/1 to replace receipt"],
  ["replaceInvoice", "corrections F/1 and NX/1 to replace invoice"],
  ["repeatCorrection", "corrections F/1 and NX/1 to replace correction"],
])("names both documents and their original for %s", (event, description) => {
  const params = { [event]: true, returned: "F/1", standing: "NX/1", original: "A/1" };
  const words = (locale: string) => alertMessage("bill.corrected_twice", params, locale);
  expect(words("en")).toBe(
    `Two boxes issued ${description} A/1. Check both documents with your adviser.`,
  );
  for (const locale of ["es", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"]) {
    expect(words(locale)).not.toBe(words("en"));
    for (const number of ["F/1", "NX/1", "A/1"]) expect(words(locale)).toContain(number);
  }
});

it("names both papers two boxes issued for one sale", () => {
  const params = { sameSale: true, original: "NS/1", returned: "A/1", standing: "NS/1" };
  const words = (locale: string) => alertMessage("bill.corrected_twice", params, locale);
  expect(words("en")).toBe("Two boxes issued A/1 and NS/1 for the same sale.");
  expect(words("es")).toBe("Dos servidores emitieron A/1 y NS/1 para la misma venta.");
});

it("names a station with no output", () => {
  expect(alertMessage("station.no_output", { station: "Bar" }, "en")).toBe(
    "Bar has no printer or station screen in use.",
  );
});

it("names the online order kept open by money already received", () => {
  for (const [locale, words] of Object.entries({
    en: "Order 42 stayed open",
    es: "El pedido 42 quedó abierto",
    "ca-ES": "La comanda 42 va quedar oberta",
    "ca-ES-valencia": "La comanda 42 va quedar oberta",
    "gl-ES": "O pedido 42 quedou aberto",
  }))
    expect(
      alertMessage(
        "payment.online_attention",
        { payments: [{ orderNumber: 42, outcome: "received" }] },
        locale,
      ),
    ).toContain(" — " + words);
});

it("identifies ended payments by code or start time and distinguishes refund outcomes", () => {
  const startedAt = "2026-07-01T10:43:00.000Z";
  const code = (transactionCode: string) => ({ reference: "code", transactionCode });
  const payments = [
    { orderNumber: 13, outcome: "refused", amount: "6.00", ...code("T13") },
    { orderNumber: 14, outcome: "unconfirmed", amount: "10.00", reference: "start", startedAt },
    { orderNumber: 15, outcome: "overdue", amount: "8.00", ...code("T15") },
  ];
  for (const locale of ["ca-ES", "ca-ES-valencia"] as const)
    expect(alertMessage("payment.online_attention", { payments }, locale)).toContain(
      "pendents al tauler de SumUp.",
    );
  expect(alertMessage("payment.online_attention", { payments }, "es")).toContain(
    "(inicio del pago · ",
  );
  const message = alertMessage("payment.online_attention", { payments }, "en").replaceAll(
    "\u00a0",
    " ",
  );
  expect(message).toContain(
    "Order 13 (transaction T13) was charged by SumUp after the online payment ended. Refund the remaining €6.00 in SumUp.",
  );
  expect(message).toContain(
    "Order 14 (payment started " +
      formatRecentMinute(startedAt, "en-GB") +
      ") was charged €10.00 by SumUp after the online payment ended. The box keeps checking for a refund.",
  );
  expect(message).toContain(
    "Order 15 (transaction T15) was charged by SumUp after the online payment ended. The refund of €8.00 is still unconfirmed after an hour. If it is missing in SumUp, refund it there.",
  );
});

it.each([
  ["en-GB", "Customers may be unable to open your online menu."],
  ["es-ES", "Es posible que los clientes no puedan abrir tu carta en línea."],
  ["ca-ES", "Pot ser que els clients no puguin obrir la teva carta en línia."],
  ["ca-ES-valencia", "Pot ser que els clients no puguen obrir la teua carta en línia."],
  ["gl-ES", "É posible que a clientela non poida abrir a túa carta en liña."],
])(
  "says customers may be unable to open the online menu, or that Cloud access ended (%s)",
  (locale, down) => {
    onTestFinished(() => setLocale("en"));
    setLocale(locale);
    expect(alertMessage("customer_menu.unreachable", {}, locale)).toBe(down);
    expect(alertMessage("customer_menu.cloud_ended", {}, locale)).toBe(t("cloud.ended"));
    expect(alertMessage("customer_menu.box_replaced", {}, locale)).toBe(t("cloud.replaced"));
  },
);

it.each([
  ["en", "The box could not close order 42 at the end of the day."],
  ["es", "El servidor no pudo cerrar el pedido 42 al final del día."],
  ["ca-ES", "El servidor no ha pogut tancar la comanda 42 al final de la jornada."],
  ["ca-ES-valencia", "El servidor no ha pogut tancar la comanda 42 al final de la jornada."],
  ["gl-ES", "O servidor non puido pechar o pedido 42 ao final do día."],
])("names the bill the day close could not close (%s)", (locale, sentence) => {
  expect(alertMessage("bill.day_close_stuck", { orderNumber: 42 }, locale)).toBe(sentence);
});

it("names the cancelled collection and remaining refund", () => {
  expect(
    alertMessage("bill.collection_refund_owed", { orderNumber: 42, amount: "20.00" }, "en"),
  ).toBe("Order 42 was cancelled. €20.00 left to refund.");
});

it.each([
  [
    "en",
    "Order 42 was cancelled. SumUp shows €20.00 already refunded. This box has no record of that refund.",
  ],
  [
    "es",
    "Se canceló el pedido 42. En SumUp ya constan devueltos 20,00 €. Este servidor no tiene registrada esa devolución.",
  ],
  [
    "ca-ES",
    "S’ha cancel·lat la comanda 42. A SumUp ja consten 20,00 € retornats. Aquest servidor no té registrada aquesta devolució.",
  ],
  [
    "ca-ES-valencia",
    "S’ha cancel·lat la comanda 42. En SumUp ja consten 20,00 € retornats. Este servidor no té registrada esta devolució.",
  ],
  [
    "gl-ES",
    "Cancelouse o pedido 42. En SumUp xa constan devoltos 20,00 €. Este servidor non ten rexistrada esa devolución.",
  ],
])("says SumUp already refunded the cancelled collection (%s)", (locale, sentence) => {
  expect(
    alertMessage(
      "bill.collection_refunded_elsewhere",
      { orderNumber: 42, amount: "20.00" },
      locale,
    ).replaceAll("\u00a0", " "),
  ).toBe(sentence);
});

it("shows a Basque fallback for an unknown alert", () => {
  expect(alertMessage("test.unknown_alert", {}, "eu-ES")).toBe("Zerbaitek arreta behar du");
});

it("formats the archive date in a Basque backup alert", () => {
  const day = "2026-10-25";
  const words = alertMessage("backup.archives_deleted", { count: 1, date: day }, "eu-ES");
  expect(words).toContain(formatAbsoluteDate(day, "eu-ES"));
});

it("names the Basque backup location control in the refusal", () => {
  const message = alertMessage("backup.stream_refused", { reason: "pointer_changed" }, "eu-ES");
  expect(message).toContain(t("backup.front.change_location", "eu-ES"));
  expect(message).toContain("zerbitzari honek");
});

it("names the same missing tax address as the Basque till", () => {
  expect(alertMessage("fiscal.taxpayer_domicile_missing", {}, "eu-ES")).toContain("zerga-helbidea");
});

it("starts the Basque overdue backup sentence before the destination", () => {
  expect(alertMessage("backup.destination_overdue", { destination: "primary" }, "eu-ES")).toBe(
    "Atzeratuta daude zerbitzari honetako karpetara bidaltzeko segurtasun-kopiak.",
  );
});

it.each([
  [
    "en",
    {},
    "This box could not take in invoices that Bar box is returning. The tax agency may not have them.",
  ],
  [
    "en",
    { clock: true },
    "This box could not take in invoices that Bar box is returning. The tax agency may not have them. They are dated later than the time on this box.",
  ],
  [
    "es",
    {},
    "Este servidor no pudo recibir facturas que está devolviendo Bar box. Puede que la Agencia Tributaria no las tenga.",
  ],
  [
    "en",
    { payment: true, differs: true, document: "receipt", invoice: "A/1" },
    "This box is still missing a payment on receipt A/1, recorded on Bar box. It has that box's invoices.",
  ],
  [
    "en",
    { payment: true, document: "invoice", invoice: "F/17" },
    "This box is still missing a payment on invoice F/17, recorded on Bar box. It has that box's invoices.",
  ],
  [
    "en",
    { differs: true },
    "This box could not take in invoices that Bar box is returning. The tax agency may not have them. The two boxes hold different records of the same bill.",
  ],
  [
    "en",
    { hours: true },
    "This box could not take in all the working hours and other records that Bar box is returning. It has that box's invoices.",
  ],
])("names the old box whose return is stopped (%s, %o)", (locale, which, sentence) => {
  expect(alertMessage("handover.return_stopped", { box: "Bar box", ...which }, locale)).toBe(
    sentence,
  );
});

it.each(["ca-ES", "ca-ES-valencia", "eu-ES", "gl-ES"])(
  "has its own words for each stopped return (%s)",
  (locale) => {
    for (const which of [{}, { clock: true }, { differs: true }, { hours: true }]) {
      const said = alertMessage("handover.return_stopped", { box: "Bar box", ...which }, locale);
      expect(said).toContain("Bar box");
      expect(said).not.toBe(
        alertMessage("handover.return_stopped", { box: "Bar box", ...which }, "es"),
      );
    }
  },
);

it("tells of a refund on a returned receipt or invoice that nobody corrects, in each language", () => {
  const said = (locale: string, receipt: boolean) =>
    alertMessage(
      "bill.returned_refund_uncorrected",
      { invoice: "A/2", amount: "12.00", receipt },
      locale,
    ).replace(/\s/g, " ");
  const english = "A/2 when the old box stopped. No correction has been filed for it.";
  expect(said("en", false)).toBe(`A €12.00 refund was under way on invoice ${english}`);
  expect(said("en", true)).toBe(`A €12.00 refund was under way on receipt ${english}`);
  const spanish =
    "A/2 cuando se detuvo el servidor anterior. No se ha presentado ninguna corrección por esa devolución.";
  expect(said("es", false)).toBe(
    `Había una devolución de 12,00 € en curso en la factura ${spanish}`,
  );
  expect(said("es", true)).toBe(`Había una devolución de 12,00 € en curso en el ticket ${spanish}`);
  const all = ["es", "ca-ES", "ca-ES-valencia", "eu-ES", "gl-ES"].flatMap((locale) => [
    said(locale, false),
    said(locale, true),
  ]);
  for (const words of all) expect(words).toContain("A/2");
  expect(new Set(all).size).toBe(10);
});

it("names the bill and both amounts set aside after a switch", () => {
  const say = (locale: string) =>
    alertMessage(
      "bill.returned_payment_conflict",
      { document: "receipt", old: "payment", invoice: "A/1", taken: "37.00", pending: "12.00" },
      locale,
    ).replace(/\s/g, " ");
  for (const locale of ["en", "es", "ca-ES", "ca-ES-valencia", "eu-ES", "gl-ES"]) {
    const words = alertMessage(
      "bill.returned_payment_conflict",
      {
        document: "receipt",
        old: "payment",
        invoice: "A/1",
        taken: "37.00",
        pending: "7.00",
        finished: "5.00",
        hasFinished: true,
      },
      locale,
    );
    expect(words).toMatch(/5[.,]00/);
    expect(words).toMatch(/37[.,]00/);
    expect(words).toMatch(/\b7[.,]00/);
  }
  expect(say("en")).toBe(
    "Some money on receipt A/1 is not recorded on this box. The old box took €37.00 and was refunding €12.00.",
  );
  const invoice = {
    document: "invoice",
    invoice: "F/17",
    pending: "7.00",
    finished: "5.00",
    hasFinished: true,
  };
  expect(
    alertMessage(
      "bill.returned_payment_conflict",
      { ...invoice, old: "refund", taken: "0.00" },
      "en",
    ).replace(/\s/g, " "),
  ).toBe(
    "Some money on invoice F/17 is not recorded on this box. The old box was refunding €7.00. It had already refunded €5.00.",
  );
  const others = ["es", "ca-ES", "ca-ES-valencia", "eu-ES", "gl-ES"].map(say);
  for (const words of others) {
    expect(words).toContain("A/1");
    expect(words).toContain("37,00");
    expect(words).toContain("12,00");
  }
  expect(new Set(others).size).toBe(5);
});

it("Missing money in six languages names each payment and refund and counts omitted entries", () => {
  const entry = { orderNumber: 57, orderLabel: "T8", at: "2026-09-14T12:05:00Z" };
  const lines = [
    {
      ...entry,
      cents: 3000,
      method: "card",
      refunded: false,
      receipt: "R/91",
      refundedCents: 1000,
      tipCents: 200,
    },
    { ...entry, cents: 500, method: "cash", refunded: true },
    { ...entry, cents: 2500, method: "card", refunded: false, pending: true },
    { ...entry, cents: 700, method: "card", refunded: true, pending: true },
    { ...entry, cents: 400, method: "outside_waitron", refunded: true },
  ];
  for (const locale of ["en", "es", "ca-ES", "ca-ES-valencia", "eu-ES", "gl-ES"]) {
    const words = alertMessage("bill.returned_payment_conflict", { lines, more: 231 }, locale);
    for (const part of [
      "57",
      "T8",
      "12:05",
      "231",
      "R/91",
      t("orders.detail.cash", locale),
      t("orders.detail.card", locale),
      t("copied_bills.diff.outside_waitron", locale),
    ])
      expect(words).toContain(part);
    expect(words).toMatch(/30[.,]00/);
    expect(words).toMatch(/5[.,]00/);
    if (locale === "en") {
      expect(words).toContain(
        "started a payment of €25.00. It is not known whether it went through.",
      );
      expect(words).toContain(
        "started a refund of €7.00. It is not known whether it went through.",
      );
      expect(words).toContain("took €30.00");
      expect(words).toContain("That includes a €2.00 tip.");
      expect(words).toContain("refunded €10.00");
      expect(words).toContain("Receipt R/91 already issued");
      expect(words).toContain("refunded €5.00");
    }
  }
});

it("leaves clock advice out of disagreement alerts", () => {
  for (const peer of [true, false])
    expect(alertMessage("clock.peer_disagrees", { peer, differenceMs: 20000 }, "en")).toMatch(
      /20 seconds\.$/,
    );
  const at = "2026-10-22T19:45:00Z";
  expect(
    alertMessage("clock.disagrees", { count: 2, deviceAt: at, boxAt: at }, "en"),
  ).not.toContain("Check the box");
});

it.each([
  ["en", "SumUp refunded €25.00 on ", "order 42", "receipt A/12", "invoice A/12"],
  ["es", "SumUp devolvió 25,00 € ", "del pedido 42", "del ticket A/12", "de la factura A/12"],
  [
    "ca-ES",
    "SumUp ha retornat 25,00 € ",
    "de la comanda 42",
    "del tiquet A/12",
    "de la factura A/12",
  ],
  [
    "ca-ES-valencia",
    "SumUp ha retornat 25,00 € ",
    "de la comanda 42",
    "del tiquet A/12",
    "de la factura A/12",
  ],
  ["gl-ES", "SumUp devolveu 25,00 € ", "do pedido 42", "do tícket A/12", "da factura A/12"],
])("says what the card provider refunded (%s)", (locale, start, order, receipt, invoice) => {
  const said = (more: Record<string, unknown>) =>
    alertMessage(
      "bill.refund_found",
      { provider: "sumup", amount: "25.00", orderNumber: 42, ...more },
      locale,
    ).replaceAll("\u00a0", " ");
  expect(said({})).toBe(`${start}${order}.`);
  expect(said({ invoice: "A/12", receipt: true })).toBe(`${start}${receipt}.`);
  expect(said({ invoice: "A/12", fullInvoice: true })).toBe(`${start}${invoice}.`);
});

it("adds the provider’s own minute to a refund alert even on a receipt", () => {
  const at = "2026-12-29T20:14:00.000Z";
  const message = alertMessage(
    "bill.refund_found",
    { provider: "sumup", amount: "8.50", receipt: true, invoice: "A/12", at },
    "en-GB",
  );
  expect(message.replaceAll("\u00a0", " ")).toContain(
    `A/12. SumUp’s time: ${formatRecentMinute(at, "en-GB")}.`,
  );
});

it("says what the card provider refunded in Basque", () => {
  const said = (more: Record<string, unknown>) =>
    alertMessage(
      "bill.refund_found",
      { provider: "sumup", amount: "25.00", orderNumber: 42, ...more },
      "eu-ES",
    ).replaceAll("\u00a0", " ");
  expect(said({})).toBe("42. eskaeraren 25,00 € itzuli dira SumUp bidez.");
  expect(said({ invoice: "A/12", receipt: true })).toBe(
    "A/12 tiketaren 25,00 € itzuli dira SumUp bidez.",
  );
  expect(said({ invoice: "A/12", fullInvoice: true })).toBe(
    "A/12 fakturaren 25,00 € itzuli dira SumUp bidez.",
  );
});

it("describes the spare copy separately from the live backup in Galician", () => {
  expect(alertMessage("backup.stream_retention_blocked", { toSpare: true }, "gl-ES")).toContain(
    "mentres a copia funcione con normalidade",
  );
});

it("names who counted a late refund and distinguishes cash from a kept tip", () => {
  const params = { provider: "sumup", amount: "8.50", countedBy: "Jo $&", orderNumber: 187 };
  const said = (more: Record<string, unknown>) =>
    alertMessage("bill.refund_found", { ...params, ...more }, "en-GB").replaceAll("\u00a0", " ");
  expect(said({ lateOutcome: "twice" })).toBe(
    "SumUp refunded €8.50 that Jo $& had counted as not refunded, on order 187. €8.50 has gone back twice on this bill.",
  );
  expect(said({ lateOutcome: "tip", receipt: true, invoice: "A/12" })).toBe(
    "SumUp refunded €8.50 that Jo $& had counted as not refunded, on receipt A/12. €8.50 had already been kept as a tip.",
  );
  expect(said({ fullInvoice: true, invoice: "B/23" })).toBe(
    "SumUp refunded €8.50 that Jo $& had counted as not refunded, on invoice B/23.",
  );
});
