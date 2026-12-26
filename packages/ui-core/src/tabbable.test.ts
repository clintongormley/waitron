import { afterEach, expect, onTestFinished, test } from "vitest";
import { cleanup, mount } from "./test-helpers.js";
import {
  composedContains,
  deepActiveElement,
  drawnElements,
  focusOutward,
  holdsTabbable,
  inInertTree,
  isTabbable,
  tabbables,
  takesFocus,
} from "./tabbable.js";

afterEach(cleanup);

function place(markup: string): Promise<HTMLElement> {
  return mount(`<div>${markup}</div>`);
}

test("an element is a Tab stop when it is in the tab order, enabled, drawn and not inert", async () => {
  const root = await place(`<button id="plain">Plain</button><div id="stop" tabindex="0">Stop</div>
    <p id="editable" contenteditable>Edit</p><a id="link" href="#x">Link</a>`);
  for (const each of root.querySelectorAll("[id]")) expect(isTabbable(each), each.id).toBe(true);
});

test.each([
  ["text", "<p>Text</p>"],
  ["a link with no address", "<a>Nowhere</a>"],
  ["a button with a negative tabindex", '<button tabindex="-1">Skipped</button>'],
  ["a disabled button", "<button disabled>Off</button>"],
  ["a hidden input", '<input type="hidden">'],
  ["an invisible button", '<button style="visibility: hidden">Invisible</button>'],
  ["a button in an inert element", "<div inert><button>Inert</button></div>"],
])("%s is not a Tab stop", async (_, markup) => {
  const root = await place(markup);
  expect([...tabbables(root)]).toEqual([]);
});

test("an inert host keeps the controls in its shadow root out of the tab order", async () => {
  const root = await place("<div inert></div>");
  const button = document.createElement("button");
  root.firstElementChild!.attachShadow({ mode: "open" }).append(button);
  expect(isTabbable(button)).toBe(false);
});

test.each([
  ["is not a Tab stop when an inert wrapper in the host draws its slot", true, false],
  ["is a Tab stop when the wrapper around the slot is not inert", false, true],
])("a slotted button %s", async (_, inert, expected) => {
  const root = await place('<div id="host"><button>Slotted</button></div>');
  const host = root.querySelector("#host")!;
  const wrapper = document.createElement("div");
  wrapper.inert = inert;
  wrapper.append(document.createElement("slot"));
  host.attachShadow({ mode: "open" }).append(wrapper);
  expect(isTabbable(host.querySelector("button")!)).toBe(expected);
  expect(holdsTabbable([host])).toBe(expected);
});

test("a text node is not a Tab stop", () => {
  expect(isTabbable(document.createTextNode("text"))).toBe(false);
});

test("tabbables lists a host's shadow root first and leaves out what it is told to skip", async () => {
  const root = await place(
    '<div id="host"><button id="light">Light</button></div><button id="skipped">Skip</button>',
  );
  const shadowButton = document.createElement("button");
  const shadow = root.querySelector("#host")!.attachShadow({ mode: "open" });
  shadow.append(shadowButton, document.createElement("slot"));
  expect([...tabbables(root)]).toEqual([
    shadowButton,
    root.querySelector("#light"),
    root.querySelector("#skipped"),
  ]);
  expect([...tabbables(root, new Set([shadow, root.querySelector("#skipped")!]))]).toEqual([
    root.querySelector("#light"),
  ]);
});

test("drawnElements lists every element in the order tabbables visits, Tab stop or not, slotted content in its slot's place", async () => {
  const root = await place(
    '<div id="host"><p id="slotted">Slotted</p><p id="unslotted"></p></div>',
  );
  const host = root.querySelector("#host")!;
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = '<span id="before"></span><slot name="none"></slot><slot></slot>';
  host.querySelector("#unslotted")!.slot = "elsewhere";
  const [before, unnamed, slot] = shadow.children;
  expect([...drawnElements(root, undefined, true)]).toEqual([
    host,
    before,
    unnamed,
    slot,
    host.querySelector("#slotted"),
  ]);
  expect([...drawnElements(root)]).toEqual([
    host,
    before,
    unnamed,
    slot,
    host.querySelector("#slotted"),
    host.querySelector("#unslotted"),
  ]);
});

test("holdsTabbable finds a Tab stop among the elements or inside them, and nothing in text", async () => {
  const root = await place(
    "<button>Self</button><div><p>Text</p></div><div><a href='#x'>In</a></div>",
  );
  const [self, text, holder] = root.children;
  expect(holdsTabbable([self!])).toBe(true);
  expect(holdsTabbable([text!])).toBe(false);
  expect(holdsTabbable([text!, holder!])).toBe(true);
});

function box(parent: Node = document.body): HTMLElement {
  const element = document.createElement("div");
  parent.appendChild(element);
  onTestFinished(() => element.remove());
  return element;
}

test("an element inside an inert container is in an inert tree", () => {
  const container = box();
  container.inert = true;
  expect(inInertTree(box(box(container)))).toBe(true);
  expect(inInertTree(container)).toBe(true);
});

