import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { SUPPORTED_LOCALES } from "@waitron/shared";
import { chooseOptions } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { DashboardApi } from "../api/client.js";
import { type AccessRole, type PersonSummary } from "../api/staff-api.js";
import { PersonEdit } from "./person-edit.js";
import { useLocale } from "../testing/locale-setup.js";
import { setLocale, t } from "../i18n/t.js";
import { customPersonalRole } from "../testing/access-role-fixture.js";
useLocale("en-GB");

const roles: AccessRole[] = [
  {
    id: "manager",
    builtInKey: "manager",
    name: null,
    permissions: ["person.admin"],
    holderCount: 1,
  },
  { id: "waiter", builtInKey: "staff", name: null, permissions: [], holderCount: 1 },
  { id: "admin", builtInKey: "admin", name: null, permissions: [], holderCount: 1 },
  { id: "cash", builtInKey: null, name: "Cash", permissions: ["take-cash"], holderCount: 1 },
];
const person: PersonSummary = {
  personId: "p1",
  displayName: "Ada",
  firstNames: "Ada",
  lastNames: "Lovelace",
  email: "ada@example.com",
  telephone: null,
  roleIds: ["manager"],
  status: "active",
  locale: null,
  hasPassword: true,
  hasTotp: false,
};
afterEach(cleanupWidgets);
async function mount(held = ["manager"], viewerAdmin = true, stale = false, accessRoles = roles) {
  const calls: unknown[] = [];
  const api = Object.assign(new DashboardApi(""), {
    listAccessRoles: async () => accessRoles,
    listStaff: async () => [{ ...person, roleIds: ["waiter"] }],
  });
  vi.spyOn(api.background, "getLocales").mockResolvedValue({
    locales: [...SUPPORTED_LOCALES],
    venueDefault: "en-GB",
    loginDefault: "en-GB",
    venueName: "Venue",
  });
  const { el } = await mountWidget<PersonEdit>("dashboard-person-edit", {
    person: { ...person, roleIds: held },
    api,
    open: true,
    canAdminister: true,
    viewerAdmin,
    viewerPermissions: ["person.admin"],
  });
  const field = () =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>('[name="accessRoles"]')!;
  await expect.poll(() => field()?.disabled).toBe(false);
  el.addEventListener("save-person", (event) => {
    calls.push((event as CustomEvent).detail);
    if (stale) el.error = "person.roles_changed";
  });
  return { el, field, calls };
}
it("saves the picked access roles with the membership baseline together with details", async () => {
  const { el, field, calls } = await mount();
  const firstNames = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    "[data-test=edit-first-names]",
  )!;
  firstNames.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Alex" } }));
  await chooseOptions(field(), ["manager", "waiter"]);
  await el.updateComplete;
  expect(field().values).toEqual(["manager", "waiter"]);
  expect(el.shadowRoot!.querySelectorAll("[data-access-role]")).toHaveLength(0);
  const language = el.shadowRoot!.querySelector<HTMLElement>('wt-combobox[name="locale"]')!;
  const firstNameGap =
    el
      .shadowRoot!.querySelector<HTMLElement>("[data-test=edit-last-names]")!
      .getBoundingClientRect().top - firstNames.getBoundingClientRect().bottom;
  expect(firstNameGap).toBeGreaterThan(0);
  expect(field().getBoundingClientRect().top - language.getBoundingClientRect().bottom).toBeCloseTo(
    firstNameGap,
  );
  expect(el.shadowRoot!.querySelectorAll("wt-form-actions")).toHaveLength(1);
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="save"]')!.click();
  expect(calls).toMatchObject([
    {
      firstNames: "Alex",
      accessRoles: { roleIds: ["manager", "waiter"], expectedRoleIds: ["manager"] },
    },
  ]);
  expect(firstNames.value).toBe("Alex");
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=save]")!.disabled,
  ).toBe(false);
});
it("keeps locked and unknown roles picked when a changeable role is removed", async () => {
  const { el, field, calls } = await mount(["admin", "cash", "manager", "legacy"], false);
  expect(field().values).toEqual(["admin", "cash", "legacy", "manager"]);
  expect(field().options.filter((role) => role.disabled)).toMatchObject([
    { value: "admin", label: "Admin" },
    { value: "cash", label: "Cash" },
    { value: "legacy", label: "legacy" },
  ]);
  await userEvent.click(field().shadowRoot!.querySelector(".trigger")!);
  const checkColour = (name: string) => {
    const row = Array.from(field().shadowRoot!.querySelectorAll('[role="option"]')).find(
      (option) => option.textContent?.trim() === name,
    )!;
    return getComputedStyle(row.querySelector(".check")!).backgroundColor;
  };
  expect(checkColour("Admin")).not.toBe(checkColour("Manager"));
  await page.getByRole("option", { name: "Manager", exact: true, selected: true }).click();
  await userEvent.keyboard("{Escape}");
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="save"]')!.click();
  await expect
    .poll(() => calls)
    .toEqual([
      {
        accessRoles: {
          roleIds: ["admin", "cash", "legacy"],
          expectedRoleIds: ["admin", "cash", "legacy", "manager"],
        },
      },
    ]);
});
it.each([
  ["ca-ES", "Personal", "Personal (integrat)"],
  ["eu-ES", "Langilea", "Langilea (integratua)"],
] as const)(
  "labels the built-in role separately in %s and saves its ID",
  async (locale, name, label) => {
    setLocale(locale);
    const { el, field, calls } = await mount(["custom-personal"], true, false, [
      ...roles,
      { ...customPersonalRole, name },
    ]);
    expect(field().options).toContainEqual({ value: "waiter", label });
    await userEvent.click(field().shadowRoot!.querySelector(".trigger")!);
    await page.getByRole("option", { name: label, exact: true }).click();
    await userEvent.keyboard("{Escape}");
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>('[data-test="save"]')!.click();
    await expect
      .poll(() => calls)
      .toEqual([
        {
          accessRoles: {
            roleIds: ["custom-personal", "waiter"],
            expectedRoleIds: ["custom-personal"],
          },
        },
      ]);
  },
);
it("uses the Dashboard language in Access roles search", async () => {
  setLocale("es-ES");
  const { field } = await mount();
  await userEvent.click(field().shadowRoot!.querySelector(".trigger")!);
  const search = field().shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  expect(search.placeholder).toBe(t("categories.combobox_search"));
  await userEvent.type(search, "zzz");
  expect(field().shadowRoot!.querySelector(".empty")?.textContent?.trim()).toBe(
    t("categories.combobox_no_results"),
  );
});
it("aligns the access role field with its save button in a wide dialog", async () => {
  const viewport: [number, number] = [innerWidth, innerHeight];
  await page.viewport(1280, 800);
  try {
    const { el, field } = await mount();
    const button = el.shadowRoot!.querySelector('[data-test="save"]')!;
    expect(field().getBoundingClientRect().right).toBeCloseTo(button.getBoundingClientRect().right);
  } finally {
    await page.viewport(...viewport);
  }
});
it("clears a corrected refusal but keeps Reload for a missing role", async () => {
  const { el, field } = await mount();
  const line = () => el.shadowRoot!.querySelector("wt-form-actions")!.error;
  el.error = "person.last_admin";
  await el.updateComplete;
  expect(line()).toBeTruthy();
  await chooseOptions(field(), ["waiter"]);
  await el.updateComplete;
  expect(line()).toBeFalsy();
  el.error = "role.not_found";
  await el.updateComplete;
  await chooseOptions(field(), ["manager"]);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-test=reload-access-roles]")).not.toBeNull();
});

