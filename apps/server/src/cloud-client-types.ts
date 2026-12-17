import type { EmergencySpare } from "@waitron/contract";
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
  registration?: CloudRegistration;
}

export interface CloudConnectionOptions {
  preparation?: {
    finish(venueId: string, personId: string): Promise<void | string[]>;
    resume?(): Promise<void>;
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
    publicDemo?: boolean;
    demo?: boolean;
    currentNodeId?(): string | undefined;
  };
  validateEmergencySpare?: (spare: EmergencySpare) => Promise<boolean>;
  onEmergencySpareRefused?: () => void;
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
  emailRelayEnabled?: boolean;
  paidEmailRelayEnabled?: boolean;
  emergencyHints?: SavedEmergencyHints;
  skippedMenus?: string[];
  goLive?: {
    confirmedBy?: string;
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
