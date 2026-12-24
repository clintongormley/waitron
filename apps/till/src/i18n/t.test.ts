import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import {
  carriedText,
  clockDateTime,
  clockTime,
  clockUnusableText,
  countText,
  currentLocale,
  differentPeopleText,
  fill,
  overLimitText,
  pickLocale,
  setLocale,
  subscribeLocale,
  t,
  vatSplitText,
} from "./t.js";
import { findBillFieldName, findBillName, setTakesBookings } from "../state/find-bill-name.js";
import { catalogues, en } from "./strings.js";
import { codeMessage } from "./codes.js";
import { helpBadgeLabel, helpText } from "./help-strings.js";
import { refusalText } from "../widgets/pay-refusal.js";
import { staffNoticeText } from "./staff-notices.js";

vi.mock(import("./strings.js"), async (importOriginal) => {
  const strings = await importOriginal();
  return {
    ...strings,
    catalogues: {
      ...strings.catalogues,
      "ca-ES": {
        ...strings.catalogues["ca-ES"],
        "menu.switcher": "Catalan menu label",
        "menu.search": "Catalan search label",
        "order_counts.items_one": undefined,
      },
      "ca-ES-valencia": {
        ...strings.catalogues["ca-ES-valencia"],
        "menu.switcher": "Valencian menu label",
        "menu.search": undefined,
        "order_counts.items_one": undefined,
      },
    },
  };
});

it("uses the Valencian till wording, then Catalan, then English for each key", () => {
  expect(t("menu.switcher", "ca-ES-valencia")).toBe("Valencian menu label");
  expect(t("menu.switcher", "ca-ES")).toBe("Catalan menu label");
  expect(t("menu.search", "ca-ES-valencia")).toBe("Catalan search label");
  expect(t("menu.search", "en-GB")).toBe(en["menu.search"]);
  expect(t("order_counts.items_one", "ca-ES-valencia")).toBe("1 item");
});

it.each([
  ["ca-ES", "Introdueix el teu PIN", "Afegeix un dispositiu", "aquest dispositiu"],
  ["ca-ES-valencia", "Introduïx el teu PIN", "Afig un dispositiu", "este dispositiu"],
])("reads the staged till wording in %s", (locale, prompt, add, device) => {
  expect(t("login.pick_operator", locale)).toBe("Tria el teu nom");
  expect(t("login.enter_pin", locale)).toBe(prompt);
  expect(t("pin.invalid", locale)).toBe("PIN incorrecte.");
  expect(t("device.join_dashboard_add", locale)).toBe(add);
  expect(t("device.join_dashboard_hint", locale).match(/\{\w+\}/g)).toEqual(["{devices}", "{add}"]);
  expect(t("device.join_waiting_hint", locale).match(/\{\w+\}/g)).toEqual(["{pair}", "{name}"]);
  expect(t("shell.logout", locale)).toBe("Tanca la sessió");
  expect(t("floor.menu_device", locale).toLowerCase()).toBe(device);
  expect(t("floor.zones", locale)).toBe("Zones");
  expect(codeMessage("device.unauthorized", locale)).toContain(device);
  expect(helpText("help.label", locale)).toBe("Ajuda");
  setLocale(locale);
  expect(helpBadgeLabel("Perfil")).toBe("Ajuda: Perfil");
});

it.each([
  ["en", "There is already another refund on this receipt.", "Yours was not made."],
  ["es", "Ya hay otra devolución de este ticket.", "La tuya no se ha hecho."],
  ["ca-ES", "Ja hi ha una altra devolució d’aquest tiquet.", "La teva no s’ha fet."],
  ["ca-ES-valencia", "Ja hi ha una altra devolució d’este tiquet.", "La teua no s’ha fet."],
  ["gl-ES", "Xa hai outra devolución deste tícket.", "A túa non se fixo."],
])(
  "says in %s that the receipt has another refund and yours was not made",
  (locale, has, yours) => {
    expect(t("give_back.another_refund", locale)).toBe(has);
    expect(t("give_back.another_not_made", locale)).toBe(yours);
  },
);

