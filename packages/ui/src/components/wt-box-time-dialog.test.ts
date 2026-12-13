import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import { boxTimeWord } from "../i18n/box-time.js";
import { cleanup, loadPhoneFont, mount, PHONE_FONT } from "../test-helpers.js";
import type { BoxTimeAction, BoxTimeView, WtBoxTimeDialog } from "./wt-box-time-dialog.js";
import "./wt-box-time-dialog.js";

afterEach(cleanup);

it("uses the theme's medium weight and spacing for both clock readings", async () => {
  const dialog = (await mount("<wt-box-time-dialog open></wt-box-time-dialog>")) as WtBoxTimeDialog;
  dialog.view = { kind: "ask", boxAt: 0, deviceAt: 0, differs: false };
  dialog.style.setProperty("--wt-font-weight-medium", "650");
  dialog.style.setProperty("--wt-space-3", "29px");
  await dialog.updateComplete;
  const readings = dialog.shadowRoot!.querySelectorAll("dd");
  expect(readings).toHaveLength(2);
  for (const reading of readings) {
    expect(getComputedStyle(reading).fontWeight).toBe("650");
    expect(getComputedStyle(reading.parentElement!).columnGap).toBe("29px");
  }
});

const agreeing = { kind: "ask", boxAt: 0, deviceAt: 0, differs: false } as const;
const differing = { ...agreeing, boxAt: 45_000, differs: true };

it("offers the current answers and emits the chosen action", async () => {
  const dialog = (await mount("<wt-box-time-dialog open></wt-box-time-dialog>")) as WtBoxTimeDialog;
  const answers: BoxTimeAction[] = [];
  dialog.addEventListener("wt-box-time-action", (event) => {
    answers.push((event as CustomEvent<{ action: BoxTimeAction }>).detail.action);
  });
  const cases: { view: BoxTimeView; buttons: string[]; actions: BoxTimeAction[] }[] = [
    { view: agreeing, buttons: ["Close", "No", "Yes"], actions: ["close", "correct", "yes"] },
    {
      view: differing,
      buttons: ["Close", "The box", "This device", "Both times are wrong"],
      actions: ["close", "correct", "device", "correct"],
    },
    {
      view: { ...differing, keepOffered: true },
      buttons: ["Close", "The box", "This device", "Both times are wrong"],
      actions: ["close", "server", "device", "correct"],
    },
  ];
  for (const { view, buttons, actions } of cases) {
    dialog.view = view;
    await dialog.updateComplete;
    const controls = Array.from(dialog.shadowRoot!.querySelectorAll("wt-button"));
    expect(controls.map((control) => control.textContent?.trim())).toEqual(buttons);
    for (const control of controls) control.click();
    expect(answers.splice(0)).toEqual(actions);
  }
});

it("does not offer Close for a required clock check", async () => {
  const dialog = (await mount(
    "<wt-box-time-dialog open required></wt-box-time-dialog>",
  )) as WtBoxTimeDialog;
  dialog.view = differing;
  await dialog.updateComplete;
  expect(dialog.shadowRoot!.querySelector('[data-box-time="close"]')).toBeNull();
  const window = dialog.shadowRoot!.querySelector("wt-dialog")!;
  expect(window.dismissible).toBe(false);
  expect(window.dismissOnBackdrop).toBe(false);
});

it("keeps Close at the row's left and puts a choice that wraps under the others, its right edge level, at 700 px in Spanish", async () => {
  const [width, height] = [window.innerWidth, window.innerHeight];
  onTestFinished(() => page.viewport(width, height));
  const face = await loadPhoneFont();
  onTestFinished(() => void document.fonts.delete(face));
  await page.viewport(700, 844);
  const dialog = (await mount(
    '<wt-box-time-dialog open locale="es-ES"></wt-box-time-dialog>',
  )) as WtBoxTimeDialog;
  dialog.style.setProperty("--wt-font-family", PHONE_FONT);
  // The till's window button size, which the till sets for every window.
  dialog.style.setProperty(
    "--wt-form-actions-button-height",
    "calc(var(--wt-tap-min) + var(--wt-space-2))",
  );
  dialog.style.setProperty(
    "--wt-form-actions-button-font-size",
    "calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2)",
  );
  dialog.view = differing;
  await dialog.updateComplete;
  const row = dialog.shadowRoot!.querySelector("wt-form-actions")!;
  expect(row.hasAttribute("stacked")).toBe(false);
  const drawn = async () => {
    const buttons = [
      ...row.querySelectorAll<HTMLElement & { updateComplete: Promise<unknown> }>("wt-button"),
    ];
    await Promise.all(buttons.map((button) => button.updateComplete));
    const edge = row.getBoundingClientRect();
    return buttons.map((button) => {
      const control = button.shadowRoot!.querySelector("button")!;
      const box = control.getBoundingClientRect();
      const words = document.createRange();
      words.selectNodeContents(button);
      const tops = [...words.getClientRects()]
        .filter((rect) => rect.width > 0)
        .map((rect) => Math.round(rect.top));
      return {
        label: button.textContent!.replace(/\s+/g, " ").trim(),
        lines: new Set(tops).size,
        height: control.offsetHeight,
        width: box.width,
        top: box.top - edge.top,
        left: box.left - edge.left,
        right: edge.right - box.right,
      };
    });
  };
  await vi.waitFor(async () => {
    const buttons = await drawn();
    expect(buttons.map(({ label, lines, height }) => ({ label, lines, height }))).toEqual(
      (
        ["box_time.close", "box_time.server", "box_time.device", "box_time.both_wrong"] as const
      ).map((key) => ({ label: boxTimeWord("es-ES", key), lines: 1, height: 52 })),
    );
    const [close, server, device, bothWrong] = buttons as [
      (typeof buttons)[number],
      (typeof buttons)[number],
      (typeof buttons)[number],
      (typeof buttons)[number],
    ];
    expect(close.left).toBeCloseTo(0, 0);
    expect(server.top).toBeCloseTo(close.top, 0);
    expect(server.left).toBeGreaterThan(close.left + close.width);
    expect(device.top).toBeCloseTo(close.top, 0);
    expect(device.right).toBeCloseTo(0, 0);
    expect(bothWrong.top).toBeGreaterThanOrEqual(close.top + close.height);
    expect(bothWrong.right).toBeCloseTo(0, 0);
    expect(bothWrong.left).toBeGreaterThan(0);
  }, 5_000);
});
