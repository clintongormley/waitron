import type { Database } from "@waitron/db";
import type { ModuleOperationHost } from "@waitron/module";
import type { BuiltRelease } from "@waitron/shared";
import type { Context, Hono } from "hono";
import type { BoxHostClient, BoxHostRequests } from "./box-host-client.js";
import type { MdnsQuerySocket } from "./box-lookup.js";
import type { CardProviderPool } from "./card-provider-pool.js";
import type { resolveDutyTimings } from "./config.js";
import type { createPublicMenuView } from "./customer-menu-public-view.js";
import type { Statfs } from "./free-bytes.js";
import type { StepDownRequest, StepDownResult } from "./handover-stepdown.js";
import type { MainAskResult } from "./main-silence-watch.js";
import type { MdnsSocket } from "./mdns.js";
import type { BoxLookup } from "./mirror-bundle-fetch.js";
import type { StartPeerCheckOutcome } from "./start-peer-check.js";
import type { PreviousStop } from "./stop-mark.js";
import type { StreamHostDeps } from "./stream-host.js";

/** Test seams; production leaves them unset. */
export interface StartServerSeams {
  guestBooking?: true;
  guestOrder?: Parameters<typeof createPublicMenuView>[2];
  timings?: Parameters<typeof resolveDutyTimings>[0];
  stream?: Pick<StreamHostDeps, "walLimitBytes" | "spawn" | "store" | "mainCheckIntervalMs"> & {
    cloud?: true;
  };
  appendOnlyWatch?: { intervalMs?: number };
  /** The spare file's size; defaults to SPARE_SPACE_BYTES. */
  spareBytes?: number;
  /** Shares its filesystem reader with the spare-room check and request error boundary. */
  freeSpaceWatch?: { intervalMs?: number; statfs?: Statfs };
  testClock?: ModuleOperationHost["testClock"];
  /** Replaces `requestFromBox`, the check for what a request from the box only withholds. */
  requestFromBox?: (c: Context) => boolean;
  /** Replaces `requestProvenFromBox`, the fail-closed check for what only the box may do. */
  requestProvenFromBox?: (c: Context) => boolean;
  /** The box's clock service; unset, the server talks to the host's socket. */
  boxHost?: BoxHostClient;
  /** The box's host requests; unset, the server talks to the host's socket. */
  boxHostRequests?: BoxHostRequests;
  /** Hands a test the main app before the request middleware and remaining routes are mounted. */
  observeApp?: (app: Hono) => void;
  /** Every card provider the till and the card sweeps reach, built on the server's own handle. */
  cardPool?: (deps: { db: Database }) => CardProviderPool;
  /** The full start's stepdown, for a test that mounts its own route behind the handover gate. */
  stepdown?: {
    mount(app: Hono, stepDown: (request: StepDownRequest) => Promise<StepDownResult>): void;
  };
  /**
   * Stands in for the start check on a box that is not a mirror. A suite sets it, saying why at the
   * site, when its chart lists a joined box that is not running. `superseded` takes the restricted
   * start only with a `successorNodeId`; with `null` it takes Ruling R7's path, where only a held
   * chart that fences this box stops it from selling. The upgrade's test sale on a copy sets it too.
   */
  peerCheck?: () => Promise<StartPeerCheckOutcome>;
  /**
   * How often a waiting start asks again, the total bucket wait, and whether a carry-on request
   * counts as reaching it over HTTPS (tests serve plain HTTP).
   */
  waitingStart?: { intervalMs?: number; bucketWaitMs?: number; secure?: (c: Context) => boolean };
  /** What this build's release stamp says; unset, the stamp `builtRelease()` reads. */
  builtRelease?: BuiltRelease;
  /** The folder holding the running release's declaration; unset, `declarationRoot()`. */
  declarationRoot?: string;
  /** The mDNS responder's socket; unset, the real multicast one. */
  mdnsSocket?: () => MdnsSocket;
  /**
   * The socket a setup or pre-production main box's trading start asks whether another box answers
   * `waitron.local`.
   */
  mdnsQuerySocket?: () => MdnsQuerySocket;
  /** Draws the delay between those asks; unset, `Math.random`. */
  venueNameAskRandom?: () => number;
  /** The steady clock a pre-production main box times its give-way window on; unset, `performance.now`. */
  venueNameClock?: () => number;
  /**
   * Resolves another box's name for the setup routes, adopt, the start check and the store pipe;
   * unset, `lookupBoxName`.
   */
  boxLookup?: BoxLookup;
  /**
   * This box's addresses as a new box's join request sends them to the main box; unset, the
   * configured box addresses or its interface addresses.
   */
  joinAddresses?: () => string[];
  /**
   * Takes every restart a start asks for, so a test running servers in its own process is not
   * stopped: `"restart"` where production calls `restartProcess`, `"signal"` where it sends itself
   * SIGTERM.
   */
  restart?: (kind: "restart" | "signal") => void;
  /** The entry point runs the staged venue wipe before starting this server again. */
  resetOnRestart?: true;
  previousStop?: PreviousStop;
  /** Awaited by the joining spare's first-copy job before each attempt. */
  spareCopy?: { hold?: Promise<void>; membershipIntervalMs?: number };
  spareSettings?: { checkMs?: number; retryMs?: number };
  /** A spare's watch on its main box: how often it asks, how long until silent, and the ask. */
  mainSilence?: {
    intervalMs?: number;
    silentAfterMs?: number;
    ask?: () => Promise<MainAskResult>;
  };
  /** Where a spare answers the installer; unset, its fixed place, and only on an installed box. */
  upgradeSpareSocket?: string;
  /** The same for a main box. */
  upgradeMainSocket?: string;
  /** The folder the host mounts USB drives under; unset, `STORAGE_DRIVES_ROOT`. */
  drivesRoot?: string;
}
