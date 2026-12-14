import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { LitElement, html, nothing, render } from "lit";
import { applyTokens, type WtDialog, type WtStepSheet } from "@waitron/ui";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import { endSlideOf, frames } from "@waitron/ui/src/test-helpers.js";
import { deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { leavingSheet } from "./leaving-sheet.js";
import { expectSlidesAway } from "./test-helpers.js";

let owner: HTMLElement;

class LeavingSheetHost extends LitElement {
  static override properties = { view: { attribute: false } };
  view: unknown = nothing;
  override render() {
    return html`${leavingSheet(this.view)}`;
  }
}
customElements.define("test-leaving-sheet-host", LeavingSheetHost);

beforeEach(async () => {
  await page.viewport(390, 844);
  owner = document.createElement("div");
  owner.style.setProperty("--wt-duration-move", "9s");
  document.body.append(owner);
  applyTokens(owner);
});
afterEach(async () => {
  owner.remove();
  await commands.emulateReducedMotion(false);
  await page.viewport(1280, 900);
});

const sheetIn = () => owner.querySelector<WtStepSheet>("wt-step-sheet");
const layerOf = (sheet: WtStepSheet) =>
  sheet.shadowRoot!.querySelector<HTMLElement>("[part=layer]")!;

const draw = (view: unknown) => render(html`${leavingSheet(view)}`, owner);
const drawNothing = () => draw(nothing);

/** Draws the owner's sheet, whose one answer calls `answer`, with a manager's PIN window beside it. */
function drawSheet(answer: () => void, pin = false): void {
  draw(
    html`<wt-step-sheet open heading="Why?">
        <button @click=${answer}>Dropped</button> </wt-step-sheet
      >${pin ? html`<wt-dialog open heading="PIN"></wt-dialog>` : nothing}`,
  );
}

async function shown(answer = () => {}, pin = false): Promise<WtStepSheet> {
  drawSheet(answer, pin);
  const sheet = sheetIn()!;
  await sheet.updateComplete;
  await endSlideOf(sheet);
  return sheet;
}

it("is closed at once and keeps the sheet until it has slid away", async () => {
  const sheet = await shown();
  sheet.querySelector("button")!.focus();
  drawNothing();
  expect(sheet.open).toBe(false);
  expect(deepActiveElement()).toBe(document.body);
  await frames(2);
  drawNothing();
  expect(sheetIn()).toBe(sheet);
  expect(sheet.textContent).toContain("Dropped");
  expect(layerOf(sheet).matches(":popover-open")).toBe(true);
  expect(layerOf(sheet).inert).toBe(true);
  await endSlideOf(sheet);
  expect(sheetIn()).toBeNull();
});

it("goes at once with reduced motion", async () => {
  await commands.emulateReducedMotion(true);
  await shown();
  drawNothing();
  expect(sheetIn()).toBeNull();
});

it("opened again halfway, is drawn afresh and answers its own taps", async () => {
  const first = vi.fn();
  const second = vi.fn();
  const old = await shown(first);
  drawNothing();
  await frames(2);
  drawSheet(second);
  const sheet = sheetIn()!;
  expect(sheet).not.toBe(old);
  expect(old.isConnected).toBe(false);
  await sheet.updateComplete;
  await endSlideOf(sheet);
  expect(sheetIn()).toBe(sheet);
  sheet.querySelector("button")!.click();
  expect([first.mock.calls.length, second.mock.calls.length]).toEqual([0, 1]);
});

it("lets a manager's PIN window beside the sheet go at once", async () => {
  const sheet = await shown(undefined, true);
  expect(owner.querySelector<WtDialog>("wt-dialog")).not.toBeNull();
  drawNothing();
  expect(owner.querySelector("wt-dialog")).toBeNull();
  expect(sheetIn()).toBe(sheet);
  await endSlideOf(sheet);
  expect(sheetIn()).toBeNull();
});

it("leaves nothing behind when the page goes halfway", async () => {
  await shown();
  drawNothing();
  await frames(2);
  owner.remove();
  await expect.poll(sheetIn).toBeNull();
});

it("redrawn as something else halfway, lets the sheet go without an error", async () => {
  const errors: unknown[] = [];
  const caught = (event: PromiseRejectionEvent) => {
    errors.push(event.reason);
    event.preventDefault();
  };
  window.addEventListener("unhandledrejection", caught);
  try {
    const sheet = await shown();
    drawNothing();
    await frames(2);
    render(html`<p>Order</p>`, owner);
    expect(sheet.isConnected).toBe(false);
    await frames(2);
    expect(errors).toEqual([]);
  } finally {
    window.removeEventListener("unhandledrejection", caught);
  }
});

const sheetTemplate = html`<wt-step-sheet open heading="Why?"
  ><button>Dropped</button></wt-step-sheet
>`;
const hostSheet = (host: LeavingSheetHost) =>
  host.shadowRoot!.querySelector<WtStepSheet>("wt-step-sheet");

/** A host whose sheet was closed, then taken out of the page with it before it had slid away. */
async function hostTakenOutHalfway(): Promise<{ host: LeavingSheetHost; sheet: WtStepSheet }> {
  const host = document.createElement("test-leaving-sheet-host") as LeavingSheetHost;
  owner.append(host);
  host.view = sheetTemplate;
  await host.updateComplete;
  const sheet = hostSheet(host)!;
  await sheet.updateComplete;
  await endSlideOf(sheet);
  host.view = nothing;
  await host.updateComplete;
  expect(sheet.open).toBe(false);
  host.remove();
  await frames(2);
  return { host, sheet };
}

it("taken out of the page halfway, holds nothing stale when put back", async () => {
  const { host } = await hostTakenOutHalfway();
  owner.append(host);
  await expect.poll(() => hostSheet(host)).toBeNull();
});

it("taken out of the page halfway and given a sheet while out, draws that one afresh", async () => {
  const { host, sheet: old } = await hostTakenOutHalfway();
  host.view = sheetTemplate;
  await host.updateComplete;
  owner.append(host);
  const sheet = hostSheet(host)!;
  expect(sheet).not.toBe(old);
  expect(sheet.open).toBe(true);
});

it("taken out of the page halfway and given nothing again while out, holds nothing stale", async () => {
  const { host } = await hostTakenOutHalfway();
  host.requestUpdate();
  await host.updateComplete;
  owner.append(host);
  await expect.poll(() => hostSheet(host)).toBeNull();
});

/** Settles once the browser has delivered `native`'s own `close` event, the last report a closing
 * window hears. */
const closeOf = (native: HTMLDialogElement) =>
  new Promise((resolve) => native.addEventListener("close", resolve, { once: true }));

/** Settles once every window closed by now has had its `close` event: the browser delivers them in
 * order, so a dialog closed after them hears its own last. */
async function closeReportsDelivered(): Promise<void> {
  const probe = document.createElement("dialog");
  document.body.append(probe);
  probe.show();
  const closed = closeOf(probe);
  probe.close();
  await closed;
  probe.remove();
}

/** Draws a modal sheet, or a window holding a rising panel, that the owner takes out on Escape. */
async function shownWindow(kind: "modal sheet" | "panel window") {
  const close = () => drawNothing();
  draw(
    kind === "modal sheet"
      ? html`<wt-step-sheet open modal heading="Seated today" @wt-step-sheet-dismiss=${close}
          ><button>Done</button></wt-step-sheet
        >`
      : html`<wt-dialog open heading="PIN" .beforeClose=${async () => (close(), false)}
          ><wt-full-screen-panel rising body-label="PIN"
            ><button>Done</button></wt-full-screen-panel
          ></wt-dialog
        >`,
  );
  const host = owner.querySelector<HTMLElement>("wt-step-sheet, wt-dialog")!;
  await (host as WtDialog).updateComplete;
  const dialog = (
    kind === "modal sheet" ? host.shadowRoot!.querySelector<WtDialog>("wt-dialog")! : host
  ) as WtDialog;
  await dialog.updateComplete;
  const native = dialog.shadowRoot!.querySelector("dialog")!;
  const sheet = (dialog.querySelector("wt-full-screen-panel") ?? native) as HTMLElement;
  await endSlideOf(host);
  return { host, dialog, native, sheet };
}

it.each(["modal sheet", "panel window"] as const)(
  "a %s its owner takes out on Escape is closed at once and kept, inert, until it has slid away",
  async (kind) => {
    const { host, dialog, native, sheet } = await shownWindow(kind);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(native.matches(":modal")).toBe(false));
    expect(dialog.open).toBe(false);
    expect(sheet.getAnimations().length).toBeGreaterThan(0);
    await expectSlidesAway(host);
  },
);

