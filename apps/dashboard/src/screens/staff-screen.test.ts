import "@waitron/dashboard-kit/src/testing/page-language.js";
import { tableDefaultWords } from "@waitron/ui/src/i18n/table-strings.js";
import { deferred } from "../testing/department-receipt-editor-fixture.js";
import { withStaffPages } from "../testing/staff-page-fixture.js";
import { accessRoleChoices } from "../testing/access-role-fixture.js";
import { useLocale } from "../testing/locale-setup.js";
import { LiveData, tableNoMatches } from "@waitron/dashboard-kit";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { cleanupWidgets, mountWidget as mountBaseWidget } from "../widgets/test-helpers.js";
import {
  chooseOption,
  chooseOptions,
  clickRowBlank,
  formMessageOf,
} from "@waitron/ui/src/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import {
  catalanUsersAndAccessRoles,
  valencianUsersAndAccessRoles,
} from "../i18n/strings/users-and-access-roles.js";
import { roleName, rolesByName, statusName } from "../i18n/domain.js";
import { DashboardApi } from "../api/client.js";
import { type PersonPage, type PersonSummary } from "../api/staff-api.js";
import type { StaffList } from "../widgets/staff-list.js";
import type { PersonForm } from "../widgets/person-form.js";
import type { PersonEdit } from "../widgets/person-edit.js";
import { StaffScreen } from "./staff-screen.js";

const mountWidget = <T extends StaffScreen>(
  tag: string,
  { showAllStatuses, ...props }: Partial<T> & { showAllStatuses?: boolean },
) => {
  if (showAllStatuses)
    sessionStorage.setItem("waitron.staff.table", JSON.stringify({ filters: { status: "" } }));
  return mountBaseWidget<T>(tag, {
    viewerRoleIds: ["admin"],
    ...props,
    ...(props.api ? { api: withStaffPages(props.api) } : {}),
  } as Partial<T>);
};

useLocale("es-ES");

afterEach(() => {
  cleanupWidgets();
  sessionStorage.removeItem("waitron.staff.table");
});

const allStatuses = { showAllStatuses: true };
const people: PersonSummary[] = [
  {
    personId: "p1",
    displayName: "Ada",
    firstNames: "Ada Augusta",
    lastNames: "Lovelace",
    telephone: "+44 20",
    roleIds: ["manager"],
    status: "active",
    locale: null,
    hasPassword: true,
    hasTotp: false,
    email: "ada@x.com",
  },
  {
    personId: "p2",
    displayName: "Bea",
    firstNames: "Beatrice",
    lastNames: "Potter",
    telephone: null,
    roleIds: ["staff"],
    status: "suspended",
    locale: null,
    hasPassword: false,
    hasTotp: false,
    email: null,
  },
];

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    listAccessRoles: vi.fn().mockResolvedValue(accessRoleChoices),
    listStaff: vi.fn().mockResolvedValue(people),
    createPerson: vi.fn().mockResolvedValue({ id: "p3", invitationSent: true }),
    updatePerson: vi.fn().mockResolvedValue(undefined),
    savePerson: vi.fn().mockResolvedValue(undefined),
    deactivatePerson: vi.fn().mockResolvedValue(undefined),
    resetPin: vi.fn().mockResolvedValue(undefined),
    resetLogin: vi.fn().mockResolvedValue({ invitationSent: true }),
    reactivatePerson: vi.fn().mockResolvedValue({ invitationSent: true }),
    resendInvitation: vi.fn().mockResolvedValue({ invitationSent: true }),
    passkeyRegisterOptions: vi
      .fn()
      .mockResolvedValue({ challengeHandle: "h2", options: { challenge: "def" } }),
    passkeyRegisterVerify: vi.fn().mockResolvedValue({ credentialId: "cred-1" }),
    ...overrides,
  } as unknown as DashboardApi;
}

it.each([
  ["gl-ES", "Engade un usuario", "Desactivado"],
  ["eu-ES", "Gehitu erabiltzailea", "Desgaituta"],
])("shows Users actions and the inactive status in %s", async (locale, addUser, inactive) => {
  setLocale(locale);
  await mountWidget<StaffScreen>("dashboard-staff-screen", {
    ...allStatuses,
    api: stubApi(),
    viewerPermissions: ["person.manage", "person.admin", "person.email"],
    canAdminister: true,
  });
  await expect.element(page.getByRole("button", { name: addUser })).toBeVisible();
  await expect.element(page.getByRole("row", { name: /Bea/ })).toMatchTextContent(inactive);
});

it.each([
  ["ca-ES", catalanUsersAndAccessRoles["staff.add_user"]],
  ["ca-ES-valencia", valencianUsersAndAccessRoles["staff.add_user"]],
])("shows the Users list and invitation form in %s", async (locale, addUser) => {
  setLocale(locale);
  const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
    ...allStatuses,
    api: stubApi(),
    viewerPermissions: ["person.manage", "person.admin", "person.email"],
    canAdminister: true,
  });
  expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe(
    catalanUsersAndAccessRoles["staff.title"],
  );
  const bea = page.getByRole("row", { name: /Bea/ });
  const ada = page.getByRole("row", { name: /Ada/ });
  await expect
    .element(bea.getByText(statusName("suspended", locale), { exact: true }))
    .toBeVisible();
  await expect.element(ada.getByText(roleName("manager", locale))).toBeVisible();
  await page.getByRole("button", { name: addUser }).click();
  expect(form(el).shadowRoot!.querySelector("wt-modal")!.getAttribute("heading")).toBe(addUser);
  expect(form(el).shadowRoot!.querySelector("wt-combobox")!.placeholder).toBe(
    catalanUsersAndAccessRoles["person.no_access_role"],
  );
});

async function flush(el: StaffScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

function list(el: StaffScreen): StaffList {
  return el.shadowRoot!.querySelector("dashboard-staff-list")!;
}

/** The people the staff table draws, in the order it draws them. */
async function drawn(el: StaffScreen): Promise<string[]> {
  await list(el).updateComplete;
  const table = list(el).shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  return [...table.shadowRoot!.querySelectorAll("tbody tr[data-row-key]")].map((row) =>
    row.getAttribute("data-row-key")!,
  );
}

async function typeSearch(el: StaffScreen, value: string): Promise<void> {
  el.shadowRoot!.querySelector("[data-test=search]")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await vi.waitFor(() =>
    expect(el.api.listStaffPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: value }),
    ),
  );
  await flush(el);
}

function form(el: StaffScreen): PersonForm {
  return el.shadowRoot!.querySelector("dashboard-person-form")!;
}

async function bottomOf(dialog: HTMLElement): Promise<string | undefined> {
  return (
    (await formMessageOf(dialog.shadowRoot!.querySelector('wt-form-actions[slot="footer"]')!))
      ?.textContent ?? undefined
  );
}

function formErrorText(el: StaffScreen): Promise<string | undefined> {
  return bottomOf(form(el));
}

async function nativeDisabled(dialog: HTMLElement, testId: string): Promise<boolean> {
  const button = dialog.shadowRoot!.querySelector(`[data-test=${testId}]`) as HTMLElement & {
    updateComplete: Promise<unknown>;
  };
  await button.updateComplete;
  return button.shadowRoot!.querySelector("button")!.disabled;
}

function editForm(el: StaffScreen): PersonEdit {
  return el.shadowRoot!.querySelector("dashboard-person-edit")!;
}

