import type { LitElement } from "lit";

export const foundDocumentKey = "till-found-document";
export const foundDocumentChanges = { [foundDocumentKey]: "open" };
export const noFoundDocument = { [foundDocumentKey]: null };

export type Position = { epoch: string; index: number };
export type RoutePosition = Position & { route: string };
export interface HistoryStep {
  epoch: string;
  route: string;
  pathname: string;
  parent: number;
  opening?: number;
  foundDocument?: true;
  retiredParent?: number;
}

export function foundDocumentRefund(host: LitElement) {
  return (
    host.renderRoot.querySelector("till-give-back-dialog")?.renderRoot.querySelector("wt-dialog") ??
    null
  );
}

export function retireDocumentStep(
  step: HistoryStep | undefined,
  connected: boolean,
  clearAddress: () => void,
): void {
  if (step) {
    step.retiredParent = step.parent;
    delete step.foundDocument;
  }
  if (connected) clearAddress();
  else {
    const url = new URL(location.href);
    url.pathname = url.pathname.replace(/\/document\/[^/]+$/, "");
    history.replaceState(history.state, "", url);
  }
}

export function clearDocumentParentAfterBack(
  activeTab: () => string | undefined,
  replace: (changes: Record<string, string | null>) => void,
): void {
  // Locking is synchronous. When Back reaches the list underneath, replace it with the signed-out address.
  window.addEventListener(
    "popstate",
    () => replace({ "till-tab": activeTab() ?? null, "till-view": null, "till-zone": null }),
    { once: true },
  );
}

export function beforeDuplicateSteps(
  steps: ReadonlyMap<number, HistoryStep>,
  index: number,
  step: HistoryStep,
): number {
  let parent = steps.get(index);
  while (parent?.epoch === step.epoch && parent.route === step.route) {
    index = parent.retiredParent ?? parent.parent;
    parent = steps.get(index);
  }
  return index;
}

export function historyStepAt<Step extends HistoryStep>(
  steps: ReadonlyMap<number, Step>,
  position: Position,
  route: string,
): Step | undefined {
  const step = steps.get(position.index);
  return step?.epoch === position.epoch && step.route === route ? step : undefined;
}

export function retiredStepTarget(
  steps: ReadonlyMap<number, HistoryStep>,
  from: RoutePosition | undefined,
  to: Position | undefined,
): number | undefined {
  if (!from || !to || from.epoch !== to.epoch || to.index >= from.index) return undefined;
  const step = historyStepAt(steps, from, from.route);
  if (step?.retiredParent === undefined) return undefined;
  const target = beforeDuplicateSteps(steps, step.retiredParent, step);
  return to.index > target ? target : undefined;
}

export function replacementRetiredParent<Step extends HistoryStep & { payment?: string }>(
  steps: ReadonlyMap<number, Step>,
  step: Step,
  parent: number,
): number {
  const prior = steps.get(parent);
  // A prior copy may name an earlier bill. Resolve its Back target before rewriting the address.
  return prior?.epoch === step.epoch &&
    prior.payment === step.payment &&
    prior.retiredParent !== undefined
    ? beforeDuplicateSteps(steps, prior.retiredParent, prior)
    : beforeDuplicateSteps(steps, parent, step);
}
