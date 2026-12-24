import { expect, test, afterEach } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, mount } from "../test-helpers.js";
import "./wt-disclosure.js";
import "./wt-row-actions.js";

afterEach(cleanup);

test("in a menu the heading keeps it open and focused, and a section action closes it", async () => {
  const menu = await mount(`
    <wt-row-actions label="Options">
      <wt-disclosure heading="Testing">
        <button type="button">Choose station</button>
      </wt-disclosure>
    </wt-row-actions>`);
  const disclosure = menu.querySelector("wt-disclosure")!;
  const heading = disclosure.shadowRoot!.querySelector("button")!;
  const popup = menu.shadowRoot!.querySelector("[popover]")!;

  await userEvent.click(menu.shadowRoot!.querySelector("button")!);
  expect(popup.matches(":popover-open")).toBe(true);
  await userEvent.click(heading);
  expect(disclosure.open).toBe(true);
  expect(popup.matches(":popover-open")).toBe(true);
  expect(disclosure.shadowRoot!.activeElement).toBe(heading);
  await disclosure.whenSettled();
  await userEvent.click(disclosure.querySelector("button")!);
  expect(popup.matches(":popover-open")).toBe(false);
});
