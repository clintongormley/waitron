import { expect, it } from "vitest";
import { PERMISSION_TEXT } from "./permissions.js";
import { catalogues, en, es } from "./strings.js";

it.each(["sales", "reports", "people", "venue"])(
  "explains every %s permission in both interface languages",
  (area) => {
    const permissions = Object.entries(PERMISSION_TEXT).filter(([, text]) => text.area === area);
    expect(permissions.length).toBeGreaterThan(0);
    for (const [permission, text] of permissions) {
      expect(text.help, permission).toBeTruthy();
      expect(en[text.help!], permission).toBeTruthy();
      expect(es[text.help!], permission).toBeTruthy();
    }
  },
);

it("names the permission to correct an issued document", () => {
  expect(PERMISSION_TEXT["sale.rectify"].label).toBe("permission.sale.rectify");
  expect(en["permission.sale.rectify"]).toBe("Issue corrective receipts and invoices");
  expect(en["permission.sale.rectify.help"]).toContain("a corrective receipt or invoice");
});

it("names the till's Refund action as the till does in Spanish", () => {
  for (const key of ["permission.sale.refund.help", "permission.sale.rectify.help"] as const) {
    expect(es[key], key).toContain("Devolución en el recibo de una caja");
    expect(es[key], key).not.toContain("Devolver dinero");
  }
});

// The server asks Take payments for the till's Reopen bill.
it.each([
  ["en-GB", "reopen a printed bill"],
  ["es-ES", "reabre una cuenta impresa"],
  ["ca-ES", "reobre un compte imprès"],
  ["ca-ES-valencia", "reobri un compte imprés"],
])("says in %s that Take payments also reopens a printed bill", (locale, words) => {
  expect(catalogues[locale]!["permission.payment.take.help"]).toContain(words);
});

// evaluateCancel asks Approve discounts, not Refund payments, to remove a started or served dish's charge.
it.each([
  [
    "en-GB",
    "remove the charge of a dish the kitchen has started or served",
    "already sent or served",
  ],
  [
    "es-ES",
    "quita el cargo de un plato que la cocina ya ha empezado o servido",
    "ya enviados o servidos",
  ],
  [
    "ca-ES",
    "treu el càrrec d’un plat que la cuina ja ha començat o servit",
    "ja s’han enviat o servit",
  ],
  [
    "ca-ES-valencia",
    "trau el càrrec d’un plat que la cuina ja ha començat o servit",
    "ja s’han enviat o servit",
  ],
])(
  "says in %s that Approve discounts, not Refund payments, removes a started dish's charge",
  (locale, approve, refund) => {
    const catalogue = catalogues[locale]!;
    expect(catalogue["permission.adjustment.approve.help"]).toContain(approve);
    expect(catalogue["permission.sale.refund.help"]).not.toContain(refund);
  },
);
