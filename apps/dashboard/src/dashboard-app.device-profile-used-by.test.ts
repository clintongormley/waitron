import "@waitron/dashboard-kit/src/testing/page-language.js";
import { tableDefaultWords } from "@waitron/ui/src/i18n/table-strings.js";
import { currentLocale } from "@waitron/dashboard-kit";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { navigationGuardFor } from "@waitron/ui";
import {
  device,
  deviceProfile,
  deviceScreen,
  mountProfileApp,
  profileScreen,
} from "./testing/device-settings-fixture.js";
import { t } from "./i18n/t.js";
import { profileAction, profileListRoot } from "./testing/profile-table.js";
import { cleanupWidgets } from "./widgets/test-helpers.js";

const otherProfile = { ...deviceProfile, id: "dp2", name: "Bar" };
const devices = [
  device,
  { ...device, id: "d2", label: "Bar terminal", deviceProfileId: "dp2" },
  { ...device, id: "d3", label: "Idle counter", active: false },
];
const viewKey = "waitron.devices.table";

afterEach(() => {
  cleanupWidgets();
  sessionStorage.removeItem(viewKey);
  vi.restoreAllMocks();
});

it("opens the count over a saved filter and keeps it through the device link and Back", async () => {
  const { app } = await mountProfileApp({
    path: "/devices",
    profiles: [deviceProfile, otherProfile],
    devices,
  });
  const table = () => deviceScreen(app)?.shadowRoot?.querySelector("wt-data-table");
  await expect.element(page.getByText("Bar terminal", { exact: true })).toBeVisible();
  table()!.chooseFilter("profile", ["dp2"]);
  await expect.element(page.getByText("Counter till", { exact: true })).not.toBeInTheDocument();

  await navigationGuardFor(window)!.write(new URL("/device-profiles", location.href));
  const count = () =>
    profileListRoot(profileScreen(app)).querySelector<HTMLAnchorElement>(
      'a[href="/devices/profile/dp1"]',
    );
  await expect.poll(() => count()?.textContent?.trim()).toBe("1 device");
  await userEvent.click(count()!);
  await expect.poll(() => location.pathname).toBe("/devices/profile/dp1");
  await expect.element(page.getByText("Counter till", { exact: true })).toBeVisible();
  await expect.element(page.getByText("Bar terminal", { exact: true })).not.toBeInTheDocument();
  await expect.element(page.getByText("Idle counter", { exact: true })).not.toBeInTheDocument();
  const detail = page.getByRole("link", { name: "Edit Counter till" });
  await expect.element(detail).toHaveAttribute("href", "/devices/profile/dp1/device/d1");
  expect(
    table()!.shadowRoot!.querySelector("[data-test=edit-device-d1]")?.getAttribute("href"),
  ).toBe("/devices/profile/dp1/device/d1");
  await detail.click();
  await expect.poll(() => location.pathname).toBe("/devices/profile/dp1/device/d1");
  history.back();
  await expect.poll(() => location.pathname).toBe("/devices/profile/dp1");
  await expect.element(page.getByText("Counter till", { exact: true })).toBeVisible();
  history.back();
  await expect.poll(() => location.pathname).toBe("/device-profiles");
  await navigationGuardFor(window)!.write(new URL("/devices", location.href));
  await expect.element(page.getByText("Bar terminal", { exact: true })).toBeVisible();
  await expect.element(page.getByText("Counter till", { exact: true })).not.toBeInTheDocument();
});

it("restores a filtered address on startup", async () => {
  await mountProfileApp({
    path: "/devices/profile/dp1",
    profiles: [deviceProfile, otherProfile],
    devices,
  });
  await expect.element(page.getByText("Counter till", { exact: true })).toBeVisible();
  await expect.element(page.getByText("Bar terminal", { exact: true })).not.toBeInTheDocument();
});

it("lets staff remove a linked profile when none of its devices are active", async () => {
  await mountProfileApp({
    path: "/devices/profile/dp1",
    devices: [{ ...device, active: false }],
  });
  const remove = page.getByRole("button", { name: /Remove .*Counter/ });
  await expect.element(remove).toBeVisible();
  await expect.element(page.getByRole("searchbox", { name: t("devices.search") })).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: tableDefaultWords(currentLocale()).filters }))
    .toBeVisible();
  await expect.element(page.getByText("Counter till", { exact: true })).not.toBeInTheDocument();
  await remove.click();
  await expect.poll(() => location.pathname).toBe("/devices");
  await expect.element(page.getByText("Counter till", { exact: true })).toBeVisible();
  await expect.element(remove).not.toBeInTheDocument();
});

