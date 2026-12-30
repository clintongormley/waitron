import { afterEach, describe, expect, it, vi } from "vitest";
import { LitElement } from "lit";
import { customElement } from "lit/decorators.js";
import type { ManagerDay } from "@waitron/dashboard-modules/hours-ui";
import type { AttendanceApi } from "../api/attendance.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { ManagerDayEditor } from "./manager-day-editor.js";

@customElement("manager-day-editor-probe")
class ManagerDayEditorProbe extends LitElement {
  disabled = false;
  openDayHref?: string;
  readonly restart = vi.fn(async () => undefined);
  readonly reread = vi.fn(async () => undefined);
  readonly openDay = vi.fn();
  readonly editor = new ManagerDayEditor(this, {
    api: () => ({}) as AttendanceApi,
    generation: () => 0,
    refresh: async () => undefined,
    liveReads: async () => undefined,
    viewerId: () => "viewer",
    view: () => null,
    loaded: () => true,
    restart: this.restart,
    reread: this.reread,
  });
  override render() {
    return this.editor.picker({
      personId: "person",
      date: "2026-01-05",
      people: [],
      disabled: this.disabled,
      openDayHref: this.openDayHref,
      select: () => undefined,
      openDay: this.openDay,
    });
  }
}

const day = { view: { revision: "r1", items: [] }, name: "Ana" } as unknown as ManagerDay;

function opener() {
  let render!: () => void;
  const updateComplete = new Promise<void>((resolve) => (render = resolve));
  const focus = vi.fn();
  return { element: { updateComplete, focus } as unknown as HTMLElement, render, focus };
}

async function mount(props: Partial<ManagerDayEditorProbe> = {}) {
  const { el } = await mountWidget<ManagerDayEditorProbe>("manager-day-editor-probe", props);
  return el;
}

afterEach(() => {
  cleanupWidgets();
});

describe("ManagerDayEditor", () => {
  it("returns focus to the opener once it renders after the editor closes", async () => {
    const el = await mount();
    const first = opener();
    el.editor.show(day, first.element);
    await el.updateComplete;
    el.editor.close();
    await el.updateComplete;
    first.render();
    await vi.waitFor(() => expect(first.focus).toHaveBeenCalledTimes(1));
  });

  it("leaves focus alone when the editor opened again before the opener rendered", async () => {
    const el = await mount();
    const first = opener();
    el.editor.show(day, first.element);
    await el.updateComplete;
    el.editor.close();
    await el.updateComplete;
    el.editor.show(day, opener().element);
    await el.updateComplete;
    first.render();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(first.focus).not.toHaveBeenCalled();
  });

  it("reads nothing again while a command is busy", async () => {
    const el = await mount();
    el.editor.commands.busy = true;
    await el.editor.retryRead();
    expect(el.reread).not.toHaveBeenCalled();
    expect(el.restart).not.toHaveBeenCalled();
    el.editor.commands.busy = false;
    await el.editor.retryRead();
    expect(el.reread).toHaveBeenCalledTimes(1);
  });

  it("does not open a day from a disabled Open day button", async () => {
    const el = await mount();
    const button = el.renderRoot.querySelector<HTMLElement>("[data-open-day]")!;
    expect(button.shadowRoot!.querySelector("button")).not.toBeNull();
    expect(button.hasAttribute("data-own-click")).toBe(false);
    el.disabled = true;
    el.requestUpdate();
    await el.updateComplete;
    button.dispatchEvent(new MouseEvent("click"));
    expect(el.openDay).not.toHaveBeenCalled();
    el.disabled = false;
    el.requestUpdate();
    await el.updateComplete;
    button.dispatchEvent(new MouseEvent("click"));
    expect(el.openDay).toHaveBeenCalledTimes(1);
  });

  it("leaves a modified day link click to the browser and handles a plain click in place", async () => {
    const address = "/time-corrections/person/person/day/2026-01-05";
    const el = await mount({ openDayHref: address });
    const button = el.renderRoot.querySelector<HTMLElement>("[data-open-day]")!;
    const anchor = button.shadowRoot!.querySelector("a");
    expect(anchor?.getAttribute("href")).toBe(address);
    expect(button.hasAttribute("data-own-click")).toBe(true);

    // Cancel the test tab's navigation after observing whether the picker cancelled it.
    const prevented: boolean[] = [];
    el.addEventListener("click", (event) => {
      prevented.push(event.defaultPrevented);
      event.preventDefault();
    });
    anchor!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, composed: true, cancelable: true, ctrlKey: true }),
    );
    expect(prevented).toEqual([false]);
    expect(el.openDay).not.toHaveBeenCalled();
    anchor!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, composed: true, cancelable: true }),
    );
    expect(prevented).toEqual([false, true]);
    expect(el.openDay).toHaveBeenCalledTimes(1);
  });
});
