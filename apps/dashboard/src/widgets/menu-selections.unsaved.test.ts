import { afterEach, expect, it } from "vitest";
import { LitElement, html } from "lit";
import { page, userEvent } from "vitest/browser";
import { LeaveController, registerIcons } from "@waitron/ui";
import { DASHBOARD_ICONS } from "../icons.js";
import { t } from "../i18n/t.js";
import {
  cleanupWidgets,
  closeReportsDelivered,
  dialogClosed,
  mountWidget,
  putBack,
  reattachAfterDetachedUpdate,
} from "./test-helpers.js";
import "./add-to-menus.js";
import "./section-add-products.js";
import type { LeaveReason } from "@waitron/ui";
registerIcons(DASHBOARD_ICONS);
class MenuSelectionLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  open = true;
  cancelled = 0;
  submitted: string[][] = [];
  override render() {
    return html`<dashboard-add-to-menus
        .open=${this.open}
        productName="Soup"
        .menus=${[{ id: "menu", name: "Dinner", rootSectionId: "root", sections: [{ id: "starter", name: "Starters", sharedWith: [], children: [] }] }]}
        @wt-cancel=${() => {
          this.cancelled++;
          this.open = false;
          this.requestUpdate();
        }}
        @wt-submit=${(event: CustomEvent<{ sectionIds: string[] }>) => this.submitted.push(event.detail.sectionIds)}
      ></dashboard-add-to-menus
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("menu-selection-leave-test-app", MenuSelectionLeaveApp);
afterEach(cleanupWidgets);
async function mount() {
  const { el: app } = await mountWidget<MenuSelectionLeaveApp>("menu-selection-leave-test-app", {});
  const form = app.shadowRoot!.querySelector("dashboard-add-to-menus")!;
  await form.updateComplete;
  await form.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  return { app, form };
}
async function toggle(form: HTMLElementTagNameMap["dashboard-add-to-menus"], id: string) {
  form.shadowRoot!.querySelector<HTMLInputElement>(`input[value="${id}"]`)!.click();
  await form.updateComplete;
}
async function question(app: MenuSelectionLeaveApp) {
  await app.updateComplete;
  const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  await q.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  return q;
}
function cancel(form: HTMLElement) {
  (form.shadowRoot!.querySelector<HTMLElement>("[data-test=skip]") ??
    form.querySelector<HTMLElement>("[data-test=cancel]"))!.click();
}
for (const route of ["cancel", "escape"] as const) {
  it(`Add to menus ${route} keeps selected sections and discards once`, async () => {
    const { app, form } = await mount();
    await toggle(form, "starter");
    if (route === "cancel") cancel(form);
    else await userEvent.keyboard("{Escape}");
    const q = await question(app);
    expect(q.open).toBe(true);
    expect(app.cancelled).toBe(0);
    expect(
      form.shadowRoot!.querySelector("wt-modal")!.shadowRoot!.querySelector("dialog")!.open,
    ).toBe(true);
    q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
    await expect.poll(() => q.open).toBe(false);
    await closeReportsDelivered();
    expect(
      form.shadowRoot!.querySelector<HTMLInputElement>('input[value="starter"]')!.checked,
    ).toBe(true);
    cancel(form);
    await question(app);
    q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await expect.poll(() => app.cancelled).toBe(1);
    await closeReportsDelivered();
    expect(app.cancelled).toBe(1);
    expect(app.leave.coordinator.isDirty()).toBe(false);
  });
}
it("Add to menus selection installs unload protection and reverting closes directly", async () => {
  const { app, form } = await mount();
  expect(app.leave.coordinator.isDirty()).toBe(false);
  await toggle(form, "root");
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  await toggle(form, "root");
  expect(app.leave.coordinator.isDirty()).toBe(false);
  cancel(form);
  await expect.poll(() => app.cancelled).toBe(1);
  expect((await question(app)).open).toBe(false);
});
it("Add to menus refused choices remain dirty and busy Escape does not dismiss", async () => {
  const { app, form } = await mount();
  await toggle(form, "root");
  await toggle(form, "starter");
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=add-to-menus]")!.click();
  expect(app.submitted).toEqual([["root", "starter"]]);
  form.busy = true;
  await form.updateComplete;
  await userEvent.keyboard("{Escape}");
  expect((await question(app)).open).toBe(false);
  expect(app.cancelled).toBe(0);
  form.busy = false;
  form.failures = [{ sectionId: "starter", reason: "Refused" }];
  await form.updateComplete;
  cancel(form);
  expect((await question(app)).open).toBe(true);
  expect(form.shadowRoot!.querySelector<HTMLInputElement>('input[value="starter"]')!.checked).toBe(
    true,
  );
});

it("accepted placements clear only successful destinations before a failed retry", async () => {
  const { app, form } = await mount();
  await toggle(form, "root");
  await toggle(form, "starter");
  const commit = (form as typeof form & { commitAdded?: (ids: string[]) => void }).commitAdded;
  commit?.call(form, ["root"]);
  await form.updateComplete;
  expect(form.shadowRoot!.querySelector<HTMLInputElement>('input[value="root"]')!.checked).toBe(
    false,
  );
  expect(form.shadowRoot!.querySelector<HTMLInputElement>('input[value="starter"]')!.checked).toBe(
    true,
  );
  expect(app.leave.coordinator.isDirty()).toBe(true);
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=add-to-menus]")!.click();
  expect(app.submitted).toEqual([["starter"]]);
  commit?.call(form, ["starter"]);
  await form.updateComplete;
  expect(app.leave.coordinator.isDirty()).toBe(false);
  cancel(form);
  await expect.poll(() => app.cancelled).toBe(1);
  expect((await question(app)).open).toBe(false);
});
it("Add to menus put back after a detached update still protects its pick on Escape", async () => {
  const { app, form } = await mount();
  await reattachAfterDetachedUpdate(form);
  await toggle(form, "starter");
  expect(app.leave.coordinator.isDirty()).toBe(true);
  cancel(form);
  expect((await question(app)).open).toBe(true);
  expect(app.cancelled).toBe(0);
});
it("placement menu refresh and ordering leave a retained selection intact", async () => {
  const { app, form } = await mount();
  await toggle(form, "starter");
  form.menus = [
    {
      id: "menu",
      name: "New dinner name",
      rootSectionId: "root",
      sections: [{ id: "starter", name: "New starters name", sharedWith: [], children: [] }],
    },
  ];
  await form.updateComplete;
  cancel(form);
  expect((await question(app)).open).toBe(true);
  expect(form.shadowRoot!.querySelector<HTMLInputElement>('input[value="starter"]')!.checked).toBe(
    true,
  );
});

class SectionSelectionLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  open = true;
  cancelled = 0;
  submitted: string[][] = [];
  beforeClose = async (reason: LeaveReason) =>
    (await this.leave.coordinator.request({
      scopes: [this.shadowRoot!.querySelector("dashboard-section-add-products")!],
      reason,
      proceed() {},
    })) === "proceeded";
  override render() {
    return html`<wt-modal
        .open=${this.open}
        .beforeClose=${this.beforeClose}
        heading="Add products"
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          this.cancelled++;
          this.open = false;
          this.requestUpdate();
        }}
      >
        <dashboard-section-add-products
          .products=${[
            { id: "soup", name: "Soup", categoryId: null },
            { id: "bread", name: "Bread", categoryId: null },
          ]}
          @wt-add-products=${(event: CustomEvent<{ productIds: string[] }>) => this.submitted.push(event.detail.productIds)}
        >
          <wt-button
            slot="cancel"
            data-test="cancel"
            @click=${() => void this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel")}
            >Cancel</wt-button
          >
        </dashboard-section-add-products></wt-modal
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("section-selection-leave-test-app", SectionSelectionLeaveApp);
async function mountSection() {
  const { el: app } = await mountWidget<SectionSelectionLeaveApp>(
    "section-selection-leave-test-app",
    {},
  );
  const form = app.shadowRoot!.querySelector("dashboard-section-add-products")!;
  await form.updateComplete;
  await app.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  return { app, form };
}
async function selectProduct(
  form: HTMLElementTagNameMap["dashboard-section-add-products"],
  id: string,
) {
  form.shadowRoot!.querySelector<HTMLInputElement>(`input[value="${id}"]`)!.click();
  await form.updateComplete;
}
async function sectionQuestion(app: SectionSelectionLeaveApp) {
  await app.updateComplete;
  const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  await q.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  return q;
}
for (const route of ["escape"] as const) {
  it(`Section Add products ${route} preserves hidden picks through Keep and Discard`, async () => {
    const { app, form } = await mountSection();
    await selectProduct(form, "soup");
    const search =
      form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=search]")!;
    await search.updateComplete;
    await userEvent.fill(page.elementLocator(search.shadowRoot!.querySelector("input")!), "Bread");
    await form.updateComplete;
    expect(form.shadowRoot!.querySelector('input[value="soup"]')).toBeNull();
    form.shadowRoot!.querySelector<HTMLInputElement>('input[value="bread"]')!.focus();
    await userEvent.keyboard("{Escape}");
    const q = await sectionQuestion(app);
    expect(q.open).toBe(true);
    expect(app.cancelled).toBe(0);
    q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
    await expect.poll(() => q.open).toBe(false);
    expect(form.shadowRoot!.querySelector('input[value="soup"]')).toBeNull();
    form.shadowRoot!.querySelector<HTMLElement>("[data-test=add]")!.click();
    expect(app.submitted).toEqual([["soup"]]);
    await userEvent.keyboard("{Escape}");
    await sectionQuestion(app);
    q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await expect.poll(() => app.cancelled).toBe(1);
    await closeReportsDelivered();
    expect(app.cancelled).toBe(1);
    expect(app.leave.coordinator.isDirty()).toBe(false);
  });
}
it("Section Add products Escape clears a focused search before asking to discard picks", async () => {
  const { app, form } = await mountSection();
  await selectProduct(form, "soup");
  const search =
    form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=search]")!;
  await search.updateComplete;
  const input = search.shadowRoot!.querySelector("input")!;
  await userEvent.fill(page.elementLocator(input), "Bread");

  await userEvent.keyboard("{Escape}");
  expect(input.value).toBe("");
  expect(form.shadowRoot!.querySelector<HTMLInputElement>('input[value="soup"]')!.checked).toBe(
    true,
  );
  await closeReportsDelivered();
  expect((await sectionQuestion(app)).open).toBe(false);

  await userEvent.keyboard("{Escape}");
  expect((await sectionQuestion(app)).open).toBe(true);
});
it("Section filters stay exempt while select-all and revert update unload protection", async () => {
  const { app, form } = await mountSection();
  const search =
    form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=search]")!;
  await search.updateComplete;
  await userEvent.fill(page.elementLocator(search.shadowRoot!.querySelector("input")!), "Soup");
  await form.updateComplete;
  expect(app.leave.coordinator.isDirty()).toBe(false);
  form.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-listed]")!.click();
  await form.updateComplete;
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  expect(e.defaultPrevented).toBe(true);
  await selectProduct(form, "soup");
  expect(app.leave.coordinator.isDirty()).toBe(false);
  cancel(form);
  await expect.poll(() => app.cancelled).toBe(1);
  expect((await sectionQuestion(app)).open).toBe(false);
});
it("Section success compares submitted membership independently of offered order and later picks", async () => {
  const { app, form } = await mountSection();
  await selectProduct(form, "soup");
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=add]")!.click();
  expect(app.submitted).toEqual([["soup"]]);
  (form as typeof form & { commitSaved?: (ids: string[]) => void }).commitSaved?.(["soup"]);
  expect(app.leave.coordinator.isDirty()).toBe(false);
  form.products = [
    { id: "soup", name: "A soup", categoryId: null },
    { id: "bread", name: "Z bread", categoryId: null },
  ];
  await form.updateComplete;
  expect(app.leave.coordinator.isDirty()).toBe(false);
  await selectProduct(form, "bread");
  expect(app.leave.coordinator.isDirty()).toBe(true);
  await selectProduct(form, "bread");
  expect(app.leave.coordinator.isDirty()).toBe(false);
});
it("Section Add products put back after a detached update still protects its pick on Escape", async () => {
  const { app, form } = await mountSection();
  await reattachAfterDetachedUpdate(form);
  await selectProduct(form, "soup");
  expect(app.leave.coordinator.isDirty()).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect((await sectionQuestion(app)).open).toBe(true);
  expect(app.cancelled).toBe(0);
});

