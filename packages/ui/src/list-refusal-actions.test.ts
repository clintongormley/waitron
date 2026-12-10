import { LitElement, html } from "lit";
import { afterEach, expect, test } from "vitest";
import { ListRefusalActions } from "./list-refusal-actions.js";
import { cleanup, mount } from "./test-helpers.js";

const refusal = "The change could not be saved.";

class RefusalList extends LitElement {
  static override styles = [ListRefusalActions.styles];

  message = refusal;
  inPage = false;
  readonly #refusals = new ListRefusalActions(this, ".list", () => {
    this.message = "";
    this.requestUpdate();
  });

  override render() {
    return html`<section class="list">
        <button>List action</button>
        ${this.#refusals.render(this.message, "Close", this.inPage ? { inPage: true } : undefined)}
      </section>
      <button class="other">Other action</button>`;
  }
}
customElements.define("test-refusal-list", RefusalList);
afterEach(cleanup);

async function fixture() {
  const list = (await mount("<test-refusal-list></test-refusal-list>")) as RefusalList;
  const panel = () =>
    list.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>("wt-banner");
  const act = (type: string, detail?: unknown, selector = ".list button") =>
    list
      .shadowRoot!.querySelector(selector)!
      .dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail }));
  return { list, panel, act };
}

test("Close clears the refusal", async () => {
  const { list, panel } = await fixture();
  await panel()!.updateComplete;
  panel()!.shadowRoot!.querySelector("wt-icon-button")!.click();
  await list.updateComplete;
  expect(panel()).toBeNull();
});

test("an in-page refusal scrolls with the content and leaves a gap without a shadow", async () => {
  const { list, panel } = await fixture();
  list.inPage = true;
  list.requestUpdate();
  await list.updateComplete;
  await panel()!.updateComplete;
  const wrapper = panel()!.parentElement!;
  const bar = panel()!.shadowRoot!.querySelector(".panel")!;
  expect(getComputedStyle(bar).boxShadow).toBe("none");
  expect(getComputedStyle(wrapper).position).toBe("static");
  const next = list.shadowRoot!.querySelector(".other")!;
  expect(next.getBoundingClientRect().top - wrapper.getBoundingClientRect().bottom).toBe(12);
});

test.each([
  ["wt-row-actions-toggle", { open: true }],
  ["wt-search-change", undefined],
  ["wt-query-change", undefined],
  ["wt-filter-change", undefined],
  ["wt-sort-change", undefined],
  ["wt-selection-change", undefined],
])("%s clears the list refusal", async (type, detail) => {
  const { list, panel, act } = await fixture();
  act(type, detail);
  await list.updateComplete;
  expect(panel()).toBeNull();
});

test("redraw, closing a row menu and an action outside the list leave the refusal visible", async () => {
  const { list, panel, act } = await fixture();
  act("wt-row-actions-toggle", { open: false });
  act("wt-filter-change", undefined, ".other");
  list.requestUpdate();
  await list.updateComplete;
  expect(panel()?.message).toBe(refusal);
});
