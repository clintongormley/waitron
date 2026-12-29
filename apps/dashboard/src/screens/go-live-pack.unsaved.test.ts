import { LitElement, html } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { LeaveController } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { GoLivePack } from "./go-live-pack.js";
import { button, packApi, press, shownKey } from "./go-live-pack.test-support.js";
import "./go-live-pack.js";

class GoLivePackLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  readonly api = packApi();
  override render() {
    const copy = { heading: "?", message: "", keepLabel: "Keep", discardLabel: "Discard" };
    return html`<dashboard-go-live-pack .api=${this.api}></dashboard-go-live-pack
      >${this.leave.render(copy)}`;
  }
}
customElements.define("go-live-pack-leave-test-app", GoLivePackLeaveApp);
afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
});

const browserAsks = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

it("has the browser ask before leaving only while a shown pack is unused", async () => {
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const { el: app } = await mountWidget<GoLivePackLeaveApp>("go-live-pack-leave-test-app", {});
  const el = app.shadowRoot!.querySelector<GoLivePack>("dashboard-go-live-pack")!;
  expect(browserAsks()).toBe(false);
  await press(el, "make-pack");
  await expect.poll(() => shownKey(el)).toBeTruthy();
  expect(browserAsks()).toBe(true);
  await press(el, "download");
  await expect.poll(() => button(el, "to-dashboard")).not.toBeNull();
  expect(browserAsks()).toBe(false);
});

it("forgets the pack on Discard", async () => {
  const { el: app } = await mountWidget<GoLivePackLeaveApp>("go-live-pack-leave-test-app", {});
  const el = app.shadowRoot!.querySelector<GoLivePack>("dashboard-go-live-pack")!;
  await press(el, "make-pack");
  await expect.poll(() => shownKey(el)).toBeTruthy();
  const leaving = app.leave.coordinator.request({
    scopes: "all",
    reason: "navigation",
    proceed() {},
  });
  await expect.poll(() => app.leave.coordinator.isAsking()).toBe(true);
  await app.updateComplete;
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await question.updateComplete;
  question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  expect(await leaving).toBe("proceeded");
  await expect.poll(() => shownKey(el)).toBeUndefined();
});
