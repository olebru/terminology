import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { codeOwnersFile, codeOwnersFilePath } from '../scripts/code-owners-file.mjs';
import { createProject, runScript, writeProjectFile } from './project.mjs';

test('codeOwnersFile appends one line per glossary pattern with the qualified human architects', () => {
  assert.equal(
    codeOwnersFile('', '.github/CODEOWNERS', ['olebru', '@architect']),
    '/glossary/ @olebru @architect\n/contextive.glossary.yml @olebru @architect\n/.github/CODEOWNERS @olebru @architect\n',
  );
});

test('codeOwnersFile keeps every other line and replaces the lines of the glossary patterns', () => {
  const text = '* @team\n/glossary/ @former\n/src/ @team\n/contextive.glossary.yml @former\n\n';
  assert.equal(codeOwnersFile(text, 'CODEOWNERS', ['olebru']), '* @team\n/src/ @team\n/glossary/ @olebru\n/contextive.glossary.yml @olebru\n/CODEOWNERS @olebru\n');
});

test('codeOwnersFile writes none of the glossary lines without qualified human architects', () => {
  assert.equal(codeOwnersFile('* @team\n/glossary/ @former\n', 'CODEOWNERS', []), '* @team\n');
  assert.equal(codeOwnersFile('/glossary/ @former\n', 'CODEOWNERS', []), '');
});

test('codeOwnersFilePath selects the first existing code owners file, else .github/CODEOWNERS', t => {
  const project = createProject();
  t.after(project.remove);
  assert.equal(codeOwnersFilePath(project.root), '.github/CODEOWNERS');
  writeProjectFile(project.root, 'docs/CODEOWNERS', '* @team\n');
  assert.equal(codeOwnersFilePath(project.root), 'docs/CODEOWNERS');
  writeProjectFile(project.root, 'CODEOWNERS', '* @team\n');
  assert.equal(codeOwnersFilePath(project.root), 'CODEOWNERS');
});

test('code-owners-file.mjs writes no file without qualified human architects', t => {
  const project = createProject();
  t.after(project.remove);
  const result = runScript('code-owners-file.mjs', { cwd: project.root });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(path.join(project.root, '.github/CODEOWNERS')), false);
});

test('code-owners-file.mjs writes .github/CODEOWNERS and --check exits 1 only on differing lines', t => {
  const project = createProject();
  t.after(project.remove);
  writeProjectFile(project.root, 'glossary/glossary-check.yml', 'qualified-human-architects: [olebru]\n');
  const differing = runScript('code-owners-file.mjs', { cwd: project.root, args: ['--check'] });
  assert.equal(differing.status, 1);
  assert.match(differing.stdout, /::error file=\.github\/CODEOWNERS::/);
  const written = runScript('code-owners-file.mjs', { cwd: project.root });
  assert.equal(written.status, 0, written.stderr);
  assert.equal(readFileSync(path.join(project.root, '.github/CODEOWNERS'), 'utf8'), '/glossary/ @olebru\n/contextive.glossary.yml @olebru\n/.github/CODEOWNERS @olebru\n');
  const matching = runScript('code-owners-file.mjs', { cwd: project.root, args: ['--check'] });
  assert.equal(matching.status, 0, matching.stdout);
});
