import { LiveData } from "@waitron/dashboard-kit";
import { LeaveController, registerIcons } from "@waitron/ui";
import { LitElement, html } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { DashboardApi, Product, ProductEditorValue } from "../api/client.js";
import { DASHBOARD_ICONS } from "../icons.js";
import { codeMessage } from "../i18n/codes.js";
import { setLocale, t } from "../i18n/t.js";
import {
  menuProduct,
  menuProductApi,
  menuProductEditorValue,
  menuProductUnit,
  menuProductVariant,
} from "../testing/menu-product-fixture.js";
import type { ProductEditor } from "../widgets/product-editor.js";
import {
  cleanupWidgets,
  dialogClosed,
  dialogMessageOf,
  expectNoA11yViolations,
  mountWidget,
} from "../widgets/test-helpers.js";
import "./menus-screen.js";

registerIcons(DASHBOARD_ICONS);
const viewport = { width: window.innerWidth, height: window.innerHeight };
afterEach(async () => {
  await page.viewport(viewport.width, viewport.height);
  cleanupWidgets();
  setLocale("en-GB");
  vi.restoreAllMocks();
});

class MenuProductTestApp extends LitElement {
  readonly leave = new LeaveController(this);
  api!: DashboardApi;
  canEditProducts = true;
  override render() {
    return html`<dashboard-menus-screen
        .api=${this.api}
        .canEditProducts=${this.canEditProducts}
      ></dashboard-menus-screen>
      ${this.leave.render({
        heading: t("unsaved.heading"),
        message: t("unsaved.message"),
        keepLabel: t("unsaved.keep"),
        discardLabel: t("unsaved.discard"),
      })}`;
  }
}

customElements.define("menu-product-test-app", MenuProductTestApp);

const address = "/menus/menu/menu-one/view/structure";
const productAddress = `${address}/edit-product/p-burger`;
const photoAddress = `${productAddress}/product-field/image`;
const variantAddress = `${address}/edit-product/half`;

async function openMenu(
  overrides: Partial<DashboardApi> = {},
  theme: "light" | "dark" = "light",
  initialAddress = address,
  canEditProducts = true,
) {
  history.replaceState(null, "", initialAddress);
  const { el: app, host } = await mountWidget<MenuProductTestApp>(
    "menu-product-test-app",
    {
      api: { ...menuProductApi(), ...overrides } as DashboardApi,
      canEditProducts,
    },
    theme,
  );
  const screen = app.shadowRoot!.querySelector("dashboard-menus-screen")!;
  const root = screen.shadowRoot!;
  const tree = () => root.querySelector("dashboard-menu-structure-table")!;
  const table = () => tree()?.shadowRoot?.querySelector("wt-data-table")?.shadowRoot;
  const row = () =>
    table()?.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
      '[data-test="actions-m-burger"]',
    );
  await expect.poll(row).toBeTruthy();
  const editor = () => root.querySelector<ProductEditor>("dashboard-product-editor");
  const rowAction = async (selector: string) => {
    row()!.show();
    await userEvent.click(page.elementLocator(row()!.querySelector<HTMLElement>(selector)!));
  };
  const open = async (photo = false) => {
    if (photo)
      await userEvent.click(
        page.elementLocator(table()!.querySelector('[data-test="color-m-burger"]')!),
      );
    else await rowAction('[data-test="edit-product-m-burger"]');
    await expect.poll(() => editor()?.open).toBe(true);
    await editor()!.updateComplete;
    return editor()!;
  };
  return { host, root, table, row, editor, rowAction, open };
}

async function changeName(editor: ProductEditor, name: string) {
  const input =
    editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>('[name="name"]')!;
  await input.updateComplete;
  await userEvent.fill(page.elementLocator(input.shadowRoot!.querySelector("input")!), name);
}

it("links Edit and the photo to the product over this Structure tab", async () => {
  const menu = await openMenu();
  menu.row()!.show();
  const edit = menu.row()!.querySelector<HTMLAnchorElement>('[data-test="edit-product-m-burger"]')!;
  const photo = menu.table()!.querySelector<HTMLAnchorElement>('[data-test="color-m-burger"]')!;
  expect(edit.getAttribute("href")).toBe(productAddress);
  expect(photo.getAttribute("href")).toBe(photoAddress);
  expect(edit.draggable).toBe(false);
  expect(photo.draggable).toBe(false);
});

