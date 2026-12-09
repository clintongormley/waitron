import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { LiveData } from "@waitron/dashboard-kit";
import { page, userEvent } from "vitest/browser";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { deferred } from "../testing/backup-settings-evidence-fixture.js";
import { useLocale } from "../testing/locale-setup.js";
import { accessRoleChoices } from "../testing/access-role-fixture.js";
import type { DashboardApi } from "../api/client.js";
import type { PersonPage, PersonSummary } from "../api/staff-api.js";
import type { StaffList } from "../widgets/staff-list.js";
import { StaffScreen } from "./staff-screen.js";
useLocale("en-GB");
afterEach(() => {
  cleanupWidgets();
  sessionStorage.removeItem("waitron.staff.table");
});
const person = (name: string): PersonSummary => ({
  personId: name,
  displayName: name,
  email: null,
  roleIds: [],
  status: "active",
  hasPassword: false,
  hasTotp: false,
});
const result = (names = ["Zed", "Ada"], number = 0): PersonPage => ({
  rows: names.map(person),
  total: 101,
  page: number,
  pageSize: 50,
  anyPeople: true,
});
const tableOf = (el: StaffScreen) =>
  el
    .shadowRoot!.querySelector<StaffList>("dashboard-staff-list")!
    .shadowRoot!.querySelector("wt-data-table")!;
async function drawn(el: StaffScreen) {
  await el.updateComplete;
  await el.shadowRoot!.querySelector<StaffList>("dashboard-staff-list")!.updateComplete;
  const table = tableOf(el);
  await table.updateComplete;
  return [...table.shadowRoot!.querySelectorAll("tbody tr[data-row-key]")].map((row) =>
    row.getAttribute("data-row-key"),
  );
}
async function mount() {
  const api = {
    listAccessRoles: vi.fn().mockResolvedValue(accessRoleChoices),
    listStaffPage: vi.fn().mockResolvedValue(result()),
    listStaff: vi.fn().mockResolvedValue([]),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
    api,
    canAdminister: true,
  });
  await vi.waitFor(() => expect(api.listStaffPage).toHaveBeenCalledTimes(1));
  await vi.waitFor(async () => expect(await drawn(el)).toEqual(["Zed", "Ada"]));
  return { el, api };
}
it("opens an addressed disabled person outside the current page with one read", async () => {
  const original = location.href;
  const originalState = history.state;
  onTestFinished(() => history.replaceState(originalState, "", original));
  history.replaceState(null, "", "/staff/person/Outside");
  const liveData = new LiveData();
  const listStaffPage = vi
    .fn()
    .mockResolvedValueOnce(result())
    .mockResolvedValue(result(["Bea"]));
  const listStaff = vi.fn().mockResolvedValue([{ ...person("Outside"), status: "suspended" }]);
  const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
    api: {
      listAccessRoles: vi.fn().mockResolvedValue(accessRoleChoices),
      listStaffPage,
      liveData,
      listStaff,
    } as unknown as DashboardApi,
  });
  const editor = () => el.shadowRoot!.querySelector("dashboard-person-edit");
  await expect.poll(() => editor()?.open).toBe(true);
  expect(editor()?.person?.personId).toBe("Outside");
  expect(editor()?.person?.status).toBe("suspended");
  await expect.poll(() => drawn(el)).toEqual(["Zed", "Ada"]);
  expect(listStaff).toHaveBeenCalledTimes(1);
  const field = editor()!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    "[data-test=edit-first-names]",
  )!;
  const originalName = field.value;
  field.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "New name" } }));
  liveData.refresh();
  await expect.poll(() => drawn(el)).toEqual(["Bea"]);
  expect(field.value).toBe("New name");
  expect(editor()?.person?.personId).toBe("Outside");
  field.dispatchEvent(new CustomEvent("wt-change", { detail: { value: originalName } }));
  await editor()!.updateComplete;
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => location.pathname).toBe("/staff");
  expect(editor()?.open).toBe(false);
  await expect.poll(() => el.shadowRoot!.activeElement?.tagName).toBe("H1");
});

