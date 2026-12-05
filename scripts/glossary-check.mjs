#!/usr/bin/env node
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import {
  defaultBranch,
  fetchDefaultBranch,
  fetchDefaultBranchAfterFetchInterval,
  git,
  gitOrNull,
  readObjects,
  repositoryRoot,
} from './lib/default-branch.mjs';
import { findingsForFile, formatFindings } from './lib/findings.mjs';
import { generalWordsPath, glossaryAndOtherPaths, hasMigrationKey, isExemptPath, readGlossaryFromRef } from './lib/glossary.mjs';

export async function loadGlossary(root, { fetch = 'none', glossaryRef = null, fetchTimeoutMilliseconds } = {}) {
  if (glossaryRef !== null) {
    const result = await readGlossaryFromRef(root, glossaryRef);
    if (!result.readable) {
      return { readable: false, message: `The glossary cannot be read from ${glossaryRef}.` };
    }
    return { readable: true, glossary: result.glossary, ref: glossaryRef };
  }
  const branch = defaultBranch(root);
  if (branch === null) {
    return { readable: false, message: 'The default branch of origin cannot be resolved, so the glossary cannot be read.' };
  }
  let fetched = true;
  if (fetch === 'always') {
    fetched = fetchDefaultBranch(root, branch, fetchTimeoutMilliseconds);
  } else if (fetch === 'interval') {
    fetched = fetchDefaultBranchAfterFetchInterval(root, branch, Date.now(), fetchTimeoutMilliseconds);
  }
  const ref = 'refs/remotes/origin/' + branch;
  const result = await readGlossaryFromRef(root, ref);
  if (!result.readable) {
    return { readable: false, message: `The glossary cannot be read from origin/${branch}.` };
  }
  return {
    readable: true,
    glossary: result.glossary,
    ref: 'origin/' + branch,
    message: fetched ? null : `The fetch of origin/${branch} failed; the glossary check read the last fetched origin/${branch}.`,
  };
}

export function applyEdit(toolName, toolInput, before) {
  if (toolName === 'Write') {
    return typeof toolInput.content === 'string' ? toolInput.content : null;
  }
  if (toolName !== 'Edit' || before === null || typeof toolInput.old_string !== 'string' || typeof toolInput.new_string !== 'string') {
    return null;
  }
  if (toolInput.old_string === '' || !before.includes(toolInput.old_string)) {
    return null;
  }
  return toolInput.replace_all ? before.split(toolInput.old_string).join(toolInput.new_string) : before.replace(toolInput.old_string, () => toolInput.new_string);
}

export function editedFile(hookInput) {
  const filePath = hookInput.tool_input?.file_path;
  if (typeof filePath !== 'string') {
    return null;
  }
  const absolutePath = path.resolve(hookInput.cwd ?? process.cwd(), filePath);
  let folder = path.dirname(absolutePath);
  while (!existsSync(folder) && path.dirname(folder) !== folder) {
    folder = path.dirname(folder);
  }
  const root = repositoryRoot(folder);
  if (root === null) {
    return null;
  }
  const realPath = path.join(realpathSync(folder), path.relative(folder, absolutePath));
  const relativePath = path.relative(realpathSync(root), realPath).split(path.sep).join('/');
  if (relativePath.startsWith('../')) {
    return null;
  }
  return { root, absolutePath, relativePath };
}

export function checkEdit(hookInput, file, glossary) {
  if (isExemptPath(file.relativePath, glossary.configuration)) {
    return [];
  }
  const before = existsSync(file.absolutePath) ? readFileSync(file.absolutePath, 'utf8') : null;
  const after = applyEdit(hookInput.tool_name, hookInput.tool_input ?? {}, before);
  if (after === null) {
    return [];
  }
  return findingsForFile(file.relativePath, before, after, glossary);
}

function splitNullTerminated(output) {
  return output.split('\0').filter(entry => entry.length > 0);
}

function findingsForObjectPairs(root, pairs, glossary) {
  const objectNames = pairs.flatMap(pair => [pair.before, pair.after]).filter(name => name !== null);
  const texts = readObjects(root, objectNames);
  return pairs.flatMap(pair => {
    const after = texts.get(pair.after);
    if (after === null || after === undefined) {
      return [];
    }
    const before = pair.before === null ? null : texts.get(pair.before) ?? null;
    return findingsForFile(pair.path, before, after, glossary);
  });
}

export function stagedPaths(root) {
  return splitNullTerminated(git(root, ['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR']));
}

