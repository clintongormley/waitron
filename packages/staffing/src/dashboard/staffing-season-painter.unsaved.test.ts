import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LitElement, html } from "lit";
import { page, userEvent } from "vitest/browser";
import { applyTokens, LeaveController, registerIcons } from "@waitron/ui";
import { setLocale } from "@waitron/dashboard-kit";
import type { StaffingBlock } from "../slots.js";
import type { StaffingGrid } from "./staffing-grid.js";
import type { StaffingSeasonPainter } from "./staffing-season-painter.js";
import { headChef, seasonApi } from "../testing/season-staffing-fixture.js";
import "./staffing-season-painter.js";
import { STAFFING_STRINGS } from "./strings.js";
import { useStaffingGrid } from "../testing/season-staffing-fixture.js";

useStaffingGrid();
registerIcons({ close: "M3 3l10 10M13 3L3 13" });

class PainterApp extends LitElement {
  readonly leave = new LeaveController(this);
  readonly api = seasonApi().api;
  readonly open = vi.fn();
  override render() {
    return html`<staffing-season-painter
        .api=${this.api}
        .open=${this.open}
        seasonId="winter"
        month="2026-12"
      ></staffing-season-painter
      >${this.leave.render({ heading: "Unsaved changes", message: "Discard unsaved changes?", keepLabel: "Keep editing", discardLabel: "Discard changes" })}`;
  }
}
customElements.define("staffing-season-painter-leave-app", PainterApp);

let app: PainterApp;
beforeEach(() => setLocale("en"));
afterEach(() => {
  app?.remove();
  setLocale("en");
});
async function settle(el: StaffingSeasonPainter) {
  for (let i = 0; i < 4; i++) {
    await el.updateComplete;
    await new Promise((resolve) => setTimeout(resolve));
  }
}
async function mount() {
  app = document.createElement("staffing-season-painter-leave-app") as PainterApp;
  applyTokens(app);
  document.body.append(app);
  await app.updateComplete;
  const painter = app.shadowRoot!.querySelector<StaffingSeasonPainter>("staffing-season-painter")!;
  await settle(painter);
  return painter;
}
const question = () =>
  app.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-unsaved-changes"]>("wt-unsaved-changes")!;
async function choose(decision: "keep" | "discard") {
  await app.updateComplete;
  await expect.poll(() => question().open).toBe(true);
  await question().updateComplete;
  question().shadowRoot!.querySelector<HTMLElement>(`[data-choice=${decision}]`)!.click();
  await expect.poll(() => question().open).toBe(false);
}
const frame = (painter: StaffingSeasonPainter) =>
  painter.shadowRoot!.querySelector<HTMLElementTagNameMap["painter-frame"]>("painter-frame")!;
/** The frame sends painter-close from wt-modal's wt-close, which the browser fires on the next
 *  rendered frame, so a test waits for it rather than for a timer. */
function closed(painter: StaffingSeasonPainter) {
  return new Promise<void>((resolve) =>
    frame(painter).addEventListener("painter-close", () => resolve(), { once: true }),
  );
}
const grid = (painter: StaffingSeasonPainter) =>
  painter.shadowRoot!.querySelector<StaffingGrid>("staffing-grid")!;
const frameButton = (painter: StaffingSeasonPainter, test: string) =>
  frame(painter).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    `[data-test=${test}]`,
  )!;
const dinner: StaffingBlock = {
  staffRoleId: "sc",
  headcount: 1,
  startsAt: "19:00",
  endsAt: "23:00",
};
async function paint(painter: StaffingSeasonPainter, key: string, blocks: StaffingBlock[]) {
  grid(painter).dispatchEvent(
    new CustomEvent("staffing-change", { detail: { key, blocks }, bubbles: true, composed: true }),
  );
  await settle(painter);
}
function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

it("keeps Staffing selected and its draft when the leave question is declined", async () => {
  const painter = await mount();
  painter.open = () => {
    void app.leave.coordinator.request({ scopes: "all", reason: "navigation", proceed: app.open });
  };
  await paint(painter, "3", [dinner]);
  await page.getByRole("radio", { name: "Opening hours", exact: true }).click();
  await choose("keep");
  expect(painter.shadowRoot!.querySelector("wt-segmented-control")!.value).toBe("staffing");
  expect(grid(painter).days.get("3")).toEqual([dinner]);
  expect(app.open).not.toHaveBeenCalled();
});

