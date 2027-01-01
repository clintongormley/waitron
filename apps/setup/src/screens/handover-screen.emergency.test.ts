import { EMPTY_REQUIRED } from "@waitron/ui";
import { handoverEu } from "../i18n/strings/handover-eu.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { LitElement } from "lit";
import { encodeMasterKeyCode, formatDuration } from "@waitron/shared";
import { MASTER_KEY_FIELD_WORDS } from "@waitron/recovery-pack/src/i18n/master-key-field.js";
import { SetupApi, type DriveBackupFile } from "../api/client.js";
import { invalidFieldsMessage, format, setLocale, t } from "../i18n/t.js";
import { handoverGl } from "../i18n/strings/handover-gl.js";
import { handoverEs } from "../i18n/strings/handover.js";
import {
  DRIVE_BACKUP,
  OLDER_DRIVE_BACKUP,
  chooseDriveFile,
  cleanupWidgets,
  driveChoice,
  driveListAnswer,
  mountWidget,
} from "../widgets/test-helpers.js";
import type { SetupDriveBackups } from "../widgets/drive-backups.js";
import { SetupHandoverScreen } from "./handover-screen.js";

const MAIN = "https://box-aaaa.waitron.local";
const signIn = { email: "owner@example.com", password: "correct horse", totp: "123456" };
const OLDER_MASTER_KEY = encodeMasterKeyCode(new Uint8Array(16).fill(5));
const WRONG_MASTER_KEY = encodeMasterKeyCode(new Uint8Array(16).fill(9));
const OLDER_KEY_NAME = "2026-10-02 · RW7M";
const saved = {
  operationId: "emergency-one",
  reason: "The old box has failed",
  declaredAtMs: 1792147200000,
};
const copyTimeZone = "Pacific/Auckland";
const copyJoined = (locale: string) =>
  locale === "es-ES" ? "20 sep 2026 00:00 GMT+12" : "20 Sep 2026 00:00 GMT+12";
const preview = {
  timeZone: copyTimeZone,
  sourceNodeId: "old",
  destinationNodeId: "new",
  sourceServersUrl: "https://main.example/servers",
  copy: {
    source: "followed-copy",
    sourceId: "c".repeat(64),
    identifier: "a".repeat(64),
    lastChangeAtMs: null,
  },
  joinedAtMs: 1789819200000,
  operation: null,
};
const failedAutomaticCopy = ["handover.copy_damaged"];
const heldActivityMs = 1790078400000;
// A zone the browser running this test is not in, so passing the device's zone fails.
const venueZone =
  Intl.DateTimeFormat().resolvedOptions().timeZone === "Europe/Madrid"
    ? "Atlantic/Canary"
    : "Europe/Madrid";
const status = {
  operationId: saved.operationId,
  role: "destination",
  scenario: "emergency",
  state: "emergency_declared",
  sourceNodeId: "old",
  destinationNodeId: "new",
  waitingReason: null,
  timeZone: venueZone,
};
const binding = {
  module: "fiscal-verifactu",
  action: "promote",
  eventId: saved.operationId,
  sourceId: "old",
  targetNodeId: "new",
};
const selectedInput = {
  allocation: {
    installationIdentity: "0CSQW",
    series: [
      { code: "A-0CSQW", purpose: "standard" },
      { code: "FF-0CSQW", purpose: "full" },
      { code: "R-0CSQW", purpose: "corrective" },
    ],
  },
};
const q = <T extends HTMLElement>(el: HTMLElement, selector: string) =>
  el.shadowRoot!.querySelector<T>(selector)!;
/** The form's one message: drawn by the page itself on Preparing and Ready, else by its button row. */
const actions = (el: SetupHandoverScreen) =>
  (
    el.shadowRoot!.querySelector(".form-message") ??
    q(el, "wt-form-actions")?.shadowRoot!.querySelector("[data-error]")
  )?.textContent ?? "";
async function edit(el: LitElement, name: string, value: string) {
  const field = q<LitElement>(el, `[name="${name}"]`);
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    "input,textarea",
  )!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
}
/** Requests the mounted page's clock step has sent. */
let clockRequests = 0;
async function mount(
  options: {
    saved?: boolean;
    lostAnswer?: boolean;
    expired?: boolean;
    refusal?: string;
    activationMismatch?: boolean;
    activationFiscalMismatch?: boolean;
    activationExpired?: boolean;
    /** The first this many starts are refused for a clock reading that is too old. */
    activationStale?: number;
    statusUnavailable?: boolean;
    lostBeforeWrite?: boolean;
    changeBeforeDeclare?: boolean;
    backupRefusal?: string;
    backupRefusalReason?: string;
    /** The refused field `backupRefusal` names, as the box's request check does. */
    backupRefusalField?: string;
    /** The chosen backup was made under an older master key, so only OLDER_MASTER_KEY opens it. */
    olderBackup?: boolean;
    /** The backup files on the spare's USB drives, newest first; the two fakes by default. */
    driveFiles?: DriveBackupFile[];
    /** Every drive list read is refused with this code. */
    driveRefusal?: string;
    /** Each drive list read waits for what this returns before it is answered. */
    driveGate?: () => Promise<void>;
    theme?: "light" | "dark";
    /** The spare still holds its joining copy; takes answer these in turn, the last repeating. */
    held?: boolean;
    takes?: string[];
    /** Each take waits for this before answering. */
    takeGate?: Promise<void>;
    /** Each preview sent after a take waits for this before answering. */
    previewGate?: Promise<void>;
    /** Each preview sent with a passkey answer waits for this before answering. */
    passkeyPreviewGate?: Promise<void>;
    joinedAtMs?: null;
    /** After a refused take the old process answers one more preview before it goes down. */
    lateRestart?: boolean;
    /** The signed-in person was enrolled after joining: only a followed copy knows them. */
    unknownToHeld?: boolean;
    /** A backup chosen earlier is already placed. */
    backupPlaced?: boolean;
    /**
     * Once a take, a backup choice or a declaration has been sent, previews answer these in turn: an
     * error code, `lost` (no answer), `unplaced` (a chosen backup not yet in place), `declared` (a
     * declaration saved elsewhere) or `ok`.
     */
    later?: string[];
    /** The first declaration answers this refusal, having been recorded or not. */
    declareRefusal?: { code: string; recorded: boolean };
    /** Every clock-step request is refused with this code. */
    preparationRefusal?: string;
    /** The preview names a controlled handover already under way. */
    controlledOperation?: boolean;
    /** The state progress reads report. */
    statusState?: string;
    /** The first preview gets no answer. */
    firstPreviewLost?: boolean;
    pageUrl?: string;
    /** What `GET /api/node/main` answers; a string mounts without waiting for the first step. */
    mainUrl?: string | null;
    /** How long `GET /api/node/main` says the spare has found the main box silent. */
    silentForMs?: number | null;
    /** Mounts on the page that explains the switch, without pressing Start switching. */
    explanation?: boolean;
    /** Replaces the answer to `GET /api/node/main`. */
    mainRead?: () => Promise<Response>;
    /** How `${MAIN}/api/node` answers the page's own check, by call from 0. */
    mainAnswers?: (call: number) => Promise<Response>;
    /** The spare's passkey challenges and proof cookie, kept across mounts like a reload. */
    proof?: SwitchProof;
    /** The clock comparison has no internet time, so the person confirms the time. */
    noInternetTime?: boolean;
    /** How many clock comparisons, from the first, find no second clock. */
    secondClockMissing?: number;
    /** Each passkey challenge waits for what this returns before answering. */
    challengeGate?: () => Promise<void>;
    /** The passkey site name and box address the challenge names, else this page's host. */
    challengeSite?: { rpId: string; origin: string };
    /** The challenge request is refused with this error body. */
    challengeRefusal?: unknown;
    /** The proof lapses as the first select arrives. */
    proofLapsesAtSelect?: boolean;
    /** The proof lapses once a take has answered taken. */
    proofLapsesAtTaken?: boolean;
    /** The proof lapses as the first start arrives. */
    proofLapsesAtActivate?: boolean;
    /** Each clock-step request waits for what this returns before it is answered. */
    preparationGate?: () => Promise<void>;
    /** Each backup choice waits for what this returns before its sign-in is checked. */
    backupGate?: () => Promise<void>;
    /** When the main box's latest copy last changed; otherwise it has no dated activity. */
    followedChangeAtMs?: number;
    /**
     * Activation answers that this box had already taken over, with no restart, and progress cannot
     * be read after it.
     */
    alreadyActivated?: boolean;
    /** Each start waits for this before answering. */
    activateGate?: Promise<void>;
    /** Once started, each progress read waits for this before answering, as while the box restarts. */
    activatedReadGate?: Promise<void>;
  } = {},
) {
  const posts: { path: string; body: Record<string, unknown> }[] = [];
  /** The sign-in each drive list read carried, kept apart from the copy steps in `posts`. */
  const driveReads: Record<string, unknown>[] = [];
  clockRequests = 0;
  const probes: (RequestInit | undefined)[] = [];
  let recorded = options.saved ?? false;
  let activated = false;
  let rejected = false;
  let attemptedActivation = false;
  let copyChanged = false;
  let backupSelected = options.backupPlaced ?? false;
  let followedPlaced = !options.held;
  let restartsLeft = 0;
  let answersBeforeRestart = 0;
  let takes = 0;
  let sent = false;
  let previewLost = false;
  let proofLapsed = false;
  let proofLapsedAtActivate = false;
  let secondClockMissing = options.secondClockMissing ?? 0;
  const later = [...(options.later ?? [])];
  const api = new SetupApi("", async (input, init) => {
    const path = String(input);
    if (path === "/api/node/main")
      return (
        options.mainRead?.() ??
        new Response(
          JSON.stringify({
            mainUrl: options.mainUrl ?? null,
            ...(options.silentForMs === undefined ? {} : { silentForMs: options.silentForMs }),
          }),
        )
      );
    if (path === `${MAIN}/api/node`) {
      probes.push(init);
      return options.mainAnswers!(probes.length - 1);
    }
    const proof = options.proof;
    if (proof && path.endsWith("/emergency/passkey-challenge")) {
      await options.challengeGate?.();
      if (options.challengeRefusal !== undefined)
        return new Response(JSON.stringify(options.challengeRefusal), { status: 500 });
      const challenge = `chal${String(proof.issued.size).padStart(4, "0")}`;
      proof.issued.set(challenge, Date.now());
      const site = options.challengeSite ?? { rpId: location.hostname, origin: location.origin };
      return new Response(
        JSON.stringify({ options: { challenge, rpId: site.rpId }, origin: site.origin }),
      );
    }
    if (
      init?.method === "GET" &&
      (options.statusUnavailable || (options.alreadyActivated && activated))
    )
      throw new TypeError("progress unavailable");
    if (init?.method === "GET" && activated && options.activatedReadGate)
      await options.activatedReadGate;
    if (init?.method === "GET")
      return new Response(
        JSON.stringify({
          body: {
            ...status,
            operationId: saved.operationId,
            state: activated ? "activated" : (options.statusState ?? status.state),
          },
        }),
      );
    const body = JSON.parse(init!.body as string) as Record<string, unknown>;
    if (path.endsWith("/emergency/drives")) {
      // A passkey sign-in already proved leans on its cookie and sends no sign-in at all.
      expect(Object.keys(body).filter((key) => key !== "signIn")).toEqual([]);
      driveReads.push(body);
      await options.driveGate?.();
      const refused = proof && switchSignIn(proof, path, body.signIn);
      if (refused) return refused;
      if (options.driveRefusal) return refusal(options.driveRefusal, 409);
      return new Response(
        JSON.stringify(driveListAnswer(options.driveFiles ?? [DRIVE_BACKUP, OLDER_DRIVE_BACKUP])),
      );
    }
    posts.push({ path, body });
    const take = path.endsWith("/emergency/followed")
      ? (options.takes ?? ["taken"])[Math.min(takes, (options.takes ?? ["taken"]).length - 1)]
      : undefined;
    if (
      proof &&
      options.proofLapsesAtSelect &&
      !proofLapsed &&
      (body.proposal as { action?: string } | undefined)?.action === "select"
    ) {
      proofLapsed = true;
      proof.cookie = false;
    }
    if (
      proof &&
      options.proofLapsesAtActivate &&
      !proofLapsedAtActivate &&
      path.endsWith("/activate")
    ) {
      proofLapsedAtActivate = true;
      proof.cookie = false;
    }
    if (path.endsWith("/preparation")) await options.preparationGate?.();
    if (path.endsWith("/emergency/backup")) await options.backupGate?.();
    if (
      path.endsWith("/emergency/preview") &&
      (body.signIn as { passkey?: unknown } | undefined)?.passkey !== undefined
    )
      await options.passkeyPreviewGate;
    const proofRefusal = proof && switchSignIn(proof, path, body.signIn, take);
    if (proofRefusal) return proofRefusal;
    if (path.endsWith("/emergency/backup")) {
      expect(new Headers(init!.headers).get("content-type")).toBe("application/json");
      expect(Object.keys(body.file as object)).toEqual(["drive", "path"]);
      if (options.backupRefusal) {
        return new Response(
          JSON.stringify({
            error: {
              code: options.backupRefusal,
              params: { reason: options.backupRefusalReason, field: options.backupRefusalField },
            },
          }),
          { status: 409 },
        );
      }
      // An older backup: the spare's own key does not open it, so the page must send its master key.
      if (options.olderBackup && body.masterKey !== OLDER_MASTER_KEY) {
        const keyParams = { keyName: OLDER_KEY_NAME, keyNumber: 1, masterKeyId: "older-key" };
        return new Response(
          JSON.stringify({
            error:
              body.masterKey === undefined
                ? { code: "handover.backup_needs_master_key", params: keyParams }
                : { code: "promotion.break_glass_invalid", params: keyParams },
          }),
          { status: body.masterKey === undefined ? 409 : 422 },
        );
      }
      sent = true;
      backupSelected = true;
      return new Response(JSON.stringify({ restarting: true }));
    }
    if (path.endsWith("/emergency/followed")) {
      // A copy already placed at the follower's position, or a chosen backup, answers taken.
      const answers = options.takes ?? ["taken"];
      const answer = answers[Math.min(takes++, answers.length - 1)]!;
      await options.takeGate;
      sent = true;
      if (answer === "lost") throw new TypeError("take answer lost");
      // The box restarts after every refusal that follows a stopped follower.
      if (answer.includes(".")) {
        if (options.lateRestart) answersBeforeRestart = 1;
        else restartsLeft = 2;
        return new Response(JSON.stringify({ error: { code: answer } }), { status: 409 });
      }
      if (answer === "restarting") restartsLeft = 2;
      if (answer === "restarting" || answer === "taken") followedPlaced = true;
      if (proof && options.proofLapsesAtTaken && answer === "taken") proof.cookie = false;
      return new Response(JSON.stringify({ state: answer }));
    }
    if (path.endsWith("/emergency/preview")) {
      if (sent) await options.previewGate;
      if (restartsLeft > 0) {
        restartsLeft -= 1;
        throw new TypeError("box restarting");
      }
      if (options.firstPreviewLost && !previewLost) {
        previewLost = true;
        throw new TypeError("preview answer lost");
      }
      if (answersBeforeRestart > 0 && --answersBeforeRestart === 0) restartsLeft = 2;
      const next = sent ? later.shift() : undefined;
      if (next === "lost") throw new TypeError("preview answer lost");
      if (next !== undefined && next.includes("."))
        return new Response(JSON.stringify({ error: { code: next } }), { status: 409 });
      if (options.unknownToHeld && !followedPlaced)
        return new Response(JSON.stringify({ error: { code: "password.invalid" } }), {
          status: 401,
        });
      if (options.activationMismatch && attemptedActivation)
        return new Response(JSON.stringify({ error: { code: "handover.copy_mismatch" } }), {
          status: 409,
        });
      if (options.refusal)
        return new Response(
          JSON.stringify({
            error: {
              code: options.refusal,
              params:
                options.refusal === "handover.controlled_unresolved"
                  ? { operationId: "controlled" }
                  : options.refusal === "handover.source_still_answering"
                    ? { sourceServersUrl: preview.sourceServersUrl }
                    : {},
            },
          }),
          { status: 409 },
        );
      return new Response(
        JSON.stringify({
          ...preview,
          ...(options.joinedAtMs === null ? { joinedAtMs: null } : {}),
          copy: {
            ...(followedPlaced
              ? preview.copy
              : {
                  source: "mirror-copy",
                  identifier: "d".repeat(64),
                  lastChangeAtMs: heldActivityMs,
                }),
            ...(backupSelected && next !== "unplaced"
              ? { source: "selected-backup", sourceId: "b".repeat(64) }
              : {}),
            ...(followedPlaced
              ? {
                  lastChangeAtMs: copyChanged
                    ? 1792152000000
                    : (options.followedChangeAtMs ?? null),
                }
              : {}),
          },
          operation:
            recorded || next === "declared"
              ? saved
              : options.controlledOperation
                ? { operationId: "controlled one", reason: null, declaredAtMs: null }
                : null,
        }),
      );
    }
    if (path.endsWith("/emergency/declare")) {
      sent = true;
      if (options.changeBeforeDeclare && !copyChanged) {
        copyChanged = true;
        return new Response(JSON.stringify({ error: { code: "handover.copy_mismatch" } }), {
          status: 409,
        });
      }
      if (options.expired && !rejected) {
        rejected = true;
        return new Response(JSON.stringify({ error: { code: "password.invalid" } }), {
          status: 401,
        });
      }
      if (options.lostBeforeWrite && !rejected) {
        rejected = true;
        throw new TypeError("request lost before recording");
      }
      if (options.declareRefusal && !rejected) {
        rejected = true;
        if (options.declareRefusal.recorded) {
          recorded = true;
          saved.operationId = body.operationId as string;
        }
        return new Response(JSON.stringify({ error: { code: options.declareRefusal.code } }), {
          status: 503,
        });
      }
      recorded = true;
      saved.operationId = body.operationId as string;
      if (options.lostAnswer) throw new TypeError("declaration answer lost");
      return new Response(
        JSON.stringify({
          declaration: {
            body: {
              binding: { operationId: saved.operationId },
              declaredAtMs: saved.declaredAtMs,
            },
          },
        }),
      );
    }
    if (path.endsWith("/activate")) {
      await options.activateGate;
      attemptedActivation = true;
      if (options.activationFiscalMismatch)
        return new Response(
          JSON.stringify({
            error: { code: "sif.allocation_invalid", params: { reason: "event_mismatch" } },
          }),
          { status: 400 },
        );
      if (options.activationExpired)
        return new Response(JSON.stringify({ error: { code: "password.invalid" } }), {
          status: 401,
        });
      if (options.activationMismatch)
        return new Response(JSON.stringify({ error: { code: "handover.copy_mismatch" } }), {
          status: 409,
        });
      if ((options.activationStale ?? 0) > 0) {
        options.activationStale! -= 1;
        return new Response(
          JSON.stringify({
            error: { code: "sif.allocation_invalid", params: { reason: "clock_stale" } },
          }),
          { status: 409 },
        );
      }
      activated = true;
      return new Response(
        JSON.stringify({ activated: true, restarting: !options.alreadyActivated }),
      );
    }
    if (!path.endsWith("/preparation")) throw new Error(`Unexpected request: ${path}`);
    clockRequests += 1;
    if (options.preparationRefusal)
      return new Response(JSON.stringify({ error: { code: options.preparationRefusal } }), {
        status: 429,
      });
    const action = (body.proposal as { action: string }).action;
    const clock = {
      usable: (options.noInternetTime ? ["box", "browser"] : ["box", "internet", "browser"]).map(
        (source) => ({ source, lowerMs: Date.now(), upperMs: Date.now() }),
      ),
      unavailable: options.noInternetTime
        ? [{ source: "internet", result: "unavailable", reason: "offline" }]
        : [],
      secondClock: !(action === "compare-clocks" && secondClockMissing-- > 0),
      disagreement: false,
      releaseBlocked: false,
      rangeBlocked: false,
    };
    return new Response(
      JSON.stringify(
        action === "clock-challenge"
          ? { id: "challenge" }
          : action === "compare-clocks"
            ? { id: "comparison", clock }
            : {
                status: "selected",
                identity: "0CSQW",
                binding: { ...binding, eventId: saved.operationId },
                input: selectedInput,
              },
      ),
    );
  });
  const { el, host } = await mountWidget<SetupHandoverScreen>(
    "setup-handover-screen",
    {
      api,
      emergency: true,
      ...(options.pageUrl ? { pageUrl: options.pageUrl } : {}),
    },
    options.theme,
  );
  if (options.explanation)
    await vi.waitFor(() => expect(q(el, "[data-test=start-switching]")).not.toBeNull());
  else if (typeof options.mainUrl !== "string") await startSwitching(el);
  return { el, host, posts, probes, driveReads };
}
/** Presses Start switching on the page that explains the switch, which opens the sign-in. */
async function startSwitching(el: SetupHandoverScreen) {
  await vi.waitFor(() => expect(q(el, "[data-test=start-switching]")).not.toBeNull());
  q(el, "[data-test=start-switching]").click();
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-preview]")).not.toBeNull());
}
interface SwitchProof {
  cookie: boolean;
  /**
   * When each challenge was issued; one is live for two minutes, or 15 from when it was last given
   * back or carried by a catching-up take.
   */
  issued: Map<string, number>;
  used: Set<string>;
  /** When each challenge refused as unknown was given back. */
  givenBack: Map<string, number>;
  /** When a catching-up take last carried each challenge while it was live. */
  keptAlive: Map<string, number>;
  /**
   * Codes the next passkey answers are refused with, in turn, after their challenge is taken:
   * `passkey.verification_failed` as for a wrong key, or `passkey.not_registered` as for a passkey
   * the copy checked does not hold, which leaves the challenge live for the next step, once.
   */
  refusals: string[];
  /** A challenge refused as unknown has lapsed by the next step, as after the spare restarts. */
  unknownLapses?: boolean;
}
const refusal = (code: string, status: number) =>
  new Response(JSON.stringify({ error: { code } }), { status });
/**
 * The server's switch sign-in: a passkey over a live, unused challenge sets the cookie; no sign-in
 * needs it. A take answers `take`: one still catching up keeps a live challenge alive and refuses
 * nothing, one already taken checks no passkey, and one refused by the copy checks after the early
 * check only checks the challenge is live.
 */
function switchSignIn(
  proof: SwitchProof,
  path: string,
  signIn: unknown,
  take?: string,
): Response | undefined {
  if (!/\/(preview|followed|backup|drives|declare|preparation|activate)$/.test(path))
    return undefined;
  const passkey = (signIn as { passkey?: { response: { clientDataJSON: string } } } | undefined)
    ?.passkey;
  if (passkey) {
    if (take === "taken") return undefined;
    const client = passkey.response.clientDataJSON.replace(/-/g, "+").replace(/_/g, "/");
    const { challenge } = JSON.parse(atob(client)) as { challenge: string };
    const issuedAt = proof.issued.get(challenge);
    const renewedAt = Math.max(
      proof.givenBack.get(challenge) ?? -Infinity,
      proof.keptAlive.get(challenge) ?? -Infinity,
    );
    const live =
      issuedAt !== undefined &&
      !proof.used.has(challenge) &&
      (renewedAt === -Infinity
        ? Date.now() - issuedAt < 120_000
        : Date.now() - renewedAt < 15 * 60_000);
    if (take === "catching-up") {
      if (live) proof.keptAlive.set(challenge, Date.now());
      return undefined;
    }
    if (!live) return refusal("passkey.challenge_expired", 400);
    if (take?.includes(".")) return undefined;
    const refused = proof.refusals.shift();
    if (
      refused === "passkey.not_registered" &&
      !proof.unknownLapses &&
      !proof.givenBack.has(challenge)
    )
      proof.givenBack.set(challenge, Date.now());
    else proof.used.add(challenge);
    if (refused !== undefined) return refusal(refused, 401);
    proof.cookie = true;
    return undefined;
  }
  if (signIn !== undefined || proof.cookie) return undefined;
  return refusal("password.invalid", 401);
}
const newProof = (): SwitchProof => ({
  cookie: false,
  issued: new Map(),
  used: new Set(),
  givenBack: new Map(),
  keptAlive: new Map(),
  refusals: [],
});
function stubPasskey() {
  return vi.spyOn(navigator.credentials, "get").mockImplementation(async (request) => {
    if (request?.mediation === "conditional") return cancelledOnly(request);
    if (request?.publicKey?.rpId === "waitron.local")
      throw new DOMException("refused", "SecurityError");
    return credentialFor(request);
  });
}
/** Settles only by rejecting when the request is cancelled, as a waiting autofill request does. */
function cancelledOnly(request: CredentialRequestOptions): Promise<never> {
  return new Promise((_, reject) => {
    request.signal?.addEventListener("abort", () => reject(request.signal!.reason));
  });
}
function credentialFor(request: CredentialRequestOptions | undefined): Credential {
  {
    const challenge = new Uint8Array(request!.publicKey!.challenge as ArrayBuffer);
    const encoded = btoa(String.fromCharCode(...challenge))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    return {
      id: "AQ",
      rawId: new Uint8Array([1]).buffer,
      type: "public-key",
      response: {
        clientDataJSON: new TextEncoder().encode(
          JSON.stringify({ type: "webauthn.get", challenge: encoded }),
        ).buffer,
        authenticatorData: new Uint8Array([3]).buffer,
        signature: new Uint8Array([4]).buffer,
        userHandle: null,
      },
      getClientExtensionResults: () => ({}),
      authenticatorAttachment: null,
    } as unknown as Credential;
  }
}
/** Enters the email and presses Continue, unless the sign-in already asks how to sign in. */
async function toMethods(el: SetupHandoverScreen, email = signIn.email) {
  if (!q(el, "[data-test=sign-in-passkey]")) {
    await edit(el, "handover-email", email);
    q(el, "[data-test=emergency-preview]").click();
  }
  await vi.waitFor(() => expect(q(el, "[data-test=sign-in-passkey]")).not.toBeNull());
}
/** Presses Use your passkey, entering the email first when the sign-in asks for it. */
async function choosePasskey(el: SetupHandoverScreen) {
  await toMethods(el);
  q(el, "[data-test=sign-in-passkey]").click();
  await el.updateComplete;
}
/** Enters the email, presses Continue, then signs in with the password and any code. */
async function passwordSignIn(
  el: SetupHandoverScreen,
  email: string,
  password: string,
  code?: string,
) {
  await toMethods(el, email);
  await edit(el, "handover-password", password);
  if (code !== undefined) await edit(el, "handover-code", code);
  q(el, "[data-test=sign-in-password]").click();
}
/** Signs in and waits for the copy before Switch, or for the progress list after it. */
async function authenticate(el: SetupHandoverScreen) {
  await passwordSignIn(el, signIn.email, signIn.password, signIn.totp);
  await vi.waitFor(() =>
    expect(q(el, "[data-test=emergency-copy]") ?? q(el, "[data-test=step-switch]")).not.toBeNull(),
  );
}
/** Proceeds from the prepared copy, then completes Ready to switch. */
async function declarationFields(el: SetupHandoverScreen) {
  if (q(el, "[data-test=proceed]")) await proceed(el);
  await edit(el, "emergency-reason", saved.reason);
  for (const field of el.shadowRoot!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) {
    field.checked = true;
    field.dispatchEvent(new Event("change", { bubbles: true }));
  }
  await el.updateComplete;
}
async function failAutomaticPreparation(el: SetupHandoverScreen) {
  await passwordSignIn(el, signIn.email, signIn.password, signIn.totp);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.copy_unchecked")));
}
/** Opens the backup choice on Preparing the venue, which lists the spare's drives. */
async function useDifferentCopy(el: SetupHandoverScreen) {
  q(el, "[data-test=use-backup-file]").click();
  await el.updateComplete;
}
const driveList = (el: SetupHandoverScreen) => q<SetupDriveBackups>(el, "setup-drive-backups");
/** The list's radio rows, once the spare's answer is drawn. */
async function driveRadios(el: SetupHandoverScreen) {
  await vi.waitFor(() =>
    expect(driveList(el).shadowRoot!.querySelectorAll("input[type=radio]").length).toBeGreaterThan(
      0,
    ),
  );
  return [...driveList(el).shadowRoot!.querySelectorAll<HTMLInputElement>("input[type=radio]")];
}
/**
 * The switch's clock step is drawn. It checks the clocks and asks for the start by itself, so it
 * may already be gone.
 */
