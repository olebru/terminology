import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { applyEdit } from '../scripts/glossary-check.mjs';
import { contextiveFile } from '../scripts/contextive-file.mjs';
import { containsTerm } from '../scripts/lib/finalize-check.mjs';
import { readGlossaryFromFolder } from '../scripts/lib/glossary.mjs';
import { createProject, rejectedTerm, runGit, runScript, testGeneralWords, writeProjectFile } from './project.mjs';

test('applyEdit applies Write and Edit tool input in memory', () => {
  assert.equal(applyEdit('Write', { content: 'text' }, null), 'text');
  assert.equal(applyEdit('Edit', { old_string: 'a', new_string: 'b' }, 'a a'), 'b a');
  assert.equal(applyEdit('Edit', { old_string: 'a', new_string: 'b', replace_all: true }, 'a a'), 'b b');
  assert.equal(applyEdit('Edit', { old_string: 'x', new_string: 'b' }, 'a'), null);
  assert.equal(applyEdit('Edit', { old_string: '$&', new_string: '$1' }, 'a $& b'), 'a $1 b');
});

test('--all reports every declared name with a word outside the vocabulary', t => {
  const project = createProject({ files: { 'src/check.js': 'const textFinding = 1;\n' } });
  t.after(project.remove);
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: ['--all'] });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /^src\/check\.js:1: word outside the vocabulary "finding" in the declared name textFinding$/m);
});

test('--all in advisory mode prints the findings and exits 0', t => {
  const project = createProject({ advisoryMode: true, files: { 'src/check.js': 'const textFinding = 1;\n' } });
  t.after(project.remove);
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: ['--all'] });
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /^src\/check\.js:1: word outside the vocabulary "finding" in the declared name textFinding$/m);
  assert.match(result.stdout, /^advisory mode: advisory-mode: true in glossary\/glossary-check\.yml, so the findings do not set exit code 1\.$/m);
});

test('--all exits 0 when there is no finding', t => {
  const project = createProject({ files: { 'src/check.js': 'const wordText = 1;\n' } });
  t.after(project.remove);
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: ['--all'] });
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /0 findings/);
});

test('--all skips a nested git repository and every file under .claude/worktrees/', t => {
  const project = createProject({ files: { 'src/check.js': 'const wordText = 1;\n' } });
  t.after(project.remove);
  runGit(project.root, ['worktree', 'add', '--quiet', '-b', 'agent', '.claude/worktrees/agent']);
  writeProjectFile(project.root, '.claude/worktrees/agent/src/agent.js', 'const textFinding = 1;\n');
  writeProjectFile(project.root, '.claude/worktrees/loose/src/loose.js', 'const textFinding = 1;\n');
  writeProjectFile(project.root, 'nested/src/nested.js', 'const wordText = 1;\n');
  runGit(path.join(project.root, 'nested'), ['init', '--quiet']);
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: ['--all'] });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /0 findings/);
});

test('--staged checks the staged files against HEAD', t => {
  const project = createProject({ files: { 'src/check.js': 'const wordText = 1;\n' } });
  t.after(project.remove);
  writeProjectFile(project.root, 'src/check.js', 'const wordText = 1;\nconst termFinding = 2;\n');
  runGit(project.root, ['add', 'src/check.js']);
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: ['--staged'] });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /^src\/check\.js:2: word outside the vocabulary "finding"/m);
  assert.doesNotMatch(result.stdout, /:1:/);
});

test('--staged reads the glossary from the index and allows glossary/ together with other files', t => {
  const project = createProject({ files: { 'src/check.js': 'const wordText = 1;\n' } });
  t.after(project.remove);
  writeProjectFile(project.root, 'glossary/general-words.txt', [...testGeneralWords, 'finding'].sort().join('\n') + '\n');
  writeProjectFile(project.root, 'src/check.js', 'const wordText = 1;\nconst textFinding = 2;\n');
  runGit(project.root, ['add', '--all']);
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: ['--staged'] });
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /^glossary check against the glossary of the index: 0 findings in 2 files$/m);
});

test('--range checks the commits between two refs', t => {
  const project = createProject({ files: { '.claude/agents/check.md': 'The glossary.\n' } });
  t.after(project.remove);
  const base = runGit(project.root, ['rev-parse', 'HEAD']).trim();
  writeProjectFile(project.root, '.claude/agents/check.md', 'The glossary.\nThe ' + rejectedTerm('concept-plan') + '.\n');
  runGit(project.root, ['commit', '--quiet', '--all', '-m', 'Change the agent']);
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: ['--range', base + '..HEAD'] });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /^\.claude\/agents\/check\.md:2: rejected word ".+" of the concept concept-plan; use "concept plan"$/m);
});

