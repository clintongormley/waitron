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
