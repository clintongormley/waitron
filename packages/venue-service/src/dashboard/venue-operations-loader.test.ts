import { departmentSave, departmentActions } from "../testing/department-edit-fixture.js";
import { afterEach, expect, it, vi } from "vitest";
import { LitElement, html } from "lit";
import { applyTokens, LeaveController } from "@waitron/ui";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { LiveData, setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { VenueServiceApi, type VenueServiceView } from "./client.js";
import { VenueOperationsLoader } from "./venue-operations-loader.js";
customElements.define("a10-venue-operations-loader", class extends VenueOperationsLoader {});

const initialUrl = location.href;
const hosts: HTMLElement[] = [];
function model(name = "Restaurant"): VenueServiceView {
  return {
    departments: [
      { id: "d1", name, tradingName: "Casa", active: true },
      { id: "d2", name: "Deli", tradingName: "Shop", active: false },
    ],
    zones: [],
    floorZones: [],
    salePolicies: { departments: [], zones: [] },
    readiness: [],

    needsClearingDepartmentIds: [],
    lateSendManagerDepartmentIds: [],
    warningMinutesByDepartment: {},
    estimatedMarginByDepartment: {},
  };
}
class App extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`<a10-venue-operations-loader></a10-venue-operations-loader
      >${this.leave.render({ heading: "Unsaved changes", message: "Discard unsaved changes?", keepLabel: "Keep editing", discardLabel: "Discard changes" })}`;
  }
}
customElements.define("a10-load-ownership-app", App);
afterEach(() => {
  hosts.splice(0).forEach((host) => host.remove());
  vi.restoreAllMocks();
  history.replaceState(null, "", initialUrl);
  setLocale("en");
});
async function mount(path = "/venue-operations", initial = model()) {
  history.replaceState(null, "", path);
  setLocale("en");
  let value = initial;
  let failRead = false;
  let hoursError: unknown;
  let failWrite = false;
  let pendingRead: Promise<VenueServiceView> | undefined;
  let pendingSave: Promise<VenueServiceView> | undefined;
  const liveData = new LiveData();
  const request = vi.fn<(url: string, method?: string, body?: unknown) => Promise<unknown>>(
    async (url, method = "GET") => {
      if (method !== "GET") {
        if (failWrite) throw { code: "connection.failed" };
        if (url.endsWith("/settings") && pendingSave) {
          const answer = pendingSave;
          pendingSave = undefined;
          return answer;
        }
        return url.endsWith("/settings") ? structuredClone(value) : { id: "new" };
      }
      if (url.endsWith("/opening-hours") && hoursError) throw hoursError;
      if (url === "/management-api/venue-service") {
        if (pendingRead) {
          const pending = pendingRead;
          pendingRead = undefined;
          return pending;
        }
        if (failRead) throw new Error("offline");
        return structuredClone(value);
      }
      if (url === "/management-api/zones") return value.floorZones;
      return [];
    },
  );
  const app = document.createElement("a10-load-ownership-app") as App;
  hosts.push(app);
  applyTokens(app);
  document.body.append(app);
  await app.updateComplete;
  const loader = app.shadowRoot!.querySelector("a10-venue-operations-loader")! as LitElement & {
    api: VenueServiceApi;
  };
  loader.api = new VenueServiceApi(request as DashboardRequest, liveData);
  await expect
    .poll(() => loader.shadowRoot?.querySelector("venue-departments-shell") ?? null)
    .not.toBeNull();
  const shell = loader.shadowRoot!.querySelector("venue-departments-shell")!;
  await expect.poll(() => shell.model?.departments[0]?.name).toBe("Restaurant");
  await shell.updateComplete;
  return {
    loader,
    shell,
    app,
    request,
    liveData,
    value: (next: VenueServiceView) => {
      value = next;
    },
    failHours: (error: unknown) => {
      hoursError = error;
      loader.api.openingHours.rereadWatches();
    },
    readFailure: (failed: boolean) => {
      failRead = failed;
    },
    writeFailure: (failed: boolean) => {
      failWrite = failed;
    },
    deferSave: () => {
      let resolve!: (value: VenueServiceView) => void;
      pendingSave = new Promise((yes) => {
        resolve = yes;
      });
      return { resolve };
    },
    deferRead: () => {
      let resolve!: (value: VenueServiceView) => void;
      let reject!: (error: unknown) => void;
      pendingRead = new Promise((yes, no) => {
        resolve = yes;
        reject = no;
      });
      return { resolve, reject };
    },
  };
}
function emit(el: HTMLElement, name: string, detail: object = {}) {
  el.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
}
async function renameDepartment(shell: HTMLElementTagNameMap["venue-departments-shell"]) {
  emit(shell.shadowRoot!.querySelector("departments-list")!, "open-department", {
    departmentId: "d1",
  });
  await shell.updateComplete;
  await expect.poll(() => shell.shadowRoot!.querySelector("department-page")).toBeTruthy();
  const editor = shell.shadowRoot!.querySelector("department-page")!;
  await editor.updateComplete;
  const dialog = editor.shadowRoot!.querySelector("department-settings")!;
  await dialog.updateComplete;
  emit(dialog.shadowRoot!.querySelector("[name=name]")!, "wt-change", { value: "Changed name" });
  await dialog.updateComplete;
  departmentSave(dialog).click();
  return dialog;
}
const reads = (request: ReturnType<typeof vi.fn>) =>
  request.mock.calls.filter(
    (call) => call[0] === "/management-api/venue-service" && (call[1] ?? "GET") === "GET",
  ).length;
