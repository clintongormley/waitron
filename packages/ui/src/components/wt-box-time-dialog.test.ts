import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { boxTimeWord } from "../i18n/box-time.js";
import {
  actionButtons,
  cleanup,
  formMessageOf,
  loadPhoneFont,
  mount,
  mountInShadowRoot,
  PHONE_FONT,
} from "../test-helpers.js";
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

function recordActions(target: HTMLElement, options?: AddEventListenerOptions): BoxTimeAction[] {
  const actions: BoxTimeAction[] = [];
  target.addEventListener(
    "wt-box-time-action",
    (event) => {
      actions.push((event as CustomEvent<{ action: BoxTimeAction }>).detail.action);
    },
    options,
  );
  return actions;
}

async function nativeButtons(dialog: WtBoxTimeDialog): Promise<HTMLButtonElement[]> {
  return Promise.all(
    [...dialog.shadowRoot!.querySelectorAll("wt-button")].map(async (control) => {
      await control.updateComplete;
      return control.shadowRoot!.querySelector("button")!;
    }),
  );
}

it("offers the current answers and emits the chosen action", async () => {
  const dialog = (await mount("<wt-box-time-dialog open></wt-box-time-dialog>")) as WtBoxTimeDialog;
  const answers = recordActions(dialog);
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
    const agree = view === agreeing;
    expect(controls.map((control) => control.variant)).toEqual(
      agree
        ? ["secondary", "secondary", "primary"]
        : ["secondary", "primary", "primary", "secondary"],
    );
    expect(controls.map((control) => control.slot)).toEqual(
      agree ? ["cancel", "", ""] : ["", "", "", ""],
    );
    for (const control of controls) control.click();
    expect(answers.splice(0)).toEqual(actions);
  }
});

const boxAt = new Date(2026, 0, 3, 10, 4, 17).getTime();
const deviceAt = new Date(2026, 0, 3, 10, 5, 48).getTime();

it("labels the two till readings and shows them to the minute", async () => {
  const dialog = (await mount("<wt-box-time-dialog open></wt-box-time-dialog>")) as WtBoxTimeDialog;
  const root = dialog.shadowRoot!;
  dialog.view = { ...differing, boxAt, deviceAt };
  await dialog.updateComplete;
  expect(root.querySelector("wt-dialog")!.heading).toBe("Check the time");
  expect(root.querySelector(".words p")!.textContent).toBe(
    boxTimeWord("en-GB", "box_time.important"),
  );
  expect([...root.querySelectorAll("dt, dd")].map((entry) => entry.textContent)).toEqual([
    boxTimeWord("en-GB", "box_time.server_says"),
    "3 Jan 2026\u00a010:04",
    boxTimeWord("en-GB", "box_time.device_says"),
    "3 Jan 2026\u00a010:05",
  ]);
  expect(root.querySelector(".question")!.textContent!.trim()).toBe("Which is correct:");
  dialog.view = agreeing;
  await dialog.updateComplete;
  expect(root.querySelector(".question")!.textContent!.trim()).toBe("Is this time correct:");
});

it("keeps the till question open while sending This device and lets Escape close it afterwards", async () => {
  const dialog = (await mount("<wt-box-time-dialog open></wt-box-time-dialog>")) as WtBoxTimeDialog;
  const window = dialog.shadowRoot!.querySelector("wt-dialog")!;
  const answers = recordActions(dialog);
  dialog.view = { ...differing, sending: "device" };
  await dialog.updateComplete;
  const controls = await nativeButtons(dialog);
  expect(controls.map((button) => button.disabled)).toEqual([true, true, true, true]);
  expect(controls.filter((button) => button.hasAttribute("aria-busy"))).toEqual([controls[2]]);
  await userEvent.keyboard("{Escape}");
  expect(window.shadowRoot!.querySelector("dialog")!.open).toBe(true);
  expect(answers).toEqual([]);

  dialog.view = differing;
  await dialog.updateComplete;
  const ready = await nativeButtons(dialog);
  expect(ready.every((button) => button.matches(":enabled:not([aria-busy])"))).toBe(true);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(answers).toEqual(["close"]));
});

it("offers Close alone during till correction and only lets the ordinary question dismiss on the backdrop", async () => {
  const dialog = (await mount("<wt-box-time-dialog open></wt-box-time-dialog>")) as WtBoxTimeDialog;
  const root = dialog.shadowRoot!;
  const outside = await mount(
    '<span style="position:fixed;top:4px;left:4px;width:8px;height:8px"></span>',
  );
  const answers = recordActions(dialog);
  dialog.view = { ...differing, correcting: true };
  await dialog.updateComplete;
  expect(root.querySelector(".question")!.textContent!.trim()).toBe(
    boxTimeWord("en-GB", "box_time.correct_device"),
  );
  expect(
    [...root.querySelectorAll("wt-button")].map((button) => button.textContent!.trim()),
  ).toEqual(["Close"]);
  expect(root.querySelector("wt-button")!.slot).toBe("cancel");
  await userEvent.click(outside, { force: true });
  expect(root.querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!.open).toBe(true);
  expect(answers).toEqual([]);

  dialog.view = differing;
  await dialog.updateComplete;
  await userEvent.click(outside, { force: true });
  await vi.waitFor(() => expect(answers).toEqual(["close"]));
});