const PUT_BACK_WAYS = ["at once", "after a detached update"] as const;
async function escapeFrom(input: HTMLElement) {
  input.focus();
  await userEvent.keyboard("{Escape}");
}
function expectDrawn(
  action: HTMLElementTagNameMap["wt-button"],
  state: "changed" | "unchanged",
): void {
  expect(action.disabled).toBe(state === "unchanged");
  expect(action.variant).toBe(state === "changed" ? "primary" : "secondary");
}

type AddToMenusForm = HTMLElementTagNameMap["dashboard-add-to-menus"];
const placement = (form: AddToMenusForm, id: string) =>
  form.shadowRoot!.querySelector<HTMLInputElement>(`input[value="${id}"]`)!;
const addAction = (form: AddToMenusForm) =>
  form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=add-to-menus]")!;
async function reopenPlacement(app: MenuSelectionLeaveApp, form: AddToMenusForm) {
  app.open = false;
  app.requestUpdate();
  await app.updateComplete;
  await form.updateComplete;
  app.open = true;
  app.requestUpdate();
  await app.updateComplete;
  await form.updateComplete;
}
async function expectPlacementUnchanged(app: MenuSelectionLeaveApp, form: AddToMenusForm) {
  await form.updateComplete;
  expect(app.leave.coordinator.isDirty()).toBe(false);
  expectDrawn(addAction(form), "unchanged");
}
/** Opens the form already showing a failed section, so its opened value is not an empty choice. */
async function mountOpenedWithFailure() {
  const { app, form } = await mount();
  app.open = false;
  app.requestUpdate();
  await app.updateComplete;
  await form.updateComplete;
  app.open = true;
  form.open = true;
  form.failures = [{ sectionId: "starter", reason: "Refused" }];
  app.requestUpdate();
  await app.updateComplete;
  await form.updateComplete;
  expect(placement(form, "starter").checked).toBe(true);
  await expectPlacementUnchanged(app, form);
  return { app, form };
}