async function openEdit(el: StaffScreen, personId: string): Promise<void> {
  list(el).dispatchEvent(
    new CustomEvent("edit-person", { detail: { personId }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

function typeInto(dialog: HTMLElement, testId: string, value: string): void {
  dialog
    .shadowRoot!.querySelector(`[data-test=${testId}]`)!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
}

/** Opens the add form if needed, fills it and presses its Save button (data-test=confirm), so create-person carries what the form holds. */
async function createThroughForm(el: StaffScreen, email = "cy@x.com"): Promise<void> {
  if (!form(el).open) {
    el.shadowRoot!.querySelector<HTMLElement>(".heading [data-test=add]")!.click();
    await el.updateComplete;
  }
  const add = form(el);
  typeInto(add, "first-names", "Cy");
  typeInto(add, "last-names", "Young");
  typeInto(add, "email", email);
  await add.updateComplete;
  await userEvent.click(add.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm]")!);
}
const createdThroughForm = {
  firstNames: "Cy",
  lastNames: "Young",
  displayName: "Cy Young",
  email: "cy@x.com",
  telephone: null,
  roleIds: ["staff"],
};

/** Edits one field of the open edit form and presses Save, so save-person carries what it holds. */
async function saveThroughEdit(
  el: StaffScreen,
  testId = "edit-telephone",
  value = "+44 20 7946 0000",
): Promise<void> {
  const edit = editForm(el);
  await edit.updateComplete;
  typeInto(edit, testId, value);
  await edit.updateComplete;
  await userEvent.click(edit.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!);
}

async function nativeDialog(el: StaffScreen): Promise<HTMLDialogElement> {
  const wtDialog = form(el).shadowRoot!.querySelector("wt-modal")!;
  await (wtDialog as unknown as { updateComplete: Promise<unknown> }).updateComplete;
  return wtDialog.shadowRoot!.querySelector("dialog")!;
}

describe("staff-screen", () => {
  it.each([
    ["reset-login", "resetLogin"],
    ["reset-pin", "resetPin"],
    ["disable", "deactivatePerson"],
  ] as const)(
    "confirms the row's %s action before changing the selected user",
    async (action, method) => {
      const api = stubApi();
      const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
        canAdminister: true,
        api,
      });
      await flush(el);
      list(el).dispatchEvent(
        new CustomEvent("person-action", {
          detail: { personId: "p1", action },
          bubbles: true,
          composed: true,
        }),
      );
      await flush(el);
      expect(api[method]).not.toHaveBeenCalled();
      const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
      expect(dialog).not.toBeNull();
      expect(dialog.open).toBe(true);
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-row-action]")!.click();
      await flush(el);
      expect(api[method]).toHaveBeenCalledWith("p1");
      expect(dialog.open).toBe(false);
      expect(editForm(el).open).toBe(false);
    },
  );

  it.each(["create", "edit"])(
    "clears a row confirmation when the %s editor is requested",
    async (editor) => {
      const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
        canAdminister: true,
        api: stubApi(),
      });
      await flush(el);
      list(el).dispatchEvent(
        new CustomEvent("person-action", { detail: { personId: "p1", action: "reset-pin" } }),
      );
      await flush(el);
      expect(el.shadowRoot!.querySelector("wt-dialog")!.open).toBe(true);
      if (editor === "create")
        el.shadowRoot!.querySelector<HTMLElement>("[data-test=add]")!.click();
      else await openEdit(el, "p1");
      await flush(el);
      expect(el.shadowRoot!.querySelector("wt-dialog")!.open).toBe(false);
      expect(editor === "create" ? form(el).open : editForm(el).open).toBe(true);
    },
  );

  it("closes the editor after a successful save even when refreshing fails", async () => {
    const api = stubApi({
      listStaff: vi
        .fn()
        .mockResolvedValueOnce(people)
        .mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);
    await openEdit(el, "p1");
    await saveThroughEdit(el);
    await flush(el);
    expect(api.savePerson).toHaveBeenCalledTimes(1);
    expect(editForm(el).open).toBe(false);
    await expect
      .element(page.getByRole("alert").filter({ hasText: codeMessage("server.internal") }))
      .toBeVisible();
  });

  it("renders the server page and sends search and role filters with page zero", async () => {
    const roster = Array.from({ length: 50 }, (_, i) => ({
      ...people[0]!,
      personId: `p${i}`,
      displayName: `User ${i}`,
    }));
    const page = (rows: PersonSummary[], total: number): PersonPage => ({
      rows,
      page: 0,
      pageSize: 50,
      total,
      anyPeople: true,
    });
    const api = stubApi({ listStaffPage: vi.fn().mockResolvedValue(page(roster, 1000)) });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);
    await list(el).updateComplete;
    const table = list(el).shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    expect(table.shadowRoot!.querySelectorAll("tbody tr")).toHaveLength(50);
    const search = el.shadowRoot!.querySelector<HTMLElement & { value: string }>(
      "[data-test=search]",
    )!;
    vi.mocked(api.listStaffPage).mockResolvedValue(
      page([{ ...people[0]!, personId: "p999", displayName: "User 999" }], 1),
    );
    search.value = "User 999";
    search.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "User 999" },
        bubbles: true,
        composed: true,
      }),
    );
    await vi.waitFor(() =>
      expect(api.listStaffPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: "User 999", page: 0 }),
      ),
    );
    await flush(el);
    expect(await drawn(el)).toEqual(["p999"]);
    const role = list(el)
      .shadowRoot!.querySelector("wt-data-table")!
      .shadowRoot!.querySelector<HTMLElement>('[data-filter="role"]')!;
    vi.mocked(api.listStaffPage).mockResolvedValue(page([], 0));
    await chooseOptions(role, ["staff"]);
    await flush(el);
    expect(list(el).people).toEqual([]);
    expect(api.listStaffPage).toHaveBeenCalledTimes(3);
    expect(api.listStaffPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: "User 999", roleIds: ["staff"], page: 0 }),
    );
  });

  it("saves details and access roles together even when the edited name leaves the filtered page", async () => {
    const person = { ...people[0]!, displayName: "Alias", telephone: null };
    const readPage = vi
      .fn()
      .mockResolvedValue({ rows: [person], page: 0, pageSize: 50, total: 1, anyPeople: true });
    const api = stubApi({
      listStaffPage: readPage,
      savePerson: vi.fn(async () => {
        readPage.mockResolvedValue({ rows: [], page: 0, pageSize: 50, total: 0, anyPeople: true });
      }),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);
    await typeSearch(el, "Alias");
    await openEdit(el, "p1");
    const edit = editForm(el);
    await edit.updateComplete;
    const roles = edit.shadowRoot!.querySelector<HTMLElement>('wt-combobox[name="accessRoles"]')!;
    await chooseOptions(roles, ["staff"]);
    await saveThroughEdit(el, "edit-display-name", "Zed");
    await vi.waitFor(() =>
      expect(api.savePerson).toHaveBeenCalledWith(
        "p1",
        expect.objectContaining({
          displayName: "Zed",
          accessRoles: { roleIds: ["staff"], expectedRoleIds: ["manager"] },
        }),
      ),
    );
    await vi.waitFor(async () => expect(await drawn(el)).toEqual([]));
    expect(edit.open).toBe(false);
    expect(api.savePerson).toHaveBeenCalledOnce();
  });

  it("keeps a failed row action open for retry and ignores invalid or self-disable requests", async () => {
    const api = stubApi({
      resetPin: vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValue(undefined),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
      currentPersonId: "p1",
    });
    await flush(el);
    for (const detail of [
      { personId: "missing", action: "reset-pin" },
      { personId: "p1", action: "invalid" },
      { personId: "p1", action: "disable" },
    ]) {
      list(el).dispatchEvent(new CustomEvent("person-action", { detail }));
      await flush(el);
      expect(el.shadowRoot!.querySelector("wt-dialog")!.open).toBe(false);
    }
    list(el).dispatchEvent(
      new CustomEvent("person-action", { detail: { personId: "p1", action: "reset-pin" } }),
    );
    await flush(el);
    const confirm = el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-row-action]")!;
    confirm.click();
    confirm.click();
    await flush(el);
    expect(api.resetPin).toHaveBeenCalledTimes(1);
    const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
    expect(dialog.open).toBe(true);
    const actions = dialog.querySelector("wt-form-actions")!;
    const message = await formMessageOf(actions);
    expect(message?.textContent).toBe(codeMessage("server.internal"));
    expect(dialog.shadowRoot!.querySelector(".footer")!.contains(message)).toBe(true);
    expect(actions.shadowRoot!.querySelector("[data-error]")).toBeNull();
    expect(dialog.textContent).not.toContain(codeMessage("server.internal"));
    confirm.click();
    await flush(el);
    expect(api.resetPin).toHaveBeenCalledTimes(2);
    expect(dialog.open).toBe(false);
  });

  it("loads the staff on connect and hands them to the list", async () => {
    const api = stubApi();
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);

    expect(api.listStaffPage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 0 }));
    expect(list(el).people).toEqual(people);
    const title = el.shadowRoot!.querySelector("h1");
    expect(title).not.toBeNull();
    const size = (token: string) => {
      const probe = document.createElement("span");
      probe.style.fontSize = `var(${token})`;
      el.shadowRoot!.append(probe);
      const value = getComputedStyle(probe).fontSize;
      probe.remove();
      return value;
    };
    expect(getComputedStyle(title!).fontSize).toBe(size("--wt-font-size-xl"));
  });

  it("opens the create form when the add button is clicked", async () => {
    const api = stubApi();
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);

    expect(form(el).open).toBe(false);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=add]")!.click();
    await el.updateComplete;
    expect(form(el).open).toBe(true);
  });

  it("says the dashboard's one no-matches sentence when the search hides every person, and its own sentence when there are none", async () => {
    const sentence = async (el: StaffScreen) => {
      await list(el).updateComplete;
      const table = list(el).shadowRoot!.querySelector("wt-data-table")!;
      await table.updateComplete;
      return table.shadowRoot!.querySelector(".empty .message")!.textContent;
    };
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api: stubApi(),
    });
    await flush(el);
    vi.mocked(el.api.listStaffPage).mockResolvedValue({
      rows: [],
      page: 0,
      pageSize: 50,
      total: 0,
      anyPeople: true,
    });
    el.shadowRoot!.querySelector("[data-test=search]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "zzz" }, bubbles: true, composed: true }),
    );
    await vi.waitFor(() =>
      expect(el.api.listStaffPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: "zzz" }),
      ),
    );
    await flush(el);
    expect(await drawn(el)).toEqual([]);
    expect(await sentence(el)).toBe(tableNoMatches());

    const none = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(none.el);
    expect(await sentence(none.el)).toBe(t("staff.empty"));
  });

  it("keeps the only Add button in the heading when Staff is empty", async () => {
    const api = stubApi({ listStaff: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);
    await list(el).updateComplete;

    const button = el.shadowRoot!.querySelector<HTMLElement>(".heading [data-test=add]")!;
    expect(el.shadowRoot!.querySelectorAll("[data-test=add]")).toHaveLength(1);
    expect(button.checkVisibility()).toBe(true);
    expect(button.textContent!.trim()).toBe(t("staff.add_user"));
    button.click();
    await el.updateComplete;
    expect(form(el).open).toBe(true);
  });

  async function pressAdd(el: StaffScreen): Promise<HTMLElement> {
    const button = el.shadowRoot!.querySelector<HTMLElement>(".heading [data-test=add]")!;
    button.focus();
    button.click();
    await el.updateComplete;
    expect(form(el).open).toBe(true);
    return button;
  }

  /** Lets a closing native dialog hand focus back, which it does a task after it closes. */
  async function afterDialogCloses(el: StaffScreen): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await el.updateComplete;
  }

  it("returns focus to Add after the first person is made", async () => {
    let rows: PersonSummary[] = [];
    const api = stubApi({
      listStaff: vi.fn(() => Promise.resolve(rows)),
      createPerson: vi.fn(() => {
        rows = people;
        return Promise.resolve({ id: "p1", invitationSent: true });
      }),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);
    const button = await pressAdd(el);
    await createThroughForm(el);
    await vi.waitFor(() => expect(form(el).open).toBe(false));
    await vi.waitFor(() => expect(list(el).people).toEqual(people));
    await afterDialogCloses(el);
    expect(el.shadowRoot!.activeElement).toBe(button);
  });

  it("returns focus to Add after Cancel", async () => {
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api: stubApi({ listStaff: vi.fn().mockResolvedValue([]) }),
    });
    await flush(el);
    const button = await pressAdd(el);
    form(el).shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!.click();
    await vi.waitFor(() => expect(form(el).open).toBe(false));
    await afterDialogCloses(el);
    expect(el.shadowRoot!.activeElement).toBe(button);
  });

  it("draws no add button in the staff table once people exist", async () => {
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api: stubApi(),
    });
    await flush(el);
    expect(list(el).querySelector("[slot=empty-action]")).toBeNull();
  });

  // If a dismiss left `formOpen` true, the next add click would be true→true and render nothing.
  it("reopens the create form after a dismiss", async () => {
    const api = stubApi();
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=add]")!.click();
    await el.updateComplete;
    expect(form(el).open).toBe(true);

    // `dialog.close()` fires `close` as a queued task, not a microtask, so wait for `wt-close` to
    // reach the screen.
    const dialog = await nativeDialog(el);
    const dismissed = new Promise<void>((resolve) =>
      el.addEventListener("wt-close", () => resolve(), { once: true }),
    );
    dialog.close();
    await dismissed;
    await el.updateComplete;
    expect(form(el).open).toBe(false);

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=add]")!.click();
    await el.updateComplete;
    expect(form(el).open).toBe(true);
  });

  it("keeps Add user available while tip lists load and if they fail", async () => {
    const read = deferred<null>();
    const api = stubApi({ tipSharing: vi.fn().mockReturnValue(read.promise) });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      viewerPermissions: ["venue.configure"],
      api,
    });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=add]")!.click();
    await flush(el);
    expect(form(el).open).toBe(true);
    read.reject({ code: "server.unavailable" });
    await flush(el);
    expect(form(el).open).toBe(true);
    expect(form(el).tips).toBeNull();
  });

  it.each([1, 3])(
    "only joins selected tip lists when adding a user with %i departments",
    async (count) => {
      const choice = { method: "hours" as const, from: "2026-12-01", personIds: ["p1"] };
      const api = stubApi({
        tipSharing: vi.fn().mockResolvedValue({
          today: "2026-12-26",
          people,
          departments: [
            { id: "d", name: "Deli", choice },
            { id: "b", name: "Bar", choice: null },
            { id: "r", name: "Restaurant", choice },
          ].slice(0, count),
        }),
      });
      const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
        canAdminister: true,
        viewerPermissions: ["venue.configure"],
        api,
      });
      await flush(el);
      const open = async () => {
        el.shadowRoot!.querySelector<HTMLElement>("[data-test=add]")!.click();
        await flush(el);
        return form(el).shadowRoot!;
      };
      const root = await open();
      if (count === 1) {
        const toggle = root.querySelector("wt-switch");
        expect(toggle?.checked).toBe(false);
        await userEvent.click(toggle!.shadowRoot!.querySelector("input")!);
      } else {
        const picker = root.querySelector(
          'wt-combobox[name="tips"]',
        ) as HTMLElementTagNameMap["wt-combobox"];
        expect(picker?.values).toEqual([]);
        expect(picker.options).toEqual([
          { value: "d", label: "Deli" },
          { value: "r", label: "Restaurant" },
        ]);
        picker.dispatchEvent(new CustomEvent("wt-change", { detail: { values: ["d"] } }));
      }
      await createThroughForm(el);
      await flush(el);
      expect(api.createPerson).toHaveBeenCalledWith({
        ...createdThroughForm,
        tipDepartmentIds: ["d"],
      });
      await open();
      await createThroughForm(el);
      expect(api.createPerson).toHaveBeenLastCalledWith(createdThroughForm);
    },
  );

  it("creates the person, reloads the list and closes the form on create-person", async () => {
    const api = stubApi();
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);
    expect(api.listStaff).toHaveBeenCalledTimes(1);

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=add]")!.click();
    await el.updateComplete;
    expect(form(el).open).toBe(true);

    await createThroughForm(el);
    await flush(el);

    expect(api.createPerson).toHaveBeenCalledWith(createdThroughForm);
    expect(api.listStaff).toHaveBeenCalledTimes(2);
    expect(form(el).open).toBe(false);
    expect(el.shadowRoot!.querySelector("wt-toast")?.message).toContain("invitación");
  });

  it("reports when the person was created but email delivery was unavailable", async () => {
    const api = stubApi({
      createPerson: vi.fn().mockResolvedValue({
        id: "p3",
        invitationSent: false,
        problem: "email.unconfigured",
        uncertain: false,
      }),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);
    await createThroughForm(el);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=invitation-status]")?.textContent).toContain(
      t("staff.invitation_unconfigured"),
    );
  });

  it("sends selected staff roles with the invitation only when scheduling is allowed", async () => {
    const listJobRoles = vi.fn().mockResolvedValue([{ id: "cook", name: "Cook", holderIds: [] }]);
    const api = stubApi({ listJobRoles });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=add]")!.click();
    await flush(el);
    const picker = () => form(el).shadowRoot!.querySelector('wt-combobox[name="jobRoles"]');
    expect(picker()).toBeNull();
    expect(listJobRoles).not.toHaveBeenCalled();
    listJobRoles.mockRejectedValueOnce({ code: "server.internal" });
    el.canManageSchedule = true;
    await flush(el);
    const retry = form(el).shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
    expect(retry?.parentElement?.textContent).toContain(t("device_profiles.roles_load_failed"));
    expect(picker()?.hasAttribute("disabled")).toBe(true);
    const panel = retry!.closest(".first-read-notice")!;
    expect(panel.getBoundingClientRect().top - picker()!.getBoundingClientRect().bottom).toBe(16);
    let resolve!: (roles: unknown[]) => void;
    listJobRoles.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    retry!.click();
    await flush(el);
    await expect.poll(() => form(el).shadowRoot!.querySelector("wt-placeholder")).not.toBeNull();
    expect(
      form(el).shadowRoot!.querySelector("wt-placeholder")!.getBoundingClientRect().height,
    ).toBeGreaterThan(0);
    resolve([{ id: "cook", name: "Cook", holderIds: [] }]);
    await flush(el);
    expect(picker()).not.toBeNull();
    picker()!.dispatchEvent(new CustomEvent("wt-change", { detail: { values: ["cook"] } }));
    await createThroughForm(el);
    await flush(el);
    expect(api.createPerson).toHaveBeenCalledWith({
      ...createdThroughForm,
      staffRoleIds: ["cook"],
    });
  });

  it("forwards the email into createPerson", async () => {
    const api = stubApi();
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=add]")!.click();
    await el.updateComplete;

    await createThroughForm(el, "forwarded@x.com");
    await flush(el);

    expect(api.createPerson).toHaveBeenCalledWith({
      ...createdThroughForm,
      email: "forwarded@x.com",
    });
  });

  it("renders person.email_taken from a rejected create under the add form's email field", async () => {
    const api = stubApi({
      createPerson: vi.fn().mockRejectedValue({ code: "person.email_taken" }),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=add]")!.click();
    await el.updateComplete;

    await createThroughForm(el, "dupe@x.com");
    await flush(el);

    expect(api.createPerson).toHaveBeenCalledTimes(1);
    expect(form(el).error).toBe("person.email_taken");
    await form(el).updateComplete;
    const email = form(el).shadowRoot!.querySelector("[data-test=email]")!;
    expect(email.getAttribute("error")).toBe(codeMessage("person.email_taken", "es-ES"));
    expect(await formErrorText(el)).toBeUndefined();
    expect(await nativeDisabled(form(el), "confirm")).toBe(false);
  });

  it("places a rejected create's params field under that field of the add form", async () => {
    const api = stubApi({
      createPerson: vi
        .fn()
        .mockRejectedValue({ code: "profile.invalid", params: { field: "lastNames" } }),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=add]")!.click();
    await el.updateComplete;

    await createThroughForm(el, "a@x.com");
    await flush(el);
    await form(el).updateComplete;

    expect(api.createPerson).toHaveBeenCalledTimes(1);
    const lastNames = form(el).shadowRoot!.querySelector("[data-test=last-names]")!;
    expect(lastNames.getAttribute("error")).toBe(codeMessage("profile.invalid", "es-ES"));
    expect(await nativeDisabled(form(el), "confirm")).toBe(false);
  });

  it("places a rejected edit's refusal under the field it names, leaving Save working", async () => {
    const api = stubApi({
      savePerson: vi
        .fn()
        .mockRejectedValue({ code: "person.email_taken", params: { email: "bea@x.com" } }),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);
    await openEdit(el, "p1");

    // The fixture's stored telephone is too short for the form's own check.
    typeInto(editForm(el), "edit-telephone", "+44 20 7946 0000");
    await saveThroughEdit(el, "edit-email", "bea@x.com");
    await flush(el);
    await editForm(el).updateComplete;

    expect(api.savePerson).toHaveBeenCalledTimes(1);

    const email = editForm(el).shadowRoot!.querySelector("[data-test=edit-email]")!;
    expect(email.getAttribute("error")).toBe(codeMessage("person.email_taken", "es-ES"));
    expect(await nativeDisabled(editForm(el), "save")).toBe(false);
  });

  it("does not carry a refusal's params field over to a later refusal without one", async () => {
    const savePerson = vi
      .fn()
      .mockRejectedValueOnce({ code: "management.request_invalid", params: { field: "email" } })
      .mockRejectedValueOnce({ code: "connection.failed" });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api: stubApi({ savePerson }),
    });
    await flush(el);
    await openEdit(el, "p1");
    await saveThroughEdit(el);
    await flush(el);
    await editForm(el).updateComplete;
    const email = editForm(el).shadowRoot!.querySelector("[data-test=edit-email]")!;
    expect(email.getAttribute("error")).toBe(codeMessage("management.request_invalid", "es-ES"));

    await saveThroughEdit(el);
    await flush(el);
    await editForm(el).updateComplete;
    expect(email.getAttribute("error")).toBe("");
    await editForm(el).shadowRoot!.querySelector("wt-form-actions")!.updateComplete;
    expect(await bottomOf(editForm(el))).toBe(codeMessage("connection.failed", "es-ES"));
  });

  it("opens the existing inactive user when a create reuses their email", async () => {
    const inactive = { ...people[1]!, email: "dupe@x.com" };
    const api = stubApi({
      listAccessRoles: vi.fn().mockResolvedValue(accessRoleChoices),
      listStaff: vi.fn().mockResolvedValue([people[0], inactive]),
      createPerson: vi.fn().mockRejectedValue({ code: "person.email_taken" }),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=add]")!.click();
    await el.updateComplete;
    // The form trims the email itself, so only a made-up event can reach the screen's own trim.
    form(el).dispatchEvent(
      new CustomEvent("create-person", {
        detail: {
          displayName: "Bea",
          firstNames: "Beatrice",
          lastNames: "Potter",
          telephone: null,
          roleIds: ["staff"],
          email: " DUPE@x.com ",
        },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);

    expect(form(el).open).toBe(false);
    expect(editForm(el).open).toBe(true);
    expect(editForm(el).person).toEqual(inactive);
    expect(editForm(el).shadowRoot!.querySelector("wt-banner")?.textContent?.trim()).toBe(
      fill("staff.disabled_email", { name: "Bea" }),
    );
  });

  it("puts the first Users read refusal and retry inside the table", async () => {
    const api = stubApi({
      listStaff: vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValue(people),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);

    expect((el as unknown as { errorKey: string | null }).errorKey).toBe("server.internal");
    const root = list(el).shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
    const banner = root.querySelector("[role=alert]")?.textContent;
    expect(banner).toContain(t("staff.load_error"));
    expect(banner).not.toContain("server.internal");
    expect(root.querySelector(".empty")).toBeNull();
    expect(root.querySelector(".pagination")).toBeNull();
    root.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await vi.waitFor(async () => expect(await drawn(el)).toHaveLength(people.length));
    expect(root.querySelector("[role=alert]")).toBeNull();
  });

  it("retries both first Users reads when both the access roles and the page fail", async () => {
    const listAccessRoles = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValue(accessRoleChoices);
    const listStaff = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValue(people);
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      api: stubApi({ listAccessRoles, listStaff }),
    });
    const root = list(el).shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
    const retry = () => root.querySelector<HTMLElement>("[data-first-read-retry]");
    await vi.waitFor(() => expect(retry()).not.toBeNull());
    retry()!.click();
    await vi.waitFor(async () => expect(await drawn(el)).toHaveLength(people.length));
    expect(listAccessRoles).toHaveBeenCalledTimes(2);
    expect(list(el).accessRoles).toEqual(accessRoleChoices);
    expect(retry()).toBeNull();
  });

  it("falls back to server.internal when the rejected staff load carries no code", async () => {
    const api = stubApi({ listStaff: vi.fn().mockRejectedValue({}) });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);

    expect((el as unknown as { errorKey: string | null }).errorKey).toBe("server.internal");
  });

  it("shows an error key when createPerson is rejected, without reloading or closing the form", async () => {
    const api = stubApi({
      createPerson: vi.fn().mockRejectedValue({ code: "pin.too_short" }),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=add]")!.click();
    await el.updateComplete;

    await createThroughForm(el);
    await flush(el);

    expect(api.createPerson).toHaveBeenCalledTimes(1);
    expect(api.listStaff).toHaveBeenCalledTimes(1);
    expect(form(el).open).toBe(true);
    expect((el as unknown as { errorKey: string | null }).errorKey).toBe("pin.too_short");
  });

  // The page-level banner sits behind the modal's backdrop, so while the form is open the error is
  // shown inside it instead.
  it("routes a rejected create's error into the dialog and suppresses the page banner", async () => {
    const api = stubApi({ createPerson: vi.fn().mockRejectedValue({ code: "pin.too_short" }) });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=add]")!.click();
    await el.updateComplete;

    await createThroughForm(el);
    await flush(el);

    expect(form(el).error).toBe("pin.too_short");
    expect(await formErrorText(el)).toContain(codeMessage("pin.too_short", "es-ES"));
    expect(await formErrorText(el)).not.toContain("pin.too_short");
    expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
  });

  it("falls back to server.internal when a rejected create carries no code", async () => {
    const api = stubApi({ createPerson: vi.fn().mockRejectedValue({}) });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=add]")!.click();
    await el.updateComplete;
    await createThroughForm(el);
    await flush(el);

    expect((el as unknown as { errorKey: string | null }).errorKey).toBe("server.internal");
  });

  it("drops a duplicate create-person event after the form's button starts the held create", async () => {
    let finish!: (value: { id: string; invitationSent: boolean }) => void;
    const api = stubApi({
      createPerson: vi.fn(
        () =>
          new Promise<{ id: string; invitationSent: boolean }>((resolve) => {
            finish = resolve;
          }),
      ),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);

    el.shadowRoot!.querySelector<HTMLElement>("[data-test=add]")!.click();
    await el.updateComplete;

    await createThroughForm(el);
    expect(api.createPerson).toHaveBeenCalledTimes(1);
    // The form disables its button while busy, so only a made-up event can reach the screen's guard.
    form(el).dispatchEvent(
      new CustomEvent("create-person", {
        detail: createdThroughForm,
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);

    expect(api.createPerson).toHaveBeenCalledTimes(1);
    finish({ id: "p3", invitationSent: true });
    await flush(el);
  });
});

describe("staff-screen — row edit", () => {
  it("opens the edit dialog for the person named by edit-person", async () => {
    const api = stubApi();
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);

    expect(editForm(el).open).toBe(false);
    await openEdit(el, "p1");
    expect(editForm(el).open).toBe(true);
    expect(editForm(el).person).toEqual(people[0]);
  });

  it("hands focus back to the clicked row's button when the edit dialog closes, in a browser that does not focus a clicked button", async () => {
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api: stubApi(),
    });
    await flush(el);
    await list(el).updateComplete;
    const table = list(el).shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    // Stands in for a browser that does not focus a clicked button: the dialog then has nothing of its own to return to.
    table.shadowRoot!.addEventListener("mousedown", (event) => event.preventDefault(), {
      capture: true,
    });
    const { button } = await clickRowBlank(
      table.shadowRoot!.querySelector('tbody tr[data-row-key="p2"] td:first-child')!,
    );
    await el.updateComplete;
    expect(editForm(el).open).toBe(true);
    expect(editForm(el).person).toEqual(people[1]);
    expect(table.shadowRoot!.activeElement).not.toBe(button);

    await editForm(el).updateComplete;
    editForm(el).shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!.click();
    await expect.poll(() => table.shadowRoot!.activeElement).toBe(button);
    expect(editForm(el).open).toBe(false);
  });

  it("ignores an edit-person for an unknown id (no dialog opens)", async () => {
    const api = stubApi();
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);

    await openEdit(el, "nope-not-a-real-id");
    expect(editForm(el).open).toBe(false);
  });

  it("saves all editable fields atomically and reloads the list", async () => {
    const api = stubApi({
      getLocales: vi.fn().mockResolvedValue({
        locales: [
          { code: "en-GB", label: "English" },
          { code: "es-ES", label: "Español" },
        ],
        venueDefault: "en-GB",
        loginDefault: "en-GB",
        venueName: "Venue",
      }),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);
    await openEdit(el, "p1");

    const details = {
      displayName: "Ada L",
      firstNames: "Augusta Ada",
      lastNames: "King",
      telephone: "+44 21 7946 0000",
      email: "ada@example.com",
      locale: "es-ES",
    };
    const locale = editForm(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      'wt-combobox[name="locale"]',
    )!;
    await vi.waitFor(() => expect(locale.disabled).toBe(false));
    await chooseOption(locale, "es-ES");
    typeInto(editForm(el), "edit-first-names", details.firstNames);
    typeInto(editForm(el), "edit-last-names", details.lastNames);
    typeInto(editForm(el), "edit-display-name", details.displayName);
    typeInto(editForm(el), "edit-email", details.email);
    await saveThroughEdit(el, "edit-telephone", details.telephone);
    await flush(el);

    expect(api.savePerson).toHaveBeenCalledTimes(1);
    expect(api.savePerson).toHaveBeenCalledWith("p1", details);
    expect(api.listStaff).toHaveBeenCalledTimes(2);
  });

  it.each([null, "en-GB"])(
    "omits unchanged language (%s) across onboarding contact saves",
    async (initialLocale) => {
      let savedLocale: string | null = initialLocale;
      const writes: Record<string, unknown>[] = [];
      const api = new DashboardApi("", async (path, init) => {
        if (init?.method === "PUT") {
          writes.push(JSON.parse(String(init.body)));
          return new Response(null, { status: 204 });
        }
        const value = String(path).includes("/staff/page")
          ? {
              rows: [{ ...people[0]!, telephone: null, locale: savedLocale }],
              page: 0,
              pageSize: 50,
              total: 1,
              anyPeople: true,
            }
          : String(path).endsWith("/locales")
            ? {
                locales: [
                  { code: "en-GB", label: "English" },
                  { code: "es-ES", label: "Español" },
                ],
                venueDefault: "en-GB",
                loginDefault: "en-GB",
                venueName: "Venue",
              }
            : accessRoleChoices;
        return new Response(JSON.stringify(value), {
          headers: { "content-type": "application/json" },
        });
      });
      const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
        api,
        canAdminister: true,
      });
      await vi.waitFor(() => expect(list(el).people).toHaveLength(1));
      await openEdit(el, "p1");
      const roles = editForm(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
        'wt-combobox[name="accessRoles"]',
      )!;
      await vi.waitFor(() => expect(roles.disabled).toBe(false));
      await chooseOptions(roles, ["staff"]);
      savedLocale = "es-ES";
      await saveThroughEdit(el);
      await vi.waitFor(() => expect(editForm(el).open).toBe(false));
      await vi.waitFor(() => expect(list(el).people[0]?.locale).toBe("es-ES"));
      await openEdit(el, "p1");
      expect(editForm(el).person?.locale).toBe("es-ES");
      expect(writes).toHaveLength(1);
      expect(writes[0]).not.toHaveProperty("locale");
      await saveThroughEdit(el, "edit-telephone", "+44 20 7946 0001");
      await vi.waitFor(() => expect(writes).toHaveLength(2));
      expect(writes[1]).not.toHaveProperty("locale");
    },
  );

  it("resends an invitation and reports delivery after closing the edit dialog", async () => {
    const api = stubApi();
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);
    await openEdit(el, "p1");

    editForm(el).dispatchEvent(
      new CustomEvent("resend-invitation", { bubbles: true, composed: true }),
    );
    await flush(el);

    expect(api.resendInvitation).toHaveBeenCalledWith("p1");
    expect(editForm(el).open).toBe(false);
    expect(el.shadowRoot!.querySelector("wt-toast")?.message).toContain("invitación");
  });

  it("shows the thrown code and keeps the dialog open when an edit action is rejected", async () => {
    const api = stubApi({
      savePerson: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);
    await openEdit(el, "p1");

    await saveThroughEdit(el);
    await flush(el);

    expect((el as unknown as { errorKey: string | null }).errorKey).toBe(
      "authorization.not_permitted",
    );
    expect(editForm(el).open).toBe(true);
  });

  // The page-level banner sits behind the modal's backdrop, so while the dialog is open the error is
  // shown inside it instead.
  it("routes a rejected edit action's error into the dialog and suppresses the page banner", async () => {
    const api = stubApi({
      savePerson: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);
    await openEdit(el, "p1");

    await saveThroughEdit(el);
    await flush(el);

    expect(editForm(el).error).toBe("authorization.not_permitted");
    await editForm(el).shadowRoot!.querySelector("wt-form-actions")!.updateComplete;
    expect(await bottomOf(editForm(el))).toBe(codeMessage("authorization.not_permitted", "es-ES"));
    expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
  });

  const saveDetails = {
    displayName: "Ada",
    firstNames: "Ada",
    lastNames: "Lovelace",
    telephone: null,
    email: "ada@x.com",
    locale: null,
  };
  function dispatchSave(el: StaffScreen): void {
    editForm(el).dispatchEvent(
      new CustomEvent("save-person", { detail: saveDetails, bubbles: true, composed: true }),
    );
  }

  it("falls back to server.internal when a rejected edit action carries no code", async () => {
    const api = stubApi({ savePerson: vi.fn().mockRejectedValue({}) });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);
    await openEdit(el, "p1");

    await saveThroughEdit(el);
    await flush(el);

    expect((el as unknown as { errorKey: string | null }).errorKey).toBe("server.internal");
  });

  it("drops a duplicate save-person event after Save starts the held write", async () => {
    let finish!: () => void;
    const api = stubApi({
      savePerson: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      ),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);
    await openEdit(el, "p1");

    await saveThroughEdit(el);
    expect(api.savePerson).toHaveBeenCalledTimes(1);
    // The form disables Save while busy, so only a made-up event can reach the screen's guard.
    dispatchSave(el);
    await flush(el);

    expect(api.savePerson).toHaveBeenCalledTimes(1);
    finish();
    await flush(el);
  });

  it("drops an edit action that arrives with no person open", async () => {
    const api = stubApi();
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);
    // No openEdit(): editingPerson is null and the edit form is closed, so only a made-up event reaches the screen.
    dispatchSave(el);
    await flush(el);

    expect(api.savePerson).not.toHaveBeenCalled();
  });

  it("closes the edit dialog on wt-close and can reopen it", async () => {
    const api = stubApi();
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      ...allStatuses,
      canAdminister: true,
      api,
    });
    await flush(el);
    await openEdit(el, "p1");
    expect(editForm(el).open).toBe(true);

    editForm(el).dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
    await el.updateComplete;
    expect(editForm(el).open).toBe(false);
    expect(editForm(el).person).toBeNull();

    await openEdit(el, "p2");
    expect(editForm(el).open).toBe(true);
    expect(editForm(el).person).toEqual(people[1]);
  });
});

