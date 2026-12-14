#!/usr/bin/env node
import { appendFileSync, existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { git, gitOrNull, readObjects, repositoryRoot } from './lib/default-branch.mjs';
import { finalizeCheckFailed, finalizeCheckSummary, finalizeCheckText, runFinalizeCheck } from './lib/finalize-check.mjs';
import { findingsForFile, formatFindings } from './lib/findings.mjs';
import { generalWordsPath, glossaryFilesFromFolder, glossaryFilesFromIndex, glossaryFilesFromRef, isExemptPath, readCachedGlossary } from './lib/glossary.mjs';

export const gitWorkingTree = { kind: 'working-tree', name: 'the working tree' };
export const gitIndex = { kind: 'index', name: 'the index' };

export function glossaryRef(ref) {
  return { kind: 'ref', name: ref, ref };
}

function glossaryFiles(root, source) {
  if (source.kind === gitWorkingTree.kind) {
    return glossaryFilesFromFolder(root);
  }
  if (source.kind === gitIndex.kind) {
    return glossaryFilesFromIndex(root);
  }
  return glossaryFilesFromRef(root, source.ref);
}

export async function loadGlossary(root, source) {
  const files = glossaryFiles(root, source);
  if (files === null) {
    return { readable: false, message: `The glossary cannot be read from ${source.name}.`, source: source.name };
  }
  return { readable: true, glossary: await readCachedGlossary(files), source: source.name };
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

function isRegularFile(absolutePath) {
  return statSync(absolutePath, { throwIfNoEntry: false })?.isFile() ?? false;
}

export function checkAll(root, glossary) {
  const paths = splitNullTerminated(git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']));
  const findings = [];
  for (const filePath of paths) {
    if (isExemptPath(filePath, glossary.configuration)) {
      continue;
    }
    const absolutePath = path.join(root, filePath);
    if (!isRegularFile(absolutePath)) {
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
  return 'usage: glossary-check.mjs (--edit | --staged | --range <base>..<head> | --all) [--glossary <ref>] | --finalize <base> [--summary <file>]; without --glossary the glossary comes from the working tree for --edit and --all, from the index for --staged and from <head> for --range; --finalize compares <base> with the working tree and reads the glossary from the working tree';
}

function parseRange(args) {
  const [base, head] = (args[args.indexOf('--range') + 1] ?? '').split('..');
  return base && head ? { base, head } : null;
}

function defaultGlossarySource(mode, range) {
  if (mode === '--staged') {
    return gitIndex;
  }
  if (mode === '--range') {
    return glossaryRef(range.head);
  }
  return gitWorkingTree;
}

async function finalizeCheckMain(args) {
  const base = args[args.indexOf('--finalize') + 1];
  const summaryIndex = args.indexOf('--summary');
  const summaryPath = summaryIndex === -1 ? null : args[summaryIndex + 1];
  if (!base || base.startsWith('--') || args.includes('--glossary') || (summaryIndex !== -1 && (!summaryPath || summaryPath.startsWith('--')))) {
    console.error(usage());
    return 2;
  }
  const root = repositoryRoot(process.cwd());
  if (root === null) {
    console.error('The glossary check runs inside a git repository.');
    return 2;
  }
  if (gitOrNull(root, ['rev-parse', '--verify', '--quiet', base + '^{commit}']) === null) {
    console.error(`The base ${base} is not a commit.`);
    return 2;
  }
  if (!existsSync(path.join(root, generalWordsPath))) {
    console.log(`${generalWordsPath} is absent from the working tree; the finalize check skips every check.`);
    return 0;
  }
  const result = await runFinalizeCheck(root, base);
  console.log(finalizeCheckText(result, base));
  if (summaryPath !== null) {
    appendFileSync(summaryPath, finalizeCheckSummary(result, base));
  }
  return finalizeCheckFailed(result) ? 1 : 0;
}

async function main(args) {
  if (args.includes('--finalize')) {
    return finalizeCheckMain(args);
  }
  const glossaryIndex = args.indexOf('--glossary');
  const glossaryRefName = glossaryIndex === -1 ? null : args[glossaryIndex + 1];
  const mode = args.find(arg => ['--edit', '--staged', '--range', '--all'].includes(arg));
  const range = mode === '--range' ? parseRange(args) : null;
  if (mode === undefined || (glossaryIndex !== -1 && !glossaryRefName) || (mode === '--range' && range === null)) {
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
  const source = glossaryRefName === null ? defaultGlossarySource(mode, range) : glossaryRef(glossaryRefName);
  const loaded = await loadGlossary(root, source);
  if (!loaded.readable) {
    console.error(loaded.message);
    return 2;
  }
  if (loaded.glossary === null) {
    console.log(`${generalWordsPath} is absent from ${loaded.source}; the glossary check skips every check.`);
    return 0;
  }
  let result;
  if (mode === '--edit') {
    result = { paths: [file.relativePath], findings: checkEdit(hookInput, file, loaded.glossary) };
  } else if (mode === '--staged') {
    result = checkStaged(root, loaded.glossary);
  } else if (mode === '--range') {
    result = checkRange(root, range.base, range.head, loaded.glossary);
  } else {
    result = checkAll(root, loaded.glossary);
  }
  const advisoryMode = loaded.glossary.configuration.advisoryMode;
  if (result.findings.length > 0) {
    console.log(formatFindings(result.findings, loaded.glossary));
  }
  console.log(`glossary check against the glossary of ${loaded.source}: ${result.findings.length} findings in ${result.paths.length} files`);
  if (advisoryMode && result.findings.length > 0) {
    console.log('advisory mode: advisory-mode: true in glossary/glossary-check.yml, so the findings do not set exit code 1.');
  }
  return result.findings.length > 0 && !advisoryMode ? 1 : 0;
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
