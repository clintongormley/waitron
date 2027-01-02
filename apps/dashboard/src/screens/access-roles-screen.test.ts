import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { EMPTY_REQUIRED, registerIcons, setHelpMode } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import type { AccessRole } from "../api/staff-api.js";
import { DASHBOARD_ICONS } from "../icons.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import { CODE_MESSAGES } from "../i18n/codes.js";
import {
  catalanUsersAndAccessRoles,
  valencianUsersAndAccessRoles,
} from "../i18n/strings/users-and-access-roles.js";
import { PERMISSION_TEXT } from "../i18n/permissions.js";
import { deferred } from "../testing/backup-settings-evidence-fixture.js";
import { customPersonalRole } from "../testing/access-role-fixture.js";
import { cleanupWidgets, expectHintUnderLabel, mountWidget } from "../widgets/test-helpers.js";
import type { AccessRolesScreen } from "./access-roles-screen.js";
import "./access-roles-screen.js";

registerIcons(DASHBOARD_ICONS);
it.each(["en-GB", "es-ES"])("offers permission help and guide links (%s)", async (locale) => {
  const permissions = Object.keys(PERMISSION_TEXT);
  const discountLabels =
    locale === "es-ES"
      ? ["Aplicar descuentos", "Aprobar descuentos", "Gestionar descuentos"]
      : ["Apply discounts", "Approve discounts", "Manage discounts"];
  const { el } = await mount(
    {
      listAccessRoles: vi
        .fn()
        .mockResolvedValue([roles[0], { ...roles[1], permissions }, roles[2]]),
    },
    [...permissions, "venue.view"],
    locale,
  );
  q(el, "create").click();
  await el.updateComplete;
  expect(q(el, "permission-cash.drawer")).toBeNull();
  expect
    .soft(
      ["apply", "approve", "manage"].map((action) =>
        q(el, `permission-adjustment.${action}`).getAttribute("label"),
      ),
    )
    .toEqual(discountLabels);
  for (const [permission, text] of Object.entries(PERMISSION_TEXT)) {
    const help = q(el, `permission-${permission}`).parentElement!.querySelector("wt-help-tooltip");
    expect(help, permission).not.toBeNull();
    expect(help!.getAttribute("mode")).toBe("help-mode");
    expect(help!.textContent).toContain(t(text.help!));
    if (locale === "en-GB" && permission === "adjustment.manage") {
      expect(help!.textContent).toContain(
        "Set the cancel reasons, and the discount reasons and their limits, in Cancellations and discounts.",
      );
    }
    await help!.updateComplete;
    const guide = help!.shadowRoot!.querySelector<HTMLAnchorElement>("a");
    expect(guide?.getAttribute("href")).toBe(
      `/help/${locale === "es-ES" ? "es" : "en"}/staff#access-roles`,
    );
    expect(guide?.textContent?.trim()).toBe(
      locale === "es-ES" ? es["access_roles.title"] : "Access roles",
    );
  }
  const help = el.shadowRoot!.querySelector("wt-help-tooltip")!;
  expect(getComputedStyle(help).display).toBe("none");
  setHelpMode(true);
  await help.updateComplete;
  expect(getComputedStyle(help).display).not.toBe("none");
  help.shadowRoot!.querySelector("button")!.click();
  await expect.poll(() => help.shadowRoot!.querySelector(":popover-open")).not.toBeNull();
  expect((q(el, "permission-payment.take") as HTMLElementTagNameMap["wt-switch"]).checked).toBe(
    false,
  );
});
it.each([390, 1440])("marks the clashing built-in role with a badge at %i px", async (width) => {
  await atWidth(width);
  const { el } = await mount(
    { listAccessRoles: vi.fn().mockResolvedValue([roles[0], roles[1], customPersonalRole]) },
    grants,
    "ca-ES",
  );
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  const phone = width === 390;
  await expect.poll(() => table.hasAttribute("phone-rows")).toBe(phone);
  const root = table.shadowRoot!;
  const row = root.querySelector('[data-row-key="staff"]')!;
  const title = row.querySelector(phone ? '[part="phone-row-title"]' : '[part="name"]');
  const badge = row.querySelector("wt-lozenge");
  expect(badge?.textContent?.trim()).toBe("Integrat");
  expect(badge?.getAttribute("tone")).toBe("neutral");
  expect(title?.textContent?.trim()).toBe("Personal");
  const badgeBox = badge!.getBoundingClientRect();
  const titleBox = title!.getBoundingClientRect();
  if (phone) {
    expect(badgeBox.top).toBeGreaterThan(titleBox.top);
    expect(badgeBox.left).toBe(titleBox.left);
    expect(badge?.parentElement?.textContent).toMatch(/Integrat\s*·\s*Persones:\s*3/);
  } else {
    const cell = title!.closest("td");
    expect(badge!.closest("td")).toBe(cell);
    expect(cell!.textContent?.replace(/\s+/g, " ").trim()).toBe("Personal Integrat");
    expect(badgeBox.left).toBeGreaterThan(titleBox.right);
    expect(badgeBox.top).toBeLessThan(titleBox.bottom);
  }
  expect(root.querySelector('[data-row-key="custom-personal"] wt-lozenge')).toBeNull();
  expect(root.querySelector('[data-row-key="admin"] wt-lozenge')).toBeNull();
  expect(row.querySelector(".row-activate")?.getAttribute("aria-label")).toContain(
    "Personal (integrat)",
  );
  await edit(el, "staff");
  expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe("Personal (integrat)");
});

