import { afterEach, expect, test } from "vitest";
import * as ui from "./index.js";

test("exports the application leave controller for contributed forms", () => {
  expect(ui).toHaveProperty("LeaveController", expect.any(Function));
  expect(ui).toHaveProperty("leaveCoordinatorFor", expect.any(Function));
  expect(ui).toHaveProperty("draftScopeFor", expect.any(Function));
  expect(ui).toHaveProperty("saveActionState", expect.any(Function));
});

import { LitElement, html } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { userEvent } from "vitest/browser";
import { cleanup, mount } from "./test-helpers.js";

const copy = {
  heading: "Discard unsaved changes?",
  message: "Your changes have not been saved.",
  keepLabel: "Keep editing",
  discardLabel: "Discard changes",
};
class LeaveTestApp extends LitElement {
  readonly leave = new ui.LeaveController(this);
  rendererKey = 0;
  stacked?: boolean;
  override render() {
    return html`<wt-input name="draft" label="Name"></wt-input
      >${keyed(this.rendererKey, this.leave.render(copy, this.stacked))}`;
  }
}
customElements.define("leave-test-app", LeaveTestApp);
afterEach(cleanup);

async function draft() {
  const app = (await mount("<leave-test-app></leave-test-app>")) as LeaveTestApp;
  const field = app.shadowRoot!.querySelector("wt-input")!;
  await field.updateComplete;
  field.value = "Original";
  const coordinator: ui.LeaveCoordinator = app.leave.coordinator;
  const scope: ui.DraftScope<string> = coordinator.register({
    id: field,
    current: () => field.value,
    snapshot: (value) => value,
    equal: (a, b) => a === b,
    restore: (value) => {
      field.value = value;
    },
  });
  field.value = "Edited";
  scope.changed();
  return { app, field, scope };
}
async function question(app: LeaveTestApp) {
  await app.updateComplete;
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes");
  expect(question, "application renders its one confirmation").not.toBeNull();
  await question!.updateComplete;
  await question!.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  return question!;
}

test("descendants request the nearest application coordinator through shadow roots", async () => {
  const { app, field } = await draft();
  expect(ui.leaveCoordinatorFor(field)).toBe(app.leave.coordinator);
  const nested = document.createElement("leave-test-app") as LeaveTestApp;
  app.shadowRoot!.append(nested);
  await nested.updateComplete;
  expect(ui.leaveCoordinatorFor(nested.shadowRoot!.querySelector("wt-input")!)).toBe(
    nested.leave.coordinator,
  );
  expect(ui.leaveCoordinatorFor(document.createElement("div"))).toBeUndefined();
});

for (const decision of ["keep", "discard"] as const) {
  test(`${decision} answers the application question once and restores only on Discard`, async () => {
    const { app, field, scope } = await draft();
    let proceeded = 0;
    const pending = app.leave.coordinator.request({
      scopes: [scope.id],
      reason: "navigation",
      proceed() {
        proceeded++;
      },
    });
    const q = await question(app);
    expect(q.open).toBe(true);
    expect(q.heading).toBe("Discard unsaved changes?");
    const button = q.shadowRoot!.querySelector<HTMLElement>(`[data-choice="${decision}"]`)!;
    button.click();
    button.click();
    expect(await pending).toBe(decision === "keep" ? "kept" : "proceeded");
    expect(field.value).toBe(decision === "keep" ? "Edited" : "Original");
    expect(proceeded).toBe(decision === "keep" ? 0 : 1);
    await q.updateComplete;
    expect(q.open).toBe(false);
  });
}

test("the question's buttons stack only where the application asks for it", async () => {
  const app = (await mount("<leave-test-app></leave-test-app>")) as LeaveTestApp;
  const actions = (q: ui.WtUnsavedChanges) => q.shadowRoot!.querySelector("wt-form-actions")!;
  expect(actions(await question(app)).stacked).toBe(false);
  app.stacked = true;
  app.requestUpdate();
  expect(actions(await question(app)).stacked).toBe(true);
});

test("asking is true only while the application question waits for an answer", async () => {
  const { app, scope } = await draft();
  expect(app.leave.asking).toBe(false);
  const pending = app.leave.coordinator.request({
    scopes: [scope.id],
    reason: "navigation",
    proceed() {},
  });
  const q = await question(app);
  expect(app.leave.asking).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>('[data-choice="keep"]')!.click();
  expect(await pending).toBe("kept");
  expect(app.leave.asking).toBe(false);
});

test("a committed draft aborts its question and leaves the next question independent", async () => {
  const { app, field, scope } = await draft();
  let proceeded = 0;
  const ask = () =>
    app.leave.coordinator.request({
      scopes: [scope.id],
      reason: "navigation",
      proceed() {
        proceeded++;
      },
    });
  const first = ask();
  const q = await question(app);
  scope.commit("Edited");
  expect(await first).toBe("stale");
  await app.updateComplete;
  await q.updateComplete;
  expect(q.open).toBe(false);
  field.value = "New edit";
  scope.changed();
  const second = ask();
  await question(app);
  q.shadowRoot!.querySelector<HTMLElement>('[data-choice="discard"]')!.click();
  expect(await second).toBe("proceeded");
  expect(field.value).toBe("Edited");
  expect(proceeded).toBe(1);
});

