import { describe, expect, it } from "vitest";
import { fill } from "./t.js";
import { CODE_TABLES, codeMessage } from "./codes.js";
import { helpEs } from "./help-strings.js";
import { catalogues, en, es, type StringKey } from "./strings.js";

it.each([
  ["en-GB", "Sales and tax", "Card readers"],
  ["es-ES", "Ventas e impuestos", "Lectores de tarjetas"],
])("points staff to the renamed dashboard pages in %s", (locale, reportSection, readers) => {
  expect(catalogues[locale]?.["bill_pay.card_recovery"]).toContain(reportSection);
  expect(codeMessage("reader.not_found", locale)).toContain(readers);
});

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
      "No sale was recorded. Trying again without changes will not help.",
      "No invoice was recorded. Trying again without changes will not help.",
      "for the tax agency",
      "If it has a full invoice, check its customer's details; if they are right, this is a fault in Waitron.",
    ],
    [
      "es-ES",
      "No se ha registrado la venta. Volver a intentarlo sin hacer cambios no servirá de nada.",
      "No se ha registrado ninguna factura. Volver a intentarlo sin hacer cambios no servirá de nada.",
      "para Hacienda",
      "Si lleva factura completa, revisa los datos del cliente; si son correctos, es un fallo de Waitron.",
    ],
  ])(
    "explains why retrying a permanent refusal in %s will not help",
    (locale, saleOutcome, placeOutcome, filing, nextStep) => {
      const catalogue = catalogues[locale];
      expect(catalogue?.["sale.refused"]).toContain(saleOutcome);
      expect(catalogue?.["place.refused"]).toContain(placeOutcome);
      expect(catalogue?.["place.refused"]).toContain(filing);
      expect(catalogue?.["sale.refused"]).toContain(nextStep);
      expect(catalogue?.["place.refused"]).toContain(nextStep);
    },
  );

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

describe("the Spanish strings call a restaurant menu a carta", () => {
  // «menú» is kept for a set menu (owner, 2026-11-23); every other "menu" the till's catalogue
  // strings mean is a restaurant menu, and no string here calls a popover a menu, which in the
  // dashboard keeps "menú". Weaker than its name: only the catalogue in
  // strings.ts is read, not the Spanish in codes.ts or allergen-names.ts, so a code message saying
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
      "set_menu.folders",
      "set_menu.in_menu",
      "set_menu.many",
      "set_menu.none_maybe_cheaper",
      "set_menu.not_cheapest",
      "set_menu.one",
      "table.move_dishes_cancelled",
    ]);
  });

  it("names the menu switcher and the zone's menus with carta", () => {
    expect(catalogues["es-ES"]?.["menu.switcher"]).toBe("Carta");
    expect(catalogues["es-ES"]?.["service_zone.refresh"]).toBe("Actualizar cartas");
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

  // "Pago aplazado" is the owner's word for a deferred payment (2026-11-11), not snooze.
  const DEFERRED_PAYMENT_KEYS = new Set<StringKey>([
    "find_page.deferred",
    "find_page.joined_deferred",
    "floor.deferred",
    "table.bill_deferred",
    "waiting.deferred_not_handed_over",
    "deferred_close.title",
    "deferred_close.ticket_unread",
    "deferred_close.already_closed",
    "deferred_close.counter_full_invoice",
  ]);

  it("has no Spanish catalogue string that says aplazar, other than a deferred payment", () => {
    const snoozeTermEntries = Object.entries(catalogues["es-ES"] ?? {}).filter(
      ([key, text]) => /aplaz/i.test(text) && !DEFERRED_PAYMENT_KEYS.has(key as StringKey),
    );
    expect(snoozeTermEntries).toEqual([]);
    for (const key of DEFERRED_PAYMENT_KEYS) {
      expect(catalogues["es-ES"]?.[key]).toMatch(/pago aplazado/i);
    }
  });
});

describe("the Finish table refusal for a bill that owes nothing but holds money", () => {
  it.each([
    [
      "en-GB",
      "A bill on this table owes nothing but still holds money. Refund it before finishing the table",
    ],
    [
      "es-ES",
      "Una cuenta de esta mesa no debe nada pero aún tiene dinero. Devuélvelo antes de cerrar la mesa",
    ],
  ])("says what to do in %s", (locale, message) => {
    expect(catalogues[locale]?.["table.finish_bill_holds_money"]).toBe(message);
  });
});

