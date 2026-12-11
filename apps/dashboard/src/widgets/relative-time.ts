import { html, nothing, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-relative-time.js";
import { currentLocale } from "../i18n/t.js";

const browserNow = (): Date => new Date();

/** Fills `{time}` with an age or countdown. The exact time and the calendar date from a day ago
 * both use `timeZone`, which defaults to the browser's zone. */
export function relativeTime(
  sentence: string,
  at: string,
  {
    deadline = false,
    calendar = false,
    dayOnly = false,
    midSentence = false,
    recentLabel,
    locale = currentLocale(),
    now = browserNow,
    timeZone = "",
  }: {
    deadline?: boolean;
    calendar?: boolean;
    dayOnly?: boolean;
    midSentence?: boolean;
    recentLabel?: string;
    locale?: string;
    now?: () => Date;
    timeZone?: string;
  } = {},
): TemplateResult {
  const [before, after] = sentence.split("{time}");
  return html`${before}<wt-relative-time
      datetime=${at}
      locale=${locale}
      time-zone=${timeZone}
      ?future=${deadline}
      ?calendar=${calendar}
      ?day-only=${dayOnly}
      ?mid-sentence=${midSentence}
      recent-label=${recentLabel ?? nothing}
      .now=${now}
    ></wt-relative-time
    >${after}`;
}
