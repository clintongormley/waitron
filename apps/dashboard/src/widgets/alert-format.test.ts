import "@waitron/dashboard-modules";
import {
  filingRefusalAlert,
  filingSummaryAlert,
} from "@waitron/dashboard-modules/src/testing/fiscal-filing.js";
import { html, render } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { LiveData, t as tKit } from "@waitron/dashboard-kit";
import "@waitron/venue-service/dashboard";
import type { DashboardApi } from "../api/client.js";
import type { AlertView } from "../api/servers-api.js";
import { alertMessage } from "../i18n/alerts.js";
import { es } from "../i18n/strings.js";
import { setLocale, t } from "../i18n/t.js";
import {
  alertButtonTemplates,
  areaLabel,
  filingCaseLink,
  formatAlertTime,
  goToLabel,
  incidentIdOf,
  markAlertHandled,
  openFilingCaseIds,
  renderAlertMessage,
  screenTargetOf,
  severityLabel,
  sourceLabel,
  wholeTimesText,
} from "./alert-format.js";

afterEach(() => setLocale("es-ES"));

it.each([
  [1, true, "/fiscal-filing/case/record%2Fopen", "This filing case needs a decision."],
  [1, false, undefined, "This filing case needs a decision."],
  [2, true, undefined, "2 fiscal records need someone to decide what to do."],
])(
  "formats a summary for %i case(s) with Fiscal filing access %s",
  (count, allowed, href, text) => {
    setLocale("en-GB");
    const alert =
      count === 1
        ? filingSummaryAlert("record/open")
        : filingSummaryAlert("record/open", "record/other");
    const host = document.createElement("div");
    const link = filingCaseLink(
      alert,
      openFilingCaseIds([alert]),
      (screen) => allowed && screen === "fiscal-filing",
    );
    render(
      renderAlertMessage(alert, link, (url, label) => html`<a href=${url}>${label}</a>`),
      host,
    );
    expect(host.querySelector("a")?.getAttribute("href")).toBe(href);
    expect(host.textContent).toContain(text);
  },
);

it.each([
  ["record/open", true, "/fiscal-filing/case/record%2Fopen"],
  ["record/open", false, undefined],
  ["record/unlisted", true, undefined],
])("links incident record %s with Fiscal filing access %s", (record, allowed, href) => {
  setLocale("en-GB");
  const alert = filingRefusalAlert(record);
  const host = document.createElement("div");
  const link = filingCaseLink(
    alert,
    openFilingCaseIds([filingSummaryAlert("record/open")]),
    (screen) => allowed && screen === "fiscal-filing",
  );
  render(
    renderAlertMessage(alert, link, (url, label) => html`<a href=${url}>${label}</a>`),
    host,
  );
  expect(host.querySelector("a")?.getAttribute("href")).toBe(href);
  expect(host.textContent).toContain("A required field is missing");
  expect(host.textContent?.includes("This record has a filing case.")).toBe(href !== undefined);
});

it("reads the incident id only from an event key", () => {
  expect(incidentIdOf({ key: "incident:abc", kind: "event" })).toBe("abc");
  expect(incidentIdOf({ key: "backup.disabled:local", kind: "ongoing" })).toBeNull();
});

it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"] as const)(
  "names a customer without a till in %s",
  (locale) => {
    setLocale(locale);
    expect(sourceLabel({ source: "customer", deviceId: null })).toBe(t("orders.detail.customer"));
  },
);

it("names a device alert by its device and a job alert by its source, in the chosen language", () => {
  setLocale("en-GB");
  expect(sourceLabel({ source: "device", deviceId: "d1", deviceName: "Till 1" })).toBe("Till 1");
  expect(sourceLabel({ source: "device", deviceId: "d1", deviceName: null })).toBe("d1");
  expect(sourceLabel({ source: "device" })).toBe("");
  expect(sourceLabel({ source: "payment_check", deviceId: null, deviceName: null })).toBe(
    "Payment check",
  );
  expect(sourceLabel({ source: "operator_script", deviceId: null, deviceName: null })).toBe(
    "Operator script",
  );
  expect(sourceLabel({ source: "backup", deviceId: null, deviceName: null })).toBe("Backups");
  setLocale("es-ES");
  expect(sourceLabel({ source: "backup", deviceId: null, deviceName: null })).toBe(
    "Copias de seguridad",
  );
  expect(sourceLabel({ source: "payment_check", deviceId: null, deviceName: null })).toBe(
    "Comprobación de pagos",
  );
  expect(sourceLabel({ source: "operator_script", deviceId: null, deviceName: null })).toBe(
    "Script del operador",
  );
  // A source this dashboard has no name for is shown as stored, rather than as a missing key.
  expect(sourceLabel({ source: "new_job", deviceId: null, deviceName: null })).toBe("new_job");
  // An ongoing alert comes from no device and no job.
  expect(sourceLabel({})).toBe("");
});

