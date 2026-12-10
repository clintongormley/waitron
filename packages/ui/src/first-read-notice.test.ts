import { render } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { mountThemed } from "./a11y-helpers.js";
import { dangerPanelIcon } from "./danger-panel.js";
import { firstReadNotice, firstReadNoticeStyles, listReadShapes } from "./first-read-notice.js";
import { cleanup, host, mount } from "./test-helpers.js";

afterEach(() => {
  cleanup();
});

const copy = {
  waiting: "Waiting for the box…",
  unreachable: "Can't reach the box",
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
  expect(view.querySelector("[role=alert]")!.textContent?.trim()).toBe(copy.unreachable);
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

it("shows a promised retry as busy and ignores another press until it settles", async () => {
  const view = await mount("<div></div>");
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const retry = vi.fn(() => pending);
  render(firstReadNotice("unreachable", copy, retry), view);
  const button = view.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-first-read-retry]")!;
  await userEvent.click(button);
  expect(button.loading).toBe(true);
  await userEvent.click(button);
  expect(retry).toHaveBeenCalledOnce();
  finish();
  await expect.poll(() => button.loading).toBe(false);
  expect(button.shadowRoot!.activeElement?.localName).toBe("button");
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
  swatch.style.boxShadow = "var(--wt-shadow-2)";
  expect(getComputedStyle(notice).backgroundColor).toBe(getComputedStyle(swatch).backgroundColor);
  expect(getComputedStyle(notice).boxShadow).toBe(getComputedStyle(swatch).boxShadow);
  expect(getComputedStyle(notice).borderTopWidth).toBe("0px");

  render(
    firstReadNotice({ failed: "Could not load tables." }, copy, () => {}, true),
    view,
  );
  swatch.style.borderColor = "var(--wt-color-danger-pulse-dim)";
  expect(getComputedStyle(notice).borderTopColor).toBe(getComputedStyle(swatch).borderTopColor);
  expect(getComputedStyle(notice).borderTopWidth).toBe("1px");
  expect(getComputedStyle(notice).boxShadow).toBe("none");
});

it("draws the no-WiFi icon for an unreachable box and the warning icon for any other failure", async () => {
  const view = await mount("<div></div>");
  const iconPath = (template: Parameters<typeof render>[0]) => {
    const holder = document.createElement("div");
    render(template, holder);
    return holder.querySelector("[data-danger-icon] path")!.getAttribute("d");
  };
  const drawnPath = () => view.querySelector("[data-danger-icon] path")?.getAttribute("d");
  render(
    firstReadNotice("unreachable", copy, () => {}),
    view,
  );
  expect(drawnPath()).toBe(iconPath(dangerPanelIcon("no-wifi")));
  render(
    firstReadNotice({ failed: "Could not load tables." }, copy, () => {}),
    view,
  );
  expect(drawnPath()).toBe(iconPath(dangerPanelIcon("warning")));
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