it.each(["edit", "photo"])("links staged variants to Products from %s", async (opener) => {
  const salad = { ...menuProduct, id: "p-salad", name: "Salad", variants: [menuProductVariant] };
  const menu = await openMenu({
    listProducts: async () => [menuProduct, salad],
    getProductEditor: async () => ({ ...menuProductEditorValue, ...salad, allergens: {} }),
  });
  menu.root.querySelector("dashboard-menu-structure-table")!.dispatchEvent(
    new CustomEvent("wt-structure-add", {
      detail: { action: "add-products", path: [] },
      bubbles: true,
      composed: true,
    }),
  );
  const picker = () => menu.root.querySelector("dashboard-section-add-products");
  await expect.poll(picker).not.toBeNull();
  picker()!.dispatchEvent(
    new CustomEvent("wt-add-products", {
      detail: { productIds: [salad.id] },
      bubbles: true,
      composed: true,
    }),
  );
  await userEvent.click(page.getByRole("button", { name: "Actions: Salad" }));
  const edit = page.getByRole("link", { name: "Edit product" });
  const photo = page.getByRole("link", { name: "Edit Salad" });
  await expect.element(edit).toHaveAttribute("href", "/products/product/p-salad");
  await expect.element(photo).toHaveAttribute("href", "/products/product/p-salad?field=image");
  expect(edit.element().getAttribute("draggable")).toBe("false");
  expect(photo.element().getAttribute("draggable")).toBe("false");
  const fromPhoto = opener === "photo";
  await userEvent.click(fromPhoto ? photo : edit);
  await expect.poll(() => menu.editor()?.open && menu.editor()?.value?.id).toBe(salad.id);
  const variants = menu.editor()!.shadowRoot!.querySelector("dashboard-variant-table")!;
  await variants.updateComplete;
  const actions = variants.shadowRoot!.querySelector("wt-row-actions")!;
  actions.show();
  expect(actions.querySelector('[data-test="edit-0"]')?.getAttribute("href")).toBe(
    fromPhoto
      ? "/products/product/p-salad/edit-variant/half?field=image"
      : "/products/product/p-salad/edit-variant/half",
  );
  expect(actions.querySelector('[data-test="open-0"]')?.getAttribute("href")).toBe(
    "/products/product/half",
  );
});

it("says when the product still exists but was taken off this menu", async () => {
  const salad = { ...menuProduct, id: "p-salad", name: "Salad" };
  const fixture = menuProductApi();
  await openMenu(
    { ...fixture, listProducts: async () => [menuProduct, salad] },
    "light",
    `${address}/edit-product/p-salad`,
  );
  await expect.element(page.getByText("This item is no longer on the menu.")).toBeVisible();
  expect(location.pathname).toBe(address);
  expect(fixture.getProductEditor).not.toHaveBeenCalled();
});

it("opens a copied photo address at the image field", async () => {
  const menu = await openMenu({}, "light", photoAddress);
  await expect.poll(() => menu.editor()?.open && menu.editor()?.value?.id).toBe("p-burger");
  await expect.poll(() => menu.editor()?.initialField).toBe("image");
  expect(location.pathname).toBe(photoAddress);
});

it("keeps a copied photo address through a failed library read and opens it after Retry", async () => {
  const library = vi.fn<DashboardApi["listProducts"]>();
  library.mockRejectedValueOnce({ code: "connection.failed" }).mockResolvedValue([menuProduct]);
  const read = menuProductApi().getProductEditor;
  const menu = await openMenu(
    { listProducts: library, getProductEditor: read },
    "light",
    photoAddress,
  );
  const retry = page.getByRole("button", { name: "Try again" });
  await expect.element(retry).toBeVisible();
  expect(location.pathname).toBe(photoAddress);
  expect(read).not.toHaveBeenCalled();
  await userEvent.click(retry);
  await expect.poll(() => menu.editor()?.open && menu.editor()?.initialField).toBe("image");
  expect(location.pathname).toBe(photoAddress);
});

it.each([
  ["missing", "product.not_found"],
  ["inactive", "product.deleted"],
  ["refused", "authorization.not_permitted"],
  ["denied", "authorization.not_permitted"],
] as const)("clears a copied product address for %s and reports the reason", async (mode, code) => {
  const read = vi.fn<DashboardApi["getProductEditor"]>();
  if (mode === "refused") read.mockRejectedValue({ code, status: 403 });
  else read.mockResolvedValue({ ...menuProductEditorValue, active: mode !== "inactive" });
  const target =
    mode === "missing"
      ? `${address}/edit-product/missing`
      : mode === "inactive"
        ? `${productAddress}/edit-variant/half`
        : productAddress;
  const menu = await openMenu({ getProductEditor: read }, "light", target, mode !== "denied");
  const banner = () =>
    menu.root.querySelector<HTMLElementTagNameMap["wt-banner"]>('[slot="row-refusal"] wt-banner');
  const message =
    mode === "missing" || mode === "inactive"
      ? "This product is no longer available."
      : codeMessage(code);
  await expect.poll(() => banner()?.message).toBe(message);
  await expect.element(page.getByText(message, { exact: true })).toBeVisible();
  await expect.poll(() => location.pathname).toBe(address);
  expect(menu.editor()?.open).toBeFalsy();
  expect(read).toHaveBeenCalledTimes(mode === "missing" || mode === "denied" ? 0 : 1);
});

