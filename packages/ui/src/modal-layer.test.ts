import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import type { WtDialog } from "./components/wt-dialog.js";
import type { WtRowActions } from "./components/wt-row-actions.js";
import type { WtStepSheet } from "./components/wt-step-sheet.js";
import "./components/wt-dialog.js";
import "./components/wt-row-actions.js";
import "./components/wt-step-sheet.js";
import {
  drawnInside,
  modalClosed,
  modalOpen,
  modalOpened,
  onModalChange,
  onWindowToggle,
  openModalsInside,
  openWindows,
  surfaceOutside,
  surfaceShown,
  underModal,
  windowToggled,
} from "./modal-layer.js";

const opened: Element[] = [];
const stops: (() => void)[] = [];

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  for (const modal of opened.splice(0)) modalClosed(modal);
  document.body.replaceChildren();
});

function open(modal: Element, order: number): Element {
  opened.push(modal);
  modalOpened(modal, order);
  return modal;
}

function listen(listener: () => void): () => void {
  const stop = onModalChange(listener);
  stops.push(stop);
  return stop;
}

function box(parent: Node = document.body): HTMLElement {
  const element = document.createElement("div");
  parent.appendChild(element);
  return element;
}

test("opening and closing a window tell every listener", () => {
  const first = vi.fn();
  const second = vi.fn();
  listen(first);
  listen(second);
  const modal = open(box(), 1);
  expect(first).toHaveBeenCalledTimes(1);
  expect(second).toHaveBeenCalledTimes(1);
  modalClosed(modal);
  expect(first).toHaveBeenCalledTimes(2);
  expect(second).toHaveBeenCalledTimes(2);
});

test("closing a window that was never opened tells nobody", () => {
  const listener = vi.fn();
  listen(listener);
  modalClosed(box());
  expect(listener).not.toHaveBeenCalled();
});

test("closing a window twice tells listeners once", () => {
  const listener = vi.fn();
  listen(listener);
  const modal = open(box(), 1);
  modalClosed(modal);
  modalClosed(modal);
  expect(listener).toHaveBeenCalledTimes(2);
});

test("a listener that stops listening while being told hears no more, and the next one still hears", () => {
  const self = vi.fn(() => stopSelf());
  const later = vi.fn();
  const stopSelf = listen(self);
  listen(later);
  const modal = open(box(), 1);
  modalClosed(modal);
  expect(self).toHaveBeenCalledTimes(1);
  expect(later).toHaveBeenCalledTimes(2);
});

test("a listener stopped by another while an opening is being told still hears that opening", () => {
  const removed = vi.fn();
  listen(() => stopRemoved());
  const stopRemoved = listen(removed);
  const modal = open(box(), 1);
  expect(removed).toHaveBeenCalledTimes(1);
  modalClosed(modal);
  expect(removed).toHaveBeenCalledTimes(1);
});

test("a listener stopped by another while a closing is being told still hears that closing", () => {
  const modal = open(box(), 1);
  const removed = vi.fn();
  listen(() => stopRemoved());
  const stopRemoved = listen(removed);
  modalClosed(modal);
  expect(removed).toHaveBeenCalledTimes(1);
});

test("a listener added while others are being told hears from the next change on", () => {
  const added = vi.fn();
  let adding = true;
  listen(() => {
    if (adding) listen(added);
    adding = false;
  });
  const modal = open(box(), 1);
  expect(added).not.toHaveBeenCalled();
  modalClosed(modal);
  expect(added).toHaveBeenCalledTimes(1);
});

test("a stopped listener hears nothing more", () => {
  const listener = vi.fn();
  const stop = listen(listener);
  const modal = open(box(), 1);
  stop();
  modalClosed(modal);
  expect(listener).toHaveBeenCalledTimes(1);
});

test("nothing is under a window while none is open", () => {
  expect(underModal(box())).toBe(false);
});

test("what is outside the open window is under it", () => {
  open(box(), 1);
  expect(underModal(box())).toBe(true);
});

test("what is inside the open window is not under it", () => {
  const modal = open(box(), 1);
  expect(underModal(box(box(modal)))).toBe(false);
  expect(underModal(modal)).toBe(false);
});

test("what is inside an earlier window is under the latest one, in either opening order", () => {
  const earlier = box();
  const later = box();
  open(later, 2);
  open(earlier, 1);
  expect(underModal(box(earlier))).toBe(true);
  expect(underModal(box(later))).toBe(false);
});

test("closing the latest window leaves what is inside the earlier one free", () => {
  const earlier = open(box(), 1);
  const later = open(box(), 2);
  const inside = box(earlier);
  modalClosed(later);
  expect(underModal(inside)).toBe(false);
});