it("opens a visible row using its data without a second staff read", async () => {
  const original = location.href;
  const originalState = history.state;
  onTestFinished(() => history.replaceState(originalState, "", original));
  history.replaceState(null, "", "/staff");
  const { el, api } = await mount();
  const row = tableOf(el).shadowRoot!.querySelector<HTMLElement>(
    '[data-row-key="Ada"] .row-activate',
  )!;
  await userEvent.click(page.elementLocator(row));
  await expect.poll(() => location.pathname).toBe("/staff/person/Ada");
  const editor = el.shadowRoot!.querySelector("dashboard-person-edit")!;
  await expect.poll(() => editor.open).toBe(true);
  expect(editor.person?.personId).toBe("Ada");
  expect(api.listStaff).not.toHaveBeenCalled();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => location.pathname).toBe("/staff");
  expect(editor.open).toBe(false);
  await expect.poll(() => tableOf(el).shadowRoot!.activeElement).toBe(row);
});

it.each([
  ["person.not_found", []],
  ["authorization.not_permitted", null],
] as const)(
  "shows one list refusal and clears an unavailable person address (%s)",
  async (code, rows) => {
    const original = location.href;
    const originalState = history.state;
    onTestFinished(() => history.replaceState(originalState, "", original));
    history.replaceState(null, "", "/staff/person/Missing");
    const listStaff = rows ? vi.fn().mockResolvedValue(rows) : vi.fn().mockRejectedValue({ code });
    const listStaffPage = rows
      ? vi.fn().mockResolvedValue(result())
      : vi.fn().mockRejectedValue({ code });
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      api: {
        listAccessRoles: vi.fn().mockResolvedValue(accessRoleChoices),
        listStaffPage,
        listStaff,
      } as unknown as DashboardApi,
    });
    await expect.poll(() => location.pathname).toBe("/staff");
    await expect.poll(() => listStaffPage).toHaveBeenCalledOnce();
    await expect
      .poll(() => {
        const table = tableOf(el).shadowRoot!;
        return (
          el.shadowRoot!.querySelectorAll('[role="alert"]').length +
          table.querySelectorAll('[role="alert"]').length
        );
      })
      .toBe(1);
    expect(el.shadowRoot!.querySelector("dashboard-person-edit")!.open).toBe(false);
    expect(listStaff).toHaveBeenCalledOnce();
  },
);

it.each(["Close", "search", "paging"])(
  "keeps the unavailable person notice until %s",
  async (action) => {
    const original = location.href;
    const originalState = history.state;
    onTestFinished(() => history.replaceState(originalState, "", original));
    history.replaceState(null, "", "/staff/person/Missing");
    const roles = deferred<typeof accessRoleChoices>();
    const listStaffPage = vi.fn().mockResolvedValue(result());
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      api: {
        listAccessRoles: () => roles.promise,
        listStaffPage,
        listStaff: vi.fn().mockResolvedValue([]),
      } as unknown as DashboardApi,
    });
    await expect.poll(() => location.pathname).toBe("/staff");
    const banner = () =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        '[slot="row-refusal"] wt-banner',
      );
    expect(banner()?.message).toBe("This person is no longer available.");
    roles.resolve(accessRoleChoices);
    await expect.poll(() => listStaffPage).toHaveBeenCalledOnce();
    await expect.poll(() => drawn(el)).toEqual(["Zed", "Ada"]);
    expect(banner()?.message).toBe("This person is no longer available.");
    if (action === "Close") await page.getByRole("button", { name: "Close", exact: true }).click();
    else if (action === "search") search(el, "Ada");
    else await page.getByRole("button", { name: "Next page" }).click();
    await expect.poll(banner).toBeNull();
  },
);

