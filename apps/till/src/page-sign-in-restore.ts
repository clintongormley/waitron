import type { SessionPerson } from "./api/client.js";
import type { DeviceSessionApi, ResumedSession } from "./api/device-session-api.js";
import { startFirstRead, type FirstReadView } from "./state/first-read.js";
import * as pageSignIn from "./state/page-sign-in.js";

/** The sign-in loading view's controls, as a PIN sign-in's read hands them to the app. */
export interface SignInRead {
  cancel: () => void;
  retry: () => void;
  displayName: string;
}

export interface PageSignInHost {
  api(): Pick<DeviceSessionApi, "resume" | "logout">;
  /** Anything a late answer must not outlive: the api, the boot, a sign-in, a sign-out, the page. */
  moment(): readonly unknown[];
  setPerson(person: SessionPerson | null): void;
  show(view: FirstReadView | undefined, read?: SignInRead): void;
  /** After boot: nobody signs in here (the join screen, the device chooser, a kitchen display). */
  refused(): boolean;
  /** After boot: it read the till and the device, and the page is still shown. */
  answered(): boolean;
  reboot(): void;
  signIn(detail: ResumedSession): void;
  /** The idle sign-out's time while someone is signed in; `undefined` while nobody is. */
  idleBy(): number | null | undefined;
}

interface Decision {
  note: pageSignIn.PageSignIn;
  expired: boolean;
  before: readonly unknown[];
}

/** Brings the person this tab noted back in after a reload, once the box confirms them. */
export class PageSignInRestore {
  readonly #host: PageSignInHost;

  constructor(host: PageSignInHost) {
    this.#host = host;
  }

  save(person: { personId: string; displayName: string }, timeoutSeconds: number | null): void {
    const idleBy = timeoutSeconds === null ? null : Date.now() + timeoutSeconds * 1000;
    pageSignIn.save({ personId: person.personId, displayName: person.displayName, idleBy });
  }

  /** Wire to `visibilitychange` and `pagehide`: hidden comes before a phone discards the tab. */
  stamp(): void {
    if (document.visibilityState !== "hidden") return;
    const idleBy = this.#host.idleBy();
    if (idleBy !== undefined) pageSignIn.stampIdleBy(idleBy);
  }

  clear(): void {
    pageSignIn.clear();
  }

  /**
   * With `restoring`, nobody signed in and no sign-in under way, reads the note for the boot that has
   * just started and draws the loading view while that boot may sign its person back in.
   */
  decide(restoring: boolean): Decision | undefined {
    if (!restoring) return undefined;
    const note = pageSignIn.read();
    const expired = note?.idleBy != null && Date.now() >= note.idleBy;
    if (note === undefined || expired) this.#host.show(undefined);
    else this.#host.show("quiet", { cancel() {}, retry() {}, displayName: note.displayName });
    return note === undefined ? undefined : { note, expired, before: this.#host.moment() };
  }

  /** Runs once the boot that {@link decide}d has finished; a newer boot's decision replaces it. */
  async finish({ note, expired, before }: Decision): Promise<void> {
    const host = this.#host;
    const stale = () => host.moment().some((value, index) => value !== before[index]);
    if (stale()) return;
    if (expired) {
      pageSignIn.clear();
      host.setPerson({ personId: note.personId });
      void host
        .api()
        .logout()
        .catch(() => undefined);
      host.setPerson(null);
      return;
    }
    if (host.refused() || !host.answered()) {
      if (host.refused()) pageSignIn.clear();
      host.show(undefined);
      return;
    }
    host.setPerson({ personId: note.personId });
    const api = host.api();
    let view: FirstReadView = "quiet";
    const read: SignInRead = {
      cancel: () => attempt.cancel(),
      retry: () => {
        if (view === "unreachable") host.reboot();
      },
      displayName: note.displayName,
    };
    const attempt = startFirstRead(
      () => api.resume(note.personId),
      (stage) => {
        if (stale()) return;
        view = stage;
        host.show(stage, read);
      },
    );
    host.show(view, read);
    let answer: ResumedSession;
    try {
      answer = await attempt.result;
    } catch (error) {
      if (stale()) return;
      const { status, code } = (error ?? {}) as { status?: unknown; code?: unknown };
      if (status === 401 || status === 409 || code === "device.unauthorized") pageSignIn.clear();
      host.setPerson(null);
      host.show(undefined);
      return;
    }
    if (!stale()) host.signIn(answer);
  }
}
