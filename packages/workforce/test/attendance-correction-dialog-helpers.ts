import { page, userEvent } from "vitest/browser";
import { mount as mountElement } from "@waitron/ui/src/test-helpers.js";
import type { AttendanceCorrectionDialog } from "../src/hours-ui/attendance-correction-dialog.js";
import "../src/hours-ui/attendance-correction-dialog.js";

export async function mountDialog(props: Partial<AttendanceCorrectionDialog>) {
  const el = (await mountElement(
    "<workforce-attendance-correction-dialog></workforce-attendance-correction-dialog>",
  )) as AttendanceCorrectionDialog;
  Object.assign(el, { open: true, timeZone: "Europe/Madrid", ...props });
  await el.updateComplete;
  await el.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return el;
}

export function field(el: AttendanceCorrectionDialog, name: string) {
  return el.shadowRoot!.querySelector<HTMLElement>(`[name="${name}"]`)!;
}

export async function fill(el: AttendanceCorrectionDialog, name: string, value: string) {
  const control = field(el, name);
  await (control as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  const input = control.shadowRoot!.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    "input, textarea",
  )!;
  await userEvent.fill(page.elementLocator(input), value);
  await el.updateComplete;
}

export function save(el: AttendanceCorrectionDialog) {
  return el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-save]")!;
}

export function watch(el: AttendanceCorrectionDialog) {
  const seen: CustomEvent[] = [];
  el.addEventListener("correction-save", (event) => seen.push(event as CustomEvent));
  return seen;
}
