import { html, nothing } from "lit";
import "@waitron/ui/src/components/wt-disclosure.js";
import "@waitron/ui/src/components/wt-textarea.js";
import { t } from "../strings.js";

export function bookingPageCard(
  message: string,
  url: string | undefined,
  disabled: boolean,
  change: (value: string) => void,
) {
  const title = t("booking.page");
  const label = t("booking.message");
  const fields = [{ label, value: message }];
  if (url) fields.push({ label: t("booking.link"), value: url.replace(/^https?:\/\//, "") });
  return html`<wt-disclosure card heading=${title} .summaryFields=${fields}>
    <wt-textarea
      label=${label}
      .value=${message}
      maxlength="500"
      ?disabled=${disabled}
      @wt-change=${({ detail }: CustomEvent<{ value: string }>) => change(detail.value)}
    ></wt-textarea>
    ${url ? html`<booking-page-share label=${title} url=${url}></booking-page-share>` : nothing}
  </wt-disclosure>`;
}