describe("the discard refusal for a held order that still holds money", () => {
  it.each([
    ["en-GB", "This order still holds money from a payment. Refund it before discarding the order"],
    ["es-ES", "Este pedido aún tiene dinero de un pago. Devuélvelo antes de descartar el pedido"],
  ])("says what to do in %s", (locale, message) => {
    expect(catalogues[locale]?.["held.discard_holds_money"]).toBe(message);
  });
});

it.each([
  ["en-GB", "Search"],
  ["es-ES", "Buscar"],
])("labels the menu search simply in %s", (locale, label) => {
  expect(catalogues[locale]?.["menu.search"]).toBe(label);
});

describe("the floor's held chip, the Waiting chip's own word, and no retenido in the catalogue", () => {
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

  it("the Waiting chip does not use held's word", () => {
    const waiting = es["signal.wait_warm"].toLowerCase();
    expect(waiting).not.toContain(es["table.group_held"].toLowerCase());
    expect(es["signal.wait_warm"]).not.toBe(en["signal.wait_warm"]);
  });
});

describe("the Find a bill state filter calls a set-aside order by Counter's word", () => {
  it.each([
    ["English", en],
    ["Spanish", es],
  ])("in %s", (_, table) => {
    expect(table["find_page.held"].toLowerCase()).toContain(table["counter.floor_parked"]);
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

  it("says waiting with the Waiting chip's word, not held's", () => {
    const waiting = es["signal.wait_warm"].toLowerCase();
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

describe("the advice for a whole payment refused while an unanswered bill payment holds the bill", () => {
  it.each(["en-GB", "es-ES"])(
    "bill_pay.unconfirmed_elsewhere (%s) names the button that reopens that payment, then Check again",
    (locale) => {
      const strings = catalogues[locale]!;
      const message = strings["bill_pay.unconfirmed_elsewhere"]!;
      expect(message).toContain(strings["action.pay"]!);
      expect(message.toLowerCase()).not.toContain(strings["bill_pay.way_items"]!.toLowerCase());
      expect(message).toContain(strings["bill_pay.recheck"]!);
      expect(message.indexOf(strings["action.pay"]!)).toBeLessThan(
        message.indexOf(strings["bill_pay.recheck"]!),
      );
    },
  );

  it.each(["en-GB", "es-ES"])(
    "bill_pay.unconfirmed_elsewhere_handheld (%s) names a handheld's Pay button, then Check again",
    (locale) => {
      const strings = catalogues[locale]!;
      const message = strings["bill_pay.unconfirmed_elsewhere_handheld"]!;
      expect(message).toContain(strings["action.pay"]!);
      expect(message).not.toContain(strings["bill_pay.way_items"]!);
      expect(message.indexOf(strings["action.pay"]!)).toBeLessThan(
        message.indexOf(strings["bill_pay.recheck"]!),
      );
    },
  );

  it.each(["bill_pay.unconfirmed_elsewhere", "bill_pay.unconfirmed_elsewhere_handheld"] as const)(
    "%s calls it a payment in Spanish, as bill_pay.unconfirmed does",
    (key) => {
      expect(catalogues["es-ES"]![key]).toMatch(/^Un pago de esta cuenta/);
    },
  );
});

describe("the till's comp words follow the Discount window's (design D10)", () => {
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
  const compKeys = (strings: Record<string, string>) =>
    Object.entries(strings).filter(
      ([key]) =>
        COMP_PREFIXES.some((prefix) => key.startsWith(prefix)) || key === "table.discount_bill",
    );

  it.each([
    ["en", en],
    ["es", es],
  ])("titles the bill's comp with the Discount window's word (%s)", (_, strings) => {
    const word = strings["comp.title"].replace(/…$/, "");
    expect(strings["table.discount_bill"].startsWith(word)).toBe(true);
    expect(strings["adjust.discount_bill_title"].startsWith(word)).toBe(true);
  });

  it.each([
    ["en", en],
    ["es", es],
  ])("has no Discount by choice left (%s)", (_, strings) => {
    for (const key of ["adjust.kind", "adjust.kind_percent", "adjust.kind_amount"]) {
      expect(Object.keys(strings)).not.toContain(key);
    }
  });

  it.each([
    ["en", en],
    ["es", es],
  ])("names a free comp with the Free choice's word (%s)", (_, strings) => {
    const free = strings["comp.free"].toLowerCase();
    expect(strings["comp.make_free"].toLowerCase()).toContain(free);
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
  it.each([
    ["en", en],
    ["es", es],
  ] as const)("%s", (_, strings) => {
    const pairs = [
      ["discount_check.remove_named", "discount_check.remove"],
      ["discount_check.replace_named", "discount_check.replace"],
      ["discount_check.keep_named", "discount_check.keep"],
      ["discount_check.change_amount_named", "discount_check.change_amount"],
      ["discount_check.remove_whole_named", "discount_check.remove_whole"],
      ["bill_discount.remove_named", "action.remove"],
      ["bill_discount.remove_dish", "action.remove"],
    ] as const satisfies readonly (readonly [StringKey, StringKey])[];
    for (const [named, shown] of pairs) {
      expect(fill(strings[named], { name: "X", dish: "X" }), named).toContain(strings[shown]);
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

  it.each(["sale.clock_unusable_check"] as const)("%s names the button by its label", (key) => {
    expect(en[key]).toContain(`“${en["staff_notice.check_time"]}”`);
    expect(es[key]).toContain(`«${es["staff_notice.check_time"]}»`);
  });
});

describe("the no-prep-station refusal that names its dishes", () => {
  it.each([
    [
      "en-GB",
      "No prep station can make Navajas, Almejas. Fix this in the dashboard, on the Prep stations page.",
    ],
    [
      "es-ES",
      "Ninguna estación de preparación puede preparar Navajas, Almejas. Corrígelo en el panel, en la página Estaciones de preparación.",
    ],
  ])("names the dishes in %s", (locale, message) => {
    expect(
      fill(catalogues[locale]!["station.no_default_named"]!, { dishes: "Navajas, Almejas" }),
    ).toBe(message);
  });
});

describe("clock-stopped payment guidance", () => {
  it("keeps the whole-order unusable-clock reason on the retry path", () => {
    const key = "sale.charged_clock_unusable";
    expect(es[key]).toContain("Cobrado con tarjeta, pero el pago no se ha registrado:");
    expect(es[key]).toContain("No vuelvas a cobrar");
    expect(es[key]).toContain("vuelve a intentar este pago");
    expect(es[key]).toContain("sin cobrar otra vez");
  });
  it.each(["bill_pay.charged_clock_unusable"] as const)("keeps %s on automatic recovery", (key) => {
    expect(es[key]).toContain("Cobrado con tarjeta, pero el pago no se ha registrado:");
    expect(es[key]).toContain("No vuelvas a cobrar");
    expect(es[key]).toContain("registra automáticamente");
    expect(es[key]).not.toContain("vuelve a intentar");
  });
});

it("says on a sent Counter order why only Remove it is offered, naming no payment step, in both languages", () => {
  expect([
    en["discount_check.placed_remove_only"],
    es["discount_check.placed_remove_only"],
  ]).toEqual([
    "A different discount cannot be given once the order is sent. Remove it, then try again.",
    "Con el pedido ya enviado no se puede dar otro descuento. Quítalo y vuelve a intentarlo.",
  ]);
});

it("says a receipt has no printer on this device, and what to do, in both languages", () => {
  expect([en["document.no_receipt_printer"], es["document.no_receipt_printer"]]).toEqual([
    "No receipt printer is assigned and switched on for this device. Choose one in Equipment, then try again.",
    "Este dispositivo no tiene ninguna impresora de tickets asignada y activada. Elige una en Equipo e inténtalo de nuevo.",
  ]);
});

it("says no receipt printer is assigned to this device, and what to do, in both languages", () => {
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
      "No receipt printer is assigned to this device. Choose one in Equipment, then try again.",
      "Este dispositivo no tiene ninguna impresora de tickets asignada. Elige una en Equipo e inténtalo de nuevo.",
    ],
    [
      "No receipt printer is assigned to this device. Choose one in Equipment, or print the copy from another device.",
      "Este dispositivo no tiene ninguna impresora de tickets asignada. Elige una en Equipo o imprime la copia desde otro dispositivo.",
    ],
    [
      "No receipt printer is assigned to this device to print the invoice on. Choose one in Equipment, then try again.",
      "Este dispositivo no tiene ninguna impresora de tickets asignada para imprimir la factura. Elige una en Equipo e inténtalo de nuevo.",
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
      "Own receipt not printed: no receipt printer is assigned to this device",
      "Ticket propio sin imprimir: este dispositivo no tiene ninguna impresora de tickets asignada",
    ],
    [
      "Own receipt not printed: {printer} is switched off",
      "Ticket propio sin imprimir: {printer} está desactivada",
    ],
  ]);
});

it("says no receipt printer is available to the device, and to print elsewhere, in both languages", () => {
  expect([en["document.no_printers_note"], es["document.no_printers_note"]]).toEqual([
    "No receipt printer is available to this device. Print the receipt from another device.",
    "Este dispositivo no tiene ninguna impresora de tickets disponible. Imprime el ticket desde otro dispositivo.",
  ]);
});

it("says the only receipt printer is switched off, and to print elsewhere, in both languages", () => {
  expect([en["document.printer_off_no_other"], es["document.printer_off_no_other"]]).toEqual([
    "{item} is switched off, and this device has no other receipt printer. Print from another device.",
    "{item} está desactivada y este dispositivo no tiene otra impresora de tickets. Imprime desde otro dispositivo.",
  ]);
});

describe("till texts say where a problem is put right", () => {
  const sendsElsewhere = /manager|whoever|encargado|responsable/i;
  it.each([
    ["venue.time_zone_confirm", "dashboard", "panel"],
    ["station.printer_down", "the dashboard, under Printers.", "el panel, en Impresoras."],
    [
      "device.join_refused_hint",
      "“Add a device” in the dashboard, under Devices",
      "«Añadir un dispositivo» en el panel, en Dispositivos",
    ],
    ["card.pending_check", "under Check card payments", "en Comprobar pagos con tarjeta"],
    ["adjust.no_reasons", "under Cancellations and discounts", "en Cancelaciones y descuentos"],
    ["sale.clock_unusable", "under Box status", "en Estado del servidor"],
    ["bill_pay.card_pending", "under Check card payments", "en Comprobar pagos con tarjeta"],
    ["bill_pay.pending_where", "under Check card payments", "en Comprobar pagos con tarjeta"],
    ["bill_refund.pending", "under Check card payments", "en Comprobar pagos con tarjeta"],
    [
      "copied_bill.refused_payment_in_flight",
      "under Check card payments",
      "en Comprobar pagos con tarjeta",
    ],
    [
      "copied_bill.refused_refund_in_progress",
      "under Check card payments",
      "en Comprobar pagos con tarjeta",
    ],
    ["staff_notice.see_box_status", "Box status", "Estado del servidor"],
  ] as const)(
    "%s says where it is put right and sends nobody elsewhere",
    (key, enPlace, esPlace) => {
      const english = catalogues["en-GB"]?.[key as StringKey];
      const spanish = catalogues["es-ES"]?.[key as StringKey];
      expect(english).toContain(enPlace);
      expect(spanish).toContain(esPlace);
      expect(english).not.toMatch(sendsElsewhere);
      expect(spanish).not.toMatch(sendsElsewhere);
    },
  );
});

it("says what closing the documents window does with the receipt, in both languages", () => {
  const keys = [
    "settlement.closing_prints",
    "settlement.closing_prints_no_email",
    "settlement.closing_switched_off",
    "settlement.closing_no_printer",
    "settlement.closing_no_printer_no_email",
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
      "This device has no receipt printer. Choose one above or email the receipt, or it prints if this device gets one within a day.",
      "Este dispositivo no tiene impresora de tickets. Elige una arriba o envía el ticket por correo; si no, se imprimirá si este dispositivo pasa a tener una en el plazo de un día.",
    ],
    [
      "This device has no receipt printer. Choose one above, or the receipt prints if this device gets one within a day.",
      "Este dispositivo no tiene impresora de tickets. Elige una arriba; si no, el ticket se imprimirá si este dispositivo pasa a tener una en el plazo de un día.",
    ],
    [
      "This device may not print or email receipts. Print it from Find a bill on a till that can.",
      "Este dispositivo no puede imprimir ni enviar tickets. Imprímelo desde Buscar cuenta en una caja que pueda.",
    ],
  ]);
});

it("says whether a switched-off receipt printer still gets the ticket, in both languages", () => {
  expect([
    [en["pay_equipment.printer_switched_off"], es["pay_equipment.printer_switched_off"]],
    [en["document.printer_off_choose_other"], es["document.printer_off_choose_other"]],
  ]).toEqual([
    [
      "{item} is switched off: unless you choose another, the ticket will print when it is switched back on",
      "{item} está desactivada: si no eliges otra, el ticket se imprimirá cuando vuelva a activarse",
    ],
    [
      "{item} is switched off: unless you choose another, no ticket will print.",
      "{item} está desactivada: si no eliges otra, no se imprimirá el ticket.",
    ],
  ]);
});

describe("Print the bill's own sentences", () => {
  it.each([
    ["en-GB", "Bill issued"],
    ["es-ES", "Cuenta emitida"],
  ])("says the bill was issued, not that paper came out, in %s", (locale, message) => {
    expect(catalogues[locale]?.["bill.issued"]).toBe(message);
  });

  it.each([
    [
      "en-GB",
      "Choose Back to take off dishes the guests will not have. If a dish never arrives, refund its price from the receipt after payment.",
    ],
    [
      "es-ES",
      "Elige Atrás para quitar los platos que los clientes no vayan a tomar. Si un plato no llega, devuelve su importe desde el ticket después del cobro.",
    ],
  ])("offers no Mark served where none is drawn, in %s", (locale, message) => {
    expect(catalogues[locale]?.["meal_end.unserved_no_mark"]).toBe(message);
  });

  it.each([
    [
      "en-GB",
      "This device's profile no longer lets you work on it, so it cannot print the bill for you. Log in on a device whose profile allows it.",
    ],
    [
      "es-ES",
      "El perfil de este dispositivo ya no te deja trabajar en él, así que no puede imprimir la cuenta por ti. Inicia sesión en un dispositivo cuyo perfil te admita.",
    ],
  ])("says the profile no longer admits the person, in %s", (locale, message) => {
    expect(catalogues[locale]?.["meal_end.not_admitted"]).toBe(message);
  });
});

describe("Print the bill's refused wording", () => {
  it.each([
    [
      "en-GB",
      "The bill was not printed and no ticket was issued. Nothing on the bill has changed.",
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
      "This bill's ticket cannot be filed with the tax agency as it stands, so no ticket was issued and nothing was printed. Trying again will not help. If this bill has a full invoice, check its customer's details.",
    ],
    [
      "es-ES",
      "El ticket de esta cuenta no se puede registrar en Hacienda tal como está, así que no se ha emitido ningún ticket y no se ha impreso nada. Reintentar no servirá de nada. Si esta cuenta lleva factura completa, revisa los datos del cliente.",
    ],
  ])("says in %s that a bill's ticket cannot be filed", (locale, message) => {
    expect(catalogues[locale]?.["meal_end.cannot_file"]).toBe(message);
  });

  it.each([
    [
      "en-GB",
      "Refunding a dish on a full invoice that names the customer issues a corrective invoice. Choose Back to take off any dish that may not arrive before you print.",
    ],
    [
      "es-ES",
      "Devolver el importe de un plato en una factura completa a nombre de un cliente emite una factura rectificativa. Elige Atrás para quitar los platos que puedan no llegar antes de imprimir.",
    ],
  ])(
    "says in %s that refunding a dish on a full invoice naming a customer issues a corrective invoice",
    (locale, message) => {
      expect(catalogues[locale]?.["meal_end.unserved_full_invoice"]).toBe(message);
    },
  );
});

describe("the Cancel item window's line for free items coming back with the last paid dish", () => {
  it.each([
    ["en-GB", "Comes back with it, given free: {dishes}"],
    ["es-ES", "Vuelve con él, por invitación: {dishes}"],
  ])("names them in %s", (locale, line) => {
    expect(catalogues[locale]?.["cancel_item.with_free"]).toBe(line);
  });
});

describe("the Finish table and Cancel item lines on a dish given free", () => {
  it.each([
    ["en-GB", "finish_table.free_refunded", "Given free: refunded with the paid dishes"],
    ["en-GB", "finish_table.free_kept", "Given free: no refund"],
    ["es-ES", "finish_table.free_refunded", "Por invitación: se devuelve con los platos pagados"],
    ["es-ES", "finish_table.free_kept", "Por invitación: no se devuelve dinero"],
    [
      "en-GB",
      "cancel_item.free_served",
      "A dish given free with this one has been served, so it cannot come back with it. Cancel this dish here, then refund it from the receipt.",
    ],
    [
      "es-ES",
      "cancel_item.free_served",
      "Un plato por invitación que iba con este ya se ha servido, así que no puede volver con él. Cancela este plato aquí y después devuélvelo desde el ticket.",
    ],
  ])("reads in %s for %s", (locale, key, line) => {
    expect(catalogues[locale]?.[key as StringKey]).toBe(line);
  });
});

describe("Give money back's words", () => {
  // O2 (owner, 2026-11-24): the stored tip is called the extra paid on top, never a tip, apart
  // from naming what the receipt prints. D11: only what Waitron knows about a dish.
  it("keeps the approved words for the extra and the dishes, in both languages", () => {
    const keys = [
      "give_back.what_for",
      "give_back.extra",
      "give_back.extra_hint",
      "give_back.extra_too",
      "give_back.extra_amount",
      "give_back.cancelled_owed",
      "give_back.cancelled_back",
    ] as const;
    expect(keys.map((key) => [en[key], es[key]])).toEqual([
      ["What is the refund for?", "¿Qué se devuelve?"],
      ["The tip", "La propina"],
      [
        "Some or all of the {amount} paid on top of the bill.",
        "Una parte o todos los {amount} pagados de más sobre la cuenta.",
      ],
      [
        "Refund the extra paid on top too ({amount})",
        "Devolver también lo pagado de más ({amount})",
      ],
      ["Extra to refund", "Pagado de más a devolver"],
      ["Cancelled, not served", "Cancelado, no servido"],
      ["Cancelled, refunded", "Cancelado, dinero devuelto"],
    ]);
  });

  it("calls the extra a tip only on the choice", () => {
    const tipWords = Object.entries(en)
      .filter(([key]) => key.startsWith("give_back."))
      .filter(([key, text]) => key !== "give_back.extra" && /\btip\b/i.test(text));
    const propina = Object.entries(es)
      .filter(([key]) => key.startsWith("give_back."))
      .filter(([key, text]) => key !== "give_back.extra" && /propina/i.test(text));
    expect([...tipWords, ...propina]).toEqual([]);
  });
});

describe("a corrective receipt corrects a receipt, a corrective invoice a full invoice", () => {
  it.each<[StringKey, string, string]>([
    [
      "split.refused_not_permitted",
      "The person who approved this cannot issue corrective receipts and invoices. Choose someone who can.",
      "La persona que lo ha aprobado no puede emitir tickets y facturas rectificativos. Elige a alguien que pueda.",
    ],
    [
      "find_page.replacement",
      "Replacement corrective receipt",
      "Ticket rectificativo por sustitución",
    ],
    [
      "find_page.full-replacement",
      "Replacement corrective invoice",
      "Factura rectificativa por sustitución",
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

function spanishCodeMessages(value: unknown, at: string): [string, string][] {
  if (typeof value !== "object" || value === null) return [];
  const entry = value as Record<string, unknown>;
  if (typeof entry.es === "string") return [[at, entry.es]];
  return Object.entries(entry).flatMap(([key, inner]) =>
    spanishCodeMessages(inner, `${at}.${key}`),
  );
}

// Weaker than its name: it reads as text only `es` in strings.ts, `helpEs` and the tables in
// `CODE_TABLES`, not Spanish written inline in codes.ts's message functions or in components, nor
// the guide pages.
describe("the till's Spanish uses one word per thing (design §7.18)", () => {
  const texts: [string, string][] = [
    ...Object.entries(es),
    ...Object.entries(helpEs).map(([key, text]): [string, string] => [`help:${key}`, text]),
    ...spanishCodeMessages(CODE_TABLES, "codes"),
  ];
  // The dashboard's own tab name, quoted as the dashboard shows it.
  const prose = (text: string) => text.replace(/\{[^}]*\}/g, "").replace(/pestaña Recibos/g, "");

  const KITCHEN_STATION_COMANDA_KEYS = new Set<string>([
    "station.bump_ticket",
    "station.whole_ticket",
    "station.printer_down",
    "move_station.refused.ticket.made_here",
    "table.print_problem",
    "table.print_problem_sent",
    "help:help.kitchen.card",
  ]);
  const PHYSICAL_READ_KEYS = new Set<string>(["equipment.nfc_read_error"]);
  const NONE = new Set<string>();
  const dropped: [RegExp, ReadonlySet<string>][] = [
    [/(?<!\p{L})recibos?(?!\p{L})/iu, NONE],
    [/(?<!\p{L})comandas?(?!\p{L})/iu, KITCHEN_STATION_COMANDA_KEYS],
    [/(?<!\p{L})tpv(?!\p{L})/iu, new Set(["device.type.pos"])],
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
    expect(keys).toContain("codes.DEFERRED_INELIGIBLE.prior_payment");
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