async function invalidate(liveData: LiveData, request: ReturnType<typeof vi.fn>) {
  const count = reads(request);
  liveData.invalidate([{ type: "departments", id: "d1" }]);
  await expect.poll(() => reads(request)).toBeGreaterThan(count);
}
it("shows the departments heading above first-read shapes until the list arrives", async () => {
  history.replaceState(null, "", "/venue-operations");
  setLocale("en");
  let finish!: (value: VenueServiceView) => void;
  const pending = new Promise<VenueServiceView>((resolve) => {
    finish = resolve;
  });
  const loader = document.createElement("a10-venue-operations-loader") as VenueOperationsLoader;
  const request = vi.fn(async (path: string) =>
    path === "/management-api/venue-service" ? pending : [],
  );
  loader.api = new VenueServiceApi(request as DashboardRequest);
  hosts.push(loader);
  document.body.append(loader);
  try {
    await loader.updateComplete;
    expect(loader.shadowRoot!.querySelector("h2")?.textContent?.trim()).toBe("Departments");
    await expect
      .poll(() => loader.shadowRoot!.querySelector("h2 ~ .first-content-read wt-placeholder"))
      .toBeTruthy();
  } finally {
    finish(model());
  }
  await expect
    .poll(() => loader.shadowRoot!.querySelector("venue-departments-shell"))
    .not.toBeNull();
  expect(loader.shadowRoot!.querySelector("wt-placeholder")).toBeNull();
});
it("the initial read opens the department list actively and later live reads are passive", async () => {
  const { shell, request, value, liveData } = await mount();
  expect(shell.shadowRoot!.querySelector("departments-list")).not.toBeNull();
  expect(request).toHaveBeenCalledWith("/management-api/venue-service", "GET", undefined, {
    passive: false,
  });
  request.mockClear();
  value(model("New live name"));
  await invalidate(liveData, request);
  await expect.poll(() => shell.model.departments[0]!.name).toBe("New live name");
  expect(request).toHaveBeenCalledWith("/management-api/zones", "GET", undefined, {
    passive: true,
  });
  expect(request).toHaveBeenCalledWith("/management-api/venue-service", "GET", undefined, {
    passive: true,
  });
});
it("a live read updates the heading without resetting the dirty Settings draft", async () => {
  const { shell, value, liveData, request } = await mount("/venue-operations/department/d1");
  const page = shell.shadowRoot!.querySelector("department-page")!;
  await page.updateComplete;
  const settings = page.shadowRoot!.querySelector("department-settings")!;
  await settings.updateComplete;
  emit(settings.shadowRoot!.querySelector("[name=name]")!, "wt-change", { value: "My draft" });
  await settings.updateComplete;
  value(model("New heading"));
  await invalidate(liveData, request);
  await expect.poll(() => page.shadowRoot!.querySelector("h1")!.textContent).toBe("New heading");
  expect(
    settings.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!.value,
  ).toBe("My draft");
  const unload = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);
});
it.each(["resolve", "reject"] as const)(
  "an old live read that will %s cannot replace a successful action refresh",
  async (answer) => {
    const { shell, liveData, request, value, deferRead, loader } = await mount();
    const pending = deferRead();
    await invalidate(liveData, request);
    value(model("Saved name"));
    await renameDepartment(shell);
    await expect.poll(() => shell.model.departments[0]!.name).toBe("Saved name");
    if (answer === "resolve") pending.resolve(model("Old live name"));
    else pending.reject(new Error("old failure"));
    await expect.poll(() => shell.getAttribute("aria-busy")).toBe("false");
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await loader.updateComplete;
    await shell.updateComplete;
    expect(shell.model.departments[0]!.name).toBe("Saved name");
    expect(shell.shadowRoot!.querySelector("[role=alert]")).toBeNull();
  },
);
it("a failed live read keeps the shown list and its recovery clears the load error", async () => {
  const { shell, loader, readFailure, liveData, request, value } = await mount();
  readFailure(true);
  await invalidate(liveData, request);
  await expect
    .poll(() =>
      shell
        .shadowRoot!.querySelector("departments-list > [data-first-read-failed] [role=alert]")
        ?.textContent?.trim(),
    )
    .toBe("The venue configuration could not be loaded.");
  expect(loader.shadowRoot!.querySelector("[data-first-read-failed]")).toBeNull();
  const panel = shell.shadowRoot!.querySelector("[data-first-read-failed]")!;
  const list = shell.shadowRoot!.querySelector("departments-list")!.shadowRoot!;
  expect(list.querySelector(".toolbar")!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    panel.getBoundingClientRect().top,
  );
  expect(
    list.querySelector("wt-data-table")!.getBoundingClientRect().top -
      panel.getBoundingClientRect().bottom,
  ).toBeCloseTo(12);

  expect(shell.model.departments[0]!.name).toBe("Restaurant");
  expect(shell.shadowRoot!.querySelector("departments-list")).not.toBeNull();
  readFailure(false);
  value(model("Recovered"));
  await invalidate(liveData, request);
  await expect.poll(() => shell.model.departments[0]!.name).toBe("Recovered");
  expect(shell.shadowRoot!.querySelector("[role=alert]")).toBeNull();
});
it("retries a failed refresh after a save together with the failed live read", async () => {
  const { shell, loader, readFailure, liveData, request, value } = await mount();
  readFailure(true);
  await renameDepartment(shell);
  await expect.poll(() => shell.shadowRoot!.querySelector("[data-first-read-retry]")).toBeTruthy();
  await invalidate(liveData, request);
  expect(loader.shadowRoot!.querySelector("[role=alert]")).toBeNull();
  const buttons = shell.shadowRoot!.querySelectorAll<HTMLElement>("[data-first-read-retry]");
  expect(buttons).toHaveLength(1);
  readFailure(false);
  value(model("Recovered"));
  request.mockClear();
  buttons[0]!.focus();
  buttons[0]!.click();
  await expect.poll(() => shell.model.departments[0]!.name).toBe("Recovered");
  expect(shell.shadowRoot!.querySelector("[role=alert]")).toBeNull();
  const list = shell.shadowRoot!.querySelector("departments-list")!;
  await expect.poll(() => list.shadowRoot!.activeElement?.localName).toBe("h2");
  expect(request).toHaveBeenCalledWith("/management-api/venue-service", "GET", undefined, {
    passive: false,
  });
});
it("detaching the load wrapper releases reads and rejects a pending snapshot", async () => {
  const { shell, loader, liveData, request, deferRead } = await mount();
  const pending = deferRead();
  await invalidate(liveData, request);
  loader.remove();
  const count = reads(request);
  expect(liveData.interests).toEqual([]);
  pending.resolve(model("Detached"));
  liveData.invalidate([{ type: "departments", id: "d1" }]);
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  expect(reads(request)).toBe(count);
  expect(shell.model.departments[0]!.name).toBe("Restaurant");
});

