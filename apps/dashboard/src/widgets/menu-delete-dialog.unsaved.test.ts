import { LitElement, html } from "lit";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LeaveController, DROPDOWN_ICONS, registerIcons } from "@waitron/ui";
import type { MenuDeleteImpact } from "@waitron/shared";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import "./menu-delete-dialog.js";

registerIcons(DROPDOWN_ICONS);

const shared = (form: HTMLElementTagNameMap["dashboard-menu-delete-dialog"]) =>
  form.shadowRoot!.querySelector("wt-delete-dialog")!;
const confirmDelete = (form: HTMLElementTagNameMap["dashboard-menu-delete-dialog"]) =>
  shared(form).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    '[data-test="delete-confirm"]',
  )!;

it("blocks removal of the default menu until another full menu is published", async () => {
  const locale = currentLocale();
  setLocale("en-GB");
  onTestFinished(() => setLocale(locale));
  const deleteMenu = vi.fn();
  const { el: form } = await mountWidget<HTMLElementTagNameMap["dashboard-menu-delete-dialog"]>(
    "dashboard-menu-delete-dialog",
    {
      menu: { id: "winter", name: "Winter", kind: "menu" },
      api: {
        deleteMenu,
        getMenuDeleteImpact: async (): Promise<MenuDeleteImpact> => ({
          ...impact,
          periods: [],
          defaultChoices: [],
        }),
      },
    },
  );
  await expect.element(page.getByText("No other full menu is published.")).toBeVisible();
  expect(form.shadowRoot!.querySelector("wt-delete-dialog")?.open).toBe(true);
  const remove = confirmDelete(form);
  await expect
    .element(page.elementLocator(remove.shadowRoot!.querySelector("button")!))
    .toBeDisabled();
  expect(deleteMenu).not.toHaveBeenCalled();
});

const impact: MenuDeleteImpact = {
  productCount: 3,
  periods: [
    {
      id: "evening",
      name: "Evening",
      departmentName: "Dining",
      starting: true,
      removesStaffMenu: false,
      replacement: "starting",
      requiresSellable: false,
      choices: [{ id: "spring", name: "Spring" }],
    },
  ],
  dependants: [],
  defaultChoices: [{ id: "spring", name: "Spring" }],
};

it("names the area returning to the main menu even without a replacement", async () => {
  const locale = currentLocale();
  setLocale("en-GB");
  onTestFinished(() => setLocale(locale));
  await mountWidget<HTMLElementTagNameMap["dashboard-menu-delete-dialog"]>(
    "dashboard-menu-delete-dialog",
    {
      menu: { id: "winter", name: "Winter", kind: "menu" },
      api: {
        deleteMenu: vi.fn(),
        getMenuDeleteImpact: async (): Promise<MenuDeleteImpact> => ({
          ...impact,
          defaultChoices: null,
          periods: [
            {
              ...impact.periods[0]!,
              starting: false,
              replacement: null,
              zones: [{ id: "outside", name: "Terrace" }],
            },
          ],
        }),
      },
    },
  );
  await expect
    .element(page.getByText("Terrace will use the main menu for Dining · Evening."), {
      timeout: 1500,
    })
    .toBeVisible();
});

it.each([
  ["online", "New online menu", false],
  ["online", "New online menu", true],
  ["starting_online", "New main and online menu", false],
  ["staff_online", "New staff and online menu", false],
] as const)("names the roles of the %s replacement", async (replacement, label, losesStaff) => {
  const locale = currentLocale();
  setLocale("en-GB");
  onTestFinished(() => setLocale(locale));
  const { innerWidth, innerHeight } = window;
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  await page.viewport(390, 844);
  const { el } = await mountWidget<HTMLElementTagNameMap["dashboard-menu-delete-dialog"]>(
    "dashboard-menu-delete-dialog",
    {
      menu: { id: "winter", name: "Winter", kind: "menu" },
      api: {
        deleteMenu: vi.fn(),
        getMenuDeleteImpact: async (): Promise<MenuDeleteImpact> => ({
          ...impact,
          periods: [
            {
              ...impact.periods[0]!,
              departmentName: "Garden dining room",
              starting: replacement === "starting_online",
              replacement,
              removesStaffMenu: losesStaff,
            },
          ],
        }),
      },
    },
  );
  await expect
    .element(page.getByText(label + " for Garden dining room · Evening"), { timeout: 1500 })
    .toBeVisible();
  expect(
    el.shadowRoot!.textContent!.includes(
      "Staff will no longer be able to switch to this menu in Garden dining room · Evening.",
    ),
  ).toBe(losesStaff);
  expectLabelFits(el.shadowRoot!.querySelector("wt-combobox")!);
});

