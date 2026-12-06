import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  conceptsByTerm,
  contextsCoveringPath,
  countedTerms,
  glossaryAndOtherPaths,
  globToRegularExpression,
  hasMigrationKey,
  implementingConcepts,
  isExemptPath,
  parseGlossary,
  readGlossaryFromFolder,
  readGlossaryFromIndex,
  readGlossaryFromRef,
} from '../scripts/lib/glossary.mjs';
import { createProject, runGit, terminologyRoot, testGeneralWords } from './project.mjs';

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
  assert.ok(isExemptPath('glossary/general-words.txt', configuration));
  assert.ok(isExemptPath('contextive.glossary.yml', configuration));
  assert.ok(isExemptPath('.terminology/scripts/adopt.mjs', configuration));
  assert.ok(isExemptPath('vendor/yaml/dist/index.js', configuration));
  assert.ok(isExemptPath('web/node_modules/x/index.js', configuration));
  assert.ok(isExemptPath('package-lock.json', configuration));
  assert.ok(isExemptPath('src/Data/Migrations/0001.cs', configuration));
  assert.ok(!isExemptPath('src/Check.cs', configuration));
});

test('parseGlossary sets advisoryMode only for advisory-mode: true', async () => {
  const advisoryMode = async text => (await parseGlossary(new Map([['glossary/glossary-check.yml', text]]))).configuration.advisoryMode;
  assert.equal(await advisoryMode('advisory-mode: true\n'), true);
  assert.equal(await advisoryMode('advisory-mode: false\n'), false);
  assert.equal(await advisoryMode('advisory-mode: "true"\n'), false);
  assert.equal(await advisoryMode('exempt-paths: []\n'), false);
});

test('glossaryAndOtherPaths counts the Contextive file as a glossary file', () => {
  assert.equal(glossaryAndOtherPaths(['glossary/concepts/term.yml', 'contextive.glossary.yml']), null);
  assert.equal(glossaryAndOtherPaths(['src/check.js']), null);
  assert.deepEqual(glossaryAndOtherPaths(['glossary/general-words.txt', 'src/check.js']), {
    glossaryPaths: ['glossary/general-words.txt'],
    otherPaths: ['src/check.js'],
  });
});

test('glossaryAndOtherPaths counts a code owners file as neither a glossary file nor another file', () => {
  assert.equal(glossaryAndOtherPaths(['glossary/glossary-check.yml', '.github/CODEOWNERS']), null);
  assert.equal(glossaryAndOtherPaths(['docs/CODEOWNERS', 'src/check.js']), null);
  assert.deepEqual(glossaryAndOtherPaths(['glossary/glossary-check.yml', 'CODEOWNERS', 'src/check.js']), {
    glossaryPaths: ['glossary/glossary-check.yml'],
    otherPaths: ['src/check.js'],
  });
});

test('hasMigrationKey matches a concept with status, approved, kind-of or questions', () => {
  assert.equal(hasMigrationKey({ id: 'term', status: 'approved' }), true);
  assert.equal(hasMigrationKey({ id: 'term', 'kind-of': 'concept' }), true);
  assert.equal(hasMigrationKey({ id: 'term', questions: [] }), true);
  assert.equal(hasMigrationKey({ id: 'term', 'is-a': 'concept', retired: '2026-12-05' }), false);
  assert.equal(hasMigrationKey(null), false);
});

test('readGlossaryFromRef reads the glossary from the default branch and stores the glossary cache', async t => {
  const project = createProject();
  t.after(project.remove);
  const first = await readGlossaryFromRef(project.root, 'refs/remotes/origin/main', project.dataFolder);
  assert.equal(first.readable, true);
  assert.deepEqual(first.glossary.generalWords, testGeneralWords);
  assert.equal(first.glossary.contexts[0].id, 'terminology');
  assert.ok(first.glossary.concepts.some(concept => concept.id === 'glossary'));
  assert.deepEqual(first.glossary.configuration.exemptPaths, ['**/Migrations/**']);
  assert.match(first.glossary.treeId, /^[0-9a-f]{40,64}$/);
  const cacheFolder = path.join(project.dataFolder, 'glossary-cache');
  const [cacheFile] = readdirSync(cacheFolder);
  assert.equal(cacheFile, first.glossary.treeId + '.json');
  const cached = JSON.parse(readFileSync(path.join(cacheFolder, cacheFile), 'utf8'));
  cached.generalWords = ['cache'];
  writeFileSync(path.join(cacheFolder, cacheFile), JSON.stringify(cached));
  const second = await readGlossaryFromRef(project.root, 'refs/remotes/origin/main', project.dataFolder);
  assert.deepEqual(second.glossary.generalWords, ['cache']);
});

test('readGlossaryFromRef keeps the glossary caches of two projects apart', async t => {
  const first = createProject({ generalWords: ['first'] });
  const second = createProject({ generalWords: ['second'] });
  t.after(first.remove);
  t.after(second.remove);
  const firstGlossary = await readGlossaryFromRef(first.root, 'refs/remotes/origin/main', first.dataFolder);
  const secondGlossary = await readGlossaryFromRef(second.root, 'refs/remotes/origin/main', first.dataFolder);
  assert.deepEqual(firstGlossary.glossary.generalWords, ['first']);
  assert.deepEqual(secondGlossary.glossary.generalWords, ['second']);
  assert.notEqual(firstGlossary.glossary.treeId, secondGlossary.glossary.treeId);
});

