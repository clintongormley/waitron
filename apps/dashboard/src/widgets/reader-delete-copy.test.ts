import { afterEach, describe, expect, it } from "vitest";
import type { DeleteImpact, DeleteImpactItem, DeleteImpactRefusal } from "@waitron/shared";
import { regionalDashboardCatalogues } from "../i18n/strings.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { readerDeleteCopy } from "./reader-delete-copy.js";

const before = currentLocale();
afterEach(() => setLocale(before));

const providerName = (id: string): string => (id === "sumup" ? "SumUp" : id);
const solo = { name: "Bar Solo", provider: "sumup" };
const ana = { id: "d-ana", name: "Handheld Ana" };
const bar = { id: "d-bar", name: "Bar till" };
const waiters = { id: "dp-waiters", name: "Waiters" };
const sumup = { id: "sumup", name: "sumup" };
const item = (key: string, targets = [ana], count = targets.length): DeleteImpactItem => ({
  key,
  count,
  targets,
});

type Language = {
  locale: string;
  fixed: string[];
  paying: string;
  payingUnnamed: string;
  unknownRefusal: string;
  providerRefused: string;
  lines: [DeleteImpactItem, string][];
};

const languages: Language[] = [
  {
    locale: "en",
    fixed: [
      "Delete Bar Solo?",
      "Why it can't be removed",
      "At SumUp",
      "Where it's used now",
      "Its payment history is kept. Adding it again doesn't bring back where it was used.",
      "Delete",
      "Cancel",
      "Try again",
      "Checking what changes…",
    ],
    paying: "Payment in progress on Handheld Ana, Bar till",
    payingUnnamed: "A payment is in progress",
    unknownRefusal: "That card reader no longer exists: Handheld Ana",
    providerRefused: "SumUp didn't confirm the removal, so Bar Solo is switched off.",
    lines: [
      [item("provider_pairing", [sumup]), "It's unpaired from your SumUp account"],
      [
        item("provider_registration_kept", [sumup]),
        "SumUp isn't connected, so the reader stays registered at SumUp.",
      ],
      [item("provider_registration_stays", [sumup]), "The reader stays registered at SumUp."],
      [item("device_reader", [bar, ana]), "Chosen on 2 devices: Bar till, Handheld Ana"],
      [item("device_reader"), "Chosen on 1 device: Handheld Ana"],
      [item("device_reader_default", [bar, ana]), "Default on 2 devices: Bar till, Handheld Ana"],
      [item("device_reader_default"), "Default on 1 device: Handheld Ana"],
      [item("profile_reader", [waiters, waiters]), "In 2 profiles: Waiters, Waiters"],
      [item("profile_reader", [waiters]), "In 1 profile: Waiters"],
      [
        item("profile_reader_default", [waiters, waiters]),
        "Default of 2 profiles: Waiters, Waiters",
      ],
      [item("profile_reader_default", [waiters]), "Default of 1 profile: Waiters"],
      [item("reader_holder"), "Handheld Ana stops holding it"],
      [item("future_link", [ana, bar], 2), "Handheld Ana, Bar till (2)"],
      [item("future_count", [], 3), "(3)"],
    ],
  },
  {
    locale: "es",
    fixed: [
      "¿Eliminar Bar Solo?",
      "Por qué no se puede eliminar",
      "En SumUp",
      "Dónde se usa ahora",
      "Se conserva su historial de cobros. Si lo añades de nuevo, no vuelve a estar donde se usaba.",
      "Eliminar",
      "Cancelar",
      "Reintentar",
      "Comprobando qué cambia…",
    ],
    paying: "Cobro en curso en Handheld Ana, Bar till",
    payingUnnamed: "Hay un cobro en curso",
    unknownRefusal: "Ese lector de tarjetas ya no existe: Handheld Ana",
    providerRefused: "SumUp no confirmó la eliminación, así que Bar Solo está desactivado.",
    lines: [
      [item("provider_pairing", [sumup]), "Se desempareja de tu cuenta de SumUp"],
      [
        item("provider_registration_kept", [sumup]),
        "SumUp no está conectado, así que el lector sigue registrado en SumUp.",
      ],
      [item("provider_registration_stays", [sumup]), "El lector sigue registrado en SumUp."],
      [item("device_reader", [bar, ana]), "Elegido en 2 dispositivos: Bar till, Handheld Ana"],
      [item("device_reader"), "Elegido en 1 dispositivo: Handheld Ana"],
      [
        item("device_reader_default", [bar, ana]),
        "Predeterminado en 2 dispositivos: Bar till, Handheld Ana",
      ],
      [item("device_reader_default"), "Predeterminado en 1 dispositivo: Handheld Ana"],
      [item("profile_reader", [waiters, waiters]), "En 2 perfiles: Waiters, Waiters"],
      [item("profile_reader", [waiters]), "En 1 perfil: Waiters"],
      [
        item("profile_reader_default", [waiters, waiters]),
        "Predeterminado de 2 perfiles: Waiters, Waiters",
      ],
      [item("profile_reader_default", [waiters]), "Predeterminado de 1 perfil: Waiters"],
      [item("reader_holder"), "Handheld Ana deja de tenerlo"],
      [item("future_link", [ana, bar], 2), "Handheld Ana, Bar till (2)"],
      [item("future_count", [], 3), "(3)"],
    ],
  },
];

