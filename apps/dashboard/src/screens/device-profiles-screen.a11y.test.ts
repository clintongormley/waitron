import { invalidFieldsMessage } from "@waitron/dashboard-kit";
import {
  openNewProfile,
  selectProfileTab,
  profileAction,
  profileKitchenChoice,
  profilePrinterControl,
  profilePrinterTable,
} from "../testing/profile-table.js";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setHelpMode } from "@waitron/ui";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import "./device-profiles-screen.js";
import type { DeviceProfilesScreen } from "./device-profiles-screen.js";
import type { DashboardApi } from "../api/client.js";
import type { PersonSummary } from "../api/staff-api.js";
import type { Printer } from "../api/printing-api.js";
import type { DeviceProfile, ProfileScopeChoices } from "../api/devices-api.js";
import type { Station } from "../api/kitchen-api.js";

/** Finds `selector` in the screen, or in the editor's Save row, which draws the form's message. */
function inScreenOrRow(el: DeviceProfilesScreen, selector: string): Element | null {
  return (
    el.shadowRoot!.querySelector(selector) ??
    el.shadowRoot!.querySelector("wt-form-actions")?.shadowRoot?.querySelector(selector) ??
    null
  );
}

/**
 * Scanned in LIST and EDITOR mode. The `api` stub must resolve `listDeviceProfiles`,
 * `listPrinters` and `getDeviceProfile`, or a stray rejection pollutes the run.
 */

const profiles: DeviceProfile[] = [
  {
    id: "p1",
    name: "Front counter",

    capabilities: ["integrated-card-payment"],
    formFactor: "pos",
    inactivityTimeoutSeconds: null,
    receiptPrinterIds: ["pr2", "pr1"],
    paymentSlipPrinterIds: ["pr-old"],
    cashDrawerPrinterIds: [],
    receiptPrinterDefaultId: null,
    paymentSlipPrinterDefaultId: null,
    cashDrawerPrinterDefaultId: null,
    invoicePrinterIds: [],
    invoicePrinterDefaultId: null,
    startingScreen: null,
    departmentId: "d1",
    allowedZoneIds: null,
    startingZoneId: "z1",
    admittedStaffRoleIds: ["job-waiter", "job-chef"],
  },
];

const scopeChoices: ProfileScopeChoices = {
  departments: [{ id: "d1", name: "Restaurant", active: true }],
  zones: [
    { id: "z1", name: "Dining room", departmentId: "d1", active: true },
    { id: "z2", name: "Terrace", departmentId: "d1", active: true },
  ],
};

const staff: PersonSummary[] = [
  {
    personId: "pe-ana",
    displayName: "Ana",
    roleIds: ["staff"],
    status: "active",
    hasPassword: true,
    hasTotp: false,
    email: null,
  },
];

function printer(id: string, name: string, active = true): Printer {
  return {
    id,
    name,
    transport: "network_tcp",
    host: "10.0.0.9",
    port: 9100,
    localKey: null,
    pollId: null,
    paperWidth: "80mm",
    resolution: "180dpi",
    hasCashDrawer: false,
    portable: false,
    pickupRoles: ["receipt", "payment_slip"],
    holder: null,
    pendingJobs: 0,
    lastPrintAt: null,
    lastDeliveryFailure: null,
    lastDeliveryFailureAt: null,
    lastPrintAgentId: null,
    active,
  };
}

/** Two on the receipt list, one off it, and a switched-off one the slip list still holds. */
const venuePrinters = [
  printer("pr1", "Bar"),
  printer("pr2", "Kitchen"),
  printer("pr3", "Terrace"),
  printer("pr-old", "Old", false),
];