it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"])(
  "says a wrong PIN and too many wrong PINs alike on sign-in, an approval including the box clock in %s",
  (locale) => {
    for (const [signIn, approval] of [
      ["pin.invalid", "override.pin_invalid"],
      ["pin.throttled", "override.pin_throttled"],
    ] as const) {
      expect(t(approval, locale)).toBe(t(signIn, locale));
    }
  },
);

it("reads the staged Galician pairing and shell wording", () => {
  const locale = "gl-ES";
  const action = t("device.join_submit", locale);
  expect(action).toBe("Solicita o emparellamento");
  expect(catalogues[locale]).not.toHaveProperty(["device.join_name_hint"]);
  expect(t("device.join_dashboard_hint", locale).match(/\{\w+\}/g)).toEqual(["{devices}", "{add}"]);
  expect(t("device.join_waiting_hint", locale).match(/\{\w+\}/g)).toEqual(["{pair}", "{name}"]);
  expect(fill(t("device.paired_title", locale), { name: "Bar 1" })).toBe("Emparellouse Bar 1");
  expect(t("shell.logout", locale)).toBe("Pecha a sesión");
  expect(codeMessage("device.unauthorized", locale)).toBe(
    "Non se puido verificar este dispositivo para esta acción.",
  );
  setLocale(locale);
  expect(helpBadgeLabel("Perfil")).toBe("Axuda: Perfil");
});

it("explains why the box cannot record a sale while its clock is unconfirmed in Galician", () => {
  expect(codeMessage("clock.unconfirmed", "gl-ES")).toBe(
    "Non se pode rexistrar: o servidor agarda a que se confirme a súa hora.",
  );
});

it.each([
  ["bill_pay.quiet_amount", "Por pagar"],
  ["paid.back_to", "Volve a {place}"],
  ["paid.counter_back_order", "Volve a {place}"],
  ["paid.counter_back", "Volve ao Mostrador"],
  ["expo.back", "Volve ao Mostrador"],
  ["station.back", "Volve ao Mostrador"],
  ["bill_pay.retry", "Téntao de novo"],
  ["card.retry", "Téntao de novo"],
  ["sale.error", "Non se puido completar a solicitude. Téntao de novo."],
  ["bill_pay.tendered", "Efectivo recibido"],
  ["bill_pay.tendered_short", "O importe é inferior ao total do pagamento."],
  ["invoice.pay_printed_on", "Imprímese en {printer}"],
  ["invoice.pay_printed_a4", "Imprímese en A4"],
  ["invoice.pay_emailed_to", "Envíase por correo a {address}"],
  ["bill_pay.late_not_charged", "Rexeitouse o pagamento anterior de {amount} con tarxeta."],
] as const)("reads the staged Galician Pay wording for %s", (key, words) => {
  expect(t(key, "gl-ES")).toBe(words);
});

it("shows the VAT split of an advance in Galician", () => {
  setLocale("gl-ES");
  expect(vatSplitText({ rate: "10.00", base: "27.27", tax: "2.73" })).toBe(
    "IVE 10\u00a0%: base 27,27\u00a0€, IVE 2,73\u00a0€",
  );
});

it("names the round of dishes in the Galician Counter refresh refusal", () => {
  expect(t("counter.round_reread_failed", "gl-ES")).toBe(
    "Enviouse a rolda, pero non se puido volver cargar o pedido.",
  );
});

it("names the missing receiving desk in a Galician department transfer refusal", () => {
  expect(codeMessage("department_transfer.desk_unavailable", "gl-ES")).toBe(
    "Ese departamento non ten ningún mostrador dispoñible para recibir a conta.",
  );
});

it("explains which shift swaps staff can accept in Galician", () => {
  expect(codeMessage("swap.not_permitted", "gl-ES")).toBe(
    "Só podes ofrecer as túas quendas e aceptar os cambios que che ofrezan.",
  );
});

it("distinguishes this box from the main box the till follows in Galician", () => {
  expect(codeMessage("handover.stepping_down", "gl-ES")).toBe(
    "Este servidor está a transferir o servizo do local ou xa o transferiu. Por iso rexeitou esta acción. O punto de venda seguirá o servidor principal cando este acepte vendas.",
  );
});

