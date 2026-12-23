import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import { LitElement, html, nothing, render } from "lit";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import { cleanupWidgets, mountWidget, pageAt, resetPage } from "./test-helpers.js";
import { SidewaysFoot, mainLast } from "./sideways-foot.js";

class SidewaysFootHost extends LitElement {
  static override properties = {
    flipped: { type: Boolean },
    dropped: { type: Boolean },
    bare: { type: Boolean },
    off: { type: Boolean },
  };
  flipped = false;
  dropped = false;
  bare = false;
  off = false;
  readonly foot = new SidewaysFoot(this, "data-test-");
  afterUpdate: () => void = () => {};

  override updated() {
    this.afterUpdate();
  }

  override render() {
    const main = this.dropped
      ? nothing
      : html`<wt-button data-main ?data-test-main=${!this.bare} .disabled=${this.off}
          >Main</wt-button
        >`;
    const plain = html`<wt-button>Plain</wt-button>`;
    return html`<button data-outside>Outside</button>
      <wt-foot-button-bar
        >${mainLast(this.flipped, main, plain)}<wt-button data-test-kept
          >Kept</wt-button
        ></wt-foot-button-bar
      >`;
  }
}
customElements.define("sideways-foot-test-host", SidewaysFootHost);

afterEach(cleanupWidgets);

async function mount() {
  const { el } = await mountWidget<SidewaysFootHost>("sideways-foot-test-host", {});
  return el;
}

const root = (el: SidewaysFootHost) => el.shadowRoot!;
const button = (el: SidewaysFootHost, selector: string) =>
  root(el).querySelector<HTMLElement & { updateComplete: Promise<boolean> }>(selector)!;

async function focusAndRedraw(el: SidewaysFootHost, selector: string, change: () => void) {
  button(el, selector).shadowRoot!.querySelector("button")!.focus();
  expect(root(el).activeElement).toBe(button(el, selector));
  const before = button(el, selector);
  change();
  await el.updateComplete;
  await button(el, selector)?.updateComplete;
  return before;
}

describe("SidewaysFoot", () => {
  it("reads whether the phone is on its side", async () => {
    await pageAt(390, 844);
    onTestFinished(resetPage);
    const el = await mount();
    expect(el.foot.matches).toBe(false);
    await pageAt(844, 390);
    await expect.poll(() => el.foot.matches).toBe(true);
  });

  it("puts focus back on a foot button its host draws afresh", async () => {
    const el = await mount();
    const before = await focusAndRedraw(el, "[data-test-main]", () => (el.flipped = true));
    expect(button(el, "[data-test-main]")).not.toBe(before);
    expect(root(el).activeElement).toBe(button(el, "[data-test-main]"));
  });

  it("focuses a button drawn afresh while disabled once it is enabled", async () => {
    const el = await mount();
    await focusAndRedraw(el, "[data-test-main]", () => {
      el.flipped = true;
      el.off = true;
    });
    expect(root(el).activeElement).toBeNull();
    el.off = false;
    await expect.poll(() => root(el).activeElement).toBe(button(el, "[data-test-main]"));
  });

  it.each(["in the screen", "elsewhere on the page"])(
    "does not focus that button once focus has moved on, %s",
    async (where) => {
      const el = await mount();
      const elsewhere = document.body.appendChild(document.createElement("button"));
      onTestFinished(() => elsewhere.remove());
      const next =
        where === "in the screen"
          ? root(el).querySelector<HTMLElement>("[data-outside]")!
          : elsewhere;
      await focusAndRedraw(el, "[data-test-main]", () => {
        el.flipped = true;
        el.off = true;
      });
      next.focus();
      el.off = false;
      await el.updateComplete;
      await button(el, "[data-test-main]").updateComplete;
      expect(next.matches(":focus")).toBe(true);
    },
  );

  it("leaves focus on a foot button the update did not redraw", async () => {
    const el = await mount();
    const before = await focusAndRedraw(el, "[data-test-kept]", () => (el.flipped = true));
    expect(button(el, "[data-test-kept]")).toBe(before);
    expect(root(el).activeElement).toBe(before);
  });

  it("does not follow a foot button without its prefixed attribute", async () => {
    const el = await mount();
    el.bare = true;
    await el.updateComplete;
    const before = await focusAndRedraw(el, "[data-main]", () => (el.flipped = true));
    expect(button(el, "[data-main]")).not.toBe(before);
    expect(root(el).activeElement).toBeNull();
  });

  it("focuses nothing when the update takes the focused button away", async () => {
    const el = await mount();
    await focusAndRedraw(el, "[data-test-main]", () => (el.dropped = true));
    expect(root(el).querySelector("[data-test-main]")).toBeNull();
    expect(root(el).activeElement).toBeNull();
  });

  it("leaves focus outside the foot where it is", async () => {
    const el = await mount();
    const outside = root(el).querySelector<HTMLElement>("[data-outside]")!;
    outside.focus();
    el.flipped = true;
    await el.updateComplete;
    await button(el, "[data-test-main]").updateComplete;
    expect(root(el).activeElement).toBe(outside);
  });

  it("does not take focus back from what the host focused after the redraw", async () => {
    const el = await mount();
    const outside = root(el).querySelector<HTMLElement>("[data-outside]")!;
    el.afterUpdate = () => outside.focus();
    await focusAndRedraw(el, "[data-test-main]", () => (el.flipped = true));
    expect(root(el).activeElement).toBe(outside);
  });
});

describe("mainLast", () => {
  const order = (sideways: boolean) => {
    const box = document.createElement("div");
    render(mainLast(sideways, html`<b>Main</b>`, html`<i>One</i>`, nothing, html`<i>Two</i>`), box);
    return [...box.children].map((child) => child.textContent);
  };

  it("puts the main button first when upright", () => {
    expect(order(false)).toEqual(["Main", "One", "Two"]);
  });

  it("puts the main button last when sideways, the others keeping their order", () => {
    expect(order(true)).toEqual(["One", "Two", "Main"]);
  });

  it("moves only the main button when the phone turns, keeping the others' elements", () => {
    const box = document.createElement("div");
    const draw = (sideways: boolean) =>
      render(mainLast(sideways, html`<b>Main</b>`, html`<i>One</i>`, html`<i>Two</i>`), box);
    draw(false);
    const [one, two] = box.querySelectorAll("i");
    draw(true);
    expect([...box.children].map((child) => child.textContent)).toEqual(["One", "Two", "Main"]);
    const [nowOne, nowTwo] = box.querySelectorAll("i");
    expect(nowOne).toBe(one);
    expect(nowTwo).toBe(two);
  });
});
