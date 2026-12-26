import { render } from "lit";
import { afterEach, expect, it } from "vitest";
import { expectNoA11yViolations, mountThemed } from "./a11y-helpers.js";
import { firstReadNotice, firstReadNoticeStyles } from "./first-read-notice.js";
import { cleanup, host } from "./test-helpers.js";

const copy = { waiting: "Still waiting for the box…", retry: "Try again" };
afterEach(cleanup);

it("keeps a pending read's retry outside the status announcement", async () => {
  const view = await mountThemed('<div class="first-content-read"></div>', "light");
  const styles = host.appendChild(document.createElement("style"));
  styles.textContent = firstReadNoticeStyles.cssText;
  render(firstReadNotice("waiting", copy, { whileWaiting: () => {} }), view);
  const message = view.querySelector("[role=status]")!;
  const button = view.querySelector<HTMLElement>("[data-first-read-retry]");

  expect(message.textContent).toBe(copy.waiting);
  expect(view.querySelector("wt-spinner")).not.toBeNull();
  expect(view.querySelector("[data-first-read-failed]")).toBeNull();
  expect(button?.textContent?.trim()).toBe(copy.retry);
  expect(message.contains(button)).toBe(false);
  await expectNoA11yViolations(host);
});