it.each(["ca-ES", "ca-ES-valencia"])(
  "names the pairing action without repeating the instructions in %s",
  (locale) => {
    const action = t("device.join_submit", locale);
    expect(action).toBe("Demana l’aparellament");
    expect(catalogues[locale]).not.toHaveProperty(["device.join_name_hint"]);
  },
);

it.each([
  ["ca-ES", "Es corregeix"],
  ["ca-ES-valencia", "Es corregix"],
])("says a printed receipt or invoice is corrected with its own verb in %s", (locale, verb) => {
  expect(t("bill_pay.items_own_bill_printed", locale)).toBe(
    `${verb} el tiquet i es torna a obrir el compte.`,
  );
  expect(t("bill_pay.items_own_bill_printed_full", locale)).toBe(
    `${verb} la factura ({customer}) i es torna a obrir el compte.`,
  );
});

it("uses the Valencian verb when asking staff to open the Dashboard", () => {
  expect(t("device.join_dashboard_title", "ca-ES-valencia")).toBe("Ara obri el tauler");
  expect(t("device.join_dashboard_hint", "ca-ES-valencia")).toMatch(/^Obri el tauler /);
});

it.each([
  ["paid.open_delivery", "Obri les opcions de lliurament"],
  ["menu.opens", "obri a les {time}"],
] as const)("uses the Valencian verb for the message %s", (key, wording) => {
  expect(t(key, "ca-ES-valencia")).toContain(wording);
});

it("keeps the pending-transfer count grammatical for one transfer", () => {
  expect(fill(t("department_transfer.open", "ca-ES"), { count: "1" })).toBe(
    "Traspassos (pendents: 1)",
  );
});

it("uses the Valencian search action for Find a bill", () => {
  expect(t("find_bill.open", "ca-ES-valencia")).toBe("Busca un compte o tiquet");
});

it("names Find a bill for its bookings too, starting as its Back label does", () => {
  setTakesBookings(true);
  onTestFinished(() => setTakesBookings(false));
  const names = ["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"].map((locale) => {
    setLocale(locale);
    const name = t("find_bill.open_bookings");
    expect([findBillName(), findBillFieldName()]).toEqual([name, name]);
    expect(name.startsWith(t("find_bill.title").split(" ").slice(0, 2).join(" "))).toBe(true);
    return name;
  });
  expect(new Set(names).size).toBe(6);
});

it("selects a Valencian name, otherwise the Catalan or English name", () => {
  const shared = { en: "English", es: "Spanish", "ca-ES": "Catalan" };
  const varied = { ...shared, "ca-ES-valencia": "Valencian" };
  expect(pickLocale(varied, "ca-ES-valencia")).toBe("Valencian");
  expect(pickLocale(varied, "ca-ES")).toBe("Catalan");
  expect(pickLocale(shared, "ca-ES-valencia")).toBe("Catalan");
  expect(pickLocale({ en: "English", es: "Spanish" }, "ca-ES-valencia")).toBe("English");
});

it.each(["constructor", "toString", "__proto__"])(
  "falls back to English for inherited locale key %s",
  (locale) => {
    expect(pickLocale({ en: "Milk", es: "Leche" }, locale)).toBe("Milk");
  },
);

it.each([
  ["en", "Milk"],
  ["en-GB", "Milk"],
  ["es", "Leche"],
  ["es-ES", "Leche"],
  ["es-ES\n", "Milk"],
  ["es-\rES", "Milk"],
  ["fr-FR", "Milk"],
  ["", "Milk"],
])("selects the entry's text for locale %s", (locale, expected) => {
  expect(pickLocale({ en: "Milk", es: "Leche" }, locale)).toBe(expected);
});

it("falls back to English when the Spanish translation is inherited", () => {
  const entry = new (class {
    en = "Milk";
    get es(): string {
      return "Leche";
    }
  })();
  expect(pickLocale(entry, "es-ES")).toBe("Milk");
});

it("preserves an empty own translation", () => {
  expect(pickLocale({ en: "Milk", es: "" }, "es-ES")).toBe("");
});

