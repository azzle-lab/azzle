import assert from "node:assert/strict";
import test from "node:test";
import handler from "./openai-challenge.js";

function run(method) {
  const out = { status: 0, headers: {}, body: "" };
  const res = {
    writeHead(status, headers) { out.status = status; out.headers = headers; },
    end(body) { out.body = body ?? ""; },
  };
  handler({ method }, res);
  return out;
}

test("openai challenge returns 404 when unset and the exact token when set", () => {
  delete process.env.OPENAI_APPS_CHALLENGE;
  assert.equal(run("GET").status, 404);
  process.env.OPENAI_APPS_CHALLENGE = "abc123token\n";
  const ok = run("GET");
  assert.equal(ok.status, 200);
  assert.equal(ok.body, "abc123token");
  assert.match(ok.headers["Content-Type"], /^text\/plain/);
  assert.equal(run("POST").status, 405);
  delete process.env.OPENAI_APPS_CHALLENGE;
});