it("keeps a copied photo link while retrying the editor read", async () => {
  const read = vi
    .fn<DashboardApi["getProductEditor"]>()
    .mockRejectedValueOnce({ code: "server.internal" })
    .mockResolvedValue(menuProductEditorValue);
  const menu = await openMenu({ getProductEditor: read }, "light", photoAddress);
  const retry = page.getByRole("button", { name: "Try again" });
  await expect.element(retry).toBeVisible();
  expect.soft(location.pathname).toBe(photoAddress);
  expect
    .soft(menu.root.querySelector("[data-first-read-failed]")?.textContent)
    .toContain(t("extras.new_product_load"));
  await userEvent.click(retry);
  await expect.poll(() => menu.editor()?.open && menu.editor()?.initialField).toBe("image");
  expect(location.pathname).toBe(photoAddress);
});

it("retries the tree and product together after one outage", async () => {
  const liveData = new LiveData();
  const getMenuRead = vi.fn(menuProductApi().getMenuRead!);
  const listMenus = vi.fn(menuProductApi().listMenus!);
  const offline = { code: "connection.failed" };
  const menu = await openMenu({
    liveData,
    getMenuRead,
    listMenus,
    listExtraLists: vi.fn().mockRejectedValueOnce(offline).mockResolvedValue([]),
  });
  await menu.rowAction('[data-test="edit-product-m-burger"]');
  const retry = page.getByRole("button", { name: "Try again" });
  await expect.element(retry).toBeVisible();
  getMenuRead.mockRejectedValueOnce(offline);
  liveData.refresh();
  await expect.poll(() => getMenuRead.mock.calls.length).toBe(2);
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(retry.elements()).toHaveLength(1);
  const listed = listMenus.mock.calls.length;
  await userEvent.click(retry);
  await expect.poll(() => menu.editor()?.open).toBe(true);
  await expect.poll(() => getMenuRead).toHaveBeenCalledTimes(3);
  // `MenuReadController.refresh` would send its reads 100 ms after the press.
  await new Promise((resolve) => setTimeout(resolve, 250));
  expect(getMenuRead).toHaveBeenCalledTimes(3);
  expect(listMenus).toHaveBeenCalledTimes(listed);
});

it("pushes the product address only after a successful read", async () => {
  const read = vi.fn<DashboardApi["getProductEditor"]>();
  read
    .mockRejectedValueOnce({ code: "connection.failed" })
    .mockResolvedValue(menuProductEditorValue);
  const menu = await openMenu({ getProductEditor: read });
  const push = vi.spyOn(history, "pushState");
  await menu.rowAction('[data-test="edit-product-m-burger"]');
  await expect.element(page.getByText("Can't reach the box.", { exact: true })).toBeVisible();
  expect(push).not.toHaveBeenCalled();
  await menu.open();
  await expect.poll(() => location.pathname).toBe(productAddress);
  expect(push).toHaveBeenCalledOnce();
});

it("saves a product, refreshes the same Structure row and returns focus to its menu", async () => {
  let product = menuProduct;
  const update = vi
    .fn<DashboardApi["updateProductEditor"]>()
    .mockImplementation(async (id, value) => {
      expect(id).toBe("p-burger");
      product = { ...product, name: value.name };
      return { ...menuProductEditorValue, name: value.name, declarationMenus: [] };
    });
  const menu = await openMenu({
    updateProductEditor: update,
    listProducts: async () => [product],
  });
  const editor = await menu.open();
  await changeName(editor, "Double burger");
  const modal = editor.shadowRoot!.querySelector("wt-modal")!;
  await expect.poll(() => location.pathname).toBe(productAddress);
  const closed = dialogClosed(modal);
  await userEvent.click(page.elementLocator(modal.querySelector('[data-test="save"]')!));
  await closed;
  await expect.poll(() => location.pathname).toBe(address);
  await expect
    .poll(() =>
      menu
        .table()
        ?.querySelector('[data-row-key="m-burger"] [data-test="name"]')
        ?.textContent?.trim(),
    )
    .toBe("Double burger");
  expect(update).toHaveBeenCalledTimes(1);
  await expect.poll(() => menu.table()?.activeElement).toBe(menu.row());
});

