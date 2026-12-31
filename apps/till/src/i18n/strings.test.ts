import { describe, expect, it, onTestFinished } from "vitest";
import { factLines } from "../state/discount-answers.js";
import { currentLocale, fill, setLocale, t } from "./t.js";
import { CODE_TABLES, codeMessage } from "./codes.js";
import { helpEn, helpEs, helpText, type HelpKey } from "./help-strings.js";
import { catalogues, en, es, type StringKey } from "./strings.js";

it("names the payment without assuming a table when another device answered", () => {
  expect(en["copied_bill.answered_elsewhere"]).toBe(
    "Someone already said on another device whether this bill was paid, or the bill has closed.",
  );
  expect(es["copied_bill.answered_elsewhere"]).toBe(
    "Ya se indicó en otro dispositivo si se pagó esta cuenta, o la cuenta se ha cerrado.",
  );
  expect(es["copied_bill.answered_elsewhere"]).not.toBe(en["copied_bill.answered_elsewhere"]);
});

it("agrees with the Galician bill name on the paid dishes card", () => {
  expect(t("paid.items_paid_bill", "gl-ES")).toBe("{bill} · pagada");
});

it.each([
  ["ca-ES", "En aquest compte hi ha un pagament"],
  ["ca-ES-valencia", "En este compte hi ha un pagament"],
  ["gl-ES", "nesta conta"],
])("names this bill before another card payment in %s", (locale, bill) => {
  expect(t("bill_pay.card_in_progress_ask", locale)).toContain(bill);
});

it.each([
  ["en-GB", "Print the receipt"],
  ["es-ES", "Imprimir el ticket"],
  ["ca-ES", "Imprimeix el tiquet"],
  ["ca-ES-valencia", "Imprimix el tiquet"],
  ["gl-ES", "Imprime o tícket"],
  ["eu-ES", "Inprimatu tiketa"],
])("names the bill's receipt button without calling it a copy in %s", (locale, words) => {
  expect(t("table.bill_receipt", locale)).toBe(words);
});

it.each([
  ["en-GB", "Refunded {amount} in cash.", "Refunded {amount} to the card."],
  ["es-ES", "Devueltos {amount} en efectivo.", "Devueltos {amount} a la tarjeta."],
  ["ca-ES", "Retornats {amount} en efectiu.", "Retornats {amount} a la targeta."],
  ["ca-ES-valencia", "Retornats {amount} en efectiu.", "Retornats {amount} a la targeta."],
  ["gl-ES", "Devoltos {amount} en efectivo.", "Devoltos {amount} á tarxeta."],
])("says how much was refunded, in cash or to the card, in %s", (locale, cash, card) => {
  expect(t("bill_refund.done_cash", locale)).toBe(cash);
  expect(t("bill_refund.done_card", locale)).toBe(card);
});

it.each([
  ["en-GB", "Paid by guests", "Paid by {payer}"],
  ["es-ES", "Pagado por los comensales", "Pagado por {payer}"],
  ["ca-ES", "Pagat pels comensals", "Pagat per {payer}"],
  ["ca-ES-valencia", "Pagat pels comensals", "Pagat per {payer}"],
  ["gl-ES", "Pagado polos comensais", "Pagado por {payer}"],
  ["eu-ES", "Ordaintzaileak: mahaikideak", "Ordaintzailea: {payer}"],
])("says whose money goes back in %s", (locale, guests, booking) => {
  expect(t("refund_payout.paid_guests", locale)).toBe(guests);
  expect(t("refund_payout.paid_booking", locale)).toBe(booking);
});

it.each([
  ["en-GB", "Guests", "Give {amount} in cash."],
  ["es-ES", "Comensales", "Da {amount} en efectivo."],
  ["ca-ES", "Comensals", "Dona {amount} en efectiu."],
  ["ca-ES-valencia", "Comensals", "Dona {amount} en efectiu."],
  ["gl-ES", "Comensais", "Entrega {amount} en efectivo."],
  ["eu-ES", "Mahaikideak", "Eman {amount} eskudirutan."],
])("names two payers' money and tells staff to give it in %s", (locale, guests, give) => {
  expect(t("refund_payout.guests", locale)).toBe(guests);
  expect(t("give_back.cash_given", locale)).toBe(give);
});

it.each([
  [
    "en-GB",
    "Record {amount} refunded",
    "Refunded {amount} outside Waitron.",
    "{amount} refunded outside Waitron",
  ],
  [
    "es-ES",
    "Registrar {amount} devueltos",
    "Devueltos {amount} fuera de Waitron.",
    "{amount} devueltos fuera de Waitron",
  ],
  [
    "ca-ES",
    "Registra {amount} retornats",
    "Retornats {amount} fora de Waitron.",
    "Retornat fora de Waitron: {amount}",
  ],
  [
    "ca-ES-valencia",
    "Registra {amount} retornats",
    "Retornats {amount} fora de Waitron.",
    "Retornat fora de Waitron: {amount}",
  ],
  [
    "gl-ES",
    "Rexistra {amount} devoltos",
    "Devoltos {amount} fóra de Waitron.",
    "{amount} devoltos fóra de Waitron",
  ],
  [
    "eu-ES",
    "Erregistratu itzulitako {amount}",
    "Waitronetik kanpo {amount} itzuli da.",
    "{amount} Waitronetik kanpo itzulita",
  ],
])("records money given back outside Waitron in %s", (locale, button, result, fromReceipt) => {
  expect(t("bill_refund.record_outside", locale)).toBe(button);
  expect(t("bill_refund.done_outside", locale)).toBe(result);
  expect(t("give_back.refunded_outside", locale)).toBe(fromReceipt);
});

it.each([
  ["en-GB", "The card payment limit is {amount} because this venue does not take tips."],
  [
    "es-ES",
    "El límite de pago con esta tarjeta es de {amount} porque este local no acepta propinas.",
  ],
  [
    "ca-ES",
    "L’import màxim per a aquesta targeta és {amount} perquè l’establiment no accepta propines.",
  ],
  [
    "ca-ES-valencia",
    "L’import màxim per a esta targeta és {amount} perquè l’establiment no accepta propines.",
  ],
  [
    "gl-ES",
    "O límite de pagamento con esta tarxeta é de {amount} porque o local non acepta propinas.",
  ],
])("gives the no-tip card payment limit in %s", (locale, sentence) => {
  expect(t("bill_pay.chargeable", locale)).toBe(sentence);
});

it.each([
  ["en-GB", "This payment could not be confirmed. It may have gone through."],
  ["es-ES", "No se pudo confirmar este pago. Es posible que se haya completado."],
  ["ca-ES", "No s’ha pogut confirmar el pagament. És possible que s’hagi fet."],
  ["ca-ES-valencia", "No s’ha pogut confirmar el pagament. És possible que s’haja fet."],
  ["gl-ES", "Non se puido confirmar este pagamento. Pode que se completase."],
])("keeps the payment outcome uncertain in %s", (locale, sentence) => {
  expect(t("bill_pay.unconfirmed", locale)).toBe(sentence);
});

it.each([
  ["en-GB", "The refund got no answer, so it may have succeeded."],
  ["es-ES", "La devolución no obtuvo respuesta, así que puede que se haya completado."],
  ["ca-ES", "No hi ha hagut resposta i pot ser que la devolució s’hagi completat."],
  ["ca-ES-valencia", "No hi ha hagut resposta i pot ser que la devolució s’haja completat."],
  ["gl-ES", "Non houbo resposta e pode que se completase a devolución."],
  ["eu-ES", "Itzulketak ez du erantzunik jaso. Baliteke gauzatu izana."],
])("says a refund without an answer may have succeeded in %s", (locale, sentence) => {
  expect(t("bill_refund.unconfirmed", locale)).toBe(sentence);
});

it.each([
  ["en-GB", "No size matches the active allergen filter."],
  ["es-ES", "Ningún tamaño cumple el filtro de alérgenos activo."],
])("says why no size is available in %s", (locale, sentence) => {
  expect(t("modifier.no_compatible_size", locale)).toBe(sentence);
});

