import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { DashboardApi } from "../api/client.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { en, es } from "../i18n/strings.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { HandoverReportWarning } from "./handover-report-warning.js";

const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

it.each([
  ["en-GB", en],
  ["es-ES", es],
] as const)(
  "shows the general warning from the existence read and links to intervals (%s)",
  async (language, words) => {
    setLocale(language);
    const { el } = await mountWidget<HandoverReportWarning>("dashboard-handover-report-warning", {
      api: {
        getHandoverWarning: async () => ({
          hasEmergencyHandover: true,
          hasReturnedInvoices: false,
        }),
        listHandoverIntervals: async () => {
          throw new Error("A report load must not run the full read");
        },
      } as unknown as DashboardApi,
    });
    expect(el.shadowRoot).not.toBeNull();
    await vi.waitFor(() =>
      expect(el.shadowRoot?.textContent).toContain(words["handover_warning.unconfirmed"]),
    );
    expect(el.shadowRoot!.querySelector("a")!.getAttribute("href")).toBe("/handover-intervals");
    expect(el.shadowRoot!.querySelector("a")!.textContent).toContain(
      words["handover_warning.check"],
    );
  },
);

it("keeps a slow check and an empty answer quiet", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  let answer!: (value: unknown) => void;
  const { el } = await mountWidget<HandoverReportWarning>("dashboard-handover-report-warning", {
    api: {
      getHandoverWarning: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    } as unknown as DashboardApi,
  });
  const root = el.shadowRoot!;
  await vi.advanceTimersByTimeAsync(5100);
  vi.useRealTimers();
  expect(el.getBoundingClientRect().height).toBe(0);
  answer({ hasEmergencyHandover: false, hasReturnedInvoices: false });
  await vi.waitFor(() => expect(root.querySelector("wt-placeholder")).toBeNull());
  expect(root.querySelector(".notice")).toBeNull();
});

it("starts quietly and retains warning or failure while refreshing or retrying", async () => {
  setLocale("en-GB");
  let answer!: (value: unknown) => void;
  let refuse!: (reason: unknown) => void;
  const list = vi.fn(
    () =>
      new Promise((resolve, reject) => {
        answer = resolve;
        refuse = reject;
      }),
  );
  const { el } = await mountWidget<HandoverReportWarning>("dashboard-handover-report-warning", {
    api: { getHandoverWarning: list } as unknown as DashboardApi,
  });
  expect(el.shadowRoot).not.toBeNull();
  const region = el.shadowRoot!.querySelector("[role=status]");
  expect(region).not.toBeNull();
  expect(region!.textContent!.trim()).toBe("");
  expect(el.shadowRoot!.querySelector(".notice")).toBeNull();
  answer({ hasEmergencyHandover: true, hasReturnedInvoices: true });
  await vi.waitFor(() => expect(el.shadowRoot?.querySelector("a")).toBeTruthy());
  expect(el.shadowRoot!.querySelector("[role=status]")).toBe(region);
  await userEvent.click(el.shadowRoot!.querySelector("wt-button")!);
  expect(el.shadowRoot!.textContent).toContain(en["handover_warning.unconfirmed"]);
  expect(el.shadowRoot!.textContent).toContain(en["handover_warning.returned"]);
  expect(el.shadowRoot!.querySelector("a")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("wt-button")!.disabled).toBe(true);
  refuse({ code: "report.failed" });
  await vi.waitFor(() =>
    expect(el.shadowRoot?.textContent).toContain(en["handover_warning.unavailable"]),
  );
  expect(el.shadowRoot!.querySelector("a")).toBeNull();
  expect(el.shadowRoot!.textContent).toContain("Takings from another box may be missing.");
  const retry = el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
  expect(retry).not.toBeNull();
  await userEvent.click(retry!);
  expect(el.shadowRoot!.textContent).toContain(en["handover_warning.unavailable"]);
  expect(retry!.shadowRoot!.querySelector("button")!.getAttribute("aria-disabled")).toBe("true");
  expect(list).toHaveBeenCalledTimes(3);
  answer({ hasEmergencyHandover: false, hasReturnedInvoices: false });
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-first-read-failed]")).toBeNull(),
  );
  expect(el.shadowRoot!.querySelector(".notice")).toBeNull();
  expect(el.shadowRoot!.querySelector("[role=status]")).toBe(region);
  expect(el.shadowRoot!.textContent!.trim()).toBe("");
});

it.each([
  ["en-GB", en],
  ["es-ES", es],
] as const)(
  "shows returned invoices alone or alongside emergency history with shared controls (%s)",
  async (language, words) => {
    setLocale(language);
    for (const hasEmergencyHandover of [false, true]) {
      const { el } = await mountWidget<HandoverReportWarning>("dashboard-handover-report-warning", {
        api: {
          getHandoverWarning: async () => ({ hasEmergencyHandover, hasReturnedInvoices: true }),
        } as unknown as DashboardApi,
      });
      await vi.waitFor(() =>
        expect(el.shadowRoot!.textContent).toContain(words["handover_warning.returned"]),
      );
      expect(el.shadowRoot!.textContent!.includes(words["handover_warning.unconfirmed"])).toBe(
        hasEmergencyHandover,
      );
      expect(el.shadowRoot!.querySelectorAll("a")).toHaveLength(1);
      expect(el.shadowRoot!.querySelector("a")!.getAttribute("href")).toBe("/handover-intervals");
      expect(el.shadowRoot!.querySelectorAll("wt-button")).toHaveLength(1);
    }
  },
);
