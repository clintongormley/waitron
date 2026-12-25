import { expect, it } from "vitest";
import { t } from "./t.js";

it.each([
  [
    "en-GB",
    "Find a customer",
    "Name, phone, email, order or invoice",
    "Coming up",
    "Past",
    "Nothing matches your search.",
  ],
  [
    "es-ES",
    "Buscar un cliente",
    "Nombre, tel., correo, pedido o factura",
    "Próximas",
    "Anteriores",
    "Nada coincide con tu búsqueda.",
  ],
  [
    "ca-ES",
    "Cerca un client",
    "Nom, tel., correu, comanda o factura",
    "Properes",
    "Anteriors",
    "Res no coincideix amb la teva cerca.",
  ],
  [
    "ca-ES-valencia",
    "Busca un client",
    "Nom, tel., correu, comanda o factura",
    "Pròximes",
    "Anteriors",
    "Res no coincidix amb la teua busca.",
  ],
  [
    "gl-ES",
    "Busca un cliente",
    "Nome, tel., correo, pedido ou factura",
    "Próximas",
    "Anteriores",
    "Nada coincide coa túa busca.",
  ],
])("words Find a customer in %s", (locale, title, hint, coming, past, nothing) => {
  expect(t("find.title", locale)).toBe(title);
  expect(t("find.hint", locale)).toBe(hint);
  expect(t("find.coming_up", locale)).toBe(coming);
  expect(t("find.past", locale)).toBe(past);
  expect(t("find.nothing", locale)).toBe(nothing);
});
