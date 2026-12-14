import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { css, html, render } from "lit";
import { cleanup, host, mount, nextFrame } from "../test-helpers.js";
import "./wt-button.js";
import type { FootMessageDrawing, WtFormActions } from "./wt-form-actions.js";
import {
  footMessage,
  formMessage,
  formMessageStyles,
  setFootMessageDrawing,
} from "./wt-form-actions.js";
import "./wt-form-actions.js";

afterEach(cleanup);

test("places cancel at the left and the primary action at the right", async () => {
  const el = await mount(
    '<wt-form-actions><wt-button slot="cancel">Cancel</wt-button><wt-button variant="primary">Save</wt-button></wt-form-actions>',
  );
  const row = el.shadowRoot!.querySelector<HTMLElement>("[data-actions]")!;
  const cancel = el.querySelector<HTMLElement>('[slot="cancel"]')!;
  const primary = el.querySelector<HTMLElement>("wt-button:not([slot])")!;
  expect(cancel.getBoundingClientRect().left).toBe(row.getBoundingClientRect().left);
  expect(primary.getBoundingClientRect().right).toBe(row.getBoundingClientRect().right);
  expect(cancel.getBoundingClientRect().top).toBe(primary.getBoundingClientRect().top);
});

test("lets a main-group button pushed to the left by its own auto margin, less the empty Cancel place's gap, reach the row's left edge", async () => {
  const el = await mount(
    '<wt-form-actions><wt-button style="margin-inline: calc(-1 * var(--wt-space-2)) auto">No</wt-button><wt-button variant="primary">Yes</wt-button></wt-form-actions>',
  );
  const row = el.shadowRoot!.querySelector<HTMLElement>("[data-actions]")!.getBoundingClientRect();
  const [no, yes] = [...el.querySelectorAll<HTMLElement>("wt-button")].map((button) =>
    button.getBoundingClientRect(),
  );
  expect(no!.left).toBe(row.left);
  expect(yes!.right).toBe(row.right);
  expect(no!.top).toBe(yes!.top);
});

test("stacked, gives each action a row of its own, the row's full width, in the order they are laid out side by side", async () => {
  const el = await mount(
    '<wt-form-actions stacked><wt-button slot="start">Reset</wt-button><wt-button slot="cancel">Cancel</wt-button><wt-button slot="secondary">Draft</wt-button><wt-button variant="primary">Save</wt-button></wt-form-actions>',
  );
  const row = el.shadowRoot!.querySelector<HTMLElement>("[data-actions]")!.getBoundingClientRect();
  const boxes = [...el.querySelectorAll("wt-button")].map((button) =>
    button.getBoundingClientRect(),
  );
  for (const box of boxes) {
    expect(box.left).toBe(row.left);
    expect(box.right).toBe(row.right);
  }
  for (let at = 1; at < boxes.length; at++) {
    expect(boxes[at]!.top).toBeGreaterThan(boxes[at - 1]!.bottom);
  }
  expect(boxes.at(-1)!.bottom).toBe(row.bottom);

  (el as WtFormActions).stacked = false;
  await (el as WtFormActions).updateComplete;
  const [cancel, save] = [
    ...el.querySelectorAll('wt-button[slot="cancel"], wt-button:not([slot])'),
  ];
  expect(cancel!.getBoundingClientRect().top).toBe(save!.getBoundingClientRect().top);
});

test("stacked with one action leaves no room for the empty group", async () => {
  const el = await mount(
    '<wt-form-actions stacked><wt-button slot="cancel">Back</wt-button></wt-form-actions>',
  );
  const row = el.shadowRoot!.querySelector<HTMLElement>("[data-actions]")!.getBoundingClientRect();
  const back = el.querySelector("wt-button")!.getBoundingClientRect();
  expect([back.top, back.bottom]).toEqual([row.top, row.bottom]);
});

test("counts an optional bar above the buttons in the footer height", async () => {
  const el = await mount("<wt-form-actions><wt-button>Save</wt-button></wt-form-actions>");
  const save = el.querySelector("wt-button")!;
  const original = el.getBoundingClientRect();
  const button = save.getBoundingClientRect();
  const bar = document.createElement("div");
  bar.slot = "above";
  bar.style.height = "52px";
  el.prepend(bar);
  expect(bar.getBoundingClientRect().bottom).toBeLessThanOrEqual(save.getBoundingClientRect().top);
  expect(el.getBoundingClientRect().height).toBe(original.height + 52);
  bar.remove();
  expect(el.getBoundingClientRect().height).toBe(original.height);
  expect(save.getBoundingClientRect().top).toBe(button.top);
  expect(save.getBoundingClientRect().right).toBe(button.right);
  el.replaceChildren(bar);
  await vi.waitFor(() => expect(el.getBoundingClientRect().height).toBeGreaterThan(52));
  bar.remove();
  await vi.waitFor(() => expect(el.getBoundingClientRect().height).toBe(0));
});

test("shows a lone start action at the leading edge", async () => {
  const el = await mount(
    '<wt-form-actions><wt-button slot="start">Reset</wt-button></wt-form-actions>',
  );
  const row = el.getBoundingClientRect();
  const start = el.querySelector("wt-button")!.getBoundingClientRect();
  expect(start.width).toBeGreaterThan(0);
  expect(start.left).toBe(row.left);
});

test("keeps a lone primary action on the right", async () => {
  const el = await mount(
    '<wt-form-actions><wt-button variant="primary">Continue</wt-button></wt-form-actions>',
  );
  const row = el.shadowRoot!.querySelector<HTMLElement>("[data-actions]")!;
  const primary = el.querySelector<HTMLElement>("wt-button")!;
  expect(primary.getBoundingClientRect().right).toBe(row.getBoundingClientRect().right);
});