it.each([
  ["ca-ES", "Aquest compte ha de retenir {amount} pels pagaments rebuts o reservats."],
  ["ca-ES-valencia", "Este compte ha de retenir {amount} pels pagaments rebuts o reservats."],
  ["gl-ES", "Esta conta debe reter {amount} para os pagamentos recibidos ou reservados."],
])("gives the retained payment amount in %s", (locale, sentence) => {
  expect(t("table.move_dishes_floor", locale)).toBe(sentence);
});

it.each([
  ["en-GB", "This bill must keep {amount} for payments received, reserved or refunded."],
  ["es-ES", "Esta cuenta debe retener {amount} por los pagos recibidos, reservados o devueltos."],
  ["ca-ES", "Aquest compte ha de retenir {amount} pels pagaments rebuts, reservats o retornats."],
  [
    "ca-ES-valencia",
    "Este compte ha de retenir {amount} pels pagaments rebuts, reservats o retornats.",
  ],
  ["gl-ES", "Esta conta debe reter {amount} para os pagamentos recibidos, reservados ou devoltos."],
  [
    "eu-ES",
    "Kontu honek {amount} atxiki behar du jasotako, erreserbatutako edo itzulitako ordainketengatik.",
  ],
])("names refunded payments among those a bill must keep in %s", (locale, sentence) => {
  expect(t("table.move_dishes_floor_refunded", locale)).toBe(sentence);
});

it("says why a zone cannot be hidden in Spanish", () => {
  expect(t("device_zones.order_in_zone", "es-ES")).toBe(
    "No se puede ocultar la zona mientras este pedido esté en curso.",
  );
  expect(t("device_zones.table_order_in_zone", "es-ES")).toBe(
    "No se puede ocultar la zona mientras haya platos sin enviar.",
  );
  expect(t("device_zones.table_order_pending", "es-ES")).toBe(
    "No se puede ocultar la zona mientras esta mesa tenga platos sin enviar.",
  );
  expect(t("device_zones.table_zone_removed", "es-ES")).toBe(
    "Este dispositivo ya no puede atender la zona de esta mesa.",
  );
});

it.each([
  ["en-GB", "This device has no card reader it can use."],
  ["es-ES", "Este dispositivo no tiene un lector de tarjetas que pueda usar."],
])("names the missing reader in %s", (locale, refusal) => {
  expect(codeMessage("reader.not_found", locale)).toBe(refusal);
});

it.each([
  [
    "en-GB",
    "Check again, or ask a manager to finalise the payment in the dashboard.",
    "Ask a manager to finalise the payment in the dashboard.",
  ],
  [
    "es-ES",
    "Comprueba de nuevo o pide a un encargado que finalice el pago en el panel.",
    "Pide a un encargado que finalice el pago en el panel.",
  ],
  [
    "ca-ES",
    "Comprova-ho de nou o demana a un responsable que finalitzi el pagament al tauler.",
    "Demana a un responsable que finalitzi el pagament al tauler.",
  ],
  [
    "ca-ES-valencia",
    "Comprova-ho de nou o demana a un responsable que finalitze el pagament en el tauler.",
    "Demana a un responsable que finalitze el pagament en el tauler.",
  ],
  [
    "gl-ES",
    "Comproba de novo ou pídelle a unha persoa responsable que finalice o pagamento no panel.",
    "Pídelle a unha persoa responsable que finalice o pagamento no panel.",
  ],
])(
  "asks for a manager to finalise a card payment Check again cannot settle, in %s",
  (locale, afterCheck, withoutCheck) => {
    expect(t("bill_pay.recheck_or_manager", locale)).toBe(afterCheck);
    expect(t("bill_pay.manager_finalises", locale)).toBe(withoutCheck);
  },
);

/**
 * The permanent-refusal messages, checked as prose in every language the till ships. `sale.refused`
 * is shown when settling a sale, after the customer's card may already have been charged, so each
 * language must name its card terminal and must not say no money was taken. `place.refused` is the
 * opposite: placing an order takes no tender, so a refund instruction would be wrong there.
 */
describe("the permanent-refusal messages", () => {
  it.each([
    [
      "en-GB",
      "The invoice record could not be saved for the tax agency. No sale was recorded. The same request would be refused again. Any charge made on the card terminal still stands.",
      "The till could not complete this order because its invoice record could not be saved for the tax agency. No invoice was recorded. The same request would be refused again.",
    ],
    [
      "es-ES",
      "No se ha podido guardar el registro de facturación para Hacienda. No se ha registrado la venta. Se volvería a rechazar la misma solicitud. Si ya se hizo un cobro en el datáfono, no se ha anulado.",
      "La caja no ha podido completar este pedido porque no se ha podido guardar su registro de facturación para Hacienda. No se ha registrado ninguna factura. Se volvería a rechazar la misma solicitud.",
    ],
  ])("describes the permanent sale and order refusals in %s", (locale, sale, place) => {
    const catalogue = catalogues[locale];
    expect(catalogue?.["sale.refused"]).toBe(sale);
    expect(catalogue?.["place.refused"]).toBe(place);
  });

  it.each([
    ["en-GB", /terminal/i, /nothing was charged/i],
    ["es-ES", /datáfono/i, /no se ha cobrado nada/i],
  ])(
    "sale.refused (%s) names the card terminal and never claims no money was taken",
    (locale, terminalWord, falseMoneyClaim) => {
      const message = catalogues[locale]?.["sale.refused"];
      expect(message).toBeDefined();
      expect(message!).toMatch(terminalWord);
      expect(message!).not.toMatch(falseMoneyClaim);
    },
  );

  it.each(["ca-ES", "ca-ES-valencia"])(
    "keeps the permanent sale and Send refusals distinct in %s",
    (locale) => {
      const sale = t("sale.refused", locale);
      expect(sale).toContain("tornaria a refusar la mateixa sol·licitud");
      expect(sale).toContain("cobrament fet al datàfon continua vigent");
      const send = t("place.refused", locale);
      expect(send).toContain("No s’ha registrat cap factura.");
      expect(send).toContain("tornaria a refusar la mateixa sol·licitud");
      expect(send).not.toMatch(/datàfon|cobrament/i);
    },
  );

  it.each([
    ["en-GB", /terminal|refund/i],
    ["es-ES", /datáfono|devuelve/i],
  ])(
    "place.refused (%s) says nothing about money — placing takes no tender",
    (locale, moneyWords) => {
      const message = catalogues[locale]?.["place.refused"];
      expect(message).toBeDefined();
      expect(message!).not.toMatch(moneyWords);
    },
  );

  it("keeps the two apart — a permanent refusal on placing is not the settle message", () => {
    expect(catalogues["en-GB"]?.["place.refused"]).not.toBe(catalogues["en-GB"]?.["sale.refused"]);
  });
});

describe("the notice that Pay for items cancelled a printed bill's receipt", () => {
  it.each([
    ["en-GB", "Receipt cancelled and the bill reopened. The dishes are on {shown}."],
    ["es-ES", "Ticket anulado y cuenta reabierta. Los platos están en {shown}."],
  ])("says only that and where the dishes are, in %s", (locale, sentence) => {
    expect(catalogues[locale]?.["table.bill_credited"]).toBe(sentence);
  });
});

describe("the notice that Reopen bill left the new bill already paid", () => {
  it.each([
    [
      "en-GB",
      "Receipt cancelled. The bill is paid, with a new receipt.",
      "Invoice to {customer} cancelled. The bill is paid, with a new invoice.",
    ],
    [
      "es-ES",
      "Ticket anulado. La cuenta está pagada, con un ticket nuevo.",
      "Factura a {customer} anulada. La cuenta está pagada, con una factura nueva.",
    ],
  ])("says the bill is paid, not reopened, in %s", (locale, receipt, invoice) => {
    expect(catalogues[locale]?.["split.done_paid"]).toBe(receipt);
    expect(catalogues[locale]?.["split.done_paid_full"]).toBe(invoice);
  });
});