it("refreshes displayed people when their data changes elsewhere", async () => {
  const liveData = new LiveData();
  const api = Object.assign(stubApi(), { liveData });
  const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
    canAdminister: true,
    api,
  });
  const rows = (): unknown[] => (el as unknown as Record<string, unknown[]>)["people"]!;
  await vi.waitFor(() => expect(rows()?.length).toBeGreaterThan(0));
  vi.mocked(api.listStaff).mockResolvedValue([]);
  liveData.invalidate([{ type: "persons", id: "changed-elsewhere" }]);
  await vi.waitFor(() => expect(rows()).toEqual([]));
  expect(api.listStaff).toHaveBeenCalledTimes(2);
});

describe("staff-screen after the server comes back", () => {
  beforeEach(() => {
    const { lang } = document.documentElement;
    document.documentElement.lang = currentLocale();
    onTestFinished(() => {
      document.documentElement.lang = lang;
    });
  });

  const down = { code: "connection.failed" };
  const alert = (el: StaffScreen) =>
    (
      el.shadowRoot!.querySelector("[role=alert]") ??
      list(el).shadowRoot!.querySelector("wt-data-table")!.shadowRoot!.querySelector("[role=alert]")
    )?.textContent?.trim() ?? null;
  const shownPeople = (el: StaffScreen) =>
    (el as unknown as { people: PersonSummary[] }).people.map(({ personId }) => personId);
  const rowError = (el: StaffScreen) =>
    el.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-dialog wt-form-actions")!
      .error;

  it("clears a failed first load's message once the server answers again", async () => {
    const api = Object.assign(stubApi({ listStaff: vi.fn().mockRejectedValue(down) }), {
      liveData: new LiveData(),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      ...allStatuses,
      canAdminister: true,
      api,
    });
    await vi.waitFor(() =>
      expect(alert(el)).toBe(readStateCopy(document.documentElement.lang).unreachable),
    );
    vi.mocked(api.listStaff).mockResolvedValue(people);
    api.liveData.refresh();
    await vi.waitFor(() => expect(alert(el)).toBeNull());
    expect(shownPeople(el)).toEqual(["p1", "p2"]);
  });

  it("clears a failed refresh's message once the server answers again", async () => {
    const api = Object.assign(stubApi(), { liveData: new LiveData() });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      ...allStatuses,
      canAdminister: true,
      api,
    });
    await vi.waitFor(() => expect(shownPeople(el)).toEqual(["p1", "p2"]));
    vi.mocked(api.listStaff).mockRejectedValue(down);
    api.liveData.refresh();
    await vi.waitFor(() => expect(alert(el)).toBe(readStateCopy(currentLocale()).unreachable));
    vi.mocked(api.listStaff).mockResolvedValue([people[0]!]);
    api.liveData.refresh();
    await vi.waitFor(() => expect(alert(el)).toBeNull());
    expect(shownPeople(el)).toEqual(["p1"]);
  });

  it("keeps a later refusal's message when an earlier failed refresh recovers", async () => {
    const api = Object.assign(
      stubApi({ resetPin: vi.fn().mockRejectedValue({ code: "server.internal" }) }),
      { liveData: new LiveData() },
    );
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      ...allStatuses,
      canAdminister: true,
      api,
    });
    await vi.waitFor(() => expect(shownPeople(el)).toEqual(["p1", "p2"]));
    vi.mocked(api.listStaff).mockRejectedValue(down);
    api.liveData.refresh();
    await vi.waitFor(() => expect(alert(el)).toBe(readStateCopy(currentLocale()).unreachable));
    list(el).dispatchEvent(
      new CustomEvent("person-action", {
        detail: { personId: "p1", action: "reset-pin" },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-row-action]")!.click();
    await vi.waitFor(() => expect(rowError(el)).toBe(codeMessage("server.internal")));
    vi.mocked(api.listStaff).mockResolvedValue(people);
    api.liveData.refresh();
    await vi.waitFor(() => expect(api.listStaff).toHaveBeenCalledTimes(3));
    await flush(el);
    expect(rowError(el)).toBe(codeMessage("server.internal"));
  });

  it("keeps a row action's connection failure through a failed re-read and the reads' recovery", async () => {
    const api = Object.assign(stubApi({ resetPin: vi.fn().mockRejectedValue(down) }), {
      liveData: new LiveData(),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      ...allStatuses,
      canAdminister: true,
      api,
    });
    await vi.waitFor(() => expect(shownPeople(el)).toEqual(["p1", "p2"]));
    vi.mocked(api.listStaff).mockRejectedValue(down);
    api.liveData.refresh();
    await vi.waitFor(() => expect(alert(el)).toBe(readStateCopy(currentLocale()).unreachable));
    list(el).dispatchEvent(
      new CustomEvent("person-action", {
        detail: { personId: "p1", action: "reset-pin" },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-row-action]")!.click();
    await vi.waitFor(() => expect(rowError(el)).toBe(codeMessage("connection.failed")));
    api.liveData.refresh();
    await vi.waitFor(() => expect(api.listStaff).toHaveBeenCalledTimes(3));
    await flush(el);

    vi.mocked(api.listStaff).mockResolvedValue([people[0]!]);
    api.liveData.refresh();
    await vi.waitFor(() => expect(shownPeople(el)).toEqual(["p1"]));
    await flush(el);
    expect(rowError(el)).toBe(codeMessage("connection.failed"));
  });
});

