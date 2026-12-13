---
name: bug-report
description: Take a GridShift bug from report to production — patch branch, KNOWN_BUGS.md entry, triage, an interactive fix choice, regression tests, evidence, then a confirmed merge, release, and deploy. Use whenever the user files, reports, or pastes a bug, a broken behavior, or a GitHub issue and wants it fixed, even if they do not say "bug report". Not for new features, design passes, or investigation-only questions.
---

# GridShift Bug Report

This skill owns one bug from intake to a deployed patch release. The user files
the bug, picks the fix, and approves the ship. You do everything else.

## Ground rules

- Write every reply, question, and summary in ASD-STE100 Simplified Technical
  English (STE): sentences of 25 words or fewer, active voice, simple tenses,
  plain words. The user reads these summaries to decide quickly; STE keeps them
  fast to scan.
- Ask questions interactively (AskUserQuestion when available), or as a
  numbered list the user can answer in one line. Give a recommendation for
  every question.
- There are exactly two required stops: the fix choice (step 5) and the ship
  question (step 7). Ask more only when the answer is genuinely the user's to
  make, for example when you cannot reproduce the bug and the report leaves the
  scope unclear. Between the stops, carry the work through without approval
  pauses.
- The skill does not authorize a ship by itself. The user's yes at step 7 is
  the authorization that docs/Release Workflow.md needs.
- Preserve unrelated modified, untracked, and scratch files.

## 1. Intake

1. Restate the bug in 2–4 STE sentences: what happens, what should happen,
   where (route or surface), and the device or mode if it matters. Note a
   GitHub issue number if there is one.
2. Search KNOWN_BUGS.md for the same bug.
   - An Open row exists: reuse it.
   - A Fixed row exists: this is a regression. Move the row back to Open and
     remove its Fixed In version, as docs/Release Workflow.md requires.
   - "Same bug" means the same user-visible symptom on the same surface. A
     similar row with a different symptom is a new bug. Name the similar row
     in the step 5 message, because its fix must keep working.