const scheduledMenu = (versionId: string, live = true) => ({
  menuId: "menu-one",
  name: "Lunch",
  live,
  queued: [
    {
      versionId,
      stillOld: true,
      activatesAt: "2099-01-02T11:00:00.000Z",
      local: { date: "2099-01-02", time: "12:00", offset: "+01:00", repeated: false },
    },
  ],
});

it("a correction from Edit product refreshes schedules and keeps my edits", async () => {
  const product = (versionId: string) => ({
    ...menuProductEditorValue,
    declarationMenus: [scheduledMenu(versionId)],
  });
  const correct = vi
    .fn()
    .mockRejectedValueOnce({ status: 403 })
    .mockRejectedValueOnce({})
    .mockResolvedValue({ menus: [] });
  const menu = await openMenu({
    getProductEditor: vi
      .fn()
      .mockResolvedValueOnce(product("old"))
      .mockResolvedValue(product("new")),
    correctLiveDeclarations: correct,
  });
  const editor = await menu.open();
  await changeName(editor, "Double burger");
  const strip = editor.shadowRoot!.querySelector("wt-banner");
  expect(strip?.textContent?.trim()).toBe(
    "The live menu Lunch still shows the old allergens and diets.",
  );
  const update = page.getByRole("button", { name: "Update now" });
  await update.click();
  await page.getByRole("button", { name: "Not now" }).click();
  await expect.element(update).toBeEnabled();
  await update.click();
  const question = page.getByRole("dialog", { name: "Update the live menus now?" });
  await expect.element(question).toBeVisible();
  await expect.element(page.getByText("Nothing else on them changes.")).toBeVisible();
  await page
    .elementLocator(menu.root.querySelector("dashboard-live-declarations-dialog")!)
    .getByRole("button", { name: "Update now" })
    .click();
  await expect
    .element(page.getByText("These menus were not updated: Lunch.", { exact: true }))
    .toBeVisible();
  expect(correct).toHaveBeenCalledExactlyOnceWith(menuProduct.id, ["new"]);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect
    .element(page.getByText("Waitron could not confirm the update for: Lunch.", { exact: true }))
    .toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.element(question).not.toBeInTheDocument();
  expect(editor.shadowRoot!.querySelector("wt-banner")).toBeNull();
  expect(editor.currentValue.name).toBe("Double burger");
  await expect.poll(() => editor.shadowRoot!.activeElement?.getAttribute("name")).toBe("name");
});

it("returns focus to the Structure row after the live menu question closes", async () => {
  let product = menuProduct;
  const menu = await openMenu({
    listProducts: async () => [product],
    updateProductEditor: async (_id, body) => {
      product = { ...product, name: body.name };
      return {
        ...menuProductEditorValue,
        name: body.name,
        declarationMenus: [{ menuId: "menu-one", name: "Lunch", live: true, queued: [] }],
      };
    },
  });
  const editor = await menu.open();
  const focusRow = vi.spyOn(
    menu.root.querySelector("dashboard-menu-structure-table")!,
    "focusRowMenu",
  );
  await changeName(editor, "Double burger");
  const modal = editor.shadowRoot!.querySelector("wt-modal")!;
  const closed = dialogClosed(modal);
  await userEvent.click(page.elementLocator(modal.querySelector('[data-test="save"]')!));
  await closed;

  const question = page.getByRole("dialog", { name: "Update the live menus now?" });
  await expect.element(question).toBeVisible();
  await expect.poll(() => location.pathname).toBe(address);
  await expect
    .poll(() => menu.table()?.querySelector('[data-test="name"]')?.textContent?.trim())
    .toBe("Double burger");
  expect(focusRow).not.toHaveBeenCalled();
  await page.getByRole("button", { name: "Not now" }).click();
  await expect.element(question).not.toBeInTheDocument();
  await expect.poll(() => menu.table()?.activeElement).toBe(menu.row());
  await expect.poll(() => focusRow.mock.calls.length).toBeGreaterThan(0);
});

it("clears a pending live menu question when browser history leaves Structure", async () => {
  const menu = await openMenu({
    updateProductEditor: async () => ({
      ...menuProductEditorValue,
      declarationMenus: [{ menuId: "menu-one", name: "Lunch", live: true, queued: [] }],
    }),
  });
  const editor = await menu.open();
  await changeName(editor, "Double burger");
  await userEvent.click(
    page.elementLocator(editor.shadowRoot!.querySelector('[data-test="save"]')!),
  );
  const question = page.getByRole("dialog", { name: "Update the live menus now?" });
  await expect.element(question).toBeVisible();

  history.replaceState(null, "", "/menus/menu/menu-one/view/home");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await expect.element(question).not.toBeInTheDocument();
  history.replaceState(null, "", address);
  window.dispatchEvent(new PopStateEvent("popstate"));
  await expect.poll(menu.row).toBeTruthy();
  expect(menu.root.querySelector("dashboard-live-declarations-dialog")).toBeNull();
});

