import { LitElement, html } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { LeaveController } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import type { VenuePrinters } from "../api/printing-api.js";
import { officePrinter, receiptPrinter } from "../testing/printer-settings-fixture.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { VenuePrintersBox } from "./venue-printers-box.js";
import "./venue-printers-box.js";

const saved: VenuePrinters = { receiptPrinterId: null, invoicePrinterId: null, revision: 3 };

class VenuePrintersLeaveHost extends LitElement {
  api!: DashboardApi;
  readonly leave = new LeaveController(this);

  override render() {
    return html`<dashboard-venue-printers
        .api=${this.api}
        .saved=${saved}
        .printers=${[receiptPrinter]}
        .pagePrinters=${[officePrinter]}
      ></dashboard-venue-printers>
      ${this.leave.render({
        heading: "Unsaved changes",
        message: "Keep your changes?",
        keepLabel: "Keep editing",
        discardLabel: "Discard",
      })}`;
  }
}
customElements.define("venue-printers-leave-host", VenuePrintersLeaveHost);
afterEach(cleanupWidgets);

async function mount() {
  const saveVenuePrinters = vi.fn(async (body: VenuePrinters) => ({ ...body, revision: 4 }));
  const { el } = await mountWidget<VenuePrintersLeaveHost>("venue-printers-leave-host", {
    api: { saveVenuePrinters } as unknown as DashboardApi,
  });
  const box = el.shadowRoot!.querySelector<VenuePrintersBox>("dashboard-venue-printers")!;
  const picker = () =>
    box.shadowRoot!.querySelector("[data-test=venue-receipt-printer]") as HTMLElement & {
      value: string;
    };
  await vi.waitFor(() => expect(picker()).not.toBeNull());
  const choose = async (value: string) => {
    picker().dispatchEvent(
      new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
    );
    await box.updateComplete;
  };
  const leave = () => {
    const proceed = vi.fn();
    const leaving = el.leave.coordinator.request({ scopes: "all", reason: "navigation", proceed });
    return { proceed, leaving };
  };
  const question = () => el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  return { box, picker, choose, leave, question, saveVenuePrinters };
}

it("keeps the page open for a changed printer choice until the person discards it", async () => {
  const { box, picker, choose, leave, question } = await mount();
  await choose(receiptPrinter.id);
  expect(picker().value).toBe(receiptPrinter.id);
  const { proceed, leaving } = leave();
  await vi.waitFor(() => expect(question().open).toBe(true));
  expect(proceed).not.toHaveBeenCalled();
  question().dispatchEvent(
    new CustomEvent("wt-unsaved-choice", { detail: { decision: "discard" } }),
  );
  expect(await leaving).toBe("proceeded");
  expect(proceed).toHaveBeenCalledOnce();
  await box.updateComplete;
  expect(picker().value).toBe("");
});

it("leaves freely when no choice changed", async () => {
  const { leave, question } = await mount();
  const { proceed, leaving } = leave();
  expect(await leaving).toBe("proceeded");
  expect(proceed).toHaveBeenCalledOnce();
  expect(question().open).toBe(false);
});

it("leaves freely once the changed choice is saved", async () => {
  const { box, choose, leave, question, saveVenuePrinters } = await mount();
  await choose(receiptPrinter.id);
  const save = box.shadowRoot!.querySelector("[data-test=venue-printers-save]") as HTMLElement;
  save.click();
  await vi.waitFor(() => expect(saveVenuePrinters).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect((save as HTMLElement & { disabled: boolean }).disabled).toBe(true));
  const { proceed, leaving } = leave();
  expect(await leaving).toBe("proceeded");
  expect(proceed).toHaveBeenCalledOnce();
  expect(question().open).toBe(false);
});
