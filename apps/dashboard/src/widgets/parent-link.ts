import { css, html, nothing } from "lit";
import { leftToBrowser } from "../navigation.js";

export const parentLinkStyles = css`
  .parent-link {
    display: flex;
  }
  .parent-link > a {
    display: inline-flex;
    align-items: center;
    min-block-size: var(--wt-tap-min);
    color: var(--wt-color-primary-text);
    text-decoration: underline;
  }
`;

export function parentLink({
  href,
  label,
  landmark,
  back,
  navTestId,
  linkTestId,
}: {
  href: string;
  label: string;
  landmark: string;
  back: () => void;
  navTestId?: string;
  linkTestId?: string;
}) {
  return html`<nav class="parent-link" aria-label=${landmark} data-test=${navTestId ?? nothing}>
    <a
      href=${href}
      data-test=${linkTestId ?? nothing}
      @click=${(event: MouseEvent) => {
        if (leftToBrowser(event)) return;
        event.preventDefault();
        back();
      }}
      >${label}</a
    >
  </nav>`;
}