it("opens the small variant editor at its Structure address and clears only a missing variant", async () => {
  const target = `${photoAddress}/edit-variant/half`;
  const menu = await openMenu(
    menuProductApi({ ...menuProduct, variants: [menuProductVariant] }),
    "light",
    target,
  );
  const form = () => menu.editor()?.shadowRoot!.querySelector("dashboard-variant-form");
  await expect.poll(() => form()?.open).toBe(true);
  expect(form()?.value?.name).toBe("Half portion");
  expect(location.pathname).toBe(target);
  history.replaceState(null, "", `${photoAddress}/edit-variant/missing`);
  window.dispatchEvent(new PopStateEvent("popstate"));
  await expect.poll(() => location.pathname).toBe(photoAddress);
  expect(menu.editor()?.open).toBe(true);
  expect(form()?.open).toBe(false);
  const refusal = () =>
    menu
      .editor()
      ?.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        'wt-banner[variant="floating-dismissible"]',
      );
  await expect.poll(() => refusal()?.message).toBe(t("editor.variant_unavailable"));
  await userEvent.click(refusal()!.shadowRoot!.querySelector("wt-icon-button")!);
  await expect.poll(refusal).toBeNull();
  expect(menu.editor()?.open).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => location.pathname).toBe(address);
  await expect.poll(() => menu.editor()?.open).toBe(false);
});

it("floats a missing variant notice in view without scrolling the parent editor", async () => {
  await page.viewport(390, 600);
  const menu = await openMenu(menuProductApi(), "light", productAddress);
  const editor = menu.editor()!;
  const modal = editor.shadowRoot!.querySelector("wt-modal")!;
  const body = modal.shadowRoot!.querySelector(".body")!;
  body.scrollTop = body.scrollHeight;
  const scrollTop = body.scrollTop;
  expect(scrollTop).toBeGreaterThan(0);
  history.replaceState(null, "", `${productAddress}/edit-variant/missing`);
  window.dispatchEvent(new PopStateEvent("popstate"));
  const refusal = () =>
    editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
      'wt-banner[variant="floating-dismissible"]',
    );
  await expect.poll(() => refusal()?.message).toBe(t("editor.variant_unavailable"));
  expect(getComputedStyle(refusal()!).position).toBe("absolute");
  await expect
    .poll(() => refusal()!.getBoundingClientRect().top)
    .toBeGreaterThanOrEqual(body.getBoundingClientRect().top);
  expect(refusal()!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    body.getBoundingClientRect().bottom,
  );
  expect(body.scrollTop).toBe(scrollTop);
  expect(editor.open).toBe(true);
});

