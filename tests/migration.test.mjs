import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parse } from '../vendor/yaml/dist/index.js';
import { migrateConcept } from '../scripts/migrate.mjs';
import { createProject, runScript, writeProjectFile } from './project.mjs';

const previousHook = `id: commit-hook
status: approved
approved: { by: olebru, on: 2026-12-04, pr: 3 }
contexts: [terminology]
definition: >-
  The Claude Code hook that runs the glossary check on the staged files of a git commit and denies the
  commit on a finding.
kind-of: claude-code-hook
terms:
  - { term: commit hook, status: preferred }
questions:
  - question: Does the hook also run on git merge?
    evidence: ["scripts/commit-hook.mjs:12"]
implemented-by:
  files: [scripts/commit-hook.mjs]
`;

test('migrateConcept renames kind-of to is-a, removes status, approved and questions, and keeps every other line', () => {
  const result = migrateConcept(previousHook, '2026-12-05');
  assert.equal(result.text, `id: commit-hook
contexts: [terminology]
definition: >-
  The Claude Code hook that runs the glossary check on the staged files of a git commit and denies the
  commit on a finding.
is-a: claude-code-hook
terms:
  - { term: commit hook, status: preferred }
implemented-by:
  files: [scripts/commit-hook.mjs]
`);
  assert.equal(result.status, 'approved');
  assert.deepEqual(result.questions, ['Does the hook also run on git merge? (evidence: scripts/commit-hook.mjs:12)']);
});

test('migrateConcept writes retired with the date in place of the status retired', () => {
  const result = migrateConcept('id: plan\nstatus: retired\ncontexts: [terminology]\nterms:\n  - { term: plan, status: rejected }\n', '2026-12-05');
  assert.equal(result.text, 'id: plan\nretired: 2026-12-05\ncontexts: [terminology]\nterms:\n  - { term: plan, status: rejected }\n');
  assert.equal(parse(result.text).retired, '2026-12-05');
});

test('migrateConcept returns a concept file in the 2.0 format unchanged', () => {
  const text = 'id: plan\nis-a: concept\ncontexts: [terminology]\nterms:\n  - { term: plan, status: preferred }\n';
  assert.equal(migrateConcept(text, '2026-12-05').text, text);
});

test('migrate.mjs migrates every concept file, prints what a qualified human architect decides and generates the Contextive file', t => {
  const project = createProject({
    files: {
      'glossary/concepts/commit-hook.yml': previousHook,
      'glossary/concepts/queue.yml': 'id: queue\nstatus: as-is\ncontexts: [terminology]\nterms:\n  - { term: queue, status: preferred }\n',
    },
  });
  t.after(project.remove);
  const result = runScript('migrate.mjs', { cwd: project.root });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^migrated glossary\/concepts\/commit-hook\.yml$/m);
  assert.match(result.stdout, /^queue: had the status as-is; merging the glossary PR approves it$/m);
  assert.match(result.stdout, /^commit-hook: removed the question: Does the hook also run on git merge\?/m);
  assert.match(result.stdout, /AskUserQuestion/);
  assert.equal(parse(readFileSync(path.join(project.root, 'glossary/concepts/queue.yml'), 'utf8')).status, undefined);
  const contextive = parse(readFileSync(path.join(project.root, 'contextive.glossary.yml'), 'utf8'));
  assert.equal(contextive.contexts[0].terms.find(term => term.meta['Concept:'] === 'commit-hook').meta['Is a:'], 'claude-code-hook');
});

test('migrate.mjs prints no decisions for a glossary in the 2.0 format', t => {
  const project = createProject();
  t.after(project.remove);
  writeProjectFile(project.root, 'contextive.glossary.yml', '');
  const result = runScript('migrate.mjs', { cwd: project.root });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /migrated|AskUserQuestion/);
});
