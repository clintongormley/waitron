import { LitElement } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { DeclineDialog } from "./decline-dialog.js";
import { cleanup, mount } from "./test-helpers.js";
import "./components/wt-button.js";

class Decision extends LitElement {
  dialog = new DeclineDialog(
    this,
    () => "Cancel",
    () => "Decline",
    200,
  );
  override render() {
    return this.dialog.render();
  }
}
customElements.define("test-decline", Decision);
afterEach(cleanup);

it("keeps a refused message for retry, then closes after sending it", async () => {
  const host = (await mount("<test-decline></test-decline>")) as Decision;
  const send = vi.fn().mockImplementationOnce(() => host.dialog.refuse("Try again"));
  host.dialog.ask("one", "Decline?", "Guest", "Message", send);
  await host.updateComplete;
  const modal = host.shadowRoot!.querySelector("wt-modal")!;
  const field = modal.querySelector("wt-textarea")!;
  expect(field.maxlength).toBe(200);
  field.value = " Try tomorrow ";
  const confirm = modal.querySelector<HTMLElement>("[data-confirm-decline]")!;
  confirm.click();
  await expect.poll(() => modal.querySelector("wt-form-actions")?.error).toBe("Try again");
  expect(modal.open).toBe(true);
  expect(field.value).toBe(" Try tomorrow ");
  confirm.click();
  await expect.poll(() => modal.open).toBe(false);
  expect(send).toHaveBeenNthCalledWith(2, "Try tomorrow");
});

it("omits the message when there is no recipient", async () => {
  const host = (await mount("<test-decline></test-decline>")) as Decision;
  host.dialog.ask("two", "Decline?", "Guest", "", () => {});
  await host.updateComplete;
  expect(host.shadowRoot!.querySelector("wt-modal")!.querySelector("wt-textarea")).toBeNull();
});
