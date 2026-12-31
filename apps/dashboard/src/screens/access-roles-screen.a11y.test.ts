import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { registerIcons } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import { DASHBOARD_ICONS } from "../icons.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { PERMISSION_TEXT } from "../i18n/permissions.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { AccessRolesScreen } from "./access-roles-screen.js";
import "./access-roles-screen.js";

registerIcons(DASHBOARD_ICONS);
const previous = currentLocale();
let viewport: { width: number; height: number };
beforeEach(() => {
  viewport = { width: window.innerWidth, height: window.innerHeight };
});
afterEach(async () => {
  cleanupWidgets();
  await page.viewport(viewport.width, viewport.height);
  setLocale(previous);
});
const permissions = Object.keys(PERMISSION_TEXT);
const roles = [
  { id: "staff", builtInKey: "staff", name: null, permissions: ["payment.take"], holderCount: 3 },
  { id: "admin", builtInKey: "admin", name: null, permissions, holderCount: 1 },
  {
    id: "accounts",
    builtInKey: null,
    name: "Accountant",
    permissions: ["report.view"],
    holderCount: 2,
  },
] as const;
describe.each(["light", "dark"] as const)("Access roles accessibility (%s)", (theme) => {
  it("keeps the list's phone rows accessible", async () => {
    await page.viewport(390, 844);
    setLocale("en-GB");
    const { el, host } = await mountWidget<AccessRolesScreen>(
      "dashboard-access-roles-screen",
      {
        api: { listAccessRoles: async () => structuredClone(roles) } as unknown as DashboardApi,
        viewerPermissions: permissions,
      },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await expect
      .poll(() => table.shadowRoot!.querySelectorAll('[part="phone-row"]').length)
      .toBe(3);
    await expectNoA11yViolations(host);
  });
  it("keeps the list, editor, locked Admin and both confirmations accessible", async () => {
    await page.viewport(1280, 844);
    setLocale("en-GB");
    const { el, host } = await mountWidget<AccessRolesScreen>(
      "dashboard-access-roles-screen",
      {
        api: { listAccessRoles: async () => structuredClone(roles) } as unknown as DashboardApi,
        viewerPermissions: permissions,
      },
      theme,
    );
    const q = (id: string) => el.shadowRoot!.querySelector<HTMLElement>(`[data-test=${id}]`)!;
    await expect.poll(() => el.shadowRoot!.querySelector("wt-data-table")?.rows.length).toBe(3);
    await expectNoA11yViolations(host);
    const open = async (id: string) => {
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      table.rowClick!(
        roles.find((r) => r.id === id)!,
        table.shadowRoot!.querySelector<HTMLElement>(`tr[data-row-key="${id}"] .row-activate`)!,
      );
      await el.updateComplete;
    };
    await open("accounts");
    await expectNoA11yViolations(host);
    q("copy").click();
    await el.updateComplete;
    await expectNoA11yViolations(host);
    const copy = el.shadowRoot!.querySelector("wt-dialog")!;
    const closed = new Promise<void>((resolve) =>
      copy.addEventListener("wt-close", () => resolve(), { once: true }),
    );
    await copy.requestClose("cancel");
    await closed;
    await el.updateComplete;
    q("delete").click();
    await el.updateComplete;
    const remove = el.shadowRoot!.querySelector("wt-delete-dialog")!;
    await remove.updateComplete;
    await expectNoA11yViolations(host);
    remove.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-cancel]")!.click();
    await el.updateComplete;
    expect(remove.open).toBe(false);
    q("back").click();
    await el.updateComplete;
    await open("admin");
    await expectNoA11yViolations(host);
  });
});
it.each(["en-GB", "es-ES"] as const)(
  "fits a complete permission list on a phone (%s)",
  async (locale) => {
    setLocale(locale);
    await page.viewport(390, 844);
    try {
      const { el, host } = await mountWidget<AccessRolesScreen>("dashboard-access-roles-screen", {
        api: { listAccessRoles: async () => structuredClone(roles) } as unknown as DashboardApi,
        viewerPermissions: permissions,
      });
      await expect.poll(() => el.shadowRoot!.querySelector("wt-data-table")?.rows.length).toBe(3);
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      table.rowClick!(
        roles[2],
        table.shadowRoot!.querySelector<HTMLElement>(
          `tr[data-row-key="${roles[2]!.id}"] .row-activate`,
        )!,
      );
      await el.updateComplete;
      await expectNoA11yViolations(host);
      const parts = [...el.shadowRoot!.querySelectorAll("wt-disclosure")];
      for (const part of parts) part.open = true;
      await Promise.all(
        parts.map(async (part) => {
          await part.updateComplete;
          await part.whenSettled();
        }),
      );
      await expectNoA11yViolations(host);
      const switches = [...el.shadowRoot!.querySelectorAll("wt-switch")];
      expect(switches.map((control) => control.getAttribute("name")).sort()).toEqual(
        permissions.filter((permission) => permission !== "staff_pay.manage").sort(),
      );
      expect(el.scrollWidth).toBeLessThanOrEqual(390);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
    } finally {
      await page.viewport(1280, 768);
    }
  },
);
