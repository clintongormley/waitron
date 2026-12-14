import { afterEach, expect, test } from "vitest";
import { html, render } from "lit";
import { cleanup, host, mount } from "../test-helpers.js";
import { formMessage, formMessageStyles } from "../index.js";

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

test("--wt-foot-content-max-width centres the actions at that width under a full-width top line", async () => {
  const element = await mount(`
    <wt-foot-button-bar style="width: 1024px; --wt-foot-content-max-width: 400px">
      <wt-button variant="primary">Clock in</wt-button>
      <wt-button slot="link" variant="ghost">I'm not working</wt-button>
    </wt-foot-button-bar>`);
  const footer = element.shadowRoot!.querySelector("footer")!.getBoundingClientRect();
  const action = element.querySelector("wt-button")!.getBoundingClientRect();
  const link = element.querySelector("[slot=link]")!.getBoundingClientRect();
  expect(footer.width).toBe(1024);
  expect(action.width).toBe(400);
  expect(action.left - footer.left).toBe(footer.right - action.right);
  expect((link.left + link.right) / 2).toBeCloseTo((footer.left + footer.right) / 2, 0);

  element.style.width = "390px";
  const narrow = element.querySelector("wt-button")!.getBoundingClientRect();
  expect(narrow.width).toBe(390 - 2 * 16);
});

test("without --wt-foot-content-max-width the footer keeps its space-4 padding", async () => {
  const element = await mount(
    `<wt-foot-button-bar style="width: 1024px"><wt-button>Next</wt-button></wt-foot-button-bar>`,
  );
  const footer = getComputedStyle(element.shadowRoot!.querySelector("footer")!);
  expect([footer.paddingLeft, footer.paddingRight]).toEqual(["16px", "16px"]);
});

test.each([1024, 700, 640, 390])(
  "at %i px a content width pads the footer as centring a box of that width plus space-4 on each side would",
  async (width) => {
    const dialogWidth = "640px";
    const element = await mount(`
      <div>
        <wt-foot-button-bar style="width: ${width}px; --wt-foot-padding-inline: max(var(--wt-space-4), calc((100% - ${dialogWidth}) / 2 + var(--wt-space-4)))"><wt-button>Next</wt-button></wt-foot-button-bar>
        <wt-foot-button-bar style="width: ${width}px; --wt-foot-content-max-width: calc(${dialogWidth} - 2 * var(--wt-space-4))"><wt-button>Next</wt-button></wt-foot-button-bar>
      </div>`);
    const [formula, option] = [...element.querySelectorAll("wt-foot-button-bar")].map((bar) => {
      const footer = getComputedStyle(bar.shadowRoot!.querySelector("footer")!);
      return [footer.paddingLeft, footer.paddingRight];
    });
    expect(option).toEqual(formula);
  },
);

test("the shared form line in the message slot ends 12 px above the actions, with only the footer's padding above it", async () => {
  const holder = await mount("<div></div>");
  const root = holder.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [formMessageStyles.styleSheet!];
  render(
    html`<wt-foot-button-bar>
      ${formMessage("The bill could not be closed.", "message")}
      <wt-button variant="primary">Pay</wt-button>
    </wt-foot-button-bar>`,
    root,
  );
  const bar = root.querySelector("wt-foot-button-bar")!;
  await bar.updateComplete;
  const footer = bar.shadowRoot!.querySelector("footer")!;
  const line = root.querySelector<HTMLElement>(".form-message")!.getBoundingClientRect();
  const pay = root.querySelector("wt-button")!.getBoundingClientRect();
  expect(pay.top - line.bottom).toBe(12);
  expect(line.top - footer.getBoundingClientRect().top).toBe(
    parseFloat(getComputedStyle(footer).paddingTop) +
      parseFloat(getComputedStyle(footer).borderTopWidth),
  );
});

test("a wt-form-actions in the message slot draws only its line there, the same 12 px above the actions, and takes no room without one", async () => {
  const element = await mount(`
    <wt-foot-button-bar>
      <wt-form-actions slot="message"></wt-form-actions>
      <wt-button variant="primary">Pay</wt-button>
    </wt-foot-button-bar>`);
  const row = element.querySelector<HTMLElementTagNameMap["wt-form-actions"]>("wt-form-actions")!;
  const pay = element.querySelector("wt-button")!;
  const footer = element.shadowRoot!.querySelector("footer")!;
  const edge = () =>
    footer.getBoundingClientRect().top +
    parseFloat(getComputedStyle(footer).paddingTop) +
    parseFloat(getComputedStyle(footer).borderTopWidth);
  expect(pay.getBoundingClientRect().top).toBe(edge());

  row.error = "The bill could not be closed.";
  await row.updateComplete;
  const line = row.shadowRoot!.querySelector("[data-error]")!.getBoundingClientRect();
  expect(getComputedStyle(row).position).toBe("static");
  expect(line.top).toBe(edge());
  expect(pay.getBoundingClientRect().top - line.bottom).toBe(12);
});
