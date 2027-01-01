import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import type { WtToast } from "@waitron/ui";
import {
  cleanupWidgets,
  firstInAlertRows,
  mountWidget,
  textInAlertRows,
  timesAcrossLines,
} from "./widgets/test-helpers.js";
import type { DashboardApp } from "./dashboard-app.js";
import "./dashboard-app.js";
import { setLocale } from "./i18n/t.js";
import { stubShellApi, type ShellLocale } from "./testing/venue-logo-fixture.js";
import type { AlertView } from "./api/servers-api.js";
import { areaLabel } from "./widgets/alert-format.js";

const station: AlertView = {
  key: "incident:s1",
  kind: "event",
  code: "route.released_at_closed_station",
  params: {
    station: "Upstairs bar",
    dishes: "Mojito, Chips",
    workingOrderId: "w1",
    orderNumber: 42,
    orderLabel: "Table 3",
  },
  severity: "warning",
  since: "2026-11-14T12:00:00.000Z",
  area: "kitchen",
};
const refusals: AlertView = {
  key: "incident:r1",
  kind: "event",
  code: "fiscal.filing_cases_open",
  params: { count: 5 },
  severity: "error",
  since: "2026-11-14T12:00:00.000Z",
  area: "fiscal",
};
const clock: AlertView = {
  key: "clock.disagrees",
  kind: "ongoing",
  code: "clock.disagrees",
  params: { count: 2, deviceAt: "2026-11-14T09:40:00.000Z", boxAt: "2026-11-14T08:05:00.000Z" },
  severity: "warning",
  since: null,
  area: "box",
  screen: "box-status",
};

const initialUrl = location.href;
const sidebarKey = "waitron-dashboard-sidebar-folded";
const initialSidebar = localStorage.getItem(sidebarKey);
let before = { width: 0, height: 0 };
afterEach(async () => {
  cleanupWidgets();
  history.replaceState(null, "", initialUrl);
  if (initialSidebar === null) localStorage.removeItem(sidebarKey);
  else localStorage.setItem(sidebarKey, initialSidebar);
  setLocale("es-ES");
  await page.viewport(before.width, before.height);
});

async function mountShell(locale: ShellLocale, alerts: AlertView[], width = 390) {
  before = { width: window.innerWidth, height: window.innerHeight };
  setLocale(locale);
  await page.viewport(width, 844);
  await vi.waitFor(() => expect(window.innerWidth).toBe(width));
  const api = stubShellApi(true, locale);
  const listAlerts = vi.fn().mockResolvedValue({ visible: true, alerts });
  Object.assign(api, {
    listAlerts,
    listHandledAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [] }),
    markIncidentHandled: vi.fn(),
  });
  const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
  return { el, api, listAlerts };
}

it.each([
  ["en-GB", 390],
  ["es-ES", 390],
  ["es-ES", 540],
  ["es-ES", 700],
  ["es-ES", 900],
  ["es-ES", 1024],
] as const)(
  "shows the whole alert and its area without panning (%s, %d px)",
  async (locale, width) => {
    history.replaceState(null, "", "/alerts");
    localStorage.setItem(sidebarKey, "false");
    const alerts: AlertView[] = [station, refusals];
    for (const area of ["backup", "drawers", "card_reader", "invoice_delivery"] as const)
      alerts.push({ ...refusals, key: `incident:${area}`, area });
    const { el } = await mountShell(locale, alerts, width);
    const tableIn = () =>
      el
        .shadowRoot!.querySelector("dashboard-alerts-screen")
        ?.shadowRoot?.querySelector("[data-test=open-alerts-table]");
    await expect
      .poll(() => tableIn()?.shadowRoot?.querySelectorAll("tbody tr").length)
      .toBe(alerts.length);
    if (width >= 900)
      expect(
        el.shadowRoot!.querySelector("[data-test=nav-toggle]")!.getAttribute("aria-expanded"),
      ).toBe("true");
    const table = tableIn()!;
    await document.fonts.ready;
    const scroll = table.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
    expect(scroll.scrollLeft).toBe(0);
    const box = scroll.getBoundingClientRect();
    await expect.poll(() => table.hasAttribute("phone-rows")).toBe(true);
    expect(scroll.scrollWidth).toBe(scroll.clientWidth);
    for (const [index, row] of [...table.shadowRoot!.querySelectorAll("tbody tr")].entries()) {
      const message = firstInAlertRows(row, "[data-test=alert-words]")!;
      const details = firstInAlertRows(row, "[data-test=alert-details]")!;
      const action = firstInAlertRows(row, '[data-test="alert-handle"]')!
        .shadowRoot!.querySelector("button")!
        .getBoundingClientRect();
      expect(action.left).toBeGreaterThanOrEqual(box.left);
      expect(action.right).toBeLessThanOrEqual(box.right);
      const linesOf = (element: HTMLElement) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return [...range.getClientRects()];
      };
      expect(linesOf(details).length).toBeGreaterThan(0);
      const lines = [...linesOf(message), ...linesOf(details)];
      expect(lines.length).toBeGreaterThan(1);
      const shown = textInAlertRows(row);
      for (const line of lines) {
        expect(line.left, shown).toBeGreaterThanOrEqual(box.left);
        expect(line.right, shown).toBeLessThanOrEqual(box.right);
        expect(line.bottom, shown).toBeLessThanOrEqual(action.top);
      }
      expect(details.textContent).toContain(areaLabel(alerts[index]!.area));
    }
  },
);

