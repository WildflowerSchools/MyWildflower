// node mywildflower-site/lib/sessionLogging.test.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = file => fs.readFileSync(path.join(__dirname, file), "utf8");
const app = read("../pages/_app.js");
const lines = [];
const source = app.match(/const reportError = (\(err\) => \{[\s\S]*?\n  \});/);
assert.ok(source);
const report = require("node:vm").runInNewContext(source[1], {
  console: { error: (...args) => lines.push(args.join(" ")) },
  isAbortCancelError: err => err.cancel,
  isHiddenTabTimeout: () => false,
});
const token = "Bearer synthetic-private-marker";
for (const status of [503, undefined, token, 600, 101.5]) {
  report({ message: token, response: { status, data: token }, config: { headers: { Authorization: token } } }, ["user", token]);
}
report({ cancel: true }, token);
assert.deepEqual(lines, ["Request failed 503", ...Array(4).fill("Request failed unavailable")]);
assert.match(app, /onError: reportError,/);
assert.doesNotMatch(read("useUserContext.js"), /console\./);
assert.doesNotMatch(read("redirectUser.js"), /console\.error\(.*?,/);