test("shows no message until the form gives one", async () => {
  const el = await mount(
    '<wt-form-actions><wt-button variant="primary">Save</wt-button></wt-form-actions>',
  );
  expect(el.shadowRoot!.querySelector("[data-error]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
});

test("shows a message given as a template with its link, and sends it with wt-form-error", async () => {
  const el = (await mount("<wt-form-actions></wt-form-actions>")) as WtFormActions;
  const sent: unknown[] = [];
  el.addEventListener("wt-form-error", (event) => sent.push(event.detail.message));
  const error = html`Open <a href="https://box.example">https://box.example</a> now.`;
  el.error = error;
  await el.updateComplete;

  const message = el.shadowRoot!.querySelector<HTMLElement>("[data-error]")!;
  expect(message.textContent).toBe("Open https://box.example now.");
  expect(message.querySelector("a")?.getAttribute("href")).toBe("https://box.example");
  expect(sent).toEqual([error]);
});

/** The distinct lines `element`'s text sits on. */
function linesOf(element: Element): number {
  const range = document.createRange();
  range.selectNodeContents(element);
  return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
}

test("draws a link in its message in the link colour", async () => {
  const el = (await mount("<wt-form-actions></wt-form-actions>")) as WtFormActions;
  el.error = html`Open <a href="https://box.example">https://box.example</a>.`;
  await el.updateComplete;
  host.style.setProperty("--wt-color-primary-text", "rgb(24, 25, 26)");

  const link = el.shadowRoot!.querySelector<HTMLElement>("[data-error] a")!;
  expect(getComputedStyle(link).color).toBe("rgb(24, 25, 26)");
});

test("moves a link that fits a line but not the rest of this one to the next line whole, never breaking it at a hyphen", async () => {
  const el = (await mount("<wt-form-actions></wt-form-actions>")) as WtFormActions;
  host.style.width = "800px";
  el.error = html`Open
    <a href="https://box-abcd.waitron.local">https://box-abcd.waitron.local</a>.`;
  await el.updateComplete;
  const link = el.shadowRoot!.querySelector<HTMLElement>("[data-error] a")!;
  const width = link.getBoundingClientRect().width;
  host.style.setProperty("--wt-field-max-width", `${Math.ceil(width) + 10}px`);

  const message = el.shadowRoot!.querySelector<HTMLElement>("[data-error]")!;
  expect(message.getBoundingClientRect().width).toBe(Math.ceil(width) + 10);
  expect(linesOf(message)).toBeGreaterThan(1);
  expect(linesOf(link)).toBe(1);
});

test("keeps a link whole in a message a screen draws itself with only the message's styles", async () => {
  const root = (await mount("<div></div>")).attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [
    formMessageStyles.styleSheet!,
    css`
      a {
        color: rgb(1, 2, 3);
      }
    `.styleSheet!,
  ];
  host.style.width = "800px";
  const address = "https://box-abcd.waitron.local";
  render(formMessage(html`Open <a href=${address}>${address}</a>.`), root);
  const link = root.querySelector<HTMLElement>(".form-message a")!;
  const width = link.getBoundingClientRect().width;
  host.style.width = `${Math.ceil(width) + 10}px`;

  expect(linesOf(link)).toBe(1);
  expect(getComputedStyle(link).color).toBe("rgb(1, 2, 3)");
});

test("wraps a link longer than its message's line within the message", async () => {
  const el = (await mount("<wt-form-actions></wt-form-actions>")) as WtFormActions;
  host.style.width = "200px";
  const address = "https://boxabcdefghijklmnopqrstuvwx.restaurantname.waitron.local";
  el.error = html`Passkeys for the box at <a href=${address}>${address}</a> cannot be used.`;
  await el.updateComplete;

  const message = el.shadowRoot!.querySelector<HTMLElement>("[data-error]")!;
  const link = message.querySelector("a")!;
  expect(message.scrollWidth).toBeLessThanOrEqual(message.clientWidth);
  expect(link.getBoundingClientRect().right).toBeLessThanOrEqual(
    message.getBoundingClientRect().right,
  );
  expect(linesOf(link)).toBeGreaterThan(1);
});

test("announces the form's message on its own line above the actions, from the left edge", async () => {
  const el = (await mount(
    '<wt-form-actions><wt-button slot="cancel">Cancel</wt-button><wt-button variant="primary">Save</wt-button></wt-form-actions>',
  )) as WtFormActions;
  host.style.width = "800px";
  el.error = "Correct the highlighted fields to continue.";
  await el.updateComplete;

  const message = el.shadowRoot!.querySelector<HTMLElement>("[data-error]")!;
  expect(message.getAttribute("role")).toBe("alert");
  expect(message.textContent).toBe("Correct the highlighted fields to continue.");
  const box = message.getBoundingClientRect();
  const primary = el.querySelector<HTMLElement>("wt-button:not([slot])")!.getBoundingClientRect();
  const cancel = el.querySelector<HTMLElement>('[slot="cancel"]')!.getBoundingClientRect();
  const own = el.getBoundingClientRect();
  expect(box.bottom).toBeLessThanOrEqual(primary.top);
  expect(box.bottom).toBeLessThanOrEqual(cancel.top);
  expect(box.left).toBe(own.left);
  expect(box.right).toBe(own.right);
  expect(getComputedStyle(message).textAlign).toBe("start");
});

test("holds its message to the field cap a container sets, while its actions keep the full row", async () => {
  const el = (await mount(
    '<wt-form-actions><wt-button variant="primary">Save</wt-button></wt-form-actions>',
  )) as WtFormActions;
  host.style.width = "800px";
  host.style.setProperty("--wt-field-max-width", "300px");
  el.error = "Correct the highlighted fields to continue.";
  await el.updateComplete;
  const message = el
    .shadowRoot!.querySelector<HTMLElement>("[data-error]")!
    .getBoundingClientRect();
  const own = el.getBoundingClientRect();
  expect(message.left).toBe(own.left);
  expect(message.width).toBe(300);
  expect(el.querySelector<HTMLElement>("wt-button")!.getBoundingClientRect().right).toBe(own.right);
});

test("keeps the primary action on the right while a message shows", async () => {
  const el = (await mount(
    '<wt-form-actions><wt-button variant="primary">Save</wt-button></wt-form-actions>',
  )) as WtFormActions;
  el.error = "Correct the highlighted fields to continue.";
  await el.updateComplete;
  const row = el.shadowRoot!.querySelector<HTMLElement>("[data-actions]")!;
  const primary = el.querySelector<HTMLElement>("wt-button")!;
  expect(primary.getBoundingClientRect().right).toBe(row.getBoundingClientRect().right);
});

test("on a narrow (320 px) row too, puts the message on its own line above the actions, within the row's width", async () => {
  const el = (await mount(
    '<wt-form-actions><wt-button slot="cancel">Cancel</wt-button><wt-button variant="primary">Save</wt-button></wt-form-actions>',
  )) as WtFormActions;
  host.style.width = "320px";
  el.error = "Correct the highlighted fields to continue.";
  await el.updateComplete;

  const message = el
    .shadowRoot!.querySelector<HTMLElement>("[data-error]")!
    .getBoundingClientRect();
  const primary = el.querySelector<HTMLElement>("wt-button:not([slot])")!.getBoundingClientRect();
  const row = el.shadowRoot!.querySelector<HTMLElement>("[data-actions]")!.getBoundingClientRect();
  expect(message.bottom).toBeLessThanOrEqual(primary.top);
  expect(message.right).toBeLessThanOrEqual(row.right);
  expect(primary.right).toBe(row.right);
});

test("on a narrow (320 px) row, keeps cancel level with the primary action below the message", async () => {
  const el = (await mount(
    '<wt-form-actions><wt-button slot="cancel">Cancel</wt-button><wt-button variant="primary">Save</wt-button></wt-form-actions>',
  )) as WtFormActions;
  host.style.width = "320px";
  el.error = "Correct the highlighted fields to continue.";
  await el.updateComplete;

  const message = el
    .shadowRoot!.querySelector<HTMLElement>("[data-error]")!
    .getBoundingClientRect();
  const cancel = el.querySelector<HTMLElement>('[slot="cancel"]')!.getBoundingClientRect();
  const primary = el.querySelector<HTMLElement>("wt-button:not([slot])")!.getBoundingClientRect();
  expect(message.bottom).toBeLessThanOrEqual(primary.top);
  expect(cancel.top).toBe(primary.top);
  expect(cancel.bottom).toBe(primary.bottom);
});

test("puts the message above a lone cancel action", async () => {
  const el = (await mount(
    '<wt-form-actions><wt-button slot="cancel">Close</wt-button></wt-form-actions>',
  )) as WtFormActions;
  host.style.width = "800px";
  el.error = "That agent was already paired.";
  await el.updateComplete;

  const message = el
    .shadowRoot!.querySelector<HTMLElement>("[data-error]")!
    .getBoundingClientRect();
  const cancel = el.querySelector<HTMLElement>('[slot="cancel"]')!.getBoundingClientRect();
  expect(message.bottom).toBeLessThanOrEqual(cancel.top);
  expect(message.left).toBe(cancel.left);
});

test("shows no message of its own while its container shows it", async () => {
  const el = (await mount(
    '<wt-form-actions><wt-button variant="primary">Save</wt-button></wt-form-actions>',
  )) as WtFormActions;
  el.showError = false;
  el.error = "Correct the highlighted fields to continue.";
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-error]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
});

test("reports each change of its message to its container", async () => {
  const el = (await mount(
    '<wt-form-actions><wt-button variant="primary">Save</wt-button></wt-form-actions>',
  )) as WtFormActions;
  const seen: string[] = [];
  const composed: boolean[] = [];
  host.addEventListener("wt-form-error", (event) => {
    seen.push((event as CustomEvent<{ message: string }>).detail.message);
    composed.push(event.composed);
  });
  el.error = "Correct the highlighted fields to continue.";
  await el.updateComplete;
  el.error = "";
  await el.updateComplete;
  expect(seen).toEqual(["Correct the highlighted fields to continue.", ""]);
  expect(composed).toEqual([true, true]);
});

test("reports nothing when only whether it shows its message changes", async () => {
  const el = (await mount(
    '<wt-form-actions error="Check the name."><wt-button variant="primary">Save</wt-button></wt-form-actions>',
  )) as WtFormActions;
  await el.updateComplete;
  const seen: unknown[] = [];
  host.addEventListener("wt-form-error", (event) => seen.push(event.detail.message));
  el.showError = false;
  await el.updateComplete;
  expect(seen).toEqual([]);
});

test("paints the message from the danger token", async () => {
  const el = (await mount(
    '<wt-form-actions><wt-button variant="primary">Save</wt-button></wt-form-actions>',
  )) as WtFormActions;
  el.error = "Correct the highlighted fields to continue.";
  await el.updateComplete;
  host.style.setProperty("--wt-color-danger", "rgb(1, 2, 3)");

  const message = getComputedStyle(el.shadowRoot!.querySelector<HTMLElement>("[data-error]")!);
  expect(message.color).toBe("rgb(1, 2, 3)");
});

test("spaces direct Cancel and Delete controls with the shared token and wraps them", async () => {
  const el = await mount(
    '<wt-form-actions><wt-button slot="cancel">Cancel</wt-button><wt-button slot="cancel" variant="danger">Delete</wt-button><wt-button>Save</wt-button></wt-form-actions>',
  );
  host.style.width = "320px";
  host.style.setProperty("--wt-space-2", "13px");
  const [cancel, remove, save] = [...el.querySelectorAll<HTMLElement>("wt-button")];
  const first = cancel!.getBoundingClientRect();
  const second = remove!.getBoundingClientRect();
  expect(second.left - first.right).toBe(13);
  expect(second.right).toBeLessThan(save!.getBoundingClientRect().left);
  host.style.width = "180px";
  const wrapped = remove!.getBoundingClientRect();
  expect(wrapped.left).toBe(cancel!.getBoundingClientRect().left);
  expect(wrapped.top - cancel!.getBoundingClientRect().bottom).toBe(13);
  expect(save!.getBoundingClientRect().right).toBe(el.getBoundingClientRect().right);
});

const TALL_FORM = `<div data-scroller style="height: 200px; overflow-y: auto">
  <div style="height: 1000px">Fields</div>
  <wt-form-actions error="Correct the highlighted fields to continue."><wt-button slot="cancel">Cancel</wt-button><wt-button variant="primary">Save</wt-button></wt-form-actions>
</div>`;

async function mountTallForm() {
  const scroller = (await mount(TALL_FORM)) as HTMLElement;
  const el = scroller.querySelector<WtFormActions>("wt-form-actions")!;
  await el.updateComplete;
  return { scroller, el };
}

test("stays at the bottom of whatever scrolls, message above its buttons, until the form's end", async () => {
  const { scroller, el } = await mountTallForm();
  const box = scroller.getBoundingClientRect();
  expect(el.getBoundingClientRect().bottom).toBe(box.bottom);
  const message = el
    .shadowRoot!.querySelector<HTMLElement>("[data-error]")!
    .getBoundingClientRect();
  const save = el.querySelector<HTMLElement>("wt-button:not([slot])")!.getBoundingClientRect();
  expect(message.top).toBeGreaterThanOrEqual(box.top);
  expect(message.bottom).toBeLessThanOrEqual(save.top);
  expect(save.bottom).toBeLessThanOrEqual(box.bottom);

  scroller.scrollTop = scroller.scrollHeight;
  const block = scroller.firstElementChild!.getBoundingClientRect();
  expect(el.getBoundingClientRect().top).toBe(block.bottom);
});

test("scrolled into view while held, brings its place at the form's end into view, with what is said just above it", async () => {
  const scroller = (await mount(`<div style="height: 200px; overflow-y: auto">
    <div style="height: 1000px">Fields</div>
    <p data-said style="margin: 0; height: 30px">Refused</p>
    <wt-form-actions><wt-button variant="primary">Save</wt-button></wt-form-actions>
  </div>`)) as HTMLElement;
  const row = scroller.querySelector<WtFormActions>("wt-form-actions")!;
  await row.updateComplete;
  const said = scroller.querySelector<HTMLElement>("[data-said]")!;
  expect(row.getBoundingClientRect().bottom, "held at the scroller's foot").toBe(
    scroller.getBoundingClientRect().bottom,
  );

  row.scrollIntoView({ block: "nearest" });

  const view = scroller.getBoundingClientRect();
  const box = said.getBoundingClientRect();
  expect(box.top).toBeGreaterThanOrEqual(view.top);
  expect(box.bottom).toBe(row.getBoundingClientRect().top);
  expect(row.getBoundingClientRect().bottom).toBe(view.bottom);
  expect(getComputedStyle(row).position, "held again afterwards").toBe("sticky");
  expect(row.style.position).toBe("");
});

test("scrolled into view while a screen holds it with an important inline position, still scrolls, and keeps that position and its priority", async () => {
  const scroller = (await mount(`<div style="height: 200px; overflow-y: auto">
    <div style="height: 1000px">Fields</div>
    <p data-said style="margin: 0; height: 30px">Refused</p>
    <wt-form-actions style="position: sticky !important"><wt-button variant="primary">Save</wt-button></wt-form-actions>
  </div>`)) as HTMLElement;
  const row = scroller.querySelector<WtFormActions>("wt-form-actions")!;
  await row.updateComplete;

  row.scrollIntoView({ block: "nearest" });

  const said = scroller.querySelector<HTMLElement>("[data-said]")!.getBoundingClientRect();
  expect(said.bottom).toBe(row.getBoundingClientRect().top);
  expect(row.style.position).toBe("sticky");
  expect(row.style.getPropertyPriority("position")).toBe("important");
});

test("paints the surface its container names, or the surface token", async () => {
  const el = await mount(
    '<wt-form-actions><wt-button variant="primary">Save</wt-button></wt-form-actions>',
  );
  host.style.setProperty("--wt-color-surface", "rgb(7, 8, 9)");
  expect(getComputedStyle(el).backgroundColor).toBe("rgb(7, 8, 9)");
  host.style.setProperty("--wt-form-actions-surface", "rgb(10, 11, 12)");
  expect(getComputedStyle(el).backgroundColor).toBe("rgb(10, 11, 12)");
});

test("pads its block ends with the shared space token", async () => {
  const el = await mount(
    '<wt-form-actions><wt-button variant="primary">Save</wt-button></wt-form-actions>',
  );
  host.style.setProperty("--wt-space-2", "13px");
  const style = getComputedStyle(el);
  const bar = getComputedStyle(el.shadowRoot!.querySelector<HTMLElement>("[data-bar]")!);
  expect([bar.paddingTop, style.paddingBottom, style.position]).toEqual(["13px", "13px", "sticky"]);
});

test("under an ancestor that marks the row as laid out in place (as a dialog's footer does), keeps its place: not held, no padding, line or background", async () => {
  const el = await mount(
    '<div><wt-form-actions><wt-button variant="primary">Save</wt-button></wt-form-actions></div>',
  );
  host.style.setProperty("--wt-space-2", "13px");
  host.style.setProperty("--wt-form-actions-in-place", "true");
  const row = el.querySelector("wt-form-actions")!;
  const style = getComputedStyle(row);
  const bar = getComputedStyle(row.shadowRoot!.querySelector<HTMLElement>("[data-bar]")!);
  expect(style.position).toBe("static");
  expect([bar.paddingTop, style.paddingBottom, bar.borderTopWidth]).toEqual(["0px", "0px", "0px"]);
  expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
});

/** A 200 px scroller: two fields, the second at 150–170 px, under the held row with its message. */
const FIELDS_ABOVE_ROW = `<div style="height: 200px; overflow-y: auto">
  <input aria-label="First" style="display: block; height: 20px; box-sizing: border-box" />
  <div style="height: 130px"></div>
  <input aria-label="Second" style="display: block; height: 20px; box-sizing: border-box" />
  <div style="height: 800px"></div>
  <input aria-label="Last" style="display: block; height: 20px; box-sizing: border-box" />
  <div style="height: 800px"></div>
  <wt-form-actions error="Correct the highlighted fields to continue."><wt-button variant="primary">Save</wt-button></wt-form-actions>
</div>`;

async function mountFieldsAboveRow() {
  const scroller = (await mount(FIELDS_ABOVE_ROW)) as HTMLElement;
  const row = scroller.querySelector<WtFormActions>("wt-form-actions")!;
  await row.updateComplete;
  const [first, second, last] = [...scroller.querySelectorAll("input")];
  return { scroller, row, first: first!, second: second!, last: last! };
}

/** Waits until `field` lies wholly inside `scroller`'s view and above `row`. */
async function expectClearOfRow(scroller: HTMLElement, row: HTMLElement, field: HTMLElement) {
  await vi.waitFor(() => {
    const box = field.getBoundingClientRect();
    expect(box.top).toBeGreaterThanOrEqual(scroller.getBoundingClientRect().top);
    expect(box.bottom).toBeLessThanOrEqual(row.getBoundingClientRect().top);
  });
}

test("scrolls a field Tab reaches under the held row until it is clear of the row", async () => {
  const { scroller, row, first, second } = await mountFieldsAboveRow();
  expect(second.getBoundingClientRect().bottom).toBeGreaterThan(row.getBoundingClientRect().top);
  first.focus();
  await userEvent.tab();
  expect(document.activeElement).toBe(second);
  await expectClearOfRow(scroller, row, second);
});

test("scrolls a field focused below the view clear of the held row, not just into the view", async () => {
  const { scroller, row, last } = await mountFieldsAboveRow();
  // The browser brings a focused field to the middle of a view this short, under the row.
  scroller.style.height = "120px";
  last.focus();
  await expectClearOfRow(scroller, row, last);
});

test("scrolls what scrolls under it, past a shadow root and an element between that lets its content overflow", async () => {
  const scroller = (await mount(
    '<div style="height: 200px; overflow-y: auto"><div style="height: 50px"></div></div>',
  )) as HTMLElement;
  const root = scroller.firstElementChild!.attachShadow({ mode: "open" });
  root.innerHTML = FIELDS_ABOVE_ROW.replace(/^<div[^>]*>|<\/div>$/g, "");
  const row = root.querySelector<WtFormActions>("wt-form-actions")!;
  await row.updateComplete;
  const [first, second] = root.querySelectorAll("input");
  expect(second!.getBoundingClientRect().bottom).toBeGreaterThan(row.getBoundingClientRect().top);
  first!.focus();
  await userEvent.tab();
  expect(root.activeElement).toBe(second);
  await expectClearOfRow(scroller, row, second!);
});

test("scrolls what scrolls under it, past an element between that clips its content and so cannot scroll", async () => {
  const scroller = (await mount(`<div style="height: 200px; overflow-y: auto">
    <div data-clip style="height: 200px; overflow-y: clip"></div>
    <div style="height: 1000px"></div>
  </div>`)) as HTMLElement;
  const clip = scroller.querySelector<HTMLElement>("[data-clip]")!;
  clip.innerHTML = FIELDS_ABOVE_ROW.replace(/^<div[^>]*>|<\/div>$/g, "");
  const row = clip.querySelector<WtFormActions>("wt-form-actions")!;
  await row.updateComplete;
  const [first, second] = clip.querySelectorAll("input");
  expect(clip.scrollHeight).toBeGreaterThan(clip.clientHeight);
  expect(second!.getBoundingClientRect().bottom).toBeGreaterThan(row.getBoundingClientRect().top);
  first!.focus();
  await userEvent.tab();
  expect(document.activeElement).toBe(second);
  await vi.waitFor(() => expect(scroller.scrollTop).toBeGreaterThan(0));
});

test.each([
  ["", ""],
  [", though the page's body names a scrolling overflow the page takes over", "auto"],
])("scrolls the page when nothing nearer scrolls under it%s", async (_, bodyOverflow) => {
  document.body.style.overflowY = bodyOverflow;
  document.body.style.paddingBottom = "24px";
  onTestFinished(() => {
    document.body.style.overflowY = "";
    document.body.style.paddingBottom = "";
  });
  await mount(`<div>
    <input aria-label="First" style="display: block; height: 20px; box-sizing: border-box" />
    <div data-gap></div>
    <input aria-label="Second" style="display: block; height: 20px; box-sizing: border-box" />
    <div style="height: 3000px"></div>
    <wt-form-actions error="Correct the highlighted fields to continue."><wt-button variant="primary">Save</wt-button></wt-form-actions>
  </div>`);
  const row = host.querySelector<WtFormActions>("wt-form-actions")!;
  await row.updateComplete;
  const [first, second] = host.querySelectorAll("input");
  const gap = host.querySelector<HTMLElement>("[data-gap]")!;
  gap.style.height = `${row.getBoundingClientRect().top + 5 - gap.getBoundingClientRect().top}px`;
  expect(second!.getBoundingClientRect().top).toBeGreaterThan(row.getBoundingClientRect().top);
  first!.focus();
  await userEvent.tab();
  expect(document.activeElement).toBe(second);
  await vi.waitFor(() =>
    expect(second!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      row.getBoundingClientRect().top,
    ),
  );
  expect(document.documentElement.scrollTop).toBeGreaterThan(0);
  const below = row.shadowRoot!.querySelector<HTMLElement>(".below")!;
  expect(getComputedStyle(below).height, "the body's padding is not the page's").toBe("0px");
});

test("does not scroll when focus moves to one of its own buttons", async () => {
  const { scroller, row } = await mountFieldsAboveRow();
  row.querySelector("wt-button")!.shadowRoot!.querySelector("button")!.focus();
  await nextFrame();
  expect(scroller.scrollTop).toBe(0);
});

const HOLDER_STYLE =
  "height: 200px; display: flex; flex-direction: column; justify-content: flex-end";
const ROW = '<wt-form-actions><wt-button variant="primary">Save</wt-button></wt-form-actions>';

/** Each builds, in the scroller, a focusable element that holds the row, and returns it. */
const holders: [string, (scroller: HTMLElement) => HTMLElement][] = [
  [
    "as a child",
    (scroller) => {
      scroller.insertAdjacentHTML(
        "afterbegin",
        `<div tabindex="0" aria-label="Form" style="${HOLDER_STYLE}">${ROW}</div>`,
      );
      return scroller.firstElementChild as HTMLElement;
    },
  ],
  [
    "through a slot, as a dialog's body holds it",
    (scroller) => {
      scroller.insertAdjacentHTML("afterbegin", `<div>${ROW}</div>`);
      const outer = scroller.firstElementChild!.attachShadow({ mode: "open" });
      outer.innerHTML = `<div tabindex="0" aria-label="Form" style="${HOLDER_STYLE}"><slot></slot></div>`;
      return outer.firstElementChild as HTMLElement;
    },
  ],
  [
    "through a slot inside another element's shadow root",
    (scroller) => {
      scroller.insertAdjacentHTML("afterbegin", `<div>${ROW}</div>`);
      const outer = scroller.firstElementChild!.attachShadow({ mode: "open" });
      outer.innerHTML = `<div tabindex="0" aria-label="Form" style="${HOLDER_STYLE}"><div><slot></slot></div></div>`;
      outer.querySelector("div > div")!.attachShadow({ mode: "open" }).innerHTML = "<slot></slot>";
      return outer.firstElementChild as HTMLElement;
    },
  ],
];

test.each(holders)(
  "does not scroll when focus moves to an element that holds it %s",
  async (_, build) => {
    // The holder's bottom, with room for the row below it, lies past the view.
    const scroller = (await mount(`<div style="height: 300px; overflow-y: auto">
      <div style="height: 1000px"></div>
    </div>`)) as HTMLElement;
    const holder = build(scroller);
    scroller.insertAdjacentHTML("afterbegin", '<div style="height: 80px"></div>');
    await scroller.querySelector<WtFormActions>("wt-form-actions")!.updateComplete;
    holder.focus();
    expect(holder.matches(":focus")).toBe(true);
    await nextFrame();
    expect(scroller.scrollTop).toBe(0);
  },
);

test("scrolls nothing for a field above it", async () => {
  const { scroller, row, second } = await mountFieldsAboveRow();
  scroller.scrollTop = 100;
  expect(second.getBoundingClientRect().bottom).toBeLessThan(row.getBoundingClientRect().top);
  second.focus();
  await nextFrame();
  expect(scroller.scrollTop).toBe(100);
});

test("scrolls nothing for a field below it", async () => {
  const scroller = (await mount(`<div style="height: 200px; overflow-y: auto">
    <wt-form-actions><wt-button variant="primary">Save</wt-button></wt-form-actions>
    <div style="height: 100px"></div>
    <input aria-label="Notes" style="display: block; height: 20px; box-sizing: border-box" />
    <div style="height: 1000px"></div>
  </div>`)) as HTMLElement;
  scroller.querySelector("input")!.focus();
  await nextFrame();
  expect(scroller.scrollTop).toBe(0);
});

/** FIELDS_ABOVE_ROW, with a second scroller laid over it whose own field, New, lies where the
 * second field does: a row moved into the second scroller is held over both fields. */
async function mountWithScrollerOver() {
  const frame = (await mount(`<div style="position: relative; height: 200px">
    ${FIELDS_ABOVE_ROW.replace("<div ", "<div data-old ")}
    <div data-new style="position: absolute; inset: 0; overflow-y: auto">
      <div style="height: 150px"></div>
      <input aria-label="New" style="display: block; height: 20px; box-sizing: border-box" />
      <div style="height: 1000px"></div>
    </div>
  </div>`)) as HTMLElement;
  const old = frame.querySelector<HTMLElement>("[data-old]")!;
  const over = frame.querySelector<HTMLElement>("[data-new]")!;
  const row = old.querySelector<WtFormActions>("wt-form-actions")!;
  await row.updateComplete;
  return {
    old,
    over,
    row,
    second: old.querySelectorAll("input")[1]!,
    fresh: over.querySelector("input")!,
  };
}

test("stops watching focus in a parent it has left, and watches its new one", async () => {
  const { old, over, row, second, fresh } = await mountWithScrollerOver();
  over.append(row);
  await nextFrame();
  const box = row.getBoundingClientRect();
  const under = second.getBoundingClientRect();
  expect(under.top, "the old field lies under the moved row").toBeLessThan(box.bottom);
  expect(under.bottom).toBeGreaterThan(box.top);
  second.focus();
  await nextFrame();
  expect([old.scrollTop, over.scrollTop]).toEqual([0, 0]);

  fresh.focus();
  await expectClearOfRow(over, row, fresh);
});

test("measures nothing for a field focused just before it moved to another parent", async () => {
  const { old, over, row, second } = await mountWithScrollerOver();
  second.focus();
  over.append(row);
  await nextFrame();
  expect([old.scrollTop, over.scrollTop]).toEqual([0, 0]);
});

test("measures only the field focused last", async () => {
  const { scroller, first, second } = await mountFieldsAboveRow();
  second.focus();
  first.focus();
  await nextFrame();
  expect(scroller.scrollTop).toBe(0);
});

test("does not scroll for a field its box overlaps while it is laid out in place", async () => {
  const scroller = (await mount(`<div style="height: 200px; overflow-y: auto">
    <div style="--wt-form-actions-in-place: true">
      <input aria-label="Host" style="display: block; height: 40px; box-sizing: border-box" />
      <wt-form-actions style="margin-top: -20px"><wt-button>Check</wt-button></wt-form-actions>
    </div>
    <div style="height: 1000px"></div>
  </div>`)) as HTMLElement;
  const row = scroller.querySelector<WtFormActions>("wt-form-actions")!;
  await row.updateComplete;
  const field = scroller.querySelector("input")!;
  expect(field.getBoundingClientRect().bottom).toBeGreaterThan(row.getBoundingClientRect().top);
  field.focus();
  await nextFrame();
  expect(scroller.scrollTop).toBe(0);
});

test.each([
  ["before", "width: 100px", "width: 50%; margin-inline-start: 50%"],
  ["after", "width: 100px; margin-inline-start: 300px", "width: 50%"],
])(
  "does not scroll for a field beside the held row (%s it) rather than under it",
  async (_, fieldStyle, rowStyle) => {
    const scroller = (await mount(`<div style="height: 200px; width: 400px; overflow-y: auto">
      <div data-gap></div>
      <input aria-label="Name" style="display: block; height: 20px; box-sizing: border-box; ${fieldStyle}" />
      <div style="height: 1000px"></div>
      <wt-form-actions error="Correct the highlighted fields to continue." style="${rowStyle}"><wt-button variant="primary">Save</wt-button></wt-form-actions>
    </div>`)) as HTMLElement;
    const row = scroller.querySelector<WtFormActions>("wt-form-actions")!;
    await row.updateComplete;
    const field = scroller.querySelector("input")!;
    const gap = scroller.querySelector<HTMLElement>("[data-gap]")!;
    gap.style.height = `${row.getBoundingClientRect().top + 5 - gap.getBoundingClientRect().top}px`;
    const box = field.getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    expect(box.top).toBeGreaterThan(rowBox.top);
    expect(box.right <= rowBox.left || box.left >= rowBox.right, "side by side").toBe(true);
    field.focus();
    await nextFrame();
    expect(scroller.scrollTop).toBe(0);
  },
);

test("scrolls a field clear of a row whose parent draws them both in its own modal dialog", async () => {
  const holder = await mount(`<div>${FIELDS_ABOVE_ROW.replace(/^<div[^>]*>|<\/div>$/g, "")}</div>`);
  const root = holder.attachShadow({ mode: "open" });
  root.innerHTML =
    '<dialog style="padding: 0"><div style="height: 200px; width: 300px; overflow-y: auto"><slot></slot></div></dialog>';
  const dialog = root.querySelector("dialog")!;
  dialog.showModal();
  onTestFinished(() => dialog.close());
  const scroller = dialog.querySelector("div")!;
  const row = holder.querySelector<WtFormActions>("wt-form-actions")!;
  await row.updateComplete;
  const [first, second] = holder.querySelectorAll("input");
  expect(second!.getBoundingClientRect().bottom).toBeGreaterThan(row.getBoundingClientRect().top);
  first!.focus();
  await userEvent.tab();
  expect(document.activeElement).toBe(second);
  await expectClearOfRow(scroller, row, second!);
});

const overlays: [string, string, (overlay: HTMLElement) => void][] = [
  [
    "a modal dialog",
    "dialog",
    (overlay) => {
      (overlay as HTMLDialogElement).showModal();
      overlay.querySelector("input")!.focus();
    },
  ],
  [
    "an open popover",
    'div popover="manual"',
    (overlay) => {
      overlay.showPopover();
      overlay.querySelector("input")!.focus();
    },
  ],
];

test.each(overlays)(
  "does not scroll for a field in %s drawn over the held row",
  async (_, tag, open) => {
    const scroller = (await mount(`<div style="height: 200px; overflow-y: auto">
      <div style="height: 1000px"></div>
      <wt-form-actions error="Correct the highlighted fields to continue."><wt-button variant="primary">Save</wt-button></wt-form-actions>
      <${tag} data-overlay style="margin: 0; padding: 0; border: 0; inset: auto"><input aria-label="Editor" style="display: block; width: 300px; height: 20px; box-sizing: border-box" /></${tag.split(" ")[0]}>
    </div>`)) as HTMLElement;
    const row = scroller.querySelector<WtFormActions>("wt-form-actions")!;
    await row.updateComplete;
    const overlay = scroller.querySelector<HTMLElement>("[data-overlay]")!;
    const box = row.getBoundingClientRect();
    overlay.style.top = `${box.top + 5}px`;
    overlay.style.left = `${box.left}px`;
    open(overlay);
    onTestFinished(() => overlay.remove());
    const field = overlay.querySelector("input")!;
    expect(field.matches(":focus")).toBe(true);
    const at = field.getBoundingClientRect();
    expect(at.top).toBeGreaterThan(box.top);
    expect(at.top).toBeLessThan(box.bottom);
    await nextFrame();
    expect([scroller.scrollTop, document.documentElement.scrollTop]).toEqual([0, 0]);
  },
);

test("takes no room, paints nothing and takes no clicks with neither buttons nor a message", async () => {
  const scroller = (await mount(`<div style="height: 200px; overflow-y: auto">
    <div data-content style="height: 1000px">Grid</div>
    <wt-form-actions> </wt-form-actions>
  </div>`)) as HTMLElement;
  const row = scroller.querySelector<WtFormActions>("wt-form-actions")!;
  await row.updateComplete;
  expect(row.getBoundingClientRect().height).toBe(0);
  const box = scroller.getBoundingClientRect();
  expect(document.elementFromPoint(box.left + 20, box.bottom - 4)).toBe(
    scroller.querySelector("[data-content]"),
  );

  row.error = "The routing could not be saved.";
  await row.updateComplete;
  expect(row.getBoundingClientRect().height).toBeGreaterThan(0);
  expect(row.getBoundingClientRect().bottom).toBe(box.bottom);
  expect(row.shadowRoot!.querySelector("[role=alert]")!.textContent).toBe(
    "The routing could not be saved.",
  );

  row.error = "";
  await row.updateComplete;
  expect(row.getBoundingClientRect().height).toBe(0);
});

test("takes room once a button arrives, and gives it up when the last one leaves", async () => {
  const row = (await mount("<wt-form-actions></wt-form-actions>")) as WtFormActions;
  expect(row.getBoundingClientRect().height).toBe(0);
  for (const slot of ["cancel", "secondary", ""]) {
    const button = document.createElement("wt-button");
    if (slot) button.slot = slot;
    button.textContent = "Save";
    row.append(button);
    await vi.waitFor(() => expect(row.getBoundingClientRect().height, slot).toBeGreaterThan(0));
    button.remove();
    await vi.waitFor(() => expect(row.getBoundingClientRect().height, slot).toBe(0));
  }
});

test("takes no room for a message its container shows instead", async () => {
  const row = (await mount("<wt-form-actions></wt-form-actions>")) as WtFormActions;
  row.showError = false;
  row.error = "Correct the highlighted fields to continue.";
  await row.updateComplete;
  expect(row.getBoundingClientRect().height).toBe(0);
});

/** A 200 px scroller with 24 px of bottom padding. */
const PADDED_SCROLLER = `<div style="height: 200px; overflow-y: auto; padding-bottom: 24px; box-sizing: border-box">
  <input aria-label="First" style="display: block; height: 16px; box-sizing: border-box" />
  <div data-gap style="height: 120px"></div>
  <input aria-label="Second" style="display: block; height: 16px; box-sizing: border-box" />
  <div style="height: 800px">Lines</div>
  <wt-form-actions><wt-button variant="primary">Save</wt-button></wt-form-actions>
</div>`;

test("scrolls a field that focus reaches under the painted padding below the held row", async () => {
  const scroller = await mount(PADDED_SCROLLER);
  const row = scroller.querySelector<WtFormActions>("wt-form-actions")!;
  await row.updateComplete;
  await nextFrame();
  const [first, second] = scroller.querySelectorAll("input");
  const gap = scroller.querySelector<HTMLElement>("[data-gap]")!;
  // The second field 4 px below the held row, in the padding it paints.
  gap.style.height = `${row.getBoundingClientRect().bottom + 4 - gap.getBoundingClientRect().top}px`;
  expect(second!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    scroller.getBoundingClientRect().bottom,
  );
  first!.focus();
  await userEvent.tab();
  expect(document.activeElement).toBe(second);
  await expectClearOfRow(scroller, row, second!);
});

test("paints nothing below a row held in an unpadded scroller inside a padded one", async () => {
  const outer =
    (await mount(`<div style="height: 300px; overflow-y: auto; padding-bottom: 24px; box-sizing: border-box">
    <div data-inner style="height: 200px; overflow-y: auto">
      <div style="height: 1000px">Lines</div>
      <wt-form-actions><wt-button variant="primary">Save</wt-button></wt-form-actions>
    </div>
    <div style="height: 1000px">After</div>
  </div>`)) as HTMLElement;
  const inner = outer.querySelector<HTMLElement>("[data-inner]")!;
  const row = inner.querySelector<WtFormActions>("wt-form-actions")!;
  await row.updateComplete;
  await nextFrame();
  expect(row.getBoundingClientRect().bottom).toBe(inner.getBoundingClientRect().bottom);
  expect(row.shadowRoot!.querySelector(".below")!.getBoundingClientRect().height).toBe(0);
  expect(inner.scrollHeight).toBe(1000 + row.getBoundingClientRect().height);
});

test("in a dialog's footer slot, keeps its place even where no ancestor marks it in place", async () => {
  const row = await mount(
    '<wt-form-actions slot="footer"><wt-button variant="primary">Save</wt-button></wt-form-actions>',
  );
  host.style.setProperty("--wt-space-2", "13px");
  const style = getComputedStyle(row);
  const bar = getComputedStyle(row.shadowRoot!.querySelector<HTMLElement>("[data-bar]")!);
  expect(style.position).toBe("static");
  expect([bar.paddingTop, style.paddingBottom, bar.borderTopWidth]).toEqual(["0px", "0px", "0px"]);
  expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
});

test("takes no room for slotted text with no element", async () => {
  const row = (await mount("<wt-form-actions>Save</wt-form-actions>")) as WtFormActions;
  await row.updateComplete;
  expect(row.getBoundingClientRect().height).toBe(0);
});

test("keeps its room when its only slotted element is hidden after it arrived", async () => {
  const row = (await mount(
    '<wt-form-actions><wt-button variant="primary">Save</wt-button></wt-form-actions>',
  )) as WtFormActions;
  await row.updateComplete;
  row.querySelector("wt-button")!.hidden = true;
  await nextFrame();
  expect(row.getBoundingClientRect().height).toBeGreaterThan(0);
});

/** Removes custom states, as on a browser that has element internals but not their states. */
function withoutCustomStates(): void {
  const saved = Object.getOwnPropertyDescriptor(ElementInternals.prototype, "states")!;
  delete (ElementInternals.prototype as unknown as Record<string, unknown>).states;
  onTestFinished(() => {
    Object.defineProperty(ElementInternals.prototype, "states", saved);
  });
  expect("states" in ElementInternals.prototype).toBe(false);
}

test("on a browser without custom states, still takes no room when empty, shows and reports its message, and scrolls into view", async () => {
  withoutCustomStates();
  const scroller = (await mount(`<div style="height: 200px; overflow-y: auto">
    <div style="height: 1000px">Fields</div>
    <wt-form-actions> </wt-form-actions>
  </div>`)) as HTMLElement;
  const row = scroller.querySelector<WtFormActions>("wt-form-actions")!;
  await row.updateComplete;
  expect(row.getBoundingClientRect().height).toBe(0);
  // Named for this row, so a screen's own [data-empty] search does not find an empty Save row.
  expect(row.hasAttribute("data-actions-empty")).toBe(true);
  expect(row.hasAttribute("data-empty")).toBe(false);
  const seen: unknown[] = [];
  host.addEventListener("wt-form-error", (event) => seen.push(event.detail.message));

  row.error = "The routing could not be saved.";
  await row.updateComplete;
  expect(seen).toEqual(["The routing could not be saved."]);
  expect(row.getBoundingClientRect().height).toBeGreaterThan(0);
  expect(row.shadowRoot!.querySelector("[role=alert]")!.textContent).toBe(
    "The routing could not be saved.",
  );

  expect(row.hasAttribute("data-actions-empty")).toBe(false);

  const placing: boolean[] = [];
  const scroll = Element.prototype.scrollIntoView;
  const spy = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (
    this: Element,
    arg,
  ) {
    placing.push(this.hasAttribute("data-actions-placing"));
    scroll.call(this, arg);
  });
  onTestFinished(() => spy.mockRestore());
  row.scrollIntoView({ block: "nearest" });
  expect(placing).toEqual([true]);
  expect(row.hasAttribute("data-actions-placing")).toBe(false);
  expect(scroller.scrollTop).toBeGreaterThan(0);
  expect(getComputedStyle(row).position, "held again afterwards").toBe("sticky");
});

