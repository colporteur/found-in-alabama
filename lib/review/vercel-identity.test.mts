// npx tsx --test lib/review/vercel-identity.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { AUDIENCE, ISSUERS, TODO_PROJECT_ID, isVercelProject } from "./vercel-identity";

const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
const NOW = Date.parse("2026-12-31T18:00:00Z");
const s = NOW / 1000;
const good = { iss: ISSUERS[0], aud: AUDIENCE, project_id: TODO_PROJECT_ID, environment: "production", nbf: s - 10, exp: s + 3600 };
const load = async () => [{ ...pair.publicKey.export({ format: "jwk" }), kid: "k1" }];
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
function make(claims: object, head: object = { alg: "RS256", kid: "k1" }, key = pair.privateKey) {
  const body = `${b64(head)}.${b64(claims)}`;
  return `Bearer ${body}.${sign("RSA-SHA256", Buffer.from(body), key).toString("base64url")}`;
}
const ok = (auth: string | null) => isVercelProject(auth, TODO_PROJECT_ID, { now: NOW, load });

test("accepts the To-Do app in production, with either issuer", async () => {
  assert.equal(await ok(make(good)), true);
  assert.equal(await ok(make({ ...good, iss: ISSUERS[1] })), true);
});

test("refuses everything else", async () => {
  assert.equal(await ok(null), false);
  assert.equal(await ok("Bearer nonsense"), false);
  assert.equal(await ok(make({ ...good, project_id: "prj_other" })), false);
  assert.equal(await ok(make({ ...good, environment: "preview" })), false);
  assert.equal(await ok(make({ ...good, aud: "https://vercel.com/someone-else" })), false);
  assert.equal(await ok(make({ ...good, iss: "https://evil.example" })), false);
  assert.equal(await ok(make({ ...good, exp: s - 1 })), false);
  assert.equal(await ok(make({ ...good, exp: undefined })), false);
  assert.equal(await ok(make(good, { alg: "RS256", kid: "k1" }, other.privateKey)), false, "signed by someone else");
  assert.equal(await ok(make(good, { alg: "none", kid: "k1" })), false);
  assert.equal(await ok(make(good, { alg: "RS256", kid: "k2" })), false);
  const [h, , sig] = make(good).slice(7).split(".");
  assert.equal(await ok(`Bearer ${h}.${b64({ ...good, exp: s + 9e6 })}.${sig}`), false, "claims changed after signing");
});
