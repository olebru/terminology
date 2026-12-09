import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parse } from '../vendor/yaml/dist/index.js';
import { contextiveFile } from '../scripts/contextive-file.mjs';
import { readGlossaryFromFolder } from '../scripts/lib/glossary.mjs';
import { createProject, runGit, terminologyRoot, testGeneralWords, writeProjectFile } from './project.mjs';

function workflow(name) {
  return parse(readFileSync(path.join(terminologyRoot, '.github/workflows', name), 'utf8'));
}

const glossaryCheckWorkflow = workflow('glossary-check.yml');
const [checkoutProject, checkoutScripts, setupNode, checkStep, contextiveStep, codeOwnersFileStep] = glossaryCheckWorkflow.jobs['glossary-check'].steps;

function runStep(step, project, env) {
  return spawnSync('bash', ['-c', step.run], { cwd: project.root, encoding: 'utf8', env: { ...process.env, ...env } });
}

function projectWithScripts(files) {
  const project = createProject({ files });
  symlinkSync(terminologyRoot, path.join(project.root, '.terminology'));
  return project;
}

test('the glossary check workflow is reusable with the input runs-on and reads contents only', () => {
  assert.deepEqual(Object.keys(glossaryCheckWorkflow.on), ['workflow_call']);
  assert.equal(glossaryCheckWorkflow.on.workflow_call.inputs['runs-on'].default, '"ubuntu-latest"');
  assert.deepEqual(glossaryCheckWorkflow.permissions, { contents: 'read' });
  assert.equal(glossaryCheckWorkflow.jobs['glossary-check']['runs-on'], '${{ fromJSON(inputs.runs-on) }}');
});

test('the glossary check workflow checks out the project with its history and its own scripts into .terminology', () => {
  assert.equal(checkoutProject.uses, 'actions/checkout@v7.0.1');
  assert.equal(checkoutProject.with['fetch-depth'], 0);
  assert.equal(checkoutScripts.uses, 'actions/checkout@v7.0.1');
  assert.equal(checkoutScripts.with.repository, '${{ job.workflow_repository }}');
  assert.equal(checkoutScripts.with.ref, '${{ job.workflow_sha }}');
  assert.equal(checkoutScripts.with.path, '.terminology');
  assert.equal(setupNode.uses, 'actions/setup-node@v7.2.0');
  assert.equal(setupNode.with['node-version'], '26.14.0');
});

test('ci runs the tests and the glossary check on ubuntu-latest only', () => {
  const ci = workflow('ci.yml');
  assert.equal(ci.jobs.tests['runs-on'], 'ubuntu-latest');
  assert.equal(ci.jobs['glossary-check'].uses, './.github/workflows/glossary-check.yml');
  assert.doesNotMatch(readFileSync(path.join(terminologyRoot, '.github/workflows/ci.yml'), 'utf8'), /self-hosted/);
});

test('the check step checks a pull request from the first parent of its merge commit with the glossary of the merge commit', t => {
  const project = projectWithScripts({ 'src/check.js': 'const wordText = 1;\n', 'src/other.js': 'const wordText = 1;\n' });
  t.after(project.remove);
  const previousBase = runGit(project.root, ['rev-parse', 'HEAD']).trim();
  runGit(project.root, ['switch', '--quiet', '-c', 'change']);
  writeProjectFile(project.root, 'glossary/general-words.txt', [...testGeneralWords, 'finding'].sort().join('\n') + '\n');
  writeProjectFile(project.root, 'src/check.js', 'const wordText = 1;\nconst textFinding = 2;\nconst textResult = 3;\n');
  runGit(project.root, ['commit', '--quiet', '--all', '-m', 'Add a general word and its use']);
  runGit(project.root, ['switch', '--quiet', 'main']);
  writeProjectFile(project.root, 'src/other.js', 'const wordText = 1;\nconst textOutcome = 2;\n');
  runGit(project.root, ['commit', '--quiet', '--all', '-m', 'Change the default branch after the event']);
  runGit(project.root, ['merge', '--quiet', '--no-ff', '-m', 'Merge the pull request', 'change']);
  const result = runStep(checkStep, project, { PULL_REQUEST_BASE: previousBase, PUSH_BEFORE: '', DEFAULT_BRANCH: 'main' });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stdout, /src\/check\.js:3: word outside the vocabulary "result"/);
  assert.doesNotMatch(result.stdout, /"finding"/);
  assert.doesNotMatch(result.stdout, /src\/other\.js/);
});

test('the check step falls back to the merge base with the default branch for a new branch', t => {
  const project = projectWithScripts({ 'src/check.js': 'const wordText = 1;\n' });
  t.after(project.remove);
  runGit(project.root, ['switch', '--quiet', '-c', 'change']);
  writeProjectFile(project.root, 'src/check.js', 'const wordText = 1;\nconst textFinding = 2;\n');
  runGit(project.root, ['commit', '--quiet', '--all', '-m', 'Add a finding']);
  const result = runStep(checkStep, project, { PULL_REQUEST_BASE: '', PUSH_BEFORE: '0'.repeat(40), DEFAULT_BRANCH: 'main' });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stdout, /src\/check\.js:2: word outside the vocabulary "finding"/);
});

test('the Contextive step fails on a committed Contextive file that differs from the generated one', async t => {
  const project = projectWithScripts({ 'contextive.glossary.yml': 'contexts: []\n' });
  t.after(project.remove);
  const differing = runStep(contextiveStep, project, { DEFAULT_BRANCH: 'main' });
  assert.equal(differing.status, 1);
  assert.match(differing.stdout, /::error file=contextive\.glossary\.yml::/);
  writeProjectFile(project.root, 'contextive.glossary.yml', contextiveFile(await readGlossaryFromFolder(project.root)));
  runGit(project.root, ['commit', '--quiet', '--all', '-m', 'Generate the Contextive file']);
  const matching = runStep(contextiveStep, project, { DEFAULT_BRANCH: 'main' });
  assert.equal(matching.status, 0, matching.stdout + matching.stderr);
});

test('the code owners step fails on code owners lines that differ from the generated ones', t => {
  const project = projectWithScripts({ 'glossary/glossary-check.yml': 'qualified-human-architects: [olebru]\n' });
  t.after(project.remove);
  const differing = runStep(codeOwnersFileStep, project, { DEFAULT_BRANCH: 'main' });
  assert.equal(differing.status, 1);
  assert.match(differing.stdout, /::error file=\.github\/CODEOWNERS::/);
  writeProjectFile(project.root, '.github/CODEOWNERS', '/glossary/ @olebru\n/contextive.glossary.yml @olebru\n/.github/CODEOWNERS @olebru\n');
  runGit(project.root, ['add', '--all']);
  runGit(project.root, ['commit', '--quiet', '-m', 'Generate the code owners file']);
  const matching = runStep(codeOwnersFileStep, project, { DEFAULT_BRANCH: 'main' });
  assert.equal(matching.status, 0, matching.stdout + matching.stderr);
});
