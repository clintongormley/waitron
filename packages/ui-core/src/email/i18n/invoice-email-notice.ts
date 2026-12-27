import { mailWords } from "./mail-words.js";

/** The invoice notice the help guide describes (`guide/<language>/data-protection.md#invoice-notice`). */
export interface InvoiceEmailNoticeWords {
  readonly purpose: string;
  /** `purpose` for a sale with a filed tax record, which the box sends to the tax authority. */
  readonly purposeWithRecord: string;
  readonly addressSearch: string;
  readonly contact: string;
}

export const INVOICE_EMAIL_NOTICE_WORDS: Record<
  "en" | "es" | "gl-ES" | "ca-ES",
  InvoiceEmailNoticeWords
> & {
  "ca-ES-valencia": Partial<InvoiceEmailNoticeWords>;
} = {
  en: {
    purpose:
      "Data protection. {venue} uses your name, tax number and address to issue this invoice and meet its tax duties.",
    purposeWithRecord:
      "Data protection. {venue} uses your name, tax number and address to issue this invoice and meet its tax duties, including sending the Tax Agency a record of it with your name and tax number.",
    addressSearch:
      "If address suggestions were on, Waitron Cloud may have sent the street address staff typed, and any suggestion they chose, to Google Maps.",
    contact: "Your rights and more information: {contacts}",
  },
  es: {
    purpose:
      "Protección de datos. {venue} trata su nombre, NIF y dirección para emitir esta factura y cumplir sus obligaciones fiscales.",
    purposeWithRecord:
      "Protección de datos. {venue} trata su nombre, NIF y dirección para emitir esta factura y cumplir sus obligaciones fiscales, incluida la remisión a la Agencia Tributaria de un registro de la factura con su nombre y su NIF.",
    addressSearch:
      "Si las sugerencias de dirección estaban activadas, Waitron Cloud pudo enviar a Google Maps la dirección que escribió el personal y la sugerencia que eligió, si eligió alguna.",
    contact: "Derechos y más información: {contacts}",
  },
  "gl-ES": {
    purpose:
      "Protección de datos. {venue} usa o teu nome, número fiscal e domicilio para emitir esta factura e cumprir as súas obrigas fiscais.",
    purposeWithRecord:
      "Protección de datos. {venue} usa o teu nome, número fiscal e domicilio para emitir esta factura e cumprir as súas obrigas fiscais, entre elas enviar á Axencia Tributaria un rexistro da factura co teu nome e número fiscal.",
    addressSearch:
      "Se estaban activadas as suxestións de enderezos, é posible que Waitron Cloud enviase a Google Maps o enderezo que escribiu o persoal e a suxestión que escollese, de ser o caso.",
    contact: "Dereitos e máis información en {contacts}",
  },
  "ca-ES": {
    purpose:
      "Protecció de dades. {venue} tracta el vostre nom, el vostre NIF i la vostra adreça per emetre aquesta factura i complir les obligacions fiscals.",
    purposeWithRecord:
      "Protecció de dades. {venue} tracta el vostre nom, el vostre NIF i la vostra adreça per emetre aquesta factura i complir les obligacions fiscals, inclòs l’enviament a l’Agència Tributària d’un registre de la factura amb el vostre nom i NIF.",
    addressSearch:
      "Si els suggeriments d’adreces estaven activats, és possible que Waitron Cloud enviés a Google Maps l’adreça que va escriure el personal i el suggeriment que va triar, si en va triar cap.",
    contact: "Drets i més informació: {contacts}",
  },
  "ca-ES-valencia": {
    purpose:
      "Protecció de dades. {venue} tracta el vostre nom, el vostre NIF i la vostra adreça per emetre esta factura i complir les obligacions fiscals.",
    purposeWithRecord:
      "Protecció de dades. {venue} tracta el vostre nom, el vostre NIF i la vostra adreça per emetre esta factura i complir les obligacions fiscals, inclòs l’enviament a l’Agència Tributària d’un registre de la factura amb el vostre nom i NIF.",
    addressSearch:
      "Si els suggeriments d’adreces estaven activats, és possible que Waitron Cloud enviara a Google Maps l’adreça que va escriure el personal i el suggeriment que va triar, si en va triar cap.",
  },
};

export interface InvoiceEmailPrivacy {
  privacyNoticeUrl: string | null;
  privacyEmail: string | null;
  /** The sale has a filed tax record, which the box sends to the tax authority. */
  taxRecord: boolean;
}

export function invoicePrivacyNotice(locale: string, venue: string, privacy: InvoiceEmailPrivacy) {
  const contacts = [privacy.privacyEmail, privacy.privacyNoticeUrl].filter(
    (contact): contact is string => contact !== null,
  );
  if (contacts.length === 0) return undefined;
  const language =
    locale === "gl-ES" || locale === "ca-ES" || locale === "ca-ES-valencia"
      ? locale
      : locale.split("-")[0] === "en"
        ? "en"
        : "es";
  const words = mailWords(INVOICE_EMAIL_NOTICE_WORDS, language);
  const [before, after] = words.contact.split("{contacts}");
  return {
    noticeLanguage: language,
    notice: [
      (privacy.taxRecord ? words.purposeWithRecord : words.purpose).replace("{venue}", () => venue),
      "\n",
      words.addressSearch,
      "\n",
      before!,
      ...contacts.flatMap((label, index) => [
        ...(index ? [", "] : []),
        {
          label,
          url:
            label === privacy.privacyEmail
              ? "mailto:" + encodeURIComponent(label).replace("%40", "@")
              : label,
        },
      ]),
      after!,
    ],
  };
}
