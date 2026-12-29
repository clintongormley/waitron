import { LitElement, html } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { LeaveController } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { GoLiveScreen } from "./go-live-screen.js";
import { goLivePage } from "./go-live-screen.test-support.js";
import "./go-live-screen.js";

class GoLiveLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  api!: DashboardApi;
  override render() {
    const copy = { heading: "?", message: "", keepLabel: "Keep", discardLabel: "Discard" };
    return html`<dashboard-go-live .api=${this.api}></dashboard-go-live>${this.leave.render(copy)}`;
  }
}
customElements.define("go-live-leave-test-app", GoLiveLeaveApp);
afterEach(cleanupWidgets);

async function open() {
  const { el: app } = await mountWidget<GoLiveLeaveApp>("go-live-leave-test-app", {
    api: {
      getGoLivePage: async () => goLivePage,
      goLive: async () => ({}),
    } as unknown as DashboardApi,
  });
  const screen = app.shadowRoot!.querySelector<GoLiveScreen>("dashboard-go-live")!;
  const root = screen.shadowRoot!;
  await vi.waitFor(() => expect(root.querySelector("input[name=understand]")).not.toBeNull());
  const tick = root.querySelector<HTMLInputElement>("input[name=understand]")!;
  return { app, coordinator: app.leave.coordinator, screen, root, tick };
}

it("asks before leaving once something is filled in, and empties the form on Discard", async () => {
  const { app, coordinator, tick } = await open();
  expect(coordinator.isDirty()).toBe(false);
  await userEvent.click(tick);
  expect(coordinator.isDirty()).toBe(true);
  const leaving = coordinator.request({ scopes: "all", reason: "navigation", proceed() {} });
  await vi.waitFor(() => expect(coordinator.isAsking()).toBe(true));
  await app.updateComplete;
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await userEvent.click(question.shadowRoot!.querySelector("[data-choice=discard]")!);
  expect(await leaving).toBe("proceeded");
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

it("leaves without a question once going live started", async () => {
  const { coordinator, root, tick } = await open();
  await userEvent.click(tick);
  await userEvent.click(root.querySelector("[data-test=go-live]")!);
  await vi.waitFor(() => expect(coordinator.isDirty()).toBe(false));
});
