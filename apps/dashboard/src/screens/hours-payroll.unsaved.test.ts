import { hoursText } from "@waitron/dashboard-modules/hours-ui";
import { currentLocale, setLocale } from "../i18n/t.js";
import { LitElement, nothing } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { LeaveController } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { PayrollWindow } from "./hours-payroll.js";

class PayrollHost extends LitElement {
  leave = new LeaveController(this);
  payroll?: PayrollWindow;
  override render() {
    return this.payroll?.render(false) ?? nothing;
  }
}
customElements.define("payroll-leave-test", PayrollHost);
afterEach(cleanupWidgets);

it("protects a changed payroll amount, showing the limit beside an excessive value without revealing pay", async () => {
  const { el } = await mountWidget<PayrollHost>("payroll-leave-test", {});
  el.payroll = new PayrollWindow(
    el,
    {
      employmentIds: ["job"],
      countFrom: "2026-01-01",
      holidays: { year: 2026, left: 0, unknown: null },
      owed: {
        question: { minutes: 126 },
        totalMinutes: 126,
        monthEnd: null,
        forPayroll: { startMinutes: 126, mostMinutes: 126 },
      },
    },
    { month: "2026-10", ended: false, payableDuringContract: true },
    true,
    el,
    vi.fn(),
    vi.fn(),
  );
  el.requestUpdate();
  await el.updateComplete;
  const root = el.shadowRoot!;
  expect(root.querySelector("wt-sum-lines")).toBeNull();
  expect(el.leave.coordinator.isDirty()).toBe(false);
  expect.soft(root.querySelectorAll("wt-number-stepper")).toHaveLength(2);
  const minutes = root.querySelectorAll("wt-number-stepper")[1]!;
  minutes.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "7" } }));
  await el.updateComplete;
  expect(el.leave.coordinator.isDirty()).toBe(true);
  expect(minutes.error).toBe("");
  root.querySelector<HTMLElement>("wt-button:not([slot])")!.click();
  await el.updateComplete;
  expect(minutes.error).toContain("2 h 6 min");
  expect(root.querySelector("wt-button:not([slot])")).toHaveProperty("disabled", true);
  void root.querySelector("wt-modal")!.requestClose("escape");
  expect(el.leave.asking).toBe(true);
});

it("shows the time off removed from the waiting entry first, rounding the balance left", async () => {
  const { el } = await mountWidget<PayrollHost>("payroll-leave-test", {});
  el.payroll = new PayrollWindow(
    el,
    {
      employmentIds: ["job"],
      countFrom: "2026-01-01",
      holidays: { year: 2026, left: 0, unknown: null },
      owed: {
        question: { minutes: 240 },
        totalMinutes: 420,
        monthEnd: null,
        forPayroll: {
          startMinutes: 300,
          mostMinutes: 300,
          entries: [
            {
              minutes: 60,
              workedMinutes: 60,
              backMinutesPerHour: 60,
              waiting: false,
              fullTime: true,
            },
            {
              minutes: 360,
              workedMinutes: 240,
              backMinutesPerHour: 90,
              waiting: true,
              fullTime: true,
            },
          ],
        },
      },
    },
    { month: "2026-10", ended: false, payableDuringContract: false },
    true,
    el,
    vi.fn(),
    vi.fn(),
  );
  el.requestUpdate();
  await el.updateComplete;
  const root = el.shadowRoot!;
  const text = () => root.textContent.replace(/\s+/g, " ");
  expect(text()).toContain("4 h on payroll");
  expect(text()).toContain("6 h off what is owed");
  const [hours, minutes] = root.querySelectorAll("wt-number-stepper");
  hours!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "3" } }));
  minutes!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "59" } }));
  await el.updateComplete;
  expect(text()).toContain("5 h 58 min off what is owed");
});

