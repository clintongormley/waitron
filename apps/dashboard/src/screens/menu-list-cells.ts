import { css, html, nothing, type TemplateResult } from "lit";
import type { MenuPeriodUsage } from "@waitron/dashboard-kit";
import {
  phoneRowJoined,
  phoneRowLabelled,
  type TablePhoneRow,
} from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import type { MenuStatus } from "../api/client.js";
import type { MenuSummary } from "../api/menu-api.js";
import { fill, t } from "../i18n/t.js";
import { menuClashesAddress } from "../navigation.js";
import { customerMenuLink } from "../widgets/customer-menu-link.js";
import { statusWords } from "../widgets/menu-preview.js";
import "../widgets/status-dot.js";

/** A menu on the list with its publication state, or where that state's read stands. */
export interface MenuRow extends MenuSummary {
  status: MenuStatus | "loading" | "failed";
  onlineUrl: string | undefined;
}

export const PERIOD_ROLES = ["starts", "staff", "collection"] as const;
export type PeriodUse = (typeof PERIOD_ROLES)[number];
export type PeriodUses = Record<PeriodUse, MenuPeriodUsage[]>;
export const PERIOD_LABELS = {
  starts: "menus.period_starts",
  staff: "menus.period_staff",
  collection: "menus.period_online",
} as const;

export interface MenuListContext {
  now: () => Date;
  /** `null` when their read failed, `undefined` until it answers. */
  periodUses: ReadonlyMap<string, PeriodUses> | null | undefined;
  showsPeriods: boolean;
  showShape: boolean;
  previewAddress: (menuId: string) => string;
  openPreview: (event: MouseEvent, menuId: string) => void;
  openClashes: (event: MouseEvent, menuId: string) => void;
}

export const menuListCellStyles = css`
  wt-data-table::part(menu-cell-loading) {
    display: inline-block;
    block-size: var(--wt-font-size-sm);
    inline-size: calc(2 * var(--wt-space-6));
  }
  wt-data-table::part(online-link) {
    color: var(--wt-color-primary-text);
    overflow-wrap: anywhere;
  }
  wt-data-table::part(periods) {
    list-style: none;
    margin: 0;
    padding: 0;
    overflow-wrap: anywhere;
  }
  wt-data-table:not([phone-rows])::part(period-link) {
    display: inline-block;
    min-block-size: var(--wt-space-5);
  }
  wt-data-table::part(time) {
    white-space: nowrap;
  }
  /* The list's cells start at their top, where the name button and the row menu are a tap target
     tall with their text centred, so the state's first line is centred on that height too. */
  wt-data-table:not([phone-rows])::part(status),
  wt-data-table:not([phone-rows])::part(periods),
  wt-data-table:not([phone-rows])::part(period-status),
  wt-data-table:not([phone-rows])::part(online-link) {
    display: block;
    padding-block-start: calc((var(--wt-tap-min) - 1lh) / 2);
  }
  /* The space under the links comes out of the row's padding. */
  wt-data-table::part(problems) {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--wt-space-3);
    margin-block-end: calc(-1 * var(--wt-space-2));
  }
  wt-data-table::part(changes),
  wt-data-table::part(clashes) {
    display: flex;
    align-items: center;
  }
  wt-data-table::part(changes-link) {
    display: inline-flex;
    align-items: center;
    min-height: var(--wt-tap-min);
  }
  /* Clashes stop the menu being published, so the danger colour says so. */
  wt-data-table::part(clashes-link) {
    display: inline-flex;
    align-items: center;
    min-height: var(--wt-tap-min);
    color: var(--wt-color-danger);
  }
  wt-data-table::part(clashes-link):focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }
  /* Shorter than a tap target, so two wrapped links stay together under the details. The outline
     is drawn inside the padding, clear of the text around the link. */
  wt-data-table[phone-rows]::part(changes-link),
  wt-data-table[phone-rows]::part(clashes-link) {
    min-height: 0;
    margin-inline: calc(-1 * var(--wt-space-2));
    padding: var(--wt-space-2);
  }
  wt-data-table[phone-rows]::part(changes-link):focus-visible,
  wt-data-table[phone-rows]::part(clashes-link):focus-visible {
    outline-offset: calc(-1 * var(--wt-space-1));
  }
`;

