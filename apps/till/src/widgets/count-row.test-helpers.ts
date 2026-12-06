import type { WtCountRow } from "@waitron/ui/src/components/wt-count-row.js";

export const countStepper = (row: Element) =>
  row.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-stepper"]>("wt-stepper")!;

export const countButton = (row: Element, step: -1 | 1) =>
  countStepper(row).shadowRoot!.querySelector<HTMLButtonElement>(`button[data-step="${step}"]`)!;

/** The count the row draws: a number, or "–" for none. */
export const countShown = (row: Element) =>
  countStepper(row).shadowRoot!.querySelector("[aria-live]")!.textContent!.trim();

async function settled(row: WtCountRow): Promise<void> {
  await row.updateComplete;
  await countStepper(row).updateComplete;
}

export async function pressCount(row: WtCountRow, step: -1 | 1, times = 1): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await settled(row);
    countButton(row, step).click();
  }
  await settled(row);
}

/** Presses − or + until the row reads `target`; null presses − past the least count. */
export async function stepCountTo(row: WtCountRow, target: number | null): Promise<void> {
  for (let presses = 0; row.value !== target; presses += 1) {
    if (presses > 1000) throw new Error(`count stuck at ${row.value}, wanted ${target}`);
    const up = target !== null && (row.value === null || row.value < target);
    await pressCount(row, up ? 1 : -1);
  }
  await settled(row);
}

/** A count the buttons cannot reach (below `min`, above `max`, not whole), sent as the stepper
 * would send it, to reach the window's own checks. */
export async function offerCount(row: WtCountRow, value: number | null): Promise<void> {
  await settled(row);
  countStepper(row).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await settled(row);
}

/** Stands in for text once typed into the field the row replaced: blank or a whole count the
 * buttons reach from the row's count is pressed to, anything else is offered as its number. */
export async function enterCount(row: WtCountRow, text: string): Promise<void> {
  const trimmed = text.trim();
  if (trimmed === "") {
    await (row.clearable ? stepCountTo(row, null) : offerCount(row, null));
    return;
  }
  const count = Number(trimmed);
  const fromWhole = row.value === null || Number.isInteger(row.value);
  const reachable =
    fromWhole &&
    /^\d+$/.test(trimmed) &&
    count >= Math.max(row.min, 1) &&
    (row.max === null || count <= row.max);
  await (reachable ? stepCountTo(row, count) : offerCount(row, count));
}
