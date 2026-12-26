import { afterEach, beforeEach, expect, it } from "vitest";
import {
  absenceKindName,
  absenceStatusName,
  accessRoleName,
  allergenKindName,
  allergenLabel,
  allergenName,
  allergenStateName,
  jobStatusName,
  pagePrinterChoices,
  printerChoiceDetail,
  regimeName,
  roleName,
  rolesByName,
  statusName,
  swapDirectionName,
  swapStatusName,
  transportName,
  vatKindName,
} from "./domain.js";
import { currentLocale, setLocale, t } from "./t.js";

let previousLocale: string;
beforeEach(() => {
  previousLocale = currentLocale();
  setLocale("es-ES");
});
afterEach(() => setLocale(previousLocale));

it("resolves a role token to Spanish, to English, and passes an unknown value through raw", () => {
  expect(roleName("manager", "es")).toBe("Encargado");
  expect(roleName("manager", "en")).toBe("Manager");
  expect(roleName("staff", "es")).toBe("Empleado");
  expect(roleName("supervisor", "es")).toBe("Supervisor");
  expect(roleName("admin", "es")).toBe("Administrador");
  expect(roleName("wizard", "es")).toBe("wizard");
});

it("lists the roles alphabetically by the name shown in the language asked for", () => {
  expect(rolesByName("en-GB")).toEqual(["admin", "manager", "staff", "supervisor"]);
  expect(rolesByName("es-ES")).toEqual(["admin", "staff", "manager", "supervisor"]);
  setLocale("en-GB");
  expect(rolesByName()).toEqual(["admin", "manager", "staff", "supervisor"]);
});

it("shows Basque account statuses and qualifies only same-name built-in roles", () => {
  const locale = "eu-ES";
  expect(t("person.no_access_role", locale)).toBe("Sarbide-rolik gabe");
  expect(["pending", "active", "suspended"].map((key) => statusName(key, locale))).toEqual([
    "Zain",
    "Aktibo",
    "Desgaituta",
  ]);
  expect(rolesByName(locale)).toEqual(["admin", "manager", "supervisor", "staff"]);
  for (const [builtInKey, name] of [
    ["staff", "Langilea"],
    ["supervisor", "Gainbegiralea"],
    ["manager", "Arduraduna"],
    ["admin", "Administratzailea"],
  ] as const) {
    const builtIn = { builtInKey, name: null };
    const custom = { builtInKey: null, name };
    expect(accessRoleName(builtIn, [builtIn], locale)).toBe(name);
    expect(accessRoleName(builtIn, [builtIn, custom], locale)).toBe(`${name} (integratua)`);
    expect(accessRoleName(custom, [builtIn, custom], locale)).toBe(name);
  }
});

it("shows the four built-in access-role names in Galician", () => {
  expect(["staff", "supervisor", "manager", "admin"].map((key) => roleName(key, "gl-ES"))).toEqual([
    "Persoal",
    "Supervisor",
    "Responsable",
    "Administrador",
  ]);
});

it.each([
  ["gl-ES", "Persoal", "integrado"],
  ["ca-ES", "Personal", "integrat"],
  ["ca-ES-valencia", "Personal", "integrat"],
] as const)(
  "distinguishes built-in and custom access roles with the same name in %s",
  (locale, staff, qualifier) => {
    expect(t("person.access_roles", locale)).toContain(" — ");
    const builtInStaff = { builtInKey: "staff", name: null } as const;
    const builtInManager = { builtInKey: "manager", name: null } as const;
    const customStaff = { builtInKey: null, name: staff };
    const customManager = { builtInKey: null, name: "responsable" };
    const venueRoles = [builtInStaff, builtInManager, customStaff, customManager];

    expect(accessRoleName(builtInStaff, venueRoles, locale)).toBe(`${staff} (${qualifier})`);
    expect(accessRoleName(builtInManager, venueRoles, locale)).toBe(`Responsable (${qualifier})`);
    expect(accessRoleName(customStaff, venueRoles, locale)).toBe(staff);
    expect(accessRoleName(customManager, venueRoles, locale)).toBe("responsable");
    expect(accessRoleName(builtInManager, [builtInManager, customStaff], locale)).toBe(
      "Responsable",
    );
  },
);

