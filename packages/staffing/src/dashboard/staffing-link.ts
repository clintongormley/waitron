import { html, nothing } from "lit";
import { leftToBrowser } from "@waitron/ui";
import { rotaPath } from "./rota-path.js";

export function staffingLink(
  params: Record<string, string>,
  open: (view: string, params: Record<string, string>) => void,
  label: string,
  variant = "secondary",
  test?: string,
) {
  return html`<wt-button
    variant=${variant}
    data-test=${test ?? nothing}
    data-own-click
    href=${rotaPath("month", params)}
    @click=${(event: MouseEvent) => {
      if (leftToBrowser(event)) return;
      event.preventDefault();
      open("staffing", params);
    }}
    >${label}</wt-button
  >`;
}
