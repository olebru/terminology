# terminology

A Claude Code plugin and a reusable GitHub Actions workflow that make naming a human decision: a qualified human architect approves every concept and every term in the glossary of a project. The terminologist drafts the glossary diff of a task in the working branch before design and code, and finalizes it before the pull request; the diff ships in the pull request with the code, and the merge of that pull request into the default branch approves it. The code owners file makes the qualified human architects the required reviewers of every pull request that changes `glossary/`.

A project has its glossary in `glossary/`: one file per concept with its definition and terms, the contexts, the general words and the glossary check configuration. The format is in [starting-glossary/README.md](starting-glossary/README.md). This repository is itself a project; its own glossary is in [glossary/](glossary/). Those concepts describe the naming process and are only here: adoption gives a project the format and the process, never concepts or terms, so the only words in a project's glossary are the ones its qualified human architects decided.

## What the plugin provides

| Part | Path | What it does |
| --- | --- | --- |
| terminologist | `agents/terminologist.md` | The Claude Code agent that drafts the concept plan of a task as one glossary diff in the working branch, is the only agent that edits `glossary/`, changes the diff whenever a name changes, finalizes it before the pull request and runs the end review of a change. Only a real ambiguity becomes a question, at most one per concept, in a block at the end of its report, which the agent that started it asks the user through the AskUserQuestion tool. |
| edit hook | `scripts/edit-hook.mjs` | Runs the glossary check on an Edit or Write tool call with the glossary of the working tree and denies it on a finding. Denies an Edit or Write under `glossary/` when the hook input names an agent other than `terminology:terminologist`. |
| commit hook | `scripts/commit-hook.mjs` | Runs the glossary check on the staged files of a `git commit` with the glossary of the index and denies it on a finding and on `-a` or `--all`. |
| Contextive file hook | `scripts/contextive-file-hook.mjs` | Writes `contextive.glossary.yml` from the glossary of the working tree after each Edit or Write tool call on a file under `glossary/`, when the file differs from the generated one. |
| glossary check | `scripts/glossary-check.mjs` | Reads the glossary and the general words from the working tree (`--edit`, `--all`), the index (`--staged`), the head of the range (`--range`) or the ref of `--glossary`, and reports, in each new declared name, a word outside the vocabulary, a word outside its contexts and an ambiguous word, and each new rejected word. Modes: `--edit`, `--staged`, `--range <base>..<head>` and `--all`. The finalize check, `--finalize <base> [--summary <file>]`, compares the base with the working tree: it exits 1 on a glossary finding in a changed file, a file under `glossary/` that does not parse, a Contextive file or code owners file that differs from the generated one, and a concept both added and retired, and lists each unused addition, an added concept, term or general word that no changed file outside `glossary/` contains, without changing the exit code. Advisory mode applies to the glossary findings only. |
| glossary check workflow | `.github/workflows/glossary-check.yml` | The reusable workflow that the CI of a project calls. It runs the finalize check: for a pull request from the first parent of the merge commit, for a push from the commit before the push, and for a new branch from its merge base with the default branch. It writes the concepts and general words that the change adds, changes, retires and removes to the job summary. |
| Contextive file | `scripts/contextive-file.mjs` | Generates `contextive.glossary.yml` from the glossary for editor hovers. |
| code owners file | `scripts/code-owners-file.mjs` | Writes the lines of the CODEOWNERS file for `/glossary/`, `/contextive.glossary.yml` and the file itself from `qualified-human-architects`, and leaves every other line unchanged. `--check` exits 1 when the committed lines differ. |
| migration | `scripts/migrate.mjs` | Removes the unchanged copies of terminology's own concepts that adoption before 2.1 put into `glossary/`, and the context `terminology` once nothing uses it; rewrites concept files of the 1.x format into the current one; prints what the qualified human architects must decide. |
| starting general words | `scripts/starting-general-words.mjs` | Builds `glossary/general-words.txt` from the declared names of the default branch and the starting lists in `starting-general-words/` (the common list and one per programming language in use, or all of them for a project without code), without the words that are terms in the glossary, and prints a review table with the source of each word. |
| adoption | `scripts/adopt.mjs` | Copies the starting glossary into `glossary/`, builds the starting general words and generates the Contextive file. It adds no concepts and no contexts. |
| starting glossary | `starting-glossary/` | The format README, an empty `contexts.yml` and the glossary check configuration. |