it("an action refresh updates another cached observer when the change feed is silent", async () => {
  const { shell, loader, value } = await mount();
  const second = document.createElement("a10-venue-operations-loader") as VenueOperationsLoader;
  second.api = loader.api;
  hosts.push(second);
  document.body.append(second);
  await expect
    .poll(
      () => second.shadowRoot?.querySelector("venue-departments-shell")?.model.departments[0]!.name,
    )
    .toBe("Restaurant");
  value(model("Saved without feed"));
  await renameDepartment(shell);
  await expect.poll(() => shell.model.departments[0]!.name).toBe("Saved without feed");
  await expect
    .poll(
      () => second.shadowRoot!.querySelector("venue-departments-shell")!.model.departments[0]!.name,
    )
    .toBe("Saved without feed");
});
it.each(["live", "retry"])("an initial load failure recovers via %s", async (via) => {
  history.replaceState(null, "", "/venue-operations");
  const liveData = new LiveData();
  let failed = true;
  const request = vi.fn(async (path: string) => {
    if (path.endsWith("/management-api/zones")) return [];
    if (failed) throw new Error("offline");
    return model();
  });
  const loader = document.createElement("a10-venue-operations-loader") as VenueOperationsLoader;
  loader.api = new VenueServiceApi(request as DashboardRequest, liveData);
  hosts.push(loader);
  document.body.append(loader);
  await expect
    .poll(() => loader.shadowRoot?.querySelector("[role=alert]")?.textContent?.trim())
    .toBe("The venue configuration could not be loaded.");
  expect(
    loader.shadowRoot!.querySelector("h2 ~ [data-first-read-failed] [data-first-read-retry]"),
  ).not.toBeNull();
  expect(loader.shadowRoot!.querySelector("venue-departments-shell")).toBeNull();
  failed = false;
  request.mockClear();
  if (via === "live") await invalidate(liveData, request);
  else {
    const button = loader.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!;
    button.focus();
    button.click();
  }
  await expect
    .poll(
      () => loader.shadowRoot!.querySelector("venue-departments-shell")?.model.departments[0]!.name,
    )
    .toBe("Restaurant");
  expect(loader.shadowRoot!.querySelector("[role=alert]")).toBeNull();
  if (via === "retry") {
    const shell = loader.shadowRoot!.querySelector("venue-departments-shell")!;
    await expect
      .poll(
        () =>
          shell.shadowRoot?.querySelector("departments-list")?.shadowRoot?.activeElement?.localName,
      )
      .toBe("h2");
  }
  expect(request).toHaveBeenCalledWith("/management-api/venue-service", "GET", undefined, {
    passive: via === "live",
  });
});
it("live recovery clears a refresh failure without clearing a later action refusal", async () => {
  const { shell, loader, readFailure, writeFailure, request, liveData } = await mount();
  readFailure(true);
  await renameDepartment(shell);
  await expect
    .poll(() => shell.shadowRoot!.querySelector("[role=alert]")?.textContent?.trim())
    .toBe("The venue configuration could not be loaded.");
  writeFailure(true);
  const dialog = await renameDepartment(shell);
  const bottom = async () =>
    (await formMessageOf(departmentActions(dialog)))?.textContent?.trim() ?? "";
  await expect.poll(bottom).toBe("The change could not be saved.");
  expect(shell.shadowRoot!.querySelector("[role=alert]")?.textContent?.trim()).toBe(
    "The venue configuration could not be loaded.",
  );
  readFailure(false);
  await invalidate(liveData, request);
  await loader.updateComplete;
  await shell.updateComplete;
  expect(await bottom()).toBe("The change could not be saved.");
  expect(shell.shadowRoot!.querySelector("[role=alert]")).toBeNull();
  expect(
    dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!.value,
  ).toBe("Changed name");
});
it("a reconnected load wrapper reads passively and retains its Settings draft", async () => {
  const { shell, loader, app, request } = await mount("/venue-operations/department/d1");
  const page = shell.shadowRoot!.querySelector("department-page")!;
  await page.updateComplete;
  const settings = page.shadowRoot!.querySelector("department-settings")!;
  await settings.updateComplete;
  emit(settings.shadowRoot!.querySelector("[name=name]")!, "wt-change", { value: "Retained" });
  await settings.updateComplete;
  const count = reads(request);
  loader.remove();
  app.shadowRoot!.append(loader);
  await expect.poll(() => reads(request)).toBeGreaterThan(count);
  await settings.updateComplete;
  expect(
    settings.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!.value,
  ).toBe("Retained");
  expect(request).toHaveBeenCalledWith("/management-api/venue-service", "GET", undefined, {
    passive: true,
  });
  const unload = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);
});

