import { expect, it } from "vitest";
import { WAITRON_DEFAULTS } from "../../theme/waitron.js";
import { invoiceEmail, invoicePrivacyNotice } from "../../email.js";

it.each([
  ["ca-ES", "1.50", "1,50 €"],
  ["ca-ES-valencia", "11.20", "11,20 €"],
  ["ca-ES", "19.69", "19,69 €"],
  ["ca-ES", "1500.00", "1.500,00 €"],
  ["ca-ES", "1000000.00", "1.000.000,00 €"],
])("shows the amount on its own line for %s and %s", (locale, total, amount) => {
  const message = invoiceEmail(WAITRON_DEFAULTS, {
    sender: "La Buena",
    locale,
    total,
    invoiceType: "F1",
    invoiceNumber: "FF/1",
  });
  expect(message.text).toBe("La Buena\nFactura FF/1\nTotal\n" + amount);
});

it.each([
  ["en-GB", "Invoice FF/1 · TEST DOCUMENT", "DUPLICATE"],
  ["es-ES", "Factura FF/1 · DOCUMENTO DE PRUEBA", "DUPLICADO"],
  ["ca-ES", "Factura FF/1 · PROVA", "DUPLICAT"],
  ["ca-ES-valencia", "Factura FF/1 · PROVA", "DUPLICAT"],
  ["gl-ES", "Factura FF/1 · PROBA", "DUPLICADO"],
])("says a %s practice invoice is practice, before the copy mark", (locale, marked, copy) => {
  for (const [duplicate, caption] of [
    [false, marked],
    [true, `${marked} · ${copy}`],
  ] as const) {
    const message = invoiceEmail(WAITRON_DEFAULTS, {
      sender: "La Buena",
      locale,
      total: "19.69",
      invoiceNumber: "FF/1",
      invoiceType: "F1",
      practice: true,
      duplicate,
    });
    expect(message.subject).toBe(caption);
    expect(message.text?.split("\n")[1]).toBe(caption);
    expect(message.html).toContain(`>${caption.slice(caption.indexOf(" · ") + 3)}</span></h3>`);
  }
});

function galicianNotice(venue: string, record: boolean, contacts: string) {
  const filing = record
    ? ", entre elas enviar á Axencia Tributaria un rexistro da factura co teu nome e número fiscal"
    : "";
  return [
    `Protección de datos. ${venue} usa o teu nome, número fiscal e domicilio para emitir esta factura e cumprir as súas obrigas fiscais${filing}.`,
    "Se estaban activadas as suxestións de enderezos, é posible que Waitron Cloud enviase a Google Maps o enderezo que escribiu o persoal e a suxestión que escollese, de ser o caso.",
    "Dereitos e máis información en " + contacts,
  ].join("\n");
}

it.each([true, false])("uses Galician throughout the notice with tax record %s", (taxRecord) => {
  const venue = "Charcutería La Buena SL";
  const email = "privacy@example.com";
  const page = "https://example.com/privacy";
  const message = invoiceEmail(WAITRON_DEFAULTS, {
    sender: venue,
    locale: "gl-ES",
    invoiceNumber: "FF/1",
    invoiceType: "F1",
    total: "19.69",
    notice: invoicePrivacyNotice("gl-ES", venue, {
      privacyEmail: email,
      privacyNoticeUrl: page,
      taxRecord,
    }),
  });
  expect(message.html).toContain('<div lang="gl-ES"');
  expect(message.text).toContain(galicianNotice(venue, taxRecord, email + ", " + page));
});

it("puts the card refund before a corrective receipt and keeps the order link", () => {
  const message = invoiceEmail(WAITRON_DEFAULTS, {
    sender: "Bar",
    locale: "en-GB",
    invoiceNumber: "R/7",
    invoiceType: "R5",
    total: "-2.00",
    cancellation: { number: 42, amount: "2.00" },
    orderUrl: "https://box.test/order",
  });
  for (const body of [message.text, message.html])
    expect(body).toMatch(
      /order 42 was cancelled.*€2\.00 refunded.*R\/7.*https:\/\/box.test\/order/s,
    );
});

it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia"])(
  "omits a %s notice without a contact",
  (locale) => {
    const privacy = { privacyNoticeUrl: null, privacyEmail: null, taxRecord: false };
    expect(invoicePrivacyNotice(locale, "Bar", privacy)).toBeUndefined();
    const contact = invoicePrivacyNotice(locale, "Bar", {
      ...privacy,
      privacyEmail: "a@example.com",
    });
    expect(contact?.noticeLanguage).toBe(locale.startsWith("ca") ? locale : locale.slice(0, 2));
    expect(contact?.notice).toContainEqual({ label: "a@example.com", url: "mailto:a@example.com" });
  },
);
