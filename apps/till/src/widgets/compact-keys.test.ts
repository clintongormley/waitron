import { LitElement, css, html, nothing } from "lit";
import { afterEach, expect, it } from "vitest";
import "@waitron/ui/src/components/wt-dialog.js";
import { DialogKeysFit } from "./compact-keys.js";
import "@waitron/ui/src/components/wt-price-input.js";
import "./numeric-pad.js";
import { cleanupWidgets, measured, mountWidget, pageAt, resetPage } from "./test-helpers.js";

/** A window whose body is a fixed height, so only what it holds changes size. */
class FittedKeys extends LitElement {
  static override properties = {
    shown: { type: Boolean },
    wrapper: {},
    filler: { type: Number },
    amount: { type: Boolean },
    error: {},
    typing: {},
    narrow: { type: Boolean },
    bigError: { type: Boolean },
  };
  static override styles = css`
    wt-dialog::part(body) {
      block-size: 600px;
    }
    wt-price-input[data-narrow] {
      display: block;
      inline-size: 140px;
    }
    wt-price-input[data-big-error]::part(error) {
      margin-block-start: 1em;
      font-size: 2em;
    }
  `;
  declare shown: boolean;
  declare wrapper: "div" | "section";
  declare filler: number;
  declare amount: boolean;
  declare error: string;
  declare typing: string;
  declare narrow: boolean;
  declare bigError: boolean;
  readonly keys = new DialogKeysFit(this, () => this.typing);

  constructor() {
    super();
    this.shown = true;
    this.wrapper = "div";
    this.filler = 0;
    this.amount = false;
    this.error = "";
    this.typing = "Enter an amount";
    this.narrow = false;
    this.bigError = false;
  }

  override render() {
    if (!this.shown) return nothing;
    const content = html`<div style="block-size: ${this.filler}px"></div>
      ${
        this.amount
          ? html`<wt-price-input
              data-typed-amount
              ?data-narrow=${this.narrow}
              ?data-big-error=${this.bigError}
              label="Amount"
              value=""
              .error=${this.error}
            ></wt-price-input>`
          : nothing
      }
      <till-numeric-pad ?compact=${this.keys.compactKeys}></till-numeric-pad>`;
    return html`<wt-dialog open heading="Amount">
      ${this.wrapper === "div" ? html`<div>${content}</div>` : html`<section>${content}</section>`}
    </wt-dialog>`;
  }
}
customElements.define("test-fitted-keys", FittedKeys);

afterEach(async () => {
  cleanupWidgets();
  await resetPage();
});

async function settled(el: FittedKeys): Promise<void> {
  for (let step = 0; step < 3; step++) {
    await measured();
    await el.updateComplete;
  }
}

const compact = (el: FittedKeys) =>
  el.shadowRoot!.querySelector("till-numeric-pad")!.hasAttribute("compact");

it("takes compact keys when what the window holds grows past it", async () => {
  await pageAt(1024, 1366);
  const { el } = await mountWidget<FittedKeys>("test-fitted-keys", {});
  await settled(el);
  expect(compact(el)).toBe(false);
  el.filler = 1000;
  await settled(el);
  expect(compact(el)).toBe(true);
});

it("takes compact keys when content swapped in after the first look grows past the window", async () => {
  await pageAt(1024, 1366);
  const { el } = await mountWidget<FittedKeys>("test-fitted-keys", {});
  await settled(el);
  expect(compact(el)).toBe(false);
  el.wrapper = "section";
  await settled(el);
  expect(compact(el)).toBe(false);
  el.filler = 1000;
  await settled(el);
  expect(compact(el)).toBe(true);
});

it("takes compact keys in a window drawn again after the first one closed", async () => {
  await pageAt(1024, 1366);
  const { el } = await mountWidget<FittedKeys>("test-fitted-keys", {});
  await settled(el);
  el.shown = false;
  await settled(el);
  el.shown = true;
  el.filler = 1000;
  await settled(el);
  expect(compact(el)).toBe(true);
});

