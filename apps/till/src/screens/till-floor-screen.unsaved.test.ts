import { afterEach, beforeEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import type { TableState } from "../api/floor-api.js";
import "./till-floor-screen.js";

const freeTable: TableState = {
  id: "t1",
  label: "4",
  shortName: "4",
  zoneId: "z1",
  state: "free",
  condition: "free",
  hasOpenTab: false,
  pendingDeliveries: 0,
  pendingToServe: 0,
  readyToServe: 0,
  timingBand: "fresh",
  nextReservation: null,
  today: null,
  signals: [],
  party: null,
};
class FloorLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  opened: unknown[] = [];
  override render() {
    return html`<till-floor-screen
        .zones=${[{ id: "z1", name: "Dining room", displayOrder: 0, active: true, serviceMode: "table_tab" }]}
        .tables=${[freeTable]}
        .canChangeToday=${true}
        @open-table=${(event: CustomEvent) => this.opened.push(event.detail)}
      ></till-floor-screen
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("floor-leave-test-app", FloorLeaveApp);
beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);
it("the actual floor keeps a selected guest count on Keep, discards without opening, and seats the fresh form directly", async () => {
  const { el: app } = await mountWidget<FloorLeaveApp>("floor-leave-test-app", {});
  const floor = app.shadowRoot!.querySelector("till-floor-screen")!;
  await floor.updateComplete;
  const tap = async () => {
    floor.shadowRoot!.querySelector<HTMLElement>('[data-table="t1"]')!.click();
    await floor.updateComplete;
    const form = floor.shadowRoot!.querySelector("till-seat-dialog")!;
    await form.updateComplete;
    await form.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
    return form;
  };
  const form = await tap();
  const tile = (dialog: typeof form, value: number) =>
    dialog.renderRoot
      .querySelector(`[data-count="${value}"]`)!
      .shadowRoot!.querySelector("button")!;
  await userEvent.click(tile(form, 3));
  await userEvent.keyboard("{Escape}");
  await app.updateComplete;
  const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  expect(q.open).toBe(true);
  expect(app.opened).toEqual([]);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  expect(floor.shadowRoot!.querySelector("till-seat-dialog")).toBe(form);
  expect(tile(form, 3).getAttribute("aria-pressed")).toBe("true");
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.poll(() => floor.shadowRoot!.querySelector("till-seat-dialog")).toBeNull();
  expect(app.opened).toEqual([]);
  const fresh = await tap();
  const action =
    fresh.renderRoot.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-seat-confirm]")!;
  expect(action.disabled).toBe(true);
  await userEvent.click(tile(fresh, 2));
  await userEvent.click(action);
  await expect.poll(() => floor.shadowRoot!.querySelector("till-seat-dialog")).toBeNull();
  expect(app.opened).toEqual([{ tableId: "t1", seated: false, guestCount: 2 }]);
  expect(q.open).toBe(false);
});
