import type { ServerEntry } from "../api/server-router.js";
import { resolveActiveLocale } from "@waitron/shared";
import { setContentLanguages } from "@waitron/ui";
import type { TillApi } from "../api/client.js";
import { clearDeviceLocale, readDeviceLocale } from "../api/dev-device.js";
import { setLocale } from "../i18n/t.js";
import type { DeviceKind } from "../layout.js";
import type { SplitRefusal } from "../screens/till-table-order-screen.js";
import { counterError } from "./refusal-errors.js";
import type { TableBillNavigationHost } from "./till-table-bill-navigation.js";

interface LanguageHost {
  device: { api(): TillApi; deviceId(): string | undefined; deviceMode(): boolean };
  opening: Pick<TableBillNavigationHost, "isConnected" | "operatorSession" | "setErrorKey">;
  operatorName(): string;
  loginPending(): boolean;
  devTab(): boolean;
  locked(): boolean;
  clearPinHandover(): void;
  splitRefusal(): SplitRefusal | null;
  dropSplitRefusalForLanguage(asked: SplitRefusal | null): void;
}

export class TillLanguages {
  constructor(private readonly host: LanguageHost) {}

  #venueLocale = "es-ES";
  #browserLocale?: string;
  #browserLocaleVenue?: string;
  #localeList?: Awaited<ReturnType<TillApi["getLocales"]>>["locales"];
  preLoginChoice?: string;
  /** Keys the lock screen: a language picked there draws it afresh, dropping a typed PIN, but one the
   * till puts back itself must not, or a sign-in still waiting for its answer is lost. */
  lockLanguagePicks = 0;
  venueLocaleReady = false;

  /** A stable field, so the shell's `loadLocales` property does not change on every render. */
  readonly loadLocales = () =>
    this.#localeList === undefined
      ? this.host.device
          .api()
          .getLocales()
          .then((r) => r.locales)
      : Promise.resolve(this.#localeList);

  #preLoginLocale(): string {
    if (!this.venueLocaleReady)
      return this.#browserLocale ?? this.#browserLocaleVenue ?? this.#venueLocale;
    if (this.host.device.deviceMode())
      return this.#storedDisplayLanguage() ?? this.#unchosenLocale();
    return this.#unchosenLocale();
  }

  #unchosenLocale(): string {
    return this.#browserLocaleVenue === this.#venueLocale
      ? (this.#browserLocale ?? this.#venueLocale)
      : this.#venueLocale;
  }

  /** A kitchen display has no session to save a language to, so it keeps its pick itself. */
  #displayLanguageKey(): string | null {
    const id = this.host.device.deviceId();
    return id === undefined ? null : `waitron.kitchenDisplayLanguage.${id}`;
  }

  #storedDisplayLanguage(): string | undefined {
    const key = this.#displayLanguageKey();
    if (key === null) return undefined;
    try {
      const code = localStorage.getItem(key);
      return this.#localeList?.find((each) => each.code === code)?.code;
    } catch {
      return undefined;
    }
  }

  #saveDisplayLanguage(code: string): void {
    const key = this.#displayLanguageKey();
    if (key === null) return;
    try {
      localStorage.setItem(key, code);
    } catch {
      /* Site data may be blocked; the pick then lasts until reload. */
    }
  }

  // A late getLocales or getTill reply must respect a login or a lock-screen pick.
  #applyDefault(): void {
    const { operatorName, loginPending } = this.host;
    if (operatorName() === "" && !loginPending() && this.preLoginChoice === undefined)
      this.showPreLogin();
  }

  readLocales(overtaken: () => boolean): void {
    this.#browserLocale = undefined;
    this.#browserLocaleVenue = undefined;
    this.#localeList = undefined;
    this.venueLocaleReady = false;
    void this.host.device
      .api()
      .getLocales()
      .then(({ locales, loginDefault, venueDefault }) => {
        if (overtaken()) return;
        this.#browserLocale = loginDefault;
        this.#browserLocaleVenue = venueDefault;
        this.#localeList = locales;
        this.#applyDefault();
      })
      .catch(() => undefined);
  }

  setVenue(locale: string): void {
    this.#venueLocale = locale;
    this.venueLocaleReady = true;
    this.#applyDefault();
  }

  restoreDevice(kind: DeviceKind | undefined): void {
    if (this.host.devTab()) {
      if (kind === "kds_station") clearDeviceLocale();
      else if (!this.host.operatorName() && !this.host.loginPending() && !this.preLoginChoice) {
        const picked = readDeviceLocale();
        if (picked) {
          this.preLoginChoice = picked;
          setLocale(picked);
        }
      }
    }
  }

  signIn(locale: string | null | undefined): void {
    if (this.host.devTab()) clearDeviceLocale();
    setLocale(resolveActiveLocale(locale, this.preLoginChoice ?? this.#unchosenLocale()));
    this.preLoginChoice = undefined;
  }

  clearChoice(): void {
    this.preLoginChoice = undefined;
  }

  showPreLogin(): void {
    setLocale(this.#preLoginLocale());
  }

  async onLocaleSelected(event: CustomEvent<{ code: string }>): Promise<void> {
    const { code } = event.detail;
    if (this.host.locked() || this.host.device.deviceMode()) {
      this.host.clearPinHandover();
      if (this.host.operatorName() === "") this.preLoginChoice = code;
      if (this.host.device.deviceMode()) this.#saveDisplayLanguage(code);
      this.lockLanguagePicks += 1;
      setLocale(code);
      return;
    }
    this.host.opening.setErrorKey(undefined);
    const refusalAsked = this.host.splitRefusal();
    const session = this.host.opening.operatorSession();
    try {
      await this.host.device.api().putLocale(code);
      // The preference is saved. A detached till must leave the shared locale alone.
      if (!this.host.opening.isConnected()) return;
      if (session === this.host.opening.operatorSession())
        this.host.dropSplitRefusalForLanguage(refusalAsked);
      setLocale(code);
    } catch (error) {
      this.host.opening.setErrorKey(counterError(error, "locale.save_failed"));
    }
  }

  #contentLanguageGeneration = 0;
  #contentLanguageTimer?: ReturnType<typeof setTimeout>;

  async refreshContentLanguages(
    generation: number,
    setServers: (servers: ServerEntry[]) => void,
  ): Promise<void> {
    try {
      const config = await this.host.device.api().getContentLanguages();
      if (this.host.opening.isConnected() && generation === this.#contentLanguageGeneration) {
        setContentLanguages(config);
        if (Array.isArray(config.servers)) setServers(config.servers);
      }
    } finally {
      if (this.host.opening.isConnected() && generation === this.#contentLanguageGeneration) {
        this.#contentLanguageTimer = setTimeout(() => {
          void this.refreshContentLanguages(generation, setServers).catch(() => undefined);
        }, 60_000);
      }
    }
  }

  stopContent(): void {
    this.#contentLanguageGeneration++;
    clearTimeout(this.#contentLanguageTimer);
  }

  resetContent(): number {
    clearTimeout(this.#contentLanguageTimer);
    return ++this.#contentLanguageGeneration;
  }
}
