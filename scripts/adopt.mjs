#!/usr/bin/env node
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, parseDocument } from '../vendor/yaml/dist/index.js';
import { contextiveFile } from './contextive-file.mjs';
import { repositoryRoot } from './lib/default-branch.mjs';
import { contextiveFilePath, contextsPath, generalWordsPath, glossaryFolder, readGlossaryFromFolder } from './lib/glossary.mjs';
import { commitArgument, reviewTable, startingGeneralWords, writeGeneralWords } from './starting-general-words.mjs';

export const startingGlossaryFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'starting-glossary');

function startingGlossaryFiles(folder, prefix = '') {
  const files = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const relativePath = prefix ? prefix + '/' + entry.name : entry.name;
    if (entry.isDirectory()) {
      files.push(...startingGlossaryFiles(path.join(folder, entry.name), relativePath));
    } else if (entry.isFile()) {
      files.push(relativePath);
    }
  }
  return files.sort();
}

export function copyStartingGlossary(root) {
  const copied = [];
  const clashes = [];
  for (const relativePath of startingGlossaryFiles(startingGlossaryFolder)) {
    const target = path.join(root, glossaryFolder, relativePath);
    const projectPath = glossaryFolder + '/' + relativePath;
    if (existsSync(target)) {
      clashes.push(projectPath);
      continue;
    }
    mkdirSync(path.dirname(target), { recursive: true });
    copyFileSync(path.join(startingGlossaryFolder, relativePath), target);
    copied.push(projectPath);
  }
  return { copied, clashes };
}

export function addTerminologyContext(root) {
  const contextsFile = path.join(root, contextsPath);
  const startingContext = parse(readFileSync(path.join(startingGlossaryFolder, 'contexts.yml'), 'utf8')).contexts.find(context => context.id === 'terminology');
  const document = parseDocument(readFileSync(contextsFile, 'utf8'));
  const contexts = document.get('contexts');
  if (contexts && contexts.items.some(item => item.get('id') === 'terminology')) {
    return false;
  }
  if (contexts) {
    contexts.add(document.createNode(startingContext));
  } else {
    document.set('contexts', [startingContext]);
  }
  writeFileSync(contextsFile, document.toString());
  return true;
}

export async function adopt(root, commit) {
  const report = [];
  const { copied, clashes } = copyStartingGlossary(root);
  for (const projectPath of copied) {
    report.push('copied ' + projectPath);
  }
  for (const projectPath of clashes) {
    report.push('clash: ' + projectPath + ' exists; adoption kept it');
  }
  if (addTerminologyContext(root)) {
    report.push('added the context terminology to ' + contextsPath);
  }
  const glossary = await readGlossaryFromFolder(root);
  if (existsSync(path.join(root, generalWordsPath))) {
    report.push('clash: ' + generalWordsPath + ' exists; adoption kept it and built no starting general words');
  } else {
    const words = startingGeneralWords(root, commit, glossary);
    writeGeneralWords(root, words);
    report.push(reviewTable(words));
    report.push(`wrote ${generalWordsPath}: ${words.length} words from ${commit}`);
  }
  const withGeneralWords = await readGlossaryFromFolder(root);
  writeFileSync(path.join(root, contextiveFilePath), contextiveFile(withGeneralWords));
  report.push('wrote ' + contextiveFilePath);
  return report;
}

async function main(args) {
  const root = repositoryRoot(process.cwd());
  if (root === null) {
    console.error('adopt.mjs runs inside a git repository.');
    return 2;
  }
  const commit = commitArgument(args, root);
  if (commit === null) {
    console.error('usage: adopt.mjs [--commit <commit>]; without --commit the default branch of origin must resolve.');
    return 2;
  }
  for (const line of await adopt(root, commit)) {
    console.log(line);
  }
  return 0;
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
