import { LitElement, html } from "lit";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LeaveController, NavigationGuard } from "@waitron/ui";
import { useLocale } from "../testing/locale-setup.js";
import type { DashboardApi } from "../api/client.js";
import { wineDetails } from "./set-menu-dishes.test-fixture.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";

useLocale("en-GB");
afterEach(cleanupWidgets);

class SetMenuVariantsLeaveHost extends LitElement {
  readonly leave = new LeaveController(this);
  readonly api = {
    readSetMenu: vi.fn().mockResolvedValue(wineDetails),
    listCategories: vi.fn().mockResolvedValue([]),
    listLibraryProducts: vi
      .fn()
      .mockResolvedValue([
        { id: "coffee", name: "Coffee", active: true, categoryId: null, variants: [] },
      ]),
    listMenus: vi.fn().mockResolvedValue([]),
    saveSetMenuVariantChoices: vi.fn(),
    updateMenuItem: vi.fn(),
  };

  override render() {
    return html`<dashboard-set-menu-editor
        .api=${this.api as unknown as DashboardApi}
        menuId="daily"
      ></dashboard-set-menu-editor>
      ${this.leave.render({
        heading: "Unsaved changes",
        message: "Leave without saving?",
        keepLabel: "Keep editing",
        discardLabel: "Discard",
      })}`;
  }
}
customElements.define("set-menu-variants-leave-test", SetMenuVariantsLeaveHost);

it("keeps variant choices on request and discards them without saving", async () => {
  const { el } = await mountWidget<SetMenuVariantsLeaveHost>("set-menu-variants-leave-test", {});
  const open = () => page.getByRole("button", { name: "Edit variants for Wine" }).click();
  const dialog = page.getByRole("dialog", { name: "Variants for Wine" });
  const confirmation = page.getByRole("dialog", { name: "Unsaved changes" });
  const bottle = page.getByRole("switch", { name: "Include Bottle" });
  await open();
  await expect.element(bottle).toBeChecked();
  (bottle.element() as HTMLInputElement).focus();
  await userEvent.keyboard(" ");
  await expect.element(bottle).not.toBeChecked();
  expect(el.leave.coordinator.isDirty()).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect.element(confirmation).toBeVisible();
  await page.getByRole("button", { name: "Keep editing" }).click();
  await expect.element(bottle).not.toBeChecked();
  await userEvent.keyboard("{Escape}");
  await page.getByRole("button", { name: "Discard" }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(el.api.saveSetMenuVariantChoices).not.toHaveBeenCalled();
  await open();
  await expect.element(bottle).toBeChecked();
});

it("keeps staged surcharges on request and restores them on Discard", async () => {
  const { el } = await mountWidget<SetMenuVariantsLeaveHost>("set-menu-variants-leave-test", {});
  const field = page.getByRole("textbox", { name: "Surcharge for Wine" });
  await field.fill("7.00");
  expect(el.leave.coordinator.isDirty()).toBe(true);
  const leave = () =>
    el.leave.coordinator.request({ scopes: "all", reason: "navigation", proceed: () => {} });
  const staying = leave();
  await page.getByRole("button", { name: "Keep editing" }).click();
  expect(await staying).toBe("kept");
  await expect.element(field).toHaveValue("7.00");
  const leaving = leave();
  await page.getByRole("button", { name: "Discard" }).click();
  expect(await leaving).toBe("proceeded");
  await expect.element(field).toHaveValue("2.00");
  expect(el.api.updateMenuItem).not.toHaveBeenCalled();
});

it("asks before a dish row opens its product with an unsaved surcharge on a phone", async () => {
  const { innerWidth, innerHeight } = window;
  await page.viewport(390, 844);
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  const { el } = await mountWidget<SetMenuVariantsLeaveHost>("set-menu-variants-leave-test", {});
  const previous = { state: history.state, href: location.href };
  const guard = new NavigationGuard(window, {
    isDirty: () => el.leave.coordinator.isDirty(),
    request: (proceed, signal) =>
      el.leave.coordinator.request({ scopes: "all", reason: "navigation", proceed, signal }),
  });
  onTestFinished(() => {
    guard.dispose();
    history.replaceState(previous.state, "", previous.href);
  });

  const field = page.getByRole("textbox", { name: "Surcharge for Wine" });
  const dish = page.getByRole("link", { name: "Wine", exact: true });
  const openDish = () => dish.click({ position: { x: 12, y: 12 }, timeout: 2000 });
  await field.click();
  expect((field.element().getRootNode() as ShadowRoot).activeElement).toBe(field.element());
  await field.fill("7.00");
  await openDish();
  const confirmation = page.getByRole("dialog", { name: "Unsaved changes" });
  await expect.element(confirmation, { timeout: 2000 }).toBeVisible();
  expect(location.href).toBe(previous.href);
  await page.getByRole("button", { name: "Keep editing" }).click();
  await expect.element(field).toHaveValue("7.00");

  await openDish();
  await page.getByRole("button", { name: "Discard" }).click();
  await expect.poll(() => location.pathname).toBe("/products/product/wine");
  expect(el.api.updateMenuItem).not.toHaveBeenCalled();
});

it("asks before discarding a product selection to switch to copying dishes", async () => {
  await mountWidget<SetMenuVariantsLeaveHost>("set-menu-variants-leave-test", {});
  await page.getByRole("button", { name: "Add products", exact: true }).click();
  const add = page.getByRole("dialog", { name: "Add products" });
  const coffee = page.getByRole("checkbox", { name: "Coffee" });
  const copy = page.getByRole("button", { name: "Copy dishes from another set menu…" });
  const copyDialog = page.getByRole("dialog", { name: "Copy dishes from another set menu" });
  const confirmation = page.getByRole("dialog", { name: "Unsaved changes" });
  await coffee.click();
  await copy.click();
  await expect.element(confirmation).toBeVisible();
  await page.getByRole("button", { name: "Keep editing" }).click();
  await expect.element(coffee).toBeChecked();
  await expect.element(copyDialog).not.toBeInTheDocument();

  await copy.click();
  await page.getByRole("button", { name: "Discard" }).click();
  await expect.element(copyDialog).toBeVisible();
  await expect.element(add).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await expect.element(copyDialog).not.toBeInTheDocument();
  const addButton = page.getByRole("button", { name: "Add products", exact: true }).element();
  expect((addButton.getRootNode() as ShadowRoot).activeElement).toBe(addButton);
});
