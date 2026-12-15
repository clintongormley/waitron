import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { LitElement, html, nothing } from "lit";
import { applyTokens, layerLeaving, type WtRowActions } from "@waitron/ui";
import "@waitron/ui/src/components/wt-row-actions.js";
import { endSlideOf, frames, SLOW_SHEET } from "@waitron/ui/src/test-helpers.js";
import { ShortWindow } from "./order-columns.js";

/** A screen whose head, holding a row menu, moves between two places, as the order's head does. */
class MovingHead extends LitElement {
  static override properties = { inner: { attribute: false } };
  declare inner: boolean;
  readonly short = new ShortWindow(this);
  readonly head = Object.assign(document.createElement("div"), { className: "screen-head" });

  constructor() {
    super();
    this.inner = false;
    this.head.innerHTML = `<wt-row-actions label="More" bottom-sheet style="${SLOW_SHEET}"><button>Edit</button></wt-row-actions>`;
  }

  override render() {
    return html`<div>${this.inner ? nothing : this.head}</div>
      <div>${this.inner ? this.head : nothing}</div>`;
  }
}
customElements.define("order-columns-moving-head", MovingHead);

let el: MovingHead;

beforeEach(async () => {
  await page.viewport(390, 844);
  el = document.createElement("order-columns-moving-head") as MovingHead;
  document.body.append(el);
  applyTokens(el);
  await el.updateComplete;
});
afterEach(async () => {
  el.remove();
  await page.viewport(1280, 900);
});

const menu = () => el.head.querySelector<WtRowActions>("wt-row-actions")!;
const layer = () => menu().shadowRoot!.querySelector<HTMLElement>("[popover]")!;
const expanded = () => menu().shadowRoot!.querySelector("button")!.getAttribute("aria-expanded");

async function opened(): Promise<void> {
  menu().show();
  await frames(3);
  await endSlideOf(menu());
  expect([layer().matches(":popover-open"), expanded()]).toEqual([true, "true"]);
}

async function moveHead(): Promise<void> {
  el.inner = !el.inner;
  await el.updateComplete;
  await frames(2);
}

it("moving the head keeps an open row menu open", async () => {
  await opened();
  await moveHead();
  expect(el.head.parentElement).toBe([...el.renderRoot.children].at(-1));
  expect([layer().matches(":popover-open"), expanded()]).toEqual([true, "true"]);
});

it("moving the head leaves a row menu that is sliding away closed", async () => {
  await opened();
  menu().hide();
  await frames(2);
  expect([layerLeaving(layer()), expanded()]).toEqual([true, "false"]);
  await moveHead();
  await endSlideOf(menu());
  expect([layer().matches(":popover-open"), expanded()]).toEqual([false, "false"]);
});
