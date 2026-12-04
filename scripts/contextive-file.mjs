#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { stringify } from '../vendor/yaml/dist/index.js';
import { repositoryRoot } from './lib/default-branch.mjs';
import { contextiveFilePath, preferredTerm, readGlossaryFromFolder } from './lib/glossary.mjs';

function compareText(first, second) {
  const firstLower = first.toLowerCase();
  const secondLower = second.toLowerCase();
  if (firstLower !== secondLower) {
    return firstLower < secondLower ? -1 : 1;
  }
  return first < second ? -1 : first > second ? 1 : 0;
}

function plainText(value) {
  return String(value).replace(/\s+/g, ' ').trim();
}

function termsWithStatus(concept, statuses) {
  return (concept.terms ?? []).filter(term => statuses.includes(term.status)).map(term => String(term.term));
}

function implementedByText(implementedBy) {
  return Object.entries(implementedBy)
    .map(([kind, names]) => {
      if (Array.isArray(names)) {
        return kind + ': ' + names.join(', ');
      }
      if (names !== null && typeof names === 'object') {
        return kind + ': ' + Object.entries(names).map(([part, texts]) => part + ' ' + [].concat(texts).join(', ')).join('; ');
      }
      return kind + ': ' + names;
    })
    .join('; ');
}

function conceptMeta(concept) {
  const meta = { 'Concept:': concept.id, 'Status:': concept.status };
  const rejected = termsWithStatus(concept, ['rejected']);
  const retired = termsWithStatus(concept, ['retired']);
  const entries = [
    ['Not:', concept.not ? plainText(concept.not) : null],
    ['Kind of:', concept['kind-of'] ?? null],
    ['Part of:', concept['part-of'] ?? null],
    ['Rejected:', rejected.length > 0 ? rejected.join(', ') : null],
    ['Retired:', retired.length > 0 ? retired.join(', ') : null],
    ['Implemented by:', concept['implemented-by'] ? implementedByText(concept['implemented-by']) : null],
    ['Questions:', concept.questions?.length ? concept.questions.map(entry => plainText(entry.question ?? entry)).join(' ') : null],
  ];
  for (const [key, value] of entries) {
    if (value !== null) {
      meta[key] = String(value);
    }
  }
  return meta;
}

function contextiveTerm(concept) {
  const term = { name: preferredTerm(concept) };
  if (concept.definition) {
    term.definition = plainText(concept.definition);
  }
  const aliases = termsWithStatus(concept, ['admitted', 'rejected', 'retired']);
  if (aliases.length > 0) {
    term.aliases = aliases;
  }
  term.meta = conceptMeta(concept);
  return term;
}

export function contextiveFile(glossary) {
  const contexts = glossary.contexts.map(context => {
    const terms = glossary.concepts
      .filter(concept => (concept.contexts ?? []).includes(context.id))
      .map(contextiveTerm)
      .sort((first, second) => compareText(first.name, second.name) || compareText(first.meta['Concept:'], second.meta['Concept:']));
    const contextiveContext = { name: context.id };
    if (context.description) {
      contextiveContext.domainVisionStatement = plainText(context.description);
    }
    contextiveContext.paths = context.paths;
    contextiveContext.terms = terms;
    return contextiveContext;
  });
  return stringify({ contexts }, { lineWidth: 0 });
}

async function main() {
  const root = repositoryRoot(process.cwd());
  if (root === null) {
    console.error('contextive-file.mjs runs inside a git repository.');
    return 2;
  }
  const glossary = await readGlossaryFromFolder(root);
  writeFileSync(path.join(root, contextiveFilePath), contextiveFile(glossary));
  console.log(`wrote ${contextiveFilePath}: ${glossary.contexts.length} contexts, ${glossary.concepts.length} concepts`);
  return 0;
}

if (import.meta.main) {
  process.exitCode = await main();
}
