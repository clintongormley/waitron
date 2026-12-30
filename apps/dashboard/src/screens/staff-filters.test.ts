import { withStaffPages } from "../testing/staff-page-fixture.js";
import { afterEach, expect, it, vi } from "vitest";
import { accessRoleChoices } from "../testing/access-role-fixture.js";
import type { DashboardApi } from "../api/client.js";
import type { PersonSummary } from "../api/staff-api.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { StaffList } from "../widgets/staff-list.js";
import { StaffScreen } from "./staff-screen.js";
import { setLocale } from "../i18n/t.js";
import { chooseOption, chooseOptions } from "@waitron/ui/src/test-helpers.js";

type Combobox = HTMLElement & {
  value: string;
  values: string[];
  options: { value: string; label: string }[];
  updateComplete: Promise<unknown>;
};

afterEach(() => {
  cleanupWidgets();
  sessionStorage.removeItem("waitron.staff.table");
  setLocale("es-ES");
});

const people: PersonSummary[] = [
  {
    personId: "1",
    displayName: "Ada",
    firstNames: "Ada Augusta",
    lastNames: "Lovelace",
    telephone: "+44 111",
    roleIds: ["admin"],
    status: "active",
    email: "ada@example.com",
    hasPassword: true,
    hasTotp: false,
  },
  {
    personId: "2",
    displayName: "Grace",
    firstNames: "Grace",
    lastNames: "Hopper",
    telephone: "+1 222",
    roleIds: ["manager"],
    status: "pending",
    email: "grace@example.com",
    hasPassword: false,
    hasTotp: false,
  },
];

async function screen(): Promise<StaffScreen> {
  const api = withStaffPages({
    listAccessRoles: vi.fn().mockResolvedValue(accessRoleChoices),
    listStaff: vi.fn().mockResolvedValue([people[0]!, people[1]!]),
  } as unknown as DashboardApi);
  const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
    canAdminister: true,
    api,
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  return el;
}

function filters(el: StaffScreen): ShadowRoot {
  return el
    .shadowRoot!.querySelector("dashboard-staff-list")!
    .shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
}

function shown(el: StaffScreen): PersonSummary[] {
  return el.shadowRoot!.querySelector<StaffList>("dashboard-staff-list")!.people;
}

it("sends the search text as the administrator types", async () => {
  const el = await screen();
  expect(shown(el).map((person) => person.displayName)).toEqual(["Ada", "Grace"]);
  const search = el.shadowRoot!.querySelector<HTMLElement & { value: string }>(
    "[data-test=search]",
  )!;
  search.value = "222";
  search.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "222" }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
  await vi.waitFor(() =>
    expect(el.api.listStaffPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: "222", page: 0 }),
    ),
  );
});

it("sends combined role and status filters", async () => {
  const el = await screen();
  const status = filters(el).querySelector<HTMLElement>('[data-filter="status"]')!;
  await chooseOption(status, "current");
  const role = filters(el).querySelector<HTMLElement>('[data-filter="role"]')!;
  await chooseOptions(role, ["staff"]);
  await el.updateComplete;
  await vi.waitFor(() =>
    expect(el.api.listStaffPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ roleIds: ["staff"], status: "current", page: 0 }),
    ),
  );
});

it("lists the role filter's roles alphabetically in the current language", async () => {
  setLocale("en-GB");
  const el = await screen();
  const role = filters(el).querySelector<Combobox>('[data-filter="role"]')!;
  expect(role.options.map((option) => option.value)).toEqual([
    "",
    "admin",
    "manager",
    "staff",
    "supervisor",
  ]);
});

it("marks the chosen role's option selected when the options re-render in a different order", async () => {
  setLocale("en-GB");
  const el = await screen();
  const role = filters(el).querySelector<Combobox>('[data-filter="role"]')!;
  await chooseOptions(role, ["manager"]);
  await el.updateComplete;
  setLocale("es-ES");
  el.requestUpdate();
  await el.updateComplete;
  await vi.waitFor(() =>
    expect(el.api.listStaffPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ roleIds: ["manager"], locale: "es-ES" }),
    ),
  );
  expect(role.values).toEqual(["manager"]);
  await role.updateComplete;
  expect(role.shadowRoot!.querySelector(".trigger .value")!.textContent!.trim()).toBe("Encargado");
});

it("explains what current users are in a help tooltip beside the status filter", async () => {
  setLocale("en-GB");
  const el = await screen();
  const status = filters(el).querySelector<HTMLElement>('[data-filter="status"]')!;
  const help = filters(el).querySelector<HTMLElement>('[data-section="status"] wt-help-tooltip')!;
  expect(help.tagName).toBe("WT-HELP-TOOLTIP");
  expect(help.getAttribute("aria-label")).toBe("About current users");
  expect(help.textContent?.trim()).toBe(
    "Current users are everyone who has not been disabled: active users, and pending users (invited, but yet to finish setting up their account).",
  );
  // The tooltip sits outside the label, so the dropdown's label text is just "Status".
  expect(help.closest("label")).toBeNull();
  const trigger = status.shadowRoot!.querySelector("[aria-labelledby]")!;
  const [labelId] = trigger.getAttribute("aria-labelledby")!.split(" ");
  const label = status.shadowRoot!.getElementById(labelId!);
  expect(label?.textContent?.trim()).toBe("Status");
});

it("sends all selected access roles", async () => {
  const api = withStaffPages({
    listAccessRoles: vi.fn().mockResolvedValue(accessRoleChoices),
    listStaff: vi
      .fn()
      .mockResolvedValue([{ ...people[0]!, roleIds: ["admin", "manager"] }, people[1]]),
  } as unknown as DashboardApi);
  const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", { api });
  await vi.waitFor(() => expect(shown(el)).toHaveLength(2));
  const roles = filters(el).querySelector('[data-filter="role"]')!;
  roles.dispatchEvent(new CustomEvent("wt-change", { detail: { values: ["admin", "manager"] } }));
  await el.updateComplete;
  await vi.waitFor(() =>
    expect(el.api.listStaffPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ roleIds: ["admin", "manager"] }),
    ),
  );
  roles.dispatchEvent(new CustomEvent("wt-change", { detail: { values: ["admin"] } }));
  await el.updateComplete;
  await vi.waitFor(() =>
    expect(el.api.listStaffPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ roleIds: ["admin"] }),
    ),
  );
});
