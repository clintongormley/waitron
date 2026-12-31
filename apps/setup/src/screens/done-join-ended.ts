import { type TemplateResult, html } from "lit";
import { guidePageHref } from "@waitron/ui/src/guide-page-href.js";
import { currentLocale, t } from "../i18n/t.js";

/** Under the line that says why this box does not join. */
export function joinEndedLinks(
  why: "removed" | "older",
  serversLink: (label: string) => TemplateResult | string,
): TemplateResult {
  if (why === "older")
    return html`<p class="join-ended-link">
      <a
        data-test="older-box-guide"
        href=${guidePageHref({ page: "another-box", section: "install" }, currentLocale())}
        target="_blank"
        rel="noopener"
        >${t("done.joining.older_guide")}</a
      >
    </p>`;
  return html`<p class="join-ended-help" data-test="join-ended-help">
      ${serversLink(t("done.joining.ended_help"))}
    </p>
    <p class="join-ended-link">
      <a href=${`/join-ended/start-again?lang=${currentLocale()}`}>${t("connect.start_again")}</a>
    </p>`;
}
