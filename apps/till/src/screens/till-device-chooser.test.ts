import { SUPPORTED_LOCALES } from "@waitron/shared";
import { chooseTheme, currentThemeChoice, THEME_STORAGE_KEY } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLocale, t } from "../i18n/t.js";
import { DEVICE_LOCALE, DEV_DEVICE_STORAGE_KEY } from "../api/dev-device.js";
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

function manyDevices() {
  return Array.from({ length: 30 }, (_, i) => ({
    id: "d" + i,
    kind: "pos",
    label: "Front " + i,
    active: true,
  }));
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
  sessionStorage.removeItem(DEVICE_LOCALE);
});

describe("till-device-chooser", () => {
  it("registers as a custom element", () => {
    expect(customElements.get("till-device-chooser")).toBe(TillDeviceChooser);
  });

  it("shows placeholders for a slow device list", async () => {
    const { el } = await mountWidget<TillDeviceChooser>("till-device-chooser", {
      api: stubApi({ getDevDevices: vi.fn(() => new Promise<DevDeviceList>(() => {})) }),
    });
    expect(el.shadowRoot!.querySelector('[role="status"]')?.getAttribute("aria-label")).toBe(
      "Loading…",
    );
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("wt-placeholder")).not.toBeNull());
  });

  it("groups devices from getDevDevices by kind, tills first", async () => {
    const list: DevDeviceList = {
      devices: [
        {
          id: "d2",
          kind: "kds_station",
          label: "Pass screen",
          active: true,
        },
        { id: "d1", kind: "pos", label: "Phone", active: true },
        { id: "d3", kind: "pos", label: "Deli", active: true },
      ],
    };
    const { el } = await mountWidget<TillDeviceChooser>("till-device-chooser", {
      api: stubApi({ getDevDevices: vi.fn().mockResolvedValue(list) }),
    });
    await flush(el);
    const root = el.shadowRoot!;
    el.style.width = "1024px";
    expect(root.querySelector("ul")!.getBoundingClientRect().width).toBe(416);
    const headings = () => [...root.querySelectorAll("h2")].map((h) => h.textContent);
    expect(headings()).toEqual(["Point of Sale", "Station screens"]);
    expect(
      [...root.querySelectorAll("section:has(h2)")].map((group) =>
        [
          ...group.querySelectorAll<HTMLElementTagNameMap["wt-menu-row"]>("wt-menu-row[action]"),
        ].map((row) => row.label),
      ),
    ).toEqual([["Phone", "Deli"], ["Pass screen"]]);
    expect(root.textContent).not.toContain("kds_station");
    setLocale("es-ES");
    await el.updateComplete;
    expect(headings()).toEqual([t("device.type.pos"), t("device.type.kds")]);
  });

  it.each([375, 600])("aligns the list with the names column on a %i px phone", async (width) => {
    const before = [innerWidth, innerHeight] as const;
    try {
      await page.viewport(width, 844);
      const { el, host } = await mountWidget<TillDeviceChooser>("till-device-chooser", {
        list: { devices: [{ kind: "pos", id: "a", label: "Front", active: true }] },
      });
      host.style.cssText +=
        "; --wt-page-padding:8px; padding:8px; width:" + width + "px;box-sizing:border-box";
      const list = el.shadowRoot!.querySelector("ul")!.getBoundingClientRect();
      expect(list.left).toBe(host.getBoundingClientRect().left);
      expect(list.width).toBe(Math.min(416, width));
    } finally {
      await page.viewport(...before);
    }
  });

  it("draws only one divider between languages in the phone sheet", async () => {
    const before = [innerWidth, innerHeight] as const;
    try {
      await page.viewport(390, 844);
      const { el } = await mountWidget<TillDeviceChooser>("till-device-chooser", {
        api: stubApi({ getLocales: async () => ({ locales: SUPPORTED_LOCALES }) }),
      });
      el.shadowRoot!.querySelector("wt-row-actions")!.show();
      await page.getByRole("button", { name: "Language English" }).click();
      const last = page.getByRole("menuitemradio", { name: "Galego" });
      await expect.element(last).toBeVisible();
      expect(getComputedStyle(last.element()).borderTopWidth).toBe("1px");
      expect(getComputedStyle(last.element()).borderBottomWidth).toBe("0px");
    } finally {
      await page.viewport(...before);
    }
  });

  it("offers the sign-in menu without a switch to the current screen", async () => {
    const { el } = await mountWidget<TillDeviceChooser>("till-device-chooser", { api: stubApi() });
    const menu = el.shadowRoot!.querySelector("wt-row-actions");
    await userEvent.click(menu!.shadowRoot!.querySelector("button")!);
    const row = menu!.querySelector(".about")!;
    expect.soft(row.getBoundingClientRect().height).toBeCloseTo(48, 0);
    expect(getComputedStyle(row.shadowRoot!.querySelector("button")!).fontSize).toBe("14px");
    expect(menu?.querySelector("wt-language-chooser")).toBeTruthy();
    expect(menu!.querySelector("[data-switch-device]")).toBeNull();
    expect(getComputedStyle(el.shadowRoot!.querySelector("h1")!).fontSize).toBe("18px");
  });

  it("keeps the menu selection in step with the theme", async () => {
    const previous = currentThemeChoice();
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    try {
      chooseTheme("light");
      const { el } = await mountWidget<TillDeviceChooser>("till-device-chooser", {
        api: stubApi(),
      });
      chooseTheme("dark");
      await el.updateComplete;
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
          '[data-test="theme-choices"]',
        )!.value,
      ).toBe("dark");
    } finally {
      chooseTheme(previous);
      if (stored === null) localStorage.removeItem(THEME_STORAGE_KEY);
    }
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
    expect(
      el.shadowRoot!.querySelector('[data-use="d1"]')!.shadowRoot!.querySelector("button")!
        .textContent,
    ).toContain("Front");
  });

  it("shows an empty-devices hint when none is enrolled yet", async () => {
    const { el } = await mountWidget<TillDeviceChooser>("till-device-chooser", { api: stubApi() });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-use]")).toBeNull();
    expect(el.shadowRoot!.querySelector(".empty-read-message")?.textContent?.trim()).toBe(
      "No devices enrolled yet.",
    );
  });

  it("Tapping a device name stores the id in this tab's sessionStorage and navigates to /app/", async () => {
    const navigate = vi.fn();
    const list: DevDeviceList = {
      devices: [{ id: "d1", kind: "pos", label: "Phone", active: true }],
    };
    const { el } = await mountWidget<TillDeviceChooser>("till-device-chooser", {
      api: stubApi({ getDevDevices: vi.fn().mockResolvedValue(list) }),
      navigate,
    });
    await flush(el);
    el.shadowRoot!.querySelector('wt-menu-row[data-use="d1"]')!
      .shadowRoot!.querySelector("button")!
      .click();
    expect(sessionStorage.getItem(DEV_DEVICE_STORAGE_KEY)).toBe("d1");
    expect(navigate).toHaveBeenCalledWith("/app/");
  });

  it("keeps the choices and shows a refusal when tab storage is unavailable", async () => {
    const navigate = vi.fn();
    const { el } = await mountWidget<TillDeviceChooser>("till-device-chooser", {
      api: stubApi(),
      list: {
        devices: manyDevices(),
      },
      navigate,
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Storage blocked", "SecurityError");
    });
    const last = el.shadowRoot!.querySelector('wt-menu-row[data-use="d29"]')!;
    last.scrollIntoView();
    expect(el.shadowRoot!.querySelector("header")!.getBoundingClientRect().bottom).toBeLessThan(0);
    last.shadowRoot!.querySelector("button")!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-use]")).not.toBeNull();
    const box = el.shadowRoot!.querySelector("[data-refusal-stack]")!;
    expect(box.getBoundingClientRect().width).toBe(
      box.parentElement!.getBoundingClientRect().width,
    );
    expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).toBeNull();
    expect(
      el.shadowRoot!.querySelector('wt-banner[variant="floating-dismissible"]')?.textContent,
    ).toContain("This choice could not be saved on this device.");
    expect(
      el
        .shadowRoot!.querySelector('wt-banner[variant="floating-dismissible"]')!
        .getBoundingClientRect().bottom,
    ).toBeLessThanOrEqual(window.innerHeight);
    expect(navigate).not.toHaveBeenCalled();
    const first = el.shadowRoot!.querySelector("[data-use]")!.getBoundingClientRect();
    const banner = el.shadowRoot!.querySelector("wt-banner")!;
    expect(banner.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      el.shadowRoot!.querySelector("header")!.getBoundingClientRect().bottom,
    );
    expect(banner.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
    expect(banner.hasAttribute("close-label")).toBe(true);
    el.shadowRoot!.querySelector<HTMLElement>("[data-setup-new]")!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("wt-banner")).toBeNull();
    expect(first.top).toBeGreaterThanOrEqual(0);
  });

  it("centres the chooser and left-aligns the quiet pairing action", async () => {
    const { el, host } = await mountWidget<TillDeviceChooser>("till-device-chooser", {
      api: stubApi(),
    });
    const viewport = [innerWidth, innerHeight] as const;
    try {
      await page.viewport(800, 844);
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
      expect(action.variant).toBe("secondary");
      expect(getComputedStyle(action.shadowRoot!.querySelector("button")!).fontSize).toBe("16px");
      expect(action.getBoundingClientRect().left).toBeCloseTo(screenBounds.left + 16, 0);
    } finally {
      await page.viewport(...viewport);
    }
  });

  it.each(["en-GB", "es-ES"] as const)(
    "fits names, headings and the pairing action on one line at phone width in %s",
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
      const root = el.shadowRoot!;
      const labels = [...root.querySelectorAll("h2, [data-setup-new]")];
      for (const id of ["station", "terrace"]) {
        const row = root.querySelector<HTMLElement>(`[data-use=${id}]`)!;
        labels.push(row.shadowRoot!.querySelector('[part="label"]')!);
        expect(row.scrollWidth, id).toBeLessThanOrEqual(row.clientWidth + 1);
      }
      for (const text of labels) {
        const label = document.createRange();
        label.selectNodeContents(text);
        expect(
          [...label.getClientRects()].filter((rect) => rect.width > 0),
          text.textContent,
        ).toHaveLength(1);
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
        pickedLocale: () => "en-GB",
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
      expect(navigate).toHaveBeenCalledWith("/app/");
      expect(sessionStorage.getItem(DEVICE_LOCALE)).toBe("en-GB");
    } finally {
      vi.useRealTimers();
    }
  });

  it("lists the newly paired device if this tab cannot store its id", async () => {
    const { el } = await mountWidget<TillDeviceChooser>("till-device-chooser", {
      list: emptyList(),
      api: stubApi({
        getDevDevices: async () => ({
          devices: [...manyDevices(), { id: "fresh", kind: "pos", label: "Front", active: true }],
        }),
      }),
    });
    const root = el.shadowRoot!;
    root.querySelector<HTMLElement>("[data-setup-new]")!.click();
    await el.updateComplete;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Storage blocked", "SecurityError");
    });
    root
      .querySelector("till-enrol-screen")!
      .dispatchEvent(new CustomEvent("enrolled", { detail: { deviceId: "fresh" } }));
    await flush(el);
    expect(root.querySelector("till-enrol-screen")).toBeNull();
    expect(root.querySelector('[data-use="fresh"]')).not.toBeNull();
    expect(root.querySelector("wt-banner")?.textContent).toContain(
      "This choice could not be saved on this device.",
    );
    expect(root.querySelector("wt-banner")!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      window.innerHeight,
    );
  });

  it.each([
    [{ code: "server.internal" }, "The devices could not be loaded."],
    [new TypeError("Failed to fetch"), "Can't reach the box."],
  ] as const)("retries a failed device read %s", async (error, message) => {
    const { el } = await mountWidget<TillDeviceChooser>("till-device-chooser", {
      api: stubApi({
        getDevDevices: vi.fn().mockRejectedValueOnce(error).mockResolvedValue(emptyList()),
      }),
    });
    await flush(el);
    expect(el.shadowRoot!.textContent).toContain(message);
    expect(el.shadowRoot!.textContent).not.toContain("WAITRON_ENV");
    expect(el.shadowRoot!.querySelector("[data-setup-new]")).toBeNull();
    const retry = el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
    expect(retry).not.toBeNull();
    retry!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-setup-new]")).not.toBeNull();
    expect(el.shadowRoot!.textContent).not.toContain(message);
  });
});

it.each(["en-GB", "es-ES"])("localizes the device chooser in %s", async (locale) => {
  setLocale(locale);
  const { el } = await mountWidget<TillDeviceChooser>("till-device-chooser", { api: stubApi() });
  await flush(el);
  expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe(t("device.chooser.title"));
});
