export const foundDocumentKey = "till-found-document";
/** How many windows are open over the page shown, each with its own history step. */
export const windowKey = "till-window";
export const noTable = {
  "till-table": null,
  "till-bill": null,
  "till-pane": null,
  [windowKey]: null,
};
export const windowStep = /\/window\/\d+$/;
/** The address of the page shown, without the steps of any windows open over it. */
export function pageAddress(): string {
  const url = new URL(location.href);
  url.pathname = url.pathname.replace(windowStep, "");
  return url.href;
}
export const foundDocumentChanges = { [foundDocumentKey]: "open" };
export const printAgainKey = "till-print-again";
export const printAgainSegment = "print-again";
export const printAgainChanges = { [printAgainKey]: "open" };
export const noPrintAgain = { [printAgainKey]: null };
export const noFoundDocument = { [foundDocumentKey]: null, [windowKey]: null, ...noPrintAgain };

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

export type PayChild =
  | "items"
  | "items-review"
  | "amount"
  | "amount-review"
  | "use-tip"
  | "guest-tip"
  | "guest-custom"
  | "cash"
  | "other-card"
  | "confirm"
  | "second-card"
  | "qr"
  | "paid"
  | "refund-acknowledgment";
export type PayChildStep = PayChild | "refund" | "refund-approval";
export type PayParent = [index: number, phase: PayPhase];
export type PayRoot = "pay" | "payments" | "refund" | "receipt";
export type PayPhase = PayRoot | "share" | PayChildStep | "split";

export function isRefundPhase(
  phase: string | null | undefined,
): phase is "refund" | "refund-approval" {
  return phase === "refund" || phase === "refund-approval";
}

export function isPayChild(phase: string | null | undefined): phase is PayChildStep {
  return (
    phase === "items" ||
    phase === "items-review" ||
    phase === "amount" ||
    phase === "amount-review" ||
    phase === "use-tip" ||
    phase === "guest-tip" ||
    phase === "guest-custom" ||
    phase === "cash" ||
    phase === "other-card" ||
    phase === "confirm" ||
    phase === "second-card" ||
    phase === "qr" ||
    phase === "paid" ||
    isRefundPhase(phase) ||
    phase === "refund-acknowledgment"
  );
}
/** Whether Pay opens this step over its first one: Split equally, a guest's share or a child. */
export function opensOverPay(
  phase: string | null | undefined,
): phase is "split" | "share" | PayChildStep {
  return phase === "split" || phase === "share" || isPayChild(phase);
}
/** The only steps each of these Pay children opens from. */
const PAY_CHILD_FROM: Partial<Record<PayChildStep, readonly PayPhase[]>> = {
  items: ["pay"],
  amount: ["pay"],
  "use-tip": ["pay"],
  "guest-tip": ["pay"],
  "guest-custom": ["guest-tip", "share", "items-review"],
  "items-review": ["items"],
  "amount-review": ["amount"],
};
/** Whether Pay opens `phase` from `from`; `refundFromOtherPhase` once refund's own checks passed
 * (`payChildAllowed` in `till-pay-history.ts` makes them and then asks this). */
export function payChildOpensFrom(
  phase: PayChildStep,
  from: PayPhase,
  refundFromOtherPhase: boolean,
): boolean {
  const only = PAY_CHILD_FROM[phase];
  if (only) return only.includes(from);
  if (phase === "confirm") return from === "cash" || from === "other-card";
  if (phase === "qr") return from === "confirm" || from === "pay" || from === "second-card";
  return (
    from === "pay" ||
    from === "share" ||
    from === "items-review" ||
    from === "amount-review" ||
    refundFromOtherPhase ||
    (phase === "second-card" && from === "other-card")
  );
}
export type PayStep = RoutePosition & {
  parent: number;
  phase: PayPhase;
  counterBill?: string;
};
export type Step = HistoryStep & { payment?: PayPhase };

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
    url.pathname = url.pathname.replace(
      /\/document\/[^/]+(\/print-again\/[^/]+)?(\/window\/\d+)?$/,
      "",
    );
    history.replaceState(history.state, "", url);
  }
}

export function clearDocumentParentAfterBack(
  activeTab: () => string | undefined,
  navigation: { writeUrl(changes: Record<string, string | null>, replace: boolean): void },
): void {
  // Locking is synchronous. When Back reaches the page underneath, replace it with the signed-out address.
  window.addEventListener(
    "popstate",
    () =>
      navigation.writeUrl(
        { "till-tab": activeTab() ?? null, "till-view": null, "till-zone": null, ...noTable },
        true,
      ),
    { once: true },
  );
}

/** `index`, or the index below the steps from there down that copy `step`: same history, route and
 * address. The address tells apart pages whose routes are the same: the floor, its rooms and the
 * Counter's zones. */
export function beforeDuplicateSteps(
  steps: ReadonlyMap<number, HistoryStep>,
  index: number,
  step: HistoryStep,
): number {
  let parent = steps.get(index);
  while (
    parent?.epoch === step.epoch &&
    parent.route === step.route &&
    parent.pathname === step.pathname
  ) {
    index = parent.retiredParent ?? parent.parent;
    parent = steps.get(index);
  }
  return index;
}

/** The history index Back reaches from `step`, or none. With `route`, none when that index is a
 * step this history recorded showing another route: an unrecorded one is a screen with no step of
 * its own. */
export function backTarget(
  steps: ReadonlyMap<number, HistoryStep>,
  step: HistoryStep | undefined,
  position: Position | undefined,
  toOpening: boolean,
  route?: string,
): number | undefined {
  if (!step || !position) return undefined;
  const parent = toOpening ? (step.opening ?? step.parent) : step.parent;
  const target = route === undefined ? undefined : steps.get(parent);
  return target?.epoch === position.epoch && target.route !== route ? undefined : parent;
}

/** Records the screen that replaced a bill's entry. */
export function replaceTableStep(
  steps: Map<number, HistoryStep>,
  bill: HistoryStep | undefined,
  position: Position | undefined,
  route: string,
): void {
  if (!bill || position?.epoch !== bill.epoch) return;
  const opening = bill.opening ?? bill.parent;
  steps.set(position.index, {
    epoch: bill.epoch,
    route,
    pathname: location.pathname,
    parent: opening,
    retiredParent: opening,
  });
}

/** Records the floor's or the Counter's entry at `position`, which the till writes without a step of
 * its own, so Back from a rewritten window step above it can skip its copy. */
export function pageStep(
  steps: Map<number, HistoryStep>,
  position: Position | undefined,
  route: string,
): HistoryStep | undefined {
  if (!position || position.index === 0) return undefined;
  const step = { ...position, route, pathname: location.pathname, parent: position.index - 1 };
  steps.set(position.index, step);
  return step;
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
