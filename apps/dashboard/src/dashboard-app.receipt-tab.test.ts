import { EMPTY_REQUIRED, navigationGuardFor } from "@waitron/ui";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setLocale, t } from "./i18n/t.js";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import {
  deferred,
  receiptModel,
  editReceipt,
  receiptField,
  receiptSave,
  receiptRoot,
} from "./testing/department-receipt-editor-fixture.js";
import {
  deep,
  departmentDialog,
  departmentForm,
  mountReceiptApp as mount,
  mountReceiptTab,
  receiptTabEditor,
  venueServiceModel,
} from "./testing/department-receipt-app-fixture.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
  history.replaceState(null, "", "/");
});
it.each([true, false])(
  "mounts the selected protected receipt editor on the Receipts tab with installed description visibility (%s)",
  async (required) => {
    const { app, editor } = await mountReceiptTab({ required });
    expect(departmentForm(app)!.tab).toBe("receipt");
    expect(receiptTabEditor(app)!.subject).toEqual({ id: "bar", name: "Bar" });
    expect(receiptRoot(editor).querySelector("[name=operationDescription]")).toBeNull();
    await expect.poll(() => !!detailsDescription(app)).toBe(required);
    expect(deep(app.shadowRoot!, "dashboard-receipts-screen")).toBeNull();
    expect(departmentDialog(app)!.shadowRoot!.querySelector("h1")!.textContent).toBe("Bar");
  },
);
it("successful receipt save closes the department page when the department form is clean", async () => {
  const { app, fetchImpl, editor } = await mountReceiptTab();
  await editReceipt(editor, "email", "bar@example.com");
  expect(departmentForm(app)!.hasUnsavedChanges).toBe(false);
  const department = departmentDialog(app)!;
  const toggle = receiptRoot(editor).querySelector<HTMLElementTagNameMap["wt-switch"]>(
    "wt-switch[name=printTradingName]",
  )!;
  await toggle.updateComplete;
  await userEvent.click(page.elementLocator(toggle.shadowRoot!.querySelector("label")!));

  await userEvent.click(page.elementLocator(receiptSave(editor)));
  await expect.poll(() => department.isConnected).toBe(false);
  await expect.poll(() => location.pathname).toBe("/venue-operations");
  expect(
    JSON.parse(
      fetchImpl.mock.calls.find(
        ([path, init]) => path.endsWith("/bar/receipt") && init.method === "PUT",
      )![1].body as string,
    ),
  ).toEqual({
    receipt: { ...receiptModel.receipt, email: "bar@example.com" },
    policy: { ...receiptModel.policy, printTradingName: false },
  });
  expect(receiptTabEditor(app)).toBeNull();
  expect(departmentDialog(app)).toBeNull();
  const list = deep(
    app.shadowRoot!,
    "departments-list",
  ) as HTMLElementTagNameMap["departments-list"];
  await expect
    .poll(
      () =>
        list?.model?.salePolicies.departments.find((policy) => policy.departmentId === "bar")
          ?.printTradingName,
    )
    .toBe(false);
});
it("a live receipt read after Cancel begins cannot keep the page open", async () => {
  const held = deferred<Response>();
  let hold = false;
  const { app, api, fetchImpl, department } = await mountReceiptTab({
    respond: (path, init) =>
      hold && path.endsWith("/bar/receipt") && init.method !== "PUT" ? held.promise : undefined,
  });
  const reads = () =>
    fetchImpl.mock.calls.filter(
      ([path, init]) => path.endsWith("/bar/receipt") && init.method !== "PUT",
    ).length;
  expect(reads()).toBe(1);
  hold = true;
  api.liveData.invalidate([{ type: "departments" }]);
  await expect.poll(reads).toBe(2);
  expect(await department.leave("cancel")).toBe(true);
  expect(department.isConnected).toBe(false);
  held.resolve(
    new Response(
      JSON.stringify({ ...receiptModel, venueDefaults: {}, operationDescriptionRequired: true }),
      { headers: { "content-type": "application/json" } },
    ),
  );
  await expect.poll(() => location.pathname).toBe("/venue-operations");
  expect(department.isConnected).toBe(false);
  expect(receiptTabEditor(app)).toBeNull();
  expect(departmentDialog(app)).toBeNull();
});
it("a dirty receipt draft asks before another department's Receipts address; Keep stays, Discard opens it", async () => {
  const { app } = await mountReceiptTab({
    departments: [
      { id: "bar", name: "Bar" },
      { id: "cafe", name: "Cafe" },
    ],
  });
  const editor = receiptTabEditor(app)!;
  await editReceipt(editor, "email", "draft@example.com");
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  const cafe = "/venue-operations/department/cafe/view/receipt";
  for (const decision of ["keep", "discard"] as const) {
    void navigationGuardFor(window)!.write(cafe);
    await expect.poll(() => question.open).toBe(true);
    await question.updateComplete;
    await userEvent.click(
      page.elementLocator(question.shadowRoot!.querySelector(`[data-choice=${decision}]`)!),
    );
    await expect.poll(() => question.open).toBe(false);
    if (decision === "keep") {
      expect(location.pathname).toBe("/venue-operations/department/bar/view/receipt");
      expect(receiptTabEditor(app)).toBe(editor);
      expect(editor.subject).toEqual({ id: "bar", name: "Bar" });
      expect(receiptField(editor, "email").value).toBe("draft@example.com");
    }
  }
  await expect.poll(() => location.pathname).toBe(cafe);
  await expect.poll(() => receiptTabEditor(app)?.subject?.id).toBe("cafe");
  expect(departmentForm(app)!.tab).toBe("receipt");
  const next = receiptTabEditor(app)!;
  await expect.poll(() => next.shadowRoot!.querySelector("[name=email]")).toBeTruthy();
  expect(receiptField(next, "email").value).toBe("");
});
async function showDepartmentTab(app: Parameters<typeof departmentForm>[0], key: string) {
  const form = departmentForm(app)!;
  const strip = form.shadowRoot!.querySelector("wt-tabs")!;
  await strip.updateComplete;
  await userEvent.click(
    page.elementLocator(strip.shadowRoot!.querySelector(`[role=tab][data-key=${key}]`)!),
  );
  await expect.poll(() => form.tab).toBe(key);
}

