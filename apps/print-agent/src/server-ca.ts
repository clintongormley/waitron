import { randomBytes, X509Certificate } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import type { LookupFunction } from "node:net";
import { join } from "node:path";
import { rootCertificates } from "node:tls";
import { Agent } from "undici";
import { isLoopbackOrigin, parseHttpUrl } from "@waitron/print-agent";
import { FileState } from "./state.js";
import { createLocalNameLookup } from "./local-name-lookup.js";

/** The TLS verification failures a reimaged box (new self-signed CA) produces, as undici surfaces them
 * on `error.cause.code`. */
const VERIFY_ERROR_CODES = new Set([
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "CERT_SIGNATURE_FAILURE",
]);

const CA_FILE = "server-ca.crt";
const REFRESH_INTERVAL_MS = 60 * 60 * 1000;
const SHORT_RETRY_INTERVAL_MS = 10_000;
const DEFAULT_CA_FETCH_TIMEOUT_MS = 5_000;

export interface ServerTrustOptions {
  serverUrl: string | undefined;
  stateDir: string;
  fetch?: typeof fetch;
  caEndpointFetch?: typeof fetch;
  now?: () => number;
  caFetchTimeoutMs?: number;
  log?: (msg: string, fields?: Record<string, unknown>) => void;
  lookup?: LookupFunction;
}

function isVerifyError(error: unknown): boolean {
  const cause = (error as { cause?: { code?: unknown } })?.cause;
  return typeof cause?.code === "string" && VERIFY_ERROR_CODES.has(cause.code);
}

/** `http://<host>/ca.crt` — the plain-HTTP landing route (port 80), for an https server URL only. */
function caUrlFor(serverUrl: string): string | undefined {
  const parsed = parseHttpUrl(serverUrl);
  if (parsed?.protocol !== "https:") return undefined;
  return `http://${parsed.hostname}/ca.crt`;
}

interface Authority {
  pem: string;
  fingerprint: string;
  dispatcher: Agent;
}

/** Undefined when the text is not an authority's certificate. */
function readAuthority(pem: string, lookup: LookupFunction): Authority | undefined {
  let certificate: X509Certificate;
  try {
    certificate = new X509Certificate(pem);
  } catch {
    return undefined;
  }
  if (!certificate.ca) return undefined;
  // Only the certificate just read: the text may hold more of them.
  pem = certificate.toString();
  return {
    pem,
    fingerprint: certificate.fingerprint256,
    // The lookup only finds the address; TLS still checks the certificate against the name.
    dispatcher: new Agent({ connect: { ca: [...rootCertificates, pem], lookup } }),
  };
}

