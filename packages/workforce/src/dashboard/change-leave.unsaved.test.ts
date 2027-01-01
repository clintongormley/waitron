import { afterEach, expect, it } from "vitest";
import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import { cleanup, mount } from "@waitron/ui/src/test-helpers.js";
import "./change-leave.js";

class LeaveHost extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`<slot></slot>`;
  }
}
customElements.define("holiday-test-host", LeaveHost);
afterEach(cleanup);

it("guards an edited last day on Back, including while its balance is loading", async () => {
  const parent = (await mount("<holiday-test-host></holiday-test-host>")) as LeaveHost;
  const dates = { startsOn: "2027-08-01", endsOn: "2027-08-10" };
  const editor = document.createElement("wt-change-leave");
  Object.assign(editor, {
    booking: { ...dates, displayName: "Ana Vega" },
    read: async () => dates,
    locale: "en-GB",
    cardYear: 2027,
    todayLabel: "Holidays left today",
  });
  parent.append(editor);
  await editor.updateComplete;
  const root = editor.shadowRoot;
  expect(root?.querySelector("wt-modal")).toBeTruthy();
  const field = root!.querySelector("wt-input")!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("input")!;
  const enter = (value: string) => {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const coordinator = parent.leave.coordinator;
  expect(coordinator.isDirty()).toBe(false);
  enter("2027-08-08");
  expect(coordinator.isDirty()).toBe(true);
  enter(dates.endsOn);
  expect(coordinator.isDirty()).toBe(false);
  enter("2027-08-08");
  editor.remove();
  expect(coordinator.isDirty()).toBe(false);
  parent.append(editor);
  await editor.updateComplete;
  expect(coordinator.isDirty()).toBe(true);
  root!.querySelector<HTMLElement>("[slot=cancel]")!.click();
  await expect.poll(() => coordinator.isAsking()).toBe(true);
});
