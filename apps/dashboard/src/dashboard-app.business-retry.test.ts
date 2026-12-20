import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { LiveData, type DashboardRequest } from "@waitron/dashboard-kit";
import type { DashboardApi } from "./api/client.js";
import { DashboardApp } from "./dashboard-app.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import { venueDetailsFixture } from "./testing/venue-details-fixture.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";

const savedCard = {
  filing: true,
  revision: "revision-1",
  timeZone: "Europe/Madrid",
  installed: null,
};
const timeout = { code: "connection.timed_out" };

let locale = "";
beforeEach(() => {
  locale = currentLocale();
  setLocale("en-GB");
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal(
    "PublicKeyCredential",
    class {
      static isConditionalMediationAvailable = async () => false;
    },
  );
});
afterEach(() => {
  cleanupWidgets();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  setLocale(locale);
});

async function mount(
  getVenueDetails: DashboardApi["getVenueDetails"],
  request: (path: string, method: string) => Promise<unknown>,
  permissions: string[],
) {
  const api = {
    liveData: new LiveData(),
    getVenueDetails,
    getMe: async () => ({
      personId: "p1",
      displayName: "Ada",
      email: "ada@example.com",
      roleIds: ["manager"],
      locale: "en-GB",
      venueLocale: "en-GB",
      sessionDefault: "en-GB",
      venueName: "Venue",
      modules: ["fiscal-verifactu"],
      permissions,
      sessionExpiresInSeconds: 1800,
      sessionIdleTimeoutSeconds: 1800,
    }),
    getGoogleConfig: async () => ({ configured: false }),
    getVenueTheme: async () => ({ hash: "waitron", css: "", logo: null }),
    getLegalAbout: async () => ({ release: null, build: "test" }),
    getContentLanguages: async () => ({ defaultLanguage: "en", languages: ["en"] }),
    forgetLocales: () => {},
    getLocales: async () => ({
      locales: [{ code: "en-GB", label: "English" }],
      venueDefault: "en-GB",
      loginDefault: "en-GB",
      venueName: "Venue",
    }),
    listAlerts: async () => ({ visible: false, alerts: [] }),
    getDiskStop: async () => ({ stopped: false, deleted: null }),
  } as unknown as DashboardApi;
  history.replaceState(null, "", "/venue-settings/view/business");
  const { el: app } = await mountWidget<DashboardApp>("dashboard-app", {
    api,
    request: request as unknown as DashboardRequest,
  });
  await expect
    .poll(() => app.shadowRoot!.querySelector("dashboard-venue-settings-screen"))
    .toBeTruthy();
  return app.shadowRoot!.querySelector("dashboard-venue-settings-screen")!;
}

const connection = () =>
  page
    .getByText("Can't reach the box.", { exact: true })
    .elements()
    .filter((element) => element.checkVisibility());
const retries = () =>
  page
    .getByRole("button", { name: "Try again", exact: true })
    .elements()
    .filter((element) => element.checkVisibility());

function hostsOf(element: Element): Element[] {
  const hosts: Element[] = [];
  for (let root = element.getRootNode(); root instanceof ShadowRoot; root = root.host.getRootNode())
    hosts.push(root.host);
  return hosts;
}
function certificateCard(screen: Element) {
  return screen.shadowRoot!.querySelector('[slot="business"] dashboard-aeat-certificate-card');
}
function detailsPanel(screen: Element) {
  return screen.shadowRoot!.querySelector('[slot="business"] dashboard-venue-details-panel');
}

it.each([
  [
    "a session that may change both",
    ["venue.view", "venue.configure", "fiscal.view", "system.manage"],
  ],
  ["a read-only session", ["venue.view", "fiscal.view"]],
])(
  "uses one Business connection retry for the details and certificate reads for %s",
  async (_name, permissions) => {
    let offline = true;
    const getVenueDetails = vi.fn(async () => {
      if (offline) throw timeout;
      return venueDetailsFixture();
    });
    const request = vi.fn(async (_path: string, method: string) => {
      if (method !== "GET") throw new Error(`unexpected ${method}`);
      if (offline) throw timeout;
      return savedCard;
    });
    const screen = await mount(getVenueDetails, request, permissions);
    await expect.poll(connection).toHaveLength(1);
    await expect.poll(retries).toHaveLength(1);
    const detailsReads = getVenueDetails.mock.calls.length;
    const certificateReads = request.mock.calls.length;
    expect(certificateReads).toBe(1);
    expect(
      page
        .getByRole("heading", { name: "AEAT certificate" })
        .elements()
        .filter((element) => element.checkVisibility()),
    ).toHaveLength(0);
    offline = false;

    retries()[0]!.focus();
    await userEvent.keyboard("{Enter}");

    await expect
      .poll(() => certificateCard(screen)?.shadowRoot?.querySelector("section")?.dataset.state)
      .toBe("loaded");
    await expect
      .poll(() => detailsPanel(screen)?.shadowRoot?.querySelector(".settings-card"))
      .toBeTruthy();
    expect(getVenueDetails).toHaveBeenCalledTimes(detailsReads + 1);
    expect(request).toHaveBeenCalledTimes(certificateReads + 1);
    expect(connection()).toHaveLength(0);
    await expect.poll(deepActiveElement).toBe(screen.shadowRoot!.querySelector("h1"));
  },
);

it("keeps a certificate read refused by the box in the certificate card", async () => {
  const request = vi.fn(async () => {
    throw { status: 500, code: "server.internal" };
  });
  const screen = await mount(async () => venueDetailsFixture(), request, [
    "venue.view",
    "fiscal.view",
  ]);
  await expect
    .poll(() => certificateCard(screen)?.shadowRoot?.textContent ?? "")
    .toContain("The AEAT certificate could not be loaded.");
  await expect
    .poll(() => detailsPanel(screen)?.shadowRoot?.querySelector(".settings-card"))
    .toBeTruthy();
  expect(connection()).toHaveLength(0);
  expect(retries()).toHaveLength(1);
  expect(hostsOf(retries()[0]!)).toContain(certificateCard(screen));
});