const barCounter = {
  id: "bar-counter",
  name: "Bar counter",
  departmentId: "bar",
  departmentName: "Bar",
  serviceMode: "prepay",
  active: true,
} as const;

it.each([1280, 390])(
  "lines up the department Save button with the fields on every tab at %ipx",
  async (width) => {
    const viewport = { width: innerWidth, height: innerHeight };
    await page.viewport(width, 900);
    try {
      expect(innerWidth).toBe(width);
      const { app, editor, department } = await mountReceiptTab({
        departments: [
          { id: "bar", name: "Bar" },
          { id: "cafe", name: "Cafe" },
        ],
        zones: [
          barCounter,
          {
            id: "bar-tables",
            name: "Bar tables",
            departmentId: "bar",
            departmentName: "Bar",
            serviceMode: "table_tab",
          },
        ],
      });
      const fieldSelectors = {
        details: "[name=name]",
        service: "[slot=service]",
        tables: "[name=noOrderWarnMinutes]",
        receipt: "[name=email]",
        transfers: "[name=receivingProfileId]",
      };
      const offsets: Record<string, number> = {};
      for (const [tab, selector] of Object.entries(fieldSelectors)) {
        await showDepartmentTab(app, tab);
        const root = tab === "receipt" ? receiptRoot(editor) : departmentForm(app)!.shadowRoot!;
        const field = () => deep(root, selector);
        const save = () =>
          department.shadowRoot!.querySelector(
            `[data-test=${tab === "receipt" ? "save-receipt" : "save-editor"}]`,
          );
        await expect.poll(() => field()?.getBoundingClientRect().width ?? 0).toBeGreaterThan(0);
        await expect.poll(() => save()?.getBoundingClientRect().width ?? 0).toBeGreaterThan(0);
        offsets[tab] = Math.round(
          save()!.getBoundingClientRect().right - field()!.getBoundingClientRect().right,
        );
      }
      expect(offsets).toEqual({ details: 0, service: 0, tables: 0, receipt: 0, transfers: 0 });
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  },
);

const emailRefusal = () =>
  new Response(
    JSON.stringify({
      error: { code: "receipt.invalid", params: { field: "email", reason: "invalid_email" } },
    }),
    { status: 422, headers: { "content-type": "application/json" } },
  );
it("a receipt refusal naming a field that lands while Details shows returns to Receipts, replacing the address, marks the tab and focuses the field", async () => {
  const held = deferred<Response>();
  const { app, editor, department } = await mountReceiptTab({
    zones: [
      barCounter,
      {
        id: "bar-tables",
        name: "Bar tables",
        departmentId: "bar",
        departmentName: "Bar",
        serviceMode: "table_tab",
        active: true,
      },
    ],
    respond: (path, init) =>
      path.endsWith("/bar/receipt") && init.method === "PUT" ? held.promise : undefined,
  });
  await editReceipt(editor, "email", "new@example.com");
  await userEvent.click(page.elementLocator(receiptSave(editor)));
  await expect.poll(() => editor.saving).toBe(true);
  await showDepartmentTab(app, "details");
  await expect.poll(() => location.pathname).toBe("/venue-operations/department/bar");
  const form = departmentForm(app)!;
  const strip = form.shadowRoot!.querySelector("wt-tabs")!;
  const push = vi.spyOn(history, "pushState");
  const replace = vi.spyOn(history, "replaceState");
  try {
    held.resolve(emailRefusal());
    await expect.poll(() => form.tab).toBe("receipt");
    await expect
      .poll(() => location.pathname)
      .toBe("/venue-operations/department/bar/view/receipt");
    expect(push).not.toHaveBeenCalled();
    expect(
      replace.mock.calls.some(([, , url]) => String(url).includes("/department/bar/view/receipt")),
    ).toBe(true);
    await strip.updateComplete;
    expect(strip.items.map(({ key, marked }) => [key, marked])).toEqual([
      ["details", undefined],
      ["tables", undefined],
      ["service", undefined],
      ["periods", undefined],
      ["floor-plans", undefined],
      ["receipt", "needs fixing"],
    ]);
    const email = receiptField(editor, "email");
    expect(email.error).toBe("Enter an email address such as name@example.com.");
    await expect.poll(() => receiptRoot(editor).activeElement).toBe(email);
    expect(email.shadowRoot!.activeElement).toBe(email.shadowRoot!.querySelector("input"));
    expect(department.isConnected).toBe(true);
    expect(editor.hasUnsavedChanges).toBe(true);
    await editReceipt(editor, "email", "fixed@example.com");
    await strip.updateComplete;
    await expect
      .poll(() => strip.items.find(({ key }) => key === "receipt")!.marked)
      .toBeUndefined();
  } finally {
    push.mockRestore();
    replace.mockRestore();
  }
});
it("a fieldless receipt refusal returns from Details without marking a field, replaces the address and focuses Save", async () => {
  const held = deferred<Response>();
  const { app, editor } = await mountReceiptTab({
    respond: (path, init) =>
      path.endsWith("/bar/receipt") && init.method === "PUT" ? held.promise : undefined,
  });
  await editReceipt(editor, "email", "new@example.com");
  await userEvent.click(page.elementLocator(receiptSave(editor)));
  await expect.poll(() => editor.saving).toBe(true);
  await showDepartmentTab(app, "details");
  await expect.poll(() => location.pathname).toBe("/venue-operations/department/bar");
  const form = departmentForm(app)!;
  const department = departmentDialog(app)!;
  const alertCounts: number[] = [];
  const observeAlerts = () => {
    const roots = [
      department.shadowRoot!,
      ...[...department.shadowRoot!.querySelectorAll("wt-form-actions")]
        .map((row) => row.shadowRoot)
        .filter((root): root is ShadowRoot => root !== null),
    ];
    for (const root of roots) observer.observe(root, { childList: true, subtree: true });
    alertCounts.push(
      roots.reduce((count, root) => count + root.querySelectorAll('[role="alert"]').length, 0),
    );
  };
  const observer = new MutationObserver(observeAlerts);
  observeAlerts();
  const push = vi.spyOn(history, "pushState");
  const replace = vi.spyOn(history, "replaceState");
  try {
    held.resolve(
      new Response(JSON.stringify({ error: { code: "server.internal" } }), {
        status: 500,
        headers: { "content-type": "application/json" },
      }),
    );
    await expect.poll(() => form.tab).toBe("receipt");
    await expect
      .poll(() => location.pathname)
      .toBe("/venue-operations/department/bar/view/receipt");
    expect(push).not.toHaveBeenCalled();
    expect(
      replace.mock.calls.some(([, , url]) => String(url).includes("/department/bar/view/receipt")),
    ).toBe(true);
    const strip = form.shadowRoot!.querySelector("wt-tabs")!;
    await strip.updateComplete;
    expect(strip.items.find(({ key }) => key === "receipt")!.marked).toBeUndefined();
    expect(editor.invalid).toBe(false);
    const actions = receiptSave(editor).closest("wt-form-actions")!;
    await actions.updateComplete;
    expect(actions.error).toBe("Request unsuccessful, please try again.");
    const alert = actions.shadowRoot!.querySelector('[role="alert"]')!;
    expect(alert.textContent!.trim()).toBe(actions.error);
    const save = receiptSave(editor);
    await expect
      .poll(() =>
        save.getRootNode() instanceof ShadowRoot
          ? (save.getRootNode() as ShadowRoot).activeElement
          : document.activeElement,
      )
      .toBe(save);
    expect(save.shadowRoot!.activeElement).toBe(save.shadowRoot!.querySelector("button"));
    expect(Math.max(...alertCounts)).toBe(1);
  } finally {
    observer.disconnect();
    push.mockRestore();
    replace.mockRestore();
  }
});
it("a receipt refusal from the scrolled footer focuses its field below the tabs without changing the address", async () => {
  const held = deferred<Response>();
  const { app, editor } = await mountReceiptTab({
    respond: (path, init) =>
      path.endsWith("/bar/receipt") && init.method === "PUT" ? held.promise : undefined,
  });
  const form = departmentForm(app)!;
  const changes = vi.fn();
  form.addEventListener("department-tab-change", changes);
  await editReceipt(editor, "email", "new@example.com");
  const body = app.shadowRoot!.querySelector<HTMLElement>("main.main")!;
  body.scrollTop = body.scrollHeight;
  await userEvent.click(page.elementLocator(receiptSave(editor)));
  await expect.poll(() => editor.saving).toBe(true);
  held.resolve(emailRefusal());
  await expect.poll(() => receiptField(editor, "email").error).not.toBe("");
  await expect.poll(() => receiptRoot(editor).activeElement).toBe(receiptField(editor, "email"));
  const strip = form.shadowRoot!.querySelector("wt-tabs")!;
  await strip.updateComplete;
  const input = receiptField(editor, "email").shadowRoot!.querySelector("input")!;
  expect(input.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    strip.shadowRoot!.querySelector(".tab-row")!.getBoundingClientRect().bottom,
  );
  expect(strip.items.find(({ key }) => key === "receipt")!.marked).toBe("needs fixing");
  expect(form.tab).toBe("receipt");
  expect(changes).not.toHaveBeenCalled();
  expect(location.pathname).toBe("/venue-operations/department/bar/view/receipt");
});
it("a last-language footer refusal at phone width leaves its focused textarea in view in the department page's scrolled body", async () => {
  const viewport = { width: innerWidth, height: innerHeight };
  await page.viewport(390, 844);
  try {
    const { app, editor, department } = await mountReceiptTab({
      respond: (path, init) =>
        path.endsWith("/bar/receipt") && init.method === "PUT"
          ? Promise.resolve(
              new Response(
                JSON.stringify({
                  error: {
                    code: "receipt.invalid",
                    params: { field: "footerMessage", language: "ca-ES", maxLength: 300 },
                  },
                }),
                { status: 422, headers: { "content-type": "application/json" } },
              ),
            )
          : undefined,
    });
    const body = app.shadowRoot!.querySelector<HTMLElement>("main.main")!;
    const refused = receiptField(editor, "footerMessage-ca-ES");
    const textarea = refused.shadowRoot!.querySelector("textarea")!;
    const inView = () => {
      const shown = body.getBoundingClientRect();
      const field = textarea.getBoundingClientRect();
      const strip = departmentForm(app)!
        .shadowRoot!.querySelector("wt-tabs")!
        .shadowRoot!.querySelector(".tab-row")!
        .getBoundingClientRect();
      return (
        field.top >= Math.max(shown.top, strip.bottom) &&
        field.bottom <=
          department.shadowRoot!.querySelector("wt-form-actions")!.getBoundingClientRect().top
      );
    };
    await editReceipt(editor, "footerMessage-ca-ES", "Draft");
    textarea.blur();
    body.scrollTop = 0;
    expect(inView()).toBe(false);
    receiptSave(editor).click();
    await expect.poll(() => refused.error).not.toBe("");
    await expect.poll(inView).toBe(true);
    expect(refused.shadowRoot!.activeElement).toBe(textarea);
  } finally {
    await page.viewport(viewport.width, viewport.height);
  }
});
it("Venue settings no longer hosts a global receipt tab or global receipt reads", async () => {
  const { app, fetchImpl } = await mount({ path: "/venue-settings/view/receipts" });
  await expect.poll(() => location.pathname).toBe("/venue-settings/view/business");
  const settings = deep(app.shadowRoot!, "dashboard-venue-settings-screen")!;
  expect(settings.shadowRoot!.querySelector("wt-tabs")!.items.map(({ key }) => key)).not.toContain(
    "receipts",
  );
  expect(deep(app.shadowRoot!, "dashboard-receipts-screen")).toBeNull();
  expect(fetchImpl.mock.calls.map(([path]) => path)).not.toEqual(
    expect.arrayContaining(["/management-api/receipt", "/management-api/receipt-settings"]),
  );
});
it("a supervisor following a missing Receipt link gets the read-only list without settings or receipt reads", async () => {
  const push = vi.spyOn(history, "pushState");
  const { app, fetchImpl } = await mount({ permissions: ["venue.view"] });
  await expect.poll(() => deep(app.shadowRoot!, "departments-list")).toBeTruthy();
  expect(departmentForm(app)).toBeNull();
  expect(push.mock.calls.some(([, , url]) => String(url).includes("/department/bar"))).toBe(false);
  expect(receiptTabEditor(app)).toBeNull();
  expect(fetchImpl.mock.calls.some(([path]) => path === "/management-api/venue-service")).toBe(
    false,
  );
  expect(fetchImpl.mock.calls.some(([path]) => path.endsWith("/bar/receipt"))).toBe(false);
  push.mockRestore();
});

function detailsDescription(app: Parameters<typeof departmentForm>[0]) {
  return (
    departmentForm(app)?.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      "[slot=details] [name=operationDescription]",
    ) ?? null
  );
}
async function editDetails(app: Parameters<typeof departmentForm>[0], name: string, value: string) {
  const field = departmentForm(app)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    `[slot=details] [name=${name}]`,
  )!;
  await field.updateComplete;
  await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), value);
  await departmentForm(app)!.updateComplete;
}
function detailsSave(app: Parameters<typeof departmentForm>[0]) {
  return departmentForm(app)!.saveButton!;
}
const settingsAnswer = () =>
  new Response(JSON.stringify(venueServiceModel()), {
    headers: { "content-type": "application/json" },
  });
