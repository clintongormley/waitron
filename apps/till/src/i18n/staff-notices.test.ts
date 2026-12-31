import { afterEach, describe, expect, it } from "vitest";
import { staffNoticeText } from "./staff-notices.js";
import { basqueRecovery } from "./strings/recovery.js";
import { en, es } from "./strings.js";
import { clockTime, setLocale } from "./t.js";

afterEach(() => {
  setLocale("en-GB");
});

const LANGUAGES = [
  ["en-GB", en],
  ["es-ES", es],
] as const;

const TICKET_FAILED = {
  "en-GB": { main: "Printer “Kitchen” could not print a ticket", hint: "" },
  "es-ES": { main: "Impresora «Cocina» no pudo imprimir un ticket", hint: "" },
} as const;

it.each([
  ["en-GB", "This restaurant now sells on another box"],
  ["es-ES", "Este restaurante ya vende en otro servidor"],
  ["ca-ES", "Aquest restaurant ja ven en un altre servidor"],
  ["ca-ES-valencia", "Este restaurant ja ven en un altre servidor"],
  ["gl-ES", "Este restaurante xa vende noutro servidor"],
])("says in %s that the restaurant sells on another box, with no hint", (locale, main) => {
  setLocale(locale);
  expect(staffNoticeText({ code: "venue.sells_elsewhere", params: {} }, true)).toEqual({
    main,
    hint: "",
  });
});