it("keeps phone rows steady when the Used by tap target appears", async () => {
  const viewport: [number, number] = [innerWidth, innerHeight];
  onTestFinished(() => page.viewport(...viewport));
  await page.viewport(390, 844);
  let sendDevices!: () => void;
  const pending = new Promise<void>((resolve) => (sendDevices = resolve));
  const counterDevices = [device, { ...device, id: "counter-tablet", label: "Counter tablet" }];
  const { app } = await mountProfileApp({
    profiles: [{ ...deviceProfile, name: "Counter and service tablets" }],
    respond(path) {
      if (path === "/management-api/devices")
        return pending.then(() => Response.json(counterDevices));
    },
  });
  const root = () => profileListRoot(profileScreen(app));
  const row = () => root().querySelector('tr[data-row-key="dp1"]')!;
  const count = () => row().querySelector<HTMLAnchorElement>('a[href="/devices/profile/dp1"]');
  let loadingHeight: number;
  try {
    await vi.waitFor(() =>
      expect(row().querySelector('[part="profile-device-status"] wt-placeholder')).toBeVisible(),
    );
    loadingHeight = row().getBoundingClientRect().height;
  } finally {
    sendDevices();
  }
  await expect.poll(() => count()?.textContent?.trim()).toBe("2 devices");
  expect(row().getBoundingClientRect().height).toBeCloseTo(loadingHeight);
  const target = count()!.getBoundingClientRect();
  expect(target.height).toBeGreaterThanOrEqual(44);
  expect(target.width).toBeGreaterThanOrEqual(44);
  const title = row().querySelector('[data-test="profile-name-dp1"]')!.getBoundingClientRect();
  const midX = target.left + target.width / 2;
  expect(midX).toBeLessThan(title.right);
  expect(target.top).toBeGreaterThanOrEqual(title.bottom);
  expect(target.bottom).toBeLessThanOrEqual(row().getBoundingClientRect().bottom);
  expect(count()!.contains(root().elementFromPoint(midX, target.top + 1))).toBe(true);
  expect(count()!.contains(root().elementFromPoint(midX, target.bottom - 1))).toBe(true);
  expect(count()!.parentElement?.textContent).toContain("Till, phone or tablet");
  await userEvent.click(count()!);
  await expect.poll(() => location.pathname).toBe("/devices/profile/dp1");
});

it("aligns the phone table card with its search toolbar", async () => {
  const viewport: [number, number] = [innerWidth, innerHeight];
  onTestFinished(() => page.viewport(...viewport));
  await page.viewport(390, 844);
  const { app } = await mountProfileApp();
  await expect.element(page.getByText(deviceProfile.name, { exact: true })).toBeVisible();
  const root = profileListRoot(profileScreen(app));
  const card = root.querySelector(".scroll")!.getBoundingClientRect();
  const toolbar = root.querySelector('[part="toolbar"]')!.getBoundingClientRect();
  expect([card.left, card.right]).toEqual([toolbar.left, toolbar.right]);
});

it.each(["en-GB", "es-ES"] as const)(
  "fits the profile capabilities summary on one phone line in %s",
  async (locale) => {
    const viewport: [number, number] = [innerWidth, innerHeight];
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(390, 844);
    const { app } = await mountProfileApp({
      locale,
      profiles: [
        {
          ...deviceProfile,
          capabilities: [
            "take-orders",
            "take-cash",
            "integrated-card-payment",
            "print-receipt",
            "open-cash-drawer",
            "clock-in",
            "prepare-orders",
            "show-schedule",
          ],
        },
      ],
    });
    await expect.element(page.getByText(deviceProfile.name, { exact: true })).toBeVisible();
    const root = profileListRoot(profileScreen(app));
    const detail = root.querySelector(
      '[part="phone-row-detail"] [part="profile-line"]:last-child',
    )!;
    expect(detail.textContent).toContain(t("device_profiles.list.orders"));
    expect(detail.textContent).toMatch(/\+\d/);
    const range = document.createRange();
    range.selectNodeContents(detail);
    expect(range.getClientRects()).toHaveLength(1);
  },
);

