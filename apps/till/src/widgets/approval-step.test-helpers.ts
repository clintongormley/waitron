import { expect } from "vitest";
import { userEvent } from "vitest/browser";
import type { TillSupervisorOverrideDialog } from "./supervisor-override-dialog.js";

const SHEETS = "till-cancel-sheet, till-discount-sheet, till-extra-cancel-sheet";
const ELEMENT = "till-supervisor-override-dialog";

/** The approver's PIN step inside one of `host`'s Cancel, Discount or extra sheets. */
export function approvalIn(host: Element): TillSupervisorOverrideDialog | null {
  for (const sheet of host.shadowRoot!.querySelectorAll(SHEETS)) {
    const step = sheet.shadowRoot?.querySelector<TillSupervisorOverrideDialog>(ELEMENT);
    if (step) return step;
  }
  return null;
}

/** Chooses `personId`: its name button in the window, or its option in the step's Who approves. */
export async function chooseApprover(
  override: TillSupervisorOverrideDialog,
  personId: string,
): Promise<void> {
  await override.updateComplete;
  const button = override.shadowRoot!.querySelector<HTMLElement>(`[data-person="${personId}"]`);
  if (button !== null) {
    button.click();
    await override.updateComplete;
    return;
  }
  const field = override.shadowRoot!.querySelector("wt-combobox")!;
  await field.updateComplete;
  field.shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
  await field.updateComplete;
  const name = override.authorizers.find((person) => person.personId === personId)!.displayName;
  [...field.shadowRoot!.querySelectorAll<HTMLElement>("[role=option]")]
    .find((option) => option.textContent?.trim() === name)!
    .click();
  await override.updateComplete;
}

/** Presses each digit on the approver's pad. */
export async function typeApproverPin(
  override: TillSupervisorOverrideDialog,
  digits: string,
): Promise<void> {
  for (const digit of digits) {
    override
      .shadowRoot!.querySelector("till-numeric-pad")!
      .shadowRoot!.querySelector<HTMLElement>(`[data-key="${digit}"]`)!
      .click();
    await override.updateComplete;
  }
}

/** Checks the step drawn in `host`'s sheet on a short screen, choosing its first approver: what is approved in the muted colour,
 * Who approves below the heading, and, with the rows scrolled to their end, the button row at the
 * sheet's foot, every key above it and the pad's focus ring clear of its line. */
export async function expectApprovalStepFits(host: Element): Promise<void> {
  const shadow = host.shadowRoot!;
  const stepSheet = shadow.querySelector("wt-step-sheet")!.shadowRoot!;
  const step = shadow.querySelector<TillSupervisorOverrideDialog>(ELEMENT)!;
  const muted = document.createElement("span");
  muted.style.color = "var(--wt-color-text-muted)";
  shadow.append(muted);
  const whatColour = getComputedStyle(shadow.querySelector("[data-approval-what]")!).color;
  const mutedColour = getComputedStyle(muted).color;
  muted.remove();
  expect(whatColour).toBe(mutedColour);

  await chooseApprover(step, step.authorizers[0]!.personId);
  const padHost = step.shadowRoot!.querySelector<HTMLElement>("till-numeric-pad")!;
  const heading = stepSheet.querySelector("h2")!.getBoundingClientRect();
  expect(
    step.shadowRoot!.querySelector("wt-combobox")!.getBoundingClientRect().top,
  ).toBeGreaterThanOrEqual(heading.bottom);

  const rows = stepSheet.querySelector<HTMLElement>(".rows")!;
  expect(rows.scrollHeight, "the step scrolls").toBeGreaterThan(rows.clientHeight);
  rows.scrollTop = rows.scrollHeight;
  for (let frame = 0; frame < 2; frame++)
    await new Promise((resolve) => requestAnimationFrame(resolve));
  await userEvent.keyboard("{Shift}");
  padHost.focus({ preventScroll: true });
  const sheet = stepSheet.querySelector(".sheet")!.getBoundingClientRect();
  const bar = step.shadowRoot!.querySelector("wt-foot-button-bar")!.getBoundingClientRect();
  const pad = padHost.shadowRoot!.querySelector<HTMLElement>(".pad")!;
  const at = JSON.stringify({ sheet, bar, pad: pad.getBoundingClientRect() });
  expect(Math.abs(bar.bottom - sheet.bottom), at).toBeLessThanOrEqual(1);
  for (const key of pad.querySelectorAll("[data-key]"))
    expect(key.getBoundingClientRect().bottom, at).toBeLessThanOrEqual(bar.top);
  expect(pad.matches(":focus-visible"), `focus on ${String(deepFocus())}`).toBe(true);
  const ring = getComputedStyle(pad);
  expect(parseFloat(ring.outlineWidth)).toBeGreaterThan(0);
  expect(
    pad.getBoundingClientRect().bottom +
      parseFloat(ring.outlineOffset) +
      parseFloat(ring.outlineWidth),
    at,
  ).toBeLessThanOrEqual(bar.top);
}

function deepFocus(): string {
  const chain: string[] = [];
  for (let at = document.activeElement; at !== null; at = at.shadowRoot?.activeElement ?? null)
    chain.push(at.localName);
  return chain.join(" > ");
}
