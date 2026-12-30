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
  saveTaxDetails?: DashboardApi["saveTaxDetails"],
) {
  const api = {
    liveData: new LiveData(),
    getVenueDetails,
    saveTaxDetails,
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

it("Install reads first and refreshes the Business name only after explicit Save", async () => {
  const model = venueDetailsFixture();
  let current = model;
  const save = vi.fn<DashboardApi["saveTaxDetails"]>(async ({ legalName }) => {
    current = { ...model, issuer: { ...model.issuer, legalName } };
    return { model: current };
  });
  const request = vi.fn(async (route: string, method: string) => {
    if (method === "GET") return { ...savedCard, revision: null };
    if (route.endsWith("/read"))
      return {
        outcome: "read",
        installed: false,
        nameDiffers: true,
        fingerprint: "abc",
        holder: { kind: "company", legalName: "New Company", taxId: model.issuer.taxId },
        validUntil: "2027-06-30T10:00:00Z",
      };
    if (route.endsWith("/check")) return { reason: "valid" };
    throw new Error(route);
  });
  const screen = await mount(
    async () => current,
    request,
    ["venue.view", "venue.configure", "fiscal.view", "system.manage"],
    save,
  );
  const card = () => certificateCard(screen)?.shadowRoot;
  await expect.poll(() => card()?.querySelector("[data-test=certificate-action]")).toBeTruthy();
  await userEvent.click(card()!.querySelector("[data-test=certificate-action]")!);
  const dialog = () => card()?.querySelector("dashboard-aeat-certificate-dialog")?.shadowRoot;
  const button = () => dialog()?.querySelector("[data-test=certificate-save]");
  await expect.poll(() => button()?.textContent?.trim()).toBe("Continue");
  const data = new DataTransfer();
  data.items.add(new File(["abc"], "new.p12"));
  const file = dialog()!.querySelector("wt-file-input")!.shadowRoot!.querySelector("input")!;
  file.files = data.files;
  file.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
  await userEvent.fill(
    dialog()!.querySelector("wt-input")!.shadowRoot!.querySelector("input")!,
    "secret",
  );
  await userEvent.click(button()!);
  await expect.poll(() => button()?.textContent?.trim()).toBe("Validate certificate");
  expect(request.mock.calls.map(([route]) => route.split("/").at(-1))).toEqual([
    "fiscal-certificate",
    "read",
  ]);
  await userEvent.click(button()!);
  await expect.poll(() => button()?.textContent?.trim()).toBe("Save");
  expect(save).not.toHaveBeenCalled();
  save.mockRejectedValueOnce({
    code: "sif.identity_change_waiting",
    params: { reason: "second_clock_missing" },
  });
  await userEvent.click(button()!);
  await expect
    .poll(() => dialog()?.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=taxId]")?.error)
    .toBe("The tax ID has not been changed. The box could not check its time.");
  expect(button()?.textContent?.trim()).toBe("Save");
  await userEvent.click(button()!);
  await expect.poll(() => dialog()).toBeUndefined();
  expect(save.mock.calls.at(-1)![0]).toEqual({
    expected: { legalName: "Issuer SL", taxId: "B12345674" },
    legalName: "New Company",
    taxId: "B12345674",
    certificate: { expectedRevision: null, pfxBase64: "YWJj", passphrase: "secret" },
  });
  await expect.poll(() => detailsPanel(screen)?.shadowRoot?.textContent).toContain("New Company");
});

it.each(["", "name", "head"])("Back keeps the name (conflict %s)", async (conflict) => {
  let other = false;
  const model = venueDetailsFixture();
  const request = vi.fn(async () => ({ ...savedCard, revision: null }));
  const save = vi.fn<DashboardApi["saveTaxDetails"]>(async () => ({ model }));
  const screen = await mount(
    async () => (other ? { ...model, issuer: { ...model.issuer, legalName: "Other Ltd" } } : model),
    request,
    ["venue.view", "venue.configure", "fiscal.view", "system.manage"],
    save,
  );
  const business = () => detailsPanel(screen)?.shadowRoot;
  await expect.poll(() => business()?.querySelector("[data-test=issuer]")).toBeTruthy();
  expect(business()!.textContent).toContain("Legal name and tax ID");
  await userEvent.click(business()!.querySelector("[data-test=change-tax-details]")!);
  const dialog = () =>
    certificateCard(screen)?.shadowRoot?.querySelector("dashboard-aeat-certificate-dialog")
      ?.shadowRoot;
  const name = () =>
    dialog()?.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=legalName]");
  await expect.poll(() => name()?.value).toBe("Issuer SL");
  const button = () =>
    dialog()!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=certificate-save]")!;
  expect(button().disabled).toBe(true);
  expect(dialog()!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=taxId]")!.disabled).toBe(
    true,
  );
  await userEvent.fill(name()!.shadowRoot!.querySelector("input")!, "Changed");
  await userEvent.click(dialog()!.querySelector("[data-test=choose-certificate]")!);
  expect(dialog()!.querySelector("wt-file-input")).toBeTruthy();
  await userEvent.click(dialog()!.querySelector("[slot=cancel]")!);
  expect(name()?.value).toBe("Changed");
  if (conflict) {
    other = true;
    save.mockRejectedValueOnce(
      conflict === "head"
        ? { code: "sif.identity_change_waiting", params: { reason: "head_moved" } }
        : { code: "venue.detail_changed", params: { field: "legalName" } },
    );
    await userEvent.click(button());
    if (conflict === "name")
      await expect.poll(() => name()?.error).toBe("The legal name changed in another session.");
    await expect.poll(() => business()?.textContent).toContain("Other Ltd");
    expect(name()?.value).toBe("Changed");
    await userEvent.click(button());
    await expect.poll(() => save.mock.calls.at(-1)?.[0].expected.legalName).toBe("Other Ltd");
    return;
  }
  save.mockRejectedValueOnce({
    code: "venue.detail_invalid",
    params: { field: "legalName", reason: "fiscal_format" },
  });
  await userEvent.click(button());
  await expect
    .poll(() => name()?.error)
    .toBe("Use at most 120 characters, without control characters.");
  await userEvent.fill(name()!.shadowRoot!.querySelector("input")!, "Changed Ltd");
  expect(name()?.error).toBe("");
  await userEvent.fill(name()!.shadowRoot!.querySelector("input")!, "Changed");
  await userEvent.click(button());
  await expect.poll(() => dialog()).toBeUndefined();
  expect(save.mock.calls.at(-1)![0]).toEqual({
    expected: { legalName: "Issuer SL", taxId: "B12345674" },
    legalName: "Changed",
    taxId: "B12345674",
  });
  expect(request.mock.calls.every((args: unknown[]) => args[1] === "GET")).toBe(true);
});

it("opens the manager sign-in for a reader and Cancel returns to Business", async () => {
  const screen = await mount(
    async () => venueDetailsFixture(),
    async () => savedCard,
    ["venue.view", "fiscal.view"],
  );
  const action = () =>
    certificateCard(screen)?.shadowRoot?.querySelector("[data-test=certificate-action]");
  await expect.poll(action).toBeTruthy();
  expect(detailsPanel(screen)?.shadowRoot?.textContent).toContain("Legal name and tax ID");
  expect(
    detailsPanel(screen)?.shadowRoot?.querySelector("[data-test=change-tax-details]"),
  ).toBeNull();
  await userEvent.click(action()!);
  const root = screen.getRootNode() as ShadowRoot;
  const prompt = () =>
    root.querySelector<HTMLElementTagNameMap["wt-dialog"]>("[data-test=permission-sign-in]");
  await expect
    .poll(() => prompt()?.heading)
    .toBe("Sign in as a manager to replace this certificate");
  await userEvent.click(prompt()!.querySelector("[data-test=permission-stop]")!);
  await expect.poll(prompt).toBeNull();
  expect(action()!.checkVisibility()).toBe(true);
  expect(
    certificateCard(screen)!.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog"),
  ).toBeNull();
});