it("retries a failed address lookup without losing its person or page", async () => {
  const original = location.href;
  const originalState = history.state;
  onTestFinished(() => history.replaceState(originalState, "", original));
  history.replaceState(null, "", "/staff");
  history.pushState(null, "", "/staff/person/Outside");
  const listStaff = vi
    .fn()
    .mockRejectedValueOnce({ code: "connection.timed_out" })
    .mockRejectedValueOnce({ code: "connection.timed_out" })
    .mockResolvedValue([person("Outside")]);
  const listStaffPage = vi.fn().mockResolvedValue(result());
  const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
    api: {
      listAccessRoles: vi.fn().mockResolvedValue(accessRoleChoices),
      listStaffPage,
      listStaff,
    } as unknown as DashboardApi,
  });
  const retry = () => el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
  await expect.poll(retry).not.toBeNull();
  const notice = retry()!.closest<HTMLElement>("[data-stage]")!;
  expect(notice.getAttribute("data-stage")).toBe("unreachable");
  expect(getComputedStyle(notice).marginBlockEnd).toBe("12px");
  expect(location.pathname).toBe("/staff/person/Outside");
  await expect.poll(() => drawn(el)).toEqual(["Zed", "Ada"]);
  const firstRow = tableOf(el).shadowRoot!.querySelector("tbody tr[data-row-key]")!;
  expect(retry()!.getBoundingClientRect().bottom).toBeLessThan(
    firstRow.getBoundingClientRect().top,
  );
  history.back();
  await expect.poll(() => location.pathname).toBe("/staff");
  await expect.poll(() => el.shadowRoot!.querySelector('[role="alert"]')).toBeNull();
  history.forward();
  await expect.poll(retry).not.toBeNull();
  await userEvent.click(retry()!);
  await expect
    .poll(() => el.shadowRoot!.querySelector("dashboard-person-edit")?.person?.personId)
    .toBe("Outside");
  expect(retry()).toBeNull();
  expect(listStaffPage).toHaveBeenCalledOnce();
  expect(listStaff).toHaveBeenCalledTimes(3);
});

it.each(["success", "forbidden"] as const)(
  "ignores a %s reply for an address left by Back",
  async (outcome) => {
    const original = location.href;
    const originalState = history.state;
    onTestFinished(() => history.replaceState(originalState, "", original));
    history.replaceState(null, "", "/staff");
    history.pushState(null, "", "/staff/person/Late");
    const read = deferred<PersonSummary[]>();
    const listStaff = vi.fn(() => read.promise);
    const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
      api: {
        listAccessRoles: vi.fn().mockResolvedValue(accessRoleChoices),
        listStaffPage: vi.fn().mockResolvedValue(result()),
        listStaff,
      } as unknown as DashboardApi,
    });
    await expect.poll(() => listStaff).toHaveBeenCalledOnce();
    history.back();
    await expect.poll(() => location.pathname).toBe("/staff");
    if (outcome === "success") read.resolve([person("Late")]);
    else read.reject({ code: "authorization.not_permitted" });
    await read.promise.catch(() => undefined);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("dashboard-person-edit")!.open).toBe(false);
    expect(el.shadowRoot!.querySelector('[role="alert"]')).toBeNull();
  },
);

