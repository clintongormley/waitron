import { page, userEvent } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget, timesAcrossLines } from "../widgets/test-helpers.js";
import { chooseOptions, tableSearchInput } from "@waitron/ui/src/test-helpers.js";
import { LiveData } from "@waitron/dashboard-kit";
import "@waitron/venue-service/dashboard";
import type { DashboardApi } from "../api/client.js";
import type { AlertView, AlertsResponse } from "../api/servers-api.js";
import "./alerts-screen.js";
import type { AlertsScreen } from "./alerts-screen.js";

const open: AlertView = {
  key: "incident:i1",
  kind: "event",
  code: "payment.refund_unresolved",
  params: { amount: "12.50", paymentRef: "pi_1" },
  severity: "error",
  since: "2026-09-14T12:00:00.000Z",
  area: "payments",
};
const handled: AlertView = {
  ...open,
  key: "incident:i2",
  handledAt: "2026-09-14T13:00:00.000Z",
  handledBy: "Marta",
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
const filingCase: AlertView = {
  key: "fiscal.filing_cases_open",
  kind: "ongoing",
  code: "fiscal.filing_cases_open",
  params: { count: 1, registroId: "3f2b1c9e-4e56-4ba7-8fd5-49f772ac6b23" },
  severity: "error",
  since: open.since,
  area: "fiscal",
  screen: "fiscal-filing",
};

function stubApi(overrides: Partial<Record<keyof DashboardApi, unknown>> = {}): DashboardApi {
  return {
    listAlerts: vi
      .fn()
      .mockResolvedValue({ visible: true, alerts: [open, ongoing] } satisfies AlertsResponse),
    listHandledAlerts: vi
      .fn()
      .mockResolvedValue({ visible: true, alerts: [handled] } satisfies AlertsResponse),
    markIncidentHandled: vi.fn().mockResolvedValue(undefined),
    // A real LiveData: marking handled refreshes through invalidation, as in the running app.
    liveData: new LiveData(),
    ...overrides,
  } as unknown as DashboardApi;
}

const flush = async (el: AlertsScreen) => {
  await new Promise((r) => setTimeout(r, 0));
  await el.updateComplete;
};
const rows = (el: AlertsScreen, test: string) =>
  el.shadowRoot!.querySelector(`[data-test=${test}]`)!.shadowRoot!.querySelectorAll("tbody tr");

// Each table remembers its view in sessionStorage and its chosen columns in localStorage.
const viewKeys = ["waitron.alerts.open.table", "waitron.alerts.handled.table"];
function forgetViews() {
  for (const key of viewKeys) {
    sessionStorage.removeItem(key);
    localStorage.removeItem(`${key}:columns`);
  }
}

beforeEach(() => {
  setLocale("en-GB");
  history.replaceState(null, "", "/alerts");
  forgetViews();
});
afterEach(() => {
  cleanupWidgets();
  setLocale("es-ES");
  forgetViews();
});

describe("dashboard-alerts-screen", () => {
  it("keeps long Catalan alert words inside the message column on a phone", async () => {
    setLocale("ca-ES");
    const alert: AlertView = {
      ...open,
      code: "route.released_at_closed_station",
      params: { orderNumber: 42, dishes: "Chips", station: "Upstairs bar" },
      area: "kitchen",
    };
    const listAlerts = vi.fn().mockResolvedValue({ visible: true, alerts: [alert] });
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
      api: stubApi({ listAlerts }),
    });
    el.style.inlineSize = "358px";
    await flush(el);
    await document.fonts.ready;

    const message = rows(el, "open-alerts-table")[0]!.querySelector('[part="alert-message"]')!;
    expect(message.textContent).toContain("desactivada.");
    expect(getComputedStyle(message).hyphens).toBe("auto");
    const text = document.createRange();
    text.selectNodeContents(message);
    expect(text.getBoundingClientRect().right).toBeLessThanOrEqual(
      message.getBoundingClientRect().right,
    );
  });

  it.each([780, 948])(
    "fits the Catalan Prep stations action on one line at %d px",
    async (width) => {
      setLocale("ca-ES");
      const alert: AlertView = {
        ...open,
        code: "route.dish_not_sent",
        params: { orderNumber: 43, dishes: "Salad", allergyUnanswered: true },
        area: "kitchen",
        screen: "prep-stations",
      };
      const listAlerts = vi.fn().mockResolvedValue({
        visible: true,
        alerts: [alert],
      });
      const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
        api: stubApi({ listAlerts }),
        canOpen: () => true,
      });
      el.style.inlineSize = `${width}px`;
      await flush(el);
      await document.fonts.ready;

      const row = rows(el, "open-alerts-table")[0]!;
      const button = row.querySelector('[data-test="alert-go-to"]')!;
      expect(button.textContent).toBe("Ves a Estacions de preparació");
      const text = document.createRange();
      text.selectNodeContents(button);
      expect(text.getClientRects()).toHaveLength(1);
      const actions = row.lastElementChild!.getBoundingClientRect();
      for (const cell of row.querySelectorAll('[part="alert-area"], [part="alert-since"]')) {
        text.selectNodeContents(cell);
        expect(text.getBoundingClientRect().right).toBeLessThanOrEqual(actions.left);
      }
    },
  );

  it.each([
    ["ca-ES", "Cerca avisos oberts"],
    ["ca-ES-valencia", "Busca avisos oberts"],
  ])("localises the open Alerts list in %s", async (locale, search) => {
    setLocale(locale);
    const alert: AlertView = { ...open, source: "payment_check" };
    const listAlerts = vi.fn().mockResolvedValue({ visible: true, alerts: [alert] });
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
      api: stubApi({ listAlerts }),
    });
    await flush(el);

    const tabs = el.shadowRoot!.querySelector("wt-tabs")!.shadowRoot!;
    expect
      .soft(
        [...tabs.querySelectorAll<HTMLButtonElement>('[role="tab"]')].map((tab) => tab.innerText),
      )
      .toEqual(["Oberts", "Resolts"]);
    const table = el.shadowRoot!.querySelector("[data-test=open-alerts-table]")!.shadowRoot!;
    expect.soft(tableSearchInput(table).placeholder).toBe(search);
    const row = rows(el, "open-alerts-table")[0]!;
    expect
      .soft(row.querySelector('[part="alert-message"]')!.textContent)
      .toContain("Problema · Comprovació de pagaments");
    expect(row.querySelector('[part="alert-area"]')!.textContent).toBe("Pagaments amb targeta");
  });

  it("shows open alerts on the Open tab, with wording, and records the tab in the URL", async () => {
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api: stubApi() });
    await flush(el);
    expect(rows(el, "open-alerts-table")).toHaveLength(2);
    expect(rows(el, "open-alerts-table")[0]!.textContent).toContain(
      "A card refund of €12.50 has been waiting",
    );
    expect(location.pathname).toBe("/alerts/view/open");
  });

  it.each([
    {
      count: 1,
      allowed: true,
      href: "/fiscal-filing/case/3f2b1c9e-4e56-4ba7-8fd5-49f772ac6b23",
      message: "This filing case needs a decision.",
    },
    { count: 1, allowed: false, href: null, message: "This filing case needs a decision." },
    {
      count: 2,
      allowed: true,
      href: null,
      message: "2 fiscal records need someone to decide what to do.",
    },
  ])(
    "renders the filing summary for $count case(s) with Fiscal filing access $allowed",
    async ({ count, allowed, href, message }) => {
      const alert: AlertView = {
        ...filingCase,
        params: count === 1 ? filingCase.params : { count },
      };
      const listAlerts = vi.fn().mockResolvedValue({ visible: true, alerts: [alert] });
      const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
        api: stubApi({ listAlerts }),
        canOpen: (screen: string) => screen !== "fiscal-filing" || allowed,
      });
      await flush(el);

      const row = rows(el, "open-alerts-table")[0]!;
      const cell = row.querySelector('[part="alert-message"]')!;
      const links = [...cell.querySelectorAll("a")];
      expect
        .soft(links.map((link) => [link.textContent, link.getAttribute("href")]))
        .toEqual(href === null ? [] : [["filing case", href]]);
      expect.soft(cell.textContent).toContain(message);
      const goTo = row.querySelector<HTMLElement>('[data-test="alert-go-to"]');
      if (allowed) {
        const navigate = vi.fn();
        el.addEventListener("wt-alert-go-to", navigate);
        goTo!.click();
        expect(navigate).toHaveBeenCalledWith(
          expect.objectContaining({ detail: { screen: "fiscal-filing" } }),
        );
      } else {
        expect(goTo).toBeNull();
      }
    },
  );

  it.each([true, false])(
    "matches filing incident links on both tabs with Fiscal filing access %s",
    async (allowed) => {
      const refused: AlertView = {
        ...open,
        code: "fiscal.registro_rechazado",
        params: { registroId: "record/open", codigo: 1100, mensaje: "A required field is missing" },
        area: "fiscal",
        screen: "fiscal-filing",
      };
      const drift: AlertView = {
        ...handled,
        key: "incident:drift",
        code: "fiscal.reconcile_drift_errores",
        params: { registroId: "record/handled", numSerieFactura: "T1/42" },
        area: "fiscal",
      };
      const unlisted: AlertView = {
        ...refused,
        key: "incident:unlisted",
        params: { ...refused.params, registroId: "record/unlisted" },
      };
      const summary: AlertView = {
        ...filingCase,
        params: { count: 2, openCaseRecordIds: ["record/open", "record/handled"] },
      };
      const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
        api: stubApi({
          listAlerts: vi
            .fn()
            .mockResolvedValue({ visible: true, alerts: [refused, unlisted, summary] }),
          listHandledAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [drift, handled] }),
        }),
        canOpen: (screen: string) => allowed && screen === "fiscal-filing",
      });
      await flush(el);

      const openRows = rows(el, "open-alerts-table");
      const refusedMessage = openRows[0]!.querySelector('[part="alert-message"]')!;
      const unlistedMessage = openRows[1]!.querySelector('[part="alert-message"]')!;
      expect(refusedMessage.querySelector("a")?.getAttribute("href")).toBe(
        allowed ? "/fiscal-filing/case/record%2Fopen" : undefined,
      );
      expect(unlistedMessage.querySelector("a")).toBeNull();
      expect(unlistedMessage.textContent).not.toContain("This record has a filing case.");
      expect(openRows[0]!.querySelector('[data-test="alert-handle"]')).not.toBeNull();

      await page.getByRole("tab", { name: "Handled" }).click();
      await flush(el);
      const handledRows = rows(el, "handled-alerts-table");
      expect(handledRows).toHaveLength(2);
      const handledRow = handledRows[0]!;
      const handledMessage = handledRow.querySelector('[part="alert-message"]')!;
      expect(handledMessage.querySelector("a")?.getAttribute("href")).toBe(
        allowed ? "/fiscal-filing/case/record%2Fhandled" : undefined,
      );
      expect(handledMessage.textContent?.includes("This record has a filing case.")).toBe(allowed);
      expect(handledRow.textContent).toContain("Marta");

      const handledTable = el.shadowRoot!.querySelector('[data-test="handled-alerts-table"]')!;
      await userEvent.fill(
        tableSearchInput(handledTable.shadowRoot!),
        "this record has a filing case",
      );
      await expect.poll(() => rows(el, "handled-alerts-table").length).toBe(allowed ? 1 : 0);
      if (allowed) expect(rows(el, "handled-alerts-table")[0]!.textContent).toContain("T1/42");
    },
  );

  it("never breaks a written time across two lines", async () => {
    const stepped = (n: number): AlertView => ({
      key: `incident:m${n}`,
      kind: "event",
      code: "clock.corrected",
      params: {
        confirmationId: `c${n}`,
        source: "admin",
        person: "9".repeat(n),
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
      },
      severity: "error",
      since: "2026-10-20T00:06:00.000Z",
      area: "box",
    });
    const listAlerts = vi.fn().mockResolvedValue({
      visible: true,
      alerts: Array.from({ length: 40 }, (_, n) => stepped(n + 1)),
    } satisfies AlertsResponse);
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
      api: stubApi({ listAlerts }),
    });
    await flush(el);
    const { checked, broken } = timesAcrossLines(
      [...rows(el, "open-alerts-table")].map((row) => row.querySelector("td")!),
    );
    // Forty name lengths slide the two times along the whole line.
    expect(checked).toBe(80);
    expect(broken).toEqual([]);
  });

  it("names the device an alert came from, or its source when no device raised it", async () => {
    const onDevice: AlertView = {
      ...open,
      source: "device",
      deviceId: "d1",
      deviceName: "Till 1",
    };
    const fromFiling: AlertView = {
      ...open,
      key: "incident:i3",
      code: "fiscal.registro_rechazado",
      params: {},
      area: "fiscal",
      source: "fiscal_filing",
      deviceId: null,
      deviceName: null,
    };
    const api = stubApi({
      listAlerts: vi.fn().mockResolvedValue({
        visible: true,
        alerts: [onDevice, fromFiling],
      } satisfies AlertsResponse),
    });
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
    await flush(el);
    const [deviceRow, jobRow] = rows(el, "open-alerts-table");
    expect(deviceRow!.textContent).toContain("Till 1");
    // The area column also reads "Tax filing", so only the alert cell shows the source.
    expect(jobRow!.querySelector('[part="alert-message"]')!.textContent).toContain("· Tax filing");
    expect(jobRow!.textContent).not.toContain("fiscal_filing");
  });

  for (const [test, viewKey, choices, hidden, hiddenLabel] of [
    [
      "open-alerts-table",
      "waitron.alerts.open.table",
      [
        ["area", true],
        ["since", true],
      ],
      "area",
      "alerts.col_area",
    ],
    [
      "handled-alerts-table",
      "waitron.alerts.handled.table",
      [
        ["area", true],
        ["handled", true],
      ],
      "handled",
      "alerts.col_handled",
    ],
  ] as const) {
    it(`offers every ${test} column but the alert's own and any actions column in the column chooser, and remembers a hidden one`, async () => {
      // In Spanish, because the table's own default label is the English "Columns".
      setLocale("es-ES");
      const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
        api: stubApi(),
      });
      await flush(el);
      const table = el.shadowRoot!.querySelector<
        HTMLElement & { updateComplete: Promise<boolean> }
      >(`[data-test=${test}]`)!;
      await table.updateComplete;
      const root = table.shadowRoot!;
      expect(root.querySelector(".columns-trigger")!.getAttribute("aria-label")).toBe(
        t("table.customise_columns"),
      );
      expect(root.querySelector(".columns-trigger")!.getAttribute("aria-label")).toBe(
        "Personalizar columnas",
      );
      const boxes = [...root.querySelectorAll<HTMLInputElement>("input[data-column]")];
      expect(boxes.map((box) => [box.dataset.column, box.checked])).toEqual(choices);
      const headerTexts = () =>
        [...root.querySelectorAll("thead th")].map((th) => th.textContent!.trim());
      expect(headerTexts()).toContain(t(hiddenLabel));
      const box = boxes.find((b) => b.dataset.column === hidden)!;
      box.checked = false;
      box.dispatchEvent(new Event("change"));
      await table.updateComplete;
      expect(headerTexts()).not.toContain(t(hiddenLabel));
      expect(JSON.parse(localStorage.getItem(`${viewKey}:columns`)!)).toEqual({ [hidden]: false });
    });
  }

  it("switches to Handled and shows who handled it", async () => {
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api: stubApi() });
    await flush(el);
    const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
    const handledTab = [...tabs.shadowRoot!.querySelectorAll<HTMLElement>('[role="tab"]')].find(
      (t) => t.textContent!.includes("Handled"),
    )!;
    await userEvent.click(handledTab);
    await flush(el);
    expect(location.pathname).toBe("/alerts/view/handled");
    const text = rows(el, "handled-alerts-table")[0]!.textContent!;
    expect(text).toContain("Marta");
  });

  it("names who handled an alert as written when the name holds a replacement pattern", async () => {
    const api = stubApi({
      listHandledAlerts: vi
        .fn()
        .mockResolvedValue({ visible: true, alerts: [{ ...handled, handledBy: "Marta $&" }] }),
    });
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
    await flush(el);
    const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
    const handledTab = [...tabs.shadowRoot!.querySelectorAll<HTMLElement>('[role="tab"]')].find(
      (t) => t.textContent!.includes("Handled"),
    )!;
    await userEvent.click(handledTab);
    await flush(el);
    expect(rows(el, "handled-alerts-table")[0]!.textContent!).toContain("Marta $&");
  });

  it("refreshes who handled an alert when a person changes", async () => {
    const renamed: AlertView = { ...handled, handledBy: "Marta Ruiz" };
    const api = stubApi({
      listHandledAlerts: vi
        .fn()
        .mockResolvedValueOnce({ visible: true, alerts: [handled] })
        .mockResolvedValue({ visible: true, alerts: [renamed] }),
    });
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
    await flush(el);
    expect(rows(el, "handled-alerts-table")[0]!.textContent).toContain("Marta");
    api.liveData.invalidate([{ type: "persons", id: "p1" }]);
    await vi.waitFor(() =>
      expect(rows(el, "handled-alerts-table")[0]!.textContent).toContain("Marta Ruiz"),
    );
  });

  it("opens on the Handled tab from the URL", async () => {
    history.replaceState(null, "", "/alerts/view/handled");
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api: stubApi() });
    await flush(el);
    expect(el.shadowRoot!.querySelector("wt-tabs")!.value).toBe("handled");
  });

  it("marking an event handled moves it from Open to Handled", async () => {
    const nowHandled: AlertView = {
      ...open,
      handledAt: "2026-09-14T14:00:00.000Z",
      handledBy: "Ana",
    };
    const api = stubApi({
      listAlerts: vi
        .fn()
        .mockResolvedValueOnce({ visible: true, alerts: [open, ongoing] })
        .mockResolvedValue({ visible: true, alerts: [ongoing] }),
      listHandledAlerts: vi
        .fn()
        .mockResolvedValueOnce({ visible: true, alerts: [handled] })
        .mockResolvedValue({ visible: true, alerts: [nowHandled, handled] }),
    });
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
    await flush(el);
    const button = rows(el, "open-alerts-table")[0]!.querySelector<HTMLElement>(
      "[data-test=alert-handle]",
    )!;
    await userEvent.click(button);
    expect(api.markIncidentHandled).toHaveBeenCalledWith("i1");
    await vi.waitFor(() => expect(rows(el, "open-alerts-table")).toHaveLength(1));
    await vi.waitFor(() => expect(rows(el, "handled-alerts-table")).toHaveLength(2));
    expect(rows(el, "handled-alerts-table")[0]!.textContent).toContain("Ana");
  });

  it("shows the error when marking handled fails and keeps the alert listed", async () => {
    const api = stubApi({
      markIncidentHandled: vi.fn().mockRejectedValue({ code: "alert.not_found" }),
    });
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
    await flush(el);
    await userEvent.click(
      rows(el, "open-alerts-table")[0]!.querySelector<HTMLElement>("[data-test=alert-handle]")!,
    );
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=alerts-error]")!.textContent).toBe(
      "This alert no longer exists.",
    );
    expect(rows(el, "open-alerts-table")).toHaveLength(2);
  });

  it("offers Go to only for a screen the session may open", async () => {
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
      api: stubApi(),
      canOpen: (screen: string) => screen === "backup",
    });
    await flush(el);
    const goTo = vi.fn();
    el.addEventListener("wt-alert-go-to", goTo);
    const button = el
      .shadowRoot!.querySelector("[data-test=open-alerts-table]")!
      .shadowRoot!.querySelector<HTMLElement>("[data-test=alert-go-to]")!;
    await userEvent.click(button);
    expect(goTo.mock.calls[0]![0].detail).toEqual({ screen: "backup" });
  });

  it("offers both Mark handled and Go to Card readers for the held-payments alert", async () => {
    const held: AlertView = {
      ...open,
      key: "incident:i9",
      code: "payment.reconcile_held",
      params: { count: 1, payments: [] },
      screen: "payments",
    };
    for (const [locale, label] of [
      ["en-GB", "Go to Card readers"],
      ["es-ES", "Ir a Lectores de tarjetas"],
    ] as const) {
      setLocale(locale);
      const api = stubApi({
        listAlerts: vi
          .fn()
          .mockResolvedValue({ visible: true, alerts: [held, open] } satisfies AlertsResponse),
      });
      const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
        api,
        canOpen: (screen: string) => screen === "payments",
      });
      await flush(el);
      const [heldRow, plainRow] = [...rows(el, "open-alerts-table")];
      expect(heldRow!.querySelector("[data-test=alert-handle]")).not.toBeNull();
      const goTo = heldRow!.querySelector<HTMLElement>("[data-test=alert-go-to]")!;
      expect(goTo.textContent!.trim()).toBe(label);
      const handleBox = heldRow!
        .querySelector("[data-test=alert-handle]")!
        .shadowRoot!.querySelector("button")!
        .getBoundingClientRect();
      const goToBox = goTo.shadowRoot!.querySelector("button")!.getBoundingClientRect();
      expect(goToBox.left - handleBox.right, "the two buttons do not touch").toBeGreaterThan(0);
      // An event that names no screen still offers only Mark handled.
      expect(plainRow!.querySelector("[data-test=alert-handle]")).not.toBeNull();
      expect(plainRow!.querySelector("[data-test=alert-go-to]")).toBeNull();
      const emitted = vi.fn();
      el.addEventListener("wt-alert-go-to", emitted);
      await userEvent.click(goTo);
      expect(emitted.mock.calls[0]![0].detail).toEqual({ screen: "payments" });
      cleanupWidgets();
    }
  });

  it("offers no Go to for a screen the session may not open", async () => {
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
      api: stubApi(),
      canOpen: () => false,
    });
    await flush(el);
    expect(rows(el, "open-alerts-table")).toHaveLength(2);
    expect(
      el
        .shadowRoot!.querySelector("[data-test=open-alerts-table]")!
        .shadowRoot!.querySelector("[data-test=alert-go-to]"),
    ).toBeNull();
  });

  it("shows the Open tab for an unknown view and corrects the URL in place", async () => {
    history.replaceState(null, "", "/alerts/view/bogus");
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api: stubApi() });
    await flush(el);
    expect(el.shadowRoot!.querySelector("wt-tabs")!.value).toBe("open");
    expect(location.pathname).toBe("/alerts/view/open");
    expect(push).not.toHaveBeenCalled();
  });

  it("keeps the load error shown while Handled fails, even after Open refreshes", async () => {
    const listAlerts = vi.fn().mockResolvedValue({ visible: true, alerts: [open, ongoing] });
    const api = stubApi({
      listAlerts,
      // The retry never settles, so only Open's refresh can change what the screen shows.
      listHandledAlerts: vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockReturnValue(new Promise(() => {})),
    });
    history.replaceState(null, "", "/alerts/view/handled");
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=alerts-load-error]")).not.toBeNull();
    api.liveData.invalidate([{ type: "incidents" }]);
    await vi.waitFor(() => expect(listAlerts).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=alerts-load-error]")).not.toBeNull();
  });

  it("shows the loading message on Handled until its own read arrives", async () => {
    const api = stubApi({ listHandledAlerts: vi.fn().mockReturnValue(new Promise(() => {})) });
    history.replaceState(null, "", "/alerts/view/handled");
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
    await flush(el);
    expect(rows(el, "open-alerts-table")).toHaveLength(2);
    const handledTable = el.shadowRoot!.querySelector("[data-test=handled-alerts-table]")!;
    expect(handledTable.shadowRoot!.textContent).toContain("Loading alerts…");
    expect(handledTable.shadowRoot!.textContent).not.toContain("Nothing was handled");
  });

  it("shows no empty message under the load error when a list has never loaded", async () => {
    const api = stubApi({
      listAlerts: vi.fn().mockRejectedValue({ code: "server.internal" }),
      listHandledAlerts: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=alerts-load-error]")).not.toBeNull();
    const text = (test: string) =>
      el.shadowRoot!.querySelector(`[data-test=${test}]`)!.shadowRoot!.textContent!;
    expect(text("handled-alerts-table")).not.toContain("Nothing was handled");
    expect(text("open-alerts-table")).not.toContain("Nothing needs attention");
  });

  it("keeps the empty message after a list that loaded empty fails to refresh", async () => {
    const api = stubApi({
      listHandledAlerts: vi
        .fn()
        .mockResolvedValueOnce({ visible: true, alerts: [] })
        .mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
    await flush(el);
    api.liveData.invalidate([{ type: "incidents" }]);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=alerts-load-error]")).not.toBeNull(),
    );
    await flush(el);
    const handledTable = el.shadowRoot!.querySelector("[data-test=handled-alerts-table]")!;
    expect(handledTable.shadowRoot!.textContent).toContain("Nothing was handled");
  });

  it("says so when the session may see no alerts", async () => {
    const api = stubApi({ listAlerts: vi.fn().mockResolvedValue({ visible: false, alerts: [] }) });
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=alerts-no-access]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("wt-tabs")).toBeNull();
  });

  it("shows a load error", async () => {
    const api = stubApi({ listAlerts: vi.fn().mockRejectedValue({ code: "server.internal" }) });
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=alerts-load-error]")!.textContent).toContain(
      "Alerts could not be loaded",
    );
    expect(el.shadowRoot!.querySelector("[data-test=alerts-error]")).toBeNull();
  });

  it("wraps long wording so a desktop-width screen keeps Mark handled in view", async () => {
    const [width, height] = [window.innerWidth, window.innerHeight];
    await page.viewport(1280, 900);
    try {
      const long: AlertView = {
        ...open,
        code: "fiscal.registro_rechazado",
        params: {
          mensaje: "El NIF del destinatario no está identificado en el censo",
          codigo: 4102,
        },
        area: "fiscal",
      };
      const api = stubApi({
        listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [long] }),
      });
      const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
      await flush(el);
      const button = rows(el, "open-alerts-table")[0]!.querySelector<HTMLElement>(
        "[data-test=alert-handle]",
      )!;
      expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(
        el.getBoundingClientRect().right,
      );
    } finally {
      await page.viewport(width, height);
    }
  });

  it("shows the code of an alert it has no wording for, so it can still be identified", async () => {
    const unworded: AlertView = { ...open, key: "incident:i9", code: "vendor.unmapped_check" };
    const api = stubApi({
      listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [open, unworded] }),
    });
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
    await flush(el);
    const [worded, raw] = rows(el, "open-alerts-table");
    expect(raw!.textContent).toContain("vendor.unmapped_check");
    expect(worded!.textContent).not.toContain("payment.refund_unresolved");
  });

  it("says someone handled an alert when the server records neither who nor when", async () => {
    const anonymous: AlertView = { ...handled, handledAt: undefined, handledBy: undefined };
    const api = stubApi({
      listHandledAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [anonymous] }),
    });
    history.replaceState(null, "", "/alerts/view/handled");
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
    await flush(el);
    const cells = rows(el, "handled-alerts-table")[0]!.querySelectorAll("td");
    expect(cells[cells.length - 1]!.textContent!.trim()).toBe("by someone");
  });

  it("keeps its tab when a change event bubbles up from inside a tab's content", async () => {
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api: stubApi() });
    await flush(el);
    el.shadowRoot!.querySelector("[data-test=open-alerts-table]")!.dispatchEvent(
      new CustomEvent("wt-change", { bubbles: true, composed: true, detail: { value: "handled" } }),
    );
    await flush(el);
    expect(el.shadowRoot!.querySelector("wt-tabs")!.value).toBe("open");
    expect(location.pathname).toBe("/alerts/view/open");
  });
});

