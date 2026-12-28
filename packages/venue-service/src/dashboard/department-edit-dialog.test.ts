import { EMPTY_REQUIRED } from "@waitron/ui";
import {
  departmentSave,
  departmentCancel,
  departmentActions,
  cleanupDepartmentEditors,
  mountDepartmentEditor as mount,
  editDepartmentField,
  selectDepartmentTab,
  supplyReceiptEditor,
  editReceipt,
  receiptInput,
} from "../testing/department-edit-fixture.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { invalidFieldsMessage, setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { expectNoA11yViolations } from "@waitron/ui/src/a11y-helpers.js";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupDepartmentEditors();
  setLocale("en");
});

it("puts the selected tab's sole action row in the page footer", async () => {
  const { el, form } = await mount();
  await supplyReceiptEditor(el, form);
  for (const tab of ["details", "service", "tables", "receipt", "transfers"] as const) {
    await selectDepartmentTab(form, tab);
    const rows = el.shadowRoot!.querySelectorAll("wt-form-actions");
    expect(rows).toHaveLength(1);
    const actions = rows[0]!;
    expect(actions.querySelectorAll("wt-button")).toHaveLength(2);
    for (const button of actions.querySelectorAll("wt-button")) {
      await button.updateComplete;
      expect(
        button.shadowRoot!.querySelector("button")!.getBoundingClientRect().height,
      ).toBeGreaterThan(0);
    }
    expect(form.shadowRoot!.querySelector("wt-form-actions")).toBeNull();
  }
});
it.each([
  ["light", "en"],
  ["dark", "es"],
] as const)("shows a timing refusal beside its field (%s, %s)", async (theme, locale) => {
  setLocale(locale);
  const { app, form } = await mount(
    (async (path, method) => {
      if (method === "GET")
        return path.endsWith("/profiles")
          ? []
          : { receivingProfileId: null, destinationDepartmentIds: [], profiles: [] };
      throw { code: "management.request_invalid", params: { field: "noOrderWarnMinutes" } };
    }) as DashboardRequest,
    theme,
  );
  await selectDepartmentTab(form, "tables");
  const timing = form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
    "[name=noOrderWarnMinutes]",
  )!;
  timing.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "off" }, bubbles: true, composed: true }),
  );
  await form.updateComplete;
  departmentSave(form).click();
  const words = VENUE_SERVICE_STRINGS[locale];
  await expect.poll(() => timing.error).toBe(words["venue.field_refused"]);
  const message = await formMessageOf(departmentActions(form));
  expect(message?.textContent?.trim()).toBe(invalidFieldsMessage(1));
  expect(form.isConnected).toBe(true);
  expect(departmentSave(form).disabled).toBe(false);
  await expectNoA11yViolations(app);
});

it("gives Zones and the settings sections the same small muted heading", async () => {
  const { form } = await mount();
  const root = form.shadowRoot!;
  const zones = root.querySelector("departments-list")!;
  await zones.updateComplete;
  const headings = [zones.shadowRoot!.querySelector("h2")!, ...root.querySelectorAll(".panel h2")];
  const sample = document.createElement("span");
  sample.style.cssText = "font-size:var(--wt-font-size-sm);color:var(--wt-color-text-muted)";
  root.append(sample);
  for (const heading of headings) {
    const style = getComputedStyle(heading);
    expect(style.textTransform, heading.textContent!).toBe("uppercase");
    expect(style.color).toBe(getComputedStyle(sample).color);
    expect(style.fontSize).toBe(getComputedStyle(sample).fontSize);
  }
});

it("opens a protected department page with the narrowed fields in order", async () => {
  const { el, writes } = await mount();
  expect(el.shadowRoot!.querySelector("wt-modal")).toBeNull();
  expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe("Restaurant");
  const form = el.shadowRoot!.querySelector("department-settings")!;
  await form.updateComplete;
  const fields = form.shadowRoot!.querySelectorAll("wt-input, wt-price-input");
  expect([...fields].map((field) => field.getAttribute("name"))).toEqual([
    "name",
    "tradingName",
    "estimatedMargin",
  ]);
  expect(departmentSave(form).getAttribute("variant")).toBe("secondary");
  expect(writes).toEqual([]);
});

