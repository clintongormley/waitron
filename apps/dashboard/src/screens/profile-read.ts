import { html, nothing, type LitElement } from "lit";
import { isUnreachableReadError } from "@waitron/dashboard-kit";
import type { OwnProfile } from "../api/account-api.js";
import type { DashboardApi } from "../api/client.js";
import { t } from "../i18n/t.js";
import { DashboardQueries } from "../api/query-controller.js";
import { dashboardReadNotice } from "../widgets/dashboard-read-notice.js";
import { FirstListRead } from "../widgets/first-list-read.js";

export class ProfileRead {
  readonly #queries: DashboardQueries;
  readonly #loading: FirstListRead;

  constructor(
    host: LitElement,
    api: () => DashboardApi,
    private readonly hasProfile: () => boolean,
    private readonly profile: (value: OwnProfile) => void,
    private readonly google: (value: Awaited<ReturnType<DashboardApi["getGoogleConfig"]>>) => void,
  ) {
    this.#queries = new DashboardQueries(host, api, () => host.requestUpdate());
    this.#loading = new FirstListRead(host, () => this.#pending);
  }

  get #pending() {
    return !this.hasProfile() && !this.#queries.failing("getProfile");
  }

  async load(retry = false): Promise<OwnProfile | undefined> {
    let applied: OwnProfile | undefined;
    const reads = [];
    if (!retry || this.#queries.failing("getProfile")) {
      reads.push(
        this.#queries.watch("getProfile", [], (value) => {
          this.profile(value);
          applied = value;
        }),
      );
    }
    if (!retry || this.#queries.failing("getGoogleConfig")) {
      reads.push(this.#queries.watch("getGoogleConfig", [], this.google));
    }
    await Promise.allSettled(reads);
    return applied;
  }

  render() {
    const google = this.#queries.failure("getGoogleConfig");
    const profile = this.#queries.failure("getProfile");
    const showGoogle = !profile || isUnreachableReadError(google?.error);
    const failure = showGoogle ? google : profile;
    const subject = showGoogle ? t("profile.google_load_failed") : t("profile.load_failed");
    return html`${failure ? dashboardReadNotice(failure.error, () => this.load(true), subject) : nothing}
    ${this.#pending ? this.#loading.render("loading", !failure) : nothing}`;
  }
}