async function startVenue(el: SetupHandoverScreen) {
  await vi.waitFor(() =>
    expect(q(el, "vf-recovery-hour") !== null || clockRequests > 0).toBe(true),
  );
}
beforeEach(() => {
  // Passkey autofill only where a case asks for it, so prompt counts stay the page's own.
  vi.spyOn(PublicKeyCredential, "isConditionalMediationAvailable").mockResolvedValue(false);
});
afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
  setLocale("en-GB");
  vi.restoreAllMocks();
  history.replaceState(null, "", "/");
  saved.operationId = "emergency-one";
});

it("draws the drive list's words in the chooser's language, not the browser's", async () => {
  const { el } = await mount({ later: failedAutomaticCopy });
  await failAutomaticPreparation(el);
  await useDifferentCopy(el);
  await driveRadios(el);
  setLocale("es-ES");
  await el.updateComplete;
  const list = driveList(el);
  await list.updateComplete;
  const words = list.shadowRoot!.textContent!;
  expect(words).toContain(t("restore.backup_file", "es-ES"));
  expect(words).toContain(t("restore.drive.look_again", "es-ES"));
  expect(words).not.toContain(t("restore.drive.look_again", "en-GB"));
  expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.backup_intro", "es-ES"));
});

it("writes each backup's size in the chooser's language", async () => {
  setLocale("es-ES");
  const { el } = await mount({ later: failedAutomaticCopy });
  await failAutomaticPreparation(el);
  await useDifferentCopy(el);
  await driveRadios(el);
  expect(driveList(el).shadowRoot!.querySelector("[data-test=size]")!.textContent).toBe("3,4 GB");
});

it("Use a backup file instead lists the spare's drives after sign-in", async () => {
  const { el, driveReads } = await mount({ later: failedAutomaticCopy });
  await failAutomaticPreparation(el);
  expect(driveList(el)).toBeNull();
  expect(q(el, "[data-test=use-backup-file]").textContent!.trim()).toBe(
    "Use a backup file instead",
  );
  await useDifferentCopy(el);
  const radios = await driveRadios(el);
  expect(driveReads).toEqual([{ signIn }]);
  expect(radios.map((radio) => radio.getAttribute("aria-label"))).toEqual([
    expect.stringContaining(DRIVE_BACKUP.path.split("/").at(-1)!),
    expect.stringContaining(OLDER_DRIVE_BACKUP.path.split("/").at(-1)!),
  ]);
  expect(driveList(el).spare).toBe(true);
  expect(driveList(el).required).toBe(true);
  expect(driveList(el).shadowRoot!.querySelector("[data-test=label] [data-required]")).not.toBe(
    null,
  );
  expect(radios.every((radio) => radio.required)).toBe(true);
  expect(driveList(el).shadowRoot!.querySelector("[data-test=label]")!.textContent!.trim()).toBe(
    "Backup file*",
  );
  expect(el.shadowRoot!.textContent).toContain(
    "Plug the USB stick or drive with the backup into this spare, then choose the file.",
  );
  // The newest is chosen, so Use this backup is ready.
  expect(radios.map((radio) => radio.checked)).toEqual([true, false]);
  expect(q(el, "[data-test=emergency-backup]")).not.toBeNull();
  // Look again reads again, with the sign-in.
  driveList(el).shadowRoot!.querySelector<HTMLElement>("[data-test=look-again]")!.click();
  await vi.waitFor(() => expect(driveReads).toEqual([{ signIn }, { signIn }]));
  // A redraw hands the list the same read, so the list does not redraw with the page.
  const read = driveList(el).list;
  el.requestUpdate();
  await el.updateComplete;
  expect(driveList(el).list).toBe(read);
});

it("a drive list refused after the page is left writes nothing on it", async () => {
  let open!: () => void;
  const gate = new Promise<void>((resolve) => (open = resolve));
  const { el, driveReads } = await mount({
    later: failedAutomaticCopy,
    driveRefusal: "password.throttled",
    driveGate: () => gate,
  });
  await failAutomaticPreparation(el);
  await useDifferentCopy(el);
  await vi.waitFor(() => expect(driveReads).toHaveLength(1));
  const shown = Reflect.get(el, "actionError") as string;
  el.remove();
  open();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(Reflect.get(el, "actionError")).toBe(shown);
  expect(shown).not.toBe(t("handover.emergency.throttled"));
});

it("while Use this backup is answered the list is disabled, and the key is asked for the file sent", async () => {
  let open!: () => void;
  const gate = new Promise<void>((resolve) => (open = resolve));
  const { el, posts } = await mount({
    later: failedAutomaticCopy,
    olderBackup: true,
    backupGate: () => gate,
  });
  await useBackupFile(el, DRIVE_BACKUP);
  await vi.waitFor(() => expect(backupPosts(posts)).toHaveLength(1));
  await driveList(el).updateComplete;
  expect(driveList(el).disabled).toBe(true);
  const radios = await driveRadios(el);
  expect(radios.every((radio) => radio.disabled)).toBe(true);
  expect(
    driveList(el).shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
      "[data-test=look-again]",
    )!.disabled,
  ).toBe(true);
  radios[1]!.click();
  await el.updateComplete;
  open();
  await vi.waitFor(() => expect(keyField(el)).not.toBeNull());
  expect(driveList(el).file).toEqual(driveChoice(DRIVE_BACKUP));
  await driveList(el).updateComplete;
  expect(driveList(el).disabled).toBe(false);
  expect((await driveRadios(el)).map((radio) => radio.checked)).toEqual([true, false]);
  await typeBackupMasterKey(el, OLDER_MASTER_KEY);
  q(el, "[data-test=emergency-backup]").click();
  await vi.waitFor(() => expect(backupPosts(posts)).toHaveLength(2));
  expect(backupPosts(posts)[1]).toEqual({
    signIn,
    masterKey: OLDER_MASTER_KEY,
    file: driveChoice(DRIVE_BACKUP),
  });
});

it("a Look again answered while Use this backup is answered keeps the file, so its master key can be sent", async () => {
  let answerLook!: () => void;
  const look = new Promise<void>((resolve) => (answerLook = resolve));
  let answerBackup!: () => void;
  const backup = new Promise<void>((resolve) => (answerBackup = resolve));
  const options: Parameters<typeof mount>[0] = {
    later: failedAutomaticCopy,
    olderBackup: true,
    backupGate: () => backup,
  };
  // The first read lists both files; Look again's waits, then finds only the older one.
  options.driveGate = async () => {
    options.driveGate = async () => {
      await look;
      options.driveFiles = [OLDER_DRIVE_BACKUP];
    };
  };
  const { el, posts, driveReads } = await mount(options);
  await failAutomaticPreparation(el);
  await useDifferentCopy(el);
  await driveRadios(el);
  chooseDriveFile(el, DRIVE_BACKUP);
  await el.updateComplete;
  driveList(el).shadowRoot!.querySelector<HTMLElement>("[data-test=look-again]")!.click();
  await vi.waitFor(() => expect(driveReads).toHaveLength(2));
  await userEvent.click(q(el, "[data-test=emergency-backup]"));
  await vi.waitFor(() => expect(backupPosts(posts)).toHaveLength(1));
  answerLook();
  await new Promise((resolve) => setTimeout(resolve, 50));
  answerBackup();
  await vi.waitFor(() => expect(keyField(el)).not.toBeNull());
  expect(driveList(el).file).toEqual(driveChoice(DRIVE_BACKUP));
  await driveList(el).updateComplete;
  expect((await driveRadios(el)).map((radio) => radio.checked)).toEqual([true, false]);
  expect(
    driveList(el).shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
      "[data-test=look-again]",
    )!.disabled,
  ).toBe(false);
  await typeBackupMasterKey(el, OLDER_MASTER_KEY);
  q(el, "[data-test=emergency-backup]").click();
  await vi.waitFor(() => expect(backupPosts(posts)).toHaveLength(2));
  expect(backupPosts(posts)[1]).toEqual({
    signIn,
    masterKey: OLDER_MASTER_KEY,
    file: driveChoice(DRIVE_BACKUP),
  });
});

/**
 * Mounts the switch with the first drive read answered at once and Look again's read held until
 * `answerLook`, which then runs `then` before the spare answers it; Use this backup is held until
 * `answerBackup`.
 */
async function mountWithHeldLook(
  extra: Parameters<typeof mount>[0],
  then: (options: NonNullable<Parameters<typeof mount>[0]>) => void,
) {
  let answerLook!: () => void;
  const look = new Promise<void>((resolve) => (answerLook = resolve));
  let answerBackup!: () => void;
  const backup = new Promise<void>((resolve) => (answerBackup = resolve));
  const options: NonNullable<Parameters<typeof mount>[0]> = {
    later: failedAutomaticCopy,
    olderBackup: true,
    backupGate: () => backup,
    ...extra,
  };
  options.driveGate = async () => {
    options.driveGate = async () => {
      await look;
      then(options);
    };
  };
  return { ...(await mount(options)), answerLook, answerBackup };
}
/** Chooses DRIVE_BACKUP, presses Look again and, while it waits, Use this backup. */
async function lookAgainThenUseBackup(
  el: SetupHandoverScreen,
  driveReads: unknown[],
  posts: { path: string; body: Record<string, unknown> }[],
) {
  await useDifferentCopy(el);
  await driveRadios(el);
  chooseDriveFile(el, DRIVE_BACKUP);
  await el.updateComplete;
  driveList(el).shadowRoot!.querySelector<HTMLElement>("[data-test=look-again]")!.click();
  await vi.waitFor(() => expect(driveReads).toHaveLength(2));
  await userEvent.click(q(el, "[data-test=emergency-backup]"));
  await vi.waitFor(() => expect(backupPosts(posts)).toHaveLength(1));
}

it("a Look again dropped by Use this backup, whose sign-in is then refused, writes nothing on the page", async () => {
  const { el, posts, driveReads, answerLook, answerBackup } = await mountWithHeldLook(
    {},
    (options) => (options.driveRefusal = "password.throttled"),
  );
  await failAutomaticPreparation(el);
  await lookAgainThenUseBackup(el, driveReads, posts);
  const shown = Reflect.get(el, "actionError") as string;
  expect(shown).not.toBe(t("handover.emergency.throttled"));
  answerLook();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(Reflect.get(el, "actionError")).toBe(shown);
  answerBackup();
  await vi.waitFor(() => expect(keyField(el)).not.toBeNull());
  expect(Reflect.get(el, "actionError")).toBe(shown);
  expect(driveList(el).file).toEqual(driveChoice(DRIVE_BACKUP));
});

it("a Look again dropped by Use this backup, whose passkey proof has lapsed, opens no passkey prompt", async () => {
  const get = stubPasskey();
  const proof = newProof();
  const { el, posts, driveReads, answerLook, answerBackup } = await mountWithHeldLook(
    { proof },
    () => (proof.cookie = false),
  );
  await choosePasskey(el);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.copy_unchecked")));
  expect(get).toHaveBeenCalledTimes(1);
  await lookAgainThenUseBackup(el, driveReads, posts);
  const shown = Reflect.get(el, "actionError") as string;
  const challenges = proof.issued.size;
  answerLook();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(get).toHaveBeenCalledTimes(1);
  // Not even a challenge is asked for.
  expect(proof.issued.size).toBe(challenges);
  expect(Reflect.get(el, "actionError")).toBe(shown);
  // Use this backup was sent while the proof held.
  proof.cookie = true;
  answerBackup();
  await vi.waitFor(() => expect(keyField(el)).not.toBeNull());
  expect(get).toHaveBeenCalledTimes(1);
  expect(Reflect.get(el, "actionError")).toBe(shown);
  expect(driveList(el).file).toEqual(driveChoice(DRIVE_BACKUP));
});

/**
 * Signs in with the passkey, lists the drives, lets the proof lapse and presses Look again, whose
 * refused read asks for a challenge; `hold.challenge` and `hold.prompt` hold that challenge's answer
 * and the prompt it opens.
 */
async function lookAgainWithLapsedProof(
  hold: { challenge?: Promise<void>; prompt?: Promise<void> },
  extra: Parameters<typeof mount>[0] = {},
) {
  const get = stubPasskey();
  const proof = newProof();
  let held = false;
  const asked = { challenges: 0 };
  const challengeGate = async () => {
    if (!held) return;
    asked.challenges++;
    await hold.challenge;
  };
  const mounted = await mount({ proof, later: failedAutomaticCopy, challengeGate, ...extra });
  const { el, driveReads } = mounted;
  await choosePasskey(el);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.copy_unchecked")));
  await useDifferentCopy(el);
  await driveRadios(el);
  expect(driveReads).toEqual([{}]);
  get.mockImplementationOnce(async (request) => {
    await hold.prompt;
    return credentialFor(request);
  });
  proof.cookie = false;
  held = true;
  driveList(el).shadowRoot!.querySelector<HTMLElement>("[data-test=look-again]")!.click();
  return { ...mounted, get, asked, proof };
}
/** Locks the page as Use this backup does, which drops the list's read. */
async function lockPage(el: SetupHandoverScreen) {
  Reflect.set(el, "busy", true);
  await el.updateComplete;
  await driveList(el).updateComplete;
}

it("a Look again dropped while its challenge is fetched opens no passkey prompt", async () => {
  let answerChallenge!: () => void;
  const challenge = new Promise<void>((resolve) => (answerChallenge = resolve));
  const { el, get, asked } = await lookAgainWithLapsedProof({ challenge });
  await vi.waitFor(() => expect(asked.challenges).toBe(1));
  const shown = Reflect.get(el, "actionError") as string;
  await lockPage(el);
  answerChallenge();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(get).toHaveBeenCalledTimes(1);
  expect(Reflect.get(el, "actionError")).toBe(shown);
});

it("a Look again dropped while its passkey prompt is open sends nothing, and keeps the answer for the next step", async () => {
  let answerPrompt!: () => void;
  const prompt = new Promise<void>((resolve) => (answerPrompt = resolve));
  const { el, get, driveReads } = await lookAgainWithLapsedProof({ prompt });
  await vi.waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  expect(driveReads).toEqual([{}, {}]);
  await lockPage(el);
  answerPrompt();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(driveReads).toEqual([{}, {}]);

  // The next read carries the kept answer, with no prompt of its own.
  Reflect.set(el, "busy", false);
  await el.updateComplete;
  await driveList(el).updateComplete;
  driveList(el).shadowRoot!.querySelector<HTMLElement>("[data-test=look-again]")!.click();
  await vi.waitFor(() => expect(driveReads).toHaveLength(3));
  expect(driveReads[2]).toEqual({ signIn: { passkey: expect.anything() } });
  expect(get).toHaveBeenCalledTimes(2);
});

it("a passkey answer a dropped Look again kept outlasts Use this backup's answer, and goes with the next step", async () => {
  let answerPrompt!: () => void;
  const prompt = new Promise<void>((resolve) => (answerPrompt = resolve));
  let answerBackup!: () => void;
  const backup = new Promise<void>((resolve) => (answerBackup = resolve));
  const { el, get, driveReads, posts, proof } = await lookAgainWithLapsedProof(
    { prompt },
    { olderBackup: true, backupGate: () => backup },
  );
  await vi.waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  expect(driveList(el).file).toEqual(driveChoice(DRIVE_BACKUP));
  await userEvent.click(q(el, "[data-test=emergency-backup]"));
  await vi.waitFor(() => expect(backupPosts(posts)).toHaveLength(1));
  answerPrompt();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(driveReads).toEqual([{}, {}]);
  // Use this backup went with the proof, and its refusal asks for the master key.
  proof.cookie = true;
  answerBackup();
  await vi.waitFor(() => expect(keyField(el)).not.toBeNull());
  await typeBackupMasterKey(el, OLDER_MASTER_KEY);
  q(el, "[data-test=emergency-backup]").click();
  await vi.waitFor(() => expect(backupPosts(posts)).toHaveLength(2));
  expect(backupPosts(posts)[1]).toEqual({
    signIn: { passkey: expect.anything() },
    masterKey: OLDER_MASTER_KEY,
    file: driveChoice(DRIVE_BACKUP),
  });
  expect(get).toHaveBeenCalledTimes(2);
});

it("a passkey sign-in lists the drives and uses the backup with the one prompt it opened", async () => {
  const get = stubPasskey();
  const { el, posts, driveReads } = await mount({ proof: newProof(), later: failedAutomaticCopy });
  await choosePasskey(el);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.copy_unchecked")));
  expect(get).toHaveBeenCalledTimes(1);
  await useDifferentCopy(el);
  await driveRadios(el);
  // The proof the sign-in's prompt set reads the drives, with no passkey answer sent again.
  expect(driveReads).toEqual([{}]);
  q(el, "[data-test=emergency-backup]").click();
  await vi.waitFor(() =>
    expect(q(el, "[data-test=emergency-copy]")?.textContent).toContain(
      t("handover.emergency.selected_backup"),
    ),
  );
  expect(backupPosts(posts)).toHaveLength(1);
  expect(get).toHaveBeenCalledTimes(1);
});

it("a drive list refused by the box says why under the list and keeps the page", async () => {
  const { el } = await mount({ later: failedAutomaticCopy, driveRefusal: "box_host.busy" });
  await failAutomaticPreparation(el);
  await useDifferentCopy(el);
  await vi.waitFor(() =>
    expect(
      driveList(el)
        .shadowRoot!.querySelector("[data-test=refusal] [role=alert]")
        ?.textContent!.trim(),
    ).toBe(t("restore.drive.busy")),
  );
  expect(actions(el)).toContain(t("handover.emergency.copy_unchecked"));
});

it("a drive list whose sign-in is refused goes back to the sign-in and says why", async () => {
  const { el } = await mount({ later: failedAutomaticCopy, driveRefusal: "password.throttled" });
  await failAutomaticPreparation(el);
  await useDifferentCopy(el);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.throttled")));
  expect(q(el, "[data-test=sign-in-password]")).not.toBeNull();
  expect(driveList(el)).toBeNull();
});

it("Use this backup sends the chosen file", async () => {
  const { el, posts } = await mount({ later: failedAutomaticCopy });
  await useBackupFile(el, OLDER_DRIVE_BACKUP);
  await vi.waitFor(() => expect(backupPosts(posts)).toHaveLength(1));
  expect(backupPosts(posts)).toEqual([{ signIn, file: driveChoice(OLDER_DRIVE_BACKUP) }]);
});

it.each([
  ["restore.drive_file_unreadable", undefined, "shell.restore.drive_file_unreadable", "en-GB"],
  ["restore.drive_file_unreadable", undefined, "shell.restore.drive_file_unreadable", "es-ES"],
  ["handover.request_invalid", "file", "restore.preview_file_error", "en-GB"],
  ["handover.request_invalid", "file", "restore.preview_file_error", "es-ES"],
] as const)(
  "a chosen file the spare refuses (%s, %s) shows %s under the drive list in %s, until another is chosen",
  async (code, field, words, locale) => {
    setLocale(locale);
    const { el, posts } = await mount({
      later: failedAutomaticCopy,
      backupRefusal: code,
      backupRefusalField: field,
    });
    await useBackupFile(el, OLDER_DRIVE_BACKUP);
    await vi.waitFor(() => expect(driveList(el).error).toBe(t(words)));
    expect(actions(el)).toBe(invalidFieldsMessage(1));
    expect(q(el, "[data-test=sign-in-password]")).toBeNull();
    expect(backupPosts(posts)).toEqual([{ signIn, file: driveChoice(OLDER_DRIVE_BACKUP) }]);
    chooseDriveFile(el, DRIVE_BACKUP);
    await el.updateComplete;
    expect(driveList(el).error).toBe("");
    expect(actions(el)).toBe("");
  },
);

it("an older backup asks for its master key and sends it with the same file", async () => {
  const { el, posts } = await mount({ later: failedAutomaticCopy, olderBackup: true });
  await useBackupFile(el, OLDER_DRIVE_BACKUP);
  await vi.waitFor(() => expect(keyField(el)).not.toBeNull());
  await typeBackupMasterKey(el, OLDER_MASTER_KEY);
  q(el, "[data-test=emergency-backup]").click();
  await vi.waitFor(() => expect(backupPosts(posts)).toHaveLength(2));
  const file = driveChoice(OLDER_DRIVE_BACKUP);
  expect(backupPosts(posts)).toEqual([
    { signIn, file },
    { signIn, masterKey: OLDER_MASTER_KEY, file },
  ]);
});

const localesAndThemes = ["en-GB", "es-ES"].flatMap((locale) =>
  ["light", "dark"].map((theme) => ({ locale, theme: theme as "light" | "dark" })),
);
const keyField = (el: SetupHandoverScreen) =>
  q<HTMLElement & { error: string; keyName?: string; updateComplete: Promise<unknown> }>(
    el,
    "wt-master-key-input",
  );
/** The text field the master-key field draws, with the label and line a person sees. */
const drawnKeyField = (el: SetupHandoverScreen) =>
  keyField(el).shadowRoot!.querySelector<HTMLElement & { label: string; error: string }>(
    'wt-input[name="master-key"]',
  )!;
const backupPosts = (posts: { path: string; body: Record<string, unknown> }[]) =>
  posts.filter(({ path }) => path.endsWith("/backup")).map(({ body }) => body);
/** Chooses a backup file from the spare's drives and presses Use this backup once. */
async function useBackupFile(el: SetupHandoverScreen, file: DriveBackupFile = DRIVE_BACKUP) {
  await failAutomaticPreparation(el);
  await useDifferentCopy(el);
  await driveRadios(el);
  chooseDriveFile(el, file);
  await el.updateComplete;
  await userEvent.click(q(el, "[data-test=emergency-backup]"));
}
async function typeBackupMasterKey(el: SetupHandoverScreen, text: string) {
  const field = keyField(el);
  await field.updateComplete;
  const inner = field.shadowRoot!.querySelector<LitElement>('[name="master-key"]')!;
  await inner.updateComplete;
  const input = inner.shadowRoot!.querySelector<HTMLInputElement>("input")!;
  input.value = text;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
}

it.each(localesAndThemes)(
  "a current backup is used on the first press with no key field ($locale, $theme)",
  async ({ locale, theme }) => {
    setLocale(locale);
    const { el, posts } = await mount({ later: failedAutomaticCopy, theme });
    await useBackupFile(el);
    await vi.waitFor(() =>
      expect(q(el, "[data-test=emergency-copy]").textContent).toContain(
        t("handover.emergency.selected_backup"),
      ),
    );
    expect(backupPosts(posts)).toEqual([{ signIn, file: driveChoice(DRIVE_BACKUP) }]);
    expect(Object.keys(backupPosts(posts)[0]!)).toEqual(["signIn", "file"]);
    expect(keyField(el)).toBeNull();
    expect(q(el, "[data-test=choose-another-backup]")).toBeNull();
  },
);

