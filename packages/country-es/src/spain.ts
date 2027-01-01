import { SPAIN_WORK_RULES } from "./work-rules.js";
import type {
  AdministrativeArea,
  CountryPack,
  FiscalJurisdiction,
  ValidationResult,
} from "@waitron/country";

import {
  validateSpanishNif as contractValidateSpanishNif,
  type SpanishNifKind,
} from "@waitron/contract/spanish-nif";

import { SPAIN_CONTENT_LANGUAGE_NAMES } from "./content-language-names.js";
import { SPAIN_HOLIDAY_CALENDAR } from "./holidays.js";
import { SPAIN_RECEIPT_LABELS, SPAIN_RECEIPT_SAMPLE_ITEMS } from "./receipt-labels.js";
import { SPAIN_GUEST_BILL_LABELS } from "./guest-bill-labels.js";

export type { SpanishNifKind };

export const validateSpanishNif: (value: string) => ValidationResult<SpanishNifKind> =
  contractValidateSpanishNif;

export type SpanishPhoneKind = "mobile" | "geographic";

export function validateSpanishPostalCode(value: string): ValidationResult<"postal-code"> {
  const normalized = value.trim();
  if (normalized === "") return { valid: false, reason: "empty" };
  return /^(?:0[1-9]|[1-4]\d|5[0-2])\d{3}$/.test(normalized)
    ? { valid: true, normalized, kind: "postal-code" }
    : { valid: false, reason: "format" };
}

export function validateSpanishPhone(value: string): ValidationResult<SpanishPhoneKind> {
  const compacted = value.trim().replace(/[\s().-]/g, "");
  if (compacted === "") return { valid: false, reason: "empty" };
  const domestic = compacted.startsWith("+34")
    ? compacted.slice(3)
    : compacted.startsWith("0034")
      ? compacted.slice(4)
      : compacted;
  if (!/^[6789]\d{8}$/.test(domestic)) return { valid: false, reason: "format" };
  return {
    valid: true,
    normalized: `+34${domestic}`,
    kind: /^[67]/.test(domestic) ? "mobile" : "geographic",
  };
}

const PROVINCES = [
  ["01", "Araba/Álava", ["Álava", "Araba"]],
  ["02", "Albacete"],
  ["03", "Alicante/Alacant", ["Alicante", "Alacant"]],
  ["04", "Almería"],
  ["05", "Ávila"],
  ["06", "Badajoz"],
  ["07", "Balears, Illes", ["Illes Balears", "Baleares"]],
  ["08", "Barcelona"],
  ["09", "Burgos"],
  ["10", "Cáceres"],
  ["11", "Cádiz"],
  ["12", "Castellón/Castelló", ["Castellón", "Castelló"]],
  ["13", "Ciudad Real"],
  ["14", "Córdoba"],
  ["15", "Coruña, A", ["A Coruña", "La Coruña"]],
  ["16", "Cuenca"],
  ["17", "Girona", ["Gerona"]],
  ["18", "Granada"],
  ["19", "Guadalajara"],
  ["20", "Gipuzkoa", ["Guipúzcoa"]],
  ["21", "Huelva"],
  ["22", "Huesca"],
  ["23", "Jaén"],
  ["24", "León"],
  ["25", "Lleida", ["Lérida"]],
  ["26", "Rioja, La", ["La Rioja"]],
  ["27", "Lugo"],
  ["28", "Madrid"],
  ["29", "Málaga"],
  ["30", "Murcia"],
  ["31", "Navarra", ["Nafarroa"]],
  ["32", "Ourense", ["Orense"]],
  ["33", "Asturias"],
  ["34", "Palencia"],
  ["35", "Palmas, Las", ["Las Palmas"]],
  ["36", "Pontevedra"],
  ["37", "Salamanca"],
  ["38", "Santa Cruz de Tenerife"],
  ["39", "Cantabria"],
  ["40", "Segovia"],
  ["41", "Sevilla"],
  ["42", "Soria"],
  ["43", "Tarragona"],
  ["44", "Teruel"],
  ["45", "Toledo"],
  ["46", "Valencia/València", ["Valencia", "València"]],
  ["47", "Valladolid"],
  ["48", "Bizkaia", ["Vizcaya"]],
  ["49", "Zamora"],
  ["50", "Zaragoza"],
  ["51", "Ceuta"],
  ["52", "Melilla"],
] as const;

