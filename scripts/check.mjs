// Checks a change to the registry:
//   node scripts/check.mjs [folder] [--base folder]
// With --base, only the plugins and reviews that differ from it are looked up.
import { pathToFileURL } from "node:url";
import { github } from "./github.mjs";
import { load, say } from "./registry.mjs";
import { addedPermissions, checkList, checkPlugin, checkReview } from "./rules.mjs";

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export async function check(hub, now, base = { list: [], reviews: {}, delisted: [] }) {
  const problems = [];
  const notes = [];
  if (!Array.isArray(now.delisted) || now.delisted.some((p) => typeof p?.id !== "string" || typeof p.reason !== "string")) {
    return { problems: ['delisted-plugins.json must be a list of { "id", "reason" }.'], notes };
  }
  problems.push(...checkList(now.list, now.delisted));
  if (problems.length > 0) return { problems, notes };

  for (const { id } of base.delisted) {
    if (!now.delisted.some((plugin) => plugin.id === id)) notes.push(`${id}: is no longer marked as delisted.`);
  }
  for (const entry of base.list) {
    if (!now.list.some(({ id }) => id === entry.id)) notes.push(`${entry.id}: is taken off the list.`);
  }

  for (const entry of now.list) {
    const { id } = entry;
    const before = base.list.find((old) => old.id === id);
    const reviews = now.reviews[id] ?? {};
    const oldReviews = base.reviews[id] ?? {};
    for (const [version, review] of Object.entries(reviews)) {
      if (same(review, oldReviews[version])) continue;
      if (oldReviews[version]) problems.push(`${id}: the review of ${version} was changed. A changed release needs a new version.`);
      notes.push(`${id}: a review of ${version} is recorded here. Only a maintainer may do that.`);
      problems.push(...(await checkReview(hub, entry, version, review)).map((text) => `${id}: ${text}`));
    }
    if (same(entry, before)) continue;
    if (before && before.repo !== entry.repo) notes.push(`${id}: moves from ${before.repo} to ${entry.repo}.`);
    const found = await checkPlugin(hub, entry);
    problems.push(...found.problems.map((text) => `${id}: ${text}`));
    if (found.manifest) {
      const { version, permissions } = found.manifest;
      notes.push(`${id}: version ${version} asks for ${permissions.join(", ") || "no permissions"}.`);
      const added = addedPermissions(found.manifest, oldReviews);
      if (added.length > 0) notes.push(`${id}: new since the last review: ${added.join(", ")}.`);
      if (!reviews[version]) notes.push(`${id}: ${version} is waiting for a review.`);
    }
  }
  for (const id of Object.keys(now.reviews)) {
    if (!now.list.some((entry) => entry.id === id) && !same(now.reviews[id], base.reviews[id])) {
      problems.push(`${id}: a review is recorded, but the plugin isn't listed.`);
    }
  }
  return { problems, notes };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--base");
  const base = at < 0 ? undefined : load(args.splice(at, 2)[1]);
  try {
    const { problems, notes } = await check(github(), load(args[0] ?? "."), base);
    notes.forEach((note) => say(`Note     ${note}`));
    problems.forEach((problem) => say(`Problem  ${problem}`));
    say(problems.length === 0 ? "All checks passed." : `${problems.length} to fix.`);
    process.exitCode = problems.length === 0 ? 0 : 1;
  } catch (error) {
    say(`Couldn't check: ${error.message}`);
    process.exitCode = 1;
  }
}
