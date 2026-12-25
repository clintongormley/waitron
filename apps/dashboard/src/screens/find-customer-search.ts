import type { ReactiveController, ReactiveControllerHost } from "lit";
import type { DashboardApi } from "../api/client.js";
import type { FoundVisitDto } from "../api/orders-api.js";

const typingPauseMs = 200;
const preparingPauseMs = 1_000;

/** The box's answers to what is typed for a customer, page after page. The text stays in this
 * object: the page writes it in no address. */
export class CustomerSearch implements ReactiveController {
  /** Undefined until the first answer. They stay while a changed text is asked for. */
  rows?: FoundVisitDto[];
  timeZone?: string;
  hasMore = false;
  loadingMore = false;
  failure?: { error: unknown };
  #text = "";
  #answeredText = "";
  #pages = 0;
  /** What Try again repeats. */
  #asked = { from: 0, to: 1 };
  /** Raised by every change of question, so that a late answer is dropped. */
  #run = 0;
  #timer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly host: ReactiveControllerHost,
    private readonly api: () => Pick<DashboardApi, "findCustomers">,
  ) {
    host.addController(this);
  }

  /** One letter alone asks nothing. */
  get asks(): boolean {
    return this.#text.length > 1;
  }

  hostDisconnected(): void {
    this.#stop();
  }

  type(value: string): void {
    const text = value.trim();
    if (text === this.#text) return;
    this.#text = text;
    this.#stop();
    this.failure = undefined;
    if (this.asks) this.#timer = setTimeout(() => void this.#read(0, 1), typingPauseMs);
    else this.rows = undefined;
    this.host.requestUpdate();
  }

  readonly retry = (): Promise<void> => this.#read(this.#asked.from, this.#asked.to);

  /** Reads again every page shown. */
  async reread(): Promise<void> {
    if (this.asks) await this.#read(0, this.#text === this.#answeredText ? this.#pages : 1);
  }

  async showMore(): Promise<void> {
    if (this.loadingMore || this.#text !== this.#answeredText) return;
    this.loadingMore = true;
    this.host.requestUpdate();
    await this.#read(this.#pages, this.#pages + 1);
  }

  #stop(): void {
    this.#run += 1;
    this.loadingMore = false;
    clearTimeout(this.#timer);
  }

  async #read(from: number, to: number): Promise<void> {
    clearTimeout(this.#timer);
    const run = ++this.#run;
    const text = this.#text;
    this.#asked = { from, to };
    const rows = new Map((from === 0 ? [] : this.rows!).map((row) => [row.id, row]));
    try {
      for (let page = from; page < to; page += 1) {
        const answer = await this.api().findCustomers(text, page);
        if (run !== this.#run) return;
        if (answer.state !== "ready") {
          if (answer.state === "failed")
            throw new Error("The box could not build its search list.");
          await new Promise((resolve) => setTimeout(resolve, preparingPauseMs));
          if (run !== this.#run) return;
          page -= 1;
          continue;
        }
        for (const row of answer.rows) rows.set(row.id, row);
        this.timeZone = answer.timeZone;
        this.hasMore = (page + 1) * answer.pageSize < answer.total;
      }
      this.rows = [...rows.values()];
      this.#pages = to;
      this.#answeredText = text;
      this.failure = undefined;
    } catch (error) {
      if (run !== this.#run) return;
      this.failure = { error };
      if (text !== this.#answeredText) this.rows = undefined;
    }
    this.loadingMore = false;
    this.host.requestUpdate();
  }
}
