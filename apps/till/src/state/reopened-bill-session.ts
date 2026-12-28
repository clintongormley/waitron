import type { TillApi } from "../api/client.js";
import type { TabLines } from "../api/kitchen-api.js";
import { TILL_LIVE_TYPES, type TillLiveConnection } from "../api/live-connection.js";
import type { BillReopening } from "../api/orders-api.js";
import type { BillBalance } from "../api/payments-api.js";
import { READ_LIMIT_MS } from "../api/till-request.js";
import { failedTillRead, watchFirstRead, type FirstReadView } from "./first-read.js";
import { liveGate } from "./live-gate.js";
import { withinLimit } from "./write-answer.js";

type Reopened = Extract<BillReopening, { reopened: true }>;

/** A reopened bill of a finished table, as last read. */
export interface OwnScreenBill extends Omit<Reopened, "reopened"> {
  tab: TabLines;
  balance: BillBalance;
}

/** Reads one reopened bill of a finished table while its own screen is open. */
export class ReopenedBillSession {
  bill?: OwnScreenBill;
  /** The first read's stage, until it has answered. */
  stage: FirstReadView = "quiet";
  /** The venue's, or this device's until the box has said. */
  timeZone?: string;
  readonly #stop = new AbortController();
  #reading?: Promise<void> | undefined;
  #again = false;

  constructor(
    readonly billId: string,
    readonly api: TillApi,
    live: TillLiveConnection | undefined,
    private readonly host: {
      changed(): void;
      /** The bill is closed, or is at a table: its own screen has nothing left to show. */
      left(at: { partyId: string } | "closed"): void;
    },
  ) {
    const stages = watchFirstRead((stage) => {
      if (this.bill) return;
      this.stage = stage;
      host.changed();
    });
    const gate = liveGate(live, {
      types: TILL_LIVE_TYPES.tableOrder!,
      intervalMs: 5000,
      quietWhileConnected: true,
      run: () => void this.read(),
    });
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

  stop(): void {
    this.#stop.abort();
  }

  /** Reads the bill again; resolves after a read that started after this call. */
  read(): Promise<void> {
    this.#again = true;
    return (this.#reading ??= this.#run());
  }

  async #run(): Promise<void> {
    while (this.#again && !this.ended) {
      this.#again = false;
      await this.#once();
    }
    this.#reading = undefined;
  }

  async #once(): Promise<void> {
    const { api, billId } = this;
    try {
      const read = await withinLimit(
        async (signal) => {
          const money = Promise.all([
            api.getTabLines(billId, { signal }),
            api.getBillBalance(billId, { signal }),
          ]);
          money.catch(() => undefined);
          const { reopened, ...found } = await api.getBillReopening(billId, { signal });
          if (!reopened || found.atTable) return reopened ? (found as Reopened) : null;
          const [tab, balance] = await money;
          return { ...(found as Reopened), tab, balance };
        },
        READ_LIMIT_MS,
        this.#stop.signal,
      );
      if (this.ended) return;
      if (read === undefined) throw new TypeError("no answer");
      if (read === null) return this.host.left("closed");
      if (!("tab" in read)) return this.host.left({ partyId: read.bill.partyId });
      this.bill = read;
    } catch (error) {
      if (this.ended) return;
      if (!this.bill) this.stage = failedTillRead(error, "held.open_failed");
    }
    this.host.changed();
  }
}
