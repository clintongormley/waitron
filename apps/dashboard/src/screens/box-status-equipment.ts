import { html, nothing } from "lit";
import { formMessage } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { t } from "../i18n/t.js";

import type { BoxHealth } from "../api/servers-api.js";

type Kind = "printers" | "readers";

export class EquipmentChoice {
  #saving?: Kind;
  #error?: { kind: Kind; unused: boolean; message: string };

  constructor(
    private readonly host: { api: DashboardApi; requestUpdate(): void },
    private readonly settled: () => Promise<void>,
  ) {}

  read(health: BoxHealth) {
    if (!this.#error) return;
    const { kind, unused } = this.#error;
    if (
      health[kind]?.length !== 0 ||
      (kind === "readers" && health.otherCardMachines?.length) ||
      !!health.notNeeded?.[kind] === unused
    )
      this.#error = undefined;
  }

  message(kind: Kind) {
    return this.#error?.kind === kind ? formMessage(this.#error.message) : nothing;
  }

  render(kind: Kind, unused: boolean) {
    const label = t(unused ? "box_status.mark_needed" : "box_status.mark_not_needed");
    return html`<wt-button
      size="sm"
      variant="secondary"
      data-test="mark-equipment"
      aria-label=${`${label}: ${t(`box_status.part.${kind}`)}`}
      ?disabled=${!!this.#saving && this.#saving !== kind}
      ?loading=${this.#saving === kind}
      @click=${() => void this.#save(kind, !unused)}
      >${label}</wt-button
    >`;
  }

  async #save(kind: Kind, unused: boolean) {
    if (this.#saving) return;
    this.#saving = kind;
    this.#error = undefined;
    this.host.requestUpdate();
    try {
      await this.host.api.setEquipmentNotNeeded(kind, unused);
    } catch (error) {
      const code = codeOf(error);
      const stale =
        code === "management.request_invalid" && (error as { status?: number }).status === 409;
      if (!stale) this.#error = { kind, unused, message: codeMessage(code) };
    } finally {
      this.host.api.liveData.refresh();
      await this.settled();
      this.#saving = undefined;
      this.host.requestUpdate();
    }
  }
}
