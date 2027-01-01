import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import "./my-schedule-screen.js";
import { codeMessage } from "../i18n/codes.js";
import type { MyScheduleScreen } from "./my-schedule-screen.js";
import type { DashboardApi } from "../api/client.js";
import type { MyAbsence, MyShift, MySwap, RosterEntry } from "../api/staff-api.js";

const roster: RosterEntry[] = [
  { personId: "me", displayName: "Me" },
  { personId: "col1", displayName: "Colleague" },
];
const shifts: MyShift[] = [
  {
    id: "s1",
    startsAt: "2054-05-04T09:00:00Z",
    startsOffsetMinutes: 0,
    endsAt: "2054-05-04T17:00:00Z",
    endsOffsetMinutes: 0,
    description: "bar",
    rosterVersionId: "rota-week",
    plannedMinutes: 480,
  },
];
const swaps: MySwap[] = [
  {
    id: "sw-offered",
    requestedByPersonId: "col1",
    fromShiftId: "s2",
    toPersonId: "me",
    toShiftId: null,
    status: "requested",
    createdAt: "2026-05-01T10:00:00Z",
    otherPersonName: "Colleague",
    direction: "offered_to_me",
    paused: false,
    fromShift: shifts[0]!,
    toShift: null,
  },
];
const absences: MyAbsence[] = [
  {
    id: "a1",
    personId: "me",
    kind: "holiday",
    startsOn: "2026-06-01",
    endsOn: "2026-06-03",
    status: "requested",
    note: null,
    createdAt: "2026-05-01T10:00:00Z",
  },
];

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    getStaffRoster: vi.fn().mockResolvedValue(roster),
    listMyShifts: vi.fn().mockResolvedValue(shifts),
    listMySwaps: vi.fn().mockResolvedValue(swaps),
    listMyAbsences: vi.fn().mockResolvedValue(absences),
    requestSwap: vi.fn(),
    acceptSwap: vi.fn(),
    requestAbsence: vi.fn(),
    ...overrides,
  } as unknown as DashboardApi;
}

async function flush(el: MyScheduleScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)("my-schedule-screen a11y (%s theme)", (theme) => {
  it("has no violations rendering the loaded schedule and its forms", async () => {
    const { el, host } = await mountWidget<MyScheduleScreen>(
      "dashboard-my-schedule-screen",
      { api: stubApi(), myPersonId: "me" },
      theme,
    );
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it("has no violations with both submit actions quiet, then changed", async () => {
    const { el, host } = await mountWidget<MyScheduleScreen>(
      "dashboard-my-schedule-screen",
      { api: stubApi(), myPersonId: "me" },
      theme,
    );
    await flush(el);
    const action = (name: string) =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(`[data-test=${name}]`)!;
    const looks = () =>
      ["cover-submit", "abs-submit"].map((name) => [action(name).variant, action(name).disabled]);
    expect(looks()).toEqual([
      ["secondary", true],
      ["secondary", true],
    ]);
    await expectNoA11yViolations(host);
    await chooseOption(el.shadowRoot!.querySelector("[data-test=cover-shift]")!, "s1");
    await chooseOption(el.shadowRoot!.querySelector("[data-test=cover-colleague]")!, "col1");
    for (const [name, value] of [
      ["abs-from", "2026-06-01"],
      ["abs-to", "2026-06-03"],
    ]) {
      const field = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
        `[data-test=${name}]`,
      )!;
      await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), value);
    }
    await flush(el);
    expect(looks()).toEqual([
      ["primary", false],
      ["primary", false],
    ]);
    await expectNoA11yViolations(host);
  });

  it("has no violations with both forms' fields marked, and with a refusal below a form", async () => {
    const api = stubApi({
      requestSwap: vi.fn().mockRejectedValue({ code: "swap.not_permitted" }),
    });
    const { el, host } = await mountWidget<MyScheduleScreen>(
      "dashboard-my-schedule-screen",
      { api, myPersonId: "me" },
      theme,
    );
    await flush(el);
    const root = el.shadowRoot!;
    const press = (name: string) => root.querySelector<HTMLElement>(`[data-test=${name}]`)!.click();
    await chooseOption(root.querySelector("[data-test=cover-shift]")!, "s1");
    await chooseOption(root.querySelector("[data-test=abs-kind]")!, "leave");
    await el.updateComplete;
    press("cover-submit");
    press("abs-submit");
    await flush(el);
    expect(
      root.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[data-test=cover-colleague]")!
        .error,
    ).toBe(EMPTY_REQUIRED);
    expect(
      root.querySelector<HTMLElementTagNameMap["wt-input"]>("[data-test=abs-from]")!.error,
    ).toBe(EMPTY_REQUIRED);
    await expectNoA11yViolations(host);
    await chooseOption(root.querySelector("[data-test=cover-colleague]")!, "col1");
    await el.updateComplete;
    press("cover-submit");
    await vi.waitFor(() =>
      expect(
        root.querySelector<HTMLElementTagNameMap["wt-form-actions"]>(".cover wt-form-actions")!
          .error,
      ).toBe(codeMessage("swap.not_permitted")),
    );
    await expectNoA11yViolations(host);
  });

  it("has no violations with the retry panel after swaps fail to load", async () => {
    const { el, host } = await mountWidget<MyScheduleScreen>(
      "dashboard-my-schedule-screen",
      {
        api: stubApi({ listMySwaps: vi.fn().mockRejectedValue({ code: "server.internal" }) }),
        myPersonId: "me",
      },
      theme,
    );
    await flush(el);
    if (el.shadowRoot!.querySelector("[data-first-read-failed] [data-first-read-retry]") === null) {
      throw new Error("the retry for the failed swaps read did not render");
    }
    await expectNoA11yViolations(host);
  });
});
