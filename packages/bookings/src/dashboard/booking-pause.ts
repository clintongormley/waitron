import { QueryController, codeMessage, codeOf } from "@waitron/dashboard-kit";
import "@waitron/ui/src/components/wt-banner.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-spinner.js";
import { html, nothing, type LitElement, type ReactiveController } from "lit";
import { repeat } from "lit/directives/repeat.js";
import type { BookingApi, OnlineBookingPause } from "./client.js";
import { QUERY_DEPENDENCIES } from "./live-queries.js";
import { t } from "./strings.js";

/** Pausing today's online bookings, whatever date the page shows: the ⋮ after its title, and a
 * strip for each department paused. */
export class BookingPause implements ReactiveController {
  #departments: OnlineBookingPause[] = [];
  #refused: string | null = null;
  /** The press the box has not answered yet. */
  #sending: { departmentId: string; from: "menu" | "strip" } | null = null;
  #held = false;
  readonly #queries: QueryController;

  constructor(
    private readonly host: LitElement,
    private readonly page: {
      api: () => BookingApi;
      /** A press is about to be sent: the page takes away its other refusals. */
      starting: () => void;
      /** The control that held the keyboard has gone. */
      focusLost: () => void;
    },
  ) {
    this.#queries = new QueryController(
      host,
      () => page.api().liveData,
      () => undefined,
    );
    host.addController(this);
  }

  hostConnected(): void {
    void this.load();
  }

  hostUpdate(): void {
    this.#held = this.#focused();
  }

  hostUpdated(): void {
    if (this.#held && !this.host.shadowRoot!.activeElement) this.page.focusLost();
  }

  #focused(): boolean {
    return !!this.host.shadowRoot?.activeElement?.closest("[data-online-pause]");
  }

  get failure(): { error: unknown } | undefined {
    return this.#queries.failure("pauses");
  }

  get refusal(): string | null {
    return this.#refused && codeMessage(this.#refused);
  }

  clearRefusal(): void {
    if (this.#refused === null) return;
    this.#refused = null;
    this.host.requestUpdate();
  }

  load(): Promise<void> {
    let initial = true;
    return this.#queries
      .watch(
        "pauses",
        {
          key: "bookings:pauses",
          dependencies: QUERY_DEPENDENCIES.pauses.map((type) => ({ type })),
          // The end of the business day ends a pause without anything being written.
          refreshMs: 60_000,
          read: () => {
            const api = this.page.api();
            const reader = initial ? api : (api.background ?? api);
            initial = false;
            return reader.listPauses();
          },
        },
        (departments) => this.#show(departments),
      )
      .catch(() => undefined);
  }

  #show(departments: OnlineBookingPause[]): void {
    this.#departments = departments;
    this.host.requestUpdate();
  }

  async #set({ departmentId, paused }: OnlineBookingPause, from: "menu" | "strip"): Promise<void> {
    if (this.#sending) return;
    this.#sending = { departmentId, from };
    const shown = this.#departments;
    this.host.requestUpdate();
    this.clearRefusal();
    this.page.starting();
    try {
      const answer = await this.page.api().setPause(departmentId, !paused);
      // A read since the press may already show a later change.
      if (this.#departments === shown)
        this.#show(
          shown.flatMap((d) =>
            d.departmentId !== departmentId
              ? [d]
              : answer.enabled
                ? [{ ...d, paused: answer.paused }]
                : [],
          ),
        );
    } catch (error) {
      this.#refused = codeOf(error);
    } finally {
      this.#sending = null;
      this.host.requestUpdate();
      // A new observation, so a read sent before this change cannot bring the old answer back. After
      // a failure the box may still have made the change.
      if (this.host.isConnected) void this.load();
    }
  }

  #isSending(from: "menu" | "strip", { departmentId }: OnlineBookingPause): boolean {
    return this.#sending?.from === from && this.#sending.departmentId === departmentId;
  }

  #named(department: OnlineBookingPause, words: string): string {
    return this.#departments.length > 1 ? `${department.department} · ${words}` : words;
  }

  menu() {
    if (this.#departments.length === 0) return nothing;
    return html`<wt-row-actions
      data-online-pause
      align="start"
      label=${t("booking.online_bookings")}
    >
      ${
        this.#sending?.from === "menu"
          ? html`<wt-spinner slot="trigger" size="lg" decorative></wt-spinner>`
          : nothing
      }
      ${repeat(
        this.#departments,
        (d) => d.departmentId,
        (d) =>
          html`<wt-button
            .loading=${this.#isSending("menu", d)}
            @click=${() => void this.#set(d, "menu")}
            >${this.#named(d, t(d.paused ? "booking.resume" : "booking.pause"))}</wt-button
          >`,
      )}
    </wt-row-actions>`;
  }

  strips() {
    return repeat(
      this.#departments.filter((d) => d.paused),
      (d) => d.departmentId,
      (d) =>
        html`<wt-banner
          class="paused"
          data-online-pause
          tone="warning"
          action-variant="secondary"
          action-label=${t("booking.resume")}
          .actionLoading=${this.#isSending("strip", d)}
          @wt-banner-action=${() => void this.#set(d, "strip")}
          ><span slot="message">${this.#named(d, t("booking.paused"))}</span></wt-banner
        >`,
    );
  }
}