const CATALONIA_PROVINCES = new Set(["08", "17", "25", "43"]);
const VALENCIAN_PROVINCES = new Set(["03", "12", "46"]);
const GALICIAN = new Set(["15", "27", "32", "36"]);
const BASQUE = new Set(["01", "20", "48"]);
const BALEARIC_PROVINCES = new Set(["07"]);
const NAVARRE_PROVINCES = new Set(["31"]);

function localeFor(code: string): string | undefined {
  if (BASQUE.has(code)) return "eu-ES";
  return undefined;
}

type LanguageRules = Pick<
  AdministrativeArea,
  | "requiredContentLocales"
  | "requiredContentLanguageNote"
  | "defaultContentLocale"
  | "foreignLanguageNotice"
  | "fixedReceiptLocale"
>;

// Catalonia: Llei 1/1998 art. 32.3 puts "documents offering services" at least in Catalan, which
// the Agència Catalana del Consum reads as covering the menu. STC 88/2017 upheld the Consumer Code's
// language rule (art. 128-1.2) only on the reading that customers can also get the documents in
// Spanish; Waitron keeps Spanish enabled for that.
// The receipt is fixed to Catalan by the Consumer Code (Llei 22/2010) art. 128-1.2.a, which gives
// customers the right to receive "les factures i els altres documents que hi facin referència o
// que en derivin" in Catalan, and by the agency's reading that invoices are at least in Catalan and
// till receipts ("tiquets de caixa") are owed in Catalan. Art. 32.3 is not the receipt's source:
// putting invoices under it is the agency's reading, not the statute's.
// Catalan is the venue's receipt language; staff can print in another offered language at the
// till (`readOfferedReceiptLanguages`, apps/server/src/venue-locale.ts).
// Sources: docs/compliance/regional-language-rules.md, Catalonia table, "Receipts / invoices" rows.
const CATALONIA: LanguageRules = {
  requiredContentLocales: ["ca-ES", "es-ES"],
  requiredContentLanguageNote: {
    area: {
      en: "Catalonia",
      "eu-ES": "Katalunia",
      es: "Cataluña",
      "ca-ES": "Catalunya",
      "ca-ES-valencia": "Catalunya",
      "gl-ES": "Cataluña",
    },
    reason: {
      en: "Catalonia requires service documents such as menus in Catalan (Llei 1/1998, art. 32.3). Waitron also keeps Spanish available for customers who choose it (STC 88/2017).",
      es: "Cataluña exige el catalán en los documentos de oferta de servicios, como las cartas (Ley 1/1998, art. 32.3). Waitron también mantiene disponible el castellano para quien lo elija (STC 88/2017).",
      "gl-ES":
        "Cataluña esixe que os documentos de oferta de servizos, como as cartas, estean en catalán (Lei 1/1998, art. 32.3). Waitron tamén mantén dispoñible o castelán para quen o escolla (STC 88/2017).",
      "ca-ES":
        "Catalunya exigeix el català en els documents d’oferta de serveis, com ara les cartes (Llei 1/1998, art. 32.3). Waitron també manté disponible el castellà per als clients que el trien (STC 88/2017).",
      "ca-ES-valencia":
        "Catalunya exigix el català en els documents d’oferta de servicis, com ara les cartes (Llei 1/1998, art. 32.3). Waitron també manté disponible el castellà per als clients que el trien (STC 88/2017).",
    },
  },
  defaultContentLocale: "ca-ES",
  fixedReceiptLocale: {
    locale: "ca-ES",
    reason: {
      en: "In Catalonia, customers have the right to receive invoices in Catalan (Catalan Consumer Code, Llei 22/2010, art. 128-1.2.a). The Agència Catalana del Consum lists invoices among what must be at least in Catalan, and says customers are entitled to till receipts in Catalan. Receipts here are in Catalan by default; staff can choose another language at the till.",
      es: "En Cataluña, los consumidores tienen derecho a recibir las facturas en catalán (Código de consumo de Cataluña, Ley 22/2010, art. 128-1.2.a). La Agència Catalana del Consum incluye las facturas entre lo que debe estar como mínimo en catalán, e indica que los consumidores tienen derecho a recibir los tiques de caja en catalán. Aquí los tiques salen en catalán por defecto; el personal puede elegir otro idioma en el TPV.",
      "gl-ES":
        "En Cataluña, a clientela ten dereito a recibir as facturas en catalán (Código de consumo de Cataluña, Lei 22/2010, art. 128-1.2.a). A Agència Catalana del Consum inclúe as facturas entre os documentos que deben estar polo menos en catalán e indica que a clientela ten dereito a recibir os tíckets en catalán. Aquí os tíckets imprímense en catalán por defecto. O persoal pode escoller outro idioma no punto de venda.",
      "ca-ES":
        "A Catalunya, els consumidors tenen dret a rebre les factures en català (Codi de consum de Catalunya, Llei 22/2010, art. 128-1.2.a). L’Agència Catalana del Consum inclou les factures entre els documents que han d’estar com a mínim en català i indica que els consumidors tenen dret a rebre els tiquets de caixa en català. Aquí els tiquets s’imprimeixen en català per defecte. El personal pot triar una altra llengua a la caixa.",
      "ca-ES-valencia":
        "A Catalunya, els consumidors tenen dret a rebre les factures en català (Codi de consum de Catalunya, Llei 22/2010, art. 128-1.2.a). L’Agència Catalana del Consum inclou les factures entre els documents que han d’estar com a mínim en català i indica que els consumidors tenen dret a rebre els tiquets de caixa en català. Ací els tiquets s’imprimixen en català per defecte. El personal pot triar una altra llengua a la caixa.",
    },
  },
};

