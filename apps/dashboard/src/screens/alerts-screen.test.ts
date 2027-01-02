import "@waitron/dashboard-kit/src/testing/page-language.js";
import { tableDefaultWords } from "@waitron/ui/src/i18n/table-strings.js";
import { currentLocale } from "@waitron/dashboard-kit";
import { page, userEvent } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { setLocale, t } from "../i18n/t.js";
import { es, regionalDashboardCatalogues } from "../i18n/strings.js";
import { alertMessage } from "../i18n/alerts.js";
import { NavigationGuard } from "@waitron/ui/src/navigation-guard.js";
import {
  cleanupWidgets,
  firstInAlertRows,
  inAlertRows,
  mountWidget,
  textInAlertRows,
  timesAcrossLines,
} from "../widgets/test-helpers.js";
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
const failure = (el: AlertsScreen, view: "open" | "handled") =>
  el.shadowRoot!.querySelector(`[slot=${view}] > [data-first-read-failed]`) ??
  el
    .shadowRoot!.querySelector(`[data-test=${view}-alerts-table]`)!
    .shadowRoot!.querySelector("[data-first-read-failed]");
const rows = (el: AlertsScreen, test: string) =>
  el.shadowRoot!.querySelector(`[data-test=${test}]`)!.shadowRoot!.querySelectorAll("tbody tr");
/** A list row's text, read inside its alert row too. */
const rowText = (row: Element) => textInAlertRows(row);
const inRow = (row: ParentNode, selector: string) => firstInAlertRows(row, selector);

async function pageOf(width: number, height: number): Promise<void> {
  const before = { width: innerWidth, height: innerHeight };
  onTestFinished(() => page.viewport(before.width, before.height));
  await page.viewport(width, height);
  expect(window.innerWidth).toBe(width);
}
const widePage = () => pageOf(1280, 900);

type Table = HTMLElement & { updateComplete: Promise<unknown> };
/** Pins the date alone, so waits keep running. */
function today(iso: string): void {
  vi.setSystemTime(new Date(iso));
  onTestFinished(() => void vi.useRealTimers());
}
const listWidths = [390, 1280];
const pageAt = (width: number) => pageOf(width, 900);
const expectLayout = (el: AlertsScreen, width: number, test = "open-alerts-table") =>
  expect
    .poll(() => el.shadowRoot!.querySelector(`[data-test=${test}]`)!.hasAttribute("phone-rows"))
    .toBe(width === 390);
/** Waits until a list draws phone rows, so no check passes by reading the wide table. */
async function phoneTable(el: AlertsScreen, test = "open-alerts-table"): Promise<Table> {
  const table = el.shadowRoot!.querySelector<Table>(`[data-test=${test}]`)!;
  await expect.poll(() => table.hasAttribute("phone-rows")).toBe(true);
  await table.updateComplete;
  await document.fonts.ready;
  return table;
}

/** Each match of `pattern` in what `element` shows, across text nodes and with no-break spaces read
 * as spaces, and the lines it is drawn on. */
function drawn(element: Node, pattern: RegExp) {
  const nodes: { node: Node; start: number }[] = [];
  let text = "";
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    nodes.push({ node, start: text.length });
    text += node.textContent!.replaceAll("\u00a0", " ");
  }
  const at = (offset: number) => nodes.filter(({ start }) => start <= offset).at(-1)!;
  return [...text.matchAll(pattern)].map((match) => {
    const range = document.createRange();
    const [first, last] = [at(match.index), at(match.index + match[0].length - 1)];
    range.setStart(first.node, match.index - first.start);
    range.setEnd(last.node, match.index + match[0].length - last.start);
    const rects = [...range.getClientRects()];
    return { text: match[0], rects, lines: new Set(rects.map((r) => Math.round(r.top))).size };
  });
}
const brokenWords = (element: Node) =>
  drawn(element, /\S+/g)
    .filter((word) => word.lines !== 1)
    .map((word) => word.text);
const shownText = (element: Element) => element.textContent!.replaceAll("\u00a0", " ").trim();
const phonePart = (row: Element, part: string) =>
  row.querySelector<HTMLElement>(`[part="${part}"]`)!;
