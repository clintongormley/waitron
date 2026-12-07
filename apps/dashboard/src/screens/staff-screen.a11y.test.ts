import { withStaffPages } from "../testing/staff-page-fixture.js";
import { accessRoleChoices } from "../testing/access-role-fixture.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { setHelpMode } from "@waitron/ui";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import "./staff-screen.js";
import type { StaffScreen } from "./staff-screen.js";
import type { DashboardApi } from "../api/client.js";
import type { PersonSummary } from "../api/staff-api.js";

const people: PersonSummary[] = [
  {
    personId: "p1",
    displayName: "Ada",
    roleIds: ["manager"],
    status: "active",
    hasPassword: true,
    hasTotp: true,
    email: null,
  },
  {
    personId: "p2",
    displayName: "Bea",
    roleIds: ["staff"],
    status: "suspended",
    hasPassword: false,
    hasTotp: false,
    email: null,
  },
];

function stubApi(): DashboardApi {
  return withStaffPages({
    listAccessRoles: async () => accessRoleChoices,
    listStaff: vi.fn().mockResolvedValue(people),
    createPerson: vi.fn().mockResolvedValue({ id: "p3" }),
  } as unknown as DashboardApi);
}

async function flush(el: StaffScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

afterEach(cleanupWidgets);
afterEach(() => setHelpMode(false));

async function visibleHelp(root: ShadowRoot): Promise<number> {
  const badges = [
    ...root.querySelectorAll<HTMLElementTagNameMap["wt-help-tooltip"]>("wt-help-tooltip"),
  ];
  await Promise.all(badges.map((badge) => badge.updateComplete));
  return badges.filter((badge) => badge.checkVisibility()).length;
}

describe.each(["light", "dark"] as const)("staff-screen a11y (%s theme)", (theme) => {
  it("renders accessibly", async () => {
    const { el, host } = await mountWidget<StaffScreen>(
      "dashboard-staff-screen",
      { canAdminister: true, api: stubApi() },
      theme,
    );
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it("renders accessibly with help on", async () => {
    setHelpMode(true);
    const { el, host } = await mountWidget<StaffScreen>(
      "dashboard-staff-screen",
      { canAdminister: true, api: stubApi() },
      theme,
    );
    await flush(el);
    expect(await visibleHelp(el.shadowRoot!)).toBe(0);
    const table = el
      .shadowRoot!.querySelector("dashboard-staff-list")!
      .shadowRoot!.querySelector("wt-data-table")!;
    await userEvent.click(table.shadowRoot!.querySelector<HTMLButtonElement>(".filters-trigger")!);
    expect(await visibleHelp(table.shadowRoot!)).toBe(1);
    await expectNoA11yViolations(host, { enable: ["target-size"] });
  });
});
