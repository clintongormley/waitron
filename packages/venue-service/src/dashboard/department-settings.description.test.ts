import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import {
  cleanupDepartmentEditors,
  mountDepartmentEditor as mount,
  editDepartmentField,
  departmentSave,
  departmentActions,
  departmentCancel,
  selectDepartmentTab,
  supplyReceiptEditor,
} from "../testing/department-edit-fixture.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupDepartmentEditors();
  setLocale("en");
});

function descriptionField(form: HTMLElementTagNameMap["department-settings"]) {
  return form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    "[slot=details] [name=operationDescription]",
  );
}
async function mountWithDescription(saved = "Dining service", request?: DashboardRequest) {
  const mounted = await mount(request);
  const editor = await supplyReceiptEditor(mounted.el, mounted.form, saved);
  await expect.poll(() => descriptionField(mounted.form)?.value).toBe(saved);
  return { ...mounted, editor };
}

it("draws no description on Details without a receipt editor, or when the editor offers none", async () => {
  const { el, form } = await mount();
  expect(descriptionField(form)).toBeNull();
  const editor = await supplyReceiptEditor(el, form);
  await form.updateComplete;
  expect(descriptionField(form)).toBeNull();
  editor.offerDescription("Dining service");
  await expect.poll(() => descriptionField(form)?.value).toBe("Dining service");
  expect(form.hasUnsavedChanges).toBe(false);
  editor.offerDescription(undefined);
  await expect.poll(() => descriptionField(form)).toBeNull();
});
it.each([
  ["en", "Invoice operation description", "Sent to the tax agency; not printed"],
  [
    "es",
    VENUE_SERVICE_STRINGS.es["venue.operation_description"],
    VENUE_SERVICE_STRINGS.es["venue.operation_description_hint"],
  ],
] as const)(
  "Details draws the required description with its %s label and hint",
  async (locale, label, hint) => {
    setLocale(locale);
    const { form, editor } = await mountWithDescription();
    const field = descriptionField(form)!;
    expect(field.required).toBe(true);
    expect(field.label).toBe(label);
    expect(field.hint).toBe(hint);
    expect(editor.shadowRoot!.querySelector("[name=operationDescription]")).toBeNull();
    expect(
      [...form.shadowRoot!.querySelectorAll("[slot=details] :is(wt-input, wt-price-input)")].map(
        (input) => input.getAttribute("name"),
      ),
    ).toEqual(["name", "tradingName", "estimatedMargin", "operationDescription"]);
  },
);
it("a Details Save with only the description changed sends the description alone and closes", async () => {
  const { el, form, editor, writes } = await mountWithDescription();
  const saved = vi.fn();
  el.addEventListener("saved", saved);
  await editDepartmentField(form, "operationDescription", "Counter service");
  expect(form.hasUnsavedChanges).toBe(true);
  await userEvent.click(page.elementLocator(departmentSave(form)));
  await expect.poll(() => form.isConnected).toBe(false);
  expect(editor.descriptionSaves).toEqual(["Counter service"]);
  expect(writes).toEqual([]);
  expect(saved).toHaveBeenCalledTimes(1);
  expect(form.hasUnsavedChanges).toBe(false);
});
it("Enter in the description saves it exactly once", async () => {
  const { form, editor, writes } = await mountWithDescription();
  await editDepartmentField(form, "operationDescription", "Counter service");
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => editor.descriptionSaves).toEqual(["Counter service"]);
  expect(writes).toEqual([]);
});
it("a Details Save with settings and description changed sends the settings first, then the description", async () => {
  const { form, editor, writes } = await mountWithDescription();
  const seen: number[] = [];
  const original = editor.saveOperationDescription.bind(editor);
  vi.spyOn(editor, "saveOperationDescription").mockImplementation(async (value) => {
    seen.push(writes.length);
    return original(value);
  });
  await editDepartmentField(form, "name", "Restaurant renamed");
  await editDepartmentField(form, "operationDescription", "Counter service");
  await userEvent.click(page.elementLocator(departmentSave(form)));
  await expect.poll(() => form.isConnected).toBe(false);
  expect(writes).toHaveLength(1);
  expect(writes[0]![0]).toMatch(/\/settings$/);
  expect(writes[0]![2]).not.toHaveProperty("operationDescription");
  expect(seen).toEqual([1]);
  expect(editor.descriptionSaves).toEqual(["Counter service"]);
});
it("a settings change alone sends no description", async () => {
  const { form, editor, writes } = await mountWithDescription();
  await editDepartmentField(form, "name", "Restaurant renamed");
  await userEvent.click(page.elementLocator(departmentSave(form)));
  await expect.poll(() => form.isConnected).toBe(false);
  expect(writes).toHaveLength(1);
  expect(writes[0]![2]).not.toHaveProperty("operationDescription");
  expect(editor.descriptionSaves).toEqual([]);
});
it("a refused description shows its refusal under the field and stays unsaved while the settings change stands", async () => {
  const { el, form, editor, writes } = await mountWithDescription();
  editor.descriptionRefusal = "That description was refused";
  const saved = vi.fn();
  const written = vi.fn();
  el.addEventListener("saved", saved);
  el.addEventListener("written", written);
  await editDepartmentField(form, "name", "Restaurant renamed");
  await editDepartmentField(form, "operationDescription", "Rejected service");
  await userEvent.click(page.elementLocator(departmentSave(form)));
  await expect.poll(() => written.mock.calls.length).toBe(1);
  const field = descriptionField(form)!;
  await expect.poll(() => field.error).toBe("That description was refused");
  await expect
    .poll(() => field.shadowRoot!.activeElement)
    .toBe(field.shadowRoot!.querySelector("input"));
  expect(field.value).toBe("Rejected service");
  expect(form.tab).toBe("details");
  expect(form.isConnected).toBe(true);
  expect(saved).not.toHaveBeenCalled();
  expect(writes).toHaveLength(1);
  expect(editor.descriptionSaves).toEqual(["Rejected service"]);
  expect(form.hasUnsavedChanges).toBe(true);
  const actions = departmentActions(form);
  expect(actions.error).toBe("1 field is not valid.");
  // The settings part is committed: putting the description back leaves nothing unsaved.
  await editDepartmentField(form, "operationDescription", "Dining service");
  expect(field.error).toBe("");
  expect(form.hasUnsavedChanges).toBe(false);
  expect(
    form.shadowRoot!.querySelector<HTMLInputElement & { value: string }>("[name=name]")!.value,
  ).toBe("Restaurant renamed");
});
it("a refused description keeps its refusal while another field changes", async () => {
  const { form, editor } = await mountWithDescription();
  editor.descriptionRefusal = "That description was refused";
  await editDepartmentField(form, "operationDescription", "Rejected service");
  await userEvent.click(page.elementLocator(departmentSave(form)));
  const field = descriptionField(form)!;
  await expect.poll(() => field.error).toBe("That description was refused");
  await editDepartmentField(form, "tradingName", "Other");
  expect(field.error).toBe("That description was refused");
});
it("a refused settings save sends no description", async () => {
  const { form, editor, writes } = await mountWithDescription("Dining service", (async (
    path: string,
    method = "GET",
  ) => {
    if (method === "GET")
      return path.endsWith("/profiles")
        ? []
        : { receivingProfileId: null, destinationDepartmentIds: [], profiles: [] };
    throw { code: "department.name_taken" };
  }) as DashboardRequest);
  await editDepartmentField(form, "name", "Bar");
  await editDepartmentField(form, "operationDescription", "Counter service");
  await userEvent.click(page.elementLocator(departmentSave(form)));
  await expect
    .poll(
      () => form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!.error,
    )
    .not.toBe("");
  expect(editor.descriptionSaves).toEqual([]);
  expect(writes).toEqual([]);
  expect(form.hasUnsavedChanges).toBe(true);
});
it("a blank description is marked silently and blocks the save", async () => {
  const { form, editor, writes } = await mountWithDescription();
  await editDepartmentField(form, "operationDescription", " ");
  await userEvent.click(page.elementLocator(departmentSave(form)));
  const field = descriptionField(form)!;
  await expect.poll(() => field.error).toBe(EMPTY_REQUIRED);
  expect(departmentActions(form).error).toBe("1 field is not valid.");
  expect(departmentSave(form).disabled).toBe(true);
  await expect
    .poll(() => field.shadowRoot!.activeElement)
    .toBe(field.shadowRoot!.querySelector("input"));
  expect(editor.descriptionSaves).toEqual([]);
  expect(writes).toEqual([]);
  await editDepartmentField(form, "operationDescription", "x".repeat(501));
  expect(field.error).toBe("Description invalid");
  await editDepartmentField(form, "operationDescription", "Counter service");
  expect(field.error).toBe("");
  expect(departmentSave(form).disabled).toBe(false);
});
it("an invalid description on another tab returns to Details", async () => {
  const { form } = await mountWithDescription();
  await editDepartmentField(form, "operationDescription", "");
  await selectDepartmentTab(form, "service");
  await userEvent.click(page.elementLocator(departmentSave(form)));
  await expect.poll(() => form.tab).toBe("details");
  await expect.poll(() => descriptionField(form)!.error).toBe(EMPTY_REQUIRED);
});
it("a new saved description is adopted while untouched, and an edited draft stays", async () => {
  const { form, editor } = await mountWithDescription();
  editor.offerDescription("New elsewhere");
  await expect.poll(() => descriptionField(form)!.value).toBe("New elsewhere");
  expect(form.hasUnsavedChanges).toBe(false);
  await editDepartmentField(form, "operationDescription", "Mine");
  editor.offerDescription("Again elsewhere");
  await form.updateComplete;
  expect(descriptionField(form)!.value).toBe("Mine");
  expect(form.hasUnsavedChanges).toBe(true);
  await editDepartmentField(form, "operationDescription", "Again elsewhere");
  expect(form.hasUnsavedChanges).toBe(false);
});
it("Cancel restores the saved description", async () => {
  const { form, editor } = await mountWithDescription();
  const cancelled = vi.fn();
  form.addEventListener("cancelled", cancelled);
  await editDepartmentField(form, "operationDescription", "Draft");
  departmentCancel(form).click();
  await expect.poll(() => cancelled.mock.calls.length).toBe(1);
  expect(form.hasUnsavedChanges).toBe(false);
  await form.updateComplete;
  expect(descriptionField(form)!.value).toBe("Dining service");
  expect(editor.descriptionSaves).toEqual([]);
});
it("contains the description field's change event", async () => {
  const { form } = await mountWithDescription();
  const leaked = vi.fn();
  form.addEventListener("wt-change", leaked);
  await editDepartmentField(form, "operationDescription", "Updated");
  expect(descriptionField(form)!.value).toBe("Updated");
  expect(leaked).not.toHaveBeenCalled();
});
it("a requested description focus waits for the field and gives way to a click on Details", async () => {
  const { el, form } = await mount();
  const editor = await supplyReceiptEditor(el, form);
  const name = form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
  const nameInput = name.shadowRoot!.querySelector("input")!;
  form.focusDescription();
  await form.updateComplete;
  await userEvent.click(page.elementLocator(nameInput));
  expect(name.shadowRoot!.activeElement).toBe(nameInput);
  editor.offerDescription("Dining service");
  await expect.poll(() => descriptionField(form)?.value).toBe("Dining service");
  await descriptionField(form)!.updateComplete;
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(descriptionField(form)!.shadowRoot!.activeElement).toBeNull();
  expect(name.shadowRoot!.activeElement).toBe(nameInput);
});
it("a requested description focus lands on the field once the editor offers it", async () => {
  const { el, form } = await mount();
  const editor = await supplyReceiptEditor(el, form);
  el.refreshing = true;
  await el.updateComplete;
  form.focusDescription();
  await form.updateComplete;
  editor.offerDescription("Dining service");
  await expect.poll(() => descriptionField(form)?.value).toBe("Dining service");
  const field = descriptionField(form)!;
  await field.updateComplete;
  expect(field.shadowRoot!.activeElement).toBeNull();
  el.refreshing = false;
  await expect
    .poll(() => field.shadowRoot!.activeElement)
    .toBe(field.shadowRoot!.querySelector("input"));
});
