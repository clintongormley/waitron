import { css, html, nothing } from "lit";
import "@waitron/ui/src/components/wt-button.js";
import { t } from "../i18n/t.js";

export const turnOffStyles = css`
  .turn-off-actions {
    display: flex;
    justify-content: space-between;
    align-items: end;
    gap: var(--wt-space-2);
  }
  .turn-off-actions > wt-button:only-child {
    margin-inline-start: calc(-1 * var(--wt-space-4));
  }
`;

export function turnOffActions(options: {
  armed: boolean;
  disabled: boolean;
  label: string;
  cancel: () => void;
  press: () => void;
}) {
  const { armed, disabled, label, cancel, press } = options;
  return html`<div class="turn-off-actions">
    ${
      armed
        ? html`<wt-button
            variant="ghost"
            data-test="turn-off-cancel"
            ?disabled=${disabled}
            @click=${(event: Event) => {
              const button = event.currentTarget as HTMLElement;
              cancel();
              (button.nextElementSibling as HTMLElement).focus({ preventScroll: true });
            }}
            >${t("backup.turn_off.cancel")}</wt-button
          >`
        : nothing
    }
    <wt-button
      variant=${armed ? "danger" : "ghost"}
      data-armed=${armed ? "true" : nothing}
      data-test="turn-off"
      ?disabled=${disabled}
      @click=${press}
      >${label}</wt-button
    >
  </div>`;
}
