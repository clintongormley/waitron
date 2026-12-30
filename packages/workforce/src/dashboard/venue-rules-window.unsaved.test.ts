import { expect, it } from "vitest";
import { LitElement } from "lit";
import { LeaveController } from "@waitron/ui";
import { showVenue } from "../../test/venue-rules.js";

class VenueHost extends LitElement {
  readonly leave = new LeaveController(this);
}
customElements.define("venue-test-host", VenueHost);
it("reports edits to the dashboard until saved or disconnected", async () => {
  const { el, type, save } = await showVenue();
  const parent = new VenueHost();
  el.replaceWith(parent);
  parent.append(el);
  await el.updateComplete;
  const coordinator = parent.leave.coordinator;
  await type("minutes", "30");
  expect(coordinator.isDirty()).toBe(true);
  await save();
  expect(coordinator.isDirty()).toBe(false);
  await type("minutes", "20");
  expect(coordinator.isDirty()).toBe(true);
  el.remove();
  expect(coordinator.isDirty()).toBe(false);
});
