import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { allergenLabel } from "@waitron/shared";
import type { StationQueue, TillApi } from "../api/client.js";
import type { DeviceStationScreen } from "../api/kitchen-api.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import { catalanKitchen, galicianKitchen } from "../i18n/strings/kitchen.js";
import { cleanupWidgets, mountWidget, resetPage } from "../widgets/test-helpers.js";
import type { TillStationQueue } from "../widgets/station-queue.js";
import { TillStationScreen } from "./till-station-screen.js";
import {
  sharedWarning,
  allergyBlock,
  allergyNotice,
  allergyQueue,
} from "../../test/kitchen-allergy-fixtures.js";

const locale = currentLocale();
beforeEach(async () => {
  await page.viewport(1280, 900);
});
afterEach(resetPage);
afterEach(() => {
  cleanupWidgets();
  vi.useRealTimers();
  setLocale(locale);
});
const station = {
  id: "station-1",
  name: "Grill",
  isDefault: true,
  active: true,
  open: true,
  byHand: null,
  sendsTo: null,
  why: "default",
} as const;
const snapshot = (): StationQueue => ({
  items: [allergyQueue()],
  notices: [allergyNotice("changed")],
  printersDown: [],
});
const deviceSnapshot = (): DeviceStationScreen => ({
  stations: [
    {
      ...station,
      available: true,
      today: station,
      queue: snapshot().items,
      notices: snapshot().notices,
      printersDown: [],
    },
  ],
});
const queue = (el: TillStationScreen) =>
  el.shadowRoot!.querySelector<TillStationQueue>("till-station-queue")!;
async function clickAck(el: TillStationScreen) {
  const button = queue(el).shadowRoot!.querySelector<HTMLElement>("[data-acknowledge]")!;
  await userEvent.click(button);
}
async function mount(
  deviceMode: boolean,
  overrides: Record<string, unknown> = {},
  language = "en",
) {
  setLocale(language);
  const api = {
    listStations: vi.fn(async () => [station]),
    getDeviceIdentity: vi.fn(async () => ({
      kitchenScreens: [
        {
          kind: "station",
          available: true,
          stations: [{ ...station, available: true }],
          zones: null,
          showNonPassStations: true,
        },
      ],
    })),
    getStationQueue: vi.fn(async () => snapshot()),
    getDeviceStationScreen: vi.fn(async () => deviceSnapshot()),
    acknowledgeKitchenNotice: vi.fn(async () => {}),
    deviceAcknowledgeKitchenNotice: vi.fn(async () => {}),
    ...overrides,
  } as unknown as TillApi;
  const { el } = await mountWidget<TillStationScreen>("till-station-screen", {
    api,
    deviceMode,
  });
  await vi.waitFor(() => expect(queue(el)?.notices).toHaveLength(1));
  await queue(el).updateComplete;
  return { el, api };
}