it("successful Save closes before its host is asked to refresh", async () => {
  const { el, form, writes } = await mount();
  const saved = vi.fn(() => form.isConnected);
  el.addEventListener("saved", saved);
  await editDepartmentField(form, "name", "Restaurant revised");
  departmentSave(form).click();
  await expect.poll(() => form.isConnected).toBe(false);
  expect(writes).toEqual([
    [
      "/management-api/venue-service/departments/d1/settings",
      "PUT",
      {
        name: "Restaurant revised",
        tradingName: "Casa",
        orderStart: "table",
        paidWhen: "prepay",
        collectionNumber: "none",
      },
    ],
  ]);
  await expect.poll(() => saved.mock.calls.length).toBe(1);
  expect(saved.mock.results[0]!.value).toBe(false);
});
it("a blank name keeps its page open, marks the field and disables Save until corrected", async () => {
  const { el, form, writes } = await mount();
  await editDepartmentField(form, "name", " ");
  departmentSave(form).click();
  await form.updateComplete;
  const field = form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
  expect(field.error).toBe(EMPTY_REQUIRED);
  expect(departmentActions(form).error).toBe("1 field is not valid.");
  expect(departmentSave(form).disabled).toBe(true);
  expect(form.isConnected).toBe(true);
  expect(writes).toEqual([]);
  await editDepartmentField(form, "name", "Fixed");
  expect(departmentSave(form).disabled).toBe(false);
  expect(el.departmentId).toBe("d1");
});
it("a departed Save cannot close or mark the replacement department", async () => {
  let finish!: () => void;
  const { el, form } = await mount((async (path, method = "GET") => {
    if (method === "GET")
      return path.endsWith("/profiles")
        ? []
        : { receivingProfileId: null, destinationDepartmentIds: [], profiles: [] };
    await new Promise<void>((resolve) => {
      finish = resolve;
    });
  }) as DashboardRequest);
  const saved = vi.fn();
  el.addEventListener("saved", saved);
  await editDepartmentField(form, "name", "Submitted");
  departmentSave(form).click();
  await expect.poll(() => !!finish).toBe(true);
  el.departmentId = "d2";
  await el.updateComplete;
  const next = el.shadowRoot!.querySelector("department-settings")!;
  await next.updateComplete;
  await editDepartmentField(next, "name", "Deli draft");
  finish();
  await form.updateComplete;
  await next.updateComplete;
  expect(next.isConnected).toBe(true);
  expect(
    next.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!.value,
  ).toBe("Deli draft");
  expect(saved).not.toHaveBeenCalled();
});

it("a live deletion closes the editor and releases its draft", async () => {
  const { el, form, app } = await mount();
  const gone = vi.fn();
  el.addEventListener("gone", gone);
  await editDepartmentField(form, "name", "Draft");
  const view = structuredClone(el.model);
  view.departments[0]!.active = false;
  el.model = view;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("department-settings")).toBeNull();
  expect(app.leave.coordinator.isDirty()).toBe(false);
  expect(form.isConnected).toBe(false);
  expect(gone).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ detail: { departmentId: "d1" } }),
  );
});

it("an empty or unknown subject neither opens a page nor asks its host to reload", async () => {
  const el = document.createElement("department-page");
  const gone = vi.fn();
  el.addEventListener("gone", gone);
  document.body.append(el);
  try {
    await el.updateComplete;
    expect(gone).not.toHaveBeenCalled();
    el.departmentId = "unknown";
    await el.updateComplete;
    expect(gone).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("department-settings")).toBeNull();
  } finally {
    el.remove();
  }
});