test("formMessage puts its line in the slot it is given, and in none otherwise", async () => {
  const root = await mount("<div></div>");
  render(formMessage("The bill could not be closed.", "message"), root);
  expect(root.querySelector(".form-message")!.getAttribute("slot")).toBe("message");
  render(formMessage("The bill could not be closed."), root);
  expect(root.querySelector(".form-message")!.hasAttribute("slot")).toBe(false);
});

/** A stand-in for an app's drawing: a box with the message. */
const standIn: FootMessageDrawing = (message) =>
  html`<div data-box style="padding: 8px; background: white">${message}</div>`;

function drawFootMessages(): void {
  setFootMessageDrawing(standIn);
  onTestFinished(() => setFootMessageDrawing(undefined));
}

const drawnBoxes = (el: Element) => [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-box]")];

test("with no drawing set, a row's message is today's red line and footMessage is formMessage", async () => {
  const el = (await mount(
    '<wt-form-actions error="Check the name."><wt-button variant="primary">Save</wt-button></wt-form-actions>',
  )) as WtFormActions;
  const line = el.shadowRoot!.querySelector(".bar > .form-message[role=alert]")!;
  expect(line.textContent).toBe("Check the name.");
  expect(el.shadowRoot!.querySelector(".foot-message")).toBeNull();
  const root = document.createElement("div");
  render(footMessage("Check the name."), root);
  expect(root.querySelector(".form-message")!.textContent).toBe("Check the name.");
});