it("keeps one error line's room under the amount while it shows none, so an error showing or clearing moves no key", async () => {
  await pageAt(1024, 1366);
  const { el } = await mountWidget<FittedKeys>("test-fitted-keys", { amount: true });
  await settled(el);
  const amount = el.shadowRoot!.querySelector<HTMLElement>("wt-price-input")!;
  const pad = el.shadowRoot!.querySelector("till-numeric-pad")!;
  const atRest = pad.getBoundingClientRect().top;
  expect(parseFloat(getComputedStyle(amount).marginBlockEnd)).toBeGreaterThan(10);
  el.error = "Enter an amount";
  await settled(el);
  expect(amount.shadowRoot!.querySelector("[part=error]")).not.toBeNull();
  expect(getComputedStyle(amount).marginBlockEnd).toBe("0px");
  expect(pad.getBoundingClientRect().top).toBe(atRest);
  el.error = "";
  await settled(el);
  expect(pad.getBoundingClientRect().top).toBe(atRest);
});

async function keysStay(el: FittedKeys, error: string): Promise<void> {
  const pad = el.shadowRoot!.querySelector("till-numeric-pad")!;
  const atRest = pad.getBoundingClientRect().top;
  el.error = error;
  await settled(el);
  expect(pad.getBoundingClientRect().top, "with the error").toBe(atRest);
  el.error = "";
  await settled(el);
  expect(pad.getBoundingClientRect().top, "without it").toBe(atRest);
}

const long = "Enter an amount above zero and no more than 50.00 €";

it("keeps the room of the typing error as the field wraps it, so a two-line error moves no key", async () => {
  await pageAt(1024, 1366);
  const { el } = await mountWidget<FittedKeys>("test-fitted-keys", {
    amount: true,
    narrow: true,
    typing: long,
  });
  await settled(el);
  const amount = el.shadowRoot!.querySelector<HTMLElement>("wt-price-input")!;
  el.error = long;
  await settled(el);
  const lines = document.createRange();
  lines.selectNodeContents(amount.shadowRoot!.querySelector("[part=error]")!);
  expect(lines.getClientRects().length).toBeGreaterThanOrEqual(2);
  el.error = "";
  await settled(el);
  await keysStay(el, long);
});

it("keeps the rest of the typing error's room under a shorter error", async () => {
  await pageAt(1024, 1366);
  const { el } = await mountWidget<FittedKeys>("test-fitted-keys", {
    amount: true,
    narrow: true,
    typing: long,
  });
  await settled(el);
  await keysStay(el, "Too much");
});

it("keeps the room the field's own error style takes", async () => {
  await pageAt(1024, 1366);
  const { el } = await mountWidget<FittedKeys>("test-fitted-keys", {
    amount: true,
    bigError: true,
  });
  await settled(el);
  await keysStay(el, "Enter an amount");
});

it("measures each error once for each width of the field", async () => {
  await pageAt(1024, 1366);
  const { el } = await mountWidget<FittedKeys>("test-fitted-keys", { amount: true });
  await settled(el);
  const field = el.shadowRoot!.querySelector("wt-price-input")!.shadowRoot!;
  const append = ShadowRoot.prototype.append;
  let measured = 0;
  ShadowRoot.prototype.append = function (this: ShadowRoot, ...nodes) {
    if (this === field) measured++;
    append.apply(this, nodes);
  };
  try {
    for (const error of ["Enter an amount", "", "Too much", "", "Too much", ""]) {
      el.error = error;
      await settled(el);
      el.filler = el.filler + 1;
      await settled(el);
    }
    expect(measured, "at one width").toBe(1);
    el.narrow = true;
    await settled(el);
    expect(measured, "after the field narrows").toBe(2);
  } finally {
    ShadowRoot.prototype.append = append;
  }
});
