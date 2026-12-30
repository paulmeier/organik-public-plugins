// A made-up GitHub, answering like the real API.
import { github } from "../scripts/github.mjs";

export const MANIFEST = {
  id: "note-count", name: "Note count", version: "1.0.0", minAppVersion: "1.0.0", apiVersion: 1,
  author: "Ada", description: "Counts words.", permissions: ["note:read"], ageRating: "4+",
};
export const ENTRY = { id: "note-count", name: "Note count", author: "Ada", description: "Counts words.", repo: "ada/note-count" };
export const CODE = 'const { Plugin } = require("@organik/plugin-api"); module.exports.default = class extends Plugin {};';

/** A good repository. Change what a test needs. */
export function goodRepo(manifest = MANIFEST) {
  const text = JSON.stringify(manifest, null, 2);
  return {
    info: { full_name: "ada/note-count", archived: false },
    root: {
      "manifest.json": text, "README.md": "# Note count", LICENSE: "MIT",
      "versions.json": JSON.stringify({ [manifest.version]: manifest.minAppVersion }),
    },
    releases: [{ tag: manifest.version, files: { "main.js": CODE, "manifest.json": text } }],
  };
}

export function fakeHub(repos) {
  return github(async (url, { headers }) => {
    const path = url.replace("https://api.github.com/repos/", "");
    const [owner, name, ...rest] = path.split("/");
    const repo = repos[`${owner}/${name}`];
    const no = new Response("{}", { status: 404 });
    const json = (value) => Response.json(value);
    if (!repo) return no;
    const release = (r) => r === undefined ? no : json({
      tag_name: r.tag, draft: false, prerelease: r.prerelease ?? false,
      assets: Object.entries(r.files).map(([file, data]) => ({
        id: `${repo.releases.indexOf(r)}:${file}`, name: file, size: r.size ?? data.length,
      })),
    });
    if (rest.length === 0) return json(repo.info);
    if (rest[0] === "contents") {
      if (rest[1] === "") return json(Object.keys(repo.root).map((file) => ({ type: "file", name: file })));
      if (!headers.accept.includes("raw")) throw new Error("asked for a file without raw");
      return rest[1] in repo.root ? new Response(repo.root[rest[1]]) : no;
    }
    if (rest[1] === "latest") return release(repo.releases.at(-1));
    if (rest[1] === "tags") return release(repo.releases.find((r) => r.tag === rest[2]));
    if (rest[1] === "assets") {
      const [index, file] = rest[2].split(":");
      return new Response(repo.releases[index].files[file]);
    }
    throw new Error(`unexpected ${url}`);
  }, undefined);
}