describe("the Spanish strings call a restaurant menu a carta", () => {
  // «menú» is kept for a set menu (owner, 2026-11-23); every other "menu" the till's catalogue
  // strings mean is a restaurant menu, and no string here calls a popover a menu, which in the
  // dashboard keeps "menú". Weaker than its name: only the catalogue in
  // strings.ts is read, not the Spanish in codes.ts, so a code message saying
  // menú passes.
  it("has no Spanish catalogue string that says menú, except for set menus", () => {
    const menuWord = /(?<!\p{L})men[úu]s?(?!\p{L})/iu;
    const saysMenu = Object.entries(catalogues["es-ES"] ?? {})
      .filter(([, text]) => menuWord.test(text.replace(/\{[^}]*\}/g, "")))
      .map(([key]) => key);
    expect(saysMenu.sort()).toEqual([
      "adjust.replaces_amount",
      "adjust.replaces_free",
      "adjust.replaces_percent",
      "bill_discount.set_menu",
      "bill_pay.items_set_menu_dish",
      "bill_pay.zero_menu_amount",
      "discount_check.cut_set_menu",
      "discount_check.gone_other",
      "discount_check.gone_set_menu",
      "discount_check.target_set_menu",
      "floor.destination_set_menu",
      "set_menu.folders",
      "set_menu.in_menu",
      "set_menu.many",
      "set_menu.none_maybe_cheaper",
      "set_menu.not_cheapest",
      "set_menu.one",
      "table.discount_set_menu",
    ]);
  });

  it("names the menu switcher and the zone's menus with carta", () => {
    expect(catalogues["es-ES"]?.["menu.switcher"]).toBe("Carta");
    expect(catalogues["es-ES"]?.["service_zone.load_error"]).toBe(
      "No se pudieron cargar las cartas de esta zona",
    );
  });
});

describe("the till's Spanish Clear snooze label, and no aplazar for snooze in the catalogue", () => {
  // Owner decision (2026-09-29): "Cancelar" or "Cancelar posponer", because nobody uses
  // posposición. A bare "Cancelar" would not say what the reminder row's button cancels. Weaker
  // than its name: only the catalogue in strings.ts is read, not the Spanish in codes.ts.
  it("labels Clear snooze Cancelar posponer", () => {
    expect(catalogues["es-ES"]?.["table.reminder_clear_snooze"]).toBe("Cancelar posponer");
  });

  // "Pago aplazado" is the owner's word for a deferred payment (2026-11-11), not snooze; its
  // button is "Aplazar el pago" (owner, 2026-12-07: "Defer payment").
  const DEFER_PAYMENT_KEY: StringKey = "deferred_close.title";
  const DEFERRED_PAYMENT_KEYS = new Set<StringKey>([
    "find_page.deferred",
    "find_page.joined_deferred",
    "floor.deferred",
    "table.bill_deferred",
    "deferred_close.ticket_unread",
    "deferred_close.already_closed",
  ]);

  it("has no Spanish catalogue string that says aplazar, other than a deferred payment", () => {
    const snoozeTermEntries = Object.entries(catalogues["es-ES"] ?? {}).filter(
      ([key, text]) =>
        /aplaz/i.test(text) &&
        !DEFERRED_PAYMENT_KEYS.has(key as StringKey) &&
        key !== DEFER_PAYMENT_KEY,
    );
    expect(snoozeTermEntries).toEqual([]);
    for (const key of DEFERRED_PAYMENT_KEYS) {
      expect(catalogues["es-ES"]?.[key]).toMatch(/pago aplazado/i);
    }
    expect(catalogues["es-ES"]?.[DEFER_PAYMENT_KEY]).toBe("Aplazar el pago");
  });
});

describe("the Finish table refusal for a bill that owes nothing but holds money", () => {
  it.each([
    ["en-GB", "A bill on this table owes nothing but still holds money."],
    ["es-ES", "Una cuenta de esta mesa no tiene importe pendiente, pero aún retiene dinero."],
  ])("says the bill still holds money in %s", (locale, message) => {
    expect(catalogues[locale]?.["table.finish_bill_holds_money"]).toBe(message);
  });
});

describe("the discard refusal for a held order that still holds money", () => {
  it.each([
    ["en-GB", "This order still holds money from a payment."],
    ["es-ES", "Este pedido aún tiene dinero de un pago."],
  ])("says why the order is held in %s", (locale, message) => {
    expect(catalogues[locale]?.["held.discard_holds_money"]).toBe(message);
  });
});

it.each([
  ["en-GB", "Search"],
  ["es-ES", "Buscar"],
])("labels the menu search simply in %s", (locale, label) => {
  expect(catalogues[locale]?.["menu.search"]).toBe(label);
});

describe("the floor's held chip, the Food on its way chip's own words, and no retenido in the catalogue", () => {
  // Owner decision (2026-10-20): held dishes are «en espera» everywhere. Weaker than its name:
  // only the catalogue in strings.ts is read, not codes.ts or the dashboard.
  it("has no Spanish catalogue string that says retenido", () => {
    const heldTermEntries = Object.entries(catalogues["es-ES"] ?? {}).filter(([, text]) =>
      /retenid/i.test(text),
    );
    expect(heldTermEntries).toEqual([]);
  });

  it("the floor's held chip says held with the order screen's word", () => {
    const held = es["table.group_held"].toLowerCase();
    expect(es["floor.held"].replace("{n}", "2")).toBe(`2 ${held}`);
    expect(es["floor.held_one"]).toBe(`1 ${held}`);
    expect(es["floor.held_fire_in"].startsWith(`{n} ${held} · `)).toBe(true);
    expect(es["floor.held_fire_in_one"].startsWith(`1 ${held} · `)).toBe(true);
    const tail = es["floor.held_fire_in"].split(" · ")[1];
    expect(tail).toContain("{m}");
    expect(es["floor.held_fire_in_one"].split(" · ")[1]).toBe(tail);
  });

  it("the Food on its way chip does not use held's word", () => {
    const waiting = es["floor.job_waiting"].toLowerCase();
    expect(waiting).not.toContain(es["table.group_held"].toLowerCase());
    expect(es["floor.job_waiting"]).not.toBe(en["floor.job_waiting"]);
  });

  it("keeps the Galician Food on its way and Held chips distinct", () => {
    const galician = catalogues["gl-ES"]!;
    expect(galician["floor.job_waiting"]?.toLowerCase()).not.toBe(
      galician["floor.job_held"]?.toLowerCase(),
    );
  });
});

describe("the Find a bill state filter calls a set-aside order by Counter's word", () => {
  it.each([
    ["English", en],
    ["Spanish", es],
  ])("in %s", (_, table) => {
    expect(table["counter.floor_parked_heading"].toLowerCase()).toContain(
      table["find_page.held"].toLowerCase(),
    );
  });
});

describe("the words for an order's item counts", () => {
  const counts = ["items", "unsent", "held", "waiting", "ready"] as const;

  it.each(counts)(
    "order_counts.%s has a plural with {n} and a singular in both languages",
    (name) => {
      for (const strings of [en, es]) {
        expect(strings[`order_counts.${name}`]).toContain("{n}");
        expect(strings[`order_counts.${name}_one`]).toMatch(/^1 \S/);
        expect(strings[`order_counts.${name}_one`]).not.toContain("{n}");
      }
    },
  );

  it("says held with the order screen's word", () => {
    const held = es["table.group_held"].toLowerCase();
    expect(es["order_counts.held"]).toBe(`{n} ${held}`);
    expect(es["order_counts.held_one"]).toBe(`1 ${held}`);
  });

  it("says waiting with its own word, not held's", () => {
    const waiting = "esperando";
    expect(es["order_counts.waiting"]).toContain(waiting);
    expect(es["order_counts.waiting_one"]).toContain(waiting);
    expect(es["order_counts.waiting"]).not.toContain(es["table.group_held"].toLowerCase());
    expect(es["order_counts.waiting_one"]).not.toContain(es["table.group_held"].toLowerCase());
  });

  it("says items with the floor's unsent-order word", () => {
    expect(es["order_counts.items"]).toBe(es["floor.unsent"].split(": ")[1]);
    expect(es["order_counts.items_one"]).toBe(es["floor.unsent_one"].split(": ")[1]);
  });

  it("says unsent with the floor's Unsent mark", () => {
    const unsent = es["floor.unsent_mark"].toLowerCase();
    expect(es["order_counts.unsent"]).toBe(`{n} ${unsent}`);
    expect(es["order_counts.unsent_one"]).toBe(`1 ${unsent}`);
  });

  it("says ready with the order screen's ready flash", () => {
    expect(es["order_counts.ready"]).toBe(es["table.flash_ready"]);
    expect(es["order_counts.ready_one"]).toBe(es["table.flash_ready_one"]);
  });
});

