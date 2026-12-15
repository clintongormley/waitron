import { expect } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { TillSupervisorOverrideDialog } from "./supervisor-override-dialog.js";

const SHEETS = ":is(till-cancel-sheet, till-discount-sheet, till-extra-cancel-sheet):not([inert])";
const ELEMENT = "till-supervisor-override-dialog";

/** The approver's PIN step inside one of `host`'s Cancel, Discount or extra sheets. */
export function approvalIn(host: Element): TillSupervisorOverrideDialog | null {
  for (const sheet of host.shadowRoot!.querySelectorAll(SHEETS)) {
    const step = sheet.shadowRoot?.querySelector<TillSupervisorOverrideDialog>(ELEMENT);
    if (step) return step;
  }
  return null;
}

/** Chooses `personId` in Who approves. */
export async function chooseApprover(
  override: TillSupervisorOverrideDialog,
  personId: string,
): Promise<void> {
  await override.updateComplete;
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

/** The refusal the approver's step shows, "" when none is: the words above the dots as a person
 * reads them, a wait's seconds included. */
export function shownRefusal(override: TillSupervisorOverrideDialog): string {
  const alert = override.shadowRoot!.querySelector('[role="alert"]');
  const shown = alert?.closest(".pin-line") ?? alert;
  return shown?.textContent?.replace(/\s+/g, " ").trim() ?? "";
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
  await frames(2);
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

async function frames(count: number): Promise<void> {
  for (let frame = 0; frame < count; frame++)
    await new Promise((resolve) => requestAnimationFrame(resolve));
}

function deepFocus(): string {
  const chain: string[] = [];
  for (let at = document.activeElement; at !== null; at = at.shadowRoot?.activeElement ?? null)
    chain.push(at.localName);
  return chain.join(" > ");
}

/** Stands in for the till's foot bar under `host`, which a side panel's height cap keeps clear of. */
export function standInForFootBar(host: Element): void {
  (host as HTMLElement).style.setProperty("--wt-menu-sheet-bottom-offset", "80px");
}

/** With the step drawn in `host`'s sheet as a side panel at 1280 × 800, chooses its first approver
 * and types two digits, then turns the screen to 844 × 390 and back: the step rises from the
 * bottom with Who approves above its buttons, then returns to the side panel, the approver, the
 * digits and the focus kept throughout. */
export async function expectApprovalStepFollowsTheScreen(host: Element): Promise<void> {
  const shadow = host.shadowRoot!;
  const sheet = shadow.querySelector("wt-step-sheet")!;
  const step = shadow.querySelector<TillSupervisorOverrideDialog>(ELEMENT)!;
  await expect.poll(() => sheet.hasAttribute("data-sheet-panel")).toBe(true);
  await chooseApprover(step, step.authorizers[0]!.personId);
  await typeApproverPin(step, "12");
  const padHost = step.shadowRoot!.querySelector<HTMLElement>("till-numeric-pad")!;
  padHost.focus();
  const kept = () => ({
    approver: step.shadowRoot!.querySelector("wt-combobox")!.value,
    digits: step.shadowRoot!.querySelectorAll("[data-pin-dot]").length,
    focused: step.shadowRoot!.activeElement === padHost,
  });
  const before = { approver: step.authorizers[0]!.personId, digits: 2, focused: true };
  expect(kept()).toEqual(before);
  // Past the frames in which the sheet checks the panel's room after drawing.
  await frames(3);
  expect(sheet.hasAttribute("data-sheet-panel")).toBe(true);

  await page.viewport(844, 390);
  await expect.poll(() => sheet.hasAttribute("data-sheet-panel")).toBe(false);
  await frames(2);
  const who = step.shadowRoot!.querySelector("wt-combobox")!.getBoundingClientRect();
  const actions = step.shadowRoot!.querySelector(".step-actions")!.getBoundingClientRect();
  expect(who.bottom, JSON.stringify({ who, actions })).toBeLessThanOrEqual(actions.top);
  expect(kept()).toEqual(before);

  await page.viewport(1280, 800);
  await expect.poll(() => sheet.hasAttribute("data-sheet-panel")).toBe(true);
  expect(kept()).toEqual(before);
}

/** Where `element`'s text starts: its box's left edge plus its own left padding. */
function textLeft(element: Element): number {
  return element.getBoundingClientRect().left + parseFloat(getComputedStyle(element).paddingLeft);
}

/** Checks that everything the step drawn in `host`'s sheet shows starts at the heading's left edge:
 * what is approved, why, Who approves, the pad, the refusal line and the buttons, or the sentence
 * saying nobody can approve; and that a wrong PIN's words are centred over the dots. */
export async function expectApprovalStepLinesUp(host: Element): Promise<void> {
  const shadow = host.shadowRoot!;
  const step = shadow.querySelector<TillSupervisorOverrideDialog>(ELEMENT)!;
  const own = step.shadowRoot!;
  const lefts: Record<string, number> = {
    heading: textLeft(shadow.querySelector("wt-step-sheet")!.shadowRoot!.querySelector("h2")!),
    what: textLeft(shadow.querySelector("[data-approval-what]")!),
  };
  const why = own.querySelector("[data-override-reason]");
  if (why !== null) lefts.why = textLeft(why);
  if (step.authorizers.length === 0)
    lefts.nobody = textLeft(own.querySelector(".prompt:not([data-override-reason])")!);
  else {
    const personId = step.authorizers[0]!.personId;
    await chooseApprover(step, personId);
    await typeApproverPin(step, "1234");
    own.querySelector<HTMLElement>(".authorize")!.click();
    step.error = { code: "pin.invalid", personId };
    await step.updateComplete;
    for (const shake of own.querySelector(".pin-dots")!.getAnimations()) shake.finish();
    const words = document.createRange();
    words.selectNodeContents(own.querySelector(".pin-line")!);
    const line = words.getBoundingClientRect();
    const dots = [...own.querySelectorAll("[data-pin-dot]")].map((dot) =>
      dot.getBoundingClientRect(),
    );
    expect(dots).toHaveLength(4);
    expect((line.left + line.right) / 2).toBeCloseTo((dots[0]!.left + dots[3]!.right) / 2, 0);
    step.error = { code: "authorization.not_permitted", personId };
    await step.updateComplete;
    const combobox = own.querySelector("wt-combobox")!;
    lefts.field = combobox.shadowRoot!.querySelector(".trigger")!.getBoundingClientRect().left;
    const keys = own.querySelector("till-numeric-pad")!.shadowRoot!.querySelectorAll("[data-key]");
    lefts.pad = keys[0]!.getBoundingClientRect().left;
    lefts.refusal = textLeft(own.querySelector('[role="alert"]')!);
  }
  lefts.cancel = own.querySelector(".cancel")!.getBoundingClientRect().left;
  for (const [what, left] of Object.entries(lefts))
    expect(left, `${what}: ${JSON.stringify(lefts)}`).toBeCloseTo(lefts.heading!, 0);
}
