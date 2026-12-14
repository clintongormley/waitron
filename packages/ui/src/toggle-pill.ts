import { css, html, nothing, type TemplateResult } from "lit";
import { ref } from "lit/directives/ref.js";
import "./components/wt-icon.js";

/** Styles for `togglePill` and its `.toggle-pills` group; the host's shadow root must adopt them. */
export const togglePillStyles = css`
  .toggle-pills {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
  }

  .toggle-pill {
    box-sizing: border-box;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--wt-space-1);
    min-height: var(--wt-tap-min);
    max-width: 100%;
    padding: var(--wt-space-1) var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-full);
    background: var(--wt-color-surface);
    color: var(--wt-color-text);
    --wt-action-native-icon-color: currentColor;
    font: inherit;
    font-weight: var(--wt-font-weight-normal);
    text-align: start;
    cursor: pointer;
    overflow-wrap: anywhere;
  }
  .toggle-pill[aria-pressed="true"] {
    border-color: var(--wt-color-text);
    background: var(--wt-color-text);
    color: var(--wt-color-surface);
    font-weight: var(--wt-font-weight-bold);
  }
  .toggle-pill.derived[aria-pressed="true"] {
    border-color: transparent;
    background: var(--wt-color-pill-derived);
    color: var(--wt-color-text);
    font-weight: var(--wt-font-weight-normal);
  }
  .toggle-pill.dashed {
    border-style: dashed;
  }
  .toggle-pill:disabled {
    cursor: default;
  }
  .toggle-pill:disabled:not(.derived) {
    opacity: var(--wt-opacity-disabled);
  }
  .toggle-pill > wt-icon,
  .toggle-pill > .toggle-pill-tick {
    flex: none;
  }
  .toggle-pill-hint {
    color: var(--wt-color-text-muted);
  }
  .toggle-pill:focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }
  @media (forced-colors: active) {
    .toggle-pill[aria-pressed="true"] {
      border-color: Highlight;
    }
    .toggle-pill[aria-pressed="true"]:not(.derived) {
      forced-color-adjust: none;
      background: Highlight;
      color: HighlightText;
    }
    .toggle-pill:focus-visible {
      outline-color: Highlight;
    }
  }
`;

/**
 * The "on" tick, stroked so it is drawn about as heavily as the bold words beside it; the shared
 * `check` icon is a thin filled glyph used elsewhere.
 */
export function togglePillTick(): TemplateResult {
  return html`<svg
    class="toggle-pill-tick"
    viewBox="0 0 16 16"
    width="16"
    height="16"
    fill="none"
    stroke="currentColor"
    stroke-width="2.25"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path d="M2.5 8.5L6 12L13.5 4"></path>
  </svg>`;
}

export interface TogglePillOptions {
  label: string;
  pressed: boolean;
  onClick: (event: Event) => void;
  icon?: string;
  tickAtEnd?: boolean;
  /** Muted words after the name, such as "· from Vegan". */
  hint?: string;
  /** On because of another choice or a parent, not picked here: drawn pale, not filled. */
  derived?: boolean;
  dashed?: boolean;
  disabled?: boolean;
  name?: string;
  /** The id of the field error describing this pill; marks it invalid. */
  errorId?: string;
  /** Set as `data-*` attributes, keyed as `dataset` keys. */
  data?: Readonly<Record<string, string>>;
}

/**
 * One native `aria-pressed` button, rendered into the caller's own root so its name, error ids,
 * disabled state and focus stay the caller's.
 */
export function togglePill(options: TogglePillOptions): TemplateResult {
  const {
    label,
    pressed,
    onClick,
    icon,
    tickAtEnd,
    hint,
    derived,
    dashed,
    disabled,
    name,
    errorId,
    data,
  } = options;
  const tick = pressed ? togglePillTick() : nothing;
  return html`<button
    type="button"
    class=${`toggle-pill${derived ? " derived" : ""}${dashed ? " dashed" : ""}`}
    name=${name ?? nothing}
    aria-pressed=${String(pressed)}
    ?disabled=${disabled === true}
    aria-invalid=${errorId ? "true" : nothing}
    aria-describedby=${errorId ?? nothing}
    ${ref((element) => {
      if (element && data) Object.assign((element as HTMLElement).dataset, data);
    })}
    @click=${onClick}
  >
    ${tickAtEnd ? nothing : tick}${
      icon ? html`<wt-icon name=${icon}></wt-icon>` : nothing
    }<span>${label}</span>${hint ? html` <span class="toggle-pill-hint">${hint}</span>` : nothing}${
      tickAtEnd ? tick : nothing
    }
  </button>`;
}
