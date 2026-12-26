import { describe, expect, expectTypeOf, it } from "vitest";
import {
  GUEST_BILL_LABEL_KEYS,
  RECEIPT_LABEL_KEYS,
  contentLanguageRules,
  findAdministrativeAreaByPostalCode,
  receiptLanguageRules,
  resolveFiscalJurisdiction,
  type ValidationResult,
} from "@waitron/country";
import { validateSpanishNif as contractValidateSpanishNif } from "@waitron/contract/spanish-nif";
import {
  SPAIN,
  type SpanishNifKind,
  validateSpanishNif,
  validateSpanishPhone,
  validateSpanishPostalCode,
} from "./spain.js";

describe("validateSpanishNif", () => {
  it("is the contract package's checker, for the export and the pack", () => {
    expect(validateSpanishNif).toBe(contractValidateSpanishNif);
    expect(SPAIN.taxIdentifier?.validate).toBe(contractValidateSpanishNif);
  });

  it("keeps the country pack's result type", () => {
    expectTypeOf(validateSpanishNif).returns.toEqualTypeOf<ValidationResult<SpanishNifKind>>();
  });
});

describe("Spanish postcodes and provinces", () => {
  it.each([
    ["28013", "28"],
    ["08001", "08"],
    ["35001", "35"],
    ["52006", "52"],
  ])("normalises %s and derives province %s", (postcode, province) => {
    expect(validateSpanishPostalCode(` ${postcode} `)).toEqual({
      valid: true,
      normalized: postcode,
      kind: "postal-code",
    });
    expect(findAdministrativeAreaByPostalCode(SPAIN, postcode)?.code).toBe(province);
  });

  it.each(["", "8001", "53000", "AA001"])("rejects invalid postcode %s", (postcode) => {
    expect(validateSpanishPostalCode(postcode).valid).toBe(false);
  });

  it("contains every official two-digit province code exactly once", () => {
    const codes = SPAIN.administrativeAreas.map(({ code }) => code);
    expect(codes).toEqual(
      Array.from({ length: 52 }, (_, index) => String(index + 1).padStart(2, "0")),
    );
    expect(new Set(codes).size).toBe(52);
  });

  it("uses the Canary time zone only for the two Canary provinces", () => {
    const canaryCodes = SPAIN.administrativeAreas
      .filter(({ timeZone }) => timeZone === "Atlantic/Canary")
      .map(({ code }) => code);
    expect(canaryCodes).toEqual(["35", "38"]);
    expect(SPAIN.administrativeAreas.find(({ code }) => code === "28")?.timeZone).toBe(
      "Europe/Madrid",
    );
  });

  it("records regional language preferences without changing the Spanish fallback", () => {
    expect(
      SPAIN.administrativeAreas.find((area) => area.code === "08")!.defaultLocale,
    ).toBeUndefined();
    expect(
      SPAIN.administrativeAreas.find(({ code }) => code === "15")?.defaultLocale,
    ).toBeUndefined();
    expect(SPAIN.administrativeAreas.find(({ code }) => code === "48")?.defaultLocale).toBe(
      "eu-ES",
    );
    expect(
      SPAIN.administrativeAreas.find((area) => area.code === "03")!.defaultLocale,
    ).toBeUndefined();
    expect(
      SPAIN.administrativeAreas.find(({ code }) => code === "31")?.defaultLocale,
    ).toBeUndefined();
    expect(
      SPAIN.administrativeAreas.find(({ code }) => code === "28")?.defaultLocale,
    ).toBeUndefined();
    expect(SPAIN.defaultLocale).toBe("es-ES");
  });

  it("supports common territory and makes every unimplemented Spanish regime explicit", () => {
    expect(resolveFiscalJurisdiction(SPAIN, "28")).toMatchObject({
      id: "ES-common",
      supported: true,
      modules: { filing: "verifactu", tax: "vat" },
    });
    expect(resolveFiscalJurisdiction(SPAIN, "48")).toMatchObject({
      id: "ES-foral-basque",
      supported: false,
    });
    expect(resolveFiscalJurisdiction(SPAIN, "01")?.id).toBe("ES-foral-basque");
    expect(resolveFiscalJurisdiction(SPAIN, "20")?.id).toBe("ES-foral-basque");
    expect(resolveFiscalJurisdiction(SPAIN, "31")).toMatchObject({
      id: "ES-foral-navarre",
      supported: false,
    });
    expect(resolveFiscalJurisdiction(SPAIN, "35")).toMatchObject({
      id: "ES-canary",
      supported: false,
    });
    expect(resolveFiscalJurisdiction(SPAIN, "38")?.id).toBe("ES-canary");
    expect(resolveFiscalJurisdiction(SPAIN, "51")).toMatchObject({
      id: "ES-ceuta",
      supported: false,
    });
    expect(resolveFiscalJurisdiction(SPAIN, "52")).toMatchObject({
      id: "ES-melilla",
      supported: false,
    });

    for (const { code } of SPAIN.administrativeAreas) {
      const matching = SPAIN.fiscalJurisdictions.filter(({ areaCodes }) =>
        areaCodes.includes(code),
      );
      expect(matching, code).toHaveLength(1);
      expect(resolveFiscalJurisdiction(SPAIN, code), code).toBe(matching[0]);
    }
  });

  it("charges takeaway at a different VAT rate in the common territory only", () => {
    expect(
      SPAIN.fiscalJurisdictions
        .filter(({ takeawayVat }) => takeawayVat === true)
        .map(({ id }) => id),
    ).toEqual(["ES-common"]);
  });

  it("gives the common territory its dine-in rate, takeaway default and the pickable rates the VAT return reports", () => {
    const common = SPAIN.fiscalJurisdictions.find(({ id }) => id === "ES-common");
    expect(common).toMatchObject({
      dineInVatRates: [{ from: null, rate: "10.00" }],
      pickableVatRates: ["0.00", "4.00", "10.00", "21.00"],
      defaultTakeawayVatRate: "10.00",
    });
    for (const jurisdiction of SPAIN.fiscalJurisdictions.filter(({ supported }) => !supported)) {
      expect(jurisdiction.dineInVatRates, jurisdiction.id).toBeUndefined();
      expect(jurisdiction.pickableVatRates, jurisdiction.id).toBeUndefined();
      expect(jurisdiction.defaultTakeawayVatRate, jurisdiction.id).toBeUndefined();
    }
  });
});

