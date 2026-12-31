import { html } from "lit";
import { formatDayLength } from "@waitron/shared";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-icon.js";
import type { BookingProfile } from "../../online/profile.js";
import { t } from "../strings.js";
import { limitField, type Editable, type Feedback, type Change } from "./accept-section.js";

type Arrival = Editable<BookingProfile["arrivals"]>;
export const anyTime = {
  kind: "any",
  everyMinutes: 30,
  keptMinutes: 120,
  guestsPerTime: null,
} as const;
const stays = Array.from({ length: 9 }, (_, i) => 60 + i * 15).map((m) => ({
  value: String(m),
  label: formatDayLength(m),
}));

export function arrivalTimesSection(
  a: Arrival,
  disabled: boolean,
  set: (answer: Arrival) => void,
  feedback?: Feedback,
) {
  function sittings(e: Event, times: string[], index: number) {
    const root = (e.currentTarget as HTMLElement).getRootNode() as ShadowRoot;
    set({ kind: "sittings", times });
    requestAnimationFrame(() =>
      root
        .querySelectorAll(".sitting wt-input")
        [Math.min(index, times.length - 1)]?.shadowRoot?.querySelector("input")
        ?.focus(),
    );
  }
  return html`<h3>${t("booking.arrivals")}</h3>
    <wt-segmented-control
      hide-label
      .label=${t("booking.arrivals")}
      ?disabled=${disabled}
      .options=${[
        { value: "any", label: t("booking.any") },
        { value: "sittings", label: t("booking.sittings") },
      ]}
      .value=${a.kind}
      @wt-change=${(e: Change) => set(e.detail.value === "any" ? anyTime : { kind: "sittings", times: [""] })}
    ></wt-segmented-control>
    ${
      a.kind === "any"
        ? html`<wt-segmented-control
              .label=${t("booking.times_every")}
              ?disabled=${disabled}
              .options=${[15, 30, 60].map((m) => ({ value: String(m), label: m + " min" }))}
              .value=${String(a.everyMinutes)}
              @wt-change=${(e: Change) => set({ ...a, everyMinutes: Number(e.detail.value) as 15 | 30 | 60 })}
            ></wt-segmented-control>
            <div class="pair">
              <wt-combobox
                required
                .label=${t("booking.kept")}
                ?disabled=${disabled}
                .options=${stays}
                .value=${String(a.keptMinutes)}
                @wt-change=${(e: Change) => set({ ...a, keptMinutes: Number(e.detail.value) })}
              ></wt-combobox>
              ${limitField(t("booking.most"), a.guestsPerTime, 999, t("booking.unlimited"), disabled, (guestsPerTime) => set({ ...a, guestsPerTime }), "most", feedback)}
            </div>`
        : html`<div class="pair sittings">
              ${a.times.map(
                (time, i) =>
                  html`<div class="sitting">
                    <wt-input
                      required
                      type="time"
                      .badInputMessage=${t("booking.time_required")}
                      step="900"
                      .error=${feedback?.errors[i] ?? ""}
                      .label=${t("booking.arrive")}
                      .value=${time}
                      ?disabled=${disabled}
                      @wt-change=${(e: Change) => set({ ...a, times: a.times.map((v, j) => (j === i ? e.detail.value : v)) })}
                    ></wt-input>
                    <wt-button
                      data-remove
                      variant="ghost"
                      aria-label=${t("booking.remove_sitting") + " " + time}
                      ?disabled=${disabled || a.times.length === 1}
                      @click=${(e: Event) =>
                        sittings(
                          e,
                          a.times.filter((_, j) => j !== i),
                          i,
                        )}
                      ><wt-icon name="menu-delete"></wt-icon
                    ></wt-button>
                  </div>`,
              )}
            </div>
            <wt-button
              data-add
              ?disabled=${disabled}
              @click=${(e: Event) => sittings(e, [...a.times, ""], a.times.length)}
              ><wt-icon name="plus"></wt-icon>${t("booking.add_sitting")}</wt-button
            >
            <small>${t("booking.until_sitting")}</small>`
    }`;
}
