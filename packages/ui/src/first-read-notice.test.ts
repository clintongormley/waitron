import { render } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { mountThemed } from "./a11y-helpers.js";
import { firstReadNotice, firstReadNoticeStyles, listReadShapes } from "./first-read-notice.js";
import { cleanup, host, mount } from "./test-helpers.js";

afterEach(() => {
  cleanup();
});

const copy = {
  waiting: "Waiting for the box…",
  unreachable: "Can't reach the box",
  connectionHint: "Check the network.",
  retry: "Try again",
};

it("shows the supplied waiting copy and offers the supplied action only for a failure", async () => {
  const view = await mount("<div></div>");
  const retry = vi.fn();
  render(firstReadNotice("waiting", copy, retry), view);
  expect(view.querySelector("[role=status]")!.textContent).toContain(copy.waiting);
  expect(view.querySelector("[data-first-read-retry]")).toBeNull();
  render(firstReadNotice("unreachable", copy, retry), view);
  expect(view.querySelector("[role=alert]")!.textContent).toContain(copy.connectionHint);
  await userEvent.click(view.querySelector("[data-first-read-retry]")!);
  expect(retry).toHaveBeenCalledOnce();
  render(firstReadNotice("unreachable", copy), view);
  expect(view.querySelector("[data-first-read-retry]")).toBeNull();
});

it("paints a failed read as a danger notice with a separate retry control", async () => {
  const view = await mount("<div></div>");
  render(
    firstReadNotice({ failed: "Could not load tables." }, copy, () => {}),
    view,
  );
  const notice = view.querySelector("[data-first-read-failed]")!;
  expect(notice.querySelector("[role=alert]")?.textContent?.trim()).toBe("Could not load tables.");
  expect(notice.querySelector("[role=alert] wt-button")).toBeNull();
  expect(notice.querySelector("wt-button")?.textContent?.trim()).toBe("Try again");
  const style = document.createElement("style");
  style.textContent = firstReadNoticeStyles.cssText;
  view.append(style);
  const swatch = view.appendChild(document.createElement("div"));
  swatch.style.backgroundColor = "var(--wt-color-notice-danger-tint)";
  swatch.style.borderColor = "var(--wt-color-danger-pulse-dim)";
  expect(getComputedStyle(notice).backgroundColor).toBe(getComputedStyle(swatch).backgroundColor);
  expect(getComputedStyle(notice).borderTopColor).toBe(getComputedStyle(swatch).borderTopColor);
  expect(getComputedStyle(notice).borderTopWidth).toBe("1px");
});

it.each(["light", "dark"] as const)(
  "keeps framed loading shapes visible and motionless in %s",
  async (theme) => {
    const view = await mountThemed('<div class="first-content-read"></div>', theme);
    render(listReadShapes(), view);
    const style = document.createElement("style");
    style.textContent = firstReadNoticeStyles.cssText;
    host.append(style);
    const shape = view.querySelector("wt-placeholder")!;
    host.style.setProperty("--wt-color-surface-sunken", "var(--wt-color-bg)");
    const reference = host.appendChild(document.createElement("div"));
    reference.style.backgroundColor = "var(--wt-color-border)";
    expect(getComputedStyle(shape).backgroundColor).toBe(
      getComputedStyle(reference).backgroundColor,
    );
    expect(getComputedStyle(shape).animationName).toBe("none");
    expect(shape.getAttribute("aria-hidden")).toBe("true");
  },
);
