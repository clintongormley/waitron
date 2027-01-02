import { deferred } from "../testing/backup-settings-evidence-fixture.js";
import { NavigationGuard } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { afterEach, onTestFinished, expect, it, vi } from "vitest";
import { DashboardApi } from "../api/client.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import "../dashboard-app.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("es-ES");
});

it("shows the retention period and the server's rows, refreshing on entries and staff changes", async () => {
  setLocale("en-GB");
  history.replaceState(null, "", "/activity-log");
  let who = "Marta";
  const read = vi.fn(async () =>
    Response.json({
      total: 1,
      page: 0,
      people: [],
      rows: [
        {
          id: "entry",
          at: "2026-09-30T12:00:00.000Z",
          who,
          sentence: "Gave a 10% discount: order 214",
          detail: "Reason: Long wait",
        },
      ],
    }),
  );
  const api = new DashboardApi("", read);
  const { el } = await mountWidget<HTMLElement & { api: DashboardApi }>(
    "dashboard-activity-log-screen",
    { api },
  );
  expect(el.shadowRoot?.textContent).toContain("Entries are kept for 30 days.");
  const text = () => el.shadowRoot?.querySelector("wt-data-table")?.shadowRoot?.textContent;
  await vi.waitFor(() => expect(text()).toContain("Gave a 10% discount: order 214"));
  expect(text()).toContain("Marta");
  expect(text()).toContain("Reason: Long wait");
  for (const type of ["activity_log", "persons", "drawer_opens"]) {
    who += " Jones";
    api.liveData.invalidate([{ type, id: "entry" }]);
    await vi.waitFor(() => expect(text()).toContain(who));
  }
});

it.each([false, true])("retries the log and pages (fail Next: %s)", async (failNext) => {
  setLocale("en-GB");
  history.replaceState(null, "", "/activity-log");
  let first = true;
  let attempts = 0;
  const next = deferred<void>();
  const requested = deferred<void>();
  const api = new DashboardApi("", async (input) => {
    if (first) {
      first = false;
      return Response.json({ code: "request.failed" }, { status: 500 });
    }
    const url = new URL(String(input), location.href);
    const page = Number(url.searchParams.get("page"));
    if (page === 1) {
      requested.resolve();
      await next.promise;
      if (++attempts === 1 && failNext)
        return Response.json({ code: "request.failed" }, { status: 500 });
    }
    return Response.json({
      page,
      total: 51,
      people: [],
      rows: [
        {
          id: String(page),
          at: "2026-09-30T12:00:00.000Z",
          who: "Marta",
          sentence: page === 1 ? "Earlier entry" : "Latest entry",
        },
      ],
    });
  });
  const { el } = await mountWidget<HTMLElement & { api: DashboardApi }>(
    "dashboard-activity-log-screen",
    { api },
  );
  const table = () => el.shadowRoot?.querySelector("wt-data-table")?.shadowRoot;
  await vi.waitFor(() => expect(table()?.querySelector("[data-first-read-retry]")).toBeTruthy());
  expect.soft(table()?.textContent).toContain("The activity log could not be loaded.");
  table()!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await vi.waitFor(() => expect(table()?.textContent).toContain("Latest entry"));
  const button = table()!.querySelector<HTMLElement>("[data-next-page]")!;
  button.click();
  try {
    await requested.promise;
    await new Promise(requestAnimationFrame);
    expect(table()?.textContent).toContain("Latest entry");
    expect(table()?.querySelector("[data-next-page]")).toBe(button);
  } finally {
    next.resolve();
  }
  if (failNext) {
    await vi.waitFor(() =>
      expect(table()?.textContent).toContain("The activity log could not be loaded."),
    );
    table()!.querySelector<HTMLElement>("[data-next-page]")!.click();
  }
  await vi.waitFor(() => expect(table()?.textContent).toContain("Earlier entry"));
  expect(table()?.textContent).not.toContain("Latest entry");
});

