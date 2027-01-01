import { LitElement, html } from "lit";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { LeaveController, registerIcons } from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import type { DashboardApi } from "../api/client.js";
import { DASHBOARD_ICONS } from "../icons.js";
import { setLocale, t } from "../i18n/t.js";
import {
  cleanupWidgets,
  mountWidget,
  closeReportsDelivered,
  dialogClosed,
} from "./test-helpers.js";
import type { ProductBrowser } from "./product-browser.js";
import "./product-browser.js";
registerIcons(DASHBOARD_ICONS);
class ProductsLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  api!: DashboardApi;
  override render() {
    return html`<dashboard-product-browser
        .api=${this.api}
        .categories=${[
          { id: "d", name: "Drinks", parentId: null, color: null },
          { id: "f", name: "Food", parentId: null, color: null },
        ]}
      ></dashboard-product-browser
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("products-leave-test-app", ProductsLeaveApp);
beforeEach(() => localStorage.setItem("waitron.products.view", "tree"));
afterEach(() => {
  cleanupWidgets();
  localStorage.removeItem("waitron.products.view");
  setLocale("en-GB");
});
const operationDialog = (browser: ProductBrowser) =>
  browser.shadowRoot!.querySelector("wt-delete-dialog") ??
  browser.shadowRoot!.querySelector("wt-modal");
const counts = { id: "d", folders: 1, products: 3, activeProducts: 2, routes: 1, ownRoutes: 1 };
function selectionAction(browser: ProductBrowser, action: string) {
  return browser
    .shadowRoot!.querySelector("wt-selecting-header")!
    .shadowRoot!.querySelector<HTMLElement>(`[data-test="${action}"]`)!;
}
async function fixture(
  operation: "move" | "delete",
  overrides: Partial<DashboardApi> = {},
  dropTo?: string,
) {
  setLocale("en-GB");
  const api = {
    previewProductItemsRouting: vi
      .fn()
      .mockResolvedValue({ moves: [], stations: [], zoneCount: 0 }),
    moveProductItems: vi.fn().mockResolvedValue(undefined),
    deleteProductItems: vi.fn().mockResolvedValue(undefined),
    summariseFolders: vi.fn().mockResolvedValue([counts]),
    ...overrides,
  } as unknown as DashboardApi;
  const { el: app } = await mountWidget<ProductsLeaveApp>("products-leave-test-app", { api });
  const browser = app.shadowRoot!.querySelector<ProductBrowser>("dashboard-product-browser")!;
  await browser.updateComplete;
  browser
    .shadowRoot!.querySelector("wt-icon-button[data-test=select]")!
    .shadowRoot!.querySelector("button")!
    .click();
  await browser.updateComplete;
  const list = browser.shadowRoot!.querySelector("dashboard-product-list")!;
  await list.updateComplete;
  const table = list.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  table
    .shadowRoot!.querySelector<HTMLInputElement>(
      'tr[data-row-key="folder:d"] input[type=checkbox]',
    )!
    .click();
  await browser.updateComplete;
  if (dropTo)
    list.dispatchEvent(
      new CustomEvent("drop-items", {
        detail: { keys: ["folder:d"], folderId: dropTo },
        bubbles: true,
        composed: true,
      }),
    );
  else selectionAction(browser, operation).click();
  await expect.poll(() => operationDialog(browser)?.open).toBe(true);
  await browser.updateComplete;
  const modal = operationDialog(browser)!;
  await modal.updateComplete;
  return { app, api, browser, modal, operation };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
const confirm = (f: Fixture) =>
  (f.operation === "delete" ? f.modal.shadowRoot! : f.modal).querySelector<HTMLElement>(
    "[data-test=delete-confirm], [data-test=confirm]",
  )!;
const cancelButton = (f: Fixture) =>
  (f.operation === "delete" ? f.modal.shadowRoot! : f.modal).querySelector<HTMLElement>(
    f.operation === "delete" ? "[data-test=delete-cancel]" : "wt-button[slot=cancel]",
  )!;
const alert = (f: Fixture) =>
  f.modal.shadowRoot?.querySelector("wt-modal")?.shadowRoot?.querySelector("[role=alert]") ??
  f.modal.querySelector("[role=alert]");
async function edit(f: Fixture, reverted = false) {
  if (f.operation === "move") {
    const combo = f.modal.querySelector("wt-combobox")!;
    if (reverted) combo.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "" } }));
    else await chooseOption(combo, "f");
  } else
    f.modal
      .querySelector<HTMLInputElement>(`input[value=${reverted ? "move_up" : "delete"}]`)!
      .click();
  await f.browser.updateComplete;
}
function value(f: Fixture) {
  return f.operation === "move"
    ? f.modal.querySelector("wt-combobox")!.value
    : f.modal.querySelector<HTMLInputElement>("input:checked")!.value;
}
function protectedUnload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

it("a contents choice hidden by the fresh counts is no longer an unsaved submitted value", async () => {
  const summariseFolders = vi
    .fn()
    .mockResolvedValueOnce([counts])
    .mockResolvedValue([
      { id: "d", folders: 0, products: 0, activeProducts: 0, routes: 1, ownRoutes: 1 },
    ]);
  const f = await fixture("delete", { summariseFolders });
  await edit(f);
  expect(protectedUnload()).toBe(true);
  confirm(f).click();
  await expect.poll(() => f.modal.querySelector("input[name=contents]")).toBeNull();
  await expect.poll(() => confirm(f).hasAttribute("disabled")).toBe(false);
  expect(f.api.deleteProductItems).not.toHaveBeenCalled();
  expect(alert(f)?.textContent).toContain(t("folders.summary_changed"));
  expect(protectedUnload()).toBe(false);
  await cancel(f, "cancel");
  await expect.poll(() => operationDialog(f.browser)).toBeNull();
  expect((await question(f)).open).toBe(false);
  expect(f.api.deleteProductItems).not.toHaveBeenCalled();
});
async function question(f: Fixture) {
  await f.app.updateComplete;
  const q = f.app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  await q.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  return q;
}
async function choose(f: Fixture, decision: "keep" | "discard") {
  const q = await question(f);
  q.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${decision}]`)!.click();
  await q.updateComplete;
}
async function cancel(f: Fixture, route: "cancel" | "escape") {
  const button = cancelButton(f);
  button.focus();
  if (route === "cancel") button.click();
  else await userEvent.keyboard("{Escape}");
  await f.browser.updateComplete;
}

