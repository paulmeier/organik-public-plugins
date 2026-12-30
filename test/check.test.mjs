import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../scripts/check.mjs";
import { checkCode, checkManifest, sha256 } from "../scripts/rules.mjs";
import { CODE, ENTRY, MANIFEST, fakeHub, goodRepo } from "./fake-github.mjs";

const registry = (more) => ({ list: [ENTRY], reviews: {}, delisted: [], ...more });
const run = (repo, now, base) => check(fakeHub({ "ada/note-count": repo }), registry(now), base);
const problem = async (change, expected) => {
  const repo = goodRepo();
  change(repo);
  const { problems } = await run(repo);
  assert.equal(problems.length, 1, problems.join("\n"));
  assert.match(problems[0], expected);
};
const listed = async (list, expected, delisted = []) => {
  const { problems } = await run(goodRepo(), { list, delisted });
  assert.match(problems.join("\n"), expected);
};

test("a good submission passes, and waits for a review", async () => {
  const { problems, notes } = await run(goodRepo());
  assert.deepEqual(problems, []);
  assert.deepEqual(notes, [
    "note-count: version 1.0.0 asks for note:read.",
    "note-count: 1.0.0 is waiting for a review.",
  ]);
});

test("the list", async () => {
  await listed([ENTRY, { ...ENTRY, repo: "bob/x", name: "Other" }], /"id" is already used/);
  await listed([ENTRY, { ...ENTRY, id: "other", repo: "bob/x", name: "note COUNT" }], /"name" is already used/);
  await listed([ENTRY, { ...ENTRY, id: "other", name: "Other", repo: "Ada/Note-Count" }], /"repo" is already used/);
  await listed([{ ...ENTRY, id: "Note Count" }], /small letters/);
  await listed([{ ...ENTRY, id: "__proto__" }], /small letters/);
  await listed([{ ...ENTRY, repo: "https://github.com/ada/note-count" }], /owner\/name/);
  await listed([{ ...ENTRY, repo: "ada/note-count/../../x" }], /owner\/name/);
  await listed([{ ...ENTRY, stars: 5 }], /"stars" isn't a field/);
  await listed([{ ...ENTRY, description: "" }], /"description" must be text/);
  await listed([{ ...ENTRY, name: "Note\u202ecount" }], /invisible/);
  await listed([null], /must be an object/);
  await listed({}, /must be a list/);
  await listed([ENTRY], /was delisted/, [{ id: "note-count", reason: "Bad." }]);
  await listed([ENTRY], /delisted-plugins.json must be/, [{ id: "x" }]);
});

test("the repository", async () => {
  for (const name of ["versions.json", "README.md", "LICENSE", "manifest.json"]) {
    await problem((repo) => delete repo.root[name], new RegExp(`${name} is missing`));
  }
  await problem((repo) => (repo.info.archived = true), /archived/);
  await problem((repo) => (repo.info.full_name = "ada/new"), /now called ada\/new/);
  await problem((repo) => (repo.root["manifest.json"] = "{"), /isn't valid JSON/);
  await problem((repo) => (repo.root["versions.json"] = '{"0.9.0":"1.0.0"}'), /versions.json must have "1.0.0"/);
  await problem((repo) => (repo.root["versions.json"] = "null"), /versions.json must have/);
  const { problems } = await check(fakeHub({}), registry());
  assert.match(problems[0], /no public repository/);
});

test("the list and manifest.json say the same", async () => {
  const { problems } = await run(goodRepo(), { list: [{ ...ENTRY, author: "Eve" }] });
  assert.deepEqual(problems, ['note-count: "author" isn\'t the same in the list and manifest.json.']);
});

test("the release", async () => {
  await problem((repo) => (repo.releases = []), /no release with the tag 1.0.0/);
  await problem((repo) => repo.releases.push({ tag: "1.1.0", files: {} }), /newest release is 1.1.0/);
  await problem((repo) => (repo.releases[0].prerelease = true), /pre-release/);
  await problem((repo) => delete repo.releases[0].files["main.js"], /no main.js/);
  await problem((repo) => delete repo.releases[0].files["manifest.json"], /no manifest.json/);
  await problem((repo) => (repo.releases[0].files["styles.css"] = "x".repeat(2 ** 20 + 1)), /styles.css is larger/);
  await problem((repo) => {
    repo.releases[0].files["manifest.json"] = JSON.stringify({ ...MANIFEST, permissions: ["network"] });
  }, /released manifest.json isn't the same/);
  await problem((repo) => (repo.releases[0].files["main.js"] = `${CODE} eval("1")`), /main.js uses eval/);
});

test("a tag with a v", async () => {
  const repo = goodRepo();
  repo.releases[0].tag = "v1.0.0";
  const { problems } = await run(repo);
  assert.match(problems.join("\n"), /newest release is v1.0.0/);
  assert.match(problems.join("\n"), /no release with the tag 1.0.0/);
});

test("manifest rules", () => {
  assert.deepEqual(checkManifest(MANIFEST), []);
  const wrong = (change, expected) => assert.match(checkManifest({ ...MANIFEST, ...change }).join("\n"), expected);
  wrong({ version: "1.0" }, /"version"/);
  wrong({ minAppVersion: undefined }, /"minAppVersion"/);
  wrong({ apiVersion: "1" }, /"apiVersion"/);
  wrong({ permissions: ["camera"] }, /"camera" isn't a permission/);
  wrong({ permissions: undefined }, /"permissions" must be a list/);
  wrong({ ageRating: undefined }, /"ageRating"/);
  assert.match(checkManifest([])[0], /must be an object/);
});

test("banned calls", () => {
  for (const code of [
    'eval("x")', "(0, eval)(x)", "globalThis.eval(x)", 'new Function("x")', 'Function("x")()',
    "(async () => {}).constructor(x)", 'f["constructor"](x)', 'import("x")', 'require("fs")', "require(name)",
  ]) assert.equal(checkCode(code).length, 1, code);
  for (const code of [
    CODE, "require('@organik/plugin-api')", "function (a) {}", "const evaluation = medieval;", "isFunction(x)",
    "class A { constructor() { super(); } }", "import { Plugin } from 'x'", "a.importNote(x)",
  ]) assert.deepEqual(checkCode(code), [], code);
});

const files = goodRepo().releases[0].files;
const REVIEW = {
  reviewed: "2026-12-30", permissions: ["note:read"],
  sha256: { "main.js": sha256(files["main.js"]), "manifest.json": sha256(files["manifest.json"]) },
};
const reviews = { "note-count": { "1.0.0": REVIEW } };

test("a recorded review has to match the release", async () => {
  const good = await run(goodRepo(), { reviews });
  assert.deepEqual(good.problems, []);
  assert.match(good.notes.join("\n"), /Only a maintainer may do that/);
  assert.doesNotMatch(good.notes.join("\n"), /waiting/);

  const repo = goodRepo();
  repo.releases[0].files["main.js"] += " ";
  assert.match((await run(repo, { reviews })).problems.join("\n"), /recorded sha256 of main.js/);

  const styles = goodRepo();
  styles.releases[0].files["styles.css"] = "a{}";
  assert.match((await run(styles, { reviews })).problems.join("\n"), /recorded sha256 of styles.css/);

  const lie = { "note-count": { "1.0.0": { ...REVIEW, permissions: [] } } };
  assert.match((await run(goodRepo(), { reviews: lie })).problems.join("\n"), /recorded permissions/);
  const none = { "note-count": { "2.0.0": REVIEW } };
  assert.match((await run(goodRepo(), { reviews: none })).problems.join("\n"), /no such release/);
  const stray = { other: { "1.0.0": REVIEW } };
  assert.match((await run(goodRepo(), { reviews: stray })).problems.join("\n"), /isn't listed/);
});

test("only looks up what changed", async () => {
  const hub = fakeHub({}); // Knows no repository, so any look-up is a problem.
  assert.deepEqual(await check(hub, registry({ reviews }), registry({ reviews })), { problems: [], notes: [] });
});

test("a review can't be changed later", async () => {
  const other = { "note-count": { "1.0.0": { ...REVIEW, reviewed: "2027-01-01" } } };
  const { problems } = await run(goodRepo(), { reviews: other }, registry({ reviews }));
  assert.match(problems.join("\n"), /was changed/);
});

test("delisting", async () => {
  const gone = [{ id: "note-count", reason: "Bad." }];
  const { problems, notes } = await run(goodRepo(), { list: [], reviews, delisted: gone }, registry({ reviews }));
  assert.deepEqual(problems, []);
  assert.deepEqual(notes, ["note-count: is taken off the list."]);
  const back = await run(goodRepo(), { list: [] }, registry({ list: [], delisted: gone }));
  assert.deepEqual(back.notes, ["note-count: is no longer marked as delisted."]);
});

test("a moved repository is pointed out", async () => {
  const { notes } = await run(goodRepo(), {}, registry({ list: [{ ...ENTRY, repo: "eve/x" }] }));
  assert.match(notes.join("\n"), /moves from eve\/x to ada\/note-count/);
});
