import { prepareMenuAppearance } from "@waitron/customer-menu/appearance";
import type { CustomerMenuStyleAppearance, MenuStatus, PrintSection } from "@waitron/shared";
import { WAITRON_DEFAULTS } from "@waitron/ui-core/theme/waitron";
import { html, nothing } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { createRef, ref } from "lit/directives/ref.js";
import type { DashboardApi } from "../api/client.js";
import type { CustomerMenuCloudStatus } from "../api/cloud-api.js";
import { customerStyleWindow } from "../screens/menu-window-address.js";
import type { CustomerStyleChange, MenuOnlineSave } from "./menu-online-save.js";
import "./menu-customer-style-dialog.js";
import "./menu-online-preview.js";
import { renderMenuPrintEditor } from "./menu-print-editor.js";

function printBounds(preview: HTMLElement) {
  const editor = preview.closest<HTMLElement>(".customer-menu-editor");
  const actions = editor?.querySelector("wt-form-actions");
  return editor && actions ? { editor, actions } : undefined;
}

/** These take the message about a style that has gone with them. Captured, because each stops its
 * event on the way up. */
const tabChoices =
  '[name="customer-menu-mode"], [name="customer-menu-view"], [name="customer-preview-language"]';
const clearStyleGone = {
  capture: true,
  handleEvent(event: Event) {
    const style = customerStyleWindow(event.currentTarget as HTMLElement);
    const choice = event.composedPath()[0] as Element;
    if (style && choice.matches(tabChoices)) style.gone = false;
  },
};

export function renderCustomerOnlineEditor({
  api,
  menuId,
  menuName,
  status = null,
  defaultLanguage,
  previewHref = "",
  openPreview,
  online,
  busy = false,
  cloud = null,
  cloudFailure = null,
  retryPublication,
  retryCloud = () => {},
}: {
  api: DashboardApi;
  menuId: string;
  menuName: string;
  status?: MenuStatus | null;
  defaultLanguage: string;
  previewHref?: string;
  openPreview?: (event: MouseEvent) => void;
  online: MenuOnlineSave;
  busy?: boolean;
  cloud?: CustomerMenuCloudStatus | null;
  cloudFailure?: { error: unknown } | null;
  retryPublication?: () => unknown;
  retryCloud?: () => void;
}) {
  const standaloneSet = online.printOnly;
  const readApi = api.background ?? api;
  const photos = online.draft?.photos ?? "none";
  const print = online.mode === "print" ? online.draft?.print : undefined;
  const preview = createRef<HTMLElementTagNameMap["dashboard-menu-online-preview"]>();
  const reloadPreview = (event: Event) =>
    void (event.currentTarget as HTMLElement)
      .querySelector("dashboard-menu-online-preview")
      ?.reload();
  return html`<div
    class="customer-menu-editor"
    ?data-print=${print !== undefined}
    data-view=${online.view}
    @wt-change=${clearStyleGone}
    @customer-style-default-changed=${(event: CustomEvent<CustomerMenuStyleAppearance>) => {
      online.defaultStyleChanged(event.detail);
      reloadPreview(event);
    }}
    @customer-style-change=${(event: CustomEvent<CustomerStyleChange>) => {
      online.styleChanged(event.detail);
      if (event.detail.action === "edit") reloadPreview(event);
    }}
  >
    <div class="customer-menu-toolbar">
      ${online.modeControl()} ${print ? online.viewControl() : nothing}
      ${keyed(
        menuId,
        html`<dashboard-menu-customer-style-dialog
          .api=${api}
          .readApi=${readApi}
          .menuId=${menuId}
          .styleId=${online.draft?.styleId ?? null}
          .savedStyleId=${online.savedStyleId ?? null}
          .disabled=${!online.draft || online.pendingWrite !== undefined}
          .defaultLanguage=${defaultLanguage}
          .photos=${photos}
          .print=${online.draft?.print}
          .standaloneSet=${standaloneSet}
          .previewHref=${previewHref}
          .openPreview=${openPreview}
        ></dashboard-menu-customer-style-dialog>`,
      )}
    </div>
    ${print ? nothing : online.viewControl()}
    <div class="online-workspace" data-view=${online.view} ?data-print=${print !== undefined}>
      ${
        print
          ? renderMenuPrintEditor(
              print,
              menuId,
              online.printSections,
              online.pendingWrite !== undefined,
              (change) => online.editPrint(change),
              standaloneSet,
            )
          : online.settings(
              menuName,
              defaultLanguage,
              status,
              previewHref,
              openPreview,
              cloud,
              cloudFailure,
              retryCloud,
              () => {
                return Promise.all([
                  retryPublication?.(),
                  preview.value?.connectionFailed && preview.value.reload(),
                ]);
              },
            )
      }
      <dashboard-menu-online-preview
        ${ref(preview)}
        .api=${readApi}
        .menuId=${menuId}
        .status=${status}
        .defaultLanguage=${defaultLanguage}
        .previewHref=${previewHref}
        .openPreview=${openPreview}
        .photos=${photos}
        @customer-print-sections=${(event: CustomEvent<PrintSection[]>) => online.showPrintSections(event.detail)}
        .print=${print}
        .standaloneSet=${standaloneSet}
        .paperBounds=${print ? printBounds : undefined}
        .printAppearance=${online.draftAppearance}
        .waitingForSettings=${online.loading || (standaloneSet && !print)}
        .settingsConnectionFailed=${online.settingsConnectionFailed}
        .savedStyleId=${online.savedStyleId}
        .draftAppearance=${prepareMenuAppearance(WAITRON_DEFAULTS, online.draftAppearance)}
      ></dashboard-menu-online-preview>
    </div>
    ${online.actions(busy, status?.state !== "unpublished" && cloud?.status !== "unavailable")}
  </div>`;
}
