import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { WtButton, WtReportDialog, WtTextarea } from "@waitron/ui";
import { LiveData } from "@waitron/dashboard-kit";
import type { TrailEvent } from "@waitron/diagnostics";
import { DashboardApi } from "./api/client.js";
import type { DashboardApp } from "./dashboard-app.js";
import type { DashboardProblemReport } from "./problem-report.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { diag } from "./diagnostics.js";
import { setLocale } from "./i18n/t.js";
import { catalanDiagnostics } from "./i18n/strings/diagnostics.js";
import "./dashboard-app.js";

const initialUrl = location.href;
const navRows = (trail: TrailEvent[]) => trail.filter((row) => row.event === "nav");

afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
  history.replaceState(null, "", initialUrl);
  vi.unstubAllGlobals();
  setLocale("en-GB");
});
async function fixture(api?: DashboardApi, locale = "en-GB") {
  vi.stubGlobal("isSecureContext", true);
  setLocale(locale);
  const { el } = await mountWidget<DashboardProblemReport>("dashboard-problem-report", { api });
  const trigger = el.shadowRoot?.querySelector<WtButton>("[data-report-problem]");
  expect(trigger).toBeDefined();
  await userEvent.click(trigger!);
  await el.updateComplete;
  const dialog = el.shadowRoot!.querySelector<WtReportDialog>("wt-report-dialog")!;
  await dialog.updateComplete;
  return { el, dialog, trigger: trigger! };
}
function preview(dialog: WtReportDialog) {
  return dialog.shadowRoot!.querySelector("wt-text-preview")!.text;
}
async function describeProblem(dialog: WtReportDialog, value: string) {
  const field = dialog.shadowRoot!.querySelector<WtTextarea>("wt-textarea")!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("textarea")!;
  input.value = value;
  input.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true }));
  await dialog.updateComplete;
  await new Promise((resolve) => setTimeout(resolve, 0));
  await dialog.updateComplete;
}
function data(text: string) {
  return JSON.parse(text.split("```json\n")[1]!.split("\n```")[0]!);
}

it("offers reports on the box only while they can be saved", async ({ onTestFinished }) => {
  document.documentElement.setAttribute("data-box-guides", "");
  onTestFinished(() => document.documentElement.removeAttribute("data-box-guides"));
  const { el } = await mountWidget<DashboardProblemReport>("dashboard-problem-report", {});
  const entry = () => el.shadowRoot!.querySelector("[data-report-problem]");
  expect(entry()).toBeNull();
  el.api = new DashboardApi("");
  await el.updateComplete;
  expect(entry()).toBeTruthy();
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  window.dispatchEvent(new Event("offline"));
  await el.updateComplete;
  expect(entry()).toBeNull();
  online.mockReturnValue(true);
  window.dispatchEvent(new Event("online"));
  await el.updateComplete;
  expect(entry()).toBeTruthy();
});

it("hides the reporting entry when the browser has no secure context", async () => {
  vi.stubGlobal("isSecureContext", false);
  const { el } = await mountWidget<HTMLElement & { updateComplete: Promise<boolean> }>(
    "dashboard-problem-report",
    {},
  );
  expect(el.shadowRoot!.querySelector("[data-report-problem]")).toBeNull();
});

it("renders an icon-only 44px entry with a tooltip and accessible name", async () => {
  setLocale("en-GB");
  const { el } = await mountWidget<HTMLElement & { updateComplete: Promise<boolean> }>(
    "dashboard-problem-report",
    {},
  );
  const trigger = el.shadowRoot!.querySelector<WtButton>("[data-report-problem]")!;
  await trigger.updateComplete;
  await expect
    .element(trigger.shadowRoot!.querySelector("button")!)
    .toHaveAccessibleName("Report a problem");
  expect(trigger.title).toBe("Report a problem");
  const icon = trigger.querySelector("wt-icon")!;
  expect(trigger.textContent?.trim()).toBe("");
  expect(icon.getBoundingClientRect().width).toBe(18);
  expect(trigger.getBoundingClientRect().height).toBe(44);
  expect(trigger.getBoundingClientRect().width).toBe(44);
});

