import type { LitElement } from "lit";
import { ListRefusalActions } from "@waitron/ui/src/list-refusal-actions.js";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";

export class MenuStructureRefusal {
  static readonly styles = ListRefusalActions.styles;
  readonly #actions: ListRefusalActions;
  #message: string | null = null;
  #temporaryFilter = false;

  constructor(private readonly host: LitElement) {
    this.#actions = new ListRefusalActions(
      host,
      "dashboard-menu-structure-table",
      () => this.#show(null),
      (event) => this.#temporaryFilter && event.type === "wt-filter-change",
    );
  }

  readonly clear = () => this.#actions.clear();

  folderMissing(key: "edit-section" | "edit-placement"): void {
    this.#show(
      t(key === "edit-section" ? "menus.section_unavailable" : "menus.include_unavailable"),
    );
  }

  productUnavailable(code: string): void {
    this.#show(
      code === "product.not_found" || code === "product.deleted"
        ? t("menus.product_link_unavailable")
        : codeMessage(code),
    );
  }

  #show(message: string | null): void {
    if (message === this.#message) return;
    this.#message = message;
    this.host.requestUpdate();
  }

  withTemporaryFilter(choose: () => void): void {
    this.#temporaryFilter = true;
    try {
      choose();
    } finally {
      this.#temporaryFilter = false;
    }
  }

  render() {
    return this.#actions.render(this.#message, t("action.close"), "row-refusal");
  }
}