function expectLabelFits(picker: HTMLElement) {
  const text = picker.shadowRoot!.querySelector(".field-label-text")!;
  const label = text.parentElement!;
  const range = document.createRange();
  range.selectNodeContents(text);
  const lines = Array.from(range.getClientRects());
  const last = lines.at(-1)!;
  const star = label.querySelector(".required")!.getBoundingClientRect();
  expect(last.width).toBeGreaterThan(0);
  expect(star.top).toBeCloseTo(last.top, 0);
  expect(star.left - last.right).toBeCloseTo(4, 0);
  expect(
    Math.max(star.right, ...lines.map((line) => line.right)),
    text.textContent,
  ).toBeLessThanOrEqual(label.getBoundingClientRect().right);
}

class DeleteLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  readonly api = {
    getMenuDeleteImpact: vi.fn(async () => impact),
    deleteMenu: vi.fn(async () => {}),
  };
  deleted = false;
  override render() {
    return html`<dashboard-menu-delete-dialog
        .menu=${{ id: "winter", name: "Winter", kind: "menu" }}
        .api=${this.api}
        @menu-deleted=${() => {
          this.deleted = true;
        }}
      ></dashboard-menu-delete-dialog>
      ${this.leave.render({
        heading: t("unsaved.heading"),
        message: t("unsaved.message"),
        keepLabel: t("unsaved.keep"),
        discardLabel: t("unsaved.discard"),
      })}`;
  }
}
customElements.define("menu-delete-leave-test-app", DeleteLeaveApp);
afterEach(cleanupWidgets);

it.each(["allowed", "refused"] as const)(
  "requires a replacement through Delete (%s)",
  async (signIn) => {
    const locale = currentLocale();
    setLocale("en-GB");
    onTestFinished(() => setLocale(locale));
    const { el: app } = await mountWidget<DeleteLeaveApp>("menu-delete-leave-test-app", {});
    const form = app.shadowRoot!.querySelector("dashboard-menu-delete-dialog")!;
    const submit = () => confirmDelete(form);
    await vi.waitFor(() => expect(form.shadowRoot!.querySelector("wt-combobox")).not.toBeNull());
    expect(submit().disabled).toBe(true);
    const picker = form.shadowRoot!.querySelector("wt-combobox")!;
    expect(picker.search).toBe("auto");
    expect(picker.placeholder).toBe("Choose a menu");
    const defaultPicker = form.shadowRoot!.querySelector('wt-combobox[name="default-menu"]')!;
    const defaultNote = defaultPicker.nextElementSibling;
    expect(defaultNote?.textContent).toBe("New departments start with the venue default menu.");
    await expect.element(page.elementLocator(defaultNote!)).toBeVisible();
    await vi.waitFor(() =>
      expect(
        picker
          .shadowRoot!.querySelector('wt-icon[name="chevron-down"]')
          ?.shadowRoot?.querySelector("svg"),
      ).toBeTruthy(),
    );
    expect(shared(form).shadowRoot!.querySelector("[data-irreversible]")!.textContent).toBe(
      "This can't be undone.",
    );
    await expect
      .element(page.getByText("This menu has 3 products.", { exact: true }))
      .toBeVisible();
    form.shadowRoot!.querySelector('wt-combobox[name="default-menu"]')!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "spring" },
        bubbles: true,
        composed: true,
      }),
    );
    await form.updateComplete;
    await shared(form).updateComplete;
    expect(submit().disabled).toBe(true);
    picker.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "spring" }, bubbles: true, composed: true }),
    );
    await form.updateComplete;
    await shared(form).updateComplete;
    expect(submit().disabled).toBe(false);
    if (signIn === "refused") {
      const signInAgain = vi
        .fn<NonNullable<typeof form.permissionContinuation>["signIn"]>()
        .mockResolvedValue("stopped");
      form.permissionContinuation = {
        snapshot: () => ({ accountGeneration: 0, authenticated: true, permissions: [] }),
        subscribe: () => () => {},
        signIn: signInAgain,
        takeHandOver: () => undefined,
      };
      app.api.deleteMenu.mockRejectedValueOnce({
        code: "authorization.not_permitted",
        params: { permission: "venue.configure" },
      });
      await userEvent.click(page.elementLocator(submit().shadowRoot!.querySelector("button")!));
      const resume = page.getByRole("button", { name: t("permission_sign_in.heading") });
      await resume.click();
      await vi.waitFor(() => expect(signInAgain).toHaveBeenCalledOnce());
      expect(signInAgain).toHaveBeenCalledWith({
        permission: "venue.configure",
        title: "permission_sign_in.delete_menu",
        signal: expect.any(AbortSignal),
      });
      expect(signInAgain.mock.calls[0]![0].signal.aborted).toBe(false);
      await expect.element(resume).toBeVisible();
      expect(app.api.getMenuDeleteImpact).toHaveBeenCalledTimes(1);
      expect(submit().disabled).toBe(true);
      expect(app.deleted).toBe(false);
      return;
    }
    await userEvent.click(page.elementLocator(submit().shadowRoot!.querySelector("button")!));
    await vi.waitFor(() => expect(app.deleted).toBe(true));
    expect(app.api.deleteMenu).toHaveBeenLastCalledWith("winter", {
      replacements: { evening: "spring" },
      defaultMenuId: "spring",
    });
  },
);

