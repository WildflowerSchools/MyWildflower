// Imported first by server/index.ts: in the staging copy, replace the live app's address and storage bucket
// (which come with the repository's .replit file) with staging's own, before any module reads them.
import { applyStagingEnv } from "./staging";

applyStagingEnv();