it("keeps Save quiet until a day changes, and quiet again once the change is undone", async () => {
  const painter = await mount();
  expect(frameButton(painter, "save").disabled).toBe(true);
  expect(frameButton(painter, "save").variant).toBe("secondary");
  await paint(painter, "3", [dinner]);
  expect(frameButton(painter, "save").disabled).toBe(false);
  expect(frameButton(painter, "save").variant).toBe("primary");
  expect(unload()).toBe(true);
  await paint(painter, "3", []);
  expect(frameButton(painter, "save").disabled).toBe(true);
  expect(unload()).toBe(false);
});

it.each(["dismiss"])(
  "%s with edits asks first: Keep stays, Discard returns to the month",
  async (button) => {
    const painter = await mount();
    await paint(painter, "2", []);
    frameButton(painter, button).click();
    await choose("keep");
    expect(frame(painter).open).toBe(true);
    expect(grid(painter).days.get("2")).toEqual([]);
    expect(app.open).not.toHaveBeenCalled();
    const close = closed(painter);
    frameButton(painter, button).click();
    await choose("discard");
    await close;
    await expect.poll(() => app.open.mock.calls.length).toBe(1);
    expect(app.open).toHaveBeenCalledWith("staffing", { month: "2026-12" }, { replace: true });
    expect(grid(painter).days.get("2")).toEqual([headChef]);
  },
);

it("closes without asking when nothing changed", async () => {
  const painter = await mount();
  const close = closed(painter);
  frameButton(painter, "cancel").click();
  await close;
  await expect.poll(() => app.open.mock.calls.length).toBe(1);
  expect(question().open).toBe(false);
});

it("an edit kept while the painter is taken off the page and put back still asks before leaving", async () => {
  const painter = await mount();
  await paint(painter, "3", [dinner]);
  const parent = painter.parentNode!;
  painter.remove();
  expect(unload()).toBe(false);
  parent.insertBefore(painter, parent.firstChild);
  await settle(painter);
  expect(unload()).toBe(true);
  const request = app.leave.coordinator.request({
    scopes: "all",
    reason: "navigation",
    proceed() {},
  });
  await choose("keep");
  expect(await request).toBe("kept");
  expect(grid(painter).days.get("3")).toEqual([dinner]);
});

it("an edit kept while the painter is put back in a later task still asks before leaving", async () => {
  const painter = await mount();
  await paint(painter, "3", [dinner]);
  const parent = painter.parentNode!;
  painter.remove();
  await new Promise((resolve) => setTimeout(resolve, 20));
  parent.insertBefore(painter, parent.firstChild);
  await settle(painter);
  expect(unload()).toBe(true);
});

const editor = (painter: StaffingSeasonPainter) => painter.shadowRoot!.querySelector("wt-modal")!;
/** Clicks the head chef's block on Tuesday, which opens the grid's block editor on it. */
async function openEditor(painter: StaffingSeasonPainter) {
  const block = grid(painter).shadowRoot!.querySelector<HTMLElement>(
    '.day[data-column="2"] button.block[data-index="0"]',
  )!;
  await userEvent.click(block);
  await settle(painter);
  expect(editor(painter).open).toBe(true);
}
async function addOne(painter: StaffingSeasonPainter) {
  editor(painter)
    .querySelector<HTMLElementTagNameMap["wt-number-stepper"]>("wt-number-stepper")!
    .shadowRoot!.querySelector<HTMLButtonElement>('button[data-step="1"]')!
    .click();
  await settle(painter);
}

it("the block editor protects its own changes while the week stays clean", async () => {
  const painter = await mount();
  await openEditor(painter);
  await addOne(painter);
  expect(frameButton(painter, "save").disabled).toBe(true);
  expect(unload()).toBe(true);
  const leaving = editor(painter).requestClose("escape");
  await choose("keep");
  expect(await leaving).toBe(false);
  expect(editor(painter).open).toBe(true);
  expect(app.open).not.toHaveBeenCalled();
});

it("the block editor's Save becomes a painter edit that asks before leaving", async () => {
  const painter = await mount();
  await openEditor(painter);
  await addOne(painter);
  editor(painter).querySelector<HTMLElement>('[data-test="apply-hours"]')!.click();
  await settle(painter);
  expect(grid(painter).days.get("2")).toEqual([{ ...headChef, headcount: 2 }]);
  expect(frameButton(painter, "save").variant).toBe("primary");
  expect(frameButton(painter, "save").disabled).toBe(false);
  expect(unload()).toBe(true);
});

