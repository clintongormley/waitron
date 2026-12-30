import { userEvent } from "vitest/browser";
import { pressOnBox } from "../testing/phone-press.js";
import { afterEach, expect, it, vi } from "vitest";
import { EMPTY_REQUIRED } from "@waitron/ui";
import type { WtButton, WtCombobox, WtDialog, WtInput } from "@waitron/ui";
import type { DashboardRequest } from "@waitron/dashboard-kit";
import { cleanupWidgets, closeReportsDelivered, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import type { AttendanceExportDialog } from "./attendance-export-dialog.js";
const modules = import.meta.glob<typeof import("./attendance-export-dialog.js")>(
  "./attendance-export-dialog.ts",
);
afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
  setLocale("en-GB");
});

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
async function fixture(
  props: Partial<AttendanceExportDialog> = {},
  file: () => Promise<Blob> = async () => new Blob(["record"]),
  {
    readOptions = async () => ({ available: true, canExportAll: true }),
    awaitDownload = true,
  }: { readOptions?: () => Promise<unknown>; awaitDownload?: boolean } = {},
) {
  setLocale("en-GB");
  const load = modules["./attendance-export-dialog.ts"];
  expect(load, "export dialog exists").toBeTypeOf("function");
  await load!();
  const request = vi.fn(async (path: string) =>
    path.includes("export-options") ? readOptions() : file(),
  ) as unknown as DashboardRequest;
  const { el } = await mountWidget<AttendanceExportDialog>("dashboard-attendance-export-dialog", {
    request,
    open: true,
    scopeKey: "worker:1",
    mode: "own",
    period: { start: "2026-01-01", end: "2026-02-01" },
    ...props,
  });
  const download = () => el.shadowRoot!.querySelector<WtButton>("[data-test=export-download]")!;
  const bottom = () =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>("wt-form-actions")!
      .error;
  if (awaitDownload)
    await expect
      .poll(() => el.shadowRoot!.querySelector<WtButton>("[data-test=export-download]")?.disabled)
      .toBe(false);
  const created: Blob[] = [],
    clicked: string[] = [];
  vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
    created.push(blob as Blob);
    return `blob:record-${created.length}`;
  });
  const revoked = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicked.push(this.download);
  });
  return { el, request: vi.mocked(request), created, clicked, revoked, bottom, download };
}
function field(el: AttendanceExportDialog, name: string) {
  return el.shadowRoot!.querySelector<WtInput | WtCombobox>(`[name=${name}]`)!;
}
async function change(el: AttendanceExportDialog, name: string, value: string) {
  field(el, name).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}
async function send(el: AttendanceExportDialog) {
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=export-download]")!.click();
  await el.updateComplete;
}