it("opens the profile list from the sidebar without opening an editor", async () => {
  const viewport: [number, number] = [innerWidth, innerHeight];
  onTestFinished(() => page.viewport(...viewport));
  await page.viewport(1280, 800);
  const { app } = await mountProfileApp({ path: "/devices/profile/dp1", devices });
  const item = () =>
    app.shadowRoot!.querySelector<HTMLElement>(".sidebar [data-test=nav-device-profiles]");
  await expect.poll(item).toBeTruthy();
  await userEvent.click(item()!);
  await expect.poll(() => location.pathname).toBe("/device-profiles");
  await expect.element(page.getByRole("heading", { name: "Device profiles" })).toBeVisible();
});

it.each(["default", "monospace"])(
  "fits the full Spanish in-use action on one line on a phone (%s font)",
  async (font) => {
    const viewport: [number, number] = [innerWidth, innerHeight];
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(390, 844);
    const { app } = await mountProfileApp({ locale: "es-ES" });
    await expect.element(page.getByText("1 dispositivo", { exact: true })).toBeVisible();
    const profile = profileScreen(app);
    if (font === "monospace") profile.style.setProperty("--wt-font-family", font);
    await profileAction(profile, "delete-dp1");
    await expect
      .element(page.getByRole("button", { name: "Abrir estos dispositivos", exact: true }))
      .toBeVisible();
    await document.fonts.ready;

    const dialog = profile.shadowRoot!.querySelector("wt-delete-dialog")!.shadowRoot!;
    const openButton = dialog.querySelector('[data-test="delete-secondary"]')!;
    const line = document.createRange();
    line.selectNodeContents(openButton);
    expect(line.getClientRects()).toHaveLength(1);
    const keepBox = dialog.querySelector('[data-test="delete-cancel"]')!.getBoundingClientRect();
    const openBox = openButton.getBoundingClientRect();
    const footer = dialog.querySelector("wt-form-actions")!.getBoundingClientRect();
    expect(keepBox.height).toBeGreaterThanOrEqual(44);
    expect(openBox.height).toBeGreaterThanOrEqual(44);
    expect(openBox.left).toBeGreaterThanOrEqual(keepBox.right);
    expect(keepBox.left).toBeGreaterThanOrEqual(footer.left);
    expect(openBox.right).toBeLessThanOrEqual(footer.right);
  },
);

it("keeps unrelated devices off screen while the linked profile label loads", async () => {
  let sendProfiles!: (value: Response) => void;
  const pending = new Promise<Response>((resolve) => (sendProfiles = resolve));
  await mountProfileApp({
    path: "/devices/profile/dp1",
    respond(path) {
      if (path === "/management-api/device-profiles") return pending;
    },
    devices,
  });
  try {
    await expect
      .element(page.getByText("Counter till", { exact: true }), { timeout: 2000 })
      .toBeVisible();
    await expect
      .element(page.getByText("Bar terminal", { exact: true }), { timeout: 1000 })
      .not.toBeInTheDocument();
  } finally {
    sendProfiles(Response.json({ deviceProfiles: [deviceProfile, otherProfile] }));
  }
  await expect.element(page.getByText("Counter till", { exact: true })).toBeVisible();
});

it("keeps a saved No profile filter while the profile list loads", async () => {
  sessionStorage.setItem(viewKey, JSON.stringify({ filters: { profile: "none" } }));
  let sendProfiles!: () => void;
  const pending = new Promise<void>((resolve) => (sendProfiles = resolve));
  await mountProfileApp({
    path: "/devices",
    respond(path) {
      if (path === "/management-api/device-profiles")
        return pending.then(() => Response.json({ deviceProfiles: [deviceProfile] }));
    },
    devices: [device, { ...device, id: "spare", label: "Unassigned till", deviceProfileId: null }],
  });
  try {
    await expect.element(page.getByText("Unassigned till", { exact: true })).toBeVisible();
    await expect
      .element(page.getByText("Counter till", { exact: true }), { timeout: 1000 })
      .not.toBeInTheDocument();
  } finally {
    sendProfiles();
  }
  await expect.element(page.getByText("Unassigned till", { exact: true })).toBeVisible();
  await expect.element(page.getByText("Counter till", { exact: true })).not.toBeInTheDocument();
});

