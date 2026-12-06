import { render } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { expectNoA11yViolations, mountThemed } from "./a11y-helpers.js";
import { emptyReadMessage, emptyReadMessageStyles } from "./empty-read-message.js";
import { firstReadNotice, firstReadNoticeStyles, listReadShapes } from "./first-read-notice.js";
import { cleanup, host } from "./test-helpers.js";

const copy = { waiting: "Still waiting for the box…", retry: "Try again" };
afterEach(cleanup);

it.each(["light", "dark"] as const)(
  "keeps read feedback and the retry accessible in %s",
  async (theme) => {
    const view = await mountThemed('<div class="first-content-read"></div>', theme);
    const styles = host.appendChild(document.createElement("style"));
    styles.textContent = firstReadNoticeStyles.cssText + emptyReadMessageStyles.cssText;

    render([listReadShapes(), firstReadNotice("waiting", copy)], view);
    expect(view.querySelector("[role=status]")?.textContent).toBe(copy.waiting);
    expect(view.querySelector("[role=status] wt-spinner")).toBeNull();
    await expectNoA11yViolations(host);

    render(
      firstReadNotice({ failed: "Could not load plans." }, copy, () => {}, true),
      view,
    );
    expect(view.querySelector("[role=alert]")?.textContent?.trim()).toBe("Could not load plans.");
    expect(view.querySelector("[role=alert] wt-button")).toBeNull();
    await expectNoA11yViolations(host);

    render(
      firstReadNotice({ failed: "Could not load plans." }, copy, () => {}, true, true),
      view,
    );
    expect(view.querySelector("[data-first-read-retry]")?.hasAttribute("loading")).toBe(true);
    await expectNoA11yViolations(host);

    render(emptyReadMessage("No plans yet."), view);
    expect(view.querySelector("[role=status]")?.textContent).toBe("No plans yet.");
    await expectNoA11yViolations(host);
  },
);

it("lets staff retry a pending read from its waiting notice", async () => {
  const view = await mountThemed('<div class="first-content-read"></div>', "light");
  const styles = host.appendChild(document.createElement("style"));
  styles.textContent = firstReadNoticeStyles.cssText;
  const retry = vi.fn();

  render(firstReadNotice("waiting", copy, retry), view);
  const message = view.querySelector("[role=status]")!;
  const button = view.querySelector<HTMLElement>("[data-first-read-retry]");

  expect(message.textContent).toBe(copy.waiting);
  expect(view.querySelector("wt-spinner")).not.toBeNull();
  expect(view.querySelector("[data-first-read-failed]")).toBeNull();
  expect(button?.textContent?.trim()).toBe(copy.retry);
  expect(message.contains(button)).toBe(false);
  button!.click();
  expect(retry).toHaveBeenCalledOnce();
  await expectNoA11yViolations(host);
});
