import { EMPTY_REQUIRED, requiredMarker } from "@waitron/ui-core/field-styles";
import { type TemplateResult, html, nothing } from "lit";

export function renderGroupError(
  test: string,
  error: string | null | undefined,
): TemplateResult | typeof nothing {
  return error
    ? html`<p class="error" id="${test}-error" data-test="${test}-error">${error}</p>`
    : nothing;
}

export function renderSwitchGroup(
  test: string,
  heading: string,
  error: string | undefined,
  switches: TemplateResult | TemplateResult[],
  hint?: { test: string; text: string },
  requiredLabel?: string,
): TemplateResult {
  const message = error === EMPTY_REQUIRED ? undefined : error;
  const described = [hint ? `${test}-hint` : "", message ? `${test}-error` : ""]
    .filter((id) => id !== "")
    .join(" ");
  return html`<div
    class="field"
    role="group"
    aria-invalid=${error === EMPTY_REQUIRED ? "true" : nothing}
    aria-labelledby="${test}-heading"
    aria-description=${requiredLabel ?? nothing}
    aria-describedby=${described === "" ? nothing : described}
    data-test=${test}
  >
    <span class="panel-subtitle"
      ><span id="${test}-heading">${heading}</span>${requiredMarker(Boolean(requiredLabel))}</span
    >
    ${
      hint
        ? html`<p class="hint" id="${test}-hint" data-test=${hint.test}>${hint.text}</p>`
        : nothing
    }
    <div class="toggles">${switches}</div>
    ${renderGroupError(test, message)}
  </div>`;
}
