import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '../vendor/yaml/dist/index.js';

export const terminologyRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const startingGlossary = path.join(terminologyRoot, 'starting-glossary');
export const testGlossary = path.join(terminologyRoot, 'tests', 'fixture-glossary');

process.env.GIT_CONFIG_GLOBAL = os.devNull;
process.env.GIT_CONFIG_NOSYSTEM = '1';
process.env.GIT_AUTHOR_NAME = 'terminology tests';
process.env.GIT_AUTHOR_EMAIL = 'tests@terminology.invalid';
process.env.GIT_COMMITTER_NAME = 'terminology tests';
process.env.GIT_COMMITTER_EMAIL = 'tests@terminology.invalid';

export const testGeneralWords = [
  'check', 'claude', 'code', 'concept', 'contextive', 'default', 'edit', 'file', 'glossary', 'hook', 'path',
  'plan', 'term', 'terminology', 'text', 'vocabulary', 'word', 'words',
];

export function runGit(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
}

export function writeProjectFile(root, filePath, text) {
  const absolutePath = path.join(root, filePath);
  mkdirSync(path.dirname(absolutePath), { recursive: true });
  writeFileSync(absolutePath, text);
}

export function glossaryCheckConfiguration(advisoryMode) {
  const starting = readFileSync(path.join(startingGlossary, 'glossary-check.yml'), 'utf8');
  return starting.replace(/^advisory-mode: .*$/m, `advisory-mode: ${advisoryMode}`);
}

export function createProject({ generalWords = testGeneralWords, files = {}, contexts = null, advisoryMode = false } = {}) {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'terminology-project-'));
  const origin = path.join(folder, 'origin.git');
  const root = path.join(folder, 'project');
  mkdirSync(root);
  execFileSync('git', ['init', '--quiet', '--bare', '--initial-branch=main', origin]);
  runGit(root, ['init', '--quiet', '--initial-branch=main']);
  runGit(root, ['remote', 'add', 'origin', origin]);
  cpSync(startingGlossary, path.join(root, 'glossary'), { recursive: true });
  cpSync(testGlossary, path.join(root, 'glossary'), { recursive: true });
  writeProjectFile(root, 'glossary/glossary-check.yml', glossaryCheckConfiguration(advisoryMode));
  if (contexts !== null) {
    writeProjectFile(root, 'glossary/contexts.yml', contexts);
  }
  if (generalWords !== null) {
    writeProjectFile(root, 'glossary/general-words.txt', generalWords.join('\n') + '\n');
  }
  for (const [filePath, text] of Object.entries(files)) {
    writeProjectFile(root, filePath, text);
  }
  runGit(root, ['add', '--all']);
  runGit(root, ['commit', '--quiet', '-m', 'Start the project']);
  runGit(root, ['push', '--quiet', '-u', 'origin', 'main']);
  runGit(root, ['remote', 'set-head', 'origin', 'main']);
  return {
    folder,
    origin,
    root,
    dataFolder: path.join(folder, 'plugin-data'),
    remove: () => rmSync(folder, { recursive: true, force: true }),
  };
}

export function runScript(scriptName, { cwd, args = [], input = '', env = {} }) {
  const result = spawnSync(process.execPath, [path.join(terminologyRoot, 'scripts', scriptName), ...args], {
    cwd,
    input,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

export function rejectedTerm(conceptId) {
  const concept = parse(readFileSync(path.join(testGlossary, 'concepts', conceptId + '.yml'), 'utf8'));
  return concept.terms.find(term => term.status === 'rejected').term;
}

export function camelCase(term) {
  return term.replace(/ (\w)/g, (_, letter) => letter.toUpperCase());
}
