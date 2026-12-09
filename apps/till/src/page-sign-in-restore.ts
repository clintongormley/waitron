import type { SessionPerson } from "./api/client.js";
import type { DeviceSessionApi, ResumedSession } from "./api/device-session-api.js";
import { watchFirstRead, type FirstReadView } from "./state/first-read.js";
import * as pageSignIn from "./state/page-sign-in.js";

/** The sign-in loading view's controls, as a PIN sign-in's read hands them to the app. */
export interface SignInRead {
  cancel: () => void;
  retry: () => void;
  displayName: string;
}

export interface PageSignInHost {
  api(): Pick<DeviceSessionApi, "resume" | "logout">;
  /** Anything a late answer must not outlive: the api, the boot, a sign-in, a sign-out. */
  moment(): readonly unknown[];
  /** The person the client names on requests; given `to`, names `to` instead. */
  person(to?: SessionPerson | null): SessionPerson | null;
  show(view: FirstReadView | undefined, read?: SignInRead): void;
  /** After boot: nobody signs in here (the join screen, the device chooser, a kitchen display). */
  refused(): boolean;
  /** After boot: this boot read the till and the device, and the page is still shown. */
  answered(): boolean;
  reboot(): void;
  signIn(detail: ResumedSession): void;
  /** The running idle timer's time while someone is signed in; `undefined` while nobody is. */
  idleBy(): number | null | undefined;
  /** The device's idle sign-out period; `null` for a device with none. */
  timeoutSeconds(): number | null;
}

interface Decision {
  note: pageSignIn.PageSignIn;
  before: readonly unknown[];
  turn: number;
}

const idlePassed = (note: pageSignIn.PageSignIn) =>
  note.idleBy !== null && Date.now() >= note.idleBy;

/** Judged by the device's idle sign-out as it is now: a note with no time had none to keep. */
const idleEnded = (note: pageSignIn.PageSignIn, timeoutSeconds: number | null) =>
  timeoutSeconds !== null && (note.idleBy === null || idlePassed(note));

/** Brings the person this tab noted back in after a reload, once the box confirms them. */
export class PageSignInRestore {
  readonly #host: PageSignInHost;
  /** `undefined` until the first render reads the note; `null` once the restore has ended. */
  #restoring: pageSignIn.PageSignIn | null | undefined;
  #turn = 0;
  #view: FirstReadView = "quiet";
  #stopStages = () => {};

  constructor(host: PageSignInHost) {
    this.#host = host;
  }

  save(person: { personId: string; displayName: string }, timeoutSeconds: number | null): void {
    const idleBy = timeoutSeconds === null ? null : Date.now() + timeoutSeconds * 1000;
    pageSignIn.save({ personId: person.personId, displayName: person.displayName, idleBy });
  }

  /** Wire to `visibilitychange`: a page turns hidden before a reload or a phone discarding it. */
  stamp(): void {
    if (document.visibilityState !== "hidden") return;
    const idleBy = this.#host.idleBy();
    if (idleBy === undefined) return;
    if (idleBy !== null) pageSignIn.stampIdleBy(idleBy);
    else if (this.#host.timeoutSeconds() === null) pageSignIn.stampIdleBy(null);
  }

  clear(): void {
    pageSignIn.clear();
  }

  /**
   * With `restoring` (nobody signed in, no sign-in under way), and only until the restore has ended,
   * hands the boot that has just started the note to restore. The first call reads the note once
   * for the page, and draws the loading view, its stages running from then on.
   */
  decide(restoring: boolean): Decision | undefined {
    if (!restoring) return undefined;
    if (this.#restoring === undefined) this.#restoring = this.#begin();
    if (this.#restoring === null) return undefined;
    return { note: this.#restoring, before: this.#host.moment(), turn: this.#turn };
  }

  /** Runs once the boot that {@link decide}d has finished; a newer boot's decision replaces it. */
  async finish({ note, before, turn }: Decision): Promise<void> {
    const host = this.#host;
    const stale = () =>
      turn !== this.#turn || host.moment().some((value, index) => value !== before[index]);
    if (stale()) return;
    if (idleEnded(note, host.timeoutSeconds())) return this.#endIdle(note);
    if (host.refused() || !host.answered()) {
      if (host.refused()) pageSignIn.clear();
      return this.#end();
    }
    const named = { personId: note.personId };
    host.person(named);
    const release = () => {
      if (host.person() === named) host.person(null);
    };
    let answer: ResumedSession;
    try {
      answer = await host.api().resume(note.personId);
    } catch (error) {
      release();
      if (stale()) return;
      const { status, code } = (error ?? {}) as { status?: unknown; code?: unknown };
      if (status === 401 || status === 409 || code === "device.unauthorized") pageSignIn.clear();
      return this.#end();
    }
    if (stale()) return release();
    if (idleEnded(note, host.timeoutSeconds())) {
      release();
      return this.#endIdle(note);
    }
    this.#over();
    host.signIn(answer);
  }

  #begin(): pageSignIn.PageSignIn | null {
    let note = pageSignIn.read();
    if (note !== undefined && !pageSignIn.reloaded()) {
      pageSignIn.clear();
      note = undefined;
    }
    if (note === undefined) {
      this.#end();
      return null;
    }
    if (idlePassed(note)) this.#host.show(undefined);
    else this.#startStages(note.displayName);
    return note;
  }

  #startStages(displayName: string): void {
    this.#stopStages();
    const read: SignInRead = {
      cancel: () => this.#cancel(),
      retry: () => this.#retry(),
      displayName,
    };
    this.#view = "quiet";
    this.#host.show("quiet", read);
    this.#stopStages = watchFirstRead((stage) => {
      this.#view = stage;
      this.#host.show(stage, read);
    });
  }

  #retry(): void {
    if (this.#view !== "unreachable" || !this.#restoring) return;
    this.#startStages(this.#restoring.displayName);
    this.#host.reboot();
  }

  /** The app has dropped the loading view: the page is gone, or a sign-in or sign-out took over. */
  #cancel(): void {
    this.#turn++;
    this.#over();
  }

  /** The idle sign-out fell due while the page was gone: end the box's session as it would have. */
  #endIdle(note: pageSignIn.PageSignIn): void {
    pageSignIn.clear();
    const named = { personId: note.personId };
    this.#host.person(named);
    void this.#host
      .api()
      .logout()
      .catch(() => undefined);
    if (this.#host.person() === named) this.#host.person(null);
    this.#end();
  }

  #end(): void {
    this.#over();
    this.#host.show(undefined);
  }

  #over(): void {
    this.#stopStages();
    this.#stopStages = () => {};
    this.#restoring = null;
  }
}
