import { render } from "lit";
import { afterEach, expect, test } from "vitest";
import { pageToast, syncPageToast } from "./page-toast.js";
import { cleanup, mount } from "./test-helpers.js";

afterEach(cleanup);

test("announces the page confirmation after opening and dismisses it on Close", async () => {
  const box = await mount("<div></div>");
  function show(open: boolean) {
    render(
      pageToast(open, "Saved", () => show(false), "Close"),
      box,
    );
    syncPageToast(box.querySelector("wt-toast"));
  }
  show(true);
  const toast = box.querySelector("wt-toast")!;
  await toast.updateComplete;
  const announcement = () => toast.shadowRoot!.querySelector('[role="status"]')!.textContent;
  expect(toast.matches(":popover-open")).toBe(true);
  expect(announcement()).toBe("");
  await expect.poll(announcement).toContain("Saved");
  toast.shadowRoot!.querySelector<HTMLElement>(".close")!.click();
  expect(toast.matches(":popover-open")).toBe(false);
});