describe("A669 boards acknowledgement", () => {
  it("lists only the matching allergens per guest on a shared dish", async () => {
    const reading = snapshot();
    reading.items[0]!.items[0]!.allergy = sharedWarning;
    const { el } = await mount(false, { getStationQueue: async () => reading });
    const warning = queue(el).shadowRoot!.querySelector(
      '[data-item="ticked"] [data-kitchen-allergy]',
    )!;
    const text = warning.textContent;
    const [, heading, may, tom] = warning.children;
    for (const guest of [may, tom])
      expect(guest!.getBoundingClientRect().left - heading!.getBoundingClientRect().left).toBe(14);
    expect(text).toContain("For the table");
    expect(text).toContain("May: milk");
    expect(text).toContain("Tom: eggs");
  });
  it("keeps the recorded kinds and the changed warning in Basque", async () => {
    const reading = snapshot();
    reading.items[0]!.items[0]!.allergy = {
      ...allergyBlock,
      allergens: { nuts: { kinds: ["almonds"] }, gluten: { kinds: ["wheat"] } },
      sentAnyway: true,
      clashes: { nuts: { kinds: ["almonds"] } },
    };
    const { el } = await mount(false, { getStationQueue: async () => reading }, "eu-ES");
    const root = queue(el).shadowRoot!;
    const warning = root.querySelector('[data-item="ticked"] [data-kitchen-allergy]')!;
    const nuts = allergenLabel("nuts", { kinds: ["almonds"] }, "eu-ES");
    const cereal = allergenLabel("gluten", { kinds: ["wheat"] }, "eu-ES");
    expect(warning.textContent).toContain(`${nuts.toLowerCase()} eta ${cereal.toLowerCase()}`);
    expect(warning.querySelector(".kitchen-allergy-clash")!.textContent).toBe(
      t("kitchen_allergy.clash"),
    );
    expect(root.querySelector("[data-notice] [data-kitchen-allergy]")!.textContent).toContain(
      t("allergy.allergies_label"),
    );
  });

  it("joins the recorded Galician allergen kinds and marks the clash on Station", async () => {
    const reading = snapshot();
    reading.items[0]!.items[0]!.allergy = {
      ...allergyBlock,
      allergens: { nuts: { kinds: ["almonds"] }, gluten: { kinds: ["wheat"] } },
      sentAnyway: true,
      clashes: { nuts: { kinds: ["almonds"] } },
    };
    const { el } = await mount(false, { getStationQueue: async () => reading }, "gl-ES");
    const warning = queue(el).shadowRoot!.querySelector(
      '[data-item="ticked"] [data-kitchen-allergy]',
    )!;
    const nuts = allergenLabel("nuts", { kinds: ["almonds"] }, "gl-ES");
    const cereal = allergenLabel("gluten", { kinds: ["wheat"] }, "gl-ES");
    expect(warning.firstElementChild!.textContent).toBe(
      fill(t("allergy.for_guest"), { who: allergyBlock.who }),
    );
    expect(warning.children[1]!.textContent).toBe(
      `${t("allergy.allergies_label")} ${nuts.toLowerCase()} e ${cereal.toLowerCase()}`,
    );
    expect(warning.querySelector(".kitchen-allergy-clash")!.textContent).toBe(
      galicianKitchen["kitchen_allergy.clash"],
    );
  });

  it.each([
    ["ca-ES", "Fruita seca de clofolla (Ametlles)"],
    ["ca-ES-valencia", "Fruits de corfa (Ametles)"],
  ])("shows the recorded allergen kind on the station in %s", async (language, nuts) => {
    const snapshotWithNuts = snapshot();
    snapshotWithNuts.items[0]!.items[0]!.allergy = {
      ...allergyBlock,
      allergens: { nuts: { kinds: ["almonds"] }, gluten: { kinds: ["wheat"] } },
      sentAnyway: true,
      clashes: { nuts: { kinds: ["almonds"] } },
    };
    const { el } = await mount(false, { getStationQueue: async () => snapshotWithNuts }, language);
    const root = queue(el).shadowRoot!;
    const warning = root.querySelector('[data-item="ticked"] [data-kitchen-allergy]')!;
    expect(warning.firstElementChild!.textContent).toBe(
      fill(t("allergy.for_guest"), { who: allergyBlock.who }),
    );
    expect(warning.children[1]!.textContent).toBe(
      `${t("allergy.allergies_label")} ${nuts.toLowerCase()} i cereals que continguin gluten (blat)`,
    );
    const clash = ".kitchen-allergy-clash";
    expect(warning.querySelector(clash)!.textContent).toBe(catalanKitchen["kitchen_allergy.clash"]);
    const corrected = root.querySelector("[data-notice] [data-kitchen-allergy]")!;
    expect(corrected.querySelector(clash)).toBeNull();
  });

  for (const deviceMode of [false, true]) {
    it(`acknowledges the exact allergy notice through device=${deviceMode} and retains the original`, async () => {
      const { el, api } = await mount(deviceMode);
      await clickAck(el);
      await vi.waitFor(() => expect(queue(el).notices).toEqual([]));
      expect(
        deviceMode ? api.deviceAcknowledgeKitchenNotice : api.acknowledgeKitchenNotice,
      ).toHaveBeenCalledWith("allergy-changed");
      expect(
        deviceMode ? api.acknowledgeKitchenNotice : api.deviceAcknowledgeKitchenNotice,
      ).not.toHaveBeenCalled();
      expect(queue(el).shadowRoot!.querySelector('[data-item="ticked"]')!.textContent).toContain(
        allergyBlock.who,
      );
    });
    it(`explains full-disk acknowledgement refusal and keeps the notice, device=${deviceMode}`, async () => {
      const refused = vi.fn().mockRejectedValue({ code: "storage.disk_full", status: 507 });
      const { el } = await mount(deviceMode, {
        [deviceMode ? "deviceAcknowledgeKitchenNotice" : "acknowledgeKitchenNotice"]: refused,
      });
      await clickAck(el);
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector('[role="alert"]')?.textContent).toContain(
          codeMessage("storage.disk_full"),
        ),
      );
      expect(queue(el).notices.map((n) => n.id)).toEqual(["allergy-changed"]);
      expect(queue(el).shadowRoot!.querySelector('[data-item="ticked"]')!.textContent).toContain(
        allergyBlock.who,
      );
    });
    it(`clears a full-disk acknowledgement refusal only when its notice disappears, device=${deviceMode}`, async () => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      let notices = snapshot().notices;
      const read = vi.fn(async () =>
        deviceMode
          ? { stations: deviceSnapshot().stations.map((station) => ({ ...station, notices })) }
          : { ...snapshot(), notices },
      );
      const { el } = await mount(deviceMode, {
        [deviceMode ? "getDeviceStationScreen" : "getStationQueue"]: read,
        [deviceMode ? "deviceAcknowledgeKitchenNotice" : "acknowledgeKitchenNotice"]: vi
          .fn()
          .mockRejectedValue({ code: "storage.disk_full" }),
      });
      await clickAck(el);
      const shown = () => el.shadowRoot!.querySelector('[role="alert"]')?.textContent;
      await vi.waitFor(() => expect(shown()).toContain(codeMessage("storage.disk_full")));
      notices = [...snapshot().notices, allergyNotice("removed")];
      await vi.advanceTimersByTimeAsync(15_000);
      await vi.waitFor(() =>
        expect(queue(el).notices.map((notice) => notice.id)).toEqual([
          "allergy-changed",
          "allergy-removed",
        ]),
      );
      expect(shown()).toContain(codeMessage("storage.disk_full"));

      notices = [allergyNotice("removed")];
      await vi.advanceTimersByTimeAsync(15_000);
      await vi.waitFor(() =>
        expect(queue(el).notices.map((notice) => notice.id)).toEqual(["allergy-removed"]),
      );
      expect(shown()).toBeUndefined();
    });

    it(`retains the notice on an acknowledgement refusal, device=${deviceMode}`, async () => {
      const refused = vi.fn().mockRejectedValue({ code: "server.internal" });
      const { el } = await mount(deviceMode, {
        [deviceMode ? "deviceAcknowledgeKitchenNotice" : "acknowledgeKitchenNotice"]: refused,
      });
      await clickAck(el);
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector('[role="alert"]')?.textContent).toContain(
          t("station.acknowledge_error"),
        ),
      );
      expect(queue(el).notices.map((notice) => notice.id)).toEqual(["allergy-changed"]);
      expect(queue(el).shadowRoot!.querySelector('[data-item="ticked"]')!.textContent).toContain(
        allergyBlock.who,
      );
    });
    it(`does not resurrect an acknowledged allergy from an earlier read, device=${deviceMode}`, async () => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      let answer!: (value: StationQueue | DeviceStationScreen) => void;
      let settled = false;
      const late = new Promise<StationQueue | DeviceStationScreen>((resolve) => {
        answer = resolve;
      });
      const read = vi
        .fn()
        .mockResolvedValueOnce(deviceMode ? deviceSnapshot() : snapshot())
        .mockImplementationOnce(async () => {
          const value = await late;
          settled = true;
          return value;
        });
      const { el } = await mount(deviceMode, {
        [deviceMode ? "getDeviceStationScreen" : "getStationQueue"]: read,
      });
      await vi.advanceTimersByTimeAsync(15_000);
      expect(read).toHaveBeenCalledTimes(2);
      await clickAck(el);
      await vi.waitFor(() => expect(queue(el).notices).toEqual([]));
      answer(deviceMode ? deviceSnapshot() : snapshot());
      await vi.waitFor(() => expect(settled).toBe(true));
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      await el.updateComplete;
      await queue(el).updateComplete;
      expect(queue(el).shadowRoot!.querySelector("[data-notice]")).toBeNull();
      expect(queue(el).shadowRoot!.querySelector('[data-item="ticked"]')!.textContent).toContain(
        allergyBlock.who,
      );
    });
  }
});