it.each([
  ["eu-ES", "Txostenak eta zergak", "Ikusi Zerga Agentziarentzako fakturak"],
  ["en-GB", "Reports and tax", "See invoices for the tax office"],
  ["es-ES", es["access_roles.reports"], es["permission.invoice.inspect"]],
])("lists invoice.inspect under reports with its label (%s)", async (locale, area, label) => {
  await atWidth(1280);
  const { el } = await mount(
    {
      listAccessRoles: vi
        .fn()
        .mockResolvedValue([roles[0], { ...roles[1], permissions: ["invoice.inspect"] }, roles[2]]),
    },
    ["person.admin", "invoice.inspect"],
    locale,
  );
  q(el, "create").click();
  await el.updateComplete;
  const toggle = q(el, "permission-invoice.inspect");
  expect(toggle.getAttribute("label")).toBe(label);
  expect(toggle.closest("section")!.getAttribute("aria-label")).toBe(area);
});
async function atWidth(width: number) {
  const previous = [window.innerWidth, window.innerHeight] as const;
  await page.viewport(width, 844);
  onTestFinished(() => page.viewport(...previous));
}
it.each([390, 1440])("heads the list with the shared title spacing at %i px", async (width) => {
  await atWidth(width);
  const { el } = await mount({}, [...grants, "venue.view"]);
  const box = (selector: string) => el.shadowRoot!.querySelector(selector)!.getBoundingClientRect();
  const top = el.getBoundingClientRect().top;
  const heading = box(".heading");
  expect(heading.top).toBe(top);
  expect(Math.min(box(".heading > h1").top, q(el, "create").getBoundingClientRect().top)).toBe(top);
  expect(heading.bottom).toBe(q(el, "create").getBoundingClientRect().bottom);
  expect([...el.shadowRoot!.querySelectorAll(".actions > wt-button")]).toEqual([q(el, "create")]);
  expect(box("wt-data-table").top - heading.bottom).toBe(16);
});
it("keeps the role editor's buttons and title spaced apart", async () => {
  const { el } = await mount();
  await edit(el, "accounts");
  const toolbar = el.shadowRoot!.querySelector(".toolbar")!;
  const title = el.shadowRoot!.querySelector("h1")!;
  expect(q(el, "reload")).toBeNull();
  const tools = ["back", "copy", "delete"].map((id) => q(el, id));
  expect([...toolbar.children]).toEqual(tools);
  let left = toolbar.getBoundingClientRect().left;
  for (const tool of tools) {
    const box = tool.getBoundingClientRect();
    expect(box.left).toBeCloseTo(left, 0);
    left = box.right + 8;
  }
  expect(getComputedStyle(toolbar).marginBlockStart).toBe("16px");
  expect(toolbar.getBoundingClientRect().top - title.getBoundingClientRect().bottom).toBe(16);
  expect(getComputedStyle(title).marginBlockEnd).toBe("16px");
});
it("stacks every role tool at full width only while the whole row cannot fit", async () => {
  const { el } = await mount();
  await edit(el, "accounts");
  const row = el.shadowRoot!.querySelector<HTMLElement>(".toolbar")!;
  const boxes = () => [...row.children].map((tool) => tool.getBoundingClientRect());
  row.style.width = "240px";
  await vi.waitFor(() => expect(boxes().map((box) => box.width)).toEqual([240, 240, 240]));
  const [back, copy, remove] = boxes();
  expect(copy!.top).toBeGreaterThan(back!.bottom);
  expect(remove!.top).toBeGreaterThan(copy!.bottom);
  row.style.width = "500px";
  await vi.waitFor(() => expect(new Set(boxes().map((box) => box.top)).size).toBe(1));
});
it("does not offer Staff roles when the viewer cannot open it", async () => {
  const { el } = await mount({}, ["person.admin"]);
  expect(el.shadowRoot!.querySelector('a[href="/staff-roles"]')).toBeNull();
});
it.each(["venue.view", "schedule.manage"])(
  "omits the Staff roles introduction even with %s",
  async (permission) => {
    const { el } = await mount({}, ["person.admin", permission]);
    expect(el.shadowRoot!.querySelector('a[href="/staff-roles"]')).toBeNull();
  },
);
const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
  setHelpMode(false);
});
const grants = ["payment.take", "report.view", "person.admin", "node.manage", "future.inspect"];
const roles: AccessRole[] = [
  { id: "staff", builtInKey: "staff", name: null, permissions: ["payment.take"], holderCount: 3 },
  { id: "admin", builtInKey: "admin", name: null, permissions: grants, holderCount: 1 },
  {
    id: "accounts",
    builtInKey: null,
    name: "Accountant",
    permissions: ["report.view"],
    holderCount: 2,
  },
];
function api(overrides: Partial<DashboardApi> = {}) {
  return {
    listAccessRoles: vi.fn().mockResolvedValue(roles),
    ...overrides,
  } as unknown as DashboardApi;
}
function q(el: AccessRolesScreen, id: string) {
  return el.shadowRoot!.querySelector<HTMLElement>(`[data-test="${id}"]`)!;
}
const deleteDialog = (el: AccessRolesScreen) => el.shadowRoot!.querySelector("wt-delete-dialog")!;
const inDelete = (el: AccessRolesScreen, id: string) =>
  deleteDialog(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    `[data-test="${id}"]`,
  )!;
const deleteSummary = (el: AccessRolesScreen) =>
  deleteDialog(el).shadowRoot!.querySelector(".summary")!.textContent;
async function askToDelete(el: AccessRolesScreen): Promise<void> {
  q(el, "delete").click();
  await el.updateComplete;
  await deleteDialog(el).updateComplete;
  expect(deleteDialog(el).open).toBe(true);
}
function change(el: AccessRolesScreen, id: string, value: string | boolean) {
  q(el, id).dispatchEvent(
    new CustomEvent("wt-change", {
      detail: typeof value === "boolean" ? { checked: value } : { value },
    }),
  );
}
async function mount(
  overrides: Partial<DashboardApi> = {},
  permissions = grants,
  locale = "en-GB",
) {
  setLocale(locale);
  const { el, host } = await mountWidget<AccessRolesScreen>("dashboard-access-roles-screen", {
    api: api(overrides),
    viewerPermissions: permissions,
  });
  await expect.poll(() => el.shadowRoot!.querySelector("wt-data-table")?.rows.length).toBe(3);
  return { el, host };
}
async function edit(el: AccessRolesScreen, id: string) {
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  table.rowClick!(
    roles.find((r) => r.id === id)!,
    table.shadowRoot!.querySelector<HTMLElement>(`tr[data-row-key="${id}"] .row-activate`)!,
  );
  await el.updateComplete;
}
it.each([
  ["ca-ES", catalanUsersAndAccessRoles["access_roles.add"]],
  ["ca-ES-valencia", valencianUsersAndAccessRoles["access_roles.add"]],
] as const)(
  "shows access role permissions and an unavailable permission in %s",
  async (locale, add) => {
    const { el } = await mount(
      { createAccessRole: vi.fn().mockRejectedValue({ code: "role.permission_unknown" }) },
      grants,
      locale,
    );
    expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe(
      catalanUsersAndAccessRoles["access_roles.title"],
    );
    await page.getByRole("button", { name: add }).click();
    expect(q(el, "permission-payment.take").getAttribute("label")).toBe(
      catalanUsersAndAccessRoles["permission.payment.take"],
    );
    change(el, "role-name", "Accounts");
    await el.updateComplete;
    q(el, "save").click();
    await expect
      .element(page.getByText(CODE_MESSAGES["role.permission_unknown"]![locale]!))
      .toBeVisible();
  },
);
it.each(["ca-ES", "ca-ES-valencia"])("asks to delete a role in Catalan in %s", async (locale) => {
  const { el } = await mount({}, grants, locale);
  await edit(el, "accounts");
  await askToDelete(el);
  expect(deleteDialog(el).shadowRoot!.querySelector("wt-modal")!.heading).toBe(
    "Vols eliminar Accountant?",
  );
  expect(deleteSummary(el)).toBe("2 persones tenen el rol Accountant. Si l’elimines, el perdran.");
});

it("links the Accountants row and its Edit action to the same saved role", async () => {
  const { el } = await mount();
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  const row = () => table.shadowRoot!.querySelector('[data-row-key="accounts"]');
  await expect
    .poll(() => row()?.querySelector(".row-activate")?.getAttribute("href"))
    .toBe("/access-roles/role/accounts");
  expect(
    row()!
      .querySelector('wt-row-actions a[href="/access-roles/role/accounts"]')
      ?.textContent?.trim(),
  ).toBe(t("action.edit"));
});