it("uses a detached range and own PDF defaults, sends no roster and revokes the exact downloaded URL", async () => {
  const { el, request, clicked, revoked } = await fixture();
  expect(field(el, "exportFrom").value).toBe("2026-01-01");
  expect(field(el, "exportTo").value).toBe("2026-01-31");
  expect(field(el, "exportFormat").value).toBe("pdf");
  expect(field(el, "exportAudience").value).toBe("standard");
  expect(field(el, "exportPerson")).toBeNull();
  await change(el, "exportFrom", "2020-01-01");
  pressOnBox(el.shadowRoot!.querySelector<HTMLElement>("[data-test=export-download]")!);
  expect(request).toHaveBeenCalledTimes(1);
  await send(el);
  await expect.poll(() => clicked).toEqual(["time-record-2020-01-01-2026-01-31-standard.pdf"]);
  expect(request.mock.calls[0]![0]).toBe("/management-api/me/attendance/export-options");
  expect(request.mock.calls[1]).toEqual([
    "/management-api/me/attendance/export?from=2020-01-01&before=2026-02-01&format=pdf&audience=standard&locale=en",
    "GET",
    undefined,
    { as: "blob" },
  ]);
  expect(revoked).toHaveBeenCalledExactlyOnceWith("blob:record-1");
});
it("offers manager Everyone or one person and representatives XLSX", async () => {
  const { el, request, clicked } = await fixture({
    mode: "manager",
    people: [
      { personId: "one", displayName: "Mary" },
      { personId: "two", displayName: "Joseph" },
    ],
    personId: "two",
  });
  expect(field(el, "exportPerson").value).toBe("two");
  await change(el, "exportPerson", "");
  expect(field(el, "exportPerson").shadowRoot!.querySelector(".value")!.textContent).toBe(
    t("attendance_export.everyone"),
  );
  await change(el, "exportAudience", "representatives");
  await change(el, "exportFormat", "xlsx");
  await send(el);
  await expect.poll(() => clicked).toHaveLength(1);
  expect(request.mock.calls[1]![0]).toBe(
    "/management-api/attendance/export?from=2026-01-01&before=2026-02-01&format=xlsx&audience=representatives&locale=en",
  );
  expect(clicked).toEqual(["time-record-2026-01-01-2026-01-31-representatives.xlsx"]);
});
it("rejects reversed dates and exports a single leap day with the next day excluded", async () => {
  const { el, request, clicked } = await fixture();
  await change(el, "exportFrom", "2024-02-29");
  await change(el, "exportTo", "0099-12-31");
  await send(el);
  expect(field(el, "exportTo").error).toBe(t("attendance_export.invalid_date"));
  await change(el, "exportTo", "9999-12-31");
  await send(el);
  expect(field(el, "exportTo").error).toBe(t("attendance_export.invalid_date"));
  await change(el, "exportTo", "2024-02-28");
  await send(el);
  expect(field(el, "exportTo").error).toBe(t("attendance_export.invalid_range"));
  expect(field(el, "exportFrom").error).toBe("");
  expect(request).toHaveBeenCalledTimes(1);
  await change(el, "exportTo", "2024-02-29");
  await send(el);
  expect(request.mock.calls[1]?.[0]).toContain("from=2024-02-29&before=2024-03-01");
  await expect.poll(() => clicked).toEqual(["time-record-2024-02-29-2024-02-29-standard.pdf"]);
});
it("marks every invalid field only after submission and focuses the first, then allows correction", async () => {
  const { el, clicked } = await fixture();
  await change(el, "exportFrom", "");
  await change(el, "exportTo", "2026-02-30");
  expect(field(el, "exportFrom").error).toBe("");
  await send(el);
  expect(field(el, "exportFrom").error).toBe(EMPTY_REQUIRED);
  expect(field(el, "exportTo").error).toBe(t("attendance_export.invalid_date"));
  await change(el, "exportTo", "");
  expect(field(el, "exportTo").error).toBe(EMPTY_REQUIRED);
  expect(el.shadowRoot!.querySelector<WtButton>("[data-test=export-download]")!.disabled).toBe(
    true,
  );
  expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
  await expect
    .poll(
      () =>
        el
          .shadowRoot!.querySelector<WtDialog>("wt-dialog")!
          .querySelector<WtInput>("[name=exportFrom]")!.shadowRoot!.activeElement?.tagName,
    )
    .toBe("INPUT");
  await change(el, "exportFrom", "2026-01-01");
  await change(el, "exportTo", "2026-02-01");
  await send(el);
  await expect.poll(() => clicked).toHaveLength(1);
});
it("explains a partly entered date even when the browser reports an empty value", async () => {
  const { el } = await fixture();
  await change(el, "exportFrom", "");
  const root = field(el, "exportFrom").shadowRoot!;
  const input = root.querySelector("input")!;
  input.focus();
  await userEvent.keyboard("01");
  expect(input.validity.badInput).toBe(true);
  await send(el);
  expect(root.querySelector("[data-error]")?.textContent).toBe(t("attendance_export.invalid_date"));
});
it.each(["2026-99-99", "2026-00-01", "2026-01-00"])(
  "explains the impossible date %s without breaking the form",
  async (date) => {
    const { el, clicked } = await fixture();
    await change(el, "exportFrom", date);
    await send(el);
    await expect.poll(() => field(el, "exportFrom").error).not.toBe("");
    expect(clicked).toEqual([]);
  },
);
it.each([
  ["from", "exportFrom"],
  ["before", "exportTo"],
])("keeps a refused action retryable and puts %s beside %s", async (name, control) => {
  let attempts = 0;
  const { el, clicked } = await fixture({}, async () => {
    if (attempts++ === 0) throw { code: "management.request_invalid", params: { field: name } };
    return new Blob(["retry"]);
  });
  await send(el);
  await expect.poll(() => field(el, control).error).not.toBe("");
  expect(el.shadowRoot!.querySelector<WtButton>("[data-test=export-download]")!.disabled).toBe(
    false,
  );
  await send(el);
  await expect.poll(() => clicked).toHaveLength(1);
});
it.each([
  "scopeKey",
  "request",
  "mode",
  "period",
  "personId",
  "locale",
  "exportFrom",
  "exportTo",
  "exportAudience",
  "exportFormat",
  "close",
  "disconnect",
])("suppresses an old download after %s changes", async (kind) => {
  const held = deferred<Blob>();
  const blob = new Blob(["old"]);
  const { el, created, clicked } = await fixture({}, () => held.promise);
  await send(el);
  if (kind === "scopeKey") el.scopeKey = "other:2";
  else if (kind === "request")
    el.request = vi.fn(async () => ({
      available: true,
      canExportAll: true,
    })) as unknown as DashboardRequest;
  else if (kind === "mode") el.mode = "manager";
  else if (kind === "period") el.period = { start: "2027-01-01", end: "2027-02-01" };
  else if (kind === "personId") el.personId = "other-person";
  else if (kind === "locale") setLocale("es-ES");
  else if (kind === "close") el.open = false;
  else if (kind === "disconnect") el.remove();
  else {
    field(el, kind).dispatchEvent(
      new CustomEvent("wt-change", {
        detail: {
          value: kind.includes("From")
            ? "2020-01-01"
            : kind.includes("To")
              ? "2027-01-01"
              : kind.includes("Audience")
                ? "representatives"
                : "xlsx",
        },
        bubbles: true,
        composed: true,
      }),
    );
  }
  await el.updateComplete;
  held.resolve(blob);
  await new Promise(requestAnimationFrame);
  await el.updateComplete;
  expect(created).toEqual([]);
  expect(clicked).toEqual([]);
});
it.each(["success", "refusal"])(
  "reopened B downloads once while a late A %s cannot act or replace B's message",
  async (outcome) => {
    const a = deferred<Blob>(),
      b = new Blob(["B"]);
    let attempts = 0;
    const { el, created, clicked } = await fixture({}, () =>
      attempts++ === 0 ? a.promise : Promise.resolve(b),
    );
    await send(el);
    el.open = false;
    await el.updateComplete;
    el.scopeKey = "B:2";
    el.open = true;
    await el.updateComplete;
    await expect
      .poll(() => el.shadowRoot!.querySelector<WtButton>("[data-test=export-download]")!.disabled)
      .toBe(false);
    await send(el);
    await expect.poll(() => clicked).toHaveLength(1);
    if (outcome === "success") a.resolve(new Blob(["A"]));
    else a.reject({ code: "authorization.not_permitted" });
    await new Promise(requestAnimationFrame);
    await el.updateComplete;
    expect(created).toEqual([b]);
    expect(clicked).toHaveLength(1);
    expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
  },
);

