import { afterEach, expect, it } from "vitest";
import { focusedControl, returnFocus } from "./return-focus.js";

class Probe extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open", delegatesFocus: true }).innerHTML =
      "<button type='button'>×</button>";
  }
}
customElements.define("wt-probe", Probe);

const holders: HTMLElement[] = [];
afterEach(() => {
  for (const holder of holders.splice(0)) holder.remove();
});

/** A component whose shadow root draws `markup`, as the basket draws its rows. */
function drawn(markup: string) {
  const host = document.createElement("div");
  holders.push(host);
  document.body.append(host);
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = markup;
  return { host, root };
}
const inner = (probe: Element) => probe.shadowRoot!.querySelector("button")!;

it("names nothing while the page body has focus", () => {
  (document.activeElement as HTMLElement | null)?.blur();
  expect(focusedControl()).toBeUndefined();
});

it("takes the primitive holding focus, as its page drew it, with what finds it again", () => {
  const { root } = drawn(
    `<wt-probe class="remove" data-cancel-line="0" aria-label='Cancel "A"'></wt-probe>`,
  );
  const probe = root.querySelector("wt-probe")!;
  inner(probe).focus();
  const opener = focusedControl()!;
  expect(opener.control).toBe(probe);
  expect(opener.root).toBe(root);
  expect(root.querySelector(opener.selector)).toBe(probe);
});

it("gives focus back to the control while it is kept, or the one drawn in its place", () => {
  const { root } = drawn(`<wt-probe data-cancel-line="0"></wt-probe><button>other</button>`);
  inner(root.querySelector("wt-probe")!).focus();
  const opener = focusedControl()!;
  root.querySelector("button")!.focus();
  returnFocus(opener, true, root);
  expect(root.activeElement).toBe(opener.control);

  root.innerHTML = `<button>first</button><wt-probe data-cancel-line="0"></wt-probe>`;
  returnFocus(opener, true, root);
  expect(root.activeElement).toBe(root.querySelector("wt-probe"));
});

it("goes to the first control outward from where the step was once the row is gone", () => {
  const { root } = drawn(
    `<p>text</p><wt-probe data-cancel-line="0"></wt-probe><button>first</button>`,
  );
  inner(root.querySelector("wt-probe")!).focus();
  const opener = focusedControl()!;
  returnFocus(opener, false, root);
  expect(root.activeElement).toBe(root.querySelector("wt-probe"));

  const place = drawn(`<button>near</button>`);
  root.host.remove();
  returnFocus(opener, true, place.root);
  expect(place.root.activeElement).toBe(place.root.querySelector("button"));
});

it("goes to a focusable ancestor of where the step was when nothing inside it takes focus", () => {
  const { host, root } = drawn(`<p>nothing to focus</p>`);
  host.tabIndex = 0;
  returnFocus(undefined, true, root);
  expect(document.activeElement).toBe(host);
});
