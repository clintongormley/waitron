import { afterEach, expect, test, vi } from "vitest";
import type { WtDialog } from "./components/wt-dialog.js";
import type { WtRowActions } from "./components/wt-row-actions.js";
import type { WtStepSheet } from "./components/wt-step-sheet.js";
import "./components/wt-dialog.js";
import "./components/wt-row-actions.js";
import "./components/wt-step-sheet.js";
import { onWindowToggle, openWindows } from "./modal-layer.js";

const stops: (() => void)[] = [];

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  document.body.replaceChildren();
});

test("a dialog, a step sheet and an action menu each report opening and closing", async () => {
  const heard = vi.fn();
  stops.push(onWindowToggle(heard));
  const toggles = async (open: () => void, close: () => void) => {
    heard.mockClear();
    open();
    await expect.poll(() => heard.mock.calls.length).toBeGreaterThan(0);
    heard.mockClear();
    close();
    await expect.poll(() => heard.mock.calls.length).toBeGreaterThan(0);
  };

  const dialog = document.createElement("wt-dialog") as WtDialog;
  document.body.append(dialog);
  await toggles(
    () => (dialog.open = true),
    () => (dialog.open = false),
  );

  const sheet = document.createElement("wt-step-sheet") as WtStepSheet;
  document.body.append(sheet);
  await toggles(
    () => (sheet.open = true),
    () => (sheet.open = false),
  );

  const menu = document.createElement("wt-row-actions") as WtRowActions;
  menu.innerHTML = "<button>Edit</button>";
  document.body.append(menu);
  await menu.updateComplete;
  await toggles(
    () => menu.show(),
    () => menu.hide(),
  );
});

test("removing an open step sheet or action menu reports it closed", async () => {
  const heard = vi.fn();
  stops.push(onWindowToggle(heard));
  const sheet = document.createElement("wt-step-sheet") as WtStepSheet;
  const menu = document.createElement("wt-row-actions") as WtRowActions;
  menu.innerHTML = "<button>Edit</button>";
  document.body.append(sheet, menu);
  sheet.open = true;
  await sheet.updateComplete;
  await menu.updateComplete;
  menu.show();
  await expect.poll(() => heard.mock.calls.length).toBeGreaterThan(1);

  for (const each of [sheet, menu]) {
    heard.mockClear();
    each.remove();
    expect(heard).toHaveBeenCalled();
  }
});

/** The ids of the open windows, so two windows drawn alike still compare as different ones. */
const openIds = () => openWindows().map((each) => each.id);

function named<T extends Element>(element: T, id: string): T {
  element.id = id;
  return element;
}

test("open windows are listed in the order they opened, not their order on the page", async () => {
  const [earlier, later] = ["earlier", "later"].map((id) =>
    named(document.createElement("wt-step-sheet") as WtStepSheet, id),
  );
  const dialog = named(document.createElement("wt-dialog") as WtDialog, "dialog");
  document.body.append(earlier!, later!, dialog);
  later!.open = true;
  await expect.poll(openIds).toEqual(["later"]);
  earlier!.open = true;
  await expect.poll(openIds).toEqual(["later", "earlier"]);
  dialog.open = true;
  await dialog.updateComplete;
  expect(openIds()).toEqual(["later", "earlier", "dialog"]);
  later!.open = false;
  await expect.poll(openIds).toEqual(["earlier", "dialog"]);
  dialog.open = false;
  await dialog.updateComplete;
  expect(openIds()).toEqual(["earlier"]);
});

test("a modal step sheet is listed as the wt-dialog it draws", async () => {
  const sheet = document.createElement("wt-step-sheet") as WtStepSheet;
  sheet.modal = true;
  document.body.append(sheet);
  sheet.open = true;
  await sheet.updateComplete;
  const dialog = sheet.shadowRoot!.querySelector("wt-dialog")!;
  await expect.poll(() => openWindows().length).toBe(1);
  expect(openWindows()[0]).toBe(dialog);
  sheet.open = false;
  await expect.poll(openIds).toEqual([]);
});

test("an action menu drawn as a bottom sheet is one open window, reported once each way", async () => {
  const heard = vi.fn();
  stops.push(onWindowToggle(heard));
  const menu = named(document.createElement("wt-row-actions") as WtRowActions, "menu");
  menu.bottomSheet = true;
  menu.innerHTML = "<button>Edit</button>";
  document.body.append(menu);
  await menu.updateComplete;
  menu.show();
  await expect.poll(openIds).toEqual(["menu"]);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(heard).toHaveBeenCalledTimes(1);
  menu.hide();
  await expect.poll(openIds).toEqual([]);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(heard).toHaveBeenCalledTimes(2);
});

test("removing an open step sheet or action menu takes it off the open windows", async () => {
  const sheet = named(document.createElement("wt-step-sheet") as WtStepSheet, "sheet");
  const menu = named(document.createElement("wt-row-actions") as WtRowActions, "menu");
  menu.innerHTML = "<button>Edit</button>";
  document.body.append(sheet, menu);
  sheet.open = true;
  await sheet.updateComplete;
  await menu.updateComplete;
  menu.show();
  await expect.poll(openIds).toEqual(["sheet", "menu"]);
  menu.remove();
  expect(openIds()).toEqual(["sheet"]);
  sheet.remove();
  expect(openIds()).toEqual([]);
});