/** How far the cell's content runs on below `element`. */
function spaceUnder(element: Element): number {
  const cell = element.closest("td")!;
  const { paddingBottom, borderBottomWidth } = getComputedStyle(cell);
  return (
    cell.getBoundingClientRect().bottom -
    parseFloat(paddingBottom) -
    parseFloat(borderBottomWidth) -
    element.getBoundingClientRect().bottom
  );
}
function expectInside(rects: Iterable<DOMRect>, box: DOMRect, name: string): void {
  for (const rect of rects) {
    expect(rect.left, name).toBeGreaterThanOrEqual(box.left);
    expect(rect.right, name).toBeLessThanOrEqual(box.right);
  }
}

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
      const button = inRow(row, '[data-test="alert-go-to"]')!;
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

  it.each([1060, 948])(
    "fits the Spanish wide table in its box with every Since time on one line and uncovered at %d px",
    async (width) => {
      today("2026-12-13T12:30:00Z");
      setLocale("es-ES");
      const device = { source: "device", deviceId: "dev-bar1", deviceName: "Bar 1" } as const;
      const alerts: AlertView[] = [
        { ...open, ...device, screen: "check-card-payments", since: "2026-12-13T11:00:00.000Z" },
        {
          key: "backup.stream_stopped",
          kind: "ongoing",
          code: "backup.stream_stopped",
          params: { reason: "supervisor_failed" },
          severity: "error",
          since: "2026-12-13T07:30:00.000Z",
          area: "backup",
          screen: "backup",
        },
        {
          ...open,
          key: "incident:h1",
          code: "payment.reconcile_held",
          params: { count: 2 },
          severity: "warning",
          since: "2026-12-12T22:00:00.000Z",
          screen: "check-card-payments",
          source: "payment_check",
        },
      ];
      const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
        api: stubApi({ listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts }) }),
        canOpen: () => true,
      });
      el.style.inlineSize = `${width}px`;
      await flush(el);
      await expectLayout(el, width);
      await document.fonts.ready;

      const table = el.shadowRoot!.querySelector("[data-test=open-alerts-table]")!;
      const scroll = table.shadowRoot!.querySelector(".scroll")!;
      expect(scroll.scrollWidth, "the table fits its box").toBe(scroll.clientWidth);
      const shown = [...rows(el, "open-alerts-table")];
      expect(shown.map((row) => shownText(row.querySelector('[part="alert-since"]')!))).toEqual([
        "Hoy 11:00",
        "Hoy 07:30",
        "Ayer 22:00",
      ]);
      for (const row of shown) {
        const since = row.querySelector('[part="alert-since"]')!;
        const [time] = drawn(since, /\S[^]*\S/g);
        expect(time!.lines, time!.text).toBe(1);
        const actions = row.lastElementChild!.getBoundingClientRect();
        expect(time!.rects.at(-1)!.right, time!.text).toBeLessThanOrEqual(actions.left);
      }
    },
  );

  it.each([
    ["es-ES", "fiscal", "Facturación AEAT", "Ayer 12:00"],
    ["ca-ES", "invoice_delivery", "Enviament de factures", "Ahir 12:00"],
    ["en-GB", "invoice_delivery", "Invoice delivery", "Yesterday 12:00"],
  ])(
    "keeps every word of the Area and Since columns whole where the columns are narrowest (%s)",
    async (locale, area, areaName, when) => {
      today("2026-10-24T12:00:00Z");
      setLocale(locale);
      const alert: AlertView = { ...open, area, since: "2026-10-23T12:00:00.000Z" };
      const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
        api: stubApi({
          listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [alert] }),
        }),
      });
      el.style.inlineSize = "780px";
      await flush(el);
      await expectLayout(el, 780);
      await document.fonts.ready;

      const row = rows(el, "open-alerts-table")[0]!;
      for (const [part, text] of [
        ["alert-area", areaName],
        ["alert-since", when],
      ] as const) {
        const words = row.querySelector(`[part="${part}"]`)!;
        expect(shownText(words)).toBe(text);
        expect(brokenWords(words), part).toEqual([]);
        expectInside(
          drawn(words, /\S+/g).flatMap(({ rects }) => rects),
          words.getBoundingClientRect(),
          text,
        );
      }
    },
  );

  it.each([
    ["ca-ES", "Cerca avisos oberts"],
    ["ca-ES-valencia", "Busca avisos oberts"],
  ])("localises the open Alerts list in %s", async (locale, search) => {
    await widePage();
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

  it("shows the printer alert and open-list search in Galician", async () => {
    await widePage();
    setLocale("gl-ES");
    const printerAlert: AlertView = {
      ...open,
      code: "printer.jobs_waiting",
      params: { count: 2, printer: "Kitchen" },
      area: "printing",
    };
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
      api: stubApi({
        listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [printerAlert] }),
      }),
    });
    await flush(el);
    const row = rowText(rows(el, "open-alerts-table")[0]!);
    expect(row).toContain(alertMessage(printerAlert.code, printerAlert.params, "gl-ES"));
    expect(row).not.toContain(alertMessage(printerAlert.code, printerAlert.params, "en-GB"));
    const table = el.shadowRoot!.querySelector("[data-test=open-alerts-table]")!.shadowRoot!;
    expect(tableSearchInput(table).placeholder).toBe(
      regionalDashboardCatalogues["gl-ES"]["alerts.search_open"],
    );
  });

  it("shows open alerts on the Open tab, with wording, and records the tab in the URL", async () => {
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api: stubApi() });
    await flush(el);
    expect(rows(el, "open-alerts-table")).toHaveLength(2);
    expect(rowText(rows(el, "open-alerts-table")[0]!)).toContain(
      "A card refund of €12.50 has been waiting",
    );
    expect(location.pathname).toBe("/alerts/view/open");
  });

  it.each(listWidths.flatMap((width) => [true, false].map((allowed) => ({ allowed, width }))))(
    "links and finds a Handled incident using the Open list with Fiscal filing access $allowed at $width px",
    async ({ allowed, width }) => {
      await pageAt(width);
      const drift: AlertView = {
        ...handled,
        key: "incident:drift",
        code: "fiscal.reconcile_drift_errores",
        params: { registroId: "record/handled", numSerieFactura: "T1/42" },
        area: "fiscal",
      };
      const summary: AlertView = {
        ...filingCase,
        params: { count: 2, openCaseRecordIds: ["record/open", "record/handled"] },
      };
      const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
        api: stubApi({
          listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [summary] }),
          listHandledAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [drift, handled] }),
        }),
        canOpen: (screen: string) => allowed && screen === "fiscal-filing",
      });

      await page.getByRole("tab", { name: "Handled" }).click();
      await flush(el);
      await expectLayout(el, width, "handled-alerts-table");
      const handledRows = rows(el, "handled-alerts-table");
      expect(handledRows).toHaveLength(2);
      const handledRow = handledRows[0]!;
      expect(
        inRow(handledRow, '[part="alert-message"] a, [data-test=alert-words] a')?.getAttribute(
          "href",
        ),
      ).toBe(allowed ? "/fiscal-filing/case/record%2Fhandled" : undefined);
      expect(rowText(handledRow)).toContain("Marta");
      expect(rowText(handledRow).includes("This record has a filing case.")).toBe(allowed);

      const handledTable = el.shadowRoot!.querySelector('[data-test="handled-alerts-table"]')!;
      await userEvent.fill(
        tableSearchInput(handledTable.shadowRoot!),
        "this record has a filing case",
      );
      await expect.poll(() => rows(el, "handled-alerts-table").length).toBe(allowed ? 1 : 0);
      if (allowed) expect(rowText(rows(el, "handled-alerts-table")[0]!)).toContain("T1/42");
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
      [...rows(el, "open-alerts-table")].map(
        (row) => inRow(row, "[data-test=alert-item]") ?? row.querySelector("td")!,
      ),
    );
    // Forty name lengths slide the two times along the whole line.
    expect(checked).toBe(80);
    expect(broken).toEqual([]);
  });

  it.each([
    ["en-GB", "Till 1", "Problem · Payment check", "Problem"],
    ["es-ES", "Till 1", `Problema · ${es["source.payment_check"]}`, "Problema"],
  ])(
    "names the device or job an alert came from, but not a job that is its area (%s)",
    async (locale, device, checkLine, filingLine) => {
      await widePage();
      setLocale(locale);
      const onDevice: AlertView = {
        ...open,
        source: "device",
        deviceId: "d1",
        deviceName: "Till 1",
      };
      const fromCheck: AlertView = { ...open, key: "incident:i4", source: "payment_check" };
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
          alerts: [onDevice, fromCheck, fromFiling],
        } satisfies AlertsResponse),
      });
      const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
      await flush(el);
      const [deviceRow, checkRow, filingRow] = rows(el, "open-alerts-table");
      const cell = (row: Element) => row.querySelector<HTMLElement>('[part="alert-message"]')!;
      expect(cell(deviceRow!).textContent).toContain(device);
      expect(cell(checkRow!).innerText.split("\n").at(-1)).toBe(checkLine);
      // The Area column names the filing already, in each language's own words for it.
      expect(cell(filingRow!).innerText.split("\n").at(-1)).toBe(filingLine);
      expect(filingRow!.querySelector('[part="alert-area"]')!.textContent).toBe(
        t("alerts.area.fiscal"),
      );
      expect(filingRow!.textContent).not.toContain("fiscal_filing");
    },
  );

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
      await widePage();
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
        tableDefaultWords(currentLocale()).customiseColumns,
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

  it.each(listWidths)("switches to Handled and shows who handled it at %d px", async (width) => {
    await pageAt(width);
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api: stubApi() });
    await flush(el);
    const tabs = el.shadowRoot!.querySelector("wt-tabs")!;
    const handledTab = [...tabs.shadowRoot!.querySelectorAll<HTMLElement>('[role="tab"]')].find(
      (t) => t.textContent!.includes("Handled"),
    )!;
    await userEvent.click(handledTab);
    await flush(el);
    expect(location.pathname).toBe("/alerts/view/handled");
    await expectLayout(el, width, "handled-alerts-table");
    const text = rowText(rows(el, "handled-alerts-table")[0]!);
    expect(text).toContain("Marta");
  });

  it.each(listWidths)(
    "names who handled an alert as written when the name holds a replacement pattern at %d px",
    async (width) => {
      await pageAt(width);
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
      await expectLayout(el, width, "handled-alerts-table");
      expect(rowText(rows(el, "handled-alerts-table")[0]!)).toContain("Marta $&");
    },
  );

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
    expect(rowText(rows(el, "handled-alerts-table")[0]!)).toContain("Marta");
    api.liveData.invalidate([{ type: "persons", id: "p1" }]);
    await vi.waitFor(() =>
      expect(rowText(rows(el, "handled-alerts-table")[0]!)).toContain("Marta Ruiz"),
    );
  });

  it("opens on the Handled tab from the URL", async () => {
    history.replaceState(null, "", "/alerts/view/handled");
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api: stubApi() });
    await flush(el);
    expect(el.shadowRoot!.querySelector("wt-tabs")!.value).toBe("handled");
  });

  it.each(listWidths)(
    "marking an event handled moves it from Open to Handled at %d px",
    async (width) => {
      await pageAt(width);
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
      await expectLayout(el, width);
      const button = inRow(rows(el, "open-alerts-table")[0]!, "[data-test=alert-handle]")!;
      await userEvent.click(button);
      expect(api.markIncidentHandled).toHaveBeenCalledWith("i1");
      await vi.waitFor(() => expect(rows(el, "open-alerts-table")).toHaveLength(1));
      await vi.waitFor(() => expect(rows(el, "handled-alerts-table")).toHaveLength(2));
      expect(rowText(rows(el, "handled-alerts-table")[0]!)).toContain("Ana");
    },
  );

  it.each(listWidths)(
    "shows the error when marking handled fails and keeps the alert listed at %d px",
    async (width) => {
      await pageAt(width);
      const api = stubApi({
        markIncidentHandled: vi.fn().mockRejectedValue({ code: "alert.not_found" }),
      });
      const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
      await flush(el);
      await expectLayout(el, width);
      await userEvent.click(inRow(rows(el, "open-alerts-table")[0]!, "[data-test=alert-handle]")!);
      await flush(el);
      expect(api.markIncidentHandled).toHaveBeenCalledWith("i1");
      const banner = el.shadowRoot!.querySelector<HTMLElement & { message: string }>(
        "[data-test=open-alerts-table] [slot=row-refusal] wt-banner",
      );
      expect(banner?.message).toBe("This alert no longer exists.");
      expect(rows(el, "open-alerts-table")).toHaveLength(2);
    },
  );

  it("offers Go to only for a screen the session may open", async () => {
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
      api: stubApi(),
      canOpen: (screen: string) => screen === "backup",
    });
    await flush(el);
    const goTo = vi.fn();
    el.addEventListener("wt-alert-go-to", goTo);
    const button = firstInAlertRows(
      el.shadowRoot!.querySelector("[data-test=open-alerts-table]")!.shadowRoot!,
      "[data-test=alert-go-to]",
    )!;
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
      expect(inRow(heldRow!, "[data-test=alert-handle]")).not.toBeNull();
      const goTo = inRow(heldRow!, "[data-test=alert-go-to]")!;
      expect(goTo.textContent!.trim()).toBe(label);
      const handleBox = inRow(heldRow!, "[data-test=alert-handle]")!
        .shadowRoot!.querySelector("button")!
        .getBoundingClientRect();
      const goToBox = goTo.shadowRoot!.querySelector("button")!.getBoundingClientRect();
      expect(
        Math.max(goToBox.left - handleBox.right, goToBox.top - handleBox.bottom),
        "the two buttons do not touch",
      ).toBeGreaterThan(0);
      // An event that names no screen still offers only Mark handled.
      expect(inRow(plainRow!, "[data-test=alert-handle]")).not.toBeNull();
      expect(inRow(plainRow!, "[data-test=alert-go-to]")).toBeNull();
      const emitted = vi.fn();
      el.addEventListener("wt-alert-go-to", emitted);
      await userEvent.click(goTo);
      expect(emitted.mock.calls[0]![0].detail).toEqual({ screen: "payments" });
      cleanupWidgets();
    }
  });

  it.each([
    { width: 390, allowed: true, id: "a/b" },
    { width: 1280, allowed: true, id: null },
    { width: 390, allowed: false, id: "a/b" },
  ])(
    "links delivery alerts only to an available order at $width px (allowed $allowed)",
    async ({ width, allowed, id }) => {
      await pageAt(width);
      const alert: AlertView = {
        ...ongoing,
        code: "invoice_delivery.uncertain",
        area: "invoice_delivery",
        screen: "orders",
        params: { invoice: "FF-16", ...(id && { orderId: id }) },
      };
      const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
        api: stubApi({ listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [alert] }) }),
        canOpen: () => allowed,
      });
      await flush(el);
      await expectLayout(el, width);
      const button = inRow(rows(el, "open-alerts-table")[0]!, "[data-test=alert-go-to]");
      if (!allowed) expect(button).toBeNull();
      else if (!id) expect(button!.shadowRoot!.querySelector("button")).not.toBeNull();
      else expect(button!.shadowRoot!.querySelector("a")?.pathname).toBe("/orders/order/a%2Fb");
    },
  );

  it("offers the wide table the same buttons as the row, Go to Diagnostics included", async () => {
    const stopped: AlertView = {
      ...ongoing,
      key: "backup.stream_stopped",
      code: "backup.stream_stopped",
      params: { reason: "litestream_unavailable" },
    };
    const buttonsAt = async (width: number, canOpen: (screen: string) => boolean) => {
      await pageAt(width);
      const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
        api: stubApi({
          listAlerts: vi
            .fn()
            .mockResolvedValue({ visible: true, alerts: [stopped] } satisfies AlertsResponse),
        }),
        canOpen,
      });
      await flush(el);
      await expectLayout(el, width);
      const row = rows(el, "open-alerts-table")[0]!;
      return {
        el,
        row,
        tests: inAlertRows(row, "wt-button").map((button) => button.dataset["test"]),
      };
    };
    const everything = () => true;
    const phone = await buttonsAt(390, everything);
    expect(phone.tests).toEqual(["alert-go-to", "alert-go-to-diagnostics"]);
    cleanupWidgets();
    const wide = await buttonsAt(1280, everything);
    expect(wide.row.querySelector("dashboard-alert-row")).toBeNull();
    expect(wide.tests).toEqual(phone.tests);
    const actions = wide.row.querySelector('[part="alert-actions"]')!;
    const [backup, diagnostic] = Array.from(actions.querySelectorAll("wt-button"), (button) =>
      button.getBoundingClientRect(),
    );
    expect(diagnostic!.top).toBeGreaterThan(backup!.bottom);
    expect(actions.getBoundingClientRect().width).toBe(Math.max(backup!.width, diagnostic!.width));
    const goTo = vi.fn();
    wide.el.addEventListener("wt-alert-go-to", goTo);
    const diagnostics = wide.row.querySelector<HTMLElement>("[data-test=alert-go-to-diagnostics]")!;
    expect(diagnostics.textContent!.trim()).toBe("Go to Diagnostics");
    await userEvent.click(diagnostics);
    expect(goTo.mock.calls.map(([e]) => (e as CustomEvent).detail)).toEqual([
      { screen: "diagnostics" },
    ]);
    cleanupWidgets();
    const withoutDiagnostics = await buttonsAt(1280, (screen) => screen === "backup");
    expect(withoutDiagnostics.tests).toEqual(["alert-go-to"]);
  });

  it("offers no Go to for a screen the session may not open", async () => {
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
      api: stubApi(),
      canOpen: () => false,
    });
    await flush(el);
    expect(rows(el, "open-alerts-table")).toHaveLength(2);
    expect(
      firstInAlertRows(
        el.shadowRoot!.querySelector("[data-test=open-alerts-table]")!.shadowRoot!,
        "[data-test=alert-go-to]",
      ),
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
    expect(failure(el, "handled")).not.toBeNull();
    api.liveData.invalidate([{ type: "incidents" }]);
    await vi.waitFor(() => expect(listAlerts).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(failure(el, "handled")).not.toBeNull();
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
    expect(failure(el, "open")).not.toBeNull();
    expect(failure(el, "handled")).not.toBeNull();
    const text = (test: string) =>
      el.shadowRoot!.querySelector(`[data-test=${test}]`)!.shadowRoot!.textContent!;
    expect(text("handled-alerts-table")).not.toContain("Nothing was handled");
    expect(text("open-alerts-table")).not.toContain("Nothing needs attention");
  });

  it("replaces the empty message after a list that loaded empty fails to refresh", async () => {
    const api = stubApi({
      listHandledAlerts: vi
        .fn()
        .mockResolvedValueOnce({ visible: true, alerts: [] })
        .mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
    await flush(el);
    expect(
      el.shadowRoot!.querySelector("[data-test=handled-alerts-table]")!.shadowRoot!.textContent,
    ).toContain("Nothing was handled");
    api.liveData.invalidate([{ type: "incidents" }]);
    await vi.waitFor(() => expect(failure(el, "handled")).not.toBeNull());
    await flush(el);
    const handledTable = el.shadowRoot!.querySelector("[data-test=handled-alerts-table]")!;
    expect(handledTable.shadowRoot!.textContent).not.toContain("Nothing was handled");
  });

  it("says so when the session may see no alerts", async () => {
    const api = stubApi({ listAlerts: vi.fn().mockResolvedValue({ visible: false, alerts: [] }) });
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=alerts-no-access]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("wt-tabs")).toBeNull();
  });

  it("retries both failed lists from Open and returns focus to the heading", async () => {
    const api = stubApi();
    for (const read of [api.listAlerts, api.listHandledAlerts])
      vi.mocked(read).mockRejectedValueOnce({ code: "server.internal" });
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
    await flush(el);
    expect(failure(el, "open")?.textContent).toContain("Alerts could not be loaded");
    expect(el.shadowRoot!.querySelector("[slot=row-refusal] wt-banner")).toBeNull();
    const retry = failure(el, "open")!.querySelector<HTMLElement>("[data-first-read-retry]")!;
    retry.focus();
    await userEvent.click(retry);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("h1")),
    );
    expect(rows(el, "open-alerts-table")).toHaveLength(2);
    expect(rows(el, "handled-alerts-table")).toHaveLength(1);
    expect(failure(el, "open")).toBeNull();
    expect(failure(el, "handled")).toBeNull();
  });

  it("keeps handled rows under the table panel after a failed refresh", async () => {
    await widePage();
    const api = stubApi();
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
    await flush(el);
    vi.mocked(api.listHandledAlerts).mockRejectedValue({ code: "server.internal" });
    api.liveData.invalidate([{ type: "incidents" }]);
    const list = el.shadowRoot!.querySelector("[data-test=handled-alerts-table]")!.shadowRoot!;
    await vi.waitFor(() => expect(list.querySelector("[data-first-read-failed]")).not.toBeNull());
    expect(el.shadowRoot!.querySelector("[slot=handled] > [data-first-read-failed]")).toBeNull();
    expect(rows(el, "handled-alerts-table")).toHaveLength(1);
  });

  it("keeps the open rows when their refresh fails", async () => {
    await widePage();
    const api = stubApi();
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
    await flush(el);
    vi.mocked(api.listAlerts).mockRejectedValue({ code: "server.internal" });
    api.liveData.invalidate([{ type: "incidents" }]);
    await vi.waitFor(() => expect(failure(el, "open")).not.toBeNull());
    expect(rows(el, "open-alerts-table")).toHaveLength(2);
    expect(failure(el, "handled")).toBeNull();
    const button = rows(el, "open-alerts-table")[0]!.querySelector("[data-test=alert-handle]")!;
    const table = el.shadowRoot!.querySelector("[data-test=open-alerts-table]")!;
    expect(
      table.getBoundingClientRect().top - failure(el, "open")!.getBoundingClientRect().bottom,
    ).toBeGreaterThanOrEqual(12);
    expect(failure(el, "open")!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      button.getBoundingClientRect().top,
    );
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
      const row = rows(el, "open-alerts-table")[0]!;
      const button = row.querySelector<HTMLElement>("[data-test=alert-handle]")!;
      expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(
        el.getBoundingClientRect().right,
      );

      el.style.inlineSize = "948px";
      await document.fonts.ready;
      const message = row.querySelector('[part="alert-message"]')!.getBoundingClientRect();
      const area = row.querySelector('[part="alert-area"]')!.getBoundingClientRect();
      expect(area.left - message.right).toBeLessThan(message.width / 4);
    } finally {
      await page.viewport(width, height);
    }
  });

  it.each(listWidths)(
    "shows the code of an alert it has no wording for, so it can still be identified, at %d px",
    async (width) => {
      await pageAt(width);
      const unworded: AlertView = { ...open, key: "incident:i9", code: "vendor.unmapped_check" };
      const api = stubApi({
        listAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [open, unworded] }),
      });
      const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
      await flush(el);
      await expectLayout(el, width);
      const [worded, raw] = rows(el, "open-alerts-table");
      expect(rowText(raw!)).toContain("vendor.unmapped_check");
      expect(rowText(worded!)).not.toContain("payment.refund_unresolved");
    },
  );

  it("says the box handled an alert when the server records neither who nor when", async () => {
    await widePage();
    const anonymous: AlertView = { ...handled, handledAt: undefined, handledBy: undefined };
    const api = stubApi({
      listHandledAlerts: vi.fn().mockResolvedValue({ visible: true, alerts: [anonymous] }),
    });
    history.replaceState(null, "", "/alerts/view/handled");
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api });
    await flush(el);
    const cells = rows(el, "handled-alerts-table")[0]!.querySelectorAll("td");
    expect(cells[cells.length - 1]!.textContent!.trim()).toBe("by the box");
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

