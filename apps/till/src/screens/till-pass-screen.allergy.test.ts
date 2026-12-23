import { allergenLabel } from "@waitron/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TillApi } from "../api/client.js";
import type { PassBoard } from "../api/kitchen-api.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import { catalanKitchen, galicianKitchen, valencianKitchen } from "../i18n/strings/kitchen.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { TillPassBoard } from "../widgets/pass-board.js";
import { sharedWarning, allergyBlock, allergyBoard } from "../../test/kitchen-allergy-fixtures.js";
import { passCard, passItem } from "../../test/pass-board-fixtures.js";
import type { TillPassScreen } from "./till-pass-screen.js";
import "./till-pass-screen.js";

const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

type Mode = "all" | "pass" | "monitor";

/** `all`: a till on configured Pass; `pass`: a kitchen display's pass; `monitor`: a pass monitor. */
async function mount(mode: Mode, board: PassBoard, theme: "light" | "dark" = "light") {
  const read = {
    board,
    stations: [],
    zones: null,
    display: { showNonPassStations: true },
  };
  const api = {
    getDeviceIdentity: vi.fn(async () => ({
      kitchenScreens: [
        { kind: "pass", available: true, stations: [], zones: null, showNonPassStations: true },
      ],
    })),
    getDevicePassBoard: vi.fn(async () => read),
    getDevicePassMonitorBoard: vi.fn(async () => read),
  } as unknown as TillApi;
  const { el, host } = await mountWidget<TillPassScreen>(
    "till-pass-screen",
    {
      api,
      deviceName: "Kitchen pass",
      deviceMode: mode === "pass",
      monitor: mode === "monitor",
      embedded: mode === "all",
      ...(mode === "all" ? {} : { initialBoard: read }),
    },
    theme,
  );
  const root = () => el.shadowRoot!.querySelector<TillPassBoard>("till-pass-board")!.shadowRoot!;
  await vi.waitFor(() => expect(root().querySelector('[data-item="unticked"]')).not.toBeNull());
  return { root, host };
}

describe("A669 boards pass", () => {
  it("lists only the matching allergens per guest on a shared dish", async () => {
    setLocale("en");
    const board = allergyBoard();
    board.inProgress[0]!.items[0]!.allergy = { ...sharedWarning, forTable: false };
    const { root } = await mount("pass", board);
    const text = root().querySelector('[data-item="ticked"] [data-kitchen-allergy]')!.textContent;
    expect(text).not.toContain("For the table");
    expect(text).toContain("May: milk");
    expect(text).toContain("Tom: eggs");
  });
  it.each(["pass", "monitor"] as const)("names shared allergens in Basque on %s", async (mode) => {
    setLocale("eu-ES");
    const board = allergyBoard();
    board.inProgress[0]!.items[0]!.allergy = sharedWarning;
    const { root } = await mount(mode, board);
    const text = root().querySelector('[data-item="ticked"] [data-kitchen-allergy]')!.textContent;
    expect(text).toContain(t("allergy.for_table"));
    expect(text).toContain("May: " + allergenLabel("milk", {}, "eu-ES").toLowerCase());
    expect(text).toContain("Tom: " + allergenLabel("eggs", {}, "eu-ES").toLowerCase());
    expect(root().querySelector("[data-allergy-marker]")!.getAttribute("aria-label")).toBe(
      t("kitchen_allergy.marker"),
    );
  });
  it("names the allergy for staff viewing Pass in Galician", async () => {
    setLocale("gl-ES");
    const { root } = await mount("monitor", allergyBoard());
    expect(root().querySelector("[data-allergy-marker]")!.getAttribute("aria-label")).toBe(
      galicianKitchen["kitchen_allergy.marker"],
    );
    expect(root().querySelector("[data-kitchen-allergy]")!.textContent).toContain(
      fill(t("allergy.for_guest"), { who: allergyBlock.who }),
    );
    expect(root().querySelector("[data-kitchen-allergy]")!.textContent).toContain(
      `${t("allergy.allergies_label")} leite`,
    );
  });

  it.each([
    ["ca-ES", catalanKitchen["kitchen_allergy.marker"]],
    ["ca-ES-valencia", valencianKitchen["kitchen_allergy.marker"]],
  ])("labels the allergy on a pass monitor in %s", async (language, marker) => {
    setLocale(language);
    const { root } = await mount("monitor", allergyBoard());
    expect(root().querySelector("[data-allergy-marker]")!.getAttribute("aria-label")).toBe(marker);
    expect(root().querySelector("[data-kitchen-allergy]")!.textContent).toContain(
      fill(t("allergy.for_guest"), { who: allergyBlock.who }),
    );
    expect(root().querySelector("[data-kitchen-allergy]")!.textContent).toContain(
      `${t("allergy.allergies_label")} llet`,
    );
  });
  for (const kind of ["bill", "group"] as const)
    for (const mode of ["all", "pass", "monitor"] as const)
      it(`marks a ${kind} card's head once for its allergy, leaves a card without one unmarked and draws every dish on ${mode}`, async () => {
        const board = allergyBoard(kind);
        const plain = passCard({
          key: "bill:plain",
          target: { kind: "bill", workingOrderId: "plain" },
          orders: [
            {
              dining: "eat_in",
              orderId: "plain",
              orderNumber: 2,
              tableLabel: "T2",
              kitchenNote: null,
            },
          ],
          items: [passItem({ id: "plain-item", orderId: "plain" })],
        });
        const { root } = await mount(mode, { ...board, inProgress: [...board.inProgress, plain] });
        expect(
          root().querySelector('[data-card="bill:plain"] [data-item="plain-item"]'),
        ).not.toBeNull();
        expect(root().querySelector('[data-card="bill:plain"] [data-allergy-marker]')).toBeNull();
        const card = root().querySelector(
          `[data-card="${kind === "bill" ? "bill:bill-1" : "group:group-1"}"]`,
        )!;
        expect(card.querySelectorAll("[data-allergy-marker]")).toHaveLength(1);
        expect(root().querySelectorAll("[data-allergy-marker]")).toHaveLength(1);
        expect(card.querySelector('[data-item="ticked"]')).not.toBeNull();
        expect(card.querySelector('[data-item="unticked"]')).not.toBeNull();
      });

  for (const mode of ["all", "pass", "monitor"] as const)
    for (const language of ["en", "es"] as const)
      it(`shows the frozen original in ${mode} in ${language}`, async () => {
        setLocale(language);
        const { root, host } = await mount(
          mode,
          allergyBoard(),
          language === "en" ? "light" : "dark",
        );
        const line = root().querySelector('[data-item="ticked"]')!;
        expect(line.textContent).toContain("Soup cook");
        const instructions = line.querySelector("[data-kitchen-allergy]");
        expect(instructions).not.toBeNull();
        expect(instructions!.textContent).toContain(allergyBlock.who);
        expect(line.textContent).toContain(allergyBlock.labels[language].avoids[0]!.toLowerCase());
        expect(instructions!.querySelector(".kitchen-allergy-clash")).toBeNull();
        expect(line.textContent).toContain(allergyBlock.note);
        expect(line.querySelector("script, guest")).toBeNull();
        expect(root().querySelector('[data-item="unticked"] [data-kitchen-allergy]')).toBeNull();
        expect(root().querySelectorAll("[data-allergy-marker]")).toHaveLength(1);
        expect(root().querySelector("[data-allergy-marker]")!.getAttribute("aria-label")).toBe(
          t("kitchen_allergy.marker"),
        );
        await expectNoA11yViolations(host);
      });
});
