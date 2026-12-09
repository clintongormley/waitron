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

type Asked = { answer: ResumedSession } | { error: unknown };

interface Decision {
  note: pageSignIn.PageSignIn;
  before: readonly unknown[];
  asked?: Promise<Asked>;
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
  #decision?: Decision;
  #view: FirstReadView = "quiet";
  #stopStages = () => {};

  constructor(host: PageSignInHost) {
    this.#host = host;
  }

  save(person: { personId: string; displayName: string }): void {
    const timeoutSeconds = this.#host.timeoutSeconds();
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
    if (this.#decision === undefined || this.#moved(this.#decision.before))
      this.#decision = { note: this.#restoring, before: this.#host.moment() };
    return this.#decision;
  }

  /** The boot calls this once it has read the device's settings, so the box is asked beside the
   * device read; {@link finish} still judges the answer after the boot. */
  ask(): void {
    const decision = this.#restoring ? this.#decision : undefined;
    if (!decision || decision.asked || this.#moved(decision.before)) return;
    if (!idleEnded(decision.note, this.#host.timeoutSeconds()))
      decision.asked = this.#ask(decision);
  }

  /** Runs once the boot that {@link decide}d has finished; a newer boot's decision replaces it. */
  async finish(decision: Decision): Promise<void> {
    const { note, before } = decision;
    const host = this.#host;
    const moved = () => this.#moved(before);
    if (moved()) return;
    if (host.refused()) pageSignIn.clear();
    if (host.refused() || !host.answered()) return this.#end();
    if (idleEnded(note, host.timeoutSeconds())) return this.#endIdle(note);
    const asked = await (decision.asked ?? this.#ask(decision));
    if (moved() || !host.answered()) return;
    if ("error" in asked) {
      const { status, code } = (asked.error ?? {}) as { status?: unknown; code?: unknown };
      if (status === 401 || status === 409 || code === "device.unauthorized") pageSignIn.clear();
      return this.#end();
    }
    if (idleEnded(note, host.timeoutSeconds())) return this.#endIdle(note);
    this.#over();
    host.signIn(asked.answer);
  }

  #ask({ note }: Decision): Promise<Asked> {
    return this.#host
      .api()
      .resume(note.personId)
      .then(
        (answer) => ({ answer }),
        (error: unknown) => ({ error }),
      );
  }

  #moved(before: readonly unknown[]): boolean {
    return this.#host.moment().some((value, index) => value !== before[index]);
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
      // The app has dropped the loading view: the page is gone, or a sign-in or sign-out took over.
      cancel: () => this.#over(),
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

  /** The idle sign-out fell due while the page was gone: end the box's session as it would have. */
  #endIdle(note: pageSignIn.PageSignIn): void {
    pageSignIn.clear();
    void this.#host
      .api()
      .logout({ personId: note.personId })
      .catch(() => undefined);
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