it.each([
  ["signed-out boot and failed recheck", "/overview", "refused", ["login"]],
  ["already signed in with a background recheck", "/", "recheck", ["my-schedule"]],
  ["direct zone repair", "/overview", "zone", ["zone-repair"]],
  [
    "retired invitation link",
    "/account?token=private-account-token&purpose=invitation",
    "account",
    ["login"],
  ],
  ["same-address sign-in", "/overview", "sign-in", ["login", "overview"]],
  ["canonical redirect after sign-in", "/", "sign-in", ["login", "overview"]],
  ["legacy redirect after sign-in", "/printing-rules", "sign-in", ["login", "prep-stations"]],
] as const)(
  "shows the navigation trail in the real dashboard banner report for %s",
  async (_name, path, session, screens) => {
    const before = navRows(diag.snapshot()).length;
    const signedIn = session === "recheck" || session === "zone";
    const signIn = session === "sign-in";
    const prepStations = path === "/printing-rules";
    vi.stubGlobal("isSecureContext", true);
    history.replaceState(null, "", path);
    vi.stubGlobal(
      "PublicKeyCredential",
      class {
        static isConditionalMediationAvailable = async () => false;
      },
    );
    let authenticated: boolean = signedIn;
    const getMe = vi.fn(async () => {
      if (!authenticated) throw { code: "management_session.required" };
      return {
        personId: "00000000-0000-4000-8000-000000000001",
        email: "ada@example.test",
        roleIds: ["manager"],
        locale: "en-GB",
        venueLocale: "en-GB",
        sessionDefault: "en-GB",
        permissions: prepStations
          ? ["venue.view", "venue.configure"]
          : signIn
            ? ["venue.view"]
            : [],
        modules: prepStations ? ["venue-service"] : [],
        tradingAdmission: { state: session === "zone" ? "invalid" : "ready" },
        venueName: "Report fixture",
      };
    });
    const { el: app } = await mountWidget<DashboardApp>("dashboard-app", {
      api: {
        liveData: new LiveData(),
        getMe,
        request: async (route: string) => {
          expect(route).toBe("/management-api/venue-service/routing");
          return {
            stationTimes: [],
            todayEnds: null,
            clockReadable: true,
            zones: [],
            categories: [],
            products: [],
            periods: [],
            cells: [],
            defaultStationId: null,
            stations: [],
            canMakeDefault: false,
          };
        },
        forgetLocales: () => {},
        getLocales: async () => ({
          locales: [{ code: "en-GB", label: "English" }],
          venueDefault: "en-GB",
          loginDefault: "en-GB",
          venueName: "Report fixture",
          onboardingIntent: "prepare",
        }),
        getGoogleConfig: async () => ({ configured: false }),
        getVenueTheme: async () => ({ hash: "waitron", css: "", logo: null }),
        getLegalAbout: async () => ({ release: null, build: "test" }),
        getContentLanguages: async () => ({ defaultLanguage: "en", languages: ["en"] }),
        listAlerts: async () => ({ visible: false, alerts: [] }),
        getDiskStop: async () => ({ stopped: false, deleted: null }),
        passkeySignals: async () => ({
          rpId: "localhost",
          userId: "YWRh",
          credentialIds: [],
          name: "ada@example.test",
          displayName: "Ada",
        }),
      } as unknown as DashboardApi,
    });
    await expect
      .poll(() =>
        app.shadowRoot!.querySelector(
          session === "zone"
            ? "dashboard-venue-zone-repair"
            : signedIn
              ? "[data-test=account-menu]"
              : "dashboard-login-screen",
        ),
      )
      .not.toBeNull();
    if (session === "recheck") {
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
      document.dispatchEvent(new Event("visibilitychange"));
      await expect.poll(() => getMe.mock.calls.length).toBe(2);
      await getMe.mock.results[1]!.value;
    } else if (!signedIn) {
      const login = app.shadowRoot!.querySelector("dashboard-login-screen")!;
      await expect.poll(() => login.checkingSession).toBe(false);
      if (session !== "account") {
        const replace = vi.spyOn(history, "replaceState");
        const push = vi.spyOn(history, "pushState");
        authenticated = signIn;
        login.dispatchEvent(new CustomEvent("logged-in", { bubbles: true, composed: true }));
        await expect.poll(() => getMe.mock.calls.length).toBe(2);
        await getMe.mock.results[1]!.value.catch(() => undefined);
        if (signIn) {
          const destination = prepStations ? "prep-stations" : "overview";
          await expect
            .poll(() => app.shadowRoot!.querySelector(`dashboard-${destination}-screen`))
            .not.toBeNull();
          expect(location.pathname).toBe(
            prepStations ? "/prep-stations/view/stations" : "/overview",
          );
        }
        if (path === "/overview") {
          expect(replace).not.toHaveBeenCalled();
          expect(push).not.toHaveBeenCalled();
        }
      } else {
        expect(getMe).toHaveBeenCalledOnce();
      }
    }
    const report = app.shadowRoot!.querySelector<HTMLElementTagNameMap["dashboard-problem-report"]>(
      "[data-test=brand-banner] dashboard-problem-report",
    )!;
    expect(report).not.toBeNull();
    await report.updateComplete;
    const trigger = report.shadowRoot!.querySelector<WtButton>("[data-report-problem]")!;
    await trigger.updateComplete;
    await userEvent.click(trigger.shadowRoot!.querySelector("button")!);
    await report.updateComplete;
    const dialog = report.shadowRoot!.querySelector<WtReportDialog>("wt-report-dialog")!;
    await dialog.updateComplete;
    expect(dialog.open).toBe(true);
    const snapshot = data(preview(dialog));
    expect(snapshot.app).toBe("dashboard");
    expect(
      navRows(snapshot.trail)
        .slice(before)
        .map(({ fields }) => fields),
    ).toEqual(screens.map((screen) => ({ screen })));
    expect(JSON.stringify(snapshot)).not.toContain("private-account-token");
  },
);

