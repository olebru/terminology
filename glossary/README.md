# Glossary

The glossary contains every concept of the project and the terms that name it. The terminologist writes the concepts, terms and general words of a task in the working branch of the task, before design or code, and the pull request of that branch contains them together with the code. A qualified human architect approves them by merging that pull request into the default branch. The glossary on the default branch is the approved glossary; a concept only on another branch is a proposal, and the checks of that branch count its terms.

## Files

| Path | Contains |
| --- | --- |
| `glossary/contexts.yml` | The contexts: the parts of the repository that share one language, with their paths |
| `glossary/concepts/<id>.yml` | One concept per file; the file name is the concept id |
| `glossary/general-words.txt` | The general words: the words a declared name may contain without naming a concept, in lowercase, one per line, sorted, and nothing else |
| `glossary/glossary-check.yml` | The glossary check configuration: `exempt-paths`, `programming-languages`, `qualified-human-architects` and `advisory-mode` |
| `contextive.glossary.yml` | The Contextive file for editor hovers, generated from the glossary with `contextive-file.mjs`; the Contextive file hook writes it after each Edit or Write tool call under `glossary/`, and the glossary check workflow compares it with the generated one |
| `.github/CODEOWNERS` | The code owners file: its lines for `/glossary/`, `/contextive.glossary.yml` and its own path list the qualified human architects, generated from the glossary check configuration |

## Concept file

```yaml
id: concept
contexts: [terminology]
definition: >-
  A thing with its own meaning in the project, recorded as one file glossary/concepts/<id>.yml whose
  name is its id. The file contains its contexts, definition, optionally what it is not, its is-a or
  part-of relation, its states, its terms, the names that implement it, and retired with a date once
  the concept no longer exists. The names in implemented-by also settle an ambiguous word: when a
  counted term in a new declared name names more than one concept whose contexts cover the file, the
  glossary check reports an ambiguous word unless implemented-by of exactly one of them lists the
  declared name. A declared name matches an entry of the kind code as written, and a code entry
  Type.Member also by Type and by Member; an entry of the kind files by its file name without
  extension; and an entry of any other kind as written. The terminologist writes the file in the
  working branch of a task, and the merge of the pull request of that branch into the default branch
  approves the concept. The file of a retired concept stays in glossary/concepts, so that its terms
  stay rejected.
part-of: glossary
states:
  - { state: proposed, definition: "The concept file exists on a branch that is not merged into the default branch. The checks of that branch count its terms." }
  - { state: approved, definition: "The concept file is on the default branch without retired: a qualified human architect merged the pull request that added it." }
  - { state: retired, definition: "The concept file contains retired with a date. The file stays, so that its terms stay rejected." }
terms:
  - { term: concept, status: preferred }
  - { term: concept file, status: admitted, use: docs }
implemented-by:
  files: [glossary/concepts]
```

| Key | Required | Value |
| --- | --- | --- |
| `id` | yes | The concept id in lowercase words joined by `-`. It equals the file name. |
| `contexts` | yes | The ids from `glossary/contexts.yml` where the concept is used. |
| `definition` | yes | What the concept is, stated by what the code does with it: the data it holds, what creates and changes it, what removes it. |
| `not` | no | The neighbouring concepts that this concept is not, so that the two are not confused. |
| `is-a` | no | The id of the concept that this concept is a specialization of: every instance of this concept is an instance of that one. |
| `part-of` | no | The id of the concept that this concept is a part of. |
| `states` | no | For a concept with a lifecycle: a list of `{ state, definition }`. |
| `terms` | yes | The words that name the concept, see below. Exactly one term has the status `preferred`, except in a retired concept, whose terms are all `rejected` or `retired`. |
| `implemented-by` | no | The names in the repository that implement the concept, by kind: `code` (types and members as `Type` or `Type.Member`), `routes`, `json`, `database`, `settings`, `files`, `css`, `ui-text` (a map from a part of the project to texts). The names add no words to the vocabulary; they settle an ambiguous word. A declared name matches a `code` entry as written, and a `code` entry `Type.Member` also by `Type` and by `Member`; a `files` entry by its file name without extension; and an entry of any other kind as written. |
| `retired` | no | The date the concept stopped existing. A retired concept adds no counted terms, and its terms stay rejected. |

### Approval

A concept file has no status of its own. Git records it:

| Where the concept file is | Meaning |
| --- | --- |
| On a branch that is not merged into the default branch | Proposed. Its terms count only in the checks of that branch: the edit hook, the commit hook and the glossary check workflow on its pull request. |
| On the default branch, without `retired` | Approved: a qualified human architect merged the pull request that added it. Its preferred term and its admitted terms without `use` or with `use: code` are counted terms. |
| On the default branch, with `retired` | Retired. The file stays, so that its terms stay rejected. |

The code owners file makes the qualified human architects the required reviewers of every pull request that changes a file under `glossary/`, once branch protection of the default branch requires a review from code owners. Generate it with `node <terminology>/scripts/code-owners-file.mjs` after every change to `qualified-human-architects`.

### Questions

A concept file contains decisions only. Every open question about a concept or a term goes to a qualified human architect as an interactive question, through the AskUserQuestion tool of Claude Code, before anything is written down.

### Term

| Key | Required | Value |
| --- | --- | --- |
| `term` | yes | The word or words, in lowercase except for proper names. |
| `status` | yes | `preferred`: the term for the concept. `admitted`: a term that may be used where `use` says. `rejected`: a word that must not name this concept. `retired`: a word that named this concept before and must not be used again. |
| `use` | no | Where an `admitted` term applies: `code`, `ui-text` or `docs`. Without `use` the term applies everywhere. |
| `contexts` | no | The contexts where the term applies, when not all of the concept's contexts. |
| `since` | for `retired` | The date the term was retired. |
| `replaced-by` | for `retired` | The term to use instead. |
| `note` | no | One sentence about the term, for example why it was rejected. |
| `except` | no | For a `rejected` or `retired` term: the longer words that contain it and stay allowed, for example `response time` for a rejected `response`. |

A rejected term is a domain synonym of the concept. The glossary check matches a new occurrence of it in declared names, comments and string literals of code files, and in the whole text of other files. A word that also names a protocol, framework or language construct, such as `request`, `response` or `user`, goes into `not` instead of being rejected.

## Relations

`is-a` and `part-of` are the only relations between concepts. `states` describes the lifecycle of one concept.