it.each(localesAndThemes)(
  "an older backup names its master key and shows the master-key field with Use this backup and Choose another file ($locale, $theme)",
  async ({ locale, theme }) => {
    setLocale(locale);
    const { el, posts } = await mount({ later: failedAutomaticCopy, theme, olderBackup: true });
    await useBackupFile(el);
    await vi.waitFor(() => expect(keyField(el)).not.toBeNull());
    const needs = format("handover.emergency.backup_needs_master_key", { name: OLDER_KEY_NAME });
    expect(needs).toContain(OLDER_KEY_NAME);
    expect(q(el, "[data-test=backup-needs-master-key]").textContent!.trim()).toBe(needs);
    const field = keyField(el);
    await field.updateComplete;
    // Announced, and focus moves to the field, as a refused field's would.
    expect(q(el, "[data-test=backup-needs-master-key]").getAttribute("role")).toBe("alert");
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(field));
    expect(field.shadowRoot!.activeElement).toBe(drawnKeyField(el));
    expect(field.keyName).toBe(OLDER_KEY_NAME);
    expect(drawnKeyField(el).label).toBe(
      MASTER_KEY_FIELD_WORDS[locale === "es-ES" ? "es" : "en"].label,
    );
    // The line, then the field, then the two buttons, in that order.
    const line = q(el, "[data-test=backup-needs-master-key]");
    expect(line.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const use = q<HTMLElement & { disabled: boolean }>(el, "[data-test=emergency-backup]");
    const another = q(el, "[data-test=choose-another-backup]");
    expect(field.compareDocumentPosition(use) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(use.textContent!.trim()).toBe(t("handover.emergency.use_backup"));
    expect(another.textContent!.trim()).toBe(t("handover.emergency.choose_another_file"));
    expect(actions(el)).toBe("");
    if (import.meta.env.VITE_A1188_VISUAL === "1") {
      const { page } = await import("vitest/browser");
      try {
        for (const width of [390, 1280]) {
          await page.viewport(width, 1400);
          expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
          await page.screenshot({
            path: `__screenshots__/a1188-master-key-${locale}-${theme}-${width}.png`,
          });
        }
      } finally {
        await page.viewport(1280, 720);
      }
    }
    expect(use.disabled).toBe(false);
    use.click();
    await el.updateComplete;
    expect(backupPosts(posts)).toHaveLength(1);
    expect.soft(actions(el)).toBe(invalidFieldsMessage(1));
    expect(drawnKeyField(el).error).toBe(EMPTY_REQUIRED);
    expect(el.shadowRoot!.activeElement).toBe(field);
    expect(use.disabled).toBe(true);
    await typeBackupMasterKey(el, "AAAA");
    expect.soft(actions(el)).toBe(invalidFieldsMessage(1));
    expect(drawnKeyField(el).error).toBe(
      MASTER_KEY_FIELD_WORDS[locale === "es-ES" ? "es" : "en"].notWhole,
    );
    expect(use.disabled).toBe(true);
    await typeBackupMasterKey(el, OLDER_MASTER_KEY);
    expect(use.disabled).toBe(false);
    use.click();
    await vi.waitFor(() =>
      expect(q(el, "[data-test=emergency-copy]").textContent).toContain(
        t("handover.emergency.selected_backup"),
      ),
    );
    const file = driveChoice(DRIVE_BACKUP);
    expect(backupPosts(posts)).toEqual([
      { signIn, file },
      { signIn, masterKey: OLDER_MASTER_KEY, file },
    ]);
    await proceed(el);
    await edit(el, "emergency-reason", saved.reason);
    for (const box of el.shadowRoot!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) {
      box.checked = true;
      box.dispatchEvent(new Event("change", { bubbles: true }));
    }
    await el.updateComplete;
    q(el, "[data-test=emergency-declare]").click();
    await vi.waitFor(() => expect(posts.some(({ path }) => path.endsWith("/declare"))).toBe(true));
    expect(posts.find(({ path }) => path.endsWith("/declare"))!.body.expectedCopy).toEqual({
      ...preview.copy,
      source: "selected-backup",
      sourceId: "b".repeat(64),
    });
  },
);

it.each(["en-GB", "es-ES"])(
  "Choose another file clears the choice and key, list stays (%s)",
  async (locale) => {
    setLocale(locale);
    const { el, posts, driveReads } = await mount({
      later: failedAutomaticCopy,
      olderBackup: true,
    });
    await useBackupFile(el, OLDER_DRIVE_BACKUP);
    await vi.waitFor(() => expect(keyField(el)).not.toBeNull());
    await typeBackupMasterKey(el, WRONG_MASTER_KEY);
    q(el, "[data-test=emergency-backup]").click();
    await vi.waitFor(() =>
      expect(keyField(el)!.error).toBe(
        MASTER_KEY_FIELD_WORDS[locale === "es-ES" ? "es" : "en"].wrongKey(OLDER_KEY_NAME),
      ),
    );
    // Read before the page redraws: the key field also empties itself once it leaves the page.
    q(el, "[data-test=choose-another-backup]").click();
    expect(Reflect.get(el, "masterKey")).toBe("");
    await vi.waitFor(() => expect(keyField(el)).toBeNull());
    const list = driveList(el);
    expect(list.file).toBeUndefined();
    await list.updateComplete;
    // The list stays open with both files, none chosen, and is not read again.
    expect((await driveRadios(el)).map((radio) => radio.checked)).toEqual([false, false]);
    expect(driveReads).toHaveLength(1);
    expect(q(el, "[data-test=backup-needs-master-key]")).toBeNull();
    expect(q(el, "[data-test=choose-another-backup]")).toBeNull();
    expect(q(el, "[data-test=emergency-backup]")).toBeNull();
    expect(actions(el)).toBe("");
    expect(el.shadowRoot!.activeElement).toBe(list);
    // The next file is sent as a first press again, with no key.
    chooseDriveFile(el, DRIVE_BACKUP);
    await el.updateComplete;
    expect(keyField(el)).toBeNull();
    q(el, "[data-test=emergency-backup]").click();
    await vi.waitFor(() => expect(backupPosts(posts)).toHaveLength(3));
    expect(backupPosts(posts)[2]).toEqual({ signIn, file: driveChoice(DRIVE_BACKUP) });
  },
);

it.each([
  ...localesAndThemes,
  { locale: "ca-ES", theme: "light" as const },
  { locale: "ca-ES-valencia", theme: "light" as const },
])(
  "a wrong master key shows the wrong-key line naming the backup's key ($locale, $theme)",
  async ({ locale, theme }) => {
    setLocale(locale);
    const { el, posts } = await mount({ later: failedAutomaticCopy, theme, olderBackup: true });
    await useBackupFile(el);
    await vi.waitFor(() => expect(keyField(el)).not.toBeNull());
    await typeBackupMasterKey(el, WRONG_MASTER_KEY);
    await userEvent.click(q(el, "[data-test=emergency-backup]"));
    const language =
      locale === "ca-ES" || locale === "ca-ES-valencia" ? locale : locale === "es-ES" ? "es" : "en";
    const line = MASTER_KEY_FIELD_WORDS[language].wrongKey(OLDER_KEY_NAME);
    await vi.waitFor(() => expect(keyField(el)!.error).toBe(line));
    expect(line).toContain(OLDER_KEY_NAME);
    await keyField(el)!.updateComplete;
    expect(drawnKeyField(el).error).toBe(line);
    expect(actions(el)).toBe(invalidFieldsMessage(1));
    expect(q(el, ".form-message").getAttribute("role")).toBe("alert");
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(keyField(el)));
    expect(keyField(el).shadowRoot!.activeElement).toBe(drawnKeyField(el));
    expect(q(el, "[data-test=choose-another-backup]")).not.toBeNull();
    // A key to correct is not a refused copy check, so the page offers no Try again.
    expect(q(el, "[data-test=emergency-preview]")).toBeNull();
    const file = driveChoice(DRIVE_BACKUP);
    expect(backupPosts(posts)).toEqual([
      { signIn, file },
      { signIn, masterKey: WRONG_MASTER_KEY, file },
    ]);
    expect(posts.some(({ path }) => path.endsWith("/declare"))).toBe(false);
    // Typing again clears the server's line.
    await typeBackupMasterKey(el, OLDER_MASTER_KEY);
    expect(keyField(el)!.error).toBe("");
  },
);

it.each([
  ["handover.copy_predates_destination", "handover.emergency.backup_too_old", "en-GB", undefined],
  ["restore.archive_resource_limit", "shell.restore.archive_resource_limit", "en-GB", undefined],
  ["restore.archive_resource_limit", "shell.restore.archive_resource_limit", "es-ES", undefined],
  ["restore.manifest_invalid", "shell.restore.manifest_invalid", "en-GB", "invalid"],
  ["restore.manifest_invalid", "shell.restore.manifest_invalid", "es-ES", "invalid"],
  ["restore.manifest_invalid", "shell.restore.manifest_unsupported", "en-GB", "unsupported"],
  ["restore.manifest_invalid", "shell.restore.manifest_unsupported", "es-ES", "unsupported"],
  ["backup.artifact_invalid", "handover.emergency.backup_invalid", "en-GB", "bad_version"],
  ["backup.artifact_invalid", "handover.emergency.backup_invalid", "es-ES", "bad_version"],
  ["restore.connection_interrupted", "shell.restore.connection_interrupted", "en-GB", undefined],
  ["restore.connection_interrupted", "shell.restore.connection_interrupted", "es-ES", undefined],
] as const)(
  "keeps the archive choice after admission is refused: %s (%s, %s)",
  async (code, key, locale, reason) => {
    setLocale(locale);
    const { el, posts } = await mount({
      later: failedAutomaticCopy,
      backupRefusal: code,
      backupRefusalReason: reason,
    });
    await failAutomaticPreparation(el);
    await useDifferentCopy(el);
    await driveRadios(el);
    chooseDriveFile(el, OLDER_DRIVE_BACKUP);
    await el.updateComplete;
    q(el, "[data-test=emergency-backup]").click();
    await vi.waitFor(() => expect(actions(el)).toContain(t(key)));
    expect(driveList(el).file).toEqual(driveChoice(OLDER_DRIVE_BACKUP));
    await driveList(el).updateComplete;
    expect((await driveRadios(el)).map((radio) => radio.checked)).toEqual([false, true]);
    expect(backupPosts(posts)).toEqual([{ signIn, file: driveChoice(OLDER_DRIVE_BACKUP) }]);
    expect(keyField(el)).toBeNull();
    expect(posts.some(({ path }) => path.endsWith("/declare"))).toBe(false);
  },
);

it.each([
  ["en-GB", "en"],
  ["es-ES", "es"],
  ["ca-ES", "ca-ES"],
  ["ca-ES-valencia", "ca-ES-valencia"],
  ["gl-ES", "gl-ES"],
  ["eu-ES", "en"],
])(
  "requires all emergency declarations and explains the one-way choice in %s",
  async (locale, expectedLocale) => {
    setLocale(locale);
    const { el, posts } = await mount();
    await authenticate(el);
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.no_date"));
    await proceed(el);
    const action = q<HTMLElement & { disabled: boolean }>(el, "[data-test=emergency-declare]");
    expect(action.disabled).toBe(false);
    const before = posts.length;
    action.click();
    await el.updateComplete;
    const missing = el.shadowRoot!.querySelectorAll('input[type="checkbox"][aria-invalid=true]');
    expect(missing).toHaveLength(3);
    expect(getComputedStyle(q(el, ".statements")).marginBlockEnd).toBe("12px");
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(missing[0]));
    expect(q<HTMLElement & { error: string }>(el, "wt-textarea").error).toBe(EMPTY_REQUIRED);
    expect(posts).toHaveLength(before);
    expect(action.disabled).toBe(true);
    if (locale === "gl-ES" || locale === "eu-ES") {
      const statements = locale === "eu-ES" ? handoverEu : handoverGl;
      for (const key of ["sourceSwitchedOff", "noParallelRecovery", "missingTailAccepted"] as const)
        expect(el.shadowRoot!.textContent).toContain(statements[`handover.emergency.${key}`]);
    }
    await edit(el, "emergency-reason", "x".repeat(501));
    expect(action.shadowRoot!.querySelector("button")!.disabled).toBe(true);
    await vi.waitFor(() => expect(actions(el)).toContain(invalidFieldsMessage(4)));
    await edit(el, "emergency-reason", saved.reason);
    for (const field of el.shadowRoot!.querySelectorAll<HTMLInputElement>(
      'input[type="checkbox"]',
    )) {
      expect(action.shadowRoot!.querySelector("button")!.disabled).toBe(true);
      field.checked = true;
      field.dispatchEvent(new Event("change", { bubbles: true }));
      await el.updateComplete;
    }
    expect(action.disabled).toBe(false);
    action.click();
    await startVenue(el);
    const declaration = posts.find(({ path }) => path.endsWith("/declare"))!;
    expect(declaration.body).toEqual({
      operationId: expect.any(String),
      expectedCopy: { ...preview.copy },
      signIn,
      statements: { sourceSwitchedOff: true, noParallelRecovery: true, missingTailAccepted: true },
      reason: saved.reason,
      locale: expectedLocale,
    });
  },
);

it("recovers a lost declaration answer through preview, without declaring it again", async () => {
  const { el, posts } = await mount({ lostAnswer: true });
  await authenticate(el);
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await startVenue(el);
  expect(posts.filter(({ path }) => path.endsWith("/declare"))).toHaveLength(1);
  expect(posts.map(({ path }) => path.split("/").at(-1)).slice(0, 5)).toEqual([
    "preview",
    "followed",
    "preview",
    "declare",
    "preview",
  ]);
  expect(location.pathname).toBe(`/handover/${saved.operationId}`);
});

it("resumes a saved declaration on another page, prepares and starts without replaying the declaration", async () => {
  const { el, posts } = await mount({ saved: true });
  await authenticate(el);
  q(el, "[data-test=authenticate]").click();
  await startVenue(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.done_heading")),
  );
  expect(posts.some(({ path }) => path.endsWith("/declare"))).toBe(false);
  const preparation = posts.filter(({ path }) => path.endsWith("/preparation"));
  expect(preparation.map(({ body }) => (body.proposal as { action: string }).action)).toEqual(
    expect.arrayContaining(["clock-challenge", "compare-clocks", "select"]),
  );
  expect(posts.filter(({ path }) => path.endsWith("/activate"))).toHaveLength(1);
  for (const { body } of posts) expect(body.signIn).toEqual(signIn);
  expect(Reflect.get(el, "password")).toBe("");
  expect(Reflect.get(el, "code")).toBe("");
});

const activations = (posts: { path: string }[]) =>
  posts.filter(({ path }) => path.endsWith("/activate")).length;
it("a start refused for a stale clock reading reads the clocks again and starts by itself, showing nothing", async () => {
  const { el, posts } = await mount({ saved: true, activationStale: 1 });
  await authenticate(el);
  q(el, "[data-test=authenticate]").click();
  await startVenue(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.done_heading")),
  );
  expect(activations(posts)).toBe(2);
  const preparation = posts.filter(({ path }) => path.endsWith("/preparation"));
  expect(preparation.map(({ body }) => (body.proposal as { action: string }).action)).toEqual([
    "clock-challenge",
    "compare-clocks",
    "select",
    "clock-challenge",
    "compare-clocks",
    "select",
  ]);
  const [first, second] = posts.filter(({ path }) => path.endsWith("/activate"));
  expect(second!.body).toEqual(first!.body);
  expect(actions(el)).toBe("");
});

it("a second stale clock reading in a row is explained and not retried, until the person starts again", async () => {
  const { el, posts } = await mount({ saved: true, activationStale: 3 });
  await authenticate(el);
  q(el, "[data-test=authenticate]").click();
  await startVenue(el);
  const staleTwice =
    "Starting the venue took too long after this box's time was checked, twice in a row, so the venue has not started.";
  await vi.waitFor(() =>
    expect(actions(el).includes(staleTwice) || activations(posts) > 2).toBe(true),
  );
  expect(activations(posts)).toBe(2);
  expect(actions(el)).toBe(staleTwice);
  expect(q(el, "vf-recovery-hour")).toBeNull();
  const again = q(el, "[data-test=authenticate]");
  expect(again.textContent!.trim()).toBe("Try again");
  again.click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.done_heading")),
  );
  expect(activations(posts)).toBe(4);
});

it("the switch page's clock step is told it is the switch page", async () => {
  const { el } = await mount({ saved: true, secondClockMissing: 1 });
  await authenticate(el);
  q(el, "[data-test=authenticate]").click();
  await startVenue(el);
  const entry = q<LitElement & { context: { scenario: string; timeZone: string } }>(
    el,
    "vf-recovery-hour",
  );
  expect(entry.context.scenario).toBe("emergency");
  expect(entry.context.timeZone).toBe(venueZone);
});

it("the switch page leaves the zone to the clock step's own rows, saying nothing of it above the step", async () => {
  const { el } = await mount({ saved: true, noInternetTime: true });
  await authenticate(el);
  q(el, "[data-test=authenticate]").click();
  await startVenue(el);
  const entry = q<LitElement>(el, "vf-recovery-hour");
  await vi.waitFor(() => expect(q(entry, "[data-test=confirm-time]")).not.toBeNull());
  expect(el.shadowRoot!.textContent).not.toContain(t("handover.zone"));
});

it("Enter on Switch to this box moves focus to the clock step's heading when the step asks about the time", async () => {
  const { el } = await mount({ noInternetTime: true });
  await authenticate(el);
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").shadowRoot!.querySelector("button")!.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => {
    const entry = q<LitElement>(el, "vf-recovery-hour");
    expect(entry && q(entry, "[data-test=confirm-time]")).not.toBeNull();
  });
  const entry = q<LitElement>(el, "vf-recovery-hour");
  const heading = q(entry, "[data-test=clock-heading]");
  await vi.waitFor(() => {
    expect(el.shadowRoot!.activeElement).toBe(entry);
    expect(entry.shadowRoot!.activeElement).toBe(heading);
  });
  expect(heading.textContent!.trim()).toBe("Check the time");
});

it("Enter on Switch to this box, with the clock's answer awaited, moves focus to Switching to this box, then to Check the time once the step asks", async () => {
  const clock = gate();
  const { el } = await mount({ noInternetTime: true, preparationGate: () => clock.opened });
  await authenticate(el);
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").shadowRoot!.querySelector("button")!.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(q(el, "[data-test=step-switch]")).not.toBeNull());
  expect(heading(el)).toBe(t("handover.emergency.switching_to"));
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "h1")));
  clock.open();
  const entry = await vi.waitFor(() => {
    const found = q<LitElement>(el, "vf-recovery-hour");
    expect(found && q(found, "[data-test=confirm-time]")).not.toBeNull();
    return found;
  });
  const clockHeading = q(entry, "[data-test=clock-heading]");
  await vi.waitFor(() => {
    expect(el.shadowRoot!.activeElement).toBe(entry);
    expect(entry.shadowRoot!.activeElement).toBe(clockHeading);
  });
});

it("an automatic start the box refuses for want of the passkey opens no prompt; Try again, focused, opens one", async () => {
  const get = stubPasskey();
  const { el, posts } = await mount({ proof: newProof(), proofLapsesAtActivate: true });
  await choosePasskey(el);
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await vi.waitFor(() =>
    expect(
      get.mock.calls.length > 1 || actions(el).includes(t("handover.emergency.passkey_again")),
    ).toBe(true),
  );
  expect(get).toHaveBeenCalledTimes(1);
  expect(activations(posts)).toBe(1);
  const again = q(el, "[data-test=retry-activation]");
  expect(again).not.toBeNull();
  // The sentence says what failed and names no button.
  expect(actions(el)).toBe(
    "Your passkey needs checking again before this box can continue. Use your passkey again, or use your password.",
  );
  expect(actions(el)).not.toContain(again.textContent!.trim());
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(again));
  expect(get).toHaveBeenCalledTimes(1);
  again.click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.done_heading")),
  );
  expect(get).toHaveBeenCalledTimes(2);
  // Try again leans on the lapsed proof first, then sends the passkey answer.
  expect(
    posts
      .filter(({ path }) => path.endsWith("/activate"))
      .map(({ body }) => (body.signIn === undefined ? "none" : Object.keys(body.signIn as object))),
  ).toEqual(["none", "none", ["passkey"]]);
});

it("the Spanish sentence asking for the passkey again says what failed and names no button", () => {
  expect(handoverEs["handover.emergency.passkey_again"]).toBe(
    "Hay que volver a comprobar tu llave de acceso antes de que este servidor pueda continuar. Úsala otra vez o usa tu contraseña.",
  );
  expect(handoverEs["handover.emergency.passkey_again"]).not.toContain(
    handoverEs["handover.try_again"],
  );
});

it("Try again after the time reading has gone stale prompts once, and the page's one stale retry then starts the venue by itself", async () => {
  const get = stubPasskey();
  const { el, posts } = await mount({
    proof: newProof(),
    proofLapsesAtActivate: true,
    activationStale: 1,
  });
  await choosePasskey(el);
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await vi.waitFor(() => expect(q(el, "[data-test=retry-activation]")).not.toBeNull());
  const again = q(el, "[data-test=retry-activation]");
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(again));
  expect(get).toHaveBeenCalledTimes(1);
  again.click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.done_heading")),
  );
  // One prompt to sign in, and one for Try again.
  expect(get).toHaveBeenCalledTimes(2);
  // The refused start set the proof that the clock step and the automatic start lean on.
  expect(
    posts
      .filter(({ path }) => path.endsWith("/activate"))
      .map(({ body }) => (body.signIn === undefined ? "none" : Object.keys(body.signIn as object))),
  ).toEqual(["none", "none", ["passkey"], "none"]);
  expect(actions(el)).toBe("");
});

it("keeps the reason and statements when a code expires, and retries the same declaration with the new code", async () => {
  const { el, posts } = await mount({ expired: true });
  await authenticate(el);
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.code_expired")));
  await edit(el, "handover-code", "654321");
  q(el, "[data-test=emergency-declare]").click();
  await startVenue(el);
  const calls = posts.filter(({ path }) => path.endsWith("/declare"));
  expect(calls).toHaveLength(2);
  expect(calls[1]!.body).toEqual({ ...calls[0]!.body, signIn: { ...signIn, totp: "654321" } });
});

const SIGN_IN_AGAIN = new Set<string>(["password.throttled", "authorization.not_permitted"]);
// A sign-in refusal from the held copy goes on to the take, which signs in against the newer copy.
it.each([
  [
    "handover.source_still_answering",
    "handover.emergency.source_answered",
    "https://main.example/servers",
    ["preview"],
  ],
  [
    "handover.controlled_unresolved",
    "handover.emergency.controlled",
    "/handover/controlled",
    ["preview"],
  ],
  ["handover.copy_mismatch", "handover.emergency.copy_unchecked", null, ["preview"]],
  ["password.throttled", "handover.emergency.throttled", null, ["preview"]],
  ["node.operation_page_required", "handover.emergency.connection", null, ["preview"]],
  ["authorization.not_permitted", "handover.emergency.permission", null, ["preview", "followed"]],
  ["node.read_only", "handover.emergency.changed", null, ["preview"]],
  ["handover.source_no_longer_main", "handover.emergency.changed", null, ["preview"]],
  ["handover.source_not_established", "handover.emergency.trust", null, ["preview"]],
  ["handover.peer_unknown", "handover.emergency.trust", null, ["preview"]],
  ["storage.disk_full", "handover.emergency.disk_full", null, ["preview"]],
] as const)("offers the next step for %s", async (refusal, key, link, requests) => {
  const { el, posts } = await mount({ refusal, takes: [refusal] });
  await passwordSignIn(el, signIn.email, signIn.password);
  await vi.waitFor(() => expect(actions(el)).toContain(t(key)));
  expect(posts.map(({ path }) => path.split("/").at(-1))).toEqual(requests);
  if (link)
    expect(el.shadowRoot!.querySelector<HTMLAnchorElement>(`a[href="${link}"]`)!.textContent).toBe(
      t(
        link.startsWith("/handover/")
          ? "handover.emergency.progress"
          : "handover.emergency.servers",
      ),
    );
  expect(el.shadowRoot!.querySelector<HTMLAnchorElement>('a[href="/"]')!.textContent).toBe(
    t("handover.emergency.leave"),
  );
  // A refusal answered by signing in again goes back to the choice of method; others offer Try again.
  const again = SIGN_IN_AGAIN.has(refusal) ? "sign-in-password" : "emergency-preview";
  expect(q(el, `[data-test=${again}]`).shadowRoot!.querySelector("button")!.disabled).toBe(false);
});

it("clears saved reason and secret inputs on an account change, and clears secrets when the page closes", async () => {
  const { el } = await mount({ saved: true, preparationRefusal: "password.invalid" });
  await authenticate(el);
  // After Declare only a refusal that needs the sign-in opens the fields again.
  q(el, "[data-test=authenticate]").click();
  await startVenue(el);
  await vi.waitFor(() => expect(q(el, "[data-test=change-email]")).not.toBeNull());
  // After Switch the page no longer draws the reason, so the kept value is read directly.
  expect(Reflect.get(el, "reason")).toBe(saved.reason);
  q(el, "[data-test=change-email]").click();
  await el.updateComplete;
  await edit(el, "handover-email", "another@example.com");
  expect(Reflect.get(el, "reason")).toBe("");
  await toMethods(el, "another@example.com");
  expect(q(el, '[name="handover-password"]').shadowRoot!.querySelector("input")!.value).toBe("");
  await edit(el, "handover-password", signIn.password);
  await edit(el, "handover-code", signIn.totp);
  window.dispatchEvent(new PageTransitionEvent("pagehide"));
  await el.updateComplete;
  expect(q(el, '[name="handover-password"]').shadowRoot!.querySelector("input")!.value).toBe("");
  expect(q(el, '[name="handover-code"]').shadowRoot!.querySelector("input")!.value).toBe("");
});

it("stops activation when the post-restart comparison finds a changed copy", async () => {
  const { el, posts } = await mount({ saved: true, activationMismatch: true });
  await authenticate(el);
  q(el, "[data-test=authenticate]").click();
  await startVenue(el);
  await vi.waitFor(() =>
    expect(actions(el)).toBe(
      "This box couldn't confirm that its copy matches the switch that was recorded, so this box hasn't taken over. Either box may hold data that the other box doesn't have.",
    ),
  );
  expect(q(el, "[data-test=retry-activation]")).toBeNull();
  expect(q(el, "[data-test=authenticate]").shadowRoot!.querySelector("button")!.disabled).toBe(
    true,
  );
  expect(posts.filter(({ path }) => path.endsWith("/preview"))).toHaveLength(2);
  expect(posts.filter(({ path }) => path.endsWith("/declare"))).toHaveLength(0);
});

it("offers sign-in again after a refused emergency handover preparation", async () => {
  const activation = gate();
  const { el, posts } = await mount({
    saved: true,
    activationFiscalMismatch: true,
    activateGate: activation.opened,
  });
  await authenticate(el);
  q(el, "[data-test=authenticate]").click();
  await vi.waitFor(() => expect(activations(posts)).toBe(1));
  const method = "[data-test=sign-in-passkey], [name=handover-sign-in-method]";
  expect(q(el, method)).toBeNull();

  const previousUrl = "https://old-main.example.test/servers";
  const previousLink = `a[href="${previousUrl}"]`;
  Reflect.set(el, "refusalLink", { href: previousUrl, label: "handover.emergency.servers" });
  await el.updateComplete;
  expect(q(el, previousLink)).not.toBeNull();

  activation.open();
  await vi.waitFor(() => expect(q(el, method)).not.toBeNull());
  expect(actions(el)).toBe(t("handover.preparation_mismatch"));
  expect(q(el, previousLink)).toBeNull();
});

it("moves keyboard focus to the page heading when a changed copy leaves no action to offer", async () => {
  const { el } = await mount({ saved: true, activationMismatch: true });
  await authenticate(el);
  q(el, "[data-test=authenticate]").click();
  await startVenue(el);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.copy_failed")));
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(q(el, "h1")));
});

it("checks an uncertain declaration before retrying the same frozen request", async () => {
  const { el, posts } = await mount({ lostBeforeWrite: true });
  await authenticate(el);
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await vi.waitFor(() => expect(actions(el)).toBe("Request unsuccessful, please try again."));
  expect(q(el, '[name="emergency-reason"]').shadowRoot!.querySelector("textarea")!.disabled).toBe(
    true,
  );
  q(el, "[data-test=emergency-declare]").click();
  await startVenue(el);
  const declarations = posts.filter(({ path }) => path.endsWith("/declare"));
  expect(declarations).toHaveLength(2);
  expect(declarations[1]!.body).toEqual(declarations[0]!.body);
  expect(posts.map(({ path }) => path.split("/").at(-1)).slice(0, 7)).toEqual([
    "preview",
    "followed",
    "preview",
    "declare",
    "preview",
    "preview",
    "declare",
  ]);
});

