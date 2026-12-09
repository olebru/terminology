import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { generatedCodeOwnersFile } from '../code-owners-file.mjs';
import { contextiveFile } from '../contextive-file.mjs';
import { git, gitOrNull } from './default-branch.mjs';
import { findingsForFile, formatFindings } from './findings.mjs';
import { codeOwnersFilePaths, contextiveFilePath, glossaryFilesFromFolder, glossaryFilesFromRef, glossaryFolder, glossaryParseErrors, isExemptPath, parseGlossary } from './glossary.mjs';
import { regularPlural, termWords, textWords } from './words.mjs';

function splitNullTerminated(output) {
  return output.split('\0').filter(entry => entry.length > 0);
}

export function changedPaths(root, base) {
  const differing = splitNullTerminated(git(root, ['diff', '--name-only', '-z', '--diff-filter=ACMR', base]));
  const newPaths = splitNullTerminated(git(root, ['ls-files', '-z', '--others', '--exclude-standard']));
  return [...new Set([...differing, ...newPaths])].sort();
}

function isGlossaryOrGeneratedPath(filePath) {
  return filePath.startsWith(glossaryFolder + '/') || filePath === contextiveFilePath || codeOwnersFilePaths.includes(filePath);
}

function readWorkingText(root, filePath) {
  const absolutePath = path.join(root, filePath);
  if (!statSync(absolutePath, { throwIfNoEntry: false })?.isFile()) {
    return null;
  }
  const text = readFileSync(absolutePath, 'utf8');
  return text.includes('\0') ? null : text;
}

function readBaseText(root, base, filePath) {
  return gitOrNull(root, ['show', `${base}:${filePath}`]);
}

function preferredAndAdmittedTerms(concept) {
  return (concept.terms ?? []).filter(term => term.status === 'preferred' || term.status === 'admitted');
}

export function glossaryChanges(baseGlossary, glossary) {
  const baseConcepts = new Map((baseGlossary?.concepts ?? []).map(concept => [concept.id, concept]));
  const conceptIds = new Set(glossary.concepts.map(concept => concept.id));
  const changes = { added: [], changed: [], retired: [], removed: [], addedTerms: [], addedGeneralWords: [], removedGeneralWords: [] };
  for (const concept of glossary.concepts) {
    const before = baseConcepts.get(concept.id);
    if (before === undefined) {
      changes.added.push(concept);
      changes.addedTerms.push(...preferredAndAdmittedTerms(concept).map(term => ({ concept, term })));
      continue;
    }
    if (concept.retired && !before.retired) {
      changes.retired.push(concept);
    } else if (JSON.stringify(before) !== JSON.stringify(concept)) {
      changes.changed.push(concept);
    }
    if (!concept.retired) {
      const termsBefore = new Set(preferredAndAdmittedTerms(before).map(term => String(term.term)));
      changes.addedTerms.push(...preferredAndAdmittedTerms(concept).filter(term => !termsBefore.has(String(term.term))).map(term => ({ concept, term })));
    }
  }
  changes.removed = [...baseConcepts.values()].filter(concept => !conceptIds.has(concept.id));
  const baseGeneralWords = new Set(baseGlossary?.generalWords ?? []);
  const generalWords = new Set(glossary.generalWords ?? []);
  changes.addedGeneralWords = [...generalWords].filter(word => !baseGeneralWords.has(word));
  changes.removedGeneralWords = [...baseGeneralWords].filter(word => !generalWords.has(word));
  return changes;
}

export function containsTerm(wordsOfText, term) {
  const words = termWords(String(term));
  if (words.length === 0) {
    return false;
  }
  const last = words.length - 1;
  for (let start = 0; start + words.length <= wordsOfText.length; start++) {
    if (words.every((word, position) => wordsOfText[start + position] === word || (position === last && wordsOfText[start + position] === regularPlural(word)))) {
      return true;
    }
  }
  return false;
}

export function unusedAdditions(changes, texts) {
  const wordsOfTexts = texts.map(text => textWords(text).map(entry => entry.word));
  const isUsed = term => wordsOfTexts.some(words => containsTerm(words, term));
  const unused = [];
  const addedConceptIds = new Set(changes.added.map(concept => concept.id));
  for (const concept of changes.added.filter(concept => !concept.retired)) {
    if (!preferredAndAdmittedTerms(concept).some(term => isUsed(term.term))) {
      unused.push(`the concept ${concept.id}`);
    }
  }
  for (const { concept, term } of changes.addedTerms) {
    if (!addedConceptIds.has(concept.id) && !isUsed(term.term)) {
      unused.push(`the term "${term.term}" of the concept ${concept.id}`);
    }
  }
  for (const word of changes.addedGeneralWords) {
    if (!isUsed(word)) {
      unused.push(`the general word ${word}`);
    }
  }
  return unused;
}

