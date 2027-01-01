import {
  filingRefusalAlert,
  filingSummaryAlert,
} from "@waitron/dashboard-modules/src/testing/fiscal-filing.js";
import { page, userEvent } from "vitest/browser";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { setLocale } from "../i18n/t.js";
import { registerIcons } from "@waitron/ui";
import { DASHBOARD_ICONS } from "../icons.js";
import {
  cleanupWidgets,
  focusInAlertRows,
  inAlertRows,
  mountWidget,
  timesAcrossLines,
} from "./test-helpers.js";
import type { AlertView } from "../api/servers-api.js";
import "./alerts-bell.js";
import type { AlertsBell } from "./alerts-bell.js";

registerIcons(DASHBOARD_ICONS);
afterEach(() => {
  cleanupWidgets();
  setLocale("es-ES");
});

const event = (id: string, severity: AlertView["severity"] = "error"): AlertView => ({
  key: `incident:${id}`,
  kind: "event",
  code: "payment.refund_unresolved",
  params: { amount: "12.50", paymentRef: `pi_${id}` },
  severity,
  since: "2026-09-14T12:00:00.000Z",
  area: "payments",
});
const STEPPED = {
  confirmationId: "c2",
  source: "admin",
  person: "Ana",
  before: "2026-10-19T23:41:00.000Z",
  beforeOffsetMinutes: 120,
  after: "2026-10-20T00:05:00.000Z",
  afterOffsetMinutes: 120,
  stepMs: 1_440_000,
  direction: "forward",
  verified: true,
  unverified: false,
  byAdmin: true,
  byStaff: false,
};
const ongoing: AlertView = {
  key: "backup.disabled:local",
  kind: "ongoing",
  code: "backup.disabled",
  params: {},
  severity: "warning",
  since: null,
  area: "backup",
  screen: "backup",
};
// A real ongoing check produced by a server source: worded from its params and naming the screen
// that fixes it. The stub `ongoing` above is a bare placeholder.
const jobsWaiting: AlertView = {
  key: "printer.jobs_waiting:barra",
  kind: "ongoing",
  code: "printer.jobs_waiting",
  params: { printer: "Counter", count: 2 },
  severity: "warning",
  since: "2026-09-14T12:00:00.000Z",
  area: "printing",
  screen: "printers",
};
const notice: AlertView = { ...ongoing, key: "notice:local", severity: "notice" };
const suggestionsReady: AlertView = {
  key: "content.suggestions_ready",
  kind: "ongoing",
  code: "content.suggestions_ready_partly",
  params: { count: 1050, failed: 88 },
  severity: "notice",
  since: "2026-09-14T12:00:00.000Z",
  area: "content",
  screen: "translations",
};

const menu = (el: AlertsBell) => el.shadowRoot!.querySelector("wt-row-actions")!;
const popup = (el: AlertsBell) => menu(el).shadowRoot!.querySelector<HTMLElement>("[popover]")!;
const qa = (el: AlertsBell, sel: string) => inAlertRows(el.shadowRoot!, sel);
const q = (el: AlertsBell, sel: string): HTMLElement | null => qa(el, sel)[0] ?? null;
const focused = (el: AlertsBell) => focusInAlertRows(el.shadowRoot!);

