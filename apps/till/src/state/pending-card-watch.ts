import { compareDecimal, decimal } from "@waitron/shared";
import { payPortionGroups } from "./items-paid.js";
import type { BillPaying } from "./table-pay-quote.js";
import type { TillApi } from "../api/client.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "./draft-sync.js";
import type { ReactiveControllerHost } from "lit";
import type { BillBalance } from "../api/payments-api.js";
import type { TillLiveConnection } from "../api/live-connection.js";
import { liveGate, queuedLiveRefresh } from "./live-gate.js";

const PENDING_REREAD_MS = 5_000;

export function watchPendingCard(
  live: TillLiveConnection | undefined,
  options: { retry(): boolean; run(): Promise<void> },
): () => void {
  const refresh = queuedLiveRefresh(live, {
    types: ["bill_payments"],
    refreshOnEveryReady: true,
    run: options.run,
  });
  const timer = liveGate(undefined, {
    types: [],
    intervalMs: PENDING_REREAD_MS,
    quietWhileConnected: false,
    run: () => {
      if (!live?.up || options.retry()) refresh.requestIfIdle();
    },
  });
  return () => {
    timer.stop();
    refresh.stop();
  };
}

export function heldRemainder(balance: BillBalance | null | undefined) {
  return balance?.outstanding === "0.00"
    ? balance.payments.find(
        (p) =>
          (p.entry === "reader" || p.entry === "online") &&
          p.state === "pending" &&
          !p.canChoose &&
          !p.readerChoice,
      )
    : undefined;
}

// A reader deadline can pass without a payment event. Only the box decides when a choice is due.
export function watchReaderChoice(
  host: ReactiveControllerHost & { busy: boolean },
  shown: () => BillBalance | null | undefined,
  refresh: (id: string) => Promise<unknown> | undefined,
) {
  let timer: ReturnType<typeof liveGate> | undefined;
  let reading = false;
  function stop() {
    timer?.stop();
    timer = undefined;
  }
  host.addController({
    hostUpdated() {
      const balance = shown();
      if (!heldRemainder(balance)) return stop();
      timer ??= liveGate(undefined, {
        types: [],
        quietWhileConnected: false,
        intervalMs: 10_000,
        run: () => {
          const bill = shown();
          if (!bill || reading || host.busy || document.hidden) return;
          reading = true;
          void Promise.resolve(refresh(bill.workingOrderId))
            .catch(() => undefined)
            .finally(() => {
              reading = false;
            });
        },
      });
    },
    hostDisconnected: stop,
  });
}

export function refreshedBill(
  now: BillPaying,
  balance: BillBalance,
  taken: BillPaying["taken"],
): BillPaying {
  const onlineId = now.refusal?.onlineSubmissionId;
  const cleared =
    onlineId !== undefined &&
    !balance.payments.some(
      (p) =>
        p.submissionId === onlineId &&
        p.entry === "online" &&
        p.state === "pending" &&
        !p.stopRequested,
    );
  const showTip = now.offerTipOnOpen && balance.tipToUse && !now.asked && !now.busy;
  return {
    ...now,
    ...(showTip && { way: "whole" as const, counterPayPanel: true }),
    offerTipOnOpen: false,
    balance,
    taken,
    refusal: cleared ? null : now.refusal,
  };
}

/** A finished bill can owe again, so its status alone does not say that its money is in. */
export const moneyIn = ({ status, received, total }: BillBalance) =>
  status === "settled" && compareDecimal(decimal(received), decimal(total)) >= 0;

export function guestSettled(before: BillBalance | null | undefined, after: BillBalance) {
  return (
    after.status === "settled" &&
    before?.payments.some(
      (p) =>
        p.entry === "online" &&
        p.state === "pending" &&
        after.payments.some(
          (row) => row.submissionId === p.submissionId && row.state === "received",
        ),
    )
  );
}

export function pendingReplacements(balance: BillBalance) {
  return balance.payments.filter((p) => p.state === "pending" && p.readerChoice === "replace");
}

function waitingCards(source: EarlierCards) {
  return source.balance.payments.filter(
    (p) =>
      p.state === "pending" && (p.readerChoice === "replace" || p.readerChoice === "count-paid"),
  );
}

export interface EarlierCards {
  counted?: string;
  choices?: Map<string, "replace" | "count-paid">;
  onBalance?: (balance: BillBalance) => void;
  balance: BillBalance;
  api: TillApi;
  live: TillLiveConnection | undefined;
}

export function followEarlierCards(host: ReactiveControllerHost & { earlierCards?: EarlierCards }) {
  let active: EarlierCards | undefined;
  let stop: (() => void) | undefined;
  let generation = 0;
  const state = {
    checking: null as string | null,
    failed: null as string | null,
    check: (id: string) => read(id),
  };
  function close() {
    generation++;
    stop?.();
    stop = undefined;
    active = undefined;
    state.checking = null;
    state.failed = null;
  }
  async function read(id?: string) {
    const source = active;
    if (!source || state.checking) return;
    const bill = source.balance.workingOrderId;
    const pending = waitingCards(source);
    const current = ++generation;
    if (id) {
      state.checking = id;
      state.failed = null;
      host.requestUpdate();
    }
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const options = { signal: limit.signal };
      const next = id
        ? (await source.api.checkBillReaderPayment(bill, id, options))?.balance
        : await source.api.getBillBalance(bill, options);
      if (current !== generation || source !== host.earlierCards) return;
      if (
        next?.workingOrderId === bill &&
        pending.every((p) => next.payments.some((row) => row.submissionId === p.submissionId))
      ) {
        // The box sends the choice only while a card is pending.
        source.choices ??= new Map();
        for (const card of pending) source.choices.set(card.submissionId, card.readerChoice!);
        source.balance = next;
        const remaining = next.payments.find(
          (p) => p.state === "pending" && p.readerChoice === "count-paid",
        );
        if (
          remaining &&
          !next.payments.some((p) => p.submissionId === source.counted && p.state === "pending")
        )
          source.counted = remaining.submissionId;
        source.onBalance?.(next);
        if (state.failed && !waitingCards(source).some((p) => p.submissionId === state.failed))
          state.failed = null;
      } else if (id) state.failed = id;
    } catch {
      if (current === generation && id) state.failed = id;
    } finally {
      limit.done();
      if (current === generation) {
        state.checking = null;
        host.requestUpdate();
      }
    }
  }
  host.addController({
    hostUpdated() {
      const source = host.earlierCards;
      if (!source || !waitingCards(source).length) {
        if (active) close();
        return;
      }
      if (source === active) return;
      close();
      active = source;
      stop = watchPendingCard(source.live, { retry: () => true, run: () => read() });
    },
    hostDisconnected: close,
  });
  return state;
}

export function removedNotice(before: BillPaying["lines"], remaining: { id: string }[] = []) {
  const gone = before.filter((line) => !remaining.some((row) => row.id === line.lineId));
  const dishes = payPortionGroups(gone).map((group) => {
    const { name, quantity, unitName, hardwareUnit } = group[0]!;
    return {
      name,
      quantity: group.length > 1 ? group.length : Number(quantity),
      unitName,
      hardwareUnit,
    };
  });
  return dishes.length ? { kind: "unavailable" as const, dishes } : undefined;
}