The edit hook reads the glossary from the working tree and the commit hook from the index; they fetch nothing and skip every check while `glossary/general-words.txt` is absent there. They run on Node and require Claude Code 2.1.295 or later.

## Adoption

1. Enable the plugin in the project's `.claude/settings.json`:

   ```json
   {
     "extraKnownMarketplaces": {
       "olebru": { "source": { "source": "github", "repo": "olebru/terminology" } }
     },
     "enabledPlugins": { "terminology@olebru": true }
   }
   ```

2. Run adoption from the project root with the scripts of a terminology checkout at a release tag:

   ```sh
   git clone --depth 1 --branch vX.Y.Z https://github.com/olebru/terminology ../terminology
   node ../terminology/scripts/adopt.mjs
   ```

   Adoption leaves every existing file unchanged and reports each clash. Review the starting general words table it prints: every word in `glossary/general-words.txt` becomes a general word, which a new declared name may contain without naming a concept. The words of the glossary's terms count in the branch that adds their concepts, and the merge of its pull request approves them.

3. Start the terminologist to record the project's contexts in `glossary/contexts.yml` and its concepts as they are. It returns every open question as a block for the AskUserQuestion tool; nothing open goes into a file.

4. List the GitHub logins of the qualified human architects under `qualified-human-architects` in `glossary/glossary-check.yml` and generate the code owners file:

   ```sh
   node ../terminology/scripts/code-owners-file.mjs
   ```

   Open the first pull request with `glossary/`, `contextive.glossary.yml` and the code owners file. A qualified human architect merges it, and the merge approves every concept in it.

5. Open a separate PR that adds the glossary check workflow to the project's CI:

   ```yaml
   jobs:
     glossary-check:
       uses: olebru/terminology/.github/workflows/glossary-check.yml@vX.Y.Z
   ```

   The input `runs-on` takes the `runs-on` value of the job as JSON, for example `with: { runs-on: '["self-hosted", "linux"]' }`; the default is `'"ubuntu-latest"'`.

6. Protect the default branch: make the glossary check a required status check, and require a review from code owners, so that only a qualified human architect approves a pull request that changes `glossary/`.

## Upgrade from 1.x to 2.0

Terminology 2.0 changes the concept file: `kind-of` is now `is-a`; `status`, `approved` and `questions` are removed, because the merge of the pull request that adds a concept is the approval; a retired concept has `retired: <date>`. Every concept on the default branch counts, so concepts that had the status `as-is` or `proposed` count once the migration PR is merged.

1. Update the plugin to 2.0.0 and run the migration from the project root with the scripts of a terminology checkout at `v2.0.0`:

   ```sh
   node ../terminology/scripts/migrate.mjs
   node ../terminology/scripts/code-owners-file.mjs
   ```

   The migration prints every concept that had the status `as-is` or `proposed` and every question it removed. Ask a qualified human architect about each through the AskUserQuestion tool, and remove or change the concepts they reject before the PR.

2. Open one PR with the migrated `glossary/`, `contextive.glossary.yml`, the code owners file and the workflow reference changed to `@v2.0.0`. The glossary check of 2.x skips the mixed-files rule for a range whose base has a concept file in the 1.x format.

3. Require a review from code owners in the branch protection of the default branch.

## Upgrade from 2.0 to 2.1