it("opens a variant at its own address, goes Back to the photo editor, and returns focus to the photo", async () => {
  await page.viewport(1440, 900);
  const variant = menuProductVariant;
  const parent: Product = { ...menuProduct, variants: [variant] };
  const value = { ...menuProductEditorValue, variants: parent.variants };
  const structure = await menuProductApi().getMenuStructure!("menu-one");
  structure.nodes.unshift({
    memberId: "m-specials",
    ref: { kind: "section", sectionId: "specials" },
    internalName: "Specials",
    names: {},
    image: null,
    color: null,
    ownerMenuId: "menu-one",
    children: [{ ...structure.nodes[0]!, memberId: "m-other" }],
  });
  const menu = await openMenu({
    getMenuStructure: async () => structure,
    updateProductEditor: async () => ({
      ...menuProductEditorValue,
      declarationMenus: [scheduledMenu("early", false)],
      id: variant.id,
      parentId: parent.id,
    }),
    listProducts: async () => [parent],
    getProductEditor: async (id) =>
      id === "half"
        ? {
            ...menuProductEditorValue,
            ...variant,
            parentId: parent.id,
            unitId: null,
            inherited: menuProduct,
          }
        : value,
  });
  const editor = await menu.open(true);
  const expectPhotoFocus = () =>
    expect
      .poll(() =>
        editor
          .shadowRoot!.querySelector("dashboard-image-upload")
          ?.shadowRoot?.activeElement?.getAttribute("data-test"),
      )
      .toBe("choose-image");
  await expectPhotoFocus();
  const openVariant = async () => {
    const variants = editor.shadowRoot!.querySelector("dashboard-variant-table")!;
    const actions =
      variants.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
        '[data-test="actions-0"]',
      )!;
    actions.show();
    const open = actions.querySelector('[data-test="open-0"]')!;
    expect(open.getAttribute("href")).toBe(variantAddress);
    await userEvent.click(page.elementLocator(open));
  };
  await openVariant();
  await expect.poll(() => location.pathname).toBe(variantAddress);
  await expect.poll(() => editor.open && editor.value?.id).toBe("half");
  history.back();
  await expect.poll(() => location.pathname).toBe(photoAddress);
  await expect.poll(() => editor.open && editor.value?.id).toBe("p-burger");
  await expect.poll(() => editor.initialField).toBe("image");
  await openVariant();
  await expect.poll(() => location.pathname).toBe(variantAddress);
  await expect.poll(() => editor.open && editor.value?.id).toBe("half");
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => location.pathname).toBe(photoAddress);
  await expect.poll(() => editor.open && editor.value?.id).toBe("p-burger");
  await expect.poll(() => editor.initialField).toBe("image");
  await expectPhotoFocus();
  await userEvent.keyboard("{Escape}");
  const appearance = editor.shadowRoot!.querySelector("dashboard-product-appearance")!;
  expect(appearance.shadowRoot!.activeElement).toBe(appearance.shadowRoot!.querySelector(".thumb"));
  expect(editor.open).toBe(true);
  const closed = dialogClosed(editor.shadowRoot!.querySelector("wt-modal")!);
  await userEvent.keyboard("{Escape}");
  await closed;
  await expect
    .poll(() => menu.table()?.activeElement?.getAttribute("data-test"))
    .toBe("color-m-burger");
  await expect.poll(() => location.pathname).toBe(address);

  await menu.open();
  await openVariant();
  await expect.poll(() => editor.open && editor.value?.id).toBe("half");
  await changeName(editor, "Small portion");
  await userEvent.click(
    page.elementLocator(editor.shadowRoot!.querySelector('[data-test="save"]')!),
  );
  const question = page.getByRole("dialog", { name: "Update the scheduled menus now?" });
  await expect.element(question).toBeVisible();
  expect(editor.open).toBe(false);
  await page.getByRole("button", { name: "Not now" }).click();
  await expect.poll(() => editor.open && editor.value?.id).toBe(parent.id);
});

it("opens the full variant editor over Structure from a copied address", async () => {
  const parent = { ...menuProduct, variants: [menuProductVariant] };
  const value = {
    ...menuProductEditorValue,
    ...menuProductVariant,
    parentId: parent.id,
    unitId: null,
    inherited: menuProduct,
  };
  const menu = await openMenu(
    { listProducts: async () => [parent], getProductEditor: async () => value },
    "light",
    variantAddress,
  );
  await expect.poll(() => menu.editor()?.open && menu.editor()?.value?.id).toBe("half");
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => location.pathname).toBe(address);
});

it("shows a product save refusal above Save and keeps the draft available", async () => {
  const menu = await openMenu({
    updateProductEditor: async () => {
      throw { code: "connection.failed" };
    },
  });
  const editor = await menu.open();
  await changeName(editor, "Double burger");
  const modal = editor.shadowRoot!.querySelector("wt-modal")!;
  const save = modal.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="save"]')!;
  await userEvent.click(page.elementLocator(save));
  await expect.poll(() => dialogMessageOf(modal)).toBe(codeMessage("connection.failed"));
  expect(editor.open).toBe(true);
  expect(editor.currentValue.name).toBe("Double burger");
  expect(save.disabled).toBe(false);
});

it.each(["add", "remove", "select"] as const)(
  "a pending product read gives way to %s",
  async (action) => {
    let finishRead!: (value: ProductEditorValue) => void;
    const read = new Promise<ProductEditorValue>((resolve) => {
      finishRead = resolve;
    });
    const remove = vi.fn();
    const saveMenuStructure = vi.fn();
    const menu = await openMenu({
      getProductEditor: async () => ({ ...(await read), declarationMenus: [] }),
      removeSectionMember: remove,
      saveMenuStructure,
    });
    await menu.rowAction('[data-test="edit-product-m-burger"]');
    if (action === "add") {
      menu.root.querySelector("dashboard-menu-structure-table")!.dispatchEvent(
        new CustomEvent("wt-structure-add", {
          detail: { action: "add-products", path: [] },
          bubbles: true,
          composed: true,
        }),
      );
      const picker = menu.root.querySelector<HTMLElementTagNameMap["wt-modal"]>(
        '[data-test="add-products"]',
      )!;
      await expect.poll(() => picker.open).toBe(true);
    } else if (action === "remove") {
      await menu.rowAction('[data-test="remove-m-burger"]');
      await expect.poll(menu.row).toBeFalsy();
    } else {
      const select = menu.root.querySelector<HTMLElement>('[data-test="select"]')!;
      await userEvent.click(page.elementLocator(select));
    }
    finishRead(menuProductEditorValue);
    await read;
    await new Promise(requestAnimationFrame);
    expect(remove).not.toHaveBeenCalled();
    expect(saveMenuStructure).not.toHaveBeenCalled();
    expect(menu.editor()?.open ?? false).toBe(false);
  },
);