it.each([null, undefined])("falls back to English for an own nullish translation %s", (es) => {
  const entry = { en: "Milk", es } as unknown as { en: string; es: string };
  expect(pickLocale(entry, "es-ES")).toBe("Milk");
});

it("selects an entry's text using the active locale when no locale is passed", () => {
  const previous = currentLocale();
  try {
    setLocale("es-ES");
    expect(pickLocale({ en: "Milk", es: "Leche" })).toBe("Leche");
    setLocale("constructor");
    expect(pickLocale({ en: "Milk", es: "Leche" })).toBe("Milk");
  } finally {
    setLocale(previous);
  }
});

afterEach(() => {
  // t.ts's locale is module-level, so a setLocale in one test would leak into the next.
  setLocale("en-GB");
});

it("fills every named slot in one pass, printing a value's own slot spelling as it is and leaving unnamed slots", () => {
  expect(fill("{a} and {b}, {c}", { a: "{b}", b: "two" })).toBe("{b} and two, {c}");
});

it("says a count of one with its singular key and any other count with the plural, in the active locale", () => {
  const many = "order_counts.items";
  const one = "order_counts.items_one";
  expect(countText(1, many, one)).toBe("1 item");
  expect(countText(2, many, one)).toBe("2 items");
  expect(countText(0, many, one)).toBe("0 items");
  setLocale("es-ES");
  expect(countText(3, many, one)).toBe(t(many, "es-ES").replace("{n}", "3"));
  expect(countText(1, many, one)).toBe(t(one, "es-ES"));
});

it("writes a time of day as two-digit hours and minutes in the active locale, from a date or a timestamp", () => {
  const fivePastNine = new Date(2026, 8, 28, 9, 5);
  setLocale("en-GB");
  expect(clockTime(fivePastNine)).toBe("09:05");
  expect(clockTime(fivePastNine.getTime())).toBe("09:05");
  setLocale("fi-FI");
  expect(clockTime(fivePastNine)).toBe("09.05");
});

it.each(["en", "en-US", "en-GB", "es-ES"])(
  "writes a time of day on the 24-hour clock, midnight as 00 (%s)",
  (locale) => {
    setLocale(locale);
    expect(clockTime(new Date(2026, 8, 28, 21, 2))).toBe("21:02");
    expect(clockTime(new Date(2026, 8, 28, 0, 5))).toBe("00:05");
    expect(clockTime(Date.parse("2026-09-28T19:02:00Z"), "Europe/Madrid")).toBe("21:02");
  },
);

it("names the item, the device carrying it and the person signed in there, or the device alone", () => {
  const ana = { deviceName: "Bar till", personName: "Ana" };
  expect(carriedText("Reader", ana, "equipment.held_by", "equipment.held_by_person")).toBe(
    "Reader is carried by Bar till (Ana)",
  );
  expect(
    carriedText(
      "Reader",
      { ...ana, personName: null },
      "equipment.held_by",
      "equipment.held_by_person",
    ),
  ).toBe("Reader is carried by Bar till");
  // A name holding a placeholder or a replacement pattern is written as it is.
  expect(carriedText("{device} $&", ana, "equipment.held_by", "equipment.held_by_person")).toBe(
    "{device} $& is carried by Bar till (Ana)",
  );
});

it("names the server's large-bill limit in the different-people question, in English and Spanish", () => {
  setLocale("en-GB");
  expect(differentPeopleText("3000.00")).toBe(
    "Confirm that the resulting bills belong to different people. A bill over €3,000.00 needs a full invoice unless it is genuinely shared between people.",
  );
  setLocale("es-ES");
  expect(differentPeopleText("3000.00")).toBe(
    "Confirma que las cuentas resultantes pertenecen a personas distintas. Una cuenta superior a 3000,00\u00a0€ necesita una factura completa salvo que se comparta realmente entre varias personas.",
  );
});

it("resolves an English base key to Spanish", () => {
  expect(t("action.pay", "es-ES")).toBe("Cobrar");
});

