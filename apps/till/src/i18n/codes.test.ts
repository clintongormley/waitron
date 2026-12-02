import { en, es } from "./strings.js";
import { afterEach, expect, it } from "vitest";
import { setLocale } from "./t.js";
import {
  codeMessage,
  freeItemAtFinishMessage,
  giveBackFilingMessage,
  giveBackReasonMessage,
} from "./codes.js";
import { formatMoney } from "@waitron/shared";

it("explains an empty order in English and Spanish", () => {
  expect(codeMessage("sale.empty_basket", "en")).toBe(
    "This order has no items. Add an item before continuing.",
  );
  expect(codeMessage("sale.empty_basket", "es")).toBe(
    "Este pedido no tiene artículos. Añade uno antes de continuar.",
  );
});

it.each([
  "tender.refund_exceeds_payment",
  "tender.refund_unavailable",
  "tender.refund_in_progress",
  "tender.refund_not_found",
  "tender.manual_refund_pin_required",
])("explains settled-tender refusal %s in English and Spanish", (code) => {
  for (const locale of ["en", "es"]) {
    expect(codeMessage(code, locale)).not.toBe(codeMessage("unknown", locale));
    expect(codeMessage(code, locale)).not.toContain(code);
  }
});

it("words Keep as tip refused while the venue takes no tips, saying to give the money back", () => {
  expect(codeMessage("bill.tip_not_allowed_on_excess", "en")).toBe(
    "This venue does not take tips. Refund the money instead.",
  );
  expect(codeMessage("bill.tip_not_allowed_on_excess", "es")).toBe(
    "Este local no acepta propinas. Devuelve el dinero.",
  );
});

it("words Keep as tip refused for an amount that has changed, asking staff to check it and choose again", () => {
  expect(codeMessage("bill.overpaid_changed", "en")).toBe(
    "What this bill was paid over its total has changed. Check the new amount and choose again.",
  );
  expect(codeMessage("bill.overpaid_changed", "es")).toBe(
    "Lo pagado de más en esta cuenta ha cambiado. Revisa el nuevo importe y vuelve a elegir.",
  );
});

it("words Keep as tip refused on a bill that comes to nothing, saying why and to give the money back", () => {
  expect(codeMessage("bill.tip_needs_a_sale", "en")).toBe(
    "This bill comes to nothing, so there is no sale to tip on. Refund the money instead.",
  );
  expect(codeMessage("bill.tip_needs_a_sale", "es")).toBe(
    "Esta cuenta no suma nada, así que no hay venta en la que dejar propina. Devuelve el dinero.",
  );
});

it("words a bill paid more than it comes to without promising Keep as tip where the bill does not offer it", () => {
  expect(codeMessage("bill.overpaid", "en")).toBe(
    "This bill has been paid more than it comes to. First refund the extra on the bill, or keep it as a tip where the bill offers that.",
  );
  expect(codeMessage("bill.overpaid", "es")).toBe(
    "Esta cuenta se ha pagado de más. Primero devuelve en la cuenta lo que sobra, o guárdalo como propina si la cuenta lo ofrece.",
  );
});

it("words a refund that now has to be recorded on the receipt, in both languages", () => {
  expect(codeMessage("tender.refund_needs_correction", "en")).toBe(
    "This money now has to be recorded on the receipt or invoice as it is refunded. Close this window and open Refund again to carry on.",
  );
  expect(codeMessage("tender.refund_needs_correction", "es")).toBe(
    "Este dinero ahora tiene que registrarse en el ticket o la factura al devolverse. Cierra esta ventana y vuelve a abrir Devolución para continuar.",
  );
});

it("words a card refund still waiting on a payment like one waiting on the bill", () => {
  expect(codeMessage("tender.refund_in_progress", "en")).toBe(
    "A card refund of this payment is still waiting for the card company's answer. Try again once it has answered.",
  );
  expect(codeMessage("tender.refund_in_progress", "es")).toBe(
    "Una devolución a tarjeta de este pago aún espera la respuesta de la compañía de la tarjeta. Vuelve a intentarlo cuando haya respondido.",
  );
});

it("tells staff money back that can still be recorded ends with Finish or Stop here", () => {
  expect(codeMessage("invoice_correction.still_correctable", "en")).toBe(
    "A refund was made and can still be recorded. Press Finish or Stop here.",
  );
  expect(codeMessage("invoice_correction.still_correctable", "es")).toBe(
    "Ya se ha devuelto dinero y aún se puede registrar. Pulsa Terminar o Parar aquí.",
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
    "This page cannot change the till. Open the till from the venue's address and try again.",
    "Esta página no puede hacer cambios en la caja. Abre la caja desde la dirección del local e inténtalo de nuevo.",
  ],
  [
    "server.waiting_sales",
    "No box is taking sales right now. The till carries on as soon as one does.",
    "Ningún servidor acepta ventas ahora mismo. La caja continúa en cuanto uno las acepte.",
  ],
  [
    "party.not_found",
    "The table order could not be found.",
    "No se ha encontrado el pedido de la mesa.",
  ],
  ["kitchen_note.invalid", "Check the note for the station.", "Revisa la nota para la estación."],
  [
    "kitchen_note.too_long",
    "Use no more than 2,000 characters.",
    "Usa un máximo de 2000 caracteres.",
  ],
  [
    "kitchen_note.out_of_date",
    "This note changed on another device. Read it again before editing.",
    "Esta nota ha cambiado en otro dispositivo. Vuelve a leerla antes de editarla.",
  ],
  [
    "tab.portions_too_many",
    "At most 99 of one dish can be added at a time. Lower it to 99, then add the rest.",
    "Se pueden añadir como máximo 99 de un mismo plato a la vez. Baja a 99 y añade el resto después.",
  ],
])("explains %s in English and Spanish", (code, english, spanish) => {
  expect(codeMessage(code, "en-GB")).toBe(english);
  expect(codeMessage(code, "es-ES")).toBe(spanish);
});

it.each(["constructor", "toString", "__proto__"])(
  "falls back to the English refusal message for inherited locale key %s",
  (locale) => {
    expect(codeMessage("swap.not_found", locale)).toBe("That swap could not be found");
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
  expect(msg).toBe("Something went wrong, try again");
  expect(msg).not.toContain("some.unmapped_code");
});

it("degrades a code colliding with an Object.prototype member to the generic sentence", () => {
  // "toString"/"constructor" resolve an inherited method under a bare lookup.
  expect(codeMessage("toString", "en")).toBe("Something went wrong, try again");
  expect(codeMessage("constructor", "es")).toBe("Algo salió mal, inténtalo de nuevo");
});

it("defaults to the module locale when none is passed (shipped default en-GB)", () => {
  expect(codeMessage("swap.not_found")).toBe("That swap could not be found");
  setLocale("es-ES");
  expect(codeMessage("swap.not_found")).toBe("No se ha encontrado ese cambio de turno");
});

it("resolves a shut pairing window to its own actionable copy, in both locales", () => {
  expect(codeMessage("device.pairing_closed", "en")).toBe(
    "New devices aren't being accepted right now. Open “Add a device” in the dashboard, under Devices, then try again.",
  );
  expect(codeMessage("device.pairing_closed", "es")).toBe(
    "Ahora mismo no se aceptan dispositivos nuevos. Abre «Añadir un dispositivo» en el panel, en Dispositivos, y vuelve a intentarlo.",
  );
  expect(codeMessage("device.unauthorized", "en")).toBe(
    "This device could not be verified for this action. Reload or reopen Waitron on this device, then try again.",
  );
  expect(codeMessage("device.unauthorized", "es")).toBe(
    "No se ha podido verificar este dispositivo para esta acción. Recarga o vuelve a abrir Waitron en este dispositivo y vuelve a intentarlo.",
  );
});

it("degrades the other join refusals to the generic sentence, naming nothing about the venue", () => {
  // Deliberate: a specific sentence for either would tell an unapproved device something about the
  // venue's state.
  expect(codeMessage("device.join_rate_limited", "en")).toBe("Something went wrong, try again");
  expect(codeMessage("device.join_full", "en")).toBe("Something went wrong, try again");
});

it("degrades a knock overtaken by another knock or by Pair to the generic try-again sentence", () => {
  expect(codeMessage("device.join_stale", "en")).toBe("Something went wrong, try again");
  expect(codeMessage("device.join_stale", "es")).toBe("Algo salió mal, inténtalo de nuevo");
});

it.each([
  [
    "copied_bill.unanswered",
    "This bill came from the copy this box started from. Answer “Has this table paid?” on it, then try again.",
    "Esta cuenta viene de la copia con la que arrancó este servidor. Responde a «¿Ha pagado esta mesa?» en ella y vuelve a intentarlo.",
  ],
  [
    "copied_bill.not_marked",
    "This bill no longer needs that answer: another till has answered it, or it is closed. Go back to the bill.",
    "Esta cuenta ya no necesita esa respuesta: otra caja la ha respondido o está cerrada. Vuelve a la cuenta.",
  ],
])("words %s for a bill copied from the old box in both languages", (code, english, spanish) => {
  expect(codeMessage(code, "en")).toBe(english);
  expect(codeMessage(code, "es")).toBe(spanish);
});