it("keeps the tree available and retries a failed product lookup under the heading", async () => {
  const listExtraLists = vi
    .fn<DashboardApi["listExtraLists"]>()
    .mockRejectedValueOnce({ code: "connection.failed" })
    .mockResolvedValue([]);
  const menu = await openMenu({ listExtraLists });
  await menu.rowAction('[data-test="edit-product-m-burger"]');
  const retry = page.getByRole("button", { name: "Try again" });
  await expect.element(retry).toBeVisible();
  expect(menu.root.querySelector(".heading + [data-first-read-failed]")?.textContent).toContain(
    "Can't reach the box.",
  );
  expect(menu.editor()?.open ?? false).toBe(false);
  expect(menu.row()).toBeTruthy();
  await userEvent.click(retry);
  await expect.poll(() => menu.editor()?.open).toBe(true);
  expect(listExtraLists).toHaveBeenCalledTimes(2);
  expect(menu.root.querySelector("[data-first-read-failed]")).toBeNull();
});

it("passes the menus lookups into the editor and can create a related unit", async () => {
  let units = [menuProductUnit];
  const created = {
    ...menuProductUnit,
    id: "carton",
    staffName: "Carton",
    staffAbbreviation: "ctn",
  };
  const menu = await openMenu({
    listUnits: async () => units,
    createUnit: async () => {
      units = [...units, created];
      return created;
    },
  });
  const editor = await menu.open();
  expect(editor.units.map(({ id }) => id)).toEqual(["each"]);
  await changeName(editor, "New burger");
  editor.dispatchEvent(
    new CustomEvent("wt-create-related", { detail: { kind: "unit" }, bubbles: true }),
  );
  const form = menu.root.querySelector("dashboard-unit-form")!;
  await expect.poll(() => form.open).toBe(true);
  form.dispatchEvent(new CustomEvent("wt-submit", { detail: { value: created }, bubbles: true }));
  await expect.poll(() => editor.currentValue.unitId).toBe("carton");
  await expect.poll(() => editor.units.some(({ id }) => id === "carton")).toBe(true);
  expect(editor.currentValue.name).toBe("New burger");
});

it.each(["light", "dark"] as const)("passes axe with the in-place dialog in %s", async (theme) => {
  const menu = await openMenu({}, theme);
  await menu.open();
  await expectNoA11yViolations(menu.host);
});

it.each(["saved", "other menu", "Home page"] as const)(
  "handles a late product answer for %s",
  async (result) => {
    const saved = result === "saved";
    let product = menuProduct;
    let finish!: () => void;
    const update = vi
      .fn<DashboardApi["updateProductEditor"]>()
      .mockImplementation(async (_id, body) => {
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
        if (!saved) throw { code: "connection.failed" };
        product = { ...product, name: body.name };
        return {
          ...menuProductEditorValue,
          name: body.name,
          declarationMenus: [{ menuId: "menu-one", name: "Lunch", live: true, queued: [] }],
        };
      });
    const menu = await openMenu({
      listMenus: async () => [
        { id: "menu-one", name: "Lunch", active: true, kind: "menu", setPrice: null },
        { id: "menu-two", name: "Dinner", active: true, kind: "menu", setPrice: null },
      ],
      updateProductEditor: update,
      listProducts: async () => [product],
    });
    const editor = await menu.open();
    await changeName(editor, "Double burger");
    await userEvent.click(
      page.elementLocator(editor.shadowRoot!.querySelector('[data-test="save"]')!),
    );
    expect(update).toHaveBeenCalledTimes(1);
    const home = result === "Home page";
    const destination = home
      ? "/menus/menu/menu-one/view/home"
      : "/menus/menu/menu-two/view/structure";
    history.replaceState(null, "", destination);
    window.dispatchEvent(new PopStateEvent("popstate"));
    await expect
      .poll(() => menu.root.querySelector("h1")?.textContent?.trim())
      .toBe(home ? "Lunch" : "Dinner");
    if (saved) {
      await expect.poll(menu.row).toBeTruthy();
      await menu.open();
    }
    finish();
    if (saved) {
      await expect
        .poll(() => menu.table()?.querySelector('[data-test="name"]')?.textContent?.trim())
        .toBe("Double burger");
    } else {
      await expect
        .poll(
          () =>
            menu.root.querySelector<HTMLElementTagNameMap["wt-banner"]>(
              home
                ? '[slot="home"] .list-refusal wt-banner'
                : '[slot="structure"] .list-refusal wt-banner',
            )?.message ?? "",
        )
        .toContain("Burger");
    }
    expect(menu.editor()?.open ?? false).toBe(saved);
    expect(menu.root.querySelector("dashboard-live-declarations-dialog")).toBeNull();
    if (home) {
      history.replaceState(null, "", address);
      window.dispatchEvent(new PopStateEvent("popstate"));
      await expect.poll(menu.row).toBeTruthy();
      await menu.open();
      expect(menu.root.querySelector(".list-refusal wt-banner")).toBeNull();
    }
  },
);

