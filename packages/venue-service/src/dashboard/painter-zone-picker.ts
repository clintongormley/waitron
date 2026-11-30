import { css, html, nothing, type LitElement } from "lit";
import "@waitron/ui/src/components/wt-segmented-control.js";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import type { ClosedRange, ServiceRange } from "../service-day.js";
import { joinPlacedRanges, zoneOwnHours } from "../zone-own-hours.js";
import { format } from "./hours-view.js";
import { t } from "./strings.js";

type Department = OpeningHoursModel["departments"][number];
interface ZoneDay {
  dayCutover: string;
  ranges: readonly ServiceRange[];
  closures: readonly ClosedRange[];
}

function dayCaption({ dayCutover, ranges, closures }: ZoneDay): string | undefined {
  const hours = zoneOwnHours(ranges, closures, { dayCutover, endMinute: 1440 });
  if (!hours.closed.length) return undefined;
  const remaining = joinPlacedRanges(hours.ranges);
  const first = remaining[0];
  const last = remaining.at(-1);
  if (first && hours.closed.every(({ end }) => end <= first.start))
    return format("painter.zone_opens", { time: first.startsAt });
  if (last && hours.closed.every(({ start }) => start >= last.end))
    return format("painter.zone_closes", { time: last.endsAt });
  return t("painter.zone_own");
}

function zoneCaption(days: readonly ZoneDay[], department: string) {
  const captions = new Set(days.filter(({ ranges }) => ranges.length > 0).map(dayCaption));
  if (captions.size > 1) return { differs: true, text: t("painter.zone_own") };
  const caption = captions.values().next().value;
  return caption === undefined
    ? { differs: false, text: format("painter.zone_same", { department }) }
    : { differs: true, text: caption };
}

function markOwnerOverflow(strip: HTMLElement) {
  strip.toggleAttribute("data-more-before", strip.scrollLeft > 1);
  strip.toggleAttribute(
    "data-more-after",
    strip.scrollWidth - strip.clientWidth - strip.scrollLeft > 1,
  );
}

export function watchPainterZoneStrips(host: LitElement) {
  const observed = new Set<HTMLElement>();
  const last = new WeakMap<
    HTMLElement,
    { button: HTMLElement; left: number; width: number; scroll: number }
  >();
  function update(strip: HTMLElement, resized = false) {
    if (!strip.clientWidth) return;
    const button = strip.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (button) {
      const { offsetLeft: left, offsetWidth: width } = button;
      const before = last.get(strip);
      const selectionChanged = before?.button !== button;
      const leftWhereShown = before?.scroll === strip.scrollLeft;
      if (
        selectionChanged ||
        (leftWhereShown && (resized || before.left !== left || before.width !== width))
      ) {
        const bounds = strip.getBoundingClientRect();
        const picked = button.getBoundingClientRect();
        const padding = Math.min(
          Number.parseFloat(getComputedStyle(strip).scrollPaddingRight),
          Math.max(0, (bounds.width - picked.width) / 2),
        );
        if (picked.left < bounds.left + padding)
          strip.scrollLeft += picked.left - bounds.left - padding;
        else if (picked.right > bounds.right - padding)
          strip.scrollLeft += picked.right - bounds.right + padding;
        last.set(strip, { button, left, width, scroll: strip.scrollLeft });
      }
    } else last.delete(strip);
    markOwnerOverflow(strip);
  }
  const observer = new ResizeObserver((entries) => {
    for (const { target } of entries) update(target as HTMLElement, true);
  });
  host.addController({
    hostUpdated() {
      const strips = new Set(host.renderRoot.querySelectorAll<HTMLElement>(".owner-strip"));
      for (const strip of observed) {
        if (strips.has(strip)) continue;
        observer.unobserve(strip);
        observed.delete(strip);
      }
      for (const strip of strips) {
        if (!observed.has(strip)) {
          observer.observe(strip);
          observed.add(strip);
        }
        update(strip);
      }
    },
    hostDisconnected() {
      observer.disconnect();
      observed.clear();
    },
  });
}