it.each(["resolve", "reject"] as const)(
  "a shared live read that will %s retains another observer's action snapshot",
  async (answer) => {
    const { shell, loader, value, deferRead, liveData, request } = await mount();
    const second = document.createElement("a10-venue-operations-loader") as VenueOperationsLoader;
    second.api = loader.api;
    hosts.push(second);
    document.body.append(second);
    await expect
      .poll(
        () =>
          second.shadowRoot?.querySelector("venue-departments-shell")?.model.departments[0]!.name,
      )
      .toBe("Restaurant");
    const other = second.shadowRoot!.querySelector("venue-departments-shell")!;
    await other.updateComplete;
    const pending = deferRead();
    await invalidate(liveData, request);
    value(model("Saved in second observer"));
    await renameDepartment(other);
    await expect.poll(() => other.model.departments[0]!.name).toBe("Saved in second observer");
    // Hold the next cache read so it cannot conceal the old read's result.
    const next = deferRead();
    const count = reads(request);
    if (answer === "resolve") pending.resolve(model("Old shared name"));
    else pending.reject(new Error("old shared failure"));
    await expect.poll(() => reads(request)).toBeGreaterThan(count);
    await loader.updateComplete;
    await second.updateComplete;
    await shell.updateComplete;
    await other.updateComplete;
    const names = [shell.model.departments[0]!.name, other.model.departments[0]!.name];
    const errors = [shell, other].map((el) =>
      el.shadowRoot!.querySelector("[role=alert]")?.textContent?.trim(),
    );
    next.resolve(model("Saved in second observer"));
    expect(names).toEqual(["Saved in second observer", "Saved in second observer"]);
    expect(errors).toEqual([undefined, undefined]);
  },
);