it("shows one Retry when the Users page and copied person both fail to load", async () => {
  const original = location.href;
  const originalState = history.state;
  onTestFinished(() => history.replaceState(originalState, "", original));
  history.replaceState(null, "", "/staff/person/Outside");
  const failure = { code: "server.internal" };
  const listStaff = vi
    .fn()
    .mockRejectedValueOnce(failure)
    .mockResolvedValue([person("Outside")]);
  const listStaffPage = vi.fn().mockRejectedValueOnce(failure).mockResolvedValue(result());
  const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
    api: {
      listAccessRoles: vi.fn().mockResolvedValue(accessRoleChoices),
      listStaffPage,
      listStaff,
    } as unknown as DashboardApi,
  });
  const find = (selector: string) => [
    ...el.shadowRoot!.querySelectorAll<HTMLElement>(selector),
    ...tableOf(el).shadowRoot!.querySelectorAll<HTMLElement>(selector),
  ];
  await expect.poll(() => listStaffPage).toHaveBeenCalledOnce();
  await tableOf(el).updateComplete;
  await el.updateComplete;
  await expect.poll(() => find('[role="alert"]').length).toBe(1);
  expect(find("[data-first-read-retry]")).toHaveLength(1);
  await userEvent.click(page.elementLocator(find("[data-first-read-retry]")[0]!));
  await expect
    .poll(() => el.shadowRoot!.querySelector("dashboard-person-edit")?.person?.personId)
    .toBe("Outside");
  await expect.poll(() => drawn(el)).toEqual(["Zed", "Ada"]);
  expect(listStaff).toHaveBeenCalledTimes(2);
  expect(listStaffPage).toHaveBeenCalledTimes(2);
});

function search(el: StaffScreen, value: string) {
  el.shadowRoot!.querySelector("[data-test=search]")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value } }),
  );
}
it("uses the remembered access role on the first Users request", async () => {
  const key = "waitron.staff.table";
  sessionStorage.setItem(key, JSON.stringify({ filters: { role: ["manager"] } }));
  onTestFinished(() => sessionStorage.removeItem(key));
  const { api } = await mount();
  expect(api.listStaffPage).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ page: 0, roleIds: ["manager"], status: "current" }),
  );
});

it("retries a failed first access-role read and applies the remembered role", async () => {
  const listAccessRoles = vi
    .fn()
    .mockRejectedValueOnce({ code: "server.internal" })
    .mockResolvedValue(accessRoleChoices);
  const listStaffPage = vi.fn().mockResolvedValue(result());
  sessionStorage.setItem("waitron.staff.table", JSON.stringify({ filters: { role: ["manager"] } }));
  const { el } = await mountWidget<StaffScreen>("dashboard-staff-screen", {
    api: { listAccessRoles, listStaffPage } as unknown as DashboardApi,
  });
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector('[role="alert"]')).not.toBeNull());
  const retries = el.shadowRoot!.querySelectorAll<HTMLElement>(
    '[slot="toolbar-bottom"] [data-first-read-retry]',
  );
  expect(retries).toHaveLength(1);
  await vi.waitFor(() =>
    expect(listStaffPage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ page: 0, roleIds: [], status: "current" }),
    ),
  );
  expect(await drawn(el)).toEqual(["Zed", "Ada"]);
  expect(tableOf(el).shadowRoot!.querySelector("[data-next-page]")).not.toBeNull();
  await userEvent.click(retries[0]!);
  await vi.waitFor(() =>
    expect(listStaffPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 0, roleIds: ["manager"], status: "current" }),
    ),
  );
});

