import multicastDns from "multicast-dns";
import {
  ASK_TIME_LIMIT_MS,
  askedAndHeardOthers,
  MDNS_TTL_SECONDS,
  type MdnsQuerySocket,
} from "./box-lookup.js";
import type { Logger } from "./logger.js";
import { isLoopbackHost } from "./primary-url.js";

/** One mDNS answer record — the subset of multicast-dns's ResourceRecord this module emits. */
export interface MdnsAnswer {
  name: string;
  type: "A";
  ttl: number;
  data: string;
}

export interface MdnsQuestion {
  name: string;
  type: string;
  class?: string;
}

export interface MdnsPeer {
  address: string;
  port: number;
}

/** A conventional DNS reply to a one-shot query: its id and questions, sent to its source. */
export interface MdnsDirectResponse {
  id?: number;
  flags?: number;
  questions: MdnsQuestion[];
  answers: MdnsAnswer[];
}

/** A minimal view of a multicast-dns instance, so the responder can be unit-tested with a fake. */
export interface MdnsSocket {
  on(
    event: "query",
    handler: (
      query: { id?: number; flags?: number; questions: MdnsQuestion[] },
      from: MdnsPeer,
    ) => void,
  ): void;
  /** A bind failure (EADDRINUSE/EACCES) arrives here; unhandled, it would throw and kill the process. */
  on(event: "error", handler: (err: Error) => void): void;
  /** Sent to the mDNS group; `sent` is called once the send has finished, or failed. */
  respond(response: { answers: MdnsAnswer[] }, sent?: (err?: Error | null) => void): void;
  respond(response: MdnsDirectResponse, to: MdnsPeer): void;
  destroy(cb?: () => void): void;
}

export interface MdnsResponder {
  /** Tells every device now, unasked, that `name` is at this box's addresses. */
  announce(name: string): void;
  /** Tells every device to drop each answer for `name` this box gave since `announce(name)`. */
  withdraw(name: string): void;
  /** Withdraws every announced name, as `withdraw` does, before closing the socket. */
  stop(): Promise<void>;
}

export interface MdnsDeps {
  devMode: boolean;
  httpHost: string;
  /**
   * The names to answer for, read per query so a name dropped from the list stops being answered.
   * Called for every query on the network, so it returns a list built beforehand.
   */
  names: () => readonly string[];
  /** Current box IPv4s, read per query (not cached) so a DHCP change is reflected. */
  getAddresses: () => string[];
  log: Logger;
  /** Socket factory, injected for tests. Default: the real multicast-dns instance. */
  makeSocket?: () => MdnsSocket;
}

const MDNS_PORT = 5353;
/** RFC 6762 §6.7: a reply to a one-shot query SHOULD NOT carry a lifetime above 10 seconds. */
const LEGACY_UNICAST_TTL_SECONDS = 10;
const RECURSION_DESIRED = 0x0100;
// dns-packet 5.6.1 leaves a question's unicast-response bit (RFC 6762 §5.4) in its class, so IN
// and ANY asked that way arrive under these names.
const UNICAST_RESPONSE_CLASSES: Readonly<Record<string, string>> = {
  UNKNOWN_32769: "IN",
  UNKNOWN_33023: "ANY",
};
const plainClass = (q: MdnsQuestion): string | undefined =>
  q.class === undefined ? undefined : (UNICAST_RESPONSE_CLASSES[q.class] ?? q.class);
// RFC 4343 §3: DNS names compare without regard to the case of ASCII letters only.
const asciiLower = (name: string): string => name.replace(/[A-Z]+/g, (m) => m.toLowerCase());
const sameName = (a: string, b: string): boolean => asciiLower(a) === asciiLower(b);

/** How long `stop()` waits for its goodbyes to be sent before closing the socket regardless. */
export const MDNS_GOODBYE_WAIT_MS = 1_000;

export function buildMdnsAnswers(
  hostname: string,
  addresses: string[],
  ttl: number = MDNS_TTL_SECONDS,
): MdnsAnswer[] {
  return addresses.map((data) => ({ name: hostname, type: "A", ttl, data }));
}

