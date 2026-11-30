import {
  DEFAULT_CUSTOMER_MENU_PRINT,
  type CustomerMenuPreview,
  type CustomerMenuSettings,
} from "@waitron/shared";
import { LeaveController, NavigationGuard } from "@waitron/ui";
import { LitElement, html } from "lit";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import type { DashboardApi } from "../api/client.js";
import { t } from "../i18n/t.js";
import { useLocale } from "../testing/locale-setup.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import "./set-menus-screen.js";

useLocale("en");
afterEach(cleanupWidgets);

class SetMenuLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  api!: DashboardApi;

  override render() {
    return html`<dashboard-set-menus-screen .api=${this.api}></dashboard-set-menus-screen>
      ${this.leave.render({
        heading: t("unsaved.heading"),
        message: t("unsaved.message"),
        keepLabel: t("unsaved.keep"),
        discardLabel: t("unsaved.discard"),
      })}`;
  }
}
customElements.define("set-menu-leave-app", SetMenuLeaveApp);

it("opens Print from its address, guards a dirty exit and saves the set's choices", async () => {
  const { innerWidth, innerHeight } = window;
  await page.viewport(1280, 900);
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  const settings: CustomerMenuSettings = {
    styleId: null,
    online: { enabled: false, address: null, photos: "none" },
    print: { ...DEFAULT_CUSTOMER_MENU_PRINT, layout: "card" },
  };
  const save = vi.fn(async (_id: string, value: CustomerMenuSettings) => value);
  const preview = vi.fn(async (): Promise<CustomerMenuPreview> => ({
    state: "published",
    menu: {
      name: "Daily menu",
      language: "en",
      languages: ["en"],
      members: [{ kind: "set_menu", name: "Daily menu", price: "14.00", lines: [] }],
    },
  }));
  history.replaceState(null, "", "/set-menus/menu/daily/view/customer");
  const { el: app } = await mountWidget<SetMenuLeaveApp>("set-menu-leave-app", {
    api: {
      listMenus: async () => [
        { id: "daily", name: "Daily menu", active: true, kind: "set_menu", heldBy: [] },
      ],
      getContentLanguages: async () => ({ defaultLanguage: "en", languages: ["en"] }),
      getCustomerSettings: async () => settings,
      saveCustomerSettings: save,
      getCustomerPreview: preview,
      getCustomerStyles: async () => [
        { id: "default", isDefault: true, name: "Default", appearance: {}, affectedMenus: [] },
      ],
    } as unknown as DashboardApi,
  });
  const guard = new NavigationGuard(window, {
    isDirty: () => app.leave.coordinator.isDirty(),
    request: (proceed, signal) =>
      app.leave.coordinator.request({ scopes: "all", reason: "navigation", proceed, signal }),
  });
  onTestFinished(() => guard.dispose());
  const customer = page.getByRole("tab", { name: "Customer menu" });
  await expect.element(customer).toHaveAttribute("aria-selected", "true");
  await expect.element(page.getByRole("button", { name: "Print or save as PDF" })).toBeEnabled();
  expect(preview).toHaveBeenCalledWith("daily", "", "print", undefined);
  expect(page.getByRole("radio", { name: "Online", exact: true }).query()).toBeNull();
  expect(page.getByText("Photos", { exact: true }).query()).toBeNull();
  expect(page.getByRole("button", { name: "Price list", exact: true }).query()).toBeNull();
  const layout = page.getByRole("button", { name: "One column", exact: true });
  await layout.click();
  const terms = page.getByRole("tab", { name: "Set menu", exact: true });
  await terms.click();
  await expect.element(page.getByRole("dialog", { name: t("unsaved.heading") })).toBeVisible();
  await page.getByRole("button", { name: t("unsaved.keep"), exact: true }).click();
  await expect.element(customer).toHaveAttribute("aria-selected", "true");
  expect(location.pathname).toBe("/set-menus/menu/daily/view/customer");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(save).toHaveBeenCalledExactlyOnceWith("daily", {
    ...settings,
    print: { ...settings.print, layout: "one-column" },
  });
  await terms.click();
  await expect.poll(() => location.pathname).toBe("/set-menus/menu/daily");
  await expect.element(terms).toHaveAttribute("aria-selected", "true");
});