describe("staff-screen — row actions, filters and edit races", () => {
  function rowAction(el: StaffScreen, personId: string, action: string): void {
    list(el).dispatchEvent(
      new CustomEvent("person-action", {
        detail: { personId, action },
        bubbles: true,
        composed: true,
      }),
    );
  }
  const rowDialog = (el: StaffScreen) => el.shadowRoot!.querySelector("wt-dialog")!;
  const confirmRow = (el: StaffScreen) =>
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-row-action]")!.click();

  it.each([
    ["disable", "Disable Ada?", "Disable"],
    ["reset-login", "Reset the login for Ada?", "Reset login"],
    ["reset-pin", "Reset the PIN for Ada?", "Reset PIN"],
    ["reactivate", "Enable Bea and send an invitation?", "Enable and send invitation"],
    ["resend-invitation", "Send a new invitation to Ada?", "Send new invitation"],
  ])("names the person and the action for %s", async (action, heading, label) => {
    setLocale("en-GB");
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api: stubApi(),
    });
    await flush(el);
    rowAction(el, action === "reactivate" ? "p2" : "p1", action);
    await flush(el);
    expect(rowDialog(el).heading).toBe(heading);
    expect(rowDialog(el).querySelector("[data-test=confirm-row-action]")!.textContent!.trim()).toBe(
      label,
    );
    if (action === "disable")
      expect(rowDialog(el).querySelector("p")!.textContent!.trim()).toBe(
        "This signs the user out, removes all their login methods and ends their place in any tips list.",
      );
  });

  it("ignores another row's action while a confirmed one is still in flight", async () => {
    let finish!: () => void;
    const api = stubApi({
      resetPin: vi.fn().mockReturnValue(
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
      ),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);
    rowAction(el, "p1", "reset-pin");
    await flush(el);
    confirmRow(el);
    rowAction(el, "p2", "reset-login");
    await flush(el);
    expect(rowDialog(el).heading).toBe(fill("person.question_reset-pin", { name: "Ada" }));
    finish();
    await flush(el);
    expect(api.resetLogin).not.toHaveBeenCalled();
    expect(rowDialog(el).open).toBe(false);
  });

  it("refuses to disable a person who has become the signed-in one after the dialog opened", async () => {
    const api = stubApi();
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      ...allStatuses,
      canAdminister: true,
      api,
      currentPersonId: "p1",
    });
    await flush(el);
    rowAction(el, "p2", "disable");
    await flush(el);
    expect(rowDialog(el).open).toBe(true);
    el.currentPersonId = "p2";
    await flush(el);
    confirmRow(el);
    await flush(el);
    expect(api.deactivatePerson).not.toHaveBeenCalled();
    expect(rowDialog(el).open).toBe(true);
  });

  it("confirms enabling, then reports that the invitation email is not configured", async () => {
    const api = stubApi({
      reactivatePerson: vi.fn().mockResolvedValue({
        invitationSent: false,
        problem: "email.unconfigured",
        uncertain: false,
      }),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      ...allStatuses,
      canAdminister: true,
      api,
    });
    await flush(el);
    rowAction(el, "p2", "reactivate");
    await flush(el);
    expect(rowDialog(el).querySelector("p")!.textContent!.trim()).toBe(t("person.confirm_enable"));
    confirmRow(el);
    await flush(el);
    expect(api.reactivatePerson).toHaveBeenCalledExactlyOnceWith("p2");
    expect(el.shadowRoot!.querySelector("[data-test=invitation-status]")!.textContent!.trim()).toBe(
      t("staff.invitation_unconfigured"),
    );
  });

  it.each([
    {
      locale: "en-GB",
      words:
        "This user has no email address, so no invitation can be sent and nothing was changed.",
    },
    {
      locale: "es-ES",
      words:
        "Este usuario no tiene correo electrónico, así que no se le puede enviar una invitación y no se ha cambiado nada.",
    },
  ])(
    "keeps the enable dialog open and explains why an invitation cannot be sent ($locale)",
    async ({ locale, words }) => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const api = stubApi({
          reactivatePerson: vi
            .fn()
            .mockRejectedValue({ code: "person.email_missing", params: { personId: "p2" } }),
        });
        const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
          ...allStatuses,
          canAdminister: true,
          canChangeEmail: true,
          api,
        });
        await flush(el);
        rowAction(el, "p2", "reactivate");
        await flush(el);
        confirmRow(el);
        await flush(el);
        expect(rowDialog(el).open).toBe(true);
        expect(
          el.shadowRoot!.querySelector<HTMLElement & { error: string }>(
            "wt-dialog wt-form-actions",
          )!.error,
        ).toBe(words);
        expect(el.shadowRoot!.querySelector("[data-test=invitation-status]")).toBeNull();
        expect(el.shadowRoot!.querySelector("[data-test=row-admin-sign-in]")).toBeNull();
      } finally {
        setLocale(previous);
      }
    },
  );

  it.each([
    {
      locale: "en-GB",
      words:
        "Another account already uses this name, so this account was not re-enabled. The working-time export lists both accounts' hours.",
    },
    {
      locale: "es-ES",
      words:
        "Otra cuenta ya usa este nombre, así que esta cuenta no se ha vuelto a habilitar. La exportación del registro de jornada lista las horas de ambas cuentas.",
    },
  ])(
    "keeps the enable dialog open and says another account uses this name ($locale)",
    async ({ locale, words }) => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const api = stubApi({
          reactivatePerson: vi.fn().mockRejectedValue({
            code: "person.display_name_taken",
            params: { displayName: "Ana" },
          }),
        });
        const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
          ...allStatuses,
          canAdminister: true,
          canChangeEmail: true,
          api,
        });
        await flush(el);
        rowAction(el, "p2", "reactivate");
        await flush(el);
        confirmRow(el);
        await flush(el);
        expect(rowDialog(el).open).toBe(true);
        expect(
          el.shadowRoot!.querySelector<HTMLElement & { error: string }>(
            "wt-dialog wt-form-actions",
          )!.error,
        ).toBe(words);
      } finally {
        setLocale(previous);
      }
    },
  );

  it.each([
    {
      locale: "en-GB",
      words:
        "This user has no email address, so no invitation can be sent and nothing was changed. Adding one needs permission to change other people's email addresses. Signing in as an administrator ends your current session.",
      button: "Sign in as an administrator",
    },
    {
      locale: "es-ES",
      words:
        "Este usuario no tiene correo electrónico, así que no se le puede enviar una invitación y no se ha cambiado nada. Para añadirlo hace falta permiso para cambiar el correo de otras personas. Iniciar sesión como administrador cierra tu sesión actual.",
      button: "Iniciar sesión como administrador",
    },
  ])(
    "offers an administrator's sign-in when this user cannot add the missing email ($locale)",
    async ({ locale, words, button }) => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const api = stubApi({
          resetLogin: vi
            .fn()
            .mockRejectedValue({ code: "person.email_missing", params: { personId: "p2" } }),
        });
        const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
          ...allStatuses,
          canAdminister: true,
          canChangeEmail: false,
          api,
        });
        await flush(el);
        rowAction(el, "p2", "reset-login");
        await flush(el);
        confirmRow(el);
        await flush(el);
        expect(rowDialog(el).open).toBe(true);
        expect(
          el.shadowRoot!.querySelector<HTMLElement & { error: string }>(
            "wt-dialog wt-form-actions",
          )!.error,
        ).toBe(words);
        const signIn = rowDialog(el).querySelector<HTMLElement>("[data-test=row-admin-sign-in]")!;
        expect(signIn.tagName).toBe("WT-BUTTON");
        expect(signIn.textContent!.trim()).toBe(button);
        const events: Event[] = [];
        el.addEventListener("admin-sign-in", (event) => events.push(event));
        signIn.click();
        expect(events).toHaveLength(1);
        expect(events[0]!.bubbles).toBe(true);
        expect(events[0]!.composed).toBe(true);
      } finally {
        setLocale(previous);
      }
    },
  );

  it("confirms a row's resend-invitation and reports delivery", async () => {
    const api = stubApi();
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);
    rowAction(el, "p1", "resend-invitation");
    await flush(el);
    expect(rowDialog(el).querySelector("p")).toBeNull();
    expect(rowDialog(el).querySelector("[data-test=confirm-row-action]")!.textContent!.trim()).toBe(
      t("person.resend_invitation"),
    );
    confirmRow(el);
    await flush(el);
    expect(api.resendInvitation).toHaveBeenCalledExactlyOnceWith("p1");
    expect(el.shadowRoot!.querySelector("wt-toast")!.message).toBe(t("staff.invitation_sent"));
  });

  it("cancels a row confirmation without calling the API", async () => {
    const api = stubApi();
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);
    rowAction(el, "p1", "reset-login");
    await flush(el);
    rowDialog(el).querySelector<HTMLElement>("wt-button[slot=cancel]")!.click();
    await flush(el);
    expect(rowDialog(el).open).toBe(false);
    expect(api.resetLogin).not.toHaveBeenCalled();
  });

  it("sends each selected status in a fresh page request", async () => {
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", { api: stubApi() });
    await flush(el);
    expect(el.api.listStaffPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: "all", page: 0 }),
    );
    const status = list(el)
      .shadowRoot!.querySelector("wt-data-table")!
      .shadowRoot!.querySelector<HTMLElement>('[data-filter="status"]')!;
    for (const value of ["active", "pending", "suspended", "all", "current"]) {
      await chooseOption(status, value);
      await vi.waitFor(() =>
        expect(el.api.listStaffPage).toHaveBeenLastCalledWith(
          expect.objectContaining({ status: value, page: 0 }),
        ),
      );
    }
  });

  it("drops a resend-invitation from a closed edit dialog and a second one while the first runs", async () => {
    let finish!: (value: {
      invitationSent: boolean;
      problem?: "email.unconfigured";
      uncertain?: boolean;
    }) => void;
    const api = stubApi({
      resendInvitation: vi.fn().mockReturnValue(
        new Promise((resolve) => {
          finish = resolve;
        }),
      ),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);
    const resend = () =>
      editForm(el).dispatchEvent(
        new CustomEvent("resend-invitation", { bubbles: true, composed: true }),
      );
    resend();
    await flush(el);
    expect(api.resendInvitation).not.toHaveBeenCalled();
    await openEdit(el, "p1");
    resend();
    resend();
    finish({ invitationSent: false, problem: "email.unconfigured", uncertain: false });
    await flush(el);
    expect(api.resendInvitation).toHaveBeenCalledExactlyOnceWith("p1");
    expect(el.shadowRoot!.querySelector("[data-test=invitation-status]")!.textContent!.trim()).toBe(
      t("staff.invitation_unconfigured"),
    );
  });

  it("keeps the edit dialog open with the refusal when a resend-invitation is rejected", async () => {
    const api = stubApi({
      resendInvitation: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);
    await openEdit(el, "p1");
    editForm(el).dispatchEvent(
      new CustomEvent("resend-invitation", { bubbles: true, composed: true }),
    );
    await flush(el);
    expect(editForm(el).open).toBe(true);
    expect(editForm(el).error).toBe("authorization.not_permitted");
    expect(el.shadowRoot!.querySelector("[data-test=invitation-status]")).toBeNull();
  });

  describe("an edit dialog opened while the post-save reload is in flight", () => {
    async function openDuringReload(reloaded: PersonSummary[]): Promise<StaffScreen> {
      let finishReload!: (value: PersonSummary[]) => void;
      const api = stubApi({
        listStaff: vi
          .fn()
          .mockResolvedValueOnce(people)
          .mockReturnValueOnce(
            new Promise((resolve) => {
              finishReload = resolve;
            }),
          ),
      });
      const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
        ...allStatuses,
        canAdminister: true,
        api,
      });
      await flush(el);
      await openEdit(el, "p1");
      // The saved dialog's native close lands a task later; waiting for it keeps this test about
      // the next open alone.
      const closed = new Promise((resolve) =>
        editForm(el).addEventListener("wt-close", resolve, { once: true }),
      );
      await saveThroughEdit(el);
      await flush(el);
      await closed;
      expect(api.listStaff).toHaveBeenCalledTimes(2);
      expect(editForm(el).open).toBe(false);
      await openEdit(el, "p2");
      finishReload(reloaded);
      await flush(el);
      return el;
    }

    it("shows the reloaded copy of its person", async () => {
      const renamed = { ...people[1]!, displayName: "Beatrice" };
      const el = await openDuringReload([people[0]!, renamed]);
      expect(editForm(el).open).toBe(true);
      expect(editForm(el).person).toEqual(renamed);
    });

    it("keeps the person it opened with when the reload no longer lists them", async () => {
      const el = await openDuringReload([people[0]!]);
      expect(editForm(el).open).toBe(true);
      expect(editForm(el).person).toEqual(people[1]);
    });
  });

  it("keeps a failed edit's message and field when an earlier row action completes after it", async () => {
    let finish!: () => void;
    const api = stubApi({
      resetPin: vi.fn().mockReturnValue(
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
      ),
      savePerson: vi
        .fn()
        .mockRejectedValue({ code: "person.email_taken", params: { field: "email" } }),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api,
    });
    await flush(el);
    rowAction(el, "p1", "reset-pin");
    await flush(el);
    confirmRow(el);
    await vi.waitFor(() => expect(api.resetPin).toHaveBeenCalledTimes(1));
    await openEdit(el, "p1");
    // The fixture's stored telephone is too short for the form's own check.
    typeInto(editForm(el), "edit-telephone", "+44 20 7946 0000");
    await saveThroughEdit(el, "edit-email", "bea@x.com");
    await vi.waitFor(() => expect(editForm(el).error).toBe("person.email_taken"));

    const reads = vi.mocked(api.listStaff).mock.calls.length;
    finish();
    await vi.waitFor(() => expect(api.listStaff).toHaveBeenCalledTimes(reads + 1));
    await flush(el);
    expect(editForm(el).open).toBe(true);
    expect(editForm(el).error).toBe("person.email_taken");
    expect(editForm(el).errorField).toBe("email");
  });
});