test("with a drawing set, a row shows its message once, drawn, 8 px above its line, moving nothing", async () => {
  drawFootMessages();
  const el = (await mount(
    '<wt-form-actions><wt-button slot="cancel">Back</wt-button><wt-button variant="primary">Save</wt-button></wt-form-actions>',
  )) as WtFormActions;
  const places = () =>
    [el, ...el.querySelectorAll("wt-button")].map((each) => each.getBoundingClientRect().toJSON());
  const before = places();
  el.error = "Check the name.";
  await el.updateComplete;
  const boxes = drawnBoxes(el);
  expect(boxes).toHaveLength(1);
  expect(boxes[0]!.textContent!.trim()).toBe("Check the name.");
  expect(el.shadowRoot!.querySelector(".form-message")).toBeNull();
  const line = el.shadowRoot!.querySelector("[data-bar]")!.getBoundingClientRect().top;
  expect(line - boxes[0]!.getBoundingClientRect().bottom).toBe(8);
  expect(places()).toEqual(before);
  el.error = "";
  await el.updateComplete;
  expect(drawnBoxes(el)).toHaveLength(0);
  expect(places()).toEqual(before);
});

test("a row holding only a drawn message counts as empty, takes no room, and still shows it", async () => {
  drawFootMessages();
  const el = (await mount(
    '<wt-form-actions error="Card declined."></wt-form-actions>',
  )) as WtFormActions;
  expect(el.hasAttribute("data-actions-empty")).toBe(true);
  expect(el.getBoundingClientRect().height).toBe(0);
  const box = drawnBoxes(el)[0]!;
  expect(box.checkVisibility()).toBe(true);
  expect(el.getBoundingClientRect().top - box.getBoundingClientRect().bottom).toBe(8);
  el.error = "";
  await el.updateComplete;
  expect(el.hasAttribute("data-actions-empty")).toBe(true);
  expect(getComputedStyle(el).display).toBe("none");
});