describe("regional content languages", () => {
  const CATALONIA = ["08", "17", "25", "43"];
  const VALENCIAN_COMMUNITY = ["03", "12", "46"];
  const GALICIA = ["15", "27", "32", "36"];
  const BALEARIC_ISLANDS = ["07"];
  const BASQUE_COUNTRY_AND_NAVARRE = ["01", "20", "48", "31"];
  const area = (code: string) => SPAIN.administrativeAreas.find((entry) => entry.code === code)!;

  it.each([null, undefined, "", "missing", "99"])(
    "keeps Spanish enabled without a recognized province: %s",
    (province) => {
      expect(contentLanguageRules(SPAIN, province).required).toEqual(["es-ES"]);
      expect(contentLanguageRules(SPAIN, province).defaultContentLocale).toBeUndefined();
    },
  );

  it.each(["08", "46", "15", "07", "28"])(
    "provides Catalan, Valencian and Galician wording for the required languages in %s",
    (code) => {
      const note = area(code).requiredContentLanguageNote!;
      for (const locale of ["ca-ES", "ca-ES-valencia", "gl-ES"]) {
        expect(note.area[locale], locale).toBeTruthy();
        expect(note.reason[locale], locale).toBeTruthy();
      }
    },
  );

  it.each([
    ["08", "Katalunia"],
    ["46", "Valentziako Erkidegoa"],
    ["15", "Galizia"],
    ["07", "Balear Uharteak"],
    ["28", "Espainia"],
  ])("names the required language area in Basque for %s", (code, name) => {
    expect(area(code).requiredContentLanguageNote!.area["eu-ES"]).toBe(name);
  });

  it("names Spain's official languages", () => {
    expect(SPAIN.officialLocales).toEqual(["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"]);
  });

  it.each(CATALONIA)("requires Catalan and Spanish in %s, with Catalan the default", (code) => {
    expect(area(code).requiredContentLocales).toEqual(["ca-ES", "es-ES"]);
    expect(area(code).defaultContentLocale).toBe("ca-ES");
    expect(area(code).foreignLanguageNotice).toBeUndefined();
  });

  it.each(VALENCIAN_COMMUNITY)(
    "requires Valencian and Spanish in %s, with Valencian the default, and gives the one-foreign-language notice",
    (code) => {
      expect(area(code).requiredContentLocales).toEqual(["ca-ES-valencia", "es-ES"]);
      expect(area(code).defaultContentLocale).toBe("ca-ES-valencia");
      const notice = area(code).foreignLanguageNotice!;
      expect(notice.minimumForeign).toBe(1);
      expect(Object.keys(notice.text).sort()).toEqual([
        "ca-ES",
        "ca-ES-valencia",
        "en",
        "es",
        "gl-ES",
      ]);
      for (const text of Object.values(notice.text)) expect(text).toContain("36/2023");
    },
  );

  it.each(GALICIA)(
    "requires Galician and Spanish in %s, with Galician the default, and gives the two-foreign-languages notice",
    (code) => {
      expect(area(code).requiredContentLocales).toEqual(["gl-ES", "es-ES"]);
      expect(area(code).defaultContentLocale).toBe("gl-ES");
      const notice = area(code).foreignLanguageNotice!;
      expect(notice.minimumForeign).toBe(2);
      expect(Object.keys(notice.text).sort()).toEqual([
        "ca-ES",
        "ca-ES-valencia",
        "en",
        "es",
        "gl-ES",
      ]);
      for (const text of Object.values(notice.text)) expect(text).toContain("108/2006");
    },
  );

  it.each(BALEARIC_ISLANDS)(
    "requires Catalan and Spanish in %s (the Balearic Islands), with Catalan the default",
    (code) => {
      expect(area(code).requiredContentLocales).toEqual(["ca-ES", "es-ES"]);
      expect(area(code).defaultContentLocale).toBe("ca-ES");
      expect(area(code).foreignLanguageNotice).toBeUndefined();
    },
  );

  it("keeps Spanish enabled in the Basque Country and Navarre without choosing a regional default", () => {
    for (const code of BASQUE_COUNTRY_AND_NAVARRE) {
      expect(contentLanguageRules(SPAIN, code).required, code).toEqual(["es-ES"]);
      expect(area(code).defaultContentLocale, code).toBeUndefined();
      expect(area(code).foreignLanguageNotice, code).toBeUndefined();
    }
  });

  it("requires Spanish, with Spanish the default, everywhere else", () => {
    const ruled = new Set([
      ...CATALONIA,
      ...VALENCIAN_COMMUNITY,
      ...GALICIA,
      ...BALEARIC_ISLANDS,
      ...BASQUE_COUNTRY_AND_NAVARRE,
    ]);
    const others = SPAIN.administrativeAreas.filter(({ code }) => !ruled.has(code));
    expect(others.map(({ code }) => code)).toEqual(
      expect.arrayContaining(["28", "35", "51", "52"]),
    );
    for (const other of others) {
      expect(other.requiredContentLocales, other.code).toEqual(["es-ES"]);
      expect(other.defaultContentLocale, other.code).toBe("es-ES");
      expect(other.foreignLanguageNotice, other.code).toBeUndefined();
    }
  });
});

