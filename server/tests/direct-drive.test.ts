import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { driveToken } from "../wisdom/api/lib/google-docs.js";

async function check() {
  const original = globalThis.fetch;
  const before = { ...process.env };
  try {
    delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
    assert.equal(await driveToken(), null);
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({
      client_email: "test@example.org",
      private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
    });
    process.env.GOOGLE_IMPERSONATE_EMAIL = "ignored@example.org";
    const scopes: string[] = [];
    globalThis.fetch = async (_url, init) => {
      const jwt = (init?.body as URLSearchParams).get("assertion")!;
      const claims = JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString());
      assert.equal("sub" in claims, false);
      scopes.push(claims.scope);
      return Response.json({ access_token: String(scopes.length), expires_in: 3600 });
    };
    assert.equal(await driveToken(), "1");
    assert.equal(await driveToken(true), "2");
    assert.equal(await driveToken(false), "1");
    assert.equal(await driveToken(true), "2");
    assert.deepEqual(scopes, ["https://www.googleapis.com/auth/drive.readonly", "https://www.googleapis.com/auth/drive"]);
  } finally {
    globalThis.fetch = original;
    process.env = before;
  }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
