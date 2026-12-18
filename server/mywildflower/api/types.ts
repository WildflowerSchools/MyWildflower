import type { Request } from "express";
import type { Pool } from "pg";
import type { Row } from "./jsonapi";

export interface Mail {
  to: string | string[];
  subject: string;
  html: string;
  text: string;
  bcc?: string;
  cc?: string[];
  /** What the email is (network_invite, startup_invite, sign_in_link ...), for the email log on the person's page. */
  kind?: string;
  /** The school (schools.id) an invitation was for, so it can be sent again from the person's page. */
  schoolId?: number | null;
}

export interface UserRow {
  id: number;
  email: string;
  encrypted_password: string;
  person_id: number | null;
  external_identifier: string;
  jti: string;
  authentication_token: string | null;
  authentication_token_created_at: Date | null;
  is_admin: boolean | null;
  deleted_at: Date | null;
}

export interface PersonRow {
  id: number;
  external_identifier: string;
  email: string | null;
  first_name: string | null;
  middle_name: string | null;
  last_name: string | null;
  [column: string]: unknown;
}

export interface MwOptions {
  /** Pool whose connections resolve unqualified names to the legacy tables (see createPool). */
  pool: Pool;
  /** Signs the API's own JWTs. A new secret, not the Rails one. */
  jwtSecret: string;
  /** Public address of the site, used in emailed links. Was FRONTEND_URL. */
  frontendUrl: string;
  /** Public address where this router is mounted, used in image links. Was HOST. */
  apiUrl: string;
  /** Was APP_NAME. */
  appName?: string;
  sendMail: (mail: Mail) => Promise<void>;
  /**
   * The emails sent to these addresses and what SendGrid reported about each, newest first (the host's email log,
   * server/platform/emaillog). Without it the person's page shows no email status.
   */
  emailLog?: { recentFor: (emails: string[], limit?: number) => Promise<EmailLogEntry[]> };
  /**
   * Called after every successful sign-in (password or emailed link) so the host app
   * can open its own shared session. Errors are logged and do not fail the sign-in.
   */
  onSignIn?: (req: Request, user: UserRow, person: PersonRow | null) => Promise<void> | void;
  /** Called after sign-out so the host app can close its shared session. */
  onSignOut?: (req: Request, user: UserRow) => Promise<void> | void;
  /** Called when an account is removed, so the host app can end that person's sessions everywhere. */
  onUserRemoved?: (email: string) => Promise<void> | void;
  /**
   * Called after a directory person or school is saved, with the row before and after, so the host app can send the
   * facts Field Guide keeps to Field Guide. Must not throw.
   */
  onDirectoryEdited?: (o: { table: "people" | "schools"; before: Row; after: Row; actingFor: string }) => Promise<void> | void;
  /** Email domains (lower case) that only an admin may change a person's address to. */
  protectedEmailDomains?: string[];
  /**
   * Whether this address belongs to Wildflower staff (the host's staff list). Staff may act for every school
   * (see access.ts), and only an admin may change a person's address to one on the list. Without it nobody is staff.
   */
  isStaff?: (email: string) => Promise<boolean>;
  /**
   * Called when a finished Startup Journey milestone has queued a stage request for Field Guide
   * (workflow/stage-gates.ts), so the host can send it once the change is committed. Must not throw.
   */
  onStageGateQueued?: () => void;
  now?: () => Date;
  /**
   * Where uploaded images are kept. `read` answers null for a missing key. Existing files keep the
   * keys they had in S3 (active_storage_blobs.key), so a store filled from the old bucket just works.
   */
  storage?: {
    name?: string;
    read: (key: string) => Promise<Buffer | null>;
    write: (key: string, body: Buffer, contentType: string) => Promise<void>;
  };
  /** Optional: makes a copy of an image at the given width (for example with sharp). Without it images are sent as stored. */
  resizeImage?: (body: Buffer, width: number) => Promise<Buffer>;
  /** Given long-running work started by a request (publishing a workflow version), so the host or a test can wait for it. */
  background?: (work: Promise<unknown>) => void;
  /**
   * Optional: calls Field Guide's API for MyWildflower (the host passes server/platform/fieldguide.ts). Used by Your
   * Schools (supported.ts) to read support assignments, and by a school invite (workflow/create.ts) to find or add the
   * school in Field Guide. Without it that page says Field Guide isn't connected, and an invite stays in MyWildflower.
   */
  fieldGuide?: <T = any>(method: "GET" | "POST", path: string, opts?: { body?: unknown; actingFor?: string }) => Promise<T>;
  /** The school year the yearly open-school checklist is dated in. Defaults to 2025-2026, as in the Rails code. */
  schoolYear?: { start: number; end: number };
}

declare module "express-serve-static-core" {
  interface Request {
    mwUser?: UserRow;
  }
}

/** One email in the host's email log (server/platform/emaillog/service.ts). */
export interface EmailLogEntry {
  id: number;
  email: string;
  kind: string | null;
  subject: string;
  school_id: number | null;
  status: string;
  status_at: string | Date;
  status_detail: string | null;
  opened_at: string | Date | null;
  sent_at: string | Date;
}