it.each(["ca-ES", "ca-ES-valencia"])("formats the simplified invoice limit in %s", (locale) => {
  setLocale(locale);
  expect(overLimitText("1000.20").replace(/\s/g, " ")).toBe(
    "La comanda superaria els 1.000,20 €, el límit d’una factura simplificada.",
  );
});

it("falls back to the English base when a locale lacks the key", () => {
  expect(t("action.pay", "en")).toBe("Pay");
});

it("falls back to the English base for an unknown locale", () => {
  expect(t("action.pay", "fr")).toBe("Pay");
});

// The startup default is asserted in t.default.test.ts: afterEach's reset here would mask it.

it("uses the active locale when none is passed, and setLocale switches it", () => {
  expect(t("action.pay")).toBe("Pay");
  setLocale("es-ES");
  expect(currentLocale()).toBe("es-ES");
  expect(t("action.pay")).toBe("Cobrar");
});

it("notifies subscribers on setLocale and stops after unsubscribe", () => {
  let calls = 0;
  const off = subscribeLocale(() => {
    calls += 1;
  });
  setLocale("en-GB");
  expect(calls).toBe(1);
  off();
  setLocale("es-ES");
  expect(calls).toBe(1);
});

it("registers en-GB as a first-class catalogue entry", () => {
  // Checks the map directly: a t() comparison passes either way, because a missing en-GB catalogue
  // falls back to the same English base.
  expect(catalogues["en-GB"]).toBe(en);
});

it.each([
  [
    "en-GB",
    "Payment not recorded: the box's clock is wrong (it reads 2 Jan 2001). Any charge made on the card terminal still stands.",
  ],
  [
    "es-ES",
    "Pago no registrado: la hora del servidor es incorrecta (marca 2 ene 2001). Si ya se hizo un cobro en el datáfono, no se ha anulado.",
  ],
])("names the box's local clock date in its payment refusal in %s", (locale, message) => {
  setLocale(locale);
  expect(clockUnusableText("2001-01-01T23:45:00.000Z", 60, true)).toBe(message);
  expect(clockUnusableText("2001-01-01T23:45:00.000Z", 60)).toBe(message);
});

it("uses the detailed clock refusal when the error contains the box's clock reading", () => {
  const clockAt = "2025-03-14T08:12:00.000Z";
  const unusable = { code: "clock.unusable", clockAt, offsetMinutes: 60 };
  expect(refusalText(unusable, { checkTime: true })).toBe(clockUnusableText(clockAt, 60, true));
  expect(refusalText(unusable)).toBe(clockUnusableText(clockAt, 60));
});

it.each([
  [
    "en-GB",
    "Payments wait: the box is waiting for devices to connect and agree with its time (1 of 2 so far)",
    "Payment not recorded: the box is waiting for its time to be confirmed. The order stays open.",
    "Card charged, but the payment is not recorded: the box is waiting for its time to be confirmed. Recording this payment does not charge the card again.",
    "Card charged, but the payment is not recorded until the box's time is confirmed.",
  ],
  [
    "es-ES",
    "Los cobros esperan: el servidor espera a que se conecten dispositivos y coincidan con su hora (1 de 2 por ahora)",
    "Cobro no registrado: el servidor espera a que se confirme su hora. El pedido sigue abierto.",
    "Tarjeta cobrada, pero el cobro no está registrado: el servidor espera a que se confirme su hora. Registrar este pago no vuelve a cobrar la tarjeta.",
    "Cobrado con tarjeta, pero el pago no se registra hasta que se confirme la hora del servidor.",
  ],
])(
  "words the waiting start's notice, with its count, and its payment refusals, a bill payment's own (%s)",
  (locale, notice, refused, charged, billCharged) => {
    setLocale(locale);
    expect(
      staffNoticeText({ code: "clock.unconfirmed", params: { agreed: 1, cause: "start" } }).main,
    ).toBe(notice);
    expect(
      staffNoticeText({ code: "clock.unconfirmed", params: { agreed: 0, cause: "start" } }).main,
    ).toBe(notice.replace("(1 ", "(0 "));
    expect(refusalText({ code: "clock.unconfirmed" })).toBe(refused);
    const chargedRefusal = { code: "sale.charged_not_recorded", reason: "clock_unconfirmed" };
    expect(refusalText(chargedRefusal)).toBe(charged);
    expect(refusalText(chargedRefusal, { billPayment: true })).toBe(billCharged);
  },
);

