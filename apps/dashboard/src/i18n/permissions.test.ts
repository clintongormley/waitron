import { currentLocale, setLocale, t } from "./t.js";
import { expect, it, onTestFinished } from "vitest";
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
  expect(es["permission.sale.rectify.help"]).toContain("Devolución en el recibo de una caja");
  expect(es["permission.sale.rectify.help"]).not.toContain("Devolver dinero");
});

it.each([
  [
    "en-GB",
    "Give cash refunds",
    "Cash refunds of a card payment or of a payment taken on an earlier day, and refunds keyed on the separate card terminal.",
  ],
  [
    "es-ES",
    "Dar devoluciones en efectivo",
    "Efectivo por un pago con tarjeta, devoluciones en efectivo de un pago cobrado otro día y devoluciones hechas en un datáfono aparte.",
  ],
  [
    "ca-ES",
    "Fes devolucions en efectiu",
    "Efectiu per un pagament amb targeta, devolucions en efectiu d’un pagament cobrat un altre dia i devolucions fetes en un terminal de targetes independent.",
  ],
])("names in %s the cash refund permission for what it guards", (locale, label, help) => {
  expect(catalogues[locale]!["permission.sale.refund"]).toBe(label);
  expect(catalogues[locale]!["permission.sale.refund.help"]).toContain(help);
});

it("describes in Valencian the cash refund permission for what it guards", () => {
  expect(catalogues["ca-ES-valencia"]!["permission.sale.refund.help"]).toContain(
    "Efectiu per un pagament amb targeta, devolucions en efectiu d’un pagament cobrat un altre dia i devolucions fetes en un terminal de targetes independent.",
  );
});

// The server asks Take payments for the till's Reopen bill.
it.each([
  ["en-GB", "reopen a printed or paid bill"],
  ["es-ES", "reabre una cuenta impresa o pagada"],
  ["ca-ES", "reobre un compte imprès o pagat"],
  ["ca-ES-valencia", "reobri un compte imprés o pagat"],
])("says in %s that Take payments also reopens a printed or paid bill", (locale, words) => {
  expect(catalogues[locale]!["permission.payment.take.help"]).toContain(words);
});

it.each([
  ["en-GB", "refund them to the card"],
  ["es-ES", "devuelve los pagos a la tarjeta"],
  ["ca-ES", "retorna’ls a la targeta"],
  ["ca-ES-valencia", "retorna’ls a la targeta"],
])("says in %s that Take payments refunds a payment to its card", (locale, words) => {
  expect(catalogues[locale]!["permission.payment.take.help"]).toContain(words);
});

// evaluateCancel asks Approve discounts, not Give cash refunds, to remove a started or served dish's charge.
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
  "says in %s that Approve discounts, not Give cash refunds, removes a started dish's charge",
  (locale, approve, refund) => {
    const catalogue = catalogues[locale]!;
    expect(catalogue["permission.adjustment.approve.help"]).toContain(approve);
    expect(catalogue["permission.sale.refund.help"]).not.toContain(refund);
  },
);

it("distinguishes system access from managing boxes and explains the other powers", () => {
  const { label, help } = PERMISSION_TEXT["system.manage"];
  expect(en[label]).toBe("Manage backups, updates and certificates");
  expect(en[help!]).toContain("export the configuration");
  expect(en[help!]).toContain("working days");
  expect(en[help!]).toContain("Wi-Fi");
  const previous = currentLocale();
  onTestFinished(() => setLocale(previous));
  for (const locale of Object.keys(catalogues)) {
    setLocale(locale);
    expect(t(help!), locale).toContain(t("permission.venue.configure"));
    expect(t("permission.fiscal.view.help"), locale).toContain(t("permission.venue.configure"));
    expect(t("permission.node.manage.help"), locale).toContain(t(label));
  }
});
