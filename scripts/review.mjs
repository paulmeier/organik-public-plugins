// For maintainers, see MAINTAINING.md.
//   node scripts/review.mjs                 lists releases that need a review
//   node scripts/review.mjs <id>            downloads the newest release to review/
//   node scripts/review.mjs <id> --approve  records the sha256 of what was downloaded
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { github } from "./github.mjs";
import { load, saveReviews, say } from "./registry.mjs";
import { addedPermissions, checkPlugin, lastReviewed, sha256 } from "./rules.mjs";

function describe(manifest, reviews) {
  const last = lastReviewed(reviews);
  const added = addedPermissions(manifest, reviews);
  return [
    `asks for ${manifest.permissions.join(", ") || "no permissions"}`,
    last ? `last reviewed: ${last}` : "never reviewed",
    ...(added.length > 0 ? [`NEW PERMISSIONS: ${added.join(", ")}`] : []),
  ].join("; ");
}

export async function review(hub, dir, id, approve = false, today = new Date()) {
  const { list, reviews } = load(dir);
  if (id === undefined) {
    let waiting = 0;
    for (const entry of list) {
      const { manifest, problems } = await checkPlugin(hub, entry);
      problems.forEach((problem) => say(`${entry.id}: ${problem}`));
      if (!manifest || reviews[entry.id]?.[manifest.version]) continue;
      waiting++;
      say(`${entry.id} ${manifest.version} needs a review: ${describe(manifest, reviews[entry.id])}`);
    }
    if (waiting === 0) say("No release is waiting for a review.");
    return true;
  }

  const entry = list.find((plugin) => plugin.id === id);
  if (!entry) throw new Error(`${id} isn't in community-plugins.json.`);
  const { manifest, files, problems } = await checkPlugin(hub, entry);
  if (problems.length > 0) {
    problems.forEach((problem) => say(`Problem  ${problem}`));
    return false;
  }
  const { version } = manifest;
  if (reviews[id]?.[version]) {
    say(`${id} ${version} was reviewed already.`);
    return true;
  }
  const folder = join(dir, "review", `${id}-${version}`);
  if (!approve) {
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder, { recursive: true });
    for (const [name, data] of Object.entries(files)) writeFileSync(join(folder, name), data);
    say(`${id} ${version} ${describe(manifest, reviews[id])}`);
    say(`Read the files in ${folder}, then run this again with --approve.`);
    return true;
  }
  if (!existsSync(folder)) throw new Error("Download and read it first: run this without --approve.");
  // What was read has to be what is recorded.
  const names = Object.keys(files).sort();
  const unchanged =
    JSON.stringify(readdirSync(folder).sort()) === JSON.stringify(names) &&
    names.every((name) => readFileSync(join(folder, name)).equals(files[name]));
  if (!unchanged) throw new Error("The release isn't what was downloaded. Download and read it again.");
  (reviews[id] ??= {})[version] = {
    reviewed: today.toISOString().slice(0, 10),
    permissions: manifest.permissions,
    sha256: Object.fromEntries(names.map((name) => [name, sha256(files[name])])),
  };
  saveReviews(dir, reviews);
  say(`Recorded the review of ${id} ${version} in reviewed-releases.json.`);
  return true;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  try {
    const approve = args.includes("--approve");
    const ok = await review(github(), ".", args.find((arg) => !arg.startsWith("--")), approve);
    process.exitCode = ok ? 0 : 1;
  } catch (error) {
    say(error.message);
    process.exitCode = 1;
  }
}