it("creates a role with the selected permissions, then closes before a failed refresh", async () => {
  const create = vi.fn().mockResolvedValue({ id: "new" });
  const list = vi
    .fn()
    .mockResolvedValueOnce(roles)
    .mockRejectedValue({ code: "management.failed" });
  const { el } = await mount({ createAccessRole: create, listAccessRoles: list });
  q(el, "create").click();
  await el.updateComplete;
  expect((q(el, "save") as HTMLElementTagNameMap["wt-button"]).disabled).toBe(true);
  change(el, "role-name", "Accounts");
  change(el, "permission-payment.take", true);
  change(el, "permission-report.view", true);
  await el.updateComplete;
  q(el, "save").click();
  await expect
    .poll(() => create.mock.calls)
    .toEqual([[{ name: "Accounts", permissions: ["payment.take", "report.view"] }]]);
  await expect.poll(() => q(el, "editor")).toBeNull();
  await expect
    .poll(() => tablePanel(el)?.querySelector("[role=alert]")?.textContent?.trim())
    .toBe(t("access_roles.load_error"));
});
it("lists View reports before Export reports even when the box sends Export first", async () => {
  const { el } = await mount({
    listAccessRoles: vi
      .fn()
      .mockResolvedValue([
        roles[0],
        { ...roles[1], permissions: ["report.export", "report.view"] },
        roles[2],
      ]),
  });
  q(el, "create").click();
  await el.updateComplete;
  expect(
    [...el.shadowRoot!.querySelectorAll("wt-switch")].map((sw) => sw.getAttribute("label")),
  ).toEqual(["View reports", "Export reports"]);
});
it("shows labelled areas, disables unheld permissions and falls back to the module ID", async () => {
  await atWidth(1280);
  const { el } = await mount({}, ["payment.take", "person.admin"]);
  q(el, "create").click();
  await el.updateComplete;
  const sw = q(el, "permission-node.manage") as HTMLElementTagNameMap["wt-switch"];
  await sw.updateComplete;
  expect(sw.shadowRoot!.querySelector("input")!.disabled).toBe(true);
  expect((q(el, "permission-payment.take") as HTMLElementTagNameMap["wt-switch"]).disabled).toBe(
    false,
  );
  expect(q(el, "permission-payment.take").getAttribute("label")).toBe("Take payments");
  expect(q(el, "permission-future.inspect").getAttribute("label")).toBe("future.inspect");
  expect(
    q(el, "permission-future.inspect").closest("section")!.querySelector("h2")!.textContent,
  ).toBe("Venue and system");
  expect([...el.shadowRoot!.querySelectorAll("h2")].map((h) => h.textContent)).toEqual([
    "Sales",
    "Reports and tax",
    "People and rota",
    "Venue and system",
  ]);
});
it("locks every Admin permission and hides built-in rename and delete", async () => {
  const { el } = await mount();
  await edit(el, "admin");
  const switches = [...el.shadowRoot!.querySelectorAll("wt-switch")];
  expect(switches).toHaveLength(5);
  for (const sw of switches) {
    await sw.updateComplete;
    const input = sw.shadowRoot!.querySelector("input")!;
    expect(input.checked).toBe(true);
    expect(input.disabled).toBe(true);
  }
  expect(q(el, "role-name")).toBeNull();
  expect(q(el, "save")).toBeNull();
  expect(el.shadowRoot!.textContent).toContain("Admin always has every permission.");
  expect(q(el, "delete")).toBeNull();
});
it("copies the source ticks with a new name in one confirmation", async () => {
  const create = vi.fn().mockResolvedValue({ id: "copy" });
  const { el } = await mount({ createAccessRole: create });
  await edit(el, "accounts");
  q(el, "copy").click();
  await el.updateComplete;
  const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
  await dialog.updateComplete;
  expect(create).not.toHaveBeenCalled();
  change(el, "copy-name", "Bookkeeper");
  await el.updateComplete;
  q(el, "copy-confirm").click();
  await expect
    .poll(() => create.mock.calls)
    .toEqual([[{ name: "Bookkeeper", permissions: ["report.view"], copiedFrom: "accounts" }]]);
  await expect.poll(() => el.shadowRoot!.querySelector("wt-dialog")).toBeNull();
  expect(q(el, "editor")).not.toBeNull();
  expect(q(el, "editor").querySelector("h1")!.textContent).toBe("Accountant");
});
it("names the role and the affected people in the shared delete dialog", async () => {
  const remove = vi.fn().mockResolvedValue({ removedFrom: 2 });
  const { el } = await mount({ deleteAccessRole: remove });
  await edit(el, "accounts");
  await askToDelete(el);
  expect(el.shadowRoot!.querySelector("wt-dialog")).toBeNull();
  expect(deleteDialog(el).shadowRoot!.querySelector("wt-modal")!.heading).toBe(
    "Delete Accountant?",
  );
  expect(deleteSummary(el)).toBe("2 people hold Accountant. Deleting it takes it away from them.");
  expect(deleteDialog(el).shadowRoot!.querySelector("[data-irreversible]")!.textContent).toBe(
    "This can't be undone.",
  );
  expect(inDelete(el, "delete-cancel").textContent!.trim()).toBe("Cancel");
  expect(inDelete(el, "delete-confirm").textContent!.trim()).toBe("Delete");
  expect(remove).not.toHaveBeenCalled();
  inDelete(el, "delete-confirm").click();
  await expect.poll(() => remove.mock.calls).toEqual([["accounts"]]);
  await expect.poll(() => q(el, "editor")).toBeNull();
  expect(deleteDialog(el).open).toBe(false);
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(q(el, "create"));
});
it("leaves focus where the person moved it while the delete's reload ran", async () => {
  const remove = vi.fn().mockResolvedValue({ removedFrom: 2 });
  const { el } = await mount({ deleteAccessRole: remove });
  await edit(el, "accounts");
  await askToDelete(el);
  let reloaded!: () => void;
  let reloadAsked!: () => void;
  const reloading = new Promise<void>((resolve) => (reloadAsked = resolve));
  vi.mocked(el.api.listAccessRoles).mockImplementation(() => {
    reloadAsked();
    return new Promise((resolve) => {
      reloaded = () => resolve(roles.filter((role) => role.id !== "accounts"));
    });
  });
  inDelete(el, "delete-confirm").click();
  await reloading;
  await expect.poll(() => q(el, "editor")).toBeNull();
  const elsewhere = document.createElement("button");
  document.body.append(elsewhere);
  onTestFinished(() => elsewhere.remove());
  elsewhere.focus();
  reloaded();
  await expect.poll(() => el.shadowRoot!.querySelector("wt-data-table")?.rows.length).toBe(2);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(document.activeElement).toBe(elsewhere);
});
it("sends nothing when the delete dialog's Cancel is pressed", async () => {
  const remove = vi.fn().mockResolvedValue({ removedFrom: 2 });
  const { el } = await mount({ deleteAccessRole: remove });
  await edit(el, "accounts");
  await askToDelete(el);
  inDelete(el, "delete-cancel").click();
  await el.updateComplete;
  expect(deleteDialog(el).open).toBe(false);
  expect(remove).not.toHaveBeenCalled();
  expect(q(el, "editor")).not.toBeNull();
});
it.each(["Cancel", "Escape"] as const)(
  "returns focus to the editor's Delete after %s on a delete question asked from the editor",
  async (exit) => {
    const { el } = await mount();
    await edit(el, "accounts");
    await userEvent.click(q(el, "delete"));
    await expect.poll(() => deleteDialog(el).open).toBe(true);
    await deleteDialog(el).updateComplete;
    if (exit === "Cancel") await userEvent.click(inDelete(el, "delete-cancel"));
    else await userEvent.keyboard("{Escape}");
    await expect.poll(() => deleteDialog(el).open).toBe(false);
    await el.updateComplete;
    expect(q(el, "editor")).not.toBeNull();
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(q(el, "delete"));
  },
);
it("shows the delete as running until the server answers", async () => {
  let finish!: () => void;
  const remove = vi.fn(
    () =>
      new Promise<{ removedFrom: number }>((resolve) => {
        finish = () => resolve({ removedFrom: 2 });
      }),
  );
  const { el } = await mount({ deleteAccessRole: remove });
  await edit(el, "accounts");
  await askToDelete(el);
  inDelete(el, "delete-confirm").click();
  await el.updateComplete;
  await deleteDialog(el).updateComplete;
  expect(deleteDialog(el).submitting).toBe(true);
  expect(inDelete(el, "delete-confirm").loading).toBe(true);
  expect(inDelete(el, "delete-cancel").disabled).toBe(true);
  inDelete(el, "delete-confirm").click();
  finish();
  await expect.poll(() => q(el, "editor")).toBeNull();
  expect(remove).toHaveBeenCalledOnce();
});
const accountant = roles[2]!;
it.each([
  ["its holder count changes", { ...accountant, holderCount: 3 }, "Accountant", "3 people"],
  ["its name changes", { ...accountant, name: "Bookkeeper" }, "Bookkeeper", "2 people"],
])(
  "closes the delete question when a refresh shows %s, and asks afresh",
  async (_change, refreshed, name, count) => {
    const liveData = new LiveData();
    const remove = vi.fn().mockResolvedValue({ removedFrom: 2 });
    const { el } = await mount({ deleteAccessRole: remove, liveData });
    await edit(el, "accounts");
    await askToDelete(el);
    vi.mocked(el.api.listAccessRoles).mockResolvedValue([roles[0]!, roles[1]!, refreshed]);
    liveData.invalidate([{ type: "roles", id: "accounts" }]);
    await expect.poll(() => deleteDialog(el).open).toBe(false);
    expect(remove).not.toHaveBeenCalled();
    expect(q(el, "editor").querySelector("h1")!.textContent).toBe(name);
    await askToDelete(el);
    expect(deleteDialog(el).shadowRoot!.querySelector("wt-modal")!.heading).toBe(`Delete ${name}?`);
    expect(deleteSummary(el)).toBe(`${count} hold ${name}. Deleting it takes it away from them.`);
  },
);
it("closes the delete question and the editor when a refresh shows the role gone", async () => {
  const liveData = new LiveData();
  const remove = vi.fn().mockResolvedValue({ removedFrom: 2 });
  const { el } = await mount({ deleteAccessRole: remove, liveData });
  await edit(el, "accounts");
  await askToDelete(el);
  vi.mocked(el.api.listAccessRoles).mockResolvedValue([roles[0]!, roles[1]!]);
  liveData.invalidate([{ type: "roles", id: "accounts" }]);
  await expect.poll(() => deleteDialog(el).open).toBe(false);
  expect(q(el, "editor")).toBeNull();
  expect(remove).not.toHaveBeenCalled();
});
it("closes a delete question asked from the list when a refresh changes its role", async () => {
  const liveData = new LiveData();
  const { el } = await mount({ liveData });
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  table
    .shadowRoot!.querySelector(`tr[data-row-key="accounts"]`)!
    .querySelector<HTMLElement>("wt-button[icon=menu-delete]")!
    .click();
  await el.updateComplete;
  expect(deleteDialog(el).open).toBe(true);
  vi.mocked(el.api.listAccessRoles).mockResolvedValue([
    roles[0]!,
    roles[1]!,
    { ...accountant, holderCount: 5 },
  ]);
  liveData.invalidate([{ type: "roles", id: "accounts" }]);
  await expect.poll(() => deleteDialog(el).open).toBe(false);
  expect(q(el, "editor")).toBeNull();
});
it("keeps the delete question open through a refresh that leaves its role as asked", async () => {
  const liveData = new LiveData();
  const remove = vi.fn().mockResolvedValue({ removedFrom: 2 });
  const { el } = await mount({ deleteAccessRole: remove, liveData });
  await edit(el, "accounts");
  await askToDelete(el);
  vi.mocked(el.api.listAccessRoles).mockResolvedValue([
    { ...roles[0]!, holderCount: 4 },
    roles[1]!,
    { ...accountant, permissions: ["report.view", "payment.take"] },
  ]);
  liveData.invalidate([{ type: "roles", id: "accounts" }]);
  await expect.poll(() => vi.mocked(el.api.listAccessRoles).mock.calls.length).toBe(2);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  expect(deleteDialog(el).open).toBe(true);
  inDelete(el, "delete-confirm").click();
  await expect.poll(() => remove.mock.calls).toEqual([["accounts"]]);
});
function confirmClosedDelete(el: AccessRolesScreen): void {
  deleteDialog(el).dispatchEvent(
    new CustomEvent("wt-delete-confirm", {
      detail: { id: "accounts" },
      bubbles: true,
      composed: true,
    }),
  );
}
const pageError = (el: AccessRolesScreen) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
    'wt-data-table [slot="row-refusal"] wt-banner',
  )?.message ?? null;