it("waits quietly for an options read and keeps manager export disabled without export permission", async () => {
  const load = modules["./attendance-export-dialog.ts"]!;
  await load();
  const options = deferred<{ available: boolean; canExportAll: boolean }>();
  const request = vi.fn(() => options.promise) as unknown as DashboardRequest;
  const { el } = await mountWidget<AttendanceExportDialog>("dashboard-attendance-export-dialog", {
    request,
    open: true,
    scopeKey: "viewer:1",
    mode: "manager",
    period: { start: "2026-01-01", end: "2026-02-01" },
  });
  const button = () => el.shadowRoot!.querySelector<WtButton>("[data-test=export-download]")!;
  expect(button().variant).toBe("secondary");
  expect(button().disabled).toBe(true);
  options.resolve({ available: true, canExportAll: false });
  await new Promise(requestAnimationFrame);
  await el.updateComplete;
  expect(button().variant).toBe("secondary");
  expect(button().disabled).toBe(true);
  expect(vi.mocked(request)).toHaveBeenCalledTimes(1);
});

it("does not read or submit until its session scope exists", async () => {
  const load = modules["./attendance-export-dialog.ts"]!;
  await load();
  const request = vi.fn(async () => ({
    available: true,
    canExportAll: true,
  })) as unknown as DashboardRequest;
  const { el } = await mountWidget<AttendanceExportDialog>("dashboard-attendance-export-dialog", {
    request,
    open: true,
    scopeKey: "",
    period: { start: "2026-01-01", end: "2026-02-01" },
  });
  await new Promise(requestAnimationFrame);
  expect(request).not.toHaveBeenCalled();
  expect(el.shadowRoot!.querySelector<WtButton>("[data-test=export-download]")!.disabled).toBe(
    true,
  );
  el.scopeKey = "person:1";
  await el.updateComplete;
  await expect.poll(() => vi.mocked(request).mock.calls.length).toBe(1);
});

