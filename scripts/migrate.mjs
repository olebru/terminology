#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, parseDocument } from '../vendor/yaml/dist/index.js';
import { contextiveFile } from './contextive-file.mjs';
import { repositoryRoot } from './lib/default-branch.mjs';
import { contextiveFilePath, contextsPath, glossaryFolder, hasMigrationKey, migrationKeyNames, readGlossaryFromFolder } from './lib/glossary.mjs';

const topLevelKey = /^([A-Za-z][\w-]*):/u;
const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const startingConcepts = JSON.parse(readFileSync(path.join(pluginRoot, 'scripts', 'lib', 'starting-concepts.json'), 'utf8'));

function plainText(value) {
  return String(value ?? '').replace(/\s+/gu, ' ').trim();
}

export function isStartingCopy(concept) {
  const texts = startingConcepts.definitions[concept?.id];
  return (
    texts !== undefined &&
    texts.includes(plainText(concept.definition)) &&
    JSON.stringify(concept.contexts ?? []) === JSON.stringify([startingConcepts.context.id])
  );
}

function hasContext(concept, contextId) {
  return (concept.contexts ?? []).includes(contextId) || (concept.terms ?? []).some(term => (term.contexts ?? []).includes(contextId));
}

export function startingCopyReport(root) {
  const report = [];
  const reviewLines = [];
  const folder = path.join(root, glossaryFolder, 'concepts');
  const glossaryConcepts = [];
  for (const fileName of existsSync(folder) ? readdirSync(folder).filter(name => name.endsWith('.yml')).sort() : []) {
    const concept = parse(readFileSync(path.join(folder, fileName), 'utf8'));
    if (isStartingCopy(concept)) {
      unlinkSync(path.join(folder, fileName));
      report.push(`removed ${glossaryFolder}/concepts/${fileName}: an unchanged copy of the starting glossary`);
    } else {
      glossaryConcepts.push(concept);
      if (concept?.id in startingConcepts.definitions) {
        reviewLines.push(`${concept.id}: has the id of a starting glossary concept, but its definition or contexts changed, so it was kept`);
      }
    }
  }
  const contextsFile = path.join(root, contextsPath);
  if (!existsSync(contextsFile)) {
    return { report, reviewLines };
  }
  const document = parseDocument(readFileSync(contextsFile, 'utf8'));
  const contexts = document.get('contexts');
  const index = contexts?.items?.findIndex(item => item.get?.('id') === startingConcepts.context.id) ?? -1;
  if (index === -1) {
    return { report, reviewLines };
  }
  const paths = contexts.items[index].get('paths')?.toJSON?.() ?? [];
  const contextConcepts = glossaryConcepts.filter(concept => hasContext(concept, startingConcepts.context.id)).map(concept => concept.id);
  if (contextConcepts.length > 0 || JSON.stringify(paths) !== JSON.stringify(startingConcepts.context.paths)) {
    reviewLines.push(`context ${startingConcepts.context.id}: kept, because ${contextConcepts.length > 0 ? 'the concepts ' + contextConcepts.join(', ') + ' use it' : 'its paths changed'}`);
    return { report, reviewLines };
  }
  contexts.items.splice(index, 1);
  writeFileSync(contextsFile, document.toString());
  report.push(`removed the context ${startingConcepts.context.id} from ${contextsPath}`);
  return { report, reviewLines };
}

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
  if (realpathSync(root) !== realpathSync(pluginRoot)) {
    const copyReport = startingCopyReport(root);
    report.push(...copyReport.report);
    reviewLines.push(...copyReport.reviewLines);
  }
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
      reviewLines.push(`${id}: had the status ${result.status}; merging the pull request with this change approves it`);
    }
    for (const text of result.questions) {
      reviewLines.push(`${id}: removed the question: ${text}`);
    }
  }
  const glossary = await readGlossaryFromFolder(root);
  writeFileSync(path.join(root, contextiveFilePath), contextiveFile(glossary));
  report.push('wrote ' + contextiveFilePath);
  if (reviewLines.length > 0) {
    report.push('', 'Ask a qualified human architect about each line below through the AskUserQuestion tool before the pull request:', ...reviewLines);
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