it("closes the delete question and says the refusal in the editor when its delete is refused after a refresh changed its role", async () => {
  let refuse!: () => void;
  const liveData = new LiveData();
  const remove = vi.fn(
    () =>
      new Promise<{ removedFrom: number }>((_resolve, reject) => {
        refuse = () => reject({ code: "role.changed" });
      }),
  );
  const { el } = await mount({ deleteAccessRole: remove, liveData });
  await edit(el, "accounts");
  await askToDelete(el);
  inDelete(el, "delete-confirm").click();
  await expect.poll(() => remove.mock.calls.length).toBe(1);
  vi.mocked(el.api.listAccessRoles).mockResolvedValue([
    roles[0]!,
    roles[1]!,
    { ...accountant, holderCount: 3 },
  ]);
  liveData.invalidate([{ type: "roles", id: "accounts" }]);
  await expect.poll(() => vi.mocked(el.api.listAccessRoles).mock.calls.length).toBe(2);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  expect(deleteDialog(el).open).toBe(true);
  refuse();
  await expect.poll(() => deleteDialog(el).open).toBe(false);
  expect(q(el, "editor")).not.toBeNull();
  await expect
    .poll(() => q(el, "form-actions").getAttribute("error"))
    .toBe(CODE_MESSAGES["role.changed"]!.en);
  expect(pageError(el)).toBeNull();
  confirmClosedDelete(el);
  await el.updateComplete;
  expect(remove).toHaveBeenCalledOnce();
});
it.each([
  ["asked from the list, and its role changed", "list", { ...accountant, holderCount: 3 }],
  ["its role is gone", "editor", null],
] as const)(
  "closes the delete question and says the refusal on the page when its delete is refused after a refresh: %s",
  async (_case, from, refreshed) => {
    let refuse!: () => void;
    const liveData = new LiveData();
    const remove = vi.fn(
      () =>
        new Promise<{ removedFrom: number }>((_resolve, reject) => {
          refuse = () => reject({ code: "role.changed" });
        }),
    );
    const { el } = await mount({ deleteAccessRole: remove, liveData });
    if (from === "list") {
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      await table.updateComplete;
      table
        .shadowRoot!.querySelector(`tr[data-row-key="accounts"]`)!
        .querySelector<HTMLElement>("wt-button[icon=menu-delete]")!
        .click();
      await el.updateComplete;
      expect(deleteDialog(el).open).toBe(true);
    } else {
      await edit(el, "accounts");
      await askToDelete(el);
    }
    inDelete(el, "delete-confirm").click();
    await expect.poll(() => remove.mock.calls.length).toBe(1);
    vi.mocked(el.api.listAccessRoles).mockResolvedValue(
      refreshed ? [roles[0]!, roles[1]!, refreshed] : [roles[0]!, roles[1]!],
    );
    liveData.invalidate([{ type: "roles", id: "accounts" }]);
    await expect.poll(() => vi.mocked(el.api.listAccessRoles).mock.calls.length).toBe(2);
    refuse();
    await expect.poll(() => deleteDialog(el).open).toBe(false);
    expect(q(el, "editor")).toBeNull();
    await expect.poll(() => pageError(el)).toBe(CODE_MESSAGES["role.changed"]!.en);
    confirmClosedDelete(el);
    await el.updateComplete;
    expect(remove).toHaveBeenCalledOnce();
    if (refreshed) {
      await edit(el, "accounts");
      expect(pageError(el)).toBeNull();
    } else {
      el.shadowRoot!.querySelector("[slot=row-refusal] wt-banner")!.dispatchEvent(
        new CustomEvent("wt-close"),
      );
      await expect.poll(() => pageError(el)).toBeNull();
    }
  },
);
it("asks with the holder count the list shows when Delete is pressed, not when the editor opened", async () => {
  const liveData = new LiveData();
  const { el } = await mount({ liveData });
  await edit(el, "accounts");
  vi.mocked(el.api.listAccessRoles).mockResolvedValue([
    roles[0]!,
    roles[1]!,
    { ...accountant, holderCount: 5 },
  ]);
  liveData.invalidate([{ type: "roles", id: "accounts" }]);
  await expect.poll(() => vi.mocked(el.api.listAccessRoles).mock.calls.length).toBe(2);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  await askToDelete(el);
  expect(deleteSummary(el)).toBe("5 people hold Accountant. Deleting it takes it away from them.");
});
it.each([
  ["its holder count changes", [roles[0]!, roles[1]!, { ...accountant, holderCount: 3 }], "delete"],
  ["its role is gone", [roles[0]!, roles[1]!], "create"],
])(
  "hands focus to a control on the screen when a refresh closes the delete question because %s",
  async (_change, refreshed, control) => {
    const liveData = new LiveData();
    const { el } = await mount({ liveData });
    await edit(el, "accounts");
    await userEvent.click(q(el, "delete"));
    await expect.poll(() => deleteDialog(el).open).toBe(true);
    vi.mocked(el.api.listAccessRoles).mockResolvedValue(refreshed);
    liveData.invalidate([{ type: "roles", id: "accounts" }]);
    await expect.poll(() => deleteDialog(el).open).toBe(false);
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(q(el, control));
  },
);
it("shows a refused delete inside the dialog, which stays open", async () => {
  const remove = vi.fn().mockRejectedValue({ code: "role.changed" });
  const { el } = await mount({ deleteAccessRole: remove });
  await edit(el, "accounts");
  await askToDelete(el);
  inDelete(el, "delete-confirm").click();
  await expect
    .poll(() => deleteDialog(el).shadowRoot!.querySelector("wt-form-actions")!.error)
    .toBeTruthy();
  expect(deleteDialog(el).open).toBe(true);
  expect(q(el, "editor")).not.toBeNull();
  await deleteDialog(el).updateComplete;
  expect(inDelete(el, "delete-confirm").disabled).toBe(false);
});
it("keeps a refused permission draft and the original expected snapshot", async () => {
  const save = vi.fn().mockRejectedValue({ code: "role.changed" });
  const { el } = await mount({ setAccessRolePermissions: save });
  await edit(el, "accounts");
  change(el, "permission-payment.take", true);
  await el.updateComplete;
  q(el, "save").click();
  await expect
    .poll(() => save.mock.calls)
    .toEqual([["accounts", ["payment.take", "report.view"], ["report.view"]]]);
  await expect.poll(() => q(el, "form-actions")?.getAttribute("error")).toBeTruthy();
  const sw = q(el, "permission-payment.take") as HTMLElementTagNameMap["wt-switch"];
  await sw.updateComplete;
  expect(sw.shadowRoot!.querySelector("input")!.checked).toBe(true);
  expect((q(el, "save") as HTMLElementTagNameMap["wt-button"]).disabled).toBe(false);
});
it("retains a successful rename when the permission write is refused", async () => {
  const rename = vi.fn().mockResolvedValue(undefined);
  const pending = deferred<void>();
  const save = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(undefined);
  const { el } = await mount({ renameAccessRole: rename, setAccessRolePermissions: save });
  await edit(el, "accounts");
  change(el, "role-name", "Books");
  change(el, "permission-payment.take", true);
  await el.updateComplete;
  q(el, "save").click();
  await expect.poll(() => save.mock.calls.length).toBe(1);
  await el.updateComplete;
  expect.soft(q(el, "reload")).toBeNull();
  pending.reject({ code: "management.failed" });
  await expect.poll(() => q(el, "form-actions")?.getAttribute("error")).toBeTruthy();
  expect(q(el, "reload")).toBeNull();
  q(el, "save").click();
  await expect.poll(() => q(el, "editor")).toBeNull();
  expect(rename.mock.calls).toEqual([["accounts", "Books", "Accountant"]]);
  expect(save).toHaveBeenCalledTimes(2);
});
it.each([
  { action: "create", name: "role-name", submit: "save" },
  { action: "copy", name: "copy-name", submit: "copy-confirm" },
])(
  "puts a name refusal beside the name when using $action and leaves retry available",
  async ({ action, name, submit }) => {
    const { el } = await mount({
      createAccessRole: vi.fn().mockRejectedValue({ code: "role.name_taken" }),
    });
    if (action === "copy") await edit(el, "accounts");
    q(el, action).click();
    await el.updateComplete;
    change(el, name, "Accountant");
    await el.updateComplete;
    q(el, submit).click();
    await expect
      .poll(() => (q(el, name) as HTMLElementTagNameMap["wt-input"]).error)
      .toBe("That access role name is already in use.");
    if (action === "copy") {
      expect(
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>(
          "wt-dialog wt-form-actions",
        )!.error,
      ).toBe("");
    }
    expect((q(el, submit) as HTMLElementTagNameMap["wt-button"]).disabled).toBe(false);
  },
);
it("shows each role's name and people count in its phone row", async () => {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(390, 844);
  try {
    const { el } = await mount();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await expect.poll(() => table.hasAttribute("phone-rows")).toBe(true);
    const text = (part: string) =>
      [...table.shadowRoot!.querySelectorAll(`[part="phone-row-${part}"]`)].map((node) =>
        node.textContent!.trim(),
      );
    expect(text("title")).toEqual(["Staff", "Admin", "Accountant"]);
    expect(text("detail")).toEqual(["People:\u00a03", "People:\u00a01", "People:\u00a02"]);
  } finally {
    await page.viewport(viewport.width, viewport.height);
  }
});
it("fits the role detail at phone width", async () => {
  await page.viewport(390, 844);
  try {
    const { el } = await mount();
    await edit(el, "accounts");
    expect(el.scrollWidth).toBeLessThanOrEqual(390);
  } finally {
    await page.viewport(1280, 768);
  }
});