it("opening an already cached query displays it without extending the session", async () => {
  history.replaceState(null, "", "/venue-operations");
  const data = new LiveData();
  const request = vi.fn(async (path: string) =>
    path.endsWith("/management-api/zones") ? [] : model("Cached restaurant"),
  );
  const api = new VenueServiceApi(request as DashboardRequest, data);
  const observation = data.observe(
    {
      key: "venue-service:operations",
      dependencies: [{ type: "departments" }],
      read: () => api.background.load(),
    },
    () => {},
  );
  try {
    await expect.poll(() => observation.snapshot.status).toBe("ready");
    const count = request.mock.calls.length;
    const loader = document.createElement("a10-venue-operations-loader") as VenueOperationsLoader;
    loader.api = api;
    hosts.push(loader);
    document.body.append(loader);
    await expect
      .poll(
        () =>
          loader.shadowRoot?.querySelector("venue-departments-shell")?.model.departments[0]!.name,
      )
      .toBe("Cached restaurant");
    expect(request.mock.calls.slice(count)).toEqual([
      ["/management-api/venue-service/opening-hours", "GET", undefined, { passive: true }],
    ]);
  } finally {
    observation.unsubscribe();
  }
});

it.each([
  ["en", "The change could not be saved.", "The venue configuration could not be loaded."],
  ["es", "No se pudo guardar el cambio.", "No se pudo cargar la configuración del local."],
] as const)(
  "an open refused dialog retains its draft through live failure and recovery in %s",
  async (locale, refusal, loadError) => {
    const { shell, loader, liveData, request, value, readFailure } = await mount();
    setLocale(locale);
    emit(shell.shadowRoot!.querySelector("departments-list")!, "add-department");
    await shell.updateComplete;
    const dialog = shell.shadowRoot!.querySelector("department-dialogs")!;
    await dialog.updateComplete;
    const name =
      dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
    emit(name, "wt-change", { value: "Brunch" });
    await dialog.updateComplete;
    request.mockRejectedValueOnce({ code: "connection.failed" });
    const save = departmentSave(dialog);
    save.click();
    const bottom = async () =>
      (await formMessageOf(departmentActions(dialog)))?.textContent?.trim() ?? "";
    await expect.poll(bottom).toBe(refusal);
    expect(name.error).toBe("");
    expect(save.disabled).toBe(false);
    expect(loader.shadowRoot!.querySelector("[role=alert]")).toBeNull();
    expect(shell.shadowRoot!.querySelector("[role=alert]")).toBeNull();

    readFailure(true);
    await invalidate(liveData, request);
    await expect
      .poll(() =>
        shell
          .shadowRoot!.querySelector("departments-list > [data-first-read-failed] [role=alert]")
          ?.textContent?.trim(),
      )
      .toBe(loadError);
    expect(await bottom()).toBe(refusal);
    expect(name.value).toBe("Brunch");
    expect(dialog.dialog?.kind).toBe("add-department");
    expect(save.disabled).toBe(false);

    readFailure(false);
    value(model("Updated elsewhere"));
    await invalidate(liveData, request);
    await expect.poll(() => shell.model.departments[0]!.name).toBe("Updated elsewhere");
    await dialog.updateComplete;
    expect(await bottom()).toBe(refusal);
    expect(name.value).toBe("Brunch");
    expect(save.disabled).toBe(false);
    expect(loader.shadowRoot!.querySelector("[role=alert]")).toBeNull();
    expect(shell.shadowRoot!.querySelector("[role=alert]")).toBeNull();
    expect(request.mock.calls.filter((call) => call[1] === "POST")).toHaveLength(1);
  },
);

