import { afterEach, beforeEach, expect, it } from "vitest";
import { LitElement, html } from "lit";
import { userEvent } from "vitest/browser";
import { applyTokens, LeaveController } from "@waitron/ui";
import { setLocale } from "@waitron/dashboard-kit";
import type { StationEditor } from "./station-editor.js";
import "./station-editor.js";

class StationEditorLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`<prep-station-editor
        .open=${true}
        .station=${{
          id: "grill",
          name: "Grill",
          colour: "orange",
          active: true,
          showsRestOfOrder: false,
          printMovedSlips: true,
          ticketGrouping: "combined",
          printHeldWork: false,
          waitsForPass: false,
          bumpMode: "line",
          changesAfterSending: "held-or-waiting",
          isDefault: false,
          whenClosedSendsTo: null,
          printerIds: ["epson"],
          warmAfterMinutes: 3,
          overdueAfterMinutes: 5,
          forgottenAfterMinutes: 15,
          readyWarningAfterMinutes: 3,
        }}
        .printers=${[
          { id: "epson", name: "Epson" },
          { id: "star", name: "Star" },
        ]}
        .stations=${[{ id: "bar", name: "Bar", colour: "red" }]}
        .canManagePrinters=${true}
      ></prep-station-editor
      >${this.leave.render({ heading: "Unsaved changes", message: "Discard unsaved changes?", keepLabel: "Keep editing", discardLabel: "Discard changes" })}`;
  }
}
customElements.define("station-editor-leave-test-app", StationEditorLeaveApp);
let app: StationEditorLeaveApp;
beforeEach(() => setLocale("en"));
afterEach(() => {
  app?.remove();
  setLocale("en");
});
async function mount() {
  app = document.createElement("station-editor-leave-test-app") as StationEditorLeaveApp;
  applyTokens(app);
  document.body.append(app);
  await app.updateComplete;
  const el = app.shadowRoot!.querySelector<StationEditor>("prep-station-editor")!;
  await el.updateComplete;
  return el;
}
const nameField = (el: StationEditor) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=stationName]")!;
async function rename(el: StationEditor, value: string) {
  nameField(el).dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  await el.updateComplete;
}
async function pickPrinters(el: StationEditor, values: string[]) {
  el.shadowRoot!.querySelector("wt-combobox[name=printerIds]")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { values } }),
  );
  await el.updateComplete;
}
function modal(el: StationEditor) {
  const modal = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>("wt-modal");
  expect(modal).not.toBeNull();
  return modal!;
}
const save = (el: StationEditor) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "[data-test=save-station-edit]",
  )!;
