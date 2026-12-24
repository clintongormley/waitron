import { afterEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { ConfigurationPreview } from "../api/client.js";
import { SetupConfigurationPreviewScreen } from "./configuration-preview-screen.js";

afterEach(cleanupWidgets);

const preview: ConfigurationPreview = {
  venue: {
    country: "ES",
    taxId: "B12345678",
    legalName: "Prepared SL",
    taxpayerDomicile: "Tax Road 8, 28001 Madrid",
    name: "Prepared",
    invoiceLocales: ["es-ES"],
    fiscalTerritory: "ES-common",
    addressLine1: "Street 1",
    addressLine2: null,
    postalCode: "28001",
    city: "Madrid",
    province: "Madrid",
    timeZone: "Europe/Madrid",
    dayCutover: "06:00",
    seriesCode: "F",
    fullSeriesCode: "FF",
    correctiveSeriesCode: "R",
    fullCorrectiveSeriesCode: "FR",
  },
  modules: ["core", "identity", "menu", "adjustments"],
  stationsWithoutOutput: [],
  reconnectModules: ["core"],
};
const terms = (el: SetupConfigurationPreviewScreen, selector: string) =>
  [...el.shadowRoot!.querySelectorAll(selector)].map((node) => node.textContent);
const headings = (el: SetupConfigurationPreviewScreen) => terms(el, "h2");
const reconnectLine = (el: SetupConfigurationPreviewScreen) =>
  el.shadowRoot!.querySelector("[data-test=reconnect]")?.textContent?.trim();

describe("SetupConfigurationPreviewScreen", () => {
  it("shows what each part copies in operator words, what to reconnect and what is not copied", async () => {
    const { el } = await mountWidget<SetupConfigurationPreviewScreen>(
      "setup-configuration-preview-screen",
      { preview },
    );
    expect(el.shadowRoot!.textContent).toContain("Prepared SL");
    expect(terms(el, "li")).toEqual([
      "Menus, products, courses, prep stations, floor plans, printers, device profiles and appearance",
      "Users, access roles and staff roles",
      "Sections, extras, options and units",
      "Cancellations and discounts",
    ]);
    expect(reconnectLine(el)).toBe("Printers");
    expect(el.shadowRoot!.textContent).not.toMatch(/\bcore\b|identity|persons|print_agents/);
    expect(el.shadowRoot!.textContent).toContain("Sales and fiscal records are not copied.");
    const size = (token: string) => {
      const probe = document.createElement("span");
      probe.style.fontSize = `var(${token})`;
      el.shadowRoot!.append(probe);
      const value = getComputedStyle(probe).fontSize;
      probe.remove();
      return value;
    };
    const title = el.shadowRoot!.querySelector("h1");
    expect(title).not.toBeNull();
    expect(getComputedStyle(title!).fontSize).toBe(size("--wt-font-size-xl"));
    const sections = el.shadowRoot!.querySelectorAll("h2");
    expect(sections.length).toBeGreaterThan(0);
    for (const heading of sections)
      expect(getComputedStyle(heading).fontSize).toBe(size("--wt-font-size-lg"));
  });

  it("shows a part this page has no words for by the name the server sent", async () => {
    const unknown = ["newer-part", "__proto__", "constructor", "toString"];
    const { el } = await mountWidget<SetupConfigurationPreviewScreen>(
      "setup-configuration-preview-screen",
      {
        preview: {
          ...preview,
          modules: unknown,
          stationsWithoutOutput: [],
          reconnectModules: unknown,
        },
      },
    );
    expect(terms(el, "li")).toEqual(unknown);
    expect(reconnectLine(el)).toBe("newer-part, __proto__, constructor, toString");
  });

  it("offers the export's own taxpayer by legal name and tax ID, beside a new one", async () => {
    const { el } = await mountWidget<SetupConfigurationPreviewScreen>(
      "setup-configuration-preview-screen",
      { preview },
    );
    expect(el.shadowRoot!.querySelector("h2[data-test=choice-heading]")?.textContent).toBe(
      "Whose restaurant is this?",
    );
    const same = el.shadowRoot!.querySelector<HTMLElement>("wt-choice-row[data-test=same-tax-id]")!;
    expect(same.getAttribute("heading")).toBe("Same tax ID");
    expect(same.textContent).toBe("Prepared SL (B12345678)");
    const fresh = el.shadowRoot!.querySelector<HTMLElement>("wt-choice-row[data-test=new-tax-id]")!;
    expect(fresh.getAttribute("heading")).toBe("New tax ID");
    expect(fresh.textContent).toBe("A new owner or company. You'll enter its details.");
    expect(el.shadowRoot!.querySelector("[data-test=continue]")).toBeNull();
  });

  it.each([
    ["same-tax-id", false],
    ["new-tax-id", true],
  ])("answers the taxpayer question when %s is clicked", async (row, newTaxpayer) => {
    const { el, host } = await mountWidget<SetupConfigurationPreviewScreen>(
      "setup-configuration-preview-screen",
      { preview },
    );
    const chosen = vi.fn();
    const goto = vi.fn();
    host.addEventListener("taxpayer-chosen", chosen);
    host.addEventListener("setup-goto", goto);
    el.shadowRoot!.querySelector<HTMLElement>(`wt-choice-row[data-test=${row}]`)!.click();
    expect(chosen.mock.calls.map(([event]) => (event as CustomEvent).detail)).toEqual([
      { newTaxpayer },
    ]);
    expect(goto).not.toHaveBeenCalled();
  });

  it("sits directly on the wizard's page rather than in a card of its own", async () => {
    // The page paints the same surface a raised card does, so a screen-wide card inside it shows
    // only as a border and a shadow on an identical background.
    const { el } = await mountWidget<SetupConfigurationPreviewScreen>(
      "setup-configuration-preview-screen",
      { preview },
    );
    expect(el.shadowRoot!.querySelector("wt-card")).toBeNull();
    expect(el.shadowRoot!.querySelector("h1")?.textContent).toBe("Review configuration");
  });

  it("shows the same review when the export's address fields are empty", async () => {
    const populated = await mountWidget<SetupConfigurationPreviewScreen>(
      "setup-configuration-preview-screen",
      { preview },
    );
    const expected = populated.el.shadowRoot!.textContent;
    const { el } = await mountWidget<SetupConfigurationPreviewScreen>(
      "setup-configuration-preview-screen",
      {
        preview: {
          ...preview,
          venue: {
            ...preview.venue,
            addressLine1: null,
            postalCode: null,
            city: null,
            province: null,
          },
        },
      },
    );
    expect(el.shadowRoot!.textContent).toBe(expected);
    expect(el.shadowRoot!.textContent).toContain("Prepared SL (B12345678)");
    expect(reconnectLine(el)).toBe("Printers");
    expect(el.shadowRoot!.textContent).not.toContain("null");
  });

  const stations = [{ name: "Bar", printers: ["Window"], demo: false }];
  it.each([
    ["shows no reconnect section when nothing needs it", [], [], undefined],
    [
      "shows the stations straight under the heading when no module needs reconnecting",
      stations,
      [],
      ["Reconnect after setup", "Stations left without a printer or screen", "Bar: used Window"],
    ],
    [
      "shows the modules and then the stations when both need work",
      stations,
      ["core"],
      [
        "Reconnect after setup",
        "Printers",
        "Stations left without a printer or screen",
        "Bar: used Window",
      ],
    ],
  ])("%s", async (_name, stationsWithoutOutput, reconnectModules, section) => {
    const { el } = await mountWidget<SetupConfigurationPreviewScreen>(
      "setup-configuration-preview-screen",
      { preview: { ...preview, stationsWithoutOutput, reconnectModules } },
    );
    const lines = terms(el, "h2, p, li").map((line) => line?.trim());
    const start = lines.indexOf("Reconnect after setup");
    const end = lines.indexOf("Whose restaurant is this?");
    expect(start === -1 ? undefined : lines.slice(start, end)).toEqual(section);
    expect(headings(el)).toEqual([
      "Configuration to copy",
      ...(section === undefined ? [] : ["Reconnect after setup"]),
      "Whose restaurant is this?",
    ]);
    expect(lines).not.toContain("");
  });

  it("steps back to the live source choice", async () => {
    const { el, host } = await mountWidget<SetupConfigurationPreviewScreen>(
      "setup-configuration-preview-screen",
      { preview },
    );
    const goto = vi.fn();
    host.addEventListener("setup-goto", goto);
    el.shadowRoot!.querySelector<HTMLElement>(".actions wt-button[variant=ghost]")!.click();
    expect(goto.mock.calls.map(([event]) => (event as CustomEvent).detail.screen)).toEqual([
      "live-source",
    ]);
  });
});

describe("SetupConfigurationPreviewScreen in Spanish", () => {
  afterEach(() => setLocale("en-GB"));

  it("describes the copy in Spanish", async () => {
    setLocale("es-ES");
    const { el } = await mountWidget<SetupConfigurationPreviewScreen>(
      "setup-configuration-preview-screen",
      { preview: { ...preview, stationsWithoutOutput: [], reconnectModules: [] } },
    );
    expect(el.shadowRoot!.querySelector("h1")?.textContent).toBe("Revisar la configuración");
    expect(headings(el)).toEqual(["Configuración que se copia", "¿De quién es este restaurante?"]);
    expect(
      el.shadowRoot!.querySelector("wt-choice-row[data-test=same-tax-id]")?.getAttribute("heading"),
    ).toBe("Mismo NIF");
    expect(
      el.shadowRoot!.querySelector("wt-choice-row[data-test=new-tax-id]")?.getAttribute("heading"),
    ).toBe("NIF nuevo");
    expect(terms(el, "li")).toEqual([
      "Cartas, productos, orden de platos, estaciones de preparación, planos de sala, impresoras, perfiles de dispositivo y apariencia",
      "Usuarios, roles de acceso y roles de personal",
      "Secciones, extras, opciones y unidades",
      "Cancelaciones y descuentos",
    ]);
  });

  it("names what to reconnect in Spanish", async () => {
    setLocale("es-ES");
    const { el } = await mountWidget<SetupConfigurationPreviewScreen>(
      "setup-configuration-preview-screen",
      { preview },
    );
    expect(reconnectLine(el)).toBe("Impresoras");
  });

  it("switches language live", async () => {
    const { el } = await mountWidget<SetupConfigurationPreviewScreen>(
      "setup-configuration-preview-screen",
      { preview },
    );
    setLocale("es-ES");
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("h1")?.textContent).toBe("Revisar la configuración");
  });
});

it("lists stations separately from the modules when reconnecting", async () => {
  setLocale("en-GB");
  const { el } = await mountWidget<SetupConfigurationPreviewScreen>(
    "setup-configuration-preview-screen",
    {
      preview: {
        ...preview,
        stationsWithoutOutput: [
          { name: "Bar", printers: ["Window"], demo: false },
          { name: "Grill", printers: [], demo: true },
          { name: "Cold", printers: [], demo: false },
        ],
      },
    },
  );
  expect(terms(el, "[data-test=stations] li")).toEqual([
    "Bar: used Window",
    "Grill: used the demo printer, for practice only",
    "Cold",
  ]);
  expect(el.shadowRoot!.textContent).toContain("Stations left without a printer or screen");
});
