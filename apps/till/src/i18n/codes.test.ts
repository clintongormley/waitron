import { en, es } from "./strings.js";
import { afterEach, expect, it } from "vitest";
import { setLocale, t } from "./t.js";
import {
  CODE_TABLES,
  codeMessage,
  freeItemAtFinishMessage,
  giveBackFilingMessage,
  giveBackReasonMessage,
} from "./codes.js";
import { formatMoney } from "@waitron/shared";

it.each(["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES"])(
  "names known schedule and transfer failures in %s",
  (locale) => {
    const generic = codeMessage("unknown", locale);
    for (const code of [
      "swap.not_permitted",
      "swap.return_shift_not_owned",
      "swap.shift_unavailable",
      "swap.started",
      "swap.suspended",
      "swap.not_acceptable",
      "swap.not_found",
      "shift.not_found",
      "absence.overlaps",
    ])
      expect(codeMessage(code, locale), code).not.toBe(generic);

    const translations = CODE_TABLES.CODE_MESSAGES as Record<string, Record<string, string>>;
    const messages = [
      "absence.invalid",
      "department_transfer.not_allowed",
      "department_transfer.table_required",
    ].map((code) => {
      const message = codeMessage(code, locale);
      expect(message, code).toBe(translations[code]?.[locale]);
      return message;
    });
    expect(messages).not.toContain(generic);
    expect(new Set(messages).size).toBe(3);
  },
);

it("names the device or table restriction on a transfer", () => {
  expect(codeMessage("department_transfer.not_allowed", "en")).toBe(
    "This device cannot handle this transfer.",
  );
  expect(codeMessage("department_transfer.table_required", "en")).toBe("A table is required.");
});

it("says that an allergy answer is missing in English and Spanish", () => {
  expect(codeMessage("allergy.unanswered", "en")).toBe("An allergy answer is missing.");
  expect(codeMessage("allergy.unanswered", "es")).toBe("Falta una respuesta sobre alergias.");
});

it.each(["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES"])(
  "distinguishes transfer refusals from an unknown error in %s",
  (locale) => {
    const translations = CODE_TABLES.CODE_MESSAGES as Record<string, Record<string, string>>;
    const messages = ["pending", "tab_unavailable", "not_found"].map((reason) => {
      const code = `department_transfer.${reason}`;
      const message = codeMessage(code, locale);
      expect(message).toBe(translations[code]?.[locale]);
      return message;
    });
    expect(messages).not.toContain(codeMessage("server.internal", locale));
    expect(new Set(messages).size).toBe(3);
  },
);

it("explains why a paid transfer needs a table", () => {
  expect(codeMessage("department_transfer.table_required", "en-GB")).toBe("A table is required.");
});

it.each([
  ["en-GB", "That zone cannot receive the transfer.", "That table cannot receive the transfer."],
  ["es-ES", "Esa zona no puede recibir el traspaso.", "Esa mesa no puede recibir el traspaso."],
  ["ca-ES", "Aquesta zona no pot rebre el traspàs.", "Aquesta taula no pot rebre el traspàs."],
  ["ca-ES-valencia", "Esta zona no pot rebre el traspàs.", "Esta taula no pot rebre el traspàs."],
  ["gl-ES", "Esa zona non pode recibir o traspaso.", "Esa mesa non pode recibir o traspaso."],
])("names the refused transfer destination in %s", (locale, zone, table) => {
  expect(codeMessage("department_transfer.destination_invalid", locale, { field: "zoneId" })).toBe(
    zone,
  );
  expect(codeMessage("department_transfer.destination_invalid", locale, { field: "tableId" })).toBe(
    table,
  );
  expect(codeMessage("department_transfer.destination_invalid", locale)).not.toBe(
    codeMessage("server.internal", locale),
  );
});

it("explains an empty order in English and Spanish", () => {
  expect(codeMessage("sale.empty_basket", "en")).toBe("This order has no items.");
  expect(codeMessage("sale.empty_basket", "es")).toBe("Este pedido no tiene artículos.");
});

it.each([
  "tender.refund_exceeds_payment",
  "tender.refund_unavailable",
  "tender.refunded_on_another_box",
  "tender.refund_in_progress",
  "tender.refund_not_found",
])("explains settled-tender refusal %s in every language", (code) => {
  for (const locale of ["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES"]) {
    expect(codeMessage(code, locale)).not.toBe(codeMessage("unknown", locale));
    expect(codeMessage(code, locale)).not.toContain(code);
  }
});

it("names the missing refund on a bill just as on a settled payment", () => {
  for (const locale of ["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"]) {
    expect(codeMessage("bill.refund_not_found", locale)).toBe(
      codeMessage("tender.refund_not_found", locale),
    );
  }
});

it("names the changed overpayment in the Keep as tip refusal", () => {
  expect(codeMessage("bill.overpaid_changed", "en")).toBe(
    "What this bill was paid over its total has changed.",
  );
  expect(codeMessage("bill.overpaid_changed", "es")).toBe(
    "Lo pagado de más en esta cuenta ha cambiado.",
  );
});

it("words a bill paid more than it comes to without promising Keep as tip where the bill does not offer it", () => {
  expect(codeMessage("bill.overpaid", "en")).toBe("This bill has been paid more than it comes to.");
  expect(codeMessage("bill.overpaid", "es")).toBe("Esta cuenta se ha pagado de más.");
});

it("words a refund that now has to be recorded on the receipt, in both languages", () => {
  expect(codeMessage("tender.refund_needs_correction", "en")).toBe(
    "This money now has to be recorded on the receipt or invoice as it is refunded.",
  );
  expect(codeMessage("tender.refund_needs_correction", "es")).toBe(
    "Este dinero ahora tiene que registrarse en el ticket o la factura al devolverse.",
  );
});

it("words a card refund still waiting on a payment like one waiting on the bill", () => {
  expect(codeMessage("tender.refund_in_progress", "en")).toBe(
    "A card refund of this payment is still waiting for the card company's answer.",
  );
  expect(codeMessage("tender.refund_in_progress", "es")).toBe(
    "Una devolución a tarjeta de este pago aún espera la respuesta de la compañía de la tarjeta.",
  );
});

it("says a refund has been made and its recording is still available", () => {
  expect(codeMessage("invoice_correction.still_correctable", "en")).toBe(
    "A refund was made and can still be recorded.",
  );
  expect(codeMessage("invoice_correction.still_correctable", "es")).toBe(
    "Ya se ha devuelto dinero y aún se puede registrar.",
  );
});

it("words a refund above its cancelled dishes", () => {
  expect(codeMessage("tender.refund_exceeds_cancelled", "en")).toBe(
    "This refund is more than the cancelled dishes' value",
  );
  expect(codeMessage("tender.refund_exceeds_cancelled", "es")).toBe(
    "Esta devolución supera el valor de los platos cancelados",
  );
});

it.each([
  [
    "till.origin_refused",
    "This page cannot change the till.",
    "Esta página no puede hacer cambios en la caja.",
  ],
  [
    "server.waiting_sales",
    "No box is taking sales right now.",
    "Ningún servidor acepta ventas ahora mismo.",
  ],
  [
    "party.not_found",
    "The table order could not be found.",
    "No se ha encontrado el pedido de la mesa.",
  ],
  [
    "kitchen_note.invalid",
    "The note for the station could not be accepted.",
    "No se pudo aceptar la nota para la estación.",
  ],
  [
    "kitchen_note.too_long",
    "The note for the station exceeds 2,000 characters.",
    "La nota para la estación supera los 2000 caracteres.",
  ],
  [
    "kitchen_note.out_of_date",
    "This note changed on another device.",
    "Esta nota ha cambiado en otro dispositivo.",
  ],
  [
    "tab.portions_too_many",
    "At most 99 of one dish can be added at a time.",
    "Se pueden añadir como máximo 99 de un mismo plato a la vez.",
  ],
])("explains %s in English and Spanish", (code, english, spanish) => {
  expect(codeMessage(code, "en-GB")).toBe(english);
  expect(codeMessage(code, "es-ES")).toBe(spanish);
});

it("says only that the box cannot be reached, in English and Spanish", () => {
  expect(en["server.none_answering"]).toBe("Can't reach the box.");
  expect(es["server.none_answering"]).toBe("No se puede conectar con el servidor.");
});

it("names the Counter's order lists without the parked and waiting names, in English and Spanish", () => {
  expect(es["refresh.both"]).toBe("Las listas de pedidos no se pudieron actualizar.");
  expect(es["refresh.both_after_sale"]).toBe(
    "La venta se registró, pero las listas de pedidos no se pudieron actualizar.",
  );
  for (const words of [en, es])
    for (const [key, sentence] of Object.entries(words))
      if (key.startsWith("refresh.both"))
        expect(sentence, key).not.toMatch(/(parked|waiting) orders|pedidos (aparcados|pendientes)/);
});

it("offers Try again beside it, in English and Spanish", () => {
  expect(en["server.try_again"]).toBe("Try again");
  expect(es["server.try_again"]).toBe("Reintentar");
});

it.each(["constructor", "toString", "__proto__"])(
  "falls back to the English refusal message for inherited locale key %s",
  (locale) => {
    expect(codeMessage("swap.not_found", locale)).toBe("This swap is no longer available.");
  },
);

afterEach(() => {
  // t.ts's locale is module-level, so a setLocale in one test would leak into the next.
  setLocale("en-GB");
});

it("resolves a known code to friendly copy in English and Spanish", () => {
  expect(codeMessage("absence.overlaps", "en")).toBe(
    "You already have time off that overlaps those dates",
  );
  expect(codeMessage("absence.overlaps", "es-ES")).toBe(
    "Ya tienes una ausencia que se solapa con esas fechas",
  );
});

it("strips the region subtag — es-ES resolves to the es copy", () => {
  expect(codeMessage("swap.not_permitted", "es-ES")).toBe(codeMessage("swap.not_permitted", "es"));
});

it("degrades an UNKNOWN code to the generic sentence, never the raw code", () => {
  const msg = codeMessage("some.unmapped_code", "en");
  expect(msg).toBe("Request unsuccessful, please try again.");
  expect(msg).not.toContain("some.unmapped_code");
});

it("degrades a code colliding with an Object.prototype member to the generic sentence", () => {
  // "toString"/"constructor" resolve an inherited method under a bare lookup.
  expect(codeMessage("toString", "en")).toBe("Request unsuccessful, please try again.");
  expect(codeMessage("constructor", "es")).toBe(
    "No se pudo completar la solicitud. Inténtalo de nuevo.",
  );
});

it("defaults to the module locale when none is passed (shipped default en-GB)", () => {
  expect(codeMessage("swap.not_found")).toBe("This swap is no longer available.");
  setLocale("es-ES");
  expect(codeMessage("swap.not_found")).toBe("Este cambio de turno ya no está disponible.");
});

it("resolves a shut pairing window to its own actionable copy, in both locales", () => {
  expect(codeMessage("device.pairing_closed", "en")).toBe(
    "New devices aren't being accepted right now.",
  );
  expect(codeMessage("device.pairing_closed", "es")).toBe(
    "Ahora mismo no se aceptan dispositivos nuevos.",
  );
  expect(codeMessage("device.unauthorized", "en")).toBe(
    "This device could not be verified for this action.",
  );
  expect(codeMessage("device.unauthorized", "es")).toBe(
    "No se ha podido verificar este dispositivo para esta acción.",
  );
});

it.each(["device.join_rate_limited", "device.join_full", "device.join_stale"])(
  "gives the same refusal for %s",
  (code) => {
    expect(codeMessage(code, "en")).toBe("The box can't take this request right now.");
    expect(codeMessage(code, "es")).toBe(
      "El servidor no puede aceptar esta solicitud ahora mismo.",
    );
  },
);

it.each([
  [
    "copied_bill.unanswered",
    "This bill came from the copy this box started from, and nobody has confirmed whether it was paid.",
    "Esta cuenta viene de la copia con la que arrancó este servidor y nadie ha confirmado si se pagó.",
  ],
  [
    "copied_bill.not_marked",
    "This bill no longer needs that answer: another till has answered it, or it is closed.",
    "Esta cuenta ya no necesita esa respuesta: otra caja la ha respondido o está cerrada.",
  ],
])("words %s for a bill copied from the old box in both languages", (code, english, spanish) => {
  expect(codeMessage(code, "en")).toBe(english);
  expect(codeMessage(code, "es")).toBe(spanish);
});

it("tells staff about a card payment and an unavailable item or variant in both languages", () => {
  expect(codeMessage("order.payment_in_flight", "en")).toBe(
    "This order already has a card payment in progress.",
  );
  expect(codeMessage("order.payment_in_flight", "es")).toBe(
    "Este pedido ya tiene un cobro con tarjeta en curso.",
  );
  expect(codeMessage("product.unavailable", "en")).toBe(
    "An item on this order is no longer available.",
  );
  expect(codeMessage("product.unavailable", "es")).toBe(
    "Un artículo de este pedido ya no está disponible.",
  );
  expect(codeMessage("product.variant_unavailable", "en")).toBe(
    "A variant on this order is no longer available.",
  );
  expect(codeMessage("product.variant_unavailable", "es")).toBe(
    "Una variante de este pedido ya no está disponible.",
  );
});