it("downloads exactly the visible file, releases its URL and makes no network or storage write", async () => {
  const { dialog } = await fixture();
  await describeProblem(dialog, "The bill is hard to read.");
  expect(dialog.shadowRoot!.querySelector("[data-save]")).toBeNull();
  const visible = preview(dialog),
    urls: string[] = [],
    blobs: Blob[] = [];
  const realURL = URL.createObjectURL.bind(URL);
  vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
    blobs.push(blob as Blob);
    const url = realURL(blob);
    urls.push(url);
    return url;
  });
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  const files: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    files.push(this.download);
  });
  const fetch = vi.fn(() => {
    throw new Error("Reporting must not use the network");
  });
  vi.stubGlobal("fetch", fetch);
  const storage = vi.spyOn(Storage.prototype, "setItem");
  const button = dialog.shadowRoot!.querySelector<WtButton>("[data-download]")!;
  await userEvent.click(button);
  expect(await blobs[0]!.text()).toBe(visible);
  expect(files).toEqual([`problem-report-${data(visible).id}.md`]);
  expect(revoke).toHaveBeenCalledWith(urls[0]);
  expect(document.querySelector(`a[href="${urls[0]}"]`)).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  expect(storage).not.toHaveBeenCalled();
});

it.each([
  ["ca-ES", "No es desa res al servidor"],
  ["ca-ES-valencia", "No es guarda res en el servidor"],
])("offers a description field and local download in %s", async (locale, scope) => {
  const { dialog } = await fixture(undefined, locale);
  const field = dialog.shadowRoot!.querySelector("wt-textarea")!;
  const download = dialog.shadowRoot!.querySelector<WtButton>("[data-download]")!;
  await Promise.all([field.updateComplete, download.updateComplete]);
  expect(dialog.shadowRoot!.querySelector("wt-modal > p")?.textContent).toContain(scope);
  expect(field.shadowRoot!.querySelector("textarea")!.labels?.[0]?.textContent?.trim()).toBe(
    catalanDiagnostics["problem_report.description"],
  );
  expect(download.textContent?.trim()).toBe(catalanDiagnostics["problem_report.download"]);
  expect(download.disabled).toBe(false);
});

it.each([
  ["", undefined, undefined, "Sent to Waitron Cloud."],
  [
    "Private staff note",
    "waiting",
    undefined,
    "Sent to Waitron Cloud. Your description is waiting for an administrator to send it.",
  ],
  ["Printer jammed", "queued", true, "Sent to Waitron Cloud. Your description is queued to send."],
] as const)(
  "sends the Cloud attachment with the requested description handling (%s)",
  async (text, result, admin, status) => {
    const urls: string[] = [];
    const api = new DashboardApi("", async (url, init) => {
      urls.push(`${init.method} ${url}`);
      if (init.method === "GET")
        return Response.json({
          available: true,
          id: "preview",
          attachment: '{"version":"1.2.3"}',
          admin,
        });
      if (url === "/management-api/problem-reports") return Response.json({});
      expect(init.body).toBe(text ? JSON.stringify({ description: text }) : undefined);
      return Response.json({ delivery: "sent", description: result });
    });
    const { el, dialog } = await fixture(api);
    if (text) await describeProblem(dialog, text);
    await expect
      .poll(
        () =>
          dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-text-preview"]>(
            "[data-cloud-preview]",
          )?.text,
      )
      .toBe('{"version":"1.2.3"}');
    expect(dialog.shadowRoot!.querySelector("[data-send]")).toBeNull();
    await userEvent.click(dialog.shadowRoot!.querySelector<WtButton>("[data-save]")!);
    await expect
      .poll(() => dialog.shadowRoot!.querySelector("wt-modal")?.heading)
      .toBe("Report saved");
    expect(urls).toEqual([
      "GET /management-api/problem-reports/preview",
      "POST /management-api/problem-reports",
    ]);
    await userEvent.click(dialog.shadowRoot!.querySelector<WtButton>("[data-send]")!);
    await expect
      .poll(() => dialog.shadowRoot!.querySelector('[role="status"]')?.textContent?.trim())
      .toBe(status);
    const online = vi.spyOn(navigator, "onLine", "get");
    for (const connected of [false, true]) {
      online.mockReturnValue(connected);
      window.dispatchEvent(new Event(connected ? "online" : "offline"));
      await el.updateComplete;
      await dialog.updateComplete;
      expect(dialog.shadowRoot!.querySelector('[role="status"]')?.textContent?.trim()).toBe(status);
      expect(dialog.shadowRoot!.querySelector("[data-send]")).toBeNull();
    }
    expect(urls).toEqual([
      "GET /management-api/problem-reports/preview",
      "POST /management-api/problem-reports",
      "POST /management-api/problem-reports/preview/send",
    ]);
  },
);

