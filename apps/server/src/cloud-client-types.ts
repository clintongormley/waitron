import type { EmergencySpare } from "@waitron/contract";
import type { ErrorParams } from "@waitron/shared";
import type { CloudInstallationState } from "./cloud-installation.js";
import type { CloudSignInProfile } from "./cloud-sign-in.js";
import type { TlsIdentity } from "./tls.js";

export interface CloudRegistration {
  venueId: string;
  installationId: string;
  organisationId: string;
  legalBusinessId: string;
}

export interface CloudPairingView {
  requestId: string;
  venueId: string;
  environment: "test" | "production";
  expiresAt: string;
  state: "awaiting_cloud" | "awaiting_local" | "complete";
  organisationId?: string;
  legalBusinessId?: string;
  organisationName?: string;
  legalBusinessName?: string;
  /** Set while the request waits, once an owner of the venue's business chose a different one. */
  refusal?: "venue_in_other_business";
  registration?: CloudRegistration;
}

export interface CloudConnectionOptions {
  nodeId?: string;
  preparation?: {
    finish(venueId: string, personId: string): Promise<void>;
    resume?(available: () => Promise<boolean>): Promise<boolean>;
    nodeId: string;
    read(checkMenus: boolean): Promise<
      | {
          origin: string;
          venueId: string;
          installationId: string;
          nodeId: string;
          remoteAccess: boolean;
        }
      | undefined
    >;
  };
  managementOrigin?: string;
  signIn?: {
    callback: string;
    readProfile(): Promise<CloudSignInProfile>;
    setup?: boolean;
    demo?: boolean;
    prepare?: boolean;
    currentNodeId?(): string | undefined;
  };
  validateEmergencySpare?: (spare: EmergencySpare) => Promise<boolean>;
  onEmergencySpareRefused?: () => void;
  onReplacementChart?: (chart: unknown, state: CloudInstallationCredentials) => Promise<void>;
  onStreamReconnect?: () => void;
  onEmergencyChart?: (chart: unknown) => Promise<boolean>;
  onEmergencyHintsError?: (error: unknown) => void;
  stateDir: string;
  tunnelDir?: string;
  customerMenuTls?: () => TlsIdentity | undefined;
  origin: string;
  readVenueId(): Promise<string | null>;
  readVenueName(): Promise<string>;
  recordVenueId(venueId: string): Promise<void>;
  forgetVenueId(): Promise<void>;
  environment: "test" | "production";
}
export interface SavedEmergencyHints {
  registration: string;
  staffOrigin: string;
  address: string | null;
  open: boolean;
  asOf: string;
}

export interface CloudInstallationCredentials {
  origin: string;
  privateKey: string;
  publicKey: string;
  environment: "test" | "production";
  lifecycle?: CloudInstallationState;
  emergencySpare?: EmergencySpare;
  remoteAccessEnabled?: boolean;
  view?: { registration?: CloudRegistration };
}

export interface SavedCloudState extends CloudInstallationCredentials {
  outsideDashboardNode?: string;
  emailRelayEnabled?: boolean;
  paidEmailRelayEnabled?: boolean;
  signInCodeRelayEnabled?: true;
  emergencyHints?: SavedEmergencyHints;
  goLive?: {
    confirmedBy?: string;
    automatic?: true;
    refused?: true;
    retryReason?: NonNullable<ErrorParams["cloud.binding_conflict"]["reason"]>;
    sourceInstallationId: string;
    nodeId: string;
    tunnelPublicKey: string;
  };
  version: 2;
  signedIn?: true;
  demo?: true;
  venueId: string;
  requestId: string;
  code: string;
  view?: CloudPairingView;
}
