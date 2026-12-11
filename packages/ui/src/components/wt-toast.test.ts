import { afterEach, expect, test, vi } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { cleanup, host, mount, mountInShadowRoot } from "../test-helpers.js";
import type { WtToast } from "./wt-toast.js";
import "./wt-toast.js";

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

const part = (el: Element, selector: string) => el.shadowRoot!.querySelector<HTMLElement>(selector);

test("shows the message in a polite region, or an assertive one for an error", async () => {
  const el = (await mount(
    '<wt-toast open message="3 new alerts" close-label="Close"></wt-toast>',
  )) as WtToast;
  expect(part(el, '[role="status"] .message')!.textContent).toBe("3 new alerts");
  expect(part(el, '[role="alert"] .toast')).toBeNull();
  el.tone = "error";
  await el.updateComplete;
  expect(part(el, '[role="alert"] .message')!.textContent).toBe("3 new alerts");
  expect(part(el, '[role="status"] .toast')).toBeNull();
});

test("renders nothing inside its regions while closed", async () => {
  const el = await mount('<wt-toast message="Hidden"></wt-toast>');
  expect(part(el, ".toast")).toBeNull();
  expect(el.shadowRoot!.querySelectorAll('[role="status"], [role="alert"]')).toHaveLength(2);
});

test("a held toast waits without announcing, then gets its full countdown", async () => {
  vi.useFakeTimers();
  const el = (await mount(
    '<wt-toast held open message="New alert" duration="1000"></wt-toast>',
  )) as WtToast;
  const closed = vi.fn();
  el.addEventListener("wt-close", closed);
  expect(part(el, '[role="status"]')!.textContent).toBe("");
  expect(part(el, '[role="alert"]')!.textContent).toBe("");
  vi.advanceTimersByTime(5_000);
  expect(closed).not.toHaveBeenCalled();

  el.removeAttribute("held");
  await el.updateComplete;
  expect(part(el, '[role="status"] .message')!.textContent).toBe("New alert");
  vi.advanceTimersByTime(999);
  expect(el.open).toBe(true);
  vi.advanceTimersByTime(1);
  expect(closed).toHaveBeenCalledOnce();
});

test("holding a hovered toast restarts its countdown on release", async () => {
  vi.useFakeTimers();
  const el = (await mount(
    '<wt-toast open message="New alert" duration="1000"></wt-toast>',
  )) as WtToast;
  part(el, ".toast")!.dispatchEvent(new MouseEvent("mouseenter"));
  el.setAttribute("held", "");
  await el.updateComplete;
  expect(part(el, ".toast")).toBeNull();
  vi.advanceTimersByTime(5_000);
  expect(el.open).toBe(true);

  el.removeAttribute("held");
  await el.updateComplete;
  vi.advanceTimersByTime(1000);
  expect(el.open).toBe(false);
});

test("closes itself after its duration and says so", async () => {
  vi.useFakeTimers();
  const el = (await mount('<wt-toast open message="Hi" duration="8000"></wt-toast>')) as WtToast;
  const closed = vi.fn();
  el.addEventListener("wt-close", closed);
  vi.advanceTimersByTime(7_999);
  expect(el.open).toBe(true);
  vi.advanceTimersByTime(1);
  expect(el.open).toBe(false);
  expect(closed).toHaveBeenCalledOnce();
});

test("pauses while hovered and restarts the full duration after", async () => {
  vi.useFakeTimers();
  const el = (await mount('<wt-toast open message="Hi" duration="1000"></wt-toast>')) as WtToast;
  const toast = part(el, ".toast")!;
  vi.advanceTimersByTime(900);
  toast.dispatchEvent(new MouseEvent("mouseenter"));
  vi.advanceTimersByTime(5_000);
  expect(el.open).toBe(true);
  toast.dispatchEvent(new MouseEvent("mouseleave"));
  vi.advanceTimersByTime(999);
  expect(el.open).toBe(true);
  vi.advanceTimersByTime(1);
  expect(el.open).toBe(false);
});