export async function createServerTrustingFetch(opts: ServerTrustOptions): Promise<typeof fetch> {
  const baseFetch = opts.fetch ?? fetch;
  const caFetch = opts.caEndpointFetch ?? fetch;
  // This app does not depend on `@waitron/shared`, so it reads the steady clock itself.
  const now = opts.now ?? ((): number => performance.now());
  const caFetchTimeoutMs = opts.caFetchTimeoutMs ?? DEFAULT_CA_FETCH_TIMEOUT_MS;
  const log = opts.log ?? ((): void => {});
  const lookup = opts.lookup ?? createLocalNameLookup();
  const caPath = join(opts.stateDir, CA_FILE);
  if (opts.serverUrl === undefined) {
    // The router also contacts peers. Only the address from setup supplies the venue CA.
    const state = new FileState(opts.stateDir);
    let active: { url: string; client: Promise<typeof fetch> } | undefined;
    return (async (input, init) => {
      const url = (await state.readConfig())?.serverUrl;
      if (url === undefined) return baseFetch(input, init);
      if (active?.url !== url) {
        const reset = active === undefined ? Promise.resolve() : rm(caPath, { force: true });
        active = {
          url,
          client: reset.then(() => createServerTrustingFetch({ ...opts, serverUrl: url })),
        };
      }
      return (await active.client)(input, init);
    }) as typeof fetch;
  }
  const caUrl = caUrlFor(opts.serverUrl);
  if (caUrl === undefined) return baseFetch;
  /** The box's own agent: its question for the CA never crosses the network. */
  const onThisMachine = isLoopbackOrigin(opts.serverUrl);
  const publicRoots = new Agent({ connect: { lookup } });

  /** Tried first: the authority a server last answered under, or the first one fetched. */
  let current: Authority | undefined;
  /** The one `current` replaced; tried second. */
  let previous: Authority | undefined;
  /** An authority the box served, neither current nor previous, until a server answers; never saved. */
  let offered: Authority | undefined;
  let lastFetchAt = -Infinity;
  let asking = Promise.resolve();
  let saving = Promise.resolve();

  // Persisted CAs first, so a restart trusts before the landing listener is even reachable.
  try {
    const saved = await readFile(caPath, "utf8");
    [current, previous] = saved
      .split(/(?<=-----END CERTIFICATE-----)/)
      .map((pem) => readAuthority(pem, lookup))
      .filter((authority) => authority !== undefined);
  } catch {
    /* none yet */
  }

  /** One file, replaced by a rename: the program stopping midway leaves the old contents. */
  const write = async (): Promise<void> => {
    const pems = [current, previous].flatMap((authority) => authority?.pem ?? []);
    try {
      await mkdir(opts.stateDir, { recursive: true });
      const tmp = `${caPath}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
      await writeFile(tmp, pems.join("\n"), { mode: 0o644 });
      await rename(tmp, caPath);
    } catch (error) {
      log("server CA persist failed", { caUrl, error: String(error) });
    }
  };
  const save = (): Promise<void> => (saving = saving.then(write));

  /** Within the limit, waits for a question still out instead of asking again. */
  const refresh = (): Promise<void> => {
    const interval =
      onThisMachine || current === undefined ? SHORT_RETRY_INTERVAL_MS : REFRESH_INTERVAL_MS;
    const at = now();
    if (at - lastFetchAt >= interval) {
      lastFetchAt = at;
      asking = ask();
    }
    return asking;
  };

  const ask = async (): Promise<void> => {
    let pem: string;
    try {
      const res = await caFetch(caUrl, {
        signal: AbortSignal.timeout(caFetchTimeoutMs),
        dispatcher: publicRoots,
      } as RequestInit);
      if (!res.ok) return;
      pem = await res.text();
    } catch {
      return;
    }
    const served = readAuthority(pem, lookup);
    if (served === undefined) return;
    if ([current, previous, offered].some((held) => held?.fingerprint === served.fingerprint)) {
      return;
    }
    if (current === undefined) {
      current = served;
      await save();
      log("server CA pinned", { caUrl });
    } else {
      offered = served;
    }
  };

  /** A server answered under `authority`, after its certificate failed under those in `refused`.
   * Each try trusts one authority beside the public roots, so only an answer after `current` was
   * refused shows whose certificate the server has. A dropped dispatcher is not closed: another
   * request may be about to use it. */
  const settle = async (
    authority: Authority | undefined,
    refused: Set<Authority | undefined>,
  ): Promise<void> => {
    if (authority === current) offered = undefined;
    if (!refused.has(current)) return;
    [current, previous] = [authority, authority === previous ? undefined : current];
    offered = undefined;
    await save();
    log("server CA changed", { caUrl });
  };

  // A cached CA already serves trust, so refresh in the background; with none, bound the wait so a
  // hung landing endpoint cannot stall boot.
  if (current !== undefined) {
    void refresh();
  } else {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      refresh(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, caFetchTimeoutMs);
      }),
    ]);
    if (timer !== undefined) clearTimeout(timer);
  }

  const trusting = (async (input, init) => {
    const refused = new Set<Authority | undefined>();
    /** Read afresh for each try: another request may have moved the authorities meanwhile. */
    const untried = (): Authority | undefined =>
      [current, previous, offered].find(
        (authority) => authority !== undefined && !refused.has(authority),
      );
    let authority = current;
    for (;;) {
      try {
        const res = await baseFetch(
          input as RequestInfo | URL,
          { ...init, dispatcher: authority?.dispatcher ?? publicRoots } as RequestInit,
        );
        await settle(authority, refused);
        return res;
      } catch (error) {
        if (!isVerifyError(error)) throw error;
        refused.add(authority);
        authority = untried();
        if (authority === undefined) {
          // The certificate MIGHT be from an authority the box now serves: ask (throttled).
          await refresh();
          authority = untried();
        }
        if (authority === undefined) throw error;
      }
    }
  }) as typeof fetch;

  return trusting;
}