describe.each(LANGUAGES)("staffNoticeText in %s", (locale, words) => {
  it("words a full disk with its own words and the tell-a-manager hint", () => {
    setLocale(locale);
    expect(staffNoticeText({ code: "storage.disk_full", params: {} })).toEqual({
      main: words["staff_notice.storage.disk_full"],
      hint: words["staff_notice.tell_manager"],
    });
  });

  it.each(["clock.unusable", "storage.space_low", "clock.check_time"])(
    "words %s without a hint",
    (code) => {
      setLocale(locale);
      expect(staffNoticeText({ code, params: {} })).toEqual({
        main: words[`staff_notice.${code}` as keyof typeof words],
        hint: "",
      });
    },
  );

  it("words the check-the-time marker with its own words", () => {
    setLocale(locale);
    expect(staffNoticeText({ code: "clock.check_time", params: {} }).main).toBe(
      words["staff_notice.clock.check_time"],
    );
  });

  it("says this device's own time is wrong", () => {
    setLocale(locale);
    expect(staffNoticeText({ code: "clock.device_wrong", params: {} }, true)).toEqual(
      locale === "en-GB"
        ? {
            main: "This device's time is wrong",
            hint: "",
          }
        : {
            main: "La hora de este dispositivo es incorrecta",
            hint: "",
          },
    );
  });

  it.each([
    {},
    { agreed: 2, cause: "start" },
    { agreed: -1, cause: "start" },
    { agreed: 0.5, cause: "start" },
    { agreed: "1", cause: "start" },
  ])("words the waiting start as unknown when its count is %o", (params) => {
    setLocale(locale);
    expect(staffNoticeText({ code: "clock.unconfirmed", params }).main).toBe(
      words["staff_notice.unknown"],
    );
  });

  it.each([
    ["start", "staff_notice.clock.unconfirmed"],
    ["clock_jumped", "staff_notice.clock.unconfirmed_jumped"],
    ["future_date_refused", "staff_notice.clock.unconfirmed_future_date"],
    ["identity_change", "staff_notice.clock.unconfirmed_identity_change"],
  ] as const)("words the wait by its cause %s, with its count", (cause, key) => {
    setLocale(locale);
    expect(staffNoticeText({ code: "clock.unconfirmed", params: { agreed: 1, cause } })).toEqual({
      main: words[key].replace("{agreed}", "1"),
      hint: "",
    });
  });

  it("words a wait after a future-date refusal with no device count, and Check the time", () => {
    setLocale(locale);
    const notice = {
      code: "clock.unconfirmed",
      params: { agreed: 1, cause: "future_date_refused" },
    };
    expect(staffNoticeText(notice, true)).toEqual({
      main: {
        "en-GB":
          "The tax agency refused a sale because the box's date was ahead. Payments wait until someone checks the time.",
        "es-ES":
          "Hacienda rechazó una venta porque la fecha del servidor iba adelantada. Los cobros esperan hasta que alguien compruebe la hora.",
      }[locale],
      hint: words["staff_notice.check_time"],
    });
  });

  it("words a wait for a new fiscal installation with no device count, and Check the time", () => {
    setLocale(locale);
    const notice = { code: "clock.unconfirmed", params: { agreed: 1, cause: "identity_change" } };
    expect(staffNoticeText(notice, true)).toEqual({
      main: {
        "en-GB":
          "Payments wait: the box must open new invoice numbering first, once its time is confirmed",
        "es-ES":
          "Los cobros esperan: el servidor debe abrir antes una numeración de facturas nueva, en cuanto se confirme su hora",
      }[locale],
      hint: words["staff_notice.check_time"],
    });
  });

  it.each([undefined, "later_cause"])("words the wait as unknown when its cause is %o", (cause) => {
    setLocale(locale);
    expect(staffNoticeText({ code: "clock.unconfirmed", params: { agreed: 1, cause } }).main).toBe(
      words["staff_notice.unknown"],
    );
  });

  it("words the unsent count with its number and the retried hint while nothing is held", () => {
    setLocale(locale);
    expect(
      staffNoticeText({ code: "fiscal.records_unsent", params: { count: 12, held: 0 } }),
    ).toEqual({
      main: words["staff_notice.fiscal.records_unsent"].replace("{n}", "12"),
      hint: words["staff_notice.retried"],
    });
  });

  it.each([
    ["positive", { count: 12, held: 1 }],
    ["missing", { count: 12 }],
    ["a string", { count: 12, held: "0" }],
  ])("says records may be held when the held count is %s", (_, params) => {
    setLocale(locale);
    expect(staffNoticeText({ code: "fiscal.records_unsent", params })).toEqual({
      main: words["staff_notice.fiscal.records_unsent"].replace("{n}", "12"),
      hint:
        locale === "en-GB"
          ? "Some records may be held for review"
          : "Puede que haya registros apartados para revisión",
    });
  });

  it("words a count of one with the singular", () => {
    setLocale(locale);
    expect(
      staffNoticeText({ code: "fiscal.records_unsent", params: { count: 1, held: 0 } }),
    ).toEqual({
      main: words["staff_notice.fiscal.records_unsent_one"],
      hint: words["staff_notice.retried"],
    });
  });

  it.each([
    ["zero", { count: 0, held: 0 }],
    ["a string", { count: "12", held: 0 }],
    ["a fraction", { count: 1.5, held: 0 }],
    ["missing", { held: 0 }],
  ])("words an unsent count that is %s as unknown", (_label, params) => {
    setLocale(locale);
    expect(staffNoticeText({ code: "fiscal.records_unsent", params })).toEqual({
      main: words["staff_notice.unknown"],
      hint: "",
    });
  });

  it("words a printer notice with the printer's name and the time its oldest ticket was sent", () => {
    setLocale(locale);
    expect(words["staff_notice.printer.jobs_waiting"]).toBeTypeOf("string");
    expect(words["staff_notice.since"]).toBeTypeOf("string");
    const since = "2026-10-23T19:16:00.000Z";
    expect(
      staffNoticeText({ code: "printer.jobs_waiting", params: { printer: "Kitchen", since } }),
    ).toEqual({
      main: words["staff_notice.printer.jobs_waiting"].replace("{printer}", "Kitchen"),
      hint: words["staff_notice.since"].replace("{time}", clockTime(Date.parse(since))),
    });
  });

  const since = "2026-10-23T19:16:00.000Z";
  it.each([
    {},
    { printer: "", since },
    { printer: "Kitchen" },
    { printer: "Kitchen", since: "not a time" },
    { printer: 7, since },
  ])("words a printer notice with %j as unknown", (params) => {
    setLocale(locale);
    expect(staffNoticeText({ code: "printer.jobs_waiting", params })).toEqual({
      main: words["staff_notice.unknown"],
      hint: "",
    });
  });

  it("keeps a printer name that looks like a replacement pattern", () => {
    setLocale(locale);
    expect(
      staffNoticeText({ code: "printer.jobs_waiting", params: { printer: "$& {time}", since } })
        .main,
    ).toContain("$& {time}");
  });

  it("words a failed ticket's notice with the printer's name", () => {
    setLocale(locale);
    const printer = locale === "es-ES" ? "Cocina" : "Kitchen";
    expect(staffNoticeText({ code: "printer.ticket_failed", params: { printer } })).toEqual(
      TICKET_FAILED[locale],
    );
  });

  it("keeps a failed ticket's printer name that looks like a replacement pattern", () => {
    setLocale(locale);
    expect(
      staffNoticeText({ code: "printer.ticket_failed", params: { printer: "$& {printer}" } }).main,
    ).toContain("$& {printer}");
  });

  it.each([{}, { printer: "" }, { printer: 7 }])(
    "words a failed ticket's notice with %j as unknown",
    (params) => {
      setLocale(locale);
      expect(staffNoticeText({ code: "printer.ticket_failed", params })).toEqual({
        main: words["staff_notice.unknown"],
        hint: "",
      });
    },
  );

  it("words a code the till does not know as unknown", () => {
    setLocale(locale);
    expect(staffNoticeText({ code: "printer.offline", params: {} })).toEqual({
      main: words["staff_notice.unknown"],
      hint: "",
    });
  });
});