test("keyboard focus inside pauses the timer until focus leaves", async () => {
  vi.useFakeTimers();
  const el = (await mount('<wt-toast open message="Hi" duration="1000"></wt-toast>')) as WtToast;
  part(el, ".message")!.focus();
  vi.advanceTimersByTime(5_000);
  expect(el.open).toBe(true);
  part(el, ".message")!.blur();
  vi.advanceTimersByTime(999);
  expect(el.open).toBe(true);
  vi.advanceTimersByTime(1);
  expect(el.open).toBe(false);
});

test("a new message while hovered does not start the countdown", async () => {
  vi.useFakeTimers();
  const el = (await mount('<wt-toast open message="Hi" duration="1000"></wt-toast>')) as WtToast;
  part(el, ".toast")!.dispatchEvent(new MouseEvent("mouseenter"));
  el.message = "Two new alerts";
  await el.updateComplete;
  vi.advanceTimersByTime(5_000);
  expect(el.open).toBe(true);
});

test("focus leaving while hovered stays paused", async () => {
  vi.useFakeTimers();
  const el = (await mount('<wt-toast open message="Hi" duration="1000"></wt-toast>')) as WtToast;
  const toast = part(el, ".toast")!;
  toast.dispatchEvent(new MouseEvent("mouseenter"));
  part(el, ".message")!.focus();
  part(el, ".message")!.blur();
  vi.advanceTimersByTime(5_000);
  expect(el.open).toBe(true);
  toast.dispatchEvent(new MouseEvent("mouseleave"));
  vi.advanceTimersByTime(999);
  expect(el.open).toBe(true);
  vi.advanceTimersByTime(1);
  expect(el.open).toBe(false);
});

test("the pointer leaving while focus stays inside stays paused", async () => {
  vi.useFakeTimers();
  const el = (await mount('<wt-toast open message="Hi" duration="1000"></wt-toast>')) as WtToast;
  const toast = part(el, ".toast")!;
  part(el, ".message")!.focus();
  toast.dispatchEvent(new MouseEvent("mouseenter"));
  toast.dispatchEvent(new MouseEvent("mouseleave"));
  vi.advanceTimersByTime(5_000);
  expect(el.open).toBe(true);
  part(el, ".message")!.blur();
  vi.advanceTimersByTime(999);
  expect(el.open).toBe(true);
  vi.advanceTimersByTime(1);
  expect(el.open).toBe(false);
});

test("show() opens it, and on an open toast restarts the full countdown", async () => {
  vi.useFakeTimers();
  const el = (await mount('<wt-toast message="Hi" duration="1000"></wt-toast>')) as WtToast;
  el.show();
  await el.updateComplete;
  expect(el.open).toBe(true);
  vi.advanceTimersByTime(900);
  // The same message again changes no property, so only show() can restart the countdown.
  el.show();
  await el.updateComplete;
  vi.advanceTimersByTime(999);
  expect(el.open).toBe(true);
  vi.advanceTimersByTime(1);
  expect(el.open).toBe(false);
});

test("show() does not start the countdown while hovered", async () => {
  vi.useFakeTimers();
  const el = (await mount('<wt-toast open message="Hi" duration="1000"></wt-toast>')) as WtToast;
  part(el, ".toast")!.dispatchEvent(new MouseEvent("mouseenter"));
  el.show();
  vi.advanceTimersByTime(5_000);
  expect(el.open).toBe(true);
});

test("closing while hovered does not leave a reopened toast paused", async () => {
  // Closing removes the hovered element, so no mouseleave ever arrives for it.
  vi.useFakeTimers();
  const el = (await mount('<wt-toast open message="Hi" duration="1000"></wt-toast>')) as WtToast;
  part(el, ".toast")!.dispatchEvent(new MouseEvent("mouseenter"));
  part(el, ".close")!.click();
  await el.updateComplete;
  el.show();
  await el.updateComplete;
  vi.advanceTimersByTime(1_000);
  expect(el.open).toBe(false);
});