it.each(["en-GB", "es-ES"] as const)(
  "never splits a written time across two lines in the alert pop-up (%s)",
  async (locale) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    vi.setSystemTime(new Date("2026-11-20T12:00:00Z"));
    const { el, api, listAlerts } = await mountShell(locale, []);
    await expect.poll(() => listAlerts.mock.calls.length).toBeGreaterThan(0);
    listAlerts.mockResolvedValue({ visible: true, alerts: [clock] });
    api.liveData.invalidate([{ type: "incidents", id: "new" }]);
    const toast = el.shadowRoot!.querySelector<WtToast>("[data-test=alert-toast]")!;
    await vi.waitFor(() => expect(toast.open).toBe(true));
    await toast.updateComplete;
    await document.fonts.ready;
    const message = toast.shadowRoot!.querySelector(".message")!;
    let checked = 0;
    const split = new Set<string>();
    // Narrowing the pop-up a pixel at a time moves every break past both times.
    for (let width = 340; width >= 200; width -= 1) {
      toast.style.width = `${width}px`;
      const found = timesAcrossLines([message]);
      checked += found.checked;
      for (const time of found.broken) split.add(`${time} at ${width}px`);
    }
    expect(checked).toBe(2 * 141);
    expect([...split]).toEqual([]);
  },
);

it("takes the pop-up away when its alerts have gone, counts those left, and gives the focus back", async () => {
  history.replaceState(null, "", "/alerts");
  const { el, api, listAlerts } = await mountShell("en-GB", []);
  await expect.poll(() => listAlerts.mock.calls.length).toBeGreaterThan(0);
  const toast = el.shadowRoot!.querySelector<WtToast>("[data-test=alert-toast]")!;
  const read = (alerts: AlertView[]) => {
    listAlerts.mockResolvedValue({ visible: true, alerts });
    api.liveData.invalidate([{ type: "incidents", id: "new" }]);
  };
  const before = el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-toggle]")!;
  before.focus();
  read([station, refusals, clock]);
  await expect.poll(() => toast.message).toBe("3 new alerts");
  const focusClose = async () => {
    await toast.updateComplete;
    toast.shadowRoot!.querySelector<HTMLElement>(".close")!.focus();
    expect(el.shadowRoot!.activeElement).toBe(toast);
  };
  await focusClose();

  read([station, clock]);
  await expect.poll(() => toast.message).toBe("2 new alerts");
  expect(toast.tone).toBe("info");
  expect(el.shadowRoot!.activeElement).toBe(before);
  await focusClose();
  read([station]);
  await expect.poll(() => toast.message).toContain("Upstairs bar");
  expect(el.shadowRoot!.activeElement).toBe(toast);
  read([]);
  await expect.poll(() => toast.open).toBe(false);
  expect(el.shadowRoot!.activeElement).toBe(before);
});
