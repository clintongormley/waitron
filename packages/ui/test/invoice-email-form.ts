import {
  createLeaveCoordinator,
  type ConfirmLeave,
  type LeaveCoordinator,
} from "@waitron/ui-core/unsaved-changes";
import { onTestFinished } from "vitest";
import { page, userEvent } from "vitest/browser";
import "../src/components/wt-invoice-email-dialog.js";
import type { WtInput } from "../src/components/wt-input.js";

export const emailLabels = {
  heading: "Send by email",
  address: "Customer email",
  invalid: "Enter a valid address.",
  send: "Send",
  cancel: "Cancel",
};

export async function mountInvoiceEmailForm(
  host: HTMLElement,
  {
    open = true,
    withDrafts = false,
    recipient,
    ask = async () => "keep" as const,
  }: { open?: boolean; withDrafts?: boolean; recipient?: string; ask?: ConfirmLeave } = {},
) {
  const coordinator = withDrafts ? createLeaveCoordinator(ask, window) : undefined;
  if (coordinator) {
    onTestFinished(() => coordinator.dispose());
    host.addEventListener("wt-leave-coordinator", (event) =>
      (event as CustomEvent<{ accept(coordinator: LeaveCoordinator): void }>).detail.accept(
        coordinator,
      ),
    );
  }
  const form = document.createElement("wt-invoice-email-dialog");
  form.labels = emailLabels;
  form.open = open;
  form.recipient = recipient;
  host.append(form);
  await form.updateComplete;
  const dialog = form.shadowRoot!.querySelector("wt-dialog")!;
  await dialog.updateComplete;
  const field = dialog.querySelector("wt-input");
  const send = dialog.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-email-send]")!;
  const actions = dialog.querySelector("wt-form-actions")!;
  return { form, dialog, field, send, actions, coordinator };
}

export async function fillEmail(field: WtInput, value: string): Promise<void> {
  await field.updateComplete;
  await userEvent.fill(page.elementLocator(field.shadowRoot!.querySelector("input")!), value);
}