3. Run `git status --short`. If the tree holds changes that are not part of
   this bug, ask in your first message whether to leave them in place
   (recommended: `git switch` carries them along untouched, and you stage
   only this bug's files) or stash them with `git stash push -u -m "<label>"`.

## 2. Branch

1. Find the latest released version: the higher of package.json `version` and
   the newest `v*` tag (`git tag --sort=-v:refname | head -1`).
2. The branch version is the next patch: 9.5.3 → 9.5.4. If an unshipped
   branch already uses that number, take the next free one. Check local and
   remote branches: `git branch -a --list '*v<X.Y.Z>-*'`.
3. Name the branch `v<version>-<short-kebab-description>` that names what is
   fixed, for example `v9.5.4-heatmap-bye-week-rows`.
4. Start from the latest main: `git fetch origin main`, then
   `git switch -c <branch> origin/main`.
   - In a cloud session that started on a `claude/…` branch, rename it with
     `git branch -m <branch>` instead. CLAUDE.md forbids tool-named branches,
     and the user approved the rename. A local rename is always possible. If
     that branch was pushed already, the remote copy is deleted at the end
     with the other branch cleanup.
   - Handle unrelated changes as the user chose in step 1.3. Never commit them.

## 3. Document

Add a row at the bottom of the Open table in KNOWN_BUGS.md:

```
| <user-facing description of the bug> | Open (found in v<latest released version>) |
```

Write the description like the existing Fixed rows: user-facing behavior, one
or two sentences, no code names. It becomes the Fixed row and the changelog
line later, so write it well now.

## 4. Triage

1. Route with docs/Where To Edit.md, then read only the feature documents that
   the routed files need (CLAUDE.md lists them under Documentation routing).
   If Where To Edit has no entry for the surface, use docs/Architecture Map.md
   and a targeted grep for the visible label or route.
2. Reproduce the bug. Prefer a failing automated test: `tests/unit/*.test.mjs`
   for logic, `tests/e2e/` for routes and UI, `tests/drilldown/` for the player
   drilldown. If a test is impractical, reproduce in the browser with
   Playwright and keep the screenshot as "before" evidence.
   If the code does not match the report (for example, the report names a
   state or control that does not exist), find the real symptom behind the
   report. Say so plainly in step 5. Do not fix what the report literally says
   when the code shows a different problem.
3. Find the root cause and the blast radius. List the direct consumers of every
   function or component you expect to change (`grep` for imports and call
   sites). These consumers are the regression surface for step 6.
4. Check CLAUDE.md "Feature maintenance triggers" and "Navigation and
   high-risk surfaces". Scoring, Trade, Companion rows, routing, contexts, and
   provider code each bring required documents and audits.
5. Pick the model by docs/Agent Workflow.md. An uncertain root cause or a
   cross-surface bug goes to Opus. A known isolated cause stays local or goes
   to Sonnet.

## 5. Choose the fix (stop 1)

Present the triage and the fix options in one message:

- **Summary**: the root cause in 1–3 STE sentences.
- **Affected surfaces**: the files and features the fix touches.
- **Options**: 2–3 fixes. Give each a one-line user-visible effect, a risk,
  and the files. Mark one as recommended.

Look closely at UI/UX options, because the user cares most about them. Say
what the user sees and touches. Give the touch answer for every hover
behavior. Follow the Broadcast Editorial rules in CLAUDE.md. Give the
behavior without a BALLDONTLIE key when the fix touches provider data. When a
small mockup or screenshot makes the choice clearer, include it.

If only one sensible fix exists, still ask, as one yes/no question with the
fix described. Wait for the answer before you edit code.

## 6. Fix and validate

1. Implement the chosen fix. Keep it to the bug; queue other problems you find
   as separate tasks instead of fixing them here.
2. Add a regression test that fails before the fix and passes after it. Run it
   both ways when practical, and record both results.
3. Test the regression surface from step 4.3: run the existing tests that
   cover each touched file and each direct consumer. Find them with
   `grep -rl <module> tests/`. These tests prove that the touched features
   still behave as before.
4. Pick the depth from the validation tiers in docs/Agent Workflow.md. The
   ship step always runs `npm run build`, so lower tiers can leave it there. Tier 3
   surfaces (shared state, provider, scoring, routing, PWA) also need
   `npm run build` and the immediate integration tests. Run `npx eslint` on
   the changed files. When provider code changed, add a no-key test.
5. Repair failures that your change caused, then rerun. Report failures that
   existed before your change. Do not hide them, and do not fix them silently.
6. Get an independent review of the diff. docs/Agent Workflow.md makes review
   mandatory for release metadata, and this bug ships. Use the lowest
   sufficient tier (usually Sonnet). Use Opus for scoring, provider, data
   integrity, or routing changes.
7. Collect the evidence:
   - **Visual change**: Sonnet or Haiku subagents capture the fixed surface at
     desktop and mobile sizes in light and dark mode (4 screenshots). Add a
     "before" capture when you have one. Send them with SendUserFile, or put
     them where the user can open them.
   - **Non-visual change**: the test names, commands, and results, with a
     short explanation of what was wrong and what changed.

## 7. Report and ask to ship (stop 2)

Send one STE report:

- **Summary**: the fix in 1–2 sentences.
- **Cause**: what was wrong.
- **Change**: the changed files, with one line each.
- **Tests**: the regression test (fails before, passes after) and the
  regression-surface checks, with commands and results.
- **Evidence**: the screenshots, or the explanation.
- **Gaps**: checks not run and why, and live UI checks that the user owns.
- **Status**: Validated (docs/Agent Workflow.md statuses).

Then ask one interactive question. A yes means: the bug is fixed, move it to
Fixed in v<version>, merge to main, release, and deploy.

- Ship v<version> (recommended when every check passed)
- Change the fix (say what to change)
- Hold (keep the branch, do not ship)

On "Change the fix", go back to step 5 or 6 as the request needs, then ask
again. On "Hold", stop and leave the branch as it is.

## 8. Ship

After a yes, read references/ship.md and follow it. It covers the release
files, the commit, the merge, the tag, the GitHub release, the deploy, the
GitHub issue, branch cleanup, and session archiving. The task is Complete only
when the deploy succeeds. Otherwise it stays Validated, and you report the
exact blocked step.