describe("the open alerts at phone width", () => {
  const long: AlertView = {
    ...open,
    key: "incident:i3",
    code: "fiscal.registro_rechazado",
    params: {
      mensaje: "El-NIF-del-destinatario-no-está-identificado-en-el-censo-de-la-AEAT",
      codigo: 4102,
    },
    area: "fiscal",
  };
  const held: AlertView = {
    ...open,
    key: "incident:i4",
    code: "payment.reconcile_held",
    params: { count: 1, payments: [] },
    screen: "payments",
  };

  it.each([false, true])(
    "keeps the Spanish Since timestamp clear of the pinned Actions column (larger text: %s)",
    async (largerText) => {
      const { innerWidth: width, innerHeight: height } = window;
      vi.setSystemTime(new Date("2026-10-24T12:00:00Z"));
      try {
        setLocale("es-ES");
        await page.viewport(390, 844);
        const { el, host } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
          api: stubApi({
            listAlerts: vi.fn().mockResolvedValue({
              visible: true,
              alerts: [
                {
                  ...ongoing,
                  area: "bills",
                  code: "bill.refund_due_issued",
                  since: "2026-10-22T09:00:00.000Z",
                  params: { table: "Mesa 7", amount: "5.00", billLabel: "numbered", billNumber: 1 },
                },
              ],
            }),
          }),
        });
        if (largerText) {
          host.style.setProperty("--wt-font-size-sm", "var(--wt-font-size-lg)");
          host.style.setProperty("--wt-font-size-md", "var(--wt-font-size-lg)");
        }
        await flush(el);
        await document.fonts.ready;
        const row = rows(el, "open-alerts-table")[0]!;
        const since = row.children[2]!;
        expect(since.textContent?.trim()).toBe("22 oct 09:00");
        const range = document.createRange();
        range.selectNodeContents(since.querySelector("time") ?? since);
        expect(range.getBoundingClientRect().right).toBeLessThanOrEqual(
          row.lastElementChild!.getBoundingClientRect().left,
        );
      } finally {
        vi.useRealTimers();
        await page.viewport(width, height);
      }
    },
  );

  it("keeps Yesterday whole in the phone Since column", async () => {
    const { innerWidth: width, innerHeight: height } = window;
    vi.setSystemTime(new Date("2026-09-15T12:00:00Z"));
    try {
      await page.viewport(390, 844);
      const alert: AlertView = {
        ...open,
        area: "invoice_delivery",
        code: "example.alert",
        params: {},
      };
      const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
        api: stubApi({ listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [alert] }) }),
      });
      await flush(el);
      await document.fonts.ready;
      const row = rows(el, "open-alerts-table")[0]!;
      const since = row.querySelector("time")!;
      expect(since.textContent).toBe("Yesterday 12:00");
      const range = document.createRange();
      range.setStart(since.lastChild!, 0);
      range.setEnd(since.lastChild!, "Yesterday".length);
      expect(range.getClientRects(), "Yesterday").toHaveLength(1);
      expect(range.getBoundingClientRect().right).toBeLessThanOrEqual(
        Math.min(
          since.getBoundingClientRect().right + 1,
          row.lastElementChild!.getBoundingClientRect().left,
        ),
      );
    } finally {
      vi.useRealTimers();
      await page.viewport(width, height);
    }
  });

  it.each([
    ["es-ES", "fiscal", 2],
    ["ca-ES", "invoice_delivery", 3],
  ] as const)(
    "keeps whole words in the phone Area column (%s)",
    async (locale, area, wordCount) => {
      const { innerWidth: width, innerHeight: height } = window;
      try {
        setLocale(locale);
        await page.viewport(390, 844);
        const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
          api: stubApi({
            listAlerts: vi
              .fn()
              .mockResolvedValue({ visible: true, alerts: [{ ...ongoing, area }] }),
          }),
        });
        await flush(el);
        await document.fonts.ready;
        const label = rows(el, "open-alerts-table")[0]!.querySelector('[part="alert-area"]')!;
        const text = label.lastChild!;
        const words = [...text.textContent!.matchAll(/\S+/g)];
        expect(words).toHaveLength(wordCount);
        const range = document.createRange();
        for (const word of words) {
          range.setStart(text, word.index);
          range.setEnd(text, word.index + word[0].length);
          expect(range.getClientRects(), word[0]).toHaveLength(1);
          expect(range.getBoundingClientRect().right, word[0]).toBeLessThanOrEqual(
            label.getBoundingClientRect().right + 1,
          );
        }
      } finally {
        await page.viewport(width, height);
      }
    },
  );

  // This table's actions column holds a plain button rather than a row menu.
  it.each(["en-GB", "es-ES"])(
    "keeps every open alert's action button on screen and uncovered while the other columns scroll sideways (320 px, %s)",
    async (locale) => {
      const width = window.innerWidth,
        height = window.innerHeight;
      const before = currentLocale();
      vi.setSystemTime(new Date("2026-09-15T12:00:00Z"));
      try {
        setLocale(locale);
        await page.viewport(320, 844);
        expect(window.innerWidth).toBe(320);
        const api = stubApi({
          listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [long, open, ongoing] }),
        });
        const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
          api,
          canOpen: () => true,
        });
        await flush(el);
        const table = el.shadowRoot!.querySelector("[data-test=open-alerts-table]")!;
        const heading = table.shadowRoot!.querySelector('thead th[data-pinned="end"]')!;
        expect(heading.querySelector("wt-icon")).toBeNull();
        expect(heading.textContent?.trim()).toBe(t("alerts.col_actions"));
        const scroll = table.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
        expect(scroll.scrollWidth, "the table overflows its box").toBeGreaterThan(
          scroll.clientWidth,
        );
        expect(scroll.scrollLeft).toBe(0);
        const box = scroll.getBoundingClientRect();
        const actions = [
          ...table.shadowRoot!.querySelectorAll(
            "[data-test=alert-handle], [data-test=alert-go-to]",
          ),
        ];
        expect(actions).toHaveLength(3);
        for (const [index, action] of actions.entries()) {
          const button = action.shadowRoot!.querySelector("button")!;
          const at = button.getBoundingClientRect();
          expect(at.right, `row ${index}`).toBeLessThanOrEqual(box.right);
          expect(at.left, `row ${index}`).toBeGreaterThanOrEqual(box.left);
          expect(at.right, `row ${index} against the screen`).toBeLessThanOrEqual(
            window.innerWidth,
          );
          // Scrolled vertically only, so the sideways positions checked above stay as they were.
          window.scrollBy(0, at.top - 100);
          const shown = button.getBoundingClientRect();
          // Hit-tested from the table's shadow root: the button's label is slotted text, which a
          // hit test inside the button's own shadow root reports as its host.
          const hit = table.shadowRoot!.elementFromPoint(
            shown.x + shown.width / 2,
            shown.y + shown.height / 2,
          );
          expect(hit, `row ${index} is covered`).toBe(action);
        }
      } finally {
        vi.useRealTimers();
        window.scrollTo(0, 0);
        setLocale(before);
        await page.viewport(width, height);
      }
    },
  );

  it.each(["en-GB", "es-ES"])(
    "keeps both of the held-payments alert's buttons on screen and uncovered beside a long alert (390 px, %s)",
    async (locale) => {
      const width = window.innerWidth,
        height = window.innerHeight;
      const before = currentLocale();
      try {
        setLocale(locale);
        await page.viewport(390, 844);
        expect(window.innerWidth).toBe(390);
        const api = stubApi({
          listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [long, held] }),
        });
        const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
          api,
          canOpen: () => true,
        });
        await flush(el);
        const table = el.shadowRoot!.querySelector("[data-test=open-alerts-table]")!;
        const scroll = table.shadowRoot!.querySelector<HTMLElement>(".scroll")!;
        expect(scroll.scrollWidth, "the table overflows its box").toBeGreaterThan(
          scroll.clientWidth,
        );
        const box = scroll.getBoundingClientRect();
        const heldRow = rows(el, "open-alerts-table")[1]!;
        window.scrollBy(0, heldRow.getBoundingClientRect().top - 100);
        const actions = [
          ...heldRow.querySelectorAll("[data-test=alert-handle], [data-test=alert-go-to]"),
        ];
        expect(actions).toHaveLength(2);
        for (const action of actions) {
          const name = action.getAttribute("data-test")!;
          const button = action.shadowRoot!.querySelector("button")!;
          const at = button.getBoundingClientRect();
          expect(at.right, name).toBeLessThanOrEqual(box.right);
          expect(at.left, name).toBeGreaterThanOrEqual(box.left);
          expect(at.right, `${name} against the screen`).toBeLessThanOrEqual(window.innerWidth);
          const hit = table.shadowRoot!.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2);
          expect(hit, `${name} is covered`).toBe(action);
        }
      } finally {
        window.scrollTo(0, 0);
        setLocale(before);
        await page.viewport(width, height);
      }
    },
  );
});