describe("receipt language", () => {
  const OFFICIAL = ["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"];

  it("offers exactly Spain's official receipt languages, Spanish first, and never English", () => {
    expect(SPAIN.invoiceLocales).toEqual(OFFICIAL);
    expect(SPAIN.invoiceLocales).not.toContain("en-GB");
  });

  it.each(["08", "17", "25", "43"])(
    "fixes %s to Catalan and says why in each staff language",
    (code) => {
      const rules = receiptLanguageRules(SPAIN, code);
      expect(rules.choices).toEqual(OFFICIAL);
      expect(rules.defaultLocale).toBe("ca-ES");
      expect(rules.fixed?.locale).toBe("ca-ES");
      expect(Object.keys(rules.fixed!.reason).sort()).toEqual([
        "ca-ES",
        "ca-ES-valencia",
        "en",
        "es",
        "gl-ES",
      ]);
      for (const text of Object.values(rules.fixed!.reason)) expect(text).toContain("128-1.2.a");
    },
  );

  it("says, in English and Spanish, that Catalan is the default and staff can choose another language at the till", () => {
    const { reason } = receiptLanguageRules(SPAIN, "08").fixed!;
    expect(reason.en).toMatch(
      /Receipts here are in Catalan by default; staff can choose another language at the till\.$/,
    );
    expect(reason.es).toMatch(
      /Aquí los tiques salen en catalán por defecto; el personal puede elegir otro idioma en el TPV\.$/,
    );
  });

  it.each(["03", "12", "46", "15", "27", "32", "36", "01", "20", "48", "07", "31", "28"])(
    "leaves %s free to choose, with Spanish the default",
    (code) => {
      expect(receiptLanguageRules(SPAIN, code)).toStrictEqual({
        choices: OFFICIAL,
        defaultLocale: "es-ES",
      });
    },
  );
});