for (const how of PUT_BACK_WAYS) {
  for (const route of ["cancel", "escape"] as const) {
    it(`Add to menus: a pick made before being taken out counts when put back ${how}, and ${route} asks`, async () => {
      const { app, form } = await mount();
      await toggle(form, "starter");
      await putBack(form, how);
      expect(form.open).toBe(true);
      expect(placement(form, "starter").checked).toBe(true);
      expect(app.leave.coordinator.isDirty()).toBe(true);
      expectDrawn(addAction(form), "changed");
      if (route === "cancel") cancel(form);
      else await escapeFrom(placement(form, "starter"));
      const q = await question(app);
      expect(q.open).toBe(true);
      expect(app.cancelled).toBe(0);
      const closed = dialogClosed(form.shadowRoot!.querySelector("wt-modal")!);
      q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
      await closed;
      expect(app.cancelled).toBe(1);
      expect(app.leave.coordinator.isDirty()).toBe(false);
      await reopenPlacement(app, form);
      expect(placement(form, "starter").checked).toBe(false);
      await expectPlacementUnchanged(app, form);
    });
  }
  it(`Add to menus: a pick made after being put back ${how} is what Add sends`, async () => {
    const { app, form } = await mount();
    await toggle(form, "starter");
    await putBack(form, how);
    await toggle(form, "root");
    addAction(form).click();
    expect(app.submitted).toEqual([["root", "starter"]]);
  });
  it(`Add to menus: a pick undone after being put back ${how} is unchanged again`, async () => {
    const { app, form } = await mount();
    await toggle(form, "starter");
    await putBack(form, how);
    await toggle(form, "starter");
    await expectPlacementUnchanged(app, form);
  });
  it(`Add to menus: a failed section preselected after opening counts when put back ${how}`, async () => {
    const { app, form } = await mount();
    form.failures = [{ sectionId: "starter", reason: "Refused" }];
    await form.updateComplete;
    expect(placement(form, "starter").checked).toBe(true);
    await putBack(form, how);
    expect(placement(form, "starter").checked).toBe(true);
    expect(app.leave.coordinator.isDirty()).toBe(true);
    expectDrawn(addAction(form), "changed");
    cancel(form);
    expect((await question(app)).open).toBe(true);
    expect(app.cancelled).toBe(0);
  });
  it(`Add to menus: opened showing a failure, an edit keeps that opened value when put back ${how}`, async () => {
    const { app, form } = await mountOpenedWithFailure();
    await toggle(form, "root");
    await putBack(form, how);
    expect(app.leave.coordinator.isDirty()).toBe(true);
    await toggle(form, "root");
    await expectPlacementUnchanged(app, form);
    await toggle(form, "starter");
    expect(app.leave.coordinator.isDirty()).toBe(true);
    cancel(form);
    const q = await question(app);
    const closed = dialogClosed(form.shadowRoot!.querySelector("wt-modal")!);
    q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
    await closed;
    expect(app.cancelled).toBe(1);
    form.failures = [];
    await reopenPlacement(app, form);
    expect(placement(form, "starter").checked).toBe(false);
    await expectPlacementUnchanged(app, form);
  });
  it(`Add to menus: an accepted placement moves what counts as unchanged, put back ${how}`, async () => {
    const { app, form } = await mountOpenedWithFailure();
    await toggle(form, "root");
    form.commitAdded(["starter"]);
    await putBack(form, how);
    expect(placement(form, "root").checked).toBe(true);
    expect(app.leave.coordinator.isDirty()).toBe(true);
    await toggle(form, "root");
    await expectPlacementUnchanged(app, form);
  });
}
it("Add to menus: a placement accepted while the form is out leaves it unchanged when put back", async () => {
  const { app, form } = await mountOpenedWithFailure();
  const parent = form.parentNode!;
  form.remove();
  form.commitAdded(["starter"]);
  parent.prepend(form);
  await expectPlacementUnchanged(app, form);
});