describe("the refusal for a whole payment while another payment is unconfirmed", () => {
  it.each([
    ["en-GB", "A payment on this bill could not be confirmed."],
    ["es-ES", "Un pago de esta cuenta no se ha podido confirmar."],
  ])("describes the unconfirmed payment on a till and handheld in %s", (locale, wording) => {
    const strings = catalogues[locale]!;
    expect(strings["bill_pay.unconfirmed_elsewhere"]).toBe(wording);
    expect(strings["bill_pay.unconfirmed_elsewhere_handheld"]).toBe(wording);
  });

  it.each(["bill_pay.unconfirmed_elsewhere", "bill_pay.unconfirmed_elsewhere_handheld"] as const)(
    "%s calls it a payment in Spanish, as bill_pay.unconfirmed does",
    (key) => {
      expect(catalogues["es-ES"]![key]).toMatch(/^Un pago de esta cuenta/);
    },
  );
});

describe("the till's comp words follow the Discount sheet's (design D10)", () => {
  // Weaker than its name: its word checks read only the keys starting with one of COMP_PREFIXES,
  // and table.discount_bill, of the catalogue in strings.ts, so a till string inviting someone to
  // an account is not refused; codes.ts is not read.
  const COMP_PREFIXES = [
    "comp.",
    "adjust.",
    "bill_discount.",
    "discount_check.",
    "cancel_below_paid.",
  ];
  const compKeys = (strings: Partial<Record<StringKey, string>>) =>
    Object.entries(strings).filter(
      ([key]) =>
        COMP_PREFIXES.some((prefix) => key.startsWith(prefix)) || key === "table.discount_bill",
    );

  it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia"])(
    "starts Discount the bill with the Discount… word (%s)",
    (locale) => {
      const word = t("comp.title", locale).replace(/…$/, "");
      expect(t("table.discount_bill", locale).startsWith(word)).toBe(true);
    },
  );

  it.each([
    ["en", en],
    ["es", es],
  ])("has no Discount by choice left (%s)", (_, strings) => {
    for (const key of ["adjust.kind", "adjust.kind_percent", "adjust.kind_amount"]) {
      expect(Object.keys(strings)).not.toContain(key);
    }
  });

  it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia"])(
    "names a free comp with the Free choice's word (%s)",
    (locale) => {
      const free = t("comp.free", locale).toLowerCase();
      expect(t("discount.make_free", locale).toLowerCase()).toContain(free);
      expect(t("discount.make_one_free", locale).toLowerCase()).toContain(free);
    },
  );

  it.each(["ca-ES", "ca-ES-valencia"])("has no comp string that says convidar in %s", (locale) => {
    expect(compKeys(catalogues[locale]!).filter(([, text]) => /convid/i.test(text))).toEqual([]);
  });

  it("has no Spanish comp string that says invitar", () => {
    expect(compKeys(es).filter(([, text]) => /invit/i.test(text))).toEqual([]);
  });

  it("has no English comp string that says give … away", () => {
    expect(compKeys(en).filter(([, text]) => /\bgiv(e|en|ing)\b[^.]*\baway\b/i.test(text))).toEqual(
      [],
    );
  });
});

// axe's label-in-name rule: a button whose accessible name is longer than its visible words must
// still contain them, so speech input can press it by what it shows.
describe("a discount button's longer name holds the words it shows", () => {
  it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia"])("%s", (locale) => {
    const pairs = [
      ["discount_check.remove_named", "discount_check.remove"],
      ["discount_check.replace_named", "discount_check.replace"],
      ["discount_check.keep_named", "discount_check.keep"],
      ["discount_check.change_amount_named", "discount_check.change_amount"],
      ["discount_check.remove_whole_named", "discount_check.remove_whole"],
      ["bill_discount.remove_named", "action.remove"],
    ] as const satisfies readonly (readonly [StringKey, StringKey])[];
    for (const [named, shown] of pairs) {
      expect(fill(t(named, locale), { name: "X", dish: "X" }), named).toContain(t(shown, locale));
    }
  });
});

/**
 * The box's clock emails (`apps/server/src/i18n/box-emails.ts`) quote this button by the same
 * literal, and their test pins it there: renaming the button means renaming it in both.
 */
describe("the “Check the time” button", () => {
  it("keeps the label the box's clock emails quote", () => {
    expect(en["staff_notice.check_time"]).toBe("Check the time");
    expect(es["staff_notice.check_time"]).toBe("Comprobar la hora");
  });
});

describe("the no-prep-station refusal that names its dishes", () => {
  it.each([
    ["en-GB", "No prep station can make Navajas, Almejas."],
    ["es-ES", "Ninguna estación de preparación puede preparar Navajas, Almejas."],
    ["ca-ES", "Cap estació de preparació no pot fer Navajas, Almejas."],
    ["ca-ES-valencia", "Cap estació de preparació no pot fer Navajas, Almejas."],
  ])("names the dishes in %s", (locale, message) => {
    expect(fill(t("station.no_default_named", locale), { dishes: "Navajas, Almejas" })).toBe(
      message,
    );
  });
});

it("uses the Station notice's Valencian verb when clearing it fails", () => {
  expect(t("station.acknowledge_error", "ca-ES-valencia")).toBe("No s’ha pogut llevar l’avís.");
});

describe("clock-stopped payment guidance", () => {
  it("keeps the whole-order unusable-clock reason on the retry path", () => {
    const key = "sale.charged_clock_unusable";
    expect(es[key]).toContain("Cobrado con tarjeta, pero el pago no se ha registrado:");
    expect(es[key]).toContain("Registrar este pago no vuelve a cobrar la tarjeta.");
  });
  it.each(["bill_pay.charged_clock_unusable"] as const)("keeps %s on automatic recovery", (key) => {
    expect(es[key]).toContain("Cobrado con tarjeta");
    expect(es[key]).toContain("no se registra hasta que se arregle la hora del servidor");
    expect(es[key]).not.toContain("vuelve a intentar");
  });
  it.each([
    [
      "ca-ES",
      "S’ha cobrat la targeta, però el pagament no es registra fins que es confirmi l’hora del servidor.",
      "S’ha cobrat la targeta, però el pagament no es registra fins que es corregeixi l’hora del servidor.",
    ],
    [
      "ca-ES-valencia",
      "S’ha cobrat la targeta, però el pagament no es registra fins que es confirme l’hora del servidor.",
      "S’ha cobrat la targeta, però el pagament no es registra fins que es corregisca l’hora del servidor.",
    ],
  ])(
    "says in one sentence that a charged card waits for the clock in %s",
    (locale, time, clock) => {
      expect(t("bill_pay.charged_clock_unconfirmed", locale)).toBe(time);
      expect(t("bill_pay.charged_clock_unusable", locale)).toBe(clock);
    },
  );
  it("says in Galician only that the PIN was wrong too many times", () => {
    expect(t("pin.throttled", "gl-ES")).toBe("Demasiados PIN incorrectos.");
  });
});

it.each(["ca-ES", "gl-ES"] as const)("localises the PIN mismatch in %s", (locale) => {
  expect(t("visit.pin_mismatch", locale)).not.toBe(t("visit.pin_mismatch", "en-GB"));
});

