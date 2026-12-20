import { LiveData } from "@waitron/dashboard-kit";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { DashboardApi } from "../api/client.js";
import type { DrawerCloseHistoryDto } from "../api/reporting-api.js";
import type { SalesScreen } from "../screens/dashboard-sales-screen.js";
import "../screens/dashboard-sales-screen.js";
import { useLocale } from "../testing/locale-setup.js";
import { setLocale, t } from "../i18n/t.js";
import {
  cleanupWidgets,
  dateFilterField,
  expectNoA11yViolations,
  mountWidget,
  openCustomDates,
} from "./test-helpers.js";

useLocale("en-GB");
afterEach(cleanupWidgets);

const first = {
  at: "2026-11-20T17:00:00Z",
  person: "Alex",
  expected: "10.00",
  counted: "8.00",
  difference: "-2.00",
  cashMoved: true,
};
const history: DrawerCloseHistoryDto = {
  timeZone: "Europe/Madrid",
  closes: [
    {
      id: "pending",
      drawerId: "bar",
      drawerName: "Bar drawer",
      assigned: false,
      deleted: false,
      first,
      recount: null,
      finished: null,
    },
    {
      id: "count",
      drawerId: "kitchen",
      drawerName: "Kitchen drawer",
      assigned: false,
      deleted: false,
      first,
      recount: {
        ...first,
        person: "Robin",
        counted: "9.00",
        difference: "-1.00",
        cashMoved: false,
      },
      finished: {
        id: "close",
        person: "Robin",
        at: "2026-11-20T17:05:00Z",
        bankWithdrawal: "6.00",
        amountLeft: "3.00",
        difference: "-1.00",
        cashAfterCount: "2.00",
      },
    },
  ],
};
const printers = [
  { id: "p1", name: "Counter printer" },
  { id: "p2", name: "Kitchen printer" },
];

function fixture() {
  const liveData = new LiveData();
  const getDrawerCloses = vi.fn().mockResolvedValue(history);
  const printDrawerClose = vi.fn().mockResolvedValue({ jobId: "job" });
  const api = {
    liveData,
    background: { getDrawerCloses },
    getDrawerCloses: vi.fn().mockRejectedValue(new Error("expected a passive read")),
    getReportPrinters: async () => printers,
    getSalesOverview: async () => ({ businessDay: "2026-11-20" }),
    printDrawerClose,
  } as unknown as DashboardApi;
  return { api, getDrawerCloses, printDrawerClose, liveData };
}

const body = (el: SalesScreen) =>
  el.shadowRoot!.querySelector("dashboard-drawer-close-history")?.shadowRoot;
const text = (el: SalesScreen) => body(el)?.textContent ?? "";

it("uses Valencian drawer search and empty-result labels", async () => {
  setLocale("ca-ES-valencia");
  const { api, getDrawerCloses } = fixture();
  getDrawerCloses.mockResolvedValue({
    ...history,
    closes: Array.from({ length: 8 }, (_, index) => ({
      ...history.closes[0]!,
      id: `close-${index}`,
      drawerId: `drawer-${index}`,
      drawerName: `Drawer ${index}`,
    })),
  });
  const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
  await vi.waitFor(() => expect(text(el)).toContain("Drawer 7"));
  const picker = body(el)!.querySelector('wt-combobox[name="drawerId"]')!.shadowRoot!;
  await userEvent.click(page.elementLocator(picker.querySelector(".trigger")!));
  const search = picker.querySelector<HTMLInputElement>("input.search")!;
  expect(search.placeholder).toBe("Busca");
  await userEvent.type(page.elementLocator(search), "zz");
  expect(picker.querySelector(".empty")?.textContent?.trim()).toBe("Cap resultat");
});

it("uses the Sales dates and preserves the drawer filter on a passive refresh", async () => {
  const { api, getDrawerCloses, liveData } = fixture();
  const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
  await vi.waitFor(() => expect(text(el)).toContain("Bar drawer"));
  expect(getDrawerCloses).toHaveBeenLastCalledWith("2026-11-20", "2026-11-20");
  await chooseOption(body(el)!.querySelector('wt-combobox[name="drawerId"]')!, "kitchen");
  await vi.waitFor(() => expect(body(el)!.querySelectorAll("[slot=heading]")).toHaveLength(1));
  expect(body(el)!.querySelector("[slot=heading]")!.textContent).toContain("Kitchen drawer");

  getDrawerCloses.mockResolvedValue({
    ...history,
    closes: [history.closes[0]!, { ...history.closes[1]!, drawerName: "Back counter" }],
  });
  liveData.invalidate([{ type: "drawer_entries" }]);
  await vi.waitFor(() =>
    expect(body(el)!.querySelector("[slot=heading]")!.textContent).toContain("Back counter"),
  );
  expect(body(el)!.querySelectorAll("[slot=heading]")).toHaveLength(1);
  expect(getDrawerCloses).toHaveBeenLastCalledWith("2026-11-20", "2026-11-20");
});

