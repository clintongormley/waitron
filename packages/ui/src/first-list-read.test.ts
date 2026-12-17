import { html, LitElement, nothing } from "lit";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FirstListRead } from "./first-list-read.js";
import { cleanup, mount } from "./test-helpers.js";

class FirstListReadHost extends LitElement {
  static override styles = FirstListRead.styles;
  static override properties = {
    pending: { type: Boolean },
    locale: { type: String },
    showNotice: { type: Boolean },
  };
  declare pending: boolean;
  declare locale: string;
  declare showNotice: boolean;
  readonly read: FirstListRead = new FirstListRead(this, () => this.pending, {
    locale: () => this.locale,
  });
  constructor() {
    super();
    this.pending = true;
    this.locale = "en";
    this.showNotice = true;
  }
  override render() {
    return this.pending ? this.read.render("rows-loading", this.showNotice) : nothing;
  }
}
customElements.define("first-list-read-host", FirstListReadHost);

class ReflectingHost extends LitElement {
  pending = true;
  readonly read: FirstListRead = new FirstListRead(this, () => this.pending, {
    locale: () => "en",
    reflectWaiting: true,
  });
  override render() {
    return html`${this.read.render()}`;
  }
}
customElements.define("first-list-read-reflecting-host", ReflectingHost);

beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

const mounted = () =>
  mount("<first-list-read-host></first-list-read-host>") as Promise<FirstListReadHost>;
const shapes = (el: LitElement) => el.shadowRoot!.querySelectorAll("wt-placeholder").length;
const notice = (el: LitElement) => el.shadowRoot!.querySelector('[data-stage="waiting"]');
async function pass(el: LitElement, ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
  await el.updateComplete;
}

it("draws the list's grey shapes once a read has been pending for 300 ms", async () => {
  const el = await mounted();
  await pass(el, 299);
  expect(shapes(el)).toBe(0);
  expect(el.read.view).toBe("quiet");
  const region = el.shadowRoot!.querySelector("[data-test=rows-loading]")!;
  expect(region.classList.contains("first-content-read")).toBe(false);
  await pass(el, 1);
  expect(shapes(el)).toBeGreaterThan(0);
  expect(el.read.view).toBe("placeholder");
  expect(region.classList.contains("first-content-read")).toBe(true);
  expect(notice(el)).toBeNull();
});

it("says it is still waiting in the language the host gives, as it is when drawn", async () => {
  const el = await mounted();
  el.locale = "es";
  await pass(el, 5_000);
  expect(notice(el)!.textContent).toContain("Esperando al servidor…");
  expect(getComputedStyle(notice(el)!).display).toBe("flex");
  el.locale = "en";
  await el.updateComplete;
  expect(notice(el)!.textContent).toContain("Still waiting for the box…");
});

it("keeps the shapes without the waiting words when the host leaves them out", async () => {
  const el = await mounted();
  el.showNotice = false;
  await pass(el, 5_000);
  expect(shapes(el)).toBeGreaterThan(0);
  expect(notice(el)).toBeNull();
});

it("starts again from nothing for a later read once the first is answered", async () => {
  const el = await mounted();
  await pass(el, 5_000);
  el.pending = false;
  await el.updateComplete;
  expect(el.read.view).toBe("quiet");
  expect(vi.getTimerCount()).toBe(0);
  el.pending = true;
  await el.updateComplete;
  expect(shapes(el)).toBe(0);
  await pass(el, 300);
  expect(shapes(el)).toBeGreaterThan(0);
  expect(notice(el)).toBeNull();
});

it("stops its timers when the host leaves the page and starts them when it returns", async () => {
  const el = await mounted();
  const parent = el.parentElement!;
  await pass(el, 300);
  el.remove();
  expect(vi.getTimerCount()).toBe(0);
  expect(el.read.view).toBe("quiet");
  parent.append(el);
  await el.updateComplete;
  expect(shapes(el)).toBe(0);
  await pass(el, 300);
  expect(shapes(el)).toBeGreaterThan(0);
});

it("marks the host while the waiting words are ready, only when asked to", async () => {
  const plain = await mounted();
  await pass(plain, 5_000);
  expect(plain.hasAttribute("data-first-read-waiting")).toBe(false);

  const el = (await mount(
    "<first-list-read-reflecting-host></first-list-read-reflecting-host>",
  )) as ReflectingHost;
  await pass(el, 300);
  expect(el.hasAttribute("data-first-read-waiting")).toBe(false);
  expect(el.shadowRoot!.querySelector("[data-test=loading]")).not.toBeNull();
  await pass(el, 4_700);
  expect(el.hasAttribute("data-first-read-waiting")).toBe(true);
  el.pending = false;
  el.requestUpdate();
  await el.updateComplete;
  expect(el.hasAttribute("data-first-read-waiting")).toBe(false);
});