it("combines a number with Who, What and dates, restoring the selection on Back", async () => {
  setLocale("en-GB");
  history.replaceState(null, "", "/activity-log/period/today/who/guest/group/orders/q/214");
  const reads: Record<string, string>[] = [];
  const api = new DashboardApi("", async (input) => {
    const params = new URL(String(input), location.href).searchParams;
    reads.push(Object.fromEntries(params));
    return Response.json({ page: 0, total: 0, people: [{ id: "guest", name: "Guest" }], rows: [] });
  });
  const { el } = await mountWidget<HTMLElement & { api: DashboardApi }>(
    "dashboard-activity-log-screen",
    { api },
  );
  const root = el.shadowRoot!;
  const change = (selector: string, name: string, detail: object) =>
    root.querySelector(selector)!.dispatchEvent(new CustomEvent(name, { detail }));
  await vi.waitFor(() => expect(reads.length).toBeGreaterThan(0));
  expect(reads.at(-1)).toMatchObject({
    period: "today",
    who: "guest",
    group: "orders",
    search: "214",
  });
  const table = root.querySelector("wt-data-table")!;
  await vi.waitFor(() => expect(table.shadowRoot?.textContent).toContain("Guest"));
  expect(table.shadowRoot?.textContent).toContain("Orders and cash drawer");
  await vi.waitFor(() =>
    expect(table.shadowRoot?.textContent).toContain("Nothing matches your search or filters."),
  );
  change("wt-input", "wt-change", { value: "215" });
  await vi.waitFor(() => expect(reads.at(-1)?.search).toBe("215"));
  expect(location.pathname).toContain("/q/215");
  change("wt-data-table", "wt-filters-clear", {});
  await vi.waitFor(() => expect(reads.at(-1)).not.toHaveProperty("who"));
  expect(reads.at(-1)).not.toHaveProperty("group");
  expect(reads.at(-1)).toMatchObject({ period: "today", search: "215" });
  history.back();
  await vi.waitFor(() =>
    expect(reads.at(-1)).toMatchObject({ who: "guest", group: "orders", search: "215" }),
  );
  change('[name="group"]', "wt-change", { value: "service" });
  await vi.waitFor(() => expect(reads.at(-1)?.group).toBe("service"));
  const dates = "wt-date-range-filter";
  change(dates, "wt-date-preset", { key: "custom" });
  change(dates, "wt-date-edit", { field: "from", value: "2026-12-29" });
  change('[name="who"]', "wt-change", { value: "box" });
  await vi.waitFor(() => expect(reads.at(-1)?.who).toBe("box"));
  expect(root.querySelector("wt-date-range-filter")!.from?.value).toBe("2026-12-29");
  change(dates, "wt-date-edit", { field: "to", value: "2026-12-28" });
  await vi.waitFor(() =>
    expect(root.querySelector("wt-date-range-filter")!.to?.error).toBe(
      "The final date is before the first date.",
    ),
  );
  expect(reads.at(-1)).not.toHaveProperty("from");
  change(dates, "wt-date-edit", { field: "to", value: "2026-12-31" });
  await vi.waitFor(() =>
    expect(reads.at(-1)).toMatchObject({ from: "2026-12-29", to: "2026-12-31", group: "service" }),
  );
  expect(reads.at(-1)).not.toHaveProperty("period");
  change(dates, "wt-date-preset", { key: "all" });
  await vi.waitFor(() => expect(reads.at(-1)).not.toHaveProperty("from"));
  expect(reads.at(-1)).not.toHaveProperty("to");
});