it.each(["ca-ES", "gl-ES"] as const)("localises the PIN steps in %s", (locale) => {
  for (const key of [
    "pin_recovery.forgot",
    "pin_recovery.prompt",
    "pin_recovery.invalid",
    "pin_recovery.resend",
    "pin_recovery.resend_countdown",
    "pin_recovery.mail_unavailable",
    "visit.current_pin",
    "visit.next",
    "visit.new_pin",
    "visit.repeat_pin",
    "visit.save",
    "manager_pin.choose",
    "manager_pin.editor",
    "manager_pin.cancel",
  ] as const)
    expect.soft(t(key, locale), key).not.toBe(t(key, "en-GB"));
});

it("says on a sent Counter order why only Remove it is offered, naming no payment step, in both languages", () => {
  expect([
    en["discount_check.placed_remove_only"],
    es["discount_check.placed_remove_only"],
  ]).toEqual([
    "A different discount cannot be given once the order is sent.",
    "Con el pedido ya enviado no se puede dar otro descuento.",
  ]);
});

it("says a receipt has no printer on this device in both languages", () => {
  expect([en["document.no_receipt_printer"], es["document.no_receipt_printer"]]).toEqual([
    "No receipt printer is assigned and switched on for this device.",
    "Este dispositivo no tiene ninguna impresora de tickets asignada y activada.",
  ]);
});

it("says no receipt printer is assigned to this device in both languages", () => {
  expect(
    (
      [
        "document.no_receipt_printer_assigned",
        "document.no_receipt_printer_assigned_copy",
        "document.no_receipt_printer_assigned_invoice",
      ] as const
    ).map((key) => [en[key], es[key]]),
  ).toEqual([
    [
      "No receipt printer is assigned to this device.",
      "Este dispositivo no tiene ninguna impresora de tickets asignada.",
    ],
    [
      "This device has no receipt printer assigned to print the copy.",
      "Este dispositivo no tiene ninguna impresora de tickets asignada para imprimir la copia.",
    ],
    [
      "No receipt printer is assigned to this device to print the invoice on.",
      "Este dispositivo no tiene ninguna impresora de tickets asignada para imprimir la factura.",
    ],
  ]);
});

it("says why a guest's own receipt was not printed, by its cause, in both languages", () => {
  expect(
    (["paid.own_receipt_no_printer", "paid.own_receipt_printer_off"] as const).map((key) => [
      en[key],
      es[key],
    ]),
  ).toEqual([
    [
      "Separate receipt not printed: no receipt printer is assigned to this device",
      "Ticket propio sin imprimir: este dispositivo no tiene ninguna impresora de tickets asignada",
    ],
    [
      "Separate receipt not printed: {printer} is switched off",
      "Ticket propio sin imprimir: {printer} está desactivada",
    ],
  ]);
});

it("says no receipt printer is available to the device in both languages", () => {
  expect([en["document.no_printers_note"], es["document.no_printers_note"]]).toEqual([
    "No receipt printer is available to this device.",
    "Este dispositivo no tiene ninguna impresora de tickets disponible.",
  ]);
});

it("says the only receipt printer is switched off in both languages", () => {
  expect([en["document.printer_off_no_other"], es["document.printer_off_no_other"]]).toEqual([
    "{item} is switched off, and this device has no other receipt printer.",
    "{item} está desactivada y este dispositivo no tiene otra impresora de tickets.",
  ]);
});

describe("till messages name the problem or the available control", () => {
  const sendsElsewhere = /manager|whoever|encargado|responsable/i;
  it.each([
    [
      "copied_bill.refused_payment_in_flight",
      "A card payment on this bill has no outcome yet.",
      "Un pago con tarjeta de esta cuenta aún no tiene resultado.",
    ],
    [
      "copied_bill.refused_refund_in_progress",
      "A card refund on this bill is still waiting for the card provider.",
      "Una devolución con tarjeta de esta cuenta sigue esperando al proveedor de pagos.",
    ],
    [
      "adjust.no_reasons",
      "No reason allows this yet.",
      "Todavía no hay ningún motivo que lo permita.",
    ],
    [
      "device.join_refused_hint",
      "It ran out of time, or a manager stopped it.",
      "Se agotó el tiempo o un responsable la detuvo.",
    ],
  ] as const)("%s states the reason or the payment status", (key, english, spanish) => {
    expect(catalogues["en-GB"]?.[key]).toBe(english);
    expect(catalogues["es-ES"]?.[key]).toBe(spanish);
  });

  it.each(["pin.invalid", "pin.throttled"] as const)(
    "the sign-in's %s ends with a full stop and names no next step, in every language",
    (key) => {
      for (const locale of Object.keys(catalogues)) {
        const text = t(key, locale);
        expect(text, locale).toMatch(/\.$/);
        expect(text, locale).not.toMatch(
          /try again|wait a moment|inténtalo|vuelve a intentarlo|espera un moment|torna-ho a provar|téntao/i,
        );
      }
    },
  );

  it("says trading is stopped until the time zone is confirmed, and names no dashboard", () => {
    const english = catalogues["en-GB"]?.["venue.time_zone_confirm"];
    const spanish = catalogues["es-ES"]?.["venue.time_zone_confirm"];
    expect(english).toBe("Trading is stopped until the venue's time zone is confirmed.");
    expect(spanish).toBe(
      "El servicio está detenido hasta que se confirme la zona horaria del local.",
    );
    expect(english).not.toMatch(/dashboard/i);
    expect(spanish).not.toMatch(/panel/i);
  });

  it.each([
    [
      "station.printer_down",
      "Tickets are still shown here.",
      "Las comandas siguen apareciendo aquí.",
    ],
    [
      "card.pending_check",
      "what this order charges cannot be changed.",
      "no se puede cambiar el importe del pedido.",
    ],
    ["bill_pay.card_pending", "{amount} is held", "en esta cuenta hasta que termine"],
    [
      "bill_refund.pending",
      "sending and firing dishes still works.",
      "enviar y marchar platos sigue funcionando.",
    ],
  ] as const)(
    "%s names the expected detail and sends nobody elsewhere",
    (key, enPlace, esPlace) => {
      const english = catalogues["en-GB"]?.[key as StringKey];
      const spanish = catalogues["es-ES"]?.[key as StringKey];
      expect(english).toContain(enPlace);
      expect(spanish).toContain(esPlace);
      expect(english).not.toMatch(sendsElsewhere);
      expect(spanish).not.toMatch(sendsElsewhere);
      expect(english).not.toContain("Check card payments");
      expect(spanish).not.toContain("Comprobar pagos con tarjeta");
    },
  );

  it("has no separate sentence pointing a pending card payment to the dashboard", () => {
    expect(Object.keys(en)).not.toContain("bill_pay.pending_where");
    expect(Object.keys(es)).not.toContain("bill_pay.pending_where");
  });

  it.each([
    ["tender.cash_at_till", "Take cash at a till.", "Cobra en efectivo en una caja."],
    ["card.pending_check", "dashboard", "panel"],
    ["card.mobile_authentication", "tap again", "vuelve a acercarlo"],
    ["copied_bill.body", "Ask the guests.", "Pregunta a los clientes."],
    ["copied_bill.refused_payments", "Answer Not paid", "Responde No ha pagado"],
    ["receipt_language.held_unsaved", "open it", "ábrelo"],
    ["invoice.held_unsaved", "open it", "ábrelo"],
    ["invoice.held_unsaved_with_receipt_language", "open it", "ábrelo"],
    ["drawer_close.slip_already_closed", "reprint the slip in Sales", "reimprimir el justificante"],
    ["table.finish_overpaid", "Refund it or keep it", "Devuélvelos o déjalos"],
    ["bill_refund.pending", "dashboard", "panel"],
    ["table.split_updated_elsewhere", "Try to Split again", "Intenta Separar de nuevo"],
    ["held.extra_blocks_raise", "open the item", "abre el producto"],
    ["held.extra_blocks_raise", "add the dish from the menu", "añade el plato desde la carta"],
    ["split.unserved_stop", "Stop these dishes and reopen", "Parar estos platos y reabrir"],
    ["meal_end.unserved_no_mark", "Choose Back", "Elige Atrás"],
    ["meal_end.unserved_no_mark", "refund its price", "devuelve su importe"],
    ["meal_end.unserved_full_invoice", "Choose Back", "Elige Atrás"],
  ] as const)("%s says what failed without a next step", (key, enGone, esGone) => {
    expect(catalogues["en-GB"]?.[key as StringKey]).not.toContain(enGone);
    expect(catalogues["es-ES"]?.[key as StringKey]).not.toContain(esGone);
  });

  it.each([
    ["department_transfer.desk_unavailable", "in the dashboard", "en el panel"],
    ["service_zone.closed", "can still be paid or moved", "se pueden cobrar o mover"],
    ["group.held_leaves_party", "another table", "otra mesa"],
    ["bill.last_bill", "Choose Finish table", "Elige Cerrar mesa"],
    ["meal_end.already_issued", "Take payment", "Cóbrala"],
    ["meal_end.unserved_dishes", "Mark dishes", "Marca como servidos"],
  ] as const)("code %s says what failed without a next step", (code, enGone, esGone) => {
    expect(codeMessage(code, "en")).not.toContain(enGone);
    expect(codeMessage(code, "es")).not.toContain(esGone);
  });
});