it("leaves the declaration form after a successful write even when progress cannot load", async () => {
  const { el, posts } = await mount({ statusUnavailable: true });
  await authenticate(el);
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Can't reach the box."));
  expect(q(el, "[data-first-read-retry]")).not.toBeNull();
  expect(q(el, '[name="emergency-reason"]')).toBeNull();
  expect(q(el, "[data-test=emergency-declare]")).toBeNull();
  expect(posts.filter(({ path }) => path.endsWith("/declare"))).toHaveLength(1);
  expect(q(el, "wt-form-actions").shadowRoot!.querySelector("[data-error]")).toBeNull();
});

it("reports the first refused sign-in without assuming code expiry", async () => {
  const { el, posts } = await mount({ refusal: "password.invalid", takes: ["password.invalid"] });
  await passwordSignIn(el, signIn.email, "mistyped", signIn.totp);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.sign_in_failed")));
  expect(actions(el)).not.toContain(t("handover.emergency.code_expired"));
  expect(posts.map(({ path }) => path.split("/").at(-1))).toEqual(["preview", "followed"]);
  expect(posts[1]!.body).toEqual({ signIn: { ...signIn, password: "mistyped" } });
});

it("shows a fresh copy and asks for confirmation again when it changed before declaration", async () => {
  vi.setSystemTime(new Date("2026-11-18T12:00:00Z"));
  const { el, posts } = await mount({ changeBeforeDeclare: true });
  await authenticate(el);
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await vi.waitFor(() =>
    expect(actions(el)).toBe(
      "This copy changed while you were reading its details, so nothing was switched. Check the new details, then continue.",
    ),
  );
  expect(heading(el)).toBe(t("handover.emergency.preparing_heading"));
  expect(q(el, "[data-test=emergency-copy]").textContent).toContain("17 Oct 01:00 GMT+13");
  await proceed(el);
  expect(
    [...el.shadowRoot!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].map(
      (input) => input.checked,
    ),
  ).toEqual([false, false, false]);
  expect(q(el, '[name="emergency-reason"]').shadowRoot!.querySelector("textarea")!.disabled).toBe(
    false,
  );
  const retry = q(el, "[data-test=emergency-declare]").shadowRoot!.querySelector("button")!;
  expect(retry.disabled).toBe(false);
  retry.click();
  await el.updateComplete;
  expect(retry.disabled).toBe(true);
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await startVenue(el);
  const declarations = posts.filter(({ path }) => path.endsWith("/declare"));
  expect(declarations.map(({ body }) => body.expectedCopy)).toEqual([
    { ...preview.copy, lastChangeAtMs: null },
    { ...preview.copy, lastChangeAtMs: 1792152000000 },
  ]);
});

it("a changed copy whose fresh check gets no answer drops the old copy and offers Try again", async () => {
  vi.setSystemTime(new Date("2026-11-18T12:00:00Z"));
  const { el } = await mount({ changeBeforeDeclare: true, later: ["ok", "lost"] });
  await authenticate(el);
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.failed")));
  expect(heading(el)).toBe(t("handover.emergency.preparing_heading"));
  expect(q(el, "[data-test=emergency-copy]")).toBeNull();
  expect(q(el, "[data-test=proceed]")).toBeNull();
  const again = q<HTMLElement & { disabled: boolean }>(el, "[data-test=emergency-preview]");
  expect(again.textContent!.trim()).toBe(t("handover.try_again"));
  expect(again.disabled).toBe(false);
  again.click();
  await vi.waitFor(() =>
    expect(q(el, "[data-test=emergency-copy]")?.textContent).toContain("17 Oct 01:00 GMT+13"),
  );
  expect(q<HTMLElement & { disabled: boolean }>(el, "[data-test=proceed]").disabled).toBe(false);
});

it.each([
  ["its answer was lost", { lostAnswer: true }, 1],
  [
    "it was refused though saved, and Switch is pressed again",
    { declareRefusal: { code: "server.unavailable", recorded: true } },
    2,
  ],
] as const)(
  "a switch that may be saved, whose copy then fails its check (%s), stays on Ready to switch offering no backup",
  async (_case, options, presses) => {
    const { el, posts } = await mount({ ...options, later: ["ok", "handover.copy_check_failed"] });
    await authenticate(el);
    await declarationFields(el);
    for (let press = 1; press <= presses; press++) {
      q(el, "[data-test=emergency-declare]").click();
      await vi.waitFor(() => expect(Reflect.get(el, "busy")).toBe(false));
    }
    await vi.waitFor(() =>
      expect(actions(el)).toContain(t("handover.emergency.copy_unchecked_only")),
    );
    expect(heading(el)).toBe(t("handover.emergency.ready_heading"));
    expect(q(el, "[data-test=use-backup-file]")).toBeNull();
    expect(
      q<HTMLElement & { disabled: boolean }>(el, "[data-test=emergency-declare]").disabled,
    ).toBe(true);
    expect(posts.filter(({ path }) => path.endsWith("/declare"))).toHaveLength(1);
  },
);

it("a copy that fails its check at Switch goes back to Preparing the venue, offering a backup and Try again", async () => {
  const { el } = await mount({
    declareRefusal: { code: "handover.chain_broken", recorded: false },
  });
  await authenticate(el);
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.copy_unchecked")));
  expect(heading(el)).toBe(t("handover.emergency.preparing_heading"));
  expect(q(el, ".form-message").nextElementSibling).toBe(q(el, ".choices"));
  expect(q(el, "[data-test=emergency-copy]")).toBeNull();
  expect(q(el, "[data-test=use-backup-file]")).not.toBeNull();
  const again = q<HTMLElement & { disabled: boolean }>(el, "[data-test=emergency-preview]");
  expect(again.textContent!.trim()).toBe(t("handover.try_again"));
  expect(again.disabled).toBe(false);
  again.click();
  await vi.waitFor(() =>
    expect(q<HTMLElement & { disabled: boolean }>(el, "[data-test=proceed]")?.disabled).toBe(false),
  );
  expect(actions(el)).toBe("");
  await proceed(el);
  expect(
    [...el.shadowRoot!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].map(
      (input) => input.checked,
    ),
  ).toEqual([false, false, false]);
});

it("explains a second code expiry after replacing only the code and pressing Try again", async () => {
  const { el, posts } = await mount({ saved: true, activationExpired: true });
  await authenticate(el);
  q(el, "[data-test=authenticate]").click();
  await startVenue(el);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.code_expired")));
  await edit(el, "handover-code", "654321");
  q(el, "[data-test=retry-activation]").click();
  await vi.waitFor(() =>
    expect(posts.filter(({ path }) => path.endsWith("/activate"))).toHaveLength(2),
  );
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.code_expired")));
  expect(posts.filter(({ path }) => path.endsWith("/preview"))).toHaveLength(1);
  expect(
    posts
      .filter(({ path }) => path.endsWith("/activate"))
      .map(({ body }) => (body.signIn as { totp: string }).totp),
  ).toEqual(["123456", "654321"]);
});

const followedTakes = (posts: { path: string }[]) =>
  posts.filter(({ path }) => path.endsWith("/emergency/followed")).length;
async function check(el: SetupHandoverScreen) {
  await passwordSignIn(el, signIn.email, signIn.password, signIn.totp);
}

it("Continue first brings the copy up to date, waits for the restart, then shows it", async () => {
  const { el, posts } = await mount({ held: true, takes: ["restarting"] });
  await check(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.followed_restarting")),
  );
  await vi.waitFor(
    () =>
      expect(q(el, "[data-test=emergency-copy]").textContent).toContain(
        t("handover.emergency.followed"),
      ),
    { timeout: 10_000 },
  );
  expect(posts.map(({ path }) => path.split("/").at(-1))).toEqual([
    "preview",
    "followed",
    "preview",
    "preview",
    "preview",
  ]);
  expect(followedTakes(posts)).toBe(1);
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await vi.waitFor(() => expect(posts.some(({ path }) => path.endsWith("/declare"))).toBe(true));
  expect(posts.find(({ path }) => path.endsWith("/declare"))!.body.expectedCopy).toEqual(
    preview.copy,
  );
});

it("keeps the restart check pending when a new sign-in needs its own retry", async () => {
  const { el, posts } = await mount({ held: true, takes: ["restarting", "catching-up"] });
  await toMethods(el);
  await edit(el, "handover-password", signIn.password);
  // Seed the displayed preview so the sign-in is available during the restart.
  Reflect.set(el, "copyPreview", preview);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  q(el, "[data-test=sign-in-password]").click();
  await vi.waitFor(() => {
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.followed_restarting"));
    expect(previews(posts)).toBe(2);
  });
  await vi.advanceTimersByTimeAsync(0);
  expect(vi.getTimerCount()).toBe(1);
  await vi.advanceTimersByTimeAsync(2000);
  await el.updateComplete;
  expect(q(el, "[data-test=emergency-copy]")).not.toBeNull();
  expect(vi.getTimerCount()).toBe(1);
  expect(button(el, "sign-in-password").disabled).toBe(false);
  q(el, "[data-test=sign-in-password]").click();
  await vi.waitFor(() => expect(vi.getTimerCount()).toBe(3));
  const reads = previews(posts);
  await vi.advanceTimersByTimeAsync(2000);
  expect(previews(posts)).toBe(reads + 1);
  expect(followedTakes(posts)).toBe(3);
});

it("while the spare catches up the page waits and says so, then offers the copy this spare holds", async () => {
  const { el, posts } = await mount({ held: true, takes: ["catching-up"] });
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
  });
  await check(el);
  await vi.waitFor(() => catchingUp(el));
  expect(followedTakes(posts)).toBe(1);
  expect(q(el, "[data-test=emergency-held]")).toBeNull();
  expect(q(el, "[data-test=use-backup-file]")).toBeNull();
  await vi.advanceTimersByTimeAsync(2000);
  expect(followedTakes(posts)).toBe(2);
  await vi.advanceTimersByTimeAsync(56_000);
  expect(q(el, "[data-test=emergency-held]")).toBeNull();
  await vi.advanceTimersByTimeAsync(2000);
  await el.updateComplete;
  expect(q(el, "[data-test=emergency-held]")).not.toBeNull();
  expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.still_catching_up"));
  expect(q(el, "[data-test=use-backup-file]")).toBeNull();
  await vi.advanceTimersByTimeAsync(500);
  const taken = followedTakes(posts);
  q(el, "[data-test=emergency-held]").click();
  await vi.waitFor(() =>
    expect(q(el, "[data-test=emergency-copy]").textContent).toContain(t("handover.emergency.copy")),
  );
  await vi.advanceTimersByTimeAsync(2500);
  expect(followedTakes(posts)).toBe(taken);
  expect(step(el, "follow")).not.toBe("working");
  expect(Reflect.get(el, "following")).toBe(false);
});

it.each([
  [
    "handover.copy_predates_destination",
    "The main box's latest copy doesn't list this box as a spare, so this box can't use it. Use the copy already on this spare box, or a backup file.",
  ],
  [
    "handover.chain_broken",
    "The main box's latest copy didn't pass its checks on this spare box, so this box can't use it. Use the copy already on this spare box, or a backup file.",
  ],
  [
    "provisioning.database_ahead",
    "The main box's latest copy needs a newer version of Waitron than this spare box has. Use the copy already on this spare box, or a backup file.",
  ],
  [
    "restore.schema_too_new",
    "The main box's latest copy needs a newer version of Waitron than this spare box has. Use the copy already on this spare box, or a backup file.",
  ],
  [
    "handover.copy_damaged",
    "The main box's latest copy didn't pass its checks on this spare box, so this box can't use it. Use the copy already on this spare box, or a backup file.",
  ],
  [
    "handover.copy_check_failed",
    "The main box's latest copy didn't pass its checks on this spare box, so this box can't use it. Use the copy already on this spare box, or a backup file.",
  ],
  ["storage.disk_full", "This box's disk is full."],
] as const)(
  "a refused take (%s) names its cause and, once the box answers again, offers the copy this spare holds",
  async (code, words) => {
    const { el, posts } = await mount({ held: true, takes: [code] });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    await check(el);
    await vi.waitFor(() => expect(actions(el)).toBe(words));
    expect(q(el, "[data-test=emergency-held]")).toBeNull();
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.held_waiting"));
    // Reading a response body takes a real browser task, so each answer is awaited, not assumed.
    await vi.advanceTimersByTimeAsync(6000);
    await vi.waitFor(() => expect(q(el, "[data-test=emergency-held]")).not.toBeNull());
    expect(actions(el)).toBe(words);
    expect(el.shadowRoot!.textContent).not.toContain(t("handover.emergency.held_waiting"));
    await useDifferentCopy(el);
    expect(driveList(el)).not.toBeNull();
    expect(q(el, "[data-test=emergency-copy]")).toBeNull();
    expect(posts.map(({ path }) => path.split("/").at(-1))).toEqual([
      "preview",
      "followed",
      "preview",
      "preview",
      "preview",
    ]);
  },
);

it("says the held copy is from when this spare joined when the joining date is unknown", async () => {
  const { el } = await mount({ held: true, takes: ["handover.chain_broken"], joinedAtMs: null });
  await check(el);
  await vi.waitFor(() => expect(q(el, "[data-test=held-copy]")).not.toBeNull(), {
    timeout: 10_000,
  });
  expect(q(el, "[data-test=held-copy]").textContent).toContain(
    t("handover.emergency.held_undated"),
  );
});

it("from the press, waits visibly and offers the held copy at 60 seconds even while a take is still held", async () => {
  let release!: () => void;
  const takeGate = new Promise<void>((resolve) => (release = resolve));
  const { el, posts } = await mount({ held: true, takes: ["catching-up"], takeGate });
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
  });
  await check(el);
  await vi.waitFor(() => expect(followedTakes(posts)).toBe(1));
  await el.updateComplete;
  catchingUp(el);
  expect(q(el, "[data-test=use-backup-file]")).toBeNull();
  await vi.advanceTimersByTimeAsync(59_000);
  expect(q(el, "[data-test=emergency-held]")).toBeNull();
  await vi.advanceTimersByTimeAsync(1000);
  await el.updateComplete;
  expect(q(el, "[data-test=emergency-held]")).not.toBeNull();
  expect(followedTakes(posts)).toBe(1);
  release();
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(1999);
  expect(followedTakes(posts)).toBe(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(followedTakes(posts)).toBe(2);
});

it("cancels a scheduled take when the page is left", async () => {
  const { el, posts } = await mount({ held: true, takes: ["catching-up"] });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  await check(el);
  await vi.waitFor(() => expect(vi.getTimerCount()).toBe(2));
  window.dispatchEvent(new PageTransitionEvent("pagehide"));
  await vi.advanceTimersByTimeAsync(2000);
  expect(followedTakes(posts)).toBe(1);
});

it.each(["en-GB", "es-ES"])(
  "the held-copy action says it is the copy from when this spare joined, with its date (%s)",
  async (locale) => {
    setLocale(locale);
    vi.setSystemTime(new Date(preview.joinedAtMs));
    const { el, posts } = await mount({ held: true, takes: ["handover.chain_broken"] });
    await check(el);
    await vi.waitFor(() => expect(q(el, "[data-test=emergency-held]")).not.toBeNull(), {
      timeout: 10_000,
    });
    const joined = copyJoined(locale);
    const activity = locale === "es-ES" ? "23 sep 00:00 GMT+12" : "23 Sep 00:00 GMT+12";
    const offer = q(el, "[data-test=held-copy]").textContent!;
    expect(offer).toContain(format("handover.emergency.held_joined", { joined }));
    expect(offer).toContain(`${t("handover.emergency.latest_activity")} ${activity}`);
    expect(q(el, "[data-test=emergency-held]").textContent).toContain(
      t("handover.emergency.use_held"),
    );
    q(el, "[data-test=emergency-held]").click();
    await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
    const copy = q(el, "[data-test=emergency-copy]").textContent!;
    expect(copy).toContain(t("handover.emergency.copy"));
    expect(copy).toContain(format("handover.emergency.held_joined", { joined }));
    expect(q(el, "[data-test=emergency-held]")).toBeNull();
    await declarationFields(el);
    q(el, "[data-test=emergency-declare]").click();
    await vi.waitFor(() => expect(posts.some(({ path }) => path.endsWith("/declare"))).toBe(true));
    expect(posts.find(({ path }) => path.endsWith("/declare"))!.body.expectedCopy).toEqual({
      source: "mirror-copy",
      identifier: "d".repeat(64),
      lastChangeAtMs: heldActivityMs,
    });
    expect(followedTakes(posts)).toBe(1);
  },
);

it("a saved declaration is resumed without taking a copy again", async () => {
  const { el, posts } = await mount({ saved: true, held: true, takes: ["restarting"] });
  await check(el);
  await vi.waitFor(() => expect(q(el, "[data-test=step-switch]")).not.toBeNull());
  expect(Reflect.get(el, "reason")).toBe(saved.reason);
  expect(followedTakes(posts)).toBe(0);
});

it("the waiting line renders in Spanish", async () => {
  setLocale("es-ES");
  const waiting = t("handover.emergency.step_follow");
  expect(waiting).not.toBe(t("handover.emergency.step_follow", "en-GB"));
  const { el } = await mount({ held: true, takes: ["catching-up"] });
  await check(el);
  await vi.waitFor(() => catchingUp(el));
  expect(q(el, "[data-test=step-follow] .label").textContent).toBe(waiting);
});

it("a take answering taken shows the followed copy without waiting for a restart", async () => {
  const { el, posts } = await mount({ held: true, takes: ["taken"] });
  await check(el);
  await vi.waitFor(() =>
    expect(q(el, "[data-test=emergency-copy]").textContent).toContain(
      t("handover.emergency.followed"),
    ),
  );
  expect(posts.map(({ path }) => path.split("/").at(-1))).toEqual([
    "preview",
    "followed",
    "preview",
  ]);
});

it("pressing the held copy while the old process is still going down waits for the restart", async () => {
  const { el, posts } = await mount({
    held: true,
    takes: ["handover.chain_broken"],
    lateRestart: true,
  });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  await check(el);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.followed_failed")));
  await vi.advanceTimersByTimeAsync(2000);
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-held]")).not.toBeNull());
  q(el, "[data-test=emergency-held]").click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.held_waiting")),
  );
  expect(actions(el)).not.toContain(t("handover.emergency.failed"));
  expect(q(el, "[data-test=use-backup-file]")).toBeNull();
  await vi.advanceTimersByTimeAsync(4000);
  await vi.waitFor(() =>
    expect(q(el, "[data-test=emergency-copy]").textContent).toContain(t("handover.emergency.copy")),
  );
  expect(el.shadowRoot!.textContent).not.toContain(t("handover.emergency.held_waiting"));
  expect(posts.map(({ path }) => path.split("/").at(-1))).toEqual([
    "preview",
    "followed",
    "preview",
    "preview",
    "preview",
    "preview",
  ]);
});

it.each(["en-GB", "es-ES"])(
  "a person only the up-to-date copy knows reaches the take and sees the copy it placed (%s)",
  async (locale) => {
    setLocale(locale);
    const { el, posts } = await mount({ held: true, unknownToHeld: true, takes: ["restarting"] });
    await check(el);
    await vi.waitFor(
      () =>
        expect(q(el, "[data-test=emergency-copy]").textContent).toContain(
          t("handover.emergency.followed"),
        ),
      { timeout: 10_000 },
    );
    expect(followedTakes(posts)).toBe(1);
    expect(posts.find(({ path }) => path.endsWith("/followed"))!.body).toEqual({ signIn });
    expect(actions(el)).not.toContain(t("handover.emergency.sign_in_failed"));
  },
);

it("a person only the up-to-date copy knows waits for it, with no held copy to offer", async () => {
  const { el, posts } = await mount({ held: true, unknownToHeld: true, takes: ["catching-up"] });
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
  });
  await check(el);
  await vi.waitFor(() => catchingUp(el));
  await vi.advanceTimersByTimeAsync(62_000);
  await el.updateComplete;
  expect(followedTakes(posts)).toBeGreaterThan(1);
  expect(q(el, "[data-test=emergency-held]")).toBeNull();
  expect(q(el, "[data-test=held-copy]")).toBeNull();
  expect(actions(el)).not.toContain(t("handover.emergency.sign_in_failed"));
  expect(q(el, "[data-test=use-backup-file]")).toBeNull();
});

it("a followed copy placed earlier goes through the take, which may find a newer one", async () => {
  const { el, posts } = await mount({ takes: ["restarting"] });
  await check(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.followed_restarting")),
  );
  await vi.waitFor(
    () =>
      expect(q(el, "[data-test=emergency-copy]").textContent).toContain(
        t("handover.emergency.followed"),
      ),
    { timeout: 10_000 },
  );
  expect(followedTakes(posts)).toBe(1);
});

it.each(["en-GB", "es-ES"])(
  "a followed copy placed earlier is offered as the held copy when a newer take is refused, and named as held once chosen (%s)",
  async (locale) => {
    setLocale(locale);
    const { el, posts } = await mount({ takes: ["handover.chain_broken"] });
    await check(el);
    await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.followed_failed")));
    await vi.waitFor(() => expect(q(el, "[data-test=emergency-held]")).not.toBeNull(), {
      timeout: 10_000,
    });
    expect(q(el, "[data-test=emergency-copy]")).toBeNull();
    expect(q(el, "[data-test=held-copy]").textContent).toContain(t("handover.emergency.no_date"));
    q(el, "[data-test=emergency-held]").click();
    await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
    const heading = q(el, "[data-test=emergency-copy] h2").textContent!.trim();
    expect(heading).toBe(t("handover.emergency.copy"));
    expect(heading).not.toBe(t("handover.emergency.followed"));
    await declarationFields(el);
    q(el, "[data-test=emergency-declare]").click();
    await vi.waitFor(() => expect(posts.some(({ path }) => path.endsWith("/declare"))).toBe(true));
    expect(posts.find(({ path }) => path.endsWith("/declare"))!.body.expectedCopy).toEqual(
      preview.copy,
    );
    expect(followedTakes(posts)).toBe(1);
  },
);

it("a backup placed earlier is shown without a take", async () => {
  const { el, posts } = await mount({ backupPlaced: true, takes: ["restarting"] });
  await authenticate(el);
  expect(q(el, "[data-test=emergency-copy]").textContent).toContain(
    t("handover.emergency.selected_backup"),
  );
  expect(followedTakes(posts)).toBe(0);
});

it("while a newer copy catches up, an earlier followed copy is offered as held without calling it the joining copy", async () => {
  const { el } = await mount({ takes: ["catching-up"] });
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
  });
  await check(el);
  await vi.waitFor(() => catchingUp(el));
  await vi.advanceTimersByTimeAsync(60_000);
  await el.updateComplete;
  expect(q(el, "[data-test=emergency-held]")).not.toBeNull();
  const offer = q(el, "[data-test=held-copy]").textContent!;
  expect(offer).not.toContain(
    format("handover.emergency.held_joined", {
      joined: copyJoined("en-GB"),
    }),
  );
  expect(offer).toContain(t("handover.emergency.no_date"));
});

const previews = (posts: { path: string }[]) =>
  posts.filter(({ path }) => path.endsWith("/emergency/preview")).length;
const button = (el: SetupHandoverScreen, test: string) =>
  q(el, `[data-test=${test}]`).shadowRoot!.querySelector("button")!;

it("a lost take answer says the take failed and stops waiting for it", async () => {
  const { el, posts } = await mount({ takes: ["lost"] });
  await check(el);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.failed")));
  expect(step(el, "follow")).not.toBe("working");
  expect(Reflect.get(el, "following")).toBe(false);
  expect(q(el, "[data-test=emergency-copy]")).toBeNull();
  expect(button(el, "emergency-preview").disabled).toBe(false);
  expect(followedTakes(posts)).toBe(1);
});

it("a lost first check says the check failed and takes nothing", async () => {
  const { el, posts } = await mount({ firstPreviewLost: true });
  await check(el);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.failed")));
  expect(followedTakes(posts)).toBe(0);
  expect(button(el, "emergency-preview").disabled).toBe(false);
});

it("a take refused by the main box itself names the cause, with no progress link to follow", async () => {
  const { el } = await mount({ takes: ["handover.source_still_answering"] });
  await check(el);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.source_answered")));
  expect(el.shadowRoot!.textContent).not.toContain(t("handover.emergency.progress"));
  expect(el.shadowRoot!.textContent).not.toContain(t("handover.emergency.servers"));
  expect(el.shadowRoot!.textContent).not.toContain(t("handover.emergency.held_waiting"));
});

it("a declaration refused because the main box answers links that copy's servers page, named as Servers", async () => {
  const { el } = await mount({
    declareRefusal: { code: "handover.source_still_answering", recorded: false },
  });
  await authenticate(el);
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.source_answered")));
  const link = el.shadowRoot!.querySelector<HTMLAnchorElement>(
    `a[href="${preview.sourceServersUrl}"]`,
  );
  expect(link?.textContent).toBe(t("handover.emergency.servers"));
  expect(el.shadowRoot!.textContent).not.toContain(t("handover.emergency.progress"));
});

it("a declaration that was recorded though its answer was refused carries on to the clock without declaring again", async () => {
  const { el, posts } = await mount({
    declareRefusal: { code: "server.unavailable", recorded: true },
  });
  await authenticate(el);
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.failed")));
  expect(q(el, "vf-recovery-hour")).toBeNull();
  q(el, "[data-test=emergency-declare]").click();
  await startVenue(el);
  expect(posts.filter(({ path }) => path.endsWith("/declare"))).toHaveLength(1);
  expect(location.pathname).toBe(`/handover/${saved.operationId}`);
});

it.each([
  ["activated", "handover.emergency.done_heading"],
  ["abandoned", "handover.closed"],
] as const)(
  "a saved declaration whose handover is already %s says so instead of asking again",
  async (statusState, key) => {
    const { el } = await mount({ saved: true, statusState });
    await check(el);
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain(t(key)));
    expect(q(el, '[name="handover-password"]')).toBeNull();
    expect(q(el, "vf-recovery-hour")).toBeNull();
  },
);

it("a controlled handover already under way is linked from the copy, without the backup picker", async () => {
  const { el } = await mount({ controlledOperation: true });
  await authenticate(el);
  expect(driveList(el)).toBeNull();
  // No other copy can be chosen here, so nothing offers one.
  expect(q(el, "[data-test=use-backup-file]")).toBeNull();
  expect(heading(el)).toBe(t("handover.emergency.preparing_heading"));
  expect(q(el, 'a[href="/handover/controlled%20one"]').textContent).toBe(
    t("handover.emergency.controlled_link"),
  );
  await proceed(el);
  const link = q<HTMLAnchorElement>(
    el,
    '[data-test=emergency-ready] a[href="/handover/controlled%20one"]',
  );
  expect(link.textContent).toBe(t("handover.emergency.controlled_link"));
  expect(driveList(el)).toBeNull();
  expect(q(el, "[data-test=emergency-declare]")).not.toBeNull();
});

