#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { declaredNames, programmingLanguageOf } from './lib/declared-names.mjs';
import { defaultBranch, git, readObjects, repositoryRoot } from './lib/default-branch.mjs';
import { isExemptPath, readGlossaryFromFolder, vocabularyPath } from './lib/glossary.mjs';
import { lineAt, lineStarts, splitIntoWords, termWords } from './lib/words.mjs';

function singleWordRejectedTerms(glossary) {
  const words = new Set();
  for (const concept of glossary.concepts) {
    for (const term of concept.terms ?? []) {
      const parts = termWords(String(term.term));
      if ((term.status === 'rejected' || term.status === 'retired') && parts.length === 1) {
        words.add(parts[0]);
      }
    }
  }
  return words;
}

export function startingVocabulary(root, commit, glossary) {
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
  const rejectedWords = singleWordRejectedTerms(glossary);
  const words = new Map();
  for (const entry of entries) {
    const text = texts.get(entry.objectId);
    if (text === null || text.includes('\0')) {
      continue;
    }
    const starts = lineStarts(text);
    for (const declared of declaredNames(text, entry.filePath, entry.language)) {
      for (const word of splitIntoWords(declared.name)) {
        if (rejectedWords.has(word)) {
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
  return [...words.values()].sort((first, second) => (first.word < second.word ? -1 : first.word > second.word ? 1 : 0));
}

export function reviewTable(words) {
  const rows = [['word', 'count', 'first path:line'], ...words.map(entry => [entry.word, String(entry.count), entry.first])];
  const wordWidth = Math.max(...rows.map(row => row[0].length));
  const countWidth = Math.max(...rows.map(row => row[1].length));
  return rows.map(row => row[0].padEnd(wordWidth) + '  ' + row[1].padStart(countWidth) + '  ' + row[2]).join('\n');
}

export function writeVocabulary(root, words) {
  const vocabularyFile = path.join(root, vocabularyPath);
  mkdirSync(path.dirname(vocabularyFile), { recursive: true });
  writeFileSync(vocabularyFile, words.map(entry => entry.word).join('\n') + (words.length > 0 ? '\n' : ''));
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
    console.error('starting-vocabulary.mjs runs inside a git repository.');
    return 2;
  }
  const commit = commitArgument(args, root);
  if (commit === null) {
    console.error('usage: starting-vocabulary.mjs [--commit <commit>]; without --commit the default branch of origin must resolve.');
    return 2;
  }
  const glossary = await readGlossaryFromFolder(root);
  const words = startingVocabulary(root, commit, glossary);
  writeVocabulary(root, words);
  console.log(reviewTable(words));
  console.log(`wrote ${vocabularyPath}: ${words.length} words from ${commit}`);
  return 0;
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
