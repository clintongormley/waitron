import { afterEach, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { stubShellApi } from "./testing/venue-logo-fixture.js";
import { setLocale } from "./i18n/t.js";
import "./dashboard-app.js";
import type { DashboardApp } from "./dashboard-app.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("es-ES");
});

it.each([true, false])(
  "checks Manage staff permissions for the System link and direct address (granted %s)",
  async (admin) => {
    const api = stubShellApi(true, "en-GB");
    api.listActivity = async () => ({ page: 0, total: 0, people: [], rows: [] });
    const me = await api.getMe();
    api.getMe.mockResolvedValue({
      ...me,
      permissions: [...me.permissions, ...(admin ? ["person.admin"] : [])],
    });
    history.replaceState(null, "", "/activity-log");
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api });
    const root = el.shadowRoot!;
    await vi.waitFor(() => expect(root.querySelector('[data-test="nav-modules"]')).not.toBeNull());
    const links = [...root.querySelectorAll("[data-test^=nav-]")].map((node) =>
      node.getAttribute("data-test"),
    );
    if (admin) {
      expect(links[links.indexOf("nav-modules") + 1]).toBe("nav-activity-log");
      expect(root.querySelector('[data-test="nav-activity-log"]')?.textContent).toContain(
        "Activity log",
      );
      expect(root.querySelector("dashboard-activity-log-screen")).not.toBeNull();
    } else {
      expect(links).not.toContain("nav-activity-log");
      expect(root.querySelector("dashboard-activity-log-screen")).toBeNull();
      expect(location.pathname).not.toBe("/activity-log");
    }
  },
);