it("an old cancel event cannot dismiss the replacement department", async () => {
  const { el, form } = await mount();
  const closed = vi.fn();
  el.addEventListener("closed", closed);
  el.departmentId = "d2";
  await el.updateComplete;
  const next = el.shadowRoot!.querySelector("department-settings")!;
  await next.updateComplete;
  await editDepartmentField(next, "name", "Deli draft");
  expect(next.isConnected).toBe(true);
  form.dispatchEvent(
    new CustomEvent("cancelled", { detail: { departmentId: "d1" }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
  expect(next.isConnected).toBe(true);
  expect(
    next.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!.value,
  ).toBe("Deli draft");
  expect(closed).not.toHaveBeenCalled();
});

it.each(["en", "es"])(
  "a late department name clash does not mark newer native input in %s",
  async (locale) => {
    setLocale(locale);
    let reject!: (error: unknown) => void;
    const writes: unknown[][] = [];
    const { form } = await mount((async (path, method = "GET", body) => {
      if (method === "GET")
        return path.endsWith("/profiles")
          ? []
          : { receivingProfileId: null, destinationDepartmentIds: [], profiles: [] };
      writes.push([path, method, body]);
      await new Promise<void>((_resolve, refuse) => {
        reject = refuse;
      });
    }) as import("@waitron/dashboard-kit").DashboardRequest);
    const change = async (value: string) => {
      await editDepartmentField(form, "name", value);
    };
    await change("Reserved");
    departmentSave(form).click();
    await expect.poll(() => writes.length).toBe(1);
    await change("Available now");
    reject({ code: "department.name_taken", params: { name: "Reserved" } });
    await expect.poll(() => departmentSave(form).disabled).toBe(false);
    const name = form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
    await name.updateComplete;
    expect(name.error).toBe("");
    expect(name.shadowRoot!.querySelector("input")!.value).toBe("Available now");
    expect(departmentActions(form).error).toBe("");
    expect(form.shadowRoot!.querySelector("[data-test=enable-name-clash]")).toBeNull();
    expect(form.isConnected).toBe(true);
    expect(departmentSave(form).variant).toBe("primary");
    expect(writes).toHaveLength(1);
    expect((writes[0]![2] as { name: string }).name).toBe("Reserved");
  },
);
it("passes its tab to the form, and a later tab moves the form there", async () => {
  const { el, form } = await mount();
  expect(el.tab).toBe("details");
  el.tab = "service";
  await el.updateComplete;
  await form.updateComplete;
  expect(form.tab).toBe("service");
  el.tab = "details";
  await el.updateComplete;
  await form.updateComplete;
  expect(form.tab).toBe("details");
});

it("offers Receipts between Tables and Transfers when an editor is supplied, within the page", async () => {
  const { el, form } = await mount();
  const editor = await supplyReceiptEditor(el, form);
  await form.updateComplete;
  expect(form.getBoundingClientRect().right).toBeLessThanOrEqual(innerWidth);
  const strip = form.shadowRoot!.querySelector("wt-tabs")!;
  await strip.updateComplete;
  const tabs = [...strip.shadowRoot!.querySelectorAll("[role=tab]")];
  const expected = [
    ["details", "Details"],
    ["service", "Service"],
    ["tables", "Tables"],
    ["periods", "Periods"],
    ["floor-plans", "Floor plans"],
    ["receipt", "Receipts"],
    ["transfers", "Transfers"],
  ];
  expect(tabs.map((tab) => tab.getAttribute("data-key"))).toEqual(expected.map(([key]) => key));
  for (const [index, [, name]] of expected.entries()) {
    await expect.element(page.elementLocator(tabs[index]!)).toHaveAccessibleName(name!);
  }
  expect(form.shadowRoot!.querySelector("[slot=receipt]")!.contains(editor)).toBe(true);
  expect(departmentSave(form)).not.toBeNull();
  await selectDepartmentTab(form, "receipt");
  expect(form.tab).toBe("receipt");
  expect(form.saveButton).toBeNull();
  expect(form.getBoundingClientRect().right).toBeLessThanOrEqual(innerWidth);
});
it("no editor, no Receipts tab, within the page", async () => {
  const { form } = await mount();
  const strip = form.shadowRoot!.querySelector("wt-tabs")!;
  await strip.updateComplete;
  expect(
    [...strip.shadowRoot!.querySelectorAll("[role=tab]")].map((tab) =>
      tab.getAttribute("data-key"),
    ),
  ).toEqual(["details", "service", "tables", "periods", "floor-plans", "transfers"]);
  expect(form.shadowRoot!.querySelector("[slot=receipt]")).toBeNull();
  expect(form.getBoundingClientRect().right).toBeLessThanOrEqual(innerWidth);
});
it("a receipt Save closes the page when the department form is clean", async () => {
  const { el, form, writes } = await mount();
  const editor = await supplyReceiptEditor(el, form);
  const saved = vi.fn();
  const written = vi.fn();
  el.addEventListener("saved", saved);
  el.addEventListener("written", written);
  await selectDepartmentTab(form, "receipt");
  await editReceipt(editor, "Thanks");
  editor.saveButton!.click();
  await expect.poll(() => form.isConnected).toBe(false);
  await expect.poll(() => saved.mock.calls.length).toBe(1);
  expect(saved.mock.calls[0]![0].detail).toEqual({ departmentId: "d1" });
  expect(written).not.toHaveBeenCalled();
  expect(writes).toEqual([]);
});
it("a receipt Save keeps the page open on Receipts when Details is dirty, and the Details edit survives", async () => {
  const { el, form, writes } = await mount();
  const editor = await supplyReceiptEditor(el, form);
  const saved = vi.fn();
  const written = vi.fn();
  el.addEventListener("saved", saved);
  el.addEventListener("written", written);
  await editDepartmentField(form, "name", "Restaurant draft");
  await selectDepartmentTab(form, "receipt");
  await editReceipt(editor, "Thanks");
  editor.saveButton!.click();
  await expect.poll(() => written.mock.calls.length).toBe(1);
  expect(written.mock.calls[0]![0].detail).toEqual({ departmentId: "d1" });
  await form.updateComplete;
  expect(saved).not.toHaveBeenCalled();
  expect(form.isConnected).toBe(true);
  expect(form.tab).toBe("receipt");
  expect(editor.hasUnsavedChanges).toBe(false);
  expect(form.hasUnsavedChanges).toBe(true);
  expect(
    form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!.value,
  ).toBe("Restaurant draft");
  expect(writes).toEqual([]);
});
it("Enter in a receipt field, receipt unchanged and Details dirty, writes nothing", async () => {
  const { el, form, writes } = await mount();
  const editor = await supplyReceiptEditor(el, form);
  await editDepartmentField(form, "name", "Restaurant draft");
  await selectDepartmentTab(form, "receipt");
  await userEvent.click(page.elementLocator(editor.shadowRoot!.querySelector("wt-input")!));
  expect(editor.shadowRoot!.activeElement?.shadowRoot?.activeElement).toBe(receiptInput(editor));
  await userEvent.keyboard("{Enter}");
  await form.updateComplete;
  expect(writes).toEqual([]);
  expect(form.isConnected).toBe(true);
  expect(form.hasUnsavedChanges).toBe(true);
});
it("Enter reaching a receipt field after the page has moved to Details, before the browser moves focus off it, writes nothing", async () => {
  const { el, form, writes } = await mount();
  const editor = await supplyReceiptEditor(el, form);
  await editDepartmentField(form, "name", "Restaurant draft");
  await selectDepartmentTab(form, "receipt");
  await userEvent.click(page.elementLocator(editor.shadowRoot!.querySelector("wt-input")!));
  form.tab = "details";
  await form.updateComplete;
  await form.shadowRoot!.querySelector("wt-tabs")!.updateComplete;
  expect(departmentSave(form)).not.toBeNull();
  expect(editor.shadowRoot!.activeElement?.shadowRoot?.activeElement).toBe(receiptInput(editor));
  receiptInput(editor).dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
  );
  await form.updateComplete;
  expect(writes).toEqual([]);
  expect(form.hasUnsavedChanges).toBe(true);
});
it("a department Save keeps the page open while the receipt draft is dirty", async () => {
  const { el, form, writes } = await mount();
  const editor = await supplyReceiptEditor(el, form);
  const saved = vi.fn();
  const written = vi.fn();
  el.addEventListener("saved", saved);
  el.addEventListener("written", written);
  await selectDepartmentTab(form, "receipt");
  await editReceipt(editor, "Thanks");
  await selectDepartmentTab(form, "details");
  await editDepartmentField(form, "name", "Restaurant revised");
  departmentSave(form).click();
  await expect.poll(() => written.mock.calls.length).toBe(1);
  expect(writes).toHaveLength(1);
  expect(saved).not.toHaveBeenCalled();
  expect(form.isConnected).toBe(true);
  expect(editor.hasUnsavedChanges).toBe(true);
});
it("the receipt editor's Cancel asks the page to close", async () => {
  const { el, form, writes } = await mount();
  const editor = await supplyReceiptEditor(el, form);
  const closed = vi.fn();
  el.addEventListener("closed", closed);
  await selectDepartmentTab(form, "receipt");
  departmentCancel(editor).click();
  await expect.poll(() => form.isConnected).toBe(false);
  await expect.poll(() => closed.mock.calls.length).toBe(1);
  expect(closed.mock.calls[0]![0].detail).toEqual({ departmentId: "d1" });
  expect(writes).toEqual([]);
});
it("the receipt editor losing its department dismisses the page as gone", async () => {
  const { el, form } = await mount();
  const editor = await supplyReceiptEditor(el, form);
  const gone = vi.fn();
  el.addEventListener("gone", gone);
  editor.notify("department-receipt-closed");
  await el.updateComplete;
  expect(gone).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ detail: { departmentId: "d1" } }),
  );
  await expect.poll(() => form.isConnected).toBe(false);
});
it("receipt events naming another department leave the page alone", async () => {
  const { el, form } = await mount();
  const editor = await supplyReceiptEditor(el, form);
  const heard = vi.fn();
  for (const type of ["saved", "written", "closed", "gone"]) el.addEventListener(type, heard);
  editor.departmentId = "d2";
  for (const type of [
    "department-receipt-saved",
    "department-receipt-cancel",
    "department-receipt-closed",
  ])
    editor.notify(type);
  await el.updateComplete;
  await form.updateComplete;
  await form.updateComplete;
  expect(heard).not.toHaveBeenCalled();
  expect(form.isConnected).toBe(true);
});
function tabChanges(el: HTMLElement) {
  const changes: unknown[] = [];
  el.addEventListener("department-tab-change", (event) =>
    changes.push((event as CustomEvent).detail),
  );
  return changes;
}
function tabMarks(form: HTMLElementTagNameMap["department-settings"]) {
  return form.shadowRoot!.querySelector("wt-tabs")!.items.map(({ key, marked }) => [key, marked]);
}
it("a receipt refusal naming a field while Details shows selects Receipts, replacing the address, marks it and focuses the field", async () => {
  const { el, form } = await mount();
  const editor = await supplyReceiptEditor(el, form);
  await selectDepartmentTab(form, "receipt");
  await selectDepartmentTab(form, "details");
  const changes = tabChanges(el);
  await editor.refuse();
  await expect.poll(() => form.tab).toBe("receipt");
  expect(changes).toEqual([{ tab: "receipt", replace: true }]);
  await form.shadowRoot!.querySelector("wt-tabs")!.updateComplete;
  expect(tabMarks(form)).toEqual([
    ["details", undefined],
    ["service", undefined],
    ["tables", undefined],
    ["periods", undefined],
    ["floor-plans", undefined],
    ["receipt", "needs fixing"],
    ["transfers", undefined],
  ]);
  const field = editor.shadowRoot!.querySelector("wt-input")!;
  await expect.poll(() => editor.shadowRoot!.activeElement).toBe(field);
  expect(field.shadowRoot!.activeElement).toBe(receiptInput(editor));
  await editReceipt(editor, "Fixed");
  await expect.poll(() => tabMarks(form)[5]).toEqual(["receipt", undefined]);
  expect(changes).toHaveLength(1);
});
it("a receipt refusal while Receipts shows marks the tab and changes no tab", async () => {
  const { el, form } = await mount();
  const editor = await supplyReceiptEditor(el, form);
  await selectDepartmentTab(form, "receipt");
  const changes = tabChanges(el);
  await editor.refuse();
  await form.updateComplete;
  await form.shadowRoot!.querySelector("wt-tabs")!.updateComplete;
  expect(tabMarks(form)[5]).toEqual(["receipt", "needs fixing"]);
  expect(form.tab).toBe("receipt");
  expect(changes).toEqual([]);
});
it("a receipt refusal event from another department's editor does not move the tab or take focus", async () => {
  const { el, form } = await mount();
  const editor = await supplyReceiptEditor(el, form);
  const changes = tabChanges(el);
  const heard = vi.fn();
  el.addEventListener("department-receipt-invalid", heard);
  editor.departmentId = "d2";
  await editor.refuse();
  await form.updateComplete;
  expect(form.tab).toBe("details");
  expect(changes).toEqual([]);
  expect(heard).not.toHaveBeenCalled();
  expect(editor.shadowRoot!.activeElement).toBeNull();
});
