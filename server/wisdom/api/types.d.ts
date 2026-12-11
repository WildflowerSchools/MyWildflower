import type { SessionUser } from "../shared/index.js";
// The signed-in reader. Named wisdomUser (Wisdom's own code called it user) because the host app's
// sign-in library already uses req.user for something else.
declare global { namespace Express { interface Request { wisdomUser?: SessionUser | null; } } }
export {};