Adoption before 2.1 copied terminology's own concepts (glossary check, edit hook, declared name, default branch and others) into `glossary/concepts/` and added the context `terminology`, which covers `.claude/**`. Their terms then counted in the project and their rejected words applied to the project's own agent files. 2.1 stops this. To clean an adopted project, run `node ../terminology/scripts/migrate.mjs` from its root with a checkout at `v2.1.0`: it removes every concept file whose definition and contexts are unchanged from a released starting glossary, removes the context `terminology` when no remaining concept uses it and its paths are unchanged, and lists the concepts it kept because a qualified human architect changed them. Ask about each listed line through the AskUserQuestion tool, then open one pull request with the result.

## Upgrade from 2.x to 3.0

Terminology 3.0 drops the pull request that changed only `glossary/` and was merged before code. The terminologist drafts the glossary diff of a task in the working branch before design and code, changes it whenever a name changes, and finalizes it before the pull request; the diff ships in the pull request with the code, and the merge of that pull request approves it. The edit hook reads the glossary from the working tree, the commit hook from the index, and the glossary check workflow from the merge commit of the pull request, so a commit or a pull request may change `glossary/` together with other files. The hook on the SessionStart event and its fetch of the default branch are removed. Outside advisory mode, the edit hook denies an edit under `glossary/` when its hook input names a Claude Code agent other than `terminology:terminologist`. The concept file format is unchanged: 2.x glossaries stay valid.

1. Update the plugin to 3.0.0 and change the workflow reference to `@v3.0.0`.
2. Remove from the project's instructions (`CLAUDE.md`, agent briefs, docs) every step that requires a pull request that changes only `glossary/` and is merged before code, a commit that changes only `glossary/`, or a follow-up commit that records an approval.
3. Start the terminologist before design and code, whenever a name has to change, and before the pull request, so that it finalizes the glossary diff. An agent that would otherwise edit `glossary/` starts the terminologist instead.

Branch protection stays as it is: the glossary check is a required status check, and a review from code owners covers every pull request that changes `glossary/`.

## Upgrade from 3.0 to 3.1

Terminology 3.1 adds the finalize check, `glossary-check.mjs --finalize <base> [--summary <file>]`. The glossary check workflow runs it in place of the `--range` check and the two steps that compared the Contextive file and the code owners file with the generated ones. Besides those checks, it fails on a concept that is added and retired since the base, and it lists each unused addition without failing. The job summary of a run lists the concepts added, changed, retired and removed since the base and the general words added and removed. 3.1 also adds the Contextive file hook: after an Edit or Write tool call on a file under `glossary/`, it writes `contextive.glossary.yml` when that file differs from the one generated from the working tree. The commit hook no longer denies a staged Contextive file that differs from the generated one; the finalize check reports it in CI. The concept file format is unchanged.

1. Update the plugin to 3.1.0 and change the workflow reference to `@v3.1.0`.

## Upgrade from 3.1.0 to 3.1.1

Terminology 3.1.1 fixes `glossary-check.mjs --all`: it read every path that `git ls-files --others` lists, and threw `EISDIR` on an untracked nested git repository, such as an agent worktree under `.claude/worktrees/`, which that command lists as a directory. `--all` now reads regular files only, and `.claude/worktrees/**` is an always exempt path. The concept file format and the workflow are unchanged.

1. Update the plugin to 3.1.1 and change the workflow reference to `@v3.1.1`.

## Versions

A release is a tag `vX.Y.Z` whose commit has `"version": "X.Y.Z"` in `.claude-plugin/plugin.json`. A project calls the workflow at the same tag. `release-check.sh` validates the plugin, runs the tests and measures the edit hook before a tag.

## Licence

Copyright (c) 2026 Ole Idar Bruvik. All rights reserved. The repository is published for reading only: no licence is granted to use, copy, modify, distribute, install or run the software or any part of it without prior written permission. See [LICENSE](LICENSE).

The vendored `yaml` package in `vendor/yaml/` is distributed under its own ISC licence, in `vendor/yaml/LICENSE`.