it("localises the refusals of changing a sent line in both languages", () => {
  for (const code of [
    "ticket.already_started",
    "ticket.already_fired",
    "ticket.already_served",
    "ticket.already_sent",
  ]) {
    const generic = codeMessage("some.unmapped_code", "en");
    expect(codeMessage(code, "en")).not.toBe(generic);
    expect(codeMessage(code, "es")).not.toBe(codeMessage("some.unmapped_code", "es"));
    expect(codeMessage(code, "en")).not.toBe(codeMessage(code, "es"));
  }
  expect(codeMessage("ticket.already_started", "en")).toBe(
    "This item has already been started, so it can no longer be changed.",
  );
  expect(codeMessage("ticket.already_started", "es")).toBe(
    "Este artículo ya se ha empezado, así que ya no se puede cambiar.",
  );
  expect(codeMessage("ticket.already_started", "en", { stationName: "Grill" })).toBe(
    "Grill has already started this item, so it can no longer be changed.",
  );
  expect(codeMessage("ticket.already_started", "es", { stationName: "Grill" })).toBe(
    "Grill ya ha empezado este artículo, así que ya no se puede cambiar.",
  );
  expect(codeMessage("ticket.already_fired", "en")).toBe(
    "This item has already been sent and cannot be changed.",
  );
  expect(codeMessage("ticket.already_fired", "es")).toBe(
    "Este artículo ya se ha enviado y no se puede cambiar.",
  );
  expect(codeMessage("ticket.already_fired", "en", { stationName: "Bar" })).toBe(
    "This item has already been sent to Bar and cannot be changed.",
  );
  expect(codeMessage("ticket.already_fired", "es", { stationName: "Bar" })).toBe(
    "Este artículo ya se ha enviado a Bar y no se puede cambiar.",
  );
  expect(codeMessage("ticket.already_sent", "en")).toBe(
    "This item has already been sent and cannot be changed.",
  );
  expect(codeMessage("ticket.already_sent", "es")).toBe(
    "Este artículo ya se ha enviado y no se puede cambiar.",
  );
});

it("explains station move refusals in English and Spanish", () => {
  expect(codeMessage("ticket.not_sent", "en")).toBe("This item has not been sent yet.");
  expect(codeMessage("ticket.not_sent", "es")).toBe("Este artículo aún no se ha enviado.");
  expect(codeMessage("ticket.made_here", "en")).toBe(
    "This item is made here at the till, so it cannot be moved to a station",
  );
  expect(codeMessage("ticket.made_here", "es")).toBe(
    "Este artículo se prepara aquí en la caja, así que no se puede pasar a una estación",
  );
  expect(codeMessage("route.station_inactive", "en")).toBe("That station has been disabled.");
  expect(codeMessage("route.station_inactive", "es")).toBe("Esa estación se ha deshabilitado.");
  expect(codeMessage("station.not_found", "en")).toBe("That station no longer exists.");
  expect(codeMessage("station.not_found", "es")).toBe("Esa estación ya no existe.");
});

it("says in both languages that a served quantity does not fit the line", () => {
  expect(codeMessage("tab.serve_quantity_invalid", "en")).toBe(
    "That quantity cannot be marked on this line.",
  );
  expect(codeMessage("tab.serve_quantity_invalid", "es")).toBe(
    "No se puede marcar esa cantidad en esta línea.",
  );
});

it("explains each refusal a bill paid in parts can give, in both languages, naming no identifier", () => {
  const generic = {
    en: codeMessage("server.internal", "en"),
    es: codeMessage("server.internal", "es"),
  };
  for (const code of [
    "bill.payments_received",
    "bill.received_exceeds_total",
    "bill.nothing_outstanding",
    "bill.tip_not_allowed",
    "bill.allocation_changed",
    "bill.payment_not_found",
    "bill.refund_exceeds_payment",
    "bill.refund_unsupported",
    "bill.refund_in_progress",
    "payment.not_refundable",
    "payment.refund_exceeds_capture",
  ]) {
    expect(codeMessage(code, "en")).not.toBe(generic.en);
    expect(codeMessage(code, "es")).not.toBe(generic.es);
    expect(codeMessage(code, "en")).not.toContain(code);
  }
  expect(codeMessage("bill.payments_received", "en")).toBe(
    "This bill has taken payments, so it cannot be merged into another bill.",
  );
  expect(codeMessage("bill.payments_received", "es")).toBe(
    "Esta cuenta ya ha recibido pagos, por lo que no se puede añadir a otra cuenta.",
  );
});

it("says in one sentence that a card refund on the bill still waits for the card provider, in every staff language", () => {
  expect(codeMessage("bill.refund_in_progress", "en")).toBe(
    "A card refund on this bill is still waiting for the card provider.",
  );
  expect(codeMessage("bill.refund_in_progress", "es")).toBe(
    "Una devolución con tarjeta de esta cuenta sigue esperando al proveedor de pagos.",
  );
  expect(codeMessage("bill.refund_in_progress", "ca-ES")).toBe(
    "La devolució amb targeta del compte encara espera resposta del proveïdor de pagaments.",
  );
  expect(codeMessage("bill.refund_in_progress", "ca-ES-valencia")).toBe(
    "La devolució amb targeta del compte encara espera resposta del proveïdor de pagaments.",
  );
});

it("words the bill-would-owe-less refusal so it fits a comp or discount as well as a move, in both languages", () => {
  expect(codeMessage("bill.received_exceeds_total", "en")).toBe(
    "The bill would owe less than has already been paid on it.",
  );
  expect(codeMessage("bill.received_exceeds_total", "es")).toBe(
    "La cuenta quedaría por debajo de lo que ya se ha pagado.",
  );
});

it("words a refusal because a discount on the bill no longer applies, in both languages", () => {
  expect(codeMessage("adjustment.no_longer_applies", "en")).toBe(
    "A discount on this bill no longer applies.",
  );
  expect(codeMessage("adjustment.no_longer_applies", "es")).toBe(
    "Un descuento de esta cuenta ya no se aplica.",
  );
});

it("explains each refusal of an unsent order, in both languages", () => {
  expect(
    ["draft.taken_over", "draft.already_submitted", "draft.out_of_date", "draft.not_found"].map(
      (code) => [codeMessage(code, "en"), codeMessage(code, "es")],
    ),
  ).toEqual([
    ["This order belongs to someone else.", "Este pedido es de otra persona."],
    ["This order has already been sent.", "Este pedido ya se ha enviado."],
    [
      "This order has changed since you opened it.",
      "Este pedido ha cambiado desde que lo abriste.",
    ],
    [
      "This unsent order is no longer on this table.",
      "Este pedido sin enviar ya no está en esta mesa.",
    ],
  ]);
});

it("explains each refusal about a table's party, in both languages", () => {
  expect(
    [
      "party.not_open",
      "party.out_of_date",
      "party.bill_outstanding",
      "group.held_leaves_party",
    ].map((code) => [codeMessage(code, "en"), codeMessage(code, "es")]),
  ).toEqual([
    ["This table has changed since you opened it.", "Esta mesa ha cambiado desde que la abriste."],
    ["Someone else changed this table.", "Otra persona ha cambiado esta mesa."],
    ["A bill for this table is still unpaid.", "Hay una cuenta de esta mesa sin pagar."],
    [
      "Items still on hold cannot move to the counter until their group is fired.",
      "Los artículos en espera no se pueden pasar al mostrador hasta que se marche su grupo.",
    ],
  ]);
});

it("words the presented, paid and other-party refusals of an order sent to a bill it cannot go on, in both languages", () => {
  expect(codeMessage("bill.presented", "en")).toBe(
    "This bill is ready for payment, so it cannot be changed.",
  );
  expect(codeMessage("bill.presented", "es")).toBe(
    "Esta cuenta ya está lista para cobrar, así que no se puede cambiar.",
  );
  expect(codeMessage("bill.paid", "en")).toBe("This bill is closed");
  expect(codeMessage("bill.paid", "es")).toBe("Esta cuenta ya está cerrada");
  expect(codeMessage("bill.other_party", "en")).toBe("That bill belongs to other guests");
  expect(codeMessage("bill.other_party", "es")).toBe("Esa cuenta es de otros clientes");
});

it("words an order sent to a bill that is no longer open, in both languages", () => {
  expect(codeMessage("tab.not_open", "en")).toBe("That bill is no longer open.");
  expect(codeMessage("tab.not_open", "es")).toBe("Esa cuenta ya no está abierta.");
});

it("explains a snooze refused because another group is the one waiting, in both languages", () => {
  expect([codeMessage("group.not_waiting", "en"), codeMessage("group.not_waiting", "es")]).toEqual([
    "Only the next group to fire can be snoozed.",
    "Solo se puede posponer el siguiente grupo por marchar.",
  ]);
});

it("says a held dish cancelled in full cannot be sent, in both languages", () => {
  expect([
    codeMessage("group.line_cancelled", "en"),
    codeMessage("group.line_cancelled", "es"),
  ]).toEqual([
    "That item has been cancelled, so there is nothing to send.",
    "Ese artículo se ha cancelado, así que no hay nada que enviar.",
  ]);
});

it("says another party is already seated at the table in both languages", () => {
  expect(codeMessage("tab.already_open", "en")).toBe(
    "Another party is already seated at this table",
  );
  expect(codeMessage("tab.already_open", "es")).toBe("Ya hay clientes sentados en esta mesa");
});

it("says a table needs clearing, and that a table has gone, in both languages", () => {
  expect(codeMessage("table.needs_clearing", "en")).toBe("That table needs clearing");
  expect(codeMessage("table.needs_clearing", "es")).toBe("Esa mesa está por recoger");
  expect(codeMessage("table.not_found", "en")).toBe("That table no longer exists");
  expect(codeMessage("table.not_found", "es")).toBe("Esa mesa ya no existe");
});

it("words the refusals a bill move to a table or away from its party can meet, in both languages", () => {
  for (const code of ["table.already_in_party", "table.inactive"]) {
    for (const locale of ["en", "es"]) {
      expect(codeMessage(code, locale)).not.toBe(codeMessage("some.unmapped_code", locale));
    }
  }
  expect(codeMessage("table.already_in_party", "en")).toBe("Those guests already have that table.");
  expect(codeMessage("table.already_in_party", "es")).toBe("Esa mesa ya es de estos clientes.");
  expect(codeMessage("table.inactive", "en")).toBe("That table is no longer in use.");
  expect(codeMessage("table.inactive", "es")).toBe("Esa mesa ya no está en uso.");
});

it("words Split a table's refusals of a table the party does not hold, or its only table, in both languages", () => {
  expect(codeMessage("table.not_joined", "en")).toBe(
    "That table is not one of these guests' tables.",
  );
  expect(codeMessage("table.not_joined", "es")).toBe("Esa mesa no es de estos clientes.");
  expect(codeMessage("table.not_shared", "en")).toBe(
    "This is the only table these guests have, so it cannot be split off",
  );
  expect(codeMessage("table.not_shared", "es")).toBe(
    "Es la única mesa de estos clientes, así que no se puede separar",
  );
});

it("says in both languages why a table cannot be joined across zones, or seats no guests", () => {
  expect(codeMessage("service_zone.join_mismatch", "en")).toBe(
    "Those tables are in different zones, so they cannot be joined",
  );
  expect(codeMessage("service_zone.join_mismatch", "es")).toBe(
    "Esas mesas están en zonas distintas, así que no se pueden unir",
  );
  expect(codeMessage("service_zone.mode_incompatible", "en")).toBe(
    "That table is in an area that does not seat guests.",
  );
  expect(codeMessage("service_zone.mode_incompatible", "es")).toBe(
    "Esa mesa está en una zona sin servicio de mesa.",
  );
});

it("explains each refusal a cancel, comp or discount can give, in both languages", () => {
  const generic = {
    en: codeMessage("server.internal", "en"),
    es: codeMessage("server.internal", "es"),
  };
  for (const code of [
    "adjustment.action_not_allowed",
    "adjustment.note_required",
    "adjustment.exceeds_amount",
    "adjustment.approval_required",
    "adjustment.free_not_allowed",
    "adjustment.weighed_partial",
    "adjustment.quantity_invalid",
    "adjustment.no_reduction",
    "adjustment_reason.not_found",
  ]) {
    expect(codeMessage(code, "en"), code).not.toBe(generic.en);
    expect(codeMessage(code, "es"), code).not.toBe(generic.es);
    expect(codeMessage(code, "en"), code).not.toBe(codeMessage(code, "es"));
  }
  expect(codeMessage("adjustment.approval_required", "en")).toBe(
    "This needs the PIN of someone who can approve it.",
  );
  expect(codeMessage("adjustment.approval_required", "es")).toBe(
    "Esto necesita el PIN de alguien que pueda autorizarlo.",
  );
  expect(codeMessage("adjustment.over_limit", "en")).toBe(codeMessage("server.internal", "en"));
  expect
    .soft(codeMessage("adjustment.exceeds_amount", "en"))
    .toBe("That discount is more than the amount it applies to.");
  expect(codeMessage("adjustment.no_reduction", "en")).toBe("That takes nothing off.");
  expect(codeMessage("adjustment.no_reduction", "es")).toBe("Así no se descuenta nada.");
  expect(codeMessage("adjustment.weighed_partial", "en")).toBe(
    "Part of an item sold by weight or measure can't be discounted.",
  );
  expect(codeMessage("adjustment.weighed_partial", "es")).toBe(
    "Parte de un artículo que se vende al peso o por medida no se puede descontar.",
  );
  expect(codeMessage("adjustment.quantity_invalid", "en")).toBe(
    "That quantity cannot be used on this line. Extras can only be adjusted whole.",
  );
  expect(codeMessage("adjustment.quantity_invalid", "es")).toBe(
    "No se puede usar esa cantidad en esta línea. Los extras solo se pueden ajustar enteros.",
  );
});

