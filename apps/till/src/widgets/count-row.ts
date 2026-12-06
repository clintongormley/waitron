import type { LitElement } from "lit";
import "@waitron/ui/src/components/wt-count-row.js";
import type { WtCountRow } from "@waitron/ui/src/components/wt-count-row.js";
import { t } from "../i18n/t.js";

/** The row's count for a window's text value; a text that is not a number shows as none. */
export function countOf(text: string): number | null {
  const trimmed = text.trim();
  const count = Number(trimmed);
  return trimmed === "" || !Number.isFinite(count) ? null : count;
}

/** Focus reaches the row's buttons only once the row and its stepper have drawn them. */
export async function focusCountRow(row: WtCountRow): Promise<void> {
  await row.updateComplete;
  await row.renderRoot.querySelector<LitElement>("wt-stepper")?.updateComplete;
  row.focus();
}

export function textOf(count: number | null): string {
  return count === null ? "" : String(count);
}

export const decreaseLabel = (label: string) => t("action.decrease").replace("{label}", label);
export const increaseLabel = (label: string) => t("action.increase").replace("{label}", label);

/** Enter on the row's buttons presses `button` rather than stepping the count, as Enter in the
 * typed field did. */
export function submitCountOnEnter(event: KeyboardEvent, button: HTMLElement | null): void {
  if (
    event.key !== "Enter" ||
    event.defaultPrevented ||
    event.isComposing ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey
  )
    return;
  event.preventDefault();
  if (event.repeat || button === null || ("disabled" in button && button.disabled === true)) return;
  event.stopPropagation();
  button.click();
}

/** The element holding focus under `host`, through every shadow root below it. */
export function deepestFocus(host: Element): HTMLElement | undefined {
  let focused = host.shadowRoot?.activeElement ?? null;
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
  return (focused as HTMLElement | null) ?? undefined;
}

/** The hosts whose shadow roots lie between `root` and `node`, outermost first. */
export function hostsBetween(node: Node, root: Node): LitElement[] {
  const hosts: LitElement[] = [];
  for (let at = node.getRootNode(); at instanceof ShadowRoot && at !== root;) {
    hosts.unshift(at.host as LitElement);
    at = at.host.getRootNode();
  }
  return hosts;
}