describe.each(LANGUAGES)(
  "staffNoticeText while the box offers Check the time, in %s",
  (locale, words) => {
    it.each(["clock.unusable"])("gives %s the Check the time words as its hint", (code) => {
      setLocale(locale);
      expect(staffNoticeText({ code, params: {} }, true)).toEqual({
        main: words[`staff_notice.${code}` as keyof typeof words],
        hint: words["staff_notice.check_time"],
      });
    });

    it("gives the waiting start the Check the time words as its hint", () => {
      setLocale(locale);
      expect(
        staffNoticeText({ code: "clock.unconfirmed", params: { agreed: 1, cause: "start" } }, true)
          .hint,
      ).toBe(words["staff_notice.check_time"]);
    });

    it("leaves every other notice's hint as it is", () => {
      setLocale(locale);
      expect(staffNoticeText({ code: "storage.disk_full", params: {} }, true).hint).toBe(
        words["staff_notice.tell_manager"],
      );
    });
  },
);

describe.each(LANGUAGES)(
  "staffNoticeText for an invoice waiting at an office printer, in %s",
  (locale, words) => {
    const office = (params: Record<string, unknown>) =>
      staffNoticeText({ code: "invoice_delivery.office_print", params });

    it.each([{}, { printer: "" }, { printer: 3 }])(
      "words the notice as unknown when its printer is %o",
      (params) => {
        setLocale(locale);
        expect(office(params)).toEqual({
          main: words["staff_notice.unknown"],
          hint: "",
        });
      },
    );

    it("names the printer an invoice is waiting at", () => {
      setLocale(locale);
      expect(office({ printer: "Office" })).toEqual({
        main: words["staff_notice.invoice_delivery.office_print"].replace("{printer}", "Office"),
        hint: "",
      });
    });

    it("names the printer an invoice failed at", () => {
      setLocale(locale);
      expect(office({ printer: "Office", reason: "failed" })).toEqual({
        main: words["staff_notice.invoice_delivery.office_failed"].replace("{printer}", "Office"),
        hint: "",
      });
    });

    it.each(["uncertain", "uncertain_held"])(
      "says an invoice may have printed when its outcome is %s",
      (reason) => {
        setLocale(locale);
        expect(office({ printer: "Office", reason })).toEqual({
          main: words["staff_notice.invoice_delivery.office_uncertain"].replace(
            "{printer}",
            "Office",
          ),
          hint: "",
        });
      },
    );

    it("words a hold the till knows with its reason and the printer", () => {
      setLocale(locale);
      expect(office({ printer: "Office", hold: "paper_jam" })).toEqual({
        main: words["staff_notice.invoice_delivery.office_held"],
        hint: words["invoice.office_hold"]
          .replace("{reason}", words["invoice.delivery_hold_paper_jam"])
          .replace("{printer}", "Office"),
      });
    });

    it("words a hold the till does not know without a reason", () => {
      setLocale(locale);
      expect(office({ printer: "Office", hold: "on_fire" })).toEqual({
        main: words["staff_notice.invoice_delivery.office_held"],
        hint: words["invoice.delivery_held_no_reason"],
      });
    });
  },
);

