// What a listed plugin has to look like. The manifest rules are the app's own
// (lib/models/plugin_manifest.dart in organik), so keep the two in step.
import { createHash } from "node:crypto";
import { NotFound } from "./github.mjs";

const FIELDS = { id: 64, name: 60, author: 100, description: 500, repo: 140 };
const PERMISSIONS = ["note:read", "note:write", "vault:read", "vault:write", "ui:panel", "network"];
const AGE_RATINGS = ["4+", "9+", "13+", "16+", "18+"];
const ROOT_FILES = ["manifest.json", "versions.json", "README.md", "LICENSE"];
const RELEASE_FILES = { "main.js": 10 * 1024 * 1024, "manifest.json": 64 * 1024, "styles.css": 1024 * 1024 };

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const VERSION = /^\d{1,9}\.\d{1,9}\.\d{1,9}$/;
const REPO = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/;
// Line breaks, invisible characters and marks that turn text around.
const LAYOUT = /[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]/;

// Finds these in comments and strings too, and can't find a call that is
// hidden on purpose. The review is for that.
const BANNED = [
  [/\beval\b/, "eval"],
  [/\bnew\s+Function\b|(?<![.\w$])Function\s*\(/, "Function(…)"],
  [/\.\s*constructor\s*\(|\[\s*["'`]constructor["'`]\s*\]/, "a call to a constructor property"],
  [/\bimport\s*\(/, "import(…)"],
  [/\brequire\s*\(\s*(?!["'`]@organik\/plugin-api["'`]\s*\))/, "require of anything but @organik/plugin-api"],
];

export const sha256 = (data) => createHash("sha256").update(data).digest("hex");

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function checkText(object, key, max) {
  const value = object[key];
  if (typeof value !== "string" || value.trim() === "" || value.length > max) {
    return [`"${key}" must be text of 1 to ${max} characters.`];
  }
  if (LAYOUT.test(value)) return [`"${key}" has a line break or an invisible character.`];
  return value === value.trim() ? [] : [`"${key}" has a space at the start or end.`];
}

/** Problems with the list as a whole, without looking at any repository. */
export function checkList(list, delisted) {
  if (!Array.isArray(list)) return ["community-plugins.json must be a list."];
  const problems = [];
  const seen = { id: new Map(), name: new Map(), repo: new Map() };
  list.forEach((entry, index) => {
    const where = isObject(entry) && typeof entry.id === "string" ? entry.id : `Entry ${index + 1}`;
    const say = (text) => problems.push(`${where}: ${text}`);
    if (!isObject(entry)) return say("must be an object.");
    for (const [key, max] of Object.entries(FIELDS)) checkText(entry, key, max).forEach(say);
    for (const key of Object.keys(entry)) if (!(key in FIELDS)) say(`"${key}" isn't a field here.`);
    if (typeof entry.id === "string" && !ID.test(entry.id)) {
      say('"id" may only have small letters, digits and single hyphens.');
    }
    if (typeof entry.repo === "string" && !REPO.test(entry.repo)) say('"repo" must look like owner/name.');
    for (const key of Object.keys(seen)) {
      if (typeof entry[key] !== "string") continue;
      const value = entry[key].toLowerCase();
      if (seen[key].has(value)) say(`"${key}" is already used by ${seen[key].get(value)}.`);
      else seen[key].set(value, where);
    }
    if (delisted.some((plugin) => plugin.id === entry.id)) say("was delisted, so this id can't be used.");
  });
  return problems;
}

/** Problems with a plugin's manifest.json. */
export function checkManifest(manifest) {
  if (!isObject(manifest)) return ["manifest.json must be an object."];
  const problems = ["id", "name", "author", "description"].flatMap((key) =>
    checkText(manifest, key, FIELDS[key]),
  );
  for (const key of ["version", "minAppVersion"]) {
    if (typeof manifest[key] !== "string" || !VERSION.test(manifest[key])) {
      problems.push(`"${key}" must look like 1.0.0.`);
    }
  }
  if (!Number.isInteger(manifest.apiVersion) || manifest.apiVersion < 1) {
    problems.push('"apiVersion" must be a whole number from 1.');
  }
  if (!Array.isArray(manifest.permissions)) problems.push('"permissions" must be a list.');
  else {
    for (const permission of manifest.permissions) {
      if (!PERMISSIONS.includes(permission)) problems.push(`"${permission}" isn't a permission.`);
    }
  }
  if (!AGE_RATINGS.includes(manifest.ageRating)) {
    problems.push(`"ageRating" must be one of ${AGE_RATINGS.join(", ")}.`);
  }
  return problems.map((problem) => `manifest.json: ${problem}`);
}

export function checkCode(code) {
  return BANNED.filter(([pattern]) => pattern.test(code)).map(([, name]) => `main.js uses ${name}.`);
}

function parse(text, name, problems) {
  try {
    return JSON.parse(text);
  } catch {
    problems.push(`${name} isn't valid JSON.`);
  }
}

/** Downloads the files of one release. Throws `NotFound` if there is none. */
export async function download(hub, repo, version) {
  const release = await hub.release(repo, version);
  const problems = [];
  const files = {};
  if (release.draft || release.prerelease) problems.push(`Release ${version} is a draft or a pre-release.`);
  for (const [name, max] of Object.entries(RELEASE_FILES)) {
    const asset = release.assets.find((asset) => asset.name === name);
    if (!asset) {
      if (name !== "styles.css") problems.push(`Release ${version} has no ${name} attached.`);
    } else if (asset.size > max) problems.push(`${name} is larger than ${max / 1024} KB.`);
    else files[name] = await hub.asset(repo, asset.id);
  }
  return { files, problems };
}

/**
 * Looks at the repository of a listed plugin and its newest release.
 * Gives its problems, and the manifest and files if it got that far.
 */
export async function checkPlugin(hub, entry) {
  const problems = [];
  const done = (more) => ({ problems, ...more });
  let repo;
  try {
    repo = await hub.repo(entry.repo);
  } catch (error) {
    if (!(error instanceof NotFound)) throw error;
    problems.push(`There is no public repository ${entry.repo}.`);
    return done();
  }
  if (repo.full_name.toLowerCase() !== entry.repo.toLowerCase()) {
    problems.push(`The repository is now called ${repo.full_name}. Use that name.`);
  }
  if (repo.archived) problems.push("The repository is archived.");

  const root = new Set((await hub.root(entry.repo)).filter((f) => f.type === "file").map((f) => f.name));
  for (const name of ROOT_FILES) {
    if (!root.has(name)) problems.push(`${name} is missing at the root of the repository.`);
  }
  if (!root.has("manifest.json")) return done();
  const manifestText = await hub.file(entry.repo, "manifest.json");
  const manifest = parse(manifestText, "manifest.json", problems);
  if (manifest === undefined) return done();
  const wrong = checkManifest(manifest);
  problems.push(...wrong);
  if (wrong.length > 0) return done();

  for (const key of ["id", "name", "author", "description"]) {
    if (manifest[key] !== entry[key]) problems.push(`"${key}" isn't the same in the list and manifest.json.`);
  }
  const { version } = manifest;
  if (root.has("versions.json")) {
    const versions = parse(await hub.file(entry.repo, "versions.json"), "versions.json", problems);
    if (versions !== undefined && versions?.[version] !== manifest.minAppVersion) {
      problems.push(`versions.json must have "${version}": "${manifest.minAppVersion}".`);
    }
  }

  let files;
  try {
    const latest = await hub.latest(entry.repo);
    if (latest.tag_name !== version) {
      problems.push(`The newest release is ${latest.tag_name}, but manifest.json says ${version}.`);
    }
    const release = await download(hub, entry.repo, version);
    problems.push(...release.problems);
    files = release.files;
  } catch (error) {
    if (!(error instanceof NotFound)) throw error;
    problems.push(`There is no release with the tag ${version}.`);
    return done({ manifest });
  }
  if (files["main.js"]) problems.push(...checkCode(files["main.js"].toString("utf8")));
  if (files["manifest.json"]) {
    const released = parse(files["manifest.json"].toString("utf8"), "The released manifest.json", problems);
    if (released !== undefined && JSON.stringify(released) !== JSON.stringify(manifest)) {
      problems.push("The released manifest.json isn't the same as the one in the repository.");
    }
  }
  return done({ manifest, files });
}

/** The newest reviewed version of a plugin, if any. */
export function lastReviewed(reviews) {
  const number = (version) => version.split(".").map(Number);
  return Object.keys(reviews ?? {}).sort((a, b) => {
    const [x, y] = [number(a), number(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  }).at(-1);
}

/** Permissions that `manifest` asks for and the last reviewed version didn't. */
export function addedPermissions(manifest, reviews) {
  const last = lastReviewed(reviews);
  return last ? manifest.permissions.filter((p) => !reviews[last].permissions.includes(p)) : [];
}

/** Whether the review of one release says what that release has. */
export async function checkReview(hub, entry, version, review) {
  if (!VERSION.test(version) || !isObject(review) || !isObject(review.sha256) || !Array.isArray(review.permissions)) {
    return [`The review of ${version} isn't filled in right. Use scripts/review.mjs.`];
  }
  let release;
  try {
    release = await download(hub, entry.repo, version);
  } catch (error) {
    if (!(error instanceof NotFound)) throw error;
    return [`A review is recorded for ${version}, but there is no such release.`];
  }
  const names = new Set([...Object.keys(release.files), ...Object.keys(review.sha256)]);
  const problems = [...names]
    .filter((name) => !release.files[name] || sha256(release.files[name]) !== review.sha256[name])
    .map((name) => `The recorded sha256 of ${name} in ${version} isn't that of the release.`);
  try {
    const { permissions } = JSON.parse(release.files["manifest.json"].toString("utf8"));
    if (JSON.stringify([...permissions].sort()) !== JSON.stringify([...review.permissions].sort())) {
      problems.push(`The recorded permissions of ${version} aren't those of the release.`);
    }
  } catch {
    problems.push(`The manifest.json of ${version} can't be read.`);
  }
  return problems;
}
