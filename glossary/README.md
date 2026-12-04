# Glossary

The glossary contains every concept of the project and the terms that name it. A qualified human architect approves every concept and every term before code uses it.

## Files

| Path | Contains |
| --- | --- |
| `glossary/contexts.yml` | The contexts: the parts of the repository that share one language, with their paths |
| `glossary/concepts/<id>.yml` | One concept per file; the file name is the concept id |
| `glossary/general-words.txt` | The general words: the words a declared name may contain without naming a concept, in lowercase, one per line, sorted, and nothing else |
| `glossary/glossary-check.yml` | The glossary check configuration: `exempt-paths`, `programming-languages`, `qualified-human-architects` and `advisory-mode` |
| `contextive.glossary.yml` | The Contextive file for editor hovers, generated from the glossary |

## Concept file

```yaml
id: concept
status: proposed
contexts: [terminology]
definition: >-
  A thing with its own meaning in the project, recorded as one file glossary/concepts/<id>.yml whose
  name is its id. The file holds its status, contexts, definition, optionally what it is not, its
  kind-of or part-of relation, its states, its terms, the names that implement it and open
  questions. The names in implemented-by also settle an ambiguous word: when a counted term in a new
  declared name names more than one concept whose contexts cover the file, the glossary check
  reports an ambiguous word unless implemented-by of exactly one of them lists the declared name. A
  declared name matches an entry of the kind code as written, and a code entry Type.Member also by
  Type and by Member; an entry of the kind files by its file name without extension; and an entry
  of any other kind as written. The terminologist writes the file; a qualified human architect approves it through a glossary PR.
  A retired concept keeps its file so that its terms stay rejected.
part-of: glossary
states:
  - { state: as-is, definition: "Recorded from the repository as it is. No qualified human architect has approved it yet." }
  - { state: proposed, definition: "A term proposal for the concept is open for a qualified human architect's decision." }
  - { state: approved, definition: "A qualified human architect approved the concept and its terms." }
  - { state: retired, definition: "The concept no longer exists. The file stays, so that its terms stay rejected." }
terms:
  - { term: concept, status: preferred }
  - { term: concept file, status: admitted, use: docs }
implemented-by:
  files: [glossary/concepts]
```

| Key | Required | Value |
| --- | --- | --- |
| `id` | yes | The concept id in lowercase words joined by `-`. It equals the file name. |
| `status` | yes | `as-is`, `proposed`, `approved` or `retired` (see below). |
| `approved` | when `status` is `approved` | `{ by: <GitHub login>, on: <date>, pr: <number> }`: the qualified human architect who approved the concept, when, and the number of the glossary PR, or `null` when the approval was given before the project had a glossary PR. |
| `contexts` | yes | The ids from `glossary/contexts.yml` where the concept is used. |
| `definition` | yes | What the concept is, stated by what the code does with it: the data it holds, what creates and changes it, what removes it. |
| `not` | no | The neighbouring concepts that this concept is not, so that the two are not confused. |
| `kind-of` | no | The id of the concept that this concept is a kind of. |
| `part-of` | no | The id of the concept that this concept is a part of. |
| `states` | no | For a concept with a lifecycle: a list of `{ state, definition }`. |
| `terms` | yes | The words that name the concept, see below. Exactly one term has the status `preferred`, except in a retired concept, whose terms are all `rejected` or `retired`. |
| `implemented-by` | no | The names in the repository that implement the concept, by kind: `code` (types and members as `Type` or `Type.Member`), `routes`, `json`, `database`, `settings`, `files`, `css`, `ui-text` (a map from a part of the project to texts). The names add no words to the vocabulary; they settle an ambiguous word. A declared name matches a `code` entry as written, and a `code` entry `Type.Member` also by `Type` and by `Member`; a `files` entry by its file name without extension; and an entry of any other kind as written. |
| `questions` | no | Open ambiguities: a list of `{ question, evidence }`, with `evidence` as quoted `path:line` entries. |

### Concept status

| Status | Meaning |
| --- | --- |
| `as-is` | Recorded from the repository as it is. No qualified human architect has approved it yet. |
| `proposed` | A term proposal for the concept is open for a qualified human architect's decision. |
| `approved` | A qualified human architect approved the concept and its terms. |
| `retired` | The concept no longer exists. The file stays, so that its terms stay rejected. |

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

## Relations

`kind-of` and `part-of` are the only relations between concepts. `states` describes the lifecycle of one concept.