test('--range reads the glossary from the head of the range', t => {
  const project = createProject({ files: { 'src/check.js': 'const wordText = 1;\n' } });
  t.after(project.remove);
  const base = runGit(project.root, ['rev-parse', 'HEAD']).trim();
  writeProjectFile(project.root, 'glossary/general-words.txt', [...testGeneralWords, 'finding'].sort().join('\n') + '\n');
  writeProjectFile(project.root, 'src/check.js', 'const wordText = 1;\nconst textFinding = 2;\n');
  runGit(project.root, ['commit', '--quiet', '--all', '-m', 'Add a general word and its use']);
  const withHead = runScript('glossary-check.mjs', { cwd: project.root, args: ['--range', base + '..HEAD'] });
  assert.equal(withHead.status, 0, withHead.stdout);
  assert.match(withHead.stdout, /^glossary check against the glossary of HEAD: 0 findings in 2 files$/m);
  const withBase = runScript('glossary-check.mjs', { cwd: project.root, args: ['--range', base + '..HEAD', '--glossary', base] });
  assert.equal(withBase.status, 1);
  assert.match(withBase.stdout, /src\/check\.js:2: word outside the vocabulary "finding"/);
});

test('--range exits 2 on a range without two ends', t => {
  const project = createProject();
  t.after(project.remove);
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: ['--range', 'HEAD'] });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /^usage: /);
});

test('--glossary exits 2 on a ref that does not exist', t => {
  const project = createProject();
  t.after(project.remove);
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: ['--all', '--glossary', 'absent'] });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /cannot be read from absent/);
});

test('--edit reads a PreToolUse input from stdin', t => {
  const project = createProject();
  t.after(project.remove);
  const input = JSON.stringify({
    cwd: project.root,
    tool_name: 'Write',
    tool_input: { file_path: path.join(project.root, 'src/check.js'), content: 'const textFinding = 1;\n' },
  });
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: ['--edit'], input });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /src\/check\.js:1: word outside the vocabulary "finding"/);
});

test('every mode skips every check when the general words are absent from the glossary it reads', t => {
  const project = createProject({ generalWords: null, files: { 'src/check.js': 'const textFinding = 1;\n' } });
  t.after(project.remove);
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: ['--all'] });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /absent from the working tree/);
});

test('--glossary reads the glossary from another ref', t => {
  const project = createProject({ generalWords: null, files: { 'src/check.js': 'const textFinding = 1;\n' } });
  t.after(project.remove);
  writeProjectFile(project.root, 'glossary/general-words.txt', 'glossary\n');
  runGit(project.root, ['add', 'glossary/general-words.txt']);
  runGit(project.root, ['commit', '--quiet', '-m', 'Add the general words']);
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: ['--all', '--glossary', 'HEAD'] });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /"finding"/);
});

test('an unknown mode prints the usage and exits 2', t => {
  const project = createProject();
  t.after(project.remove);
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: [] });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /usage/);
});

async function projectWithContextiveFile(options) {
  const project = createProject(options);
  writeProjectFile(project.root, 'contextive.glossary.yml', contextiveFile(await readGlossaryFromFolder(project.root)));
  runGit(project.root, ['add', 'contextive.glossary.yml']);
  runGit(project.root, ['commit', '--quiet', '-m', 'Generate the Contextive file']);
  return project;
}

async function writeContextiveFile(project) {
  writeProjectFile(project.root, 'contextive.glossary.yml', contextiveFile(await readGlossaryFromFolder(project.root)));
}

const conceptText = 'id: queue-entry\ncontexts: [terminology]\ndefinition: One entry of the queue.\nterms:\n  - { term: queue entry, status: preferred }\n';

test('--finalize checks the uncommitted working tree against the base with the glossary of the working tree', async t => {
  const project = await projectWithContextiveFile({ files: { 'src/check.js': 'const wordText = 1;\n' } });
  t.after(project.remove);
  writeProjectFile(project.root, 'glossary/general-words.txt', [...testGeneralWords, 'finding'].sort().join('\n') + '\n');
  writeProjectFile(project.root, 'src/check.js', 'const wordText = 1;\nconst textFinding = 2;\nconst termResult = 3;\n');
  writeProjectFile(project.root, 'src/text.js', 'const textOutcome = 1;\n');
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: ['--finalize', 'HEAD'] });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /^src\/check\.js:3: word outside the vocabulary "result"/m);
  assert.match(result.stdout, /^src\/text\.js:1: word outside the vocabulary "outcome"/m);
  assert.doesNotMatch(result.stdout, /"finding"/);
  assert.match(result.stdout, /^finalize check against HEAD: 2 findings in 3 changed files, 0 glossary files that do not parse, 0 generated files that differ, 0 concepts added and retired, 0 unused additions$/m);
});

