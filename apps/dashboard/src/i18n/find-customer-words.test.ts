import { expect, it } from "vitest";
import { t } from "./t.js";

it.each([
  ["en-GB", "Find a customer", "Name, phone, email, order or invoice", "Coming up", "Past"],
  [
    "es-ES",
    "Buscar un cliente",
    "Nombre, tel., correo, pedido o factura",
    "Próximas",
    "Anteriores",
  ],
  ["ca-ES", "Cerca un client", "Nom, tel., correu, comanda o factura", "Properes", "Anteriors"],
  [
    "ca-ES-valencia",
    "Busca un client",
    "Nom, tel., correu, comanda o factura",
    "Pròximes",
    "Anteriors",
  ],
  ["gl-ES", "Busca un cliente", "Nome, tel., correo, pedido ou factura", "Próximas", "Anteriores"],
])("words Find a customer in %s", (locale, title, hint, coming, past) => {
  expect(t("find.title", locale)).toBe(title);
  expect(t("find.hint", locale)).toBe(hint);
  expect(t("find.coming_up", locale)).toBe(coming);
  expect(t("find.past", locale)).toBe(past);
});

it.each([
  ["en-GB", "Nothing matches your search."],
  ["es-ES", "Nada coincide con tu búsqueda."],
  ["ca-ES", "Res no coincideix amb la teva cerca."],
  ["ca-ES-valencia", "Res no coincidix amb la teua busca."],
  ["gl-ES", "Nada coincide coa túa busca."],
])("says in %s that nobody was found", (locale, nothing) => {
  expect(t("find.nothing", locale)).toBe(nothing);
});