it("shows the new date range when it has no counts for the previously selected drawer", async () => {
  const { api, getDrawerCloses, printDrawerClose } = fixture();
  let finishPrint!: (value: { jobId: string }) => void;
  const pendingPrint = new Promise<{ jobId: string }>((resolve) => (finishPrint = resolve));
  printDrawerClose.mockReturnValue(pendingPrint);
  const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
  await vi.waitFor(() => expect(text(el)).toContain("Kitchen drawer"));
  await chooseOption(body(el)!.querySelector('wt-combobox[name="drawerId"]')!, "kitchen");
  const row = body(el)!.querySelector("wt-disclosure")!;
  row.open = true;
  row.querySelector<HTMLElement>("wt-button")!.click();
  expect(printDrawerClose).toHaveBeenCalledWith("close", "p1");
  getDrawerCloses.mockResolvedValue({ ...history, closes: [history.closes[0]!] });
  await openCustomDates(el);
  dateFilterField(el, "to").dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: "2026-11-21" },
      bubbles: true,
      composed: true,
    }),
  );
  await vi.waitFor(() =>
    expect(body(el)!.querySelector("[slot=heading]")?.textContent ?? "").toContain("Bar drawer"),
  );
  expect(getDrawerCloses).toHaveBeenLastCalledWith("2026-11-20", "2026-11-21");
  finishPrint({ jobId: "old-view" });
  await pendingPrint;
  await new Promise(requestAnimationFrame);
  expect(body(el)!.querySelector('[role="status"]')!.textContent?.trim()).toBe("");
});

it.each(["light", "dark"] as const)(
  "shows pending counts and reprint feedback in %s theme",
  async (theme) => {
    const { api, printDrawerClose } = fixture();
    const { el, host } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api }, theme);
    await vi.waitFor(() => expect(body(el)?.querySelectorAll("[slot=heading]")).toHaveLength(2));
    const [pending, finished] = body(el)!.querySelectorAll("wt-disclosure");
    pending!.open = true;
    finished!.open = true;
    expect(pending!.textContent).toContain("Count pending");
    expect(body(el)!.querySelector('wt-combobox[name="printerId"]')).toBeNull();
    expect(pending!.textContent).toContain("Alex");
    expect(pending!.textContent).toContain("Assign a till");
    expect(pending!.querySelector("wt-button")).toBeNull();
    expect(finished!.textContent).toContain("Robin");
    expect(finished!.textContent).not.toContain("Assign a till");
    expect(finished!.textContent).toContain("Cash moved after the count +€2.00");
    const [firstCount, recount] = finished!.querySelectorAll("dd");
    expect(firstCount!.textContent).toContain("Cash moved while counting.");
    expect(recount!.textContent).not.toContain("Cash moved while counting.");
    expect(text(el)).toContain("Pending counts show for any date.");
    const guide = body(el)!.querySelector('a[href$="#drawer-close-history"]')!;
    host.style.setProperty("--wt-color-primary-text", "rgb(31, 92, 82)");
    expect(getComputedStyle(guide).color).toBe("rgb(31, 92, 82)");
    host.style.removeProperty("--wt-color-primary-text");
    await chooseOption(el.shadowRoot!.querySelector('[data-test="print-printer"]')!, "p2");

    printDrawerClose.mockRejectedValueOnce({ code: "printer.not_found" });
    finished!.querySelector<HTMLElement>("wt-button")!.click();
    await vi.waitFor(() =>
      expect(
        body(el)!
          .querySelector<HTMLElementTagNameMap["wt-banner"]>(
            'wt-combobox ~ p.muted + .list-refusal > wt-banner[role="alert"]',
          )
          ?.message.trim(),
      ).toBe("That printer no longer exists."),
    );
    expect(printDrawerClose).toHaveBeenCalledWith("close", "p2");
    finished!.querySelector<HTMLElement>("wt-button")!.click();
    await vi.waitFor(() =>
      expect(body(el)!.querySelector('[role="status"]')?.textContent).toContain("Kitchen printer"),
    );
    expect(body(el)!.querySelector(".list-refusal")).toBeNull();
    await expectNoA11yViolations(host);

    printDrawerClose.mockRejectedValueOnce({ code: "printer.not_found" });
    finished!.querySelector<HTMLElement>("wt-button")!.click();
    await vi.waitFor(() => expect(body(el)!.querySelector(".list-refusal")).not.toBeNull());
    await chooseOption(body(el)!.querySelector('wt-combobox[name="drawerId"]')!, "bar");
    expect(body(el)!.querySelector(".list-refusal")).toBeNull();
  },
);