// Decree 36/2023 arts. 9.9 and 12.4: both official languages and at least one foreign language,
// preferably English. Art. 1.2.g exempts takeaway-only and delivery-only places; Waitron does
// not distinguish them and keeps both languages enabled everywhere in the region.
const VALENCIAN_COMMUNITY: LanguageRules = {
  requiredContentLocales: ["ca-ES-valencia", "es-ES"],
  requiredContentLanguageNote: {
    area: {
      en: "the Valencian Community",
      "eu-ES": "Valentziako Erkidegoa",
      es: "la Comunitat Valenciana",
      "ca-ES": "la Comunitat Valenciana",
      "ca-ES-valencia": "la Comunitat Valenciana",
      "gl-ES": "Comunidade Valenciana",
    },
    reason: {
      en: "Menus in restaurants and price lists in bars must be available in Valencian and Spanish. Takeaway-only and delivery-only venues are exempt (Decree 36/2023, arts. 1.2.g, 9.9 and 12.4).",
      es: "Las cartas de los restaurantes y las listas de precios de los bares deben estar disponibles en valenciano y castellano. Los establecimientos de solo comida para llevar o a domicilio están exentos (Decreto 36/2023, arts. 1.2.g, 9.9 y 12.4).",
      "gl-ES":
        "As cartas dos restaurantes e as listas de prezos dos bares deben estar dispoñibles en valenciano e castelán. Quedan exentos os locais que só venden para levar ou a domicilio (Decreto 36/2023, arts. 1.2.g, 9.9 e 12.4).",
      "ca-ES":
        "Les cartes dels restaurants i les llistes de preus dels bars han d’estar disponibles en valencià i castellà. Els establiments que només venen menjar per emportar o a domicili en queden exempts (Decret 36/2023, art. 1.2.g, 9.9 i 12.4).",
      "ca-ES-valencia":
        "Les cartes dels restaurants i les llistes de preus dels bars han d’estar disponibles en valencià i castellà. Els establiments que només venen menjar per a emportar o a domicili en queden exempts (Decret 36/2023, art. 1.2.g, 9.9 i 12.4).",
    },
  },
  defaultContentLocale: "ca-ES-valencia",
  foreignLanguageNotice: {
    minimumForeign: 1,
    text: {
      en: "In the Valencian Community, a restaurant or bar must also offer its menu and price list in at least one foreign language, preferably English (Decree 36/2023, arts. 9.9 and 12.4). Places that only sell takeaway or delivery are exempt.",
      es: "En la Comunitat Valenciana, los restaurantes y bares deben ofrecer además la carta y la lista de precios en al menos un idioma extranjero, preferentemente el inglés (Decreto 36/2023, arts. 9.9 y 12.4). Los establecimientos que solo venden para llevar o a domicilio están exentos.",
      "gl-ES":
        "Na Comunidade Valenciana, os restaurantes e bares deben ofrecer tamén a carta e a lista de prezos en polo menos un idioma estranxeiro, preferentemente o inglés (Decreto 36/2023, arts. 9.9 e 12.4). Quedan exentos os locais que só venden para levar ou a domicilio.",
      "ca-ES":
        "A la Comunitat Valenciana, els restaurants i els bars han d’oferir també la carta i la llista de preus en almenys un idioma estranger, preferentment l’anglès (Decret 36/2023, art. 9.9 i 12.4). Els establiments que només venen menjar per emportar o a domicili en queden exempts.",
      "ca-ES-valencia":
        "A la Comunitat Valenciana, els restaurants i els bars han d’oferir també la carta i la llista de preus en almenys un idioma estranger, preferentment l’anglés (Decret 36/2023, art. 9.9 i 12.4). Els establiments que només venen menjar per a emportar o a domicili en queden exempts.",
    },
  },
};

