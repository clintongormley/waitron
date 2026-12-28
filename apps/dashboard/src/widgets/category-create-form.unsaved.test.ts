import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, expect, it, vi } from "vitest";
import { LitElement, html } from "lit";
import { userEvent } from "vitest/browser";
import { LeaveController } from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import "./category-create-form.js";

class CategoryLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  seed = "Hot dishes";
  readonly submit = vi.fn();
  readonly cancel = vi.fn();
  override render() {
    return html`<dashboard-category-create-form
        .open=${true}
        .seed=${this.seed}
        @wt-submit=${this.submit}
        @wt-cancel=${this.cancel}
      ></dashboard-category-create-form>
      ${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("category-leave-test-app", CategoryLeaveApp);
afterEach(cleanupWidgets);

async function open(seed?: string) {
  const { el } = await mountWidget<CategoryLeaveApp>(
    "category-leave-test-app",
    seed === undefined ? {} : { seed },
  );
  const form = el.shadowRoot!.querySelector("dashboard-category-create-form")!;
  expect(form.shadowRoot, "the Add category dialog renders").not.toBeNull();
  const root = form.shadowRoot!;
  await root.querySelector("wt-modal")!.updateComplete;
  const name = root.querySelector("wt-input")!;
  await name.updateComplete;
  return {
    el,
    form,
    root,
    name,
    input: name.shadowRoot!.querySelector("input")!,
    add: root.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="add"]')!,
  };
}

it("marks a cleared suggestion on Add and clears the mark on correction", async () => {
  const { el, add, name, input } = await open();
  await userEvent.fill(input, " ");
  expect(add.disabled).toBe(false);
  await userEvent.click(add);
  await expect.poll(() => name.error).toBe(EMPTY_REQUIRED);
  expect(input.getRootNode()).toHaveProperty("activeElement", input);
  expect(el.submit).not.toHaveBeenCalled();
  expect(add.disabled).toBe(true);
  await userEvent.fill(input, "Soup");
  expect(name.error).toBe("");
  expect(add.disabled).toBe(false);
});

it("can add its suggested name without editing it", async () => {
  const { el, input, add } = await open();
  expect(input.getRootNode()).toHaveProperty("activeElement", input);
  expect(el.leave.coordinator.isDirty()).toBe(false);
  await userEvent.click(add);
  expect(el.submit.mock.calls.map(([event]) => event.detail.value)).toEqual([
    { name: "Hot dishes", parentId: null, color: null },
  ]);
});

it("keeps Add disabled for a blank name and closes a clean draft on Escape", async () => {
  const { el, add } = await open("");
  expect(add.disabled).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => el.cancel.mock.calls.length).toBe(1);
  expect(el.submit).not.toHaveBeenCalled();
  expect(el.leave.coordinator.isDirty()).toBe(false);
});

it("asks before discarding an edited name on Escape", async () => {
  const { el, input, name } = await open();
  await userEvent.fill(input, "Cold dishes");
  await expect.poll(() => name.value).toBe("Cold dishes");
  await userEvent.keyboard("{Escape}");
  const reminder = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => reminder.open).toBe(true);
  expect(el.cancel).not.toHaveBeenCalled();
  await userEvent.click(reminder.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!);
  await expect.poll(() => el.cancel.mock.calls.length).toBe(1);
  expect(el.leave.coordinator.isDirty()).toBe(false);
});

it("Cancel discards an edited name without asking", async () => {
  const { el, root, input, name } = await open();
  await userEvent.fill(input, "Cold dishes");
  await expect.poll(() => name.value).toBe("Cold dishes");
  await userEvent.click(root.querySelector<HTMLElement>('wt-button[slot="cancel"]')!);
  await expect.poll(() => el.cancel.mock.calls.length).toBe(1);
  expect(el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  expect(el.leave.coordinator.isDirty()).toBe(false);
});

it("previews the selected parent's colour and submits inheritance as null", async () => {
  const { el, form, root, add } = await open();
  form.defaultColor = "red";
  form.categories = [{ id: "drinks", name: "Drinks", parentId: null, color: "blue" }];
  await form.updateComplete;
  const chooser = root.querySelector("wt-colour-chooser")!;
  const fill = () => chooser.shadowRoot!.querySelector(".trigger .swatch")!.getAttribute("style");
  expect(fill()).toContain("--wt-color-palette-red");
  await chooseOption(root.querySelector('wt-combobox[name="parentId"]')!, "drinks");
  await form.updateComplete;
  expect(fill()).toContain("--wt-color-palette-blue");
  expect(chooser.value).toBe("");
  await userEvent.click(add);
  expect(el.submit.mock.calls.map(([event]) => event.detail.value)).toEqual([
    { name: "Hot dishes", parentId: "drinks", color: null },
  ]);
});