it.each(["escape", "cancel"] as const)(
  "discarding a move in the block window with %s leaves the week clean",
  async (reason) => {
    const painter = await mount();
    grid(painter).shadowRoot!.querySelector<HTMLElement>("button.block")!.click();
    await settle(painter);
    const modal = painter.shadowRoot!.querySelector("wt-modal");
    expect(modal?.open).toBe(true);
    modal!
      .querySelector("[name=area]")!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "station:st-kitchen" } }));
    await settle(painter);
    expect(unload()).toBe(true);
    const done = new Promise<void>((resolve) =>
      modal!.addEventListener("wt-close", () => resolve(), { once: true }),
    );
    const leaving = modal!.requestClose(reason);
    if (reason === "escape") await choose("discard");
    expect(await leaving).toBe(true);
    await done;
    expect(unload()).toBe(false);
    expect(grid(painter).days.get("2")).toEqual([headChef]);
  },
);

it("Enter opens a block and saves a changed count back to the focused block", async () => {
  const painter = await mount();
  const root = grid(painter).shadowRoot!;
  const block = root.querySelector<HTMLElement>('.day[data-column="2"] button.block')!;
  block.focus();
  await userEvent.keyboard("{Enter}");
  await settle(painter);
  const input = editor(painter)
    .querySelector("wt-number-stepper")!
    .shadowRoot!.querySelector("input")!;
  input.focus();
  await userEvent.keyboard("{Enter}");
  expect(editor(painter).open).toBe(true);
  await addOne(painter);
  input.focus();
  await userEvent.keyboard("{Enter}");
  await settle(painter);
  expect(grid(painter).days.get("2")).toEqual([{ ...headChef, headcount: 2 }]);
  expect(editor(painter)).toBeNull();
  expect(root.activeElement).toBe(block);
});

it("Delete on an editor button removes the block, while editing fields leaves it alone", async () => {
  const painter = await mount();
  await openEditor(painter);
  const modal = editor(painter);
  const role = modal.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=staff-role]")!;
  role.focus();
  await userEvent.keyboard("{Backspace}");
  modal.querySelector("wt-number-stepper")!.shadowRoot!.querySelector("input")!.focus();
  await userEvent.keyboard("{Delete}");
  await userEvent.click(role);
  await userEvent.keyboard("{Backspace}{Escape}");
  await settle(painter);
  expect(role.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
  expect(editor(painter)).toBe(modal);
  expect(grid(painter).days.get("2")).toEqual([headChef]);
  modal.querySelector<HTMLElement>("[data-test=delete-hours]")!.focus();
  await userEvent.keyboard("{Delete}");
  await settle(painter);
  expect(grid(painter).days.get("2")).toEqual([]);
  expect(editor(painter)).toBeNull();
});

it("filters roles, stages both changes and restores focus on Escape", async () => {
  const painter = await mount();
  await openEditor(painter);
  const modal = editor(painter);
  const role = modal.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=staff-role]")!;
  const save = modal.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=apply-hours]")!;
  const state = () => [save.disabled, save.variant];
  expect(state()).toEqual([true, "secondary"]);
  save.click();
  await settle(painter);
  expect(editor(painter)).toBe(modal);
  await userEvent.click(role);
  await userEvent.keyboard("sous");
  await role.updateComplete;
  const rows = [...role.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')];
  expect(rows.map((row) => row.textContent!.trim())).toContain("Sous chef");
  expect(rows.map((row) => row.textContent!.trim())).not.toContain("Head chef");
  await userEvent.click(rows.find((row) => row.textContent!.trim() === "Sous chef")!);
  await settle(painter);
  expect(state()).toEqual([false, "primary"]);
  await addOne(painter);
  expect(grid(painter).days.get("2")).toEqual([headChef]);
  save.click();
  await settle(painter);
  expect(grid(painter).days.get("2")).toEqual([{ ...headChef, staffRoleId: "sc", headcount: 2 }]);
  await openEditor(painter);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => editor(painter)).toBeNull();
  const root = grid(painter).shadowRoot!;
  expect(root.activeElement).toBe(root.querySelector("button.block"));
});

it("keeps How many within 1 to 50 and restores the last count for other text", async () => {
  const painter = await mount();
  await openEditor(painter);
  const modal = editor(painter);
  const count = modal.querySelector("wt-number-stepper")!;
  const save = modal.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=apply-hours]")!;
  for (const [value, expected] of [
    ["0", 1],
    ["51", 50],
    ["2.5", 50],
    ["", 50],
    ["1", 1],
  ] as const) {
    const input = count.shadowRoot!.querySelector("input")!;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await settle(painter);
    if (value === "") {
      input.dispatchEvent(
        new FocusEvent("focusout", { bubbles: true, composed: true, relatedTarget: modal }),
      );
      await count.updateComplete;
    }
    expect(input.value, value).toBe(String(expected));
    expect(save.disabled).toBe(expected === 1);
  }
  expect(grid(painter).days.get("2")).toEqual([headChef]);
});

