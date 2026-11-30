import { css, html, type TemplateResult } from "lit";
import "./components/wt-icon.js";
import "./components/wt-input.js";

export const menuSearchStyles = css`
  [data-region="search"] wt-input::part(field) {
    --wt-field-box-fill: var(--wt-color-surface);
  }
`;

interface MenuSearch {
  name: string;
  value: string;
  label: string;
  placeholder: string;
  onChange: (event: CustomEvent<{ value: string }>) => void;
  help?: TemplateResult;
}

export function menuSearch(options: MenuSearch): TemplateResult {
  return html`<wt-input
    type="search"
    variant="outlined"
    name=${options.name}
    label=${options.label}
    placeholder=${options.placeholder}
    .value=${options.value}
    @wt-change=${options.onChange}
    ><wt-icon slot="start" name="menu-search"></wt-icon>${options.help}</wt-input
  >`;
}