it("submits a new role with Enter and focuses a missing required name", async () => {
  const create = vi.fn().mockResolvedValue({ id: "new" });
  const { el } = await mount({ createAccessRole: create });
  q(el, "create").click();
  await el.updateComplete;
  change(el, "permission-payment.take", true);
  await el.updateComplete;
  q(el, "save").click();
  await el.updateComplete;
  const name = q(el, "role-name") as HTMLElementTagNameMap["wt-input"];
  await name.updateComplete;
  await expect
    .poll(() => name.shadowRoot!.activeElement)
    .toBe(name.shadowRoot!.querySelector("input"));
  expect(create).not.toHaveBeenCalled();
  expect(name.error).toBe(EMPTY_REQUIRED);
  expect(q(el, "form-actions").getAttribute("error")).toBe("1 field is not valid.");
  expect((q(el, "save") as HTMLElementTagNameMap["wt-button"]).disabled).toBe(true);
  change(el, "role-name", "Cashier");
  await el.updateComplete;
  name
    .shadowRoot!.querySelector("input")!
    .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
  await expect
    .poll(() => create.mock.calls)
    .toEqual([[{ name: "Cashier", permissions: ["payment.take"] }]]);
  await expect.poll(() => q(el, "editor")).toBeNull();
  q(el, "create").click();
  await el.updateComplete;
  expect((q(el, "role-name") as HTMLElementTagNameMap["wt-input"]).error).toBe("");
  expect(q(el, "form-actions").getAttribute("error")).toBe("");
});
it("submits a named copy with Enter", async () => {
  const create = vi.fn().mockResolvedValue({ id: "copy" });
  const { el } = await mount({ createAccessRole: create });
  await edit(el, "accounts");
  q(el, "copy").click();
  await el.updateComplete;
  change(el, "copy-name", "Books");
  await el.updateComplete;
  const copyName = q(el, "copy-name") as HTMLElementTagNameMap["wt-input"];
  await copyName.updateComplete;
  copyName
    .shadowRoot!.querySelector("input")!
    .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
  await expect
    .poll(() => create.mock.calls)
    .toEqual([[{ name: "Books", permissions: ["report.view"], copiedFrom: "accounts" }]]);
});