it("shows Spanish role search, count and actions with space between Delete and Save", async () => {
  setLocale("es");
  const painter = await mount();
  await openEditor(painter);
  const modal = editor(painter);
  const role = modal.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=staff-role]")!;
  const es = STAFFING_STRINGS.es;
  expect(role.label).toBe(es["staffing.grid.staff_role"]);
  expect(modal.querySelector("wt-number-stepper")!.label).toBe(es["staffing.grid.how_many"]);
  const buttons = [...modal.querySelectorAll("wt-form-actions wt-button")];
  expect(buttons.map((b) => b.textContent!.trim())).toEqual(["Cancelar", "Eliminar", "Guardar"]);
  expect(
    buttons[2]!.getBoundingClientRect().left - buttons[1]!.getBoundingClientRect().right,
  ).toBeGreaterThanOrEqual(12);
  await userEvent.click(role);
  const search = role.shadowRoot!.querySelector<HTMLInputElement>("input.search")!;
  expect(search.placeholder).toBe(es["staffing.role.search"]);
  await userEvent.keyboard("zzz");
  await role.updateComplete;
  expect(role.shadowRoot!.textContent).toContain(es["staffing.role.no_results"]);
});

it("saves a note alone, overrides cleanup with None and restores the lunch closing time", async () => {
  const painter = await mount();
  const field = (name: string) =>
    editor(painter).querySelector<HTMLElementTagNameMap["wt-combobox"]>(`[name=${name}]`)!;
  const change = async (name: string, value: string) => {
    field(name).dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    await settle(painter);
  };
  const save = async () => {
    editor(painter).querySelector<HTMLElement>('[data-test="apply-hours"]')!.click();
    await settle(painter);
    return grid(painter).days.get("2");
  };
  await openEditor(painter);
  expect(field("cleanupMinutes")?.options[0]).toMatchObject({
    inherited: true,
    value: "",
    valueLabel: "Last 30 min",
  });
  const apply = () =>
    editor(painter).querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="apply-hours"]')!;
  await change("cleanupNote", "Wash pans");
  await change("cleanupNote", "");
  expect(apply().disabled).toBe(true);
  await change("cleanupNote", "   ");
  expect(apply().disabled).toBe(true);
  await change("cleanupNote", "Wash pans");
  const noted = { ...headChef, cleanupNote: "Wash pans" };
  expect(await save()).toEqual([noted]);

  await openEditor(painter);
  await change("cleanupNote", "");
  expect(await save()).toEqual([headChef]);
  await openEditor(painter);
  await change("cleanupNote", "Wash pans");
  expect(await save()).toEqual([noted]);

  await openEditor(painter);
  await change("cleanupMinutes", "0");
  expect(field("cleanupNote").disabled).toBe(true);
  expect(await save()).toEqual([{ ...headChef, cleanupMinutes: 0 }]);

  await openEditor(painter);
  expect(field("cleanupMinutes").value).toBe("0");
  await change("cleanupMinutes", "");
  expect(field("cleanupNote").disabled).toBe(false);
  expect(field("cleanupNote").value).toBe("");
  expect(await save()).toEqual([headChef]);
});

it("keeps a setup note while the inherited opening leaves no setup time", async () => {
  const painter = await mount();
  const block = { ...headChef, startsAt: "12:00", setupNote: "Set tables" };
  await paint(painter, "2", [block]);
  await openEditor(painter);
  expect(
    editor(painter).querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[name=setupNote]")!
      .disabled,
  ).toBe(true);
  editor(painter)
    .querySelector("wt-input[name=cleanupNote]")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Wash pans" } }));
  await settle(painter);
  editor(painter).querySelector<HTMLElement>('[data-test="apply-hours"]')!.click();
  await settle(painter);
  expect(grid(painter).days.get("2")).toEqual([{ ...block, cleanupNote: "Wash pans" }]);
});

it("keeps a block open when the two lengths together exceed its hours", async () => {
  const painter = await mount();
  await openEditor(painter);
  for (const name of ["setupMinutes", "cleanupMinutes"]) {
    const field = editor(painter).querySelector(`[name=${name}]`);
    expect(field).toBeTruthy();
    field!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "240" } }));
    await settle(painter);
  }
  expect(
    editor(painter).querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="apply-hours"]')!
      .disabled,
  ).toBe(true);
});

it("applies a painted block note on Enter", async () => {
  const painter = await mount();
  await openEditor(painter);
  const note = editor(painter).querySelector("wt-input[name=cleanupNote]")!;
  note.shadowRoot!.querySelector("input")!.focus();
  await userEvent.keyboard("Wash pans{Enter}");
  await settle(painter);
  expect(grid(painter).days.get("2")).toEqual([{ ...headChef, cleanupNote: "Wash pans" }]);
});