it("says what closing the documents window does with the receipt, in both languages", () => {
  const keys = [
    "settlement.closing_prints",
    "settlement.closing_prints_no_email",
    "settlement.closing_switched_off",
    "settlement.closing_no_printer",
    "settlement.closing_not_allowed",
  ] as const;
  expect(keys.map((key) => [en[key], es[key]])).toEqual([
    [
      "Closing prints the receipt unless you email it.",
      "Al cerrar se imprime el ticket, salvo que lo envíes por correo electrónico.",
    ],
    ["Closing prints the receipt.", "Al cerrar se imprime el ticket."],
    [
      "{printer} is switched off. The receipt will print when it is switched back on.",
      "{printer} está desactivada. El ticket se imprimirá cuando vuelva a activarse.",
    ],
    [
      "This device has no receipt printer. The receipt will print if it gets one within a day.",
      "Este dispositivo no tiene impresora de tickets. El ticket se imprimirá si este dispositivo pasa a tener una en el plazo de un día.",
    ],
    [
      "This device may not print or email receipts.",
      "Este dispositivo no puede imprimir ni enviar tickets.",
    ],
  ]);
});

it("says what happens to the receipt when the receipt printer is switched off, in both languages", () => {
  expect([
    [en["pay_equipment.printer_switched_off"], es["pay_equipment.printer_switched_off"]],
    [en["document.printer_off_choose_other"], es["document.printer_off_choose_other"]],
  ]).toEqual([
    [
      "{item} is switched off. The receipt will print when it is switched back on.",
      "{item} está desactivada. El ticket se imprimirá cuando vuelva a activarse.",
    ],
    [
      "{item} is switched off. The receipt cannot print on this printer while it is off.",
      "{item} está desactivada. El ticket no se puede imprimir en esta impresora mientras esté desactivada.",
    ],
  ]);
});

describe("Print the bill's own sentences", () => {
  it.each([
    ["en-GB", "Bill issued"],
    ["es-ES", "Cuenta emitida"],
    ["ca-ES", "Compte emès"],
    ["ca-ES-valencia", "Compte emés"],
  ])("says the bill was issued, not that paper came out, in %s", (locale, message) => {
    expect(catalogues[locale]?.["bill.issued"]).toBe(message);
  });

  it.each([
    [
      "en-GB",
      "Some dishes are not marked as served, so the bill was not printed. This device cannot mark dishes served.",
    ],
    [
      "es-ES",
      "Algunos platos no están marcados como servidos, así que no se ha impreso la cuenta. Este dispositivo no puede marcar platos como servidos.",
    ],
    [
      "ca-ES-valencia",
      "El compte no s’ha imprés perquè hi ha plats que no s’han marcat com a servits. Este dispositiu no pot marcar plats com a servits.",
    ],
  ])(
    "says the bill was not printed and this device cannot mark dishes served, in %s",
    (locale, message) => {
      expect(catalogues[locale]?.["meal_end.unserved_no_mark"]).toBe(message);
    },
  );

  it("says the till held the Valencian print because there are unserved dishes", () => {
    expect(codeMessage("meal_end.unserved_dishes", "ca-ES-valencia")).toBe(
      "El compte no s’ha imprés perquè hi ha plats que no s’han marcat com a servits.",
    );
  });

  it.each([
    [
      "en-GB",
      "This device's profile no longer lets you work on it, so it cannot print the bill for you.",
    ],
    [
      "es-ES",
      "El perfil de este dispositivo ya no te permite trabajar en él, así que no puede imprimir la cuenta.",
    ],
  ])("says the profile no longer admits the person, in %s", (locale, message) => {
    expect(catalogues[locale]?.["meal_end.not_admitted"]).toBe(message);
  });
});

it.each(["ca-ES", "ca-ES-valencia"])("describes the discount as pending in %s", (locale) => {
  const previous = currentLocale();
  onTestFinished(() => setLocale(previous));
  setLocale(locale);
  const facts = factLines(
    { action: "discount_percent", percentBp: 1000, reasonId: "regular", note: null },
    {
      reduction: "1.10",
      nominalValue: "1.10",
      billTotal: { before: "11.00", after: "9.90" },
      needsApproval: null,
      lines: [],
    },
    "9.90",
  );
  expect(facts).toEqual(["El compte quedarà en 9,90\u00a0€ (ara suma 11,00\u00a0€)"]);
});

describe("Print the bill's refused wording", () => {
  it.each([
    [
      "en-GB",
      "The bill was not printed and no receipt was issued. Nothing on the bill has changed.",
    ],
    [
      "es-ES",
      "La cuenta no se ha impreso y no se ha emitido ningún ticket. La cuenta no ha cambiado.",
    ],
  ])("says in %s that nothing happened", (locale, message) => {
    expect(catalogues[locale]?.["meal_end.refused"]).toBe(message);
  });

  it.each([
    [
      "en-GB",
      "This bill's receipt cannot be filed with the tax agency as it stands, so no receipt was issued and nothing was printed. The same request would be refused again.",
    ],
    [
      "es-ES",
      "El ticket de esta cuenta no se puede registrar en Hacienda tal como está, así que no se ha emitido ningún ticket y no se ha impreso nada. Se volvería a rechazar la misma solicitud.",
    ],
    [
      "ca-ES",
      "El tiquet d’aquest compte, tal com està, no es pot enviar a l’Agència Tributària. No s’ha emès cap tiquet ni s’ha imprès res. El servidor tornaria a refusar la mateixa sol·licitud.",
    ],
    [
      "ca-ES-valencia",
      "El tiquet d’este compte, tal com està, no es pot enviar a l’Agència Tributària. No s’ha emés cap tiquet ni s’ha imprés res. El servidor tornaria a refusar la mateixa sol·licitud.",
    ],
  ])("says in %s that a bill's receipt cannot be filed", (locale, message) => {
    expect(catalogues[locale]?.["meal_end.cannot_file"]).toBe(message);
  });

  it.each([
    [
      "en-GB",
      "Some dishes are not marked as served, so the bill was not printed. Refunding a dish on a full invoice that names the customer issues an invoice for the refund.",
    ],
    [
      "es-ES",
      "Algunos platos no están marcados como servidos, así que no se ha impreso la cuenta. Si devuelves el importe de un plato de una factura completa a nombre de un cliente, se emite una factura por la devolución.",
    ],
    [
      "ca-ES",
      "El compte no s’ha imprès perquè hi ha plats que no s’han marcat com a servits. Si es retorna l’import d’un plat d’una factura completa amb el nom del client, s’emet una factura per la devolució.",
    ],
    [
      "ca-ES-valencia",
      "El compte no s’ha imprés perquè hi ha plats que no s’han marcat com a servits. Si es retorna l’import d’un plat d’una factura completa amb el nom del client, s’emet una factura per la devolució.",
    ],
  ])(
    "says in %s that the bill was not printed and that refunding a dish on a full invoice naming a customer issues a corrective invoice",
    (locale, message) => {
      expect(catalogues[locale]?.["meal_end.unserved_full_invoice"]).toBe(message);
    },
  );
});

