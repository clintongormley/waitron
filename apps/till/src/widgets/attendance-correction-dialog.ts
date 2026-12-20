import { customElement } from "lit/decorators.js";
import { AttendanceCorrectionDialog as SharedCorrectionDialog } from "@waitron/workforce/attendance-correction-dialog";
import { currentLocale } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { trackDialog } from "./track-dialog.js";

@customElement("till-attendance-correction-dialog")
export class AttendanceCorrectionDialog extends SharedCorrectionDialog {
  constructor() {
    super();
    new LocaleChangeController(this, () => {
      this.locale = currentLocale();
    });
  }

  override connectedCallback(): void {
    this.locale = currentLocale();
    super.connectedCallback();
  }

  /** Taken off its page while open, the window would leave focus on the page body; closed first,
   * it hands focus back to what opened it, as Cancel does. */
  async closeWindow(): Promise<void> {
    if (!this.open) return;
    this.open = false;
    await this.updateComplete;
    await this.renderRoot.querySelector("wt-dialog")?.updateComplete;
  }

  protected override dialogTracking(): unknown {
    return trackDialog();
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-attendance-correction-dialog": AttendanceCorrectionDialog;
  }
}
