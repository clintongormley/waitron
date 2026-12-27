import type { CustomerBookingsView } from "@waitron/dashboard-kit";
import { waitingForDrawer } from "@waitron/ui/src/booking-payment-line.js";
import type { ReactiveController, ReactiveControllerHost } from "lit";
import type { DashboardApi } from "../api/client.js";
import type { FoundVisitDto } from "../api/orders-api.js";

const typingPauseMs = 200;
const preparingPauseMs = 1_000;

/** The box's answers to what is typed for a customer, a page more at a time. The text stays in this
 * object: the page writes it in no address. */
export class CustomerSearch implements ReactiveController {
  /** Undefined until the first answer. They stay while a changed text is asked for. */
  rows?: FoundVisitDto[];
  timeZone?: string;
  hasMore = false;
  loadingMore = false;
  /** `more` when only Show more failed, and the rows stand. */
  failure?: { error: unknown; more: boolean };
  #text = "";
  #answeredText = "";
  #pages = 0;
  /** What Try again repeats. */
  #asked = 1;
  /** Raised by every change of question, so that a late answer is dropped. */
  #run = 0;
  #timer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly host: ReactiveControllerHost,
    private readonly api: () => Pick<DashboardApi, "findCustomers">,
    private readonly bookings: () => CustomerBookingsView | undefined,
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
    if (this.asks) this.#timer = setTimeout(() => void this.#read(1), typingPauseMs);
    else this.rows = undefined;
    this.host.requestUpdate();
  }

  readonly retry = (): Promise<void> => this.#read(this.#asked);

  /** Reads again every page shown. */
  async reread(): Promise<void> {
    if (this.asks) await this.#read(this.#text === this.#answeredText ? this.#pages : 1);
  }

  async showMore(): Promise<void> {
    if (this.loadingMore || this.#text !== this.#answeredText) return;
    this.loadingMore = true;
    this.host.requestUpdate();
    await this.#read(this.#pages + 1);
  }

  #stop(): void {
    this.#run += 1;
    this.loadingMore = false;
    clearTimeout(this.#timer);
  }

  #watchDrawers(run: number) {
    const view = this.bookings();
    const waiting = this.rows?.filter(({ booking }) => booking?.payments.some(waitingForDrawer));
    if (!view || !waiting?.length) return;
    this.#timer = setTimeout(async () => {
      for (const row of waiting) {
        const updated = await view.refreshBooking(row.booking!.id).catch(() => undefined);
        if (run !== this.#run) return;
        if (updated) row.booking = updated;
      }
      this.host.requestUpdate();
      this.#watchDrawers(run);
    }, 5_000);
  }

  async #read(pages: number): Promise<void> {
    clearTimeout(this.#timer);
    const run = ++this.#run;
    const text = this.#text;
    this.#asked = pages;
    try {
      let answer = await this.api().findCustomers(text, pages);
      while (run === this.#run && answer.state === "preparing") {
        await new Promise((resolve) => setTimeout(resolve, preparingPauseMs));
        if (run === this.#run) answer = await this.api().findCustomers(text, pages);
      }
      if (run !== this.#run) return;
      if (answer.state !== "ready") throw new Error("The box could not build its search list.");
      this.rows = answer.rows;
      this.#watchDrawers(run);
      this.timeZone = answer.timeZone;
      this.hasMore = answer.more;
      this.#pages = pages;
      this.#answeredText = text;
      this.failure = undefined;
    } catch (error) {
      if (run !== this.#run) return;
      this.failure = { error, more: text === this.#answeredText && pages > this.#pages };
      if (text !== this.#answeredText) this.rows = undefined;
    }
    this.loadingMore = false;
    this.host.requestUpdate();
  }
}