it("uses supplied row order and sends page/filter changes exactly once", async () => {
  const { el, api } = await mount();
  expect(api.listStaff).not.toHaveBeenCalled();
  expect(api.listStaffPage).toHaveBeenLastCalledWith(
    expect.objectContaining({ page: 0, status: "current", search: "", locale: "en-GB" }),
  );
  vi.mocked(api.listStaffPage).mockResolvedValueOnce(result(["Next"], 1));
  await userEvent.click(
    page.elementLocator(
      tableOf(el).shadowRoot!.querySelector<HTMLButtonElement>("[data-next-page]")!,
    ),
  );
  await vi.waitFor(() => expect(api.listStaffPage).toHaveBeenCalledTimes(2));
  expect(api.listStaffPage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1 }));
  await chooseOption(tableOf(el).shadowRoot!.querySelector('[data-filter="status"]')!, "");
  await vi.waitFor(() => expect(api.listStaffPage).toHaveBeenCalledTimes(3));
  expect(api.listStaffPage).toHaveBeenLastCalledWith(
    expect.objectContaining({ page: 0, status: "all" }),
  );
});
it("ignores a replaced search reply and recovers a read failure after typing", async () => {
  const { el, api } = await mount();
  let oldReply!: (page: PersonPage) => void;
  const old = new Promise<PersonPage>((resolve) => {
    oldReply = resolve;
  });
  vi.mocked(api.listStaffPage)
    .mockReturnValueOnce(old)
    .mockResolvedValueOnce(result(["Bea"]));
  search(el, "Ada");
  await vi.waitFor(() => expect(api.listStaffPage).toHaveBeenCalledTimes(2));
  search(el, "Bea ");
  await vi.waitFor(() => expect(api.listStaffPage).toHaveBeenCalledTimes(3));
  expect(api.listStaffPage).toHaveBeenLastCalledWith(
    expect.objectContaining({ search: "Bea ", page: 0 }),
  );
  await vi.waitFor(async () => expect(await drawn(el)).toEqual(["Bea"]));
  oldReply(result(["Old"]));
  await old;
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(await drawn(el)).toEqual(["Bea"]);
  vi.mocked(api.listStaffPage).mockRejectedValueOnce({ code: "server.internal" });
  search(el, "broken");
  const retry = () => tableOf(el).shadowRoot!.querySelector("[data-first-read-retry]");
  await expect.poll(retry).not.toBeNull();
  vi.mocked(api.listStaffPage).mockResolvedValue(result(["Recovered"]));
  search(el, "recover");
  await vi.waitFor(async () => expect(await drawn(el)).toEqual(["Recovered"]));
  expect(retry()).toBeNull();
});

it("keeps waiting for a slow next page when Next is pressed again", async () => {
  const { el, api } = await mount();
  const reply = deferred<PersonPage>();
  vi.mocked(api.listStaffPage).mockReturnValueOnce(reply.promise);
  const next = tableOf(el).shadowRoot!.querySelector<HTMLButtonElement>("[data-next-page]")!;
  next.click();
  await expect.poll(() => vi.mocked(api.listStaffPage).mock.calls.length).toBe(2);
  next.click();
  reply.resolve(result(["Next"], 1));
  await expect.poll(() => drawn(el)).toEqual(["Next"]);
  expect(api.listStaffPage).toHaveBeenCalledTimes(2);
});

it("refreshes the page on screen after resetting a PIN when Next failed", async () => {
  const { el, api } = await mount();
  const resetPin = vi.fn().mockResolvedValue(undefined);
  Object.assign(api, { resetPin });
  const read = vi.mocked(api.listStaffPage);
  read.mockRejectedValueOnce({ code: "server.internal" });
  tableOf(el).shadowRoot!.querySelector<HTMLButtonElement>("[data-next-page]")!.click();
  await expect.element(page.getByRole("button", { name: "Try again" })).toBeVisible();
  tableOf(el).dispatchEvent(
    new CustomEvent("person-action", {
      detail: { personId: "Ada", action: "reset-pin" },
      bubbles: true,
      composed: true,
    }),
  );
  await expect.poll(() => el.shadowRoot!.querySelector("wt-dialog")?.open).toBe(true);
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-row-action]")!.click();
  await expect.poll(() => read.mock.calls[2]?.[0].page).toBe(0);
  expect(resetPin).toHaveBeenCalledExactlyOnceWith("Ada");
});

it.each(["Try again", "Next page"])("retries the same next page with %s", async (button) => {
  const { el, api } = await mount();
  vi.mocked(api.listStaffPage)
    .mockRejectedValueOnce({ code: "server.internal" })
    .mockResolvedValueOnce(result(["Next"], 1));
  const next = () =>
    page.elementLocator(
      tableOf(el).shadowRoot!.querySelector<HTMLButtonElement>("[data-next-page]")!,
    );
  await userEvent.click(next());
  const retry = () => tableOf(el).shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
  await expect.poll(retry).not.toBeNull();
  expect(await drawn(el)).toEqual(["Zed", "Ada"]);
  await expect.element(next()).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: button, exact: true }));
  await vi.waitFor(async () => expect(await drawn(el)).toEqual(["Next"]));
  expect(api.listStaffPage).toHaveBeenCalledTimes(3);
  expect(api.listStaffPage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1 }));
  expect(retry()).toBeNull();
});