it.each(["cancel", "escape"] as const)(
  "%s closes an untouched folder drop directly and leaves its selection",
  async (route) => {
    const f = await fixture("move", {}, "f");
    expect(value(f)).toBe("f");
    expect.soft(protectedUnload()).toBe(false);
    const closed = dialogClosed(f.modal);
    await cancel(f, route);
    expect((await question(f)).open).toBe(false);
    await closed;
    expect(f.api.moveProductItems).not.toHaveBeenCalled();
    expect(
      f.browser
        .shadowRoot!.querySelector("wt-selecting-header")!
        .shadowRoot!.querySelector('[part="count"]')!
        .textContent!.trim(),
    ).toBe("1 selected");
  },
);

for (const operation of ["move", "delete"] as const) {
  for (const route of ["escape"] as const) {
    it(`${operation} ${route} retains its staged choice until explicit local Discard`, async () => {
      const f = await fixture(operation);
      await edit(f);
      expect(protectedUnload()).toBe(true);
      await cancel(f, route);
      expect((await question(f)).open).toBe(true);
      expect(f.modal.open).toBe(true);
      await choose(f, "keep");
      expect(value(f)).toBe(operation === "move" ? "f" : "delete");
      await expect.poll(() => cancelButton(f).shadowRoot!.activeElement?.tagName).toBe("BUTTON");
      await cancel(f, "escape");
      await choose(f, "discard");
      await expect.poll(() => operationDialog(f.browser)).toBeNull();
      expect(f.api.moveProductItems).not.toHaveBeenCalled();
      expect(f.api.deleteProductItems).not.toHaveBeenCalled();
      expect(protectedUnload()).toBe(false);
      expect(
        f.browser
          .shadowRoot!.querySelector("wt-selecting-header")!
          .shadowRoot!.querySelector('[part="count"]')!
          .textContent!.trim(),
      ).toBe("1 selected");
    });
  }
  it(`${operation} untouched and reverted choice closes directly`, async () => {
    const f = await fixture(operation);
    expect(protectedUnload()).toBe(false);
    await edit(f);
    await edit(f, true);
    expect(protectedUnload()).toBe(false);
    await cancel(f, "escape");
    await expect.poll(() => operationDialog(f.browser)).toBeNull();
    expect((await question(f)).open).toBe(false);
  });
  it(`${operation} successful submission retires only the accepted operation`, async () => {
    const f = await fixture(operation);
    await edit(f);
    confirm(f).click();
    await expect.poll(() => operationDialog(f.browser)).toBeNull();
    expect(protectedUnload()).toBe(false);
    expect((await question(f)).open).toBe(false);
    if (operation === "move")
      expect(f.api.moveProductItems).toHaveBeenCalledExactlyOnceWith(
        { productIds: [], categoryIds: ["d"] },
        "f",
      );
    else
      expect(f.api.deleteProductItems).toHaveBeenCalledExactlyOnceWith(
        { productIds: [], categoryIds: ["d"] },
        "delete",
        [counts],
      );
  });
  it(`${operation} refusal retains its retry choice and protection`, async () => {
    const f = await fixture(operation, {
      [operation === "move" ? "moveProductItems" : "deleteProductItems"]: vi
        .fn()
        .mockRejectedValue({ code: "category.name_taken" }),
    });
    await edit(f);
    confirm(f).click();
    await expect.poll(() => alert(f)?.textContent).toBeTruthy();
    expect(protectedUnload()).toBe(true);
    await cancel(f, "escape");
    expect((await question(f)).open).toBe(true);
    await choose(f, "keep");
    expect(value(f)).toBe(operation === "move" ? "f" : "delete");
  });
}
it("disconnect invalidates a question and reconnect keeps the original move baseline", async () => {
  const f = await fixture("move");
  await edit(f);
  await userEvent.keyboard("{Escape}");
  const stale = (await question(f)).shadowRoot!.querySelector<HTMLElement>(
    "[data-choice=discard]",
  )!;
  f.browser.remove();
  expect(protectedUnload()).toBe(false);
  stale.click();
  f.app.shadowRoot!.prepend(f.browser);
  await f.browser.updateComplete;
  expect(value(f)).toBe("f");
  expect(protectedUnload()).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect((await question(f)).open).toBe(true);
});
it("a child close report cannot remove the operation", async () => {
  const f = await fixture("move");
  await edit(f);
  f.modal
    .querySelector("wt-combobox")!
    .dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
  await f.browser.updateComplete;
  expect(operationDialog(f.browser)).toBe(f.modal);
  expect(value(f)).toBe("f");
});
for (const operation of ["move", "delete"] as const) {
  it(`${operation} busy submission invalidates an earlier question and blocks changed controls`, async () => {
    let refuse!: (value: unknown) => void;
    const pending = new Promise<void>((_resolve, reject) => {
      refuse = reject;
    });
    const f = await fixture(operation, {
      [operation === "move" ? "moveProductItems" : "deleteProductItems"]: vi
        .fn()
        .mockReturnValue(pending),
    });
    await edit(f);
    await userEvent.keyboard("{Escape}");
    const stale = (await question(f)).shadowRoot!.querySelector<HTMLElement>(
      "[data-choice=discard]",
    )!;
    confirm(f).click();
    await f.browser.updateComplete;
    await expect.poll(async () => (await question(f)).open).toBe(false);
    if (operation === "move")
      f.modal
        .querySelector("wt-combobox")!
        .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "top" } }));
    else
      f.modal
        .querySelector<HTMLInputElement>("input[value=move_up]")!
        .dispatchEvent(new Event("change"));
    stale.click();
    const surface =
      f.modal.shadowRoot?.querySelector("wt-modal") ??
      f.browser.shadowRoot!.querySelector("wt-modal")!;
    expect(await surface.requestClose("escape")).toBe(false);
    expect(value(f)).toBe(operation === "move" ? "f" : "delete");
    refuse({ code: "category.name_taken" });
    await expect.poll(() => alert(f)?.textContent).toBeTruthy();
    expect(protectedUnload()).toBe(true);
    expect(value(f)).toBe(operation === "move" ? "f" : "delete");
  });
}
it("departed move controls cannot change or submit a replacement operation", async () => {
  const f = await fixture("move");
  await edit(f);
  const oldCombo = f.modal.querySelector("wt-combobox")!;
  const oldConfirm = confirm(f);
  await cancel(f, "cancel");
  await choose(f, "discard");
  await expect.poll(() => operationDialog(f.browser)).toBeNull();
  selectionAction(f.browser, "move").click();
  await f.browser.updateComplete;
  const replacement = operationDialog(f.browser)!;
  oldCombo.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "f" } }));
  await f.browser.updateComplete;
  expect(replacement.querySelector("wt-combobox")!.value).toBe("");
  await chooseOption(replacement.querySelector("wt-combobox")!, "top");
  await f.browser.updateComplete;
  oldConfirm.click();
  expect(f.api.moveProductItems).not.toHaveBeenCalled();
  expect(protectedUnload()).toBe(true);
});
it("a deletion-count refresh keeps the staged disposition protected", async () => {
  const fresh = { ...counts, activeProducts: 4, products: 5 };
  const f = await fixture("delete", {
    summariseFolders: vi.fn().mockResolvedValueOnce([counts]).mockResolvedValue([fresh]),
  });
  await edit(f);
  confirm(f).click();
  await expect.poll(() => alert(f)?.textContent).toBeTruthy();
  expect(f.api.deleteProductItems).not.toHaveBeenCalled();
  expect(value(f)).toBe("delete");
  expect(protectedUnload()).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect((await question(f)).open).toBe(true);
});

for (const route of ["cancel", "close-report"] as const) {
  it(`departed ${route} cannot close a replacement operation`, async () => {
    const f = await fixture("move");
    const oldCancel = cancelButton(f);
    await cancel(f, "cancel");
    await expect.poll(() => operationDialog(f.browser)).toBeNull();
    selectionAction(f.browser, "move").click();
    await f.browser.updateComplete;
    const replacement = operationDialog(f.browser)!;
    if (route === "cancel") oldCancel.click();
    else f.modal.dispatchEvent(new CustomEvent("wt-close"));
    await f.browser.updateComplete;
    await closeReportsDelivered();
    expect(operationDialog(f.browser)).toBe(replacement);
    expect(replacement.open).toBe(true);
    expect(f.api.moveProductItems).not.toHaveBeenCalled();
  });
}