describe("the alerts at phone width", () => {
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

  async function mountPhone(
    alerts: AlertView[],
    {
      width = 390,
      tab = "open",
      canOpen = () => false,
      openAlerts = [],
    }: {
      width?: number;
      tab?: "open" | "handled";
      canOpen?: (screen: string) => boolean;
      openAlerts?: AlertView[];
    } = {},
  ) {
    await pageOf(width, 844);
    const list = (shown: AlertView[]) =>
      vi.fn().mockResolvedValue({ visible: true, alerts: shown } satisfies AlertsResponse);
    const { el, host } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", {
      api: stubApi({
        listAlerts: list(tab === "open" ? alerts : openAlerts),
        listHandledAlerts: list(tab === "handled" ? alerts : []),
      }),
      canOpen,
    });
    await flush(el);
    if (tab === "handled")
      await page.getByRole("tab", { name: t("alerts.tab_handled"), exact: true }).click();
    const table = await phoneTable(el, `${tab}-alerts-table`);
    const shown = [...rows(el, `${tab}-alerts-table`)];
    expect(shown).toHaveLength(alerts.length);
    return { el, host, table, shown, scroll: table.shadowRoot!.querySelector(".scroll")! };
  }
  afterEach(() => window.scrollTo(0, 0));

  /** The alert row a list row draws, and its parts. */
  const alertRow = (row: Element) => row.querySelector<HTMLElement>("dashboard-alert-row")!;
  const rowPart = (row: Element, part: "item" | "words" | "details" | "code" | "handled") =>
    inRow(row, `[data-test=alert-${part}]`)!;

  it("gives an alert's words the whole row in normal weight, without breaking a word", async () => {
    setLocale("ca-ES");
    const code = "route.released_at_closed_station";
    const params = { orderNumber: 42, dishes: "Chips", station: "Upstairs bar" };
    const { shown } = await mountPhone([{ ...open, code, params, area: "kitchen" }]);
    const row = shown[0]!;
    const words = rowPart(row, "words");
    expect(words.textContent).toContain(alertMessage(code, params, "ca-ES"));
    expect(brokenWords(words)).toEqual([]);
    const top = phonePart(row, "phone-row-top");
    const rowBox = row.getBoundingClientRect();
    expect(top.getBoundingClientRect().width).toBeCloseTo(rowBox.width, 0);
    const { paddingInlineStart, paddingInlineEnd } = getComputedStyle(top);
    const item = rowPart(row, "item");
    const itemStyle = getComputedStyle(item);
    const run = drawn(words, /[^]+/g)[0]!;
    expect(run.lines, "words that fill their first line").toBeGreaterThan(1);
    const box = words.getBoundingClientRect();
    const itemBox = item.getBoundingClientRect();
    expect(itemBox.left - rowBox.left).toBeCloseTo(parseFloat(paddingInlineStart), 0);
    expect(rowBox.right - itemBox.right).toBeCloseTo(parseFloat(paddingInlineEnd), 0);
    expect(box.left - itemBox.left).toBeCloseTo(
      parseFloat(itemStyle.borderInlineStartWidth) + parseFloat(itemStyle.paddingInlineStart),
      0,
    );
    expect(itemBox.right - box.right).toBeCloseTo(parseFloat(itemStyle.paddingInlineEnd), 0);
    expectInside(run.rects, box, "words");
    expect(getComputedStyle(words).fontWeight).toBe("400");
  });

  it.each(["open", "handled"] as const)(
    "draws each alert's edge in its severity's colour (%s)",
    async (tab) => {
      const { shown, host } = await mountPhone(
        tab === "open" ? [ongoing, open] : [{ ...handled, severity: "notice" }],
        { tab },
      );
      host.style.setProperty("--wt-color-danger", "rgb(1, 2, 3)");
      host.style.setProperty("--wt-color-warning", "rgb(4, 5, 6)");
      host.style.setProperty("--wt-color-primary", "rgb(7, 8, 9)");
      expect(
        shown.map((row) => getComputedStyle(rowPart(row, "item")).borderInlineStartColor),
      ).toEqual(tab === "open" ? ["rgb(4, 5, 6)", "rgb(1, 2, 3)"] : ["rgb(7, 8, 9)"]);
    },
  );

  it.each(
    (
      [
        [
          "es-ES",
          {
            ...ongoing,
            area: "bills",
            code: "bill.overpaid",
            since: "2026-10-22T09:00:00.000Z",
            params: { count: 2, allIssued: true },
          },
          "Advertencia · Cuentas · 22 oct 09:00",
        ],
        [
          "en-GB",
          {
            ...open,
            area: "invoice_delivery",
            code: "example.alert",
            params: {},
            since: "2026-10-23T12:00:00.000Z",
          },
          "Problem · Invoice delivery · Yesterday 12:00",
          "example.alert",
        ],
        ["es-ES", { ...ongoing, area: "fiscal" }, "Advertencia · Facturación AEAT"],
        ["ca-ES", { ...ongoing, area: "invoice_delivery" }, "Advertiment · Enviament de factures"],
      ] as [string, AlertView, string, string?][]
    ).flatMap(([locale, alert, details, code]) =>
      [false, true].map((largerText) => ({ locale, alert, details, code, largerText })),
    ),
  )(
    'keeps every word and the time whole in "$details" ($locale, larger text: $largerText)',
    async ({ locale, alert, details, code, largerText }) => {
      today("2026-10-24T12:00:00Z");
      setLocale(locale);
      const { shown, host, scroll } = await mountPhone([alert]);
      if (largerText) {
        host.style.setProperty("--wt-font-size-sm", "var(--wt-font-size-lg)");
        host.style.setProperty("--wt-font-size-md", "var(--wt-font-size-lg)");
      }
      const row = shown[0]!;
      const line = rowPart(row, "details");
      expect(shownText(line)).toBe(details);
      expect(brokenWords(line)).toEqual([]);
      if (code === undefined) expect(inRow(row, "[data-test=alert-code]")).toBeNull();
      else {
        const codeLine = rowPart(row, "code");
        expect(shownText(codeLine)).toBe(code);
        expect(codeLine.getBoundingClientRect().bottom).toBeLessThanOrEqual(
          line.getBoundingClientRect().top,
        );
      }
      const times = drawn(line, /\S+(?: oct)? \d{2}:\d{2}/g);
      expect(times).toHaveLength(alert.since === null ? 0 : 1);
      for (const time of times) expect(time.lines, time.text).toBe(1);
      const text = drawn(line, /[^]+/g)[0]!.rects;
      expectInside(text, scroll.getBoundingClientRect(), details);
      expect(row.children, "nothing is drawn beside the words").toHaveLength(1);
      const handle = inRow(row, "[data-test=alert-handle]");
      expect(handle !== null).toBe(alert.kind === "event");
      if (handle)
        for (const rect of text)
          expect(rect.bottom).toBeLessThanOrEqual(handle.getBoundingClientRect().top);
    },
  );

  it.each(["open", "handled"] as const)(
    "never splits the time across lines in Spanish at 320 px (%s)",
    async (tab) => {
      today("2026-09-14T15:00:00Z");
      setLocale("es-ES");
      // Forty name lengths slide the time along the whole line.
      const alerts = Array.from({ length: 40 }, (_, n): AlertView => ({
        ...(tab === "open" ? open : handled),
        key: `incident:n${n}`,
        since: "2026-09-14T11:40:00.000Z",
        source: "device",
        deviceId: "d1",
        deviceName: "i".repeat(n + 1),
      }));
      const { shown, scroll } = await mountPhone(alerts, { width: 320, tab });
      const times = shown.flatMap((row) => drawn(rowPart(row, "details"), /Hoy 11:40/g));
      expect(times).toHaveLength(40);
      expect(times.filter(({ lines }) => lines !== 1)).toEqual([]);
      const starts = times.map(({ rects }) => Math.round(rects[0]!.left));
      expect(new Set(starts).size, "places along the line").toBeGreaterThan(2);
      for (const { rects } of times)
        expectInside(rects, scroll.getBoundingClientRect(), "Hoy 11:40");
      if (tab === "handled") {
        const handledTimes = shown.flatMap((row) => drawn(rowPart(row, "handled"), /Hoy 13:00/g));
        expect(handledTimes).toHaveLength(40);
        expect(handledTimes.filter(({ lines }) => lines !== 1)).toEqual([]);
      }
    },
  );

  it("lists a handled alert as its words, its grey line, then one line saying who handled it and when", async () => {
    today("2026-09-14T15:00:00Z");
    const { shown, scroll } = await mountPhone(
      [
        { ...handled, source: "device", deviceId: "d1", deviceName: "Bar 1" },
        { ...handled, key: "incident:i5", handledAt: undefined, handledBy: undefined },
        { ...handled, key: "incident:i6", handledBy: null },
      ],
      { tab: "handled" },
    );
    const [named, anonymous, automatic] = shown;
    expect(shownText(rowPart(named!, "words"))).toContain(
      "A card refund of €12.50 has been waiting",
    );
    const details = rowPart(named!, "details");
    expect(shownText(details)).toBe("Problem · Card payments · Bar 1 · Today 12:00");
    const who = rowPart(named!, "handled");
    expect(shownText(who)).toBe("Handled: Today 13:00 by Marta");
    expect(who.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      details.getBoundingClientRect().bottom,
    );
    expect(brokenWords(details)).toEqual([]);
    expect(brokenWords(who)).toEqual([]);
    expect(shownText(rowPart(anonymous!, "details"))).toBe("Problem · Card payments · Today 12:00");
    expect(shownText(rowPart(anonymous!, "handled"))).toBe("Handled: by the box");
    expect(shownText(rowPart(automatic!, "handled"))).toBe("Handled: Today 13:00 by the box");
    expect(named!.children).toHaveLength(1);
    expect(inRow(named!, "wt-button")).toBeNull();
    expect(scroll.scrollWidth).toBe(scroll.clientWidth);
  });

  it("leaves no space under the details of an alert without buttons", async () => {
    const { shown } = await mountPhone([ongoing, open]);
    const [quiet, withButton] = shown;
    expect(inRow(quiet!, "wt-button")).toBeNull();
    /** How far the alert's row runs on below `element`, inside its padding. */
    const spaceInRow = (row: Element, element: Element) => {
      const item = rowPart(row, "item");
      return (
        item.getBoundingClientRect().bottom -
        parseFloat(getComputedStyle(item).paddingBottom) -
        element.getBoundingClientRect().bottom
      );
    };
    expect(Math.abs(spaceInRow(quiet!, rowPart(quiet!, "details")))).toBeLessThanOrEqual(1);
    expect(Math.abs(spaceUnder(alertRow(quiet!)))).toBeLessThanOrEqual(1);
    const handle = inRow(withButton!, "[data-test=alert-handle]")!;
    expect(spaceInRow(withButton!, rowPart(withButton!, "details"))).toBeGreaterThan(
      handle.getBoundingClientRect().height,
    );
  });

  it.each(["open", "handled"] as const)(
    "opens the filing case from the link in the alert's words (%s)",
    async (tab) => {
      const registroId = filingCase.params.registroId as string;
      const { shown, table } = await mountPhone(
        tab === "open"
          ? [filingCase]
          : [{ ...handled, code: "fiscal.reconcile_drift_errores", params: { registroId } }],
        {
          tab,
          canOpen: (screen) => screen === "fiscal-filing",
          openAlerts: [{ ...filingCase, params: { count: 1, openCaseRecordIds: [registroId] } }],
        },
      );
      const link = rowPart(shown[0]!, "words").querySelector("a")!;
      expect(link.textContent).toBe("filing case");
      const previous = { state: history.state as unknown, href: location.href };
      const guard = new NavigationGuard(window, {
        isDirty: () => false,
        request: async (proceed) => {
          await proceed();
          return "proceeded";
        },
      });
      onTestFinished(() => {
        guard.dispose();
        history.replaceState(previous.state, "", previous.href);
      });
      const at = link.getClientRects()[0]!;
      const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
      expect(table.shadowRoot!.elementFromPoint(x, y)).toBe(alertRow(shown[0]!));
      expect(alertRow(shown[0]!).shadowRoot!.elementFromPoint(x, y)).toBe(link);
      await userEvent.click(link);
      await expect.poll(() => location.pathname).toBe(`/fiscal-filing/case/${registroId}`);
    },
  );

  /** Each button is inside the list and the screen, under the details, and nothing covers it. */
  function expectButtonsReachable(table: Table, row: Element, count: number): void {
    const box = table.shadowRoot!.querySelector(".scroll")!.getBoundingClientRect();
    const actions = inAlertRows(row, "[data-test=alert-handle], [data-test=alert-go-to]");
    expect(actions).toHaveLength(count);
    for (const action of actions) {
      const name = action.getAttribute("data-test")!;
      const button = action.shadowRoot!.querySelector("button")!;
      // Scrolled vertically only, so a sideways position is as the person first sees it.
      window.scrollBy(0, button.getBoundingClientRect().top - 100);
      const at = button.getBoundingClientRect();
      expect(at.right, name).toBeLessThanOrEqual(box.right);
      expect(at.left, name).toBeGreaterThanOrEqual(box.left);
      expect(at.right, `${name} against the screen`).toBeLessThanOrEqual(window.innerWidth);
      expect(at.top, `${name} under the details`).toBeGreaterThanOrEqual(
        rowPart(row, "details").getBoundingClientRect().bottom,
      );
      // Hit-tested from the table's shadow root, then from the row's: the button's label is
      // slotted text, which a hit test inside the button's own shadow root reports as its host.
      const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
      expect(table.shadowRoot!.elementFromPoint(x, y), `${name} is covered`).toBe(alertRow(row));
      expect(alertRow(row).shadowRoot!.elementFromPoint(x, y), `${name} is covered`).toBe(action);
    }
  }

  it.each(["en-GB", "es-ES"])(
    "keeps every open alert's action button on screen and uncovered with nothing scrolling sideways (320 px, %s)",
    async (locale) => {
      today("2026-09-15T12:00:00Z");
      setLocale(locale);
      const { table, shown, scroll } = await mountPhone([long, open, ongoing], {
        width: 320,
        canOpen: () => true,
      });
      expect(scroll.scrollWidth, "the table fits its box").toBe(scroll.clientWidth);
      expect(scroll.scrollLeft).toBe(0);
      for (const row of shown) expectButtonsReachable(table, row, 1);
    },
  );

  it.each(["en-GB", "es-ES"])(
    "keeps both of the held-payments alert's buttons on screen and uncovered under a long alert (390 px, %s)",
    async (locale) => {
      setLocale(locale);
      const { table, shown, scroll } = await mountPhone([long, held], { canOpen: () => true });
      expect(scroll.scrollWidth, "the table fits its box").toBe(scroll.clientWidth);
      expectButtonsReachable(table, shown[1]!, 2);
    },
  );

  it.each(["es-ES", "ca-ES"])(
    "puts each button on its own line, each label on one line (320 px, %s)",
    async (locale) => {
      setLocale(locale);
      const { table, shown } = await mountPhone([{ ...held, screen: "prep-stations" }], {
        width: 320,
        canOpen: () => true,
      });
      expectButtonsReachable(table, shown[0]!, 2);
      const [handle, goTo] = inAlertRows(shown[0]!, "wt-button");
      for (const button of [handle!, goTo!])
        expect(drawn(button, /\S[^]*\S/g).map(({ lines }) => lines)).toEqual([1]);
      expect(goTo!.getBoundingClientRect().top).toBeGreaterThan(
        handle!.getBoundingClientRect().bottom,
      );
    },
  );

  it.each(["en-GB", "es-ES"])("heads the wide table's buttons with words (%s)", async (locale) => {
    setLocale(locale);
    await widePage();
    const { el } = await mountWidget<AlertsScreen>("dashboard-alerts-screen", { api: stubApi() });
    await flush(el);
    const table = el.shadowRoot!.querySelector("[data-test=open-alerts-table]")!;
    const heading = table.shadowRoot!.querySelector('thead th[data-pinned="end"]')!;
    expect(heading.querySelector("wt-icon")).toBeNull();
    expect(heading.textContent?.trim()).toBe(t("alerts.col_actions"));
  });
});