it("focuses the required Restore readings and brings Yes and No back after a failed send", async () => {
  const dialog = (await mount(
    "<wt-box-time-dialog required seconds></wt-box-time-dialog>",
  )) as WtBoxTimeDialog;
  const root = dialog.shadowRoot!;
  const restoreView = { ...agreeing, boxAt, deviceAt: boxAt + 2_000 };
  dialog.view = restoreView;
  dialog.open = true;
  await dialog.updateComplete;
  await root.querySelector("wt-dialog")!.updateComplete;
  expect(root.activeElement).toBe(root.querySelector(".words"));
  expect([...root.querySelectorAll("dd")].map((reading) => reading.textContent)).toEqual([
    "3 Jan 2026\u00a010:04:17",
    "3 Jan 2026\u00a010:04:19",
  ]);
  dialog.view = { ...restoreView, sending: "yes" };
  await dialog.updateComplete;
  expect((await nativeButtons(dialog)).map((button) => button.disabled)).toEqual([true, true]);
  const error = "The box could not confirm its time.";
  dialog.view = { ...restoreView, error };
  await dialog.updateComplete;
  expect((await formMessageOf(root.querySelector("wt-form-actions")!))?.textContent?.trim()).toBe(
    error,
  );
  const answers = recordActions(dialog);
  const [no, yes] = await nativeButtons(dialog);
  expect([no!.disabled, yes!.disabled]).toEqual([false, false]);
  await userEvent.click(yes!);
  expect(answers).toEqual(["yes"]);
});

it("lets Setup check the corrected device clock again and shows when the check is busy", async () => {
  const dialog = (await mount(
    "<wt-box-time-dialog open required seconds></wt-box-time-dialog>",
  )) as WtBoxTimeDialog;
  const correcting = { ...differing, correcting: true, checkAgain: true } as const;
  const answers = recordActions(dialog);
  dialog.view = correcting;
  await dialog.updateComplete;
  await userEvent.click(page.getByRole("button", { name: "Check again" }).element());
  expect(answers).toEqual(["check-again"]);
  dialog.view = { ...correcting, sending: "check-again" };
  await dialog.updateComplete;
  const [retry] = await nativeButtons(dialog);
  expect(retry).toHaveAttribute("aria-busy", "true");
  expect(retry).toBeDisabled();
});

it("shows the till's loading, confirmation and refusal, with the refusal's Close and Administrator sign-in", async () => {
  const dialog = (await mount("<wt-box-time-dialog open></wt-box-time-dialog>")) as WtBoxTimeDialog;
  const root = dialog.shadowRoot!;
  const window = root.querySelector("wt-dialog")!;
  expect(root.querySelector(".words p")!.textContent).toBe(
    boxTimeWord("en-GB", "box_time.loading"),
  );
  dialog.view = { kind: "done", text: "The box's time is confirmed." };
  await dialog.updateComplete;
  expect(root.querySelector(".words p")!.textContent).toBe("The box's time is confirmed.");

  const text = "The box's time could not be set.";
  dialog.view = { kind: "refused", text, admin: true };
  await dialog.updateComplete;
  expect(window.hasAttribute("form-width")).toBe(true);
  expect((await formMessageOf(root.querySelector("wt-form-actions")!))?.textContent?.trim()).toBe(
    text,
  );
  const answers = recordActions(dialog);
  await userEvent.click(page.getByRole("button", { name: "Administrator sign-in" }).element());
  await userEvent.click(page.getByRole("button", { name: "Close" }).element());
  expect(answers).toEqual(["admin", "close"]);
  dialog.view = agreeing;
  await dialog.updateComplete;
  expect(window.hasAttribute("form-width")).toBe(false);
});

it("only offers Check again on a required refusal when another check is available", async () => {
  const dialog = (await mount(
    "<wt-box-time-dialog open required seconds></wt-box-time-dialog>",
  )) as WtBoxTimeDialog;
  const refusal = { kind: "refused", text: "The box could not read its time." } as const;
  dialog.view = { ...refusal, checkAgain: true };
  await dialog.updateComplete;
  const answers = recordActions(dialog);
  await userEvent.click(page.getByRole("button", { name: "Check again" }).element());
  expect(answers).toEqual(["check-again"]);

  dialog.view = refusal;
  await dialog.updateComplete;
  expect(await nativeButtons(dialog)).toEqual([]);
});

it("sends Yes through a surrounding shadow root without passing on the click", async () => {
  const dialog = (await mountInShadowRoot(
    "<wt-box-time-dialog open></wt-box-time-dialog>",
  )) as WtBoxTimeDialog;
  dialog.view = agreeing;
  await dialog.updateComplete;
  const listeners = new AbortController();
  onTestFinished(() => listeners.abort());
  const options = { signal: listeners.signal };
  const answers = recordActions(document.body, options);
  const click = vi.fn();
  document.body.addEventListener("click", click, options);
  await userEvent.click(page.getByRole("button", { name: "Yes" }).element());
  expect(answers).toEqual(["yes"]);
  expect(click).not.toHaveBeenCalled();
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
  await vi.waitFor(async () => {
    const buttons = await actionButtons(row);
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