describe("receipt labels", () => {
  it.each([
    ["en-GB", "Outside 6", "Coffee and toast"],
    ["es-ES", "Terraza 6", "Café y tostada"],
    ["ca-ES", "Terrassa 6", "Cafè i torrada"],
    ["ca-ES-valencia", "Terrassa 6", "Café i torrada"],
    ["gl-ES", "Terraza 6", "Café e torrada"],
    ["eu-ES", "Kanpoan 6", "Kafea eta ogi txigortua"],
  ])(
    "translates the sample names into %s without repeating the table caption",
    (locale, table, item) => {
      expect(SPAIN.receiptLabels?.[locale]).toMatchObject({
        sampleTableLabel: table,
        sampleItemName: item,
        sampleInvoiceNumber: "MUESTRA/1",
      });
    },
  );

  it.each([
    ["es-ES", [..."áéíóúüñ"]],
    ["ca-ES", [..."àèéíïòóúüç", "l·l"]],
    ["gl-ES", [..."áéíóúñ"]],
    ["eu-ES", [..."ñ"]],
    ["en-GB", []],
  ])("lists sample dishes that use every accented letter %s writes", (locale, letters) => {
    const items = SPAIN.receiptSampleItems?.[locale];
    expect(items).toBeDefined();
    const written = [...(items ?? []), SPAIN.receiptLabels?.[locale]?.sampleItemName].join(" ");
    for (const letter of letters) expect(written, letter).toContain(letter);
  });

  it("A965 labels supplies English receipt words without offering an English receipt in Spain", () => {
    expect(SPAIN.receiptLabels?.["en-GB"]).toMatchObject({
      invoice: "Invoice",
      fullInvoice: "Full invoice",
      netUnitPrice: "Net unit price",
      date: "Date",
      vat: "VAT",
      cash: "Cash",
      cashTendered: "Tendered",
      change: "Change",
      tip: "Tip",
      charged: "Charged",
      refund: "Refund",
      discount: "Discount",
      duplicate: "DUPLICATE",
      practice: "TEST DOCUMENT",
      noRealCharge: "NO REAL CHARGE",
      invoiceHeading: "INVOICE",
      paymentHeading: "PAYMENT RECEIPT",
      paymentNotice: "This document is not an invoice",
      paymentEntry: "Entry",
      paymentContactless: "Contactless",
      paymentChip: "Chip",
      paymentSwipe: "Swipe",
      paymentAuthorization: "Authorization",
      paymentAmount: "Amount",
      refundReference: "Original invoice",
      refundAmount: "Payment refunded",
      refundTip: "Tip refunded",
      refundTotal: "Total refunded",
      sampleIssuerName: "Waitron - Sample receipt",
    });
    expect(SPAIN.invoiceLocales).toEqual(["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"]);
    expect(receiptLanguageRules(SPAIN, "28").choices).toEqual([
      "es-ES",
      "ca-ES",
      "ca-ES-valencia",
      "gl-ES",
      "eu-ES",
    ]);
    expect(receiptLanguageRules(SPAIN, "08").fixed?.locale).toBe("ca-ES");
  });

  it.each([
    ["es-ES", "Entregado", "Cambio"],
    ["ca-ES", "Lliurat", "Canvi"],
    ["gl-ES", "Entregado", "Cambio"],
    ["eu-ES", "Emandakoa", "Atzerakoak"],
  ])("names the cash handed over and the change in %s", (locale, cashTendered, change) => {
    expect(SPAIN.receiptLabels?.[locale]).toMatchObject({ cashTendered, change });
  });

  it.each([
    ["en-GB", "Reduction"],
    ["es-ES", "Rebaja"],
    ["ca-ES", "Rebaixa"],
    ["gl-ES", "Rebaixa"],
    ["eu-ES", "Beherapena"],
  ])("names a reduction naming no dish in %s", (locale, reduction) => {
    expect(SPAIN.receiptLabels?.[locale]).toMatchObject({ reduction });
  });

  it.each([
    ["en-GB", "Restaurant service", "Food and drink to take away", "Fully corrects invoice"],
    [
      "es-ES",
      "Servicio de restauración",
      "Comida y bebida para llevar",
      "Rectifica íntegramente la factura",
    ],
    [
      "ca-ES",
      "Servei de restauració",
      "Menjar i beguda per emportar",
      "Rectifica íntegrament la factura",
    ],
    [
      "ca-ES-valencia",
      "Servei de restauració",
      "Menjar i beguda per a emportar",
      "Rectifica íntegrament la factura",
    ],
    [
      "gl-ES",
      "Servizo de restauración",
      "Comida e bebida para levar",
      "Rectifica integramente a factura",
    ],
    ["eu-ES", "Jatetxe-zerbitzua", "Eramateko janaria eta edaria", "Osorik zuzendutako faktura"],
  ])(
    "names a document corrected to zero and its one line in %s",
    (locale, restaurantService, takeawayGoods, correctsInvoiceInFull) => {
      expect(SPAIN.receiptLabels?.[locale]).toMatchObject({
        restaurantService,
        takeawayGoods,
        correctsInvoiceInFull,
      });
    },
  );

  it("uses the reviewed Valencian words and inherits the other Catalan receipt labels", () => {
    expect(SPAIN.receiptLabels?.["ca-ES-valencia"]).toEqual({
      ...SPAIN.receiptLabels?.["ca-ES"],
      takeAway: "Per a emportar",
      takeawayGoods: "Menjar i beguda per a emportar",
      paymentNotice: "Este document no és una factura",
      sampleItemName: "Café i torrada",
    });
    expect(SPAIN.receiptSampleItems?.["ca-ES-valencia"]).toEqual([
      "Pa amb tomaca",
      "Pastís de bresquilla",
      ...(SPAIN.receiptSampleItems?.["ca-ES"] ?? []).slice(2),
    ]);
  });

  it("labels the pack's receipt languages and English", () => {
    expect(Object.keys(SPAIN.receiptLabels ?? {}).sort()).toEqual(
      [...SPAIN.invoiceLocales, "en-GB"].sort(),
    );
  });

  it.each([...SPAIN.invoiceLocales, "en-GB"])(
    "gives %s every label as non-empty text",
    (locale) => {
      const labels = SPAIN.receiptLabels?.[locale];
      expect(Object.keys(labels ?? {}).sort()).toEqual([...RECEIPT_LABEL_KEYS].sort());
      for (const key of RECEIPT_LABEL_KEYS) {
        expect(typeof labels?.[key], key).toBe("string");
        expect(labels?.[key].trim(), key).not.toBe("");
      }
    },
  );

  it("words the guest's bill in the pack's receipt languages and English", () => {
    expect(Object.keys(SPAIN.guestBillLabels ?? {}).sort()).toEqual(
      [...SPAIN.invoiceLocales, "en-GB"].sort(),
    );
  });

  it("uses the Valencian heading, custom amount message and share words on the guest's bill and the other Catalan words", () => {
    expect(SPAIN.guestBillLabels?.["ca-ES-valencia"]).toEqual({
      ...SPAIN.guestBillLabels?.["ca-ES"],
      heading: "Ací té el seu compte",
      customInvalid: "Falta l’import o no és vàlid.",
      shareHeading: "La seua part",
      customOnShare: "La seua part és de {amount}. Tot el que hi ha per sobre és propina.",
      customShareShort: "És menys que la seua part.",
    });
  });

  it("names the bill that could not be loaded in each guest language", () => {
    const failed = (locale: string) => SPAIN.guestBillLabels?.[locale]?.failed;
    expect(failed("en-GB")).toBe("The bill could not be loaded.");
    expect(failed("es-ES")).toBe("No se pudo cargar la cuenta.");
    expect(failed("ca-ES")).toBe("No s’ha pogut carregar el compte.");
    expect(failed("ca-ES-valencia")).toBe("No s’ha pogut carregar el compte.");
    expect(failed("gl-ES")).toBe("Non se puido cargar a conta.");
    expect(failed("eu-ES")).toBe("Ezin izan da kontua kargatu.");
  });

  it("says a custom amount below the bill is less than the guest's bill, as Cash says it of a payment", () => {
    const short = (locale: string) => SPAIN.guestBillLabels?.[locale]?.customShort;
    expect(short("en-GB")).toBe("That is less than your bill.");
    expect(short("es-ES")).toBe("Es menos que su cuenta.");
    expect(short("ca-ES")).toBe("És menys que el seu compte.");
    expect(short("ca-ES-valencia")).toBe("És menys que el seu compte.");
    expect(short("gl-ES")).toBe("É menos que a súa conta.");
    expect(short("eu-ES")).toBe("Kontua baino gutxiago da.");
  });

  it.each([...SPAIN.invoiceLocales, "en-GB"])(
    "gives %s every guest's bill word as non-empty text, the table line naming its table",
    (locale) => {
      const labels = SPAIN.guestBillLabels?.[locale];
      expect(Object.keys(labels ?? {}).sort()).toEqual([...GUEST_BILL_LABEL_KEYS].sort());
      for (const key of GUEST_BILL_LABEL_KEYS) {
        expect(typeof labels?.[key], key).toBe("string");
        expect(labels?.[key].trim(), key).not.toBe("");
      }
      expect(labels?.table).toBe("{table}");
      expect(labels?.customOnBill).toContain("{amount}");
    },
  );

  it.each([...SPAIN.invoiceLocales, "en-GB"])(
    "gives %s the guest's custom amount words, each figure in its place",
    (locale) => {
      const labels = SPAIN.guestBillLabels?.[locale];
      for (const key of ["customOnBill", "customBill", "customTip"] as const)
        expect(labels?.[key], key).toContain("{amount}");
    },
  );

  it.each([...SPAIN.invoiceLocales, "en-GB"])(
    "gives %s the words of a guest's share, each figure in its place, the bill a part of its own",
    (locale) => {
      const labels = SPAIN.guestBillLabels?.[locale];
      for (const key of ["customOnShare", "customShareBill"] as const)
        expect(labels?.[key], key).toContain("{amount}");
      const [table, guest, bill, ...rest] = labels?.shareLine.split(" · ") ?? [];
      expect(table).toBe(labels?.table);
      expect(guest).toContain("{guest}");
      expect(guest).toContain("{guests}");
      expect(bill).toContain("{amount}");
      expect(rest).toEqual([]);
    },
  );

  it.each([...SPAIN.invoiceLocales, "en-GB"])(
    "gives %s the line of a guest paying for dishes as the share's, without the guest",
    (locale) => {
      const labels = SPAIN.guestBillLabels?.[locale];
      const [table, , bill] = labels?.shareLine.split(" · ") ?? [];
      expect(labels?.itemsLine).toBe(`${table} · ${bill}`);
    },
  );

  it("words a guest's share in English as drawn", () => {
    expect(SPAIN.guestBillLabels?.["en-GB"]).toMatchObject({
      shareHeading: "Your share",
      shareLine: "{table} · Guest {guest} of {guests} · bill {amount}",
      itemsLine: "{table} · bill {amount}",
      customOnShare: "Your share is {amount}. Anything above it is a tip.",
      customShareBill: "Share {amount}",
      customShareShort: "That is less than your share.",
    });
  });

  it.each([...SPAIN.invoiceLocales, "en-GB"])(
    "keeps the never-translated Veri*Factu legend and QR caption out of %s",
    (locale) => {
      const values = Object.values(SPAIN.receiptLabels?.[locale] ?? {});
      expect(values).not.toContain("VERI*FACTU");
      expect(values).not.toContain("QR tributario:");
    },
  );

  it("labels a simplified invoice and the taxable base in Spanish", () => {
    const labels = SPAIN.receiptLabels?.["es-ES"];
    expect(labels?.simplifiedInvoice).toBe("Factura simplificada");
    expect(labels?.taxableBase).toBe("Base imponible");
    expect(labels?.registeredAddress).toBe("Domicilio fiscal");
    expect(labels?.invoiceHeading).toBe("FACTURA");
  });

  it("names a bill closed as a deferred payment as still to be paid, in Spanish", () => {
    expect(SPAIN.receiptLabels?.["es-ES"]?.deferredPayment).toBe("Pago aplazado");
  });

  it.each([
    ["en-GB", "Advance payment"],
    ["es-ES", "Pago a cuenta"],
    ["ca-ES", "Pagament a compte"],
    ["ca-ES-valencia", "Pagament a compte"],
    ["gl-ES", "Pagamento a conta"],
    ["eu-ES", "Konturako ordainketa"],
  ])("labels a payment on account in %s", (locale, expected) => {
    const labels = SPAIN.receiptLabels?.[locale];
    expect(labels?.paymentOnAccount).toBe(expected);
  });

  it("writes a payment on account in Galician as the till does, without an accent", () => {
    const labels = SPAIN.receiptLabels?.["gl-ES"];
    expect(labels?.paymentOnAccountForBooking).toBe(
      "Pagamento a conta — reserva do {date}, {guests} comensais",
    );
    expect(labels?.advanceNoLongerTakenOff).toBe("pagamento a conta {number} xa non descontado");
  });

  it("words a booking's payment line by the booking's date and guests, in Spanish", () => {
    const line = SPAIN.receiptLabels?.["es-ES"]?.paymentOnAccountForBooking;
    expect(line?.replace("{date}", "14/12/2026").replace("{guests}", "40")).toBe(
      "Pago a cuenta — reserva del 14/12/2026, 40 comensales",
    );
  });

  it("names the advance a rest's invoice takes off by its stored words, number and date, in Spanish", () => {
    const labels = SPAIN.receiptLabels?.["es-ES"];
    expect(
      labels?.advanceTakenOff
        .replace("{paymentOnAccount}", labels.paymentOnAccount)
        .replace("{number}", "A/12")
        .replace("{date}", "19/11/2026"),
    ).toBe("Pago a cuenta n.º A/12, 19/11/2026");
  });

  it("words an advance's own base and VAT beneath its line, in Spanish", () => {
    const labels = SPAIN.receiptLabels?.["es-ES"];
    expect(
      labels?.advanceOwnFigures
        .replace("{base}", "27,27")
        .replace("{rate}", "10%")
        .replace("{tax}", "2,73"),
    ).toBe("Base 27,27 · IVA 10% 2,73");
  });
});

