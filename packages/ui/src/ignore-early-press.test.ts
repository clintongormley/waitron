import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { html, render } from "lit";
import { EARLY_PRESS_MS, ignoreEarlyPress } from "./ignore-early-press.js";

let now = 0;
let root: HTMLElement;
let pressed: string[];

beforeEach(() => {
  now = 1000;
  pressed = [];
  vi.spyOn(performance, "now").mockImplementation(() => now);
  root = document.body.appendChild(document.createElement("div"));
});
afterEach(() => {
  root.remove();
  vi.restoreAllMocks();
});

const press = (name: string) => () => pressed.push(name);

function draw(step?: string) {
  render(
    html`<footer ${ignoreEarlyPress(step)}>
      <button id="back" @click=${press("back")}>Back</button>
      <button id="pay" @click=${press("pay")}>Pay</button>
    </footer>`,
    root,
  );
}

const button = (id: string) => root.querySelector<HTMLElement>(`#${id}`)!;
const down = (id: string) =>
  button(id).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
function tap(id: string) {
  down(id);
  button(id).click();
}

it("waits again when the step changes, and not when the same step is drawn again", () => {
  draw("amount");
  now += EARLY_PRESS_MS;
  tap("pay");
  draw("amount");
  tap("pay");
  expect(pressed).toEqual(["pay", "pay"]);

  draw("confirm");
  now += EARLY_PRESS_MS - 1;
  tap("pay");
  expect(pressed).toHaveLength(2);
  now += 1;
  tap("pay");
  expect(pressed).toHaveLength(3);
});

it("still ignores an early press when focus moves between its own buttons", () => {
  draw();
  button("back").focus();
  down("pay");
  button("pay").focus();
  now += EARLY_PRESS_MS;
  button("pay").click();
  expect(pressed).toEqual([]);
  button("pay").click();
  expect(pressed).toEqual(["pay"]);
});

it("refuses to be put anywhere but on an element, where it would guard nothing", () => {
  expect(() => render(html`<button>${ignoreEarlyPress()}</button>`, root)).toThrow(
    "ignoreEarlyPress goes on an element",
  );
});
