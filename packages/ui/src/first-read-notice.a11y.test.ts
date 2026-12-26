import { render } from "lit";
import { afterEach, expect, it } from "vitest";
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