it.each(["ca-ES", "ca-ES-valencia"] as const)(
  "names the removal impact and refusal in %s",
  (locale) => {
    setLocale(locale);
    const words: Readonly<Record<string, string>> = {
      ...regionalDashboardCatalogues["ca-ES"],
      ...regionalDashboardCatalogues[locale],
    };
    const copy = readerDeleteCopy(solo, providerName);
    expect.soft(copy.heading).toBe("Vols eliminar Bar Solo?");
    expect.soft(copy.confirm).toBe("Elimina");
    expect
      .soft(copy.item(item("provider_pairing", [sumup])))
      .toBe(words["payments.delete_pairing"]?.replace("{provider}", "SumUp"));
    expect(copy.failure("reader.unpair_failed")).toBe(
      words["payments.remove_refused"]?.replace("{provider}", "SumUp").replace("{name}", solo.name),
    );
  },
);

describe.each(languages)("a card reader's delete dialog copy ($locale)", (language) => {
  it("words the dialog's fixed text", () => {
    setLocale(language.locale);
    const copy = readerDeleteCopy(solo, providerName);
    expect([
      copy.heading,
      copy.refusals,
      copy.ends,
      copy.removes,
      copy.note,
      copy.confirm,
      copy.cancel,
      copy.retry,
      copy.loading,
    ]).toEqual(language.fixed);
  });

  it.each(language.lines)("words %j", (each, line) => {
    setLocale(language.locale);
    expect(readerDeleteCopy(solo, providerName).item(each)).toBe(line);
  });

  it("words each refusal, naming the devices paying", () => {
    setLocale(language.locale);
    const copy = readerDeleteCopy(solo, providerName);
    expect(
      copy.refusal({
        code: "reader.payment_in_progress",
        params: { readerId: "r1" },
        targets: [ana, bar],
      }),
    ).toBe(language.paying);
    expect(
      copy.refusal({ code: "reader.payment_in_progress", params: { readerId: "r1" }, targets: [] }),
    ).toBe(language.payingUnnamed);
    expect(copy.refusal({ code: "reader.not_found", params: {}, targets: [ana] })).toBe(
      language.unknownRefusal,
    );
    expect(copy.refusal({ code: "reader.not_found", params: {}, targets: [] })).toBe(
      language.unknownRefusal.split(":")[0] + ".",
    );
  });

  it("names the provider and the reader when the provider refuses the removal, and leaves other codes to the dashboard's own words", () => {
    setLocale(language.locale);
    const copy = readerDeleteCopy(solo, providerName);
    expect(copy.failure("reader.unpair_failed")).toBe(language.providerRefused);
    expect(copy.failure("connection.failed")).toBeUndefined();
  });

  it("no line shows a key or a target's id, and no two keys share a line", () => {
    setLocale(language.locale);
    const copy = readerDeleteCopy(solo, providerName);
    const keys = [
      "provider_pairing",
      "provider_registration_kept",
      "provider_registration_stays",
      "device_reader",
      "device_reader_default",
      "profile_reader",
      "profile_reader_default",
      "reader_holder",
    ];
    const named = [{ id: "0b6e-uuid", name: "Named" }];
    const lines = [
      // A pairing's target is the provider, named by its id, never a uuid.
      ...keys.map((key) => copy.item(item(key, key.startsWith("provider_") ? [sumup] : named, 3))),
      copy.refusal({
        code: "reader.payment_in_progress",
        params: { readerId: "0b6e-uuid" },
        targets: named,
      }),
    ];
    for (const line of lines) {
      for (const key of keys) expect(line).not.toContain(key);
      expect(line).not.toContain("0b6e-uuid");
      expect(line).not.toContain("_");
      expect(line).not.toMatch(/\b(payments|reader)\.[a-z]/);
    }
    expect(new Set(lines).size).toBe(lines.length);
  });
});