describe("staff-screen filter fields", () => {
  type Field = HTMLElement & {
    type: string;
    name: string;
    label: string;
    hideLabel: boolean;
    search: string;
    value: string;
    values: string[];
    options: { value: string; label: string }[];
  };
  const field = (el: StaffScreen, selector: string) =>
    (el.shadowRoot!.querySelector(selector) ??
      list(el)
        .shadowRoot!.querySelector("wt-data-table")!
        .shadowRoot!.querySelector(selector)) as Field | null;

  it.each([
    { width: 390, showChooser: false },
    { width: 1280, showChooser: true },
  ])(
    "keeps Search and Filters on one line and opens usable filters at $width px",
    async ({ width, showChooser }) => {
      const previous = { width: window.innerWidth, height: window.innerHeight };
      await page.viewport(width, 900);
      try {
        const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
          api: stubApi(),
        });
        await flush(el);
        const table = list(el).shadowRoot!.querySelector("wt-data-table")!;
        const search = field(el, "[data-test=search]")!;
        const trigger = table.shadowRoot!.querySelector<HTMLButtonElement>(".filters-trigger")!;
        await vi.waitFor(() => {
          const chooser = table.shadowRoot!.querySelector<HTMLElement>(".columns-trigger");
          expect(Boolean(chooser)).toBe(showChooser);
          const searchBox = search.getBoundingClientRect();
          expect(searchBox.width).toBeGreaterThan(0);
          for (const control of chooser ? [trigger, chooser] : [trigger]) {
            const controlBox = control.getBoundingClientRect();
            expect(controlBox.top).toBeLessThan(searchBox.bottom);
            expect(controlBox.bottom).toBeGreaterThan(searchBox.top);
          }
        });
        expect(trigger.getAttribute("aria-label")).toBe(tableDefaultWords(currentLocale()).filters);
        await userEvent.click(trigger);
        const role = field(el, '[data-filter="role"]')!;
        const status = field(el, '[data-filter="status"]')!;
        expect(role.getBoundingClientRect().width).toBeGreaterThan(0);
        expect(status.getBoundingClientRect().width).toBeGreaterThan(0);
        await chooseOption(status, "current");
        await chooseOptions(role, ["manager"]);
        await vi.waitFor(() =>
          expect(trigger.getAttribute("aria-label")).toBe(
            `${tableDefaultWords(currentLocale()).filters} 2`,
          ),
        );
        await userEvent.click(
          table.shadowRoot!.querySelector<HTMLButtonElement>(".filters-clear-all")!,
        );
        await vi.waitFor(() =>
          expect(el.api.listStaffPage).toHaveBeenLastCalledWith(
            expect.objectContaining({ roleIds: [], status: "all", page: 0 }),
          ),
        );
        expect(role.values).toEqual([]);
        expect(status.value).toBe("");
        expect(trigger.getAttribute("aria-label")).toBe(tableDefaultWords(currentLocale()).filters);
      } finally {
        await page.viewport(previous.width, previous.height);
      }
    },
  );

  it("tells the table when the first Users page is loading", async () => {
    let reply!: (rows: PersonSummary[]) => void;
    const read = new Promise<PersonSummary[]>((resolve) => {
      reply = resolve;
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      api: stubApi({ listStaff: vi.fn().mockReturnValue(read) }),
    });
    const subject = list(el).shadowRoot!.querySelector("wt-data-table")!;
    await subject.updateComplete;
    expect(subject.loading).toBe(true);
    reply(people);
    await vi.waitFor(() => expect(subject.rows).toHaveLength(people.length));
    expect(subject.loading).toBe(false);
  });

  it("names chosen filters and uses the empty role choice when its tag is removed", async () => {
    setLocale("en-GB");
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", { api: stubApi() });
    await flush(el);
    const root = list(el).shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
    expect(root.querySelector(".filter-tag")).toBeNull();
    await userEvent.click(root.querySelector<HTMLButtonElement>(".filters-trigger")!);
    await chooseOption(field(el, '[data-filter="status"]')!, "current");
    await userEvent.click(root.querySelector<HTMLButtonElement>(".filters-close")!);
    await expect
      .element(
        page.getByRole("button", {
          name: "Remove Status: Current",
          exact: true,
        }),
        { timeout: 1000 },
      )
      .toBeVisible();
    await userEvent.click(root.querySelector<HTMLButtonElement>(".filters-trigger")!);
    await chooseOptions(field(el, '[data-filter="role"]')!, ["staff", "admin"]);
    await userEvent.click(root.querySelector<HTMLButtonElement>(".filters-close")!);
    const roles = page.getByRole("button", {
      name: `Remove ${t("staff.filter_role")}: ${roleName("staff")}, ${roleName("admin")}`,
    });
    await userEvent.click(roles);
    await vi.waitFor(() =>
      expect(el.api.listStaffPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ roleIds: [], status: "current" }),
      ),
    );
    expect(field(el, '[data-filter="role"]')!.values).toEqual([]);
  });

  it("drops a deleted access role from the Users filter after a live refresh", async () => {
    const liveData = new LiveData();
    const role = { ...accessRoleChoices[0]!, id: "trainee", builtInKey: null, name: "Trainee" };
    const client = Object.assign(
      stubApi({
        listAccessRoles: vi.fn().mockResolvedValue([...accessRoleChoices, role]),
      }),
      { liveData },
    );
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", { api: client });
    await flush(el);
    const root = list(el).shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
    await userEvent.click(root.querySelector<HTMLButtonElement>(".filters-trigger")!);
    await chooseOptions(field(el, '[data-filter="role"]')!, [role.id, "staff"]);
    await vi.waitFor(() =>
      expect(client.listStaffPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ roleIds: ["staff", role.id], status: "all" }),
      ),
    );
    vi.mocked(client.listAccessRoles).mockResolvedValue(accessRoleChoices);
    liveData.invalidate([{ type: "roles", id: role.id }]);
    await vi.waitFor(() =>
      expect(client.listStaffPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ roleIds: ["staff"], status: "all" }),
      ),
    );
    expect(field(el, '[data-filter="role"]')!.values).toEqual(["staff"]);
    expect(root.querySelector(".filter-tag")?.firstElementChild?.textContent).toBe(
      `${t("staff.filter_role")}: ${roleName("staff")}`,
    );
  });

  it("requests page zero once when Clear all under the Users toolbar is pressed", async () => {
    const client = stubApi();
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", { api: client });
    await flush(el);
    const root = list(el).shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
    await userEvent.click(root.querySelector<HTMLButtonElement>(".filters-trigger")!);
    await chooseOption(field(el, '[data-filter="status"]')!, "current");
    await chooseOptions(field(el, '[data-filter="role"]')!, ["admin"]);
    await userEvent.click(root.querySelector<HTMLButtonElement>(".filters-close")!);
    await vi.waitFor(() =>
      expect(client.listStaffPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ roleIds: ["admin"], status: "current" }),
      ),
    );
    vi.mocked(client.listStaffPage).mockClear();
    const clear = page.getByRole("button", {
      name: tableDefaultWords(currentLocale()).filtersClearAll,
      exact: true,
    });
    await expect.element(clear, { timeout: 1000 }).toBeVisible();
    await userEvent.click(clear);
    await vi.waitFor(() =>
      expect(client.listStaffPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ roleIds: [], status: "all", page: 0 }),
      ),
    );
    await flush(el);
    expect(client.listStaffPage).toHaveBeenCalledOnce();
    expect(field(el, '[data-filter="status"]')!.value).toBe("");
  });

  it("searches from a labelled search field", async () => {
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api: stubApi(),
    });
    await flush(el);
    const search = field(el, "wt-input[data-test=search]")!;
    expect(search.type).toBe("search");
    expect(search.name).toBe("search");
    expect(search.label).toBe(t("staff.search"));
    expect(search.hideLabel).toBe(false);
    expect(search.value).toBe("");
    search.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "ada" }, bubbles: true, composed: true }),
    );
    await flush(el);
    expect(await drawn(el)).toEqual(["p1", "p2"]);
    await vi.waitFor(() =>
      expect(el.api.listStaffPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: "ada" }),
      ),
    );
  });

  it("keeps the same rows and columns while a typed search waits", async () => {
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api: stubApi(),
    });
    await flush(el);
    const table = () => list(el).shadowRoot!.querySelector("wt-data-table")!;
    await typeSearch(el, "a");
    await list(el).updateComplete;
    const rows = table().rows;
    const columns = table().columns;
    el.shadowRoot!.querySelector("[data-test=search]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "ad" } }),
    );
    await el.updateComplete;
    await list(el).updateComplete;
    expect(table().rows).toBe(rows);
    expect(table().columns).toBe(columns);
    expect(await drawn(el)).toEqual(["p1", "p2"]);
  });

  it("filters by role from a labelled dropdown starting on every role", async () => {
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api: stubApi(),
    });
    await flush(el);
    const role = field(el, '[data-filter="role"]')!;
    expect(role.name).toBe("role-filter");
    expect(role.label).toBe(t("staff.filter_role"));
    expect(role.search).toBe("auto");
    expect(role.options).toEqual([
      { value: "", label: t("staff.filter_all_roles") },
      ...rolesByName().map((value) => ({ value, label: roleName(value) })),
    ]);
    expect((role as unknown as { values: string[] }).values).toEqual([]);
    await chooseOptions(role, ["staff"]);
    await flush(el);
    expect(el.api.listStaffPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ roleIds: ["staff"] }),
    );
    await chooseOptions(role, ["manager"]);
    await flush(el);
    expect(el.api.listStaffPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ roleIds: ["manager"] }),
    );
  });

  it("filters by status from a labelled dropdown starting on any status, its help beside it", async () => {
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      canAdminister: true,
      api: stubApi(),
    });
    await flush(el);
    const status = field(el, '[data-filter="status"]')!;
    expect(status.name).toBe("status-filter");
    expect(status.label).toBe(t("staff.filter_status"));
    expect(status.search).toBe("auto");
    expect(status.options).toEqual([
      { value: "", label: t("staff.filter_all_statuses") },
      { value: "current", label: t("staff.filter_current") },
      { value: "active", label: statusName("active") },
      { value: "pending", label: statusName("pending") },
      { value: "suspended", label: statusName("suspended") },
    ]);
    expect(status.value).toBe("");
    const help = status
      .closest('[data-section="status"]')!
      .querySelector(".filter-heading wt-help-tooltip")!;
    expect(help.getAttribute("aria-label")).toBe(t("staff.filter_current_help_label"));
    // es-ES is the suite's language.
    expect(help.textContent!.trim()).toBe(
      "Los usuarios actuales son todos los que no están deshabilitados: los activos y los pendientes (invitados que aún no han terminado de configurar su cuenta).",
    );
    await chooseOption(status, "suspended");
    await flush(el);
    expect(el.api.listStaffPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: "suspended" }),
    );
  });
});

