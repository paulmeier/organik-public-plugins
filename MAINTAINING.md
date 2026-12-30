# For maintainers

You need Node.js 22 or newer, and nothing to install. GitHub allows only 60
requests an hour without a sign-in. For more, put
`GITHUB_TOKEN=$(gh auth token)` in front of a command.

## Review a submission

1. Wait for the **Check** on the pull request to pass, and look at its notes.
   Make sure the author of the pull request owns the plugin's repository.
2. Check out the pull request: `gh pr checkout <number>`
3. Download the release: `node scripts/review.mjs <id>`
4. Read the files it put in `review/`. The check finds plain calls to `eval` and
   the like, but not ones that are hidden on purpose, so look for code that
   hides what it does. Compare it with a build from the source.
5. Try it in organik, with made-up notes.
6. Record the review: `node scripts/review.mjs <id> --approve`. This refuses if
   the release changed after you downloaded it.
7. Commit `reviewed-releases.json` to the pull request, then merge it.

Never merge a review that the submitter recorded. The check says so when a pull
request has one.

## Review updates

Authors release without asking here, so look now and then:

```bash
node scripts/review.mjs
```

It lists every release that wasn't reviewed, and marks **NEW PERMISSIONS**. Those
come first. Review them the same way, in a pull request of your own.

## Remove a plugin

In one pull request, take its entry out of `community-plugins.json` and add it to
`delisted-plugins.json`:

```json
{ "id": "bad-plugin", "reason": "Sent notes to a server without saying so." }
```

Nobody can list that id again. Leave its reviews as they are.

## Reports

Organik's **Report** button is to open a filled-in issue with this address:

```text
https://github.com/paulmeier/organik-public-plugins/issues/new?template=report-plugin.yml&title=Report%3A+note-count&plugin=note-count&version=1.0.0
```

`plugin`, `version`, `reason` and `details` are the fields of the form.

## Change the checks

Run the tests, which don't use the internet: `node --test`

The rules for `manifest.json` have to stay the same as organik's own.
