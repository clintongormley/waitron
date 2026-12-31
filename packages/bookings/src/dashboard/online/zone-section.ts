import { html, nothing } from "lit";
import type { BookingProfile } from "../../online/profile.js";
import { resizeLimits } from "../../online/size-rows.js";
import { t } from "../strings.js";
import { limitField } from "./accept-section.js";
import "./size-limits-table.js";

type Limits = Pick<BookingProfile, "zones" | "largestParty">;
type Columns = NonNullable<Limits["zones"]>;
export type ProfileZone = { id: string; name: string };

export function zoneSection(
  { zones, largestParty }: Limits,
  available: readonly ProfileZone[],
  capacity: number | null,
  disabled: boolean,
  set: (next: Limits) => void,
  error = "",
) {
  const names = new Map(available.map((z) => [z.id, z.name]));
  const selected =
    zones === null ? [...names.keys()] : zones.map((z) => z.zoneId).filter((id) => names.has(id));
  const columns = (ids: string[], largest: number | null) => {
    const count = largest ?? capacity ?? Math.max(0, ...(zones ?? []).map((z) => z.sizes.length));
    return ids.map((zoneId) => {
      const saved = zones?.find((z) => z.zoneId === zoneId);
      return {
        zoneId,
        sizes: resizeLimits(saved?.sizes ?? [], count),
        walkInTables: saved?.walkInTables ?? 0,
      };
    });
  };
  return html`<h3>${t("booking.sizes")}</h3>
    <div class="pair">
      ${
        available.length > 1 || (available.length === 1 && !selected.length)
          ? html`<wt-combobox
              required
              multiple
              .error=${error}
              .label=${t("booking.bookable")}
              .values=${selected}
              .options=${available.map(({ id, name }) => ({ value: id, label: name }))}
              ?disabled=${disabled}
              @wt-change=${(e: CustomEvent<{ values: string[] }>) => set({ largestParty, zones: columns(e.detail.values, largestParty) })}
            ></wt-combobox>`
          : nothing
      }
      ${limitField(t("booking.largest"), largestParty, 20, String(capacity ?? ""), disabled, (next) => set({ largestParty: next, zones: zones === null ? null : columns(selected, next) }))}
    </div>
    ${
      selected.length
        ? html`<booking-size-limits
            .names=${names}
            .zones=${columns(selected, largestParty)}
            ?disabled=${disabled}
            @limits-change=${(e: CustomEvent<Columns>) => set({ largestParty, zones: e.detail })}
          ></booking-size-limits>`
        : html`<small>${t("booking.no_zones")}</small>`
    }`;
}