it.each([
  ["en", "deleted"],
  ["es", "eliminado"],
])("marks the deleted settings owner in %s", (locale, mark) => {
  setLocale(locale);
  const line = readerDeleteCopy(solo, providerName).item({
    key: "device_reader",
    count: 1,
    targets: [{ id: "gone", name: "Terrace", deleted: true }],
  });
  expect(line).toContain(`Terrace (${mark})`);
});

describe.each([
  {
    locale: "en",
    heading: "Bar Solo is taking a payment",
    named: "It's in the middle of a payment on Handheld Ana, so it can't be removed yet.",
    unnamed: "It's in the middle of a payment, so it can't be removed yet.",
  },
  {
    locale: "es",
    heading: "Bar Solo está haciendo un cobro",
    named: "Está a mitad de un cobro en Handheld Ana, así que aún no se puede eliminar.",
    unnamed: "Está a mitad de un cobro, así que aún no se puede eliminar.",
  },
])("a card reader's delete refused by a payment ($locale)", (language) => {
  const paying = (targets = [ana]) => ({
    code: "reader.payment_in_progress",
    params: { readerId: "r1" },
    targets,
  });
  const impact = (refusals: DeleteImpactRefusal[]): DeleteImpact => ({
    target: { id: "r1", name: "Bar Solo" },
    refusals,
    ends: [],
    removes: [],
  });

  it("names the reader in the heading, with no separate name line", () => {
    setLocale(language.locale);
    expect(readerDeleteCopy(solo, providerName).nameInHeading).toBe(true);
  });

  it("when a payment is the only refusal, says which device is taking it", () => {
    setLocale(language.locale);
    expect(readerDeleteCopy(solo, providerName).refused!(impact([paying()]))).toEqual({
      heading: language.heading,
      lines: [language.named],
    });
  });

  it("when the paying device is not known, says so without naming one", () => {
    setLocale(language.locale);
    expect(readerDeleteCopy(solo, providerName).refused!(impact([paying([])]))).toEqual({
      heading: language.heading,
      lines: [language.unnamed],
    });
  });

  it("with another refusal beside the payment, leaves the dialog's list to show both", () => {
    setLocale(language.locale);
    const copy = readerDeleteCopy(solo, providerName);
    const disconnected = { code: "reader.provider_disconnected", params: {}, targets: [] };
    expect(copy.refused!(impact([paying(), disconnected]))).toBeUndefined();
    expect(copy.refused!(impact([disconnected]))).toBeUndefined();
  });
});
