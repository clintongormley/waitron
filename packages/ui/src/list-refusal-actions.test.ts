import { LitElement, html } from "lit";
import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { ListRefusalActions } from "./list-refusal-actions.js";
import { cleanup, mount } from "./test-helpers.js";

const refusal = "The change could not be saved.";

class RefusalList extends LitElement {
  static override styles = [ListRefusalActions.styles];

  message = refusal;
  tone?: "warning";
  readonly #refusals = new ListRefusalActions(this, ".list", () => {
    this.message = "";
    this.requestUpdate();
  });

  override render() {
    return html`<section class="list" style="min-height: 250vh">
        <h2 style="margin-bottom: 125vh">List</h2>
        <button>List action</button>
        ${this.#refusals.render(this.message, "Close", undefined, true, this.tone)}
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

test("list messages default to error and can show a warning", async () => {
  const { list, panel } = await fixture();
  expect(panel()!.tone).toBe("error");
  list.tone = "warning";
  list.requestUpdate();
  await list.updateComplete;
  expect(panel()!.tone).toBe("warning");
});

test("Close returns focus to the list heading without scrolling", async () => {
  const { list, panel } = await fixture();
  await panel()!.updateComplete;
  const close = panel()!.shadowRoot!.querySelector("wt-icon-button")!;
  close.scrollIntoView();
  close.focus({ preventScroll: true });
  const scroll = window.scrollY;
  expect(scroll).toBeGreaterThan(0);
  await userEvent.keyboard("{Enter}");
  expect(panel()).toBeNull();
  expect(list.shadowRoot!.activeElement).toBe(list.shadowRoot!.querySelector("h2"));
  expect(window.scrollY).toBe(scroll);
  await userEvent.keyboard("{Tab}");
  expect(list.shadowRoot!.querySelector("h2")!.hasAttribute("tabindex")).toBe(false);
  expect(list.shadowRoot!.activeElement).toBe(list.shadowRoot!.querySelector(".list button"));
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
