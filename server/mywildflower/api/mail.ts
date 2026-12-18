import type { Mail, PersonRow, UserRow } from "./types";

// support@ is no longer copied on these emails (Dec 18 2026): each one is logged with its SendGrid delivery status
// instead, and administrators and the school's ops guide see it on the person's page (server/platform/emaillog).


const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The Rails mailer layout. */
export function layout(inner: string): string {
  return `<!DOCTYPE html>
<html>
  <head>
    <meta http-equiv="Content-Type" content="text/html; charset=utf-8" />
  </head>

  <body>
    ${inner}
  </body>
</html>
`;
}

const fullName = (p: PersonRow | null) => (p ? `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() : "");

const greetingName = (p: PersonRow | null) => {
  const first = (p?.first_name ?? "").trim();
  return first ? first.charAt(0).toUpperCase() + first.slice(1).toLowerCase() : "";
};

export function loginMail(user: UserRow, person: PersonRow | null, frontendUrl: string): Mail {
  const url = `${frontendUrl}/token?token=${user.authentication_token}`;
  const name = fullName(person);
  return {
    to: user.email,
    kind: "sign_in_link",
    subject: "Login to My Wildflower Platform",
    html: layout(`<p>
Dear ${esc(name)},
</p>
<p>
This is your personalized, secure <a href="${esc(url)}">login link</a> that expires in 24 hours. Please do not share with anyone else.
</p>

<p>
Wildflower Support
</p>`),
    text: `Dear ${name},

This is your personalized, secure login link that expires in 24 hours ${url}. 
Please do not share with anyone else.

Wildflower Support
`,
  };
}

export function passwordResetMail(user: UserRow, person: PersonRow | null, frontendUrl: string, appName: string): Mail {
  const url = `${frontendUrl}/token?token=${user.authentication_token}&redirect=/reset-password`;
  const first = greetingName(person);
  const hello = first ? `Dear ${first},` : "Hello,";
  return {
    to: user.email,
    kind: "password_reset",
    subject: `Password Reset Request - ${appName}`,
    html: layout(`<p>
  ${esc(hello)}
</p>

<p>
We received a request to reset your password for your ${esc(appName)} account. To proceed with the password reset, please click the link below:
</p>

<p>
<a href="${esc(url)}">Reset Your Password</a>
</p>

<p>
<strong>Important:</strong>
<ul>
  <li>This link can only be used once</li>
  <li>It will expire in 24 hours</li>
</ul>
</p>

<p>
If you have any questions or concerns, please contact our support team at support@wildflowerschools.org.
</p>

<p>
Warmly,<br/>
Wildflower Support
</p>`),
    text: `${hello}

We received a request to reset your password for your ${appName} account. To proceed with the password reset, please click the link below:

${url}

Important:
* This link can only be used once
* It will expire in 24 hours

If you have any questions or concerns, please contact our support team at support@wildflowerschools.org.

Warmly,
Wildflower Support
`,
  };
}

// ---- invitations ----

const link = (user: UserRow, frontendUrl: string) => `${frontendUrl}/token?token=${user.authentication_token}`;
const dear = (p: PersonRow | null, fallback: string) => {
  const first = greetingName(p);
  return first ? `Dear ${first},` : fallback;
};
const unique = (list: (string | null | undefined)[]) => [...new Set(list.filter((v): v is string => Boolean(v)))];

/** SchoolMailer#add_partner */
export function addPartnerMail(user: UserRow, person: PersonRow | null, schoolName: string, frontendUrl: string, appName: string): Mail {
  const url = link(user, frontendUrl);
  const first = greetingName(person);
  return {
    to: user.email, kind: "school_added",
    subject: `${appName} - You have been added to the ${schoolName} dashboard`,
    html: layout(`<p>
Dear ${esc(first)}, 
</p>
<p>
Exciting news! You have been added to the ${esc(appName)} dashboard for ${esc(schoolName)}. Please <a href="${esc(url)}">click here</a> to log in, update your profile and explore!
</p>
<p>
If you have any questions about your ${esc(appName)} account, please contact support@wildflowerschools.org.
</p>
<p>
Warmly,
Wildflower Support`),
    text: `Dear ${first}, 

Exciting news! You have been added to the ${appName} dashboard for ${schoolName}. Please click here (${url}) to log in, update your profile and explore!

If you have any questions about your ${appName} account, please contact support@wildflowerschools.org.

Warmly,
Wildflower Support
`,
  };
}

/** NetworkMailer#invite */
export function networkInviteMail(user: UserRow, person: PersonRow | null, frontendUrl: string, appName: string): Mail {
  const url = link(user, frontendUrl);
  const hello = dear(person, "Hello!");
  return {
    to: user.email, kind: "network_invite",
    subject: `Welcome to ${appName} - Log in to activate your account!`,
    html: layout(`<p>
  ${esc(hello)}
</p>
<p>
We are thrilled to welcome you to join <b>${esc(appName)}</b>, a platform that connects and supports Wildflower Teacher Leaders, Foundation Partners, and schools. Please <a href="${esc(url)}">click here</a> to activate your account and complete your directory profile!
</p>
<p>
If you have any questions about your ${esc(appName)} account, please contact support@wildflowerschools.org.
</p>
<p>
<br/>
Warmly,
<br/>
Wildflower Support
</p>`),
    text: `${hello}

We are thrilled to welcome you to join ${appName}, a platform that connects and supports Wildflower Teacher Leaders, Foundation Partners, and schools. Please click here (${url}) to activate your account and complete your directory profile!

If you have any questions about your ${appName} account, please contact support@wildflowerschools.org.

Warmly,
Wildflower Support`,
  };
}

/** SSJMailer#invite_partner: a partner invited to an emerging school. */
export function ssjInvitePartnerMail(
  user: UserRow, person: PersonRow | null, inviter: { email: string; name: string }, opsGuideEmail: string | null,
  frontendUrl: string, appName: string,
): Mail {
  const url = link(user, frontendUrl);
  const first = greetingName(person);
  return {
    to: user.email, cc: unique([opsGuideEmail, inviter.email]), kind: "startup_partner_invite",
    subject: `Welcome to ${appName} - Log in to begin your School Startup Journey!`,
    html: layout(`<p>
Dear ${esc(first)},
</p>
<p>
${esc(inviter.name)} has invited you to join them on the Wildflower School Startup Journey.
</p>
<p>
As a next step, we invite you to join <b>${esc(appName)}</b>, a platform that provides shared access to Wildflower’s School Startup Journey guide and resources. Please <a href="${esc(url)}">click here</a> to activate your account and begin your journey!
</p>
<p>
<br/>
Warmly,
<br/>
Wildflower Support
</p>`),
    text: `Dear ${first},

${inviter.name} has invited you to join the Wildflower School Startup Journey.

As a next step, we invite you to join ${appName}, a platform that provides shared access to Wildflower’s School Startup Journey guide and resources. Please click here (${url}) to activate your account and begin your journey!

Warmly,
Wildflower Support`,
  };
}

/** OpenTlMailer#invite_partner: a partner invited to an open school. */
export function openTlInvitePartnerMail(
  user: UserRow, person: PersonRow | null, inviter: { email: string; name: string }, schoolName: string,
  frontendUrl: string, appName: string,
): Mail {
  const url = link(user, frontendUrl);
  const first = greetingName(person);
  return {
    to: user.email, cc: unique([inviter.email]), kind: "school_partner_invite",
    subject: "Welcome to My Wildflower – Log in to activate your account!",
    html: layout(`<p>
Dear ${esc(first)},
</p>
<p>
${esc(inviter.name)} has invited you to join ${esc(appName)},  a platform that connects and supports Wildflower Teacher Leaders, Foundation Partners, and schools. Through ${esc(appName)} you will have access to the Wildflower network directory and ${esc(schoolName)}’s school dashboard. Please <a href="${esc(url)}">click here</a> to activate your account and complete your directory profile!
</p>
<p>
Warmly,
<br/>
Wildflower Support
</p>`),
    text: `Dear ${first},

${inviter.name} has invited you to join ${appName}, a platform that connects and supports Wildflower Teacher Leaders, Foundation Partners, and schools. Through ${appName} you will have access to the Wildflower network directory and ${schoolName}’s school dashboard. Please click here (${url}) to activate your account and complete your directory profile!

Warmly,
Wildflower Support
`,
  };
}

/** SSJMailer#invite: a founder invited to start the School Startup Journey. */
export function ssjInviteMail(user: UserRow, person: PersonRow | null, opsGuideEmail: string, frontendUrl: string, appName: string): Mail {
  const url = link(user, frontendUrl);
  const first = person?.first_name ?? "";
  return {
    to: user.email, cc: unique([opsGuideEmail]), kind: "startup_invite",
    subject: `Welcome to ${appName} - Log in to begin your School Startup Journey!`,
    html: layout(`<p>
  ${first ? `Dear ${esc(first)},` : "Hello!"}
</p>
<p>
We are thrilled that you are interested in beginning the School Startup Journey with Wildflower!
</p>
<p>
As a next step, we invite you to join <b>${esc(appName)}</b>, a platform that provides shared access to Wildflower’s School Startup Journey guide and resources. Please <a href="${esc(url)}">click here</a> to activate your account and begin your journey!
</p>
<p>
<br/>
Warmly,
<br/>
Wildflower Support
</p>`),
    text: `Dear ${first},

We are thrilled that you are interested in beginning the School Startup Journey with Wildflower!

As a next step, we invite you to join ${appName}, a platform that provides shared access to Wildflower’s School Startup Journey guide and resources. Please click here (${url}) to activate your account and begin your journey!

Warmly,
Wildflower Support`,
  };
}

/** SchoolMailer#notify_partners_new_workflow: a school's teacher leaders learn they have a new tool. */
export function newWorkflowMail(partners: { email: string; first_name: string | null }[], frontendUrl: string, appName: string): Mail {
  const firsts = partners.map((p) => p.first_name ?? "");
  const names = firsts.length <= 1 ? (firsts[0] ?? "") : `${firsts.slice(0, -1).join(", ")} and ${firsts[firsts.length - 1]}`;
  const url = `${frontendUrl}/login`;
  return {
    to: partners.map((p) => p.email), kind: "new_tool",
    subject: `${appName} - You have access to a new tool!`,
    html: `<!DOCTYPE html>
<html>
  <head>
    <meta content='text/html; charset=UTF-8' http-equiv='Content-Type' />
  </head>
  <body>
    <p>Dear ${esc(names)},</p>

    <p>Exciting news! Your school's dashboard has received access to a new tool! Please <a href="${esc(url)}">click here</a> to log in and explore!</p>

    <p>If you have any questions about your My Wildflower account, please contact <a href="mailto:support@wildflowerschools.org">support@wildflowerschools.org</a>.</p>

    <p>
      Warmly,<br>
      Wildflower Support
    </p>
  </body>
</html>`,
    text: `Dear ${names},

Exciting news! Your school's dashboard has received access to a new tool! Please click here to log in and explore: ${url}

If you have any questions about your My Wildflower account, please contact support@wildflowerschools.org.

Warmly,
Wildflower Support`,
  };
}

/**
 * SendGrid refuses (400 Bad Request) a message that names one address twice across to, cc and bcc,
 * which the old Mailgun sender allowed. Invitations copy the ops guide and the inviter, who can be the
 * invitee too, so every message is tidied before it goes: each address once,
 * kept in the first of to, cc, bcc that names it (case ignored).
 */
export function tidyRecipients(m: Mail): Mail {
  const seen = new Set<string>();
  const keep = (list: (string | null | undefined)[]) =>
    list.filter((a): a is string => {
      const k = String(a ?? "").trim().toLowerCase();
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  const to = keep(Array.isArray(m.to) ? m.to : [m.to]);
  const cc = keep(m.cc ?? []);
  const bcc = keep(m.bcc ? [m.bcc] : [])[0];
  const out: Mail = { ...m, to: Array.isArray(m.to) ? to : (to[0] ?? m.to) };
  if (cc.length) out.cc = cc; else delete out.cc;
  if (bcc) out.bcc = bcc; else delete out.bcc;
  return out;
}

/** What SendGrid said when it refused a message (its error body), for the log. */
export function mailError(err: unknown): string {
  const e = err as { message?: string; code?: number; response?: { body?: { errors?: { message?: string; field?: string }[] } } };
  const errors = e?.response?.body?.errors;
  const detail = Array.isArray(errors) && errors.length ? errors.map((x) => [x.field, x.message].filter(Boolean).join(": ")).join("; ") : "";
  return [e?.code, e?.message ?? String(err), detail].filter(Boolean).join(" ");
}
