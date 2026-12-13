# Ship a bug-report patch release

Read this only after the user says yes to the ship question. That yes is the
authorization for every step below. It applies the "Bug-report skill releases"
exceptions in docs/Release Workflow.md: no new-feature confirmation, no What's
New tour gate, and no TO_DO.md confirmation. Every other gate in that document
still applies, so read it first if anything below is unclear.

Write the copy in each file the way the newest existing entries do it. Read the
latest entry before you write a new one.

## 1. Release files

1. **package.json and package-lock.json**: run
   `npm version <version> --no-git-tag-version`.
2. **KNOWN_BUGS.md**: remove the row from Open. Add it at the top of the Fixed
   table as `| <description> | v<version> |`.
3. **CHANGELOG.md**: append `## v<version> - <Short Release Theme>`, then the
   date line `*YYYY-MM-DD*`, then one bullet per fix:
   `- **<Short label>** - <what the user now sees>.` The newest version goes
   last. Never use an Unreleased section.
4. **README.md**: replace the single What's New bullet with the new version:
   `- **v<version> — <one-sentence summary>.** <one sentence of detail>. See
   the [changelog](CHANGELOG.md) for details and history.`
5. **TO_DO.md** (local, untracked): if it lists this bug, remove that item. Do
   not stage the file.
6. Do not edit src/data/whatsNew.js. Patch releases get no What's New entry.
7. Run `npm run build`. The prebuild step regenerates
   public/search-index.v1.json, and the build proves that the release builds.
   Rerun the regression test.
8. Cross-check CHANGELOG.md, README.md, and KNOWN_BUGS.md against the diff.

## 2. Commit and merge

1. Stage only the fix, its tests, the documents the fix needed, and the release
   files. Leave unrelated changes and TO_DO.md out.
2. Commit once on the branch, using the docs/Release Workflow.md format:

   ```
   v<version> - <Short Release Theme>

   <One summary sentence.>

   Highlights:
   - <change>
   ```

   End the message with the commit attribution lines that the session gives.
3. Main keeps one commit for each version. Update and fast-forward:
   - `git fetch origin main`
   - If origin/main moved, `git rebase origin/main`, then rerun the regression
     test and the regression-surface tests.
   - `git switch main && git merge --ff-only origin/main && git merge --ff-only <branch>`
4. Tag: `git tag v<version>`.

## 3. Push and release

1. `git push origin main`, then `git push origin v<version>`. Retry a network
   failure up to 4 times with backoff. If the push is refused, stop. Report the
   refusal, and leave the local main and tag as they are.
2. Write the release notes to a scratch file:

   ```
   # v<version> - <Short Release Theme>

   ## Bug Fixes

   ### <Feature area>
   - **<Short label>** - <what the user now sees>. (#<issue>)
   ```

   Add `(#<issue>)` only when the bug came from a GitHub issue.
3. Create the release:
   - Local session: `gh release create v<version> --title "v<version> - <Theme>" --notes-file <notes.md> --latest`
   - Cloud session, where only `gh api` works:
     `gh api repos/thejrudd/gridshift/releases -f tag_name=v<version> -f name="v<version> - <Theme>" -F body=@<notes.md> -f make_latest=true`

## 4. Deploy

Run `ssh -t gridshift deploy-gridshift --ref v<version>`. The script keeps the
old containers up until the new build succeeds. It accepts `--force` to
redeploy a commit that is already checked out. Do not use update.sh.

A cloud container has no `gridshift` SSH host. When the host is missing,
report the deploy as blocked and give the user the command in its own `bash`
block. A failed deploy is not a passing step: report the script output, and
leave the release in place.

## 5. Close out

1. Delete the branch locally (`git branch -d <branch>`). Delete it on origin
   too if it was pushed (`git push origin --delete <branch>`).
2. If the bug came from a GitHub issue, close it as the last step. Post a
   comment that thanks the reporter and says what was fixed in plain language.
   Give the evidence: the release link, the fix commit, the passing check, and
   the deployed version. End the comment with the GitHub footer that the
   session requires.
3. Archive the Claude Code sessions whose work just shipped, as the
   "Committing to main" section of docs/Release Workflow.md describes. Keep any
   session that also holds unshipped work. Name each session that you cannot
   place.

## 6. Final report (STE)

- **Summary**: v<version> is released and deployed, or the step that is
  blocked.
- **Release**: the URL.
- **Deploy**: the result, or the blocked command for the user to run.
- **Issue**: closed, or none.
- **Sessions**: what was archived and what was kept.
- **Status**: Complete only when the deploy succeeded. Otherwise Validated,
  with the blocked step named.
