import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { DeleteImpact, DeleteImpactItem } from "@waitron/shared";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { deleteAgentCopy, printerDeleteCopy } from "./printer-delete-copy.js";

const before = currentLocale();
afterEach(() => setLocale(before));

const clint = { id: "d-clint", name: "Clint" };
const handheld = { id: "p-handheld", name: "Handheld" };
const bar = { id: "d-bar", name: "Bar" };
const pass = { id: "d-pass", name: "Pass" };
const inactive = { id: "d-old", name: "Old till", deleted: true };
const item = (key: string, targets = [clint], count = targets.length): DeleteImpactItem => ({
  key,
  count,
  targets,
});
const impact = (removes: DeleteImpactItem[] = [], ends: DeleteImpactItem[] = []): DeleteImpact => ({
  target: { id: "p1", name: "BlueTooth Printer" },
  refusals: [],
  removes,
  ends,
});

describe("printer delete confirmation", () => {
  it.each([
    [
      "en",
      "Delete BlueTooth Printer?",
      "It will be unpaired, and removed from Clint and the Handheld profile.",
    ],
    [
      "es",
      "¿Eliminar BlueTooth Printer?",
      "Se desvinculará y se quitará de Clint y del perfil Handheld.",
    ],
  ])(
    "names the printer and each affected device and profile once in %s",
    (locale, heading, sentence) => {
      setLocale(locale);
      const copy = printerDeleteCopy("BlueTooth Printer", true);
      expect(copy.heading).toBe(heading);
      expect(
        copy.summary(
          impact([
            item("device_receipt"),
            item("device_cash_drawer_default"),
            item("profile_receipt", [handheld]),
            item("profile_receipt_default", [handheld]),
          ]),
        ),
      ).toEqual({ sentence, ends: [] });
    },
  );

  it.each([
    [[clint, bar, pass, inactive], "It will be removed from Clint, Bar, and Pass."],
    [
      [clint, bar, pass, { id: "d-office", name: "Office" }, inactive],
      "It will be removed from 4 devices.",
    ],
  ] as const)(
    "names up to three active A4 device assignments, then counts them",
    (targets, sentence) => {
      setLocale("en");
      const affected = impact([item("device_invoice", [...targets])]);
      expect(printerDeleteCopy("Office").summary(affected).sentence).toBe(sentence);
    },
  );

  it.each([
    [false, ""],
    [true, "It will be unpaired."],
  ])(
    "has no assignments to name when every assigned device is switched off",
    (bluetooth, sentence) => {
      setLocale("en");
      expect(
        printerDeleteCopy("Receipt", bluetooth).summary(
          impact([item("device_receipt", [inactive])]),
        ),
      ).toEqual({ sentence, ends: [] });
    },
  );

  const venueSentence = () =>
    printerDeleteCopy("Counter").summary(impact([item("venue_printers", [], 1)])).sentence;

  it("names the venue's printer choices in English", () => {
    setLocale("en-GB");
    expect(venueSentence()).toBe("It will be removed from the venue’s printer settings.");
  });

  it.each(["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"])(
    "names the venue's printer choices in %s, in that language's words",
    (locale) => {
      setLocale("en-GB");
      const english = venueSentence();
      setLocale(locale);
      const words = t("printers.delete_venue_printers");
      expect(venueSentence()).toBe(t("printers.delete_remove").replace("{targets}", words));
      expect(venueSentence()).not.toBe(english);
      expect(words).not.toBe("the venue’s printer settings");
    },
  );

  it("names the venue's printer choices once, after the devices", () => {
    setLocale("en");
    expect(
      printerDeleteCopy("Counter").summary(
        impact([item("device_receipt"), item("venue_printers", [], 1)]),
      ).sentence,
    ).toBe("It will be removed from Clint and the venue’s printer settings.");
  });

  const departmentSentence = () =>
    printerDeleteCopy("Counter").summary(
      impact([item("department_printers", [{ id: "dep-terrace", name: "Terrace" }])]),
    ).sentence;

  it("names the departments whose receipt printer it is in English", () => {
    setLocale("en-GB");
    expect(departmentSentence()).toBe("It will be removed from the Terrace department.");
  });

  it.each(["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"])(
    "names the departments whose receipt printer it is in %s, in that language's words",
    (locale) => {
      setLocale(locale);
      const words = t("printers.delete_department_name").replace("{name}", "Terrace");
      expect(departmentSentence()).toBe(t("printers.delete_remove").replace("{targets}", words));
      expect(words).not.toBe("the Terrace department");
      expect(departmentSentence()).not.toMatch(/\bde el\b/);
    },
  );

  it("names the holder of a portable printer without calling it work that ends", () => {
    setLocale("en");
    expect(printerDeleteCopy("Portable").summary(impact([], [item("portable_holder")]))).toEqual({
      sentence: "It will be removed from Clint.",
      ends: [],
    });
  });

  it.each([
    [[item("print_jobs", [], 3), item("invoice_receipts", [], 1)], "3 pending print jobs"],
    [[item("print_jobs", [], 0), item("invoice_receipts", [], 1)], "1 unprinted invoice receipt"],
    [[item("print_jobs", [], 2)], "2 pending print jobs"],
  ])("shows one work line for the jobs the printer will stop", (jobs, line) => {
    setLocale("en");
    expect(printerDeleteCopy("Office").summary(impact([], jobs)).ends).toEqual([line]);
  });

  it("words a refusal with the code's message and any named targets", () => {
    setLocale("en");
    const copy = printerDeleteCopy("Receipt");
    expect(copy.refusal({ code: "printer.not_found", params: {}, targets: [clint, bar] })).toBe(
      "That printer no longer exists: Clint, Bar",
    );
    expect(copy.refusal({ code: "printer.not_found", params: {}, targets: [] })).toBe(
      "That printer no longer exists.",
    );
  });
});

it("closes a print agent's delete with its hint as a plain note", () => {
  setLocale("en-GB");
  const copy = deleteAgentCopy("Back office");
  expect(copy.note).toBe(t("printers.delete_agent_hint"));
  expect(copy.irreversible).toBeUndefined();
});

it.each([
  ["en-GB", "Delete Back office?"],
  ["es-ES", "¿Eliminar Back office?"],
  ["ca-ES", "Vols eliminar Back office?"],
  ["ca-ES-valencia", "Vols eliminar Back office?"],
])(
  "asks the question naming the print agent, with no separate name line, in %s",
  (locale, heading) => {
    setLocale(locale);
    const copy = deleteAgentCopy("Back office");
    expect(copy.heading).toBe(heading);
    expect(copy.nameInHeading).toBe(true);
  },
);

it.each([
  ["gl-ES", "Retirarase de Barra e de Terraza."],
  ["eu-ES", "Hemendik kenduko da: Barra eta Terraza."],
])("joins the affected devices in a browser without %s list data", (locale, sentence) => {
  onTestFinished(() => void vi.unstubAllGlobals());
  const Native = Intl.ListFormat;
  const ListFormat = class extends Native {
    constructor(locale: string, options?: Intl.ListFormatOptions) {
      super(/^(gl|eu)/.test(locale) ? "en-GB" : locale, options);
    }
    static override supportedLocalesOf(): string[] {
      return [];
    }
  };
  vi.stubGlobal("Intl", Object.create(Intl, { ListFormat: { value: ListFormat } }));
  setLocale(locale);
  const affected = impact([
    item("device_receipt", [
      { id: "d1", name: "Barra" },
      { id: "d2", name: "Terraza" },
    ]),
  ]);
  expect(printerDeleteCopy("Epson").summary(affected).sentence).toBe(sentence);
});