test("an element slotted into the open window is not under it", () => {
  const host = box();
  const root = host.attachShadow({ mode: "open" });
  const modal = open(box(root), 1);
  modal.appendChild(document.createElement("slot"));
  const slotted = box(host);
  expect(slotted.assignedSlot).not.toBeNull();
  expect(underModal(slotted)).toBe(false);
});

test("an element slotted into a component outside the open window is under it", () => {
  open(box(), 1);
  const host = box();
  host.attachShadow({ mode: "open" }).appendChild(document.createElement("slot"));
  expect(underModal(box(host))).toBe(true);
});

test("an element inside a component's own drawing, inside the open window, is not under it", () => {
  const modal = open(box(), 1);
  const root = box(modal).attachShadow({ mode: "open" });
  expect(underModal(box(root))).toBe(false);
});

test("no window is inside an element while none is open", () => {
  expect(openModalsInside(box())).toEqual([]);
});

test("the windows inside an element are the open ones drawn within it, latest first, whatever order they opened in", () => {
  const host = box();
  const root = host.attachShadow({ mode: "open" });
  const middle = open(box(box(root)), 2);
  open(box(), 4);
  const latest = open(box(middle), 3);
  const earliest = open(box(box(root).attachShadow({ mode: "open" })), 1);
  expect(openModalsInside(host)).toEqual([latest, middle, earliest]);
  modalClosed(middle);
  expect(openModalsInside(host)).toEqual([latest, earliest]);
});

test("an element is not a window inside itself", () => {
  const host = open(box(), 1);
  expect(openModalsInside(host)).toEqual([]);
});

test("a window slotted into an element is inside it, wherever its own parent is", () => {
  const outer = box();
  const host = box(outer.attachShadow({ mode: "open" }));
  host.appendChild(document.createElement("slot"));
  const slotted = open(box(outer), 1);
  expect(slotted.assignedSlot?.parentNode).toBe(host);
  expect(openModalsInside(host)).toEqual([slotted]);
});

test("a window is open only between its opening and its closing", () => {
  expect(modalOpen()).toBe(false);
  const modal = open(box(), 1);
  expect(modalOpen()).toBe(true);
  modalClosed(modal);
  expect(modalOpen()).toBe(false);
});

function openPopover(parent: Node = document.body): HTMLElement {
  const popover = box(parent);
  popover.popover = "manual";
  popover.showPopover();
  return popover;
}

test("nothing is in front while no popup or window is open", () => {
  box().popover = "manual";
  document.body.appendChild(document.createElement("dialog"));
  expect(surfaceOutside(box())).toBe(false);
});

test("an open popup elsewhere is in front", () => {
  openPopover();
  expect(surfaceOutside(box())).toBe(true);
});

test("an open popup holding the element is not in front of it", () => {
  const popover = openPopover();
  const root = box(popover).attachShadow({ mode: "open" });
  expect(surfaceOutside(box(root))).toBe(false);
});

test("an open modal dialog inside a component's drawing, not holding the element, is in front", () => {
  const root = box().attachShadow({ mode: "open" });
  const dialog = document.createElement("dialog");
  root.appendChild(dialog);
  dialog.showModal();
  try {
    expect(surfaceOutside(box())).toBe(true);
  } finally {
    dialog.close();
  }
});

test("an open modal dialog drawn around the element's slot, as a wt-dialog draws it, is not in front", () => {
  const host = box();
  const root = host.attachShadow({ mode: "open" });
  const dialog = document.createElement("dialog");
  dialog.appendChild(document.createElement("slot"));
  root.appendChild(dialog);
  const slotted = box(host);
  dialog.showModal();
  try {
    expect(surfaceOutside(slotted)).toBe(false);
  } finally {
    dialog.close();
  }
});

test("a dialog shown without being modal is not in front", () => {
  const dialog = document.createElement("dialog");
  document.body.appendChild(dialog);
  dialog.show();
  expect(surfaceOutside(box())).toBe(false);
});

/** A component drawing its own modal `<dialog>` around a slot, as a wt-dialog does, opened as a
 * tracked window. */
function trackedWindow(order: number): { host: HTMLElement; dialog: HTMLDialogElement } {
  const host = box();
  const dialog = document.createElement("dialog");
  dialog.appendChild(document.createElement("slot"));
  host.attachShadow({ mode: "open" }).appendChild(dialog);
  dialog.showModal();
  onTestFinished(() => dialog.close());
  open(host, order);
  return { host, dialog };
}

