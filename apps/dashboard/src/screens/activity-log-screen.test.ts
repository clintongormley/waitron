import { afterEach, expect, it, vi } from "vitest";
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
  for (const type of ["activity_log", "persons"]) {
    who += " Jones";
    api.liveData.invalidate([{ type, id: "entry" }]);
    await vi.waitFor(() => expect(text()).toContain(who));
  }
});

it("retries an unavailable log and reads the next page from the server", async () => {
  setLocale("en-GB");
  history.replaceState(null, "", "/activity-log");
  let first = true;
  const api = new DashboardApi("", async (input) => {
    if (first) {
      first = false;
      return Response.json({ code: "request.failed" }, { status: 500 });
    }
    const url = new URL(String(input), location.href);
    const page = Number(url.searchParams.get("page"));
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
  table()!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await vi.waitFor(() => expect(table()?.textContent).toContain("Latest entry"));
  table()!.querySelector<HTMLElement>("[data-next-page]")!.click();
  await vi.waitFor(() => expect(table()?.textContent).toContain("Earlier entry"));
  expect(table()?.textContent).not.toContain("Latest entry");
});
