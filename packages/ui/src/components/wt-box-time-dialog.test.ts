import { afterEach, expect, it } from "vitest";
import { cleanup, mount } from "../test-helpers.js";
import type { BoxTimeAction, BoxTimeView, WtBoxTimeDialog } from "./wt-box-time-dialog.js";
import "./wt-box-time-dialog.js";

afterEach(cleanup);

it("uses the theme's medium weight and spacing for both clock readings", async () => {
  const dialog = (await mount("<wt-box-time-dialog open></wt-box-time-dialog>")) as WtBoxTimeDialog;
  dialog.view = { kind: "ask", boxAt: 0, deviceAt: 0, differs: false };
  dialog.style.setProperty("--wt-font-weight-medium", "650");
  dialog.style.setProperty("--wt-space-3", "29px");
  await dialog.updateComplete;
  const readings = dialog.shadowRoot!.querySelectorAll("dd");
  expect(readings).toHaveLength(2);
  for (const reading of readings) {
    expect(getComputedStyle(reading).fontWeight).toBe("650");
    expect(getComputedStyle(reading.parentElement!).columnGap).toBe("29px");
  }
});

const agreeing = { kind: "ask", boxAt: 0, deviceAt: 0, differs: false } as const;
const differing = { ...agreeing, boxAt: 45_000, differs: true };

it("offers the current answers and emits the chosen action", async () => {
  const dialog = (await mount("<wt-box-time-dialog open></wt-box-time-dialog>")) as WtBoxTimeDialog;
  const answers: BoxTimeAction[] = [];
  dialog.addEventListener("wt-box-time-action", (event) => {
    answers.push((event as CustomEvent<{ action: BoxTimeAction }>).detail.action);
  });
  const cases: { view: BoxTimeView; buttons: string[]; actions: BoxTimeAction[] }[] = [
    { view: agreeing, buttons: ["Close", "No", "Yes"], actions: ["close", "correct", "yes"] },
    {
      view: differing,
      buttons: ["Close", "The box", "This device", "Both times are wrong"],
      actions: ["close", "correct", "device", "correct"],
    },
    {
      view: { ...differing, keepOffered: true },
      buttons: ["Close", "The box", "This device", "Both times are wrong"],
      actions: ["close", "server", "device", "correct"],
    },
  ];
  for (const { view, buttons, actions } of cases) {
    dialog.view = view;
    await dialog.updateComplete;
    const controls = Array.from(dialog.shadowRoot!.querySelectorAll("wt-button"));
    expect(controls.map((control) => control.textContent?.trim())).toEqual(buttons);
    for (const control of controls) control.click();
    expect(answers.splice(0)).toEqual(actions);
  }
});

it("does not offer Close for a required clock check", async () => {
  const dialog = (await mount(
    "<wt-box-time-dialog open required></wt-box-time-dialog>",
  )) as WtBoxTimeDialog;
  dialog.view = differing;
  await dialog.updateComplete;
  expect(dialog.shadowRoot!.querySelector('[data-box-time="close"]')).toBeNull();
  const window = dialog.shadowRoot!.querySelector("wt-dialog")!;
  expect(window.dismissible).toBe(false);
  expect(window.dismissOnBackdrop).toBe(false);
});