describe("the Finish table lines on a dish given free", () => {
  it("omits the retired cancellation prompts in every language", () => {
    for (const catalogue of Object.values(catalogues)) {
      expect("cancel_item.with_free" in catalogue).toBe(false);
      expect("cancel_item.free_served" in catalogue).toBe(false);
    }
  });
  it.each([
    ["en-GB", "finish_table.free_kept", "Given free: no refund"],
    ["es-ES", "finish_table.free_kept", "Por invitación: no se devuelve dinero"],
  ])("reads in %s for %s", (locale, key, line) => {
    expect(catalogues[locale]?.[key as StringKey]).toBe(line);
  });
});

describe("Give money back's words", () => {
  it("keeps the approved words for the extra and the dishes, in both languages", () => {
    for (const catalogue of Object.values(catalogues)) {
      expect(catalogue).not.toHaveProperty(["give_back.extra_hint"]);
      expect(catalogue).not.toHaveProperty(["give_back.cancelled_owed"]);
      expect(catalogue).not.toHaveProperty(["give_back.cancelled_back"]);
      expect(catalogue).not.toHaveProperty(["bill_pay.zero_menu_confirm"]);
    }
    const keys = [
      "give_back.what_for",
      "give_back.extra",
      "give_back.extra_too",
      "give_back.extra_amount",
    ] as const;
    expect(keys.map((key) => [en[key], es[key]])).toEqual([
      ["What is the refund for?", "¿Qué se devuelve?"],
      ["Overpaid", "Pagado de más"],
      ["Refund the overpaid amount too ({amount})", "Devolver también lo pagado de más ({amount})"],
      ["Extra to refund", "Pagado de más a devolver"],
    ]);
  });

  it("titles the extra paid on top Overpaid in Catalan and Galician, as the till's own word", () => {
    expect(["ca-ES", "ca-ES-valencia", "gl-ES"].map((l) => t("give_back.extra", l))).toEqual([
      "Pagat de més",
      "Pagat de més",
      "Pago de máis",
    ]);
  });

  // Owner, 24 Nov: "we shouldn't assume the excess is tip". A payment's own tip is refunded
  // separately, so other refund strings may rightly say "tip".
  const PAID_ON_TOP = ["give_back.extra", "give_back.extra_amount", "give_back.extra_too"];
  const callingPaidOnTopATip = (all: Record<string, Partial<Record<string, string>>>) =>
    Object.entries(all).flatMap(([locale, catalogue]) =>
      PAID_ON_TOP.filter((key) => /\btip\b|propina|gorxeta/i.test(catalogue[key] ?? "")).map(
        (key) => `${locale} ${key}`,
      ),
    );

  it("lists every refund string named for the money paid on top", () => {
    const named = Object.keys(en).filter((key) => /^give_back\..*(extra|overpaid)/.test(key));
    expect(named.sort()).toEqual([...PAID_ON_TOP].sort());
  });

  it("never calls the money paid on top a tip, in any language", () => {
    expect(callingPaidOnTopATip(catalogues)).toEqual([]);
  });

  it("lets another refund string speak of a payment's own tip", () => {
    const told = { ...en, "give_back.uw_stop_hint": "Also refunds the tip left on the card." };
    expect(callingPaidOnTopATip({ en: told })).toEqual([]);
    expect(callingPaidOnTopATip({ en: { ...told, "give_back.extra": "The tip" } })).toEqual([
      "en give_back.extra",
    ]);
  });
});

describe("invoice and receipt corrections", () => {
  const correctionJargon = /(?<!\p{L})(?:corrective|rectific\p{L}*)(?!\p{L})/iu;
  const prose = (text: string) => text.replace(/\{[^}]*\}/g, "");

  it.each([
    ["Ticket rectificativo", false],
    ["No s'ha registrat la rectificació", false],
    ["Se rectificó", false],
    ["Corrective receipt", false],
    ["Corrección de ticket", true],
    ["Receipt correction", true],
  ])("judges %j as allowed: %s", (text, allowed) => {
    expect(correctionJargon.test(prose(text))).toBe(!allowed);
  });

  it.each(Object.keys(catalogues))("%s uses plain words for invoice changes", (locale) => {
    const jargon = Object.entries(catalogues[locale]!).filter(([, label]) =>
      correctionJargon.test(prose(label)),
    );
    expect(jargon.map(([key]) => key)).toEqual([]);
  });

  it.each(["en", "es", "ca-ES", "ca-ES-valencia"])(
    "%s refusals use plain words for invoice changes",
    (language) => {
      const jargon = codeMessages(CODE_TABLES, "codes", language).filter(([, text]) =>
        correctionJargon.test(prose(text)),
      );
      expect(jargon.map(([key]) => key)).toEqual([]);
    },
  );

  it.each(["en", "es", "ca-ES", "ca-ES-valencia"])(
    "%s help uses plain words for invoice changes",
    (locale) => {
      const jargon = (Object.keys(helpEn) as HelpKey[]).filter((key) =>
        correctionJargon.test(prose(helpText(key, locale))),
      );
      expect(jargon).toEqual([]);
    },
  );

  it.each([
    [
      "en-GB",
      "This cancels receipt A/7 and reopens the bill.",
      "This cancels invoice A/7 to Example Trading SL and reopens the bill.",
    ],
    [
      "es-ES",
      "Esto anula el ticket A/7 y reabre la cuenta.",
      "Esto anula la factura A/7 de Example Trading SL y reabre la cuenta.",
    ],
    [
      "ca-ES",
      "S’anul·la el tiquet A/7 i es torna a obrir el compte.",
      "S’anul·la la factura A/7 (Example Trading SL) i es torna a obrir el compte.",
    ],
    [
      "ca-ES-valencia",
      "S’anul·la el tiquet A/7 i es torna a obrir el compte.",
      "S’anul·la la factura A/7 (Example Trading SL) i es torna a obrir el compte.",
    ],
  ])(
    "%s names the receipt or invoice the till will cancel before reopening",
    (locale, receipt, invoice) => {
      const values = { number: "A/7", customer: "Example Trading SL" };
      expect(fill(t("split.payment_scope", locale), values)).toBe(receipt);
      expect(fill(t("split.payment_scope_full", locale), values)).toBe(invoice);
    },
  );

  it.each<[StringKey, string, string]>([
    [
      "find_page.replacement",
      "Replacement receipt correction",
      "Corrección de ticket por sustitución",
    ],
    [
      "find_page.full-replacement",
      "Replacement invoice correction",
      "Corrección de factura por sustitución",
    ],
  ])("%s", (key, english, spanish) => {
    expect(en[key]).toBe(english);
    expect(es[key]).toBe(spanish);
  });

  it.each(["en-GB", "es-ES"])("%s no longer says money back receipt", (locale) => {
    const named = Object.entries(catalogues[locale]!).filter(([, text]) =>
      /money[- ]back receipt|ticket de devolución/i.test(text),
    );
    expect(named).toEqual([]);
  });
});

function codeMessages(value: unknown, at: string, language = "es"): [string, string][] {
  if (typeof value !== "object" || value === null) return [];
  const entry = value as Record<string, unknown>;
  if (typeof entry.es === "string") {
    const text = entry[language];
    return typeof text === "string" ? [[at, text]] : [];
  }
  return Object.entries(entry).flatMap(([key, inner]) =>
    codeMessages(inner, `${at}.${key}`, language),
  );
}