it.each([
  ["", "cloud.busy", "en-GB", "Could not send the report."],
  ["", "cloud.busy", "ca-ES", "No s’ha pogut enviar l’informe."],
  ["Printer jammed", "cloud.not_configured", "es-ES", "No se ha podido enviar el informe."],
  ["Printer jammed", "cloud.busy", "en-GB", "Could not send the report with the description."],
] as const)("recovery for %s and %s in %s", async (description, code, locale, message) => {
  const api = new DashboardApi("", async (url, init) =>
    url === "/management-api/problem-reports"
      ? Response.json({})
      : init.method === "GET"
        ? Response.json({ available: true, id: "preview", attachment: '{"version":"1.2.3"}' })
        : Response.json({ error: { code, params: {} } }, { status: 409 }),
  );
  const { dialog } = await fixture(api, locale);
  if (description) await describeProblem(dialog, description);
  await userEvent.click(dialog.shadowRoot!.querySelector<WtButton>("[data-save]")!);
  await expect.poll(() => dialog.shadowRoot!.querySelector("[data-send]")).not.toBeNull();
  await userEvent.click(dialog.shadowRoot!.querySelector<WtButton>("[data-send]")!);
  await expect.poll(() => dialog.shadowRoot!.querySelector("wt-form-actions")?.error).toBe(message);
  expect(dialog.shadowRoot!.querySelector<WtButton>("[data-download]")!.disabled).toBe(false);
});

it("reports a Spanish dashboard's language as Spanish", async () => {
  vi.stubGlobal("isSecureContext", true);
  setLocale("es-ES");
  const { el } = await mountWidget<DashboardProblemReport>("dashboard-problem-report", {});
  await userEvent.click(el.shadowRoot!.querySelector<WtButton>("[data-report-problem]")!);
  await el.updateComplete;
  const dialog = el.shadowRoot!.querySelector<WtReportDialog>("wt-report-dialog")!;
  await dialog.updateComplete;
  expect(data(preview(dialog)).client.locale).toBe("es");
});

it("keeps the Dashboard preview for download and retry when the box refuses the save", async () => {
  const files: unknown[] = [];
  const api = new DashboardApi("", async (_, init) => {
    if (init.method === "GET") return Response.json({ available: false });
    files.push(JSON.parse(String(init.body)));
    return files.length === 1
      ? Response.json({ error: { code: "problem_report.conflict", params: {} } }, { status: 409 })
      : Response.json({});
  });
  const { dialog } = await fixture(api);
  await describeProblem(dialog, "Printer jam");
  const root = dialog.shadowRoot!;
  const text = preview(dialog);
  const save = root.querySelector<WtButton>("[data-save]");
  expect(save).not.toBeNull();
  await userEvent.click(save!);
  await expect
    .poll(() => root.querySelector("wt-form-actions")?.error)
    .toBe("Request unsuccessful, please try again.");
  expect(preview(dialog)).toBe(text);
  expect(root.querySelector<WtButton>("[data-download]")!.disabled).toBe(false);
  await userEvent.click(save!);
  await expect.poll(() => root.querySelector("wt-modal")?.heading).toBe("Report saved");
  const file = { reportId: data(text).id, text, description: "Printer jam" };
  expect(files).toEqual([file, file]);
});

it("offers only download while offline and returns Save on reconnect", async () => {
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const { dialog } = await fixture(
    new DashboardApi("", async () => Response.json({ available: false })),
  );
  const root = dialog.shadowRoot!;
  expect(root.querySelector("[data-save]")).toBeNull();
  expect(root.querySelector<WtButton>("[data-download]")!.disabled).toBe(false);
  online.mockReturnValue(true);
  window.dispatchEvent(new Event("online"));
  await expect.poll(() => root.querySelector("[data-save]")).not.toBeNull();
});
