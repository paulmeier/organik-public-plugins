# organik-public-plugins

The list of community plugins for organik, a mobile app for Org mode and Denote
notes. Each plugin lives in its author's own repository and is released from
there. This repository only says which ones are listed, and which releases were
reviewed.

> Organik can't browse or install from this list yet. That is being built, and
> the details here may change.

| File | What it holds |
| --- | --- |
| `community-plugins.json` | One entry for each listed plugin |
| `reviewed-releases.json` | The sha256 of each file in every reviewed release |
| `delisted-plugins.json` | Plugins that were removed, and why |

## Add your plugin

Your repository has to be public and have, at its root:

- `manifest.json`, with the plugin's `id`, `version`, `permissions` and `ageRating`
- `versions.json`, which maps each plugin version to the oldest organik version
  it works with, such as `{ "1.0.0": "1.0.0" }`
- `README.md` and `LICENSE`

Its newest GitHub release needs a tag that is exactly the version, such as
`1.0.0` with no `v`, with `main.js`, `manifest.json` and, if you have one,
`styles.css` attached.
[demo-plugin](https://github.com/paulmeier/demo-plugin) is a small, complete
example.

Then open a pull request that adds your entry at the end of
`community-plugins.json`:

```json
{
  "id": "note-count",
  "name": "Note count",
  "author": "Paul Meier",
  "description": "Shows how long the open note is, in words or characters. A small example for plugin authors.",
  "repo": "paulmeier/demo-plugin"
}
```

All but `repo` must be the same as in your `manifest.json`. You do this once:
later releases need no pull request.

### Checks

Each pull request is checked for all of the above. `main.js` also mustn't use
`eval`, `Function(…)`, `import(…)`, or `require` of anything but
`@organik/plugin-api`. The check looks at the whole file, so it finds them in
comments too. To run it yourself, with Node.js 22 or newer and nothing to
install:

```bash
node scripts/check.mjs
```

### Review

A maintainer then reads the code of your first release, tries it, and records
the sha256 of its files. Organik is to use that to tell a reviewed release from
one that isn't. A later release that asks for a new permission is reviewed again.

A plugin has to:

- do what its description says, and nothing hidden
- ask only for the permissions it needs
- say in its README what it sends over the internet, and where
- have a `main.js` that isn't obfuscated and can be built from its source
- have an age rating that fits what it can show

## Report a plugin

[Open a report](https://github.com/paulmeier/organik-public-plugins/issues/new?template=report-plugin.yml)
if a plugin does harm or breaks these rules. Reports are public. A maintainer
can remove a plugin from the list, and its id can't be used again.

How maintainers work is in [MAINTAINING.md](MAINTAINING.md).
