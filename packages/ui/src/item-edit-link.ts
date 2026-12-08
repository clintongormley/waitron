import { html, nothing, type TemplateResult } from "lit";
import { leftToBrowser } from "./app-links.js";

export function itemEditLink(options: {
  test: string;
  href: string;
  ownClick?: boolean;
  disabled: boolean;
  swatchLabel?: string;
  draggable?: false;
  content: TemplateResult | string;
  icon?: string;
  open(link: HTMLAnchorElement): void;
}) {
  const {
    test,
    href,
    ownClick = true,
    disabled,
    swatchLabel,
    draggable,
    content,
    icon = "menu-edit",
    open,
  } = options;
  return html`<a
    data-test=${test}
    href=${href}
    ?data-own-click=${ownClick}
    aria-disabled=${disabled ? "true" : nothing}
    aria-label=${swatchLabel ?? nothing}
    part=${swatchLabel === undefined ? nothing : disabled ? "swatch-button media-link media-link-busy" : "swatch-button media-link"}
    draggable=${draggable ?? nothing}
    @auxclick=${
      disabled && swatchLabel !== undefined
        ? (event: MouseEvent) => event.preventDefault()
        : nothing
    }
    @click=${(event: MouseEvent) => {
      if (disabled) {
        event.preventDefault();
        return;
      }
      if (leftToBrowser(event)) return;
      event.preventDefault();
      open(event.currentTarget as HTMLAnchorElement);
    }}
    >${
      typeof content === "string"
        ? html`<wt-icon name=${icon} size="lg"></wt-icon>${content}`
        : content
    }</a
  >`;
}