it("a refused clock step on a saved declaration says why", async () => {
  const { el, posts } = await mount({ saved: true, preparationRefusal: "password.throttled" });
  await authenticate(el);
  q(el, "[data-test=authenticate]").click();
  await startVenue(el);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.throttled")));
  expect(posts.some(({ path }) => path.endsWith("/activate"))).toBe(false);
});

it("a taken copy whose check is then refused says why and shows no copy", async () => {
  const { el } = await mount({ held: true, takes: ["taken"], later: ["password.throttled"] });
  await check(el);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.throttled")));
  expect(q(el, "[data-test=emergency-copy]")).toBeNull();
  expect(step(el, "follow")).not.toBe("working");
  expect(Reflect.get(el, "following")).toBe(false);
});

it("after a refused take, a declaration saved elsewhere meanwhile is resumed instead of offering the held copy", async () => {
  const { el } = await mount({ held: true, takes: ["handover.chain_broken"], later: ["declared"] });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  await check(el);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.followed_failed")));
  await vi.advanceTimersByTimeAsync(6000);
  await vi.waitFor(() => expect(q(el, "[data-test=step-switch]")).not.toBeNull());
  expect(Reflect.get(el, "reason")).toBe(saved.reason);
  expect(q(el, "[data-test=emergency-held]")).toBeNull();
  expect(el.shadowRoot!.textContent).not.toContain(t("handover.emergency.held_waiting"));
  expect(location.pathname).toBe(`/handover/${saved.operationId}`);
});

it("after a refused take, a refused check once the box is back says why and stops waiting", async () => {
  const { el, posts } = await mount({
    held: true,
    takes: ["handover.chain_broken"],
    later: ["password.throttled"],
  });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  await check(el);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.followed_failed")));
  await vi.advanceTimersByTimeAsync(6000);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.throttled")));
  expect(el.shadowRoot!.textContent).not.toContain(t("handover.emergency.held_waiting"));
  expect(q(el, "[data-test=emergency-held]")).toBeNull();
  const asked = previews(posts);
  await vi.advanceTimersByTimeAsync(4000);
  expect(previews(posts)).toBe(asked);
});

it("the held copy is offered with no sign-in field left to empty, and a refused check of it says why", async () => {
  const { el, posts } = await mount({
    held: true,
    takes: ["handover.chain_broken"],
    later: ["ok", "password.throttled"],
  });
  await check(el);
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-held]")).not.toBeNull(), {
    timeout: 10_000,
  });
  for (const selector of [
    '[name="handover-email"]',
    '[name="handover-password"]',
    "[data-test=sign-in-passkey]",
  ])
    expect(q(el, selector)).toBeNull();
  expect(q<HTMLElement & { disabled: boolean }>(el, "[data-test=emergency-held]").disabled).toBe(
    false,
  );
  expect(q(el, "[data-test=emergency-held]").getAttribute("variant")).toBe("primary");
  const asked = previews(posts);
  q(el, "[data-test=emergency-held]").click();
  q(el, "[data-test=emergency-held]").click();
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.throttled")));
  expect(previews(posts)).toBe(asked + 1);
  expect(q(el, "[data-test=emergency-copy]")).toBeNull();
  expect(el.shadowRoot!.textContent).not.toContain(t("handover.emergency.held_waiting"));
  expect(button(el, "sign-in-password").disabled).toBe(false);
});

/** Chooses an older backup, presses Use this backup, gives its master key, and presses twice more. */
async function chooseBackup(el: SetupHandoverScreen) {
  await failAutomaticPreparation(el);
  await useDifferentCopy(el);
  await driveRadios(el);
  q(el, "[data-test=emergency-backup]").click();
  await vi.waitFor(() => expect(keyField(el)).not.toBeNull());
  await typeBackupMasterKey(el, OLDER_MASTER_KEY);
  q(el, "[data-test=emergency-backup]").click();
  q(el, "[data-test=emergency-backup]").click();
}

it("after choosing a backup, the page keeps waiting until the box shows that backup in place", async () => {
  const { el, posts } = await mount({
    later: [...failedAutomaticCopy, "unplaced"],
    olderBackup: true,
  });
  await chooseBackup(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.backup_restarting")),
  );
  // The answer naming the copy still in place arrives, and the next check is 2 seconds away.
  await vi.waitFor(() => expect(previews(posts)).toBe(3));
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.backup_restarting"));
  expect(q(el, "[data-test=emergency-copy]")).toBeNull();
  expect(q(el, "[data-test=proceed]")).toBeNull();
  await vi.waitFor(
    () =>
      expect(q(el, "[data-test=emergency-copy]").textContent).toContain(
        t("handover.emergency.selected_backup"),
      ),
    { timeout: 10_000 },
  );
  expect(posts.filter(({ path }) => path.endsWith("/backup"))).toHaveLength(2);
  expect(previews(posts)).toBe(4);
});

it("after choosing a backup, a changed copy is waited out but a refused check ends the wait and says why", async () => {
  const { el, posts } = await mount({
    later: [...failedAutomaticCopy, "handover.copy_mismatch", "password.throttled"],
    olderBackup: true,
  });
  await chooseBackup(el);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.throttled")), {
    timeout: 10_000,
  });
  expect(el.shadowRoot!.textContent).not.toContain(t("handover.emergency.backup_restarting"));
  expect(q(el, "[data-test=emergency-copy]")).toBeNull();
  expect(previews(posts)).toBe(4);
});

// Before a declaration is saved, a refused copy check offers the backup choice where one is drawn.
it.each([
  // Without a controlled handover, Check takes the main box's copy and reads one more preview.
  [false, "handover.emergency.copy_unchecked", ["ok", "handover.copy_damaged"]],
  [true, "handover.emergency.copy_unchecked_only", ["handover.copy_damaged"]],
] as const)(
  "a copy check refused before any declaration does not mention one (unfinished controlled handover: %s)",
  async (controlledOperation, key, later) => {
    const { el } = await mount({
      controlledOperation,
      changeBeforeDeclare: true,
      later: [...later],
    });
    await authenticate(el);
    await declarationFields(el);
    q(el, "[data-test=emergency-declare]").click();
    await vi.waitFor(() => expect(actions(el)).toContain(t(key)));
    expect(actions(el)).not.toContain(t("handover.emergency.copy_failed"));
    if (controlledOperation) expect(q(el, "[data-test=use-backup-file]")).toBeNull();
    else {
      await useDifferentCopy(el);
      expect(driveList(el)).not.toBeNull();
    }
  },
);

it("a changed copy whose fresh check is refused says why instead of asking to confirm again", async () => {
  const { el } = await mount({ changeBeforeDeclare: true, later: ["ok", "password.throttled"] });
  await authenticate(el);
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.throttled")));
  expect(actions(el)).not.toContain(t("handover.emergency.copy_changed"));
});

it("a lost declaration whose check is refused says why rather than that it failed", async () => {
  const { el, posts } = await mount({ lostBeforeWrite: true, later: ["ok", "password.throttled"] });
  await authenticate(el);
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  q(el, "[data-test=emergency-declare]").click();
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.throttled")));
  expect(actions(el)).not.toContain(t("handover.emergency.failed"));
  expect(posts.filter(({ path }) => path.endsWith("/declare"))).toHaveLength(1);
});

it("pressing Check twice before the page redraws checks once", async () => {
  const { el, posts } = await mount();
  await toMethods(el);
  await edit(el, "handover-password", signIn.password);
  q(el, "[data-test=sign-in-password]").click();
  q(el, "[data-test=sign-in-password]").click();
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
  expect(posts.map(({ path }) => path.split("/").at(-1))).toEqual([
    "preview",
    "followed",
    "preview",
  ]);
});

it("after the page was left, Check acts on its answers instead of discarding them", async () => {
  const { el, posts } = await mount();
  await toMethods(el);
  window.dispatchEvent(new PageTransitionEvent("pagehide"));
  await edit(el, "handover-password", signIn.password);
  q(el, "[data-test=sign-in-password]").click();
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
  expect(previews(posts)).toBe(2);
});

const spareSwitchPage = (back: string) =>
  `https://box-b.waitron.local/handover/emergency?back=${encodeURIComponent(back)}`;

async function stopAndContinueLinks(pageUrl: string) {
  const { el } = await mount({ saved: true, pageUrl });
  const stop = [...el.shadowRoot!.querySelectorAll<HTMLAnchorElement>("a")].find((link) =>
    [t("handover.emergency.leave"), t("handover.emergency.leave_till")].includes(link.textContent!),
  )!;
  const stopHref = stop.getAttribute("href");
  await authenticate(el);
  q(el, "[data-test=authenticate]").click();
  await startVenue(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.done_heading")),
  );
  const proceed = [...el.shadowRoot!.querySelectorAll<HTMLAnchorElement>("a")].find(
    (link) => link.textContent!.trim() === t("handover.emergency.open_till"),
  )!;
  return { stop: stopHref, proceed: proceed.getAttribute("href") };
}

it("Stop and Continue go back to the till named in back", async () => {
  expect(await stopAndContinueLinks(spareSwitchPage("https://waitron.local/app/tabs"))).toEqual({
    stop: "https://waitron.local/app/tabs",
    proceed: "https://waitron.local/app/tabs",
  });
});

it("Stop and Continue keep the till when the venue's own address sent it to the switch", async () => {
  expect(
    await stopAndContinueLinks(
      "https://waitron.local/handover/emergency?back=https%3A%2F%2Fwaitron.local%2Fapp%2Ftabs%2Fcounter",
    ),
  ).toEqual({
    stop: "https://waitron.local/app/tabs/counter",
    proceed: "https://waitron.local/app/tabs/counter",
  });
});

it("a switch at the venue address ignores a return to a sibling box", async () => {
  expect(
    await stopAndContinueLinks(
      "https://waitron.local/handover/emergency?back=https%3A%2F%2Fbox-b.waitron.local%2Fapp%2F",
    ),
  ).toEqual({ stop: "/", proceed: "https://waitron.local/app/" });
});

it.each([
  "https://evil.example/",
  "http://waitron.local/",
  "https://waitron.local.evil.example/",
  "https://box-b.waitron.local/",
  "not a url",
])("a back on another site, or not https, is ignored: %s", async (back) => {
  expect(await stopAndContinueLinks(spareSwitchPage(back))).toEqual({
    stop: "/",
    proceed: "https://box-b.waitron.local/app/",
  });
});

it("opened with no till to go back to, the done page's Open Point of Sale opens this box's own till", async () => {
  expect(await stopAndContinueLinks("https://box-b.waitron.local/handover/emergency")).toEqual({
    stop: "/",
    proceed: "https://box-b.waitron.local/app/",
  });
});

async function declareAndReload(pageUrl: string) {
  const { el } = await mount({ pageUrl, secondClockMissing: 1 });
  await authenticate(el);
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await startVenue(el);
  const replaced = new URL(location.pathname + location.search, "https://box-b.waitron.local");
  const api = el.api;
  cleanupWidgets();
  const { el: reloaded } = await mountWidget<SetupHandoverScreen>("setup-handover-screen", {
    api,
    operationId: saved.operationId,
    pageUrl: replaced.href,
  });
  await vi.waitFor(() => expect(q(reloaded, '[name="handover-email"]')).not.toBeNull());
  // After Switch the page offers no way to leave; the till is reached from the done page.
  expect(q(reloaded, "[data-test=go-back]")).toBeNull();
  await authenticate(reloaded);
  q(reloaded, "[data-test=authenticate]").click();
  const stop = await vi.waitFor(() => {
    const link = q<HTMLAnchorElement>(reloaded, "[data-test=open-till]");
    expect(link).not.toBeNull();
    return link;
  });
  return { address: replaced, stop: stop.getAttribute("href") };
}

it("a reload after declaring keeps the way back to the till", async () => {
  const { address, stop } = await declareAndReload(
    spareSwitchPage("https://waitron.local/app/tabs"),
  );
  expect(address.pathname).toBe(`/handover/${saved.operationId}`);
  expect(address.searchParams.get("back")).toBe("https://waitron.local/app/tabs");
  expect(stop).toBe("https://waitron.local/app/tabs");
});

it("a back that was ignored is not carried into the operation's address", async () => {
  const { address, stop } = await declareAndReload(spareSwitchPage("https://evil.example/"));
  expect(address.pathname).toBe(`/handover/${saved.operationId}`);
  expect(address.search).toBe("");
  expect(stop).toBe("https://box-b.waitron.local/app/");
});

async function mainAnsweringRefusal(el: SetupHandoverScreen) {
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.main_answering")),
  );
  const link = [...el.shadowRoot!.querySelectorAll<HTMLAnchorElement>("a")].find(
    (candidate) => candidate.getAttribute("href") === `${MAIN}/servers`,
  );
  expect(link?.textContent).toBe(t("handover.emergency.main_servers"));
  expect(q(el, "[data-test=emergency-preview]")).toBeNull();
}
const answers = () => Promise.resolve(new Response(null));
const silent = () => Promise.reject(new TypeError("no answer"));

it("when the main server answers, the page refuses and links to its Servers page", async () => {
  const { el, probes } = await mount({ mainUrl: MAIN, mainAnswers: answers });
  await mainAnsweringRefusal(el);
  expect(probes).toHaveLength(1);
  expect(probes[0]).toMatchObject({ mode: "no-cors", cache: "no-store" });
  expect(probes[0]!.signal).toBeInstanceOf(AbortSignal);
  expect(q(el, "[data-test=main-check-again]").textContent).toContain(
    t("handover.emergency.main_check_again"),
  );
});

it("Check again lets the switch go on once the main box is silent, and Continue asks it again", async () => {
  let answering = true;
  const { el, posts } = await mount({
    mainUrl: MAIN,
    mainAnswers: () => (answering ? answers() : silent()),
  });
  await mainAnsweringRefusal(el);
  answering = false;
  q(el, "[data-test=main-check-again]").click();
  await startSwitching(el);
  expect(el.shadowRoot!.textContent).not.toContain(t("handover.emergency.main_answering"));
  answering = true;
  await passwordSignIn(el, signIn.email, signIn.password);
  await mainAnsweringRefusal(el);
  expect(posts).toEqual([]);
});

it("a main server that comes back before Declare stops the switch there, sending nothing", async () => {
  let answering = false;
  const { el, posts } = await mount({
    mainUrl: MAIN,
    mainAnswers: () => (answering ? answers() : silent()),
  });
  await startSwitching(el);
  await authenticate(el);
  await declarationFields(el);
  answering = true;
  q(el, "[data-test=emergency-declare]").click();
  await mainAnsweringRefusal(el);
  expect(posts.filter(({ path }) => path.endsWith("/declare"))).toEqual([]);
});

it("a page restored from the back-forward cache asks the main server again, and a slower earlier check does not overrule it", async () => {
  let silenceFirst: ((reason: unknown) => void) | undefined;
  const { el } = await mount({
    mainUrl: MAIN,
    mainAnswers: (call) =>
      call === 0
        ? new Promise((_resolve, reject) => {
            silenceFirst = reject;
          })
        : answers(),
  });
  await vi.waitFor(() => expect(silenceFirst).toBeDefined());
  window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  await mainAnsweringRefusal(el);
  silenceFirst!(new TypeError("no answer"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  await mainAnsweringRefusal(el);
});

it.each(["the address read", "the main server's answer"])(
  "a check that waits over 3 seconds for %s lets the switch go on",
  async (stage) => {
    // vi.waitFor moves fake time on, so the wait for the request uses the real clock.
    const realSetTimeout = globalThis.setTimeout.bind(globalThis);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let asked = false;
    const never = () => {
      asked = true;
      return new Promise<Response>(() => {});
    };
    const { el } = await mount({
      mainUrl: MAIN,
      ...(stage === "the address read" ? { mainRead: never } : { mainAnswers: never }),
    });
    for (let turn = 0; turn < 100 && !asked; turn += 1)
      await new Promise((resolve) => realSetTimeout(resolve, 20));
    expect(asked).toBe(true);
    await vi.advanceTimersByTimeAsync(2999);
    await el.updateComplete;
    expect(q(el, "[data-test=emergency-preview]")).toBeNull();
    expect(q(el, "[data-test=start-switching]")).toBeNull();
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.main_checking"));
    await vi.advanceTimersByTimeAsync(1);
    await vi.waitFor(() => expect(q(el, "[data-test=start-switching]")).not.toBeNull());
    expect(el.shadowRoot!.textContent).not.toContain(t("handover.emergency.main_answering"));
  },
);

it("no mainUrl lets the switch go on", async () => {
  const { el, probes } = await mount({ mainUrl: null });
  expect(q(el, "[data-test=emergency-preview]")).not.toBeNull();
  expect(probes).toEqual([]);
});

it.each([
  { outcome: "answers", mainAnswers: answers, key: "handover.emergency.main_answering" },
  { outcome: "is silent", mainAnswers: silent, key: "handover.emergency.silent_heading" },
] as const)(
  "when the check finds the main box $outcome, focus moves to the new page's heading",
  async ({ mainAnswers, key }) => {
    const { el } = await mount({ mainUrl: MAIN, mainAnswers });
    await vi.waitFor(() => expect(heading(el)).toBe(t(key)));
    await el.updateComplete;
    expect(el.shadowRoot!.activeElement).toBe(q(el, "h1"));
  },
);

it.each(["Continue", "Switch to this box"])(
  "a check at %s that finds the main box answering moves focus to the heading",
  async (step) => {
    let answering = false;
    const { el } = await mount({
      mainUrl: MAIN,
      mainAnswers: () => (answering ? answers() : silent()),
    });
    await startSwitching(el);
    if (step === "Switch to this box") {
      await authenticate(el);
      await declarationFields(el);
    } else {
      await toMethods(el);
      await edit(el, "handover-password", signIn.password);
    }
    (el.shadowRoot!.activeElement as HTMLElement | null)?.blur();
    expect(el.shadowRoot!.activeElement).toBeNull();
    answering = true;
    q(
      el,
      step === "Switch to this box"
        ? "[data-test=emergency-declare]"
        : "[data-test=sign-in-password]",
    ).click();
    await mainAnsweringRefusal(el);
    await el.updateComplete;
    expect(el.shadowRoot!.activeElement).toBe(q(el, "h1"));
  },
);

it("a check that settles after the page is hidden starts no count and moves no focus", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
  let release: (() => void) | undefined;
  const { el } = await mount({
    mainUrl: MAIN,
    mainRead: () =>
      new Promise((resolve) => {
        release = () =>
          resolve(new Response(JSON.stringify({ mainUrl: null, silentForMs: 1_000 })));
      }),
  });
  await vi.waitFor(() => expect(release).toBeDefined());
  window.dispatchEvent(new PageTransitionEvent("pagehide"));
  release!();
  for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  expect(vi.getTimerCount()).toBe(0);
  expect(el.shadowRoot!.activeElement).toBeNull();
});

const heading = (el: SetupHandoverScreen) => q(el, "h1").textContent!.trim();
const goBack = (el: SetupHandoverScreen) => q<HTMLAnchorElement>(el, "[data-test=go-back]");
const TILL = "https://waitron.local/app/tabs";

it("while the main box is being checked, says so and offers nothing to press", async () => {
  const { el } = await mount({ mainUrl: MAIN, mainAnswers: () => new Promise(() => {}) });
  await vi.waitFor(() => expect(heading(el)).toBe(t("handover.emergency.checking_heading")));
  expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.spare_intro"));
  const status = q(el, '[role="status"]');
  expect(status.textContent!.trim()).toBe(t("handover.emergency.main_checking"));
  expect(status.querySelector("wt-spinner")).not.toBeNull();
  expect(el.shadowRoot!.querySelectorAll("wt-button, a, input, wt-input")).toHaveLength(0);
});

it("when the main box answers, going back is the main action and the handover is folded away", async () => {
  let answering = true;
  const { el } = await mount({
    mainUrl: MAIN,
    pageUrl: spareSwitchPage(TILL),
    mainAnswers: () => (answering ? answers() : silent()),
  });
  await mainAnsweringRefusal(el);
  expect(heading(el)).toBe(t("handover.emergency.main_answering"));
  expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.main_answering_body"));
  expect(goBack(el).getAttribute("href")).toBe(TILL);
  expect(goBack(el).textContent!.trim()).toBe(t("handover.emergency.leave_till"));
  expect(goBack(el).classList.contains("primary")).toBe(true);
  const details = q<HTMLElementTagNameMap["wt-disclosure"]>(el, "wt-disclosure");
  expect(details.open).toBe(false);
  expect(details.heading).toBe(t("handover.emergency.still_move"));
  expect(details.textContent).toContain(t("handover.emergency.still_move_body"));
  expect(details.querySelector(`a[href="${MAIN}/servers"]`)).not.toBeNull();
  expect(details.contains(q(el, "[data-test=main-check-again]"))).toBe(true);
  answering = false;
  q(el, "[data-test=main-check-again]").click();
  await vi.waitFor(() => expect(q(el, "[data-test=start-switching]")).not.toBeNull());
  expect(heading(el)).toBe(t("handover.emergency.silent_heading"));
});

it.each(["en-GB", "es-ES"])(
  "when the main box is silent, explains the switch before offering it (%s)",
  async (locale) => {
    setLocale(locale);
    const { el } = await mount({ explanation: true });
    expect(heading(el)).toBe(t("handover.emergency.silent_heading"));
    const text = el.shadowRoot!.textContent!;
    for (const key of [
      "handover.emergency.silent_copy",
      "handover.emergency.before_heading",
      "handover.emergency.before_body",
      "handover.emergency.what_heading",
      "handover.emergency.what_body",
    ] as const)
      expect(text).toContain(t(key));
    // The spare did not say how long, so no sentence guesses.
    expect(q(el, "h1 + p").textContent!.trim()).toBe(t("handover.emergency.silent_copy"));
    expect(q(el, "[data-test=start-switching]").getAttribute("variant")).toBe("primary");
    expect(q(el, "[data-test=start-switching]").textContent!.trim()).toBe(
      t("handover.emergency.start"),
    );
    expect(goBack(el).getAttribute("href")).toBe("/");
    expect(goBack(el).textContent!.trim()).toBe(t("handover.emergency.leave"));
    expect(goBack(el).classList.contains("primary")).toBe(false);
    expect(q(el, '[name="handover-email"]')).toBeNull();
    expect(q(el, "[data-test=emergency-preview]")).toBeNull();
  },
);

it("starts no countdown while the spare's silence report is pending", async () => {
  const intervals = vi.spyOn(globalThis, "setInterval");
  let answer!: (response: Response) => void;
  const reply = new Promise<Response>((resolve) => {
    answer = resolve;
  });
  await mount({ mainUrl: MAIN, mainRead: () => reply });
  const intervalsBeforeReply = intervals.mock.calls.length;
  answer(new Response(JSON.stringify({ mainUrl: null, silentForMs: 65_000 })));
  expect(intervalsBeforeReply).toBe(0);
  await vi.waitFor(() => expect(intervals).toHaveBeenCalledTimes(1));
});

it("counts up how long the spare has found the main box silent, from the spare's own figure", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
  const { el } = await mount({ explanation: true, silentForMs: 65_000 });
  const sentence = (ms: number) =>
    format("handover.emergency.silent_for", { duration: formatDuration(ms, "en-GB") });
  expect(el.shadowRoot!.textContent).toContain(sentence(65_000));
  await vi.advanceTimersByTimeAsync(5_000);
  await el.updateComplete;
  expect(el.shadowRoot!.textContent).toContain(sentence(70_000));
  q(el, "[data-test=start-switching]").click();
  await el.updateComplete;
  expect(vi.getTimerCount()).toBe(0);
});

it.each(["light", "dark"] as const)(
  "the secondary Go back link is painted like a secondary wt-button, at rest and hovered (%s)",
  async (theme) => {
    const { el } = await mount({ explanation: true, theme });
    const probe = document.createElement("wt-button");
    probe.setAttribute("variant", "secondary");
    probe.textContent = "probe";
    q(el, ".choices").append(probe);
    await (probe as LitElement).updateComplete;
    const button = probe.shadowRoot!.querySelector("button")!;
    const paint = (node: Element) => {
      const style = getComputedStyle(node);
      return {
        background: style.backgroundColor,
        color: style.color,
        border: `${style.borderTopWidth} ${style.borderTopStyle} ${style.borderTopColor}`,
        radius: style.borderTopLeftRadius,
        weight: style.fontWeight,
        padding: style.padding,
        minHeight: style.minHeight,
      };
    };
    // The pointer stays where the previous case left it, which can be over this link.
    await userEvent.hover(q(el, "h1"));
    expect(paint(goBack(el))).toEqual(paint(button));
    await userEvent.hover(button);
    const hoveredButton = paint(button);
    await userEvent.hover(goBack(el));
    expect(paint(goBack(el))).toEqual(hoveredButton);
  },
);

it("stops counting when the page is hidden", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
  await mount({ explanation: true, silentForMs: 1_000 });
  expect(vi.getTimerCount()).toBe(1);
  window.dispatchEvent(new PageTransitionEvent("pagehide"));
  expect(vi.getTimerCount()).toBe(0);
});

it("Start switching opens the sign-in under Sign in to switch and moves focus to it", async () => {
  const { el } = await mount({ explanation: true });
  q(el, "[data-test=start-switching]").click();
  await vi.waitFor(() => expect(q(el, '[name="handover-email"]')).not.toBeNull());
  expect(heading(el)).toBe(t("handover.emergency.sign_in_heading"));
  expect(el.shadowRoot!.activeElement).toBe(q(el, "h1"));
  expect(q(el, "[data-test=start-switching]")).toBeNull();
});

it.each([
  { back: TILL, href: TILL, label: "handover.emergency.leave_till" },
  { back: "https://evil.example/", href: "/", label: "handover.emergency.leave" },
] as const)(
  "names the till in Go back only when the page has a till to go back to: $back",
  async ({ back, href, label }) => {
    const { el } = await mount({ explanation: true, pageUrl: spareSwitchPage(back) });
    expect(goBack(el).getAttribute("href")).toBe(href);
    expect(goBack(el).textContent!.trim()).toBe(t(label));
    await startSwitching(el);
    const leave = [...el.shadowRoot!.querySelectorAll<HTMLAnchorElement>("a")].find(
      (link) => link.getAttribute("href") === href,
    )!;
    expect(leave.textContent!.trim()).toBe(t(label));
  },
);

it("a page reopened on a declared switch goes straight to the sign-in", async () => {
  const fetcher = vi.fn<typeof fetch>(
    async () => new Response(JSON.stringify({ body: { ...status, waitingReason: null } })),
  );
  const { el } = await mountWidget<SetupHandoverScreen>("setup-handover-screen", {
    api: new SetupApi("", fetcher),
    operationId: saved.operationId,
  });
  await vi.waitFor(() => expect(q(el, '[name="handover-email"]')).not.toBeNull());
  expect(q(el, "[data-test=start-switching]")).toBeNull();
  expect(heading(el)).toBe(t("handover.emergency.switching_heading"));
  expect(fetcher.mock.calls.map(([input]) => String(input))).not.toContain("/api/node/main");
});