it("locks every switch on a role whose full grant list the viewer lacks", async () => {
  const { el } = await mount({}, ["person.admin", "report.view"]);
  await edit(el, "staff");
  const sw = q(el, "permission-report.view") as HTMLElementTagNameMap["wt-switch"];
  await sw.updateComplete;
  expect(sw.shadowRoot!.querySelector("input")!.disabled).toBe(true);
  change(el, "permission-report.view", true);
  await el.updateComplete;
  expect(sw.checked).toBe(false);
});
it("offers Reload after a stale refusal and saves a new edit against the refreshed snapshot", async () => {
  await atWidth(1280);
  const refreshed = roles.map((r) =>
    r.id === "accounts" ? { ...r, permissions: ["report.view", "node.manage"] } : r,
  );
  const list = vi.fn().mockResolvedValueOnce(roles).mockResolvedValue(refreshed);
  const save = vi.fn().mockImplementation(async (_id, _next, expected) => {
    if (!expected.includes("node.manage")) throw { code: "role.changed" };
  });
  const { el } = await mount({ listAccessRoles: list, setAccessRolePermissions: save });
  await edit(el, "accounts");
  q(el, "permission-payment.take").focus();
  await page.viewport(390, 844);
  const sections = () =>
    [...el.shadowRoot!.querySelectorAll("wt-disclosure")].map((part) => part.open);
  await expect.poll(sections).toEqual([true, false, false, false]);
  change(el, "permission-payment.take", true);
  await el.updateComplete;
  q(el, "save").click();
  await expect.poll(() => q(el, "form-actions")?.getAttribute("error")).toBeTruthy();
  expect((q(el, "permission-payment.take") as HTMLElementTagNameMap["wt-switch"]).checked).toBe(
    true,
  );
  expect(q(el, "reload").closest("wt-form-actions")).toBe(q(el, "form-actions"));
  q(el, "reload").focus();
  await userEvent.keyboard("{Enter}");
  await expect
    .poll(() => (q(el, "permission-node.manage") as HTMLElementTagNameMap["wt-switch"]).checked)
    .toBe(true);
  expect(el.shadowRoot!.activeElement).toBe(q(el, "editor").querySelector("h1"));
  expect(sections()).toEqual([true, false, false, false]);
  expect(q(el, "reload")).toBeNull();
  change(el, "permission-payment.take", true);
  await el.updateComplete;
  q(el, "save").click();
  await expect.poll(() => q(el, "editor")).toBeNull();
  expect(save.mock.calls[1]).toEqual([
    "accounts",
    ["node.manage", "payment.take", "report.view"],
    ["report.view", "node.manage"],
  ]);
  await edit(el, "staff");
  expect(sections()).toEqual([false, false, false, false]);
});
it("returns to the list after a list copy and a cancelled list delete", async () => {
  const { el } = await mount({ createAccessRole: vi.fn().mockResolvedValue({ id: "copy" }) });
  const action = async (label: string) => {
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await expect.poll(() => table.shadowRoot!.querySelectorAll("wt-row-actions").length).toBe(3);
    const menu = table.shadowRoot!.querySelectorAll("wt-row-actions")[2]!;
    [...menu.querySelectorAll("wt-button")].find((b) => b.textContent?.trim() === label)!.click();
    await el.updateComplete;
  };
  await action("Copy role…");
  change(el, "copy-name", "Books");
  await el.updateComplete;
  q(el, "copy-confirm").click();
  await expect.poll(() => q(el, "editor")).toBeNull();
  await action("Delete…");
  await deleteDialog(el).updateComplete;
  inDelete(el, "delete-cancel").click();
  await el.updateComplete;
  expect(deleteDialog(el).open).toBe(false);
  await expect.poll(() => q(el, "editor")).toBeNull();
});
it.each(["Cancel", "Escape"] as const)(
  "focuses Add access role after %s on a delete question asked from the list",
  async (exit) => {
    const { el } = await mount();
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await expect.poll(() => table.shadowRoot!.querySelectorAll("wt-row-actions").length).toBe(3);
    const menu = table.shadowRoot!.querySelectorAll("wt-row-actions")[2]!;
    [...menu.querySelectorAll("wt-button")]
      .find((b) => b.textContent?.trim() === "Delete…")!
      .click();
    await expect.poll(() => deleteDialog(el).open).toBe(true);
    await deleteDialog(el).updateComplete;
    if (exit === "Cancel") await userEvent.click(inDelete(el, "delete-cancel"));
    else await userEvent.keyboard("{Escape}");
    await expect.poll(() => deleteDialog(el).open).toBe(false);
    await expect.poll(() => q(el, "editor")).toBeNull();
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(q(el, "create"));
  },
);
it("allows copying Admin when the viewer holds every current declared permission through other roles", async () => {
  const { el } = await mount();
  await edit(el, "admin");
  expect((q(el, "copy") as HTMLElementTagNameMap["wt-button"]).disabled).toBe(false);
});
it("uses the singular delete wording for one holder", async () => {
  const { el } = await mount({
    listAccessRoles: async () => roles.map((r) => ({ ...r, holderCount: 1 })),
  });
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  table.rowClick!(
    { ...roles[2]!, holderCount: 1 },
    table.shadowRoot!.querySelector<HTMLElement>(
      `tr[data-row-key="${roles[2]!.id}"] .row-activate`,
    )!,
  );
  await el.updateComplete;
  await askToDelete(el);
  expect(deleteSummary(el)).toBe("1 person holds Accountant. Deleting it takes it away from them.");
});
it.each(["en-GB", "es-ES"])("shows all roles without a search box (%s)", async (locale) => {
  const { el } = await mount({}, grants, locale);
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  expect(table.searchable).toBe(false);
  expect(table.shadowRoot!.querySelectorAll("tr[data-row-key]")).toHaveLength(3);
  expect(table.shadowRoot!.querySelector('th[part="column-people"][data-numeric]')).not.toBeNull();
  expect(
    table
      .shadowRoot!.querySelector('tr[data-row-key="accounts"] td[data-numeric]')
      ?.textContent?.trim(),
  ).toBe("2");
});
const tablePanel = (el: AccessRolesScreen) =>
  el
    .shadowRoot!.querySelector("wt-data-table")
    ?.shadowRoot?.querySelector<HTMLElement>("[data-first-read-failed]") ?? null;
