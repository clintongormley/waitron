import { css, html, nothing, type TemplateResult } from "lit";
import { currentLocale } from "@waitron/dashboard-kit";
import { conjunctionList } from "@waitron/shared";
import type { RotaWeek } from "../staffing-types.js";
import { paintTarget } from "./rota-model.js";
import { t } from "./strings.js";

export function rotaSetupStep(read: RotaWeek): number {
  if (read.version || read.shifts.length) return 0;
  if (!read.staffRoles.length) return 1;
  if (!read.people.some((person) => person.staffRoleIds.length)) return 2;
  return read.days.some((day) => day.areas.some(({ match }) => match.slots.length)) ? 0 : 3;
}

export const rotaSetupStyles = css`
  .setup {
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-lg);
    background: var(--wt-color-surface);
    padding: calc((var(--wt-space-3) + var(--wt-space-5)) / 2)
      calc(var(--wt-space-5) - var(--wt-space-1) / 2);
  }
  .setup h2 {
    margin: 0 0 var(--wt-space-2);
    font-size: var(--wt-font-size-lg);
  }
  .setup p {
    margin: 0;
    color: var(--wt-color-text-muted);
  }
  .setup ol {
    margin: var(--wt-space-3) 0 0;
    padding: 0;
    list-style: none;
  }
  .setup li {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--wt-space-3);
    border-block-start: 1px solid var(--wt-color-border);
    padding-block: var(--wt-space-3);
  }
  .setup li:last-child {
    padding-block-end: 0;
  }
  .setup h3 {
    margin: 0;
    font-size: var(--wt-font-size-md);
  }
  .setup .step-marker {
    display: grid;
    place-items: center;
    inline-size: calc(var(--wt-space-5) + var(--wt-space-1));
    aspect-ratio: 1;
    border-radius: var(--wt-radius-full);
    border: 2px solid var(--wt-color-border);
    color: var(--wt-color-text-muted);
    font-weight: var(--wt-font-weight-bold);
  }
  .setup [aria-current="step"] .step-marker {
    border-color: var(--wt-color-primary);
    color: var(--wt-color-primary-text);
  }
  .setup [data-done] .step-marker {
    border-color: var(--wt-color-primary);
    background: var(--wt-color-primary);
    color: var(--wt-color-on-primary);
  }
  @container rota (max-width: 480px) {
    .setup {
      padding-inline: var(--wt-space-4);
    }
    .setup li {
      grid-template-columns: auto minmax(0, 1fr);
      align-items: start;
    }
    .setup wt-button {
      grid-column: 2;
      justify-self: start;
    }
  }
`;

export function rotaSetupSteps(
  read: RotaWeek,
  next: number,
  actions: {
    staffRoles?: () => void;
    users?: () => void;
    paint?: (
      target: NonNullable<ReturnType<typeof paintTarget>>,
      variant: string,
    ) => TemplateResult;
  },
) {
  const target = paintTarget(read);
  const roles = read.staffRoles.map(({ name }) => name);
  const steps = [
    {
      title: t("staffing.setup.roles"),
      detail: roles.length ? conjunctionList(roles, currentLocale()) : t("staffing.setup.none"),
      label: t(roles.length ? "staffing.setup.edit" : "staffing.setup.add_roles"),
      action: actions.staffRoles,
    },
    {
      title: t("staffing.setup.holders"),
      detail: t(next > 2 ? "staffing.setup.holders_done" : "staffing.setup.holders_needed"),
      label: t("staffing.setup.users"),
      action: actions.users,
    },
    {
      title: t("staffing.setup.paint"),
      detail: t("staffing.setup.paint_detail"),
      link: target && actions.paint?.(target, next === 3 ? "primary" : "secondary"),
    },
    { title: t("staffing.setup.fill"), detail: t("staffing.setup.fill_detail") },
  ];
  return html`<section
    class="setup"
    data-test="rota-setup-steps"
    aria-labelledby="rota-setup-title"
  >
    <h2 id="rota-setup-title">${t("staffing.setup.title")}</h2>
    <p>${t("staffing.setup.intro")}</p>
    <ol role="list">
      ${steps.map(({ title, detail, label, action, link }, index) => {
        const step = index + 1;
        return html`<li ?data-done=${step < next} aria-current=${step === next ? "step" : nothing}>
          <span class="step-marker" aria-hidden="true">${step < next ? "✓" : step}</span>
          <div>
            <h3>
              ${step < next ? html`<span class="visually-hidden">${t("staffing.setup.done")}. </span>` : nothing}
              ${title}
            </h3>
            <p>${detail}</p>
          </div>
          ${action ? html`<wt-button variant=${step === next ? "primary" : "secondary"} @click=${action}>${label}</wt-button>` : (link ?? nothing)}
        </li>`;
      })}
    </ol>
  </section>`;
}
