import { expect, it } from "vitest";
import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import { showVenue } from "../../test/venue-rules.js";

class VenueHost extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`<slot></slot
      >${this.leave.render({ heading: "Unsaved changes", message: "Discard changes?", keepLabel: "Keep editing", discardLabel: "Discard" })}`;
  }
}
customElements.define("venue-test-host", VenueHost);
async function mount() {
  const parent = new VenueHost();
  const form = await showVenue("light", parent);
  return { ...form, parent, coordinator: parent.leave.coordinator };
}
it("reports edits to the dashboard until saved or disconnected", async () => {
  const { el, type, save, coordinator } = await mount();
  await type("minutes", "30");
  expect(coordinator.isDirty()).toBe(true);
  await save();
  expect(coordinator.isDirty()).toBe(false);
  await type("minutes", "20");
  expect(coordinator.isDirty()).toBe(true);
  el.remove();
  expect(coordinator.isDirty()).toBe(false);
});

it("Escape offers to keep editing or discard and restore the saved break", async () => {
  const { parent, modal, type, number } = await mount();
  await type("minutes", "30");
  const choice = async (answer: string) => {
    const closing = modal.requestClose("escape");
    await expect.poll(() => parent.leave.asking).toBe(true);
    const prompt = parent.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await prompt.updateComplete;
    prompt.shadowRoot!.querySelector<HTMLElement>('[data-choice="' + answer + '"]')!.click();
    expect(await closing).toBe(answer === "discard");
  };
  await choice("keep");
  expect(modal.open).toBe(true);
  expect(number("minutes").value).toBe("30");
  const closed = new Promise((resolve) =>
    modal.addEventListener("wt-close", resolve, { once: true }),
  );
  await choice("discard");
  await closed;
  expect(number("minutes").value).toBe("15");
});

it("blocks close during the write and lets the saved listener close immediately", async () => {
  const { el, type, button, modal, request } = await showVenue();
  let finish!: () => void;
  request.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = () => resolve({ revision: 5 });
    }),
  );
  await type("minutes", "25");
  const close = new Promise<boolean>((resolve) =>
    el.addEventListener("venue-rules-saved", () => resolve(modal.requestClose("cancel"))),
  );
  button.click();
  expect(await modal.requestClose("escape")).toBe(false);
  finish();
  expect(await close).toBe(true);
});

it("Cancel discards the edited break directly", async () => {
  const { el, modal, type, number, parent } = await mount();
  await type("minutes", "30");
  const closed = new Promise((resolve) =>
    modal.addEventListener("wt-close", resolve, { once: true }),
  );
  el.shadowRoot!.querySelector<HTMLElement>('wt-button[slot="cancel"]')!.click();
  expect(parent.leave.asking).toBe(false);
  await closed;
  expect(number("minutes").value).toBe("15");
});