it("shows shapes until the dates are confirmed to have no drawer counts", async () => {
  const { api, getDrawerCloses } = fixture();
  let answer!: (report: DrawerCloseHistoryDto) => void;
  const pending = new Promise<DrawerCloseHistoryDto>((resolve) => (answer = resolve));
  getDrawerCloses.mockReturnValue(pending);
  const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
  await vi.waitFor(() => expect(body(el)?.querySelector("wt-placeholder")).toBeTruthy());
  expect(text(el)).not.toContain(t("sales.drawer_empty"));
  answer({ ...history, closes: [] });
  await vi.waitFor(() => expect(text(el)).toContain(t("sales.drawer_empty")));
  expect(body(el)!.querySelector('wt-card [role="status"]')).not.toBeNull();
  expect(body(el)!.querySelector("wt-placeholder")).toBeNull();
  expect(body(el)!.querySelector('wt-combobox[name="drawerId"]')).toBeNull();
});

it("retries a failed count read and keeps the counts if a refresh fails", async () => {
  const { api, getDrawerCloses, liveData } = fixture();
  getDrawerCloses.mockRejectedValueOnce({ code: "connection.failed" });
  const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", {
    api,
    reportDay: "2026-11-20",
  });
  await vi.waitFor(() => expect(body(el)?.querySelector("[data-stage=unreachable]")).toBeTruthy());
  expect(text(el)).not.toContain(t("sales.drawer_empty"));
  await userEvent.click(body(el)!.querySelector<HTMLElement>("[data-first-read-retry]")!);
  await vi.waitFor(() => expect(text(el)).toContain("Kitchen drawer"));
  expect(body(el)!.querySelector("[data-first-read-failed]")).toBeNull();

  getDrawerCloses.mockRejectedValue({ code: "server.internal" });
  liveData.invalidate([{ type: "drawer_entries" }]);
  await vi.waitFor(() => expect(text(el)).toContain("Drawer close history could not be loaded."));
  expect(text(el)).toContain("Kitchen drawer");
  const panel = body(el)!.querySelector("[data-first-read-failed]")!;
  const { bottom } = panel.getBoundingClientRect();
  const field = body(el)!.querySelector("wt-combobox")!;
  expect(field.getBoundingClientRect().top - bottom).toBe(12);
  const heading = body(el)!.querySelector("[slot=heading]")!;
  expect(bottom).toBeLessThanOrEqual(heading.getBoundingClientRect().top);
});

it("drops a failed count read when a different range starts loading", async () => {
  const { api, getDrawerCloses } = fixture();
  getDrawerCloses
    .mockRejectedValueOnce({ code: "server.internal" })
    .mockReturnValue(new Promise(() => {}));
  const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", {
    api,
    reportDay: "2026-11-20",
  });
  await vi.waitFor(() => expect(body(el)?.querySelector("[data-first-read-failed]")).toBeTruthy());
  dateFilterField(el, "to").dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: "2026-11-21" },
      bubbles: true,
      composed: true,
    }),
  );
  await vi.waitFor(() => expect(body(el)?.querySelector("wt-placeholder")).toBeTruthy());
  expect(body(el)!.querySelector("[data-first-read-failed]")).toBeNull();
});

it("marks a deleted drawer and shows cash taken out after the count without a plus sign", async () => {
  const { api, getDrawerCloses } = fixture();
  const close = history.closes[1]!;
  getDrawerCloses.mockResolvedValue({
    ...history,
    closes: [
      { ...close, deleted: true, finished: { ...close.finished!, cashAfterCount: "-4.50" } },
    ],
  });
  const { el } = await mountWidget<SalesScreen>("dashboard-sales-screen", { api });
  await vi.waitFor(() => expect(text(el)).toContain(t("sales.drawer_deleted")));
  expect(text(el)).not.toContain(t("sales.drawer_unassigned"));
  const after = [...body(el)!.querySelectorAll("p")].find((p) =>
    p.textContent!.includes("Cash moved after the count"),
  )!;
  expect(after.textContent!.replace(/\s+/g, " ").trim()).toMatch(/count −\u2060€4\.50$/);
});