it("explains a card reader a bill payment cannot use, in both languages, naming no identifier", () => {
  for (const code of ["reader.not_found", "reader.provider_disconnected"]) {
    expect(codeMessage(code, "en")).not.toBe(codeMessage("server.internal", "en"));
    expect(codeMessage(code, "es")).not.toBe(codeMessage("server.internal", "es"));
    expect(codeMessage(code, "en")).not.toContain(code);
    expect(codeMessage(code, "es")).not.toContain(code);
  }
});

it.each([
  ["en", "You don't have permission to do that."],
  ["es", "No tienes permiso para hacer eso."],
  ["ca-ES", "No tens permís per fer-ho."],
  ["ca-ES-valencia", "No tens permís per a fer-ho."],
  ["gl-ES", "Non tes permiso para facer iso."],
])("names the operator in %s", (locale, words) => {
  expect(codeMessage("authorization.not_permitted", locale)).toBe(words);
});

it.each([
  ["en", "This person does not have permission to grant approval."],
  ["es", "Esta persona no tiene permiso para dar la aprobación."],
  ["ca-ES", "Aquesta persona no té permís per donar l’aprovació."],
  ["ca-ES-valencia", "Esta persona no té permís per a donar l’aprovació."],
  ["gl-ES", "Esta persoa non ten permiso para dar a aprobación."],
])("names the approver in %s", (locale, words) => {
  expect(t("override.not_permitted", locale)).toBe(words);
});

it("explains a missing permission, in both languages, naming no identifier", () => {
  for (const locale of ["en", "es"] as const) {
    expect(codeMessage("authorization.not_permitted", locale)).not.toBe(
      codeMessage("server.internal", locale),
    );
    expect(codeMessage("authorization.not_permitted", locale)).not.toContain("authorization");
  }
});

it("says in both languages that a bill presented, paid or cancelled is no longer open, naming no identifier", () => {
  expect(codeMessage("working_order.not_open", "en")).toBe(
    "This bill is no longer open: it has been presented, paid or cancelled",
  );
  expect(codeMessage("working_order.not_open", "es")).toBe(
    "Esta cuenta ya no está abierta: se ha presentado, pagado o cancelado",
  );
});

it("words each refusal cancelling a placed bill's receipt can meet, in both languages, naming no identifier", () => {
  const generic = {
    en: codeMessage("server.internal", "en"),
    es: codeMessage("server.internal", "es"),
  };
  for (const code of [
    "working_order.not_placed",
    "series.no_corrective_for_node",
    "sale.correction_exceeds_total",
    "sale.correction_not_whole",
  ]) {
    expect(codeMessage(code, "en")).not.toBe(generic.en);
    expect(codeMessage(code, "es")).not.toBe(generic.es);
    expect(codeMessage(code, "en")).not.toContain(code);
  }
});

it("explains that a correction with no invoice series was not recorded, in both languages", () => {
  expect(codeMessage("series.no_corrective_for_node", "en")).toBe(
    "Waitron could not record the correction to the simplified invoice. This is a fault in Waitron.",
  );
  expect(codeMessage("series.no_corrective_for_node", "es")).toBe(
    "Waitron no ha podido registrar la corrección de la factura simplificada. Es un fallo de Waitron.",
  );
});

it.each(["ca-ES", "ca-ES-valencia", "gl-ES"] as const)(
  "reports the correction fault without naming a series in %s",
  (language) => {
    const message = codeMessage("series.no_corrective_for_node", language);
    expect(message).toContain(language === "gl-ES" ? "fallo de Waitron" : "error de Waitron");
    expect(message).not.toMatch(/s[e\u00e8\u00e9]rie|rectific/i);
  },
);

it("words the refusals of cancelling a receipt AEAT has not answered, holds or refused, in both languages", () => {
  expect(codeMessage("fiscal.original_unanswered", "en")).toBe(
    "This receipt cannot be cancelled yet. It is waiting for the tax agency's answer.",
  );
  expect(codeMessage("fiscal.original_unanswered", "es")).toBe(
    "Este ticket aún no se puede anular. Está esperando la respuesta de la Agencia Tributaria.",
  );
  expect(codeMessage("fiscal.original_refused", "en")).toBe(
    "AEAT refused this receipt, so it cannot be cancelled.",
  );
  expect(codeMessage("fiscal.original_refused", "es")).toBe(
    "La AEAT rechazó este ticket, así que no se puede anular.",
  );
});

it("words money back larger than what is left of its receipt", () => {
  expect(codeMessage("sale.correction_exceeds_total", "en")).toBe(
    "That is more than is left of this receipt after the money already refunded.",
  );
  expect(codeMessage("sale.correction_exceeds_total", "es")).toBe(
    "Es más de lo que queda de este ticket después del dinero ya devuelto.",
  );
});

it("says in both languages that a printer cannot be chosen for this device, naming no identifier", () => {
  const generic = {
    en: codeMessage("server.internal", "en"),
    es: codeMessage("server.internal", "es"),
  };
  expect(codeMessage("device.binding_invalid", "en")).not.toBe(generic.en);
  expect(codeMessage("device.binding_invalid", "es")).not.toBe(generic.es);
  expect(codeMessage("device.binding_invalid", "en")).toMatch(/printer/i);
  expect(codeMessage("device.binding_invalid", "es")).toMatch(/impresora/i);
});

it("explains that the venue menu format is unsupported in both languages", () => {
  expect(codeMessage("menu.reset_required", "en")).toBe(
    "This venue has a menu in an unsupported format.",
  );
  expect(codeMessage("menu.reset_required", "es-ES")).toBe(
    "Este local tiene una carta en un formato no compatible.",
  );
});

it("says no prep station can make one of the dishes", () => {
  expect(codeMessage("station.no_default", "en")).toBe(
    "No prep station can make one of these dishes.",
  );
  expect(codeMessage("station.no_default", "es")).toBe(
    "Ninguna estación de preparación puede preparar uno de estos platos.",
  );
});

it.each(["ca-ES", "ca-ES-valencia"])("words the no-prep-station refusal in %s", (locale) => {
  expect(codeMessage("station.no_default", locale)).toBe(
    "Cap estació de preparació no pot fer un d’aquests plats.",
  );
});

it("uses the till's Valencian wording when a device cannot use a station", () => {
  expect(codeMessage("device.forbidden_station", "ca-ES-valencia")).toContain(
    "Este dispositiu no pot fer servir esta estació",
  );
});

it("says the device's profile does not allow the action, in both locales", () => {
  expect(codeMessage("device.forbidden_action", "en")).toBe(
    "This device's profile doesn't allow that.",
  );
  expect(codeMessage("device.forbidden_action", "es")).toBe(
    "El perfil de este dispositivo no lo permite.",
  );
});

it("says a zone the device's profile does not work in, and a profile left with no zone, in both locales", () => {
  expect(codeMessage("service_zone.not_allowed", "en")).toBe(
    "This device's profile does not work in that area.",
  );
  expect(codeMessage("service_zone.not_allowed", "es")).toBe(
    "El perfil de este dispositivo no trabaja en esa zona.",
  );
  expect(codeMessage("device_profile.no_service_zone", "en")).toBe(
    "This device's profile has no area it can take orders in.",
  );
  expect(codeMessage("device_profile.no_service_zone", "es")).toBe(
    "El perfil de este dispositivo no tiene ninguna zona en la que tomar pedidos.",
  );
});

it("tells staff a card payment refused by a profile switch charged nothing, in both languages", () => {
  expect(codeMessage("device.profile_changed", "en")).toBe(
    "This device switched to another profile while the payment was starting. No card was charged.",
  );
  expect(codeMessage("device.profile_changed", "es")).toBe(
    "Este dispositivo cambió de perfil mientras se iniciaba el cobro. No se ha cobrado nada en la tarjeta.",
  );
});

it("explains a pending invoice delivery and a refused original instead of the generic error", () => {
  expect(codeMessage("invoice_delivery.active", "en")).toBe(
    "This invoice is already waiting for delivery.",
  );
  expect(codeMessage("invoice_delivery.active", "es")).toBe(
    "Esta factura ya está pendiente de entrega.",
  );
  expect(codeMessage("invoice_delivery.receipt_invalid", "en")).toBe(
    "That original receipt cannot be printed.",
  );
  expect(codeMessage("invoice_delivery.receipt_invalid", "es")).toBe(
    "No se puede imprimir ese ticket original.",
  );
});

it("says invoice email is unavailable and names no paper choice, which the email form lacks, in both languages", () => {
  expect(codeMessage("invoice_delivery.email_unavailable", "en")).toBe(
    "This invoice can't be emailed from this box.",
  );
  expect(codeMessage("invoice_delivery.email_unavailable", "es")).toBe(
    "Esta factura no se puede enviar por correo desde este servidor.",
  );
});

it("says this invoice cannot be emailed from Bills, in both languages", () => {
  expect(codeMessage("invoice_delivery.corrective_only", "en")).toBe(
    "This invoice cannot be emailed from Bills.",
  );
  expect(codeMessage("invoice_delivery.corrective_only", "es")).toBe(
    "No se puede enviar esta factura por correo desde Cuentas.",
  );
});

it.each([
  "invoice_delivery.active",
  "invoice_delivery.receipt_invalid",
  "invoice_delivery.printer_invalid",
  "invoice_delivery.not_found",
  "invoice_delivery.full_invoice_required",
  "invoice_delivery.corrective_only",
  "invoice_delivery.receipt_unavailable",
  "invoice_delivery.email_unavailable",
])("ends %s with a full stop in English and Spanish", (code) => {
  expect(codeMessage(code, "en")).toMatch(/[^.]\.$/);
  expect(codeMessage(code, "es")).toMatch(/[^.]\.$/);
});

it("explains the closed-zone refusal in both languages", () => {
  expect(codeMessage("service_zone.closed", "en")).toBe(
    "That zone is closed now, so nothing new can be ordered there.",
  );
  expect(codeMessage("service_zone.closed", "es")).toBe(
    "Esa zona está cerrada ahora, así que no se puede pedir nada nuevo.",
  );
});

it("tells a kitchen display why its pass lever was refused, in both languages", () => {
  expect(codeMessage("kitchen_screen.zone_not_allowed", "en")).toBe(
    "This order is in a zone this pass view doesn't show.",
  );
  expect(codeMessage("kitchen_screen.zone_not_allowed", "es")).toBe(
    "Este pedido es de una zona que esta vista de pase no muestra.",
  );
  expect(codeMessage("kitchen_screen.not_allowed", "en")).toBe(
    "This device no longer shows that screen.",
  );
  expect(codeMessage("kitchen_screen.not_allowed", "es")).toBe(
    "Este dispositivo ya no muestra esa pantalla.",
  );
});

it("says a printer was deleted, or no longer exists, in both languages", () => {
  expect(codeMessage("printer.deleted", "en")).toBe(
    "The printer was deleted, so this job will not be retried.",
  );
  expect(codeMessage("printer.deleted", "es")).toBe(
    "La impresora se eliminó, así que este trabajo no se volverá a intentar.",
  );
  expect(codeMessage("printer.not_found", "en")).toBe("That printer no longer exists.");
  expect(codeMessage("printer.not_found", "es")).toBe("Esa impresora ya no existe.");
});

