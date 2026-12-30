import { HoursApi } from "../api/hours.js";
import "./venue-settings-panels.js";
import { LitElement, html } from "lit";
import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { EMPTY_REQUIRED, LeaveController } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { change, click, mountManagerHours, openDay } from "../../test/manager-hours-fixtures.js";
class ManagerHoursLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`<slot></slot
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("manager-hours-leave-app", ManagerHoursLeaveApp);
const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});
async function mount({ editWithShift = false } = {}) {
  setLocale("en-GB");
  const m = await mountManagerHours();
  const { el: app } = await mountWidget<ManagerHoursLeaveApp>("manager-hours-leave-app", {});
  app.append(m.host);
  m.data.hours.people[0]!.hours.pending.items = [];
  const day = await openDay(m.root);
  const edit = page.elementLocator(day.querySelector("[data-edit-day]")!).getByRole("button");
  await edit.click(editWithShift ? { modifiers: ["Shift"] } : undefined);
  const editor = m.root.querySelector("workforce-attendance-correction-dialog")!;
  await expect.poll(() => editor.open).toBe(true);
  await editor.updateComplete;
  const field = editor.shadowRoot!.querySelector("wt-textarea")!;
  await field.updateComplete;
  const native = field.shadowRoot!.querySelector("textarea")!;
  await userEvent.fill(page.elementLocator(native), "Finished the stock count");
  await editor.updateComplete;
  expect(app.leave.coordinator.isDirty()).toBe(true);
  return { ...m, app, editor, native };
}
async function choose(app: ManagerHoursLeaveApp, decision: "keep" | "discard") {
  await expect.poll(() => app.shadowRoot!.querySelector("wt-unsaved-changes")?.open).toBe(true);
  app
    .shadowRoot!.querySelector("wt-unsaved-changes")!
    .dispatchEvent(
      new CustomEvent("wt-unsaved-choice", { detail: { decision }, bubbles: true, composed: true }),
    );
  await app.updateComplete;
}
it("protects a manager Hours proposal on native Escape, page leave and selector changes", async () => {
  const m = await mount({ editWithShift: true });
  await change(m.root, "attendancePerson", "retained");
  const previous = m.root.querySelector<HTMLElement>('[data-step="previous"]')!;
  expect(previous).toHaveProperty("disabled", true);
  previous.click();
  expect(m.editor.managerDay?.view.personId).toBe("worker");
  expect(m.native.value).toBe("Finished the stock count");
  expect(m.reads.some((r) => r.path.includes("date=2025-12-31"))).toBe(false);
  const readsBeforeToday = m.reads.length;
  m.root.querySelector<HTMLElement>('[data-step="today"]')!.click();
  await m.el.updateComplete;
  expect(m.reads.slice(readsBeforeToday).some((r) => r.path.includes("/hours?"))).toBe(false);
  expect(m.editor.managerDay?.view.personId).toBe("worker");
  await userEvent.keyboard("{Escape}");
  await choose(m.app, "keep");
  expect(m.editor.open).toBe(true);
  expect(m.native.value).toBe("Finished the stock count");
  let proceeded = false;
  const leaving = m.app.leave.coordinator.request({
    scopes: "all",
    reason: "navigation",
    proceed: () => {
      proceeded = true;
    },
  });
  await choose(m.app, "keep");
  expect(await leaving).toBe("kept");
  expect(proceeded).toBe(false);
  const closed = new Promise((resolve) =>
    m.editor.addEventListener("correction-cancel", resolve, { once: true }),
  );
  await userEvent.keyboard("{Escape}");
  await choose(m.app, "discard");
  await closed;
  await m.editor.updateComplete;
  expect(m.editor.open).toBe(false);
  expect(m.app.leave.coordinator.isDirty()).toBe(false);
});
it("commits a saved manager proposal before a failed Hours refresh, with no remaining leave warning", async () => {
  const m = await mount();
  await change(m.editor.shadowRoot!, "attendanceTime0", "19:30");
  m.fail();
  await click(m.editor.shadowRoot!, "[data-save]");
  await expect.poll(() => m.editor.open).toBe(false);
  await expect
    .poll(() => m.root.querySelector("[data-read-error] [data-first-read-retry]"))
    .toBeTruthy();
  expect(m.root.querySelector("workforce-hours-day-dialog")).toBeNull();
  expect(m.root.querySelector(".list-refusal wt-banner")).toBeNull();
  expect(m.app.leave.coordinator.isDirty()).toBe(false);
});
it("retains the manager draft and baseline across a language change", async () => {
  const m = await mount();
  setLocale("es-ES");
  await m.editor.updateComplete;
  expect(m.native.value).toBe("Finished the stock count");
  expect(m.app.leave.coordinator.isDirty()).toBe(true);
  await expect
    .poll(() => m.editor.shadowRoot!.querySelector("[data-save]")!.textContent)
    .toContain("Guardar y enviar a");
  expect(m.editor.shadowRoot!.querySelector("wt-top-bar")!.backLabel).toBe("Horas");
});

async function staffHours(monthly = true) {
  setLocale("en-GB");
  const graceWrites: number[] = [];
  let graceDays = 3;
  const api = new HoursApi(async <T>(_path: string, method: string, body?: unknown) => {
    if (method === "POST") {
      graceDays = (body as { graceDays: number }).graceDays;
      graceWrites.push(graceDays);
      return undefined as T;
    }
    return (monthly ? { graceDays, holidayCoverageComplete: true } : null) as T;
  });
  const { el: app } = await mountWidget<ManagerHoursLeaveApp>("manager-hours-leave-app", {});
  const el = document.createElement("dashboard-venue-staff-hours-panel");
  el.api = api;
  app.append(el);
  await expect.poll(() => (monthly ? !!el.shadowRoot?.querySelector("dd") : el.hidden)).toBe(true);
  const root = el.shadowRoot!;
  if (monthly) await click(root, "[data-test=edit]");
  return { el, root, app, graceWrites };
}

it("hides Staff hours for weekly venues", async () => {
  const m = await staffHours(false);
  expect(m.root.querySelector(".settings-card")).toBeNull();
});

it("saves a changed whole number of working days in Venue settings", async () => {
  const m = await staffHours();
  const save = () => m.root.querySelector("[data-save-close-grace]")!;
  expect(save()).toHaveProperty("disabled", true);
  await change(m.root, "closeGraceDays", "15");
  const days = m.root.querySelector("wt-number-stepper")!;
  days.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  await m.el.updateComplete;
  expect(days.error).toBe("Enter a whole number from 0 to 10.");
  await change(m.root, "closeGraceDays", "");
  await m.el.updateComplete;
  expect(save()).toHaveProperty("disabled", false);
  await click(m.root, "[data-save-close-grace]");
  await expect.poll(() => m.root.activeElement).toBe(m.root.querySelector("[name=closeGraceDays]"));
  expect(m.root.querySelector("wt-number-stepper")!.error).toBe(EMPTY_REQUIRED);
  expect(save()).toHaveProperty("disabled", true);
  expect(m.graceWrites).toEqual([]);
  await change(m.root, "closeGraceDays", "1.5");
  await m.el.updateComplete;
  expect(save()).toHaveProperty("disabled", true);
  const field =
    m.root.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>('[name="closeGraceDays"]')!;
  expect(field.error).not.toBe("");
  expect(field.error).not.toBe(EMPTY_REQUIRED);
  expect(save().closest("wt-form-actions")?.error).toBe("");
  expect(field.shadowRoot?.querySelector('[part="unit"]')?.textContent?.trim()).toBe("days");
  await change(m.root, "closeGraceDays", "1");
  await m.el.updateComplete;
  expect(field.unit).toBe("day");
  await change(m.root, "closeGraceDays", "0");
  await m.el.updateComplete;
  expect(save()).toHaveProperty("disabled", false);
  await click(m.root, "[data-save-close-grace]");
  await expect.poll(() => m.graceWrites).toEqual([0]);
  await expect.poll(() => m.root.querySelector("dd")?.textContent?.trim()).toBe("0 days");
  expect(save()).toBeNull();
});

it("keeps an edited monthly grace on cancelled leave and restores it on discard", async () => {
  const m = await staffHours();
  const { app } = m;
  const field = m.root.querySelector<HTMLElement>('[name="closeGraceDays"]')!;
  const input = field.shadowRoot!.querySelector("input")!;
  await userEvent.fill(page.elementLocator(input), "5");
  expect(app.leave.coordinator.isDirty()).toBe(true);

  const leave = () =>
    app.leave.coordinator.request({
      scopes: "all",
      reason: "navigation",
      proceed() {},
    });
  const first = leave();
  await choose(app, "keep");
  expect(await first).toBe("kept");
  expect(input.value).toBe("5");

  const second = leave();
  await choose(app, "discard");
  expect(await second).toBe("proceeded");
  await expect.poll(() => m.root.querySelector("dd")?.textContent?.trim()).toBe("3 days");
  expect(m.root.querySelector("wt-number-stepper")).toBeNull();
  expect(app.leave.coordinator.isDirty()).toBe(false);
  expect(m.graceWrites).toEqual([]);
});