it("offers a passkey beside the password, and the passkey needs no password", async () => {
  const { el } = await mount({ proof: newProof() });
  await toMethods(el);
  expect(
    [
      ...el.shadowRoot!.querySelectorAll<HTMLElement>(
        "[data-test=sign-in-passkey], [data-test=sign-in-password]",
      ),
    ].map((b) => b.textContent!.trim()),
  ).toEqual([t("handover.emergency.use_passkey"), t("handover.emergency.sign_in_password")]);
  expect(q(el, '[name="handover-password"]')).not.toBeNull();
  expect(q(el, '[name="handover-email"]')).toBeNull();
  expect(q<HTMLElement & { disabled: boolean }>(el, "[data-test=sign-in-passkey]").disabled).toBe(
    false,
  );
});

/** Turns passkey autofill on; each autofill request waits until `pick` answers it or it is cancelled. */
function stubAutofill() {
  vi.mocked(PublicKeyCredential.isConditionalMediationAvailable).mockResolvedValue(true);
  const autofills: { request: CredentialRequestOptions; pick: () => void }[] = [];
  const get = vi.spyOn(navigator.credentials, "get").mockImplementation(async (request) => {
    if (request?.mediation !== "conditional") return credentialFor(request);
    return new Promise<Credential>((resolve, reject) => {
      autofills.push({ request, pick: () => resolve(credentialFor(request)) });
      request.signal?.addEventListener("abort", () => reject(request.signal!.reason));
    });
  });
  const prompts = () =>
    get.mock.calls.filter(([request]) => request?.mediation !== "conditional").length;
  return { get, autofills, prompts };
}

it("asks for the email alone first, then how to sign in, and Change goes back keeping the email", async () => {
  const { el, posts } = await mount();
  const email = q<LitElement>(el, '[name="handover-email"]');
  expect(email.getAttribute("autocomplete")).toContain("webauthn");
  expect(email.getAttribute("type")).toBe("email");
  expect(q(el, '[name="handover-password"]')).toBeNull();
  expect(q(el, "[data-test=sign-in-passkey]")).toBeNull();
  expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.sign_in"));
  await edit(el, "handover-email", signIn.email);
  const input = email.shadowRoot!.querySelector("input")!;
  input.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
  );
  await vi.waitFor(() => expect(q(el, "[data-test=sign-in-passkey]")).not.toBeNull());
  expect(q(el, '[name="handover-email"]')).toBeNull();
  expect(q(el, "[data-test=sign-in-email]").textContent).toContain(signIn.email);
  expect(q(el, "[data-test=change-email]").textContent!.trim()).toBe(
    t("handover.emergency.change_email"),
  );
  expect(q(el, '[name="handover-password"]')).not.toBeNull();
  expect(q(el, '[name="handover-code"]')).not.toBeNull();
  await edit(el, "handover-password", signIn.password);
  q(el, "[data-test=change-email]").click();
  await vi.waitFor(() => expect(q(el, '[name="handover-email"]')).not.toBeNull());
  const back = q<LitElement>(el, '[name="handover-email"]');
  await back.updateComplete;
  expect(back.shadowRoot!.querySelector("input")!.value).toBe(signIn.email);
  expect(q(el, '[name="handover-password"]')).toBeNull();
  await toMethods(el);
  const password = q<LitElement>(el, '[name="handover-password"]');
  await password.updateComplete;
  expect(password.shadowRoot!.querySelector("input")!.value).toBe("");
  expect(posts).toEqual([]);
});

it("Continue with an email that is not one marks the field and sends nothing", async () => {
  const { el, posts } = await mount();
  await edit(el, "handover-email", "owner");
  q(el, "[data-test=emergency-preview]").click();
  const email = q<LitElement & { error: string }>(el, '[name="handover-email"]');
  await vi.waitFor(() => expect(email.error).toBe(t("handover.email_invalid")));
  expect(actions(el)).toBe("");
  expect(q(el, "[data-test=sign-in-passkey]")).toBeNull();
  expect(q<HTMLElement & { disabled: boolean }>(el, "[data-test=emergency-preview]").disabled).toBe(
    true,
  );
  expect(posts).toEqual([]);
});

it("offers a saved passkey in the email field, and a pick the box accepts signs in with no second prompt", async () => {
  const { get, autofills, prompts } = stubAutofill();
  const { el, posts } = await mount({ proof: newProof() });
  await vi.waitFor(() => expect(autofills).toHaveLength(1));
  expect(autofills[0]!.request.mediation).toBe("conditional");
  expect(posts).toEqual([]);
  autofills[0]!.pick();
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
  expect(get).toHaveBeenCalledTimes(1);
  expect(prompts()).toBe(0);
  const first = posts[0]!;
  expect(first.path.endsWith("/preview")).toBe(true);
  expect(Object.keys(first.body.signIn as object)).toEqual(["passkey"]);
});

it("renews the passkey offer each minute while the email step shows, and cancels it when the step goes", async () => {
  const { autofills } = stubAutofill();
  const { el } = await mount({ proof: newProof(), explanation: true });
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  await startSwitching(el);
  await vi.waitFor(() => expect(autofills).toHaveLength(1));
  await vi.advanceTimersByTimeAsync(59_000);
  expect(autofills).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1000);
  await vi.waitFor(() => expect(autofills).toHaveLength(2));
  expect(autofills[0]!.request.signal!.aborted).toBe(true);
  expect(autofills[1]!.request.signal!.aborted).toBe(false);
  await toMethods(el);
  await vi.waitFor(() => expect(autofills[1]!.request.signal!.aborted).toBe(true));
  await vi.advanceTimersByTimeAsync(120_000);
  expect(autofills).toHaveLength(2);
  expect(vi.getTimerCount()).toBe(0);
});

it("a passkey picked from the field that the box refuses opens no prompt, and Use your passkey then opens one", async () => {
  const { autofills, prompts } = stubAutofill();
  const proof = newProof();
  const { el } = await mount({ proof });
  await vi.waitFor(() => expect(autofills).toHaveLength(1));
  // The box has already used this field's challenge, so it refuses the pick as lapsed.
  proof.used.add("chal0000");
  autofills[0]!.pick();
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.passkey_again")));
  expect(prompts()).toBe(0);
  expect(heading(el)).toBe(t("handover.emergency.sign_in_heading"));
  const passkey = q<HTMLElement & { disabled: boolean }>(el, "[data-test=sign-in-passkey]");
  await vi.waitFor(() => expect(passkey.disabled).toBe(false));
  passkey.click();
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
  expect(prompts()).toBe(1);
});

it("after a refused pick with no email typed, the method step offers the passkey, and the password asks for the email first", async () => {
  const { autofills } = stubAutofill();
  const proof = newProof();
  const { el, posts } = await mount({ proof });
  await vi.waitFor(() => expect(autofills).toHaveLength(1));
  proof.used.add("chal0000");
  autofills[0]!.pick();
  await vi.waitFor(() => expect(q(el, "[data-test=sign-in-passkey]")).not.toBeNull());
  expect(q(el, "[data-test=sign-in-email]")).toBeNull();
  expect(q(el, "[data-test=emergency-preview]")).toBeNull();
  const email = q<LitElement & { error: string; required: boolean }>(el, '[name="handover-email"]');
  expect(email.required).toBe(true);
  expect(email.getAttribute("autocomplete")).toBe("username");
  const sent = posts.length;
  q(el, "[data-test=sign-in-password]").click();
  await vi.waitFor(() => expect(email.error).toBe(EMPTY_REQUIRED));
  expect(actions(el)).toBe("");
  expect(posts).toHaveLength(sent);
  await edit(el, "handover-email", signIn.email);
  await edit(el, "handover-password", signIn.password);
  q(el, "[data-test=sign-in-password]").click();
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
  expect(posts[sent]!.body.signIn).toEqual({ email: signIn.email, password: signIn.password });
});

/**
 * Signs in with the passkey, saves the switch and lets the clock step's automatic re-check meet a
 * lapsed proof, which needs a press to open the prompt.
 */
async function clockCheckNeedingPress() {
  const get = stubPasskey();
  const proof = newProof();
  const { el, posts } = await mount({ proof, secondClockMissing: 1 });
  await choosePasskey(el);
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
  await declarationFields(el);
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  q(el, "[data-test=emergency-declare]").click();
  await startVenue(el);
  const entry = q<LitElement>(el, "vf-recovery-hour");
  await vi.waitFor(() => expect(q(entry, "[data-test=clock-wait]")).not.toBeNull());
  expect(get).toHaveBeenCalledTimes(1);
  proof.cookie = false;
  await vi.advanceTimersByTimeAsync(15_000);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.passkey_again")));
  expect(get).toHaveBeenCalledTimes(1);
  vi.useRealTimers();
  // The page's message is the only one: the clock step adds none of its own.
  const clockActions = q<HTMLElement & { error: string }>(entry, "wt-form-actions");
  await entry.updateComplete;
  expect(clockActions.error).toBe("");
  // The choice of method is drawn.
  const method = q<LitElement & { value: string }>(el, '[name="handover-sign-in-method"]');
  expect(method).not.toBeNull();
  expect(method.value).toBe("passkey");
  const again = q<HTMLElement & { disabled: boolean }>(entry, "[data-test=compare]");
  await vi.waitFor(() => expect(again.disabled).toBe(false));
  // The sentence says what failed and names no button.
  expect(actions(el)).toBe(
    "Your passkey needs checking again before this box can continue. Use your passkey again, or use your password.",
  );
  expect(actions(el)).not.toContain(again.textContent!.trim());
  return { el, entry, get, posts, again };
}

it("an automatic check of the clocks that the box refuses for want of the passkey opens no prompt; the clock step's Try again opens one", async () => {
  const { el, get, again, posts } = await clockCheckNeedingPress();
  again.click();
  await vi.waitFor(() => expect(posts.some(({ path }) => path.endsWith("/activate"))).toBe(true));
  expect(get).toHaveBeenCalledTimes(2);
  expect(actions(el)).not.toContain(t("handover.emergency.passkey_again"));
});

it("after an automatic check of the clocks needs the passkey, choosing the password and Try again sends the password", async () => {
  const { el, get, posts, again } = await clockCheckNeedingPress();
  await chooseMethod(el, "password");
  await edit(el, "handover-password", signIn.password);
  await edit(el, "handover-code", signIn.totp);
  const sent = posts.length;
  again.click();
  await vi.waitFor(() => expect(posts.some(({ path }) => path.endsWith("/activate"))).toBe(true));
  expect(get).toHaveBeenCalledTimes(1);
  const preparations = posts.slice(sent).filter(({ path }) => path.endsWith("/preparation"));
  expect(preparations.length).toBeGreaterThan(0);
  for (const { body } of preparations) expect(body.signIn).toEqual(signIn);
});

it("a click in the clock step that sends nothing lets no prompt open for an automatic check already under way", async () => {
  const get = stubPasskey();
  const proof = newProof();
  const hold: { gate?: Promise<void> } = {};
  const { el, posts } = await mount({
    proof,
    secondClockMissing: 1,
    preparationGate: () => hold.gate ?? Promise.resolve(),
  });
  await choosePasskey(el);
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
  await declarationFields(el);
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  q(el, "[data-test=emergency-declare]").click();
  await startVenue(el);
  const entry = q<LitElement>(el, "vf-recovery-hour");
  await vi.waitFor(() => expect(q(entry, "[data-test=clock-wait]")).not.toBeNull());
  expect(get).toHaveBeenCalledTimes(1);
  let open!: () => void;
  hold.gate = new Promise<void>((resolve) => (open = resolve));
  proof.cookie = false;
  const sent = posts.length;
  await vi.advanceTimersByTimeAsync(15_000);
  await vi.waitFor(() => expect(posts).toHaveLength(sent + 1));
  q(entry, "[data-test=clock-wait]").click();
  open();
  await vi.waitFor(() =>
    expect(
      get.mock.calls.length > 1 || actions(el).includes(t("handover.emergency.passkey_again")),
    ).toBe(true),
  );
  expect(get).toHaveBeenCalledTimes(1);
});

it("a passkey refusal that arrives once the tab is hidden opens no prompt, and Use your passkey then opens one", async () => {
  const get = stubPasskey();
  const { el } = await mount({ proof: newProof() });
  await toMethods(el);
  let hidden = false;
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() =>
    hidden ? "hidden" : "visible",
  );
  q(el, "[data-test=sign-in-passkey]").click();
  hidden = true;
  await vi.waitFor(() =>
    expect(
      get.mock.calls.length > 0 || actions(el).includes(t("handover.emergency.passkey_again")),
    ).toBe(true),
  );
  expect(get).not.toHaveBeenCalled();
  hidden = false;
  const passkey = q<HTMLElement & { disabled: boolean }>(el, "[data-test=sign-in-passkey]");
  await vi.waitFor(() => expect(passkey.disabled).toBe(false));
  passkey.click();
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
  expect(get).toHaveBeenCalledTimes(1);
});

it("a passkey challenge that arrives once the tab is hidden opens no prompt", async () => {
  const get = stubPasskey();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const challengeGate = vi.fn(() => gate);
  const { el } = await mount({ proof: newProof(), challengeGate });
  await choosePasskey(el);
  await vi.waitFor(() => expect(challengeGate).toHaveBeenCalledTimes(1));
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  release();
  await vi.waitFor(() =>
    expect(
      get.mock.calls.length > 0 || actions(el).includes(t("handover.emergency.passkey_again")),
    ).toBe(true),
  );
  expect(get).not.toHaveBeenCalled();
});

it("the copy's check after the spare catches up, made by itself, opens no prompt when the proof has lapsed", async () => {
  const get = stubPasskey();
  const { el } = await mount({
    proof: newProof(),
    takes: ["catching-up", "taken"],
    proofLapsesAtTaken: true,
  });
  await choosePasskey(el);
  await vi.waitFor(
    () =>
      expect(
        get.mock.calls.length > 1 || actions(el).includes(t("handover.emergency.passkey_again")),
      ).toBe(true),
    { timeout: 5000 },
  );
  expect(get).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(q(el, "[data-test=sign-in-passkey]")).not.toBeNull());
});

/** Backup choices sent with a passkey answer. */
const passkeyBackups = (posts: { path: string; body: Record<string, unknown> }[]) =>
  posts.filter(
    ({ path, body }) =>
      path.endsWith("/emergency/backup") &&
      typeof body.signIn === "object" &&
      body.signIn !== null &&
      "passkey" in body.signIn,
  ).length;
it("a backup chosen while the box restarts may open the prompt though the restart wait checks again before its answer", async () => {
  const get = stubPasskey();
  const proof = newProof();
  const hold: { gate?: Promise<void> } = {};
  const { el, posts } = await mount({
    proof,
    takes: ["taken", "catching-up", "restarting"],
    later: failedAutomaticCopy,
    olderBackup: true,
    backupGate: () => hold.gate ?? Promise.resolve(),
  });
  await choosePasskey(el);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.copy_unchecked")));
  await useDifferentCopy(el);
  q(el, "[data-test=emergency-preview]").click();
  await vi.waitFor(() => catchingUp(el));
  chooseDriveFile(el, OLDER_DRIVE_BACKUP);
  await vi.waitFor(
    () => expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.followed_restarting")),
    { timeout: 5000 },
  );
  // A first Use this backup asks for the older backup's master key.
  q(el, "[data-test=emergency-backup]").click();
  await vi.waitFor(() => expect(keyField(el)).not.toBeNull());
  await typeBackupMasterKey(el, OLDER_MASTER_KEY);
  expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.followed_restarting"));
  const last = (step: string) => posts.map(({ path }) => path.endsWith(step)).lastIndexOf(true);
  await vi.waitFor(() => expect(last("/preview")).toBeGreaterThan(last("/followed")));
  const prompts = get.mock.calls.length;
  const checks = previews(posts);
  let open!: () => void;
  hold.gate = new Promise<void>((resolve) => (open = resolve));
  const backup = q<HTMLElement & { disabled: boolean }>(el, "[data-test=emergency-backup]");
  expect(backup.disabled).toBe(false);
  backup.click();
  // The restart wait checks again 2 seconds on, while the backup's answer is still awaited.
  await vi.waitFor(() => expect(previews(posts)).toBe(checks + 1), { timeout: 5000 });
  const sentBefore = passkeyBackups(posts);
  proof.cookie = false;
  open();
  // While the box restarts the page draws no message, so the refusal is read where it is kept.
  const refusal = () => Reflect.get(el, "actionError") as string;
  await vi.waitFor(() =>
    expect(
      passkeyBackups(posts) > sentBefore || refusal() === t("handover.emergency.passkey_again"),
    ).toBe(true),
  );
  expect(refusal()).not.toBe(t("handover.emergency.passkey_again"));
  expect(get).toHaveBeenCalledTimes(prompts + 1);
  expect(passkeyBackups(posts)).toBe(sentBefore + 1);
});

it("Continue on a sign-in Ready to switch reopened moves focus to the choice of method", async () => {
  const { el } = await mount({ expired: true });
  await authenticate(el);
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.code_expired")));
  q(el, "[data-test=change-email]").click();
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-preview]")).not.toBeNull());
  await edit(el, "handover-email", signIn.email);
  q(el, "[data-test=emergency-preview]").click();
  const method = await vi.waitFor(() => {
    const found = q(el, '[name="handover-sign-in-method"]');
    expect(found).not.toBeNull();
    return found;
  });
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(method));
});

it("starts no passkey offer once the page is left, and offers it again on the sign-in of the page restored", async () => {
  const { autofills } = stubAutofill();
  const { el } = await mount({ proof: newProof() });
  // Each offer first asks whether the browser can offer a passkey in the field, in the same turn.
  const asked = () =>
    vi.mocked(PublicKeyCredential.isConditionalMediationAvailable).mock.calls.length;
  await vi.waitFor(() => expect(autofills).toHaveLength(1));
  const before = asked();
  window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
  await el.updateComplete;
  expect(autofills[0]!.request.signal!.aborted).toBe(true);
  expect(asked()).toBe(before);
  window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  // A restored page checks the main box again, then explains the switch before the sign-in.
  await startSwitching(el);
  await vi.waitFor(() => expect(autofills).toHaveLength(2));
});

it("renews no passkey offer while the page is hidden, and offers it again once it shows", async () => {
  const { autofills } = stubAutofill();
  const proof = newProof();
  const { el } = await mount({ proof, explanation: true });
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  await startSwitching(el);
  await vi.waitFor(() => expect(autofills).toHaveLength(1));
  let hidden = true;
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() =>
    hidden ? "hidden" : "visible",
  );
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() => expect(autofills[0]!.request.signal!.aborted).toBe(true));
  // A hidden page still redraws, as when its progress is read again.
  const asked = () =>
    vi.mocked(PublicKeyCredential.isConditionalMediationAvailable).mock.calls.length;
  const before = asked();
  el.requestUpdate();
  await el.updateComplete;
  expect(asked()).toBe(before);
  await vi.advanceTimersByTimeAsync(180_000);
  expect(proof.issued.size).toBe(1);
  expect(autofills).toHaveLength(1);
  hidden = false;
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() => expect(autofills).toHaveLength(2));
  expect(autofills[1]!.request.signal!.aborted).toBe(false);
});

it("waits to renew the passkey offer while the email field has focus, and renews it when the field loses focus", async () => {
  const { autofills } = stubAutofill();
  const { el } = await mount({ proof: newProof(), explanation: true });
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  await startSwitching(el);
  await vi.waitFor(() => expect(autofills).toHaveLength(1));
  const field = q<LitElement>(el, '[name="handover-email"]');
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("input")!;
  input.focus();
  await vi.advanceTimersByTimeAsync(90_000);
  expect(autofills).toHaveLength(1);
  expect(autofills[0]!.request.signal!.aborted).toBe(false);
  input.blur();
  await vi.waitFor(() => expect(autofills).toHaveLength(2));
  expect(autofills[0]!.request.signal!.aborted).toBe(true);
});

it("a passkey challenge that arrives after the page is left opens no prompt", async () => {
  const get = stubPasskey();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const challengeGate = vi.fn(() => gate);
  const { el } = await mount({ proof: newProof(), challengeGate });
  await choosePasskey(el);
  await vi.waitFor(() => expect(challengeGate).toHaveBeenCalledTimes(1));
  window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
  release();
  await vi.waitFor(() => expect(Reflect.get(el, "busy")).toBe(false));
  expect(get).not.toHaveBeenCalled();
});

it("the method step names the email for a password manager in a field nobody can reach, and labels Change by what it changes", async () => {
  const { el } = await mount();
  await toMethods(el);
  const username = q<HTMLInputElement>(el, 'input[autocomplete="username"]');
  expect(username.name).toBe("username");
  expect(username.value).toBe(signIn.email);
  expect(username.readOnly).toBe(true);
  expect(username.tabIndex).toBe(-1);
  expect(username.getAttribute("aria-hidden")).toBe("true");
  expect(username.getBoundingClientRect().width).toBeLessThanOrEqual(1);
  const password = q(el, '[name="handover-password"]');
  expect(username.compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
  const change = q<LitElement>(el, "[data-test=change-email]");
  await change.updateComplete;
  expect(change.shadowRoot!.querySelector("button")!.getAttribute("aria-label")).toBe(
    t("handover.emergency.change_email_label"),
  );
});

it("Continue refuses an address the email field itself calls malformed, and says why beside it", async () => {
  const { el, posts } = await mount();
  await edit(el, "handover-email", "owner@");
  q(el, "[data-test=emergency-preview]").click();
  const email = q<LitElement & { error: string }>(el, '[name="handover-email"]');
  await vi.waitFor(() => expect(email.error).toBe(t("handover.email_invalid")));
  expect(actions(el)).toBe("");
  expect(q(el, "[data-test=sign-in-passkey]")).toBeNull();
  expect(posts).toEqual([]);
});

it("Use your passkey opens one prompt when the box asks for it, and none when its proof is enough", async () => {
  const get = stubPasskey();
  const proof = newProof();
  const first = await mount({ proof });
  await choosePasskey(first.el);
  await vi.waitFor(() => expect(q(first.el, "[data-test=emergency-copy]")).not.toBeNull());
  expect(get).toHaveBeenCalledTimes(1);
  expect(get.mock.calls[0]![0]!.mediation).not.toBe("conditional");
  cleanupWidgets();
  expect(proof.cookie).toBe(true);
  const { el, posts } = await mount({ proof });
  await choosePasskey(el);
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
  expect(get).toHaveBeenCalledTimes(1);
  expect(posts.every(({ body }) => body.signIn === undefined)).toBe(true);
});

it("Sign in with password sends the email, password and code", async () => {
  const { el, posts } = await mount();
  await passwordSignIn(el, signIn.email, signIn.password, signIn.totp);
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
  expect(posts[0]!.path.endsWith("/preview")).toBe(true);
  expect(posts[0]!.body.signIn).toEqual(signIn);
});

it("a refused sign-in goes back to how to sign in, keeping the email, and does not say whether the account exists", async () => {
  const { el } = await mount({ refusal: "password.invalid", takes: ["password.invalid"] });
  await passwordSignIn(el, signIn.email, "mistyped", signIn.totp);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.sign_in_failed")));
  expect(heading(el)).toBe(t("handover.emergency.sign_in_heading"));
  expect(q(el, "[data-test=sign-in-passkey]")).not.toBeNull();
  expect(q(el, '[name="handover-email"]')).toBeNull();
  expect(q(el, "[data-test=sign-in-email]").textContent).toContain(signIn.email);
  expect(actions(el)).toBe(t("handover.emergency.sign_in_failed"));
  expect(actions(el)).not.toContain(signIn.email);
});

it("a passkey the browser refuses at this address names the box's address as a link", async () => {
  stubPasskey();
  const origin = "https://box-a1.waitron.local";
  const { el } = await mount({
    proof: newProof(),
    challengeSite: { rpId: "waitron.local", origin },
  });
  await choosePasskey(el);
  const words = format("handover.emergency.passkey_wrong_address", { address: origin });
  await vi.waitFor(() => expect(actions(el)).toBe(words));
  const message =
    el.shadowRoot!.querySelector(".form-message") ??
    q(el, "wt-form-actions").shadowRoot!.querySelector("[data-error]")!;
  expect(message.querySelector("a")?.getAttribute("href")).toBe(origin);
});

it("a passkey the browser refuses at this address while the drives are read names the box's address", async () => {
  stubPasskey();
  const proof = newProof();
  const options: NonNullable<Parameters<typeof mount>[0]> = { proof, later: failedAutomaticCopy };
  const { el } = await mount(options);
  await choosePasskey(el);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.copy_unchecked")));
  await useDifferentCopy(el);
  await driveRadios(el);
  const origin = "https://box-a1.waitron.local";
  options.challengeSite = { rpId: "waitron.local", origin };
  proof.cookie = false;
  driveList(el).shadowRoot!.querySelector<HTMLElement>("[data-test=look-again]")!.click();
  const words = format("handover.emergency.passkey_wrong_address", { address: origin });
  await vi.waitFor(() => expect(actions(el)).toBe(words));
  const message =
    el.shadowRoot!.querySelector(".form-message") ??
    q(el, "wt-form-actions").shadowRoot!.querySelector("[data-error]")!;
  expect(message.querySelector("a")?.getAttribute("href")).toBe(origin);
});

it("a refused passkey challenge carrying an address keeps the failed sign-in's words", async () => {
  const get = stubPasskey();
  const { el } = await mount({
    proof: newProof(),
    challengeRefusal: {
      error: { code: "server.internal", params: { address: "https://box-a1.waitron.local" } },
    },
  });
  await choosePasskey(el);
  await vi.waitFor(() => expect(actions(el)).toBe(t("handover.emergency.passkey_failed")));
  expect(get.mock.calls.filter(([request]) => request?.mediation !== "conditional")).toEqual([]);
});

it("a passkey refused as insecure at this page's own host keeps the failed sign-in's words", async () => {
  vi.spyOn(navigator.credentials, "get").mockImplementation(async (request) => {
    if (request?.mediation === "conditional") return cancelledOnly(request);
    throw new DOMException("refused", "SecurityError");
  });
  const { el } = await mount({ proof: newProof() });
  await choosePasskey(el);
  await vi.waitFor(() => expect(actions(el)).toBe(t("handover.emergency.passkey_failed")));
});

it("on Ready to switch, a passkey the browser refuses at this address names the box's address and opens the sign-in", async () => {
  stubPasskey();
  const proof = newProof();
  const options: NonNullable<Parameters<typeof mount>[0]> = { proof };
  const { el } = await mount(options);
  await choosePasskey(el);
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
  await declarationFields(el);
  expect(q(el, '[name="handover-sign-in-method"]')).toBeNull();
  const origin = "https://box-a1.waitron.local";
  options.challengeSite = { rpId: "waitron.local", origin };
  proof.cookie = false;
  q(el, "[data-test=emergency-declare]").click();
  const words = format("handover.emergency.passkey_wrong_address", { address: origin });
  await vi.waitFor(() => expect(actions(el)).toBe(words));
  expect(heading(el)).toBe(t("handover.emergency.ready_heading"));
  expect(q(el, '[name="handover-sign-in-method"]')).not.toBeNull();
});

it("on Ready to switch, a sign-in a refusal opened only chooses the method, and Switch to this box sends it with one more prompt", async () => {
  const get = stubPasskey();
  const proof = newProof();
  const { el, posts } = await mount({ proof });
  await choosePasskey(el);
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
  await declarationFields(el);
  proof.cookie = false;
  proof.refusals = ["passkey.verification_failed"];
  q(el, "[data-test=emergency-declare]").click();
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.passkey_failed")));
  expect(get).toHaveBeenCalledTimes(2);
  expect(heading(el)).toBe(t("handover.emergency.ready_heading"));
  const declared = posts.filter(({ path }) => path.endsWith("/declare")).length;
  const sent = posts.length;
  expect(q(el, "[data-test=sign-in-passkey]")).toBeNull();
  expect(q(el, "[data-test=sign-in-password]")).toBeNull();
  const method = q<LitElement & { value: string }>(el, '[name="handover-sign-in-method"]');
  expect(method.value).toBe("passkey");
  expect(q(el, '[name="handover-password"]')).toBeNull();
  await chooseMethod(el, "password");
  expect(method.value).toBe("password");
  expect(q(el, '[name="handover-password"]')).not.toBeNull();
  const retry = q<HTMLButtonElement>(el, "[data-test=emergency-declare]");
  expect(retry.disabled).toBe(false);
  retry.click();
  const password = q<HTMLElement & { error: string }>(el, '[name="handover-password"]');
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(password));
  expect(password.error).toBe(EMPTY_REQUIRED);
  expect(actions(el)).toBe(invalidFieldsMessage(1));
  expect(retry.disabled).toBe(true);
  expect(posts).toHaveLength(sent);
  await chooseMethod(el, "passkey");
  expect(q(el, '[name="handover-password"]')).toBeNull();
  expect(posts).toHaveLength(sent);
  expect(get).toHaveBeenCalledTimes(2);
  const declare = q<HTMLElement & { disabled: boolean }>(el, "[data-test=emergency-declare]");
  await vi.waitFor(() => expect(declare.disabled).toBe(false));
  declare.click();
  await startVenue(el);
  expect(get).toHaveBeenCalledTimes(3);
  // The declaration already sent checks the copy first, so the prompt comes at that check.
  expect(posts.filter(({ path }) => path.endsWith("/declare")).length).toBe(declared + 1);
});