it("keeps a stale draft until explicit reload reads the new membership", async () => {
  const { el, field, calls } = await mount(["manager"], true, true);
  await chooseOptions(field(), ["manager", "waiter"]);
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="save"]')!.click();
  await expect.poll(() => calls.length).toBe(1);
  await expect
    .poll(() => el.shadowRoot!.querySelector('[data-test="reload-access-roles"]'))
    .not.toBeNull();
  expect(field().values).toEqual(["manager", "waiter"]);
  vi.spyOn(el.api!, "listStaff").mockRejectedValueOnce({ code: "server.internal" });
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="reload-access-roles"]')!.click();
  const retry = () =>
    el.shadowRoot!.querySelector<HTMLElement>('[data-test="access-roles"] [data-first-read-retry]');
  await expect.poll(retry).not.toBeNull();
  expect(field().disabled).toBe(true);
  retry()!.click();
  await expect.poll(() => field().disabled).toBe(false);
  await expect
    .poll(
      () =>
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="save"]')!
          .disabled,
    )
    .toBe(true);
  expect(field().values).toEqual(["waiter"]);
});
it("keeps another person's email readable but read-only for a Manager", async () => {
  const { el } = await mount(["manager"], false);
  const field = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>('[name="email"]')!;
  await field.updateComplete;
  expect(field.shadowRoot!.querySelector("input")!.readOnly).toBe(true);
  expect(field.shadowRoot!.querySelector("input")!.disabled).toBe(false);
  el.currentPersonId = "p1";
  await el.updateComplete;
  await field.updateComplete;
  expect(field.shadowRoot!.querySelector("input")!.readOnly).toBe(false);
});

it("a name-only save does not write access-role memberships", async () => {
  const { el, calls } = await mount();
  const saved = vi.fn();
  el.addEventListener("save-person", saved);
  el.shadowRoot!.querySelector('[name="given-name"]')!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "Augusta" } }),
  );
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="save"]')!.click();
  expect(saved).toHaveBeenCalledOnce();
  expect((saved.mock.calls[0]![0] as CustomEvent).detail).toEqual({
    displayName: "Ada",
    firstNames: "Augusta",
    lastNames: "Lovelace",
    email: "ada@example.com",
    telephone: null,
    locale: null,
  });
  expect(calls).toHaveLength(1);
});

it("reports saved memberships and reopens with those roles selected", async () => {
  const { el, field } = await mount();
  const saved = vi.fn();
  el.addEventListener("save-person", saved);
  await chooseOptions(field(), ["waiter"]);
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="save"]')!.click();
  expect(saved).toHaveBeenCalledOnce();
  const submitted = (saved.mock.calls[0]![0] as CustomEvent).detail;
  expect(submitted).toEqual({ accessRoles: { roleIds: ["waiter"], expectedRoleIds: ["manager"] } });
  expect(el.closeSaved(submitted)).toBe(true);
  await el.updateComplete;
  el.open = true;
  await el.updateComplete;
  await expect.poll(() => field().values).toEqual(["waiter"]);
});
