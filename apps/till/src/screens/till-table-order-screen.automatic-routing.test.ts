import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import { beer, flan, mount, store } from "./till-table-order-screen.test-helpers.js";

const expected = {
  billId: "bill",
  editorVersion: 4,
  draftId: "draft",
  draftRevision: 7,
};
async function saved() {
  const { el } = await mount();
  const draft = store(el);
  draft.addProduct(beer, "2");
  draft.addProduct(flan, "1");
  const checks = vi.fn();
  el.addEventListener("check-dead-ends", checks);

  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  el.orderId = "bill";
  el.billEdit = { ...expected };
  el.routingRevision = 7;
  await el.updateComplete;
  return { el, draft, checks };
}
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  vi.useRealTimers();
});

it("a saved revision asks no station question and sends nothing by itself", async () => {
  const { el, draft, checks } = await saved();
  const submitted = vi.fn();
  el.addEventListener("submit-draft", submitted);
  await vi.advanceTimersByTimeAsync(400);
  expect(checks).not.toHaveBeenCalled();
  expect(el.shadowRoot!.querySelector("[data-draft-preview]")).toBeNull();
  expect(submitted).not.toHaveBeenCalled();
  expect(draft.lines.map((line) => line.quantity)).toEqual(["2", "1"]);
});