const puts = (fetchImpl: { mock: { calls: [string, RequestInit][] } }) =>
  fetchImpl.mock.calls
    .filter(([, init]) => init.method === "PUT")
    .map(([path, init]) => [path, JSON.parse(init.body as string)]);
async function mountDetails(
  respond?: (path: string, init: RequestInit) => Promise<Response> | undefined,
) {
  const mounted = await mountReceiptTab({
    path: "/venue-operations/department/bar",
    respond: (path, init) =>
      respond?.(path, init) ??
      (init.method === "PUT" && path.endsWith("/bar/settings")
        ? Promise.resolve(settingsAnswer())
        : undefined),
  });
  await expect.poll(() => detailsDescription(mounted.app)?.value).toBe("Dining service");
  return mounted;
}
it("the Details tab's Save sends the description through the receipt request alone, with the saved receipt and not the Receipts tab's unsaved edits", async () => {
  const { app, fetchImpl, department, editor } = await mountDetails();
  const field = detailsDescription(app)!;
  expect(field.required).toBe(true);
  expect(field.label).toBe("Invoice operation description");
  await showDepartmentTab(app, "receipt");
  await editReceipt(editor, "phone", "+34 912 345 678");
  await showDepartmentTab(app, "details");
  await editDetails(app, "operationDescription", "Counter service");
  await userEvent.click(page.elementLocator(detailsSave(app)));
  await expect.poll(() => puts(fetchImpl).length).toBe(1);
  expect(puts(fetchImpl)).toEqual([
    [
      "/management-api/venue-service/departments/bar/receipt",
      {
        receipt: { ...receiptModel.receipt, operationDescription: "Counter service" },
        policy: receiptModel.policy,
      },
    ],
  ]);
  expect(editor.hasUnsavedChanges).toBe(true);
  expect(department.isConnected).toBe(true);
  expect(departmentForm(app)!.hasUnsavedChanges).toBe(false);
});
it("a Details Save with a name and a description sends the settings, then the receipt request", async () => {
  const { app, fetchImpl, department } = await mountDetails();
  await editDetails(app, "name", "Bar renamed");
  await editDetails(app, "operationDescription", "Counter service");

  await userEvent.click(page.elementLocator(detailsSave(app)));
  await expect.poll(() => department.isConnected).toBe(false);
  expect(puts(fetchImpl).map(([path]) => path)).toEqual([
    "/management-api/venue-service/departments/bar/settings",
    "/management-api/venue-service/departments/bar/receipt",
  ]);
  expect(puts(fetchImpl)[0]![1]).not.toHaveProperty("operationDescription");
  expect(puts(fetchImpl)[1]![1].receipt.operationDescription).toBe("Counter service");
});
it("a refused description shows its refusal under the Details field and stays unsaved while the renamed department stands", async () => {
  const { app, fetchImpl, department, editor } = await mountDetails((path, init) =>
    init.method === "PUT" && path.endsWith("/bar/receipt")
      ? Promise.resolve(
          new Response(
            JSON.stringify({
              error: {
                code: "management.request_invalid",
                params: { field: "operationDescription" },
              },
            }),
            { status: 422, headers: { "content-type": "application/json" } },
          ),
        )
      : undefined,
  );
  await editDetails(app, "name", "Bar renamed");
  await editDetails(app, "operationDescription", "Rejected service");
  await userEvent.click(page.elementLocator(detailsSave(app)));
  const field = detailsDescription(app)!;
  await expect.poll(() => field.error).toBe(t("venue_settings.invalid"));
  await expect
    .poll(() => field.shadowRoot!.activeElement)
    .toBe(field.shadowRoot!.querySelector("input"));
  expect(puts(fetchImpl).map(([path]) => path)).toEqual([
    "/management-api/venue-service/departments/bar/settings",
    "/management-api/venue-service/departments/bar/receipt",
  ]);
  expect(field.value).toBe("Rejected service");
  expect(department.isConnected).toBe(true);
  expect(departmentForm(app)!.tab).toBe("details");
  expect(departmentForm(app)!.hasUnsavedChanges).toBe(true);
  expect(editor.savedOperationDescription).toBe("Dining service");
  await editDetails(app, "operationDescription", "Dining service");
  expect(field.error).toBe("");
  expect(departmentForm(app)!.hasUnsavedChanges).toBe(false);
});
it.each([
  ["", null],
  [" ", null],
  ["a".repeat(501), "venue_settings.invalid"],
  ["Sale\u0001service", "venue_settings.invalid"],
] as const)(
  "an invalid description (case %#) marks the Details field and sends nothing",
  async (value, key) => {
    const { app, fetchImpl } = await mountDetails();
    await editDetails(app, "operationDescription", value);
    await userEvent.click(page.elementLocator(detailsSave(app)));
    const field = detailsDescription(app)!;
    await expect.poll(() => field.error).toBe(key ? t(key) : EMPTY_REQUIRED);
    await expect
      .poll(() => field.shadowRoot!.activeElement)
      .toBe(field.shadowRoot!.querySelector("input"));
    if (!key) {
      expect(field.shadowRoot!.querySelector('input[aria-invalid="true"]')).not.toBeNull();
      expect(field.shadowRoot!.querySelector("[data-error]")).toBeNull();
    }
    expect(puts(fetchImpl)).toEqual([]);
    await editDetails(app, "operationDescription", "a".repeat(500));
    expect(field.error).toBe("");
    await userEvent.click(page.elementLocator(detailsSave(app)));
    await expect.poll(() => puts(fetchImpl).length).toBe(1);
    expect(puts(fetchImpl)[0]![1].receipt.operationDescription).toBe("a".repeat(500));
  },
);
