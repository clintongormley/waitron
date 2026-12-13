import { afterEach, expect, it } from "vitest";
import { cleanup, mount } from "../test-helpers.js";
import type { WtBoxTimeDialog } from "./wt-box-time-dialog.js";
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