it("does not download a selected person removed from the supplied scope while the request waits", async () => {
  const held = deferred<Blob>();
  const { el, created, clicked } = await fixture(
    { mode: "manager", personId: "one", people: [{ personId: "one", displayName: "Mary" }] },
    () => held.promise,
  );
  await send(el);
  el.people = [];
  await el.updateComplete;
  held.resolve(new Blob(["removed-person"]));
  await new Promise(requestAnimationFrame);
  expect(created).toEqual([]);
  expect(clicked).toEqual([]);
});

it("revokes a created URL even when the browser rejects the download", async () => {
  const { el, revoked } = await fixture();
  vi.mocked(HTMLAnchorElement.prototype.click).mockImplementation(() => {
    throw new Error("Cannot start download");
  });
  await send(el);
  await expect.poll(() => revoked.mock.calls.length).toBe(1);
  expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).not.toBe("");
  expect(el.shadowRoot!.querySelector<WtButton>("[data-test=export-download]")!.disabled).toBe(
    false,
  );
});
it("a reopened identical scope downloads B once and ignores a late A with the same binding", async () => {
  const a = deferred<Blob>();
  const b = new Blob(["current B"]);
  let attempts = 0;
  const { el, created, clicked } = await fixture({}, () =>
    attempts++ === 0 ? a.promise : Promise.resolve(b),
  );
  await send(el);
  el.open = false;
  await el.updateComplete;
  el.open = true;
  await el.updateComplete;
  await expect
    .poll(() => el.shadowRoot!.querySelector<WtButton>("[data-test=export-download]")!.disabled)
    .toBe(false);
  await send(el);
  await expect.poll(() => clicked).toHaveLength(1);
  a.resolve(new Blob(["stale A"]));
  await new Promise(requestAnimationFrame);
  await el.updateComplete;
  expect(created).toEqual([b]);
  expect(clicked).toHaveLength(1);
});
it("closing and reopening an identical scope rejects old A before any new download is requested", async () => {
  const a = deferred<Blob>();
  const b = new Blob(["new explicit download"]);
  let attempts = 0;
  const { el, created, clicked } = await fixture({}, () =>
    attempts++ === 0 ? a.promise : Promise.resolve(b),
  );
  await send(el);
  el.open = false;
  await el.updateComplete;
  el.open = true;
  await el.updateComplete;
  await expect
    .poll(() => el.shadowRoot!.querySelector<WtButton>("[data-test=export-download]")!.disabled)
    .toBe(false);
  a.resolve(new Blob(["old closed download"]));
  await new Promise(requestAnimationFrame);
  await el.updateComplete;
  expect(created).toEqual([]);
  expect(clicked).toEqual([]);
  await send(el);
  await expect.poll(() => clicked).toHaveLength(1);
  expect(created).toEqual([b]);
});