test("disconnect aborts the pending question and reconnect supplies a fresh coordinator", async () => {
  const { app, scope, field } = await draft();
  const old = app.leave.coordinator;
  const pending = old.request({
    scopes: [scope.id],
    reason: "navigation",
    proceed() {
      throw new Error("stale leave");
    },
  });
  await question(app);
  const parent = app.parentElement!;
  app.remove();
  expect(await pending).toBe("stale");
  parent.append(app);
  await app.updateComplete;
  expect(ui.leaveCoordinatorFor(field)).not.toBe(old);
  expect(ui.leaveCoordinatorFor(field)?.isDirty()).toBe(false);
  expect(await old.request({ scopes: [], reason: "navigation", proceed() {} })).toBe("stale");
});

test("native Escape keeps the draft without leaking choice events outside the shell", async () => {
  const { app, field, scope } = await draft();
  let leaked = 0;
  const onChoice = () => {
    leaked++;
  };
  document.addEventListener("wt-unsaved-choice", onChoice);
  try {
    const pending = app.leave.coordinator.request({
      scopes: [scope.id],
      reason: "escape",
      proceed() {
        throw new Error("Escape discarded");
      },
    });
    const q = await question(app);
    await userEvent.keyboard("{Escape}");
    expect(await pending).toBe("kept");
    expect(field.value).toBe("Edited");
    expect(q.open).toBe(false);
    expect(leaked).toBe(0);
  } finally {
    document.removeEventListener("wt-unsaved-choice", onChoice);
  }
});

test("security reset drops drafts without restoring them and tolerates a detached shell", async () => {
  const { app, field, scope } = await draft();
  const coordinator = app.leave.coordinator;
  const pending = coordinator.request({
    scopes: [scope.id],
    reason: "navigation",
    proceed() {
      throw new Error("late security answer");
    },
  });
  const q = await question(app);
  app.leave.forceReset();
  expect(coordinator.isDirty()).toBe(false);
  expect(await pending).toBe("stale");
  await app.updateComplete;
  await q.updateComplete;
  expect(q.open).toBe(false);
  expect(field.value).toBe("Edited");
  app.remove();
  expect(() => app.leave.forceReset()).not.toThrow();
  expect(() => app.leave.coordinator).toThrow("connected application");
  expect(ui.leaveCoordinatorFor(field)).toBeUndefined();
});

test("a removed renderer cannot answer a later leave question", async () => {
  const { app, field, scope } = await draft();
  const old = app.leave.coordinator.request({
    scopes: [scope.id],
    reason: "navigation",
    proceed() {},
  });
  const oldQuestion = await question(app);
  scope.commit("Edited");
  expect(await old).toBe("stale");
  app.rendererKey++;
  app.requestUpdate();
  await app.updateComplete;
  expect(oldQuestion.isConnected).toBe(false);
  field.value = "Another edit";
  scope.changed();
  let left = 0;
  const next = app.leave.coordinator.request({
    scopes: [scope.id],
    reason: "navigation",
    proceed() {
      left++;
    },
  });
  const current = await question(app);
  oldQuestion.dispatchEvent(
    new CustomEvent("wt-unsaved-choice", {
      detail: { decision: "discard" },
      bubbles: true,
      composed: true,
    }),
  );
  await Promise.resolve();
  expect(field.value).toBe("Another edit");
  expect(left).toBe(0);
  expect(current.open).toBe(true);
  current.shadowRoot!.querySelector<HTMLElement>('[data-choice="keep"]')!.click();
  expect(await next).toBe("kept");
});

class DraftTestForm extends LitElement {
  value = "Original";
  draft?: { coordinator: ui.LeaveCoordinator | undefined; scope: ui.DraftScope<string> };
  override connectedCallback() {
    super.connectedCallback();
    const owner: ui.DraftOwner<string> = {
      id: this,
      current: () => this.value,
      snapshot: (value) => value,
      equal: (a, b) => a === b,
      restore: (value) => {
        this.value = value;
      },
    };
    this.draft = ui.draftScopeFor(this, owner);
  }
  override render() {
    const s = ui.saveActionState(this.draft?.scope);
    return html`<wt-button variant=${s.variant} ?disabled=${s.unchanged}>Save</wt-button>`;
  }
  edit(value: string) {
    this.value = value;
    this.draft!.scope.changed();
    this.requestUpdate();
  }
  get save() {
    return this.shadowRoot!.querySelector("wt-button")!;
  }
}
customElements.define("draft-test-form", DraftTestForm);

