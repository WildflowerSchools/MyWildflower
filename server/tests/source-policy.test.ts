import assert from "node:assert/strict";
import { pickerConfig, sourceUses } from "../wisdom/api/lib/source-policy.js";

const reader = "reader@example-project.iam.gserviceaccount.com";
const client = "123-demo.apps.googleusercontent.com";
const env = {
  GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: reader, private_key: "never-return" }),
  WISDOM_PICKER_PROJECT_NUMBER: "123", WISDOM_PICKER_CLIENT_ID: client,
  WISDOM_PICKER_BROWSER_KEY: "fixture", WISDOM_FILE_PICKER: "1",
};
assert.deepEqual(pickerConfig(env), { reader, picker: { project: "123", client, key: "fixture" } });
for (const json of ["", "{", "null", '{"client_email":"example@example.org"}']) {
  assert.equal(pickerConfig({ ...env, GOOGLE_SERVICE_ACCOUNT_JSON: json }), null);
}
for (const override of [{ MW_STAGING: "true" }, { MW_STAGING: "1" }, { WISDOM_FILE_PICKER: undefined },
  { WISDOM_PICKER_PROJECT_NUMBER: "456" }, { WISDOM_PICKER_BROWSER_KEY: "" }]) {
  assert.deepEqual(pickerConfig({ ...env, ...override }), { reader, picker: null });
}
assert.deepEqual(sourceUses([
  { id: "a", googleFileId: "shared", snapshotOf: null, inlineImages: [{ driveId: "image" }], nativeAttachments: [{ driveId: "shared" }] },
  { id: "b", googleFileId: null, inlineImages: [{ driveId: "image" }], snapshotOf: { googleFileId: "shared" }, nativeAttachments: [{ driveId: "attachment" }] },
]), [{ file: "shared", items: ["a", "b"] }, { file: "image", items: ["a", "b"] }, { file: "attachment", items: ["b"] }]);
const file = "0123456789abcdefghijk";
const linked = { id: "one", googleFileId: null, nativeAttachments: [], inlineImages: [], snapshotOf: null,
  linkedDocs: [
    { url: "https://docs.google.com/document/d/" + file + "/edit" },
    { url: "https://docs.google.com/document/d/" + file + "/edit" },
    { url: "https://example.org/document/d/0123456789abcdefghij" },
  ] };
assert.deepEqual(sourceUses([linked, { ...linked, id: "two", googleFileId: file }]),
  [{ file, items: ["one", "two"] }]);
console.log("Source policy tests passed");