it("retries a changed filter from page zero after its read fails", async () => {
  const { el, api } = await mount();
  vi.mocked(api.listStaffPage).mockResolvedValueOnce(result(["Later"], 1));
  const next = () =>
    page.elementLocator(
      tableOf(el).shadowRoot!.querySelector<HTMLButtonElement>("[data-next-page]")!,
    );
  await userEvent.click(next());
  await vi.waitFor(async () => expect(await drawn(el)).toEqual(["Later"]));
  vi.mocked(api.listStaffPage).mockRejectedValueOnce({ code: "server.internal" });
  await chooseOption(tableOf(el).shadowRoot!.querySelector('[data-filter="status"]')!, "");
  const retry = () => tableOf(el).shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
  await expect.poll(retry).not.toBeNull();
  vi.mocked(api.listStaffPage).mockResolvedValueOnce(result(["Filtered"], 0));
  await userEvent.click(retry()!);
  await vi.waitFor(async () => expect(await drawn(el)).toEqual(["Filtered"]));
  expect(api.listStaffPage).toHaveBeenLastCalledWith(
    expect.objectContaining({ status: "all", page: 0 }),
  );
});

it("retries a failed search when there is no next Users page", async () => {
  const { el, api } = await mount();
  const read = vi.mocked(api.listStaffPage);
  read.mockResolvedValueOnce({ ...result(["Ada"]), total: 1 });
  search(el, "Ada");
  await expect.poll(() => drawn(el)).toEqual(["Ada"]);
  const next = tableOf(el).shadowRoot!.querySelector<HTMLButtonElement>("[data-next-page]");
  expect(next?.disabled).toBe(true);

  read.mockRejectedValueOnce({ code: "connection.failed" });
  search(el, "Bea");
  const retry = () => tableOf(el).shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
  await expect.poll(retry).not.toBeNull();
  expect(retry()!.closest("[data-stage]")?.getAttribute("data-stage")).toBe("unreachable");
  expect(await drawn(el)).toEqual(["Ada"]);
  read.mockResolvedValueOnce({ ...result(["Bea"]), total: 1 });
  await userEvent.click(retry()!);
  await expect.poll(() => drawn(el)).toEqual(["Bea"]);
  expect(read).toHaveBeenCalledTimes(4);
  expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ page: 0, search: "Bea" }));
});

it("keeps live refreshes on the page returned after the server clamps it", async () => {
  const { el, api } = await mount();
  const liveData = new LiveData();
  Object.assign(api, { liveData });
  let total = 101;
  const read = vi.mocked(api.listStaffPage);
  read.mockImplementation(async (query) => ({
    ...result(["Here"], Math.min(query.page, Math.ceil(total / 50) - 1)),
    total,
  }));
  tableOf(el).dispatchEvent(
    new CustomEvent("wt-page-change", { detail: { page: 2 }, bubbles: true, composed: true }),
  );
  await vi.waitFor(() => expect(tableOf(el).serverPaging?.page).toBe(2));
  total = 1;
  liveData.refresh();
  await vi.waitFor(() => expect(tableOf(el).serverPaging?.page).toBe(0));
  await vi.waitFor(() => expect(read.mock.lastCall?.[0].page).toBe(0));
  total = 101;
  liveData.refresh();
  await vi.waitFor(() =>
    expect(read.mock.calls.map((call) => call[0].page)).toEqual([0, 2, 2, 0, 0]),
  );
  expect(tableOf(el).serverPaging?.page).toBe(0);
});
