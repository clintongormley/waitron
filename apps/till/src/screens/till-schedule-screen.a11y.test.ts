import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import "./till-schedule-screen.js";
import { hoursText } from "@waitron/workforce/hours-strings";
import { currentLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { TillScheduleScreen } from "./till-schedule-screen.js";
import type { TillApi } from "../api/client.js";
import type { MyAbsence, MyShift, MySwap } from "../api/attendance-api.js";
import type { StaffMember } from "../api/device-session-api.js";

// One row of each list (a shift, an acceptable swap offered to me, an absence), so each list's rows
// are under axe.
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
const staff: StaffMember[] = [
  { personId: "me", displayName: "Yo" },
  { personId: "col1", displayName: "Colega" },
];

function stubApi(): TillApi {
  return {
    listMyShifts: vi.fn().mockResolvedValue(shifts),
    listMySwaps: vi.fn().mockResolvedValue(swaps),
    listMyAbsences: vi.fn().mockResolvedValue(absences),
    requestSwap: vi.fn(),
    acceptSwap: vi.fn(),
    requestAbsence: vi.fn(),
  } as unknown as TillApi;
}

async function flush(el: TillScheduleScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)("till-schedule-screen a11y (%s theme)", (theme) => {
  it("has no violations rendering the loaded schedule and its forms", async () => {
    const { el, host } = await mountWidget<TillScheduleScreen>(
      "till-schedule-screen",
      { api: stubApi(), staff, operatorPersonId: "me" },
      theme,
    );
    await flush(el);
    for (const title of ["schedule.cover_title", "schedule.absence_title"] as const)
      await expect
        .element(
          page
            .elementLocator(host)
            .getByRole("region", { name: hoursText(currentLocale(), title) }),
        )
        .toBeInTheDocument();
    await expectNoA11yViolations(host);
  });

  it("has no violations with each request untouched (quiet), then changed (primary)", async () => {
    const { el, host } = await mountWidget<TillScheduleScreen>(
      "till-schedule-screen",
      { api: stubApi(), staff, operatorPersonId: "me" },
      theme,
    );
    await flush(el);
    const root = el.shadowRoot!;
    const actions = () =>
      [".cover-submit", ".abs-submit"].map((selector) =>
        root.querySelector<HTMLElementTagNameMap["wt-button"]>(selector)!,
      );
    for (const button of actions()) {
      await button.updateComplete;
      expect(button.variant).toBe("secondary");
      expect(button.disabled).toBe(true);
    }
    await expectNoA11yViolations(host);
    await chooseOption(root.querySelector("wt-combobox[name=cover-shift]")!, "s1");
    await chooseOption(root.querySelector("wt-combobox[name=cover-colleague]")!, "col1");
    for (const [name, value] of [
      ["abs-from", "2026-06-01"],
      ["abs-to", "2026-06-03"],
    ]) {
      const field = root.querySelector<HTMLElementTagNameMap["wt-input"]>(
        `wt-input[name=${name}]`,
      )!;
      await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), value);
    }
    await el.updateComplete;
    for (const button of actions()) {
      await button.updateComplete;
      expect(button.variant).toBe("primary");
      expect(button.disabled).toBe(false);
    }
    await expectNoA11yViolations(host);
  });

  it("has no violations with both forms' fields marked, and with a refusal below a form", async () => {
    const api = stubApi();
    vi.mocked(api.requestSwap).mockRejectedValue({ code: "swap.not_permitted" });
    const { el, host } = await mountWidget<TillScheduleScreen>(
      "till-schedule-screen",
      { api, staff, operatorPersonId: "me" },
      theme,
    );
    await flush(el);
    const root = el.shadowRoot!;
    const press = (selector: string) => root.querySelector<HTMLElement>(selector)!.click();
    await chooseOption(root.querySelector("wt-combobox[name=cover-shift]")!, "s1");
    await chooseOption(root.querySelector("wt-combobox[name=abs-kind]")!, "leave");
    await el.updateComplete;
    press(".cover-submit");
    press(".abs-submit");
    await flush(el);
    expect(
      root.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=cover-colleague]")!
        .error,
    ).toBe(EMPTY_REQUIRED);
    expect(
      root.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=abs-from]")!.error,
    ).toBe(EMPTY_REQUIRED);
    await expectNoA11yViolations(host);
    await chooseOption(root.querySelector("wt-combobox[name=cover-colleague]")!, "col1");
    await el.updateComplete;
    press(".cover-submit");
    await vi.waitFor(() =>
      expect(
        root.querySelector<HTMLElementTagNameMap["wt-form-actions"]>(".cover wt-form-actions")!
          .error,
      ).toBe(codeMessage("swap.not_permitted")),
    );
    await expectNoA11yViolations(host);
  });

  it("has no violations rendering the shifts load-failed alert", async () => {
    const api = stubApi();
    vi.mocked(api.listMyShifts).mockRejectedValue(new Error("offline"));
    const { el, host } = await mountWidget<TillScheduleScreen>(
      "till-schedule-screen",
      { api, staff, operatorPersonId: "me" },
      theme,
    );
    await flush(el);
    expect(el.shadowRoot?.querySelector(`[role="alert"]`)?.textContent).toContain(
      t("schedule.shifts_failed"),
    );
    await expectNoA11yViolations(host);
  });
});
