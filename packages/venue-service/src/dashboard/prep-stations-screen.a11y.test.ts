import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setLocale } from "@waitron/dashboard-kit";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import type { PrepStation, PrepStationsApi } from "./routing-client.js";
import type { PrepStationsScreen } from "./prep-stations-screen.js";
import "./prep-stations-screen.js";
// The screen opens on the tab its URL names, so each test starts from the page's own URL.
const startUrl = location.href;
afterEach(() => {
  cleanup();
  setLocale("en");
  history.replaceState(null, "", startUrl);
});
const empty = {
  routing: {
    periods: [],
    zones: [],
    categories: [],
    products: [],
    cells: [],
    canMakeDefault: true,
    defaultStationId: null,
    stations: [],
    stationTimes: [],
    todayEnds: { timeOfDay: "06:00", tomorrow: true },
    clockReadable: true,
  },
  stations: [],
  categories: [],
  zones: [],
  products: [],
  printers: [],
  stationPrinters: [],
  devices: [],
};
describe.each(["light", "dark"] as const)("prep stations accessibility (%s)", (theme) => {
  it.each([
    "empty",
    "station",
    "station-rest-on",
    "editor",
    "invalid",
    "grid",
    "grid-preview",
    "grid-preview-products-shown",
    "grid-refusal",
    "grid-disabled-target",
    "grid-dropped",
  ] as const)("checks %s state", async (state) => {
    setLocale("en");
    await mountThemed("<div></div>", theme);
    const el = document.createElement("dashboard-prep-stations-screen") as PrepStationsScreen;
    el.api = {
      readPassCoverage: vi.fn().mockResolvedValue([]),
      preview: vi.fn().mockResolvedValue(
        state === "grid-dropped"
          ? []
          : [
              {
                productId: "cola",
                productName: "Cola",
                zoneId: "terrace",
                zoneName: "Terrace",
                from: { kind: "station", stationId: "bar" },
                to: { kind: "no_preparation" },
              },
              {
                productId: "ice",
                productName: "Ice",
                zoneId: "terrace",
                zoneName: "Terrace",
                from: { kind: "station", stationId: "bar" },
                to: { kind: "no_preparation" },
                dish: { productId: "cola", productName: "Cola" },
              },
            ],
      ),
      setCell: vi.fn().mockRejectedValue({ code: "route.station_inactive" }),
      load: vi.fn().mockResolvedValue(
        state === "empty"
          ? empty
          : {
              ...empty,
              routing: state.startsWith("grid")
                ? {
                    ...empty.routing,
                    zones: [{ id: "terrace", name: "Terrace" }],
                    categories: [{ id: "drinks", name: "Drinks", parentId: null }],
                    products: [{ id: "cola", name: "Cola", categoryId: "drinks" }],
                    cells: [
                      {
                        row: { kind: "category", categoryId: "drinks" },
                        zoneId: null,
                        target: {
                          kind: "station",
                          stationId: state === "grid-disabled-target" ? "old" : "bar",
                        },
                      },
                    ],
                    defaultStationId: "bar",
                    stations: [
                      { id: "bar", name: "Bar", active: true },
                      { id: "old", name: "Old bar", active: false },
                    ],
                    stationTimes: [
                      {
                        stationId: "bar",
                        status: { open: true, why: "default" },
                        hours: [],
                        fallbackStationId: null,
                        today: null,
                        closedSendsTo: "bar",
                        nextTransition: null,
                      },
                    ],
                  }
                : empty.routing,
              zones: [{ id: "terrace", name: "Terrace" }],
              stations: [
                {
                  id: "bar",
                  name: "Bar",
                  active: true,
                  colour: "blue",
                  isDefault: true,
                  warmAfterMinutes: 5,
                  overdueAfterMinutes: 10,
                  forgottenAfterMinutes: 15,
                  readyWarningAfterMinutes: 3,
                  showsRestOfOrder: state === "station-rest-on",
                  printMovedSlips: true,
                  ticketGrouping: "combined",
                  printHeldWork: false,
                  waitsForPass: false,
                  bumpMode: "line",
                  changesAfterSending: "held-or-waiting",
                  whenClosedSendsTo: null,
                } satisfies PrepStation,
              ],
            },
      ),
    } as unknown as PrepStationsApi;
    host.append(el);
    await new Promise((r) => setTimeout(r, 0));
    await el.updateComplete;
    if (state === "station" || state === "station-rest-on") {
      const table = el
        .shadowRoot!.querySelector("prep-station-table")!
        .shadowRoot!.querySelector("wt-data-table")!;
      await (table as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete;
      table.shadowRoot!.querySelector<HTMLElement>('[data-test="edit-bar"]')!.click();
      await el.updateComplete;
      const editor = el.shadowRoot!.querySelector("prep-station-editor")!;
      await editor.updateComplete;
      const rest = editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
        "wt-switch[name=showsRestOfOrder]",
      )!;
      await rest.updateComplete;
      expect(rest.checked).toBe(state === "station-rest-on");
    }
    if (state === "editor" || state === "invalid") {
      el.shadowRoot!.querySelector<HTMLElement>('[data-test="new-station"]')!.click();
      await el.updateComplete;
    }
    if (state.startsWith("grid")) {
      el.shadowRoot!.querySelector("wt-tabs")!.dispatchEvent(
        new CustomEvent("wt-tab-change", { detail: { value: "routing" } }),
      );
      await el.updateComplete;
      const grid = el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
        "venue-routing-grid",
      )!;
      await grid.updateComplete;
      expect(el.shadowRoot!.querySelector('[data-test="route-tester"]')).toBeNull();
      if (state === "grid-disabled-target")
        expect(grid.shadowRoot!.querySelector('[data-test="disabled-target"]')).not.toBeNull();
      if (state.startsWith("grid-preview") || state === "grid-refusal") {
        grid.dispatchEvent(
          new CustomEvent("routing-cell-change", {
            detail: {
              address: { row: { kind: "category", categoryId: "drinks" }, zoneId: "terrace" },
              target: { kind: "no_preparation" },
            },
          }),
        );
        await vi.waitFor(() =>
          expect(el.shadowRoot!.querySelector('[data-test="routing-preview"]')).not.toBeNull(),
        );
      }
      if (state === "grid-preview-products-shown") {
        const disclosure = el.shadowRoot!.querySelector("wt-disclosure")!;
        disclosure.open = true;
        await disclosure.updateComplete;
        expect(disclosure.querySelector("table")!.checkVisibility()).toBe(true);
      }
      if (state === "grid-dropped") {
        // A zone the grid no longer draws, as when a refresh removed it during the preview.
        grid.dispatchEvent(
          new CustomEvent("routing-cell-change", {
            detail: {
              address: { row: { kind: "category", categoryId: "drinks" }, zoneId: "gone" },
              target: { kind: "no_preparation" },
            },
          }),
        );
        await vi.waitFor(() =>
          expect(
            grid.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!
              .error,
          ).toBe("Your choice was not saved: its zone is no longer in the grid."),
        );
        await grid.updateComplete;
        expect(el.shadowRoot!.querySelector('[role="alert"]')).toBeNull();
      }
      if (state === "grid-refusal") {
        el.shadowRoot!.querySelector<HTMLElement>('[data-test="confirm-routing"]')!.click();
        await vi.waitFor(() =>
          expect(
            grid.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!
              .error,
          ).toContain("This station is disabled"),
        );
        await grid.updateComplete;
      }
    }
    if (state === "invalid") {
      el.shadowRoot!.querySelector<HTMLElement>('[data-test="overdue"]')!.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "5" } }),
      );
      el.shadowRoot!.querySelector<HTMLElement>('[data-test="save-station"]')!.click();
      await el.updateComplete;
    }
    expect(el.shadowRoot!.querySelector("h1")).not.toBeNull();
    await expectNoA11yViolations(host);
  });
});