test("a form inside an application gets its coordinator, and a dirty draft still asks to leave", async () => {
  const app = (await mount("<leave-test-app></leave-test-app>")) as LeaveTestApp;
  const form = document.createElement("draft-test-form") as DraftTestForm;
  app.shadowRoot!.append(form);
  await form.updateComplete;
  const { coordinator, scope } = form.draft!;
  expect(coordinator).toBe(app.leave.coordinator);
  expect(scope.id).toBe(form);
  form.edit("Edited");
  expect(scope.isDirty()).toBe(true);
  expect(coordinator!.isDirty([form])).toBe(true);
  expect(unloadPrevented()).toBe(true);
  const pending = coordinator!.request({ scopes: [form], reason: "navigation", proceed() {} });
  const q = await question(app);
  expect(q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>('[data-choice="discard"]')!.click();
  expect(await pending).toBe("proceeded");
  expect(form.value).toBe("Original");
  expect(scope.isDirty()).toBe(false);
  expect(unloadPrevented()).toBe(false);
});

function unloadPrevented() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

test("a form with no application above still knows whether its draft changed", async () => {
  const form = (await mount("<draft-test-form></draft-test-form>")) as DraftTestForm;
  const { coordinator, scope } = form.draft!;
  expect(coordinator).toBeUndefined();
  expect(scope.id).toBe(form);
  expect(scope.isDirty()).toBe(false);
  form.edit("Edited");
  expect(scope.isDirty()).toBe(true);
  form.edit("Original");
  expect(scope.isDirty()).toBe(false);
});

for (const placement of ["inside an application", "on its own"] as const) {
  test(`a commit redraws Save quiet without the form asking, ${placement}`, async () => {
    const form = document.createElement("draft-test-form") as DraftTestForm;
    if (placement === "on its own") await mount("<div></div>").then((div) => div.append(form));
    else {
      const app = (await mount("<leave-test-app></leave-test-app>")) as LeaveTestApp;
      app.shadowRoot!.append(form);
    }
    await form.updateComplete;
    expect(form.save.variant).toBe("secondary");
    expect(form.save.disabled).toBe(true);
    form.edit("Edited");
    await form.updateComplete;
    expect(form.save.variant).toBe("primary");
    expect(form.save.disabled).toBe(false);
    form.draft!.scope.commit("Edited");
    await form.updateComplete;
    expect(form.draft!.scope.isDirty()).toBe(false);
    expect(form.save.variant).toBe("secondary");
    expect(form.save.disabled).toBe(true);
  });

  test(`a dispose redraws Save quiet without the form asking, ${placement}`, async () => {
    const form = document.createElement("draft-test-form") as DraftTestForm;
    if (placement === "on its own") await mount("<div></div>").then((div) => div.append(form));
    else {
      const app = (await mount("<leave-test-app></leave-test-app>")) as LeaveTestApp;
      app.shadowRoot!.append(form);
    }
    await form.updateComplete;
    form.edit("Edited");
    await form.updateComplete;
    expect(form.save.variant).toBe("primary");
    form.draft!.scope.dispose();
    await form.updateComplete;
    expect(form.draft!.scope.isDirty()).toBe(false);
    expect(form.save.variant).toBe("secondary");
    expect(form.save.disabled).toBe(true);
  });
}

test("a host with no update cycle can commit and dispose its draft", () => {
  let value = "Original";
  const { coordinator, scope } = ui.draftScopeFor(document.createElement("div"), {
    id: {},
    current: () => value,
    snapshot: (input) => input,
    equal: (a, b) => a === b,
    restore: () => {},
  });
  expect(coordinator).toBeUndefined();
  value = "Edited";
  scope.changed();
  expect(scope.isDirty()).toBe(true);
  expect(() => scope.commit("Edited")).not.toThrow();
  expect(scope.isDirty()).toBe(false);
  value = "Again";
  expect(scope.isDirty()).toBe(true);
  expect(() => scope.dispose()).not.toThrow();
  expect(scope.isDirty()).toBe(false);
});

for (const [scope, savableAtOpen, expected] of [
  [undefined, undefined, { variant: "secondary", unchanged: true }],
  [undefined, false, { variant: "secondary", unchanged: true }],
  [undefined, true, { variant: "primary", unchanged: false }],
  [false, undefined, { variant: "secondary", unchanged: true }],
  [false, false, { variant: "secondary", unchanged: true }],
  [false, true, { variant: "primary", unchanged: false }],
  [true, undefined, { variant: "primary", unchanged: false }],
  [true, false, { variant: "primary", unchanged: false }],
  [true, true, { variant: "primary", unchanged: false }],
] as const) {
  const draft = scope === undefined ? "no draft" : scope ? "a changed draft" : "an unchanged draft";
  const opened =
    savableAtOpen === undefined ? "no options" : `savableAtOpen ${String(savableAtOpen)}`;
  test(`Save for ${draft} with ${opened} is ${expected.variant}`, () => {
    const state =
      savableAtOpen === undefined
        ? ui.saveActionState(scope === undefined ? undefined : { isDirty: () => scope })
        : ui.saveActionState(scope === undefined ? undefined : { isDirty: () => scope }, {
            savableAtOpen,
          });
    expect(state).toEqual(expected);
  });
}

test("Save with an empty options object follows the draft alone", () => {
  expect(ui.saveActionState({ isDirty: () => false }, {})).toEqual({
    variant: "secondary",
    unchanged: true,
  });
  expect(ui.saveActionState({ isDirty: () => true }, {})).toEqual({
    variant: "primary",
    unchanged: false,
  });
});
