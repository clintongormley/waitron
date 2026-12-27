import { customElement } from "lit/decorators.js";
import { GuideSheet } from "@waitron/ui/src/guide-sheet.js";
import type { GuideKey } from "@waitron/ui/src/i18n/guide-strings.js";
import { helpText } from "../i18n/help-strings.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { trackDialog } from "./track-dialog.js";

@customElement("till-guide-sheet")
export class TillGuideSheet extends GuideSheet {
  constructor() {
    super();
    new LocaleChangeController(this);
  }

  protected override label(key: GuideKey) {
    return helpText(key);
  }

  protected override dialogTracker(): ReturnType<typeof trackDialog> {
    return trackDialog();
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-guide-sheet": TillGuideSheet;
  }
}
