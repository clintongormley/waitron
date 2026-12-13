import { afterEach, describe, it } from "vitest";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import { cleanup, host } from "../test-helpers.js";
import type { BoxTimeView, WtBoxTimeDialog } from "./wt-box-time-dialog.js";
import "./wt-box-time-dialog.js";

afterEach(cleanup);

const agrees = { kind: "ask", boxAt: 0, deviceAt: 0, differs: false } as const;
const differs = { ...agrees, boxAt: 45_000, differs: true };
const states: [string, BoxTimeView][] = [
  ["reading the time", { kind: "loading" }],
  ["asking Yes or No", agrees],
  ["asking which clock is right", differs],
  ["correcting this device", { ...differs, correcting: true, checkAgain: true }],
  ["sending a time", { ...differs, sending: "device" }],
  [
    "showing a refusal",
    { kind: "refused", text: "The box could not check its time.", checkAgain: true },
  ],
  ["showing confirmation", { kind: "done", text: "The box's time is confirmed." }],
];

describe.each(["light", "dark"] as const)("Check the time (%s)", (theme) => {
  it.each(states)("has no accessibility violations when %s", async (_, view) => {
    const dialog = (await mountThemed(
      "<wt-box-time-dialog open required seconds></wt-box-time-dialog>",
      theme,
    )) as WtBoxTimeDialog;
    dialog.view = view;
    await dialog.updateComplete;
    await dialog.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
    await expectNoA11yViolations(host);
  });
});