test("its events cross shadow boundaries and swallow the click that caused them", async () => {
  // Inside a shadow root, only a composed event reaches a document listener.
  const el = (await mountInShadowRoot(
    '<wt-toast open message="Hi" close-label="Close"></wt-toast>',
  )) as WtToast;
  const seen: string[] = [];
  const record = (event: Event) => seen.push(event.type);
  for (const type of ["wt-activate", "wt-close", "click"]) document.addEventListener(type, record);
  try {
    part(el, ".message")!.click();
    el.open = true;
    await el.updateComplete;
    part(el, ".close")!.click();
  } finally {
    for (const type of ["wt-activate", "wt-close", "click"])
      document.removeEventListener(type, record);
  }
  expect(seen).toEqual(["wt-activate", "wt-close", "wt-close"]);
});

test("pressing the message activates and closes; the close button only closes", async () => {
  const el = (await mount(
    '<wt-toast open message="Hi" close-label="Close"></wt-toast>',
  )) as WtToast;
  const activated = vi.fn();
  const closed = vi.fn();
  host.addEventListener("wt-activate", activated);
  host.addEventListener("wt-close", closed);
  part(el, ".message")!.click();
  expect(activated).toHaveBeenCalledOnce();
  expect(closed).toHaveBeenCalledOnce();
  el.open = true;
  await el.updateComplete;
  part(el, ".close")!.click();
  expect(activated).toHaveBeenCalledOnce();
  expect(closed).toHaveBeenCalledTimes(2);
});

test("an error toast marks its edge with the danger token", async () => {
  const el = await mount('<wt-toast open tone="error" message="Hi"></wt-toast>');
  host.style.setProperty("--wt-color-danger", "rgb(1, 2, 3)");
  expect(getComputedStyle(part(el, ".toast")!).borderInlineStartColor).toBe("rgb(1, 2, 3)");
});

test.each(["light", "dark"])(
  "an info toast has the same thin border on every side in %s",
  async (theme) => {
    const el = await mount('<wt-toast open message="Hi"></wt-toast>');
    host.setAttribute("data-theme", theme);
    host.style.setProperty("--wt-color-border", "rgb(1, 2, 3)");
    const toast = getComputedStyle(part(el, ".toast")!);
    expect(toast.borderWidth).toBe("1px");
    expect(toast.borderStyle).toBe("solid");
    expect(toast.borderColor).toBe("rgb(1, 2, 3)");
  },
);

test.each(["light", "dark"])("an error toast keeps its wide red edge in %s", async (theme) => {
  const el = await mount('<wt-toast open tone="error" message="Hi"></wt-toast>');
  host.setAttribute("data-theme", theme);
  host.style.setProperty("--wt-color-danger", "rgb(1, 2, 3)");
  const toast = getComputedStyle(part(el, ".toast")!);
  expect(toast.borderWidth).toBe("1px 1px 1px 4px");
  expect(toast.borderInlineStartColor).toBe("rgb(1, 2, 3)");
  expect(toast.borderInlineEndColor).not.toBe("rgb(1, 2, 3)");
});

test("a toast given nothing but its open state reads as information and carries no words of its own", async () => {
  const el = (await mount("<wt-toast open></wt-toast>")) as WtToast;
  expect(el.tone).toBe("info");
  expect(part(el, '[role="status"] .message')!.textContent).toBe("");
  expect(part(el, ".close")!.getAttribute("aria-label")).toBe("");
});

test("opening a toast that is already on the page starts its countdown", async () => {
  vi.useFakeTimers();
  const el = (await mount('<wt-toast message="Hi" duration="1000"></wt-toast>')) as WtToast;
  el.open = true;
  await el.updateComplete;
  vi.advanceTimersByTime(999);
  expect(el.open).toBe(true);
  vi.advanceTimersByTime(1);
  expect(el.open).toBe(false);
});

test("a new message gets its own full time on screen, not what was left of the old one", async () => {
  vi.useFakeTimers();
  const el = (await mount(
    '<wt-toast open message="One alert" duration="1000"></wt-toast>',
  )) as WtToast;
  vi.advanceTimersByTime(900);
  el.message = "Two alerts";
  await el.updateComplete;
  vi.advanceTimersByTime(999);
  expect(el.open).toBe(true);
  vi.advanceTimersByTime(1);
  expect(el.open).toBe(false);
});