it("tells staff about a card payment and an unavailable item or variant in both languages", () => {
  expect(codeMessage("order.payment_in_flight", "en")).toBe(
    "A card payment for this order is in progress. Wait for it to finish before changing the order",
  );
  expect(codeMessage("order.payment_in_flight", "es")).toBe(
    "Se está cobrando este pedido con tarjeta. Espera a que termine antes de cambiarlo",
  );
  expect(codeMessage("product.unavailable", "en")).toBe(
    "An item on this order is no longer available. Remove it and try again",
  );
  expect(codeMessage("product.unavailable", "es")).toBe(
    "Un artículo de este pedido ya no está disponible. Quítalo e inténtalo de nuevo",
  );
  expect(codeMessage("product.variant_unavailable", "en")).toBe(
    "A variant on this order is no longer available. Change or remove that item and try again",
  );
  expect(codeMessage("product.variant_unavailable", "es")).toBe(
    "Una variante de este pedido ya no está disponible. Cambia o quita ese artículo e inténtalo de nuevo",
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
    "This item has already been started, so it can no longer be changed. You can cancel it",
  );
  expect(codeMessage("ticket.already_started", "es")).toBe(
    "Este artículo ya se ha empezado, así que ya no se puede cambiar. Puedes cancelarlo",
  );
  expect(codeMessage("ticket.already_started", "en", { stationName: "Grill" })).toBe(
    "Grill has already started this item, so it can no longer be changed. You can cancel it",
  );
  expect(codeMessage("ticket.already_started", "es", { stationName: "Grill" })).toBe(
    "Grill ya ha empezado este artículo, así que ya no se puede cambiar. Puedes cancelarlo",
  );
  expect(codeMessage("ticket.already_fired", "en")).toBe(
    "This item has already been sent and cannot be changed. You can cancel it",
  );
  expect(codeMessage("ticket.already_fired", "es")).toBe(
    "Este artículo ya se ha enviado y no se puede cambiar. Puedes cancelarlo",
  );
  expect(codeMessage("ticket.already_fired", "en", { stationName: "Bar" })).toBe(
    "This item has already been sent to Bar and cannot be changed. You can cancel it",
  );
  expect(codeMessage("ticket.already_fired", "es", { stationName: "Bar" })).toBe(
    "Este artículo ya se ha enviado a Bar y no se puede cambiar. Puedes cancelarlo",
  );
  expect(codeMessage("ticket.already_sent", "en")).toBe(
    "This item has already been sent and cannot be changed. You can cancel it",
  );
  expect(codeMessage("ticket.already_sent", "es")).toBe(
    "Este artículo ya se ha enviado y no se puede cambiar. Puedes cancelarlo",
  );
});

it("explains station move refusals in English and Spanish", () => {
  expect(codeMessage("ticket.not_sent", "en")).toBe(
    "This item has not been sent yet. Choose where it is made before sending it",
  );
  expect(codeMessage("ticket.not_sent", "es")).toBe(
    "Este artículo aún no se ha enviado. Elige dónde se prepara antes de enviarlo",
  );
  expect(codeMessage("ticket.made_here", "en")).toBe(
    "This item is made here at the till, so it cannot be moved to a station",
  );
  expect(codeMessage("ticket.made_here", "es")).toBe(
    "Este artículo se prepara aquí en la caja, así que no se puede pasar a una estación",
  );
  expect(codeMessage("route.station_inactive", "en")).toBe(
    "That station has been disabled. Choose another",
  );
  expect(codeMessage("route.station_inactive", "es")).toBe(
    "Esa estación se ha deshabilitado. Elige otra",
  );
  expect(codeMessage("station.not_found", "en")).toBe(
    "That station no longer exists. Choose another",
  );
  expect(codeMessage("station.not_found", "es")).toBe("Esa estación ya no existe. Elige otra");
});

