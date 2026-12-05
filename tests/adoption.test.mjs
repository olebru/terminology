import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parse } from '../vendor/yaml/dist/index.js';
import { languageListWords } from '../scripts/starting-general-words.mjs';
import { createProject, rejectedTerm, runGit, runScript, writeProjectFile } from './project.mjs';

function withListWords(declaredWords, languages) {
  return [...new Set([...declaredWords, ...languageListWords(new Set(languages)).map(entry => entry.word)])].sort();
}

function projectWithoutGlossary(files) {
  const project = createProject({ files });
  rmSync(path.join(project.root, 'glossary'), { recursive: true });
  runGit(project.root, ['commit', '--quiet', '--all', '-m', 'Remove the glossary']);
  runGit(project.root, ['push', '--quiet', 'origin', 'main']);
  return project;
}

test('starting-general-words.mjs writes the declared words of the default branch, sorted, without the one-word terms of the glossary', t => {
  const project = createProject({
    files: {
      'src/GlossaryCheck.cs': `public class GlossaryCheck { public int ReadVocabulary(string terminologyText) => 0; private int ${rejectedTerm('claude-agent')}; }\n`,
      'src/Migrations/0001_Initial.cs': 'public class MigrationName { }\n',
      'README.md': 'class NotDeclared\n',
    },
  });
  t.after(project.remove);
  writeProjectFile(project.root, 'src/Unpushed.cs', 'public class UnpushedName { }\n');
  const result = runScript('starting-general-words.mjs', { cwd: project.root });
  assert.equal(result.status, 0, result.stderr);
  const generalWords = readFileSync(path.join(project.root, 'glossary/general-words.txt'), 'utf8').trim().split('\n');
  assert.deepEqual(generalWords, withListWords(['check', 'read', 'text'], ['csharp']));
  assert.ok(!generalWords.includes('unpushed') && !generalWords.includes('migration'));
  assert.match(result.stdout, /^word\s+count\s+first path:line$/m);
  assert.match(result.stdout, /^check\s+2\s+src\/GlossaryCheck\.cs:1$/m);
  assert.match(result.stdout, /^guid\s+0\s+starting-general-words\/csharp\.txt$/m);
  assert.doesNotMatch(result.stdout, /starting-general-words\/python\.txt/);
  assert.match(result.stdout, new RegExp(`wrote glossary/general-words\\.txt: ${generalWords.length} words from refs/remotes/origin/main`));
});

test('starting-general-words.mjs reads another commit with --commit', t => {
  const project = createProject({ files: { 'src/check.js': 'const glossaryText = 1;\n' } });
  t.after(project.remove);
  writeProjectFile(project.root, 'src/check.js', 'const terminologyVocabulary = 1;\n');
  runGit(project.root, ['commit', '--quiet', '--all', '-m', 'Rename']);
  const result = runScript('starting-general-words.mjs', { cwd: project.root, args: ['--commit', 'HEAD'] });
  assert.equal(result.status, 0, result.stderr);
  const generalWords = readFileSync(path.join(project.root, 'glossary/general-words.txt'), 'utf8').trim().split('\n');
  assert.deepEqual(generalWords, withListWords(['check'], ['javascript']));
  assert.ok(!generalWords.includes('glossary'));
});

test('starting-general-words.mjs writes agent, concept, context, finding, plugin, project, term and word as general words', t => {
  const project = createProject({
    files: {
      'src/check.ts': 'class ProjectContext { }\nconst agentFinding = 1;\nconst pluginTerm = 2;\nconst conceptWord = 3;\n',
    },
  });
  t.after(project.remove);
  const result = runScript('starting-general-words.mjs', { cwd: project.root });
  assert.equal(result.status, 0, result.stderr);
  const generalWords = readFileSync(path.join(project.root, 'glossary/general-words.txt'), 'utf8').trim().split('\n');
  assert.deepEqual(generalWords, withListWords(['agent', 'check', 'concept', 'context', 'finding', 'plugin', 'project', 'term', 'word'], ['typescript']));
});