it("on Ready to switch, a passkey picked from the email field only chooses the passkey, and Switch to this box sends it", async () => {
  const { autofills, prompts } = stubAutofill();
  const { el, posts } = await mount({ proof: newProof(), expired: true });
  await authenticate(el);
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.code_expired")));
  const offered = autofills.length;
  q(el, "[data-test=change-email]").click();
  await vi.waitFor(() => expect(autofills).toHaveLength(offered + 1));
  const sent = posts.length;
  autofills.at(-1)!.pick();
  await vi.waitFor(() =>
    expect(q<LitElement & { value: string }>(el, '[name="handover-sign-in-method"]')?.value).toBe(
      "passkey",
    ),
  );
  expect(heading(el)).toBe(t("handover.emergency.ready_heading"));
  expect(posts).toHaveLength(sent);
  const declare = q<HTMLElement & { disabled: boolean }>(el, "[data-test=emergency-declare]");
  await vi.waitFor(() => expect(declare.disabled).toBe(false));
  declare.click();
  await startVenue(el);
  expect(prompts()).toBe(0);
  const picked = posts.slice(sent).find(({ body }) => body.signIn !== undefined)!;
  expect(Object.keys(picked.body.signIn as object)).toEqual(["passkey"]);
});

it("on Ready to switch with no email typed, the passkey asks for no email and the password asks for one", async () => {
  const { autofills } = stubAutofill();
  const proof = newProof();
  const { el, posts } = await mount({ proof });
  await vi.waitFor(() => expect(autofills).toHaveLength(1));
  autofills[0]!.pick();
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
  await declarationFields(el);
  proof.cookie = false;
  proof.refusals = ["passkey.verification_failed"];
  q(el, "[data-test=emergency-declare]").click();
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.passkey_failed")));
  expect(heading(el)).toBe(t("handover.emergency.ready_heading"));
  expect(q(el, '[name="handover-email"]')).toBeNull();
  expect(q(el, "[data-test=sign-in-email]")).toBeNull();
  await chooseMethod(el, "password");
  const email = q<LitElement & { required: boolean }>(el, '[name="handover-email"]');
  expect(email.required).toBe(true);
  expect(q(el, '[name="handover-password"]')).not.toBeNull();
  const retry = q<HTMLButtonElement>(el, "[data-test=emergency-declare]");
  const sent = posts.length;
  expect(retry.disabled).toBe(false);
  retry.click();
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(email));
  expect(actions(el)).toBe(invalidFieldsMessage(2));
  expect(retry.disabled).toBe(true);
  expect(posts).toHaveLength(sent);
});

/** Chooses how to sign in where a later button sends the sign-in. */
async function chooseMethod(el: SetupHandoverScreen, method: "password" | "passkey") {
  const methods = q<LitElement>(el, '[name="handover-sign-in-method"]');
  await methods.updateComplete;
  methods
    .shadowRoot!.querySelectorAll<HTMLButtonElement>("button")
    [method === "password" ? 0 : 1]!.click();
  await el.updateComplete;
}

it("a passkey switch unlocks once and the later steps lean on the proof, through to activation", async () => {
  const get = stubPasskey();
  const { el, posts } = await mount({ proof: newProof() });
  await choosePasskey(el);
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await startVenue(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.done_heading")),
  );
  expect(get).toHaveBeenCalledTimes(1);
  const steps = posts.map(({ path, body }) => [
    path.split("/").at(-1),
    body.signIn === undefined ? "none" : "passkey" in (body.signIn as object) ? "passkey" : "other",
  ]);
  expect(steps.slice(0, 4)).toEqual([
    ["preview", "none"],
    ["preview", "passkey"],
    ["followed", "none"],
    ["preview", "none"],
  ]);
  expect(steps.slice(4).every(([, signIn]) => signIn === "none")).toBe(true);
  expect(steps.slice(4).map(([step]) => step)).toEqual(
    expect.arrayContaining(["declare", "preparation", "activate"]),
  );
});

it("a reload after the take carries on with the proof, without a new unlock", async () => {
  const get = stubPasskey();
  const proof = newProof();
  const first = await mount({ proof });
  await choosePasskey(first.el);
  await vi.waitFor(() => expect(q(first.el, "[data-test=emergency-copy]")).not.toBeNull());
  expect(first.posts.some(({ path }) => path.endsWith("/followed"))).toBe(true);
  cleanupWidgets();
  const { el } = await mount({ proof });
  await choosePasskey(el);
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
  expect(get).toHaveBeenCalledTimes(1);
});

it("never writes the passkey answer to the address or to storage", async () => {
  stubPasskey();
  const { el, posts } = await mount({ proof: newProof() });
  await choosePasskey(el);
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
  const answer = posts.find(({ body }) => body.signIn !== undefined)!.body.signIn as {
    passkey: { response: { clientDataJSON: string } };
  };
  const written = [
    location.href,
    JSON.stringify({ ...localStorage }),
    JSON.stringify({ ...sessionStorage }),
  ];
  for (const place of written) {
    expect(place).not.toContain(answer.passkey.response.clientDataJSON);
    expect(place).not.toContain("chal0000");
  }
});

it("a refused passkey, or a lapsed proof, offers the passkey again rather than ending the switch", async () => {
  const get = stubPasskey();
  const proof = newProof();
  const { el } = await mount({ proof });
  await choosePasskey(el);
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
  await declarationFields(el);
  proof.cookie = false;
  proof.refusals = ["passkey.verification_failed"];
  q(el, "[data-test=emergency-declare]").click();
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.passkey_failed")));
  expect(get).toHaveBeenCalledTimes(2);
  expect(q<LitElement & { value: string }>(el, '[name="handover-sign-in-method"]').value).toBe(
    "passkey",
  );
  const declare = q<HTMLElement & { disabled: boolean }>(el, "[data-test=emergency-declare]");
  await vi.waitFor(() => expect(declare.disabled).toBe(false));
  declare.click();
  await startVenue(el);
  expect(get).toHaveBeenCalledTimes(3);
});

it("a passkey prompt the person cancels says the passkey did not sign in, and sends no answer", async () => {
  const get = vi
    .spyOn(navigator.credentials, "get")
    .mockRejectedValue(new DOMException("The operation was cancelled.", "NotAllowedError"));
  const { el, posts } = await mount({ proof: newProof() });
  await choosePasskey(el);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.passkey_failed")));
  expect(get).toHaveBeenCalledTimes(1);
  expect(q(el, "[data-test=emergency-copy]")).toBeNull();
  const again = q<HTMLElement & { disabled: boolean }>(el, "[data-test=sign-in-passkey]");
  expect(again).not.toBeNull();
  await vi.waitFor(() => expect(again.disabled).toBe(false));
  expect(q(el, '[name="handover-password"]')).not.toBeNull();
  expect(posts.map(({ path }) => path.split("/").at(-1))).toEqual(["preview"]);
  expect(posts.every(({ body }) => body.signIn === undefined)).toBe(true);
});

it("with no internet time, a passkey switch confirms the time, and a proof lapsed by the select asks for the passkey again", async () => {
  const get = stubPasskey();
  const { el, posts } = await mount({
    proof: newProof(),
    noInternetTime: true,
    proofLapsesAtSelect: true,
  });
  const selects = () =>
    posts
      .filter(
        ({ path, body }) =>
          path.endsWith("/preparation") &&
          (body.proposal as { action: string }).action === "select",
      )
      .map(({ body }) => [
        body.proposal,
        body.signIn === undefined
          ? "none"
          : "passkey" in (body.signIn as object)
            ? "passkey"
            : "other",
      ]);
  await choosePasskey(el);
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await startVenue(el);
  const entry = q<LitElement>(el, "vf-recovery-hour");
  await vi.waitFor(() => expect(q(entry, "[data-test=confirm-time]")).not.toBeNull());
  expect(selects()).toEqual([]);
  expect(get).toHaveBeenCalledTimes(1);
  q(entry, "[data-test=confirm-time]").click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.done_heading")),
  );
  const confirmed = { action: "select", comparisonId: "comparison", confirmed: true };
  expect(selects()).toEqual([
    [confirmed, "none"],
    [confirmed, "passkey"],
  ]);
  expect(
    posts
      .filter(({ path }) => path.endsWith("/preparation"))
      .map(({ body }) => (body.proposal as { action: string }).action),
  ).toEqual([
    "clock-challenge",
    "compare-clocks",
    "clock-challenge",
    "compare-clocks",
    "select",
    "select",
  ]);
  expect(get).toHaveBeenCalledTimes(2);
});

/** Each step a passkey answer was sent to, with the challenge it answered. */
const passkeySteps = (posts: { path: string; body: Record<string, unknown> }[]) =>
  posts
    .filter(({ body }) => body.signIn !== undefined)
    .map(({ path, body }) => {
      const { clientDataJSON } = (
        body.signIn as { passkey: { response: { clientDataJSON: string } } }
      ).passkey.response;
      const client = clientDataJSON.replace(/-/g, "+").replace(/_/g, "/");
      return [
        path.split("/").at(-1),
        (JSON.parse(atob(client)) as { challenge: string }).challenge,
      ];
    });

it("a passkey the held copy does not know goes on to the take with the same answer", async () => {
  const get = stubPasskey();
  const proof = newProof();
  proof.refusals = ["passkey.not_registered"];
  const { el, posts } = await mount({ proof, takes: ["restarting"] });
  await choosePasskey(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.followed_restarting")),
  );
  const sent = passkeySteps(posts);
  expect(sent.map(([step]) => step)).toEqual(["preview", "followed"]);
  expect(sent[0]![1]).toBe(sent[1]![1]);
  expect(get).toHaveBeenCalledTimes(1);
});

it("a passkey answer the held copy does not know, refused after the page was left, is not kept", async () => {
  const get = stubPasskey();
  const proof = newProof();
  proof.refusals = ["passkey.not_registered"];
  let release!: () => void;
  const passkeyPreviewGate = new Promise<void>((resolve) => (release = resolve));
  const { el, posts } = await mount({ proof, passkeyPreviewGate, takes: ["restarting"] });
  await choosePasskey(el);
  try {
    await vi.waitFor(() => expect(passkeySteps(posts)).toEqual([["preview", "chal0000"]]));
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
  } finally {
    release();
  }
  window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  await vi.waitFor(() => expect(Reflect.get(el, "busy")).toBe(false));
  expect(posts.some(({ path }) => path.endsWith("/followed"))).toBe(false);
  const next = posts.length;
  // A restored page explains the switch again, then goes back to the sign-in's methods.
  await vi.waitFor(() => expect(q(el, "[data-test=start-switching]")).not.toBeNull());
  q(el, "[data-test=start-switching]").click();
  const again = () => q<HTMLElement & { disabled: boolean }>(el, "[data-test=sign-in-passkey]");
  await vi.waitFor(() => expect(again()?.disabled).toBe(false));
  again().click();
  await vi.waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  await vi.waitFor(() =>
    expect(passkeySteps(posts.slice(next))[0]).toEqual(["preview", "chal0001"]),
  );
});

it("a passkey the held copy refuses as a wrong key goes on to the take with a fresh answer", async () => {
  const get = stubPasskey();
  const proof = newProof();
  proof.refusals = ["passkey.verification_failed"];
  const { el, posts } = await mount({ proof, takes: ["restarting"] });
  await choosePasskey(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.followed_restarting")),
  );
  const sent = passkeySteps(posts);
  expect(sent.map(([step]) => step)).toEqual(["preview", "followed"]);
  expect(sent[0]![1]).not.toBe(sent[1]![1]);
  expect(get).toHaveBeenCalledTimes(2);
});

it("a kept passkey answer the take refuses as lapsed is asked for once more", async () => {
  const get = stubPasskey();
  const proof = newProof();
  proof.refusals = ["passkey.not_registered"];
  proof.unknownLapses = true;
  const { el, posts } = await mount({ proof, takes: ["restarting"] });
  await choosePasskey(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.followed_restarting")),
  );
  const sent = passkeySteps(posts);
  expect(sent.map(([step]) => step)).toEqual(["preview", "followed", "followed"]);
  expect(sent[1]![1]).toBe(sent[0]![1]);
  expect(sent[2]![1]).not.toBe(sent[0]![1]);
  expect(get).toHaveBeenCalledTimes(2);
});

it.each(["passkey.not_registered", "passkey.verification_failed"])(
  "a passkey the take also refuses with %s says the passkey did not sign in",
  async (code) => {
    stubPasskey();
    const proof = newProof();
    proof.refusals = [code, code];
    const { el, posts } = await mount({ proof, takes: ["restarting"] });
    await choosePasskey(el);
    await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.passkey_failed")));
    // The held copy's unknown answer goes on to the take; a wrong key's is asked for afresh.
    expect(posts.filter(({ path }) => path.endsWith("/followed"))).toHaveLength(
      code === "passkey.not_registered" ? 1 : 2,
    );
  },
);

it("a passkey answer the held copy did not know still signs in after catching up for over two minutes", async () => {
  const get = stubPasskey();
  const proof = newProof();
  proof.refusals = ["passkey.not_registered"];
  const { el, posts } = await mount({
    proof,
    takes: [...Array<string>(66).fill("catching-up"), "restarting"],
  });
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
  });
  await choosePasskey(el);
  await vi.waitFor(() => catchingUp(el));
  // The held copy's answer goes on to 66 takes that wait while catching up, then the one caught up.
  while (followedTakes(posts) < 67) {
    const sent = followedTakes(posts);
    await vi.advanceTimersByTimeAsync(2000);
    await vi.waitFor(() => expect(followedTakes(posts)).toBeGreaterThan(sent));
  }
  vi.useRealTimers();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.followed_restarting")),
  );
  expect(actions(el)).not.toContain(t("handover.emergency.passkey_lapsed"));
  expect(get).toHaveBeenCalledTimes(1);
});

it("one passkey prompt covers a catch-up that lasts over 15 minutes with the page open", async () => {
  const get = stubPasskey();
  const proof = newProof();
  proof.refusals = ["passkey.not_registered"];
  const { el, posts } = await mount({
    proof,
    takes: [...Array<string>(4).fill("catching-up"), "restarting"],
  });
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
  });
  await choosePasskey(el);
  await vi.waitFor(() => catchingUp(el));
  const started = Date.now();
  // Each later take comes 5 minutes after the one before: 20 minutes in all, under 15 between any two.
  while (followedTakes(posts) < 5) {
    const sent = followedTakes(posts);
    vi.setSystemTime(Date.now() + 5 * 60_000);
    await vi.advanceTimersByTimeAsync(2000);
    await vi.waitFor(() => expect(followedTakes(posts)).toBeGreaterThan(sent));
  }
  expect(Date.now() - started).toBeGreaterThan(15 * 60_000);
  vi.useRealTimers();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.followed_restarting")),
  );
  expect(actions(el)).not.toContain(t("handover.emergency.passkey_lapsed"));
  expect(get).toHaveBeenCalledTimes(1);
});

it("a kept passkey answer the spare has forgotten by a later catch-up request says so, and checking again asks anew", async () => {
  const get = stubPasskey();
  const proof = newProof();
  proof.refusals = ["passkey.not_registered"];
  proof.unknownLapses = true;
  const { el, posts } = await mount({ proof, takes: ["catching-up", "restarting"] });
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
  });
  await choosePasskey(el);
  await vi.waitFor(() => catchingUp(el));
  await vi.advanceTimersByTimeAsync(2000);
  await vi.waitFor(() => expect(followedTakes(posts)).toBe(2));
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.passkey_lapsed")));
  expect(actions(el)).not.toContain(t("handover.emergency.passkey_failed"));
  expect(get).toHaveBeenCalledTimes(1);
  vi.useRealTimers();
  const again = q<HTMLElement & { disabled: boolean }>(el, "[data-test=sign-in-passkey]");
  await vi.waitFor(() => expect(again.disabled).toBe(false));
  again.click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.followed_restarting")),
  );
  expect(get).toHaveBeenCalledTimes(2);
});

it("a passkey take the held copy refused, then sent to the held copy, keeps the take's explanation", async () => {
  stubPasskey();
  const proof = newProof();
  proof.refusals = ["passkey.not_registered"];
  const { el } = await mount({ proof, held: true, takes: ["handover.copy_predates_destination"] });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  await choosePasskey(el);
  await vi.waitFor(() =>
    expect(actions(el)).toContain(t("handover.emergency.followed_not_admitted")),
  );
  await vi.advanceTimersByTimeAsync(2000);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.textContent).not.toContain(t("handover.emergency.held_waiting")),
  );
  expect(proof.cookie).toBe(false);
  expect(actions(el)).toContain(t("handover.emergency.followed_not_admitted"));
  expect(actions(el)).toContain(t("handover.emergency.held_passkey_refused"));
  expect(actions(el)).not.toContain(t("handover.emergency.passkey_failed"));
  // The message asks for the password, so the sign-in's choice of method is back.
  expect(q(el, "[data-test=sign-in-password]")).not.toBeNull();
  expect(q(el, '[name="handover-password"]')).not.toBeNull();
});

it.each([
  [
    "en-GB",
    "This page isn't using a secure connection, so this box can't be switched from it. Open this box's own page at an address that starts with https://, then try again.",
  ],
  ["es-ES", handoverEs["handover.emergency.connection"]],
] as const)("only previews on a connection refusal in %s", async (locale, words) => {
  setLocale(locale);
  const { el, posts } = await mount({ refusal: "node.operation_page_required" });
  if (locale === "es-ES") expect(words).not.toContain("This page isn't using a secure connection");
  await passwordSignIn(el, signIn.email, signIn.password);
  await vi.waitFor(() => expect(actions(el)).toBe(words));
  expect(posts.map(({ path }) => path.split("/").at(-1))).toEqual(["preview"]);
});

const signInDrawn = (el: SetupHandoverScreen) =>
  [
    '[data-test=sign-in-passkey], [name="handover-sign-in-method"]',
    '[name="handover-email"], [data-test=sign-in-email]',
    '[name="handover-password"]',
    '[name="handover-code"]',
    "setup-drive-backups",
  ].map((selector) => el.shadowRoot!.querySelector(selector) !== null);
const leaveLink = (el: SetupHandoverScreen) =>
  el.shadowRoot!.querySelector<HTMLAnchorElement>(`a[href="/"]`)!;

it.each(["en-GB", "es-ES"])(
  "the sign-in page has no backup choice; Preparing the venue has no sign-in, and its backup link opens only the backup choice (%s)",
  async (locale) => {
    setLocale(locale);
    const { el } = await mount({ later: failedAutomaticCopy });
    expect(signInDrawn(el)).toEqual([false, true, false, false, false]);
    await toMethods(el);
    expect(signInDrawn(el)).toEqual([true, true, true, true, false]);
    await failAutomaticPreparation(el);
    expect(signInDrawn(el)).toEqual([false, false, false, false, false]);
    expect(el.shadowRoot!.textContent).not.toContain(t("handover.emergency.sign_in"));
    expect(el.shadowRoot!.textContent).not.toContain(t("handover.emergency.backup_intro"));
    const upload = q(el, "[data-test=use-backup-file]");
    expect(upload.textContent!.trim()).toBe(t("handover.emergency.use_backup_file"));
    expect(upload.getAttribute("variant")).toBe("link");
    upload.click();
    await el.updateComplete;
    expect(signInDrawn(el)).toEqual([false, false, false, false, true]);
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.backup_intro"));
    expect(q(el, "[data-test=use-backup-file]")).toBeNull();
  },
);

it("a folded sign-in is still sent with the declaration", async () => {
  const { el, posts } = await mount();
  await authenticate(el);
  expect(signInDrawn(el)).toEqual([false, false, false, false, false]);
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await startVenue(el);
  expect(posts.find(({ path }) => path.endsWith("/declare"))!.body.signIn).toEqual(signIn);
  expect(q(el, "[data-test=use-backup-file]")).toBeNull();
  expect(signInDrawn(el)).toEqual([false, false, false, false, false]);
});

it("Switch after Change with a valid email reveals the missing password without sending", async () => {
  const { el, posts } = await mount({ expired: true });
  await authenticate(el);
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.code_expired")));
  q(el, "[data-test=change-email]").click();
  await el.updateComplete;
  expect(q(el, '[name="handover-password"]')).toBeNull();
  const sent = posts.length;
  q(el, "[data-test=emergency-declare]").click();
  await el.updateComplete;
  const password = q<HTMLElement & { error: string }>(el, '[name="handover-password"]');
  expect(password).not.toBeNull();
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(password));
  expect(password.error).toBe(EMPTY_REQUIRED);
  expect(posts).toHaveLength(sent);
});

it("a refusal that needs the sign-in opens it again, before Declare", async () => {
  const { el } = await mount({ expired: true });
  await authenticate(el);
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.code_expired")));
  // Ready to switch draws the sign-in again; the backup choice stays on Preparing the venue.
  expect(heading(el)).toBe(t("handover.emergency.ready_heading"));
  expect(signInDrawn(el)).toEqual([true, true, true, true, false]);
  const code = q<LitElement>(el, '[name="handover-code"]');
  await code.updateComplete;
  expect(code.shadowRoot!.querySelector("input")!.value).toBe(signIn.totp);
});

it("an expired code at the clock check opens the sign-in again, without Use a backup file instead", async () => {
  const { el } = await mount({ saved: true, preparationRefusal: "password.invalid" });
  await authenticate(el);
  expect(signInDrawn(el)).toEqual([false, false, false, false, false]);
  q(el, "[data-test=authenticate]").click();
  await startVenue(el);
  await vi.waitFor(() => expect(actions(el)).toContain(t("handover.emergency.code_expired")));
  // After Switch to this box the copy cannot change, so the backup choice stays away.
  expect(signInDrawn(el)).toEqual([true, true, true, true, false]);
  expect(q(el, "[data-test=use-backup-file]")).toBeNull();
});

it("a successful start whose progress cannot be read asks for nothing until the step is pressed again", async () => {
  const { el } = await mount({ saved: true, alreadyActivated: true });
  await authenticate(el);
  q(el, "[data-test=authenticate]").click();
  await startVenue(el);
  expect(signInDrawn(el)).toEqual([false, false, false, false, false]);
  await startVenue(el);
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Can't reach the box."));
  expect(actions(el)).not.toContain(invalidFieldsMessage(1));
  expect(signInDrawn(el)).toEqual([false, false, false, false, false]);
  // Pressing the step again needs the password the start cleared, so the fields come back marked.
  q(el, "[data-test=authenticate]").click();
  await vi.waitFor(() => expect(signInDrawn(el)).toEqual([true, true, true, true, false]));
  expect(actions(el)).toBe("");
  expect(signInDrawn(el)).toEqual([true, true, true, true, false]);
  const password = q<LitElement & { error: string }>(el, '[name="handover-password"]');
  expect(password.error).toBe(EMPTY_REQUIRED);
  await password.updateComplete;
  expect(password.shadowRoot!.querySelector("input")!.value).toBe("");
});

it("a successful Switch folds a sign-in a refusal opened on Ready to switch", async () => {
  const { el } = await mount({ expired: true });
  await authenticate(el);
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await vi.waitFor(() => expect(signInDrawn(el)).toEqual([true, true, true, true, false]));
  q(el, "[data-test=emergency-declare]").click();
  await startVenue(el);
  expect(signInDrawn(el)).toEqual([false, false, false, false, false]);
});

it("after a fresh Switch the page shows only its progress, not the copy, its details or the saved sentence", async () => {
  const { el } = await mount({ secondClockMissing: 1 });
  await authenticate(el);
  expect(q(el, "[data-test=emergency-copy]")).not.toBeNull();
  await declarationFields(el);
  q(el, "[data-test=emergency-declare]").click();
  await startVenue(el);
  await vi.waitFor(() => expect(q(el, "[data-test=step-switch]")).not.toBeNull());
  expect(q(el, "[data-test=emergency-copy]")).toBeNull();
  expect(q(el, "[data-test=emergency-details]")).toBeNull();
  expect(el.shadowRoot!.querySelector("h2")).toBeNull();
  expect(el.shadowRoot!.textContent).not.toContain("The switch is saved and cannot be undone.");
});