const captureCases = (["en-GB", "es-ES"] as const).flatMap((locale) =>
  (["light", "dark"] as const).flatMap((theme) =>
    [390, 1280].map((width) => ({ locale, theme, width })),
  ),
);
it.each(captureCases)(
  "shows both capture figures for every payment in $locale $theme at $width",
  async ({ locale, theme, width }) => {
    const before = { width: innerWidth, height: innerHeight };
    await page.viewport(width, 900);
    try {
      setLocale(locale);
      const capture: AlertView = {
        ...open,
        code: "payment.capture_mismatch",
        params: {
          payments: [
            {
              provider: "stripe",
              externalRef: "pi_external",
              orderNumber: 27,
              paymentRef: "33333333-3333-4333-8333-333333333333",
              requestedAmount: "12.10",
              reportedAmount: "0.00",
            },
            {
              provider: "sumup",
              externalRef: "sumup_external",
              orderNumber: 28,
              paymentRef: "44444444-4444-4444-8444-444444444444",
              requestedAmount: "20.00",
              reportedAmount: "21.50",
            },
          ],
        },
      };
      const { el } = await mountWidget<AlertsScreen>(
        "dashboard-alerts-screen",
        {
          api: stubApi({
            listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [capture] }),
          }),
        },
        theme,
      );
      await flush(el);
      await expect.poll(() => rows(el, "open-alerts-table").length).toBe(1);
      const text = rows(el, "open-alerts-table")[0]!.textContent!;
      for (const ref of [
        "33333333-3333-4333-8333-333333333333",
        "44444444-4444-4444-8444-444444444444",
      ])
        expect(text).toContain(ref);
      for (const identity of ["pi_external", "sumup_external", "Stripe", "SumUp", "27", "28"])
        expect(text).toContain(identity);
      for (const amount of locale === "en-GB"
        ? ["€12.10", "€0.00", "€20.00", "€21.50"]
        : ["12,10", "0,00", "20,00", "21,50"])
        expect(text).toContain(amount);
      expect(text).not.toContain('"requestedAmount"');
      const row = rows(el, "open-alerts-table")[0]!;
      const message = row.querySelector<HTMLElement>('[part="alert-message"]')!;
      const actions = row.lastElementChild!;
      expect(message.getBoundingClientRect().right).toBeLessThanOrEqual(
        actions.getBoundingClientRect().left,
      );

      const timestamp = document.createRange();
      timestamp.selectNodeContents(row.querySelector('[part="alert-since"]')!);
      expect(timestamp.getBoundingClientRect().right).toBeLessThanOrEqual(
        actions.getBoundingClientRect().left,
      );

      if (import.meta.env.VITE_A1389_CAPTURE === "1")
        await page.screenshot({ path: `__screenshots__/a1389/${locale}-${theme}-${width}.png` });
    } finally {
      await page.viewport(before.width, before.height);
    }
  },
);