function stubApi(
  printers: Printer[] = venuePrinters,
  overrides: Partial<DashboardApi> = {},
): DashboardApi {
  return {
    listPrinters: vi.fn().mockResolvedValue(printers),
    listPagePrinters: vi.fn().mockResolvedValue([]),
    listDeviceProfiles: vi.fn().mockResolvedValue(profiles),
    getDeviceProfile: vi.fn().mockResolvedValue(profiles[0]),
    createDeviceProfile: vi.fn().mockResolvedValue({ ...profiles[0], id: "p9" }),
    updateDeviceProfile: vi.fn().mockResolvedValue(profiles[0]),
    deleteDeviceProfile: vi.fn().mockResolvedValue(undefined),

    listStations: vi.fn().mockResolvedValue([]),
    listProfileKitchenScreens: vi.fn().mockResolvedValue([]),
    getProfileScopeChoices: vi.fn().mockResolvedValue(scopeChoices),
    listJobRoles: vi.fn().mockResolvedValue([
      { id: "job-waiter", name: "Waiter", colour: "grey", position: 0 },
      { id: "job-chef", name: "Chef", colour: "grey", position: 1 },
    ]),
    listStaff: vi.fn().mockResolvedValue(staff),
    listReaders: vi.fn().mockResolvedValue([]),
    getProfileReaders: vi.fn().mockResolvedValue({ readerIds: [], defaultReaderId: null }),
    ...overrides,
  } as unknown as DashboardApi;
}

async function flush(el: DeviceProfilesScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

/** One edit in the editor, so its Save has a change to send. */
async function rename(el: DeviceProfilesScreen, name: string): Promise<void> {
  el.shadowRoot!.querySelector("[data-test=profile-name]")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: name }, bubbles: true, composed: true }),
  );
  await flush(el);
}

/** Save's look and whether it can be pressed, on the host and its inner button. */
async function saveState(el: DeviceProfilesScreen) {
  const button = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "[data-test=profile-save]",
  )!;
  await button.updateComplete;
  return [button.variant, button.disabled, button.shadowRoot!.querySelector("button")!.disabled];
}

afterEach(cleanupWidgets);
afterEach(() => setHelpMode(false));

async function visibleHelp(root: ShadowRoot): Promise<number> {
  const badges = [
    ...root.querySelectorAll<HTMLElementTagNameMap["wt-help-tooltip"]>("wt-help-tooltip"),
  ];
  await Promise.all(badges.map((badge) => badge.updateComplete));
  return badges.filter((badge) => badge.checkVisibility()).length;
}