it("says in both languages that a served quantity does not fit the line", () => {
  expect(codeMessage("tab.serve_quantity_invalid", "en")).toBe(
    "That quantity cannot be marked on this line. Check how many are left to serve, or how many were served",
  );
  expect(codeMessage("tab.serve_quantity_invalid", "es")).toBe(
    "No se puede marcar esa cantidad en esta línea. Comprueba cuántos quedan por servir o cuántos se han servido",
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
    "bill.manual_refund_pin_required",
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

it("words the bill-would-owe-less refusal so it fits a comp or discount as well as a move, in both languages", () => {
  expect(codeMessage("bill.received_exceeds_total", "en")).toBe(
    "The bill would owe less than has already been paid on it. Take less off the bill, or refund the difference first",
  );
  expect(codeMessage("bill.received_exceeds_total", "es")).toBe(
    "La cuenta quedaría por debajo de lo que ya se ha pagado. Quita menos de la cuenta o devuelve antes la diferencia",
  );
});

it("words a refusal because a discount on the bill no longer applies, in both languages", () => {
  expect(codeMessage("adjustment.no_longer_applies", "en")).toBe(
    "A discount on this bill no longer applies. Remove it or give a different discount on the bill, then try again",
  );
  expect(codeMessage("adjustment.no_longer_applies", "es")).toBe(
    "Un descuento de esta cuenta ya no se aplica. Quítalo o da otro descuento en la cuenta e inténtalo de nuevo",
  );
});

it("explains each refusal of an unsent order, in both languages", () => {
  expect(
    ["draft.taken_over", "draft.already_submitted", "draft.out_of_date", "draft.not_found"].map(
      (code) => [codeMessage(code, "en"), codeMessage(code, "es")],
    ),
  ).toEqual([
    [
      "This order belongs to someone else. Reload the table to see it",
      "Este pedido es de otra persona. Vuelve a cargar la mesa para verlo",
    ],
    [
      "This order has already been sent. Reload the table to see it",
      "Este pedido ya se ha enviado. Vuelve a cargar la mesa para verlo",
    ],
    [
      "This order has changed since you opened it. Reload it and make your change again",
      "Este pedido ha cambiado desde que lo abriste. Vuelve a cargarlo y repite el cambio",
    ],
    [
      "This unsent order is no longer on this table. Reload the table and try again",
      "Este pedido sin enviar ya no está en esta mesa. Vuelve a cargar la mesa e inténtalo de nuevo",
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
    [
      "This table has changed since you opened it. Reload the floor and try again",
      "Esta mesa ha cambiado desde que la abriste. Vuelve a cargar el plano e inténtalo de nuevo",
    ],
    [
      "Someone else changed this table. Reload it and try again",
      "Otra persona ha cambiado esta mesa. Vuelve a cargarla e inténtalo de nuevo",
    ],
    [
      "A bill for this table is still unpaid. Take payment before finishing the table",
      "Hay una cuenta de esta mesa sin pagar. Cóbrala antes de cerrar la mesa",
    ],
    [
      "Items still on hold cannot move to the counter until their group is fired. They can move to another table.",
      "Los artículos en espera no se pueden pasar al mostrador hasta que se marche su grupo. Sí se pueden pasar a otra mesa.",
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
  expect(codeMessage("tab.not_open", "en")).toBe(
    "That bill is no longer open. Choose another bill and send again",
  );
  expect(codeMessage("tab.not_open", "es")).toBe(
    "Esa cuenta ya no está abierta. Elige otra cuenta y vuelve a enviar el pedido",
  );
});

it("explains a snooze refused because another group is the one waiting, in both languages", () => {
  expect([codeMessage("group.not_waiting", "en"), codeMessage("group.not_waiting", "es")]).toEqual([
    "Only the next group to fire can be snoozed. Check the table before trying again",
    "Solo se puede posponer el siguiente grupo por marchar. Revisa la mesa antes de volver a intentarlo",
  ]);
});

it("says a held dish cancelled in full cannot be sent, in both languages", () => {
  expect([
    codeMessage("group.line_cancelled", "en"),
    codeMessage("group.line_cancelled", "es"),
  ]).toEqual([
    "That item has been cancelled, so there is nothing to send. Check the table before trying again",
    "Ese artículo se ha cancelado, así que no hay nada que enviar. Revisa la mesa antes de volver a intentarlo",
  ]);
});

it("says a table needs clearing, and that a table has gone, in both languages", () => {
  expect(codeMessage("table.needs_clearing", "en")).toBe(
    "That table needs clearing first. Mark it cleared, then try again",
  );
  expect(codeMessage("table.needs_clearing", "es")).toBe(
    "Esa mesa está por recoger. Márcala como recogida e inténtalo de nuevo",
  );
  expect(codeMessage("table.not_found", "en")).toBe("That table no longer exists");
  expect(codeMessage("table.not_found", "es")).toBe("Esa mesa ya no existe");
});

it("words the refusals a bill move to a table or away from its party can meet, in both languages", () => {
  for (const code of ["table.already_in_party", "table.inactive"]) {
    for (const locale of ["en", "es"]) {
      expect(codeMessage(code, locale)).not.toBe(codeMessage("some.unmapped_code", locale));
    }
  }
  expect(codeMessage("table.already_in_party", "en")).toBe(
    "Those guests already have that table. Choose another table",
  );
  expect(codeMessage("table.already_in_party", "es")).toBe(
    "Esa mesa ya es de estos clientes. Elige otra mesa",
  );
  expect(codeMessage("table.inactive", "en")).toBe(
    "That table is no longer in use. Choose another table",
  );
  expect(codeMessage("table.inactive", "es")).toBe("Esa mesa ya no está en uso. Elige otra mesa");
});

it("words Split a table's refusals of a table the party does not hold, or its only table, in both languages", () => {
  expect(codeMessage("table.not_joined", "en")).toBe(
    "That table is not one of these guests' tables. Reload the table and try again",
  );
  expect(codeMessage("table.not_joined", "es")).toBe(
    "Esa mesa no es de estos clientes. Vuelve a cargar la mesa e inténtalo de nuevo",
  );
  expect(codeMessage("table.not_shared", "en")).toBe(
    "This is the only table these guests have, so it cannot be split off",
  );
  expect(codeMessage("table.not_shared", "es")).toBe(
    "Es la única mesa de estos clientes, así que no se puede separar",
  );
});

it("says in both languages why a table cannot be joined across service areas, or seats no guests", () => {
  expect(codeMessage("service_zone.join_mismatch", "en")).toBe(
    "Those tables are in different service areas, so they cannot be joined",
  );
  expect(codeMessage("service_zone.join_mismatch", "es")).toBe(
    "Esas mesas están en zonas de servicio distintas, así que no se pueden unir",
  );
  expect(codeMessage("service_zone.mode_incompatible", "en")).toBe(
    "That table is in an area that does not seat guests. Choose another table",
  );
  expect(codeMessage("service_zone.mode_incompatible", "es")).toBe(
    "Esa mesa está en una zona sin servicio de mesa. Elige otra mesa",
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
    "adjustment.not_standing",
    "adjustment_reason.not_found",
  ]) {
    expect(codeMessage(code, "en"), code).not.toBe(generic.en);
    expect(codeMessage(code, "es"), code).not.toBe(generic.es);
    expect(codeMessage(code, "en"), code).not.toBe(codeMessage(code, "es"));
  }
  expect(codeMessage("adjustment.approval_required", "en")).toBe(
    "Someone who can approve this must enter their PIN",
  );
  expect(codeMessage("adjustment.approval_required", "es")).toBe(
    "Alguien que pueda autorizarlo debe introducir su PIN",
  );
  expect(codeMessage("adjustment.over_limit", "en")).toBe(codeMessage("server.internal", "en"));
  expect
    .soft(codeMessage("adjustment.exceeds_amount", "en"))
    .toBe("That discount is more than the amount it applies to. Enter a smaller amount");
  expect(codeMessage("adjustment.no_reduction", "en")).toBe(
    "That takes nothing off. Check whether it is already free, or enter a larger discount",
  );
  expect(codeMessage("adjustment.no_reduction", "es")).toBe(
    "Así no se descuenta nada. Comprueba si ya es gratis o introduce un descuento mayor",
  );
  expect(codeMessage("adjustment.not_standing", "en")).toBe(
    "A discount on these dishes has already come off this bill. Reload the bill and try again",
  );
  expect(codeMessage("adjustment.not_standing", "es")).toBe(
    "Un descuento de estos platos ya se ha quitado de esta cuenta. Vuelve a cargar la cuenta e inténtalo de nuevo",
  );
  expect(codeMessage("adjustment.weighed_partial", "en")).toBe(
    "Part of an item sold by weight or measure can't be discounted. Discount the whole line instead",
  );
  expect(codeMessage("adjustment.weighed_partial", "es")).toBe(
    "Parte de un artículo que se vende al peso o por medida no se puede descontar. Haz un descuento sobre la línea entera",
  );
  expect(codeMessage("adjustment.quantity_invalid", "en")).toBe(
    "That quantity cannot be used on this line. Check how many are on it; an extra is done whole",
  );
  expect(codeMessage("adjustment.quantity_invalid", "es")).toBe(
    "No se puede usar esa cantidad en esta línea. Comprueba cuántos hay; un extra va entero",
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

it("explains an approver who may not approve, in both languages, naming no identifier", () => {
  for (const locale of ["en", "es"] as const) {
    expect(codeMessage("authorization.not_permitted", locale)).not.toBe(
      codeMessage("server.internal", locale),
    );
    expect(codeMessage("authorization.not_permitted", locale)).not.toContain("authorization");
  }
});

it("says in both languages that a bill presented, paid or discarded is no longer open, naming no identifier", () => {
  expect(codeMessage("working_order.not_open", "en")).toBe(
    "This bill is no longer open: it has been presented, paid or discarded",
  );
  expect(codeMessage("working_order.not_open", "es")).toBe(
    "Esta cuenta ya no está abierta: se ha presentado, pagado o descartado",
  );
});

it("says what to do about each refusal of an unpaid departure, in both languages", () => {
  const cases = {
    "unpaid_departure.unfired_dishes": {
      en: "This bill holds items the station is not making: not sent, on hold, or waiting for the pass and not fully served. Cancel them first, then record the departure again",
      es: "Esta cuenta tiene artículos que la estación no está preparando: sin enviar, en espera, o esperando al pase y sin servir del todo. Cancélalos primero y vuelve a registrar la salida",
    },
    "unpaid_departure.nothing_outstanding": {
      en: "There is nothing to record as unpaid for this bill. Check that you chose the right bill",
      es: "No hay nada que registrar sin pagar en esta cuenta. Comprueba que has elegido la cuenta correcta",
    },
  };
  for (const [code, text] of Object.entries(cases)) {
    expect(codeMessage(code, "en")).toBe(text.en);
    expect(codeMessage(code, "es")).toBe(text.es);
  }
});

it("words each refusal Nothing was served can meet, in both languages, naming no identifier", () => {
  const generic = {
    en: codeMessage("server.internal", "en"),
    es: codeMessage("server.internal", "es"),
  };
  for (const code of [
    "working_order.not_placed",
    "working_order.reason_required",
    "series.no_corrective_for_node",
    "sale.correction_exceeds_total",
    "sale.correction_not_whole",
  ]) {
    expect(codeMessage(code, "en")).not.toBe(generic.en);
    expect(codeMessage(code, "es")).not.toBe(generic.es);
    expect(codeMessage(code, "en")).not.toContain(code);
  }
});

it("words Nothing was served's refusals of served dishes and of a receipt AEAT has not answered, holds or refused, in both languages", () => {
  expect(codeMessage("bill.served_dishes", "en")).toBe(
    "These dishes were served or charged, so the receipt can't be cancelled. Take payment, or use Reopen bill where it is offered.",
  );
  expect(codeMessage("bill.served_dishes", "es")).toBe(
    "Estos platos se sirvieron o se cobran, así que el ticket no se puede anular. Cobra la cuenta o, si se ofrece, usa Reabrir cuenta.",
  );
  expect(codeMessage("fiscal.original_unanswered", "en")).toBe(
    "This receipt is waiting for the tax agency's answer, or sending it to the agency is on hold. Fiscal filing, on the dashboard, shows which and what to do. Then try again.",
  );
  expect(codeMessage("fiscal.original_unanswered", "es")).toBe(
    "Este ticket está esperando la respuesta de la Agencia Tributaria, o su envío a la Agencia está detenido. Remisión a la AEAT, en el panel, muestra cuál de las dos cosas ha pasado y qué hacer. Después vuelve a intentarlo.",
  );
  expect(codeMessage("fiscal.original_refused", "en")).toBe(
    "AEAT refused this receipt, so it cannot be cancelled. Take payment.",
  );
  expect(codeMessage("fiscal.original_refused", "es")).toBe(
    "La AEAT rechazó este ticket, así que no se puede anular. Cobra la cuenta.",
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

it("explains that unsupported published menus require a venue reset in both languages", () => {
  expect(codeMessage("menu.reset_required", "en")).toBe(
    "This venue has a menu in an unsupported format. Reset the venue before using menus.",
  );
  expect(codeMessage("menu.reset_required", "es-ES")).toBe(
    "Este local tiene una carta en un formato no compatible. Restablece el local antes de usar las cartas.",
  );
});

it("says no prep station can make one of the dishes and where to fix it, in both locales", () => {
  expect(codeMessage("station.no_default", "en")).toBe(
    "No prep station can make one of these dishes. Fix this in the dashboard, on the Prep stations page.",
  );
  expect(codeMessage("station.no_default", "es")).toBe(
    "Ninguna estación de preparación puede preparar uno de estos platos. Corrígelo en el panel, en la página Estaciones de preparación.",
  );
});

it("says where a device's profile can be changed when it refuses an action, in both locales", () => {
  expect(codeMessage("device.forbidden_action", "en")).toBe(
    "This device's profile doesn't allow that. It can be changed in the dashboard, under Device profiles.",
  );
  expect(codeMessage("device.forbidden_action", "es")).toBe(
    "El perfil de este dispositivo no lo permite. Se puede cambiar en el panel, en Perfiles de dispositivo.",
  );
});

it("says a zone the device's profile does not work in, and a profile left with no zone, in both locales", () => {
  expect(codeMessage("service_zone.not_allowed", "en")).toBe(
    "This device's profile does not work in that area. Choose one of its own areas",
  );
  expect(codeMessage("service_zone.not_allowed", "es")).toBe(
    "El perfil de este dispositivo no trabaja en esa zona. Elige una de sus zonas",
  );
  expect(codeMessage("device_profile.no_service_zone", "en")).toBe(
    "This device's profile has no area it can take orders in. It can be changed in the dashboard, under Hardware › Device profiles",
  );
  expect(codeMessage("device_profile.no_service_zone", "es")).toBe(
    "El perfil de este dispositivo no tiene ninguna zona en la que tomar pedidos. Se puede cambiar en el panel, en Hardware › Perfiles de dispositivo",
  );
});

it("tells staff a card payment refused by a profile switch charged nothing, in both languages", () => {
  expect(codeMessage("device.profile_changed", "en")).toBe(
    "This device switched to another profile while the payment was starting. No card was charged. Try again.",
  );
  expect(codeMessage("device.profile_changed", "es")).toBe(
    "Este dispositivo ha cambiado a otro perfil mientras se iniciaba el pago. No se ha cobrado ninguna tarjeta. Inténtalo de nuevo.",
  );
});

it("explains a pending invoice delivery and a refused original instead of the generic error", () => {
  expect(codeMessage("invoice_delivery.active", "en")).toBe(
    "This invoice is already waiting for delivery. Check its status before trying again.",
  );
  expect(codeMessage("invoice_delivery.active", "es")).toBe(
    "Esta factura ya está pendiente de entrega. Comprueba su estado antes de intentarlo de nuevo.",
  );
  expect(codeMessage("invoice_delivery.receipt_invalid", "en")).toBe(
    "That original receipt cannot be printed. Check the invoice's delivery status or ask a manager.",
  );
  expect(codeMessage("invoice_delivery.receipt_invalid", "es")).toBe(
    "No se puede imprimir ese ticket original. Comprueba el estado de entrega de la factura o avisa a un responsable.",
  );
});

it("says invoice email is unavailable and names no paper choice, which the email form lacks, in both languages", () => {
  expect(codeMessage("invoice_delivery.email_unavailable", "en")).toBe(
    "This invoice can't be emailed from this box. In the dashboard, check the mail server in System → Email and the Email field on the department's Receipts tab in Departments and zones.",
  );
  expect(codeMessage("invoice_delivery.email_unavailable", "es")).toBe(
    "Esta factura no se puede enviar por correo desde este servidor. En el panel, revisa el servidor de correo en Sistema → Correo y el campo Correo electrónico de la pestaña Recibos del departamento en Departamentos y zonas.",
  );
});

it("says Find a bill cannot email this invoice, in both languages", () => {
  expect(codeMessage("invoice_delivery.corrective_only", "en")).toBe(
    "Find a bill cannot email this invoice.",
  );
  expect(codeMessage("invoice_delivery.corrective_only", "es")).toBe(
    "Buscar cuenta no puede enviar esta factura por correo.",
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

it("explains the closed-zone refusal while preserving payment and move choices in both languages", () => {
  expect(codeMessage("service_zone.closed", "en")).toBe(
    "That area is closed now, so nothing new can be ordered there. Bills there can still be paid or moved.",
  );
  expect(codeMessage("service_zone.closed", "es")).toBe(
    "Esa zona está cerrada ahora, así que no se puede pedir nada nuevo. Las cuentas se pueden cobrar o mover.",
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
    "This device no longer shows that screen. Choose its profile's screen in the dashboard, under Device profiles.",
  );
  expect(codeMessage("kitchen_screen.not_allowed", "es")).toBe(
    "Este dispositivo ya no muestra esa pantalla. Elige la pantalla de su perfil en el panel, en Perfiles de dispositivo.",
  );
});

it("says a printer was deleted, or no longer exists, in both languages", () => {
  expect(codeMessage("printer.deleted", "en")).toBe(
    "The printer was deleted, so this job will not be retried.",
  );
  expect(codeMessage("printer.deleted", "es")).toBe(
    "La impresora se eliminó, así que este trabajo no se volverá a intentar.",
  );
  expect(codeMessage("printer.not_found", "en")).toBe(
    "That printer no longer exists. Choose another",
  );
  expect(codeMessage("printer.not_found", "es")).toBe("Esa impresora ya no existe. Elige otra");
});

it("says a receipt copy has no printer on this device, and what to do, in both languages", () => {
  expect(codeMessage("receipt.no_printer", "en")).toBe(
    "This device has no receipt printer switched on. Choose one in Equipment, or print the copy from another device.",
  );
  expect(codeMessage("receipt.no_printer", "es")).toBe(
    "Este dispositivo no tiene ninguna impresora de tickets activada. Elige una en Equipo o imprime la copia desde otro dispositivo.",
  );
  expect(codeMessage("invoice_delivery.receipt_unavailable", "en")).toBe(
    "This device has no receipt printer switched on to print the invoice on. Choose one in Equipment, then try again.",
  );
  expect(codeMessage("invoice_delivery.receipt_unavailable", "es")).toBe(
    "Este dispositivo no tiene ninguna impresora de tickets activada para imprimir la factura. Elige una en Equipo e inténtalo de nuevo.",
  );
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
      "merge.member_invalid",
      "That table is no longer joined to these tables",
      "Esa mesa ya no está unida a estas mesas",
    ],
    ["merge.split_all", "Leave at least one table joined", "Deja al menos una mesa unida"],
    [
      "merge.strands_party",
      "Leave one of the guests' tables",
      "Deja una de las mesas de los clientes",
    ],
  ];
  for (const [code, en, es] of words) {
    expect(codeMessage(code, "en")).toBe(en);
    expect(codeMessage(code, "es")).toBe(es);
  }
});

it("says the floor changed under a till, in English and Spanish", () => {
  expect(codeMessage("floor_today.out_of_date", "en")).toBe(
    "The floor has changed. Check and try again",
  );
  expect(codeMessage("floor_today.out_of_date", "es")).toBe(
    "La sala ha cambiado. Revísala y vuelve a intentarlo",
  );
});

it("says the layout changed under a till, in English and Spanish", () => {
  expect(codeMessage("floor_today.layout_changed", "en")).toBe(
    "The layout has changed. Check the floor and try again",
  );
  expect(codeMessage("floor_today.layout_changed", "es")).toBe(
    "El plano ha cambiado. Revisa la sala e inténtalo de nuevo",
  );
});

it("tells staff a department without a tax-agency description cannot sell, and who fixes it, in both languages", () => {
  expect(codeMessage("department.operation_description_required", "en")).toBe(
    "This department has no tax-agency description yet, so it cannot sell. A manager can add it in the dashboard, under Departments and zones.",
  );
  expect(codeMessage("department.operation_description_required", "es")).toBe(
    "Este departamento aún no tiene descripción para Hacienda, así que no puede vender. Un responsable puede añadirla en el panel, en Departamentos y zonas.",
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
    "These zone choices changed. Read them again before saving.",
    "Estas selecciones de zonas han cambiado. Vuelve a cargarlas antes de guardar.",
  ],
])("explains device zone refusal %s", (code, en, es) => {
  expect(codeMessage(code, "en")).toBe(en);
  expect(codeMessage(code, "es")).toBe(es);
});

it("says a table needs moving in both languages", () => {
  expect([
    codeMessage("table.needs_moving", "en"),
    codeMessage("table.needs_moving", "es"),
  ]).toEqual([
    "That table needs moving. Mark it moved first",
    "Esa mesa está por mover. Márcala como movida primero",
  ]);
});

it("says a booking holds a table back, in both languages", () => {
  expect([codeMessage("table.booked", "en"), codeMessage("table.booked", "es")]).toEqual([
    "That table has a booking. Move or cancel it first",
    "Esa mesa tiene una reserva. Muévela o cancélala primero",
  ]);
});

it("says a start whose time is unconfirmed means nothing can be recorded, and points at Check the time, in both languages", () => {
  expect([
    codeMessage("clock.unconfirmed", "en-GB"),
    codeMessage("clock.unconfirmed", "es-ES"),
  ]).toEqual([
    "Can't be recorded: the box is waiting for its time to be confirmed. Use “Check the time” at the top of the screen.",
    "No se puede registrar: el servidor espera a que se confirme su hora. Usa «Comprobar la hora» en la parte superior de la pantalla.",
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
      "Cobrado con tarjeta, pero la venta no se ha registrado. No vuelvas a cobrar; avisa al encargado.",
      "Card charged, but the sale is not recorded. Do not charge again; tell a manager.",
    ],
    [
      "clock.unusable",
      "No se puede registrar: la hora del servidor es incorrecta. Se puede poner en hora en el panel, en Estado del servidor.",
      "Can't be recorded: the box's clock is wrong. It can be set in the dashboard, under Box status.",
    ],
  ];
  for (const [code, spanish, english] of cases) {
    expect(codeMessage(code, "es-ES")).toBe(spanish);
    expect(codeMessage(code, "en-GB")).toBe(english);
    expect(codeMessage(code, "es-ES")).not.toBe(codeMessage("server.internal", "es-ES"));
    expect(codeMessage(code, "en-GB")).not.toBe(codeMessage("server.internal", "en-GB"));
  }
});

it("words a dish whose period has ended, in both languages", () => {
  expect(codeMessage("menu_period.ended", "en")).toBe(
    "A dish's period has ended. Review the order and remove dishes from ended periods before sending again.",
  );
  expect(codeMessage("menu_period.ended", "es")).toBe(
    "Ha terminado el periodo de un plato. Revisa el pedido y quita los platos de periodos terminados antes de volver a enviarlo.",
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

it("A773 pass asks the pass to check a refreshed screen when its card went stale", () => {
  expect(codeMessage("ticket.pass_context_changed", "en-GB")).toBe(en["station.table_changed"]);
  expect(codeMessage("ticket.pass_context_changed", "es-ES")).toBe(es["station.table_changed"]);
  expect(codeMessage("ticket.pass_context_changed", "en-GB")).toBe(
    "The screen has been refreshed: check it and press again.",
  );
  expect(codeMessage("ticket.pass_context_changed", "es-ES")).toBe(
    "La pantalla se ha actualizado: revísala y vuelve a pulsar.",
  );
});

// A deferred close's refusals (apps/server/src/deferred-close.ts).
it.each([
  [
    "deferred_close.ineligible",
    "This bill can't be closed as a deferred payment: it has already been paid, changed or cancelled, or its total is zero",
    "Esta cuenta no se puede cerrar como pago aplazado: ya se ha pagado, modificado o anulado, o su total es cero",
  ],
  [
    "deferred_close.conflict",
    "This bill's total or invoice changed since you opened this window. Check the new details and confirm again.",
    "El total o la factura de esta cuenta han cambiado desde que abriste esta ventana. Revisa los datos nuevos y vuelve a confirmar.",
  ],
])("explains close-deferred refusal %s in English and Spanish", (code, english, spanish) => {
  expect(codeMessage(code, "en")).toBe(english);
  expect(codeMessage(code, "es")).toBe(spanish);
});

it("words the merge refusal for invoice details that changed, in both languages", () => {
  expect(codeMessage("bill.merge_invoice_choice_required", "en")).toBe(
    "The bills' invoice details have changed. Check them and merge again.",
  );
  expect(codeMessage("bill.merge_invoice_choice_required", "es")).toBe(
    "Los datos de factura de las cuentas han cambiado. Revísalos y vuelve a juntarlas.",
  );
});

const deferredTaken = [
  "Someone has already taken a payment on this bill, closed it or cancelled it. The bill on screen now shows what happened.",
  "Alguien ya ha cobrado un pago de esta cuenta, la ha cerrado o la ha anulado. La cuenta en pantalla ya muestra lo que ha pasado.",
] as const;
const deferredCorrected = [
  "This bill's invoice has been corrected, so it can't be closed as a deferred payment. Take payment with Pay instead.",
  "La factura de esta cuenta se ha rectificado, así que no se puede cerrar como pago aplazado. Cobra la cuenta con Cobrar.",
] as const;

it.each([
  ["prior_payment", ...deferredTaken],
  [
    "sold_by_old_box",
    "The old main box already invoiced a card payment for this bill before it returned its records here. Check that invoice in Find a bill before you charge this bill.",
    "El servidor principal anterior ya facturó un pago con tarjeta de esta cuenta antes de devolver aquí sus registros. Revisa esa factura en Buscar cuenta antes de cobrar esta cuenta.",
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
    "The old main box already invoiced a card payment for this bill (OLD/7, 15/10/2026) before it returned its records here. Check that invoice in Find a bill before you charge this bill.",
  );
  expect(codeMessage("deferred_close.ineligible", "es-ES", params)).toBe(
    "El servidor principal anterior ya facturó un pago con tarjeta de esta cuenta (OLD/7, 15/10/2026) antes de devolver aquí sus registros. Revisa esa factura en Buscar cuenta antes de cobrar esta cuenta.",
  );
});

it("says a dish list that no longer matches the invoice is out of date, in English and Spanish", () => {
  expect(codeMessage("sale.correction_scope_invalid", "en")).toBe(
    "The dishes chosen are not on this receipt. Close this window and open Refund again.",
  );
  expect(codeMessage("sale.correction_scope_invalid", "es")).toBe(
    "Los platos elegidos no están en este ticket. Cierra esta ventana y vuelve a abrir Devolución.",
  );
});

it.each([
  [
    "en",
    "A card refund of this bill is still waiting for the card company's answer. Try again once it has answered.",
  ],
  [
    "es",
    "Una devolución a tarjeta de esta cuenta aún espera la respuesta de la compañía de la tarjeta. Vuelve a intentarlo cuando haya respondido.",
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
    "The till cannot cancel or credit this invoice this way. If it has been paid, use Refund.",
  );
  expect(codeMessage("sale.correction_unsupported", "es")).toBe(
    "La caja no puede anular ni abonar esta factura de esta forma. Si ya se ha pagado, usa Devolución.",
  );
});

it("words a not_simplified refusal in both places", () => {
  const notSimplified = { reason: "not_simplified" };
  const pins: [string, Record<string, string>, string, string][] = [
    [
      "codeMessage",
      notSimplified,
      "This invoice cannot be corrected here.",
      "Aquí no se puede rectificar esta factura.",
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

it("words a credit refusal: the receipt's credit is not corrected, its full invoice is", () => {
  const credit = { reason: "credit" };
  expect(codeMessage("sale.correction_not_admitted", "en", credit)).toBe(
    "This is the credit made when its receipt became a full invoice. Refund from the full invoice instead.",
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
      "The refund cannot be recorded on this full invoice now, so Finish is not offered. Press Check again to see whether that has changed.",
      "El dinero devuelto no se puede registrar ahora en esta factura completa, así que no se ofrece Terminar. Pulsa Comprobar de nuevo para ver si ha cambiado.",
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

it("says in Money back under way that the business's registered address is missing, and where to add it", () => {
  expect(
    giveBackFilingMessage("fiscal.taxpayer_domicile_missing", "en", { fullInvoice: true }),
  ).toBe(
    "The business's registered address is missing, so the refund cannot be recorded on this full invoice yet. Add it on the dashboard, under Venue settings › Business. Then press Check again.",
  );
  expect(
    giveBackFilingMessage("fiscal.taxpayer_domicile_missing", "es", { fullInvoice: true }),
  ).toBe(
    "Falta el domicilio fiscal del negocio, así que el dinero devuelto aún no se puede registrar en esta factura completa. Añádelo en el panel, en Ajustes del local › Negocio. Después pulsa Comprobar de nuevo.",
  );
});

it("says in Money back under way that the box's records need checking, so the rest of a full invoice's refund waits and a receipt's recording waits", () => {
  expect(
    giveBackFilingMessage("invoice_correction.chain_unsound", "en", { fullInvoice: true }),
  ).toBe(
    "The box's receipt and invoice records need checking, so no more can be refunded on this full invoice and the refund cannot be recorded on it yet. Money already refunded stays refunded. Press Check again once they have been checked.",
  );
  expect(
    giveBackFilingMessage("invoice_correction.chain_unsound", "es", { fullInvoice: true }),
  ).toBe(
    "Hay que revisar los registros de tickets y facturas del servidor, así que aún no se puede devolver más en esta factura completa ni registrar en ella el dinero devuelto. El dinero ya devuelto queda devuelto. Pulsa Comprobar de nuevo cuando se hayan revisado.",
  );
  expect(giveBackFilingMessage("invoice_correction.chain_unsound", "en", {})).toBe(
    "The box's receipt and invoice records need checking, so the refund cannot be recorded on this receipt yet. Money already refunded stays refunded. Try again once they have been checked.",
  );
  expect(giveBackFilingMessage("invoice_correction.chain_unsound", "es", {})).toBe(
    "Hay que revisar los registros de tickets y facturas del servidor, así que aún no se puede registrar en este ticket el dinero devuelto. El dinero ya devuelto queda devuelto. Vuelve a intentarlo cuando se hayan revisado.",
  );
});

it("says the box's receipt and invoice records need checking, naming cancelled dishes on a full invoice in Give money back", () => {
  const receipt = {
    en: "The box's receipt and invoice records need checking, so dishes or goodwill cannot be refunded or recorded now. Money already refunded stays refunded.",
    es: "Hay que revisar los registros de tickets y facturas del servidor, así que ahora no se puede devolver ni registrar dinero de platos o por cortesía. El dinero ya devuelto queda devuelto.",
  };
  expect(codeMessage("invoice_correction.chain_unsound", "en")).toBe(receipt.en);
  expect(codeMessage("invoice_correction.chain_unsound", "es")).toBe(receipt.es);
  for (const locale of ["en", "es"] as const)
    expect(giveBackReasonMessage("invoice_correction.chain_unsound", locale, {})).toBe(
      receipt[locale],
    );
  expect(
    giveBackReasonMessage("invoice_correction.chain_unsound", "en", { fullInvoice: true }),
  ).toBe(
    "The box's receipt and invoice records need checking, so dishes, cancelled dishes or goodwill cannot be refunded or recorded now; the extra paid on top can be refunded. Money already refunded stays refunded.",
  );
  expect(
    giveBackReasonMessage("invoice_correction.chain_unsound", "es", { fullInvoice: true }),
  ).toBe(
    "Hay que revisar los registros de tickets y facturas del servidor, así que ahora no se puede devolver ni registrar dinero de platos, de platos cancelados o por cortesía; lo pagado de más sí se puede devolver. El dinero ya devuelto queda devuelto.",
  );
});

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
    "Esta factura se anuló, así que no queda nada por rectificar.",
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

it("says what can still go back from a payment on account's own ticket, naming it, and sends a bill refund to that ticket", () => {
  const ticket = { invoiceNumber: "A/12" };
  expect(codeMessage("tender.refund_of_advance", "en", ticket)).toBe(
    "This ticket A/12 is a payment on account, so dishes or goodwill cannot be refunded from it now. Any extra paid on top can still be refunded.",
  );
  expect(codeMessage("tender.refund_of_advance", "es", ticket)).toBe(
    "Este ticket A/12 es un pago a cuenta, así que ahora no se puede devolver desde él dinero de platos o por cortesía. Lo pagado de más, si lo hay, sí se puede devolver.",
  );
  expect(codeMessage("bill.refund_of_advance", "en", ticket)).toBe(
    "This payment was taken on account and has its own ticket A/12, so it is not refunded from the bill. While the table's bill is still open, refund it from that ticket: that refunds the money and takes it off the bill.",
  );
  expect(codeMessage("bill.refund_of_advance", "es", ticket)).toBe(
    "Este pago se cobró a cuenta y tiene su propio ticket A/12, así que no se devuelve desde la cuenta. Mientras la cuenta de la mesa siga abierta, devuélvelo con Devolución en ese ticket: así se devuelve el dinero y se quita de la cuenta.",
  );
  expect(codeMessage("bill.refund_of_advance", "en")).toMatch(
    /^This payment was taken on account and has its own ticket, so /,
  );
  expect(codeMessage("tender.refund_of_advance", "en")).toMatch(
    /^This ticket is a payment on account, so /,
  );
});

it("sends staff to Give money back on the table's receipt while it holds money, then on this ticket for the rest, naming it", () => {
  const holding = { invoiceNumber: "A/45", finalMoneyLeft: "20.00" };
  expect(codeMessage("advance.taken_off_final_invoice", "en", holding)).toBe(
    "This payment on account was already taken off the table's receipt A/45, so dishes or goodwill cannot be refunded from this ticket yet. First open Refund on A/45: it refunds money paid on A/45. Once nothing paid on A/45 is left, Refund on this ticket refunds the rest.",
  );
  expect(codeMessage("advance.taken_off_final_invoice", "es", holding)).toBe(
    "Este pago a cuenta ya se descontó en el ticket de la mesa A/45, así que aún no se puede devolver desde este ticket dinero de platos o por cortesía. Primero devuelve dinero con Devolución en A/45: devuelve dinero pagado en A/45. Cuando no quede nada pagado en A/45, Devolución en este ticket devuelve el resto.",
  );
  expect(codeMessage("advance.taken_off_final_invoice", "en")).toMatch(
    /^This payment on account was already taken off the table's receipt, so dishes or goodwill cannot be refunded from this ticket yet\. First open Refund on that receipt: it refunds money paid on it\. /,
  );
  expect(codeMessage("advance.taken_off_final_invoice", "es")).toMatch(
    /^Este pago a cuenta ya se descontó en el ticket de la mesa, así que .* Devolución en ese ticket: devuelve dinero pagado en él\. /,
  );
});

it.each([
  [
    "en",
    "This payment on account was already taken off the table's receipt A/45, and nothing paid on A/45 is left to refund. Refund on this ticket still refunds money from this payment.",
  ],
  [
    "es",
    "Este pago a cuenta ya se descontó en el ticket de la mesa A/45 y no queda nada pagado en A/45 por devolver. Devolución en este ticket sigue devolviendo dinero de este pago.",
  ],
])(
  "sends staff straight to Give money back on this ticket once the table's receipt has nothing left to give back, in %s",
  (locale, words) => {
    expect(
      codeMessage("advance.taken_off_final_invoice", locale, {
        invoiceNumber: "A/45",
        finalMoneyLeft: "0.00",
      }),
    ).toBe(words);
  },
);

it.each([
  [
    "en",
    "This payment on account was already taken off the table's receipt A/45, which is not fully paid yet, so dishes or goodwill cannot be refunded from this ticket yet. Once A/45 is fully paid, first open Refund on A/45: it refunds money paid on A/45. Once nothing paid on A/45 is left, Refund on this ticket refunds the rest.",
    "This payment on account was already taken off the table's receipt, which is not fully paid yet, so dishes or goodwill cannot be refunded from this ticket yet. Once that receipt is fully paid, first open Refund on it: it refunds money paid on it. Once nothing paid on it is left, Refund on this ticket refunds the rest.",
  ],
  [
    "es",
    "Este pago a cuenta ya se descontó en el ticket de la mesa A/45, que aún no está pagado del todo, así que aún no se puede devolver desde este ticket dinero de platos o por cortesía. Cuando A/45 esté pagado del todo, devuelve primero dinero con Devolución en A/45: devuelve dinero pagado en A/45. Cuando no quede nada pagado en A/45, Devolución en este ticket devuelve el resto.",
    "Este pago a cuenta ya se descontó en el ticket de la mesa, que aún no está pagado del todo, así que aún no se puede devolver desde este ticket dinero de platos o por cortesía. Cuando ese ticket esté pagado del todo, devuelve primero dinero con Devolución en él: devuelve dinero pagado en él. Cuando no quede nada pagado en él, Devolución en este ticket devuelve el resto.",
  ],
])(
  "sends staff to Give money back on the table's receipt only once it is fully paid, while it is still being paid, in %s",
  (locale, named, unnamed) => {
    const unpaid = { finalMoneyLeft: "50.00", finalNotFullyPaid: true };
    expect(
      codeMessage("advance.taken_off_final_invoice", locale, { ...unpaid, invoiceNumber: "A/45" }),
    ).toBe(named);
    expect(codeMessage("advance.taken_off_final_invoice", locale, unpaid)).toBe(unnamed);
  },
);

it.each([
  ["en", "Reopen the bill, then refund it."],
  ["es", "Reabre la cuenta y luego devuelve el dinero."],
])(
  "sends staff to reopen the table's bill before giving the money back, paid in part or not at all, in %s",
  (locale, words) => {
    for (const finalMoneyLeft of ["0.00", "10.00"])
      expect(
        codeMessage("advance.taken_off_final_invoice", locale, {
          invoiceNumber: "A/45",
          finalMoneyLeft,
          reopenBill: true,
        }),
      ).toBe(words);
  },
);

it.each([
  [
    "en",
    "Nothing paid on this bill is left to refund. To refund, choose Refund on the ticket of the payment on account A/12: it refunds money from that payment.",
    "Nothing paid on this bill is left to refund. To refund, choose Refund on the tickets of the payments on account A/12 and A/13: it refunds money from those payments.",
  ],
  [
    "es",
    "No queda nada pagado en esta cuenta por devolver. Para devolver dinero, elige Devolución en el ticket del pago a cuenta A/12: devuelve dinero de ese pago.",
    "No queda nada pagado en esta cuenta por devolver. Para devolver dinero, elige Devolución en los tickets de los pagos a cuenta A/12 y A/13: devuelve dinero de esos pagos.",
  ],
])(
  "points a money back with nothing left to give back straight to Give money back on the payments on account, in %s",
  (locale, one, two) => {
    expect(
      codeMessage("invoice_correction.money_short", locale, {
        moneyLeft: "0.00",
        advanceInvoiceNumbers: ["A/12"],
      }),
    ).toBe(one);
    expect(
      codeMessage("invoice_correction.money_short", locale, {
        moneyLeft: "0.00",
        advanceInvoiceNumbers: ["A/12", "A/13"],
      }),
    ).toBe(two);
  },
);

it("points a money back short of money to Give money back on the payments on account the receipt took off", () => {
  const one = { advanceInvoiceNumbers: ["A/12"] };
  const two = { advanceInvoiceNumbers: ["A/12", "A/13"] };
  expect(codeMessage("invoice_correction.money_short", "en", one)).toBe(
    "That is more than is left to refund from this bill's payments. Enter a smaller amount. For the rest, once this refund is done, choose Refund on the ticket of the payment on account A/12: it refunds money from that payment.",
  );
  expect(codeMessage("invoice_correction.money_short", "es", one)).toBe(
    "Es más de lo que queda por devolver de los pagos de esta cuenta. Escribe un importe menor. Para lo que falte, cuando termine esta devolución, elige Devolución en el ticket del pago a cuenta A/12: devuelve dinero de ese pago.",
  );
  expect(codeMessage("invoice_correction.money_short", "en", two)).toBe(
    "That is more than is left to refund from this bill's payments. Enter a smaller amount. For the rest, once this refund is done, choose Refund on the tickets of the payments on account A/12 and A/13: it refunds money from those payments.",
  );
  expect(codeMessage("invoice_correction.money_short", "es", two)).toBe(
    "Es más de lo que queda por devolver de los pagos de esta cuenta. Escribe un importe menor. Para lo que falte, cuando termine esta devolución, elige Devolución en los tickets de los pagos a cuenta A/12 y A/13: devuelve dinero de esos pagos.",
  );
  for (const params of [undefined, { advanceInvoiceNumbers: [] }])
    expect(codeMessage("invoice_correction.money_short", "en", params)).toBe(
      "That is more than is left to refund from this bill's payments. Enter a smaller amount.",
    );
});

it("reads a money parameter that is not an amount as money left, never as nothing left", () => {
  const advances = { advanceInvoiceNumbers: ["A/12"] };
  for (const moneyLeft of ["", "none", "0,00", 0])
    expect(codeMessage("invoice_correction.money_short", "en", { ...advances, moneyLeft })).toBe(
      codeMessage("invoice_correction.money_short", "en", advances),
    );
  expect(
    codeMessage("invoice_correction.money_short", "en", { ...advances, moneyLeft: "0.0" }),
  ).toBe(codeMessage("invoice_correction.money_short", "en", { ...advances, moneyLeft: "0.00" }));
  expect(
    codeMessage("advance.taken_off_final_invoice", "en", {
      invoiceNumber: "A/45",
      finalMoneyLeft: "none",
    }),
  ).toBe(codeMessage("advance.taken_off_final_invoice", "en", { invoiceNumber: "A/45" }));
});

it.each([
  ["en", "That is more than is left to refund from this bill's payments. Enter a smaller amount."],
  [
    "es",
    "Es más de lo que queda por devolver de los pagos de esta cuenta. Escribe un importe menor.",
  ],
])(
  "leaves Refund a payment out of a correction short of money when no payment on account has money left (%s)",
  (locale, plain) => {
    for (const params of [
      undefined,
      { advanceInvoiceNumbers: [] },
      { moneyLeft: "0.00", advanceInvoiceNumbers: [] },
      { moneyLeft: "12.00", advanceInvoiceNumbers: [] },
    ])
      expect(codeMessage("invoice_correction.money_short", locale, params)).toBe(plain);
  },
);

it("tells staff the receipt waits for the advance's open money back, naming the advance, to finish, stop or cancel it", () => {
  const advance = { invoiceNumber: "A/12" };
  expect(codeMessage("advance.correction_open", "en", advance)).toBe(
    "The receipt cannot be issued while a refund on the payment on account A/12 is under way. In Refund on that ticket, finish, stop or cancel the refund; if it offers none of these, follow what it says. Then try again.",
  );
  expect(codeMessage("advance.correction_open", "es", advance)).toBe(
    "El ticket no se puede emitir mientras siga en curso una devolución del pago a cuenta A/12. En Devolución de ese ticket, termina, para o anula la devolución; si no ofrece nada de esto, sigue lo que indica. Después vuelve a intentarlo.",
  );
  expect(codeMessage("advance.correction_open", "en")).toMatch(
    /while a refund on the payment on account is under way\. /,
  );
});

it("tells staff only Charge waits for the advance's open money back when Cash takes the payment", () => {
  const advance = { invoiceNumber: "A/12", cashTakes: true };
  expect(codeMessage("advance.correction_open", "en", advance)).toBe(
    "Charge is not available while a refund on the payment on account A/12 is under way. Take cash, or in Refund on that ticket finish, stop or cancel the refund; if it offers none of these, follow what it says. Then try again.",
  );
  expect(codeMessage("advance.correction_open", "es", advance)).toBe(
    "No se puede usar Cobrar mientras siga en curso una devolución del pago a cuenta A/12. Cobra en efectivo, o en Devolución de ese ticket termina, para o anula la devolución; si no ofrece nada de esto, sigue lo que indica. Después vuelve a intentarlo.",
  );
  expect(codeMessage("advance.correction_open", "en", { cashTakes: true })).toMatch(
    /while a refund on the payment on account is under way\. /,
  );
});

it("tells staff an open money back carries on when Give money back opens again", () => {
  expect(codeMessage("invoice_correction.already_open", "en")).toBe(
    "A refund on this receipt is already under way. Close this window and open Refund again to carry on.",
  );
  expect(codeMessage("invoice_correction.already_open", "es")).toBe(
    "Ya hay una devolución en curso en este ticket. Cierra esta ventana y vuelve a abrir Devolución para continuar.",
  );
});

it.each([
  ["en", "Orders", "week", "dashboard"],
  ["es", "Pedidos", "semana", "panel"],
])(
  "explains expired print payloads and their next step in %s",
  (locale, orders, week, dashboard) => {
    const sale = codeMessage("print_job.sale_payload_expired", locale);
    expect(sale).toContain(orders);
    expect(sale).toContain(dashboard);
    expect(sale).toContain(week);
  },
);

it("keeps a till on the handover screen while it follows the main server", () => {
  expect(codeMessage("handover.stepping_down", "en")).toBe(
    "This box is handing over or has handed over the venue, so it refused this action. Keep this screen open; the till follows the main box once that box is taking sales.",
  );
  expect(codeMessage("handover.stepping_down", "es")).toBe(
    "Este servidor está traspasando el local o ya lo ha traspasado, así que ha rechazado esta acción. Deja esta pantalla abierta; la caja seguirá al servidor principal cuando ese servidor acepte ventas.",
  );
});

it("tells the till why sales are paused during shutdown", () => {
  expect(codeMessage("box.shutdown_in_progress", "en")).toBe(
    "This box is paused for shutdown. Keep this screen open until selling resumes.",
  );
  expect(codeMessage("box.shutdown_in_progress", "es")).toBe(
    "Este servidor está en pausa para apagarse. Deja esta pantalla abierta hasta que se reanuden las ventas.",
  );
});

it.each([
  [
    "order.dining_fixed",
    "This department sells every order one way, so eat here or take away cannot be chosen for this order",
    "Este departamento vende todos sus pedidos de una sola forma, así que no se puede elegir para tomar aquí o para llevar en este pedido",
  ],
  [
    "order.dining_locked",
    "This order has already gone to the kitchen or been paid, so it can no longer switch between eat here and take away. The screen now shows the way it is sold",
    "Este pedido ya ha ido a cocina o ya tiene un cobro, así que ya no se puede cambiar entre para tomar aquí y para llevar. La pantalla muestra ahora cómo se vende",
  ],
  [
    "order.dining_differs",
    "One of these bills is to eat here and the other to take away, so dishes cannot move between them. Switch one bill to match the other first, if it has not gone to the kitchen",
    "Una de estas cuentas es para tomar aquí y la otra para llevar, así que los platos no pueden pasar de una a otra. Cambia primero una de ellas para que coincidan, si aún no ha ido a cocina",
  ],
])("words %s in English and Spanish (A1522)", (code, en, es) => {
  expect(codeMessage(code, "en")).toBe(en);
  expect(codeMessage(code, "es")).toBe(es);
});

it("asks for the takeaway VAT of each custom item when a switch to takeaway needs it (A1564)", () => {
  expect(codeMessage("order.custom_item_rate_required", "en")).toBe(
    "Choose the takeaway VAT for each custom item on this order, then switch again",
  );
  expect(codeMessage("order.custom_item_rate_required", "es")).toBe(
    "Elige el IVA para llevar de cada artículo libre de este pedido y vuelve a cambiarlo",
  );
});

it.each([
  [
    "eat_in",
    "This order is sold to eat here, and its department does not let the till switch it to take away",
    "Este pedido se vende para tomar aquí y su departamento no deja que la caja lo cambie a para llevar",
  ],
  [
    "takeaway",
    "This order is sold to take away, and its department does not let the till switch it to eat here",
    "Este pedido se vende para llevar y su departamento no deja que la caja lo cambie a para tomar aquí",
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
  ["set_menu.not_seated", "seated table", "mesa ocupada"],
  ["set_menu.bill_holds_set_menus", "Keep it as it is", "Déjala como está"],
  ["set_menu.moves_with_set_menu", "Hake", "Hake"],
  ["set_menu.dish_sold_by_measure", "by weight", "al peso"],
  ["set_menu.worked_out_by_bill", "Cancel or move its dishes", "Cancela o mueve sus platos"],
] as const)("words %s in English and Spanish", (code, english, spanish) => {
  const params = { setMenuName: "Daily", dishNames: ["Hake", "Soup"], dishName: "Hake" };
  expect(codeMessage(code, "en-GB", params)).toContain(english);
  expect(codeMessage(code, "es-ES", params)).toContain(spanish);
});

it("words set_menu.move_adjusted with every dish named, in English and Spanish", () => {
  const params = { dishNames: ["Sirloin", "Soup"] };
  expect(codeMessage("set_menu.move_adjusted", "en-GB", params)).toBe(
    "Because of a discount, Sirloin and Soup can only move with the set menu. Move the set menu as well, or leave Sirloin and Soup on this bill.",
  );
  expect(codeMessage("set_menu.move_adjusted", "es-ES", params)).toBe(
    "Por un descuento, hay que mover Sirloin y Soup junto con el menú. Mueve también el menú o deja Sirloin y Soup en esta cuenta.",
  );
});

it("words Print the bill's not-served refusal as a choice for the whole list, in both languages", () => {
  expect(codeMessage("meal_end.unserved_dishes", "en")).toBe(
    "Mark dishes the guests have had as served. If a dish never arrives, refund its price from the receipt after payment.",
  );
  expect(codeMessage("meal_end.unserved_dishes", "es")).toBe(
    "Marca como servidos los platos que los clientes ya hayan tomado. Si un plato no llega, devuelve su importe desde el ticket después del cobro.",
  );
});

it("words Print the bill's other refusals, in both languages", () => {
  expect(codeMessage("meal_end.already_issued", "en")).toBe(
    "This bill already has its receipt. Take payment, or print a receipt copy.",
  );
  expect(codeMessage("meal_end.already_issued", "es")).toBe(
    "Esta cuenta ya tiene su ticket. Cóbrala o imprime una copia del ticket.",
  );
  expect(codeMessage("meal_end.no_printer", "en")).toBe(
    "This device has no receipt printer. Choose one in Equipment, then print the bill.",
  );
  expect(codeMessage("meal_end.no_printer", "es")).toBe(
    "Este dispositivo no tiene impresora de tickets. Elige una en Equipo y luego imprime la cuenta.",
  );
  expect(codeMessage("meal_end.delivery_unavailable", "en")).toBe(
    "This full invoice cannot go where it was chosen to go. Choose another printer or email, then print the bill.",
  );
  expect(codeMessage("meal_end.delivery_unavailable", "es")).toBe(
    "Esta factura completa no puede ir adonde se eligió. Elige otra impresora u otro correo y luego imprime la cuenta.",
  );
});

it("words the table refusals Print the bill shows in their own words, in both languages", () => {
  const pins: [string, string, string][] = [
    [
      "draft.out_of_date",
      "This order has changed since you opened it. Reload it and make your change again",
      "Este pedido ha cambiado desde que lo abriste. Vuelve a cargarlo y repite el cambio",
    ],
    [
      "invoice.recipient_invalid",
      "Check the customer's invoice details and try again",
      "Revisa los datos de facturación del cliente e inténtalo de nuevo",
    ],
    [
      "fiscal.taxpayer_domicile_missing",
      "The business's registered address is missing. Add it in the dashboard, under Venue settings › Business, before issuing or correcting a full invoice",
      "Falta el domicilio fiscal del negocio. Añádelo en el panel, en Ajustes del local › Negocio, antes de emitir o rectificar una factura completa",
    ],
    [
      "session.required",
      "Your shift session has ended — please log in again",
      "Tu sesión ha terminado. Vuelve a iniciar sesión",
    ],
    [
      "till.origin_refused",
      "This page cannot change the till. Open the till from the venue's address and try again.",
      "Esta página no puede hacer cambios en la caja. Abre la caja desde la dirección del local e inténtalo de nuevo.",
    ],
    [
      "submission.id_reused",
      "This request could not be matched to what was sent before. Reload and try again",
      "Esta petición no coincide con la que se envió antes. Vuelve a cargar e inténtalo de nuevo",
    ],
    [
      "clock.unusable",
      "Can't be recorded: the box's clock is wrong. It can be set in the dashboard, under Box status.",
      "No se puede registrar: la hora del servidor es incorrecta. Se puede poner en hora en el panel, en Estado del servidor.",
    ],
  ];
  for (const [code, en, es] of pins) {
    expect(codeMessage(code, "en")).toBe(en);
    expect(codeMessage(code, "es")).toBe(es);
  }
});

it("says a bill set for a full invoice gives no part payment a receipt of its own, and what to do", () => {
  expect(codeMessage("advance.full_invoice_unsupported", "en")).toBe(
    "This bill is set for a full invoice, so this payment cannot have a receipt of its own. Take it without one: it is listed on the bill's full invoice.",
  );
  expect(codeMessage("advance.full_invoice_unsupported", "es")).toBe(
    "Esta cuenta está para factura completa, así que este pago no puede tener un ticket propio. Cóbralo sin él: figura en la factura completa de la cuenta.",
  );
});

it.each([
  [
    "free_item",
    "This dish was given free, so it is refunded only together with the last paid dish on the bill. Untick Refund to cancel it on its own, or choose Cancel… on the last paid dish: its window brings this dish back with it.",
    "Este plato fue por invitación, así que solo devuelve dinero junto con el último plato pagado de la cuenta. Desmarca Devolución para cancelarlo solo, o elige Cancelar… en el último plato pagado: su ventana lo devuelve con él.",
  ],
  [
    "served",
    "A dish given free with this one has been served, so it cannot come back with it. Untick Refund to cancel this dish, then refund it from the receipt.",
    "Un plato por invitación que iba con este ya se ha servido, así que no puede volver con él. Desmarca Devolución para cancelar este plato y después devuélvelo desde el ticket.",
  ],
  [
    "not_listed",
    "A dish given free comes back with this one. The window now lists it: check the amount and choose again.",
    "Un plato por invitación vuelve con este. La ventana ya lo muestra: revisa el importe y vuelve a elegir.",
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
    "A dish given free on this bill can no longer come back with the paid dishes ticked here: the bill changed since this window opened. The window now shows it as it is: check the dishes and choose again.",
    "Un plato por invitación de esta cuenta ya no puede volver con los platos pagados marcados aquí: la cuenta ha cambiado desde que se abrió esta ventana. La ventana ya la muestra como está: revisa los platos y vuelve a elegir.",
  ],
  [
    "not_listed",
    "A dish given free on this bill now comes back with the paid dishes ticked here: the bill changed since this window opened. The window now shows it as it is: check the amount and choose again.",
    "Un plato por invitación de esta cuenta ahora vuelve con los platos pagados marcados aquí: la cuenta ha cambiado desde que se abrió esta ventana. La ventana ya la muestra como está: revisa el importe y vuelve a elegir.",
  ],
  [
    "served",
    "A dish given free on this bill has been served, so the paid dishes cannot all be refunded here. Untick Refund on one of them, then refund it from the receipt.",
    "Un plato por invitación de esta cuenta ya se ha servido, así que aquí no pueden devolver dinero todos los platos pagados. Desmarca Devolución en uno de ellos y después devuélvelo desde el ticket.",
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
    `Part of this bill was paid with its own receipt (${formatMoney("15.00", "en")}), so it cannot come to less than that. Choose fewer items, or pay by amount.`,
  );
  expect(codeMessage("bill.below_advances", "es", { advances: "15.00" })).toContain(
    `(${formatMoney("15.00", "es")})`,
  );
  expect(codeMessage("bill.below_advances", "en")).toBe(
    "Part of this bill was paid with its own receipt, so it cannot come to less than that. Choose fewer items, or pay by amount.",
  );
});

it("words bill.below_advances met seating a Counter order with what to give back, and without it", () => {
  const seating = { reason: "seating", advances: "20.00", excess: "6.00" };
  expect(codeMessage("bill.below_advances", "en", seating)).toBe(
    `${formatMoney("20.00", "en")} of this order was paid with its own receipt, and at the table its set menus would bring it below that. First refund ${formatMoney("6.00", "en")} from that receipt, or keep the order at the Counter.`,
  );
  expect(codeMessage("bill.below_advances", "es", seating)).toBe(
    `${formatMoney("20.00", "es")} de este pedido se pagaron con su propio ticket, y en la mesa sus menús lo dejarían por debajo. Devuelve antes ${formatMoney("6.00", "es")} de ese ticket con Devolución, o deja el pedido en el mostrador.`,
  );
  for (const params of [
    { reason: "seating" },
    { reason: "seating", advances: "20.00" },
    { reason: "seating", excess: "6.00" },
    { reason: "seating", advances: 20, excess: 6 },
  ]) {
    expect(codeMessage("bill.below_advances", "en", params)).toBe(
      "Part of this order was paid with its own receipt, and at the table its set menus would bring it below that. First refund money from that receipt, or keep the order at the Counter.",
    );
    expect(codeMessage("bill.below_advances", "es", params)).toBe(
      "Parte de este pedido se pagó con su propio ticket, y en la mesa sus menús lo dejarían por debajo. Devuelve antes dinero de ese ticket con Devolución, o deja el pedido en el mostrador.",
    );
  }
});

it("words Give money back's refusals in both languages, saying nothing went back or what to do", () => {
  expect(codeMessage("give_back.changed", "en")).toBe(
    "What can be refunded on this receipt changed since it was checked. Nothing has been refunded. Check the new amounts and press Refund again.",
  );
  expect(codeMessage("give_back.changed", "es")).toBe(
    "Lo que se puede devolver de este ticket cambió desde que se comprobó. No se ha devuelto nada. Revisa los nuevos importes y vuelve a pulsar Devolver.",
  );
  expect(codeMessage("give_back.refund_failed", "en")).toBe(
    "The card company did not make the refund, so that money was not refunded. Open Refund again to try again or to choose another way.",
  );
  expect(codeMessage("give_back.refund_failed", "es")).toBe(
    "La compañía de la tarjeta no hizo la devolución, así que ese dinero no se ha devuelto. Vuelve a abrir Devolución para intentarlo de nuevo o elegir otra forma.",
  );
  for (const locale of ["en", "es"]) {
    expect(codeMessage("give_back.failed", locale)).not.toBe(codeMessage("unknown", locale));
    expect(codeMessage("give_back.failed", locale)).not.toContain("give_back.failed");
  }
});

it("asks whether to keep, edit or remove an amount off a dish whose price a save changed, in both languages", () => {
  expect(codeMessage("adjustment.amount_on_changed_dish", "en")).toBe(
    "A dish with an amount off now costs something else. Choose whether to keep, edit or remove the amount off, then save again",
  );
  expect(codeMessage("adjustment.amount_on_changed_dish", "es")).toBe(
    "Ha cambiado el precio de un plato con un importe descontado. Elige si mantienes, cambias o quitas el descuento y vuelve a guardar",
  );
});

const REGIME_REFUSALS = [
  [
    "unsupported",
    "Receipts cannot be made full invoices at this venue. Give the customer the receipt as it is.",
    "En este local los tickets no se pueden convertir en factura completa. Entrega al cliente el ticket tal como está.",
  ],
  [
    "missing",
    "This receipt has no filing record, so it cannot become a full invoice. Give the customer the receipt as it is.",
    "Este ticket no tiene registro presentado, así que no se puede convertir en factura completa. Entrega al cliente el ticket tal como está.",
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
    "This receipt's filed figures cannot be checked, so it cannot become a full invoice. Give the customer the receipt as it is.",
    "No se pueden comprobar las cifras presentadas de este ticket, así que no se puede convertir en factura completa. Entrega al cliente el ticket tal como está.",
  ],
] as const;

const NOT_YET = {
  en: "Receipts like this cannot be made a full invoice yet.",
  es: "Los tickets así aún no se pueden convertir en factura completa.",
};

it.each([
  ...REGIME_REFUSALS,
  [
    "already_reissued",
    "This receipt is already a full invoice. Find the full invoice in Find a bill to print or send it again.",
    "Este ticket ya es una factura completa. Búscala en Buscar cuenta para imprimirla o enviarla de nuevo.",
  ],
  [
    "is_credit",
    "This is the credit made when its receipt became a full invoice, so it cannot become one itself.",
    "Es el abono hecho al convertir su ticket en factura completa, así que no puede convertirse en una.",
  ],
  [
    "nothing_left",
    "Everything on this receipt has been refunded, so there is nothing to invoice.",
    "Todo lo de este ticket se ha devuelto, así que no hay nada que facturar.",
  ],
  [
    "correction_open",
    "A refund on this receipt is under way. Finish it in Refund, then try again.",
    "Hay una devolución en curso en este ticket. Termínala en Devolución y después inténtalo de nuevo.",
  ],
  [
    "refund_pending",
    "A card refund on this receipt is still waiting for the card company. Try again once it has finished.",
    "Una devolución con tarjeta de este ticket aún espera a la compañía de la tarjeta. Inténtalo de nuevo cuando termine.",
  ],
  [
    "advance_taken_off",
    "This payment on account was already taken off the table's receipt, so it cannot become a full invoice. Give the customer the receipt as it is.",
    "Este pago a cuenta ya se descontó en el ticket de la mesa, así que no se puede convertir en factura completa. Entrega al cliente el ticket tal como está.",
  ],
  [
    "takes_off_advance",
    `This receipt takes off a payment on account. ${NOT_YET.en} Give the customer the receipt as it is.`,
    `Este ticket descuenta un pago a cuenta. ${NOT_YET.es} Entrega al cliente el ticket tal como está.`,
  ],
  [
    "unpaid",
    `This receipt is not fully paid, or its payment was deferred. ${NOT_YET.en} Give the customer the receipt as it is.`,
    `Este ticket no está pagado del todo, o su pago se aplazó. ${NOT_YET.es} Entrega al cliente el ticket tal como está.`,
  ],
] as const)("words sale.reissue_not_admitted for %s in English and Spanish", (reason, en, es) => {
  const params = { saleId: "s1", reason };
  expect(codeMessage("sale.reissue_not_admitted", "en", params)).toBe(en);
  expect(codeMessage("sale.reissue_not_admitted", "es", params)).toBe(es);
});

it("words already_reissued the same when the refusal names the full invoice", () => {
  const params = { saleId: "s1", reason: "already_reissued", invoiceSaleId: "i1" };
  expect(codeMessage("sale.reissue_not_admitted", "en", params)).toBe(
    "This receipt is already a full invoice. Find the full invoice in Find a bill to print or send it again.",
  );
  expect(codeMessage("sale.reissue_not_admitted", "es", params)).toBe(
    "Este ticket ya es una factura completa. Búscala en Buscar cuenta para imprimirla o enviarla de nuevo.",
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
    "takes_off_advance",
    "unpaid",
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
    "This invoice was corrected while you were working. Open the bill again to see what is left, then try again.",
  );
  expect(codeMessage("sale.correction_not_whole", "es")).toBe(
    "Esta factura se ha rectificado mientras trabajabas. Vuelve a abrir la cuenta para ver lo que queda e inténtalo de nuevo.",
  );
  expect(codeMessage("sale.correction_history_unusable", "en")).toBe(
    "The earlier corrections to this receipt or invoice cannot be read, so it cannot be refunded, cancelled or reopened.",
  );
  expect(codeMessage("sale.correction_history_unusable", "es")).toBe(
    "No se pueden leer las rectificaciones anteriores de este ticket o factura, así que no se puede devolver, anular ni reabrir.",
  );
});