function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
async function question() {
  await app.updateComplete;
  const q =
    app.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-unsaved-changes"]>(
      "wt-unsaved-changes",
    )!;
  await q.updateComplete;
  return q;
}
async function choose(decision: "keep" | "discard") {
  const q = await question();
  expect(q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${decision}]`)!.click();
  await expect.poll(() => q.open).toBe(false);
}
async function reconnect(el: StationEditor) {
  const parent = el.parentNode!;
  el.remove();
  await el.updateComplete;
  expect(unload()).toBe(false);
  parent.appendChild(el);
  await el.updateComplete;
}

it("asks before closing a changed station; Keep keeps the edit and Discard closes", async () => {
  const el = await mount();
  expect(unload()).toBe(false);
  await rename(el, "Hot grill");
  expect(unload()).toBe(true);
  const close = modal(el).requestClose("escape");
  await choose("keep");
  expect(await close).toBe(false);
  expect(el.open).toBe(true);
  expect(nameField(el).value).toBe("Hot grill");
  const closed = new Promise((resolve) =>
    modal(el).addEventListener("wt-close", resolve, { once: true }),
  );
  const discard = modal(el).requestClose("escape");
  await choose("discard");
  expect(await discard).toBe(true);
  await closed;
  await expect.poll(() => el.open).toBe(false);
  expect(unload()).toBe(false);
});

it("asks when only the printers changed", async () => {
  const el = await mount();
  await pickPrinters(el, ["epson", "star"]);
  expect(unload()).toBe(true);
  const close = modal(el).requestClose("escape");
  await choose("keep");
  expect(await close).toBe(false);
});

it("restoring the opened values makes Save quiet and closes without asking", async () => {
  const el = await mount();
  await rename(el, "Hot grill");
  await rename(el, "Grill");
  expect(save(el).variant).toBe("secondary");
  expect(save(el).disabled).toBe(true);
  expect(unload()).toBe(false);
  expect(await modal(el).requestClose("cancel")).toBe(true);
});

it("asks for an edit made after removal and reconnect", async () => {
  const el = await mount();
  await reconnect(el);
  await rename(el, "Hot grill");
  expect(unload()).toBe(true);
  const close = modal(el).requestClose("escape");
  await choose("keep");
  expect(await close).toBe(false);
});

it("retains an edit made before removal and still asks before discarding it", async () => {
  const el = await mount();
  await rename(el, "Hot grill");
  await reconnect(el);
  expect(nameField(el).value).toBe("Hot grill");
  expect(save(el).variant).toBe("primary");
  expect(save(el).disabled).toBe(false);
  expect(unload()).toBe(true);
  const close = modal(el).requestClose("escape");
  await choose("keep");
  expect(await close).toBe(false);
});

it("busy and disconnected editors refuse a retained close guard", async () => {
  const el = await mount();
  await rename(el, "Hot grill");
  const guard = modal(el).beforeClose!;
  el.busy = true;
  await el.updateComplete;
  expect(await guard("cancel")).toBe(false);
  expect((await question()).open).toBe(false);
  el.busy = false;
  el.remove();
  await el.updateComplete;
  expect(await guard("cancel")).toBe(false);
});

async function setTiming(el: StationEditor, name: string, value: string) {
  el.shadowRoot!.querySelector(`wt-number-stepper[name=${name}]`)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value } }),
  );
  await el.updateComplete;
}

it("asks when only a timing changed", async () => {
  const el = await mount();
  await setTiming(el, "warmAfterMinutes", "4");
  expect(unload()).toBe(true);
  const close = modal(el).requestClose("escape");
  await choose("keep");
  expect(await close).toBe(false);
});

it("keeps a timing edit across removal and reconnect", async () => {
  const el = await mount();
  await setTiming(el, "warmAfterMinutes", "4");
  await reconnect(el);
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      "wt-number-stepper[name=warmAfterMinutes]",
    )!.value,
  ).toBe("4");
  expect(save(el).variant).toBe("primary");
  expect(unload()).toBe(true);
});

async function pickColour(el: StationEditor, colour: string) {
  const picker = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-colour-chooser"]>(
    "wt-colour-chooser[name=colour]",
  )!;
  await picker.updateComplete;
  picker.show();
  await userEvent.click(
    picker.shadowRoot!.querySelector<HTMLElement>(`[role=radio][data-value="${colour}"]`)!,
  );
  await el.updateComplete;
}

it("a changed colour counts as unsaved, and picking the opened colour again does not", async () => {
  const el = await mount();
  await pickColour(el, "teal");
  expect(unload()).toBe(true);
  expect(save(el).variant).toBe("primary");
  expect(save(el).disabled).toBe(false);
  const close = modal(el).requestClose("escape");
  await choose("keep");
  expect(await close).toBe(false);
  await pickColour(el, "orange");
  expect(unload()).toBe(false);
  expect(save(el).variant).toBe("secondary");
  expect(save(el).disabled).toBe(true);
  expect(await modal(el).requestClose("escape")).toBe(true);
});

it("a changed MOVED slips choice asks before closing, and choosing back the opened one does not", async () => {
  const el = await mount();
  const flipMoved = async (checked: boolean) => {
    el.shadowRoot!.querySelector("wt-switch[name=printMovedSlips]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { checked } }),
    );
    await el.updateComplete;
  };
  await flipMoved(false);
  expect(unload()).toBe(true);
  const close = modal(el).requestClose("escape");
  await choose("keep");
  expect(await close).toBe(false);
  await flipMoved(true);
  expect(unload()).toBe(false);
  expect(await modal(el).requestClose("escape")).toBe(true);
});

it("a changed ticket grouping asks before closing, and choosing back the opened one does not", async () => {
  const el = await mount();
  const pickGrouping = async (value: string) => {
    el.shadowRoot!.querySelector("wt-segmented-control[name=ticketGrouping]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value } }),
    );
    await el.updateComplete;
  };
  await pickGrouping("separate");
  expect(unload()).toBe(true);
  const close = modal(el).requestClose("escape");
  await choose("keep");
  expect(await close).toBe(false);
  await pickGrouping("combined");
  expect(unload()).toBe(false);
  expect(await modal(el).requestClose("escape")).toBe(true);
});

it("a changed bump mode asks before closing, and choosing back the opened one does not", async () => {
  const el = await mount();
  const pickBumpMode = async (value: string) => {
    el.shadowRoot!.querySelector("wt-segmented-control[name=bumpMode]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value } }),
    );
    await el.updateComplete;
  };
  await pickBumpMode("ticket");
  expect(unload()).toBe(true);
  const close = modal(el).requestClose("escape");
  await choose("keep");
  expect(await close).toBe(false);
  await pickBumpMode("line");
  expect(unload()).toBe(false);
  expect(await modal(el).requestClose("escape")).toBe(true);
});

it("a changed held printing choice asks before closing, and choosing back the opened one does not", async () => {
  const el = await mount();
  const setHeld = async (checked: boolean) => {
    el.shadowRoot!.querySelector("wt-switch[name=printHeldWork]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { checked } }),
    );
    await el.updateComplete;
  };
  await setHeld(true);
  expect(unload()).toBe(true);
  const close = modal(el).requestClose("escape");
  await choose("keep");
  expect(await close).toBe(false);
  await setHeld(false);
  expect(unload()).toBe(false);
  expect(await modal(el).requestClose("escape")).toBe(true);
});

it("A773 station policy: a changed pass waiting asks before closing, and choosing back the opened one does not", async () => {
  const el = await mount();
  const setWaits = async (checked: boolean) => {
    el.shadowRoot!.querySelector("wt-switch[name=waitsForPass]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { checked } }),
    );
    await el.updateComplete;
  };
  await setWaits(true);
  expect(unload()).toBe(true);
  const close = modal(el).requestClose("escape");
  await choose("keep");
  expect(await close).toBe(false);
  await setWaits(false);
  expect(unload()).toBe(false);
  expect(await modal(el).requestClose("escape")).toBe(true);
});

it("a changed changes after sending choice asks before closing, and choosing back the opened one does not", async () => {
  const el = await mount();
  const pickChanges = async (value: string) => {
    el.shadowRoot!.querySelector("wt-segmented-control[name=changesAfterSending]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value } }),
    );
    await el.updateComplete;
  };
  await pickChanges("never");
  expect(unload()).toBe(true);
  const close = modal(el).requestClose("escape");
  await choose("keep");
  expect(await close).toBe(false);
  await pickChanges("held-or-waiting");
  expect(unload()).toBe(false);
  expect(await modal(el).requestClose("escape")).toBe(true);
});

it("A1510: a changed when-closed choice asks before closing, and choosing back the opened one does not", async () => {
  const el = await mount();
  const pickWhenClosed = async (value: string) => {
    el.shadowRoot!.querySelector("wt-combobox[name=whenClosedSendsTo]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value } }),
    );
    await el.updateComplete;
  };
  await pickWhenClosed("bar");
  expect(unload()).toBe(true);
  const close = modal(el).requestClose("escape");
  await choose("keep");
  expect(await close).toBe(false);
  await pickWhenClosed("");
  expect(unload()).toBe(false);
  expect(await modal(el).requestClose("escape")).toBe(true);
});

it("clears the visited timing error when the coordinator discards the station draft", async () => {
  const el = await mount();
  const field =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>(
      "[name=warmAfterMinutes]",
    )!;
  await setTiming(el, "warmAfterMinutes", "2.5");
  field.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  await el.updateComplete;
  expect(field.error).not.toBe("");

  const decision = app.leave.coordinator.request({
    scopes: "all",
    reason: "navigation",
    proceed: () => undefined,
  });
  await choose("discard");
  await decision;
  await el.updateComplete;
  expect(field.value).toBe("3");

  await setTiming(el, "warmAfterMinutes", "2.5");
  expect(field.error).toBe("");
});