it("says a receipt has no printer on this device in the sentence the till uses elsewhere", () => {
  expect(codeMessage("receipt.no_printer", "en")).toBe(
    "No receipt printer is assigned to this device.",
  );
  for (const locale of ["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])
    expect(codeMessage("receipt.no_printer", locale), locale).toBe(
      t("document.no_receipt_printer_assigned", locale),
    );
  expect(codeMessage("receipt.printer_unavailable", "en")).toBe(
    "That receipt printer is unavailable.",
  );
  expect(codeMessage("receipt.printer_unavailable", "es")).toBe(
    "Esa impresora de tickets no está disponible.",
  );
  for (const [locale, words] of [
    ["en", "No receipt printer is assigned to this device to print the invoice on."],
    [
      "es",
      "Este dispositivo no tiene ninguna impresora de tickets asignada para imprimir la factura.",
    ],
    ["ca-ES", "El dispositiu no té cap impressora de tiquets assignada per imprimir la factura."],
    [
      "ca-ES-valencia",
      "El dispositiu no té cap impressora de tiquets assignada per a imprimir la factura.",
    ],
    [
      "gl-ES",
      "Este dispositivo non ten ningunha impresora de tíckets asignada para imprimir a factura.",
    ],
    ["eu-ES", "Gailu honek ez du faktura inprimatzeko tiket-inprimagailurik esleituta."],
  ] as const)
    expect(codeMessage("invoice_delivery.receipt_unavailable", locale), locale).toBe(words);
});

it("explains why an extra cannot move independently in both languages", () => {
  expect(codeMessage("ticket.extra_not_movable", "en")).toBe("Extras cannot be moved separately");
  expect(codeMessage("ticket.extra_not_movable", "es")).toBe(
    "Los extras no se pueden pasar por separado",
  );
});

it("says a name another table already has, in English and Spanish", () => {
  expect(codeMessage("table.label_taken", "en")).toBe("Another table already has that name");
  expect(codeMessage("table.label_taken", "es")).toBe("Otra mesa ya tiene ese nombre");
});

it("says each refusal of splitting tables off a group in English and Spanish", () => {
  const words: [string, string, string][] = [
    [
      "merge.seats_required",
      "The number of seats for the joined tables is missing.",
      "Falta el número de plazas de las mesas unidas.",
    ],
    [
      "merge.member_invalid",
      "That table is no longer joined to these tables.",
      "Esa mesa ya no está unida a estas mesas.",
    ],
    [
      "merge.split_all",
      "Every table in the group is selected.",
      "Están seleccionadas todas las mesas del grupo.",
    ],
    [
      "merge.strands_party",
      "This split would leave some guests without a table.",
      "Esta separación dejaría a algunos clientes sin mesa.",
    ],
  ];
  for (const [code, en, es] of words) {
    expect(codeMessage(code, "en")).toBe(en);
    expect(codeMessage(code, "es")).toBe(es);
  }
});

it("says the floor changed under a till, in English and Spanish", () => {
  expect(codeMessage("floor_today.out_of_date", "en")).toBe("The tables have changed.");
  expect(codeMessage("floor_today.out_of_date", "es")).toBe("Las mesas han cambiado.");
});

it("says the layout changed under a till, in English and Spanish", () => {
  expect(codeMessage("floor_today.layout_changed", "en")).toBe("The layout has changed.");
  expect(codeMessage("floor_today.layout_changed", "es")).toBe("El plano ha cambiado.");
});

it("explains in both languages why a department without an invoice description cannot sell", () => {
  expect(codeMessage("department.operation_description_required", "en")).toBe(
    "This department cannot sell until it has an invoice operation description.",
  );
  expect(codeMessage("department.operation_description_required", "es")).toBe(
    "Este departamento no puede vender hasta que tenga una descripción de la operación.",
  );
});

it("calls a sale with no department a fault in Waitron, without directing staff to edit its description", () => {
  expect(codeMessage("sale.department_missing", "en")).toBe(
    "No department was found for this sale. This is a fault in Waitron; no setting changes it.",
  );
  expect(codeMessage("sale.department_missing", "es")).toBe(
    "No se ha encontrado un departamento para esta venta. Es un fallo de Waitron; ningún ajuste lo cambia.",
  );
});

it("tells staff extras go only on a dish sold in whole portions, in both languages, not the generic sentence", () => {
  expect(codeMessage("extras.unsupported_product", "en")).toBe(
    "Extras can only be added to a dish sold in whole portions.",
  );
  expect(codeMessage("extras.unsupported_product", "es")).toBe(
    "Solo se pueden añadir extras a un plato que se vende en porciones enteras.",
  );
  expect(codeMessage("extras.unsupported_product", "en")).not.toBe(
    codeMessage("server.internal", "en"),
  );
});

it.each([
  [
    "device_zones.invalid",
    "Choose the zones this device shows and a starting zone from that list.",
    "Elige las zonas que muestra este dispositivo y una zona inicial de esa lista.",
  ],
  [
    "device_zones.changed",
    "These zone choices changed.",
    "Estas selecciones de zonas han cambiado.",
  ],
])("explains device zone refusal %s", (code, en, es) => {
  expect(codeMessage(code, "en")).toBe(en);
  expect(codeMessage(code, "es")).toBe(es);
});

it("says a table needs moving in both languages", () => {
  expect([
    codeMessage("table.needs_moving", "en"),
    codeMessage("table.needs_moving", "es"),
  ]).toEqual(["That table needs moving", "Esa mesa está por mover"]);
});

it("says a booking holds a table back, in both languages", () => {
  expect([codeMessage("table.booked", "en"), codeMessage("table.booked", "es")]).toEqual([
    "That table has a booking.",
    "Esa mesa tiene una reserva.",
  ]);
});

it("says a start whose time is unconfirmed means nothing can be recorded, in both languages", () => {
  expect([
    codeMessage("clock.unconfirmed", "en-GB"),
    codeMessage("clock.unconfirmed", "es-ES"),
  ]).toEqual([
    "Can't be recorded: the box is waiting for its time to be confirmed.",
    "No se puede registrar: el servidor espera a que se confirme su hora.",
  ]);
});

it("names a full disk, a card charged but not recorded, and a wrong clock in both languages", () => {
  const cases: [string, string, string][] = [
    [
      "storage.disk_full",
      "No se ha guardado: el servidor no tiene espacio en disco. Avisa al encargado.",
      "Not saved: the box is out of disk space. Tell a manager.",
    ],
    [
      "sale.charged_not_recorded",
      "Cobrado con tarjeta, pero la venta no se ha registrado.",
      "Card charged, but the sale is not recorded.",
    ],
    [
      "clock.unusable",
      "No se puede registrar: la hora del servidor es incorrecta.",
      "Can't be recorded: the box's clock is wrong.",
    ],
  ];
  for (const [code, spanish, english] of cases) {
    expect(codeMessage(code, "es-ES")).toBe(spanish);
    expect(codeMessage(code, "en-GB")).toBe(english);
    expect(codeMessage(code, "es-ES")).not.toBe(codeMessage("server.internal", "es-ES"));
    expect(codeMessage(code, "en-GB")).not.toBe(codeMessage("server.internal", "en-GB"));
  }
});

it("words a late dish by its station, in both languages", () => {
  expect(codeMessage("menu_period.ended", "en")).toBe(
    "A dish's station has stopped taking orders.",
  );
  expect(codeMessage("menu_period.ended", "es")).toBe(
    "La estación de un plato ya no admite pedidos.",
  );
});

it("words the box clock's check refusals plainly, in both languages, never as the generic sentence", () => {
  const generic = [codeMessage("no.such_code", "en-GB"), codeMessage("no.such_code", "es-ES")];
  for (const code of ["clock.set_refused", "clock.set_failed", "clock.check_expired"]) {
    const words = [codeMessage(code, "en-GB"), codeMessage(code, "es-ES")];
    expect(words[0]).not.toBe(generic[0]);
    expect(words[1]).not.toBe(generic[1]);
    expect(words[0]).not.toBe(words[1]);
  }
});

it.each([
  ["unchecked", "venue.time_zone_wait"],
  ["missing", "venue.time_zone_confirm"],
  ["invalid", "venue.time_zone_confirm"],
  ["restart_required", "venue.time_zone_restart"],
  ["unexpected", "venue.time_zone_wait"],
] as const)("explains zone admission %s without offering the wrong action", (reason, key) => {
  expect(codeMessage("venue.time_zone_not_ready", "en-GB", { reason })).toBe(en[key]);
  expect(codeMessage("venue.time_zone_not_ready", "es-ES", { reason })).toBe(es[key]);
  expect(codeMessage("venue.time_zone_not_ready", "en-GB", { reason })).not.toBe(
    codeMessage("unknown", "en-GB"),
  );
});

it.each([
  ["unchecked", "O servizo está a iniciarse."],
  ["missing", "O servizo está parado ata que se confirme o fuso horario do local."],
  ["restart_required", "Gardouse o fuso horario. O servidor está pendente de reiniciar."],
])("explains zone admission %s in Galician", (reason, words) => {
  expect(codeMessage("venue.time_zone_not_ready", "gl-ES", { reason })).toBe(words);
});

it("A773 pass says the action failed and the screen refreshed when its card went stale", () => {
  expect(codeMessage("ticket.pass_context_changed", "en-GB")).toBe(en["station.table_changed"]);
  expect(codeMessage("ticket.pass_context_changed", "es-ES")).toBe(es["station.table_changed"]);
  expect(codeMessage("ticket.pass_context_changed", "en-GB")).toBe(
    "The action did not go through. The screen has been refreshed.",
  );
  expect(codeMessage("ticket.pass_context_changed", "es-ES")).toBe(
    "No se pudo completar la acción. La pantalla se ha actualizado.",
  );
});

// A deferred close's refusals (apps/server/src/deferred-close.ts).
it.each([
  [
    "deferred_close.ineligible",
    "This bill can't be closed as a deferred payment: it has already been paid, changed or cancelled, or owes nothing",
    "Esta cuenta no se puede cerrar como pago aplazado: ya se ha pagado, modificado o anulado, o no debe nada",
  ],
  [
    "deferred_close.conflict",
    "This bill's total or invoice changed since you opened this window.",
    "El total o la factura de esta cuenta han cambiado desde que abriste esta ventana.",
  ],
])("explains close-deferred refusal %s in English and Spanish", (code, english, spanish) => {
  expect(codeMessage(code, "en")).toBe(english);
  expect(codeMessage(code, "es")).toBe(spanish);
});

it("words the merge refusal for invoice details that changed, in both languages", () => {
  expect(codeMessage("bill.merge_invoice_choice_required", "en")).toBe(
    "The bills' invoice details have changed.",
  );
  expect(codeMessage("bill.merge_invoice_choice_required", "es")).toBe(
    "Los datos de factura de las cuentas han cambiado.",
  );
});

const deferredTaken = [
  "This bill has already been paid, closed or cancelled.",
  "Esta cuenta ya se ha cobrado, cerrado o anulado.",
] as const;
const deferredCorrected = [
  "This bill's invoice has been corrected, so it can't be closed as a deferred payment.",
  "La factura de esta cuenta se ha corregido, así que no se puede cerrar como pago aplazado.",
] as const;

it.each([
  [
    "sold_by_old_box",
    "The old main box already invoiced a card payment for this bill before it returned its records here.",
    "El servidor principal anterior ya facturó un pago con tarjeta de esta cuenta antes de devolver aquí sus registros.",
  ],
  ["prior_tender", ...deferredTaken],
  ["final_without_deferral", ...deferredTaken],
  ["void", ...deferredTaken],
  ["correction", ...deferredCorrected],
  [
    "non_positive",
    "This bill owes nothing now, so there is nothing to close.",
    "Esta cuenta ya no debe nada, así que no hay nada que cerrar.",
  ],
])("words deferred_close.ineligible by its reason %s", (reason, english, spanish) => {
  const params = { reason };
  expect(codeMessage("deferred_close.ineligible", "en", params)).toBe(english);
  expect(codeMessage("deferred_close.ineligible", "es", params)).toBe(spanish);
});

it("names the invoice the old main box issued, and its day, in the till's English and Spanish", () => {
  const params = { reason: "sold_by_old_box", invoiceNumber: "OLD/7", issuedOn: "2026-10-15" };
  expect(codeMessage("deferred_close.ineligible", "en-GB", params)).toBe(
    "The old main box already invoiced a card payment for this bill (OLD/7, 15 Oct 2026) before it returned its records here.",
  );
  expect(codeMessage("deferred_close.ineligible", "es-ES", params)).toBe(
    "El servidor principal anterior ya facturó un pago con tarjeta de esta cuenta (OLD/7, 15 oct 2026) antes de devolver aquí sus registros.",
  );
});

it("says a dish list that no longer matches the invoice is out of date, in English and Spanish", () => {
  expect(codeMessage("sale.correction_scope_invalid", "en")).toBe(
    "The dishes chosen are not on this receipt.",
  );
  expect(codeMessage("sale.correction_scope_invalid", "es")).toBe(
    "Los platos elegidos no están en este ticket.",
  );
});

it("says a back-out found no payment on account left to take off, never that dishes are missing", () => {
  const params = { reason: "nothing_to_reverse" };
  expect(codeMessage("sale.correction_scope_invalid", "en", params)).toBe(
    "This receipt or invoice takes off no advance payment.",
  );
  expect(codeMessage("sale.correction_scope_invalid", "es", params)).toBe(
    "Este ticket o factura no descuenta ningún pago a cuenta.",
  );
  expect(codeMessage("sale.correction_scope_invalid", "en", { reason: "missing" })).toBe(
    "The dishes chosen are not on this receipt.",
  );
});

it.each([
  ["en", "A card refund of this bill is still waiting for the card company's answer."],
  [
    "es",
    "Una devolución a tarjeta de esta cuenta aún espera la respuesta de la compañía de la tarjeta.",
  ],
] as const)("in %s, tells staff a card refund still waits for its answer", (locale, sentence) => {
  const message = codeMessage("invoice_correction.refund_pending", locale);
  expect(message).toBe(sentence);
});

it.each([
  "invoice_correction.not_settled",
  "invoice_correction.already_open",
  "invoice_correction.refund_pending",
  "invoice_correction.money_short",
  "invoice_correction.chain_unsound",
  "sale.correction_amount_invalid",
  "sale.correction_scope_invalid",
  "sale.correction_history_unusable",
  "sale.correction_not_admitted",
  "sale.correction_unsupported",
])("explains the correction preview's refusal %s in English and Spanish", (code) => {
  for (const locale of ["en", "es"]) {
    expect(codeMessage(code, locale)).not.toBe(codeMessage("unknown", locale));
    expect(codeMessage(code, locale)).not.toContain(code);
  }
  expect(codeMessage(code, "en")).not.toMatch(/ask a manager/i);
  expect(codeMessage(code, "es")).not.toMatch(/responsable/i);
});

it("words sale.correction_unsupported for every flow that meets it, the whole-order cancel included", () => {
  expect(codeMessage("sale.correction_unsupported", "en")).toBe(
    "The till cannot cancel or credit this invoice this way.",
  );
  expect(codeMessage("sale.correction_unsupported", "es")).toBe(
    "La caja no puede anular ni abonar esta factura de esta forma.",
  );
});

it("words a not_simplified refusal in both places", () => {
  const notSimplified = { reason: "not_simplified" };
  const pins: [string, Record<string, string>, string, string][] = [
    [
      "codeMessage",
      notSimplified,
      "This invoice cannot be corrected here.",
      "Aquí no se puede corregir esta factura.",
    ],
    [
      "giveBackFilingMessage",
      notSimplified,
      "The refund cannot be recorded on this invoice here.",
      "Aquí no se puede registrar en esta factura el dinero devuelto.",
    ],
  ];
  const words = { codeMessage, giveBackFilingMessage };
  for (const [fn, params, en, es] of pins) {
    expect(words[fn as keyof typeof words]("sale.correction_not_admitted", "en", params)).toBe(en);
    expect(words[fn as keyof typeof words]("sale.correction_not_admitted", "es", params)).toBe(es);
  }
});

it("says the credit issued when a receipt became a full invoice cannot be refunded", () => {
  const credit = { reason: "credit" };
  expect(codeMessage("sale.correction_not_admitted", "en", credit)).toBe(
    "This credit cannot be refunded. It was issued when the receipt became a full invoice.",
  );
  const spanish = codeMessage("sale.correction_not_admitted", "es", credit);
  expect(spanish).not.toBe(codeMessage("sale.correction_not_admitted", "en", credit));
  expect(spanish).not.toBe(codeMessage("sale.correction_not_admitted", "es"));
});

it("names a full invoice, not a receipt, in Money back under way's refusals", () => {
  const full = (reason?: string) => ({
    ...(reason === undefined ? {} : { reason }),
    fullInvoice: true,
  });
  const pins: [string | undefined, string, string][] = [
    [
      "voided",
      "This full invoice was cancelled, so the refund cannot be recorded on it.",
      "Esta factura completa se anuló, así que el dinero devuelto no se puede registrar en ella.",
    ],
    [
      "missing",
      "The refund cannot be recorded on this full invoice now, so Finish is not offered.",
      "El dinero devuelto no se puede registrar ahora en esta factura completa, así que no se ofrece Terminar.",
    ],
  ];
  for (const [reason, en, es] of pins) {
    expect(giveBackFilingMessage("sale.correction_not_admitted", "en", full(reason))).toBe(en);
    expect(giveBackFilingMessage("sale.correction_not_admitted", "es", full(reason))).toBe(es);
    expect(giveBackFilingMessage("sale.correction_not_admitted", "en", { reason })).not.toBe(en);
  }
  expect(giveBackFilingMessage("sale.correction_not_admitted", "en", full("not_simplified"))).toBe(
    giveBackFilingMessage("sale.correction_not_admitted", "en", { reason: "not_simplified" }),
  );
});

it("words Money back under way's refusal for a reason no correction is refused for as the general one", () => {
  for (const reason of ["filing_refused", "filing_pending", "refused_no_fix"])
    for (const locale of ["en", "es"])
      for (const fullInvoice of [false, true])
        expect(
          giveBackFilingMessage("sale.correction_not_admitted", locale, { reason, fullInvoice }),
        ).toBe(giveBackFilingMessage("sale.correction_not_admitted", locale, { fullInvoice }));
});

it("says a missing registered address prevents recording a refund on a full invoice", () => {
  expect(
    giveBackFilingMessage("fiscal.taxpayer_domicile_missing", "en", { fullInvoice: true }),
  ).toBe(
    "The business's registered address is missing, so the refund cannot be recorded on this full invoice yet.",
  );
  expect(
    giveBackFilingMessage("fiscal.taxpayer_domicile_missing", "es", { fullInvoice: true }),
  ).toBe(
    "Falta el domicilio fiscal del negocio, así que el dinero devuelto aún no se puede registrar en esta factura completa.",
  );
});

it("says in Money back under way that the box's records need checking, so the rest of a full invoice's refund waits and a receipt's recording waits", () => {
  expect(
    giveBackFilingMessage("invoice_correction.chain_unsound", "en", { fullInvoice: true }),
  ).toBe(
    "No more can be refunded or recorded on this full invoice because the box's receipt and invoice records need checking.",
  );
  expect(
    giveBackFilingMessage("invoice_correction.chain_unsound", "es", { fullInvoice: true }),
  ).toBe(
    "No se puede devolver ni registrar nada más en esta factura completa porque hay que revisar los registros de tickets y facturas del servidor.",
  );
  expect(giveBackFilingMessage("invoice_correction.chain_unsound", "en", {})).toBe(
    "The refund cannot be recorded on this receipt yet because the box's receipt and invoice records need checking.",
  );
  expect(giveBackFilingMessage("invoice_correction.chain_unsound", "es", {})).toBe(
    "El dinero devuelto aún no se puede registrar en este ticket porque hay que revisar los registros de tickets y facturas del servidor.",
  );
});

it("says the box's receipt and invoice records need checking, naming cancelled dishes on a full invoice in Give money back", () => {
  const receipt = {
    en: "Dishes or goodwill cannot be refunded or recorded now because the box's receipt and invoice records need checking.",
    es: "Ahora no se puede devolver ni registrar dinero de platos o por cortesía porque hay que revisar los registros de tickets y facturas del servidor.",
  };
  expect(codeMessage("invoice_correction.chain_unsound", "en")).toBe(receipt.en);
  expect(codeMessage("invoice_correction.chain_unsound", "es")).toBe(receipt.es);
  for (const locale of ["en", "es"] as const)
    expect(giveBackReasonMessage("invoice_correction.chain_unsound", locale, {})).toBe(
      receipt[locale],
    );
  expect(
    giveBackReasonMessage("invoice_correction.chain_unsound", "en", {
      fullInvoice: true,
      extraOpen: true,
    }),
  ).toBe(
    "Dishes, cancelled dishes or goodwill cannot be refunded or recorded now because the box's receipt and invoice records need checking, but the extra paid on top can be refunded.",
  );
  expect(
    giveBackReasonMessage("invoice_correction.chain_unsound", "es", {
      fullInvoice: true,
      extraOpen: true,
    }),
  ).toBe(
    "Ahora no se puede devolver ni registrar dinero de platos, de platos cancelados o por cortesía porque hay que revisar los registros de tickets y facturas del servidor, pero lo pagado de más sí se puede devolver.",
  );
});

it("says in Catalan and Valencian that the box's receipt and invoice records need checking, in Refund and in Refund under way", () => {
  const code = "invoice_correction.chain_unsound";
  const full = { fullInvoice: true };
  const receipt =
    "Ara no es poden retornar ni registrar diners pels plats o per cortesia perquè cal revisar els registres de tiquets i factures del servidor.";
  const fullInvoice =
    "Ara no es poden retornar ni registrar diners pels plats, pels plats cancel·lats o per cortesia perquè cal revisar els registres de tiquets i factures del servidor, però l’import pagat de més sí que es pot retornar.";
  for (const locale of ["ca-ES", "ca-ES-valencia"]) {
    expect(codeMessage(code, locale)).toBe(receipt);
    expect(giveBackReasonMessage(code, locale, {})).toBe(receipt);
    expect(giveBackReasonMessage(code, locale, { ...full, extraOpen: true })).toBe(fullInvoice);
  }
  expect(giveBackFilingMessage(code, "ca-ES", {})).toBe(
    "Encara no es pot registrar la devolució al tiquet perquè cal revisar els registres de tiquets i factures del servidor.",
  );
  expect(giveBackFilingMessage(code, "ca-ES-valencia", {})).toBe(
    "Encara no es pot registrar la devolució en el tiquet perquè cal revisar els registres de tiquets i factures del servidor.",
  );
  expect(giveBackFilingMessage(code, "ca-ES", full)).toBe(
    "No es pot retornar ni registrar res més en aquesta factura completa perquè cal revisar els registres de tiquets i factures del servidor.",
  );
  expect(giveBackFilingMessage(code, "ca-ES-valencia", full)).toBe(
    "No es pot retornar ni registrar res més en esta factura completa perquè cal revisar els registres de tiquets i factures del servidor.",
  );
});

it.each([
  [
    "en",
    "Dishes, cancelled dishes or goodwill cannot be refunded or recorded now because the box's receipt and invoice records need checking.",
  ],
  [
    "es",
    "Ahora no se puede devolver ni registrar dinero de platos, de platos cancelados o por cortesía porque hay que revisar los registros de tickets y facturas del servidor.",
  ],
  [
    "ca-ES",
    "Ara no es poden retornar ni registrar diners pels plats, pels plats cancel·lats o per cortesia perquè cal revisar els registres de tiquets i factures del servidor.",
  ],
  [
    "ca-ES-valencia",
    "Ara no es poden retornar ni registrar diners pels plats, pels plats cancel·lats o per cortesia perquè cal revisar els registres de tiquets i factures del servidor.",
  ],
] as const)(
  "in %s, leaves the extra paid out of a full invoice's records-need-checking words unless it can be refunded",
  (locale, words) => {
    const code = "invoice_correction.chain_unsound";
    expect(giveBackReasonMessage(code, locale, { fullInvoice: true, extraOpen: false })).toBe(
      words,
    );
    expect(giveBackReasonMessage(code, locale, { fullInvoice: true })).toBe(words);
  },
);

it("leaves Refund a payment out of the correction refusals other flows share", () => {
  const worded = [
    ...[
      "invoice_correction.chain_unsound",
      "sale.correction_history_unusable",
      "sale.correction_not_admitted",
      "sale.correction_unsupported",
    ].map((code) => [code, {}] as const),
    ...["unsupported", "missing", "not_simplified", "filing_versions_unusable"].map(
      (reason) => ["sale.correction_not_admitted", { reason }] as const,
    ),
  ];
  for (const [code, params] of worded) {
    expect(codeMessage(code, "en", params)).not.toMatch(/refund a payment/i);
    expect(codeMessage(code, "es", params)).not.toMatch(/devolver un pago/i);
  }
});

it("words each reason a correction is not admitted, and any other reason as the general one", () => {
  const reasons = [
    "unsupported",
    "missing",
    "voided",
    "not_simplified",
    "filing_versions_unusable",
    "filed_figures_unreadable",
    "filed_figures_changed",
  ];
  for (const locale of ["en", "es"]) {
    const general = codeMessage("sale.correction_not_admitted", locale);
    const worded = reasons.map((reason) =>
      codeMessage("sale.correction_not_admitted", locale, { reason }),
    );
    expect(new Set(worded).size, locale).toBe(5);
    expect(worded).not.toContain(general);
    for (const unknown of ["constructor", "filing_refused", "filing_pending", "refused_no_fix"])
      expect(codeMessage("sale.correction_not_admitted", locale, { reason: unknown })).toBe(
        general,
      );
  }
  expect(codeMessage("sale.correction_not_admitted", "en", { reason: "voided" })).toBe(
    "This invoice was cancelled, so there is nothing left to correct.",
  );
  expect(codeMessage("sale.correction_not_admitted", "es", { reason: "voided" })).toBe(
    "Esta factura se anuló, así que no queda nada por corregir.",
  );
});

it.each([
  "invoice_correction.not_open",
  "invoice_correction.not_found",
  "invoice_correction.leg_too_large",
  "invoice_correction.nothing_back",
  "invoice_correction.still_correctable",
  "invoice_correction.cash_short",
  "invoice_correction.cash_route_only",
  "invoice_correction.split_changed",
])("explains the refusal %s of finishing a correction in English and Spanish", (code) => {
  for (const locale of ["en", "es"]) {
    expect(codeMessage(code, locale)).not.toBe(codeMessage("unknown", locale));
    expect(codeMessage(code, locale)).not.toContain(code);
  }
  expect(codeMessage(code, "en")).not.toMatch(/ask a manager/i);
  expect(codeMessage(code, "es")).not.toMatch(/responsable/i);
});

it("names the payment on account taken off first and what it still holds before a later one's money is refunded", () => {
  const params = { money: "12.00", invoiceNumber: "A/12" };
  expect(codeMessage("invoice_correction.advance_money_left", "en", params)).toBe(
    "The advance payment A/12, taken off first, still holds €12.00.",
  );
  expect(codeMessage("invoice_correction.advance_money_left", "es", params)).toBe(
    "El pago a cuenta A/12, descontado antes, aún tiene 12,00\u00a0€.",
  );
  for (const partial of [{ money: "12.00" }, { invoiceNumber: "A/12" }])
    expect(codeMessage("invoice_correction.advance_money_left", "en", partial)).toBe(
      codeMessage("server.internal", "en"),
    );
});

it("names the payment or payments on account that paid for a dish with nothing left to refund", () => {
  const one = { invoiceNumbers: ["S/90"] };
  const two = { invoiceNumbers: ["S/90", "S/91"] };
  expect(codeMessage("give_back.paid_by_advance", "en", one)).toBe(
    "The advance payment S/90 paid for this.",
  );
  expect(codeMessage("give_back.paid_by_advance", "es", one)).toBe(
    "El pago a cuenta S/90 pagó esto.",
  );
  const three = { invoiceNumbers: ["S/90", "S/91", "S/92"] };
  expect(codeMessage("give_back.paid_by_advance", "en", two)).toBe(
    "The advance payments S/90 and S/91 paid for this.",
  );
  expect(codeMessage("give_back.paid_by_advance", "es", two)).toBe(
    "Los pagos a cuenta S/90 y S/91 pagaron esto.",
  );
  expect(codeMessage("give_back.paid_by_advance", "en", three)).toBe(
    "The advance payments S/90, S/91 and S/92 paid for this.",
  );
  expect(codeMessage("give_back.paid_by_advance", "es-ES", three)).toBe(
    "Los pagos a cuenta S/90, S/91 y S/92 pagaron esto.",
  );
  for (const malformed of [{}, { invoiceNumbers: [] }, { invoiceNumbers: [3] }])
    expect(codeMessage("give_back.paid_by_advance", "en", malformed)).toBe(
      codeMessage("server.internal", "en"),
    );
});

it.each(["ca-ES", "ca-ES-valencia"])("joins the payments on account in %s", (locale) => {
  const params = { invoiceNumbers: ["S/90", "S/91", "S/92"] };
  expect(codeMessage("give_back.paid_by_advance", locale, params)).toBe(
    "El plat es va pagar amb els pagaments a compte S/90, S/91 i S/92.",
  );
});

it("joins the payments on account in Galician", () => {
  const params = { invoiceNumbers: ["S/90", "S/91", "S/92"] };
  expect(codeMessage("give_back.paid_by_advance", "gl-ES", params)).toBe(
    "Este prato pagouse cos pagamentos a conta S/90, S/91 e S/92.",
  );
});

it("says how much the bill's own payments still hold before a payment on account's money is refunded", () => {
  const params = { money: "49.50" };
  expect(codeMessage("invoice_correction.own_money_left", "en", params)).toBe(
    `The bill's own payments still hold €49.50.`,
  );
  expect(codeMessage("invoice_correction.own_money_left", "es", params)).toBe(
    `Los pagos de la propia cuenta aún tienen 49,50\u00a0€.`,
  );
  expect(codeMessage("invoice_correction.own_money_left", "en", {})).toBe(
    codeMessage("server.internal", "en"),
  );
});

it("says a closed bill's overpayment comes back first, in every language the till's refusals have", () => {
  const params = { money: "9.50" };
  expect(codeMessage("give_back.overpaid_first", "en", params)).toBe(
    "This bill was paid €9.50 over its total; that overpayment comes back first.",
  );
  expect(codeMessage("give_back.overpaid_first", "es", params)).toBe(
    `Esta cuenta se pagó con ${formatMoney("9.50", "es")} de más; ese pago de más se devuelve primero.`,
  );
  expect(codeMessage("give_back.overpaid_first", "ca-ES", params)).toBe(
    `Aquest compte es va pagar amb ${formatMoney("9.50", "ca-ES")} de més; aquest excés es retorna primer.`,
  );
  expect(codeMessage("give_back.overpaid_first", "ca-ES-valencia", params)).toBe(
    `Este compte es va pagar amb ${formatMoney("9.50", "ca-ES-valencia")} de més; este excés es retorna primer.`,
  );
  expect(codeMessage("give_back.overpaid_first", "gl-ES", params)).toBe(
    `Esta conta pagouse con ${formatMoney("9.50", "gl-ES")} de máis; ese exceso devólvese primeiro.`,
  );
  expect(codeMessage("give_back.overpaid_first", "en", {})).toBe(
    codeMessage("server.internal", "en"),
  );
});

it("says what can still go back from a payment on account's own ticket, naming it, and sends a bill refund to that ticket", () => {
  const ticket = { invoiceNumber: "A/12" };
  expect(codeMessage("tender.refund_of_advance", "en", ticket)).toBe(
    "This receipt or invoice A/12 is an advance payment, so dishes or goodwill cannot be refunded from it now. Any extra paid on top can still be refunded.",
  );
  expect(codeMessage("tender.refund_of_advance", "es", ticket)).toBe(
    "Este ticket o factura A/12 es un pago a cuenta, así que ahora no se puede devolver desde él dinero de platos o por cortesía. Lo pagado de más, si lo hay, sí se puede devolver.",
  );
  for (const locale of ["ca-ES", "ca-ES-valencia"])
    expect(codeMessage("tender.refund_of_advance", locale, ticket)).toBe(
      "El tiquet o la factura A/12 correspon a un pagament a compte. Ara no se’n poden retornar diners pels plats o per cortesia. L’import pagat de més, si n’hi ha, sí que es pot retornar.",
    );
  expect(codeMessage("bill.refund_of_advance", "en", ticket)).toBe(
    "This advance payment has its own receipt or invoice A/12, so it is not refunded from the bill.",
  );
  expect(codeMessage("bill.refund_of_advance", "es", ticket)).toBe(
    "Este pago se cobró a cuenta y tiene su propio ticket o factura A/12, así que no se devuelve desde la cuenta.",
  );
  expect(codeMessage("bill.refund_of_advance", "en")).toMatch(
    /^This advance payment has its own receipt or invoice, so /,
  );
  expect(codeMessage("tender.refund_of_advance", "en")).toMatch(
    /^This receipt or invoice is an advance payment, so /,
  );
});

it("says the bill took the payment on account off, naming the bill when it is known", () => {
  const params = { invoiceNumber: "A/45" };
  expect(codeMessage("advance.taken_off_final_invoice", "en", params)).toBe(
    "This advance payment was taken off the bill A/45, so dishes or goodwill cannot be refunded from this receipt or invoice.",
  );
  expect(codeMessage("advance.taken_off_final_invoice", "es", params)).toBe(
    "Este pago a cuenta se descontó de la cuenta A/45, así que no se puede devolver desde este ticket o factura dinero de platos o por cortesía.",
  );
  expect(codeMessage("advance.taken_off_final_invoice", "en")).toBe(
    "This advance payment was taken off the bill, so dishes or goodwill cannot be refunded from this receipt or invoice.",
  );
  expect(codeMessage("advance.taken_off_final_invoice", "es")).toBe(
    "Este pago a cuenta se descontó de la cuenta, así que no se puede devolver desde este ticket o factura dinero de platos o por cortesía.",
  );
});

it.each([
  [
    "en",
    "This advance payment was taken off the bill A/45, which is not fully paid yet, so dishes or goodwill cannot be refunded from this receipt or invoice.",
    "This advance payment was taken off the bill, which is not fully paid yet, so dishes or goodwill cannot be refunded from this receipt or invoice.",
  ],
  [
    "es",
    "Este pago a cuenta se descontó de la cuenta A/45, que aún no está pagada del todo, así que no se puede devolver desde este ticket o factura dinero de platos o por cortesía.",
    "Este pago a cuenta se descontó de la cuenta, que aún no está pagada del todo, así que no se puede devolver desde este ticket o factura dinero de platos o por cortesía.",
  ],
])(
  "says the bill is not fully paid yet, whether or not it can be reopened, in %s",
  (locale, named, unnamed) => {
    const unpaid = { finalNotFullyPaid: true };
    expect(
      codeMessage("advance.taken_off_final_invoice", locale, { ...unpaid, invoiceNumber: "A/45" }),
    ).toBe(named);
    expect(codeMessage("advance.taken_off_final_invoice", locale, unpaid)).toBe(unnamed);
    expect(
      codeMessage("advance.taken_off_final_invoice", locale, {
        invoiceNumber: "A/45",
        reopenBill: true,
      }),
    ).toBe(named);
  },
);

it("says only what failed, never where to go or what to do next", () => {
  const cases = [{}, { finalNotFullyPaid: true }, { reopenBill: true }, undefined];
  for (const locale of ["en", "es"])
    for (const params of cases)
      expect(codeMessage("advance.taken_off_final_invoice", locale, params)).not.toMatch(
        /Refund on|Reopen|refunds|Devolución en|Reabre|devuelve/,
      );
});

it.each([
  ["en", "That is more than is left to refund from this bill's payments."],
  ["es", "Es más de lo que queda por devolver de los pagos de esta cuenta."],
])("says there is too little left to refund (%s)", (locale, plain) => {
  expect(codeMessage("invoice_correction.money_short", locale)).toBe(plain);
});

it("says in Galician that an advance was taken on account, not charged to the bill", () => {
  expect(codeMessage("bill.refund_of_advance", "gl-ES", { invoiceNumber: "A/12" })).toBe(
    "Este pagamento a conta ten o seu propio tícket ou factura A/12. Non se pode devolver desde a conta.",
  );
});

it("says a bill cannot be printed, paid or closed while a refund of the named advance is under way", () => {
  const advance = { invoiceNumber: "A/12" };
  expect(codeMessage("advance.correction_open", "en", advance)).toBe(
    "This bill cannot be printed, paid or closed while a refund on the advance payment A/12 is under way.",
  );
  expect(codeMessage("advance.correction_open", "es", advance)).toBe(
    "La cuenta no se puede imprimir, cobrar ni cerrar mientras siga en curso una devolución del pago a cuenta A/12.",
  );
  expect(codeMessage("advance.correction_open", "en")).toMatch(
    /while a refund on the advance payment is under way\.$/,
  );
});

it("tells staff only Charge waits for the advance's open money back when Cash takes the payment", () => {
  const advance = { invoiceNumber: "A/12", cashTakes: true };
  expect(codeMessage("advance.correction_open", "en", advance)).toBe(
    "Charge is not available while a refund on the advance payment A/12 is under way.",
  );
  expect(codeMessage("advance.correction_open", "es", advance)).toBe(
    "No se puede usar Cobrar mientras siga en curso una devolución del pago a cuenta A/12.",
  );
  expect(codeMessage("advance.correction_open", "en", { cashTakes: true })).toBe(
    "Charge is not available while a refund on the advance payment is under way.",
  );
});

it("says a refund is already under way on the receipt", () => {
  expect(codeMessage("invoice_correction.already_open", "en")).toBe(
    "A refund on this receipt is already under way.",
  );
  expect(codeMessage("invoice_correction.already_open", "es")).toBe(
    "Ya hay una devolución en curso en este ticket.",
  );
});

it.each([
  ["en", "The saved print data for this receipt or invoice was removed after a week."],
  ["es", "Los datos de impresión de este ticket o factura se eliminaron al cabo de una semana."],
])("explains why the original print data is no longer available in %s", (locale, words) => {
  expect(codeMessage("print_job.sale_payload_expired", locale)).toBe(words);
});

it("says the till follows the main box after a handover refusal", () => {
  expect(codeMessage("handover.stepping_down", "en")).toBe(
    "This box is handing over or has handed over the venue, so it refused this action. The till follows the main box once that box is taking sales.",
  );
  expect(codeMessage("handover.stepping_down", "es")).toBe(
    "Este servidor está traspasando el local o ya lo ha traspasado, así que ha rechazado esta acción. La caja seguirá al servidor principal cuando ese servidor acepte ventas.",
  );
});

it("tells the till why sales are paused during shutdown", () => {
  expect(codeMessage("box.shutdown_in_progress", "en")).toBe("This box is paused for shutdown.");
  expect(codeMessage("box.shutdown_in_progress", "es")).toBe(
    "Este servidor está en pausa para apagarse.",
  );
});

it.each([
  [
    "order.dining_fixed",
    "You cannot choose eat here or take away for this order",
    "En este pedido no se puede elegir para tomar aquí o para llevar",
  ],
  [
    "order.dining_locked",
    "This order has already gone to the kitchen or been paid, so it can no longer switch between eat here and take away. The screen now shows the way it is sold",
    "Este pedido ya ha ido a cocina o ya tiene un cobro, así que ya no se puede cambiar entre para tomar aquí y para llevar. La pantalla muestra ahora cómo se vende",
  ],
  [
    "order.dining_differs",
    "One of these bills is to eat here and the other to take away, so dishes cannot move between them.",
    "Una de estas cuentas es para tomar aquí y la otra para llevar, así que los platos no pueden pasar de una a otra.",
  ],
])("words %s in English and Spanish (A1522)", (code, en, es) => {
  expect(codeMessage(code, "en")).toBe(en);
  expect(codeMessage(code, "es")).toBe(es);
});

it("explains why a custom item blocks the switch to takeaway (A1564)", () => {
  expect(codeMessage("order.custom_item_rate_required", "en")).toBe(
    "This order cannot switch to takeaway while any custom item has no takeaway VAT rate.",
  );
  expect(codeMessage("order.custom_item_rate_required", "es")).toBe(
    "Este pedido no se puede cambiar a «Para llevar» mientras haya artículos libres sin un tipo de IVA para llevar.",
  );
});

it.each([
  [
    "eat_in",
    "This order is sold to eat here and cannot be changed to take away",
    "Este pedido se vende para tomar aquí y no se puede cambiar a para llevar",
  ],
  [
    "takeaway",
    "This order is sold to take away and cannot be changed to eat here",
    "Este pedido se vende para llevar y no se puede cambiar a para tomar aquí",
  ],
])(
  "names the way an order.dining_fixed order is sold (%s), in English and Spanish (A1522)",
  (dining, en, es) => {
    expect(codeMessage("order.dining_fixed", "en", { dining })).toBe(en);
    expect(codeMessage("order.dining_fixed", "es", { dining })).toBe(es);
  },
);

it.each([
  "department_transfer.desk_unavailable",
  "department_transfer.structure_unsupported",
  "reader.not_found",
  "reader.provider_disconnected",
  "device.forbidden_station",
  "device.pairing_closed",
  "reader.payment_in_progress",
  "sale.department_missing",
  "clock.unusable",
])("never sends staff to somebody else for %s, in either language", (code) => {
  expect(codeMessage(code, "en")).not.toMatch(/ask a manager|tell a manager|a manager can/i);
  expect(codeMessage(code, "es")).not.toMatch(/responsable|encargado/i);
  expect(codeMessage(code, "en")).not.toBe(codeMessage("server.internal", "en"));
  expect(codeMessage(code, "es")).not.toBe(codeMessage("server.internal", "es"));
});

it.each([
  ["set_menu.moves_with_set_menu", "Hake", "Hake"],
  ["set_menu.dish_sold_by_measure", "by weight", "al peso"],
] as const)("words %s in English and Spanish", (code, english, spanish) => {
  const params = { dishName: "Hake" };
  expect(codeMessage(code, "en-GB", params)).toContain(english);
  expect(codeMessage(code, "es-ES", params)).toContain(spanish);
});

it.each([
  [
    "set_menu.worked_out_by_bill",
    "This is a set menu the bill works out by itself.",
    "Este es un menú que la cuenta calcula sola.",
  ],
] as const)(
  "states just the set-menu refusal for %s in English and Spanish",
  (code, english, spanish) => {
    expect(codeMessage(code, "en-GB")).toBe(english);
    expect(codeMessage(code, "es-ES")).toBe(spanish);
  },
);

it("words Print the bill's not-served refusal, in both languages", () => {
  expect(codeMessage("meal_end.unserved_dishes", "en")).toBe(
    "Some dishes are not marked as served, so the bill was not printed.",
  );
  expect(codeMessage("meal_end.unserved_dishes", "es")).toBe(
    "Algunos platos no están marcados como servidos, así que no se ha impreso la cuenta.",
  );
});

it("words Print the bill's other refusals, in both languages", () => {
  expect(codeMessage("meal_end.already_issued", "en")).toBe("This bill already has its receipt.");
  expect(codeMessage("meal_end.already_issued", "es")).toBe("Esta cuenta ya tiene su ticket.");
  expect(codeMessage("meal_end.no_printer", "en")).toBe("This device has no receipt printer.");
  expect(codeMessage("meal_end.no_printer", "es")).toBe(
    "Este dispositivo no tiene impresora de tickets.",
  );
  expect(codeMessage("meal_end.delivery_unavailable", "en")).toBe(
    "This full invoice cannot go where it was chosen to go.",
  );
  expect(codeMessage("meal_end.delivery_unavailable", "es")).toBe(
    "Esta factura completa no puede ir adonde se eligió.",
  );
});

it("words the table refusals Print the bill shows in their own words, in both languages", () => {
  const pins: [string, string, string][] = [
    [
      "draft.out_of_date",
      "This order has changed since you opened it.",
      "Este pedido ha cambiado desde que lo abriste.",
    ],
    [
      "invoice.recipient_invalid",
      "The customer's invoice details are invalid.",
      "Los datos de facturación del cliente no son válidos.",
    ],
    [
      "fiscal.taxpayer_domicile_missing",
      "The business's registered address is missing, so a full invoice cannot be issued or corrected.",
      "Falta el domicilio fiscal del negocio, así que no se puede emitir ni corregir una factura completa.",
    ],
    ["session.required", "Your shift session has ended.", "Tu sesión ha terminado."],
    [
      "till.origin_refused",
      "This page cannot change the till.",
      "Esta página no puede hacer cambios en la caja.",
    ],
    [
      "submission.id_reused",
      "This request could not be matched to what was sent before.",
      "Esta petición no coincide con la que se envió antes.",
    ],
    [
      "clock.unusable",
      "Can't be recorded: the box's clock is wrong.",
      "No se puede registrar: la hora del servidor es incorrecta.",
    ],
  ];
  for (const [code, en, es] of pins) {
    expect(codeMessage(code, "en")).toBe(en);
    expect(codeMessage(code, "es")).toBe(es);
  }
});

it.each([
  [
    "free_item",
    "This free dish can only be cancelled with the last paid dish on the bill.",
    "Este plato de invitación solo se puede cancelar con el último plato pagado de la cuenta.",
  ],
  [
    "served",
    "A dish given free with this one has been served, so it cannot come back with it.",
    "Un plato por invitación que iba con este ya se ha servido, así que no puede volver con él.",
  ],
  [
    "not_listed",
    "This dish can only be cancelled together with the free dish.",
    "Este plato solo se puede cancelar junto con el plato de invitación.",
  ],
])("words tab.free_item_with_dish by its reason %s", (reason, english, spanish) => {
  expect(codeMessage("tab.free_item_with_dish", "en", { reason })).toBe(english);
  expect(codeMessage("tab.free_item_with_dish", "es", { reason })).toBe(spanish);
});

it("words tab.free_item_with_dish with an unknown reason as a readable sentence", () => {
  for (const locale of ["en", "es"]) {
    const general = codeMessage("tab.free_item_with_dish", locale, { reason: "constructor" });
    expect(general).not.toBe(codeMessage("unknown", locale));
    expect(general).not.toContain("tab.free_item_with_dish");
  }
});

it.each([
  [
    "free_item",
    "A dish given free on this bill can no longer come back with the paid dishes chosen here: the bill changed since this window opened. The window now shows it as it is.",
    "Un plato por invitación de esta cuenta ya no puede volver con los platos pagados elegidos aquí: la cuenta ha cambiado desde que se abrió esta ventana. La ventana ya la muestra como está.",
  ],
  [
    "not_listed",
    "A dish given free on this bill now comes back with the paid dishes chosen here: the bill changed since this window opened. The window now shows it as it is.",
    "Un plato por invitación de esta cuenta ahora vuelve con los platos pagados elegidos aquí: la cuenta ha cambiado desde que se abrió esta ventana. La ventana ya la muestra como está.",
  ],
])("words Finish table's tab.free_item_with_dish by its reason %s", (reason, english, spanish) => {
  expect(freeItemAtFinishMessage(reason, "en")).toBe(english);
  expect(freeItemAtFinishMessage(reason, "es")).toBe(spanish);
});

it("words Finish table's tab.free_item_with_dish with an unknown reason as the general sentence", () => {
  for (const locale of ["en", "es"])
    expect(freeItemAtFinishMessage("constructor", locale)).toBe(
      codeMessage("tab.free_item_with_dish", locale),
    );
});

it("words bill.below_advances with the advances' amount, and without it when none came", () => {
  expect(codeMessage("bill.below_advances", "en", { advances: "15.00" })).toBe(
    `Part of this bill was paid with its own receipt or invoice (${formatMoney("15.00", "en")}), so it cannot come to less than that.`,
  );
  expect(codeMessage("bill.below_advances", "es", { advances: "15.00" })).toContain(
    `(${formatMoney("15.00", "es")})`,
  );
  expect(codeMessage("bill.below_advances", "en")).toBe(
    "Part of this bill was paid with its own receipt or invoice, so it cannot come to less than that.",
  );
});

it("names the unnamed set-menu dish in Galician", () => {
  expect(codeMessage("set_menu.moves_with_set_menu", "gl-ES")).toBe(
    "Este prato só se pode mover xunto co seu menú pechado.",
  );
});

it("explains why set-menu prices prevent seating a Counter order, with or without amounts", () => {
  const seating = { reason: "seating", advances: "20.00", excess: "6.00" };
  expect(codeMessage("bill.below_advances", "en", seating)).toBe(
    `The set menus at the table would make this order cost ${formatMoney("6.00", "en")} less than the ${formatMoney("20.00", "en")} already paid with its own receipt or invoice.`,
  );
  expect(codeMessage("bill.below_advances", "es", seating)).toBe(
    `Los menús de la mesa dejarían el total de este pedido ${formatMoney("6.00", "es")} por debajo de los ${formatMoney("20.00", "es")} ya pagados con su propio ticket o factura.`,
  );
  expect(codeMessage("bill.below_advances", "gl-ES", seating)).toBe(
    `Cos menús pechados da mesa, o pedido custaría ${formatMoney("6.00", "gl-ES")} menos que os ${formatMoney("20.00", "gl-ES")} xa pagados co seu propio tícket ou factura.`,
  );
  expect(
    codeMessage("bill.below_advances", "gl-ES", { reason: "seating", advances: "20.00" }),
  ).toBe(
    "Parte deste pedido pagouse co seu propio tícket ou factura. Cos menús pechados da mesa, o total quedaría por debaixo dese importe.",
  );
  for (const params of [
    { reason: "seating" },
    { reason: "seating", advances: "20.00" },
    { reason: "seating", excess: "6.00" },
    { reason: "seating", advances: 20, excess: 6 },
  ]) {
    expect(codeMessage("bill.below_advances", "en", params)).toBe(
      "Part of this order was paid with its own receipt or invoice. The set menus at the table would bring the total below that amount.",
    );
    expect(codeMessage("bill.below_advances", "es", params)).toBe(
      "Parte de este pedido se pagó con su propio ticket o factura. Los menús de la mesa dejarían el total por debajo de ese importe.",
    );
  }
});

it("words known and unknown refund failures", () => {
  expect(codeMessage("give_back.changed", "en")).toBe(
    "What can be refunded on this receipt changed since it was checked.",
  );
  expect(codeMessage("give_back.changed", "es")).toBe(
    "Lo que se puede devolver de este ticket cambió desde que se comprobó.",
  );
  expect(codeMessage("give_back.changed", "gl-ES")).toBe(
    "Cambiou o que se pode devolver deste tícket desde que se comprobou.",
  );
  expect(codeMessage("give_back.refund_failed", "en")).toBe(
    "The card company did not make the refund, so that money was not refunded.",
  );
  expect(codeMessage("give_back.refund_failed", "es")).toBe(
    "La compañía de la tarjeta no hizo la devolución, así que ese dinero no se ha devuelto.",
  );
  for (const locale of ["en", "es"]) {
    expect(codeMessage("give_back.failed", locale)).toBe(codeMessage("unknown", locale));
    expect(codeMessage("give_back.failed", locale)).not.toContain("give_back.failed");
  }
});

it("asks whether to keep, edit or remove an amount off a dish whose price a save changed, in both languages", () => {
  expect(codeMessage("adjustment.amount_on_changed_dish", "en")).toBe(
    "This change would alter the price of a dish with a fixed-amount discount.",
  );
  expect(codeMessage("adjustment.amount_on_changed_dish", "es")).toBe(
    "Este cambio modificaría el precio de un plato con un descuento de importe fijo.",
  );
});

const REGIME_REFUSALS = [
  [
    "unsupported",
    "Receipts cannot be made full invoices at this venue.",
    "En este local los tickets no se pueden convertir en factura completa.",
  ],
  [
    "missing",
    "This receipt has no filing record, so it cannot become a full invoice.",
    "Este ticket no tiene registro presentado, así que no se puede convertir en factura completa.",
  ],
  [
    "voided",
    "This receipt was cancelled, so there is nothing to invoice.",
    "Este ticket se anuló, así que no hay nada que facturar.",
  ],
  [
    "not_simplified",
    "This is not a receipt, so it cannot become a full invoice.",
    "Esto no es un ticket, así que no se puede convertir en factura completa.",
  ],
  [
    "filing_versions_unusable",
    "This receipt's filed figures cannot be checked, so it cannot become a full invoice.",
    "No se pueden comprobar las cifras presentadas de este ticket, así que no se puede convertir en factura completa.",
  ],
] as const;

it.each([
  ...REGIME_REFUSALS,
  [
    "already_reissued",
    "This receipt is already a full invoice.",
    "Este ticket ya es una factura completa.",
  ],
  [
    "is_credit",
    "This is the credit made when its receipt became a full invoice, so it cannot become one itself.",
    "Es el abono hecho al convertir su ticket en factura completa, así que no puede convertirse en una.",
  ],
  [
    "nothing_left",
    "There is nothing left to invoice on this receipt.",
    "No queda nada que facturar en este ticket.",
  ],
  [
    "correction_open",
    "A refund on this receipt is under way.",
    "Hay una devolución en curso en este ticket.",
  ],
  [
    "refund_pending",
    "A card refund on this receipt is still waiting for the card company.",
    "Una devolución con tarjeta de este ticket aún espera a la compañía de la tarjeta.",
  ],
  [
    "advance_taken_off",
    "This advance payment was already taken off the bill, so it cannot become a full invoice.",
    "Este pago a cuenta ya se descontó de la cuenta, así que no se puede convertir en factura completa.",
  ],
] as const)("words sale.reissue_not_admitted for %s in English and Spanish", (reason, en, es) => {
  const params = { saleId: "s1", reason };
  expect(codeMessage("sale.reissue_not_admitted", "en", params)).toBe(en);
  expect(codeMessage("sale.reissue_not_admitted", "es", params)).toBe(es);
});

it("words nothing_left in the other languages", () => {
  const word = (locale: string) =>
    codeMessage("sale.reissue_not_admitted", locale, { reason: "nothing_left" });
  expect(["ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"].map(word)).toEqual([
    "No queda res per facturar en aquest tiquet.",
    "No queda res per a facturar en este tiquet.",
    "Non queda nada que facturar neste tícket.",
    "Tiket honetan ez da ezer geratzen fakturatzeko.",
  ]);
});

it("words already_reissued the same when the refusal names the full invoice", () => {
  const params = { saleId: "s1", reason: "already_reissued", invoiceSaleId: "i1" };
  expect(codeMessage("sale.reissue_not_admitted", "en", params)).toBe(
    "This receipt is already a full invoice.",
  );
  expect(codeMessage("sale.reissue_not_admitted", "es", params)).toBe(
    "Este ticket ya es una factura completa.",
  );
});

it.each(REGIME_REFUSALS)(
  "words fiscal.credit_not_admitted for %s as the full invoice refusal does",
  (reason, en, es) => {
    const params = { saleId: "s1", reason };
    expect(codeMessage("fiscal.credit_not_admitted", "en", params)).toBe(en);
    expect(codeMessage("fiscal.credit_not_admitted", "es", params)).toBe(es);
  },
);

it.each(["sale.reissue_not_admitted", "fiscal.credit_not_admitted"])(
  "words %s with an unknown or missing reason without the generic message",
  (code) => {
    for (const params of [undefined, { reason: "constructor" }, { reason: "already_reissued_x" }]) {
      expect(codeMessage(code, "en", params)).toBe("This receipt cannot be made a full invoice.");
      expect(codeMessage(code, "es", params)).toBe(
        "Este ticket no se puede convertir en factura completa.",
      );
    }
  },
);

it("does not send staff to somebody else from a full invoice refusal", () => {
  const reasons = [
    ...REGIME_REFUSALS.map(([reason]) => reason),
    "already_reissued",
    "is_credit",
    "nothing_left",
    "correction_open",
    "refund_pending",
    "advance_taken_off",
  ];
  for (const reason of reasons) {
    expect(codeMessage("sale.reissue_not_admitted", "en", { reason })).not.toMatch(
      /manager|support|contact/i,
    );
    expect(codeMessage("sale.reissue_not_admitted", "es", { reason })).not.toMatch(
      /responsable|soporte|contacte/i,
    );
  }
});

it("words the whole-invoice correction refusals for cancelling and reopening too", () => {
  expect(codeMessage("sale.correction_not_whole", "en")).toBe(
    "This invoice was corrected while you were working.",
  );
  expect(codeMessage("sale.correction_not_whole", "es")).toBe(
    "Esta factura se ha corregido mientras trabajabas.",
  );
  expect(codeMessage("sale.correction_history_unusable", "en")).toBe(
    "The earlier corrections to this receipt or invoice cannot be read, so what you asked for cannot be done.",
  );
  expect(codeMessage("sale.correction_history_unusable", "es")).toBe(
    "No se pueden leer las correcciones anteriores de este ticket o factura, así que no se puede hacer lo que has pedido.",
  );
});

it("words each refused recall by what failed, in English and Spanish", () => {
  expect(codeMessage("line_recall.discounted", "en")).toBe(
    "This dish has a discount, so it can't go back to New order.",
  );
  expect(codeMessage("line_recall.custom_item", "es")).toBe(
    "Este plato tiene su propio precio, así que no puede volver a Nuevo pedido.",
  );
  expect(codeMessage("line_recall.set_menu_dish", "en")).toBe(
    "This dish is part of a set menu, so it can't go back to New order.",
  );
  expect(codeMessage("line_recall.cancelled_part", "es")).toBe(
    "Parte de este plato está cancelada.",
  );
});

it("words a dish whose station has stopped taking orders, in both languages", () => {
  expect(codeMessage("menu_period.last_orders", "en")).toBe(
    "The station that makes this dish has stopped taking orders.",
  );
  expect(codeMessage("menu_period.last_orders", "es")).toBe(
    "La estación que prepara este plato ya no admite pedidos.",
  );
});

it("words Take off's refusals of a booking's payment in both languages, naming both amounts", () => {
  const params = { advances: "1000.00", mealTotal: "800.00" };
  expect(codeMessage("advance.exceeds_bill", "en", params)).toBe(
    `The payment (${formatMoney("1000.00", "en")}) is more than this bill (${formatMoney("800.00", "en")}).`,
  );
  expect(codeMessage("advance.exceeds_bill", "es", params)).toBe(
    `El pago (${formatMoney("1000.00", "es")}) es mayor que esta cuenta (${formatMoney("800.00", "es")}).`,
  );
  expect(codeMessage("advance.exceeds_bill", "en", { advances: "1000.00" })).toBe(
    codeMessage("no.such_code", "en"),
  );
  expect(codeMessage("advance.not_waiting", "en")).toBe(
    "This booking's payment is no longer waiting.",
  );
  expect(codeMessage("advance.not_waiting", "es")).toBe(
    "El pago de esta reserva ya no está pendiente.",
  );
});

it("words the refusals of Reopen bill and of closing a reopened bill in both languages", () => {
  for (const [code, en, es] of [
    ["bill.not_closed", "This bill is not closed", "Esta cuenta no está cerrada"],
    ["bill.reopened", "This bill has been reopened", "Esta cuenta se ha reabierto"],
    [
      "bill.collection_cancelled",
      t("counter.collection_cancelled", "en"),
      t("counter.collection_cancelled", "es"),
    ],
    ["bill.closed_at_zero", "This bill was corrected to zero", "Esta cuenta se corrigió a cero"],
    [
      "bill.changed_since_last_close",
      "This bill has changed since it was closed",
      "Esta cuenta ha cambiado desde que se cerró",
    ],
    [
      "bill.dish_holds_goodwill",
      "A dish on this bill holds part of a refund already made, so its price cannot go below that part.",
      "Un plato de esta cuenta incluye parte de una devolución ya hecha, así que su precio no puede bajar de esa parte.",
    ],
    ["bill.not_reopened", "This bill has not been reopened", "Esta cuenta no se ha reabierto"],
  ] as const) {
    expect(codeMessage(code, "en")).toBe(en);
    expect(codeMessage(code, "es")).toBe(es);
  }
});

it.each([
  [
    "tab.line_not_found",
    "This item is no longer on this bill.",
    "Este artículo ya no está en esta cuenta.",
  ],
  [
    "bill.nothing_outstanding",
    "Nothing is left to pay on this bill.",
    "No queda nada por pagar en esta cuenta.",
  ],
])("ends %s's refusal in Pay with a full stop, in both languages", (code, english, spanish) => {
  expect(codeMessage(code, "en")).toBe(english);
  expect(codeMessage(code, "es")).toBe(spanish);
});

it.each([
  ["en", "This bill is from an earlier day, so no dishes or extras can be added to it."],
  ["es", "Esta cuenta es de un día anterior, así que no se le pueden añadir platos ni extras."],
  ["ca-ES", "El compte és d’un dia anterior i no s’hi poden afegir plats ni extres."],
  ["ca-ES-valencia", "El compte és d’un dia anterior i no s’hi poden afegir plats ni extres."],
  ["gl-ES", "Esta conta é dun día anterior e non se lle poden engadir pratos nin extras."],
])("words the refusal to add to an earlier day's bill in %s", (locale, words) => {
  expect(codeMessage("bill.reopened_away", locale)).toBe(words);
});

it("explains why a named order cannot take a parked allergy", () => {
  expect(codeMessage("bill.allergy_answered", "en")).toBe(
    "This order already has an allergy answer.",
  );
  expect(codeMessage("bill.allergy_answered", "es")).toBe(
    "Este pedido ya tiene una respuesta sobre alergias.",
  );
});

it.each(["ca-ES", "ca-ES-valencia"])("explains why printing stopped in %s", (locale) => {
  expect(codeMessage("printer.deleted", locale)).toBe(
    "S’ha eliminat la impressora. El treball d’impressió no es tornarà a enviar.",
  );
});

it.each([
  ["ca-ES", "Aquest plat"],
  ["ca-ES-valencia", "Este plat"],
])("names the unnamed set-menu dish in %s", (locale, dish) => {
  expect(codeMessage("set_menu.moves_with_set_menu", locale)).toBe(
    `${dish} només es pot moure amb el seu menú tancat.`,
  );
});

it.each([
  ["ca-ES", "per sota dels"],
  ["ca-ES-valencia", "per davall dels"],
])("compares the lower order total with the advances in %s", (locale, below) => {
  const seating = { reason: "seating", advances: "20.00", excess: "6.00" };
  expect(codeMessage("bill.below_advances", locale, seating)).toBe(
    `Amb els menús de la taula, el total de la comanda quedaria ${formatMoney("6.00", locale)} ${below} ${formatMoney("20.00", locale)} ja pagats amb el seu propi tiquet o factura.`,
  );
});

it.each([
  ["en", "SumUp shows €17.00 already refunded."],
  ["es", "En SumUp ya constan devueltos 17,00\u00a0€."],
  ["ca-ES", "A SumUp ja consten 17,00\u00a0€ retornats."],
  ["ca-ES-valencia", "En SumUp ja consten 17,00\u00a0€ retornats."],
  ["gl-ES", "En SumUp xa constan devoltos 17,00\u00a0€."],
  ["eu-ES", "SumUp-en arabera, 17,00\u00a0€ itzuli dira dagoeneko."],
])("names what SumUp already refunded in %s", (locale, words) => {
  expect(codeMessage("tender.refunded_elsewhere", locale, { money: "17.00" })).toBe(words);
  expect(codeMessage("tender.refunded_elsewhere", locale)).toBe(
    codeMessage("server.internal", locale),
  );
});

it("does not imply the other box's refund succeeded", () => {
  expect(codeMessage("tender.refunded_on_another_box", "en")).toBe(
    "This payment cannot be refunded here.",
  );
});

it("identifies which document a Basque advance refusal names", () => {
  for (const cashTakes of [true, false]) {
    expect
      .soft(codeMessage("advance.correction_open", "eu-ES", { cashTakes, invoiceNumber: "A/12" }))
      .toContain("Aurrerakina A/12:");
    expect
      .soft(codeMessage("advance.correction_open", "eu-ES", { cashTakes }))
      .toContain("Aurrerakina:");
  }
  for (const finalNotFullyPaid of [true, false]) {
    expect
      .soft(
        codeMessage("advance.taken_off_final_invoice", "eu-ES", {
          finalNotFullyPaid,
          invoiceNumber: "F/24",
        }),
      )
      .toContain("Kontuaren agiria F/24:");
    expect
      .soft(codeMessage("advance.taken_off_final_invoice", "eu-ES", { finalNotFullyPaid }))
      .toContain("Kontuaren agiria:");
  }
});

it("explains why a float refund needs a drawer even on a till that can choose one", () => {
  expect(codeMessage("waiter_float.refund_at_till", "en")).toBe(
    "This refund was not made: cash taken into a waiter’s float can be refunded in cash only from a drawer.",
  );
});

it.each(["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])(
  "distinguishes missing items from unreadable corrections in %s",
  (locale) => {
    const message = codeMessage("give_back.items_missing", locale);
    expect(message).not.toBe(codeMessage("unknown", locale));
    expect(message).not.toBe(codeMessage("sale.correction_history_unusable", locale));
    if (locale === "en")
      expect(message).toBe(
        "The items on this receipt or invoice are missing, so the refund cannot be recorded.",
      );
  },
);