test('--finalize reports an added concept, term or general word that no changed file contains and exits 0', async t => {
  const project = await projectWithContextiveFile({ files: { 'src/check.js': 'const wordText = 1;\n' } });
  t.after(project.remove);
  writeProjectFile(project.root, 'glossary/concepts/queue-entry.yml', conceptText);
  writeProjectFile(project.root, 'glossary/general-words.txt', [...testGeneralWords, 'outcome'].sort().join('\n') + '\n');
  await writeContextiveFile(project);
  const unused = runScript('glossary-check.mjs', { cwd: project.root, args: ['--finalize', 'HEAD'] });
  assert.equal(unused.status, 0, unused.stdout);
  assert.match(unused.stdout, /^unused: no changed file outside glossary\/ contains the concept queue-entry; this line does not set exit code 1\.$/m);
  assert.match(unused.stdout, /^unused: no changed file outside glossary\/ contains the general word outcome; /m);
  writeProjectFile(project.root, 'src/check.js', 'const wordText = 1;\n\nThe queue entries and the outcome.\n');
  const used = runScript('glossary-check.mjs', { cwd: project.root, args: ['--finalize', 'HEAD'] });
  assert.doesNotMatch(used.stdout, /^unused:/m);
});

test('--finalize exits 1 on a concept that is both added and retired', async t => {
  const project = await projectWithContextiveFile();
  t.after(project.remove);
  writeProjectFile(project.root, 'glossary/concepts/queue-entry.yml', conceptText.replace('terms:', 'retired: 2026-12-09\nterms:').replace('preferred', 'rejected'));
  await writeContextiveFile(project);
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: ['--finalize', 'HEAD'] });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /^The concept queue-entry is both added and retired since HEAD; remove its file instead\.$/m);
});

test('--finalize exits 1 on a glossary file that does not parse', async t => {
  const project = await projectWithContextiveFile();
  t.after(project.remove);
  writeProjectFile(project.root, 'glossary/concepts/queue-entry.yml', 'id: queue-entry\nterms: [\n');
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: ['--finalize', 'HEAD'] });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /^glossary\/concepts\/queue-entry\.yml does not parse: /m);
});

test('--finalize exits 1 on a Contextive file that differs from the generated one, also in advisory mode', async t => {
  const project = await projectWithContextiveFile({ advisoryMode: true, files: { 'src/check.js': 'const wordText = 1;\n' } });
  t.after(project.remove);
  writeProjectFile(project.root, 'src/check.js', 'const textFinding = 1;\n');
  const findingsOnly = runScript('glossary-check.mjs', { cwd: project.root, args: ['--finalize', 'HEAD'] });
  assert.equal(findingsOnly.status, 0, findingsOnly.stdout);
  assert.match(findingsOnly.stdout, /^advisory mode: advisory-mode: true in glossary\/glossary-check\.yml, so the glossary findings do not set exit code 1\.$/m);
  writeProjectFile(project.root, 'glossary/concepts/queue-entry.yml', conceptText);
  const differingFile = runScript('glossary-check.mjs', { cwd: project.root, args: ['--finalize', 'HEAD'] });
  assert.equal(differingFile.status, 1);
  assert.match(differingFile.stdout, /^contextive\.glossary\.yml differs from the one generated from glossary\/\./m);
});

test('--finalize exits 2 without a base, on a base that is not a commit and together with --glossary', t => {
  const project = createProject();
  t.after(project.remove);
  for (const args of [['--finalize'], ['--finalize', '--summary', 'x'], ['--finalize', 'HEAD', '--glossary', 'HEAD']]) {
    const result = runScript('glossary-check.mjs', { cwd: project.root, args });
    assert.equal(result.status, 2, args.join(' '));
    assert.match(result.stderr, /^usage: /);
  }
  const absent = runScript('glossary-check.mjs', { cwd: project.root, args: ['--finalize', 'absent'] });
  assert.equal(absent.status, 2);
  assert.match(absent.stderr, /^The base absent is not a commit\.$/m);
});

test('--finalize skips every check when the general words are absent from the working tree', t => {
  const project = createProject({ generalWords: null, files: { 'src/check.js': 'const textFinding = 1;\n' } });
  t.after(project.remove);
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: ['--finalize', 'HEAD'] });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /absent from the working tree; the finalize check skips every check/);
});

test('containsTerm matches the words of a term in sequence and the regular plural of its last word', () => {
  const words = ['the', 'queue', 'entries', 'of', 'glossary', 'check'];
  assert.equal(containsTerm(words, 'queue entry'), true);
  assert.equal(containsTerm(words, 'glossary check'), true);
  assert.equal(containsTerm(words, 'check glossary'), false);
  assert.equal(containsTerm(words, 'entry'), true);
  assert.equal(containsTerm(words, 'queue glossary'), false);
});
