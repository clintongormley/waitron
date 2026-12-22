import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { failedReadPanel, firstReadNoticeStyles } from "../widgets/first-read-notice.js";
import { PHONE_WIDTH } from "../widgets/chooser-styles.js";
import { unsafeCSS, LitElement, type TemplateResult, css, html } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { trackDialog } from "../widgets/track-dialog.js";
import { signInMenu } from "../widgets/till-shell-menus.js";
import { signInHeaderStyles } from "../widgets/screen-menu-icon.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import {
  formMessage,
  formMessageStyles,
  baseStyles,
  menuSheetSectionHeadingStyles,
  ThemeChoiceController,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-dialog.js";
import { setDevDeviceId } from "../api/dev-device.js";
import { currentLocale, t } from "../i18n/t.js";
import { deviceKindLabel } from "../i18n/device-label.js";
import "./till-enrol-screen.js";
import type { TillApi } from "../api/client.js";
import type { DevDeviceList } from "../api/device-session-api.js";

@customElement("till-device-chooser")
export class TillDeviceChooser extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    firstReadNoticeStyles,
    FirstListRead.styles,
    signInHeaderStyles,
    css`
      :host {
        display: block;
      }

      .screen {
        box-sizing: content-box;
        inline-size: auto;
        padding-inline: var(--wt-space-4);
        display: flex;
        flex-direction: column;
      }

      @media ${unsafeCSS(PHONE_WIDTH)} {
        .screen {
          margin-inline: calc(-1 * var(--wt-page-padding, 0px));
        }
      }

      .names-bar {
        margin-block-start: var(--wt-space-3);
      }

      .heading {
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }

      h2 {
        ${menuSheetSectionHeadingStyles}
        padding-block-end: var(--wt-space-2);
        padding-inline: 0;
      }

      ul {
        margin-block: 0;
        padding: 0;
        list-style: none;
        background: var(--wt-color-surface);
        border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
        overflow-wrap: anywhere;
      }

      .setup {
        container-type: inline-size;
        --wt-action-font-size: var(--wt-font-size-till-action);
        padding-block: var(--wt-space-5);
      }

      @container (width < 320px) {
        [data-setup-new] {
          --wt-button-padding-inline: var(--wt-space-2);
        }
      }

      wt-dialog {
        --wt-dialog-max-width: min(96vw, var(--wt-till-chooser-dialog-width));
      }

      .dialog-enrol {
        width: var(--wt-till-chooser-width);
        max-width: 100%;
        --till-enrol-max-width: var(--wt-till-chooser-width);
      }
    `,
  ];

  @property({ attribute: false }) api!: TillApi;
  @property({ attribute: false }) venueDisplayName = "";

  /** Injectable so a test can assert the navigation without navigating the runner. */
  @property({ attribute: false }) navigate: (url: string) => void = (url) => location.assign(url);

  @property({ attribute: false }) pickedLocale?: () => string | undefined;
  @property({ attribute: false }) list?: DevDeviceList;
  @state() private loadFailed = false;
  @state() private useFailed = false;
  readonly #reading = new FirstListRead(this, () => !this.list && !this.loadFailed, {
    locale: currentLocale,
  });
  @state() private settingUp = false;

  constructor() {
    super();
    new LocaleChangeController(this);
    new ThemeChoiceController(this);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.list === undefined) void this.#load();
  }

  async #load(): Promise<void> {
    this.loadFailed = false;
    try {
      this.list = await this.api.getDevDevices();
    } catch {
      this.loadFailed = true;
    }
  }

  async #use(id: string, kind?: string): Promise<void> {
    try {
      setDevDeviceId(id, kind !== "kds_station" ? this.pickedLocale?.() : undefined);
      this.navigate("/app/");
    } catch {
      if (this.settingUp) {
        this.settingUp = false;
        this.list = undefined;
        await this.#load();
      }
      this.useFailed = true;
      await this.updateComplete;
      this.renderRoot.querySelector(".form-message")?.scrollIntoView({ block: "nearest" });
    }
  }

  #onEnrolled(event: Event): void {
    event.stopPropagation();
    const { deviceId } = (event as CustomEvent<{ deviceId: string }>).detail;
    void this.#use(deviceId);
  }

  override render(): TemplateResult {
    return html`
      <div class="screen">
        <header class="names-bar">
          <h1 class="heading">${t("device.chooser.title")}</h1>
          ${signInMenu(this, this.api)}
        </header>
        ${this.#body()}
      </div>
    `;
  }

  #body(): TemplateResult {
    if (this.loadFailed) {
      return failedReadPanel(t("boot.error"), () => this.#load());
    }
    if (this.list === undefined) {
      return html`<div role="status" aria-label=${t("login.loading")}>
        ${this.#reading.render()}
      </div>`;
    }
    return html`${this.#devicesSection(this.list)}
    ${formMessage(this.useFailed ? t("boot.error") : "")} ${this.#setupSection()}`;
  }

  #devicesSection({ devices }: DevDeviceList) {
    if (!devices.length) return emptyReadMessage(t("device.chooser.empty"));
    const kinds = new Set(["pos", "kds_station", ...devices.map((device) => device.kind)]);
    return [...kinds].map((kind) => {
      const group = devices.filter((device) => device.kind === kind);
      if (!group.length) return null;
      return html`<section>
        <h2>${deviceKindLabel(kind)}</h2>
        <ul class="roster names">
          ${group.map(
            ({ id, label }) =>
              html`<li>
                <wt-menu-row
                  action
                  chevron
                  divider
                  data-use=${id}
                  label=${label}
                  @click=${() => void this.#use(id, kind)}
                ></wt-menu-row>
              </li>`,
          )}
        </ul>
      </section>`;
    });
  }

  #setupSection(): TemplateResult {
    return html`
      <section class="setup">
        <wt-button
          data-setup-new
          icon="plus"
          variant="secondary"
          @click=${() => (this.settingUp = true)}
        >
          ${t("device.chooser.pair")}
        </wt-button>
      </section>
      ${
        this.settingUp
          ? html`<wt-dialog
              ${trackDialog()}
              .open=${true}
              aria-label=${t("device.chooser.pair")}
              @wt-close=${() => (this.settingUp = false)}
            >
              <till-enrol-screen
                class="dialog-enrol"
                .api=${this.api}
                .venueDisplayName=${this.venueDisplayName}
                @enrolled=${(e: Event) => this.#onEnrolled(e)}
              >
                <wt-button
                  slot="actions-before"
                  data-setup-cancel
                  variant="secondary"
                  @click=${() => (this.settingUp = false)}
                >
                  ${t("action.cancel")}
                </wt-button>
              </till-enrol-screen>
            </wt-dialog>`
          : html``
      }
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-device-chooser": TillDeviceChooser;
  }
}
