import { LitElement } from "lit";
import { customElement, property } from "lit/decorators.js";
import { TickingClock } from "@waitron/ui";
import { elapsedAgo, fill, t } from "../i18n/t.js";

export function orderAge(at: string, now: number): string {
  const since = Date.parse(at);
  return now - since < 60_000 ? t("station.just_now") : elapsedAgo(since, now);
}

@customElement("till-fired-ago")
export class TillFiredAgo extends LitElement {
  @property() firedAt = "";
  @property({ type: Boolean }) sent = false;
  /** Injectable clock; unset reads the ticking clock. */
  @property({ attribute: false }) now?: number;

  readonly #clock = new TickingClock(this);

  /** Light DOM: the text is part of the row it sits in. */
  protected override createRenderRoot(): HTMLElement {
    return this;
  }

  protected override render(): string {
    const now = this.now ?? this.#clock.now;
    const ago = orderAge(this.firedAt, now).replaceAll(" ", "\u00a0");
    return fill(t(this.sent ? "counter.round_sent_ago" : "table.group_fired_ago"), { ago });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-fired-ago": TillFiredAgo;
  }
}