it("names the printer that could not print a ticket in Galician", () => {
  setLocale("gl-ES");
  expect(staffNoticeText({ code: "printer.ticket_failed", params: { printer: "Cociña" } })).toEqual(
    {
      main: "A impresora «Cociña» non puido imprimir un tícket",
      hint: "",
    },
  );
});

it("distinguishes one unsent sale from several in Galician", () => {
  setLocale("gl-ES");
  expect(staffNoticeText({ code: "fiscal.records_unsent", params: { count: 1, held: 0 } })).toEqual(
    {
      main: "1 venda pendente de enviar á Axencia Tributaria",
      hint: "Téntase de novo automaticamente",
    },
  );
  expect(
    staffNoticeText({ code: "fiscal.records_unsent", params: { count: 12, held: 1 } }),
  ).toEqual({
    main: "12 vendas pendentes de enviar á Axencia Tributaria",
    hint: "Pode haber rexistros retidos para revisión",
  });
});

it.each([
  ["ca-ES", "La impressora «Cuina» no ha pogut imprimir un tiquet"],
  ["ca-ES-valencia", "La impressora «Cuina» no ha pogut imprimir un tiquet"],
] as const)("keeps the printer name in the ticket failure in %s", (locale, main) => {
  setLocale(locale);
  expect(staffNoticeText({ code: "printer.ticket_failed", params: { printer: "Cuina" } })).toEqual({
    main,
    hint: "",
  });
  expect(staffNoticeText({ code: "storage.disk_full", params: {} }).hint).toBe(
    "Avisa un responsable",
  );
});

it.each(["ca-ES", "ca-ES-valencia"])("names invoices in the numbering wait in %s", (locale) => {
  setLocale(locale);
  expect(
    staffNoticeText({ code: "clock.unconfirmed", params: { agreed: 1, cause: "identity_change" } })
      .main,
  ).toContain("numeració de factures");
});

it("names the bill, unanswered card and actual amount still owed or overpaid", () => {
  setLocale("en-GB");
  const params = { bill: "S/101", amount: "60.00", difference: "20.00" };
  expect(staffNoticeText({ code: "card.not_charged", params }).main).toBe(
    "S/101 · The €60.00 card payment was not charged. €20.00 is still owed.",
  );
  expect(staffNoticeText({ code: "card.overpaid", params }).main).toBe(
    "S/101 · Overpaid by €20.00.",
  );
});

it("names the box in the Basque clock notice", () => {
  setLocale("eu-ES");
  expect(staffNoticeText({ code: "clock.check_time", params: {} })).toEqual({
    main: basqueRecovery["staff_notice.clock.check_time"],
    hint: "",
  });
});

it("names the station with no output", () => {
  setLocale("en-GB");
  expect(staffNoticeText({ code: "station.no_output", params: { station: "Bar" } })).toEqual({
    main: "Bar has no printer or station screen in use",
    hint: "",
  });
});

it("still says a notice is there when it leaves out the bill, station or parts it is about", () => {
  setLocale("en-GB");
  const main = (code: string) => staffNoticeText({ code, params: {} }).main;
  expect(main("card.not_charged")).toBe(en["staff_notice.unknown"]);
  expect(main("station.no_output")).toBe(en["staff_notice.unknown"]);
  expect(staffNoticeText({ code: "box.safe_mode", params: {} })).toEqual({
    main: en["staff_notice.box.safe_mode"],
    hint: "",
  });
});
