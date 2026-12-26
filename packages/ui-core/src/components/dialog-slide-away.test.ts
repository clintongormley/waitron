import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { cleanup, host, mount, nativeCloseOf } from "../test-helpers.js";
import type { WtDialog } from "./wt-dialog.js";
import "./wt-dialog.js";

beforeEach(() => commands.emulateReducedMotion("no-preference"));
afterEach(async () => {
  cleanup();
  await commands.emulateReducedMotion(null);
});

/** An open window opened from a focused button. `packages/ui` owns the real rising panel, so a plain
 * element of that name stands in for it, with a slide that outlasts the test. */
async function rising(beforeClose?: WtDialog["beforeClose"]) {
  const opener = (await mount("<button>Open</button>")) as HTMLButtonElement;
  const styles = document.createElement("style");
  styles.textContent = `wt-full-screen-panel { display: block; height: 200px; transition: translate 9s; }
    wt-full-screen-panel[data-leaving] { translate: 0 100%; }`;
  host.append(styles);
  opener.focus();
  const dialog = document.createElement("wt-dialog") as WtDialog;
  dialog.heading = "Order";
  dialog.innerHTML = "<wt-full-screen-panel rising><button>Done</button></wt-full-screen-panel>";
  dialog.beforeClose = beforeClose;
  host.append(dialog);
  dialog.open = true;
  await dialog.updateComplete;
  const native = dialog.shadowRoot!.querySelector("dialog")!;
  const panel = dialog.querySelector<HTMLElement>("wt-full-screen-panel")!;
  const closes = vi.fn();
  dialog.addEventListener("wt-close", closes);
  const state = () => [native.matches(":modal"), native.matches(":popover-open"), native.inert];
  return { opener, dialog, native, panel, closes, state };
}

const MODAL = [true, false, false];
const SLIDING = [false, true, true];
const GONE = [false, false, false];

test.each([
  ["no question first", undefined],
  ["a page that agrees", async () => true],
])(
  "Escape (%s) closes the window at once, hands focus back and keeps it drawn until its sheet has gone",
  async (_, beforeClose) => {
    const { opener, dialog, native, panel, closes, state } = await rising(beforeClose);
    expect(state()).toEqual(MODAL);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(closes).toHaveBeenCalledOnce());
    expect(dialog.open).toBe(false);
    expect(state()).toEqual(SLIDING);
    expect(document.activeElement).toBe(opener);
    const gone = dialog.slideAway();
    expect(gone).toBeInstanceOf(Promise);
    for (const move of panel.getAnimations()) move.finish();
    await gone;
    await vi.waitFor(() => expect(native.hasAttribute("popover")).toBe(false));
    expect(state()).toEqual(GONE);
    expect(closes).toHaveBeenCalledOnce();
  },
);

test("a window opened again while it slides away is modal and takes focus", async () => {
  const { dialog, native, closes, state } = await rising();
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(closes).toHaveBeenCalledOnce());
  expect(state()).toEqual(SLIDING);
  dialog.open = true;
  await dialog.updateComplete;
  expect(state()).toEqual(MODAL);
  expect(native.hasAttribute("popover")).toBe(false);
  expect(dialog.contains(document.activeElement)).toBe(true);
});

test("a window its page takes out on Escape slides away, reports no close and leaves focus to the page", async () => {
  const { dialog, native, closes, state } = await rising(async () => {
    void host.querySelector<WtDialog>("wt-dialog")!.slideAway();
    return false;
  });
  const closed = nativeCloseOf(native);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(dialog.open).toBe(false));
  await closed;
  expect(state()).toEqual(SLIDING);
  expect(document.activeElement).toBe(document.body);
  expect(closes).not.toHaveBeenCalled();
});

test("a window taken off the page as Escape hands focus back does not slide, and opens again when put back", async () => {
  const { opener, dialog, native, closes, state } = await rising();
  opener.addEventListener("focus", () => dialog.remove(), { once: true });
  const closed = nativeCloseOf(native);
  await userEvent.keyboard("{Escape}");
  await closed;
  await dialog.updateComplete;
  expect([dialog.isConnected, native.hasAttribute("popover")]).toEqual([false, false]);
  expect(closes).toHaveBeenCalledOnce();
  host.append(dialog);
  dialog.open = true;
  await dialog.updateComplete;
  expect(state()).toEqual(MODAL);
});

test("a window its page keeps open on Escape closes at once when its own button is pressed", async () => {
  const guard = vi.fn(async () => false);
  const { dialog, native, panel, state } = await rising(guard);
  const done = panel.querySelector("button")!;
  done.addEventListener("click", () => (dialog.open = false));
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(guard).toHaveBeenCalledWith("escape"));
  expect(state()).toEqual(MODAL);
  await userEvent.click(done);
  await dialog.updateComplete;
  expect([native.open, ...state()]).toEqual([false, ...GONE]);
});

test.each([
  ["a key press", "keydown", GONE],
  ["a tap", "pointerdown", GONE],
  ["Escape again", "Escape", SLIDING],
])(
  "%s between Escape and the page agreeing decides whether the window slides",
  async (_, what, end) => {
    let agree!: (allow: boolean) => void;
    const guard = vi.fn(() => new Promise<boolean>((resolve) => (agree = resolve)));
    const { dialog, state } = await rising(guard);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(guard).toHaveBeenCalledOnce());
    if (what === "Escape") await userEvent.keyboard("{Escape}");
    else if (what === "keydown") await userEvent.keyboard("x");
    else document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    agree(true);
    await vi.waitFor(() => expect(dialog.open).toBe(false));
    await dialog.updateComplete;
    expect(state()).toEqual(end);
  },
);

test("a window that may not be dismissed stays open on Escape", async () => {
  const { dialog, closes, state } = await rising();
  dialog.dismissible = false;
  await dialog.updateComplete;
  await userEvent.keyboard("{Escape}");
  await dialog.updateComplete;
  expect(dialog.open).toBe(true);
  expect(state()).toEqual(MODAL);
  expect(closes).not.toHaveBeenCalled();
});