describe.each(["light", "dark"] as const)("station timing accessibility (%s)", (theme) => {
  it.each([
    "closed",
    "delete",
    "inactive",
    "clock-unreadable",
    "opened-by-hand",
    "closed-by-hand",
    "no-replacement",
    "refused-rest",
    "refused-delete",
  ] as const)("checks %s", async (state) => {
    setLocale("en");
    await mountThemed("<div></div>", theme);
    const el = document.createElement("dashboard-prep-stations-screen") as PrepStationsScreen;
    const stations = [
      {
        id: "kitchen",
        name: "Kitchen",
        active: true,
        isDefault: true,
        warmAfterMinutes: 5,
        overdueAfterMinutes: 10,
        forgottenAfterMinutes: 15,
        readyWarningAfterMinutes: 3,
      },
      {
        id: "bar",
        name: "Upstairs bar",
        active: state !== "inactive",
        isDefault: false,
        warmAfterMinutes: 5,
        overdueAfterMinutes: 10,
        forgottenAfterMinutes: 15,
        readyWarningAfterMinutes: 3,
      },
    ];
    el.api = {
      readPassCoverage: vi.fn().mockResolvedValue([]),
      load: vi.fn().mockResolvedValue({
        ...empty,
        stations,
        routing: {
          ...empty.routing,
          defaultStationId: "kitchen",
          clockReadable: state !== "clock-unreadable",
          stations,
          stationTimes: [
            {
              stationId: "kitchen",
              status: { open: true, why: "default" },
              hours: [],
              fallbackStationId: null,
              today: null,
              closedSendsTo: "kitchen",
              nextTransition: null,
            },
            {
              stationId: "bar",
              status: {
                open: state === "opened-by-hand",
                why:
                  state === "opened-by-hand"
                    ? "open"
                    : state === "closed-by-hand"
                      ? "closed_by_hand"
                      : "closed_by_hand",
              },
              hours: [
                {
                  weekday: 5,
                  opensAt: "22:00",
                  closesAt: "02:00",
                },
              ],
              fallbackStationId: "kitchen",
              today:
                state === "opened-by-hand" ? "open" : state === "closed-by-hand" ? "closed" : null,
              closedSendsTo: state === "no-replacement" ? null : "kitchen",
              nextTransition: null,
            },
          ],
        },
      }),
      updateStation: vi.fn().mockRejectedValue({
        code: "management.request_invalid",
        params: { field: "showsRestOfOrder" },
      }),
      getStationDeleteImpact: vi.fn().mockResolvedValue({
        target: { id: "bar", name: "Upstairs bar" },
        refusals: [],
        ends: [],
        removes: [],
      }),
      deleteStation: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    } as unknown as PrepStationsApi;
    host.append(el);
    await new Promise((r) => setTimeout(r, 0));
    await el.updateComplete;
    el.shadowRoot!.querySelector("wt-tabs")!.dispatchEvent(
      new CustomEvent("wt-tab-change", { detail: { value: "stations" } }),
    );
    await el.updateComplete;
    let restEditor: HTMLElementTagNameMap["prep-station-editor"] | undefined;
    if (state === "refused-rest") {
      const table = el
        .shadowRoot!.querySelector("prep-station-table")!
        .shadowRoot!.querySelector("wt-data-table")!;
      await (table as HTMLElementTagNameMap["wt-data-table"]).updateComplete;
      table.shadowRoot!.querySelector<HTMLElement>('[data-test="edit-bar"]')!.click();
      await el.updateComplete;
      restEditor =
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["prep-station-editor"]>(
          "prep-station-editor",
        )!;
      await restEditor.updateComplete;
    }
    const action = state === "delete" || state === "refused-delete" ? "delete" : null;
    if (action) {
      const selector = `[data-test="${action}-bar"]`;
      const summary = el
        .shadowRoot!.querySelector("prep-station-table")!
        .shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
      (el.shadowRoot!.querySelector<HTMLElement>(selector) ??
        summary.querySelector<HTMLElement>(selector))!.click();
      await el.updateComplete;
    }
    if (state.startsWith("refused-")) {
      if (state === "refused-rest") {
        restEditor!
          .shadowRoot!.querySelector("wt-switch[name=showsRestOfOrder]")!
          .dispatchEvent(new CustomEvent("wt-change", { detail: { checked: true } }));
        await restEditor!.updateComplete;
        restEditor!
          .shadowRoot!.querySelector<HTMLElement>('[data-test="save-station-edit"]')!
          .click();
      } else {
        const dialog = el.shadowRoot!.querySelector<
          HTMLElement & { updateComplete: Promise<boolean> }
        >("wt-delete-dialog")!;
        await dialog.updateComplete;
        await expect
          .poll(() =>
            dialog
              .shadowRoot!.querySelector("[data-test=delete-confirm]")
              ?.hasAttribute("disabled"),
          )
          .toBe(false);
        dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-confirm]")!.click();
      }
      await new Promise((r) => setTimeout(r, 0));
      await el.updateComplete;
      if (state === "refused-rest") {
        await restEditor!.updateComplete;
        expect(
          restEditor!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>(
            "wt-form-actions",
          )!.error,
        ).toContain("could not be saved");
        expect(
          restEditor!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
            "wt-switch[name=showsRestOfOrder]",
          )!.checked,
        ).toBe(true);
        expect(
          restEditor!
            .shadowRoot!.querySelector('[data-test="save-station-edit"]')!
            .hasAttribute("disabled"),
        ).toBe(false);
      } else {
        expect(
          el
            .shadowRoot!.querySelector("wt-delete-dialog")!
            .shadowRoot!.querySelector("wt-modal")!
            .shadowRoot!.querySelector('[role="alert"]')?.textContent,
        ).toContain("could not be saved");
      }
    }
    await expectNoA11yViolations(host);
  });
});