test("a longer duration set on an open toast is counted from when it was set", async () => {
  vi.useFakeTimers();
  const el = (await mount('<wt-toast open message="Hi" duration="1000"></wt-toast>')) as WtToast;
  vi.advanceTimersByTime(900);
  el.duration = 3000;
  await el.updateComplete;
  vi.advanceTimersByTime(2_999);
  expect(el.open).toBe(true);
  vi.advanceTimersByTime(1);
  expect(el.open).toBe(false);
});

test("switching an open toast to the error tone buys it no extra time on screen", async () => {
  vi.useFakeTimers();
  const el = (await mount('<wt-toast open message="Hi" duration="1000"></wt-toast>')) as WtToast;
  vi.advanceTimersByTime(900);
  el.tone = "error";
  await el.updateComplete;
  vi.advanceTimersByTime(100);
  expect(el.open).toBe(false);
});

test("a toast with no duration waits for the reader instead of closing itself", async () => {
  vi.useFakeTimers();
  const el = (await mount(
    '<wt-toast open message="Saving…" duration="0" close-label="Close"></wt-toast>',
  )) as WtToast;
  vi.advanceTimersByTime(60_000);
  expect(el.open).toBe(true);
  part(el, ".close")!.click();
  expect(el.open).toBe(false);
});

test("a toast taken off the page stops counting down and never announces a close", async () => {
  vi.useFakeTimers();
  const el = (await mount('<wt-toast open message="Hi" duration="1000"></wt-toast>')) as WtToast;
  const closed = vi.fn();
  el.addEventListener("wt-close", closed);
  el.remove();
  vi.advanceTimersByTime(5_000);
  expect(closed).not.toHaveBeenCalled();
  expect(el.open).toBe(true);
});

test("a toast taken off the page before it draws its opening starts no countdown", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const el = (await mount('<wt-toast message="Hi" duration="1000"></wt-toast>')) as WtToast;
  el.show();
  el.remove();
  await el.updateComplete;
  expect(vi.getTimerCount()).toBe(0);
});

test("an open toast put back on the page gets its full countdown again", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const el = (await mount('<wt-toast open message="Hi" duration="1000"></wt-toast>')) as WtToast;
  vi.advanceTimersByTime(900);
  el.remove();
  host.append(el);
  vi.advanceTimersByTime(999);
  expect(el.open).toBe(true);
  vi.advanceTimersByTime(1);
  expect(el.open).toBe(false);
});

test("a toast taken off the page while hovered counts down once it is back", async () => {
  // Taking it away moves it from under the pointer with no mouseleave.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const el = (await mount('<wt-toast open message="Hi" duration="1000"></wt-toast>')) as WtToast;
  part(el, ".toast")!.dispatchEvent(new MouseEvent("mouseenter"));
  el.remove();
  host.append(el);
  vi.advanceTimersByTime(1_000);
  expect(el.open).toBe(false);
});

test("taking a toast off the page tells a controller the consumer attached to it", async () => {
  const el = (await mount('<wt-toast open message="Hi"></wt-toast>')) as WtToast;
  const gone = vi.fn();
  el.addController({ hostDisconnected: gone });
  el.remove();
  expect(gone).toHaveBeenCalledOnce();
});

test("a second press of the close button does not announce a second close", async () => {
  const el = (await mount(
    '<wt-toast open message="Hi" close-label="Close"></wt-toast>',
  )) as WtToast;
  const closed = vi.fn();
  el.addEventListener("wt-close", closed);
  const close = part(el, ".close")!;
  close.click();
  close.click();
  expect(closed).toHaveBeenCalledOnce();
});

test("a toast dismissed by hand and shown again gets the full countdown, not the rest of the first", async () => {
  vi.useFakeTimers();
  const el = (await mount(
    '<wt-toast open message="Hi" duration="1000" close-label="Close"></wt-toast>',
  )) as WtToast;
  vi.advanceTimersByTime(300);
  part(el, ".close")!.click();
  await el.updateComplete;
  el.show();
  await el.updateComplete;
  vi.advanceTimersByTime(999);
  expect(el.open).toBe(true);
  vi.advanceTimersByTime(1);
  expect(el.open).toBe(false);
});

