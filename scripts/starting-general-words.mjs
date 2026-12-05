#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { builtInExtensionMap, declaredNames, programmingLanguageOf } from './lib/declared-names.mjs';
import { defaultBranch, git, readObjects, repositoryRoot } from './lib/default-branch.mjs';
import { generalWordsPath, isExemptPath, readGlossaryFromFolder } from './lib/glossary.mjs';
import { lineAt, lineStarts, regularPlural, splitIntoWords, termWords } from './lib/words.mjs';

function oneWordTerms(glossary) {
  const words = new Set();
  for (const concept of glossary.concepts) {
    for (const term of concept.terms ?? []) {
      const parts = termWords(String(term.term));
      if (parts.length === 1) {
        words.add(parts[0]);
        words.add(regularPlural(parts[0]));
      }
    }
  }
  return words;
}

export function startingGeneralWords(root, commit, glossary) {
  const entries = git(root, ['ls-tree', '-r', '-z', commit])
    .split('\0')
    .filter(entry => entry.length > 0)
    .map(entry => {
      const [meta, filePath] = entry.split('\t');
      const [mode, type, objectId] = meta.split(' ');
      return { mode, type, objectId, filePath };
    })
    .filter(entry => entry.type === 'blob' && entry.mode !== '120000')
    .filter(entry => !isExemptPath(entry.filePath, glossary.configuration))
    .map(entry => ({ ...entry, language: programmingLanguageOf(entry.filePath, glossary.configuration) }))
    .filter(entry => entry.language !== null);
  const texts = readObjects(root, entries.map(entry => entry.objectId));
  const terms = oneWordTerms(glossary);
  const words = new Map();
  for (const entry of entries) {
    const text = texts.get(entry.objectId);
    if (text === null || text.includes('\0')) {
      continue;
    }
    const starts = lineStarts(text);
    for (const declared of declaredNames(text, entry.filePath, entry.language)) {
      for (const word of splitIntoWords(declared.name)) {
        if (terms.has(word)) {
          continue;
        }
        const existing = words.get(word);
        if (existing) {
          existing.count++;
        } else {
          const line = declared.offset === -1 ? 1 : lineAt(starts, declared.offset);
          words.set(word, { word, count: 1, first: entry.filePath + ':' + line });
        }
      }
    }
  }
  const languageNames = new Set([...Object.keys(glossary.configuration.programmingLanguages ?? {}), ...entries.map(entry => entry.language)]);
  for (const listEntry of languageListWords(languageNames)) {
    if (!terms.has(listEntry.word) && !words.has(listEntry.word)) {
      words.set(listEntry.word, listEntry);
    }
  }
  return [...words.values()].sort((first, second) => (first.word < second.word ? -1 : first.word > second.word ? 1 : 0));
}

export const startingListFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'starting-general-words');

export function languageListWords(languageNames) {
  const listNames = ['common', ...(languageNames.size > 0 ? [...languageNames] : Object.keys(builtInExtensionMap)).filter(language => language in builtInExtensionMap).sort()];
  const words = [];
  for (const listName of listNames) {
    const listPath = path.join(startingListFolder, listName + '.txt');
    if (!existsSync(listPath)) {
      continue;
    }
    for (const word of readFileSync(listPath, 'utf8').split('\n').map(line => line.trim()).filter(line => line.length > 0)) {
      if (!words.some(entry => entry.word === word)) {
        words.push({ word, count: 0, first: 'starting-general-words/' + listName + '.txt' });
      }
    }
  }
  return words;
}

export function reviewTable(words) {
  const rows = [['word', 'count', 'first path:line'], ...words.map(entry => [entry.word, String(entry.count), entry.first])];
  const wordWidth = Math.max(...rows.map(row => row[0].length));
  const countWidth = Math.max(...rows.map(row => row[1].length));
  return rows.map(row => row[0].padEnd(wordWidth) + '  ' + row[1].padStart(countWidth) + '  ' + row[2]).join('\n');
}

export function writeGeneralWords(root, words) {
  const generalWordsFile = path.join(root, generalWordsPath);
  mkdirSync(path.dirname(generalWordsFile), { recursive: true });
  writeFileSync(generalWordsFile, words.map(entry => entry.word).join('\n') + (words.length > 0 ? '\n' : ''));
}

export function commitArgument(args, root) {
  const index = args.indexOf('--commit');
  if (index !== -1) {
    return args[index + 1] ?? null;
  }
  const branch = defaultBranch(root);
  return branch === null ? null : 'refs/remotes/origin/' + branch;
}

async function main(args) {
  const root = repositoryRoot(process.cwd());
  if (root === null) {
    console.error('starting-general-words.mjs runs inside a git repository.');
    return 2;
  }
  const commit = commitArgument(args, root);
  if (commit === null) {
    console.error('usage: starting-general-words.mjs [--commit <commit>]; without --commit the default branch of origin must resolve.');
    return 2;
  }
  const glossary = await readGlossaryFromFolder(root);
  const words = startingGeneralWords(root, commit, glossary);
  writeGeneralWords(root, words);
  console.log(reviewTable(words));
  console.log(`wrote ${generalWordsPath}: ${words.length} words from ${commit}`);
  return 0;
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