export function checkStaged(root, glossary) {
  const paths = stagedPaths(root);
  const hasHead = gitOrNull(root, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']) !== null;
  const pairs = paths
    .filter(filePath => !isExemptPath(filePath, glossary.configuration))
    .map(filePath => ({ path: filePath, before: hasHead ? 'HEAD:' + filePath : null, after: ':' + filePath }));
  return { paths, findings: findingsForObjectPairs(root, pairs, glossary) };
}

export function checkRange(root, base, head, glossary) {
  const paths = splitNullTerminated(git(root, ['diff', '--name-only', '-z', '--diff-filter=ACMR', base, head]));
  const pairs = paths
    .filter(filePath => !isExemptPath(filePath, glossary.configuration))
    .map(filePath => ({ path: filePath, before: base + ':' + filePath, after: head + ':' + filePath }));
  return { paths, findings: findingsForObjectPairs(root, pairs, glossary) };
}

export function rangeStartsBeforeAdoption(root, base) {
  return gitOrNull(root, ['cat-file', '-e', `${base}:${generalWordsPath}`]) === null;
}

export async function rangeStartsBeforeMigration(root, base) {
  const result = await readGlossaryFromRef(root, base, null);
  return result.readable && result.glossary !== null && result.glossary.concepts.some(hasMigrationKey);
}

export function checkAll(root, glossary) {
  const paths = splitNullTerminated(git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']));
  const findings = [];
  for (const filePath of paths) {
    if (isExemptPath(filePath, glossary.configuration)) {
      continue;
    }
    const absolutePath = path.join(root, filePath);
    if (!existsSync(absolutePath)) {
      continue;
    }
    findings.push(...findingsForFile(filePath, null, readFileSync(absolutePath, 'utf8'), glossary));
  }
  return { paths, findings };
}

function readStandardInput() {
  return readFileSync(0, 'utf8');
}

function usage() {
  return 'usage: glossary-check.mjs (--edit | --staged | --range <base>..<head> | --all) [--glossary <ref>]';
}

async function main(args) {
  const glossaryIndex = args.indexOf('--glossary');
  const glossaryRef = glossaryIndex === -1 ? null : args[glossaryIndex + 1];
  const mode = args.find(arg => ['--edit', '--staged', '--range', '--all'].includes(arg));
  if (mode === undefined || (glossaryIndex !== -1 && !glossaryRef)) {
    console.error(usage());
    return 2;
  }
  let hookInput = null;
  let root;
  let file = null;
  if (mode === '--edit') {
    hookInput = JSON.parse(readStandardInput());
    file = editedFile(hookInput);
    if (file === null) {
      return 0;
    }
    root = file.root;
  } else {
    root = repositoryRoot(process.cwd());
    if (root === null) {
      console.error('The glossary check runs inside a git repository.');
      return 2;
    }
  }
  const loaded = await loadGlossary(root, { glossaryRef });
  if (!loaded.readable) {
    console.error(loaded.message);
    return 2;
  }
  if (loaded.glossary === null) {
    console.log(`${generalWordsPath} is absent on ${loaded.ref}; the glossary check skips every check.`);
    return 0;
  }
  let result;
  if (mode === '--edit') {
    result = { paths: [file.relativePath], findings: checkEdit(hookInput, file, loaded.glossary) };
  } else if (mode === '--staged') {
    result = checkStaged(root, loaded.glossary);
  } else if (mode === '--range') {
    const range = args[args.indexOf('--range') + 1] ?? '';
    const [base, head] = range.split('..');
    if (!base || !head) {
      console.error(usage());
      return 2;
    }
    result = checkRange(root, base, head, loaded.glossary);
    if (rangeStartsBeforeAdoption(root, base)) {
      console.log(`${generalWordsPath} is absent on ${base}, so the range contains the adoption and may change glossary/ together with other files.`);
      result.adoption = true;
    } else if (await rangeStartsBeforeMigration(root, base)) {
      console.log(`${base} has a concept file in the format of terminology 1.x, so the range contains the migration and may change glossary/ together with other files.`);
      result.migration = true;
    }
  } else {
    result = checkAll(root, loaded.glossary);
  }
  const advisoryMode = loaded.glossary.configuration.advisoryMode;
  let failed = false;
  if (result.findings.length > 0) {
    console.log(formatFindings(result.findings, loaded.glossary));
    failed = !advisoryMode;
  }
  const mixed = (mode === '--staged' || mode === '--range') && !result.adoption && !result.migration ? glossaryAndOtherPaths(result.paths) : null;
  if (mixed !== null) {
    console.log(
      'A change that touches glossary/ changes only files under glossary/, contextive.glossary.yml and the code owners file; it also changes: ' + mixed.otherPaths.join(', '),
    );
    failed = true;
  }
  console.log(`glossary check against ${loaded.ref}: ${result.findings.length} findings in ${result.paths.length} files`);
  if (advisoryMode && result.findings.length > 0) {
    console.log('advisory mode: advisory-mode: true in glossary/glossary-check.yml, so the findings do not set exit code 1.');
  }
  return failed ? 1 : 0;
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
