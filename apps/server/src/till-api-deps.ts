import type { Database, Transaction } from "@waitron/db";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import type { KeyRing } from "@waitron/credentials";
import type { PinThrottle } from "@waitron/identity";
import type {
  BookingPayments,
  CustomerBookings,
  FloorAnnotator,
  ModuleTimeRecordExport,
  TableRemoval,
} from "@waitron/module";
import type {
  CollectionOwners,
  PaymentProvider,
  CardProviderContribution,
} from "@waitron/payments";
import type { AddressLookupAccess } from "./address-lookup-api.js";
import type { AttendanceRecorder } from "./attendance-capture.js";
import type { CardProviderPool } from "./card-provider-pool.js";
import type { CustomerSearchList } from "./customer-search-list.js";
import type { DiskFullState } from "./disk-full-state.js";
import type { LiveEvents } from "./live-api.js";
import type { TillBoxClockDeps } from "./till-box-clock-api.js";
import type { TradingAdmission } from "./trading-admission.js";
import type { OnboardingIntent } from "./trading-config.js";
import type { TradingContext } from "./trading-context.js";

export interface TillApiDeps {
  isPrimary?: () => boolean;
  addressLookup?: AddressLookupAccess;
  cloudEmergency?: () => { address: string } | null;
  paymentsEnabled?: boolean;
  /** A box that does not know its mode is a practice one, and must not charge a real card. */
  modeUnknown?: boolean;
  takesOnlinePayments?: boolean;
  exporter?: ModuleTimeRecordExport;
  admission: TradingAdmission;
  attendance?: AttendanceRecorder;
  liveEvents?: LiveEvents;
  db: Database;
  guestRing?: KeyRing;
  /** The restaurant's public address, or undefined while it has none ready. */
  customerMenuOrigin?: () => Promise<string | undefined>;
  backend: FiscalBackend;
  clock: TrustedClock;
  cfg: TradingContext;
  floorAnnotators?: readonly FloorAnnotator[];
  bookingPayments?: readonly BookingPayments[];
  /** Absent while no enabled module takes bookings. */
  customerBookings?: CustomerBookings;
  tableRemovals?: readonly TableRemoval[];
  secureCookies: boolean;
  /**
   * Only ever the practice-mode local simulator; a real card sale routes through {@link pool} by
   * its reader's `provider`.
   */
  cardProvider?: PaymentProvider;
  collectionOwners?: () => CollectionOwners;
  refundSimulator?: PaymentProvider;
  /**
   * Optional only for suites that never reach the reader-pay path; a live boot always supplies it.
   */
  pool?: CardProviderPool;
  /**
   * Read by the full-disk gate, the reader payments and, through the deps they pass, the cash and
   * manual-card sale, collect and bill-payment routes. Unset, nothing is refused for a full disk; a live boot always
   * supplies it.
   */
  disk?: DiskFullState;
  /**
   * The start clock gate, read by `clockStopsRefund` when the tender refund and bill refund routes
   * check again after a provider wait. Unset, that check ignores the gate; a live boot always
   * supplies it.
   */
  clockUnconfirmed?: () => boolean;
  /**
   * Optional only for suites that never reach the reader-pay path; a live boot always supplies it.
   */
  providers?: readonly CardProviderContribution[];
  devMode?: boolean;
  deviceChooserEnabled?: boolean;
  /** The venue's default UI locale, distinct from its receipt language. */
  venueLocale: string;
  onboardingIntent?: OnboardingIntent;
  /** Injected by tests; production gets one `createPinThrottle()` per mount. */
  pinThrottle?: PinThrottle;
  pinRecovery?: {
    keyRing: KeyRing;
    assertPrimary: () => Promise<void>;
    mailAvailable: () => Promise<boolean>;
  };
  /** "Check the time": mounts the till's clock check when the seat can confirm a stop. */
  boxClock?: TillBoxClockDeps;
  invoiceEmailAvailable?: (tx: Transaction) => Promise<boolean>;
  testPages?: Pick<import("./page-test-pages.js").PageTestPages, "holdOn">;
  workforceEnabled?: boolean;
  attendanceResponsesEnabled?: boolean;
  /** Unset, Find a bill matches as it does while the list is being built. */
  customerSearch?: Pick<CustomerSearchList, "find">;
}