describe.each(["light", "dark"] as const)("device-profiles-screen a11y (%s theme)", (theme) => {
  it("renders the profile gallery with its controls accessibly", async () => {
    const { el, host } = await mountWidget<DeviceProfilesScreen>(
      "dashboard-device-profiles-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it("fits long profile summaries on desktop while keeping the name and kind on one line", async () => {
    await page.viewport(1440, 900);
    onTestFinished(() => page.viewport(1280, 900));
    const names = [
      "Terrace by the garden",
      "Main dining room",
      "Private dining room",
      "Bar by the entrance and outside courtyard",
    ];
    const zones = names.map((name, i) => ({ id: `z${i}`, name, active: true, departmentId: "d1" }));
    const profile = {
      ...profiles[0]!,
      name: "Restaurant and private dining room till by the courtyard",
      allowedZoneIds: zones.map(({ id }) => id),
      capabilities: [
        "take-orders",
        "take-cash",
        "integrated-card-payment",
        "print-receipt",
        "open-cash-drawer",
        "clock-in",
      ],
    };
    const { el, host } = await mountWidget<DeviceProfilesScreen>(
      "dashboard-device-profiles-screen",
      {
        api: stubApi(venuePrinters, {
          getProfileScopeChoices: async () => ({ ...scopeChoices, zones }),
          listDeviceProfiles: async () => [profile],
        }),
      },
      theme,
    );
    host.style.width = "960px";
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await expect
      .poll(() => table.shadowRoot!.querySelector("tbody tr")?.textContent)
      .toContain(names[3]);
    const scroll = table.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
    expect(scroll.scrollWidth).toBe(scroll.clientWidth);
    const row = table.shadowRoot!.querySelector<HTMLTableRowElement>("tbody tr")!;
    const linesFor = (text: string) => {
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node && node.textContent !== text) node = walker.nextNode();
      expect(node).not.toBeNull();
      const line = document.createRange();
      line.selectNodeContents(node!);
      return line.getClientRects().length;
    };
    expect(linesFor(profile.name)).toBe(1);
    expect(linesFor(t("device_profiles.kind.pos"))).toBe(1);
    const actions = table.shadowRoot!.querySelector("wt-row-actions")!;
    expect(actions.getBoundingClientRect().right).toBeLessThanOrEqual(
      scroll.getBoundingClientRect().right,
    );
  });

  it("keeps the profile link, its summary and its actions within a phone row", async () => {
    await page.viewport(390, 844);
    onTestFinished(() => page.viewport(1280, 900));
    const { el, host } = await mountWidget<DeviceProfilesScreen>(
      "dashboard-device-profiles-screen",
      { api: stubApi() },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await expect
      .poll(() => table.shadowRoot!.querySelectorAll('tbody tr[data-row-key="p1"] td').length)
      .toBe(2);
    const row = table.shadowRoot!.querySelector('tbody tr[data-row-key="p1"]')!;
    const actions = row.querySelector("wt-row-actions")!;
    await actions.updateComplete;
    const link = row.querySelector<HTMLAnchorElement>('a[href="/device-profiles/profile/p1"]')!;
    expect(link).not.toBeNull();
    expect(row.textContent).toContain(t("device_profiles.kind.pos"));
    expect(actions.getBoundingClientRect().right).toBeLessThanOrEqual(390);
    const scroll = table.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
    expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
    const actionCell = actions.closest("td")!;
    expect(actionCell.getBoundingClientRect().width).toBe(44);
    expect(getComputedStyle(actionCell, "::before").borderInlineStartWidth).toBe("0px");
    link.focus();
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    const focused = table.shadowRoot!.activeElement!;
    expect(focused).toBe(table.shadowRoot!.querySelector('[part="column-sort-name"]'));
    expect(focused.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
    const scope = t("device_profiles.every_zone_venue");
    expect(row.textContent).not.toContain(scope);
    const search = table.querySelector("wt-input")!.shadowRoot!.querySelector("input")!;
    await userEvent.fill(search, scope);
    await expect.poll(() => row.textContent).toContain(scope);
    await userEvent.fill(search, "");
    await expect.poll(() => row.textContent).not.toContain(scope);
    await expectNoA11yViolations(host);
  });

  it("renders the purpose chooser accessibly", async () => {
    const { el, host } = await mountWidget<DeviceProfilesScreen>(
      "dashboard-device-profiles-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=create]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=profile-purpose]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("renders the editor form accessibly", async () => {
    const { el, host } = await mountWidget<DeviceProfilesScreen>(
      "dashboard-device-profiles-screen",
      { api: stubApi(), canOpenReaders: true },
      theme,
    );
    await flush(el);
    await profileAction(el, "edit-p1");
    await flush(el);
    await expect
      .poll(() => profilePrinterControl(el, "payment-slip-printers-pr-old"))
      .not.toBeNull();
    for (const item of el.shadowRoot!.querySelector("wt-tabs")!.items) {
      await selectProfileTab(el, item.key);
      await expectNoA11yViolations(host);
    }
    expect(
      el.shadowRoot!.querySelector("[data-test=no-profile-readers] a[href='/payments']"),
    ).not.toBeNull();
  });

  it.each([
    ["en", 390],
    ["en", 1280],
    ["es", 390],
    ["es", 1280],
  ] as const)(
    "renders the missing-zone error and repair accessibly in %s at %ipx",
    async (locale, width) => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        await page.viewport(width, 900);
        const { el, host } = await mountWidget<DeviceProfilesScreen>(
          "dashboard-device-profiles-screen",
          {
            api: stubApi(venuePrinters, {
              getDeviceProfile: vi.fn().mockResolvedValue({
                ...profiles[0]!,
                allowedZoneIds: ["z-off"],
                startingZoneId: "z-off",
              }),
            }),
          },
          theme,
        );
        await flush(el);
        await profileAction(el, "edit-p1");
        await vi.waitFor(() =>
          expect(el.shadowRoot!.querySelector("[data-test=profile-save]")).not.toBeNull(),
        );
        await flush(el);
        expect(window.innerWidth).toBe(width);
        expect(
          el.shadowRoot!.querySelector("[data-test=profile-zones-error]")?.textContent?.trim(),
        ).toBe(t("device_profiles.err_zones_required"));
        expect(inScreenOrRow(el, ".form-message")?.textContent?.trim()).toBe(
          invalidFieldsMessage(2, locale),
        );
        expect(await saveState(el)).toEqual(["secondary", true, true]);
        await expectNoA11yViolations(host);
        await selectProfileTab(el, "where");
        const zone = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
          "[data-test=profile-zone-z1]",
        )!;
        await zone.updateComplete;
        const input = zone.shadowRoot!.querySelector("input")!;
        input.focus();
        await userEvent.keyboard(" ");
        expect(input.checked).toBe(true);
        await flush(el);
        expect(el.shadowRoot!.querySelector("[data-test=profile-zones-error]")).toBeNull();
        expect(await saveState(el)).toEqual(["primary", false, false]);
        await expectNoA11yViolations(host);
      } finally {
        setLocale(previous);
        await page.viewport(1280, 900);
      }
    },
  );

  it("renders the editor form accessibly with help on", async () => {
    setHelpMode(true);
    const { el, host } = await mountWidget<DeviceProfilesScreen>(
      "dashboard-device-profiles-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    await profileAction(el, "edit-p1");
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=profile-save]")).not.toBeNull(),
    );
    await flush(el);
    await selectProfileTab(el, "where");
    expect(await visibleHelp(el.shadowRoot!)).toBe(2);
    await expectNoA11yViolations(host, { enable: ["target-size"] });
  });

  it.each([
    ["pos", "capabilities", "Help with What it can do"],
    ["kds", "kitchen", "Help with Kitchen screen"],
  ] as const)(
    "links the %s editor tab help to the device profiles guide",
    async (formFactor, key, label) => {
      const { innerWidth, innerHeight } = window;
      onTestFinished(() => page.viewport(innerWidth, innerHeight));
      await page.viewport(1280, 900);
      const previous = currentLocale();
      onTestFinished(() => setLocale(previous));
      setLocale("en-GB");
      setHelpMode(true);
      const profile = { ...profiles[0]!, formFactor };
      const { el } = await mountWidget<DeviceProfilesScreen>(
        "dashboard-device-profiles-screen",
        { api: stubApi(venuePrinters, { getDeviceProfile: vi.fn().mockResolvedValue(profile) }) },
        theme,
      );
      await flush(el);
      await profileAction(el, "edit-p1");
      await flush(el);
      const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
      await tabs.updateComplete;
      const badge = tabs.shadowRoot!.querySelector(`wt-help-tooltip[data-key=${key}]`);
      expect(badge?.getAttribute("aria-label")).toBe(label);
      await userEvent.click(badge!.shadowRoot!.querySelector("button")!);
      expect(badge!.shadowRoot!.querySelector("a")?.getAttribute("href")).toBe(
        "/help/en/staff#device-profiles",
      );
    },
  );

  it("keeps editor fields at the standard form width on a wide screen", async () => {
    await page.viewport(1440, 900);
    onTestFinished(() => page.viewport(1280, 900));
    const { el } = await mountWidget<DeviceProfilesScreen>(
      "dashboard-device-profiles-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    await profileAction(el, "edit-p1");
    await flush(el);
    const root = el.shadowRoot!;
    const name = root.querySelector("[data-test=profile-name]")!;
    expect(name.getBoundingClientRect().width).toBeLessThanOrEqual(576);
    expect(root.querySelector("wt-form-actions")!.getBoundingClientRect().width).toBeGreaterThan(
      576,
    );
  });

  it("gives the device profiles parent link a 44px target without an arrow", async () => {
    await page.viewport(390, 844);
    onTestFinished(() => page.viewport(1280, 900));
    const { el } = await mountWidget<DeviceProfilesScreen>(
      "dashboard-device-profiles-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    await profileAction(el, "edit-p1");
    await flush(el);
    const nav = el.shadowRoot!.querySelector("nav")!;
    const link = nav.querySelector("a")!;
    expect(link.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expect(nav.textContent?.trim()).toBe(link.textContent?.trim());
  });

  it("renders the editor with Save quiet, and then with a change, accessibly", async () => {
    const { el, host } = await mountWidget<DeviceProfilesScreen>(
      "dashboard-device-profiles-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    await profileAction(el, "edit-p1");
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=profile-save]")).not.toBeNull(),
    );
    await flush(el);
    expect(await saveState(el)).toEqual(["secondary", true, true]);
    await expectNoA11yViolations(host);
    await rename(el, "Bar");
    expect(await saveState(el)).toEqual(["primary", false, false]);
    await expectNoA11yViolations(host);
  });

  it.each([390, 1280])(
    "renders the drawer list, each list's default, the card readers and a refusal under a default accessibly at %ipx",
    async (width) => {
      await page.viewport(width, 900);
      const equipped: DeviceProfile = {
        ...profiles[0]!,
        cashDrawerPrinterIds: ["pr2"],
        receiptPrinterDefaultId: "pr1",
      };
      const api = stubApi(
        [...venuePrinters, { ...printer("pr-drawer", "Till"), hasCashDrawer: true }],
        {
          getDeviceProfile: vi.fn().mockResolvedValue(equipped),
          listReaders: vi.fn().mockResolvedValue([
            {
              id: "r1",
              provider: "acme",
              name: "Counter",
              active: true,
              canEnable: true,
              usedBy: [],
            },
            {
              id: "r2",
              provider: "acme",
              name: "Terrace",
              active: true,
              canEnable: true,
              usedBy: [],
            },
          ]),
          getProfileReaders: vi
            .fn()
            .mockResolvedValue({ readerIds: ["r1"], defaultReaderId: "r1" }),
          updateDeviceProfile: vi.fn().mockRejectedValue({
            code: "device_profile.invalid",
            params: { reason: "default_not_listed", field: "receiptPrinterDefaultId" },
          }),
        },
      );
      const { el, host } = await mountWidget<DeviceProfilesScreen>(
        "dashboard-device-profiles-screen",
        { api },
        theme,
      );
      await flush(el);
      await profileAction(el, "edit-p1");
      await flush(el);
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("[data-test=profile-readers]")).not.toBeNull(),
      );
      await selectProfileTab(el, "equipment");
      expect(profilePrinterControl(el, "cash-drawer-printers-pr2")).not.toBeNull();
      await expectNoA11yViolations(host);
      await rename(el, "Bar");
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
      await flush(el);
      await flush(el);
      expect(
        el.shadowRoot!.querySelector("[data-test=receipt-printers-error]")?.textContent,
      ).toContain(t("device_profiles.err_printer_default_not_listed"));
      expect(profilePrinterTable(el)?.shadowRoot?.activeElement).toBe(
        profilePrinterControl(el, "receipt-printers-pr1"),
      );
      expect(el.shadowRoot!.querySelector("wt-tabs")!.value).toBe("equipment");
      expect(el.scrollWidth).toBeLessThanOrEqual(width);
      await expectNoA11yViolations(host);
      await page.viewport(1280, 900);
    },
  );

  it("keeps the first column's full printer name visible beside a working Invoices checkbox", async () => {
    await page.viewport(390, 900);
    onTestFinished(() => page.viewport(1280, 900));
    const name = "Restaurant terrace and private dining room printer near the exterior bar";
    const { el } = await mountWidget<DeviceProfilesScreen>(
      "dashboard-device-profiles-screen",
      {
        api: stubApi([...venuePrinters, { ...printer("pr-terrace", name), hasCashDrawer: true }]),
      },
      theme,
    );
    await flush(el);
    await openNewProfile(el);
    await selectProfileTab(el, "equipment");
    const root = profilePrinterTable(el)!.shadowRoot!;
    const scroll = root.querySelector<HTMLElement>(".scroll")!;
    const checkbox = profilePrinterControl<HTMLInputElement>(el, "invoice-printers-pr-terrace")!;
    const label = checkbox.closest("tr")!.querySelector('th[scope="row"]')!;
    const text = document.createRange();
    text.selectNodeContents(label.querySelector("span")!);
    const edgeCue = () => getComputedStyle(scroll).maskImage;
    const nameDivider = () => getComputedStyle(label, "::before").borderInlineEndWidth;
    await vi.waitFor(() => expect(edgeCue()).toContain("linear-gradient"));
    scroll.scrollLeft = scroll.scrollWidth;
    expect(scroll.scrollLeft).toBeGreaterThan(0);
    await vi.waitFor(() => expect(edgeCue()).toBe("none"));
    expect(nameDivider()).toBe("1px");
    expect(label.textContent).toContain(name);
    const { left, right } = text.getBoundingClientRect();
    expect(left).toBeGreaterThanOrEqual(scroll.getBoundingClientRect().left);
    expect(right).toBeLessThan(checkbox.getBoundingClientRect().left);
    await userEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);
    const slip = profilePrinterControl(el, "payment-slip-printers-pr-terrace")!;
    profilePrinterControl(el, "cash-drawer-printers-pr-terrace")!.focus();
    scroll.scrollLeft = scroll.scrollWidth;
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    expect(root.activeElement).toBe(slip);
    expect(slip.getBoundingClientRect().left).toBeGreaterThan(label.getBoundingClientRect().right);
    await vi.waitFor(() => expect(edgeCue()).toContain("linear-gradient"));
    await page.viewport(641, 900);
    expect(label.getBoundingClientRect().width).toBeLessThan(scroll.clientWidth / 3);
    await page.viewport(1440, 900);
    expect(text.getClientRects()).toHaveLength(1);
    expect(scroll.scrollWidth).toBe(scroll.clientWidth);
    expect(nameDivider()).toBe("0px");
    await vi.waitFor(() => expect(edgeCue()).toBe("none"));
  });

  it.each([390, 1280])(
    "renders a kitchen display's kitchen screens, and a refusal under one, accessibly at %ipx",
    async (width) => {
      await page.viewport(width, 900);
      const kitchen: DeviceProfile = {
        ...profiles[0]!,
        id: "p2",
        name: "Kitchen",
        formFactor: "kds",
        capabilities: [],
        receiptPrinterIds: [],
        paymentSlipPrinterIds: [],
      };
      const station = (id: string, name: string, active = true): Station => ({
        id,
        name,
        isDefault: false,
        active,
        showsRestOfOrder: false,
        warmAfterMinutes: 5,
        overdueAfterMinutes: 10,
        forgottenAfterMinutes: 15,
      });
      const api = stubApi(venuePrinters, {
        listDeviceProfiles: vi.fn().mockResolvedValue([...profiles, kitchen]),
        getDeviceProfile: vi.fn().mockResolvedValue(kitchen),
        listStations: vi
          .fn()
          .mockResolvedValue([
            station("s1", "Grill"),
            station("s2", "Cold"),
            station("s-off", "Old grill", false),
          ]),
        listProfileKitchenScreens: vi.fn().mockResolvedValue([
          {
            profileId: "p2",
            screens: {
              station: { stationIds: ["s1", "s-off"], zoneIds: null },
            },
          },
        ]),
        updateDeviceProfile: vi.fn().mockRejectedValue({
          code: "device_profile.access_invalid",
          params: { field: "stationScreenStations", reason: "not_found" },
        }),
      });
      const { el, host } = await mountWidget<DeviceProfilesScreen>(
        "dashboard-device-profiles-screen",
        { api },
        theme,
      );
      await flush(el);
      await profileAction(el, "edit-p2");
      await flush(el);
      await selectProfileTab(el, "kitchen");
      expect(
        el.shadowRoot!.querySelector("[data-test=profile-station-screen-station-s-off]"),
      ).toBeNull();
      expect(
        el.shadowRoot!.querySelector("[data-test=profile-station-screen-station-s1]"),
      ).not.toBeNull();
      expect(el.scrollWidth).toBeLessThanOrEqual(width);
      await expectNoA11yViolations(host);
      el.shadowRoot!.querySelector("[data-test=profile-station-screen-station-s2]")!.dispatchEvent(
        new CustomEvent("wt-change", { detail: { checked: true }, bubbles: true, composed: true }),
      );
      await el.updateComplete;
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
      await flush(el);
      expect(api.updateDeviceProfile).toHaveBeenCalledTimes(1);
      expect(
        el.shadowRoot!.querySelector("[data-test=profile-station-screen-stations-error]"),
      ).not.toBeNull();
      expect(el.scrollWidth).toBeLessThanOrEqual(width);
      await expectNoA11yViolations(host);
      await page.viewport(1280, 900);
    },
  );

  it.each(["pass", "pass_monitor"] as const)(
    "renders %s other-stations policy accessibly, on and off",
    async (kind) => {
      const kitchen: DeviceProfile = {
        ...profiles[0]!,
        id: "p2",
        name: "Pass",
        formFactor: "kds",
        capabilities: [],
        receiptPrinterIds: [],
        paymentSlipPrinterIds: [],
      };
      const api = stubApi(venuePrinters, {
        listDeviceProfiles: vi.fn().mockResolvedValue([...profiles, kitchen]),
        getDeviceProfile: vi.fn().mockResolvedValue(kitchen),
        listProfileKitchenScreens: vi.fn().mockResolvedValue([
          {
            profileId: "p2",
            screens: { [kind]: { stationIds: null, zoneIds: null, showNonPassStations: true } },
          },
        ]),
      });
      const { el, host } = await mountWidget<DeviceProfilesScreen>(
        "dashboard-device-profiles-screen",
        { api },
        theme,
      );
      await flush(el);
      await profileAction(el, "edit-p2");
      await flush(el);
      await selectProfileTab(el, "kitchen");
      const other = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>(
        `[data-test=profile-${kind === "pass" ? "pass-screen" : "pass-monitor"}-other-stations]`,
      )!;
      expect(other.checked).toBe(true);
      await expectNoA11yViolations(host);
      other.dispatchEvent(
        new CustomEvent("wt-change", { detail: { checked: false }, bubbles: true, composed: true }),
      );
      await flush(el);
      expect(other.checked).toBe(false);
      await expectNoA11yViolations(host);
    },
  );

  it.each([390, 1280])(
    "renders a till's inherited Pass display lists and saved screen change accessibly at %ipx",
    async (width) => {
      await page.viewport(width, 900);
      const till: DeviceProfile = { ...profiles[0]!, capabilities: ["show-station", "show-expo"] };
      const api = stubApi(venuePrinters, {
        getDeviceProfile: vi.fn().mockResolvedValue(till),
        listStations: vi.fn().mockResolvedValue([
          {
            id: "s1",
            name: "Grill",
            displayOrder: 0,
            isDefault: false,
            active: true,
            showsRestOfOrder: false,
            warmAfterMinutes: 5,
            overdueAfterMinutes: 10,
            forgottenAfterMinutes: 15,
          },
        ]),
        listProfileKitchenScreens: vi.fn().mockResolvedValue([
          {
            profileId: "p1",
            screens: {
              pass_monitor: { stationIds: ["s1"], zoneIds: ["z1"] },
            },
          },
        ]),
        updateDeviceProfile: vi.fn().mockResolvedValue({
          ...till,
        }),
      });
      const { el, host } = await mountWidget<DeviceProfilesScreen>(
        "dashboard-device-profiles-screen",
        { api },
        theme,
      );
      await flush(el);
      await profileAction(el, "edit-p1");
      await flush(el);
      await selectProfileTab(el, "capabilities");
      expect(
        el.shadowRoot!.querySelector("[data-test=profile-pass-monitor-zone-z1]"),
      ).not.toBeNull();
      expect(el.scrollWidth).toBeLessThanOrEqual(width);
      await expectNoA11yViolations(host);
      const none = profileKitchenChoice(el, "")!;
      await userEvent.click(none);
      expect(none.getAttribute("aria-checked")).toBe("true");
      expect(el.shadowRoot!.querySelector("[data-test=profile-pass-monitor-zone-z1]")).toBeNull();
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
      await flush(el);
      await flush(el);
      expect(vi.mocked(api.updateDeviceProfile).mock.calls[0]?.[6]?.kitchenScreens).toEqual({});
      expect(el.scrollWidth).toBeLessThanOrEqual(width);
      await expectNoA11yViolations(host);
      await page.viewport(1280, 900);
    },
  );

  it.each([390, 1280])(
    "renders where a profile serves, who signs in and its field errors accessibly at %ipx",
    async (width) => {
      await page.viewport(width, 900);
      const { el, host } = await mountWidget<DeviceProfilesScreen>(
        "dashboard-device-profiles-screen",
        {
          api: stubApi(venuePrinters, {
            updateDeviceProfile: vi.fn().mockRejectedValue({
              code: "device_profile.access_invalid",
              params: { field: "startingZoneId", reason: "unavailable" },
            }),
          }),
        },
        theme,
      );
      await flush(el);
      await profileAction(el, "edit-p1");
      await flush(el);
      const toggle = (test: string, checked: boolean) =>
        el
          .shadowRoot!.querySelector(`[data-test=${test}]`)!
          .dispatchEvent(
            new CustomEvent("wt-change", { detail: { checked }, bubbles: true, composed: true }),
          );
      toggle("profile-every-zone", false);
      toggle("cap-show-schedule", true);
      await flush(el);
      await selectProfileTab(el, "where");
      expect(el.shadowRoot!.querySelector("[data-test=profile-zone-z2]")).not.toBeNull();
      await expectNoA11yViolations(host);
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
      await flush(el);
      for (const role of ["job-waiter", "job-chef"]) toggle(`profile-role-${role}`, false);
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=profile-save]")!.click();
      await flush(el);
      await selectProfileTab(el, "who");
      expect(el.shadowRoot!.querySelector("[data-test=admitted-people]")!.textContent).toContain(
        t("device_profiles.admitted_nobody"),
      );
      expect(el.scrollWidth).toBeLessThanOrEqual(width);
      await expectNoA11yViolations(host);
      await page.viewport(1280, 900);
    },
  );

  it("renders the line asking for a printer first accessibly", async () => {
    const { el, host } = await mountWidget<DeviceProfilesScreen>(
      "dashboard-device-profiles-screen",
      { api: stubApi([]) },
      theme,
    );
    await flush(el);
    await openNewProfile(el);
    await flush(el);
    await selectProfileTab(el, "equipment");
    expect(el.shadowRoot!.querySelector("[data-test=no-printers]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });
});

const retirementLooks = (["en-GB", "es-ES"] as const).flatMap((locale) =>
  (["light", "dark"] as const).flatMap((theme) =>
    [390, 1280].map((width) => ({ locale, theme, width })),
  ),
);
it.each(retirementLooks)(
  "A182 LOOK profile editor $locale $theme $width",
  async ({ locale, theme, width }) => {
    const previous = currentLocale();
    try {
      setLocale(locale);
      await page.viewport(width, 900);
      const { el, host } = await mountWidget<DeviceProfilesScreen>(
        "dashboard-device-profiles-screen",
        { api: stubApi() },
        theme,
      );
      host.style.height = "900px";
      host.style.overflow = "auto";
      await flush(el);
      await profileAction(el, "edit-p1");
      await flush(el);
      await expect
        .poll(() => el.shadowRoot!.querySelector("[data-test=profile-save]"))
        .not.toBeNull();
      expect(el.shadowRoot!.querySelector("[data-test=profile-name]")).not.toBeNull();
      expect(el.shadowRoot!.querySelector("[name=canvasId]")).toBeNull();
      expect(window.innerWidth).toBe(width);
      expect(getComputedStyle(host).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
      await page.screenshot({
        fullPage: false,
        path: `__screenshots__/a182-profile/${locale}-${theme}-${width}.png`,
      });
      host.scrollTop = host.scrollHeight;
      await page.screenshot({
        fullPage: false,
        path: `__screenshots__/a182-profile/${locale}-${theme}-${width}-bottom.png`,
      });
    } finally {
      setLocale(previous);
      await page.viewport(1280, 768);
    }
  },
);
