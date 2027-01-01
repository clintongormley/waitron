import { LitElement } from "lit";
import { LeaveController } from "@waitron/ui";
import { createRequest } from "@waitron/dashboard-kit";
import { page } from "vitest/browser";
import { expect, test, vi } from "vitest";
import { bookingHours } from "./booking-paint.js";
import "./booking-painter.js";

class CalendarApp extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return this.leave.render({
      heading: "Unsaved changes",
      message: "Discard changes?",
      keepLabel: "Keep editing",
      discardLabel: "Discard",
    });
  }
}
customElements.define("booking-leave-app", CalendarApp);

async function mount() {
  await page.viewport(1280, 900);
  const app = new CalendarApp();
  document.body.append(app);
  await app.updateComplete;
  const editor = document.createElement("booking-painter");
  editor.model = {
    heading: "Winter",
    departmentName: "Hall",
    target: "winter",
    cutover: "05:00",
    hours: bookingHours(createRequest({}), "hall", "season", "winter"),
    columns: [{ key: "1", label: "Monday" }],
    periods: [],
    underlay: new Map(),
    profiles: [
      {
        id: "lunch",
        name: "Lunch",
        colour: "green",
        arrivals: { kind: "sittings", times: ["13:00"] },
      },
    ],
    source: [{ weekday: 1, blocks: [{ profileId: "lunch", startsAt: "12:00", endsAt: "15:00" }] }],
  };
  app.shadowRoot!.append(editor);
  await editor.updateComplete;
  const grid = editor.shadowRoot!.querySelector("paint-grid")!;
  await grid.updateComplete;
  return { app, editor, grid };
}

test("leaving a changed week asks first, keeps the edit on Stay and restores saved hours on Discard", async ({
  onTestFinished,
}) => {
  const { app, editor, grid } = await mount();
  onTestFinished(() => app.remove());
  grid.shadowRoot!.querySelector<HTMLElement>("wt-button[icon=menu-clear]")!.click();
  await editor.updateComplete;
  expect(grid.days.get("1")).toEqual([]);
  const proceed = vi.fn();
  const leave = () =>
    app.leave.coordinator.request({ reason: "navigation", scopes: "all", proceed });
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  for (const choice of ["keep", "discard"]) {
    const result = leave();
    await expect.poll(() => question.open).toBe(true);
    expect(proceed).not.toHaveBeenCalled();
    await question.updateComplete;
    question.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${choice}]`)!.click();
    expect(await result).toBe(choice === "keep" ? "kept" : "proceeded");
    await editor.updateComplete;
    if (choice === "keep") expect(grid.days.get("1")).toEqual([]);
  }
  expect(proceed).toHaveBeenCalledOnce();
  expect(grid.days.get("1")).toEqual([{ periodId: "lunch", startsAt: "12:00", endsAt: "15:00" }]);
});

test("unsaved hours still ask before the page closes after the editor moves in the page", async ({
  onTestFinished,
}) => {
  const { app, editor, grid } = await mount();
  onTestFinished(() => app.remove());
  grid.shadowRoot!.querySelector<HTMLElement>("wt-button[icon=menu-clear]")!.click();
  await editor.updateComplete;
  app.shadowRoot!.append(document.createElement("div"));
  app.shadowRoot!.lastElementChild!.append(editor);
  await editor.updateComplete;
  const closing = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(closing);
  expect(closing.defaultPrevented).toBe(true);
  expect(grid.days.get("1")).toEqual([]);
});