describe("account email outcome messages", () => {
  for (const locale of ["en-GB", "es-ES"]) {
    it.each([
      { result: { invitationSent: true, delivery: "queued" }, key: "staff.invitation_sent" },
      { result: { invitationSent: true, delivery: "captured" }, key: "staff.invitation_captured" },
      {
        result: { invitationSent: false, problem: "email.unconfigured", uncertain: false },
        key: "staff.invitation_unconfigured",
      },
    ] as const)(
      `shows the actual account email outcome in ${locale}: $key (case %#)`,
      async (outcome) => {
        const { result, key } = outcome;
        const previous = currentLocale();
        setLocale(locale);
        try {
          const api = stubApi({ createPerson: vi.fn().mockResolvedValue({ id: "p3", ...result }) });
          const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
            api,
            canAdminister: true,
          });
          await flush(el);
          el.shadowRoot!.querySelector<HTMLElement>("[data-test=add]")!.click();
          await flush(el);
          const heading = el.shadowRoot!.querySelector(".heading")!;
          const scroll = vi.spyOn(heading, "scrollIntoView");
          await createThroughForm(el);
          if (key === "staff.invitation_sent") {
            const toast = el.shadowRoot!.querySelector("wt-toast")!;
            await expect.poll(() => toast?.matches(":popover-open")).toBe(true);
            expect(toast.message).toBe(t(key));
            expect(scroll).not.toHaveBeenCalled();
          } else {
            const banner = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
              "wt-banner[data-test=invitation-status]",
            )!;
            expect(banner.nextElementSibling).toBe(list(el));
            expect(banner.textContent?.trim()).toBe(t(key));
            expect(banner.tone).toBe("warning");
            expect(banner.actionHref).toBe("/email");
            expect(banner.actionLabel).toBe(
              t(key === "staff.invitation_captured" ? "nav.email_inbox" : "staff.email_settings"),
            );
            expect(scroll).toHaveBeenCalled();
          }
          expect(form(el).open).toBe(false);
        } finally {
          setLocale(previous);
        }
      },
    );
  }

  it("says the login was reset but the new invitation was throttled", async () => {
    setLocale("en-GB");
    const api = stubApi({ resetLogin: vi.fn().mockResolvedValue({ invitationSent: false }) });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      api,
      canAdminister: true,
    });
    await flush(el);
    list(el).dispatchEvent(
      new CustomEvent("person-action", {
        detail: { personId: "p1", action: "reset-login" },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-row-action]")!.click();
    await vi.waitFor(() =>
      expect(
        el.shadowRoot!.querySelector("[data-test=invitation-status]")?.textContent?.trim(),
      ).toBe(
        "The login was reset and earlier invitations no longer work. Waitron could not send another invitation because one was requested in the last minute.",
      ),
    );
    expect(el.shadowRoot!.querySelector("wt-banner")!.actionLabel).toBe("");
  });

  it("distinguishes an immediate invitation retry from email not being configured", async () => {
    const api = stubApi({
      resendInvitation: vi
        .fn()
        .mockResolvedValueOnce({
          invitationSent: false,
          problem: "email.unconfigured",
          uncertain: false,
        })
        .mockResolvedValueOnce({ invitationSent: false }),
    });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      api,
      canAdminister: true,
    });
    await flush(el);
    for (const key of ["staff.invitation_unconfigured", "staff.invitation_throttled"] as const) {
      list(el).dispatchEvent(
        new CustomEvent("person-action", {
          detail: { personId: "p1", action: "resend-invitation" },
          bubbles: true,
          composed: true,
        }),
      );
      await flush(el);
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-row-action]")!.click();
      await vi.waitFor(() =>
        expect(
          el.shadowRoot!.querySelector("[data-test=invitation-status]")?.textContent?.trim(),
        ).toBe(
          key === "staff.invitation_throttled"
            ? "No se ha enviado otra invitación porque ya se solicitó una en el último minuto."
            : t(key),
        ),
      );
    }
  });
});

it("restores sorting by staff roles before the first Users page arrives", async () => {
  sessionStorage.setItem(
    "waitron.staff.table",
    JSON.stringify({ sortKey: "staffRoles", sortDirection: "descending" }),
  );
  const api = stubApi();
  const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
    api,
    enabledModules: ["staffing"],
  });
  await flush(el);
  expect(api.listStaffPage).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({ sortKey: "staffRoles", sortDirection: "descending" }),
  );
});