it("keeps an invalid From field quiet after reopening", async () => {
  const { el } = await fixture();
  await change(el, "exportFrom", "");
  await send(el);
  expect(field(el, "exportFrom").error).not.toBe("");
  el.open = false;
  await el.updateComplete;
  await el.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.updateComplete;
  await closeReportsDelivered();
  el.open = true;
  await el.updateComplete;
  await expect
    .poll(() => el.shadowRoot!.querySelector<WtButton>("[data-test=export-download]")!.disabled)
    .toBe(false);
  await change(el, "exportFrom", "");
  expect(field(el, "exportFrom").error).toBe("");
  expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
});

it("asks for the record in Spanish from a Spanish screen", async () => {
  const { el, request, clicked } = await fixture();
  setLocale("es-ES");
  await send(el);
  await expect.poll(() => clicked.length).toBe(1);
  expect(request.mock.calls[1]![0]).toBe(
    "/management-api/me/attendance/export?from=2026-01-01&before=2026-02-01&format=pdf&audience=standard&locale=es",
  );
});

it.each(["ca-ES", "ca-ES-valencia", "gl-ES"])(
  "asks for the record in the screen's own language from a %s screen",
  async (locale) => {
    const { el, request, clicked } = await fixture();
    setLocale(locale);
    await send(el);
    await expect.poll(() => clicked.length).toBe(1);
    expect(request.mock.calls[1]![0]).toBe(
      `/management-api/me/attendance/export?from=2026-01-01&before=2026-02-01&format=pdf&audience=standard&locale=${locale}`,
    );
  },
);

it("says the time record export is unavailable and keeps Download disabled", async () => {
  const { bottom, download } = await fixture({}, undefined, {
    readOptions: async () => ({ available: false, canExportAll: false }),
    awaitDownload: false,
  });
  await expect.poll(bottom).toBe(t("attendance_export.unavailable"));
  expect(download().disabled).toBe(true);
});

it("offers to read the export options again after a failed read, and enables Download once read", async () => {
  const reads = [
    () => Promise.reject({ code: "connection.failed" }),
    () => Promise.resolve({ available: true, canExportAll: true }),
  ];
  const { el, request, bottom, download } = await fixture({}, undefined, {
    readOptions: () => reads.shift()!(),
    awaitDownload: false,
  });
  const panel = () => el.shadowRoot!.querySelector("[data-first-read-failed]");
  const retry = () => panel()?.querySelector<WtButton>("[data-floor-retry]");
  await expect.poll(() => panel()?.textContent).toContain("Can't reach the box.");
  expect(
    field(el, "exportFrom").getBoundingClientRect().top - panel()!.getBoundingClientRect().bottom,
  ).toBeCloseTo(16);
  expect(retry()?.textContent?.trim()).toBe("Try again");
  expect(bottom()).toBe("");
  expect(download().disabled).toBe(true);
  retry()!.click();
  await expect.poll(() => download().disabled).toBe(false);
  expect(panel()).toBeNull();
  expect(request).toHaveBeenCalledTimes(2);
});

it("names the export options when the box answers but cannot load them", async () => {
  const { el } = await fixture({}, undefined, {
    readOptions: () => Promise.reject({ code: "report.failed" }),
    awaitDownload: false,
  });
  await expect
    .poll(() => el.shadowRoot!.querySelector("[data-first-read-failed]")?.textContent)
    .toContain(t("attendance_export.options_load_failed"));
});
it("leaves To empty while the period is unavailable", async () => {
  const { el } = await fixture({ period: { start: "", end: "" } });
  expect(field(el, "exportTo").value).toBe("");
});