test("an element inside a component whose host sits in an inert container is in an inert tree", () => {
  const container = box();
  container.inert = true;
  const root = box(container).attachShadow({ mode: "open" });
  expect(inInertTree(box(root))).toBe(true);
});

test("an element slotted into an inert part of a component's drawing is in an inert tree", () => {
  const host = box();
  const root = host.attachShadow({ mode: "open" });
  const inertPart = box(root);
  inertPart.inert = true;
  inertPart.appendChild(document.createElement("slot"));
  const slotted = box(host);
  expect(slotted.assignedSlot).not.toBeNull();
  expect(inInertTree(slotted)).toBe(true);
});

test("an element with no inert ancestor is not in an inert tree", () => {
  const sibling = box();
  sibling.inert = true;
  const root = box().attachShadow({ mode: "open" });
  expect(inInertTree(box(root))).toBe(false);
});

/** A host in `parent` whose open shadow root draws `markup`. */
function drawing(markup: string, parent: Node = document.body): ShadowRoot {
  const root = box(parent).attachShadow({ mode: "open" });
  root.innerHTML = markup;
  return root;
}

test("the focused element is found through every shadow root on the way down", () => {
  const outer = drawing("<span></span>");
  const inner = drawing("<button>Deep</button>", outer);
  const button = inner.querySelector("button")!;
  button.focus();
  expect(document.activeElement).toBe(outer.host);
  expect(deepActiveElement()).toBe(button);
  button.blur();
  expect(deepActiveElement()).toBe(document.body);
});

test("a node is inside an ancestor across shadow roots, and in itself", () => {
  const outer = drawing("<p></p>");
  const inner = drawing("<button></button>", outer);
  const button = inner.querySelector("button")!;
  expect(composedContains(outer.host, button)).toBe(true);
  expect(composedContains(button, button)).toBe(true);
  expect(composedContains(button, outer.host)).toBe(false);
  expect(composedContains(outer.querySelector("p")!, button)).toBe(false);
  expect(composedContains(outer.host, null)).toBe(false);
});

test("an element takes focus when focus lands on it or inside it", () => {
  const root = drawing("<button>Take</button><p>Text</p>");
  const button = root.querySelector("button")!;
  expect(takesFocus(button)).toBe(true);
  expect(deepActiveElement()).toBe(button);
  expect(takesFocus(root.querySelector("p")!)).toBe(false);
  expect(deepActiveElement()).toBe(button);

  const delegating = box();
  delegating.attachShadow({ mode: "open", delegatesFocus: true }).innerHTML =
    "<button>Inside</button>";
  expect(takesFocus(delegating)).toBe(true);
  expect(deepActiveElement()).toBe(delegating.shadowRoot!.querySelector("button"));
});

test("focus walking outward goes to the first Tab stop inside the start, then outside it", () => {
  const root = drawing("<button>Before</button><div><p>Text</p><a href='#x'>In</a></div>");
  const start = root.querySelector("div")!;
  expect(focusOutward(start)).toBe(true);
  expect(deepActiveElement()).toBe(start.querySelector("a"));

  start.innerHTML = "<p>Nothing to focus</p>";
  expect(focusOutward(start)).toBe(true);
  expect(deepActiveElement()).toBe(root.querySelector("button"));
});

test("focus walking outward leaves out what it is told to skip", () => {
  const root = drawing("<button>Skipped</button><button>Taken</button>");
  const [skipped, taken] = root.querySelectorAll("button");
  expect(focusOutward(root, new Set<Node>([skipped!]))).toBe(true);
  expect(deepActiveElement()).toBe(taken);
});

test("focus walking outward focuses an ancestor that is a Tab stop when nothing inside it is", () => {
  const holder = box();
  holder.tabIndex = 0;
  const start = box(holder);
  expect(focusOutward(start)).toBe(true);
  expect(deepActiveElement()).toBe(holder);
});

test("focus walking outward passes over a skipped ancestor, and one focus reaches but Tab does not", () => {
  const root = drawing("<div tabindex='0'><p>Text</p></div><button>After</button>");
  const skipped = root.querySelector("div")!;
  expect(focusOutward(skipped, new Set<Node>([skipped]))).toBe(true);
  expect(deepActiveElement()).toBe(root.querySelector("button"));

  skipped.tabIndex = -1;
  expect(focusOutward(skipped)).toBe(true);
  expect(deepActiveElement()).toBe(root.querySelector("button"));
});

test("focus walking outward asks each control once, though it searches every ancestor", () => {
  const root = drawing("<div><button>Refuses</button></div><button>After</button>");
  const refuses = root.querySelector("div button") as HTMLButtonElement;
  let asked = 0;
  refuses.focus = () => void asked++;
  expect(focusOutward(root.querySelector("div"))).toBe(true);
  expect(asked).toBe(1);
  expect(deepActiveElement()).toBe(root.querySelectorAll("button")[1]);
});

test("focus walking outward from nowhere, or through nothing that takes focus, focuses nothing", () => {
  expect(focusOutward(null)).toBe(false);
  const detached = document.createElement("div");
  detached.innerHTML = "<p>Text</p>";
  expect(focusOutward(detached.firstChild)).toBe(false);
});