it("a live failure behind an unsaved dialog leaves its Save message empty", async () => {
  const { shell, liveData, request, readFailure } = await mount();
  emit(shell.shadowRoot!.querySelector("departments-list")!, "add-department");
  await shell.updateComplete;
  const dialog = shell.shadowRoot!.querySelector("department-dialogs")!;
  await dialog.updateComplete;
  emit(dialog.shadowRoot!.querySelector("[name=name]")!, "wt-change", { value: "Brunch" });
  await dialog.updateComplete;
  readFailure(true);
  await invalidate(liveData, request);
  await expect
    .poll(() =>
      shell
        .shadowRoot!.querySelector("departments-list > [data-first-read-failed] [role=alert]")
        ?.textContent?.trim(),
    )
    .toBe("The venue configuration could not be loaded.");
  expect((await formMessageOf(departmentActions(dialog)))?.textContent?.trim() ?? "").toBe("");
  expect(dialog.dialog?.kind).toBe("add-department");
  expect(
    dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!.value,
  ).toBe("Brunch");
  expect(departmentSave(dialog).disabled).toBe(false);
  expect(request.mock.calls.filter((call) => call[1] === "POST")).toHaveLength(0);
});

it("receipt changes refresh department description setup passively", async () => {
  const { shell, request, value, liveData } = await mount();
  const next = model();
  next.readiness.push(
    Object.assign(
      {},
      {
        code: "department.operation_description_required" as const,
        departmentId: "d1",
        departmentName: "Restaurant",
      },
    ),
  );
  value(next);
  const count = reads(request);
  liveData.invalidate([{ type: "departments", id: "d1" }]);
  await expect.poll(() => reads(request)).toBeGreaterThan(count);
  await expect
    .poll(() => shell.model.readiness)
    .toEqual([
      {
        code: "department.operation_description_required" as const,
        departmentId: "d1",
        departmentName: "Restaurant",
      },
    ]);
  expect(request).toHaveBeenCalledWith("/management-api/venue-service", "GET", undefined, {
    passive: true,
  });
  value(model());
  liveData.invalidate([{ type: "departments", id: "d1" }]);
  await expect.poll(() => shell.model.readiness).toEqual([]);
});