it("resolves a status token to Spanish and English, unknown value raw", () => {
  expect(statusName("pending", "es")).toBe("Pendiente");
  expect(statusName("active", "es")).toBe("Activo");
  expect(statusName("suspended", "es")).toBe("Deshabilitado");
  expect(statusName("suspended", "en")).toBe("Disabled");
  expect(statusName("active", "en")).toBe("Active");
  expect(statusName("frozen", "es")).toBe("frozen");
});

it("resolves an allergen-state token to Spanish and English, unknown value raw", () => {
  expect(allergenStateName("pending", "es")).toBe("Sin revisar");
  expect(allergenStateName("none", "es")).toBe("Ninguno");
  expect(allergenStateName("declared", "es")).toBe("Declarado");
  expect(allergenStateName("declared", "en")).toBe("Declared");
  expect(allergenStateName("unknown-state", "es")).toBe("unknown-state");
});

it("renders the three allergen states as DISTINCT text (never colour-only, a11y)", () => {
  // pending/none/declared must be visually and textually different so a screen reader
  // and a colour-blind operator can tell them apart without relying on colour.
  const states = new Set([
    allergenStateName("pending", "es"),
    allergenStateName("none", "es"),
    allergenStateName("declared", "es"),
  ]);
  expect(states.size).toBe(3);
});

it.each(["ca-ES", "ca-ES-valencia"])("shows the shared staff gluten label in %s", (locale) => {
  expect(allergenLabel("gluten", { kinds: ["wheat"] }, locale)).toBe(
    "Cereals que continguin gluten (Blat)",
  );
  expect(allergenName("gluten", locale)).toBe("Cereals que continguin gluten");
});

it("distinguishes unreviewed allergens from none in Basque", () => {
  expect(["pending", "none", "declared"].map((state) => allergenStateName(state, "eu-ES"))).toEqual(
    ["Berrikusi gabe", "Bat ere ez", "Adierazita"],
  );
});

it("names allergens and their kinds in the Galician editor and summary", () => {
  expect(allergenName("gluten", "gl-ES")).toBe("Cereais con glute");
  expect(allergenKindName("almonds", "gl-ES")).toBe("Améndoas");
  expect(allergenLabel("gluten", { kinds: ["barley"] }, "gl-ES")).toBe(
    "Cereais con glute (Cebada)",
  );
});

it("distinguishes unreviewed products from reviewed ones in Galician filters", () => {
  expect(["pending", "none", "declared"].map((state) => allergenStateName(state, "gl-ES"))).toEqual(
    ["Sen revisar", "Ningún", "Declarado"],
  );
});

it("uses the Valencian kind in the allergen editor", () => {
  expect(allergenKindName("almonds", "ca-ES-valencia")).toBe("Ametles");
});

it("resolves an allergen code to Spanish and English, unknown code raw", () => {
  expect(allergenName("gluten", "es")).toBe("Cereales con gluten");
  expect(allergenName("crustaceans", "es")).toBe("Crustáceos");
  expect(allergenName("nuts", "es")).toBe("Frutos de cáscara");
  expect(allergenName("sulphites", "es")).toBe("Dióxido de azufre y sulfitos");
  expect(allergenName("gluten", "en")).toBe("Cereals containing gluten");
  expect(allergenName("kryptonite", "es")).toBe("kryptonite");
});

it("names every absence kind, raw fallback for an unknown token (roster slice 2)", () => {
  expect(absenceKindName("holiday", "eu-ES")).toBe("Oporrak");
  expect(absenceKindName("holiday", "es")).toBe("Vacaciones");
  expect(absenceKindName("sick_leave", "en")).toBe("Sick leave");
  expect(absenceKindName("unknown_kind", "es")).toBe("unknown_kind");
});

it("names every absence status, raw fallback for an unknown token (staff portal)", () => {
  expect(absenceStatusName("requested", "eu-ES")).toBe("Eskatuta");
  expect(absenceStatusName("requested", "es")).toBe("Solicitada");
  expect(absenceStatusName("approved", "es")).toBe("Aprobada");
  expect(absenceStatusName("rejected", "en")).toBe("Rejected");
  expect(absenceStatusName("unknown_status", "es")).toBe("unknown_status");
});

