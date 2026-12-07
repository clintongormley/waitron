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

it("keeps the failure retry out of the waiting notice", async () => {
  const view = await mount("<div></div>");
  render(
    firstReadNotice("waiting", copy, () => {}),
    view,
  );
  expect(view.querySelector("[role=status]")!.textContent).toContain(copy.waiting);
  expect(view.querySelector("[data-first-read-retry]")).toBeNull();
});

it("offers a retry during a wait when the caller asks for it", async () => {
  const view = await mount("<div></div>");
  const retry = vi.fn();
  render(firstReadNotice("waiting", copy, { whileWaiting: retry }), view);
  await userEvent.click(view.querySelector("[data-first-read-retry]")!);
  expect(retry).toHaveBeenCalledOnce();
});

it("offers the supplied retry on a connection failure", async () => {
  const view = await mount("<div></div>");
  const retry = vi.fn();
  render(firstReadNotice("unreachable", copy, retry), view);
  expect(view.querySelector("[role=alert]")!.textContent).toContain(copy.connectionHint);
  await userEvent.click(view.querySelector("[data-first-read-retry]")!);
  expect(retry).toHaveBeenCalledOnce();
  render(firstReadNotice("unreachable", copy), view);
  expect(view.querySelector("[data-first-read-retry]")).toBeNull();
});

it("keeps the retry in place, focused and ignoring presses, while the read is out", async () => {
  const view = await mount("<div></div>");
  const retry = vi.fn();
  const failed = { failed: "Could not load tables." };
  render(firstReadNotice(failed, copy, retry, true), view);
  const button = view.querySelector<HTMLElement>("[data-first-read-retry]")!;
  const inner = () => button.shadowRoot!.querySelector("button")!;
  await userEvent.click(button);
  expect(retry).toHaveBeenCalledOnce();
  expect(inner().getAttribute("aria-disabled")).toBeNull();
  render(firstReadNotice(failed, copy, retry, true, true), view);
  await (button as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
  expect(view.querySelector("[data-first-read-retry]")).toBe(button);
  expect(inner().getAttribute("aria-disabled")).toBe("true");
  expect(button.shadowRoot!.activeElement).toBe(inner());
  await userEvent.click(button);
  expect(retry).toHaveBeenCalledOnce();
  render(firstReadNotice(failed, copy, retry, true, false), view);
  await userEvent.click(button);
  expect(retry).toHaveBeenCalledTimes(2);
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
  host.style.setProperty("--wt-color-notice-danger-tint", "rgb(31, 32, 33)");
  host.style.setProperty("--wt-shadow-2", "rgb(41, 42, 43) 0px 8px 24px 0px");
  const painted = getComputedStyle(notice);
  expect(painted.backgroundColor).toBe("rgb(31, 32, 33)");
  expect(painted.boxShadow).toBe("rgb(41, 42, 43) 0px 8px 24px 0px");
  expect(painted.borderTopWidth).toBe("0px");
  expect(painted.borderTopLeftRadius).toBe("10px");
  expect(getComputedStyle(notice.querySelector("[role=alert]")!).fontWeight).toBe("600");
  const title = notice.querySelector("[role=alert]")!.getBoundingClientRect();
  const icon = notice.querySelector("svg[data-danger-icon]")!.getBoundingClientRect();
  const retry = notice.querySelector<HTMLElement>("wt-button")!;
  await (retry as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  const button = retry.shadowRoot!.querySelector("button")!.getBoundingClientRect();
  expect(icon.right).toBeLessThan(title.left);
  expect(button.top).toBeGreaterThanOrEqual(title.bottom);
  expect(button.left).toBeCloseTo(title.left, 0);
  expect(button.height).toBe(40);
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
    expect(getComputedStyle(shape.parentElement!)).toMatchObject({ gap: "12px", padding: "16px" });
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

it("covers the first framed loading shape with the waiting notice", async () => {
  const view = await mountThemed('<div class="first-content-read"></div>', "light");
  render([listReadShapes(), firstReadNotice("waiting", copy)], view);
  const style = document.createElement("style");
  style.textContent = firstReadNoticeStyles.cssText;
  host.append(style);
  const shape = view.querySelector("wt-placeholder")!.getBoundingClientRect();
  const notice = view.querySelector('[data-stage="waiting"]')!.getBoundingClientRect();
  expect(notice.top).toBeLessThanOrEqual(shape.top);
  expect(notice.bottom).toBeGreaterThanOrEqual(shape.bottom);
});
