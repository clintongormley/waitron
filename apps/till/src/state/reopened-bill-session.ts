import type { TillApi } from "../api/client.js";
import type { TabLines } from "../api/kitchen-api.js";
import { TILL_LIVE_TYPES, type TillLiveConnection } from "../api/live-connection.js";
import type { BillReopening, NewestReceipt } from "../api/orders-api.js";
import type { BillBalance } from "../api/payments-api.js";
import { READ_LIMIT_MS } from "../api/till-request.js";
import type { DiscountRemoval } from "./bill-discounts-controller.js";
import { expectedEditOf } from "./bill-edit.js";
import { failedTillRead, watchFirstRead, type FirstReadView } from "./first-read.js";
import { liveGate } from "./live-gate.js";
import { withinLimit } from "./write-answer.js";

export type OwnScreenBill = Extract<BillReopening, { reopened: true }> & {
  tab: TabLines;
  balance: BillBalance;
};

export class ReopenedBillSession {
  bill?: OwnScreenBill;
  changedElsewhere = false;
  /** The first read's stage, until it has answered. */
  stage: FirstReadView = "quiet";
  /** The venue's, or this device's until the box has said. */
  timeZone?: string;
  readonly #stop = new AbortController();
  #reading?: Promise<void> | undefined;
  #again = false;
  /** Quiet while the box's news is connected, except from a failed read to the next that succeeds. */
  readonly #polling = {
    types: TILL_LIVE_TYPES.tableOrder!,
    intervalMs: 5000,
    quietWhileConnected: true,
    run: () => void this.read(true),
  };

  constructor(
    readonly billId: string,
    readonly api: TillApi,
    live: TillLiveConnection | undefined,
    private readonly host: {
      changed(): void;
      editing?(): boolean;
      /** The bill is closed, or is at a table: its own screen has nothing left to show. */
      left(
        at:
          | { partyId: string }
          | { receipt: NewestReceipt | undefined; closedAt: string | undefined },
      ): void;
    },
  ) {
    const stages = watchFirstRead((stage) => {
      if (this.bill) return;
      this.stage = stage;
      host.changed();
    });
    const gate = liveGate(live, this.#polling);
    this.#stop.signal.addEventListener("abort", () => {
      stages();
      gate.stop();
    });
    void withinLimit((signal) => api.findBillOptions({ signal }), READ_LIMIT_MS, this.#stop.signal)
      .then((options) => {
        this.timeZone = options?.timeZone;
        host.changed();
      })
      .catch(() => undefined);
    void this.read();
  }

  get ended(): boolean {
    return this.#stop.signal.aborted;
  }

  get change(): DiscountRemoval | undefined {
    const { api, billId: orderId, bill } = this;
    if (!bill) return undefined;
    const { revision } = bill.bill;
    const [current, reread] = [() => !this.ended, () => this.read()];
    return { api, orderId, revision, expectedEdit: expectedEditOf(bill.edit), current, reread };
  }

  stop(): void {
    this.#stop.abort();
  }

  /** Reads the bill again; resolves after a read that started after this call. */
  read(passive = false): Promise<void> {
    this.#passive = passive && !this.host.editing?.();
    if (!passive) this.changedElsewhere = false;
    this.#again = true;
    return (this.#reading ??= this.#run());
  }

  #passive = false;

  async #run(): Promise<void> {
    while (this.#again && !this.ended) {
      this.#again = false;
      await this.#once(this.#passive);
    }
    this.#reading = undefined;
  }

  async #once(passive: boolean): Promise<void> {
    const { api, billId } = this;
    try {
      const read = await withinLimit(
        async (signal) => {
          const money = Promise.all([
            api.getTabLines(billId, { signal }),
            api.getBillBalance(billId, { signal }),
          ]);
          money.catch(() => undefined);
          const found = await api.getBillReopening(billId, { signal });
          if (!found.reopened) return { receipt: found.receipt, closedAt: found.closedAt };
          if (found.atTable && found.bill.partyId !== null) return { partyId: found.bill.partyId };
          const [tab, balance] = await money;
          return { ...found, tab, balance };
        },
        READ_LIMIT_MS,
        this.#stop.signal,
      );
      if (this.ended) return;
      if (read === undefined) throw new TypeError("no answer");
      this.#polling.quietWhileConnected = true;
      if (!("tab" in read)) return this.host.left(read);
      if (this.bill && this.bill.bill.revision !== read.bill.revision)
        this.changedElsewhere = passive && this.#passive && !this.host.editing?.();
      this.bill = read;
    } catch (error) {
      if (this.ended) return;
      this.#polling.quietWhileConnected = false;
      if (!this.bill) this.stage = failedTillRead(error, "held.open_failed");
    }
    this.host.changed();
  }
}