async function readBaseGlossary(root, base) {
  const files = glossaryFilesFromRef(root, base);
  if (files === null || (await glossaryParseErrors(files)).length > 0) {
    return null;
  }
  return parseGlossary(files);
}

export async function runFinalizeCheck(root, base) {
  const files = glossaryFilesFromFolder(root);
  const parseErrors = await glossaryParseErrors(files);
  if (parseErrors.length > 0) {
    return { parseErrors, findings: [], differingGeneratedFiles: [], addedAndRetired: [], unused: [], changes: null, paths: [], glossary: null };
  }
  const glossary = await parseGlossary(files);
  const paths = changedPaths(root, base);
  const otherPaths = paths.filter(filePath => !isGlossaryOrGeneratedPath(filePath) && !isExemptPath(filePath, glossary.configuration));
  const findings = otherPaths.flatMap(filePath => {
    const after = readWorkingText(root, filePath);
    return after === null ? [] : findingsForFile(filePath, readBaseText(root, base, filePath), after, glossary);
  });
  const differingGeneratedFiles = [];
  if (readWorkingText(root, contextiveFilePath) !== contextiveFile(glossary)) {
    differingGeneratedFiles.push(`${contextiveFilePath} differs from the one generated from ${glossaryFolder}/. Run the contextive-file.mjs script of terminology.`);
  }
  const codeOwnersFile = await generatedCodeOwnersFile(root);
  if (codeOwnersFile.generated !== codeOwnersFile.previousText) {
    differingGeneratedFiles.push(`The lines of ${codeOwnersFile.filePath} for ${glossaryFolder}/ differ from the ones generated from qualified-human-architects. Run the code-owners-file.mjs script of terminology.`);
  }
  const changes = glossaryChanges(await readBaseGlossary(root, base), glossary);
  const addedAndRetired = changes.added.filter(concept => concept.retired).map(concept => concept.id);
  const texts = otherPaths.map(filePath => readWorkingText(root, filePath)).filter(text => text !== null);
  return { parseErrors, findings, differingGeneratedFiles, addedAndRetired, unused: unusedAdditions(changes, texts), changes, paths, glossary };
}

export function finalizeCheckFailed(result) {
  const findingsFailed = result.findings.length > 0 && !result.glossary?.configuration.advisoryMode;
  return result.parseErrors.length > 0 || findingsFailed || result.differingGeneratedFiles.length > 0 || result.addedAndRetired.length > 0;
}

export function finalizeCheckText(result, base) {
  const lines = result.parseErrors.map(error => `${error.path} does not parse: ${error.message}`);
  if (result.findings.length > 0) {
    lines.push(formatFindings(result.findings, result.glossary));
  }
  lines.push(...result.differingGeneratedFiles);
  lines.push(...result.addedAndRetired.map(id => `The concept ${id} is both added and retired since ${base}; remove its file instead.`));
  lines.push(...result.unused.map(text => `unused: no changed file outside ${glossaryFolder}/ contains ${text}; this line does not set exit code 1.`));
  if (result.glossary?.configuration.advisoryMode && result.findings.length > 0) {
    lines.push('advisory mode: advisory-mode: true in glossary/glossary-check.yml, so the glossary findings do not set exit code 1.');
  }
  lines.push(
    `finalize check against ${base}: ${result.findings.length} findings in ${result.paths.length} changed files, ${result.parseErrors.length} glossary files that do not parse, ` +
      `${result.differingGeneratedFiles.length} generated files that differ, ${result.addedAndRetired.length} concepts added and retired, ${result.unused.length} unused additions`,
  );
  return lines.join('\n');
}

function conceptList(concepts) {
  return concepts.length === 0 ? 'none' : concepts.map(concept => '`' + concept.id + '`').join(', ');
}

function wordList(words) {
  return words.length === 0 ? 'none' : words.map(word => '`' + word + '`').join(', ');
}

export function finalizeCheckSummary(result, base) {
  const lines = [`## Glossary changes since \`${base}\``, ''];
  if (result.changes === null) {
    lines.push(`${result.parseErrors.length} files under ${glossaryFolder}/ do not parse.`);
    return lines.join('\n') + '\n';
  }
  lines.push(
    `- Added concepts: ${conceptList(result.changes.added)}`,
    `- Changed concepts: ${conceptList(result.changes.changed)}`,
    `- Retired concepts: ${conceptList(result.changes.retired)}`,
    `- Removed concept files: ${conceptList(result.changes.removed)}`,
    `- Added general words: ${wordList(result.changes.addedGeneralWords)}`,
    `- Removed general words: ${wordList(result.changes.removedGeneralWords)}`,
  );
  if (result.unused.length > 0) {
    lines.push('', 'Unused additions:', ...result.unused.map(text => `- ${text}`));
  }
  lines.push('', `${result.findings.length} glossary findings, ${result.differingGeneratedFiles.length} generated files that differ, ${result.addedAndRetired.length} concepts added and retired.`);
  return lines.join('\n') + '\n';
}
