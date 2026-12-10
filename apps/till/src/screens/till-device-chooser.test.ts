import { userEvent } from "vitest/browser";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLocale, t } from "../i18n/t.js";
import { DEV_DEVICE_STORAGE_KEY } from "../api/dev-device.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { TillDeviceChooser } from "./till-device-chooser.js";
import type { TillApi } from "../api/client.js";
import type { DevDeviceList } from "../api/device-session-api.js";
import type { TillEnrolScreen } from "./till-enrol-screen.js";

type ChooserVerbs = "getDevDevices" | "join" | "joinStatus" | "getLocales" | "getDeviceIdentity";
function stubApi(overrides: Partial<Record<ChooserVerbs, unknown>> = {}): TillApi {
  return {
    getDevDevices: vi.fn().mockResolvedValue(emptyList()),
    join: vi.fn().mockResolvedValue({ joinId: "jr-1", verificationNumber: "47" }),
    joinStatus: vi.fn().mockResolvedValue({ status: "pending" }),
    getLocales: vi.fn().mockResolvedValue({ locales: [] }),
    ...overrides,
  } as unknown as TillApi;
}

function emptyList(): DevDeviceList {
  return { devices: [] };
}

async function flush(el: TillDeviceChooser): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

afterEach(() => {
  vi.restoreAllMocks();
  cleanupWidgets();
  setLocale("en-GB");
  sessionStorage.removeItem(DEV_DEVICE_STORAGE_KEY);
});