test('adopt.mjs copies the starting glossary, builds the starting general words and writes the Contextive file', t => {
  const project = projectWithoutGlossary({ 'src/check.js': 'const glossaryText = 1;\n' });
  t.after(project.remove);
  const result = runScript('adopt.mjs', { cwd: project.root });
  assert.equal(result.status, 0, result.stderr);
  for (const filePath of ['glossary/README.md', 'glossary/contexts.yml', 'glossary/glossary-check.yml', 'glossary/concepts/glossary.yml', 'glossary/general-words.txt', 'contextive.glossary.yml']) {
    assert.ok(existsSync(path.join(project.root, filePath)), filePath);
  }
  assert.equal(readFileSync(path.join(project.root, 'glossary/general-words.txt'), 'utf8'), withListWords(['check', 'text'], ['javascript']).join('\n') + '\n');
  assert.equal(parse(readFileSync(path.join(project.root, 'glossary/glossary-check.yml'), 'utf8'))['advisory-mode'], true);
  assert.doesNotMatch(result.stdout, /clash/);
});

test('adopt.mjs keeps existing files, reports each clash and adds the context terminology', t => {
  const project = projectWithoutGlossary({ 'src/check.js': 'const glossaryText = 1;\n' });
  t.after(project.remove);
  writeProjectFile(project.root, 'glossary/contexts.yml', 'contexts:\n  - id: web\n    description: The web client.\n    paths: [web/**]\n');
  writeProjectFile(project.root, 'glossary/concepts/glossary.yml', 'id: glossary\n');
  const result = runScript('adopt.mjs', { cwd: project.root });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^clash: glossary\/contexts\.yml exists; adoption kept it$/m);
  assert.match(result.stdout, /^clash: glossary\/concepts\/glossary\.yml exists; adoption kept it$/m);
  assert.match(result.stdout, /^added the context terminology to glossary\/contexts\.yml$/m);
  assert.equal(readFileSync(path.join(project.root, 'glossary/concepts/glossary.yml'), 'utf8'), 'id: glossary\n');
  const contexts = parse(readFileSync(path.join(project.root, 'glossary/contexts.yml'), 'utf8')).contexts;
  assert.deepEqual(contexts.map(context => context.id), ['web', 'terminology']);
  assert.deepEqual(contexts[1].paths, ['glossary/**', '.claude/**']);
});

test('adopt.mjs keeps existing general words', t => {
  const project = createProject({ files: { 'src/check.js': 'const glossaryText = 1;\n' } });
  t.after(project.remove);
  const result = runScript('adopt.mjs', { cwd: project.root });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /clash: glossary\/general-words\.txt exists; adoption kept it and built no starting general words/);
});

test('starting-general-words.mjs writes the common list and every language list for a project without code', t => {
  const project = createProject({ files: { 'README.md': 'A project without code.\n' } });
  t.after(project.remove);
  const result = runScript('starting-general-words.mjs', { cwd: project.root });
  assert.equal(result.status, 0, result.stderr);
  const generalWords = readFileSync(path.join(project.root, 'glossary/general-words.txt'), 'utf8').trim().split('\n');
  assert.deepEqual(generalWords, withListWords([], []));
  for (const word of ['id', 'async', 'get', 'create', 'kwargs', 'padding']) {
    assert.ok(generalWords.includes(word), word);
  }
});

test('starting-general-words.mjs writes the lists of the configured programming languages', t => {
  const project = createProject({ files: { 'glossary/glossary-check.yml': 'programming-languages: { python: ["tools/*"] }\n' } });
  t.after(project.remove);
  const result = runScript('starting-general-words.mjs', { cwd: project.root });
  assert.equal(result.status, 0, result.stderr);
  const generalWords = readFileSync(path.join(project.root, 'glossary/general-words.txt'), 'utf8').trim().split('\n');
  assert.deepEqual(generalWords, withListWords([], ['python']));
  assert.ok(!generalWords.includes('guid'));
});

test('every starting list is sorted with one lowercase word per line', () => {
  for (const entry of languageListWords(new Set())) {
    assert.match(entry.word, /^[a-z]+$/u);
  }
});