test("an earlier tracked window's dialog is not in front of what is inside the later one", () => {
  trackedWindow(1);
  const { host } = trackedWindow(2);
  expect(surfaceOutside(box(host))).toBe(false);
});

test("an open popup outside the later tracked window is still in front of what is inside it", () => {
  trackedWindow(1);
  const { host } = trackedWindow(2);
  openPopover();
  expect(surfaceOutside(box(host))).toBe(true);
});

test("an open popup drawn inside an earlier tracked window's component still counts, though the later window covers it", () => {
  const earlier = trackedWindow(1);
  openPopover(earlier.host.shadowRoot!);
  const { host } = trackedWindow(2);
  expect(surfaceOutside(box(host))).toBe(true);
});

test("a modal dialog no tracked window draws is in front, even with tracked windows open", () => {
  const { host } = trackedWindow(1);
  const dialog = document.createElement("dialog");
  document.body.appendChild(dialog);
  dialog.showModal();
  onTestFinished(() => dialog.close());
  expect(surfaceOutside(box(host))).toBe(true);
});

test("a popup shown, as a step sheet shows its own, before the tracked window holding the element is not in front of it", () => {
  surfaceShown(openPopover());
  const { host } = trackedWindow(1);
  expect(surfaceOutside(box(host))).toBe(false);
});

test("a popup shown, as a step sheet shows its own, after the tracked window holding the element is in front of it", () => {
  const { host } = trackedWindow(1);
  surfaceShown(openPopover());
  expect(surfaceOutside(box(host))).toBe(true);
});

test("a popup shown, as a step sheet shows its own, before a tracked window is in front of what no window holds", () => {
  surfaceShown(openPopover());
  trackedWindow(1);
  expect(surfaceOutside(box())).toBe(true);
});

test("a popup shown again, as a step sheet shows its own, after the tracked window holding the element is in front of it", () => {
  const popover = openPopover();
  surfaceShown(popover);
  const { host } = trackedWindow(1);
  popover.hidePopover();
  popover.showPopover();
  surfaceShown(popover);
  expect(surfaceOutside(box(host))).toBe(true);
});

test("a tracked window raised again over a step sheet's popup puts the popup behind it", () => {
  const { host } = trackedWindow(1);
  surfaceShown(openPopover());
  open(host, 2);
  expect(surfaceOutside(box(host))).toBe(false);
});

test("a tracked window told again of the same opening stays behind a step sheet's popup shown after it", () => {
  const { host } = trackedWindow(1);
  surfaceShown(openPopover());
  open(host, 1);
  expect(surfaceOutside(box(host))).toBe(true);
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

test("a stopped window listener hears nothing", async () => {
  const heard = vi.fn();
  onWindowToggle(heard)();
  const dialog = document.createElement("wt-dialog") as WtDialog;
  document.body.append(dialog);
  dialog.open = true;
  await dialog.updateComplete;
  expect(dialog.shadowRoot!.querySelector("dialog")!.open).toBe(true);
  dialog.open = false;
  await dialog.updateComplete;
  expect(heard).not.toHaveBeenCalled();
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

test("a window raised by a new opening moves last, and one told again of the same opening stays", () => {
  const [first, second] = [named(box(), "first"), named(box(), "second")];
  open(first, 1);
  open(second, 2);
  open(first, 1);
  expect(openIds()).toEqual(["first", "second"]);
  open(first, 3);
  expect(openIds()).toEqual(["second", "first"]);
});

test("a window reported in the state it is already in tells nobody", () => {
  const heard = vi.fn();
  stops.push(onWindowToggle(heard));
  const shown = named(box(), "shown");
  onTestFinished(() => windowToggled(shown, false));
  windowToggled(shown, false);
  expect(heard).not.toHaveBeenCalled();
  windowToggled(shown, true);
  windowToggled(shown, true);
  expect(heard).toHaveBeenCalledTimes(1);
  expect(openIds()).toEqual(["shown"]);
  windowToggled(shown, false);
  windowToggled(shown, false);
  expect(heard).toHaveBeenCalledTimes(2);
  expect(openIds()).toEqual([]);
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

test("drawnInside follows what a node is drawn inside, across shadow roots and slots", () => {
  const host = box();
  const root = host.attachShadow({ mode: "open" });
  const slot = document.createElement("slot");
  const inShadow = box(root);
  inShadow.append(slot);
  const slotted = box(host);
  const outside = box();
  expect(drawnInside(inShadow, host)).toBe(true);
  expect(drawnInside(slot, host)).toBe(true);
  expect(drawnInside(slotted, inShadow)).toBe(true);
  expect(drawnInside(host, host)).toBe(false);
  expect(drawnInside(outside, host)).toBe(false);
});
