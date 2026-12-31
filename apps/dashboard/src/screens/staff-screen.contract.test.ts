import { LeaveController } from "@waitron/ui";
import { LitElement, html } from "lit";
import { setLocale, t } from "../i18n/t.js";
import { deferred } from "../testing/department-receipt-editor-fixture.js";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import "@waitron/dashboard-modules";
import { withStaffPages } from "../testing/staff-page-fixture.js";
import { accessRoleChoices } from "../testing/access-role-fixture.js";
import { useLocale } from "../testing/locale-setup.js";
import { cleanupWidgets, mountWidget, expectNoA11yViolations } from "../widgets/test-helpers.js";
import type { DashboardApi } from "../api/client.js";

import "./staff-screen.js";

class UsersHost extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`<slot></slot
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("staff-contract-host", UsersHost);
useLocale("en-GB");
const previous = location.href;
const viewport = [innerWidth, innerHeight] as const;
afterEach(async () => {
  cleanupWidgets();
  history.replaceState(null, "", previous);
  await page.viewport(...viewport);
});

const url = "/management-api/contracts/cy";
const address = "/staff/contract/cy";
async function mount(
  route = "/staff",
  canManageSchedule = true,
  enabledModules = ["workforce"],
  canAdminister = true,
  offline = false,
) {
  history.replaceState(null, "", route);
  const person = {
    personId: "cy",
    displayName: "Cy Young",
    roleIds: ["staff"],
    status: "pending",
    email: "cy@x.com",
    hasPassword: false,
    hasTotp: false,
  };
  const createPerson = vi
    .fn()
    .mockResolvedValue({ id: "cy", invitationSent: false, problem: "email.unconfigured" });
  const listStaff = vi.fn(async () =>
    route === address || createPerson.mock.calls.length ? [person] : [],
  );
  const api = withStaffPages({
    listStaff,
    createPerson,
    listAccessRoles: async () => accessRoleChoices,
    listJobRoles: async () => [],
  } as unknown as DashboardApi);
  const request = vi.fn().mockResolvedValue({
    person: { personId: "cy", name: "Cy Young" },
    today: "2026-12-31",
    revision: 0,
    contracts: [],
    limits: [],
    profiles: [],
  });
  if (offline) {
    for (const read of [listStaff, request])
      read.mockRejectedValueOnce({ code: "connection.failed" });
  }
  const props = {
    api,
    request,
    viewerRoleIds: ["admin"],
    canAdminister,
    canManageSchedule,
    enabledModules,
    viewerPermissions: ["person.manage", "person.admin", "person.email"],
  };
  const { el: app, host } = await mountWidget<UsersHost>("staff-contract-host", {});
  const el = Object.assign(document.createElement("dashboard-staff-screen"), props);
  app.append(el);
  await el.updateComplete;
  const root = el.shadowRoot!;
  const contract = () => root.querySelector("wt-contract-window")?.shadowRoot;
  async function add() {
    await vi.waitFor(() => expect(root.querySelector("[data-test=add]")).toBeTruthy());
    root.querySelector<HTMLElement>("[data-test=add]")!.click();
    const form = root.querySelector("dashboard-person-form")!;
    await vi.waitFor(() => expect(form.open).toBe(true));
    for (const [key, value] of [
      ["first-names", "Cy"],
      ["last-names", "Young"],
      ["email", "cy@x.com"],
    ]) {
      form
        .shadowRoot!.querySelector("[data-test=" + key + "]")!
        .dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    }
    await form.updateComplete;
    await userEvent.click(form.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm]")!);
  }
  async function opened() {
    await vi.waitFor(() => expect(contract()?.querySelector("wt-modal")?.open).toBe(true));
    return contract()!;
  }
  return { app, el, host, root, request, createPerson, add, opened, contract, listStaff };
}

it("opens the new user's contract today and saves the hours for that person", async () => {
  const { add, opened, request } = await mount();
  await add();
  await vi.waitFor(() => expect(location.pathname).toBe(address));
  const dialog = await opened();
  expect(dialog.querySelector("wt-input")!.value).toBe("2026-12-31");
  await saveHours(dialog);
  await vi.waitFor(() => expect(location.pathname).toBe("/staff"));
  expect(request).toHaveBeenLastCalledWith(url, "PUT", {
    revision: 0,
    contracts: [
      expect.objectContaining({
        startDate: "2026-12-31",
        terms: [expect.objectContaining({ minutesPerWeek: 1200 })],
      }),
    ],
  });
});

it("reopens from the address and Not now returns to Users without saving", async () => {
  const { opened, request, root } = await mount(address);
  const dialog = await opened();
  const cancel = dialog.querySelector<HTMLElement>("[data-cancel]")!;
  expect(cancel.textContent?.trim()).toBe("Not now");
  await userEvent.click(cancel);
  await vi.waitFor(() => expect(location.pathname).toBe("/staff"));
  expect(request.mock.calls.map((c) => c.slice(0, 2))).toEqual([[url, "GET"]]);
  await expect.element(page.getByRole("row", { name: /Cy Young/ })).toBeVisible();
  expect(root.activeElement).toBe(root.querySelector("[data-test=add]"));
});

async function saveHours(dialog: ShadowRoot) {
  dialog.querySelector("wt-segmented-control")!.shadowRoot!.querySelectorAll("button")[1]!.click();
  await (dialog.host as HTMLElementTagNameMap["wt-contract-window"]).updateComplete;
  const field = dialog.querySelector("[name=hours]")!.shadowRoot!.querySelector("input")!;
  field.value = "20";
  field.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await userEvent.click(dialog.querySelector<HTMLElement>("[data-save]")!);
}

it("keeps the user and invitation warning after Back, including a repeated Save", async () => {
  const { add, opened, root, createPerson, request, contract } = await mount();
  const hold = deferred<unknown>();
  createPerson.mockReturnValueOnce(hold.promise);
  await add();
  const form = root.querySelector("dashboard-person-form")!;
  form.dispatchEvent(new CustomEvent("create-person", { detail: createPerson.mock.calls[0]![0] }));
  hold.resolve({ id: "cy", invitationSent: false, problem: "email.unconfigured" });
  await opened();
  expect(createPerson).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledTimes(1);
  history.back();
  await vi.waitFor(() => expect(contract()).toBeFalsy());
  expect(location.pathname).toBe("/staff");
  await expect.element(page.getByRole("row", { name: /Cy Young/ })).toBeVisible();
  expect(root.querySelector("[data-test=invitation-status]")?.textContent).toContain(
    t("staff.invitation_unconfigured"),
  );
});

it("asks before Not now drops typed hours and keeps them when the user stays", async () => {
  const { opened, app, request } = await mount(address);
  const dialog = await opened();
  const field = dialog.querySelector("[name=hours]")!.shadowRoot!.querySelector("input")!;
  await userEvent.fill(field, "20");
  await userEvent.click(dialog.querySelector<HTMLElement>("[data-cancel]")!);
  await vi.waitFor(() => expect(app.leave.asking).toBe(true));
  await userEvent.click(
    app
      .shadowRoot!.querySelector("wt-unsaved-changes")!
      .shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!,
  );
  expect(field.value).toBe("20");
  expect(location.pathname).toBe(address);
  expect(request).toHaveBeenCalledTimes(1);
});

it("keeps the hours and the created user when the contract is refused", async () => {
  const { add, opened, request, root } = await mount();
  await add();
  const dialog = await opened();
  request.mockRejectedValueOnce({ code: "contract.changed" });
  await saveHours(dialog);
  await vi.waitFor(() => expect(dialog.querySelector("[data-reload]")).toBeTruthy());
  expect(dialog.querySelector("wt-number-stepper")!.value).toBe("20");
  expect(root.querySelector("dashboard-person-form")!.open).toBe(false);
  expect(location.pathname).toBe(address);
});

it.each([
  [false, ["workforce"]],
  [true, []],
] as const)("skips contracts with schedule right %s and modules %j", async (right, modules) => {
  const { add, contract, request } = await mount("/staff", right, [...modules]);
  await add();
  await expect.element(page.getByRole("row", { name: /Cy Young/ })).toBeVisible();
  expect(location.pathname).toBe("/staff");
  expect(contract()).toBeFalsy();
  expect(request).not.toHaveBeenCalled();
});

it("edits an inactive account instead of opening a new contract", async () => {
  const { add, listStaff, createPerson, root, request } = await mount();
  listStaff.mockResolvedValue([
    {
      personId: "cy",
      displayName: "Cy Young",
      status: "suspended",
      roleIds: ["staff"],
      email: "cy@x.com",
      hasPassword: false,
      hasTotp: false,
    },
  ]);
  createPerson.mockRejectedValue({ code: "person.email_taken" });
  await add();
  await vi.waitFor(() => expect(root.querySelector("dashboard-person-edit")!.open).toBe(true));
  expect(request).not.toHaveBeenCalled();
});

it("leaves later typing in Add user while the first save completes", async () => {
  const { add, createPerson, root, request } = await mount();
  const hold = deferred<unknown>();
  createPerson.mockReturnValueOnce(hold.promise);
  await add();
  const form = root.querySelector("dashboard-person-form")!;
  form
    .shadowRoot!.querySelector("[data-test=first-names]")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Other" } }));
  hold.resolve({ id: "cy", invitationSent: true });
  await vi.waitFor(() => expect(form.busy).toBe(false));
  expect(form.open).toBe(true);
  expect(request).not.toHaveBeenCalled();
});

it("is accessible at phone width in Spanish", async () => {
  setLocale("es-ES");
  await page.viewport(390, 844);
  const { opened, host } = await mount(address);
  const dialog = await opened();
  expect(dialog.querySelector("[data-cancel]")?.textContent?.trim()).toBe(
    t("live_declarations.not_now"),
  );
  await expectNoA11yViolations(host);
});

it("shows a wait and a named failure above Users, then retries the same contract", async () => {
  const { add, request, root, opened } = await mount();
  const hold = deferred<unknown>();
  request.mockReturnValueOnce(hold.promise);
  await add();
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  expect(root.querySelector("[slot=toolbar-bottom] strong")).toBeNull();
  const notice = () => root.querySelector('[slot="toolbar-bottom"] .first-read-notice');
  await expect
    .poll(() => notice()?.textContent, { timeout: 6500 })
    .toContain("Still waiting for the box");
  const button = root.querySelector("[slot=toolbar-bottom] wt-button")!;
  expect(notice()!.getBoundingClientRect().top - button.getBoundingClientRect().bottom).toBeCloseTo(
    12,
  );
  hold.reject({ code: "server.internal" });
  await vi.waitFor(() =>
    expect(notice()?.textContent).toContain("This contract could not be opened."),
  );
  await page.getByRole("button", { name: "Try again" }).click();
  await opened();
  expect(request.mock.calls[1]![0]).toBe(url);
}, 10000);

it("clears a missing person's address without a permanent retry", async () => {
  const { add, request, root } = await mount();
  request.mockRejectedValueOnce({ code: "person.not_found" });
  await add();
  await vi.waitFor(() =>
    expect(root.querySelector(".list-refusal wt-banner")?.getAttribute("role")).toBe("alert"),
  );
  await expect.element(page.getByText(t("staff.address_unavailable"))).toBeVisible();
  expect(location.pathname).toBe("/staff");
});

it("shows one retry when both Users and the contract lose the box", async () => {
  const { add, request, listStaff, opened } = await mount();
  const offline = { code: "connection.failed" };
  request.mockRejectedValueOnce(offline);
  await vi.waitFor(() => expect(listStaff).toHaveBeenCalled());
  listStaff.mockRejectedValueOnce(offline);
  await add();
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  const retry = page.getByRole("button", { name: "Try again" });
  await expect.element(retry).toBeVisible();
  await retry.click();
  await opened();
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("row", { name: /Cy Young/ })).toBeVisible();
});

it("returns focus to Users after Escape without Add user", async () => {
  const { opened, root } = await mount(address, true, ["workforce"], false);
  await opened();
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(location.pathname).toBe("/staff"));
  expect(root.activeElement).toBe(root.querySelector("h1"));
});

it.each(["add", "edit", "search", "skip"])(
  "drops a slow contract on %s",
  async (action) => {
    const { add, request, root, contract } = await mount();
    const hold = deferred<unknown>();
    request.mockReturnValueOnce(hold.promise);
    await add();
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    if (action === "skip" || action === "add")
      await expect
        .poll(() => root.querySelector("[slot=toolbar-bottom]")?.textContent, { timeout: 6500 })
        .toContain("Contract for Cy Young");
    if (action === "add") root.querySelector<HTMLElement>("[data-test=add]")!.click();
    if (action === "edit")
      root
        .querySelector("dashboard-staff-list")!
        .dispatchEvent(new CustomEvent("edit-person", { detail: { personId: "cy" } }));
    if (action === "search")
      await userEvent.fill(
        root.querySelector("[data-test=search]")!.shadowRoot!.querySelector("input")!,
        "Cy",
      );
    if (action === "skip")
      await userEvent.click(root.querySelector<HTMLElement>("[slot=toolbar-bottom] wt-button")!);
    await vi.waitFor(() =>
      expect(location.pathname).toBe(action === "edit" ? "/staff/person/cy" : "/staff"),
    );
    hold.resolve({
      person: { personId: "cy", name: "Cy Young" },
      today: "2026-12-31",
      revision: 0,
      contracts: [],
      limits: [],
      profiles: [],
    });
    await hold.promise;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    if (action === "add") expect(root.querySelector("dashboard-person-form")!.open).toBe(true);
    if (action === "edit") expect(root.querySelector("dashboard-person-edit")!.open).toBe(true);
    expect(contract()).toBeFalsy();
  },
  10000,
);

it("does not claim there are no matches when Users and the contract both fail on reload", async () => {
  const { root, opened } = await mount(address, true, ["workforce"], true, true);
  const retry = page.getByRole("button", { name: "Try again" });
  await expect.element(retry).toBeVisible();
  const list = root.querySelector("dashboard-staff-list")!;
  expect(list.loading).toBe(true);
  await retry.click();
  await opened();
  await vi.waitFor(() => expect(list.loading).toBe(false));
});
