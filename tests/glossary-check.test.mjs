import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { applyEdit } from '../scripts/glossary-check.mjs';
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

test('--staged in advisory mode exits 1 on a change that mixes glossary/ with other files', t => {
  const project = createProject({ advisoryMode: true, files: { 'src/check.js': 'const wordText = 1;\n' } });
  t.after(project.remove);
  writeProjectFile(project.root, 'glossary/general-words.txt', 'glossary\ntext\nfinding\n');
  writeProjectFile(project.root, 'src/check.js', 'const wordText = 2;\n');
  runGit(project.root, ['add', '--all']);
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: ['--staged'] });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /also changes: src\/check\.js/);
});

test('--all exits 0 when there is no finding', t => {
  const project = createProject({ files: { 'src/check.js': 'const wordText = 1;\n' } });
  t.after(project.remove);
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: ['--all'] });
  assert.equal(result.status, 0, result.stdout);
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

test('--staged reports a change that mixes glossary/ with other files', t => {
  const project = createProject({ files: { 'src/check.js': 'const wordText = 1;\n' } });
  t.after(project.remove);
  writeProjectFile(project.root, 'glossary/general-words.txt', 'glossary\ntext\nfinding\n');
  writeProjectFile(project.root, 'src/check.js', 'const wordText = 2;\n');
  runGit(project.root, ['add', '--all']);
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: ['--staged'] });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /also changes: src\/check\.js/);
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

test('--range skips the mixed-files rule for a range whose base has no general words, the adoption', t => {
  const project = createProject({ generalWords: null, files: { 'src/check.js': 'const wordText = 1;\n' } });
  t.after(project.remove);
  const base = runGit(project.root, ['rev-parse', 'HEAD']).trim();
  writeProjectFile(project.root, 'glossary/general-words.txt', testGeneralWords.join('\n') + '\n');
  writeProjectFile(project.root, '.github/workflows/glossary-check.yml', 'name: glossary check\n');
  runGit(project.root, ['add', '--all']);
  runGit(project.root, ['commit', '--quiet', '-m', 'Adopt terminology']);
  runGit(project.root, ['push', '--quiet', 'origin', 'main']);
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: ['--range', base + '..HEAD', '--glossary', 'origin/main'] });
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /^glossary\/general-words\.txt is absent on [0-9a-f]+, so the range contains the adoption and may change glossary\/ together with other files\.$/m);
  assert.doesNotMatch(result.stdout, /also changes/);
});

test('--range skips the mixed-files rule for a range whose base has a concept file in the 1.x format, the migration', t => {
  const project = createProject({ files: { 'src/check.js': 'const wordText = 1;\n', 'glossary/concepts/glossary.yml': 'id: glossary\nstatus: approved\ncontexts: [terminology]\nterms:\n  - { term: glossary, status: preferred }\n' } });
  t.after(project.remove);
  const base = runGit(project.root, ['rev-parse', 'HEAD']).trim();
  writeProjectFile(project.root, 'glossary/concepts/glossary.yml', 'id: glossary\ncontexts: [terminology]\nterms:\n  - { term: glossary, status: preferred }\n');
  writeProjectFile(project.root, 'src/check.js', 'const wordText = 2;\n');
  runGit(project.root, ['commit', '--quiet', '--all', '-m', 'Migrate the glossary']);
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: ['--range', base + '..HEAD'] });
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /^[0-9a-f]+ has a concept file in the format of terminology 1\.x, so the range contains the migration and may change glossary\/ together with other files\.$/m);
  assert.doesNotMatch(result.stdout, /also changes/);
});

test('--range reports a later range that mixes glossary/ with other files', t => {
  const project = createProject({ files: { 'src/check.js': 'const wordText = 1;\n' } });
  t.after(project.remove);
  const base = runGit(project.root, ['rev-parse', 'HEAD']).trim();
  writeProjectFile(project.root, 'glossary/general-words.txt', [...testGeneralWords, 'finding'].join('\n') + '\n');
  writeProjectFile(project.root, 'src/check.js', 'const wordText = 2;\n');
  runGit(project.root, ['commit', '--quiet', '--all', '-m', 'Change both']);
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: ['--range', base + '..HEAD'] });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /also changes: src\/check\.js/);
  assert.doesNotMatch(result.stdout, /contains the adoption/);
  assert.doesNotMatch(result.stdout, /contains the migration/);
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

test('every mode skips every check when the general words are absent on the default branch', t => {
  const project = createProject({ generalWords: null, files: { 'src/check.js': 'const textFinding = 1;\n' } });
  t.after(project.remove);
  const result = runScript('glossary-check.mjs', { cwd: project.root, args: ['--all'] });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /absent on origin\/main/);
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