export const painterZonePickerStyles = css`
  .owner-picker {
    display: grid;
    gap: var(--wt-space-1);
    min-width: 0;
  }
  .owner-row {
    display: grid;
    grid-template-columns: 92px minmax(0, 1fr);
    align-items: center;
  }
  .owner-label,
  .zone-hint {
    color: var(--wt-color-text-muted);
    font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
  }
  .owner-strip {
    position: relative;
    display: flex;
    gap: var(--wt-space-2);
    overflow-x: auto;
    scroll-padding-inline: calc(var(--wt-space-6) + var(--wt-space-2));
    padding: var(--wt-field-line-width-active) var(--wt-space-1);
  }
  .owner-strip[data-more-before] {
    --owner-fade-before: var(--wt-space-4);
  }
  .owner-strip[data-more-after] {
    --owner-fade-after: var(--wt-space-4);
  }
  .owner-strip:is([data-more-before], [data-more-after]) {
    mask-image: linear-gradient(
      to right,
      transparent,
      var(--wt-color-bg) var(--owner-fade-before, 0px),
      var(--wt-color-bg) calc(100% - var(--owner-fade-after, 0px)),
      transparent
    );
  }
  .owner-strip > * {
    flex: none;
  }
  .owner-strip wt-segmented-control {
    max-width: none;
  }
  .owner-strip wt-segmented-control[data-zone] {
    --wt-segmented-selected-fill: var(--wt-color-surface);
    --wt-segmented-selected-ink: var(--wt-color-text);
  }
  .zone-choice {
    max-inline-size: calc(100% - var(--wt-space-6));
    overflow-wrap: anywhere;
    display: grid;
    align-content: center;
    min-inline-size: var(--wt-tap-min);
    min-block-size: var(--wt-tap-min);
    padding: var(--wt-space-1) var(--wt-space-3);
    border: var(--wt-field-line-width) solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
    color: var(--wt-color-text);
    font: inherit;
    font-size: var(--wt-font-size-md);
    text-align: start;
    cursor: pointer;
  }
  .zone-choice[aria-pressed="true"] {
    border-color: var(--wt-color-primary);
    box-shadow: inset 0 0 0 var(--wt-field-line-width) var(--wt-color-primary);
  }
  .owner-strip wt-segmented-control::part(button):focus-visible,
  .zone-choice:focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: calc(-1 * var(--wt-focus-offset));
  }
  .zone-choice:disabled {
    opacity: var(--wt-opacity-disabled);
    cursor: default;
  }
  .zone-caption {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .zone-caption[data-differs] {
    color: var(--wt-color-text);
    font-weight: var(--wt-font-weight-bold);
  }
  .zone-hint {
    margin: 0;
  }
`;

export function painterZonePicker(options: {
  departments: readonly Department[];
  department: Department;
  slot?: string;
  zoneId: string | undefined;
  disabled: boolean;
  readOnly: boolean;
  pick: (value: string) => void;
  zoneDays: (zoneId: string) => readonly ZoneDay[] | undefined;
}) {
  const { departments, department, zoneId, disabled, readOnly, pick, zoneDays } = options;
  const [before, after] = t("painter.zone_hint").split("{closed}");
  const scroll = (event: Event) => markOwnerOverflow(event.currentTarget as HTMLElement);
  return html`<div slot=${options.slot ?? nothing} class="owner-picker" data-test="owner-picker">
    <div class="owner-row">
      <span class="owner-label" aria-hidden="true">${t("painter.department")}</span>
      <div class="owner-strip" @scroll=${scroll}>
        <wt-segmented-control
          name="department"
          hide-label
          label=${t("painter.department")}
          .value=${department.id}
          .options=${departments.filter(({ active }) => active).map(({ id, name }) => ({ value: id, label: name }))}
          ?data-zone=${zoneId !== undefined}
          ?reselect=${zoneId !== undefined}
          ?disabled=${disabled}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            pick(event.detail.value);
          }}
        ></wt-segmented-control>
      </div>
    </div>
    ${
      department.zones.length
        ? html`<div class="owner-row">
              <span class="owner-label" aria-hidden="true">${t("painter.zone")}</span>
              <div
                class="owner-strip"
                role="group"
                aria-label=${t("painter.zone")}
                @scroll=${scroll}
              >
                ${department.zones.map(({ id, name }) => {
                  const days = zoneDays(id);
                  const caption =
                    days === undefined ? undefined : zoneCaption(days, department.name);
                  return html`<button
                    class="zone-choice"
                    type="button"
                    data-test=${`zone-${id}`}
                    aria-pressed=${id === zoneId}
                    ?disabled=${disabled}
                    @click=${() => pick(`zone:${id}`)}
                  >
                    <span>${name}</span>
                    ${
                      caption
                        ? html`<span class="zone-caption" ?data-differs=${caption.differs}
                            >${caption.text}</span
                          >`
                        : nothing
                    }
                  </button>`;
                })}
              </div>
            </div>
            ${readOnly ? nothing : html`<p class="zone-hint">${before}<strong>${t("hours.closed")}</strong>${after}</p>`}`
        : nothing
    }
  </div>`;
}

export function zoneBrushHint(department: string, zone: string) {
  return html`<span class="zone-hint"
    >${format("painter.zone_shorter", { department, zone })}</span
  >`;
}