it.each([390, 1280])(
  "links only available subjects and opens an order by keyboard at %i",
  async (width) => {
    setLocale("en-GB");
    await page.viewport(width, 900);
    history.replaceState(null, "", "/activity-log/q/214");
    const guard = new NavigationGuard(window, {
      isDirty: () => false,
      request: async (proceed) => {
        await proceed();
        return "proceeded";
      },
    });
    onTestFinished(() => guard.dispose());
    const rows = ["working_order", "person", "access_role", "job_role", "product", null].map(
      (kind, i) => ({
        id: String(i),
        who: "Marta",
        at: "2026-09-30T12:00:00.000Z",
        sentence: "Entry " + i,
        detail: "Reason for change",
        target: kind ? { kind, id: "a/b" } : undefined,
      }),
    );
    const api = new DashboardApi("", async () =>
      Response.json({ rows, total: rows.length, page: 0, people: [] }),
    );
    const { el } = await mountWidget<
      HTMLElement & {
        api: DashboardApi;
        canOpen: (screen: string) => boolean;
        permissions: string[];
      }
    >("dashboard-activity-log-screen", {
      api,
      canOpen: (screen) => screen !== "products",
      permissions: ["person.admin", "menu.manage"],
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const links = () =>
      Array.from(table.shadowRoot!.querySelectorAll("a.row-activate[href]"), (a) =>
        a.getAttribute("href"),
      );
    await vi.waitFor(() => expect(table.shadowRoot!.textContent).toContain("Entry 5"));
    expect(links()).toEqual(["/orders/order/a%2Fb", "/access-roles/role/a%2Fb"]);
    expect(table.shadowRoot!.querySelectorAll('[part~="row-link-chevron"]')).toHaveLength(2);
    el.permissions = [...el.permissions, "schedule.manage", "person.manage"];
    el.canOpen = () => true;
    await vi.waitFor(() =>
      expect(links()).toEqual([
        "/orders/order/a%2Fb",
        "/staff/person/a%2Fb",
        "/access-roles/role/a%2Fb",
        "/staff-roles/role/a%2Fb",
        "/products/product/a%2Fb",
      ]),
    );
    if (width === 390) {
      expect(table.hasAttribute("phone-rows")).toBe(true);
      expect(table.shadowRoot!.querySelector("tr[data-row-key]")!.textContent).toMatch(
        /Entry 0.*Reason for change.*Marta ·/s,
      );
    }
    table.shadowRoot!.querySelector<HTMLElement>("a.row-activate[href]")!.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(location.pathname).toBe("/orders/order/a%2Fb"));
    history.back();
    await vi.waitFor(() => expect(location.pathname).toBe("/activity-log/q/214"));
  },
);

it("lets staff search the kinds of activity in Filters", async () => {
  setLocale("en-GB");
  history.replaceState(null, "", "/activity-log");
  const api = new DashboardApi("", async () =>
    Response.json({ page: 0, total: 0, people: [], rows: [] }),
  );
  const { el } = await mountWidget<HTMLElement & { api: DashboardApi }>(
    "dashboard-activity-log-screen",
    { api },
  );
  const root = el.shadowRoot!;
  const table = root.querySelector("wt-data-table")!.shadowRoot!;
  await vi.waitFor(() => expect(table.querySelector(".filters-trigger")).toBeTruthy());
  expect(table.querySelector(".filters-trigger")!.getAttribute("aria-label")).toBe("Filters");
  table.querySelector<HTMLElement>(".filters-trigger")!.click();
  const group = root.querySelector('[name="group"]')!.shadowRoot!;
  group.querySelector<HTMLElement>(".trigger")!.click();
  await vi.waitFor(() => expect(group.querySelector(".search")).toBeTruthy());
});

it("starts a new search on the first page even when the previous page arrives while typing", async () => {
  setLocale("en-GB");
  history.replaceState(null, "", "/activity-log");
  const pending = deferred<void>();
  const started = deferred<void>();
  const searches: string[] = [];
  const api = new DashboardApi("", async (input) => {
    const params = new URL(String(input), location.href).searchParams;
    const page = Number(params.get("page"));
    if (params.get("search")) {
      searches.push(String(page));
      return Response.json({ code: "request.failed" }, { status: 500 });
    }
    if (page === 1) {
      started.resolve();
      await pending.promise;
    }
    return Response.json({
      page,
      total: 101,
      people: [],
      rows: [{ id: "old", who: "Sam", at: "2027-01-01T10:00:00Z", sentence: "Unfiltered entry" }],
    });
  });
  const { el } = await mountWidget<HTMLElement & { api: DashboardApi }>(
    "dashboard-activity-log-screen",
    { api },
  );
  const root = el.shadowRoot!;
  const table = root.querySelector("wt-data-table")!.shadowRoot!;
  await vi.waitFor(() => expect(table.textContent).toContain("Unfiltered entry"));
  table.querySelector<HTMLElement>("[data-next-page]")!.click();
  await started.promise;
  root
    .querySelector("wt-input")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Marta" } }));
  await vi.waitFor(() => expect(location.pathname).toContain("/q/Marta"));
  pending.resolve();
  await vi.waitFor(() => expect(table.querySelector("[data-first-read-retry]")).toBeTruthy());
  expect(searches).toEqual(["0"]);
  expect(table.textContent).not.toContain("Unfiltered entry");
  expect(table.querySelector("[data-next-page]")).toBeNull();
});