it("shows the failed-load panel in the table below the heading, and Try again loads it with focus on the heading", async () => {
  setLocale("en-GB");
  const list = vi.fn().mockRejectedValueOnce({ code: "server.internal" }).mockResolvedValue(roles);
  const { el } = await mountWidget<AccessRolesScreen>("dashboard-access-roles-screen", {
    api: api({ listAccessRoles: list }),
    viewerPermissions: grants,
  });
  const root = el.shadowRoot!;
  const table = () => root.querySelector("wt-data-table")!;
  const retry = () =>
    tablePanel(el)?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-first-read-retry]");
  await expect.poll(() => retry()).toBeTruthy();
  expect(tablePanel(el)!.querySelector("[role=alert]")?.textContent?.trim()).toBe(
    t("access_roles.load_error"),
  );
  expect(table().shadowRoot!.textContent).not.toContain(t("access_roles.empty"));
  expect(root.querySelector("[data-first-read-retry]")).toBeNull();
  retry()!.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => table().rows.length).toBe(3);
  expect(tablePanel(el)).toBeNull();
  expect(list).toHaveBeenCalledTimes(2);
  expect(document.activeElement).not.toBe(document.body);
  expect(root.activeElement).toBe(root.querySelector("h1"));
});
it("shows the failed-load panel under the editor's heading when its reload fails", async () => {
  const list = vi.fn().mockResolvedValueOnce(roles).mockRejectedValue({ code: "server.internal" });
  const { el } = await mount({
    listAccessRoles: list,
    renameAccessRole: vi.fn().mockRejectedValue({ code: "role.changed" }),
  });
  await edit(el, "accounts");
  change(el, "role-name", "Accounts");
  await el.updateComplete;
  q(el, "save").click();
  await expect.poll(() => q(el, "reload")).toBeTruthy();
  q(el, "reload").click();
  await expect.poll(() => q(el, "editor-load-error")).toBeTruthy();
  expect(q(el, "editor-load-error").querySelector("[role=alert]")?.textContent?.trim()).toBe(
    t("access_roles.load_error"),
  );
  expect(q(el, "editor-load-error").previousElementSibling?.tagName).toBe("H1");
});
it("leaves focus the person moved when the retried list loads", async () => {
  let answer!: (value: AccessRole[]) => void;
  const list = vi
    .fn()
    .mockRejectedValueOnce({ code: "server.internal" })
    .mockReturnValueOnce(new Promise<AccessRole[]>((resolve) => (answer = resolve)));
  const { el } = await mountWidget<AccessRolesScreen>("dashboard-access-roles-screen", {
    api: api({ listAccessRoles: list }),
    viewerPermissions: grants,
  });
  const root = el.shadowRoot!;
  const retry = () =>
    tablePanel(el)?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-first-read-retry]");
  await expect.poll(() => retry()).toBeTruthy();
  retry()!.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => list).toHaveBeenCalledTimes(2);
  const elsewhere = document.createElement("button");
  document.body.append(elsewhere);
  onTestFinished(() => elsewhere.remove());
  elsewhere.focus();
  answer(roles);
  await expect.poll(() => root.querySelector("wt-data-table")!.rows.length).toBe(3);
  expect(document.activeElement).toBe(elsewhere);
});

it("lists the first five holders and shows everyone on the role page", async () => {
  const holderNames = ["Alex", "Bea", "Chris", "Dan", "Emma", "Finn"];
  const { el } = await mount({
    listAccessRoles: async () => [
      roles[0]!,
      roles[1]!,
      { ...roles[2]!, holderCount: 6, holderNames },
    ],
  });
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  expect(table.shadowRoot!.textContent).toContain("Alex, Bea, Chris, Dan, Emma plus 1 more");
  expect(
    table.shadowRoot!.querySelector('tr[data-row-key="accounts"] td[data-numeric]'),
  ).toBeNull();
  table
    .shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="accounts"] .row-activate')!
    .click();
  await el.updateComplete;
  expect(el.shadowRoot!.textContent).toContain(holderNames.join(", "));
});