test('readGlossaryFromRef returns no glossary when the general words are absent', async t => {
  const project = createProject({ generalWords: null });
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
  writeFileSync(path.join(project.root, 'glossary/general-words.txt'), 'glossary\n');
  runGit(project.root, ['add', 'glossary/general-words.txt']);
  const glossary = await readGlossaryFromIndex(project.root);
  assert.deepEqual(glossary.generalWords, ['glossary']);
});

test('readGlossaryFromFolder reads the glossary of terminology itself', async () => {
  const glossary = await readGlossaryFromFolder(terminologyRoot);
  assert.ok(glossary.concepts.length >= 30);
  assert.ok(glossary.concepts.every(concept => !('status' in concept) && !('approved' in concept) && !('kind-of' in concept)));
  assert.deepEqual(glossary.configuration.qualifiedHumanArchitects, ['olebru']);
});

const glossaryWithContexts = {
  contexts: [
    { id: 'terminology', description: '', paths: ['scripts/**', 'tests/**'] },
    { id: 'web', description: '', paths: ['web/**', 'scripts/web/**'] },
  ],
  concepts: [
    {
      id: 'glossary-check',
      contexts: ['terminology'],
      terms: [
        { term: 'glossary check', status: 'preferred' },
        { term: 'name check', status: 'admitted', use: 'code' },
        { term: 'naming check', status: 'admitted' },
        { term: 'check run', status: 'admitted', use: 'docs' },
        { term: 'lint', status: 'rejected' },
      ],
      'implemented-by': { code: ['GlossaryCheck.run', 'Glossary.Check.text'], files: ['scripts/glossary-check.mjs'], css: ['check.wide'] },
    },
    {
      id: 'entry',
      contexts: ['web'],
      terms: [{ term: 'entry', status: 'preferred' }],
      'implemented-by': { 'ui-text': { web: ['Entry list'] } },
    },
    { id: 'box', contexts: ['web'], terms: [{ term: 'box', status: 'preferred' }] },
    { id: 'plan', retired: '2026-12-05', contexts: ['terminology'], terms: [{ term: 'plan', status: 'rejected' }] },
  ],
};

test('contextsCoveringPath returns the ids of the contexts whose paths match', () => {
  assert.deepEqual(contextsCoveringPath(glossaryWithContexts, 'scripts/web/check.js'), ['terminology', 'web']);
  assert.deepEqual(contextsCoveringPath(glossaryWithContexts, 'web/index.js'), ['web']);
  assert.deepEqual(contextsCoveringPath(glossaryWithContexts, 'docs/index.md'), []);
});

test('countedTerms returns the preferred terms and the admitted terms without use or with use code of the concepts that are not retired', () => {
  assert.deepEqual(
    countedTerms(glossaryWithContexts).map(entry => [entry.concept.id, entry.term.term, entry.words]),
    [
      ['glossary-check', 'glossary check', ['glossary', 'check']],
      ['glossary-check', 'name check', ['name', 'check']],
      ['glossary-check', 'naming check', ['naming', 'check']],
      ['entry', 'entry', ['entry']],
      ['box', 'box', ['box']],
    ],
  );
});

test('conceptsByTerm maps each counted term and the regular plural of its last word to concept ids', () => {
  const terms = conceptsByTerm(glossaryWithContexts);
  assert.deepEqual(terms.get('glossary check'), ['glossary-check']);
  assert.deepEqual(terms.get('glossary checks'), ['glossary-check']);
  assert.deepEqual(terms.get('entries'), ['entry']);
  assert.deepEqual(terms.get('boxes'), ['box']);
  assert.equal(terms.has('check run'), false);
  assert.equal(terms.has('plan'), false);
  assert.equal(terms.has('lint'), false);
});

test('implementingConcepts matches a code entry Type.Member as written and by Type and by Member', () => {
  assert.deepEqual(implementingConcepts(glossaryWithContexts, 'GlossaryCheck.run'), ['glossary-check']);
  assert.deepEqual(implementingConcepts(glossaryWithContexts, 'GlossaryCheck'), ['glossary-check']);
  assert.deepEqual(implementingConcepts(glossaryWithContexts, 'run'), ['glossary-check']);
  assert.deepEqual(implementingConcepts(glossaryWithContexts, 'Glossary.Check.text'), ['glossary-check']);
  assert.deepEqual(implementingConcepts(glossaryWithContexts, 'text'), []);
});

test('implementingConcepts matches a files entry by its last path segment without extension', () => {
  assert.deepEqual(implementingConcepts(glossaryWithContexts, 'glossary-check'), ['glossary-check']);
  assert.deepEqual(implementingConcepts(glossaryWithContexts, 'scripts/glossary-check.mjs'), []);
});

test('implementingConcepts matches css and ui-text entries as written', () => {
  assert.deepEqual(implementingConcepts(glossaryWithContexts, 'check.wide'), ['glossary-check']);
  assert.deepEqual(implementingConcepts(glossaryWithContexts, 'wide'), []);
  assert.deepEqual(implementingConcepts(glossaryWithContexts, 'Entry list'), ['entry']);
  assert.deepEqual(implementingConcepts(glossaryWithContexts, 'Check'), []);
});
