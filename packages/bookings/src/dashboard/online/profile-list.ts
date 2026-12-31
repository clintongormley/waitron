import { css, html, nothing } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { isCalendarColour } from "@waitron/shared";
import { CALENDAR_COLOUR_TOKENS } from "@waitron/ui";
import type { BookingProfile } from "../../online/profile.js";
import { t, tf } from "../strings.js";

export function profileList(
  profiles: readonly Pick<BookingProfile, "id" | "name" | "colour" | "arrivals">[],
  painted: boolean,
) {
  return html`<section class="profiles">
    <h3>${t("booking.profiles")}</h3>
    <ul>
      ${profiles.map(({ name, colour, arrivals }) => {
        const background = CALENDAR_COLOUR_TOKENS[isCalendarColour(colour) ? colour : "grey"].fill;
        return html`<li>
          <div>
            <strong><span style=${styleMap({ background })}></span>${name}</strong>
            ${arrivals.kind === "sittings" ? t("booking.sittings") : tf("booking.every", { n: String(arrivals.everyMinutes) })}
          </div>
        </li>`;
      })}
    </ul>
    ${painted ? nothing : t("booking.no_hours")}
  </section>`;
}

export const profileListStyles = css`
  .profiles {
    display: grid;
    gap: var(--wt-space-3);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .profiles h3 {
    margin: 0;
    font-size: inherit;
    text-transform: uppercase;
  }
  .profiles ul {
    list-style: none;
    padding: 0;
    margin: 0;
    background: var(--wt-color-surface);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
  }
  .profiles li {
    display: flex;
    align-items: center;
  }
  .profiles li + li {
    border-top: 1px solid var(--wt-color-border);
  }
  .profiles li > div {
    flex: 1;
    padding: var(--wt-space-3) var(--wt-space-4);
    overflow-wrap: anywhere;
    color: inherit;
  }
  .profiles strong {
    display: block;
    color: var(--wt-color-text);
    font-size: var(--wt-font-size-md);
  }
  .profiles strong span {
    display: inline-block;
    width: var(--wt-font-size-md);
    height: var(--wt-font-size-md);
    vertical-align: middle;
    margin-inline-end: var(--wt-space-2);
    border-radius: var(--wt-radius-sm);
  }
`;
