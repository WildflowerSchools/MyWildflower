import { Router, type Request, type Response } from "express";
import { ts } from "../db";
import { loginMail, passwordResetMail } from "../mail";
import { serializeUser } from "../serializers/user";
import type { MwOptions, PersonRow, UserRow } from "../types";
import { issueJwt, newJti } from "./jwt";
import { requireUser, userFromRequest } from "./middleware";
import { friendlyToken, hashPassword, verifyPassword } from "./password";
import { mayUseStaging, STAGING_SIGN_IN_REFUSED } from "../../../staging";

/** Emailed links stayed valid for 7 days in the Rails app (the emails themselves say 24 hours). */
export const EMAIL_TOKEN_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
const INVALID = { error: "Invalid Email or password." };
const PASSWORD_LENGTH = { min: 6, max: 128 };

const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: (err?: unknown) => void) =>
    fn(req, res).catch(next);

export function authRoutes(opts: MwOptions): Router {
  const router = Router();
  const { pool } = opts;
  const now = () => opts.now?.() ?? new Date();
  const appName = opts.appName ?? "Wildflower Platform";

  const findByEmail = async (email: unknown): Promise<UserRow | null> => {
    if (typeof email !== "string" || !email.trim()) return null;
    const { rows } = await pool.query<UserRow>("SELECT * FROM users WHERE email = $1 AND deleted_at IS NULL", [
      email.trim().toLowerCase(),
    ]);
    return rows[0] ?? null;
  };

  const personOf = async (user: UserRow): Promise<PersonRow | null> => {
    if (user.person_id == null) return null;
    const { rows } = await pool.query<PersonRow>("SELECT * FROM people WHERE id = $1 AND deleted_at IS NULL", [
      user.person_id,
    ]);
    return rows[0] ?? null;
  };

  /** Finds the user for an emailed link and uses the link up. */
  const consumeEmailToken = async (token: string): Promise<UserRow | null> => {
    const cutoff = new Date(now().getTime() - EMAIL_TOKEN_LIFETIME_MS);
    const { rows } = await pool.query<UserRow>(
      `UPDATE users SET authentication_token = NULL, authentication_token_created_at = NULL, updated_at = $3
        WHERE authentication_token = $1 AND authentication_token_created_at > $2 AND deleted_at IS NULL
        RETURNING *`,
      [token, ts(cutoff), ts(now())],
    );
    return rows[0] ?? null;
  };

  const newEmailToken = async (user: UserRow): Promise<UserRow> => {
    const { rows } = await pool.query<UserRow>(
      "UPDATE users SET authentication_token = $2, authentication_token_created_at = $3, updated_at = $3 WHERE id = $1 RETURNING *",
      [user.id, friendlyToken(), ts(now())],
    );
    return rows[0];
  };

  // POST /login with {user: {email, password}}, or POST /login?auth_token=<token from an emailed link>.
  router.post(
    "/login",
    wrap(async (req, res) => {
      let user: UserRow | null = null;
      const token = req.query.auth_token;
      if (typeof token === "string" && token) {
        user = await consumeEmailToken(token);
      } else {
        const creds = (req.body?.user ?? {}) as { email?: unknown; password?: unknown };
        const found = await findByEmail(creds.email);
        const password = typeof creds.password === "string" ? creds.password : "";
        // Always run one comparison so the timing does not reveal which emails exist.
        const ok = await verifyPassword(password, found?.encrypted_password || DUMMY_HASH);
        user = found && ok ? found : null;
      }
      if (!user) return res.status(401).json(INVALID);
      if (!mayUseStaging({ email: user.email, isAdmin: user.is_admin })) return res.status(403).json({ error: STAGING_SIGN_IN_REFUSED });

      const { body, person } = await serializeUser(user, opts, { self: true });
      if (opts.onSignIn) {
        try {
          await opts.onSignIn(req, user, person);
        } catch (err) {
          console.error("[mw] onSignIn failed", err);
        }
      }
      res.set("Authorization", `Bearer ${issueJwt(user, opts.jwtSecret, now())}`);
      res.set("Access-Control-Expose-Headers", "Authorization");
      res.status(200).json(body);
    }),
  );

  // Not in Rails: lets the site open the host app's shared session for someone already signed in
  // here (for example when another part of the app sends them to /login?next=...).
  router.post(
    "/session",
    wrap(async (req, res) => {
      const user = await userFromRequest(req, opts);
      if (!user) return res.status(401).json(INVALID);
      if (opts.onSignIn) await opts.onSignIn(req, user, (await serializeUser(user, opts)).person);
      res.status(204).end();
    }),
  );

  router.delete(
    "/logout",
    wrap(async (req, res) => {
      const user = await userFromRequest(req, opts);
      if (!user) return res.status(401).json({ status: 401, message: "Couldn't find an active session." });
      // Replacing jti cancels every token issued so far, as the Rails app did.
      await pool.query("UPDATE users SET jti = $2, updated_at = $3 WHERE id = $1", [user.id, newJti(), ts(now())]);
      if (opts.onSignOut) {
        try {
          await opts.onSignOut(req, user);
        } catch (err) {
          console.error("[mw] onSignOut failed", err);
        }
      }
      res.status(200).json({ status: 200, message: "logged out successfully" });
    }),
  );

  // Both answer the same whether or not the email is known.
  router.post(
    "/users/email_login",
    wrap(async (req, res) => {
      const found = await findByEmail(req.body?.email);
      // The staging copy sends sign-in links only to people who may sign in there.
      if (found && mayUseStaging({ email: found.email, isAdmin: found.is_admin })) {
        const user = await newEmailToken(found);
        await opts.sendMail(loginMail(user, await personOf(user), opts.frontendUrl));
      }
      res.json({ message: "Email sent successfully" });
    }),
  );

  router.post(
    "/users/password_reset",
    wrap(async (req, res) => {
      const found = await findByEmail(req.body?.email);
      // The staging copy sends sign-in links only to people who may sign in there.
      if (found && mayUseStaging({ email: found.email, isAdmin: found.is_admin })) {
        const user = await newEmailToken(found);
        await opts.sendMail(passwordResetMail(user, await personOf(user), opts.frontendUrl, appName));
      }
      res.json({ message: "Email sent successfully" });
    }),
  );

  // PUT /signup sets the signed-in user's password (the site's "set password" and "reset password" pages).
  const setPassword = wrap(async (req, res) => {
    const user = req.mwUser!;
    const { password, password_confirmation: confirmation } = (req.body?.user ?? {}) as Record<string, unknown>;
    const errors: string[] = [];
    if (typeof password !== "string" || password.length === 0) {
      errors.push("Password can't be blank");
    } else {
      if (password.length < PASSWORD_LENGTH.min) errors.push(`Password is too short (minimum is ${PASSWORD_LENGTH.min} characters)`);
      if (password.length > PASSWORD_LENGTH.max) errors.push(`Password is too long (maximum is ${PASSWORD_LENGTH.max} characters)`);
      // Rails did not compare the two fields. Checking is stricter, and the site always sends both.
      if (confirmation !== undefined && confirmation !== password) errors.push("Password confirmation doesn't match Password");
    }
    if (errors.length) {
      return res.status(422).json({
        status: { message: `User couldn't be created successfully. ${toSentence(errors)}` },
      });
    }
    const { rows } = await pool.query<UserRow>(
      "UPDATE users SET encrypted_password = $2, updated_at = $3 WHERE id = $1 RETURNING *",
      [user.id, await hashPassword(password as string), ts(now())],
    );
    const { body } = await serializeUser(rows[0], opts, { hasPassword: true, self: true });
    res.status(200).json(body);
  });
  router.put("/signup", requireUser(opts), setPassword);
  router.patch("/signup", requireUser(opts), setPassword);

  return router;
}

// A valid bcrypt hash of a random value, compared against when the email is unknown.
const DUMMY_HASH = "$2b$12$aS48JQG2Wn9KGb5F5kJiUeIDn6St4GlCR8uca.wmbjRFMeu1FPoFa";

function toSentence(items: string[]): string {
  if (items.length <= 1) return items.join("");
  if (items.length === 2) return items.join(" and ");
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}
