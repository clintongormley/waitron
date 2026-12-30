import { LitElement, html } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { LeaveController, type WtSwitch } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { GoLivePack } from "./go-live-pack.js";
import { LOST, button, packApi, press, shownKey } from "./go-live-pack.test-support.js";
import type { GoLiveScreen } from "./go-live-screen.js";
import {
  goLiveApi,
  goLiveCertificate,
  goLivePage,
  noCertificate,
} from "./go-live-screen.test-support.js";
import "./go-live-screen.js";

class GoLiveLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  api!: DashboardApi;
  pack?: ReturnType<typeof packApi>;
  override render() {
    const copy = { heading: "?", message: "", keepLabel: "Keep", discardLabel: "Discard" };
    const page = this.pack
      ? html`<dashboard-go-live-pack .api=${this.pack}></dashboard-go-live-pack>`
      : html`<dashboard-go-live .api=${this.api}></dashboard-go-live>`;
    return html`${page}${this.leave.render(copy)}`;
  }
}
customElements.define("go-live-leave-test-app", GoLiveLeaveApp);
afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
});

async function open() {
  const { el: app } = await mountWidget<GoLiveLeaveApp>("go-live-leave-test-app", {
    api: goLiveApi({ getGoLivePage: async () => goLivePage }),
  });
  const screen = app.shadowRoot!.querySelector<GoLiveScreen>("dashboard-go-live")!;
  const root = screen.shadowRoot!;
  await vi.waitFor(() => expect(root.querySelector("input[name=understand]")).not.toBeNull());
  const tick = root.querySelector<HTMLInputElement>("input[name=understand]")!;
  return { app, coordinator: app.leave.coordinator, screen, root, tick };
}

async function discard(app: GoLiveLeaveApp) {
  const { coordinator } = app.leave;
  const leaving = coordinator.request({ scopes: "all", reason: "navigation", proceed() {} });
  await vi.waitFor(() => expect(coordinator.isAsking()).toBe(true));
  await app.updateComplete;
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await userEvent.click(question.shadowRoot!.querySelector("[data-choice=discard]")!);
  expect(await leaving).toBe("proceeded");
}

it("asks before leaving once something is filled in, and empties the form on Discard", async () => {
  const { app, coordinator, tick } = await open();
  expect(coordinator.isDirty()).toBe(false);
  await userEvent.click(tick);
  expect(coordinator.isDirty()).toBe(true);
  await discard(app);
  await vi.waitFor(() => expect(tick.checked).toBe(false));
});

it("empties the form on Cancel without a question, and then says so", async () => {
  const { coordinator, screen, root, tick } = await open();
  await userEvent.click(tick);
  const cancelled = vi.fn(() => expect(coordinator.isDirty()).toBe(false));
  screen.addEventListener("go-live-cancelled", cancelled);
  await userEvent.click(root.querySelector("[slot=cancel]")!);
  expect(cancelled).toHaveBeenCalledTimes(1);
  expect(coordinator.isAsking()).toBe(false);
  await vi.waitFor(() => expect(tick.checked).toBe(false));
});

it("asks before letters are lost, and Discard and Cancel put the box's back", async () => {
  const { app, coordinator, screen, root } = await open();
  const shared = () => root.querySelector<WtSwitch>("[name=sharedTaxId]")!;
  const turnOn = async () => {
    await userEvent.click(shared().shadowRoot!.querySelector("input")!);
    await screen.updateComplete;
    expect([shared().checked, coordinator.isDirty()]).toEqual([true, true]);
  };
  await turnOn();
  await discard(app);
  await vi.waitFor(() => expect(shared().checked).toBe(false));
  await turnOn();
  await userEvent.click(root.querySelector("[slot=cancel]")!);
  await vi.waitFor(() => expect(shared().checked).toBe(false));
  expect([coordinator.isAsking(), coordinator.isDirty()]).toEqual([false, false]);
});

it("forgets the tick when Check the time replaces the form with a refusal", async () => {
  const { coordinator, screen, root, tick } = await open();
  const params = { reason: "time_not_synchronised" };
  screen.api.goLive = vi.fn().mockRejectedValue({ code: "go_live.refused", params, status: 409 });
  screen.api.getGoLivePage = vi.fn().mockResolvedValue(stopped);
  await userEvent.click(tick);
  await userEvent.click(root.querySelector("[data-test=go-live]")!);
  await userEvent.click(root.querySelector(".refusal-action wt-button")!);
  await vi.waitFor(() => expect(tick.isConnected).toBe(false));
  expect(coordinator.isDirty()).toBe(false);
});

const lost = async () => Promise.reject(LOST);
const stopped = { refusal: { code: "cloud.unavailable", params: {} } };
const failedStart = {
  getGoLive: async () => Promise.reject({ ...LOST, status: 404 }),
  getRecoveryStatus: async () => ({ failures: 3, level: "" }),
};
it("asks nothing once the tick has gone with its card", async () => {
  const { coordinator, screen, root, tick } = await open();
  screen.certificate = goLiveCertificate();
  await userEvent.click(tick);
  Object.assign(screen.api, { goLive: lost, getGoLivePage: async () => noCertificate });
  await userEvent.click(root.querySelector("[data-test=go-live]")!);
  await vi.waitFor(() => expect(tick.isConnected).toBe(false));
  expect(coordinator.isDirty()).toBe(false);
});

it.each([
  ["once going live started", {}, [], 0],
  ["for the page of a failed start", { goLive: lost, ...failedStart }, [false], 0],
  ["by Cancel once refused", { goLive: lost, getGoLivePage: async () => stopped }, [], 1],
])("leaves without a question %s", async (_when, then, dirty, cancels) => {
  const { coordinator, screen, root, tick } = await open();
  const assign = vi.fn(() => coordinator.isDirty());
  screen.page = { assign };
  const cancelled = vi.fn();
  screen.addEventListener("go-live-cancelled", cancelled);
  Object.assign(screen.api, then);
  await userEvent.click(tick);
  expect(coordinator.isDirty()).toBe(true);
  await userEvent.click(root.querySelector("[data-test=go-live]")!);
  await vi.waitFor(() => expect(coordinator.isDirty()).toBe(false));
  expect(assign.mock.results.map(({ value }) => value)).toEqual(dirty);
  if (cancels) await userEvent.click(root.querySelector("[slot=cancel]")!);
  expect(cancelled).toHaveBeenCalledTimes(cancels);
});

const browserAsks = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

it("has the browser ask before leaving only while a shown pack is unused, and Discard forgets it", async () => {
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const { el: app } = await mountWidget<GoLiveLeaveApp>("go-live-leave-test-app", {
    pack: packApi(),
  });
  const el = app.shadowRoot!.querySelector<GoLivePack>("dashboard-go-live-pack")!;
  const make = async () => {
    expect(browserAsks()).toBe(false);
    await press(el, "make-pack");
    await expect.poll(() => shownKey(el)).toBeTruthy();
    expect(browserAsks()).toBe(true);
  };
  await make();
  await discard(app);
  await expect.poll(() => shownKey(el)).toBeUndefined();
  await make();
  await press(el, "download");
  await expect.poll(() => button(el, "to-dashboard")).not.toBeNull();
  expect(browserAsks()).toBe(false);
});