describe("dashboard-alerts-bell", () => {
  it("keeps a refused action separate from the failed read and the alert rows", async () => {
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
      alerts: [event("1")],
      readError: { code: "server.internal" },
    });
    el.open();
    await el.updateComplete;
    expect(q(el, "[data-first-read-failed]")).not.toBeNull();
    await document.fonts.ready;
    const top = () => q(el, "ul")!.getBoundingClientRect().top;
    const before = top();
    el.error = "alert.not_found";
    await el.updateComplete;
    expect(q(el, ".list-refusal wt-banner")).not.toBeNull();
    expect(top()).toBe(before);
    expect(qa(el, "dashboard-alert-row")).toHaveLength(1);
    const dismissed = vi.fn();
    el.addEventListener("dismiss-alert-error", dismissed);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => dismissed.mock.calls.length).toBe(1);
  });
  it.each([390, 1280])("shows the See all action in a full panel at %d px", async (width) => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    onTestFinished(() => page.viewport(before.width, before.height));
    await page.viewport(width, 844);
    setLocale("ca-ES");
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
      alerts: Array.from({ length: 5 }, (_, i) => event(String(i))),
    });
    el.open();
    await document.fonts.ready;

    const panel = popup(el);
    const seeAll = q(el, "[data-test=alerts-see-all]")!;
    expect(panel.matches(":popover-open")).toBe(true);
    expect(panel.scrollHeight).toBeGreaterThan(panel.clientHeight);
    expect(seeAll.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      panel.getBoundingClientRect().bottom,
    );

    const buttons = qa(el, "[data-test=alert-handle]");
    const last = buttons.at(-1)!;
    const seeAllTop = seeAll.getBoundingClientRect().top;
    // Put the next Tab stop under the footer while it is still within the panel.
    panel.scrollTop += last.getBoundingClientRect().bottom - seeAllTop - 8;
    buttons.at(-2)!.focus({ preventScroll: true });
    await userEvent.tab();
    expect(focused(el)).toBe(last);
    expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      seeAll.getBoundingClientRect().top,
    );
  });

  it.each([
    ["ca-ES", "Alguna cosa requereix atenció"],
    ["ca-ES-valencia", "Alguna cosa requerix atenció"],
  ])("localises unknown alert details in %s", async (locale, fallback) => {
    setLocale(locale);
    const alert = { ...event("unknown", "notice"), code: "example.unknown", area: "backup" };
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", { alerts: [alert] });
    el.open();
    await el.updateComplete;

    expect.soft(q(el, "h2")!.textContent).toBe("Avisos");
    expect
      .soft(q(el, "[data-test=alerts-see-all]")!.textContent!.trim())
      .toBe("Mostra tots els avisos");
    expect.soft(q(el, "[data-test=alert-handle]")!.textContent!.trim()).toBe("Marca com a resolt");
    const item = q(el, "[data-test=alert-item]")!;
    expect.soft(item.firstElementChild!.textContent).toBe(fallback);
    const text = item.textContent!.replace(/\s+/g, " ");
    expect.soft(text).toContain("Informació · Còpies de seguretat");
    expect(text).toContain(alert.code);
  });

  it("names the bell in the singular when one alert is open", async () => {
    setLocale("es-ES");
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", { alerts: [event("1")] });

    const trigger = menu(el).shadowRoot!.querySelector("button")!;
    expect(trigger.getAttribute("aria-label")).toBe("Avisos, 1 abierto");
  });

  it("words the Translate all notice from its counts and offers the Translations screen", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
      alerts: [suggestionsReady],
      canOpen: (screen) => screen === "translations",
    });
    const item = qa(el, "[data-test=alert-item]")[0]!.textContent!.replace(/\s+/g, " ");
    expect(item).toContain(
      "Translations ready. Items to review: 1,050. Couldn't be done this time: 88.",
    );
    expect(item).toContain("Notice · Translations");
    expect(item).not.toContain("content.suggestions_ready_partly");
    expect(q(el, "[data-test=alert-go-to]")!.textContent!.trim()).toBe("Go to Translations");
    expect(q(el, "wt-count-badge")!.getAttribute("tone")).toBe("notice");
  });

  it.each([
    ["en-GB", "light", 400, "In Devices, assign it to a till"],
    ["en-GB", "dark", 1280, "In Devices, assign it to a till"],
    ["es-ES", "light", 1280, "En Dispositivos, asígnalo a un TPV"],
    ["es-ES", "dark", 400, "En Dispositivos, asígnalo a un TPV"],
  ] as const)(
    "shows a drawer reminder in %s, %s, at %ipx",
    async (locale, theme, width, guidance) => {
      const before = { width: window.innerWidth, height: window.innerHeight };
      await page.viewport(width, 800);
      setLocale(locale);
      try {
        const { el } = await mountWidget<AlertsBell>(
          "dashboard-alerts-bell",
          {
            alerts: [
              {
                ...ongoing,
                key: "drawer.close_overdue:back-bar:2026-11-21",
                code: "drawer.close_overdue_unassigned",
                params: { drawer: "Back bar" },
                area: "drawers",
                screen: "devices",
              },
            ],
            canOpen: (screen) => screen === "devices",
          },
          theme,
        );
        el.open();
        const item = q(el, "[data-test=alert-item]")!;
        expect(item.textContent).toContain("Back bar");
        expect(item.textContent).toContain(guidance);
        expect(q(el, "[data-test=alert-go-to]")?.textContent).toContain(
          locale === "en-GB" ? "Go to Devices" : "Ir a Dispositivos",
        );
        expect(item.scrollWidth).toBeLessThanOrEqual(item.clientWidth + 1);
      } finally {
        await page.viewport(before.width, before.height);
      }
    },
  );

  it("counts open alerts, red when any is an error and amber when any is a warning, and says the count", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
      alerts: [event("1", "warning"), event("2", "warning")],
    });
    const badge = q(el, "wt-count-badge")!;
    expect(badge.getAttribute("tone")).toBe("warning");
    expect((badge as unknown as { count: number }).count).toBe(2);
    expect(menu(el).getAttribute("label")).toBe("Alerts, 2 open");
    const trigger = menu(el).shadowRoot!.querySelector("button")!;
    const icon = trigger.querySelector("wt-icon")!.getBoundingClientRect();
    const count = badge.getBoundingClientRect();
    expect(trigger.getBoundingClientRect().width).toBe(44);
    expect(icon.width).toBe(18);
    expect(count.bottom <= icon.top || count.left >= icon.right).toBe(true);
    el.alerts = [event("1", "warning"), event("2", "error")];
    await el.updateComplete;
    expect(badge.getAttribute("tone")).toBe("error");
  });

  it("draws only notices in the notice tone, and lets a warning or an error outrank them", async () => {
    setLocale("en-GB");
    const { el, host } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
      alerts: [notice],
    });
    host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");
    host.style.setProperty("--wt-color-warning", "rgb(4, 5, 6)");
    el.open();
    const badge = q(el, "wt-count-badge")!;
    expect(badge.getAttribute("tone")).toBe("notice");
    const item = qa(el, "[data-test=alert-item]")[0]!;
    expect(getComputedStyle(item).borderInlineStartColor).toBe("rgb(1, 2, 3)");
    expect(item.textContent!.replace(/\s+/g, " ")).toContain("Notice · Backups");
    el.alerts = [notice, event("1", "warning")];
    await el.updateComplete;
    expect(badge.getAttribute("tone")).toBe("warning");
    expect(getComputedStyle(qa(el, "[data-test=alert-item]")[1]!).borderInlineStartColor).toBe(
      "rgb(4, 5, 6)",
    );
    el.alerts = [notice, event("2", "error")];
    await el.updateComplete;
    expect(badge.getAttribute("tone")).toBe("error");
  });

  it("says where an alert came from after its area", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
      alerts: [{ ...event("1"), source: "device", deviceId: "d1", deviceName: "Bar 1" }],
    });
    const item = q(el, "[data-test=alert-item]")!.textContent!.replace(/\s+/g, " ");
    expect(item).toContain("Problem · Card payments · Bar 1 · ");
  });

  it("lists at most five alerts with their wording, and always offers See all", async () => {
    setLocale("en-GB");
    const alerts = ["1", "2", "3", "4", "5", "6"].map((id) => event(id));
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", { alerts });
    expect(qa(el, "[data-test=alert-item]")).toHaveLength(5);
    expect(qa(el, "[data-test=alert-item]")[0]!.textContent).toContain(
      "A card refund of €12.50 has been waiting",
    );
    expect(q(el, "[data-test=alerts-see-all]")).not.toBeNull();
  });

  it("links a filing incident using the summary below the five displayed alerts", async () => {
    setLocale("en-GB");
    const incident = filingRefusalAlert("record/open");
    const summary = filingSummaryAlert("record/open", "record/other");
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
      alerts: [incident, ...["1", "2", "3", "4"].map((id) => event(id)), summary],
      canOpen: (screen: string) => screen === "fiscal-filing",
    });
    el.open();
    const item = qa(el, "[data-test=alert-item]")[0]!;
    const link = item.querySelector("a");
    expect(link?.getAttribute("href")).toBe("/fiscal-filing/case/record%2Fopen");
    expect(link?.textContent?.trim()).toBe("filing case");
    expect(link?.querySelector("wt-icon")).toBeNull();
    expect(item.querySelector("[data-test=alert-handle]")).not.toBeNull();
    expect(item.querySelector("[data-test=alert-go-to]")).not.toBeNull();
    await userEvent.click(link!);
    expect(popup(el).matches(":popover-open")).toBe(false);
  });

  it("shows a filing case summary as plain text without Fiscal filing access", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
      alerts: [filingSummaryAlert("record/open")],
      canOpen: (screen: string) => screen === "orders",
    });
    const item = qa(el, "[data-test=alert-item]")[0]!;
    expect(item.textContent).toContain("This filing case needs a decision.");
    expect(item.querySelector("a")).toBeNull();
    expect(item.querySelector("[data-test=alert-go-to]")).toBeNull();
  });

  it("never breaks a written time across two lines", async () => {
    setLocale("en-GB");
    const stepped = (n: number): AlertView => ({
      key: `incident:m${n}`,
      kind: "event",
      code: "clock.corrected",
      params: { ...STEPPED, person: "9".repeat(n) },
      severity: "error",
      since: "2026-10-19T09:16:00.000Z",
      area: "box",
    });
    const broken: string[] = [];
    let checked = 0;
    // The bell lists five at a time; forty name lengths slide the times along the whole line.
    for (let first = 1; first <= 40; first += 5) {
      const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
        alerts: Array.from({ length: 5 }, (_, n) => stepped(first + n)),
      });
      el.open();
      await el.updateComplete;
      const found = timesAcrossLines(
        qa(el, "[data-test=alert-item]").map((item) => item.firstElementChild!),
      );
      checked += found.checked;
      broken.push(...found.broken);
      cleanupWidgets();
    }
    expect(checked).toBe(80);
    expect(broken).toEqual([]);
  });

  it("shows an empty message when nothing is open", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", { alerts: [] });
    el.open();
    await el.updateComplete;
    expect(q(el, '[role="status"]')?.textContent?.trim()).toBe("Nothing needs attention.");
  });

  it.each([
    ["en-GB", "connection.failed", "Can't reach the box.", "Try again"],
    ["es-ES", "connection.timed_out", "No se puede conectar con el servidor.", "Reintentar"],
  ] as const)(
    "uses the connection failure notice in %s when the box cannot be reached",
    async (locale, code, title, retry) => {
      setLocale(locale);
      const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
        readError: { code },
      });
      el.open();
      expect(q(el, '[data-stage="unreachable"] [role="alert"]')?.textContent?.trim()).toBe(title);
      expect(q(el, "[data-first-read-retry]")?.textContent?.trim()).toBe(retry);
    },
  );

  it.each([
    [390, null],
    [1280, null],
    [390, { code: "server.internal" }],
    [1280, { code: "server.internal" }],
  ])(
    "floats a refusal in a bell with no rows at %i px and moves nothing (failed read: %o)",
    async (width, readError) => {
      const before = { width: window.innerWidth, height: window.innerHeight };
      onTestFinished(() => page.viewport(before.width, before.height));
      await page.viewport(width, 844);
      const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", { readError });
      el.open();
      await el.updateComplete;
      await document.fonts.ready;
      const over = q(el, readError ? "[data-keep-open]" : "h2")!;
      const seeAll = q(el, "[data-test=alerts-see-all]")!;
      const panel = popup(el);
      const places = () =>
        [over, seeAll, panel].map((part) => JSON.stringify(part.getBoundingClientRect()));
      const unmoved = places();
      el.error = "alert.not_found";
      await el.updateComplete;
      const banner = q(el, ".list-refusal wt-banner")!;
      await expect
        .poll(() => banner.shadowRoot!.querySelector('slot[name="message"]'))
        .not.toBeNull();
      expect(places()).toEqual(unmoved);
      const box = banner.getBoundingClientRect();
      expect(box.height).toBeGreaterThan(40);
      expect(box.top).toBeGreaterThanOrEqual(over.getBoundingClientRect().bottom);
      const under = readError ? seeAll : q(el, ".empty-read-message")!;
      expect(box.bottom).toBeGreaterThan(under.getBoundingClientRect().top);
      expect(box.bottom).toBeLessThanOrEqual(panel.getBoundingClientRect().bottom);
      expect(panel.scrollHeight).toBe(panel.clientHeight);
      el.error = null;
      await el.updateComplete;
      expect(places()).toEqual(unmoved);
    },
  );

  it("draws a tall refusal whole past the end of a bell with no rows", async () => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    onTestFinished(() => page.viewport(before.width, before.height));
    await page.viewport(390, 844);
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
      readError: { code: "server.internal" },
      error: "connection.failed",
    });
    el.style.setProperty("--wt-floating-refusal-font-size", "24px");
    el.open();
    const banner = q(el, ".list-refusal wt-banner")!;
    const end = () => banner.getBoundingClientRect();
    await expect
      .poll(() => end().bottom - popup(el).getBoundingClientRect().bottom)
      .toBeGreaterThan(8);
    expect(document.elementFromPoint(end().left + end().width / 2, end().bottom - 2)).toBe(el);
  });

  it("scrolls a bell with no rows to a refusal's Close in a window too short for it", async () => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    onTestFinished(() => page.viewport(before.width, before.height));
    await page.viewport(390, 160);
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
      readError: { code: "server.internal" },
      error: "alert.not_found",
    });
    el.addEventListener("dismiss-alert-error", () => (el.error = null));
    el.open();
    const refusal = () => q(el, ".list-refusal wt-banner");
    const close = () => refusal()!.shadowRoot!.querySelector("wt-icon-button")!;
    await expect.poll(() => close()?.checkVisibility()).toBe(true);
    await document.fonts.ready;
    expect(close().getBoundingClientRect().bottom).toBeGreaterThan(window.innerHeight);
    await userEvent.click(close());
    await expect.poll(refusal).toBeNull();
    expect(popup(el).matches(":popover-open")).toBe(true);
  });

  it("keeps See all reachable when the last alert disappears after a refusal", async () => {
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
      alerts: [event("1")],
      error: "alert.not_found",
    });
    el.open();
    el.alerts = [];
    await el.updateComplete;
    const seeAll = q(el, "[data-test=alerts-see-all]")!;
    const dismissed = vi.fn();
    el.addEventListener("dismiss-alert-error", dismissed);
    const banner = q(el, "wt-banner[role=alert]");
    expect(banner).not.toBeNull();
    await userEvent.click(banner!.shadowRoot!.querySelector("wt-icon-button")!);
    expect(dismissed).toHaveBeenCalledOnce();
    expect(popup(el).matches(":popover-open")).toBe(true);
    dismissed.mockClear();
    await userEvent.click(seeAll);
    await expect.poll(() => dismissed.mock.calls.length).toBe(1);
    expect(popup(el).matches(":popover-open")).toBe(false);
  });

  it("centres the empty sentence between the heading and See all", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {});
    el.open();
    const range = document.createRange();
    range.selectNodeContents(q(el, "h2")!);
    const heading = range.getBoundingClientRect();
    range.selectNodeContents(q(el, '[role="status"]')!);
    const sentence = range.getBoundingClientRect();
    const seeAll = q(el, "[data-test=alerts-see-all]")!.getBoundingClientRect();
    const above = sentence.top - heading.bottom;
    const below = seeAll.top - sentence.bottom;
    expect(Math.abs(above - below)).toBeLessThan(3);
  });

  it("asks to handle an event without closing the panel", async () => {
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", { alerts: [event("9")] });
    const handle = vi.fn();
    el.addEventListener("wt-alert-handle", handle);
    el.open();
    await userEvent.click(q(el, "[data-test=alert-handle]")!);
    expect(handle.mock.calls[0]![0].detail).toEqual({ incidentId: "9", key: "incident:9" });
    expect(popup(el).matches(":popover-open")).toBe(true);
  });

  it("keeps keyboard focus on Mark handled while its panel stays open", async () => {
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", { alerts: [event("9")] });
    const handled: unknown[] = [];
    el.addEventListener("wt-alert-handle", (event) => handled.push((event as CustomEvent).detail));
    el.open();
    el.focusPanel();
    await userEvent.keyboard("{Enter}");
    expect(handled).toEqual([{ incidentId: "9", key: "incident:9" }]);
    expect(popup(el).matches(":popover-open")).toBe(true);
    expect(focused(el)).toBe(q(el, "[data-test=alert-handle]"));
  });

  it("shows loading only on the Mark handled button of the alert being handled", async () => {
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
      alerts: [event("1"), event("2"), event("3")],
      busyKey: "incident:2",
    });
    const loading = qa(el, "[data-test=alert-handle]").map((b) => b.hasAttribute("loading"));
    expect(loading).toEqual([false, true, false]);
  });

  it("offers Go to only for an ongoing alert whose screen the session may open, and closes", async () => {
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
      alerts: [ongoing],
      canOpen: () => false,
    });
    expect(q(el, "[data-test=alert-go-to]")).toBeNull();
    el.canOpen = (screen) => screen === "backup";
    await el.updateComplete;
    const goTo = vi.fn();
    el.addEventListener("wt-alert-go-to", goTo);
    el.open();
    await userEvent.click(q(el, "[data-test=alert-go-to]")!);
    expect(goTo.mock.calls[0]![0].detail).toEqual({ screen: "backup" });
    expect(popup(el).matches(":popover-open")).toBe(false);
  });

  it("opens Diagnostics directly from a stopped bucket copy alert", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
      alerts: [
        { ...ongoing, code: "backup.stream_stopped", params: { reason: "litestream_unavailable" } },
      ],
      canOpen: (screen: string) => screen === "backup",
    });
    expect(q(el, "[data-test=alert-go-to-diagnostics]")).toBeNull();
    el.canOpen = () => true;
    await el.updateComplete;
    const goTo = vi.fn();
    el.addEventListener("wt-alert-go-to", goTo);
    el.open();
    await userEvent.click(q(el, "[data-test=alert-go-to-diagnostics]")!);
    expect(goTo.mock.calls[0]![0].detail).toEqual({ screen: "diagnostics" });
    expect(q(el, "[data-test=alert-go-to]")?.textContent).toContain("Go to Backups");
  });

  it("offers both Mark handled and Go to Check card payments for the held-payments alert", async () => {
    setLocale("en-GB");
    const held: AlertView = {
      ...event("7"),
      code: "payment.reconcile_held",
      params: { count: 2, payments: [] },
      screen: "check-card-payments",
    };
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
      alerts: [held],
      canOpen: (screen) => screen === "check-card-payments",
    });
    expect(q(el, "[data-test=alert-handle]")).not.toBeNull();
    const goTo = q(el, "[data-test=alert-go-to]")!;
    expect(goTo.textContent!.trim()).toBe("Go to Check card payments");
    const emitted = vi.fn();
    el.addEventListener("wt-alert-go-to", emitted);
    el.open();
    await userEvent.click(goTo);
    expect(emitted.mock.calls[0]![0].detail).toEqual({ screen: "check-card-payments" });
    setLocale("es-ES");
    await el.updateComplete;
    el.requestUpdate();
    await el.updateComplete;
    expect(q(el, "[data-test=alert-go-to]")!.textContent!.trim()).toBe(
      "Ir a Comprobar pagos con tarjeta",
    );
  });

  it("offers only Mark handled for an event that names no screen", async () => {
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
      alerts: [event("8")],
      canOpen: () => true,
    });
    expect(q(el, "[data-test=alert-handle]")).not.toBeNull();
    expect(q(el, "[data-test=alert-go-to]")).toBeNull();
  });

  it("renders a real ongoing check's wording and a Go to for its own screen, gated on permission", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
      alerts: [jobsWaiting],
      canOpen: () => false,
    });
    const item = qa(el, "[data-test=alert-item]")[0]!.textContent!;
    // Real wording from its params, not the generic fallback or the raw code.
    expect(item).toContain("2 print jobs are stuck at “Counter”.");
    expect(item).not.toContain("Something needs attention");
    expect(item).not.toContain("printer.jobs_waiting");
    // Without the screen's permission there is no way to reach it.
    expect(q(el, "[data-test=alert-go-to]")).toBeNull();

    el.canOpen = (screen) => screen === "printers";
    await el.updateComplete;
    const goTo = q(el, "[data-test=alert-go-to]")!;
    expect(goTo.textContent).toContain("Printers");
    const emitted = vi.fn();
    el.addEventListener("wt-alert-go-to", emitted);
    el.open();
    await userEvent.click(goTo);
    expect(emitted.mock.calls[0]![0].detail).toEqual({ screen: "printers" });
  });

  it("See all asks for the screen and closes the panel", async () => {
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", { alerts: [event("1")] });
    const seeAll = vi.fn();
    el.addEventListener("wt-alerts-see-all", seeAll);
    el.open();
    const action = q(el, "[data-test=alerts-see-all]") as HTMLElementTagNameMap["wt-button"];
    await action.updateComplete;
    expect(action.variant).toBe("secondary");
    await userEvent.click(action);
    expect(seeAll).toHaveBeenCalledOnce();
    expect(popup(el).matches(":popover-open")).toBe(false);
  });

  it("focusPanel moves keyboard focus to the panel's first button", async () => {
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", { alerts: [event("1")] });
    el.open();
    el.focusPanel();
    expect(focused(el)).toBe(q(el, "[data-test=alert-handle]"));
  });

  it("focusPanel reaches See all when no alert has a button", async () => {
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", { alerts: [] });
    el.open();
    el.focusPanel();
    expect(focused(el)).toBe(q(el, "[data-test=alerts-see-all]"));
  });

  it("shows a generic sentence and the raw code for an alert with no wording", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
      alerts: [{ ...event("1"), code: "mystery.thing" }],
    });
    const item = qa(el, "[data-test=alert-item]")[0]!.textContent!;
    expect(item).toContain("Something needs attention");
    expect(item).toContain("mystery.thing");
  });

  it("opens full width at phone width", async () => {
    const width = window.innerWidth,
      height = window.innerHeight;
    await page.viewport(400, 800);
    try {
      const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
        alerts: [event("1")],
      });
      el.open();
      const rect = popup(el).getBoundingClientRect();
      expect(rect.width).toBeGreaterThanOrEqual(400 - 2 * 8 - 1);
      expect(rect.left).toBeGreaterThanOrEqual(0);
      expect(rect.right).toBeLessThanOrEqual(400);
    } finally {
      await page.viewport(width, height);
    }
  });

  it("opens about 44 characters wide on a desktop screen", async () => {
    const width = window.innerWidth,
      height = window.innerHeight;
    await page.viewport(1280, 800);
    try {
      const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
        alerts: [event("1")],
      });
      el.open();
      // A probe in the same font as the panel says what 44ch is here.
      const probe = document.createElement("div");
      probe.style.width = "44ch";
      menu(el).shadowRoot!.append(probe);
      const expected = probe.getBoundingClientRect().width;
      probe.remove();
      expect(popup(el).getBoundingClientRect().width).toBeCloseTo(expected, 0);
    } finally {
      await page.viewport(width, height);
    }
  });

  // 44ch is wider than a 400px viewport, so the test above passes on the viewport cap alone; this one
  // needs the rule that fills the width wherever the shell shows its sidebar as a drawer.
  it("opens full width on a narrow screen wider than the panel", async () => {
    const width = window.innerWidth,
      height = window.innerHeight;
    await page.viewport(600, 800);
    try {
      const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
        alerts: [event("1")],
      });
      el.open();
      expect(popup(el).getBoundingClientRect().width).toBeGreaterThanOrEqual(600 - 2 * 8 - 1);
    } finally {
      await page.viewport(width, height);
    }
  });

  it("offers no Go to until it is told which screens the session may open", async () => {
    const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", { alerts: [ongoing] });
    expect(qa(el, "[data-test=alert-item]")).toHaveLength(1);
    expect(q(el, "[data-test=alert-go-to]")).toBeNull();
  });
});

