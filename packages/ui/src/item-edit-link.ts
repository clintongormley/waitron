import { html, nothing, type TemplateResult } from "lit";
import { leftToBrowser } from "./app-links.js";

export function itemEditLink(options: {
  test: string;
  className?: string;
  data?: {
    shift?: string;
    slot?: string;
    kind?: string;
    target?: string;
    style?: string;
    day?: string;
    fix?: string;
  };
  href: string;
  ownClick?: boolean;
  disabled: boolean;
  label?: string;
  title?: string;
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
    class=${options.className ?? nothing}
    data-shift=${options.data?.shift ?? nothing}
    data-slot=${options.data?.slot ?? nothing}
    data-kind=${options.data?.kind ?? nothing}
    data-target=${options.data?.target ?? nothing}
    data-style=${options.data?.style ?? nothing}
    data-day=${options.data?.day ?? nothing}
    data-fix=${options.data?.fix ?? nothing}
    data-test=${test}
    href=${href}
    ?data-own-click=${ownClick}
    aria-disabled=${disabled ? "true" : nothing}
    aria-label=${swatchLabel ?? options.label ?? nothing}
    title=${options.title ?? nothing}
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
