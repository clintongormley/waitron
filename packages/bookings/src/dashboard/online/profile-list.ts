import { css, html, nothing } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { isCalendarColour } from "@waitron/shared";
import { CALENDAR_COLOUR_TOKENS } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import type { BookingProfile } from "../../online/profile.js";
import { t, tf } from "../strings.js";
import { bookingProfilePath } from "./booking-profile-path.js";

export function profileList(
  departmentId: string,
  profiles: readonly Pick<BookingProfile, "id" | "name" | "colour" | "arrivals">[],
  readOnly: boolean,
  paintPath: string,
  painted: boolean,
) {
  return html`<section class="profiles">
    <h3>${t("booking.profiles")}</h3>
    <ul>
      ${profiles.map(({ id, name, colour, arrivals }) => {
        const href = bookingProfilePath(departmentId, id);
        const background = CALENDAR_COLOUR_TOKENS[isCalendarColour(colour) ? colour : "grey"].fill;
        return html`<li>
          <a href=${href}
            ><strong><span style=${styleMap({ background })}></span>${name}</strong>
            ${arrivals.kind === "sittings" ? t("booking.sittings") : tf("booking.every", { n: String(arrivals.everyMinutes) })}</a
          >
          ${
            readOnly
              ? nothing
              : html`<wt-row-actions label=${t("action.edit") + ": " + name}>
                  <a href=${href}><wt-icon name="menu-edit"></wt-icon>${t("action.edit")}</a>
                </wt-row-actions>`
          }
        </li>`;
      })}
    </ul>
    ${
      readOnly
        ? nothing
        : html`<div>
            <wt-button variant="secondary" icon="menu-add" href=${bookingProfilePath(departmentId)}
              >${t("booking.add_profile")}</wt-button
            >
            <wt-button variant="secondary" icon="calendar" href=${paintPath}
              >${t("booking.paint_hours")}</wt-button
            >
          </div>`
    }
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
  .profiles li > a {
    flex: 1;
    padding: var(--wt-space-3) var(--wt-space-4);
    overflow-wrap: anywhere;
    color: inherit;
    text-decoration: none;
  }
  .profiles strong {
    display: block;
    color: var(--wt-color-text);
    font-size: var(--wt-font-size-md);
  }
  .profiles strong span {
    display: inline-block;
    width: 1em;
    height: 1em;
    vertical-align: middle;
    margin-inline-end: var(--wt-space-2);
    border-radius: var(--wt-radius-sm);
  }
  .profiles div {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-3);
  }
`;
