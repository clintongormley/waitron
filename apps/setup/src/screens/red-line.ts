import { html, type TemplateResult } from "lit";
import { dangerIcon } from "@waitron/ui/src/danger-panel.js";

/**
 * A fact of the page drawn as the shared red line, for a shadow root that includes
 * `formMessageStyles`. Not `formMessage`, which announces a refused press (`role="alert"`).
 */
export function redLine(
  sentence: TemplateResult | string | null,
  opts: { test: string },
): TemplateResult {
  // prettier-ignore
  return html`<p class="form-message" data-test=${opts.test}>${dangerIcon("warning")}<span>${sentence}</span></p>`;
}