it.each(["en-GB", "es-ES"])(
  "the main box's latest copy is named by its latest sale or order, without when this spare joined (%s)",
  async (locale) => {
    setLocale(locale);
    const changed = 1791000000000;
    const { el } = await mount({ followedChangeAtMs: changed });
    await authenticate(el);
    const copy = q(el, "[data-test=emergency-copy]").textContent!;
    expect(copy).toContain(t("handover.emergency.followed"));
    expect(copy).toContain("17:00 GMT+13");
    expect(copy).not.toContain(
      format("handover.emergency.spare_joined", {
        joined: copyJoined(locale),
      }),
    );
    expect(copy).not.toContain(t("handover.emergency.held_undated"));
  },
);

it("Enter on Use a backup file instead moves focus to the backup file list it reveals", async () => {
  const { el } = await mount({ later: failedAutomaticCopy });
  await failAutomaticPreparation(el);
  q(el, "[data-test=use-backup-file]").shadowRoot!.querySelector("button")!.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(driveList(el)));
});

it.each(["en-GB", "es-ES"])(
  "names the copy by its times, not its fingerprint, and asks the statements with nothing above them (%s)",
  async (locale) => {
    setLocale(locale);
    const { el } = await mount();
    await authenticate(el);
    const copy = q(el, "[data-test=emergency-copy]");
    expect(copy.textContent).not.toContain(preview.copy.identifier);
    expect(copy.textContent).toContain(t("handover.emergency.no_date"));
    await proceed(el);
    const statements = q(el, ".statements");
    expect(statements.previousElementSibling).toBeNull();
    expect(
      [...statements.querySelectorAll("label")].map((label) => label.textContent!.trim()),
    ).toEqual(
      (["sourceSwitchedOff", "noParallelRecovery", "missingTailAccepted"] as const).map(
        (key) => `${t(`handover.emergency.${key}`)}*`,
      ),
    );
  },
);

it.each(["en-GB", "es-ES"])(
  "the leave link says it goes back before Declare, and there is none after (%s)",
  async (locale) => {
    setLocale(locale);
    const { el } = await mount({ secondClockMissing: 1 });
    expect(leaveLink(el).textContent).toBe(t("handover.emergency.leave"));
    await authenticate(el);
    await proceed(el);
    expect(leaveLink(el).textContent).toBe(t("handover.emergency.leave"));
    await declarationFields(el);
    q(el, "[data-test=emergency-declare]").click();
    await startVenue(el);
    expect(leaveLink(el)).toBeNull();
    expect(q(el, "[data-test=go-back]")).toBeNull();
  },
);

it.each(["en-GB", "es-ES"])(
  "a resumed switch shows only its progress after sign-in, not the copy, its details, the reason or the time (%s)",
  async (locale) => {
    setLocale(locale);
    const { el } = await mount({ saved: true });
    await authenticate(el);
    expect(heading(el)).toBe(t("handover.emergency.switching_to"));
    expect(q(el, "[data-test=emergency-copy]")).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-disclosure")).toBeNull();
    expect(el.shadowRoot!.textContent).not.toContain(saved.reason);
    expect(el.shadowRoot!.querySelector(`a[href="${preview.sourceServersUrl}"]`)).toBeNull();
    q(el, "[data-test=authenticate]").click();
    await startVenue(el);
    expect(q(el, "[data-test=emergency-copy]")).toBeNull();
  },
);

/** The follow step shows as working while the page asks the take again every 2 seconds. */
function catchingUp(el: SetupHandoverScreen) {
  expect(step(el, "follow")).toBe("working");
  expect(Reflect.get(el, "following")).toBe(true);
}
const step = (el: SetupHandoverScreen, name: "follow" | "check") =>
  el.shadowRoot!.querySelector(`[data-test=step-${name}]`)?.getAttribute("data-state");
const enabledButtons = (el: SetupHandoverScreen) =>
  [...el.shadowRoot!.querySelectorAll<HTMLElement & { disabled: boolean }>("wt-button")]
    .filter((button) => !button.disabled)
    .map((button) => button.textContent!.trim());
async function signInFields(el: SetupHandoverScreen) {
  await toMethods(el);
  await edit(el, "handover-password", signIn.password);
  await edit(el, "handover-code", signIn.totp);
}
async function proceed(el: SetupHandoverScreen) {
  q(el, "[data-test=proceed]").click();
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-ready]")).not.toBeNull());
}

it.each(["en-GB", "es-ES"])(
  "Continue leads to Preparing the venue: its two steps, then the copy's latest sale or order, and Proceed without the backup link (%s)",
  async (locale) => {
    setLocale(locale);
    const changed = 1791000000000;
    vi.setSystemTime(new Date("2026-11-18T12:00:00Z"));
    const { el } = await mount({ followedChangeAtMs: changed });
    expect(q(el, "[data-test=emergency-preview]").textContent!.trim()).toBe(
      t("handover.emergency.continue"),
    );
    await signInFields(el);
    const signInButton = q(el, "[data-test=sign-in-password]");
    expect(signInButton.textContent!.trim()).toBe(t("handover.emergency.sign_in_password"));
    signInButton.click();
    await vi.waitFor(() => expect(heading(el)).toBe(t("handover.emergency.preparing_heading")));
    expect(q(el, '[name="handover-email"]')).toBeNull();
    const rows = [...el.shadowRoot!.querySelectorAll("ol.progress > li")];
    expect(rows.map((row) => row.querySelector(".label")!.textContent!.trim())).toEqual([
      t("handover.emergency.step_follow"),
      t("handover.emergency.step_check"),
    ]);
    await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
    expect([step(el, "follow"), step(el, "check")]).toEqual(["done", "done"]);
    const facts = q(el, "[data-test=emergency-copy]").textContent!;
    expect(facts).toContain(
      `${t("handover.emergency.latest_activity")} ${locale === "es-ES" ? "3 oct 17:00 GMT+13" : "3 Oct 17:00 GMT+13"}`,
    );
    expect(facts).not.toContain(
      format("handover.emergency.spare_joined", {
        joined: copyJoined(locale),
      }),
    );
    expect(el.shadowRoot!.querySelector(`a[href="${preview.sourceServersUrl}"]`)).toBeNull();
    expect(q(el, "[data-test=proceed]").textContent!.trim()).toBe(t("handover.emergency.proceed"));
    expect(q(el, "[data-test=proceed]").getAttribute("variant")).toBe("primary");
    expect(q(el, "[data-test=use-backup-file]")).toBeNull();
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.keep_open"));
    expect(q(el, ".statements")).toBeNull();
    expect(q(el, "[data-test=emergency-declare]")).toBeNull();
  },
);

it("focuses the Preparing heading without painting an outline", async () => {
  const { el } = await mount();
  await signInFields(el);
  const signIn = q(el, "[data-test=sign-in-password]").shadowRoot!.querySelector("button")!;
  signIn.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(heading(el)).toBe(t("handover.emergency.preparing_heading")));
  const title = q(el, "h1");
  expect(el.shadowRoot!.activeElement).toBe(title);
  expect(getComputedStyle(title).outlineStyle).toBe("none");
});

it("focuses the sign-in heading after a refused passkey without painting an outline, and a keyboard-focused button keeps its ring", async () => {
  vi.spyOn(navigator.credentials, "get").mockImplementation(async (request) => {
    if (request?.mediation === "conditional") return cancelledOnly(request);
    throw new DOMException("refused", "SecurityError");
  });
  const { el } = await mount({ proof: newProof() });
  await userEvent.keyboard("{Tab}");
  await choosePasskey(el);
  await vi.waitFor(() => expect(actions(el)).toBe(t("handover.emergency.passkey_failed")));
  const title = q(el, "h1");
  expect(heading(el)).toBe(t("handover.emergency.sign_in_heading"));
  expect(el.shadowRoot!.activeElement).toBe(title);
  expect(title.matches(":focus-visible")).toBe(true);
  expect(getComputedStyle(title).outlineStyle).toBe("none");
  const button = q(el, "[data-test=sign-in-password]").shadowRoot!.querySelector("button")!;
  button.focus();
  expect(button.matches(":focus-visible")).toBe(true);
  expect(getComputedStyle(button).outlineStyle).toBe("solid");
});

it("focuses the Ready to switch heading without painting an outline", async () => {
  const { el } = await mount();
  await authenticate(el);
  q(el, "[data-test=proceed]").shadowRoot!.querySelector("button")!.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(heading(el)).toBe(t("handover.emergency.ready_heading")));
  const title = q(el, "h1");
  expect(el.shadowRoot!.activeElement).toBe(title);
  expect(getComputedStyle(title).outlineStyle).toBe("none");
});

it("enables no button while catching up or checking, then offers only Proceed", async () => {
  let open!: () => void;
  const { el, posts } = await mount({
    takes: ["catching-up", "taken"],
    previewGate: new Promise<void>((resolve) => (open = resolve)),
  });
  await signInFields(el);
  q(el, "[data-test=sign-in-password]").click();
  await vi.waitFor(() => expect(posts.some(({ path }) => path.endsWith("/followed"))).toBe(true));
  await el.updateComplete;
  expect(enabledButtons(el)).toEqual([]);
  expect(q(el, "[data-test=use-backup-file]")).toBeNull();
  catchingUp(el);
  // The take answers taken, and the copy's check waits on its answer.
  await vi.waitFor(
    () => expect(posts.filter(({ path }) => path.endsWith("/preview")).length).toBe(2),
    { timeout: 5000 },
  );
  await el.updateComplete;
  expect(enabledButtons(el)).toEqual([]);
  expect(q(el, "[data-test=use-backup-file]")).toBeNull();
  expect([step(el, "follow"), step(el, "check")]).toEqual(["done", "working"]);
  open();
  await vi.waitFor(() => expect(q(el, "[data-test=emergency-copy]")).not.toBeNull());
  expect(enabledButtons(el)).toEqual([t("handover.emergency.proceed")]);
});

it("offers the backup file on Preparing the venue behind its link, never on the sign-in page", async () => {
  const { el } = await mount({ later: failedAutomaticCopy });
  expect(driveList(el)).toBeNull();
  expect(q(el, "[data-test=use-backup-file]")).toBeNull();
  await failAutomaticPreparation(el);
  expect(driveList(el)).toBeNull();
  q(el, "[data-test=use-backup-file]").click();
  await el.updateComplete;
  expect(driveList(el)).not.toBeNull();
  expect(q(el, "[data-test=use-backup-file]")).toBeNull();
  expect(q(el, '[name="handover-email"]')).toBeNull();
  expect(heading(el)).toBe(t("handover.emergency.preparing_heading"));
});

it.each(["en-GB", "es-ES"])(
  "Proceed opens Ready to switch, whose Switch waits for all three statements and a reason (%s)",
  async (locale) => {
    setLocale(locale);
    const { el } = await mount({ pageUrl: spareSwitchPage(TILL) });
    await authenticate(el);
    await proceed(el);
    const statements =
      locale === "es-ES"
        ? [
            handoverEs["handover.emergency.noParallelRecovery"],
            handoverEs["handover.emergency.missingTailAccepted"],
          ]
        : [
            "Nobody else is trying to switch the venue to a new main box at the moment.",
            "I accept that the latest activity might be missing.",
          ];
    for (const [index, name] of ["noParallelRecovery", "missingTailAccepted"].entries())
      expect(q(el, `input[value="${name}"]`).closest("label")!.textContent!.trim()).toBe(
        `${statements[index]}*`,
      );
    expect(heading(el)).toBe(t("handover.emergency.ready_heading"));
    expect(el.shadowRoot!.activeElement).toBe(q(el, "h1"));
    expect(q(el, "[data-test=emergency-copy]")).toBeNull();
    expect(el.shadowRoot!.textContent).not.toContain(t("handover.emergency.latest_activity"));
    expect(q(el, "[data-test=use-backup-file]")).toBeNull();
    expect(
      [...el.shadowRoot!.querySelectorAll(".statements label")].map((label) =>
        label.textContent!.trim(),
      ),
    ).toEqual(
      (["sourceSwitchedOff", "noParallelRecovery", "missingTailAccepted"] as const).map(
        (key) => `${t(`handover.emergency.${key}`)}*`,
      ),
    );
    expect(q<HTMLElement & { label: string }>(el, '[name="emergency-reason"]').label).toBe(
      t("handover.emergency.reason"),
    );
    const declare = q<HTMLElement & { disabled: boolean }>(el, "[data-test=emergency-declare]");
    expect(declare.textContent!.trim()).toBe(t("handover.emergency.declare"));
    expect(declare.disabled).toBe(false);
    declare.click();
    await el.updateComplete;
    expect(declare.disabled).toBe(true);
    await edit(el, "emergency-reason", saved.reason);
    const boxes = [...el.shadowRoot!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    for (const [index, box] of boxes.entries()) {
      expect(declare.disabled).toBe(true);
      box.checked = true;
      box.dispatchEvent(new Event("change", { bubbles: true }));
      await el.updateComplete;
      if (index < boxes.length - 1) expect(declare.disabled).toBe(true);
    }
    expect(declare.disabled).toBe(false);
    expect(declare.getAttribute("variant")).toBe("danger");
    await edit(el, "emergency-reason", " ");
    expect(declare.disabled).toBe(true);
    const back = q<HTMLAnchorElement>(el, "[data-test=go-back]");
    expect(back.classList.contains("button")).toBe(true);
    expect(back.getAttribute("href")).toBe(TILL);
    expect(back.textContent!.trim()).toBe(t("handover.emergency.leave_till"));
    expect(q(el, "[data-test=emergency-ready]").getAttribute("data-wording-version")).toBe(
      "a1018-emergency-v3",
    );
  },
);

it.each(["en-GB", "es-ES"])(
  "a page reopened after Switch says the switch is unfinished and asks for a sign-in (%s)",
  async (locale) => {
    setLocale(locale);
    const fetcher = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ body: { ...status, waitingReason: null } })),
    );
    const { el } = await mountWidget<SetupHandoverScreen>("setup-handover-screen", {
      api: new SetupApi("", fetcher),
      operationId: saved.operationId,
    });
    await vi.waitFor(() => expect(q(el, '[name="handover-email"]')).not.toBeNull());
    expect(heading(el)).toBe(t("handover.emergency.switching_heading"));
    expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.switching_body"));
    expect(q(el, "[data-test=emergency-preview]").textContent!.trim()).toBe(
      t("handover.emergency.continue"),
    );
  },
);

it.each([
  [spareSwitchPage(TILL), TILL, "handover.emergency.leave_till"],
  [spareSwitchPage(TILL) + "#box-guides", TILL, "handover.emergency.leave_till"],
  [undefined, "/", "handover.emergency.leave"],
] as const)(
  "Preparing the venue always offers Go back as a full-width button (%s)",
  async (pageUrl, href, label) => {
    const { el } = await mount({
      held: true,
      takes: ["catching-up", "restarting"],
      ...(pageUrl ? { pageUrl } : {}),
    });
    const goesBack = () => {
      const back = q<HTMLAnchorElement>(el, ".choices > a.button[data-test=go-back]");
      expect(back.getAttribute("href")).toBe(href);
      expect(back.textContent!.trim()).toBe(t(label));
    };
    await check(el);
    await vi.waitFor(() => catchingUp(el));
    goesBack();
    await vi.waitFor(
      () =>
        expect(el.shadowRoot!.textContent).toContain(t("handover.emergency.followed_restarting")),
      { timeout: 5000 },
    );
    goesBack();
    await vi.waitFor(() => expect(q(el, "[data-test=proceed]")).not.toBeNull(), {
      timeout: 10_000,
    });
    goesBack();
  },
);

function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { opened, open };
}
/** Each row of the page's progress list: its name, its state and its words. */
const rows = (el: SetupHandoverScreen) =>
  [...el.shadowRoot!.querySelectorAll("ol.progress > li")].map((li) => [
    li.getAttribute("data-test"),
    li.getAttribute("data-state"),
    li.querySelector(".label")!.textContent!.trim(),
  ]);
const occurrences = (el: SetupHandoverScreen, words: string) =>
  el.shadowRoot!.textContent!.split(words).length - 1;
const switchingWords = {
  "en-GB": {
    heading: "Switching to this box",
    recorded: "Switch recorded: this box now takes over the venue",
    checking: "Checking this box's time",
    internet: "Box clock synced with internet time",
    confirmed: "Box time confirmed",
    starting: "Starting the venue on this box…",
    keepOpen: "Keep this page open while this box restarts.",
  },
  "es-ES": {
    heading: handoverEs["handover.emergency.switching_to"],
    recorded: handoverEs["handover.emergency.step_switch"],
    checking: handoverEs["handover.emergency.step_clock"],
    internet: handoverEs["handover.emergency.step_clock_internet"],
    confirmed: handoverEs["handover.emergency.step_clock_confirmed"],
    starting: handoverEs["handover.starting"],
    keepOpen: handoverEs["handover.emergency.keep_open_restart"],
  },
} as const;

it.each(["en-GB", "es-ES"] as const)(
  "after Switch, one progress page lists the switch, the clock and the start, says the internet's time synced the clock, and stays up while the box restarts (%s)",
  async (locale) => {
    setLocale(locale);
    const words = switchingWords[locale];
    const clock = gate();
    const start = gate();
    const restart = gate();
    const { el } = await mount({
      preparationGate: () => clock.opened,
      activateGate: start.opened,
      activatedReadGate: restart.opened,
    });
    await authenticate(el);
    await declarationFields(el);
    q(el, "[data-test=emergency-declare]").click();
    await vi.waitFor(() =>
      expect(rows(el)).toEqual([
        ["step-switch", "done", words.recorded],
        ["step-clock", "working", words.checking],
        ["step-start", "waiting", words.starting],
      ]),
    );
    expect(heading(el)).toBe(words.heading);
    expect(q(el, "p.note").textContent!.trim()).toBe(words.keepOpen);
    // The list is the page's one account of what is happening.
    expect(occurrences(el, words.checking)).toBe(1);
    expect(occurrences(el, words.starting)).toBe(1);
    expect(q<LitElement>(el, "vf-recovery-hour").shadowRoot!.textContent!.trim()).toBe("");
    // After Switch the page offers no way to leave.
    expect(q(el, "[data-test=go-back]")).toBeNull();
    expect(el.shadowRoot!.querySelector('a[href="/"]')).toBeNull();
    clock.open();
    await vi.waitFor(() =>
      expect(rows(el)).toEqual([
        ["step-switch", "done", words.recorded],
        ["step-clock", "done", words.internet],
        ["step-start", "working", words.starting],
      ]),
    );
    expect(occurrences(el, words.starting)).toBe(1);
    start.open();
    await vi.waitFor(() => expect(Reflect.get(el, "restarting")).toBe(true));
    await el.updateComplete;
    expect(heading(el)).toBe(words.heading);
    expect(rows(el)).toEqual([
      ["step-switch", "done", words.recorded],
      ["step-clock", "done", words.internet],
      ["step-start", "working", words.starting],
    ]);
    expect(q(el, "p.note").textContent!.trim()).toBe(words.keepOpen);
    expect(el.shadowRoot!.textContent).not.toContain(t("handover.restarting"));
    expect(occurrences(el, words.starting)).toBe(1);
    expect(q(el, "[data-test=go-back]")).toBeNull();
    restart.open();
    await vi.waitFor(() => expect(heading(el)).toBe(t("handover.emergency.done_heading")));
  },
);

it.each(["en-GB", "es-ES"] as const)(
  "when the box cannot check its time over the internet, the clock step asks below the list, and a confirmed time is never called the internet's (%s)",
  async (locale) => {
    setLocale(locale);
    const words = switchingWords[locale];
    const start = gate();
    const { el } = await mount({ noInternetTime: true, activateGate: start.opened });
    await authenticate(el);
    await declarationFields(el);
    q(el, "[data-test=emergency-declare]").click();
    const entry = await vi.waitFor(() => {
      const found = q<LitElement>(el, "vf-recovery-hour");
      expect(found && q(found, "[data-test=confirm-time]")).not.toBeNull();
      return found;
    });
    expect(rows(el)[1]).toEqual(["step-clock", "working", words.checking]);
    const list = q(el, "ol.progress");
    expect(list.compareDocumentPosition(entry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The Spanish heading's words are pinned in the fiscal package's own tests.
    const clockHeading = q(entry, "[data-test=clock-heading]").textContent!.trim();
    if (locale === "en-GB") expect(clockHeading).toBe("Check the time");
    else expect(clockHeading).not.toBe("Check the time");
    // The page reads h1 Switching to this box, then h2 Check the time, with nothing between.
    const headings = [
      ...el.shadowRoot!.querySelectorAll("h1, h2, h3, h4"),
      ...entry.shadowRoot!.querySelectorAll("h1, h2, h3, h4"),
    ].map((h) => [h.tagName, h.textContent!.trim()]);
    expect(headings).toEqual([
      ["H1", words.heading],
      ["H2", clockHeading],
    ]);
    q(entry, "[data-test=confirm-time]").click();
    await vi.waitFor(() => expect(rows(el)[1]).toEqual(["step-clock", "done", words.confirmed]));
    expect(rows(el)[2]).toEqual(["step-start", "working", words.starting]);
    expect(el.shadowRoot!.textContent).not.toContain(words.internet);
    start.open();
    await vi.waitFor(() => expect(heading(el)).toBe(t("handover.emergency.done_heading")));
  },
);

const doneWords = {
  "en-GB": {
    heading: "This box now runs the venue",
    warning: "Do not reset the old main box!",
    oldBox:
      "It may hold data that this box still needs. When it is switched on again, it sends its invoice records and working hours to this box and then stands down.",
    afterwards: "Afterwards, you can choose Wipe and remove on the Servers page in the dashboard.",
    action: "Wipe and remove",
    servers: "Servers page",
    till: "Open Point of Sale",
  },
  "es-ES": {
    heading: handoverEs["handover.emergency.done_heading"],
    warning: handoverEs["handover.emergency.done_warning"],
    oldBox: handoverEs["handover.emergency.done_old_box"],
    afterwards: handoverEs["handover.emergency.done_afterwards"]
      .replace("{action}", handoverEs["handover.emergency.done_action"])
      .replace("{page}", handoverEs["handover.emergency.done_servers"]),
    action: handoverEs["handover.emergency.done_action"],
    servers: handoverEs["handover.emergency.done_servers"],
    till: handoverEs["handover.emergency.open_till"],
  },
} as const;
it.each(["en-GB", "es-ES"] as const)(
  "once the switch has finished, the done page warns against resetting the old main box, links this box's Servers page and opens the till (%s)",
  async (locale) => {
    setLocale(locale);
    const words = doneWords[locale];
    const { el } = await mount({ saved: true, pageUrl: spareSwitchPage(TILL) });
    await authenticate(el);
    q(el, "[data-test=authenticate]").click();
    await vi.waitFor(() => expect(heading(el)).toBe(words.heading));
    const done = q(el, "[data-test=emergency-done]");
    expect(
      [...done.querySelectorAll("p")].map((p) => p.textContent!.replace(/\s+/g, " ").trim()),
    ).toEqual([words.warning, words.oldBox, words.afterwards]);
    expect(done.querySelector("p strong")!.textContent).toBe(words.warning);
    expect(done.querySelectorAll("p")[2]!.querySelector("strong")!.textContent).toBe(words.action);
    const servers = done.querySelector<HTMLAnchorElement>("p a")!;
    expect(servers.textContent).toBe(words.servers);
    expect(servers.getAttribute("href")).toBe("https://box-b.waitron.local/servers");
    const till = q<HTMLAnchorElement>(el, "[data-test=open-till]");
    expect(till.textContent!.trim()).toBe(words.till);
    expect(till.getAttribute("href")).toBe(TILL);
    expect(till.classList.contains("primary")).toBe(true);
    expect(el.shadowRoot!.textContent).not.toContain(t("handover.done"));
    expect(el.shadowRoot!.textContent).not.toContain(t("handover.continue"));
    expect(q(el, "[data-test=go-back]")).toBeNull();
  },
);

it("on the switch, the clock step's own button reads Try again", async () => {
  const { el } = await mount({ saved: true });
  await authenticate(el);
  expect(q(el, "[data-test=authenticate]").textContent!.trim()).toBe(t("handover.try_again"));
});

it.each([
  [
    "en-GB",
    "The old main box is still answering, so this box can't take over yet. Switch off the old main box, then try again.",
  ],
  ["es-ES", handoverEs["handover.emergency.source_answered"]],
] as const)(
  "after Switch, Setup reports that the old main box answered and offers Try again (%s)",
  async (locale, line) => {
    setLocale(locale);
    const { el } = await mount({
      saved: true,
      preparationRefusal: "handover.source_still_answering",
    });
    await authenticate(el);
    q(el, "[data-test=authenticate]").click();
    await vi.waitFor(() => expect(actions(el)).toBe(line));
    const entry = q<LitElement>(el, "vf-recovery-hour");
    const again = entry ? q(entry, "[data-test=compare]") : q(el, "[data-test=authenticate]");
    expect(again.textContent!.trim()).toBe(t("handover.try_again"));
    const link = el.shadowRoot!.querySelector<HTMLAnchorElement>(
      `a[href="${preview.sourceServersUrl}"]`,
    );
    expect(link?.textContent).toBe(t("handover.emergency.servers"));
  },
);

it.each([
  [
    "en-GB",
    "The old main box is still answering, so this box can't take over yet. Switch off the old main box, then try again.",
  ],
  ["es-ES", handoverEs["handover.emergency.source_answered"]],
] as const)(
  "on a reopened switch, Setup reports that the old main box answered and offers sign-in (%s)",
  async (locale, line) => {
    setLocale(locale);
    const { el: first } = await mount({ saved: true, refusal: "handover.source_still_answering" });
    const api = first.api;
    cleanupWidgets();
    const { el } = await mountWidget<SetupHandoverScreen>("setup-handover-screen", {
      api,
      operationId: saved.operationId,
    });
    await vi.waitFor(() => expect(q(el, '[name="handover-email"]')).not.toBeNull());
    expect(heading(el)).toBe(t("handover.emergency.switching_heading"));
    await passwordSignIn(el, signIn.email, signIn.password, signIn.totp);
    await vi.waitFor(() => expect(q(el, "p a")?.textContent).toBe(t("handover.emergency.servers")));
    expect(heading(el)).toBe(t("handover.emergency.switching_heading"));
    const buttons = [
      ...el.shadowRoot!.querySelectorAll<HTMLElement & { disabled: boolean }>("wt-button"),
    ];
    // The page offers only the sign-in; no Check again or Try again is drawn.
    expect(buttons.map((button) => button.textContent!.trim())).toEqual([
      t("handover.emergency.change_email"),
      t("handover.emergency.use_passkey"),
      t("handover.emergency.sign_in_password"),
    ]);
    expect(buttons.every((button) => !button.disabled)).toBe(true);
    expect(actions(el)).toBe(line);
  },
);