async function openSettings(shell: HTMLElementTagNameMap["venue-departments-shell"]) {
  const editor = shell.shadowRoot!.querySelector("department-page")!;
  await editor.updateComplete;
  const form = editor.shadowRoot!.querySelector("department-settings")!;
  await form.updateComplete;
  return form;
}
const inputValue = (form: HTMLElementTagNameMap["department-settings"], name: string) =>
  form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(`[name=${name}]`)!.value;
function submit(form: HTMLElementTagNameMap["department-settings"]) {
  departmentSave(form).click();
}
async function reopen(shell: HTMLElementTagNameMap["venue-departments-shell"]) {
  await expect.poll(() => shell.shadowRoot!.querySelector("department-page")).toBeNull();
  emit(shell.shadowRoot!.querySelector("departments-list")!, "open-department", {
    departmentId: "d1",
  });
  await expect.poll(() => shell.shadowRoot!.querySelector("department-page")).toBeTruthy();
  return openSettings(shell);
}
it.each(["live", "one-off"] as const)(
  "an older %s read cannot take back a saved department name when its refresh fails",
  async (kind) => {
    const { shell, request, liveData, value, deferRead, deferSave, readFailure } = await mount(
      "/venue-operations/department/d1",
    );
    const form = await openSettings(shell);
    const saved = deferSave();
    const pending = deferRead();
    if (kind === "live") await invalidate(liveData, request);
    value(model("Restaurant revised"));
    emit(form.shadowRoot!.querySelector("[name=name]")!, "wt-change", {
      value: "Restaurant revised",
    });
    await form.updateComplete;
    submit(form);
    await expect
      .poll(() =>
        request.mock.calls.some(([path, method]) => path.endsWith("/settings") && method === "PUT"),
      )
      .toBe(true);
    if (kind === "one-off") {
      emit(shell.shadowRoot!.querySelector("department-page")!, "written");
      await expect.poll(() => reads(request)).toBe(2);
    }
    readFailure(true);
    saved.resolve(model("Restaurant revised"));
    pending.resolve(model("Restaurant"));
    await expect.poll(() => shell.model.departments[0]!.name).toBe("Restaurant revised");
    const shown = await reopen(shell);
    await expect.poll(() => inputValue(shown, "name")).toBe("Restaurant revised");
    value(model("Another manager"));
    readFailure(false);
    await invalidate(liveData, request);
    await expect.poll(() => inputValue(shown, "name")).toBe("Another manager");
  },
);
it("an older live copy cannot undo a saved warning timing", async () => {
  const initial = model();
  initial.zones = [
    {
      id: "room",
      name: "Dining room",
      departmentId: "d1",
      departmentName: "Restaurant",
      serviceMode: "table_tab",
      active: true,
    },
  ];
  initial.warningMinutesByDepartment = { d1: { noOrderWarnMinutes: 5, quietWarnMinutes: 20 } };
  const { shell, request, liveData, value, deferRead, readFailure } = await mount(
    "/venue-operations/department/d1/view/service",
    initial,
  );
  const form = await openSettings(shell);
  emit(form.shadowRoot!.querySelector("[name=noOrderWarnMinutes]")!, "wt-change", { value: "off" });
  await form.updateComplete;
  const pending = deferRead();
  await invalidate(liveData, request);
  const saved = structuredClone(initial);
  saved.warningMinutesByDepartment.d1!.noOrderWarnMinutes = null;
  value(saved);
  readFailure(true);
  submit(form);
  await expect
    .poll(() => request.mock.calls.filter(([, method]) => method === "PUT").length)
    .toBe(1);
  pending.resolve(initial);
  await expect.poll(() => shell.model.warningMinutesByDepartment.d1?.noOrderWarnMinutes).toBeNull();
  const shown = await reopen(shell);
  expect(
    shown.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "[name=noOrderWarnMinutes]",
    )!.value,
  ).toBe("off");
});