it.each(["modal sheet", "panel window"] as const)(
  "a %s its owner takes out on Escape reports no close of its own and leaves focus to its owner",
  async (kind) => {
    const before = document.createElement("button");
    before.textContent = "Opener";
    owner.before(before);
    before.focus();
    const { host, dialog, native } = await shownWindow(kind);
    const closes = vi.fn();
    dialog.addEventListener("wt-close", closes);
    const closed = closeOf(native);
    host.querySelector("button")!.focus();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(host.inert).toBe(true));
    await expectSlidesAway(host);
    await closed;
    before.remove();
    expect(closes).not.toHaveBeenCalled();
    expect(deepActiveElement()).toBe(document.body);
  },
);

it("a window its owner takes out on its own button goes at once, reporting no close", async () => {
  const { host, dialog } = await shownWindow("modal sheet");
  const closes = vi.fn();
  dialog.addEventListener("wt-close", closes);
  drawNothing();
  expect(host.isConnected).toBe(false);
  await (host as WtStepSheet).updateComplete;
  await dialog.updateComplete;
  await closeReportsDelivered();
  expect(closes).not.toHaveBeenCalled();
});

it("a window its owner takes out on its own button goes at once", async () => {
  const { host } = await shownWindow("modal sheet");
  drawNothing();
  expect(host.isConnected).toBe(false);
});

it.each(["modal sheet", "panel window"] as const)(
  "a %s its owner takes out on Escape goes at once with reduced motion, reporting no close",
  async (kind) => {
    await commands.emulateReducedMotion(true);
    const { host, dialog, native } = await shownWindow(kind);
    const closes = vi.fn();
    dialog.addEventListener("wt-close", closes);
    const closed = closeOf(native);
    await userEvent.keyboard("{Escape}");
    await closed;
    expect(host.isConnected).toBe(false);
    expect(closes).not.toHaveBeenCalled();
  },
);

it("a plain window, which has no slide in, its owner takes out on Escape goes at once", async () => {
  const closed = vi.fn(() => drawNothing());
  draw(
    html`<wt-dialog open heading="PIN" .beforeClose=${async () => true} @wt-close=${closed}
      ><button>Done</button></wt-dialog
    >`,
  );
  const host = owner.querySelector<WtDialog>("wt-dialog")!;
  await host.updateComplete;
  await endSlideOf(host);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(closed).toHaveBeenCalled());
  expect(host.isConnected).toBe(false);
});