// Decree 108/2006 art. 27.2, and the menu rule as amended by Decree 8/2007. Arts. 1-2 limit the
// decree to restaurants and cafeterias; Waitron does not distinguish venue types and keeps both
// languages enabled everywhere in the region.
const GALICIA: LanguageRules = {
  requiredContentLocales: ["gl-ES", "es-ES"],
  requiredContentLanguageNote: {
    area: {
      en: "Galicia",
      "eu-ES": "Galizia",
      es: "Galicia",
      "ca-ES": "Galícia",
      "ca-ES-valencia": "Galícia",
      "gl-ES": "Galicia",
    },
    reason: {
      en: "Galician restaurants must offer their menus in Galician and Spanish (Decree 108/2006, as amended by Decree 8/2007).",
      es: "Los restaurantes gallegos deben ofrecer sus cartas en gallego y castellano (Decreto 108/2006, modificado por el Decreto 8/2007).",
      "gl-ES":
        "Os restaurantes galegos deben ofrecer as súas cartas en galego e castelán (Decreto 108/2006, modificado polo Decreto 8/2007).",
      "ca-ES":
        "Els restaurants gallecs han d’oferir les cartes en gallec i castellà (Decret 108/2006, modificat pel Decret 8/2007).",
      "ca-ES-valencia":
        "Els restaurants gallecs han d’oferir les cartes en gallec i castellà (Decret 108/2006, modificat pel Decret 8/2007).",
    },
  },
  defaultContentLocale: "gl-ES",
  foreignLanguageNotice: {
    minimumForeign: 2,
    text: {
      en: "In Galicia, a restaurant rated three forks or more must also offer its menu in at least two foreign languages (Decree 108/2006, art. 27.2, as amended by Decree 8/2007).",
      es: "En Galicia, los restaurantes de tres tenedores o más deben ofrecer además la carta en al menos dos idiomas extranjeros (Decreto 108/2006, art. 27.2, modificado por el Decreto 8/2007).",
      "gl-ES":
        "En Galicia, os restaurantes de tres ou máis garfos deben ofrecer tamén a carta en polo menos dous idiomas estranxeiros (Decreto 108/2006, art. 27.2, modificado polo Decreto 8/2007).",
      "ca-ES":
        "A Galícia, els restaurants de tres forquilles o més han d’oferir també la carta en almenys dos idiomes estrangers (Decret 108/2006, art. 27.2, modificat pel Decret 8/2007).",
      "ca-ES-valencia":
        "A Galícia, els restaurants de tres forquetes o més han d’oferir també la carta en almenys dos idiomes estrangers (Decret 108/2006, art. 27.2, modificat pel Decret 8/2007).",
    },
  },
};

// The owner's choice, stricter than the law, which asks for at least one official language
// (docs/compliance/regional-language-rules.md, "Balearic Islands"); docs/developers/products.md →
// "Content languages per region".
const BALEARIC_ISLANDS: LanguageRules = {
  requiredContentLocales: ["ca-ES", "es-ES"],
  requiredContentLanguageNote: {
    area: {
      en: "the Balearic Islands",
      "eu-ES": "Balear Uharteak",
      es: "las Illes Balears",
      "ca-ES": "les Illes Balears",
      "ca-ES-valencia": "les Illes Balears",
      "gl-ES": "Illas Baleares",
    },
    reason: {
      en: "Waitron keeps Catalan and Spanish available for customers in the Balearic Islands.",
      es: "Waitron mantiene disponibles el catalán y el castellano para los clientes en las Illes Balears.",
      "gl-ES":
        "Waitron mantén dispoñibles o catalán e o castelán para a clientela das Illas Baleares.",
      "ca-ES":
        "Waitron manté disponibles el català i el castellà per als clients de les Illes Balears.",
      "ca-ES-valencia":
        "Waitron manté disponibles el català i el castellà per als clients de les Illes Balears.",
    },
  },
  defaultContentLocale: "ca-ES",
};