type SectionPicker = HTMLElementTagNameMap["dashboard-section-add-products"];
const product = (form: SectionPicker, id: string) =>
  form.shadowRoot!.querySelector<HTMLInputElement>(`input[value="${id}"]`)!;
const sectionAdd = (form: SectionPicker) =>
  form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=add]")!;
async function expectSectionUnchanged(app: SectionSelectionLeaveApp, form: SectionPicker) {
  await form.updateComplete;
  expect(app.leave.coordinator.isDirty()).toBe(false);
  expectDrawn(sectionAdd(form), "unchanged");
}

for (const how of PUT_BACK_WAYS) {
  for (const route of ["escape"] as const) {
    it(`Section Add products: a pick made before being taken out counts when put back ${how}, and ${route} asks`, async () => {
      const { app, form } = await mountSection();
      await selectProduct(form, "soup");
      await putBack(form, how);
      expect(app.open).toBe(true);
      expect(product(form, "soup").checked).toBe(true);
      expect(app.leave.coordinator.isDirty()).toBe(true);
      expectDrawn(sectionAdd(form), "changed");
      await escapeFrom(product(form, "soup"));
      const q = await sectionQuestion(app);
      expect(q.open).toBe(true);
      expect(app.cancelled).toBe(0);
      const closed = dialogClosed(app.shadowRoot!.querySelector("wt-modal")!);
      q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
      await closed;
      expect(app.cancelled).toBe(1);
      await form.updateComplete;
      expect(product(form, "soup").checked).toBe(false);
      await expectSectionUnchanged(app, form);
    });
  }
  it(`Section Add products: a pick made after being put back ${how} is what Add sends`, async () => {
    const { app, form } = await mountSection();
    await selectProduct(form, "soup");
    await putBack(form, how);
    await selectProduct(form, "bread");
    sectionAdd(form).click();
    expect(app.submitted).toEqual([["bread", "soup"]]);
  });
  it(`Section Add products: a pick undone after being put back ${how} is unchanged again`, async () => {
    const { app, form } = await mountSection();
    await selectProduct(form, "soup");
    await putBack(form, how);
    await selectProduct(form, "soup");
    await expectSectionUnchanged(app, form);
  });
  it(`Section Add products: a saved choice is what counts as unchanged when put back ${how}`, async () => {
    const { app, form } = await mountSection();
    await selectProduct(form, "soup");
    form.commitSaved(["soup"]);
    await selectProduct(form, "bread");
    await putBack(form, how);
    expect(app.leave.coordinator.isDirty()).toBe(true);
    expectDrawn(sectionAdd(form), "changed");
    await selectProduct(form, "bread");
    await expectSectionUnchanged(app, form);
    await putBack(form, how);
    await expectSectionUnchanged(app, form);
  });
}
it("Section Add products: a choice saved while the form is out leaves it unchanged when put back", async () => {
  const { app, form } = await mountSection();
  await selectProduct(form, "soup");
  const parent = form.parentNode!;
  form.remove();
  form.commitSaved(["soup"]);
  parent.prepend(form);
  await expectSectionUnchanged(app, form);
});
