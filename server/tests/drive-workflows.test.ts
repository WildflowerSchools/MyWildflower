import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { createDoc, gdocConfigured } from "../platform/facilities/gdoc";
import { driveMeta, readNativeContent, uploadToDrive } from "../wisdom/api/services/native";

async function check() {
  const original = globalThis.fetch;
  const before = { ...process.env };
  const file = "0123456789abcdefghijkl";
  const permissions: unknown[] = [];
  const parents: string[] = [];
  let readable = true, calls = 0;
  try {
    delete process.env.FACILITIES_DRIVE_FOLDER_ID;
    process.env.GOOGLE_SHARED_DRIVE_ID = "library";
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: "test@example.org",
      private_key: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }) });
    globalThis.fetch = async (input, init) => {
      calls++;
      const url = new URL(String(input));
      if (url.hostname === "oauth2.googleapis.com") return Response.json({ access_token: "fixture", expires_in: 3600 });
      assert.equal(url.hostname, "www.googleapis.com");
      if (url.pathname.endsWith("/permissions")) {
        permissions.push(JSON.parse(String(init?.body)));
        return Response.json({});
      }
      if (url.pathname === "/upload/drive/v3/files") {
        parents.push(JSON.parse(String(init?.body).split("\r\n\r\n")[1]!.split("\r\n")[0]!).parents[0]);
        return Response.json({ id: file });
      }
      assert.equal(url.pathname, "/drive/v3/files/" + file);
      return readable ? Response.json({ id: file, mimeType: "application/pdf", capabilities: { canDownload: true } })
        : new Response(null, { status: 403 });
    };
    assert.equal(gdocConfigured(), false);
    await assert.rejects(createDoc("test", "test", []), /folder/);
    assert.equal(calls, 0);
    assert.equal((await driveMeta(file))?.id, file);
    readable = false;
    const count = calls;
    const denied = await readNativeContent({ nativeKind: "file", googleFileId: file, googleKind: "file",
      driveMime: "application/pdf", bodyMarkdown: null, title: "test" });
    assert.equal(denied.status, "private");
    assert.equal(calls, count + 1, "do not export after revocation");
    await uploadToDrive(Buffer.from("sample"), "test.txt", "text/plain", false);
    process.env.FACILITIES_DRIVE_FOLDER_ID = "letters";
    await createDoc("test", "sample", ["editor@example.org", "Editor@example.org"]);
    assert.deepEqual(parents, ["library", "letters"]);
    assert.deepEqual(permissions, [{ type: "user", role: "writer", emailAddress: "editor@example.org" }]);
    console.log("Drive workflow tests passed");
  } finally { globalThis.fetch = original; process.env = before; }
}
check().catch(e => { console.error(e); process.exitCode = 1; });
