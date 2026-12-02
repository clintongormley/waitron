import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { mountThemed } from "../a11y-helpers.js";
import { modalOpen, underModal } from "../modal-layer.js";
import { cleanup, mount } from "../test-helpers.js";
import "../index.js";
import type { WtDialog } from "./wt-dialog.js";
import type { WtStopScreen } from "./wt-stop-screen.js";

afterEach(cleanup);

test.each([
  ["light", "danger", "--wt-color-danger", "--wt-color-on-danger"],
  ["dark", "danger", "--wt-color-danger", "--wt-color-on-danger"],
  ["light", "neutral", "--wt-color-bg", "--wt-color-text"],
  ["dark", "neutral", "--wt-color-bg", "--wt-color-text"],
] as const)("covers the viewport in %s theme with %s colors", async (theme, tone, bg, text) => {
  const stop = await mountThemed(
    `<wt-stop-screen open ${tone === "neutral" ? 'tone="neutral"' : ""} heading="Waiting"><wt-button variant="primary">Check now</wt-button></wt-stop-screen>`,
    theme,
  );
  const modal = () => stop.shadowRoot?.querySelector<HTMLDialogElement>("dialog:modal");
  await vi.waitFor(() => expect(modal()).toBeTruthy());
  const dialog = modal()!;
  const control = document.createElement("div");
  control.style.backgroundColor = `var(${bg})`;
  control.style.color = `var(${text})`;
  stop.append(control);
  expect(getComputedStyle(dialog).backgroundColor).toBe(getComputedStyle(control).backgroundColor);
  expect(getComputedStyle(dialog).color).toBe(getComputedStyle(control).color);
  const action = stop.querySelector("wt-button")!;
  const paint = getComputedStyle(action).getPropertyValue("--wt-action-background").trim();
  const onDanger = getComputedStyle(dialog).getPropertyValue("--wt-color-on-danger").trim();
  expect(paint === onDanger).toBe(tone === "danger");
  const box = dialog.getBoundingClientRect();
  expect([box.x, box.y, box.width, box.height]).toEqual([0, 0, innerWidth, innerHeight]);
});

async function stopAndDialog() {
  const host = await mount(
    `<div><button id="before">Before</button><wt-stop-screen heading="Disk full"></wt-stop-screen
    ><wt-dialog heading="Refund"><button id="inside">Refund</button></wt-dialog></div>`,
  );
  const stop = host.querySelector<WtStopScreen>("wt-stop-screen")!;
  const dialog = host.querySelector<WtDialog>("wt-dialog")!;
  const before = host.querySelector<HTMLButtonElement>("#before")!;
  await stop.updateComplete;
  await dialog.updateComplete;
  return { host, stop, dialog, before };
}

const nativeOf = (el: HTMLElement) => el.shadowRoot!.querySelector("dialog")!;

test("puts a second stop screen above the first until it closes", async () => {
  const host = await mount(
    '<div><wt-stop-screen id="offline" heading="Connection lost"></wt-stop-screen><wt-stop-screen id="disk" heading="Disk full"></wt-stop-screen></div>',
  );
  const first = host.querySelector<WtStopScreen>("#offline")!;
  const second = host.querySelector<WtStopScreen>("#disk")!;
  first.open = true;
  await first.updateComplete;
  second.open = true;
  await second.updateComplete;
  expect(nativeOf(first).matches(":modal")).toBe(true);
  expect(nativeOf(second).matches(":modal")).toBe(true);
  expect(underModal(first)).toBe(true);
  expect(underModal(second)).toBe(false);

  second.open = false;
  await second.updateComplete;
  expect(nativeOf(first).matches(":modal")).toBe(true);
  expect(underModal(first)).toBe(false);
});

test("Escape leaves the stop screen open", async () => {
  const { stop } = await stopAndDialog();
  stop.open = true;
  await stop.updateComplete;
  const native = nativeOf(stop);
  const closes = vi.fn();
  const nativeCancels = vi.fn();
  const nativeCloses = vi.fn();
  stop.addEventListener("wt-close", closes);
  native.addEventListener("cancel", nativeCancels);
  // Never shut, rather than shut and shown again.
  native.addEventListener("close", nativeCloses);
  const pressed = new Promise<void>((resolve) =>
    native.addEventListener("keydown", (event) => {
      if (event.key === "Escape") resolve();
    }),
  );
  await userEvent.keyboard("{Escape}");
  await pressed;
  await new Promise((resolve) => setTimeout(resolve));
  expect(nativeCancels).not.toHaveBeenCalled();
  expect(nativeCloses).not.toHaveBeenCalled();
  expect(native.matches(":modal")).toBe(true);
  expect(stop.open).toBe(true);
  expect(closes).not.toHaveBeenCalled();
});

test("stays above a dialog opened after it", async () => {
  const { stop, dialog } = await stopAndDialog();
  const inside = dialog.querySelector("#inside")!;
  stop.open = true;
  await stop.updateComplete;
  dialog.open = true;
  await dialog.updateComplete;
  await vi.waitFor(() => expect(underModal(inside)).toBe(true));
  expect(underModal(stop)).toBe(false);
  expect(nativeOf(stop).matches(":modal")).toBe(true);
  expect(nativeOf(dialog).matches(":modal")).toBe(true);
  // The browser draws the last dialog shown on top; the stop screen covers the whole viewport.
  const hit = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
  expect(hit).toBe(stop);
});

test("taking an open stop screen off the page drops it from the modals and returns focus", async () => {
  const { stop, dialog, before } = await stopAndDialog();
  before.focus();
  stop.open = true;
  await stop.updateComplete;
  expect(underModal(before)).toBe(true);
  stop.remove();
  expect(modalOpen()).toBe(false);
  expect(underModal(before)).toBe(false);
  expect(document.activeElement).toBe(before);
  dialog.open = true;
  await dialog.updateComplete;
  expect(underModal(dialog.querySelector("#inside")!)).toBe(false);
  expect(underModal(before)).toBe(true);
});

test("taking a closed stop screen off the page leaves focus where it is", async () => {
  const { stop, before } = await stopAndDialog();
  before.focus();
  stop.open = true;
  await stop.updateComplete;
  stop.open = false;
  await stop.updateComplete;
  before.blur();
  expect(document.activeElement).toBe(document.body);
  stop.remove();
  expect(document.activeElement).toBe(document.body);
});

test("put on the page open just after another dialog opens, it is drawn above it", async () => {
  const { host, stop, dialog } = await stopAndDialog();
  stop.remove();
  const late = document.createElement("wt-stop-screen");
  late.heading = "Disk full";
  dialog.open = true;
  late.open = true;
  host.append(late);
  await dialog.updateComplete;
  await late.updateComplete;
  await vi.waitFor(() => expect(underModal(dialog.querySelector("#inside")!)).toBe(true));
  expect(underModal(late)).toBe(false);
  expect(document.elementFromPoint(innerWidth / 2, innerHeight / 2)).toBe(late);
});
