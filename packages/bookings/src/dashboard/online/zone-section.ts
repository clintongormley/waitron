import { html, nothing } from "lit";
import type { BookingProfile } from "../../online/profile.js";
import { resizeLimits } from "../../online/size-rows.js";
import { t, guestsText } from "../strings.js";
import { limitField, type Editable, type Feedback } from "./accept-section.js";
import "./size-limits-table.js";

type Limits = Editable<Pick<BookingProfile, "zones" | "largestParty">>;
type Columns = NonNullable<Limits["zones"]>;
export type ProfileZone = { id: string; name: string };

export function zoneSection(
  { zones, largestParty }: Limits,
  available: readonly ProfileZone[],
  capacity: number | null,
  disabled: boolean,
  set: (next: Limits) => void,
  feedback?: Feedback,
  remembered = new Map<string, Columns[number]>(),
) {
  // Keep the last table edits separate from the preview while a maximum is being typed.
  if (zones === null) remembered.clear();
  for (const zone of zones ?? [])
    if (!remembered.has(zone.zoneId)) remembered.set(zone.zoneId, zone);
  function withHiddenSizes(zone: Columns[number]) {
    const tail = remembered.get(zone.zoneId)?.sizes.slice(zone.sizes.length) ?? [];
    return { ...zone, sizes: [...zone.sizes, ...tail] };
  }
  function changeTable(visible: Columns) {
    const edited = largestParty === null ? visible.map(withHiddenSizes) : visible;
    for (const zone of edited) remembered.set(zone.zoneId, zone);
    set({ largestParty, zones: edited });
  }
  const names = new Map(available.map((z) => [z.id, z.name]));
  const selected =
    zones === null ? [...names.keys()] : zones.map((z) => z.zoneId).filter((id) => names.has(id));
  const columns = (ids: string[], largest: Limits["largestParty"]) => {
    const count = Math.min(
      20,
      typeof largest === "number"
        ? largest
        : (capacity ?? Math.max(0, ...(zones ?? []).map((z) => z.sizes.length))),
    );
    return ids.map((zoneId) => {
      const saved = remembered.get(zoneId);
      return {
        zoneId,
        sizes: resizeLimits(saved?.sizes ?? [], count),
        walkInTables: saved?.walkInTables ?? 0,
      };
    });
  };
  function select(ids: string[], largest: Limits["largestParty"]) {
    const rows = columns(ids, largest);
    return largest === null ? rows.map(withHiddenSizes) : rows;
  }
  return html`<h3>${t("booking.sizes")}</h3>
    <div class="pair">
      ${
        available.length > 1 || (available.length === 1 && !selected.length)
          ? html`<div>
              <wt-combobox
                required
                multiple
                .error=${feedback?.errors.zones ?? ""}
                .label=${t("booking.bookable")}
                .values=${selected}
                .options=${available.map(({ id, name }) => ({ value: id, label: name }))}
                ?disabled=${disabled}
                @wt-change=${(e: CustomEvent<{ values: string[] }>) => set({ largestParty, zones: select(e.detail.values, largestParty) })}
              ></wt-combobox
              >${!selected.length ? html`<small>${t("booking.no_zones")}</small>` : nothing}
            </div>`
          : nothing
      }
      ${limitField(t("booking.largest"), largestParty, 20, capacity ? guestsText({ partySize: Math.min(20, capacity) }) : "", disabled, (next) => set({ largestParty: next, zones: zones === null ? null : select(selected, next) }), "largest", feedback)}
    </div>
    ${
      selected.length
        ? html`<booking-size-limits
            .names=${names}
            .feedback=${feedback}
            .zones=${columns(selected, largestParty)}
            ?disabled=${disabled}
            @limits-change=${(e: CustomEvent<Columns>) => changeTable(e.detail)}
          ></booking-size-limits>`
        : available.length
          ? nothing
          : html`<small>${t("booking.no_zones")}</small>`
    }`;
}
