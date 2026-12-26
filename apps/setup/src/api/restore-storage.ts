export type StorageBackup = { prefix: string; nodeId: string } & (
  | { kind: "live"; takenAt: string | null }
  | { kind: "file"; takenAt: string; key: string; size: number }
);