it.each(["replace", "remove"] as const)(
  "explains when deleting a menu will %s a staff choice",
  async (effect) => {
    const locale = currentLocale();
    setLocale("en-GB");
    onTestFinished(() => setLocale(locale));
    const deleteMenu = vi.fn(async () => {});
    await mountWidget<HTMLElementTagNameMap["dashboard-menu-delete-dialog"]>(
      "dashboard-menu-delete-dialog",
      {
        menu: { id: "winter", name: "Winter", kind: "menu" },
        api: {
          deleteMenu,
          getMenuDeleteImpact: async (): Promise<MenuDeleteImpact> => ({
            ...impact,
            defaultChoices: null,
            periods: [
              {
                ...impact.periods[0]!,
                starting: false,
                removesStaffMenu: effect !== "replace",
                replacement: effect === "replace" ? "staff" : null,
                requiresSellable: effect === "replace",
              },
            ],
          }),
        },
      },
    );
    const confirm = page.getByRole("button", { name: "Delete", exact: true });
    if (effect === "replace") {
      await expect
        .element(page.getByRole("combobox", { name: "New staff menu for Dining · Evening" }))
        .toBeVisible();
      await expect.element(confirm).toBeDisabled();
      expect(deleteMenu).not.toHaveBeenCalled();
    } else {
      await expect
        .element(
          page.getByText(
            "Staff will no longer be able to switch to this menu in Dining · Evening.",
          ),
        )
        .toBeVisible();
      await confirm.click();
      expect(deleteMenu).toHaveBeenCalledExactlyOnceWith("winter", { replacements: {} });
    }
  },
);

it.each([false, true])(
  "explains a missing replacement (must be published: %s)",
  async (requiresSellable) => {
    const deleteMenu = vi.fn();
    const { el: form } = await mountWidget<HTMLElementTagNameMap["dashboard-menu-delete-dialog"]>(
      "dashboard-menu-delete-dialog",
      {
        menu: { id: "winter", name: "Winter", kind: "menu" },
        api: {
          deleteMenu,
          getMenuDeleteImpact: async () => ({
            ...impact,
            defaultChoices: null,
            productCount: 0,
            periods: [{ ...impact.periods[0]!, choices: [], requiresSellable }],
          }),
        },
      },
    );
    await vi.waitFor(() =>
      expect(form.shadowRoot!.textContent).toMatch(
        requiresSellable
          ? /No other full menu is published for Dining · Evening|No hay otra carta completa publicada para Dining · Evening/
          : /No replacement is available for Dining · Evening|No hay otra carta disponible para Dining · Evening/,
      ),
    );
    await expect.poll(() => confirmDelete(form).disabled).toBe(true);
    expect(deleteMenu).not.toHaveBeenCalled();
  },
);