const withAction = (attrs: string) =>
  `<wt-toast ${attrs} message="Saved" close-label="Close"><button slot="action">Undo</button></wt-toast>`;

test("an open toast draws its action between the message and the close button", async () => {
  const el = (await mount(withAction("open"))) as WtToast;
  const slot = part(el, '.toast slot[name="action"]')!;
  expect(slot).not.toBeNull();
  expect(slot.previousElementSibling!.classList.contains("message")).toBe(true);
  const action = el.querySelector("button")!;
  const box = action.getBoundingClientRect();
  expect(box.width).toBeGreaterThan(0);
  expect(box.height).toBeGreaterThan(0);
  const message = part(el, ".message")!.getBoundingClientRect();
  const closeButton = part(el, ".close")!;
  expect(slot.compareDocumentPosition(closeButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const close = closeButton.getBoundingClientRect();
  expect(box.left).toBeGreaterThanOrEqual(message.right);
  expect(box.right).toBeLessThanOrEqual(close.left);
});

test("keeps its action on one line below a long message in a narrow toast", async () => {
  const el = await mount(
    `<wt-toast open style="width: 240px" message="${"A long notice. ".repeat(12)}" close-label="Close"><button slot="action">Save the file</button></wt-toast>`,
  );
  const unwrapped = document.createElement("button");
  unwrapped.style.cssText = "position: absolute; white-space: nowrap";
  unwrapped.textContent = "Save the file";
  document.body.append(unwrapped);
  try {
    const action = el.querySelector("button")!.getBoundingClientRect();
    const message = part(el, ".message")!.getBoundingClientRect();
    expect(action.width).toBeGreaterThanOrEqual(unwrapped.getBoundingClientRect().width - 0.5);
    expect(action.top).toBeGreaterThanOrEqual(message.bottom);
  } finally {
    unwrapped.remove();
  }
});

test("moves a long action below the message only when the toast runs out of room", async () => {
  const el = await mount(
    '<wt-toast open style="width: 560px" message="The box ran short of disk space while preparing this file." close-label="Close"><button slot="action" style="width: 210px">Go to backup settings</button></wt-toast>',
  );
  const action = el.querySelector("button")!;
  const message = part(el, ".message")!;
  expect(action.getBoundingClientRect().left).toBeGreaterThanOrEqual(
    message.getBoundingClientRect().right,
  );

  el.style.width = "374px";
  expect(action.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    message.getBoundingClientRect().bottom,
  );
  expect(action.getBoundingClientRect().right).toBeLessThanOrEqual(
    part(el, ".close")!.getBoundingClientRect().left,
  );
});

test("a closed toast draws no action", async () => {
  const el = await mount(withAction(""));
  const box = el.querySelector("button")!.getBoundingClientRect();
  expect(box.width).toBe(0);
  expect(box.height).toBe(0);
});

test("pressing the action neither closes the toast nor activates it", async () => {
  const el = (await mount(withAction("open"))) as WtToast;
  const activated = vi.fn();
  const closed = vi.fn();
  el.addEventListener("wt-activate", activated);
  el.addEventListener("wt-close", closed);
  await userEvent.click(el.querySelector("button")!);
  expect(el.open).toBe(true);
  expect(activated).not.toHaveBeenCalled();
  expect(closed).not.toHaveBeenCalled();
});

test("keyboard focus on the action pauses the countdown until it leaves", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const el = (await mount(withAction('open duration="1000"'))) as WtToast;
  const action = el.querySelector("button")!;
  action.focus();
  vi.advanceTimersByTime(5_000);
  expect(el.open).toBe(true);
  action.blur();
  vi.advanceTimersByTime(999);
  expect(el.open).toBe(true);
  vi.advanceTimersByTime(1);
  expect(el.open).toBe(false);
});

test("the pointer over the action pauses the countdown until it leaves", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await commands.parkPointer();
  const el = (await mount(withAction('open duration="1000"'))) as WtToast;
  await userEvent.hover(el.querySelector("button")!);
  vi.advanceTimersByTime(5_000);
  expect(el.open).toBe(true);
  // userEvent.unhover() hovers the middle of <body>, which can land on the toast itself.
  await commands.parkPointer();
  vi.advanceTimersByTime(999);
  expect(el.open).toBe(true);
  vi.advanceTimersByTime(1);
  expect(el.open).toBe(false);
});