it.each([true, false])(
  "returns focus after refresh unless Search already has it (%s)",
  async (typing) => {
    const name = typing ? "Double burger" : "Salad";
    let rows = [menuProduct];
    let finishRefresh!: () => void;
    const menu = await openMenu({
      listProducts: async () =>
        rows[0]!.name === "Burger"
          ? rows
          : new Promise<Product[]>((resolve) => {
              finishRefresh = () => resolve(rows);
            }),
      updateProductEditor: async () => {
        rows = [{ ...menuProduct, name }];
        return { ...menuProductEditorValue, name, declarationMenus: [] };
      },
    });
    const search = menu.root.querySelector<HTMLElementTagNameMap["wt-input"]>(
      '[name="structure-search"]',
    )!;
    await userEvent.fill(page.elementLocator(search.shadowRoot!.querySelector("input")!), "Burger");
    const editor = await menu.open();
    await changeName(editor, name);
    const modal = editor.shadowRoot!.querySelector("wt-modal")!;
    const closed = dialogClosed(modal);
    await userEvent.click(page.elementLocator(modal.querySelector('[data-test="save"]')!));
    await closed;
    await expect.poll(() => typeof finishRefresh).toBe("function");
    if (typing)
      await userEvent.fill(page.elementLocator(search.shadowRoot!.querySelector("input")!), "Burg");
    finishRefresh();
    await expect
      .poll(() => menu.table()?.querySelector('[data-test="name"]')?.textContent?.trim() ?? "")
      .toBe(typing ? name : "");
    await new Promise(requestAnimationFrame);
    await expect.poll(() => menu.root.activeElement === search).toBe(true);
  },
);

it("clears a post-save read failure when the product list retry succeeds", async () => {
  let product = menuProduct;
  let fail = false;
  const menu = await openMenu({
    listProducts: async () => {
      if (fail) throw { code: "connection.failed" };
      return [product];
    },
    updateProductEditor: async () => {
      product = { ...product, name: "Double burger" };
      fail = true;
      return { ...menuProductEditorValue, name: product.name, declarationMenus: [] };
    },
  });
  const editor = await menu.open();
  await changeName(editor, "Double burger");
  await userEvent.click(
    page.elementLocator(editor.shadowRoot!.querySelector('[data-test="save"]')!),
  );
  await expect.poll(() => menu.root.querySelector('[data-test="load-error"]') !== null).toBe(true);
  fail = false;
  await userEvent.click(
    page.elementLocator(menu.root.querySelector<HTMLElement>("[data-first-read-retry]")!),
  );
  await expect
    .poll(() => menu.table()?.querySelector('[data-test="name"]')?.textContent?.trim())
    .toBe("Double burger");
  expect(menu.root.querySelector('[slot="row-refusal"] wt-banner')).toBeNull();
});

it("returns from Add category to Category, then back to the same Structure row", async () => {
  const menu = await openMenu();
  const editor = await menu.open();
  const category = editor.shadowRoot!.querySelector<HTMLElement>('[name="primary"]')!;
  await userEvent.click(category.shadowRoot!.querySelector("button")!);
  await userEvent.keyboard("{Home}{Enter}");
  const form = menu.root.querySelector("dashboard-category-create-form");
  expect(form).not.toBeNull();
  const modal = form!.shadowRoot!.querySelector("wt-modal")!;
  expect(modal.open).toBe(true);
  const childClosed = dialogClosed(modal);
  await userEvent.keyboard("{Escape}");
  await childClosed;
  await expect.poll(() => editor.shadowRoot!.activeElement).toBe(category);
  const editorClosed = dialogClosed(editor.shadowRoot!.querySelector("wt-modal")!);
  await userEvent.keyboard("{Escape}");
  await editorClosed;
  await expect.poll(() => menu.table()?.activeElement).toBe(menu.row());
});