it("offers an alert's screen only when the session may open it", () => {
  const canOpen = (screen: string) => screen === "backup";
  const alert = (kind: AlertView["kind"], screen?: string): Pick<AlertView, "kind" | "screen"> =>
    screen === undefined ? { kind } : { kind, screen };
  expect(screenTargetOf(alert("ongoing", "backup"), canOpen)).toBe("backup");
  expect(screenTargetOf(alert("ongoing", "printers"), canOpen)).toBeNull();
  expect(screenTargetOf(alert("ongoing"), canOpen)).toBeNull();
  expect(screenTargetOf(alert("event", "backup"), canOpen)).toBe("backup");
  expect(screenTargetOf(alert("event", "printers"), canOpen)).toBeNull();
  expect(screenTargetOf(alert("event"), canOpen)).toBeNull();
});

function handleApi(mark: () => Promise<void>) {
  const liveData = new LiveData();
  const invalidate = vi.spyOn(liveData, "invalidate");
  const api = { markIncidentHandled: vi.fn(mark), liveData } as unknown as DashboardApi;
  return { api, invalidate };
}

it("marks an incident handled and then refreshes everything reading incidents", async () => {
  const { api, invalidate } = handleApi(async () => {
    expect(invalidate).not.toHaveBeenCalled();
  });
  await markAlertHandled(api, "i1");
  expect(api.markIncidentHandled).toHaveBeenCalledWith("i1");
  expect(invalidate).toHaveBeenCalledWith([{ type: "incidents" }]);
});

it("refreshes nothing when the write fails or its caller has moved on", async () => {
  const failing = handleApi(() => Promise.reject({ code: "alert.not_found" }));
  await expect(markAlertHandled(failing.api, "i1")).rejects.toEqual({ code: "alert.not_found" });
  expect(failing.invalidate).not.toHaveBeenCalled();
  const stale = handleApi(async () => {});
  await markAlertHandled(stale.api, "i1", () => false);
  expect(stale.invalidate).not.toHaveBeenCalled();
});

it("labels areas and severities in the active language, keeping an unknown area as is", () => {
  setLocale("en-GB");
  expect(areaLabel("fiscal")).toBe("Tax filing");
  expect(areaLabel("mystery")).toBe("mystery");
  expect(severityLabel("error")).toBe("Problem");
  expect(severityLabel("warning")).toBe("Warning");
  setLocale("es-ES");
  expect(areaLabel("payments")).toBe("Pagos con tarjeta");
});

it("labels the kitchen area in both languages", () => {
  setLocale("en-GB");
  expect(areaLabel("kitchen")).toBe("Stations");
  setLocale("es-ES");
  expect(areaLabel("kitchen")).toBe(t("alerts.area.kitchen"));
});

it("names a Spanish warning differently from the alert column it sits under", () => {
  setLocale("es-ES");
  expect(severityLabel("warning")).toBe("Advertencia");
  expect(severityLabel("warning")).not.toBe(t("alerts.col_alert"));
});

it("labels a notice separately from the alert column it sits under", () => {
  setLocale("en-GB");
  expect(severityLabel("notice")).toBe("Notice");
  setLocale("es-ES");
  expect(severityLabel("notice")).toBe("Información");
  expect(severityLabel("notice")).not.toBe(t("alerts.col_alert"));
  expect(severityLabel("notice")).not.toBe(severityLabel("warning"));
  setLocale("gl-ES");
  expect(severityLabel("notice")).not.toBe(t("alerts.col_alert"));
  expect(severityLabel("notice")).not.toBe(severityLabel("warning"));
});

it.each([
  ["en-GB", "Go to Backups"],
  ["es-ES", "Ir a Copias de seguridad"],
  ["ca-ES", "Ves a Còpies de seguretat"],
  ["ca-ES-valencia", "Ves a Còpies de seguretat"],
])("names the Backups destination by its navigation label in %s", (locale, label) => {
  setLocale(locale);
  expect(goToLabel("backup")).toBe(label);
});

it.each(["ca-ES", "ca-ES-valencia"])(
  "uses the Prep stations page name in station-output alerts and their destination in %s",
  (locale) => {
    setLocale(locale);
    const pageName = tKit("nav.prep_stations");
    expect(tKit("prep.title")).toBe(pageName);
    expect(goToLabel("prep-stations")).toBe("Ves a Estacions de preparació");
    const params = { dishes: "Steak", orderNumber: 42, station: "Grill", printer: "Kitchen" };
    expect(alertMessage("station.printer_down", params, locale)).toContain(pageName);
  },
);

it("names a destination whose screen name is hyphenated by its navigation label", () => {
  setLocale("en-GB");
  expect(goToLabel("handover-intervals")).toBe("View payment differences");
  expect(alertMessage("handover.payment_difference", {}, "en-GB")).toBe(
    "The boxes recorded different payments after a switch.",
  );
  expect(goToLabel("translations")).toBe("Go to Translations");
  expect(goToLabel("device-profiles")).toBe("Go to Device profiles");
  expect(goToLabel("box-status")).toBe("Go to Box status");
  setLocale("es-ES");
  expect(goToLabel("box-status")).toBe(
    es["alerts.go_to"].replace("{screen}", es["nav.box_status"]),
  );
  expect(goToLabel("translations")).toBe("Ir a Traducciones");
});