const bar = (attrs = "") =>
  `<wt-toast variant="bar" open duration="0" message="Croquettes removed" ${attrs}><button slot="action">Undo</button></wt-toast>`;

test("a bar shows its message as plain text in a polite region and gives Undo as its only action", async () => {
  vi.useFakeTimers();
  const el = (await mount(bar('close-label="Close"'))) as WtToast;
  const message = part(el, '[role="status"] .message')!;
  expect(message.textContent).toBe("Croquettes removed");
  expect(message.tagName).not.toBe("BUTTON");
  expect(part(el, ".close")).toBeNull();
  expect(part(el, '.toast slot[name="action"]')).not.toBeNull();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(el.open).toBe(true);
});

test("a bar paints its fill, text, shape and shadow from tokens", async () => {
  const el = await mount(bar());
  host.style.setProperty("--wt-color-text", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-surface", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-color-toast-bar", "rgb(7, 8, 9)");
  host.style.setProperty("--wt-color-on-toast-bar", "rgb(10, 11, 12)");
  host.style.setProperty("--wt-color-toast-bar-action", "rgb(13, 14, 15)");
  host.style.setProperty("--wt-radius-md", "7px");
  host.style.setProperty("--wt-shadow-2", "rgb(16, 17, 18) 0px 2px 3px 0px");
  host.style.setProperty("--wt-toast-bar-height", "61px");
  host.style.setProperty("--wt-toast-bar-font-size", "13px");
  host.style.setProperty("--wt-tap-min", "47px");
  host.style.setProperty("--wt-font-weight-bold", "800");
  const toast = getComputedStyle(part(el, ".toast")!);
  expect(toast.backgroundColor).toBe("rgb(7, 8, 9)");
  expect(toast.color).toBe("rgb(10, 11, 12)");
  expect(toast.borderTopLeftRadius).toBe("7px");
  expect(toast.boxShadow).toBe("rgb(16, 17, 18) 0px 2px 3px 0px");
  expect(toast.minHeight).toBe("61px");
  expect(toast.fontSize).toBe("13px");
  const action = getComputedStyle(el.querySelector("button")!);
  expect(action.color).toBe("rgb(13, 14, 15)");
  expect(action.fontWeight).toBe("800");
  expect(action.minHeight).toBe("47px");
});

test.each([
  ["light", "0px"],
  ["dark", "1px"],
])("a bar has the right border width in %s", async (theme, borderWidth) => {
  const el = await mount(bar());
  host.setAttribute("data-theme", theme);
  const toast = getComputedStyle(part(el, ".toast")!);
  expect(toast.borderTopWidth).toBe(borderWidth);
  if (theme === "dark") expect(toast.borderTopColor).toBe("rgb(51, 57, 69)");
});

test("a bar gives a disabled action the shared disabled treatment", async () => {
  const el = await mount(bar());
  host.style.setProperty("--wt-opacity-disabled", "0.3");
  const action = el.querySelector<HTMLButtonElement>("button")!;
  action.disabled = true;
  expect(getComputedStyle(action).opacity).toBe("0.3");
  expect(getComputedStyle(action).cursor).toBe("not-allowed");
});

test("a bar keeps its action one and a half small spaces from its end, and its message a large space from its start", async () => {
  const el = await mount(bar());
  host.style.setProperty("--wt-space-1", "10px");
  host.style.setProperty("--wt-space-4", "21px");
  const toast = getComputedStyle(part(el, ".toast")!);
  expect(toast.paddingRight).toBe("15px");
  expect(toast.paddingLeft).toBe("21px");
});