describe("backup refused for lack of room", () => {
  it.each(["en", "es"])(
    "says how much room a backup needs and how much the disk has, in %s, and opens Backups",
    async (locale) => {
      setLocale(locale);
      const stopped: AlertView = {
        ...ongoing,
        key: "backup.run_stopped",
        code: "backup.run_stopped",
        severity: "error",
        params: {
          errorCode: "backup.staging_space_low",
          spaceLow: true,
          neededBytes: 6_300_000_000,
          availableBytes: 1_900_000_000,
        },
      };
      const { el } = await mountWidget<AlertsBell>("dashboard-alerts-bell", {
        alerts: [stopped],
        canOpen: (screen) => screen === "backup",
      });
      const message = q(el, "[data-test=alert-item]")!.textContent!;
      expect(message).toContain(
        locale === "en"
          ? "The last backup wasn't saved because this box's disk is too full. This backup needed 6.3 GB of free disk space, but only 1.9 GB was free. Free up space on this box's disk. Backups will restart automatically at the next scheduled time."
          : "La última copia de seguridad no se ha guardado porque el disco de este servidor está demasiado lleno. Esta copia necesitaba 6,3 GB libres en el disco, pero solo había 1,9 GB. Libera espacio en el disco de este servidor. Las copias se reanudarán automáticamente a la próxima hora programada.",
      );
      const navigate = vi.fn();
      el.addEventListener("wt-alert-go-to", navigate);
      el.open();
      await userEvent.click(q(el, "[data-test=alert-go-to]")!);
      expect(navigate).toHaveBeenCalledTimes(1);
      expect(navigate.mock.calls[0]![0].detail).toEqual({ screen: "backup" });
      expect(q(el, "[data-test=alert-handle]")).toBeNull();
    },
  );
});