it("labels the translations area in both languages", () => {
  setLocale("en-GB");
  expect(areaLabel("content")).toBe("Translations");
  setLocale("es-ES");
  expect(areaLabel("content")).toBe("Traducciones");
});

it("labels the box area in both languages", () => {
  setLocale("en-GB");
  expect(areaLabel("box")).toBe("Box");
  setLocale("es-ES");
  expect(areaLabel("box")).toBe(es["alerts.area.box"]);
  expect(areaLabel("box")).not.toBe("box");
});

it("names a destination with no navigation label by its screen name", () => {
  setLocale("en-GB");
  expect(goToLabel("no-such-screen")).toBe("Go to no-such-screen");
});

it("names a destination whose screen name holds a replacement pattern as written", () => {
  setLocale("en-GB");
  expect(goToLabel("screen-$&")).toBe("Go to screen-$&");
});

it("formats a time, and nothing for no time", () => {
  expect(formatAlertTime(null)).toBe("");
  // The browser project pins Chromium to UTC (vitest.config.ts), so a UTC instant reads as written.
  const iso = "2026-09-14T12:00:00.000Z";
  vi.setSystemTime(new Date("2026-09-15T12:00:00Z"));
  try {
    setLocale("en-GB");
    expect(formatAlertTime(iso)).toBe("Yesterday 12:00");
    setLocale("es-ES");
    expect(formatAlertTime(iso)).toBe("Ayer 12:00");
  } finally {
    vi.useRealTimers();
  }
});

it("joins every written time with no-break characters and leaves the rest of the text alone", () => {
  expect(wholeTimesText("From 2026-11-14 08:05 to 2026-11-14 09:40 - done 12-3")).toBe(
    "From 2026\u201111\u201114\u00a008:05 to 2026\u201111\u201114\u00a009:40 - done 12-3",
  );
});

it("labels the devices area in both languages", () => {
  setLocale("en-GB");
  expect(areaLabel("devices")).toBe("Devices");
  setLocale("es-ES");
  expect(areaLabel("devices")).toBe(es["nav.devices"]);
});

it.each(["ca-ES", "ca-ES-valencia"] as const)(
  "uses the filing heading and links only permitted cases in %s",
  (lang) => {
    setLocale(lang);
    expect(tKit("fiscal_filing.title")).toBe("Enviament fiscal");
    expect(goToLabel("fiscal-filing")).toBe("Ves a Enviament fiscal");
    const summary = filingSummaryAlert("record/open");
    for (const alert of [summary, filingRefusalAlert("record/open")]) {
      for (const allowed of [true, false]) {
        const host = document.createElement("div");
        const link = filingCaseLink(
          alert,
          openFilingCaseIds([summary]),
          (screen) => allowed && screen === "fiscal-filing",
        );
        render(
          renderAlertMessage(alert, link, (url, label) => html`<a href=${url}>${label}</a>`),
          host,
        );
        expect(host.querySelector("a")?.getAttribute("href")).toBe(
          allowed ? "/fiscal-filing/case/record%2Fopen" : undefined,
        );
        expect(host.textContent).toContain(
          alert === summary ? "necessita una decisió" : "ha rebutjat un registre de facturació",
        );
        expect(host.textContent).toContain("«Enviament fiscal»");
      }
    }
  },
);

it.each([
  ["clock.sync_off", "box-status", "/box-status/view/box/row/clock", "Go to Box status"],
  ["storage.disk_full", "box-status", "/box-status/view/box/row/disk", "Go to Box status"],
  ["upgrade.waiting", "box-status", "/box-status/view/upgrades/row/upgrade", "Go to Box status"],
  [
    "upgrade.system_available",
    "box-status",
    "/box-status/view/upgrades/row/system",
    "Go to Box status",
  ],
  [
    "upgrade.system_waiting",
    "box-status",
    "/box-status/view/upgrades/row/system",
    "Go to Box status",
  ],
  ["spare.system_behind", "box-status", "/box-status/view/box/row/spare", "Go to Box status"],
  ["spare.upgrade_failed", "box-status", "/box-status/view/box/row/spare", "Go to Box status"],
  ["job.failing", "box-status", "/box-status/view/box", "Go to Box status"],
  [
    "bill.closed_at_day_end",
    "orders",
    "/orders/closed/box/from/2026-12-28/to/2026-12-28",
    "See the bills",
  ],
])("opens the right destination for %s by link and by plain click", (code, screen, path, label) => {
  setLocale("en");
  const host = document.createElement("div");
  const alert = {
    ...filingSummaryAlert("one"),
    code,
    screen,
    area: "box",
    params: { businessDay: "2026-12-28" },
  };
  render(
    alertButtonTemplates(alert, { screen, incidentId: null, diagnostics: false }, false),
    host,
  );
  const button = host.querySelector("wt-button")!;
  expect(button.href).toBe(path);
  expect(button.textContent?.trim()).toBe(label);
  const clicked = vi.fn();
  host.addEventListener("wt-alert-go-to", clicked);
  button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  expect(clicked.mock.calls[0]?.[0].detail).toEqual({ screen, path });
});