// Weaker than its name: it reads as text only `es` in strings.ts, `helpEs` and the tables in
// `CODE_TABLES`, not Spanish written inline in codes.ts's message functions or in components, nor
// the guide pages.
describe("the till's Spanish uses one word per thing (design §7.18)", () => {
  const texts: [string, string][] = [
    ...Object.entries(es),
    ...Object.entries(helpEs).map(([key, text]): [string, string] => [`help:${key}`, text]),
    ...codeMessages(CODE_TABLES, "codes"),
  ];
  // The dashboard's own tab name, quoted as the dashboard shows it.
  const prose = (text: string) => text.replace(/\{[^}]*\}/g, "").replace(/pestaña Recibos/g, "");

  const KITCHEN_STATION_COMANDA_KEYS = new Set<string>([
    "station.printer_down",
    "move_station.refused.ticket.made_here",
    "table.print_problem",
    "table.print_problem_sent",
  ]);
  const PHYSICAL_READ_KEYS = new Set<string>(["equipment.nfc_read_error"]);
  const NONE = new Set<string>();
  const dropped: [RegExp, ReadonlySet<string>][] = [
    [/(?<!\p{L})recibos?(?!\p{L})/iu, NONE],
    [/(?<!\p{L})comandas?(?!\p{L})/iu, KITCHEN_STATION_COMANDA_KEYS],
    [/(?<!\p{L})tpv(?!\p{L})/iu, NONE],
    [/(?<!\p{L})terminal(es)?(?!\p{L})(?! de camarero| de mano)/iu, NONE],
    [/intentar de nuevo/iu, NONE],
    [/(?<!\p{L})(vuelve|volver) a consultar/iu, NONE],
    [/reinténtalo/iu, NONE],
    [/no se han? podido (volver a )?(cargar|consultar)/iu, NONE],
    [/no se (pudo|pudieron) (volver a )?consultar/iu, NONE],
    [/no se (pudo|pudieron|han? podido) (volver a )?leer/iu, PHYSICAL_READ_KEYS],
    [/orden de plato/iu, NONE],
  ];

  it("reads the catalogue, the help text and the codes' tables, nested and refund tables included", () => {
    const keys = texts.map(([key]) => key);
    expect(keys).toContain("table.draft_read_failed");
    expect(keys).toContain("help:help.kitchen.card");
    expect(keys).toContain("codes.CODE_MESSAGES.server.internal");
    expect(keys).toContain("codes.DEFERRED_INELIGIBLE.prior_tender");
    expect(keys).toContain("codes.GIVE_BACK_NEVER_RECORDED.voided");
    expect(keys).toContain("codes.GIVE_BACK_RECORDS_NEED_CHECKING.receipt");
  });

  it("allows each exception only where it still says its word", () => {
    const byKey = new Map(texts);
    const stale = dropped.flatMap(([word, allowed]) =>
      [...allowed].filter((key) => !word.test(prose(byKey.get(key) ?? ""))),
    );
    expect(stale).toEqual([]);
  });

  it("says none of the dropped words", () => {
    const offenders = texts.flatMap(([key, text]) =>
      dropped
        .filter(([word, allowed]) => word.test(prose(text)) && !allowed.has(key))
        .map(([word]) => `${key} (${String(word)}): ${text}`),
    );
    expect(offenders).toEqual([]);
  });

  it.each([
    ["Imprime el ticket en la caja.", true],
    ["Terminales de camarero y terminal de mano", true],
    ["XTPVplus", true],
    ["No se pudo cargar el pedido.", true],
    ["Abre el tpv.", false],
    ["Abre el terminal.", false],
    ["No se pudieron leer los pedidos.", false],
    ["Vuelve a consultar tus horas.", false],
  ])("judges %j as allowed: %s", (text, allowed) => {
    expect(dropped.some(([word]) => word.test(prose(text)))).toBe(!allowed);
  });
});

it.each(
  Object.entries(catalogues).flatMap(([locale, catalogue]) =>
    (["paid.pay_the_rest", "split_equally.next_guest"] as const).flatMap((key) =>
      catalogue[key] === undefined ? [] : [[key, locale, catalogue[key]] as const],
    ),
  ),
)(
  "keeps the dot of %s with its word, so a wrap puts the amount on its own line (%s)",
  (_key, _locale, label) => {
    expect(label).toMatch(/\S\u00a0· \{amount\}$/);
  },
);

it("warns about the unanswered card in Valencian", () => {
  expect(t("bill_pay.unanswered_card", "ca-ES-valencia")).toBe(
    "La targeta de {amount} no ha tingut resposta i pot ser que s’haja cobrat.",
  );
  expect(t("bill_pay.earlier_pending", "ca-ES-valencia")).toBe(
    "El pagament anterior de {amount} amb targeta encara no ha tingut resposta.",
  );
});

it("uses the device chooser's own wording for a failed save in Valencian", () => {
  expect(t("device.chooser.save_failed", "ca-ES-valencia")).toBe(
    "No s’ha pogut guardar esta tria en este dispositiu.",
  );
});

it("ends staff and schedule empty sentences with a full stop", () => {
  for (const locale of Object.keys(catalogues)) {
    for (const key of [
      "login.no_staff",
      "schedule.shifts_empty",
      "schedule.swaps_empty",
      "schedule.absences_empty",
    ] as const)
      expect(t(key, locale)).toMatch(/\.$/);
  }
});

it("words closing a paid bill in every language the till ships", () => {
  const words = [
    "action.print_receipt",
    "payment.email_receipt",
    "payment.print_invoice",
    "payment.email_invoice",
    "close_paid.closed",
    "deferred_close.close",
    "payment.receipt_no_way",
  ] as const;
  const shown = Object.keys(catalogues)
    .filter((locale) => locale.includes("-"))
    .map((locale) => [locale, ...words.map((key) => t(key, locale))]);
  expect(shown.sort()).toEqual([
    [
      "ca-ES",
      "Imprimeix el tiquet",
      "Envia per correu",
      "Imprimeix la factura",
      "Envia la factura",
      "Compte tancat.",
      "Tanca el compte",
      "El tiquet no es pot imprimir ni enviar per correu electrònic.",
    ],
    [
      "ca-ES-valencia",
      "Imprimix el tiquet",
      "Envia per correu",
      "Imprimix la factura",
      "Envia la factura",
      "Compte tancat.",
      "Tanca el compte",
      "El tiquet no es pot imprimir ni enviar per correu electrònic.",
    ],
    [
      "en-GB",
      "Print receipt",
      "Email receipt",
      "Print invoice",
      "Email invoice",
      "Bill closed.",
      "Close bill",
      "The receipt cannot be printed or emailed.",
    ],
    [
      "es-ES",
      "Imprimir ticket",
      "Enviar por correo",
      "Imprimir factura",
      "Enviar factura",
      "Cuenta cerrada.",
      "Cerrar cuenta",
      "El ticket no se puede imprimir ni enviar por correo.",
    ],
    [
      "eu-ES",
      "Inprimatu tiketa",
      "Bidali tiketa posta elektronikoz",
      "Inprimatu faktura",
      "Bidali faktura posta elektronikoz",
      "Kontua itxita.",
      "Itxi kontua",
      "Tiketa ezin da inprimatu, ezta e-postaz bidali ere.",
    ],
    [
      "gl-ES",
      "Imprime o tícket",
      "Envía por correo",
      "Imprime a factura",
      "Envía a factura",
      "Conta pechada.",
      "Pecha a conta",
      "O tícket non se pode imprimir nin enviar por correo.",
    ],
  ]);
});

it("words the invoice a waiting customer's bill issues in every language the till ships", () => {
  const words = (locale: string) =>
    (["floor.job_invoice_to_issue", "floor.job_to_issue_short"] as const).map((key) =>
      t(key, locale),
    );
  expect(words("en-GB")).toEqual(["Invoice to issue", "To issue"]);
  expect(words("es-ES")).toEqual(["Emitir la factura", "Emitir"]);
  expect(words("ca-ES")).toEqual(["Emet la factura", "Emet"]);
  expect(words("ca-ES-valencia")).toEqual(["Emet la factura", "Emet"]);
  expect(words("gl-ES")).toEqual(["Emite a factura", "Emite"]);
  expect(words("eu-ES")).toEqual(["Igorri faktura", "Igorri"]);
});

it("uses the refund field's Valencian words for an unavailable drawer", () => {
  const locale = "ca-ES-valencia";
  expect(t("give_back.drawer_unavailable", locale)).toBe("Este calaix no està disponible.");
});