// The owner's choice, not a law: service is offered in Spanish; docs/developers/products.md →
// "Content languages per region".
const SPANISH: LanguageRules = {
  requiredContentLocales: ["es-ES"],
  requiredContentLanguageNote: {
    area: {
      en: "Spain",
      "eu-ES": "Espainia",
      es: "España",
      "ca-ES": "Espanya",
      "ca-ES-valencia": "Espanya",
      "gl-ES": "España",
    },
    reason: {
      en: "Waitron keeps Spanish available for customers in Spain.",
      es: "Waitron mantiene disponible el castellano para los clientes en España.",
      "gl-ES": "Waitron mantén dispoñible o castelán para a clientela de España.",
      "ca-ES": "Waitron manté disponible el castellà per als clients d’Espanya.",
      "ca-ES-valencia": "Waitron manté disponible el castellà per als clients d’Espanya.",
    },
  },
  defaultContentLocale: "es-ES",
};

function languageRulesFor(code: string): LanguageRules {
  if (CATALONIA_PROVINCES.has(code)) return CATALONIA;
  if (VALENCIAN_PROVINCES.has(code)) return VALENCIAN_COMMUNITY;
  if (GALICIAN.has(code)) return GALICIA;
  if (BALEARIC_PROVINCES.has(code)) return BALEARIC_ISLANDS;
  if (BASQUE.has(code) || NAVARRE_PROVINCES.has(code))
    return { requiredContentLocales: SPANISH.requiredContentLocales };
  return SPANISH;
}

const administrativeAreas: readonly AdministrativeArea[] = PROVINCES.map(
  ([code, name, aliases]) => ({
    code,
    name,
    ...(aliases === undefined ? {} : { aliases }),
    postalPrefixes: [code],
    ...(localeFor(code) === undefined ? {} : { defaultLocale: localeFor(code) }),
    timeZone: code === "35" || code === "38" ? "Atlantic/Canary" : "Europe/Madrid",
    ...languageRulesFor(code),
    ...(CATALONIA_PROVINCES.has(code) || BALEARIC_PROVINCES.has(code)
      ? { demo: { dataSet: "casa-delgado-ca", venueName: "Can Delgado" } }
      : VALENCIAN_PROVINCES.has(code)
        ? { demo: { dataSet: "casa-delgado-valencia", venueName: "Casa Delgado de l'Horta" } }
        : GALICIAN.has(code)
          ? { demo: { dataSet: "casa-delgado-gl", venueName: "A Casa Delgado" } }
          : {}),
  }),
);

const unsupportedFiscalJurisdictions = [
  { id: "ES-foral-basque", areaCodes: ["01", "20", "48"], supported: false },
  { id: "ES-foral-navarre", areaCodes: ["31"], supported: false },
  { id: "ES-canary", areaCodes: ["35", "38"], supported: false },
  { id: "ES-ceuta", areaCodes: ["51"], supported: false },
  { id: "ES-melilla", areaCodes: ["52"], supported: false },
] satisfies readonly FiscalJurisdiction[];

const unsupportedAreaCodes = new Set(
  unsupportedFiscalJurisdictions.flatMap(({ areaCodes }) => areaCodes),
);

function completeSpanishPostalAddress(address: string): boolean {
  const parts = address.split(",").map((part) => part.trim());
  return (
    parts.length >= 3 &&
    parts.slice(0, -2).every((part) => part !== "") &&
    /^\d{5}\s+\S/u.test(parts.at(-2) ?? "") &&
    parts.at(-1) !== ""
  );
}