function clashesLink(menu: MenuRow, clashes: number, context: MenuListContext) {
  const label =
    clashes === 1
      ? t("menus.price_clash")
      : fill("menus.price_clashes", { count: String(clashes) });
  return html`<span part="clashes"
    ><dashboard-status-dot tone="danger"></dashboard-status-dot
    ><a
      part="clashes-link"
      data-test=${`clashes-${menu.id}`}
      href=${menuClashesAddress(menu.id)}
      aria-label=${`${label}: ${menu.name}`}
      @click=${(event: MouseEvent) => context.openClashes(event, menu.id)}
      >${label}</a
    ></span
  >`;
}

function changesLink(menu: MenuRow, context: MenuListContext) {
  const label = t("menus.changes_link");
  return html`<span part="changes"
    ><dashboard-status-dot tone="warning"></dashboard-status-dot
    ><a
      part="changes-link table-text-link"
      data-test=${`changes-${menu.id}`}
      href=${context.previewAddress(menu.id)}
      aria-label=${`${label}: ${menu.name}`}
      @click=${(event: MouseEvent) => context.openPreview(event, menu.id)}
      >${label}</a
    ></span
  >`;
}

function loadingCell(context: MenuListContext) {
  return context.showShape ? html`<wt-placeholder part="menu-cell-loading"></wt-placeholder>` : "";
}

/** What is live and when it was published; a changed menu adds a marked link to its changes,
 * and a menu with clashing prices a link to them. */
function statusPieces(
  menu: MenuRow,
  context: MenuListContext,
): {
  state: string | TemplateResult;
  muted: boolean;
  time?: TemplateResult;
  problems: TemplateResult[];
} {
  const { status } = menu;
  if (typeof status === "string")
    return {
      state: status === "loading" ? loadingCell(context) : t("menus.status_error"),
      muted: true,
      problems: [],
    };
  const { label, live } = statusWords(
    status.state === "changed" ? { ...status, state: "current" } : status,
    context.now,
  );
  return {
    state: label,
    muted: false,
    time: live?.time,
    problems: [
      ...(status.state === "changed" ? [changesLink(menu, context)] : []),
      ...(status.clashes ? [clashesLink(menu, status.clashes, context)] : []),
    ],
  };
}

export function menuStatusCell(menu: MenuRow, context: MenuListContext) {
  const { state, muted, time, problems } = statusPieces(menu, context);
  // The dot and the time keep together, so a wrapped line never ends on the dot.
  return html`<span part=${muted ? "status muted" : "status"} data-test=${`status-${menu.id}`}
      >${state}${time ? html` <span part="muted time">·&nbsp;${time}</span>` : nothing}</span
    >${problems.map((link) => html` ${link}`)}`;
}

/** The periods that use the menu in this role or, with none, the words that say why. */
function periodPieces(menu: MenuRow, role: PeriodUse, context: MenuListContext) {
  const uses = context.periodUses?.get(menu.id);
  const names = (uses?.[role] ?? []).map(({ label, href }) =>
    href ? html`<a part="period-link table-text-link" href=${href}>${label}</a>` : html`${label}`,
  );
  if (!context.showsPeriods || names.length || role !== "starts" || uses)
    return { names, words: "" };
  const words =
    context.periodUses === undefined
      ? loadingCell(context)
      : t(context.periodUses === null ? "menus.period_error" : "menus.period_unused");
  return { names, words };
}

export function menuPeriodCell(menu: MenuRow, role: PeriodUse, context: MenuListContext) {
  const { names, words } = periodPieces(menu, role, context);
  if (names.length)
    return html`<ul part="periods" role="list">
      ${names.map((name) => html`<li>${name}</li>`)}
    </ul>`;
  return words ? html`<div part="period-status muted">${words}</div>` : nothing;
}

export function menuPhoneRow(menu: MenuRow, context: MenuListContext): TablePhoneRow {
  const { state, muted, time, problems } = statusPieces(menu, context);
  const details = phoneRowJoined(
    [
      time ? html`<span part="time">${time}</span>` : nothing,
      ...PERIOD_ROLES.map((role) => {
        const { names, words } = periodPieces(menu, role, context);
        return names.length
          ? phoneRowLabelled(t(PERIOD_LABELS[role]), phoneRowJoined(names, ", "))
          : words;
      }),
      menu.onlineUrl
        ? phoneRowLabelled(t("customer_menu.online"), customerMenuLink(menu.onlineUrl, true))
        : nothing,
    ],
    " · ",
  );
  return {
    title: menu.name,
    end: html`<span part=${muted ? "muted" : nothing} data-test=${`status-${menu.id}`}
      >${state}</span
    >`,
    detail: problems.length
      ? html`${details} <span part="problems">${problems.map((link) => html` ${link}`)}</span>`
      : details,
  };
}
