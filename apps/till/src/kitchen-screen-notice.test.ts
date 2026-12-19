import { afterEach, expect, it } from "vitest";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { TillKitchenScreenNotice } from "./kitchen-screen-notice.js";
afterEach(cleanupWidgets);

it("shows the missing board notice without a station picker", async () => {
  const { el } = await mountWidget<TillKitchenScreenNotice>("till-kitchen-screen-notice", {
    notice: { kind: "none" },
  });
  expect(el.querySelector(".kitchen-screen-message")?.textContent?.trim()).toBeTruthy();
  expect(el.querySelector("[data-choose-again]")).toBeNull();
});