describe("validateSpanishPhone", () => {
  it.each([
    ["612 345 678", "+34612345678", "mobile"],
    ["(+34) 612-345-678", "+34612345678", "mobile"],
    ["0034 912 345 678", "+34912345678", "geographic"],
  ] as const)("normalises %s", (input, normalized, kind) => {
    expect(validateSpanishPhone(input)).toEqual({ valid: true, normalized, kind });
  });

  it.each(["", "+33 612345678", "512345678", "61234"])("rejects %s", (input) => {
    expect(validateSpanishPhone(input).valid).toBe(false);
  });
});

describe("demo company identity", () => {
  it("is Waitron's fixed demo identity", () => {
    expect(SPAIN.demo).toEqual({
      legalName: "Waitron Demo S.L.",
      taxId: "B00000000",
      venueName: "Casa Delgado",
      departmentTradingNames: { restaurant: "Bar Casa Delgado", deli: "Deli Delgado" },
      dataSet: "casa-delgado-es",
    });
  });

  it("has a tax ID the country's own validator accepts as a company's", () => {
    expect(validateSpanishNif(SPAIN.demo!.taxId)).toEqual({
      valid: true,
      normalized: "B00000000",
      kind: "entity",
    });
  });
});

describe("regional demo identities", () => {
  it.each(["08", "17", "25", "43", "07"])(
    "offers the shared Catalan demo in province %s",
    (code) => {
      expect(SPAIN.administrativeAreas.find((area) => area.code === code)?.demo).toStrictEqual({
        dataSet: "casa-delgado-ca",
        venueName: "Can Delgado",
      });
    },
  );
  it("leaves the Madrid and other regional demos on the country default", () => {
    for (const code of ["28", "41"])
      expect(SPAIN.administrativeAreas.find((area) => area.code === code)?.demo).toBeUndefined();
  });
});