it.each([
  ["menu", "menus.delete_dependant"],
  ["set_menu", "menus.delete_set_menu_dependant"],
] as const)("uses the Spanish dependant warning for %s", async (kind, message) => {
  const locale = currentLocale();
  setLocale("es-ES");
  onTestFinished(() => setLocale(locale));
  const wording = fill(message, { name: "Spring" });
  const { el: form } = await mountWidget<HTMLElementTagNameMap["dashboard-menu-delete-dialog"]>(
    "dashboard-menu-delete-dialog",
    {
      menu: { id: "winter", name: "Winter", kind },
      api: {
        deleteMenu: vi.fn(),
        getMenuDeleteImpact: async () => ({
          productCount: 3,
          periods: [],
          dependants: [{ id: "spring", name: "Spring" }],
          defaultChoices: null,
        }),
      },
    },
  );
  const changes = () => shared(form).shadowRoot!.querySelector('[data-group="ends"]');
  await vi.waitFor(() => expect(changes()?.querySelector("li")?.textContent).toBe(wording));
  expect(changes()!.querySelector("h3")?.textContent).toBe(t("action.delete_changes"));
  await expect.element(page.elementLocator(changes()!.querySelector("li")!)).toBeVisible();
});

it.each(["cancel", "escape"] as const)("discards the staged choice on %s", async (reason) => {
  const { el: app } = await mountWidget<DeleteLeaveApp>("menu-delete-leave-test-app", {});
  const form = app.shadowRoot!.querySelector("dashboard-menu-delete-dialog")!;
  await vi.waitFor(() => expect(form.shadowRoot!.querySelector("wt-combobox")).not.toBeNull());
  form.shadowRoot!.querySelector("wt-combobox")!.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: "spring" },
      bubbles: true,
      composed: true,
    }),
  );
  const modal = shared(form).shadowRoot!.querySelector("wt-modal")!;
  const close = new Promise<void>((resolve) =>
    form.addEventListener("menu-delete-close", () => resolve(), { once: true }),
  );
  const closing = modal.requestClose(reason);
  if (reason === "escape")
    await userEvent.click(page.getByRole("button", { name: t("unsaved.discard") }));
  await closing;
  await close;
  expect(app.api.deleteMenu).not.toHaveBeenCalled();
});

it.each(["en-GB", "es-ES"] as const)("asks for confirmation by name in %s", async (locale) => {
  const previous = currentLocale();
  setLocale(locale);
  onTestFinished(() => setLocale(previous));
  await mountWidget<DeleteLeaveApp>("menu-delete-leave-test-app", {});
  const title = fill("menus.delete_heading", { name: "Winter" });
  expect(title).toMatch(/Winter\?$/);
  await expect.element(page.getByRole("dialog", { name: title })).toBeVisible();
});

it("shows both replacement labels in Spanish at phone width", async () => {
  const previous = currentLocale();
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  setLocale("es-ES");
  onTestFinished(async () => {
    setLocale(previous);
    await page.viewport(viewport.width, viewport.height);
  });
  await page.viewport(390, 800);
  const { el } = await mountWidget<DeleteLeaveApp>("menu-delete-leave-test-app", {});
  const form = el.shadowRoot!.querySelector("dashboard-menu-delete-dialog")!;
  await expect.poll(() => form.shadowRoot!.querySelectorAll("wt-combobox").length).toBe(2);
  for (const picker of form.shadowRoot!.querySelectorAll("wt-combobox")) {
    await picker.updateComplete;
    expectLabelFits(picker);
  }
});