it("names every swap status, raw fallback for an unknown token (staff portal)", () => {
  expect(swapStatusName("requested", "es")).toBe("Solicitado");
  expect(swapStatusName("accepted", "eu-ES")).toBe("Lankideak onartuta");
  expect(swapStatusName("accepted", "es")).toBe("Aceptado");
  expect(swapStatusName("approved", "eu-ES")).toBe("Onartuta");
  expect(swapStatusName("approved", "es")).toBe("Aprobado");
  expect(swapStatusName("rejected", "en")).toBe("Rejected");
  expect(swapStatusName("unknown_status", "es")).toBe("unknown_status");
});

it("names both swap directions, raw fallback for an unknown token (staff portal)", () => {
  expect(swapDirectionName("offered_to_me", "eu-ES")).toBe("Niri eskainita");
  expect(swapDirectionName("offered_to_me", "es")).toBe("Me lo ofrecen");
  expect(swapDirectionName("requested_by_me", "eu-ES")).toBe("Nik eskatuta");
  expect(swapDirectionName("requested_by_me", "es")).toBe("Lo pido yo");
  expect(swapDirectionName("offered_to_me", "en")).toBe("Offered to me");
  expect(swapDirectionName("sideways", "es")).toBe("sideways");
});

it("passes a prototype-chain token (toString/constructor) through raw, never undefined", () => {
  expect(roleName("toString", "es")).toBe("toString");
  expect(allergenName("constructor", "es")).toBe("constructor");
});

it("falls back to English for a known value in an unknown language", () => {
  expect(roleName("manager", "fr")).toBe("Manager");
  expect(allergenName("milk", "fr")).toBe("Milk");
});

it("resolves a purchase-regime token to Spanish and English, unknown value raw", () => {
  expect(regimeName("general", "es")).toBe("Régimen general");
  expect(regimeName("equivalence_surcharge", "es")).toBe("Recargo de equivalencia");
  expect(regimeName("general", "en")).toBe("General regime");
  expect(regimeName("equivalence_surcharge", "en")).toBe("Equivalence surcharge");
  expect(regimeName("simplified", "es")).toBe("simplified");
});

it("resolves a printer-transport token to Spanish and English, unknown value raw", () => {
  expect(transportName("network_tcp", "es")).toBe("Red (TCP)");
  expect(transportName("cloud_poll", "es")).toBe("Sondeo en la nube");
  expect(transportName("usb", "es")).toBe("USB");
  expect(transportName("network_tcp", "en")).toBe("Network (TCP)");
  expect(transportName("serial", "es")).toBe("serial");
});

it("resolves a print-job-status token to Spanish and English, unknown value raw", () => {
  expect(jobStatusName("queued", "es")).toBe("En cola");
  expect(jobStatusName("printing", "es")).toBe("Imprimiendo");
  expect(jobStatusName("done", "es")).toBe("Hecho");
  expect(jobStatusName("failed", "es")).toBe("Fallido");
  expect(jobStatusName("failed", "en")).toBe("Failed");
  expect(jobStatusName("paused", "es")).toBe("paused");
});

it("names a printer’s network connection in Galician", () => {
  expect(transportName("network_tcp", "gl-ES")).toBe("Rede (TCP)");
  expect(transportName("cloud_poll", "gl-ES")).toBe("Consulta na nube");
});

it.each([
  ["queued", "En cola"],
  ["printing", "Imprimindo"],
  ["held", "En espera"],
  ["done", "Feito"],
  ["failed", "Fallou"],
] as const)("names the %s print job status in Galician", (status, wording) => {
  expect(jobStatusName(status, "gl-ES")).toBe(wording);
});

it.each([
  ["ca-ES", "Pot haver-se imprès"],
  ["ca-ES-valencia", "Pot haver-se imprés"],
  ["gl-ES", "Pode que se imprimise"],
  ["eu-ES", "Baliteke inprimatu izana"],
] as const)("names an uncertain print outcome in %s", (locale, wording) => {
  expect(jobStatusName("unknown", locale)).toBe(wording);
});