function respondsOnLan(deps: { devMode: boolean; httpHost: string }): boolean {
  // Development must not compete with a real box for its LAN name. A loopback-only listener
  // cannot serve the LAN addresses advertised here either.
  return !deps.devMode && !isLoopbackHost(deps.httpHost);
}

/** Outside development, answer mDNS A queries for a non-loopback HTTP listener. */
export function startMdnsResponder(deps: MdnsDeps): MdnsResponder {
  if (!respondsOnLan(deps)) {
    return { announce: () => {}, withdraw: () => {}, stop: () => Promise.resolve() };
  }
  const { names, getAddresses, log } = deps;
  const makeSocket = deps.makeSocket ?? (() => multicastDns() as MdnsSocket);
  const socket = makeSocket();

  // Every address each announced name was given at, so its goodbye reaches a device holding an
  // address this box no longer has.
  const givenAt = new Map<string, Set<string>>();
  // Goodbyes `withdraw` started, which `stop()` waits for before closing the socket.
  const sending = new Set<Promise<void>>();
  let stopped = false;

  socket.on("query", (query, from) => {
    // A stopping responder's answer would re-cache a name its goodbye has just withdrawn.
    if (stopped) return;
    const ours = names();
    // Every query on the network arrives here, so one asking for none of ours builds no set.
    let asked: Set<string> | undefined;
    for (const q of query.questions) {
      const cls = plainClass(q) ?? "IN";
      if ((q.type === "A" || q.type === "ANY") && (cls === "IN" || cls === "ANY")) {
        const name = ours.find((n) => sameName(n, q.name));
        if (name !== undefined) (asked ??= new Set()).add(name);
      }
    }
    if (asked === undefined) return;
    const addresses = getAddresses();
    const answers = [...asked].flatMap((name) => buildMdnsAnswers(name, addresses));
    if (answers.length === 0) return;
    for (const name of asked) for (const a of addresses) givenAt.get(name)?.add(a);
    socket.respond({ answers });
    // RFC 6762 §6.7: a querier asking from a port other than 5353 does not hear the group, so
    // it gets a conventional DNS reply at its own address and port. Port 0 cannot be sent to,
    // and the send would throw outside the socket's error listener.
    if (from.port !== MDNS_PORT && from.port > 0) {
      socket.respond(
        {
          id: query.id,
          flags: (query.flags ?? 0) & RECURSION_DESIRED,
          // dns-packet would send a class it does not name as 0.
          questions: query.questions.map((q) => ({ ...q, class: plainClass(q) })),
          answers: answers.map((a) => ({ ...a, ttl: LEGACY_UNICAST_TTL_SECONDS })),
        },
        { address: from.address, port: from.port },
      );
    }
  });

  // A failed discovery socket must not stop the HTTP server from serving its IP address.
  socket.on("error", (err) => {
    log("warn", "mdns.socket_error", { message: err.message });
  });

  log("info", "mdns.responding", { hostnames: [...names()] });

  const goodbye = (name: string): Promise<void> => {
    const addresses = givenAt.get(name);
    givenAt.delete(name);
    if (addresses === undefined) return Promise.resolve();
    return new Promise((resolve) => {
      socket.respond({ answers: buildMdnsAnswers(name, [...addresses], 0) }, () => resolve());
    });
  };
  let stopping: Promise<void> | undefined;
  return {
    announce(name) {
      const addresses = getAddresses();
      if (stopped || addresses.length === 0) return;
      const held = givenAt.get(name) ?? new Set();
      for (const a of addresses) held.add(a);
      givenAt.set(name, held);
      socket.respond({ answers: buildMdnsAnswers(name, addresses) });
    },
    withdraw(name) {
      if (stopped) return;
      const sent = goodbye(name).finally(() => sending.delete(sent));
      sending.add(sent);
    },
    stop() {
      stopping ??= (async () => {
        stopped = true;
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([
          Promise.all([...sending, ...[...givenAt.keys()].map(goodbye)]),
          new Promise((resolve) => (timer = setTimeout(resolve, MDNS_GOODBYE_WAIT_MS))),
        ]);
        clearTimeout(timer);
        await new Promise<void>((resolve) => socket.destroy(() => resolve()));
        log("info", "mdns.stopped", {});
      })();
      return stopping;
    },
  };
}