it("a department save answered after leaving reaches its shell without restarting reads", async () => {
  const { shell, loader, request, value, deferSave } = await mount(
    "/venue-operations/department/d1",
  );
  const form = await openSettings(shell);
  const saved = deferSave();
  emit(form.shadowRoot!.querySelector("[name=name]")!, "wt-change", {
    value: "Restaurant revised",
  });
  await form.updateComplete;
  submit(form);
  await expect.poll(() => request.mock.calls.some(([, method]) => method === "PUT")).toBe(true);
  loader.remove();
  const before = reads(request);
  value(model("Restaurant revised"));
  saved.resolve(model("Restaurant revised"));
  await expect.poll(() => shell.model.departments[0]!.name).toBe("Restaurant revised");
  await loader.updateComplete;
  expect(reads(request)).toBe(before);
  const second = document.createElement("a10-venue-operations-loader") as VenueOperationsLoader;
  second.api = loader.api;
  hosts.push(second);
  document.body.append(second);
  await expect
    .poll(
      () => second.shadowRoot?.querySelector("venue-departments-shell")?.model.departments[0]!.name,
    )
    .toBe("Restaurant revised");
});

it("combines failed hours and department reads in one retry", async () => {
  const { shell, failHours, readFailure, request, liveData } = await mount();
  const root = shell.shadowRoot!;
  const list = root.querySelector("departments-list")!.shadowRoot!;
  const buttons = () => [
    ...root.querySelectorAll("[data-first-read-retry]"),
    ...list.querySelectorAll("[data-first-read-retry]"),
  ];
  failHours(new Error("offline"));
  await expect.poll(() => buttons().length).toBe(1);
  expect(
    (root.querySelector("[role=alert]") ?? list.querySelector("[role=alert]"))?.textContent?.trim(),
  ).toBe("Opening hours could not be loaded.");
  failHours({ code: "connection.failed" });
  readFailure(true);
  await invalidate(liveData, request);
  await expect.poll(() => shell.readFailure).not.toBeNull();
  expect(buttons()).toHaveLength(1);
  expect(root.querySelector("[role=alert]")?.textContent).toContain("Can't reach the box.");
  readFailure(false);
  request.mockClear();
  (buttons()[0] as HTMLElement).click();
  await expect
    .poll(() => request.mock.calls.map(([url]) => url))
    .toEqual(
      expect.arrayContaining([
        "/management-api/venue-service",
        "/management-api/venue-service/opening-hours",
      ]),
    );
});
