// Reads public repositories through GitHub's API.
const API = "https://api.github.com";

export class NotFound extends Error {}

export function github(fetch = globalThis.fetch, token = process.env.GITHUB_TOKEN) {
  async function get(path, accept = "application/vnd.github+json") {
    const response = await fetch(`${API}/${path}`, {
      headers: {
        accept,
        "user-agent": "organik-public-plugins",
        ...(token && { authorization: `Bearer ${token}` }),
      },
    });
    if (response.status === 404) throw new NotFound(path);
    if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${path}`);
    return response;
  }
  const json = async (path) => (await get(path)).json();
  return {
    repo: (repo) => json(`repos/${repo}`),
    root: (repo) => json(`repos/${repo}/contents/`),
    file: async (repo, name) =>
      (await get(`repos/${repo}/contents/${name}`, "application/vnd.github.raw+json")).text(),
    latest: (repo) => json(`repos/${repo}/releases/latest`),
    release: (repo, tag) => json(`repos/${repo}/releases/tags/${tag}`),
    asset: async (repo, id) =>
      Buffer.from(
        await (await get(`repos/${repo}/releases/assets/${id}`, "application/octet-stream")).arrayBuffer(),
      ),
  };
}
