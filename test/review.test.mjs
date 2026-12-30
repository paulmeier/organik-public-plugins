import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock, test } from "node:test";
import { check } from "../scripts/check.mjs";
import { load } from "../scripts/registry.mjs";
import { review } from "../scripts/review.mjs";
import { ENTRY, MANIFEST, fakeHub, goodRepo } from "./fake-github.mjs";

const said = [];
mock.method(console, "log", (text) => said.push(text));

function folder() {
  const dir = mkdtempSync(join(tmpdir(), "registry-"));
  writeFileSync(join(dir, "community-plugins.json"), JSON.stringify([ENTRY]));
  writeFileSync(join(dir, "reviewed-releases.json"), "{}");
  writeFileSync(join(dir, "delisted-plugins.json"), "[]");
  return dir;
}

test("from submission to a reviewed update", async () => {
  const dir = folder();
  const repo = goodRepo();
  const hub = fakeHub({ "ada/note-count": repo });
  await assert.rejects(review(hub, dir, "note-count", true), /Download and read it first/);
  await review(hub, dir, "note-count");
  assert.equal(readFileSync(join(dir, "review/note-count-1.0.0/main.js"), "utf8"), repo.releases[0].files["main.js"]);

  await review(hub, dir, "note-count", true, new Date("2026-12-30T12:00:00Z"));
  const { reviews } = load(dir);
  assert.equal(reviews["note-count"]["1.0.0"].reviewed, "2026-12-30");
  assert.deepEqual((await check(hub, load(dir))).problems, []);
  said.length = 0;
  await review(hub, dir);
  assert.deepEqual(said, ["No release is waiting for a review."]);

  // An update that wants more.
  const next = goodRepo({ ...MANIFEST, version: "1.10.0", permissions: ["note:read", "network"] });
  repo.root = next.root;
  repo.releases.push(...next.releases);
  said.length = 0;
  await review(hub, dir);
  assert.match(said[0], /1\.10\.0 needs a review: .*last reviewed: 1\.0\.0; NEW PERMISSIONS: network/);
});

test("refuses a release that changed after it was read", async () => {
  const dir = folder();
  const repo = goodRepo();
  const hub = fakeHub({ "ada/note-count": repo });
  await review(hub, dir, "note-count");
  repo.releases[0].files["main.js"] += "\n// more";
  await assert.rejects(review(hub, dir, "note-count", true), /isn't what was downloaded/);
  assert.deepEqual(load(dir).reviews, {});
});

test("doesn't download a release with problems", async () => {
  const repo = goodRepo();
  repo.root["versions.json"] = "{}";
  assert.equal(await review(fakeHub({ "ada/note-count": repo }), folder(), "note-count"), false);
});