describe("till-device-chooser", () => {
  it("registers as a custom element", () => {
    expect(customElements.get("till-device-chooser")).toBe(TillDeviceChooser);
  });

  it("marks the loading line as a status while the devices are read", async () => {
    const { el } = await mountWidget<TillDeviceChooser>("till-device-chooser", {
      api: stubApi({ getDevDevices: vi.fn(() => new Promise<DevDeviceList>(() => {})) }),
    });
    const status = el.shadowRoot!.querySelector('[role="status"]');
    expect(status?.textContent?.trim()).toBe("Loading…");
  });

  it("lists devices from getDevDevices, labelling each device's kind in human words", async () => {
    const list: DevDeviceList = {
      devices: [
        { id: "d1", kind: "pos", label: "Phone", active: true },
        {
          id: "d2",
          kind: "kds_station",
          label: "Pass screen",
          active: true,
        },
      ],
    };
    const { el } = await mountWidget<TillDeviceChooser>("till-device-chooser", {
      api: stubApi({ getDevDevices: vi.fn().mockResolvedValue(list) }),
    });
    await flush(el);
    const text = el.shadowRoot!.textContent!;
    expect(text).toContain("Phone");
    expect(text).toContain("Pass screen");
    // Human kind labels — never the raw machine token.
    expect(text).toContain("POS device");
    expect(text).toContain("Prep station display");
    expect(text).not.toContain("kds_station");
  });

  it.each([
    ["pos", "Dispositivo TPV"],
    ["kds_station", "Pantalla de estación"],
  ] as const)("labels the %s device in Spanish in the device list", async (kind, label) => {
    setLocale("es-ES");
    const { el } = await mountWidget<TillDeviceChooser>("till-device-chooser", {
      list: { devices: [{ id: "front", kind, label: "Front", active: true }] },
    });
    const row = el.shadowRoot!.querySelector('[data-device="front"]')!;
    expect(row.querySelector(".meta")?.textContent?.trim()).toBe(`· ${label}`);
  });

  it("uses a pre-fetched `list` without re-reading getDevDevices", async () => {
    const getDevDevices = vi.fn();
    const list: DevDeviceList = {
      devices: [{ id: "d1", kind: "pos", label: "Front", active: true }],
    };
    const { el } = await mountWidget<TillDeviceChooser>("till-device-chooser", {
      api: stubApi({ getDevDevices }),
      list,
    });
    await flush(el);
    expect(getDevDevices).not.toHaveBeenCalled();
    expect(el.shadowRoot!.textContent).toContain("Front");
  });

  it("shows an empty-devices hint when none is enrolled yet", async () => {
    const { el } = await mountWidget<TillDeviceChooser>("till-device-chooser", { api: stubApi() });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-use]")).toBeNull();
    expect(el.shadowRoot!.textContent).toContain("No devices enrolled yet");
  });

  it("Use this device stores the id in this tab's sessionStorage and navigates to /pos/", async () => {
    const navigate = vi.fn();
    const list: DevDeviceList = {
      devices: [{ id: "d1", kind: "pos", label: "Phone", active: true }],
    };
    const { el } = await mountWidget<TillDeviceChooser>("till-device-chooser", {
      api: stubApi({ getDevDevices: vi.fn().mockResolvedValue(list) }),
      navigate,
    });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>('[data-use="d1"]')!.click();
    expect(sessionStorage.getItem(DEV_DEVICE_STORAGE_KEY)).toBe("d1");
    expect(navigate).toHaveBeenCalledWith("/pos/");
  });

  it("keeps the chooser on its existing error when tab storage is unavailable", async () => {
    const navigate = vi.fn();
    const { el } = await mountWidget<TillDeviceChooser>("till-device-chooser", {
      api: stubApi(),
      list: { devices: [{ id: "d1", kind: "pos", label: "Front", active: true }] },
      navigate,
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Storage blocked", "SecurityError");
    });
    el.shadowRoot!.querySelector<HTMLElement>('[data-use="d1"]')!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-load-failed]")?.textContent).toContain(
      t("boot.error"),
    );
    expect(navigate).not.toHaveBeenCalled();
  });

  it("centres the chooser and right-aligns the Set up a new device action", async () => {
    const { el, host } = await mountWidget<TillDeviceChooser>("till-device-chooser", {
      api: stubApi(),
    });
    host.style.width = "800px";
    await flush(el);
    const screen = el.shadowRoot!.querySelector<HTMLElement>(".screen")!;
    const screenBounds = screen.getBoundingClientRect();
    const hostBounds = host.getBoundingClientRect();
    expect(screenBounds.left - hostBounds.left).toBeCloseTo(
      hostBounds.right - screenBounds.right,
      0,
    );
    const setup = el.shadowRoot!.querySelector<HTMLElement>(".setup")!;
    const action = setup.querySelector("wt-button")!;
    expect(setup.getBoundingClientRect().right - action.getBoundingClientRect().right).toBeCloseTo(
      0,
      0,
    );
  });

  it.each(["en-GB", "es-ES"] as const)(
    "fits device actions on one line at phone width in %s",
    async (locale) => {
      setLocale(locale);
      const { el, host } = await mountWidget<TillDeviceChooser>("till-device-chooser", {
        list: {
          devices: [
            { id: "station", kind: "kds_station", label: "Station screen", active: true },
            { id: "terrace", kind: "pos", label: "TerraceTerminalNorth", active: true },
          ],
        },
      });
      host.style.width = "320px";
      await flush(el);
      await document.fonts.ready;
      for (const id of ["station", "terrace"]) {
        const row = el.shadowRoot!.querySelector<HTMLLIElement>(`[data-device=${id}]`)!;
        const button = row.querySelector("wt-button")!;
        const label = document.createRange();
        label.selectNodeContents(button);
        expect(
          [...label.getClientRects()].filter((rect) => rect.width > 0),
          id,
        ).toHaveLength(1);
        expect(row.scrollWidth, id).toBeLessThanOrEqual(row.clientWidth + 1);
      }
    },
  );

  it("opens the new-device join screen in a modal with Cancel on the left", async () => {
    const { el } = await mountWidget<TillDeviceChooser>("till-device-chooser", { api: stubApi() });
    await flush(el);
    // Closed by default: the action shows, with no join form in the page flow.
    expect(el.shadowRoot!.querySelector("[data-setup-new]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("till-enrol-screen")).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-dialog")).toBeNull();
    el.shadowRoot!.querySelector<HTMLElement>("[data-setup-new]")!.click();
    await el.updateComplete;
    const dialog = el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>("wt-dialog")!;
    expect(dialog.open).toBe(true);
    const join = dialog.querySelector<TillEnrolScreen>("till-enrol-screen")!;
    expect(join).not.toBeNull();
    await join.updateComplete;
    await flush(el);
    // It starts where a fresh browser starts — a name and nothing else.
    expect(join.shadowRoot!.querySelector("[data-name]")).not.toBeNull();
    expect(join.shadowRoot!.querySelector("[data-number]")).toBeNull();
    // Both form actions share one row, with Cancel immediately before the primary action.
    const cancel = dialog.querySelector<HTMLElement>("[data-setup-cancel]")!;
    const submit = join.shadowRoot!.querySelector<HTMLElement>("[data-submit]")!;
    expect(cancel.getBoundingClientRect().right).toBeLessThan(submit.getBoundingClientRect().left);
    expect(cancel.getBoundingClientRect().top).toBe(submit.getBoundingClientRect().top);
    cancel.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("wt-dialog")).toBeNull();
    expect(el.shadowRoot!.querySelector("till-enrol-screen")).toBeNull();
  });

  it("dismisses the new-device modal when the dialog itself closes (Escape)", async () => {
    const { el } = await mountWidget<TillDeviceChooser>("till-device-chooser", { api: stubApi() });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-setup-new]")!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("wt-dialog")).not.toBeNull();
    const closed = new Promise((resolve) =>
      el
        .shadowRoot!.querySelector("wt-dialog")!
        .addEventListener("wt-close", resolve, { once: true }),
    );
    await userEvent.keyboard("{Escape}");
    await closed;
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("wt-dialog")).toBeNull());
    expect(el.shadowRoot!.querySelector("till-enrol-screen")).toBeNull();
    expect(sessionStorage.getItem(DEV_DEVICE_STORAGE_KEY)).toBeNull();
  });

  it("navigates with the real location by default", () => {
    new TillDeviceChooser().navigate("#device-chooser-default-navigate");
    expect(location.hash).toBe("#device-chooser-default-navigate");
  });

  it("an approved join writes the new id to this tab's sessionStorage and navigates", async () => {
    vi.useFakeTimers();
    try {
      const navigate = vi.fn();
      const { el } = await mountWidget<TillDeviceChooser>("till-device-chooser", {
        venueDisplayName: "Harbour Cafe",
        api: stubApi({
          join: vi.fn().mockResolvedValue({ joinId: "fresh-99", verificationNumber: "47" }),
          joinStatus: vi.fn().mockResolvedValue({ status: "approved" }),
          getDeviceIdentity: async () => ({
            deviceId: "fresh-99",
            name: "Front",
            formFactor: "pos",
            kitchenScreens: [],
          }),
        }),
        navigate,
      });
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      el.shadowRoot!.querySelector<HTMLElement>("[data-setup-new]")!.click();
      await el.updateComplete;
      const screen = el
        .shadowRoot!.querySelector("wt-dialog")!
        .querySelector<TillEnrolScreen>("till-enrol-screen")!;
      await screen.updateComplete;
      const name = screen.shadowRoot!.querySelector<HTMLElement & { value: string }>(
        "[data-name]",
      )!;
      name.value = "Front";
      name.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "Front" }, bubbles: true }),
      );
      await screen.updateComplete;
      screen.shadowRoot!.querySelector<HTMLElement>("[data-submit]")!.click();
      await vi.advanceTimersByTimeAsync(0);
      await screen.updateComplete;
      await vi.advanceTimersByTimeAsync(2_000);
      expect(screen.shadowRoot!.textContent).toContain("Harbour Cafe");
      expect(sessionStorage.getItem(DEV_DEVICE_STORAGE_KEY)).toBeNull();
      expect(navigate).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(2_000);
      await el.updateComplete;
      expect(sessionStorage.getItem(DEV_DEVICE_STORAGE_KEY)).toBe("fresh-99");
      expect(navigate).toHaveBeenCalledWith("/pos/");
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders the existing failure message when devices cannot be read", async () => {
    const { el } = await mountWidget<TillDeviceChooser>("till-device-chooser", {
      api: stubApi({ getDevDevices: vi.fn().mockRejectedValue({ code: "server.internal" }) }),
    });
    await flush(el);
    expect(el.shadowRoot!.textContent).toContain(t("boot.error"));
    expect(el.shadowRoot!.textContent).not.toContain("WAITRON_ENV");
    expect(el.shadowRoot!.querySelector("[data-setup-new]")).toBeNull();
  });
});

it.each(["en-GB", "es-ES"])("localizes the device chooser in %s", async (locale) => {
  setLocale(locale);
  const { el } = await mountWidget<TillDeviceChooser>("till-device-chooser", { api: stubApi() });
  await flush(el);
  expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe(t("device.chooser.title"));
});