test("with a drawing set, a row marked message-as-line keeps its red line above its buttons", async () => {
  drawFootMessages();
  const el = (await mount(
    '<wt-form-actions message-as-line error="Check the name."></wt-form-actions>',
  )) as WtFormActions;
  expect(drawnBoxes(el)).toHaveLength(0);
  expect(el.hasAttribute("data-foot-message")).toBe(false);
  expect(el.hasAttribute("data-actions-empty")).toBe(false);
  const line = el.shadowRoot!.querySelector(".bar > .form-message[role=alert]")!;
  expect(line.textContent).toBe("Check the name.");
  expect(line.checkVisibility()).toBe(true);

  el.messageAsLine = false;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".form-message")).toBeNull();
  expect(drawnBoxes(el)).toHaveLength(1);
  expect(el.hasAttribute("data-foot-message")).toBe(true);
});

test("a row whose container shows its message draws none itself", async () => {
  drawFootMessages();
  const el = (await mount(
    '<wt-form-actions error="Check the name."><wt-button variant="primary">Save</wt-button></wt-form-actions>',
  )) as WtFormActions;
  el.showError = false;
  await el.updateComplete;
  expect(drawnBoxes(el)).toHaveLength(0);
  expect(el.shadowRoot!.querySelector(".form-message")).toBeNull();
});

test("sizes its buttons, a link apart, only where an ancestor asks", async () => {
  const el = await mount(
    `<wt-form-actions>
      <wt-button slot="start">Reset</wt-button>
      <wt-button slot="cancel">Cancel</wt-button>
      <wt-button slot="secondary" variant="link">More</wt-button>
      <wt-button variant="primary">Save</wt-button>
    </wt-form-actions>`,
  );
  const looks = () =>
    [...el.querySelectorAll("wt-button")].map((button) => {
      const inner = button.shadowRoot!.querySelector("button")!;
      return [inner.getBoundingClientRect().height, getComputedStyle(inner).fontSize];
    });
  host.style.setProperty("--wt-tap-min", "47px");
  host.style.setProperty("--wt-action-font-size", "13px");
  const inherited = [47, "13px"];
  expect(looks()).toEqual([inherited, inherited, inherited, inherited]);

  host.style.setProperty("--wt-form-actions-button-height", "60px");
  host.style.setProperty("--wt-form-actions-button-font-size", "17px");
  const asked = [60, "17px"];
  expect(looks()).toEqual([asked, asked, inherited, asked]);
});
