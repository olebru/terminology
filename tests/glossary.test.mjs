import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  glossaryAndOtherPaths,
  globToRegularExpression,
  isExemptPath,
  readGlossaryFromFolder,
  readGlossaryFromIndex,
  readGlossaryFromRef,
} from '../scripts/lib/glossary.mjs';
import { createProject, runGit, terminologyRoot, testVocabulary } from './project.mjs';

test('globToRegularExpression matches path globs', () => {
  assert.ok(globToRegularExpression('**/Migrations/**').test('src/Data/Migrations/0001.cs'));
  assert.ok(globToRegularExpression('**/Migrations/**').test('Migrations/0001.cs'));
  assert.ok(globToRegularExpression('glossary/**').test('glossary/concepts/term.yml'));
  assert.ok(globToRegularExpression('README.md').test('README.md'));
  assert.ok(!globToRegularExpression('README.md').test('docs/README.md'));
  assert.ok(globToRegularExpression('scripts/*.mjs').test('scripts/adopt.mjs'));
  assert.ok(!globToRegularExpression('scripts/*.mjs').test('scripts/lib/words.mjs'));
});

test('isExemptPath covers the always exempt paths and the configured ones', () => {
  const configuration = { exemptPaths: ['**/Migrations/**'] };
  assert.ok(isExemptPath('glossary/vocabulary.txt', configuration));
  assert.ok(isExemptPath('contextive.glossary.yml', configuration));
  assert.ok(isExemptPath('.terminology/scripts/adopt.mjs', configuration));
  assert.ok(isExemptPath('vendor/yaml/dist/index.js', configuration));
  assert.ok(isExemptPath('web/node_modules/x/index.js', configuration));
  assert.ok(isExemptPath('package-lock.json', configuration));
  assert.ok(isExemptPath('src/Data/Migrations/0001.cs', configuration));
  assert.ok(!isExemptPath('src/Check.cs', configuration));
});

test('glossaryAndOtherPaths counts the Contextive file as a glossary file', () => {
  assert.equal(glossaryAndOtherPaths(['glossary/concepts/term.yml', 'contextive.glossary.yml']), null);
  assert.equal(glossaryAndOtherPaths(['src/check.js']), null);
  assert.deepEqual(glossaryAndOtherPaths(['glossary/vocabulary.txt', 'src/check.js']), {
    glossaryPaths: ['glossary/vocabulary.txt'],
    otherPaths: ['src/check.js'],
  });
});

test('readGlossaryFromRef reads the glossary from the default branch and stores the glossary cache', async t => {
  const project = createProject();
  t.after(project.remove);
  const first = await readGlossaryFromRef(project.root, 'refs/remotes/origin/main', project.dataFolder);
  assert.equal(first.readable, true);
  assert.deepEqual(first.glossary.vocabulary, testVocabulary);
  assert.equal(first.glossary.contexts[0].id, 'terminology');
  assert.ok(first.glossary.concepts.some(concept => concept.id === 'glossary'));
  assert.deepEqual(first.glossary.configuration.exemptPaths, ['**/Migrations/**']);
  const cacheFolder = path.join(project.dataFolder, 'glossary-cache');
  const [cacheFile] = readdirSync(cacheFolder);
  assert.equal(cacheFile, first.glossary.treeId + '.json');
  const cached = JSON.parse(readFileSync(path.join(cacheFolder, cacheFile), 'utf8'));
  cached.vocabulary = ['cache'];
  writeFileSync(path.join(cacheFolder, cacheFile), JSON.stringify(cached));
  const second = await readGlossaryFromRef(project.root, 'refs/remotes/origin/main', project.dataFolder);
  assert.deepEqual(second.glossary.vocabulary, ['cache']);
});

test('readGlossaryFromRef returns no glossary when the vocabulary is absent', async t => {
  const project = createProject({ vocabulary: null });
  t.after(project.remove);
  const result = await readGlossaryFromRef(project.root, 'refs/remotes/origin/main', project.dataFolder);
  assert.deepEqual(result, { readable: true, glossary: null });
});

test('readGlossaryFromRef reports an unreadable ref', async t => {
  const project = createProject();
  t.after(project.remove);
  const result = await readGlossaryFromRef(project.root, 'refs/remotes/origin/absent', project.dataFolder);
  assert.equal(result.readable, false);
});

test('readGlossaryFromIndex reads the staged glossary', async t => {
  const project = createProject();
  t.after(project.remove);
  writeFileSync(path.join(project.root, 'glossary/vocabulary.txt'), 'glossary\n');
  runGit(project.root, ['add', 'glossary/vocabulary.txt']);
  const glossary = await readGlossaryFromIndex(project.root);
  assert.deepEqual(glossary.vocabulary, ['glossary']);
});

test('readGlossaryFromFolder reads the glossary of terminology itself', async () => {
  const glossary = await readGlossaryFromFolder(terminologyRoot);
  assert.ok(glossary.concepts.length >= 30);
  assert.ok(glossary.concepts.every(concept => concept.status === 'approved'));
  assert.deepEqual(glossary.configuration.qualifiedHumanArchitects, ['olebru']);
});
