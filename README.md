# terminology

A Claude Code plugin and a reusable GitHub Actions workflow that make naming a human decision: a qualified human architect approves every concept and every term in the glossary of a project before code uses it.

A project keeps its glossary in `glossary/`: one file per concept with its definition and terms, the contexts, the general words and the glossary check configuration. The format is in [starting-glossary/README.md](starting-glossary/README.md). This repository is itself a project; its own glossary is in [glossary/](glossary/).

## What the plugin provides

| Part | Path | What it does |
| --- | --- | --- |
| terminologist | `agents/terminologist.md` | The Claude Code agent that writes the concept plan of a task, turns each ambiguity into a term proposal, records approved concepts in the glossary and runs the end review of a change. |
| session start hook | `scripts/session-start-hook.mjs` | Starts a fetch of the default branch in the background when a session starts or resumes. |
| edit hook | `scripts/edit-hook.mjs` | Runs the glossary check on an Edit or Write tool call and denies it on a finding. Fetches the default branch at most once per fetch interval of five minutes. |
| commit hook | `scripts/commit-hook.mjs` | Runs the glossary check on the staged files of a `git commit` and denies it on a finding, on `-a` or `--all`, on a commit that mixes `glossary/` with other files, and on a staged Contextive file that differs from the generated one. |
| glossary check | `scripts/glossary-check.mjs` | Reads the glossary and the general words from the default branch of the project's remote and reports, in each new declared name, a word outside the vocabulary, a word outside its contexts and an ambiguous word, and each new rejected word. Modes: `--edit`, `--staged`, `--range <base>..<head>` and `--all`. |
| glossary check workflow | `.github/workflows/glossary-check.yml` | The reusable workflow that the CI of a project calls. |
| Contextive file | `scripts/contextive-file.mjs` | Generates `contextive.glossary.yml` from the glossary for editor hovers. |
| starting general words | `scripts/starting-general-words.mjs` | Builds `glossary/general-words.txt` from the declared names of the default branch, without the words that are terms in the glossary, and prints a review table. |
| adoption | `scripts/adopt.mjs` | Copies the starting glossary into `glossary/`, adds the context `terminology`, builds the starting general words and generates the Contextive file. |
| starting glossary | `starting-glossary/` | The format README, the context `terminology`, the glossary check configuration and the concepts of the naming process with the status `proposed`. |

The hooks read the glossary from `origin/<default branch>` and skip every check while `glossary/general-words.txt` is absent there. They run on Node and require Claude Code 2.1.295 or later.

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

   Adoption keeps every existing file and reports each clash. Review the starting general words table it prints: every word in `glossary/general-words.txt` becomes a general word, which a new declared name may contain without naming a concept. The words of the glossary's terms count only after a qualified human architect approves their concepts.

3. Start the terminologist to record the project's contexts in `glossary/contexts.yml` and its concepts as they are, with the status `as-is`.

4. Open the first glossary PR with `glossary/` and `contextive.glossary.yml` only. A qualified human architect lists the GitHub logins of the qualified human architects under `qualified-human-architects` in `glossary/glossary-check.yml`, sets the `approved` block of each concept it approves, and merges the PR.

5. Open a separate PR that adds the glossary check workflow to the project's CI:

   ```yaml
   jobs:
     glossary-check:
       uses: olebru/terminology/.github/workflows/glossary-check.yml@vX.Y.Z
   ```

   The input `runs-on` takes the `runs-on` value of the job as JSON, for example `with: { runs-on: '["self-hosted", "linux"]' }`; the default is `'"ubuntu-latest"'`.

6. Make the glossary check a required status check of the default branch.

## Versions

A release is a tag `vX.Y.Z` whose commit has `"version": "X.Y.Z"` in `.claude-plugin/plugin.json`. A project calls the workflow at the same tag. `release-check.sh` validates the plugin, runs the tests and measures the edit hook before a tag.

## Licence

Copyright (c) 2026 Ole Idar Bruvik. All rights reserved. The repository is published for reading only: no licence is granted to use, copy, modify, distribute, install or run the software or any part of it without prior written permission. See [LICENSE](LICENSE).

The vendored `yaml` package in `vendor/yaml/` is distributed under its own ISC licence, in `vendor/yaml/LICENSE`.