export const SPAIN: CountryPack = {
  work: SPAIN_WORK_RULES,
  additionalYearLabel: {
    en: "Most extra hours",
    es: "Máximo de horas complementarias",
    "ca-ES": "Màxim d’hores complementàries",
    "gl-ES": "Máximo de horas complementarias",
    "eu-ES": "Gehieneko ordu osagarriak",
  },
  holidayPayWarning: {
    note: {
      en: "The law asks for {minimum} more, or another day off.",
      es: "La ley pide un {minimum} más, u otro día libre.",
      "ca-ES": "La llei demana un {minimum} més, o un altre dia lliure.",
      "gl-ES": "A lei pide un {minimum} máis, ou outro día libre.",
      "eu-ES": "Legeak {minimum} gehiago edo beste egun libre bat eskatzen du.",
    },
    summary: {
      en: "{amount} more on public holidays, the law asks for {minimum}",
      es: "{amount} más en festivos, la ley pide el {minimum}",
      "ca-ES": "{amount} més els festius, la llei demana el {minimum}",
      "gl-ES": "{amount} máis en festivos, a lei pide o {minimum}",
      "eu-ES": "Jaiegunetan {amount} gehiago, legeak {minimum} eskatzen du",
    },
  },
  countryCode: "ES",
  postalAddress: { isComplete: completeSpanishPostalAddress },
  addressSearchIgnoredWords: [
    "calle",
    "c",
    "avenida",
    "av",
    "avda",
    "plaza",
    "pl",
    "pza",
    "paseo",
    "pº",
    "pso",
    "ronda",
    "rda",
    "carretera",
    "ctra",
    "crta",
    "camino",
    "travesía",
    "vía",
    "pasaje",
    "urbanización",
    "urb",
    "glorieta",
    "de",
    "del",
    "la",
    "las",
    "el",
    "los",
    "y",
    "al",
    "carrer",
    "avinguda",
    "plaça",
    "passeig",
    "pg",
    "passatge",
    "travessia",
    "camí",
    "d",
    "dels",
    "les",
    "els",
    "i",
    "l",
    "rúa",
    "praza",
    "do",
    "da",
    "dos",
    "das",
    "kale",
    "kalea",
    "etorbidea",
    "pasealekua",
  ],
  countryNames: {
    en: "Spain",
    es: "España",
    "en-GB": "Spain",
    "es-ES": "España",
    "ca-ES": "Espanya",
    "ca-ES-valencia": "Espanya",
    "gl-ES": "España",
    "eu-ES": "Espainia",
  },
  defaultLocale: "es-ES",
  defaultTimeZone: "Europe/Madrid",
  timeZones: ["Europe/Madrid", "Atlantic/Canary"],
  invoiceLocales: ["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"],
  receiptLabels: SPAIN_RECEIPT_LABELS,
  guestBillLabels: SPAIN_GUEST_BILL_LABELS,
  receiptSampleItems: SPAIN_RECEIPT_SAMPLE_ITEMS,
  officialLocales: ["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"],
  contentLanguageNames: SPAIN_CONTENT_LANGUAGE_NAMES,
  requiredContentLocales: ["es-ES"],
  requiredContentLanguageNote: SPANISH.requiredContentLanguageNote!,
  moduleIds: ["workforce-es"],
  starterCourses: [
    { name: "Drinks", heldUntilFired: false, fireAnyTime: true },
    { name: "Sharing plates", heldUntilFired: false },
    { name: "Starters", heldUntilFired: false },
    { name: "Mains", heldUntilFired: true, starterKey: "mains" },
    { name: "Desserts", heldUntilFired: true, starterKey: "desserts" },
    { name: "Coffee", heldUntilFired: false },
  ],
  availableForVenueSetup: true,
  administrativeAreas,
  fiscalJurisdictions: [
    {
      id: "ES-common",
      areaCodes: administrativeAreas
        .map(({ code }) => code)
        .filter((code) => !unsupportedAreaCodes.has(code)),
      supported: true,
      modules: { filing: "verifactu", tax: "vat" },
      takeawayVat: true,
      dineInVatRates: [{ from: null, rate: "10.00" }],
      // Only the rates modelo 303 can report today:
      // docs/backlog/fiscal.md#offer-2-5-and-75-taken-away-once-modelo-303-can-report-them
      pickableVatRates: ["0.00", "4.00", "10.00", "21.00"],
      defaultTakeawayVatRate: "10.00",
    },
    ...unsupportedFiscalJurisdictions,
  ],
  demo: {
    legalName: "Waitron Demo S.L.",
    taxId: "B00000000",
    venueName: "Casa Delgado",
    departmentTradingNames: { restaurant: "Bar Casa Delgado", deli: "Deli Delgado" },
    dataSet: "casa-delgado-es",
  },
  taxIdentifier: { label: "NIF", validate: validateSpanishNif },
  postalCode: { validate: validateSpanishPostalCode },
  telephone: { callingCode: "34", validate: validateSpanishPhone },
  holidayCalendar: SPAIN_HOLIDAY_CALENDAR,
};