it("shows No people alone in the phone list and on an empty role", async () => {
  await atWidth(390);
  const { el } = await mount({
    listAccessRoles: async () => [
      roles[0]!,
      roles[1]!,
      { ...roles[2]!, holderNames: [], holderCount: 0 },
    ],
  });
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  await expect.poll(() => table.hasAttribute("phone-rows")).toBe(true);
  expect
    .soft(table.shadowRoot!.querySelectorAll('[part="phone-row-detail"]')[2]?.textContent?.trim())
    .toBe("No people");
  await edit(el, "accounts");
  expect(el.shadowRoot!.querySelector(".note")?.textContent?.trim()).toBe("No people");
});

async function newRoleWithAllChoices(locale = "en-GB") {
  const permissions = Object.keys(PERMISSION_TEXT);
  const create = vi.fn().mockResolvedValue({ id: "extra" });
  const { el } = await mount(
    {
      listAccessRoles: vi
        .fn()
        .mockResolvedValue([roles[0], { ...roles[1], permissions }, roles[2]]),
      createAccessRole: create,
    },
    permissions,
    locale,
  );
  q(el, "create").click();
  await el.updateComplete;
  const control = (key: string) => q(el, `permission-${key}`) as HTMLElementTagNameMap["wt-switch"];
  return { el, create, control };
}

it("names only the missing permissions and saves the inset switch alone", async () => {
  await atWidth(1280);
  const { el, create, control } = await newRoleWithAllChoices();
  setHelpMode(true);
  const badge = control("person.email").parentElement!.querySelector("wt-help-tooltip")!;
  await badge.updateComplete;
  const box = badge.getBoundingClientRect();
  expect(box.left + box.width / 2).toBeCloseTo(
    control("person.email").shadowRoot!.querySelector("label")!.getBoundingClientRect().right,
    0,
  );
  const next = control("schedule.manage").parentElement!.querySelector("wt-help-tooltip")!;
  const hint = control("person.email").closest(".permission")!.querySelector(".switch-hint")!;
  expect(next.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    hint.getBoundingClientRect().bottom,
  );
  const switches = [...el.shadowRoot!.querySelectorAll("wt-switch")];
  for (const [key, preceding, description] of [
    ["person.email", "person.admin", "Needs Manage staff details and Manage staff permissions"],
    ["staff_pay.manage", "schedule.manage", "Needs Manage the rota"],
    ["workforce.self_approve", "workforce.correct", "Needs Correct working time"],
    ["payments.providers.manage", "hardware.manage", "Needs Manage devices and printers"],
  ]) {
    const sw = control(key);
    expect(sw, key).not.toBeNull();
    expect(sw.description).toBe(description);
    expect(sw.closest(".permission")!.querySelector(".switch-hint")?.textContent).toBe(description);
    expect(switches[switches.indexOf(sw) - 1]).toBe(control(preceding));
    expect(sw.getBoundingClientRect().left).toBe(
      control(preceding).shadowRoot!.querySelector("label")!.getBoundingClientRect().left,
    );
  }
  change(el, "permission-person.email", true);
  change(el, "permission-person.manage", true);
  await el.updateComplete;
  const email = control("person.email");
  expect(email.description).toBe("Needs Manage staff permissions");
  change(el, "permission-person.admin", true);
  await el.updateComplete;
  expect(control("person.email")).toBe(email);
  expect(email.description).toBe("");
  expect(email.closest(".permission")!.querySelector(".switch-hint")).toBeNull();
  change(el, "permission-person.manage", false);
  change(el, "permission-person.admin", false);
  change(el, "role-name", "Extra");
  await el.updateComplete;
  expect(email.checked).toBe(true);
  q(el, "save").click();
  await expect
    .poll(() => create.mock.calls)
    .toEqual([[{ name: "Extra", permissions: ["person.email"] }]]);
});

it("saves pay access without granting rota access", async () => {
  const { el, create, control } = await newRoleWithAllChoices();
  change(el, "role-name", "Pay");
  change(el, "permission-staff_pay.manage", true);
  await el.updateComplete;
  expect(control("schedule.manage").checked).toBe(false);
  q(el, "save").click();
  await expect
    .poll(() => create.mock.calls)
    .toEqual([[{ name: "Pay", permissions: ["staff_pay.manage"] }]]);
});

it("folds four independent groups on phones and counts the draft when closed", async () => {
  await atWidth(390);
  const { el, control } = await newRoleWithAllChoices();
  const parts = [...el.shadowRoot!.querySelectorAll("wt-disclosure")];
  expect(parts.map((part) => part.open)).toEqual([false, false, false, false]);
  expect(parts.map((part) => part.heading)).toEqual([
    "Sales",
    "Reports and tax",
    "People and rota",
    "Venue and system",
  ]);
  expect(control("invoice.inspect").closest("wt-disclosure")).toBe(parts[1]);
  const people = parts[2];
  expect(control("staff_pay.manage").closest("wt-disclosure")).toBe(people);
  expect(people.summary).toBe("0 of 7 on");
  const press = async (part: typeof people) => {
    part.shadowRoot!.querySelector("button")!.click();
    await part.updateComplete;
    await part.whenSettled();
  };
  await press(people);
  await press(parts[0]);
  expect(people.open).toBe(true);
  const email = control("person.email");
  expectHintUnderLabel(
    email.closest(".permission")!,
    "Needs Manage staff details and Manage staff permissions",
  );
  email.shadowRoot!.querySelector("input")!.click();
  await el.updateComplete;
  await press(people);
  expect(people.shadowRoot!.textContent).toContain("1 of 7 on");
  expect(parts[0].open).toBe(true);
  await press(people);
  email.focus();
  expect(el.shadowRoot!.activeElement).toBe(email);
  await page.viewport(1280, 844);
  await expect.poll(() => el.shadowRoot!.querySelectorAll("section h2").length).toBe(4);
  expect(control("person.email").checked).toBe(true);
  expect(el.shadowRoot!.activeElement).toBe(control("person.email"));
  await page.viewport(390, 844);
  await expect
    .poll(() => [...el.shadowRoot!.querySelectorAll("wt-disclosure")].map((part) => part.open))
    .toEqual([true, false, true, false]);
  expect(el.shadowRoot!.activeElement).toBe(control("person.email"));
});

it.each(["ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])(
  "quotes each missing name separately in %s",
  async (locale) => {
    const { el, control } = await newRoleWithAllChoices(locale);
    const email = control("person.email");
    const details = `«${t("permission.person.manage")}»`;
    const rights = `«${t("permission.person.admin")}»`;
    expect(email.description).toContain(details);
    expect(email.description).toContain(rights);
    change(el, "permission-person.manage", true);
    await el.updateComplete;
    expect(email.description).not.toContain(details);
    expect(email.description).toContain(rights);
  },
);
