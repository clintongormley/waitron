import type { ReactiveControllerHost } from "lit";
import { LeaveController, MediaQueryController } from "@waitron/ui";
import { t } from "./i18n/t.js";
import { PHONE_WIDTH } from "./widgets/chooser-styles.js";

/** The till's question about unsaved changes, its buttons stacked on a phone. */
export class TillLeaveController extends LeaveController {
  readonly #phone: MediaQueryController;

  constructor(host: ReactiveControllerHost & HTMLElement) {
    super(host);
    this.#phone = new MediaQueryController(host, PHONE_WIDTH);
  }

  confirmation() {
    return this.render(
      {
        heading: t("unsaved.heading"),
        message: t("unsaved.message"),
        keepLabel: t("unsaved.keep"),
        discardLabel: t("unsaved.discard"),
      },
      this.#phone.matches,
    );
  }
}
