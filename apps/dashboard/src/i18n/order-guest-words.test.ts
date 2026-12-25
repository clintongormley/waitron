import { expect, it } from "vitest";
import { t } from "./t.js";

it.each([
  ["en-GB", "Online order {number}", "Collection", "Booking", "Party size", "Email"],
  ["es-ES", "Pedido en línea {number}", "Recogida", "Reserva", "Comensales", "Correo"],
  ["ca-ES", "Comanda en línia {number}", "Recollida", "Reserva", "Comensals", "Correu"],
  ["ca-ES-valencia", "Comanda en línia {number}", "Recollida", "Reserva", "Comensals", "Correu"],
  ["gl-ES", "Pedido en liña {number}", "Recollida", "Reserva", "Número de comensais", "Correo"],
])("words an order's guest in %s", (locale, order, collection, booking, size, email) => {
  expect(t("orders.detail.online_order", locale)).toBe(order);
  expect(t("collection.title", locale)).toBe(collection);
  expect(t("orders.detail.booking", locale)).toBe(booking);
  expect(t("orders.detail.party_size", locale)).toBe(size);
  expect(t("orders.detail.guest_email", locale)).toBe(email);
});

it.each([
  ["en-GB", "Cancelled", "No-show"],
  ["es-ES", "Cancelada", "No presentada"],
  ["ca-ES", "Cancel·lada", "No s’ha presentat"],
  ["ca-ES-valencia", "Cancel·lada", "No s’ha presentat"],
  ["gl-ES", "Cancelada", "Non se presentou"],
])("says in %s what became of a booking as the Bookings page does", (locale, gone, absent) => {
  expect(t("orders.detail.booking_cancelled", locale)).toBe(gone);
  expect(t("orders.detail.booking_no_show", locale)).toBe(absent);
});
