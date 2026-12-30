import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import { mountWidget, cleanupWidgets } from "./test-helpers.js";
import { TillApi } from "../api/client.js";
import { TillDepartmentTransfers } from "./department-transfers.js";
import { t } from "../i18n/t.js";
const request = {
  id: "one",
  tabId: "tab",
  sourceDepartmentId: "deli",
  destinationDepartmentId: "restaurant",
  senderId: "ana",
  resolvedBy: null,
  destinationZoneId: null,
  status: "pending" as const,
  reason: null,
  createdAt: "2026-10-07T09:00:00Z",
  resolvedAt: null,
  revision: 0,
};
class SenderLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  closes = 0;
  writes: unknown[] = [];
  refusal = false;
  open = true;
  api = new TillApi("", async (_, init) => {
    if (init?.method === "POST") this.writes.push(JSON.parse(String(init.body)));
    const refused = this.refusal && init?.method === "POST";
    return new Response(
      JSON.stringify(
        refused
          ? { error: { code: "department_transfer.not_pending", params: {} } }
          : init?.method === "POST"
            ? { ...request, status: "declined" }
            : { destinations: [{ id: "restaurant", name: "Restaurant" }] },
      ),
      { status: refused ? 409 : 200, headers: { "content-type": "application/json" } },
    );
  });
  override render() {
    return html`<till-department-transfers
        .api=${this.api}
        .open=${this.open}
        .currentTabId=${"tab"}
        .currentTabLabel=${"Tab 12 — Lunch"}
        .snapshot=${{ incoming: [], sent: [], notifications: [], receivingAllowed: true, error: undefined }}
        @close-transfers=${() => {
          this.closes++;
          this.open = false;
          this.requestUpdate();
        }}
      ></till-department-transfers
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("transfer-sender-leave-test-app", SenderLeaveApp);
afterEach(cleanupWidgets);
async function mount() {
  const { el: app } = await mountWidget<SenderLeaveApp>("transfer-sender-leave-test-app", {});
  const form = app.shadowRoot!.querySelector<TillDepartmentTransfers>("till-department-transfers")!;
  await form.updateComplete;
  const row = () => form.shadowRoot!.querySelector<HTMLElement>("[data-ask=restaurant]");
  await vi.waitFor(() => expect(row()).not.toBeNull());
  await new Promise((resolve) => setTimeout(resolve, 410));
  return { app, form, row };
}
function unload() {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
}
it("Escape closes without a destination draft or a write", async () => {
  const { app } = await mount();
  expect(unload()).toBe(false);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(app.closes).toBe(1));
  expect(app.writes).toEqual([]);
});
it("notifies the parent without an unsaved draft", async () => {
  const { app, form, row } = await mount();
  const dirtyAtNotification: boolean[] = [];
  form.addEventListener("transfer-changed", () => dirtyAtNotification.push(unload()));
  row()!.shadowRoot!.querySelector("button")!.click();
  await vi.waitFor(() => expect(dirtyAtNotification).toEqual([false]));
  expect(app.writes).toEqual([{ destinationDepartmentId: "restaurant" }]);
  expect(unload()).toBe(false);
});
it("a refusal survives a parent render without creating an unsaved draft", async () => {
  const { app, form, row } = await mount();
  app.refusal = true;
  row()!.shadowRoot!.querySelector("button")!.click();
  await vi.waitFor(() => expect(form.shadowRoot!.querySelector("[role=alert]")).not.toBeNull());
  app.requestUpdate();
  await app.updateComplete;
  expect(row()).toBeVisible();
  expect(unload()).toBe(false);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(app.closes).toBe(1));
  expect(app.writes).toHaveLength(1);
});