it("distinguishes Basque daily and hourly prices and elides the Catalan month in the title", async () => {
  const previous = currentLocale();
  try {
    setLocale("eu-ES");
    const { el } = await mountWidget<PayrollHost>("payroll-leave-test", {});
    el.payroll = new PayrollWindow(
      el,
      {
        employmentIds: ["job"],
        countFrom: "2026-01-01",
        holidays: { year: 2026, left: 5, unknown: null },
        payrollFullTime: false,
        prices: { extraHourCents: 1260, holidayDayCents: 5143 },
        owed: {
          question: null,
          totalMinutes: 60,
          monthEnd: null,
          forPayroll: { startMinutes: 60, mostMinutes: 60 },
        },
      },
      { month: "2026-10", ended: true, payableDuringContract: false },
      false,
      el,
      vi.fn(),
      vi.fn(),
    );
    el.requestUpdate();
    await el.updateComplete;
    const root = el.shadowRoot!;
    expect(root.querySelector("wt-number-stepper")!.label).toBe(
      hoursText("eu-ES", "hours.pay_part"),
    );
    const units = root
      .querySelector("wt-sum-lines")!
      .lines.map(({ label }) => String(label).split(" ").at(-1));
    expect.soft(units).toHaveLength(2);
    expect.soft(units[1]).not.toBe(units[0]);
    setLocale("ca-ES");
    el.requestUpdate();
    await el.updateComplete;
    expect(root.querySelector("wt-modal")!.heading).toContain("d’");
  } finally {
    setLocale(previous);
  }
});

it("warns from nine tenths, distinguishes a minute over and still saves four hours at 78", async () => {
  const { el } = await mountWidget<PayrollHost>("payroll-leave-test", {});
  const submit = vi.fn();
  const root = el.shadowRoot!;
  const show = async (paid: number, kind?: "part" | "late") => {
    el.payroll?.dispose();
    el.payroll = new PayrollWindow(
      el,
      {
        employmentIds: ["job"],
        countFrom: "2026-01-01",
        holidays: { year: 2026, left: 0, unknown: null },
        paidYear: {
          year: 2026,
          minutes: paid * 60,
          limitMinutes: 4800,
          profile: "Kitchen, full time",
        },
        owed: {
          question: null,
          totalMinutes: 1320,
          monthEnd: null,
          forPayroll: {
            startMinutes: 240,
            mostMinutes: 1320,
            ...(kind && {
              entries: [
                {
                  minutes: 1320,
                  workedMinutes: 1320,
                  backMinutesPerHour: 60,
                  waiting: false,
                  fullTime: kind === "late",
                  overdueYear: 2026,
                },
              ],
            }),
          },
        },
      },
      { month: "2026-12", ended: false, payableDuringContract: false },
      false,
      el,
      vi.fn(),
      submit,
    );
    el.requestUpdate();
    await el.updateComplete;
  };
  const change = async (index: number, value: string) => {
    root
      .querySelectorAll("wt-number-stepper")
      [index]!.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    await el.updateComplete;
  };
  const words = () => root.textContent.replace(/\s+/g, " ");
  await show(82, "late");
  expect(words()).toContain("82 h paid in 2026. Kitchen, full time: up to 80 h.");
  await show(81, "part");
  expect(words()).not.toContain("paid in 2026");
  await show(67);
  expect(words()).not.toContain("paid in 2026");
  await change(0, "5");
  expect(words()).toContain("72 / 80 h paid in 2026");
  await change(0, "13");
  expect(words()).toContain("80 / 80 h paid in 2026");
  expect(root.querySelector('div[style*="--wt-color-warning"]')?.textContent).toContain("2026");
  await change(1, "1");
  expect(root.querySelector('div[style*="--wt-color-danger"]')?.textContent).toContain("2026");
  expect(words()).toContain("80 h 1 min paid in 2026. Kitchen, full time: up to 80 h.");
  expect(root.textContent).toContain("80\u00a0h\u00a01\u00a0min");
  await show(78);
  expect(words()).toContain("82 h paid in 2026. Kitchen, full time: up to 80 h.");
  root.querySelector<HTMLElement>("wt-button:not([slot])")!.click();
  expect(submit).toHaveBeenCalledWith(expect.objectContaining({ workedMinutes: 240 }));
});
