import type { RateLimiter, SecurityEventSink } from "@/modules/security";
import type { ClientKind } from "@/shared/domain/client-terms";
import type { SchoolSettingsInput } from "../domain/settings";

/** Staff of one school. `schoolId` comes from the active profile, never from input. */
export interface SettingsActor {
  accountId: string;
  requestIp: string | null;
  schoolId: string | null;
  /** Only the coordination (school_admin) edits; the office sees the page read-only. */
  isCoordinator: boolean;
  /** D143: the words of the messages (escola or empresa). Missing reads as a school. */
  clientKind?: ClientKind | null;
}

export type SettingsEditor = SettingsActor & { schoolId: string };

export interface SchoolSettingsStore {
  /** ONE transaction as the coordinator's session (RLS + guard trigger): update, then audit before → after. */
  update(actor: SettingsEditor, input: SchoolSettingsInput): Promise<"ok" | "not_found">;
  /**
   * ONE transaction: lock the row, point it at `path` (null removes the logo), audit, then run `upload`.
   * If the upload fails, nothing changes. Returns the previous file, which the caller deletes.
   */
  setLogo(actor: SettingsEditor, path: string | null, upload: () => Promise<void>): Promise<{ previous: string | null } | "not_found">;
  /** As the viewer's session: is this the current logo of a school the viewer may read? */
  isCurrentLogo(viewer: { accountId: string; requestIp: string | null }, schoolId: string, path: string): Promise<boolean>;
}

/** Logo files in the private `school-logos` bucket (Storage API only). */
export interface LogoFiles {
  put(path: string, webp: Uint8Array): Promise<void>;
  remove(paths: readonly string[]): Promise<void>;
  read(path: string): Promise<Uint8Array<ArrayBuffer> | null>;
}

export type LogoResult = { webp: Uint8Array } | "unreadable" | "too_small";

export interface LogoProcessor {
  logo(bytes: Uint8Array): Promise<LogoResult>;
}

export interface SettingsDeps {
  settings: SchoolSettingsStore;
  logoFiles: LogoFiles;
  images: LogoProcessor;
  limiter: RateLimiter;
  events: SecurityEventSink;
  newId(): string;
  /** D121: demo mode refuses logo uploads. */
  demo?: boolean;
}