describe.each(["light", "dark"] as const)(
  "A725 Prep stations two tabs accessibility (%s)",
  (theme) => {
    it.each(["en", "es"] as const)("opens a retired address on Stations in %s", async (locale) => {
      setLocale(locale);
      history.replaceState(null, "", "/prep-stations/view/times/station/grill");
      const container = await mountThemed("<div></div>", theme);
      const el = document.createElement("dashboard-prep-stations-screen") as PrepStationsScreen;
      el.api = {
        load: vi.fn().mockResolvedValue(empty),
        readPassCoverage: vi.fn().mockResolvedValue([]),
      } as unknown as PrepStationsApi;
      container.append(el);
      await expect.poll(() => el.shadowRoot!.querySelector("wt-tabs")?.value).toBe("stations");
      expect(el.shadowRoot!.querySelector("wt-tabs")!.items.map((item) => item.key)).toEqual([
        "stations",
        "routing",
      ]);
      expect(location.pathname).toBe("/prep-stations/view/stations");
      await expectNoA11yViolations(container);
    });
  },
);

describe.each(["light", "dark"] as const)("A725 Add station popup (%s)", (theme) => {
  it.each([
    ["en", 390],
    ["es", 390],
    ["en", 1280],
    ["es", 1280],
  ] as const)(
    "keeps all used colours and a refusal accessible in %s at %ipx",
    async (locale, width) => {
      const previous = [window.innerWidth, window.innerHeight] as const;
      try {
        await page.viewport(width, 1100);
        setLocale(locale);
        await mountThemed("<div></div>", theme);
        const colours = [
          "red",
          "orange",
          "amber",
          "yellow",
          "lime",
          "green",
          "teal",
          "cyan",
          "sky",
          "blue",
          "indigo",
          "purple",
          "magenta",
          "pink",
          "brown",
          "grey",
        ] as const;
        const stations = colours.map((colour, index) => ({
          id: colour,
          name: `Station ${index} with a very long name for the kitchen team`,
          colour,
          active: true,
          isDefault: index === 0,
          warmAfterMinutes: 5,
          overdueAfterMinutes: 10,
          forgottenAfterMinutes: 15,
          readyWarningAfterMinutes: 3,
          showsRestOfOrder: false,
          printMovedSlips: true,
          ticketGrouping: "combined",
          printHeldWork: false,
          waitsForPass: false,
          bumpMode: "line",
          changesAfterSending: "held-or-waiting",
        }));
        const el = document.createElement("dashboard-prep-stations-screen") as PrepStationsScreen;
        const createStation = vi
          .fn()
          .mockRejectedValue({ code: "management.request_invalid", params: { field: "colour" } });
        el.api = {
          readPassCoverage: vi.fn().mockResolvedValue([]),
          load: vi.fn().mockResolvedValue({ ...empty, stations }),
          createStation,
        } as unknown as PrepStationsApi;
        host.append(el);
        await vi.waitFor(() =>
          expect(el.shadowRoot!.querySelector('[data-test="new-station"]')).not.toBeNull(),
        );
        el.shadowRoot!.querySelector<HTMLElement>('[data-test="new-station"]')!.click();
        await el.updateComplete;
        const chooser = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-colour-chooser"]>(
          "wt-modal wt-colour-chooser",
        )!;
        await chooser.updateComplete;
        expect(chooser.value).toBe("red");
        expect(chooser.choices.every(({ usedBy }) => usedBy!.length === 1)).toBe(true);
        expect(chooser.choices.map(({ label }) => label)).toEqual(
          locale === "en"
            ? [
                "Red",
                "Orange",
                "Amber",
                "Yellow",
                "Lime",
                "Green",
                "Teal",
                "Cyan",
                "Sky",
                "Blue",
                "Indigo",
                "Purple",
                "Magenta",
                "Pink",
                "Brown",
                "Grey",
              ]
            : [
                "Rojo",
                "Naranja",
                "Ámbar",
                "Amarillo",
                "Lima",
                "Verde",
                "Turquesa",
                "Cian",
                "Celeste",
                "Azul",
                "Índigo",
                "Morado",
                "Magenta",
                "Rosa",
                "Marrón",
                "Gris",
              ],
        );
        const probe = document.createElement("span");
        probe.style.color = "var(--wt-color-danger)";
        host.append(probe);
        expect(getComputedStyle(chooser.shadowRoot!.querySelector("[data-required]")!).color).toBe(
          getComputedStyle(probe).color,
        );
        probe.remove();
        expect(chooser.getBoundingClientRect().right).toBeLessThanOrEqual(width);
        await expectNoA11yViolations(host);
        await userEvent.click(chooser.shadowRoot!.querySelector("button.trigger")!);
        const panel = chooser.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
        expect(panel.matches(":popover-open")).toBe(true);
        const bounds = panel.getBoundingClientRect();
        expect(bounds.left).toBeGreaterThanOrEqual(0);
        expect(bounds.right).toBeLessThanOrEqual(width);
        expect(bounds.top).toBeGreaterThanOrEqual(0);
        expect(bounds.bottom).toBeLessThanOrEqual(innerHeight);
        for (const tile of panel.querySelectorAll<HTMLElement>("[role=radio]")) {
          expect(tile.scrollWidth).toBeLessThanOrEqual(tile.clientWidth + 1);
          expect(tile.getBoundingClientRect().right).toBeLessThanOrEqual(bounds.right);
        }
        await expectNoA11yViolations(host);
        await userEvent.click(panel.querySelector('[data-value="teal"]')!);
        await el.updateComplete;
        expect(chooser.value).toBe("teal");
        el.shadowRoot!.querySelector('wt-input[name="name"]')!.dispatchEvent(
          new CustomEvent("wt-change", { detail: { value: "Terrace" } }),
        );
        await el.updateComplete;
        el.shadowRoot!.querySelector<HTMLElement>('[data-test="save-station"]')!.click();
        await vi.waitFor(() =>
          expect(chooser.error).toBe(
            locale === "en" ? "Choose one of these colours." : "Elige uno de estos colores.",
          ),
        );
        expect(chooser.value).toBe("teal");
        expect(
          el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
            '[data-test="save-station"]',
          )!.disabled,
        ).toBe(false);
        await expectNoA11yViolations(host);
        await userEvent.click(chooser.shadowRoot!.querySelector("button.trigger")!);
        expect(panel.matches(":popover-open")).toBe(true);
        await expectNoA11yViolations(host);
      } finally {
        await page.viewport(previous[0], previous[1]);
        setLocale("en");
      }
    },
  );
});

describe.each(["light", "dark"] as const)(
  "A773 station policy: the pass coverage warning accessibility (%s)",
  (theme) => {
    it.each(["en", "es"] as const)("shows the warning accessibly in %s", async (locale) => {
      setLocale(locale);
      const container = await mountThemed("<div></div>", theme);
      const el = document.createElement("dashboard-prep-stations-screen") as PrepStationsScreen;
      el.api = {
        load: vi.fn().mockResolvedValue(empty),
        readPassCoverage: vi.fn().mockResolvedValue([
          { stationId: "grill", stationName: "Grill", zoneId: "terrace", zoneName: "Terrace" },
          { stationId: "grill", stationName: "Grill", zoneId: null, zoneName: null },
        ]),
      } as unknown as PrepStationsApi;
      container.append(el);
      await expect
        .poll(() => el.shadowRoot!.querySelectorAll('[data-test="pass-coverage"] p').length)
        .toBe(2);
      await expectNoA11yViolations(container);
    });
  },
);