it.each(["03", "12", "46"])("selects the Valencian demo only in province %s", (code) => {
  const area = SPAIN.administrativeAreas.find((area) => area.code === code)!;
  expect(area.demo).toStrictEqual({
    dataSet: "casa-delgado-valencia",
    venueName: "Casa Delgado de l'Horta",
  });
  expect(area.defaultLocale).toBeUndefined();
  expect(area.defaultContentLocale).toBe("ca-ES-valencia");
  expect(area.fixedReceiptLocale).toBeUndefined();
});

it.each(["15", "27", "32", "36"])("selects the Galician demo only in province %s", (code) => {
  const area = SPAIN.administrativeAreas.find((area) => area.code === code)!;
  expect(area.demo).toStrictEqual({ dataSet: "casa-delgado-gl", venueName: "A Casa Delgado" });
  expect(area.defaultLocale).toBeUndefined();
  expect(area.defaultContentLocale).toBe("gl-ES");
  expect(area.fixedReceiptLocale).toBeUndefined();
});

describe("country time-zone choices", () => {
  it("lists its defaults and administrative-area suggestions explicitly", () => {
    expect(SPAIN.timeZones).toStrictEqual(["Europe/Madrid", "Atlantic/Canary"]);
    expect(SPAIN.timeZones).toContain(SPAIN.defaultTimeZone);
    for (const area of SPAIN.administrativeAreas) {
      if (area.timeZone !== undefined) expect(SPAIN.timeZones).toContain(area.timeZone);
    }
  });
});

it("supplies Galician names for French, English and German", () => {
  expect(SPAIN.contentLanguageNames).toMatchObject({
    fr: { gl: "francés" },
    en: { gl: "inglés" },
    de: { gl: "alemán" },
  });
});

it("distinguishes Valencian from Catalan in Basque", () => {
  expect(SPAIN.contentLanguageNames).toMatchObject({
    ca: { eu: "katalana" },
    "ca-ES-valencia": { eu: "valentziera" },
    de: { eu: "alemana" },
  });
});