it("resolves a purchase-VAT-kind token to Spanish and English, unknown value raw", () => {
  expect(vatKindName("ordinary", "es")).toBe("Corriente");
  expect(vatKindName("capital", "es")).toBe("Bien de inversión");
  expect(vatKindName("ordinary", "en")).toBe("Ordinary");
  expect(vatKindName("capital", "en")).toBe("Capital goods");
  expect(vatKindName("import", "es")).toBe("import");
});

it("strips a region subtag before the language lookup", () => {
  expect(roleName("admin", "es-ES")).toBe("Administrador");
});

it("defaults to the active locale when none is passed", () => {
  expect(roleName("manager")).toBe("Encargado");
  expect(statusName("active")).toBe("Activo");
  expect(allergenStateName("none")).toBe("Ninguno");
  expect(allergenName("eggs")).toBe("Huevos");
  setLocale("en");
  expect(roleName("manager")).toBe("Manager");
});

it("names unreviewed allergen filters without changing generic Pending status", () => {
  expect(allergenStateName("pending", "en")).toBe("Not reviewed");
  expect(statusName("pending", "en")).toBe("Pending");
});

it("lists office printers by plain name with their page size, A4 or Letter", () => {
  const office = { id: "pg1", name: "Office", active: true, media: "iso_a4_210x297mm" } as const;
  const letter = {
    id: "pg2",
    name: "Back office",
    active: false,
    media: "na_letter_8.5x11in",
  } as const;
  expect(pagePrinterChoices([office, letter])).toEqual([
    { id: "pg1", name: "Office", active: true, paperWidth: "a4" },
    { id: "pg2", name: "Back office", active: false, paperWidth: "letter" },
  ]);
});

it("words a device's printer choice: its paper, then switched off or busy", () => {
  setLocale("en");
  expect(printerChoiceDetail({ paperWidth: "80mm", active: true })).toBe("80 mm");
  expect(printerChoiceDetail({ paperWidth: "58mm", active: false })).toBe("58 mm · switched off");
  expect(printerChoiceDetail({ paperWidth: "80mm", active: true }, { busy: true })).toBe(
    "80 mm · busy",
  );
  expect(printerChoiceDetail({ paperWidth: "80mm", active: false }, { busy: true })).toBe(
    "80 mm · switched off",
  );
  expect(printerChoiceDetail({ paperWidth: "letter", active: true })).toBe("Letter");
  setLocale("es-ES");
  expect(printerChoiceDetail({ paperWidth: "a4", active: false })).toBe("A4 · desactivada");
});

it.each(["ca-ES", "ca-ES-valencia"])("names purchase regimes and VAT kinds in %s", (locale) => {
  expect(regimeName("general", locale)).toBe("Règim general");
  expect(regimeName("equivalence_surcharge", locale)).toBe("Recàrrec d’equivalència");
  expect(vatKindName("ordinary", locale)).toBe("Corrent");
  expect(vatKindName("capital", locale)).toBe("Bé d’inversió");
});

it("names printer connections and queue states in Basque", () => {
  expect(transportName("network_tcp", "eu-ES")).toBe("Sarea (TCP)");
  expect(transportName("cloud_poll", "eu-ES")).toBe("Hodeiko kontsulta");
  expect(jobStatusName("queued", "eu-ES")).toBe("Ilaran");
  expect(jobStatusName("printing", "eu-ES")).toBe("Inprimatzen");
  expect(jobStatusName("held", "eu-ES")).toBe("Zain");
  expect(jobStatusName("done", "eu-ES")).toBe("Eginda");
  expect(jobStatusName("failed", "eu-ES")).toBe("Huts egin du");
});

it("names purchase tax regimes and VAT line types in the Basque preview", () => {
  expect(regimeName("general", "eu-ES")).toBe("Araubide orokorra");
  expect(regimeName("equivalence_surcharge", "eu-ES")).toBe("Baliokidetasun-errekargua");
  expect(vatKindName("ordinary", "eu-ES")).toBe("Eragiketa arrunta");
  expect(vatKindName("capital", "eu-ES")).toBe("Inbertsio-ondasuna");
});