it.each([
  ["en-GB", "2 Jan 2001", "31 Oct 2026"],
  ["es-ES", "2 ene 2001", "31 oct 2026"],
])(
  "writes a date and time of day on one line in the till's own time zone (%s)",
  (locale, firstDate, secondDate) => {
    setLocale(locale);
    expect(clockDateTime(new Date(2001, 0, 2, 3, 4))).toBe(`${firstDate}\u00a003:04`);
    expect(clockDateTime(new Date(2026, 9, 31, 17, 45).getTime())).toBe(`${secondDate}\u00a017:45`);
  },
);

it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"])(
  "ends the short-form field sentences with a full stop in %s",
  (locale) => {
    setLocale(locale);
    for (const key of [
      "form.name_required",
      "table.name_too_long",
      "custom_item.price_invalid",
      "adjust.note_required",
    ] as const)
      expect(t(key), key).toMatch(/\.$/);
  },
);

it.each(["ca-ES", "gl-ES"] as const)(
  "translates the collection name and send count in %s",
  (locale) => {
    for (const key of [
      "counter_check.one",
      "counter_check.many",
      "counter_check.name",
      "counter_check.required",
    ] as const)
      expect(t(key, locale)).not.toBe(t(key, "en"));
  },
);

it("uses the Valencian wording for an overpaid order at handover", () => {
  expect(t("waiting.overpaid", "ca-ES-valencia")).toBe(
    "En esta comanda s’han pagat {amount} de més.",
  );
});

it("reads Basque pairing instructions and the PIN refusal", () => {
  expect(t("device.join_submit", "eu-ES")).toBe("Eskatu parekatzea");
  expect(catalogues["eu-ES"]).not.toHaveProperty(["device.join_name_hint"]);
  expect(t("pin.invalid", "eu-ES")).toBe("PINa ez da zuzena.");
  expect(t("pin_recovery.forgot", "eu-ES")).toBe("PINa ahaztu duzu?");
  expect(codeMessage("device.unauthorized", "eu-ES")).toBe(
    "Ezin izan da gailu hau egiaztatu ekintza honetarako.",
  );
});

it("keeps the manager instruction on a full disk in Basque", () => {
  expect(codeMessage("storage.disk_full", "eu-ES")).toContain("Abisatu arduradun bati.");
});

it("names the other counter sections on All zones in Basque", () => {
  expect(t("counter.floor_preparing", "eu-ES")).toBe("Prestatzen");
  expect(t("counter.floor_parked_heading", "eu-ES")).toBe("Aparkatuta");
});

it("distinguishes a single table from the label of table one in Basque", () => {
  expect(t("floor.job_table_one", "eu-ES")).toBe("Mahai bat");
  expect(t("floor.job_free_one", "eu-ES")).toBe("Mahai bat libre");
});

it("uses the Galician command forms and Valencian demonstratives for phone orders", () => {
  expect.soft(t("table.accept_order", "gl-ES")).toBe("Acepta");
  expect.soft(t("table.decline_order", "gl-ES")).toBe("Rexeita");
  expect.soft(t("table.allow_orders", "gl-ES")).toBe("Permite pedidos en liña");
  expect.soft(t("table.this_order", "ca-ES-valencia")).toBe("Esta comanda");
  expect.soft(t("table.this_items", "ca-ES-valencia")).toBe("{now} articles en esta comanda");
  expect.soft(t("table.this_money", "ca-ES-valencia")).toBe("{now} en esta comanda");
});

it.each([
  "visit.ended",
  "order.not_waiting",
  "bill.closed",
  "bill.payment_in_progress",
  "table.not_open",
  "table.seated",
  "pass.invalid",
])("uses a Valencian demonstrative for %s", (code) => {
  expect(codeMessage(code, "ca-ES-valencia")).toMatch(/\best[ae]\b/i);
});
