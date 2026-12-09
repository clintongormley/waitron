import { css, html, nothing, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-disclosure.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import "@waitron/ui/src/components/wt-tabs.js";
import type { TabItem } from "@waitron/ui/src/components/wt-tabs.js";

export type EditorTab = "general" | "where" | "who" | "kitchen" | "capabilities" | "equipment";
export type EditorSection = TabItem & { key: EditorTab };

export const profileEditorSectionStyles = css`
  wt-disclosure[data-profile-section] + wt-disclosure[data-profile-section] {
    border-block-start: 1px solid var(--wt-color-border);
  }
  wt-disclosure[data-profile-section]::part(body) {
    padding-inline: 0;
  }
  wt-disclosure[data-profile-section]::part(header) {
    scroll-margin-block: var(--wt-space-4);
  }
  wt-disclosure[has-error][data-profile-section]::part(heading) {
    color: var(--wt-color-danger);
  }
  .profile-section {
    --wt-field-max-width: var(--wt-form-max-width);
  }
`;

export function renderProfileEditorSections(
  label: string,
  sections: readonly EditorSection[],
  content: Partial<Record<EditorTab, TemplateResult>>,
  selected: EditorTab,
  narrowOpen: ReadonlySet<EditorTab> | null,
  select: (key: EditorTab) => void,
  toggle: (key: EditorTab, open: boolean) => void,
): TemplateResult {
  if (narrowOpen === null)
    return html`<wt-tabs
      label=${label}
      .items=${sections}
      .value=${selected}
      @wt-tab-change=${(event: CustomEvent<{ value: EditorTab }>) => select(event.detail.value)}
    >
      ${sections.map(({ key }) => html`<section class="profile-section" slot=${key}>${content[key]}</section>`)}
    </wt-tabs>`;

  return html`${sections.map(
    ({ key, label: heading, help, marked }) => html`
      <wt-disclosure
        data-profile-section=${key}
        heading=${heading}
        .open=${narrowOpen.has(key)}
        .hasError=${Boolean(marked)}
        @wt-toggle=${(event: CustomEvent<{ open: boolean }>) => {
          if (event.target === event.currentTarget) toggle(key, event.detail.open);
        }}
      >
        ${
          help
            ? html`<wt-help-tooltip
                slot="help"
                mode="help-mode"
                aria-label=${help.label}
                .guideHref=${help.guideHref ?? ""}
                .guideLabel=${help.guideLabel ?? ""}
                >${help.text}</wt-help-tooltip
              >`
            : nothing
        }
        <section class="profile-section">${content[key]}</section>
      </wt-disclosure>
    `,
  )}`;
}