export const VENUE_NAME_ASK_INTERVAL_MS = 30_000;
export const VENUE_NAME_ASK_JITTER_MS = 10_000;

/**
 * Counted from the start of the first ask that heard the other box while this box answered. The
 * other box's first ask to start after that one starts within an ask and its longest wait, and ends
 * within another ask. So if this box answered all that time, a later ask this far on that still
 * hears the other box shows it kept answering through a whole ask of its own, and a box in setup
 * mode would have gone quiet. Whether this box answers is read only as each of its asks starts, so
 * a pause between two of them goes unseen.
 */
export const VENUE_NAME_GIVE_WAY_AFTER_MS =
  ASK_TIME_LIMIT_MS + VENUE_NAME_ASK_INTERVAL_MS + VENUE_NAME_ASK_JITTER_MS + ASK_TIME_LIMIT_MS;

export interface VenueNameWatchDeps {
  hostname: string;
  devMode: boolean;
  httpHost: string;
  /** In [0, 1); draws the delay added to each wait between asks. */
  random: () => number;
  makeSocket?: () => MdnsQuerySocket;
  ownAddresses?: () => string[];
  /** Called with the new state each time an ask that ends before stop() changes it, a failed ask included. */
  onChange?: (state: VenueNameState) => void;
  /**
   * The state becomes "other-box-answers" only at an ask starting at least this long after the
   * first of a run of asks that each heard another box while this box answered; an ask that hears
   * nobody ends the run, and failed asks are passed over. Unset, at the first ask that hears
   * another box.
   */
  giveWayAfterMs?: number;
  /**
   * Whether this box answers the name now; an ask begun while it does not answers no one, so it
   * starts no run of hearing asks and ends any. Unset, always.
   */
  answering?: () => boolean;
  /** A steady clock for `giveWayAfterMs`; unset, `performance.now`. */
  now?: () => number;
}

export type VenueNameState = "other-box-answers" | "no-other-box" | "not-asked" | "ask-failed";

export interface VenueNameWatch {
  /** `[hostname]` only while the state is "no-other-box", else none. */
  names(): readonly string[];
  state(): VenueNameState;
  stop(): Promise<void>;
}

/** The random delay keeps two boxes switched on together from asking in step for ever. */
export function watchVenueName(deps: VenueNameWatchDeps): VenueNameWatch {
  const { hostname } = deps;
  const answering: readonly string[] = [hostname];
  const silent: readonly string[] = [];
  let state: VenueNameState = "not-asked";
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<void> = Promise.resolve();
  let heardSince: number | undefined;
  const now = deps.now ?? (() => performance.now());
  const stopping = new AbortController();
  const become = (next: VenueNameState) => {
    if (next === state) return;
    state = next;
    deps.onChange?.(next);
  };

  const ask = async (): Promise<void> => {
    const startedAt = now();
    const wasAnswering = deps.answering?.() ?? true;
    try {
      const heardOthers = await askedAndHeardOthers(hostname, {
        makeSocket: deps.makeSocket,
        ownAddresses: deps.ownAddresses,
        signal: stopping.signal,
      });
      // An ask cut short by stop() heard too little to change what the box knows.
      if (stopped) return;
      if (!heardOthers) {
        heardSince = undefined;
        become("no-other-box");
      } else {
        if (!wasAnswering) heardSince = undefined;
        else heardSince ??= startedAt;
        if (heardSince !== undefined && startedAt - heardSince >= (deps.giveWayAfterMs ?? 0))
          become("other-box-answers");
      }
    } catch {
      // A failed ask is no evidence that the other box has gone.
      if (!stopped && state !== "other-box-answers") become("ask-failed");
    }
    if (stopped) return;
    timer = setTimeout(
      () => {
        inFlight = ask();
      },
      VENUE_NAME_ASK_INTERVAL_MS + Math.floor(deps.random() * VENUE_NAME_ASK_JITTER_MS),
    );
    timer.unref();
  };

  if (respondsOnLan(deps)) inFlight = ask();

  return {
    // Only a finished ask that heard nobody shows that no other box answers the name.
    names: () => (state === "no-other-box" ? answering : silent),
    state: () => state,
    async stop() {
      stopped = true;
      clearTimeout(timer);
      stopping.abort();
      await inFlight;
    },
  };
}
