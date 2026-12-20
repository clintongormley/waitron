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

  /** Closed before its page takes it off, so the window can hand focus back to what opened it or to the nearest control outward that takes it; taken off while open, it leaves focus on the page body. */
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
