import { afterEach, expect, test } from "vitest";
import { cleanup, host, mount } from "../test-helpers.js";
import "../index.js";

afterEach(cleanup);

test("uses 52 px actions and a surface token in both stack and row layouts", async () => {
  const element = await mount(`
    <wt-foot-button-bar>
      <wt-button>Cash</wt-button>
      <wt-button variant="primary">Charge</wt-button>
      <wt-button slot="link" variant="ghost">Other card machine</wt-button>
    </wt-foot-button-bar>`);
  host.style.setProperty("--wt-color-surface", "rgb(222, 231, 238)");
  const footer = element.shadowRoot?.querySelector("footer");
  expect(footer).toBeInstanceOf(HTMLElement);
  expect(getComputedStyle(footer!).backgroundColor).toBe("rgb(222, 231, 238)");
  const [cash, charge, link] = [...element.querySelectorAll("wt-button")].map((button) =>
    button.shadowRoot!.querySelector("button")!.getBoundingClientRect(),
  );
  expect(cash!.height).toBe(52);
  expect(charge!.height).toBe(52);
  expect(cash!.width).toBe(charge!.width);
  expect(cash!.bottom).toBeLessThan(charge!.top);
  expect(charge!.bottom).toBeLessThan(link!.top);

  element.setAttribute("layout", "row");
  const buttons = [...element.querySelectorAll("wt-button:not([slot])")];
  expect(buttons[0]!.getBoundingClientRect().top).toBe(buttons[1]!.getBoundingClientRect().top);
  expect(buttons[0]!.getBoundingClientRect().right).toBeLessThan(
    buttons[1]!.getBoundingClientRect().left,
  );
});

test("a row wraps a button that does not fit onto a second row unless --wt-foot-actions-wrap is nowrap", async () => {
  const element = await mount(`
    <wt-foot-button-bar layout="row" style="width: 240px">
      <wt-button>A long first action</wt-button>
      <wt-button>A long second action</wt-button>
    </wt-foot-button-bar>`);
  const [first, second] = [...element.querySelectorAll("wt-button")];
  expect(second!.getBoundingClientRect().top).toBeGreaterThan(first!.getBoundingClientRect().top);

  element.style.setProperty("--wt-foot-actions-wrap", "nowrap");
  expect(second!.getBoundingClientRect().top).toBe(first!.getBoundingClientRect().top);
});

test("a row gives every action the height of its tallest; a stack keeps each at its own", async () => {
  const element = await mount(`
    <wt-foot-button-bar layout="row" style="width: 320px">
      <wt-button style="flex: 1 1 0">Next</wt-button>
      <wt-button style="flex: 1 1 0">Pay the rest of this bill now</wt-button>
    </wt-foot-button-bar>`);
  const controlHeights = () =>
    [...element.querySelectorAll("wt-button")].map(
      (button) => button.shadowRoot!.querySelector("button")!.getBoundingClientRect().height,
    );
  const [short, long] = controlHeights();
  expect(long).toBeGreaterThan(52);
  expect(short).toBe(long);

  element.removeAttribute("layout");
  element.style.width = "160px";
  const [stackedShort, stackedLong] = controlHeights();
  expect(stackedShort).toBe(52);
  expect(stackedLong).toBeGreaterThan(52);
});

test("a hidden action stays out of a row", async () => {
  const element = await mount(`
    <wt-foot-button-bar layout="row" style="width: 320px">
      <wt-button>Next</wt-button>
      <wt-button hidden>Pay the rest</wt-button>
    </wt-foot-button-bar>`);
  const hidden = element.querySelector("wt-button[hidden]")!;
  expect(getComputedStyle(hidden).display).toBe("none");
  expect(hidden.getBoundingClientRect().height).toBe(0);
});

test("an action given an empty slot name stretches with the others in a row", async () => {
  const element = await mount(`
    <wt-foot-button-bar layout="row" style="width: 320px">
      <wt-button slot="" style="flex: 1 1 0">Next</wt-button>
      <wt-button style="flex: 1 1 0">Pay the rest of this bill now</wt-button>
    </wt-foot-button-bar>`);
  const [short, long] = [...element.querySelectorAll("wt-button")].map(
    (button) => button.shadowRoot!.querySelector("button")!.getBoundingClientRect().height,
  );
  expect(long).toBeGreaterThan(52);
  expect(short).toBe(long);
});

test("the message slot draws its line above the actions, in its own row of the footer, in a stack and in a row", async () => {
  const element = await mount(`
    <wt-foot-button-bar style="width: 360px">
      <p slot="message">The bill could not be closed.</p>
      <wt-button>Next</wt-button>
      <wt-button slot="link" variant="ghost">Other card machine</wt-button>
    </wt-foot-button-bar>`);
  const message = element.querySelector("p")!;
  const [action, link] = [...element.querySelectorAll("wt-button")];
  const footer = element.shadowRoot!.querySelector("footer")!;
  expect(message.assignedSlot?.parentElement).toBe(footer);
  expect(message.getBoundingClientRect().bottom).toBeLessThan(action!.getBoundingClientRect().top);
  expect(action!.getBoundingClientRect().bottom).toBeLessThan(link!.getBoundingClientRect().top);

  element.setAttribute("layout", "row");
  expect(message.getBoundingClientRect().bottom).toBeLessThan(action!.getBoundingClientRect().top);
});

test("an action whose words take two lines leaves no word alone on either", async () => {
  const element = await mount(`
    <wt-foot-button-bar
      style="--wt-foot-padding-inline: 0; --wt-button-padding-inline: 0; width: max-content"
    >
      <wt-button>Next guest: choose dishes</wt-button>
    </wt-foot-button-bar>`);
  const text = element.querySelector("wt-button")!.firstChild as Text;
  const wordBox = (word: string) => {
    const range = document.createRange();
    const start = text.data.indexOf(word);
    range.setStart(text, start);
    range.setEnd(text, start + word.length);
    return range.getBoundingClientRect();
  };
  const oneLine = element.getBoundingClientRect().width;
  element.style.width = `${oneLine - wordBox("dishes").width / 2}px`;
  const lines = new Set(
    ["Next", "guest:", "choose", "dishes"].map((word) => Math.round(wordBox(word).top)),
  );
  expect({
    lines: lines.size,
    lastLine: ["Next", "guest:", "choose"].filter(
      (word) => Math.round(wordBox(word).top) === Math.round(wordBox("dishes").top),
    ),
  }).toEqual({ lines: 2, lastLine: ["choose"] });
});
