import { css, html, nothing, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-placeholder.js";
import { t } from "../i18n/t.js";
import { parentLink, parentLinkStyles } from "../widgets/parent-link.js";

export const menuEditorNamePlaceholder = html`<wt-placeholder></wt-placeholder>`;

export const menuEditorHeadingStyles = css`
  ${parentLinkStyles}
  .heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-1) var(--wt-space-3);
    min-block-size: var(--wt-tap-min);
    margin-bottom: var(--wt-space-4);
  }
  .heading .title {
    display: flex;
    align-items: center;
    min-inline-size: 0;
    gap: var(--wt-space-2);
  }
  .heading h1 {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .heading wt-placeholder {
    inline-size: min(8ch, 30vw);
    block-size: calc(0.75 * var(--wt-font-size-xl));
  }
  .parent-path {
    font-size: var(--wt-font-size-xl);
    display: flex;
    align-items: center;
    gap: var(--wt-space-1);
    flex: none;
  }
  .heading .sep {
    color: var(--wt-color-primary-text);
  }
  .heading-status,
  .heading-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-1) var(--wt-space-3);
  }
  .heading > .form-message {
    flex-basis: 100%;
    max-width: none;
    --wt-form-message-margin: var(--wt-space-3) 0 var(--wt-space-2);
  }
  @media (min-width: 641px) {
    .heading > .form-message {
      order: 1;
      --wt-form-message-margin: var(--wt-space-3) 0 0;
    }
  }
  .heading-actions {
    margin-inline-start: auto;
    justify-content: end;
  }
  .heading-status {
    color: var(--wt-color-text-muted);
  }
  .heading-status .time {
    white-space: nowrap;
  }
  .heading-status .unpublished {
    color: var(--wt-color-warning);
  }
  @media (max-width: 640px) {
    .heading-status {
      flex-basis: 100%;
    }
    .heading-actions:has(> [data-test="schedule-open"] + [data-test="publish"]) {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      flex-basis: 100%;
    }
  }
`;

export function menuEditorHeading({
  href,
  parent,
  trail = t("menus.menu_trail"),
  title,
  back,
  help,
  status,
  actions,
  refusal,
}: {
  href: string;
  parent: string;
  trail?: string;
  title: TemplateResult;
  back: () => void;
  help?: unknown;
  status?: unknown;
  actions?: unknown;
  refusal?: unknown;
}) {
  return html`<div class="heading">
    <div class="title">
      <div class="parent-path">
        ${parentLink({
          href,
          label: parent,
          landmark: trail,
          back,
          navTestId: "menu-breadcrumb",
          linkTestId: "back",
        })}
        <span class="sep" aria-hidden="true">›</span>
      </div>
      ${title} ${help ?? nothing}
    </div>
    ${status ? html`<div class="heading-status">${status}</div>` : nothing} ${refusal ?? nothing}
    ${actions && actions !== nothing ? html`<div class="heading-actions">${actions}</div>` : nothing}
  </div>`;
}
