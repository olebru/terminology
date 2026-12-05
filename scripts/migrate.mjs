#!/usr/bin/env node
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from '../vendor/yaml/dist/index.js';
import { contextiveFile } from './contextive-file.mjs';
import { repositoryRoot } from './lib/default-branch.mjs';
import { contextiveFilePath, glossaryFolder, hasMigrationKey, migrationKeyNames, readGlossaryFromFolder } from './lib/glossary.mjs';

const topLevelKey = /^([A-Za-z][\w-]*):/u;

function keyEntries(text) {
  const entries = [];
  for (const line of text.split('\n')) {
    const key = line.match(topLevelKey)?.[1] ?? null;
    if (key !== null || entries.length === 0) {
      entries.push({ key, lines: [line] });
    } else {
      entries[entries.length - 1].lines.push(line);
    }
  }
  return entries;
}

function entryText(entry) {
  if (entry !== null && typeof entry === 'object') {
    const source = [].concat(entry.evidence ?? []).join(', ');
    return String(entry.question ?? '') + (source ? ` (evidence: ${source})` : '');
  }
  return String(entry);
}

export function migrateConcept(text, date) {
  const concept = parse(text);
  if (!hasMigrationKey(concept)) {
    return { text, concept, status: null, questions: [] };
  }
  const status = concept.status ?? null;
  const entries = keyEntries(text).flatMap(entry => {
    if (entry.key === 'kind-of') {
      return [{ ...entry, lines: [entry.lines[0].replace(/^kind-of:/u, 'is-a:'), ...entry.lines.slice(1)] }];
    }
    if (entry.key === 'status' && status === 'retired') {
      return [{ key: 'retired', lines: [`retired: ${date}`] }];
    }
    return migrationKeyNames.includes(entry.key) ? [] : [entry];
  });
  return {
    text: entries.flatMap(entry => entry.lines).join('\n'),
    concept,
    status,
    questions: [].concat(concept.questions ?? []).map(entryText),
  };
}

export async function migrate(root, date) {
  const report = [];
  const reviewLines = [];
  const folder = path.join(root, glossaryFolder, 'concepts');
  for (const fileName of readdirSync(folder).filter(name => name.endsWith('.yml')).sort()) {
    const filePath = path.join(folder, fileName);
    const before = readFileSync(filePath, 'utf8');
    const result = migrateConcept(before, date);
    if (result.text === before) {
      continue;
    }
    writeFileSync(filePath, result.text);
    report.push(`migrated ${glossaryFolder}/concepts/${fileName}`);
    const id = result.concept.id ?? fileName.replace(/\.yml$/u, '');
    if (result.status === 'as-is' || result.status === 'proposed') {
      reviewLines.push(`${id}: had the status ${result.status}; merging the glossary PR approves it`);
    }
    for (const text of result.questions) {
      reviewLines.push(`${id}: removed the question: ${text}`);
    }
  }
  const glossary = await readGlossaryFromFolder(root);
  writeFileSync(path.join(root, contextiveFilePath), contextiveFile(glossary));
  report.push('wrote ' + contextiveFilePath);
  if (reviewLines.length > 0) {
    report.push('', 'Ask a qualified human architect about each line below through the AskUserQuestion tool before the glossary PR:', ...reviewLines);
  }
  return report;
}

async function main() {
  const root = repositoryRoot(process.cwd());
  if (root === null) {
    console.error('migrate.mjs runs inside a git repository.');
    return 2;
  }
  for (const line of await migrate(root, new Date().toISOString().slice(0, 10))) {
    console.log(line);
  }
  return 0;
}

if (import.meta.main) {
  process.exitCode = await main();
}
