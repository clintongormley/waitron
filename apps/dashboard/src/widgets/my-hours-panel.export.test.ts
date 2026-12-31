import type { AttendanceExportDialog } from "./attendance-export-dialog.js";
import { afterEach, expect, it, vi } from "vitest";
import { createRequest, LiveData } from "@waitron/dashboard-kit";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { hoursView } from "../../test/hours-fixtures.js";
import { change, click, deferred } from "../../test/manager-hours-fixtures.js";
import "./my-hours-panel.js";
const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
  setLocale(locale);
});
async function mount(available = true, theme?: "light" | "dark") {
  setLocale("en-GB");
  const reads: { path: string; passive: string | null }[] = [];
  const data = {
    available,
    forbidden: false,
  };
  const file = deferred<Blob>();
  const request = createRequest({
    fetchImpl: async (path, init) => {
      reads.push({ path, passive: new Headers(init.headers).get("x-waitron-live") });
      if (path.includes("export-options"))
        return Response.json({ available: data.available, canExportAll: false });
      if (path.includes("/export?")) return new Response(await file.promise);
      if (data.forbidden && path.includes("/hours?"))
        return Response.json({ error: { code: "permission.denied" } }, { status: 403 });
      if (path.endsWith("/inbox"))
        return Response.json({
          personId: "p1",
          revision: "r",
          timeZone: "Europe/Madrid",
          items: [],
          prompts: [],
        });
      if (path.includes("/totals?")) return Response.json({ runs: [] });
      return Response.json(hoursView({ selection: { kind: "week" } }));
    },
  });
  const liveData = new LiveData();
  const m = await mountWidget<HTMLElementTagNameMap["dashboard-my-hours-panel"]>(
    "dashboard-my-hours-panel",
    { request, personId: "p1", active: true, liveData },
    theme,
  );
  const root = m.el.shadowRoot!;
  await expect.poll(() => root.querySelector("workforce-hours-view")?.view).toBeTruthy();
  await expect.poll(() => reads.some((r) => r.path.includes("export-options"))).toBe(true);
  return { ...m, root, reads, data, file, liveData };
}
async function open(root: ShadowRoot) {
  await expect.poll(() => root.querySelector("[data-export]")).toBeTruthy();
  await click(root, "[data-export]");
  const dialog = root.querySelector<AttendanceExportDialog>("dashboard-attendance-export-dialog")!;
  await expect
    .poll(
      () =>
        dialog.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-button"]>(
          "[data-test=export-download]",
        )?.disabled,
    )
    .toBe(false);
  return dialog;
}
it("exports the displayed own range with an editable start, no roster or person query, and passive availability", async () => {
  const m = await mount();
  const dialog = await open(m.root);
  expect(dialog.mode).toBe("own");
  expect(dialog.people).toEqual([]);
  expect(dialog.period).toEqual({ start: "2026-01-05", end: "2026-01-12" });
  expect(dialog.shadowRoot!.querySelector('[name="exportPerson"]')).toBeNull();
  await change(dialog.shadowRoot!, "exportFrom", "2020-01-01");
  const downloaded = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const anchor = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  await click(dialog.shadowRoot!, "[data-test=export-download]");
  await expect.poll(() => m.reads.some((r) => r.path.includes("/export?"))).toBe(true);
  const read = m.reads.find((r) => r.path.includes("/export?"))!;
  expect(read.path).toBe(
    "/management-api/me/attendance/export?from=2020-01-01&before=2026-01-12&format=pdf&audience=standard&locale=en",
  );
  expect(read.passive).toBeNull();
  expect(
    new Set(
      m.reads
        .filter((r) => r.path.includes("export-options"))
        .map((r) => [r.path, r.passive].join(" ")),
    ),
  ).toEqual(new Set(["/management-api/me/attendance/export-options 1"]));
  expect(m.reads.some((r) => r.path.includes("lookups"))).toBe(false);
  m.file.resolve(new Blob(["own record"]));
  await expect.poll(() => anchor.mock.calls.length).toBe(1);
  expect(downloaded).toHaveBeenCalledTimes(1);
});
it("hides export with no enabled provider while Hours remains readable", async () => {
  const m = await mount(false);
  await new Promise(requestAnimationFrame);
  expect(m.root.querySelector("[data-export]")).toBeNull();
  expect(m.root.querySelector("workforce-hours-view")!.view!.workedMinutes).toBe(480);
});
it("retains an edited range across a live Hours refresh", async () => {
  const m = await mount();
  const dialog = await open(m.root);
  await change(dialog.shadowRoot!, "exportFrom", "2020-01-01");
  m.liveData.invalidate([{ type: "time_entries" }]);
  await expect
    .poll(() => m.reads.filter((r) => r.path.includes("/hours?")).length)
    .toBeGreaterThan(1);
  await dialog.updateComplete;
  expect(dialog.open).toBe(true);
  expect(
    dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>('[name="exportFrom"]')!
      .value,
  ).toBe("2020-01-01");
});
it("offers export again after Refresh recovers from a refused Hours read", async () => {
  const m = await mount();
  await expect.poll(() => m.root.querySelector("[data-export]")).toBeTruthy();
  m.data.forbidden = true;
  m.liveData.invalidate([{ type: "time_entries" }]);
  await expect.poll(() => m.root.querySelector("workforce-hours-view")?.view).toBeFalsy();
  expect(m.root.querySelector("[data-export]")).toBeNull();
  m.data.forbidden = false;
  await click(m.root, "[data-read-error] [data-first-read-retry]");
  await expect.poll(() => m.root.querySelector("workforce-hours-view")?.view).toBeTruthy();
  await expect.poll(() => m.root.querySelector("[data-export]")).toBeTruthy();
});
it("shows one connection notice and re-reads both hours and export options", async () => {
  setLocale("en-GB");
  let offline = true;
  let exportFailed = true;
  const paths: string[] = [];
  const request = createRequest({
    fetchImpl: async (path) => {
      paths.push(path);
      if (exportFailed && path.includes("export-options"))
        return new Response(null, { status: 500 });
      if (offline) throw new Error("offline");
      if (path.includes("export-options"))
        return Response.json({ available: true, canExportAll: false });
      if (path.endsWith("/inbox"))
        return Response.json({
          personId: "p1",
          revision: "r",
          timeZone: "Europe/Madrid",
          items: [],
          prompts: [],
        });
      if (path.includes("/totals?")) return Response.json({ runs: [] });
      return Response.json(hoursView({ selection: { kind: "week" } }));
    },
  });
  const { el } = await mountWidget<HTMLElementTagNameMap["dashboard-my-hours-panel"]>(
    "dashboard-my-hours-panel",
    { request, personId: "p1", active: true },
  );
  const root = el.shadowRoot!;
  await expect
    .poll(() => root.querySelector("[data-read-error] [role=alert]")?.textContent?.trim())
    .toBe("Can't reach the box.");
  expect(root.querySelectorAll("[role=alert]")).toHaveLength(1);
  expect(root.querySelectorAll("[data-first-read-retry]")).toHaveLength(1);
  offline = false;
  await click(root, "[data-first-read-retry]");
  await expect.poll(() => paths.filter((p) => p.includes("export-options")).length).toBe(2);
  await expect
    .poll(() => root.querySelector("[role=alert]")?.textContent?.trim())
    .toBe("Export options could not be loaded.");
  paths.length = 0;
  exportFailed = false;
  await click(root, "[data-first-read-retry]");
  await expect.poll(() => root.querySelector("[data-export]")).toBeTruthy();
  expect(paths).toEqual(["/management-api/me/attendance/export-options"]);
  expect(root.querySelector("[data-read-error]")).toBeNull();
});
it.each(["inactive", "person", "disconnect"])("retires a held download after %s", async (kind) => {
  const m = await mount();
  const dialog = await open(m.root);
  const anchor = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const created = vi.spyOn(URL, "createObjectURL");
  await click(dialog.shadowRoot!, "[data-test=export-download]");
  await expect.poll(() => m.reads.some((r) => r.path.includes("/export?"))).toBe(true);
  if (kind === "inactive") m.el.active = false;
  else if (kind === "person") {
    m.el.personId = "p2";
    m.el.active = false;
  } else m.el.remove();
  await m.el.updateComplete;
  m.file.resolve(new Blob(["retired record"]));
  await new Promise(requestAnimationFrame);
  expect(anchor).not.toHaveBeenCalled();
  expect(created).not.toHaveBeenCalled();
});
it.each(["light", "dark"] as const)(
  "own export attached to Hours has accessible controls in %s",
  async (theme) => {
    const m = await mount(true, theme);
    await open(m.root);
    await expectNoA11yViolations(m.host);
  },
);