it("keeps a filter selected in Devices after leaving a linked view", async () => {
  const { app } = await mountProfileApp({
    path: "/devices/profile/dp1",
    profiles: [deviceProfile, otherProfile],
    devices,
  });
  const table = () => deviceScreen(app).shadowRoot!.querySelector("wt-data-table")!;
  await expect.element(page.getByText("Counter till", { exact: true })).toBeVisible();
  table().chooseFilter("profile", ["dp2"]);
  await expect.poll(() => location.pathname).toBe("/devices");
  await navigationGuardFor(window)!.write(new URL("/device-profiles", location.href));
  await navigationGuardFor(window)!.write(new URL("/devices", location.href));
  await expect.element(page.getByText("Bar terminal", { exact: true })).toBeVisible();
  await expect.element(page.getByText("Counter till", { exact: true })).not.toBeInTheDocument();
});

it.each(["stop", "allowed", "refused"])(
  "requires current hardware rights to open devices after %s",
  async (outcome) => {
    const permissions = ["venue.view", "venue.configure"];
    let signedIn = false;
    const { app, fetchImpl } = await mountProfileApp({
      permissions,
      respond(path, init) {
        if (init.method === "DELETE" && path === "/management-api/device-profiles/dp1")
          return Promise.resolve(
            Response.json({ error: { code: "device_profile.in_use" } }, { status: 409 }),
          );
        if (path === "/management-api/session" && init.method === "POST") {
          signedIn = true;
          if (outcome === "allowed") permissions.push("hardware.manage");
          return Promise.resolve(Response.json({ personId: "p1", offerPasskey: false }));
        }
      },
    });
    const profile = profileScreen(app);
    await expect.element(page.getByText("Counter", { exact: true })).toBeVisible();
    await expect
      .element(page.getByRole("columnheader", { name: "Used by" }))
      .not.toBeInTheDocument();
    expect(fetchImpl.mock.calls.some(([path]) => path === "/management-api/devices")).toBe(false);
    await profileAction(profile, "delete-dp1");
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect
      .element(page.getByText("This profile is still assigned to a device."))
      .toBeVisible();
    const open = page.getByRole("button", { name: "Open these devices" });
    await expect.element(open, { timeout: 1000 }).toBeVisible();
    await open.click();
    await expect.element(page.getByRole("button", { name: "Cancel" })).toBeVisible();
    const signIn = app.shadowRoot!.querySelector("[data-test=permission-sign-in]")!;
    expect((signIn as HTMLElementTagNameMap["wt-dialog"]).heading).toBe(
      "Sign in as a manager to see these devices",
    );
    expect(signIn.querySelector("p")).toBeNull();
    if (outcome === "stop") {
      await page.getByRole("button", { name: "Cancel" }).click();
    } else {
      const login = app.shadowRoot!.querySelector("dashboard-login-screen")!;
      const field = (name: string) =>
        login.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(`[name=${name}]`);
      await vi.waitFor(() =>
        expect(field("email")?.shadowRoot?.querySelector("input")).toBeTruthy(),
      );
      await userEvent.fill(
        field("email")!.shadowRoot!.querySelector("input")!,
        "administrator@example.test",
      );
      login.shadowRoot!.querySelector<HTMLElement>("[data-test=continue]")!.click();
      await vi.waitFor(() =>
        expect(field("password")?.shadowRoot?.querySelector("input")).toBeTruthy(),
      );
      await userEvent.fill(
        field("password")!.shadowRoot!.querySelector("input")!,
        "synthetic-secret-731",
      );
      login.shadowRoot!.querySelector<HTMLElement>("[data-test=submit]")!.click();
      await expect.poll(() => signedIn).toBe(true);
    }
    await expect.element(page.getByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    await expect
      .poll(() => location.pathname)
      .toBe(outcome === "allowed" ? "/devices/profile/dp1" : "/device-profiles");
    expect(fetchImpl.mock.calls.filter(([, init]) => init.method === "DELETE")).toHaveLength(1);
  },
);
