import { type TemplateResult, html } from "lit";
import "@waitron/ui/src/components/wt-lozenge.js";
import { t } from "./i18n/t.js";
import type { StringKey } from "./i18n/strings.js";
import type { ProvisionBody } from "./api/client.js";

const MODE_NAMES = {
  demo: "mode_pill.demo",
  prepare: "mode_pill.prepare",
  live: "mode_pill.live",
  "not-live": "mode_pill.not_live",
} as const satisfies Record<ProvisionBody["mode"] | "not-live", StringKey>;

export function modePill(mode: string | undefined, testId: string): TemplateResult {
  const label =
    mode === undefined
      ? "—"
      : Object.hasOwn(MODE_NAMES, mode)
        ? t(MODE_NAMES[mode as keyof typeof MODE_NAMES])
        : mode;
  return html`<wt-lozenge tone=${mode === "live" ? "success" : "neutral"} data-test=${testId}
    >${label}</wt-lozenge
  >`;
}