describe("searching and filtering the alerts", () => {
  const handledBackup: AlertView = {
    ...ongoing,
    key: "incident:i3",
    kind: "event",
    handledAt: "2026-09-14T14:00:00.000Z",
    handledBy: "Jordi",
  };
  async function mountAlerts(openAlerts = [open, ongoing]): Promise<AlertsScreen> {
    const api = stubApi({
      listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: openAlerts }),
      listHandledAlerts: vi
        .fn()
        .mockResolvedValue({ visible: true, alerts: [handled, handledBackup] }),
    });
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
    await flush(el);
    return el;
  }
  const table = (el: AlertsScreen, test: string) =>
    el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      `[data-test=${test}]`,
    )!;
  function rowKeys(el: AlertsScreen, test: string): string[] {
    return [...table(el, test).shadowRoot!.querySelectorAll("tr[data-row-key]")].map((row) =>
      row.getAttribute("data-row-key")!,
    );
  }
  async function search(el: AlertsScreen, test: string, value: string): Promise<void> {
    const box = tableSearchInput(table(el, test).shadowRoot!);
    box.value = value;
    box.dispatchEvent(new Event("input"));
    await flush(el);
    await table(el, test).updateComplete;
  }
  const areaFilter = (el: AlertsScreen, test: string) =>
    table(el, test).shadowRoot!.querySelector<HTMLElement>('wt-combobox[data-filter="area"]')!;

  it("narrows the open alerts to those whose wording matches the search", async () => {
    const el = await mountAlerts();
    await search(el, "open-alerts-table", "no copy of your data");
    expect(rowKeys(el, "open-alerts-table")).toEqual(["backup.disabled:local"]);
    await search(el, "open-alerts-table", "problem");
    expect(rowKeys(el, "open-alerts-table")).toEqual(["incident:i1"]);
  });

  it("finds the single-case alert by the words shown in its message", async () => {
    const el = await mountAlerts([open, filingCase]);
    await search(el, "open-alerts-table", "filing case");
    expect(rowKeys(el, "open-alerts-table")).toEqual(["fiscal.filing_cases_open"]);
  });

  it("narrows the handled alerts to those whose wording or handler matches the search", async () => {
    const el = await mountAlerts();
    await search(el, "handled-alerts-table", "jordi");
    expect(rowKeys(el, "handled-alerts-table")).toEqual(["incident:i3"]);
    await search(el, "handled-alerts-table", "card refund");
    expect(rowKeys(el, "handled-alerts-table")).toEqual(["incident:i2"]);
  });

  it("narrows each list to the area chosen", async () => {
    const el = await mountAlerts();
    const filter = areaFilter(el, "open-alerts-table") as HTMLElement & {
      options: { label: string }[];
    };
    expect(new Set(filter.options.map((o) => o.label))).toEqual(
      new Set([t("alerts.filter_area_all"), "Backups", "Card payments"]),
    );
    await chooseOptions(filter, ["backup"]);
    await flush(el);
    expect(rowKeys(el, "open-alerts-table")).toEqual(["backup.disabled:local"]);
    await chooseOptions(areaFilter(el, "handled-alerts-table"), ["payments"]);
    await flush(el);
    expect(rowKeys(el, "handled-alerts-table")).toEqual(["incident:i2"]);
  });

  it("translates the alerts' filter panel", async () => {
    const el = await mountAlerts();
    const filter = areaFilter(el, "handled-alerts-table") as HTMLElement & {
      searchPlaceholder: string;
      noResultsLabel: string;
    };
    expect([filter.searchPlaceholder, filter.noResultsLabel]).toEqual([
      t("categories.combobox_search"),
      t("categories.combobox_no_results"),
    ]);
    expect(
      table(el, "handled-alerts-table")
        .shadowRoot!.querySelector(".filters-trigger")!
        .getAttribute("aria-label"),
    ).toBe(t("table.filters"));
  });
});