const captureCases = (["en-GB", "es-ES"] as const).flatMap((locale) =>
  (["light", "dark"] as const).flatMap((theme) =>
    [390, 1280].map((width) => ({ locale, theme, width })),
  ),
);
it.each(captureCases)(
  "shows both capture figures for every payment in $locale $theme at $width",
  async ({ locale, theme, width }) => {
    today("2026-09-20T12:00:00Z");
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
      if (width === 390) await phoneTable(el);
      const text = rowText(rows(el, "open-alerts-table")[0]!);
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
      if (width === 390) {
        const box = row.getBoundingClientRect();
        const words = inRow(row, "[data-test=alert-words]")!;
        const details = inRow(row, "[data-test=alert-details]")!;
        const handle = inRow(row, "[data-test=alert-handle]")!.getBoundingClientRect();
        expectInside(
          drawn(words, /\S+/g).flatMap((word) => word.rects),
          box,
          "words",
        );
        expect(words.getBoundingClientRect().bottom).toBeLessThanOrEqual(
          details.getBoundingClientRect().top,
        );
        const time = drawn(details, /14 [Ss]ept? 12:00/g);
        expect(time).toHaveLength(1);
        expect(time[0]!.lines).toBe(1);
        expectInside(time[0]!.rects, box, "time");
        expect(details.getBoundingClientRect().bottom).toBeLessThanOrEqual(handle.top);
      } else {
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
      }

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
    ).toBe(tableDefaultWords(currentLocale()).filters);
  });
});
